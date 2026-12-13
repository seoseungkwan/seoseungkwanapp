import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// MediAi DB(spec mediai REQ-13001, design.md 2절, ADR-079): 표 넷(mediai_docs · mediai_sections · mediai_questions · mediai_state)과 정의자 함수.
// schedule.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 앞 모든 migration(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다.
// 실제 Supabase에는 붙지 않는다. Supabase가 미리 갖춘 것(역할 · auth · storage)만 흉내 내고, 요청 머리(x-ssk-view)는 set_config로 흉내 낸다.
// 병원 · 사람 · 메일 · 메뉴얼 글 · 질문은 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261213100000_mediai.sql'
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '표 · 함수가 없다'로 실패한다
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
// 질문 글 덜 남기기 · 되묻는 갈래(design.md 2-1절). 앞 파일이 운영에 들어간 뒤라 덧댄다
const LESS_PATH = fileOf('./migrations/20261213170000_mediai_less.sql')
const LESS = existsSync(LESS_PATH) ? readFileSync(LESS_PATH, 'utf-8') : ''
// 주석을 뺀 SQL 글자, 그리고 함수 몸통($$ … $$)까지 뺀 글자(맨 위 문장만 본다)
const SQL = MIGRATION.split('\n')
  .map((line) => line.replace(/--.*$/, ''))
  .join('\n')
const TOP = SQL.replace(/\$\$[\s\S]*?\$\$/g, "''")

const SUPABASE_MOCK = `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  -- Supabase는 public에 새로 만든 표 · 함수 · 순서표에 anon · authenticated 모든 권한을 준다(migration이 거둬야 한다)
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
`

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

// 관리자 여럿 migration은 붙이기 전에 주 관리자 후보(구글로 들어온 관리자) 하나를 본다(시험 데이터에서는 지워진다)
const OP = '00000000-0000-4000-8000-0000000000ff'
const MULTI_ADMIN_SEED = `
  insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}');
  insert into public.admins (user_id) values ('${OP}');
`

const A = '00000000-0000-4000-8000-0000000000a1' // 승인된 병원 HA 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크(병원 줄 없음)
const B = '00000000-0000-4000-8000-0000000000b1' // 승인된 다른 병원 HB 원장
const P = '00000000-0000-4000-8000-0000000000c2' // 승인 대기 병원 원장
const R = '00000000-0000-4000-8000-0000000000e1' // 거절된 병원 원장
const E = '00000000-0000-4000-8000-0000000000e9' // 병원 줄도 데스크 줄도 없음
const C = '00000000-0000-4000-8000-0000000000c1' // 관리자, 승인된 병원 HC 원장
const D = '00000000-0000-4000-8000-0000000000d1' // 관리자, 병원 없음
const USERS = [A, K, B, P, R, E, C, D]
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const STATUS: Record<string, 'approved' | 'pending' | 'rejected'> = { [A]: 'approved', [B]: 'approved', [P]: 'pending', [R]: 'rejected', [C]: 'approved' }
const CLINIC: Record<string, string> = { [A]: '가나의원', [B]: '다라의원', [P]: '마바의원', [R]: '사아의원', [C]: '자차의원' }
const emailOf = (user: string) => `u-${user.slice(-2)}@fake.test`

type Row = Record<string, unknown>
type Json = Record<string, unknown>
const SLOW = { timeout: 120_000 }

// ── 이 파일이 더하는 것(design.md 2절) ─────────────────────────────────────
const TABLES = ['mediai_docs', 'mediai_questions', 'mediai_sections', 'mediai_state']
// 쓰는 사람(원장 · 관리자)이 부르는 함수: [이름(인자 타입), 부르는 글]
const CAN_CALLS: [string, string][] = [
  ['mediai_ask(text)', `select public.mediai_ask('수납 마감은 몇 시인가요')`],
  ['mediai_my(uuid)', `select public.mediai_my(gen_random_uuid())`],
  ['mediai_drop(uuid)', `select public.mediai_drop(gen_random_uuid())`],
  ['mediai_leave(uuid,text)', `select public.mediai_leave(gen_random_uuid(), '가짜 질문')`],
  ['mediai_on()', `select public.mediai_on()`],
  ['mediai_top()', `select public.mediai_top()`],
]
// 관리자만 부르는 함수
const BOSS_CALLS: [string, string][] = [
  ['mediai_next(boolean)', `select public.mediai_next(true)`],
  ['mediai_answer(uuid,text,text,jsonb)', `select public.mediai_answer(gen_random_uuid(), 'answer', '네', '[]')`],
  ['mediai_index(integer)', `select public.mediai_index(0)`],
  ['mediai_set_vecs(jsonb)', `select public.mediai_set_vecs('[]')`],
  ['mediai_put_doc(text,jsonb,uuid)', `select public.mediai_put_doc('가짜', '[{"title":"가","body":"나"}]', null)`],
  ['mediai_drop_doc(uuid)', `select public.mediai_drop_doc(gen_random_uuid())`],
  ['mediai_docs_list()', `select public.mediai_docs_list()`],
  ['mediai_left_list()', `select public.mediai_left_list()`],
  ['mediai_write_answer(uuid,text,text)', `select public.mediai_write_answer(gen_random_uuid(), '제목', '답')`],
  ['mediai_left_close(uuid)', `select public.mediai_left_close(gen_random_uuid())`],
  ['mediai_notes()', `select public.mediai_notes()`],
  ['mediai_note_save(uuid,text)', `select public.mediai_note_save(gen_random_uuid(), '답')`],
]
const USER_FUNCTIONS = [...CAN_CALLS, ...BOSS_CALLS].map(([fn]) => fn)

// ── 지어낸 메뉴얼 ───────────────────────────────────────────────────────
const BOOK = [
  { title: '수납 마감 시간', body: '수납은 저녁 7시에 마감한다.\n토요일은 오후 2시에 마감한다.' },
  { title: '직원 휴가 신청', body: '휴가는 2주 전에 팀장에게 말한다.' },
  { title: '주차 안내', body: '주차는 2시간까지 무료다.' },
]
const VEC = Buffer.from(new Int8Array(1024).fill(7).buffer).toString('base64')

let db: PGlite // 앞 사슬 → 이 파일 → 이 파일
type Shape = Awaited<ReturnType<typeof shapeOf>>
let before: Shape
let first: Shape
let second: Shape
let firstRows: Row[]
let secondRows: Row[]

async function operator() {
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}

/** 그 사용자로 로그인한 것처럼. headers = PostgREST가 넘기는 요청 머리 JSON 글자 */
async function become(user: string, headers: string | null = null) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, email: emailOf(user) })])
  if (headers !== null) await db.query(`select set_config('request.headers', $1, false)`, [headers])
  await db.exec('set role authenticated')
}

async function becomeAnon() {
  await operator()
  await db.exec('set role anon')
}

/** 관리자 C가 그 의원 보기를 시작하고 받은 열쇠를 요청 머리 x-ssk-view에 담은 채로 있는다 */
async function viewAs(hospital: string) {
  await become(C)
  const [{ key }] = await rows(`select public.start_admin_view($1) as key`, [hospital])
  await become(C, JSON.stringify({ 'x-ssk-view': key }))
}

async function rows(sql: string, params: unknown[] = []) {
  return (await db.query<Row>(sql, params)).rows
}

/** 부른 결과: 'ok' 또는 'error <오류 번호>' */
async function outcome(run: () => Promise<unknown>) {
  try {
    await run()
    return 'ok'
  } catch (error) {
    return `error ${(error as { code?: string }).code ?? '?'}`
  }
}

async function fn<T = unknown>(call: string, params: unknown[] = []): Promise<T> {
  return (await rows(`select public.${call} as v`, params))[0].v as T
}

const ask = (text: string) => fn<{ id: string; ahead: number }>('mediai_ask($1)', [text])
const my = (id: string) => fn<Json | null>('mediai_my($1)', [id])
const next = (take: boolean) => fn<{ question: { id: string; text: string } | null; ver: number; todo: number; today: number }>('mediai_next($1)', [take])
const answer = (id: string, kind: string, text: string, cites: unknown = []) =>
  fn('mediai_answer($1, $2, $3, $4)', [id, kind, text, cites === null ? null : JSON.stringify(cites)])
