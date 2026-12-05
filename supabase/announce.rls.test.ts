import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 공지사항 DB(spec announce REQ-2751, design.md 2절, ADR-065·066): 공용 표 셋(announcements·announcement_files·announcement_reads) ·
// 비공개 바구니 announce · 정의자 함수 여섯(announce_list·announce_unread·announce_mark_read·announce_save·announce_delete·announce_read_clinics).
// sunapShare.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 운영자가 SQL Editor에 붙일 migration 파일을
// **이 파일보다 앞 모든 migration**(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다. 실제 Supabase에는 붙지 않는다.
// Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 내고, 요청 머리(PostgREST의 request.headers)는 set_config로 흉내 낸다.
// 사람은 아홉(관리자 A·B, 글 전 원장 C, 글 뒤 원장 D, C의 데스크, 대기·거절 원장, 병원 없는 사용자, anon)이고
// 읽은 의원 시험(AC-2751.6)만 다섯째 의원 F를 더한다. 병원·사람·메일·글·파일은 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const readRepo = (rel: string) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), 'utf-8')
const FILE_NAME = '20261205100000_announce.sql'
// 이 파일보다 앞 이름의 migration 모두, 파일 이름 차례
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '표·함수·바구니가 없다'로 실패한다(무엇이 빠졌는지 시험별로 보인다)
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

// Supabase Storage가 갖춘 것(앞 migration이 바구니 줄과 정책을 더한다). RLS는 켜져 있고 anon·authenticated는 표 권한이 모두 있다(막는 것은 정책뿐)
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

// ── 사람(모두 지어낸 메일) ─────────────────────────────────────────────
const A = '00000000-0000-4000-8000-0000000000a1' // 관리자, 승인된 병원 HA 원장, 글쓴이
const B = '00000000-0000-4000-8000-0000000000b1' // 관리자, 승인된 병원 HB 원장
const C = '00000000-0000-4000-8000-0000000000c1' // 원장, 승인된 병원 HC(글 전에 가입)
const D = '00000000-0000-4000-8000-0000000000d1' // 원장, 승인된 병원 HD(글 N1 뒤에 가입)
const K = '00000000-0000-4000-8000-0000000000d9' // HC의 데스크(병원 줄 없음)
const P = '00000000-0000-4000-8000-0000000000f1' // 승인 대기 병원 원장
const R = '00000000-0000-4000-8000-0000000000f2' // 거절된 병원 원장
const E = '00000000-0000-4000-8000-0000000000e9' // 병원 줄도 데스크 줄도 없음
const F = '00000000-0000-4000-8000-0000000000c2' // AC-2751.6에서만 더하는 다섯째 의원 원장(글 전 가입, 안 읽음)
const USERS = [A, B, C, D, K, P, R, E]
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const HC = hospitalOf(C)
const HD = hospitalOf(D)
const HF = hospitalOf(F)
const EMAIL: Record<string, string> = {
  [A]: 'a-admin@fake.test',
  [B]: 'b-admin@fake.test',
  [C]: 'c-clinic@fake.test',
  [D]: 'd-clinic@fake.test',
  [K]: 'desk-c@fake.test',
  [P]: 'p-clinic@fake.test',
  [R]: 'r-clinic@fake.test',
  [E]: 'e-user@fake.test',
  [F]: 'f-clinic@fake.test',
}
// 병원 줄: 상태 · 신청(created_at) · 가입 승인(reviewed_at). 가입 때 = coalesce(reviewed_at, created_at)
type Clinic = { status: 'approved' | 'pending' | 'rejected'; name: string; created: string; reviewed: string | null }
const CLINICS: Record<string, Clinic> = {
  [A]: { status: 'approved', name: '가짜의원A', created: '2025-12-01T00:00:00Z', reviewed: '2026-01-01T00:00:00Z' },
  [B]: { status: 'approved', name: '가짜의원B', created: '2025-12-01T00:00:00Z', reviewed: '2026-01-01T00:00:00Z' },
  [C]: { status: 'approved', name: '가짜의원C', created: '2026-01-15T00:00:00Z', reviewed: '2026-02-01T00:00:00Z' },
  // 신청은 N1 전, 승인은 N1 뒤 — 가입 때가 reviewed_at인지 가린다
  [D]: { status: 'approved', name: '가짜의원D', created: '2026-02-15T00:00:00Z', reviewed: '2026-04-01T00:00:00Z' },
  [P]: { status: 'pending', name: '가짜의원P', created: '2026-01-01T00:00:00Z', reviewed: null },
  [R]: { status: 'rejected', name: '가짜의원R', created: '2026-01-01T00:00:00Z', reviewed: '2026-01-02T00:00:00Z' },
}
const VIEW_KEY = '30000000-0000-4000-8000-000000000001' // A가 HC를 보는 보기 줄(운영자가 심음)
const VIEWING = JSON.stringify({ 'x-ssk-view': VIEW_KEY })

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }

// ── 이 파일이 더하는 것(design.md 2절) ─────────────────────────────────────
const POSTS_T = 'announcements'
const FILES_T = 'announcement_files'
const READS_T = 'announcement_reads'
const NEW_TABLES = [POSTS_T, FILES_T, READS_T] as const
const NEW_FUNCTIONS = [
  'announce_list(uuid[])',
  'announce_unread()',
  'announce_mark_read(uuid)',
  'announce_save(uuid,text,text,boolean,jsonb,uuid[])',
  'announce_delete(uuid)',
  'announce_read_clinics()',
]
const BUCKET = 'announce'
const MAX_BYTES = 52_428_800
const FILE_READ = '공지 파일 읽기(승인된 원장·관리자)'
const FILE_UPLOAD = '공지 파일 올리기(관리자)'
const FILE_DELETE = '공지 파일 지우기(관리자)'
const STORAGE_POLICIES = [FILE_READ, FILE_UPLOAD, FILE_DELETE]
const TZ = 'timestamp with time zone'
const COLUMNS: Record<(typeof NEW_TABLES)[number], unknown[][]> = {
  announcements: [
    ['id', 'uuid', 'NO', 'gen_random_uuid()'],
    ['title', 'text', 'NO', null],
    ['body', 'text', 'NO', null],
    ['pinned', 'boolean', 'NO', 'false'],
    ['author_id', 'uuid', 'YES', null],
    ['created_at', TZ, 'NO', 'now()'],
    ['edited_at', TZ, 'YES', null],
  ],
  announcement_files: [
    ['id', 'uuid', 'NO', 'gen_random_uuid()'],
    ['announcement_id', 'uuid', 'NO', null],
    ['name', 'text', 'NO', null],
    ['path', 'text', 'NO', null],
    ['size', 'bigint', 'NO', null],
    ['created_at', TZ, 'NO', 'now()'],
  ],
  announcement_reads: [
    ['announcement_id', 'uuid', 'NO', null],
    ['user_id', 'uuid', 'NO', null],
    ['read_at', TZ, 'NO', 'now()'],
  ],
}
// 기본 키·바깥 키·하나만 (design.md 2절)
const KEYS: Record<(typeof NEW_TABLES)[number], unknown[][]> = {
  announcements: [
    ['f', expect.stringMatching(/^FOREIGN KEY \(author_id\) REFERENCES auth\.users\(id\) ON DELETE SET NULL$/)],
    ['p', 'PRIMARY KEY (id)'],
  ],
  announcement_files: [
    ['f', expect.stringMatching(/^FOREIGN KEY \(announcement_id\) REFERENCES (public\.)?announcements\(id\) ON DELETE CASCADE$/)],
    ['p', 'PRIMARY KEY (id)'],
    ['u', 'UNIQUE (path)'],
  ],
  announcement_reads: [
    ['f', expect.stringMatching(/^FOREIGN KEY \(announcement_id\) REFERENCES (public\.)?announcements\(id\) ON DELETE CASCADE$/)],
    ['f', expect.stringMatching(/^FOREIGN KEY \(user_id\) REFERENCES auth\.users\(id\) ON DELETE CASCADE$/)],
    ['p', 'PRIMARY KEY (announcement_id, user_id)'],
  ],
}

