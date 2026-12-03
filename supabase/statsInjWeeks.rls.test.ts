import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 주사치료 현황 저장본 DB: 표 stats_inj_weeks(병원·달마다 기본 주사 묶음으로 센 '주차별 주사치료 현황' 한 장)와 채움 차례 트리거,
// 데스크 함수 둘 desk_inj_week_marks·desk_upsert_inj_weeks (spec inj-save REQ-8201, design.md '1. DB', ADR-059).
// statsDoctorLines.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 운영자가 SQL Editor에 붙일 migration 파일을
// **지금 모든 migration**(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다. 실제 Supabase에는 붙지 않는다.
// 데스크·보는 중 역할은 deskUpload.rls.test.ts처럼 흉내 낸다. Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 내고,
// 요청 머리(PostgREST의 request.headers)는 set_config로 흉내 낸다.
// 병원·사람·메일·원장님 이름·묶음 이름·숫자는 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261203100000_stats_inj_weeks.sql'
// 지금 모든 migration(이 파일보다 앞 이름), 파일 이름 차례
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '표·정책·함수가 없다'로 실패한다(무엇이 빠졌는지 시험별로 보인다)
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
const B = '00000000-0000-4000-8000-0000000000b1' // 승인된 다른 병원 HB 원장(관리자 A가 보는 의원), 관리자 아님
const F = '00000000-0000-4000-8000-0000000000f1' // 승인된 병원 HF 원장, 관리자 아님
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 병원 HC 원장
const R = '00000000-0000-4000-8000-0000000000e1' // 거절된 병원 HR 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크(병원 줄 없음) — 비트 PC가 데스크로 켜진 쪽
const J = '00000000-0000-4000-8000-0000000000c9' // 승인 대기 병원 HC의 데스크 메일(대기라 데스크 아님)
const X = '00000000-0000-4000-8000-0000000000b9' // 관리자이면서 HB의 데스크(병원 줄 없음) — 데스크 보는 중 시험
const E = '00000000-0000-4000-8000-0000000000e9' // 병원 줄도 데스크 줄도 없음
const USERS = [A, B, F, C, R, K, J, X, E]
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
  [J]: 'desk-c@fake.test',
  [X]: 'desk-x@fake.test',
  [E]: 'e-user@fake.test',
}
const LABEL: Record<string, string> = { [HA]: 'A', [HB]: 'B', [HF]: 'F', [HC]: 'C', [HR]: 'R' }
const VIEW_KEY = '30000000-0000-4000-8000-000000000001' // A가 HB를 보는 보기 줄(운영자가 심음)
const VIEW_KEY_X = '30000000-0000-4000-8000-000000000002' // X가 HA를 보는 보기 줄(운영자가 심음)
const viewHeader = (key: string) => JSON.stringify({ 'x-ssk-view': key })
const VIEWING = viewHeader(VIEW_KEY)

type Row = Record<string, unknown>
// 시각을 세션 시간대와 상관없이 UTC ISO 글자로(AT와 같은 모양)
const UTC_TEXT = `to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`
const SLOW = { timeout: 120_000 }
const DENIED = { code: '42501' }
const BAD = { code: '22023' }
const CHECK = { code: '23514' }

// ── 이 파일이 더하는 것(design.md '1. DB') ─────────────────────────────────
const TABLE = 'stats_inj_weeks'
const OWN_POLICIES = ['내 병원 주사 저장본 읽기', '내 병원 주사 저장본 넣기', '내 병원 주사 저장본 고치기']
const VIEW_POLICY = '관리자 보는 의원 읽기'
const GUARD_POLICY = '보는 중에는 그 의원만 · 쓰기 없음'
const COLUMNS = ['hospital_id', 'month', 'grp', 'loaded_to', 'page', 'updated_at']
const WRITE_COLUMNS = ['month', 'grp', 'loaded_to', 'page']
const TRIGGER_FN = 'stats_inj_weeks_keep_fuller'
const DESK_MARKS = 'desk_inj_week_marks'
const DESK_UPSERT = 'desk_upsert_inj_weeks'
const NEW_FUNCTION_NAMES = [TRIGGER_FN, DESK_MARKS, DESK_UPSERT]
// [이름(인자), 언어, 정의자인가, 변동성(s 안정·v 바뀜), 답 모양]. 모두 search_path 빔
const DESK_FUNCTIONS: [string, string, boolean, string, string][] = [
  [`${DESK_MARKS}(date,date)`, 'plpgsql', true, 's', 'TABLE(month text, grp text, loaded_to date)'],
  [`${DESK_UPSERT}(jsonb)`, 'plpgsql', true, 'v', 'void'],
]
const MY_HOSPITAL = expect.stringMatching(/^(public\.)?my_hospital_id\(\)$/)
// 여러 브랜치가 같이 쓰는 함수(cross-branch C1). 20261202100000_stats_doctor_lines.sql과 글자가 같아야 한다
const C1 = [
  "create or replace function public.my_hospital_id() returns uuid language sql stable security definer set search_path = ''",
  "  as $$ select h.id from public.hospitals h where h.owner_id = (select auth.uid()) and h.status = 'approved' $$;",
  'revoke execute on function public.my_hospital_id() from public, anon;',
  'grant execute on function public.my_hospital_id() to authenticated;',
].join('\n')

// 정책 글자(빈칸을 하나로 줄여 견줌, adminView.rls.test.ts와 같다)
const MINE_QUAL = /^\(hospital_id = \( SELECT (public\.)?my_hospital_id\(\) AS my_hospital_id\)\)$/
const VIEW_QUAL = /^\(hospital_id = \( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\)\)$/
const GUARD_QUAL =
  /^\(\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\) OR \(hospital_id = \( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\)\)\)$/
const GUARD_CHECK = /^\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\)$/

// ── 심는 값(모두 지어낸 것) ─────────────────────────────────────────────
const G1 = 't0123456789abcdef' // 기본 주사 묶음 열쇠(groupKey 해시 모양)
const G2 = 'tfedcba9876543210' // 바뀐 묶음 열쇠
const AT = '2026-11-20T01:00:00.000Z' // 옛 저장 시각(운영자가 심음)
const SAVED_AT = AT // 시각은 UTC ISO 글자로 읽는다(UTC_TEXT)

const lastOf = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}
const monthBefore = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7)
}
const plusDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const cell = (n: number) => ({ days: n, fresh: n, freshInj: 1, again: n * 2, againInj: n, amount: n * 15_000 })
/** 장(InjWeekMonth) 하나: 원장님 한 줄 · 주차 하나(자리만) */
const injMonth = (month: string, to: string) => ({
  month,
  from: `${month}-01`,
  to,
  last: lastOf(month),
  weeks: [{ from: `${month}-01`, to: plusDays(`${month}-01`, 6), loaded: true }],
  doctors: [{ name: '가짜원장', weeks: [cell(3)], total: cell(3) }],
  total: cell(3),
})
type Fill = { previous?: boolean; fees?: boolean; grp?: string }
/** 저장본 몸(InjWeekSaveBody): 판 번호 1 · 묶음 이름 · 그 달 장 · 앞 달 장(있으면) · 신환 행방 · 진료비 줄(있으면) */
const pageOf = (month: string, to: string, fill: Fill = {}) => ({
  v: 1,
  group: '주사',
  month: injMonth(month, to),
  previous: fill.previous === false ? null : injMonth(monthBefore(month), lastOf(monthBefore(month))),
  fates: [{ name: '가짜원장', cohort: 4, same: 2, other: 1, none: 1, waiting: 0 }],
  fees: fill.fees === false ? null : [{ name: '가짜원장', inj: { n: 2, amount: 30_000 }, plain: { n: 1, amount: 10_000 } }],
})
/** 보내는 줄(InjWeekSaveRow): 기본은 가장 채운 줄(앞 달·진료비 줄 있음) */
const rowOf = (month: string, to: string, fill: Fill = {}): Row => ({ month, grp: fill.grp ?? G1, loaded_to: to, page: pageOf(month, to, fill) })

