import { describe, expect, it } from 'vitest'
import { addDays, eachDay, monthOf } from '@/lib/analytics/dates'
import { countNext } from '@/lib/analytics/uisRsv'
import { uisCapsOf } from '@/lib/analytics/uisCaps'
import type { UisMergeFileIn } from '@/lib/parsers/uisarang/merge/batch'
import { emptyUisStore } from '@/lib/parsers/uisarang/merge/store'
import { bookBytes, visitsRows } from '@/lib/parsers/uisarang/testBooks'
import { emptyDraft, hapbonOf, putPaid, putPeople, putRxlog, putRxqty, putVisits, savedOf, unpackBlob, type MonthSaved } from '@/lib/uispull/blob'
import type { DateRange } from '@/types/dates'
import type { PersonRow, Ymd } from '@/types/uisMerge'
import type { UisPullAsk, UisPullEnd, UisPullMessage, UisRsvBlob } from '@/types/uisPull'
import { boardJob } from '../stats/board'
import { injWeekJob, loadJob, sectionsJob, splitJob, type BitMemory, type StatsMemory } from '../stats/jobs'
import { uisMergeJob, uisReadsJob } from '../stats/uisMerge'
import { readUisStore } from '../stats/uisStore'
import { createDoor } from './door'
import { createPullHost } from './host'
import { clinicOf, fakeDoor, peopleOn, sheetText, type FakeRsv } from './testDoor'

// 받은 날만 아는 날이다(specs/uis-helper TASK-18). 이 PC에 둔 달 자료(진짜 덩이) → 통계 Worker의 셈. 사람 · 숫자는 지어낸 값이다

const SLOW = { timeout: 60_000 }
const TODAY = '2026-12-18'
const GROUP = 'pt'
const ASK = { today: TODAY, closeToday: false, groups: [{ id: GROUP, codes: ['PT01'] }] }

type Person = { chart: string; isNew?: boolean; codes?: string[] }
type Days = Record<Ymd, Person[]>

/** 받은 날(spans) → 달마다 저장본 하나. 사람이 없는 날은 쉰 날(0명) */
function readsOf(days: Days, spans: readonly DateRange[]): UisMergeFileIn[] {
  const pulled = spans.flatMap((span) => eachDay(span))
  return [...new Set(pulled.map(monthOf))].flatMap((month): UisMergeFileIn[] => {
    const draft = emptyDraft(month)
    for (const day of pulled.filter((one) => monthOf(one) === month)) {
      const people = days[day] ?? []
      putVisits(draft, { day, patients: people.length, newPatients: people.filter((one) => one.isNew).length }, TODAY)
      if (people.length === 0) continue
      const rows = people.map(({ chart, isNew = false }): PersonRow => ({ chart, day, birth: '1980-01-01', sex: 'M', area: null, insurance: '건강보험', room: '원장 A', isNew }))
      putPeople(draft, day, rows, TODAY)
      putPaid(draft, day, people.map(({ chart }) => ({ chart, day, insurance: '건강보험', total: 10_000, covered: 10_000, insurer: 7_000, copay: 3_000, noncovered: 0, paid: 3_000, cash: 3_000, card: 0, cashReceipt: 0 })), TODAY)
      const slips = people.flatMap(({ chart, codes = [] }) => codes.map((code) => ({ chart, day, code, name: null, doctor: null, first: null, room: null, patient: null, dose: 1 })))
      putRxlog(draft, day, slips, TODAY)
      putRxqty(draft, { from: day, to: day }, { v: 1, rows: slips.length === 0 ? [] : [{ code: 'PT01', name: '물리치료', qty: slips.length, amount: slips.length * 1_000 }], total: slips.length * 1_000 }, TODAY)
    }
    const read = hapbonOf(savedOf(draft, `${TODAY} 09:30`))
    return read === null ? [] : [{ status: 'read', read }]
  })
}