const putDoc = (name: unknown, sections: unknown, replace: string | null = null) =>
  fn<string>('mediai_put_doc($1, $2, $3)', [name, sections === null ? null : JSON.stringify(sections), replace])
const leftList = () => fn<{ id: string; text: string; hospitals: string[]; times: number; lastAt: string }[]>('mediai_left_list()')
const docsList = () => fn<{ id: string; name: string; kind: string; count: number; ready: number; createdAt: string }[]>('mediai_docs_list()')
const notes = () => fn<{ id: string; title: string; body: string }[]>('mediai_notes()')

/** 운영자 눈으로 본 질문 한 줄 */
async function questionRow(id: string) {
  await operator()
  return (await rows('select * from public.mediai_questions where id = $1', [id]))[0]
}

async function verNow() {
  await operator()
  return Number((await rows('select ver from public.mediai_state where id = 1'))[0].ver)
}

/** 운영자가 시각 칸을 뒤로 돌린다 */
async function age(id: string, column: 'created_at' | 'done_at', interval: string) {
  await operator()
  await db.query(`update public.mediai_questions set ${column} = now() - $2::interval where id = $1`, [id, interval])
}

/** 그 사람이 묻고 관리자가 답한 질문 id */
async function answered(user: string, text: string, kind: 'answer' | 'none' | 'check' | 'ask', cites: unknown = [], reply = kind === 'answer' ? '저녁 7시예요.' : '') {
  await become(user)
  const { id } = await ask(text)
  await become(C)
  expect((await next(true)).question).toEqual({ id, text })
  await answer(id, kind, reply, cites)
  return id
}

const leave = (id: string, text: string | null) => fn('mediai_leave($1, $2)', [id, text])

/** '없어요'를 받고 남긴 질문 id */
async function leftBy(user: string, text: string) {
  const id = await answered(user, text, 'none')
  await become(user)
  await leave(id, text)
  return id
}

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
      `select c.relname, c.relrowsecurity, (select array_agg(item::text order by item::text) from unnest(c.relacl) item) as acl,
              (select array_agg(a.attname || ':' || a.attacl::text order by a.attnum) from pg_attribute a
                where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attacl is not null) as columns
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
              (select array_agg(item::text order by item::text) from unnest(p.proacl) item) as acl
       from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' order by 1`,
    ),
  }
}

const bare = (name: unknown) => String(name).replace(/^public\./, '')
const isMediai = (name: unknown) => bare(name).startsWith('mediai_')
const aclOf = (acl: unknown) => (acl as string[] | null) ?? []

async function resetData() {
  await operator()
  // mediai_docs의 넣은 사람이 auth.users를 가리켜 네 표 가운데 셋이 함께 비워진다
  await db.exec('truncate auth.users cascade')
  for (const user of USERS) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [user, emailOf(user)])
    if (STATUS[user] === undefined) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, $3, '홍길동', $4, $5)`, [
      hospitalOf(user),
      user,
      CLINIC[user],
      emailOf(user),
      STATUS[user],
    ])
  }
  await db.query('insert into public.admins (user_id) values ($1), ($2)', [C, D])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, $2)`, [HA, emailOf(K)])
  await db.exec(`update public.mediai_state set seen_at = null, ver = 0`).catch(() => undefined)
}

async function dump() {
  await operator()
  return [
    ...(await rows('select id, name, kind, gone_at::text from public.mediai_docs order by id')),
    ...(await rows('select id, title, body, vec, gone_at::text from public.mediai_sections order by id')),
    ...(await rows('select id, text, state from public.mediai_questions order by id')),
    ...(await rows('select id, ver, seen_at::text from public.mediai_state order by id')),
  ]
}

beforeAll(async () => {
  db = await PGlite.create()
  await db.exec(SUPABASE_MOCK)
  await db.exec(STORAGE_MOCK)
  for (const name of CHAIN_NAMES) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(MULTI_ADMIN_SEED)
    await db.exec(read(`./migrations/${name}`))
  }
  before = await shapeOf(db)
  await db.exec(MIGRATION)
  await db.exec(LESS)
  first = await shapeOf(db)
  await resetData()
  // 첫 실행 뒤 줄을 심어 두 번째 실행이 그대로 두는지 본다. 파일이 없으면 그 시험만 실패하게
  firstRows = await (async () => {
    await become(C)
    await putDoc('가짜 메뉴얼', BOOK)
    await become(A)
    await ask('수납 마감은 몇 시인가요')
    await become(C)
    await next(false)
    return dump()
  })().catch(() => [])
  await operator()
  await db.exec(MIGRATION)
  await db.exec(LESS)
  second = await shapeOf(db)
  secondRows = await dump().catch(() => [])
}, 300_000)

afterAll(async () => {
  await db.close()
})

beforeEach(async () => {
  await resetData()
}, 60_000)

