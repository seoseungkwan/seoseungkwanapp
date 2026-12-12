import { describe, expect, it } from 'vitest'
import { validateBoardTotals } from '@/lib/payload/board'
import type { RxGroupDef } from '@/types/analysis'
import type { DateRange } from '@/types/dates'
import type { StatsRowsData, StatsRowsExtra } from '@/workers/stats/helperData'
import { addDays, compareYmd, eachDay, weekdayOf } from '../dates'
import { BOARD_TOTALS_TABS, computeBoard, type BoardAppt, type BoardTotals } from './index'
import { OPS_TOP_CODES } from './ops'
import { rebaseTotals } from './rebase'

// 저장된 합계의 비교 칸 바꾸기(spec stats-compare REQ-12606, design.md §6). 기준은 하나다: 같은 줄로 따로 센 두 합계를 이은 것이
// '비교 = B'라고 물어 센 합계(computeBoard)와 깊이 같다. 차트번호 · 이름 · 코드 · 금액은 모두 지어낸 값이다

const G_PT = 't00000000000000a1' // 물리
const G_INJ = 't00000000000000b2' // 주사: 도수(DS060)를 함께 받은 날은 뺀다
const G_ESW = 't00000000000000c3' // 충격파: 10월까지만 처방
const G_NEW = 't00000000000000d4' // 새 처방: 11월부터만
const GROUPS: RxGroupDef[] = [
  { id: G_PT, codes: ['MM042', 'MM085'] },
  { id: G_INJ, codes: ['INJ01', 'INJ02'], out: ['DS060'] },
  { id: G_ESW, codes: ['ESW01'] },
  { id: G_NEW, codes: ['NEW01'] },
]
// 원장님 01 · 02는 늘, 03은 10월까지만, 12345(숫자 다섯 자리 코드 · 이름 모름)는 11월부터만 진료한다
const OCT_DOC = 'd:03'
const NOV_DOC = 'd:12345'

// 씨앗이 정해진 난수(0 이상 1 미만) — 돌릴 때마다 같은 줄
function dice(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
}
const plain = (ymd: string) => ymd.replaceAll('-', '')
const two = (n: number) => String(n).padStart(2, '0')

