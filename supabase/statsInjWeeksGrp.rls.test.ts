import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 치료 현황 저장본 열쇠 바꾸기: 표 stats_inj_weeks의 기본 열쇠 (hospital_id, month) → (hospital_id, month, grp)와
// 데스크 함수 둘 desk_inj_week_marks(달 차례 · 같은 달은 grp 차례)·desk_upsert_inj_weeks(같은 (달, grp)만 고침)
// (spec treat-week REQ-1902, design.md '1. DB', ADR-064).
// statsInjWeeks.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 운영자가 SQL Editor에 붙일 migration 파일을
// **지금 모든 migration**(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다. 실제 Supabase에는 붙지 않는다.
// 넣기 **전에** 옛 열쇠로 줄을 심어 두고 넣은 뒤에도 그대로인지 본다.
// 데스크·보는 중 역할은 deskUpload.rls.test.ts처럼 흉내 낸다. Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 내고,
// 요청 머리(PostgREST의 request.headers)는 set_config로 흉내 낸다.
// 병원·사람·메일·원장님 이름·묶음 이름·숫자는 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261204100000_stats_inj_weeks_grp.sql'
// 지금 모든 migration(이 파일보다 앞 이름), 파일 이름 차례
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '열쇠·함수가 그대로다'로 실패한다(무엇이 빠졌는지 시험별로 보인다)
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
// 주석을 뺀 SQL 글자, 그리고 함수·do 몸통($$ … $$)까지 뺀 글자(맨 위 문장만 본다)
const SQL = MIGRATION.split('\n')
  .map((line) => line.replace(/--.*$/, ''))
  .join('\n')
const TOP = SQL.replace(/\$\$[\s\S]*?\$\$/g, "''")
// do 몸통(열쇠 바꾸기)
const DO_BODY = SQL.match(/\bdo\s+\$\$([\s\S]*?)\$\$/i)?.[1] ?? ''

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
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 병원 HC 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크(병원 줄 없음) — 비트 PC가 데스크로 켜진 쪽
const J = '00000000-0000-4000-8000-0000000000c9' // 승인 대기 병원 HC의 데스크 메일(대기라 데스크 아님)
const X = '00000000-0000-4000-8000-0000000000b9' // 관리자이면서 HB의 데스크(병원 줄 없음) — 데스크 보는 중 시험
const E = '00000000-0000-4000-8000-0000000000e9' // 병원 줄도 데스크 줄도 없음
const USERS = [A, B, C, K, J, X, E]
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const HC = hospitalOf(C)
const STATUS: Record<string, 'approved' | 'pending'> = { [A]: 'approved', [B]: 'approved', [C]: 'pending' }
const EMAIL: Record<string, string> = {
  [A]: 'a-admin@fake.test',
  [B]: 'b-clinic@fake.test',
  [C]: 'c-clinic@fake.test',
  [K]: 'desk-a@fake.test',
  [J]: 'desk-c@fake.test',
  [X]: 'desk-x@fake.test',
  [E]: 'e-user@fake.test',
}
const LABEL: Record<string, string> = { [HA]: 'A', [HB]: 'B', [HC]: 'C' }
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

// ── 이 파일이 바꾸는 것(design.md '1. DB') ─────────────────────────────────
const TABLE = 'stats_inj_weeks'
const PKEY = 'stats_inj_weeks_pkey'
const OLD_PK = 'PRIMARY KEY (hospital_id, month)'
const NEW_PK = 'PRIMARY KEY (hospital_id, month, grp)'
const POLICIES = ['내 병원 주사 저장본 읽기', '내 병원 주사 저장본 넣기', '내 병원 주사 저장본 고치기', '관리자 보는 의원 읽기', '보는 중에는 그 의원만 · 쓰기 없음']
const COLUMNS = ['hospital_id', 'month', 'grp', 'loaded_to', 'page', 'updated_at']
const WRITE_COLUMNS = ['month', 'grp', 'loaded_to', 'page']
const TRIGGER_FN = 'stats_inj_weeks_keep_fuller'
const DESK_MARKS = 'desk_inj_week_marks'
const DESK_UPSERT = 'desk_upsert_inj_weeks'
const DESK_FN_NAMES = [DESK_MARKS, DESK_UPSERT]
// [이름(인자), 언어, 정의자인가, 변동성(s 안정·v 바뀜), 답 모양]. 모두 search_path 빔
const DESK_FUNCTIONS: [string, string, boolean, string, string][] = [
  [`${DESK_MARKS}(date,date)`, 'plpgsql', true, 's', 'TABLE(month text, grp text, loaded_to date)'],
  [`${DESK_UPSERT}(jsonb)`, 'plpgsql', true, 'v', 'void'],
]
// PostgREST upsert의 onConflict(새 열쇠 · 옛 열쇠)
const NEW_CONFLICT = 'hospital_id, month, grp'
const OLD_CONFLICT = 'hospital_id, month'