describe('AC-13001.1 파일 · 두 번 실행 · 표 모양 · 권한', SLOW, () => {
  it('AC-13001.1: 파일이 있고 줄 끝이 LF이며 머리 주석에 무엇 · 실행 · 두 번 · 관문 · 명세 · ADR 번호가 있다', () => {
    for (const name of ['20261028000000_auth.sql', '20261118100000_desk_accounts.sql', '20261124000000_admin_view.sql']) expect(CHAIN_NAMES).toContain(name)
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [...TABLES, 'REQ-13001', 'ADR-079', '20261028000000_auth.sql', '20261118100000_desk_accounts.sql', '20261124000000_admin_view.sql', '두 번 돌려도 그대로다', '관문', '환자']) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-13001.1: 두 번 돌려도 되는 문장만 쓰고, 줄이나 표를 지우는 문장이 함수 안에도 없다', () => {
    expect((TOP.match(/create\s+table\s+if\s+not\s+exists\s+public\.mediai_/gi) ?? []).length).toBe(4)
    expect(TOP).not.toMatch(/create\s+table\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+(unique\s+)?index\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+function/i)
    expect(SQL).not.toMatch(/\b(truncate|delete\s+from|execute\s+format)\b/i)
    expect(SQL).not.toMatch(/\bdrop\s+(?!policy\s+if\s+exists)/i)
    for (const [, name, table] of TOP.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+(\S+)/gi)) {
      expect(TOP, name).toContain(`drop policy if exists "${name}" on ${table};`)
    }
    // 여러 파일이 같이 쓰는 함수는 다시 만들지 않는다
    for (const shared of ['my_hospital_id', 'admin_view_hospital_id', 'read_hospital_id']) expect(TOP).not.toMatch(new RegExp(`function\\s+public\\.${shared}\\b`, 'i'))
  })

  it('AC-13001.1: 덧댄 파일도 줄 끝이 LF이고 줄 · 표를 지우지 않으며, 치우는 것은 옛 남기기 함수 · 갈래 제약 · 색인 하나뿐이다', () => {
    expect(LESS).not.toBe('')
    expect(LESS).not.toContain('\r')
    const sql = LESS.split('\n').map((line) => line.replace(/--.*$/, '')).join('\n')
    expect(sql).not.toMatch(/\b(truncate|delete\s+from|drop\s+table|drop\s+column|execute\s+format)\b/i)
    expect(sql.match(/\bdrop\s+\w+\s+if\s+exists\s+[\w.]+(\([^)]*\))?/gi)).toEqual(['drop constraint if exists mediai_questions_kind_check', 'drop index if exists public.mediai_questions_words', 'drop function if exists public.mediai_leave(uuid)'])
    for (const word of ['REQ-13001', 'ADR-079', '20261213100000_mediai.sql', '두 번 돌려도 그대로다', '관문']) expect(LESS, word).toContain(word)
  })

  it('AC-13001.1: 두 번째 실행 뒤 모양과 이미 있던 줄이 첫 실행 뒤와 같다', () => {
    expect(second).toEqual(first)
    expect(firstRows).toHaveLength(1 + 3 + 1 + 1)
    expect(secondRows).toEqual(firstRows)
  })

  it('AC-13001.1: 이 파일은 mediai_ 것만 더하고 앞에 있던 표 · 정책 · 함수 · 권한을 바꾸지 않는다', () => {
    const rest = (shape: Shape) => ({
      columns: shape.columns.filter((r) => !isMediai(r.table_name)),
      constraints: shape.constraints.filter((r) => !isMediai(r.tbl)),
      access: shape.access.filter((r) => !isMediai(r.relname)),
      indexes: shape.indexes.filter((r) => !isMediai(r.tablename)),
      policies: shape.policies.filter((r) => !isMediai(r.tablename)),
      triggers: shape.triggers.filter((r) => !isMediai(r.tbl)),
      functions: shape.functions.filter((r) => !isMediai(r.fn)),
    })
    expect(rest(first)).toEqual(rest(before))
    expect(first.access.filter((r) => isMediai(r.relname)).map((r) => r.relname)).toEqual(TABLES)
  })

  it('AC-13001.1: 표 넷은 RLS가 켜져 있고 public · anon 권한이 없으며, authenticated는 docs · sections의 정해 둔 칸 읽기뿐이다', () => {
    for (const table of TABLES) {
      const access = first.access.find((r) => r.relname === table)
      expect(access?.relrowsecurity, table).toBe(true)
      expect(aclOf(access?.acl).filter((item) => /^(anon|authenticated)?=/.test(item)), table).toEqual([])
    }
    const cells = (table: string) => aclOf(first.access.find((r) => r.relname === table)?.columns)
    const readable = (table: string) => cells(table).map((item) => item.split(':')[0])
    expect(readable('mediai_docs')).toEqual(['id', 'name', 'kind', 'created_at', 'gone_at'])
    expect(readable('mediai_sections')).toEqual(['id', 'doc_id', 'ord', 'title', 'body', 'gone_at'])
    for (const item of [...cells('mediai_docs'), ...cells('mediai_sections')]) expect(item).toMatch(/:\{authenticated=r\/[^,]+\}$/)
    expect(cells('mediai_questions')).toEqual([])
    expect(cells('mediai_state')).toEqual([])
  })

  it('AC-13001.1: 정책은 docs · sections 읽기 하나씩뿐이다(authenticated만)', () => {
    const mine = first.policies.filter((r) => isMediai(r.tablename))
    expect(mine.map((r) => [r.tablename, r.cmd, r.roles, r.with_check])).toEqual([
      ['mediai_docs', 'SELECT', ['authenticated'], null],
      ['mediai_sections', 'SELECT', ['authenticated'], null],
    ])
    for (const policy of mine) {
      expect(String(policy.qual)).toContain('mediai_can()')
      expect(String(policy.qual)).toContain('gone_at IS NULL')
    }
  })

  it('AC-13001.1: 함수는 모두 search_path가 비어 있고 public · anon이 실행할 수 없으며, authenticated는 정해 둔 것만 실행한다', () => {
    const mine = first.functions.filter((r) => isMediai(r.fn))
    expect(mine.map((r) => bare(r.fn))).toEqual(expect.arrayContaining(USER_FUNCTIONS))
    for (const f of mine) {
      expect(f.config, String(f.fn)).toEqual(['search_path=""'])
      expect(aclOf(f.acl).filter((item) => /^(anon)?=/.test(item)), String(f.fn)).toEqual([])
      // 실행 권한 칸이 비어 있으면(null) public이 부를 수 있는 기본값이다
      expect(f.acl, String(f.fn)).not.toBeNull()
    }
    const open = mine.filter((f) => aclOf(f.acl).some((item) => item.startsWith('authenticated='))).map((f) => bare(f.fn))
    expect(open.sort()).toEqual([...USER_FUNCTIONS, 'mediai_can()'].sort())
    for (const f of mine.filter((r) => open.includes(bare(r.fn)))) expect(f.definer, String(f.fn)).toBe(true)
  })

  it('AC-13001.1: 표 제약이 정해 둔 값만 받는다(운영자가 넣어도)', async () => {
    await become(C)
    const doc = await putDoc('가짜 메뉴얼', BOOK)
    await operator()
    const bad = [
      `insert into public.mediai_docs (name, kind) values ('', 'file')`,
      `insert into public.mediai_docs (name, kind) values (repeat('가', 201), 'file')`,
      `insert into public.mediai_docs (name, kind) values ('가', 'etc')`,
      `insert into public.mediai_sections (doc_id, ord, title, body) values ('${doc}', -1, '가', '나')`,
      `insert into public.mediai_sections (doc_id, ord, title, body) values ('${doc}', 9, '', '나')`,
      `insert into public.mediai_sections (doc_id, ord, title, body) values ('${doc}', 9, repeat('가', 121), '나')`,
      `insert into public.mediai_sections (doc_id, ord, title, body) values ('${doc}', 9, '가', '')`,
      `insert into public.mediai_sections (doc_id, ord, title, body) values ('${doc}', 9, '가', repeat('나', 1001))`,
      `insert into public.mediai_sections (doc_id, ord, title, body, vec) values ('${doc}', 9, '가', '나', repeat('A', 2001))`,
      `insert into public.mediai_questions (user_id, text) values ('${A}', repeat('가', 301))`,
      `insert into public.mediai_questions (user_id, text, state) values ('${A}', '가나', 'etc')`,
      `insert into public.mediai_questions (user_id, text, state, kind) values ('${A}', '가나', 'done', 'etc')`,
      `insert into public.mediai_questions (user_id, text, answer) values ('${A}', '가나', repeat('가', 1001))`,
      `insert into public.mediai_questions (user_id, text, cites) values ('${A}', '가나', '{}')`,
      `insert into public.mediai_questions (user_id, text, cites) values ('${A}', '가나', '[1,2,3,4,5]')`,
      `insert into public.mediai_state (id) values (2)`,
    ]
    for (const sql of bad) expect(await outcome(() => db.query(sql)), sql).toBe('error 23514')
  })
})

describe('AC-13001.2 읽는 사람', SLOW, () => {
  const SEE_DOCS = 'select name from public.mediai_docs order by name'
  const SEE_SECTIONS = 'select title from public.mediai_sections order by title'

  it('AC-13001.2: 승인된 원장과 관리자(병원 없는 관리자도)는 빠지지 않은 메뉴얼과 꼭지만 읽는다', async () => {
    await become(C)
    const old = await putDoc('옛 메뉴얼', [{ title: '옛 꼭지', body: '옛 글' }])
    await putDoc('가짜 메뉴얼', BOOK)
    await fn('mediai_drop_doc($1)', [old])
    for (const user of [A, B, C, D]) {
      await become(user)
      expect(await rows(SEE_DOCS), user).toEqual([{ name: '가짜 메뉴얼' }])
      expect((await rows(SEE_SECTIONS)).map((r) => r.title), user).toEqual(['수납 마감 시간', '주차 안내', '직원 휴가 신청'])
    }
  })

  it('AC-13001.2: 찾기 값(vec)과 넣은 사람(created_by)은 원장도 관리자도 읽지 못한다', async () => {
    for (const user of [A, C]) {
      await become(user)
      expect(await outcome(() => db.query('select vec from public.mediai_sections'))).toBe('error 42501')
      expect(await outcome(() => db.query('select * from public.mediai_sections'))).toBe('error 42501')
      expect(await outcome(() => db.query('select created_by from public.mediai_docs'))).toBe('error 42501')
    }
  })

  it('AC-13001.2: 데스크 · 대기 · 거절 · 병원 없는 사람 · 다른 의원을 보는 중인 관리자는 0줄이고 anon은 거부다', async () => {
    await become(C)
    await putDoc('가짜 메뉴얼', BOOK)
    for (const user of [K, P, R, E]) {
      await become(user)
      expect(await rows(SEE_DOCS), user).toEqual([])
      expect(await rows(SEE_SECTIONS), user).toEqual([])
    }
    await viewAs(HA)
    expect(await rows(SEE_DOCS)).toEqual([])
    expect(await rows(SEE_SECTIONS)).toEqual([])
    await becomeAnon()
    expect(await outcome(() => db.query(SEE_DOCS))).toBe('error 42501')
    expect(await outcome(() => db.query(SEE_SECTIONS))).toBe('error 42501')
  })

  it('AC-13001.2: 누구도 네 표에 직접 쓰지 못하고 질문 · 상태 표는 읽지도 못한다', async () => {
    const writes = [
      `insert into public.mediai_docs (name, kind) values ('가', 'file')`,
      `update public.mediai_docs set name = '가'`,
      `delete from public.mediai_docs`,
      `insert into public.mediai_sections (doc_id, ord, title, body) values (gen_random_uuid(), 0, '가', '나')`,
      `update public.mediai_sections set body = '가'`,
      `delete from public.mediai_sections`,
      `insert into public.mediai_questions (user_id, text) values ('${A}', '가나')`,
      `update public.mediai_questions set text = ''`,
      `delete from public.mediai_questions`,
      `update public.mediai_state set ver = 9`,
      `select * from public.mediai_questions`,
      `select * from public.mediai_state`,
    ]
    for (const who of [() => become(A), () => become(C), () => become(K), becomeAnon]) {
      await who()
      for (const sql of writes) expect(await outcome(() => db.query(sql)), sql).toBe('error 42501')
    }
  })

  it('AC-13001.2: 원장 · 관리자 함수는 데스크 · 대기 · 거절 · 병원 없는 사람 · 보는 중인 관리자 · anon에게 42501이다', async () => {
    const who: [string, () => Promise<void>][] = [
      ['desk', () => become(K)],
      ['pending', () => become(P)],
      ['rejected', () => become(R)],
      ['none', () => become(E)],
      ['view', () => viewAs(HA)],
      ['anon', becomeAnon],
    ]
    for (const [name, be] of who) {
      await be()
      for (const [fnName, call] of CAN_CALLS) expect(await outcome(() => db.query(call)), `${name} ${fnName}`).toBe('error 42501')
    }
    await operator()
    expect(await rows('select id from public.mediai_questions')).toEqual([])
  })

  it('AC-13001.2: 안에서만 쓰는 함수는 로그인한 사람도 부르지 못한다', async () => {
    await operator()
    const hidden = (await rows(`select p.oid::regprocedure::text as fn from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'mediai\\_%'`))
      .map((r) => bare(r.fn))
      .filter((name) => !USER_FUNCTIONS.includes(name) && name !== 'mediai_can()')
    expect(hidden).toContain('mediai_boss()')
    for (const name of hidden) {
      expect((await rows(`select has_function_privilege('authenticated', $1, 'execute') as a, has_function_privilege('anon', $1, 'execute') as b`, [`public.${name}`]))[0], name).toEqual({ a: false, b: false })
    }
  })
})

