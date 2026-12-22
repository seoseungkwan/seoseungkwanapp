import { describe, expect, it } from 'vitest'
import { spanOf } from '@/components/stats/board/sources'
import { yearAgoOf } from '@/components/stats/board/yearAgo'
import { addDays, addMonths, diffDays, monthOf } from '@/lib/analytics/dates'
import { COMPARE_ROW_KINDS, SNAPSHOT_PART_NAMES } from '@/lib/storage/compareRows'
import { ADMIN_ROW_KINDS } from '@/lib/storage/adminRows'
import type { BoardTabId } from '@/types/statsBoard'
import { comparePeriod, compareRange, type AnySpan, type Span } from './period'
import { comparePlan, stepsOf, type ReadStep } from './plan'

// 의원 비교 '통계 나란히 보기' — 탭마다 읽을 것 목록(spec compare-all design.md §5). 네트워크 없는 순수 함수다
const TODAY = '2026-12-12'
const month = (value: string): Span => ({ kind: 'month', month: value })
const M11 = month('2026-11')
const OLD = month('2025-10')
const SIX: readonly Span[] = [M11, { kind: 'q7d' }, { kind: 'q30d' }, { kind: 'q90d' }, { kind: 'q12m' }, { kind: 'ytd' }]
const TABS: readonly BoardTabId[] = ['summary', 'revenue', 'patients', 'retention', 'rx', 'people', 'ops']
/** 달 첫날 · 말일 · 윤달 · 해가 바뀐 뒤 · 1월 */
const DAYS = ['2026-12-12', '2026-12-01', '2026-12-31', '2027-01-01', '2027-01-20', '2027-02-10', '2028-03-01', '2026-07-31']
const spansOn = (today: string): Span[] => [month(addMonths(monthOf(today), -1)), ...SIX.slice(1), month(addMonths(monthOf(today), -14)), month(addMonths(monthOf(today), -30))]

type DayStep = Exclude<ReadStep, { fn: 'snapshot' }>
const ids = (tab: BoardTabId, span: Span, today = TODAY) => comparePlan(tab, span, today).map((step) => step.id)
const snaps = (tab: BoardTabId, span: Span, today = TODAY) => ids(tab, span, today).filter((id) => id.startsWith('snapshot|'))
const dayStep = (step: ReadStep): step is DayStep => step.fn !== 'snapshot'
const kindIn = (steps: readonly ReadStep[], kind: string) => steps.filter(dayStep).filter((step) => step.kind === kind)
const rangesOf = (tab: BoardTabId, span: Span, kind: string, today = TODAY) => kindIn(comparePlan(tab, span, today), kind).map((step) => `${step.from}~${step.to}`)
const kindsOf = (tab: BoardTabId, span: Span) => [...new Set(comparePlan(tab, span, TODAY).filter(dayStep).map((step) => step.kind))].sort()

const COMMON = ['clinic_emr', 'clinic_profiles', 'day_lite', 'sales_days', 'stats_rx_groups']