// ── 심는 값(모두 지어낸 것) ─────────────────────────────────────────────
const G1 = 't0123456789abcdef' // 저장 묶음 열쇠(groupKey 해시 모양)
const G2 = 'tfedcba9876543210' // 다른 묶음 열쇠
const G3 = 't5555555555555555' // 또 다른 묶음 열쇠(글자 차례 G1 < G3 < G2)
const AT = '2026-11-20T01:00:00.000Z' // 옛 저장 시각(운영자가 심음)
const AT2 = '2026-11-21T02:30:00.000Z' // 두 번째 실행 전에 심은 줄의 시각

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
const NAME_OF: Record<string, string> = { [G1]: '가짜묶음', [G2]: '가짜치료', [G3]: '가짜도수' }
/** 저장본 몸(InjWeekSaveBody): 판 번호 1 · 묶음 이름 · 그 달 장 · 앞 달 장(있으면) · 신환 행방 · 진료비 줄(있으면) */
const pageOf = (month: string, to: string, fill: Fill = {}) => ({
  v: 1,
  group: NAME_OF[fill.grp ?? G1] ?? '가짜묶음',
  month: injMonth(month, to),
  previous: fill.previous === false ? null : injMonth(monthBefore(month), lastOf(monthBefore(month))),
  fates: [{ name: '가짜원장', cohort: 4, same: 2, other: 1, none: 1, waiting: 0 }],
  fees: fill.fees === false ? null : [{ name: '가짜원장', inj: { n: 2, amount: 30_000 }, plain: { n: 1, amount: 10_000 } }],
})
/** 보내는 줄(InjWeekSaveRow): 기본은 가장 채운 줄(앞 달·진료비 줄 있음) */
const rowOf = (month: string, to: string, fill: Fill = {}): Row => ({ month, grp: fill.grp ?? G1, loaded_to: to, page: pageOf(month, to, fill) })

// 넣기 전에 옛 열쇠(hospital_id, month)로 심는 줄(운영자, 옛 저장 시각)
const SEED_OLD: Row[] = [
  { hospital_id: HA, ...rowOf('2026-10', '2026-10-31'), updated_at: AT },
  { hospital_id: HA, ...rowOf('2026-11', '2026-11-20', { previous: false, fees: false }), updated_at: AT },
  { hospital_id: HB, ...rowOf('2026-11', '2026-11-25', { grp: G2 }), updated_at: AT },
]
// 첫 실행 뒤 · 두 번째 실행 전에 심는 줄: 같은 병원·같은 달에 다른 묶음(새 열쇠에서만 들어간다)
const SEED_NEW: Row[] = [
  { hospital_id: HA, ...rowOf('2026-11', '2026-11-20', { grp: G2 }), updated_at: AT2 },
  { hospital_id: HA, ...rowOf('2026-11', '2026-11-18', { grp: G3, fees: false }), updated_at: AT2 },
]

let db: PGlite // 지금 사슬 → 이 파일 → 이 파일
type Shape = Awaited<ReturnType<typeof shapeOf>>
type Old = Awaited<ReturnType<typeof dumpOld>>
let before: Shape
let first: Shape
let second: Shape
let preRows: Old
let firstRows: Old
let secondRows: Old
let preOwn: Row[] // 넣기 전 옛 열쇠 줄
let firstOldOwn: Row[] // 첫 실행 바로 뒤
let firstOwn: Row[] // 첫 실행 뒤 다른 묶음 줄까지 심은 뒤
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