function merged(days: Days, spans: readonly DateRange[]) {
  const got = uisReadsJob(emptyUisStore(), () => readsOf(days, spans), ASK, loadJob)
  if (!got.ok || got.loaded === null) throw new Error(JSON.stringify(got).slice(0, 300))
  return { ...got, bit: got.loaded.bit as BitMemory, memory: got.loaded.memory as StatsMemory }
}
const board = (bit: BitMemory, range: DateRange, previous: DateRange | null = null) => boardJob(bit, { ...range, previous, today: TODAY, appts: [] })

/** 달마다 5 · 15 · 25일에 두 사람씩(5일에 처음 온 분 하나) */
const busy = (from: Ymd, to: Ymd): Days =>
  Object.fromEntries(
    eachDay({ from, to })
      .filter((day) => ['05', '15', '25'].includes(day.slice(8)))
      .map((day): [Ymd, Person[]] => [day, [{ chart: '100', codes: ['PT01'] }, { chart: `9${day.slice(2, 4)}${day.slice(5, 7)}`, isNew: day.endsWith('05'), codes: ['PT01'] }]]),
  )

describe('AC-18113.2 받은 날만 아는 날이다', SLOW, () => {
  const SEP = { from: '2026-09-01', to: '2026-09-30' }
  const DEC = { from: '2026-12-01', to: '2026-12-17' }
  const OCT = { from: '2026-10-01', to: '2026-10-31' }
  const NOV = { from: '2026-11-01', to: '2026-11-30' }
  const LAST30 = { from: '2026-11-18', to: '2026-12-17' }
  const days = busy(SEP.from, DEC.to)
  const two = merged(days, [SEP, DEC])

  it('AC-18113.2 9월과 12월만 받았으면 아는 날은 그 두 덩어리뿐이다', () => {
    expect(two.reply.coverage.known).toEqual([SEP, DEC])
    expect(two.reply.coverage.range).toEqual({ from: SEP.from, to: DEC.to })
  })

  it.each([['사이의 안 받은 달', OCT], ['일부만 받은 최근 30일', LAST30]])('AC-18113.2 %s은 0명으로 답하지 않는다', (_name, range) => {
    expect(board(two.bit, range)).toBeNull()
    expect(sectionsJob(two.bit, range)).toEqual({ kind: 'none' })
    expect(splitJob(two.memory, range)).toEqual({ kind: 'none' })
  })

  it('AC-18113.2 받은 달은 그대로 답하고, 안 받은 앞 기간과는 견주지 않는다', () => {
    const whole = merged(days, [{ from: SEP.from, to: DEC.to }])
    const same = board(two.bit, DEC)!
    // 12월만 받은 것과 답이 같다(9월을 이어 세지 않는다). 다니는 환자 흐름만은 석 달 안 9월에 온 분도 다니는 분으로 안다
    const alone = board(merged(days, [DEC]).bit, DEC)!
    expect(same.retention!.flow['2026-12']).toMatchObject({ active: 3, stay: 1, back: 0 })
    expect({ ...same, retention: { ...same.retention, flow: alone.retention!.flow } }).toEqual(alone)
    // 바로 앞 17일(11월)을 받지 않았다: 0명과 견주지 않고 '견줄 것 없음'
    const prev = { from: '2026-11-14', to: '2026-11-30' }
    expect(board(two.bit, DEC, prev)).toEqual(same)
    expect(board(whole.bit, DEC, prev)!.ops!.prevArrivals).not.toBeNull()
    expect(same.ops!.prevArrivals).toBeNull()
    const sections = sectionsJob(two.bit, { ...DEC, previous: prev })
    if (sections.kind !== 'ready') throw new Error(sections.kind)
    expect(sections.mix.all.compared).toBe(false)
  })

  it('AC-18113.2 견줄 기간을 따로 받아 두었으면(작년 같은 달처럼 떨어져 있어도) 견준다', () => {
    const got = board(two.bit, DEC, { from: SEP.from, to: '2026-09-17' })!
    expect(got.ops!.prevArrivals).not.toBeNull()
    // 9월 5일 신환은 9월 30일까지만 알아 30일이 아직 안 지난 것이다(12월에 안 보였다고 '30일 안에 안 옴'으로 치지 않는다)
    expect(got.retention!.fresh.prev!.all.n).toBe(0)
  })

  it('AC-18113.2 떨어진 덩어리는 그 덩어리 끝까지만 본다(안 받은 날 뒤에 온 것을 그 달 결과로 치지 않는다)', () => {
    // 9월만 받은 것과 답이 같다
    const alone = merged(days, [SEP])
    expect(board(two.bit, SEP)).toEqual(board(alone.bit, SEP))
    expect(sectionsJob(two.bit, SEP)).toEqual(sectionsJob(alone.bit, SEP))
  })

  it('AC-18113.2 주사치료 현황도 다 받은 달만 고를 수 있고 안 받은 앞 달과 견주지 않는다', () => {
    const view = injWeekJob(two.bit, { months: ['2026-12', '2026-09', '2026-10'], group: GROUP })
    if (view.kind !== 'ready') throw new Error(view.kind)
    expect(view.available).toEqual(expect.arrayContaining(['2026-09', '2026-12']))
    expect(view.available).not.toContain('2026-10')
    expect(view.pages.map(({ month }) => month.month)).toEqual(['2026-12', '2026-09'])
    expect(view.pages.map(({ previous }) => previous)).toEqual([null, null])
  })

  it('AC-18113.2 1일과 3일만 받았으면 2일은 쉰 날이 아니라 모르는 날이다', () => {
    const one = (day: Ymd) => ({ from: day, to: day })
    const first3 = { from: '2026-12-01', to: '2026-12-03' }
    const { reply, bit } = merged({ '2026-12-01': [{ chart: '1', codes: ['PT01'] }], '2026-12-03': [{ chart: '1', codes: ['PT01'] }] }, [one('2026-12-01'), one('2026-12-03')])
    const { caps, rows } = uisCapsOf({ coverage: reply.coverage, range: first3, lastDay: '2026-12-17', periodName: '이 기간' })
    expect(caps).toMatchObject({ pay: false, rxAmount: false })
    expect(rows.daysum).toEqual({ kind: 'days', tone: 'part', n: 3, m: 2 })
    expect(board(bit, first3)).toBeNull()
  })

  it('AC-18113.2 손으로 넣은 엑셀은 지금 약속 그대로다(넣은 처음 ~ 끝 사이의 없는 날은 쉰 날)', () => {
    const files = ['2026-11-02', '2026-11-05'].map((day) => bookBytes(visitsRows({ span: day, lines: [[day, 9, 4]] })).slice().buffer as ArrayBuffer)
    const got = uisMergeJob(emptyUisStore(), { ...ASK, files }, loadJob)
    if (!got.ok) throw new Error(got.code)
    expect(got.reply.coverage).not.toHaveProperty('known')
    expect(got.reply.coverage).not.toHaveProperty('came')
    const { rows } = uisCapsOf({ coverage: got.reply.coverage, range: { from: '2026-11-02', to: '2026-11-05' }, lastDay: '2026-12-17', periodName: '이 기간' })
    expect(rows.daysum).toEqual({ kind: 'days', tone: 'ok', n: 2, m: 2 })
    expect(boardJob(got.loaded!.bit, { from: '2026-11-03', to: '2026-11-04', previous: null, today: TODAY, appts: [] })).not.toBeNull()
  })

  it('AC-18113.2 이어진 기간을 다 받았으면 자르지 않는다(11월까지 받은 답이 그대로)', () => {
    const { bit, reply } = merged(days, [{ from: SEP.from, to: DEC.to }])
    expect(reply.coverage.known).toEqual([{ from: SEP.from, to: DEC.to }])
    expect(board(bit, NOV, OCT)!.ops!.prevArrivals).not.toBeNull()
  })
})