describe('AC-12507.1 탭마다 그 탭 카드가 쓰는 조각만 읽는다', () => {
  it('AC-12507.1: 탭마다 읽는 저장본 조각(한 달)', () => {
    expect(Object.fromEntries(TABS.map((tab) => [tab, snaps(tab, M11)]))).toEqual({
      summary: ['snapshot|m11|bit', 'snapshot|m11|board:summary'],
      revenue: ['snapshot|m11|bit', 'snapshot|m11|board:revenue'],
      patients: ['snapshot|m11|bit', 'snapshot|m11|board:patients', 'snapshot|all|wide'],
      retention: ['snapshot|m11|bit', 'snapshot|m11|board:retention', 'snapshot|m11|board:names', 'snapshot|months|board:retention', 'snapshot|all|wide'],
      rx: ['snapshot|m11|bit', 'snapshot|m11|board:rx', 'snapshot|months|board:rx'],
      people: ['snapshot|m11|bit', 'snapshot|m11|rx', 'snapshot|m11|board:people', 'snapshot|m11|board:names', 'snapshot|months|board:people'],
      ops: ['snapshot|m11|bit', 'snapshot|m11|board:ops', 'snapshot|months|board:ops'],
    })
  })

  it('AC-12507.1: 탭마다 읽는 줄 종류', () => {
    const extra = Object.fromEntries(TABS.map((tab) => [tab, kindsOf(tab, M11).filter((kind) => !COMMON.includes(kind))]))
    expect(extra).toEqual({
      summary: ['appt_days', 'day_groups', 'group_goals', 'stats_goals'],
      revenue: ['material_costs', 'sales_code_totals', 'sales_codes', 'staff_members', 'staff_pay', 'staff_settings'],
      patients: ['ad_costs', 'sunap_days', 'sunap_settings'],
      retention: [],
      rx: ['day_groups', 'rx_codes', 'rx_picks', 'sales_code_totals'],
      people: ['doctor_goals', 'sunap_settings'],
      ops: ['appt_days', 'staff_members', 'work_changes', 'work_leaves', 'work_plans'],
    })
    for (const tab of TABS) expect(kindsOf(tab, M11), tab).toEqual(expect.arrayContaining(COMMON))
  })

  it('AC-12507.1: rx 칸은 원장님 탭에서만, 달 조각은 네 탭에서만, split은 어디서도 읽지 않는다(모든 기간 · 모든 날)', () => {
    for (const today of DAYS) {
      for (const span of spansOn(today)) {
        for (const tab of TABS) {
          const steps = comparePlan(tab, span, today).filter((step) => step.fn === 'snapshot')
          expect(steps.filter((step) => step.part === 'rx').every(() => tab === 'people'), `${today} ${tab}`).toBe(true)
          expect(steps.filter((step) => step.key === 'months').length, `${today} ${tab}`).toBe(['retention', 'rx', 'people', 'ops'].includes(tab) ? 1 : 0)
          expect(steps.some((step) => step.id.includes('split'))).toBe(false)
          for (const step of steps) expect(SNAPSHOT_PART_NAMES).toContain(step.part)
        }
      }
    }
  })

  it('AC-12507.1: 줄 종류 이름은 저장소 모듈이 아는 것이고, 첫 읽기는 의원 종류(clinic_emr)다', () => {
    for (const span of [...SIX, OLD]) {
      for (const tab of TABS) {
        const steps = comparePlan(tab, span, TODAY)
        expect(steps[0]).toMatchObject({ fn: 'admin_uis_rows', kind: 'clinic_emr' })
        for (const step of steps.filter(dayStep)) {
          expect(step.fn === 'compare' ? COMPARE_ROW_KINDS : ADMIN_ROW_KINDS, step.id).toContain(step.kind)
        }
      }
    }
  })

  it('AC-12507.1: 목표는 다른 기간이면 이번 달, 기간이 딱 끝난 한 달이면 그 달을 읽는다(12월 1일의 최근 30일 · 2월의 올해 누적)', () => {
    const goalAt = (span: Span, today: string) => rangesOf('summary', span, 'stats_goals', today)
    expect(goalAt({ kind: 'q30d' }, '2026-12-01')).toEqual(['2026-11-01~2026-11-30'])
    expect(goalAt({ kind: 'ytd' }, '2027-02-10')).toEqual(['2027-01-01~2027-01-31'])
    expect(goalAt({ kind: 'q30d' }, '2026-12-02')).toEqual(['2026-12-01~2026-12-31'])
    expect(goalAt({ kind: 'month', month: '2026-12' }, '2026-12-12')).toEqual(['2026-12-01~2026-12-31'])
  })

  it('AC-12507.1: 날 범위 — 날 숫자 · 매출은 작년 1월 1일 ~ 어제(매출은 해마다), 나머지는 쓰는 기간만', () => {
    expect(rangesOf('summary', M11, 'day_lite')).toEqual(['2025-01-01~2026-12-11'])
    expect(rangesOf('summary', M11, 'sales_days')).toEqual(['2025-01-01~2025-12-31', '2026-01-01~2026-12-11'])
    expect(rangesOf('summary', M11, 'stats_goals')).toEqual(['2026-11-01~2026-11-30'])
    expect(rangesOf('summary', { kind: 'q30d' }, 'stats_goals')).toEqual(['2026-12-01~2026-12-31'])
    expect(rangesOf('summary', { kind: 'q12m' }, 'stats_goals')).toEqual(['2026-12-01~2026-12-31'])
    expect(rangesOf('summary', M11, 'day_groups')).toEqual(['2026-10-01~2026-11-30', '2026-11-09~2026-12-11'])
    expect(rangesOf('summary', M11, 'appt_days')).toEqual(['2026-11-09~2026-12-11'])
    expect(rangesOf('revenue', M11, 'sales_codes')).toEqual(['2025-12-01~2026-11-30'])
    expect(rangesOf('revenue', { kind: 'q30d' }, 'sales_codes')).toEqual(['2026-01-01~2026-12-11'])
    expect(rangesOf('revenue', M11, 'staff_pay')).toEqual(['2026-10-01~2026-11-30'])
    expect(rangesOf('patients', M11, 'ad_costs')).toEqual(['2026-07-01~2026-12-31'])
    // 달 하나면 작년 같은 달 묶음 줄도(stats-restore AC-17701.7)
    expect(rangesOf('rx', M11, 'day_groups')).toEqual(['2026-10-01~2026-11-30', '2025-11-01~2025-11-30'])
    expect(rangesOf('rx', M11, 'rx_codes')).toEqual(['2026-11-01~2026-11-30', '2026-10-01~2026-10-31', '2025-11-01~2025-11-30'])
    expect(rangesOf('people', { kind: 'q30d' }, 'doctor_goals')).toEqual(['2026-12-01~2026-12-31'])
    expect(rangesOf('people', { kind: 'ytd' }, 'doctor_goals')).toEqual(['2026-11-01~2026-11-30'])
    expect(rangesOf('ops', M11, 'appt_days')).toEqual(['2026-01-01~2026-12-12'])
    expect(rangesOf('ops', { kind: 'q30d' }, 'work_changes')).toEqual(['2026-10-13~2026-12-11'])
    expect(rangesOf('ops', { kind: 'q30d' }, 'work_leaves')).toEqual(['2026-10-13~2026-12-11'])
  })

  it('AC-17701.7: 진료·처방 탭 묶음 줄은 두 기간 날들 + 달 하나일 때만 작년 같은 날들을, 날마다 한 번씩만 읽는다(모든 기간 · 날)', () => {
    const daysOf = ({ from, to }: { from: string; to: string }) => Array.from({ length: diffDays(from, to) + 1 }, (_, i) => addDays(from, i))
    let years = 0
    for (const today of DAYS) {
      for (const span of spansOn(today)) {
        const period = comparePeriod(span, today)
        const year = yearAgoOf(period)
        const read = kindIn(comparePlan('rx', span, today), 'day_groups').flatMap(daysOf)
        const at = `${today} ${JSON.stringify(span)}`
        expect(new Set(read).size, at).toBe(read.length)
        const want = new Set([...daysOf(spanOf(period)), ...(year === null ? [] : daysOf(year))])
        expect([...read].sort(), at).toEqual([...want].sort())
        if (year !== null) years += 1
      }
    }
    // 빈 검사가 아니다: 달 하나인 기간이 날마다 있다
    expect(years).toBeGreaterThanOrEqual(DAYS.length)
  })

  it('AC-12507.1: 수납일지는 통계 탭처럼 고른 기간만 읽는다(앞 기간을 넣으면 통계 탭에 없는 변화가 생긴다)', () => {
    expect(rangesOf('patients', M11, 'sunap_days')).toEqual(['2026-11-01~2026-11-30'])
    expect(rangesOf('patients', { kind: 'q30d' }, 'sunap_days')).toEqual(['2026-11-12~2026-12-11'])
  })

  it('AC-12507.1: 최근 5주가 두 기간 안이면 따로 읽지 않는다', () => {
    expect(rangesOf('summary', { kind: 'q30d' }, 'day_groups')).toEqual(['2026-10-13~2026-12-11'])
    expect(rangesOf('summary', { kind: 'q7d' }, 'day_groups')).toEqual(['2026-11-28~2026-12-11', '2026-11-09~2026-12-11'])
  })

  it('AC-12507.1: 앞 기간이 작년 1월 1일보다 앞이면 그 앞부분만 따로 읽는다(옛 달 · 최근 12달)', () => {
    expect(rangesOf('revenue', { kind: 'q12m' }, 'day_lite')).toEqual(['2025-01-01~2026-12-11'])
    // 7월 31일: 최근 12달 = 2025-08 ~ 2026-06, 앞 기간은 2024-08부터
    expect(rangesOf('revenue', { kind: 'q12m' }, 'day_lite', '2026-07-31')).toEqual(['2025-01-01~2026-07-30', '2024-08-01~2024-12-31'])
    expect(rangesOf('revenue', { kind: 'q12m' }, 'sales_days', '2026-07-31')).toEqual(['2025-01-01~2025-12-31', '2026-01-01~2026-07-30', '2024-08-01~2024-12-31'])
    // 옛 달이 통째로 앞: 그 두 달만(사이의 안 쓰는 날은 읽지 않는다)
    expect(rangesOf('patients', month('2023-06'), 'day_lite')).toEqual(['2025-01-01~2026-12-11', '2023-05-01~2023-06-30'])
    expect(rangesOf('patients', month('2025-01'), 'day_lite')).toEqual(['2025-01-01~2026-12-11', '2024-12-01~2024-12-31'])
    expect(rangesOf('patients', month('2023-06'), 'sales_days')).toEqual(['2025-01-01~2025-12-31', '2026-01-01~2026-12-11', '2023-05-01~2023-06-30'])
  })

  it('AC-12507.1·AC-12509.7: 1월의 운영 탭은 재작년 12월 날 숫자도 읽는다(c77이 작년 12월과 견준다). 다른 탭 · 다른 달 · 이미 덮인 기간은 더 읽지 않는다', () => {
    expect(rangesOf('ops', month('2026-12'), 'day_lite', '2027-01-10')).toEqual(['2026-01-01~2027-01-09', '2025-12-01~2025-12-31'])
    expect(rangesOf('ops', { kind: 'q30d' }, 'day_lite', '2027-01-31')).toEqual(['2026-01-01~2027-01-30', '2025-12-01~2025-12-31'])
    expect(rangesOf('revenue', { kind: 'q30d' }, 'day_lite', '2027-01-10')).toEqual(['2026-01-01~2027-01-09'])
    expect(rangesOf('ops', { kind: 'q30d' }, 'day_lite', '2027-01-01')).toEqual(['2025-01-01~2026-12-31'])
    expect(rangesOf('ops', { kind: 'q30d' }, 'day_lite', '2027-02-01')).toEqual(['2026-01-01~2027-01-31'])
    expect(rangesOf('ops', { kind: 'q12m' }, 'day_lite', '2027-01-10')).toEqual(['2026-01-01~2027-01-09', '2025-02-01~2025-12-31'])
    // 옛 달은 두 기간이 모두 그 12월보다 앞이라 덮지 못한다
    expect(rangesOf('ops', month('2025-06'), 'day_lite', '2027-01-10')).toEqual(['2026-01-01~2027-01-09', '2025-05-01~2025-06-30', '2025-12-01~2025-12-31'])
    expect(rangesOf('ops', month('2025-12'), 'day_lite', '2027-01-10')).toEqual(['2026-01-01~2027-01-09', '2025-11-01~2025-12-31'])
  })

  it('AC-12507.1: 카드가 쓰는 날(두 기간 · 앞뒤 12달)을 날 숫자 읽기가 빠짐없이 덮고, 함수 한도(400 · 날 숫자 800일)를 넘지 않는다', () => {
    for (const today of DAYS) {
      for (const span of spansOn(today)) {
        const period = comparePeriod(span, today)
        for (const tab of TABS) {
          const steps = comparePlan(tab, span, today).filter(dayStep)
          for (const step of steps) {
            expect(step.from <= step.to, `${today} ${step.id}`).toBe(true)
            expect(diffDays(step.from, step.to), `${today} ${step.id}`).toBeLessThan(step.kind === 'day_lite' ? 800 : 400)
          }
          const covered = (kind: string, day: string) => kindIn(steps, kind).some((step) => step.from <= day && day <= step.to)
          for (const kind of ['day_lite', 'sales_days']) {
            for (const day of [period.range.from, period.range.to, period.prev!.from, period.prev!.to, addDays(period.range.from, -1), addDays(today, -1), addDays(today, -300)]) {
              if (day <= addDays(today, -1) && day >= period.prev!.from) expect(covered(kind, day), `${today} ${kind} ${day}`).toBe(true)
            }
          }
        }
      }
    }
  })

  it('AC-12507.1: 달 줄(급여 · 코드 매출)을 나눠 읽어도 한 달이 두 읽기에 걸치지 않는다(같은 줄이 두 번 오지 않게)', () => {
    for (const span of [...SIX, OLD]) {
      for (const kind of ['staff_pay', 'sales_codes']) {
        const months = kindIn(comparePlan('revenue', span, TODAY), kind).flatMap((step) => {
          const list: string[] = []
          for (let at = monthOf(step.from); at <= monthOf(step.to); at = addMonths(at, 1)) list.push(at)
          return list
        })
        expect(new Set(months).size, `${span.kind} ${kind}`).toBe(months.length)
      }
    }
    expect(rangesOf('revenue', { kind: 'q12m' }, 'staff_pay')).toEqual(['2025-01-01~2025-12-31', '2026-01-01~2026-11-30'])
  })
})

