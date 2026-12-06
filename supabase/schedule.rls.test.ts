import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 일정 탭 DB(spec schedule REQ-10101, design.md 2절, ADR-069): 표 schedule_events(일정 한 줄 = 한 번짜리 또는 반복 묶음 하나) ·
// 부른 사람 권한 함수 schedule_change('이 일정만'·'앞으로 모두') · 트리거 함수 schedule_events_cap(한 의원 5,000줄).
// sunapShare.rls.test.ts·contacts.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 운영자가 SQL Editor에 붙일 migration 파일을
// **이 파일보다 앞 모든 migration**(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다. 실제 Supabase에는 붙지 않는다.
// Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 내고, 요청 머리(PostgREST의 request.headers)는 set_config로 흉내 낸다.
// 병원·사람·메일·일정 제목·메모는 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261206100000_schedule.sql'
// 이 파일보다 앞 이름의 migration 모두, 파일 이름 차례
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '표·함수가 없다'로 실패한다(무엇이 빠졌는지 시험별로 보인다)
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

// 사람 여덟(design.md 2절 '시험'): 원장 A · A의 데스크 · 원장 B · 대기 원장 · 거절 원장 · 병원 없는 사용자 · 관리자 C · anon
const A = '00000000-0000-4000-8000-0000000000a1' // 승인된 병원 HA 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크(병원 줄 없음)
const B = '00000000-0000-4000-8000-0000000000b1' // 승인된 다른 병원 HB 원장
const P = '00000000-0000-4000-8000-0000000000c2' // 승인 대기 병원 HP 원장
const R = '00000000-0000-4000-8000-0000000000e1' // 거절된 병원 HR 원장
const E = '00000000-0000-4000-8000-0000000000e9' // 병원 줄도 데스크 줄도 없음
const C = '00000000-0000-4000-8000-0000000000c1' // 관리자, 승인된 병원 HC 원장
const USERS = [A, K, B, P, R, E, C]
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const HP = hospitalOf(P)
const HR = hospitalOf(R)
const HC = hospitalOf(C)
const STATUS: Record<string, 'approved' | 'pending' | 'rejected'> = {
  [A]: 'approved',
  [B]: 'approved',
  [P]: 'pending',
  [R]: 'rejected',
  [C]: 'approved',
}
const EMAIL: Record<string, string> = {
  [A]: 'a-clinic@fake.test',
  [K]: 'desk-a@fake.test',
  [B]: 'b-clinic@fake.test',
  [P]: 'p-clinic@fake.test',
  [R]: 'r-clinic@fake.test',
  [E]: 'e-user@fake.test',
  [C]: 'c-admin@fake.test',
}
const LABEL: Record<string, string> = { [HA]: 'A', [HB]: 'B', [HP]: 'P', [HR]: 'R', [HC]: 'C' }

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }

// ── 이 파일이 더하는 것(design.md 2절) ─────────────────────────────────────
const TABLE = 'schedule_events'
const CHANGE_FN = 'schedule_change(uuid,date,text,jsonb)'
const CAP_FN = 'schedule_events_cap()'
const NEW_FUNCTIONS = [CHANGE_FN, CAP_FN]
const OWNER_POLICY = '내 병원 일정'
const GUARD_POLICY = '보는 중에는 그 의원만 · 쓰기 없음'
// 칸 권한(design.md 2절 '권한')
const INSERT_COLUMNS = ['title', 'start_day', 'end_day', 'all_day', 'start_min', 'end_min', 'repeat', 'color', 'memo']
const UPDATE_COLUMNS = ['title', 'start_day', 'end_day', 'all_day', 'start_min', 'end_min', 'repeat', 'repeat_until', 'skip_days', 'color', 'memo']

// 칸 [이름, 타입, 비울 수 있음, 기본값] (design.md 2절 표)
const TZ = 'timestamp with time zone'
const COLUMNS: unknown[][] = [
  ['id', 'uuid', 'NO', 'gen_random_uuid()'],
  ['hospital_id', 'uuid', 'NO', expect.stringMatching(/^(public\.)?my_hospital_id\(\)$/)],
  ['title', 'text', 'NO', null],
  ['start_day', 'date', 'NO', null],
  ['end_day', 'date', 'NO', null],
  ['all_day', 'boolean', 'NO', 'true'],
  ['start_min', 'smallint', 'YES', null],
  ['end_min', 'smallint', 'YES', null],
  ['repeat', 'text', 'NO', "'none'::text"],
  ['repeat_until', 'date', 'YES', null],
  ['skip_days', 'ARRAY', 'NO', "'{}'::date[]"],
  ['color', 'text', 'NO', "'peacock'::text"],
  ['memo', 'text', 'NO', "''::text"],
  ['created_at', TZ, 'NO', 'now()'],
  ['updated_at', TZ, 'NO', 'now()'],
]
// 이름 붙인 표 제약 넷(시험이 이름으로 찾는다) + 칸 제약 넷 + 기본 키 + 바깥 키
const CONSTRAINT_NAMES = [
  'schedule_events_color_check',
  'schedule_events_days',
  'schedule_events_hospital_id_fkey',
  'schedule_events_memo_check',
  'schedule_events_pkey',
  'schedule_events_repeat_check',
  'schedule_events_skips',
  'schedule_events_time',
  'schedule_events_title_check',
  'schedule_events_until',
]

// 정책 글자(빈칸을 하나로 줄여 견줌, sunapShare.rls.test.ts와 같다)
const MINE_QUAL = /^\(hospital_id = \( SELECT (public\.)?my_hospital_id\(\) AS my_hospital_id\)\)$/
const GUARD_QUAL =
  /^\(\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\) OR \(hospital_id = \( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\)\)\)$/
const GUARD_CHECK = /^\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\)$/

// ── 심는 값(모두 지어낸 것) ─────────────────────────────────────────────
const OLD = '2026-01-02T03:04:05.000Z' // 운영자가 트리거 없이 심는 옛 시각
// 한 번짜리 시간 일정(2026-12-07 월 14:00–15:00)
const ONCE: Row = {
  title: '가짜 업체 미팅',
  start_day: '2026-12-07',
  end_day: '2026-12-07',
  all_day: false,
  start_min: 840,
  end_min: 900,
  repeat: 'none',
  color: 'peacock',
  memo: '',
}
// 매주 월요일 10:00–11:00 반복(시작 2026-12-07)
const WEEKLY: Row = {
  title: '가짜 주간 회의',
  start_day: '2026-12-07',
  end_day: '2026-12-07',
  all_day: false,
  start_min: 600,
  end_min: 660,
  repeat: 'week',
  color: 'sage',
  memo: '가짜 회의 메모',
}
// 매달 31일 하루 종일 반복(시작 2026-01-31) — 2월 28일 · 4월 30일이 회차(기본값 5)
const MONTHLY: Row = {
  title: '가짜 월말 정리',
  start_day: '2026-01-31',
  end_day: '2026-01-31',
  all_day: true,
  start_min: null,
  end_min: null,
  repeat: 'month',
  color: 'grape',
  memo: '',
}

let db: PGlite // 지금 사슬 → 이 파일 → 이 파일
type Shape = Awaited<ReturnType<typeof shapeOf>>
let before: Shape
let first: Shape
let second: Shape
let firstOwn: Row[]
let secondOwn: Row[]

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

