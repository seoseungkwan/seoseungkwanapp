import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 카톡알림 DB 가운데 예약 줄(calendar_appts)에 붙는 트리거(spec kakao-alimtalk REQ-11306·11307·11309·11310, design.md 3-2, ADR-075).
// 표 권한·정책·RPC·시각이 된 줄 처리는 kakao.rls.test.ts가 본다.
// sunapShare.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에 이 파일보다 앞 모든 migration → 이 파일 → 이 파일을 돌린다.
// 실제 Supabase에는 붙지 않는다. DB의 now()는 못 바꾸므로 날짜는 모두 DB의 한국 오늘에서 센다(오늘 + 2일부터는 전날 안내 시각도 늘 앞날이다).
// 연결이 하나라 '나란히 도는 저장'은 여기서 볼 수 없다 — 잠금 차례는 kakao.rls.test.ts가 SQL 글로 본다. 사람·차트번호·병원은 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261212100000_kakao_alimtalk.sql'
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '함수·표가 없다'로 실패한다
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

const A = '00000000-0000-4000-8000-0000000000a1' // 카톡알림을 켠 병원 HA 원장
const B = '00000000-0000-4000-8000-0000000000b1' // 카톡알림을 한 번도 안 연 병원 HB 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크
const HA = '10000000-0000-4000-8000-0000000000a1'
const HB = '10000000-0000-4000-8000-0000000000b1'
const EMAIL: Record<string, string> = { [A]: 'a-clinic@fake.test', [B]: 'b-clinic@fake.test', [K]: 'desk-a@fake.test' }

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }

let db: PGlite
let TODAY = '' // DB의 한국 오늘(YYYY-MM-DD)

/** 한국 오늘에서 n일 뒤(앞이면 음수) 날 글자 */
function day(offset: number) {
  const d = new Date(`${TODAY}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}

async function operator() {
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}

async function become(user: string) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, email: EMAIL[user] })])
  await db.exec('set role authenticated')
}

async function rows(sql: string, params: unknown[] = []) {
  return (await db.query<Row>(sql, params)).rows
}

const KIM = { name: '가나다', chart: '1042' }
const NEWBIE = { name: '라마바', chart: null } // 신환(차트번호 없음)
const KIND: Record<string, string> = { dosu: '도수', shock: '충격파', inj: '주사', visit: '진료' }

/** 화면이 보내는 예약 한 줄(열두 칸) */
const apptRow = (extra: Row = {}): Row => {
  const kind = String(extra.kind_id ?? 'dosu')
  return {
    day: day(3),
    start_min: 600,
    len_min: 30,
    ...KIM,
    staff_id: 's1',
    staff_name: '한치료',
    staff_mark: '한',
    kind_id: kind,
    kind_name: KIND[kind] ?? kind,
    memo: '',
    status: 'auto',
    ...extra,
  }
}

/** 지금 역할로 예약 여러 줄을 한 문장으로 넣고 id를 넣은 차례대로 준다(PostgREST 모양) */
async function insertAppts(list: Row[]) {
  const columns = Object.keys(list[0] ?? {}).join(', ')
  return (
    await rows(
      `insert into public.calendar_appts (${columns}) select ${columns} from json_populate_recordset(null::public.calendar_appts, $1::json) returning id`,
      [JSON.stringify(list)],
    )
  ).map((r) => String(r.id))
}
const addAppt = async (extra: Row = {}) => (await insertAppts([apptRow(extra)]))[0] ?? ''

/** 지금 역할로 예약 한 줄 고치기 */
function editAppt(id: string, patch: Row) {
  const keys = Object.keys(patch)
  return db.query(`update public.calendar_appts set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1`, [id, ...keys.map((k) => patch[k])])
}

/** 운영자 눈으로 본 그 병원 카톡 줄(사람·날·단계 차례). 때는 한국 시각 글자 */
async function msgs(hospital = HA) {
  await operator()
  return rows(
    `select person, chart, name, day::text as day, stage, start_min, kinds, template, state, why, id,
            to_char(due_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') as due, due_day::text as due_day, appt_id
       from public.kakao_msgs where hospital_id = $1
      order by person collate "C", day, array_position(array['ok','pre','day','one','test'], stage)`,
    [hospital],
  )
}

/** 한눈에 견줄 글: '사람 +날 단계 상태/까닭' */
async function brief(hospital = HA) {
  return (await msgs(hospital)).map((m) => {
    const offset = Math.round((Date.parse(String(m.day)) - Date.parse(TODAY)) / 86_400_000)
    return `${String(m.person)} +${offset} ${String(m.stage)} ${String(m.state)}${m.why === null ? '' : `/${String(m.why)}`}`
  })
}

async function settingsOf(hospital = HA) {
  await operator()
  return (await rows('select * from public.kakao_settings where hospital_id = $1', [hospital]))[0]
}

async function setSettings(patch: Row, hospital = HA) {
  await operator()
  const keys = Object.keys(patch)
  await db.query(`update public.kakao_settings set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where hospital_id = $1`, [
    hospital,
    ...keys.map((k) => patch[k]),
  ])
}

/** 운영자가 카톡 줄 상태를 바로 바꾼다(끝난 줄·지난 시각을 흉내 낼 때) */
async function force(set: string, where: string, params: unknown[] = []) {
  await operator()
  const done = await db.query(`update public.kakao_msgs set ${set} where ${where}`, params)
  expect(done.affectedRows, `${set} where ${where}`).toBeGreaterThan(0)
}

async function resetData() {
  await operator()
  await db.exec('truncate auth.users cascade')
  const people: [string, string | null][] = [
    [A, HA],
    [B, HB],
    [K, null],
  ]
  for (const [user, hospital] of people) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [user, EMAIL[user]])
    if (hospital === null) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, 'approved')`, [
      hospital,
      user,
      EMAIL[user],
    ])
  }
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk-a@fake.test')`, [HA])
}