describe('AC-12507.3 읽기마다 열쇠', () => {
  it('AC-12507.3: 저장본은 기간 열쇠 · 조각 하나, 나머지는 함수 · 종류 · 날 범위가 열쇠이고 한 목록에 같은 열쇠가 없다', () => {
    for (const today of DAYS) {
      for (const span of spansOn(today)) {
        for (const tab of TABS) {
          const steps = comparePlan(tab, span, today)
          expect(new Set(steps.map((step) => step.id)).size, `${today} ${tab}`).toBe(steps.length)
          for (const step of steps) {
            expect(step.id).toBe(step.fn === 'snapshot' ? `snapshot|${step.key}|${step.part}` : `${step.fn}|${step.kind}|${step.from}|${step.to}`)
          }
        }
      }
    }
  })

  it('AC-12507.3: 같은 뜻의 읽기는 탭이 달라도 열쇠가 같다 — 새 탭은 모자란 조각만 남는다', () => {
    const seen = new Set(ids('retention', M11))
    const left = ids('people', M11).filter((id) => !seen.has(id))
    expect(left.map((id) => id.split('|').slice(0, 3).join('|')).sort()).toEqual([
      'admin_rows|sunap_settings|2026-12-12',
      'compare|doctor_goals|2026-11-01',
      'snapshot|m11|board:people',
      'snapshot|m11|rx',
      'snapshot|months|board:people',
    ])
    // 진료·처방 탭의 묶음 줄은 요약 탭 것을, 코드 매출 합은 매출 탭 것을 다시 쓴다
    // 작년 같은 달 묶음 줄(stats-restore AC-17701.7)은 진료·처방 탭만 읽는다
    expect(ids('summary', M11)).toEqual(expect.arrayContaining(ids('rx', M11).filter((id) => id.includes('day_groups') && !id.includes('|2025-11-'))))
    expect(ids('revenue', M11)).toEqual(expect.arrayContaining(ids('rx', M11).filter((id) => id.includes('sales_code_totals'))))
    expect(ids('revenue', M11)).toEqual(expect.arrayContaining(ids('ops', M11).filter((id) => id.includes('staff_members'))))
  })

  it('AC-12507.3: 기간을 바꿔도 날 범위와 상관없는 읽기 · 작년부터의 날 숫자 · 매출은 열쇠가 그대로다', () => {
    for (const tab of TABS) {
      const common = new Set(ids(tab, M11))
      const next = ids(tab, { kind: 'q90d' })
      for (const kind of [...COMMON, 'staff_members', 'staff_settings', 'sunap_settings', 'rx_picks', 'group_goals', 'material_costs', 'work_plans', 'ad_costs']) {
        for (const id of next.filter((one) => one.split('|')[1] === kind)) expect(common.has(id), id).toBe(true)
      }
      for (const id of next.filter((one) => one.startsWith('snapshot|months') || one.startsWith('snapshot|all'))) expect(common.has(id), id).toBe(true)
    }
  })
})

