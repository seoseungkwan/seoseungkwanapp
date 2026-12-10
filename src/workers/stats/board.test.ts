import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BOARD_TOTALS_TABS, computeBoard, type BoardAppt, type BoardTotals } from '@/lib/analytics/board'
import type { RxGroupDef } from '@/types/analysis'
import { boardJob } from './board'
import type { StatsRowsData } from './helperData'
import type { BitMemory } from './jobs'

// Worker 'board' 일(spec stats-board AC-10007.1·AC-10024.1, design.md §4, 환자 자료 구역). 남긴 메모리의 도우미 답 그대로 ·
// 실은 묶음 · 코드 이름 · 화면이 준 예약으로 computeBoard(TASK-1)를 부르고, 탭마다 lib/payload/board 검사를 지난 합계만 돌려준다.
// computeBoard는 흉내(spy)로 감싸 부른 인자를 보고, 탭 셈 답을 바꿔 본다. 메모리·예약·이름은 모두 지어낸 값이다

vi.mock('@/lib/analytics/board', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/analytics/board')>()
  return { ...real, computeBoard: vi.fn(real.computeBoard) }
})

beforeEach(() => {
  vi.mocked(computeBoard).mockClear()
})

const chartLike = (n: number) => ['4', String(n).padStart(5, '0')].join('')
const RANGE = { from: '2026-09-01', to: '2026-11-30' }
const GROUPS: RxGroupDef[] = [{ id: 't00000000000000b1', codes: ['MM042'] }]
// computeBoard가 흉내라 모양만 맞춘 가짜 답이다(진짜 답의 셈은 lib/analytics/board 시험 몫)
const DATA = { v: 6, codes: [['MM042', '가짜 표층열'], ['B4001', '가짜 혈액검사']] } as unknown as StatsRowsData
const APPTS: BoardAppt[] = [{ chart: chartLike(1), day: '2026-10-02', staff: 's1', kind: 'k1', state: 'came', made: '2026-09-30' }]

function memory(over: Partial<BitMemory> = {}): BitMemory {
  return {
    v: 6,
    range: { ...RANGE },
    extra: {} as BitMemory['extra'],
    first: new Map(),
    patientDays: [],
    consumption: [],
    groups: GROUPS,
    pays: null,
    doses: null,
    data: DATA,
    ...over,
  }
}

const ASK = { from: '2026-10-01', to: '2026-10-31', previous: { from: '2026-09-01', to: '2026-09-30' }, today: '2026-12-01', appts: APPTS }
const NO_TABS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }

describe('AC-10007.1 boardJob', () => {
  it('AC-10007.1: 메모리가 없거나(불러오기 전) v2 답(접수 줄 없음)이면 null — 셈을 부르지 않는다', () => {
    expect(boardJob(null, ASK)).toBeNull()
    expect(boardJob(memory({ v: 2, extra: null }), ASK)).toBeNull()
    expect(computeBoard).not.toHaveBeenCalled()
  })

  it.each([
    ['불러온 범위 앞에서 시작', { from: '2026-08-31', to: '2026-10-31' }],
    ['불러온 범위 뒤에서 끝남', { from: '2026-10-01', to: '2026-12-01' }],
    ['끝이 시작보다 앞', { from: '2026-10-31', to: '2026-10-01' }],
    ['날짜 모양이 아님', { from: '2026-10', to: '2026-10-31' }],
  ])('AC-10007.1: 기간이 %s이면 null', (_name, range) => {
    expect(boardJob(memory(), { ...ASK, ...range })).toBeNull()
    expect(computeBoard).not.toHaveBeenCalled()
  })

  it('AC-10007.1: 남긴 도우미 답 그대로 · 실은 묶음 · 코드 이름 표 · 기간 · 견줄 기간 · 오늘 · 예약으로 computeBoard를 부른다', () => {
    const bit = memory()
    expect(boardJob(bit, ASK)).toEqual(NO_TABS)
    expect(computeBoard).toHaveBeenCalledTimes(1)
    const [input] = vi.mocked(computeBoard).mock.lastCall!
    expect(input).toEqual({
      range: { from: ASK.from, to: ASK.to },
      prev: ASK.previous,
      today: ASK.today,
      rows: DATA,
      groups: GROUPS,
      codeNames: { MM042: '가짜 표층열', B4001: '가짜 혈액검사' },
      appts: APPTS,
      stay: { view: [], skip: [] },
    })
    expect(input.rows).toBe(DATA)
  })

  it('AC-10007.1: 견줄 기간이 없거나 불러온 범위 밖이면 prev null', () => {
    boardJob(memory(), { ...ASK, previous: null })
    expect(vi.mocked(computeBoard).mock.lastCall![0].prev).toBeNull()
    boardJob(memory(), { ...ASK, previous: { from: '2026-08-01', to: '2026-08-31' } })
    expect(vi.mocked(computeBoard).mock.lastCall![0].prev).toBeNull()
  })

  it('AC-10024.1: 탭 합계가 lib/payload/board 검사에 걸리면(차트번호 모양 · 날짜 줄 · 모양이 다름) 그 탭만 null, 나머지 탭은 그대로', () => {
    // 지금 탭 검사는 null만 받는다(탭 TASK가 모양을 넓힌다). 그래서 null 아닌 탭은 모두 걸려 null이 된다
    const leaky = {
      ...NO_TABS,
      summary: { top: chartLike(2) },
      retention: { days: ['2026-10-02', '2026-10-03'] },
      ops: { n: 3 },
    } as unknown as BoardTotals
    vi.mocked(computeBoard).mockReturnValueOnce(leaky)
    const totals = boardJob(memory(), ASK)
    expect(totals).toEqual(NO_TABS)
    expect(JSON.stringify(totals)).not.toContain(chartLike(2))
    expect(Object.keys(totals!)).toEqual(['v', ...BOARD_TOTALS_TABS])
  })
})

// 환자가 머문 시간(spec new-stay AC-10903.2 · design.md '묻기 잇기'): 화면이 실은 볼 · 뺄 처방 코드가 computeBoard 입력까지 간다.
// Worker가 받은 코드는 앞뒤 빈칸을 없앤 대문자로 한 번 더 맞추고, 글자가 아닌 것 · 빈 글자는 버린다. 코드는 모두 지어낸 값이다
describe('AC-10903.2 boardJob — 고른 처방 코드', () => {
  it('AC-10903.2: 묻기의 stay(볼 · 뺄 코드)를 대문자로 맞춰 computeBoard에 넘긴다', () => {
    boardJob(memory(), { ...ASK, stay: { view: [' mm042 ', 'B4001'], skip: ['ds060'] } })
    expect(vi.mocked(computeBoard).mock.lastCall![0].stay).toEqual({ view: ['MM042', 'B4001'], skip: ['DS060'] })
  })

  it('AC-10903.2: stay가 없거나 모양이 틀리면 빈 코드로 센다(모든 내원)', () => {
    boardJob(memory(), ASK)
    expect(vi.mocked(computeBoard).mock.lastCall![0].stay).toEqual({ view: [], skip: [] })
    boardJob(memory(), { ...ASK, stay: { view: 'MM042', skip: [1, '', null] } as never })
    expect(vi.mocked(computeBoard).mock.lastCall![0].stay).toEqual({ view: [], skip: [] })
  })
})
