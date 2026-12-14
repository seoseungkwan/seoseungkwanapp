import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CASH_AMOUNT_MAX, CASH_GOAL_DEFAULT, CASH_MEMO_MAX, CASH_NAME_MAX, CASH_STEPS_MAX, CASH_USES_MAX } from '@/types/cashbook'

// 수입지출 DB: 표 다섯 cashbook_lines · cashbook_fixed · cashbook_skips · cashbook_recipes · cashbook_settings (specs/cashbook REQ-13502, design.md §3).
// erpSettings.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite)에서 지금 모든 migration(파일 이름 차례) → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않는다.
// Supabase가 미리 갖춘 것(역할 · auth · storage)만 흉내 낸다. 병원 · 사람 · 금액은 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const FILE_NAME = '20261214100000_cashbook.sql'
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '표가 없다'로 실패한다
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
const CHAIN = readdirSync(fileOf('./migrations/')).filter((name) => name.endsWith('.sql') && name < FILE_NAME).sort()
// 주석을 뺀 SQL 글자
const SQL = MIGRATION.split('\n')
  .map((line) => line.replace(/--.*$/, ''))
  .join('\n')

const MOCK = `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  -- Supabase는 public에 새로 만든 것에 anon·authenticated 모든 권한을 준다(migration이 거둬야 한다)
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key, email text, last_sign_in_at timestamptz, raw_app_meta_data jsonb not null default '{}', email_confirmed_at timestamptz);
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  create schema storage;
  grant usage on schema storage to anon, authenticated;
  create table storage.buckets (id text primary key, name text not null, owner uuid, created_at timestamptz default now(), updated_at timestamptz default now(), public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text not null, owner uuid default auth.uid(), created_at timestamptz default now(), updated_at timestamptz default now(), metadata jsonb, unique (bucket_id, name));
  alter table storage.buckets enable row level security;
  alter table storage.objects enable row level security;
  grant select, insert, update, delete on table storage.buckets, storage.objects to anon, authenticated;
  create function storage.foldername(name text) returns text[] language sql as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
`
const uid = (n: string) => `00000000-0000-4000-8000-0000000000${n}`
const OP = uid('ff') // 관리자 여럿 migration이 보는 주 관리자 후보
// owner = 관리자이자 승인된 의원 원장, other = 승인된 다른 의원 원장(owner가 보는 의원), desk = owner 의원의 데스크, nobody = 병원 없음
const USERS = { owner: uid('a1'), other: uid('b1'), waiting: uid('c1'), rejected: uid('c2'), desk: uid('d1'), nobody: uid('e1') } as const
type Who = keyof typeof USERS
const STATUS: Partial<Record<Who, string>> = { owner: 'approved', other: 'approved', waiting: 'pending', rejected: 'rejected' }
const hospital = (who: Who) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const VIEW = '30000000-0000-4000-8000-000000000001' // owner(관리자)가 other 의원을 보는 중
const GROUP = '40000000-0000-4000-8000-000000000001' // 통계 치료 묶음 id(FK 없음)
const GROUP2 = '40000000-0000-4000-8000-000000000002'
const ITEM = '50000000-0000-4000-8000-000000000001'
const OLD = '2026-01-02T03:04:05.000Z'

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }
const TABLES = ['cashbook_lines', 'cashbook_fixed', 'cashbook_skips', 'cashbook_recipes', 'cashbook_settings'] as const
type Table = (typeof TABLES)[number]
const isOurs = (name: unknown) => (TABLES as readonly string[]).includes(String(name).replace(/^public\./, ''))

// 화면(lib/storage/cashbook.ts)이 보내는 몸통 모양. 이 칸들에만 권한이 있다
const LINE = { day: '2026-11-05', kind: 'out', item: '월세', memo: '11월분', amount: 3_000_000 }
const FIXED = { name: '월세', pay_day: 31, memo: '', until_month: null, steps: [{ from: '2026-01', amount: 3_000_000 }] }
const SKIP = { month: '2026-11', key: `inv:${ITEM}:office` }
const RECIPE = {
  group_id: GROUP,
  uses: [
    { src: 'inv', itemId: ITEM, qty: 0.5 },
    { src: 'own', name: '가짜 바늘', price: 100, qty: 2 },
  ],
}
const SETTING = { goal: 25 }
const BODY: Record<Table, Row> = { cashbook_lines: LINE, cashbook_fixed: FIXED, cashbook_skips: SKIP, cashbook_recipes: RECIPE, cashbook_settings: SETTING }
const CONFLICT: Partial<Record<Table, string>> = { cashbook_skips: 'hospital_id, month, key', cashbook_recipes: 'hospital_id, group_id', cashbook_settings: 'hospital_id' }
/** 고쳐 볼 칸 하나(뺀 줄은 고치기가 없다) */
const EDIT: Partial<Record<Table, string>> = { cashbook_lines: 'amount = 1', cashbook_fixed: 'pay_day = 5', cashbook_recipes: `uses = '[]'`, cashbook_settings: 'goal = 40' }