describe('AC-12507.6 옛 달은 고른 기간 저장본을 부르지 않는다', () => {
  it('AC-12507.6: 달 조각 · 모든 기간 칸과 날 숫자 · 매출만 읽는다', () => {
    expect(Object.fromEntries(TABS.map((tab) => [tab, snaps(tab, OLD)]))).toEqual({
      summary: [],
      revenue: [],
      patients: ['snapshot|all|wide'],
      retention: ['snapshot|months|board:retention', 'snapshot|all|wide'],
      rx: ['snapshot|months|board:rx'],
      people: ['snapshot|months|board:people'],
      ops: ['snapshot|months|board:ops'],
    })
    for (const tab of TABS) expect(kindsOf(tab, OLD), tab).toEqual(kindsOf(tab, M11))
    expect(rangesOf('revenue', OLD, 'sales_codes')).toEqual(['2024-11-01~2025-10-31'])
    expect(rangesOf('summary', OLD, 'stats_goals')).toEqual(['2025-10-01~2025-10-31'])
  })

  it('AC-12507.6: 이번 달 −11은 아직 저장본을 읽고 −12부터 옛 달이다. 1월 올해 누적도 그 기간 저장본이 없다', () => {
    expect(snaps('summary', month('2026-01'))).toEqual(['snapshot|m01|bit', 'snapshot|m01|board:summary'])
    expect(snaps('summary', month('2025-12'))).toEqual([])
    expect(snaps('summary', { kind: 'ytd' }, '2027-01-20')).toEqual([])
    expect(snaps('summary', { kind: 'ytd' })).toEqual(['snapshot|ytd|bit', 'snapshot|ytd|board:summary'])
  })
})

