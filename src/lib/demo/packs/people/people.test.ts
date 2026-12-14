import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, weekStartOf } from '@/lib/analytics/dates'
import { readKakaoReply } from '@/lib/kakao/reply'
import { INJECTION_DEFAULTS } from '@/lib/patients/injections'
import { readLapsed, lapsedRange } from '@/lib/patients/lapsed'
import { readReservations, reservationRange, upcoming } from '@/lib/patients/reservations'
import { RECALL_DEFAULTS } from '@/lib/patients/recall'
import { readLastVisits } from '@/lib/patients/revisitTags'
import { readPushReply } from '@/lib/revisit/reply'
import {
  addAllDay,
  addAppt,
  deleteAllDay,
  deleteAppt,
  listAllDay,
  listAppts,
  loadCalendarRev,
  loadCalendarSettings,
  saveCalendarSettings,
  setApptAuto,
  updateAppt,
} from '@/lib/storage/calendar'
import { readContactCount } from '@/lib/storage/contactCounts'
import { loadGcalLink, loadGcalView, loadOffNames } from '@/lib/storage/gcal'
import { loadInjectionSettings, saveInjectionSettings } from '@/lib/storage/injectionSettings'
import {
  addLate,
  addOne,
  afterSave,
  claim,
  claimSend,
  claimTalk,
  listDayPeople,
  listKakaoDue,
  listKakaoLog,
  listSends,
  loadKakao,
  report,
  saveKakaoBody,
  saveKakaoSettings,
  saveKakaoTemplate,
  sentToday,
  skip,
  tickKakao,
} from '@/lib/storage/kakao'
import { readTemplates, saveTemplates } from '@/lib/storage/messageTemplates'
import { loadRevisitSettings, saveRevisitEnabled } from '@/lib/storage/revisitSettings'
import { addRevisitTag, claimRevisitRun, deleteRevisitTag, listRevisitRuns, loadRevisitPlan, reportRevisitRun } from '@/lib/storage/revisitSync'
import { addSchedule, changeSchedule, deleteSchedule, listSchedule, updateSchedule } from '@/lib/storage/schedule'
import type { ApptDraft } from '@/types/calendar'
import type { KakaoDo } from '@/types/kakao'
import type { Draft } from '@/types/schedule'
import { readDay, readFound } from '@/workers/calendar/read'
import { buildFollowup, buildRecall, contactCounts, mergeRecall, readStoreReply, readTargets } from '@/workers/patients/jobs'
import { followupPlan, recallPlan } from '@/workers/patients/plan'
import { openTestDemo, TEST_TODAY, type TestDemo } from '../../helper/kit.test.data'
import type { DemoWorld } from '../../types'
import { makeWorld } from '../../world'
import { sunapTargets } from '../money/sunapTargets'
import { pack } from './index'

// 예약 · 일정 · 환자 · 카톡알림 · 리비짓 묶음(TASK-8). 화면이 쓰는 진짜 저장 파일과 진짜 답 읽기(Worker 코드)로 묶음에 물어본다

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

const TODAY = TEST_TODAY
const TOMORROW = addDays(TODAY, 1)
const NOW = new Date(`${TODAY}T15:05:00+09:00`)

let demo: TestDemo
let world: DemoWorld
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => demo.client }))

function memory(): Storage {
  const box = new Map<string, string>()
  return {
    get length() {
      return box.size
    },
    clear: () => box.clear(),
    getItem: (key) => box.get(key) ?? null,
    key: (i) => [...box.keys()][i] ?? null,
    removeItem: (key) => void box.delete(key),
    setItem: (key, value) => void box.set(key, value),
  }
}
let storage: Storage
/** 새로 고침: 같은 창 저장소로 다시 연다 */
const reload = () => {
  demo = openTestDemo({ world, packs: [pack], storage })
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  world = makeWorld(TODAY)
})
afterAll(() => {
  vi.useRealTimers()
})
beforeEach(() => {
  vi.setSystemTime(NOW)
  storage = memory()
  reload()
})

const contact = (kind: string, from: string, to: string, more: Record<string, unknown> = {}) => demo.ask('contact.targets', { kind, from, to, ...more })

// ── 예약 ────────────────────────────────────────────────────────

const draft = (over: Partial<ApptDraft> = {}): ApptDraft => ({
  day: TOMORROW,
  start: 600,
  len: 30,
  name: '김체험',
  chart: null,
  staffId: 's8',
  staffName: '조○민',
  staffMark: '조',
  kindId: 'dosu',
  kindName: '도수',
  memo: '첫 예약',
  status: 'auto',
  ...over,
})
const added = async (over: Partial<ApptDraft> = {}) => {
  const row = await addAppt(demo.client, draft(over))
  if (row === 'blocked') throw new Error('blocked')
  return row
}

