import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 로그인 없이 첫 열쇠(claim_upload_key) DB 시험 (specs/quiet-upload REQ-18207 · AC-18202.5). quietUpload.rls.test.ts와 같은 방법:
// 진짜 Postgres(PGlite)에 모든 migration을 차례로 넣는다. 실제 Supabase에는 붙지 않고 사람 · 번호 · 숫자는 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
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
const USERS = { owner: uid('a1'), twin: uid('b1'), waiting: uid('c1') } as const
type Who = keyof typeof USERS
const hospital = (who: Who) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const MARK = sha('지어낸 번호 1')
const OTHER_MARK = sha('지어낸 번호 2')
const KEY = '1'.padStart(64, '0')
const KEY2 = '2'.padStart(64, '0')

type Day = { day: string; visits: number | null; new_patients: number | null; total: number | null }
let db: PGlite
let today = ''
const ago = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)
/** n일 전부터 거꾸로 count일. 날마다 다른 지어낸 숫자 */
const days = (count: number, from = 1): Day[] => Array.from({ length: count }, (_, i) => ({ day: ago(from + i), visits: 40 + i, new_patients: 3 + (i % 5), total: 1_000_000 + i * 1_234 }))

const operator = () => db.exec('reset role; reset request.jwt.claims; reset request.headers')
const read = async (sql: string, params: unknown[] = []) => {
  await operator()
  return (await db.query<Record<string, unknown>>(sql, params)).rows
}
/** 함수 답 하나 또는 오류 번호. 늘 로그인 없이(anon) 부른다 */
async function claim(mark: unknown, hash: unknown, rows: unknown): Promise<unknown> {
  await operator()
  await db.exec('set role anon')
  try {
    return (await db.query<{ v: unknown }>('select public.claim_upload_key($1, $2, $3::jsonb) as v', [mark, hash, rows === null ? null : JSON.stringify(rows)])).rows[0]!.v
  } catch (error) {
    return (error as { code?: string }).code
  }
}
async function save(who: Who, rows: Day[]) {
  await operator()
  for (const { day, visits, new_patients, total } of rows)
    await db.query(
      `insert into public.sales_days (hospital_id, day, visits, new_patients, return_visits, total, insurer, noncovered, copay, other_total, cash, card, transfer, receivable_in, unconfirmed, split_unconfirmed)
       values ($1, $2, $3, $4, 0, $5::bigint, $6, $6, $6, $6, $6, $6, $6, $6, $5::bigint is null, false)`,
      [hospital(who), day, visits, new_patients, total, total === null ? null : 0],
    )
}
const bind = async (who: Who, mark: string, lastOk = '2 hours') => {
  await operator()
  await db.query(`insert into public.auto_upload_status (hospital_id, bit_mark, last_ok_at) values ($1, $2, now() - $3::interval)`, [hospital(who), mark, lastOk])
}
const keys = () => read('select hospital_id, kind, key_hash, created_by, revoked_at from public.upload_keys order by created_at')