describe('AC-12507.7 코드 매출 합은 고른 기간만 읽는다', () => {
  it('AC-12507.7: 최근 30일 매출 탭 = 고른 기간 첫날 ~ 매출 끝 날 하나', () => {
    expect(rangesOf('revenue', { kind: 'q30d' }, 'sales_code_totals')).toEqual(['2026-11-12~2026-12-11'])
  })

  it('AC-12507.7: 여섯 기간 모두 첫날 ~ 매출 끝 날 하나이고 앞 기간 날이 들어 있지 않다', () => {
    for (const today of DAYS) {
      for (const span of spansOn(today)) {
        const { range, prev } = comparePeriod(span, today)
        const { lastDay } = compareRange(span, today)
        for (const tab of ['revenue', 'rx'] as const) {
          const steps = kindIn(comparePlan(tab, span, today), 'sales_code_totals')
          expect(steps.map((step) => `${step.from}~${step.to}`), `${today} ${span.kind} ${tab}`).toEqual(range.from <= lastDay ? [`${range.from}~${lastDay}`] : [])
          for (const step of steps) expect(step.from > prev!.to).toBe(true)
        }
      }
    }
    expect(SIX.map((span) => rangesOf('revenue', span, 'sales_code_totals'))).toEqual([
      ['2026-11-01~2026-11-30'],
      ['2026-12-05~2026-12-11'],
      ['2026-11-12~2026-12-11'],
      ['2026-09-13~2026-12-11'],
      ['2026-01-01~2026-11-30'],
      ['2026-01-01~2026-11-30'],
    ])
  })
})

