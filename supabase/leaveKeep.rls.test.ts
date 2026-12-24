import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 휴가 고치기 DB(spec leave-keep TASK-1, design.md 1절): replace_staff_leaves (REQ-20201).
// invItemDelete.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 지금 모든 migration → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않고
// Supabase가 미리 갖춘 것(역할 · auth · storage)만 흉내 낸다. 병원 · 사람 · 메일 · 날짜는 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261224200000_leave_keep.sql'
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '함수가 없다'로 실패한다
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
const CHAIN = readdirSync(fileOf('./migrations/')).filter((name) => name.endsWith('.sql') && name < FILE_NAME).sort()
const TOP = MIGRATION.replace(/--.*$/gm, '').replace(/\$\$[\s\S]*?\$\$/g, "''")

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
// a = 승인된 병원 HA 원장, b = 다른 승인된 병원 HB 원장, admin = 관리자(승인된 병원 HD 원장, HA를 보는 중일 수 있음),
// waiting = 승인 대기 병원 원장, desk = HA의 데스크(병원 줄 없음), nobody = 병원도 데스크도 아님
const USERS = { a: uid('a1'), b: uid('b1'), admin: uid('d1'), waiting: uid('c1'), desk: uid('d9'), nobody: uid('e9') } as const
type Who = keyof typeof USERS
const OWNERS: Who[] = ['a', 'b', 'admin', 'waiting']
const hospital = (who: Who) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const HA = hospital('a')
const HB = hospital('b')
const VIEW = '30000000-0000-4000-8000-000000000001' // admin이 HA를 보는 보기 열쇠
const emailOf = (who: Who) => `${who}@fake.test`

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }

let db: PGlite
const operator = () => db.exec('reset role; reset request.jwt.claims; reset request.headers')
async function become(who: Who | 'anon', viewing = false) {
  await operator()
  if (who === 'anon') return db.exec('set role anon')
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: USERS[who], email: emailOf(who) })])
  if (viewing) await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-ssk-view': VIEW })])
  await db.exec('set role authenticated')
}
const rows = async (sql: string, params: unknown[] = []) => (await db.query<Row>(sql, params)).rows
/** 오류 번호(없으면 null) */
async function codeOf(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run()
    return null
  } catch (error) {
    return String((error as { code?: unknown }).code ?? 'unknown')
  }
}

async function shapeOf() {
  await operator()
  return {
    functions: await rows(
      `select p.proname, pg_get_function_identity_arguments(p.oid) as args, pg_get_function_result(p.oid) as result, p.prosecdef as definer, p.provolatile as volatility,
              p.proconfig as config, p.proacl::text as acl, md5(p.prosrc) as src
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'replace_staff_leaves'`),
    acl: await rows(`select relacl::text as acl from pg_class where oid = 'public.staff_leaves'::regclass`),
    columnAcl: await rows(`select attname, attacl::text as acl from pg_attribute where attrelid = 'public.staff_leaves'::regclass and attnum > 0 order by attnum`),
    policies: await rows(`select policyname, permissive, cmd, qual, with_check from pg_policies where tablename = 'staff_leaves' order by 1`),
  }
}
type Shape = Awaited<ReturnType<typeof shapeOf>>
let before: Shape
let first: Shape
let second: Shape
const errors: unknown[] = []

beforeAll(async () => {
  db = new PGlite()
  await db.exec(MOCK)
  for (const name of CHAIN) {
    if (name === '20261122000000_multi_admin.sql') {
      await db.exec(`insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}'); insert into public.admins (user_id) values ('${OP}');`)
    }
    await db.exec(read(`./migrations/${name}`))
  }
  before = await shapeOf()
  await db.exec(MIGRATION).catch((error: unknown) => errors.push(error))
  first = await shapeOf()
  await db.exec(MIGRATION).catch((error: unknown) => errors.push(error))
  second = await shapeOf()
}, 240_000)
afterAll(() => db?.close())

beforeEach(async () => {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const who of Object.keys(USERS) as Who[]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [USERS[who], emailOf(who)])
    if (!OWNERS.includes(who)) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, $4)`, [
      hospital(who),
      USERS[who],
      emailOf(who),
      who === 'waiting' ? 'pending' : 'approved',
    ])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [USERS.admin])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, $2)`, [HA, emailOf('desk')])
  await db.query('insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)', [VIEW, USERS.admin, HA])
}, 60_000)