let db: PGlite // 지금 사슬 → 이 파일 → 이 파일
type Shape = Awaited<ReturnType<typeof shapeOf>>
type Old = Awaited<ReturnType<typeof dumpOld>>
let before: Shape
let first: Shape
let second: Shape
let preRows: Old
let firstRows: Old
let secondRows: Old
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
  return db.query<Row>(`insert into public.${TABLE} (${columns}) select ${columns} from json_populate_record(null::public.${TABLE}, $1::json)`, [
    JSON.stringify(row),
  ])
}

/** 지금 역할로 supabase-js upsert(rows, { onConflict: 'hospital_id,month' }) — PostgREST는 보낸 칸만 넣고 보낸 칸만 DO UPDATE SET에 둔다 */
function upsert(list: Row | Row[]) {
  const many = Array.isArray(list) ? list : [list]
  const keys = Object.keys(many[0])
  const columns = keys.join(', ')
  const set = keys.map((c) => `${c} = excluded.${c}`).join(', ')
  return db.query<Row>(
    `insert into public.${TABLE} (${columns}) select ${columns} from json_populate_recordset(null::public.${TABLE}, $1::json)
     on conflict (hospital_id, month) do update set ${set}`,
    [JSON.stringify(many)],
  )
}

/** 운영자가 줄 하나(RLS·칸 권한을 건너뛴다) */
async function put(row: Row) {
  await operator()
  await send(row)
}

/** 사용자·병원·관리자·데스크·보기 줄(운영자). 병원 줄을 따라 표 줄이 함께 비워진다 */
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
  await db.query('insert into public.admins (user_id) values ($1), ($2)', [A, X])
  for (const [h, user] of [
    [HA, K],
    [HC, J],
    [HB, X],
  ]) {
    await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, $2)`, [h, EMAIL[user]])
  }
  await db.query(`insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3), ($4, $5, $6)`, [VIEW_KEY, A, HB, VIEW_KEY_X, X, HA])
}

/** 운영자가 병원마다 저장본 한 달씩(HA·HB·HC·HR — HF는 없음) */
async function seedPages() {
  for (const h of [HA, HB, HC, HR]) await put({ hospital_id: h, ...rowOf('2026-10', '2026-10-31') })
}

/** 지금 역할로 그 표의 줄이 어느 병원 것인지(병원 글자, 줄마다) */
async function labels() {
  return (await rows(`select hospital_id from public.${TABLE}`)).map((r) => LABEL[String(r.hospital_id)] ?? '?').sort()
}

/** 운영자 눈으로 본 stats_inj_weeks 줄 전부(병원·달 차례, 날짜·시각은 글자) */
async function dumpOwn() {
  await operator()
  return rows(
    `select hospital_id, month, grp, loaded_to::text as loaded_to, page, ${UTC_TEXT} as updated_at from public.${TABLE} order by hospital_id, month`,
  )
}

/** 운영자 눈으로 본 한 병원 줄(달 차례). fresh = updated_at이 1분 안(트리거·기본값이 지금으로 정함) */
async function savedOf(hospital: string) {
  await operator()
  return rows(
    `select month, grp, loaded_to::text as loaded_to, page, ${UTC_TEXT} as updated_at, updated_at > now() - interval '1 minute' as fresh
       from public.${TABLE} where hospital_id = $1 order by month`,
    [hospital],
  )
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

// 이 파일이 손댈 수 있는 것 전부: public 표의 칸·제약·권한(표·칸·순서표)·트리거·색인, 모든 정책, public 함수
async function shapeOf(target: PGlite) {
  await target.exec('reset role; reset request.jwt.claims; reset request.headers')
  const q = async (sql: string) => (await target.query<Row>(sql)).rows
  return {
    columns: await q(
      `select table_name, column_name, data_type, udt_name, is_nullable, column_default, is_identity, identity_generation
       from information_schema.columns where table_schema = 'public' order by 1, ordinal_position`,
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
              pg_get_function_identity_arguments(p.oid) as args,
              (select array_agg(item::text order by item::text) from unnest(p.proacl) item) as acl
       from pg_proc p join pg_language l on l.oid = p.prolang where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' order by 1`,
    ),
  }
}

