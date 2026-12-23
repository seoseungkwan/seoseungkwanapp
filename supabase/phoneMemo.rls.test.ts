import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 폰으로 청구메모 넣기 서버 표 · 함수: phone_links(짝) · phone_msgs(잠긴 글) (specs/phone-memo REQ-19101, design.md 7절).
// auditPrep.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite)에서 지금 모든 migration → 이 파일 → 이 파일.
// 실제 Supabase에는 붙지 않는다. 사람 · 메일은 지어낸 것이고, 열쇠는 design.md 2-2 시험 값, 잠긴 글은 아무 뜻 없는 base64다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const FILE_NAME = '20261223100000_phone_memo.sql'
const PATH = fileOf(`./migrations/${FILE_NAME}`)
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
const CHAIN = readdirSync(fileOf('./migrations/')).filter((name) => name.endsWith('.sql') && name < FILE_NAME).sort()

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
const USERS = { owner: uid('a1'), other: uid('b1'), waiting: uid('c1'), desk: uid('d1'), nobody: uid('e1') } as const
type Who = keyof typeof USERS
const hospital = (who: Who) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const VIEW = '30000000-0000-4000-8000-000000000001' // owner(관리자)가 other 의원을 보는 중
const NO_LINK = '20000000-0000-4000-8000-000000000000'

// design.md 2-2 시험 값(P-256 공개 열쇠 raw 65바이트의 base64, 88자)
const PC = 'BBucq/11jWcdzfH7NgjJvNRYU/oVDnJZdsGc8z8m2ot2Bt89gKX1Xg225rW1b6W42ncUgoqJX0hkXDaRsfiLe60='
const PHONE = 'BCAbS4Xn4LEntEdornC0ZYOI9BpzzVuTGyY/WV3yLAh1XqA1VEYKsb1+VbJL6mQoVB0TPQMF/0vQLhcejdxHcRk='
const SIGN = 'BGq3xxVuhrvOcp6uSwI7BUX+yGOEbgLbwwkgLPMNVSfMRxgbEZiAsV004bCnwecw8r746IGHq8Fvna6q6I1YIaI='
// PC 한 번 값(16바이트 base64 24자)과 PC 열쇠 · 한 번 값의 잠금 값(SHA-256 base64 44자) — design.md 2-2 시험 값
const NONCE = 'AAECAwQFBgcICQoLDA0ODw=='
const COMMIT = 'MeOKbG1aSgVx0nFDX6v4NshGh6BArYpAbDurCF4rtI0='
/** design.md 2-2 잠금 값 공식(시험 쪽 셈) */
const commitOf = (key: string, nonce: string) => createHash('sha256').update(`ssk-phone-commit/1\n${key}\n${nonce}`, 'utf8').digest('base64')
const IV = 'AAECAwQFBgcICQoL' // 12바이트
const BODY = 'c2VhbGVkIGJ5dGVz' // 아무 뜻 없는 바이트
const TABLES = "('phone_links', 'phone_msgs')"
const LINK_COLUMNS = {
  created_at: 'timestamp with time zone',
  ended_at: 'timestamp with time zone',
  hospital_id: 'uuid',
  id: 'uuid',
  made_by: 'uuid',
  met_at: 'timestamp with time zone',
  paired_at: 'timestamp with time zone',
  pc_commit: 'text',
  pc_key: 'text',
  pc_nonce: 'text',
  pc_seen: 'timestamp with time zone',
  phone_key: 'text',
  phone_label: 'text',
  phone_seen: 'timestamp with time zone',
  sign_key: 'text',
  state: 'text',
}
const MSG_COLUMNS = { body: 'text', created_at: 'timestamp with time zone', hospital_id: 'uuid', id: 'bigint', iv: 'text', link_id: 'uuid', side: 'text' }
const FUNCTIONS = ['phone_link_join', 'phone_link_off', 'phone_link_on', 'phone_link_open', 'phone_link_reveal', 'phone_msg_send', 'phone_poll']

type Row = Record<string, unknown>
type Poll = { state: string; other_seen: string | null; msgs: { id: number; iv: string; body: string }[] }
let db: PGlite
let current: { who: Who | 'anon' | null; viewing: boolean } = { who: null, viewing: false }

const rows = async (sql: string, params: unknown[] = []) => (await db.query<Row>(sql, params)).rows
const value = async (sql: string, params: unknown[] = []) => (await rows(sql, params))[0]?.v
const tryRun = async (sql: string, params: unknown[] = []) => {
  try {
    await db.query(sql, params)
    return 'ok'
  } catch (error) {
    return `error ${(error as { code?: string }).code}`
  }
}
async function operator() {
  current = { who: null, viewing: false }
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}
async function become(who: Who | 'anon', viewing = false) {
  await operator()
  current = { who, viewing }
  if (who === 'anon') return db.exec('set role anon')
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: USERS[who], email: `${who}@fake.test` })])
  if (viewing) await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-ssk-view': VIEW })])
  await db.exec('set role authenticated')
}
/** 운영자로 읽고(또는 넣고) 앞 사람으로 돌아간다 */
async function peek(sql: string, params: unknown[] = []) {
  const { who, viewing } = current
  await operator()
  const out = await rows(sql, params)
  if (who !== null) await become(who, viewing)
  return out
}
const linkOf = async (id: string) => (await peek('select * from public.phone_links where id = $1', [id]))[0]!
const stateOf = async (id: string) => (await linkOf(id)).state
const msgIds = async (link: string) => (await peek('select id from public.phone_msgs where link_id = $1 order by id', [link])).map((row) => Number(row.id))
const msgCount = async (link: string) => (await msgIds(link)).length
/** 운영자가 그 짝에 글 n개를 바로 넣는다(ago 전에 넣은 것처럼) */
const putMsgs = async (link: string, who: Who, side: string, n: number, ago = '0 minutes') =>
  (
    await peek(
      `insert into public.phone_msgs (link_id, hospital_id, side, iv, body, created_at)
       select $1, $2, $3, $4, $5, now() - $6::interval from generate_series(1, $7::int) returning id`,
      [link, hospital(who), side, IV, BODY, ago, n],
    )
  ).map((row) => Number(row.id))