async function start(user = A) {
  await become(user)
  await db.query('select public.kakao_start()')
}

/** 안쪽을 일부러 깬 채 run을 돌리고, 끝나면 이 파일을 다시 붙여 되돌린다 */
async function broken(sql: string, run: () => Promise<void>, repair = '') {
  await operator()
  await db.exec(sql)
  try {
    await run()
  } finally {
    await operator()
    if (repair !== '') await db.exec(repair)
    await db.exec(MIGRATION)
  }
}
const RAISE = (errcode: string) => `
  create or replace function public.kakao_replan(p_hospital uuid, p_persons text[], p_days date[])
  returns void language plpgsql security definer set search_path = '' as $$
  begin raise exception 'broken on purpose' using errcode = '${errcode}'; end $$;`

beforeAll(async () => {
  db = await PGlite.create()
  TODAY = String((await rows(`select ((now() at time zone 'Asia/Seoul')::date)::text as d`))[0]?.d)
  await db.exec(SUPABASE_MOCK)
  for (const name of CHAIN_NAMES) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(MULTI_ADMIN_SEED)
    await db.exec(read(`./migrations/${name}`))
  }
  await db.exec(MIGRATION)
  await db.exec(MIGRATION)
}, 300_000)

afterAll(async () => {
  await db.close()
})

beforeEach(async () => {
  await resetData()
  if (MIGRATION !== '') await start()
}, 60_000)

describe('AC-11309.1 어느 길로 바뀌어도 그 사람·그날 줄을 맞춘다', SLOW, () => {
  it('AC-11309.1: 예약을 넣으면 전날(오실 날 − 1일 + 전날 시각)·당일(오실 날 + 당일 시각) 줄이 한국 시각으로 생긴다', async () => {
    await become(A)
    const id = await addAppt()
    const same = { person: 'c:1042', chart: '1042', name: '가나다', day: day(3), start_min: 600, kinds: '도수', state: 'wait', why: null, id: expect.any(String), appt_id: id }
    expect(await msgs()).toEqual([
      { ...same, stage: 'pre', template: 'pre', due: `${day(2)} 20:00`, due_day: day(2) },
      { ...same, stage: 'day', template: 'day', due: `${day(3)} 08:00`, due_day: day(3) },
    ])
    // 한국 20:00 = 세계 표준시 11:00
    const [utc] = await rows(`select (due_at = ($1 || 'T11:00:00Z')::timestamptz) as same from public.kakao_msgs where stage = 'pre'`, [day(2)])
    expect(utc?.same).toBe(true)
  })

  it.each(['UTC', 'America/New_York', 'Pacific/Kiritimati'])('AC-11309.1: 접속의 시간대가 %s여도 시각과 보낼 날은 한국 시간이다', async (zone) => {
    await become(A)
    await db.exec(`set timezone = '${zone}'`)
    try {
      await addAppt()
      expect((await msgs()).map((m) => [m.due, m.due_day])).toEqual([
        [`${day(2)} 20:00`, day(2)],
        [`${day(3)} 08:00`, day(3)],
      ])
    } finally {
      await db.exec('reset timezone')
    }
  })

  it('AC-11309.1: 데스크가 넣어도, 구글 맞추기가 여러 줄을 겹침 건너뛰기로 넣어도, 운영자가 바로 넣어도 똑같이 생긴다', async () => {
    await become(K)
    await addAppt({ chart: '1', name: '데스크' })
    await become(A)
    const google = [
      { ...apptRow({ chart: '2', name: '구글하나' }), g_event_id: 'fakeevent1', g_from: 'pull' },
      { ...apptRow({ chart: '3', name: '구글둘' }), g_event_id: 'fakeevent2', g_from: 'pull' },
    ]
    const columns = Object.keys(google[0] ?? {}).join(', ')
    const pull = () =>
      db.query(
        `insert into public.calendar_appts (${columns}) select ${columns} from json_populate_recordset(null::public.calendar_appts, $1::json)
         on conflict (hospital_id, g_event_id) do nothing`,
        [JSON.stringify(google)],
      )
    await pull()
    await pull()
    await operator()
    await insertAppts([{ ...apptRow({ chart: '4', name: '운영자' }), hospital_id: HA }])
    expect(await brief()).toEqual(['1', '2', '3', '4'].flatMap((c) => [`c:${c} +3 pre wait`, `c:${c} +3 day wait`]))
  })

  it('AC-11309.1: 시각·종류·이름을 고치면 같은 두 줄의 시작·종류·이름만 바뀌고 보낼 때는 그대로다', async () => {
    await become(A)
    const id = await addAppt()
    const before = await msgs()
    await become(A)
    await editAppt(id, { start_min: 840, kind_id: 'shock', kind_name: '충격파', name: '가나라' })
    expect(await msgs()).toEqual(before.map((m) => ({ ...m, start_min: 840, kinds: '충격파', name: '가나라' })))
  })

  it('AC-11309.1: 길이·메모·시행자만 바뀌면 카톡 줄을 건드리지 않는다', async () => {
    await become(A)
    const id = await addAppt()
    const marks = async () => {
      await operator()
      return rows('select id, xmin::text as x from public.kakao_msgs order by id')
    }
    const before = await marks()
    await become(A)
    await editAppt(id, { len_min: 60, memo: '문 앞', staff_id: 's2', staff_name: '두치료', staff_mark: '두' })
    expect(await marks()).toEqual(before)
  })

  it('AC-11309.1: 여러 병원 줄을 한 문장으로 바꿔도(운영자) 병원마다 자기 줄만 맞춘다', async () => {
    await start(B)
    await operator()
    await insertAppts([
      { ...apptRow({ chart: '7' }), hospital_id: HA },
      { ...apptRow({ chart: '7' }), hospital_id: HB },
      { ...apptRow({ chart: '8' }), hospital_id: HB },
    ])
    expect(await brief(HA)).toEqual(['c:7 +3 pre wait', 'c:7 +3 day wait'])
    expect(await brief(HB)).toEqual(['c:7 +3 pre wait', 'c:7 +3 day wait', 'c:8 +3 pre wait', 'c:8 +3 day wait'])
    await operator()
    await db.exec(`update public.calendar_appts set status = 'cancel'`)
    expect(await brief(HA)).toEqual(['c:7 +3 pre cancel/cancel', 'c:7 +3 day cancel/cancel'])
    expect((await brief(HB)).filter((line) => line.endsWith('cancel/cancel'))).toHaveLength(4)
  })
})

