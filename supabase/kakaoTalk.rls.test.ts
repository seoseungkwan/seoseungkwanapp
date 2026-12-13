import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 카톡알림 4차 DB(spec kakao-alimtalk REQ-11327 · AC-11324.6, design.md 3-8): 고른 카톡 채널(kakao_settings.channel_id · channel_name),
// 통과한 솔라피 문구와 이음(kakao_templates.talk), 보낸 종류 ATA, 이은 문구로 시험 줄 차지(kakao_claim_talk).
// kakaoLate.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에 앞 모든 migration → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않는다.
// 사람 · 차트번호 · 병원 · 채널 · 문구 번호는 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261213110000_kakao_talk.sql'
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '칸 · 함수가 없다'로 실패한다
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
// 주석과 함수 몸통($$ … $$)을 뺀 글자(맨 위 문장만 본다)
const TOP = MIGRATION.split('\n')
  .map((line) => line.replace(/--.*$/, ''))
  .join('\n')
  .replace(/\$\$[\s\S]*?\$\$/g, "''")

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
const OP = '00000000-0000-4000-8000-0000000000ff'
const MULTI_ADMIN_SEED = `
  insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}');
  insert into public.admins (user_id) values ('${OP}');
`

const A = '00000000-0000-4000-8000-0000000000a1' // 관리자이자 병원 HA 원장
const B = '00000000-0000-4000-8000-0000000000b1' // 다른 병원 HB 원장(관리자가 보는 의원)
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const EMAIL: Record<string, string> = { [A]: 'a-admin@fake.test', [B]: 'b-clinic@fake.test', [K]: 'desk-a@fake.test' }
const VIEW_KEY = '30000000-0000-4000-8000-000000000001'
const VIEWING = JSON.stringify({ 'x-ssk-view': VIEW_KEY })
const PC = '0123456789abcdef'
const PC2 = 'fedcba9876543210'
const CHANNEL = 'KA01PF_fake-channel'
const SOLAPI = 'KA01TP_fake-template'
const LINK = { channelId: CHANNEL, vars: { 이름: '환자명', 예약일시: '예약일시' }, title: '내원 예정일 안내', sub: null }

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }

let db: PGlite
let TODAY = ''
type Shape = Awaited<ReturnType<typeof shapeOf>>
let before: Shape
let first: Shape
let second: Shape
/** 이 파일을 붙이기 전에 있던 줄(앞)과 두 번 붙인 뒤(뒤) */
type Kept = { settings: Row[]; templates: Row[]; msgs: Row[] }
let was: Kept
let now: Kept