const open = async (commit = COMMIT) => String(await value('select public.phone_link_open($1) as v', [commit]))
const join = (id: string, label: string | null = '원장님 폰', phone = PHONE, sign = SIGN) =>
  value('select public.phone_link_join($1, $2, $3, $4) as v', [id, phone, sign, label])
const reveal = (id: string, key: string | null = PC, nonce: string | null = NONCE) => value('select public.phone_link_reveal($1, $2, $3) as v', [id, key, nonce])
const turnOn = (id: string) => value('select public.phone_link_on($1) as v', [id])
const turnOff = (id: string) => value('select public.phone_link_off($1) as v', [id])
const send = async (link: string, side: string, body = BODY, iv = IV) => Number(await value('select public.phone_msg_send($1, $2, $3, $4) as v', [link, side, iv, body]))
const trySend = (link: string, side: string, body = BODY, iv = IV) => tryRun('select public.phone_msg_send($1, $2, $3, $4)', [link, side, iv, body])
const poll = async (link: string, side: string, after = 0) => (await value('select public.phone_poll($1, $2, $3) as v', [link, side, after])) as Poll
/** 잠금 값으로 열고 → 폰이 열쇠를 넣고 → PC가 열쇠 · 한 번 값을 드러내고 → PC가 켠 짝 */
async function pair() {
  const id = await open()
  expect(await join(id)).toBe(true)
  expect(await reveal(id)).toBe(true)
  expect(await turnOn(id)).toBe(true)
  return id
}

const shape = async () =>
  [
    await rows(`select table_name, column_name, data_type, is_nullable, column_default, is_identity from information_schema.columns
                 where table_schema = 'public' and table_name in ${TABLES} order by 1, 2`),
    await rows(`select conrelid::regclass::text as tbl, conname, pg_get_constraintdef(oid) as def from pg_constraint
                 where conrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace and relname in ${TABLES}) order by 1, 2`),
    await rows(`select tablename, policyname, cmd, permissive, roles::text[] as roles, qual, with_check from pg_policies where tablename in ${TABLES} order by 1, 2`),
    await rows(`select tablename, indexname, indexdef from pg_indexes where tablename in ${TABLES} order by 1, 2`),
    await rows(`select table_name, grantee, privilege_type from information_schema.role_table_grants where table_name in ${TABLES} order by 1, 2, 3`),
    await rows(`select relname, relrowsecurity from pg_class where relname in ${TABLES} order by 1`),
    await rows(`select p.oid::regprocedure::text as fn, pg_get_functiondef(p.oid) as def, p.proacl::text[] as acl from pg_proc p
                 where p.pronamespace = 'public'::regnamespace and p.proname like 'phone%' order by 1`),
  ].flat()

let first: unknown[] = []
let second: unknown[] = []
let kept: unknown[] = []
beforeAll(async () => {
  db = new PGlite()
  await db.exec(MOCK)
  for (const name of CHAIN) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(`insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}'); insert into public.admins (user_id) values ('${OP}');`)
    await db.exec(readFileSync(fileOf(`./migrations/${name}`), 'utf-8'))
  }
  await db.exec(MIGRATION)
  first = await shape()
  // 파일이 아직 없으면 남길 줄을 넣지 않는다(시험마다 '표 · 함수가 없다'로 실패한다)
  if (MIGRATION !== '') {
    await db.exec(`insert into auth.users (id, email) values ('${uid('99')}', 'x@fake.test'); insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ('${uid('98')}', '${uid('99')}', '가짜의원', '홍길동', 'x@fake.test', 'approved');`)
    await db.query(
      `with l as (insert into public.phone_links (hospital_id, made_by, state, pc_commit, pc_key, pc_nonce, phone_key, sign_key, phone_label, paired_at)
                  values ($1, $2, 'on', $3, $4, $5, $6, $7, '남은 폰', now()) returning id, hospital_id)
       insert into public.phone_msgs (link_id, hospital_id, side, iv, body) select id, hospital_id, 'pc', $8, $9 from l`,
      [uid('98'), uid('99'), COMMIT, PC, NONCE, PHONE, SIGN, IV, BODY],
    )
    await db.exec(MIGRATION)
    kept = await rows('select l.state, l.phone_label, count(m.id)::int as n from public.phone_links l left join public.phone_msgs m on m.link_id = l.id group by 1, 2')
  }
  second = await shape()
}, 180_000)
afterAll(() => db?.close())
beforeEach(async () => {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const who of Object.keys(USERS) as Who[]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [USERS[who], `${who}@fake.test`])
    if (who === 'desk' || who === 'nobody') continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, $4)`, [hospital(who), USERS[who], `${who}@fake.test`, who === 'waiting' ? 'pending' : 'approved'])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [USERS.owner])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk@fake.test')`, [hospital('owner')])
  await db.query('insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)', [VIEW, USERS.owner, hospital('other')])
})