describe('AC-18119.1 90일초진은 그날 온 분을 모두 본다', SLOW, () => {
  // 9월 1일부터 모두 받았다. 100일 만에 온 두 분: 하나는 앱이 고른 처방을 받고, 하나는 받지 않았다
  const SPAN = { from: '2026-08-01', to: '2026-12-17' }
  const BACK = '2026-12-10'
  const old = addDays(BACK, -100)
  const days: Days = {
    [old]: [{ chart: '1', codes: ['PT01'] }, { chart: '2' }, { chart: '3' }],
    [addDays(BACK, -20)]: [{ chart: '3' }],
    [BACK]: [{ chart: '1', codes: ['PT01'] }, { chart: '2' }, { chart: '3' }, { chart: '4', isNew: true }],
  }
  const backs = (list: Days) => merged(list, [SPAN]).bit.data.patientDays.filter(([, day, , , first90]) => day === BACK.replaceAll('-', '') && first90 === 1).map(([chart]) => chart)

  it('AC-18119.1 앱이 고른 처방을 받지 않은 분도 센다', () => {
    expect(backs(days)).toEqual(['1', '2'])
  })

  it('AC-18119.1 · AC-18119.5 그 처방을 받은 분이 하나도 없어도 센다', () => {
    const none = Object.fromEntries(Object.entries(days).map(([day, people]) => [day, people.map(({ chart, isNew }) => ({ chart, isNew }))]))
    expect(backs(none)).toEqual(['1', '2'])
    const { reply } = merged(none, [SPAN])
    const caps = (from: Ymd) => uisCapsOf({ coverage: reply.coverage, range: { from, to: SPAN.to }, lastDay: SPAN.to, periodName: '이 기간' }).caps
    expect(caps('2026-12-01').f90Gap).toBe(0)
    // 앞 90일을 다 모르는 날(9월 1일)부터 보면 얼마나 더 있어야 하는지 안다(6월 3일 ~ 7월 31일)
    expect(caps(old).f90Gap).toBe(59)
  })
})

