import { createClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import type { KakaoSettings, KakaoTalkLink } from '@/types/kakao'
import {
  addLate,
  addOne,
  afterSave,
  claim,
  claimSend,
  claimTalk,
  deleteKakaoTemplate,
  KakaoStorageError,
  lastTestArrived,
  linkPc,
  listDayPeople,
  listKakaoDue,
  listKakaoLog,
  listSends,
  loadKakao,
  report,
  resume,
  saveKakaoBody,
  saveKakaoChannel,
  saveKakaoSettings,
  saveKakaoTemplate,
  sentToday,
  skip,
  startKakao,
  tickKakao,
} from './kakao'

// 카톡알림 저장 층(spec kakao-alimtalk design.md 3-3, TASK-7). 실제 Supabase에 붙지 않는다 — 진짜 postgrest-js에 가짜 fetch만 넣어
// 서버로 떠나는 요청(방법 · 주소 · 몸통) 전체를 본다. 권한 · 트리거 · 함수 속은 supabase/kakao*.rls.test.ts가 증명한다.
// 이름 · 차트번호 · 번호 · id는 모두 지어낸 것이다

type Sent = { method: string; path: string; query: Record<string, string[]>; body: unknown; raw: string }
const { state, supabaseBrowser } = vi.hoisted(() => {
  const state: { client: unknown } = { client: null }
  const supabaseBrowser = vi.fn(() => {
    if (state.client === null) throw new Error('env missing (secret detail)')
    return state.client
  })
  return { state, supabaseBrowser }
})
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

/** 답을 차례로 준다(마지막 답은 되풀이). Error면 연결 실패 */
function server(...replies: (unknown | Error | { status: number; error: unknown })[]) {
  const sent: Sent[] = []
  state.client = createClient('http://localhost:54321', 'fake-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input))
        const raw = `${init?.method} ${decodeURIComponent(url.href)} ${String(init?.body ?? '')}`
        const query: Record<string, string[]> = {}
        for (const key of new Set(url.searchParams.keys())) query[key] = url.searchParams.getAll(key)
        sent.push({ method: String(init?.method), path: url.pathname.replace('/rest/v1/', ''), query, body: init?.body == null ? undefined : JSON.parse(String(init.body)), raw })
        const reply = replies[Math.min(sent.length, replies.length) - 1]
        if (reply instanceof Error) throw reply
        if (typeof reply === 'object' && reply !== null && 'status' in reply && 'error' in reply) {
          return new Response(JSON.stringify(reply.error), { status: reply.status as number, headers: { 'content-type': 'application/json' } })
        }
        return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } })
      },
    },
  })
  return sent
}

