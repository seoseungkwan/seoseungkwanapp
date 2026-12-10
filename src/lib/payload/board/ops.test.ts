import { describe, expect, it } from 'vitest'
import type { OpsTotals } from '@/lib/analytics/board/ops'
import type { StayTotals } from '@/lib/analytics/board/stays'
import { validateBoardTotals } from './index'
import { checkOpsTotals } from './ops'

// 운영·예약 탭 board 합계 모양 검사(spec stats-board AC-10007.2 · REQ-10016). 공통 검사(차트번호 모양 글 · 날짜 줄)는 index.ts가 먼저 하고,
// 이 검사는 운영·예약 합계의 열쇠 · 칸 수 · 범위만 본다. 틀리면 그 줄을 통째로 버린다
const G1 = 't0000000000000001'

function good(): OpsTotals {
  return {
    arrivals: {
      open: [1, 1, 0, 0, 0, 1, 0],
      all: { n: 3, wd: [1, 1, 0, 0, 0, 1, 0], mn: [[1, 53, 1], [2, 57, 1], [6, 143, 1]] },
      byDoc: { 'd:01': { n: 2, wd: [1, 1, 0, 0, 0, 0, 0], mn: [[1, 53, 1], [2, 57, 1]] } },
      byRx: { [G1]: { n: 1, wd: [1, 0, 0, 0, 0, 0, 0], hr: [[1, 8, 1]] }, 'code:MM042': { n: 0, wd: [0, 0, 0, 0, 0, 0, 0], hr: [] } },
      byDocRx: { 'd:01': { [G1]: { n: 1, wd: [1, 0, 0, 0, 0, 0, 0], hr: [[1, 20, 1]] } } },
    },
    prevArrivals: {
      open: [0, 1, 0, 0, 0, 0, 0],
      all: { n: 1, wd: [0, 1, 0, 0, 0, 0, 0], mn: [[2, 0, 1]] },
      byDoc: {},
      byRx: { [G1]: 1, 'code:MM042': 0 },
      byDocRx: { 'd:01': { [G1]: 1 } },
    },
    appts: { visits: 5, booked: 4, noshow: 3, lost: 49000, lead: [1, 1, 1, 1, 1] },
    prevAppts: { visits: 1, booked: 1, noshow: 0, lost: null, lead: [0, 0, 0, 0, 0] },
  }
}

type Mutate = (value: Record<string, unknown> & OpsTotals) => void
const broken = (mutate: Mutate): unknown => {
  const value = structuredClone(good()) as Record<string, unknown> & OpsTotals
  mutate(value)
  return value
}

describe('AC-10016.1 운영·예약 합계 모양 검사', () => {
  it('AC-10016.1: 정해 둔 모양의 합계와 null(세지 못함), 칸마다 null인 합계를 받는다', () => {
    expect(checkOpsTotals(null)).toBe(true)
    expect(checkOpsTotals(good())).toBe(true)
    expect(checkOpsTotals({ arrivals: null, prevArrivals: null, appts: null, prevAppts: null })).toBe(true)
  })

  it.each<[string, Mutate]>([
    ['모르는 열쇠', (v) => Object.assign(v, { waits: [] })],
    ['옛 칸 이름 visits(AC-10026.2)', (v) => {
      Object.assign(v, { visits: v.arrivals })
      delete (v as Partial<OpsTotals>).arrivals
    }],
    ['열쇠 빠짐', (v) => delete (v as Partial<OpsTotals>).prevAppts],
    ['요일 칸 수', (v) => (v.arrivals!.open = [1, 1, 0, 0, 0, 1])],
    ['음수 건', (v) => (v.arrivals!.all.n = -1)],
    ['소수 건', (v) => (v.arrivals!.all.wd[0] = 1.5)],
    ['요일 0', (v) => (v.arrivals!.all.mn[0] = [0, 53, 1])],
    ['10분 칸 144', (v) => (v.arrivals!.all.mn[0] = [1, 144, 1])],
    ['0건 칸', (v) => (v.arrivals!.all.mn[0] = [1, 53, 0])],
    ['칸 셋이 아님', (v) => (v.arrivals!.all.mn[0] = [1, 53])],
    ['시 칸 7시', (v) => (v.arrivals!.byRx[G1].hr[0] = [1, 7, 1])],
    ['시 칸 21시', (v) => (v.arrivals!.byRx[G1].hr[0] = [1, 21, 1])],
    ['원장님 칸에 시 칸', (v) => Object.assign(v.arrivals!.byDoc['d:01'], { hr: [] })],
    ['처방 칸에 10분 칸', (v) => Object.assign(v.arrivals!.byRx[G1], { mn: [] })],
    ['빈 원장님 열쇠', (v) => (v.arrivals!.byDoc[''] = v.arrivals!.byDoc['d:01'])],
    ['원장님 열쇠가 d: 앞말 없는 맨 코드(옛 꼴)', (v) => (v.arrivals!.byDoc['01'] = v.arrivals!.byDoc['d:01'])],
    ['원장님 × 처방 열쇠가 d: 앞말 없는 맨 코드(옛 꼴)', (v) => (v.arrivals!.byDocRx['01'] = {})],
    ['비교 원장님 열쇠가 d: 앞말 없는 맨 코드(옛 꼴)', (v) => (v.prevArrivals!.byDocRx['01'] = {})],
    ['비교 처방 칸이 수가 아님', (v) => ((v.prevArrivals!.byRx as Record<string, unknown>)[G1] = { n: 1 })],
    ['예약 칸 열쇠', (v) => Object.assign(v.appts!, { cancel: 1 })],
    ['예약 있던 내원이 내원보다 많음', (v) => (v.appts!.booked = 6)],
    ['놓친 매출 음수', (v) => (v.appts!.lost = -1)],
    ['날수 칸 넷', (v) => (v.appts!.lead = [1, 1, 1, 1])],
  ])('AC-10016.1: %s이면 거절한다', (_name, mutate) => {
    expect(checkOpsTotals(broken(mutate))).toBe(false)
  })

  it("AC-10026.1: 숫자만 5자리 넘는 원장님 코드도 'd:' 열쇠면 받는다", () => {
    const value = broken((v) => {
      v.arrivals!.byDoc = { 'd:123456': v.arrivals!.byDoc['d:01']! }
      v.arrivals!.byDocRx = { 'd:123456': v.arrivals!.byDocRx['d:01']! }
    })
    expect(checkOpsTotals(value)).toBe(true)
    expect(validateBoardTotals({ v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: value })).not.toBeNull()
  })

  it('AC-10016.1: board 몸 검사(validateBoardTotals)가 운영·예약 합계를 받고, 틀린 운영 합계면 몸 전체를 버린다', () => {
    const body = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: good() }
    expect(validateBoardTotals(body)).toEqual(body)
    expect(validateBoardTotals({ ...body, ops: broken((v) => (v.appts!.lead = [])) })).toBeNull()
  })
})

