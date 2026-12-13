import { addDays, monthOf } from '@/lib/analytics/dates'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import type { ClinicInput, DayRow, MonthBoard } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import type { Why } from './forecast'
import { oneText, wonShort } from './metrics'
import { expectedOpen, isOpenRow } from './period'

// 원장님 휴진이 매출과 내원에 준 영향(spec consulting REQ-13221, design.md §15).
// 하루 종일 쉰 날마다 같은 요일 앞뒤 4주의 보통 날(아무 원장님도 쉬지 않은 날) 평균과 짝지어 견준다. 쉰 날이 2일이 안 되면 세지 않는다.
// 날마다의 원장님별 내원은 저장되지 않아서, 다른 원장님이 대신 본 환자는 달 저장본의 하루 평균으로 어림한다(추정)

/** off = 쉰 날 하루 평균, normal = 보통 날 하루 평균, gap = off − normal(줄었으면 음수), rate = % */
export type AbsenceGap = { off: number; normal: number; gap: number; rate: number | null }
/** usual = 그 원장님이 보통 하루 보는 환자, n = 그 가운데 다른 원장님이 본 것으로 어림한 환자 */
export type AbsenceCover = { usual: number; n: number; basis: 'estimate'; text: string }
export type AbsenceEffect = {
  days: number // 견준 쉰 날
  closedDays: number // 그 가운데 의원도 문을 닫은 날(0으로 셈)
  few: boolean // 5일이 안 됨 — 참고만
  visits: AbsenceGap | null
  fresh: AbsenceGap | null
  revenue: AbsenceGap | null
  total: { visits: number | null; revenue: number | null } // 쉰 날을 모두 더한 차이
  covered: AbsenceCover | Why
  text: string
}
/** 빠진 날 수: half 반차 · shared 다른 원장님과 함께 쉼 · unknown 숫자가 안 들어옴 · noNormal 견줄 보통 날이 모자람 */
export type AbsenceSkipped = { half: number; shared: number; unknown: number; noNormal: number }
export type AbsenceRow = { doctorId: string; name: string; skipped: AbsenceSkipped; effect: AbsenceEffect | Why }
/** all = 어느 원장님이든 하루 종일 쉰 날 모두 */
export type Absence = { rows: AbsenceRow[]; all: AbsenceEffect | Why; checks: string[]; caveats: string[] }

const MIN_DAYS = 2
const ENOUGH = 5
const MIN_NORMAL = 2
const WEEKS = [-4, -3, -2, -1, 1, 2, 3, 4]
const KEYS = ['visits', 'fresh', 'revenue'] as const
type Key = (typeof KEYS)[number]
type Pair = { day: string; closed: boolean } & Record<Key, { off: number; normal: number } | null>

const CHECKS = ['쉬는 날을 미리 알리고, 그날 예약하신 분께 다른 날을 안내했는지 확인해 봐요', '쉬는 날 오신 분을 다른 원장님이 보실 수 있는지, 접수대에서 어떻게 안내하는지 함께 봐요']
const CAVEATS = [
  '쉰 날 못 오신 분이 앞뒤 날에 오셨을 수 있어서 실제 영향은 이보다 작을 수 있어요',
  '하루 종일 쉰 날만 세고 반차는 뺐어요. 5일이 안 되면 참고만 해요',
  '다른 원장님이 본 환자는 달마다의 하루 평균으로 어림한 값이에요',
]

const mean = (values: readonly number[]) => values.reduce((s, v) => s + v, 0) / values.length
/** 예약 탭의 이름과 저장본의 이름을 잇는다('김가나 원장님' = '김가나') */
const plain = (name: string) => name.replace(/\s+/g, '').replace(/(?:대표)?원장님?$|선생님$/, '')

