import { spanOf, ytdSpan } from '@/components/stats/board/sources'
import { yearAgoOf } from '@/components/stats/board/yearAgo'
import { addDays, addMonths, diffDays, monthOf, monthRange, weekStartOf } from '@/lib/analytics/dates'
import type { AdminRowKind } from '@/lib/storage/adminRows'
import type { CompareRowKind, SnapshotPartName } from '@/lib/storage/compareRows'
import type { DateRange } from '@/types/dates'
import type { SnapshotKey } from '@/types/snapshot'
import type { BoardTabId } from '@/types/statsBoard'
import { comparePeriod, compareRange, compareWant, goalMonth, type AnySpan } from './period'

// 의원 비교 '통계 나란히 보기' — 탭마다 읽을 것 목록(spec compare-all design.md §5). 순수 함수다(네트워크 없음).
// 읽기 하나 = 기억 열쇠 하나(id): 저장본은 '기간 열쇠 · 조각 하나', 나머지는 '함수 · 종류 · 날 범위'. 같은 뜻의 읽기는 탭 · 기간이 달라도 id가 같아야
// 이미 읽은 것을 다시 부르지 않는다 — 날짜를 안 보는 종류(설정 · 명단 · 목표)는 날 범위를 늘 오늘 하루로 둔다.
// 날 범위는 함수 한도(날 숫자 800일 · 나머지 400일)로 자르고, 달 줄(급여)은 달 중간에서 자르지 않는다(같은 달 줄이 두 번 오지 않게)

export type ReadStep =
  | { id: string; fn: 'admin_rows'; kind: AdminRowKind; from: string; to: string }
  | { id: string; fn: 'admin_uis_rows'; kind: 'clinic_emr'; from: string; to: string }
  | { id: string; fn: 'compare'; kind: CompareRowKind; from: string; to: string }
  | { id: string; fn: 'snapshot'; key: SnapshotKey | 'months'; part: SnapshotPartName }

const ROW_DAYS = 400
const LITE_DAYS = 800
const PAY_MONTHS = 12
const PRICE_MONTHS = 12
const CALENDAR_MONTHS = 12
const AD_MONTHS = 6
/** 72 평소와 다른 것: 이번 주(월~어제)와 앞 4주 */
const ALERT_WEEK_DAYS = 28

const earlier = (a: string, b: string) => (a <= b ? a : b)

const admin = (kind: AdminRowKind, { from, to }: DateRange): ReadStep => ({ id: `admin_rows|${kind}|${from}|${to}`, fn: 'admin_rows', kind, from, to })
const compare = (kind: CompareRowKind, { from, to }: DateRange): ReadStep => ({ id: `compare|${kind}|${from}|${to}`, fn: 'compare', kind, from, to })
const snapshot = (key: SnapshotKey | 'months', part: SnapshotPartName): ReadStep => ({ id: `snapshot|${key}|${part}`, fn: 'snapshot', key, part })

/** 날 범위를 함수 한도로 자른다. 첫날이 끝 날보다 뒤면 읽을 것이 없다 */
function chunks(range: DateRange, limit = ROW_DAYS): DateRange[] {
  const list: DateRange[] = []
  for (let from = range.from; from <= range.to; from = addDays(from, limit)) list.push({ from, to: earlier(range.to, addDays(from, limit - 1)) })
  return list
}

/** 달 줄은 열두 달씩(달 첫날 ~ 말일) */
function monthChunks(range: DateRange): DateRange[] {
  const last = monthOf(range.to)
  const list: DateRange[] = []
  for (let month = monthOf(range.from); month <= last; month = addMonths(month, PAY_MONTHS)) {
    list.push({ from: monthRange(month).from, to: monthRange(earlier(last, addMonths(month, PAY_MONTHS - 1))).to })
  }
  return list
}

/** 해마다 나눈 범위(날 매출은 줄이 커서 한 해씩) */
function yearChunks(range: DateRange): DateRange[] {
  const list: DateRange[] = []
  for (let from = range.from; from <= range.to; from = `${Number(from.slice(0, 4)) + 1}-01-01`) list.push({ from, to: earlier(range.to, `${from.slice(0, 4)}-12-31`) })
  return list
}

const monthsTo = (month: string, n: number, to: string): DateRange => ({ from: monthRange(addMonths(month, 1 - n)).from, to })

/** 처방 한 건 값 흐름(c9)이 보는 코드 매출 달: 매출 끝 날이 든 달까지 열두 달 */
const priceSpan = (lastDay: string) => monthsTo(monthOf(lastDay), PRICE_MONTHS, lastDay)

/** 예약: 이번 달을 넣은 열두 달의 첫날 ~ 오늘(통계 탭 예약 칸과 같은 범위) */
const calendarSpan = (today: string) => monthsTo(monthOf(today), CALENDAR_MONTHS, today)

function alertSpan(today: string): DateRange {
  const yesterday = addDays(today, -1)
  return { from: addDays(weekStartOf(yesterday), -ALERT_WEEK_DAYS), to: yesterday }
}

