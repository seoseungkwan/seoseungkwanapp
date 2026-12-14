import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 체험판에 보이는 탭 DB (demo REQ-14009, design.md 10절, ADR-086). multiAdmin.rls.test.ts와 같은 방법:
// 진짜 Postgres(PGlite)에서 20261028000000_auth.sql → 사용자 · 관리자 → 20261122000000_multi_admin.sql → 이 파일(두 번)을 그대로 돌린다.
// 실제 Supabase에는 붙지 않는다. 메일 · 병원 이름은 모두 지어낸 것이다
const fileOf = (name: string) => fileURLToPath(new URL(`./migrations/${name}`, import.meta.url))
const read = (name: string) => (existsSync(fileOf(name)) ? readFileSync(fileOf(name), 'utf-8') : '')
const DEMO_TABS = read('20261214230000_demo_tabs.sql')

const SUPABASE_MOCK = `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  -- Supabase는 public에 새로 만든 표 · 함수에 anon · authenticated 모든 권한을 준다(migration이 거둬야 한다)
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key, email text, raw_app_meta_data jsonb not null default '{}', email_confirmed_at timestamptz);
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
`

const OWNER = '00000000-0000-4000-8000-0000000000a1' // 주 관리자(구글 · 관리자)
const ADMIN = '00000000-0000-4000-8000-0000000000d1' // 주 관리자가 아닌 관리자(이메일)
const DOCTOR = '00000000-0000-4000-8000-0000000000b1' // 승인된 원장
const DESK = '00000000-0000-4000-8000-0000000000f2' // 병원 줄 없는 사용자(데스크 자리)

const TABS = ['/stats', '/claim', '/notices', '/patients', '/worklog', '/sunap', '/calendar', '/schedule', '/mediai', '/erp', '/cashbook', '/announce', '/ai-report', '/forms', '/staff', '/inventory', '/contacts', '/library', '/settings']
const DENIED = { code: '42501' }
const NOT_ALLOWED = { code: '22023' }
const CHECK_FAILED = { code: '23514' }
const SLOW = { timeout: 60_000 }

type Row = Record<string, unknown>
let db: PGlite

const operator = () => db.exec('reset role; reset request.jwt.claims')
async function become(user: string) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user })])
  await db.exec('set role authenticated')
}
async function becomeAnon() {
  await operator()
  await db.exec('set role anon')
}
const rows = async (sql: string, params: unknown[] = []) => (await db.query<Row>(sql, params)).rows
const readAll = async () => Object.fromEntries((await rows('select path, shown from public.demo_tabs')).map((row) => [row.path, row.shown]))
async function stored() {
  await operator()
  return readAll()
}
async function runFile() {
  await operator()
  await db.exec(DEMO_TABS)
}

type Paths = readonly (string | null)[] | null
// 시험이 정한 경로 글자만 SQL 글자로 옮긴다(따옴표가 없는 값만)
const sqlArray = (paths: Paths) => (paths === null ? 'null::text[]' : `array[${paths.map((p) => (p === null ? 'null' : `'${p}'`)).join(', ')}]::text[]`)
const save = (shown: Paths, hidden: Paths) => db.query(`select public.set_demo_tabs(${sqlArray(shown)}, ${sqlArray(hidden)})`)
const allShown = (changes: Record<string, boolean> = {}) => ({ ...Object.fromEntries(TABS.map((path) => [path, true])), ...changes })

beforeAll(async () => {
  db = await PGlite.create()
  await db.exec(SUPABASE_MOCK)
  await db.exec(read('20261028000000_auth.sql'))
  for (const [id, provider] of [[OWNER, 'google'], [ADMIN, 'email'], [DOCTOR, 'email'], [DESK, 'email']] as const) {
    await db.query(`insert into auth.users (id, email, raw_app_meta_data, email_confirmed_at) values ($1, $2, $3, now())`, [id, `${id.slice(-2)}@fake.test`, JSON.stringify({ provider, providers: [provider] })])
  }
  for (const id of [OWNER, ADMIN, DOCTOR]) {
    await db.query(
      `insert into public.hospitals (owner_id, name, applicant_name, phone, email, status, reviewed_at) values ($1, '가짜병원', '홍길동', '01012345678', $2, 'approved', now())`,
      [id, `${id.slice(-2)}@fake.test`],
    )
  }
  await db.query('insert into public.admins (user_id) values ($1), ($2)', [OWNER, ADMIN])
  await db.exec(read('20261122000000_multi_admin.sql'))
  await runFile()
  await runFile()
}, 120_000)
afterAll(() => db.close())
beforeEach(async () => {
  await operator()
  await db.exec(`do $$ begin if to_regclass('public.demo_tabs') is not null then truncate public.demo_tabs; end if; end $$`)
  await runFile()
})