// 오늘에서 조금 뒤 날(구글 off 날 · 휴무 줄은 한국 오늘 − 1년 이후만 다룬다)
const day = (n: number) => new Date(Date.now() + (30 + n) * 86_400_000).toISOString().slice(0, 10)
const TRIP = uid('71') // 고칠 묶음(이틀)
const OTHER = uid('72') // 같은 사람의 다른 묶음
const FRIEND = uid('73') // 다른 직원의 묶음
type Leave = { staff_id: string; day: string; kind: string; part: string | null; paid: boolean; memo: string | null }
const annual = (staff: string, on: string, over: Partial<Leave> = {}): Leave => ({ staff_id: staff, day: on, kind: 'annual', part: null, paid: true, memo: null, ...over })

async function member(h: string, name: string): Promise<string> {
  await operator()
  return (await rows(`insert into public.staff_members (hospital_id, name, job, employment, hired_on) values ($1, $2, '물리치료사', 'regular', '2024-03-04') returning id`, [h, name]))[0].id as string
}
async function put(h: string, group: string, list: readonly Leave[]) {
  await operator()
  for (const l of list) {
    await db.query(`insert into public.staff_leaves (hospital_id, group_id, staff_id, day, kind, part, paid, memo) values ($1, $2, $3, $4, $5, $6, $7, $8)`, [h, group, l.staff_id, l.day, l.kind, l.part, l.paid, l.memo])
  }
}

/** HA 직원 둘: 가 = 이틀 묶음 TRIP + 하루 OTHER, 나 = 하루 FRIEND. 가의 day(5)에는 손으로 넣은 휴무 줄이 있다 */
async function seed() {
  const ga = await member(HA, '가직원')
  const na = await member(HA, '나직원')
  await put(HA, TRIP, [annual(ga, day(0), { memo: '여행' }), annual(ga, day(1), { memo: '여행' })])
  await put(HA, OTHER, [annual(ga, day(3))])
  await put(HA, FRIEND, [annual(na, day(0))])
  await db.query(`insert into public.calendar_allday (hospital_id, day, type, staff_id, staff_name) values ($1, $2, 'off', $3, '가직원')`, [HA, day(5), `m-${ga.replaceAll('-', '')}`])
  // 구글에는 이미 다 보낸 때(다시 보낼 것 없음)
  await db.query(`update public.gcal_off_days set wait = false, wait_at = null, g_event_id = 'sskoff' || to_char(day, 'YYYYMMDD') where hospital_id = $1`, [HA])
  return { ga, na }
}

/** 운영자 눈으로 본 그 병원 휴가 · 예약 달력 휴무 줄(번호까지) · 구글 off 날(다시 보낼 것인지, 이은 구글 줄) 모두 */
async function stateOf(h: string) {
  await operator()
  return {
    leaves: await rows(`select id, group_id, staff_id, day::text as day, kind, part, paid, memo from public.staff_leaves where hospital_id = $1 order by staff_id, day`, [h]),
    offs: await rows(`select id, day::text as day, staff_name, part, leave_id from public.calendar_allday where hospital_id = $1 and type = 'off' order by staff_name, day`, [h]),
    google: await rows(`select day::text as day, wait, wait_at, g_event_id from public.gcal_off_days where hospital_id = $1 order by day`, [h]),
  }
}
const daysOf = (state: Awaited<ReturnType<typeof stateOf>>, group: string) => state.leaves.filter((l) => l.group_id === group).map((l) => l.day)

const replace = (group: string | null, list: unknown) =>
  rows(`select id, group_id, staff_id, day::text as day, kind, part, paid, memo from public.replace_staff_leaves($1::uuid, $2::jsonb)`, [group, list === null ? null : JSON.stringify(list)])

describe('AC-20201.5 파일 · 두 번 붙이기 · 권한', SLOW, () => {
  it('AC-20201.5: 파일이 있고 LF이며 머리 주석에 명세 번호 · 두 번 · 차례가 있다', () => {
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of ['leave-keep', 'REQ-20201', '20261121000000_staff.sql', '두 번', '먼저', 'replace_staff_leaves']) expect(head, word).toContain(word)
  })

  it('AC-20201.5: 두 번 붙여도 오류가 없고 모양이 같으며, 휴가 표의 권한 · 정책은 그대로다', () => {
    expect(errors).toEqual([])
    expect(before.functions).toEqual([])
    expect(first.functions).toHaveLength(1)
    expect(second).toEqual(first)
    expect({ ...first, functions: [] }).toEqual(before)
    expect(TOP).not.toMatch(/\b(drop|alter|truncate|delete|update|insert|create\s+table|create\s+policy)\b/i)
  })

  it('AC-20201.5: 부른 사람 권한 · search_path 빈 값이고 실행은 authenticated만이다', () => {
    const [fn] = first.functions
    expect([fn.args, fn.definer, fn.volatility, fn.config]).toEqual(['p_group uuid, p_rows jsonb', false, 'v', ['search_path=""']])
    expect(fn.acl).toMatch(/authenticated=X/)
    expect(fn.acl).not.toMatch(/anon=/)
    expect(fn.acl).not.toMatch(/[{,]=X/)
  })
})