describe('AC-11307.3 시각 바꾸기', SLOW, () => {
  it('AC-11307.3: 전날·당일 시각을 바꿔도 이미 만든 줄은 그대로이고, 새로 넣거나 다른 날로 옮긴 예약부터 새 시각이다', async () => {
    await become(A)
    const moved = await addAppt({ chart: '1' })
    await addAppt({ chart: '2' })
    await db.exec(`update public.kakao_settings set pre_at = '18:30', day_at = '07:10'`)
    const dueOf = async () => Object.fromEntries((await msgs()).map((m) => [`${String(m.person)} ${String(m.day)} ${String(m.stage)}`, m.due]))
    expect(Object.values(await dueOf())).toEqual([`${day(2)} 20:00`, `${day(3)} 08:00`, `${day(2)} 20:00`, `${day(3)} 08:00`])
    await become(A)
    await editAppt(moved, { day: day(6) })
    await addAppt({ chart: '3' })
    const after = await dueOf()
    expect(after[`c:1 ${day(6)} pre`]).toBe(`${day(5)} 18:30`)
    expect(after[`c:1 ${day(6)} day`]).toBe(`${day(6)} 07:10`)
    expect(after[`c:2 ${day(3)} pre`]).toBe(`${day(2)} 20:00`)
    expect(after[`c:3 ${day(3)} pre`]).toBe(`${day(2)} 18:30`)
  })
})

describe('AC-11309.2 이미 지난 시각', SLOW, () => {
  it('AC-11309.2: 오늘 오실 예약은 전날 안내를 만들지 않고, 당일 안내는 그 시각 전일 때만 만든다', async () => {
    const [clock] = await rows(`select (($1::date + time '08:00') at time zone 'Asia/Seoul') > now() as ahead`, [TODAY])
    await become(A)
    await addAppt({ day: day(0) })
    expect(await brief()).toEqual(clock?.ahead === true ? ['c:1042 +0 day wait'] : [])
    expect((await settingsOf())?.plan_failed_at).toBeNull()
  })

  it('AC-11309.2: 지난 날 예약은 넣거나 고치거나 지워도 줄이 없다', async () => {
    await become(A)
    const id = await addAppt({ day: day(-1) })
    await editAppt(id, { start_min: 700, name: '바뀐이' })
    await db.query('delete from public.calendar_appts where id = $1', [id])
    expect(await brief()).toEqual([])
  })
})

describe('AC-11309.3 한 분이 같은 날 여럿', SLOW, () => {
  it('AC-11309.3: 단계마다 한 줄이고 시각은 가장 이른 예약, 종류는 이른 차례로 쉼표로 잇고 같은 종류는 한 번이다', async () => {
    await become(A)
    await addAppt({ start_min: 900, kind_id: 'shock' })
    const early = await addAppt({ start_min: 540, kind_id: 'inj' })
    await addAppt({ start_min: 960, kind_id: 'inj' })
    expect((await msgs()).map((m) => [m.stage, m.start_min, m.kinds, m.appt_id])).toEqual([
      ['pre', 540, '주사, 충격파', early],
      ['day', 540, '주사, 충격파', early],
    ])
    // 이른 예약만 취소하면 남은 예약으로 다시 맞고 취소되지 않는다
    await become(A)
    await editAppt(early, { status: 'cancel' })
    expect((await msgs()).map((m) => [m.stage, m.state, m.start_min, m.kinds])).toEqual([
      ['pre', 'wait', 900, '충격파, 주사'],
      ['day', 'wait', 900, '충격파, 주사'],
    ])
  })

  it('AC-11309.3: 차트번호가 없으면 이름으로 한 분을 보고, 같은 이름이라도 차트번호가 다르면 따로다', async () => {
    await become(A)
    await insertAppts([
      apptRow({ ...NEWBIE, start_min: 600 }),
      apptRow({ ...NEWBIE, start_min: 660, kind_id: 'visit' }),
      apptRow({ name: '라마바', chart: '55' }),
      apptRow({ name: '라마바', chart: '56' }),
    ])
    expect((await msgs()).filter((m) => m.stage === 'pre').map((m) => [m.person, m.kinds])).toEqual([
      ['c:55', '도수'],
      ['c:56', '도수'],
      ['n:라마바', '도수, 진료'],
    ])
  })
})