/** 8월 ~ 12월 10일, 환자 70명. 일요일은 쉰다. 처방 코드는 묶음에 든 것과 그 밖 45가지(달마다 많이 쓰는 것이 다르다) */
function clinic(): { rows: StatsRowsData; appts: BoardAppt[] } {
  const roll = dice(20261212)
  const pick = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!
  const span = { from: '2026-08-01', to: '2026-12-10' }
  const patientDays: StatsRowsData['patientDays'] = []
  const rows: StatsRowsData['rows'] = []
  const visits: StatsRowsExtra['visits'] = []
  const people: StatsRowsExtra['people'] = []
  const pays: NonNullable<StatsRowsExtra['pays']> = []
  const nonPays: NonNullable<StatsRowsExtra['nonPays']> = []
  const sexes: NonNullable<StatsRowsExtra['sexes']> = []
  const dx: NonNullable<StatsRowsExtra['dx']> = []
  const stays: NonNullable<StatsRowsExtra['stays']> = []
  const appts: BoardAppt[] = []
  for (let n = 1; n <= 70; n++) {
    const chart = `T-${n}`
    const start = addDays(span.from, Math.floor(roll() * 110))
    const isNew = roll() < 0.7
    const first = isNew ? plain(start) : '20240105'
    const insurance = pick(['건강보험', '건강보험', '건강보험', '자동차보험', '산재'])
    people.push([chart, n % 9 === 0 ? null : `${1940 + (n % 60)}0315`, n % 7 === 0 ? null : `경기 가짜시 ${pick(['하나동', '둘동'])}`])
    sexes.push([chart, n % 11 === 0 ? null : n % 2 === 0 ? 'F' : 'M'])
    for (let d = start, at = 0; compareYmd(d, span.to) <= 0; d = addDays(d, 1 + Math.floor(roll() * 9)), at++) {
      if (weekdayOf(d) === 7) continue
      const ymd = plain(d)
      const receptions = roll() < 0.1 ? 2 : 1
      const late = compareYmd(d, '2026-11-01') >= 0
      const fresh = isNew && at === 0
      patientDays.push([chart, ymd, receptions, first, !fresh && roll() < 0.1 ? 1 : 0, fresh ? 1 : 0])
      for (let i = 0; i < receptions; i++) {
        const time = roll() < 0.03 ? null : `${two(8 + Math.floor(roll() * 11))}${two(Math.floor(roll() * 60))}`
        visits.push([chart, ymd, time, insurance, roll() < 0.04 ? null : pick(['01', '01', '02', late ? '12345' : '03'])])
        stays.push([chart, ymd, time, roll() < 0.1 ? null : 10 + Math.floor(roll() * 90)])
      }
      const codes = new Set<string>()
      if (roll() < 0.5) codes.add(pick(['MM042', 'MM085']))
      if (roll() < 0.3) codes.add(pick(['INJ01', 'INJ02']))
      if (roll() < 0.2) codes.add('DS060')
      if (roll() < 0.2) codes.add(late ? 'NEW01' : 'ESW01')
      for (let i = 0; i < 3; i++) codes.add(`X${two(1 + Math.floor(roll() * roll() * 45 + (late ? 12 : 0)) % 45)}`)
      if (roll() < 0.95) for (const code of codes) rows.push([chart, ymd, code, first])
      dx.push([chart, ymd, pick(['M5456', 'M1711', 'M7500', 'S3350']), 1])
      const paid = 5000 + Math.floor(roll() * 160) * 1000
      pays.push([chart, ymd, paid])
      nonPays.push([chart, ymd, Math.floor(paid / 2)])
      if (roll() < 0.05 && d !== span.to) pays.push([chart, plain(addDays(d, 1)), -3000]) // 다음 날 환불(그날 접수가 없을 수도 있다)
      if (roll() < 0.4) {
        const state = pick(['came', 'came', 'came', 'noshow', 'cancel'] as const)
        const day = state === 'noshow' && roll() < 0.5 ? addDays(d, 2) : d
        appts.push({ chart, day, staff: pick(['s1', 's2', null]), kind: pick(['k1', 'k2']), state, made: addDays(day, -Math.floor(roll() * 12)) })
      }
    }
  }
  visits.push([null, '20261013', '1000', '건강보험', '01'], [null, '20261110', null, null, null])
  return {
    rows: {
      v: 8,
      ...span,
      summary: { visits: 0, patients: 0, newPatients: 0, noChart: 0, duplicate: 0, noFirst: 0 },
      days: [],
      patientDays,
      codes: [['MM042', '물리 가'], ['INJ01', '주사 가']],
      rows,
      report: { daily: [], monthly: [] },
      extra: {
        visits,
        people,
        doctors: [['01', '원장 A'], ['02', '원장 B'], ['03', '원장 C'], ['12345', null]],
        doctorDays: eachDay(span).filter((d) => weekdayOf(d) !== 7).map((d) => [plain(d), '01', 100000]),
        pays,
        doses: [],
        sexes,
        dx,
        nonPays,
        stays,
      },
    },
    appts,
  }
}

const { rows: ROWS, appts: APPTS } = clinic()
const compute = (range: DateRange, prev: DateRange | null, over: { rows?: StatsRowsData; groups?: RxGroupDef[] } = {}): BoardTotals =>
  computeBoard({ range, prev, today: '2026-12-12', rows: ROWS, groups: GROUPS, codeNames: {}, appts: APPTS, stay: { view: [], skip: ['DS060'] }, ...over })