/** 해마다 같은 달(c77)이 견주는 작년 같은 달. 1월이면 재작년 12월이라 날 숫자 읽기(작년 1월 1일부터) 앞에 있다 → 그 달만 더 읽는다 */
function seasonBefore(today: string, read: DateRange, both: DateRange): DateRange[] {
  const month = monthRange(addMonths(monthOf(today), -13))
  const covered = read.from <= month.from || (both.from <= month.from && month.to <= both.to)
  return covered ? [] : [month]
}

/** range에서 이미 읽는 날들을 뺀 나머지(빈 범위는 세지 않는다) */
function unread(range: DateRange, read: readonly DateRange[]): DateRange[] {
  let left = [range]
  for (const done of read.filter(({ from, to }) => from <= to)) {
    left = left.flatMap((one) =>
      one.to < done.from || done.to < one.from
        ? [one]
        : [
            { from: one.from, to: addDays(done.from, -1) },
            { from: addDays(done.to, 1), to: one.to },
          ].filter(({ from, to }) => from <= to),
    )
  }
  return left
}

/**
 * 탭 하나 · 기간 하나에 의원 하나가 읽을 것(차례 = 의원 종류 먼저). 의사랑이면 stepsOf로 의사랑에 있는 것만 남긴다.
 * yoy = 작년 같은 때와 견줄 때(spec mediai-stats design.md 4절): 작년 쪽에서 아직 안 읽는 날의 날 숫자 · 매출을 더 읽는다.
 * 의원 비교 화면은 주지 않는다 — 1월 · 2월이나 옛 달이면 작년 쪽이 작년 1월 1일보다 앞이라, 안 읽으면 반쪽 숫자가 된다
 */
export function comparePlan(tab: BoardTabId, span: AnySpan, today: string, { yoy = false }: { yoy?: boolean } = {}): ReadStep[] {
  const period = comparePeriod(span, today)
  const { lastDay } = compareRange(span, today)
  const want = compareWant(span, today)
  const both = spanOf(period) // 앞 기간 첫날 ~ 고른 기간 끝
  const still: DateRange = { from: today, to: today } // 날짜를 안 보는 종류
  const base = ytdSpan(today) // 작년 1월 1일 ~ 어제
  // 고른 기간 · 앞 기간이 작년 1월 1일보다 앞이면 그 앞부분만
  const before: DateRange = { from: both.from, to: earlier(both.to, addDays(base.from, -1)) }
  const key = want.kind === 'key' ? want.key : null
  const ofKey = (...parts: SnapshotPartName[]) => (key === null ? [] : parts.map((part) => snapshot(key, part)))
  const groupDays = chunks(both).map((range) => compare('day_groups', range))
  const season = tab === 'ops' ? seasonBefore(today, base, both) : []
  const codeTotals = chunks({ from: period.range.from, to: lastDay }).map((range) => admin('sales_code_totals', range))
  const rxYear = yearAgoOf(period)
  // 달 하나면 3 · 42가 작년 같은 날들과도 견준다(stats-restore AC-17701.7) — 그 날들 매출(안 읽는 날만) · 묶음 줄
  const yearSales = rxYear === null ? [] : unread(rxYear, [base, before]).flatMap((range) => chunks(range)).map((range) => admin('sales_days', range))
  const yearGroups = rxYear === null ? [] : unread(rxYear, [both]).flatMap((range) => chunks(range)).map((range) => compare('day_groups', range))

  const common: ReadStep[] = [
    { id: `admin_uis_rows|clinic_emr|${today}|${today}`, fn: 'admin_uis_rows', kind: 'clinic_emr', ...still },
    admin('clinic_profiles', still),
    admin('stats_rx_groups', still),
    ...[...chunks(base, LITE_DAYS), ...chunks(before, LITE_DAYS)].map((range) => compare('day_lite', range)),
    ...[...yearChunks(base), ...chunks(before)].map((range) => admin('sales_days', range)),
    ...ofKey('bit'),
  ]

  const own = (): ReadStep[] => {
    switch (tab) {
      case 'summary': {
        const weeks = alertSpan(today)
        const inBoth = both.from <= weeks.from && weeks.to <= both.to
        return [
          ...ofKey('board:summary'),
          compare('group_goals', still),
          admin('stats_goals', monthRange(goalMonth(span, today))),
          ...groupDays,
          ...(inBoth ? [] : [compare('day_groups', weeks)]),
          compare('appt_days', weeks),
        ]
      }
      case 'revenue':
        return [
          ...ofKey('board:revenue'),
          ...yearSales,
          ...codeTotals,
          admin('sales_codes', priceSpan(lastDay)),
          admin('staff_members', still),
          ...monthChunks(both).map((range) => admin('staff_pay', range)),
          admin('staff_settings', still),
          compare('material_costs', still),
        ]
      case 'patients':
        return [
          ...ofKey('board:patients'),
          snapshot('all', 'wide'),
          admin('sunap_settings', still),
          // 통계 탭은 수납일지를 고른 기간만 읽는다 — 앞 기간을 넣으면 c23에 통계 탭에 없는 변화가 붙는다
          ...chunks(period.range).map((range) => admin('sunap_days', range)),
          compare('ad_costs', monthsTo(monthOf(today), AD_MONTHS, monthRange(monthOf(today)).to)),
        ]
      case 'retention':
        return [...ofKey('board:retention', 'board:names'), snapshot('months', 'board:retention'), snapshot('all', 'wide')]
      case 'rx':
        return [
          ...ofKey('board:rx'),
          snapshot('months', 'board:rx'),
          ...groupDays,
          ...yearGroups,
          // 달 하나면 43 처방 골라 보기가 작년 같은 날들과도 견준다 — 그 날들 처방 줄과, 아직 안 읽는 날 줄도 읽는다(rx-pick-yoy AC-17604.1)
          ...[period.range, ...(period.prev === null ? [] : [period.prev]), ...(rxYear === null ? [] : [rxYear])].flatMap((range) => chunks(range)).map((range) => compare('rx_codes', range)),
          ...(rxYear === null ? [] : unread(rxYear, [base, before]).flatMap((range) => chunks(range, LITE_DAYS)).map((range) => compare('day_lite', range))),
          compare('rx_picks', still),
          ...codeTotals,
        ]
      case 'people':
        return [
          ...ofKey('rx', 'board:people', 'board:names'),
          snapshot('months', 'board:people'),
          compare('doctor_goals', monthRange(monthOf(period.range.to))),
          admin('sunap_settings', still),
        ]
      case 'ops':
        return [
          ...ofKey('board:ops'),
          ...season.map((range) => compare('day_lite', range)),
          snapshot('months', 'board:ops'),
          compare('appt_days', calendarSpan(today)),
          admin('staff_members', still),
          compare('work_plans', still),
          ...chunks(both).flatMap((range) => [compare('work_changes', range), compare('work_leaves', range)]),
        ]
    }
  }
  const lastYear = yoy ? period.yoy : null
  const yearAgo: ReadStep[] =
    lastYear === null
      ? []
      : [
          ...unread(lastYear, [base, before, ...season]).flatMap((range) => chunks(range, LITE_DAYS)).map((range) => compare('day_lite', range)),
          ...unread(lastYear, [base, before]).flatMap((range) => chunks(range)).map((range) => admin('sales_days', range)),
        ]
  // 같은 읽기는 한 번만(작년과 견주기 yoy와 처방 줄 작년 쪽이 같은 날 줄을 고를 때)
  const seen = new Set<string>()
  return [...common, ...own(), ...yearAgo].filter((step) => {
    if (seen.has(step.id)) return false
    seen.add(step.id)
    return step.fn === 'snapshot' || diffDays(step.from, step.to) >= 0
  })
}

