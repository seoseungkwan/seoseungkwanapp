import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 리비짓 넣기 DB(spec revisit-sync REQ-9716, design.md 6절): revisit_settings 새 칸 · 꼬리표 표 revisit_tags ·
// 넣기 기록 표 revisit_runs(숫자만) · 함수 다섯(revisit_plan·revisit_link·revisit_test·revisit_claim·revisit_report).
// revisitSettings.rls.test.ts(patients-excel)와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 운영자가 SQL Editor에 붙일 migration 파일을
// **이 파일보다 앞 모든 migration**(patients-excel 20261201100000_revisit_settings.sql 포함, 파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다.
// 실제 Supabase에는 붙지 않는다. 시각 규칙(3분 · 30분 · 400일 · 오늘)은 DB의 now()에 맞춰 기록 줄을 심어 본다.
// 병원·사람·메일·PC 표시·리비짓 번호는 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261201200000_revisit_sync.sql'
const SETTINGS_FILE = '20261201100000_revisit_settings.sql'
// 이 파일보다 앞 이름의 migration 모두, 파일 이름 차례(patients-excel 표 revisit_settings 포함)
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '표·칸·함수가 없다'로 실패한다(무엇이 빠졌는지 시험별로 보인다)
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
// 주석을 뺀 SQL 글자, 그리고 함수 몸통($$ … $$)까지 뺀 글자(맨 위 문장만 본다)
const SQL = MIGRATION.split('\n')
  .map((line) => line.replace(/--.*$/, ''))
  .join('\n')
const TOP = SQL.replace(/\$\$[\s\S]*?\$\$/g, "''")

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
  -- 앞 migration이 보는 칸(마지막 로그인·주 관리자 고르기의 로그인 방법)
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
`

// Supabase Storage가 갖춘 것(앞 migration이 바구니 줄과 정책을 더한다). foldername은 Supabase 정의와 같은 뜻
const STORAGE_MOCK = `
  create schema storage;
  grant usage on schema storage to anon, authenticated;
  create table storage.buckets (
    id text primary key,
    name text not null,
    owner uuid,
    created_at timestamptz default now(),
    updated_at timestamptz default now(),
    public boolean default false,
    file_size_limit bigint,
    allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text not null,
    owner uuid default auth.uid(),
    created_at timestamptz default now(),
    updated_at timestamptz default now(),
    metadata jsonb,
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

// 관리자 여럿 migration은 붙이기 전에 주 관리자 후보(구글로 들어온 관리자) 하나를 본다 — 운영자 계정을 흉내 낸다(시험 데이터에서는 지워진다)
const OP = '00000000-0000-4000-8000-0000000000ff'
const MULTI_ADMIN_SEED = `
  insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}');
  insert into public.admins (user_id) values ('${OP}');
`

const A = '00000000-0000-4000-8000-0000000000a1' // 관리자, 승인된 병원 HA 원장
const B = '00000000-0000-4000-8000-0000000000b1' // 승인된 다른 병원 HB 원장(관리자가 보는 의원), 관리자 아님
const F = '00000000-0000-4000-8000-0000000000f1' // 승인된 병원 HF 원장, 관리자 아님
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 병원 HC 원장
const R = '00000000-0000-4000-8000-0000000000e1' // 거절된 병원 HR 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크(병원 줄 없음)
const E = '00000000-0000-4000-8000-0000000000e9' // 병원 줄도 데스크 줄도 없음
const USERS = [A, B, F, C, R, K, E]
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const HF = hospitalOf(F)
const HC = hospitalOf(C)
const HR = hospitalOf(R)
const STATUS: Record<string, 'approved' | 'pending' | 'rejected'> = { [A]: 'approved', [B]: 'approved', [F]: 'approved', [C]: 'pending', [R]: 'rejected' }
const EMAIL: Record<string, string> = {
  [A]: 'a-admin@fake.test',
  [B]: 'b-clinic@fake.test',
  [F]: 'f-clinic@fake.test',
  [C]: 'c-clinic@fake.test',
  [R]: 'r-clinic@fake.test',
  [K]: 'desk-a@fake.test',
  [E]: 'e-user@fake.test',
}
const LABEL: Record<string, string> = { [HA]: 'A', [HB]: 'B', [HF]: 'F', [HC]: 'C', [HR]: 'R' }
const VIEW_KEY = '30000000-0000-4000-8000-000000000001' // A가 HB를 보는 보기 줄(운영자가 심음)
const VIEWING = JSON.stringify({ 'x-ssk-view': VIEW_KEY })

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }
const DENIED = { code: '42501' }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// ── 이 파일이 더하는 것(design.md 6절) ─────────────────────────────────────
const SETTINGS = 'revisit_settings'
const TAGS = 'revisit_tags'
const RUNS = 'revisit_runs'
const NEW_TABLES = [TAGS, RUNS]
const OWNER_COLUMNS = ['auto_on', 'first_open_on', 'evening_on', 'evening_at'] // 원장이 고치는 넷
const FUNCTION_COLUMNS = [
  'tags_seeded',
  'pc_tag',
  'revisit_hospital',
  'linked_at',
  'tested_at',
  'stop_error',
  'stop_at',
  'through_day',
  'first_from',
  'first_to',
  'first_state',
  'first_paused_on',
  'first_finished_at',
] // 함수만 쓰는 칸
const NEW_SETTING_COLUMNS = [...OWNER_COLUMNS, ...FUNCTION_COLUMNS]
const SETTINGS_WRITE = ['enabled', 'defaults', ...OWNER_COLUMNS] // patients-excel 둘 + 이 파일 넷
const CALLABLE = [
  'revisit_plan()',
  'revisit_link(text,integer)',
  'revisit_test(text,text)',
  'revisit_claim(text,date,date,text,boolean)',
  'revisit_report(uuid,boolean,boolean,text,jsonb,jsonb)',
]
const TRIGGER_FUNCTIONS = ['revisit_tags_limit()', 'revisit_seed_tags()']
const NEW_FUNCTIONS = [...CALLABLE, ...TRIGGER_FUNCTIONS]
const TAG_POLICIES = ['내 병원 리비짓 꼬리표 읽기', '내 병원 리비짓 꼬리표 넣기', '내 병원 리비짓 꼬리표 고치기', '내 병원 리비짓 꼬리표 지우기']
const RUN_POLICY = '내 병원 리비짓 기록 읽기'
const GUARD_POLICY = '보는 중에는 그 의원만 · 쓰기 없음'
const STOPS = ['E-REVISIT-KEY', 'E-REVISIT-IP', 'E-REVISIT-HOSPITAL'] // 멈춤 오류 셋
const TZ = 'timestamp with time zone'
const MY_HOSPITAL = expect.stringMatching(/^(public\.)?my_hospital_id\(\)$/)
const SHARED = '(my_hospital_id|my_desk_hospital_id|admin_view_hospital_id|admin_view_key|touch_updated_at)\\b'

// 정책 글자(빈칸을 하나로 줄여 견줌, revisitSettings.rls.test.ts와 같다)
const MINE_QUAL = /^\(hospital_id = \( SELECT (public\.)?my_hospital_id\(\) AS my_hospital_id\)\)$/
const GUARD_QUAL =
  /^\(\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\) OR \(hospital_id = \( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\)\)\)$/
const GUARD_CHECK = /^\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\)$/

// ── 심는 값(모두 지어낸 것) ─────────────────────────────────────────────
const AT = '2026-11-20T01:00:00.000Z'
const OLD = '2026-01-02T03:04:05.000Z' // 운영자가 트리거 없이 심는 옛 고친 시각
const D1 = { v: 1, status: '예약 예정', itemInjection: '주사', itemFollowup: '진료', time: '', staff: '', memo: '', url: '' }
const D2 = { v: 1, status: '예약 확정', itemInjection: '주사', itemFollowup: '진료', time: '09:30', staff: '김간호', memo: '', url: '' }
const PC1 = '0123456789abcdef' // 넣는 PC 표시(무작위 16자리 흉내)
const PC2 = 'fedcba9876543210' // 다른 PC
const TAG_ID = '40000000-0000-4000-8000-000000000001' // 꼬리표 id 모양(기록 tag_counts 열쇠)
// 처음 꼬리표 셋(AC-9708.2)
const DEFAULT_TAGS = [
  { name: 'F/U', kind: 'fu', params: { split: 'all', days: 30, cond: false }, sort: 0, enabled: true },
  { name: '정기주사', kind: 'recall', params: { rule: 'all', days: 30, past: false }, sort: 1, enabled: true },
  { name: '장기미방문', kind: 'lapsed', params: { months: 6 }, sort: 2, enabled: true },
]

let db: PGlite // 지금 사슬 → 이 파일 → 이 파일
let TODAY = '' // DB의 한국 오늘(YYYY-MM-DD)
type Shape = Awaited<ReturnType<typeof shapeOf>>
type Old = Awaited<ReturnType<typeof dumpOld>>
type Fill = Awaited<ReturnType<typeof dumpFill>>
type Own = Awaited<ReturnType<typeof dumpOwn>>
let before: Shape
let first: Shape
let second: Shape
let preRows: Old
let firstRows: Old
let secondRows: Old
let migrated: Fill
let firstOwn: Own
let secondOwn: Own

/** 한국 오늘에서 n일 뒤(앞이면 음수) 날 글자 */
function day(offset: number) {
  const d = new Date(`${TODAY}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}

async function migrate(target: PGlite) {
  await target.exec(SUPABASE_MOCK)
  await target.exec(STORAGE_MOCK)
  for (const name of CHAIN_NAMES) {
    if (name === '20261122000000_multi_admin.sql') await target.exec(MULTI_ADMIN_SEED)
    await target.exec(read(`./migrations/${name}`))
  }
}

async function operator() {
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}

/** 그 사용자로 로그인한 것처럼(JWT의 sub·email). headers = PostgREST가 넘기는 요청 머리 JSON 글자 */
async function become(user: string, headers: string | null = null) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, email: EMAIL[user] })])
  if (headers !== null) await db.query(`select set_config('request.headers', $1, false)`, [headers])
  await db.exec('set role authenticated')
}

async function becomeAnon() {
  await operator()
  await db.exec('set role anon')
}

async function rows(sql: string, params: unknown[] = []) {
  return (await db.query<Row>(sql, params)).rows
}

/** 문장 하나의 결과: 'ok <바뀐 줄 수>' 또는 'error <오류 번호>' */
async function outcome(run: () => Promise<{ affectedRows?: number }>) {
  try {
    const result = await run()
    return `ok ${result.affectedRows ?? 0}`
  } catch (error) {
    return `error ${(error as { code?: string }).code ?? '?'}`
  }
}

/** 함수 부르기의 결과: 'ok' 또는 'error <오류 번호>' */
async function call(sql: string, params: unknown[] = []) {
  try {
    await db.query(sql, params)
    return 'ok'
  } catch (error) {
    return `error ${(error as { code?: string }).code ?? '?'}`
  }
}

/** 지금 역할로 줄 하나 넣기(PostgREST 모양: json 줄을 표 모양으로 풀어 보낸 칸만) */
function send(table: string, row: Row) {
  const columns = Object.keys(row).join(', ')
  return db.query<Row>(`insert into public.${table} (${columns}) select ${columns} from json_populate_record(null::public.${table}, $1::json)`, [
    JSON.stringify(row),
  ])
}

/** 지금 역할로 supabase-js upsert(…, { onConflict: 'hospital_id' }) — 앱이 revisit_settings에 쓰는 꼴(보낸 칸만 넣고 보낸 칸만 고친다) */
function upsert(row: Row) {
  const keys = Object.keys(row)
  const columns = keys.join(', ')
  const set = keys.map((c) => `${c} = excluded.${c}`).join(', ')
  return db.query<Row>(
    `insert into public.${SETTINGS} (${columns}) select ${columns} from json_populate_record(null::public.${SETTINGS}, $1::json)
     on conflict (hospital_id) do update set ${set}`,
    [JSON.stringify(row)],
  )
}

/** 운영자가 줄 하나(RLS·칸 권한을 건너뛴다. 제약·트리거는 돈다) */
async function put(table: string, row: Row) {
  await operator()
  await send(table, row)
}

/** 운영자가 트리거 없이 고친다(DB가 정하는 칸에 옛 값을 심으려고) */
async function quiet(sql: string, params: unknown[] = []) {
  await operator()
  await db.exec(`set session_replication_role = replica`)
  try {
    await db.query(sql, params)
  } finally {
    await db.exec(`set session_replication_role = origin`)
  }
}

/** 사용자·병원·관리자·데스크·보기 줄(운영자). 병원 줄을 따라 설정·꼬리표·기록 줄이 함께 비워진다 */
async function resetData() {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const user of USERS) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [user, EMAIL[user]])
    const status = STATUS[user]
    if (status === undefined) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, $4)`, [
      hospitalOf(user),
      user,
      EMAIL[user],
      status,
    ])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [A])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk-a@fake.test')`, [HA])
  await db.query(`insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)`, [VIEW_KEY, A, HB])
}

/** 운영자가 그 병원 설정 줄 하나(리비짓 사용 켜짐 · 처음 꼬리표는 이미 넣은 것으로 두어 꼬리표가 생기지 않게) */
async function putSettings(hospital: string, fields: Row = {}) {
  await put(SETTINGS, { hospital_id: hospital, enabled: true, defaults: D1, tags_seeded: true, ...fields })
}

/** 열쇠를 넣고 처음 1년이 끝난 병원(넣는 PC = PC1, 리비짓 번호 77, through_day = 오늘−2) */
function ready(fields: Row = {}): Row {
  return {
    pc_tag: PC1,
    revisit_hospital: 77,
    tested_at: AT,
    first_state: 'done',
    first_from: day(-365),
    first_to: day(-1),
    through_day: day(-2),
    ...fields,
  }
}

/** 운영자가 그 병원 설정 칸을 고친다(트리거는 돈다) */
async function setSettings(hospital: string, sql: string, params: unknown[] = []) {
  await operator()
  await db.query(`update public.${SETTINGS} set ${sql} where hospital_id = $1`, [hospital, ...params])
}

/** 운영자 눈으로 본 한 병원 설정(시각은 '1분 안에 적었나'로, 비면 null) */
async function settingsOf(hospital: string) {
  await operator()
  const [row] = await rows(
    `select enabled, tags_seeded, auto_on, first_open_on, evening_on, evening_at, pc_tag, revisit_hospital, stop_error,
            through_day::text as through_day, first_from::text as first_from, first_to::text as first_to, first_state,
            first_paused_on::text as first_paused_on,
            linked_at > now() - interval '1 minute' as linked_now, tested_at > now() - interval '1 minute' as tested_now,
            stop_at > now() - interval '1 minute' as stop_now, first_finished_at > now() - interval '1 minute' as finished_now
       from public.${SETTINGS} where hospital_id = $1`,
    [hospital],
  )
  return row
}

type RunSeed = {
  hospital?: string
  kind: string
  from?: string | null
  to?: string | null
  pc?: string
  startedAgo?: number // 분
  beatAgo?: number // 분
  finishedAgo?: number | null // 분, null이면 끝나지 않음
  stopped?: boolean
  error?: string | null
  picked?: number
  batchesDone?: number
}

/** 운영자가 기록 줄 하나(시각은 DB now()에서 몇 분 앞). id를 준다 */
async function addRun(seed: RunSeed) {
  await operator()
  const beat = seed.beatAgo ?? 0
  const [row] = await rows(
    `insert into public.${RUNS} (hospital_id, kind, day_from, day_to, pc_tag, started_at, beat_at, finished_at, stopped, error, picked, batches_done)
     values ($1, $2, $3::date, $4::date, $5, now() - make_interval(mins => $6::int), now() - make_interval(mins => $7::int),
             now() - make_interval(mins => $8::int), $9, $10, $11, $12)
     returning id::text as id`,
    [
      seed.hospital ?? HA,
      seed.kind,
      seed.from ?? null,
      seed.to ?? null,
      seed.pc ?? PC1,
      seed.startedAgo ?? beat,
      beat,
      seed.finishedAgo ?? null,
      seed.stopped ?? false,
      seed.error ?? null,
      seed.picked ?? 0,
      seed.batchesDone ?? 0,
    ],
  )
  return String(row.id)
}