/** 지금 역할로 supabase-js upsert(rows, { onConflict }) — PostgREST는 보낸 칸만 넣고 보낸 칸만 DO UPDATE SET에 둔다 */
function upsert(list: Row | Row[], conflict = NEW_CONFLICT) {
  const many = Array.isArray(list) ? list : [list]
  const keys = Object.keys(many[0])
  const columns = keys.join(', ')
  const set = keys.map((c) => `${c} = excluded.${c}`).join(', ')
  return db.query<Row>(
    `insert into public.${TABLE} (${columns}) select ${columns} from json_populate_recordset(null::public.${TABLE}, $1::json)
     on conflict (${conflict}) do update set ${set}`,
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

/** 지금 역할로 그 표의 줄이 어느 병원 것인지(병원 글자, 줄마다) */
async function labels() {
  return (await rows(`select hospital_id from public.${TABLE}`)).map((r) => LABEL[String(r.hospital_id)] ?? '?').sort()
}

/** 운영자 눈으로 본 stats_inj_weeks 줄 전부(병원·달·묶음 차례, 날짜·시각은 글자) */
async function dumpOwn() {
  await operator()
  return rows(
    `select hospital_id, month, grp, loaded_to::text as loaded_to, page, ${UTC_TEXT} as updated_at from public.${TABLE} order by hospital_id, month, grp`,
  )
}

/** 운영자 눈으로 본 한 병원 줄(달·묶음 차례). fresh = updated_at이 1분 안(트리거·기본값이 지금으로 정함) */
async function savedOf(hospital: string) {
  await operator()
  return rows(
    `select month, grp, loaded_to::text as loaded_to, page, ${UTC_TEXT} as updated_at, updated_at > now() - interval '1 minute' as fresh
       from public.${TABLE} where hospital_id = $1 order by month, grp`,
    [hospital],
  )
}

/** 이 파일 전에도 있던 다른 표 줄(운영자) — 그대로인지 */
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
const squash = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim()
const aclHas = (acl: unknown, role: string) => ((acl as string[] | null) ?? []).some((item) => item.startsWith(`${role}=`) && /=[^/]*X/.test(item))
const fnOf = (shape: Shape, fn: string) => shape.functions.find((f) => bare(f.fn) === fn)
const pkOf = (shape: Shape) => squash(shape.constraints.find((c) => bare(c.tbl) === TABLE && c.conname === PKEY)?.def)

/** 이 파일이 바꾼 것(기본 열쇠 제약과 그 색인, 데스크 함수 둘의 몸 글자)을 뺀 모양. 데스크 함수 둘의 권한·속성은 그대로 견준다 */
function withoutThis(shape: Shape): Shape {
  return {
    ...shape,
    constraints: shape.constraints.filter((c) => !(bare(c.tbl) === TABLE && c.conname === PKEY)),
    indexes: shape.indexes.filter((i) => !(i.tablename === TABLE && i.indexname === PKEY)),
    functions: shape.functions.map((f) => (DESK_FN_NAMES.includes(fnName(f.fn)) ? { ...f, def: null } : f)),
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
  // 넣기 전에 옛 열쇠로 줄을 심는다(운영자)
  for (const row of SEED_OLD) await put(row)
  preOwn = await dumpOwn()
  before = await shapeOf(db)
  preRows = await dumpOld()
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  firstRows = await dumpOld()
  firstOldOwn = await dumpOwn()
  // 두 번째 실행이 지우거나 바꾸지 않는지 볼 줄: 같은 병원·같은 달의 다른 묶음(파일이 없으면 옛 열쇠라 못 들어간다 — 그 시험만 실패하게)
  for (const row of SEED_NEW) await put(row).catch(() => undefined)
  firstOwn = await dumpOwn()
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  secondRows = await dumpOld()
  secondOwn = await dumpOwn()
}, 300_000)

afterAll(async () => {
  await db.close()
})

// 시험마다 빈 표에서 시작한다. 운영자(superuser)는 RLS를 건너뛴다
beforeEach(async () => {
  await resetData()
}, 60_000)

describe('AC-1902.6 파일 · 사슬 · 두 번 붙여도 되는 문장', SLOW, () => {
  it('AC-1902.6: 시험 사슬은 이 파일보다 앞인 migration 모두이고, 이 파일이 있으며 줄 끝이 LF이고 머리 주석에 무엇·왜·실행·먼저·두 번·관문·명세 번호·환자 자료 없음이 있다', () => {
    for (const name of ['20261028000000_auth.sql', '20261118100000_desk_accounts.sql', '20261124000000_admin_view.sql', '20261203100000_stats_inj_weeks.sql']) {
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
      '(hospital_id, month, grp)',
      'treat-week',
      'REQ-1902',
      'ADR-064',
      '내가 원하는 치료를 그렇게 볼수있게',
      '운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '사용자가 OK한 뒤에만',
      '20261203100000_stats_inj_weeks.sql',
      '두 번 붙여 넣어도 그대로다',
      '관문',
      '42P10',
      '환자 자료는 들어가지 않는다',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-1902.6: 맨 위 문장은 do 하나(열쇠가 다를 때만 바꿈)·RLS 켬·권한 거둠/다시 줌·데스크 함수 둘 바꿔 쓰기뿐이다(표·정책·트리거·다른 함수는 만들거나 지우지 않음)', () => {
    const count = (pattern: RegExp) => (TOP.match(pattern) ?? []).length
    expect(MIGRATION).not.toBe('')
    expect(TOP).not.toMatch(/create\s+table\b/i)
    expect(TOP).not.toMatch(/create\s+(unique\s+)?index\b/i)
    expect(TOP).not.toMatch(/\b(create|drop|alter)\s+(policy|trigger)\b/i)
    expect(TOP).not.toMatch(/^\s*(drop|truncate|delete|update|insert)\b/im)
    expect(TOP).not.toMatch(/alter\s+default\s+privileges/i)
    expect(TOP).not.toMatch(/\bsequence\b/i)
    expect(count(/\bdo\s+''/gi)).toBe(1)
    // 맨 위 alter table은 이 표의 RLS 켜기뿐
    const alters = [...TOP.matchAll(/^\s*alter\s+table\s+(\S+)\s+([^;]*);/gim)].map(([, target, rest]) => [target, squash(rest)])
    expect(alters).toEqual([['public.stats_inj_weeks', 'enable row level security']])
    for (const [, target] of TOP.matchAll(/^\s*(?:revoke|grant)\s+[^;]*?\s+on\s+table\s+(\S+)/gim)) expect(target).toBe('public.stats_inj_weeks')
    // 함수는 데스크 둘만, 모두 바꿔 쓰기(create or replace). my_hospital_id()·트리거 함수는 다시 만들지 않는다
    const made = [...TOP.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(\S+?)\(/gi)].map(([, fn]) => fn)
    expect(made.sort()).toEqual(DESK_FN_NAMES.map((name) => `public.${name}`).sort())
    expect(count(/create\s+or\s+replace\s+function\b/gi)).toBe(2)
    expect(SQL).not.toMatch(/(alter|drop)\s+function\b/i)
    expect(SQL).not.toMatch(/\bmy_hospital_id\b/i)
    expect(SQL).not.toMatch(/\bstats_inj_weeks_keep_fuller\b/i)
    for (const [, target] of TOP.matchAll(/\bon\s+function\s+(\S+?)\(/gi)) {
      expect(DESK_FN_NAMES.map((name) => `public.${name}`)).toContain(target)
    }
  })

  it('AC-1902.6: do 몸통은 지금 기본 열쇠 칸이 (hospital_id, month, grp)가 아닐 때만 그 열쇠를 지우고 (hospital_id, month, grp)로 다시 만든다', () => {
    expect(DO_BODY).not.toBe('')
    expect(squash(DO_BODY)).toMatch(
      /^begin if \(select array_agg\(a\.attname::text order by k\.ord\) from pg_constraint c cross join lateral unnest\(c\.conkey\) with ordinality as k\(attnum, ord\) join pg_attribute a on a\.attrelid = c\.conrelid and a\.attnum = k\.attnum where c\.conrelid = 'public\.stats_inj_weeks'::regclass and c\.contype = 'p'\) is distinct from array\['hospital_id', 'month', 'grp'\] then alter table public\.stats_inj_weeks drop constraint if exists stats_inj_weeks_pkey; alter table public\.stats_inj_weeks add constraint stats_inj_weeks_pkey primary key \(hospital_id, month, grp\); end if; end;$/i,
    )
  })

  it('AC-1902.5: RLS를 켜고, 표 기본 권한을 public·anon·authenticated 모두에서 먼저 거둔 뒤 읽기와 네 칸 넣기·고치기만 준다(지우기 없음), 함수 둘도 먼저 거두고 authenticated에만 실행을 준다', () => {
    expect(TOP).toMatch(/alter\s+table\s+public\.stats_inj_weeks\s+enable\s+row\s+level\s+security\s*;/i)
    const revoke = TOP.search(/revoke\s+all\s+on\s+table\s+public\.stats_inj_weeks\s+from\s+public\s*,\s*anon\s*,\s*authenticated\s*;/i)
    expect(revoke).toBeGreaterThan(-1)
    const grants = [...TOP.matchAll(/\bgrant\s+([^;]*?)\s+on\s+table\s+public\.stats_inj_weeks\s+to\s+(\S+?)\s*;/gi)]
    expect(grants.map(([, what, to]) => [squash(what), to])).toEqual([
      ['select', 'authenticated'],
      ['insert (month, grp, loaded_to, page), update (month, grp, loaded_to, page)', 'authenticated'],
    ])
    for (const grant of grants) expect(grant.index).toBeGreaterThan(revoke)
    expect(TOP).not.toMatch(/\bgrant\s+[^;]*\b(delete|truncate|all)\b[^;]*\bon\s+table\b/i)
    for (const name of DESK_FN_NAMES) {
      const fnRevoke = TOP.search(new RegExp(`revoke\\s+all\\s+on\\s+function\\s+public\\.${name}\\([^)]*\\)\\s+from\\s+public\\s*,\\s*anon\\s*,\\s*authenticated\\s*;`, 'i'))
      const fnGrant = TOP.search(new RegExp(`grant\\s+execute\\s+on\\s+function\\s+public\\.${name}\\([^)]*\\)\\s+to\\s+authenticated\\s*;`, 'i'))
      expect(fnRevoke, name).toBeGreaterThan(-1)
      expect(fnGrant, name).toBeGreaterThan(fnRevoke)
    }
  })
})

describe('AC-1902.1 기본 열쇠 (hospital_id, month, grp) · 있던 줄 그대로', SLOW, () => {
  it('AC-1902.1: 넣기 전 기본 열쇠는 (hospital_id, month)이고, 넣은 뒤에는 (hospital_id, month, grp)뿐이다((hospital_id, month)만의 유일 제약·색인 없음)', () => {
    expect(pkOf(before)).toBe(OLD_PK)
    expect(pkOf(first)).toBe(NEW_PK)
    const uniques = first.constraints.filter((c) => bare(c.tbl) === TABLE && /^(PRIMARY KEY|UNIQUE)\b/.test(String(c.def)))
    expect(uniques.map((c) => [c.conname, squash(c.def)])).toEqual([[PKEY, NEW_PK]])
    const indexes = first.indexes.filter((i) => i.tablename === TABLE)
    expect(indexes.map((i) => i.indexname)).toEqual([PKEY])
    expect(squash(indexes[0]?.indexdef)).toMatch(/^CREATE UNIQUE INDEX stats_inj_weeks_pkey ON (public\.)?stats_inj_weeks USING btree \(hospital_id, month, grp\)$/)
  })

  it('AC-1902.1: 넣기 전에 있던 줄(칸·값·저장 시각)은 첫 실행 뒤에도 두 번째 실행 뒤에도 그대로다', () => {
    expect(pkOf(first)).toBe(NEW_PK)
    expect(preOwn).toHaveLength(SEED_OLD.length)
    expect(preOwn).toEqual(
      [...SEED_OLD]
        .sort((x, y) => `${x.hospital_id}${x.month}${x.grp}`.localeCompare(`${y.hospital_id}${y.month}${y.grp}`))
        .map(({ hospital_id, month, grp, loaded_to, page, updated_at }) => ({ hospital_id, month, grp, loaded_to, page, updated_at })),
    )
    expect(firstOldOwn).toEqual(preOwn)
    const key = (r: Row) => `${r.hospital_id} ${r.month} ${r.grp}`
    const oldKeys = preOwn.map(key)
    expect(secondOwn.filter((r) => oldKeys.includes(key(r)))).toEqual(preOwn)
  })

  it('AC-1902.1: 같은 병원·같은 달에 grp가 다른 줄이 함께 있을 수 있고, 같은 (달, grp)는 한 줄뿐이다(그냥 넣기는 23505)', async () => {
    await become(A)
    expect(await outcome(() => send(rowOf('2026-11', '2026-11-20')))).toBe('ok 1')
    expect(await outcome(() => send(rowOf('2026-11', '2026-11-20', { grp: G2 })))).toBe('ok 1')
    expect(await outcome(() => send(rowOf('2026-11', '2026-11-25', { grp: G3, fees: false })))).toBe('ok 1')
    expect(await outcome(() => send(rowOf('2026-11', '2026-11-27')))).toBe('error 23505')
    expect(await outcome(() => send(rowOf('2026-11', '2026-11-27', { grp: G2 })))).toBe('error 23505')
    // 다른 병원은 같은 (달, grp)를 따로 가진다
    await become(B)
    expect(await outcome(() => send(rowOf('2026-11', '2026-11-20')))).toBe('ok 1')
    expect((await savedOf(HA)).map((r) => [r.month, r.grp, r.loaded_to])).toEqual([
      ['2026-11', G1, '2026-11-20'],
      ['2026-11', G3, '2026-11-25'],
      ['2026-11', G2, '2026-11-20'],
    ])
    expect((await savedOf(HB)).map((r) => [r.month, r.grp])).toEqual([['2026-11', G1]])
  })
})

describe('AC-1902.2 원장 upsert onConflict (hospital_id, month, grp)', SLOW, () => {
  it('AC-1902.2: 같은 (달, grp) 줄은 고쳐지고 같은 달 다른 grp 줄·다른 병원 줄은 그대로다(값·저장 시각)', async () => {
    await put({ hospital_id: HA, ...rowOf('2026-11', '2026-11-20'), updated_at: AT })
    await put({ hospital_id: HA, ...rowOf('2026-11', '2026-11-20', { grp: G2 }), updated_at: AT })
    await put({ hospital_id: HB, ...rowOf('2026-11', '2026-11-20'), updated_at: AT })
    const keepB = await savedOf(HB)
    await become(A)
    expect(await outcome(() => upsert(rowOf('2026-11', '2026-11-27')))).toBe('ok 1')
    const [g1, g2] = await savedOf(HA)
    expect(g1).toMatchObject({ ...rowOf('2026-11', '2026-11-27'), fresh: true })
    expect(g1.updated_at).not.toBe(AT)
    expect(g2).toEqual({ ...rowOf('2026-11', '2026-11-20', { grp: G2 }), updated_at: AT, fresh: false })
    expect(await savedOf(HB)).toEqual(keepB)
  })

  it('AC-1902.2: 한 번에 여러 묶음·여러 달을 보내면 (달, grp)마다 넣거나 고친다', async () => {
    await put({ hospital_id: HA, ...rowOf('2026-10', '2026-10-31'), updated_at: AT })
    await become(A)
    expect(
      await outcome(() =>
        upsert([rowOf('2026-10', '2026-10-31', { grp: G2 }), rowOf('2026-11', '2026-11-20'), rowOf('2026-11', '2026-11-20', { grp: G2 }), rowOf('2026-11', '2026-11-20', { grp: G3 })]),
      ),
    ).toBe('ok 4')
    expect((await savedOf(HA)).map((r) => [r.month, r.grp, r.fresh])).toEqual([
      ['2026-10', G1, false],
      ['2026-10', G2, true],
      ['2026-11', G1, true],
      ['2026-11', G3, true],
      ['2026-11', G2, true],
    ])
  })

  it('AC-1902.2: 옛 onConflict (hospital_id, month)는 42P10으로 실패하고 아무것도 안 바뀐다(있는 달 · 새 달 모두)', async () => {
    await put({ hospital_id: HA, ...rowOf('2026-11', '2026-11-20'), updated_at: AT })
    const keep = await dumpOwn()
    await become(A)
    expect(await outcome(() => upsert(rowOf('2026-11', '2026-11-27'), OLD_CONFLICT))).toBe('error 42P10')
    await become(A)
    expect(await outcome(() => upsert(rowOf('2026-12', '2026-12-01'), OLD_CONFLICT))).toBe('error 42P10')
    expect(await dumpOwn()).toEqual(keep)
  })

  it('AC-1902.2: 채움 차례 트리거 그대로 — 같은 (달, grp)의 덜 채운 줄은 옛 줄·시각을 못 덮고, 다른 grp 줄은 덜 채워도 새로 들어간다', async () => {
    const full = rowOf('2026-11', '2026-11-20')
    await put({ hospital_id: HA, ...full, updated_at: AT })
    await become(A)
    expect(
      await outcome(() =>
        upsert([rowOf('2026-11', '2026-11-19'), rowOf('2026-11', '2026-11-01', { grp: G2, previous: false, fees: false })]),
      ),
    ).toBe('ok 2')
    const [g1, g2] = await savedOf(HA)
    expect(g1).toEqual({ ...full, updated_at: AT, fresh: false })
    expect(g2).toMatchObject({ ...rowOf('2026-11', '2026-11-01', { grp: G2, previous: false, fees: false }), fresh: true })
    // 같은 (달, grp)에 더 채운 줄은 덮는다
    await become(A)
    expect(await outcome(() => upsert(rowOf('2026-11', '2026-11-21', { previous: false, fees: false })))).toBe('ok 1')
    expect((await savedOf(HA))[0]).toMatchObject({ ...rowOf('2026-11', '2026-11-21', { previous: false, fees: false }), fresh: true })
  })

  it('AC-1902.2: RLS 그대로 — 데스크·승인 대기·병원 없음·보는 중은 새 열쇠 upsert도 42501이고, 다른 병원 원장은 자기 병원 줄만 쓴다', async () => {
    await put({ hospital_id: HA, ...rowOf('2026-11', '2026-11-20'), updated_at: AT })
    const keep = await dumpOwn()
    for (const [user, headers] of [
      [K, null],
      [J, null],
      [C, null],
      [E, null],
      [A, VIEWING],
    ] as [string, string | null][]) {
      await become(user, headers)
      expect(await outcome(() => upsert(rowOf('2026-11', '2026-11-27'))), user).toBe('error 42501')
    }
    await becomeAnon()
    expect(await outcome(() => upsert(rowOf('2026-11', '2026-11-27')))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(keep)
    await become(B)
    expect(await outcome(() => upsert(rowOf('2026-11', '2026-11-27')))).toBe('ok 1')
    expect((await savedOf(HA))[0]).toEqual({ ...rowOf('2026-11', '2026-11-20'), updated_at: AT, fresh: false })
    expect((await savedOf(HB)).map((r) => [r.month, r.grp, r.loaded_to])).toEqual([['2026-11', G1, '2026-11-27']])
    // 보는 중이면 보는 의원 줄만 보이고, 보는 중이 아니면 자기 줄만
    await become(A, VIEWING)
    expect(await labels()).toEqual(['B'])
    await become(A)
    expect(await labels()).toEqual(['A'])
  })
})

describe('AC-1902.3 데스크 넣기·고치기 desk_upsert_inj_weeks', SLOW, () => {
  it('AC-1902.3: 줄마다 데스크 병원의 (달, grp) 줄을 넣거나 고치고, 같은 달 다른 grp 줄·다른 병원 줄은 그대로다(줄의 hospital_id·updated_at 열쇠는 쓰지 않음)', async () => {
    await put({ hospital_id: HA, ...rowOf('2026-11', '2026-11-20', { grp: G2 }), updated_at: AT })
    await put({ hospital_id: HB, ...rowOf('2026-11', '2026-11-05'), updated_at: AT })
    const keepB = await savedOf(HB)
    await become(K)
    await deskUpsert([
      { ...rowOf('2026-11', '2026-11-20'), hospital_id: HB, updated_at: AT },
      { ...rowOf('2026-10', '2026-10-31', { grp: G3 }), hospital_id: HB },
    ])
    expect(await savedOf(HA)).toEqual([
      { ...rowOf('2026-10', '2026-10-31', { grp: G3 }), updated_at: expect.any(String), fresh: true },
      { ...rowOf('2026-11', '2026-11-20'), updated_at: expect.any(String), fresh: true },
      { ...rowOf('2026-11', '2026-11-20', { grp: G2 }), updated_at: AT, fresh: false },
    ])
    await become(K)
    await deskUpsert([rowOf('2026-11', '2026-11-27')])
    const saved = await savedOf(HA)
    expect(saved.map((r) => [r.month, r.grp, r.loaded_to])).toEqual([
      ['2026-10', G3, '2026-10-31'],
      ['2026-11', G1, '2026-11-27'],
      ['2026-11', G2, '2026-11-20'],
    ])
    expect(saved[1].page).toEqual(pageOf('2026-11', '2026-11-27'))
    expect(saved[2]).toEqual({ ...rowOf('2026-11', '2026-11-20', { grp: G2 }), updated_at: AT, fresh: false })
    expect(await savedOf(HB)).toEqual(keepB)
    // 데스크는 쓴 뒤에도 표를 바로 읽지 못한다(0줄)
    await become(K)
    expect(await labels()).toEqual([])
  })

  it('AC-1902.3: 한 번에 같은 달 여러 묶음을 보내면 묶음마다 한 줄이다', async () => {
    await become(K)
    await deskUpsert([rowOf('2026-11', '2026-11-20', { grp: G2 }), rowOf('2026-11', '2026-11-20'), rowOf('2026-11', '2026-11-20', { grp: G3 })])
    expect((await savedOf(HA)).map((r) => [r.month, r.grp, (r.page as Row).group])).toEqual([
      ['2026-11', G1, NAME_OF[G1]],
      ['2026-11', G3, NAME_OF[G3]],
      ['2026-11', G2, NAME_OF[G2]],
    ])
  })

  it('AC-1902.3: 채움 차례 트리거가 그대로 걸린다(같은 (달, grp)의 덜 채운 줄은 옛 줄·시각 그대로, 다른 grp는 새로 들어감)', async () => {
    await put({ hospital_id: HA, ...rowOf('2026-11', '2026-11-20'), updated_at: AT })
    await become(K)
    await deskUpsert([rowOf('2026-11', '2026-11-20', { fees: false }), rowOf('2026-11', '2026-11-10', { grp: G2, previous: false })])
    const [g1, g2] = await savedOf(HA)
    expect(g1).toEqual({ ...rowOf('2026-11', '2026-11-20'), updated_at: AT, fresh: false })
    expect(g2).toMatchObject({ ...rowOf('2026-11', '2026-11-10', { grp: G2, previous: false }), fresh: true })
  })

  it('AC-1902.3: 표 제약이 그대로 걸린다 — 한 줄이라도 틀리면 23514이고 아무것도 안 바뀐다', async () => {
    await put({ hospital_id: HA, ...rowOf('2026-10', '2026-10-31'), updated_at: AT })
    const keep = await dumpOwn()
    const good = rowOf('2026-11', '2026-11-20', { grp: G2 })
    const page = good.page as Row
    for (const bad of [
      { ...good, grp: 'T0123456789abcdef' },
      { ...good, month: '2026-13' },
      { ...good, loaded_to: '2026-12-01' },
      { ...good, page: { ...page, v: 2 } },
      { ...good, page: { ...page, month: { ...(page.month as Row), to: '2026-11-21' } } },
      { ...good, page: { ...page, pad: 'x'.repeat(70_000) } },
    ]) {
      await become(K)
      await expect(deskUpsert([good, bad]), JSON.stringify(bad).slice(0, 80)).rejects.toMatchObject(CHECK)
      expect(await dumpOwn()).toEqual(keep)
    }
  })

  it('AC-1902.3: 원장·데스크 아님·승인 전 병원 데스크·보는 중·로그인 안 함은 42501이 인자 검사보다 먼저이고, 데스크의 배열 아닌 인자는 22023이다', async () => {
    await put({ hospital_id: HA, ...rowOf('2026-10', '2026-10-31') })
    await put({ hospital_id: HB, ...rowOf('2026-10', '2026-10-31') })
    const keep = await dumpOwn()
    for (const [user, headers] of [
      [A, null],
      [B, null],
      [C, null],
      [J, null],
      [E, null],
      [X, viewHeader(VIEW_KEY_X)],
    ] as [string, string | null][]) {
      for (const list of [[rowOf('2026-11', '2026-11-20', { grp: G2 })], null, {}]) {
        await become(user, headers)
        await expect(deskUpsert(list), `${user} ${JSON.stringify(list)?.slice(0, 20)}`).rejects.toMatchObject(DENIED)
      }
    }
    await becomeAnon()
    await expect(deskUpsert([rowOf('2026-11', '2026-11-20', { grp: G2 })])).rejects.toMatchObject(DENIED)
    for (const list of [null, {}, 'rows', 3]) {
      await become(K)
      await expect(deskUpsert(list), JSON.stringify(list)).rejects.toMatchObject(BAD)
    }
    await become(K)
    expect(await deskUpsert([])).toHaveLength(1)
    expect(await dumpOwn()).toEqual(keep)
    // 보기 머리가 틀리면 X는 HB 데스크 그대로다
    await become(X, viewHeader('not-a-key'))
    await deskUpsert([rowOf('2026-10', '2026-10-31', { grp: G2 })])
    expect((await savedOf(HB)).map((r) => [r.month, r.grp])).toEqual([
      ['2026-10', G1],
      ['2026-10', G2],
    ])
  })
})

describe('AC-1902.4 데스크 표시 desk_inj_week_marks', SLOW, () => {
  it('AC-1902.4: 기간 첫 달~끝 달의 데스크 병원 줄마다(묶음이 여럿이면 여러 줄) month·grp·loaded_to만, 달 차례·같은 달은 grp 차례다', async () => {
    // 일부러 차례를 섞어 심는다
    await put({ hospital_id: HA, ...rowOf('2026-11', '2026-11-20', { grp: G2 }) })
    await put({ hospital_id: HA, ...rowOf('2026-10', '2026-10-31', { grp: G3 }) })
    await put({ hospital_id: HA, ...rowOf('2026-09', '2026-09-30') })
    await put({ hospital_id: HA, ...rowOf('2026-11', '2026-11-18') })
    await put({ hospital_id: HA, ...rowOf('2026-10', '2026-10-31') })
    await put({ hospital_id: HA, ...rowOf('2026-12', '2026-12-02') })
    await put({ hospital_id: HB, ...rowOf('2026-10', '2026-10-15') })
    await become(K)
    expect(await deskMarks('2026-10-15', '2026-11-10')).toEqual([
      { month: '2026-10', grp: G1, loaded_to: '2026-10-31' },
      { month: '2026-10', grp: G3, loaded_to: '2026-10-31' },
      { month: '2026-11', grp: G1, loaded_to: '2026-11-18' },
      { month: '2026-11', grp: G2, loaded_to: '2026-11-20' },
    ])
    await become(K)
    expect(await deskMarks('2026-09-30', '2026-09-30')).toEqual([{ month: '2026-09', grp: G1, loaded_to: '2026-09-30' }])
    await become(K)
    expect(await deskMarks('2027-01-01', '2027-03-31')).toEqual([])
    await become(K)
    const answers = await rows(`select * from public.${DESK_MARKS}('2026-01-01', '2026-12-31')`)
    expect(answers).toHaveLength(6)
    for (const row of answers) expect(Object.keys(row).sort()).toEqual(['grp', 'loaded_to', 'month'])
    const all = JSON.stringify(answers)
    for (const word of ['가짜원장', '가짜묶음', '30000', '15000', 'doctors', 'fees', 'fates', 'amount', '"v"']) expect(all, word).not.toContain(word)
  })

  it('AC-1902.4: 원장·데스크 아님·승인 전 병원 데스크·보는 중·로그인 안 함은 42501이 인자 검사보다 먼저이고, 데스크의 틀린 기간은 22023이다(3,700일은 됨)', async () => {
    await put({ hospital_id: HB, ...rowOf('2026-10', '2026-10-31') })
    for (const [user, headers] of [
      [A, null],
      [B, null],
      [C, null],
      [J, null],
      [E, null],
      [X, viewHeader(VIEW_KEY_X)],
    ] as [string, string | null][]) {
      for (const [from, to] of [
        ['2026-10-01', '2026-11-30'],
        ['2026-11-30', '2026-10-01'],
      ]) {
        await become(user, headers)
        await expect(deskMarks(from, to), `${user} ${from}`).rejects.toMatchObject(DENIED)
      }
    }
    await becomeAnon()
    await expect(deskMarks('2026-10-01', '2026-11-30')).rejects.toMatchObject(DENIED)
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
    // 보기 머리가 틀리면 X는 HB 데스크 그대로다
    await become(X, viewHeader('not-a-key'))
    expect(await deskMarks('2026-10-01', '2026-11-30')).toEqual([{ month: '2026-10', grp: G1, loaded_to: '2026-10-31' }])
  })
})

describe('AC-1902.5 권한 · 정책 · 칸 검사 · 트리거 그대로', SLOW, () => {
  it('AC-1902.5: 기본 열쇠와 데스크 함수 둘의 몸 글자 말고는 표·칸·칸 검사·권한·색인·정책·트리거·함수가 넣기 전과 같다', () => {
    expect(pkOf(first)).toBe(NEW_PK)
    expect(withoutThis(first)).toEqual(withoutThis(before))
  })

  it('AC-1902.5: RLS 켜짐 · authenticated는 읽기와 네 칸(month·grp·loaded_to·page) 넣기·고치기만, anon·PUBLIC은 없고 지우기·비우기 권한 없음', async () => {
    const access = first.access.find((t) => t.relname === TABLE)
    expect(access?.relrowsecurity).toBe(true)
    const acl = (access?.acl as string[] | null) ?? []
    expect(acl.filter((item) => item.startsWith('anon=') || item.startsWith('='))).toEqual([])
    await operator()
    expect(
      await rows(
        `select grantee, privilege_type from information_schema.role_table_grants
         where table_schema = 'public' and table_name = $1 and grantee in ('PUBLIC', 'anon', 'authenticated')
         order by grantee, privilege_type`,
        [TABLE],
      ),
    ).toEqual([{ grantee: 'authenticated', privilege_type: 'SELECT' }])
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
    // 지우기는 원장에게도 권한 없음
    await put({ hospital_id: HA, ...rowOf('2026-11', '2026-11-20') })
    await become(A)
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('error 42501')
  })

  it('AC-1902.5: 정책 다섯(지우기 없음)·채움 차례 트리거 하나가 그대로 있고, 트리거 함수는 누구도 실행 권한이 없다', () => {
    const mine = first.policies.filter((p) => p.schemaname === 'public' && p.tablename === TABLE)
    expect(mine.map((p) => p.policyname).sort()).toEqual([...POLICIES].sort())
    expect(mine.some((p) => p.cmd === 'DELETE')).toBe(false)
    expect(first.triggers.filter((t) => bare(t.tbl) === TABLE).map((t) => t.tgname)).toEqual([TRIGGER_FN])
    const fn = fnOf(first, `${TRIGGER_FN}()`)
    expect(fn).toBeDefined()
    for (const role of ['anon', 'authenticated']) expect(aclHas(fn?.acl, role), role).toBe(false)
    expect(((fn?.acl as string[] | null) ?? []).some((item) => item.startsWith('='))).toBe(false)
  })

  it.each(DESK_FUNCTIONS)('AC-1902.5: 함수 %s 언어 %s · 정의자 %s · 변동성 %s · 답 %s, search_path 빔, authenticated만 부름(PUBLIC·anon 없음)', (fn, lang, definer, volatile, result) => {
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
    // 몸 글자는 바뀌었다(새 열쇠 · grp 차례)
    expect(squash(found?.def)).not.toBe(squash(fnOf(before, fn)?.def))
  })

  it('AC-1902.5: 칸 검사 그대로 — 몸 글자(page::text)가 65,536바이트까지는 들어가고 65,537바이트면 23514, 틀린 달·grp·끝 날·판 번호도 23514다', async () => {
    const base = rowOf('2026-11', '2026-11-20', { grp: G2 })
    const page = base.page as Row
    const padded = (pad: string) => ({ ...base, page: { ...page, pad } })
    await operator()
    const [{ n }] = await rows(`select octet_length($1::jsonb::text) as n`, [JSON.stringify(padded('').page)])
    const room = 65_536 - Number(n)
    expect(room).toBeGreaterThan(1000)
    await become(A)
    expect(await outcome(() => upsert(padded('x'.repeat(room + 1))))).toBe('error 23514')
    for (const bad of [
      { ...base, month: '2026-13' },
      { ...base, grp: 'tFEDCBA9876543210' },
      { ...base, loaded_to: '2026-12-01' },
      { ...base, page: { ...page, v: 2 } },
    ]) {
      await become(A)
      expect(await outcome(() => upsert(bad)), JSON.stringify(bad).slice(0, 60)).toBe('error 23514')
    }
    expect(await dumpOwn()).toEqual([])
    await become(A)
    expect(await outcome(() => upsert(padded('x'.repeat(room))))).toBe('ok 1')
    await operator()
    expect(await rows(`select octet_length(page::text) as n from public.${TABLE}`)).toEqual([{ n: 65_536 }])
  })
})

describe('AC-1902.6 두 번 돌려도 같음 · 다른 표·함수 그대로', SLOW, () => {
  it('AC-1902.6: 두 번째 실행이 오류 없이 끝나고, 열쇠·칸·제약·정책·권한·트리거·함수 모양이 첫 실행 뒤와 같다', () => {
    expect(pkOf(second)).toBe(NEW_PK)
    expect(second).toEqual(first)
  })

  it('AC-1902.6: 두 번째 실행 전에 있던 줄(같은 달 다른 묶음까지)은 칸·값·저장 시각이 그대로다', () => {
    expect(firstOwn).toHaveLength(SEED_OLD.length + SEED_NEW.length)
    expect(firstOwn.filter((r) => r.hospital_id === HA && r.month === '2026-11').map((r) => [r.grp, r.updated_at])).toEqual([
      [G1, AT],
      [G3, AT2],
      [G2, AT2],
    ])
    expect(secondOwn).toEqual(firstOwn)
  })

  it('AC-1902.6: 이 파일 전에 있던 다른 표 줄(병원·관리자·데스크·보기 줄)은 그대로다', () => {
    expect(pkOf(first)).toBe(NEW_PK)
    expect(firstRows).toEqual(preRows)
    expect(secondRows).toEqual(preRows)
  })

  it('AC-1902.6: 다른 표·함수는 바뀌지 않는다 — 새로 생긴 표·함수가 없고, 이 표 밖 모양은 넣기 전과 같다', () => {
    expect(pkOf(first)).toBe(NEW_PK)
    expect(first.access.map((a) => a.relname)).toEqual(before.access.map((a) => a.relname))
    expect(first.functions.map((f) => f.fn)).toEqual(before.functions.map((f) => f.fn))
    const outside = (shape: Shape) => ({
      columns: shape.columns.filter((c) => c.table_name !== TABLE),
      constraints: shape.constraints.filter((c) => bare(c.tbl) !== TABLE),
      access: shape.access.filter((a) => a.relname !== TABLE),
      indexes: shape.indexes.filter((i) => i.tablename !== TABLE),
      policies: shape.policies.filter((p) => p.tablename !== TABLE),
      triggers: shape.triggers.filter((t) => bare(t.tbl) !== TABLE),
      functions: shape.functions.filter((f) => !DESK_FN_NAMES.includes(fnName(f.fn))),
    })
    expect(outside(first)).toEqual(outside(before))
    expect(outside(second)).toEqual(outside(before))
  })
})