describe('AC-13001.3 묻기', SLOW, () => {
  it('AC-13001.3: 원장의 질문이 앞뒤 빈칸 없이 그 사람 · 그 병원으로 쌓이고 id와 앞에 기다리는 수를 준다', async () => {
    await become(A)
    const asked = await ask('  수납 마감은 몇 시인가요?\n')
    expect(asked).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), ahead: 0 })
    expect(await questionRow(asked.id)).toMatchObject({ user_id: A, hospital_id: HA, text: '수납 마감은 몇 시인가요?', state: 'wait', kind: null, answer: '', cites: [] })
    await become(D)
    const own = await ask('병원 없는 관리자 질문')
    expect(await questionRow(own.id)).toMatchObject({ user_id: D, hospital_id: null })
  })

  it('AC-13001.3: 2~300자만 받는다(글자 수로), 문장 부호뿐인 글과 빈 글은 22023이다', async () => {
    await become(A)
    expect(await outcome(() => ask('가나'))).toBe('ok')
    expect(await outcome(() => ask('가'.repeat(300)))).toBe('ok')
    expect(await outcome(() => ask(`  ${'😀가'.repeat(150)}  `))).toBe('ok')
    for (const bad of ['가', ' 가 ', '', '   ', '?!', '... ,,', '가'.repeat(301), null as unknown as string]) expect(await outcome(() => ask(bad)), String(bad)).toBe('error 22023')
  })

  it('AC-13001.3: 주민번호 모양이면 저장하지 않고 22023이다(붙임표 · 빈칸 · 붙여 쓴 것 · 전각), 다른 숫자는 받는다', async () => {
    await become(A)
    const bad = ['900101-1234567 환자 수납', '김 900101 - 1234567', '9001011234567', '900101 1234567', '９００１０１－１２３４５６７', '900101—1234567']
    for (const text of bad) expect(await outcome(() => ask(text)), text).toBe('error 22023')
    await operator()
    expect(await rows('select id from public.mediai_questions')).toEqual([])
    await become(A)
    for (const text of ['2026-12-13 휴진인가요', '도수 1회 80,000원 맞나요', '코드 12345678901234 뭐예요']) expect(await outcome(() => ask(text)), text).toBe('ok')
  })

  it('AC-13001.3: 새로 물으면 앞에 낸 내 기다리는 질문(잡힌 것도)은 거두고 남의 것은 그대로다', async () => {
    await become(B)
    const other = await ask('다른 원장 질문')
    await become(A)
    const one = await ask('첫 질문')
    const two = await ask('둘째 질문')
    expect((await questionRow(one.id)).state).toBe('gone')
    await become(C)
    await next(true) // 다른 원장 것
    expect((await next(true)).question?.id).toBe(two.id)
    await become(A)
    const three = await ask('셋째 질문')
    expect((await questionRow(two.id)).state).toBe('gone')
    expect((await questionRow(three.id)).state).toBe('wait')
    expect((await questionRow(other.id)).state).toBe('work')
  })

  it('AC-13001.3: 앞에 기다리는 수는 3분 안에 낸 다른 사람의 wait · work만 센다', async () => {
    await become(B)
    const work = await ask('잡힌 질문')
    await become(C)
    await next(true)
    const wait = await ask('기다리는 질문')
    await become(A)
    expect((await ask('내 질문')).ahead).toBe(2)
    await age(work.id, 'created_at', '4 minutes')
    await become(A)
    expect((await ask('내 질문 둘')).ahead).toBe(1)
    await become(C)
    await fn('mediai_drop($1)', [wait.id])
    await become(A)
    expect((await ask('내 질문 셋')).ahead).toBe(0)
  })

  it('AC-13001.3: 한 사람이 하루(한국 날짜) 200번까지이고 넘으면 P0429다. 어제 것과 남의 것은 세지 않는다', async () => {
    await operator()
    const korea = `(date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')`
    const many = (user: string, n: number, at: string) =>
      db.query(`insert into public.mediai_questions (user_id, text, state, created_at) select $1, '가짜 질문', 'gone', ${at} from generate_series(1, ${n})`, [user])
    await many(A, 300, `${korea} - interval '1 second'`)
    await many(B, 300, korea)
    await many(A, 199, korea)
    await become(A)
    expect(await outcome(() => ask('이백 번째'))).toBe('ok')
    expect(await outcome(() => ask('이백한 번째'))).toBe('error P0429')
    await operator()
    expect((await rows(`select count(*)::int as n from public.mediai_questions where user_id = $1 and created_at >= ${korea}`, [A]))[0].n).toBe(200)
    expect((await rows(`select state from public.mediai_questions where text = '이백 번째'`))[0].state).toBe('wait')
  })
})

describe('AC-13001.4 내 질문 보기', SLOW, () => {
  it('AC-13001.4: 상태 · 답 · 근거 · 앞에 기다리는 수 · 켜짐을 주고, 남의 질문과 없는 질문은 null이다', async () => {
    await become(B)
    await ask('앞 질문')
    await become(A)
    const { id } = await ask('수납 마감은 몇 시인가요')
    expect(await my(id)).toEqual({ state: 'wait', kind: null, answer: '', cites: [], ahead: 1, on: false })
    for (const user of [B, C]) {
      await become(user)
      expect(await my(id), user).toBeNull()
    }
    expect(await my('00000000-0000-4000-8000-00000000dead')).toBeNull()
    await become(C)
    await next(true)
    await next(true)
    await become(A)
    expect(await my(id)).toMatchObject({ state: 'work', ahead: 1, on: true })
    const cites = [{ id: '00000000-0000-4000-8000-0000000000aa', quotes: ['수납은 저녁 7시에 마감한다.'] }]
    await become(C)
    await answer(id, 'answer', '저녁 7시예요.', cites)
    await become(A)
    expect(await my(id)).toEqual({ state: 'done', kind: 'answer', answer: '저녁 7시예요.', cites, ahead: 0, on: true })
  })

  it('AC-13001.4: mediai_drop은 내 기다리는 질문만 거둔다(남의 것 · 끝난 것은 그대로, 오류 없음)', async () => {
    await become(A)
    const { id } = await ask('거둘 질문')
    await become(B)
    await fn('mediai_drop($1)', [id])
    expect((await questionRow(id)).state).toBe('wait')
    await become(A)
    await fn('mediai_drop($1)', [id])
    expect((await questionRow(id)).state).toBe('gone')
    const done = await answered(A, '끝난 질문', 'answer')
    await become(A)
    await fn('mediai_drop($1)', [done])
    expect((await questionRow(done)).state).toBe('done')
  })
})