describe('AC-11306.2 종류마다 보낼 문구', SLOW, () => {
  it("AC-11306.2: 그 칸이 '보내지 않음'(null)이면 그 단계를 만들지 않고, 정한 문구가 있으면 그 문구다. 종류 칸이 없으면 처음 문구다", async () => {
    await setSettings({ kind_map: JSON.stringify({ shock: { pre: null, day: 'mine1' }, inj: { pre: null, day: null } }) })
    await become(A)
    await insertAppts([apptRow({ chart: '1', kind_id: 'shock' }), apptRow({ chart: '2', kind_id: 'inj' }), apptRow({ chart: '3', kind_id: 'dosu' })])
    expect((await msgs()).map((m) => [m.person, m.stage, m.template])).toEqual([
      ['c:1', 'day', 'mine1'],
      ['c:3', 'pre', 'pre'],
      ['c:3', 'day', 'day'],
    ])
  })

  it('AC-11306.2: 한 분 여러 예약이면 이른 예약부터 문구가 있는 첫 종류를 쓴다', async () => {
    await setSettings({ kind_map: JSON.stringify({ inj: { pre: null, day: 'first1' }, shock: { pre: 'second1', day: 'second2' } }) })
    await become(A)
    await insertAppts([apptRow({ start_min: 900, kind_id: 'shock' }), apptRow({ start_min: 540, kind_id: 'inj' })])
    expect((await msgs()).map((m) => [m.stage, m.template, m.start_min])).toEqual([
      ['pre', 'second1', 540],
      ['day', 'first1', 540],
    ])
  })

  it("AC-11306.2: 종류를 '보내지 않음' 종류로 바꾸면 대기 줄은 취소(kind)되고, 되돌리면 다시 대기다", async () => {
    await setSettings({ kind_map: JSON.stringify({ inj: { pre: null, day: null } }) })
    await become(A)
    const id = await addAppt()
    await editAppt(id, { kind_id: 'inj', kind_name: '주사' })
    expect(await brief()).toEqual(['c:1042 +3 pre cancel/kind', 'c:1042 +3 day cancel/kind'])
    await become(A)
    await editAppt(id, { kind_id: 'dosu', kind_name: '도수' })
    expect(await brief()).toEqual(['c:1042 +3 pre wait', 'c:1042 +3 day wait'])
  })

  it.each([
    ['글자', JSON.stringify({ dosu: 'pre' })],
    ['숫자', JSON.stringify({ dosu: { pre: 5, day: {} } })],
    ['틀린 문구 이름', JSON.stringify({ dosu: { pre: '없는 문구!', day: '' } })],
  ])('AC-11306.2: 안 모양이 틀린 설정(%s)이 있어도 맞추기가 멈추지 않고 처음 문구로 만든다', async (_, map) => {
    await setSettings({ kind_map: map })
    await become(A)
    await addAppt()
    expect((await msgs()).map((m) => [m.stage, m.template])).toEqual([
      ['pre', 'pre'],
      ['day', 'day'],
    ])
    expect((await settingsOf())?.plan_failed_at).toBeNull()
  })
})

describe('AC-11309.4 무엇이 실패해도 예약은 저장된다', SLOW, () => {
  const saved = async () => {
    await operator()
    return rows('select name, start_min, status from public.calendar_appts where hospital_id = $1 order by name collate "C"', [HA])
  }

  // 42P01 표 없음 · 40P01 교착 · 55P03 잠금 기다림 끝 · 53200 자리 모자람 · 57014 시간 넘김과 P0004 assert(이 둘은 when others가 안 잡는다)
  it.each(['P0001', '42P01', '40P01', '55P03', '57014', 'P0004', '53200', '23505'])(
    'AC-11309.4: 안쪽 맞추기가 %s로 실패해도 넣기·고치기·지우기가 저장되고 실패한 때만 남으며, 다음 kakao_tick이 다시 맞춘다',
    async (code) => {
      await become(A)
      const gone = await addAppt({ chart: '9', name: '지울이' })
      const edited = await addAppt({ chart: '8', name: '고칠이' })
      await broken(RAISE(code), async () => {
        await become(A)
        await addAppt()
        await editAppt(edited, { day: day(5) })
        await db.query('delete from public.calendar_appts where id = $1', [gone])
        expect((await saved()).map((r) => r.name)).toEqual(['가나다', '고칠이'])
        expect((await settingsOf())?.plan_failed_at).not.toBeNull()
        expect((await brief()).filter((line) => line.startsWith('c:1042'))).toEqual([])
      })
      await become(A)
      await db.query('select public.kakao_tick(null)')
      expect((await settingsOf())?.plan_failed_at).toBeNull()
      expect(await brief()).toEqual([
        'c:1042 +3 pre wait',
        'c:1042 +3 day wait',
        'c:8 +3 pre cancel/moved',
        'c:8 +3 day cancel/moved',
        'c:8 +5 pre wait',
        'c:8 +5 day wait',
        'c:9 +3 pre cancel/cancel',
        'c:9 +3 day cancel/cancel',
      ])
    },
  )

  it.each([
    ['맞추는 함수가 없음', 'drop function public.kakao_replan(uuid, text[], date[])', ''],
    ['사람 열쇠 함수가 없음', 'drop function public.kakao_person(text, text)', ''],
    ['카톡 줄 표가 없음', 'alter table public.kakao_msgs rename to kakao_msgs_away', 'alter table public.kakao_msgs_away rename to kakao_msgs'],
    ['설정 표까지 없음', 'alter table public.kakao_settings rename to kakao_settings_away', 'alter table public.kakao_settings_away rename to kakao_settings'],
    [
      '카톡 줄 제약에 걸림',
      `alter table public.kakao_msgs add constraint kakao_test_never check (stage <> 'day') not valid`,
      'alter table public.kakao_msgs drop constraint kakao_test_never',
    ],
  ])('AC-11309.4: %s이어도 원장·데스크의 예약 넣기·고치기·지우기가 그대로 된다', async (_, sql, repair) => {
    await broken(
      sql,
      async () => {
        for (const [user, chart] of [
          [A, '21'],
          [K, '22'],
        ] as const) {
          await become(user)
          const id = await addAppt({ chart, name: `사람${chart}` })
          await editAppt(id, { start_min: 720 })
          const extra = await addAppt({ chart: `${chart}0`, name: '지울이' })
          await db.query('delete from public.calendar_appts where id = $1', [extra])
        }
        expect((await saved()).map((r) => [r.name, r.start_min])).toEqual([
          ['사람21', 720],
          ['사람22', 720],
        ])
      },
      repair,
    )
  })

  it('AC-11309.4: 사람 열쇠를 만드는 데서(모으기) 실패해도 실패한 때가 남는다', async () => {
    await broken('drop function public.kakao_person(text, text)', async () => {
      await become(K)
      await addAppt()
      expect((await settingsOf())?.plan_failed_at).not.toBeNull()
    })
  })

  it('AC-11309.4: 한 병원 맞추기가 실패해도 같은 문장의 다른 병원 줄은 맞는다', async () => {
    await start(B)
    await broken(
      `create function public.kakao_test_stop() returns trigger language plpgsql as $$ begin raise exception 'stop'; end $$;
       create trigger kakao_test_stop before insert on public.kakao_msgs for each row when (new.hospital_id = '${HA}') execute function public.kakao_test_stop();`,
      async () => {
        await insertAppts([
          { ...apptRow(), hospital_id: HA },
          { ...apptRow(), hospital_id: HB },
        ])
        expect(await brief(HA)).toEqual([])
        expect(await brief(HB)).toEqual(['c:1042 +3 pre wait', 'c:1042 +3 day wait'])
        expect((await settingsOf(HA))?.plan_failed_at).not.toBeNull()
        expect((await settingsOf(HB))?.plan_failed_at).toBeNull()
      },
      'drop trigger kakao_test_stop on public.kakao_msgs; drop function public.kakao_test_stop();',
    )
  })

  it('AC-11309.4: 트리거 함수는 잠금을 오래 기다리지 않는다(lock_timeout 2초, 사이트의 8초 한도 안)', async () => {
    await operator()
    const [fn] = await rows(`select proconfig from pg_proc where oid = 'public.kakao_appts_sync()'::regprocedure`)
    expect(fn?.proconfig).toEqual(expect.arrayContaining(['search_path=""', 'lock_timeout=2s']))
  })
})