type Actor = 'owner' | 'desk' | 'other' | 'pending' | 'rejected' | 'none' | 'admin' | 'anon'
async function act(actor: Actor) {
  if (actor === 'owner') await become(A)
  else if (actor === 'desk') await become(K)
  else if (actor === 'other') await become(B)
  else if (actor === 'pending') await become(P)
  else if (actor === 'rejected') await become(R)
  else if (actor === 'none') await become(E)
  else if (actor === 'admin') await become(C)
  else await becomeAnon()
}

/** 관리자 C가 그 의원 보기를 시작하고(start_admin_view) 받은 열쇠를 요청 머리 x-ssk-view에 담아 C로 바꾼다 */
async function viewAs(hospital: string) {
  await become(C)
  const [{ key }] = await rows(`select public.start_admin_view($1) as key`, [hospital])
  await become(C, JSON.stringify({ 'x-ssk-view': key }))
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

/** 지금 역할로 줄 하나 넣기(PostgREST 모양: json 줄을 표 모양으로 풀어 보낸 칸만) */
function send(row: Row) {
  const columns = Object.keys(row).join(', ')
  return db.query<Row>(
    `insert into public.${TABLE} (${columns}) select ${columns} from json_populate_record(null::public.${TABLE}, $1::json) returning id`,
    [JSON.stringify(row)],
  )
}

/** 지금 역할로 넣고 새 줄 id */
async function add(row: Row) {
  return String((await send(row)).rows[0].id)
}

/** 운영자가 그 병원에 줄 하나(RLS·칸 권한을 건너뛴다. 제약·트리거는 돈다) → 새 줄 id */
async function put(hospital: string, row: Row, extra: Row = {}) {
  await operator()
  return add({ hospital_id: hospital, ...row, ...extra })
}

/** 지금 역할로 schedule_change(p_id, p_day, p_scope, p_event) → 돌려준 id */
async function change(id: string, day: string | null, scope: string | null, event: unknown) {
  const body = event === null ? null : JSON.stringify(event)
  const [found] = await rows(`select public.schedule_change($1::uuid, $2::date, $3::text, $4::jsonb) as id`, [id, day, scope, body])
  return String(found.id)
}

/** 지금 역할로 schedule_change 결과: 'ok' 또는 'error <오류 번호>' */
async function changeOutcome(id: string, day: string | null, scope: string | null, event: unknown) {
  return (await outcome(() => change(id, day, scope, event).then(() => ({ affectedRows: 0 })))).replace(/^ok 0$/, 'ok')
}

/** 지금 역할로 그 표의 줄이 어느 병원 것인지(병원 글자, 줄마다) */
async function labels() {
  return (await rows(`select hospital_id from public.${TABLE}`)).map((r) => LABEL[String(r.hospital_id)] ?? '?').sort()
}

const SELECT_ALL = `select id, hospital_id, title, start_day::text as start_day, end_day::text as end_day, all_day, start_min, end_min,
  repeat, repeat_until::text as repeat_until, skip_days::text[] as skip_days, color, memo, created_at::text as created_at,
  updated_at::text as updated_at from public.${TABLE}`

/** 운영자 눈으로 본 표 전체(바뀌지 않았는지 견줄 때) */
async function dumpOwn() {
  await operator()
  return rows(`${SELECT_ALL} order by hospital_id, id`)
}

/** 운영자 눈으로 본 그 줄(없으면 undefined) */
async function rowOf(id: string) {
  await operator()
  return (await rows(`${SELECT_ALL} where id = $1`, [id]))[0]
}

/** 운영자 눈으로 그 병원 줄 수 */
async function countOf(hospital: string) {
  await operator()
  return Number((await rows(`select count(*)::int as n from public.${TABLE} where hospital_id = $1`, [hospital]))[0].n)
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
      `select conrelid::regclass::text as tbl, conname, contype, pg_get_constraintdef(oid) as def from pg_constraint
       where connamespace = 'public'::regnamespace order by 1, 2`,
    ),
    access: await q(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity, (select array_agg(item::text order by item::text) from unnest(c.relacl) item) as acl,
              (select array_agg(a.attname || ':' || coalesce(a.attacl::text, '') order by a.attnum) from pg_attribute a
                where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns
       from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'S') order by 1`,
    ),
    columnPrivileges: await q(
      `select table_name, column_name, grantee, privilege_type, is_grantable from information_schema.column_privileges
       where table_schema = 'public' order by 1, 2, 3, 4`,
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
const isNew = (name: unknown) => bare(name) === TABLE

/** 사용자·병원·관리자·데스크 줄(운영자). 병원 줄을 따라 일정 줄·보기 줄이 함께 비워진다 */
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
  await db.query('insert into public.admins (user_id) values ($1)', [C])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, $2)`, [HA, EMAIL[K]])
}

beforeAll(async () => {
  db = await PGlite.create()
  await migrate(db)
  await resetData()
  before = await shapeOf(db)
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  // 첫 실행 뒤 줄을 심는다(뺀 날·끝·옛 시각까지). 두 번째 실행이 줄을 그대로 두는지 본다. 파일이 없으면 그 시험만 실패하게
  await put(HA, WEEKLY, { skip_days: ['2026-12-14'], repeat_until: '2027-03-01', created_at: OLD, updated_at: OLD }).catch(() => undefined)
  await put(HB, ONCE, { created_at: OLD, updated_at: OLD }).catch(() => undefined)
  firstOwn = await dumpOwn().catch(() => [])
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  secondOwn = await dumpOwn().catch(() => [])
}, 300_000)

afterAll(async () => {
  await db.close()
})

// 시험마다 빈 표에서 시작한다. 운영자(superuser)는 RLS를 건너뛴다
beforeEach(async () => {
  await resetData()
}, 60_000)