describe('AC-14005.1 예약 · 도착 표시', () => {
  it('AC-14005.1: 이번 주 예약이 세계의 예약과 같은 수로 나오고 이름은 ○가 들어간 이름이다', async () => {
    const monday = weekStartOf(TODAY)
    const rows = await listAppts(demo.client, monday, addDays(monday, 6))
    const given = Array.from({ length: 7 }, (_, i) => world.apptsOn(addDays(monday, i))).flat()
    expect(rows).toHaveLength(given.length)
    expect(rows.length).toBeGreaterThan(80)
    expect(rows.every(({ name }) => name.includes('○'))).toBe(true)
    const settings = await loadCalendarSettings(demo.client)
    const kinds = new Set(settings.kinds.map(({ id }) => id))
    const staff = new Set(settings.staff.map(({ id }) => id))
    expect(rows.every((row) => kinds.has(row.kindId) && staff.has(row.staffId!))).toBe(true)
    expect(rows.filter(({ day, auto }) => day === TODAY && auto === 'came').length).toBeGreaterThan(10)
  })

  it('AC-14005.1: calday가 온 분의 차트번호를 주어 온 예약은 온 것으로, 아직인 예약은 안 온 것으로 바뀌지 않는다', async () => {
    const day = readDay(await contact('calday', TODAY, TODAY))
    const came = day.came.get(TODAY)!
    const rows = await listAppts(demo.client, TODAY, TODAY)
    for (const row of rows) {
      if (row.auto === 'came') expect(came.has(row.chart!)).toBe(true)
      if (row.auto === 'noshow') expect(came.has(row.chart!)).toBe(false)
    }
    // 진료가 끝난 밤에 열어도 아직 안 온 분이 한꺼번에 '안 옴'이 되지 않는다
    vi.setSystemTime(new Date(`${TODAY}T21:00:00+09:00`))
    const night = readDay(await contact('calday', TODAY, TODAY)).came.get(TODAY)!
    expect(rows.filter(({ auto, status }) => status === 'auto' && auto === null).every(({ chart }) => night.has(chart!))).toBe(true)
  })

  it('AC-14005.1: calfind가 이름(○ 자리는 아무 글자) · 차트번호로 20명까지 찾는다', async () => {
    const patient = world.patients.at(-1)!
    const typed = patient.name.replace('○', '하')
    const byName = readFound(await contact('calfind', TODAY, TODAY, { q: typed }))
    expect(byName.rows.length).toBeGreaterThan(0)
    expect(byName.rows.length).toBeLessThanOrEqual(20)
    const byChart = readFound(await contact('calfind', TODAY, TODAY, { q: patient.chart }))
    expect(byChart.rows[0]).toMatchObject({ chart: patient.chart, name: patient.name })
    expect(byChart.rows[0]!.age).toBeGreaterThan(0)
    expect(readFound(await contact('calfind', TODAY, TODAY, { q: '없는이름' }))).toEqual({ rows: [], more: false })
  })
})

describe('AC-14004.1 예약을 실제로 쓴다', () => {
  it('AC-14004.1: 더한 예약을 옮기고 고치고 지운 것이 새로 고쳐도 남는다', async () => {
    const rev = await loadCalendarRev(demo.client)
    const row = await added()
    expect(row).toMatchObject({ day: TOMORROW, start: 600, auto: null, origDay: null, origStart: null, gEventId: null })
    const moved = await updateAppt(demo.client, row.id, { day: addDays(TODAY, 2), start: 660 })
    expect(moved).toMatchObject({ day: addDays(TODAY, 2), start: 660, origDay: TOMORROW, origStart: 600 })
    await updateAppt(demo.client, row.id, { memo: '보호자 동행', status: 'came' })
    expect(await loadCalendarRev(demo.client)).toBe(rev + 3)
    reload()
    const again = (await listAppts(demo.client, addDays(TODAY, 2), addDays(TODAY, 2))).find(({ id }) => id === row.id)
    expect(again).toMatchObject({ start: 660, memo: '보호자 동행', status: 'came', origDay: TOMORROW })
    // 처음 자리로 되돌리면 옮긴 표시가 없어진다
    expect(await updateAppt(demo.client, row.id, { day: TOMORROW, start: 600 })).toMatchObject({ origDay: null, origStart: null })
    await deleteAppt(demo.client, row.id)
    reload()
    expect((await listAppts(demo.client, TOMORROW, TOMORROW)).some(({ id }) => id === row.id)).toBe(false)
  })

  it('AC-14004.1: 처음부터 있던 예약도 옮기면 도착 표시가 비고, 도착은 그 자리일 때만 적힌다', async () => {
    const came = (await listAppts(demo.client, TODAY, TODAY)).find((row) => row.auto === 'came' && row.origDay === null)!
    const moved = await updateAppt(demo.client, came.id, { day: TOMORROW })
    expect(moved).toMatchObject({ auto: null, origDay: TODAY, origStart: came.start })
    await setApptAuto(demo.client, came.id, 'came', { day: TODAY, start: came.start })
    await setApptAuto(demo.client, came.id, 'noshow', { day: TOMORROW, start: came.start })
    reload()
    expect((await listAppts(demo.client, TOMORROW, TOMORROW)).find(({ id }) => id === came.id)?.auto).toBe('noshow')
  })

  it('AC-14004.1: 종류 설정 · 하루 메모 · 휴무가 남고 같은 날 같은 시행자의 휴무는 두 번 들어가지 않는다', async () => {
    const { kinds } = await loadCalendarSettings(demo.client)
    await saveCalendarSettings(demo.client, { kinds: [...kinds, { id: 'pilates', name: '필라테스', len: 50, color: 'flamingo', words: ['필라테스'] }] })
    const memo = await addAllDay(demo.client, { day: TOMORROW, type: 'memo', memo: '송년회', staffId: null, staffName: null })
    const day = addDays(TODAY, 30)
    await addAllDay(demo.client, { day, type: 'off', memo: null, staffId: 's9', staffName: '유○빈' })
    await expect(addAllDay(demo.client, { day, type: 'off', memo: null, staffId: 's9', staffName: '유○빈' })).rejects.toThrow()
    reload()
    const settings = await loadCalendarSettings(demo.client)
    expect(settings.kinds.at(-1)).toMatchObject({ id: 'pilates', len: 50 })
    expect(settings.staff.length).toBeGreaterThanOrEqual(6)
    expect((await listAllDay(demo.client, TOMORROW, TOMORROW)).some((row) => row.memo === '송년회')).toBe(true)
    if (memo !== 'blocked') await deleteAllDay(demo.client, memo.id)
    expect((await listAllDay(demo.client, TOMORROW, TOMORROW)).some((row) => row.memo === '송년회')).toBe(false)
    const near = await listAllDay(demo.client, addDays(TODAY, -14), addDays(TODAY, 28))
    expect(near.some(({ type }) => type === 'memo')).toBe(true)
    expect(near.some(({ type }) => type === 'off')).toBe(true)
  })

  it('AC-14005.4: 구글 캘린더는 잇지 않은 병원이고 읽기가 오류 없이 끝난다', async () => {
    expect(await loadGcalLink(demo.client)).toBeNull()
    expect(await loadGcalView(demo.client)).toBeNull()
    expect(await loadOffNames(demo.client)).toEqual([])
  })
})

