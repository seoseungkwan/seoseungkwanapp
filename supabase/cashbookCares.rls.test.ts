import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CASH_CARE_CODES_MAX, CASH_NAME_MAX, CASH_PRICE_MAX } from '@/types/cashbook'

// 수입지출에서 고친 치료 표 cashbook_cares (specs/cashbook AC-13513.1, design.md §10).
// cashbook.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite)에서 지금 모든 migration(파일 이름 차례) → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않는다.
// Supabase가 미리 갖춘 것(역할 · auth · storage)만 흉내 낸다. 병원 · 사람 · 치료는 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const FILE_NAME = '20261214120000_cashbook_cares.sql'
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '표가 없다'로 실패한다
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
const CHAIN = readdirSync(fileOf('./migrations/')).filter((name) => name.endsWith('.sql') && name < FILE_NAME).sort()
const SQL = MIGRATION.replace(/--.*$/gm, '')

const MOCK = `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  -- Supabase는 public에 새로 만든 것에 anon·authenticated 모든 권한을 준다(migration이 거둬야 한다)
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
const OP = uid('ff') // 관리자 여럿 migration이 보는 주 관리자 후보
// owner = 관리자이자 승인된 의원 원장, other = 승인된 다른 의원 원장(owner가 보는 의원), desk = owner 의원의 데스크, nobody = 병원 없음
const USERS = { owner: uid('a1'), other: uid('b1'), waiting: uid('c1'), rejected: uid('c2'), desk: uid('d1'), nobody: uid('e1') } as const
type Who = keyof typeof USERS
const STATUS: Partial<Record<Who, string>> = { owner: 'approved', other: 'approved', waiting: 'pending', rejected: 'rejected' }
const hospital = (who: Who) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const VIEW = '30000000-0000-4000-8000-000000000001' // owner(관리자)가 other 의원을 보는 중
const CARE_ID = '40000000-0000-4000-8000-000000000001' // 통계 치료 묶음 id(바깥 키 없음)
const CARE_ID2 = '40000000-0000-4000-8000-000000000002'
const OLD = '2026-01-02T03:04:05.000Z'

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }
const TABLE = 'cashbook_cares'
// 앱(lib/storage/cashbook.ts saveCares)이 보내는 몸통
const CARE = { id: CARE_ID, name: '초음파 유도 주사', codes: ['SONO1', 'LA358'], pay: 70_000, hidden: false }
const FOLLOW = { id: CARE_ID2, name: null, codes: null, pay: null, hidden: true }
const COLUMNS: [string, string, string][] = [
  ['hospital_id', 'uuid', 'NO'],
  ['id', 'uuid', 'NO'],
  ['name', 'text', 'YES'],
  ['codes', '_text', 'YES'],
  ['pay', 'int4', 'YES'],
  ['hidden', 'bool', 'NO'],
  ['created_at', 'timestamptz', 'NO'],
  ['updated_at', 'timestamptz', 'NO'],
]
const OURS = Object.keys(CARE)
const GUARD = '보는 중에는 그 의원만 · 쓰기 없음'

let db: PGlite
const rows = async (sql: string, params: unknown[] = []) => (await db.query<Row>(sql, params)).rows
const operator = () => db.exec('reset role; reset request.jwt.claims; reset request.headers')

/** 그 사람으로 로그인한 것처럼. viewing = 관리자가 다른 의원을 보는 중(요청 머리 x-ssk-view) */
async function become(who: Who | 'anon', viewing = false) {
  await operator()
  if (who === 'anon') return db.exec('set role anon')
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: USERS[who], email: `${who}@fake.test` })])
  if (viewing) await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-ssk-view': VIEW })])
  await db.exec('set role authenticated')
}

/** 문장 하나의 결과: 'ok <바뀐 줄 수>' 또는 'error <오류 번호>' */
async function run(sql: string, params: unknown[] = []) {
  try {
    return `ok ${(await db.query(sql, params)).affectedRows ?? 0}`
  } catch (error) {
    return `error ${(error as { code?: string }).code ?? '?'}`
  }
}

/** supabase-js upsert([...], { onConflict: 'hospital_id,id' }).select(): 여러 줄을 한 문장으로, 보낸 칸을 모두 SET에 둔다(열쇠 칸도) */
function upsert(...bodies: Row[]) {
  const columns = Object.keys(bodies[0])
  return run(
    `insert into public.${TABLE} (${columns.join(', ')}) select ${columns.join(', ')} from json_populate_recordset(null::public.${TABLE}, $1::json)
     on conflict (hospital_id, id) do update set ${columns.map((c) => `${c} = excluded.${c}`).join(', ')} returning id`,
    [JSON.stringify(bodies)],
  )
}
/** 운영자가 그 의원 줄 하나 */
async function put(who: Who) {
  await operator()
  expect(await run(`insert into public.${TABLE} (hospital_id, id, name, codes) values ($1, $2, '가짜 치료', '{A1}')`, [hospital(who), CARE_ID])).toBe('ok 1')
}
const dump = async () => {
  await operator()
  return (await rows(`select to_jsonb(t) as row from public.${TABLE} t order by hospital_id, id`)).map((r) => r.row as Row)
}
const seen = async () => (await rows(`select hospital_id from public.${TABLE}`)).map((row) => row.hospital_id)

/** public의 칸 · 제약 · 권한 · 색인 · 정책 · 트리거 · 함수 */
async function shapeOf() {
  await operator()
  return {
    columns: await rows(
      `select table_name as tbl, column_name, udt_name, is_nullable, column_default from information_schema.columns where table_schema = 'public' order by 1, ordinal_position`,
    ),
    constraints: await rows(
      `select conrelid::regclass::text as tbl, conname, pg_get_constraintdef(oid) as def from pg_constraint where connamespace = 'public'::regnamespace order by 1, 2`,
    ),
    access: await rows(
      `select c.relname as tbl, c.relrowsecurity, c.relacl::text as acl,
              (select string_agg(a.attname || ':' || coalesce(a.attacl::text, ''), ',' order by a.attnum) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0) as cells
       from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'S') order by 1`,
    ),
    policies: await rows(`select tablename as tbl, policyname, cmd, permissive, roles::text[] as roles, qual, with_check from pg_policies where schemaname = 'public' order by 1, 2`),
    triggers: await rows(`select tgrelid::regclass::text as tbl, tgname, pg_get_triggerdef(oid) as def from pg_trigger where not tgisinternal order by 1, 2`),
    functions: await rows(
      `select oid::regprocedure::text as tbl, pg_get_functiondef(oid) as def, proacl::text as acl from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f' order by 1`,
    ),
  }
}
type Shape = Awaited<ReturnType<typeof shapeOf>>
const others = (shape: Shape) => Object.fromEntries(Object.entries(shape).map(([kind, list]) => [kind, list.filter((row) => row.tbl !== TABLE)]))

