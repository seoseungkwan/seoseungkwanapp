import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 카톡알림 3차 DB(spec kakao-alimtalk REQ-11301 · 11305 · 11319 · 11321, design.md 3-7): 문구 '지난 예정일 안내'(late), 단계 late,
// 정기 주사 명단에서 고른 분의 보낼 줄을 만드는 kakao_add_late.
// kakao.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에 앞 모든 migration → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않는다.
// 이미 켠 의원의 빈 줄 채우기는 '이 파일 앞까지'만 돌린 DB에 병원을 심고 본다. 사람 · 차트번호 · 병원은 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261212120000_kakao_late.sql'
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '함수가 없다'로 실패한다
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
// 주석과 함수 몸통($$ … $$)을 뺀 글자(맨 위 문장만 본다)
const TOP = MIGRATION.split('\n')
  .map((line) => line.replace(/--.*$/, ''))
  .join('\n')
  .replace(/\$\$[\s\S]*?\$\$/g, "''")

const SUPABASE_MOCK = `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  -- Supabase는 public에 새로 만든 표·함수·순서표에 anon·authenticated 모든 권한을 준다(migration이 거둬야 한다)
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (
    id uuid primary key,
    email text,
    last_sign_in_at timestamptz,
    raw_app_meta_data jsonb not null default '{}',
    email_confirmed_at timestamptz
  );
  create function auth.jwt() returns jsonb language sql stable
    as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  create schema storage;
  grant usage on schema storage to anon, authenticated;
  create table storage.buckets (
    id text primary key, name text not null, owner uuid, created_at timestamptz default now(), updated_at timestamptz default now(),
    public boolean default false, file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text not null,
    owner uuid default auth.uid(), created_at timestamptz default now(), updated_at timestamptz default now(), metadata jsonb,
    unique (bucket_id, name)
  );
  alter table storage.buckets enable row level security;
  alter table storage.objects enable row level security;
  grant select, insert, update, delete on table storage.buckets, storage.objects to anon, authenticated;
  create function storage.foldername(name text) returns text[] language plpgsql as $$
  declare _parts text[];
  begin
    select string_to_array(name, '/') into _parts;
    return _parts[1:array_length(_parts, 1) - 1];
  end $$;
`
const OP = '00000000-0000-4000-8000-0000000000ff'
const MULTI_ADMIN_SEED = `
  insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}');
  insert into public.admins (user_id) values ('${OP}');
`

const A = '00000000-0000-4000-8000-0000000000a1' // 관리자이자 병원 HA 원장
const B = '00000000-0000-4000-8000-0000000000b1' // 다른 병원 HB 원장(관리자가 보는 의원)
const C = '00000000-0000-4000-8000-0000000000c1' // 아직 안 켠 병원 HC 원장
const D = '00000000-0000-4000-8000-0000000000d1' // 문구가 20개 다 찬 병원 HD 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const HC = hospitalOf(C)
const HD = hospitalOf(D)
const EMAIL: Record<string, string> = { [A]: 'a-admin@fake.test', [B]: 'b-clinic@fake.test', [C]: 'c-clinic@fake.test', [D]: 'd-clinic@fake.test', [K]: 'desk-a@fake.test' }
const VIEW_KEY = '30000000-0000-4000-8000-000000000001'
const VIEWING = JSON.stringify({ 'x-ssk-view': VIEW_KEY })
const LATE_BODY = '안녕하세요 {환자명}님, {병원명}입니다.\n\n주사 치료 예정일이 지나 알려 드립니다.\n\n▶ 예정일: {예약일시}\n\n시간을 정하시려면 {병원전화}로 전화 주세요.'

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }

let db: PGlite
let TODAY = ''
type Shape = Awaited<ReturnType<typeof shapeOf>>
let before: Shape
let first: Shape
let second: Shape
/** 이 파일을 붙이기 전에 이미 켜 둔 세 의원의 문구(붙인 뒤) */
let filled: Row[] = []

function day(offset: number) {
  const d = new Date(`${TODAY}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}

async function operator() {
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}
async function become(user: string, headers: string | null = null) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, email: EMAIL[user] })])
  if (headers !== null) await db.query(`select set_config('request.headers', $1, false)`, [headers])
  await db.exec('set role authenticated')
}
async function rows(sql: string, params: unknown[] = []) {
  return (await db.query<Row>(sql, params)).rows
}
/** 문장 하나의 결과: 'ok' 또는 'error <오류 번호>' */
async function outcome(run: () => Promise<unknown>) {
  try {
    await run()
    return 'ok'
  } catch (error) {
    return `error ${(error as { code?: string }).code ?? '?'}`
  }
}
async function seedClinics() {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const user of [A, B, C, D, K]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [user, EMAIL[user]])
    if (user === K) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, 'approved')`, [hospitalOf(user), user, EMAIL[user]])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [A])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk-a@fake.test')`, [HA])
  await db.query(`insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)`, [VIEW_KEY, A, HB])
}
async function start(user: string) {
  await become(user)
  await rows('select public.kakao_start()')
}

