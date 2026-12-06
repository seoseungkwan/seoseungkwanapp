import { addDays, addMonthsToDay, compareYmd, diffDays } from '@/lib/analytics/dates'
import { layoutDay } from '@/lib/calendar/layout'
import type { BlockPlace } from '@/lib/calendar/shapes'
import type { Occurrence, ScheduleEvent } from '@/types/schedule'

// 일정 펼치기·자리 (spec schedule REQ-10102, design.md 4절 expand.ts). 순수 함수다 — React·supabase·저장·네트워크·console을 쓰지 않는다.
// 반복 묶음 하나(줄 하나)를 보는 기간의 회차로 펼친다. 매주 = 시작 날 + 7k, 매달 = 시작 날에서 k달(그달에 그 날이 없으면 말일,
// 늘 묶음 시작 날에서 세어 밀리지 않음 — SQL schedule_change의 make_interval과 같은 규칙). 날짜 글은 글자 차례가 곧 날짜 차례다

/** 주 안 자리. s·e = 주 첫날(0)부터 며칠째(0~6), cutLeft·cutRight = 주 밖으로 이어짐 */
export type LanePlace = { key: string; s: number; e: number; lane: number; cutLeft: boolean; cutRight: boolean }

/** 보는 기간(from~to, 둘 다 포함)과 하루라도 겹치는 회차. 일정 차례, 그 안에서 날 차례 */
export function occurrences(events: readonly ScheduleEvent[], from: string, to: string): Occurrence[] {
  const out: Occurrence[] = []
  for (const event of events) {
    const length = diffDays(event.startDay, event.endDay) // 하루면 0
    if (length < 0) continue
    // 이 날부터 시작한 회차라야 from까지 닿는다(앞에서 한 칸씩 돌지 않고 바로 센다)
    const first = compareYmd(event.startDay, addDays(from, -length)) >= 0 ? event.startDay : addDays(from, -length)
    for (const day of startDays(event, first, to)) {
      if (event.repeatUntil !== null && day > event.repeatUntil) break
      if (event.skipDays.includes(day)) continue
      out.push({ key: `${event.id}@${day}`, event, day, endDay: addDays(day, length), span: length + 1 })
    }
  }
  return out
}

/** first ≤ 회차 날 ≤ to인 회차 날, 이른 차례 */
function startDays(event: ScheduleEvent, first: string, to: string): string[] {
  const { startDay, repeat } = event
  const days: string[] = []
  if (repeat === 'none') {
    if (startDay >= first && startDay <= to) days.push(startDay)
  } else if (repeat === 'week') {
    for (let day = addDays(startDay, Math.ceil(diffDays(startDay, first) / 7) * 7); day <= to; day = addDays(day, 7)) days.push(day)
  } else {
    const months = (Number(first.slice(0, 4)) - Number(startDay.slice(0, 4))) * 12 + Number(first.slice(5, 7)) - Number(startDay.slice(5, 7))
    for (let k = Math.max(0, months); ; k++) {
      const day = addMonthsToDay(startDay, k)
      if (day > to) break
      if (day >= first) days.push(day)
    }
  }
  return days
}

/** 같은 날 차례: 하루 종일 → 긴 것(span) → 시작 날 이른 것 → 시작 시각 이른 것 → 제목(ko) → key */
export function byDay(a: Occurrence, b: Occurrence): number {
  return (
    Number(b.event.allDay) - Number(a.event.allDay) ||
    b.span - a.span ||
    compareYmd(a.day, b.day) ||
    (a.event.startMin ?? 0) - (b.event.startMin ?? 0) ||
    a.event.title.localeCompare(b.event.title, 'ko') ||
    (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  )
}

/** 한 주(weekStart 월요일부터 7일)와 겹치는 회차를 byDay 차례로 비어 있는 가장 낮은 줄에 놓는다(시안 weekRowHtml).
 * maxLanes가 있으면 그 줄부터는 placed에서 빼고 덮는 날마다 more에 센다 */
export function weekLanes(occ: readonly Occurrence[], weekStart: string, maxLanes?: number): { placed: LanePlace[]; more: number[] } {
  const weekEnd = addDays(weekStart, 6)
  const used: boolean[][] = Array.from({ length: 7 }, () => [])
  const placed: LanePlace[] = []
  const more = [0, 0, 0, 0, 0, 0, 0]
  for (const o of occ.filter((item) => item.day <= weekEnd && item.endDay >= weekStart).sort(byDay)) {
    const s = Math.max(0, diffDays(weekStart, o.day))
    const e = Math.min(6, diffDays(weekStart, o.endDay))
    const covered = Array.from({ length: e - s + 1 }, (_, i) => s + i)
    let lane = 0
    while (covered.some((d) => used[d][lane])) lane++
    for (const d of covered) used[d][lane] = true
    if (maxLanes !== undefined && lane >= maxLanes) {
      for (const d of covered) more[d] += 1
      continue
    }
    placed.push({ key: o.key, s, e, lane, cutLeft: o.day < weekStart, cutRight: o.endDay > weekEnd })
  }
  return { placed, more }
}

/** 그날을 덮는 회차, byDay 차례(+N개 더 판·일정 수) */
export function dayList(occ: readonly Occurrence[], day: string): Occurrence[] {
  return occ.filter((o) => o.day <= day && o.endDay >= day).sort(byDay)
}

/** 그날 시작하는 시간 일정만 옆으로 나란히(lib/calendar/layout의 layoutDay) */
export function timedPlaces(occ: readonly Occurrence[], day: string): Map<string, BlockPlace> {
  const blocks = occ.flatMap((o) => {
    const { allDay, startMin, endMin } = o.event
    if (allDay || o.day !== day || startMin === null || endMin === null) return []
    return [{ key: o.key, start: startMin, len: endMin - startMin }]
  })
  return layoutDay(blocks)
}
