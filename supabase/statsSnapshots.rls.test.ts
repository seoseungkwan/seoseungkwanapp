import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 통계 통째 저장본 DB: 표 stats_snapshots(병원·기간 열쇠·칸마다 비트 칸 결과 한 벌)와 새것 유지 트리거,
// 데스크 함수 둘 desk_snapshot_marks·desk_upsert_snapshots, stats_doctor_lines 정책 '데스크 만든 줄 읽기'
// (spec stats-snapshot REQ-4201, design.md '1. DB', ADR-061).
// statsInjWeeks.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 운영자가 SQL Editor에 붙일 migration 파일을
// **지금 모든 migration**(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다. 실제 Supabase에는 붙지 않는다.
// 데스크·보는 중 역할은 deskUpload.rls.test.ts처럼 흉내 낸다. Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 내고,
// 요청 머리(PostgREST의 request.headers)는 set_config로 흉내 낸다.
// 병원·사람·메일·원장님 이름·처방 코드·숫자는 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261204000000_stats_snapshots.sql'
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

// ── 이 파일이 더하는 것(design.md '1-1') ─────────────────────────────────
const TABLE = 'stats_snapshots'
const OWN_POLICIES = ['내 병원 통째 저장본 읽기', '내 병원 통째 저장본 넣기', '내 병원 통째 저장본 고치기']
const VIEW_POLICY = '관리자 보는 의원 읽기'
const GUARD_POLICY = '보는 중에는 그 의원만 · 쓰기 없음'
const COLUMNS = ['hospital_id', 'period_key', 'part', 'as_of', 'span', 'sig', 'body', 'updated_at']
const WRITE_COLUMNS = ['period_key', 'part', 'as_of', 'span', 'sig', 'body']
const TRIGGER_FN = 'stats_snapshots_keep_newer'
const DESK_MARKS = 'desk_snapshot_marks'
const DESK_UPSERT = 'desk_upsert_snapshots'
const NEW_FUNCTION_NAMES = [TRIGGER_FN, DESK_MARKS, DESK_UPSERT]
// stats_doctor_lines(원장님 만든 줄)에 더하는 데스크 읽기 정책 하나
const LINES = 'stats_doctor_lines'
const LINES_DESK_POLICY = '데스크 만든 줄 읽기'
const LINES_OLD_POLICIES = ['내 병원 만든 줄 읽기', '내 병원 만든 줄 넣기', '내 병원 만든 줄 지우기', '관리자 보는 의원 읽기', '보는 중에는 그 의원만 · 쓰기 없음']
// [이름(인자), 언어, 정의자인가, 변동성(s 안정·v 바뀜), 답 모양]. 모두 search_path 빔
const DESK_FUNCTIONS: [string, string, boolean, string, string][] = [
  [`${DESK_MARKS}()`, 'plpgsql', true, 's', 'TABLE(period_key text, part text, as_of date, sig text, span jsonb, updated_at timestamp with time zone)'],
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
const DESK_QUAL = /^\(hospital_id = \( SELECT (public\.)?my_desk_hospital_id\(\) AS my_desk_hospital_id\)\)$/
const VIEW_QUAL = /^\(hospital_id = \( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\)\)$/
const GUARD_QUAL =
  /^\(\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\) OR \(hospital_id = \( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\)\)\)$/
const GUARD_CHECK = /^\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\)$/

// ── 심는 값(모두 지어낸 것) ─────────────────────────────────────────────
const SIG1 = 's0123456789abcdef' // 서명(처방 묶음·Block 묶음·만든 줄 해시 모양)
const SIG2 = 'sfedcba9876543210' // 묶음·줄을 바꾼 뒤 서명
const AT = '2026-11-20T01:00:00.000Z' // 옛 저장 시각(운영자가 심음)
const SAVED_AT = AT // 시각은 UTC ISO 글자로 읽는다(UTC_TEXT)
// 칸마다 몸 글자 한도(바이트, AC-4201.1)
const PART_BYTES: [string, string, number][] = [
  ['bit', 'q30d', 131_072],
  ['split', 'q30d', 262_144],
  ['rx', 'q30d', 1_048_576],
  ['wide', 'all', 65_536],
  ['report', 'all', 32_768],
]

/** 센 기간: all은 읽은 범위(견줄 기간 없음), 그 밖은 자료 끝 날까지와 견줄 기간 */
const spanOf = (key: string, asOf: string) =>
  key === 'all'
    ? { from: '2025-01-01', to: asOf, prevFrom: null, prevTo: null }
    : { from: `${asOf.slice(0, 8)}01`, to: asOf, prevFrom: '2026-10-01', prevTo: '2026-10-31' }
/** 몸 자리 채움: 판 번호 1과 합계 숫자(안 모양 검사는 앱 한 곳이라 DB는 보지 않는다) */
const bodyOf = (n: number) => ({ v: 1, doctors: [{ name: '가짜원장', n, amount: n * 15_000 }], checks: { noChart: 0, duplicate: 0, noFirst: n } })
type Opts = { sig?: string; n?: number }
/** 보내는 줄(SnapshotRow의 표 모양): 여섯 칸 */
const rowOf = (key: string, part: string, asOf: string, opts: Opts = {}): Row => ({
  period_key: key,
  part,
  as_of: asOf,
  span: spanOf(key, asOf),
  sig: opts.sig ?? SIG1,
  body: bodyOf(opts.n ?? 1),
})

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