async function shapeOf(target: PGlite) {
  await target.exec('reset role; reset request.jwt.claims; reset request.headers')
  const q = async (sql: string) => (await target.query<Row>(sql)).rows
  return {
    columns: await q(
      `select table_name, column_name, data_type, is_nullable, column_default, is_generated from information_schema.columns
       where table_schema = 'public' order by 1, ordinal_position`,
    ),
    constraints: await q(
      `select conrelid::regclass::text as tbl, conname, contype, pg_get_constraintdef(oid) as def from pg_constraint
       where connamespace = 'public'::regnamespace order by 1, 2`,
    ),
    access: await q(
      `select c.relname, c.relrowsecurity, (select array_agg(item::text order by item::text) from unnest(c.relacl) item) as acl,
              (select array_agg(a.attname || ':' || coalesce(a.attacl::text, '') order by a.attnum) from pg_attribute a
                where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns
       from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'S') order by 1`,
    ),
    indexes: await q(`select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' order by 1, 2`),
    policies: await q(`select schemaname, tablename, policyname, cmd, permissive, roles::text[] as roles, qual, with_check from pg_policies order by 1, 2, 3`),
    triggers: await q(`select tgrelid::regclass::text as tbl, tgname, pg_get_triggerdef(oid) as def from pg_trigger where not tgisinternal order by 1, 2`),
    functions: await q(
      `select p.oid::regprocedure::text as fn, pg_get_functiondef(p.oid) as def, p.prosecdef as definer, p.proconfig as config,
              (select array_agg(item::text order by item::text) from unnest(p.proacl) item) as acl
       from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' order by 1`,
    ),
  }
}

beforeAll(async () => {
  db = await PGlite.create()
  TODAY = String((await rows(`select ((now() at time zone 'Asia/Seoul')::date)::text as d`))[0]?.d)
  await db.exec(SUPABASE_MOCK)
  for (const name of CHAIN_NAMES) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(MULTI_ADMIN_SEED)
    await db.exec(read(`./migrations/${name}`))
  }
  // 이 파일 앞까지만 있는 DB에서 이미 켠 세 의원: A는 문구를 고쳤고, D는 문구가 20개 다 찼다. C는 안 켰다
  await seedClinics()
  for (const user of [A, B, D]) await start(user)
  await operator()
  await db.query(`update public.kakao_templates set body = '고친 {환자명}님' where hospital_id = $1 and id = 'inj'`, [HA])
  await db.query(`insert into public.kakao_templates (hospital_id, id, name, body, sort) select $1, 'x' || n, '더한 문구', '글', 5 + n from generate_series(1, 15) n`, [HD])
  before = await shapeOf(db)
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  await operator()
  filled = await rows('select hospital_id, id, name, body, solapi_id, builtin, sort from public.kakao_templates order by hospital_id, sort, id')
}, 300_000)

afterAll(async () => {
  await db.close()
})

beforeEach(async () => {
  await seedClinics()
  await start(A)
}, 60_000)

