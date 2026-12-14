import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// 환자 탭 명단에서 환자에게 카톡 보내기 DB(spec kakao-fu-send REQ-15001 · REQ-15002, design.md 2): 방식 'live'와 켜는 조건 셋, 한 분 차지하기(kakao_send_claim).
// kakaoTalk.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에 앞 모든 migration → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않는다.
// PGlite의 now()는 Node의 Date.now를 읽는다 — 밤 · 켠 첫날은 Date.now만 바꿔 시험한다(SQL에 시험용 길을 두지 않는다).
// 사람 · 차트번호 · 병원 · 채널 · 문구 번호는 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261215150000_kakao_send.sql'
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '칸 · 함수가 없다'로 실패한다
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
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const EMAIL: Record<string, string> = { [A]: 'a-admin@fake.test', [B]: 'b-clinic@fake.test', [K]: 'desk-a@fake.test' }
const VIEW_KEY = '30000000-0000-4000-8000-000000000001'
const VIEWING = JSON.stringify({ 'x-ssk-view': VIEW_KEY })
const PC = '0123456789abcdef'
const PC2 = 'fedcba9876543210'
const CHANNEL = 'KA01PF_fake-channel'
const SOLAPI = 'KA01TP_fake-template'
const LINK = { channelId: CHANNEL, vars: { 이름: '환자명', 예약일시: '예약일시' }, title: '내원 예정일 안내', sub: null }

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }

let db: PGlite
let TODAY = ''
type Shape = Awaited<ReturnType<typeof shapeOf>>
let before: Shape
let first: Shape
let second: Shape
/** 이 파일을 붙이기 전에 있던 줄(앞)과 두 번 붙인 뒤(뒤) */
type Kept = { settings: Row[]; templates: Row[]; msgs: Row[] }
let was: Kept
let now: Kept