describe('AC-18119.1 · .5 오래 다니는 환자(c58)', SLOW, () => {
  // 달마다 10일에 온다. 1 = 2025-01-10에 처음, 2 = 자료보다 앞부터(처음 온 날을 모름), 3 = 2025-12-10에 처음, 4 = 2026-08-10에 처음(6달이 안 됨)
  const NEW: Record<string, Ymd> = { '1': '2025-01-10', '3': '2025-12-10', '4': '2026-08-10' }
  const RANGE = { from: '2026-11-18', to: '2026-12-17' }
  const long = (from: Ymd) => {
    const span = { from, to: '2026-12-17' }
    const days = Object.fromEntries(
      eachDay(span)
        .filter((day) => day.endsWith('-10'))
        .map((day): [Ymd, Person[]] => [day, ['1', '2', '3', '4'].filter((chart) => (NEW[chart] ?? '') <= day).map((chart) => ({ chart, isNew: NEW[chart] === day }))]),
    )
    return board(merged(days, [span]).bit, RANGE)!.people!.long
  }

  it.each(['2026-07-01', '2025-11-01', '2025-01-01'])('AC-18119.1 %s부터 받았어도 답이 같다(처음 온 날을 모르는 분은 그 앞부터 다닌 분)', (from) => {
    expect(long(from)).toEqual({ n: 3, docs: [{ name: '원장 A', n: 3 }] })
  })

  it('AC-18119.5 여섯 달을 다 받지 않았으면 셀 수 없음(0명이 아님)', () => {
    expect(long('2026-07-02')).toBeNull()
  })
})

// ── 불러오기부터(가짜 통로 + 합성 엑셀) ──────────────────

