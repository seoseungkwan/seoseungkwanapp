import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 카톡알림 DB(spec kakao-alimtalk REQ-11301·11307·11310~11312·11317·11319, design.md 3-2, ADR-075): 표 셋(kakao_settings·kakao_templates·kakao_msgs)의
// 모양·권한·정책, 화면이 부르는 함수 아홉(start·tick·skip·after_save·add_one·resume·link·claim·report), 시각이 된 줄 처리(settle).
// 예약 줄에 붙는 트리거는 kakaoAppts.rls.test.ts가 본다.
// sunapShare.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에 이 파일보다 앞 모든 migration → 이 파일 → 이 파일을 돌린다.
// 실제 Supabase에는 붙지 않는다. DB의 now()는 못 바꾸므로 보낼 때(due_at)를 지금 기준으로 심는다. 사람·차트번호·병원·PC 표시는 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261212100000_kakao_alimtalk.sql'
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '함수·표가 없다'로 실패한다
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

const A = '00000000-0000-4000-8000-0000000000a1' // 관리자, 승인된 병원 HA 원장
const B = '00000000-0000-4000-8000-0000000000b1' // 승인된 다른 병원 HB 원장(관리자가 보는 의원)
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 병원 HC 원장
const R = '00000000-0000-4000-8000-0000000000e1' // 거절된 병원 HR 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크
const E = '00000000-0000-4000-8000-0000000000e9' // 병원 줄도 데스크 줄도 없음
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const STATUS: Record<string, string> = { [A]: 'approved', [B]: 'approved', [C]: 'pending', [R]: 'rejected' }
const EMAIL: Record<string, string> = {
  [A]: 'a-admin@fake.test',
  [B]: 'b-clinic@fake.test',
  [C]: 'c-clinic@fake.test',
  [R]: 'r-clinic@fake.test',
  [K]: 'desk-a@fake.test',
  [E]: 'e-user@fake.test',
}
const VIEW_KEY = '30000000-0000-4000-8000-000000000001'
const VIEWING = JSON.stringify({ 'x-ssk-view': VIEW_KEY })
const PC = '0123456789abcdef'
const PC2 = 'fedcba9876543210'

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }
const NEW_TABLES = ['kakao_msgs', 'kakao_settings', 'kakao_templates'] as const

// 화면이 부르는 함수 아홉: [이름(인자 꼴), 부르는 글, 원장만인가]
const RPCS: [string, string, boolean][] = [
  ['kakao_start()', 'select public.kakao_start() as r', true],
  ['kakao_tick(text)', 'select public.kakao_tick(null) as r', false],
  ['kakao_skip(uuid,boolean)', `select public.kakao_skip('${VIEW_KEY}', true) as r`, false],
  ['kakao_after_save(uuid,boolean,text[])', `select public.kakao_after_save('${VIEW_KEY}', false, '{}') as r`, false],
  ['kakao_add_one(date,text,jsonb)', `select public.kakao_add_one(current_date + 3, 'now', '[{"chart":"1","template":"inj"}]') as r`, false],
  ['kakao_resume()', 'select public.kakao_resume() as r', false],
  ['kakao_link(text)', `select public.kakao_link('${PC}') as r`, true],
  ['kakao_claim(text,boolean)', `select public.kakao_claim('${PC}', false) as r`, false],
  ['kakao_report(uuid,text,boolean,text,text)', `select public.kakao_report('${VIEW_KEY}', '${PC}', true, 'SMS', null) as r`, false],
]

let db: PGlite
let TODAY = ''
type Shape = Awaited<ReturnType<typeof shapeOf>>
let before: Shape
let first: Shape
let second: Shape

function day(offset: number) {
  const d = new Date(`${TODAY}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}

async function operator() {
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}
async function become(user: string, headers: string | null = null) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, email: EMAIL[user] })])
  if (headers !== null) await db.query(`select set_config('request.headers', $1, false)`, [headers])
  await db.exec('set role authenticated')
}
type Actor = 'owner' | 'desk' | 'other' | 'pending' | 'rejected' | 'none' | 'anon' | 'viewer'
const USER_OF: Record<string, string> = { owner: A, desk: K, other: B, pending: C, rejected: R, none: E }
async function act(actor: Actor) {
  if (actor === 'viewer') await become(A, VIEWING)
  else if (actor === 'anon') {
    await operator()
    await db.exec('set role anon')
  } else await become(USER_OF[actor] ?? E)
}

async function rows(sql: string, params: unknown[] = []) {
  return (await db.query<Row>(sql, params)).rows
}
/** 함수 하나의 답(칸 r) */
const call = async (sql: string, params: unknown[] = []) => (await rows(`select ${sql} as r`, params))[0]?.r
/** 문장 하나의 결과: 'ok <바뀐 줄 수>' 또는 'error <오류 번호>' */
async function outcome(run: () => Promise<{ affectedRows?: number }>) {
  try {
    return `ok ${(await run()).affectedRows ?? 0}`
  } catch (error) {
    return `error ${(error as { code?: string }).code ?? '?'}`
  }
}

async function resetData() {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const user of [A, B, C, R, K, E]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [user, EMAIL[user]])
    if (STATUS[user] === undefined) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, $4)`, [
      hospitalOf(user),
      user,
      EMAIL[user],
      STATUS[user],
    ])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [A])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk-a@fake.test')`, [HA])
  await db.query(`insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)`, [VIEW_KEY, A, HB])
}

async function start(user = A) {
  await become(user)
  await call('public.kakao_start()')
}
async function setSettings(patch: Row, hospital = HA) {
  await operator()
  const keys = Object.keys(patch)
  await db.query(`update public.kakao_settings set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where hospital_id = $1`, [
    hospital,
    ...keys.map((k) => patch[k]),
  ])
}
async function settingsOf(hospital = HA) {
  await operator()
  return (await rows('select k.*, k.paused_day::text as paused, k.resumed_day::text as resumed from public.kakao_settings k where hospital_id = $1', [hospital]))[0]
}

/** n분 전에 시각이 된 줄. 한밤에 돌아도 '오늘'의 줄이 되게 오늘 0시보다 이르지 않다 */
const AGO = (minutes: number) => `greatest(now() - interval '${minutes} minutes', ((now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul')`
const YESTERDAY = `(((now() at time zone 'Asia/Seoul')::date - 1) + time '20:00') at time zone 'Asia/Seoul'`

/** 운영자가 카톡 줄 하나를 심는다(due는 SQL 식). 사람은 차트번호로 */
async function seed(chart: string, due: string, extra: Row = {}, hospital = HA) {
  await operator()
  const row: Row = { hospital_id: hospital, person: `c:${chart}`, chart, day: day(1), stage: 'pre', template: 'pre', ...extra }
  const keys = Object.keys(row)
  const [made] = await rows(`insert into public.kakao_msgs (${keys.join(', ')}, due_at) values (${keys.map((_, i) => `$${i + 1}`).join(', ')}, ${due}) returning id`, keys.map((k) => row[k]))
  return String(made?.id)
}
/** 운영자 눈으로 본 그 병원 카톡 줄 상태: '차트 단계 상태/까닭' */
async function states(hospital = HA) {
  await operator()
  return (await rows(`select coalesce(chart, stage) as c, stage, state, why from public.kakao_msgs where hospital_id = $1 order by due_at, person collate "C", stage`, [hospital])).map(
    (m) => `${String(m.c)} ${String(m.stage)} ${String(m.state)}${m.why === null ? '' : `/${String(m.why)}`}`,
  )
}
async function msg(id: string) {
  await operator()
  return (await rows('select m.*, m.done_at = m.due_at as done_at_due, m.day::text as day, m.due_day::text as due_day from public.kakao_msgs m where id = $1', [id]))[0]
}

const apptRow = (extra: Row = {}): Row => ({
  day: day(3),
  start_min: 600,
  len_min: 30,
  name: '가나다',
  chart: '1042',
  staff_id: 's1',
  staff_name: '한치료',
  staff_mark: '한',
  kind_id: 'dosu',
  kind_name: '도수',
  memo: '',
  status: 'auto',
  ...extra,
})
async function addAppt(extra: Row = {}) {
  const row = apptRow(extra)
  const columns = Object.keys(row).join(', ')
  const [made] = await rows(`insert into public.calendar_appts (${columns}) select ${columns} from json_populate_record(null::public.calendar_appts, $1::json) returning id`, [
    JSON.stringify(row),
  ])
  return String(made?.id)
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
const bare = (name: unknown) => String(name).replace(/^public\./, '')
const isNewTable = (name: unknown) => (NEW_TABLES as readonly string[]).includes(bare(name))
const isNewFunction = (fn: unknown) => bare(fn).startsWith('kakao_')

beforeAll(async () => {
  db = await PGlite.create()
  TODAY = String((await rows(`select ((now() at time zone 'Asia/Seoul')::date)::text as d`))[0]?.d)
  await db.exec(SUPABASE_MOCK)
  for (const name of CHAIN_NAMES) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(MULTI_ADMIN_SEED)
    await db.exec(read(`./migrations/${name}`))
  }
  await resetData()
  before = await shapeOf(db)
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  await db.exec(MIGRATION)
  second = await shapeOf(db)
}, 300_000)