// ── 심는 글(모두 지어낸 것). 목록 차례 = 고정 먼저 · 올린 때 늦은 것 먼저 → N2, N4, N3, N1 ─────────────
const N1 = '20000000-0000-4000-8000-000000000001' // 3월 1일 · A · D 가입 전
const N2 = '20000000-0000-4000-8000-000000000002' // 5월 1일 · B · 고정 · C가 읽음
const N3 = '20000000-0000-4000-8000-000000000003' // 6월 1일 · A · 파일 둘 · D가 읽음
const N4 = '20000000-0000-4000-8000-000000000004' // 7월 1일 · A
const MISSING = '20000000-0000-4000-8000-0000000000ee' // 없는 글
type Post = { id: string; title: string; body: string; pinned: boolean; author: string; created: string }
const POSTS: Post[] = [
  { id: N1, title: '도우미 새 판 설치 부탁드려요', body: '첫 공지 내용\n둘째 줄 https://fake.test/a', pinned: false, author: A, created: '2026-03-01T00:00:00.000Z' },
  { id: N2, title: '설 연휴 안내', body: '고정 공지 내용', pinned: true, author: B, created: '2026-05-01T00:00:00.000Z' },
  { id: N3, title: '파일 붙은 공지', body: '파일 둘', pinned: false, author: A, created: '2026-06-01T00:00:00.000Z' },
  { id: N4, title: '가장 새 공지', body: '새 공지 내용', pinned: false, author: A, created: '2026-07-01T00:00:00.000Z' },
]
const LIST_ORDER = [N2, N4, N3, N1]
// 바구니 안 이름(소문자 uuid, 폴더 없음)
const U1 = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const U3 = '33333333-3333-4333-8333-333333333333'
const U4 = '44444444-4444-4444-8444-444444444444'
const U5 = '55555555-5555-4555-8555-555555555555'
const U6 = '66666666-6666-4666-8666-666666666666'
const U7 = '77777777-7777-4777-8777-777777777777'
const FILE1 = '30000000-0000-4000-8000-0000000000a1' // N3 첫 파일(먼저 올림, 이름은 뒤 차례)
const FILE2 = '30000000-0000-4000-8000-0000000000a2' // N3 둘째 파일
const N3_FILES = [
  { id: FILE1, name: 'b-설명서.pdf', path: U1, size: 1000 },
  { id: FILE2, name: 'a-setup.zip', path: U2, size: MAX_BYTES },
]
const OLD_READ = '2026-01-02T03:04:05.000Z' // 운영자가 심는 옛 읽은 때

// 안 읽은 글(기본값 2): 승인 원장 · 올린 때 ≥ 가입 때 · 글쓴이 아님 · 읽음 줄 없음
const UNREAD: Record<string, string[]> = {
  [A]: [N2], // N1·N3·N4는 자기 글
  [B]: [N1, N3, N4], // N2는 자기 글
  [C]: [N1, N3, N4], // N2는 읽음
  [D]: [N2, N4], // N1은 가입 전, N3은 읽음
}

let db: PGlite // 지금 사슬 → 이 파일 → 이 파일
type Shape = Awaited<ReturnType<typeof shapeOf>>
type Dump = Awaited<ReturnType<typeof dump>>
let before: Shape
let first: Shape
let second: Shape
let firstData: Dump | null = null
let secondData: Dump | null = null
let secondBucket: Row[] = []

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

type Actor = 'adminA' | 'adminB' | 'early' | 'late' | 'desk' | 'pending' | 'rejected' | 'none' | 'anon' | 'viewer'
const ACTOR_USER: Record<Exclude<Actor, 'anon' | 'viewer'>, string> = {
  adminA: A,
  adminB: B,
  early: C,
  late: D,
  desk: K,
  pending: P,
  rejected: R,
  none: E,
}
async function act(actor: Actor) {
  if (actor === 'anon') await becomeAnon()
  else if (actor === 'viewer') await become(A, VIEWING)
  else await become(ACTOR_USER[actor])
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

const iso = (value: unknown) => (value === null || value === undefined ? null : new Date(value as string | Date).toISOString())
const uuidArray = (ids: readonly string[]) => `{${ids.join(',')}}`

/** 지금 역할로 announce_list(ids) — 시각은 ISO 글자로 */
async function list(ids?: readonly string[]) {
  const found =
    ids === undefined
      ? await rows('select * from public.announce_list()')
      : await rows('select * from public.announce_list($1::uuid[])', [uuidArray(ids)])
  return found.map((r): Row => ({ ...r, created_at: iso(r.created_at), edited_at: iso(r.edited_at) }))
}

/** 지금 역할로 announce_unread() — null이면 null, 아니면 id 차례대로 정렬 */
async function unread() {
  const [{ ids }] = await rows('select to_jsonb(public.announce_unread()) as ids')
  return ids === null ? null : [...(ids as string[])].sort()
}

const markRead = (id: string) => rows('select public.announce_mark_read($1::uuid)', [id])
type AddFile = { path: string; name: string; size: number }
function save(id: string | null, title: string, body: string, pinned: boolean, add: AddFile[] | null = [], drop: string[] | null = []) {
  return rows('select public.announce_save($1::uuid, $2, $3, $4, $5::jsonb, $6::uuid[]) as id', [
    id,
    title,
    body,
    pinned,
    add === null ? null : JSON.stringify(add),
    drop === null ? null : uuidArray(drop),
  ])
}
const remove = (id: string) => rows('select public.announce_delete($1::uuid)', [id])
async function readClinics() {
  return (await rows('select * from public.announce_read_clinics()')).map((r) => ({
    announcement_id: r.announcement_id,
    total: r.total,
    clinics: [...((r.clinics as Row[]) ?? [])]
      .map((c): Row => ({ ...c, readAt: iso(c.readAt) }))
      .sort((x, y) => String(x.hospitalId).localeCompare(String(y.hospitalId))),
  }))
}

/** 사용자·병원·관리자·데스크·보기 줄(운영자). auth.users를 따라 공지 표 줄도 함께 비워진다 */
async function resetData() {
  await operator()
  await db.exec('truncate auth.users cascade')
  await db.exec('truncate storage.objects')
  for (const user of USERS) await db.query('insert into auth.users (id, email) values ($1, $2)', [user, EMAIL[user]])
  for (const [owner, clinic] of Object.entries(CLINICS)) await addClinic(owner, clinic)
  await db.query('insert into public.admins (user_id) values ($1), ($2)', [A, B])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, $2)`, [HC, EMAIL[K]])
  await db.query(`insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)`, [VIEW_KEY, A, HC])
}

async function addClinic(owner: string, clinic: Clinic) {
  await db.query(
    `insert into public.hospitals (id, owner_id, name, applicant_name, email, status, created_at, reviewed_at)
     values ($1, $2, $3, '홍길동', $4, $5, $6, $7)`,
    [hospitalOf(owner), owner, clinic.name, EMAIL[owner], clinic.status, clinic.created, clinic.reviewed],
  )
}

/** 운영자가 글 넷 · N3 파일 둘 · 읽음 둘(C → N2, D → N3)을 심는다 */
async function seedPosts() {
  await operator()
  for (const p of POSTS) {
    await db.query(`insert into public.${POSTS_T} (id, title, body, pinned, author_id, created_at) values ($1, $2, $3, $4, $5, $6)`, [
      p.id,
      p.title,
      p.body,
      p.pinned,
      p.author,
      p.created,
    ])
  }
  // 파일 차례는 올린 때 먼저(이름 차례와 반대로 심는다)
  for (const [i, f] of N3_FILES.entries()) {
    await db.query(`insert into public.${FILES_T} (id, announcement_id, name, path, size, created_at) values ($1, $2, $3, $4, $5, $6)`, [
      f.id,
      N3,
      f.name,
      f.path,
      f.size,
      `2026-06-01T00:00:0${i + 1}Z`,
    ])
  }
  await addRead(N2, C, '2026-05-02T00:00:00Z')
  await addRead(N3, D, '2026-06-03T00:00:00Z')
}

async function addRead(post: string, user: string, at: string) {
  await operator()
  await db.query(`insert into public.${READS_T} (announcement_id, user_id, read_at) values ($1, $2, $3)`, [post, user, at])
}

/** 운영자 눈으로 본 세 표 전체(바뀌지 않았는지 견줄 때) */
async function dump() {
  await operator()
  return {
    posts: await rows(
      `select id, title, body, pinned, author_id, created_at::text as created, edited_at::text as edited from public.${POSTS_T} order by id`,
    ),
    files: await rows(`select id, announcement_id, name, path, size::text as size, created_at::text as created from public.${FILES_T} order by path`),
    reads: await rows(`select announcement_id, user_id, read_at::text as at from public.${READS_T} order by 1, 2`),
  }
}

// 이 파일이 손댈 수 있는 것 전부: public 표의 칸·제약·권한·트리거·색인, 모든 정책(storage 포함), public 함수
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
              pg_get_function_arguments(p.oid) as args,
              (select array_agg(item::text order by item::text) from unnest(p.proacl) item) as acl
       from pg_proc p join pg_language l on l.oid = p.prolang where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' order by 1`,
    ),
    storageGrants: await q(
      `select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'storage' order by 1, 2, 3`,
    ),
  }
}