describe('AC-11309.5 예약 표에 영향 없음', SLOW, () => {
  it('AC-11309.5: 카톡알림을 한 번도 안 연 의원·꺼 둔 의원은 카톡 줄이 하나도 안 생기고 설정 줄도 저절로 생기지 않는다(AC-11301.4)', async () => {
    await become(B)
    const id = await addAppt()
    await editAppt(id, { day: day(4) })
    expect(await brief(HB)).toEqual([])
    expect(await settingsOf(HB)).toBeUndefined()
    await setSettings({ enabled: false })
    await become(A)
    const off = await addAppt()
    await editAppt(off, { day: day(4) })
    await db.query('delete from public.calendar_appts where id = $1', [off])
    expect(await brief(HA)).toEqual([])
    expect((await settingsOf())?.plan_failed_at).toBeNull()
  })

  it('AC-11309.5: 안 켠 의원의 저장은 맞추기 함수를 부르지도 않는다(켠 의원의 실패한 때도 안 남김)', async () => {
    await setSettings({ enabled: false })
    await broken(RAISE('P0001'), async () => {
      await become(B)
      await addAppt()
      await become(A)
      await addAppt()
      expect((await settingsOf(HA))?.plan_failed_at).toBeNull()
    })
  })

  it('AC-11309.5: 구글 칸(g_*)만 바뀐 저장은 맞추기를 부르지 않고 카톡 줄을 건드리지 않는다', async () => {
    await become(A)
    const id = await addAppt()
    const before = await msgs()
    await broken(RAISE('P0001'), async () => {
      await become(A)
      await editAppt(id, { g_event_id: 'fakeevent1', g_title: '가나다 10:00', g_color: '3', g_wait: 'edit' })
      await editAppt(id, { g_wait: null, g_updated: '2026-12-01T00:00:00Z' })
      expect((await settingsOf())?.plan_failed_at).toBeNull()
    })
    expect(await msgs()).toEqual(before)
  })

  it('AC-11309.5: 켠 의원과 안 켠 의원에서 같은 일을 하면 calendar_appts 모든 칸(g_wait_at 있고 없음까지)과 calendar_rev가 똑같다', async () => {
    const play = async (user: string) => {
      const hospital = user === A ? HA : HB
      await become(user)
      const one = await addAppt({ ...NEWBIE })
      const two = await addAppt({ chart: '77', start_min: 660 })
      await editAppt(one, { chart: '88', g_wait: 'edit', g_event_id: 'fakeevent1' })
      await editAppt(one, { g_wait: null })
      await editAppt(two, { day: day(5), start_min: 700, g_wait: 'move' })
      await editAppt(two, { auto: 'came' })
      await insertAppts([apptRow({ chart: '90' }), apptRow({ chart: '91' })])
      await db.query(`delete from public.calendar_appts where chart = '90'`)
      await operator()
      const appts = await rows(
        `select to_jsonb(a) - 'id' - 'hospital_id' - 'created_at' - 'updated_at' - 'g_wait_at' || jsonb_build_object('waiting', a.g_wait_at is not null) as r
           from public.calendar_appts a where a.hospital_id = $1 order by a.chart collate "C"`,
        [hospital],
      )
      return { appts, rev: await rows('select rev from public.calendar_rev where hospital_id = $1', [hospital]) }
    }
    const on = await play(A)
    const off = await play(B)
    expect(on.appts).toHaveLength(3)
    expect(on).toEqual(off)
    expect(await brief(HA)).not.toEqual([])
    expect(await brief(HB)).toEqual([])
  })

  it('AC-11309.5: 카톡 쪽 함수(after_save·skip·tick)를 불러도 예약 줄과 calendar_rev는 글자까지 그대로다', async () => {
    await become(A)
    const id = await addAppt({ g_wait: 'new' })
    const dump = async () => {
      await operator()
      return [await rows('select a.*, a.xmin::text as x from public.calendar_appts a order by id'), await rows('select r.*, r.xmin::text as x from public.calendar_rev r')]
    }
    const before = await dump()
    const pre = (await msgs())[0]?.id
    await become(A)
    await db.query('select public.kakao_after_save($1, true, $2)', [id, ['day']])
    await db.query('select public.kakao_skip($1, true)', [pre])
    await db.query('select public.kakao_tick(null)')
    expect(await dump()).toEqual(before)
  })
})