/** 운영자 눈으로 본 기록 줄 하나 */
async function runOf(id: string) {
  await operator()
  const [row] = await rows(
    `select hospital_id, kind, day_from::text as day_from, day_to::text as day_to, pc_tag, stopped, error, planned, planned_visit,
            planned_tag_only, batches_total, batches_done, picked, created, updated, same, no_phone, rejected, duplicate, tag_only,
            tag_counts, finished_at is not null as finished, beat_at > now() - interval '1 minute' as beat_now,
            finished_at = beat_at as finished_at_beat
       from public.${RUNS} where id = $1`,
    [id],
  )
  return row
}

/** 운영자 눈으로 본 그 병원 기록 id(시작 차례) */
async function runIds(hospital: string = HA) {
  await operator()
  return (await rows(`select id::text as id from public.${RUNS} where hospital_id = $1 order by started_at, id`, [hospital])).map((r) => String(r.id))
}

async function dropRun(id: string) {
  await operator()
  await db.query(`delete from public.${RUNS} where id = $1`, [id])
}

async function clearRuns() {
  await operator()
  await db.exec(`delete from public.${RUNS}`)
}

type ClaimOptions = { manual?: boolean | null; pc?: string | null }

/** 지금 역할로 revisit_claim: 잡은 기록 id, 'null', 또는 'error <번호>' */
async function claim(kind: string | null, from: string | null, to: string | null, options: ClaimOptions = {}) {
  try {
    const [row] = await rows(`select public.revisit_claim($1, $2::date, $3::date, $4, $5)::text as id`, [
      kind,
      from,
      to,
      options.pc === undefined ? PC1 : options.pc,
      options.manual === undefined ? false : options.manual,
    ])
    return row.id === null ? 'null' : String(row.id)
  } catch (error) {
    return `error ${(error as { code?: string }).code ?? '?'}`
  }
}

type Report = { done?: boolean; stopped?: boolean; error?: string | null; counts?: unknown; tagCounts?: unknown }

/** 지금 역할로 revisit_report(counts를 주지 않으면 빈 객체, tagCounts를 주지 않으면 SQL null) */
function report(run: string | null, a: Report = {}) {
  return call(`select public.revisit_report($1::uuid, $2, $3, $4, $5::jsonb, $6::jsonb)`, [
    run,
    a.done ?? false,
    a.stopped ?? false,
    a.error ?? null,
    a.counts === undefined ? '{}' : JSON.stringify(a.counts),
    a.tagCounts === undefined ? null : JSON.stringify(a.tagCounts),
  ])
}

/** 지금 역할로 revisit_plan() */
async function plan() {
  return (await rows(`select public.revisit_plan() as plan`))[0].plan as Row | null
}

const link = (pc: string | null, hospital: number | null) => call(`select public.revisit_link($1, $2)`, [pc, hospital])
const test = (pc: string | null, error: string | null) => call(`select public.revisit_test($1, $2)`, [pc, error])

/** 지금 역할로 그 표의 줄이 어느 병원 것인지(병원 글자, 줄마다) */
async function labels(table: string) {
  return (await rows(`select hospital_id from public.${table}`)).map((r) => LABEL[String(r.hospital_id)] ?? '?').sort()
}

/** 운영자 눈으로 본 그 병원 꼬리표(이름·조건·차례) */
async function tagsOf(hospital: string) {
  await operator()
  return rows(`select name, kind, params, sort, enabled from public.${TAGS} where hospital_id = $1 order by sort, created_at, name`, [hospital])
}

/** 이 파일 전에도 있던 줄(운영자) — 이미 있던 줄이 그대로인지 */
async function dumpOld() {
  await operator()
  return {
    hospitals: await rows(`select id, owner_id, status from public.hospitals order by 1`),
    admins: await rows(`select user_id from public.admins order by 1`),
    members: await rows(`select hospital_id, email from public.hospital_members order by 1, 2`),
    views: await rows(`select id, user_id, hospital_id, ended_at from public.admin_views order by 1`),
  }
}

/** 첫 실행이 이미 켜진 병원에 채운 것(설정 줄·꼬리표) */
async function dumpFill() {
  await operator()
  return {
    settings: await rows(
      `select hospital_id, enabled, defaults, tags_seeded, auto_on, first_open_on, evening_on, evening_at, pc_tag, first_state,
              updated_at > $1::timestamptz as touched
         from public.${SETTINGS} order by 1`,
      [OLD],
    ),
    tags: await rows(`select hospital_id, name, kind, params, sort, enabled from public.${TAGS} order by hospital_id, sort`),
  }
}

/** 이 기능 표 세 개의 줄 전부(운영자) */
async function dumpOwn() {
  await operator()
  return {
    settings: await rows(`select * from public.${SETTINGS} order by hospital_id`),
    tags: await rows(`select * from public.${TAGS} order by hospital_id, sort, name`),
    runs: await rows(`select * from public.${RUNS} order by id`),
  }
}

/** 첫 실행 뒤 원장·함수가 바꾼 것(두 번째 실행이 되돌리거나 다시 채우지 않는지 본다) */
async function afterFirst() {
  await become(A)
  await db.query(`delete from public.${TAGS} where name = 'F/U'`)
  await db.query(`update public.${SETTINGS} set auto_on = false, evening_at = '20:15'`)
  await setSettings(HA, `pc_tag = $2, revisit_hospital = 77, first_state = 'done', first_from = '2025-11-02', first_to = '2026-11-01', through_day = '2026-11-01'`, [
    PC1,
  ])
  await put(RUNS, { hospital_id: HA, kind: 'manual', day_from: '2026-11-01', day_to: '2026-11-01', pc_tag: PC1, picked: 3, finished_at: AT })
  await quiet(`update public.${SETTINGS} set updated_at = $1`, [OLD])
  await quiet(`update public.${TAGS} set updated_at = $1`, [OLD])
}

// 이 파일이 손댈 수 있는 것 전부: public 표의 칸·제약·권한(표·칸)·트리거·색인, 모든 정책, public 함수
async function shapeOf(target: PGlite) {
  await target.exec('reset role; reset request.jwt.claims; reset request.headers')
  const q = async (sql: string) => (await target.query<Row>(sql)).rows
  return {
    columns: await q(
      `select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns
       where table_schema = 'public' order by 1, ordinal_position`,
    ),
    constraints: await q(
      `select conrelid::regclass::text as tbl, conname, pg_get_constraintdef(oid) as def from pg_constraint
       where connamespace = 'public'::regnamespace order by 1, 2`,
    ),
    access: await q(
      `select c.relname, c.relrowsecurity, (select array_agg(item::text order by item::text) from unnest(c.relacl) item) as acl,
              (select array_agg(a.attname || ':' || coalesce(a.attacl::text, '') order by a.attnum) from pg_attribute a
                where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns
       from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'S') order by 1`,
    ),
    indexes: await q(`select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' order by 1, 2`),
    policies: await q(
      `select schemaname, tablename, policyname, cmd, permissive, roles::text[] as roles, qual, with_check from pg_policies order by 1, 2, 3`,
    ),
    triggers: await q(
      `select tgrelid::regclass::text as tbl, tgname, pg_get_triggerdef(oid) as def from pg_trigger where not tgisinternal order by 1, 2`,
    ),
    functions: await q(
      `select p.oid::regprocedure::text as fn, pg_get_functiondef(p.oid) as def, p.prosecdef as definer, p.proconfig as config,
              p.provolatile as volatile, l.lanname as lang, pg_get_function_result(p.oid) as result,
              (select array_agg(item::text order by item::text) from unnest(p.proacl) item) as acl
       from pg_proc p join pg_language l on l.oid = p.prolang where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' order by 1`,
    ),
  }
}

const bare = (name: unknown) => String(name).replace(/^public\./, '')
const squash = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ')
const fnOf = (shape: Shape, fn: string) => shape.functions.find((f) => bare(f.fn) === fn)
const runsAs = (acl: unknown, role: string) => ((acl as string[] | null) ?? []).some((item) => item.startsWith(`${role}=`) && /=[^/]*X/.test(item))
const constraintsOf = (shape: Shape, table: string) =>
  shape.constraints.filter((c) => bare(c.tbl) === table && !/^NOT NULL /.test(String(c.def))).map((c) => [c.conname, squash(c.def)])
const columnsOf = (shape: Shape, table: string) =>
  shape.columns.filter((c) => c.table_name === table).map((c) => [c.column_name, c.data_type, c.is_nullable, c.column_default])
const isNewSettingColumn = (column: unknown) => NEW_SETTING_COLUMNS.includes(String(column))

/** 이 파일이 더한 것(새 표 둘 전부 · revisit_settings 새 칸과 그 not null·검사·칸 권한·채우기 트리거 · 새 함수 일곱)을 뺀 모양 */
function withoutThis(shape: Shape): Shape {
  return {
    columns: shape.columns.filter((c) => !NEW_TABLES.includes(String(c.table_name)) && !(c.table_name === SETTINGS && isNewSettingColumn(c.column_name))),
    constraints: shape.constraints.filter((c) => {
      if (NEW_TABLES.includes(bare(c.tbl))) return false
      if (bare(c.tbl) !== SETTINGS) return true
      if (c.conname === 'revisit_settings_sync_ok') return false
      const notNull = /^NOT NULL (\w+)$/.exec(String(c.def))
      return !(notNull && isNewSettingColumn(notNull[1]))
    }),
    access: shape.access
      .filter((a) => !NEW_TABLES.includes(String(a.relname)))
      .map((a) =>
        a.relname === SETTINGS ? { ...a, columns: ((a.columns as string[] | null) ?? []).filter((item) => !isNewSettingColumn(item.split(':')[0])) } : a,
      ),
    indexes: shape.indexes.filter((i) => !NEW_TABLES.includes(String(i.tablename))),
    policies: shape.policies.filter((p) => !NEW_TABLES.includes(String(p.tablename))),
    triggers: shape.triggers.filter((t) => !NEW_TABLES.includes(bare(t.tbl)) && t.tgname !== 'revisit_settings_seed_tags'),
    functions: shape.functions.filter((f) => !NEW_FUNCTIONS.includes(bare(f.fn))),
  }
}

beforeAll(async () => {
  db = await PGlite.create()
  TODAY = String((await rows(`select ((now() at time zone 'Asia/Seoul')::date)::text as d`))[0].d)
  await migrate(db)
  await resetData()
  // 이 파일 전에 '리비짓 사용'을 켠 병원(HA)·끈 병원(HB) — 첫 실행이 HA에만 처음 꼬리표 셋을 채운다
  await put(SETTINGS, { hospital_id: HA, enabled: true, defaults: D1 })
  await put(SETTINGS, { hospital_id: HB, enabled: false, defaults: D2 })
  await quiet(`update public.${SETTINGS} set updated_at = $1`, [OLD])
  before = await shapeOf(db)
  preRows = await dumpOld()
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  firstRows = await dumpOld()
  // 파일이 아직 없으면 새 칸·표가 없다 — 빈 값으로 두어 그 시험만 실패하게
  migrated = await dumpFill().catch(() => ({ settings: [], tags: [] }))
  await afterFirst().catch(() => undefined)
  firstOwn = await dumpOwn().catch(() => ({ settings: [], tags: [], runs: [] }))
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  secondRows = await dumpOld()
  secondOwn = await dumpOwn().catch(() => ({ settings: [], tags: [], runs: [] }))
}, 300_000)

afterAll(async () => {
  await db.close()
})

// 시험마다 빈 표에서 시작한다. 운영자(superuser)는 RLS를 건너뛴다
beforeEach(async () => {
  await resetData()
}, 60_000)