// 같은 물음은 한 번만 센다(입력을 바꾸지 않는 것은 아래 시험이 따로 본다)
const counted = new Map<string, BoardTotals>()
function board(range: DateRange, prev: DateRange | null = null): BoardTotals {
  const key = JSON.stringify([range, prev])
  const totals = counted.get(key) ?? compute(range, prev)
  counted.set(key, totals)
  return totals
}

const SEP = { from: '2026-09-01', to: '2026-09-30' }
const OCT = { from: '2026-10-01', to: '2026-10-31' }
const NOV = { from: '2026-11-01', to: '2026-11-30' }
const OCT_WEEK = { from: '2026-10-12', to: '2026-10-18' }
const NOV_WEEK = { from: '2026-11-16', to: '2026-11-22' }
const OCT_DAY = { from: '2026-10-13', to: '2026-10-13' }
const NOV_DAY = { from: '2026-11-17', to: '2026-11-17' }
const SUNDAY = { from: '2026-11-15', to: '2026-11-15' } // 쉰 날
const CASES: [name: string, a: DateRange, b: DateRange][] = [
  ['바로 앞 달', NOV, OCT],
  ['떨어진 달', NOV, SEP],
  ['B가 A보다 뒤인 달', OCT, NOV],
  ['떨어진 주', NOV_WEEK, OCT_WEEK],
  ['B가 뒤인 주', OCT_WEEK, NOV_WEEK],
  ['떨어진 하루', NOV_DAY, OCT_DAY],
  ['B가 뒤인 하루', OCT_DAY, NOV_DAY],
  ['B가 쉰 날(환자 0명)', NOV_DAY, SUNDAY],
  ['A가 쉰 날', SUNDAY, NOV_DAY],
]

/**
 * 따로 센 두 합계로는 알 수 없는 칸 하나: B에만 온 원장님의 환자 탭 doc.byDoc 줄. 그 줄의 tiers(84)는 A 끝까지 열두 달을 다시 세야 하는데
 * A 합계에는 그 원장님이 없다. rebaseTotals는 0으로 적지 않고 줄을 뺀다(카드는 '이 원장님은 …' 까닭 한 줄). 이 칸만 기대값에서 빼고 견준다
 */
function unknowable(a: BoardTotals, b: BoardTotals): string[] {
  return Object.keys(b.patients!.doc.byDoc).filter((key) => !Object.hasOwn(a.patients!.doc.byDoc, key))
}
function without(totals: BoardTotals, docs: readonly string[]): BoardTotals {
  const patients = totals.patients!
  const byDoc = Object.fromEntries(Object.entries(patients.doc.byDoc).filter(([key]) => !docs.includes(key)))
  return { ...totals, patients: { ...patients, doc: { ...patients.doc, byDoc } } }
}

