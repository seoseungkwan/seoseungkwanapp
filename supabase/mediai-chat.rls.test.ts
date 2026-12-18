import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// MediAi 대화로 묻기 DB(spec mediai-chat REQ-13904 · REQ-13909, design.md 5-1절, ADR-079): 질문 표의 앞 대화(context) · 알아들은 말(heard) 칸과
// 답 종류 route, 매개변수가 바뀐 mediai_ask · mediai_answer와 바꿔 쓴 다섯 함수(tidy · drop · leave · next · my).
// mediai.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 앞 모든 migration(파일 이름 차례) → 이 파일 → 이 파일 한 번 더 돌린다.
// 실제 Supabase에는 붙지 않는다. Supabase가 미리 갖춘 것(역할 · auth · storage)만 흉내 낸다. 병원 · 사람 · 메일 · 질문은 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261218090000_mediai_chat.sql'
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '칸 · 함수가 없다'로 실패한다
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''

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
// 관리자 여럿 migration은 붙이기 전에 주 관리자 후보(구글로 들어온 관리자) 하나를 본다(시험 데이터에서는 지워진다)
const OP = '00000000-0000-4000-8000-0000000000ff'
const MULTI_ADMIN_SEED = `
  insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}');
  insert into public.admins (user_id) values ('${OP}');
`

const A = '00000000-0000-4000-8000-0000000000a1' // 승인된 병원 HA 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크(병원 줄 없음)
const B = '00000000-0000-4000-8000-0000000000b1' // 승인된 다른 병원 HB 원장
const C = '00000000-0000-4000-8000-0000000000c1' // 관리자(AI 컴퓨터 창), 승인된 병원 HC 원장
const D = '00000000-0000-4000-8000-0000000000d1' // 관리자, 병원 없음
const USERS = [A, K, B, C, D]
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const CLINIC: Record<string, string> = { [A]: '가나의원', [B]: '다라의원', [C]: '자차의원' }
const emailOf = (user: string) => `u-${user.slice(-2)}@fake.test`

type Row = Record<string, unknown>
type Json = Record<string, unknown>
type Shape = Awaited<ReturnType<typeof shapeOf>>
const SLOW = { timeout: 120_000 }

// 매개변수가 바뀌는 둘(옛 판 → 새 판)과 바꿔 쓰는 다섯
const OLD_ASK = 'mediai_ask(text)'
const OLD_ANSWER = 'mediai_answer(uuid,text,text,jsonb)'
const NEW_ASK = 'mediai_ask(text,text)'
const NEW_ANSWER = 'mediai_answer(uuid,text,text,jsonb,text)'
const SAME_ARGS = ['mediai_tidy()', 'mediai_drop(uuid)', 'mediai_leave(uuid,text)', 'mediai_next(boolean)', 'mediai_my(uuid)']
const CHANGED = [NEW_ASK, NEW_ANSWER, ...SAME_ARGS]
// 앞 대화 글(지어낸 메뉴얼 · 가격 질문)
const TALK = '진단서 얼마예요\n주차는 어디에 하나요'
const CITE = { id: '00000000-0000-4000-8000-0000000000aa', quotes: ['진단서는 2만 원이다.'] }

let db: PGlite // 앞 사슬 → 이 파일 → 이 파일
let before: Shape
let first: Shape
let second: Shape
let beforeRows: Row[]
let firstRows: Row[]
let secondRows: Row[]

async function operator() {
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}

/** 그 사용자로 로그인한 것처럼 */
async function become(user: string) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, email: emailOf(user) })])
  await db.exec('set role authenticated')
}