describe('AC-9716.9 파일 · 사슬 · 두 번 붙여도 되는 문장', SLOW, () => {
  it('AC-9716.9: 시험 사슬은 이 파일보다 앞인 migration 모두(patients-excel revisit_settings 포함)이고, 이 파일은 그 뒤 이름이며 줄 끝이 LF이고 머리 주석에 무엇·실행·먼저·두 번·관문·명세 번호가 있다', () => {
    for (const name of [
      '20261028000000_auth.sql',
      '20261030000000_precheck_settings.sql',
      '20261118100000_desk_accounts.sql',
      '20261124000000_admin_view.sql',
      SETTINGS_FILE,
    ]) {
      expect(CHAIN_NAMES).toContain(name)
    }
    expect(FILE_NAME > SETTINGS_FILE).toBe(true)
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      SETTINGS,
      TAGS,
      RUNS,
      'revisit_plan',
      'revisit_link',
      'revisit_test',
      'revisit_claim',
      'revisit_report',
      'revisit-sync',
      'REQ-9716',
      'ADR-057',
      '운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      SETTINGS_FILE,
      'patients-excel',
      '두 번 붙여 넣어도 그대로다',
      '이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      '환자 정보가 없다',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-9716.9: 두 번 돌려도 되는 문장만 쓴다(표·색인·칸은 if not exists, 함수는 or replace, 제약·정책·트리거는 지우고 다시, 줄 고치기는 채우기 하나)', () => {
    const count = (pattern: RegExp) => (TOP.match(pattern) ?? []).length
    for (const table of NEW_TABLES) expect(count(new RegExp(`create\\s+table\\s+if\\s+not\\s+exists\\s+public\\.${table}\\b`, 'gi')), table).toBe(1)
    expect(TOP).not.toMatch(/create\s+table\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+table\s+if\s+not\s+exists\s+public\.revisit_settings\b/i)
    expect(TOP).not.toMatch(/create\s+(unique\s+)?index\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+function/i)
    expect(TOP).not.toMatch(/\bdo\s+''/i)
    expect(TOP).not.toMatch(/alter\s+default\s+privileges/i)
    // 함수 일곱(부르는 다섯 + 트리거 둘)
    const functions = [...TOP.matchAll(/create\s+or\s+replace\s+function\s+public\.(\w+)\s*\(/gi)].map(([, name]) => name).sort()
    expect(functions).toEqual(NEW_FUNCTIONS.map((f) => f.replace(/\(.*$/, '')).sort())
    // 칸은 revisit_settings에만, 모두 if not exists로 design.md 차례
    const columns = [...TOP.matchAll(/add\s+column\s+(if\s+not\s+exists\s+)?(\w+)/gi)]
    expect(columns.map(([, ifNot]) => Boolean(ifNot))).toEqual(NEW_SETTING_COLUMNS.map(() => true))
    expect(columns.map(([, , name]) => name)).toEqual(NEW_SETTING_COLUMNS)
    // 줄을 고치는 맨 위 문장은 처음 꼬리표 채우기 하나뿐(지우기·넣기·비우기 없음)
    const updates = [...TOP.matchAll(/^\s*update\b[^;]*;/gim)].map(([text]) => squash(text).trim())
    expect(updates).toEqual(['update public.revisit_settings set enabled = enabled where enabled and not tags_seeded;'])
    expect(TOP).not.toMatch(/^\s*(drop\s+(?!policy\s+if\s+exists|trigger\s+if\s+exists)|truncate|delete|insert)\b/im)
    // 제약을 더하기 전에 늘 같은 이름을 지운다(patients-excel 제약 revisit_settings_defaults_ok는 건드리지 않음)
    const added = [...TOP.matchAll(/alter\s+table\s+(\S+)\s+add\s+constraint\s+(\S+)/gi)]
    expect(added.map(([, table, name]) => `${table} ${name}`)).toEqual([
      'public.revisit_settings revisit_settings_sync_ok',
      'public.revisit_tags revisit_tags_ok',
      'public.revisit_runs revisit_runs_ok',
    ])
    for (const [, table, name] of added) {
      expect(TOP, `${table} ${name}`).toMatch(new RegExp(`alter\\s+table\\s+${table.replace('.', '\\.')}\\s+drop\\s+constraint\\s+if\\s+exists\\s+${name};`, 'i'))
    }
    expect(TOP).not.toContain('revisit_settings_defaults_ok')
    // 정책 일곱(꼬리표 다섯 · 기록 둘), 만들기 전에 늘 같은 이름을 지운다. revisit_settings 정책은 건드리지 않는다
    const policies = [...TOP.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+(\S+)/gi)]
    expect(policies.map(([, name, table]) => `${table} ${name}`).sort()).toEqual(
      [...[...TAG_POLICIES, GUARD_POLICY].map((p) => `public.${TAGS} ${p}`), ...[RUN_POLICY, GUARD_POLICY].map((p) => `public.${RUNS} ${p}`)].sort(),
    )
    for (const [, name, table] of policies) expect(TOP, `${table} ${name}`).toContain(`drop policy if exists "${name}" on ${table}`)
    // 트리거 셋, 만들기 전에 늘 같은 이름을 지운다(revisit_settings_touch는 다시 만들지 않음)
    const triggers = [...TOP.matchAll(/create\s+trigger\s+(\S+)\s+[\s\S]*?\s+on\s+(\S+)/gi)]
    expect(triggers.map(([, name, table]) => `${table} ${name}`).sort()).toEqual(
      ['public.revisit_settings revisit_settings_seed_tags', 'public.revisit_tags revisit_tags_limit', 'public.revisit_tags revisit_tags_touch'].sort(),
    )
    for (const [, name, table] of triggers) expect(TOP, `${table} ${name}`).toContain(`drop trigger if exists ${name} on ${table}`)
    // 고치는 표는 셋뿐
    for (const [, target] of TOP.matchAll(/^\s*alter\s+table\s+(\S+)/gim)) expect([SETTINGS, TAGS, RUNS].map((t) => `public.${t}`)).toContain(target)
  })

  it('AC-9716.9: 새 표 둘은 RLS를 켜고 기본 권한을 public·anon·authenticated에서 먼저 거둔 뒤 필요한 것만 준다. revisit_settings는 권한을 거두지 않고 네 칸만 더한다', () => {
    for (const table of NEW_TABLES) {
      expect(TOP, table).toMatch(new RegExp(`alter\\s+table\\s+public\\.${table}\\s+enable\\s+row\\s+level\\s+security\\s*;`, 'i'))
      const revoke = TOP.search(new RegExp(`revoke\\s+all\\s+on\\s+table\\s+public\\.${table}\\s+from\\s+public\\s*,\\s*anon\\s*,\\s*authenticated\\s*;`, 'i'))
      const grant = TOP.search(new RegExp(`\\bgrant\\s[^;]*\\s+on\\s+table\\s+public\\.${table}\\b`, 'i'))
      expect(revoke, table).toBeGreaterThan(-1)
      expect(grant, table).toBeGreaterThan(revoke)
    }
    expect(TOP).not.toMatch(/revoke\s+[^;]*\s+on\s+table\s+public\.revisit_settings\b/i)
    expect(TOP).not.toMatch(/alter\s+table\s+public\.revisit_settings\s+(enable|disable)\s+row/i)
    // 함수 일곱 모두 먼저 거두고, 부르는 다섯만 authenticated에 준다
    for (const fn of NEW_FUNCTIONS) {
      const signature = fn.replace(/,/g, ',\\s*').replace('(', '\\(').replace(')', '\\)')
      const revoke = TOP.search(new RegExp(`revoke\\s+all\\s+on\\s+function\\s+public\\.${signature}\\s+from\\s+public\\s*,\\s*anon\\s*,\\s*authenticated\\s*;`, 'i'))
      const grant = TOP.search(new RegExp(`grant\\s+execute\\s+on\\s+function\\s+public\\.${signature}\\s+to\\s+authenticated\\s*;`, 'i'))
      expect(revoke, fn).toBeGreaterThan(-1)
      if (CALLABLE.includes(fn)) expect(grant, fn).toBeGreaterThan(revoke)
      else expect(grant, fn).toBe(-1)
    }
    // 공용 함수(my_hospital_id·my_desk_hospital_id·admin_view_hospital_id·touch_updated_at)는 부르기만 한다
    expect(SQL).not.toMatch(new RegExp(`(create(\\s+or\\s+replace)?|alter|drop)\\s+function\\s+public\\.${SHARED}`, 'i'))
    expect(SQL).not.toMatch(new RegExp(`on\\s+function\\s+public\\.${SHARED}`, 'i'))
  })
})

describe('AC-9716.1 revisit_settings 새 칸 · 검사 · 칸 권한', SLOW, () => {
  it('AC-9716.1: patients-excel 네 칸 뒤에 원장 넷(참·참·참·19:30)과 함수만 쓰는 열셋이 design.md 차례·모양·기본값으로 붙는다', () => {
    expect(columnsOf(first, SETTINGS)).toEqual([
      ['hospital_id', 'uuid', 'NO', MY_HOSPITAL],
      ['enabled', 'boolean', 'NO', 'false'],
      ['defaults', 'jsonb', 'NO', `'{"v": 1}'::jsonb`],
      ['updated_at', TZ, 'NO', 'now()'],
      ['auto_on', 'boolean', 'NO', 'true'],
      ['first_open_on', 'boolean', 'NO', 'true'],
      ['evening_on', 'boolean', 'NO', 'true'],
      ['evening_at', 'text', 'NO', `'19:30'::text`],
      ['tags_seeded', 'boolean', 'NO', 'false'],
      ['pc_tag', 'text', 'YES', null],
      ['revisit_hospital', 'integer', 'YES', null],
      ['linked_at', TZ, 'YES', null],
      ['tested_at', TZ, 'YES', null],
      ['stop_error', 'text', 'YES', null],
      ['stop_at', TZ, 'YES', null],
      ['through_day', 'date', 'YES', null],
      ['first_from', 'date', 'YES', null],
      ['first_to', 'date', 'YES', null],
      ['first_state', 'text', 'NO', `'none'::text`],
      ['first_paused_on', 'date', 'YES', null],
      ['first_finished_at', TZ, 'YES', null],
    ])
  })

  it('AC-9716.1: 검사 revisit_settings_sync_ok는 묶음 전체를 IS TRUE로 감싸고(NULL로 빠져나가지 않음) 시각·pc_tag·번호·멈춤 셋·처음 1년 상태·기간 둘을 본다', () => {
    const def = squash(first.constraints.find((c) => bare(c.tbl) === SETTINGS && c.conname === 'revisit_settings_sync_ok')?.def)
    expect(def).toMatch(/^CHECK \(\(\(.*\) IS TRUE\)\)$/)
    for (const word of ['evening_at', 'pc_tag', 'revisit_hospital', 'stop_error', 'first_state', 'first_from', 'first_to', ...STOPS]) {
      expect(def, word).toContain(word)
    }
    // patients-excel 제약은 그대로
    expect(constraintsOf(first, SETTINGS).map(([name]) => name)).toEqual(expect.arrayContaining(['revisit_settings_defaults_ok', 'revisit_settings_sync_ok']))
  })

  it.each([
    ['저녁 시각 00:00', { evening_at: '00:00' }],
    ['저녁 시각 23:59', { evening_at: '23:59' }],
    ['pc_tag 16자리 소문자 16진수', { pc_tag: PC1 }],
    ['리비짓 병원 번호 1', { revisit_hospital: 1 }],
    ['멈춤 E-REVISIT-KEY', { stop_error: 'E-REVISIT-KEY' }],
    ['멈춤 E-REVISIT-IP', { stop_error: 'E-REVISIT-IP' }],
    ['멈춤 E-REVISIT-HOSPITAL', { stop_error: 'E-REVISIT-HOSPITAL' }],
    ['처음 1년 running', { first_state: 'running' }],
    ['처음 1년 done', { first_state: 'done' }],
    ['처음 1년 기간 하루', { first_from: '2026-01-01', first_to: '2026-01-01' }],
  ])('AC-9716.1: %s이면 들어간다', async (_what, fields) => {
    expect(await outcome(() => put(SETTINGS, { hospital_id: HF, ...fields }).then(() => ({ affectedRows: 1 })))).toBe('ok 1')
  })

  it.each([
    ['저녁 시각 24:00', { evening_at: '24:00' }],
    ['저녁 시각 7:30', { evening_at: '7:30' }],
    ['저녁 시각 19:60', { evening_at: '19:60' }],
    ['저녁 시각 글자', { evening_at: '저녁' }],
    ['pc_tag 대문자', { pc_tag: '0123456789ABCDEF' }],
    ['pc_tag 15자리', { pc_tag: '0123456789abcde' }],
    ['pc_tag 17자리', { pc_tag: '0123456789abcdef0' }],
    ['리비짓 병원 번호 0', { revisit_hospital: 0 }],
    ['리비짓 병원 번호 음수', { revisit_hospital: -3 }],
    ['멈춤 오류가 멈춤 셋 밖', { stop_error: 'E-REVISIT-NET' }],
    ['처음 1년 상태 paused', { first_state: 'paused' }],
    ['처음 1년 시작만', { first_from: '2026-01-01' }],
    ['처음 1년 끝만', { first_to: '2026-01-01' }],
    ['처음 1년 시작이 끝보다 늦음', { first_from: '2026-01-02', first_to: '2026-01-01' }],
  ])('AC-9716.1: %s이면 23514로 막힌다', async (_what, fields) => {
    expect(await outcome(() => put(SETTINGS, { hospital_id: HF, ...fields }).then(() => ({ affectedRows: 1 })))).toBe('error 23514')
  })

  it.each([['auto_on'], ['first_open_on'], ['evening_on'], ['evening_at'], ['tags_seeded'], ['first_state']])(
    'AC-9716.1: not null 칸 %s를 비우면 23502다',
    async (column) => {
      expect(await outcome(() => put(SETTINGS, { hospital_id: HF, [column]: null }).then(() => ({ affectedRows: 1 })))).toBe('error 23502')
    },
  )

  it('AC-9716.1: authenticated는 모든 칸을 읽고 넣기·고치기는 enabled·defaults와 원장 넷(auto_on·first_open_on·evening_on·evening_at)만이다. anon은 아무 칸도 없다', async () => {
    await operator()
    for (const column of ['hospital_id', 'enabled', 'defaults', 'updated_at', ...NEW_SETTING_COLUMNS]) {
      const [privilege] = await rows(
        `select has_column_privilege('anon', $1, $2, 'SELECT') as anon_read,
                has_column_privilege('anon', $1, $2, 'INSERT') as anon_insert,
                has_column_privilege('anon', $1, $2, 'UPDATE') as anon_update,
                has_column_privilege('authenticated', $1, $2, 'SELECT') as can_read,
                has_column_privilege('authenticated', $1, $2, 'INSERT') as can_insert,
                has_column_privilege('authenticated', $1, $2, 'UPDATE') as can_update`,
        [`public.${SETTINGS}`, column],
      )
      expect(privilege, column).toEqual({
        anon_read: false,
        anon_insert: false,
        anon_update: false,
        can_read: true,
        can_insert: SETTINGS_WRITE.includes(column),
        can_update: SETTINGS_WRITE.includes(column),
      })
    }
  })

  it('AC-9716.1: 원장은 일정 네 칸만 upsert(onConflict hospital_id)로 넣고 고치며, 고친 시각이 바뀌고 다른 칸은 그대로다', async () => {
    await become(A)
    expect(await outcome(() => upsert({ auto_on: false, first_open_on: false, evening_on: true, evening_at: '06:05' }))).toBe('ok 1')
    expect(await settingsOf(HA)).toMatchObject({ enabled: false, auto_on: false, first_open_on: false, evening_on: true, evening_at: '06:05', pc_tag: null })
    await quiet(`update public.${SETTINGS} set updated_at = $1`, [OLD])
    await become(A)
    expect(await outcome(() => upsert({ auto_on: true, first_open_on: true, evening_on: false, evening_at: '21:40' }))).toBe('ok 1')
    await operator()
    expect(await rows(`select auto_on, first_open_on, evening_on, evening_at, updated_at > $1::timestamptz as touched from public.${SETTINGS}`, [OLD])).toEqual([
      { auto_on: true, first_open_on: true, evening_on: false, evening_at: '21:40', touched: true },
    ])
    await become(A)
    expect(await outcome(() => upsert({ evening_at: '25:00' }))).toBe('error 23514')
  })

  it.each([
    ['tags_seeded', true],
    ['pc_tag', PC1],
    ['revisit_hospital', 9],
    ['linked_at', AT],
    ['tested_at', AT],
    ['stop_error', 'E-REVISIT-KEY'],
    ['stop_at', AT],
    ['through_day', '2026-11-01'],
    ['first_state', 'done'],
    ['first_paused_on', '2026-11-01'],
    ['first_finished_at', AT],
  ])('AC-9716.1: 원장이 함수만 쓰는 칸 %s를 넣거나 고치면 칸 권한 없음(42501)이다', async (column, value) => {
    await putSettings(HA, ready())
    const beforeRow = await settingsOf(HA)
    await become(A)
    expect(await outcome(() => send(SETTINGS, { [column]: value }))).toBe('error 42501')
    expect(await outcome(() => upsert({ enabled: true, [column]: value }))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${SETTINGS} set ${column} = $1`, [value]))).toBe('error 42501')
    expect(await settingsOf(HA)).toEqual(beforeRow)
  })

  it('AC-9716.1: 원장도 처음 1년 기간 두 칸은 고치지 못한다(42501)', async () => {
    await putSettings(HA, ready())
    await become(A)
    expect(await outcome(() => db.query(`update public.${SETTINGS} set first_from = $1, first_to = $1`, ['2026-11-01']))).toBe('error 42501')
  })

  it.each([
    ['데스크', K, null],
    ['승인 대기 원장', C, null],
    ['거절된 원장', R, null],
    ['병원 없는 사용자', E, null],
    ['보는 중인 관리자', A, VIEWING],
  ])('AC-9716.1: %s는 일정 네 칸 upsert가 막히고(42501) 고치기는 0줄이다', async (_who, user, headers) => {
    for (const h of [HA, HB, HC, HR]) await putSettings(h, ready())
    await become(user, headers)
    expect(await outcome(() => upsert({ auto_on: false }))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${SETTINGS} set auto_on = false, evening_at = '01:00'`))).toBe('ok 0')
    await operator()
    expect((await rows(`select count(*)::int as n from public.${SETTINGS} where not auto_on`))[0].n).toBe(0)
  })
})