describe('AC-12507.1 · AC-18119.6 의사랑 의원은 올린 저장본을 읽고 처방 줄은 부르지 않는다', () => {
  /** 의사랑에 없는 줄: 처방 코드 · 묶음 줄, 날마다 · 달마다 처방 금액 */
  const NOT_UIS = ['rx_codes', 'day_groups', 'sales_code_totals', 'sales_codes']
  const goneFrom = (step: ReadStep) => (step.fn !== 'snapshot' && NOT_UIS.includes(step.kind))

  it('AC-12507.1: 비트면 그대로다', () => {
    for (const tab of TABS) {
      const steps = comparePlan(tab, M11, TODAY)
      expect(stepsOf(steps, 'bit')).toEqual(steps)
      expect(stepsOf(steps, 'other')).toEqual(steps)
    }
  })

  it('AC-18119.6: 의사랑이면 처방 줄이 빠지고, 저장본(2년치 줄도)과 나머지 줄은 그대로다', () => {
    for (const tab of TABS) {
      const steps = comparePlan(tab, M11, TODAY)
      const left = stepsOf(steps, 'uisarang')
      expect(left.filter(goneFrom), tab).toEqual([])
      expect(left.filter((step) => steps.includes(step)), tab).toEqual(steps.filter((step) => !goneFrom(step)))
      expect(new Set(left.map((step) => step.id)).size, tab).toBe(left.length)
      const wide = (list: readonly ReadStep[]) => list.filter((step) => step.fn === 'snapshot' && step.part === 'wide').length
      expect(wide(left), tab).toBe(wide(steps))
    }
  })

  it('AC-18119.6: 처방 금액은 저장된 처방량(uis_periods)으로 — 비트가 처방 금액을 읽는 날들과 같은 범위다', () => {
    for (const tab of TABS) {
      const steps = comparePlan(tab, M11, TODAY)
      const more = stepsOf(steps, 'uisarang').filter((step) => !steps.includes(step))
      const wanted = [...new Set([...kindIn(steps, 'sales_code_totals'), ...kindIn(steps, 'sales_codes')].map(({ from, to }) => `${from}~${to}`))]
      expect(more.filter(dayStep).map((step) => [step.kind, `${step.from}~${step.to}`]), tab).toEqual(wanted.map((range) => ['uis_periods', range]))
      // 다음 예약 잡고 간 신환(c23)은 운영 조각의 의사랑 예약으로, 한 건 값 · 재료비(c9 · c16)의 건수는 처방 조각으로 센다
      const parts: Partial<Record<BoardTabId, string[]>> = { patients: ['snapshot|m11|board:ops'], revenue: ['m11', ...Array.from({ length: 12 }, (_, i) => `m${String(i + 1).padStart(2, '0')}`).filter((key) => key !== 'm11')].map((key) => `snapshot|${key}|board:rx`) }
      expect(more.filter((step) => !dayStep(step)).map((step) => step.id), tab).toEqual(parts[tab] ?? [])
    }
    expect(stepsOf(comparePlan('patients', OLD, TODAY), 'uisarang').filter((step) => step.fn === 'snapshot').map((step) => step.id)).toEqual(comparePlan('patients', OLD, TODAY).filter((step) => step.fn === 'snapshot').map((step) => step.id))
  })
})