describe('AC-20201.1 휴가 고치기', SLOW, () => {
  it('AC-20201.1: 옛 줄이 지워지고 새 줄이 같은 묶음 번호로 들어가며, 예약 달력 휴무 줄도 새 날로 바뀐다. 나머지는 그대로다', async () => {
    const { ga } = await seed()
    const old = await stateOf(HA)
    await become('a')
    const answer = await replace(TRIP, [annual(ga, day(1), { kind: 'half', part: 'am' }), annual(ga, day(2), { memo: '바꿈' })])
    expect(answer).toEqual([
      { id: expect.any(String), group_id: TRIP, staff_id: ga, day: day(1), kind: 'half', part: 'am', paid: true, memo: null },
      { id: expect.any(String), group_id: TRIP, staff_id: ga, day: day(2), kind: 'annual', part: null, paid: true, memo: '바꿈' },
    ])
    const now = await stateOf(HA)
    const rest = (state: typeof now) => state.leaves.filter((l) => l.group_id !== TRIP)
    expect(now.leaves.filter((l) => l.group_id === TRIP)).toEqual(answer)
    expect(rest(now)).toEqual(rest(old))
    // 이어지지 않은 직원은 하루 종일 휴가만 휴무 줄이 있다(반차 없음). 손으로 넣은 day(5) 줄은 번호까지 그대로다
    expect(now.offs.map((o) => [o.staff_name, o.day])).toEqual([['가직원', day(2)], ['가직원', day(3)], ['가직원', day(5)], ['나직원', day(0)]])
    const hand = (state: typeof now) => state.offs.filter((o) => o.leave_id === null)
    expect(hand(now)).toHaveLength(1)
    expect(hand(now)).toEqual(hand(old))
    // 옛 날 둘과 새로 하루 종일인 날만 구글에 다시 보낼 것이고, 이은 구글 줄은 그대로다
    expect(old.google.map((g) => g.wait)).toEqual([false, false, false, false])
    expect(now.google.filter((g) => g.wait).map((g) => g.day)).toEqual([day(0), day(1), day(2)])
    expect(now.google.filter((g) => g.day !== day(2)).map((g) => g.g_event_id)).toEqual(old.google.map((g) => g.g_event_id))
  })

  it('AC-20201.1: 같은 날 그대로 종류만 바꿔도 된다', async () => {
    const { ga } = await seed()
    await become('a')
    await replace(TRIP, [annual(ga, day(0), { kind: 'sick', paid: false }), annual(ga, day(1), { kind: 'sick', paid: false })])
    const now = await stateOf(HA)
    expect(now.leaves.filter((l) => l.group_id === TRIP).map((l) => [l.day, l.kind, l.paid])).toEqual([[day(0), 'sick', false], [day(1), 'sick', false]])
    expect(now.offs.filter((o) => o.staff_name === '가직원').map((o) => o.day)).toEqual([day(0), day(1), day(3), day(5)])
  })
})

describe('AC-20201.2 실패하면 모두 그대로', SLOW, () => {
  it.each<[string, string, (ga: string) => unknown[]]>([
    ['그날 다른 묶음 휴가가 있음', '23505', (ga) => [annual(ga, day(2)), annual(ga, day(3))]],
    ['새 줄끼리 같은 날', '23505', (ga) => [annual(ga, day(2)), annual(ga, day(2))]],
    ['반차인데 오전 · 오후 없음', '23514', (ga) => [annual(ga, day(2)), annual(ga, day(4), { kind: 'half' })]],
    ['날짜가 빠짐', '23502', (ga) => [annual(ga, day(2)), { ...annual(ga, day(4)), day: null }]],
  ])('AC-20201.2: %s(%s)이면 옛 휴가와 달력 휴무 줄이 번호까지 그대로다', async (_why, code, list) => {
    const { ga } = await seed()
    const old = await stateOf(HA)
    await become('a')
    expect(await codeOf(() => replace(TRIP, list(ga)))).toBe(code)
    expect(await stateOf(HA)).toEqual(old)
    expect(daysOf(old, TRIP)).toEqual([day(0), day(1)])
  })
})