describe('AC-10101.1 파일 · 사슬 · 두 번 실행 · 표 모양 · 권한', SLOW, () => {
  it('AC-10101.1: 시험 사슬은 이 파일보다 앞인 migration 모두이고, 이 파일이 있으며 줄 끝이 LF이고 머리 주석에 무엇·실행·먼저·두 번·관문·명세 번호가 있다', () => {
    for (const name of [
      '20261028000000_auth.sql',
      '20261030000000_precheck_settings.sql',
      '20261118100000_desk_accounts.sql',
      '20261124000000_admin_view.sql',
      '20261206000000_stats_board.sql',
    ]) {
      expect(CHAIN_NAMES, name).toContain(name)
    }
    expect(CHAIN_NAMES).not.toContain(FILE_NAME)
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      TABLE,
      'schedule_change',
      'schedule_events_cap',
      'REQ-10101',
      'ADR-069',
      '운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '20261028000000_auth.sql',
      '20261030000000_precheck_settings.sql',
      '20261124000000_admin_view.sql',
      '두 번 붙여 넣어도 그대로다',
      '이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      '환자',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-10101.1: 두 번 돌려도 되는 문장만 쓴다(표·색인은 if not exists, 함수·트리거는 or replace, 정책은 지우고 다시, 표·줄 지우기 없음)', () => {
    expect((TOP.match(new RegExp(`create\\s+table\\s+if\\s+not\\s+exists\\s+public\\.${TABLE}\\b`, 'gi')) ?? []).length).toBe(1)
    expect(TOP).not.toMatch(/create\s+table\s+(?!if\s+not\s+exists)/i)
    expect(TOP).toMatch(/create\s+index\s+if\s+not\s+exists\s+schedule_events_hospital_start\s+on\s+public\.schedule_events/i)
    expect(TOP).not.toMatch(/create\s+(unique\s+)?index\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+function/i)
    expect(TOP).not.toMatch(/create\s+(constraint\s+)?trigger/i)
    expect((TOP.match(/create\s+or\s+replace\s+trigger/gi) ?? []).length).toBe(2)
    expect(TOP).not.toMatch(/^\s*(drop\s+(?!policy\s+if\s+exists)|truncate|delete)\b/im)
    // 이 파일은 새 표 하나만 고친다
    for (const [, target] of TOP.matchAll(/^\s*alter\s+table\s+(\S+)/gim)) expect(target).toBe(`public.${TABLE}`)
    // 정책을 만들기 전에 늘 같은 이름을 지운다
    const created = [...TOP.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+(\S+)/gi)]
    expect(created).toHaveLength(2)
    for (const [, name, table] of created) expect(TOP, `${table} ${name}`).toContain(`drop policy if exists "${name}" on ${table};`)
  })

  it('AC-10101.1: 표 권한은 public·anon·authenticated 모두 거둔 뒤에만 주고, RLS를 먼저 켠다', () => {
    const rls = TOP.search(new RegExp(`alter table public\\.${TABLE} enable row level security;`))
    const revoke = TOP.search(new RegExp(`revoke all on table public\\.${TABLE} from public, anon, authenticated;`))
    expect(rls).toBeGreaterThanOrEqual(0)
    expect(revoke).toBeGreaterThan(rls)
    const grants = [...TOP.matchAll(new RegExp(`^grant [^;]+ on table public\\.${TABLE} to [^;]+;`, 'gm'))]
    expect(grants.length).toBe(3)
    for (const grant of grants) expect(grant.index).toBeGreaterThan(revoke)
  })

  it('AC-10101.1: 함수 권한은 public·anon·authenticated 모두 거둔 뒤 schedule_change만 authenticated에 준다', () => {
    for (const fn of ['public.schedule_change(uuid, date, text, jsonb)', 'public.schedule_events_cap()']) {
      expect(TOP, fn).toContain(`revoke all on function ${fn} from public, anon, authenticated;`)
    }
    const revoke = TOP.search(/revoke all on function public\.schedule_change\(uuid, date, text, jsonb\) from public, anon, authenticated;/)
    const grants = [...TOP.matchAll(/^grant execute on function ([^;]+) to ([^;]+);/gm)]
    expect(grants.map(([, fn, role]) => [fn, role])).toEqual([['public.schedule_change(uuid, date, text, jsonb)', 'authenticated']])
    expect(grants[0].index).toBeGreaterThan(revoke)
  })

  it('AC-10101.1: 두 번째 실행 뒤 표·칸·제약·정책·권한·함수·트리거 모양과 이미 있던 줄(뺀 날·끝·시각까지)이 첫 실행 뒤와 같다', () => {
    expect(second).toEqual(first)
    expect(firstOwn).toHaveLength(2)
    expect(firstOwn.find((r) => r.hospital_id === HA)).toMatchObject({ skip_days: ['2026-12-14'], repeat_until: '2027-03-01' })
    for (const row of firstOwn) {
      expect(String(row.created_at)).toMatch(/^2026-01-02 /)
      expect(String(row.updated_at)).toMatch(/^2026-01-02 /)
    }
    expect(secondOwn).toEqual(firstOwn)
  })

  it('AC-10101.1: 새 표는 design.md 2절 칸·기본값이고 RLS가 켜져 있다', () => {
    expect(first.columns.filter((c) => c.table_name === TABLE).map((c) => [c.column_name, c.data_type, c.is_nullable, c.column_default])).toEqual(
      COLUMNS,
    )
    const access = first.access.find((t) => t.relname === TABLE)
    expect(access?.relrowsecurity).toBe(true)
  })

  it('AC-10101.1: 제약은 이름 붙인 넷(days·time·until·skips)과 칸 제약·기본 키·병원 바깥 키(지우면 함께 지움)이고, 색인은 (hospital_id, start_day)다', () => {
    // not null은 칸 모양 시험이 본다(이 Postgres는 not null도 contype 'n' 제약 줄로 적는다)
    const mine = first.constraints.filter((c) => bare(c.tbl) === TABLE && c.contype !== 'n')
    expect(mine.map((c) => c.conname).sort()).toEqual(CONSTRAINT_NAMES)
    for (const name of ['schedule_events_days', 'schedule_events_time', 'schedule_events_until', 'schedule_events_skips']) {
      expect(mine.find((c) => c.conname === name)?.contype, name).toBe('c')
    }
    expect(mine.find((c) => c.contype === 'p')?.def).toBe('PRIMARY KEY (id)')
    expect(mine.find((c) => c.contype === 'f')?.def).toMatch(/^FOREIGN KEY \(hospital_id\) REFERENCES (public\.)?hospitals\(id\) ON DELETE CASCADE$/)
    expect(first.indexes.filter((i) => i.tablename === TABLE).map((i) => [i.indexname, i.indexdef])).toEqual([
      ['schedule_events_hospital_start', 'CREATE INDEX schedule_events_hospital_start ON public.schedule_events USING btree (hospital_id, start_day)'],
      ['schedule_events_pkey', 'CREATE UNIQUE INDEX schedule_events_pkey ON public.schedule_events USING btree (id)'],
    ])
  })

  it('AC-10101.1: 트리거는 고친 시각(before update · 줄마다 · 지금 있는 touch_updated_at)과 5,000줄 한도(before insert · 줄마다) 둘뿐이다', () => {
    const defs = first.triggers.filter((t) => bare(t.tbl) === TABLE).map((t) => [t.tgname, squash(t.def)])
    expect(defs).toEqual([
      ['schedule_events_cap', expect.stringMatching(/BEFORE INSERT ON public\.schedule_events FOR EACH ROW EXECUTE FUNCTION (public\.)?schedule_events_cap\(\)$/)],
      ['schedule_events_touch', expect.stringMatching(/BEFORE UPDATE ON public\.schedule_events FOR EACH ROW EXECUTE FUNCTION (public\.)?touch_updated_at\(\)$/)],
    ])
  })

  it('AC-10101.1: public·anon 표 권한이 없고, authenticated는 표 단위로 읽기·지우기, 칸 단위로 정해 둔 넣기·고치기만이다', async () => {
    const access = first.access.find((t) => t.relname === TABLE)
    const acl = (access?.acl as string[] | null) ?? []
    expect(acl.filter((item) => item.startsWith('anon=') || item.startsWith('='))).toEqual([])
    expect(acl.filter((item) => item.startsWith('authenticated=')).map((item) => item.replace(/^authenticated=([^/]*)\/.*$/, '$1'))).toEqual(['rd'])
    for (const column of COLUMNS.map((c) => String(c[0]))) {
      const [privilege] = await rows(
        `select has_column_privilege('anon', $1, $2, 'SELECT') as anon_read,
                has_column_privilege('anon', $1, $2, 'INSERT') as anon_insert,
                has_column_privilege('anon', $1, $2, 'UPDATE') as anon_update,
                has_column_privilege('authenticated', $1, $2, 'SELECT') as can_read,
                has_column_privilege('authenticated', $1, $2, 'INSERT') as can_insert,
                has_column_privilege('authenticated', $1, $2, 'UPDATE') as can_update`,
        [`public.${TABLE}`, column],
      )
      expect(privilege, column).toEqual({
        anon_read: false,
        anon_insert: false,
        anon_update: false,
        can_read: true,
        can_insert: INSERT_COLUMNS.includes(column),
        can_update: UPDATE_COLUMNS.includes(column),
      })
    }
    for (const [privilege, auth] of [
      ['DELETE', true],
      ['TRUNCATE', false],
      ['TRIGGER', false],
      ['REFERENCES', false],
    ] as const) {
      const [found] = await rows(`select has_table_privilege('anon', $1, $2) as anon, has_table_privilege('authenticated', $1, $2) as auth`, [
        `public.${TABLE}`,
        privilege,
      ])
      expect(found, privilege).toEqual({ anon: false, auth })
    }
  })

  it('AC-10101.1: schedule_change는 부른 사람 권한·plpgsql·search_path 비움·uuid를 돌려주고 authenticated만 실행한다(PUBLIC·anon 없음)', () => {
    const f = fnOf(first, CHANGE_FN)
    expect(f).toMatchObject({ lang: 'plpgsql', result: 'uuid', definer: false, config: ['search_path=""'] })
    expect(squash(f?.def)).toContain('p_event jsonb DEFAULT NULL')
    expect(runsAs(f?.acl, 'authenticated')).toBe(true)
    expect(runsAs(f?.acl, 'anon')).toBe(false)
    expect(runsAs(f?.acl, '')).toBe(false)
  })

  it('AC-10101.1: schedule_events_cap은 부른 사람 권한·plpgsql·search_path 비움 트리거 함수이고 아무에게도 실행 권한이 없다', () => {
    const f = fnOf(first, CAP_FN)
    expect(f).toMatchObject({ lang: 'plpgsql', result: 'trigger', definer: false, config: ['search_path=""'] })
    for (const role of ['anon', 'authenticated', '']) expect(runsAs(f?.acl, role), role || 'PUBLIC').toBe(false)
  })

  it.each(['owner', 'anon'] as Actor[])('AC-10101.1: %s는 schedule_events_cap을 바로 부를 수 없다(42501)', async (actor) => {
    await act(actor)
    expect(await outcome(() => db.query('select public.schedule_events_cap()'))).toBe('error 42501')
  })

  it('AC-10101.1: 병원 줄을 지우면 그 병원 일정도 지워지고 다른 병원 일정은 그대로다', async () => {
    await put(HA, ONCE)
    await put(HB, ONCE)
    await operator()
    await db.query('delete from public.hospitals where id = $1', [HA])
    expect(await labels()).toEqual(['B'])
  })
})