describe('AC-11305.1 지난 예정일 안내 문구', SLOW, () => {
  const ids = (hospital: string) => filled.filter((t) => t.hospital_id === hospital).map((t) => t.id)

  it('AC-11305.1: 이미 켠 의원에 지난 예정일 안내가 주사 예정일 안내 바로 뒤에 한 줄 생기고, 고친 문구는 그대로다', () => {
    expect(ids(HA)).toEqual(['ok', 'pre', 'day', 'inj', 'late', 'fu'])
    expect(ids(HB)).toEqual(['ok', 'pre', 'day', 'inj', 'late', 'fu'])
    expect(filled.find((t) => t.hospital_id === HA && t.id === 'inj')?.body).toBe('고친 {환자명}님')
    expect(filled.find((t) => t.hospital_id === HA && t.id === 'late')).toEqual({ hospital_id: HA, id: 'late', name: '지난 예정일 안내', body: LATE_BODY, solapi_id: null, builtin: true, sort: 3 })
  })

  it('AC-11305.1: 안 켠 의원에는 아무것도 생기지 않고, 문구가 20개 다 찬 의원은 건너뛴다(파일이 멈추지 않는다)', () => {
    expect(ids(HC)).toEqual([])
    expect(ids(HD)).toHaveLength(20)
    expect(ids(HD)).not.toContain('late')
  })

  it('AC-11301.4: 처음 여는 의원은 문구 여섯이 시안 글 · 시안 차례 그대로 생긴다. 문구가 다 찬 의원도 카톡알림이 열린다', async () => {
    const mock = read('../docs/mockups/kakao-alimtalk/index.html')
    const texts = [...mock.matchAll(/\{ id: '(\w+)', name: '([^']+)', when: '[^']+', body: '([^']+)' \}/g)].map((m) => ({ id: m[1], name: m[2], body: String(m[3]).replaceAll('\\n', '\n') }))
    expect(texts).toHaveLength(6)
    await start(C)
    expect(await rows('select id, name, body from public.kakao_templates order by sort, id')).toEqual(texts)
    await operator()
    await db.query(`delete from public.kakao_templates where hospital_id = $1 and id = 'late'`, [HC])
    await db.query(`insert into public.kakao_templates (hospital_id, id, name, body, sort) select $1, 'x' || n, '더한 문구', '글', 5 + n from generate_series(1, 15) n`, [HC])
    await become(C)
    expect(await outcome(() => rows('select public.kakao_start()'))).toBe('ok')
    expect(await rows('select count(*)::int as n from public.kakao_templates')).toEqual([{ n: 20 }])
  })

  it('AC-11301.4: 다시 열어도 고친 지난 예정일 안내가 처음 글로 돌아가지 않는다', async () => {
    await become(A)
    await db.query(`update public.kakao_templates set body = '새 글 {환자명}' where id = 'late'`)
    await rows('select public.kakao_start()')
    expect(await rows(`select body from public.kakao_templates where id = 'late'`)).toEqual([{ body: '새 글 {환자명}' }])
  })
})

describe('AC-11319.2 두 번 실행 · 권한 · 바꾸는 것', SLOW, () => {
  const KEY: Record<keyof Shape, string[]> = {
    columns: ['table_name', 'column_name'],
    constraints: ['tbl', 'conname'],
    access: ['relname'],
    indexes: ['indexname'],
    policies: ['tablename', 'policyname'],
    triggers: ['tbl', 'tgname'],
    functions: ['fn'],
  }
  const changed = (part: keyof Shape) => {
    const key = (row: Row) => KEY[part].map((k) => String(row[k])).join('/')
    const was = new Map(before[part].map((row) => [key(row), JSON.stringify(row)]))
    const now = new Map(first[part].map((row) => [key(row), JSON.stringify(row)]))
    return [...new Set([...was.keys(), ...now.keys()])].filter((k) => was.get(k) !== now.get(k)).sort()
  }

  it('AC-11319.2: 두 번 돌려도 그대로고, 바뀌는 것은 단계 목록 둘 · kakao_start · 새 함수 하나뿐이다(예약 표 · 트리거 · 정책 · 권한 그대로)', () => {
    expect(second).toEqual(first)
    expect(changed('constraints')).toEqual(['kakao_msgs/kakao_msgs_no_name', 'kakao_msgs/kakao_msgs_stage_check'])
    expect(changed('functions')).toEqual(['kakao_add_late(date,text,jsonb)', 'kakao_start()'])
    for (const part of ['columns', 'access', 'indexes', 'policies', 'triggers'] as const) expect(changed(part), part).toEqual([])
    expect(TOP).not.toMatch(/calendar_appts|drop\s+table|delete\s+from|truncate/i)
  })

  it('AC-11319.2: 새 함수는 정의자 · search_path 빈 값이고 authenticated만 실행한다(anon · public 없음)', () => {
    const made = first.functions.find((f) => f.fn === 'kakao_add_late(date,text,jsonb)')
    expect(made).toMatchObject({ definer: true, config: ['search_path=""'] })
    const acl = (made?.acl as string[]).join(' ')
    expect(acl).toContain('authenticated=X')
    expect(acl).not.toMatch(/anon=|(^| )=X/)
    const startAcl = (fn: Shape) => fn.functions.find((f) => f.fn === 'kakao_start()')?.acl
    expect(startAcl(first)).toEqual(startAcl(before))
  })
})