/** 사람 · 병원 · 관리자 · 데스크 · 보기 줄(운영자). 병원 줄을 따라 이 표도 함께 비워진다 */
async function resetData() {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const who of Object.keys(USERS) as Who[]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [USERS[who], `${who}@fake.test`])
    if (STATUS[who] === undefined) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, $4)`, [
      hospital(who),
      USERS[who],
      `${who}@fake.test`,
      STATUS[who],
    ])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [USERS.owner])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk@fake.test')`, [hospital('owner')])
  await db.query('insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)', [VIEW, USERS.owner, hospital('other')])
}

let before: Shape
let first: Shape
let second: Shape
const kept: Row[][] = []

beforeAll(async () => {
  db = new PGlite()
  await db.exec(MOCK)
  for (const name of CHAIN) {
    if (name === '20261122000000_multi_admin.sql') {
      await db.exec(
        `insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}'); insert into public.admins (user_id) values ('${OP}');`,
      )
    }
    await db.exec(readFileSync(fileOf(`./migrations/${name}`), 'utf-8'))
  }
  await resetData()
  before = await shapeOf()
  await db.exec(MIGRATION)
  first = await shapeOf()
  await put('owner').catch(() => undefined)
  kept.push(await dump().catch(() => []))
  await db.exec(MIGRATION)
  second = await shapeOf()
  kept.push(await dump().catch(() => []))
}, 300_000)
afterAll(() => db?.close())
beforeEach(resetData, 60_000)

