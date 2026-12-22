import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { uisPairOf } from '@/lib/bridge/uisDoor'

// 의사랑 합계 올리기의 DB 시험(specs/uis-helper AC-18110.1 · AC-18110.2 · AC-18118.6 ~ .8): 고른 기간 저장본 표와 열쇠 길 함수 둘.
// quietUpload.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite)에서 지금 모든 migration → 이 두 파일을 한 번 더. 사람 · 열쇠 · 숫자는 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const FILES = ['20261222120000_uis_helper.sql', '20261222140000_uis_key.sql']
const textOf = (name: string) => (existsSync(fileOf(`./migrations/${name}`)) ? readFileSync(fileOf(`./migrations/${name}`), 'utf-8') : '')
const ALL = readdirSync(fileOf('./migrations/')).filter((name) => name.endsWith('.sql')).sort()

const MOCK = `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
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
const OP = uid('ff')
// boss = 관리자이자 승인된 원장(의사랑), owner = 병원 정보에 의사랑, signup = 병원 정보를 저장한 적 없고 가입 때 의사랑, bit = 비트 병원, desk = owner 병원 데스크
const USERS = { boss: uid('a0'), owner: uid('a1'), signup: uid('b1'), bit: uid('c1'), desk: uid('d1') } as const
type Who = keyof typeof USERS
const CLINICS = ['boss', 'owner', 'signup', 'bit'] as const
const hospital = (who: Who) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const VIEW = '30000000-0000-4000-8000-000000000001'
const keyOf = (n: number) => n.toString(16).padStart(64, '0')
const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const KEY = keyOf(1)
const SIG = `s${'a'.repeat(16)}`

let db: PGlite
const operator = () => db.exec('reset role; reset request.jwt.claims; reset request.headers')
async function become(who: Who | 'anon', viewing = false) {
  await operator()
  if (who === 'anon') return db.exec('set role anon')
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: USERS[who], email: `${who}@fake.test` })])
  if (viewing) await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-ssk-view': VIEW })])
  await db.exec('set role authenticated')
}
/** 함수 답 하나 또는 오류 번호 */
async function call(sql: string, params: unknown[] = []): Promise<unknown> {
  try {
    return (await db.query<{ v: unknown }>(`select ${sql} as v`, params)).rows[0]!.v
  } catch (error) {
    return (error as { code?: string }).code
  }
}
const OK = '' // void 함수의 답
const read = async (sql: string, params: unknown[] = []) => {
  await operator()
  return (await db.query<Record<string, unknown>>(sql, params)).rows
}
const plant = (who: Who, key: string, kind = 'uis') =>
  db.query('insert into public.upload_keys (hospital_id, kind, key_hash, created_by) values ($1, $2, $3, $4)', [hospital(who), kind, sha(key), USERS[who]])
const save = (part: string | null, rows: unknown, key: string | null = KEY) => call('public.uis_key_save($1, $2, $3::jsonb)', [key, part, rows === null ? null : JSON.stringify(rows)])
const settings = (key: string | null = KEY) => call('public.uis_key_settings($1)', [key])

const DAY = '2026-12-21'
const dayRow = (patients: number) => ({ day: DAY, partial: false, payload: { schemaVersion: 2, day: DAY, partial: false, totals: { patients } } })
const saleRow = (total: number) => ({ day: DAY, visits: 3, new_patients: 1, return_visits: 1, total, insurer: 0, noncovered: 0, copay: total, other_total: 0, cash: 0, card: total, transfer: 0, receivable_in: 0, unconfirmed: false, split_unconfirmed: false, rough_total: null })
const periodRow = (n: number) => ({ kind: 'rx', from_day: DAY, to_day: DAY, payload: { v: 1, n } })
const snapRow = (n: number) => ({ period_key: 'q7d', part: 'bit', as_of: DAY, span: { from: '2026-12-15', to: DAY, prevFrom: null, prevTo: null }, sig: SIG, body: { v: 1, n } })
/** 묶음 다섯: 옳은 줄과 그 표의 값 */
const PARTS: Record<string, { rows: (n: number) => unknown[]; table: string; value: string }> = {
  days: { rows: (n) => [dayRow(n)], table: 'stats_days', value: `payload -> 'totals' ->> 'patients'` },
  cover: { rows: () => [{ from_day: '2026-12-01', to_day: DAY }], table: 'stats_coverage', value: `source` },
  revenue: { rows: (n) => [saleRow(n)], table: 'sales_days', value: 'total::text' },
  periods: { rows: (n) => [periodRow(n)], table: 'uis_periods', value: `payload ->> 'n'` },
  snapshots: { rows: (n) => [snapRow(n)], table: 'stats_snapshots', value: `body ->> 'n'` },
}
const spanRow = (over: Record<string, unknown> = {}) => ({ span_from: '2026-12-01', span_to: DAY, part: 'bit', as_of: DAY, sig: SIG, body: { v: 1, n: 1 }, ...over })
const saveSpans = (rows: unknown) => call('public.save_uis_spans($1::jsonb)', [JSON.stringify(rows)])

const shape = async () =>
  (
    await db.query<{ line: string }>(`
      select 'fn ' || p.oid::regprocedure::text || ' ' || md5(pg_get_functiondef(p.oid)) || ' ' || coalesce(p.proacl::text, '') as line
        from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
      union all select 'pol ' || schemaname || tablename || ' ' || policyname || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '') from pg_policies
      union all select 'acl ' || c.relname || ' ' || coalesce(c.relacl::text, '') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      order by 1`)
  ).rows.map((row) => row.line)

let first: string[] = []
let second: string[] = []
beforeAll(async () => {
  db = new PGlite()
  await db.exec(MOCK)
  for (const name of ALL) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(`insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}'); insert into public.admins (user_id) values ('${OP}');`)
    await db.exec(textOf(name))
  }
  first = await shape()
  for (const name of FILES) await db.exec(textOf(name))
  second = await shape()
}, 180_000)
afterAll(() => db?.close())
beforeEach(async () => {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const who of Object.keys(USERS) as Who[]) await db.query('insert into auth.users (id, email) values ($1, $2)', [USERS[who], `${who}@fake.test`])
  for (const who of CLINICS)
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status, emr) values ($1, $2, '가짜의원', '홍길동', $3, 'approved', $4)`, [hospital(who), USERS[who], `${who}@fake.test`, who === 'bit' ? 'bit' : 'uisarang'])
  await db.query(`insert into public.clinic_profiles (hospital_id, emr, hours) values ($1, 'uisarang', '[{}, {}, {}, {}, {}, {}, {}]'), ($2, 'bit', '[{}, {}, {}, {}, {}, {}, {}]')`, [hospital('owner'), hospital('bit')])
  await db.query('insert into public.admins (user_id) values ($1)', [USERS.boss])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk@fake.test')`, [hospital('owner')])
  await db.query('insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)', [VIEW, USERS.boss, hospital('owner')])
})