describe('AC-12606.1: 비교 칸을 바꾼 합계 = 비교 기간을 주고 센 합계', () => {
  it.each(CASES)('AC-12606.1: %s — 탭 일곱이 모두 깊이 같고 저장본 검사도 지난다', (_, a, b) => {
    const now = board(a)
    const base = board(b)
    const want = board(a, b)
    for (const tab of BOARD_TOTALS_TABS) expect(want[tab], tab).not.toBeNull()
    expect(want).not.toEqual(now)
    const got = rebaseTotals(now, base)
    expect(got).toEqual(without(want, unknowable(now, base)))
    expect(validateBoardTotals(got)).not.toBeNull()
  })

  it('AC-12606.1: 시험 자료에 한쪽에만 있는 원장님 · 처방, 자보, 예약, 머문 시간, 금액이 다 들어 있다', () => {
    const want = board(NOV, OCT)
    expect(want.summary!.docs.map((doc) => doc.key)).toEqual(['d:01', 'd:02', OCT_DOC, NOV_DOC])
    expect(want.revenue!.byRx[G_ESW]).toMatchObject({ rev: 0, visits: 0 })
    expect(want.revenue!.byRx[G_ESW]!.prev!.rev).toBeGreaterThan(0)
    expect(want.revenue!.byRx[G_NEW]!.prev).toEqual({ rev: 0, visits: 0, days: 0, wdDays: [0, 0, 0, 0, 0, 0, 0] })
    expect(want.revenue!.byDocRx[OCT_DOC]![G_ESW]!.prev!.visits).toBeGreaterThan(0)
    expect(want.patients!.doc.all.auto[0]).toBeGreaterThan(0)
    expect(want.patients!.byDoc[OCT_DOC]).toMatchObject({ now: [0, 0, 0, 0] })
    expect(want.rx!.all.lines[G_ESW]).toMatchObject({ visits: 0 })
    expect(want.rx!.all.lines[G_ESW]!.prevVisits).toBeGreaterThan(0)
    expect(want.retention!.keep.prev!.all.n).toBeGreaterThan(0)
    expect(want.ops!.prevAppts!.lost).toBeGreaterThan(0)
    expect(want.ops!.prevStays!.types[0]!.n).toBeGreaterThan(0)
  })

  it('AC-12606.1: (겹치지 않는 두 기간에서) 같을 수 없는 칸은 B에만 온 원장님의 환자 탭 doc.byDoc 줄뿐이고, 0으로 적지 않고 뺀다', () => {
    const [now, base] = [board(NOV), board(OCT)]
    expect(unknowable(now, base)).toEqual([OCT_DOC])
    expect(board(NOV, OCT).patients!.doc.byDoc[OCT_DOC]!.tiers.people).toBeGreaterThan(0) // 다시 세면 0이 아니다
    expect(rebaseTotals(now, base).patients!.doc.byDoc).not.toHaveProperty(OCT_DOC)
  })

  it('AC-12606.1: 두 기간이 겹치면 매출 비교만 다르다 — computeBoard는 겹친 날을 보는 기간에만 세고, 여기서는 B 온 기간의 값이다', () => {
    const [a, b] = [{ from: '2026-10-15', to: '2026-11-15' }, OCT]
    const [now, base, want] = [board(a), board(b), board(a, b)]
    const got = rebaseTotals(now, base)
    expect({ ...got, revenue: null }).toEqual({ ...without(want, unknowable(now, base)), revenue: null })
    expect(got.revenue!.all.prev!.rev).toBe(base.revenue!.all.rev)
    expect(want.revenue!.all.prev!.rev).toBeLessThan(base.revenue!.all.rev)
  })

  it('AC-12606.1: 저장본이 이미 다른 상대와 견준 것이어도 그 상대에만 있던 원장님 · 처방 줄이 남지 않는다', () => {
    // 11월은 10월과, 12월은 9월과 견준 저장본이었다. 11월 · 12월에는 원장 C도 충격파도 없다
    const dec = { from: '2026-12-01', to: '2026-12-10' }
    expect(board(NOV, OCT).summary!.docs.map((doc) => doc.key)).toContain(OCT_DOC)
    expect(rebaseTotals(board(NOV, OCT), board(dec, SEP))).toEqual(board(NOV, dec))
  })

  it('AC-12606.1: 입력 둘은 바뀌지 않고 새 객체를 준다', () => {
    const [now, base] = [board(NOV, SEP), board(OCT, SEP)]
    const before = structuredClone([now, base])
    expect(rebaseTotals(now, base)).not.toBe(now)
    expect([now, base]).toEqual(before)
  })
})