describe('AC-11309.1 여러 줄을 한 문장으로', SLOW, () => {
  const many = (n: number, extra: (i: number) => Row = () => ({})) =>
    Array.from({ length: n }, (_, i) => apptRow({ chart: String(10_000 + i), name: `사람${i}`, day: day(2 + (i % 20)), start_min: 540 + (i % 60) * 5, ...extra(i) }))
  // 맞추기를 감싸 부를 때마다 짝 수를 세션 값에 적는다
  const COUNTING = `
    select set_config('kakao_test.calls', '', false);
    alter function public.kakao_replan(uuid, text[], date[]) rename to kakao_replan_real;
    create function public.kakao_replan(p_hospital uuid, p_persons text[], p_days date[]) returns void language plpgsql security definer set search_path = '' as $$
    begin
      perform set_config('kakao_test.calls', current_setting('kakao_test.calls') || cardinality(p_persons) || ' ', false);
      perform public.kakao_replan_real(p_hospital, p_persons, p_days);
    end $$;`
  const COUNTING_OFF = 'drop function public.kakao_replan(uuid, text[], date[]); drop function public.kakao_replan_real(uuid, text[], date[]);'
  const calls = async () => (await rows(`select current_setting('kakao_test.calls') as c`))[0]?.c

  it('AC-11309.1: 500줄을 한 문장으로 넣으면 맞추기는 한 번(500짝)만 돌고 1,000줄이 생긴다(구글 1년 가져오기)', async () => {
    await broken(
      COUNTING,
      async () => {
        await become(A)
        const began = performance.now()
        await insertAppts(many(500))
        const took = performance.now() - began
        await operator()
        expect(await calls()).toBe('500 ')
        expect(await rows('select count(*)::int as n from public.kakao_msgs')).toEqual([{ n: 1000 }])
        // WASM이라 진짜 서버보다 느리다. 줄마다 도는 실수(수십 초)를 잡는 넉넉한 금
        expect(took).toBeLessThan(4000)
        // 한 문장으로 500줄을 옮겨도 한 번이다(옛 날·새 날 1,000짝)
        await become(A)
        const movedAt = performance.now()
        await db.query('update public.calendar_appts set day = day + 30')
        expect(performance.now() - movedAt).toBeLessThan(6000)
        await operator()
        expect(await calls()).toBe('500 1000 ')
        expect(await rows('select state, count(*)::int as n from public.kakao_msgs group by 1 order by 1')).toEqual([
          { state: 'cancel', n: 1000 },
          { state: 'wait', n: 1000 },
        ])
      },
      COUNTING_OFF,
    )
    expect((await settingsOf())?.plan_failed_at).toBeNull()
  })

  it('AC-11309.5: 지난 날 500줄은 먼저 걸러져 맞추기를 부르지 않는다', async () => {
    await broken(RAISE('P0001'), async () => {
      await become(A)
      await insertAppts(many(500, (i) => ({ day: day(-1 - (i % 300)) })))
      expect((await settingsOf())?.plan_failed_at).toBeNull()
      expect(await brief()).toEqual([])
    })
  })
})

describe('AC-11310.1 같은 사람·날·단계는 한 줄', SLOW, () => {
  it('AC-11310.1: DB 고유 열쇠 kakao_msgs_one이 두 번째 줄을 막고, 같은 예약을 또 넣어도 늘지 않는다', async () => {
    await become(A)
    await addAppt()
    await addAppt({ start_min: 900 })
    expect(await brief()).toHaveLength(2)
    await operator()
    await expect(
      db.query(`insert into public.kakao_msgs (hospital_id, person, chart, day, stage, template, due_at) values ($1, 'c:1042', '1042', $2, 'pre', 'pre', now())`, [HA, day(3)]),
    ).rejects.toMatchObject({ code: '23505', constraint: 'kakao_msgs_one' })
    const [def] = await rows(`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'kakao_msgs_one'`)
    expect(def?.def).toBe('UNIQUE (hospital_id, person, day, stage)')
  })
})