// ── 일정 ────────────────────────────────────────────────────────

const event = (over: Partial<Draft> = {}): Draft => ({
  title: '간판 업체 미팅',
  startDay: TOMORROW,
  endDay: TOMORROW,
  allDay: false,
  startMin: 600,
  endMin: 660,
  repeat: 'none',
  color: 'grape',
  memo: '',
  ...over,
})

describe('AC-14004.1 일정을 실제로 쓴다', () => {
  it('AC-14004.1: 이번 달 일정이 차 있고 더하기 · 고치기 · 지우기가 남는다', async () => {
    const month = [`${TODAY.slice(0, 7)}-01`, `${TODAY.slice(0, 7)}-31`] as const
    const before = await listSchedule(demo.client, ...month)
    expect(before.length).toBeGreaterThan(8)
    expect(before.some(({ repeat }) => repeat === 'week')).toBe(true)
    const made = await addSchedule(demo.client, event())
    if (made === 'blocked') throw new Error('blocked')
    await updateSchedule(demo.client, made.id, event({ title: '간판 업체 미팅(오후)', startMin: 840, endMin: 900 }))
    reload()
    expect((await listSchedule(demo.client, ...month)).find(({ id }) => id === made.id)).toMatchObject({ title: '간판 업체 미팅(오후)', startMin: 840 })
    await deleteSchedule(demo.client, made.id)
    reload()
    expect(await listSchedule(demo.client, ...month)).toHaveLength(before.length)
  })

  it('AC-14004.1: 반복 일정의 [이 일정만] · [앞으로 모두]가 DB 함수처럼 나뉜다', async () => {
    const made = await addSchedule(demo.client, event({ repeat: 'week' }))
    if (made === 'blocked') throw new Error('blocked')
    const [second, third] = [addDays(TOMORROW, 7), addDays(TOMORROW, 14)]
    const only = await changeSchedule(demo.client, made.id, second, 'one', event({ startDay: second, endDay: second, title: '하루만 바꿈' }))
    expect(only).not.toBe(made.id)
    const next = await changeSchedule(demo.client, made.id, third, 'future', event({ startDay: third, endDay: third, title: '새 묶음', repeat: 'week' }))
    const rows = await listSchedule(demo.client, TOMORROW, addDays(TODAY, 40))
    expect(rows.find(({ id }) => id === made.id)).toMatchObject({ skipDays: [second], repeatUntil: addDays(third, -1) })
    expect(rows.find(({ id }) => id === only)).toMatchObject({ repeat: 'none', title: '하루만 바꿈' })
    expect(rows.find(({ id }) => id === next)).toMatchObject({ repeat: 'week', startDay: third, repeatUntil: null })
    // 회차가 아닌 날은 받지 않는다
    await expect(changeSchedule(demo.client, made.id, addDays(TOMORROW, 1), 'one', null)).rejects.toThrow()
    expect(await changeSchedule(demo.client, made.id, TOMORROW, 'future', null)).toBe(made.id)
    expect((await listSchedule(demo.client, TOMORROW, addDays(TODAY, 40))).some(({ id }) => id === made.id)).toBe(false)
  })
})