/** 의사랑 의원이 부르지 않는 줄 종류(날마다 처방 줄이 없다) */
const BIT_ONLY: readonly string[] = ['rx_codes', 'day_groups']
/** 의사랑 의원은 날마다 처방 금액이 없어 저장된 처방량(uis_periods)을 읽는 줄 종류 */
const CODE_SALES: readonly string[] = ['sales_code_totals', 'sales_codes']

const MONTH_KEYS = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12'] as const satisfies readonly SnapshotKey[]

/** 읽기 하나 → 의사랑 의원이 부를 것(specs/uis-helper AC-18119.6). 2년 저장본(wide)은 의사랑이 올리지 않는다 */
function uisStepsOf(step: ReadStep): ReadStep[] {
  if (step.fn === 'snapshot') {
    switch (step.part) {
      case 'wide':
        return []
      case 'board:patients': // 다음 예약 잡고 간 신환(c23)은 운영 조각의 의사랑 예약으로 센다
        return [step, snapshot(step.key, 'board:ops')]
      case 'board:revenue': // 처방량에는 건수가 없어 재료비(c16) · 달마다 한 건 값(c9)은 처방 조각의 내원 건으로 센다('months' 조각에는 처방마다 줄이 없다)
        return [step, snapshot(step.key, 'board:rx'), ...MONTH_KEYS.map((key) => snapshot(key, 'board:rx'))]
      default:
        return [step]
    }
  }
  if (BIT_ONLY.includes(step.kind)) return []
  return CODE_SALES.includes(step.kind) ? [admin('uis_periods', step)] : [step]
}

/** 의원 종류(clinic_emr)를 알고 난 뒤 부를 것: 의사랑이면 의사랑에 있는 것만 */
export function stepsOf(steps: readonly ReadStep[], emr: 'bit' | 'uisarang' | 'other'): ReadStep[] {
  return emr === 'uisarang' ? [...new Map(steps.flatMap(uisStepsOf).map((step) => [step.id, step])).values()] : [...steps]
}