// design.md §3 표: [칸, 타입, 비울 수 있음]
const COLUMNS: Record<Table, [string, string, string][]> = {
  cashbook_lines: [
    ['id', 'uuid', 'NO'],
    ['hospital_id', 'uuid', 'NO'],
    ['day', 'date', 'NO'],
    ['kind', 'text', 'NO'],
    ['item', 'text', 'NO'],
    ['memo', 'text', 'NO'],
    ['amount', 'int8', 'NO'],
    ['created_at', 'timestamptz', 'NO'],
    ['updated_at', 'timestamptz', 'NO'],
  ],
  cashbook_fixed: [
    ['id', 'uuid', 'NO'],
    ['hospital_id', 'uuid', 'NO'],
    ['name', 'text', 'NO'],
    ['pay_day', 'int2', 'NO'],
    ['memo', 'text', 'NO'],
    ['until_month', 'text', 'YES'],
    ['steps', 'jsonb', 'NO'],
    ['created_at', 'timestamptz', 'NO'],
    ['updated_at', 'timestamptz', 'NO'],
  ],
  cashbook_skips: [
    ['hospital_id', 'uuid', 'NO'],
    ['month', 'text', 'NO'],
    ['key', 'text', 'NO'],
    ['created_at', 'timestamptz', 'NO'],
  ],
  cashbook_recipes: [
    ['hospital_id', 'uuid', 'NO'],
    ['group_id', 'uuid', 'NO'],
    ['uses', 'jsonb', 'NO'],
    ['updated_at', 'timestamptz', 'NO'],
  ],
  cashbook_settings: [
    ['hospital_id', 'uuid', 'NO'],
    ['goal', 'int2', 'NO'],
    ['updated_at', 'timestamptz', 'NO'],
  ],
}
// 넣기 칸 = 보내는 몸통 칸. 고치기 칸도 같다(뺀 줄만 고치기 없음). upsert는 보낸 칸을 모두 SET에 두므로 recipes는 group_id도 고치기 칸이다
const insertable = (table: Table) => Object.keys(BODY[table])
const updatable = (table: Table) => (table === 'cashbook_skips' ? [] : Object.keys(BODY[table]))
const DELETABLE: readonly Table[] = ['cashbook_lines', 'cashbook_fixed', 'cashbook_skips']
const GUARD = '보는 중에는 그 의원만 · 쓰기 없음'
const MINE_QUAL = /^\(hospital_id = \( SELECT (public\.)?my_hospital_id\(\) AS my_hospital_id\)\)$/
const GUARD_QUAL =
  /^\(\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\) OR \(hospital_id = \( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\)\)\)$/
const GUARD_CHECK = /^\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\)$/

let db: PGlite
const rows = async (sql: string, params: unknown[] = []) => (await db.query<Row>(sql, params)).rows
const operator = () => db.exec('reset role; reset request.jwt.claims; reset request.headers')

/** 그 사람으로 로그인한 것처럼. viewing = 관리자가 다른 의원을 보는 중(요청 머리 x-ssk-view) */
async function become(who: Who | 'anon', viewing = false) {
  await operator()
  if (who === 'anon') return db.exec('set role anon')
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: USERS[who], email: `${who}@fake.test` })])
  if (viewing) await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-ssk-view': VIEW })])
  await db.exec('set role authenticated')
}

/** 문장 하나의 결과: 'ok <바뀐 줄 수>' 또는 'error <오류 번호>' */
async function run(sql: string, params: unknown[] = []) {
  try {
    return `ok ${(await db.query(sql, params)).affectedRows ?? 0}`
  } catch (error) {
    return `error ${(error as { code?: string }).code ?? '?'}`
  }
}

/** PostgREST 모양으로 넣기: 보낸 칸만. tail = on conflict 글 */
function send(table: Table, body: Row, tail = '') {
  const columns = Object.keys(body).join(', ')
  return run(`insert into public.${table} (${columns}) select ${columns} from json_populate_record(null::public.${table}, $1::json) ${tail}`, [JSON.stringify(body)])
}
/** supabase-js upsert(body, { onConflict }).select(): 보낸 칸을 모두 SET에 둔다(열쇠 칸도) */
const upsert = (table: Table, body: Row) =>
  send(
    table,
    body,
    `on conflict (${CONFLICT[table]}) do update set ${Object.keys(body)
      .map((c) => `${c} = excluded.${c}`)
      .join(', ')} returning *`,
  )