const bare = (name: unknown) => String(name).replace(/^public\./, '')
const fnName = (fn: unknown) => bare(fn).replace(/\(.*$/, '')
const squash = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ')
const aclHas = (acl: unknown, role: string) => ((acl as string[] | null) ?? []).some((item) => item.startsWith(`${role}=`) && /=[^/]*X/.test(item))
const fnOf = (shape: Shape, fn: string) => shape.functions.find((f) => bare(f.fn) === fn)

/** 이 파일이 더한 것(표 stats_inj_weeks와 그 칸·제약·권한·색인·정책·트리거, 새 함수 셋)을 뺀 모양. my_hospital_id()(C1 다시 만들기)는 그대로 견준다 */
function withoutThis(shape: Shape): Shape {
  return {
    columns: shape.columns.filter((c) => c.table_name !== TABLE),
    constraints: shape.constraints.filter((c) => bare(c.tbl) !== TABLE),
    access: shape.access.filter((a) => a.relname !== TABLE),
    indexes: shape.indexes.filter((i) => i.tablename !== TABLE),
    policies: shape.policies.filter((p) => p.tablename !== TABLE),
    triggers: shape.triggers.filter((t) => bare(t.tbl) !== TABLE),
    functions: shape.functions.filter((f) => !NEW_FUNCTION_NAMES.includes(fnName(f.fn))),
  }
}

// 데스크 함수 부르기
const json = (value: unknown) => (value === null || value === undefined ? null : JSON.stringify(value))
const deskMarks = (from: string | null, to: string | null) =>
  rows(`select month, grp, loaded_to::text as loaded_to from public.${DESK_MARKS}($1::date, $2::date)`, [from, to])
const deskUpsert = (list: unknown) => rows(`select public.${DESK_UPSERT}($1::jsonb)`, [json(list)])

beforeAll(async () => {
  db = await PGlite.create()
  await migrate(db)
  await resetData()
  before = await shapeOf(db)
  preRows = await dumpOld()
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  firstRows = await dumpOld()
  // 두 번째 실행이 지우거나 바꾸지 않는지 볼 줄. 파일이 아직 없으면 표가 없다 — 빈 목록으로 두어 그 시험만 실패하게
  await put({ hospital_id: HA, ...rowOf('2026-10', '2026-10-31'), updated_at: AT }).catch(() => undefined)
  await put({ hospital_id: HB, ...rowOf('2026-11', '2026-11-20', { previous: false, fees: false }) }).catch(() => undefined)
  firstOwn = await dumpOwn().catch(() => [])
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  secondRows = await dumpOld()
  secondOwn = await dumpOwn().catch(() => [])
}, 300_000)

afterAll(async () => {
  await db.close()
})

// 시험마다 빈 표에서 시작한다. 운영자(superuser)는 RLS를 건너뛴다
beforeEach(async () => {
  await resetData()
}, 60_000)

describe('AC-8201.6 파일 · 사슬 · 두 번 붙여도 되는 문장', SLOW, () => {
  it('AC-8201.6: 시험 사슬은 이 파일보다 앞인 migration 모두이고, 이 파일이 있으며 줄 끝이 LF이고 머리 주석에 무엇·실행·먼저·두 번·관문·명세 번호가 있다', () => {
    for (const name of [
      '20261028000000_auth.sql',
      '20261118100000_desk_accounts.sql',
      '20261124000000_admin_view.sql',
      '20261124020000_desk_upload.sql',
      '20261202100000_stats_doctor_lines.sql',
    ]) {
      expect(CHAIN_NAMES).toContain(name)
    }
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      TABLE,
      DESK_MARKS,
      DESK_UPSERT,
      'inj-save',
      'REQ-8201',
      'ADR-059',
      '운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '20261028000000_auth.sql',
      '20261118100000_desk_accounts.sql',
      '20261124000000_admin_view.sql',
      '두 번 붙여 넣어도 그대로다',
      '이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      '환자 자료는 들어가지 않는다',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-8201.6: 두 번 돌려도 되는 문장만 쓴다(표는 if not exists, 정책·트리거는 지우고 다시, 함수는 바꿔 쓰기, my_hospital_id()는 C1 글자 그대로)', () => {
    const count = (pattern: RegExp) => (TOP.match(pattern) ?? []).length
    expect(count(/create\s+table\s+if\s+not\s+exists\s+public\.stats_inj_weeks\b/gi)).toBe(1)
    expect(TOP).not.toMatch(/create\s+table\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+(unique\s+)?index\b/i)
    expect(TOP).not.toMatch(/\bdo\s+''/i)
    expect(TOP).not.toMatch(/add\s+(column|constraint)\b/i)
    expect(TOP).not.toMatch(/^\s*(drop\s+(?!(policy|trigger)\s+if\s+exists)|truncate|delete|update|insert)\b/im)
    expect(TOP).not.toMatch(/alter\s+default\s+privileges/i)
    expect(TOP).not.toMatch(/\bsequence\b/i)
    // 트리거는 하나, 만들기 전에 늘 같은 이름을 지운다
    const triggers = [...TOP.matchAll(/create\s+trigger\s+(\S+)\s+before\s+update\s+on\s+(\S+)/gi)]
    expect(triggers.map(([, name, table]) => [name, table])).toEqual([[TRIGGER_FN, 'public.stats_inj_weeks']])
    expect(count(/create\s+(or\s+replace\s+)?(constraint\s+)?trigger\b/gi)).toBe(1)
    const dropTrigger = TOP.search(/drop\s+trigger\s+if\s+exists\s+stats_inj_weeks_keep_fuller\s+on\s+public\.stats_inj_weeks\s*;/i)
    expect(dropTrigger).toBeGreaterThan(-1)
    expect(TOP.search(/create\s+trigger\b/i)).toBeGreaterThan(dropTrigger)
    // 함수는 C1 my_hospital_id()와 새 함수 셋만, 모두 바꿔 쓰기(create or replace)
    expect(MIGRATION).toContain(C1)
    const made = [...TOP.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(\S+?)\(/gi)].map(([, fn]) => fn)
    expect(made.sort()).toEqual(['public.my_hospital_id', ...NEW_FUNCTION_NAMES.map((name) => `public.${name}`)].sort())
    expect(count(/create\s+or\s+replace\s+function\b/gi)).toBe(4)
    expect(SQL).not.toMatch(/(alter|drop)\s+function\b/i)
    for (const [, target] of TOP.matchAll(/\bon\s+function\s+(\S+?)\(/gi)) {
      expect(['public.my_hospital_id', ...NEW_FUNCTION_NAMES.map((name) => `public.${name}`)]).toContain(target)
    }
    // 정책을 만들기 전에 늘 같은 이름을 지운다
    const policies = [...TOP.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+(\S+)/gi)]
    expect(policies).toHaveLength(5)
    for (const [, name, table] of policies) expect(TOP, `${table} ${name}`).toContain(`drop policy if exists "${name}" on ${table}`)
    // 고치는 표·권한·정책은 새 표뿐
    for (const [, target] of TOP.matchAll(/^\s*alter\s+table\s+(\S+)/gim)) expect(target).toBe('public.stats_inj_weeks')
    for (const [, target] of TOP.matchAll(/^\s*(?:revoke|grant)\s+[^;]*?\s+on\s+table\s+(\S+)/gim)) expect(target).toBe('public.stats_inj_weeks')
    for (const [, , table] of policies) expect(table).toBe('public.stats_inj_weeks')
  })

  it('AC-8201.2: RLS를 켜고, 기본 권한을 public·anon·authenticated 모두에서 먼저 거둔 뒤 필요한 것만 준다', () => {
    expect(TOP).toMatch(/alter\s+table\s+public\.stats_inj_weeks\s+enable\s+row\s+level\s+security\s*;/i)
    const revoke = TOP.search(/revoke\s+all\s+on\s+table\s+public\.stats_inj_weeks\s+from\s+public\s*,\s*anon\s*,\s*authenticated\s*;/i)
    const grant = TOP.search(/\bgrant\s+[^;]*\bon\s+table\s+public\.stats_inj_weeks\b/i)
    expect(revoke).toBeGreaterThan(-1)
    expect(grant).toBeGreaterThan(revoke)
    // 함수 셋도 먼저 다 거둔다(트리거 함수는 다시 주지 않음, 데스크 함수 둘은 authenticated에만)
    for (const name of NEW_FUNCTION_NAMES) {
      expect(TOP, name).toMatch(new RegExp(`revoke\\s+all\\s+on\\s+function\\s+public\\.${name}\\([^)]*\\)\\s+from\\s+public\\s*,\\s*anon\\s*,\\s*authenticated\\s*;`, 'i'))
    }
    expect(TOP).not.toMatch(new RegExp(`grant\\s+[^;]*\\bon\\s+function\\s+public\\.${TRIGGER_FN}\\b`, 'i'))
  })
})

describe('AC-8201.1 표 모양 · 기본값', SLOW, () => {
  it('AC-8201.1: 칸은 hospital_id(기본 내 병원)·month·grp·loaded_to(날짜)·page(jsonb)·updated_at(기본 지금)뿐이다(환자 칸 없음)', () => {
    expect(
      first.columns
        .filter((c) => c.table_name === TABLE)
        .map((c) => [c.column_name, c.data_type, c.udt_name, c.is_nullable, c.column_default, c.is_identity, c.identity_generation]),
    ).toEqual([
      ['hospital_id', 'uuid', 'uuid', 'NO', MY_HOSPITAL, 'NO', null],
      ['month', 'text', 'text', 'NO', null, 'NO', null],
      ['grp', 'text', 'text', 'NO', null, 'NO', null],
      ['loaded_to', 'date', 'date', 'NO', null, 'NO', null],
      ['page', 'jsonb', 'jsonb', 'NO', null, 'NO', null],
      ['updated_at', 'timestamp with time zone', 'timestamptz', 'NO', 'now()', 'NO', null],
    ])
  })

  it('AC-8201.1: 제약은 기본 키(hospital_id, month)·병원 바깥 키(지우면 같이)·달·묶음 열쇠·끝 날·몸 검사 넷이고, 색인은 기본 키뿐이다', () => {
    // PG18은 not null도 pg_constraint에 따로 적는다 → 기본 키·바깥 키·검사만 본다
    const mine = first.constraints.filter((c) => bare(c.tbl) === TABLE && !/^NOT NULL /.test(String(c.def)))
    const byName = Object.fromEntries(mine.map((c) => [String(c.conname), squash(c.def)]))
    expect(Object.keys(byName).sort()).toEqual(
      [
        'stats_inj_weeks_pkey',
        'stats_inj_weeks_hospital_id_fkey',
        'stats_inj_weeks_month_check',
        'stats_inj_weeks_grp_check',
        'stats_inj_weeks_loaded_to_check',
        'stats_inj_weeks_page_check',
      ].sort(),
    )
    expect(byName.stats_inj_weeks_pkey).toBe('PRIMARY KEY (hospital_id, month)')
    expect(byName.stats_inj_weeks_hospital_id_fkey).toMatch(/^FOREIGN KEY \(hospital_id\) REFERENCES (public\.)?hospitals\(id\) ON DELETE CASCADE$/)
    expect(byName.stats_inj_weeks_month_check).toContain("'^[0-9]{4}-(0[1-9]|1[0-2])$'")
    expect(byName.stats_inj_weeks_grp_check).toContain("'^t[0-9a-f]{16}$'")
    expect(byName.stats_inj_weeks_loaded_to_check).toMatch(/to_char.*loaded_to.*'YYYY-MM'.*= month/)
    expect(byName.stats_inj_weeks_page_check).toMatch(/jsonb_typeof\(page\).*'object'/)
    expect(byName.stats_inj_weeks_page_check).toMatch(/octet_length\(\(page\)::text\) <= 65536/)
    expect(byName.stats_inj_weeks_page_check).toMatch(/IS TRUE/)
    expect(first.indexes.filter((i) => i.tablename === TABLE).map((i) => i.indexname)).toEqual(['stats_inj_weeks_pkey'])
  })

  it('AC-8201.1: 승인된 원장이 네 칸(month·grp·loaded_to·page)만 보내 넣으면 hospital_id = 내 병원 · updated_at = 지금이다', async () => {
    await become(A)
    expect(await outcome(() => send(rowOf('2026-11', '2026-11-20')))).toBe('ok 1')
    await become(A)
    const [row] = await rows(
      `select hospital_id, month, grp, loaded_to::text as loaded_to, page, updated_at > now() - interval '1 minute' as fresh from public.${TABLE}`,
    )
    expect(row).toEqual({ hospital_id: HA, ...rowOf('2026-11', '2026-11-20'), fresh: true })
  })

  it('AC-8201.1: 병원 줄을 지우면 그 병원 저장본도 지워진다(다른 병원 줄은 그대로)', async () => {
    await put({ hospital_id: HF, ...rowOf('2026-10', '2026-10-31') })
    await put({ hospital_id: HB, ...rowOf('2026-10', '2026-10-31') })
    await operator()
    await db.query(`delete from public.hospitals where id = $1`, [HF])
    expect((await dumpOwn()).map((r) => r.hospital_id)).toEqual([HB])
  })

  it('AC-8201.1: 같은 병원·같은 달은 한 줄뿐이다(기본 키 — 그냥 넣기는 23505)', async () => {
    await become(A)
    expect(await outcome(() => send(rowOf('2026-11', '2026-11-20')))).toBe('ok 1')
    expect(await outcome(() => send(rowOf('2026-11', '2026-11-30')))).toBe('error 23505')
    expect(await outcome(() => send(rowOf('2026-10', '2026-10-31')))).toBe('ok 1')
  })
})

describe('AC-8201.1 칸 제약(달 · 묶음 열쇠 · 그 달 안 끝 날 · 몸: 객체·v 1·달·끝 날·65,536바이트)', SLOW, () => {
  it.each([
    ['1월 · 1일까지', rowOf('2026-01', '2026-01-01')],
    ['12월 · 말일까지', rowOf('2026-12', '2026-12-31')],
    ['2월 말일(윤년 아님)', rowOf('2027-02', '2027-02-28')],
    ['앞 달 장·진료비 줄 없음', rowOf('2026-11', '2026-11-20', { previous: false, fees: false })],
    ['다른 묶음 열쇠', rowOf('2026-11', '2026-11-20', { grp: G2 })],
    ['몸에 다른 열쇠가 더 있음(모양 검사는 앱 한 곳)', { ...rowOf('2026-11', '2026-11-20'), page: { ...pageOf('2026-11', '2026-11-20'), extra: [1, 2] } }],
  ])('AC-8201.1: %s이면 들어간다', async (_what, row) => {
    await become(A)
    expect(await outcome(() => send(row))).toBe('ok 1')
    await become(A)
    expect(await rows(`select month, grp, loaded_to::text as loaded_to, page from public.${TABLE}`)).toEqual([row])
  })

  const base = rowOf('2026-11', '2026-11-20')
  const page = pageOf('2026-11', '2026-11-20')
  it.each([
    ['달이 13월', { ...rowOf('2026-11', '2026-11-20'), month: '2026-13' }],
    ['달이 00월', { ...base, month: '2026-00' }],
    ['달이 한 자리', { ...base, month: '2026-1' }],
    ['해가 두 자리', { ...base, month: '26-11' }],
    ['달 앞에 빈칸', { ...base, month: ' 2026-11' }],
    ['달 뒤에 날', { ...base, month: '2026-11-01' }],
    ['묶음 열쇠가 대문자 T', { ...base, grp: G1.replace('t', 'T') }],
    ['묶음 열쇠에 대문자 16진', { ...base, grp: 't0123456789ABCDEF' }],
    ['묶음 열쇠가 15자', { ...base, grp: G1.slice(0, -1) }],
    ['묶음 열쇠가 17자', { ...base, grp: `${G1}0` }],
    ['묶음 열쇠가 빈 글자', { ...base, grp: '' }],
    ['묶음 열쇠에 16진 밖 글자', { ...base, grp: 't0123456789abcdeg' }],
    ['끝 날이 앞 달', { ...base, loaded_to: '2026-10-31', page: { ...page, month: { ...page.month, to: '2026-10-31' } } }],
    ['끝 날이 다음 달', { ...base, loaded_to: '2026-12-01', page: { ...page, month: { ...page.month, to: '2026-12-01' } } }],
    ['몸이 배열', { ...base, page: [page] }],
    ['몸이 글자', { ...base, page: 'page' }],
    ['몸이 숫자', { ...base, page: 1 }],
    ['몸이 json null', { ...base, page: null, raw: true }],
    ['v 없음', { ...base, page: { ...page, v: undefined } }],
    ['v가 2', { ...base, page: { ...page, v: 2 } }],
    ['v가 글자 "1"', { ...base, page: { ...page, v: '1' } }],
    ['몸 달이 줄 달과 다름', { ...base, page: { ...page, month: { ...page.month, month: '2026-10' } } }],
    ['몸 달 없음', { ...base, page: { ...page, month: { ...page.month, month: undefined } } }],
    ['몸 장 없음', { ...base, page: { ...page, month: undefined } }],
    ['몸 끝 날이 줄 끝 날과 다름', { ...base, page: { ...page, month: { ...page.month, to: '2026-11-21' } } }],
    ['몸 끝 날 없음', { ...base, page: { ...page, month: { ...page.month, to: undefined } } }],
    ['몸 끝 날이 다른 모양(슬래시)', { ...base, page: { ...page, month: { ...page.month, to: '2026/11/20' } } }],
  ])('AC-8201.1: %s이면 23514로 막힌다', async (_what, raw) => {
    const { raw: jsonNull, ...row } = raw as Row & { raw?: boolean }
    await become(A)
    if (jsonNull === true) {
      // json null 몸: SQL NULL이 아닌 jsonb 'null'(검사가 is true로 감싸 막는다)
      expect(
        await outcome(() =>
          db.query(`insert into public.${TABLE} (month, grp, loaded_to, page) values ($1, $2, $3::date, 'null'::jsonb)`, [row.month, row.grp, row.loaded_to]),
        ),
      ).toBe('error 23514')
    } else {
      expect(await outcome(() => send(row))).toBe('error 23514')
    }
    expect(await dumpOwn()).toEqual([])
  })

  it('AC-8201.1: 몸 글자(page::text)가 65,536바이트까지는 들어가고 65,537바이트면 23514로 막힌다', async () => {
    const padded = (pad: string) => ({ ...base, page: { ...page, pad } })
    await operator()
    const [{ n }] = await rows(`select octet_length($1::jsonb::text) as n`, [JSON.stringify(padded('').page)])
    const room = 65_536 - Number(n)
    expect(room).toBeGreaterThan(1000)
    await become(A)
    expect(await outcome(() => send(padded('x'.repeat(room + 1))))).toBe('error 23514')
    expect(await dumpOwn()).toEqual([])
    await become(A)
    expect(await outcome(() => send(padded('x'.repeat(room))))).toBe('ok 1')
    await operator()
    expect(await rows(`select octet_length(page::text) as n from public.${TABLE}`)).toEqual([{ n: 65_536 }])
  })

  it.each(['month', 'grp', 'loaded_to', 'page'])('AC-8201.1: %s 칸을 비우면(SQL NULL) not null로 막힌다(23502)', async (column) => {
    await become(A)
    expect(await outcome(() => send({ ...base, [column]: null }))).toBe('error 23502')
    expect(await dumpOwn()).toEqual([])
  })
})

describe('AC-8201.2 권한(RLS · 표 · 칸)', SLOW, () => {
  it('AC-8201.2: RLS가 켜져 있고 anon·PUBLIC 표 권한이 없으며 authenticated 표 권한은 읽기뿐이다(지우기·비우기 없음)', async () => {
    const access = first.access.find((t) => t.relname === TABLE)
    expect(access?.relrowsecurity).toBe(true)
    const acl = (access?.acl as string[] | null) ?? []
    expect(acl.filter((item) => item.startsWith('anon=') || item.startsWith('='))).toEqual([])
    await operator()
    const granted = await rows(
      `select grantee, privilege_type from information_schema.role_table_grants
       where table_schema = 'public' and table_name = $1 and grantee in ('PUBLIC', 'anon', 'authenticated')
       order by grantee, privilege_type`,
      [TABLE],
    )
    expect(granted).toEqual([{ grantee: 'authenticated', privilege_type: 'SELECT' }])
  })

  it('AC-8201.2: 칸 권한 — authenticated는 모든 칸 읽기와 month·grp·loaded_to·page 넣기·고치기만, hospital_id·updated_at 쓰기는 없고 anon은 아무것도 없다', async () => {
    await operator()
    for (const column of COLUMNS) {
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
        can_insert: WRITE_COLUMNS.includes(column),
        can_update: WRITE_COLUMNS.includes(column),
      })
    }
    for (const privilege of ['DELETE', 'TRUNCATE']) {
      expect(await rows(`select has_table_privilege('authenticated', $1, $2) as ok`, [`public.${TABLE}`, privilege]), privilege).toEqual([{ ok: false }])
    }
  })

  it("AC-8201.2: 정책은 내 병원 읽기·넣기·고치기 셋, '관리자 보는 의원 읽기', restrictive '보는 중에는 그 의원만 · 쓰기 없음'뿐이다(지우기 정책 없음)", () => {
    const mine = first.policies.filter((p) => p.schemaname === 'public' && p.tablename === TABLE)
    expect(mine.map((p) => p.policyname).sort()).toEqual([...OWN_POLICIES, VIEW_POLICY, GUARD_POLICY].sort())
    expect(mine.some((p) => p.cmd === 'DELETE')).toBe(false)
    const byName = (name: string) => mine.find((p) => p.policyname === name)
    expect(byName(OWN_POLICIES[0])).toMatchObject({ cmd: 'SELECT', permissive: 'PERMISSIVE', roles: ['authenticated'], with_check: null })
    expect(squash(byName(OWN_POLICIES[0])?.qual)).toMatch(MINE_QUAL)
    expect(byName(OWN_POLICIES[1])).toMatchObject({ cmd: 'INSERT', permissive: 'PERMISSIVE', roles: ['authenticated'], qual: null })
    expect(squash(byName(OWN_POLICIES[1])?.with_check)).toMatch(MINE_QUAL)
    expect(byName(OWN_POLICIES[2])).toMatchObject({ cmd: 'UPDATE', permissive: 'PERMISSIVE', roles: ['authenticated'] })
    expect(squash(byName(OWN_POLICIES[2])?.qual)).toMatch(MINE_QUAL)
    expect(squash(byName(OWN_POLICIES[2])?.with_check)).toMatch(MINE_QUAL)
    expect(byName(VIEW_POLICY)).toMatchObject({ cmd: 'SELECT', permissive: 'PERMISSIVE', roles: ['authenticated'], with_check: null })
    expect(squash(byName(VIEW_POLICY)?.qual)).toMatch(VIEW_QUAL)
    expect(byName(GUARD_POLICY)).toMatchObject({ cmd: 'ALL', permissive: 'RESTRICTIVE', roles: ['authenticated'] })
    expect(squash(byName(GUARD_POLICY)?.qual)).toMatch(GUARD_QUAL)
    expect(squash(byName(GUARD_POLICY)?.with_check)).toMatch(GUARD_CHECK)
  })
})

