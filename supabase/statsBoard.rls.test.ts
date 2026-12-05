import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 통계 탭 새 SQL(spec stats-board REQ-10008, design.md §6): stats_snapshots 넓히기(ytd 열쇠 · board 칸 · board 몸 1,048,576바이트),
// 새 표 넷(stats_report_templates · stats_ad_costs · stats_doctor_goals · stats_group_goals), 정의자 함수 stats_peer_medians.
// statsSnapshots.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 운영자가 SQL Editor에 붙일 migration 파일을
// **지금 모든 migration**(파일 이름 차례 — stats_snapshots·admin_view·desk 포함) → 이 파일 → 이 파일 그대로 돌린다.
// 실제 Supabase에는 붙지 않는다. Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 내고, 요청 머리(PostgREST의 request.headers)는
// set_config로 흉내 낸다. 여섯 갈래: 원장 · 다른 병원 원장 · 데스크 · anon · 승인 전 · 관리자 보는 중.
// 병원·사람·메일·원장님 코드·묶음 열쇠·숫자는 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261206000000_stats_board.sql'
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
const P1 = '00000000-0000-4000-8000-0000000000a2' // 승인된 병원 원장(비슷한 병원 시험용) 넷
const P2 = '00000000-0000-4000-8000-0000000000a3'
const P3 = '00000000-0000-4000-8000-0000000000a4'
const P4 = '00000000-0000-4000-8000-0000000000a5'
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 병원 HC 원장
const R = '00000000-0000-4000-8000-0000000000e1' // 거절된 병원 HR 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크(병원 줄 없음)
const X = '00000000-0000-4000-8000-0000000000b9' // 관리자이면서 HB의 데스크(병원 줄 없음)
const E = '00000000-0000-4000-8000-0000000000e9' // 병원 줄도 데스크 줄도 없음
const USERS = [A, B, F, P1, P2, P3, P4, C, R, K, X, E]
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const HF = hospitalOf(F)
const HP1 = hospitalOf(P1)
const HP2 = hospitalOf(P2)
const HP3 = hospitalOf(P3)
const HP4 = hospitalOf(P4)
const HC = hospitalOf(C)
const HR = hospitalOf(R)
const STATUS: Record<string, 'approved' | 'pending' | 'rejected'> = {
  [A]: 'approved',
  [B]: 'approved',
  [F]: 'approved',
  [P1]: 'approved',
  [P2]: 'approved',
  [P3]: 'approved',
  [P4]: 'approved',
  [C]: 'pending',
  [R]: 'rejected',
}
const EMAIL: Record<string, string> = {
  [A]: 'a-admin@fake.test',
  [B]: 'b-clinic@fake.test',
  [F]: 'f-clinic@fake.test',
  [P1]: 'p1-clinic@fake.test',
  [P2]: 'p2-clinic@fake.test',
  [P3]: 'p3-clinic@fake.test',
  [P4]: 'p4-clinic@fake.test',
  [C]: 'c-clinic@fake.test',
  [R]: 'r-clinic@fake.test',
  [K]: 'desk-a@fake.test',
  [X]: 'desk-x@fake.test',
  [E]: 'e-user@fake.test',
}
const LABEL: Record<string, string> = { [HA]: 'A', [HB]: 'B', [HF]: 'F', [HP1]: 'P1', [HP2]: 'P2', [HP3]: 'P3', [HP4]: 'P4', [HC]: 'C', [HR]: 'R' }
const VIEW_KEY = '30000000-0000-4000-8000-000000000001' // A가 HB를 보는 보기 줄(운영자가 심음)
const VIEW_KEY_X = '30000000-0000-4000-8000-000000000002' // X가 HA를 보는 보기 줄(운영자가 심음)
const viewHeader = (key: string) => JSON.stringify({ 'x-ssk-view': key })
const VIEWING = viewHeader(VIEW_KEY)
const VIEWING_X = viewHeader(VIEW_KEY_X)

type Row = Record<string, unknown>
const UTC_TEXT = `to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`
const SLOW = { timeout: 120_000 }
const DENIED = { code: '42501' }
const AT = '2026-11-20T01:00:00.000Z' // 옛 저장 시각(운영자가 심음)

// ── 이 파일이 손대는 것(design.md §6) ─────────────────────────────────
const SNAP = 'stats_snapshots'
const TPL = 'stats_report_templates'
const AD = 'stats_ad_costs'
const DOC = 'stats_doctor_goals'
const GRP = 'stats_group_goals'
const PEER_FN = 'stats_peer_medians'
const VIEW_POLICY = '관리자 보는 의원 읽기'
const GUARD_POLICY = '보는 중에는 그 의원만 · 쓰기 없음'
const TOUCH_TRIGGER = 'stats_report_templates_touch'
// stats_snapshots에서 지우고 다시 만드는 제약 셋(짝 검사 stats_snapshots_pair_check는 그대로)
const SNAP_CHANGED = ['stats_snapshots_period_key_check', 'stats_snapshots_part_check', 'stats_snapshots_body_check']
const MY_HOSPITAL = expect.stringMatching(/^(public\.)?my_hospital_id\(\)$/)
// 여러 브랜치가 같이 쓰는 함수(cross-branch C1). 앞 migration과 글자가 같아야 한다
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

const TEMPLATES = ['monthly', 'weekly', 'marketing', 'sentence', 'monthreport', 'injweek']
type Spec = {
  table: string
  own: string // 내 병원 정책 이름(읽기·넣기·고치기·지우기 한 정책)
  columns: unknown[][] // [칸, data_type, udt_name, is_nullable, 기본값]
  write: string[] // 넣기·고치기 칸 권한
  key: string[] // 기본 키에서 hospital_id 뒤 칸
  constraints: string[] // 기본 키·바깥 키·검사 이름
  row: (n: number) => Row // 보내는 줄(쓰기 칸만). n이 다르면 열쇠가 다르다
  change: string // 원장이 고치는 문장의 set 부분
  touch: boolean // updated_at 칸이 있고 고치면 지금으로 바뀜
}
const ID = (table: string, column: string) => `${table}_${column}_check`
const SPECS: Spec[] = [
  {
    table: TPL,
    own: '내 병원 보고 틀만',
    columns: [
      ['hospital_id', 'uuid', 'uuid', 'NO', MY_HOSPITAL],
      ['tpl', 'text', 'text', 'NO', null],
      ['items', 'ARRAY', '_text', 'NO', null],
      ['updated_at', 'timestamp with time zone', 'timestamptz', 'NO', 'now()'],
    ],
    write: ['tpl', 'items'],
    key: ['tpl'],
    constraints: [`${TPL}_pkey`, `${TPL}_hospital_id_fkey`, ID(TPL, 'tpl'), ID(TPL, 'items')],
    row: (n) => ({ tpl: TEMPLATES[n], items: ['c1', 'c53a', 'cRX'] }),
    change: `items = array['c2', 'c101']`,
    touch: true,
  },
  {
    table: AD,
    own: '내 병원 광고비만',
    columns: [
      ['hospital_id', 'uuid', 'uuid', 'NO', MY_HOSPITAL],
      ['month', 'text', 'text', 'NO', null],
      ['amount', 'bigint', 'int8', 'NO', null],
    ],
    write: ['month', 'amount'],
    key: ['month'],
    constraints: [`${AD}_pkey`, `${AD}_hospital_id_fkey`, ID(AD, 'month'), ID(AD, 'amount')],
    row: (n) => ({ month: `2026-${String(n + 1).padStart(2, '0')}`, amount: 1_500_000 }),
    change: 'amount = amount + 1',
    touch: false,
  },
  {
    table: DOC,
    own: '내 병원 원장님 목표만',
    columns: [
      ['hospital_id', 'uuid', 'uuid', 'NO', MY_HOSPITAL],
      ['month', 'text', 'text', 'NO', null],
      ['doctor', 'text', 'text', 'NO', null],
      ['visits', 'integer', 'int4', 'YES', null],
      ['new_patients', 'integer', 'int4', 'YES', null],
      ['revenue', 'bigint', 'int8', 'YES', null],
    ],
    write: ['month', 'doctor', 'visits', 'new_patients', 'revenue'],
    key: ['month', 'doctor'],
    constraints: [
      `${DOC}_pkey`,
      `${DOC}_hospital_id_fkey`,
      ID(DOC, 'month'),
      ID(DOC, 'doctor'),
      ID(DOC, 'visits'),
      ID(DOC, 'new_patients'),
      ID(DOC, 'revenue'),
      ID(DOC, 'goal'),
    ],
    row: (n) => ({ month: '2026-11', doctor: `D0${n + 1}`, visits: 900, new_patients: 40, revenue: 45_000_000 }),
    change: 'visits = visits + 1',
    touch: false,
  },
  {
    table: GRP,
    own: '내 병원 묶음 주 목표만',
    columns: [
      ['hospital_id', 'uuid', 'uuid', 'NO', MY_HOSPITAL],
      ['grp', 'text', 'text', 'NO', null],
      ['weekly', 'integer', 'int4', 'NO', null],
    ],
    write: ['grp', 'weekly'],
    key: ['grp'],
    constraints: [`${GRP}_pkey`, `${GRP}_hospital_id_fkey`, ID(GRP, 'grp'), ID(GRP, 'weekly')],
    row: (n) => ({ grp: `가짜묶음${n + 1}`, weekly: 50 }),
    change: 'weekly = weekly + 1',
    touch: false,
  },
]
const NEW_TABLES = SPECS.map((s) => s.table)