// ── 환자 명단 ───────────────────────────────────────────────────

/** 환자 Worker가 하는 차례 그대로: 저장 → 조각 → 보기 모양 */
async function patients() {
  const store = readStoreReply(await demo.ask('store.load', { contact: true }))
  const rules = [...RECALL_DEFAULTS]
  const read = async (kind: 'followup' | 'injection', ranges: readonly { from: string; to: string }[]) =>
    Promise.all(ranges.map(async (range) => ({ range, ...readTargets(await contact(kind, range.from, range.to), { kind, ...range }) })))
  const followup = buildFollowup(await read('followup', followupPlan(TODAY)), store.marks, TODAY)
  const plan = recallPlan(store.recall, rules, TODAY)
  const history = mergeRecall(store.recall, await read('injection', plan), rules, TODAY)
  return { store, followup, plan, history, recall: buildRecall(history, rules, store.marks, {}, TODAY, 0) }
}

describe('AC-14005.1 환자 명단', () => {
  it('AC-14005.1: F/U · 정기 주사 명단이 원본 답에서 나오고 대시보드에 쓰는 건수와 같다', async () => {
    const { followup, recall, plan } = await patients()
    expect(followup.rows.length).toBeGreaterThan(50)
    expect(followup.rows.every(({ phone }) => phone.startsWith('010-0000-'))).toBe(true)
    expect(recall.rows.some(({ due }) => due <= TODAY)).toBe(true)
    expect(recall.rows.some(({ contacted }) => contacted)).toBe(true)
    expect(followup.rows.some(({ contacted }) => contacted)).toBe(true)
    expect(plan).toHaveLength(1)
    const counts = contactCounts(followup, recall, TODAY)
    expect(counts.followup_left).toBeGreaterThan(0)
    expect(counts.injection_left).toBeGreaterThan(0)
    expect(await readContactCount(demo.client)).toMatchObject(counts)
  })

  it('AC-14005.1: 정기 주사 기록을 처음부터 다시 읽어도 미리 넣어 둔 기록과 같은 명단이다', async () => {
    const { recall } = await patients()
    const rules = [...RECALL_DEFAULTS]
    const empty = { from: null, readThrough: null, records: [] }
    const pieces = await Promise.all(
      recallPlan(empty, rules, TODAY).map(async (range) => ({ range, ...readTargets(await contact('injection', range.from, range.to), { kind: 'injection', ...range }) })),
    )
    const keys = (rows: readonly { key: string }[]) => rows.map(({ key }) => key).sort()
    expect(keys(buildRecall(mergeRecall(empty, pieces, rules, TODAY), rules, {}, {}, TODAY, 0).rows)).toEqual(keys(recall.rows))
  })

  it('AC-14005.1: 예약 문자 명단이 예약 탭의 그날 예약과 같은 분들이다', async () => {
    const range = reservationRange(TODAY)
    const data = readReservations(await contact('reservation', range.from, range.to), range)
    const day = [1, 2, 3].map((n) => addDays(TODAY, n)).find((one) => world.apptsOn(one).length > 0)!
    const alive = (await listAppts(demo.client, day, day)).filter(({ status }) => status === 'auto')
    expect(upcoming(data, day).map(({ name }) => name).sort()).toEqual(alive.map(({ name }) => name).sort())
    expect(data.rows.some(({ day: at, came, cameAfter }) => at < TODAY && !came && cameAfter !== null)).toBe(true)
  })

  it('AC-14005.1: 장기 미방문 · 마지막 내원 명단이 약속한 모양이고 같은 사람의 마지막 날이 같다', async () => {
    const range = lapsedRange(TODAY)
    const lapsed = readLapsed(await contact('lapsed', range.from, range.to), range)
    expect(lapsed.rows.length).toBeGreaterThan(100)
    expect(lapsed.rows.some(({ rx }) => rx.length > 0)).toBe(true)
    const all = { from: range.from, to: TODAY }
    const last = new Map(readLastVisits(await contact('lastvisit', all.from, all.to), all).map((row) => [row.chart, row]))
    for (const row of lapsed.rows.slice(0, 50)) expect(last.get(row.chart)).toMatchObject({ last: row.last, days: row.visits })
  })

  it('AC-14005.1: 수납 명단은 수납일지 묶음의 답을 그대로 준다', async () => {
    const reply = await contact('sunap', TODAY, TODAY)
    const own = sunapTargets({ kind: 'sunap', from: TODAY, to: TODAY }, demo.db, demo.world)
    expect('text' in own && JSON.parse(own.text)).toEqual(reply)
    expect(JSON.stringify(reply).length).toBeGreaterThan(1_000)
  })

  it('AC-14004.1: 완료 표시와 문자 문구가 새로 고쳐도 남는다', async () => {
    const { store } = await patients()
    await demo.ask('store.save', { contact: { ...store, marks: { ...store.marks, 'l|1|20260101': TODAY } } })
    const before = await readTemplates(demo.client)
    expect(new Set(before.map(({ kind }) => kind))).toEqual(new Set(['injection', 'followup', 'reservation']))
    expect(before.every(({ body }) => !body.includes('설정 필요'))).toBe(true)
    await saveTemplates(demo.client, before, [
      ...before.slice(1).map(({ id, kind, name, body }) => ({ id, kind, name, body: `${body}\n감사합니다.` })),
      { kind: 'followup', name: '새 문구', body: '[*1*]님 안녕하세요' },
    ])
    reload()
    expect(readStoreReply(await demo.ask('store.load', { contact: true })).marks['l|1|20260101']).toBe(TODAY)
    const after = await readTemplates(demo.client)
    expect(after).toHaveLength(before.length)
    expect(after.at(-1)).toMatchObject({ name: '새 문구' })
    expect(after[0]!.body).toContain('감사합니다.')
  })

  it('AC-14903.5: 정기 주사는 기본값으로 시작하고, 정해 저장하면 새로 고쳐도 그 창에 남는다', async () => {
    expect(await loadInjectionSettings(demo.client)).toEqual(INJECTION_DEFAULTS)
    const mine = [{ ...INJECTION_DEFAULTS[0]!, label: '무릎주사', codes: [{ code: 'FAKE1', name: '가짜주' }], months: 4 }]
    await saveInjectionSettings(demo.client, mine)
    reload()
    expect(await loadInjectionSettings(demo.client)).toEqual(mine)
    await saveInjectionSettings(demo.client, [])
    expect(await loadInjectionSettings(demo.client)).toEqual([])
  })
})