describe('REQ-19101 표 모양', () => {
  it('AC-19101.1 · AC-19101.2: 두 번 넣어도 모양 · 권한 · 자료가 그대로다', () => {
    expect(first.length).toBeGreaterThan(30)
    expect(second).toEqual(first)
    expect(kept).toEqual([{ state: 'on', phone_label: '남은 폰', n: 1 }])
  })

  it('AC-19101.1: phone_links 칸은 정해 둔 것뿐이다', async () => {
    const cols = await rows(`select column_name, data_type from information_schema.columns where table_schema = 'public' and table_name = 'phone_links' order by 1`)
    expect(Object.fromEntries(cols.map((c) => [c.column_name, c.data_type]))).toEqual(LINK_COLUMNS)
    expect([PC, PHONE, SIGN].map((key) => key.length)).toEqual([88, 88, 88])
  })

  it('AC-19101.1: PC 잠금 값은 SHA-256 base64(44자) 모양만, 공개 열쇠는 P-256 base64(88자) 모양만, 폰 이름은 20자까지 받고, 틀린 값으로 열면 앞 짝도 그대로다', async () => {
    await become('owner')
    const id = await open()
    expect(COMMIT).toHaveLength(44)
    expect(commitOf(PC, NONCE)).toBe(COMMIT)
    for (const bad of [COMMIT.slice(0, 43), `${COMMIT.slice(1)}A`, `${COMMIT.slice(0, 42)}==`, `${COMMIT.slice(0, 42)}-=`, `${COMMIT.slice(0, 43)}A`, `${COMMIT} `, PC, NONCE, '']) {
      expect(await tryRun('select public.phone_link_open($1)', [bad]), bad).toBe('error 23514')
    }
    expect(await tryRun('select public.phone_link_open($1)', [null])).toBe('error 23502')
    expect(await stateOf(id)).toBe('wait')
    const tryJoin = (label: string | null, phone = PHONE, sign = SIGN) => tryRun('select public.phone_link_join($1, $2, $3, $4)', [id, phone, sign, label])
    expect(await tryJoin('폰', PHONE.slice(1))).toBe('error 23514')
    expect(await tryJoin('폰', PHONE, `${SIGN.slice(0, 86)}_=`)).toBe('error 23514')
    expect(await tryJoin('가'.repeat(21))).toBe('error 23514')
    expect(await tryJoin('')).toBe('error 23514')
    expect(await tryJoin(null)).toBe('error 23514')
    expect(await linkOf(id)).toMatchObject({ state: 'wait', phone_key: null, sign_key: null, phone_label: null, met_at: null })
    expect(await join(id, '가'.repeat(20))).toBe(true)
  })

  it('AC-19101.1: 상태는 넷뿐이고, wait에는 PC 열쇠 · 한 번 값 · 폰 열쇠 · 이름이 없고, meet에는 폰 열쇠 셋이 꼭 있고 PC 열쇠는 드러낸 뒤에만, on에는 모두 있다', async () => {
    const put = (state: string, pc: string | null, nonce: string | null, phone: string | null, sign: string | null, label: string | null) =>
      tryRun(
        'insert into public.phone_links (hospital_id, made_by, state, pc_commit, pc_key, pc_nonce, phone_key, sign_key, phone_label) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
        [hospital('owner'), USERS.owner, state, COMMIT, pc, nonce, phone, sign, label],
      )
    expect(await put('wait', null, null, null, null, null)).toBe('ok')
    expect(await put('wait', PC, NONCE, null, null, null)).toBe('error 23514')
    expect(await put('wait', null, null, PHONE, null, null)).toBe('error 23514')
    expect(await put('wait', null, null, null, null, '폰')).toBe('error 23514')
    expect(await put('meet', null, null, PHONE, SIGN, '폰')).toBe('ok')
    expect(await put('meet', PC, NONCE, PHONE, SIGN, '폰')).toBe('ok')
    expect(await put('meet', PC, null, PHONE, SIGN, '폰')).toBe('error 23514')
    expect(await put('meet', null, NONCE, PHONE, SIGN, '폰')).toBe('error 23514')
    expect(await put('meet', PC, NONCE, null, SIGN, '폰')).toBe('error 23514')
    expect(await put('on', null, null, PHONE, SIGN, '폰')).toBe('error 23514')
    expect(await put('on', PC, NONCE, PHONE, null, '폰')).toBe('error 23514')
    expect(await put('on', PC, NONCE, PHONE, SIGN, null)).toBe('error 23514')
    expect(await put('on', PC, NONCE, PHONE, SIGN, '폰')).toBe('ok')
    expect(await put('off', null, null, null, null, null)).toBe('ok')
    expect(await put('paired', PC, NONCE, PHONE, SIGN, '폰')).toBe('error 23514')
  })

  it('AC-19101.1: PC 잠금 값은 44자 · PC 공개 열쇠는 88자 · PC 한 번 값은 16바이트 base64(24자) 모양만 받고, 잠금 값은 꼭 있다', async () => {
    const put = (commit: string | null, pc: string | null, nonce: string | null) =>
      tryRun(
        `insert into public.phone_links (hospital_id, made_by, state, pc_commit, pc_key, pc_nonce, phone_key, sign_key, phone_label) values ($1, $2, 'meet', $3, $4, $5, $6, $7, '폰')`,
        [hospital('owner'), USERS.owner, commit, pc, nonce, PHONE, SIGN],
      )
    expect(await put(COMMIT, PC, NONCE)).toBe('ok')
    expect(await put(COMMIT, null, null)).toBe('ok')
    expect(await put(null, null, null)).toBe('error 23502')
    for (const bad of [COMMIT.slice(1), `${COMMIT}=`, PC]) expect(await put(bad, PC, NONCE), bad).toBe('error 23514')
    for (const bad of [PC.slice(1), `A${PC.slice(1)}`, `${PC.slice(0, 86)}_=`]) expect(await put(COMMIT, bad, NONCE), bad).toBe('error 23514')
    for (const bad of [NONCE.slice(1), `${NONCE.slice(0, 22)}=`, `${NONCE.slice(0, 22)}A=`, `${NONCE}A`, `${NONCE.slice(0, 21)}-==`, COMMIT]) {
      expect(await put(COMMIT, PC, bad), bad).toBe('error 23514')
    }
  })

  it('AC-19101.2: phone_msgs 칸은 정해 둔 것뿐이고 평문 칸이 없다', async () => {
    const cols = await rows(`select column_name, data_type, is_identity from information_schema.columns where table_schema = 'public' and table_name = 'phone_msgs' order by 1`)
    expect(Object.fromEntries(cols.map((c) => [c.column_name, c.data_type]))).toEqual(MSG_COLUMNS)
    expect(cols.find((c) => c.column_name === 'id')?.is_identity).toBe('YES')
  })

  it('AC-19101.2: 보낸 쪽 · 잠금 IV(base64 16자) · 잠긴 글(base64, 2,000,000자까지) 모양만 받는다', async () => {
    await become('owner')
    const id = await pair()
    await operator()
    const put = (side: string, iv: string, body: string) =>
      tryRun('insert into public.phone_msgs (link_id, hospital_id, side, iv, body) values ($1, $2, $3, $4, $5)', [id, hospital('owner'), side, iv, body])
    expect(await put('pc', IV, BODY)).toBe('ok')
    expect(await put('phone', 'zZ09+/zZ09+/zZ09', 'QQ==')).toBe('ok')
    expect(await put('phone', IV, 'A'.repeat(2_000_000))).toBe('ok')
    const bad: [string, string, string][] = [
      ['both', IV, BODY],
      ['', IV, BODY],
      ['pc', IV.slice(1), BODY],
      ['pc', `${IV}A`, BODY],
      ['pc', 'AAECAwQFBgcICQo=', BODY],
      ['pc', 'AAECAwQFBgcICQo-', BODY],
      ['pc', IV, ''],
      ['pc', IV, 'abc'],
      ['pc', IV, 'QQ=A'],
      ['pc', IV, '김철수 요통'],
      ['pc', IV, '{"k":"list"}'],
      ['pc', IV, 'A'.repeat(2_000_004)],
    ]
    for (const [side, iv, body] of bad) expect(await put(side, iv, body), `${side} ${iv} ${body.slice(0, 20)}`).toBe('error 23514')
  })

  it('AC-19101.1 · AC-19101.2: 짝이나 병원을 지우면 함께 지워진다', async () => {
    const links = await rows(
      `select c.conrelid::regclass::text as tbl, a.attname::text as col, c.confrelid::regclass::text as ref, c.confdeltype::text as how
         from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
        where c.contype = 'f' and c.conrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace and relname in ${TABLES}) order by 1, 2`,
    )
    expect(links.map((l) => ({ ...l, tbl: String(l.tbl).replace(/^public\./, ''), ref: String(l.ref).replace(/^public\./, '') }))).toEqual([
      { tbl: 'phone_links', col: 'hospital_id', ref: 'hospitals', how: 'c' },
      { tbl: 'phone_msgs', col: 'hospital_id', ref: 'hospitals', how: 'c' },
      { tbl: 'phone_msgs', col: 'link_id', ref: 'phone_links', how: 'c' },
    ])
    await become('owner')
    const a = await pair()
    await send(a, 'pc')
    const b = await pair()
    await send(b, 'phone')
    await become('other')
    const c = await pair()
    await send(c, 'pc')
    await operator()
    await db.query('delete from public.phone_links where id = $1', [a])
    expect([await msgCount(a), await msgCount(b), await msgCount(c)]).toEqual([0, 1, 1])
    await db.query('delete from public.hospitals where id = $1', [hospital('owner')])
    expect((await rows('select id from public.phone_links')).map((row) => row.id)).toEqual([c])
    expect([await msgCount(b), await msgCount(c)]).toEqual([0, 1])
  })
})