describe('AC-11310.2 취소', SLOW, () => {
  it.each<[string, Row, string]>([
    ['취소', { status: 'cancel' }, 'cancel'],
    ['안 옴(손)', { status: 'noshow' }, 'noshow'],
    ['왔음(손)', { status: 'came' }, 'came'],
    ['왔음(비트)', { auto: 'came' }, 'came'],
    ['안 옴(비트)', { auto: 'noshow' }, 'noshow'],
    ['구글에서 지워짐', { g_gone: true }, 'gone'],
  ])('AC-11310.2: 예약이 %s이면 대기 줄은 까닭과 함께 취소함이 된다', async (_, patch, why) => {
    await become(A)
    const id = await addAppt()
    await editAppt(id, patch)
    expect((await msgs()).map((m) => [m.stage, m.state, m.why])).toEqual([
      ['pre', 'cancel', why],
      ['day', 'cancel', why],
    ])
    expect(await rows('select count(*)::int as n from public.kakao_msgs where done_at is null')).toEqual([{ n: 0 }])
  })

  it('AC-11310.2: 예약 줄을 지우면 취소함(옮긴 것이 아니라 cancel)이 되고, 남은 산 예약이 있으면 그대로 대기다', async () => {
    await become(A)
    const one = await addAppt()
    const two = await addAppt({ start_min: 900 })
    await db.query('delete from public.calendar_appts where id = $1', [one])
    expect(await brief()).toEqual(['c:1042 +3 pre wait', 'c:1042 +3 day wait'])
    await become(A)
    await db.query('delete from public.calendar_appts where id = $1', [two])
    expect(await brief()).toEqual(['c:1042 +3 pre cancel/cancel', 'c:1042 +3 day cancel/cancel'])
  })

  it('AC-11310.2: 다른 날로 옮기면 옛 날 줄은 취소(moved)되고 새 날 줄이 생긴다', async () => {
    await become(A)
    const id = await addAppt()
    await editAppt(id, { day: day(7) })
    expect(await brief()).toEqual(['c:1042 +3 pre cancel/moved', 'c:1042 +3 day cancel/moved', 'c:1042 +7 pre wait', 'c:1042 +7 day wait'])
  })

  it('AC-11310.2: 확정 안내(ok) 대기 줄도 예약이 취소되면 함께 취소된다', async () => {
    await become(A)
    const id = await addAppt()
    await operator()
    await db.query(
      `insert into public.kakao_msgs (hospital_id, person, chart, day, stage, template, due_at, appt_id) values ($1, 'c:1042', '1042', $2, 'ok', 'ok', now(), $3)`,
      [HA, day(3), id],
    )
    await become(A)
    await editAppt(id, { status: 'cancel' })
    expect(await brief()).toEqual(['c:1042 +3 ok cancel/cancel', 'c:1042 +3 pre cancel/cancel', 'c:1042 +3 day cancel/cancel'])
  })

  it('AC-11310.2: 병원을 통째로 지워도(가입 지우기) 막히지 않고 카톡 표 셋이 함께 비워진다', async () => {
    await become(A)
    await addAppt()
    await operator()
    await db.query('delete from public.hospitals where id = $1', [HA])
    for (const table of ['calendar_appts', 'kakao_settings', 'kakao_templates', 'kakao_msgs']) {
      expect(await rows(`select count(*)::int as n from public.${table}`), table).toEqual([{ n: 0 }])
    }
  })
})

describe('AC-11310.3 되살림', SLOW, () => {
  it('AC-11310.3: 취소한 예약을 되돌리거나 원래 날로 다시 옮기면 시각 전인 줄이 다시 대기가 된다(같은 줄 번호)', async () => {
    await become(A)
    const id = await addAppt()
    const ids = (await msgs()).map((m) => m.id)
    await become(A)
    await editAppt(id, { status: 'cancel' })
    await editAppt(id, { status: 'auto' })
    expect((await msgs()).map((m) => [m.id, m.state, m.why])).toEqual(ids.map((x) => [x, 'wait', null]))
    expect(await rows('select count(*)::int as n from public.kakao_msgs where done_at is not null')).toEqual([{ n: 0 }])
    await become(A)
    await editAppt(id, { day: day(7) })
    await editAppt(id, { day: day(3) })
    expect(await brief()).toEqual(['c:1042 +3 pre wait', 'c:1042 +3 day wait', 'c:1042 +7 pre cancel/moved', 'c:1042 +7 day cancel/moved'])
  })

  it('AC-11310.3: 보낼 시각이 지난 줄은 되살아나지 않는다', async () => {
    await become(A)
    const id = await addAppt()
    await editAppt(id, { status: 'cancel' })
    await force(`due_at = now() - interval '1 minute'`, `stage = 'pre'`)
    await become(A)
    await editAppt(id, { status: 'auto' })
    expect((await msgs()).map((m) => [m.stage, m.state])).toEqual([
      ['pre', 'cancel'],
      ['day', 'wait'],
    ])
  })
})

describe('AC-11310.4 사람이 정했거나 끝난 줄', SLOW, () => {
  it.each(['skip', 'going', 'rec', 'sent', 'arrived', 'fail', 'unsure', 'late', 'held'])(
    'AC-11310.4: %s 줄은 예약의 시각·종류를 고치거나 취소했다 되돌려도 글자까지 그대로다',
    async (state) => {
      await become(A)
      const id = await addAppt()
      await force('state = $1, done_at = now()', `stage = 'pre'`, [state])
      const before = (await msgs())[0]
      await become(A)
      await editAppt(id, { start_min: 960, kind_id: 'shock', kind_name: '충격파' })
      await editAppt(id, { status: 'cancel' })
      await editAppt(id, { status: 'auto' })
      const after = await msgs()
      expect(after[0]).toEqual(before)
      expect(after[1]).toMatchObject({ stage: 'day', state: 'wait', start_min: 960, kinds: '충격파' })
    },
  )
})