afterAll(async () => {
  await db.close()
})

beforeEach(async () => {
  await resetData()
  if (MIGRATION !== '') await start()
}, 60_000)

describe('AC-11319.1 파일 · 두 번 실행 · 표 모양', SLOW, () => {
  it('AC-11319.1: 파일이 있고 줄 끝이 LF이며 머리 주석에 실행·먼저·두 번·관문·명세와 되돌리는 SQL(트리거 셋 지우기)이 있다', () => {
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      ...NEW_TABLES,
      'ADR-075',
      'REQ-11319',
      '운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '두 번 붙여 넣어도 그대로다',
      '이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      'drop trigger if exists kakao_appts_ins on public.calendar_appts;',
      'drop trigger if exists kakao_appts_upd on public.calendar_appts;',
      'drop trigger if exists kakao_appts_del on public.calendar_appts;',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-11319.1: 두 번째 실행 뒤 모양이 첫 실행 뒤와 같고, 앞 표·정책·함수는 그대로이며 예약 표에는 트리거 셋만 더해진다', () => {
    expect(second).toEqual(first)
    const drop = (shape: Shape) => ({
      columns: shape.columns.filter((c) => !isNewTable(c.table_name)),
      constraints: shape.constraints.filter((c) => !isNewTable(c.tbl)),
      access: shape.access.filter((t) => !isNewTable(t.relname)),
      indexes: shape.indexes.filter((i) => !isNewTable(i.tablename)),
      policies: shape.policies.filter((p) => !isNewTable(p.tablename)),
      triggers: shape.triggers.filter((t) => !isNewTable(t.tbl) && !String(t.tgname).startsWith('kakao_appts_')),
      functions: shape.functions.filter((f) => !isNewFunction(f.fn)),
    })
    expect(drop(first)).toEqual(drop(before))
    expect(first.access.filter((t) => isNewTable(t.relname)).map((t) => t.relname)).toEqual([...NEW_TABLES])
    const added = first.triggers.filter((t) => String(t.tgname).startsWith('kakao_appts_'))
    expect(added.map((t) => [bare(t.tbl), t.tgname, String(t.def).replace(/^.* (AFTER .*) ON public\.calendar_appts (.*)$/, '$1 | $2')])).toEqual([
      ['calendar_appts', 'kakao_appts_del', 'AFTER DELETE | REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION kakao_appts_sync()'],
      ['calendar_appts', 'kakao_appts_ins', 'AFTER INSERT | REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kakao_appts_sync()'],
      ['calendar_appts', 'kakao_appts_upd', 'AFTER UPDATE | REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION kakao_appts_sync()'],
    ])
  })

  it('AC-11319.3: 칸은 design.md 3-2 그대로이고 전화·생일·열쇠·원장님 말 칸이 없다', () => {
    const of = (table: string) => first.columns.filter((c) => c.table_name === table).map((c) => `${String(c.column_name)} ${String(c.data_type)}${c.is_nullable === 'YES' ? ' null' : ''}`)
    const TZ = 'timestamp with time zone'
    expect(of('kakao_settings')).toEqual([
      'hospital_id uuid',
      'enabled boolean',
      'mode text',
      'pre_at time without time zone',
      'day_at time without time zone',
      'confirm_default boolean',
      'day_limit integer',
      'kind_map jsonb',
      'pc_tag text null',
      `seen_at ${TZ} null`,
      'paused_day date null',
      'resumed_day date null',
      `plan_failed_at ${TZ} null`,
      `replanned_at ${TZ} null`,
      `created_at ${TZ}`,
    ])
    expect(of('kakao_templates')).toEqual(['hospital_id uuid', 'id text', 'name text', 'body text', 'solapi_id text null', 'builtin boolean', 'sort integer'])
    expect(of('kakao_msgs')).toEqual([
      'id uuid',
      'hospital_id uuid',
      'person text',
      'chart text null',
      'name text null',
      'day date',
      'stage text',
      'start_min smallint null',
      'kinds text null',
      'template text',
      'appt_id uuid null',
      `due_at ${TZ}`,
      'due_day date null',
      'state text',
      'why text null',
      'mode text null',
      'msg_type text null',
      'code text null',
      `claimed_at ${TZ} null`,
      `done_at ${TZ} null`,
      `created_at ${TZ}`,
    ])
    const names = first.columns.filter((c) => isNewTable(c.table_name)).map((c) => String(c.column_name))
    for (const name of names) expect(name).not.toMatch(/(^|_)(phone|tel|mobile|birth|birthday|rrn|jumin|secret|key|memo|note|sex|age)(_|$)/)
    // 찾아보기: 대기·보내는 중 줄의 시각, 기록의 날
    const indexes = first.indexes.filter((i) => i.tablename === 'kakao_msgs').map((i) => String(i.indexdef).replace(/^.* USING /, ''))
    expect(indexes).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^btree \(hospital_id, due_at\) WHERE \(state = ANY \(ARRAY\['wait'::text, 'going'::text\]\)\)$/),
        'btree (hospital_id, due_day DESC)',
        'btree (hospital_id, person, day, stage)',
      ]),
    )
  })

  it.each([
    ['이름 있는 환자 탭 줄', { stage: 'one', name: '가나다' }, '23514'],
    ['이름 있는 시험 줄', { stage: 'test', name: '가나다' }, '23514'],
    ['전화 꼴 차트번호', { chart: '01012345678' }, '23514'],
    ['모르는 단계', { stage: 'later' }, '23514'],
    ['모르는 상태', { state: 'done' }, '23514'],
    ['모르는 까닭', { why: 'because' }, '23514'],
    ['모르는 방식', { mode: 'all' }, '23514'],
    ['모르는 문자 종류', { msg_type: 'ATA' }, '23514'],
    ['틀린 오류 번호', { code: '솔라피 답 글' }, '23514'],
    ['31자 사람 열쇠', { person: `c:${'1'.repeat(29)}` }, '23514'],
    ['101자 종류', { kinds: '가'.repeat(101) }, '23514'],
    ['없는 병원', { hospital_id: VIEW_KEY }, '23503'],
  ])('AC-11319.3: kakao_msgs는 %s을 받지 않는다(운영자가 넣어도)', async (_, extra, code) => {
    await expect(seed('1', 'now()', extra)).rejects.toMatchObject({ code })
  })

  it('AC-11320.4: SQL 글에 알림톡 발송·예약발송·환자에게 보내는 방식 글자가 없다', () => {
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toMatch(/kakaoOptions|scheduledDate|'live'/)
  })
})