describe('AC-9716.4 · AC-9708.2 처음 꼬리표 셋', SLOW, () => {
  it('AC-9716.4 · AC-9708.2: migration 때 이미 켜진 병원에는 처음 꼬리표 셋(F/U · 정기주사 · 장기미방문, 켜짐)을 넣고 tags_seeded를 참으로, 꺼진 병원은 그대로 둔다', () => {
    expect(migrated.settings).toEqual([
      {
        hospital_id: HA,
        enabled: true,
        defaults: D1,
        tags_seeded: true,
        auto_on: true,
        first_open_on: true,
        evening_on: true,
        evening_at: '19:30',
        pc_tag: null,
        first_state: 'none',
        touched: true,
      },
      {
        hospital_id: HB,
        enabled: false,
        defaults: D2,
        tags_seeded: false,
        auto_on: true,
        first_open_on: true,
        evening_on: true,
        evening_at: '19:30',
        pc_tag: null,
        first_state: 'none',
        touched: false,
      },
    ])
    expect(migrated.tags).toEqual(DEFAULT_TAGS.map((t) => ({ hospital_id: HA, ...t })))
  })

  it('AC-9716.4 · AC-9708.2: 원장이 리비짓 사용을 켜서 처음 넣으면(앱 upsert) 꼬리표 셋이 생기고 tags_seeded가 참이다', async () => {
    await become(A)
    expect(await outcome(() => upsert({ enabled: true }))).toBe('ok 1')
    expect(await tagsOf(HA)).toEqual(DEFAULT_TAGS)
    expect((await settingsOf(HA))?.tags_seeded).toBe(true)
    // 원장 눈에도 보인다
    await become(A)
    expect(await labels(TAGS)).toEqual(['A', 'A', 'A'])
  })

  it('AC-9716.4 · AC-9708.2: 꺼진 채 넣은 줄은 꼬리표가 없고, 나중에 켜면(upsert 고치기·update 모두) 그때 셋이 생긴다', async () => {
    await become(A)
    expect(await outcome(() => upsert({ enabled: false }))).toBe('ok 1')
    expect(await outcome(() => upsert({ defaults: D2 }))).toBe('ok 1')
    expect(await tagsOf(HA)).toEqual([])
    expect((await settingsOf(HA))?.tags_seeded).toBe(false)
    await become(A)
    expect(await outcome(() => upsert({ enabled: true }))).toBe('ok 1')
    expect(await tagsOf(HA)).toEqual(DEFAULT_TAGS)
    expect((await settingsOf(HA))?.tags_seeded).toBe(true)
    // update로 켜도 같다
    await become(B)
    expect(await outcome(() => send(SETTINGS, { enabled: false }))).toBe('ok 1')
    expect(await outcome(() => db.query(`update public.${SETTINGS} set enabled = true`))).toBe('ok 1')
    expect(await tagsOf(HB)).toEqual(DEFAULT_TAGS)
  })

  it('AC-9708.2 · AC-9716.4: 처음 꼬리표를 지우거나 이름을 바꾼 뒤 끄고 다시 켜도(앱 upsert · update) 다시 넣지 않는다', async () => {
    await become(A)
    expect(await outcome(() => upsert({ enabled: true }))).toBe('ok 1')
    expect(await outcome(() => db.query(`delete from public.${TAGS} where name = 'F/U'`))).toBe('ok 1')
    expect(await outcome(() => db.query(`update public.${TAGS} set name = '주사알림' where name = '정기주사'`))).toBe('ok 1')
    expect(await outcome(() => upsert({ enabled: false }))).toBe('ok 1')
    expect(await outcome(() => upsert({ enabled: true }))).toBe('ok 1')
    expect(await outcome(() => upsert({ enabled: true }))).toBe('ok 1')
    expect(await outcome(() => db.query(`update public.${SETTINGS} set enabled = false`))).toBe('ok 1')
    expect(await outcome(() => db.query(`update public.${SETTINGS} set enabled = true`))).toBe('ok 1')
    expect(await outcome(() => upsert({ defaults: D2 }))).toBe('ok 1')
    expect((await tagsOf(HA)).map((t) => t.name)).toEqual(['주사알림', '장기미방문'])
  })

  it('AC-9708.2 · AC-9716.4: 꼬리표가 10개 다 찬 뒤 처음 꼬리표를 지웠어도 끄고 다시 켜는 것이 막히지 않는다', async () => {
    await become(A)
    expect(await outcome(() => upsert({ enabled: true }))).toBe('ok 1')
    expect(await outcome(() => db.query(`insert into public.${TAGS} (name, kind) select 't' || g, 'lapsed' from generate_series(1, 7) g`))).toBe('ok 7')
    expect(await outcome(() => db.query(`delete from public.${TAGS} where name = 'F/U'`))).toBe('ok 1')
    expect(await outcome(() => db.query(`insert into public.${TAGS} (name, kind) values ('t8', 'lapsed')`))).toBe('ok 1')
    expect(await outcome(() => upsert({ enabled: false }))).toBe('ok 1')
    expect(await outcome(() => upsert({ enabled: true }))).toBe('ok 1')
    expect(await tagsOf(HA)).toHaveLength(10)
    expect((await settingsOf(HA))?.enabled).toBe(true)
  })

  it('AC-9716.4: 켜기 전에 같은 이름(대소문자 무시) 꼬리표가 있으면 그 하나는 건너뛰고 나머지만 넣는다', async () => {
    await become(A)
    expect(await outcome(() => send(SETTINGS, { enabled: false }))).toBe('ok 1')
    expect(await outcome(() => send(TAGS, { name: 'f/u', kind: 'rx', params: { group: 'g1' }, sort: 5 }))).toBe('ok 1')
    expect(await outcome(() => upsert({ enabled: true }))).toBe('ok 1')
    expect((await tagsOf(HA)).map((t) => [t.name, t.kind])).toEqual([
      ['정기주사', 'recall'],
      ['장기미방문', 'lapsed'],
      ['f/u', 'rx'],
    ])
  })

  it('AC-9716.4: revisit_settings 트리거는 채우기(넣기 전 · enabled 고치기 전 · 줄마다)와 patients-excel 고친 시각 둘이다', () => {
    const triggers = first.triggers.filter((t) => bare(t.tbl) === SETTINGS)
    expect(triggers.map((t) => t.tgname)).toEqual(['revisit_settings_seed_tags', 'revisit_settings_touch'])
    expect(squash(triggers[0]?.def)).toMatch(
      /^CREATE TRIGGER revisit_settings_seed_tags BEFORE INSERT OR UPDATE OF enabled ON (public\.)?revisit_settings FOR EACH ROW EXECUTE FUNCTION (public\.)?revisit_seed_tags\(\)$/,
    )
  })
})

describe('AC-9716.2 revisit_tags 모양 · 제약 · 10개 · 같은 이름', SLOW, () => {
  it('AC-9716.2: 칸은 id·hospital_id(기본 내 병원)·name·enabled(참)·kind·params({})·sort(0)·created_at·updated_at이고 병원을 지우면 같이 지워진다', async () => {
    expect(columnsOf(first, TAGS)).toEqual([
      ['id', 'uuid', 'NO', 'gen_random_uuid()'],
      ['hospital_id', 'uuid', 'NO', MY_HOSPITAL],
      ['name', 'text', 'NO', null],
      ['enabled', 'boolean', 'NO', 'true'],
      ['kind', 'text', 'NO', null],
      ['params', 'jsonb', 'NO', `'{}'::jsonb`],
      ['sort', 'smallint', 'NO', '0'],
      ['created_at', TZ, 'NO', 'now()'],
      ['updated_at', TZ, 'NO', 'now()'],
    ])
    const defs = constraintsOf(first, TAGS).map(([, def]) => def)
    expect(defs).toEqual(
      expect.arrayContaining([
        'PRIMARY KEY (id)',
        expect.stringMatching(/^FOREIGN KEY \(hospital_id\) REFERENCES (public\.)?hospitals\(id\) ON DELETE CASCADE$/),
        expect.stringMatching(/^CHECK \(\(\(.*\) IS TRUE\)\)$/),
      ]),
    )
    expect(defs).toHaveLength(3)
    expect(first.indexes.filter((i) => i.tablename === TAGS).map((i) => squash(i.indexdef))).toEqual(
      expect.arrayContaining([expect.stringMatching(/^CREATE UNIQUE INDEX revisit_tags_name ON (public\.)?revisit_tags USING btree \(hospital_id, lower\(name\)\)$/)]),
    )
    await put(TAGS, { hospital_id: HF, name: 'F/U', kind: 'fu' })
    await put(TAGS, { hospital_id: HB, name: 'F/U', kind: 'fu' })
    await operator()
    await db.query(`delete from public.hospitals where id = $1`, [HF])
    expect((await rows(`select hospital_id from public.${TAGS}`)).map((r) => r.hospital_id)).toEqual([HB])
  })

  it('AC-9716.2: 트리거는 10개 한도(넣기 전)와 고친 시각(고치기 전) 둘이고, 한도 함수는 병원마다 잠근 뒤 센다(동시에 넣어도 한 줄로 선다)', () => {
    const triggers = first.triggers.filter((t) => bare(t.tbl) === TAGS)
    expect(triggers.map((t) => [t.tgname, squash(t.def)])).toEqual([
      ['revisit_tags_limit', expect.stringMatching(/^CREATE TRIGGER revisit_tags_limit BEFORE INSERT ON (public\.)?revisit_tags FOR EACH ROW EXECUTE FUNCTION (public\.)?revisit_tags_limit\(\)$/)],
      ['revisit_tags_touch', expect.stringMatching(/^CREATE TRIGGER revisit_tags_touch BEFORE UPDATE ON (public\.)?revisit_tags FOR EACH ROW EXECUTE FUNCTION (public\.)?touch_updated_at\(\)$/)],
    ])
    const def = squash(fnOf(first, 'revisit_tags_limit()')?.def)
    const lock = def.indexOf('pg_advisory_xact_lock(hashtext(')
    expect(lock).toBeGreaterThan(-1)
    expect(def.indexOf('count(*)')).toBeGreaterThan(lock)
    expect(def).toContain("'23514'")
  })

  it.each([
    ['F/U', 'F/U'],
    ['한글 20자', '가'.repeat(20)],
    ['영문 20자', 'a'.repeat(20)],
    ['그림 글자 20개(코드 포인트로 셈)', '😀'.repeat(20)],
  ])('AC-9716.2: 이름이 %s이면 들어간다', async (_what, name) => {
    await become(A)
    expect(await outcome(() => send(TAGS, { name, kind: 'fu' }))).toBe('ok 1')
  })

  it.each([
    ['빈 이름', { name: '' }],
    ['21자', { name: '가'.repeat(21) }],
    ['가운데 빈칸', { name: '장기 미방문' }],
    ['앞 빈칸', { name: ' F/U' }],
    ['탭', { name: 'F\tU' }],
    ['줄바꿈', { name: 'F\nU' }],
    ['모르는 kind', { kind: 'new' }],
    ['빈 kind', { kind: '' }],
    ['params 배열', { params: [1] }],
    ['params 글자', { params: 'x' }],
    ['params 숫자', { params: 3 }],
    ['sort −1', { sort: -1 }],
    ['sort 100', { sort: 100 }],
  ])('AC-9716.2: %s이면 23514로 막힌다', async (_what, fields) => {
    await become(A)
    expect(await outcome(() => send(TAGS, { name: '꼬리표', kind: 'fu', ...fields }))).toBe('error 23514')
    expect(await tagsOf(HA)).toEqual([])
  })

  it('AC-9716.2: params가 jsonb null이면 23514, SQL NULL이면 23502이고 kind 넷·sort 0~99는 들어간다', async () => {
    await become(A)
    expect(await outcome(() => db.query(`insert into public.${TAGS} (name, kind, params) values ('a', 'fu', 'null'::jsonb)`))).toBe('error 23514')
    expect(await outcome(() => db.query(`insert into public.${TAGS} (name, kind, params) values ('a', 'fu', null)`))).toBe('error 23502')
    for (const [i, kind] of ['fu', 'recall', 'lapsed', 'rx'].entries()) {
      expect(await outcome(() => send(TAGS, { name: `k${i}`, kind, sort: i === 3 ? 99 : i })), kind).toBe('ok 1')
    }
  })

  it('AC-9716.2: params jsonb 글 모양이 512바이트면 들어가고 1바이트라도 넘으면(한글 3바이트) 23514다', async () => {
    await operator()
    const bytes = async (value: unknown) => Number((await rows(`select octet_length($1::jsonb::text) as n`, [JSON.stringify(value)]))[0].n)
    const base = await bytes({ group: '' })
    const exact = { group: 'x'.repeat(512 - base) }
    const over = { group: 'x'.repeat(512 - base + 1) }
    const hangul = { group: '가'.repeat(Math.ceil((512 - base + 1) / 3)) }
    expect(await bytes(exact)).toBe(512)
    expect(await bytes(over)).toBe(513)
    await become(A)
    expect(await outcome(() => send(TAGS, { name: 'a', kind: 'rx', params: over }))).toBe('error 23514')
    expect(await outcome(() => send(TAGS, { name: 'b', kind: 'rx', params: hangul }))).toBe('error 23514')
    expect(await outcome(() => send(TAGS, { name: 'c', kind: 'rx', params: exact }))).toBe('ok 1')
  })

  it('AC-9716.2: 병원마다 이름은 하나뿐이다(대소문자 무시, 넣기·고치기 23505), 다른 병원은 같은 이름을 쓴다', async () => {
    await become(A)
    expect(await outcome(() => send(TAGS, { name: 'F/U', kind: 'fu' }))).toBe('ok 1')
    expect(await outcome(() => send(TAGS, { name: 'f/u', kind: 'fu' }))).toBe('error 23505')
    expect(await outcome(() => send(TAGS, { name: 'Abc', kind: 'fu' }))).toBe('ok 1')
    expect(await outcome(() => db.query(`update public.${TAGS} set name = 'ABC' where name = 'F/U'`))).toBe('error 23505')
    expect(await outcome(() => db.query(`update public.${TAGS} set name = 'aBC' where name = 'Abc'`))).toBe('ok 1') // 자기 줄은 됨
    await become(B)
    expect(await outcome(() => send(TAGS, { name: 'f/u', kind: 'fu' }))).toBe('ok 1')
  })

  it('AC-9716.2: 병원마다 10개까지이고 11번째 넣기는 23514다(다른 병원은 따로 세고, 지우면 다시 넣는다)', async () => {
    await become(A)
    for (let i = 1; i <= 10; i += 1) expect(await outcome(() => send(TAGS, { name: `t${i}`, kind: 'lapsed' })), `t${i}`).toBe('ok 1')
    expect(await outcome(() => send(TAGS, { name: 't11', kind: 'lapsed' }))).toBe('error 23514')
    await become(B)
    expect(await outcome(() => send(TAGS, { name: 't11', kind: 'lapsed' }))).toBe('ok 1')
    await become(A)
    expect(await outcome(() => db.query(`delete from public.${TAGS} where name = 't1'`))).toBe('ok 1')
    expect(await outcome(() => send(TAGS, { name: 't11', kind: 'lapsed' }))).toBe('ok 1')
    expect(await tagsOf(HA)).toHaveLength(10)
  })

  it('AC-9716.2: 한 문장에 여러 줄을 넣어도 앞 줄까지 세어 11번째에서 문장 전체가 23514로 막힌다', async () => {
    await become(A)
    expect(await outcome(() => db.query(`insert into public.${TAGS} (name, kind) select 't' || g, 'lapsed' from generate_series(1, 11) g`))).toBe('error 23514')
    expect(await tagsOf(HA)).toEqual([])
    await become(A)
    expect(await outcome(() => db.query(`insert into public.${TAGS} (name, kind) select 't' || g, 'lapsed' from generate_series(1, 8) g`))).toBe('ok 8')
    expect(await outcome(() => db.query(`insert into public.${TAGS} (name, kind) select 'u' || g, 'lapsed' from generate_series(1, 3) g`))).toBe('error 23514')
    expect(await tagsOf(HA)).toHaveLength(8)
  })
})