describe('AC-13502.4 작년과 견줄 때만 작년 쪽 날을 더 읽는다', () => {
  const range = (from: string, to: string): AnySpan => ({ kind: 'range', from, to })
  const extra = (tab: BoardTabId, span: AnySpan, today: string) => {
    const plain = new Set(comparePlan(tab, span, today).map((step) => step.id))
    return comparePlan(tab, span, today, { yoy: true })
      .filter((step) => !plain.has(step.id))
      .map((step) => step.id)
  }

  it('AC-13502.4: 주지 않으면 지금과 똑같다(의원 비교 화면)', () => {
    for (const today of DAYS) {
      for (const span of spansOn(today)) {
        for (const tab of TABS) expect(comparePlan(tab, span, today, {}), `${today} ${tab}`).toEqual(comparePlan(tab, span, today))
      }
    }
  })

  it('AC-13502.4: 작년 쪽이 읽은 날(작년 1월 1일 ~)안이면 더 읽지 않는다', () => {
    for (const tab of TABS) for (const span of [M11, month('2026-12'), month('2026-01'), range('2026-11-30', '2026-12-06'), { kind: 'ytd' } as const]) expect(extra(tab, span, TODAY), tab).toEqual([])
  })

  it('AC-13502.4: 1월 · 2월이나 옛 달이면 읽지 않은 작년 쪽 날만 날 숫자 · 매출로 더 읽는다', () => {
    const both = (from: string, to: string) => [`compare|day_lite|${from}|${to}`, `admin_rows|sales_days|${from}|${to}`]
    // 매출 탭은 달 하나면 작년 같은 달 매출을 늘 읽는다(stats-restore AC-17701.7) — 작년과 견주기는 날 숫자만 더한다
    expect(extra('revenue', month('2026-12'), '2027-01-15')).toEqual(['compare|day_lite|2025-12-01|2025-12-31'])
    expect(extra('patients', month('2026-06'), '2027-02-10')).toEqual(both('2025-06-01', '2025-06-30'))
    expect(extra('revenue', range('2026-12-21', '2026-12-27'), '2027-02-10')).toEqual(both('2025-12-21', '2025-12-27'))
    expect(extra('revenue', range('2025-11-01', '2025-11-30'), TODAY)).toEqual(both('2024-11-01', '2024-11-30'))
    // 작년 1월 1일을 걸치면 그 앞만
    expect(extra('revenue', range('2026-12-17', '2027-01-14'), '2027-01-15')).toEqual(both('2025-12-17', '2025-12-31'))
    // 앞 기간(2024-12-29 ~ 2025-06-30)이 이미 읽은 날은 뺀다
    expect(extra('revenue', range('2025-07-01', '2025-12-31'), TODAY)).toEqual(both('2024-07-01', '2024-12-28'))
  })

  it('AC-13502.4: 운영 탭은 c77이 이미 읽은 재작년 12월 날 숫자를 두 번 읽지 않는다', () => {
    expect(extra('ops', month('2026-12'), '2027-01-15')).toEqual(['admin_rows|sales_days|2025-12-01|2025-12-31'])
  })

  it('AC-13502.4: 작년 쪽 날을 빠짐없이 한 번씩만 읽고 함수 한도를 넘지 않는다(모든 탭 · 기간 · 날)', () => {
    for (const today of DAYS) {
      const yesterday = addDays(today, -1)
      for (const span of [...spansOn(today), range(yesterday, yesterday), range(addDays(today, -40), yesterday), range(addDays(today, -400), addDays(today, -36))]) {
        const { yoy } = comparePeriod(span, today)
        for (const tab of TABS) {
          const steps = comparePlan(tab, span, today, { yoy: true }).filter(dayStep)
          expect(new Set(steps.map((step) => step.id)).size, `${today} ${tab}`).toBe(steps.length)
          for (const kind of ['day_lite', 'sales_days']) {
            const read = kindIn(steps, kind)
            for (const step of read) expect(diffDays(step.from, step.to), step.id).toBeLessThan(kind === 'day_lite' ? 800 : 400)
            if (yoy === null) continue
            for (let day = yoy.from; day <= yoy.to && day < today; day = addDays(day, 9)) expect(read.filter((step) => step.from <= day && day <= step.to).length, `${today} ${tab} ${kind} ${day}`).toBe(1)
            expect(read.filter((step) => step.from <= yoy.to && yoy.to <= step.to).length, `${today} ${tab} ${kind} ${yoy.to}`).toBe(1)
          }
        }
      }
    }
  })
})

