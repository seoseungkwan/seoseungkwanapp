import { compareYmd, monthOf } from '@/lib/analytics/dates'
import type { UisRsv, UisRsvDay } from '@/lib/analytics/uisRsv'
import type { UisMergeFileIn } from '@/lib/parsers/uisarang/merge/batch'
import { hapbonOf, isRsvWhole, type MonthSaved } from '@/lib/uispull/blob'
import type { StatsUisStoreRequest, Ymd } from '@/types/uisMerge'
import type { UisMonthGaps } from '@/types/uisPull'
import { DoorError, type Door } from '../uispull/door'
import { dayOf, earlier, loadAhead, loadIndex, loadMonth } from '../uispull/store'

// 이 PC에 둔 달 자료 읽기(specs/uis-helper AC-18109.4) [환자 자료 구역]. 달 덩이 하나 = 합치기 엔진의 합본 하나라 지금 규칙이 그대로 맞는다:
// 달끼리는 날이 겹치지 않고, 손으로 넣은 원본 엑셀이 합본을 이긴다. 예약(지난 날 · 앞날)은 합본이 아니라 따로 준다(REQ-18119)

/** 달 덩이의 예약. 그 날이 지난 뒤에 받았는지는 새로 받은 날 표시(fresh)로, 표시가 없거나 합계만 있는 날은 만든 날로 안다 */
function putMonth(days: Map<Ymd, UisRsvDay>, { made, rsv, fresh }: MonthSaved) {
  const marked = fresh?.rsv === undefined ? null : new Set(fresh.rsv)
  const rows = new Map<Ymd, [string, boolean][]>()
  for (const [day, chart, visited] of rsv.rows) rows.set(day, [...(rows.get(day) ?? []), [chart, visited]])
  for (const [day, total, visited, blank] of rsv.days) {
    const list = rows.get(day) ?? []
    const whole = isRsvWhole({ total, blank, rows: list })
    const later = compareYmd(day, dayOf(made)) < 0
    days.set(day, { total, visited, rows: whole ? list : null, settled: whole && marked !== null ? marked.has(day) : later })
  }
}

/** 고른 기간이 걸친 달(span null이면 가진 달 모두)을 합본으로. 하나라도 못 읽으면 던진다 — 빠진 달을 0으로 보이지 않게 */
export async function readUisStore(door: Door | null, span: StatsUisStoreRequest['span']): Promise<{ files: UisMergeFileIn[]; rsv: UisRsv; gaps: UisMonthGaps[] }> {
  if (door === null) throw new DoorError('E-BRIDGE-DISCONNECTED')
  const index = await loadIndex(door)
  const months = Object.keys(index?.months ?? {})
    .filter((month) => span === null || (monthOf(span.from) <= month && month <= monthOf(span.to)))
    .sort()
  const files: UisMergeFileIn[] = []
  const gaps: UisMonthGaps[] = []
  const days = new Map<Ymd, UisRsvDay>()
  let since: Ymd | null = null
  for (const month of months) {
    const saved = await loadMonth(door, month)
    if (saved === null) throw new DoorError('E-UIS-STORE')
    const read = hapbonOf(saved)
    if (read !== null) files.push({ status: 'read', read })
    putMonth(days, saved)
    gaps.push({ month, rx: saved.gaps.rx, sheets: saved.gaps.sheets })
    since = earlier(since, dayOf(saved.made))
  }
  const blob = await loadAhead(door)
  if (blob === null) return { files, gaps, rsv: { days, ahead: null, since: index?.since ?? since } }
  const on = dayOf(blob.at)
  const ahead = { on, to: blob.span.to, rows: blob.rows.map(([day, chart]): [Ymd, string] => [day, chart]) }
  // 처음 불러온 날(AC-18119.3): 목록에 적힌 날, 안 적힌 옛 자료면 가진 덩이를 만든 날로 짐작한다
  return { files, gaps, rsv: { days, ahead, since: index?.since ?? earlier(since, on) } }
}