describe('AC-11309.5 잠금과 예약 표', SLOW, () => {
  const bodies = [...MIGRATION.matchAll(/create or replace function public\.(kakao_\w+)\([\s\S]*?as \$\$([\s\S]*?)\$\$;/g)].map((m) => [
    String(m[1]),
    String(m[2])
      .split('\n')
      .map((line) => line.replace(/--.*$/, ''))
      .join('\n'),
  ])

  it('AC-11309.5: 예약 탭 표(calendar_*)를 고치거나 잠그는 문장이 없다(맨 끝 트리거 달기만)', () => {
    expect(bodies.length).toBeGreaterThan(15)
    for (const [name, body] of bodies) {
      expect(body, name).not.toMatch(/(update|insert\s+into|delete\s+from|lock\s+table)\s+(only\s+)?public\.calendar_/i)
      for (const statement of String(body).split(';').filter((s) => /calendar_/.test(s))) expect(statement, name).not.toMatch(/for\s+(no\s+key\s+)?(update|share|key\s+share)/i)
    }
    const touching = TOP.split(';').filter((s) => /calendar_/.test(s))
    expect(touching).toHaveLength(3)
    for (const statement of touching) expect(statement).toMatch(/create or replace trigger kakao_appts_(ins|upd|del) after/)
    // 예약 표 잠금을 짧게 쥐도록 트리거 달기가 파일 맨 끝이다
    expect(TOP.slice(TOP.indexOf('create or replace trigger kakao_appts_ins')).replace(/create or replace trigger kakao_appts_[^;]*;/g, '').trim()).toBe('')
  })

  it('AC-11309.5: 카톡 줄을 쓰는 함수는 모두 자기 병원 설정 줄을 먼저 잠근다(엇갈린 잠금이 생기지 않게 차례가 하나)', () => {
    const writers = bodies.filter(([, body]) => /(update|insert\s+into|delete\s+from)\s+public\.kakao_msgs/i.test(String(body)))
    expect(writers.map(([name]) => name).sort()).toEqual([
      'kakao_add_one',
      'kakao_after_save',
      'kakao_claim',
      'kakao_rekey',
      'kakao_replan',
      'kakao_report',
      'kakao_settle',
      'kakao_skip',
    ])
    for (const [name, body] of writers) {
      const write = String(body).search(/(update|insert\s+into|delete\s+from)\s+public\.kakao_msgs/i)
      const gate = String(body).search(/public\.kakao_lock\(|from public\.kakao_settings k where k\.hospital_id = (p|v)_hospital for update/)
      expect(gate, name).toBeGreaterThanOrEqual(0)
      expect(gate, name).toBeLessThan(write)
    }
  })
})

describe('AC-11319.1 권한과 정책', SLOW, () => {
  it.each(NEW_TABLES)('AC-11319.1: %s는 RLS가 켜지고 anon·PUBLIC 권한이 없으며 authenticated 표 권한은 읽기뿐이다', async (table) => {
    const access = first.access.find((t) => t.relname === table)
    expect(access?.relrowsecurity).toBe(true)
    const acl = (access?.acl as string[] | null) ?? []
    expect(acl.filter((item) => item.startsWith('anon=') || item.startsWith('='))).toEqual([])
    expect(acl.filter((item) => item.startsWith('authenticated=')).map((item) => item.replace(/^authenticated=([^/]*)\/.*$/, '$1'))).toEqual(['r'])
    await operator()
    const writable = async (privilege: string) =>
      (
        await rows(
          `select a.attname from pg_attribute a where a.attrelid = ('public.' || $1)::regclass and a.attnum > 0 and not a.attisdropped
              and has_column_privilege('authenticated', a.attrelid, a.attnum, $2) order by a.attnum`,
          [table, privilege],
        )
      ).map((r) => r.attname)
    const want: Record<string, [string[], string[]]> = {
      kakao_settings: [[], ['mode', 'pre_at', 'day_at', 'confirm_default', 'day_limit', 'kind_map']],
      kakao_templates: [
        ['id', 'name', 'body', 'solapi_id', 'sort'],
        ['name', 'body', 'solapi_id', 'sort'],
      ],
      kakao_msgs: [[], []],
    }
    expect([await writable('INSERT'), await writable('UPDATE')]).toEqual(want[table])
    const [none] = await rows(
      `select has_table_privilege('authenticated', 'public.' || $1, 'DELETE') or has_table_privilege('authenticated', 'public.' || $1, 'TRUNCATE')
              or has_any_column_privilege('anon', 'public.' || $1, 'SELECT, INSERT, UPDATE') as any`,
      [table],
    )
    expect(none?.any).toBe(false)
  })

  it('AC-11319.1: 정책은 원장·데스크 읽기, 원장 설정 고치기·문구 넣기·고치기, 보는 중 막기(restrictive)뿐이다', () => {
    const of = (table: string) => first.policies.filter((p) => p.tablename === table).map((p) => `${String(p.permissive)} ${String(p.cmd)}`).sort()
    expect(of('kakao_settings')).toEqual(['PERMISSIVE SELECT', 'PERMISSIVE SELECT', 'PERMISSIVE UPDATE', 'RESTRICTIVE ALL'])
    expect(of('kakao_templates')).toEqual(['PERMISSIVE INSERT', 'PERMISSIVE SELECT', 'PERMISSIVE SELECT', 'PERMISSIVE UPDATE', 'RESTRICTIVE ALL'])
    expect(of('kakao_msgs')).toEqual(['PERMISSIVE SELECT', 'PERMISSIVE SELECT', 'RESTRICTIVE ALL'])
    for (const policy of first.policies.filter((p) => isNewTable(p.tablename))) expect(policy.roles).toEqual(['authenticated'])
  })

  it('AC-11319.1: 읽기는 원장·데스크가 자기 병원만, 대기·거절·병원 없음·보는 중은 0줄, anon은 42501이다', async () => {
    await start(B)
    await seed('1', 'now()')
    await seed('2', 'now()', {}, HB)
    const seen: Record<string, unknown> = {}
    for (const actor of ['owner', 'desk', 'other', 'pending', 'rejected', 'none', 'viewer'] as const) {
      const found: unknown[] = []
      for (const table of NEW_TABLES) {
        await act(actor)
        found.push([...new Set((await rows(`select hospital_id from public.${table}`)).map((r) => r.hospital_id))])
      }
      seen[actor] = found
    }
    const only = (id: string) => [[id], [id], [id]]
    expect(seen).toEqual({ owner: only(HA), desk: only(HA), other: only(HB), pending: [[], [], []], rejected: [[], [], []], none: [[], [], []], viewer: [[], [], []] })
    for (const table of NEW_TABLES) {
      await act('anon')
      expect(await outcome(() => db.query(`select * from public.${table}`)), table).toBe('error 42501')
    }
  })

  it('AC-11319.1: 카톡 줄은 아무도 바로 넣고·고치고·지우지 못한다', async () => {
    const id = await seed('1', 'now()')
    for (const actor of ['owner', 'desk', 'other', 'viewer', 'anon'] as const) {
      for (const sql of [
        `insert into public.kakao_msgs (person, day, stage, template, due_at) values ('c:9', current_date, 'pre', 'pre', now())`,
        `update public.kakao_msgs set state = 'skip' where id = '${id}'`,
        `delete from public.kakao_msgs where id = '${id}'`,
      ]) {
        await act(actor)
        expect(await outcome(() => db.query(sql)), `${actor} ${sql}`).toBe('error 42501')
      }
    }
  })

  it('AC-11319.1: 설정은 원장만 정해 둔 칸을 고치고, 데스크·다른 병원·보는 중은 0줄이며 다른 칸은 42501이다', async () => {
    const edit = `update public.kakao_settings set day_limit = 5 where hospital_id = '${HA}'`
    const found: Record<string, string> = {}
    for (const actor of ['desk', 'other', 'pending', 'viewer', 'owner'] as const) {
      await act(actor)
      found[actor] = await outcome(() => db.query(edit))
    }
    expect(found).toEqual({ desk: 'ok 0', other: 'ok 0', pending: 'ok 0', viewer: 'ok 0', owner: 'ok 1' })
    await act('owner')
    for (const set of [`enabled = false`, `pc_tag = '${PC}'`, 'paused_day = null', 'resumed_day = current_date', 'plan_failed_at = null', `hospital_id = '${HB}'`]) {
      expect(await outcome(() => db.query(`update public.kakao_settings set ${set}`)), set).toBe('error 42501')
    }
    expect(await outcome(() => db.query('insert into public.kakao_settings default values'))).toBe('error 42501')
    expect(await outcome(() => db.query('delete from public.kakao_settings'))).toBe('error 42501')
  })
})

describe('AC-11319.2 함수 권한', SLOW, () => {
  it('AC-11319.2: 정의자 함수는 모두 search_path가 비어 있고, 화면이 부르는 아홉만 authenticated가 부르며 anon·PUBLIC은 하나도 못 부른다', async () => {
    const fns = first.functions.filter((f) => isNewFunction(f.fn))
    expect(fns.length).toBeGreaterThan(15)
    for (const fn of fns) {
      expect(fn.definer, String(fn.fn)).toBe(true)
      expect(fn.config, String(fn.fn)).toEqual(expect.arrayContaining(['search_path=""']))
    }
    await operator()
    const can = async (role: string) =>
      (
        await rows(
          `select p.oid::regprocedure::text as fn from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'kakao\\_%' and has_function_privilege($1, p.oid, 'execute') order by 1`,
          [role],
        )
      ).map((r) => bare(r.fn))
    expect(await can('authenticated')).toEqual(RPCS.map(([fn]) => fn).sort())
    expect(await can('anon')).toEqual([])
  })

  it.each(RPCS)('AC-11319.2: %s는 보는 중·대기·거절·병원 없음이면 42501이다(원장만인 것은 데스크도)', async (_, sql, ownerOnly) => {
    await start(B)
    for (const actor of ['viewer', 'pending', 'rejected', 'none', 'anon'] as const) {
      await act(actor)
      expect(await outcome(() => db.query(sql)), actor).toBe('error 42501')
    }
    await act('desk')
    expect(await outcome(() => db.query(sql))).toMatch(ownerOnly ? /^error 42501$/ : /^(ok \d+|error 22023)$/)
  })

  it.each(RPCS.filter(([fn]) => !/start|tick|claim/.test(fn)))('AC-11301.4: 카톡알림을 안 켠 의원에서 %s는 42501이고 아무 줄도 안 생긴다', async (_, sql) => {
    await act('other')
    expect(await outcome(() => db.query(sql))).toBe('error 42501')
    expect(await states(HB)).toEqual([])
    expect(await settingsOf(HB)).toBeUndefined()
  })
})

describe('AC-11301.4 처음 열기', SLOW, () => {
  it('AC-11301.4: 원장이 처음 열면 설정 줄(방식 rec)·문구 다섯(시안 글 그대로)이 생기고 오늘부터의 예약으로 보낼 줄이 생긴다', async () => {
    await become(B)
    await addAppt()
    await addAppt({ day: day(40), chart: '2000' })
    await addAppt({ day: day(-3), chart: '3000' })
    const made = (await call('public.kakao_start()')) as Row
    expect(made).toMatchObject({ enabled: true, mode: 'rec', pre_at: '20:00:00', day_at: '08:00:00', confirm_default: true, day_limit: 300, kind_map: {}, pc_tag: null, paused_day: null, plan_failed_at: null })
    expect(await states(HB)).toEqual(['1042 pre wait', '1042 day wait', '2000 pre wait', '2000 day wait'])
    const mock = read('../docs/mockups/kakao-alimtalk/index.html')
    // '지난 예정일 안내'(late)는 다음 migration이 더한다(kakaoLate.rls.test.ts)
    const texts = [...mock.matchAll(/\{ id: '(\w+)', name: '([^']+)', when: '[^']+', body: '([^']+)' \}/g)].filter((m) => m[1] !== 'late').map((m, i) => ({
      id: m[1],
      name: m[2],
      body: String(m[3]).replaceAll('\\n', '\n'),
      solapi_id: null,
      builtin: true,
      sort: i,
    }))
    expect(texts).toHaveLength(5)
    expect(await rows('select id, name, body, solapi_id, builtin, sort from public.kakao_templates where hospital_id = $1 order by sort', [HB])).toEqual(texts)
  })

  it('AC-11301.4: 다시 열어도 바꾼 설정·문구가 처음 값으로 돌아가지 않고 줄이 늘지 않는다', async () => {
    await act('owner')
    await addAppt()
    await db.exec(`update public.kakao_settings set mode = 'me', day_limit = 7; update public.kakao_templates set body = '바꾼 글' where id = 'ok'`)
    const again = (await call('public.kakao_start()')) as Row
    expect(again).toMatchObject({ mode: 'me', day_limit: 7 })
    expect(await rows(`select body from public.kakao_templates where id = 'ok'`)).toEqual([{ body: '바꾼 글' }])
    expect(await states()).toEqual(['1042 pre wait', '1042 day wait'])
  })

  it.each(['57014', 'P0001'])('AC-11301.4: 처음 열 때 예약 맞추기가 실패해도(%s, 57014 = 시간 넘김) 설정·문구는 생기고 실패한 때가 남아 다음 tick이 다시 맞춘다', async (code) => {
    await become(B)
    await addAppt()
    await operator()
    await db.exec(`create or replace function public.kakao_replan(p_hospital uuid, p_persons text[], p_days date[]) returns void language plpgsql security definer set search_path = '' as $$
      begin raise exception 'broken on purpose' using errcode = '${code}'; end $$;`)
    try {
      await become(B)
      const made = (await call('public.kakao_start()')) as Row
      expect(made.plan_failed_at).not.toBeNull()
      expect(await rows('select id from public.kakao_templates')).toHaveLength(5)
    } finally {
      await operator()
      await db.exec(MIGRATION)
    }
    await become(B)
    expect(((await call('public.kakao_tick(null)')) as Row).plan_failed_at).toBeNull()
    expect(await states(HB)).toEqual(['1042 pre wait', '1042 day wait'])
  })

  it('AC-11301.4: 앞으로의 예약이 3,000개인 의원도 처음 열기가 사이트 한도(8초) 안에 끝난다', async () => {
    await operator()
    await db.query(
      `insert into public.calendar_appts (hospital_id, day, start_min, len_min, name, chart, staff_id, staff_name, staff_mark, kind_id, kind_name, memo, status)
       select $1, $2::date + 2 + (i % 120), 540 + (i % 20) * 30, 30, '환자' || i, (10000 + i)::text, 's1', '한치료', '한', 'dosu', '도수', '', 'auto' from generate_series(1, 3000) i`,
      [HB, TODAY],
    )
    await become(B)
    const from = performance.now()
    await call('public.kakao_start()')
    const took = performance.now() - from
    expect((await settingsOf(HB))?.plan_failed_at).toBeNull()
    expect(await rows('select count(*)::int as n from public.kakao_msgs')).toEqual([{ n: 6000 }])
    expect(took).toBeLessThan(6_000)
  })

  it('AC-11301.4: 데스크가 먼저 열면 42501이고 설정 줄이 생기지 않으며, tick은 null을 준다', async () => {
    await operator()
    await db.exec('delete from public.kakao_settings')
    await act('desk')
    expect(await outcome(() => db.query('select public.kakao_start()'))).toBe('error 42501')
    await act('desk')
    expect(await call('public.kakao_tick(null)')).toBeNull()
    expect(await settingsOf()).toBeUndefined()
  })

  it('AC-11301.4: 원장이 문구를 더하면 병원 칸은 DB가 정하고, 20개까지만이며, 틀린 모양은 받지 않는다', async () => {
    const add = (id: string, name = '내 문구', body = '안녕하세요') => outcome(() => db.query('insert into public.kakao_templates (id, name, body) values ($1, $2, $3)', [id, name, body]))
    await act('desk')
    expect(await add('mine')).toBe('error 42501')
    await act('viewer')
    expect(await add('mine')).toBe('error 42501')
    await act('owner')
    for (const [id, name, body] of [
      ['Mine', '이름', '글'],
      ['a'.repeat(21), '이름', '글'],
      ['mine', '', '글'],
      ['mine', '   ', '글'],
      ['mine', '가'.repeat(21), '글'],
      ['mine', '이름', ''],
      ['mine', '이름', '가'.repeat(1001)],
    ] as const) {
      expect(await add(id, name, body), `${id}/${name}`).toBe('error 23514')
    }
    for (let i = 6; i <= 20; i++) expect(await add(`mine${i}`), String(i)).toBe('ok 1')
    expect(await add('mine21')).toBe('error 23514')
    expect(await rows(`select hospital_id, builtin from public.kakao_templates where id = 'mine6'`)).toEqual([{ hospital_id: HA, builtin: false }])
    // 있는 문구 고치기는 20개여도 된다
    expect(await outcome(() => db.query(`update public.kakao_templates set name = '새 이름' where id = 'mine6'`))).toBe('ok 1')
  })
})