// ── 저장본 줄(모두 지어낸 것) ───────────────────────────────────────────
const SIG1 = 's0123456789abcdef'
const spanOf = (key: string, asOf: string) =>
  key === 'all'
    ? { from: '2025-01-01', to: asOf, prevFrom: null, prevTo: null }
    : { from: `${asOf.slice(0, 8)}01`, to: asOf, prevFrom: '2025-10-01', prevTo: '2025-10-31' }
const bodyOf = (n: number) => ({ v: 1, doctors: [{ name: '가짜원장', n, amount: n * 15_000 }] })
const boardOf = (peer: unknown) => ({ v: 1, totals: { summary: { peer } } })
/** 보내는 저장본 줄(SnapshotRow의 표 모양): 여섯 칸 */
const snapRow = (key: string, part: string, asOf: string, body: unknown = part === 'board' ? boardOf({}) : bodyOf(1)): Row => ({
  period_key: key,
  part,
  as_of: asOf,
  span: spanOf(key, asOf),
  sig: SIG1,
  body,
})
// 이 파일 전에 있던 저장본 줄(새 SQL 뒤에도 그대로여야 한다)
const OLD_SNAPSHOTS: [string, string, string][] = [
  [HA, 'q30d', 'bit'],
  [HA, 'm11', 'rx'],
  [HB, 'all', 'report'],
]

// ── 비슷한 병원 가운데값 ─────────────────────────────────────────────
const PEER_METRICS = ['visits', 'newPatients', 'revenuePerVisit', 'revisit30', 'onceRate', 'perDay'] as const
const peerOf = (k: number): Record<string, number> => ({
  visits: 1000 + k * 100,
  newPatients: 50 + k,
  revenuePerVisit: 30_000 + k * 1000,
  revisit30: 40 + k / 2,
  onceRate: 20.5 + k,
  perDay: 40 + k,
})
/** k번 병원 값이 가운데값인 답(지표 차례 그대로, 가운데값은 글자로 읽음) */
const medianRows = (k: number, n: number, only: readonly string[] = PEER_METRICS) =>
  PEER_METRICS.filter((metric) => only.includes(metric)).map((metric) => ({ metric, median: String(peerOf(k)[metric]), n }))

let db: PGlite
type Shape = Awaited<ReturnType<typeof shapeOf>>
let before: Shape
let first: Shape
let second: Shape
let preSnaps: Row[]
let firstSnaps: Row[]
let firstAll: Record<string, Row[]>
let secondAll: Record<string, Row[]>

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
function send(table: string, row: Row) {
  const columns = Object.keys(row).join(', ')
  return db.query<Row>(`insert into public.${table} (${columns}) select ${columns} from json_populate_record(null::public.${table}, $1::json)`, [
    JSON.stringify(row),
  ])
}

/** 지금 역할로 supabase-js upsert(rows, { onConflict: 'hospital_id,…열쇠' }) — 보낸 칸만 넣고 보낸 칸만 DO UPDATE SET에 둔다 */
function upsert(spec: Spec, list: Row[]) {
  const keys = Object.keys(list[0])
  const columns = keys.join(', ')
  const set = keys.map((c) => `${c} = excluded.${c}`).join(', ')
  return db.query<Row>(
    `insert into public.${spec.table} (${columns}) select ${columns} from json_populate_recordset(null::public.${spec.table}, $1::json)
     on conflict (${['hospital_id', ...spec.key].join(', ')}) do update set ${set}`,
    [JSON.stringify(list)],
  )
}