describe('AC-8201.2 원장 내 병원 줄 넣기·읽기·고치기 · 지우기 없음', SLOW, () => {
  it.each([
    ['hospital_id', { ...rowOf('2026-11', '2026-11-20'), hospital_id: HA }],
    ['updated_at', { ...rowOf('2026-11', '2026-11-20'), updated_at: AT }],
  ])('AC-8201.2: %s 칸을 보내 넣으면 칸 권한 없음(42501)이다', async (_column, row) => {
    await become(A)
    expect(await outcome(() => send(row))).toBe('error 42501')
    expect(await dumpOwn()).toEqual([])
  })

  it.each(['hospital_id', 'updated_at'])('AC-8201.2: %s 칸 고치기는 원장에게도 권한 없음(42501)이다', async (column) => {
    await seedPages()
    const beforeRows = await dumpOwn()
    await become(A)
    expect(await outcome(() => db.query(`update public.${TABLE} set ${column} = ${column}`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(beforeRows)
  })

  it('AC-8201.2: 원장은 PostgREST upsert(hospital_id,month)로 자기 병원 여러 달을 한 번에 넣고, 다시 보내면 고친다(다른 병원 같은 달은 그대로)', async () => {
    await seedPages()
    await become(A)
    expect(await outcome(() => upsert([rowOf('2026-09', '2026-09-30'), rowOf('2026-11', '2026-11-20', { previous: false })]))).toBe('ok 2')
    await become(A)
    expect(await outcome(() => upsert(rowOf('2026-11', '2026-11-25')))).toBe('ok 1')
    const saved = await savedOf(HA)
    expect(saved.map((r) => [r.month, r.loaded_to])).toEqual([
      ['2026-09', '2026-09-30'],
      ['2026-10', '2026-10-31'],
      ['2026-11', '2026-11-25'],
    ])
    expect(saved[2].page).toEqual(pageOf('2026-11', '2026-11-25'))
    expect((await dumpOwn()).filter((r) => r.hospital_id !== HA).map((r) => [LABEL[String(r.hospital_id)], r.month])).toEqual(
      expect.arrayContaining([
        ['B', '2026-10'],
        ['C', '2026-10'],
        ['R', '2026-10'],
      ]),
    )
  })

  it('AC-8201.2: 원장은 자기 병원 줄만 보고, 데스크·승인 대기·거절·병원 없음은 자기 병원 줄이 있어도 한 줄도 못 본다', async () => {
    await seedPages()
    const seen: Record<string, string[]> = {}
    for (const [name, user] of [
      ['A', A],
      ['B', B],
      ['F', F],
      ['K', K],
      ['J', J],
      ['X', X],
      ['C', C],
      ['R', R],
      ['E', E],
    ] as const) {
      await become(user)
      seen[name] = await labels()
    }
    expect(seen).toEqual({ A: ['A'], B: ['B'], F: [], K: [], J: [], X: [], C: [], R: [], E: [] })
  })

  it('AC-8201.2: 다른 병원 원장은 남의 병원 줄을 고치지 못한다(0줄)', async () => {
    await seedPages()
    const beforeRows = await dumpOwn()
    await become(F)
    expect(await outcome(() => db.query(`update public.${TABLE} set loaded_to = loaded_to, page = page`))).toBe('ok 0')
    expect(await dumpOwn()).toEqual(beforeRows)
  })

  it('AC-8201.2: 지우기는 원장에게도 권한 없음(42501)이다', async () => {
    await seedPages()
    const beforeRows = await dumpOwn()
    await become(A)
    expect(await outcome(() => db.query(`delete from public.${TABLE} where month = '2026-10'`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(beforeRows)
  })

  it.each([
    ['데스크', K],
    ['승인 대기 병원 데스크 메일', J],
    ['승인 대기 원장', C],
    ['거절된 원장', R],
    ['병원 없는 사용자', E],
  ])('AC-8201.2: %s은 넣기·upsert가 막히고(42501) 고치기는 0줄이다', async (_who, user) => {
    await seedPages()
    const beforeRows = await dumpOwn()
    await become(user)
    expect(await outcome(() => send(rowOf('2026-11', '2026-11-20')))).toBe('error 42501')
    expect(await outcome(() => upsert(rowOf('2026-10', '2026-10-31')))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set loaded_to = loaded_to`))).toBe('ok 0')
    expect(await dumpOwn()).toEqual(beforeRows)
  })

  it('AC-8201.2: 로그인 안 한 사람(anon)은 읽기·넣기·고치기·지우기 모두 권한 없음(42501)이다', async () => {
    await seedPages()
    const beforeRows = await dumpOwn()
    await becomeAnon()
    expect(await outcome(() => db.query(`select * from public.${TABLE}`))).toBe('error 42501')
    expect(await outcome(() => send(rowOf('2026-11', '2026-11-20')))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set loaded_to = loaded_to`))).toBe('error 42501')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(beforeRows)
  })
})

describe('AC-8201.3 관리자가 다른 의원을 보는 중(보기 ○ · 쓰기 없음)', SLOW, () => {
  it('AC-8201.3: 보는 중이면 보는 의원 줄만 보이고(내 줄은 숨김), 보는 중이 아니면 자기 줄만 보인다', async () => {
    await seedPages()
    await become(A, VIEWING)
    expect(await labels()).toEqual(['B'])
    await become(A)
    expect(await labels()).toEqual(['A'])
    // 남의 열쇠를 머리에 실어도 보는 중이 아니다(B·E는 관리자가 아님)
    await become(B, VIEWING)
    expect(await labels()).toEqual(['B'])
    await become(E, VIEWING)
    expect(await labels()).toEqual([])
  })

  it('AC-8201.3: 보는 중에는 넣기·upsert가 막히고(42501) 고치기는 보는 의원 줄도 내 줄도 0줄이다(줄 그대로)', async () => {
    await seedPages()
    const beforeRows = await dumpOwn()
    await become(A, VIEWING)
    expect(await outcome(() => send(rowOf('2026-11', '2026-11-20')))).toBe('error 42501')
    // 내 병원 줄과 겹치는 upsert · 새 달 upsert 모두
    expect(await outcome(() => upsert(rowOf('2026-10', '2026-10-31')))).toBe('error 42501')
    expect(await outcome(() => upsert(rowOf('2026-12', '2026-12-01')))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set loaded_to = loaded_to`))).toBe('ok 0')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(beforeRows)
    // 보기를 멈추면(머리 없음) 내 병원 줄을 다시 쓴다
    await become(A)
    expect(await outcome(() => upsert(rowOf('2026-11', '2026-11-20')))).toBe('ok 1')
  })

  it('AC-8201.3: 끝난 보기 열쇠·12시간 지난 열쇠로는 보는 중이 아니다(자기 줄만)', async () => {
    await seedPages()
    await operator()
    await db.query(`update public.admin_views set ended_at = now() where id = $1`, [VIEW_KEY])
    await become(A, VIEWING)
    expect(await labels()).toEqual(['A'])
    await operator()
    await db.query(`update public.admin_views set ended_at = null, started_at = now() - interval '13 hours' where id = $1`, [VIEW_KEY])
    await become(A, VIEWING)
    expect(await labels()).toEqual(['A'])
  })
})

describe('AC-8201.4 채움 차례 트리거(덜 채운 줄은 더 채운 줄을 못 덮음)', SLOW, () => {
  it('AC-8201.4: 트리거는 고치기 전 줄마다 하나(stats_inj_weeks_keep_fuller), 트리거 함수는 정의자가 아니고 search_path 빔이며 누구도 실행 권한이 없다', () => {
    const mine = first.triggers.filter((t) => bare(t.tbl) === TABLE)
    expect(mine.map((t) => t.tgname)).toEqual([TRIGGER_FN])
    expect(squash(mine[0]?.def)).toMatch(
      /^CREATE TRIGGER stats_inj_weeks_keep_fuller BEFORE UPDATE ON (public\.)?stats_inj_weeks FOR EACH ROW EXECUTE FUNCTION (public\.)?stats_inj_weeks_keep_fuller\(\)$/,
    )
    const fn = fnOf(first, `${TRIGGER_FN}()`)
    expect(fn).toBeDefined()
    expect(fn).toMatchObject({ lang: 'plpgsql', definer: false, result: 'trigger', config: ['search_path=""'] })
    for (const role of ['anon', 'authenticated']) expect(aclHas(fn?.acl, role), role).toBe(false)
    expect(((fn?.acl as string[] | null) ?? []).some((item) => item.startsWith('='))).toBe(false)
  })

  // 옛 줄(운영자가 AT에 심음) → 원장 A가 같은 달을 upsert → 남는 줄: 'old'(옛 줄 그대로·시각 그대로) | 'new'(새 줄·시각 지금)
  const OLD_FULL = rowOf('2026-11', '2026-11-20')
  const OLD_THIN = rowOf('2026-11', '2026-11-20', { previous: false, fees: false })
  it.each([
    ['끝 날이 이르고 앞 달·진료비 줄은 같음', 'old', OLD_FULL, rowOf('2026-11', '2026-11-19')],
    ['끝 날이 같고 앞 달 장이 없음', 'old', OLD_FULL, rowOf('2026-11', '2026-11-20', { previous: false })],
    ['끝 날이 같고 진료비 줄이 없음', 'old', OLD_FULL, rowOf('2026-11', '2026-11-20', { fees: false })],
    ['끝 날이 같고 앞 달·진료비 줄 모두 없음', 'old', OLD_FULL, OLD_THIN],
    ['끝 날이 이르면 앞 달·진료비 줄이 더 있어도', 'old', OLD_THIN, rowOf('2026-11', '2026-11-19')],
    ['끝 날이 같고 앞 달은 없고 진료비 줄만 있음(앞 달이 먼저)', 'old', rowOf('2026-11', '2026-11-20', { fees: false }), rowOf('2026-11', '2026-11-20', { previous: false })],
    ['차례가 같음(같은 줄 다시)', 'new', OLD_FULL, rowOf('2026-11', '2026-11-20')],
    ['끝 날이 늦으면 앞 달·진료비 줄이 없어도', 'new', OLD_FULL, rowOf('2026-11', '2026-11-21', { previous: false, fees: false })],
    ['끝 날이 같고 앞 달 장이 생김', 'new', OLD_THIN, rowOf('2026-11', '2026-11-20', { fees: false })],
    ['끝 날이 같고 진료비 줄이 생김', 'new', OLD_THIN, rowOf('2026-11', '2026-11-20', { previous: false })],
    ['끝 날이 같고 앞 달이 생기고 진료비 줄은 빠짐(앞 달이 먼저)', 'new', rowOf('2026-11', '2026-11-20', { previous: false }), rowOf('2026-11', '2026-11-20', { fees: false })],
    ['묶음 열쇠가 다르면 덜 채운 줄이어도', 'new', OLD_FULL, rowOf('2026-11', '2026-11-01', { grp: G2, previous: false, fees: false })],
  ])('AC-8201.4: %s → %s 줄이 남는다', async (_what, kept, old, next) => {
    await put({ hospital_id: HA, ...old, updated_at: AT })
    await become(A)
    expect(await outcome(() => upsert(next))).toBe('ok 1')
    const [row] = await savedOf(HA)
    if (kept === 'old') {
      expect(row).toEqual({ ...old, updated_at: SAVED_AT, fresh: false })
    } else {
      expect(row).toMatchObject({ ...next, fresh: true })
      expect(row.updated_at).not.toBe(SAVED_AT)
    }
  })

  it("AC-8201.4: 앞 달 열쇠가 없는 몸·앞 달이 객체 아님·진료비 줄이 배열 아님은 '없음'으로 본다", async () => {
    const page = pageOf('2026-11', '2026-11-20')
    const noPrevious: Row = { ...page }
    delete noPrevious.previous
    await put({ hospital_id: HA, ...OLD_FULL, updated_at: AT })
    for (const body of [noPrevious, { ...page, previous: 'yes' }, { ...page, fees: { n: 1 } }]) {
      await become(A)
      expect(await outcome(() => upsert({ ...OLD_FULL, page: body }))).toBe('ok 1')
      expect((await savedOf(HA))[0]).toEqual({ ...OLD_FULL, updated_at: SAVED_AT, fresh: false })
    }
    // 반대로 옛 줄이 '없음'이면 새 가장 채운 줄이 덮는다
    await operator()
    await db.query(`delete from public.${TABLE}`)
    await put({ hospital_id: HA, ...OLD_FULL, page: noPrevious, updated_at: AT })
    await become(A)
    expect(await outcome(() => upsert(OLD_FULL))).toBe('ok 1')
    expect((await savedOf(HA))[0]).toMatchObject({ ...OLD_FULL, fresh: true })
  })

  it('AC-8201.4: 그냥 고치기(update 문)에도 같다 — 덜 채운 값은 남지 않고, 더 채운 값은 시각과 함께 들어간다', async () => {
    await put({ hospital_id: HA, ...OLD_FULL, updated_at: AT })
    const thin = rowOf('2026-11', '2026-11-10')
    await become(A)
    await db.query(`update public.${TABLE} set loaded_to = $1::date, page = $2::jsonb where month = '2026-11'`, [thin.loaded_to, JSON.stringify(thin.page)])
    expect((await savedOf(HA))[0]).toEqual({ ...OLD_FULL, updated_at: SAVED_AT, fresh: false })
    const fuller = rowOf('2026-11', '2026-11-27')
    await become(A)
    await db.query(`update public.${TABLE} set loaded_to = $1::date, page = $2::jsonb where month = '2026-11'`, [fuller.loaded_to, JSON.stringify(fuller.page)])
    expect((await savedOf(HA))[0]).toMatchObject({ ...fuller, fresh: true })
  })

  it('AC-8201.4: 여러 달 upsert는 달마다 따로 본다(덜 채운 달만 그대로, 다른 달은 바뀜)', async () => {
    await put({ hospital_id: HA, ...rowOf('2026-10', '2026-10-31'), updated_at: AT })
    await put({ hospital_id: HA, ...rowOf('2026-11', '2026-11-10', { previous: false }), updated_at: AT })
    await become(A)
    expect(await outcome(() => upsert([rowOf('2026-10', '2026-10-31', { previous: false }), rowOf('2026-11', '2026-11-20')]))).toBe('ok 2')
    const [oct, nov] = await savedOf(HA)
    expect(oct).toEqual({ ...rowOf('2026-10', '2026-10-31'), updated_at: SAVED_AT, fresh: false })
    expect(nov).toMatchObject({ ...rowOf('2026-11', '2026-11-20'), fresh: true })
  })
})

describe('AC-8201.5 데스크 함수 desk_inj_week_marks · desk_upsert_inj_weeks', SLOW, () => {
  it.each(DESK_FUNCTIONS)('AC-8201.5: 함수 %s 언어 %s · 정의자 %s · 변동성 %s · 답 %s, search_path 빔, authenticated만 부름(PUBLIC·anon 없음)', (fn, lang, definer, volatile, result) => {
    const found = fnOf(first, fn)
    expect(found, fn).toBeDefined()
    expect(found?.lang).toBe(lang)
    expect(found?.definer).toBe(definer)
    expect(found?.volatile).toBe(volatile)
    expect(found?.result).toBe(result)
    expect(found?.config).toEqual(['search_path=""'])
    expect(aclHas(found?.acl, 'authenticated')).toBe(true)
    expect(aclHas(found?.acl, 'anon')).toBe(false)
    expect(((found?.acl as string[] | null) ?? []).some((item) => item.startsWith('='))).toBe(false)
    // 병원 id 인자가 없다(병원은 함수 안에서 데스크 병원으로만)
    expect(String(found?.args)).not.toMatch(/hospital|uuid/i)
  })

  it('AC-8201.5: anon은 두 함수 어느 것도 부르지 못한다(42501)', async () => {
    await becomeAnon()
    await expect(deskMarks('2026-10-01', '2026-11-30')).rejects.toMatchObject(DENIED)
    await becomeAnon()
    await expect(deskUpsert([rowOf('2026-11', '2026-11-20')])).rejects.toMatchObject(DENIED)
  })

  it('AC-8201.5: 표시는 데스크 병원의 기간 첫 달~끝 달 줄마다 month · grp · loaded_to만, 달 차례다(page·금액 없음)', async () => {
    await put({ hospital_id: HA, ...rowOf('2026-11', '2026-11-20', { grp: G2 }) })
    await put({ hospital_id: HA, ...rowOf('2026-09', '2026-09-30') })
    await put({ hospital_id: HA, ...rowOf('2026-10', '2026-10-31') })
    await put({ hospital_id: HA, ...rowOf('2026-12', '2026-12-02') })
    await put({ hospital_id: HB, ...rowOf('2026-10', '2026-10-15') })
    await become(K)
    expect(await deskMarks('2026-10-15', '2026-11-10')).toEqual([
      { month: '2026-10', grp: G1, loaded_to: '2026-10-31' },
      { month: '2026-11', grp: G2, loaded_to: '2026-11-20' },
    ])
    await become(K)
    expect(await deskMarks('2026-09-30', '2026-09-30')).toEqual([{ month: '2026-09', grp: G1, loaded_to: '2026-09-30' }])
    await become(K)
    expect(await deskMarks('2027-01-01', '2027-03-31')).toEqual([])
    await become(K)
    const answers = await rows(`select * from public.${DESK_MARKS}('2026-01-01', '2026-12-31')`)
    expect(answers).toHaveLength(4)
    for (const row of answers) expect(Object.keys(row).sort()).toEqual(['grp', 'loaded_to', 'month'])
    const all = JSON.stringify(answers)
    for (const word of ['가짜원장', '주사', '30000', '15000', 'doctors', 'fees', 'fates', 'amount', '"v"']) expect(all, word).not.toContain(word)
  })

  it('AC-8201.5: upsert는 데스크 병원 줄로 넣고 다시 부르면 고친다 — 줄의 hospital_id·updated_at 열쇠는 쓰지 않는다(HB 줄은 그대로)', async () => {
    await put({ hospital_id: HB, ...rowOf('2026-11', '2026-11-05'), updated_at: AT })
    const keepB = await savedOf(HB)
    await become(K)
    await deskUpsert([
      { ...rowOf('2026-10', '2026-10-31'), hospital_id: HB, updated_at: AT },
      { ...rowOf('2026-11', '2026-11-20', { previous: false }), hospital_id: HB },
    ])
    let saved = await savedOf(HA)
    expect(saved).toEqual([
      { ...rowOf('2026-10', '2026-10-31'), updated_at: expect.any(String), fresh: true },
      { ...rowOf('2026-11', '2026-11-20', { previous: false }), updated_at: expect.any(String), fresh: true },
    ])
    await become(K)
    await deskUpsert([rowOf('2026-11', '2026-11-27')])
    saved = await savedOf(HA)
    expect(saved.map((r) => [r.month, r.loaded_to])).toEqual([
      ['2026-10', '2026-10-31'],
      ['2026-11', '2026-11-27'],
    ])
    expect(saved[1].page).toEqual(pageOf('2026-11', '2026-11-27'))
    expect(await savedOf(HB)).toEqual(keepB)
    // 데스크는 쓴 뒤에도 표를 바로 읽지 못한다(0줄)
    await become(K)
    expect(await labels()).toEqual([])
  })

  it('AC-8201.5: 데스크 upsert에도 채움 차례 트리거가 걸린다(덜 채운 줄은 옛 줄·시각 그대로)', async () => {
    await put({ hospital_id: HA, ...rowOf('2026-11', '2026-11-20'), updated_at: AT })
    await become(K)
    await deskUpsert([rowOf('2026-11', '2026-11-20', { fees: false }), rowOf('2026-10', '2026-10-31')])
    const [oct, nov] = await savedOf(HA)
    expect(oct).toMatchObject({ ...rowOf('2026-10', '2026-10-31'), fresh: true })
    expect(nov).toEqual({ ...rowOf('2026-11', '2026-11-20'), updated_at: SAVED_AT, fresh: false })
  })

  it('AC-8201.5: 표 제약이 그대로 걸린다 — 한 줄이라도 틀리면 23514이고 아무것도 안 바뀐다', async () => {
    await put({ hospital_id: HA, ...rowOf('2026-10', '2026-10-31'), updated_at: AT })
    const keep = await dumpOwn()
    const good = rowOf('2026-11', '2026-11-20')
    for (const bad of [
      { ...good, grp: 'T0123456789abcdef' },
      { ...good, month: '2026-13' },
      { ...good, loaded_to: '2026-12-01' },
      { ...good, page: { ...good.page as Row, v: 2 } },
      { ...good, page: { ...(good.page as Row), month: { ...((good.page as Row).month as Row), to: '2026-11-21' } } },
      { ...good, page: { ...(good.page as Row), pad: 'x'.repeat(70_000) } },
    ]) {
      await become(K)
      await expect(deskUpsert([good, bad]), JSON.stringify(bad).slice(0, 80)).rejects.toMatchObject(CHECK)
      expect(await dumpOwn()).toEqual(keep)
    }
  })

  it('AC-8201.5: 기간이 거꾸로·null·3,700일을 넘으면 22023이고 3,700일은 된다, 줄 목록이 null·배열 아님이면 22023이다', async () => {
    for (const [from, to] of [
      ['2026-11-02', '2026-11-01'],
      [null, '2026-11-01'],
      ['2026-11-01', null],
      [null, null],
      ['2016-01-01', plusDays('2016-01-01', 3700)],
    ] as [string | null, string | null][]) {
      await become(K)
      await expect(deskMarks(from, to), `${from} ${to}`).rejects.toMatchObject(BAD)
    }
    await become(K)
    expect(await deskMarks('2016-01-01', plusDays('2016-01-01', 3699))).toEqual([])
    for (const list of [null, {}, 'rows', 3]) {
      await become(K)
      await expect(deskUpsert(list), JSON.stringify(list)).rejects.toMatchObject(BAD)
    }
    await become(K)
    expect(await deskUpsert([])).toHaveLength(1)
    expect(await dumpOwn()).toEqual([])
  })

  it.each([
    ['관리자이자 원장 A', A],
    ['원장 B', B],
    ['승인 대기 원장 C', C],
    ['거절된 원장 R', R],
    ['대기 병원 데스크 메일 J', J],
    ['데스크도 병원도 없는 E', E],
  ])('AC-8201.5: %s가 부르면 42501이다(인자가 틀려도 이것이 먼저)', async (_label, user) => {
    await put({ hospital_id: HA, ...rowOf('2026-10', '2026-10-31') })
    const keep = await dumpOwn()
    await become(user)
    await expect(deskMarks('2026-10-01', '2026-11-30')).rejects.toMatchObject(DENIED)
    await become(user)
    await expect(deskMarks('2026-11-30', '2026-10-01')).rejects.toMatchObject(DENIED)
    await become(user)
    await expect(deskUpsert([rowOf('2026-11', '2026-11-20')])).rejects.toMatchObject(DENIED)
    await become(user)
    await expect(deskUpsert(null)).rejects.toMatchObject(DENIED)
    expect(await dumpOwn()).toEqual(keep)
  })

  it('AC-8201.5: 보는 중(요청 머리 x-ssk-view)인 관리자 데스크 X는 42501이고, 머리가 없거나 틀리면 HB 데스크 그대로다', async () => {
    await put({ hospital_id: HB, ...rowOf('2026-10', '2026-10-31') })
    const keep = await dumpOwn()
    for (const call of [
      () => deskMarks('2026-10-01', '2026-11-30'),
      () => deskMarks('2026-11-30', '2026-10-01'),
      () => deskUpsert([rowOf('2026-11', '2026-11-20')]),
      () => deskUpsert(null),
    ]) {
      await become(X, viewHeader(VIEW_KEY_X))
      await expect(call()).rejects.toMatchObject(DENIED)
    }
    expect(await dumpOwn()).toEqual(keep)
    await become(X, viewHeader('not-a-key'))
    expect(await deskMarks('2026-10-01', '2026-11-30')).toEqual([{ month: '2026-10', grp: G1, loaded_to: '2026-10-31' }])
    await become(X)
    await deskUpsert([rowOf('2026-11', '2026-11-20')])
    expect((await savedOf(HB)).map((r) => r.month)).toEqual(['2026-10', '2026-11'])
    expect(await savedOf(HA)).toEqual([])
  })
})

describe('AC-8201.6 두 번 돌려도 같음 · 이 표 밖은 안 바뀜', SLOW, () => {
  it('AC-8201.6: 두 번째 실행이 오류 없이 끝나고, 표·칸·제약·정책·권한·트리거·함수 모양과 줄이 첫 실행 뒤와 같다(이미 있던 줄·시각 그대로)', () => {
    expect(second).toEqual(first)
    expect(secondRows).toEqual(firstRows)
    expect(firstOwn).toHaveLength(2)
    expect(firstOwn.map(({ hospital_id, month, grp, loaded_to, page }) => ({ hospital_id, month, grp, loaded_to, page }))).toEqual([
      { hospital_id: HA, ...rowOf('2026-10', '2026-10-31') },
      { hospital_id: HB, ...rowOf('2026-11', '2026-11-20', { previous: false, fees: false }) },
    ])
    expect(firstOwn[0].updated_at).toBe(SAVED_AT)
    expect(secondOwn).toEqual(firstOwn)
  })

  it('AC-8201.6: 이 파일 전에 있던 줄(병원·관리자·데스크·보기 줄)은 그대로다', () => {
    expect(firstRows).toEqual(preRows)
  })

  it('AC-8201.6: 새 표 stats_inj_weeks와 새 함수 셋 밖의 표·칸·제약·색인·트리거·정책·권한·함수는 하나도 바뀌지 않는다(C1 다시 만들기도 글자·권한 그대로)', () => {
    expect(withoutThis(first)).toEqual(withoutThis(before))
    expect(withoutThis(second)).toEqual(withoutThis(before))
    // 새 표와 새 함수 셋은 정말 생겼다(빈 파일로 이 시험만 통과하지 않게)
    expect(first.access.map((a) => a.relname)).toContain(TABLE)
    expect(before.access.map((a) => a.relname)).not.toContain(TABLE)
    const added = first.functions.map((f) => fnName(f.fn)).filter((name) => !before.functions.some((b) => fnName(b.fn) === name))
    expect(added.sort()).toEqual([...NEW_FUNCTION_NAMES].sort())
  })
})