describe('AC-9716.2 revisit_tags RLS · 권한', SLOW, () => {
  /** 운영자가 병원마다 꼬리표 하나씩(HA·HB·HF·HC·HR) */
  async function seedTags() {
    for (const h of [HA, HB, HF, HC, HR]) await put(TAGS, { hospital_id: h, name: `${LABEL[h]}태그`, kind: 'lapsed', params: { months: 6 } })
  }

  it('AC-9716.2: RLS 켜짐 · anon·PUBLIC 권한 없음 · authenticated는 읽기·지우기와 다섯 칸(name·enabled·kind·params·sort) 넣기·고치기만', async () => {
    const access = first.access.find((t) => t.relname === TAGS)
    expect(access?.relrowsecurity).toBe(true)
    const acl = (access?.acl as string[] | null) ?? []
    expect(acl.filter((item) => item.startsWith('anon=') || item.startsWith('='))).toEqual([])
    expect(acl.filter((item) => item.startsWith('authenticated=')).map((item) => item.replace(/^authenticated=([^/]*)\/.*$/, '$1'))).toEqual(['rd'])
    await operator()
    const writable = ['name', 'enabled', 'kind', 'params', 'sort']
    for (const column of ['id', 'hospital_id', 'name', 'enabled', 'kind', 'params', 'sort', 'created_at', 'updated_at']) {
      const [privilege] = await rows(
        `select has_column_privilege('anon', $1, $2, 'SELECT') or has_column_privilege('anon', $1, $2, 'INSERT')
                  or has_column_privilege('anon', $1, $2, 'UPDATE') as anon_any,
                has_column_privilege('authenticated', $1, $2, 'INSERT') as can_insert,
                has_column_privilege('authenticated', $1, $2, 'UPDATE') as can_update`,
        [`public.${TAGS}`, column],
      )
      expect(privilege, column).toEqual({ anon_any: false, can_insert: writable.includes(column), can_update: writable.includes(column) })
    }
  })

  it("AC-9716.2: 정책은 내 병원 읽기·넣기·고치기·지우기 넷과 restrictive '보는 중에는 그 의원만 · 쓰기 없음' 하나다", () => {
    const mine = first.policies.filter((p) => p.schemaname === 'public' && p.tablename === TAGS)
    expect(mine.map((p) => p.policyname).sort()).toEqual([...TAG_POLICIES, GUARD_POLICY].sort())
    const byName = (name: string) => mine.find((p) => p.policyname === name)
    for (const [name, cmd] of [
      [TAG_POLICIES[0], 'SELECT'],
      [TAG_POLICIES[1], 'INSERT'],
      [TAG_POLICIES[2], 'UPDATE'],
      [TAG_POLICIES[3], 'DELETE'],
    ]) {
      expect(byName(name), name).toMatchObject({ cmd, permissive: 'PERMISSIVE', roles: ['authenticated'] })
      if (cmd !== 'INSERT') expect(squash(byName(name)?.qual), name).toMatch(MINE_QUAL)
      if (cmd === 'INSERT' || cmd === 'UPDATE') expect(squash(byName(name)?.with_check), name).toMatch(MINE_QUAL)
    }
    expect(byName(GUARD_POLICY)).toMatchObject({ cmd: 'ALL', permissive: 'RESTRICTIVE', roles: ['authenticated'] })
    expect(squash(byName(GUARD_POLICY)?.qual)).toMatch(GUARD_QUAL)
    expect(squash(byName(GUARD_POLICY)?.with_check)).toMatch(GUARD_CHECK)
  })

  it('AC-9716.2: 원장은 내 병원 꼬리표만 보고, 데스크·승인 대기·거절·병원 없음은 0줄, anon은 권한 없음(42501)이다', async () => {
    await seedTags()
    const seen: Record<string, string[]> = {}
    for (const [name, user] of [
      ['A', A],
      ['B', B],
      ['F', F],
      ['K', K],
      ['C', C],
      ['R', R],
      ['E', E],
    ] as const) {
      await become(user)
      seen[name] = await labels(TAGS)
    }
    expect(seen).toEqual({ A: ['A'], B: ['B'], F: ['F'], K: [], C: [], R: [], E: [] })
    await becomeAnon()
    await expect(rows(`select * from public.${TAGS}`)).rejects.toMatchObject(DENIED)
  })

  it('AC-9716.2: 원장은 내 병원 꼬리표를 넣고(병원 기본값) 고치고(고친 시각 바뀜) 지운다. hospital_id·id·시각 칸은 42501이다', async () => {
    await become(A)
    expect(await outcome(() => send(TAGS, { name: '새꼬리표', kind: 'fu', params: { split: 'all', days: 30, cond: false }, sort: 3 }))).toBe('ok 1')
    await operator()
    expect(await rows(`select hospital_id, enabled from public.${TAGS}`)).toEqual([{ hospital_id: HA, enabled: true }])
    await quiet(`update public.${TAGS} set updated_at = $1`, [OLD])
    await become(A)
    expect(await outcome(() => db.query(`update public.${TAGS} set name = '고친꼬리표', enabled = false, kind = 'lapsed', params = '{"months": 3}', sort = 4`))).toBe(
      'ok 1',
    )
    await operator()
    expect(await rows(`select name, enabled, kind, params, sort, updated_at > $1::timestamptz as touched from public.${TAGS}`, [OLD])).toEqual([
      { name: '고친꼬리표', enabled: false, kind: 'lapsed', params: { months: 3 }, sort: 4, touched: true },
    ])
    await become(A)
    expect(await outcome(() => send(TAGS, { hospital_id: HA, name: 'x', kind: 'fu' }))).toBe('error 42501')
    for (const [column, value] of [
      ['hospital_id', HB],
      ['id', TAG_ID],
      ['created_at', AT],
      ['updated_at', AT],
    ]) {
      expect(await outcome(() => db.query(`update public.${TAGS} set ${column} = $1`, [value])), column).toBe('error 42501')
    }
    expect(await outcome(() => db.query(`delete from public.${TAGS}`))).toBe('ok 1')
    expect(await tagsOf(HA)).toEqual([])
  })

  it('AC-9716.2: 다른 병원 원장은 남의 꼬리표를 넣지도(hospital_id 칸 권한 없음) 고치지도 지우지도(0줄) 못한다', async () => {
    await seedTags()
    const beforeTags = await tagsOf(HA)
    await become(F)
    expect(await outcome(() => send(TAGS, { hospital_id: HA, name: 'x', kind: 'fu' }))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TAGS} set enabled = false where hospital_id = $1`, [HA]))).toBe('ok 0')
    expect(await outcome(() => db.query(`delete from public.${TAGS} where hospital_id = $1`, [HA]))).toBe('ok 0')
    expect(await tagsOf(HA)).toEqual(beforeTags)
  })

  it.each([
    ['데스크', K, null],
    ['승인 대기 원장', C, null],
    ['거절된 원장', R, null],
    ['병원 없는 사용자', E, null],
    ['보는 중인 관리자', A, VIEWING],
  ])('AC-9716.2: %s는 꼬리표 넣기가 막히고(42501) 고치기·지우기는 0줄이다', async (_who, user, headers) => {
    await seedTags()
    const beforeAll = await dumpOwn()
    await become(user, headers)
    expect(await outcome(() => send(TAGS, { name: 'x', kind: 'fu' }))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TAGS} set enabled = false`))).toBe('ok 0')
    expect(await outcome(() => db.query(`delete from public.${TAGS}`))).toBe('ok 0')
    expect((await dumpOwn()).tags).toEqual(beforeAll.tags)
  })

  it('AC-9716.2: 보는 중이면 보는 의원 꼬리표도 내 꼬리표도 안 보이고, 남의 보기 열쇠를 실어도 보는 중이 아니다', async () => {
    await seedTags()
    await become(A, VIEWING)
    expect(await labels(TAGS)).toEqual([])
    await become(A)
    expect(await labels(TAGS)).toEqual(['A'])
    await become(B, VIEWING)
    expect(await labels(TAGS)).toEqual(['B'])
  })

  it('AC-9716.2: anon은 읽기·넣기·고치기·지우기 모두 권한 없음(42501)이다', async () => {
    await seedTags()
    await becomeAnon()
    expect(await outcome(() => send(TAGS, { name: 'x', kind: 'fu' }))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TAGS} set enabled = false`))).toBe('error 42501')
    expect(await outcome(() => db.query(`delete from public.${TAGS}`))).toBe('error 42501')
  })
})

describe('AC-9716.3 revisit_runs 모양 · 제약 · 읽기만', SLOW, () => {
  const RUN_COLUMNS = [
    ['id', 'uuid', 'NO', 'gen_random_uuid()'],
    ['hospital_id', 'uuid', 'NO', null],
    ['kind', 'text', 'NO', null],
    ['day_from', 'date', 'YES', null],
    ['day_to', 'date', 'YES', null],
    ['pc_tag', 'text', 'NO', null],
    ['started_at', TZ, 'NO', 'now()'],
    ['beat_at', TZ, 'NO', 'now()'],
    ['finished_at', TZ, 'YES', null],
    ['stopped', 'boolean', 'NO', 'false'],
    ['error', 'text', 'YES', null],
    ['planned', 'integer', 'YES', null],
    ['planned_visit', 'integer', 'YES', null],
    ['planned_tag_only', 'integer', 'YES', null],
    ['batches_total', 'integer', 'YES', null],
    ['batches_done', 'integer', 'NO', '0'],
    ...['picked', 'created', 'updated', 'same', 'no_phone', 'rejected', 'duplicate', 'tag_only'].map((c) => [c, 'integer', 'NO', '0']),
    ['tag_counts', 'jsonb', 'NO', `'{}'::jsonb`],
  ]

  it('AC-9716.3: 칸은 숫자·날짜·종류·오류 번호·pc_tag·꼬리표 id별 수뿐이고(이름·전화·차트 칸 없음) 병원을 지우면 같이 지워진다', async () => {
    expect(columnsOf(first, RUNS)).toEqual(RUN_COLUMNS)
    const defs = constraintsOf(first, RUNS).map(([, def]) => def)
    expect(defs).toEqual(
      expect.arrayContaining([
        'PRIMARY KEY (id)',
        expect.stringMatching(/^FOREIGN KEY \(hospital_id\) REFERENCES (public\.)?hospitals\(id\) ON DELETE CASCADE$/),
        expect.stringMatching(/^CHECK \(\(\(.*\) IS TRUE\)\)$/),
      ]),
    )
    expect(defs).toHaveLength(3)
    expect(first.indexes.filter((i) => i.tablename === RUNS).map((i) => squash(i.indexdef))).toEqual(
      expect.arrayContaining([expect.stringMatching(/^CREATE INDEX revisit_runs_recent ON (public\.)?revisit_runs USING btree \(hospital_id, started_at DESC\)$/)]),
    )
    await addRun({ hospital: HF, kind: 'manual' })
    await addRun({ hospital: HB, kind: 'manual' })
    await operator()
    await db.query(`delete from public.hospitals where id = $1`, [HF])
    expect((await rows(`select hospital_id from public.${RUNS}`)).map((r) => r.hospital_id)).toEqual([HB])
  })

  it.each([
    ['기간 없음(꼬리표만)', {}],
    ['기간 하루', { day_from: '2026-11-01', day_to: '2026-11-01' }],
    ['오류 번호', { error: 'E-REVISIT-KEY' }],
    ['숫자 1,000,000', { picked: 1000000, planned: 1000000, batches_total: 1000000 }],
    ['꼬리표 id별 수', { tag_counts: { [TAG_ID]: 5 } }],
  ])('AC-9716.3: 기록 줄 %s은 들어간다', async (_what, fields) => {
    expect(await outcome(() => put(RUNS, { hospital_id: HA, kind: 'manual', pc_tag: PC1, ...fields }).then(() => ({ affectedRows: 1 })))).toBe('ok 1')
  })

  it.each([
    ['모르는 종류', { kind: 'daily' }],
    ['pc_tag 대문자', { pc_tag: '0123456789ABCDEF' }],
    ['시작만', { day_from: '2026-11-01' }],
    ['끝만', { day_to: '2026-11-01' }],
    ['시작이 끝보다 늦음', { day_from: '2026-11-02', day_to: '2026-11-01' }],
    ['오류 번호 모양 아님', { error: 'oops' }],
    ['오류 번호 너무 김', { error: `E-${'A'.repeat(41)}` }],
    ['보낸 수 음수', { picked: -1 }],
    ['새로 1,000,001', { created: 1000001 }],
    ['끝낸 묶음 음수', { batches_done: -1 }],
    ['미리 센 수 음수', { planned: -1 }],
    ['전체 묶음 1,000,001', { batches_total: 1000001 }],
    ['꼬리표 수 배열', { tag_counts: [1] }],
    ['꼬리표 수 2,048바이트 넘음', { tag_counts: { x: 'y'.repeat(2048) } }],
  ])('AC-9716.3: 기록 줄 %s이면 23514다', async (_what, fields) => {
    expect(await outcome(() => put(RUNS, { hospital_id: HA, kind: 'manual', pc_tag: PC1, ...fields }).then(() => ({ affectedRows: 1 })))).toBe('error 23514')
  })

  it("AC-9716.3: RLS 켜짐 · authenticated는 읽기만(anon·PUBLIC 없음), 정책은 내 병원 읽기와 restrictive '보는 중' 하나다", () => {
    const access = first.access.find((t) => t.relname === RUNS)
    expect(access?.relrowsecurity).toBe(true)
    const acl = (access?.acl as string[] | null) ?? []
    expect(acl.filter((item) => item.startsWith('anon=') || item.startsWith('='))).toEqual([])
    expect(acl.filter((item) => item.startsWith('authenticated=')).map((item) => item.replace(/^authenticated=([^/]*)\/.*$/, '$1'))).toEqual(['r'])
    expect(((access?.columns as string[] | null) ?? []).filter((item) => !/:$/.test(item))).toEqual([]) // 칸 권한 없음
    const mine = first.policies.filter((p) => p.schemaname === 'public' && p.tablename === RUNS)
    expect(mine.map((p) => p.policyname).sort()).toEqual([RUN_POLICY, GUARD_POLICY].sort())
    const read = mine.find((p) => p.policyname === RUN_POLICY)
    expect(read).toMatchObject({ cmd: 'SELECT', permissive: 'PERMISSIVE', roles: ['authenticated'] })
    expect(squash(read?.qual)).toMatch(MINE_QUAL)
    const guard = mine.find((p) => p.policyname === GUARD_POLICY)
    expect(guard).toMatchObject({ cmd: 'ALL', permissive: 'RESTRICTIVE', roles: ['authenticated'] })
    expect(squash(guard?.qual)).toMatch(GUARD_QUAL)
    expect(squash(guard?.with_check)).toMatch(GUARD_CHECK)
  })

  it('AC-9716.3: 원장은 내 병원 기록만 읽고, 데스크·대기·거절·병원 없음·보는 중은 0줄, anon은 42501이다', async () => {
    for (const h of [HA, HB, HF, HC, HR]) await addRun({ hospital: h, kind: 'manual', finishedAgo: 1 })
    const seen: Record<string, string[]> = {}
    for (const [name, user, headers] of [
      ['A', A, null],
      ['B', B, null],
      ['F', F, null],
      ['K', K, null],
      ['C', C, null],
      ['R', R, null],
      ['E', E, null],
      ['A보는중', A, VIEWING],
    ] as const) {
      await become(user, headers)
      seen[name] = await labels(RUNS)
    }
    expect(seen).toEqual({ A: ['A'], B: ['B'], F: ['F'], K: [], C: [], R: [], E: [], A보는중: [] })
    await becomeAnon()
    await expect(rows(`select * from public.${RUNS}`)).rejects.toMatchObject(DENIED)
  })

  it.each([
    ['원장', A],
    ['데스크', K],
  ])('AC-9716.3: %s도 기록을 직접 넣거나 고치거나 지우지 못한다(42501, 함수만 쓴다)', async (_who, user) => {
    const id = await addRun({ kind: 'manual' })
    await become(user)
    expect(await outcome(() => send(RUNS, { kind: 'manual', pc_tag: PC1 }))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${RUNS} set picked = 9`))).toBe('error 42501')
    expect(await outcome(() => db.query(`delete from public.${RUNS}`))).toBe('error 42501')
    expect(await runIds()).toEqual([id])
    expect((await runOf(id))?.picked).toBe(0)
  })
})