/** 지금 역할로 supabase-js upsert(rows, { onConflict: 'hospital_id,period_key,part' }) — PostgREST는 보낸 칸만 넣고 보낸 칸만 DO UPDATE SET에 둔다 */
function upsert(list: Row | Row[]) {
  const many = Array.isArray(list) ? list : [list]
  const keys = Object.keys(many[0])
  const columns = keys.join(', ')
  const set = keys.map((c) => `${c} = excluded.${c}`).join(', ')
  return db.query<Row>(
    `insert into public.${TABLE} (${columns}) select ${columns} from json_populate_recordset(null::public.${TABLE}, $1::json)
     on conflict (hospital_id, period_key, part) do update set ${set}`,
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

/** 운영자가 병원마다 저장본 한 줄씩(HA·HB·HC·HR — HF는 없음) */
async function seedSnapshots() {
  for (const h of [HA, HB, HC, HR]) await put({ hospital_id: h, ...rowOf('q30d', 'bit', '2026-12-02') })
}

/** 지금 역할로 그 표의 줄이 어느 병원 것인지(병원 글자, 줄마다) */
async function labels(table = TABLE) {
  return (await rows(`select hospital_id from public.${table}`)).map((r) => LABEL[String(r.hospital_id)] ?? '?').sort()
}

/** 운영자 눈으로 본 stats_snapshots 줄 전부(병원·열쇠·칸 차례, 날짜·시각은 글자) */
async function dumpOwn() {
  await operator()
  return rows(
    `select hospital_id, period_key, part, as_of::text as as_of, span, sig, body, ${UTC_TEXT} as updated_at
       from public.${TABLE} order by hospital_id, period_key, part`,
  )
}

/** 운영자 눈으로 본 한 병원 줄(열쇠·칸 차례). fresh = updated_at이 1분 안(트리거·기본값이 지금으로 정함) */
async function savedOf(hospital: string) {
  await operator()
  return rows(
    `select period_key, part, as_of::text as as_of, span, sig, body, ${UTC_TEXT} as updated_at, updated_at > now() - interval '1 minute' as fresh
       from public.${TABLE} where hospital_id = $1 order by period_key, part`,
    [hospital],
  )
}

/** 운영자가 병원마다 만든 줄 하나씩(HA·HB·HF) */
async function seedLines() {
  await operator()
  for (const h of [HA, HB, HF]) {
    await db.query(`insert into public.${LINES} (hospital_id, kind, name, codes) values ($1, 'fresh', '가짜 신환 줄', array['AA001', 'AA002'])`, [h])
  }
}

/** 운영자 눈으로 본 만든 줄 전부 */
async function dumpLines() {
  await operator()
  return rows(`select hospital_id, id, kind, name, codes from public.${LINES} order by hospital_id`)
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
const isNewPolicy = (p: Row) => p.tablename === TABLE || (p.tablename === LINES && p.policyname === LINES_DESK_POLICY)

/** 이 파일이 더한 것(표 stats_snapshots와 그 칸·제약·권한·색인·정책·트리거, 새 함수 셋, 만든 줄 데스크 정책)을 뺀 모양.
 * my_hospital_id()(C1 다시 만들기)는 그대로 견준다 */
function withoutThis(shape: Shape): Shape {
  return {
    columns: shape.columns.filter((c) => c.table_name !== TABLE),
    constraints: shape.constraints.filter((c) => bare(c.tbl) !== TABLE),
    access: shape.access.filter((a) => a.relname !== TABLE),
    indexes: shape.indexes.filter((i) => i.tablename !== TABLE),
    policies: shape.policies.filter((p) => !isNewPolicy(p)),
    triggers: shape.triggers.filter((t) => bare(t.tbl) !== TABLE),
    functions: shape.functions.filter((f) => !NEW_FUNCTION_NAMES.includes(fnName(f.fn))),
  }
}

// 데스크 함수 부르기
const json = (value: unknown) => (value === null || value === undefined ? null : JSON.stringify(value))
const deskMarks = () => rows(`select period_key, part, as_of::text as as_of, sig, span, ${UTC_TEXT} as updated_at from public.${DESK_MARKS}()`)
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
  await put({ hospital_id: HA, ...rowOf('q30d', 'bit', '2026-12-02'), updated_at: AT }).catch(() => undefined)
  await put({ hospital_id: HB, ...rowOf('all', 'report', '2026-12-02', { n: 4 }) }).catch(() => undefined)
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

describe('AC-4201.7 파일 · 사슬 · 두 번 붙여도 되는 문장', SLOW, () => {
  it('AC-4201.7: 시험 사슬은 이 파일보다 앞인 migration 모두이고, 이 파일이 있으며 줄 끝이 LF이고 머리 주석에 무엇·왜·실행·먼저·두 번·관문·권한·명세 번호가 있다', () => {
    for (const name of [
      '20261028000000_auth.sql',
      '20261118100000_desk_accounts.sql',
      '20261124000000_admin_view.sql',
      '20261124020000_desk_upload.sql',
      '20261202100000_stats_doctor_lines.sql',
      '20261203100000_stats_inj_weeks.sql',
    ]) {
      expect(CHAIN_NAMES).toContain(name)
    }
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      TABLE,
      TRIGGER_FN,
      DESK_MARKS,
      DESK_UPSERT,
      LINES,
      LINES_DESK_POLICY,
      'stats-snapshot',
      'REQ-4201',
      'ADR-061',
      '실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '20261028000000_auth.sql',
      '20261118100000_desk_accounts.sql',
      '20261124000000_admin_view.sql',
      '20261202100000_stats_doctor_lines.sql',
      '두 번 붙여 넣어도 그대로다',
      '관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      '무엇을 왜',
      '권한:',
      '환자 자료는 들어가지 않는다',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-4201.7: 두 번 돌려도 되는 문장만 쓴다(표는 if not exists, 정책·트리거는 지우고 다시, 함수는 바꿔 쓰기, my_hospital_id()는 C1 글자 그대로)', () => {
    const count = (pattern: RegExp) => (TOP.match(pattern) ?? []).length
    expect(count(/create\s+table\s+if\s+not\s+exists\s+public\.stats_snapshots\b/gi)).toBe(1)
    expect(TOP).not.toMatch(/create\s+table\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+(unique\s+)?index\b/i)
    expect(TOP).not.toMatch(/\bdo\s+''/i)
    expect(TOP).not.toMatch(/add\s+(column|constraint)\b/i)
    expect(TOP).not.toMatch(/^\s*(drop\s+(?!(policy|trigger)\s+if\s+exists)|truncate|delete|update|insert)\b/im)
    expect(TOP).not.toMatch(/alter\s+default\s+privileges/i)
    expect(TOP).not.toMatch(/\bsequence\b/i)
    // 트리거는 하나, 만들기 전에 늘 같은 이름을 지운다
    const triggers = [...TOP.matchAll(/create\s+trigger\s+(\S+)\s+before\s+update\s+on\s+(\S+)/gi)]
    expect(triggers.map(([, name, table]) => [name, table])).toEqual([[TRIGGER_FN, 'public.stats_snapshots']])
    expect(count(/create\s+(or\s+replace\s+)?(constraint\s+)?trigger\b/gi)).toBe(1)
    const dropTrigger = TOP.search(/drop\s+trigger\s+if\s+exists\s+stats_snapshots_keep_newer\s+on\s+public\.stats_snapshots\s*;/i)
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
    // 정책을 만들기 전에 늘 같은 이름을 지운다: 새 표 다섯 + 만든 줄 데스크 읽기 하나
    const policies = [...TOP.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+(\S+)/gi)]
    expect(policies.map(([, name, table]) => `${table} ${name}`).sort()).toEqual(
      [...[...OWN_POLICIES, VIEW_POLICY, GUARD_POLICY].map((name) => `public.${TABLE} ${name}`), `public.${LINES} ${LINES_DESK_POLICY}`].sort(),
    )
    for (const [, name, table] of policies) expect(TOP, `${table} ${name}`).toContain(`drop policy if exists "${name}" on ${table}`)
    // 고치는 표·권한은 새 표뿐(만든 줄 표는 정책 하나만 더하고 권한·RLS는 그대로)
    for (const [, target] of TOP.matchAll(/^\s*alter\s+table\s+(\S+)/gim)) expect(target).toBe('public.stats_snapshots')
    for (const [, target] of TOP.matchAll(/^\s*(?:revoke|grant)\s+[^;]*?\s+on\s+table\s+(\S+)/gim)) expect(target).toBe('public.stats_snapshots')
  })

  it('AC-4201.2: RLS를 켜고, 기본 권한을 public·anon·authenticated 모두에서 먼저 거둔 뒤 필요한 것만 준다', () => {
    expect(TOP).toMatch(/alter\s+table\s+public\.stats_snapshots\s+enable\s+row\s+level\s+security\s*;/i)
    const revoke = TOP.search(/revoke\s+all\s+on\s+table\s+public\.stats_snapshots\s+from\s+public\s*,\s*anon\s*,\s*authenticated\s*;/i)
    const grant = TOP.search(/\bgrant\s+[^;]*\bon\s+table\s+public\.stats_snapshots\b/i)
    expect(revoke).toBeGreaterThan(-1)
    expect(grant).toBeGreaterThan(revoke)
    // 함수 셋도 먼저 다 거둔다(트리거 함수는 다시 주지 않음, 데스크 함수 둘은 authenticated에만)
    for (const name of NEW_FUNCTION_NAMES) {
      const revokeFn = TOP.search(new RegExp(`revoke\\s+all\\s+on\\s+function\\s+public\\.${name}\\([^)]*\\)\\s+from\\s+public\\s*,\\s*anon\\s*,\\s*authenticated\\s*;`, 'i'))
      expect(revokeFn, name).toBeGreaterThan(-1)
      const grantFn = TOP.search(new RegExp(`grant\\s+[^;]*\\bon\\s+function\\s+public\\.${name}\\b`, 'i'))
      if (name === TRIGGER_FN) expect(grantFn, name).toBe(-1)
      else expect(grantFn, name).toBeGreaterThan(revokeFn)
    }
  })
})

describe('AC-4201.1 표 모양 · 기본값', SLOW, () => {
  it('AC-4201.1: 칸은 hospital_id(기본 내 병원)·period_key·part·as_of(날짜)·span·sig·body(jsonb)·updated_at(기본 지금)뿐이다(환자 칸 없음)', () => {
    expect(
      first.columns
        .filter((c) => c.table_name === TABLE)
        .map((c) => [c.column_name, c.data_type, c.udt_name, c.is_nullable, c.column_default, c.is_identity, c.identity_generation]),
    ).toEqual([
      ['hospital_id', 'uuid', 'uuid', 'NO', MY_HOSPITAL, 'NO', null],
      ['period_key', 'text', 'text', 'NO', null, 'NO', null],
      ['part', 'text', 'text', 'NO', null, 'NO', null],
      ['as_of', 'date', 'date', 'NO', null, 'NO', null],
      ['span', 'jsonb', 'jsonb', 'NO', null, 'NO', null],
      ['sig', 'text', 'text', 'NO', null, 'NO', null],
      ['body', 'jsonb', 'jsonb', 'NO', null, 'NO', null],
      ['updated_at', 'timestamp with time zone', 'timestamptz', 'NO', 'now()', 'NO', null],
    ])
  })

  it('AC-4201.1: 제약은 기본 키(hospital_id, period_key, part)·병원 바깥 키(지우면 같이)·열쇠·칸·as_of·sig·짝·span·몸 검사이고, 짝·span·몸은 is true로 감싸며 색인은 기본 키뿐이다', () => {
    // PG18은 not null도 pg_constraint에 따로 적는다 → 기본 키·바깥 키·검사만 본다
    const mine = first.constraints.filter((c) => bare(c.tbl) === TABLE && !/^NOT NULL /.test(String(c.def)))
    const byName = Object.fromEntries(mine.map((c) => [String(c.conname), squash(c.def)]))
    expect(Object.keys(byName).sort()).toEqual(
      [
        'stats_snapshots_pkey',
        'stats_snapshots_hospital_id_fkey',
        'stats_snapshots_period_key_check',
        'stats_snapshots_part_check',
        'stats_snapshots_as_of_check',
        'stats_snapshots_sig_check',
        'stats_snapshots_pair_check',
        'stats_snapshots_span_check',
        'stats_snapshots_body_check',
      ].sort(),
    )
    expect(byName.stats_snapshots_pkey).toBe('PRIMARY KEY (hospital_id, period_key, part)')
    expect(byName.stats_snapshots_hospital_id_fkey).toMatch(/^FOREIGN KEY \(hospital_id\) REFERENCES (public\.)?hospitals\(id\) ON DELETE CASCADE$/)
    expect(byName.stats_snapshots_period_key_check).toContain("'^(q7d|q30d|q90d|q12m|m(0[1-9]|1[0-2])|all)$'")
    expect(byName.stats_snapshots_part_check).toMatch(/'bit'.*'split'.*'rx'.*'wide'.*'report'/)
    expect(byName.stats_snapshots_as_of_check).toMatch(/as_of >= '2020-01-01'::date/)
    expect(byName.stats_snapshots_sig_check).toContain("'^s[0-9a-f]{16}$'")
    expect(byName.stats_snapshots_pair_check).toMatch(/period_key = 'all'.*part.*'wide'.*'report'.*IS TRUE/)
    expect(byName.stats_snapshots_span_check).toMatch(/jsonb_typeof\(span\) = 'object'/)
    expect(byName.stats_snapshots_span_check).toMatch(/octet_length\(\(span\)::text\) <= 256/)
    expect(byName.stats_snapshots_span_check).toMatch(/IS TRUE/)
    expect(byName.stats_snapshots_body_check).toMatch(/jsonb_typeof\(body\) = 'object'/)
    expect(byName.stats_snapshots_body_check).toMatch(/octet_length\(\(body\)::text\)/)
    for (const bytes of ['131072', '262144', '1048576', '65536', '32768']) expect(byName.stats_snapshots_body_check, bytes).toContain(bytes)
    expect(byName.stats_snapshots_body_check).toMatch(/IS TRUE/)
    expect(first.indexes.filter((i) => i.tablename === TABLE).map((i) => i.indexname)).toEqual(['stats_snapshots_pkey'])
  })

  it('AC-4201.1: 승인된 원장이 여섯 칸만 보내 넣으면 hospital_id = 내 병원 · updated_at = 지금이다', async () => {
    await become(A)
    expect(await outcome(() => send(rowOf('q30d', 'bit', '2026-12-02')))).toBe('ok 1')
    await become(A)
    const [row] = await rows(
      `select hospital_id, period_key, part, as_of::text as as_of, span, sig, body, updated_at > now() - interval '1 minute' as fresh from public.${TABLE}`,
    )
    expect(row).toEqual({ hospital_id: HA, ...rowOf('q30d', 'bit', '2026-12-02'), fresh: true })
  })

  it('AC-4201.1: 병원 줄을 지우면 그 병원 저장본도 지워진다(다른 병원 줄은 그대로)', async () => {
    await put({ hospital_id: HF, ...rowOf('q30d', 'bit', '2026-12-02') })
    await put({ hospital_id: HB, ...rowOf('q30d', 'bit', '2026-12-02') })
    await operator()
    await db.query(`delete from public.hospitals where id = $1`, [HF])
    expect((await dumpOwn()).map((r) => r.hospital_id)).toEqual([HB])
  })

  it('AC-4201.1: 같은 병원·같은 기간 열쇠·같은 칸은 한 줄뿐이다(기본 키 — 그냥 넣기는 23505), 칸이나 열쇠가 다르면 따로다', async () => {
    await become(A)
    expect(await outcome(() => send(rowOf('q30d', 'bit', '2026-12-02')))).toBe('ok 1')
    expect(await outcome(() => send(rowOf('q30d', 'bit', '2026-12-03')))).toBe('error 23505')
    expect(await outcome(() => send(rowOf('q30d', 'split', '2026-12-02')))).toBe('ok 1')
    expect(await outcome(() => send(rowOf('q7d', 'bit', '2026-12-02')))).toBe('ok 1')
  })
})

describe('AC-4201.1 칸 제약(열쇠 · 칸 · 짝 · as_of · sig · span · 몸: 객체·v 1·칸마다 크기)', SLOW, () => {
  it.each([
    ['q7d · bit', rowOf('q7d', 'bit', '2026-12-02')],
    ['q90d · split', rowOf('q90d', 'split', '2026-12-02')],
    ['q12m · rx', rowOf('q12m', 'rx', '2026-11-30')],
    ['m01 · bit', rowOf('m01', 'bit', '2026-01-31')],
    ['m09 · split', rowOf('m09', 'split', '2026-09-30')],
    ['m10 · rx', rowOf('m10', 'rx', '2026-10-31')],
    ['m12 · bit', rowOf('m12', 'bit', '2026-12-02')],
    ['all · wide', rowOf('all', 'wide', '2026-11-30')],
    ['all · report', rowOf('all', 'report', '2026-12-02')],
    ['as_of 2020-01-01', rowOf('q90d', 'bit', '2020-01-01')],
    ['span이 빈 객체(안 모양은 앱 한 곳)', { ...rowOf('q30d', 'bit', '2026-12-02'), span: {} }],
    ['몸에 다른 열쇠가 더 있음(안 모양은 앱 한 곳)', { ...rowOf('q30d', 'bit', '2026-12-02'), body: { ...bodyOf(1), extra: [1, 2] } }],
  ])('AC-4201.1: %s이면 들어간다', async (_what, row) => {
    await become(A)
    expect(await outcome(() => send(row))).toBe('ok 1')
    await become(A)
    expect(await rows(`select period_key, part, as_of::text as as_of, span, sig, body from public.${TABLE}`)).toEqual([row])
  })

  const base = rowOf('q30d', 'bit', '2026-12-02')
  const body = bodyOf(1)
  it.each([
    ['열쇠가 q14d', { ...base, period_key: 'q14d' }],
    ['열쇠가 q7', { ...base, period_key: 'q7' }],
    ['열쇠가 m00', { ...base, period_key: 'm00' }],
    ['열쇠가 m13', { ...base, period_key: 'm13' }],
    ['열쇠가 한 자리 달 m1', { ...base, period_key: 'm1' }],
    ['열쇠가 m011', { ...base, period_key: 'm011' }],
    ['열쇠가 대문자 M01', { ...base, period_key: 'M01' }],
    ['열쇠가 대문자 Q7D', { ...base, period_key: 'Q7D' }],
    ['열쇠가 대문자 ALL', { ...base, period_key: 'ALL', part: 'wide' }],
    ['열쇠 앞에 빈칸', { ...base, period_key: ' q7d' }],
    ['열쇠 뒤에 빈칸', { ...base, period_key: 'q7d ' }],
    ['열쇠가 빈 글자', { ...base, period_key: '' }],
    ['칸이 대문자 Bit', { ...base, part: 'Bit' }],
    ['칸이 month', { ...base, part: 'month' }],
    ['칸이 빈 글자', { ...base, part: '' }],
    ['all · bit', { ...base, period_key: 'all' }],
    ['all · split', { ...base, period_key: 'all', part: 'split' }],
    ['all · rx', { ...base, period_key: 'all', part: 'rx' }],
    ['q7d · wide', { ...base, period_key: 'q7d', part: 'wide' }],
    ['m03 · report', { ...base, period_key: 'm03', part: 'report' }],
    ['as_of가 2019-12-31', { ...base, as_of: '2019-12-31' }],
    ['sig 앞 글자가 대문자 S', { ...base, sig: SIG1.replace('s', 'S') }],
    ['sig 앞 글자가 t', { ...base, sig: SIG1.replace('s', 't') }],
    ['sig에 대문자 16진', { ...base, sig: 's0123456789ABCDEF' }],
    ['sig가 15자', { ...base, sig: SIG1.slice(0, -1) }],
    ['sig가 17자', { ...base, sig: `${SIG1}0` }],
    ['sig가 빈 글자', { ...base, sig: '' }],
    ['sig에 16진 밖 글자', { ...base, sig: 's0123456789abcdeg' }],
    ['span이 배열', { ...base, span: [base.span] }],
    ['span이 글자', { ...base, span: 'span' }],
    ['span이 숫자', { ...base, span: 1 }],
    ['span이 json null', { ...base, rawSpan: true }],
    ['몸이 배열', { ...base, body: [body] }],
    ['몸이 글자', { ...base, body: 'body' }],
    ['몸이 숫자', { ...base, body: 1 }],
    ['몸이 json null', { ...base, rawBody: true }],
    ['v 없음', { ...base, body: { ...body, v: undefined } }],
    ['v가 2', { ...base, body: { ...body, v: 2 } }],
    ['v가 0', { ...base, body: { ...body, v: 0 } }],
    ['v가 글자 "1"', { ...base, body: { ...body, v: '1' } }],
    ['v가 참', { ...base, body: { ...body, v: true } }],
  ])('AC-4201.1: %s이면 23514로 막힌다', async (_what, raw) => {
    const { rawSpan, rawBody, ...row } = raw as Row & { rawSpan?: boolean; rawBody?: boolean }
    await become(A)
    if (rawSpan === true || rawBody === true) {
      // json null: SQL NULL이 아닌 jsonb 'null'(검사가 is true로 감싸 막는다)
      const span = rawSpan === true ? 'null' : JSON.stringify(row.span)
      const value = rawBody === true ? 'null' : JSON.stringify(row.body)
      expect(
        await outcome(() =>
          db.query(`insert into public.${TABLE} (period_key, part, as_of, span, sig, body) values ($1, $2, $3::date, $4::jsonb, $5, $6::jsonb)`, [
            row.period_key,
            row.part,
            row.as_of,
            span,
            row.sig,
            value,
          ]),
        ),
      ).toBe('error 23514')
    } else {
      expect(await outcome(() => send(row))).toBe('error 23514')
    }
    expect(await dumpOwn()).toEqual([])
  })

  it.each(PART_BYTES)('AC-4201.1: %s 칸(%s) 몸 글자(body::text)가 %i바이트까지는 들어가고 1바이트 넘으면 23514로 막힌다', async (part, key, limit) => {
    const padded = (pad: string) => ({ ...rowOf(key, part, '2026-12-02'), body: { v: 1, pad } })
    await operator()
    const [{ n }] = await rows(`select octet_length($1::jsonb::text) as n`, [JSON.stringify(padded('').body)])
    const room = limit - Number(n)
    expect(room).toBeGreaterThan(1000)
    await become(A)
    expect(await outcome(() => send(padded('x'.repeat(room + 1))))).toBe('error 23514')
    expect(await dumpOwn()).toEqual([])
    await become(A)
    expect(await outcome(() => send(padded('x'.repeat(room))))).toBe('ok 1')
    await operator()
    expect(await rows(`select part, octet_length(body::text) as n from public.${TABLE}`)).toEqual([{ part, n: limit }])
  })

  it('AC-4201.1: 칸 한도는 그 칸 것이다 — report 한도(32,768)를 넘는 몸도 bit(131,072)로는 들어간다', async () => {
    const big = { v: 1, pad: 'x'.repeat(40_000) }
    await become(A)
    expect(await outcome(() => send({ ...rowOf('all', 'report', '2026-12-02'), body: big }))).toBe('error 23514')
    await become(A)
    expect(await outcome(() => send({ ...rowOf('q30d', 'bit', '2026-12-02'), body: big }))).toBe('ok 1')
  })

  it('AC-4201.1: span 글자(span::text)가 256바이트까지는 들어가고 257바이트면 23514로 막힌다', async () => {
    const padded = (pad: string) => ({ ...base, span: { ...(base.span as Row), pad } })
    await operator()
    const [{ n }] = await rows(`select octet_length($1::jsonb::text) as n`, [JSON.stringify(padded('').span)])
    const room = 256 - Number(n)
    expect(room).toBeGreaterThan(10)
    await become(A)
    expect(await outcome(() => send(padded('x'.repeat(room + 1))))).toBe('error 23514')
    expect(await dumpOwn()).toEqual([])
    await become(A)
    expect(await outcome(() => send(padded('x'.repeat(room))))).toBe('ok 1')
    await operator()
    expect(await rows(`select octet_length(span::text) as n from public.${TABLE}`)).toEqual([{ n: 256 }])
  })

  it.each(['period_key', 'part', 'as_of', 'span', 'sig', 'body'])('AC-4201.1: %s 칸을 비우면(SQL NULL) not null로 막힌다(23502)', async (column) => {
    await become(A)
    expect(await outcome(() => send({ ...base, [column]: null }))).toBe('error 23502')
    expect(await dumpOwn()).toEqual([])
  })
})

describe('AC-4201.2 권한(RLS · 표 · 칸)', SLOW, () => {
  it('AC-4201.2: RLS가 켜져 있고 anon·PUBLIC 표 권한이 없으며 authenticated 표 권한은 읽기뿐이다(지우기·비우기 없음)', async () => {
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

  it('AC-4201.2: 칸 권한 — authenticated는 모든 칸 읽기와 여섯 칸(period_key·part·as_of·span·sig·body) 넣기·고치기만, hospital_id·updated_at 쓰기는 없고 anon은 아무것도 없다', async () => {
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

  it("AC-4201.2: 정책은 '내 병원 통째 저장본 읽기·넣기·고치기', '관리자 보는 의원 읽기', restrictive '보는 중에는 그 의원만 · 쓰기 없음'뿐이다(지우기 정책 없음)", () => {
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

describe('AC-4201.2 원장 내 병원 줄 넣기·읽기·고치기 · 지우기 없음', SLOW, () => {
  it.each([
    ['hospital_id', { ...rowOf('q30d', 'bit', '2026-12-02'), hospital_id: HA }],
    ['updated_at', { ...rowOf('q30d', 'bit', '2026-12-02'), updated_at: AT }],
  ])('AC-4201.2: %s 칸을 보내 넣으면 칸 권한 없음(42501)이다', async (_column, row) => {
    await become(A)
    expect(await outcome(() => send(row))).toBe('error 42501')
    expect(await dumpOwn()).toEqual([])
  })

  it.each(['hospital_id', 'updated_at'])('AC-4201.2: %s 칸 고치기는 원장에게도 권한 없음(42501)이다', async (column) => {
    await seedSnapshots()
    const beforeRows = await dumpOwn()
    await become(A)
    expect(await outcome(() => db.query(`update public.${TABLE} set ${column} = ${column}`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(beforeRows)
  })

  it('AC-4201.2: 원장은 PostgREST upsert(hospital_id,period_key,part)로 한 열쇠의 칸 셋을 한 번에 넣고, 다시 보내면 고친다(다른 병원 같은 열쇠는 그대로)', async () => {
    await seedSnapshots()
    await become(A)
    expect(await outcome(() => upsert([rowOf('m11', 'bit', '2026-11-30'), rowOf('m11', 'split', '2026-11-30'), rowOf('m11', 'rx', '2026-11-30')]))).toBe(
      'ok 3',
    )
    await become(A)
    expect(await outcome(() => upsert([rowOf('q30d', 'bit', '2026-12-03', { n: 7 }), rowOf('all', 'report', '2026-12-02')]))).toBe('ok 2')
    const saved = await savedOf(HA)
    expect(saved.map((r) => [r.period_key, r.part, r.as_of])).toEqual([
      ['all', 'report', '2026-12-02'],
      ['m11', 'bit', '2026-11-30'],
      ['m11', 'rx', '2026-11-30'],
      ['m11', 'split', '2026-11-30'],
      ['q30d', 'bit', '2026-12-03'],
    ])
    expect(saved[4]).toMatchObject({ ...rowOf('q30d', 'bit', '2026-12-03', { n: 7 }), fresh: true })
    expect((await dumpOwn()).filter((r) => r.hospital_id !== HA).map((r) => [LABEL[String(r.hospital_id)], r.period_key, r.part, r.as_of])).toEqual(
      expect.arrayContaining([
        ['B', 'q30d', 'bit', '2026-12-02'],
        ['C', 'q30d', 'bit', '2026-12-02'],
        ['R', 'q30d', 'bit', '2026-12-02'],
      ]),
    )
  })

  it('AC-4201.2: 원장은 자기 병원 줄만 보고, 데스크·승인 대기·거절·병원 없음은 자기 병원 줄이 있어도 한 줄도 못 본다', async () => {
    await seedSnapshots()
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

  it('AC-4201.2: 다른 병원 원장은 남의 병원 줄을 고치지 못한다(0줄)', async () => {
    await seedSnapshots()
    const beforeRows = await dumpOwn()
    await become(F)
    expect(await outcome(() => db.query(`update public.${TABLE} set as_of = as_of, body = body`))).toBe('ok 0')
    expect(await dumpOwn()).toEqual(beforeRows)
  })

  it('AC-4201.2: 지우기는 원장에게도 권한 없음(42501)이다', async () => {
    await seedSnapshots()
    const beforeRows = await dumpOwn()
    await become(A)
    expect(await outcome(() => db.query(`delete from public.${TABLE} where period_key = 'q30d'`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(beforeRows)
  })

  it.each([
    ['데스크', K],
    ['승인 대기 병원 데스크 메일', J],
    ['승인 대기 원장', C],
    ['거절된 원장', R],
    ['병원 없는 사용자', E],
  ])('AC-4201.2: %s은 넣기·upsert가 막히고(42501) 고치기는 0줄이다', async (_who, user) => {
    await seedSnapshots()
    const beforeRows = await dumpOwn()
    await become(user)
    expect(await outcome(() => send(rowOf('q7d', 'bit', '2026-12-02')))).toBe('error 42501')
    expect(await outcome(() => upsert(rowOf('q30d', 'bit', '2026-12-03')))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set as_of = as_of`))).toBe('ok 0')
    expect(await dumpOwn()).toEqual(beforeRows)
  })

  it('AC-4201.2: 로그인 안 한 사람(anon)은 읽기·넣기·고치기·지우기 모두 권한 없음(42501)이다', async () => {
    await seedSnapshots()
    const beforeRows = await dumpOwn()
    await becomeAnon()
    expect(await outcome(() => db.query(`select * from public.${TABLE}`))).toBe('error 42501')
    expect(await outcome(() => send(rowOf('q7d', 'bit', '2026-12-02')))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set as_of = as_of`))).toBe('error 42501')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(beforeRows)
  })
})

describe('AC-4201.3 관리자가 다른 의원을 보는 중(보기 ○ · 쓰기 없음)', SLOW, () => {
  it('AC-4201.3: 보는 중이면 보는 의원 줄만 보이고(내 줄은 숨김), 보는 중이 아니면 자기 줄만 보인다', async () => {
    await seedSnapshots()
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

  it('AC-4201.3: 보는 중에는 넣기·upsert가 막히고(42501) 고치기는 보는 의원 줄도 내 줄도 0줄이다(줄 그대로)', async () => {
    await seedSnapshots()
    const beforeRows = await dumpOwn()
    await become(A, VIEWING)
    expect(await outcome(() => send(rowOf('q7d', 'bit', '2026-12-02')))).toBe('error 42501')
    // 내 병원 줄과 겹치는 upsert · 새 열쇠 upsert 모두
    expect(await outcome(() => upsert(rowOf('q30d', 'bit', '2026-12-03')))).toBe('error 42501')
    expect(await outcome(() => upsert(rowOf('all', 'report', '2026-12-02')))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set as_of = as_of`))).toBe('ok 0')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(beforeRows)
    // 보기를 멈추면(머리 없음) 내 병원 줄을 다시 쓴다
    await become(A)
    expect(await outcome(() => upsert(rowOf('q30d', 'bit', '2026-12-03')))).toBe('ok 1')
  })

  it('AC-4201.3: 끝난 보기 열쇠·12시간 지난 열쇠로는 보는 중이 아니다(자기 줄만)', async () => {
    await seedSnapshots()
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

describe('AC-4201.4 새것 유지 트리거(같은 서명의 옛 자료는 새 자료를 못 덮음)', SLOW, () => {
  it('AC-4201.4: 트리거는 고치기 전 줄마다 하나(stats_snapshots_keep_newer), 트리거 함수는 정의자가 아니고 search_path 빔이며 누구도 실행 권한이 없다', () => {
    const mine = first.triggers.filter((t) => bare(t.tbl) === TABLE)
    expect(mine.map((t) => t.tgname)).toEqual([TRIGGER_FN])
    expect(squash(mine[0]?.def)).toMatch(
      /^CREATE TRIGGER stats_snapshots_keep_newer BEFORE UPDATE ON (public\.)?stats_snapshots FOR EACH ROW EXECUTE FUNCTION (public\.)?stats_snapshots_keep_newer\(\)$/,
    )
    const fn = fnOf(first, `${TRIGGER_FN}()`)
    expect(fn).toBeDefined()
    expect(fn).toMatchObject({ lang: 'plpgsql', definer: false, result: 'trigger', config: ['search_path=""'] })
    for (const role of ['anon', 'authenticated']) expect(aclHas(fn?.acl, role), role).toBe(false)
    expect(((fn?.acl as string[] | null) ?? []).some((item) => item.startsWith('='))).toBe(false)
  })

  // 옛 줄(운영자가 AT에 심음) → 원장 A가 같은 열쇠·칸을 upsert → 남는 줄: 'old'(옛 줄 그대로·시각 그대로) | 'new'(새 줄·시각 지금)
  const OLD = rowOf('q30d', 'bit', '2026-12-02')
  it.each([
    ['같은 서명 · as_of가 하루 이름(몸이 달라도)', 'old', rowOf('q30d', 'bit', '2026-12-01', { n: 9 })],
    ['같은 서명 · as_of가 한 달 이름(span·몸이 달라도)', 'old', rowOf('q30d', 'bit', '2026-11-02', { n: 9 })],
    ['같은 서명 · as_of가 같음(몸만 다름)', 'new', rowOf('q30d', 'bit', '2026-12-02', { n: 9 })],
    ['같은 서명 · as_of가 같음(같은 줄 다시)', 'new', OLD],
    ['같은 서명 · as_of가 늦음', 'new', rowOf('q30d', 'bit', '2026-12-03', { n: 9 })],
    ['서명이 다르면 as_of가 일러도', 'new', rowOf('q30d', 'bit', '2026-11-02', { sig: SIG2, n: 9 })],
    ['서명이 다르고 as_of가 같음', 'new', rowOf('q30d', 'bit', '2026-12-02', { sig: SIG2 })],
  ])('AC-4201.4: %s → %s 줄이 남는다', async (_what, kept, next) => {
    await put({ hospital_id: HA, ...OLD, updated_at: AT })
    await become(A)
    expect(await outcome(() => upsert(next))).toBe('ok 1')
    const [row] = await savedOf(HA)
    if (kept === 'old') {
      expect(row).toEqual({ ...OLD, updated_at: SAVED_AT, fresh: false })
    } else {
      expect(row).toMatchObject({ ...next, fresh: true })
      expect(row.updated_at).not.toBe(SAVED_AT)
    }
  })

  it('AC-4201.4: 그냥 고치기(update 문)에도 같다 — 옛 자료는 남지 않고, 같거나 새 자료는 시각과 함께 들어간다', async () => {
    await put({ hospital_id: HA, ...OLD, updated_at: AT })
    const older = rowOf('q30d', 'bit', '2026-11-25', { n: 5 })
    await become(A)
    await db.query(`update public.${TABLE} set as_of = $1::date, span = $2::jsonb, body = $3::jsonb where period_key = 'q30d' and part = 'bit'`, [
      older.as_of,
      JSON.stringify(older.span),
      JSON.stringify(older.body),
    ])
    expect((await savedOf(HA))[0]).toEqual({ ...OLD, updated_at: SAVED_AT, fresh: false })
    const newer = rowOf('q30d', 'bit', '2026-12-03', { n: 6 })
    await become(A)
    await db.query(`update public.${TABLE} set as_of = $1::date, span = $2::jsonb, body = $3::jsonb where period_key = 'q30d' and part = 'bit'`, [
      newer.as_of,
      JSON.stringify(newer.span),
      JSON.stringify(newer.body),
    ])
    expect((await savedOf(HA))[0]).toMatchObject({ ...newer, fresh: true })
  })

  it('AC-4201.4: 여러 줄 upsert는 줄마다 따로 본다(옛 자료 줄만 그대로, 다른 줄은 바뀜)', async () => {
    await put({ hospital_id: HA, ...rowOf('q30d', 'bit', '2026-12-02'), updated_at: AT })
    await put({ hospital_id: HA, ...rowOf('q30d', 'split', '2026-12-01'), updated_at: AT })
    await become(A)
    expect(await outcome(() => upsert([rowOf('q30d', 'bit', '2026-12-01', { n: 3 }), rowOf('q30d', 'split', '2026-12-02', { n: 3 })]))).toBe('ok 2')
    const [bit, split] = await savedOf(HA)
    expect(bit).toEqual({ ...rowOf('q30d', 'bit', '2026-12-02'), updated_at: SAVED_AT, fresh: false })
    expect(split).toMatchObject({ ...rowOf('q30d', 'split', '2026-12-02', { n: 3 }), fresh: true })
  })
})

describe('AC-4201.5 데스크 함수 desk_snapshot_marks · desk_upsert_snapshots', SLOW, () => {
  it.each(DESK_FUNCTIONS)('AC-4201.5: 함수 %s 언어 %s · 정의자 %s · 변동성 %s · 답 %s, search_path 빔, authenticated만 부름(PUBLIC·anon 없음)', (fn, lang, definer, volatile, result) => {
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

  it('AC-4201.5: anon은 두 함수 어느 것도 부르지 못한다(42501)', async () => {
    await becomeAnon()
    await expect(deskMarks()).rejects.toMatchObject(DENIED)
    await becomeAnon()
    await expect(deskUpsert([rowOf('q30d', 'bit', '2026-12-02')])).rejects.toMatchObject(DENIED)
  })

  it('AC-4201.5: 표시는 데스크 병원 줄마다 period_key · part · as_of · sig · span · updated_at만, period_key·part 차례다(몸 없음)', async () => {
    for (const [key, part, asOf] of [
      ['q7d', 'bit', '2026-12-02'],
      ['all', 'report', '2026-12-02'],
      ['m11', 'split', '2026-11-30'],
      ['m11', 'bit', '2026-11-30'],
      ['q12m', 'rx', '2026-11-30'],
      ['all', 'wide', '2026-11-30'],
    ]) {
      await put({ hospital_id: HA, ...rowOf(key, part, asOf, { sig: part === 'rx' ? SIG2 : SIG1 }), updated_at: AT })
    }
    await put({ hospital_id: HB, ...rowOf('q30d', 'bit', '2026-12-02') })
    const mark = (key: string, part: string, asOf: string, sig = SIG1) => ({ period_key: key, part, as_of: asOf, sig, span: spanOf(key, asOf), updated_at: SAVED_AT })
    await become(K)
    expect(await deskMarks()).toEqual([
      mark('all', 'report', '2026-12-02'),
      mark('all', 'wide', '2026-11-30'),
      mark('m11', 'bit', '2026-11-30'),
      mark('m11', 'split', '2026-11-30'),
      mark('q12m', 'rx', '2026-11-30', SIG2),
      mark('q7d', 'bit', '2026-12-02'),
    ])
    await become(K)
    const answers = await rows(`select * from public.${DESK_MARKS}()`)
    expect(answers).toHaveLength(6)
    for (const row of answers) expect(Object.keys(row).sort()).toEqual(['as_of', 'part', 'period_key', 'sig', 'span', 'updated_at'])
    const all = JSON.stringify(answers)
    for (const word of ['가짜원장', 'doctors', 'checks', 'amount', '15000', '"v"']) expect(all, word).not.toContain(word)
  })

  it('AC-4201.5: 데스크 병원에 줄이 없으면 표시는 빈 목록이다', async () => {
    await put({ hospital_id: HB, ...rowOf('q30d', 'bit', '2026-12-02') })
    await become(K)
    expect(await deskMarks()).toEqual([])
  })

  it('AC-4201.5: upsert는 데스크 병원 줄로 넣고 다시 부르면 고친다 — 줄의 hospital_id·updated_at 열쇠는 쓰지 않는다(HB 줄은 그대로)', async () => {
    await put({ hospital_id: HB, ...rowOf('q30d', 'bit', '2026-12-01'), updated_at: AT })
    const keepB = await savedOf(HB)
    await become(K)
    await deskUpsert([
      { ...rowOf('q30d', 'bit', '2026-12-02'), hospital_id: HB, updated_at: AT },
      { ...rowOf('q30d', 'split', '2026-12-02'), hospital_id: HB },
      rowOf('q30d', 'rx', '2026-12-02'),
    ])
    let saved = await savedOf(HA)
    expect(saved).toEqual([
      { ...rowOf('q30d', 'bit', '2026-12-02'), updated_at: expect.any(String), fresh: true },
      { ...rowOf('q30d', 'rx', '2026-12-02'), updated_at: expect.any(String), fresh: true },
      { ...rowOf('q30d', 'split', '2026-12-02'), updated_at: expect.any(String), fresh: true },
    ])
    await become(K)
    await deskUpsert([rowOf('q30d', 'bit', '2026-12-03', { n: 8 })])
    saved = await savedOf(HA)
    expect(saved.map((r) => [r.period_key, r.part, r.as_of])).toEqual([
      ['q30d', 'bit', '2026-12-03'],
      ['q30d', 'rx', '2026-12-02'],
      ['q30d', 'split', '2026-12-02'],
    ])
    expect(saved[0].body).toEqual(bodyOf(8))
    expect(await savedOf(HB)).toEqual(keepB)
    // 데스크는 쓴 뒤에도 표를 바로 읽지 못한다(0줄)
    await become(K)
    expect(await labels()).toEqual([])
  })

  it('AC-4201.5: 데스크 upsert에도 새것 유지 트리거가 걸린다(같은 서명의 옛 자료는 옛 줄·시각 그대로)', async () => {
    await put({ hospital_id: HA, ...rowOf('q30d', 'bit', '2026-12-02'), updated_at: AT })
    await become(K)
    await deskUpsert([rowOf('q30d', 'bit', '2026-12-01', { n: 9 }), rowOf('q7d', 'bit', '2026-12-02')])
    const [q30d, q7d] = await savedOf(HA)
    expect(q30d).toEqual({ ...rowOf('q30d', 'bit', '2026-12-02'), updated_at: SAVED_AT, fresh: false })
    expect(q7d).toMatchObject({ ...rowOf('q7d', 'bit', '2026-12-02'), fresh: true })
  })

  it('AC-4201.5: 표 제약이 그대로 걸린다 — 한 줄이라도 틀리면 오류이고(23514·23502) 아무것도 안 바뀐다', async () => {
    await put({ hospital_id: HA, ...rowOf('q30d', 'bit', '2026-12-01'), updated_at: AT })
    const keep = await dumpOwn()
    const good = rowOf('q30d', 'bit', '2026-12-02')
    const bads: [Row, { code: string }][] = [
      [{ ...good, period_key: 'q14d' }, CHECK],
      [{ ...good, period_key: 'all' }, CHECK],
      [{ ...good, part: 'month' }, CHECK],
      [{ ...good, as_of: '2019-12-31' }, CHECK],
      [{ ...good, sig: 'S0123456789abcdef' }, CHECK],
      [{ ...good, span: [1] }, CHECK],
      [{ ...good, span: { pad: 'x'.repeat(300) } }, CHECK],
      [{ ...good, body: { ...(good.body as Row), v: 2 } }, CHECK],
      [{ ...good, body: { v: 1, pad: 'x'.repeat(140_000) } }, CHECK],
      [{ ...good, body: undefined }, { code: '23502' }],
    ]
    for (const [bad, error] of bads) {
      await become(K)
      await expect(deskUpsert([good, bad]), JSON.stringify(bad).slice(0, 80)).rejects.toMatchObject(error)
      expect(await dumpOwn()).toEqual(keep)
    }
  })

  it('AC-4201.5: 줄 목록이 null·배열 아님이면 22023이고, 빈 배열은 아무것도 하지 않는다', async () => {
    for (const list of [null, {}, 'rows', 3, true]) {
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
  ])('AC-4201.5: %s가 부르면 42501이다(인자가 틀려도 이것이 먼저)', async (_label, user) => {
    await put({ hospital_id: HA, ...rowOf('q30d', 'bit', '2026-12-02') })
    const keep = await dumpOwn()
    await become(user)
    await expect(deskMarks()).rejects.toMatchObject(DENIED)
    await become(user)
    await expect(deskUpsert([rowOf('q7d', 'bit', '2026-12-02')])).rejects.toMatchObject(DENIED)
    await become(user)
    await expect(deskUpsert(null)).rejects.toMatchObject(DENIED)
    await become(user)
    await expect(deskUpsert({})).rejects.toMatchObject(DENIED)
    expect(await dumpOwn()).toEqual(keep)
  })

  it('AC-4201.5: 보는 중(요청 머리 x-ssk-view)인 관리자 데스크 X는 42501이고, 머리가 없거나 틀리면 HB 데스크 그대로다', async () => {
    await put({ hospital_id: HB, ...rowOf('q30d', 'bit', '2026-12-02'), updated_at: AT })
    const keep = await dumpOwn()
    for (const call of [() => deskMarks(), () => deskUpsert([rowOf('q7d', 'bit', '2026-12-02')]), () => deskUpsert(null)]) {
      await become(X, viewHeader(VIEW_KEY_X))
      await expect(call()).rejects.toMatchObject(DENIED)
    }
    expect(await dumpOwn()).toEqual(keep)
    await become(X, viewHeader('not-a-key'))
    expect((await deskMarks()).map((r) => [r.period_key, r.part])).toEqual([['q30d', 'bit']])
    await become(X)
    await deskUpsert([rowOf('q7d', 'bit', '2026-12-02')])
    expect((await savedOf(HB)).map((r) => [r.period_key, r.part])).toEqual([
      ['q30d', 'bit'],
      ['q7d', 'bit'],
    ])
    expect(await savedOf(HA)).toEqual([])
  })
})

describe('AC-4201.6 stats_doctor_lines 데스크 만든 줄 읽기', SLOW, () => {
  it("AC-4201.6: 만든 줄 표에 정책 '데스크 만든 줄 읽기'(읽기 · permissive · authenticated · my_desk_hospital_id())가 하나 더해지고 지금 정책 다섯은 그대로다", () => {
    const lines = first.policies.filter((p) => p.schemaname === 'public' && p.tablename === LINES)
    expect(lines.map((p) => p.policyname).sort()).toEqual([...LINES_OLD_POLICIES, LINES_DESK_POLICY].sort())
    const desk = lines.find((p) => p.policyname === LINES_DESK_POLICY)
    expect(desk).toMatchObject({ cmd: 'SELECT', permissive: 'PERMISSIVE', roles: ['authenticated'], with_check: null })
    expect(squash(desk?.qual)).toMatch(DESK_QUAL)
    // 지금 정책 다섯은 이 파일 전과 같다
    const old = (shape: Shape) => shape.policies.filter((p) => p.tablename === LINES && p.policyname !== LINES_DESK_POLICY)
    expect(old(first)).toEqual(old(before))
    expect(old(before)).toHaveLength(5)
  })

  it('AC-4201.6: 데스크는 데스크 병원 만든 줄을 읽고, 원장·보는 중 읽기는 그대로다', async () => {
    await seedLines()
    const seen: Record<string, string[]> = {}
    for (const [name, user, headers] of [
      ['K', K, null],
      ['J', J, null],
      ['X', X, null],
      ['X 보는 중', X, viewHeader(VIEW_KEY_X)],
      ['A', A, null],
      ['A 보는 중', A, VIEWING],
      ['F', F, null],
      ['C', C, null],
      ['E', E, null],
    ] as const) {
      await become(user, headers)
      seen[name] = await labels(LINES)
    }
    expect(seen).toEqual({ K: ['A'], J: [], X: ['B'], 'X 보는 중': ['A'], A: ['A'], 'A 보는 중': ['B'], F: ['F'], C: [], E: [] })
  })

  it('AC-4201.6: 데스크는 만든 줄을 넣지 못하고(42501) 지우기는 0줄이다(줄 그대로)', async () => {
    await seedLines()
    const keep = await dumpLines()
    await become(K)
    expect(await outcome(() => db.query(`insert into public.${LINES} (kind, name, codes) values ('dose', '가짜 양 줄', array['BB001'])`))).toBe('error 42501')
    await become(K)
    expect(await outcome(() => db.query(`delete from public.${LINES}`))).toBe('ok 0')
    expect(await dumpLines()).toEqual(keep)
  })
})

describe('AC-4201.7 두 번 돌려도 같음 · 이 표 밖은 안 바뀜', SLOW, () => {
  it('AC-4201.7: 두 번째 실행이 오류 없이 끝나고, 표·칸·제약·정책·권한·트리거·함수 모양과 줄이 첫 실행 뒤와 같다(이미 있던 줄·시각 그대로)', () => {
    expect(second).toEqual(first)
    expect(secondRows).toEqual(firstRows)
    expect(firstOwn).toHaveLength(2)
    expect(firstOwn.map(({ hospital_id, period_key, part, as_of, span, sig, body }) => ({ hospital_id, period_key, part, as_of, span, sig, body }))).toEqual([
      { hospital_id: HA, ...rowOf('q30d', 'bit', '2026-12-02') },
      { hospital_id: HB, ...rowOf('all', 'report', '2026-12-02', { n: 4 }) },
    ])
    expect(firstOwn[0].updated_at).toBe(SAVED_AT)
    expect(secondOwn).toEqual(firstOwn)
  })

  it('AC-4201.7: 이 파일 전에 있던 줄(병원·관리자·데스크·보기 줄)은 그대로다', () => {
    expect(firstRows).toEqual(preRows)
  })

  it('AC-4201.7: 새 표 stats_snapshots·새 함수 셋·만든 줄 데스크 정책 밖의 표·칸·제약·색인·트리거·정책·권한·함수는 하나도 바뀌지 않는다(C1 다시 만들기도 글자·권한 그대로)', () => {
    expect(withoutThis(first)).toEqual(withoutThis(before))
    expect(withoutThis(second)).toEqual(withoutThis(before))
    // 새 표·새 함수 셋·새 정책은 정말 생겼다(빈 파일로 이 시험만 통과하지 않게)
    expect(first.access.map((a) => a.relname)).toContain(TABLE)
    expect(before.access.map((a) => a.relname)).not.toContain(TABLE)
    const added = first.functions.map((f) => fnName(f.fn)).filter((name) => !before.functions.some((b) => fnName(b.fn) === name))
    expect(added.sort()).toEqual([...NEW_FUNCTION_NAMES].sort())
    expect(first.policies.filter(isNewPolicy)).toHaveLength(6)
    expect(before.policies.filter(isNewPolicy)).toHaveLength(0)
  })
})

// ── 내 병원 저장본 보기(stats-board REQ-10006 AC-10006.3, design.md '데이터 흐름' 3) ─────────────────
// 우리 병원 원장이 비트 PC가 아닌 곳(휴대폰·다른 PC)에서 통계 화면을 열면 앱이 readSnapshots(열쇠 목록 · 열쇠·칸 차례)로 저장본을 읽는다.
// 새 정책·SQL 없이 지금 정책 '내 병원 통째 저장본 읽기'로 자기 병원 줄만 받고 다른 병원 줄은 0줄임을 못 박는다.
// 운영 DB와 같게 migration 폴더의 **모든** 파일(이 파일 뒤에 붙은 것까지, 파일 이름 차례)을 돌린 DB를 따로 만들어 본다
describe('AC-10006.3 원장이 다른 PC에서 내 병원 저장본 읽기(지금 정책 그대로)', SLOW, () => {
  const ALL_NAMES = readdirSync(fileOf('./migrations/'))
    .filter((name) => name.endsWith('.sql'))
    .sort()
  // 앱이 고른 열쇠와 'all'을 읽는 문장 모양(src/lib/storage/snapshots.ts readSnapshots: in('period_key') · 열쇠·칸 차례)
  const KEYS = ['q30d', 'all']
  const appRead = () =>
    rows(`select hospital_id, period_key, part from public.${TABLE} where period_key = any($1::text[]) order by period_key, part`, [KEYS])
  const seen = async () => (await appRead()).map((r) => [LABEL[String(r.hospital_id)] ?? '?', r.period_key, r.part])
  // 저장본을 쓰는 원장은 셋(HA·HB·HF), 셋 다 같은 열쇠·칸 줄이 있다
  const OWNERS = [HA, HB, HF]
  async function seedOwners() {
    for (const h of OWNERS) {
      await put({ hospital_id: h, ...rowOf('q30d', 'bit', '2026-12-02') })
      await put({ hospital_id: h, ...rowOf('q30d', 'split', '2026-12-02') })
      await put({ hospital_id: h, ...rowOf('all', 'report', '2026-12-02') })
    }
  }
  let chained: PGlite // 이 describe 밖 시험이 쓰는 DB(지금 사슬 → 이 파일 두 번)
  let live: PGlite // migration 폴더 모든 파일
  let liveShape: Shape

  beforeAll(async () => {
    live = await PGlite.create()
    await migrate(live)
    for (const name of ALL_NAMES.filter((one) => one >= FILE_NAME)) await live.exec(read(`./migrations/${name}`))
    liveShape = await shapeOf(live)
    // 이 describe 안 시험(과 바깥 beforeEach의 resetData)은 live DB로 돈다
    chained = db
    db = live
  }, 300_000)

  afterAll(async () => {
    db = chained
    await live.close()
  })

  it("AC-10006.3: 모든 migration 뒤에도 stats_snapshots 읽기 정책은 지금 것 그대로다 — permissive 읽기는 '내 병원 통째 저장본 읽기'(my_hospital_id)와 '관리자 보는 의원 읽기' 둘, restrictive는 '보는 중에는 그 의원만 · 쓰기 없음' 하나다(새 정책 없음)", () => {
    const mine = liveShape.policies.filter((p) => p.schemaname === 'public' && p.tablename === TABLE)
    const reading = mine.filter((p) => p.cmd === 'SELECT' || p.cmd === 'ALL')
    expect(reading.map((p) => p.policyname).sort()).toEqual([OWN_POLICIES[0], VIEW_POLICY, GUARD_POLICY].sort())
    const byName = (name: string) => reading.find((p) => p.policyname === name)
    expect(byName(OWN_POLICIES[0])).toMatchObject({ cmd: 'SELECT', permissive: 'PERMISSIVE', roles: ['authenticated'], with_check: null })
    expect(squash(byName(OWN_POLICIES[0])?.qual)).toMatch(MINE_QUAL)
    expect(byName(VIEW_POLICY)).toMatchObject({ cmd: 'SELECT', permissive: 'PERMISSIVE', roles: ['authenticated'], with_check: null })
    expect(squash(byName(VIEW_POLICY)?.qual)).toMatch(VIEW_QUAL)
    expect(byName(GUARD_POLICY)).toMatchObject({ cmd: 'ALL', permissive: 'RESTRICTIVE', roles: ['authenticated'] })
    expect(squash(byName(GUARD_POLICY)?.qual)).toMatch(GUARD_QUAL)
    // 이 파일이 만든 정책 모양과 글자 그대로다(뒤 migration이 고치지 않았다)
    const ofTable = (shape: Shape) => shape.policies.filter((p) => p.tablename === TABLE)
    expect(ofTable(liveShape)).toEqual(ofTable(first))
  })

  it('AC-10006.3: 승인된 원장이 앱 읽기 문장(고른 열쇠 · all)으로 읽으면 자기 병원 줄만 받고 다른 병원 줄은 0줄이다', async () => {
    await seedOwners()
    const got: Record<string, unknown[]> = {}
    for (const [name, user] of [
      ['A', A],
      ['B', B],
      ['F', F],
    ] as const) {
      await become(user)
      got[name] = await seen()
    }
    const own = (label: string) => [
      [label, 'all', 'report'],
      [label, 'q30d', 'bit'],
      [label, 'q30d', 'split'],
    ]
    expect(got).toEqual({ A: own('A'), B: own('B'), F: own('F') })
  })

  it('AC-10006.3: 원장이 다른 병원 id를 콕 집어 읽어도 0줄이고, 다른 병원 줄 수를 세어도 0이다', async () => {
    await seedOwners()
    await become(F)
    for (const other of [HA, HB]) {
      expect(await rows(`select period_key from public.${TABLE} where hospital_id = $1`, [other])).toEqual([])
      expect(await rows(`select count(*)::int as n from public.${TABLE} where hospital_id = $1`, [other])).toEqual([{ n: 0 }])
    }
    expect(await rows(`select count(*)::int as n from public.${TABLE} where hospital_id <> $1`, [HF])).toEqual([{ n: 0 }])
  })

  it('AC-10006.3: 저장본이 없는 병원 원장은 0줄이고(다른 병원 줄이 있어도), 데스크·승인 대기·거절·병원 없음은 표로 한 줄도 못 읽는다(지금 그대로 — 데스크는 통계 탭이 없다)', async () => {
    // HA·HB만 줄이 있다 — HF 원장은 빈 목록(화면은 '아직 저장된 숫자가 없어요')
    for (const h of [HA, HB]) await put({ hospital_id: h, ...rowOf('q30d', 'bit', '2026-12-02') })
    const got: Record<string, unknown[]> = {}
    for (const [name, user] of [
      ['F', F],
      ['K', K],
      ['J', J],
      ['C', C],
      ['R', R],
      ['E', E],
    ] as const) {
      await become(user)
      got[name] = await seen()
    }
    expect(got).toEqual({ F: [], K: [], J: [], C: [], R: [], E: [] })
  })

  it('AC-10006.3: 원장 길은 읽기만 넓히지 않는다 — 다른 병원 줄 고치기는 0줄이고 지우기는 권한 없음(42501)이다(줄 그대로)', async () => {
    await seedOwners()
    const keep = await dumpOwn()
    await become(F)
    expect(await outcome(() => db.query(`update public.${TABLE} set as_of = as_of where hospital_id <> $1`, [HF]))).toBe('ok 0')
    await become(F)
    expect(await outcome(() => db.query(`delete from public.${TABLE} where hospital_id <> $1`, [HF]))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(keep)
  })
})
