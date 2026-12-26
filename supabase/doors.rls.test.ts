import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// 가입 안 한 사람에게 새는 문(specs/open-doors REQ-22001 ~ REQ-22003, ADR-116). 표 · 함수 · 바구니 이름을 여기 적지 않고 DB 목록에서 읽는다
// → 새로 더한 것도 저절로 훑는다. 진짜 Postgres(PGlite)에 지금 모든 migration을 넣고, 모든 표에 A 의원 줄을 넣은 뒤 남이 볼 수 있는지 본다.
// 실제 Supabase에는 붙지 않고 사람 · 메일 · 값은 지어낸 것이다. 여는 것이 옳다면 아래 목록에 까닭과 함께 적는다
const OPEN = {
  // 로그인 안 한 사람이 읽는 표: 체험판에서 끈 탭 목록(참거짓뿐, ADR-086)
  anonTables: ['demo_tabs'],
  // 승인 전에도 읽는 공용 표: 위 + 관리자만 보는 탭 이름(ADR-033, 의원 칸 없음)
  signedInTables: ['demo_tabs', 'tab_access'],
  // 승인된 원장 · 데스크가 읽는 공용 표(의원 칸 없음): 자료실 · 고시 · 점검 규칙
  sharedTables: ['library_files', 'notice_posts', 'notice_sources', 'notice_weeks', 'notices', 'rule_changes'],
  // 표는 닫혀 있고 승인된 사람이 함수로만 읽는 공용 글: 공지사항 · 업무 메뉴얼
  sharedBehind: ['announcement_files', 'announcements', 'mediai_docs', 'mediai_sections'],
  // 로그인 없이 부르는 함수: 비트 PC · 의사랑 PC 도우미의 올리기 열쇠(ADR-100 · ADR-096). 열쇠가 없으면 거절한다
  anonFunctions: /^(key_[a-z_]+|uis_key_[a-z_]+|claim_upload_key)$/,
  // 승인된 사람이면 어느 의원이든 받는 공용 파일 바구니
  sharedBuckets: ['announce', 'install-files', 'library'],
}

const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const MOCK = `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key, email text, last_sign_in_at timestamptz, raw_app_meta_data jsonb not null default '{}', email_confirmed_at timestamptz);
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  create schema storage;
  grant usage on schema storage to anon, authenticated;
  create table storage.buckets (id text primary key, name text not null, owner uuid, created_at timestamptz default now(), updated_at timestamptz default now(), public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text not null, owner uuid default auth.uid(), created_at timestamptz default now(), updated_at timestamptz default now(), metadata jsonb, unique (bucket_id, name));
  alter table storage.buckets enable row level security;
  alter table storage.objects enable row level security;
  grant select, insert, update, delete on table storage.buckets, storage.objects to anon, authenticated;
  create function storage.foldername(name text) returns text[] language sql as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
`

const uid = (n: string) => `00000000-0000-4000-8000-0000000000${n}`
const OP = uid('ff')
// home = A 의원 원장. 나머지는 모두 A 의원과 상관없는 사람이다
const USERS = { home: uid('a1'), other: uid('b1'), waiting: uid('c1'), rejected: uid('c2'), desk: uid('d1'), nobody: uid('e1') } as const
type Who = keyof typeof USERS
type Role = Who | 'anon'
const STATUS = { home: 'approved', other: 'approved', waiting: 'pending', rejected: 'rejected' } as const
type Owner = keyof typeof STATUS
const OUTSIDE: Role[] = ['anon', 'nobody', 'waiting', 'rejected'] // 가입이 끝나지 않은 사람
const STRANGERS: Role[] = [...OUTSIDE, 'other', 'desk'] // 다른 의원 사람까지
const hospital = (who: Owner) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const thing = (who: Owner | 'shared') => `50000000-0000-4000-8000-${who === 'shared' ? '000000000001' : USERS[who].slice(-12)}`
const HOME = hospital('home')
// A 의원 것이라는 표시. 이 글자나 숫자가 남에게 가는 답에 있으면 샌 것이다
const NUMBER = 987_654
const MARKS = ['zz-home', HOME, thing('home'), USERS.home, String(NUMBER)]
// 공용 글이라는 표시. 가입이 끝나지 않은 사람에게는 이것도 가면 안 된다
const SHARED_MARKS = ['zz-shared', thing('shared')]

type Column = { t: string; c: string; type: string; needed: boolean; key: boolean; skip: boolean }
type Fn = { sig: string; name: string; args: string[]; anon: boolean; signed: boolean; definer: boolean; fixed: boolean }

let db: PGlite
let columns: Column[] = []
let tables: string[] = []
let functions: Fn[] = []
let buckets: { id: string; public: boolean }[] = []