describe('AC-13513.1 표 cashbook_cares', SLOW, () => {
  it('AC-13513.1: 머리 주석에 무엇 · 먼저 · 두 번 · 관문 · 명세 번호가 있고, 만들기 전에 같은 이름을 지운다(덩어리 코드 · 자료 문장 · 표 지우기 없음)', () => {
    expect(MIGRATION).not.toContain('\r')
    const head = MIGRATION.slice(0, MIGRATION.indexOf('create table'))
    for (const word of [TABLE, 'REQ-13513', 'ADR-084', '20261124000000_admin_view.sql', '두 번 실행해도 그대로다', '이 파일을 먼저 넣고 그다음 사이트에 올린다'])
      expect(head, word).toContain(word)
    expect(SQL).not.toMatch(/\bdo\s+\$|\bexecute\s+(?!function\b)|create\s+(or\s+replace\s+)?function|^\s*(insert|update|delete|truncate|begin|commit)\b/im)
    expect(SQL).not.toMatch(/create\s+(table|(unique\s+)?index)\s+(?!if\s+not\s+exists)/i)
    expect(SQL).not.toMatch(/^\s*drop\s+(?!policy\s+if\s+exists|trigger\s+if\s+exists)/im)
    for (const [, name, table] of SQL.matchAll(/create\s+policy\s+("[^"]+")\s+on\s+(\S+)/gi)) expect(SQL).toContain(`drop policy if exists ${name} on ${table};`)
  })

  it('AC-13513.1: 두 번 실행해도 모양과 저장된 줄이 같고, 이미 있던 표 · 정책 · 함수는 그대로다', () => {
    expect(second).toEqual(first)
    expect(kept[0]).toHaveLength(1)
    expect(kept[1]).toEqual(kept[0])
    expect(others(first)).toEqual(others(before))
    expect(before.access.some((row) => row.tbl === TABLE)).toBe(false)
  })

  it('AC-13513.1: 칸 · 열쇠 · 병원 바깥 키가 design.md §10 그대로다. 병원을 지우면 같이 지워진다', async () => {
    expect(first.columns.filter((c) => c.tbl === TABLE).map((c) => [c.column_name, c.udt_name, c.is_nullable])).toEqual(COLUMNS)
    const defs = first.constraints.filter((c) => c.tbl === TABLE).map((c) => String(c.def))
    expect(defs).toContain('PRIMARY KEY (hospital_id, id)')
    expect(defs.filter((def) => def.startsWith('FOREIGN KEY'))).toEqual([expect.stringMatching(/^FOREIGN KEY \(hospital_id\) REFERENCES (public\.)?hospitals\(id\) ON DELETE CASCADE$/)])
    await put('owner')
    await put('other')
    await db.query('delete from public.hospitals where id = $1', [hospital('other')])
    expect(await seen()).toEqual([hospital('owner')])
  })

  it('AC-13513.1: RLS가 켜져 있고 anon 권한이 없고 authenticated는 읽기와 정해 둔 다섯 칸의 넣기 · 고치기만이다(지우기 없음)', async () => {
    const access = first.access.find((row) => row.tbl === TABLE)
    expect(access?.relrowsecurity).toBe(true)
    expect(String(access?.acl)).not.toMatch(/anon=|[{,]"?=/)
    for (const [column] of COLUMNS) {
      const [can] = await rows(
        `select has_column_privilege('anon', $1, $2, 'SELECT, INSERT, UPDATE') as anon, has_column_privilege('authenticated', $1, $2, 'SELECT') as read,
                has_column_privilege('authenticated', $1, $2, 'INSERT') as add, has_column_privilege('authenticated', $1, $2, 'UPDATE') as edit`,
        [`public.${TABLE}`, column],
      )
      expect(can, column).toEqual({ anon: false, read: true, add: OURS.includes(column), edit: OURS.includes(column) })
    }
    const [whole] = await rows(`select has_table_privilege('authenticated', $1, 'DELETE') as remove, has_table_privilege('authenticated', $1, 'TRUNCATE') as empty`, [`public.${TABLE}`])
    expect(whole).toEqual({ remove: false, empty: false })
  })

  it('AC-13513.1: 정책은 cashbook_recipes와 같은 글자다(내 병원 읽기 · 넣기 · 고치기 + restrictive 보는 중 하나)', () => {
    const plain = (table: string) =>
      first.policies.filter((p) => p.tbl === table).map(({ cmd, permissive, roles, qual, with_check }) => JSON.stringify({ cmd, permissive, roles, qual, with_check })).sort()
    expect(plain(TABLE)).toHaveLength(4)
    expect(plain(TABLE)).toEqual(plain('cashbook_recipes'))
    expect(first.policies.filter((p) => p.tbl === TABLE && p.policyname === GUARD)).toHaveLength(1)
  })
})

describe('AC-13513.1 누가 무엇을 할 수 있나', SLOW, () => {
  it('AC-13513.1: 원장은 여러 줄을 한 번에 넣고 다시 보내면 고친다. 다른 의원의 같은 열쇠 줄은 그대로고 updated_at이 지금으로 바뀐다', async () => {
    await put('other')
    const theirs = await dump()
    await become('owner')
    expect(await upsert(CARE, FOLLOW)).toBe('ok 2')
    await operator()
    await db.exec('set session_replication_role = replica')
    await db.query(`update public.${TABLE} set updated_at = $1 where hospital_id = $2`, [OLD, hospital('owner')])
    await db.exec('set session_replication_role = origin')
    await become('owner')
    expect(await upsert({ ...CARE, codes: ['SONO1'], pay: null }, { ...FOLLOW, hidden: false })).toBe('ok 2')
    expect(await seen()).toEqual([hospital('owner'), hospital('owner')])
    expect(await rows(`select bool_and(updated_at > now() - interval '1 minute') as fresh from public.${TABLE}`)).toEqual([{ fresh: true }])
    const all = await dump()
    expect(all.filter((row) => row.hospital_id === hospital('owner'))).toEqual([
      expect.objectContaining({ ...CARE, codes: ['SONO1'], pay: null }),
      expect.objectContaining({ ...FOLLOW, hidden: false }),
    ])
    expect(all.filter((row) => row.hospital_id === hospital('other'))).toEqual(theirs)
  })

  it('AC-13513.1: 여러 줄 가운데 하나라도 틀리면 하나도 저장되지 않는다', async () => {
    await become('owner')
    expect(await upsert(CARE, { ...FOLLOW, pay: 0 })).toBe('error 23514')
    expect(await dump()).toEqual([])
  })

  it('AC-13513.1: hospital_id와 시각은 적어 넣을 수도 고칠 수도 없고 지울 수도 없다', async () => {
    await put('owner')
    const was = await dump()
    await become('owner')
    for (const [column, value] of [['hospital_id', hospital('owner')], ['created_at', OLD], ['updated_at', OLD]] as const) {
      expect(await upsert({ ...CARE, [column]: value }), column).toBe('error 42501')
      expect(await run(`update public.${TABLE} set ${column} = $1`, [value]), column).toBe('error 42501')
    }
    expect(await run(`delete from public.${TABLE}`)).toBe('error 42501')
    expect(await dump()).toEqual(was)
  })

  it.each(['desk', 'waiting', 'rejected', 'nobody'] as const)('AC-13513.1: %s은(는) 한 줄도 못 보고 쓰기가 모두 막힌다', async (who) => {
    for (const whose of ['owner', 'other', 'waiting', 'rejected'] as const) await put(whose)
    const was = await dump()
    await become(who)
    expect(await seen()).toEqual([])
    expect(await upsert(CARE)).toBe('error 42501')
    expect(await run(`update public.${TABLE} set pay = 1`)).toBe('ok 0')
    expect(await dump()).toEqual(was)
  })

  it('AC-13513.1: 다른 의원 원장은 남의 줄을 못 보고 못 고치고, anon은 권한이 없다', async () => {
    await put('owner')
    const was = await dump()
    await become('other')
    expect(await seen()).toEqual([])
    expect(await run(`update public.${TABLE} set pay = 1 where hospital_id = $1`, [hospital('owner')])).toBe('ok 0')
    await become('anon')
    expect(await run(`select * from public.${TABLE}`)).toBe('error 42501')
    expect(await upsert(CARE)).toBe('error 42501')
    expect(await dump()).toEqual(was)
  })

  it('AC-13513.1: 관리자가 다른 의원을 보는 중에는 그 의원 줄도 내 줄도 안 보이고 쓰기가 막힌다. 보기를 끝내면 다시 쓴다', async () => {
    await put('owner')
    await put('other')
    const was = await dump()
    await become('owner', true)
    expect(await seen()).toEqual([])
    expect(await upsert(CARE)).toBe('error 42501')
    expect(await run(`update public.${TABLE} set pay = 1`)).toBe('ok 0')
    expect(await dump()).toEqual(was)
    await become('owner')
    expect(await upsert(CARE)).toBe('ok 1')
  })
})

describe('AC-13513.1 값', SLOW, () => {
  it.each([
    ['빈 이름', { name: '' }],
    ['앞 빈칸이 있는 이름', { name: ' 주사' }],
    ['줄바꿈이 든 이름', { name: '주\n사' }],
    ['31자 이름', { name: '가'.repeat(CASH_NAME_MAX + 1) }],
    ['빈 처방 코드', { codes: [''] }],
    ['비어 있는 처방 칸', { codes: ['A1', null] }],
    ['101자 처방 코드', { codes: ['A'.repeat(101)] }],
    ['여럿 가운데 하나만 101자', { codes: ['A1', '가'.repeat(101), 'A2'] }],
    ['빈 코드가 끝에 섞임', { codes: ['A1', ''] }],
    ['비어 있는 칸뿐', { codes: [null] }],
    ['줄바꿈이 든 처방 코드', { codes: ['A1', 'A\nB'] }],
    ['탭이 든 처방 코드', { codes: ['A\tB'] }],
    ['1,001개 처방', { codes: Array.from({ length: CASH_CARE_CODES_MAX + 1 }, (_, i) => `A${i}`) }],
    ['1건 받는 돈 0', { pay: 0 }],
    ['1건 받는 돈 음수', { pay: -1 }],
    ['1억 넘는 1건 받는 돈', { pay: CASH_PRICE_MAX + 1 }],
    ['숨김이 비어 있음', { hidden: null }, '23502'],
  ] as [string, Row, string?][])('AC-13513.1: %s은(는) 안 들어간다', async (_what, wrong, code = '23514') => {
    await become('owner')
    expect(await upsert({ ...CARE, ...wrong })).toBe(`error ${code}`)
  })

  it.each([
    ['통계 묶음 그대로(이름 · 처방 · 돈 모두 비움)', FOLLOW],
    ['처방을 모두 옮겨 준 치료', { ...CARE, codes: [] }],
    ['한도 끝 값', { ...CARE, name: '가'.repeat(CASH_NAME_MAX), codes: Array.from({ length: CASH_CARE_CODES_MAX }, (_, i) => `A${i}`), pay: CASH_PRICE_MAX }],
    ['100자 처방 코드 여럿', { ...CARE, codes: ['A'.repeat(100), '가'.repeat(100), 'B'.repeat(100)] }],
    ['1원', { ...CARE, pay: 1 }],
  ] as [string, Row][])('AC-13513.1: %s은(는) 들어간다(앱 한도와 DB 한도가 같다)', async (_what, right) => {
    await become('owner')
    expect(await upsert(right)).toBe('ok 1')
  })
})