describe('AC-20201.3 틀린 인자', SLOW, () => {
  it.each<[string, string | null, unknown]>([
    ['묶음 번호 null', null, 'rows'],
    ['줄 목록 null', TRIP, null],
    ['배열이 아님', TRIP, { day: '2026-12-30' }],
    ['글자', TRIP, 'x'],
    ['빈 배열', TRIP, []],
  ])('AC-20201.3: %s이면 22023이고 아무 줄도 지워지지 않는다', async (_why, group, list) => {
    const { ga } = await seed()
    const old = await stateOf(HA)
    await become('a')
    expect(await codeOf(() => replace(group, list === 'rows' ? [annual(ga, day(2))] : list))).toBe('22023')
    expect(await stateOf(HA)).toEqual(old)
  })
})

describe('AC-20201.4 남의 휴가 · 권한', SLOW, () => {
  it.each<[string, string, Who, boolean]>([
    ['다른 병원 원장', '23503', 'b', false],
    ['데스크', '42501', 'desk', false],
    ['승인 대기 원장', '42501', 'waiting', false],
    ['병원 없음', '42501', 'nobody', false],
    ['다른 의원을 보는 중인 관리자', '42501', 'admin', true],
  ])('AC-20201.4: %s: 남의 묶음 번호와 그 병원 직원으로 부르면 %s이고 그 묶음은 그대로다', async (_name, code, who, viewing) => {
    const { ga } = await seed()
    const old = await stateOf(HA)
    await become(who, viewing)
    expect(await codeOf(() => replace(TRIP, [annual(ga, day(2))]))).toBe(code)
    expect(await stateOf(HA)).toEqual(old)
  })

  it('AC-20201.4: 다른 의원을 보는 중인 관리자는 자기 병원 휴가도 고치지 못한다(42501)', async () => {
    const own = await member(hospital('admin'), '라직원')
    await put(hospital('admin'), FRIEND, [annual(own, day(0))])
    const old = await stateOf(hospital('admin'))
    await become('admin', true)
    expect(await codeOf(() => replace(FRIEND, [annual(own, day(2))]))).toBe('42501')
    expect(await stateOf(hospital('admin'))).toEqual(old)
  })

  it('AC-20201.4: 다른 병원 원장이 같은 묶음 번호와 자기 직원으로 불러도 남의 묶음은 그대로다', async () => {
    await seed()
    const own = await member(HB, '비직원')
    const old = await stateOf(HA)
    await become('b')
    await replace(TRIP, [annual(own, day(2))])
    expect(await stateOf(HA)).toEqual(old)
    expect(daysOf(await stateOf(HB), TRIP)).toEqual([day(2)])
  })

  it('AC-20201.4: anon은 부를 권한이 없다', async () => {
    const { ga } = await seed()
    await become('anon')
    expect(await codeOf(() => replace(TRIP, [annual(ga, day(2))]))).toBe('42501')
  })
})

describe('AC-20201.6 같은 순간에 고치기', SLOW, () => {
  // 시험 DB는 연결이 하나라 두 PC를 겹쳐 돌릴 수 없다. 거래가 끝날 때까지 묶음마다 다른 잠금을 쥐는지로 본다
  it('AC-20201.6: 고치는 거래는 그 묶음의 잠금을 끝날 때까지 쥐고, 묶음이 다르면 잠금도 다르다', async () => {
    const { ga } = await seed()
    const held = async (group: string, on: string) => {
      await become('a')
      await db.exec('begin')
      await replace(group, [annual(ga, on)])
      const locks = await rows(`select classid::text as a, objid::text as b, mode, granted from pg_locks where locktype = 'advisory'`)
      await db.exec('commit')
      return locks
    }
    const trip = await held(TRIP, day(2))
    expect(trip).toEqual([{ a: expect.any(String), b: expect.any(String), mode: 'ExclusiveLock', granted: true }])
    expect(await held(TRIP, day(4))).toEqual(trip)
    expect(await held(OTHER, day(6))).not.toEqual(trip)
    await operator()
    expect(await rows(`select 1 from pg_locks where locktype = 'advisory'`)).toEqual([])
  })

  it('AC-20201.6: 잠금은 지우기보다 먼저다', () => {
    const body = MIGRATION.replace(/--.*$/gm, '')
    expect(body.indexOf('pg_advisory_xact_lock')).toBeGreaterThan(-1)
    expect(body.indexOf('pg_advisory_xact_lock')).toBeLessThan(body.indexOf('delete from'))
  })
})