const SECRET = 'secret detail 홍길동'
const DENIED = { status: 403, error: { message: SECRET, details: SECRET, hint: SECRET, code: '42501' } }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-14T14:20:00+09:00'))
})
afterEach(() => {
  state.client = null
  supabaseBrowser.mockClear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** 실패는 종류만 담은 KakaoStorageError고 DB가 준 글은 없다 */
async function caught(run: () => Promise<unknown>, kind: 'offline' | 'failed' = 'failed') {
  const thrown = await run().then(
    () => undefined,
    (e: unknown) => e,
  )
  expect(thrown).toBeInstanceOf(KakaoStorageError)
  const error = thrown as KakaoStorageError
  expect(error.kind).toBe(kind)
  expect(`${error.message} ${JSON.stringify(error)} ${String(error.cause)}`).not.toContain('secret')
}

const ID = '00000000-0000-4000-8000-000000000a01'
const ID2 = '00000000-0000-4000-8000-000000000a02'
const APPT = '00000000-0000-4000-8000-000000000b01'
const PC = '0123456789abcdef'
const CHANNEL = 'KA01PF_fake'
const SOLAPI = 'KA01TP_fake'
const TALK: KakaoTalkLink = { channelId: CHANNEL, vars: { 이름: '환자명' }, title: '내원 예정일 안내', sub: null }

const SETTINGS_ROW = {
  enabled: true,
  mode: 'rec',
  pre_at: '20:00:00',
  day_at: '08:00:00',
  confirm_default: true,
  day_limit: 300,
  kind_map: { dosu: { pre: 'pre', day: null }, inj: { pre: null, day: 'day' } },
  pc_tag: PC,
  seen_at: '2026-12-14T05:00:00.123456+00:00',
  paused_day: null,
  resumed_day: '2026-12-13',
  live_day: null,
  channel_id: null,
  channel_name: null,
}
// to_jsonb(k)로 오는 함수 답에는 화면이 안 쓰는 칸도 있다
const SETTINGS_JSON = { ...SETTINGS_ROW, hospital_id: ID2, plan_failed_at: null, replanned_at: null, created_at: '2026-12-12T00:00:00+00:00' }
const SETTINGS: KakaoSettings = {
  enabled: true,
  mode: 'rec',
  preAt: '20:00',
  dayAt: '08:00',
  confirmDefault: true,
  dayLimit: 300,
  kindMap: { dosu: { pre: 'pre', day: null }, inj: { pre: null, day: 'day' } },
  pcTag: PC,
  seenAt: '2026-12-14T05:00:00.123456+00:00',
  pausedDay: null,
  resumedDay: '2026-12-13',
  liveDay: null,
  channelId: null,
  channelName: null,
}
const templateRow = (t: (typeof DEFAULT_TEMPLATES)[number]) => ({ id: t.id, name: t.name, body: t.body, solapi_id: t.solapiId, talk: t.talk, builtin: t.builtin, sort: t.sort })

const MSG_ROW = {
  id: ID,
  person: 'c:1042',
  chart: '1042',
  name: '가짜환자',
  day: '2026-12-15',
  stage: 'pre',
  start_min: 600,
  kinds: '도수',
  template: 'pre',
  appt_id: APPT,
  due_at: '2026-12-14T11:00:00+00:00',
  state: 'wait',
  why: null,
  msg_type: null,
  code: null,
  done_at: null,
}
const MSG = {
  id: ID,
  person: 'c:1042',
  chart: '1042',
  name: '가짜환자',
  day: '2026-12-15',
  stage: 'pre',
  start: 600,
  kinds: '도수',
  template: 'pre',
  dueAt: '2026-12-14T11:00:00+00:00',
  state: 'wait',
  why: null,
  type: null,
  code: null,
  doneAt: null,
  apptId: APPT,
}
const MSG_COLUMNS = 'id,person,chart,name,day,stage,start_min,kinds,template,appt_id,due_at,state,why,msg_type,code,done_at'

describe('읽기', () => {
  it('AC-11319.3: loadKakao는 설정 열네 칸 · 문구 일곱 칸만 읽고 병원 id · 전화 칸을 묻지 않는다', async () => {
    const sent = server([SETTINGS_ROW], DEFAULT_TEMPLATES.map(templateRow))
    expect(await loadKakao()).toEqual({ settings: SETTINGS, templates: DEFAULT_TEMPLATES })
    expect(sent.map(({ method, path, query }) => ({ method, path, query }))).toEqual([
      {
        method: 'GET',
        path: 'kakao_settings',
        query: { select: ['enabled,mode,pre_at,day_at,confirm_default,day_limit,kind_map,pc_tag,seen_at,paused_day,resumed_day,live_day,channel_id,channel_name'] },
      },
      { method: 'GET', path: 'kakao_templates', query: { select: ['id,name,body,solapi_id,talk,builtin,sort'], order: ['sort.asc,id.asc'] } },
    ])
  })

  it('AC-11301.4: 설정 줄이 없는(안 켠) 의원은 null이고 문구를 묻지 않는다', async () => {
    const sent = server([])
    expect(await loadKakao()).toBeNull()
    expect(sent).toHaveLength(1)
  })

  it('AC-11307.3: 틀린 설정 줄은 안 켠 의원처럼 보이지 않게 failed, 종류 칸의 틀린 값은 DB처럼 처음 문구로 읽는다', async () => {
    for (const bad of [{ mode: 'all' }, { live_day: '어제' }, { pre_at: '25:00:00' }, { day_limit: '300' }, { pc_tag: 'x' }, { kind_map: [] }, { paused_day: '어제' }, { channel_id: 'KA 01' }, { channel_name: 1 }]) {
      server([{ ...SETTINGS_ROW, ...bad }])
      await caught(loadKakao)
    }
    server([{ ...SETTINGS_ROW, kind_map: { dosu: { pre: 'BAD ID' }, inj: 'x', shock: { pre: null, day: 'abc' } } }], [])
    expect((await loadKakao())?.settings.kindMap).toEqual({ dosu: { pre: 'pre', day: 'day' }, inj: { pre: 'pre', day: 'day' }, shock: { pre: null, day: 'abc' } })
  })

  it('AC-11324.6: 이은 문구는 채널 · 빈칸 짝 · 제목 둘을 새로 만들어 주고, 짝이 안 맞는 줄은 뺀다', async () => {
    const row = { ...templateRow(DEFAULT_TEMPLATES[1]!), solapi_id: SOLAPI, talk: TALK }
    server([SETTINGS_ROW], [
      row,
      { ...row, id: 'a1', talk: null },
      { ...row, id: 'a2', solapi_id: null },
      { ...row, id: 'a3', talk: { ...TALK, vars: { 이름: '생년월일' } } },
      { ...row, id: 'a4', talk: { ...TALK, vars: ['환자명'] } },
      { ...row, id: 'a5', talk: { ...TALK, channelId: 1 } },
      { ...row, id: 'a6', talk: { ...TALK, title: 1 } },
      { ...row, id: 'a7', talk: 'x' },
    ])
    expect((await loadKakao())?.templates).toEqual([{ ...DEFAULT_TEMPLATES[1], solapiId: SOLAPI, talk: TALK }])
  })

  it('AC-11302.5: listKakaoDue는 오늘부터 그날까지 대기 · 보내는 중 · 보내지 않기 줄을 이른 차례로 읽고 틀린 줄은 뺀다', async () => {
    const sent = server([MSG_ROW, { ...MSG_ROW, id: ID2, stage: 'live' }, { ...MSG_ROW, id: ID2, due_at: '곧' }, { ...MSG_ROW, id: ID2, state: 'skip', name: null }])
    expect(await listKakaoDue('2026-12-21')).toEqual([MSG, { ...MSG, id: ID2, state: 'skip', name: null }])
    expect(sent[0]).toMatchObject({
      method: 'GET',
      path: 'kakao_msgs',
      query: { select: [MSG_COLUMNS], state: ['in.(wait,going,skip)'], due_day: ['gte.2026-12-14', 'lte.2026-12-21'], order: ['due_at.asc,id.asc'] },
    })
    await caught(() => listKakaoDue('2026-12-13'))
  })

  it('AC-11302.8: 오실 날을 주면 그날 오실 분의 줄만 묻는다. 없는 날은 보내지 않는다', async () => {
    const sent = server([MSG_ROW])
    expect(await listKakaoDue('2027-02-02', '2027-02-02')).toEqual([MSG])
    expect(sent[0]!.query).toMatchObject({ day: ['eq.2027-02-02'], due_day: ['gte.2026-12-14', 'lte.2027-02-02'] })
    await caught(() => listKakaoDue('2027-02-02', '내일'))
    expect(sent).toHaveLength(1)
  })

  it('AC-11304.1: listKakaoLog는 그 기간(한국 날짜)에 끝난 줄을 새것부터 1,000줄씩 나눠 모두 읽는다', async () => {
    const row = (n: number) => ({ ...MSG_ROW, id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, state: 'rec', done_at: MSG_ROW.due_at })
    const all = Array.from({ length: 2_003 }, (_, n) => row(n))
    const sent = server(all.slice(0, 1_000), all.slice(1_000, 2_000), all.slice(2_000))
    const found = await listKakaoLog('2026-12-14', '2026-12-20')
    expect(found).toHaveLength(2_003)
    expect(found[0]).toMatchObject({ state: 'rec', doneAt: MSG_ROW.due_at })
    expect(sent.map(({ query }) => [query.offset?.[0] ?? '0', query.limit?.[0]])).toEqual([
      ['0', '1000'],
      ['1000', '1000'],
      ['2000', '1000'],
    ])
    expect(sent[0]).toMatchObject({
      path: 'kakao_msgs',
      query: { select: [MSG_COLUMNS], done_at: ['gte.2026-12-14T00:00:00+09:00', 'lt.2026-12-21T00:00:00+09:00'], order: ['done_at.desc,id.asc'] },
    })
    await caught(() => listKakaoLog('2026-12-20', '2026-12-14'))
  })

  it('AC-11304.1: 한 쪽이라도 실패하거나 목록이 아니면 반쪽 목록 대신 failed', async () => {
    server(Array.from({ length: 1_000 }, () => MSG_ROW), DENIED)
    await caught(() => listKakaoLog('2026-12-14', '2026-12-14'))
    server({ not: 'a list' })
    await caught(() => listKakaoDue('2026-12-21'))
  })

  it('AC-11317.3: listDayPeople은 그날 산 예약과 이미 만든 예정일 줄의 차트번호만 읽는다(이름 · 메모를 묻지 않음)', async () => {
    const sent = server([{ chart: ' 1042' }, { chart: '1042' }, { chart: '가' }, { chart: '76' }], [
      { chart: '3120', due_at: '2026-12-12T11:00:00+00:00' },
      { chart: null, due_at: '2026-12-12T11:00:00+00:00' },
    ])
    expect(await listDayPeople('2026-12-15')).toEqual({ appts: ['1042', '76'], made: [{ chart: '3120', dueAt: '2026-12-12T11:00:00+00:00' }] })
    expect(sent.map(({ path, query }) => ({ path, query }))).toEqual([
      {
        path: 'calendar_appts',
        query: { select: ['chart'], day: ['eq.2026-12-15'], status: ['eq.auto'], auto: ['is.null'], g_gone: ['is.false'], chart: ['not.is.null'] },
      },
      { path: 'kakao_msgs', query: { select: ['chart,due_at'], day: ['eq.2026-12-15'], stage: ['eq.one'], state: ['not.in.(cancel,skip)'] } },
    ])
    await caught(() => listDayPeople('내일'))
  })
})

describe('시작 · 맞추기 · 멈춤 · 보내는 PC', () => {
  it('AC-11301.4: startKakao · tickKakao · resume · linkPc는 정해 둔 함수 하나를 부르고 설정 줄을 준다', async () => {
    const sent = server(SETTINGS_JSON)
    expect(await startKakao()).toEqual(SETTINGS)
    expect(await tickKakao(null)).toEqual(SETTINGS)
    expect(await tickKakao(PC)).toEqual(SETTINGS)
    expect(await resume()).toEqual(SETTINGS)
    expect(await linkPc(PC)).toEqual(SETTINGS)
    expect(sent.map(({ method, path, body }) => [method, path, body])).toEqual([
      ['POST', 'rpc/kakao_start', {}],
      ['POST', 'rpc/kakao_tick', { p_pc: null }],
      ['POST', 'rpc/kakao_tick', { p_pc: PC }],
      ['POST', 'rpc/kakao_resume', {}],
      ['POST', 'rpc/kakao_link', { p_pc: PC }],
    ])
  })

  it('AC-11301.4: 안 켠 의원의 tick은 null, 시작 · 잇기의 null 답은 failed', async () => {
    server(null)
    expect(await tickKakao(null)).toBeNull()
    await caught(startKakao)
    await caught(resume)
    await caught(() => linkPc(PC))
  })

  it('AC-11308.4: 보내는 PC 표시가 무작위 16자리 꼴이 아니면 보내지 않는다(열쇠 · 번호가 실릴 자리가 없음)', async () => {
    const sent = server(SETTINGS_JSON)
    for (const bad of ['', '01012345678', 'NCSKEY0123456789', `${PC}0`]) {
      await caught(() => tickKakao(bad))
      await caught(() => linkPc(bad))
      await caught(() => claim(bad))
    }
    expect(sent).toHaveLength(0)
  })
})

describe('설정 · 문구 저장', () => {
  it('AC-11307.3: saveKakaoSettings는 받은 칸만 여섯 칸 이름으로 고치고 저장된 설정을 준다', async () => {
    const sent = server([{ ...SETTINGS_ROW, pre_at: '19:30:00' }])
    expect(await saveKakaoSettings({ preAt: '19:30', dayAt: '07:00', confirmDefault: false, dayLimit: 200 })).toEqual({ ...SETTINGS, preAt: '19:30' })
    expect(sent[0]).toMatchObject({ method: 'PATCH', path: 'kakao_settings', query: { enabled: ['is.true'] } })
    expect(sent[0]?.body).toEqual({ pre_at: '19:30', day_at: '07:00', confirm_default: false, day_limit: 200 })

    await saveKakaoSettings({ mode: 'me' })
    await saveKakaoSettings({ kindMap: { dosu: { pre: 'pre', day: null, phone: '010-0000-1234' } as never } })
    expect(sent.slice(1).map(({ body }) => body)).toEqual([{ mode: 'me' }, { kind_map: { dosu: { pre: 'pre', day: null } } }])
  })

  it('AC-11307.1: 틀린 값 · 모르는 방식 · 빈 patch · 바로 고칠 수 없는 칸은 보내지 않는다', async () => {
    const sent = server([SETTINGS_ROW])
    const bads: unknown[] = [
      {},
      { mode: 'all' as never },
      { preAt: '05:59' },
      { dayAt: '22:01' },
      { preAt: '8:00' },
      { dayLimit: 0 },
      { dayLimit: 1_001 },
      { dayLimit: 10.5 },
      { confirmDefault: 'yes' },
      { kindMap: { dosu: { pre: 'BAD ID', day: null } } },
      { kindMap: { dosu: { pre: 'pre' } } },
      { pcTag: PC },
      { enabled: false },
    ]
    for (const bad of bads) await caught(() => saveKakaoSettings(bad as never))
    expect(sent).toHaveLength(0)
  })

  it('AC-11307.3: 고친 줄이 없으면(꺼짐 · 권한 없음) 저장됐다고 하지 않는다', async () => {
    server([])
    await caught(() => saveKakaoSettings({ mode: 'rec' }))
  })

  it('AC-11319.3: 문구는 넣기와 고치기를 따로 부른다 — 고치기 몸통에 id가 없고 칸은 다섯뿐이다', async () => {
    const draft = { name: ' 휴진 안내 ', body: '{환자명}님, 안내예요', solapiId: ' ', talk: null, sort: 5 }
    const saved = { id: 'abc', name: '휴진 안내', body: draft.body, solapi_id: null, talk: null, builtin: false, sort: 5 }
    const sent = server([saved])
    const result = { id: 'abc', name: '휴진 안내', body: draft.body, solapiId: null, talk: null, builtin: false, sort: 5 }
    expect(await saveKakaoTemplate({ id: null, ...draft, phone: '01012345678' } as never)).toEqual(result)
    const typed = { ...TALK, vars: { 이름: '환자명' }, phone: '01012345678' } as KakaoTalkLink
    expect(await saveKakaoTemplate({ id: 'abc', ...draft, solapiId: SOLAPI, talk: typed })).toEqual(result)
    expect(sent[0]).toMatchObject({ method: 'POST', path: 'kakao_templates' })
    expect(sent[0]?.body).toEqual({ id: expect.stringMatching(/^[a-z0-9]{1,20}$/), name: '휴진 안내', body: draft.body, solapi_id: null, talk: null, sort: 5 })
    expect(sent[1]).toMatchObject({ method: 'PATCH', path: 'kakao_templates', query: { id: ['eq.abc'] } })
    // AC-11324.6: 솔라피 문구 번호 · 채널 번호 · 빈칸 짝 · 제목 둘 · 우리 칸으로 바꾼 글만 남는다
    expect(sent[1]?.body).toEqual({ name: '휴진 안내', body: draft.body, solapi_id: SOLAPI, talk: TALK, sort: 5 })
    // 있는 문구를 덮는 방식(upsert)이 아니다
    expect(sent[0]?.query.on_conflict).toBeUndefined()
  })

  it('AC-11322.2: 미리 보기의 [문구 고치기]는 글 칸만 보낸다 — 그 사이 다른 PC가 바꾼 이름 · 솔라피 번호 · 차례를 덮지 않는다', async () => {
    const row = { id: 'pre', name: '다른 PC가 바꾼 이름', body: '{환자명}님 내일 오세요', solapi_id: null, talk: null, builtin: true, sort: 1 }
    const sent = server([row])
    expect(await saveKakaoBody('pre', row.body)).toEqual({ id: 'pre', name: row.name, body: row.body, solapiId: null, talk: null, builtin: true, sort: 1 })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ method: 'PATCH', path: 'kakao_templates', query: { id: ['eq.pre'], talk: ['is.null'] } }) // 그 사이 이은 문구의 글은 덮지 않는다(AC-11324.5)
    expect(sent[0]?.body).toEqual({ body: row.body })
    const none = server([])
    await caught(() => saveKakaoBody('pre', '글')) // 그 사이 지워진 문구
    expect(none).toHaveLength(1)
    for (const [id, body] of [['BAD ID', '글'], ['pre', ''], ['pre', '가'.repeat(1_001)], ['pre', '{주민번호}']] as const) await caught(() => saveKakaoBody(id, body))
    expect(none).toHaveLength(1)
  })

  it('AC-11328.2 · AC-11328.3: 지우기는 그 문구 하나만 지우고 지웠으면 참이다. 0줄이면 다시 읽어 이미 없으면 참, 아직 있으면(쓰는 중) 거짓이다', async () => {
    const gone = server([{ id: 'more1' }])
    expect(await deleteKakaoTemplate('more1')).toBe(true)
    expect(gone).toHaveLength(1)
    expect(gone[0]).toMatchObject({ method: 'DELETE', path: 'kakao_templates', query: { id: ['eq.more1'], select: ['id'] } })
    expect(gone[0]?.body).toBeUndefined()
    const used = server([], [{ id: 'more1' }])
    expect(await deleteKakaoTemplate('more1')).toBe(false)
    expect(used[1]).toMatchObject({ method: 'GET', path: 'kakao_templates', query: { id: ['eq.more1'], select: ['id'] } })
    server([], [])
    expect(await deleteKakaoTemplate('more1')).toBe(true) // 다른 PC가 먼저 지움
  })

  it('AC-11328.2: 번호 꼴이 아니면 보내지 않고, 거부 · 끊김은 실패다', async () => {
    const sent = server([])
    for (const id of ['', 'BAD ID', '+']) await caught(() => deleteKakaoTemplate(id))
    expect(sent).toHaveLength(0)
    server(DENIED)
    await caught(() => deleteKakaoTemplate('more1'))
  })

  it('AC-11305.3: 이름 · 글 한도, 모르는 칸이 있는 문구는 보내지 않는다', async () => {
    const sent = server([])
    const ok = { id: null, name: '이름', body: '글', solapiId: null, talk: null, sort: 5 }
    for (const bad of [{ name: '' }, { name: '가'.repeat(21) }, { body: '' }, { body: '가'.repeat(1_001) }, { body: '{주민번호}' }, { solapiId: 'K'.repeat(61), talk: TALK }, { sort: -1 }, { sort: 1_000 }, { id: 'BAD ID' }]) {
      await caught(() => saveKakaoTemplate({ ...ok, ...bad }))
    }
    expect(sent).toHaveLength(0)
  })

  it('AC-11324.6: 솔라피 번호만 · 이음만 · 틀린 짝 · 짝이 덜 맞아 빈칸이 남은 글은 보내지 않는다', async () => {
    const sent = server([])
    const ok = { id: 'pre', name: '이름', body: '{환자명}님', solapiId: SOLAPI, talk: TALK, sort: 5 }
    const bads: unknown[] = [
      { talk: null },
      { talk: undefined },
      { solapiId: null },
      { solapiId: '문구 번호' },
      { talk: { ...TALK, channelId: '채널' } },
      { talk: { ...TALK, vars: { 이름: '생년월일' } } },
      { talk: { ...TALK, vars: { 이름: undefined } } },
      { talk: { ...TALK, title: 1 } },
      { body: '{환자명}님 #{예약일시}에 오세요' },
    ]
    // 마지막 것은 '예약일시'가 우리 칸과 이름이 같아 문구 검사만으로는 안 걸린다
    for (const bad of bads) await caught(() => saveKakaoTemplate({ ...ok, ...(bad as object) }))
    expect(sent).toHaveLength(0)
  })

  it('AC-11323.3: saveKakaoChannel은 채널 번호 · 이름 두 칸만 고친다. 이름은 40자까지 자르고, null이면 둘 다 비운다', async () => {
    const sent = server([{ ...SETTINGS_ROW, channel_id: CHANNEL, channel_name: '가짜의원' }])
    expect(await saveKakaoChannel({ id: CHANNEL, name: ' 가짜의원 ', searchId: '@가짜', phone: '01012345678' } as never)).toEqual({ ...SETTINGS, channelId: CHANNEL, channelName: '가짜의원' })
    await saveKakaoChannel({ id: CHANNEL, name: '가'.repeat(60) })
    await saveKakaoChannel(null)
    expect(sent[0]).toMatchObject({ method: 'PATCH', path: 'kakao_settings', query: { enabled: ['is.true'] } })
    expect(sent.map(({ body }) => body)).toEqual([
      { channel_id: CHANNEL, channel_name: '가짜의원' },
      { channel_id: CHANNEL, channel_name: '가'.repeat(40) },
      { channel_id: null, channel_name: null },
    ])
    for (const bad of [{ id: '채널', name: '가' }, { id: '', name: '가' }, { id: 'K'.repeat(65), name: '가' }, { id: CHANNEL, name: ' ' }]) await caught(() => saveKakaoChannel(bad))
    expect(sent).toHaveLength(3)
    server([])
    await caught(() => saveKakaoChannel(null))
  })
})

