import { describe, expect, it, vi } from 'vitest'
import type { StatsRowsData } from '@/workers/stats/helperData'
import { BOARD_TOTALS_TABS, computeBoard } from './index'
import type { BoardComputeInput } from './input'

// 묶음 셈(stats-board design.md §3, 환자 자료 구역): 탭 셈 일곱을 같은 입력으로 부르고 v: 1 합계 하나로 모은다.
// 한 탭 셈이 던지면 그 탭만 null이고 나머지는 그대로다. 탭 셈은 Phase 2 탭 TASK가 채우므로 가짜로 바꾼다
const { seen, fake } = vi.hoisted(() => {
  const seen = { inputs: [] as unknown[], throwOn: new Set<string>() }
  const fake = (tab: string) => (input: unknown) => {
    seen.inputs.push(input)
    if (seen.throwOn.has(tab)) throw new Error(`${tab} 셈 실패`)
    return { tab }
  }
  return { seen, fake }
})
vi.mock('./summary', () => ({ computeSummary: fake('summary') }))
vi.mock('./revenue', () => ({ computeRevenue: fake('revenue') }))
vi.mock('./patients', () => ({ computePatients: fake('patients') }))
vi.mock('./retention', () => ({ computeRetention: fake('retention') }))
vi.mock('./rx', () => ({ computeRx: fake('rx') }))
vi.mock('./people', () => ({ computePeople: fake('people') }))
vi.mock('./ops', () => ({ computeOps: fake('ops') }))

const INPUT: BoardComputeInput = {
  range: { from: '2026-11-01', to: '2026-11-30' },
  prev: { from: '2026-10-01', to: '2026-10-31' },
  today: '2026-12-05',
  rows: {} as StatsRowsData,
  groups: [],
  codeNames: {},
  appts: [],
}

const TABS = ['summary', 'revenue', 'patients', 'retention', 'rx', 'people', 'ops']

describe('AC-10007.2 · AC-10024.2 computeBoard: 탭 셈 일곱 → board 합계 하나', () => {
  it('AC-10007.2: 열쇠는 v와 탭 일곱뿐이고 v는 1, 탭마다 그 탭 셈의 답이다', () => {
    seen.inputs.length = 0
    seen.throwOn.clear()
    const totals = computeBoard(INPUT)
    expect(Object.keys(totals)).toEqual(['v', ...TABS])
    expect(totals.v).toBe(1)
    for (const tab of TABS) expect(totals[tab as keyof typeof totals]).toEqual({ tab })
    expect(seen.inputs).toHaveLength(7)
    for (const input of seen.inputs) expect(input).toBe(INPUT)
    expect(BOARD_TOTALS_TABS).toEqual(TABS)
  })

  it('AC-10007.2: 한 탭 셈이 던지면 그 탭만 null이고 나머지 탭은 그대로다', () => {
    seen.throwOn.clear()
    seen.throwOn.add('rx')
    seen.throwOn.add('summary')
    const totals = computeBoard(INPUT)
    expect(totals.rx).toBeNull()
    expect(totals.summary).toBeNull()
    for (const tab of TABS.filter((t) => t !== 'rx' && t !== 'summary')) expect(totals[tab as keyof typeof totals]).toEqual({ tab })
    seen.throwOn.clear()
  })
})