const rows = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows
const operator = () => db.exec('reset role; reset request.jwt.claims; reset request.headers')
async function become(who: Role) {
  await operator()
  if (who === 'anon') return db.exec('set role anon')
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: USERS[who], email: `${who}@fake.test`, role: 'authenticated' })])
  await db.exec('set role authenticated')
}
/** 한 일을 되돌린다. 막혔으면 null */
async function tryOut<T>(run: () => Promise<T>): Promise<T | null> {
  await db.exec('begin')
  try {
    return await run()
  } catch {
    return null
  } finally {
    await db.exec('rollback')
  }
}
const columnsOf = (table: string) => columns.filter(({ t }) => t === table)
const hasHospital = (table: string) => columnsOf(table).some(({ c }) => c === 'hospital_id')

/** 칸 종류마다 정해 둔 값. 의원 번호 · 사람 · 나머지 uuid는 그 의원 것이라 부모와 자식 표가 이어진다 */
function valueOf({ c, type }: Column, who: Owner | 'shared'): string {
  if (type === 'uuid') return `'${who !== 'shared' && c.endsWith('hospital_id') ? hospital(who) : who !== 'shared' && /user|owner|author|admin|_by$/.test(c) ? USERS[who] : thing(who)}'`
  if (type.endsWith('[]')) return `'{}'`
  if (/^(text|character)/.test(type)) return c.includes('month') ? `'2026-12'` : `'zz-${who}'`
  if (/^(integer|bigint|numeric$)/.test(type)) return who === 'home' ? `${NUMBER}` : '3'
  if (/^(smallint|numeric|real|double)/.test(type)) return '7'
  if (type === 'date') return `'2026-12-01'`
  if (type.startsWith('timestamp')) return 'now()'
  if (type.startsWith('time')) return `'10:00'`
  if (type === 'boolean') return 'true'
  if (type.startsWith('json')) return `'{"m": "zz-${who}"}'`
  return 'null'
}
const insertSql = (table: string, who: Owner | 'shared', list: Column[]) => `insert into public."${table}" (${list.map(({ c }) => `"${c}"`).join(', ')}) values (${list.map((one) => valueOf(one, who)).join(', ')})`

beforeAll(async () => {
  db = new PGlite()
  await db.exec(MOCK)
  for (const name of readdirSync(fileOf('./migrations/')).filter((one) => one.endsWith('.sql')).sort()) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(`insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}'); insert into public.admins (user_id) values ('${OP}');`)
    await db.exec(readFileSync(fileOf(`./migrations/${name}`), 'utf-8'))
  }
  await operator()
  columns = await rows<Column>(`
    select c.relname as t, a.attname as c, format_type(a.atttypid, a.atttypmod) as type, a.attnotnull as needed,
      exists (select 1 from pg_constraint p where p.conrelid = c.oid and p.contype = 'p' and a.attnum = any (p.conkey)) as key,
      a.attgenerated <> '' or a.attidentity <> '' as skip
    from pg_attribute a join pg_class c on c.oid = a.attrelid
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped order by 1, a.attnum`)
  tables = [...new Set(columns.map(({ t }) => t))]
  functions = await rows<Fn>(`
    select p.oid::regprocedure::text as sig, p.proname as name, array(select format_type(x, null) from unnest(p.proargtypes) x) as args,
      has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as signed, p.prosecdef as definer,
      exists (select 1 from unnest(coalesce(p.proconfig, '{}')) s where s like 'search_path=%') as fixed
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prorettype <> 'trigger'::regtype order by 1`)
  buckets = await rows(`select id, public from storage.buckets order by 1`)

  for (const who of Object.keys(USERS) as Who[]) await db.query('insert into auth.users (id, email) values ($1, $2)', [USERS[who], `${who}@fake.test`])
  for (const who of Object.keys(STATUS) as Owner[])
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, $3, $3, $4, $5)`, [hospital(who), USERS[who], `zz-${who}`, `${who}@fake.test`, STATUS[who]])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk@fake.test')`, [hospital('other')])

  // 시험 DB에서만: 검사 제약 · 빈칸 금지를 풀고 트리거를 멈춘 채 모든 표에 한 줄씩 넣는다. 끝나면 트리거를 다시 켠다
  await db.exec('set session_replication_role = replica')
  for (const { t, d } of await rows<{ t: string; d: string }>(`select conrelid::regclass::text as t, conname as d from pg_constraint where connamespace = 'public'::regnamespace and contype = 'c' and conrelid <> 0`)) await db.exec(`alter table ${t} drop constraint "${d}"`)
  for (const { t, c, needed, key, skip } of columns) if (needed && !key && !skip) await db.exec(`alter table public."${t}" alter column "${c}" drop not null`)
  for (const table of tables) {
    if (['hospitals', 'admins', 'hospital_members'].includes(table)) continue
    const list = columnsOf(table).filter(({ skip }) => !skip)
    const whose: (Owner | 'shared')[] = hasHospital(table) ? ['home', 'waiting', 'rejected'] : [[...OPEN.sharedTables, ...OPEN.sharedBehind, ...OPEN.signedInTables].includes(table) ? 'shared' : 'home']
    // SQL이 처음부터 줄을 넣어 둔 공용 표는 그 줄을 쓴다
    if ((await rows(`select 1 from public."${table}" limit 1`)).length > 0) continue
    for (const who of whose) await db.query(insertSql(table, who, list))
  }
  // 의원 폴더 안 파일과, 폴더 없이 번호만 이름인 파일(공용 바구니 꼴) 하나씩
  for (const { id } of buckets) for (const name of [`${HOME}/zz-home.png`, thing('home')]) await db.query('insert into storage.objects (bucket_id, name, owner) values ($1, $2, $3)', [id, name, USERS.home])
  await db.exec('set session_replication_role = origin')
}, 240_000)
afterAll(() => db?.close())