async function operator() {
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}
async function become(user: string, headers: string | null = null) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, email: EMAIL[user] })])
  if (headers !== null) await db.query(`select set_config('request.headers', $1, false)`, [headers])
  await db.exec('set role authenticated')
}
type Actor = 'owner' | 'desk' | 'other' | 'viewer' | 'anon'
const ACTORS: readonly Actor[] = ['owner', 'desk', 'other', 'viewer', 'anon']
async function act(actor: Actor) {
  if (actor === 'anon') {
    await operator()
    await db.exec('set role anon')
  } else if (actor === 'viewer') await become(A, VIEWING)
  else await become({ owner: A, desk: K, other: B }[actor])
}
async function rows(sql: string, params: unknown[] = []) {
  return (await db.query<Row>(sql, params)).rows
}
/** 함수 하나의 답(칸 r) */
const call = async (sql: string, params: unknown[] = []) => (await rows(`select ${sql} as r`, params))[0]?.r as Row | null | undefined
/** 문장 하나의 결과: 'ok <바뀐 줄 수>' 또는 'error <오류 번호>' */
async function outcome(sql: string, params: unknown[] = []) {
  try {
    return `ok ${(await db.query(sql, params)).affectedRows ?? 0}`
  } catch (error) {
    return `error ${(error as { code?: string }).code ?? '?'}`
  }
}
async function seedClinics() {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const user of [A, B, K]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [user, EMAIL[user]])
    if (user === K) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, 'approved')`, [hospitalOf(user), user, EMAIL[user]])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [A])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk-a@fake.test')`, [HA])
  await db.query(`insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)`, [VIEW_KEY, A, HB])
  for (const user of [A, B]) {
    await become(user)
    await rows('select public.kakao_start()')
  }
}
async function setSettings(patch: Row, hospital = HA) {
  await operator()
  const keys = Object.keys(patch)
  await db.query(`update public.kakao_settings set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where hospital_id = $1`, [hospital, ...keys.map((k) => patch[k])])
}
/** 운영자가 그 문구를 잇는다 */
async function link(id: string, hospital = HA, talk: unknown = LINK) {
  await operator()
  await db.query('update public.kakao_templates set solapi_id = $3, talk = $4 where hospital_id = $1 and id = $2', [hospital, id, SOLAPI, JSON.stringify(talk)])
}
/** DB의 지금을 한국 그 날 그 시각으로 */
function clock(date: string, time: string) {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(`${date}T${time}+09:00`))
}
/** 오늘(TODAY)에서 며칠 뒤 */
const day = (n: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
/** 운영자가 카톡 줄 하나를 심는다(보낼 때 = 지금) */
async function seedMsg(chart: string, extra: Row = {}) {
  await operator()
  const row: Row = { hospital_id: HA, person: `c:${chart}`, chart, day: TODAY, stage: 'day', template: 'pre', due_at: new Date(Date.now()).toISOString(), ...extra }
  const keys = Object.keys(row)
  const [made] = await rows(`insert into public.kakao_msgs (${keys.join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, keys.map((k) => row[k]))
  return String(made?.id)
}
/** 도착한 시험 카톡 하나(어제) */
const seedTest = (extra: Row = {}) =>
  seedMsg('1', { person: 't:000000000001', chart: null, day: day(-1), stage: 'test', state: 'arrived', mode: 'me', msg_type: 'ATA', due_at: `${day(-1)}T12:00:00+09:00`, claimed_at: `${day(-1)}T12:00:00+09:00`, ...extra })
/** 켜는 조건 셋이 된 의원 */
async function ready() {
  for (const id of ['fu', 'pre', 'inj', 'late']) await link(id)
  await setSettings({ pc_tag: PC, channel_id: CHANNEL })
  await seedTest()
}
/** 며칠 전에 켠 의원(첫날 아님) */
async function live(patch: Row = {}) {
  await ready()
  await setSettings({ mode: 'live' })
  await setSettings({ live_day: day(-3), ...patch })
}
type Ask = { pc?: string | null; src?: string | null; chart?: string | null; day?: string | null; template?: string | null }
const CLAIM = 'public.kakao_send_claim($1, $2, $3, $4, $5)'
const argsOf = (ask: Ask) => {
  const a = { pc: PC, src: 'fu', chart: '101', day: day(1), template: 'fu', ...ask }
  return [a.pc, a.src, a.chart, a.day, a.template]
}
/** 원장이 한 분을 차지한다 */
async function claim(ask: Ask = {}, actor: Actor = 'owner') {
  await act(actor)
  return (await call(CLAIM, argsOf(ask))) as Row
}
async function refused(ask: Ask = {}, actor: Actor = 'owner') {
  await act(actor)
  return outcome(`select ${CLAIM}`, argsOf(ask))
}
async function report(id: unknown, arrived: boolean, type: string | null, code: string | null) {
  await act('owner')
  return call('public.kakao_report($1, $2, $3, $4, $5)', [id, PC, arrived, type, code])
}
async function sends() {
  await operator()
  return rows(`select * from public.kakao_msgs where stage = 'send' order by created_at, chart`)
}
async function appt(chart: string | null, on: string, extra: Row = {}) {
  await operator()
  const row: Row = { hospital_id: HA, day: on, start_min: 600, len_min: 10, name: '가짜환자', chart, staff_id: 's1', staff_name: '가짜', staff_mark: '가', kind_id: 'k1', kind_name: '도수', ...extra }
  const keys = Object.keys(row)
  const [made] = await rows(`insert into public.calendar_appts (${keys.join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, keys.map((k) => row[k]))
  return String(made?.id)
}
async function keptRows(): Promise<Kept> {
  await operator()
  return {
    settings: await rows('select * from public.kakao_settings order by hospital_id'),
    templates: await rows('select * from public.kakao_templates order by hospital_id, id'),
    msgs: await rows('select * from public.kakao_msgs order by id'),
  }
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
  clock(new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10), '10:00:00')
  db = await PGlite.create()
  TODAY = String((await rows(`select ((now() at time zone 'Asia/Seoul')::date)::text as d`))[0]?.d)
  await db.exec(SUPABASE_MOCK)
  for (const name of CHAIN_NAMES) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(MULTI_ADMIN_SEED)
    await db.exec(read(`./migrations/${name}`))
  }
  // 이 파일 앞까지만 있는 DB에서 이미 쓰던 의원: 시험 방식이고 보낸 기록이 있다
  await seedClinics()
  await operator()
  await setSettings({ mode: 'me', pc_tag: PC })
  await seedMsg('1', { state: 'arrived', msg_type: 'ATA', mode: 'me' })
  await seedMsg('2', { state: 'rec', mode: 'rec' })
  was = await keptRows()
  before = await shapeOf(db)
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  now = await keptRows()
}, 300_000)