describe('AC-9716.5 · AC-9710.4 revisit_plan()', SLOW, () => {
  /** HA: 원장 일정·함수 칸·꼬리표 셋(차례: sort → 만든 때), HB: 다른 병원 꼬리표 */
  async function seedPlan() {
    await putSettings(HA, ready({ auto_on: false, evening_at: '20:30', stop_error: 'E-REVISIT-IP', stop_at: AT }))
    await put(TAGS, { id: '40000000-0000-4000-8000-0000000000a1', hospital_id: HA, name: '나중', kind: 'lapsed', params: { months: 3 }, sort: 1, created_at: AT })
    await put(TAGS, { id: '40000000-0000-4000-8000-0000000000a2', hospital_id: HA, name: '먼저', kind: 'fu', params: { split: 'all', days: 30, cond: false }, sort: 0, created_at: AT })
    await put(TAGS, {
      id: '40000000-0000-4000-8000-0000000000a3',
      hospital_id: HA,
      name: '가운데',
      kind: 'rx',
      enabled: false,
      params: { group: 'g1' },
      sort: 1,
      created_at: '2026-11-19T00:00:00.000Z',
    })
    await putSettings(HB, ready({ pc_tag: PC2 }))
    await put(TAGS, { hospital_id: HB, name: '남의꼬리표', kind: 'fu' })
  }

  it('AC-9716.5: 원장은 그 병원 설정 칸과 꼬리표 규칙(sort → 만든 때 차례)을 JSON 하나로 받는다(다른 병원 꼬리표 없음)', async () => {
    await seedPlan()
    await become(A)
    const got = await plan()
    expect(got).toEqual({
      enabled: true,
      autoOn: false,
      firstOpenOn: true,
      eveningOn: true,
      eveningAt: '20:30',
      pcTag: PC1,
      revisitHospital: 77,
      testedAt: expect.any(String),
      stopError: 'E-REVISIT-IP',
      stopAt: expect.any(String),
      throughDay: day(-2),
      firstFrom: day(-365),
      firstTo: day(-1),
      firstState: 'done',
      firstPausedOn: null,
      firstFinishedAt: null,
      today: TODAY,
      tags: [
        { id: '40000000-0000-4000-8000-0000000000a2', name: '먼저', enabled: true, kind: 'fu', params: { split: 'all', days: 30, cond: false }, sort: 0 },
        { id: '40000000-0000-4000-8000-0000000000a3', name: '가운데', enabled: false, kind: 'rx', params: { group: 'g1' }, sort: 1 },
        { id: '40000000-0000-4000-8000-0000000000a1', name: '나중', enabled: true, kind: 'lapsed', params: { months: 3 }, sort: 1 },
      ],
    })
    expect(new Date(String(got?.testedAt)).toISOString()).toBe(AT)
    expect(new Date(String(got?.stopAt)).toISOString()).toBe(AT)
  })

  it('AC-9716.5 · AC-9710.4: 데스크는 원장과 같은 계획을 받는다(설정 탭·꼬리표 표를 못 읽어도)', async () => {
    await seedPlan()
    await become(A)
    const owner = await plan()
    await become(K)
    expect(await plan()).toEqual(owner)
    expect(await labels(TAGS)).toEqual([])
  })

  it('AC-9716.5: 꼬리표가 없으면 tags는 빈 배열, 설정 줄이 없으면 null이다', async () => {
    await putSettings(HB)
    await become(B)
    expect(await plan()).toMatchObject({ enabled: true, tags: [], pcTag: null, firstState: 'none', throughDay: null })
    await become(F)
    expect(await plan()).toBeNull()
  })

  it.each([
    ['보는 중인 관리자', A, VIEWING],
    ['승인 대기 원장', C, null],
    ['거절된 원장', R, null],
    ['병원 없는 사용자', E, null],
  ])('AC-9716.5 · AC-9716.9: %s는 null이다(자기 병원 줄이 있어도)', async (_who, user, headers) => {
    await seedPlan()
    for (const h of [HC, HR]) await putSettings(h, ready())
    await become(user, headers)
    expect(await plan()).toBeNull()
  })

  it('AC-9716.9: anon은 revisit_plan을 부를 권한이 없다(42501)', async () => {
    await becomeAnon()
    expect(await call(`select public.revisit_plan()`)).toBe('error 42501')
  })
})

describe('AC-9716.6 revisit_link(p_pc, p_hospital)', SLOW, () => {
  it('AC-9716.6: 원장이 부르면 pc_tag·리비짓 번호·연결·시험 시각을 쓰고 멈춤 오류를 지운다. 번호가 같으면 처음 1년 상태·through_day는 그대로다', async () => {
    await putSettings(HA, ready({ stop_error: 'E-REVISIT-KEY', stop_at: AT, first_paused_on: day(-3) }))
    await become(A)
    expect(await link(PC2, 77)).toBe('ok')
    expect(await settingsOf(HA)).toMatchObject({
      pc_tag: PC2,
      revisit_hospital: 77,
      linked_now: true,
      tested_now: true,
      stop_error: null,
      stop_now: null,
      first_state: 'done',
      first_from: day(-365),
      first_to: day(-1),
      first_paused_on: day(-3),
      through_day: day(-2),
    })
  })

  it('AC-9716.6 · AC-9704.6: 리비짓 번호가 바뀌면 처음 1년(상태·기간·멈춘 날·끝난 때)과 through_day를 처음으로 돌린다', async () => {
    await putSettings(HA, ready({ first_finished_at: AT, first_paused_on: day(-3) }))
    await become(A)
    expect(await link(PC1, 88)).toBe('ok')
    expect(await settingsOf(HA)).toMatchObject({
      pc_tag: PC1,
      revisit_hospital: 88,
      first_state: 'none',
      first_from: null,
      first_to: null,
      first_paused_on: null,
      finished_now: null,
      through_day: null,
    })
    // 처음 연결(번호 없음 → 있음)도 처음부터
    await putSettings(HB, { first_state: 'none' })
    await become(B)
    expect(await link(PC2, 5)).toBe('ok')
    expect(await settingsOf(HB)).toMatchObject({ pc_tag: PC2, revisit_hospital: 5, first_state: 'none', through_day: null })
  })

  it('AC-9716.6: 리비짓 사용이 꺼졌거나 설정 줄이 없으면 42501이고 아무것도 바뀌지 않는다', async () => {
    await putSettings(HA, ready({ enabled: false }))
    const beforeRow = await settingsOf(HA)
    await become(A)
    expect(await link(PC2, 99)).toBe('error 42501')
    expect(await settingsOf(HA)).toEqual(beforeRow)
    await become(F)
    expect(await link(PC2, 99)).toBe('error 42501')
  })

  it.each([
    ['데스크', K, null],
    ['승인 대기 원장', C, null],
    ['거절된 원장', R, null],
    ['병원 없는 사용자', E, null],
    ['보는 중인 관리자', A, VIEWING],
  ])('AC-9716.6 · AC-9710.4: %s는 열쇠를 이을 수 없다(42501)', async (_who, user, headers) => {
    for (const h of [HA, HC, HR]) await putSettings(h, ready())
    const beforeRow = await settingsOf(HA)
    await become(user, headers)
    expect(await link(PC2, 99)).toBe('error 42501')
    expect(await settingsOf(HA)).toEqual(beforeRow)
  })

  it.each([
    ['pc 대문자', '0123456789ABCDEF', 77],
    ['pc 짧음', 'abc', 77],
    ['pc 없음', null, 77],
    ['번호 0', PC1, 0],
    ['번호 음수', PC1, -1],
    ['번호 없음', PC1, null],
  ])('AC-9716.6: %s이면 22023이다', async (_what, pc, hospital) => {
    await putSettings(HA, ready())
    await become(A)
    expect(await link(pc, hospital)).toBe('error 22023')
  })

  it('AC-9716.9: anon은 revisit_link를 부를 권한이 없다(42501)', async () => {
    await becomeAnon()
    expect(await link(PC1, 1)).toBe('error 42501')
  })
})

describe('AC-9716.8 · AC-9704.5 revisit_test(p_pc, p_error)', SLOW, () => {
  it('AC-9716.8 · AC-9710.5: 넣는 PC에서 시험이 되면 tested_at을 지금으로 하고 멈춤 오류를 지운다(데스크도)', async () => {
    await putSettings(HA, ready({ stop_error: 'E-REVISIT-KEY', stop_at: AT }))
    await become(K)
    expect(await test(PC1, null)).toBe('ok')
    expect(await settingsOf(HA)).toMatchObject({ tested_now: true, stop_error: null, stop_now: null })
  })

  it.each(STOPS)('AC-9716.8: 넣는 PC에서 %s로 안 되면 멈춤으로 적고(stop_at 지금) tested_at은 그대로다', async (error) => {
    await putSettings(HA, ready())
    await become(A)
    expect(await test(PC1, error)).toBe('ok')
    expect(await settingsOf(HA)).toMatchObject({ stop_error: error, stop_now: true, tested_now: false })
  })

  it('AC-9716.8: 멈춤 셋이 아닌 오류(E-REVISIT-NET)는 멈춤도 시험 시각도 바꾸지 않는다', async () => {
    await putSettings(HA, ready({ stop_error: 'E-REVISIT-IP', stop_at: AT }))
    const beforeRow = await settingsOf(HA)
    await become(A)
    expect(await test(PC1, 'E-REVISIT-NET')).toBe('ok')
    expect(await settingsOf(HA)).toEqual(beforeRow)
  })

  it('AC-9716.8: 넣는 PC가 아니거나 리비짓 사용이 꺼졌으면 아무것도 바꾸지 않는다', async () => {
    await putSettings(HA, ready({ stop_error: 'E-REVISIT-KEY', stop_at: AT }))
    const beforeRow = await settingsOf(HA)
    await become(A)
    expect(await test(PC2, null)).toBe('ok')
    expect(await test(PC2, 'E-REVISIT-IP')).toBe('ok')
    expect(await settingsOf(HA)).toEqual(beforeRow)
    await setSettings(HA, `enabled = false`)
    const offRow = await settingsOf(HA)
    await become(A)
    expect(await test(PC1, null)).toBe('ok')
    expect(await settingsOf(HA)).toEqual(offRow)
  })

  it.each([
    ['승인 대기 원장', C, null],
    ['거절된 원장', R, null],
    ['병원 없는 사용자', E, null],
    ['보는 중인 관리자', A, VIEWING],
  ])('AC-9716.9: %s는 revisit_test가 42501이다', async (_who, user, headers) => {
    for (const h of [HA, HC, HR]) await putSettings(h, ready())
    await become(user, headers)
    expect(await test(PC1, null)).toBe('error 42501')
  })

  it('AC-9716.8: pc·오류 번호 모양이 틀리면 22023, anon은 실행 권한이 없다(42501)', async () => {
    await putSettings(HA, ready())
    await become(A)
    expect(await test('ABC', null)).toBe('error 22023')
    expect(await test(null, null)).toBe('error 22023')
    expect(await test(PC1, 'oops')).toBe('error 22023')
    await becomeAnon()
    expect(await test(PC1, null)).toBe('error 42501')
  })
})

describe('AC-9716.7 revisit_claim — 누가 · 켜짐 · 넣는 PC · 멈춤 · 기간', SLOW, () => {
  it('AC-9716.7 · AC-9710.4: 원장·데스크가 잡으면 기록 줄 하나(종류·기간·pc_tag)가 생기고 그 id를 준다', async () => {
    await putSettings(HA, ready({ evening_at: '00:00' }))
    await become(A)
    const id = await claim('open', day(-1), day(-1))
    expect(id).toMatch(UUID)
    expect(await runOf(id)).toMatchObject({ hospital_id: HA, kind: 'open', day_from: day(-1), day_to: day(-1), pc_tag: PC1, finished: false, picked: 0 })
    await clearRuns()
    await become(K)
    const desk = await claim('evening', day(-1), day(0))
    expect(desk).toMatch(UUID)
    expect(await runOf(desk)).toMatchObject({ hospital_id: HA, kind: 'evening', day_from: day(-1), day_to: day(0) })
    // 기간 없는 open(꼬리표가 바뀐 분만)도 된다
    await clearRuns()
    await become(K)
    expect(await claim('open', null, null)).toMatch(UUID)
  })

  it('AC-9716.7 · AC-9710.4: manual·p_manual은 원장만이다(데스크 42501)', async () => {
    await putSettings(HA, ready())
    await become(K)
    expect(await claim('manual', day(0), day(0))).toBe('error 42501')
    expect(await claim('open', day(-1), day(-1), { manual: true })).toBe('error 42501')
    expect(await runIds()).toEqual([])
    await become(A)
    expect(await claim('manual', day(0), day(0), { manual: true })).toMatch(UUID)
  })

  it('AC-9716.7: 리비짓 사용 꺼짐·넣는 PC 다름·넣는 PC 없음·설정 줄 없음이면 null이고 줄이 생기지 않는다', async () => {
    await putSettings(HA, ready({ enabled: false }))
    await become(A)
    expect(await claim('manual', day(0), day(0))).toBe('null')
    await setSettings(HA, `enabled = true`)
    await become(A)
    expect(await claim('manual', day(0), day(0), { pc: PC2 })).toBe('null')
    await setSettings(HA, `pc_tag = null`)
    await become(A)
    expect(await claim('manual', day(0), day(0))).toBe('null')
    await become(F)
    expect(await claim('manual', day(0), day(0))).toBe('null')
    await operator()
    expect((await rows(`select count(*)::int as n from public.${RUNS}`))[0].n).toBe(0)
  })

  it.each(STOPS)('AC-9716.7 · AC-9710.5: 멈춤 오류 %s가 있으면 어느 종류든(원장 manual도) null이다', async (error) => {
    await putSettings(HA, ready({ stop_error: error, stop_at: AT, evening_at: '00:00' }))
    await become(A)
    for (const kind of ['open', 'evening', 'manual']) expect(await claim(kind, day(0), day(0), { manual: kind === 'manual' }), kind).toBe('null')
    await setSettings(HA, `first_state = 'running', first_from = $2, first_to = $3`, [day(-364), day(0)])
    await become(A)
    expect(await claim('first', day(-364), day(0), { manual: true })).toBe('null')
    expect(await runIds()).toEqual([])
  })

  it('AC-9710.5 · AC-9716.7: 멈춤은 연결 시험이 되거나(revisit_test) 열쇠를 다시 이으면(revisit_link) 풀려 다시 잡는다', async () => {
    await putSettings(HA, ready({ stop_error: 'E-REVISIT-IP', stop_at: AT }))
    await become(K)
    expect(await claim('open', day(-1), day(-1))).toBe('null')
    expect(await test(PC1, null)).toBe('ok')
    expect(await claim('open', day(-1), day(-1))).toMatch(UUID)
    await clearRuns()
    await setSettings(HA, `stop_error = 'E-REVISIT-KEY', stop_at = now()`)
    await become(A)
    expect(await claim('manual', day(0), day(0))).toBe('null')
    expect(await link(PC1, 77)).toBe('ok')
    expect(await claim('manual', day(0), day(0))).toMatch(UUID)
  })

  it.each([
    ['종류가 모르는 글자', 'daily', 0, 0, PC1],
    ['종류 없음', null, 0, 0, PC1],
    ['pc 대문자', 'manual', 0, 0, '0123456789ABCDEF'],
    ['pc 없음', 'manual', 0, 0, null],
    ['시작만', 'manual', 0, null, PC1],
    ['끝만', 'manual', null, 0, PC1],
    ['시작이 끝보다 늦음', 'manual', 0, -1, PC1],
    ['끝이 내일', 'manual', 0, 1, PC1],
    ['401일 차이', 'manual', -401, 0, PC1],
    ['처음 1년 기간 없음', 'first', null, null, PC1],
    ['처음 1년 367일 차이', 'first', -367, 0, PC1],
  ])('AC-9716.7: %s이면 22023이고 줄이 생기지 않는다', async (_what, kind, from, to, pc) => {
    await putSettings(HA, ready({ first_state: 'none', first_from: null, first_to: null }))
    await become(A)
    expect(await claim(kind, from === null ? null : day(from), to === null ? null : day(to), { pc, manual: true })).toBe('error 22023')
    expect(await runIds()).toEqual([])
  })

  it('AC-9716.7: 400일 차이 manual · 366일 차이 처음 1년은 된다(기간 경계)', async () => {
    await putSettings(HA, ready())
    await become(A)
    expect(await claim('manual', day(-400), day(0))).toMatch(UUID)
    await clearRuns()
    await setSettings(HA, `first_state = 'none', first_from = null, first_to = null`)
    await become(A)
    expect(await claim('first', day(-366), day(0))).toMatch(UUID)
  })

  it.each([
    ['보는 중인 관리자', A, VIEWING],
    ['승인 대기 원장', C, null],
    ['거절된 원장', R, null],
    ['병원 없는 사용자', E, null],
  ])('AC-9716.9: %s는 revisit_claim이 42501이다', async (_who, user, headers) => {
    for (const h of [HA, HC, HR]) await putSettings(h, ready())
    await become(user, headers)
    expect(await claim('open', day(-1), day(-1))).toBe('error 42501')
  })

  it('AC-9716.9: anon은 revisit_claim을 부를 권한이 없다(42501)', async () => {
    await becomeAnon()
    expect(await claim('open', null, null)).toBe('error 42501')
  })
})