/** 운영자가 줄 하나(RLS·칸 권한을 건너뛴다) */
async function put(table: string, row: Row) {
  await operator()
  await send(table, row)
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
    [HB, X],
  ]) {
    await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, $2)`, [h, EMAIL[user]])
  }
  await db.query(`insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3), ($4, $5, $6)`, [VIEW_KEY, A, HB, VIEW_KEY_X, X, HA])
}

/** 지금 역할로 그 표의 줄이 어느 병원 것인지(병원 글자, 줄마다) */
async function labels(table: string) {
  return (await rows(`select hospital_id from public.${table}`)).map((r) => LABEL[String(r.hospital_id)] ?? '?').sort()
}

/** 운영자 눈으로 본 새 표 줄 전부(병원·열쇠 차례) */
async function dump(spec: Spec) {
  await operator()
  return rows(`select * from public.${spec.table} order by hospital_id, ${spec.key.join(', ')}`)
}

/** 운영자 눈으로 본 저장본 줄 전부(병원·열쇠·칸 차례, 날짜·시각은 글자) */
async function dumpSnaps() {
  await operator()
  return rows(
    `select hospital_id, period_key, part, as_of::text as as_of, span, sig, body, ${UTC_TEXT} as updated_at
       from public.${SNAP} order by hospital_id, period_key, part`,
  )
}

/** 운영자 눈으로 본 한 병원 저장본(열쇠·칸 차례) */
async function savedOf(hospital: string) {
  await operator()
  return rows(`select period_key, part, as_of::text as as_of, body from public.${SNAP} where hospital_id = $1 order by period_key, part`, [hospital])
}

/** 저장본과 새 표 넷 줄 전부(표가 하나라도 없으면 던진다) */
async function dumpAll() {
  const all: Record<string, Row[]> = { [SNAP]: await dumpSnaps() }
  for (const spec of SPECS) all[spec.table] = await dump(spec)
  return all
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
const isNew = (table: unknown) => NEW_TABLES.includes(bare(table))
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** 이 파일이 더하거나 바꾼 것(새 표 넷과 그 칸·제약·권한·색인·정책·트리거, stats_snapshots 제약 셋, 새 함수)을 뺀 모양.
 * my_hospital_id()(C1 다시 만들기)와 stats_snapshots의 칸·짝 검사·권한·정책·트리거는 그대로 견준다 */
function withoutThis(shape: Shape): Shape {
  return {
    columns: shape.columns.filter((c) => !isNew(c.table_name)),
    constraints: shape.constraints.filter((c) => !isNew(c.tbl) && !SNAP_CHANGED.includes(String(c.conname))),
    access: shape.access.filter((a) => !isNew(a.relname)),
    indexes: shape.indexes.filter((i) => !isNew(i.tablename)),
    policies: shape.policies.filter((p) => !isNew(p.tablename)),
    triggers: shape.triggers.filter((t) => !isNew(t.tbl)),
    functions: shape.functions.filter((f) => fnName(f.fn) !== PEER_FN),
  }
}

const peers = (key: string | null) => rows(`select metric, median::text as median, n from public.${PEER_FN}($1)`, [key])
/** 운영자가 병원 board 줄 하나(같은 열쇠·칸이면 몸만 바꿈) */
async function putBoard(hospital: string, key: string, peer: unknown, part = 'board') {
  await operator()
  await db.query(
    `insert into public.${SNAP} (hospital_id, period_key, part, as_of, span, sig, body) values ($1, $2, $3, '2026-12-04', $4::jsonb, $5, $6::jsonb)
     on conflict (hospital_id, period_key, part) do update set body = excluded.body`,
    [hospital, key, part, JSON.stringify(spanOf(key, '2026-12-04')), SIG1, JSON.stringify(part === 'board' ? boardOf(peer) : { ...bodyOf(1), totals: { summary: { peer } } })],
  )
}

beforeAll(async () => {
  db = await PGlite.create()
  await migrate(db)
  await resetData()
  for (const [h, key, part] of OLD_SNAPSHOTS) await put(SNAP, { hospital_id: h, ...snapRow(key, part, '2026-11-30'), updated_at: AT })
  before = await shapeOf(db)
  preSnaps = await dumpSnaps()
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  firstSnaps = await dumpSnaps()
  // 두 번째 실행이 지우거나 바꾸지 않는지 볼 줄(새 표 넷 · ytd board). 파일이 아직 없으면 표가 없다 — 빈 묶음으로 두어 그 시험만 실패하게
  for (const spec of SPECS) {
    await put(spec.table, { hospital_id: HA, ...spec.row(0), ...(spec.touch ? { updated_at: AT } : {}) }).catch(() => undefined)
  }
  await put(SNAP, { hospital_id: HA, ...snapRow('ytd', 'board', '2026-11-30'), updated_at: AT }).catch(() => undefined)
  firstAll = await dumpAll().catch(() => ({}))
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  secondAll = await dumpAll().catch(() => ({}))
}, 300_000)

afterAll(async () => {
  await db.close()
})

// 시험마다 빈 표에서 시작한다. 운영자(superuser)는 RLS를 건너뛴다
beforeEach(async () => {
  await resetData()
}, 60_000)

describe('AC-10008.1 파일 · 두 번 붙여도 되는 문장', SLOW, () => {
  it('AC-10008.1: 시험 사슬은 이 파일보다 앞인 migration 모두이고, 이 파일이 있으며 줄 끝이 LF이고 머리 주석에 무엇·왜·실행·먼저·두 번·관문·권한·명세 번호가 있다', () => {
    for (const name of [
      '20261028000000_auth.sql',
      '20261030000000_precheck_settings.sql',
      '20261118100000_desk_accounts.sql',
      '20261124000000_admin_view.sql',
      '20261124020000_desk_upload.sql',
      '20261204000000_stats_snapshots.sql',
    ]) {
      expect(CHAIN_NAMES).toContain(name)
    }
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      SNAP,
      ...NEW_TABLES,
      PEER_FN,
      'ytd',
      'board',
      'stats-board',
      'REQ-10008',
      '실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '20261028000000_auth.sql',
      '20261030000000_precheck_settings.sql',
      '20261124000000_admin_view.sql',
      '20261204000000_stats_snapshots.sql',
      '두 번 붙여 넣어도 그대로다',
      '관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      '무엇을 왜',
      '권한:',
      '환자 자료는 들어가지 않는다',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-10008.1: 표는 if not exists로만 만들고 칸·색인·순서표·do 묶음·지우기 문장이 없다', () => {
    const count = (pattern: RegExp) => (TOP.match(pattern) ?? []).length
    for (const table of NEW_TABLES) {
      expect(count(new RegExp(`create\\s+table\\s+if\\s+not\\s+exists\\s+public\\.${table}\\s*\\(`, 'gi')), table).toBe(1)
    }
    expect(count(/create\s+table\b/gi)).toBe(NEW_TABLES.length)
    expect(TOP).not.toMatch(/create\s+table\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+(unique\s+)?index\b/i)
    expect(TOP).not.toMatch(/\bdo\s+''/i)
    expect(TOP).not.toMatch(/add\s+column\b/i)
    expect(TOP).not.toMatch(/\bdrop\s+(table|column|function|schema|type|view|index)\b/i)
    expect(TOP).not.toMatch(/^\s*(drop\s+(?!(policy|trigger)\s+if\s+exists)|truncate|delete|update|insert)\b/im)
    expect(TOP).not.toMatch(/alter\s+default\s+privileges/i)
    expect(TOP).not.toMatch(/\bsequence\b/i)
    // 고치는 표는 저장본과 새 표 넷뿐
    for (const [, target] of TOP.matchAll(/^\s*alter\s+table\s+(\S+)/gim)) expect([SNAP, ...NEW_TABLES].map((t) => `public.${t}`)).toContain(target)
    // 표 권한을 거두고 주는 것은 새 표 넷뿐(저장본 권한은 그대로)
    for (const [, target] of TOP.matchAll(/^\s*(?:revoke|grant)\s+[^;]*?\s+on\s+table\s+(\S+)/gim)) {
      expect(NEW_TABLES.map((t) => `public.${t}`)).toContain(target)
    }
  })

  it('AC-10008.1: 제약은 늘 같은 이름을 먼저 지우고(if exists) 다시 만든다 — 저장본은 열쇠·칸·몸 검사 셋만, 새 표는 검사 모두', () => {
    const adds = [...TOP.matchAll(/alter\s+table\s+(\S+)\s+add\s+constraint\s+(\S+)/gi)]
    const expected = [
      ...SNAP_CHANGED.map((name) => `public.${SNAP} ${name}`),
      ...SPECS.flatMap((spec) => spec.constraints.filter((name) => name.endsWith('_check')).map((name) => `public.${spec.table} ${name}`)),
    ]
    expect(adds.map(([, table, name]) => `${table} ${name}`).sort()).toEqual(expected.sort())
    expect(TOP).not.toMatch(/drop\s+constraint\s+(?!if\s+exists)/i)
    for (const add of adds) {
      const [, table, name] = add
      const drop = TOP.search(new RegExp(`alter\\s+table\\s+${escape(table)}\\s+drop\\s+constraint\\s+if\\s+exists\\s+${escape(name)}\\s*;`, 'i'))
      expect(drop, name).toBeGreaterThan(-1)
      expect(add.index, name).toBeGreaterThan(drop)
    }
  })

  it('AC-10008.1: 정책·트리거는 늘 같은 이름을 먼저 지우고 다시 만들고, 함수는 바꿔 쓰기(my_hospital_id()는 C1 글자 그대로 + stats_peer_medians)뿐이다', () => {
    const count = (pattern: RegExp) => (TOP.match(pattern) ?? []).length
    const policies = [...TOP.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+(\S+)/gi)]
    expect(policies.map(([, name, table]) => `${table} ${name}`).sort()).toEqual(
      SPECS.flatMap((spec) => [spec.own, VIEW_POLICY, GUARD_POLICY].map((name) => `public.${spec.table} ${name}`)).sort(),
    )
    for (const policy of policies) {
      const [, name, table] = policy
      const drop = TOP.indexOf(`drop policy if exists "${name}" on ${table};`)
      expect(drop, `${table} ${name}`).toBeGreaterThan(-1)
      expect(policy.index, `${table} ${name}`).toBeGreaterThan(drop)
    }
    // 트리거는 보고 틀 updated_at 하나(지금 있는 공용 touch_updated_at()을 부름), 만들기 전에 늘 같은 이름을 지운다
    const triggers = [...TOP.matchAll(/create\s+trigger\s+(\S+)\s+before\s+update\s+on\s+(\S+)\s+for\s+each\s+row\s+execute\s+function\s+(\S+?)\(/gi)]
    expect(triggers.map(([, name, table, fn]) => [name, table, fn])).toEqual([[TOUCH_TRIGGER, `public.${TPL}`, 'public.touch_updated_at']])
    expect(count(/create\s+(or\s+replace\s+)?(constraint\s+)?trigger\b/gi)).toBe(1)
    const dropTrigger = TOP.search(new RegExp(`drop\\s+trigger\\s+if\\s+exists\\s+${TOUCH_TRIGGER}\\s+on\\s+public\\.${TPL}\\s*;`, 'i'))
    expect(dropTrigger).toBeGreaterThan(-1)
    expect(TOP.search(/create\s+trigger\b/i)).toBeGreaterThan(dropTrigger)
    // 함수
    expect(MIGRATION).toContain(C1)
    const made = [...TOP.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(\S+?)\(/gi)].map(([, fn]) => fn)
    expect(made.sort()).toEqual(['public.my_hospital_id', `public.${PEER_FN}`])
    expect(count(/create\s+or\s+replace\s+function\b/gi)).toBe(2)
    expect(SQL).not.toMatch(/(alter|drop)\s+function\b/i)
    for (const [, target] of TOP.matchAll(/\bon\s+function\s+(\S+?)\(/gi)) expect(['public.my_hospital_id', `public.${PEER_FN}`]).toContain(target)
  })

  it('AC-10008.3: 새 표마다 RLS를 켜고, 기본 권한을 public·anon·authenticated 모두에서 먼저 거둔 뒤 필요한 것만 준다(함수도)', () => {
    for (const table of NEW_TABLES) {
      expect(TOP, table).toMatch(new RegExp(`alter\\s+table\\s+public\\.${table}\\s+enable\\s+row\\s+level\\s+security\\s*;`, 'i'))
      const revoke = TOP.search(new RegExp(`revoke\\s+all\\s+on\\s+table\\s+public\\.${table}\\s+from\\s+public\\s*,\\s*anon\\s*,\\s*authenticated\\s*;`, 'i'))
      const grant = TOP.search(new RegExp(`\\bgrant\\s+[^;]*\\bon\\s+table\\s+public\\.${table}\\b`, 'i'))
      expect(revoke, table).toBeGreaterThan(-1)
      expect(grant, table).toBeGreaterThan(revoke)
    }
    const revokeFn = TOP.search(new RegExp(`revoke\\s+all\\s+on\\s+function\\s+public\\.${PEER_FN}\\(text\\)\\s+from\\s+public\\s*,\\s*anon\\s*,\\s*authenticated\\s*;`, 'i'))
    const grantFn = TOP.search(new RegExp(`grant\\s+execute\\s+on\\s+function\\s+public\\.${PEER_FN}\\(text\\)\\s+to\\s+authenticated\\s*;`, 'i'))
    expect(revokeFn).toBeGreaterThan(-1)
    expect(grantFn).toBeGreaterThan(revokeFn)
  })
})

describe('AC-10008.1 두 번 돌려도 같음 · 이 파일 밖은 안 바뀜', SLOW, () => {
  it('AC-10008.1: 두 번째 실행이 오류 없이 끝나고, 표·칸·제약·정책·권한·트리거·함수 모양과 줄이 첫 실행 뒤와 같다(넣어 둔 줄·시각 그대로)', () => {
    expect(second).toEqual(first)
    // 첫 실행 뒤 넣은 줄: 새 표마다 HA 한 줄 + 저장본 ytd board 한 줄(옛 줄 셋과 함께)
    expect(Object.keys(firstAll).sort()).toEqual([SNAP, ...NEW_TABLES].sort())
    for (const spec of SPECS) expect(firstAll[spec.table], spec.table).toEqual([expect.objectContaining({ hospital_id: HA, ...spec.row(0) })])
    expect(firstAll[TPL][0].updated_at).toEqual(new Date(AT))
    expect(firstAll[SNAP].map((r) => [LABEL[String(r.hospital_id)], r.period_key, r.part, r.updated_at])).toEqual([
      ['A', 'm11', 'rx', AT],
      ['A', 'q30d', 'bit', AT],
      ['A', 'ytd', 'board', AT],
      ['B', 'all', 'report', AT],
    ])
    expect(secondAll).toEqual(firstAll)
  })

  it('AC-10008.2: 이 파일 전에 있던 저장본 줄은 새 SQL 뒤에도 그대로다(몸·저장 시각까지)', () => {
    expect(preSnaps).toHaveLength(OLD_SNAPSHOTS.length)
    expect(firstSnaps).toEqual(preSnaps)
  })

  it('AC-10008.1: 새 표 넷 · 저장본 제약 셋 · 새 함수 밖의 표·칸·제약·색인·트리거·정책·권한·함수는 하나도 바뀌지 않는다(C1 다시 만들기도 그대로)', () => {
    expect(withoutThis(first)).toEqual(withoutThis(before))
    expect(withoutThis(second)).toEqual(withoutThis(before))
    // 정말 생겼다(빈 파일로 이 시험만 통과하지 않게)
    for (const table of NEW_TABLES) {
      expect(first.access.map((a) => a.relname), table).toContain(table)
      expect(before.access.map((a) => a.relname), table).not.toContain(table)
    }
    const added = first.functions.map((f) => fnName(f.fn)).filter((name) => !before.functions.some((b) => fnName(b.fn) === name))
    expect(added).toEqual([PEER_FN])
  })
})

describe('AC-10008.2 저장본 넓히기(ytd 열쇠 · board 칸)', SLOW, () => {
  it('AC-10008.2: 열쇠 검사에 ytd, 칸 검사에 board, 몸 크기에 board 1,048,576이 들어가고 짝 검사 · 다른 제약은 그대로다', () => {
    const defs = (shape: Shape) =>
      Object.fromEntries(
        shape.constraints.filter((c) => bare(c.tbl) === SNAP && !/^NOT NULL /.test(String(c.def))).map((c) => [String(c.conname), squash(c.def)]),
      )
    const now = defs(first)
    const old = defs(before)
    expect(Object.keys(now).sort()).toEqual(Object.keys(old).sort())
    expect(now.stats_snapshots_period_key_check).toContain("'^(q7d|q30d|q90d|q12m|m(0[1-9]|1[0-2])|ytd|all)$'")
    expect(now.stats_snapshots_part_check).toMatch(/'bit'.*'split'.*'rx'.*'wide'.*'report'.*'board'/)
    expect(now.stats_snapshots_body_check).toMatch(/'board'::text THEN 1048576/)
    for (const bytes of ['131072', '262144', '1048576', '65536', '32768']) expect(now.stats_snapshots_body_check, bytes).toContain(bytes)
    expect(now.stats_snapshots_body_check).toMatch(/IS TRUE/)
    for (const name of Object.keys(old).filter((n) => !SNAP_CHANGED.includes(n))) expect(now[name], name).toBe(old[name])
    expect(now.stats_snapshots_pair_check).toMatch(/period_key = 'all'.*'wide'.*'report'.*IS TRUE/)
  })

  it.each([
    ['ytd · bit', snapRow('ytd', 'bit', '2026-11-30')],
    ['ytd · split', snapRow('ytd', 'split', '2026-11-30')],
    ['ytd · rx', snapRow('ytd', 'rx', '2026-11-30')],
    ['ytd · board', snapRow('ytd', 'board', '2026-11-30')],
    ['q7d · board', snapRow('q7d', 'board', '2026-12-04')],
    ['q30d · board', snapRow('q30d', 'board', '2026-12-04')],
    ['q90d · board', snapRow('q90d', 'board', '2026-12-04')],
    ['q12m · board', snapRow('q12m', 'board', '2026-11-30')],
    ['m01 · board', snapRow('m01', 'board', '2026-01-31')],
    ['m12 · board', snapRow('m12', 'board', '2026-12-04')],
    ['q30d · bit(옛 칸)', snapRow('q30d', 'bit', '2026-12-04')],
    ['all · wide(옛 칸)', snapRow('all', 'wide', '2026-12-04')],
  ])('AC-10008.2: 원장이 %s 줄을 넣으면 들어간다', async (_what, row) => {
    await become(A)
    expect(await outcome(() => send(SNAP, row))).toBe('ok 1')
    await become(A)
    expect(await rows(`select period_key, part, as_of::text as as_of, span, sig, body from public.${SNAP}`)).toEqual([row])
  })

  it.each([
    ['all · board(짝 검사)', snapRow('all', 'board', '2026-12-04')],
    ['ytd · wide(짝 검사)', snapRow('ytd', 'wide', '2026-11-30')],
    ['ytd · report(짝 검사)', snapRow('ytd', 'report', '2026-11-30')],
    ['열쇠가 대문자 YTD', snapRow('YTD', 'bit', '2026-11-30')],
    ['열쇠가 ytd1', snapRow('ytd1', 'bit', '2026-11-30')],
    ['열쇠가 ytd 뒤 빈칸', snapRow('ytd ', 'bit', '2026-11-30')],
    ['칸이 대문자 Board', snapRow('q30d', 'Board', '2026-12-04')],
    ['칸이 boards', snapRow('q30d', 'boards', '2026-12-04')],
    ['board 몸의 v가 2', snapRow('q30d', 'board', '2026-12-04', { v: 2, totals: {} })],
    ['board 몸이 배열', snapRow('q30d', 'board', '2026-12-04', [{ v: 1 }])],
  ])('AC-10008.2: %s이면 23514로 막힌다', async (_what, row) => {
    await become(A)
    expect(await outcome(() => send(SNAP, row))).toBe('error 23514')
    expect(await dumpSnaps()).toEqual([])
  })

  it.each([
    ['board', 'q30d', 1_048_576],
    ['rx', 'q30d', 1_048_576],
    ['bit', 'ytd', 131_072],
    ['split', 'ytd', 262_144],
    ['wide', 'all', 65_536],
    ['report', 'all', 32_768],
  ])('AC-10008.2: %s 칸(%s) 몸 글자가 %i바이트까지는 들어가고 1바이트 넘으면 23514로 막힌다', async (part, key, limit) => {
    const padded = (pad: string) => ({ ...snapRow(key, part, '2026-11-30'), body: { v: 1, pad } })
    await operator()
    const [{ n }] = await rows(`select octet_length($1::jsonb::text) as n`, [JSON.stringify(padded('').body)])
    const room = limit - Number(n)
    await become(A)
    expect(await outcome(() => send(SNAP, padded('x'.repeat(room + 1))))).toBe('error 23514')
    expect(await dumpSnaps()).toEqual([])
    await become(A)
    expect(await outcome(() => send(SNAP, padded('x'.repeat(room))))).toBe('ok 1')
    await operator()
    expect(await rows(`select part, octet_length(body::text) as n from public.${SNAP}`)).toEqual([{ part, n: limit }])
  })

  it('AC-10008.2: 원장 upsert와 데스크 길(desk_upsert_snapshots)로 board · ytd 줄이 같이 저장된다', async () => {
    await become(A)
    const list = [snapRow('ytd', 'bit', '2026-11-30'), snapRow('ytd', 'board', '2026-11-30'), snapRow('q30d', 'board', '2026-12-04')]
    expect(
      await outcome(() =>
        db.query(
          `insert into public.${SNAP} (period_key, part, as_of, span, sig, body)
           select period_key, part, as_of, span, sig, body from json_populate_recordset(null::public.${SNAP}, $1::json)
           on conflict (hospital_id, period_key, part) do update set as_of = excluded.as_of, body = excluded.body`,
          [JSON.stringify(list)],
        ),
      ),
    ).toBe('ok 3')
    await become(K)
    await rows(`select public.desk_upsert_snapshots($1::jsonb)`, [JSON.stringify([snapRow('ytd', 'rx', '2026-11-30'), snapRow('q7d', 'board', '2026-12-04')])])
    expect((await savedOf(HA)).map((r) => [r.period_key, r.part])).toEqual([
      ['q30d', 'board'],
      ['q7d', 'board'],
      ['ytd', 'bit'],
      ['ytd', 'board'],
      ['ytd', 'rx'],
    ])
    // 데스크 저장 표시에도 board · ytd 줄이 보인다(몸 없음)
    await become(K)
    expect((await rows(`select period_key, part from public.desk_snapshot_marks()`)).map((r) => `${r.period_key} ${r.part}`)).toEqual([
      'q30d board',
      'q7d board',
      'ytd bit',
      'ytd board',
      'ytd rx',
    ])
  })
})

describe('AC-10008.3 새 표 넷 모양 · 권한', SLOW, () => {
  it.each(SPECS)('AC-10008.3: $table 칸은 정해 둔 것뿐이고 hospital_id 기본값은 내 병원이다(환자 칸 없음)', (spec) => {
    expect(
      first.columns.filter((c) => c.table_name === spec.table).map((c) => [c.column_name, c.data_type, c.udt_name, c.is_nullable, c.column_default]),
    ).toEqual(spec.columns)
  })

  it.each(SPECS)('AC-10008.3: $table 제약은 기본 키(hospital_id, 열쇠)·병원 바깥 키(지우면 같이)·칸 검사이고 색인은 기본 키뿐이다', (spec) => {
    const mine = first.constraints.filter((c) => bare(c.tbl) === spec.table && !/^NOT NULL /.test(String(c.def)))
    const byName = Object.fromEntries(mine.map((c) => [String(c.conname), squash(c.def)]))
    expect(Object.keys(byName).sort()).toEqual([...spec.constraints].sort())
    expect(byName[`${spec.table}_pkey`]).toBe(`PRIMARY KEY (${['hospital_id', ...spec.key].join(', ')})`)
    expect(byName[`${spec.table}_hospital_id_fkey`]).toMatch(/^FOREIGN KEY \(hospital_id\) REFERENCES (public\.)?hospitals\(id\) ON DELETE CASCADE$/)
    expect(first.indexes.filter((i) => i.tablename === spec.table).map((i) => i.indexname)).toEqual([`${spec.table}_pkey`])
  })

  it.each(SPECS)('AC-10008.3: $table RLS가 켜져 있고 표 권한은 authenticated 읽기·지우기뿐, 칸 권한은 쓰기 칸만 넣기·고치기다(anon·PUBLIC 없음)', async (spec) => {
    const access = first.access.find((t) => t.relname === spec.table)
    expect(access?.relrowsecurity).toBe(true)
    const acl = (access?.acl as string[] | null) ?? []
    expect(acl.filter((item) => item.startsWith('anon=') || item.startsWith('='))).toEqual([])
    await operator()
    expect(
      await rows(
        `select grantee, privilege_type from information_schema.role_table_grants
         where table_schema = 'public' and table_name = $1 and grantee in ('PUBLIC', 'anon', 'authenticated')
         order by grantee, privilege_type`,
        [spec.table],
      ),
    ).toEqual([
      { grantee: 'authenticated', privilege_type: 'DELETE' },
      { grantee: 'authenticated', privilege_type: 'SELECT' },
    ])
    for (const [column] of spec.columns as string[][]) {
      const [privilege] = await rows(
        `select has_column_privilege('anon', $1, $2, 'SELECT') as anon_read,
                has_column_privilege('anon', $1, $2, 'INSERT') as anon_insert,
                has_column_privilege('anon', $1, $2, 'UPDATE') as anon_update,
                has_column_privilege('authenticated', $1, $2, 'SELECT') as can_read,
                has_column_privilege('authenticated', $1, $2, 'INSERT') as can_insert,
                has_column_privilege('authenticated', $1, $2, 'UPDATE') as can_update`,
        [`public.${spec.table}`, column],
      )
      expect(privilege, column).toEqual({
        anon_read: false,
        anon_insert: false,
        anon_update: false,
        can_read: true,
        can_insert: spec.write.includes(column),
        can_update: spec.write.includes(column),
      })
    }
    for (const privilege of ['TRUNCATE', 'REFERENCES', 'TRIGGER']) {
      expect(await rows(`select has_table_privilege('authenticated', $1, $2) as ok`, [`public.${spec.table}`, privilege]), privilege).toEqual([{ ok: false }])
    }
  })

  it.each(SPECS)("AC-10008.3: $table 정책은 내 병원 하나(모든 일) · '관리자 보는 의원 읽기' · restrictive '보는 중에는 그 의원만 · 쓰기 없음'뿐이다", (spec) => {
    const mine = first.policies.filter((p) => p.schemaname === 'public' && p.tablename === spec.table)
    expect(mine.map((p) => p.policyname).sort()).toEqual([spec.own, VIEW_POLICY, GUARD_POLICY].sort())
    const byName = (name: string) => mine.find((p) => p.policyname === name)
    expect(byName(spec.own)).toMatchObject({ cmd: 'ALL', permissive: 'PERMISSIVE', roles: ['authenticated'] })
    expect(squash(byName(spec.own)?.qual)).toMatch(MINE_QUAL)
    expect(squash(byName(spec.own)?.with_check)).toMatch(MINE_QUAL)
    expect(byName(VIEW_POLICY)).toMatchObject({ cmd: 'SELECT', permissive: 'PERMISSIVE', roles: ['authenticated'], with_check: null })
    expect(squash(byName(VIEW_POLICY)?.qual)).toMatch(VIEW_QUAL)
    expect(byName(GUARD_POLICY)).toMatchObject({ cmd: 'ALL', permissive: 'RESTRICTIVE', roles: ['authenticated'] })
    expect(squash(byName(GUARD_POLICY)?.qual)).toMatch(GUARD_QUAL)
    expect(squash(byName(GUARD_POLICY)?.with_check)).toMatch(GUARD_CHECK)
  })

  it('AC-10008.3: 보고 틀 표만 고치기 전 트리거가 있고(공용 touch_updated_at), 다른 새 표에는 트리거가 없다', () => {
    const mine = first.triggers.filter((t) => isNew(t.tbl))
    expect(mine.map((t) => [bare(t.tbl), t.tgname])).toEqual([[TPL, TOUCH_TRIGGER]])
    expect(squash(mine[0]?.def)).toMatch(
      /^CREATE TRIGGER stats_report_templates_touch BEFORE UPDATE ON (public\.)?stats_report_templates FOR EACH ROW EXECUTE FUNCTION (public\.)?touch_updated_at\(\)$/,
    )
  })
})

describe('AC-10008.3 새 표 넷 — 원장 · 다른 병원 원장 · 데스크 · anon · 승인 전 · 관리자 보는 중', SLOW, () => {
  it.each(SPECS)('AC-10008.3: $table — 원장은 쓰기 칸만 보내 넣고(hospital_id = 내 병원) 내 병원 줄만 고치고 지운다(남의 병원 줄 그대로)', async (spec) => {
    for (const h of [HB, HF]) await put(spec.table, { hospital_id: h, ...spec.row(0) })
    const others = await dump(spec)
    await become(A)
    expect(await outcome(() => send(spec.table, spec.row(0)))).toBe('ok 1')
    // supabase-js upsert: 처음엔 넣고, 같은 열쇠로 다시 보내면 고친다
    expect(await outcome(() => upsert(spec, [spec.row(1)]))).toBe('ok 1')
    expect(await outcome(() => upsert(spec, [spec.row(1)]))).toBe('ok 1')
    const mine = (await dump(spec)).filter((r) => r.hospital_id === HA)
    expect(mine).toEqual([expect.objectContaining(spec.row(0)), expect.objectContaining(spec.row(1))])
    await become(A)
    expect(await outcome(() => db.query(`update public.${spec.table} set ${spec.change}`))).toBe('ok 2')
    await become(A)
    expect(await outcome(() => db.query(`delete from public.${spec.table}`))).toBe('ok 2')
    expect(await dump(spec)).toEqual(others)
  })

  it.each(SPECS)('AC-10008.3: $table — hospital_id(와 updated_at) 칸은 원장도 넣기·고치기 권한이 없다(42501)', async (spec) => {
    await become(A)
    expect(await outcome(() => send(spec.table, { ...spec.row(0), hospital_id: HA }))).toBe('error 42501')
    if (spec.touch) expect(await outcome(() => send(spec.table, { ...spec.row(0), updated_at: AT }))).toBe('error 42501')
    await put(spec.table, { hospital_id: HA, ...spec.row(0) })
    const keep = await dump(spec)
    await become(A)
    expect(await outcome(() => db.query(`update public.${spec.table} set hospital_id = hospital_id`))).toBe('error 42501')
    if (spec.touch) expect(await outcome(() => db.query(`update public.${spec.table} set updated_at = updated_at`))).toBe('error 42501')
    expect(await dump(spec)).toEqual(keep)
  })

  it.each(SPECS)('AC-10008.3: $table — 원장은 자기 병원 줄만 보고, 데스크·승인 대기·거절·병원 없음은 0줄, 관리자 보는 중은 그 의원 줄만 본다', async (spec) => {
    for (const h of [HA, HB, HF, HC, HR]) await put(spec.table, { hospital_id: h, ...spec.row(0) })
    const seen: Record<string, string[]> = {}
    for (const [name, user, headers] of [
      ['A', A, null],
      ['B', B, null],
      ['F', F, null],
      ['K 데스크', K, null],
      ['C 승인 대기', C, null],
      ['R 거절', R, null],
      ['E 병원 없음', E, null],
      ['X 관리자·데스크', X, null],
      ['A 보는 중', A, VIEWING],
      ['X 보는 중', X, VIEWING_X],
      ['B 머리만(관리자 아님)', B, VIEWING],
    ] as const) {
      await become(user, headers)
      seen[name] = await labels(spec.table)
    }
    expect(seen).toEqual({
      A: ['A'],
      B: ['B'],
      F: ['F'],
      'K 데스크': [],
      'C 승인 대기': [],
      'R 거절': [],
      'E 병원 없음': [],
      'X 관리자·데스크': [],
      'A 보는 중': ['B'],
      'X 보는 중': ['A'],
      'B 머리만(관리자 아님)': ['B'],
    })
  })

  it.each(SPECS)('AC-10008.3: $table — 다른 병원 원장 F는 남의 병원 줄을 고치거나 지우지 못한다(0줄)', async (spec) => {
    for (const h of [HA, HB]) await put(spec.table, { hospital_id: h, ...spec.row(0) })
    const keep = await dump(spec)
    await become(F)
    expect(await outcome(() => db.query(`update public.${spec.table} set ${spec.change}`))).toBe('ok 0')
    await become(F)
    expect(await outcome(() => db.query(`delete from public.${spec.table}`))).toBe('ok 0')
    expect(await dump(spec)).toEqual(keep)
  })

  it.each(SPECS)('AC-10008.3: $table — 데스크·승인 대기·거절·병원 없음·관리자 데스크는 넣기·upsert 42501, 고치기·지우기 0줄이다', async (spec) => {
    for (const h of [HA, HB, HC, HR]) await put(spec.table, { hospital_id: h, ...spec.row(0) })
    const keep = await dump(spec)
    for (const user of [K, C, R, E, X]) {
      await become(user)
      expect(await outcome(() => send(spec.table, spec.row(1))), user).toBe('error 42501')
      expect(await outcome(() => upsert(spec, [spec.row(0)])), user).toBe('error 42501')
      expect(await outcome(() => db.query(`update public.${spec.table} set ${spec.change}`)), user).toBe('ok 0')
      expect(await outcome(() => db.query(`delete from public.${spec.table}`)), user).toBe('ok 0')
    }
    expect(await dump(spec)).toEqual(keep)
  })

  it.each(SPECS)('AC-10008.3: $table — 로그인 안 한 사람(anon)은 읽기·넣기·고치기·지우기 모두 권한 없음(42501)이다', async (spec) => {
    await put(spec.table, { hospital_id: HA, ...spec.row(0) })
    const keep = await dump(spec)
    await becomeAnon()
    expect(await outcome(() => db.query(`select * from public.${spec.table}`))).toBe('error 42501')
    expect(await outcome(() => send(spec.table, spec.row(1)))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${spec.table} set ${spec.change}`))).toBe('error 42501')
    expect(await outcome(() => db.query(`delete from public.${spec.table}`))).toBe('error 42501')
    expect(await dump(spec)).toEqual(keep)
  })

  it.each(SPECS)('AC-10008.3: $table — 관리자 보는 중이면 그 의원 줄 읽기만이고 넣기·upsert 42501, 고치기·지우기 0줄(보기를 멈추면 내 병원에 다시 쓴다)', async (spec) => {
    for (const h of [HA, HB]) await put(spec.table, { hospital_id: h, ...spec.row(0) })
    const keep = await dump(spec)
    await become(A, VIEWING)
    expect(await labels(spec.table)).toEqual(['B'])
    expect(await outcome(() => send(spec.table, spec.row(1)))).toBe('error 42501')
    expect(await outcome(() => upsert(spec, [spec.row(0)]))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${spec.table} set ${spec.change}`))).toBe('ok 0')
    expect(await outcome(() => db.query(`delete from public.${spec.table}`))).toBe('ok 0')
    expect(await dump(spec)).toEqual(keep)
    await become(A)
    expect(await outcome(() => upsert(spec, [spec.row(1)]))).toBe('ok 1')
  })

  it('AC-10008.3: 보고 틀은 넣을 때와 고칠 때 updated_at이 지금(서버 시각)이고, 항목 차례는 보낸 그대로다', async () => {
    await put(TPL, { hospital_id: HA, tpl: 'weekly', items: ['c1'], updated_at: AT })
    await become(A)
    const spec = SPECS[0]
    expect(await outcome(() => upsert(spec, [{ tpl: 'weekly', items: ['cRX', 'c53d', 'c9', 'c1'] }]))).toBe('ok 1')
    expect(await outcome(() => upsert(spec, [{ tpl: 'monthly', items: ['c101', 'c2'] }]))).toBe('ok 1')
    await operator()
    expect(await rows(`select tpl, items, updated_at > now() - interval '1 minute' as fresh from public.${TPL} order by tpl`)).toEqual([
      { tpl: 'monthly', items: ['c101', 'c2'], fresh: true },
      { tpl: 'weekly', items: ['cRX', 'c53d', 'c9', 'c1'], fresh: true },
    ])
  })

  it('AC-10008.3: 병원 줄을 지우면 그 병원의 새 표 줄도 지워진다(다른 병원 줄은 그대로)', async () => {
    for (const spec of SPECS) for (const h of [HF, HB]) await put(spec.table, { hospital_id: h, ...spec.row(0) })
    await operator()
    await db.query(`delete from public.hospitals where id = $1`, [HF])
    for (const spec of SPECS) expect((await dump(spec)).map((r) => r.hospital_id), spec.table).toEqual([HB])
  })
})

describe('AC-10008.4 새 표 값 범위', SLOW, () => {
  const items = (n: number) => Array.from({ length: n }, (_, i) => `c${i + 1}`)
  const OK: [string, string, Row][] = [
    ...TEMPLATES.map((tpl): [string, string, Row] => [TPL, `틀 ${tpl}`, { tpl, items: ['c1'] }]),
    [TPL, '항목이 빈 목록', { tpl: 'monthly', items: [] }],
    [TPL, '항목 모양 끝값(c0 · c999 · c53a~d · cRX)', { tpl: 'monthly', items: ['c0', 'c9', 'c10', 'c101', 'c999', 'c53a', 'c53b', 'c53c', 'c53d', 'cRX'] }],
    [TPL, '항목 100개', { tpl: 'weekly', items: items(100) }],
    [AD, '광고비 0', { month: '2026-01', amount: 0 }],
    [AD, '광고비 1,000억', { month: '2026-12', amount: 100_000_000_000 }],
    [DOC, '세 숫자 끝값', { month: '2026-11', doctor: 'D01', visits: 1_000_000, new_patients: 0, revenue: 100_000_000_000 }],
    [DOC, '내원만', { month: '2026-11', doctor: 'D01', visits: 0, new_patients: null, revenue: null }],
    [DOC, '매출만', { month: '2026-11', doctor: 'D01', visits: null, new_patients: null, revenue: 0 }],
    [DOC, '원장님 코드 20자', { month: '2026-11', doctor: '가'.repeat(20), visits: 1, new_patients: 1, revenue: 1 }],
    [GRP, '주 목표 0', { grp: 'g', weekly: 0 }],
    [GRP, '주 목표 100,000 · 묶음 열쇠 40자', { grp: '가'.repeat(40), weekly: 100_000 }],
  ]
  it.each(OK)('AC-10008.4: %s — %s이면 들어간다', async (table, _what, row) => {
    await become(A)
    expect(await outcome(() => send(table, row))).toBe('ok 1')
    await become(A)
    expect(await rows(`select ${Object.keys(row).join(', ')} from public.${table}`)).toEqual([row])
  })

  const tpl = { tpl: 'monthly', items: ['c1'] }
  const ad = { month: '2026-11', amount: 1_500_000 }
  const doc = { month: '2026-11', doctor: 'D01', visits: 900, new_patients: 40, revenue: 45_000_000 }
  const grp = { grp: '가짜묶음', weekly: 50 }
  const BAD: [string, string, Row, string][] = [
    [TPL, '틀 id가 6개 밖(daily)', { ...tpl, tpl: 'daily' }, '23514'],
    [TPL, '틀 id가 대문자 Monthly', { ...tpl, tpl: 'Monthly' }, '23514'],
    [TPL, '틀 id 뒤 빈칸', { ...tpl, tpl: 'monthly ' }, '23514'],
    [TPL, '틀 id가 빈 글자', { ...tpl, tpl: '' }, '23514'],
    [TPL, '항목 101개', { ...tpl, items: items(101) }, '23514'],
    [TPL, '항목이 c 하나', { ...tpl, items: ['c'] }, '23514'],
    [TPL, '항목 숫자 네 자리 c1000', { ...tpl, items: ['c1000'] }, '23514'],
    [TPL, '항목 뒤 글자가 a~d 밖 c53e', { ...tpl, items: ['c53e'] }, '23514'],
    [TPL, '항목 뒤 글자 둘 c53ab', { ...tpl, items: ['c53ab'] }, '23514'],
    [TPL, '항목 대문자 C1', { ...tpl, items: ['C1'] }, '23514'],
    [TPL, '항목 cRx', { ...tpl, items: ['cRx'] }, '23514'],
    [TPL, '항목 RX', { ...tpl, items: ['RX'] }, '23514'],
    [TPL, '항목 앞 빈칸', { ...tpl, items: ['c1', ' c2'] }, '23514'],
    [TPL, '항목 뒤 빈칸', { ...tpl, items: ['c2 '] }, '23514'],
    [TPL, '항목 안에 쉼표(c1,c2 한 칸)', { ...tpl, items: ['c1,c2'] }, '23514'],
    [TPL, '항목 안에 줄바꿈', { ...tpl, items: ['c1\nc2'] }, '23514'],
    [TPL, '항목이 빈 글자', { ...tpl, items: [''] }, '23514'],
    [TPL, '항목에 null', { ...tpl, items: ['c1', null] }, '23514'],
    [TPL, '항목이 두 겹 배열', { ...tpl, items: [['c1', 'c2'], ['c3', 'c4']] }, '23514'],
    [TPL, '항목이 차트번호 모양', { ...tpl, items: ['12345678'] }, '23514'],
    [AD, '달이 13월', { ...ad, month: '2026-13' }, '23514'],
    [AD, '달이 00월', { ...ad, month: '2026-00' }, '23514'],
    [AD, '달이 한 자리 2026-1', { ...ad, month: '2026-1' }, '23514'],
    [AD, '달이 날짜 2026-11-01', { ...ad, month: '2026-11-01' }, '23514'],
    [AD, '달 앞 빈칸', { ...ad, month: ' 2026-11' }, '23514'],
    [AD, '달이 26-11', { ...ad, month: '26-11' }, '23514'],
    [AD, '광고비 음수', { ...ad, amount: -1 }, '23514'],
    [AD, '광고비 1,000억 넘음', { ...ad, amount: 100_000_000_001 }, '23514'],
    [DOC, '달 모양 아님', { ...doc, month: '2026/11' }, '23514'],
    [DOC, '원장님 코드 빈 글자', { ...doc, doctor: '' }, '23514'],
    [DOC, '원장님 코드 21자', { ...doc, doctor: 'D'.repeat(21) }, '23514'],
    [DOC, '원장님 코드에 제어 문자', { ...doc, doctor: 'D\u0001' }, '23514'],
    [DOC, '내원 음수', { ...doc, visits: -1 }, '23514'],
    [DOC, '내원 1,000,000 넘음', { ...doc, visits: 1_000_001 }, '23514'],
    [DOC, '신환 음수', { ...doc, new_patients: -1 }, '23514'],
    [DOC, '신환 1,000,000 넘음', { ...doc, new_patients: 1_000_001 }, '23514'],
    [DOC, '매출 음수', { ...doc, revenue: -1 }, '23514'],
    [DOC, '매출 1,000억 넘음', { ...doc, revenue: 100_000_000_001 }, '23514'],
    [DOC, '세 숫자가 다 빔', { ...doc, visits: null, new_patients: null, revenue: null }, '23514'],
    [GRP, '묶음 열쇠 빈 글자', { ...grp, grp: '' }, '23514'],
    [GRP, '묶음 열쇠 41자', { ...grp, grp: 'g'.repeat(41) }, '23514'],
    [GRP, '묶음 열쇠에 제어 문자', { ...grp, grp: 'g\u0007' }, '23514'],
    [GRP, '주 목표 음수', { ...grp, weekly: -1 }, '23514'],
    [GRP, '주 목표 100,000 넘음', { ...grp, weekly: 100_001 }, '23514'],
    [TPL, '틀 id 비움', { ...tpl, tpl: null }, '23502'],
    [TPL, '항목 비움', { ...tpl, items: null }, '23502'],
    [AD, '달 비움', { ...ad, month: null }, '23502'],
    [AD, '광고비 비움', { ...ad, amount: null }, '23502'],
    [DOC, '달 비움', { ...doc, month: null }, '23502'],
    [DOC, '원장님 코드 비움', { ...doc, doctor: null }, '23502'],
    [GRP, '묶음 열쇠 비움', { ...grp, grp: null }, '23502'],
    [GRP, '주 목표 비움', { ...grp, weekly: null }, '23502'],
  ]
  it.each(BAD)('AC-10008.4: %s — %s이면 DB가 거절한다(%s)', async (table, _what, row, code) => {
    await become(A)
    expect(await outcome(() => send(table, row))).toBe(`error ${code}`)
    await operator()
    expect(await rows(`select * from public.${table}`)).toEqual([])
  })
})

describe('AC-10008.5 정의자 함수 stats_peer_medians', SLOW, () => {
  it('AC-10008.5: 함수는 plpgsql · 정의자 · 안정 · search_path 빔이고 답은 (metric, median, n)뿐이며 authenticated만 부른다(PUBLIC·anon 없음)', () => {
    const found = fnOf(first, `${PEER_FN}(text)`)
    expect(found).toBeDefined()
    expect(found).toMatchObject({
      lang: 'plpgsql',
      definer: true,
      volatile: 's',
      config: ['search_path=""'],
      result: 'TABLE(metric text, median numeric, n integer)',
      args: 'p_key text',
    })
    expect(aclHas(found?.acl, 'authenticated')).toBe(true)
    expect(aclHas(found?.acl, 'anon')).toBe(false)
    expect(((found?.acl as string[] | null) ?? []).some((item) => item.startsWith('='))).toBe(false)
  })

  it('AC-10008.5: 같은 열쇠 board 줄이 있는 다른 승인 병원이 4곳이면 0줄, 5곳이면 지표마다 가운데값과 병원 수(5)다 — 내 병원·승인 대기·거절 줄은 세지 않는다', async () => {
    await putBoard(HA, 'q30d', peerOf(1000)) // 부른 병원 자기 줄
    await putBoard(HC, 'q30d', peerOf(2000)) // 승인 대기
    await putBoard(HR, 'q30d', peerOf(3000)) // 거절
    for (const [i, h] of [HB, HF, HP1, HP2].entries()) await putBoard(h, 'q30d', peerOf(i + 1))
    await become(A)
    expect(await peers('q30d')).toEqual([])
    await putBoard(HP3, 'q30d', peerOf(5))
    await become(A)
    expect(await peers('q30d')).toEqual(medianRows(3, 5))
    // 6곳(짝수): percentile_disc(0.5)는 아래 가운데값(실제 있는 값)
    await putBoard(HP4, 'q30d', peerOf(6))
    await become(A)
    expect(await peers('q30d')).toEqual(medianRows(3, 6))
  })

  it('AC-10008.5: 답에는 병원 이름·id가 없다(칸은 metric · median · n뿐)', async () => {
    for (const [i, h] of [HB, HF, HP1, HP2, HP3].entries()) await putBoard(h, 'q30d', peerOf(i + 1))
    await become(A)
    const answer = await rows(`select * from public.${PEER_FN}('q30d')`)
    expect(answer).toHaveLength(PEER_METRICS.length)
    for (const row of answer) expect(Object.keys(row).sort()).toEqual(['median', 'metric', 'n'])
    const text = JSON.stringify(answer)
    for (const word of ['가짜의원', '홍길동', 'fake.test', ...[HA, HB, HF, HP1, HP2, HP3].map((h) => h.slice(-12))]) expect(text, word).not.toContain(word)
  })

  it('AC-10008.5: 다른 열쇠 · board 아닌 칸의 줄은 세지 않는다(ytd 열쇠도 같은 규칙)', async () => {
    for (const [i, h] of [HB, HF, HP1, HP2, HP3].entries()) {
      await putBoard(h, 'q7d', peerOf(i + 1))
      await putBoard(h, 'q30d', peerOf(i + 1), 'bit') // 몸에 같은 모양이 있어도 bit 칸
      await putBoard(h, 'ytd', peerOf(i + 11))
    }
    await become(A)
    expect(await peers('q30d')).toEqual([])
    await become(A)
    expect(await peers('q7d')).toEqual(medianRows(3, 5))
    await become(A)
    expect(await peers('ytd')).toEqual(medianRows(13, 5))
  })

  it('AC-10008.5: 지표마다 숫자인 병원만 센다 — 그 지표가 5곳 미만이면 그 지표 줄만 빠진다', async () => {
    for (const [i, h] of [HB, HF, HP1, HP2].entries()) await putBoard(h, 'q30d', peerOf(i + 1))
    // 다섯째 병원: visits는 글자, perDay는 null, onceRate는 없음
    const fifth: Record<string, unknown> = { ...peerOf(5), visits: '1500', perDay: null }
    delete fifth.onceRate
    await putBoard(HP3, 'q30d', fifth)
    await become(A)
    expect(await peers('q30d')).toEqual(medianRows(3, 5, ['newPatients', 'revenuePerVisit', 'revisit30']))
    // peer가 객체가 아니거나 summary가 없는 병원은 어느 지표에도 세지 않는다
    await putBoard(HP4, 'q30d', [1, 2, 3])
    await become(A)
    expect(await peers('q30d')).toEqual(medianRows(3, 5, ['newPatients', 'revenuePerVisit', 'revisit30']))
  })

  it('AC-10008.5: 관리자 보는 중이면 보는 의원 기준이다(그 의원은 빼고 관리자 자기 병원은 센다)', async () => {
    await putBoard(HA, 'q30d', peerOf(1))
    for (const [i, h] of [HF, HP1, HP2, HP3].entries()) await putBoard(h, 'q30d', peerOf(i + 2))
    await putBoard(HB, 'q30d', peerOf(99))
    await become(A)
    expect(await peers('q30d')).toEqual(medianRows(4, 5)) // HB(99) · 2~5
    await become(A, VIEWING)
    expect(await peers('q30d')).toEqual(medianRows(3, 5)) // HA(1) · 2~5
    await become(X, VIEWING_X)
    expect(await peers('q30d')).toEqual(medianRows(4, 5)) // HA를 보는 중: HB(99) · 2~5
    await become(B, VIEWING) // 관리자가 아니면 머리를 실어도 내 병원 기준
    expect(await peers('q30d')).toEqual(medianRows(3, 5))
  })

  it('AC-10008.5: 열쇠가 null이거나 board 줄이 없는 열쇠면 0줄이다', async () => {
    for (const [i, h] of [HB, HF, HP1, HP2, HP3].entries()) await putBoard(h, 'q30d', peerOf(i + 1))
    for (const key of [null, 'all', 'q14d', 'Q30D', '']) {
      await become(A)
      expect(await peers(key), String(key)).toEqual([])
    }
  })

  it.each([
    ['데스크 K', K, null],
    ['승인 대기 원장 C', C, null],
    ['거절된 원장 R', R, null],
    ['병원 없는 사용자 E', E, null],
    ['보는 중이 아닌 관리자·데스크 X', X, null],
  ])('AC-10008.5: %s가 부르면 42501이다', async (_who, user, headers) => {
    for (const [i, h] of [HB, HF, HP1, HP2, HP3].entries()) await putBoard(h, 'q30d', peerOf(i + 1))
    await become(user, headers)
    await expect(peers('q30d')).rejects.toMatchObject(DENIED)
    await become(user, headers)
    await expect(peers(null)).rejects.toMatchObject(DENIED)
  })

  it('AC-10008.5: 로그인 안 한 사람(anon)은 함수를 부르지 못한다(42501)', async () => {
    for (const [i, h] of [HB, HF, HP1, HP2, HP3].entries()) await putBoard(h, 'q30d', peerOf(i + 1))
    await becomeAnon()
    await expect(peers('q30d')).rejects.toMatchObject(DENIED)
  })
})