describe('AC-11310.5 신환에게 차트번호가 생김', SLOW, () => {
  it('AC-11310.5: 같은 날 그대로 차트번호만 채우면 새 줄 없이 사람 열쇠·차트번호만 바뀌고 보내지 않기·끝남이 이어진다', async () => {
    await become(A)
    const id = await addAppt({ ...NEWBIE })
    expect(await brief()).toEqual(['n:라마바 +3 pre wait', 'n:라마바 +3 day wait'])
    await force(`state = 'rec', done_at = due_at`, `stage = 'pre'`)
    await force(`state = 'skip'`, `stage = 'day'`)
    const before = await msgs()
    await become(A)
    await editAppt(id, { chart: '3001' })
    expect(await msgs()).toEqual(before.map((m) => ({ ...m, person: 'c:3001', chart: '3001' })))
  })

  it('AC-11310.5: 이름과 차트번호를 함께 고쳐도, 신환 이름 글자만 고쳐도 이어진다', async () => {
    await become(A)
    const id = await addAppt({ ...NEWBIE })
    await force(`state = 'skip'`, `stage = 'pre'`)
    await become(A)
    await editAppt(id, { name: '라마사' })
    expect(await brief()).toEqual(['n:라마사 +3 pre skip', 'n:라마사 +3 day wait'])
    await become(A)
    await editAppt(id, { name: '라마자', chart: '3001' })
    expect((await msgs()).map((m) => [m.person, m.name, m.chart, m.stage, m.state])).toEqual([
      ['c:3001', '라마자', '3001', 'pre', 'skip'],
      ['c:3001', '라마자', '3001', 'day', 'wait'],
    ])
  })

  it('AC-11310.5: 옛 이름으로 산 예약이 그날 더 있으면 옛 줄은 그분 것으로 남고 차트번호 줄이 새로 생긴다', async () => {
    await become(A)
    const id = await addAppt({ ...NEWBIE })
    await addAppt({ ...NEWBIE, start_min: 900 })
    await editAppt(id, { chart: '3001' })
    expect((await msgs()).map((m) => [m.person, m.stage, m.state, m.start_min])).toEqual([
      ['c:3001', 'pre', 'wait', 600],
      ['c:3001', 'day', 'wait', 600],
      ['n:라마바', 'pre', 'wait', 900],
      ['n:라마바', 'day', 'wait', 900],
    ])
  })

  it('AC-11310.5: 그 차트번호 줄이 이미 있으면 그 줄을 쓰고 옛 줄은 취소된다(고유 열쇠에 걸리지 않음)', async () => {
    await become(A)
    await addAppt({ chart: '3001', name: '라마바' })
    const id = await addAppt({ ...NEWBIE, start_min: 540 })
    await editAppt(id, { chart: '3001' })
    expect((await msgs()).map((m) => [m.person, m.stage, m.state, m.start_min])).toEqual([
      ['c:3001', 'pre', 'wait', 540],
      ['c:3001', 'day', 'wait', 540],
      ['n:라마바', 'pre', 'cancel', 540],
      ['n:라마바', 'day', 'cancel', 540],
    ])
    expect((await settingsOf())?.plan_failed_at).toBeNull()
  })

  it('AC-11310.5: 신환 두 분 줄을 한 문장으로 같은 차트번호로 바꿔도 실패하지 않는다', async () => {
    await become(A)
    await insertAppts([apptRow({ name: '하나', chart: null }), apptRow({ name: '둘', chart: null, start_min: 700 })])
    await db.query(`update public.calendar_appts set chart = '3001'`)
    expect((await settingsOf())?.plan_failed_at).toBeNull()
    expect((await msgs()).filter((m) => m.state === 'wait').map((m) => [m.person, m.stage, m.start_min])).toEqual([
      ['c:3001', 'pre', 600],
      ['c:3001', 'day', 600],
    ])
  })

  it('AC-11310.5: 차트번호가 있던 예약을 다른 분으로 바꾸면 이어 주지 않는다(끝난 기록이 다른 분 것이 되지 않음)', async () => {
    await become(A)
    const id = await addAppt()
    await force(`state = 'rec', done_at = now()`, `stage = 'pre'`)
    await become(A)
    await editAppt(id, { name: '사아자', chart: '7777' })
    expect(await brief()).toEqual(['c:1042 +3 pre rec', 'c:1042 +3 day cancel/moved', 'c:7777 +3 pre wait', 'c:7777 +3 day wait'])
  })
})

describe('AC-11310.6 환자 탭에서 만든 줄', SLOW, () => {
  it('AC-11310.6: 같은 분·같은 날 예약이 생기면 one 대기 줄은 취소(appt)되고 예약 줄만 남는다. 다른 날·다른 분 줄은 그대로다', async () => {
    await operator()
    for (const [chart, on] of [
      ['1042', day(3)],
      ['1042', day(4)],
      ['2000', day(3)],
    ]) {
      await db.query(
        `insert into public.kakao_msgs (hospital_id, person, chart, day, stage, template, due_at) values ($1, 'c:' || $2::text, $2::text, $3::date, 'one', 'inj', now() + interval '1 hour')`,
        [HA, chart, on],
      )
    }
    await become(A)
    await addAppt()
    expect(await brief()).toEqual(['c:1042 +3 pre wait', 'c:1042 +3 day wait', 'c:1042 +3 one cancel/appt', 'c:1042 +4 one wait', 'c:2000 +3 one wait'])
  })

  it('AC-11310.6: 이미 끝난 one 줄은 그대로이고, 예약 취소가 one 줄을 건드리지 않는다', async () => {
    await operator()
    await db.query(
      `insert into public.kakao_msgs (hospital_id, person, chart, day, stage, template, due_at, state) values ($1, 'c:1042', '1042', $2, 'one', 'inj', now(), 'rec')`,
      [HA, day(3)],
    )
    await become(A)
    const id = await addAppt()
    await editAppt(id, { status: 'cancel' })
    expect(await brief()).toEqual(['c:1042 +3 pre cancel/cancel', 'c:1042 +3 day cancel/cancel', 'c:1042 +3 one rec'])
  })
})
