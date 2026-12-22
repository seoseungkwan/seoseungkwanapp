import { addDays, compareYmd, eachDay } from '@/lib/analytics/dates'
import type { Contact } from '@/lib/parsers/uisarang/contacts'
import { readPullRsvDays, readPullRsvRows, type RsvRow } from '@/lib/parsers/uisarang/pull'
import { isRsvWhole, type MonthRsv } from '@/lib/uispull/blob'
import { RSV_DAILY_DAYS } from '@/lib/uispull/plan'
import type { DateRange } from '@/types/dates'
import type { Ymd } from '@/types/uisMerge'
import type { Meter } from './meter'
import type { Session, SheetArgs } from './session'

// 예약환자통계 받기(specs/uis-helper AC-18108.7) [환자 자료 구역]. 못 받아도 불러오기는 끝까지 간다:
// 못 받은 날은 답에 없고, 날 합계만 맞고 줄이 안 맞는 날은 rows가 null이다

/** 줄 수(차트번호 없는 줄까지)가 위쪽 예약건수와 같은 날만 줄을 쓴다. 차트번호 없는 줄은 명단에서만 빠진다 */
const linesOf = (day: Ymd, total: number, lower: { rows: readonly RsvRow[]; blank: Record<Ymd, number> } | null): Pick<MonthRsv, 'rows' | 'blank'> => {
  const own = (lower?.rows ?? []).filter((row) => row.day === day)
  const blank = lower?.blank[day] ?? 0
  if (!isRsvWhole({ total, blank, rows: own })) return { rows: null }
  return { rows: own.map(({ chart, visited }) => [chart, visited]), ...(blank === 0 ? {} : { blank }) }
}

export async function pullRsv(
  { session, meter, today, contacts }: { session: Session; meter: Meter; today: Ymd; contacts: (contacts: readonly Contact[]) => void },
  piece: DateRange,
): Promise<Map<Ymd, MonthRsv>> {
  const days = new Map<Ymd, MonthRsv>()

  async function take(span: DateRange) {
    const args = (grid: SheetArgs['grid']): SheetArgs => ({ report: 'rsv', grid, ...span })
    const upper = (await session.sheet(args('upper'), (bytes) => readPullRsvDays(bytes, span))).value
    meter.tick('rsv')
    if (upper === null) return meter.tick('rsv')
    const lower = (await session.sheet(args('lower'), (bytes) => readPullRsvRows(bytes, span))).value
    meter.tick('rsv')
    if (lower !== null) contacts(lower.contacts)
    for (const { day, total, visited } of upper) days.set(day, { total, visited, ...linesOf(day, total, lower) })
  }

  await take(piece)
  if (piece.from === piece.to) return days
  const last = addDays(today, RSV_DAILY_DAYS - 1)
  const near = eachDay(piece).filter((day) => compareYmd(today, day) <= 0 && compareYmd(day, last) <= 0 && (days.get(day)?.rows ?? null) === null)
  for (const day of near) {
    if (days.get(day)?.total === 0) continue
    await take({ from: day, to: day })
  }
  return days
}