describe('보낼 줄', () => {
  it('AC-11302.5: skip은 줄 id와 참 · 거짓만 보내고 그 줄의 지금 상태를 준다', async () => {
    const sent = server('skip', 'wait', null)
    expect(await skip(ID, true)).toBe('skip')
    expect(await skip(ID, false)).toBe('wait')
    expect(await skip(ID, false)).toBeNull()
    expect(sent.map(({ path, body }) => [path, body])).toEqual([
      ['rpc/kakao_skip', { p_id: ID, p_skip: true }],
      ['rpc/kakao_skip', { p_id: ID, p_skip: false }],
      ['rpc/kakao_skip', { p_id: ID, p_skip: false }],
    ])
    server('live')
    await caught(() => skip(ID, true))
    await caught(() => skip('1', true))
  })

  it('AC-11319.3: afterSave는 예약 id · 확정 안내 · 보내지 않을 단계만 보낸다', async () => {
    const sent = server(null)
    await afterSave(APPT, true, ['day'])
    await afterSave(APPT, false, [])
    expect(sent.map(({ path, body }) => [path, body])).toEqual([
      ['rpc/kakao_after_save', { p_appt: APPT, p_confirm: true, p_skip: ['day'] }],
      ['rpc/kakao_after_save', { p_appt: APPT, p_confirm: false, p_skip: [] }],
    ])
    await caught(() => afterSave(APPT, true, ['ok' as never]))
    await caught(() => afterSave('', true, []))
    expect(sent).toHaveLength(2)
  })

  it('AC-11317.3: addOne은 차트번호 · 오실 날 · 문구 id만 보낸다(이름 · 전화 · 원장님이 쓴 말이 주소에도 몸통에도 없음)', async () => {
    const sent = server({ made: 2, appt: 1, again: 0 })
    const rows = [
      { chart: ' 2204 ', template: 'inj', name: '박민서', phone: '010-1234-5678', said: '화요일 3차 주사', birth: '930710' },
      { chart: '587', template: 'fu', name: '이도윤', phone: '01098765432', said: '2주 뒤 재진', birth: '840101' },
      { chart: '76', template: 'fu', name: '정민호', phone: '051-123-1105', said: '화요일 재진', birth: '551231' },
    ]
    expect(await addOne('2026-12-15', 'pre', rows)).toEqual({ made: 2, appt: 1, again: 0 })
    expect(sent.map(({ path, query, body }) => ({ path, query, body }))).toEqual([
      {
        path: 'rpc/kakao_add_one',
        query: {},
        body: {
          p_day: '2026-12-15',
          p_when: 'pre',
          p_items: [
            { chart: '2204', template: 'inj' },
            { chart: '587', template: 'fu' },
            { chart: '76', template: 'fu' },
          ],
        },
      },
    ])
    for (const { name, phone, said, birth } of rows) for (const secret of [name, phone, phone.replaceAll('-', ''), said, birth]) expect(sent[0]?.raw).not.toContain(secret)
  })

  it('AC-11317.3: 200명이 넘으면 나눠 보내고 더한다. 0명 · 틀린 차트번호 · 문구는 보내지 않는다', async () => {
    const sent = server({ made: 200, appt: 0, again: 0 }, { made: 3, appt: 1, again: 1 })
    const items = Array.from({ length: 205 }, (_, n) => ({ chart: String(n + 1), template: 'fu' }))
    expect(await addOne('2026-12-15', 'now', items)).toEqual({ made: 203, appt: 1, again: 1 })
    expect(sent.map(({ body }) => (body as { p_items: unknown[] }).p_items.length)).toEqual([200, 5])

    const none = server({ made: 0, appt: 0, again: 0 })
    await caught(() => addOne('2026-12-15', 'now', []))
    await caught(() => addOne('내일', 'now', items))
    await caught(() => addOne('2026-12-15', 'soon' as never, items))
    for (const bad of [{ chart: '신환', template: 'fu' }, { chart: '01012345678', template: 'fu' }, { chart: '1', template: 'FU!' }]) await caught(() => addOne('2026-12-15', 'now', [items[0]!, bad]))
    expect(none).toHaveLength(0)
    server({ made: 1 })
    await caught(() => addOne('2026-12-15', 'now', items.slice(0, 1)))
  })
})