// ── 카톡알림 ────────────────────────────────────────────────────

const kakao = async (ask: Record<string, unknown>) => readKakaoReply(ask.do as KakaoDo, await contact('kakao', TODAY, TODAY, { ask }))

describe('AC-14005.3 카톡알림은 보내지 않고 예시로 끝난다', () => {
  it('AC-14005.3: 연결된 상태로 시작하고 보낼 줄 · 보낸 기록이 예약과 맞는다', async () => {
    const data = (await loadKakao())!
    const status = await kakao({ do: 'status' })
    expect(status).toMatchObject({ linked: true, pcTag: data.settings.pcTag, sentToday: 0 })
    expect(data.settings).toMatchObject({ enabled: true, mode: 'me', preAt: '20:00', dayAt: '08:00' })
    expect(data.templates.filter(({ talk }) => talk !== null).length).toBeGreaterThanOrEqual(3)
    const due = await listKakaoDue(addDays(TODAY, 7))
    const tomorrow = due.filter(({ day, stage }) => day === TOMORROW && stage === 'pre')
    const alive = new Set((await listAppts(demo.client, TOMORROW, TOMORROW)).filter(({ status: state }) => state === 'auto').map(({ chart }) => chart))
    expect(tomorrow.map(({ chart }) => chart).sort()).toEqual([...alive].sort())
    const log = await listKakaoLog(addDays(TODAY, -6), TODAY)
    expect(log.length).toBeGreaterThan(50)
    for (const state of ['arrived', 'rec', 'cancel'] as const) expect(log.some((msg) => msg.state === state)).toBe(true)
    expect(log.every(({ doneAt }) => Date.parse(doneAt!) <= Date.now())).toBe(true)
  })

  it('AC-14005.3: 앱 틀이 1분마다 부르는 맞추기는 처음 줄을 바꾸지 않는다', async () => {
    const before = await listKakaoDue(addDays(TODAY, 14))
    const settings = (await loadKakao())!.settings
    expect(await tickKakao(settings.pcTag)).toMatchObject({ enabled: true })
    vi.setSystemTime(new Date(NOW.getTime() + 61 * 60_000))
    await tickKakao(null)
    expect(await listKakaoDue(addDays(TODAY, 14))).toEqual(before)
  })

  it('AC-14004.1: 예약을 더하면 보낼 줄이 생기고, 옮기면 새 날로 맞추고, 지우면 취소된다', async () => {
    const lines = async (person = 'n:김체험') => (await listKakaoDue(addDays(TODAY, 14))).filter((msg) => msg.person === person)
    const row = await added({ day: addDays(TODAY, 3) })
    expect((await lines()).map(({ stage, kinds, start }) => [stage, kinds, start])).toEqual([
      ['pre', '도수', 600],
      ['day', '도수', 600],
    ])
    await afterSave(row.id, true, ['day'])
    expect((await lines()).map(({ stage, state }) => [stage, state])).toEqual([
      ['ok', 'wait'],
      ['pre', 'wait'],
      ['day', 'skip'],
    ])
    await updateAppt(demo.client, row.id, { day: addDays(TODAY, 4), start: 630 })
    const moved = await lines()
    expect(moved.filter(({ day, state }) => day === addDays(TODAY, 4) && state === 'wait')).toHaveLength(2)
    expect(moved.filter(({ day, state }) => day === addDays(TODAY, 3) && state === 'wait')).toHaveLength(0)
    expect((await listKakaoLog(TODAY, TODAY)).find((msg) => msg.person === 'n:김체험' && msg.state === 'cancel')?.why).toBe('moved')
    // 신환에게 차트번호가 생기면 줄을 이어 쓴다
    const ids = new Set((await lines()).map(({ id }) => id))
    await updateAppt(demo.client, row.id, { chart: '99999' })
    const renamed = await lines('c:99999')
    expect(renamed.length).toBeGreaterThan(0)
    expect(renamed.every(({ id }) => ids.has(id))).toBe(true)
    await deleteAppt(demo.client, row.id)
    reload()
    expect((await lines('c:99999')).filter(({ state }) => state === 'wait')).toHaveLength(0)
  })

  it('AC-14004.1: [보내지 않기]를 켰다 끄고, 문구 · 설정을 고친 것이 남는다', async () => {
    const [first] = (await listKakaoDue(addDays(TODAY, 2))).filter(({ state }) => state === 'wait')
    expect(await skip(first!.id, true)).toBe('skip')
    expect(await skip(first!.id, false)).toBe('wait')
    await saveKakaoSettings({ preAt: '18:30', confirmDefault: false, kindMap: { dosu: { pre: 'pre', day: null } } })
    const made = await saveKakaoTemplate({ id: null, name: '주차 안내', body: '{환자명}님, 주차는 건물 뒤에 해 주세요.', solapiId: null, talk: null, sort: 9 })
    await saveKakaoBody(made.id, '{환자명}님, 주차는 지하에 해 주세요.')
    reload()
    const data = (await loadKakao())!
    expect(data.settings).toMatchObject({ preAt: '18:30', confirmDefault: false, kindMap: { dosu: { pre: 'pre', day: null } } })
    expect(data.templates.find(({ id }) => id === made.id)?.body).toContain('지하')
    // 당일 안내를 보내지 않기로 한 종류는 전날 줄만 생긴다
    await added({ day: addDays(TODAY, 5), name: '박체험' })
    expect((await listKakaoDue(addDays(TODAY, 7))).filter(({ person }) => person === 'n:박체험').map(({ stage }) => stage)).toEqual(['pre'])
  })

  it('AC-14005.3: 환자 탭에서 보낼 줄을 만들고, 이미 예약이 있는 분은 뺀다', async () => {
    const day = addDays(TODAY, 2)
    const { appts } = await listDayPeople(day)
    expect(appts.length).toBeGreaterThan(0)
    const free = world.patients.map(({ chart }) => chart).find((chart) => !appts.includes(chart))!
    expect(await addOne(day, 'pre', [{ chart: free, template: 'fu' }, { chart: appts[0]!, template: 'fu' }])).toEqual({ made: 1, appt: 1, again: 0 })
    expect(await addOne(day, 'pre', [{ chart: free, template: 'fu' }])).toEqual({ made: 0, appt: 0, again: 1 })
    expect(await addLate({ when: 'day', day: TOMORROW }, [{ chart: free, day: addDays(TODAY, -20), template: 'late' }])).toEqual({ made: 1, appt: 0, again: 0 })
    expect((await listKakaoDue(TOMORROW)).filter(({ chart }) => chart === free).map(({ stage }) => stage).sort()).toEqual(['late', 'one'])
  })

  it('AC-14005.3: [시험 보내기]가 아무 데도 안 보내고 도착으로 끝난다(문자 · 카톡 · 하루 10건)', async () => {
    const pc = (await loadKakao())!.settings.pcTag!
    const text = (await claim(pc, true))!
    const sent = await kakao({ do: 'send', id: text.msg.id, text: text.body, name: '김하늘' })
    expect(sent).toMatchObject({ do: 'send', sent: true, arrived: true, code: null })
    expect(await report(text.msg.id, pc, sent as never)).toBe(true)
    const talk = (await claimTalk(pc, 'pre'))!
    const answer = await kakao({ do: 'talk', id: talk.msg.id, channel: talk.talk!.channelId, template: talk.solapiId!, vars: [] })
    expect(answer).toMatchObject({ do: 'talk', sent: true, arrived: true, type: 'ATA' })
    expect(await report(talk.msg.id, pc, answer as never)).toBe(true)
    reload()
    const tests = (await listKakaoLog(TODAY, TODAY)).filter(({ stage, doneAt }) => stage === 'test' && Date.parse(doneAt!) >= NOW.getTime() - 60_000)
    expect(tests.map(({ state, type }) => [state, type])).toEqual(expect.arrayContaining([['arrived', 'ATA'], ['arrived', expect.stringMatching(/^[SL]MS$/)]]))
    expect(await kakao({ do: 'status' })).toMatchObject({ sentToday: 2 })
    for (let i = 0; i < 8; i++) expect(await claim(pc, true)).not.toBeNull()
    expect(await claim(pc, true)).toBeNull()
    await expect(claimTalk(pc, 'late')).rejects.toThrow()
  })

  it('AC-14005.3: 보낼 시각이 되면 줄을 차지해 도착으로 적는다', async () => {
    const pc = (await loadKakao())!.settings.pcTag!
    const row = await added({ day: addDays(TODAY, 6) })
    await afterSave(row.id, true, [])
    const due = (await claim(pc))!
    expect(due.msg).toMatchObject({ stage: 'ok', name: '김체험', template: 'ok' })
    expect(await report(due.msg.id, pc, { sent: true, arrived: true, type: 'ATA', code: null })).toBe(true)
    expect(await claim(pc)).toBeNull()
    expect((await listKakaoLog(TODAY, TODAY)).find(({ id }) => id === due.msg.id)).toMatchObject({ state: 'arrived', type: 'ATA' })
  })

  it('AC-14005.3 · AC-15002.2: 환자에게 보내기를 켜면 명단의 한 분씩 차지해 도착 예시로 끝난다(예약 있음 · 다시 · 첫날 5명 · 밤). 저절로 만든 줄은 기록만 남는다', async () => {
    const pc = (await loadKakao())!.settings.pcTag!
    const { appts } = await listDayPeople(TOMORROW)
    const free = world.patients.map(({ chart }) => chart).filter((chart) => !appts.includes(chart))
    expect(await claimSend(pc, 'fu', free[0]!, TOMORROW, 'pre')).toEqual({ why: 'off' })
    expect(await saveKakaoSettings({ mode: 'live' })).toMatchObject({ mode: 'live', liveDay: TODAY })

    const taken = await claimSend(pc, 'fu', free[0]!, TOMORROW, 'pre')
    if ('why' in taken) throw new Error(taken.why)
    expect(taken.msg).toMatchObject({ stage: 'send', chart: free[0], name: null, day: TOMORROW })
    const answer = await kakao({ do: 'patient', id: taken.msg.id, chart: free[0], channel: taken.talk!.channelId, template: taken.solapiId!, vars: [] })
    expect(answer).toEqual({ do: 'patient', sent: true, arrived: true, type: 'ATA', code: null })
    expect(await report(taken.msg.id, pc, answer as never)).toBe(true)
    reload()
    expect(await listSends([TOMORROW])).toMatchObject([{ chart: free[0], day: TOMORROW, state: 'arrived', src: 'fu' }])
    expect(await claimSend(pc, 'res', free[0]!, TOMORROW, 'pre')).toEqual({ why: 'again' })
    expect(await claimSend(pc, 'fu', appts[0]!, TOMORROW, 'pre')).toEqual({ why: 'appt' })
    await expect(claimSend(pc, 'fu', free[1]!, addDays(TODAY, -3), 'pre')).rejects.toThrow()

    // 못 간 분은 새 번호로 다시 차지하고, 실패는 하루 수에 세지 않는다
    const lost = await claimSend(pc, 'res', appts[0]!, TOMORROW, 'pre')
    if ('why' in lost) throw new Error(lost.why)
    await report(lost.msg.id, pc, { sent: false, arrived: false, type: null, code: 'E-KAKAO-FAILED' })
    expect(await sentToday()).toBe(1)
    const again = await claimSend(pc, 'res', appts[0]!, TOMORROW, 'pre')
    expect('why' in again ? null : again.msg.id).not.toBe(lost.msg.id)
    for (const chart of free.slice(1, 4)) expect(await claimSend(pc, 'fu', chart, TOMORROW, 'pre')).not.toHaveProperty('why')
    expect(await sentToday()).toBe(5)
    expect(await claimSend(pc, 'fu', free[4]!, TOMORROW, 'pre')).toEqual({ why: 'limit' })

    const row = await added({ day: addDays(TODAY, 6) })
    await afterSave(row.id, true, [])
    await tickKakao(pc)
    expect((await listKakaoLog(TODAY, TODAY)).find((msg) => msg.person === 'n:김체험' && msg.stage === 'ok')).toMatchObject({ state: 'rec' })
    vi.setSystemTime(new Date(`${TODAY}T21:00:00+09:00`))
    expect(await claimSend(pc, 'fu', free[5]!, TOMORROW, 'pre')).toEqual({ why: 'night' })
  })

  it('AC-14005.3: 휴대폰은 가린 번호만 주고, 신환에게 넣은 번호도 가린 글만 남긴다', async () => {
    const charts = world.apptsOn(TOMORROW).slice(0, 3).map(({ chart }) => chart)
    const row = await added()
    expect(await kakao({ do: 'keep', appt: row.id, phone: '01000001234' })).toEqual({ do: 'keep', ok: true })
    reload()
    const found = await kakao({ do: 'people', charts, appts: [row.id] })
    expect(found).toMatchObject({ people: charts.map((chart) => ({ chart, name: world.patient(chart)!.name, kind: 'm' })), kept: [{ apptId: row.id, mask: '010-****-1234' }] })
    expect(Array.from({ length: storage.length }, (_, i) => storage.getItem(storage.key(i)!)).join()).not.toContain('01000001234')
    expect(await kakao({ do: 'keep', appt: row.id, phone: null })).toEqual({ do: 'keep', ok: true })
    expect(await kakao({ do: 'people', charts: [], appts: [row.id] })).toMatchObject({ kept: [] })
    const talks = await kakao({ do: 'talks' })
    expect(talks).toMatchObject({ do: 'talks', code: null })
    expect(await kakao({ do: 'ping' })).toEqual({ do: 'ping', ok: true, code: null })
    expect(await kakao({ do: 'link' })).toMatchObject({ saved: true, linked: true })
  })
})

