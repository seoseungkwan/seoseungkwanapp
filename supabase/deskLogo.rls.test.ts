import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 데스크 병원 로고 읽기 정책 (spec header-logo REQ-12602, ADR-033 덧붙임). clinicProfile.rls.test.ts와 같은 방법:
// 진짜 Postgres(PGlite)에서 auth → 데스크 → 병원 정보 migration 뒤에 이 파일을 돌린다. 실제 Supabase에는 붙지 않고 메일은 지어낸 것이다
const fileOf = (name: string) => fileURLToPath(new URL(`./migrations/${name}`, import.meta.url))
const CHAIN = [
  '20261028000000_auth.sql',
  '20261030000000_precheck_settings.sql',
  '20261101000100_worklog.sql',
  '20261101000110_worklog_bit_fields.sql',
  '20261105000200_worklog_memo_font.sql',
  '20261105000300_worklog_cash_float.sql',
  '20261105000100_stats_rx_groups.sql',
  '20261112000000_stats_rx_groups_exclude.sql',
  '20261116000000_sunap.sql',
  '20261117010000_calendar.sql',
  '20261118100000_desk_accounts.sql',
  '20261119000000_clinic_profile.sql',
].map((name) => readFileSync(fileOf(name), 'utf-8'))
const PATH = fileOf('20261212120000_desk_logo.sql')
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''

const SUPABASE_MOCK = `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key, email text, last_sign_in_at timestamptz);
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  create schema storage;
  grant usage on schema storage to anon, authenticated;
  create table storage.buckets (id text primary key, name text not null, owner uuid, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text not null, unique (bucket_id, name));
  alter table storage.buckets enable row level security;
  alter table storage.objects enable row level security;
  grant select, insert, update, delete on table storage.buckets, storage.objects to anon, authenticated;
  create function storage.foldername(name text) returns text[] language sql as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  insert into storage.buckets (id, name) values ('other-bucket', 'other-bucket');
`

const id = (n: string) => `00000000-0000-4000-8000-0000000000${n}`
const USERS = {
  ownerA: { id: id('0a'), email: 'a@fake.test', status: 'approved' },
  ownerB: { id: id('0b'), email: 'b@fake.test', status: 'approved' },
  pending: { id: id('0c'), email: 'c@fake.test', status: 'pending' },
  rejected: { id: id('0d'), email: 'd@fake.test', status: 'rejected' },
  nobody: { id: id('0e'), email: 'e@fake.test', status: null },
  deskA: { id: id('d1'), email: 'desk-a@fake.test', status: null },
  deskB: { id: id('d2'), email: 'desk-b@fake.test', status: null },
} as const
type User = keyof typeof USERS
const BUCKET = 'clinic-logos'
const SLOW = { timeout: 120_000 }

let db: PGlite
let hospital: Partial<Record<User, string>> = {}
const rows = async (sql: string, params: unknown[] = []) => (await db.query<Record<string, unknown>>(sql, params)).rows
const operator = () => db.exec('reset role; reset request.jwt.claims')
async function become(user: User | 'anon') {
  await operator()
  if (user === 'anon') return void (await db.exec('set role anon'))
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: USERS[user].id, email: USERS[user].email })])
  await db.exec('set role authenticated')
}
const fileFor = (owner: User, name = 'logo.png') => `${hospital[owner]}/${name}`
const seen = async () => (await rows(`select bucket_id || ':' || name as file from storage.objects order by 1`)).map((r) => r.file)
const policies = () => rows(`select policyname, cmd, permissive, roles::text as roles, qual, with_check from pg_policies where schemaname = 'storage' and tablename = 'objects' order by policyname`)

let before: Awaited<ReturnType<typeof policies>>

beforeAll(async () => {
  db = await PGlite.create()
  await db.exec(SUPABASE_MOCK)
  for (const sql of CHAIN) await db.exec(sql)
  before = await policies()
  await db.exec(MIGRATION)
}, 180_000)
afterAll(() => db.close())