type Door = ReturnType<typeof fakeDoor>
async function pull(door: Door, span: DateRange, over: Partial<UisPullAsk> = {}): Promise<UisPullEnd> {
  const messages: UisPullMessage[] = []
  const host = createPullHost((message) => messages.push(structuredClone(message)), { wait: () => Promise.resolve() })
  host.port(door.port)
  await host.request({ type: 'pull', span, again: false, today: TODAY, nowHm: '09:30', codes: [], quiet: false, ...over })
  const last = messages.at(-1)
  if (last?.type !== 'end') throw new Error('끝 말이 마지막이 아니다')
  return last.result
}
const blobOf = async <T,>(door: Door, name: string) => (await unpackBlob(door.store.get(name) as string)) as T
/** 이 PC에 둔 자료를 통계 Worker가 읽은 답 */
async function read(door: Door, today = TODAY) {
  const { files, rsv } = await readUisStore(createDoor(door.port), null)
  const got = uisReadsJob(emptyUisStore(), () => files, { ...ASK, today }, loadJob, rsv)
  if (!got.ok) throw new Error(got.code)
  return got
}

describe('AC-18110.1 진료 중에 받은 오늘은 덜 끝난 날', SLOW, () => {
  const TWO = { from: '2026-12-17', to: TODAY }
  const door = () => fakeDoor({ clinic: clinicOf(TWO.from, TWO.to) })
  const daysOf = async (at: Door, today?: string) => {
    const { save } = (await read(at, today)).reply
    return {
      days: save.stats.flatMap(({ days }) => days.map((row) => [row.day, row.partial, row.totals.patients])).sort(),
      covered: save.stats.flatMap(({ covered }) => (covered === null ? [] : eachDay(covered))),
      money: save.revenue.map(({ row }) => row.date),
      rx: [...new Set(save.periods.map(({ from }) => from))],
    }
  }

  it.each([['점심에 저절로', { quiet: true, nowHm: '13:05' }], ['저녁에 손으로', { nowHm: '19:40' }]])('AC-18110.1 %s 받은 오늘은 partial이고 덮은 날 · 매출 · 처방으로 올리지 않는다', async (_name, over) => {
    const at = door()
    await pull(at, TWO, over)
    expect(await daysOf(at)).toEqual({ days: [[TWO.from, false, 3], [TODAY, true, 2]], covered: [TWO.from], money: [TWO.from], rx: [TWO.from] })
  })

  it('AC-18110.1 저녁 마감 뒤 저절로 받은 오늘은 다 센 날이다. 그 뒤 손으로 다시 받아도 그대로다', async () => {
    const at = door()
    await pull(at, TWO, { quiet: true, nowHm: '19:35' })
    const whole = { days: [[TWO.from, false, 3], [TODAY, false, 2]], covered: [TWO.from, TODAY], money: [TWO.from, TODAY], rx: [TWO.from, TODAY] }
    expect(await daysOf(at)).toEqual(whole)
    await pull(at, TWO, { nowHm: '20:10' })
    expect(await daysOf(at)).toEqual(whole)
  })

  it('AC-18110.1 · AC-18108.1 낮에 받은 날은 다음 날 다시 받아 다 센 날이 된다', async () => {
    const at = door()
    await pull(at, TWO, { quiet: true, nowHm: '13:05' })
    at.clear()
    await pull(at, { from: TWO.from, to: '2026-12-19' }, { today: '2026-12-19', quiet: true, nowHm: '08:00' })
    expect(at.sheets().map(sheetText)).toContain('visits.lower 2026-12-18')
    const { days, covered } = await daysOf(at, '2026-12-19')
    expect(days).toEqual([[TWO.from, false, 3], [TODAY, false, 2]])
    expect(covered).toEqual([TWO.from, TODAY]) // 오늘(19일)은 아직 0명 — 덮은 날도 줄도 없다
  })
})