beforeAll(async () => {
  db = new PGlite()
  await db.exec(MOCK)
  for (const name of ALL) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(`insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}'); insert into public.admins (user_id) values ('${OP}');`)
    await db.exec(readFileSync(fileOf(`./migrations/${name}`), 'utf-8'))
  }
  today = String((await db.query<{ d: string }>(`select (now() at time zone 'Asia/Seoul')::date::text as d`)).rows[0]!.d)
}, 180_000)
afterAll(() => db?.close())
beforeEach(async () => {
  await operator()
  await db.exec('truncate auth.users cascade')
  await db.exec(`do $$ begin if to_regclass('public.upload_key_claims') is not null then truncate public.upload_key_claims; end if; end $$`)
  for (const who of Object.keys(USERS) as Who[]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [USERS[who], `${who}@fake.test`])
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, $4)`, [hospital(who), USERS[who], `${who}@fake.test`, who === 'waiting' ? 'pending' : 'approved'])
  }
})

describe('claim_upload_key', () => {
  it('AC-18207.1: 표시가 같고 지난 날 숫자가 8일 이상 · 70% 이상 맞으면 그 병원의 비트 열쇠로 SHA-256만 적고, 그 열쇠로 올릴 수 있다', async () => {
    await bind('owner', MARK)
    await save('owner', days(20))
    // 20일 가운데 6일이 다르다(70%). 매출이 뒤늦게 바뀐 날은 신환 수로, 신환 셈이 바뀐 날은 매출로 맞는다
    const asked = days(20).map((row, i) => (i < 6 ? { ...row, visits: row.visits! + 1 } : i < 9 ? { ...row, total: row.total! + 500 } : i < 12 ? { ...row, new_patients: 0 } : row))
    expect(await claim(MARK, sha(KEY), asked)).toBe(true)
    expect(await keys()).toEqual([{ hospital_id: hospital('owner'), kind: 'bit', key_hash: sha(KEY), created_by: null, revoked_at: null }])
    await db.exec('set role anon')
    expect((await db.query<{ v: string }>('select through_day as v from public.key_upload_plan($1)', [KEY])).rows).toHaveLength(1)
  })

  it('AC-18207.1: 쉬는 날(둘 다 0명)과 저장된 줄이 없는 날은 견준 날에 들지 않고, 같은 열쇠로 다시 물어도 한 줄이다', async () => {
    await bind('owner', MARK)
    const closed = days(6, 9).map((row) => ({ ...row, visits: 0, new_patients: 0, total: 0 }))
    await save('owner', [...days(8), ...closed])
    const asked = [...days(8), ...closed, ...days(10, 20)]
    expect(await claim(MARK, sha(KEY), asked)).toBe(true)
    expect(await claim(MARK, sha(KEY), asked)).toBe(true)
    expect(await keys()).toHaveLength(1)
  })

  it('AC-18207.2: 숫자가 안 맞음 · 7일뿐 · 70%가 안 됨 · 쉬는 날만 맞음 · 모르는 표시면 거짓이고 열쇠가 없다', async () => {
    await bind('owner', MARK)
    await save('owner', days(30))
    const off = (count: number) => days(20).map((row, i) => (i < count ? { ...row, visits: row.visits! + 1 } : row))
    expect(await claim(MARK, sha(KEY), days(20).map((row) => ({ ...row, total: 1, new_patients: 0 })))).toBe(false)
    expect(await claim(MARK, sha(KEY), days(7))).toBe(false)
    expect(await claim(MARK, sha(KEY), off(7))).toBe(false)
    expect(await claim(MARK, sha(KEY), days(20).map((row) => ({ ...row, visits: null, new_patients: null, total: null })))).toBe(false)
    expect(await claim(OTHER_MARK, sha(KEY), days(20))).toBe(false)
    await read('delete from public.sales_days')
    const closed = days(20).map((row) => ({ ...row, visits: 0, new_patients: 0, total: 0 }))
    await save('owner', closed)
    expect(await claim(MARK, sha(KEY), closed)).toBe(false)
    expect(await keys()).toEqual([])
  })

  it('AC-18207.2: 숨긴 병원과 승인 전 병원은 숫자가 다 맞아도 거짓이다', async () => {
    await bind('owner', MARK)
    await save('owner', days(20))
    await read('insert into public.hidden_hospitals (hospital_id) values ($1)', [hospital('owner')])
    expect(await claim(MARK, sha(KEY), days(20))).toBe(false)
    await bind('waiting', OTHER_MARK)
    await save('waiting', days(20))
    expect(await claim(OTHER_MARK, sha(KEY), days(20))).toBe(false)
    expect(await keys()).toEqual([])
  })

  it('AC-18207.1 AC-18207.2: 어느 쪽이든 내원이 5명 이상인 날만 견준다: 적은 날만 맞으면 거짓이고, 적은 날이 어긋나도 막지 않는다', async () => {
    await bind('owner', MARK)
    const few = days(20).map((row) => ({ ...row, visits: 4 }))
    await save('owner', few)
    expect(await claim(MARK, sha(KEY), few)).toBe(false)
    await read('delete from public.sales_days')
    const mixed = days(20).map((row, i) => (i < 12 ? { ...row, visits: 4 } : { ...row, visits: 5 }))
    await save('owner', mixed)
    expect(await claim(MARK, sha(KEY), mixed.map((row, i) => (i < 12 ? { ...row, visits: 3 } : row)))).toBe(true)
  })

  it('AC-18207.2: 사람이 비트 열쇠를 끊은 적이 있으면 숫자가 다 맞아도 거짓이다. 한도로 끊긴 것과 의사랑 열쇠를 끊은 것은 막지 않는다', async () => {
    await bind('owner', MARK)
    await save('owner', days(20))
    const cut = (kind: string, byHand: boolean) => read('insert into public.upload_keys (hospital_id, kind, key_hash, revoked_at, cut_by_hand) values ($1, $2, $3, now(), $4)', [hospital('owner'), kind, sha(`${kind}${byHand}`), byHand])
    await cut('bit', false)
    await cut('uis', true)
    expect(await claim(MARK, sha(KEY), days(20))).toBe(true)
    await cut('bit', true)
    expect(await claim(MARK, sha(KEY2), days(20))).toBe(false)
    expect(await claim(MARK, sha(KEY), days(20))).toBe(false)
    expect(await read('select 1 from public.upload_keys where key_hash = $1', [sha(KEY2)])).toEqual([])
  })

  it('AC-18207.3: 같은 표시로 하루 20번까지만 듣고 다음 날 다시 센다. 모르는 표시는 적지 않는다', async () => {
    await bind('owner', MARK)
    await save('owner', days(20))
    const wrong = days(20).map((row) => ({ ...row, visits: 1 }))
    for (let i = 0; i < 20; i++) expect(await claim(MARK, sha(KEY), wrong)).toBe(false)
    expect(await claim(MARK, sha(KEY), days(20))).toBe(false)
    expect(await keys()).toEqual([])
    expect(await claim(OTHER_MARK, sha(KEY), days(20))).toBe(false)
    expect(await read('select bit_mark from public.upload_key_claims')).toEqual([{ bit_mark: MARK }])
    await read('update public.upload_key_claims set day = day - 1')
    expect(await claim(MARK, sha(KEY), days(20))).toBe(true)
  })

  it('AC-18207.4: 두 병원 계정이 같은 비트로 올려 왔으면 마지막으로 올린 때가 늦고 숫자가 맞는 병원 하나다', async () => {
    await bind('owner', MARK, '3 days')
    await bind('twin', MARK, '1 hour')
    await save('owner', days(20))
    await save('twin', days(20))
    expect(await claim(MARK, sha(KEY), days(20))).toBe(true)
    expect(await keys()).toMatchObject([{ hospital_id: hospital('twin') }])
    await read('delete from public.sales_days where hospital_id = $1', [hospital('twin')])
    expect(await claim(MARK, sha(KEY2), days(20))).toBe(true)
    expect(await keys()).toMatchObject([{ hospital_id: hospital('twin') }, { hospital_id: hospital('owner') }])
  })

  it('AC-18207.5: 모양이 틀린 표시 · 해시 · 날 줄은 22023이고 센 수도 열쇠도 남지 않는다', async () => {
    await bind('owner', MARK)
    await save('owner', days(31))
    const good = days(20)
    const bad: [unknown, unknown, unknown][] = [
      [null, sha(KEY), good],
      ['12345678', sha(KEY), good],
      [MARK, KEY.slice(1), good],
      [MARK, null, good],
      [MARK, sha(KEY), null],
      [MARK, sha(KEY), []],
      [MARK, sha(KEY), { day: ago(1) }],
      [MARK, sha(KEY), days(32)],
      [MARK, sha(KEY), [...good, good[0]]],
      [MARK, sha(KEY), [...good, { ...good[0]!, day: today }]],
      [MARK, sha(KEY), [...good, { ...good[0]!, day: ago(-1) }]],
      [MARK, sha(KEY), [...good, { ...good[0]!, day: ago(401) }]],
      [MARK, sha(KEY), [...good, { ...good[0]!, day: '2026-02-31' }]],
      [MARK, sha(KEY), [...good, { ...good[0]!, day: 'today' }]],
      [MARK, sha(KEY), [...good, 7]],
      [MARK, sha(KEY), good.map((row) => ({ ...row, visits: '40' }))],
      [MARK, sha(KEY), good.map((row) => ({ ...row, total: 1.5 }))],
      [MARK, sha(KEY), good.map((row) => ({ ...row, total: -1 }))],
      [MARK, sha(KEY), good.map((row) => ({ ...row, total: 1e30 }))],
    ]
    for (const [i, args] of bad.entries()) expect([i, await claim(...args)]).toEqual([i, '22023'])
    expect(await read('select * from public.upload_key_claims')).toEqual([])
    expect(await keys()).toEqual([])
  })

  it('AC-18207.1: 발급 한도(20개)를 함께 쓰고, 센 표는 아무도 바로 읽거나 쓰지 못한다', async () => {
    await bind('owner', MARK)
    await save('owner', days(20))
    for (let i = 0; i < 20; i++) await read(`insert into public.upload_keys (hospital_id, kind, key_hash, created_at) values ($1, 'bit', $2, now() - $3::interval)`, [hospital('owner'), sha(`옛 ${i}`), `${i + 1} days`])
    expect(await claim(MARK, sha(KEY), days(20))).toBe(true)
    const alive = (await keys()).filter((row) => row.revoked_at === null).map((row) => row.key_hash)
    expect(alive).toHaveLength(20)
    expect(alive).toContain(sha(KEY))
    expect(alive).not.toContain(sha('옛 19'))
    for (const role of ['anon', 'authenticated']) {
      await operator()
      await db.exec(`set role ${role}`)
      await expect(db.query('select * from public.upload_key_claims')).rejects.toMatchObject({ code: '42501' })
      await expect(db.query(`insert into public.upload_key_claims (bit_mark, day, tries) values ('${OTHER_MARK}', '${today}', 1)`)).rejects.toMatchObject({ code: '42501' })
    }
    expect(await read(`select relrowsecurity as on from pg_class where oid = 'public.upload_key_claims'::regclass`)).toEqual([{ on: true }])
  })
})