describe('고른 기간 저장본 uis_spans', () => {
  it('AC-18110.1: 의사랑 병원 원장만 저장하고(병원 정보를 저장한 적 없으면 가입 때 고른 것) 자기 병원 줄만 바뀐다. 비트 병원 · 데스크 · 보는 중 · 로그인 없음은 거절', async () => {
    for (const who of ['owner', 'signup'] as const) {
      await become(who)
      expect([who, await saveSpans([spanRow({ body: { v: 1, n: who } })])]).toEqual([who, OK])
    }
    for (const [who, viewing] of [['bit', false], ['desk', false], ['boss', true], ['anon', false]] as const) {
      await become(who, viewing)
      expect([who, await saveSpans([spanRow()])]).toEqual([who, '42501'])
    }
    expect(await read(`select hospital_id, body ->> 'n' as n from public.uis_spans order by hospital_id`)).toEqual([
      { hospital_id: hospital('owner'), n: 'owner' },
      { hospital_id: hospital('signup'), n: 'signup' },
    ])
  })

  it('AC-18110.2: 원장은 내 병원, 관리자는 보는 의원만 읽고, 바로 쓰는 길은 없다', async () => {
    for (const who of ['owner', 'signup'] as const) {
      await become(who)
      await saveSpans([spanRow({ body: { v: 1, n: who } })])
    }
    const seen = async (who: Who, viewing = false) => {
      await become(who, viewing)
      return (await db.query<{ n: string }>(`select body ->> 'n' as n from public.uis_spans`)).rows.map((row) => row.n)
    }
    expect([await seen('owner'), await seen('signup'), await seen('boss'), await seen('boss', true), await seen('desk'), await seen('bit')]).toEqual([['owner'], ['signup'], [], ['owner'], [], []])
    await become('owner')
    for (const sql of [`delete from public.uis_spans`, `update public.uis_spans set sig = '${SIG}'`, `insert into public.uis_spans (hospital_id, span_from, span_to, part, as_of, sig, body) values ('${hospital('owner')}', '2026-01-01', '2026-01-01', 'bit', '2026-01-01', '${SIG}', '{"v":1}')`, `select public.uis_put_spans('${hospital('signup')}', '[]')`, `select public.uis_clinic('${hospital('signup')}')`])
      await expect(db.query(sql)).rejects.toMatchObject({ code: '42501' })
  })

  it('AC-18110.1: 최근에 저장한 60기간만 남고, 같은 서명의 옛 자료는 새 자료를 덮지 않는다', async () => {
    await become('owner')
    for (let n = 0; n < 62; n += 1) {
      const day = new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10)
      expect(await saveSpans([spanRow({ span_from: day, span_to: day, as_of: day })])).toBe(OK)
    }
    expect((await read('select count(*)::int as n, min(span_from)::text as first from public.uis_spans'))[0]).toEqual({ n: 60, first: '2026-01-03' })
    await become('owner')
    await saveSpans([spanRow({ body: { v: 1, n: 'new' } })])
    await saveSpans([spanRow({ as_of: '2026-12-20', body: { v: 1, n: 'old' } })])
    expect((await read(`select body ->> 'n' as n from public.uis_spans where span_from = '2026-12-01'`))[0]).toEqual({ n: 'new' })
  })
})