describe('AC-11307.1 · AC-11307.3 설정 값', SLOW, () => {
  it("AC-11307.1: 방식은 'rec'·'me'만 받는다(환자에게 보내는 방식은 DB에 없다)", async () => {
    await act('owner')
    for (const mode of ['me', 'rec']) expect(await outcome(() => db.query('update public.kakao_settings set mode = $1', [mode])), mode).toBe('ok 1')
    for (const mode of ['li' + 've', 'patient', 'REC', '']) expect(await outcome(() => db.query('update public.kakao_settings set mode = $1', [mode])), mode).toBe('error 23514')
  })

  it('AC-11307.3: 시각은 06:00~22:00, 한도는 1~1,000, 종류 표는 8KB까지의 객체만 받는다', async () => {
    await act('owner')
    const set = (column: string, value: unknown) => outcome(() => db.query(`update public.kakao_settings set ${column} = $1`, [value]))
    for (const column of ['pre_at', 'day_at']) {
      for (const ok of ['06:00', '22:00', '12:34']) expect(await set(column, ok), `${column} ${ok}`).toBe('ok 1')
      for (const bad of ['05:59', '22:01', '00:00']) expect(await set(column, bad), `${column} ${bad}`).toBe('error 23514')
    }
    for (const ok of [1, 1000]) expect(await set('day_limit', ok)).toBe('ok 1')
    for (const bad of [0, 1001, -1]) expect(await set('day_limit', bad)).toBe('error 23514')
    expect(await set('confirm_default', false)).toBe('ok 1')
    expect(await set('kind_map', JSON.stringify({ dosu: { pre: null, day: 'day' } }))).toBe('ok 1')
    for (const bad of ['[]', '"pre"', JSON.stringify({ a: 'x'.repeat(8200) })]) expect(await set('kind_map', bad)).toBe('error 23514')
  })
})