async function operator() {
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}
async function become(user: string, headers: string | null = null) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, email: EMAIL[user] })])
  if (headers !== null) await db.query(`select set_config('request.headers', $1, false)`, [headers])
  await db.exec('set role authenticated')
}
type Actor = 'owner' | 'desk' | 'other' | 'viewer' | 'anon'
const ACTORS: readonly Actor[] = ['owner', 'desk', 'other', 'viewer', 'anon']
async function act(actor: Actor) {
  if (actor === 'anon') {
    await operator()
    await db.exec('set role anon')
  } else if (actor === 'viewer') await become(A, VIEWING)
  else await become({ owner: A, desk: K, other: B }[actor])
}
async function rows(sql: string, params: unknown[] = []) {
  return (await db.query<Row>(sql, params)).rows
}
/** 함수 하나의 답(칸 r) */
const call = async (sql: string, params: unknown[] = []) => (await rows(`select ${sql} as r`, params))[0]?.r as Row | null | undefined
/** 문장 하나의 결과: 'ok <바뀐 줄 수>' 또는 'error <오류 번호>' */
async function outcome(sql: string, params: unknown[] = []) {
  try {
    return `ok ${(await db.query(sql, params)).affectedRows ?? 0}`
  } catch (error) {
    return `error ${(error as { code?: string }).code ?? '?'}`
  }
}
async function seedClinics() {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const user of [A, B, K]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [user, EMAIL[user]])
    if (user === K) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, 'approved')`, [hospitalOf(user), user, EMAIL[user]])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [A])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk-a@fake.test')`, [HA])
  await db.query(`insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)`, [VIEW_KEY, A, HB])
  for (const user of [A, B]) {
    await become(user)
    await rows('select public.kakao_start()')
  }
}
async function setSettings(patch: Row, hospital = HA) {
  await operator()
  const keys = Object.keys(patch)
  await db.query(`update public.kakao_settings set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where hospital_id = $1`, [hospital, ...keys.map((k) => patch[k])])
}
/** 운영자가 그 문구를 잇는다 */
async function link(id: string, hospital = HA, talk: unknown = LINK) {
  await operator()
  await db.query('update public.kakao_templates set solapi_id = $3, talk = $4 where hospital_id = $1 and id = $2', [hospital, id, SOLAPI, JSON.stringify(talk)])
}
/** 시각이 된 대기 줄 하나(5분 전, 한밤에도 오늘) */
async function seedDue(chart: string, template: string, extra: Row = {}) {
  await operator()
  const row: Row = { hospital_id: HA, person: `c:${chart}`, chart, day: TODAY, stage: 'day', template, ...extra }
  const keys = Object.keys(row)
  const [made] = await rows(
    `insert into public.kakao_msgs (${keys.join(', ')}, due_at) values (${keys.map((_, i) => `$${i + 1}`).join(', ')},
       greatest(now() - interval '5 minutes', ((now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul')) returning id`,
    keys.map((k) => row[k]),
  )
  return String(made?.id)
}
async function keptRows(): Promise<Kept> {
  await operator()
  return {
    settings: await rows('select * from public.kakao_settings order by hospital_id'),
    templates: await rows('select * from public.kakao_templates order by hospital_id, id'),
    msgs: await rows('select * from public.kakao_msgs order by id'),
  }
}

async function shapeOf(target: PGlite) {
  await target.exec('reset role; reset request.jwt.claims; reset request.headers')
  const q = async (sql: string) => (await target.query<Row>(sql)).rows
  return {
    columns: await q(
      `select table_name, column_name, data_type, is_nullable, column_default, is_generated from information_schema.columns
       where table_schema = 'public' order by 1, ordinal_position`,
    ),
    constraints: await q(
      `select conrelid::regclass::text as tbl, conname, contype, pg_get_constraintdef(oid) as def from pg_constraint
       where connamespace = 'public'::regnamespace order by 1, 2`,
    ),
    access: await q(
      `select c.relname, c.relrowsecurity, (select array_agg(item::text order by item::text) from unnest(c.relacl) item) as acl,
              (select array_agg(a.attname || ':' || coalesce(a.attacl::text, '') order by a.attnum) from pg_attribute a
                where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns
       from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'S') order by 1`,
    ),
    indexes: await q(`select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' order by 1, 2`),
    policies: await q(`select schemaname, tablename, policyname, cmd, permissive, roles::text[] as roles, qual, with_check from pg_policies order by 1, 2, 3`),
    triggers: await q(`select tgrelid::regclass::text as tbl, tgname, pg_get_triggerdef(oid) as def from pg_trigger where not tgisinternal order by 1, 2`),
    functions: await q(
      `select p.oid::regprocedure::text as fn, pg_get_functiondef(p.oid) as def, p.prosecdef as definer, p.proconfig as config,
              (select array_agg(item::text order by item::text) from unnest(p.proacl) item) as acl
       from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' order by 1`,
    ),
  }
}

beforeAll(async () => {
  db = await PGlite.create()
  TODAY = String((await rows(`select ((now() at time zone 'Asia/Seoul')::date)::text as d`))[0]?.d)
  await db.exec(SUPABASE_MOCK)
  for (const name of CHAIN_NAMES) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(MULTI_ADMIN_SEED)
    await db.exec(read(`./migrations/${name}`))
  }
  // 이 파일 앞까지만 있는 DB에서 이미 쓰던 의원: 문구를 고쳤고, 손으로 적은 솔라피 번호가 하나 있고, 보낸 기록이 있다
  await seedClinics()
  await operator()
  await db.query(`update public.kakao_templates set body = '고친 {환자명}님', solapi_id = 'KA01손으로적음' where hospital_id = $1 and id = 'pre'`, [HA])
  await seedDue('1', 'pre', { state: 'arrived', msg_type: 'LMS', mode: 'me' })
  await seedDue('2', 'pre', { state: 'rec', mode: 'rec' })
  was = await keptRows()
  before = await shapeOf(db)
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  now = await keptRows()
}, 300_000)