describe('AC-11321.5 정기 주사에서 고른 분 보낼 줄 만들기', () => {
  const PEOPLE = [
    { chart: ' 2204 ', day: '2026-10-08', template: 'late', name: '박민서', phone: '010-1234-5678', evidence: '비타민D 주사 3개월' },
    { chart: '587', day: '2026-12-20', template: 'inj', name: '이도윤', phone: '01098765432', evidence: '연골주사 1주' },
  ]

  it('AC-11321.5: 차트번호 · 예정일 · 문구 id만 보낸다(이름 · 전화 · 근거 문구가 주소에도 몸통에도 없음). 지금이면 보낼 날이 없다', async () => {
    const sent = server({ made: 2, appt: 0, again: 0 })
    expect(await addLate({ when: 'now' }, PEOPLE)).toEqual({ made: 2, appt: 0, again: 0 })
    await addLate({ when: 'pre', day: '2026-12-14' }, PEOPLE)
    const items = [
      { chart: '2204', day: '2026-10-08', template: 'late' },
      { chart: '587', day: '2026-12-20', template: 'inj' },
    ]
    expect(sent.map(({ path, query, body }) => ({ path, query, body }))).toEqual([
      { path: 'rpc/kakao_add_late', query: {}, body: { p_send: null, p_when: 'now', p_items: items } },
      { path: 'rpc/kakao_add_late', query: {}, body: { p_send: '2026-12-14', p_when: 'pre', p_items: items } },
    ])
    for (const one of sent) for (const { name, phone, evidence } of PEOPLE) for (const secret of [name, phone, phone.replaceAll('-', ''), evidence]) expect(one.raw).not.toContain(secret)
  })

  it('AC-11321.5: 200명이 넘으면 나눠 보내고 더한다. 0명 · 틀린 차트번호 · 날짜 · 문구 · 보낼 때는 보내지 않는다', async () => {
    const sent = server({ made: 200, appt: 0, again: 0 }, { made: 3, appt: 1, again: 1 })
    const items = Array.from({ length: 205 }, (_, n) => ({ chart: String(n + 1), day: '2026-10-08', template: 'late' }))
    expect(await addLate({ when: 'now' }, items)).toEqual({ made: 203, appt: 1, again: 1 })
    expect(sent.map(({ body }) => (body as { p_items: unknown[] }).p_items.length)).toEqual([200, 5])

    const none = server({ made: 0, appt: 0, again: 0 })
    const one = items[0]!
    await caught(() => addLate({ when: 'now' }, []))
    await caught(() => addLate({ when: 'day', day: '내일' }, [one]))
    await caught(() => addLate({ when: 'soon', day: '2026-12-15' } as never, [one]))
    for (const bad of [{ ...one, chart: '01012345678' }, { ...one, chart: '신환' }, { ...one, day: '2026-02-31' }, { ...one, template: 'LATE!' }]) await caught(() => addLate({ when: 'now' }, [one, bad]))
    expect(none).toHaveLength(0)
    server({ made: 1 })
    await caught(() => addLate({ when: 'now' }, [one]))
    server(DENIED)
    await caught(() => addLate({ when: 'now' }, [one]))
  })

  it('AC-11302.9: 단계가 late인 줄도 읽는다(모르는 단계로 버리지 않는다)', async () => {
    server([{ ...MSG_ROW, stage: 'late', template: 'late', name: null, start_min: null, kinds: null, appt_id: null, day: '2026-10-08' }])
    expect((await listKakaoDue('2026-12-21')).map((m) => [m.stage, m.day])).toEqual([['late', '2026-10-08']])
  })
})