describe('모든 표', () => {
  it('AC-22001.1: 모든 표에 줄 보안이 켜져 있고, 로그인 안 한 사람에게 권한이 있는 표는 정해 둔 것뿐이며, 비켜 가는 보기가 없다', async () => {
    await operator()
    expect(tables.length).toBeGreaterThan(150)
    expect(await rows(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity`)).toEqual([])
    expect(await rows(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('v', 'm', 'f')`)).toEqual([])
    const grants = await rows<{ g: string }>(`select distinct table_name || ' ' || privilege_type as g from information_schema.column_privileges where table_schema = 'public' and grantee in ('anon', 'PUBLIC') order by 1`)
    expect(grants.map(({ g }) => g)).toEqual(OPEN.anonTables.map((name) => `${name} SELECT`))
    // 통째로 비우기 · 트리거 달기 권한은 누구에게도 없다
    expect(await rows(`select grantee, table_name from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'authenticated', 'PUBLIC') and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')`)).toEqual([])
  })

  const seenBy = async (who: Role) => {
    await become(who)
    const seen: string[] = []
    for (const table of tables) {
      const got = await tryOut(() => rows<{ r: string }>(`select x::text as r from public."${table}" x`))
      if (got !== null && got.length > 0) seen.push(`${table}${got.some(({ r }) => MARKS.some((mark) => r.includes(mark))) ? ' (A 의원 것)' : ''}`)
    }
    return seen
  }

  it('AC-22001.2: 시험이 헛돌지 않는다 — A 의원 원장은 의원 칸이 든 표 대부분에서 제 줄을 본다', async () => {
    expect((await seenBy('home')).filter((one) => one.endsWith('(A 의원 것)')).length).toBeGreaterThan(80)
  })
  it.each(OUTSIDE)('AC-22001.2, AC-22001.4: %s에게는 정해 둔 공용 표와 제 가입 신청 줄만 보인다', async (who) => {
    const own = who === 'waiting' || who === 'rejected' ? ['hospitals'] : []
    expect(await seenBy(who)).toEqual([...(who === 'anon' ? OPEN.anonTables : OPEN.signedInTables), ...own].sort())
  })
  it.each(['other', 'desk'] as const)('AC-22001.2: 다른 의원 사람(%s)에게는 A 의원 줄이 하나도 안 보이고, 공용 표도 정해 둔 것뿐이다', async (who) => {
    const seen = await seenBy(who)
    expect(seen.filter((one) => one.endsWith('(A 의원 것)'))).toEqual([])
    const open = [...OPEN.signedInTables, ...OPEN.sharedTables, 'hospitals', 'hospital_members']
    expect(seen.filter((one) => !open.includes(one))).toEqual([])
    // 목록에 헛것이 없다: 원장은 적어 둔 공용 표를 모두 본다
    if (who === 'other') expect(OPEN.sharedTables.filter((one) => !seen.includes(one))).toEqual([])
  })

  it.each(STRANGERS)('AC-22001.3: %s은 A 의원 줄을 고치거나 지우거나 A 의원 번호로 넣지 못한다', async (who) => {
    const role = who === 'anon' ? 'anon' : 'authenticated'
    const can = await rows<{ t: string; c: string; ins: boolean; upd: boolean }>(
      `select c.relname as t, a.attname as c, has_column_privilege($1, c.oid, a.attnum, 'insert') as ins, has_column_privilege($1, c.oid, a.attnum, 'update') as upd
       from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and a.attidentity = ''`,
      [role],
    )
    const broken: string[] = []
    /** 그 사람으로 한 일 뒤에, 되돌리기 전에 주인 권한으로 A 의원 줄 지문을 다시 센다 */
    const after = async (table: string, sql: string) =>
      tryOut(async () => {
        await become(who)
        await db.exec(sql)
        await operator()
        return printOf(table)
      })
    const printOf = async (table: string) => JSON.stringify(await rows(`select count(*)::int as n, min(xmin::text) as x, min(ctid::text) as at from public."${table}" t where t::text like any ($1)`, [MARKS.slice(0, 4).map((mark) => `%${mark}%`)]))
    for (const table of tables) {
      await operator()
      const before = await printOf(table)
      const mine = can.filter(({ t }) => t === table)
      const put = columnsOf(table).filter(({ c }) => mine.some((one) => one.c === c && one.ins))
      const set = mine.find(({ upd }) => upd)
      const tries: [string, string][] = [['지움', `delete from public."${table}"`]]
      if (set !== undefined) tries.push(['고침', `update public."${table}" set "${set.c}" = "${set.c}"`])
      // 이미 있는 줄과 부딪혀 막힌 것을 '막힘'으로 잘못 보지 않게, 새 번호 · 새 날짜로 넣는다
      if (put.some(({ c }) => c === 'hospital_id')) tries.push(['넣음', insertSql(table, 'home', put).replaceAll(thing('home'), '50000000-0000-4000-8000-000000000099').replaceAll('2026-12-01', '2026-11-30').replaceAll('2026-12', '2026-11')])
      for (const [what, sql] of tries) {
        const now = await after(table, sql)
        if (now !== null && now !== before) broken.push(`${table} ${what}`)
      }
    }
    expect(broken).toEqual([])
  })
})