describe('AC-13001.5 AI 컴퓨터가 질문 가져가기', SLOW, () => {
  it('AC-13001.5: mediai_next(true)는 살아 있음을 적고 3분 안 가장 오래된 기다리는 질문 하나를 잡아 준다', async () => {
    await become(A)
    expect(await fn('mediai_on()')).toBe(false)
    const old = await ask('너무 오래된 질문')
    await age(old.id, 'created_at', '4 minutes')
    await become(B)
    const one = await ask('먼저 낸 질문')
    await age(one.id, 'created_at', '1 minute')
    await become(D)
    const two = await ask('나중 질문')
    await become(C)
    expect(await next(true)).toEqual({ question: { id: one.id, text: '먼저 낸 질문' }, ver: 0, todo: 0, today: 0 })
    expect((await questionRow(one.id)).state).toBe('work')
    expect((await questionRow(one.id)).taken_at).not.toBeNull()
    await become(C)
    expect((await next(true)).question).toEqual({ id: two.id, text: '나중 질문' })
    expect((await next(true)).question).toBeNull()
    expect((await questionRow(old.id)).state).toBe('wait')
    await become(A)
    expect(await fn('mediai_on()')).toBe(true)
  })

  it('AC-13001.5: mediai_next(false)는 살아 있음만 적고 질문을 잡지 않는다. 30초 넘게 소식이 없으면 꺼진 것이다', async () => {
    await become(A)
    const { id } = await ask('기다리는 질문')
    await become(C)
    expect((await next(false)).question).toBeNull()
    expect((await questionRow(id)).state).toBe('wait')
    await become(A)
    expect(await fn('mediai_on()')).toBe(true)
    await operator()
    await db.exec(`update public.mediai_state set seen_at = now() - interval '31 seconds'`)
    await become(A)
    expect(await fn('mediai_on()')).toBe(false)
    expect(await my(id)).toMatchObject({ on: false })
  })

  // PGlite는 이음이 하나라 둘이 동시에 부를 수 없다 → 같은 줄을 잡지 않는 잠금 글자로 본다
  it('AC-13001.5: 둘이 동시에 불러도 같은 질문을 잡지 않게 for update skip locked로 한 줄만 잡는다', () => {
    const body = /create or replace function public\.mediai_next[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(SQL)?.[1] ?? ''
    expect(body.replace(/\s+/g, ' ')).toMatch(/state = 'wait'[^;]*order by [^;]*limit 1 for update skip locked/)
  })

  it('AC-13001.5: 관리자가 아니거나 다른 의원을 보는 중이면 관리자 함수가 모두 42501이다', async () => {
    const who: [string, () => Promise<void>][] = [
      ['owner', () => become(A)],
      ['desk', () => become(K)],
      ['pending', () => become(P)],
      ['none', () => become(E)],
      ['view', () => viewAs(HA)],
      ['anon', becomeAnon],
    ]
    for (const [name, be] of who) {
      await be()
      for (const [fnName, call] of BOSS_CALLS) expect(await outcome(() => db.query(call)), `${name} ${fnName}`).toBe('error 42501')
    }
    await operator()
    expect((await rows('select seen_at from public.mediai_state'))[0].seen_at).toBeNull()
  })

  it('AC-13001.5: todo는 찾기 값이 없는 안 빠진 꼭지 수, today는 오늘(한국 날짜) 답한 질문 수다', async () => {
    await become(C)
    const doc = await putDoc('가짜 메뉴얼', BOOK)
    expect(await next(false)).toMatchObject({ ver: 1, todo: 3, today: 0 })
    const index = await fn<{ id: string }[]>('mediai_index(0)')
    await fn('mediai_set_vecs($1)', [JSON.stringify([{ id: index[0].id, vec: VEC }])])
    expect(await next(false)).toMatchObject({ ver: 1, todo: 2 })
    await answered(A, '답한 질문', 'answer')
    await answered(B, '없는 질문', 'none')
    const yesterday = await answered(D, '어제 답한 질문', 'answer')
    await age(yesterday, 'done_at', '25 hours')
    await become(C)
    expect(await next(false)).toMatchObject({ today: 2 })
    await fn('mediai_drop_doc($1)', [doc])
    expect(await next(false)).toMatchObject({ ver: 2, todo: 0 })
  })
})

describe('AC-13001.6 답 적기(AI 컴퓨터)', SLOW, () => {
  it('AC-13001.6: 잡은 질문에만 답이 적힌다. 안 잡은 것 · 거둔 것 · 이미 답한 것은 바뀌지 않는다', async () => {
    await become(A)
    const { id } = await ask('수납 마감은 몇 시인가요')
    await become(C)
    await answer(id, 'answer', '너무 이른 답')
    expect(await questionRow(id)).toMatchObject({ state: 'wait', answer: '' })
    await become(C)
    await next(true)
    await answer(id, 'answer', '저녁 7시예요.')
    await answer(id, 'none', '')
    // 답이 적히는 그 자리에서 질문 글이 없어진다
    expect(await questionRow(id)).toMatchObject({ state: 'done', kind: 'answer', answer: '저녁 7시예요.', text: '' })
    const back = await answered(A, '주사 얼마예요', 'ask', [], '어떤 주사인지 함께 적어 다시 물어봐 주세요.')
    expect(await questionRow(back)).toMatchObject({ state: 'done', kind: 'ask', text: '' })
    expect((await questionRow(id)).done_at).not.toBeNull()
    await become(A)
    const gone = await ask('거둘 질문')
    await become(C)
    await next(true)
    await become(A)
    await fn('mediai_drop($1)', [gone.id])
    await become(C)
    await answer(gone.id, 'answer', '늦은 답')
    expect(await questionRow(gone.id)).toMatchObject({ state: 'gone', kind: null, answer: '' })
  })

  it('AC-13001.6: 종류 · 글 길이 · 근거 모양이 틀리면 22023이고 아무것도 바뀌지 않는다', async () => {
    await become(A)
    const { id } = await ask('수납 마감은 몇 시인가요')
    await become(C)
    await next(true)
    const cite = { id: '00000000-0000-4000-8000-0000000000aa', quotes: ['글'] }
    const bad: [unknown, unknown, unknown][] = [
      ['etc', '답', []],
      [null, '답', []],
      ['answer', null, []],
      ['answer', '가'.repeat(1001), []],
      ['answer', '답', null],
      ['answer', '답', { id: cite.id }],
      ['answer', '답', [cite, cite, cite, cite, cite]],
      ['answer', '답', ['글']],
      ['answer', '답', [{ ...cite, id: 'x' }]],
      ['answer', '답', [{ id: cite.id }]],
      ['answer', '답', [{ id: cite.id, quotes: [1] }]],
      ['answer', '답', [{ id: cite.id, quotes: '글' }]],
    ]
    for (const [kind, text, cites] of bad) {
      expect(await outcome(() => answer(id, kind as string, text as string, cites)), JSON.stringify([kind, cites])).toBe('error 22023')
    }
    expect((await questionRow(id)).state).toBe('work')
    await become(C)
    await answer(id, 'check', '가'.repeat(1000), [cite, cite, cite, cite])
    expect((await questionRow(id)).state).toBe('done')
  })
})

describe('AC-13001.7 남기기 · AC-13001.11 질문 글을 남기지 않기', SLOW, () => {
  it("AC-13001.7: '없어요'를 받은 내 질문만 글을 함께 주어 남길 수 있고, 다시 눌러도 그대로다", async () => {
    const none = await answered(A, '주차권은 어디서 받나요', 'none', [], '현재 매뉴얼에서 확인하지 못했습니다.')
    for (const user of [B, C]) {
      await become(user)
      expect(await outcome(() => leave(none, '주차권은 어디서 받나요')), user).toBe('error 22023')
    }
    expect(await questionRow(none)).toMatchObject({ left_at: null, text: '' })
    await become(A)
    await leave(none, '  주차권은 어디서 받나요 ')
    const row = await questionRow(none)
    expect(row.left_at).not.toBeNull()
    expect(row.text).toBe('주차권은 어디서 받나요')
    expect(row.answer).toBe('') // 남기는 것은 질문 글뿐이다
    await become(A)
    expect(await outcome(() => leave(none, '다른 글'))).toBe('ok')
    expect(await questionRow(none)).toMatchObject({ left_at: row.left_at, text: '주차권은 어디서 받나요' })
    const done = await answered(A, '수납 마감은 몇 시인가요', 'answer')
    const check = await answered(A, '토요일은요', 'check')
    const back = await answered(A, '주사 얼마예요', 'ask')
    await become(A)
    const wait = await ask('아직 기다리는 질문')
    for (const id of [done, check, back, wait.id]) expect(await outcome(() => leave(id, '남길 글'))).toBe('error 22023')
  })

  it('AC-13001.7: 남길 때도 물을 때처럼 길이 · 주민번호 모양을 본다', async () => {
    const id = await answered(A, '주차권은 어디서 받나요', 'none')
    await become(A)
    for (const bad of [null, '', '가', '?!', '가'.repeat(301), '900101-1234567 환자 주차권']) expect(await outcome(() => leave(id, bad)), String(bad)).toBe('error 22023')
    expect(await questionRow(id)).toMatchObject({ left_at: null, text: '' })
  })

  it('AC-13001.11: 거두거나 새로 물으면 기다리던 질문의 글이 그 자리에서 없어진다', async () => {
    await become(A)
    const dropped = await ask('거둘 질문')
    await fn('mediai_drop($1)', [dropped.id])
    expect(await questionRow(dropped.id)).toMatchObject({ state: 'gone', text: '' })
    await become(A)
    const old = await ask('앞에 물은 것')
    await ask('새로 물은 것')
    expect(await questionRow(old.id)).toMatchObject({ state: 'gone', text: '' })
  })

  it.each(['AI 컴퓨터가 부를 때', '누가 물을 때'])('AC-13001.11: 5분이 지난 남기지 않은 줄은 %s 질문 · 답 · 근거 문장이 없어지고 꼭지 id만 남는다', async (who) => {
    const cite = { id: '00000000-0000-4000-8000-0000000000aa', quotes: ['독감 주사는 4만 원이다.'] }
    const done = await answered(A, '답한 질문', 'answer', [cite])
    const left = await leftBy(A, '남긴 질문')
    const none = await answered(A, '없어요를 받은 질문', 'none', [], '현재 매뉴얼에서 확인하지 못했습니다.')
    const fresh = await answered(B, '방금 질문', 'answer', [cite])
    await become(D)
    const work = await ask('잡힌 채 남은 질문')
    await become(C)
    await next(true)
    await become(A)
    const wait = await ask('못 받은 질문')
    await operator()
    await db.query(`update public.mediai_questions set created_at = now() - interval '6 minutes' where id = any ($1)`, [[done, left, none, work.id, wait.id]])
    if (who === '누가 물을 때') {
      await become(B)
      await ask('새 질문')
    } else {
      await become(C)
      await next(false)
    }
    for (const [id, state] of [[done, 'done'], [none, 'done'], [work.id, 'work'], [wait.id, 'wait']] as const) {
      expect(await questionRow(id), state).toMatchObject({ text: '', answer: '', state })
    }
    expect((await questionRow(done)).cites).toEqual([{ id: cite.id, quotes: [] }])
    expect(await questionRow(left)).toMatchObject({ text: '남긴 질문' })
    expect(await questionRow(fresh)).toMatchObject({ answer: '저녁 7시예요.', cites: [cite] })
    // 비운 뒤에 온 늦은 답은 적히지 않고, 비운 뒤에도 화면에 남은 글로 남길 수 있다
    await become(C)
    await answer(work.id, 'answer', '늦은 답')
    expect(await questionRow(work.id)).toMatchObject({ state: 'work', answer: '' })
    await become(A)
    expect(await outcome(() => leave(none, '없어요를 받은 질문'))).toBe('ok')
  })
})

describe('AC-13001.8 메뉴얼 넣기 · 바꾸기 · 빼기 · 답 적기', SLOW, () => {
  it('AC-13001.8: 넣으면 꼭지가 차례로 생기고 판 번호가 1 늘며, 목록에 꼭지 수와 찾기 값이 있는 수가 보인다', async () => {
    await become(C)
    const one = await putDoc('  가짜 메뉴얼 ', BOOK)
    const two = await putDoc('둘째 메뉴얼', [{ title: '하나', body: '글' }])
    expect(await verNow()).toBe(2)
    await become(C)
    const index = await fn<{ id: string; title: string }[]>('mediai_index(0)')
    await fn('mediai_set_vecs($1)', [JSON.stringify([{ id: index.find((s) => s.title === '주차 안내')?.id, vec: VEC }])])
    expect(await docsList()).toEqual([
      { id: one, name: '가짜 메뉴얼', kind: 'file', count: 3, ready: 1, createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) },
      { id: two, name: '둘째 메뉴얼', kind: 'file', count: 1, ready: 0, createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) },
    ])
    await become(A)
    expect(await rows('select ord, title, body from public.mediai_sections where doc_id = $1 order by ord', [one])).toEqual(BOOK.map((s, ord) => ({ ord, ...s })))
  })

  it('AC-13001.8: 새 파일로 바꾸면 한 번에 옛 것이 빠지고 새 것만 보인다(줄은 남고 빠진 때만 적힘)', async () => {
    await become(C)
    const old = await putDoc('가짜 메뉴얼', BOOK)
    const fresh = await putDoc('가짜 메뉴얼 2판', [{ title: '수납 마감 시간', body: '수납은 저녁 8시에 마감한다.' }], old)
    expect((await docsList()).map((d) => d.id)).toEqual([fresh])
    expect(await verNow()).toBe(2)
    expect((await rows('select gone_at from public.mediai_docs where id = $1', [old]))[0].gone_at).not.toBeNull()
    expect((await rows('select count(*)::int as n, count(gone_at)::int as gone from public.mediai_sections where doc_id = $1', [old]))[0]).toEqual({ n: 3, gone: 3 })
    // 이미 빠진 것이나 없는 것을 바꾸려 하면 아무것도 넣지 않는다
    await become(C)
    for (const id of [old, '00000000-0000-4000-8000-00000000dead']) expect(await outcome(() => putDoc('셋째', BOOK, id))).toBe('error 22023')
    expect((await docsList()).map((d) => d.id)).toEqual([fresh])
    expect(await verNow()).toBe(2)
  })

  it('AC-13001.8: 이름 · 꼭지 모양이 틀리면 22023이고 바꾸려던 옛 메뉴얼도 그대로다', async () => {
    await become(C)
    const old = await putDoc('가짜 메뉴얼', BOOK)
    const ok = { title: '가', body: '나' }
    const bad: [unknown, unknown][] = [
      [null, [ok]],
      ['', [ok]],
      ['  ', [ok]],
      ['가'.repeat(201), [ok]],
      ['가', null],
      ['가', {}],
      ['가', []],
      ['가', ['글']],
      ['가', [{ title: '가' }]],
      ['가', [{ body: '나' }]],
      ['가', [{ title: 1, body: '나' }]],
      ['가', [ok, { title: ' ', body: '나' }]],
      ['가', [ok, { title: '가'.repeat(121), body: '나' }]],
      ['가', [ok, { title: '가', body: ' \n ' }]],
      ['가', [ok, { title: '가', body: '나'.repeat(1001) }]],
      ['가', Array.from({ length: 1001 }, () => ok)],
    ]
    for (const [name, sections] of bad) expect(await outcome(() => putDoc(name, sections, old)), JSON.stringify([name, sections])?.slice(0, 80)).toBe('error 22023')
    expect((await docsList()).map((d) => [d.id, d.count])).toEqual([[old, 3]])
    expect(await outcome(() => putDoc('나'.repeat(200), [{ title: '가'.repeat(120), body: '나'.repeat(1000) }]))).toBe('ok')
  })

  it('AC-13001.8: 안 빠진 꼭지는 모두 5,000개까지다(바꾸기는 빠지는 것을 빼고 센다)', async () => {
    await become(C)
    const thousand = Array.from({ length: 1000 }, (_, i) => ({ title: `꼭지 ${i}`, body: '글' }))
    const ids: string[] = []
    for (let i = 0; i < 5; i += 1) ids.push(await putDoc(`메뉴얼 ${i}`, thousand))
    expect(await outcome(() => putDoc('하나 더', [{ title: '가', body: '나' }]))).toBe('error 22023')
    expect(await docsList()).toHaveLength(5)
    expect(await outcome(() => putDoc('바꾼 메뉴얼', thousand, ids[0]))).toBe('ok')
  })

  it('AC-13001.8: 빼면 모두에게서 안 보이고 판 번호가 는다. 다시 빼면 그대로, 직접 적은 답 · 없는 것은 22023이다', async () => {
    await become(C)
    const doc = await putDoc('가짜 메뉴얼', BOOK)
    await fn('mediai_drop_doc($1)', [doc])
    expect(await docsList()).toEqual([])
    expect(await fn('mediai_index(0)')).toEqual([])
    expect(await verNow()).toBe(2)
    await become(C)
    expect(await outcome(() => fn('mediai_drop_doc($1)', [doc]))).toBe('ok')
    expect(await verNow()).toBe(2)
    const left = await leftBy(A, '주차권은 어디서 받나요')
    await become(C)
    await fn('mediai_write_answer($1, $2, $3)', [left, '주차권', '접수대에서 받아요.'])
    const note = (await docsList())[0]
    expect(note.kind).toBe('note')
    for (const id of [note.id, '00000000-0000-4000-8000-00000000dead']) expect(await outcome(() => fn('mediai_drop_doc($1)', [id]))).toBe('error 22023')
    expect(await docsList()).toHaveLength(1)
  })

  it("AC-13001.8: 답을 적으면 '직접 적은 답'(하나뿐)에 꼭지가 늘고 그 글이 모두에게 보인다", async () => {
    const one = await leftBy(A, '주차권은 어디서 받나요')
    const two = await leftBy(B, '가짜 질문 둘')
    await become(C)
    await fn('mediai_write_answer($1, $2, $3)', [one, ' 주차권 받는 곳 ', ' 접수대에서 받아요.\n'])
    await become(D)
    await fn('mediai_write_answer($1, $2, $3)', [two, '둘째 제목', '둘째 답'])
    expect(await verNow()).toBe(2)
    await become(C)
    expect(await docsList()).toEqual([{ id: expect.any(String), name: '직접 적은 답', kind: 'note', count: 2, ready: 0, createdAt: expect.any(String) }])
    expect((await notes()).map(({ title, body }) => ({ title, body }))).toEqual([
      { title: '주차권 받는 곳', body: '접수대에서 받아요.' },
      { title: '둘째 제목', body: '둘째 답' },
    ])
    await become(B)
    expect((await rows('select title from public.mediai_sections order by ord')).map((r) => r.title)).toEqual(['주차권 받는 곳', '둘째 제목'])
  })

  it('AC-13001.8: 300자 질문에는 120자 제목으로 적고, 제목 · 답 길이가 틀리면 22023이며 질문이 목록에 남는다', async () => {
    const id = await leftBy(A, '긴'.repeat(300))
    await become(C)
    for (const [title, text] of [['', '답'], [' ', '답'], ['가'.repeat(121), '답'], [null, '답'], ['가', ''], ['가', ' \n'], ['가', '나'.repeat(1001)], ['가', null]]) {
      expect(await outcome(() => fn('mediai_write_answer($1, $2, $3)', [id, title, text])), `${title}`).toBe('error 22023')
    }
    expect(await leftList()).toHaveLength(1)
    await fn('mediai_write_answer($1, $2, $3)', [id, '긴'.repeat(120), '나'.repeat(1000)])
    expect(await leftList()).toEqual([])
    expect((await notes())[0].title).toBe('긴'.repeat(120))
  })

  it('AC-13001.8: 답을 고치면 같은 제목 · 자리로 새 꼭지가 생기고 옛 꼭지는 빠지며, 옛 꼭지에 늦게 온 찾기 값은 붙지 않는다', async () => {
    for (const [n, text] of ['주차권은 어디서 받나요', '가짜 질문 둘'].entries()) {
      const id = await leftBy(A, text)
      await become(C)
      await fn('mediai_write_answer($1, $2, $3)', [id, `제목 ${n}`, `답 ${n}`])
    }
    const [old] = await notes()
    await fn('mediai_note_save($1, $2)', [old.id, ' 고친 답 '])
    const now = await notes()
    expect(now.map(({ title, body }) => [title, body])).toEqual([['제목 0', '고친 답'], ['제목 1', '답 1']])
    expect(now[0].id).not.toBe(old.id)
    expect(await verNow()).toBe(3)
    await become(C)
    await fn('mediai_set_vecs($1)', [JSON.stringify([{ id: old.id, vec: VEC }])])
    expect((await docsList())[0].ready).toBe(0)
    await operator()
    expect((await rows('select body, vec, gone_at from public.mediai_sections where id = $1', [old.id]))[0]).toMatchObject({ body: '답 0', vec: null, gone_at: expect.anything() })
    // 이미 빠진 꼭지를 고치려 하면 거부다
    await become(C)
    expect(await outcome(() => fn('mediai_note_save($1, $2)', [old.id, '또 고침']))).toBe('error 22023')
  })

  it("AC-13001.8: 빈 글로 저장하면 그 답이 빠지고, 모두 빠지면 '직접 적은 답' 줄도 안 보이며, 다시 적으면 또 생긴다", async () => {
    const id = await leftBy(A, '주차권은 어디서 받나요')
    await become(C)
    await fn('mediai_write_answer($1, $2, $3)', [id, '주차권', '접수대에서 받아요.'])
    await fn('mediai_note_save($1, $2)', [(await notes())[0].id, ' \n '])
    expect(await notes()).toEqual([])
    expect(await docsList()).toEqual([])
    const again = await leftBy(A, '주차권은 또 어디서 받나요')
    await become(C)
    await fn('mediai_write_answer($1, $2, $3)', [again, '주차권 둘', '답'])
    expect((await docsList()).map((d) => [d.kind, d.count])).toEqual([['note', 1]])
  })

  it('AC-13001.8: 파일 꼭지는 답 고치기로 바꾸지 못하고, 빈 값 · 1,000자 넘는 글은 22023이다', async () => {
    await become(C)
    await putDoc('가짜 메뉴얼', BOOK)
    const [file] = await fn<{ id: string }[]>('mediai_index(0)')
    expect(await outcome(() => fn('mediai_note_save($1, $2)', [file.id, '바꿈']))).toBe('error 22023')
    const id = await leftBy(A, '주차권은 어디서 받나요')
    await become(C)
    await fn('mediai_write_answer($1, $2, $3)', [id, '주차권', '접수대에서 받아요.'])
    const [note] = await notes()
    for (const text of [null, '나'.repeat(1001)]) expect(await outcome(() => fn('mediai_note_save($1, $2)', [note.id, text]))).toBe('error 22023')
    expect(await notes()).toEqual([note])
  })

  it('AC-13001.8: 찾기 값은 32개까지 · base64 글자 · 2,000자까지만 받고, 안 빠진 꼭지를 id 차례로 200개씩 준다', async () => {
    await become(C)
    await putDoc('가짜 메뉴얼', Array.from({ length: 205 }, (_, i) => ({ title: `꼭지 ${i}`, body: `글 ${i}` })))
    const one = await fn<{ id: string; title: string; body: string; vec: string | null }[]>('mediai_index(0)')
    const two = await fn<{ id: string }[]>('mediai_index(200)')
    expect([one.length, two.length]).toEqual([200, 5])
    const ids = [...one, ...two].map((s) => s.id)
    expect(ids).toEqual([...new Set(ids)].sort())
    expect(one[0]).toEqual({ id: ids[0], title: expect.any(String), body: expect.any(String), vec: null })
    const set = (list: unknown) => outcome(() => fn('mediai_set_vecs($1)', [list === null ? null : JSON.stringify(list)]))
    for (const bad of [null, {}, ids.slice(0, 33).map((id) => ({ id, vec: VEC })), [{ id: 'x', vec: VEC }], [{ id: ids[0] }], [{ id: ids[0], vec: '' }], [{ id: ids[0], vec: '한글' }], [{ id: ids[0], vec: 'A'.repeat(2001) }], ['x']]) {
      expect(await set(bad), JSON.stringify(bad)?.slice(0, 60)).toBe('error 22023')
    }
    expect(await set(ids.slice(0, 32).map((id) => ({ id, vec: VEC })))).toBe('ok')
    expect(await set([])).toBe('ok')
    expect((await docsList())[0].ready).toBe(32)
    expect((await fn<{ vec: string }[]>('mediai_index(0)'))[0].vec).toBe(VEC)
    for (const from of [-1, null]) expect(await outcome(() => fn('mediai_index($1)', [from]))).toBe('error 22023')
  })
})