const functionIn = (name: string, fn = 'admin_snapshot_rows') => new RegExp(`create or replace function public\\.${fn}\\([\\s\\S]*?\\n\\$\\$;`).exec(textOf(name))?.[0] ?? ''

describe('합계 엑셀 바구니 uis-books', () => {
  const put = async (who: Who | 'anon', clinic: Who, viewing = false, file = '2026-12.xlsx') => {
    await become(who, viewing)
    try {
      await db.query(`insert into storage.objects (bucket_id, name) values ('uis-books', $1) on conflict (bucket_id, name) do update set updated_at = now()`, [`${hospital(clinic)}/${file}`])
      return OK
    } catch (error) {
      return (error as { code?: string }).code
    }
  }
  beforeEach(async () => {
    await db.exec('delete from storage.objects')
  })

  it('AC-18110.1 · AC-18111.3: 의사랑 병원 원장만 자기 병원 폴더에 넣고 덮어쓴다. 비트 병원 · 남의 폴더 · 데스크 · 보는 중 · 로그인 없음은 거절', async () => {
    for (const who of ['owner', 'signup', 'boss'] as const) for (const turn of [1, 2]) expect([who, turn, await put(who, who)]).toEqual([who, turn, OK])
    for (const [who, clinic, viewing] of [['bit', 'bit', false], ['owner', 'signup', false], ['desk', 'owner', false], ['boss', 'boss', true], ['boss', 'owner', true], ['anon', 'owner', false]] as const) {
      expect([who, clinic, await put(who, clinic, viewing, '2026-11.xlsx')]).toEqual([who, clinic, '42501'])
    }
    // 보는 중에는 앞에 올린 것도 덮어쓰지 못한다
    expect(await put('boss', 'boss', true)).toBe('42501')
    expect((await read(`select name from storage.objects where bucket_id = 'uis-books' order by name`)).map((row) => row.name)).toEqual(['owner', 'signup', 'boss'].map((who) => `${hospital(who as Who)}/2026-12.xlsx`).sort())
  })

  it('AC-18111.3: 읽기는 지금처럼 그 병원 원장과 보는 중인 관리자다', async () => {
    for (const who of ['owner', 'signup'] as const) await put(who, who)
    const seen = async (who: Who, viewing = false) => {
      await become(who, viewing)
      return (await db.query<{ name: string }>(`select name from storage.objects where bucket_id = 'uis-books'`)).rows.map((row) => row.name.slice(0, 36))
    }
    expect([await seen('owner'), await seen('signup'), await seen('boss', true), await seen('desk'), await seen('bit')]).toEqual([[hospital('owner')], [hospital('signup')], [hospital('owner')], [], []])
    // 보기를 끝내면 관리자도 못 읽는다
    await read('update public.admin_views set ended_at = now() returning id')
    expect(await seen('boss')).toEqual([])
  })
})

