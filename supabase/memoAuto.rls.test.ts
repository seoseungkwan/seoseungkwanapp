import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 청구메모 설정 저절로 맞추기 DB: 표 claim_memo_auto(병원마다 한 줄 — 칸 주인 · 바뀜 기록 · 막은 열쇠 · 다음에 넣을 것 · 물음 ·
// 잰 숫자 · 달마다 숫자)와 관리자 정의자 함수 둘 admin_save_memo_auto(p_phrases jsonb, p_auto jsonb) · admin_memo_auto_list()
// (spec memo-auto REQ-10709, design.md 9절, ADR-071).
// memoBook.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 운영자가 SQL Editor에 붙일 migration 파일을
// **지금 모든 migration**(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다. 실제 Supabase에는 붙지 않는다.
// Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 내고, 보는 중 요청 머리(PostgREST의 request.headers)는 set_config로 흉내 낸다.
// 병원·사람·메일·문구·틀 글·코드·숫자는 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261210100000_memo_auto.sql'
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
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크(병원 줄 없음)
const J = '00000000-0000-4000-8000-0000000000c9' // 승인 대기 병원 HC의 데스크 메일(대기라 데스크 아님)
const X = '00000000-0000-4000-8000-0000000000b9' // 관리자이면서 HB의 데스크(병원 줄 없음) — HA를 보는 중 시험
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

// ── 이 파일이 더하는 것(design.md 9절) ─────────────────────────────────
const TABLE = 'claim_memo_auto'
const SETTINGS = 'claim_hospital_settings'
const SAVE_FN = 'admin_save_memo_auto'
const LIST_FN = 'admin_memo_auto_list'
const NEW_FNS = [SAVE_FN, LIST_FN]
const OWN_POLICY = '승인된 내 병원 줄만'
const VIEW_POLICY = '관리자 보는 의원 읽기'
const GUARD_POLICY = '보는 중에는 그 의원만 · 쓰기 없음'
const TRIGGER = 'claim_memo_auto_touch'
const COLUMNS = ['hospital_id', 'auto_on', 'origin', 'changes', 'blocked', 'pending', 'asks', 'last_eval', 'months', 'updated_at']
const WRITE_COLUMNS = ['auto_on', 'origin', 'changes', 'blocked', 'pending', 'asks', 'last_eval', 'months']
const JSON_COLUMNS = ['origin', 'changes', 'blocked', 'pending', 'asks', 'last_eval', 'months']
const MY_HOSPITAL = expect.stringMatching(/^(public\.)?my_hospital_id\(\)$/)

// 정책 글자(빈칸을 하나로 줄여 견줌, memoBook.rls.test.ts와 같다)
const MINE_QUAL = /^\(hospital_id = \( SELECT (public\.)?my_hospital_id\(\) AS my_hospital_id\)\)$/
const VIEW_QUAL = /^\(hospital_id = \( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\)\)$/
const GUARD_QUAL =
  /^\(\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\) OR \(hospital_id = \( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\)\)\)$/
const GUARD_CHECK = /^\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\)$/

// ── 심는 값(모두 지어낸 것) ─────────────────────────────────────────────
const AT = '2026-11-20T01:00:00.000Z' // 옛 저장 시각(운영자가 심음)

/** 바뀜 한 줄(Change 모양 — 모양 검사는 앱 한 곳, DB는 배열인지 · 크기만 본다) */
const changeOf = (id: string, at: string, more: Row = {}): Row => ({
  id,
  at,
  who: 'auto',
  kind: 'line',
  label: '처방 문구',
  what: 'ZZ001 가짜시술',
  before: '{좌우} 가짜 문구',
  after: '{좌우} 새 가짜 문구',
  n: 6,
  of: 8,
  p: 3,
  edits: [{ path: '/CODEMAP/ZZ001/memo', before: '{좌우} 가짜 문구', after: '{좌우} 새 가짜 문구' }],
  ...more,
})
/** 물음 한 줄(Ask 모양) */
const askOf = (id: string, more: Row = {}): Row => ({
  id,
  at: '2026-12-01',
  kind: 'split',
  key: 'split:/TPL/byProc/ZZ',
  label: '처방 문구',
  what: 'ZZ001 가짜시술',
  a: { text: 'Rt knee', n: 12, edits: [] },
  b: { text: 'knee Rt', n: 9, edits: [] },
  of: 21,
  ...more,
})
const LAST_EVAL = { at: '2026-12-01', from: '2026-11-01', to: '2026-11-30', visits: 120, same: 90, first: null, warns: [] }
const MONTHS = { '2026-11': { v: 120, e: 30 } }
/** 보내는 줄(저장소 insert 몸통 모양): 여덟 칸 */
const rowOf = (more: Row = {}): Row => ({
  auto_on: true,
  origin: { '/CODEMAP/ZZ001/memo': { who: 'auto', v: '0a1b2c3d' } },
  changes: [changeOf('c00000001', '2026-11-20')],
  blocked: ['/CODEMAP/ZZ001/memo#0a1b2c3d'],
  pending: [],
  asks: [askOf('a00000001')],
  last_eval: LAST_EVAL,
  months: MONTHS,
  ...more,
})
/** 줄이 막 생겼을 때의 일곱 칸(DB 기본값) */
const EMPTY = { auto_on: true, origin: {}, changes: [], blocked: [], pending: [], asks: [], last_eval: null, months: {} }

// 병원 문구(phrases)·상병 연결표(dx_links) — 모양은 앱이 정한다. DB는 객체인지만 본다
const PHRASES_OLD = { codes: { ZZ001: { memo: '옛 가짜 문구' } }, learn: true }
const PHRASES_NEW = { codes: { ZZ001: { memo: '새 가짜 문구' }, ZZ002: { memo: '더한 가짜 문구' } }, learn: false }
const DX_LINKS = [{ dx: 'Z00', codes: ['ZZ001'] }]

let db: PGlite // 지금 사슬 → 이 파일 → 이 파일
type Shape = Awaited<ReturnType<typeof shapeOf>>
type Old = Awaited<ReturnType<typeof dumpOld>>
let before: Shape
let first: Shape
let second: Shape
let preRows: Old
let firstRows: Old
let secondRows: Old
let ownerRows: Row[] // 첫 실행 바로 뒤(주 관리자 병원 끈 줄)
let firstOwn: Row[] // 두 번째 실행 바로 전
let secondOwn: Row[] // 두 번째 실행 뒤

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