describe('AC-13001.9 남긴 질문 목록', SLOW, () => {
  it('AC-13001.9: 빈칸 · 문장 부호 · 대소문자만 다른 글은 한 묶음이고 병원 이름들 · 횟수 · 마지막 날 · 마지막 질문을 준다', async () => {
    await operator()
    await db.query(`insert into public.clinic_profiles (hospital_id, display_name, hours) values ($1, '새 이름 의원', '[{}, {}, {}, {}, {}, {}, {}]')`, [HB])
    const a1 = await leftBy(A, 'MRI 예약은 어디서 하나요?')
    const b = await leftBy(B, 'mri예약은 어디서 하나요')
    const a2 = await leftBy(A, 'Mri 예약은, 어디서 하나요!!')
    const d = await leftBy(D, '병원 없는 관리자 질문')
    await answered(A, '남기지 않은 질문', 'none')
    await age(a1, 'created_at', '3 days')
    await age(b, 'created_at', '2 days')
    await age(a2, 'created_at', '1 day')
    await become(C)
    const list = await leftList()
    expect(list).toEqual([
      { id: d, text: '병원 없는 관리자 질문', hospitals: [], times: 1, lastAt: expect.any(String) },
      { id: a2, text: 'Mri 예약은, 어디서 하나요!!', hospitals: ['가나의원', '새 이름 의원'], times: 3, lastAt: expect.any(String) },
    ])
    expect(Date.parse(list[1].lastAt)).toBe(((await questionRow(a2)).created_at as Date).getTime())
  })

  it('AC-13001.9: 답을 적거나 치우면 그 묶음만 목록에서 빠지고 질문 글이 빈 글이 된다(글 말고 줄은 남음)', async () => {
    const a = await leftBy(A, '주차권은 어디서 받나요?')
    const b = await leftBy(B, '주차권은 어디서 받나요')
    const other = await leftBy(A, '다른 질문')
    await become(C)
    // 묶음 안 아무 질문 id로도 묶음 전체가 닫힌다
    await fn('mediai_write_answer($1, $2, $3)', [a, '주차권', '접수대에서 받아요.'])
    expect((await leftList()).map((row) => row.id)).toEqual([other])
    for (const id of [a, b]) expect(await questionRow(id)).toMatchObject({ text: '', answer: '', closed_at: expect.any(Date), left_at: expect.any(Date) })
    expect((await questionRow(other)).text).toBe('다른 질문')
    // 다른 관리자가 먼저 닫은 묶음에는 답을 또 적지 못한다
    await become(D)
    expect(await outcome(() => fn('mediai_write_answer($1, $2, $3)', [b, '주차권', '또 적은 답']))).toBe('error 22023')
    expect(await notes()).toHaveLength(1)
    const ver = await verNow()
    await become(D)
    await fn('mediai_left_close($1)', [other])
    expect(await leftList()).toEqual([])
    expect(await questionRow(other)).toMatchObject({ text: '', closed_at: expect.any(Date) })
    await become(D)
    expect(await notes()).toHaveLength(1)
    expect(await outcome(() => fn('mediai_left_close($1)', [other]))).toBe('ok')
    expect(await verNow()).toBe(ver)
  })

  it('AC-13001.9: 남기지 않은 질문이나 없는 질문에는 답을 적거나 치울 수 없다(22023)', async () => {
    const id = await answered(A, '남기지 않은 질문', 'none')
    await become(C)
    for (const target of [id, '00000000-0000-4000-8000-00000000dead']) {
      expect(await outcome(() => fn('mediai_write_answer($1, $2, $3)', [target, '제목', '답']))).toBe('error 22023')
      expect(await outcome(() => fn('mediai_left_close($1)', [target]))).toBe('error 22023')
    }
    expect(await questionRow(id)).toMatchObject({ text: '', left_at: null })
    expect(await verNow()).toBe(0)
  })

  it('AC-13001.9: 200묶음까지 마지막 날이 늦은 차례로 준다', async () => {
    await operator()
    await db.query(
      `insert into public.mediai_questions (user_id, text, state, kind, done_at, left_at, created_at)
       select $1, '가짜 질문 ' || n, 'done', 'none', now(), now(), now() - n * interval '1 minute' from generate_series(1, 210) n`,
      [A],
    )
    await become(C)
    const list = await leftList()
    expect(list).toHaveLength(200)
    expect([list[0].text, list[199].text]).toEqual(['가짜 질문 1', '가짜 질문 200'])
  })
})