describe('시험 문자 차지 · 적기', () => {
  const CLAIMED = { ...MSG_ROW, state: 'going', mode: 'me', due_day: '2026-12-14', claimed_at: '2026-12-14T11:00:01+00:00', created_at: '2026-12-13T00:00:00+00:00', body: '{환자명}님', solapi_id: null, talk: null }

  it('AC-11312.1: claim은 차지한 줄과 문구 글을 주고, 줄 것이 없으면 null이다', async () => {
    const sent = server(CLAIMED, { ...CLAIMED, person: 't:000000000000', chart: null, name: null, stage: 'test', start_min: null, kinds: null, appt_id: null }, null)
    expect(await claim(PC)).toEqual({ msg: { ...MSG, state: 'going' }, body: '{환자명}님', solapiId: null, talk: null })
    expect((await claim(PC, true))?.msg).toMatchObject({ stage: 'test', name: null, chart: null })
    expect(await claim(PC)).toBeNull()
    expect(sent.map(({ path, body }) => [path, body])).toEqual([
      ['rpc/kakao_claim', { p_pc: PC, p_test: false }],
      ['rpc/kakao_claim', { p_pc: PC, p_test: true }],
      ['rpc/kakao_claim', { p_pc: PC, p_test: false }],
    ])
    server({ ...CLAIMED, body: undefined })
    await caught(() => claim(PC))
  })

  it('AC-11327.3: 이은 문구의 줄은 솔라피 문구 번호 · 이음을 함께 준다. 둘이 안 맞으면 failed다', async () => {
    server({ ...CLAIMED, solapi_id: SOLAPI, talk: TALK })
    expect(await claim(PC)).toEqual({ msg: { ...MSG, state: 'going' }, body: '{환자명}님', solapiId: SOLAPI, talk: TALK })
    for (const bad of [{ talk: TALK }, { solapi_id: SOLAPI }, { solapi_id: SOLAPI, talk: { ...TALK, vars: null } }]) {
      server({ ...CLAIMED, ...bad })
      await caught(() => claim(PC))
    }
  })

  it('AC-11327.3: claimTalk은 PC 표시 · 문구 id만 보내 그 문구의 시험 줄을 차지한다. 줄 것이 없으면 null이다', async () => {
    const sent = server({ ...CLAIMED, stage: 'test', template: 'fu', solapi_id: SOLAPI, talk: TALK }, null)
    expect(await claimTalk(PC, 'fu')).toMatchObject({ msg: { stage: 'test', template: 'fu' }, solapiId: SOLAPI, talk: TALK })
    expect(await claimTalk(PC, 'fu')).toBeNull()
    expect(sent.map(({ path, body }) => [path, body])).toEqual(Array.from({ length: 2 }, () => ['rpc/kakao_claim_talk', { p_pc: PC, p_template: 'fu' }]))
    await caught(() => claimTalk('01012345678', 'fu'))
    await caught(() => claimTalk(PC, 'BAD ID'))
    expect(sent).toHaveLength(2)
    server(DENIED)
    await caught(() => claimTalk(PC, 'fu'))
  })

  it('AC-11326.3: 카톡으로 보낸 결과(ATA)를 적고 기록에서 읽는다', async () => {
    const sent = server(true)
    expect(await report(ID, PC, { sent: true, arrived: true, type: 'ATA', code: null })).toBe(true)
    expect(sent[0]?.body).toEqual({ p_id: ID, p_pc: PC, p_arrived: true, p_type: 'ATA', p_code: null })
    server([{ ...MSG_ROW, state: 'arrived', msg_type: 'ATA', done_at: MSG_ROW.due_at }])
    expect((await listKakaoLog('2026-12-14', '2026-12-14')).map((m) => m.type)).toEqual(['ATA'])
  })

  it('AC-11312.2: report는 안 보냈으면(sent 거짓) 문자 종류를 null로 준다 — 보내는 중 끊김이 확인 못 함이 되게', async () => {
    const sent = server(true)
    expect(await report(ID, PC, { sent: true, arrived: true, type: 'LMS', code: null })).toBe(true)
    await report(ID, PC, { sent: false, arrived: false, type: 'LMS', code: 'E-KAKAO-NET' })
    await report(ID, PC, { sent: false, arrived: true, type: 'SMS', code: 'E-KAKAO-MONEY' })
    // 안 보냈는데 번호가 없으면 DB가 '보냄'으로 적지 않게 실패 번호를 준다
    await report(ID, PC, { sent: false, arrived: false, type: null, code: null })
    expect(sent.every(({ path }) => path === 'rpc/kakao_report')).toBe(true)
    expect(sent.map(({ body }) => body)).toEqual([
      { p_id: ID, p_pc: PC, p_arrived: true, p_type: 'LMS', p_code: null },
      { p_id: ID, p_pc: PC, p_arrived: false, p_type: null, p_code: 'E-KAKAO-NET' },
      { p_id: ID, p_pc: PC, p_arrived: false, p_type: null, p_code: 'E-KAKAO-MONEY' },
      { p_id: ID, p_pc: PC, p_arrived: false, p_type: null, p_code: 'E-KAKAO-FAILED' },
    ])
    server(false)
    expect(await report(ID, PC, { sent: true, arrived: false, type: 'SMS', code: null })).toBe(false)
    server(null)
    await caught(() => report(ID, PC, { sent: true, arrived: false, type: 'SMS', code: null }))
  })

  it('AC-11308.4: 오류 번호 꼴이 아닌 글(열쇠 · 전화)은 보내지 않는다', async () => {
    const sent = server(true)
    await caught(() => report(ID, PC, { sent: false, arrived: false, type: null, code: '01012345678' }))
    await caught(() => report(ID, PC, { sent: true, arrived: false, type: 'MMS' as never, code: null }))
    expect(sent).toHaveLength(0)
  })
})