beforeEach(async () => {
  await operator()
  await db.exec('truncate auth.users cascade; truncate storage.objects')
  hospital = {}
  for (const [user, { id: uid, email, status }] of Object.entries(USERS)) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [uid, email])
    if (status === null) continue
    const [row] = await rows(`insert into public.hospitals (owner_id, name, applicant_name, email, status) values ($1, '가짜병원', '홍길동', $2, $3) returning id`, [uid, email, status])
    hospital[user as User] = row.id as string
  }
  await db.query('insert into public.hospital_members (hospital_id, email) values ($1, $2), ($3, $4)', [hospital.ownerA, USERS.deskA.email, hospital.ownerB, USERS.deskB.email])
  for (const owner of ['ownerA', 'ownerB', 'pending', 'rejected'] as const) await rows('insert into storage.objects (bucket_id, name) values ($1, $2)', [BUCKET, fileFor(owner)])
  await rows(`insert into storage.objects (bucket_id, name) values ('other-bucket', $1)`, [fileFor('ownerA')])
})

describe('AC-12602.1 데스크는 자기 병원 로고만 읽는다', SLOW, () => {
  it.each([
    ['deskA', 'ownerA'],
    ['deskB', 'ownerB'],
  ] as const)('AC-12602.1: %s는 %s 병원 폴더의 clinic-logos 파일만 보인다(다른 병원 · 다른 바구니는 안 보임)', async (desk, owner) => {
    await become(desk)
    expect(await seen()).toEqual([`${BUCKET}:${fileFor(owner)}`])
  })

  it('AC-12602.1: 데스크는 올리기 거부 · 고치기 0줄 · 지우기 0줄이다(로고 이름이 병원 정보에 적혀 있어도)', async () => {
    await rows(`insert into public.clinic_profiles (hospital_id, hours, logo_path) values ($1, '[null,null,null,null,null,null,null]', $2)`, [hospital.ownerA, fileFor('ownerA', 'new.png')])
    await become('deskA')
    await expect(rows('insert into storage.objects (bucket_id, name) values ($1, $2)', [BUCKET, fileFor('ownerA', 'new.png')])).rejects.toThrow(/row-level security/)
    expect(await rows('update storage.objects set name = $1 returning name', [fileFor('ownerA', 'x.png')])).toEqual([])
    expect(await rows('delete from storage.objects returning name')).toEqual([])
  })

  it('AC-12602.1: 병원 승인이 풀리거나 데스크에서 빠지면 그 순간부터 안 보인다', async () => {
    await db.query(`update public.hospitals set status = 'rejected' where id = $1`, [hospital.ownerA])
    await db.query('delete from public.hospital_members where email = $1', [USERS.deskB.email])
    for (const desk of ['deskA', 'deskB'] as const) {
      await become(desk)
      expect(await seen(), desk).toEqual([])
    }
  })
})

describe('AC-12602.2 두 번 실행 · 다른 사람 권한 그대로', SLOW, () => {
  it('AC-12602.2: 더해진 정책은 로그인한 사람의 읽기 하나뿐이고 앞 정책은 글자까지 그대로다. 두 번 돌려도 같다', async () => {
    const once = await policies()
    expect(once.filter((p) => !before.some((b) => b.policyname === p.policyname))).toEqual([
      expect.objectContaining({ policyname: '데스크 병원 로고 읽기', cmd: 'SELECT', permissive: 'PERMISSIVE', roles: '{authenticated}', with_check: null }),
    ])
    expect(once.filter((p) => before.some((b) => b.policyname === p.policyname))).toEqual(before)
    await db.exec(MIGRATION)
    expect(await policies()).toEqual(once)
  })

  it('AC-12602.2: 원장은 자기 로고만, 승인 대기 · 거절 · 병원 없음 · 로그인 안 한 사람은 아무것도 안 보인다', async () => {
    await become('ownerA')
    expect(await seen()).toEqual([`${BUCKET}:${fileFor('ownerA')}`])
    for (const user of ['pending', 'rejected', 'nobody', 'anon'] as const) {
      await become(user)
      expect(await seen(), user).toEqual([])
    }
  })

  it('AC-12602.2: 파일은 정책 하나만 지우고 다시 만든다(표 · 함수 · 권한 문장 없음, 줄 끝 LF)', () => {
    const top = MIGRATION.split('\n')
      .map((line) => line.replace(/--.*$/, ''))
      .join('\n')
    const statements = top.split(';').map((s) => s.trim()).filter(Boolean)
    expect(statements).toHaveLength(2)
    expect(statements[0]).toBe('drop policy if exists "데스크 병원 로고 읽기" on storage.objects')
    expect(statements[1]).toMatch(/^create policy "데스크 병원 로고 읽기" on storage\.objects\s+for select to authenticated/)
    expect(MIGRATION).not.toContain('\r')
  })
})