const bare = (name: unknown) => String(name).replace(/^public\./, '')
const squash = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ')
const fnOf = (shape: Shape, fn: string) => shape.functions.find((f) => bare(f.fn) === fn)
const runsAs = (acl: unknown, role: string) => ((acl as string[] | null) ?? []).some((item) => item.startsWith(`${role}=`) && /=[^/]*X/.test(item))
const isNewTable = (name: unknown) => (NEW_TABLES as readonly string[]).includes(bare(name))
const isNewPolicy = (p: Row) => isNewTable(p.tablename) || (p.schemaname === 'storage' && STORAGE_POLICIES.includes(String(p.policyname)))

beforeAll(async () => {
  db = await PGlite.create()
  await migrate(db)
  await resetData()
  before = await shapeOf(db)
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  // 첫 실행 뒤 글·파일·읽음 줄을 심고 바구니 설정을 바꿔 둔다. 두 번째 실행이 줄을 그대로 두고 바구니 설정만 되돌리는지 본다.
  // 파일이 없으면 그 시험만 실패하게
  try {
    await seedPosts()
    await operator()
    await db.exec(`update storage.buckets set public = true, file_size_limit = 1, allowed_mime_types = '{image/png}' where id = '${BUCKET}'`)
    firstData = await dump()
  } catch {
    firstData = null
  }
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  try {
    secondData = await dump()
  } catch {
    secondData = null
  }
  await operator()
  secondBucket = await rows(`select id, name, public, file_size_limit, allowed_mime_types from storage.buckets where id = $1`, [BUCKET])
}, 300_000)

afterAll(async () => {
  await db.close()
})

// 시험마다 사람 줄부터 새로(공지 표 줄은 auth.users를 따라 비워진다), 그 위에 글 넷을 심는다
beforeEach(async () => {
  await resetData()
  await seedPosts().catch(() => undefined)
}, 60_000)