afterAll(async () => {
  await db.close()
})

beforeEach(async () => {
  await seedClinics()
}, 60_000)

describe('AC-11327.1 칸 · 두 번 실행 · 있던 줄', SLOW, () => {
  const KEY: Record<keyof Shape, string[]> = {
    columns: ['table_name', 'column_name'],
    constraints: ['tbl', 'conname'],
    access: ['relname'],
    indexes: ['indexname'],
    policies: ['tablename', 'policyname'],
    triggers: ['tbl', 'tgname'],
    functions: ['fn'],
  }
  const changed = (part: keyof Shape) => {
    const key = (row: Row) => KEY[part].map((k) => String(row[k])).join('/')
    const old = new Map(before[part].map((row) => [key(row), JSON.stringify(row)]))
    const next = new Map(first[part].map((row) => [key(row), JSON.stringify(row)]))
    return [...new Set([...old.keys(), ...next.keys()])].filter((k) => old.get(k) !== next.get(k)).sort()
  }

  it('AC-11327.1: 파일이 있고 줄 끝이 LF이며, 표 · 칸 · 줄을 지우거나 예약 탭 표를 건드리는 문장과 글자로 이은 명령이 없다', () => {
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    expect(MIGRATION).not.toMatch(/\bexecute\s+(format|')/i)
    expect(TOP).not.toMatch(/calendar_appts|drop\s+(table|column)|delete\s+from|truncate|\bdo\s+''/i)
  })

  it('AC-11327.1: 두 번 돌려도 그대로고, 바뀌는 것은 새 칸 셋 · 검사 · 함수 넷 · 칸 권한뿐이다(예약 표 · 트리거 · 정책 · 찾아보기 그대로)', () => {
    expect(second).toEqual(first)
    expect(changed('columns')).toEqual(['kakao_settings/channel_id', 'kakao_settings/channel_name', 'kakao_templates/talk'])
    expect(changed('constraints')).toEqual([
      'kakao_msgs/kakao_msgs_msg_type_check',
      'kakao_settings/kakao_settings_channel_id_check',
      'kakao_settings/kakao_settings_channel_name_check',
      'kakao_templates/kakao_templates_talk_pair',
      'kakao_templates/kakao_templates_talk_shape',
    ])
    expect(changed('functions')).toEqual(['kakao_claim(text,boolean)', 'kakao_claim_talk(text,text)', 'kakao_report(uuid,text,boolean,text,text)', 'kakao_settle(uuid)'])
    expect(changed('access')).toEqual(['kakao_settings', 'kakao_templates'])
    for (const part of ['indexes', 'policies', 'triggers'] as const) expect(changed(part), part).toEqual([])
    expect(first.columns.filter((c) => /^(channel_id|channel_name|talk)$/.test(String(c.column_name)) && String(c.table_name).startsWith('kakao_')).map((c) => [c.data_type, c.is_nullable])).toEqual([
      ['text', 'YES'],
      ['text', 'YES'],
      ['jsonb', 'YES'],
    ])
  })

  it('AC-11327.1: 있던 설정 · 문구 · 보낸 기록은 그대로다. 손으로 적은 솔라피 번호만 비운다', () => {
    expect(was.templates.filter((t) => t.solapi_id !== null)).toHaveLength(1)
    expect(now.settings).toEqual(was.settings.map((s) => ({ ...s, channel_id: null, channel_name: null })))
    expect(now.templates).toEqual(was.templates.map((t) => ({ ...t, solapi_id: null, talk: null })))
    expect(now.msgs).toEqual(was.msgs)
    expect(was.msgs).toHaveLength(2)
  })

  it('AC-11327.1: 이은 뒤에 다시 돌려도 이은 문구 · 고른 채널 · 알림톡 기록이 지워지지 않는다', async () => {
    await link('fu')
    await setSettings({ channel_id: CHANNEL, channel_name: '가짜의원' })
    await seedDue('1', 'fu', { state: 'arrived', msg_type: 'ATA', mode: 'me' })
    const old = await keptRows()
    await db.exec(MIGRATION)
    expect(await keptRows()).toEqual(old)
    expect(old.templates.find((t) => t.hospital_id === HA && t.id === 'fu')).toMatchObject({ solapi_id: SOLAPI, talk: LINK })
  })

  it('AC-11327.1 · AC-11327.3: 고친 세 함수는 앞 글에 필요한 것만 더했고 권한도 그대로다', () => {
    const of = (shape: Shape, name: string) => shape.functions.find((f) => String(f.fn).startsWith(`${name}(`))
    // 도우미가 부르지 않은 줄을 하루 10건에서 빼는 조건(주석 · 줄바꿈은 견주지 않는다)
    const skip = " and (m.code is distinct from 'E-KAKAO-TEMPLATE' or m.msg_type is not null)"
    const flat = (def: unknown) => String(def).replace(/--.*$/gm, '').replace(/\s+/g, ' ')
    for (const [name, changes] of [
      ['kakao_claim', [["jsonb_build_object('body', t.body, 'solapi_id', t.solapi_id, 'talk', t.talk)", "jsonb_build_object('body', t.body)"], [skip, '']]],
      ['kakao_report', [["('SMS', 'LMS', 'ATA')", "('SMS', 'LMS')"]]],
      ['kakao_settle', [[skip, '']]],
    ] as const) {
      let next = flat(of(first, name)?.def)
      for (const [added, old] of changes) {
        expect(next.split(added), `${name} ${added}`).toHaveLength(2)
        next = next.replace(added, old)
      }
      expect(next, name).toBe(flat(of(before, name)?.def))
      expect(of(first, name)?.acl, name).toEqual(of(before, name)?.acl)
    }
  })
})

describe('AC-11327.2 새 칸 권한', SLOW, () => {
  const CHANNEL_SET = `update public.kakao_settings set channel_id = '${CHANNEL}', channel_name = '가짜의원' where hospital_id = '${HA}'`
  const TALK_SET = `update public.kakao_templates set solapi_id = '${SOLAPI}', talk = '${JSON.stringify(LINK)}', body = '{환자명}님' where id = 'fu' and hospital_id = '${HA}'`

  it('AC-11327.2: 채널 · 이음은 원장만 고친다. 데스크 · 다른 병원 · 보는 중은 0줄, anon은 거부다', async () => {
    for (const sql of [CHANNEL_SET, TALK_SET]) {
      const found: Record<string, string> = {}
      for (const actor of [...ACTORS].reverse()) {
        await act(actor)
        found[actor] = await outcome(sql)
      }
      expect(found, sql).toEqual({ owner: 'ok 1', desk: 'ok 0', other: 'ok 0', viewer: 'ok 0', anon: 'error 42501' })
    }
  })

  it('AC-11327.2: 읽기는 원장 · 데스크가 자기 병원만이다. 다른 병원 · 보는 중에는 안 보이고 anon은 거부다', async () => {
    await link('fu')
    await setSettings({ channel_id: CHANNEL, channel_name: '가짜의원' })
    const seen: Record<string, unknown> = {}
    for (const actor of ['owner', 'desk', 'other', 'viewer'] as const) {
      await act(actor)
      seen[actor] = [await rows('select channel_id, channel_name from public.kakao_settings where channel_id is not null'), await rows('select id, solapi_id, talk from public.kakao_templates where talk is not null')]
    }
    const mine = [[{ channel_id: CHANNEL, channel_name: '가짜의원' }], [{ id: 'fu', solapi_id: SOLAPI, talk: LINK }]]
    expect(seen).toEqual({ owner: mine, desk: mine, other: [[], []], viewer: [[], []] })
    await act('anon')
    expect(await outcome('select channel_id from public.kakao_settings')).toBe('error 42501')
    expect(await outcome('select talk from public.kakao_templates')).toBe('error 42501')
  })

  it('AC-11327.2: 새 문구를 이은 채로 넣는 것도 원장만이고, 병원 칸은 DB가 정한다', async () => {
    const insert = (id: string) => outcome('insert into public.kakao_templates (id, name, body, solapi_id, talk, sort) values ($1, $2, $3, $4, $5, 9)', [id, '더한 문구', '{환자명}님', SOLAPI, JSON.stringify(LINK)])
    for (const [actor, want] of [['desk', 'error 42501'], ['viewer', 'error 42501'], ['anon', 'error 42501'], ['owner', 'ok 1']] as const) {
      await act(actor)
      expect(await insert('mine1'), actor).toBe(want)
    }
    await operator()
    expect(await rows(`select hospital_id, builtin from public.kakao_templates where id = 'mine1'`)).toEqual([{ hospital_id: HA, builtin: false }])
  })
})

describe('AC-11324.6 이음 · 채널 모양', SLOW, () => {
  const save = (solapiId: string | null, talk: unknown) => outcome(`update public.kakao_templates set solapi_id = $1, talk = $2 where id = 'fu'`, [solapiId, talk === null ? null : JSON.stringify(talk)])

  it('AC-11324.6: 빈칸 짝 · 채널 · 제목 둘이 맞으면 적히고, 빈칸이 없는 글(빈 짝)도 적힌다. 둘 다 비우면 이음이 풀린다', async () => {
    await act('owner')
    for (const talk of [LINK, { ...LINK, vars: {} }, { ...LINK, title: null, sub: '작은 제목' }, { ...LINK, vars: { 가: '환자명', 나: '병원명', 다: '예약일시', 라: '진료항목', 마: '병원전화' } }]) {
      expect(await save(SOLAPI, talk), JSON.stringify(talk)).toBe('ok 1')
      expect(await rows(`select talk from public.kakao_templates where id = 'fu'`)).toEqual([{ talk }])
    }
    expect(await save(null, null)).toBe('ok 1')
  })

  it('AC-11324.6: 문구 번호와 이음은 함께 있거나 함께 없다', async () => {
    await act('owner')
    expect(await save(SOLAPI, null)).toBe('error 23514')
    expect(await save(null, LINK)).toBe('error 23514')
  })

  it.each<[string, unknown]>([
    ['묶음이 아님', [LINK]],
    ['글', 'x'],
    ['칸이 모자람', { channelId: CHANNEL, vars: {} }],
    ['칸이 더 있음', { ...LINK, phone: '01000000000' }],
    ['채널 번호 꼴', { ...LINK, channelId: 'KA 01' }],
    ['채널 번호 길이', { ...LINK, channelId: 'K'.repeat(65) }],
    ['채널 번호 없음', { ...LINK, channelId: null }],
    ['짝이 목록', { ...LINK, vars: ['환자명'] }],
    ['짝이 우리 칸이 아님', { ...LINK, vars: { 이름: '환자명', 생일: '생년월일' } }],
    ['짝이 글이 아님', { ...LINK, vars: { 이름: 1 } }],
    ['짝이 비었음', { ...LINK, vars: { 이름: null } }],
    ['짝이 목록 값', { ...LINK, vars: { 이름: ['환자명'] } }],
    ['제목이 숫자', { ...LINK, title: 1 }],
    ['작은 제목이 묶음', { ...LINK, sub: {} }],
    ['4,096바이트 넘음', { ...LINK, title: '가'.repeat(1_400) }],
  ])('AC-11324.6: 틀린 모양은 DB가 거절한다 — %s', async (_, talk) => {
    await act('owner')
    expect(await save(SOLAPI, talk)).toBe('error 23514')
  })

  it('AC-11327.1: 채널 번호는 정해 둔 꼴, 이름은 40자까지다. 비울 수 있다', async () => {
    await act('owner')
    const set = (id: string | null, name: string | null) => outcome('update public.kakao_settings set channel_id = $1, channel_name = $2', [id, name])
    for (const [id, name, want] of [
      [CHANNEL, '가'.repeat(40), 'ok 1'],
      [null, null, 'ok 1'],
      [CHANNEL, '가'.repeat(41), 'error 23514'],
      ['', '가짜의원', 'error 23514'],
      ['채널', '가짜의원', 'error 23514'],
      ['K'.repeat(65), '가짜의원', 'error 23514'],
    ] as const) {
      expect(await set(id, name), `${id} ${name}`).toBe(want)
    }
  })
})

describe('AC-11327.3 이은 문구로 시험 줄 차지 · 종류 ATA', SLOW, () => {
  const ready = async (patch: Row = {}) => {
    await link('fu')
    await setSettings({ mode: 'me', pc_tag: PC, ...patch })
  }
  const claimTalk = async (template: string | null, pc: string | null = PC, actor: Actor = 'owner') => {
    await act(actor)
    return call('public.kakao_claim_talk($1, $2)', [pc, template])
  }
  const states = async () => {
    await operator()
    return (await rows('select stage, template, state from public.kakao_msgs where hospital_id = $1 order by created_at, id', [HA])).map((m) => `${String(m.stage)} ${String(m.template)} ${String(m.state)}`)
  }

  it('AC-11327.3: 고른 이은 문구로 이름 · 차트번호 없는 시험 줄을 만들어 바로 차지하고, 글 · 솔라피 문구 번호 · 이음을 함께 준다', async () => {
    await ready()
    const got = await claimTalk('fu')
    expect(got).toMatchObject({ stage: 'test', state: 'going', mode: 'me', template: 'fu', chart: null, name: null, day: TODAY, solapi_id: SOLAPI, talk: LINK })
    expect(got?.person).toBe(`t:${String(got?.id).replaceAll('-', '').slice(0, 12)}`)
    expect(got?.body).toContain('{환자명}')
    expect(got).not.toHaveProperty('hospital_id')
    expect(await states()).toEqual(['test fu going'])
  })

  it('AC-11327.3: 이어지지 않은 문구 · 없는 문구 · 다른 병원만 이은 문구 · 틀린 PC 표시는 22023이고 줄이 생기지 않는다', async () => {
    await ready()
    await link('day', HB)
    for (const [template, pc] of [['pre', PC], ['day', PC], ['nothere', PC], [null, PC], ['fu', 'x'], ['fu', null]] as const) {
      await act('owner')
      expect(await outcome('select public.kakao_claim_talk($1, $2)', [pc, template]), `${template} ${pc}`).toBe('error 22023')
    }
    expect(await states()).toEqual([])
  })

  it('AC-11327.3: 원장만 부른다(데스크 · 보는 중 · anon 42501). 함수는 정의자 · search_path 빈 값이고 authenticated만 실행한다', async () => {
    await ready()
    for (const actor of ['desk', 'viewer', 'anon'] as const) {
      await act(actor)
      expect(await outcome('select public.kakao_claim_talk($1, $2)', [PC, 'fu']), actor).toBe('error 42501')
    }
    // 다른 병원 원장에게 '그 문구'는 자기 병원에 없는 이음이다
    await act('other')
    expect(await outcome('select public.kakao_claim_talk($1, $2)', [PC, 'fu'])).toBe('error 22023')
    expect(await states()).toEqual([])
    const made = first.functions.find((f) => f.fn === 'kakao_claim_talk(text,text)')
    expect(made).toMatchObject({ definer: true, config: ['search_path=""'] })
    const acl = (made?.acl as string[]).join(' ')
    expect(acl).toContain('authenticated=X')
    expect(acl).not.toMatch(/anon=|(^| )=X/)
  })

  it.each<[string, Row, string]>([
    ['다른 PC', {}, PC2],
    ['보내는 PC 없음', { pc_tag: null }, PC],
    ['방식 rec', { mode: 'rec' }, PC],
    ['꺼 둠', { enabled: false }, PC],
  ])('AC-11327.3: %s이면 kakao_claim과 같이 null이고 줄이 생기지 않는다', async (_, patch, pc) => {
    await ready(patch)
    expect(await claimTalk('fu', pc)).toBeNull()
    expect(await states()).toEqual([])
  })

  it('AC-11327.3: 하루 10건은 문자 시험과 같은 셈이고, 하루 한도로 멈춘 날에도 null이다', async () => {
    await ready()
    for (let n = 0; n < 10; n++) {
      if (n % 2 === 0) expect(await claimTalk('fu'), String(n)).not.toBeNull()
      else {
        await act('owner')
        expect(await call('public.kakao_claim($1, true)', [PC]), String(n)).not.toBeNull()
      }
    }
    expect(await claimTalk('fu')).toBeNull()
    await act('owner')
    expect(await call('public.kakao_claim($1, true)', [PC])).toBeNull()
    expect(await states()).toHaveLength(10)

    await seedClinics()
    await ready({ paused_day: TODAY })
    expect(await claimTalk('fu')).toBeNull()
  })

  it('AC-11327.3: 카톡만 보내는 열쇠라 보내지 않은 안 이은 문구 줄은 하루 10건에 세지 않는다(시험 카톡과 이은 줄이 그대로 나간다)', async () => {
    await ready()
    for (let n = 0; n < 12; n++) {
      const id = await seedDue(String(100 + n), 'pre')
      await act('desk')
      expect(await call('public.kakao_claim($1, false)', [PC]), String(n)).toMatchObject({ id })
      expect(await call('public.kakao_report($1, $2, false, null, $3)', [id, PC, 'E-KAKAO-TEMPLATE'])).toBe(true)
    }
    const linked = await seedDue('900', 'fu')
    await act('desk')
    expect(await call('public.kakao_claim($1, false)', [PC])).toMatchObject({ id: linked, talk: LINK })
    expect(await claimTalk('fu')).not.toBeNull()
  })

  it('AC-11327.3: 솔라피 문구가 안 맞아 거절된 카톡(종류 ATA)은 도우미처럼 10건에 센다', async () => {
    await ready()
    for (let n = 0; n < 10; n++) {
      const got = await claimTalk('fu')
      await act('owner')
      expect(await call('public.kakao_report($1, $2, false, $3, $4)', [got?.id, PC, 'ATA', 'E-KAKAO-TEMPLATE'])).toBe(true)
    }
    expect(await claimTalk('fu')).toBeNull()
  })

  it('AC-11327.3: kakao_claim도 줄과 함께 솔라피 문구 번호 · 이음을 준다. 안 이은 문구면 둘 다 null이다', async () => {
    await ready()
    const id = await seedDue('1', 'fu')
    await act('desk')
    expect(await call('public.kakao_claim($1, false)', [PC])).toMatchObject({ id, template: 'fu', solapi_id: SOLAPI, talk: LINK })
    const plain = await seedDue('2', 'pre')
    await act('desk')
    expect(await call('public.kakao_claim($1, false)', [PC])).toMatchObject({ id: plain, template: 'pre', solapi_id: null, talk: null })
  })

  it('AC-11327.1: 알림톡 결과(ATA)가 적힌다. 모르는 종류는 여전히 22023이다', async () => {
    await ready()
    const got = await claimTalk('fu')
    await act('owner')
    expect(await outcome('select public.kakao_report($1, $2, true, $3, null)', [got?.id, PC, 'MMS'])).toBe('error 22023')
    expect(await call('public.kakao_report($1, $2, true, $3, null)', [got?.id, PC, 'ATA'])).toBe(true)
    await operator()
    expect(await rows('select state, msg_type, code from public.kakao_msgs where id = $1', [got?.id])).toEqual([{ state: 'arrived', msg_type: 'ATA', code: null }])
    const refused = await claimTalk('fu')
    expect(await call('public.kakao_report($1, $2, false, null, $3)', [refused?.id, PC, 'E-KAKAO-TALK'])).toBe(true)
    await operator()
    expect(await rows('select state, msg_type, code from public.kakao_msgs where id = $1', [refused?.id])).toEqual([{ state: 'fail', msg_type: null, code: 'E-KAKAO-TALK' }])
  })
})