/** supabase-js upsert(body, { onConflict, ignoreDuplicates: true }) */
const keepFirst = (table: Table, body: Row) => send(table, body, `on conflict (${CONFLICT[table]}) do nothing`)
/** 앱이 그 표에 쓰는 덮어쓰기(뺀 줄은 있으면 건너뜀) */
const over = (table: Table) => (table === 'cashbook_skips' ? keepFirst(table, BODY[table]) : upsert(table, BODY[table]))
/** 지금 사람에게 보이는 줄의 병원들 */
const seen = async (table: Table) => (await rows(`select hospital_id from public.${table}`)).map((row) => row.hospital_id)
/** 운영자가 그 의원 줄 하나 */
async function put(table: Table, who: Who) {
  await operator()
  expect(await send(table, { hospital_id: hospital(who), ...BODY[table] })).toBe('ok 1')
}
/** 운영자 눈으로 본 그 표 줄 전부 */
async function dump(table: Table): Promise<Row[]> {
  await operator()
  return (await rows(`select to_jsonb(t) as row from public.${table} t order by hospital_id, to_jsonb(t)::text`)).map((r) => r.row as Row)
}

// 이 파일이 손댈 수 있는 것 전부: public의 칸 · 제약 · 권한 · 색인 · 정책 · 트리거 · 함수
async function shapeOf() {
  await operator()
  return {
    columns: await rows(
      `select table_name as tbl, column_name, udt_name, is_nullable, column_default from information_schema.columns where table_schema = 'public' order by 1, ordinal_position`,
    ),
    constraints: await rows(
      `select conrelid::regclass::text as tbl, conname, pg_get_constraintdef(oid) as def from pg_constraint where connamespace = 'public'::regnamespace order by 1, 2`,
    ),
    access: await rows(
      `select c.relname as tbl, c.relrowsecurity, c.relacl::text as acl,
              (select string_agg(a.attname || ':' || coalesce(a.attacl::text, ''), ',' order by a.attnum) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0) as cells
       from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'S') order by 1`,
    ),
    indexes: await rows(`select tablename as tbl, indexname, indexdef from pg_indexes where schemaname = 'public' order by 1, 2`),
    policies: await rows(
      `select schemaname || '.' || tablename as tbl, policyname, cmd, permissive, roles::text[] as roles, qual, with_check from pg_policies order by 1, 2`,
    ),
    triggers: await rows(`select tgrelid::regclass::text as tbl, tgname, pg_get_triggerdef(oid) as def from pg_trigger where not tgisinternal order by 1, 2`),
    functions: await rows(
      `select oid::regprocedure::text as tbl, pg_get_functiondef(oid) as def, proacl::text as acl from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f' order by 1`,
    ),
  }
}
type Shape = Awaited<ReturnType<typeof shapeOf>>
const others = (shape: Shape) => Object.fromEntries(Object.entries(shape).map(([kind, list]) => [kind, list.filter((row) => !isOurs(row.tbl))]))
/** 이 파일 전에도 있던 줄 */
async function oldRows() {
  await operator()
  return [
    await rows('select id from auth.users order by 1'),
    await rows('select to_jsonb(h) as row from public.hospitals h order by id'),
    await rows('select user_id from public.admins order by 1'),
    await rows('select id, hospital_id from public.admin_views order by 1'),
  ]
}

/** 사람 · 병원 · 관리자 · 데스크 · 보기 줄(운영자). 병원 줄을 따라 이 파일의 표도 함께 비워진다 */
async function resetData() {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const who of Object.keys(USERS) as Who[]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [USERS[who], `${who}@fake.test`])
    if (STATUS[who] === undefined) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, $4)`, [
      hospital(who),
      USERS[who],
      `${who}@fake.test`,
      STATUS[who],
    ])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [USERS.owner])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk@fake.test')`, [hospital('owner')])
  await db.query('insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)', [VIEW, USERS.owner, hospital('other')])
}

let before: Shape
let first: Shape
let second: Shape
const old: Row[][][] = []
const own: Row[][][] = []
/** 표마다 저장된 줄(파일이 아직 없으면 빈 목록 — 그 시험만 실패하게) */
async function ownRows() {
  const all: Row[][] = []
  for (const table of TABLES) all.push(await dump(table).catch(() => []))
  return all
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(MOCK)
  for (const name of CHAIN) {
    if (name === '20261122000000_multi_admin.sql') {
      await db.exec(
        `insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}'); insert into public.admins (user_id) values ('${OP}');`,
      )
    }
    await db.exec(readFileSync(fileOf(`./migrations/${name}`), 'utf-8'))
  }
  await resetData()
  before = await shapeOf()
  old.push(await oldRows())
  await db.exec(MIGRATION)
  first = await shapeOf()
  old.push(await oldRows())
  for (const table of TABLES) await send(table, { hospital_id: hospital('owner'), ...BODY[table] })
  own.push(await ownRows())
  await db.exec(MIGRATION)
  second = await shapeOf()
  old.push(await oldRows())
  own.push(await ownRows())
}, 300_000)
afterAll(() => db?.close())
beforeEach(resetData, 60_000)