describe('AC-2751.1 파일 · 두 번 실행 · 표 · 바구니 · 함수 권한', SLOW, () => {
  it('AC-2751.1: 시험 사슬은 이 파일보다 앞 migration 모두이고, 이 파일이 있으며 줄 끝이 LF이고 머리 주석에 무엇·실행·먼저·두 번·관문·명세 번호가 있다', () => {
    for (const name of [
      '20261028000000_auth.sql',
      '20261030000000_precheck_settings.sql',
      '20261118100000_desk_accounts.sql',
      '20261119000000_clinic_profile.sql',
      '20261124000000_admin_view.sql',
      '20261125000000_library.sql',
    ]) {
      expect(CHAIN_NAMES, name).toContain(name)
    }
    expect(CHAIN_NAMES).not.toContain(FILE_NAME)
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      ...NEW_TABLES,
      ...NEW_FUNCTIONS.map((fn) => fn.replace(/\(.*$/, '')),
      `바구니 ${BUCKET}`,
      'REQ-2751',
      'ADR-065',
      'ADR-066',
      '운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '20261030000000_precheck_settings.sql',
      '20261124000000_admin_view.sql',
      '20261119000000_clinic_profile.sql',
      '두 번 붙여 넣어도 그대로다',
      '이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      '환자 자료',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-2751.1: 두 번 돌려도 되는 문장만 쓴다(표·색인은 if not exists, 함수는 or replace, 정책은 지우고 다시, 표·줄 지우기 없음)', () => {
    for (const table of NEW_TABLES) {
      expect((TOP.match(new RegExp(`create\\s+table\\s+if\\s+not\\s+exists\\s+public\\.${table}\\b`, 'gi')) ?? []).length, table).toBe(1)
    }
    expect(TOP).not.toMatch(/create\s+table\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+(unique\s+)?index\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+function/i)
    expect(TOP).not.toMatch(/create\s+(or\s+replace\s+)?(constraint\s+)?trigger/i)
    expect(TOP).not.toMatch(/^\s*(drop\s+(?!policy\s+if\s+exists)|truncate|delete|update)\b/im)
    for (const fn of NEW_FUNCTIONS) {
      const name = fn.replace(/\(.*$/, '')
      expect((TOP.match(new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${name}\\(`, 'gi')) ?? []).length, name).toBe(1)
    }
    expect((TOP.match(/create\s+or\s+replace\s+function/gi) ?? []).length).toBe(NEW_FUNCTIONS.length)
    // 이 파일은 새 표 셋만 고친다
    for (const [, target] of TOP.matchAll(/^\s*alter\s+table\s+(\S+)/gim)) expect(NEW_TABLES.map((t) => `public.${t}`)).toContain(target)
    // 정책은 storage.objects에 셋, 만들기 전에 늘 같은 이름을 지운다
    const created = [...TOP.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+(\S+)/gi)]
    expect(created.map(([, name, table]) => `${table} ${name}`).sort()).toEqual(STORAGE_POLICIES.map((name) => `storage.objects ${name}`).sort())
    for (const [, name, table] of created) expect(TOP, `${table} ${name}`).toContain(`drop policy if exists "${name}" on ${table};`)
  })

  it.each(NEW_TABLES)('AC-2751.1: %s 표는 RLS를 켠 뒤 public·anon·authenticated 권한을 모두 거두고, 다시 주지 않는다', (table) => {
    const rls = TOP.search(new RegExp(`alter table public\\.${table} enable row level security;`))
    const revoke = TOP.search(new RegExp(`revoke all on table public\\.${table} from public, anon, authenticated;`))
    expect(rls).toBeGreaterThanOrEqual(0)
    expect(revoke).toBeGreaterThan(rls)
    expect(TOP).not.toMatch(new RegExp(`grant [^;]+ on table [^;]*public\\.${table}\\b`, 'i'))
  })

  it('AC-2751.1: 함수 여섯은 public·anon·authenticated 실행을 거둔 뒤 authenticated에만 준다', () => {
    for (const fn of NEW_FUNCTIONS) {
      const name = fn.replace(/\(.*$/, '')
      const revoke = TOP.search(new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon, authenticated;`))
      const grant = TOP.search(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to authenticated;`))
      expect(revoke, name).toBeGreaterThanOrEqual(0)
      expect(grant, name).toBeGreaterThan(revoke)
    }
  })

  it('AC-2751.1: 두 번째 실행 뒤 표·칸·제약·정책·권한·함수 모양과 이미 있던 글·파일·읽음 줄이 첫 실행 뒤와 같다', () => {
    expect(second).toEqual(first)
    expect(firstData).not.toBeNull()
    expect(firstData?.posts).toHaveLength(4)
    expect(firstData?.files).toHaveLength(2)
    expect(firstData?.reads).toHaveLength(2)
    expect(secondData).toEqual(firstData)
  })

  it('AC-2751.1: 비공개 바구니 announce는 한 파일 52,428,800바이트·형식 제한 없음이고, 바꿔 둔 설정은 다시 붙이면 이 값으로 돌아온다', async () => {
    expect(secondBucket).toEqual([{ id: BUCKET, name: BUCKET, public: false, file_size_limit: MAX_BYTES, allowed_mime_types: null }])
    await operator()
    expect(await rows(`select id, name, public, file_size_limit, allowed_mime_types from storage.buckets where id = $1`, [BUCKET])).toEqual(secondBucket)
  })

  it('AC-2751.1: 앞 표·칸·제약·정책·권한·함수·트리거는 그대로이고 새 표 셋·함수 여섯·바구니 정책 셋만 더해진다', () => {
    const drop = (shape: Shape) => ({
      columns: shape.columns.filter((c) => !isNewTable(c.table_name)),
      constraints: shape.constraints.filter((c) => !isNewTable(c.tbl)),
      access: shape.access.filter((t) => !isNewTable(t.relname)),
      indexes: shape.indexes.filter((i) => !isNewTable(i.tablename)),
      policies: shape.policies.filter((p) => !isNewPolicy(p)),
      triggers: shape.triggers.filter((t) => !isNewTable(t.tbl)),
      functions: shape.functions.filter((f) => !NEW_FUNCTIONS.includes(bare(f.fn))),
      storageGrants: shape.storageGrants,
    })
    expect(drop(first)).toEqual(before)
    expect(first.access.filter((t) => isNewTable(t.relname)).map((t) => t.relname)).toEqual([...NEW_TABLES].sort())
    expect(first.functions.filter((f) => NEW_FUNCTIONS.includes(bare(f.fn))).map((f) => bare(f.fn)).sort()).toEqual([...NEW_FUNCTIONS].sort())
    expect(first.policies.filter((p) => isNewPolicy(p)).map((p) => p.policyname).sort()).toEqual([...STORAGE_POLICIES].sort())
  })

  it.each(NEW_TABLES)('AC-2751.1: 새 표 %s는 design.md 2절 칸·키이고 hospital_id가 없으며 RLS 켜짐·정책 없음·표 권한 없음(정의자 함수로만)이다', async (table) => {
    expect(first.columns.filter((c) => c.table_name === table).map((c) => [c.column_name, c.data_type, c.is_nullable, c.column_default])).toEqual(
      COLUMNS[table],
    )
    const keys = first.constraints.filter((c) => bare(c.tbl) === table && ['p', 'f', 'u'].includes(String(c.contype)))
    expect(keys.map((c) => [c.contype, c.def]).sort((x, y) => `${x[0]}${x[1]}`.localeCompare(`${y[0]}${y[1]}`))).toEqual(KEYS[table])
    const access = first.access.find((t) => t.relname === table)
    expect(access?.relrowsecurity).toBe(true)
    const acl = (access?.acl as string[] | null) ?? []
    expect(acl.filter((item) => /^(anon|authenticated)?=/.test(item))).toEqual([])
    expect(first.policies.filter((p) => p.schemaname === 'public' && p.tablename === table)).toEqual([])
    await operator()
    for (const role of ['anon', 'authenticated']) {
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) {
        const [found] = await rows(`select has_table_privilege($1, $2, $3) as ok`, [role, `public.${table}`, privilege])
        expect(found.ok, `${role} ${table} ${privilege}`).toBe(false)
      }
      const [column] = await rows(`select has_any_column_privilege($1, $2, 'SELECT') as ok`, [role, `public.${table}`])
      expect(column.ok, `${role} ${table} 칸`).toBe(false)
    }
  })

  it('AC-2751.1: announcement_files에 글 id 색인이 있다', () => {
    const indexes = first.indexes.filter((i) => i.tablename === FILES_T).map((i) => squash(i.indexdef))
    expect(indexes.some((def) => /USING btree \(announcement_id\)$/.test(def))).toBe(true)
  })

  it.each([
    ['빈 제목', { title: '' }],
    ['앞 빈칸 제목', { title: ' 공지' }],
    ['뒤 빈칸 제목', { title: '공지 ' }],
    ['81자 제목', { title: '가'.repeat(81) }],
    ['빈 내용', { body: '' }],
    ['빈칸뿐인 내용', { body: ' \n\t ' }],
    ['5,001자 내용', { body: '가'.repeat(5001) }],
  ] as const)('AC-2751.1: 글 제약 — %s는 거부(23514)된다', async (_name, change) => {
    await operator()
    const row = { title: '공지', body: '내용', ...change }
    expect(await outcome(() => db.query(`insert into public.${POSTS_T} (title, body) values ($1, $2)`, [row.title, row.body]))).toBe('error 23514')
  })

  it('AC-2751.1: 글 제약 — 80자 제목·5,000자 내용·줄바꿈 든 내용은 들어간다', async () => {
    await operator()
    expect(await outcome(() => db.query(`insert into public.${POSTS_T} (title, body) values ($1, $2)`, ['가'.repeat(80), '가'.repeat(5000)]))).toBe('ok')
    expect(await outcome(() => db.query(`insert into public.${POSTS_T} (title, body) values ($1, $2)`, ['공지', '\n 첫 줄\n'])) ).toBe('ok')
  })

  it.each([
    ['빈 이름', { name: '' }, '23514'],
    ['256자 이름', { name: '가'.repeat(256) }, '23514'],
    ['uuid 아닌 경로', { path: 'notes.txt' }, '23514'],
    ['대문자 uuid 경로', { path: U5.toUpperCase().replace(/^5/, 'A') }, '23514'],
    ['폴더 든 경로', { path: `x/${U5}` }, '23514'],
    ['52,428,801바이트', { size: MAX_BYTES + 1 }, '23514'],
    ['−1바이트', { size: -1 }, '23514'],
    ['이미 있는 경로', { path: U1 }, '23505'],
  ] as const)('AC-2751.1: 파일 제약 — %s는 거부된다', async (_name, change, code) => {
    await operator()
    const row = { name: '안내.pdf', path: U5, size: 10, ...change }
    expect(
      await outcome(() =>
        db.query(`insert into public.${FILES_T} (announcement_id, name, path, size) values ($1, $2, $3, $4)`, [N1, row.name, row.path, row.size]),
      ),
    ).toBe(`error ${code}`)
  })

  it('AC-2751.1: 파일 제약 — 255자 이름·0바이트·52,428,800바이트는 들어간다', async () => {
    await operator()
    for (const [path, name, size] of [
      [U5, '가'.repeat(255), 0],
      [U6, 'big.zip', MAX_BYTES],
    ] as const) {
      expect(
        await outcome(() => db.query(`insert into public.${FILES_T} (announcement_id, name, path, size) values ($1, $2, $3, $4)`, [N1, name, path, size])),
      ).toBe('ok')
    }
  })

  it('AC-2751.1: 사용자를 지우면 그 읽음 줄은 지워지고 그가 쓴 글은 글쓴이만 비워 남는다', async () => {
    await operator()
    await db.query('delete from auth.users where id = $1', [D])
    expect((await dump()).reads.map((r) => [r.announcement_id, r.user_id])).toEqual([[N2, C]])
    await db.query('delete from public.admins where user_id = $1', [A])
    await db.query('delete from auth.users where id = $1', [A])
    const posts = (await dump()).posts
    expect(posts.map((p) => p.id)).toEqual([N1, N2, N3, N4])
    expect(posts.filter((p) => p.author_id === null).map((p) => p.id)).toEqual([N1, N3, N4])
  })

  it('AC-2751.1: 함수 여섯은 정의자 권한·search_path 비움이고, 읽기 셋은 stable, 돌려주는 모양이 design.md 2절이다', () => {
    const expected: Record<string, { volatile: string; result: string }> = {
      'announce_list(uuid[])': {
        volatile: 's',
        result: `TABLE(id uuid, title text, body text, pinned boolean, created_at ${TZ}, edited_at ${TZ}, files jsonb, unread boolean)`,
      },
      'announce_unread()': { volatile: 's', result: 'uuid[]' },
      'announce_mark_read(uuid)': { volatile: 'v', result: 'void' },
      'announce_save(uuid,text,text,boolean,jsonb,uuid[])': { volatile: 'v', result: 'uuid' },
      'announce_delete(uuid)': { volatile: 'v', result: 'void' },
      'announce_read_clinics()': { volatile: 's', result: 'TABLE(announcement_id uuid, total integer, clinics jsonb)' },
    }
    for (const fn of NEW_FUNCTIONS) {
      const f = fnOf(first, fn)
      expect(f, fn).toMatchObject({ definer: true, config: ['search_path=""'], ...expected[fn] })
    }
    expect(fnOf(first, 'announce_list(uuid[])')?.args).toBe('p_ids uuid[] DEFAULT NULL::uuid[]')
    expect(fnOf(first, 'announce_save(uuid,text,text,boolean,jsonb,uuid[])')?.args).toBe(
      'p_id uuid, p_title text, p_body text, p_pinned boolean, p_add jsonb, p_drop uuid[]',
    )
  })

  it.each(NEW_FUNCTIONS)('AC-2751.1: %s는 authenticated만 부르고 PUBLIC·anon은 못 부른다', async (fn) => {
    const f = fnOf(first, fn)
    expect(runsAs(f?.acl, 'authenticated'), 'authenticated').toBe(true)
    expect(runsAs(f?.acl, 'anon'), 'anon').toBe(false)
    expect(runsAs(f?.acl, ''), 'PUBLIC').toBe(false)
    await operator()
    const [found] = await rows(`select has_function_privilege('anon', $1, 'EXECUTE') as anon`, [`public.${fn}`])
    expect(found.anon).toBe(false)
  })
})

describe('AC-2751.2 목록·안 읽음(announce_list·announce_unread)', SLOW, () => {
  it.each([
    ['관리자 A', A],
    ['관리자 B', B],
    ['글 전 원장 C', C],
    ['글 뒤 원장 D', D],
  ] as const)('AC-2751.2: %s는 모든 글을 고정 먼저·새 글부터(파일 포함) 받고 unread는 기본값 2 판정이다', async (_name, user) => {
    await become(user)
    const found = await list()
    expect(found.map((r) => r.id)).toEqual(LIST_ORDER)
    expect(found.filter((r) => r.unread).map((r) => r.id).sort()).toEqual([...UNREAD[user]].sort())
    for (const post of POSTS) {
      expect(found.find((r) => r.id === post.id)).toEqual({
        id: post.id,
        title: post.title,
        body: post.body,
        pinned: post.pinned,
        created_at: post.created,
        edited_at: null,
        files: post.id === N3 ? N3_FILES : [],
        unread: UNREAD[user].includes(post.id),
      })
    }
  })

  it.each([
    ['관리자 A', A],
    ['관리자 B', B],
    ['글 전 원장 C', C],
    ['글 뒤 원장 D', D],
  ] as const)('AC-2751.2: %s의 announce_unread()는 목록의 unread가 참인 글 id다', async (_name, user) => {
    await become(user)
    expect(await unread()).toEqual([...UNREAD[user]].sort())
  })

  it.each(['desk', 'pending', 'rejected', 'none'] as Actor[])('AC-2751.2: %s는 목록도 안 읽음도 빈 답이다', async (actor) => {
    await act(actor)
    expect(await list()).toEqual([])
    expect(await list([N1, N2])).toEqual([])
    expect(await unread()).toEqual([])
  })

  it('AC-2751.2: anon은 두 함수 모두 부르지 못한다(42501)', async () => {
    await becomeAnon()
    expect(await outcome(() => list())).toBe('error 42501')
    expect(await outcome(() => unread())).toBe('error 42501')
  })

  it('AC-2751.2: p_ids를 주면 그 글만(목록 차례로) 나오고, 없는 id는 빠진다', async () => {
    await become(D)
    const found = await list([N1, N4, MISSING])
    expect(found.map((r) => [r.id, r.unread])).toEqual([
      [N4, true],
      [N1, false],
    ])
    expect(await list([MISSING])).toEqual([])
  })

  it('AC-2751.2: 가입 때는 승인 시각(reviewed_at)이고, 비어 있으면 신청 시각(created_at)이다', async () => {
    await operator()
    await db.query('update public.hospitals set reviewed_at = null where id = $1', [HD])
    await become(D)
    expect(await unread()).toEqual([N1, N2, N4].sort())
  })

  it('AC-2751.2: 가입 때와 같은 시각에 올린 글은 안 읽은 글이다(올린 때 ≥ 가입 때)', async () => {
    await operator()
    await db.query('update public.hospitals set reviewed_at = $1 where id = $2', [POSTS[0].created, HD])
    await become(D)
    expect(await unread()).toEqual([N1, N2, N4].sort())
  })

  it('AC-2751.2: 다른 의원을 보는 중인 관리자도 자기 안 읽음·목록을 받는다(숫자는 관리자 자기 것)', async () => {
    await become(A, VIEWING)
    expect(await rows('select public.admin_view_hospital_id() as h')).toEqual([{ h: HC }])
    expect(await unread()).toEqual(UNREAD[A])
    expect((await list()).map((r) => [r.id, r.unread])).toEqual(LIST_ORDER.map((id) => [id, UNREAD[A].includes(id)]))
  })

  it('AC-2751.2: 병원 줄 없는 관리자는 모든 글을 보지만 안 읽은 글은 없다', async () => {
    await operator()
    await db.query('insert into public.admins (user_id) values ($1)', [E])
    await become(E)
    expect((await list()).map((r) => [r.id, r.unread])).toEqual(LIST_ORDER.map((id) => [id, false]))
    expect(await unread()).toEqual([])
  })

  it('AC-2751.2: 목록은 500개까지(가장 오래된 글이 빠짐)이고, p_ids로는 그 글도 받는다', async () => {
    await operator()
    await db.exec(
      `insert into public.${POSTS_T} (title, body, created_at)
       select '옛 공지 ' || i, '내용', timestamptz '2025-01-01T00:00:00Z' + make_interval(hours => i) from generate_series(1, 497) i`,
    )
    const [oldest] = await rows(`select id from public.${POSTS_T} order by created_at limit 1`)
    await become(C)
    const found = await list()
    expect(found).toHaveLength(500)
    expect(found.slice(0, 4).map((r) => r.id)).toEqual(LIST_ORDER)
    expect(found.map((r) => r.id)).not.toContain(oldest.id)
    expect((await list([String(oldest.id)])).map((r) => r.id)).toEqual([oldest.id])
  })
})

describe('AC-2751.3 읽음 표시(announce_mark_read)', SLOW, () => {
  it('AC-2751.3: 승인된 원장이 두 번 부르면 읽음 줄 하나이고 처음 읽은 때가 그대로다', async () => {
    await addRead(N4, C, OLD_READ)
    await become(C)
    expect(await outcome(() => markRead(N4))).toBe('ok')
    expect(await outcome(() => markRead(N1))).toBe('ok')
    expect(await outcome(() => markRead(N1))).toBe('ok')
    const reads = (await dump()).reads.filter((r) => r.user_id === C)
    expect(reads.map((r) => r.announcement_id)).toEqual([N1, N2, N4].sort())
    await operator()
    expect(await rows(`select read_at = $1::timestamptz as old from public.${READS_T} where announcement_id = $2 and user_id = $3`, [OLD_READ, N4, C])).toEqual([
      { old: true },
    ])
    expect(
      await rows(`select read_at > now() - interval '1 minute' as fresh from public.${READS_T} where announcement_id = $1 and user_id = $2`, [N1, C]),
    ).toEqual([{ fresh: true }])
    await become(C)
    expect(await unread()).toEqual([N3])
  })

  it('AC-2751.3: 관리자(승인 원장)도 읽음으로 하면 안 읽음에서 빠진다', async () => {
    await become(A)
    expect(await outcome(() => markRead(N2))).toBe('ok')
    expect(await unread()).toEqual([])
  })

  it('AC-2751.3: 없는 글 id는 오류 없이 아무 줄도 안 생긴다', async () => {
    const beforeRows = await dump()
    await become(C)
    expect(await outcome(() => markRead(MISSING))).toBe('ok')
    expect(await dump()).toEqual(beforeRows)
  })

  it.each(['desk', 'pending', 'rejected', 'none', 'viewer', 'anon'] as Actor[])('AC-2751.3: %s는 읽음으로 하지 못하고(42501) 줄은 그대로다', async (actor) => {
    const beforeRows = await dump()
    await act(actor)
    expect(await outcome(() => markRead(N1))).toBe('error 42501')
    expect(await dump()).toEqual(beforeRows)
  })

  it('AC-2751.3: 병원 줄 없는 관리자도 읽음으로 하지 못한다(42501)', async () => {
    await operator()
    await db.query('insert into public.admins (user_id) values ($1)', [E])
    await become(E)
    expect(await outcome(() => markRead(N1))).toBe('error 42501')
  })

  it('AC-2751.3: 보는 중이 아니면 같은 관리자 A는 읽음으로 한다(보는 중만 막힘)', async () => {
    await become(A, VIEWING)
    expect(await outcome(() => markRead(N2))).toBe('error 42501')
    await become(A)
    expect(await outcome(() => markRead(N2))).toBe('ok')
  })
})

describe('AC-2751.4 새 글·고치기(announce_save)', SLOW, () => {
  const TWO: AddFile[] = [
    { path: U5, name: '안내문.pdf', size: 1000 },
    { path: U6, name: 'setup.zip', size: MAX_BYTES },
  ]

  it('AC-2751.4: 관리자가 새 글(파일 둘)을 넣으면 글 id를 돌려주고 글쓴이 = 부른 사람·edited_at 비움·파일 둘이다', async () => {
    await become(B)
    const [{ id }] = await save(null, '새 공지', '내용\n둘째 줄', true, TWO, null)
    expect(String(id)).toMatch(/^[0-9a-f-]{36}$/)
    await operator()
    expect(
      await rows(
        `select title, body, pinned, author_id, edited_at, created_at > now() - interval '1 minute' as fresh from public.${POSTS_T} where id = $1`,
        [id],
      ),
    ).toEqual([{ title: '새 공지', body: '내용\n둘째 줄', pinned: true, author_id: B, edited_at: null, fresh: true }])
    expect(await rows(`select name, path, size from public.${FILES_T} where announcement_id = $1 order by path`, [id])).toEqual(TWO)
    await become(C)
    // 한 번에 올린 파일은 올린 때가 같아 이름 차례다
    expect((await list([String(id)]))[0]).toMatchObject({ id, unread: true, files: [expect.objectContaining(TWO[1]), expect.objectContaining(TWO[0])] })
  })

  it('AC-2751.4: 파일 없이(p_add 빈 배열·null) 새 글을 넣는다', async () => {
    await become(A)
    const [{ id: one }] = await save(null, '파일 없는 공지', '내용', false, [], [])
    const [{ id: two }] = await save(null, '파일 없는 공지 둘', '내용', false, null, null)
    await operator()
    expect(await rows(`select count(*)::int as n from public.${FILES_T} where announcement_id in ($1, $2)`, [one, two])).toEqual([{ n: 0 }])
  })

  it('AC-2751.4: 다른 관리자가 고치면 제목·내용·고정·edited_at만 바뀌고 올린 때·글쓴이·읽음 줄은 그대로이며, 파일은 하나 빼고 하나 더한다', async () => {
    const beforeRows = await dump()
    await become(B)
    const [{ id }] = await save(N3, '고친 제목', '고친 내용', true, [{ path: U5, name: '새 파일.hwp', size: 7 }], [FILE1])
    expect(id).toBe(N3)
    const after = await dump()
    const post = after.posts.find((p) => p.id === N3)
    const old = beforeRows.posts.find((p) => p.id === N3)
    expect(post).toMatchObject({ title: '고친 제목', body: '고친 내용', pinned: true, author_id: A, created: old?.created })
    expect(post?.edited).not.toBeNull()
    expect(after.files.filter((f) => f.announcement_id === N3).map((f) => [f.name, f.path])).toEqual([
      ['a-setup.zip', U2],
      ['새 파일.hwp', U5],
    ])
    expect(after.reads).toEqual(beforeRows.reads)
    expect(after.posts.filter((p) => p.id !== N3)).toEqual(beforeRows.posts.filter((p) => p.id !== N3))
    await operator()
    expect(await rows(`select edited_at > now() - interval '1 minute' as fresh from public.${POSTS_T} where id = $1`, [N3])).toEqual([{ fresh: true }])
  })

  it('AC-2751.4: 고칠 때 다른 글의 파일 id를 빼라고 해도 그 파일은 그대로다', async () => {
    await become(A)
    const [{ id: other }] = await save(null, '다른 공지', '내용', false, [{ path: U7, name: 'x.txt', size: 1 }])
    await operator()
    const [{ id: otherFile }] = await rows(`select id from public.${FILES_T} where announcement_id = $1`, [other])
    await become(A)
    await save(N4, '가장 새 공지', '새 공지 내용', false, [], [String(otherFile)])
    expect((await dump()).files.filter((f) => f.announcement_id === other).map((f) => f.path)).toEqual([U7])
  })

  it('AC-2751.4: 한 글에 파일 다섯은 되고, 여섯이 되면(새 글·고치기 모두) 23514로 거절되고 아무것도 바뀌지 않는다', async () => {
    const six = [U1, U2, U3, U4, U5, U6].map((path, i) => ({ path: path.replace(/^\d/, 'a'), name: `f${i}.txt`, size: 1 }))
    const beforeNew = await dump()
    await become(A)
    expect(await outcome(() => save(null, '파일 여섯', '내용', false, six))).toBe('error 23514')
    expect(await dump()).toEqual(beforeNew)
    // N3(파일 둘)에 셋을 더해 다섯 → 되고, 하나 더하면 여섯 → 거절(제목도 그대로)
    await become(A)
    expect(await outcome(() => save(N3, '다섯 파일', '내용', false, six.slice(0, 3)))).toBe('ok')
    const five = await dump()
    expect(five.files.filter((f) => f.announcement_id === N3)).toHaveLength(5)
    await become(A)
    expect(await outcome(() => save(N3, '여섯 파일', '내용', false, six.slice(3, 4)))).toBe('error 23514')
    expect(await dump()).toEqual(five)
    // 하나 빼고 하나 더하면 다섯 그대로라 된다
    await become(A)
    expect(await outcome(() => save(N3, '바꾼 다섯', '내용', false, six.slice(3, 4), [FILE1]))).toBe('ok')
    expect((await dump()).files.filter((f) => f.announcement_id === N3)).toHaveLength(5)
  })

  it.each([
    ['빈 제목', { title: '' }, '23514'],
    ['앞뒤 빈칸 제목', { title: ' 공지 ' }, '23514'],
    ['81자 제목', { title: '가'.repeat(81) }, '23514'],
    ['빈칸뿐인 내용', { body: '  \n ' }, '23514'],
    ['5,001자 내용', { body: '가'.repeat(5001) }, '23514'],
    ['너무 큰 파일', { add: [{ path: U5, name: 'big.zip', size: MAX_BYTES + 1 }] }, '23514'],
    ['uuid 아닌 경로', { add: [{ path: 'big.zip', name: 'big.zip', size: 1 }] }, '23514'],
    ['빈 파일 이름', { add: [{ path: U5, name: '', size: 1 }] }, '23514'],
    ['256자 파일 이름', { add: [{ path: U5, name: '가'.repeat(256), size: 1 }] }, '23514'],
    ['이미 있는 경로', { add: [{ path: U1, name: 'dup.txt', size: 1 }] }, '23505'],
  ] as const)('AC-2751.4: %s는 거절되고 새 글·고치기 모두 아무것도 바뀌지 않는다', async (_name, change, code) => {
    const draft = { title: '공지', body: '내용', add: [] as readonly AddFile[], ...change }
    const beforeRows = await dump()
    await become(A)
    expect(await outcome(() => save(null, draft.title, draft.body, false, [...draft.add])), '새 글').toBe(`error ${code}`)
    expect(await outcome(() => save(N4, draft.title, draft.body, true, [...draft.add], [])), '고치기').toBe(`error ${code}`)
    expect(await dump()).toEqual(beforeRows)
  })

  it('AC-2751.4: 없는 글을 고치려 하면 22023이고 아무것도 바뀌지 않는다', async () => {
    const beforeRows = await dump()
    await become(A)
    expect(await outcome(() => save(MISSING, '공지', '내용', false, [{ path: U5, name: 'x.txt', size: 1 }]))).toBe('error 22023')
    expect(await dump()).toEqual(beforeRows)
  })

  it.each(['early', 'late', 'desk', 'pending', 'rejected', 'none', 'viewer', 'anon'] as Actor[])(
    'AC-2751.4: %s는 새 글·고치기 모두 42501이고 아무것도 바뀌지 않는다',
    async (actor) => {
      const beforeRows = await dump()
      await act(actor)
      expect(await outcome(() => save(null, '공지', '내용', false, [{ path: U5, name: 'x.txt', size: 1 }])), '새 글').toBe('error 42501')
      expect(await outcome(() => save(N3, '공지', '내용', false, [], [FILE1])), '고치기').toBe('error 42501')
      expect(await dump()).toEqual(beforeRows)
    },
  )
})

describe('AC-2751.5 지우기(announce_delete)', SLOW, () => {
  it('AC-2751.5: 관리자가 지우면 그 글·파일 줄·읽음 줄이 모두 없어지고 다른 글은 그대로다', async () => {
    const beforeRows = await dump()
    await become(B)
    expect(await outcome(() => remove(N3))).toBe('ok')
    const after = await dump()
    expect(after.posts.map((p) => p.id)).toEqual([N1, N2, N4])
    expect(after.files).toEqual([])
    expect(after.reads.map((r) => r.announcement_id)).toEqual([N2])
    expect(after.posts).toEqual(beforeRows.posts.filter((p) => p.id !== N3))
  })

  it('AC-2751.5: 없는 글을 지우면 오류 없이 아무 일도 없다', async () => {
    const beforeRows = await dump()
    await become(A)
    expect(await outcome(() => remove(MISSING))).toBe('ok')
    expect(await dump()).toEqual(beforeRows)
  })

  it.each(['early', 'late', 'desk', 'pending', 'rejected', 'none', 'viewer', 'anon'] as Actor[])(
    'AC-2751.5: %s는 지우지 못하고(42501) 줄은 그대로다',
    async (actor) => {
      const beforeRows = await dump()
      await act(actor)
      expect(await outcome(() => remove(N3))).toBe('error 42501')
      expect(await dump()).toEqual(beforeRows)
    },
  )
})

describe('AC-2751.6 읽은 의원(announce_read_clinics)', SLOW, () => {
  /** 다섯째 의원 F(글 전 가입, 안 읽음)와 N1 읽음(B·C, 글 뒤 가입한 D도), HB 병원 정보 이름을 더한다 */
  async function seedClinics() {
    await operator()
    await db.query('insert into auth.users (id, email) values ($1, $2)', [F, EMAIL[F]])
    await addClinic(F, { status: 'approved', name: '가짜의원F', created: '2026-01-05T00:00:00Z', reviewed: '2026-01-10T00:00:00Z' })
    await addRead(N1, B, '2026-03-02T00:00:00Z')
    await addRead(N1, C, '2026-03-05T00:00:00Z')
    await addRead(N1, D, '2026-04-02T00:00:00Z')
    await operator()
    await db.query(
      `insert into public.clinic_profiles (hospital_id, display_name, hours) values ($1, '비 정형외과', '[null, null, null, null, null, null, null]'::jsonb)`,
      [HB],
    )
  }

  it('AC-2751.6: 글 N1의 전체 = 글 전 승인 의원 넷, 읽은 의원 = 글쓴이(올린 때·author 참) + 둘, 글 뒤 가입한 곳은 없고 이름은 병원 정보 이름 먼저다', async () => {
    await seedClinics()
    await become(A)
    const found = await readClinics()
    const n1 = found.find((r) => r.announcement_id === N1)
    expect(n1).toEqual({
      announcement_id: N1,
      total: 4,
      clinics: [
        { hospitalId: HA, name: '가짜의원A', readAt: POSTS[0].created, author: true },
        { hospitalId: HB, name: '비 정형외과', readAt: '2026-03-02T00:00:00.000Z', author: false },
        { hospitalId: HC, name: '가짜의원C', readAt: '2026-03-05T00:00:00.000Z', author: false },
        { hospitalId: HF, name: '가짜의원F', readAt: null, author: false },
      ].sort((x, y) => x.hospitalId.localeCompare(y.hospitalId)),
    })
  })

  it('AC-2751.6: 글마다 한 줄씩 목록 차례로 오고, 전체는 그 글을 올린 때 승인돼 있던 의원 수다(대기·거절 의원은 세지 않음)', async () => {
    await become(B)
    const found = await readClinics()
    expect(found.map((r) => [r.announcement_id, r.total])).toEqual([
      [N2, 4],
      [N4, 4],
      [N3, 4],
      [N1, 3],
    ])
    const n2 = found.find((r) => r.announcement_id === N2)
    expect(n2?.clinics.map((c) => [c.hospitalId, c.author, c.readAt])).toEqual(
      [
        [HA, false, null],
        [HB, true, POSTS[1].created],
        [HC, false, '2026-05-02T00:00:00.000Z'],
        [HD, false, null],
      ].sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
    )
    for (const row of found) for (const c of row.clinics) expect([hospitalOf(P), hospitalOf(R)]).not.toContain(c.hospitalId)
  })

  it('AC-2751.6: 글이 없으면 빈 답이고, 의원이 하나도 없던 글은 전체 0·빈 배열이다', async () => {
    await operator()
    await db.query(`insert into public.${POSTS_T} (id, title, body, created_at) values ($1, '아주 옛 공지', '내용', '2025-01-01T00:00:00Z')`, [MISSING])
    await become(A)
    expect((await readClinics()).find((r) => r.announcement_id === MISSING)).toEqual({ announcement_id: MISSING, total: 0, clinics: [] })
    await operator()
    await db.exec(`truncate public.${POSTS_T} cascade`)
    await become(A)
    expect(await readClinics()).toEqual([])
  })

  it.each(['early', 'late', 'desk', 'pending', 'rejected', 'none', 'anon'] as Actor[])('AC-2751.6: %s는 부르지 못한다(42501)', async (actor) => {
    await act(actor)
    expect(await outcome(() => readClinics())).toBe('error 42501')
  })
})

describe('AC-2751.7 바구니 announce 읽기·넣기·지우기', SLOW, () => {
  async function seedObject(name: string, bucket = BUCKET) {
    await operator()
    await rows(`insert into storage.objects (bucket_id, name, metadata) values ($1, $2, '{"size": 1}'::jsonb)`, [bucket, name])
  }
  const stored = async () => (await rows(`select name from storage.objects where bucket_id = $1 order by name`, [BUCKET])).map((r) => r.name)
  const upload = (name: string) => rows(`insert into storage.objects (bucket_id, name) values ($1, $2)`, [BUCKET, name])
  async function everything() {
    await operator()
    return rows(`select bucket_id, name, owner from storage.objects order by bucket_id, name`)
  }

  it('AC-2751.7: 정책은 storage.objects에 읽기·올리기·지우기 셋이고 authenticated에만 걸리며, 고치기 정책은 없다', () => {
    const mine = first.policies.filter((p) => p.schemaname === 'storage' && `${p.qual ?? ''} ${p.with_check ?? ''}`.includes(`'${BUCKET}'::text`))
    expect(mine.map((p) => [p.cmd, p.policyname]).sort()).toEqual(
      [
        ['DELETE', FILE_DELETE],
        ['INSERT', FILE_UPLOAD],
        ['SELECT', FILE_READ],
      ].sort(),
    )
    for (const p of mine) {
      expect(Buffer.byteLength(String(p.policyname)), String(p.policyname)).toBeLessThanOrEqual(63)
      expect(p).toMatchObject({ tablename: 'objects', permissive: 'PERMISSIVE', roles: ['authenticated'] })
    }
  })

  it.each([
    ['관리자 A', 'adminA', 1],
    ['관리자 B', 'adminB', 1],
    ['원장 C', 'early', 1],
    ['원장 D', 'late', 1],
    ['데스크', 'desk', 0],
    ['대기 원장', 'pending', 0],
    ['거절 원장', 'rejected', 0],
    ['병원 없는 사용자', 'none', 0],
    ['anon', 'anon', 0],
  ] as const)('AC-2751.7: 바구니 파일 읽기 — %s는 %d개를 본다', async (_name, actor, count) => {
    await seedObject(U1)
    await seedObject(U2, 'library')
    await act(actor as Actor)
    expect(await stored()).toHaveLength(count)
  })

  it('AC-2751.7: 관리자는 uuid 모양 이름(폴더 없음)으로만 올린다', async () => {
    await become(A)
    expect(await outcome(() => upload(U5))).toBe('ok')
    for (const bad of [`x/${U6}`, 'notes.txt', U6.toUpperCase().replace(/^6/, 'A'), `${U6}.pdf`]) {
      expect(await outcome(() => upload(bad)), bad).toBe('error 42501')
    }
    expect(await stored()).toEqual([U5])
  })

  it.each(['early', 'late', 'desk', 'pending', 'rejected', 'none', 'anon'] as Actor[])('AC-2751.7: %s는 올리지 못한다(42501)', async (actor) => {
    await act(actor)
    expect(await outcome(() => upload(U5))).toBe('error 42501')
    expect(await everything()).toEqual([])
  })

  it('AC-2751.7: 관리자만 지운다 — 원장·데스크·anon이 지우면 0줄이고 관리자 B는 지운다', async () => {
    await seedObject(U1)
    await seedObject(U2)
    const beforeRows = await everything()
    for (const actor of ['early', 'desk', 'anon'] as Actor[]) {
      await act(actor)
      await rows(`delete from storage.objects where bucket_id = $1`, [BUCKET])
      expect(await everything(), actor).toEqual(beforeRows)
    }
    await become(B)
    await rows(`delete from storage.objects where bucket_id = $1 and name = $2`, [BUCKET, U1])
    expect(await stored()).toEqual([U2])
  })

  it('AC-2751.7: 고치기 정책이 없어 관리자도 파일 이름을 바꾸지 못한다(0줄)', async () => {
    await seedObject(U1)
    const beforeRows = await everything()
    await become(A)
    await rows(`update storage.objects set name = $1 where bucket_id = $2`, [U5, BUCKET])
    expect(await everything()).toEqual(beforeRows)
  })
})

describe('AC-2751.8 앞 정책·함수 그대로', SLOW, () => {
  it('AC-2751.8: hospitals·admins·library_files·tab_access 정책과 my_hospital_id()·admin_view_hospital_id() 정의·권한이 이 파일 앞뒤 같다', () => {
    for (const table of ['hospitals', 'admins', 'library_files', 'tab_access']) {
      const of = (shape: Shape) => shape.policies.filter((p) => p.schemaname === 'public' && p.tablename === table)
      expect(of(before).length, table).toBeGreaterThan(0)
      expect(of(first), table).toEqual(of(before))
      expect(of(second), table).toEqual(of(before))
    }
    for (const fn of ['my_hospital_id()', 'admin_view_hospital_id()']) {
      expect(fnOf(before, fn), fn).toBeDefined()
      expect(fnOf(first, fn), fn).toEqual(fnOf(before, fn))
      expect(fnOf(second, fn), fn).toEqual(fnOf(before, fn))
    }
    // library 바구니 정책도 그대로
    const libraryStorage = (shape: Shape) => shape.policies.filter((p) => p.schemaname === 'storage' && !STORAGE_POLICIES.includes(String(p.policyname)))
    expect(libraryStorage(first)).toEqual(libraryStorage(before))
  })

  it('AC-2751.8: 주석을 뺀 SQL은 앞 함수(my_hospital_id·admin_view_hospital_id 등)를 만들거나 앞 표를 고치지 않는다', () => {
    expect(SQL).not.toMatch(/function\s+public\.(my_hospital_id|my_desk_hospital_id|my_clinic_hospital_id|admin_view_hospital_id|admin_view_key|read_hospital_id)\b/i)
    expect(TOP).not.toMatch(/\b(alter|drop)\s+table\s+(if\s+exists\s+)?public\.(hospitals|admins|library_files|tab_access|clinic_profiles)\b/i)
    expect(TOP).not.toMatch(/\bon\s+public\.(hospitals|admins|library_files|tab_access)\b/i)
  })
})

describe('REQ-2751 TASK-1: ARCHITECTURE', () => {
  it('REQ-2751 TASK-1: docs/ARCHITECTURE.md에 폴더 지도 줄 · 표 셋 줄 · 공용 표 예외 · Storage announce 줄이 있다', () => {
    const lines = readRepo('docs/ARCHITECTURE.md').split('\n')
    const folder = lines.filter((line) => line.startsWith('- 공지사항 탭:'))
    expect(folder).toHaveLength(1)
    for (const word of ['`components/announce/`', '`lib/announce/`', '`lib/storage/announce.ts`', 'specs/announce']) expect(folder[0], word).toContain(word)
    for (const table of NEW_TABLES) {
      const row = lines.filter((line) => line.startsWith(`| \`${table}\``))
      expect(row, table).toHaveLength(1)
      expect(row[0], table).toContain('ADR-065')
      expect(row[0], table).toContain(FILE_NAME)
    }
    const exception = lines.filter((line) => line.startsWith('예외: 고시·공지 공용 표'))
    expect(exception).toHaveLength(1)
    for (const table of NEW_TABLES) expect(exception[0], table).toContain(`\`${table}\``)
    expect(exception[0]).toContain('ADR-065')
    const storage = lines.filter((line) => line.startsWith(`- Storage 버킷 \`${BUCKET}\``))
    expect(storage).toHaveLength(1)
    expect(storage[0]).toContain(FILE_NAME)
    expect(storage[0]).toContain('ADR-065')
  })
})
