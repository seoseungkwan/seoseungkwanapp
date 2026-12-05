import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardPeriod } from '@/types/statsBoard'
import { blankSources, collectAll, type BoardSources } from './index'

// 묶음 파일(stats-board design.md §2): collectAll은 탭 모으기 일곱을 부르고 병원 이름 · 원장님 · 처방 묶음 · 알림 두 가지만 더한다.
// 탭 모으기는 Phase 2 탭 TASK가 채우므로 여기서는 가짜로 바꿔 묶음 파일만 본다
const { calls, fake } = vi.hoisted(() => {
  const calls: string[] = []
  const fake = (tab: string) => (src: unknown) => {
    calls.push(tab)
    return { tab, saw: (src as { clinic: { name: string } }).clinic.name }
  }
  return { calls, fake }
})
vi.mock('./summary', () => ({ collectSummary: fake('summary') }))
vi.mock('./revenue', () => ({ collectRevenue: fake('revenue') }))
vi.mock('./patients', () => ({ collectPatients: fake('patients') }))
vi.mock('./retention', () => ({ collectRetention: fake('retention') }))
vi.mock('./rx', () => ({ collectRx: fake('rx') }))
vi.mock('./people', () => ({ collectPeople: fake('people') }))
vi.mock('./ops', () => ({ collectOps: fake('ops') }))

const PERIOD: BoardPeriod = {
  key: 'q30d',
  name: '최근 30일',
  range: { from: '2026-11-05', to: '2026-12-04' },
  prev: { from: '2026-10-06', to: '2026-11-04' },
  prevName: '지난 30일',
  yoy: null,
  partial: false,
  savedAt: null,
  today: '2026-12-05',
}

const TABS = ['summary', 'revenue', 'patients', 'retention', 'rx', 'people', 'ops']

function sources(over: Partial<BoardSources> = {}): BoardSources {
  return { ...blankSources(PERIOD), clinic: { name: '샘플정형외과의원', emr: 'bit', hours: null }, ...over }
}

beforeEach(() => {
  calls.length = 0
})

describe('AC-10001.1 묶음 파일 collectAll: 탭 일곱의 모으기를 모아 BoardData 하나로', () => {
  it('AC-10001.1: 탭 모으기 일곱을 한 번씩 같은 자료로 부르고 그 답을 탭 열쇠 자리에 둔다', () => {
    const data = collectAll(sources())
    expect([...calls].sort()).toEqual([...TABS].sort())
    expect(Object.keys(data.slices)).toEqual(TABS)
    for (const tab of TABS) expect(data.slices[tab as keyof typeof data.slices]).toEqual({ tab, saw: '샘플정형외과의원' })
    expect(data.period).toBe(PERIOD)
  })

  it('AC-10001.1: 병원 이름 · 원장님 목록을 옮기고, 처방 묶음은 코드 든 것만 차례(sortOrder)대로 통계 탭과 같은 열쇠로 둔다', () => {
    const data = collectAll(
      sources({
        doctors: [
          { code: '01', name: '원장 A' },
          { code: '02', name: '원장 B' },
        ],
        rxGroups: [
          { id: 'g2', name: '주사', codes: ['INJ1', 'INJ2'], sortOrder: 2 },
          { id: 'g1', name: '도수치료', codes: ['DS060'], sortOrder: 1 },
          { id: 'g3', name: '빈 묶음', codes: [], sortOrder: 3 },
          { id: 'g4', name: '같은 코드', codes: ['DS060'], sortOrder: 4 },
        ],
      }),
    )
    expect(data.clinic.name).toBe('샘플정형외과의원')
    expect(data.clinic.doctors).toEqual([
      { code: '01', name: '원장 A' },
      { code: '02', name: '원장 B' },
    ])
    expect(data.clinic.groups.map((group) => [group.name, group.codes])).toEqual([
      ['도수치료', ['DS060']],
      ['주사', ['INJ1', 'INJ2']],
    ])
    for (const group of data.clinic.groups) expect(group.key).toMatch(/^t[0-9a-f]{16}$/)
  })

  it('AC-10001.1: 알림 두 가지 — 옛 도우미(판을 알고 0.18.0 아래) · 의사랑 의원', () => {
    expect(collectAll(sources()).notes).toEqual({ helperOld: false, uisarang: false })
    expect(collectAll(sources({ helper: { version: '0.17.0', board: false } })).notes.helperOld).toBe(true)
    expect(collectAll(sources({ helper: { version: '0.18.0', board: true } })).notes.helperOld).toBe(false)
    // 이 기기에 도우미가 없으면(저장본으로 봄) 옛 도우미라 하지 않는다
    expect(collectAll(sources({ helper: { version: null, board: false } })).notes.helperOld).toBe(false)
    expect(collectAll(sources({ clinic: { name: 'x', emr: 'uisarang', hours: null } })).notes.uisarang).toBe(true)
  })

  it('AC-10001.1: blankSources는 자료가 하나도 없는 모양이다(탭 시험 자료의 바탕)', () => {
    const blank = blankSources(PERIOD)
    expect(blank.period).toBe(PERIOD)
    expect(blank.totals).toBeNull()
    expect(blank.months).toEqual({})
    expect(blank.rxGroups).toEqual([])
    expect(blank.doctors).toEqual([])
    expect(blank.server).toEqual({ adCosts: [], doctorGoals: [], groupGoals: [], peers: null })
    expect(blank.helper).toEqual({ version: null, board: false })
    expect(blank.clinic).toEqual({ name: '', emr: 'bit', hours: null })
  })
})