describe('AC-9716.7 · AC-9706.3 · AC-9706.4 revisit_claim — 살아 있는 넣기 · 처음 1년', SLOW, () => {
  const FROM = () => day(-364)
  const TO = () => day(0)
  const running = (fields: Row = {}) => ready({ first_state: 'running', first_from: FROM(), first_to: TO(), through_day: null, ...fields })

  it('AC-9716.7: 끝나지 않고 3분 안에 소식이 있는 넣기가 있으면 어느 종류든 null이다(다른 병원 넣기는 막지 않음)', async () => {
    await putSettings(HA, ready({ evening_at: '00:00' }))
    await putSettings(HB, ready())
    const live = await addRun({ kind: 'evening', from: day(0), to: day(0), beatAgo: 2, startedAgo: 20 })
    await addRun({ hospital: HB, kind: 'manual', beatAgo: 0 })
    await become(A)
    for (const kind of ['open', 'evening', 'manual']) expect(await claim(kind, day(-1), day(-1)), kind).toBe('null')
    expect(await runIds()).toEqual([live])
    expect(await runOf(live)).toMatchObject({ finished: false, stopped: false })
    await become(B)
    expect(await claim('manual', day(0), day(0), { manual: true })).toBe('null') // HB는 제 넣기가 살아 있음
    await operator()
    await db.query(`delete from public.${RUNS} where hospital_id = $1`, [HB])
    await become(B)
    expect(await claim('manual', day(0), day(0), { manual: true })).toMatch(UUID)
  })

  it('AC-9716.7: 소식이 3분 넘게 끊긴 처음 1년 아닌 넣기는 소식 시각에 멈춤(stopped)으로 닫고 새로 잡는다', async () => {
    await putSettings(HA, ready())
    const stale = await addRun({ kind: 'evening', from: day(0), to: day(0), beatAgo: 4, startedAgo: 30 })
    await become(A)
    const id = await claim('manual', day(0), day(0))
    expect(id).toMatch(UUID)
    expect(id).not.toBe(stale)
    expect(await runOf(stale)).toMatchObject({ finished: true, stopped: true, finished_at_beat: true, error: null })
  })

  it('AC-9706.1 · AC-9716.7: 처음 1년을 처음 잡으면 그 기간을 정하고(running · 멈춘 날 지움) 새 줄을 준다. 끝났으면(done) null이다', async () => {
    await putSettings(HA, ready({ first_state: 'none', first_from: null, first_to: null, through_day: null, first_paused_on: day(-1) }))
    await become(K)
    const id = await claim('first', FROM(), TO())
    expect(id).toMatch(UUID)
    expect(await runOf(id)).toMatchObject({ kind: 'first', day_from: FROM(), day_to: TO(), finished: false })
    expect(await settingsOf(HA)).toMatchObject({ first_state: 'running', first_from: FROM(), first_to: TO(), first_paused_on: null })
    await clearRuns()
    await setSettings(HA, `first_state = 'done'`)
    await become(A)
    expect(await claim('first', FROM(), TO(), { manual: true })).toBe('null')
  })

  it('AC-9706.1 · AC-9716.7: 처음 1년이 running이면 이미 정한 기간과 다른 기간은 22023이다', async () => {
    await putSettings(HA, running())
    await become(A)
    expect(await claim('first', day(-363), TO())).toBe('error 22023')
    expect(await claim('first', FROM(), day(-1))).toBe('error 22023')
    expect(await runIds()).toEqual([])
  })

  it('AC-9706.4 · AC-9716.7: 끊긴 처음 1년은 3분 안이면 잡지 않고, 3분이 지나면 같은 줄을 되살려(숫자 그대로) 같은 기간으로 이어 넣는다', async () => {
    await putSettings(HA, running())
    const old = await addRun({ kind: 'first', from: FROM(), to: TO(), beatAgo: 2, startedAgo: 60, picked: 500, batchesDone: 1 })
    await become(K)
    expect(await claim('first', FROM(), TO())).toBe('null')
    await operator()
    await db.query(`update public.${RUNS} set beat_at = now() - interval '4 minutes' where id = $1`, [old])
    await become(K)
    expect(await claim('first', FROM(), TO())).toBe(old)
    expect(await runOf(old)).toMatchObject({ finished: false, stopped: false, beat_now: true, picked: 500, batches_done: 1, pc_tag: PC1 })
    expect(await runIds()).toEqual([old])
    expect(await settingsOf(HA)).toMatchObject({ first_state: 'running', first_from: FROM(), first_to: TO() })
  })

  it('AC-9706.3 · AC-9716.7: 멈춘(stopped) 처음 1년 줄은 다음에 잡을 때 같은 줄이 되살아나고, 오류로 끝난 줄은 되살리지 않고 새 줄이다', async () => {
    await putSettings(HA, running())
    const paused = await addRun({ kind: 'first', from: FROM(), to: TO(), startedAgo: 1500, beatAgo: 1490, finishedAgo: 1490, stopped: true, picked: 1000 })
    await become(K)
    expect(await claim('first', FROM(), TO())).toBe(paused)
    expect(await runOf(paused)).toMatchObject({ finished: false, stopped: false, picked: 1000 })
    await clearRuns()
    const failed = await addRun({ kind: 'first', from: FROM(), to: TO(), startedAgo: 120, beatAgo: 100, finishedAgo: 100, error: 'E-REVISIT-NET' })
    await become(K)
    const id = await claim('first', FROM(), TO())
    expect(id).toMatch(UUID)
    expect(id).not.toBe(failed)
    expect(await runOf(failed)).toMatchObject({ finished: true, error: 'E-REVISIT-NET' })
  })

  it('AC-9706.3 · AC-9716.7: 멈춘 날(first_paused_on = 오늘)에는 저절로 잡지 않고(원장·데스크), 원장 [이어 넣기](p_manual)는 되며 멈춘 날을 지운다', async () => {
    await putSettings(HA, running({ first_paused_on: day(0) }))
    for (const user of [A, K]) {
      await become(user)
      expect(await claim('first', FROM(), TO()), user).toBe('null')
    }
    await become(A)
    expect(await claim('first', FROM(), TO(), { manual: true })).toMatch(UUID)
    expect((await settingsOf(HA))?.first_paused_on).toBeNull()
  })

  it('AC-9706.3 · AC-9716.7: 어제 멈췄으면 오늘 처음 열 때 저절로 이어 넣는다', async () => {
    await putSettings(HA, running({ first_paused_on: day(-1) }))
    await become(K)
    expect(await claim('first', FROM(), TO())).toMatch(UUID)
    expect((await settingsOf(HA))?.first_paused_on).toBeNull()
  })

  it('AC-9716.7 · AC-9710.5: 오류로 끝난 처음 1년은 30분 동안 저절로 잡지 않고(원장이 누르면 바로) 30분이 지나면 다시 잡는다', async () => {
    await putSettings(HA, running())
    const failed = await addRun({ kind: 'first', from: FROM(), to: TO(), startedAgo: 20, beatAgo: 10, finishedAgo: 10, error: 'E-REVISIT-NET' })
    await become(K)
    expect(await claim('first', FROM(), TO())).toBe('null')
    await become(A)
    const pressed = await claim('first', FROM(), TO(), { manual: true })
    expect(pressed).toMatch(UUID)
    await dropRun(pressed)
    await operator()
    await db.query(`update public.${RUNS} set finished_at = now() - interval '31 minutes' where id = $1`, [failed])
    await become(K)
    const id = await claim('first', FROM(), TO())
    expect(id).toMatch(UUID)
    expect(id).not.toBe(failed)
  })

  it('AC-9706.1 · AC-9716.7: 처음 1년이 끝나기 전(none·running)에는 open·evening·manual을 잡지 않는다', async () => {
    for (const state of ['none', 'running']) {
      await resetData()
      await putSettings(HA, state === 'none' ? ready({ first_state: 'none', first_from: null, first_to: null }) : running({ evening_at: '00:00' }))
      await become(A)
      for (const kind of ['open', 'evening', 'manual']) expect(await claim(kind, day(0), day(0), { manual: kind === 'manual' }), `${state} ${kind}`).toBe('null')
      expect(await runIds()).toEqual([])
    }
  })
})

describe('AC-9716.7 · AC-9710.5 revisit_claim — 종류별 하루 규칙 · 저녁 시각 · 400일', SLOW, () => {
  it('AC-9716.7: open은 저절로·그날 처음이 켜져 있을 때만, manual은 저절로 꺼짐과 상관없이 잡는다', async () => {
    await putSettings(HA, ready({ auto_on: false }))
    await become(A)
    expect(await claim('open', day(-1), day(-1))).toBe('null')
    const manual = await claim('manual', day(0), day(0))
    expect(manual).toMatch(UUID)
    await clearRuns()
    await setSettings(HA, `auto_on = true, first_open_on = false`)
    await become(A)
    expect(await claim('open', day(-1), day(-1))).toBe('null')
    await setSettings(HA, `first_open_on = true`)
    await become(A)
    expect(await claim('open', day(-1), day(-1))).toMatch(UUID)
  })

  it('AC-9716.7: evening은 저절로·저녁이 켜지고 지금(한국 시각)이 저녁 시각과 같거나 뒤일 때만 잡는다', async () => {
    await putSettings(HA, ready({ evening_at: '00:00', evening_on: false }))
    await become(A)
    expect(await claim('evening', day(0), day(0))).toBe('null')
    await setSettings(HA, `evening_on = true, auto_on = false`)
    await become(A)
    expect(await claim('evening', day(0), day(0))).toBe('null')
    await setSettings(HA, `auto_on = true`)
    await become(A)
    expect(await claim('evening', day(0), day(0))).toMatch(UUID)
    await clearRuns()
    // 아직 저녁 시각 전: 지금보다 늦은 시각(지금이 23:59면 그런 시각이 없어 건너뜀)
    await operator()
    const now = String((await rows(`select to_char(now() at time zone 'Asia/Seoul', 'HH24:MI') as t`))[0].t)
    if (now < '23:59') {
      await setSettings(HA, `evening_at = '23:59'`)
      await become(A)
      expect(await claim('evening', day(0), day(0))).toBe('null')
    }
  })

  it('AC-9716.7 · AC-9710.5: open·evening은 오늘 성공한 같은 종류가 있으면 잡지 않는다(어제 성공·다른 종류는 막지 않음)', async () => {
    await putSettings(HA, ready({ evening_at: '00:00' }))
    const done = await addRun({ kind: 'open', from: day(-1), to: day(-1), startedAgo: 0, finishedAgo: 0 })
    await become(K)
    expect(await claim('open', day(-1), day(-1))).toBe('null')
    const evening = await claim('evening', day(0), day(0))
    expect(evening).toMatch(UUID)
    await dropRun(evening)
    await operator()
    await db.query(`update public.${RUNS} set started_at = now() - interval '25 hours', finished_at = now() - interval '25 hours' where id = $1`, [done])
    await become(K)
    expect(await claim('open', day(-1), day(-1))).toMatch(UUID)
    await clearRuns()
    await addRun({ kind: 'evening', from: day(0), to: day(0), startedAgo: 0, finishedAgo: 0 })
    await become(K)
    expect(await claim('evening', day(0), day(0))).toBe('null')
  })

  it('AC-9710.5 · AC-9716.7: 같은 종류가 실패로 끝나면 마지막 실패 뒤 30분이 지나야 다시 잡는다(멈춘 것도 실패, 다른 종류는 막지 않음)', async () => {
    await putSettings(HA, ready({ evening_at: '00:00' }))
    const failed = await addRun({ kind: 'open', from: day(-1), to: day(-1), startedAgo: 15, beatAgo: 10, finishedAgo: 10, error: 'E-REVISIT-NET' })
    await become(K)
    expect(await claim('open', day(-1), day(-1))).toBe('null')
    const evening = await claim('evening', day(0), day(0))
    expect(evening).toMatch(UUID)
    await dropRun(evening)
    await operator()
    await db.query(`update public.${RUNS} set finished_at = now() - interval '31 minutes' where id = $1`, [failed])
    await become(K)
    const again = await claim('open', day(-1), day(-1))
    expect(again).toMatch(UUID)
    await clearRuns()
    await addRun({ kind: 'evening', from: day(0), to: day(0), startedAgo: 15, beatAgo: 10, finishedAgo: 10, stopped: true })
    await become(K)
    expect(await claim('evening', day(0), day(0))).toBe('null')
  })

  it('AC-9710.5 · AC-9716.7: 오늘 같은 종류 실패가 3번이면 30분이 지나도 그날은 다시 잡지 않는다(2번까지는 잡고, 어제 실패는 세지 않음)', async () => {
    await putSettings(HA, ready())
    // 하루 횟수는 시작 시각(한국 날짜)으로, 30분은 끝난 시각으로 센다 — 두 규칙을 떼어 보려고 시작은 지금, 끝은 31분 전으로 심는다
    const fail = () => addRun({ kind: 'open', from: day(-1), to: day(-1), startedAgo: 0, beatAgo: 31, finishedAgo: 31, error: 'E-REVISIT-BUSY' })
    await fail()
    const second = await fail()
    await become(K)
    const ok = await claim('open', day(-1), day(-1))
    expect(ok).toMatch(UUID)
    await dropRun(ok)
    await fail()
    await become(K)
    expect(await claim('open', day(-1), day(-1))).toBe('null')
    await operator()
    await db.query(`update public.${RUNS} set started_at = now() - interval '25 hours' where id = $1`, [second])
    await become(K)
    expect(await claim('open', day(-1), day(-1))).toMatch(UUID)
  })

  it('AC-9716.7: 잡을 때 그 병원의 400일 넘은 기록을 지운다(399일 줄·다른 병원 줄은 그대로)', async () => {
    await putSettings(HA, ready())
    await addRun({ kind: 'manual', startedAgo: 401 * 1440, beatAgo: 401 * 1440, finishedAgo: 401 * 1440 })
    const keep = await addRun({ kind: 'manual', startedAgo: 399 * 1440, beatAgo: 399 * 1440, finishedAgo: 399 * 1440 })
    const other = await addRun({ hospital: HB, kind: 'manual', startedAgo: 401 * 1440, beatAgo: 401 * 1440, finishedAgo: 401 * 1440 })
    await become(A)
    const id = await claim('manual', day(0), day(0))
    expect(id).toMatch(UUID)
    expect(await runIds()).toEqual([keep, id])
    expect(await runIds(HB)).toEqual([other])
  })
})