describe('AC-18108.7 · AC-18119.3 차트번호 없는 예약', SLOW, () => {
  const SPAN = { from: '2026-12-17', to: TODAY }
  const person = peopleOn(0)[2] // 신환
  const NEXT = '2027-01-20'
  const rsv = (more: Record<string, FakeRsv[]> = {}): Record<string, FakeRsv[]> => ({
    '2026-12-17': [{ chart: person.chart, came: true }, { chart: '', name: '예약뿐', came: false }],
    '2026-12-20': [{ chart: '', name: '예약뿐' }],
    [NEXT]: [{ chart: person.chart }],
    ...more,
  })

  it('AC-18108.7 하루에 한 건 있어도 그 뒤 앞날 예약이 사라지지 않고, 그 줄만 명단에서 빠진다', async () => {
    const door = fakeDoor({ clinic: { ...clinicOf(SPAN.from, SPAN.to), rsv: rsv() } })
    expect(await pull(door, SPAN)).toMatchObject({ end: 'done', rsv: true })
    const ahead = await blobOf<UisRsvBlob>(door, 'rsv')
    expect(ahead.span).toEqual({ from: TODAY, to: addDays(TODAY, 60) })
    expect(ahead.rows).toEqual([[NEXT, person.chart, false]])
    // 줄 수가 맞으니 다시 받을 날로 남지 않는다
    expect(door.sheets().filter((a) => a.report === 'rsv' && a.from === a.to)).toEqual([])
    expect((await blobOf<MonthSaved>(door, 'm-2026-12')).fresh!.rsv).toEqual(['2026-12-17'])
  })

  it('AC-18119.2 · .3 지난 날도 아는 날이고(예약 수는 그 줄까지), 다음 예약 잡은 신환을 센다', async () => {
    // 처음 불러온 날(18일)의 신환부터 센다: 이튿날 다시 받아야 18일이 끝난 날이 된다
    const LATER = '2026-12-19'
    const door = fakeDoor({ clinic: { ...clinicOf('2026-12-16', LATER), rsv: rsv() } })
    await pull(door, SPAN)
    await pull(door, { from: SPAN.from, to: LATER }, { today: LATER })
    const view = (await read(door, LATER)).loaded!.bit.rsv!
    expect(view.known).toEqual([SPAN])
    expect(view.sums.get('2026-12-17')).toEqual([2, 1])
    expect(view.next).toMatchObject({ from: TODAY, to: TODAY })
    expect(countNext(view, [{ chart: person.chart, day: TODAY, isNew: true }], SPAN)).toEqual({ fresh: 1, booked: 1 })
  })

  it('AC-18119.3 앞날 예약을 60일까지 못 받았으면 그 뒤를 0으로 세지 않는다', async () => {
    const visits = [{ chart: '1', day: TODAY, isNew: true }]
    const { rsvViewOf } = await import('@/lib/analytics/uisRsv')
    const coverage = { kinds: { rxlog: [], paid: [], dayppl: [], daysum: [], paysum: [] }, rxPeriods: [], codes: 0, worked: [], range: null }
    const viewTo = (to: Ymd) => rsvViewOf({ days: new Map(), ahead: { on: '2026-12-19', to, rows: [['2026-12-22', '2']] }, since: TODAY }, coverage)!
    expect(viewTo('2026-12-25').next).toBeNull()
    expect(countNext(viewTo(addDays('2026-12-19', 60)), visits, { from: TODAY, to: TODAY })).toEqual({ fresh: 1, booked: 0 })
  })
})

describe('AC-18108.8 엑셀이 다른 폴더에 저장됐을 수 있을 때', SLOW, () => {
  it('AC-18108.8 E-AUTO-UIS-SAVE-FILE이면 같은 표를 다시 부탁하지 않고 그 번호로 끝낸다', async () => {
    const span = { from: '2026-12-07', to: '2026-12-09' }
    const door = fakeDoor({ clinic: clinicOf(span.from, span.to), sheet: (a) => (a.report === 'income' ? { fail: 'E-AUTO-UIS-SAVE-FILE' } : undefined) })
    expect(await pull(door, span)).toMatchObject({ end: 'failed', code: 'E-AUTO-UIS-SAVE-FILE', left: span })
    expect(door.sheets().filter((a) => a.report === 'income')).toHaveLength(1)
  })
})