describe('AC-17604.1 달 하나면 작년 같은 날들 처방 줄도 읽는다(rx-pick-yoy)', () => {
  it('AC-17604.1: 진료·처방 탭에서 달 하나면 작년 같은 달 rx_codes를 더 읽고, 달 하나가 아니면 그대로다', () => {
    expect(rangesOf('rx', M11, 'rx_codes')).toContain('2025-11-01~2025-11-30')
    expect(rangesOf('rx', { kind: 'q30d' }, 'rx_codes')).toEqual(['2026-11-12~2026-12-11', '2026-10-13~2026-11-11'])
    expect(rangesOf('rx', { kind: 'q12m' }, 'rx_codes').some((range) => range.startsWith('2024'))).toBe(false)
    // 다른 탭은 읽지 않는다
    for (const tab of TABS.filter((one) => one !== 'rx')) expect(rangesOf(tab, M11, 'rx_codes'), tab).toEqual([])
  })

  it('AC-17604.1: 작년 같은 날들이 아직 안 읽는 날이면(옛 달) 그 날 줄(day_lite)도 읽고, 이미 읽는 날이면 더 읽지 않는다', () => {
    expect(rangesOf('rx', OLD, 'rx_codes')).toContain('2024-10-01~2024-10-31')
    expect(rangesOf('rx', OLD, 'day_lite').filter((range) => range.startsWith('2024-10'))).toEqual(['2024-10-01~2024-10-31'])
    // 2025-11은 작년 1월 1일 ~ 어제 읽기 안이다
    expect(rangesOf('rx', M11, 'day_lite').filter((range) => range.startsWith('2025-11'))).toEqual([])
    // 같은 읽기를 두 번 하지 않는다(작년과 견주기 yoy와 함께여도)
    for (const opts of [{}, { yoy: true }]) {
      const steps = comparePlan('rx', OLD, TODAY, opts).map((step) => step.id)
      expect(new Set(steps).size, JSON.stringify(opts)).toBe(steps.length)
    }
  })
})

describe('AC-17701.7 달 하나면 매출 탭 · 진료·처방 탭이 작년 같은 날들을 더 읽는다(stats-restore)', () => {
  it('AC-17701.7: 매출 탭은 작년 같은 날들 가운데 안 읽는 날만 sales_days로, 이미 읽는 날이면 더 읽지 않는다', () => {
    expect(rangesOf('revenue', OLD, 'sales_days')).toEqual(['2025-01-01~2025-12-31', '2026-01-01~2026-12-11', '2024-10-01~2024-10-31'])
    expect(rangesOf('revenue', M11, 'sales_days')).toEqual(['2025-01-01~2025-12-31', '2026-01-01~2026-12-11'])
    expect(rangesOf('revenue', month('2026-12'), 'sales_days', '2027-01-15')).toEqual(['2026-01-01~2026-12-31', '2027-01-01~2027-01-14', '2025-12-01~2025-12-31'])
    // 다른 탭은 그대로다
    expect(rangesOf('patients', OLD, 'sales_days')).toEqual(['2025-01-01~2025-12-31', '2026-01-01~2026-12-11'])
  })

  it('AC-17701.7: 진료·처방 탭은 작년 같은 날들 day_groups를 읽는다(옛 달도)', () => {
    expect(rangesOf('rx', OLD, 'day_groups')).toEqual(['2025-09-01~2025-10-31', '2024-10-01~2024-10-31'])
    const now = comparePeriod(month('2026-12'), TODAY)
    expect(rangesOf('rx', month('2026-12'), 'day_groups')).toEqual([`${now.prev!.from}~${now.range.to}`, `${now.yoy!.from}~${now.yoy!.to}`])
    expect(now.yoy!.from).toBe('2025-12-01')
    for (const tab of TABS.filter((one) => one !== 'rx')) expect(rangesOf(tab, M11, 'day_groups').some((range) => range.startsWith('2025-11')), tab).toBe(false)
  })

  it('AC-17701.7: 달 하나가 아니면 그대로다(묶음 줄은 두 기간만, 매출은 다른 탭과 같은 날)', () => {
    for (const today of DAYS) {
      for (const span of SIX.slice(1)) {
        const { range, prev } = comparePeriod(span, today)
        for (const step of kindIn(comparePlan('rx', span, today), 'day_groups')) expect(prev!.from <= step.from && step.to <= range.to, `${today} ${span.kind} ${step.id}`).toBe(true)
        expect(rangesOf('revenue', span, 'sales_days', today), `${today} ${span.kind}`).toEqual(rangesOf('patients', span, 'sales_days', today))
      }
    }
    expect(rangesOf('rx', { kind: 'q30d' }, 'day_groups')).toEqual(['2026-10-13~2026-12-11'])
  })

  it('AC-17701.7: 같은 읽기는 한 번만이고(작년과 견주기와 함께여도) 함수 한도를 넘지 않는다', () => {
    for (const today of DAYS) {
      for (const span of spansOn(today)) {
        for (const tab of ['revenue', 'rx'] as const) {
          for (const opts of [{}, { yoy: true }]) {
            const steps = comparePlan(tab, span, today, opts)
            expect(new Set(steps.map((step) => step.id)).size, `${today} ${tab}`).toBe(steps.length)
            for (const step of steps.filter(dayStep)) expect(diffDays(step.from, step.to), step.id).toBeLessThan(step.kind === 'day_lite' ? 800 : 400)
          }
        }
      }
    }
  })
})