async function becomeAnon() {
  await operator()
  await db.exec('set role anon')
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

/** 새 판 묻기. context를 주지 않으면 옛 사이트처럼 p_text만 보낸다(PostgREST의 이름 붙은 인자) */
const ask = (text: string, context?: string | null) =>
  context === undefined
    ? fn<{ id: string; ahead: number }>('mediai_ask(p_text => $1)', [text])
    : fn<{ id: string; ahead: number }>('mediai_ask(p_text => $1, p_context => $2)', [text, context])
const my = (id: string) => fn<Json | null>('mediai_my($1)', [id])
const next = (take: boolean) => fn<{ question: Json | null; ver: number; todo: number; today: number }>('mediai_next($1)', [take])
/** 새 판 답 적기. heard를 주지 않으면 옛 AI 컴퓨터처럼 넷만 보낸다 */
const answer = (id: string, kind: string, text: string | null, cites: unknown = [], heard?: string | null) =>
  heard === undefined
    ? fn('mediai_answer(p_id => $1, p_kind => $2, p_answer => $3, p_cites => $4)', [id, kind, text, cites === null ? null : JSON.stringify(cites)])
    : fn('mediai_answer(p_id => $1, p_kind => $2, p_answer => $3, p_cites => $4, p_heard => $5)', [id, kind, text, cites === null ? null : JSON.stringify(cites), heard])
const leave = (id: string, text: string) => fn('mediai_leave($1, $2)', [id, text])

/** 운영자 눈으로 본 질문 한 줄 */
async function questionRow(id: string) {
  await operator()
  return (await rows('select * from public.mediai_questions where id = $1', [id]))[0]
}

/** 운영자가 만든 때를 뒤로 돌린다 */
async function age(ids: string[], interval: string) {
  await operator()
  await db.query(`update public.mediai_questions set created_at = now() - $2::interval where id = any ($1)`, [ids, interval])
}

/** user가 앞 대화와 함께 묻고, 관리자 C가 잡아 답한 질문 id */
async function answered(user: string, text: string, kind: string, opts: { context?: string; reply?: string; cites?: unknown[]; heard?: string } = {}) {
  await become(user)
  const { id } = await ask(text, opts.context ?? '')
  await become(C)
  expect((await next(true)).question).toMatchObject({ id })
  await answer(id, kind, opts.reply ?? '', opts.cites ?? [], opts.heard ?? '')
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
const fnOf = (shape: Shape, name: string) => shape.functions.find((r) => bare(r.fn) === name)
const aclOf = (acl: unknown) => (acl as string[] | null) ?? []

async function resetData() {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const user of USERS) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [user, emailOf(user)])
    if (CLINIC[user] === undefined) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, $3, '홍길동', $4, 'approved')`, [
      hospitalOf(user),
      user,
      CLINIC[user],
      emailOf(user),
    ])
  }
  await db.query('insert into public.admins (user_id) values ($1), ($2)', [C, D])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, $2)`, [HA, emailOf(K)])
  await db.exec(`update public.mediai_state set seen_at = null, ver = 0`)
}

/** 질문 줄 모두(운영자 눈). 새 칸이 아직 없으면 그 칸 없이 */
async function dump() {
  await operator()
  return rows('select * from public.mediai_questions order by created_at, id')
}

beforeAll(async () => {
  db = await PGlite.create()
  await db.exec(SUPABASE_MOCK)
  for (const name of CHAIN_NAMES) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(MULTI_ADMIN_SEED)
    await db.exec(read(`./migrations/${name}`))
  }
  // 이 파일 앞의 DB에서 이미 쌓인 질문: 답한 것 하나 · 기다리는 것 하나(옛 판 함수로)
  await resetData()
  await become(A)
  const { id } = await fn<{ id: string }>('mediai_ask($1)', ['수납 마감은 몇 시인가요'])
  await become(C)
  await fn('mediai_next(true)')
  await fn('mediai_answer($1, $2, $3, $4)', [id, 'answer', '저녁 7시예요.', JSON.stringify([CITE])])
  await become(B)
  await fn('mediai_ask($1)', ['주차는 어디에 하나요'])
  before = await shapeOf(db)
  beforeRows = await dump()
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  firstRows = await dump()
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  secondRows = await dump()
}, 300_000)

afterAll(async () => {
  await db.close()
})

beforeEach(async () => {
  await resetData()
}, 60_000)