describe('AC-14009.1 demo_tabs 표', SLOW, () => {
  it('AC-14009.1: 칸은 path text(기본 키) · shown boolean not null 둘이고 RLS가 켜져 있다', async () => {
    await operator()
    expect(
      await rows(`select column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name = 'demo_tabs' order by ordinal_position`),
    ).toEqual([
      { column_name: 'path', data_type: 'text', is_nullable: 'NO', column_default: null },
      { column_name: 'shown', data_type: 'boolean', is_nullable: 'NO', column_default: null },
    ])
    expect(await rows(`select pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'public.demo_tabs'::regclass and contype = 'p'`)).toEqual([{ def: 'PRIMARY KEY (path)' }])
    expect(await rows(`select relrowsecurity from pg_class where oid = 'public.demo_tabs'::regclass`)).toEqual([{ relrowsecurity: true }])
  })

  it('AC-14009.1: 지금 탭 열아홉이 모두 보임으로 들어 있다', async () => {
    expect(await stored()).toEqual(allShown())
    expect(TABS).toHaveLength(19)
  })

  it('AC-14009.1: 다시 넣어도 이미 바꾼 줄은 그대로다', async () => {
    await become(OWNER)
    await save([], ['/cashbook', '/new-tab'])
    await runFile()
    expect(await stored()).toEqual(allShown({ '/cashbook': false, '/new-tab': false }))
  })

  it.each(['stats', '/Stats', '/', '/1st', '/a_b', '/claim/setup', '', '/dashboard', '/admin'])('AC-14009.1: 주소 %j는 들어가지 않는다', async (path) => {
    await operator()
    await expect(db.query('insert into public.demo_tabs (path, shown) values ($1, true)', [path])).rejects.toMatchObject(CHECK_FAILED)
  })

  it('AC-14009.1: 로그인 안 한 사람 · 원장 · 데스크 · 관리자가 모두 읽는다', async () => {
    await becomeAnon()
    expect(await readAll()).toEqual(allShown())
    for (const user of [OWNER, ADMIN, DOCTOR, DESK]) {
      await become(user)
      expect(await readAll(), user).toEqual(allShown())
    }
  })

  it('AC-14009.1: 표에 바로 쓰는 것은 주 관리자도 로그인 안 한 사람도 못 한다(권한은 읽기 하나뿐)', async () => {
    for (const enter of [becomeAnon, () => become(OWNER), () => become(DOCTOR)]) {
      for (const sql of [`insert into public.demo_tabs (path, shown) values ('/new-tab', true)`, 'update public.demo_tabs set shown = false', 'delete from public.demo_tabs', 'truncate public.demo_tabs']) {
        await enter()
        await expect(db.query(sql), sql).rejects.toMatchObject(DENIED)
      }
    }
    expect(await stored()).toEqual(allShown())
    expect(
      await rows(
        `select grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name = 'demo_tabs' and grantee in ('anon', 'authenticated', 'PUBLIC') order by 1`,
      ),
    ).toEqual([
      { grantee: 'anon', privilege_type: 'SELECT' },
      { grantee: 'authenticated', privilege_type: 'SELECT' },
    ])
    expect(await rows(`select cmd, roles::text[] as roles from pg_policies where schemaname = 'public' and tablename = 'demo_tabs'`)).toEqual([{ cmd: 'SELECT', roles: ['anon', 'authenticated'] }])
  })
})

describe('AC-14009.2 set_demo_tabs', SLOW, () => {
  it('AC-14009.2: security definer · search_path 빈 값이고 로그인한 사람만 실행한다', async () => {
    await operator()
    expect(
      await rows(`select p.prosecdef as definer, p.proconfig as config, pg_get_function_arguments(p.oid) as args, pg_get_function_result(p.oid) as result
                    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'set_demo_tabs'`),
    ).toEqual([{ definer: true, config: ['search_path=""'], args: 'p_shown text[], p_hidden text[]', result: 'void' }])
    const can = (role: string) => rows(`select has_function_privilege($1, 'public.set_demo_tabs(text[], text[])', 'EXECUTE') as ok`, [role])
    expect([await can('public'), await can('anon'), await can('authenticated')]).toEqual([[{ ok: false }], [{ ok: false }], [{ ok: true }]])
  })

  it('AC-14009.2: 주 관리자가 부르면 보낸 탭만 바뀌고 나머지는 그대로이며, 다시 켤 수 있다. 관리자만 보는 탭은 그대로다', async () => {
    await operator()
    const access = await rows('select * from public.tab_access order by path')
    await become(OWNER)
    await save(['/stats', '/new-tab'], ['/cashbook', '/settings'])
    expect(await stored()).toEqual(allShown({ '/new-tab': true, '/cashbook': false, '/settings': false }))
    await become(OWNER)
    await save(['/cashbook'], [])
    expect(await stored()).toEqual(allShown({ '/new-tab': true, '/settings': false }))
    expect(await rows('select * from public.tab_access order by path')).toEqual(access)
  })

  it.each([
    ['주 관리자가 아닌 관리자', ADMIN],
    ['원장', DOCTOR],
    ['데스크 자리', DESK],
  ])('AC-14009.2: %s는 42501이다(값이 틀려도 이것이 먼저)', async (_, user) => {
    for (const [shown, hidden] of [[[], ['/stats']], [null, null], [['/dashboard'], []]] as const) {
      await become(user)
      await expect(save(shown, hidden)).rejects.toMatchObject(DENIED)
    }
    expect(await stored()).toEqual(allShown())
  })

  it('AC-14009.2: 로그인 안 한 사람은 42501이다', async () => {
    await becomeAnon()
    await expect(save([], ['/stats'])).rejects.toMatchObject(DENIED)
    expect(await stored()).toEqual(allShown())
  })

  it.each([
    ['보임 null', null, []],
    ['숨김 null', [], null],
    ['null 탭', ['/staff', null], []],
    ['대문자', ['/Stats'], []],
    ['아래 주소', [], ['/claim/setup']],
    ['대시보드', [], ['/dashboard']],
    ['가입 승인', ['/admin'], []],
    ['한쪽에 두 번', ['/staff', '/staff'], []],
    ['양쪽에 한 번씩', ['/staff'], ['/staff']],
  ] as const)('AC-14009.2: 주 관리자라도 %s이면 22023이고 표는 그대로다', async (_, shown, hidden) => {
    await become(OWNER)
    await expect(save(shown, hidden)).rejects.toMatchObject(NOT_ALLOWED)
    expect(await stored()).toEqual(allShown())
  })
})