describe('AC-11309.4 · AC-11311.1 kakao_tick', SLOW, () => {
  it('AC-11311.1: 원장·데스크 누가 불러도 설정 줄 JSON을 주고, 보내는 PC면 마지막 소식만 새로 적는다', async () => {
    await setSettings({ pc_tag: PC, seen_at: '2026-01-01T00:00:00Z' })
    await act('desk')
    const other = (await call('public.kakao_tick($1)', [PC2])) as Row
    expect(other.seen_at).toContain('2026-01-01')
    expect(Object.keys(other).sort()).toEqual(first.columns.filter((c) => c.table_name === 'kakao_settings').map((c) => String(c.column_name)).sort())
    await act('owner')
    const mine = (await call('public.kakao_tick($1)', [PC])) as Row
    expect(mine.seen_at).not.toContain('2026-01-01')
    for (const bad of ['', 'xyz', `${PC}0`, PC.toUpperCase()]) {
      await act('owner')
      expect(await outcome(() => db.query('select public.kakao_tick($1)', [bad])), bad).toBe('error 22023')
    }
  })

  it('AC-11309.4: 실패한 때가 있거나 마지막 맞추기가 1시간 넘었으면 앞 14일을 다시 맞추고, 아니면 맞추지 않는다', async () => {
    await act('owner')
    await addAppt({ day: day(14), chart: '14' })
    await addAppt({ day: day(15), chart: '15' })
    const wipe = async (patch: Row) => {
      await operator()
      await db.exec('delete from public.kakao_msgs')
      await setSettings(patch)
      await act('desk')
      await call('public.kakao_tick(null)')
      return states()
    }
    expect(await wipe({ plan_failed_at: null, replanned_at: new Date(Date.now() - 59 * 60_000).toISOString() })).toEqual([])
    expect(await wipe({ plan_failed_at: null, replanned_at: new Date(Date.now() - 61 * 60_000).toISOString() })).toEqual(['14 pre wait', '14 day wait'])
    expect(await wipe({ plan_failed_at: new Date().toISOString(), replanned_at: new Date().toISOString() })).toEqual(['14 pre wait', '14 day wait'])
    const now = await settingsOf()
    expect(now?.plan_failed_at).toBeNull()
    expect(now?.replanned_at).not.toBeNull()
  })

  it('AC-11309.4: 다시 맞추기가 또 실패해도 tick은 던지지 않고 시각이 된 줄은 처리하며 실패한 때를 남긴다', async () => {
    await seed('1', AGO(5))
    await setSettings({ plan_failed_at: '2026-01-01T00:00:00Z' })
    await db.exec(`create or replace function public.kakao_replan(p_hospital uuid, p_persons text[], p_days date[]) returns void language plpgsql security definer set search_path = '' as $$
      begin raise exception 'broken on purpose'; end $$;`)
    try {
      await act('owner')
      const s = (await call('public.kakao_tick(null)')) as Row
      expect(s.plan_failed_at).not.toBeNull()
      expect(await states()).toEqual(['1 pre rec'])
    } finally {
      await operator()
      await db.exec(MIGRATION)
    }
  })

  it('AC-11301.4: 운영자가 꺼 둔 의원(enabled 거짓)은 설정 줄만 주고 시각이 된 줄도 그대로 둔다', async () => {
    await seed('1', AGO(5))
    await setSettings({ enabled: false })
    await act('owner')
    expect(await call('public.kakao_tick(null)')).toMatchObject({ enabled: false })
    expect(await states()).toEqual(['1 pre wait'])
  })
})

describe('AC-11311.1 · AC-11311.2 기록만 남기기와 하루 한도', SLOW, () => {
  const tick = async (actor: Actor = 'owner') => {
    await act(actor)
    return (await call('public.kakao_tick(null)')) as Row
  }

  it("AC-11311.1: 방식 'rec'이면 시각이 된 대기 줄만 기록만(rec)이 되고 때는 보낼 시각이다. 남은 시각·보내지 않기·취소 줄은 그대로다", async () => {
    const due = await seed('1', AGO(5))
    await seed('2', AGO(4), { state: 'skip' })
    await seed('3', AGO(3), { state: 'cancel', why: 'cancel' })
    await seed('4', `now() + interval '1 minute'`)
    await tick('desk')
    expect(await states()).toEqual(['1 pre rec', '2 pre skip', '3 pre cancel/cancel', '4 pre wait'])
    expect(await msg(due)).toMatchObject({ done_at_due: true, mode: 'rec', msg_type: null, code: null, claimed_at: null })
  })

  it('AC-11311.1: 앱을 며칠 안 열었어도 지난 날 줄은 그날 시각의 기록만이 된다', async () => {
    const id = await seed('1', YESTERDAY, { day: day(0) })
    await tick()
    expect(await msg(id)).toMatchObject({ state: 'rec', done_at_due: true, due_day: day(-1) })
  })

  it('AC-11311.2: 그날 끝난 줄이 한도면 멈추고(paused_day) 나머지는 대기로 남으며, 취소·보내지 않기는 세지 않는다', async () => {
    await setSettings({ day_limit: 3 })
    await seed('1', AGO(9), { state: 'fail', done_at: new Date().toISOString() })
    await seed('2', AGO(8), { state: 'cancel' })
    await seed('3', AGO(7), { state: 'skip' })
    for (const [i, chart] of ['4', '5', '6', '7'].entries()) await seed(chart, AGO(6 - i))
    const s = await tick()
    expect(s.paused_day).toBe(TODAY)
    const held = ['1 pre fail', '2 pre cancel', '3 pre skip', '4 pre rec', '5 pre rec', '6 pre wait', '7 pre wait']
    expect(await states()).toEqual(held)
    // 한도를 올려도 사람이 이어서 하기를 누르기 전에는 그대로다
    await setSettings({ day_limit: 100 })
    await tick()
    expect(await states()).toEqual(held)
  })

  it('AC-11311.2: 한도에 딱 맞게 끝나면 멈추지 않는다', async () => {
    await setSettings({ day_limit: 2 })
    await seed('1', AGO(5))
    await seed('2', AGO(4))
    expect((await tick()).paused_day).toBeNull()
    expect(await states()).toEqual(['1 pre rec', '2 pre rec'])
  })

  it('AC-11311.2: kakao_resume이면 그날만 한도 없이 이어지고, 멈추지 않은 날에 미리 눌러도 한도는 그대로다', async () => {
    await setSettings({ day_limit: 1 })
    await act('desk')
    await call('public.kakao_resume()')
    expect((await settingsOf())?.resumed).toBeNull()
    for (const chart of ['1', '2', '3']) await seed(chart, AGO(5))
    await tick()
    expect(await states()).toEqual(['1 pre rec', '2 pre wait', '3 pre wait'])
    await act('desk')
    expect(await call('public.kakao_resume()')).toMatchObject({ paused_day: null, resumed_day: TODAY })
    expect(await states()).toEqual(['1 pre rec', '2 pre rec', '3 pre rec'])
    await seed('4', AGO(0))
    expect((await tick()).paused_day).toBeNull()
    expect(await states()).toHaveLength(4)
    expect((await states()).every((s) => s.endsWith(' rec'))).toBe(true)
  })

  it('AC-11311.2: 확인 없이 날이 지나면 남은 줄은 held이고, 오늘 줄은 새 한도로 이어진다', async () => {
    await setSettings({ day_limit: 2, paused_day: day(-1) })
    await seed('1', YESTERDAY, { day: day(0) })
    await seed('2', AGO(5))
    await tick()
    expect(await states()).toEqual(['1 pre held', '2 pre rec'])
  })

  it('AC-11311.2: 며칠 만에 열어 지난 날 줄이 한도를 넘으면 넘은 줄은 held이고 오늘은 멈추지 않는다', async () => {
    await setSettings({ day_limit: 2 })
    for (const chart of ['1', '2', '3']) await seed(chart, YESTERDAY, { day: day(0) })
    await seed('4', AGO(5))
    expect((await tick()).paused_day).toBeNull()
    expect(await states()).toEqual(['1 pre rec', '2 pre rec', '3 pre held', '4 pre rec'])
  })

  it('AC-11311.2: 다른 병원 줄은 세지도 건드리지도 않는다', async () => {
    await start(B)
    await setSettings({ day_limit: 1 })
    await seed('1', AGO(5), { state: 'rec' }, HB)
    await seed('2', AGO(5), {}, HB)
    await seed('3', AGO(5))
    expect((await tick()).paused_day).toBeNull()
    expect(await states(HA)).toEqual(['3 pre rec'])
    expect(await states(HB)).toEqual(['1 pre rec', '2 pre wait'])
  })
})