describe('AC-11321.5 고른 분의 보낼 줄 만들기', SLOW, () => {
  type Item = { chart: string; day: string; template: string }
  const item = (chart: string, on: string, template = on < TODAY ? 'late' : 'inj'): Item => ({ chart, day: on, template })
  const add = async (send: string | null, when: string, items: unknown, user = K) => {
    await become(user)
    return (await rows('select public.kakao_add_late($1, $2, $3) as r', [send, when, JSON.stringify(items)]))[0]?.r
  }
  const lines = async () => {
    await operator()
    return rows(
      `select person, chart, name, day::text as day, stage, template, state, to_char(due_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') as due from public.kakao_msgs where hospital_id = $1 order by person, day, stage`,
      [HA],
    )
  }

  it('AC-11321.5: 지난 예정일은 late, 오늘부터는 one 줄이다. 오실 날은 그 예정일이고 이름은 비어 있다. 보낼 때는 고른 날 + 설정 시각이다', async () => {
    expect(await add(day(1), 'day', [item('1', day(-65)), item('2', day(0)), item('3', day(10))])).toEqual({ made: 3, appt: 0, again: 0 })
    expect(await lines()).toEqual(
      [
        ['1', day(-65), 'late', 'late'],
        ['2', day(0), 'one', 'inj'],
        ['3', day(10), 'one', 'inj'],
      ].map(([chart, on, stage, template]) => ({ person: `c:${chart}`, chart, name: null, day: on, stage, template, state: 'wait', due: `${day(1)} 08:00` })),
    )
    expect(await add(day(1), 'pre', [item('4', day(-1))], A)).toEqual({ made: 1, appt: 0, again: 0 })
    expect((await lines()).find((m) => m.chart === '4')).toMatchObject({ due: `${day(1)} 20:00`, stage: 'late' })
  })

  it("AC-11321.5: '지금'은 만들자마자 기록만이 된다(시험판 — 어디로도 안 나간다)", async () => {
    expect(await add(null, 'now', [item('1', day(-65)), item('2', day(3))])).toEqual({ made: 2, appt: 0, again: 0 })
    expect((await lines()).map((m) => [m.chart, m.stage, m.state])).toEqual([
      ['1', 'late', 'rec'],
      ['2', 'one', 'rec'],
    ])
  })

  it('AC-11321.5: 예정일 전에 이미 안내를 만든 분도 지난 뒤 한 번 더 만든다. 같은 예정일의 지난 안내는 한 번뿐이다', async () => {
    await operator()
    await db.query(`insert into public.kakao_msgs (hospital_id, person, chart, day, stage, template, due_at, state, done_at) values ($1, 'c:1', '1', $2, 'one', 'inj', now() - interval '9 days', 'rec', now())`, [HA, day(-8)])
    expect(await add(null, 'now', [item('1', day(-8))])).toEqual({ made: 1, appt: 0, again: 0 })
    expect(await add(null, 'now', [item('0001', day(-8))])).toEqual({ made: 0, appt: 0, again: 1 })
    expect((await lines()).map((m) => [m.stage, m.state])).toEqual([
      ['late', 'rec'],
      ['one', 'rec'],
    ])
  })

  it('AC-11321.5: 같은 분 두 줄은 먼저 온 한 줄만 만들고, 그 예정일에 산 예약이 있는 분은 뺀다(다른 날 예약은 빼지 않는다)', async () => {
    await become(A)
    for (const [chart, on] of [['7', day(5)], ['8', day(6)]] as const)
      await db.query(
        `insert into public.calendar_appts (day, start_min, len_min, name, chart, staff_id, staff_name, staff_mark, kind_id, kind_name, memo, status) values ($1, 600, 30, '가나다', $2, 's1', '한치료', '한', 'dosu', '도수', '', 'auto')`,
        [on, chart],
      )
    expect(await add(day(1), 'day', [item('5', day(-20)), item('05', day(-3)), item('7', day(5)), item('8', day(5))])).toEqual({ made: 2, appt: 1, again: 1 })
    expect((await lines()).filter((m) => m.stage === 'one' || m.stage === 'late').map((m) => [m.person, m.day])).toEqual([
      ['c:5', day(-20)],
      ['c:8', day(5)],
    ])
  })

  it('AC-11321.5: 취소했거나 보내지 않기 한 줄은 같은 줄이 새 때로 다시 대기가 된다. 대기 중인 줄은 그대로다', async () => {
    await add(day(1), 'day', [item('1', day(-5)), item('2', day(-5)), item('3', day(-5))])
    await operator()
    await db.exec(`update public.kakao_msgs set state = 'skip', done_at = now() where chart = '1'; update public.kakao_msgs set state = 'cancel', why = 'appt', done_at = now() where chart = '2'`)
    expect(await add(day(1), 'pre', ['1', '2', '3'].map((c) => item(c, day(-5))))).toEqual({ made: 2, appt: 0, again: 1 })
    expect((await lines()).map((m) => [m.chart, m.state, m.due])).toEqual([
      ['1', 'wait', `${day(1)} 20:00`],
      ['2', 'wait', `${day(1)} 20:00`],
      ['3', 'wait', `${day(1)} 08:00`],
    ])
  })

  it('AC-11321.5: 예약을 넣어 다시 맞춰도 지난 예정일 줄은 그대로 남는다', async () => {
    await add(day(1), 'day', [item('1', day(-5))])
    await become(A)
    await db.query(
      `insert into public.calendar_appts (day, start_min, len_min, name, chart, staff_id, staff_name, staff_mark, kind_id, kind_name, memo, status) values ($1, 600, 30, '가나다', '1', 's1', '한치료', '한', 'dosu', '도수', '', 'auto')`,
      [day(3)],
    )
    await rows('select public.kakao_tick(null)')
    expect((await lines()).find((m) => m.stage === 'late')).toMatchObject({ chart: '1', state: 'wait' })
  })

  it('AC-11321.6: 너무 먼 예정일 · 지난 때 · 모레 · 칸이 더 있음 · 200개 초과 · 없는 문구 · 없는 날짜는 22023이고 한 줄도 안 생긴다', async () => {
    const many = Array.from({ length: 201 }, (_, i) => item(String(i + 1), day(-3)))
    const good = item('1', day(-3))
    const bad: [string | null, string | null, unknown][] = [
      [null, 'now', [item('1', day(-731))]],
      [null, 'now', [item('1', day(367), 'inj')]],
      [day(-1), 'day', [good]],
      [day(2), 'day', [good]],
      [null, 'day', [good]],
      [day(0), 'now', [good]],
      [day(1), 'later', [good]],
      [day(1), null, [good]],
      [null, 'now', []],
      [null, 'now', {}],
      [null, 'now', null],
      [null, 'now', many],
      [null, 'now', ['1']],
      [null, 'now', [good, { ...good, name: '가나다' }]],
      [null, 'now', [{ chart: '1', template: 'late' }]],
      [null, 'now', [{ ...good, day: 20261201 }]],
      [null, 'now', [{ ...good, day: '2026-02-31' }]],
      [null, 'now', [{ ...good, day: '내일' }]],
      [null, 'now', [{ ...good, chart: 1 }]],
      [null, 'now', [{ ...good, chart: '01012345678' }]],
      [null, 'now', [{ ...good, template: 'nothere' }]],
    ]
    for (const [send, when, items] of bad) {
      await become(A)
      expect(await outcome(() => rows('select public.kakao_add_late($1, $2, $3)', [send, when, JSON.stringify(items)])), JSON.stringify([send, when, items]).slice(0, 120)).toBe('error 22023')
    }
    // 오늘의 이미 지난 시각도 안 된다
    await operator()
    await db.query(`update public.kakao_settings set day_at = '06:00', pre_at = '06:00' where hospital_id = $1`, [HA])
    const passed = (await rows(`select (now() at time zone 'Asia/Seoul')::time > '06:00' as p`))[0]?.p === true
    await become(A)
    expect(await outcome(() => rows('select public.kakao_add_late($1, $2, $3)', [day(0), 'day', JSON.stringify([good])]))).toBe(passed ? 'error 22023' : 'ok')
    if (passed) expect(await lines()).toEqual([])
    expect(await add(null, 'now', many.slice(0, 200))).toMatchObject({ appt: 0 })
  })

  it('AC-11321.6: 다른 의원을 보는 중 · 안 켠 의원 · 로그인 전에는 42501이고, 줄은 부른 사람 병원에만 생긴다', async () => {
    const call = () => rows('select public.kakao_add_late(null, $1, $2)', ['now', JSON.stringify([item('1', day(-3))])])
    await become(A, VIEWING)
    expect(await outcome(call)).toBe('error 42501')
    await become(C)
    expect(await outcome(call)).toBe('error 42501')
    await operator()
    await db.exec('set role anon')
    expect(await outcome(call)).toBe('error 42501')
    await start(B)
    expect(await outcome(call)).toBe('ok')
    await operator()
    expect(await rows('select hospital_id, count(*)::int as n from public.kakao_msgs group by 1')).toEqual([{ hospital_id: HB, n: 1 }])
  })
})