describe('비슷한 병원 가운데값 stats_peer_medians', () => {
  const BIT_ONLY = `
         and not s.body ? 'uis'`
  const METRICS = ['visits', 'newPatients', 'revenuePerVisit', 'revisit30', 'onceRate', 'perDay']
  const others = [1, 2, 3, 4, 5].map((n) => ({ user: uid(`e${n}`), id: `10000000-0000-4000-8000-0000000000e${n}`, n }))
  const put = (id: string, n: number, uis: boolean) =>
    db.query(`insert into public.stats_snapshots (hospital_id, period_key, part, as_of, span, sig, body) values ($1, 'q30d', 'board', $2, $3::jsonb, $4, $5::jsonb)`, [
      id, DAY, JSON.stringify(snapRow(1).span), SIG,
      JSON.stringify({ v: 1, totals: { summary: { peer: Object.fromEntries(METRICS.map((name, i) => [name, n * 10 + i])) } }, ...(uis ? { uis: { caps: {}, asOf: DAY, misses: [] } } : {}) }),
    ])
  const medians = async (who: Who) => {
    await become(who)
    return (await db.query<{ metric: string; median: string; n: number }>(`select metric, median::text as median, n from public.stats_peer_medians('q30d')`)).rows.map((row) => [row.metric, row.median, row.n])
  }

  it('AC-18119.6: 의사랑 저장본은 가운데값에 섞이지 않아 비트 병원의 답이 그대로다', async () => {
    for (const { user, id, n } of others) {
      await db.query('insert into auth.users (id, email) values ($1, $2)', [user, `peer${n}@fake.test`])
      await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status, emr) values ($1, $2, '가짜의원', '홍길동', $3, 'approved', 'bit')`, [id, user, `peer${n}@fake.test`])
      if (n < 5) await put(id, n, false)
    }
    // 의사랑 셋은 다섯 곳을 채우지도 않는다
    for (const [i, who] of (['boss', 'owner', 'signup'] as const).entries()) await put(hospital(who), 90 + i, true)
    expect(await medians('bit')).toEqual([])
    await operator()
    await put(others[4]!.id, 5, false)
    const want = METRICS.map((name, i) => [name, String(30 + i), 5])
    expect(await medians('bit')).toEqual(want)
    expect(await medians('owner')).toEqual(want)
  })

  it('AC-18119.6: 함수 글은 20261206000000_stats_board.sql과 같고 의사랑 저장본을 빼는 한 줄만 다르다', () => {
    const [before, now] = [functionIn('20261206000000_stats_board.sql', 'stats_peer_medians'), functionIn('20261222140000_uis_key.sql', 'stats_peer_medians')]
    expect(before).toContain('percentile_disc')
    expect(now.split(BIT_ONLY)).toHaveLength(2)
    expect(now.replace(BIT_ONLY, '')).toBe(before)
  })
})

describe('의원 비교가 읽는 저장본 조각 admin_snapshot_rows', () => {
  const UIS_PART = `
                                                  || case when s.body ? 'uis' then jsonb_build_object('uis', s.body -> 'uis') else '{}'::jsonb end`

  it('AC-18119.6: 의사랑 저장본의 board 조각에만 할 수 있는 것 표가 함께 오고, 비트 저장본과 다른 칸은 그대로다. 관리자만 읽는다', async () => {
    const uis = { caps: { time: false, dose: true }, asOf: DAY, misses: [] }
    const totals = { v: 1, summary: null, revenue: null, patients: { all: { sex: null } }, retention: null, rx: null, people: null, ops: null }
    const put = (who: Who, part: string, body: unknown) =>
      db.query(`insert into public.stats_snapshots (hospital_id, period_key, part, as_of, span, sig, body) values ($1, 'q30d', $2, $3, $4::jsonb, $5, $6::jsonb)`, [hospital(who), part, DAY, JSON.stringify(snapRow(1).span), SIG, JSON.stringify(body)])
    await put('owner', 'board', { v: 1, totals, uis })
    await put('owner', 'bit', { v: 1, n: 3 })
    await put('bit', 'board', { v: 1, totals })
    const ask = async (who: Who | 'anon', clinic: Who, part: string) => {
      await become(who)
      return call(`(select jsonb_agg("row" -> 'body') from public.admin_snapshot_rows($1::uuid[], 'q30d', $2))`, [[hospital(clinic)], part])
    }
    const cut = (tab: string) => ({ ...totals, patients: tab === 'patients' ? totals.patients : null })
    expect(await ask('boss', 'owner', 'board:patients')).toEqual([{ v: 1, totals: cut('patients'), uis }])
    expect(await ask('boss', 'owner', 'board:ops')).toEqual([{ v: 1, totals: cut('ops'), uis }])
    expect(await ask('boss', 'bit', 'board:patients')).toEqual([{ v: 1, totals: cut('patients') }])
    expect(await ask('boss', 'owner', 'bit')).toEqual([{ v: 1, n: 3 }])
    for (const who of ['owner', 'bit', 'desk', 'anon'] as const) expect([who, await ask(who, 'owner', 'board:patients')]).toEqual([who, '42501'])
  })

  it('AC-18119.6: 함수 글은 20261212000000_compare_all.sql과 같고 그 표를 붙이는 한 줄만 다르다', () => {
    const [before, now] = [functionIn('20261212000000_compare_all.sql'), functionIn('20261222140000_uis_key.sql')]
    expect(before).toContain('compare_board_cut')
    expect(now.split(UIS_PART)).toHaveLength(2)
    expect(now.replace(UIS_PART, '')).toBe(before)
  })
})

describe('열쇠 길 uis_key_*', () => {
  it('AC-18118.8: 로그인 없이 살아 있는 의사랑 열쇠로 묶음 다섯이 저장되고, 그 열쇠의 병원 줄만 바뀐다', async () => {
    await plant('owner', KEY)
    await plant('signup', keyOf(2))
    await become('anon')
    for (const [part, { rows }] of Object.entries(PARTS)) {
      expect([part, await save(part, rows(7), keyOf(2))]).toEqual([part, OK])
      expect([part, await save(part, rows(5))]).toEqual([part, OK])
      expect([part, await save(part, rows(9))]).toEqual([part, OK])
    }
    for (const [part, { table, value }] of Object.entries(PARTS)) {
      const got = await read(`select hospital_id, ${value} as v from public.${table} order by hospital_id, v`)
      const expected = part === 'cover' ? [[hospital('owner'), 'uisarang'], [hospital('owner'), 'uisarang'], [hospital('signup'), 'uisarang']] : [[hospital('owner'), '9'], [hospital('signup'), '7']]
      expect([part, got.map((row) => [row.hospital_id, row.v])]).toEqual([part, expected])
    }
    expect((await read('select source from public.stats_days')).map((row) => row.source)).toEqual(['uisarang', 'uisarang'])
  })

  it('AC-18118.8: 매출 하루는 로그인 길(save_revenue_range)과 같은 줄이 된다', async () => {
    await plant('signup', KEY)
    await become('owner')
    expect(await call('public.save_revenue_range($1::date, $1::date, $2::jsonb, null)', [DAY, JSON.stringify([saleRow(1234)])])).toBe(OK)
    await become('anon')
    expect(await save('revenue', [saleRow(1234)])).toBe(OK)
    const rows = await read(`select to_jsonb(s) - 'hospital_id' - 'fetched_at' as row from public.sales_days s order by s.hospital_id`)
    expect(rows).toHaveLength(2)
    expect(rows[1]).toEqual(rows[0])
  })

  it('AC-18118.8: 비트 열쇠 · 비트 병원 · 끊은 열쇠 · 숨긴 병원 · 틀린 열쇠는 거절이고 아무것도 안 바뀐다', async () => {
    await plant('owner', keyOf(3), 'bit')
    await plant('bit', keyOf(4))
    await plant('signup', keyOf(5))
    await plant('owner', keyOf(6))
    await db.query('update public.upload_keys set revoked_at = now() where key_hash = $1', [sha(keyOf(5))])
    await db.query('insert into public.hidden_hospitals (hospital_id) values ($1)', [hospital('owner')])
    for (const who of ['anon', 'owner'] as const) {
      await become(who)
      for (const key of [keyOf(3), keyOf(4), keyOf(5), keyOf(6), keyOf(7), sha(keyOf(6)), '', null]) {
        expect([key, await settings(key)]).toEqual([key, '42501'])
        for (const [part, { rows }] of Object.entries(PARTS)) expect([key, part, await save(part, rows(1), key)]).toEqual([key, part, '42501'])
      }
    }
    for (const { table } of Object.values(PARTS)) expect(await read(`select 1 from public.${table}`)).toEqual([])
    expect(await read('select 1 from public.upload_keys where last_used_at is not null')).toEqual([])
  })

  it('AC-18118.8: 모르는 묶음 · 빈 목록 · 200줄 넘음 · 뒤집힌 기간은 거절이고, 병원 번호를 섞어도 그 열쇠의 병원이다', async () => {
    await plant('owner', KEY)
    await become('anon')
    expect(await save('spans', [spanRow()])).toBe('22023')
    expect(await save(null, [dayRow(1)])).toBe('22023')
    for (const rows of [[], {}, null, Array.from({ length: 201 }, () => dayRow(1))]) expect(await save('days', rows)).toBe('22023')
    expect(await save('cover', [{ from_day: DAY, to_day: '2026-12-01' }])).toBe('22023')
    expect(await save('cover', [{ from_day: null, to_day: DAY }])).toBe('22023')
    expect(await save('cover', [{ from_day: '2020-01-01', to_day: DAY }])).toBe('22023')
    expect(await save('days', [{ ...dayRow(4), hospital_id: hospital('signup'), source: 'bit' }])).toBe(OK)
    expect(await read('select hospital_id, source from public.stats_days')).toEqual([{ hospital_id: hospital('owner'), source: 'uisarang' }])
  })

  it('AC-18118.8: 저장본은 빠른 기간의 네 칸과 2년치 줄(all · wide)만 받고, 한 번에 4MiB가 넘으면 거절이다', async () => {
    await plant('owner', KEY)
    await become('anon')
    const row = (period_key: unknown, part: unknown, body: unknown = { v: 1 }) => ({ ...snapRow(1), period_key, part, body })
    for (const part of ['bit', 'split', 'rx', 'board']) expect([part, await save('snapshots', [row('m11', part)])]).toEqual([part, OK])
    expect(await save('snapshots', [row('all', 'wide')])).toBe(OK)
    for (const [key, part] of [['all', 'report'], ['all', 'bit'], ['all', null], ['q7d', 'wide'], ['q7d', 'report'], ['q7d', null], [null, 'bit'], [null, null]]) expect([key, part, await save('snapshots', [row(key, part)])]).toEqual([key, part, '22023'])
    // 옳은 줄과 섞어도 아무것도 안 바뀐다
    expect(await save('snapshots', [row('q30d', 'bit'), row('all', 'report')])).toBe('22023')
    expect((await read('select period_key, part from public.stats_snapshots order by 1, 2')).map((one) => `${one.period_key} ${one.part}`)).toEqual(['all wide', 'm11 bit', 'm11 board', 'm11 rx', 'm11 split'])
    await become('anon')
    const big = (bytes: number) => [{ ...dayRow(1), memo: 'x'.repeat(bytes) }]
    expect(await save('days', big(4 * 1024 * 1024))).toBe('22023')
    expect(await save('days', big(4 * 1024 * 1024 - 400))).toBe(OK)
  })

  it('AC-18118.8: 설정 답은 정해 둔 여덟 칸뿐이고(금액 · 인원 · 환자 없음) 짝 값은 웹의 셈과 같다. 쓴 때가 남는다', async () => {
    await plant('owner', KEY)
    await db.query(`insert into public.stats_rx_groups (hospital_id, name, codes, sort_order) values ($1, '가짜 주사', '{A1}', 1), ($2, '남의 묶음', '{Z9}', 1)`, [hospital('owner'), hospital('signup')])
    await become('anon')
    const got = (await settings()) as Record<string, unknown>
    expect(Object.keys(got).sort()).toEqual(['injection_codes', 'lines', 'pair', 'picks', 'rx_groups', 'stay', 'stock_codes', 'sunap'])
    expect(got.pair).toBe(await uisPairOf(hospital('owner')))
    expect(got.rx_groups).toEqual([expect.objectContaining({ name: '가짜 주사', codes: ['A1'] })])
    expect(got).toMatchObject({ picks: [], lines: [], stay: [], stock_codes: [], sunap: null })
    expect(await read('select last_used_at is not null as used from public.upload_keys')).toEqual([{ used: true }])
  })

  it('AC-18108.6 · AC-18118.8: 정기 주사 설정은 처방 코드만 준다(이름 · 문구 없음). 저장한 적이 없으면 null, 다 지웠으면 빈 목록이고 남의 병원 코드는 섞이지 않는다', async () => {
    await plant('owner', KEY)
    const codesNow = async () => {
      await become('anon')
      return ((await settings()) as Record<string, unknown>).injection_codes
    }
    const put = async (who: Who, items: unknown) => {
      await operator()
      await db.query('insert into public.injection_settings (hospital_id, items) values ($1, $2::jsonb) on conflict (hospital_id) do update set items = excluded.items', [hospital(who), JSON.stringify({ v: 1, items })])
    }
    const shot = (id: string, codes: unknown) => ({ id, enabled: id !== 'off', label: '가짜 주사', codes, words: ['가짜 문구'], times: 3, gapDays: 7, months: 6 })
    await put('signup', [shot('other', [{ code: 'Z9', name: '남의 약' }])])
    expect(await codesNow()).toBeNull()
    await put('owner', [shot('a', [{ code: 'B2', name: '가짜 약' }, { code: 'A1', name: '' }]), shot('off', [{ code: 'A1', name: '' }]), shot('odd', null)])
    expect(await codesNow()).toEqual(['A1', 'B2'])
    await put('owner', [])
    expect(await codesNow()).toEqual([])
  })

  it('AC-18118.8: 두 파일을 다시 돌려도 같고, 안쪽 함수는 아무도 바로 못 부르며, 함수에 병원을 받는 인자가 없다', async () => {
    expect(second).toEqual(first)
    await plant('owner', KEY)
    for (const who of ['anon', 'owner'] as const) {
      await become(who)
      expect(await call('public.uis_key_hospital($1)', [KEY])).toBe('42501')
      expect(await call('public.uis_clinic($1)', [hospital('owner')])).toBe('42501')
    }
    const made = await read(`select proname, pg_get_function_identity_arguments(oid) as a, proconfig from pg_proc where proname in ('uis_key_settings', 'uis_key_save') order by 1`)
    expect(made).toEqual([
      { proname: 'uis_key_save', a: 'p_key text, p_part text, p_rows jsonb', proconfig: ['search_path=""', 'statement_timeout=8s'] },
      { proname: 'uis_key_settings', a: 'p_key text', proconfig: ['search_path=""', 'statement_timeout=8s'] },
    ])
  })
})