describe('AC-11311.3 내 번호로만 보내기에서 시각이 지난 줄', SLOW, () => {
  it("AC-11311.3: 방식 'me'면 tick은 시각이 된 줄을 그대로 두고, 2시간 넘게 지난 줄만 late다", async () => {
    await setSettings({ mode: 'me', pc_tag: PC })
    await seed('1', `now() - interval '121 minutes'`)
    await seed('2', `now() - interval '119 minutes'`)
    await seed('3', AGO(0))
    await act('owner')
    await call('public.kakao_tick(null)')
    expect(await states()).toEqual(['1 pre late', '2 pre wait', '3 pre wait'])
  })

  it('AC-11311.3: 오늘 시험 문자가 10건이면 나머지 시각이 된 줄은 기록만(me-cap)이고 더 차지하지 못한다', async () => {
    await setSettings({ mode: 'me', pc_tag: PC })
    for (let i = 0; i < 10; i++) await seed(String(100 + i), AGO(30), { state: ['arrived', 'sent', 'fail', 'unsure'][i % 4], mode: 'me', claimed_at: new Date().toISOString() })
    const id = await seed('900', AGO(5))
    await seed('901', `now() + interval '1 hour'`)
    await act('desk')
    expect(await call('public.kakao_claim($1, false)', [PC])).toBeNull()
    expect(await msg(id)).toMatchObject({ state: 'rec', why: 'me-cap', done_at_due: true, claimed_at: null })
    expect((await states()).slice(-1)).toEqual(['901 pre wait'])
    await act('owner')
    expect(await call('public.kakao_claim($1, true)', [PC])).toBeNull()
  })

  it('AC-11311.3: 어제 차지한 시험 문자는 오늘 10건에 세지 않는다', async () => {
    await setSettings({ mode: 'me', pc_tag: PC })
    for (let i = 0; i < 10; i++) await seed(String(100 + i), YESTERDAY, { state: 'arrived', mode: 'me', day: day(0), claimed_at: new Date(Date.parse(`${day(-1)}T12:00:00Z`)).toISOString() })
    const id = await seed('900', AGO(5))
    await act('owner')
    expect(await call('public.kakao_claim($1, false)', [PC])).toMatchObject({ id })
  })
})

describe('AC-11312.1 · AC-11312.2 차지하고 결과 적기', SLOW, () => {
  const claim = async (pc = PC, test = false, actor: Actor = 'desk') => {
    await act(actor)
    return (await call('public.kakao_claim($1, $2)', [pc, test])) as Row | null
  }
  const ready = (patch: Row = {}) => setSettings({ mode: 'me', pc_tag: PC, ...patch })

  it('AC-11312.2: 시각이 된 줄 하나를 문구 글과 함께 주고, 두 번째 탭은 null이다. 이른 줄부터 준다', async () => {
    await ready()
    const late = await seed('2', AGO(3), { name: '라마바', start_min: 600, kinds: '도수' })
    const early = await seed('1', AGO(5), { name: '가나다', start_min: 630, kinds: '충격파', template: 'day', stage: 'day', day: day(0) })
    const got = await claim()
    expect(got).toMatchObject({ id: early, chart: '1', name: '가나다', day: day(0), stage: 'day', start_min: 630, kinds: '충격파', template: 'day', state: 'going', mode: 'me' })
    expect(got?.body).toContain('오늘은 내원 예정일입니다.')
    expect(got).not.toHaveProperty('hospital_id')
    expect(await claim()).toMatchObject({ id: late })
    expect(await claim()).toBeNull()
  })

  it.each<[string, Row, string]>([
    ['다른 PC', {}, PC2],
    ['보내는 PC 없음', { pc_tag: null }, PC],
    ['방식 rec', { mode: 'rec' }, PC],
    ['꺼 둠', { enabled: false }, PC],
  ])('AC-11312.1: %s이면 아무 줄도 주지 않는다', async (_, patch, pc) => {
    await ready(patch)
    await seed('1', AGO(5))
    expect(await claim(pc)).toBeNull()
    expect(await claim(pc, true, 'owner')).toBeNull()
    expect((await states()).some((s) => s.includes('going'))).toBe(false)
  })

  it('AC-11312.1: 오늘 멈췄거나 이번 줄로 한도를 넘으면 주지 않고, 시각 전·문구가 없는 줄도 주지 않는다', async () => {
    await ready({ day_limit: 1 })
    await seed('1', AGO(5), { state: 'arrived' })
    await seed('2', AGO(4))
    expect(await claim()).toBeNull()
    expect((await settingsOf())?.paused).toBe(TODAY)
    expect(await claim(PC, true, 'owner')).toBeNull()
    await resetData()
    await start()
    await ready()
    await seed('3', `now() + interval '1 minute'`)
    await seed('4', AGO(5), { template: 'nothere' })
    expect(await claim()).toBeNull()
  })

  it('AC-11312.2: 차지한 뒤 10분 동안 결과가 없으면 unsure가 되고 다시 차지되지 않는다. 늦게 온 결과는 적힌다', async () => {
    await ready()
    const id = await seed('1', AGO(5))
    expect(await claim()).toMatchObject({ id })
    await operator()
    await db.exec(`update public.kakao_msgs set claimed_at = now() - interval '9 minutes'`)
    expect(await claim()).toBeNull()
    expect(await msg(id)).toMatchObject({ state: 'going' })
    await db.exec(`update public.kakao_msgs set claimed_at = now() - interval '11 minutes'`)
    expect(await claim()).toBeNull()
    expect(await msg(id)).toMatchObject({ state: 'unsure' })
    await act('desk')
    expect(await call('public.kakao_report($1, $2, true, $3, null)', [id, PC, 'LMS'])).toBe(true)
    expect(await msg(id)).toMatchObject({ state: 'arrived', msg_type: 'LMS' })
  })

  it.each<[string, unknown[], Row]>([
    ['도착', [true, 'LMS', null], { state: 'arrived', msg_type: 'LMS', code: null }],
    ['보냄(도착 모름)', [false, 'SMS', null], { state: 'sent', msg_type: 'SMS', code: null }],
    ['거절', [false, null, 'E-KAKAO-MONEY'], { state: 'fail', msg_type: null, code: 'E-KAKAO-MONEY' }],
  ])('AC-11312.2: 결과 적기 — %s. 한 번 적힌 결과는 다시 바뀌지 않는다', async (_, args, want) => {
    await ready()
    const id = await seed('1', AGO(5))
    await claim()
    await act('desk')
    expect(await call('public.kakao_report($1, $2, $3, $4, $5)', [id, PC, ...args])).toBe(true)
    const done = await msg(id)
    expect(done).toMatchObject(want)
    expect(done?.done_at).not.toBeNull()
    await act('owner')
    expect(await call('public.kakao_report($1, $2, true, $3, null)', [id, PC, 'SMS'])).toBe(false)
    expect(await msg(id)).toEqual(done)
  })

  it('AC-11312.2: 보내는 중 끊김(E-KAKAO-NET, 갔을 수도 있음)은 실패가 아니라 unsure이고 번호가 남으며, 다시 차지되지 않는다. 나중에 온 결과는 적힌다', async () => {
    await ready()
    const id = await seed('1', AGO(5))
    await claim()
    await act('desk')
    expect(await call('public.kakao_report($1, $2, false, null, $3)', [id, PC, 'E-KAKAO-NET'])).toBe(true)
    const row = await msg(id)
    expect(row).toMatchObject({ state: 'unsure', code: 'E-KAKAO-NET', msg_type: null })
    expect(row?.done_at).not.toBeNull()
    expect(await claim()).toBeNull()
    await act('desk')
    expect(await call('public.kakao_report($1, $2, true, $3, null)', [id, PC, 'SMS'])).toBe(true)
    expect(await msg(id)).toMatchObject({ state: 'arrived', code: null, msg_type: 'SMS' })
  })

  it('AC-11312.2: 문자 종류가 정해진 뒤의 E-KAKAO-NET이나 비슷한 다른 번호는 그대로 실패다', async () => {
    await ready()
    for (const [chart, type, code] of [['1', 'SMS', 'E-KAKAO-NET'], ['2', null, 'E-KAKAO-NETWORK'], ['3', null, 'E-KAKAO-KEY']] as const) {
      const id = await seed(chart, AGO(5))
      expect(await claim()).toMatchObject({ id })
      await act('owner')
      expect(await call('public.kakao_report($1, $2, false, $3, $4)', [id, PC, type, code])).toBe(true)
      expect(await msg(id), code).toMatchObject({ state: 'fail', code })
    }
  })

  it('AC-11312.2: 대기 줄·다른 병원 줄·다른 PC의 결과는 적히지 않고, 틀린 값은 22023이다', async () => {
    await ready()
    await start(B)
    await setSettings({ mode: 'me', pc_tag: PC }, HB)
    const wait = await seed('1', AGO(5))
    const going = await seed('2', AGO(6), { state: 'going', mode: 'me', claimed_at: new Date().toISOString() })
    const report = async (id: string, pc: string, actor: Actor) => {
      await act(actor)
      return call('public.kakao_report($1, $2, true, $3, null)', [id, pc, 'SMS'])
    }
    expect(await report(wait, PC, 'owner')).toBe(false)
    expect(await report(going, PC, 'other')).toBe(false)
    expect(await report(going, PC2, 'owner')).toBe(false)
    expect(await msg(going)).toMatchObject({ state: 'going' })
    for (const args of [
      [null, PC, true, 'SMS', null],
      [going, 'x', true, 'SMS', null],
      [going, PC, true, 'ATA', null],
      [going, PC, false, null, '솔라피가 준 글'],
      [going, PC, null, 'SMS', null],
    ]) {
      await act('owner')
      expect(await outcome(() => db.query('select public.kakao_report($1, $2, $3, $4, $5)', args)), JSON.stringify(args)).toBe('error 22023')
    }
  })

  it('AC-11312.1: [시험 문자 보내기](p_test)는 원장만이고, 이름·차트번호 없는 test 줄을 만들어 바로 차지한다', async () => {
    await ready()
    await seed('1', AGO(5))
    await act('desk')
    expect(await outcome(() => db.query('select public.kakao_claim($1, true)', [PC]))).toBe('error 42501')
    const got = await claim(PC, true, 'owner')
    expect(got).toMatchObject({ stage: 'test', state: 'going', chart: null, name: null, day: TODAY, template: 'pre' })
    expect(got?.person).toBe(`t:${String(got?.id).replaceAll('-', '').slice(0, 12)}`)
    expect(got?.body).toContain('{환자명}')
    expect(await claim(PC, true, 'owner')).not.toMatchObject({ id: got?.id })
    expect((await states()).filter((s) => s.startsWith('test'))).toEqual(['test test going', 'test test going'])
  })

  it('AC-11312.1: PC 표시가 틀리면 22023이다', async () => {
    await ready()
    for (const bad of [null, '', 'xyz', `${PC}0`]) {
      await act('owner')
      expect(await outcome(() => db.query('select public.kakao_claim($1, false)', [bad])), String(bad)).toBe('error 22023')
    }
  })

  it('AC-11308.4: kakao_link는 원장만이고 다른 PC에서 넣으면 그 PC로 옮겨진다. 서버에 남는 것은 무작위 16자리뿐이다', async () => {
    await act('owner')
    expect(await call('public.kakao_link($1)', [PC])).toMatchObject({ pc_tag: PC })
    expect((await settingsOf())?.seen_at).not.toBeNull()
    await act('owner')
    expect(await call('public.kakao_link($1)', [PC2])).toMatchObject({ pc_tag: PC2 })
    for (const bad of [null, '01012345678', `${PC}0`]) {
      await act('owner')
      expect(await outcome(() => db.query('select public.kakao_link($1)', [bad])), String(bad)).toBe('error 22023')
    }
  })
})