describe('REQ-19101 권한', () => {
  it('AC-19101.3: 누구도 두 표를 바로 넣고 고치고 지우지 못하고, phone_msgs는 바로 읽지도 못한다', async () => {
    await become('owner')
    const id = await pair()
    await send(id, 'pc')
    const direct = [
      `insert into public.phone_links (pc_key) values ('${PC}')`,
      `update public.phone_links set state = 'off'`,
      'delete from public.phone_links',
      'select * from public.phone_msgs',
      `insert into public.phone_msgs (link_id, hospital_id, side, iv, body) values ('${id}', '${hospital('owner')}', 'pc', '${IV}', '${BODY}')`,
      `update public.phone_msgs set body = '${BODY}'`,
      'delete from public.phone_msgs',
    ]
    for (const [who, viewing] of [['anon', false], ['owner', false], ['owner', true], ['other', false], ['waiting', false], ['desk', false], ['nobody', false]] as const) {
      await become(who, viewing)
      for (const sql of direct) expect(await tryRun(sql), `${who}${viewing ? '(보는 중)' : ''}: ${sql}`).toBe('error 42501')
    }
    await become('anon')
    expect(await tryRun('select * from public.phone_links')).toBe('error 42501')
    expect(await stateOf(id)).toBe('on')
    expect(await msgCount(id)).toBe(1)
  })

  it('AC-19101.3: 권한은 authenticated의 phone_links 읽기 하나뿐이고 두 표 모두 RLS가 켜져 있다', async () => {
    expect(
      await rows(`select table_name, grantee, privilege_type from information_schema.role_table_grants
                   where table_name in ${TABLES} and grantee in ('PUBLIC', 'anon', 'authenticated') order by 1, 2, 3`),
    ).toEqual([{ table_name: 'phone_links', grantee: 'authenticated', privilege_type: 'SELECT' }])
    expect(
      await value(`select count(*)::int as v from pg_attribute where attrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace and relname in ${TABLES}) and attacl is not null`),
    ).toBe(0)
    expect(
      await rows(`select r.rolname::text as who, has_sequence_privilege(r.rolname, pg_get_serial_sequence('public.phone_msgs', 'id'), 'USAGE, SELECT, UPDATE') as v
                    from pg_roles r where r.rolname in ('anon', 'authenticated') order by 1`),
    ).toEqual([
      { who: 'anon', v: false },
      { who: 'authenticated', v: false },
    ])
    expect(await rows(`select relname::text, relrowsecurity from pg_class where relname in ${TABLES} order by 1`)).toEqual([
      { relname: 'phone_links', relrowsecurity: true },
      { relname: 'phone_msgs', relrowsecurity: true },
    ])
  })

  it('AC-19101.3: phone_links는 승인된 그 병원 원장만 자기 병원 줄을 읽고, 관리자 보는 중에는 한 줄도 없다', async () => {
    await become('owner')
    const mine = await open()
    await become('other')
    const theirs = await open()
    await operator()
    await db.query('insert into public.phone_links (hospital_id, made_by, pc_commit) values ($1, $2, $3)', [hospital('waiting'), USERS.waiting, COMMIT])
    const seen = async () => (await rows('select id from public.phone_links order by id')).map((row) => row.id)
    await become('owner')
    expect(await seen()).toEqual([mine])
    expect((await rows('select pc_commit, pc_key, pc_nonce, state from public.phone_links'))[0]).toEqual({ pc_commit: COMMIT, pc_key: null, pc_nonce: null, state: 'wait' })
    await become('other')
    expect(await seen()).toEqual([theirs])
    await become('owner', true)
    expect(await seen()).toEqual([])
    for (const who of ['waiting', 'desk', 'nobody'] as const) {
      await become(who)
      expect(await seen(), who).toEqual([])
    }
  })

  it.each(['waiting', 'desk', 'nobody', 'anon', 'viewing'] as const)('AC-19101.4: %s이(가) 함수를 부르면 모두 거절(42501)이고 아무것도 바뀌지 않는다', async (who) => {
    await become('owner')
    const on = await pair()
    await send(on, 'phone')
    const wait = await open()
    const links = await peek('select * from public.phone_links order by id')
    const msgs = await peek('select * from public.phone_msgs order by id')
    if (who === 'viewing') await become('owner', true)
    else await become(who)
    const calls: [string, unknown[]][] = [
      ['select public.phone_link_open($1)', [COMMIT]],
      ['select public.phone_link_join($1, $2, $3, $4)', [wait, PHONE, SIGN, '폰']],
      ['select public.phone_link_reveal($1, $2, $3)', [wait, PC, NONCE]],
      ['select public.phone_link_on($1)', [wait]],
      ['select public.phone_link_off($1)', [on]],
      ['select public.phone_msg_send($1, $2, $3, $4)', [on, 'pc', IV, BODY]],
      ['select public.phone_poll($1, $2, $3)', [on, 'pc', 0]],
    ]
    for (const [sql, params] of calls) expect(await tryRun(sql, params), sql).toBe('error 42501')
    expect(await peek('select * from public.phone_links order by id')).toEqual(links)
    expect(await peek('select * from public.phone_msgs order by id')).toEqual(msgs)
  })

  it('AC-19101.4 · AC-19101.11: 함수는 일곱뿐이고(phone_link_reveal 포함) 모두 정의자 권한 · 빈 search_path이며 로그인한 사람만 부른다', async () => {
    const fns = await rows(
      `select p.proname::text as name, p.prosecdef as definer, p.proconfig as config, p.proacl::text[] as acl
         from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'phone%' order by 1`,
    )
    expect(fns.map((fn) => fn.name)).toEqual(FUNCTIONS)
    for (const fn of fns) {
      expect(fn.definer, String(fn.name)).toBe(true)
      expect(fn.config, String(fn.name)).toEqual(['search_path=""'])
      const acl = fn.acl as string[]
      expect(acl.some((item) => item.startsWith('authenticated=X')), String(fn.name)).toBe(true)
      expect(acl.filter((item) => item.startsWith('anon=') || item.startsWith('=')), String(fn.name)).toEqual([])
    }
  })
})