afterAll(async () => {
  vi.restoreAllMocks()
  await db.close()
})

beforeEach(async () => {
  clock(TODAY, '10:00:00') // 시험마다 한국 낮 10시에서 시작한다
  await seedClinics()
}, 60_000)

describe('AC-15001 파일 · 두 번 실행', SLOW, () => {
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
    const old = new Map(before[part].map((row) => [key(row), JSON.stringify(row)]))
    const next = new Map(first[part].map((row) => [key(row), JSON.stringify(row)]))
    return [...new Set([...old.keys(), ...next.keys()])].filter((k) => old.get(k) !== next.get(k)).sort()
  }

  it('AC-15001.1: 줄 끝이 LF이고 표 · 칸 · 줄을 지우거나 예약 탭 표를 건드리는 문장이 없다', () => {
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    expect(MIGRATION).not.toMatch(/\bexecute\s+(format|')/i)
    expect(TOP).not.toMatch(/calendar_appts|drop\s+(table|column)|delete\s+from|truncate|\bdo\s+''/i)
  })

  it('AC-15001.1: 두 번 돌려도 그대로고 바뀌는 것은 정해 둔 것뿐이며 있던 줄은 그대로다', () => {
    expect(second).toEqual(first)
    expect(changed('columns')).toEqual(['kakao_msgs/src', 'kakao_settings/live_day'])
    expect(changed('constraints')).toEqual([
      'kakao_msgs/kakao_msgs_mode_check',
      'kakao_msgs/kakao_msgs_no_name',
      'kakao_msgs/kakao_msgs_src_check',
      'kakao_msgs/kakao_msgs_stage_check',
      'kakao_settings/kakao_settings_mode_check',
    ])
    expect(changed('functions')).toEqual(['kakao_live_guard()', 'kakao_send_claim(text,text,text,date,text)', 'kakao_settle(uuid)'])
    expect(changed('triggers')).toEqual(['kakao_settings/kakao_live_guard'])
    for (const part of ['indexes', 'policies'] as const) expect(changed(part), part).toEqual([])
    expect(now.settings).toEqual(was.settings.map((s) => ({ ...s, live_day: null })))
    expect(now.templates).toEqual(was.templates)
    expect(now.msgs).toEqual(was.msgs.map((m) => ({ ...m, src: null })))
    expect(was.msgs).toHaveLength(2)
  })

  it('AC-15001.1: 켜고 보낸 뒤에 다시 돌려도 방식 · 켠 날 · 보낸 기록이 남는다', async () => {
    await live()
    await claim()
    const old = await keptRows()
    await db.exec(MIGRATION)
    expect(await keptRows()).toEqual(old)
    expect(old.msgs.filter((m) => m.stage === 'send')).toHaveLength(1)
  })
})

describe('AC-15001.1 환자에게 보내기 켜기', SLOW, () => {
  const ON = `update public.kakao_settings set mode = 'live' where hospital_id = '${HA}'`

  it('AC-15001.1: 조건 셋이 다 되면 원장이 켜고 켠 한국 날짜가 적힌다. 껐다 켜도 처음 날짜 그대로다', async () => {
    await ready()
    clock(TODAY, '00:30:00')
    await act('owner')
    expect(await outcome(ON)).toBe('ok 1')
    const seen = async () => (await rows('select mode, live_day::text as d from public.kakao_settings'))[0]
    expect(await seen()).toEqual({ mode: 'live', d: TODAY })
    expect(await outcome(`update public.kakao_settings set mode = 'rec'`)).toBe('ok 1')
    clock(day(2), '10:00:00')
    expect(await outcome(ON)).toBe('ok 1')
    expect(await seen()).toEqual({ mode: 'live', d: TODAY })
  })

  it.each<[string, () => Promise<unknown>]>([
    ['보내는 PC', () => setSettings({ pc_tag: null })],
    ['채널', () => setSettings({ channel_id: null })],
    ['이은 문구', () => db.exec('update public.kakao_templates set solapi_id = null, talk = null')],
    ['도착한 시험 카톡(보냄까지만)', () => db.exec(`update public.kakao_msgs set state = 'sent'`)],
    ['도착한 시험 카톡(문자)', () => db.exec(`update public.kakao_msgs set msg_type = 'LMS'`)],
    ['도착한 시험 카톡(다른 의원 것)', () => db.query('update public.kakao_msgs set hospital_id = $1', [HB])],
  ])('AC-15001.1: %s이 없으면 22023이고 방식과 켠 날은 그대로다', async (_, breakIt) => {
    await ready()
    await breakIt()
    await act('owner')
    expect(await outcome(ON)).toBe('error 22023')
    expect(await rows('select mode, live_day from public.kakao_settings')).toEqual([{ mode: 'rec', live_day: null }])
  })

  it('AC-15001.1: 켠 날 · 명단 종류 칸은 원장도 못 고치고, 방식은 데스크 · 다른 병원 · 보는 중 · anon이 못 바꾼다', async () => {
    await ready()
    await act('owner')
    expect(await outcome(`update public.kakao_settings set live_day = '2020-01-01'`)).toBe('error 42501')
    expect(await outcome(`update public.kakao_msgs set src = 'fu'`)).toBe('error 42501')
    const found: Record<string, string> = {}
    for (const actor of ACTORS.slice(1)) {
      await act(actor)
      found[actor] = await outcome(ON)
    }
    expect(found).toEqual({ desk: 'ok 0', other: 'ok 0', viewer: 'ok 0', anon: 'error 42501' })
  })

  it('AC-15001.1: 켜진 뒤 조건이 깨져도 다른 설정을 고칠 수 있고 방식은 그대로다', async () => {
    await live()
    await db.exec('update public.kakao_templates set solapi_id = null, talk = null')
    await act('owner')
    expect(await outcome('update public.kakao_settings set day_limit = 10')).toBe('ok 1')
    expect(await rows('select mode from public.kakao_settings')).toEqual([{ mode: 'live' }])
  })
})

describe("AC-15001.3 'live'에서 저절로 만든 줄", SLOW, () => {
  const settle = async () => {
    await operator()
    await rows('select public.kakao_settle($1)', [HA])
  }

  it("AC-15001.3: 시각이 되면 기록만 남고(방식 'rec') 두 차지 함수는 null이다", async () => {
    await live()
    const id = await seedMsg('7')
    await act('owner')
    expect(await call('public.kakao_claim($1, false)', [PC])).toBeNull()
    expect(await call('public.kakao_claim($1, true)', [PC])).toBeNull()
    expect(await call('public.kakao_claim_talk($1, $2)', [PC, 'fu'])).toBeNull()
    await settle()
    expect(await rows('select state, mode, why, claimed_at from public.kakao_msgs where id = $1', [id])).toEqual([{ state: 'rec', mode: 'rec', why: null, claimed_at: null }])
  })

  it('AC-15001.3: 환자에게 보낸 줄은 저절로 만든 줄의 하루 한도를 쓰지 않고, 멈춘 날에도 보낼 수 있다', async () => {
    await live({ day_limit: 1 })
    expect(await claim()).toMatchObject({ state: 'going' })
    const a = await seedMsg('7')
    const b = await seedMsg('8')
    await settle()
    expect((await rows('select state from public.kakao_msgs where id = any ($1) order by person', [[a, b]])).map((r) => r.state)).toEqual(['rec', 'wait'])
    expect(await rows('select paused_day::text as d from public.kakao_settings where hospital_id = $1', [HA])).toEqual([{ d: TODAY }])
    await setSettings({ day_limit: 2 })
    expect(await claim({ chart: '102' })).toMatchObject({ state: 'going' })
  })

  it('AC-15001.3: 시험 방식의 하루 10건은 환자에게 보낸 줄을 세지 않는다', async () => {
    await live()
    for (let i = 0; i < 11; i++) await claim({ chart: String(200 + i) })
    await setSettings({ mode: 'me' })
    await act('owner')
    expect(await call('public.kakao_claim_talk($1, $2)', [PC, 'fu'])).toMatchObject({ stage: 'test', mode: 'me' })
  })
})

describe('AC-15002.1 한 분 차지하기', SLOW, () => {
  it('AC-15002.1: 원장 · 데스크가 차지하면 이름 없는 보내는 중 줄이 생기고 문구 · 솔라피 번호 · 이음을 준다', async () => {
    await live()
    for (const [actor, chart] of [['owner', '0101'], ['desk', '102']] as const) {
      const got = await claim({ chart, src: 'gcal' }, actor)
      expect(got, actor).toMatchObject({ chart, person: `c:${Number(chart)}`, name: null, day: day(1), stage: 'send', state: 'going', mode: 'live', src: 'gcal', template: 'fu', why: null, solapi_id: SOLAPI, talk: LINK })
      expect(String(got.body)).toContain('{환자명}')
      expect(got).not.toHaveProperty('hospital_id')
    }
    expect((await sends()).map((m) => [m.hospital_id, m.name, m.appt_id])).toEqual([[HA, null, null], [HA, null, null]])
    await expect(seedMsg('9', { stage: 'send', name: '가나다' })).rejects.toMatchObject({ code: '23514' })
  })

  it('AC-15002.1: 다른 의원은 자기 설정(꺼짐)만 보고, 보는 중 · anon은 거부다', async () => {
    await live()
    expect(await claim({}, 'other')).toEqual({ why: 'off' })
    expect(await refused({}, 'viewer')).toBe('error 42501')
    expect(await refused({}, 'anon')).toBe('error 42501')
    expect(await sends()).toEqual([])
  })

  it('AC-15002.1: 방식이 다르거나 다른 PC거나 꺼진 의원이면 off다', async () => {
    await live()
    expect(await claim({ pc: PC2 })).toEqual({ why: 'off' })
    for (const patch of [{ mode: 'rec' }, { mode: 'me' }, { mode: 'live', enabled: false }]) {
      await setSettings(patch)
      expect(await claim(), JSON.stringify(patch)).toEqual({ why: 'off' })
    }
    expect(await sends()).toEqual([])
  })

  it('AC-15002.1: 결과가 적히고, 예약이 생기고 옮기고 취소돼도 보낸 줄은 그대로다', async () => {
    await live()
    const sent = await claim({ chart: '1', src: 'gcal' })
    const going = await claim({ chart: '2', src: 'gcal' })
    expect(await report(sent.id, true, 'ATA', null)).toBe(true)
    const old = await sends()
    expect(old.map((m) => m.state).sort()).toEqual(['arrived', 'going'])
    const one = await appt('1', day(1))
    const two = await appt('2', day(1))
    await db.query('update public.calendar_appts set day = $2 where id = $1', [one, day(2)])
    await db.query(`update public.calendar_appts set status = 'cancel' where id = $1`, [two])
    await db.query('delete from public.calendar_appts where id = $1', [two])
    await rows('select public.kakao_replan_days($1, null)', [HA])
    expect(await rows('select plan_failed_at from public.kakao_settings where hospital_id = $1', [HA])).toEqual([{ plan_failed_at: null }])
    expect(await sends()).toEqual(old)
    expect(going.state).toBe('going')
  })
})

describe('AC-15002.2 한 분 한 날 한 번', SLOW, () => {
  it('AC-15002.2: 어느 명단 · 문구 · 앞자리 0으로 다시 차지해도 again이고, 다른 날은 된다', async () => {
    await live()
    const one = await claim()
    expect(await claim({ src: 'res', template: 'pre', chart: '0101' })).toEqual({ why: 'again' })
    await report(one.id, false, 'ATA', null)
    expect(await claim({ src: 'recall', template: 'inj' })).toEqual({ why: 'again' })
    expect(await claim({ day: day(2) })).toMatchObject({ state: 'going' })
    expect(await sends()).toHaveLength(2)
  })

  it('AC-15002.2: 실패한 줄은 새 번호로 다시 차지하고 옛 번호의 결과는 안 적힌다', async () => {
    await live()
    const one = await claim()
    await report(one.id, false, 'ATA', 'E-KAKAO-PHONE')
    const two = await claim({ src: 'res', template: 'pre' })
    expect(two).toMatchObject({ state: 'going', code: null, msg_type: null, done_at: null, src: 'res', template: 'pre' })
    expect(two.id).not.toBe(one.id)
    expect(await report(one.id, true, 'ATA', null)).toBe(false)
    expect(await sends()).toMatchObject([{ id: two.id, state: 'going' }])
  })

  it('AC-15002.2: 카톡을 안 쓰는 번호 · 모르는 결과 · 10분 넘게 답 없는 줄은 again이다', async () => {
    await live()
    await report((await claim({ chart: '1' })).id, false, 'ATA', 'E-KAKAO-NOTALK')
    await report((await claim({ chart: '2' })).id, false, null, 'E-KAKAO-NET')
    await claim({ chart: '3' })
    clock(TODAY, '10:11:00')
    for (const chart of ['1', '2', '3']) expect(await claim({ chart }), chart).toEqual({ why: 'again' })
    expect((await sends()).map((m) => [m.chart, m.state]).sort()).toEqual([['1', 'fail'], ['2', 'unsure'], ['3', 'unsure']])
  })

  it('AC-15002.2: 실패한 줄을 다시 차지할 때도 하루 한도를 본다', async () => {
    await live({ day_limit: 1 })
    await report((await claim({ chart: '1' })).id, false, 'ATA', 'E-KAKAO-PHONE')
    expect(await claim({ chart: '2' })).toMatchObject({ state: 'going' })
    expect(await claim({ chart: '1' })).toEqual({ why: 'limit' })
    expect((await sends()).find((m) => m.chart === '1')).toMatchObject({ state: 'fail', code: 'E-KAKAO-PHONE' })
  })

  it('AC-15002.2: 어제 실패한 줄을 오늘 다시 차지하면 오늘 보낸 수에 든다', async () => {
    await live({ day_limit: 1 })
    await report((await claim({ chart: '1' })).id, false, 'ATA', 'E-KAKAO-PHONE')
    clock(day(1), '10:00:00')
    expect(await claim({ chart: '1' })).toMatchObject({ state: 'going', due_day: day(1) })
    expect(await claim({ chart: '2' })).toEqual({ why: 'limit' })
  })
})

describe('AC-15002.3 밤', SLOW, () => {
  it.each([['20:59:59', true], ['21:00:00', false], ['23:59:59', false], ['00:00:00', false], ['07:59:59', false], ['08:00:00', true]])('AC-15002.3: 한국 %s에는 %s', async (time, ok) => {
    await live()
    clock(TODAY, time)
    const got = await claim()
    if (ok) expect(got).toMatchObject({ state: 'going' })
    else expect(got).toEqual({ why: 'night' })
    expect(await sends()).toHaveLength(ok ? 1 : 0)
  })
})

describe('AC-15002.4 하루 한도', SLOW, () => {
  it('AC-15002.4: 켠 첫날은 5명이고 실패는 안 세며, 다음 날에는 정해 둔 한도다', async () => {
    await live({ live_day: TODAY, day_limit: 7 })
    await report((await claim({ chart: '1' })).id, false, 'ATA', 'E-KAKAO-NOTALK')
    for (let i = 2; i <= 6; i++) expect(await claim({ chart: String(i) }), String(i)).toMatchObject({ state: 'going' })
    expect(await claim({ chart: '7' })).toEqual({ why: 'limit' })
    expect(await sends()).toHaveLength(6)
    clock(day(1), '10:00:00')
    for (let i = 11; i <= 17; i++) expect(await claim({ chart: String(i) }), String(i)).toMatchObject({ state: 'going' })
    expect(await claim({ chart: '18' })).toEqual({ why: 'limit' })
  })

  it('AC-15002.4: 첫날이라도 하루 한도가 더 작으면 그 수까지고, 예약에서 만든 줄 · 다른 의원 줄은 안 센다', async () => {
    await live({ live_day: TODAY, day_limit: 2 })
    for (const chart of ['91', '92', '93']) await seedMsg(chart, { state: 'rec', mode: 'rec' })
    for (const chart of ['94', '95']) await seedMsg(chart, { hospital_id: HB, stage: 'send', state: 'sent', mode: 'live' })
    expect(await claim({ chart: '1' })).toMatchObject({ state: 'going' })
    expect(await claim({ chart: '2' })).toMatchObject({ state: 'going' })
    expect(await claim({ chart: '3' })).toEqual({ why: 'limit' })
  })

  it('AC-15002.4: 설정 줄을 잠근 뒤에 세어 동시에 불러도 넘지 않는다', () => {
    const body = String(first.functions.find((f) => String(f.fn).startsWith('kakao_send_claim('))?.def)
    const lock = body.indexOf('for update')
    expect(lock).toBeGreaterThan(0)
    expect(body.indexOf('count(*)')).toBeGreaterThan(lock)
    expect(body.indexOf("stage = 'send'")).toBeGreaterThan(lock)
  })
})

describe('AC-15002.5 그날 예약이 있는 분', SLOW, () => {
  it('AC-15002.5: F/U · 정기 주사는 appt이고 예약 문자 · 구글 예약은 보지 않는다', async () => {
    await live()
    await appt('101', day(1))
    expect(await claim({ chart: '0101' })).toEqual({ why: 'appt' })
    expect(await claim({ src: 'recall', template: 'inj' })).toEqual({ why: 'appt' })
    expect(await sends()).toEqual([])
    expect(await claim({ day: day(2) })).toMatchObject({ state: 'going' })
    expect(await claim({ src: 'res', template: 'pre' })).toMatchObject({ state: 'going' })
    await appt('102', day(1))
    expect(await claim({ chart: '102', src: 'gcal', template: 'pre' })).toMatchObject({ state: 'going' })
  })

  it('AC-15002.5: 취소한 예약 · 다른 분 · 다른 의원 예약은 막지 않는다', async () => {
    await live()
    await appt('101', day(1), { status: 'cancel' })
    await appt('102', day(1))
    await appt('101', day(1), { hospital_id: HB })
    expect(await claim()).toMatchObject({ state: 'going' })
  })
})

describe('AC-15002.6 날짜 · 문구 · 값 검사', SLOW, () => {
  it('AC-15002.6: 지난 날짜는 정기 주사 + 지난 예정일 문구만 된다', async () => {
    await live()
    expect(await claim({ src: 'recall', template: 'late', day: day(-730) })).toMatchObject({ state: 'going', day: day(-730) })
    expect(await claim({ src: 'recall', template: 'late', day: day(-1) })).toMatchObject({ state: 'going' })
    expect(await claim({ day: TODAY })).toMatchObject({ state: 'going' })
    expect(await claim({ day: day(366) })).toMatchObject({ state: 'going' })
  })

  it('AC-15002.6: 틀린 값은 모두 22023이고 줄이 없다', async () => {
    await live()
    const bad: Ask[] = [
      { src: 'recall', template: 'inj', day: day(-1) },
      { src: 'fu', template: 'late', day: day(-1) },
      { src: 'recall', template: 'late', day: TODAY },
      { src: 'fu', template: 'late', day: day(1) },
      { template: 'day' },
      { template: 'nope' },
      { template: null },
      { chart: '12345678901' },
      { chart: '12a' },
      { chart: '' },
      { chart: null },
      { src: 'recall', template: 'late', day: day(-731) },
      { day: day(367) },
      { day: null },
      { src: 'list' },
      { src: null },
      { pc: 'PC' },
      { pc: null },
    ]
    for (const ask of bad) expect(await refused(ask), JSON.stringify(ask)).toBe('error 22023')
    expect(await sends()).toEqual([])
  })
})