function pairOf(input: ClinicInput, rows: ReadonlyMap<string, DayRow>, away: ReadonlySet<string>, day: string): Pair | 'unknown' | 'noNormal' {
  const row = rows.get(day)
  const open = row !== undefined && isOpenRow(row)
  // 불러온 기간 안인데 줄이 없거나 휴진일로 적혀 있으면 의원이 문을 닫은 날이다
  const closed = !open && (input.facts?.closedDates.includes(day) === true || input.series.covers.some((c) => c.from <= day && day <= c.to))
  if ((!open && !closed) || row?.partial) return 'unknown'
  const near = WEEKS.flatMap((w) => {
    const other = rows.get(addDays(day, w * 7))
    return other && isOpenRow(other) && !other.partial && !away.has(other.day) ? [other] : []
  })
  if (near.length < MIN_NORMAL) return 'noNormal'
  const both = (key: Key) => {
    const normal = near.flatMap((r) => r[key] ?? [])
    const off = closed ? 0 : (row?.[key] ?? null)
    return off === null || normal.length < MIN_NORMAL ? null : { off, normal: mean(normal) }
  }
  return { day, closed, visits: both('visits'), fresh: both('fresh'), revenue: both('revenue') }
}

function gapOf(pairs: readonly Pair[], key: Key): { gap: AbsenceGap; sum: number } | null {
  const known = pairs.flatMap((p) => p[key] ?? [])
  if (known.length < MIN_DAYS) return null
  const tidy = (n: number) => (key === 'revenue' ? Math.trunc(n) : n)
  const [off, normal] = [mean(known.map((k) => k.off)), mean(known.map((k) => k.normal))]
  return {
    gap: { off: tidy(off), normal: tidy(normal), gap: tidy(off - normal), rate: normal > 0 ? ((off - normal) / normal) * 100 : null },
    sum: Math.trunc(known.reduce((s, k) => s + k.off - k.normal, 0)),
  }
}

/** 그 원장님이 보통 하루 보는 환자에서 실제로 줄어든 내원을 빼면 다른 원장님이 본 몫이다. name이 null이면 모든 원장님 줄 */
function coverOf(months: readonly MonthBoard[], name: string | null, pairs: readonly Pair[], visits: AbsenceGap | null): AbsenceCover | Why {
  if (name === null) return { why: '여러 원장님이 쉰 날을 모은 줄이라 누가 대신 봤는지 나누지 않아요' }
  const near = new Set(pairs.map((p) => monthOf(p.day)))
  const boards = months.some((m) => near.has(m.month)) ? months.filter((m) => near.has(m.month)) : months
  const seen = boards.flatMap((m) => m.doctors.filter((d) => d.name !== NO_DOCTOR && d.days > 0))
  if (seen.length === 0) return { why: '원장님별 달 저장본이 없어서 다른 원장님이 본 환자를 어림할 수 없어요' }
  const mine = seen.filter((d) => plain(d.name) === plain(name))
  if (mine.length === 0) return { why: '달 저장본에서 이 원장님 이름을 찾지 못해서 어림할 수 없어요' }
  if (mine.length === seen.length) return { why: '원장님이 한 분이라 대신 보실 분이 없어요' }
  if (visits === null) return { why: '쉰 날 내원을 몰라서 어림할 수 없어요' }
  const usual = mine.reduce((s, d) => s + d.visits, 0) / mine.reduce((s, d) => s + d.days, 0)
  const n = Math.max(0, Math.min(usual, usual + visits.gap))
  return { usual, n, basis: 'estimate', text: `보통 하루 ${oneText(usual)}명을 보시는데, 쉰 날에는 그 가운데 ${oneText(n)}명쯤을 다른 원장님이 보신 것으로 보여요` }
}

/** '내원은 하루 35명 적었고, 매출은 하루 200만 원 적었어요' */
function gapText(visits: AbsenceGap | undefined, revenue: AbsenceGap | undefined): string {
  const word = (gap: number) => (gap < 0 ? '적었' : '많았')
  const parts = [
    ...(visits ? [{ text: `내원은 하루 ${oneText(Math.abs(visits.gap))}명`, word: word(visits.gap) }] : []),
    ...(revenue ? [{ text: `매출은 하루 ${wonShort(Math.abs(revenue.gap))}`, word: word(revenue.gap) }] : []),
  ]
  return parts.map((p, i) => `${p.text} ${p.word}${i === parts.length - 1 ? '어요' : '고'}`).join(', ')
}