describe('REQ-19101 짝 상태', () => {
  it('AC-19101.5: 원장이 PC 잠금 값으로 열면 그 병원의 wait · meet 줄은 off가 되고 새 wait 줄(PC 열쇠 · 한 번 값은 아직 비어 있음)의 id를 준다. on 줄 · 다른 병원 줄은 그대로다', async () => {
    await become('other')
    const theirs = await open()
    await become('owner')
    const on = await pair()
    const meet = await open()
    expect(await join(meet)).toBe(true)
    const [extra] = await peek('insert into public.phone_links (hospital_id, made_by, pc_commit) values ($1, $2, $3) returning id', [hospital('owner'), USERS.owner, COMMIT])
    const fresh = await open()
    expect(fresh).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(await linkOf(fresh)).toMatchObject({ hospital_id: hospital('owner'), made_by: USERS.owner, state: 'wait', pc_commit: COMMIT, pc_key: null, pc_nonce: null, phone_key: null, ended_at: null })
    expect((await linkOf(fresh)).created_at).toBeInstanceOf(Date)
    for (const id of [meet, String(extra!.id)]) {
      expect(await stateOf(id)).toBe('off')
      expect((await linkOf(id)).ended_at).toBeInstanceOf(Date)
    }
    expect([await stateOf(on), await stateOf(theirs)]).toEqual(['on', 'wait'])
    expect(await rows('select id from public.phone_links where id = $1', [fresh])).toEqual([{ id: fresh }])
  })

  it('AC-19101.5: 열 때 그 병원의 끝난(off) 짝 글을 지운다', async () => {
    await become('owner')
    const old = await pair()
    await send(old, 'pc')
    await send(old, 'phone')
    const live = await pair()
    await send(live, 'pc')
    await become('other')
    const theirs = await pair()
    await send(theirs, 'pc')
    await peek(`update public.phone_links set state = 'off', ended_at = now() where id = any($1::uuid[])`, [[old, theirs]])
    await become('owner')
    await open()
    expect([await msgCount(old), await msgCount(live), await msgCount(theirs)]).toEqual([0, 1, 1])
  })

  it('AC-19101.6: 10분 안의 wait 줄에 폰 열쇠를 넣으면 meet이 되고 참이다', async () => {
    await become('owner')
    const id = await open()
    await peek(`update public.phone_links set created_at = now() - interval '9 minutes 50 seconds' where id = $1`, [id])
    expect(await join(id, '원장님 폰')).toBe(true)
    const row = await linkOf(id)
    expect(row).toMatchObject({ state: 'meet', pc_commit: COMMIT, pc_key: null, pc_nonce: null, phone_key: PHONE, sign_key: SIGN, phone_label: '원장님 폰', paired_at: null })
    expect(row.met_at).toBeInstanceOf(Date)
  })

  it('AC-19101.6: 10분이 지났거나 wait가 아니거나 다른 병원 줄이면 거짓이고 아무것도 바뀌지 않는다', async () => {
    await become('owner')
    const late = await open()
    await peek(`update public.phone_links set created_at = now() - interval '10 minutes 1 second' where id = $1`, [late])
    const lateBefore = await linkOf(late)
    expect(await join(late)).toBe(false)
    expect(await linkOf(late)).toEqual(lateBefore)

    const met = await open()
    expect(await join(met, '첫 폰')).toBe(true)
    const metBefore = await linkOf(met)
    expect(await join(met, '둘째 폰', SIGN, PHONE)).toBe(false)
    expect(await linkOf(met)).toEqual(metBefore)

    const on = await pair()
    const onBefore = await linkOf(on)
    expect(await join(on, '둘째 폰')).toBe(false)
    expect(await linkOf(on)).toEqual(onBefore)

    const off = await open()
    expect(await turnOff(off)).toBe(true)
    expect(await join(off)).toBe(false)
    expect(await linkOf(off)).toMatchObject({ state: 'off', phone_key: null })

    await become('other')
    const theirs = await open()
    const theirsBefore = await linkOf(theirs)
    await become('owner')
    expect(await join(theirs)).toBe(false)
    expect(await linkOf(theirs)).toEqual(theirsBefore)
    expect(await join(NO_LINK)).toBe(false)
  })

  it('AC-19101.7 · AC-19101.11: PC가 열쇠를 드러낸 meet 줄을 on으로 하면 참이고, 드러내기 전이거나 meet가 아니거나 다른 병원 줄이면 거짓이다', async () => {
    await become('owner')
    const id = await open()
    expect(await turnOn(id)).toBe(false)
    expect(await stateOf(id)).toBe('wait')
    expect(await join(id)).toBe(true)
    // PC 열쇠 · 한 번 값을 드러내기 전에는 켜지 않는다
    expect(await turnOn(id)).toBe(false)
    expect(await linkOf(id)).toMatchObject({ state: 'meet', pc_key: null, paired_at: null })
    expect(await reveal(id)).toBe(true)
    expect(await turnOn(id)).toBe(true)
    const row = await linkOf(id)
    expect(row.state).toBe('on')
    expect(row.paired_at).toBeInstanceOf(Date)
    expect(await turnOn(id)).toBe(false)
    expect(await linkOf(id)).toEqual(row)

    await become('other')
    const theirs = await open()
    expect(await join(theirs)).toBe(true)
    expect(await reveal(theirs)).toBe(true)
    await become('owner')
    expect(await turnOn(theirs)).toBe(false)
    expect(await stateOf(theirs)).toBe('meet')
    expect(await turnOn(NO_LINK)).toBe(false)

    const ended = await open()
    expect(await join(ended)).toBe(true)
    expect(await reveal(ended)).toBe(true)
    expect(await turnOff(ended)).toBe(true)
    expect(await turnOn(ended)).toBe(false)
    expect(await stateOf(ended)).toBe('off')
  })

  it('AC-19101.7: 그 병원 on 줄이 5개를 넘으면 가장 오래 전에 짝지은 것부터 off가 된다', async () => {
    await become('other')
    const theirs: string[] = []
    for (let i = 0; i < 5; i++) theirs.push(await pair())
    await become('owner')
    const ids: string[] = []
    for (let i = 0; i < 5; i++) ids.push(await pair())
    // 짝지은 때로 고른다(만든 차례가 아니다): 셋째를 가장 오래된 것으로
    await peek(`update public.phone_links set paired_at = now() - interval '1 day' where id = $1`, [ids[2]])
    ids.push(await pair())
    ids.push(await pair())
    const states: unknown[] = []
    for (const id of ids) states.push(await stateOf(id))
    expect(states).toEqual(['off', 'on', 'off', 'on', 'on', 'on', 'on'])
    for (const id of [ids[0]!, ids[2]!]) expect((await linkOf(id)).ended_at).toBeInstanceOf(Date)
    for (const id of theirs) expect(await stateOf(id)).toBe('on')
  })

  it('AC-19101.8: 어느 상태든 끄면 off가 되고 끝난 때가 적히며 참이다. 다른 병원 · 없는 줄은 거짓이다', async () => {
    await become('owner')
    const wait = await open()
    expect(await turnOff(wait)).toBe(true)
    const meet = await open()
    expect(await join(meet)).toBe(true)
    expect(await turnOff(meet)).toBe(true)
    const on = await pair()
    expect(await turnOff(on)).toBe(true)
    for (const id of [wait, meet, on]) {
      expect(await stateOf(id)).toBe('off')
      expect((await linkOf(id)).ended_at).toBeInstanceOf(Date)
    }
    const endedAt = (await linkOf(on)).ended_at
    expect(await turnOff(on)).toBe(true)
    expect((await linkOf(on)).ended_at).toEqual(endedAt)

    await become('other')
    const theirs = await pair()
    await become('owner')
    expect(await turnOff(theirs)).toBe(false)
    expect(await stateOf(theirs)).toBe('on')
    expect(await turnOff(NO_LINK)).toBe(false)
  })

  it('AC-19101.8: 끝난 짝에는 글을 넣을 수도 읽을 수도 없고, 끈 짝의 글은 곧바로 지운다', async () => {
    await become('owner')
    const id = await pair()
    await send(id, 'phone')
    expect(await turnOff(id)).toBe(true)
    expect(await msgCount(id)).toBe(0)
    expect(await trySend(id, 'pc')).toBe('error 42501')
    expect(await trySend(id, 'phone')).toBe('error 42501')
    await putMsgs(id, 'owner', 'phone', 2)
    expect(await poll(id, 'pc')).toEqual({ state: 'off', other_seen: null, msgs: [] })
    expect(await poll(id, 'phone')).toEqual({ state: 'off', other_seen: null, msgs: [] })
  })
})