describe('AC-11302.5 · AC-11310.4 보내지 않기', SLOW, () => {
  const skip = async (id: string, on: boolean, actor: Actor = 'desk') => {
    await act(actor)
    return call('public.kakao_skip($1, $2)', [id, on])
  }
  const preOf = async () => {
    await operator()
    return String((await rows(`select id from public.kakao_msgs where stage = 'pre'`))[0]?.id)
  }

  it('AC-11310.4: 원장·데스크가 대기 줄을 보내지 않음으로 하고 시각 전이면 되돌린다. 시각이 지나면 되돌려지지 않는다', async () => {
    const id = await seed('1', `now() + interval '1 hour'`, { stage: 'one', template: 'inj' })
    expect(await skip(id, true)).toBe('skip')
    expect((await msg(id))?.done_at).not.toBeNull()
    expect(await skip(id, true, 'owner')).toBe('skip')
    expect(await skip(id, false, 'owner')).toBe('wait')
    expect(await msg(id)).toMatchObject({ state: 'wait', done_at: null })
    await skip(id, true)
    await operator()
    await db.exec(`update public.kakao_msgs set due_at = now() - interval '1 minute'`)
    expect(await skip(id, false)).toBe('skip')
  })

  it('AC-11310.4: 끝난 줄·다른 병원 줄은 바뀌지 않는다', async () => {
    const id = await seed('1', AGO(5), { state: 'rec' })
    expect(await skip(id, true)).toBe('rec')
    expect(await skip(id, false)).toBe('rec')
    const wait = await seed('2', `now() + interval '1 hour'`)
    await start(B)
    expect(await skip(wait, true, 'other')).toBeNull()
    expect(await msg(wait)).toMatchObject({ state: 'wait' })
    await act('owner')
    expect(await outcome(() => db.query('select public.kakao_skip($1, null)', [wait]))).toBe('error 22023')
  })

  it('AC-11310.4: 보내지 않기 한 사이 예약이 바뀌었으면 되돌릴 때 새 시각·종류로 맞추고, 예약이 취소됐으면 대기가 아니라 취소가 된다', async () => {
    await act('owner')
    const appt = await addAppt()
    const id = await preOf()
    await skip(id, true)
    await act('owner')
    await db.query(`update public.calendar_appts set start_min = 900, kind_id = 'shock', kind_name = '충격파' where id = $1`, [appt])
    expect(await msg(id)).toMatchObject({ state: 'skip', start_min: 600 })
    expect(await skip(id, false)).toBe('wait')
    expect(await msg(id)).toMatchObject({ start_min: 900, kinds: '충격파' })
    await skip(id, true)
    await act('owner')
    await db.query(`update public.calendar_appts set status = 'cancel' where id = $1`, [appt])
    expect(await skip(id, false)).toBe('cancel')
    expect(await msg(id)).toMatchObject({ why: 'cancel' })
  })
})

describe('AC-11310.1 · AC-11310.4 예약 저장 뒤 확정 안내', SLOW, () => {
  const after = async (appt: string, confirm: boolean, skips: string[], actor: Actor = 'desk') => {
    await act(actor)
    return call('public.kakao_after_save($1, $2, $3)', [appt, confirm, skips])
  }

  it("AC-11310.1: 확정 안내 줄을 지금 시각으로 하나 만들고 'rec'이면 바로 기록만이 된다. 다시 저장해도 하나뿐이다", async () => {
    await act('desk')
    const appt = await addAppt()
    await after(appt, true, [])
    expect(await states()).toEqual(['1042 ok rec', '1042 pre wait', '1042 day wait'])
    await operator()
    const [ok] = await rows(`select person, name, chart, day::text as day, start_min, kinds, template, appt_id, done_at = due_at as at_due from public.kakao_msgs where stage = 'ok'`)
    expect(ok).toEqual({ person: 'c:1042', name: '가나다', chart: '1042', day: day(3), start_min: 600, kinds: '도수', template: 'ok', appt_id: appt, at_due: true })
    await after(appt, true, [], 'owner')
    expect(await states()).toHaveLength(3)
  })

  it('AC-11310.4: 보내지 않기 단계는 skip, 뺀 단계는 다시 대기다. 확정 안내를 안 고르면 ok 줄이 없다', async () => {
    await act('owner')
    const appt = await addAppt()
    await after(appt, false, ['pre'])
    expect(await states()).toEqual(['1042 pre skip', '1042 day wait'])
    await after(appt, false, ['day'])
    expect(await states()).toEqual(['1042 pre wait', '1042 day skip'])
    await after(appt, false, [])
    expect(await states()).toEqual(['1042 pre wait', '1042 day wait'])
  })

  it('AC-11309.4: 트리거가 실패해 줄이 없던 예약도 저장 뒤 부르면 그 자리에서 맞는다', async () => {
    await act('owner')
    const appt = await addAppt()
    await operator()
    await db.exec('delete from public.kakao_msgs')
    await after(appt, false, ['pre'])
    expect(await states()).toEqual(['1042 pre skip', '1042 day wait'])
  })

  it("AC-11312.1: 방식 'me'면 확정 안내는 대기로 남아 보내는 PC가 차지한다", async () => {
    await setSettings({ mode: 'me', pc_tag: PC })
    await act('owner')
    const appt = await addAppt()
    await after(appt, true, [])
    expect((await states())[0]).toBe('1042 ok wait')
    await act('desk')
    expect(await call('public.kakao_claim($1, false)', [PC])).toMatchObject({ stage: 'ok', template: 'ok' })
  })

  it('AC-11309.2: 취소한 예약·지난 날 예약에는 확정 안내를 만들지 않는다', async () => {
    await act('owner')
    const dead = await addAppt({ status: 'cancel' })
    const past = await addAppt({ day: day(-1), chart: '2' })
    await after(dead, true, [])
    await after(past, true, [])
    expect(await states()).toEqual([])
  })

  it('AC-11319.2: 다른 병원 예약·없는 예약·틀린 단계·빈 값은 22023이고 아무것도 바뀌지 않는다', async () => {
    await start(B)
    const other = await addAppt()
    await act('owner')
    const mine = await addAppt()
    const was = await states()
    for (const args of [
      [other, true, []],
      [VIEW_KEY, true, []],
      [null, true, []],
      [mine, null, []],
      [mine, true, null],
      [mine, true, ['one']],
      [mine, true, ['pre', null]],
    ]) {
      await act('owner')
      expect(await outcome(() => db.query('select public.kakao_after_save($1, $2, $3)', args)), JSON.stringify(args)).toBe('error 22023')
    }
    expect(await states()).toEqual(was)
  })
})