function effectOf(input: ClinicInput, name: string | null, pairs: readonly Pair[], none: string): AbsenceEffect | Why {
  if (pairs.length === 0) return { why: none }
  if (pairs.length < MIN_DAYS) return { why: `견줄 수 있는 쉰 날이 ${pairs.length}일뿐이라 세지 않아요. ${MIN_DAYS}일부터 보여 드려요` }
  const [visits, fresh, revenue] = KEYS.map((key) => gapOf(pairs, key))
  if (visits === null && revenue === null) return { why: '쉰 날의 내원과 매출을 몰라서 견줄 수 없어요' }
  return {
    days: pairs.length,
    closedDays: pairs.filter((p) => p.closed).length,
    few: pairs.length < ENOUGH,
    visits: visits?.gap ?? null,
    fresh: fresh?.gap ?? null,
    revenue: revenue?.gap ?? null,
    total: { visits: visits?.sum ?? null, revenue: revenue?.sum ?? null },
    covered: coverOf(input.months, name, pairs, visits?.gap ?? null),
    text: `쉰 날 ${pairs.length}일은 같은 요일 보통 날보다 ${gapText(visits?.gap, revenue?.gap)}`,
  }
}

/** range를 안 주면 읽은 기간 전체의 휴무를 본다(견줄 보통 날은 range 밖 4주까지 쓴다) */
export function absenceOf(input: ClinicInput, range: DateRange = { from: input.series.from, to: input.series.to }): Absence | Why {
  const { facts } = input
  if (!facts) return { why: '의원 정보를 읽지 못해서 원장님 휴무를 알 수 없어요' }
  // 공휴일과 원래 진료가 없는 요일에 적힌 휴무는 쉰 영향이 아니다
  const usual = { hours: facts.hours, closedDates: [] }
  const offs = facts.offs.filter((o) => o.day >= range.from && o.day <= range.to && o.day < input.today && expectedOpen(o.day, usual))
  if (offs.length === 0) return { why: '이 기간에 예약 탭에 적힌 원장님 휴무가 없어요' }
  const rows = new Map(input.series.days.map((r) => [r.day, r]))
  const away = new Set(facts.offs.map((o) => o.day))
  const pairs = new Map([...new Set(offs.map((o) => o.day))].sort().map((day) => [day, pairOf(input, rows, away, day)]))
  const usable = (days: readonly string[]) =>
    days.flatMap((day) => {
      const pair = pairs.get(day)
      return typeof pair === 'object' ? [pair] : []
    })
  /** 그 원장님이 쉰 날. 같은 날 오전과 오후를 따로 적었으면 하루 종일이다 */
  const daysOf = (id: string) => {
    const mine = offs.filter((o) => o.doctorId === id)
    const days = [...pairs.keys()].filter((day) => mine.some((o) => o.day === day))
    const has = (day: string, part: 'am' | 'pm' | null) => mine.some((o) => o.day === day && o.part === part)
    return { days, full: days.filter((day) => has(day, null) || (has(day, 'am') && has(day, 'pm'))) }
  }

  const ids = [...new Set(offs.map((o) => o.doctorId))]
  const out = ids.map((id): AbsenceRow => {
    const name = facts.doctors.find((d) => d.id === id)?.name ?? '이름을 모르는 원장님'
    const { days, full } = daysOf(id)
    const alone = full.filter((day) => !offs.some((o) => o.day === day && o.doctorId !== id))
    const countOf = (kind: 'unknown' | 'noNormal') => alone.filter((day) => pairs.get(day) === kind).length
    const skipped = { half: days.length - full.length, shared: full.length - alone.length, unknown: countOf('unknown'), noNormal: countOf('noNormal') }
    const none = () => {
      if (full.length === 0) return '반차만 있어서 하루 영향은 세지 않았어요'
      if (alone.length === 0) return '다른 원장님과 함께 쉰 날뿐이라 따로 셀 수 없어요'
      return skipped.noNormal > 0 ? '앞뒤 4주에 견줄 보통 날이 모자라요' : '쉰 날의 숫자가 아직 안 들어와서 견줄 수 없어요'
    }
    return { doctorId: id, name, skipped, effect: effectOf(input, name, usable(alone), none()) }
  })
  const whole = new Set(ids.flatMap((id) => daysOf(id).full))
  const sizeOf = ({ effect }: AbsenceRow) => ('why' in effect ? 0 : effect.days)
  return {
    rows: out.sort((a, b) => sizeOf(b) - sizeOf(a)),
    all: effectOf(input, null, usable([...whole]), '하루 종일 쉰 날 가운데 견줄 수 있는 날이 없어요'),
    checks: CHECKS,
    caveats: CAVEATS,
  }
}