describe('AC-10101.2 원장 A — 넣기·읽기·고치기·지우기 · 정해 둔 칸만 · updated_at', SLOW, () => {
  it('AC-10101.2: A가 넣으면 hospital_id는 A의 병원(기본값)이고, 읽고·고치고·지울 수 있다', async () => {
    await become(A)
    const id = await add(ONCE)
    const weekly = await add(WEEKLY)
    expect(await rows(`select id, hospital_id, title, repeat from public.${TABLE} order by title`)).toEqual([
      { id, hospital_id: HA, title: '가짜 업체 미팅', repeat: 'none' },
      { id: weekly, hospital_id: HA, title: '가짜 주간 회의', repeat: 'week' },
    ])
    expect(await outcome(() => db.query(`update public.${TABLE} set title = '가짜 미팅 바꿈', memo = '가짜 메모' where id = $1`, [id]))).toBe('ok 1')
    // 반복 끝·뺀 날은 고치기 권한이 있다(schedule_change가 부른 사람 권한으로 쓴다)
    expect(
      await outcome(() =>
        db.query(`update public.${TABLE} set skip_days = '{2026-12-14}', repeat_until = '2027-01-31' where id = $1`, [weekly]),
      ),
    ).toBe('ok 1')
    expect(await rowOf(id)).toMatchObject({ title: '가짜 미팅 바꿈', memo: '가짜 메모', hospital_id: HA })
    expect(await rowOf(weekly)).toMatchObject({ skip_days: ['2026-12-14'], repeat_until: '2027-01-31' })
    await become(A)
    expect(await outcome(() => db.query(`delete from public.${TABLE} where id = $1`, [id]))).toBe('ok 1')
    expect(await labels()).toEqual(['A'])
  })

  it('AC-10101.2: 넣을 때 칸을 안 보내면 기본값이다(하루 종일 참·반복 안 함·공작·빈 메모·끝없음·뺀 날 없음·id·시각)', async () => {
    await become(A)
    const id = await add({ title: '가짜 하루 일정', start_day: '2026-12-09', end_day: '2026-12-09' })
    const row = await rowOf(id)
    expect(row).toMatchObject({
      hospital_id: HA,
      all_day: true,
      start_min: null,
      end_min: null,
      repeat: 'none',
      repeat_until: null,
      skip_days: [],
      color: 'peacock',
      memo: '',
    })
    expect(String(row?.id)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(row?.created_at).toBe(row?.updated_at)
  })

  it.each([
    ['id', { id: '20000000-0000-4000-8000-000000000001' }],
    ['hospital_id', { hospital_id: HA }],
    ['created_at', { created_at: OLD }],
    ['updated_at', { updated_at: OLD }],
    ['repeat_until', { repeat: 'week', repeat_until: '2027-01-31' }],
    ['skip_days', { repeat: 'week', skip_days: ['2026-12-14'] }],
  ] as const)('AC-10101.2: A는 %s 칸을 넣을 수 없다(칸 권한 없음 → 42501)', async (_column, extra) => {
    await become(A)
    expect(await outcome(() => send({ ...ONCE, ...extra }))).toBe('error 42501')
    expect(await dumpOwn()).toEqual([])
  })

  it.each([
    ['id', `id = '20000000-0000-4000-8000-000000000001'`],
    ['hospital_id', `hospital_id = '${HB}'`],
    ['created_at', `created_at = '${OLD}'`],
    ['updated_at', `updated_at = '${OLD}'`],
  ] as const)('AC-10101.2: A는 %s 칸을 고칠 수 없다(칸 권한 없음 → 42501)', async (_column, set) => {
    await put(HA, ONCE)
    const was = await dumpOwn()
    await become(A)
    expect(await outcome(() => db.query(`update public.${TABLE} set ${set}`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(was)
  })

  it('AC-10101.2: 고치면 updated_at이 새 시각이 되고 created_at은 그대로다', async () => {
    const id = await put(HA, ONCE, { created_at: OLD, updated_at: OLD })
    await become(A)
    expect(await outcome(() => db.query(`update public.${TABLE} set title = '가짜 미팅 다시' where id = $1`, [id]))).toBe('ok 1')
    await operator()
    expect(
      await rows(
        `select created_at = $2::timestamptz as same_created, updated_at > now() - interval '1 minute' and updated_at <= now() as fresh
         from public.${TABLE} where id = $1`,
        [id, OLD],
      ),
    ).toEqual([{ same_created: true, fresh: true }])
  })
})

describe('AC-10101.3 다른 원장·데스크·대기·거절·병원 없음·anon', SLOW, () => {
  it.each(['other', 'desk', 'pending', 'rejected', 'none'] as Actor[])(
    'AC-10101.3: %s는 A의 일정을 읽어도 0줄이고 고치기·지우기도 0줄이며 schedule_change는 P0002, 줄은 그대로다',
    async (actor) => {
      const id = await put(HA, WEEKLY)
      const was = await dumpOwn()
      await act(actor)
      expect(await rows(`select * from public.${TABLE}`)).toEqual([])
      expect(await outcome(() => db.query(`update public.${TABLE} set title = '가짜 남의 고침'`))).toBe('ok 0')
      expect(await outcome(() => db.query(`update public.${TABLE} set title = '가짜 남의 고침' where id = $1`, [id]))).toBe('ok 0')
      expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('ok 0')
      expect(await changeOutcome(id, '2026-12-14', 'one', null)).toBe('error P0002')
      expect(await changeOutcome(id, '2026-12-14', 'future', ONCE)).toBe('error P0002')
      expect(await dumpOwn()).toEqual(was)
    },
  )

  it('AC-10101.3: anon은 읽기·넣기·고치기·지우기·schedule_change 모두 권한 없음(42501)이고 줄은 그대로다', async () => {
    const id = await put(HA, WEEKLY)
    const was = await dumpOwn()
    await becomeAnon()
    expect(await outcome(() => db.query(`select * from public.${TABLE}`))).toBe('error 42501')
    expect(await outcome(() => send(ONCE))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set title = '가짜'`))).toBe('error 42501')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('error 42501')
    expect(await changeOutcome(id, '2026-12-14', 'one', null)).toBe('error 42501')
    expect(await dumpOwn()).toEqual(was)
  })

  it('AC-10101.3: B가 넣으면 B 병원 줄로만 들어가고, hospital_id를 A로 줄 수 없다(42501)', async () => {
    await put(HA, ONCE)
    await become(B)
    await add(ONCE)
    expect(await outcome(() => send({ ...ONCE, hospital_id: HA }))).toBe('error 42501')
    expect(await labels()).toEqual(['B'])
    await operator()
    expect(await labels()).toEqual(['A', 'B'])
  })

  it.each(['desk', 'pending', 'rejected'] as Actor[])('AC-10101.3: %s의 넣기는 거부(42501)되고 아무 줄도 생기지 않는다', async (actor) => {
    await act(actor)
    expect(await outcome(() => send(ONCE))).toBe('error 42501')
    expect(await dumpOwn()).toEqual([])
  })

  it('AC-10101.3: 병원 없는 사용자의 넣기는 먼저 걸리는 쪽(42501 또는 23502)으로 거부되고 아무 줄도 생기지 않는다', async () => {
    await act('none')
    expect(await outcome(() => send(ONCE))).toMatch(/^error (42501|23502)$/)
    expect(await dumpOwn()).toEqual([])
  })
})

describe('AC-10101.4 관리자 C — 자기 의원만 · 보는 중이면 0줄·쓰기 거부', SLOW, () => {
  it('AC-10101.4: C는 자기 로그인으로 자기 의원(HC) 일정만 넣고·읽고·고치고·지우고 schedule_change를 쓴다(A·B 줄은 그대로)', async () => {
    await put(HA, ONCE)
    await put(HB, ONCE)
    const others = await dumpOwn()
    await become(C)
    expect(await labels()).toEqual([])
    const id = await add(ONCE)
    const weekly = await add(WEEKLY)
    expect(await labels()).toEqual(['C', 'C'])
    expect(await outcome(() => db.query(`update public.${TABLE} set memo = '가짜 관리자 메모'`))).toBe('ok 2')
    expect(await change(weekly, '2026-12-14', 'one', null)).toBe(weekly)
    expect(await outcome(() => db.query(`delete from public.${TABLE} where id = $1`, [id]))).toBe('ok 1')
    expect(await labels()).toEqual(['C'])
    expect((await dumpOwn()).filter((r) => r.hospital_id !== HC)).toEqual(others)
  })

  it('AC-10101.4: 시험 머리가 맞다 — C가 A 의원을 보는 중이면 admin_view_hospital_id()가 HA, 아니면 null이다', async () => {
    await viewAs(HA)
    expect(await rows(`select public.admin_view_hospital_id() as h`)).toEqual([{ h: HA }])
    await become(C)
    expect(await rows(`select public.admin_view_hospital_id() as h`)).toEqual([{ h: null }])
  })

  it('AC-10101.4: C가 A 의원을 보는 중이면 A의 줄·C 자기 줄 모두 0줄, 넣기 42501, 고치기·지우기 0줄, schedule_change P0002이고 아무것도 바뀌지 않는다', async () => {
    const weeklyA = await put(HA, WEEKLY)
    const weeklyC = await put(HC, WEEKLY)
    await put(HC, ONCE)
    const was = await dumpOwn()
    await viewAs(HA)
    expect(await labels()).toEqual([])
    expect(await outcome(() => send(ONCE))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set title = '가짜 보는 중 고침'`))).toBe('ok 0')
    expect(await outcome(() => db.query(`update public.${TABLE} set title = '가짜 보는 중 고침' where hospital_id = $1`, [HA]))).toBe('ok 0')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('ok 0')
    for (const id of [weeklyA, weeklyC]) {
      expect(await changeOutcome(id, '2026-12-14', 'one', null), id).toBe('error P0002')
      expect(await changeOutcome(id, '2026-12-14', 'one', ONCE), id).toBe('error P0002')
      expect(await changeOutcome(id, '2026-12-07', 'future', null), id).toBe('error P0002')
    }
    expect(await dumpOwn()).toEqual(was)
  })
})

describe('AC-10101.5 값 제약', SLOW, () => {
  const bads: [string, Row, string][] = [
    ['제목 빈 글', { title: '' }, '23514'],
    ['제목 51자', { title: '가'.repeat(51) }, '23514'],
    ['제목 앞 빈칸', { title: ' 가짜 미팅' }, '23514'],
    ['제목 뒤 빈칸', { title: '가짜 미팅 ' }, '23514'],
    ['제목 줄바꿈', { title: '가짜\n미팅' }, '23514'],
    ['제목 없음(null)', { title: null }, '23502'],
    ['끝 날 < 시작 날', { all_day: true, start_min: null, end_min: null, end_day: '2026-12-06' }, '23514'],
    ['31일 넘음(끝 − 시작 = 31)', { all_day: true, start_min: null, end_min: null, start_day: '2026-12-01', end_day: '2027-01-01' }, '23514'],
    ['하루 종일인데 시각 있음', { all_day: true }, '23514'],
    ['하루 종일인데 시작 시각만 있음', { all_day: true, end_min: null }, '23514'],
    ['시간 일정인데 시각 없음', { start_min: null, end_min: null }, '23514'],
    ['시간 일정인데 시작 시각 없음', { start_min: null }, '23514'],
    ['시간 일정인데 끝 시각 없음', { end_min: null }, '23514'],
    ['시간 일정인데 여러 날', { end_day: '2026-12-08' }, '23514'],
    ['시작 5분 단위 아님', { start_min: 842 }, '23514'],
    ['끝 5분 단위 아님', { end_min: 901 }, '23514'],
    ['끝 = 시작', { end_min: 840 }, '23514'],
    ['끝 < 시작', { end_min: 835 }, '23514'],
    ['끝 1445', { start_min: 1380, end_min: 1445 }, '23514'],
    ['시작 1440', { start_min: 1440, end_min: 1440 }, '23514'],
    ['시작 −5', { start_min: -5 }, '23514'],
    ['반복 x', { repeat: 'x' }, '23514'],
    ['색 blue', { color: 'blue' }, '23514'],
    ['메모 501자', { memo: '가'.repeat(501) }, '23514'],
    ['하루 종일 null', { all_day: null }, '23502'],
  ]
  it.each(bads)('AC-10101.5: %s이면 거부된다', async (_name, extra, code) => {
    await become(A)
    expect(await outcome(() => send({ ...ONCE, ...extra }))).toBe(`error ${code}`)
    expect(await dumpOwn()).toEqual([])
  })

  const goods: [string, Row][] = [
    ['제목 50자', { title: '가'.repeat(50) }],
    ['제목 1자', { title: '가' }],
    ['메모 500자', { memo: '가'.repeat(500) }],
    ['31일(끝 − 시작 = 30) 하루 종일', { all_day: true, start_min: null, end_min: null, start_day: '2026-12-01', end_day: '2026-12-31' }],
    ['00:00~24:00', { start_min: 0, end_min: 1440 }],
    ['00:00~00:05', { start_min: 0, end_min: 5 }],
    ['23:55~24:00', { start_min: 1435, end_min: 1440 }],
    ['매달 반복', { repeat: 'month' }],
    ['색 흑연', { color: 'graphite' }],
  ]
  it.each(goods)('AC-10101.5: %s는 들어간다', async (_name, extra) => {
    await become(A)
    expect(await outcome(() => send({ ...ONCE, ...extra }))).toBe('ok 1')
    expect(await countOf(HA)).toBe(1)
  })

  // 반복 끝·뺀 날은 넣기 권한이 없어 A가 고치기로 본다
  const badRepeats: [string, Row, string][] = [
    ['반복 안 함인데 끝 날 있음', { repeat: 'none', repeat_until: '2027-01-31' }, '23514'],
    ['반복 안 함인데 뺀 날 있음', { repeat: 'none', skip_days: ['2026-12-14'] }, '23514'],
    ['반복 끝 < 시작 날', { repeat_until: '2026-12-06' }, '23514'],
    ['뺀 날 501개', { skip_days: 501 }, '23514'],
    ['null 든 뺀 날 배열', { skip_days: ['2026-12-14', null] }, '23514'],
    ['뺀 날 null', { skip_days: null }, '23502'],
  ]
  /** 뺀 날 n개(숫자면 시작 뒤 매주 n개) */
  const skipsOf = (value: unknown) =>
    typeof value === 'number' ? Array.from({ length: value }, (_, i) => new Date(Date.UTC(2026, 11, 14 + 7 * i)).toISOString().slice(0, 10)) : value

  it.each(badRepeats)('AC-10101.5: %s이면 거부된다(고치기)', async (_name, set, code) => {
    const id = await put(HA, WEEKLY)
    const was = await dumpOwn()
    await become(A)
    const keys = Object.keys(set)
    const values = keys.map((key) => (key === 'skip_days' ? skipsOf(set[key]) : set[key]))
    const assign = keys.map((key, i) => `${key} = $${i + 2}`).join(', ')
    expect(await outcome(() => db.query(`update public.${TABLE} set ${assign} where id = $1`, [id, ...values]))).toBe(`error ${code}`)
    expect(await dumpOwn()).toEqual(was)
  })

  it('AC-10101.5: 뺀 날 500개 · 반복 끝 = 시작 날은 들어간다(고치기)', async () => {
    const id = await put(HA, WEEKLY)
    await become(A)
    expect(await outcome(() => db.query(`update public.${TABLE} set skip_days = $2 where id = $1`, [id, skipsOf(500)]))).toBe('ok 1')
    expect(await outcome(() => db.query(`update public.${TABLE} set repeat_until = start_day where id = $1`, [id]))).toBe('ok 1')
    const row = await rowOf(id)
    expect((row?.skip_days as string[]).length).toBe(500)
    expect(row?.repeat_until).toBe('2026-12-07')
  })
})

describe('AC-10101.6 schedule_change · 이 일정만', SLOW, () => {
  it("AC-10101.6: 'one' + 새 값 없음이면 그날이 뺀 날에 날짜 차례로 더해지고 그 줄 id를 돌려주며 줄은 하나 그대로다", async () => {
    await become(A)
    const id = await add(WEEKLY)
    expect(await change(id, '2026-12-21', 'one', null)).toBe(id)
    expect(await change(id, '2026-12-14', 'one', null)).toBe(id)
    expect(await rowOf(id)).toMatchObject({ ...WEEKLY, hospital_id: HA, skip_days: ['2026-12-14', '2026-12-21'], repeat_until: null })
    expect(await countOf(HA)).toBe(1)
  })

  it("AC-10101.6: 'one' + 새 값이면 같은 문장에서 그날을 빼고 반복 안 함 새 줄(새 값의 칸, 그 의원)을 넣어 새 줄 id를 돌려준다(새 값의 반복 칸은 무시)", async () => {
    await become(A)
    const id = await add(WEEKLY)
    const event = {
      title: '가짜 회의 옮김',
      start_day: '2026-12-15',
      end_day: '2026-12-15',
      all_day: false,
      start_min: 900,
      end_min: 960,
      repeat: 'week',
      color: 'tomato',
      memo: '가짜 옮긴 메모',
    }
    const created = await change(id, '2026-12-14', 'one', event)
    expect(created).not.toBe(id)
    expect(await rowOf(id)).toMatchObject({ ...WEEKLY, skip_days: ['2026-12-14'], repeat_until: null })
    expect(await rowOf(created)).toMatchObject({ ...event, hospital_id: HA, repeat: 'none', repeat_until: null, skip_days: [] })
    expect(await countOf(HA)).toBe(2)
  })

  it("AC-10101.6: 'one' 새 값에 memo가 없으면 빈 글이고, 하루 종일 새 값도 받는다", async () => {
    await become(A)
    const id = await add(WEEKLY)
    const created = await change(id, '2026-12-28', 'one', {
      title: '가짜 하루 종일로',
      start_day: '2026-12-28',
      end_day: '2026-12-29',
      all_day: true,
      start_min: null,
      end_min: null,
      repeat: 'none',
      color: 'banana',
    })
    expect(await rowOf(created)).toMatchObject({ all_day: true, start_min: null, end_min: null, end_day: '2026-12-29', memo: '', color: 'banana' })
    expect(await rowOf(id)).toMatchObject({ skip_days: ['2026-12-28'] })
  })
})

describe('AC-10101.7 schedule_change · 앞으로 모두', SLOW, () => {
  it("AC-10101.7: 첫 회차(날 = 시작 날)에 'future' + 새 값 없음이면 그 줄을 지우고 그 줄 id를 돌려준다", async () => {
    await become(A)
    const id = await add(WEEKLY)
    expect(await change(id, '2026-12-07', 'future', null)).toBe(id)
    expect(await rowOf(id)).toBeUndefined()
    expect(await countOf(HA)).toBe(0)
  })

  // [이름, 옛 끝, 새 값에서 바꿀 칸, 남는 뺀 날, 남는 끝]
  const firstCases: [string, string | null, Row, string[], string | null][] = [
    ['시작 날·반복 그대로', '2027-01-31', {}, ['2026-12-14'], '2027-01-31'],
    ['시작 날이 바뀜(끝 ≥ 새 시작)', '2027-01-31', { start_day: '2026-12-08', end_day: '2026-12-08' }, [], '2027-01-31'],
    ['반복이 매달로 바뀜', '2027-01-31', { repeat: 'month' }, [], '2027-01-31'],
    ['반복 안 함으로 바뀜', '2027-01-31', { repeat: 'none' }, [], null],
    ['새 시작 날이 옛 끝 뒤', '2026-12-20', { start_day: '2026-12-25', end_day: '2026-12-25' }, [], null],
    ['옛 끝 없음', null, {}, ['2026-12-14'], null],
  ]
  it.each(firstCases)(
    "AC-10101.7: 첫 회차에 'future' + 새 값이면 그 줄을 고치고 그 줄 id를 돌려준다 — %s",
    async (_name, until, changes, skips, keptUntil) => {
      const id = await put(HA, WEEKLY, { skip_days: ['2026-12-14'], repeat_until: until })
      await become(A)
      const event = { ...WEEKLY, title: '가짜 회의 전체 고침', color: 'grape', memo: '가짜 새 메모', ...changes }
      expect(await change(id, '2026-12-07', 'future', event)).toBe(id)
      expect(await rowOf(id)).toMatchObject({ ...event, hospital_id: HA, skip_days: skips, repeat_until: keptUntil })
      expect(await countOf(HA)).toBe(1)
    },
  )

  it("AC-10101.7: 첫 회차가 아닌 날에 'future' + 새 값 없음이면 끝 = 그 전날, 그날 이후 뺀 날은 지우고 그 줄 id를 돌려준다", async () => {
    const id = await put(HA, WEEKLY, { skip_days: ['2026-12-14', '2026-12-28'], repeat_until: '2027-03-01' })
    await become(A)
    expect(await change(id, '2026-12-21', 'future', null)).toBe(id)
    expect(await rowOf(id)).toMatchObject({ ...WEEKLY, skip_days: ['2026-12-14'], repeat_until: '2026-12-20' })
    expect(await countOf(HA)).toBe(1)
  })

  it("AC-10101.7: 첫 회차가 아닌 날에 'future' + 새 값이면 앞 줄을 그 전날까지 끊고 그날부터 새 반복 줄(새 값의 반복, 끝없음·뺀 날 없음)을 넣어 새 id를 돌려준다", async () => {
    const id = await put(HA, WEEKLY, { skip_days: ['2026-12-14', '2026-12-28'] })
    await become(A)
    const event = { ...WEEKLY, title: '가짜 회의 새 묶음', start_day: '2026-12-21', end_day: '2026-12-21', repeat: 'month', color: 'tomato' }
    const created = await change(id, '2026-12-21', 'future', event)
    expect(created).not.toBe(id)
    expect(await rowOf(id)).toMatchObject({ ...WEEKLY, skip_days: ['2026-12-14'], repeat_until: '2026-12-20' })
    expect(await rowOf(created)).toMatchObject({ ...event, hospital_id: HA, repeat_until: null, skip_days: [] })
    expect(await countOf(HA)).toBe(2)
  })

  it("AC-10101.7: 매달 1월 31일 묶음의 2월 28일에 'future'면 끝이 2월 27일이 된다(회차 규칙이 화면 펼치기와 같음)", async () => {
    const id = await put(HA, MONTHLY)
    await become(A)
    expect(await change(id, '2026-02-28', 'future', null)).toBe(id)
    expect(await rowOf(id)).toMatchObject({ repeat_until: '2026-02-27', skip_days: [] })
  })
})

describe('AC-10101.8 schedule_change 오류 — 표는 그대로', SLOW, () => {
  /** 그 결과가 나오고 표가 부르기 전과 같은지 */
  async function expectRefused(id: string, day: string | null, scope: string | null, event: unknown, code: string) {
    const was = await dumpOwn()
    await become(A)
    expect(await changeOutcome(id, day, scope, event), `${day} ${scope} ${JSON.stringify(event)}`).toBe(`error ${code}`)
    expect(await dumpOwn()).toEqual(was)
  }

  it('AC-10101.8: 반복 아닌 줄이면 22023', async () => {
    const id = await put(HA, ONCE)
    await expectRefused(id, '2026-12-07', 'one', null, '22023')
    await expectRefused(id, '2026-12-07', 'future', null, '22023')
    await expectRefused(id, '2026-12-07', 'one', ONCE, '22023')
  })

  it.each([
    ['시작 날 전', '2026-11-30'],
    ['끝 날 뒤', '2027-02-01'],
    ['요일이 다름', '2026-12-08'],
    ['이미 뺀 날', '2026-12-21'],
  ] as const)('AC-10101.8: 매주 묶음의 회차가 아닌 날(%s)이면 22023', async (_name, day) => {
    const id = await put(HA, WEEKLY, { skip_days: ['2026-12-21'], repeat_until: '2027-01-25' })
    await expectRefused(id, day, 'one', null, '22023')
    await expectRefused(id, day, 'future', null, '22023')
    await expectRefused(id, day, 'one', ONCE, '22023')
  })

  it('AC-10101.8: 매달 1월 31일 묶음은 2월 28일·3월 31일·4월 30일이 회차이고 2월 27일·3월 28일·3월 30일은 22023이다', async () => {
    const id = await put(HA, MONTHLY)
    for (const day of ['2026-02-27', '2026-03-28', '2026-03-30', '2026-01-30']) await expectRefused(id, day, 'one', null, '22023')
    await become(A)
    expect(await change(id, '2026-02-28', 'one', null)).toBe(id)
    expect(await change(id, '2026-03-31', 'one', null)).toBe(id)
    expect(await change(id, '2026-04-30', 'one', null)).toBe(id)
    expect(await rowOf(id)).toMatchObject({ skip_days: ['2026-02-28', '2026-03-31', '2026-04-30'] })
  })

  it.each([
    ["범위 'all'", 'all'],
    ['범위 빈 글', ''],
    ['범위 null', null],
  ] as const)('AC-10101.8: %s이면 22023', async (_name, scope) => {
    const id = await put(HA, WEEKLY)
    await expectRefused(id, '2026-12-14', scope, null, '22023')
  })

  it('AC-10101.8: 날이 null이면 22023', async () => {
    const id = await put(HA, WEEKLY)
    await expectRefused(id, null, 'one', null, '22023')
    await expectRefused(id, null, 'future', ONCE, '22023')
  })

  it.each([
    ['배열', []],
    ['글자', '가짜'],
    ['숫자', 1],
    ['참', true],
  ] as const)('AC-10101.8: 새 값이 객체가 아니면(%s) 22023', async (_name, event) => {
    const id = await put(HA, WEEKLY)
    await expectRefused(id, '2026-12-14', 'one', event, '22023')
    await expectRefused(id, '2026-12-14', 'future', event, '22023')
  })

  it('AC-10101.8: 없는 줄·다른 의원 줄이면 P0002', async () => {
    await put(HA, WEEKLY)
    const otherId = await put(HB, WEEKLY)
    await expectRefused('20000000-0000-4000-8000-0000000000aa', '2026-12-14', 'one', null, 'P0002')
    await expectRefused(otherId, '2026-12-14', 'one', null, 'P0002')
    await expectRefused(otherId, '2026-12-07', 'future', null, 'P0002')
  })

  it("AC-10101.8: 뺀 날이 이미 500개인데 'one'으로 새 날을 빼면(새 값 있든 없든) 54000", async () => {
    const skips = Array.from({ length: 500 }, (_, i) => new Date(Date.UTC(2026, 11, 14 + 7 * i)).toISOString().slice(0, 10))
    const id = await put(HA, WEEKLY, { skip_days: skips })
    const day = new Date(Date.UTC(2026, 11, 14 + 7 * 500)).toISOString().slice(0, 10)
    await expectRefused(id, day, 'one', null, '54000')
    await expectRefused(id, day, 'one', ONCE, '54000')
  })

  // 새 값이 표 제약·형에 어긋나면 그 오류(한 문장이라 앞에서 한 빼기·끊기도 되돌려진다)
  const badEvents: [string, Row, string][] = [
    ['제목 빈 글', { title: '' }, '23514'],
    ['색 blue', { color: 'blue' }, '23514'],
    ['하루 종일인데 시각 있음', { all_day: true }, '23514'],
    ['제목 없음', { title: undefined }, '23502'],
    ['색 없음', { color: undefined }, '23502'],
    ['날짜 형 틀림', { start_day: '가짜' }, '22007'],
    ['시각 형 틀림', { start_min: '가짜' }, '22P02'],
  ]
  it.each(badEvents)("AC-10101.8: 새 값이 어긋나면(%s) 'one'·'future'(첫 회차·아닌 회차) 모두 그 오류이고 표는 그대로다", async (_name, changes, code) => {
    const id = await put(HA, WEEKLY, { skip_days: ['2026-12-28'] })
    const event = { ...ONCE, start_day: '2026-12-14', end_day: '2026-12-14', ...changes }
    await expectRefused(id, '2026-12-14', 'one', event, code)
    await expectRefused(id, '2026-12-14', 'future', event, code)
    await expectRefused(id, '2026-12-07', 'future', event, code)
  })
})

describe('AC-10101.9 한 의원 5,000줄 한도', SLOW, () => {
  it('AC-10101.9: 5,000줄이면 그 의원의 넣기(표에 바로·schedule_change 새 줄)는 54000이고 다른 의원은 넣으며, 하나를 지우면 다시 넣는다', async () => {
    await become(A)
    expect(
      await outcome(() =>
        db.query(
          `insert into public.${TABLE} (title, start_day, end_day)
           select '가짜 일정 ' || i, date '2026-01-01' + (i % 365), date '2026-01-01' + (i % 365) from generate_series(1, 4999) i`,
        ),
      ),
    ).toBe('ok 4999')
    const weekly = await add(WEEKLY)
    expect(await countOf(HA)).toBe(5000)
    const was = await rowOf(weekly)

    await become(A)
    expect(await outcome(() => send(ONCE))).toBe('error 54000')
    expect(await changeOutcome(weekly, '2026-12-14', 'one', ONCE)).toBe('error 54000')
    expect(await changeOutcome(weekly, '2026-12-14', 'future', ONCE)).toBe('error 54000')
    expect(await countOf(HA)).toBe(5000)
    expect(await rowOf(weekly)).toEqual(was)

    // 새 줄이 없는 바꾸기는 된다
    await become(A)
    expect(await change(weekly, '2026-12-14', 'one', null)).toBe(weekly)

    await become(B)
    expect(await outcome(() => send(ONCE))).toBe('ok 1')

    await become(A)
    expect(await outcome(() => db.query(`delete from public.${TABLE} where title = '가짜 일정 1'`))).toBe('ok 1')
    expect(await outcome(() => send(ONCE))).toBe('ok 1')
    expect(await countOf(HA)).toBe(5000)
    expect(await countOf(HB)).toBe(1)
  })
})

describe('AC-10101.10 앞 것은 그대로 · 새 정책 둘뿐', SLOW, () => {
  it('AC-10101.10: 앞 표·칸·제약·정책·권한(표·칸)·색인·함수·트리거는 그대로이고 새 표 하나·함수 둘만 더해진다', () => {
    const drop = (shape: Shape) => ({
      columns: shape.columns.filter((c) => !isNew(c.table_name)),
      constraints: shape.constraints.filter((c) => !isNew(c.tbl)),
      access: shape.access.filter((t) => !isNew(t.relname)),
      columnPrivileges: shape.columnPrivileges.filter((c) => !isNew(c.table_name)),
      indexes: shape.indexes.filter((i) => !isNew(i.tablename)),
      policies: shape.policies.filter((p) => !isNew(p.tablename)),
      triggers: shape.triggers.filter((t) => !isNew(t.tbl)),
      functions: shape.functions.filter((f) => !NEW_FUNCTIONS.includes(bare(f.fn))),
    })
    expect(drop(first)).toEqual(before)
    expect(first.access.filter((t) => isNew(t.relname)).map((t) => t.relname)).toEqual([TABLE])
    expect(first.functions.filter((f) => NEW_FUNCTIONS.includes(bare(f.fn))).map((f) => bare(f.fn)).sort()).toEqual([...NEW_FUNCTIONS].sort())
  })

  it('AC-10101.10: my_hospital_id()·admin_view_hospital_id()·touch_updated_at()의 정의와 권한이 그대로이고, 이 파일은 그 셋을 만들지 않는다', () => {
    for (const fn of ['my_hospital_id()', 'admin_view_hospital_id()', 'touch_updated_at()']) {
      expect(fnOf(first, fn), fn).toBeDefined()
      expect(fnOf(first, fn), fn).toEqual(fnOf(before, fn))
    }
    // 만들기·바꾸기·지우기·권한 주고 거두기 글이 없다(트리거가 부르는 'execute function public.touch_updated_at()'만 있다)
    const SHARED = 'my_hospital_id|my_desk_hospital_id|my_clinic_hospital_id|admin_view_hospital_id|touch_updated_at'
    expect(SQL).not.toMatch(new RegExp(`(create\\s+(or\\s+replace\\s+)?|alter\\s+|drop\\s+|\\bon\\s+)function\\s+public\\.(${SHARED})\\s*\\(`, 'i'))
    expect(SQL).toMatch(/execute function public\.touch_updated_at\(\)/)
  })

  it("AC-10101.10: 새 표 정책은 permissive '내 병원 일정' 하나와 admin_view 글 그대로의 restrictive '보는 중에는 그 의원만 · 쓰기 없음' 하나뿐이다(관리자 보는 의원 읽기·데스크 없음)", () => {
    const mine = first.policies.filter((p) => p.schemaname === 'public' && p.tablename === TABLE)
    expect(mine.map((p) => p.policyname).sort()).toEqual([OWNER_POLICY, GUARD_POLICY].sort())
    const owner = mine.find((p) => p.policyname === OWNER_POLICY)
    expect(owner).toMatchObject({ cmd: 'ALL', permissive: 'PERMISSIVE', roles: ['authenticated'] })
    expect(squash(owner?.qual)).toMatch(MINE_QUAL)
    expect(squash(owner?.with_check)).toMatch(MINE_QUAL)
    const guard = mine.find((p) => p.policyname === GUARD_POLICY)
    expect(guard).toMatchObject({ cmd: 'ALL', permissive: 'RESTRICTIVE', roles: ['authenticated'] })
    expect(squash(guard?.qual)).toMatch(GUARD_QUAL)
    expect(squash(guard?.with_check)).toMatch(GUARD_CHECK)
    expect(SQL).not.toContain('관리자 보는 의원 읽기')
    expect(SQL).not.toMatch(/my_desk_hospital_id|my_clinic_hospital_id/)
  })
})