describe('REQ-19101 PC 열쇠 드러내기(먼저 잠그기)', () => {
  it('AC-19101.11: meet 짝에 PC 열쇠 · 한 번 값의 잠금 값(design.md 2-2)이 연 때 넣은 잠금 값과 같으면 둘을 넣고 참이다', async () => {
    await become('owner')
    const id = await open()
    expect(await join(id)).toBe(true)
    const before = await linkOf(id)
    expect(await reveal(id, PC, NONCE)).toBe(true)
    expect(await linkOf(id)).toEqual({ ...before, pc_key: PC, pc_nonce: NONCE })
    expect(await linkOf(id)).toMatchObject({ state: 'meet', pc_commit: COMMIT, phone_key: PHONE, sign_key: SIGN })
    // 다른 열쇠 · 한 번 값도 그 잠금 값으로 연 짝이면 받는다(DB가 같은 공식으로 셈한다)
    const OTHER_NONCE = 'AAECAwQFBgcICQoLDA0ODg=='
    const other = await open(commitOf(PHONE, OTHER_NONCE))
    expect(await join(other, '둘째 폰', SIGN, PC)).toBe(true)
    expect(await reveal(other, PHONE, OTHER_NONCE)).toBe(true)
    expect(await linkOf(other)).toMatchObject({ pc_key: PHONE, pc_nonce: OTHER_NONCE })
  })

  it('AC-19101.11: meet이 아니거나 이미 드러냈거나 잠금 값이 다르거나 다른 병원 줄이면 거짓이고 아무것도 바뀌지 않는다', async () => {
    await become('owner')
    const id = await open()
    const waitBefore = await linkOf(id)
    expect(await reveal(id)).toBe(false)
    expect(await linkOf(id)).toEqual(waitBefore)

    expect(await join(id)).toBe(true)
    const meetBefore = await linkOf(id)
    const wrong: [string | null, string | null][] = [
      [PHONE, NONCE],
      [PC, 'AAECAwQFBgcICQoLDA0ODg=='],
      [PC, null],
      [null, NONCE],
      [null, null],
    ]
    for (const [key, nonce] of wrong) expect(await reveal(id, key, nonce), `${key} ${nonce}`).toBe(false)
    expect(await linkOf(id)).toEqual(meetBefore)

    expect(await reveal(id)).toBe(true)
    const shown = await linkOf(id)
    expect(await reveal(id)).toBe(false)
    expect(await linkOf(id)).toEqual(shown)
    expect(await turnOn(id)).toBe(true)
    const onBefore = await linkOf(id)
    expect(await reveal(id)).toBe(false)
    expect(await linkOf(id)).toEqual(onBefore)

    const ended = await open()
    expect(await join(ended)).toBe(true)
    expect(await turnOff(ended)).toBe(true)
    expect(await reveal(ended)).toBe(false)
    expect(await linkOf(ended)).toMatchObject({ state: 'off', pc_key: null, pc_nonce: null })

    await become('other')
    const theirs = await open()
    expect(await join(theirs)).toBe(true)
    const theirsBefore = await linkOf(theirs)
    await become('owner')
    expect(await reveal(theirs)).toBe(false)
    expect(await linkOf(theirs)).toEqual(theirsBefore)
    expect(await reveal(NO_LINK)).toBe(false)
  })

  it('AC-19101.11 · AC-19101.1: 잠금 값이 맞아도 PC 열쇠 · 한 번 값 모양이 틀리면 표 제약이 막는다(23514)', async () => {
    await become('owner')
    const badKey = `${PC.slice(0, 87)}A`
    const id = await open(commitOf(badKey, NONCE))
    expect(await join(id)).toBe(true)
    const before = await linkOf(id)
    expect(await tryRun('select public.phone_link_reveal($1, $2, $3)', [id, badKey, NONCE])).toBe('error 23514')
    expect(await linkOf(id)).toEqual(before)
  })
})