describe('AC-12606.1: 저장본이 잘려 모르는 값과 정말 0', () => {
  // 운영 탭은 묶음 밖 코드를 접수 많은 위 30가지만 싣는다. B에서 30위 밖인 코드가 A에서는 30위 안일 때
  const [now, base] = [board(NOV), board(OCT)]
  const dropped = Object.keys(now.ops!.arrivals!.byRx).filter((key) => !Object.hasOwn(base.ops!.arrivals!.byRx, key))

  it('AC-12606.1: 위 30가지에서 잘린 코드는 원장님 탭(자르지 않음)의 접수 수로 채운다', () => {
    expect(Object.keys(base.ops!.arrivals!.byRx).filter((key) => key.startsWith('code:X')).length).toBeGreaterThanOrEqual(OPS_TOP_CODES - 8)
    const want = board(NOV, OCT).ops!.prevArrivals!
    expect(dropped.filter((key) => want.byRx[key]! > 0).length).toBeGreaterThan(0)
    expect(rebaseTotals(now, base).ops!.prevArrivals).toEqual(want)
  })

  it('AC-12606.1: 원장님 탭도 없으면 잘린 코드는 0으로 적지 않고 뺀다(다른 코드는 그대로)', () => {
    const got = rebaseTotals(now, { ...base, people: null }).ops!.prevArrivals!
    const want = board(NOV, OCT).ops!.prevArrivals!
    for (const key of Object.keys(want.byRx)) {
      if (dropped.includes(key)) expect(got.byRx, key).not.toHaveProperty([key])
      else expect(got.byRx[key], key).toBe(want.byRx[key])
    }
  })

  it('AC-12606.1: B의 코드가 30가지보다 적으면(잘리지 않음) 없는 코드는 정말 0이다', () => {
    const day = board(OCT_DAY)
    expect(Object.keys(day.ops!.arrivals!.byRx).filter((key) => key.startsWith('code:')).length).toBeLessThan(OPS_TOP_CODES)
    expect(rebaseTotals(now, { ...day, people: null }).ops!.prevArrivals).toEqual(board(NOV, OCT_DAY).ops!.prevArrivals)
  })

  it('AC-12606.1: 접수 수가 같은 원장님이 둘이면 누구 것인지 몰라 원장님 × 잘린 코드는 뺀다(전체 건은 그대로)', () => {
    const people = { ...base.people!, docs: base.people!.docs.map((doc) => ({ ...doc, visits: 7 })) }
    const got = rebaseTotals(now, { ...base, people }).ops!.prevArrivals!
    expect(got.byRx).toEqual(board(NOV, OCT).ops!.prevArrivals!.byRx)
    for (const inner of Object.values(got.byDocRx)) for (const key of dropped) expect(inner).not.toHaveProperty([key])
  })

  it('AC-12606.1: 다른 묶음 설정으로 센 저장본이면 그 묶음 · 코드의 비교 값은 0이 아니라 null이다', () => {
    const old = compute(OCT, null, { groups: [GROUPS[0]!] })
    const got = rebaseTotals(now, old)
    expect(got.revenue!.byRx[G_PT]!.prev).toEqual(board(NOV, OCT).revenue!.byRx[G_PT]!.prev)
    expect(got.revenue!.byRx[G_INJ]!.prev).toBeNull()
    expect(got.revenue!.byRx['code:INJ01']!.prev).toBeNull()
    expect(got.revenue!.byDocRx['d:01']![G_INJ]!.prev).toBeNull()
    expect(got.patients!.byRx[G_INJ]!.prev).toBeNull()
    expect(got.patients!.byRx['code:INJ01']!.prev).toBeNull()
    expect(got.patients!.byDocRx[NOV_DOC]![G_INJ]!.prev).toBeNull()
    expect(got.patients!.byDocRx[NOV_DOC]![G_PT]!.prev).toEqual([0, 0, 0, 0])
    expect(got.rx!.all.lines[G_INJ]!.prevVisits).toBeNull()
    expect(got.rx!.byDoc[NOV_DOC]!.lines['code:INJ01']!.prevVisits).toBeNull()
    expect(got.ops!.prevArrivals!.byRx).not.toHaveProperty([G_INJ])
    // 반대로 저장본에만 있는 묶음은 이 기간 수를 모르니 더하지 않는다
    expect(rebaseTotals(old, now).revenue!.byRx).not.toHaveProperty([G_INJ])
  })

  it('AC-12606.1: 금액 줄이 없는 도우미로 센 저장본이면 금액 비교만 null이다', () => {
    const old = compute(OCT, null, { rows: { ...ROWS, extra: { ...ROWS.extra!, pays: undefined, nonPays: undefined } } })
    expect(old.revenue).toBeNull()
    const got = rebaseTotals(now, old)
    expect(got.revenue!.all.prev).toBeNull()
    expect(got.summary!.docs.find((doc) => doc.key === NOV_DOC)!.prev).toEqual({ visits: 0, newPatients: 0, revenue: null })
    expect(got.summary!.docs.find((doc) => doc.key === OCT_DOC)!.now).toEqual({ visits: 0, newPatients: 0, revenue: 0 })
  })
})

