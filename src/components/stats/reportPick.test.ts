import { describe, expect, it } from 'vitest'
import { eachDay } from '@/lib/analytics/dates'
import type { DayPayload } from '@/types/payload'
import type { StatsRxGroup } from '@/types/rxGroups'
import { pickRange, pickReportText } from './periodPick'
import { pickReport, topRx } from './reportPick'
import { groupKey } from './treatmentView'
import { statsRange, summaryCells, type StatsInput, type StatsRange } from './view'

// 보고 탭 '원장님 보고 문장'의 [고른 기간 보고] 글 (stats-restore REQ-17703 AC-17703.3, design.md §4 · 옛 StatsSections topRx · pickReport).
// 입력은 가짜 날 줄 · 묶음뿐이다(모두 지어낸 값, 환자 이름 · 차트번호 없음)

const TODAY = '2026-11-06'
const DOSU: StatsRxGroup = { id: 'g1', name: '가짜 도수', codes: ['MM001'], sortOrder: 0 }
const SHOCK: StatsRxGroup = { id: 'g2', name: '가짜 충격파', codes: ['MM002'], sortOrder: 1 }
const INJ: StatsRxGroup = { id: 'g3', name: '가짜 주사', codes: ['MM003'], sortOrder: 2 }
const EMPTY: StatsRxGroup = { id: 'g4', name: '가짜 빈 묶음', codes: [], sortOrder: 3 }
const OUT: StatsRxGroup = { id: 'g5', name: '가짜 안 센 묶음', codes: ['MM005'], sortOrder: 4 }

type Line = DayPayload['groups'][number]
const line = (group: StatsRxGroup, patients: number, newPatients = 0): Line => ({ id: groupKey(group.codes, group), patients, newPatients, returning: patients - newPatients })

function day(ymd: string, groups: Line[]): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients: 10, newPatients: 2, returning: 8, unknown: 0 },
    rx: [],
    groups: [...groups].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    revisit: { cohort: 0, within7: null, within14: null, within30: null, after30: null },
  }
}

// 날마다 도수 3건 · 충격파 2건 · 주사 1건(OUT 묶음은 날 줄에 없어 stale)
const daysOf = (range: StatsRange) => {
  const from = range.lastYear?.from ?? range.previous.from
  return eachDay({ from, to: range.current.to }).map((ymd) => day(ymd, [line(DOSU, 3, 1), line(SHOCK, 2), line(INJ, 1)]))
}
const inputOf = (range: StatsRange): StatsInput => {
  const days = daysOf(range)
  return { days, covered: [{ from: days[0]!.day, to: days[days.length - 1]!.day }], range }
}

const october = pickRange(TODAY, { kind: 'month', unit: 'day', month: '2026-10' }, false)

describe('AC-17703.3 처방 묶음 1 · 2위(topRx)', () => {
  it('AC-17703.3: 준비된 묶음 줄 가운데 건수 큰 차례로 둘만, 묶음 이름 · 건수만 준다(빈 묶음 · 다시 불러와야 하는 묶음은 뺀다)', () => {
    const input = inputOf(october)
    expect(topRx(input, [INJ, EMPTY, OUT, SHOCK, DOSU])).toEqual([
      { name: '가짜 도수', count: 93 },
      { name: '가짜 충격파', count: 62 },
    ])
  })

  it('AC-17703.3: 준비된 묶음이 없으면 빈 목록이다', () => {
    expect(topRx(inputOf(october), [EMPTY, OUT])).toEqual([])
  })
})

describe('AC-17703.3 고른 기간 보고(pickReport)', () => {
  it('AC-17703.3: 빠른 기간이 아니면(range.period === null) 고른 기간 글은 pickReportText(range, summaryCells(input), topRx)이다', () => {
    const input = inputOf(october)
    const groups = [DOSU, SHOCK, INJ]
    const pick = pickReport(input, groups)
    expect(pick).toEqual({ label: '2026년 10월 1일 – 31일', text: pickReportText(october, summaryCells(input), topRx(input, groups)) })
    expect(pick!.text).toContain('2026년 10월 1일 – 31일 환자는 하루 평균 10명')
    expect(pick!.text).toContain('처방은 가짜 도수 93건, 가짜 충격파 62건 순으로 많았습니다.')
  })

  it('AC-17703.3: 빠른 기간(최근 7 · 30 · 90일 · 12달)이면 [고른 기간 보고]가 없다(null)', () => {
    for (const period of ['7d', '30d', '90d', '12m'] as const) {
      const range = statsRange(TODAY, period)
      expect(pickReport(inputOf(range), [DOSU]), period).toBeNull()
    }
  })

  it('AC-17703.3: 고른 기간에 날 숫자가 없으면 글은 null(만들 수 없음)이고 이름은 그대로다', () => {
    const pick = pickReport({ days: [], covered: [], range: october }, [DOSU])
    expect(pick).toEqual({ label: '2026년 10월 1일 – 31일', text: null })
  })
})