describe('AC-13909.4 판 하나 · 실행 권한 · 두 번 실행', SLOW, () => {
  it('AC-13909.4: mediai_ask · mediai_answer는 새 판 하나씩만 있다(옛 판이 지워져 이름이 같은 판이 둘 남지 않는다)', async () => {
    expect(MIGRATION).not.toBe('')
    expect(fnOf(before, OLD_ASK)).toBeDefined()
    expect(fnOf(before, OLD_ANSWER)).toBeDefined()
    await operator()
    const found = await rows(
      `select p.oid::regprocedure::text as fn from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.proname in ('mediai_ask', 'mediai_answer') order by 1`,
    )
    expect(found.map((r) => bare(r.fn))).toEqual([NEW_ANSWER, NEW_ASK])
    for (const shape of [first, second]) {
      expect(fnOf(shape, OLD_ASK)).toBeUndefined()
      expect(fnOf(shape, OLD_ANSWER)).toBeUndefined()
    }
  })

  it('AC-13909.4: 새 판 둘은 public · anon이 실행할 수 없고 authenticated만 실행하며, 바꿔 쓴 다섯의 권한은 앞 그대로다', async () => {
    await operator()
    const can = async (role: string, name: string) =>
      (await rows(`select has_function_privilege($1, $2, 'execute') as ok`, [role, `public.${name}`]))[0].ok
    for (const name of CHANGED) {
      expect(await can('public', name), `public ${name}`).toBe(false)
      expect(await can('anon', name), `anon ${name}`).toBe(false)
      expect(await can('authenticated', name), `authenticated ${name}`).toBe(name !== 'mediai_tidy()')
    }
    for (const name of [NEW_ASK, NEW_ANSWER]) {
      const f = fnOf(first, name)
      expect(aclOf(f?.acl).filter((item) => !/^postgres=/.test(item)), name).toEqual([expect.stringMatching(/^authenticated=X\//)])
      expect(f?.definer, name).toBe(true)
      expect(f?.config, name).toEqual(['search_path=""'])
    }
    expect(aclOf(fnOf(first, NEW_ASK)?.acl)).toEqual(aclOf(fnOf(before, OLD_ASK)?.acl))
    expect(aclOf(fnOf(first, NEW_ANSWER)?.acl)).toEqual(aclOf(fnOf(before, OLD_ANSWER)?.acl))
    for (const name of SAME_ARGS) {
      expect(fnOf(first, name)?.acl, name).toEqual(fnOf(before, name)?.acl)
      expect(fnOf(first, name)?.definer, name).toBe(true)
      expect(fnOf(first, name)?.config, name).toEqual(['search_path=""'])
      expect(fnOf(first, name)?.def, name).not.toEqual(fnOf(before, name)?.def)
    }
  })

  it('AC-13909.4: 두 번째 실행 뒤 모양과 줄이 첫 실행 뒤와 같다', () => {
    expect(second).toEqual(first)
    expect(firstRows).toHaveLength(2)
    expect(secondRows).toEqual(firstRows)
  })

  it('AC-13909.4: 이미 있던 질문 줄은 그대로이고 새 두 칸만 빈 글로 붙는다', () => {
    expect(firstRows).toEqual(beforeRows.map((row) => ({ ...row, context: '', heard: '' })))
  })

  it('AC-13909.4: 질문 표 밖의 표 · 정책 · 함수 · 권한과 다른 mediai_ 함수는 바뀌지 않는다', () => {
    const touched = new Set([OLD_ASK, OLD_ANSWER, ...CHANGED])
    const rest = (shape: Shape) => ({
      columns: shape.columns.filter((r) => r.table_name !== 'mediai_questions'),
      constraints: shape.constraints.filter((r) => r.tbl !== 'mediai_questions'),
      access: shape.access,
      indexes: shape.indexes,
      policies: shape.policies,
      triggers: shape.triggers,
      functions: shape.functions.filter((r) => !touched.has(bare(r.fn))),
    })
    expect(rest(first)).toEqual(rest(before))
  })

  it('AC-13909.4: 옛 사이트 · 옛 AI 컴퓨터의 부름(p_text만 · 넷만)이 기본값으로 그대로 맞는다', async () => {
    await become(A)
    const { id } = await ask('수납 마감은 몇 시인가요')
    expect(await questionRow(id)).toMatchObject({ text: '수납 마감은 몇 시인가요', context: '', state: 'wait' })
    await become(C)
    expect((await next(true)).question).toEqual({ id, text: '수납 마감은 몇 시인가요', context: '' })
    await answer(id, 'answer', '저녁 7시예요.', [CITE])
    expect(await questionRow(id)).toMatchObject({ state: 'done', kind: 'answer', answer: '저녁 7시예요.', heard: '', text: '' })
  })
})

describe('AC-13909.2 칸 · 제약', SLOW, () => {
  it('AC-13909.2: context(600자까지) · heard(300자까지)는 빈 글이 기본인 not null 칸이고, 답 종류에 route가 더해진다', () => {
    const column = (name: string) => first.columns.find((r) => r.table_name === 'mediai_questions' && r.column_name === name)
    expect(column('context')).toMatchObject({ data_type: 'text', is_nullable: 'NO', column_default: "''::text" })
    expect(column('heard')).toMatchObject({ data_type: 'text', is_nullable: 'NO', column_default: "''::text" })
    const check = (name: string) => String(first.constraints.find((r) => r.tbl === 'mediai_questions' && r.conname === name)?.def)
    expect(check('mediai_questions_kind_check')).toContain("'route'")
    expect(check('mediai_questions_context_check')).toContain('600')
    expect(check('mediai_questions_heard_check')).toContain('300')
  })

  it('AC-13909.2: 표 제약이 길이 · 답 종류를 막는다(운영자가 넣어도)', async () => {
    await operator()
    const ok = [
      `insert into public.mediai_questions (user_id, text, context) values ('${A}', '가나', repeat('가', 600))`,
      `insert into public.mediai_questions (user_id, text, heard) values ('${A}', '가나', repeat('가', 300))`,
      ...['answer', 'none', 'check', 'ask', 'route'].map((kind) => `insert into public.mediai_questions (user_id, text, state, kind) values ('${A}', '가나', 'done', '${kind}')`),
    ]
    for (const sql of ok) expect(await outcome(() => db.query(sql)), sql).toBe('ok')
    const bad: [string, string][] = [
      [`insert into public.mediai_questions (user_id, text, context) values ('${A}', '가나', repeat('가', 601))`, '23514'],
      [`insert into public.mediai_questions (user_id, text, heard) values ('${A}', '가나', repeat('가', 301))`, '23514'],
      [`insert into public.mediai_questions (user_id, text, state, kind) values ('${A}', '가나', 'done', 'etc')`, '23514'],
      [`insert into public.mediai_questions (user_id, text, context) values ('${A}', '가나', null)`, '23502'],
      [`insert into public.mediai_questions (user_id, text, heard) values ('${A}', '가나', null)`, '23502'],
    ]
    for (const [sql, code] of bad) expect(await outcome(() => db.query(sql)), sql).toBe(`error ${code}`)
  })

  it('AC-13909.2: 답 적기는 종류 다섯만 받고 heard는 300자까지다. route는 바꾼 질문(1~300자)이고 근거가 없다. 틀리면 22023이고 바뀌지 않는다', async () => {
    await become(A)
    const { id } = await ask('그럼 지난달은?', '')
    await become(C)
    await next(true)
    const bad: [string | null, string | null, unknown, string | null][] = [
      ['etc', '답', [], ''],
      ['answer', '답', [], null],
      ['answer', '답', [], '가'.repeat(301)],
      ['route', '가'.repeat(301), [], ''],
      ['route', '', [], ''],
      ['route', '  ', [], ''],
      ['route', '지난달 신환 몇명', [CITE], ''],
    ]
    for (const [kind, text, cites, heard] of bad) {
      expect(await outcome(() => answer(id, kind as string, text, cites, heard)), JSON.stringify([kind, text?.length, heard?.length])).toBe('error 22023')
    }
    expect(await questionRow(id)).toMatchObject({ state: 'work', kind: null, heard: '' })
    await become(C)
    await answer(id, 'route', '가'.repeat(300), [], '가'.repeat(300))
    expect(await questionRow(id)).toMatchObject({ state: 'done', kind: 'route', answer: '가'.repeat(300), cites: [], heard: '가'.repeat(300) })
  })

  it('AC-13909.2: route 답은 질문한 사람이 종류 · 바꾼 질문 · 알아들은 말로 받는다', async () => {
    const id = await answered(A, '그럼 지난달은?', 'route', { reply: '지난달 신환 몇명', heard: '지난달 신환 몇명' })
    await become(A)
    expect(await my(id)).toEqual({ state: 'done', kind: 'route', answer: '지난달 신환 몇명', cites: [], heard: '지난달 신환 몇명', ahead: 0, on: true })
  })
})

describe('AC-13909.2 누가 읽고 쓰나', SLOW, () => {
  it('AC-13909.2: 원장은 mediai_next · mediai_answer를 부르지 못하고 context · heard를 표에서 읽지 못한다', async () => {
    await become(A)
    const { id } = await ask('소견서는?', TALK)
    for (const user of [A, B, K]) {
      await become(user)
      expect(await outcome(() => next(true)), user).toBe('error 42501')
      expect(await outcome(() => answer(id, 'answer', '네', [], '소견서 얼마')), user).toBe('error 42501')
      expect(await outcome(() => answer(id, 'answer', '네', [])), user).toBe('error 42501')
      for (const sql of ['select context from public.mediai_questions', 'select heard from public.mediai_questions', `update public.mediai_questions set heard = '가'`]) {
        expect(await outcome(() => db.query(sql)), `${user} ${sql}`).toBe('error 42501')
      }
    }
    await become(C)
    for (const sql of ['select context from public.mediai_questions', 'select heard from public.mediai_questions']) expect(await outcome(() => db.query(sql)), sql).toBe('error 42501')
    await becomeAnon()
    expect(await outcome(() => ask('소견서는?', TALK))).toBe('error 42501')
    expect(await outcome(() => answer(id, 'answer', '네', [], ''))).toBe('error 42501')
    expect(await questionRow(id)).toMatchObject({ state: 'wait', context: TALK, heard: '' })
  })

  it('AC-13909.2: 질문한 사람이 받는 내 질문에는 heard가 있고 context는 없다. 남(다른 원장 · 관리자)의 질문은 null이다', async () => {
    const id = await answered(A, '소견서는?', 'answer', { context: TALK, reply: '소견서는 1만 원이에요.', cites: [CITE], heard: '소견서 얼마' })
    await become(A)
    const mine = await my(id)
    expect(mine).toEqual({ state: 'done', kind: 'answer', answer: '소견서는 1만 원이에요.', cites: [CITE], heard: '소견서 얼마', ahead: 0, on: true })
    expect(Object.keys(mine ?? {})).not.toContain('context')
    for (const user of [B, C, D]) {
      await become(user)
      expect(await my(id), user).toBeNull()
    }
    await become(A)
    const { id: waiting } = await ask('주사 얼마예요', TALK)
    expect(await my(waiting)).toEqual({ state: 'wait', kind: null, answer: '', cites: [], heard: '', ahead: 0, on: true })
  })

  it('AC-13904.1: AI 컴퓨터(관리자)만 mediai_next로 질문과 함께 앞 대화를 받는다', async () => {
    await become(A)
    const { id } = await ask('소견서는?', TALK)
    await become(C)
    expect(await next(true)).toEqual({ question: { id, text: '소견서는?', context: TALK }, ver: 0, todo: 0, today: 0 })
    await become(D)
    const { id: own } = await ask('주차권은요?')
    await become(C)
    expect((await next(true)).question).toEqual({ id: own, text: '주차권은요?', context: '' })
  })
})

describe('AC-13904.1 앞 대화 받기', SLOW, () => {
  it('AC-13904.1: 줄마다 앞뒤 빈칸을 빼고 빈 줄은 버린 뒤 줄바꿈으로 이어 그 질문 줄에 둔다', async () => {
    await become(A)
    const { id } = await ask('소견서는?', '  진단서 얼마예요 \n\n \n 주차는 어디에 하나요\r\n')
    expect(await questionRow(id)).toMatchObject({ text: '소견서는?', context: TALK, state: 'wait' })
    await become(A)
    const { id: blank } = await ask('소견서는?', ' \n ')
    expect((await questionRow(blank)).context).toBe('')
  })

  it('AC-13904.1: 이은 글이 600자까지만 받고, 줄마다 질문 글처럼 2~300자 · 글자나 숫자가 있어야 하며, 없는 값(null)은 22023이다', async () => {
    await become(A)
    const longest = ['가'.repeat(300), '나'.repeat(299)].join('\n')
    expect(await outcome(() => ask('소견서는?', longest))).toBe('ok')
    const bad = [['가'.repeat(300), '나'.repeat(300)].join('\n'), ['가'.repeat(200), '나'.repeat(200), '다'.repeat(200)].join('\n'), '가'.repeat(301), '진단서 얼마예요\n가', '진단서 얼마예요\n?!', null]
    for (const context of bad) expect(await outcome(() => ask('소견서는?', context)), String(context).slice(0, 30)).toBe('error 22023')
    await operator()
    expect((await rows('select context from public.mediai_questions')).map((r) => r.context)).toEqual([longest])
  })

  it('AC-13904.1: 앞 대화의 어느 줄이든 주민번호 모양이면 저장하지 않고 22023이다(붙임표 · 빈칸 · 붙여 쓴 것 · 전각), 다른 숫자는 받는다', async () => {
    await become(A)
    const bad = ['900101-1234567 환자 진단서', '김 900101 - 1234567', '9001011234567', '900101 1234567', '９００１０１－１２３４５６７', '900101—1234567']
    for (const line of bad) {
      expect(await outcome(() => ask('소견서는?', `진단서 얼마예요\n${line}`)), line).toBe('error 22023')
      expect(await outcome(() => ask('소견서는?', line)), line).toBe('error 22023')
    }
    await operator()
    expect(await rows('select id from public.mediai_questions')).toEqual([])
    await become(A)
    for (const line of ['2026-12-13 휴진인가요', '도수 1회 80,000원 맞나요', '코드 12345678901234 뭐예요']) expect(await outcome(() => ask('소견서는?', line)), line).toBe('ok')
  })
})

describe('AC-13909.2 context를 비우는 네 때', SLOW, () => {
  it('AC-13909.2: 답할 때(mediai_answer) 질문 글과 함께 context가 비워진다', async () => {
    await become(A)
    const { id } = await ask('소견서는?', TALK)
    expect(await questionRow(id)).toMatchObject({ context: TALK })
    await become(C)
    await next(true)
    await answer(id, 'answer', '소견서는 1만 원이에요.', [CITE], '소견서 얼마')
    expect(await questionRow(id)).toMatchObject({ state: 'done', text: '', context: '', heard: '소견서 얼마' })
  })

  it('AC-13909.2: 거둘 때(mediai_drop) 질문 글과 함께 context가 비워진다. 남의 질문은 그대로다', async () => {
    await become(A)
    const { id } = await ask('소견서는?', TALK)
    await become(B)
    await fn('mediai_drop($1)', [id])
    expect(await questionRow(id)).toMatchObject({ state: 'wait', context: TALK })
    await become(A)
    await fn('mediai_drop($1)', [id])
    expect(await questionRow(id)).toMatchObject({ state: 'gone', text: '', context: '' })
  })

  it('AC-13909.2: 새로 물어 앞 질문(잡힌 것도)이 거둬질 때 context가 비워지고 새 질문은 제 context를 갖는다. 남의 것은 그대로다', async () => {
    await become(B)
    const other = await ask('다른 원장 질문', TALK)
    await become(A)
    const one = await ask('소견서는?', TALK)
    await become(C)
    await next(true) // B의 것
    await next(true) // A의 것
    await become(A)
    const two = await ask('그럼 진단서는?', '소견서 얼마')
    expect(await questionRow(one.id)).toMatchObject({ state: 'gone', text: '', context: '' })
    expect(await questionRow(two.id)).toMatchObject({ state: 'wait', text: '그럼 진단서는?', context: '소견서 얼마' })
    expect(await questionRow(other.id)).toMatchObject({ state: 'work', text: '다른 원장 질문', context: TALK })
  })

  it.each(['AI 컴퓨터가 부를 때', '누가 물을 때'])('AC-13909.2: 5분이 지난 줄은 %s(mediai_tidy) 상태와 상관없이 context가 비워진다', async (who) => {
    await become(D)
    const work = await ask('잡힌 채 남은 질문', TALK)
    await become(C)
    await next(true) // D의 것
    await become(A)
    const wait = await ask('못 받은 질문', TALK)
    await become(B)
    const fresh = await ask('방금 질문', TALK)
    await age([wait.id, work.id], '6 minutes')
    if (who === '누가 물을 때') {
      await become(C)
      await ask('새 질문', '')
    } else {
      await become(C)
      await next(false)
    }
    expect(await questionRow(wait.id)).toMatchObject({ state: 'wait', text: '', context: '' })
    expect(await questionRow(work.id)).toMatchObject({ state: 'work', text: '', context: '' })
    expect(await questionRow(fresh.id)).toMatchObject({ state: 'wait', text: '방금 질문', context: TALK })
  })
})

describe('AC-13909.2 heard를 비우는 두 때', SLOW, () => {
  it('AC-13909.2: 5분이 지난 남기지 않은 줄은 답 글과 함께 heard가 비워진다. 남긴 줄 · 새 줄은 그대로다', async () => {
    const old = await answered(A, '소견서는?', 'answer', { context: TALK, reply: '소견서는 1만 원이에요.', cites: [CITE], heard: '소견서 얼마' })
    const left = await answered(A, '그럼 독감 주사는?', 'none', { heard: '독감 주사 얼마' })
    await become(A)
    await leave(left, '독감 주사 얼마')
    const fresh = await answered(B, '그럼 지난달은?', 'route', { reply: '지난달 신환 몇명', heard: '지난달 신환 몇명' })
    await age([old, left], '6 minutes')
    await become(C)
    await next(false)
    expect(await questionRow(old)).toMatchObject({ text: '', answer: '', context: '', heard: '', cites: [{ id: CITE.id, quotes: [] }] })
    expect(await questionRow(left)).toMatchObject({ text: '독감 주사 얼마', heard: '' })
    expect(await questionRow(fresh)).toMatchObject({ kind: 'route', answer: '지난달 신환 몇명', heard: '지난달 신환 몇명' })
  })

  it('AC-13909.2: 담당자에게 남길 때(mediai_leave) 답 글과 함께 heard가 비워지고, 남기는 것은 화면이 보낸 질문 글뿐이다', async () => {
    const id = await answered(A, 'MRI는?', 'none', { context: TALK, reply: '현재 매뉴얼에서 확인하지 못했습니다.', heard: 'MRI 얼마' })
    expect(await questionRow(id)).toMatchObject({ heard: 'MRI 얼마', context: '' })
    await become(A)
    await leave(id, 'MRI 얼마')
    expect(await questionRow(id)).toMatchObject({ text: 'MRI 얼마', answer: '', heard: '', context: '' })
    expect((await questionRow(id)).left_at).not.toBeNull()
    await become(A)
    expect(await my(id)).toMatchObject({ heard: '', answer: '' })
  })
})