// ── 환자에게 보내기(spec kakao-fu-send TASK-3). 서버로 가는 것은 PC 표시 · 명단 종류 · 차트번호 · 날 · 문구 id뿐이다 ──────────
describe('환자에게 보내기(kakao-fu-send)', () => {
  const TAKEN = { ...MSG_ROW, name: null, stage: 'send', start_min: null, kinds: null, appt_id: null, template: 'fu', state: 'going', mode: 'live', src: 'fu', why: null, due_day: '2026-12-14', claimed_at: '2026-12-14T05:20:01+00:00', body: '{환자명}님', solapi_id: SOLAPI, talk: TALK }

  it('AC-15001.2: 방식 live를 읽고 저장하며 처음 켠 날(live_day)을 준다', async () => {
    const sent = server([{ ...SETTINGS_ROW, mode: 'live', live_day: '2026-12-15' }], [])
    expect((await loadKakao())?.settings).toMatchObject({ mode: 'live', liveDay: '2026-12-15' })
    const saved = server([{ ...SETTINGS_ROW, mode: 'live', live_day: '2026-12-15' }])
    expect((await saveKakaoSettings({ mode: 'live' })).mode).toBe('live')
    expect(saved[0]?.body).toEqual({ mode: 'live' })
    expect(sent).toHaveLength(2)
  })

  it('AC-15006.2: claimSend는 PC 표시 · 명단 종류 · 차트번호 · 날 · 문구 id만 보내고, why: null이 든 성공 줄을 차지한 줄로 읽는다', async () => {
    const sent = server(TAKEN)
    expect(await claimSend(PC, 'fu', '1042', '2026-12-15', 'fu')).toMatchObject({ msg: { id: ID, stage: 'send', chart: '1042', name: null }, body: '{환자명}님', solapiId: SOLAPI, talk: TALK })
    expect(sent.map(({ path, body }) => [path, body])).toEqual([['rpc/kakao_send_claim', { p_pc: PC, p_src: 'fu', p_chart: '1042', p_day: '2026-12-15', p_template: 'fu' }]])
  })

  it.each(['off', 'night', 'appt', 'again', 'limit'] as const)('AC-15002.1: 못 차지하면 까닭 %s를 준다', async (why) => {
    server({ why })
    expect(await claimSend(PC, 'recall', '1042', '2026-12-15', 'inj')).toEqual({ why })
  })

  it('AC-15002.6: 모르는 까닭 · 빈 답 · 이음 없는 줄은 failed이고, 꼴이 틀린 값은 보내지 않는다', async () => {
    for (const bad of [{ why: 'nope' }, null, { why: null }, { ...TAKEN, solapi_id: null, talk: null }, { ...TAKEN, stage: 'test' }, { ...TAKEN, chart: '77' }]) {
      server(bad)
      await caught(() => claimSend(PC, 'fu', '1042', '2026-12-15', 'fu'))
    }
    const sent = server(TAKEN)
    await caught(() => claimSend('x', 'fu', '1042', '2026-12-15', 'fu'))
    await caught(() => claimSend(PC, 'lapsed' as never, '1042', '2026-12-15', 'fu'))
    await caught(() => claimSend(PC, 'fu', '01012341101', '2026-12-15', 'fu'))
    await caught(() => claimSend(PC, 'fu', '김하늘', '2026-12-15', 'fu'))
    await caught(() => claimSend(PC, 'fu', '1042', '12-15', 'fu'))
    await caught(() => claimSend(PC, 'fu', '1042', '2026-12-15', 'BAD ID'))
    expect(sent).toHaveLength(0)
  })

  it('AC-15004.4: listSends는 그 날들에 보낸 줄의 차트번호 · 날 · 상태 · 번호 · 명단 · 끝난 때만 읽는다', async () => {
    const line = { chart: '1042', day: '2026-12-15', state: 'arrived', code: null, src: 'res', done_at: '2026-12-14T05:21:00+00:00' }
    const sent = server([line, { ...line, chart: '77', day: '2026-12-16' }, { ...line, chart: '88', day: '2026-12-17', state: 'going', src: null, done_at: null }, { ...line, state: '?' }])
    expect(await listSends(['2026-12-17', '2026-12-15'])).toEqual([
      { chart: '1042', day: '2026-12-15', state: 'arrived', code: null, src: 'res', doneAt: '2026-12-14T05:21:00+00:00' },
      { chart: '88', day: '2026-12-17', state: 'going', code: null, src: null, doneAt: null },
    ])
    expect(sent[0]?.query).toMatchObject({ select: ['person,chart,day,state,code,src,done_at'], stage: ['eq.send'], day: ['gte.2026-12-15', 'lte.2026-12-17'] })
    expect(await listSends([])).toEqual([])
    expect(sent).toHaveLength(1)
    await caught(() => listSends(['어제']))
  })

  it('AC-15002.4: sentToday는 오늘(한국) 보낸 줄에서 실패를 뺀 수다', async () => {
    const sent = server([{ id: ID }, { id: ID2 }])
    expect(await sentToday()).toBe(2)
    expect(sent[0]?.query).toMatchObject({ select: ['id'], stage: ['eq.send'], due_day: ['eq.2026-12-14'], state: ['neq.fail'] })
  })

  it('AC-15001.2: lastTestArrived는 내 번호로 도착한 마지막 시험 카톡의 때다(문자 · 실패는 묻지 않음), 없으면 null', async () => {
    const sent = server([{ done_at: '2026-12-14T05:21:00+00:00' }], [])
    expect(await lastTestArrived()).toBe('2026-12-14T05:21:00+00:00')
    expect(await lastTestArrived()).toBeNull()
    expect(sent[0]?.query).toMatchObject({ select: ['done_at'], mode: ['eq.me'], msg_type: ['eq.ATA'], state: ['eq.arrived'], limit: ['1'] })
  })
})

describe('오류 두 갈래', () => {
  it('AC-11319.3: 거절 · 클라이언트 못 만듦은 failed, 연결 안 됨 · 오프라인은 offline이고 DB가 준 글은 없다', async () => {
    server(DENIED)
    await caught(loadKakao)
    await caught(startKakao)
    await caught(() => saveKakaoSettings({ mode: 'rec' }))
    state.client = null
    await caught(loadKakao)

    server(new TypeError(`fetch failed ${SECRET}`))
    await caught(() => tickKakao(null), 'offline')
    const sent = server(SETTINGS_JSON)
    vi.stubGlobal('navigator', { onLine: false })
    await caught(() => tickKakao(null), 'offline')
    expect(sent).toHaveLength(0)
  })
})