describe('AC-13502.1 표 다섯: 파일 · 두 번 실행 · 모양', SLOW, () => {
  it('AC-13502.1: 파일이 있고 줄 끝이 LF이며 머리 주석에 무엇 · 먼저 · 두 번 · 관문 · 명세 번호가 있다', () => {
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      ...TABLES,
      'REQ-13502',
      'ADR-084',
      '20261028000000_auth.sql',
      '20261030000000_precheck_settings.sql',
      '20261124000000_admin_view.sql',
      '두 번 실행해도 그대로다',
      '이 파일을 먼저 넣고 그다음 사이트에 올린다',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-13502.1: 보통 문장만 쓴다(덩어리 코드 · 함수 만들기 · 자료 문장 · 표 지우기 없음). 제약 · 정책 · 트리거는 만들기 전에 늘 같은 이름을 지운다', () => {
    expect(SQL).not.toMatch(/\bdo\s+\$|\bexecute\s+(?!function\b)|create\s+(or\s+replace\s+)?function|^\s*(insert|update|delete|truncate|begin|commit)\b/im)
    expect(SQL).not.toMatch(/create\s+(table|(unique\s+)?index)\s+(?!if\s+not\s+exists)/i)
    expect(SQL).not.toMatch(/^\s*drop\s+(?!policy\s+if\s+exists|trigger\s+if\s+exists)/im)
    const constraints = [...SQL.matchAll(/alter\s+table\s+(\S+)\s+add\s+constraint\s+(\S+)/gi)]
    const policies = [...SQL.matchAll(/create\s+policy\s+("[^"]+")\s+on\s+(\S+)/gi)]
    const triggers = [...SQL.matchAll(/create\s+trigger\s+(\S+)\s+[\s\S]*?\s+on\s+(\S+)/gi)]
    expect([constraints.length, policies.length, triggers.length]).toEqual([5, 22, 4]) // 정책 = 4+4+3+3+3 + 보는 중 다섯
    for (const [, table, name] of constraints) expect(SQL).toContain(`alter table ${table} drop constraint if exists ${name};`)
    for (const [, name, table] of policies) expect(SQL).toContain(`drop policy if exists ${name} on ${table};`)
    for (const [, name, table] of triggers) expect(SQL).toContain(`drop trigger if exists ${name} on ${table};`)
  })

  it('AC-13502.1: 두 번째 실행 뒤 모양과 저장된 줄이 첫 실행 뒤와 같다', () => {
    expect(second).toEqual(first)
    expect(own[0].map((list) => list.length)).toEqual([1, 1, 1, 1, 1])
    expect(own[1]).toEqual(own[0])
  })

  it('AC-13502.1: 이미 있던 표 · 칸 · 제약 · 색인 · 정책 · 권한 · 트리거 · 함수와 줄은 하나도 바뀌지 않는다(더하기만)', () => {
    expect(others(first)).toEqual(others(before))
    expect(first.access.filter((row) => isOurs(row.tbl))).toHaveLength(5)
    expect(before.access.filter((row) => isOurs(row.tbl))).toHaveLength(0)
    expect(old[1]).toEqual(old[0])
    expect(old[2]).toEqual(old[0])
  })

  it.each(TABLES)('AC-13502.1: %s 칸 · 열쇠 · 병원 바깥 키(병원을 지우면 같이 지워짐)가 design.md §3 그대로다', async (table) => {
    expect(first.columns.filter((c) => c.tbl === table).map((c) => [c.column_name, c.udt_name, c.is_nullable])).toEqual(COLUMNS[table])
    expect(first.columns.find((c) => c.tbl === table && c.column_name === 'hospital_id')?.column_default).toMatch(/^(public\.)?my_hospital_id\(\)$/)
    const defs = first.constraints.filter((c) => c.tbl === table).map((c) => String(c.def))
    expect(defs).toContain(`PRIMARY KEY (${CONFLICT[table] ?? 'id'})`)
    expect(defs.filter((def) => def.startsWith('FOREIGN KEY'))).toEqual([
      expect.stringMatching(/^FOREIGN KEY \(hospital_id\) REFERENCES (public\.)?hospitals\(id\) ON DELETE CASCADE$/),
    ])
    await put(table, 'owner')
    await put(table, 'other')
    await db.query('delete from public.hospitals where id = $1', [hospital('other')])
    expect(await seen(table)).toEqual([hospital('owner')])
  })

  it('AC-13502.1: 색인은 직접 적은 줄 (hospital_id, day) · 달마다 나가는 돈 (hospital_id)이다', () => {
    const defs = first.indexes.filter((i) => isOurs(i.tbl) && !/_pkey$/.test(String(i.indexname))).map((i) => String(i.indexdef).replace(/^.* ON /, ''))
    expect(defs.sort()).toEqual(['public.cashbook_fixed USING btree (hospital_id)', 'public.cashbook_lines USING btree (hospital_id, day)'])
  })
})

describe('AC-13502.2 · AC-13502.3 · AC-13502.4 권한과 정책 글자', SLOW, () => {
  it.each(TABLES)('AC-13502.2 · AC-13502.3: %s — RLS 켜짐, anon · PUBLIC 권한 없음, authenticated는 읽기와 정해 둔 칸만', async (table) => {
    const access = first.access.find((row) => row.tbl === table)
    expect(access?.relrowsecurity).toBe(true)
    expect(String(access?.acl)).not.toMatch(/anon=|[{,]"?=/)
    await operator()
    for (const [column] of COLUMNS[table]) {
      const [can] = await rows(
        `select has_column_privilege('anon', $1, $2, 'SELECT, INSERT, UPDATE') as anon, has_column_privilege('authenticated', $1, $2, 'SELECT') as read,
                has_column_privilege('authenticated', $1, $2, 'INSERT') as add, has_column_privilege('authenticated', $1, $2, 'UPDATE') as edit`,
        [`public.${table}`, column],
      )
      expect(can, column).toEqual({ anon: false, read: true, add: insertable(table).includes(column), edit: updatable(table).includes(column) })
    }
    const [whole] = await rows(
      `select has_table_privilege('authenticated', $1, 'DELETE') as remove, has_table_privilege('authenticated', $1, 'TRUNCATE') as empty,
              has_table_privilege('anon', $1, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') as anon`,
      [`public.${table}`],
    )
    expect(whole).toEqual({ remove: DELETABLE.includes(table), empty: false, anon: false })
  })

  it.each(TABLES)('AC-13502.2 · AC-13502.4: %s — 정책은 내 병원 것과 restrictive 보는 중 정책 하나뿐이다', (table) => {
    const mine = first.policies.filter((p) => p.tbl === `public.${table}`)
    const squash = (value: unknown) => String(value).replace(/\s+/g, ' ')
    const guard = mine.filter((p) => p.policyname === GUARD)
    expect(guard).toEqual([expect.objectContaining({ cmd: 'ALL', permissive: 'RESTRICTIVE', roles: ['authenticated'] })])
    expect(squash(guard[0].qual)).toMatch(GUARD_QUAL)
    expect(squash(guard[0].with_check)).toMatch(GUARD_CHECK)
    const ours = mine.filter((p) => p.policyname !== GUARD)
    const commands = ['SELECT', 'INSERT', ...(updatable(table).length > 0 ? ['UPDATE'] : []), ...(DELETABLE.includes(table) ? ['DELETE'] : [])]
    expect(ours.map((p) => p.cmd).sort()).toEqual(commands.sort())
    for (const policy of ours) {
      expect(policy).toMatchObject({ permissive: 'PERMISSIVE', roles: ['authenticated'] })
      if (policy.cmd !== 'INSERT') expect(squash(policy.qual)).toMatch(MINE_QUAL)
      if (policy.cmd === 'INSERT' || policy.cmd === 'UPDATE') expect(squash(policy.with_check)).toMatch(MINE_QUAL)
    }
  })
})

describe('AC-13502.2 승인된 의원 원장: 내 병원 줄만', SLOW, () => {
  it.each(TABLES)('AC-13502.2: %s — 넣으면 내 병원 줄이 되고, 내 줄만 보이고, 내 줄만 고치고 지운다', async (table) => {
    await put(table, 'other')
    const theirs = await dump(table)
    await become('owner')
    expect(await send(table, BODY[table])).toBe('ok 1')
    const mine = await rows(`select to_jsonb(t) as row from public.${table} t`)
    expect(mine.map((r) => r.row)).toEqual([expect.objectContaining({ hospital_id: hospital('owner'), ...BODY[table] })])
    expect(await run(`update public.${table} set ${EDIT[table] ?? `key = 'x'`}`)).toBe(EDIT[table] === undefined ? 'error 42501' : 'ok 1')
    expect(await run(`delete from public.${table}`)).toBe(DELETABLE.includes(table) ? 'ok 1' : 'error 42501')
    const left = await dump(table)
    expect(left.filter((row) => row.hospital_id === hospital('other'))).toEqual(theirs)
    expect(left).toHaveLength(DELETABLE.includes(table) ? 1 : 2)
  })

  it.each(TABLES)('AC-13502.2: %s — hospital_id · 시각 · id는 적어 넣을 수도 고칠 수도 없다(42501)', async (table) => {
    await put(table, 'owner')
    const kept = await dump(table)
    await become('owner')
    const locked = COLUMNS[table].map(([column]) => column).filter((column) => !insertable(table).includes(column))
    expect(locked).toContain('hospital_id')
    for (const column of locked) {
      const value = column.endsWith('_at') ? OLD : column === 'hospital_id' ? hospital('owner') : ITEM
      expect(await send(table, { ...BODY[table], [column]: value }), column).toBe('error 42501')
      expect(await run(`update public.${table} set ${column} = $1`, [value]), column).toBe('error 42501')
    }
    expect(await dump(table)).toEqual(kept)
  })

  it.each([
    ['cashbook_recipes', { group_id: GROUP, uses: [] }],
    ['cashbook_settings', { goal: 99 }],
  ] as [Table, Row][])('AC-13502.2: %s — 앱의 덮어쓰기(upsert)가 처음에는 넣고 다음에는 그 줄을 고친다. 다른 의원의 같은 열쇠 줄은 그대로다', async (table, next) => {
    await put(table, 'other')
    const theirs = await dump(table)
    await become('owner')
    expect(await over(table)).toBe('ok 1')
    expect(await upsert(table, next)).toBe('ok 1')
    const all = await dump(table)
    expect(all.filter((row) => row.hospital_id === hospital('owner'))).toEqual([expect.objectContaining(next)])
    expect(all.filter((row) => row.hospital_id === hospital('other'))).toEqual(theirs)
  })

  it('AC-13502.2: cashbook_recipes — 묶음이 다르면 따로 남는다', async () => {
    await become('owner')
    expect(await upsert('cashbook_recipes', RECIPE)).toBe('ok 1')
    expect(await upsert('cashbook_recipes', { group_id: GROUP2, uses: [] })).toBe('ok 1')
    expect(await rows('select group_id, jsonb_array_length(uses) as n from public.cashbook_recipes order by 1')).toEqual([
      { group_id: GROUP, n: 2 },
      { group_id: GROUP2, n: 0 },
    ])
  })

  it('AC-13502.2: cashbook_skips — 같은 줄을 두 번 빼도 한 줄이고 오류가 아니다(있으면 건너뜀). 다른 달은 따로다', async () => {
    await become('owner')
    expect(await keepFirst('cashbook_skips', SKIP)).toBe('ok 1')
    expect(await keepFirst('cashbook_skips', SKIP)).toBe('ok 0')
    expect(await keepFirst('cashbook_skips', { ...SKIP, month: '2026-12' })).toBe('ok 1')
    expect(await run('delete from public.cashbook_skips where month = $1 and key = $2', [SKIP.month, SKIP.key])).toBe('ok 1')
    expect(await rows('select month from public.cashbook_skips')).toEqual([{ month: '2026-12' }])
  })

  it.each(Object.keys(EDIT) as Table[])('AC-13502.2: %s — 고치면 updated_at이 지금으로 바뀐다(트리거)', async (table) => {
    await put(table, 'owner')
    await db.exec('set session_replication_role = replica')
    await db.query(`update public.${table} set updated_at = $1`, [OLD])
    await db.exec('set session_replication_role = origin')
    await become('owner')
    expect(await run(`update public.${table} set ${EDIT[table]}`)).toBe('ok 1')
    expect(await rows(`select updated_at > now() - interval '1 minute' as fresh from public.${table}`)).toEqual([{ fresh: true }])
  })
})

/** 그 사람이 그 표에 할 수 있는 쓰기를 모두 해 본다 */
const tryAll = async (table: Table) => ({
  add: await send(table, BODY[table]),
  over: CONFLICT[table] === undefined ? null : await over(table),
  edit: EDIT[table] === undefined ? null : await run(`update public.${table} set ${EDIT[table]}`),
  remove: DELETABLE.includes(table) ? await run(`delete from public.${table}`) : null,
})
/** 모두 막힌 답. quiet = 고치기 · 지우기의 답(RLS로 안 보이면 0줄, 권한이 없으면 42501) */
const blocked = (table: Table, quiet: string) => ({
  add: 'error 42501',
  over: CONFLICT[table] === undefined ? null : 'error 42501',
  edit: EDIT[table] === undefined ? null : quiet,
  remove: DELETABLE.includes(table) ? quiet : null,
})

describe('AC-13502.3 데스크 · 승인 대기 · 거절 · 병원 없음 · 다른 의원 · anon', SLOW, () => {
  it.each((['desk', 'waiting', 'rejected', 'nobody'] as const).flatMap((who) => TABLES.map((table) => [who, table] as const)))(
    'AC-13502.3: %s은(는) %s에서 한 줄도 못 보고 쓰기가 모두 막힌다',
    async (who, table) => {
      for (const whose of ['owner', 'other', 'waiting', 'rejected'] as const) await put(table, whose)
      const kept = await dump(table)
      await become(who)
      expect(await seen(table)).toEqual([])
      expect(await tryAll(table)).toEqual(blocked(table, 'ok 0'))
      expect(await dump(table)).toEqual(kept)
    },
  )

  it.each(TABLES)('AC-13502.3: 다른 의원 원장은 %s에서 남의 줄을 보지도 고치지도 지우지도 못한다(0줄)', async (table) => {
    await put(table, 'owner')
    const kept = await dump(table)
    await become('other')
    expect(await seen(table)).toEqual([])
    if (EDIT[table] !== undefined) expect(await run(`update public.${table} set ${EDIT[table]} where hospital_id = $1`, [hospital('owner')])).toBe('ok 0')
    if (DELETABLE.includes(table)) expect(await run(`delete from public.${table} where hospital_id = $1`, [hospital('owner')])).toBe('ok 0')
    expect(await dump(table)).toEqual(kept)
  })

  it.each(TABLES)('AC-13502.3: 로그인 안 한 사람(anon)은 %s에 권한이 없다(읽기 · 쓰기 42501)', async (table) => {
    await put(table, 'owner')
    await become('anon')
    expect(await run(`select * from public.${table}`)).toBe('error 42501')
    expect(await tryAll(table)).toEqual(blocked(table, 'error 42501'))
  })
})

describe('AC-13502.4 관리자가 다른 의원을 보는 중', SLOW, () => {
  it.each(TABLES)('AC-13502.4: %s — 그 의원 줄도 내 줄도 안 보이고 쓰기가 모두 막힌다. 보기를 끝내면 내 줄을 다시 쓴다', async (table) => {
    await put(table, 'owner')
    await put(table, 'other')
    const kept = await dump(table)
    await become('owner', true)
    expect(await seen(table)).toEqual([])
    expect(await tryAll(table)).toEqual(blocked(table, 'ok 0'))
    expect(await dump(table)).toEqual(kept)
    await become('owner')
    expect(await seen(table)).toEqual([hospital('owner')])
    if (CONFLICT[table] !== undefined) expect(await over(table)).toBe(table === 'cashbook_skips' ? 'ok 0' : 'ok 1')
  })
})

describe('AC-13502.5 틀린 값은 DB가 거절한다', SLOW, () => {
  const steps = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ from: `${2000 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`, amount: CASH_AMOUNT_MAX }))
  const BAD: [Table, string, Row, string?][] = [
    ['cashbook_lines', '금액 0', { amount: 0 }],
    ['cashbook_lines', '금액 음수', { amount: -1 }],
    ['cashbook_lines', '100억 넘는 금액', { amount: CASH_AMOUNT_MAX + 1 }],
    ['cashbook_lines', '금액 없음', { amount: null }, '23502'],
    ['cashbook_lines', '빈 항목', { item: '' }],
    ['cashbook_lines', '빈칸뿐인 항목', { item: ' ' }],
    ['cashbook_lines', '앞 빈칸이 있는 항목', { item: ' 월세' }],
    ['cashbook_lines', '줄바꿈이 든 항목', { item: '월\n세' }],
    ['cashbook_lines', '31자 항목', { item: '가'.repeat(CASH_NAME_MAX + 1) }],
    ['cashbook_lines', '51자 내용', { memo: '가'.repeat(CASH_MEMO_MAX + 1) }],
    ['cashbook_lines', '뒤 빈칸이 있는 내용', { memo: '11월분 ' }],
    ['cashbook_lines', '모르는 구분', { kind: 'both' }],
    ['cashbook_lines', '1999년 날짜', { day: '1999-12-31' }],
    ['cashbook_lines', '2101년 날짜', { day: '2101-01-01' }],
    ['cashbook_lines', '끝없는 날짜', { day: 'infinity' }],
    ['cashbook_fixed', '빈 이름', { name: '' }],
    ['cashbook_fixed', '31자 이름', { name: '가'.repeat(CASH_NAME_MAX + 1) }],
    ['cashbook_fixed', '51자 메모', { memo: '가'.repeat(CASH_MEMO_MAX + 1) }],
    ['cashbook_fixed', '나가는 날 0', { pay_day: 0 }],
    ['cashbook_fixed', '나가는 날 32', { pay_day: 32 }],
    ['cashbook_fixed', '끝나는 달 13월', { until_month: '2026-13' }],
    ['cashbook_fixed', '날까지 적은 끝나는 달', { until_month: '2026-11-01' }],
    ['cashbook_fixed', '한 자리 끝나는 달', { until_month: '2026-1' }],
    ['cashbook_fixed', '빈 단계', { steps: [] }],
    ['cashbook_fixed', '배열이 아닌 단계(물건)', { steps: { from: '2026-01', amount: 1 } }],
    ['cashbook_fixed', '배열이 아닌 단계(글자)', { steps: '2026-01' }],
    ['cashbook_fixed', '121단계', { steps: Array.from({ length: CASH_STEPS_MAX + 1 }, () => 1) }],
    ['cashbook_fixed', '8KB 넘는 단계', { steps: [{ from: '2026-01', amount: 1, x: 'x'.repeat(8192) }] }],
    ['cashbook_skips', '00월', { month: '2026-00' }],
    ['cashbook_skips', '날까지 적은 달', { month: '2026-11-01' }],
    ['cashbook_skips', '빈 열쇠', { key: '' }],
    ['cashbook_skips', '81자 열쇠', { key: 'x'.repeat(81) }],
    ['cashbook_skips', '줄바꿈이 든 열쇠', { key: 'fix:\nx' }],
    ['cashbook_recipes', '배열이 아닌 재료(물건)', { uses: {} }],
    ['cashbook_recipes', '배열이 아닌 재료(숫자)', { uses: 1 }],
    ['cashbook_recipes', '재료 51개', { uses: Array.from({ length: CASH_USES_MAX + 1 }, () => ({})) }],
    ['cashbook_recipes', '16KB 넘는 재료', { uses: [{ name: 'x'.repeat(16_384) }] }],
    ['cashbook_settings', '목표 0', { goal: 0 }],
    ['cashbook_settings', '목표 100', { goal: 100 }],
    ['cashbook_settings', '목표 없음', { goal: null }, '23502'],
  ]
  it.each(BAD)('AC-13502.5: %s — %s은(는) 넣기도 고치기도 안 된다', async (table, _what, wrong, code = '23514') => {
    await become('owner')
    expect(await send(table, { ...BODY[table], ...wrong })).toBe(`error ${code}`)
    if (updatable(table).length === 0) return
    expect(await send(table, BODY[table])).toBe('ok 1')
    const [column] = Object.keys(wrong)
    const value = `(select ${column} from json_populate_record(null::public.${table}, $1::json))`
    expect(await run(`update public.${table} set ${column} = ${value}`, [JSON.stringify(wrong)])).toBe(`error ${code}`)
  })

  it.each([
    ['cashbook_lines', '한도 끝 값(100억 · 항목 30자 · 내용 50자)', { amount: CASH_AMOUNT_MAX, item: '가'.repeat(CASH_NAME_MAX), memo: '나'.repeat(CASH_MEMO_MAX) }],
    ['cashbook_lines', '들어온 돈 1원 · 빈 내용', { kind: 'in', amount: 1, memo: '' }],
    ['cashbook_fixed', '끝나는 달이 있는 항목', { until_month: '2026-12', pay_day: 1 }],
    ['cashbook_fixed', '한도 끝 값(120단계, 금액 100억)', { steps: steps(CASH_STEPS_MAX) }],
    ['cashbook_skips', '80자 열쇠', { key: 'x'.repeat(80) }],
    ['cashbook_recipes', '빈 재료(재료 없음으로 저장)', { uses: [] }],
    ['cashbook_recipes', '한도 끝 값(재료 50개, 이름 한글 40자)', { uses: Array.from({ length: CASH_USES_MAX }, () => ({ src: 'own', name: '가'.repeat(40), price: 100_000_000, qty: 98.99 })) }],
    ['cashbook_settings', '목표 1', { goal: 1 }],
    ['cashbook_settings', '목표 99', { goal: 99 }],
  ] as [Table, string, Row][])('AC-13502.5: %s — %s은(는) 들어간다(앱 한도와 DB 한도가 같다)', async (table, _what, right) => {
    await become('owner')
    expect(await send(table, { ...BODY[table], ...right })).toBe('ok 1')
  })

  it('AC-13502.5: 적지 않은 내용 · 메모는 빈 글, 목표는 30이다', async () => {
    await operator()
    await db.query(`insert into public.cashbook_lines (hospital_id, day, kind, item, amount) values ($1, '2026-11-05', 'in', '이자 수입', 10)`, [hospital('owner')])
    await db.query(`insert into public.cashbook_fixed (hospital_id, name, pay_day, steps) values ($1, '월세', 5, '[{"from": "2026-01", "amount": 1}]')`, [hospital('owner')])
    await db.query('insert into public.cashbook_settings (hospital_id) values ($1)', [hospital('owner')])
    expect(await dump('cashbook_lines')).toEqual([expect.objectContaining({ memo: '' })])
    expect(await dump('cashbook_fixed')).toEqual([expect.objectContaining({ memo: '', until_month: null })])
    expect(await dump('cashbook_settings')).toEqual([expect.objectContaining({ goal: CASH_GOAL_DEFAULT })])
  })
})