/** 지금 역할로 supabase-js의 CAS 고치기(update(칸).eq('hospital_id', id).eq('updated_at', 읽은 값).select('hospital_id')) */
function casUpdate(hospital: string, readAt: unknown, row: Row) {
  const keys = Object.keys(row)
  const set = keys.map((c) => `${c} = r.${c}`).join(', ')
  return db.query<Row>(
    `update public.${TABLE} t set ${set} from json_populate_record(null::public.${TABLE}, $1::json) r
      where t.hospital_id = $2 and t.updated_at = $3::timestamptz returning t.hospital_id`,
    [JSON.stringify(row), hospital, readAt],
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

/** 운영자가 병원마다 기록 한 줄씩(HA·HB·HC·HR — HF는 없음) */
async function seedRows() {
  for (const h of [HA, HB, HC, HR]) await put({ hospital_id: h, ...rowOf() })
}

/** 지금 역할로 그 표의 줄이 어느 병원 것인지(병원 글자, 줄마다) */
async function labels() {
  return (await rows(`select hospital_id from public.${TABLE}`)).map((r) => LABEL[String(r.hospital_id)] ?? '?').sort()
}

/** 운영자 눈으로 본 claim_memo_auto 줄 전부(병원 차례, 시각은 글자) */
async function dumpOwn() {
  await operator()
  return rows(
    `select hospital_id, auto_on, origin, changes, blocked, pending, asks, last_eval, months, ${UTC_TEXT} as updated_at,
            updated_at > now() - interval '1 minute' as fresh
       from public.${TABLE} order by hospital_id`,
  )
}

/** 운영자가 병원 문구 줄 하나(updated_at은 at으로) */
async function putSettings(hospital: string, phrases: unknown, dx: unknown, mode: string | null, at = AT) {
  await operator()
  await db.query(
    `insert into public.${SETTINGS} (hospital_id, phrases, dx_links, input_mode, updated_at) values ($1, $2::jsonb, $3::jsonb, $4, $5::timestamptz)`,
    [hospital, JSON.stringify(phrases), JSON.stringify(dx), mode, at],
  )
}

/** 운영자 눈으로 본 병원 문구 줄 전부(병원 차례). fresh = updated_at이 1분 안 */
async function settingsRows() {
  await operator()
  return rows(
    `select hospital_id, phrases, dx_links, input_mode, ${UTC_TEXT} as updated_at, updated_at > now() - interval '1 minute' as fresh
       from public.${SETTINGS} order by hospital_id`,
  )
}

/** 병원 문구 줄 + 기록 줄 전부(아무것도 쓰지 않았는지 볼 때) */
async function everything() {
  return { settings: await settingsRows(), own: await dumpOwn() }
}

/** 이 파일 전에도 있던 줄(운영자) — 이미 있던 줄이 그대로인지 */
async function dumpOld() {
  await operator()
  return {
    hospitals: await rows(`select id, owner_id, status from public.hospitals order by 1`),
    admins: await rows(`select user_id, is_owner from public.admins order by 1`),
    members: await rows(`select hospital_id, email from public.hospital_members order by 1, 2`),
    views: await rows(`select id, user_id, hospital_id, ended_at from public.admin_views order by 1`),
    settings: await rows(`select hospital_id, phrases, dx_links, input_mode, ${UTC_TEXT} as updated_at from public.${SETTINGS} order by 1`),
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

/** 이 파일이 더한 것(표 claim_memo_auto와 그 칸·제약·권한·색인·정책·트리거, 새 함수 둘)을 뺀 모양 */
function withoutThis(shape: Shape): Shape {
  return {
    columns: shape.columns.filter((c) => c.table_name !== TABLE),
    constraints: shape.constraints.filter((c) => bare(c.tbl) !== TABLE),
    access: shape.access.filter((a) => a.relname !== TABLE),
    indexes: shape.indexes.filter((i) => i.tablename !== TABLE),
    policies: shape.policies.filter((p) => p.tablename !== TABLE),
    triggers: shape.triggers.filter((t) => bare(t.tbl) !== TABLE),
    functions: shape.functions.filter((f) => !NEW_FNS.includes(fnName(f.fn))),
  }
}

// 함수 부르기: 값(JSON으로 보냄, null = SQL NULL)
const asJson = (value: unknown) => (value === null ? null : JSON.stringify(value))
const saveAuto = (phrases: unknown, auto: unknown) => rows(`select public.${SAVE_FN}($1::jsonb, $2::jsonb)`, [asJson(phrases), asJson(auto)])
const listAuto = () => rows(`select * from public.${LIST_FN}()`)

/** 한국 이번 달 · 지난달 'YYYY-MM'(DB가 셈 — 함수와 같은 시계) */
async function koreaMonths() {
  await operator()
  const [row] = await rows(
    `select to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM') as this_month,
            to_char((now() at time zone 'Asia/Seoul') - interval '1 month', 'YYYY-MM') as last_month`,
  )
  return { thisMonth: String(row.this_month), lastMonth: String(row.last_month) }
}

beforeAll(async () => {
  db = await PGlite.create()
  await migrate(db)
  await resetData()
  // 주 관리자 = A(승인된 병원 HA 원장). 이 파일 전에 있던 병원 문구 줄(그대로 남아야 한다)
  await db.query('update public.admins set is_owner = true where user_id = $1', [A])
  await putSettings(HA, PHRASES_OLD, DX_LINKS, 'code')
  before = await shapeOf(db)
  preRows = await dumpOld()
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  firstRows = await dumpOld()
  ownerRows = await dumpOwn().catch(() => [])
  // 두 번째 실행이 지우거나 바꾸지 않는지 볼 줄: 원장님이 켠 HA 줄(옛 시각) · HB 줄. 파일이 아직 없으면 표가 없다 — 빈 목록으로 두어 그 시험만 실패하게
  await operator()
  await db.query(`delete from public.${TABLE} where hospital_id = $1`, [HA]).catch(() => undefined)
  await put({ hospital_id: HA, ...rowOf({ auto_on: true }), updated_at: AT }).catch(() => undefined)
  await put({ hospital_id: HB, ...rowOf({ auto_on: false, last_eval: null }) }).catch(() => undefined)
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

describe('AC-10709.1 파일 · 사슬 · 두 번 붙여도 되는 문장', SLOW, () => {
  it('AC-10709.1: 시험 사슬은 이 파일보다 앞인 migration 모두이고, 이 파일이 있으며 줄 끝이 LF이고 머리 주석에 무엇·실행·먼저·두 번·관문·명세 번호가 있다', () => {
    for (const name of [
      '20261028000000_auth.sql',
      '20261030000000_precheck_settings.sql',
      '20261122000000_multi_admin.sql',
      '20261124000000_admin_view.sql',
      '20261208100000_memo_book.sql',
    ]) {
      expect(CHAIN_NAMES).toContain(name)
    }
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    expect(MIGRATION.endsWith('\n')).toBe(true)
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      TABLE,
      SAVE_FN,
      LIST_FN,
      'memo-auto',
      'REQ-10709',
      'ADR-071',
      '운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '20261028000000_auth.sql',
      '20261030000000_precheck_settings.sql',
      '20261122000000_multi_admin.sql',
      '20261124000000_admin_view.sql',
      '두 번 붙여 넣어도 그대로다',
      '이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      '이름·차트번호·진료 날짜',
      '주 관리자',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-10709.1: 두 번 돌려도 되는 문장만 쓴다(표는 if not exists, 정책·트리거는 지우고 다시, 함수는 바꿔 쓰기, 넣기는 주 관리자 줄 하나 on conflict do nothing) · 다른 표는 건드리지 않는다', () => {
    const count = (pattern: RegExp) => (TOP.match(pattern) ?? []).length
    expect(count(/create\s+table\s+if\s+not\s+exists\s+public\.claim_memo_auto\b/gi)).toBe(1)
    expect(TOP).not.toMatch(/create\s+table\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+(unique\s+)?index\b/i)
    expect(TOP).not.toMatch(/\bdo\s+''/i)
    expect(TOP).not.toMatch(/add\s+(column|constraint)\b/i)
    expect(TOP).not.toMatch(/^\s*(drop\s+(?!(policy|trigger)\s+if\s+exists)|truncate|delete|update)\b/im)
    expect(TOP).not.toMatch(/alter\s+default\s+privileges/i)
    expect(TOP).not.toMatch(/\bsequence\b/i)
    // 넣기는 하나: 주 관리자 병원 줄(이미 있으면 그대로)
    const inserts = [...TOP.matchAll(/^\s*insert\s+into\s+(\S+)[^;]*;/gim)]
    expect(inserts.map(([, target]) => target)).toEqual(['public.claim_memo_auto'])
    expect(squash(inserts[0]?.[0])).toMatch(/on conflict \(hospital_id\) do nothing;$/i)
    expect(squash(inserts[0]?.[0])).toMatch(/\bis_owner\b/)
    // 트리거는 하나(지금 함수 touch_updated_at), 만들기 전에 늘 같은 이름을 지운다
    const triggers = [...TOP.matchAll(/create\s+trigger\s+(\S+)\s+before\s+update\s+on\s+(\S+)/gi)]
    expect(triggers.map(([, name, table]) => [name, table])).toEqual([[TRIGGER, 'public.claim_memo_auto']])
    expect(count(/create\s+(or\s+replace\s+)?(constraint\s+)?trigger\b/gi)).toBe(1)
    const dropTrigger = TOP.search(/drop\s+trigger\s+if\s+exists\s+claim_memo_auto_touch\s+on\s+public\.claim_memo_auto\s*;/i)
    expect(dropTrigger).toBeGreaterThan(-1)
    expect(TOP.search(/create\s+trigger\b/i)).toBeGreaterThan(dropTrigger)
    // 함수는 새 함수 둘만, 바꿔 쓰기(create or replace). my_hospital_id()·touch_updated_at()·admin_view_hospital_id()는 다시 만들지 않는다
    const made = [...TOP.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(\S+?)\(/gi)].map(([, fn]) => fn)
    expect(made).toEqual([`public.${SAVE_FN}`, `public.${LIST_FN}`])
    expect(count(/create\s+or\s+replace\s+function\b/gi)).toBe(2)
    expect(SQL).not.toMatch(/(alter|drop)\s+function\b/i)
    for (const [, target] of TOP.matchAll(/\bon\s+function\s+(\S+?)\(/gi)) expect([`public.${SAVE_FN}`, `public.${LIST_FN}`]).toContain(target)
    // 정책은 셋, 만들기 전에 늘 같은 이름을 지운다
    const policies = [...TOP.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+(\S+)/gi)]
    expect(policies.map(([, name]) => name).sort()).toEqual([OWN_POLICY, VIEW_POLICY, GUARD_POLICY].sort())
    for (const [, name, table] of policies) expect(TOP, `${table} ${name}`).toContain(`drop policy if exists "${name}" on ${table}`)
    // 고치는 표·권한·정책은 새 표뿐(병원 문구 표 claim_hospital_settings는 함수 안에서만 쓴다)
    for (const [, target] of TOP.matchAll(/^\s*alter\s+table\s+(\S+)/gim)) expect(target).toBe('public.claim_memo_auto')
    for (const [, target] of TOP.matchAll(/^\s*(?:revoke|grant)\s+[^;]*?\s+on\s+table\s+(\S+)/gim)) expect(target).toBe('public.claim_memo_auto')
    for (const [, , table] of policies) expect(table).toBe('public.claim_memo_auto')
    expect(TOP).not.toMatch(/claim_hospital_settings/i)
  })

  it('AC-10709.1 · AC-10709.5: RLS를 켜고, 표와 새 함수 둘 모두 기본 권한을 public·anon·authenticated에서 먼저 거둔 뒤 필요한 것만 준다', () => {
    expect(TOP).toMatch(/alter\s+table\s+public\.claim_memo_auto\s+enable\s+row\s+level\s+security\s*;/i)
    const revoke = TOP.search(/revoke\s+all\s+on\s+table\s+public\.claim_memo_auto\s+from\s+public\s*,\s*anon\s*,\s*authenticated\s*;/i)
    const grant = TOP.search(/\bgrant\s+[^;]*\bon\s+table\s+public\.claim_memo_auto\b/i)
    expect(revoke).toBeGreaterThan(-1)
    expect(grant).toBeGreaterThan(revoke)
    for (const signature of ['admin_save_memo_auto\\(\\s*jsonb\\s*,\\s*jsonb\\s*\\)', 'admin_memo_auto_list\\(\\s*\\)']) {
      const fnRevoke = TOP.search(new RegExp(`revoke\\s+all\\s+on\\s+function\\s+public\\.${signature}\\s+from\\s+public\\s*,\\s*anon\\s*,\\s*authenticated\\s*;`, 'i'))
      const fnGrant = TOP.search(new RegExp(`grant\\s+execute\\s+on\\s+function\\s+public\\.${signature}\\s+to\\s+authenticated\\s*;`, 'i'))
      expect(fnRevoke, signature).toBeGreaterThan(-1)
      expect(fnGrant, signature).toBeGreaterThan(fnRevoke)
    }
  })
})

describe('AC-10709.1 표 모양 · 기본값', SLOW, () => {
  it('AC-10709.1: 칸은 hospital_id(기본 내 병원)·auto_on(기본 참)·origin·changes·blocked·pending·asks·last_eval·months(jsonb)·updated_at(기본 지금)뿐이다(이름·차트번호 칸 없음)', () => {
    expect(
      first.columns
        .filter((c) => c.table_name === TABLE)
        .map((c) => [c.column_name, c.data_type, c.udt_name, c.is_nullable, c.column_default, c.is_identity, c.identity_generation]),
    ).toEqual([
      ['hospital_id', 'uuid', 'uuid', 'NO', MY_HOSPITAL, 'NO', null],
      ['auto_on', 'boolean', 'bool', 'NO', 'true', 'NO', null],
      ['origin', 'jsonb', 'jsonb', 'NO', "'{}'::jsonb", 'NO', null],
      ['changes', 'jsonb', 'jsonb', 'NO', "'[]'::jsonb", 'NO', null],
      ['blocked', 'jsonb', 'jsonb', 'NO', "'[]'::jsonb", 'NO', null],
      ['pending', 'jsonb', 'jsonb', 'NO', "'[]'::jsonb", 'NO', null],
      ['asks', 'jsonb', 'jsonb', 'NO', "'[]'::jsonb", 'NO', null],
      ['last_eval', 'jsonb', 'jsonb', 'YES', null, 'NO', null],
      ['months', 'jsonb', 'jsonb', 'NO', "'{}'::jsonb", 'NO', null],
      ['updated_at', 'timestamp with time zone', 'timestamptz', 'NO', 'now()', 'NO', null],
    ])
  })

  it('AC-10709.1: 제약은 기본 키·병원 바깥 키(지우면 같이)·칸마다 jsonb 종류 검사·일곱 칸 바이트 합 1,000,000 검사이고, 색인은 기본 키뿐이다', () => {
    // PG18은 not null도 pg_constraint에 따로 적는다 → 기본 키·바깥 키·검사만 본다
    const mine = first.constraints.filter((c) => bare(c.tbl) === TABLE && !/^NOT NULL /.test(String(c.def)))
    const byName = Object.fromEntries(mine.map((c) => [String(c.conname), squash(c.def)]))
    expect(Object.keys(byName).sort()).toEqual(
      [
        'claim_memo_auto_pkey',
        'claim_memo_auto_hospital_id_fkey',
        'claim_memo_auto_origin_check',
        'claim_memo_auto_changes_check',
        'claim_memo_auto_blocked_check',
        'claim_memo_auto_pending_check',
        'claim_memo_auto_asks_check',
        'claim_memo_auto_last_eval_check',
        'claim_memo_auto_months_check',
        'claim_memo_auto_size_check',
      ].sort(),
    )
    expect(byName.claim_memo_auto_pkey).toBe('PRIMARY KEY (hospital_id)')
    expect(byName.claim_memo_auto_hospital_id_fkey).toMatch(/^FOREIGN KEY \(hospital_id\) REFERENCES (public\.)?hospitals\(id\) ON DELETE CASCADE$/)
    expect(byName.claim_memo_auto_origin_check).toMatch(/jsonb_typeof\(origin\) = 'object'/)
    for (const column of ['changes', 'blocked', 'pending', 'asks']) expect(byName[`claim_memo_auto_${column}_check`], column).toMatch(new RegExp(`jsonb_typeof\\(${column}\\) = 'array'`))
    expect(byName.claim_memo_auto_last_eval_check).toMatch(/last_eval IS NULL/)
    expect(byName.claim_memo_auto_last_eval_check).toMatch(/jsonb_typeof\(last_eval\) = 'object'/)
    expect(byName.claim_memo_auto_months_check).toMatch(/jsonb_typeof\(months\) = 'object'/)
    for (const column of JSON_COLUMNS.filter((c) => c !== 'last_eval')) {
      expect(byName.claim_memo_auto_size_check, column).toContain(`octet_length((${column})::text)`)
    }
    // last_eval 없음(SQL NULL)은 'null' 4바이트로 센다(design.md 9절)
    expect(byName.claim_memo_auto_size_check).toContain(`octet_length((COALESCE(last_eval, 'null'::jsonb))::text)`)
    expect(byName.claim_memo_auto_size_check).toMatch(/<= 1000000\)+$/)
    expect(first.indexes.filter((i) => i.tablename === TABLE).map((i) => i.indexname)).toEqual(['claim_memo_auto_pkey'])
  })

  it('AC-10709.1: 승인된 원장이 칸 없이 넣으면(default values) hospital_id = 내 병원 · 켬 · 빈 기록 · last_eval 없음 · updated_at = 지금이다', async () => {
    await become(A)
    expect(await outcome(() => db.query(`insert into public.${TABLE} default values`))).toBe('ok 1')
    expect(await dumpOwn()).toEqual([{ hospital_id: HA, ...EMPTY, updated_at: expect.any(String), fresh: true }])
  })

  it('AC-10709.1: 승인된 원장이 여덟 칸을 보내 넣으면 그대로 들어간다(hospital_id = 내 병원)', async () => {
    await become(A)
    expect(await outcome(() => send(rowOf()))).toBe('ok 1')
    await become(A)
    const [row] = await rows(`select hospital_id, auto_on, origin, changes, blocked, pending, asks, last_eval, months from public.${TABLE}`)
    expect(row).toEqual({ hospital_id: HA, ...rowOf() })
  })

  it('AC-10709.1: 병원 줄을 지우면 그 병원 기록도 지워진다(다른 병원 줄은 그대로)', async () => {
    await put({ hospital_id: HF, ...rowOf() })
    await put({ hospital_id: HB, ...rowOf() })
    await operator()
    await db.query(`delete from public.hospitals where id = $1`, [HF])
    expect((await dumpOwn()).map((r) => r.hospital_id)).toEqual([HB])
  })

  it('AC-10709.1: 병원마다 한 줄뿐이고(그냥 넣기는 23505), updated_at CAS 고치기는 읽은 시각일 때만 1줄 · 트리거가 updated_at을 지금으로 해 같은 옛 시각으로 다시 고치면 0줄이다', async () => {
    // 옛 줄은 운영자가 넣는다(트리거는 고치기에만 걸려 넣은 시각이 남는다)
    await put({ hospital_id: HA, ...rowOf(), updated_at: AT })
    expect((await dumpOwn())[0]).toMatchObject({ updated_at: AT, fresh: false })
    await become(A)
    expect(await outcome(() => send(rowOf({ auto_on: false })))).toBe('error 23505')
    expect((await dumpOwn())[0]).toMatchObject({ auto_on: true, updated_at: AT, fresh: false })
    await become(A)
    expect(await outcome(() => casUpdate(HA, AT, { auto_on: false, pending: [] }))).toBe('ok 1')
    const saved = await dumpOwn()
    expect(saved).toEqual([{ hospital_id: HA, ...rowOf({ auto_on: false, pending: [] }), updated_at: expect.any(String), fresh: true }])
    expect(saved[0].updated_at).not.toBe(AT)
    // 같은 옛 시각으로 다시(다른 PC가 먼저 고친 것처럼): 0줄, 줄 그대로
    await become(A)
    expect(await outcome(() => casUpdate(HA, AT, { auto_on: true }))).toBe('ok 0')
    expect(await dumpOwn()).toEqual(saved)
  })
})

describe('AC-10709.1 칸 제약(jsonb 종류 · 일곱 칸 1,000,000바이트 · not null)', SLOW, () => {
  it.each([
    ['last_eval 없음(SQL NULL)', rowOf({ last_eval: null })],
    ['빈 기록', { ...EMPTY }],
    ['꺼짐', rowOf({ auto_on: false })],
    ['기록에 다른 열쇠가 더 있음(모양 검사는 앱 한 곳)', rowOf({ origin: { '/x': { who: 'hand' }, more: [1, 2] }, months: { '2026-12': { v: 1, e: 0, more: true } } })],
    ['배열 칸 안이 아무 값(모양 검사는 앱 한 곳)', rowOf({ blocked: ['x', 1, null], pending: [{ id: 'p' }] })],
  ])('AC-10709.1: %s이면 들어간다', async (_what, row) => {
    await become(A)
    expect(await outcome(() => send(row))).toBe('ok 1')
    await become(A)
    expect(await rows(`select auto_on, origin, changes, blocked, pending, asks, last_eval, months from public.${TABLE}`)).toEqual([row])
  })

  it.each([
    ['origin이 배열', rowOf({ origin: [] })],
    ['origin이 글자', rowOf({ origin: 'x' })],
    ['changes가 객체', rowOf({ changes: {} })],
    ['changes가 숫자', rowOf({ changes: 1 })],
    ['blocked가 글자', rowOf({ blocked: 'x' })],
    ['pending이 객체', rowOf({ pending: {} })],
    ['asks가 참거짓', rowOf({ asks: true })],
    ['last_eval이 배열', rowOf({ last_eval: [] })],
    ['last_eval이 글자', rowOf({ last_eval: 'x' })],
    ['months가 배열', rowOf({ months: [] })],
    ['months가 숫자', rowOf({ months: 3 })],
  ])('AC-10709.1: %s이면 23514로 막힌다', async (_what, row) => {
    await become(A)
    expect(await outcome(() => send(row))).toBe('error 23514')
    expect(await dumpOwn()).toEqual([])
  })

  it.each(JSON_COLUMNS)('AC-10709.1: %s가 json null(SQL NULL이 아닌 jsonb null)이면 23514로 막힌다', async (column) => {
    await become(A)
    expect(await outcome(() => db.query(`insert into public.${TABLE} (${column}) values ('null'::jsonb)`))).toBe('error 23514')
    expect(await dumpOwn()).toEqual([])
  })

  it('AC-10709.1: 일곱 칸 글자(jsonb::text, last_eval 없음은 null 4바이트) 바이트 합이 1,000,000까지는 들어가고 1,000,001이면 23514로 막힌다', async () => {
    const padded = (pad: string): Row => ({ ...EMPTY, origin: { pad }, last_eval: null })
    await operator()
    const [{ n }] = await rows(
      `select octet_length(r.origin::text) + octet_length(r.changes::text) + octet_length(r.blocked::text) + octet_length(r.pending::text)
              + octet_length(r.asks::text) + octet_length(coalesce(r.last_eval, 'null'::jsonb)::text) + octet_length(r.months::text) as n
         from json_populate_record(null::public.${TABLE}, $1::json) r`,
      [JSON.stringify(padded(''))],
    )
    const room = 1_000_000 - Number(n)
    expect(room).toBeGreaterThan(999_000)
    await become(A)
    expect(await outcome(() => send(padded('x'.repeat(room + 1))))).toBe('error 23514')
    expect(await dumpOwn()).toEqual([])
    await become(A)
    expect(await outcome(() => send(padded('x'.repeat(room))))).toBe('ok 1')
    // 바이트 합은 여러 칸에 나눠도 같다: 넘치는 고치기도 막힌다
    await become(A)
    expect(await outcome(() => db.query(`update public.${TABLE} set changes = '["a"]'::jsonb`))).toBe('error 23514')
  })

  it.each(WRITE_COLUMNS.filter((c) => c !== 'last_eval'))('AC-10709.1: %s 칸을 비우면(SQL NULL) not null로 막힌다(23502)', async (column) => {
    await become(A)
    expect(await outcome(() => send({ ...rowOf(), [column]: null }))).toBe('error 23502')
    expect(await dumpOwn()).toEqual([])
  })
})

describe('AC-10709.1 권한(RLS · 표 · 칸 · 정책)', SLOW, () => {
  it('AC-10709.1: RLS가 켜져 있고 anon·PUBLIC 표 권한이 없으며 authenticated 표 권한은 읽기뿐이다(지우기·비우기 없음)', async () => {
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

  it('AC-10709.1: 칸 권한 — authenticated는 모든 칸 읽기와 여덟 칸 넣기·고치기만, hospital_id·updated_at 쓰기는 없고 anon은 아무것도 없다', async () => {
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

  it("AC-10709.1 · AC-10709.3: 정책은 '승인된 내 병원 줄만'(모두), '관리자 보는 의원 읽기'(읽기), restrictive '보는 중에는 그 의원만 · 쓰기 없음' 셋뿐이다", () => {
    const mine = first.policies.filter((p) => p.schemaname === 'public' && p.tablename === TABLE)
    expect(mine.map((p) => p.policyname).sort()).toEqual([OWN_POLICY, VIEW_POLICY, GUARD_POLICY].sort())
    const byName = (name: string) => mine.find((p) => p.policyname === name)
    expect(byName(OWN_POLICY)).toMatchObject({ cmd: 'ALL', permissive: 'PERMISSIVE', roles: ['authenticated'] })
    expect(squash(byName(OWN_POLICY)?.qual)).toMatch(MINE_QUAL)
    expect(squash(byName(OWN_POLICY)?.with_check)).toMatch(MINE_QUAL)
    expect(byName(VIEW_POLICY)).toMatchObject({ cmd: 'SELECT', permissive: 'PERMISSIVE', roles: ['authenticated'], with_check: null })
    expect(squash(byName(VIEW_POLICY)?.qual)).toMatch(VIEW_QUAL)
    expect(byName(GUARD_POLICY)).toMatchObject({ cmd: 'ALL', permissive: 'RESTRICTIVE', roles: ['authenticated'] })
    expect(squash(byName(GUARD_POLICY)?.qual)).toMatch(GUARD_QUAL)
    expect(squash(byName(GUARD_POLICY)?.with_check)).toMatch(GUARD_CHECK)
  })
})

describe('AC-10709.1 원장 내 병원 줄 읽기·쓰기 · 데스크·다른 병원 0줄 · 지우기 없음', SLOW, () => {
  it.each([
    ['hospital_id', { ...rowOf(), hospital_id: HA }],
    ['updated_at', { ...rowOf(), updated_at: AT }],
  ])('AC-10709.1: %s 칸을 보내 넣으면 칸 권한 없음(42501)이다', async (_column, row) => {
    await become(A)
    expect(await outcome(() => send(row))).toBe('error 42501')
    expect(await dumpOwn()).toEqual([])
  })

  it.each(['hospital_id', 'updated_at'])('AC-10709.1: %s 칸 고치기는 원장에게도 권한 없음(42501)이다', async (column) => {
    await seedRows()
    const keep = await dumpOwn()
    await become(A)
    expect(await outcome(() => db.query(`update public.${TABLE} set ${column} = ${column}`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(keep)
  })

  it('AC-10709.1: 원장은 자기 병원 줄을 고친다(다른 병원 줄은 그대로)', async () => {
    await seedRows()
    const keep = (await dumpOwn()).filter((r) => r.hospital_id !== HA)
    await become(A)
    expect(await outcome(() => db.query(`update public.${TABLE} set auto_on = false, pending = '[]'::jsonb`))).toBe('ok 1')
    const saved = await dumpOwn()
    expect(saved.filter((r) => r.hospital_id === HA)).toEqual([{ hospital_id: HA, ...rowOf({ auto_on: false }), updated_at: expect.any(String), fresh: true }])
    expect(saved.filter((r) => r.hospital_id !== HA)).toEqual(keep)
  })

  it('AC-10709.1: 원장은 자기 병원 줄만 보고, 데스크·승인 대기·거절·병원 없음은 자기 병원 줄이 있어도 한 줄도 못 본다', async () => {
    await seedRows()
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

  it('AC-10709.1: 다른 병원 원장은 남의 병원 줄을 고치지 못한다(0줄)', async () => {
    await seedRows()
    const keep = await dumpOwn()
    await become(F)
    expect(await outcome(() => db.query(`update public.${TABLE} set auto_on = auto_on, changes = changes`))).toBe('ok 0')
    expect(await dumpOwn()).toEqual(keep)
  })

  it('AC-10709.1: 지우기는 원장에게도 권한 없음(42501)이다', async () => {
    await seedRows()
    const keep = await dumpOwn()
    await become(A)
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(keep)
  })

  it.each([
    ['데스크', K],
    ['승인 대기 병원 데스크 메일', J],
    ['승인 대기 원장', C],
    ['거절된 원장', R],
    ['병원 없는 사용자', E],
  ])('AC-10709.1: %s은 넣기가 막히고(42501) 고치기는 0줄이다', async (_who, user) => {
    await seedRows()
    const keep = await dumpOwn()
    await become(user)
    expect(await outcome(() => send(rowOf()))).toBe('error 42501')
    expect(await outcome(() => db.query(`insert into public.${TABLE} default values`))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set auto_on = auto_on`))).toBe('ok 0')
    expect(await dumpOwn()).toEqual(keep)
  })

  it('AC-10709.1: 로그인 안 한 사람(anon)은 읽기·넣기·고치기·지우기 모두 권한 없음(42501)이다', async () => {
    await seedRows()
    const keep = await dumpOwn()
    await becomeAnon()
    expect(await outcome(() => db.query(`select * from public.${TABLE}`))).toBe('error 42501')
    expect(await outcome(() => send(rowOf()))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set auto_on = auto_on`))).toBe('error 42501')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(keep)
  })
})

describe('AC-10709.2 주 관리자 병원 줄은 끔(auto_on = false)으로 생기고, 있던 줄은 덮지 않는다', SLOW, () => {
  it('AC-10709.2: 첫 실행 뒤 주 관리자(A) 병원 HA 줄 하나만 끔 · 빈 기록으로 생긴다(관리자 X · 다른 병원은 줄 없음)', () => {
    expect(ownerRows).toEqual([{ hospital_id: HA, ...EMPTY, auto_on: false, updated_at: expect.any(String), fresh: true }])
  })

  it('AC-10709.2: 원장님이 켠 HA 줄(옛 시각) · 다른 병원 줄은 두 번째 실행 뒤에도 그대로다', () => {
    expect(firstOwn).toEqual([
      { hospital_id: HA, ...rowOf({ auto_on: true }), updated_at: AT, fresh: false },
      { hospital_id: HB, ...rowOf({ auto_on: false, last_eval: null }), updated_at: expect.any(String), fresh: true },
    ])
    expect(secondOwn).toEqual(firstOwn)
  })

  it('AC-10709.2: 다시 붙일 때 주 관리자 병원에 줄이 없으면 끈 줄을 만들고, 병원 없는 주 관리자면 아무 줄도 만들지 않는다', async () => {
    // 주 관리자 X(병원 줄 없음, HB 데스크): 줄 없음
    await operator()
    await db.query('update public.admins set is_owner = true where user_id = $1', [X])
    await db.exec(MIGRATION)
    expect(await dumpOwn()).toEqual([])
    // 주 관리자를 A로 바꿔 다시: HA 줄만 끔으로
    await operator()
    await db.query('update public.admins set is_owner = false where user_id = $1', [X])
    await db.query('update public.admins set is_owner = true where user_id = $1', [A])
    await put({ hospital_id: HB, ...rowOf({ auto_on: true }), updated_at: AT })
    await db.exec(MIGRATION)
    expect(await dumpOwn()).toEqual([
      { hospital_id: HA, ...EMPTY, auto_on: false, updated_at: expect.any(String), fresh: true },
      { hospital_id: HB, ...rowOf({ auto_on: true }), updated_at: AT, fresh: false },
    ])
  })
})

describe('AC-10709.3 관리자가 다른 의원을 보는 중(읽기 ○ · 쓰기 없음)', SLOW, () => {
  it('AC-10709.3: 보는 중이면 보는 의원 줄만 보이고(내 줄은 숨김), 보는 중이 아니면 자기 줄만 보인다', async () => {
    await seedRows()
    await become(A, VIEWING)
    expect(await labels()).toEqual(['B'])
    await become(A)
    expect(await labels()).toEqual(['A'])
    // 병원 없는 관리자 X가 HA를 보는 중이면 HA 줄
    await become(X, viewHeader(VIEW_KEY_X))
    expect(await labels()).toEqual(['A'])
    // 남의 열쇠를 머리에 실어도 보는 중이 아니다(B·E는 관리자가 아님)
    await become(B, VIEWING)
    expect(await labels()).toEqual(['B'])
    await become(E, VIEWING)
    expect(await labels()).toEqual([])
  })

  it('AC-10709.3: 보는 중에는 넣기가 막히고(42501) 고치기는 보는 의원 줄도 내 줄도 0줄, 지우기는 42501이다(줄 그대로)', async () => {
    await seedRows()
    const keep = await dumpOwn()
    await become(A, VIEWING)
    expect(await outcome(() => send(rowOf()))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set auto_on = false`))).toBe('ok 0')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(keep)
    // 보기를 멈추면(머리 없음) 내 병원 줄을 다시 쓴다
    await become(A)
    expect(await outcome(() => db.query(`update public.${TABLE} set auto_on = false`))).toBe('ok 1')
  })

  it('AC-10709.3: 내 병원 줄이 없어도 보는 중 넣기는 42501이다(보는 의원 이름으로도 내 이름으로도 생기지 않음)', async () => {
    await become(A, VIEWING)
    expect(await outcome(() => db.query(`insert into public.${TABLE} default values`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual([])
  })

  it('AC-10709.3: 끝난 보기 열쇠·12시간 지난 열쇠로는 보는 중이 아니다(자기 줄만)', async () => {
    await seedRows()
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

describe('AC-10709.4 보는 중 관리자 저장 admin_save_memo_auto(p_phrases jsonb, p_auto jsonb)', SLOW, () => {
  const NEW_AUTO = {
    auto_on: false,
    origin: { '/TPL/byProc/ZZ': { who: 'hand' } },
    changes: [changeOf('c00000009', '2026-12-10', { who: 'hand', via: 'admin' })],
    blocked: ['learn:0f0f0f0f'],
    pending: [],
    asks: [askOf('a00000009', { answer: 'a', answered: '2026-12-10' })],
  }

  it('AC-10709.4: plpgsql 정의자 함수 · 답 void · 인자 p_phrases jsonb, p_auto jsonb(병원 인자 없음) · search_path 빔, authenticated만 부름(PUBLIC·anon 없음)', () => {
    const found = fnOf(first, `${SAVE_FN}(jsonb,jsonb)`)
    expect(found).toBeDefined()
    expect(found).toMatchObject({ lang: 'plpgsql', definer: true, volatile: 'v', result: 'void', args: 'p_phrases jsonb, p_auto jsonb', config: ['search_path=""'] })
    expect(aclHas(found?.acl, 'authenticated')).toBe(true)
    expect(aclHas(found?.acl, 'anon')).toBe(false)
    expect(((found?.acl as string[] | null) ?? []).some((item) => item.startsWith('='))).toBe(false)
    expect(first.functions.filter((f) => fnName(f.fn) === SAVE_FN)).toHaveLength(1)
  })

  it('AC-10709.4 · AC-10709.5: anon은 부르지 못한다(42501, 실행 권한 없음)', async () => {
    await putSettings(HB, PHRASES_OLD, DX_LINKS, 'date')
    await put({ hospital_id: HB, ...rowOf() })
    const keep = await everything()
    await becomeAnon()
    await expect(saveAuto(PHRASES_NEW, NEW_AUTO)).rejects.toMatchObject(DENIED)
    await operator()
    expect(await rows(`select has_function_privilege('anon', 'public.${SAVE_FN}(jsonb, jsonb)', 'EXECUTE') as ok`)).toEqual([{ ok: false }])
    expect(await everything()).toEqual(keep)
  })

  it('AC-10709.4: 관리자 A가 HB를 보는 중에 부르면 HB 병원 문구의 phrases만(dx_links·input_mode 그대로)과 HB 기록 줄의 여섯 칸만 바뀌고(last_eval·months 그대로), 다른 병원 줄은 그대로다', async () => {
    await putSettings(HA, PHRASES_OLD, [], 'date')
    await putSettings(HB, PHRASES_OLD, DX_LINKS, 'code')
    await put({ hospital_id: HA, ...rowOf() })
    await put({ hospital_id: HB, ...rowOf(), updated_at: AT })
    const keepSettings = (await settingsRows()).filter((r) => r.hospital_id !== HB)
    const keepOwn = (await dumpOwn()).filter((r) => r.hospital_id !== HB)
    await become(A, VIEWING)
    expect(await saveAuto(PHRASES_NEW, NEW_AUTO)).toHaveLength(1)
    const settings = await settingsRows()
    expect(settings.filter((r) => r.hospital_id !== HB)).toEqual(keepSettings)
    expect(settings.find((r) => r.hospital_id === HB)).toEqual({
      hospital_id: HB,
      phrases: PHRASES_NEW,
      dx_links: DX_LINKS,
      input_mode: 'code',
      updated_at: expect.any(String),
      fresh: true,
    })
    const own = await dumpOwn()
    expect(own.filter((r) => r.hospital_id !== HB)).toEqual(keepOwn)
    expect(own.find((r) => r.hospital_id === HB)).toEqual({
      hospital_id: HB,
      ...NEW_AUTO,
      last_eval: LAST_EVAL,
      months: MONTHS,
      updated_at: expect.any(String),
      fresh: true,
    })
    // 그 의원 원장 B가 읽으면 새 값이다
    await become(B)
    expect(await rows(`select auto_on, changes from public.${TABLE}`)).toEqual([{ auto_on: false, changes: NEW_AUTO.changes }])
  })

  it('AC-10709.4: p_phrases가 SQL NULL이면 병원 문구는 건드리지 않고, p_auto에 든 칸만 바꾼다(나머지 칸 그대로)', async () => {
    await putSettings(HB, PHRASES_OLD, DX_LINKS, 'code')
    await put({ hospital_id: HB, ...rowOf(), updated_at: AT })
    const keepSettings = await settingsRows()
    await become(A, VIEWING)
    await saveAuto(null, { auto_on: false, pending: [] })
    expect(await settingsRows()).toEqual(keepSettings)
    expect(await dumpOwn()).toEqual([{ hospital_id: HB, ...rowOf({ auto_on: false, pending: [] }), updated_at: expect.any(String), fresh: true }])
    // 한 칸만(changes)
    await become(A, VIEWING)
    await saveAuto(null, { changes: NEW_AUTO.changes })
    expect(await dumpOwn()).toEqual([
      { hospital_id: HB, ...rowOf({ auto_on: false, pending: [], changes: NEW_AUTO.changes }), updated_at: expect.any(String), fresh: true },
    ])
  })

  it('AC-10709.4: 보는 의원에 기록 줄 · 병원 문구 줄이 없으면 새 줄(기록은 DB 기본값 + 받은 칸, 병원 문구 dx_links 기본 [] · input_mode null)을 넣는다', async () => {
    await putSettings(HA, PHRASES_OLD, DX_LINKS, 'code')
    await become(A, VIEWING)
    await saveAuto(PHRASES_NEW, { origin: NEW_AUTO.origin, asks: NEW_AUTO.asks })
    const settings = await settingsRows()
    expect(settings.filter((r) => r.hospital_id === HB)).toEqual([
      { hospital_id: HB, phrases: PHRASES_NEW, dx_links: [], input_mode: null, updated_at: expect.any(String), fresh: true },
    ])
    expect(settings).toHaveLength(2)
    expect(await dumpOwn()).toEqual([
      { hospital_id: HB, ...EMPTY, origin: NEW_AUTO.origin, asks: NEW_AUTO.asks, updated_at: expect.any(String), fresh: true },
    ])
  })

  it('AC-10709.4: p_auto가 빈 객체 {}면 기록 줄을 만들지도 고치지도 않는다(병원 문구만)', async () => {
    await become(A, VIEWING)
    await saveAuto(PHRASES_NEW, {})
    expect((await settingsRows()).map((r) => [r.hospital_id, r.phrases])).toEqual([[HB, PHRASES_NEW]])
    expect(await dumpOwn()).toEqual([])
    await put({ hospital_id: HB, ...rowOf(), updated_at: AT })
    const keep = await dumpOwn()
    await become(A, VIEWING)
    await saveAuto(null, {})
    expect(await dumpOwn()).toEqual(keep)
  })

  it('AC-10709.4: 병원 없는 관리자 X가 HA를 보는 중이면 HA 줄에 쓴다(X의 데스크 병원 HB 줄은 그대로)', async () => {
    await putSettings(HA, PHRASES_OLD, DX_LINKS, 'date')
    await putSettings(HB, PHRASES_OLD, DX_LINKS, 'code')
    await put({ hospital_id: HB, ...rowOf(), updated_at: AT })
    const keepB = (await everything()).own
    await become(X, viewHeader(VIEW_KEY_X))
    await saveAuto(PHRASES_NEW, { auto_on: false })
    expect((await settingsRows()).find((r) => r.hospital_id === HA)).toMatchObject({ phrases: PHRASES_NEW, dx_links: DX_LINKS, input_mode: 'date', fresh: true })
    expect((await settingsRows()).find((r) => r.hospital_id === HB)).toMatchObject({ phrases: PHRASES_OLD, fresh: false })
    const own = await dumpOwn()
    expect(own.filter((r) => r.hospital_id === HB)).toEqual(keepB)
    expect(own.filter((r) => r.hospital_id === HA)).toEqual([{ hospital_id: HA, ...EMPTY, auto_on: false, updated_at: expect.any(String), fresh: true }])
  })

  it('AC-10709.4: 관리자라도 보는 중이 아니면 42501이다 — 머리 없음·틀린 머리·끝난 열쇠·12시간 지난 열쇠·보는 의원이 승인 상태 아님(인자가 틀려도 이것이 먼저)', async () => {
    await putSettings(HA, PHRASES_OLD, DX_LINKS, 'code')
    await putSettings(HB, PHRASES_OLD, DX_LINKS, 'code')
    await put({ hospital_id: HA, ...rowOf() })
    await put({ hospital_id: HB, ...rowOf() })
    const keep = await everything()
    for (const [phrases, auto] of [
      [PHRASES_NEW, NEW_AUTO],
      [[1], NEW_AUTO],
      [PHRASES_NEW, null],
      [PHRASES_NEW, { hospital_id: HA }],
    ] as const) {
      const label = JSON.stringify([phrases, auto])
      await become(A)
      await expect(saveAuto(phrases, auto), `머리 없음 ${label}`).rejects.toMatchObject(DENIED)
      await become(A, viewHeader('not-a-key'))
      await expect(saveAuto(phrases, auto), `틀린 머리 ${label}`).rejects.toMatchObject(DENIED)
      await become(X)
      await expect(saveAuto(phrases, auto), `X 머리 없음 ${label}`).rejects.toMatchObject(DENIED)
    }
    await operator()
    await db.query(`update public.admin_views set ended_at = now() where id = $1`, [VIEW_KEY])
    await become(A, VIEWING)
    await expect(saveAuto(PHRASES_NEW, NEW_AUTO)).rejects.toMatchObject(DENIED)
    await operator()
    await db.query(`update public.admin_views set ended_at = null, started_at = now() - interval '13 hours' where id = $1`, [VIEW_KEY])
    await become(A, VIEWING)
    await expect(saveAuto(PHRASES_NEW, NEW_AUTO)).rejects.toMatchObject(DENIED)
    await operator()
    await db.query(`update public.admin_views set started_at = now() where id = $1`, [VIEW_KEY])
    await db.query(`update public.hospitals set status = 'pending' where id = $1`, [HB])
    await become(A, VIEWING)
    await expect(saveAuto(PHRASES_NEW, NEW_AUTO)).rejects.toMatchObject(DENIED)
    expect(await everything()).toEqual(keep)
  })

  it.each([
    ['원장 B(보는 의원 자기 병원이어도)', B],
    ['원장 F', F],
    ['데스크 K', K],
    ['대기 원장 C', C],
    ['거절된 원장 R', R],
    ['대기 병원 데스크 메일 J', J],
    ['병원 없는 E', E],
  ])('AC-10709.4: 관리자가 아닌 %s는 남의 보기 열쇠를 실어도 42501이다(인자가 틀려도 이것이 먼저)', async (_label, user) => {
    await putSettings(HB, PHRASES_OLD, DX_LINKS, 'code')
    await put({ hospital_id: HB, ...rowOf() })
    const keep = await everything()
    for (const headers of [null, VIEWING, viewHeader(VIEW_KEY_X)]) {
      for (const [phrases, auto] of [
        [PHRASES_NEW, NEW_AUTO],
        [null, { auto_on: false }],
        ['phrases', 'auto'],
      ] as const) {
        await become(user, headers)
        await expect(saveAuto(phrases, auto), `${headers} ${JSON.stringify([phrases, auto])}`).rejects.toMatchObject(DENIED)
      }
    }
    expect(await everything()).toEqual(keep)
  })

  it.each([
    ['p_phrases가 배열', [PHRASES_NEW], { auto_on: false }],
    ['p_phrases가 빈 배열', [], { auto_on: false }],
    ['p_phrases가 글자', 'phrases', { auto_on: false }],
    ['p_phrases가 숫자', 3, { auto_on: false }],
    ['p_phrases가 참거짓', true, { auto_on: false }],
    ['p_auto가 SQL NULL', PHRASES_NEW, null],
    ['p_auto가 배열', PHRASES_NEW, [{ auto_on: false }]],
    ['p_auto가 글자', PHRASES_NEW, 'auto'],
    ['p_auto가 숫자', PHRASES_NEW, 1],
    ['모르는 열쇠 last_eval', PHRASES_NEW, { last_eval: LAST_EVAL }],
    ['모르는 열쇠 months', PHRASES_NEW, { months: MONTHS }],
    ['모르는 열쇠 hospital_id', PHRASES_NEW, { hospital_id: HA }],
    ['모르는 열쇠 updated_at', PHRASES_NEW, { updated_at: AT }],
    ['아는 열쇠 + 모르는 열쇠', PHRASES_NEW, { auto_on: false, extra: 1 }],
    ['auto_on이 글자', PHRASES_NEW, { auto_on: 'false' }],
    ['auto_on이 숫자', PHRASES_NEW, { auto_on: 0 }],
    ['auto_on이 json null', PHRASES_NEW, { auto_on: null }],
    ['origin이 배열', PHRASES_NEW, { origin: [] }],
    ['changes가 객체', PHRASES_NEW, { changes: {} }],
    ['blocked가 글자', PHRASES_NEW, { blocked: 'learn:0f0f0f0f' }],
    ['pending이 json null', PHRASES_NEW, { pending: null }],
    ['asks가 객체', PHRASES_NEW, { asks: {} }],
  ])('AC-10709.4: 보는 중 관리자가 %s를 보내면 22023이고 아무것도 쓰지 않는다(병원 문구도)', async (_label, phrases, auto) => {
    await putSettings(HB, PHRASES_OLD, DX_LINKS, 'code')
    await put({ hospital_id: HB, ...rowOf(), updated_at: AT })
    const keep = await everything()
    await become(A, VIEWING)
    await expect(saveAuto(phrases, auto)).rejects.toMatchObject(BAD)
    expect(await everything()).toEqual(keep)
  })

  it('AC-10709.4: json null(jsonb null)인 p_phrases · p_auto도 22023이고, 줄이 없던 의원에 새 줄도 생기지 않는다', async () => {
    await become(A, VIEWING)
    await expect(rows(`select public.${SAVE_FN}('null'::jsonb, '{"auto_on": false}'::jsonb)`)).rejects.toMatchObject(BAD)
    await become(A, VIEWING)
    await expect(rows(`select public.${SAVE_FN}(null, 'null'::jsonb)`)).rejects.toMatchObject(BAD)
    expect(await everything()).toEqual({ settings: [], own: [] })
  })

  it('AC-10709.4: 일곱 칸이 1,000,000바이트를 넘으면 표 검사(23514)가 막고 병원 문구 · 기록 줄 모두 그대로다', async () => {
    await putSettings(HB, PHRASES_OLD, DX_LINKS, 'code')
    await put({ hospital_id: HB, ...rowOf(), updated_at: AT })
    const keep = await everything()
    await become(A, VIEWING)
    await expect(saveAuto(PHRASES_NEW, { origin: { pad: 'x'.repeat(1_000_001) } })).rejects.toMatchObject(CHECK)
    expect(await everything()).toEqual(keep)
  })
})

describe('AC-10709.5 관리자 목록 admin_memo_auto_list() — 숫자만', SLOW, () => {
  it('AC-10709.5: plpgsql 정의자 함수 · stable · 인자 없음 · 일곱 칸 표(바뀜 글 칸 없음) · search_path 빔 · 한국 달로 셈, authenticated만 부름(PUBLIC·anon 없음)', () => {
    const found = fnOf(first, `${LIST_FN}()`)
    expect(found).toBeDefined()
    expect(found).toMatchObject({ lang: 'plpgsql', definer: true, volatile: 's', args: '', config: ['search_path=""'] })
    expect(squash(found?.result)).toBe(
      'TABLE(hospital_id uuid, auto_on boolean, last_eval jsonb, months jsonb, auto_month integer, undone_month integer, asks_open integer)',
    )
    expect(String(found?.def)).toMatch(/at time zone 'Asia\/Seoul'/i)
    expect(aclHas(found?.acl, 'authenticated')).toBe(true)
    expect(aclHas(found?.acl, 'anon')).toBe(false)
    expect(((found?.acl as string[] | null) ?? []).some((item) => item.startsWith('='))).toBe(false)
    expect(first.functions.filter((f) => fnName(f.fn) === LIST_FN)).toHaveLength(1)
  })

  it('AC-10709.5: anon은 부르지 못한다(42501, 실행 권한 없음)', async () => {
    await seedRows()
    await becomeAnon()
    await expect(listAuto()).rejects.toMatchObject(DENIED)
    await operator()
    expect(await rows(`select has_function_privilege('anon', 'public.${LIST_FN}()', 'EXECUTE') as ok`)).toEqual([{ ok: false }])
  })

  it.each([
    ['원장 B', B, null],
    ['원장 F', F, null],
    ['데스크 K', K, null],
    ['대기 원장 C', C, null],
    ['거절된 원장 R', R, null],
    ['대기 병원 데스크 메일 J', J, null],
    ['병원 없는 E', E, null],
    ['원장 B(남의 보기 열쇠를 실음)', B, VIEWING],
  ])('AC-10709.5: 관리자가 아닌 %s는 42501이고 줄을 하나도 받지 못한다', async (_label, user, headers) => {
    await seedRows()
    await become(user, headers)
    let got: Row[] | null = null
    try {
      got = await listAuto()
    } catch (error) {
      expect(error).toMatchObject(DENIED)
    }
    expect(got).toBeNull()
  })

  it('AC-10709.5: 관리자(A · 병원 없는 X)는 승인된 병원 가운데 줄이 있는 병원마다 일곱 칸을 받는다(대기 · 거절 병원 · 줄 없는 병원은 없음)', async () => {
    await seedRows()
    for (const user of [A, X]) {
      await become(user)
      const got = await listAuto()
      expect(got.map((r) => LABEL[String(r.hospital_id)]).sort(), user).toEqual(['A', 'B'])
      for (const row of got) expect(Object.keys(row).sort()).toEqual(['asks_open', 'auto_month', 'auto_on', 'hospital_id', 'last_eval', 'months', 'undone_month'])
      expect(got.find((r) => r.hospital_id === HA)).toMatchObject({ auto_on: true, last_eval: LAST_EVAL, months: MONTHS })
    }
  })

  it("AC-10709.5: auto_month = 이번 한국 달 who 'auto' · kind 'reset' 아닌 바뀜 수, undone_month = 이번 달 되돌린 수, asks_open = 답 안 한 물음 수다", async () => {
    const { thisMonth, lastMonth } = await koreaMonths()
    const changes = [
      changeOf('c1', `${thisMonth}-01`), // 셈
      changeOf('c2', `${thisMonth}-02`, { kind: 'shape', label: '글 모양' }), // 셈
      changeOf('c3', `${thisMonth}-03`, { undone: `${thisMonth}-04` }), // 셈 + 되돌림 셈
      changeOf('c4', `${thisMonth}-05`, { kind: 'reset', label: '기록', what: '기록을 새로 시작함', edits: [], fixed: true, seen: true }), // 안 셈(시스템 줄)
      changeOf('c5', `${thisMonth}-06`, { who: 'hand', via: 'settings' }), // 안 셈(사람)
      changeOf('c6', `${lastMonth}-28`), // 안 셈(지난달)
      changeOf('c7', `${lastMonth}-20`, { undone: `${thisMonth}-01` }), // 되돌림 셈
      changeOf('c8', `${lastMonth}-10`, { undone: `${lastMonth}-11` }), // 안 셈
      'not-an-object', // 모양이 틀린 줄도 함수를 깨지 않는다(안 셈)
    ]
    const asks = [askOf('q1'), askOf('q2', { answer: 'b', answered: `${thisMonth}-02` }), askOf('q3'), askOf('q4', { answer: null })]
    await put({ hospital_id: HB, ...rowOf({ changes, asks, last_eval: null, months: {} }) })
    await put({ hospital_id: HA, ...rowOf({ changes: [], asks: [] }) })
    await become(A)
    const got = await listAuto()
    expect(got.find((r) => r.hospital_id === HB)).toEqual({
      hospital_id: HB,
      auto_on: true,
      last_eval: null,
      months: {},
      auto_month: 3,
      undone_month: 2,
      asks_open: 3,
    })
    expect(got.find((r) => r.hospital_id === HA)).toMatchObject({ auto_month: 0, undone_month: 0, asks_open: 0 })
  })

  it('AC-10709.5: 줄이 하나도 없으면 관리자도 빈 목록이다(오류 아님)', async () => {
    await become(A)
    expect(await listAuto()).toEqual([])
  })
})

describe('AC-10709.1 두 번 돌려도 같음 · 이 표 · 함수 밖은 안 바뀜', SLOW, () => {
  it('AC-10709.1: 두 번째 실행이 오류 없이 끝나고, 표·칸·제약·정책·권한·트리거·함수 모양과 줄이 첫 실행 뒤와 같다(이미 있던 줄·시각 그대로)', () => {
    expect(second).toEqual(first)
    expect(secondRows).toEqual(firstRows)
    expect(firstOwn).toHaveLength(2)
    expect(firstOwn[0].updated_at).toBe(AT)
    expect(secondOwn).toEqual(firstOwn)
  })

  it('AC-10709.1: 이 파일 전에 있던 줄(병원·관리자·데스크·보기·병원 문구 줄)은 그대로다', () => {
    expect(preRows.settings).toHaveLength(1)
    expect(preRows.admins.filter((a) => a.is_owner)).toEqual([{ user_id: A, is_owner: true }])
    expect(firstRows).toEqual(preRows)
  })

  it('AC-10709.1: 새 표 claim_memo_auto와 새 함수 둘 밖의 표·칸·제약·색인·트리거·정책·권한·함수(claim_hospital_settings 포함)는 하나도 바뀌지 않는다', () => {
    expect(withoutThis(first)).toEqual(withoutThis(before))
    expect(withoutThis(second)).toEqual(withoutThis(before))
    // 새 표와 새 함수는 정말 생겼다(빈 파일로 이 시험만 통과하지 않게)
    expect(first.access.map((a) => a.relname)).toContain(TABLE)
    expect(before.access.map((a) => a.relname)).not.toContain(TABLE)
    const added = first.functions.map((f) => fnName(f.fn)).filter((name) => !before.functions.some((b) => fnName(b.fn) === name))
    expect(added.sort()).toEqual([...NEW_FNS].sort())
  })
})