describe('AC-13001.10 자주 묻는 것', SLOW, () => {
  const titles = async () => (await fn<{ id: string; title: string }[]>('mediai_top()')).map((t) => t.title)

  it('AC-13001.10: 90일 안 답에 많이 쓰인 차례로 주고 모자라면 메뉴얼 앞 꼭지로 채운다. 질문 글은 없다', async () => {
    await become(C)
    await putDoc('가짜 메뉴얼', BOOK)
    const index = await fn<{ id: string; title: string }[]>('mediai_index(0)')
    const idOf = (title: string) => index.find((s) => s.title === title)?.id
    const cite = (title: string) => [{ id: idOf(title), quotes: [] }]
    await become(A)
    expect(await titles()).toEqual(['수납 마감 시간', '직원 휴가 신청', '주차 안내'])
    await answered(A, '질문 하나', 'answer', cite('주차 안내'))
    await answered(B, '질문 둘', 'answer', cite('주차 안내'))
    await answered(A, '질문 셋', 'answer', cite('직원 휴가 신청'))
    // 답이 아닌 것(확인 필요)과 90일 넘은 것은 세지 않는다
    for (const text of ['질문 넷', '질문 다섯', '질문 여섯']) await answered(A, text, 'check', cite('수납 마감 시간'))
    for (const text of ['질문 일곱', '질문 여덟', '질문 아홉']) await age(await answered(B, text, 'answer', cite('수납 마감 시간')), 'created_at', '91 days')
    await become(A)
    const top = await fn<{ id: string; title: string }[]>('mediai_top()')
    expect(top).toEqual(['주차 안내', '직원 휴가 신청', '수납 마감 시간'].map((title) => ({ id: idOf(title), title })))
  })

  it('AC-13001.10: 8개까지이고, 길어서 잘린 같은 제목은 하나로, 빠진 꼭지는 나오지 않는다', async () => {
    await become(C)
    const old = await putDoc('옛 메뉴얼', [{ title: '옛 꼭지', body: '글' }])
    await putDoc('가짜 메뉴얼', [{ title: '긴 꼭지', body: '앞' }, { title: '긴 꼭지', body: '뒤' }, ...Array.from({ length: 10 }, (_, i) => ({ title: `꼭지 ${i}`, body: '글' }))])
    await fn('mediai_drop_doc($1)', [old])
    await become(A)
    expect(await titles()).toEqual(['긴 꼭지', ...Array.from({ length: 7 }, (_, i) => `꼭지 ${i}`)])
  })

  it('AC-13001.10: 새 파일로 바꿔도 같은 제목이 쓰인 횟수는 이어진다', async () => {
    await become(C)
    const old = await putDoc('가짜 메뉴얼', BOOK)
    const parking = (await fn<{ id: string; title: string }[]>('mediai_index(0)')).find((s) => s.title === '주차 안내')
    await answered(A, '주차 되나요', 'answer', [{ id: parking?.id, quotes: [] }])
    await become(C)
    await putDoc('가짜 메뉴얼 2판', BOOK, old)
    await become(A)
    expect((await titles())[0]).toBe('주차 안내')
  })

  it('AC-13001.10: 메뉴얼이 없으면 빈 목록이다', async () => {
    await become(A)
    expect(await titles()).toEqual([])
  })
})