describe('AC-11317.3 환자 탭에서 보낼 줄 만들기', SLOW, () => {
  const add = async (on: string, when: string, items: unknown, actor: Actor = 'desk') => {
    await act(actor)
    return call('public.kakao_add_one($1, $2, $3)', [on, when, JSON.stringify(items)])
  }
  const item = (chart: string, template = 'inj') => ({ chart, template })

  it('AC-11317.3: 차트번호·오실 날·문구만으로 one 줄을 만들고 이름은 비어 있다. 전날·당일 시각은 설정 그대로다', async () => {
    expect(await add(day(3), 'pre', [item('1'), item('2', 'fu')])).toEqual({ made: 2, appt: 0, again: 0 })
    expect(await add(day(3), 'day', [item('3')], 'owner')).toEqual({ made: 1, appt: 0, again: 0 })
    await operator()
    expect(
      await rows(
        `select person, chart, name, stage, template, start_min, kinds, appt_id, state, to_char(due_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') as due from public.kakao_msgs order by chart`,
      ),
    ).toEqual(
      [
        ['1', 'inj', `${day(2)} 20:00`],
        ['2', 'fu', `${day(2)} 20:00`],
        ['3', 'inj', `${day(3)} 08:00`],
      ].map(([chart, template, due]) => ({ person: `c:${chart}`, chart, name: null, stage: 'one', template, start_min: null, kinds: null, appt_id: null, state: 'wait', due })),
    )
  })

  it("AC-11317.3: '지금'은 만들자마자 시각이 되어 'rec'이면 바로 기록만이다", async () => {
    expect(await add(day(3), 'now', [item('1')])).toEqual({ made: 1, appt: 0, again: 0 })
    expect(await states()).toEqual(['1 one rec'])
  })

  it('AC-11317.3: 그날 산 예약이 있는 분·이미 만든 분·같은 번호 두 번은 빼고 수를 알려 준다. 취소된 예약은 빼지 않는다', async () => {
    await act('owner')
    await addAppt({ chart: '1' })
    await addAppt({ chart: '2', status: 'cancel' })
    await add(day(3), 'day', [item('3'), item('4')])
    await operator()
    await db.exec(`update public.kakao_msgs set state = 'rec' where chart = '4'`)
    expect(await add(day(3), 'day', ['1', '2', '3', '4', '5', '5'].map((c) => item(c)))).toEqual({ made: 2, appt: 1, again: 3 })
    expect((await states()).filter((s) => s.includes('one'))).toEqual(['2 one wait', '3 one wait', '4 one rec', '5 one wait'])
  })

  it('AC-11317.3: 앞자리 0만 다른 차트번호는 같은 분이다 — 예약·이미 만든 줄·한 번에 온 두 줄 모두에서 두 번 만들지 않는다', async () => {
    await act('owner')
    await addAppt({ chart: '0012' })
    expect(await add(day(3), 'day', [item('12')])).toEqual({ made: 0, appt: 1, again: 0 })
    expect(await add(day(3), 'day', [item('34')])).toEqual({ made: 1, appt: 0, again: 0 })
    expect(await add(day(3), 'day', [item('0034')])).toEqual({ made: 0, appt: 0, again: 1 })
    expect(await add(day(3), 'day', [item('056'), item('56'), item('0')])).toEqual({ made: 2, appt: 0, again: 1 })
    await operator()
    expect(await rows(`select person, chart from public.kakao_msgs where stage = 'one' order by person`)).toEqual([
      { person: 'c:0', chart: '0' },
      { person: 'c:34', chart: '34' },
      { person: 'c:56', chart: '056' },
    ])
  })

  it('AC-11317.3: 취소했거나 보내지 않기 한 one 줄은 같은 줄이 새 문구·새 때로 다시 대기가 된다', async () => {
    await add(day(3), 'pre', [item('1'), item('2')])
    await operator()
    await db.exec(`update public.kakao_msgs set state = 'skip', done_at = now() where chart = '1'; update public.kakao_msgs set state = 'cancel', why = 'appt', done_at = now() where chart = '2'`)
    expect(await add(day(3), 'day', [item('1', 'fu'), item('2', 'fu')])).toEqual({ made: 2, appt: 0, again: 0 })
    await operator()
    expect(await rows(`select chart, state, why, done_at, template, due_day::text as d from public.kakao_msgs order by chart`)).toEqual(
      ['1', '2'].map((chart) => ({ chart, state: 'wait', why: null, done_at: null, template: 'fu', d: day(3) })),
    )
  })

  it('AC-11317.3: 이미 지난 때·지난 날·너무 먼 날·200개 초과·틀린 칸·없는 문구는 22023이고 한 줄도 안 생긴다', async () => {
    const many = Array.from({ length: 201 }, (_, i) => item(String(i + 1)))
    for (const [on, when, items] of [
      [day(0), 'pre', [item('1')]],
      [day(-1), 'now', [item('1')]],
      [day(400), 'now', [item('1')]],
      [day(3), 'later', [item('1')]],
      [day(3), 'now', []],
      [day(3), 'now', {}],
      [day(3), 'now', many],
      [day(3), 'now', ['1']],
      [day(3), 'now', [item('1'), item('12a')]],
      [day(3), 'now', [item('01012345678')]],
      [day(3), 'now', [item('1', 'nothere')]],
      [day(3), 'now', [{ ...item('1'), name: '가나다' }]],
      [day(3), 'now', [{ chart: 1, template: 'inj' }]],
      [day(3), 'now', [{ chart: '1' }]],
    ] as const) {
      await act('owner')
      expect(await outcome(() => db.query('select public.kakao_add_one($1, $2, $3)', [on, when, JSON.stringify(items)])), JSON.stringify([on, when, items]).slice(0, 90)).toBe('error 22023')
    }
    expect(await states()).toEqual([])
    expect(await add(day(3), 'pre', many.slice(0, 200))).toEqual({ made: 200, appt: 0, again: 0 })
  })
})

describe('AC-11319.4 1년 지우기', SLOW, () => {
  it('AC-11319.4: tick이 돌면 보낼 날이 1년 지난 줄만 지워지고 다른 병원 줄은 그대로다', async () => {
    await start(B)
    const at = (days: number) => `(((now() at time zone 'Asia/Seoul')::date - interval '1 year')::date - ${days} + time '12:00') at time zone 'Asia/Seoul'`
    await seed('1', at(1), { state: 'rec', day: day(-366) })
    await seed('2', at(0), { state: 'rec', day: day(-365) })
    await seed('3', at(1), { state: 'rec', day: day(-366) }, HB)
    await act('desk')
    await call('public.kakao_tick(null)')
    expect(await states(HA)).toEqual(['2 pre rec'])
    expect(await states(HB)).toEqual(['3 pre rec'])
  })
})
