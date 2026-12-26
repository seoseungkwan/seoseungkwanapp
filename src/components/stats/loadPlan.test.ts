import { describe, expect, it } from 'vitest'
import commands from '@/lib/bridge/commands.json'
import { addDays, addMonths, compareYmd, diffDays, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { DayPayload, MonthPayload, MonthSections } from '@/types/payload'
import type { StatsLoaded } from '@/types/stats'
import {
  LOAD_SPANS,
  MAX_READ_DAYS,
  REVENUE_HINT,
  doneText,
  leadRange,
  loadHint,
  mendLead,
  monthsLabel,
  normalPlan,
  partSave,
  planLoad,
  progressText,
  revenueProgressText,
  stoppedText,
  type LoadPart,
  type LoadSpan,
} from './loadPlan'
import { pickRange, type StatsChoice } from './periodPick'
import { rangeOf, statsRange, type StatsRange } from './view'

// 통계 비트 불러올 기간의 나눠 읽기 계획과 글 (stats-load-range REQ-3301·REQ-3302·REQ-3303·REQ-3305, design.md loadPlan.ts).
// 시험의 오늘은 2026-11-09(월)이고 '오늘 진료 끝'은 꺼져 있다(끝난 마지막 날 = 어제 11월 8일). 숫자는 모두 지어낸 값이다

const TODAY = '2026-11-09'
const SPANS: LoadSpan[] = ['view', '1y', '2y', 'all']
const recent30 = statsRange(TODAY, '30d')
const recent12m = statsRange(TODAY, '12m')
const monthPick = (month: string) => pickRange(TODAY, { kind: 'month', unit: 'day', month }, false)
const yearPick = (year: string) => pickRange(TODAY, { kind: 'year', year }, false)
const days = (span: DateRange) => diffDays(span.from, span.to) + 1
const saves = (parts: readonly LoadPart[]) => parts.map((part) => part.save)
const reads = (parts: readonly LoadPart[]) => parts.map((part) => part.read)

describe('AC-3301.1 불러올 기간 단추 이름', () => {
  it("AC-3301.1 LOAD_SPANS는 차례로 지금 보는 기간 · 최근 1년 · 최근 2년 · 전체 기간이고 '2020년부터 전부'라는 이름은 없다", () => {
    expect(LOAD_SPANS.map(({ span }) => span)).toEqual(SPANS)
    expect(LOAD_SPANS.map(({ name }) => name)).toEqual(['지금 보는 기간', '최근 1년', '최근 2년', '전체 기간'])
    expect(LOAD_SPANS.some(({ name }) => name.includes('2020년부터'))).toBe(false)
  })
})

describe('AC-3302.1 읽을 전체 기간(whole)', () => {
  it('AC-3302.1 최근 30일: 지금 보는 기간은 range.load, 1년·2년은 11·23달 전 달 1일, 전체 기간은 이름을 바꿔도 2020-01-01부터 오늘까지', () => {
    expect(recent30.load).toEqual({ from: '2026-09-01', to: TODAY })
    expect(planLoad(TODAY, recent30, 'view').whole).toEqual(recent30.load)
    expect(SPANS.map((span) => planLoad(TODAY, recent30, span).whole)).toEqual([
      { from: '2026-09-01', to: TODAY },
      { from: '2025-12-01', to: TODAY },
      { from: '2024-12-01', to: TODAY },
      { from: '2020-01-01', to: TODAY },
    ])
  })

  it('AC-3302.1 range.load가 단추 첫날보다 앞이면 range.load 첫날이다', () => {
    expect(recent12m.load.from).toBe('2024-12-01')
    expect(planLoad(TODAY, recent12m, '1y').whole).toEqual({ from: '2024-12-01', to: TODAY })
    const year2020 = yearPick('2020')
    expect(year2020.load.from).toBe('2019-01-01')
    expect(planLoad(TODAY, year2020, 'all').whole).toEqual({ from: '2019-01-01', to: TODAY })
  })

  it('AC-3302.1 plan.span은 고른 것이다', () => {
    for (const span of SPANS) expect(planLoad(TODAY, recent30, span).span).toBe(span)
  })

  // 기간 줄 [이 기간 불러오기](spec stats-board AC-10027.7, design.md §12): 'view'는 고른 board 기간 + 비교 기간(cover)도 덮는다
  it('AC-10027.7: 지금 보는 기간(view)에 덮을 기간을 주면 whole 첫날은 range.load 첫날과 그 첫날 중 이른 날이고, 다른 단추 · 안 주면 그대로다', () => {
    const cover = { from: '2025-11-01', to: '2026-11-08' }
    expect(planLoad(TODAY, recent30, 'view', cover).whole).toEqual({ from: '2025-11-01', to: TODAY })
    expect(planLoad(TODAY, recent30, 'view', { from: '2026-10-01', to: '2026-11-08' }).whole).toEqual(recent30.load)
    expect(planLoad(TODAY, recent30, 'view', null).whole).toEqual(recent30.load)
    expect(planLoad(TODAY, recent30, '1y', cover).whole).toEqual(planLoad(TODAY, recent30, '1y').whole)
    // 덮을 기간이 넓어져도 keepAt 조각(Worker에 남길 조각)은 지금 보는 기간을 담는다
    const plan = planLoad(TODAY, recent30, 'view', cover)
    const kept = plan.parts[plan.keepAt]!.read
    expect(compareYmd(kept.from, recent30.current.from) <= 0 && compareYmd(kept.to, recent30.current.to) >= 0).toBe(true)
  })
})

describe('AC-3302.2 800일 이하는 한 번에', () => {
  it('AC-3302.2 MAX_READ_DAYS는 800이다', () => {
    expect(MAX_READ_DAYS).toBe(800)
  })

  it('AC-3302.2 최근 2년(709일)은 조각 하나이고 save = read = whole, keepAt 0', () => {
    const plan = planLoad(TODAY, recent30, '2y')
    expect(days(plan.whole)).toBe(709)
    expect(plan.parts).toEqual([{ save: plan.whole, read: plan.whole }])
    expect(plan.keepAt).toBe(0)
  })

  it('AC-3302.2 지금 보는 기간(최근 30일)도 조각 하나다', () => {
    const plan = planLoad(TODAY, recent30, 'view')
    expect(plan.parts).toEqual([{ save: recent30.load, read: recent30.load }])
    expect(plan.keepAt).toBe(0)
  })

  it('AC-3302.2 2025년 9월 일별(800일)은 하나, 2025년 8월 일별(831일)은 둘', () => {
    const september = planLoad(TODAY, monthPick('2025-09'), 'view')
    expect(september.whole).toEqual({ from: '2024-09-01', to: TODAY })
    expect(days(september.whole)).toBe(800)
    expect(september.parts).toEqual([{ save: september.whole, read: september.whole }])
    const august = planLoad(TODAY, monthPick('2025-08'), 'view')
    expect(days(august.whole)).toBe(831)
    expect(august.parts).toHaveLength(2)
  })
})

describe('AC-3302.3 800일을 넘으면 24달씩 새것부터', () => {
  it('AC-3302.3 최근 30일 + 전체 기간: save 넷', () => {
    expect(saves(planLoad(TODAY, recent30, 'all').parts)).toEqual([
      { from: '2024-12-01', to: '2026-11-09' },
      { from: '2022-12-01', to: '2024-11-30' },
      { from: '2020-12-01', to: '2022-11-30' },
      { from: '2020-01-01', to: '2020-11-30' },
    ])
  })

  it('AC-3302.3 2025년 8월 일별: 가장 옛 조각은 whole 첫날에 시작한다', () => {
    expect(saves(planLoad(TODAY, monthPick('2025-08'), 'view').parts)).toEqual([
      { from: '2024-12-01', to: '2026-11-09' },
      { from: '2024-08-01', to: '2024-11-30' },
    ])
  })
})

describe('AC-3302.4 read는 이웃 조각 쪽으로 31일씩 더한 것', () => {
  it('AC-3302.4 최근 30일 + 전체 기간: read 넷', () => {
    expect(reads(planLoad(TODAY, recent30, 'all').parts)).toEqual([
      { from: '2024-10-31', to: '2026-11-09' },
      { from: '2022-10-31', to: '2024-12-31' },
      { from: '2020-10-31', to: '2022-12-31' },
      { from: '2020-01-01', to: '2020-12-31' },
    ])
  })

  it('AC-3302.4 2월 예: 오늘 2027-01-15 + 전체 기간의 둘째 read는 2023-01-01 ~ 2025-03-03 (한 달씩이면 2월 28일에 끝나 1월 말 날의 30일 창이 잘렸다)', () => {
    const today = '2027-01-15'
    const second = planLoad(today, statsRange(today, '30d'), 'all').parts[1]
    expect(second).toEqual({ save: { from: '2023-02-01', to: '2025-01-31' }, read: { from: '2023-01-01', to: '2025-03-03' } })
  })

  it('AC-3302.4 2월 예: 오늘 2027-02-10 + 전체 기간의 첫 read는 2025-01-29부터 (한 달씩이면 2월 1일부터라 3월 초 날의 앞 30일이 잘렸다)', () => {
    const today = '2027-02-10'
    const first = planLoad(today, statsRange(today, '30d'), 'all').parts[0]
    expect(first).toEqual({ save: { from: '2025-03-01', to: today }, read: { from: '2025-01-29', to: today } })
  })

  it('AC-3302.4 2026 ~ 2032년 모든 오늘 × 네 단추 × load 첫날 셋: read ≤ 800일, save ≤ 731일, save는 whole을 빈틈·겹침 없이 잇는다', () => {
    // expect를 수만 번 부르면 느려서, 어긋난 것을 모아 마지막에 한 번 본다
    const wrong: string[] = []
    let checked = 0
    for (let today = '2026-01-01'; today <= '2032-12-31'; today = addDays(today, 1)) {
      const base = statsRange(today, '30d')
      for (const loadFrom of [monthRange(monthOf(today)).from, '2020-01-01', '2015-01-01']) {
        const range: StatsRange = { ...base, load: { from: loadFrom, to: today } }
        for (const span of SPANS) {
          const { whole, parts } = planLoad(today, range, span)
          const check = (ok: boolean, what: string) => ok || wrong.push(`${today} ${loadFrom} ${span}: ${what}`)
          const oldest = parts.length - 1
          check(whole.to === today, 'whole 끝')
          check(parts[0].save.to === today && parts[0].read.to === today, '가장 새 조각 끝 = 오늘')
          check(parts[oldest].save.from === whole.from && parts[oldest].read.from === whole.from, '가장 옛 조각 첫날 = whole 첫날')
          parts.forEach(({ save, read }, i) => {
            check(days(read) <= MAX_READ_DAYS, `read ${i} ${read.from}~${read.to} ${days(read)}일`)
            check(days(save) <= 731, `save ${i} ${save.from}~${save.to} ${days(save)}일`)
            if (i > 0) check(addDays(save.to, 1) === parts[i - 1].save.from, `save ${i}와 ${i - 1} 사이 빈틈·겹침`)
            if (parts.length === 1) return
            // 달 경계: 가장 새 조각만 오늘에 끝나고 가장 옛 조각만 whole 첫날에 시작한다
            if (i > 0) check(save.to === monthRange(monthOf(save.to)).to, `save ${i} 끝이 말일이 아님`)
            if (i < oldest) check(save.from === monthRange(monthOf(save.from)).from, `save ${i} 첫날이 1일이 아님`)
            // 이웃 쪽으로 31일씩: 30일 창을 늘 다 담고, 이웃 달도 늘 통째로 담는다
            if (i > 0) {
              check(read.to === addDays(save.to, 31), `read ${i} 끝 ${read.to} ≠ save 끝 + 31일`)
              check(diffDays(save.to, read.to) >= 30, `read ${i} 끝이 save 끝 + 30일보다 앞`)
              check(compareYmd(read.to, monthRange(addMonths(monthOf(save.to), 1)).to) >= 0, `read ${i} 끝이 다음 달 말일보다 앞`)
            }
            if (i < oldest) {
              check(read.from === addDays(save.from, -31), `read ${i} 첫날 ${read.from} ≠ save 첫날 − 31일`)
              check(diffDays(read.from, save.from) >= 30, `read ${i} 첫날이 save 첫날 − 30일보다 뒤`)
              check(compareYmd(read.from, monthRange(addMonths(monthOf(save.from), -1)).from) <= 0, `read ${i} 첫날이 앞 달 1일보다 뒤`)
            }
          })
          checked++
        }
      }
    }
    expect(wrong.slice(0, 10)).toEqual([])
    expect(checked).toBe(2557 * 3 * 4)
  }, 30_000)
})

describe('AC-3302.5 keepAt = 비교 범위를 다 담는 가장 새 조각, 없으면 지금 범위, 그것도 없으면 0', () => {
  it('AC-3302.5 최근 30일 + 전체 기간 → 0 (첫 read가 비교할 지난 30일까지 담음)', () => {
    expect(planLoad(TODAY, recent30, 'all').keepAt).toBe(0)
  })

  it('AC-3302.5 2025년(월별) + 지금 보는 기간 → 0 (비교할 2024년을 다 담는 read가 없어, 2025년을 다 담는 첫 조각 · 첫 read 2024-10-31 ~)', () => {
    const plan = planLoad(TODAY, yearPick('2025'), 'view')
    expect(plan.parts[0].read).toEqual({ from: '2024-10-31', to: TODAY })
    expect(plan.parts.some(({ read }) => read.from <= '2024-01-01' && read.to >= '2025-12-31')).toBe(false)
    expect(plan.keepAt).toBe(0)
  })

  // 지금 보는 기간이면 이제 지난 기간 계획이다(stats-view-load AC-8901.2). 최근 2년은 whole이 같아(2023-11-01 ~ 오늘) 이 예의 뜻을 지킨다
  it('AC-3302.5 2024년 11월(일별) + 최근 2년 → 1 (첫 read 2024-10-31 ~ 은 11월만 담고, 둘째 read 2023-11-01 ~ 2024-12-31이 비교할 10월·작년 11월까지 담음)', () => {
    const plan = planLoad(TODAY, monthPick('2024-11'), '2y')
    expect(plan.whole).toEqual({ from: '2023-11-01', to: TODAY })
    expect(plan.parts.map(({ read }) => read)).toEqual([
      { from: '2024-10-31', to: TODAY },
      { from: '2023-11-01', to: '2024-12-31' },
    ])
    expect(plan.keepAt).toBe(1)
  })

  it('AC-3302.5 2024년(월별) + 지금 보는 기간 → 1 (둘째 read 2023-01-01 ~ 2024-12-31)', () => {
    const plan = planLoad(TODAY, yearPick('2024'), 'view')
    expect(plan.parts[1].read).toEqual({ from: '2023-01-01', to: '2024-12-31' })
    expect(plan.keepAt).toBe(1)
  })

  // 지금 보는 기간이면 이제 걸친 기간의 지난 기간 계획이다(stats-view-load AC-8901.1 (나): 조각 하나 2023-06-01 ~ 2025-06-30이 다 담음).
  // 최근 2년은 whole이 같아(2023-06-01 ~ 오늘) 이 예의 뜻을 지킨다
  it('AC-3302.5 직접 날짜 2024-06-01 ~ 2025-03-31(주별) + 최근 2년 → 0 (어느 read도 비교 범위도 지금 범위도 다 담지 못함)', () => {
    const range = pickRange(TODAY, { kind: 'custom', unit: 'week', from: '2024-06-01', to: '2025-03-31' }, false)
    const plan = planLoad(TODAY, range, '2y')
    expect(plan.whole).toEqual({ from: '2023-06-01', to: TODAY })
    expect(plan.parts.length).toBeGreaterThan(1)
    expect(plan.parts.some(({ read }) => read.from <= '2024-06-01' && read.to >= '2025-03-31')).toBe(false)
    expect(plan.keepAt).toBe(0)
  })

  it('AC-3302.5 지금 보는 기간의 끝이 오늘보다 뒤면 오늘까지만 담으면 된다', () => {
    // 최근 12개월의 current는 이번 달 말일(2026-11-30)까지다
    expect(recent12m.current.to).toBe('2026-11-30')
    expect(planLoad(TODAY, recent12m, 'all').keepAt).toBe(0)
  })
})

// ── 첫 30일의 '시작한 분' 바로잡기(stats-deep-again REQ-21510) ────

describe('AC-21510.1 · AC-21510.3 첫 30일만 한 번 더 읽어 같은 처방 재방문을 바꾼다', () => {
  const FROM = '2026-09-01'
  const line = (starts: number) => ({ code: 'MT030', starts, back: [1, 1, 1], more: [1, 1, 1] })
  /** patients = 그 처방을 받은 분, starts = 시작한 분(null이면 재방문 칸이 없는 옛 줄) */
  const row = (day: string, patients: number, starts: number | null) =>
    ({
      day,
      totals: { patients: 20 },
      rx: patients === 0 ? [] : [{ code: 'MT030', patients }],
      ...(starts === null ? {} : { again: { ready: [true, true, true], rx: starts === 0 ? [] : [line(starts)] } }),
    }) as unknown as DayPayload
  const saveOf = (days: DayPayload[]) => ({ months: [], days, covered: null, source: 'bit' as const })
  const startsOf = ({ days }: { days: readonly DayPayload[] }) => days.map(({ again }) => (again === undefined ? null : again.rx.reduce((sum, { starts }) => sum + starts, 0)))

  it('AC-21510.1 저장할 첫날 30일 앞부터 60일째까지, 오늘보다 뒤면 오늘까지다', () => {
    const save = saveOf([row('2026-09-01', 12, 12)])
    expect(leadRange(save, FROM, TODAY)).toEqual({ from: '2026-08-02', to: '2026-10-30' })
    expect(leadRange(save, FROM, '2026-10-12')).toEqual({ from: '2026-08-02', to: '2026-10-12' })
  })

  it('AC-21510.1 첫 30일에 시작한 분이 없으면 더 읽지 않는다', () => {
    expect(leadRange(saveOf([]), FROM, TODAY)).toBeNull()
    expect(leadRange(saveOf([row('2026-09-01', 0, 0), row('2026-09-02', 5, null), row('2026-10-01', 12, 12)]), FROM, TODAY)).toBeNull()
    expect(leadRange(saveOf([row('2026-09-30', 12, 1)]), FROM, TODAY)).not.toBeNull()
  })

  it('AC-21510.1 첫 30일의 재방문만 바꾸고 다른 칸과 31일째부터는 그대로다', () => {
    const save = saveOf([row('2026-09-01', 12, 12), row('2026-09-30', 12, 8), row('2026-10-01', 12, 6)])
    const mended = mendLead(save, FROM, [row('2026-08-31', 12, 12), row('2026-09-01', 12, 3), row('2026-09-30', 12, 2), row('2026-10-01', 12, 1)])
    expect(startsOf(mended)).toEqual([3, 2, 6])
    expect({ ...mended, days: mended.days.map((day) => ({ ...day, again: null })) }).toEqual({ ...save, days: save.days.map((day) => ({ ...day, again: null })) })
    expect(startsOf(save)).toEqual([12, 8, 6])
  })

  it('AC-21510.3 못 읽었거나 그새 비트가 바뀌었으면 틀린 숫자 대신 첫 30일의 재방문 칸을 뺀다', () => {
    const save = saveOf([row('2026-09-01', 12, 12), row('2026-09-02', 12, 9), row('2026-09-03', 12, null), row('2026-10-01', 12, 6)])
    expect(startsOf(mendLead(save, FROM, null))).toEqual([null, null, null, 6])
    const again = (over: Record<string, DayPayload> = {}) => ['2026-09-01', '2026-09-02', '2026-09-03', '2026-10-01'].map((day) => over[day] ?? row(day, 12, 2))
    expect(startsOf(mendLead(save, FROM, again()))).toEqual([2, 2, null, 6])
    // 31일째 뒤의 날이 바뀌어도 '또 받은 분'이 어긋난다
    for (const day of ['2026-09-01', '2026-10-01']) expect(startsOf(mendLead(save, FROM, again({ [day]: row(day, 13, 3) }))), day).toEqual([null, null, null, 6])
    expect(startsOf(mendLead(save, FROM, again().slice(1)))).toEqual([null, null, null, 6])
    expect(startsOf(mendLead(save, FROM, [...again(), row('2026-09-10', 1, 1)]))).toEqual([null, null, null, 6])
    // 저장하지 않는 앞뒤 날과 덜 끝난 오늘은 견주지 않는다
    expect(startsOf(mendLead(save, FROM, [row('2026-08-31', 5, 5), ...again(), row('2026-10-02', 5, 5)]))).toEqual([2, 2, null, 6])
    const today = { ...row('2026-10-02', 3, 0), partial: true }
    expect(startsOf(mendLead(saveOf([...save.days, today]), FROM, [...again(), { ...row('2026-10-02', 4, 0), partial: true }]))).toEqual([2, 2, null, 6, 0])
    expect(mendLead(save, FROM, null).days.map((day) => 'again' in day)).toEqual([false, false, false, true])
  })
})

// ── partSave ────────────────────────────────────────────

// 재방문 칸은 Worker 값(after30 숫자). 가장 새 조각이 아닌 조각은 after30만 null로 보낸다(AC-3302.7)
const REVISIT = { cohort: 5, within7: 1, within14: 2, within30: 3, after30: 1 }
const UNSURE = { ...REVISIT, after30: null }
const monthRow = (month: string, revisit: object = REVISIT) => ({ month, partial: false, revisit }) as unknown as MonthPayload
const dayRow = (day: string, revisit: object = REVISIT, rx: readonly object[] = []) => ({ day, partial: false, revisit, rx }) as unknown as DayPayload
const sectionRow = (month: string) => ({ v: 1, month, partial: false }) as unknown as MonthSections

function loaded(read: DateRange, extra: Partial<StatsLoaded> = {}): StatsLoaded {
  return {
    range: read,
    covered: read,
    quality: 'valid',
    checks: { noChart: 0, duplicate: 0, noFirst: 0 },
    months: [],
    days: [],
    report: { daily: [], monthly: [] },
    ...extra,
  }
}

describe('AC-3302.6 partSave는 save 안의 줄만 저장한다', () => {
  const part = planLoad(TODAY, recent30, 'all').parts[1] // save 2022-12-01 ~ 2024-11-30, read 2022-10-31 ~ 2024-12-31
  const months = ['2022-11', '2022-12', '2023-06', '2024-11', '2024-12']
  const dayList = ['2022-11-30', '2022-12-01', '2023-06-15', '2024-11-30', '2024-12-01']

  it('AC-3302.6 달·날·세 칸은 save 안의 것만, covered는 save와 겹친 구간, source bit (둘째 조각이라 달·날 줄의 after30은 null, AC-3302.7)', () => {
    const view = loaded(part.read, { months: months.map((month) => monthRow(month)), days: dayList.map((ymd) => dayRow(ymd)), sections: months.map(sectionRow) })
    expect(partSave(view, part)).toEqual({
      months: ['2022-12', '2023-06', '2024-11'].map((month) => monthRow(month, UNSURE)),
      days: ['2022-12-01', '2023-06-15', '2024-11-30'].map((ymd) => dayRow(ymd, UNSURE)),
      sections: ['2022-12', '2023-06', '2024-11'].map(sectionRow),
      covered: { from: '2022-12-01', to: '2024-11-30' },
      source: 'bit',
    })
  })

  it('AC-3302.6 covered가 save 일부와 겹치면 겹친 구간이다(가장 새 조각, 어제까지 덮음)', () => {
    const newest = planLoad(TODAY, recent30, 'all').parts[0]
    const view = loaded(newest.read, { covered: { from: '2024-11-01', to: '2026-11-08' } })
    expect(partSave(view, newest).covered).toEqual({ from: '2024-12-01', to: '2026-11-08' })
  })

  it('AC-3302.6 covered가 save와 겹치지 않거나 null이면 null', () => {
    expect(partSave(loaded(part.read, { covered: { from: '2024-12-01', to: '2024-12-31' } }), part).covered).toBeNull()
    expect(partSave(loaded(part.read, { covered: null }), part).covered).toBeNull()
  })

  it('AC-3302.6 sections가 null이면 null, 열쇠가 없으면 열쇠 없음', () => {
    expect(partSave(loaded(part.read, { sections: null }), part)).toHaveProperty('sections', null)
    expect('sections' in partSave(loaded(part.read), part)).toBe(false)
  })

  it('AC-3302.6 조각이 하나(save = read)면 Worker 답 그대로다', () => {
    const [only] = planLoad(TODAY, recent30, 'view').parts
    const view = loaded(only.read, {
      covered: { from: '2026-09-01', to: '2026-11-08' },
      months: ['2026-09', '2026-10', '2026-11'].map((month) => monthRow(month)),
      days: ['2026-09-01', '2026-10-15', '2026-11-09'].map((ymd) => dayRow(ymd)),
      sections: ['2026-09', '2026-10', '2026-11'].map(sectionRow),
    })
    expect(partSave(view, only)).toEqual({ months: view.months, days: view.days, covered: view.covered, sections: view.sections, source: 'bit' })
  })
})

describe("AC-3302.7 가장 새 조각이 아닌 조각은 '30일 넘어 다시 옴'(after30)을 null로 보낸다", () => {
  // 조각의 save 첫 달·끝 달 줄과 첫날·끝날 줄(모두 save 안이라 걸러지지 않는다)
  const monthsOf = ({ save }: LoadPart) => [monthOf(save.from), monthOf(save.to)]
  const daysOf = ({ save }: LoadPart) => [save.from, save.to]
  const viewFor = (part: LoadPart) =>
    loaded(part.read, {
      months: monthsOf(part).map((month) => monthRow(month)),
      days: daysOf(part).map((ymd) => dayRow(ymd)),
      sections: monthsOf(part).map(sectionRow),
    })
  const revisits = (input: ReturnType<typeof partSave>) => [...input.months, ...input.days].map((row) => row.revisit)

  it('AC-3302.7 최근 30일 + 전체 기간: 첫 조각 줄은 after30이 Worker 값, 둘째 ~ 넷째 조각 줄은 null이고 cohort·within7·14·30·다른 칸·세 칸·covered는 그대로', () => {
    const { parts } = planLoad(TODAY, recent30, 'all')
    expect(parts).toHaveLength(4)
    parts.forEach((part, i) => {
      const view = viewFor(part)
      const revisit = i === 0 ? REVISIT : UNSURE
      expect(partSave(view, part)).toEqual({
        months: monthsOf(part).map((month) => monthRow(month, revisit)),
        days: daysOf(part).map((ymd) => dayRow(ymd, revisit)),
        sections: monthsOf(part).map(sectionRow),
        covered: part.save,
        source: 'bit',
      })
      // Worker 답은 바꾸지 않는다
      expect([...view.months!, ...view.days!].map((row) => row.revisit)).toEqual([REVISIT, REVISIT, REVISIT, REVISIT])
    })
  })

  it('AC-3302.7 2025년 8월 일별 + 지금 보는 기간(조각 둘): 둘째(2024-08-01 ~ 11-30)의 줄은 null, 첫 조각은 Worker 값', () => {
    const { parts } = planLoad(TODAY, monthPick('2025-08'), 'view')
    expect(saves(parts)).toEqual([
      { from: '2024-12-01', to: TODAY },
      { from: '2024-08-01', to: '2024-11-30' },
    ])
    expect(revisits(partSave(viewFor(parts[0]), parts[0]))).toEqual([REVISIT, REVISIT, REVISIT, REVISIT])
    expect(revisits(partSave(viewFor(parts[1]), parts[1]))).toEqual([UNSURE, UNSURE, UNSURE, UNSURE])
  })

  it('AC-3302.7 조각 하나인 계획(지금 보는 기간 · 최근 2년)은 after30도 Worker 값 그대로다', () => {
    for (const span of ['view', '2y'] as const) {
      const [only] = planLoad(TODAY, recent30, span).parts
      expect(revisits(partSave(viewFor(only), only))).toEqual([REVISIT, REVISIT, REVISIT, REVISIT])
    }
  })
})

describe('AC-4409.3 가장 새 조각이 아닌 조각은 날 줄 처방 줄의 once(1회 신환)를 뺀다', () => {
  // 날 줄 처방 줄: once 1 · once 0 · once 없음(이 기능 전 Worker 값과 같은 모양). 달 줄 처방 줄에는 once가 없다
  const RX = [
    { code: 'A1', name: '물리치료', type: '급여', patients: 4, newPatients: 2, returning: 2, once: 1 },
    { code: 'B2', name: '도수치료', type: '비급여', patients: 2, newPatients: 1, returning: 1, once: 0 },
    { code: 'C3', name: '주사', type: '급여', patients: 1, newPatients: 0, returning: 1 },
  ]
  const NO_ONCE = RX.map(({ code, name, type, patients, newPatients, returning }) => ({ code, name, type, patients, newPatients, returning }))
  const MONTH_RX = [{ code: 'A1', name: '물리치료', type: '급여', patients: 40, newPatients: 20, returning: 20, followup: [10, 5, 3, 2] }]
  const monthsOf = ({ save }: LoadPart) => [monthOf(save.from), monthOf(save.to)]
  const daysOf = ({ save }: LoadPart) => [save.from, save.to]
  const viewFor = (part: LoadPart) =>
    loaded(part.read, {
      months: monthsOf(part).map((month) => ({ ...monthRow(month), rx: MONTH_RX }) as unknown as MonthPayload),
      days: daysOf(part).map((ymd) => dayRow(ymd, REVISIT, RX)),
    })
  // 날 줄마다 처방 줄의 once 열쇠가 있는지(toEqual은 undefined 열쇠를 없는 것과 같게 보므로 열쇠를 따로 본다)
  const onceKeys = (input: ReturnType<typeof partSave>) => input.days.map((row) => row.rx.map((line) => 'once' in line))
  const WITH_KEYS = [true, true, false]
  const WITHOUT_KEYS = [false, false, false]

  it('AC-4409.3 최근 30일 + 전체 기간(조각 넷): 첫 조각 날 줄은 once 그대로, 둘째 ~ 넷째 조각 날 줄의 처방 줄에는 once 열쇠가 없고 다른 칸·달 줄 처방 줄은 그대로', () => {
    const { parts } = planLoad(TODAY, recent30, 'all')
    expect(parts).toHaveLength(4)
    parts.forEach((part, i) => {
      const view = viewFor(part)
      const saved = partSave(view, part)
      const revisit = i === 0 ? REVISIT : UNSURE
      expect(saved.days).toEqual(daysOf(part).map((ymd) => dayRow(ymd, revisit, i === 0 ? RX : NO_ONCE)))
      expect(onceKeys(saved)).toEqual(i === 0 ? [WITH_KEYS, WITH_KEYS] : [WITHOUT_KEYS, WITHOUT_KEYS])
      expect(saved.months).toEqual(monthsOf(part).map((month) => ({ ...monthRow(month, revisit), rx: MONTH_RX })))
      // Worker 답은 바꾸지 않는다
      expect(view.days!.map((row) => row.rx)).toEqual([RX, RX])
      expect(view.days!.map((row) => row.rx.map((line) => 'once' in line))).toEqual([WITH_KEYS, WITH_KEYS])
    })
  })

  it('AC-4409.3 2025년 8월 일별 + 지금 보는 기간(조각 둘): 둘째(2024-08-01 ~ 11-30) 날 줄은 once 없음, 첫 조각은 그대로', () => {
    const { parts } = planLoad(TODAY, monthPick('2025-08'), 'view')
    expect(parts).toHaveLength(2)
    expect(onceKeys(partSave(viewFor(parts[0]), parts[0]))).toEqual([WITH_KEYS, WITH_KEYS])
    expect(onceKeys(partSave(viewFor(parts[1]), parts[1]))).toEqual([WITHOUT_KEYS, WITHOUT_KEYS])
  })

  it('AC-4409.3 조각 하나인 계획(지금 보는 기간 · 최근 2년)은 날 줄 once가 Worker 값 그대로다', () => {
    for (const span of ['view', '2y'] as const) {
      const { parts } = planLoad(TODAY, recent30, span)
      expect(parts).toHaveLength(1)
      const saved = partSave(viewFor(parts[0]), parts[0])
      expect(saved.days.map((row) => row.rx)).toEqual([RX, RX])
      expect(onceKeys(saved)).toEqual([WITH_KEYS, WITH_KEYS])
    }
  })
})

// 통계 합계 저장(admin-view AC-8018.4를 AC-8021.10이 두 열쇠에 한해 바꿈): 가장 새 조각이 아닌 조각(read 끝 > save 끝)에서도
// 날 줄 sunap은 남기고(그날 접수만으로 세는 수라 read 끝과 상관없다), 달 줄 dropoff는 그 달 + 석 달의 끝 ≤ read 끝인 달만 남긴다(석 달 넘게 지켜본 값).
// after30·once를 빼는 규칙과 가장 새 조각은 그대로다
describe('AC-8021.10 가장 새 조각이 아닌 조각: 날 줄 sunap은 남기고 달 줄 dropoff는 석 달 넘게 지켜본 달만 남긴다', () => {
  const SUNAP = { visits: 3, first_n: 1, d90_n: 1, ret_n: 1, block_n: 2, pt_n: 1, first_block: 1, d90_block: 0, ret_block: 1 }
  const DROPOFF = { asOf: '2026-11-09', lines: [{ group: 'g1', n: 2, atLeast: [2, 1, 0, 0, 0, 0], ten: 0, once: 1, average: 1.5, drop: 1 }] }
  const monthsOf = ({ save }: LoadPart) => [monthOf(save.from), monthOf(save.to)]
  const daysOf = ({ save }: LoadPart) => [save.from, save.to]
  const viewFor = (part: LoadPart) =>
    loaded(part.read, {
      months: monthsOf(part).map((month) => ({ ...monthRow(month), dropoff: DROPOFF }) as unknown as MonthPayload),
      days: daysOf(part).map((ymd) => ({ ...dayRow(ymd), sunap: SUNAP }) as unknown as DayPayload),
    })
  const monthKeys = (input: ReturnType<typeof partSave>) => input.months.map((row) => [row.month, 'dropoff' in row])
  const watched = (month: string, read: DateRange) => compareYmd(monthRange(addMonths(month, 3)).to, read.to) <= 0

  it('AC-8021.10 최근 30일 + 전체 기간(조각 넷): 첫 조각은 그대로, 둘째 ~ 넷째 조각은 sunap을 남기고 dropoff는 첫 달(석 달 넘게 지켜봄)만 남긴다. after30·once 규칙은 그대로', () => {
    const { parts } = planLoad(TODAY, recent30, 'all')
    expect(parts).toHaveLength(4)
    parts.forEach((part, i) => {
      const view = viewFor(part)
      const saved = partSave(view, part)
      const [first, last] = monthsOf(part)
      if (i === 0) {
        expect(saved.months).toEqual(monthsOf(part).map((month) => ({ ...monthRow(month), dropoff: DROPOFF })))
        expect(saved.days).toEqual(daysOf(part).map((ymd) => ({ ...dayRow(ymd), sunap: SUNAP })))
      } else {
        expect(watched(first, part.read)).toBe(true)
        expect(watched(last, part.read)).toBe(false)
        expect(saved.months).toEqual([{ ...monthRow(first, UNSURE), dropoff: DROPOFF }, monthRow(last, UNSURE)])
        expect(saved.days).toEqual(daysOf(part).map((ymd) => ({ ...dayRow(ymd, UNSURE), sunap: SUNAP })))
      }
      // Worker 답은 바꾸지 않는다
      expect(view.months!.every((row) => row.dropoff === DROPOFF)).toBe(true)
      expect(view.days!.every((row) => row.sunap === SUNAP)).toBe(true)
    })
    // 둘째 조각(save 2022-12-01 ~ 2024-11-30, read ~ 2024-12-31): 2022-12 + 석 달 = 2023-03-31 ≤ read 끝, 2024-11 + 석 달 = 2025-02-28 > read 끝
    expect(monthKeys(partSave(viewFor(parts[1]), parts[1]))).toEqual([
      ['2022-12', true],
      ['2024-11', false],
    ])
  })

  it('AC-8021.10 그 달 + 석 달의 끝이 read 끝과 같은 날이면 남기고, 하루라도 모자라면 뺀다', () => {
    const save = { from: '2024-01-01', to: '2024-03-31' }
    const months = ['2024-01', '2024-03'].map((month) => ({ ...monthRow(month), dropoff: DROPOFF }) as unknown as MonthPayload)
    const at = (to: string) => {
      const part = { save, read: { from: '2023-12-01', to } }
      return monthKeys(partSave(loaded(part.read, { months }), part))
    }
    expect(at('2024-06-30')).toEqual([
      ['2024-01', true],
      ['2024-03', true],
    ])
    expect(at('2024-06-29')).toEqual([
      ['2024-01', true],
      ['2024-03', false],
    ])
  })

  it('AC-8021.10 2025년 8월 일별 + 지금 보는 기간(조각 둘): 둘째 조각(2024-08 ~ 11)은 sunap을 남기고 dropoff는 8월만, 조각 하나인 계획은 그대로다', () => {
    const { parts } = planLoad(TODAY, monthPick('2025-08'), 'view')
    expect(parts).toHaveLength(2)
    const second = partSave(viewFor(parts[1]), parts[1])
    expect(monthKeys(second)).toEqual([
      ['2024-08', true],
      ['2024-11', false],
    ])
    expect(second.days.map((row) => row.sunap)).toEqual([SUNAP, SUNAP])
    for (const span of ['view', '2y'] as const) {
      const [only] = planLoad(TODAY, recent30, span).parts
      const saved = partSave(viewFor(only), only)
      expect(saved.days.map((row) => row.sunap)).toEqual([SUNAP, SUNAP])
      expect(saved.months.map((row) => row.dropoff)).toEqual([DROPOFF, DROPOFF])
    }
  })

  it('AC-8021.10 새 열쇠가 없는 옛 줄은 지금처럼 그대로 간다(열쇠를 새로 만들지 않는다)', () => {
    const { parts } = planLoad(TODAY, recent30, 'all')
    for (const part of parts) {
      const view = loaded(part.read, { months: monthsOf(part).map((month) => monthRow(month)), days: daysOf(part).map((ymd) => dayRow(ymd)) })
      const saved = partSave(view, part)
      expect([...saved.months.map((row) => 'dropoff' in row), ...saved.days.map((row) => 'sunap' in row)]).toEqual([false, false, false, false])
    }
  })
})

// 그 달 1회 신환(rx-month-once AC-4302.4): monthOnceTo·pickOnce·처방 줄 monthOnce는 셈 끝 날을 스스로 적어
// read가 save 끝 뒤까지 읽은 조각에서도 그대로 남긴다(once 빼기·after30 null은 그대로). 숫자·열쇠는 모두 지어낸 값이다
describe('AC-4302.4 partSave는 어느 조각이든 monthOnceTo·pickOnce·처방 줄 monthOnce를 그대로 둔다', () => {
  const RX = [
    { code: 'A1', name: '물리치료', type: '급여', patients: 4, newPatients: 2, returning: 2, once: 1, monthOnce: 1 },
    { code: 'B2', name: '도수치료', type: '비급여', patients: 2, newPatients: 1, returning: 1, once: 0, monthOnce: 1 },
    { code: 'C3', name: '주사', type: '급여', patients: 1, newPatients: 0, returning: 1 },
  ]
  const NO_ONCE = RX.map((line) => {
    const copy: Record<string, unknown> = { ...line }
    delete copy.once
    return copy
  })
  const PLAIN = RX.map(({ code, name, type, patients, newPatients, returning }) => ({ code, name, type, patients, newPatients, returning }))
  const PICK_ONCE = { key: 't0123456789abcdef', newPatients: 2, once: 1 }
  const daysOf = ({ save }: LoadPart) => [save.from, save.to]
  const onceDay = (ymd: string, revisit: object = REVISIT, rx: readonly object[] = RX) =>
    ({ ...dayRow(ymd, revisit, rx), monthOnceTo: monthRange(monthOf(ymd)).to, pickOnce: PICK_ONCE }) as unknown as DayPayload
  const viewFor = (part: LoadPart) => loaded(part.read, { days: daysOf(part).map((ymd) => onceDay(ymd)) })
  const monthOnceKeys = (input: ReturnType<typeof partSave>) => input.days.map((row) => row.rx.map((line) => 'monthOnce' in line))

  it('AC-4302.4 최근 30일 + 전체 기간(조각 넷): 모든 조각의 날 줄에 세 칸이 그대로 있고, 둘째 ~ 넷째 조각은 once만 빠진다', () => {
    const { parts } = planLoad(TODAY, recent30, 'all')
    expect(parts).toHaveLength(4)
    parts.forEach((part, i) => {
      const view = viewFor(part)
      const saved = partSave(view, part)
      expect(compareYmd(part.read.to, part.save.to) > 0).toBe(i > 0)
      expect(saved.days).toEqual(daysOf(part).map((ymd) => (i === 0 ? onceDay(ymd) : onceDay(ymd, UNSURE, NO_ONCE))))
      expect(saved.days.map((row) => [row.monthOnceTo, row.pickOnce])).toEqual(daysOf(part).map((ymd) => [monthRange(monthOf(ymd)).to, PICK_ONCE]))
      expect(monthOnceKeys(saved)).toEqual([
        [true, true, false],
        [true, true, false],
      ])
      expect(saved.days.every((row) => row.rx.every((line) => !('once' in line)))).toBe(i > 0)
      // Worker 답은 바꾸지 않는다
      expect(view.days).toEqual(daysOf(part).map((ymd) => onceDay(ymd)))
    })
  })

  it('AC-4302.4 2025년 8월 일별 + 지금 보는 기간(조각 둘)·조각 하나인 계획도 세 칸이 그대로다', () => {
    const { parts } = planLoad(TODAY, monthPick('2025-08'), 'view')
    expect(parts).toHaveLength(2)
    for (const part of [...parts, ...(['view', '2y'] as const).map((span) => planLoad(TODAY, recent30, span).parts[0]!)]) {
      const saved = partSave(viewFor(part), part)
      expect(saved.days.map((row) => row.pickOnce)).toEqual([PICK_ONCE, PICK_ONCE])
      expect(saved.days.every((row) => row.monthOnceTo !== undefined)).toBe(true)
      expect(monthOnceKeys(saved)).toEqual([
        [true, true, false],
        [true, true, false],
      ])
    }
  })

  it('AC-4302.4 세 칸이 없는 옛 줄은 지금처럼 그대로 간다(열쇠를 새로 만들지 않는다)', () => {
    for (const part of planLoad(TODAY, recent30, 'all').parts) {
      const saved = partSave(loaded(part.read, { days: daysOf(part).map((ymd) => dayRow(ymd, REVISIT, PLAIN)) }), part)
      expect(saved.days.every((row) => !('monthOnceTo' in row) && !('pickOnce' in row))).toBe(true)
      expect(saved.days.every((row) => row.rx.every((line) => !('monthOnce' in line)))).toBe(true)
    }
  })
})

// ── 글 ──────────────────────────────────────────────────

describe('AC-3301.3 최근 30일의 안내 줄 (시안 네 글)', () => {
  it('AC-3301.3·AC-4108.1 고른 것마다 시안 글 그대로다(첫 줄 끝은 환자·처방·매출을 함께 · 나눠 읽어요)', () => {
    expect(SPANS.map((span) => loadHint(TODAY, recent30, planLoad(TODAY, recent30, span)))).toEqual([
      '지금 보는 기간(최근 30일)과 비교할 지난 30일이 든 9월 1일 – 11월 9일의 환자·처방·매출을 함께 읽어요. 빨리 끝나요.',
      '2025년 12월 1일 – 2026년 11월 9일(1년)의 환자·처방·매출을 함께 읽어요. 30초쯤 걸려요.',
      '2024년 12월 1일 – 2026년 11월 9일(2년)의 환자·처방·매출을 함께 읽어요. 1분쯤 걸려요.',
      '2020년 1월 1일 – 2026년 11월 9일의 환자·처방·매출을 2년씩 4번에 나눠 읽어요. 4분쯤 걸려요. 한 번 저장한 달은 남으니 처음 한 번만 하면 돼요.',
    ])
  })
})

describe('AC-3301.4 다른 기간의 안내 줄 규칙', () => {
  const hint = (range: StatsRange, span: LoadSpan) => loadHint(TODAY, range, planLoad(TODAY, range, span))

  it('AC-3301.4·AC-4108.1 2026년 10월 일별 + 지금 보는 기간: 비교 이름 둘을 ·로 잇고 받침이면 이', () => {
    expect(hint(monthPick('2026-10'), 'view')).toBe(
      '지금 보는 기간(2026년 10월)과 비교할 9월·작년 10월이 든 2025년 10월 1일 – 2026년 11월 9일의 환자·처방·매출을 함께 읽어요. 1분쯤 걸려요.',
    )
  })

  it('AC-3301.4·AC-4108.1 직접 날짜 2026-10-03 ~ 11-01: 받침이 없으면 가', () => {
    const range = pickRange(TODAY, { kind: 'custom', unit: 'day', from: '2026-10-03', to: '2026-11-01' }, false)
    expect(hint(range, 'view')).toBe(
      '지금 보는 기간(직접 고른 기간)과 비교할 바로 전 30일·작년 같은 날짜가 든 2025년 10월 1일 – 2026년 11월 9일의 환자·처방·매출을 함께 읽어요. 1분쯤 걸려요.',
    )
  })

  it("AC-3301.4·AC-4108.1 최근 12개월 + 최근 1년: whole 첫날이 단추 첫날과 다르면 '(1년)'이 없다", () => {
    expect(hint(recent12m, '1y')).toBe('2024년 12월 1일 – 2026년 11월 9일의 환자·처방·매출을 함께 읽어요. 1분쯤 걸려요.')
  })

  it('AC-3301.4·AC-4108.1 2025년(월별) + 지금 보는 기간: 조각이 둘이면 2년씩 2번에 나눠 읽고 2분쯤', () => {
    expect(hint(yearPick('2025'), 'view')).toBe(
      '지금 보는 기간(2025년)과 비교할 2024년이 든 2024년 1월 1일 – 2026년 11월 9일의 환자·처방·매출을 2년씩 2번에 나눠 읽어요. 2분쯤 걸려요.',
    )
  })

  it('AC-3301.4·AC-4108.1 걸리는 때: 조각 하나면 100일 이하 빨리 · 400일 이하 30초 · 그 위 1분', () => {
    // 최근 7일: 2026-10-01 ~ 11-09 = 40일 · 최근 90일: 2026-05-01 ~ 11-09 = 193일
    expect(hint(statsRange(TODAY, '7d'), 'view')).toBe('지금 보는 기간(최근 7일)과 비교할 지난 7일이 든 10월 1일 – 11월 9일의 환자·처방·매출을 함께 읽어요. 빨리 끝나요.')
    expect(hint(statsRange(TODAY, '90d'), 'view')).toBe('지금 보는 기간(최근 90일)과 비교할 지난 90일이 든 5월 1일 – 11월 9일의 환자·처방·매출을 함께 읽어요. 30초쯤 걸려요.')
    expect(hint(recent30, '2y')).toMatch(/1분쯤 걸려요\.$/)
  })

  it("AC-3301.4·AC-4108.1 '한 번 저장한 달은 남으니…'는 전체 기간일 때만 붙는다", () => {
    expect(hint(yearPick('2020'), 'all')).toBe(
      '2019년 1월 1일 – 2026년 11월 9일의 환자·처방·매출을 2년씩 4번에 나눠 읽어요. 4분쯤 걸려요. 한 번 저장한 달은 남으니 처음 한 번만 하면 돼요.',
    )
    expect(hint(yearPick('2020'), 'view')).not.toContain('처음 한 번만')
    expect(hint(yearPick('2020'), '2y')).not.toContain('처음 한 번만')
  })
})

describe('AC-3303.4 읽는 중 줄의 달 글', () => {
  it("AC-3303.4 monthsLabel: 양 끝 해·달, 한 달이면 '2020년 1월'", () => {
    expect(monthsLabel({ from: '2022-12-01', to: '2024-11-30' })).toBe('2022년 12월 – 2024년 11월')
    expect(monthsLabel({ from: '2020-01-01', to: '2020-11-30' })).toBe('2020년 1월 – 2020년 11월')
    expect(monthsLabel({ from: '2020-01-01', to: '2020-01-31' })).toBe('2020년 1월')
  })

  it("AC-3303.4 progressText: '(k/N · k번째 save 달 글)'", () => {
    const plan = planLoad(TODAY, recent30, 'all')
    expect(progressText(plan, 1)).toBe('비트 PC에서 읽는 중이에요 (2/4 · 2022년 12월 – 2024년 11월). 다 끝날 때까지 이 창을 닫지 마세요.')
    expect(progressText(plan, 0)).toBe('비트 PC에서 읽는 중이에요 (1/4 · 2024년 12월 – 2026년 11월). 다 끝날 때까지 이 창을 닫지 마세요.')
    expect(progressText(plan, 3)).toBe('비트 PC에서 읽는 중이에요 (4/4 · 2020년 1월 – 2020년 11월). 다 끝날 때까지 이 창을 닫지 마세요.')
  })
})

describe('AC-3303.5 다 저장한 상자 글', () => {
  it('AC-3303.5 최근 30일 + 전체 기간, 끝난 날 어제: 해를 넘으면 양 끝에 해', () => {
    expect(doneText(planLoad(TODAY, recent30, 'all'), '2026-11-08')).toEqual([
      '2020년 1월 1일 – 2026년 11월 8일을 저장했어요.',
      '이제 위쪽 기간 고르기에서 2020년부터 어느 달·해든 볼 수 있어요.',
    ])
  })

  it("AC-3303.5 오늘 진료 끝이면 끝날이 오늘이고, whole 첫날이 1월 1일이 아니면 '{Y}년 {M}월부터'", () => {
    const plan = planLoad(TODAY, monthPick('2025-03'), 'view')
    expect(plan.parts.length).toBeGreaterThan(1)
    expect(doneText(plan, TODAY)).toEqual([
      '2024년 3월 1일 – 2026년 11월 9일을 저장했어요.',
      '이제 위쪽 기간 고르기에서 2024년 3월부터 어느 달·해든 볼 수 있어요.',
    ])
  })
})

describe('AC-3303.6 멈춘 상자 글', () => {
  const plan = planLoad(TODAY, recent30, 'all')

  it('AC-3303.6 셋째에서 멈춤(2번째까지 저장): 시안 글 + 오류 번호', () => {
    expect(stoppedText(plan, 2, '(오류 번호 E-BRIDGE-DISCONNECTED)')).toEqual([
      '4번 가운데 2번째까지 저장하고 멈췄어요.',
      '2022년 12월 – 2026년 11월은 저장됐어요. 남은 2020년 1월 – 2022년 11월은 [이어서 불러오기]로 읽어요. (오류 번호 E-BRIDGE-DISCONNECTED)',
    ])
  })

  it('AC-3303.6 저장된 달 = (k−1)번째 save 첫날 ~ 첫 조각 save 끝날, 남은 달 = whole 첫날 ~ k번째 save 끝날', () => {
    expect(stoppedText(plan, 1, '(오류 번호 E-STATS-SAVE-FAILED)')).toEqual([
      '4번 가운데 1번째까지 저장하고 멈췄어요.',
      '2024년 12월 – 2026년 11월은 저장됐어요. 남은 2020년 1월 – 2024년 11월은 [이어서 불러오기]로 읽어요. (오류 번호 E-STATS-SAVE-FAILED)',
    ])
    expect(stoppedText(plan, 3, '차트번호 없는 내원 2건이 있어요. 비트에서 이 기록을 고친 뒤 다시 불러와 주세요.')).toEqual([
      '4번 가운데 3번째까지 저장하고 멈췄어요.',
      '2020년 12월 – 2026년 11월은 저장됐어요. 남은 2020년 1월 – 2020년 11월은 [이어서 불러오기]로 읽어요. 차트번호 없는 내원 2건이 있어요. 비트에서 이 기록을 고친 뒤 다시 불러와 주세요.',
    ])
  })
})

// ── 매출을 함께 읽는 글 (stats-revenue REQ-4108, 시안 docs/mockups/stats-revenue notes.md '불러오기', requirements.md 기본값 12) ──

describe('AC-4108.1 불러오기 설정 안내 두 줄', () => {
  it('AC-4108.1: 최근 30일 · 오늘 11월 14일의 첫 줄은 시안 글 그대로다(…의 환자·처방·매출을 함께 읽어요.)', () => {
    const today = '2026-11-14'
    const range = statsRange(today, '30d')
    expect(loadHint(today, range, planLoad(today, range, 'view'))).toBe(
      '지금 보는 기간(최근 30일)과 비교할 지난 30일이 든 9월 1일 – 11월 14일의 환자·처방·매출을 함께 읽어요. 빨리 끝나요.',
    )
  })

  it('AC-4108.1: 첫 줄 끝은 두 모양뿐이다 — 한 번에 읽으면 함께 읽어요, 나눠 읽으면 2년씩 n번에 나눠 읽어요(기본값 12)', () => {
    for (const span of SPANS) {
      const plan = planLoad(TODAY, recent30, span)
      const text = loadHint(TODAY, recent30, plan)
      const tail = plan.parts.length > 1 ? `의 환자·처방·매출을 2년씩 ${plan.parts.length}번에 나눠 읽어요. ` : '의 환자·처방·매출을 함께 읽어요. '
      expect(text, span).toContain(tail)
      expect(text, span).not.toContain('을 읽어요.')
    }
  })

  it('AC-4108.1: 둘째 줄 REVENUE_HINT는 시안 글 그대로이고 불러올 기간과 상관없이 같다', () => {
    expect(REVENUE_HINT).toBe('매출은 이 가운데 아직 가져오지 않은 날만 읽어요. 처음 한 번은 한 달에 10초쯤 더 걸려요.')
  })
})

describe('AC-4108.3 매출 읽는 중 줄', () => {
  it('AC-4108.3: 덩어리가 하나면 시안 글 그대로다', () => {
    expect(revenueProgressText(1, 1)).toBe('비트 PC에서 읽는 중이에요 (환자·처방 저장 끝 · 매출 읽는 중). 다 끝날 때까지 이 창을 닫지 마세요.')
  })

  it('AC-4108.3: 덩어리가 둘 이상이면 차례를 붙인다(기본값 12: 매출 읽는 중 3/13)', () => {
    expect(revenueProgressText(3, 13)).toBe('비트 PC에서 읽는 중이에요 (환자·처방 저장 끝 · 매출 읽는 중 3/13). 다 끝날 때까지 이 창을 닫지 마세요.')
    expect(revenueProgressText(1, 2)).toBe('비트 PC에서 읽는 중이에요 (환자·처방 저장 끝 · 매출 읽는 중 1/2). 다 끝날 때까지 이 창을 닫지 마세요.')
  })

  it('AC-4108.3: 읽을 덩어리를 세는 동안(0/0)은 차례 없이 시안 글이다', () => {
    expect(revenueProgressText(0, 0)).toBe(revenueProgressText(1, 1))
  })
})

describe('AC-3305.1 한 번 읽기 한도는 명령 표와 같다', () => {
  it('AC-3305.1 commands.json stats.rows maxDays는 800이고 MAX_READ_DAYS와 같다', () => {
    expect(commands.commands['stats.rows'].maxDays).toBe(800)
    expect(MAX_READ_DAYS).toBe(commands.commands['stats.rows'].maxDays)
  })
})

// ── 지난 기간 계획 (stats-view-load REQ-8901, design.md §1) ──
// '지금 보는 기간'이 오래된 기간(가)이거나 가장 새 조각 첫날을 걸치는 기간(나)이면 그 기간 앞뒤만 읽는다. 예의 오늘은 requirements.md 예마다 다르다.
// 최근 2년은 range.load 첫날이 그 단추 첫날보다 앞이면 whole이 지금 보는 기간의 지금 계획과 같아 '지금 계획' 대신 본다(지금 계획은 내보내지 않는다)

const NOV13 = '2026-11-13'
const DEC02 = '2026-12-02'
const monthPickOn = (today: string, month: string) => pickRange(today, { kind: 'month', unit: 'day', month }, false)
const yearPickOn = (today: string, year: string) => pickRange(today, { kind: 'year', year }, false)
const customPick = (today: string, from: string, to: string, unit: 'day' | 'week' | 'month' = 'month') => pickRange(today, { kind: 'custom', unit, from, to }, false)
// read가 지금 보는 범위(range.current, 끝은 오늘까지)를 다 담는지
const holdsCurrent = (read: DateRange, range: StatsRange, today: string) =>
  compareYmd(read.from, range.current.from) <= 0 && compareYmd(read.to, compareYmd(range.current.to, today) < 0 ? range.current.to : today) >= 0
const lastDayOfMonth = (ymd: string) => monthRange(monthOf(ymd)).to
// 담는 정도(AC-8901.1 용어): keepAt read가 바로 전 기간 첫날 ~ 지금 보는 기간 끝을 담으면 2, 지금 보는 범위만 담으면 1, 아니면 0(끝은 오늘까지)
function levelOf(plan: { parts: readonly LoadPart[]; keepAt: number }, range: StatsRange, today: string): 0 | 1 | 2 {
  const read = plan.parts[plan.keepAt]!.read
  const end = compareYmd(range.current.to, today) < 0 ? range.current.to : today
  const covers = (from: string) => compareYmd(read.from, from) <= 0 && compareYmd(read.to, end) >= 0
  if (covers(range.previous.from)) return 2
  return covers(range.current.from) ? 1 : 0
}

describe('AC-8901.1 지난 기간 계획으로 바꾸는 때', () => {
  it('AC-8901.1 (가) 지금 보는 기간 끝이 가장 새 조각 첫날보다 앞이면 지난 기간 계획: 직접 날짜 2023년 7월 · 2024년 11월(일별) · 2023년(월별)', () => {
    const cases: [string, StatsRange, string][] = [
      [DEC02, customPick(DEC02, '2023-07-01', '2023-07-31', 'day'), '2025-01-01'],
      [TODAY, monthPick('2024-11'), '2024-12-01'],
      [NOV13, yearPickOn(NOV13, '2023'), '2024-12-01'],
    ]
    for (const [today, range, newestFirst] of cases) {
      const normal = planLoad(today, range, '2y')
      expect(normal.whole).toEqual({ from: range.load.from, to: today })
      expect(normal.parts.length).toBeGreaterThan(1)
      expect(normal.parts[0]!.save.from).toBe(newestFirst)
      expect(compareYmd(range.current.to, newestFirst)).toBeLessThan(0)
      expect(compareYmd(lastDayOfMonth(range.current.to), today)).toBeLessThan(0)
      expect(normal.past).toBe(false)
      expect(planLoad(today, range, 'view').past).toBe(true)
    }
  })

  it('AC-8901.1 (나) 걸친 기간: 오늘 2026-12-02 · 직접 날짜 2024-03-25 ~ 2025-03-24(월별)은 지금 계획의 keepAt read가 그 기간을 못 담고 지난 기간 계획의 keepAt read는 담아 지난 기간 계획', () => {
    const range = customPick(DEC02, '2024-03-25', '2025-03-24')
    const normal = planLoad(DEC02, range, '2y')
    expect(normal.whole).toEqual({ from: '2023-03-01', to: DEC02 })
    expect(normal.parts[0]!.save.from).toBe('2025-01-01')
    expect(compareYmd(range.current.to, normal.parts[0]!.save.from)).toBeGreaterThan(0) // (가)가 아니다
    expect(normal.parts.some(({ read }) => holdsCurrent(read, range, DEC02))).toBe(false)
    const plan = planLoad(DEC02, range, 'view')
    expect(plan.past).toBe(true)
    expect(holdsCurrent(plan.parts[plan.keepAt]!.read, range, DEC02)).toBe(true)
  })

  it('AC-8901.1 (나)인데 지난 기간 계획으로도 다 담지 못하면 지금 계획: 오늘 2026-12-02 · 직접 날짜 2023-01-01 ~ 2025-10-31(월별)', () => {
    const range = customPick(DEC02, '2023-01-01', '2025-10-31')
    const plan = planLoad(DEC02, range, 'view')
    expect(plan.past).toBe(false)
    expect(plan.whole).toEqual({ from: range.load.from, to: DEC02 })
    expect(plan.parts[plan.keepAt]!.read).toEqual({ from: '2024-12-01', to: DEC02 })
    expect(holdsCurrent(plan.parts[plan.keepAt]!.read, range, DEC02)).toBe(false)
  })

  it('AC-8901.1 지금 보는 기간이 아니면(최근 1년·최근 2년·전체 기간) 오래된 기간이어도 지금 계획이다', () => {
    const range = yearPickOn(NOV13, '2023')
    for (const span of ['1y', '2y', 'all'] as const) {
      const plan = planLoad(NOV13, range, span)
      expect(plan.past, span).toBe(false)
      expect(plan.whole.to, span).toBe(NOV13)
    }
  })

  it('AC-8901.1 조각이 하나이거나, 지금 보는 기간 끝이 든 달의 말일이 오늘보다 앞이 아니면 지금 계획이다', () => {
    // 2025년 9월(일별): 오늘까지 800일이라 조각 하나
    const september = planLoad(TODAY, monthPick('2025-09'), 'view')
    expect(september.parts).toHaveLength(1)
    expect(september.past).toBe(false)
    // 직접 날짜 2023-01-01 ~ 어제(월별): 조각은 여럿이지만 끝 달(11월)의 말일이 오늘보다 뒤다
    const longRange = customPick(TODAY, '2023-01-01', '2026-11-08')
    const long = planLoad(TODAY, longRange, 'view')
    expect(long.parts.length).toBeGreaterThan(1)
    expect(long.past).toBe(false)
    expect(long.whole).toEqual({ from: longRange.load.from, to: TODAY })
  })
})

describe('AC-8901.2 지난 기간 계획: 한 번에 읽히면 조각 하나', () => {
  it('AC-8901.2 오늘 2026-12-02 · 직접 날짜 2023-07-01 ~ 07-31 → whole 2022-07-01 ~ 2023-07-31, read 2022-07-01 ~ 2023-10-31, keepAt 0', () => {
    const whole = { from: '2022-07-01', to: '2023-07-31' }
    expect(planLoad(DEC02, customPick(DEC02, '2023-07-01', '2023-07-31', 'day'), 'view')).toEqual({
      span: 'view',
      whole,
      parts: [{ save: whole, read: { from: '2022-07-01', to: '2023-10-31' } }],
      keepAt: 0,
      past: true,
    })
  })

  it('AC-8901.2 오늘 2026-11-09 · 2024년 11월(일별) → whole 2023-11-01 ~ 2024-11-30, read 2023-11-01 ~ 2025-02-28, keepAt 0', () => {
    const whole = { from: '2023-11-01', to: '2024-11-30' }
    expect(planLoad(TODAY, monthPick('2024-11'), 'view')).toEqual({
      span: 'view',
      whole,
      parts: [{ save: whole, read: { from: '2023-11-01', to: '2025-02-28' } }],
      keepAt: 0,
      past: true,
    })
  })
})

describe('AC-8901.3 지난 기간 계획: 800일을 넘으면 whole 끝 달부터 21달씩', () => {
  it('AC-8901.3 오늘 2026-11-13 · 2023년(월별) → whole 2022-01-01 ~ 2023-12-31, save 둘 · read 둘 · keepAt 0', () => {
    expect(planLoad(NOV13, yearPickOn(NOV13, '2023'), 'view')).toEqual({
      span: 'view',
      whole: { from: '2022-01-01', to: '2023-12-31' },
      parts: [
        { save: { from: '2022-04-01', to: '2023-12-31' }, read: { from: '2022-03-01', to: '2024-03-31' } },
        { save: { from: '2022-01-01', to: '2022-03-31' }, read: { from: '2022-01-01', to: '2022-06-30' } },
      ],
      keepAt: 0,
      past: true,
    })
  })

  it('AC-8901.3 오늘 2026-12-02 · 직접 날짜 2024-03-25 ~ 2025-03-24(월별) → 조각 둘이고 keepAt 조각의 read가 그 기간을 다 담는다(원장님별 표가 보임)', () => {
    const range = customPick(DEC02, '2024-03-25', '2025-03-24')
    const plan = planLoad(DEC02, range, 'view')
    expect(plan.past).toBe(true)
    expect(plan.whole).toEqual({ from: '2023-03-01', to: '2025-03-31' })
    expect(saves(plan.parts)).toEqual([
      { from: '2023-07-01', to: '2025-03-31' },
      { from: '2023-03-01', to: '2023-06-30' },
    ])
    expect(reads(plan.parts)).toEqual([
      { from: '2023-05-31', to: '2025-06-30' },
      { from: '2023-03-01', to: '2023-09-30' },
    ])
    expect(plan.keepAt).toBe(0)
    expect(plan.parts[plan.keepAt]!.read.from <= '2024-03-25' && plan.parts[plan.keepAt]!.read.to >= '2025-03-24').toBe(true)
  })

  it('AC-8901.3·AC-8901.5 2026 ~ 2032년 매달 1일·15일 × 달 고르기·해 고르기·직접 날짜 몇 가지: 지난 기간 계획은 read ≤ 800일 · read 끝 ≤ 오늘 · save는 달 1일 ~ 말일로 whole을 빈틈·겹침 없이 잇고 · read 끝 = save 끝 달 + 석 달 말일(오늘에 잘리면 오늘) · read 끝 > save 끝', () => {
    // expect를 수만 번 부르면 느려서, 어긋난 것을 모아 마지막에 한 번 본다
    const wrong: string[] = []
    const count = { past: 0, split: 0, crossing: 0, normal: 0 }
    // 직접 날짜: 오늘에서 뺀 날 수 [첫날, 끝날]. 오래된 짧은 기간 · 걸친 기간 둘(2024-03-25 ~ 2025-03-24 모양 포함) · 긴 기간 · 5년 가까운 기간 · 어제 가까이 끝나는 기간
    const CUSTOM: [number, number][] = [
      [-900, -880],
      [-982, -618],
      [-760, -130],
      [-1500, -600],
      [-1800, -40],
      [-700, -60],
    ]
    for (let month = '2026-01'; month <= '2032-12'; month = addMonths(month, 1)) {
      for (const today of [`${month}-01`, `${month}-15`]) {
        const lastDay = addDays(today, -1)
        const ranges: [string, StatsRange][] = []
        for (let m = '2020-01'; m <= monthOf(lastDay); m = addMonths(m, 1)) ranges.push([`달 ${m}`, monthPickOn(today, m)])
        for (let y = 2020; y <= Number(lastDay.slice(0, 4)); y++) ranges.push([`해 ${y}`, yearPickOn(today, String(y))])
        for (const [from, to] of CUSTOM) ranges.push([`직접 ${from}~${to}`, customPick(today, addDays(today, from), addDays(today, to))])
        // 지금 계획이 나눠 읽을 때 가장 새 조각 첫날(오늘이 든 달의 23달 전 달 1일)
        const newestFirst = monthRange(addMonths(monthOf(today), -23)).from
        for (const [name, range] of ranges) {
          const plan = planLoad(today, range, 'view')
          const check = (ok: boolean, what: string) => ok || wrong.push(`${today} ${name}: ${what}`)
          // AC-8901.1·8901.4: 고른 계획의 담는 정도 ≥ 지금 계획의 담는 정도(좁혀 읽어 지금 보이는 칸이 사라지지 않는다)
          check(levelOf(plan, range, today) >= levelOf(normalPlan(today, range, 'view'), range, today), '고른 계획이 지금 계획보다 덜 담음')
          if (!plan.past) {
            check(plan.whole.to === today, `지금 계획 whole 끝 ${plan.whole.to}`)
            count.normal++
            continue
          }
          const { whole, parts, keepAt } = plan
          const oldest = parts.length - 1
          const readEnd = (saveTo: string) => {
            const end = monthRange(addMonths(monthOf(saveTo), 3)).to
            return compareYmd(end, today) > 0 ? today : end
          }
          check(whole.from === range.load.from, `whole 첫날 ${whole.from}`)
          check(whole.to === lastDayOfMonth(range.current.to), `whole 끝 ${whole.to}`)
          check(compareYmd(whole.to, today) < 0, 'whole 끝이 오늘보다 앞이 아님')
          check(parts[0]!.save.to === whole.to, '가장 새 조각 save 끝 = whole 끝')
          check(parts[oldest]!.save.from === whole.from && parts[oldest]!.read.from === whole.from, '가장 옛 조각 첫날 = whole 첫날')
          check(keepAt >= 0 && keepAt < parts.length, `keepAt ${keepAt}`)
          if (parts.length === 1) check(days({ from: whole.from, to: readEnd(whole.to) }) <= MAX_READ_DAYS, '조각 하나인데 800일 넘음')
          else check(days({ from: whole.from, to: readEnd(whole.to) }) > MAX_READ_DAYS, '800일 이하인데 나눔')
          parts.forEach(({ save, read }, i) => {
            check(days(read) <= MAX_READ_DAYS, `read ${i} ${read.from}~${read.to} ${days(read)}일`)
            check(compareYmd(read.to, today) <= 0, `read ${i} 끝 ${read.to}이 오늘보다 뒤`)
            check(compareYmd(read.to, save.to) > 0, `read ${i} 끝이 save 끝보다 뒤가 아님(after30 null)`)
            check(read.to === readEnd(save.to), `read ${i} 끝 ${read.to} ≠ save 끝 달 + 석 달 말일`)
            check(save.to === lastDayOfMonth(save.to), `save ${i} 끝이 말일이 아님`)
            if (i < oldest) check(save.from === monthRange(monthOf(save.from)).from, `save ${i} 첫날이 1일이 아님`)
            check(read.from === (i === oldest ? save.from : addDays(save.from, -31)), `read ${i} 첫날 ${read.from}`)
            check(compareYmd(addMonths(monthOf(save.from), 20), monthOf(save.to)) >= 0, `save ${i}가 21달보다 김`)
            if (i > 0) check(addDays(save.to, 1) === parts[i - 1]!.save.from, `save ${i}와 ${i - 1} 사이 빈틈·겹침`)
            // dropoff: save 끝 달 + 석 달의 끝 ≤ read 끝이면 save 안의 모든 달이 석 달 넘게 지켜본 달이다(오늘에 잘린 경우 빼고)
            const watched = compareYmd(monthRange(addMonths(monthOf(save.to), 3)).to, read.to) <= 0
            check(watched || read.to === today, `save ${i} 끝 달 dropoff를 못 지켜봄`)
          })
          count.past++
          if (parts.length > 1) count.split++
          if (compareYmd(range.current.to, newestFirst) >= 0) count.crossing++
        }
      }
    }
    expect(wrong.slice(0, 10)).toEqual([])
    // 세 갈래(조각 하나 · 나눔 · 걸친 기간)가 모두 실제로 나온다
    expect(count.past).toBeGreaterThan(1000)
    expect(count.split).toBeGreaterThan(100)
    expect(count.crossing).toBeGreaterThan(100)
    expect(count.normal).toBeGreaterThan(1000)
  }, 30_000)
})

describe('AC-8901.4 지금 계획 그대로인 예', () => {
  it('AC-8901.4 (가)인데 지난 기간 계획이 덜 담으면 지금 계획: 오늘 2026-12-02 · 2024년(월별) · 직접 날짜 2022-12-01 ~ 2024-10-31 · 직접 날짜 2023-11-20 ~ 2024-10-29', () => {
    const cases: [StatsRange, DateRange, 1 | 2][] = [
      [yearPickOn(DEC02, '2024'), { from: '2023-01-01', to: '2025-01-31' }, 2],
      [customPick(DEC02, '2022-12-01', '2024-10-31'), { from: '2022-12-01', to: '2025-01-31' }, 1],
      [customPick(DEC02, '2023-11-20', '2024-10-29'), { from: '2022-12-01', to: '2025-01-31' }, 2],
    ]
    for (const [range, kept, level] of cases) {
      const normal = normalPlan(DEC02, range, 'view')
      expect(compareYmd(range.current.to, normal.parts[0]!.save.from)).toBeLessThan(0) // (가)
      const plan = planLoad(DEC02, range, 'view')
      expect(plan.past).toBe(false)
      expect(plan).toEqual(normal)
      expect(plan.whole).toEqual({ from: range.load.from, to: DEC02 })
      expect(plan.parts[plan.keepAt]!.read).toEqual(kept)
      expect(levelOf(plan, range, DEC02)).toBe(level)
    }
  })

  it('AC-8901.4 위 셋에서 지난 기간 계획으로 읽었다면 담는 정도가 하나 낮다(2024년 1 · 2022-12 ~ 2024-10 0 · 2023-11-20 ~ 2024-10-29 1)', () => {
    // 지난 기간 계획 keepAt read: 2024년은 2023-03-01 ~ 2025-03-31, 직접 날짜 둘은 2023-01-01 ~ 2025-01-31
    const past = (from: string, to: string) => ({ parts: [{ save: { from, to }, read: { from, to } }], keepAt: 0 })
    expect(levelOf(past('2023-03-01', '2025-03-31'), yearPickOn(DEC02, '2024'), DEC02)).toBe(1)
    expect(levelOf(past('2023-01-01', '2025-01-31'), customPick(DEC02, '2022-12-01', '2024-10-31'), DEC02)).toBe(0)
    expect(levelOf(past('2023-01-01', '2025-01-31'), customPick(DEC02, '2023-11-20', '2024-10-29'), DEC02)).toBe(1)
  })

  it('AC-8901.4 오늘 2026-11-09 · 2024년(월별): 끝 2024-12-31이 가장 새 조각 첫날 2024-12-01보다 뒤이고 keepAt 조각이 2024년을 다 담음', () => {
    const plan = planLoad(TODAY, yearPick('2024'), 'view')
    expect(plan.past).toBe(false)
    expect(plan.whole).toEqual({ from: '2023-01-01', to: TODAY })
    expect(plan.parts[0]!.save.from).toBe('2024-12-01')
    expect(plan.keepAt).toBe(1)
    expect(plan.parts[1]!.read).toEqual({ from: '2023-01-01', to: '2024-12-31' })
  })

  it('AC-8901.4 최근 30일·최근 12개월은 지금 계획(조각 하나, whole = range.load)', () => {
    for (const range of [recent30, recent12m]) {
      const plan = planLoad(TODAY, range, 'view')
      expect(plan.past).toBe(false)
      expect(plan.parts).toEqual([{ save: range.load, read: range.load }])
    }
  })

  it('AC-8901.4 오늘 2026-12-02 · 2025년 2월(일별)은 지금 계획(가장 새 조각이 2월을 다 담음)', () => {
    const plan = planLoad(DEC02, monthPickOn(DEC02, '2025-02'), 'view')
    expect(plan.past).toBe(false)
    expect(plan.whole).toEqual({ from: '2024-02-01', to: DEC02 })
    expect(saves(plan.parts)).toEqual([
      { from: '2025-01-01', to: DEC02 },
      { from: '2024-02-01', to: '2024-12-31' },
    ])
    expect(plan.keepAt).toBe(0)
  })

  it('AC-8901.4 최근 1년·최근 2년·전체 기간 단추는 지금 계획(whole 끝 = 오늘)', () => {
    for (const range of [recent30, monthPick('2024-11'), yearPick('2020')]) {
      for (const span of ['1y', '2y', 'all'] as const) {
        const plan = planLoad(TODAY, range, span)
        expect(plan.past, span).toBe(false)
        expect(plan.whole.to, span).toBe(TODAY)
      }
    }
  })

  it('AC-8901.4 800일 이하로 한 번에 읽히는 기간은 지금 계획(조각 하나 save = read = whole)', () => {
    for (const range of [monthPick('2025-09'), monthPick('2026-10'), statsRange(TODAY, '90d')]) {
      const plan = planLoad(TODAY, range, 'view')
      expect(plan.past).toBe(false)
      expect(plan.parts).toEqual([{ save: plan.whole, read: plan.whole }])
      expect(plan.whole).toEqual({ from: range.load.from, to: TODAY })
    }
  })

  it('AC-8901.4 오늘 2026-12-02 · 직접 날짜 2023-01-01 ~ 2025-10-31(월별)은 (나)이지만 지난 기간 계획(keepAt read 2024-01-01 ~ 2026-01-31)도 다 담지 못해 지금 계획', () => {
    const range = customPick(DEC02, '2023-01-01', '2025-10-31')
    const plan = planLoad(DEC02, range, 'view')
    expect(plan.past).toBe(false)
    expect(plan.whole).toEqual({ from: range.load.from, to: DEC02 })
    expect(plan.keepAt).toBe(0)
    expect(plan.parts.some(({ read }) => holdsCurrent(read, range, DEC02))).toBe(false)
  })
})

describe('AC-8901.5 지난 기간 조각의 저장 고르기(partSave)', () => {
  const DROPOFF = { asOf: '2026-11-13', lines: [{ group: 'g1', n: 2, atLeast: [2, 1, 0, 0, 0, 0], ten: 0, once: 1, average: 1.5, drop: 1 }] }
  const RX = [{ code: 'A1', name: '물리치료', type: '급여', patients: 4, newPatients: 2, returning: 2, once: 1 }]
  // save 안의 모든 달(달 줄은 dropoff 있음)과 save 첫날·끝날(날 줄은 처방 줄 once 있음)
  const monthsIn = ({ save }: LoadPart) => {
    const list: string[] = []
    for (let m = monthOf(save.from); m <= monthOf(save.to); m = addMonths(m, 1)) list.push(m)
    return list
  }
  const viewFor = (part: LoadPart) =>
    loaded(part.read, {
      months: monthsIn(part).map((month) => ({ ...monthRow(month), dropoff: DROPOFF }) as unknown as MonthPayload),
      days: [part.save.from, part.save.to].map((ymd) => dayRow(ymd, REVISIT, RX)),
    })

  it('AC-8901.5 2023년(월별, 오늘 2026-11-13)·직접 날짜 2023년 7월(오늘 2026-12-02)의 모든 조각: after30 null · 날 줄 once 뺌 · save 안의 모든 달 dropoff 남음', () => {
    const plans = [planLoad(NOV13, yearPickOn(NOV13, '2023'), 'view'), planLoad(DEC02, customPick(DEC02, '2023-07-01', '2023-07-31', 'day'), 'view')]
    expect(plans.map((plan) => [plan.past, plan.parts.length])).toEqual([
      [true, 2],
      [true, 1],
    ])
    for (const { parts } of plans) {
      for (const part of parts) {
        const saved = partSave(viewFor(part), part)
        expect(saved.months.map((row) => row.month)).toEqual(monthsIn(part))
        expect(saved.months.every((row) => row.revisit.after30 === null && row.dropoff === DROPOFF)).toBe(true)
        expect(saved.days.map((row) => row.revisit.after30)).toEqual([null, null])
        expect(saved.days.map((row) => row.rx.map((line) => 'once' in line))).toEqual([[false], [false]])
        expect(saved.covered).toEqual(part.save)
      }
    }
  })
})

describe('AC-8901.6 지난 기간 계획의 안내 줄', () => {
  it('AC-8901.6 조각 하나(오늘 2026-11-09 · 2024년 11월): 날짜·걸리는 때는 좁힌 계획의 것이고 글 모양은 지금 그대로', () => {
    const range = monthPick('2024-11')
    expect(loadHint(TODAY, range, planLoad(TODAY, range, 'view'))).toBe(
      '지금 보는 기간(2024년 11월)과 비교할 10월·작년 11월이 든 2023년 11월 1일 – 2024년 11월 30일의 환자·처방·매출을 함께 읽어요. 30초쯤 걸려요.',
    )
  })

  it("AC-8901.6 조각 둘(오늘 2026-11-13 · 2023년 월별): '2년씩' 없이 '…을 2번에 나눠 읽어요. 2분쯤 걸려요.'", () => {
    const range = yearPickOn(NOV13, '2023')
    expect(loadHint(NOV13, range, planLoad(NOV13, range, 'view'))).toBe(
      '지금 보는 기간(2023년)과 비교할 2022년이 든 2022년 1월 1일 – 2023년 12월 31일의 환자·처방·매출을 2번에 나눠 읽어요. 2분쯤 걸려요.',
    )
  })

  it("AC-8901.6 지금 계획의 나눠 읽는 안내 줄은 그대로 '2년씩'이 있다", () => {
    const year2025 = yearPick('2025')
    expect(loadHint(TODAY, year2025, planLoad(TODAY, year2025, 'view'))).toContain('의 환자·처방·매출을 2년씩 2번에 나눠 읽어요. 2분쯤 걸려요.')
    expect(loadHint(TODAY, recent30, planLoad(TODAY, recent30, 'all'))).toContain('의 환자·처방·매출을 2년씩 4번에 나눠 읽어요.')
    const year2023 = yearPickOn(NOV13, '2023')
    expect(loadHint(NOV13, year2023, planLoad(NOV13, year2023, '2y'))).toContain('2년씩')
  })
})

describe('AC-12605.2 비교할 쪽을 고른 기간 불러오기(stats-compare)', () => {
  const against = (of: StatsChoice, base: { from: string; to: string }) => rangeOf(TODAY, { kind: 'against', of, base: { ...base, name: '상대' } }, false)
  const week = { kind: 'custom' as const, unit: 'day' as const, from: '2026-11-02', to: '2026-11-08' }

  it('AC-12605.2: 두 쪽 가운데 앞 쪽이 든 달 1일 ~ 오늘을 한 번에 읽는다', () => {
    const plan = planLoad(TODAY, against(week, { from: '2025-11-03', to: '2025-11-09' }), 'view', { from: '2025-11-03', to: '2026-11-08' })
    expect(plan.whole).toEqual({ from: '2025-11-01', to: TODAY })
    expect(plan.parts).toHaveLength(1)
  })

  it('AC-12605.2: 안내 글은 고른 날 · 주 이름으로 부르고 조사도 맞다', () => {
    const hint = (name: string, base: string) => {
      const range = rangeOf(TODAY, { kind: 'against', of: week, base: { from: '2026-10-26', to: '2026-11-01', name: base }, name }, false)
      return loadHint(TODAY, range, planLoad(TODAY, range, 'view'))
    }
    expect(hint('12/1 (화)', '11/24 (화)')).toContain('지금 보는 기간(12/1 (화))과 비교할 11/24 (화)가 든 ')
    expect(hint('12/4 (금)', '11/27 (금)')).toContain('비교할 11/27 (금)이 든 ')
    expect(hint('11/30 주', '11/23 주')).toContain('지금 보는 기간(11/30 주)과 비교할 11/23 주가 든 ')
  })

  it('AC-12605.2: 오래된 보는 쪽에 더 뒤 상대를 골라도 남길 조각이 둘을 다 담는다', () => {
    const range = against({ kind: 'month', unit: 'day', month: '2024-03' }, { from: '2025-06-01', to: '2025-06-30' })
    const plan = planLoad(TODAY, range, 'view', { from: '2024-03-01', to: '2025-06-30' })
    const kept = plan.parts[plan.keepAt]!.read
    expect(kept.from <= '2024-03-01').toBe(true)
    expect(kept.to >= '2025-06-30').toBe(true)
  })
})

describe('AC-17701.6 한 달 보기에 작년 같은 달이 있어도 불러오기는 그대로(stats-restore)', () => {
  const against = (of: StatsChoice, base: { from: string; to: string; name: string }, name: string, year: boolean) =>
    rangeOf(TODAY, { kind: 'against', of, base, name, ...(year ? { year: true as const } : {}) }, false)

  it('AC-17701.6: 안내 글은 작년 이름 없이 지금과 같다(지금 보는 기간(11월)과 비교할 10월이 든 …)', () => {
    const of: StatsChoice = { kind: 'custom', unit: 'day', from: '2026-11-01', to: '2026-11-08' }
    const base = { from: '2026-10-01', to: '2026-10-08', name: '10월' }
    const year = against(of, base, '11월', true)
    expect(year.lastYear).not.toBeNull()
    const hint = loadHint(TODAY, year, planLoad(TODAY, year, 'view'))
    expect(hint).toContain('지금 보는 기간(11월)과 비교할 10월이 든 ')
    expect(hint).not.toContain('작년')
    expect(hint).toBe(loadHint(TODAY, against(of, base, '11월', false), planLoad(TODAY, against(of, base, '11월', false), 'view')))
  })

  it('AC-17701.6: 읽을 조각 · 남길 조각 · 지난 기간 계획도 year 없을 때와 같다', () => {
    const cases: [StatsChoice, { from: string; to: string; name: string }, string][] = [
      [{ kind: 'month', unit: 'day', month: '2026-10' }, { from: '2026-09-01', to: '2026-09-30', name: '9월' }, '10월'],
      [{ kind: 'month', unit: 'day', month: '2024-03' }, { from: '2024-02-01', to: '2024-02-29', name: '2월' }, '2024년 3월'],
      [{ kind: 'month', unit: 'day', month: '2025-01' }, { from: '2024-12-01', to: '2024-12-31', name: '2024년 12월' }, '2025년 1월'],
    ]
    for (const [of, base, name] of cases) {
      const year = against(of, base, name, true)
      const plain = against(of, base, name, false)
      expect(year.lastYear, name).not.toBeNull()
      for (const span of SPANS) expect(planLoad(TODAY, year, span), `${name} ${span}`).toEqual(planLoad(TODAY, plain, span))
      expect(planLoad(TODAY, year, 'view', { from: '2023-01-01', to: '2026-11-08' }), name).toEqual(planLoad(TODAY, plain, 'view', { from: '2023-01-01', to: '2026-11-08' }))
    }
  })
})

describe('AC-17704.3 한 해 보기 불러오기 안내 글(stats-restore)', () => {
  // 시안 ④와 같은 날: 오늘 2026-12-21, 끝난 날 12-20. 한 해 보기는 보는 해(월별)를 앞 해와 견주는 고르기다(viewPick spanPlan)
  const DEC = '2026-12-21'
  const yearView = (year: string, to: string, prevTo: string) =>
    rangeOf(
      DEC,
      { kind: 'against', of: { kind: 'custom', unit: 'month', from: `${year}-01-01`, to }, base: { from: `${Number(year) - 1}-01-01`, to: prevTo, name: `${Number(year) - 1}년` }, name: `${Number(year)}년` },
      false,
    )

  it('AC-17704.3: `지금 보는 해(2026년)와 비교할 2025년이 든 2025년 1월 1일 – 2026년 12월 21일의 환자·처방·매출을 함께 읽어요.`', () => {
    const range = yearView('2026', '2026-12-20', '2025-12-20')
    const hint = loadHint(DEC, range, planLoad(DEC, range, 'view', { from: '2025-01-01', to: '2026-12-20' }))
    expect(hint.startsWith('지금 보는 해(2026년)와 비교할 2025년이 든 2025년 1월 1일 – 2026년 12월 21일의 환자·처방·매출을 함께 읽어요.')).toBe(true)
  })

  it('AC-17704.3: 다 찬 해도 `지금 보는 해(2025년)와 비교할 2024년이 든 …`이고, 해 고르기(비교할 쪽을 고르지 않음) · 한 달 보기 글은 그대로다', () => {
    const full = yearView('2025', '2025-12-31', '2024-12-31')
    expect(loadHint(DEC, full, planLoad(DEC, full, 'view'))).toContain('지금 보는 해(2025년)와 비교할 2024년이 든 2024년 1월 1일 – ')
    const pick = pickRange(DEC, { kind: 'year', year: '2025' }, false)
    expect(loadHint(DEC, pick, planLoad(DEC, pick, 'view'))).toContain('지금 보는 기간(2025년)과 비교할 2024년이 든 ')
    const month = rangeOf(DEC, { kind: 'against', of: { kind: 'month', unit: 'day', month: '2026-11' }, base: { from: '2026-10-01', to: '2026-10-31', name: '10월' }, name: '11월' }, false)
    expect(loadHint(DEC, month, planLoad(DEC, month, 'view'))).toContain('지금 보는 기간(11월)과 비교할 10월이 든 ')
  })
})