// ── 리비짓 ──────────────────────────────────────────────────────

describe('AC-14005.3 리비짓은 넣지 않고 예시로 끝난다', () => {
  it('AC-14005.3: 연결된 상태로 시작하고 오늘 넣기가 끝나 있다', async () => {
    const plan = (await loadRevisitPlan())!
    const status = (await demo.ask('revisit.status')) as { pcTag: string; hospital: number }
    expect(status).toMatchObject({ hasKey: true, hospital: plan.revisitHospital, pcTag: plan.pcTag })
    expect(plan).toMatchObject({ enabled: true, autoOn: true, firstState: 'done', stopError: null, today: TODAY })
    expect(plan.tags).toHaveLength(3)
    const runs = await listRevisitRuns()
    expect(runs[0]).toMatchObject({ kind: 'open', stopped: false, error: null })
    expect(runs[0]!.finishedAt).not.toBeNull()
    expect(await demo.ask('revisit.ping')).toMatchObject({ ok: true })
    expect(await loadRevisitSettings(demo.client)).toMatchObject({ enabled: true })
  })

  it('AC-14005.3: [넣기]가 아무 데도 안 보내고 그 기간에 온 분 수로 끝나며 이어 넣을 것이 없다', async () => {
    const from = addDays(TODAY, -6)
    const visits = new Set(Array.from({ length: 7 }, (_, i) => world.visitsOn(addDays(from, i))).flat().map(({ chart }) => chart))
    const outside = world.patients.map(({ chart }) => chart).filter((chart) => !visits.has(chart)).slice(0, 5)
    const tags = Object.fromEntries([...outside, [...visits][0]!].map((chart) => [chart, [0]]))
    const ask = (dry: boolean) => demo.ask('revisit.push', { v: 1, run: 'manual', from, to: TODAY, dry, tagNames: ['F/U'], tags })
    expect(readPushReply(await ask(true))).toMatchObject({ dry: true, picked: visits.size + 5, visit: visits.size, tagOnly: 5 })
    const pushed = readPushReply(await ask(false))
    expect(pushed).toMatchObject({ dry: false, picked: visits.size + 5, sent: visits.size + 5, left: 0, more: false })

    const pcTag = (await loadRevisitPlan())!.pcTag!
    const run = (await claimRevisitRun({ kind: 'manual', from, to: TODAY, pcTag, manual: true }))!
    expect(await claimRevisitRun({ kind: 'manual', from, to: TODAY, pcTag, manual: true })).toBeNull()
    await reportRevisitRun({ run, done: true, stopped: false, error: null, counts: { picked: 10, created: 2, updated: 8, batches: 1, planned: 10 } })
    reload()
    expect((await listRevisitRuns())[0]).toMatchObject({ id: run, kind: 'manual', planned: 10, batchesDone: 1, counts: { picked: 10, created: 2, updated: 8 } })
  })

  it('AC-14004.1: 꼬리표를 더하고 지운 것 · 스위치가 남고 10개까지만 들어간다', async () => {
    for (let i = 1; i <= 7; i++) await addRevisitTag({ id: null, name: `체험${i}`, enabled: true, kind: 'lapsed', params: { months: 3 }, sort: 2 + i })
    await expect(addRevisitTag({ id: null, name: '열한째', enabled: true, kind: 'lapsed', params: { months: 3 }, sort: 10 })).rejects.toMatchObject({ reason: 'limit' })
    const { tags } = (await loadRevisitPlan())!
    await deleteRevisitTag(tags.at(-1)!.id)
    await expect(addRevisitTag({ id: null, name: '체험1', enabled: true, kind: 'lapsed', params: { months: 3 }, sort: 10 })).rejects.toMatchObject({ reason: 'same' })
    await saveRevisitEnabled(demo.client, false)
    reload()
    expect((await loadRevisitPlan())!).toMatchObject({ enabled: false })
    expect((await loadRevisitPlan())!.tags).toHaveLength(9)
  })
})

describe('AC-14005.3 지어낸 값만', () => {
  it('AC-14005.3: 처음 줄에 주민번호 · 메일 · 진짜 휴대폰 모양이 없다', () => {
    const text = JSON.stringify(pack.tables!(world))
    expect(text).not.toMatch(/\d{6}-[1-4]\d{6}/)
    expect(text).not.toMatch(/[\w.]+@[\w.]+/)
    expect(text.match(/01\d-\d{3,4}-\d{4}/g)?.every((phone) => phone.startsWith('010-0000-')) ?? true).toBe(true)
  })
})