describe('REQ-19101 잠긴 글', () => {
  it('AC-19101.9: on 짝에 글을 넣으면 줄 번호를 주고 그 쪽 마지막 연락을 적는다', async () => {
    await become('owner')
    const id = await pair()
    expect(await linkOf(id)).toMatchObject({ pc_seen: null, phone_seen: null })
    const a = await send(id, 'pc')
    expect(Number.isInteger(a)).toBe(true)
    const afterPc = await linkOf(id)
    expect(afterPc.pc_seen).toBeInstanceOf(Date)
    expect(afterPc.phone_seen).toBeNull()
    const b = await send(id, 'phone', 'A'.repeat(4000))
    expect(b).toBeGreaterThan(a)
    const afterPhone = await linkOf(id)
    expect(afterPhone.phone_seen).toBeInstanceOf(Date)
    expect(afterPhone.pc_seen).toEqual(afterPc.pc_seen)
    const stored = await peek('select id, link_id, hospital_id, side, iv, body from public.phone_msgs where link_id = $1 order by id', [id])
    expect(stored.map((row) => ({ ...row, id: Number(row.id) }))).toEqual([
      { id: a, link_id: id, hospital_id: hospital('owner'), side: 'pc', iv: IV, body: BODY },
      { id: b, link_id: id, hospital_id: hospital('owner'), side: 'phone', iv: IV, body: 'A'.repeat(4000) },
    ])
  })

  it('AC-19101.9: on이 아니거나 다른 병원 짝이면 거절(42501), 쪽 · IV · 글 모양이 틀리면 받지 않는다(23514)', async () => {
    await become('owner')
    const id = await pair()
    const wait = await open()
    expect(await trySend(wait, 'pc')).toBe('error 42501')
    expect(await join(wait)).toBe(true)
    expect(await trySend(wait, 'phone')).toBe('error 42501')
    expect(await trySend(NO_LINK, 'pc')).toBe('error 42501')
    await become('other')
    const theirs = await pair()
    await become('owner')
    expect(await trySend(theirs, 'pc')).toBe('error 42501')
    expect(await trySend(id, 'both')).toBe('error 23514')
    expect(await trySend(id, 'pc', BODY, 'AAECAwQFBgcICQo')).toBe('error 23514')
    expect(await trySend(id, 'pc', '{"k":"list","memo":"요통"}')).toBe('error 23514')
    expect([await msgCount(id), await msgCount(wait), await msgCount(theirs)]).toEqual([0, 0, 0])
    expect(await linkOf(id)).toMatchObject({ pc_seen: null, phone_seen: null })
  })

  it('AC-19101.9: 넣을 때 그 짝의 1시간 지난 글은 DB가 지운다(다른 짝 글은 그대로)', async () => {
    await become('owner')
    const id = await pair()
    const other = await pair()
    const [old1] = await putMsgs(id, 'owner', 'pc', 1, '61 minutes')
    const [old2] = await putMsgs(id, 'owner', 'phone', 1, '2 days')
    const [recent] = await putMsgs(id, 'owner', 'phone', 1, '59 minutes')
    const [otherOld] = await putMsgs(other, 'owner', 'pc', 1, '61 minutes')
    expect([old1, old2, recent, otherOld].every(Number.isInteger)).toBe(true)
    const next = await send(id, 'pc')
    expect(await msgIds(id)).toEqual([recent, next])
    expect(await msgIds(other)).toEqual([otherOld])
  })

  it('AC-19101.9: 1시간 안에 그 짝 글이 300개면 거절(54000)이고, 1시간이 지나면 다시 받는다', async () => {
    await become('owner')
    const id = await pair()
    const other = await pair()
    await putMsgs(id, 'owner', 'phone', 299)
    await send(id, 'pc')
    expect(await msgCount(id)).toBe(300)
    expect(await trySend(id, 'pc')).toBe('error 54000')
    expect(await trySend(id, 'phone')).toBe('error 54000')
    expect(await msgCount(id)).toBe(300)
    expect(Number.isInteger(await send(other, 'pc'))).toBe(true)
    await peek(`update public.phone_msgs set created_at = now() - interval '61 minutes' where link_id = $1`, [id])
    const next = await send(id, 'phone')
    expect(await msgIds(id)).toEqual([next])
  })

  it('AC-19101.10: 내 쪽 마지막 연락을 적고 상태 · 상대 마지막 연락 · 상대가 넣은 그 번호 뒤 글을 차례대로 50개까지 준다', async () => {
    await become('owner')
    const id = await pair()
    await putMsgs(id, 'owner', 'phone', 1, '61 minutes') // 1시간 지난 글은 주지 않는다
    const pcMsg = await send(id, 'pc')
    const phoneMsgs = await putMsgs(id, 'owner', 'phone', 60)
    phoneMsgs.push(await send(id, 'phone'))
    await peek('update public.phone_links set pc_seen = null where id = $1', [id])
    const phoneSeen = (await linkOf(id)).phone_seen

    const firstPage = await poll(id, 'pc', 0)
    expect(firstPage.state).toBe('on')
    expect(firstPage.msgs.map((msg) => msg.id)).toEqual(phoneMsgs.slice(0, 50))
    expect(firstPage.msgs[0]).toEqual({ id: phoneMsgs[0], iv: IV, body: BODY })
    expect(await peek('select phone_seen = $2::timestamptz as v from public.phone_links where id = $1', [id, firstPage.other_seen])).toEqual([{ v: true }])
    const afterPoll = await linkOf(id)
    expect(afterPoll.pc_seen).toBeInstanceOf(Date)
    expect(afterPoll.phone_seen).toEqual(phoneSeen)

    expect((await poll(id, 'pc', firstPage.msgs.at(-1)!.id)).msgs.map((msg) => msg.id)).toEqual(phoneMsgs.slice(50))
    expect((await poll(id, 'pc', phoneMsgs.at(-1)!)).msgs).toEqual([])

    const forPhone = await poll(id, 'phone', 0)
    expect(forPhone.msgs).toEqual([{ id: pcMsg, iv: IV, body: BODY }])
    expect(await peek('select pc_seen = $2::timestamptz as v from public.phone_links where id = $1', [id, forPhone.other_seen])).toEqual([{ v: true }])
    expect((await linkOf(id)).phone_seen).not.toEqual(phoneSeen)
  })

  it('AC-19101.10: on이 아니면 상태와 빈 글 목록만 주고 연락 때를 적지 않는다. 다른 병원 · 없는 짝은 거절이다', async () => {
    await become('owner')
    const id = await open()
    await putMsgs(id, 'owner', 'phone', 1)
    expect(await poll(id, 'pc')).toEqual({ state: 'wait', other_seen: null, msgs: [] })
    expect(await join(id)).toBe(true)
    expect(await poll(id, 'pc')).toEqual({ state: 'meet', other_seen: null, msgs: [] })
    expect(await poll(id, 'phone')).toEqual({ state: 'meet', other_seen: null, msgs: [] })
    expect(await linkOf(id)).toMatchObject({ pc_seen: null, phone_seen: null })
    await become('other')
    const theirs = await pair()
    await become('owner')
    expect(await tryRun('select public.phone_poll($1, $2, $3)', [theirs, 'pc', 0])).toBe('error 42501')
    expect(await tryRun('select public.phone_poll($1, $2, $3)', [NO_LINK, 'pc', 0])).toBe('error 42501')
    expect(await tryRun('select public.phone_poll($1, $2, $3)', [id, 'both', 0])).toBe('error 22023')
    expect(await linkOf(theirs)).toMatchObject({ pc_seen: null, phone_seen: null })
  })

  // 같은 때 phone_link_off가 끝내도 끝난 짝의 글을 주지 않게(fix-round1 K10): 짝 줄을 잠근 채 상태를 보고, 고칠 때도 on일 때만 고친다
  it('AC-19101.10 · AC-19101.8: phone_poll은 짝 줄을 잠그고(for update) 상태를 본 뒤 on일 때만 고치며, 못 고치면 빈 글 목록이다', async () => {
    const [{ def }] = (await peek(`select pg_get_functiondef('public.phone_poll(uuid,text,bigint)'::regprocedure) as def`)) as { def: string }[]
    const body = def.replace(/\s+/g, ' ')
    expect(body).toContain('from public.phone_links l where l.id = p_link and l.hospital_id = v_hospital for update;')
    expect(body).toMatch(/update public\.phone_links l set .+ where l\.id = p_link and l\.state = 'on' returning \* into v_link; if not found then return jsonb_build_object\('state', 'off', 'other_seen', null, 'msgs', '\[\]'::jsonb\); end if;/)
  })
})