describe('모든 함수', () => {
  it('AC-22002.1: 로그인 없이 부를 수 있는 것은 올리기 열쇠 함수뿐이고, 주인 권한 함수는 모두 찾는 자리가 굳어 있다', () => {
    expect(functions.filter(({ anon, name }) => anon && !OPEN.anonFunctions.test(name)).map(({ sig }) => sig)).toEqual([])
    expect(functions.filter(({ anon }) => anon).every(({ definer }) => definer)).toBe(true)
    expect(functions.filter(({ definer, fixed }) => definer && !fixed).map(({ sig }) => sig)).toEqual([])
  })

  const argOf = (type: string, id: string) => {
    if (type === 'uuid') return `'${id}'::uuid`
    if (type === 'uuid[]') return `array['${id}']::uuid[]`
    if (type.endsWith('[]')) return `'{}'::${type}`
    if (/^(text|character)/.test(type)) return `'2026-12'::text`
    if (/^(integer|bigint|smallint|numeric)/.test(type)) return `1::${type}`
    if (type === 'date') return `'2026-12-01'::date`
    if (type.startsWith('timestamp')) return `now()::${type}`
    if (type === 'boolean') return 'true'
    if (type.startsWith('json')) return `'{}'::${type}`
    return `null::${type}`
  }
  it.each(STRANGERS)('AC-22002.2: %s이 부를 수 있는 모든 함수의 답에 A 의원 것이 없다', async (who) => {
    await become(who)
    const marks = OUTSIDE.includes(who) ? [...MARKS, ...SHARED_MARKS] : MARKS
    const leaks: string[] = []
    let answered = 0
    for (const { sig, name, args, anon, signed } of functions) {
      if (who === 'anon' ? !anon : !signed) continue
      for (const id of [HOME, thing('home'), thing('shared')]) {
        const got = await tryOut(() => rows(`select x::text as r from public."${name}"(${args.map((type) => argOf(type, id)).join(', ')}) x`))
        if (got === null) continue
        answered += 1
        if (marks.some((mark) => JSON.stringify(got).includes(mark))) leaks.push(sig)
      }
    }
    expect(leaks).toEqual([])
    if (who === 'other') expect(answered).toBeGreaterThan(20) // 모두 막혀 헛도는 것이 아니다
  })
})

describe('모든 파일 바구니', () => {
  it('AC-22003.1: 모두 비공개다', () => {
    expect(buckets.length).toBeGreaterThan(8)
    expect(buckets.filter((one) => one.public)).toEqual([])
  })
  it.each(STRANGERS)('AC-22003.1: %s에게는 A 의원 파일이 보이지 않고 지워지지 않는다', async (who) => {
    await become(who)
    const shared = OUTSIDE.includes(who) ? [] : OPEN.sharedBuckets
    expect((await rows<{ b: string }>('select bucket_id as b from storage.objects order by 1')).map(({ b }) => b).filter((b) => !shared.includes(b))).toEqual([])
    expect(await tryOut(async () => (await db.query('delete from storage.objects')).affectedRows ?? 0)).toBe(0)
  })
})