// 환자가 머문 시간(spec new-stay AC-10906.1): 새 판은 네 칸 뒤에 stays · prevStays를 쓰고, 옛 저장 줄에는 두 칸이 없다.
// 검사는 둘 다 받고 하나만 있으면 거절한다. 두 칸 속 모양은 payload/board/stays.ts가 본다. 숫자는 모두 지어낸 값이다
function stayGood(): StayTotals {
  const bars = (length: number) => Array.from({ length }, () => ({ n: 0, med: null }))
  return {
    all: 3,
    noPay: 1,
    noView: 0,
    withSkip: 1,
    types: [{ n: 1, med: 33, sum: 33, over: 0 }, { n: 0, med: null, sum: 0, over: 0 }, { n: 0, med: null, sum: 0, over: 0 }, { n: 1, med: 33, sum: 33, over: 0 }],
    days: [bars(7).map((one, i) => (i === 2 ? { n: 1, med: 33 } : one)), bars(7), bars(7), bars(7).map((one, i) => (i === 2 ? { n: 1, med: 33 } : one))],
    hours: [bars(10), bars(10), bars(10), bars(10)],
  }
}

describe('AC-10906.1 운영 합계의 머문 시간 두 칸(옛 줄 · 새 줄)', () => {
  it('AC-10906.1: 두 칸이 없는 옛 줄과 두 칸이 있는 새 줄(값 또는 null)을 모두 받는다', () => {
    expect(checkOpsTotals(good())).toBe(true)
    expect(checkOpsTotals({ ...good(), stays: null, prevStays: null })).toBe(true)
    expect(checkOpsTotals({ ...good(), stays: stayGood(), prevStays: null })).toBe(true)
    expect(checkOpsTotals({ ...good(), stays: stayGood(), prevStays: stayGood() })).toBe(true)
  })

  it.each<[string, Record<string, unknown>]>([
    ['stays만 있음', { stays: null }],
    ['prevStays만 있음', { prevStays: null }],
    ['stays 모양이 틀림', { stays: { ...stayGood(), all: 4 }, prevStays: null }],
    ['prevStays 모양이 틀림', { stays: null, prevStays: { ...stayGood(), types: [] } }],
    ['stays가 배열', { stays: [], prevStays: null }],
    ['두 칸에 모르는 열쇠까지', { stays: null, prevStays: null, codes: [] }],
  ])('AC-10906.1: %s이면 거절한다', (_name, extra) => {
    expect(checkOpsTotals({ ...good(), ...extra })).toBe(false)
  })

  it('AC-10906.1: board 몸 검사(validateBoardTotals)가 두 칸이 있는 운영 합계를 받고, 두 칸 모양이 틀리면 몸 전체를 버린다', () => {
    const body = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: { ...good(), stays: stayGood(), prevStays: stayGood() } }
    expect(validateBoardTotals(body)).toEqual(body)
    expect(validateBoardTotals({ ...body, ops: { ...body.ops, prevStays: { ...stayGood(), noPay: -1 } } })).toBeNull()
  })
})