describe('AC-9716.8 revisit_report', SLOW, () => {
  /** HA 넣는 PC 준비 + 원장이 manual(오늘) 하나 잡음 */
  async function manualRun(fields: Row = {}) {
    await putSettings(HA, ready(fields))
    await become(A)
    const id = await claim('manual', day(0), day(0))
    expect(id).toMatch(UUID)
    return id
  }

  it('AC-9716.8 · AC-9710.4: 묶음마다 숫자를 더하고 소식 시각을 새로 하며(데스크도), 끝나지 않으면 끝난 때가 비어 있다', async () => {
    const id = await manualRun()
    await operator()
    await db.query(`update public.${RUNS} set beat_at = now() - interval '2 minutes' where id = $1`, [id])
    await become(A)
    expect(await report(id, { counts: { picked: 3, created: 1, same: 1, noPhone: 1, batches: 1 } })).toBe('ok')
    await become(K)
    expect(await report(id, { counts: { picked: 2, updated: 1, rejected: 1, duplicate: 1, tagOnly: 2, batches: 1 } })).toBe('ok')
    expect(await runOf(id)).toMatchObject({
      picked: 5,
      created: 1,
      updated: 1,
      same: 1,
      no_phone: 1,
      rejected: 1,
      duplicate: 1,
      tag_only: 2,
      batches_done: 2,
      finished: false,
      stopped: false,
      error: null,
      beat_now: true,
    })
  })

  it('AC-9716.8: 미리 세기(planned·plannedVisit·plannedTagOnly·batchesLeft)는 그때까지 보낸 수·끝낸 묶음에 더해 적고, tagCounts는 줄 때만 바꾼다', async () => {
    const id = await manualRun()
    await become(A)
    expect(await report(id, { counts: { planned: 10, plannedVisit: 7, plannedTagOnly: 3, batchesLeft: 2 } })).toBe('ok')
    expect(await runOf(id)).toMatchObject({ planned: 10, planned_visit: 7, planned_tag_only: 3, batches_total: 2, picked: 0 })
    await become(A)
    expect(await report(id, { counts: { picked: 4, batches: 1 }, tagCounts: { [TAG_ID]: 5 } })).toBe('ok')
    expect(await report(id, { counts: { planned: 6, plannedVisit: 6, plannedTagOnly: 0, batchesLeft: 1 } })).toBe('ok')
    expect(await runOf(id)).toMatchObject({ planned: 10, planned_visit: 6, planned_tag_only: 0, batches_total: 2, picked: 4, batches_done: 1, tag_counts: { [TAG_ID]: 5 } })
  })

  it('AC-9716.8: 성공으로 끝나면 끝난 때를 적고 through_day = least(그 기록 끝, 오늘−1)이다(더 늦은 through_day는 그대로, 처음엔 비어 있어도)', async () => {
    const id = await manualRun({ through_day: null })
    await become(A)
    expect(await report(id, { done: true, counts: { picked: 1, created: 1, batches: 1 } })).toBe('ok')
    expect(await runOf(id)).toMatchObject({ finished: true, stopped: false, error: null })
    expect((await settingsOf(HA))?.through_day).toBe(day(-1))
    // 더 이른 기간을 넣어도 through_day는 뒤로 가지 않는다
    await clearRuns()
    await become(K)
    const open = await claim('open', day(-4), day(-3))
    await become(K)
    expect(await report(open, { done: true })).toBe('ok')
    expect((await settingsOf(HA))?.through_day).toBe(day(-1))
    // 기간 없는 넣기(꼬리표만)는 through_day를 바꾸지 않는다
    await setSettings(HA, `through_day = $2`, [day(-6)])
    await clearRuns()
    await become(A)
    const tagsOnly = await claim('manual', null, null)
    await become(A)
    expect(await report(tagsOnly, { done: true })).toBe('ok')
    expect((await settingsOf(HA))?.through_day).toBe(day(-6))
    // 어제까지 기간이면 그 끝
    await clearRuns()
    await become(A)
    const past = await claim('manual', day(-5), day(-3))
    await become(A)
    expect(await report(past, { done: true })).toBe('ok')
    expect((await settingsOf(HA))?.through_day).toBe(day(-3))
  })

  it('AC-9706.5 · AC-9716.8: 처음 1년이 성공으로 끝나면 first_state done · 끝난 때 지금 · 멈춘 날 지움 · through_day = least(first_to, 오늘−1)', async () => {
    await putSettings(HA, ready({ first_state: 'none', first_from: null, first_to: null, through_day: null }))
    await become(K)
    const id = await claim('first', day(-364), day(0))
    await become(K)
    expect(await report(id, { done: true, counts: { picked: 900, created: 850, noPhone: 50, batches: 2 } })).toBe('ok')
    expect(await settingsOf(HA)).toMatchObject({ first_state: 'done', finished_now: true, first_paused_on: null, through_day: day(-1) })
    // first_to가 어제보다 이르면 그 날
    await resetData()
    await putSettings(HA, ready({ first_state: 'none', first_from: null, first_to: null, through_day: null }))
    await become(K)
    const early = await claim('first', day(-370), day(-10))
    await become(K)
    expect(await report(early, { done: true })).toBe('ok')
    expect((await settingsOf(HA))?.through_day).toBe(day(-10))
  })

  it('AC-9706.3 · AC-9716.8: 처음 1년을 멈추면(stopped) 기록은 멈춤으로 끝나고 멈춘 날이 오늘이 되며 처음 1년은 running · through_day 그대로다', async () => {
    await putSettings(HA, ready({ first_state: 'none', first_from: null, first_to: null, through_day: null }))
    await become(A)
    const id = await claim('first', day(-364), day(0))
    await become(A)
    expect(await report(id, { done: true, stopped: true, counts: { picked: 500, batches: 1 } })).toBe('ok')
    expect(await runOf(id)).toMatchObject({ finished: true, stopped: true, error: null, picked: 500 })
    expect(await settingsOf(HA)).toMatchObject({ first_state: 'running', first_paused_on: day(0), through_day: null, finished_now: null })
  })

  it('AC-9716.8: 처음 1년 아닌 넣기가 멈추면(stopped) 설정은 바뀌지 않는다', async () => {
    const id = await manualRun()
    const beforeRow = await settingsOf(HA)
    await become(A)
    expect(await report(id, { done: true, stopped: true })).toBe('ok')
    expect(await runOf(id)).toMatchObject({ finished: true, stopped: true })
    expect(await settingsOf(HA)).toEqual(beforeRow)
  })

  it.each(STOPS)('AC-9716.8 · AC-9710.5: %s로 끝나면 stop_error·stop_at을 적고 through_day는 그대로다', async (error) => {
    const id = await manualRun()
    await become(K)
    expect(await report(id, { done: true, error })).toBe('ok')
    expect(await runOf(id)).toMatchObject({ finished: true, error })
    expect(await settingsOf(HA)).toMatchObject({ stop_error: error, stop_now: true, through_day: day(-2) })
  })

  it('AC-9716.8: 멈춤 셋이 아닌 오류로 끝나면 기록에만 남고 멈추지 않는다(through_day 그대로)', async () => {
    const id = await manualRun()
    await become(A)
    expect(await report(id, { done: true, error: 'E-REVISIT-NET' })).toBe('ok')
    expect(await runOf(id)).toMatchObject({ finished: true, error: 'E-REVISIT-NET' })
    expect(await settingsOf(HA)).toMatchObject({ stop_error: null, stop_now: null, through_day: day(-2) })
  })

  it('AC-9716.8: 다른 병원 기록·끝난 기록·없는 기록은 고치지 않는다(오류 없이 그대로)', async () => {
    const id = await manualRun()
    await putSettings(HB, ready({ pc_tag: PC2 }))
    await become(B)
    expect(await report(id, { done: true, error: 'E-REVISIT-KEY', counts: { picked: 9 } })).toBe('ok')
    expect(await runOf(id)).toMatchObject({ finished: false, picked: 0, error: null })
    expect((await settingsOf(HA))?.stop_error).toBeNull()
    await become(A)
    expect(await report(id, { done: true, counts: { picked: 1 } })).toBe('ok')
    const done = await runOf(id)
    const settings = await settingsOf(HA)
    await become(A)
    expect(await report(id, { done: true, error: 'E-REVISIT-IP', counts: { picked: 7 } })).toBe('ok')
    expect(await runOf(id)).toEqual({ ...done, beat_now: done?.beat_now })
    expect(await settingsOf(HA)).toEqual(settings)
    await become(A)
    expect(await report(TAG_ID, { counts: { picked: 1 } })).toBe('ok')
  })

  it.each([
    ['모르는 숫자 열쇠', { counts: { foo: 1 } }],
    ['음수', { counts: { picked: -1 } }],
    ['1,000,001', { counts: { created: 1000001 } }],
    ['소수', { counts: { same: 1.5 } }],
    ['글자 숫자', { counts: { picked: '3' } }],
    ['참거짓', { counts: { picked: true } }],
    ['counts가 배열', { counts: [1] }],
    ['counts가 jsonb null', { counts: null }],
    ['tagCounts 열쇠가 id 모양 아님', { tagCounts: { 'F/U': 1 } }],
    ['tagCounts 값이 글자', { tagCounts: { [TAG_ID]: 'x' } }],
    ['tagCounts 음수', { tagCounts: { [TAG_ID]: -1 } }],
    ['tagCounts 1,000,001', { tagCounts: { [TAG_ID]: 1000001 } }],
    ['tagCounts 배열', { tagCounts: [1] }],
    ['오류 번호 모양 아님', { error: 'oops' }],
  ])('AC-9716.8: %s이면 22023이고 기록은 그대로다', async (_what, a) => {
    const id = await manualRun()
    const beforeRun = await runOf(id)
    await become(A)
    expect(await report(id, a as Report)).toBe('error 22023')
    expect(await runOf(id)).toEqual(beforeRun)
  })

  it.each([
    ['보는 중인 관리자', A, VIEWING],
    ['승인 대기 원장', C, null],
    ['거절된 원장', R, null],
    ['병원 없는 사용자', E, null],
  ])('AC-9716.9: %s는 revisit_report가 42501이다', async (_who, user, headers) => {
    const id = await manualRun()
    for (const h of [HC, HR]) await putSettings(h, ready())
    await become(user, headers)
    expect(await report(id, { counts: { picked: 1 } })).toBe('error 42501')
    expect((await runOf(id))?.picked).toBe(0)
  })

  it('AC-9716.9: run이 없으면(null) 42501, anon은 실행 권한이 없다(42501)', async () => {
    await manualRun()
    await become(A)
    expect(await report(null)).toBe('error 42501')
    await becomeAnon()
    expect(await report(TAG_ID)).toBe('error 42501')
  })
})

describe('AC-9716.9 함수 권한', SLOW, () => {
  it("AC-9716.9: 함수 다섯은 security definer · search_path = '' · authenticated만 실행(PUBLIC·anon 없음)이고 병원 id 인자가 없다", () => {
    const expected: Record<string, { result: string; volatile: string; lang: string }> = {
      'revisit_plan()': { result: 'jsonb', volatile: 's', lang: 'sql' },
      'revisit_link(text,integer)': { result: 'void', volatile: 'v', lang: 'plpgsql' },
      'revisit_test(text,text)': { result: 'void', volatile: 'v', lang: 'plpgsql' },
      'revisit_claim(text,date,date,text,boolean)': { result: 'uuid', volatile: 'v', lang: 'plpgsql' },
      'revisit_report(uuid,boolean,boolean,text,jsonb,jsonb)': { result: 'void', volatile: 'v', lang: 'plpgsql' },
    }
    for (const fn of CALLABLE) {
      const f = fnOf(first, fn)
      expect(f, fn).toMatchObject({ definer: true, config: ['search_path=""'], ...expected[fn] })
      expect(runsAs(f?.acl, 'authenticated'), fn).toBe(true)
      expect(runsAs(f?.acl, 'anon'), fn).toBe(false)
      expect(runsAs(f?.acl, ''), fn).toBe(false)
      // 병원은 함수 안에서만 정한다(my_hospital_id · my_desk_hospital_id)
      expect(String(f?.def), fn).toMatch(/my_hospital_id\(\)/)
    }
    // 원장만인 revisit_link는 데스크 병원을 보지 않는다
    expect(String(fnOf(first, 'revisit_link(text,integer)')?.def)).not.toContain('my_desk_hospital_id')
    for (const fn of ['revisit_plan()', 'revisit_test(text,text)', 'revisit_claim(text,date,date,text,boolean)', 'revisit_report(uuid,boolean,boolean,text,jsonb,jsonb)']) {
      expect(String(fnOf(first, fn)?.def), fn).toContain('my_desk_hospital_id()')
      expect(String(fnOf(first, fn)?.def), fn).toContain('admin_view_hospital_id()')
    }
  })

  it("AC-9716.9: 트리거 함수 둘은 security definer · search_path = ''이고 아무도 직접 부르지 못한다", () => {
    for (const fn of TRIGGER_FUNCTIONS) {
      const f = fnOf(first, fn)
      expect(f, fn).toMatchObject({ definer: true, config: ['search_path=""'], result: 'trigger', lang: 'plpgsql' })
      for (const role of ['anon', 'authenticated', '']) expect(runsAs(f?.acl, role), `${fn} ${role || 'PUBLIC'}`).toBe(false)
    }
  })
})

describe('AC-9716.9 두 번 돌려도 같음 · 이 기능 밖은 안 바뀜', SLOW, () => {
  it('AC-9716.9: 두 번째 실행 뒤 모양과 줄이 첫 실행 뒤와 같다(지운 처음 꼬리표가 다시 생기지 않고, 원장이 바꾼 일정·함수가 쓴 칸·기록·고친 시각 그대로)', () => {
    expect(second).toEqual(first)
    expect(secondRows).toEqual(firstRows)
    expect(secondOwn).toEqual(firstOwn)
    // 비교할 줄이 정말 있다(빈 파일로 이 시험만 통과하지 않게)
    expect(firstOwn.tags.map((t) => [t.hospital_id, t.name])).toEqual([
      [HA, '정기주사'],
      [HA, '장기미방문'],
    ])
    expect(firstOwn.settings.find((s) => s.hospital_id === HA)).toMatchObject({ auto_on: false, evening_at: '20:15', pc_tag: PC1, tags_seeded: true, first_state: 'done' })
    expect(new Date(String(firstOwn.settings[0]?.updated_at)).toISOString()).toBe(OLD)
    expect(firstOwn.runs).toHaveLength(1)
  })

  it('AC-9716.9: 이 파일 전에 있던 줄(병원·관리자·데스크·보기 줄)은 그대로이고, 리비짓 설정 줄의 enabled·defaults도 그대로다', () => {
    expect(firstRows).toEqual(preRows)
    expect(migrated.settings.map((s) => [s.hospital_id, s.enabled, s.defaults])).toEqual([
      [HA, true, D1],
      [HB, false, D2],
    ])
  })

  it('AC-9716.9: 이 기능 밖 표·칸·제약·색인·트리거·정책·권한·함수는 하나도 바뀌지 않는다(revisit_settings는 새 칸·검사·채우기 트리거·칸 권한만 더함)', () => {
    expect(withoutThis(first)).toEqual(withoutThis(before))
    expect(withoutThis(second)).toEqual(withoutThis(before))
    // 새 표·함수는 정말 생겼다
    for (const table of NEW_TABLES) {
      expect(first.access.map((a) => a.relname)).toContain(table)
      expect(before.access.map((a) => a.relname)).not.toContain(table)
    }
    for (const fn of NEW_FUNCTIONS) expect(fnOf(first, fn), fn).toBeDefined()
    expect(columnsOf(first, SETTINGS)).toHaveLength(4 + NEW_SETTING_COLUMNS.length)
  })
})