describe('AC-12606.2: 비교할 합계가 없을 때', () => {
  it('AC-12606.2: 비교 칸이 모두 null이고 앞 저장본의 바로 앞 달 숫자 · 그 달에만 있던 줄이 남지 않는다', () => {
    expect(rebaseTotals(board(NOV, OCT), null)).toEqual(board(NOV))
    expect(rebaseTotals(board(SUNDAY, OCT), null)).toEqual(board(SUNDAY))
  })

  it.each(BOARD_TOTALS_TABS)('AC-12606.2: 탭 %s만 저장본에 없으면 그 탭 비교만 비고 다른 탭은 그대로다', (tab) => {
    const [now, base] = [board(NOV, SEP), board(OCT)]
    const full = rebaseTotals(now, base)
    const none = rebaseTotals(now, null)
    const got = rebaseTotals(now, { ...base, [tab]: null })
    for (const other of BOARD_TOTALS_TABS) {
      // 운영 탭의 잘린 코드는 원장님 탭에서 읽는다(위 시험) — 그 밖에는 탭끼리 기대지 않는다
      if (tab === 'people' && other === 'ops') continue
      expect(got[other], other).toEqual(other === tab ? none[other] : full[other])
    }
    if (tab !== 'people') expect(got[tab]).not.toEqual(full[tab]) // 원장님 탭에는 비교 칸이 없다
    expect(rebaseTotals({ ...now, [tab]: null }, base)[tab]).toBeNull()
  })
})

describe('AC-12606.3: 최근 30일의 재방문 칸', () => {
  // 최근 30일(11-12 ~ 12-11)은 아직 30일이 안 지나 재방문 카드가 앞 30일 무리(prev)를 '지금' 값으로 그린다
  const recent = { from: '2026-11-11', to: '2026-12-10' }
  const before = { from: '2026-10-12', to: '2026-11-10' }
  const farBack = { from: '2026-08-12', to: '2026-09-10' }

  it('AC-12606.3: keepRetention이면 재방문 칸은 앞 30일 무리 그대로이고 다른 탭만 바뀐다', () => {
    const now = board(recent, before)
    const base = board(farBack)
    const got = rebaseTotals(now, base, true)
    const want = board(recent, farBack)
    expect(got.retention).toEqual(now.retention)
    expect(got.retention!.fresh.prev).toEqual(board(before).retention!.fresh.cur)
    expect(got.retention!.fresh.prev).not.toEqual(want.retention!.fresh.prev)
    for (const tab of ['summary', 'revenue', 'rx', 'ops'] as const) expect(got[tab], tab).toEqual(want[tab])
    expect(rebaseTotals(now, null, true).retention).toEqual(now.retention)
  })

  it('AC-12606.3: 주지 않으면 재방문 비교 칸 다섯이 모두 base의 지금 값이다', () => {
    const base = board(farBack)
    const got = rebaseTotals(board(recent, before), base).retention!
    for (const key of ['fresh', 'again', 'fates', 'keep', 'comeBack'] as const) expect(got[key].prev, key).toEqual(base.retention![key].cur)
  })
})
