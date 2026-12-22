import { BOARD_TOTALS_TABS, computeBoard, type BoardTotals } from '@/lib/analytics/board'
import { cleanStayCodes } from '@/lib/analytics/board/stays'
import type { BoardAppt } from '@/lib/analytics/board/input'
import { addDays, compareYmd, isYmd } from '@/lib/analytics/dates'
import { countNext, countRsvMonths, knowsAll, type UisRsvView } from '@/lib/analytics/uisRsv'
import { validateBoardTotals } from '@/lib/payload/board'
import type { DateRange } from '@/types/dates'
import type { StatsBoardRequest } from '@/types/stats'
import type { BitMemory } from './jobs'

// 통계 Worker 'board' 일 [환자 자료 구역](spec stats-board AC-10007.1·AC-10024.1, design.md §4). 남긴 메모리(BitMemory)의 도우미 답 그대로 ·
// 그 load가 실은 묶음 · 코드 이름 표 · 화면이 준 예약(여섯 칸) · 고른 처방 코드(볼 · 뺄, 대문자로 한 번 더 맞춤 — new-stay)로 computeBoard를 부르고,
// 탭마다 lib/payload/board 검사를 지난 합계만 돌려준다.
// 검사에 걸린 탭(차트번호 모양 글 · 날짜 줄 · 모양이 다름)은 그 탭만 null이다 — 환자 자료가 Worker 밖으로 나가지 않는다.
// 이 PC에 둔 의사랑 예약이 있으면(bit.rsv, specs/uis-helper REQ-18119) 화면이 준 예약은 쓰지 않고 그것으로만 센다 — 둘을 더하지 않는다.
// 메모리를 바꾸지 않는다. rows는 불러온 범위 전체이고 기간은 range · prev로 준다(탭 셈이 그 기간을 고른다)

const NO_TABS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }

// 기간이 맞는 날짜이고 불러온 범위 안에 다 들어가는지(jobs.ts isInside와 같은 규칙 — jobs.ts가 이 파일을 불러 쓰므로 따로 둔다)
function isInside(range: DateRange, { from, to }: DateRange): boolean {
  if (!isYmd(from) || !isYmd(to)) return false
  return compareYmd(from, to) <= 0 && compareYmd(from, range.from) >= 0 && compareYmd(to, range.to) <= 0
}

const within = (day: string, { from, to }: DateRange) => compareYmd(from, day) <= 0 && compareYmd(day, to) <= 0
const dashed = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`

/** 기간마다 어제까지의 예약을 다 알 때만 그 기간 예약을 준다(덜 아는 기간을 적게 세지 않는다 — 그 카드는 까닭 글) */
function uisAppts(view: UisRsvView, spans: readonly (DateRange | null)[], today: string): BoardAppt[] {
  const yesterday = addDays(today, -1)
  const whole = spans.filter((span) => span !== null && knowsAll(view, { from: span.from, to: compareYmd(span.to, yesterday) <= 0 ? span.to : yesterday }))
  return view.appts.filter(({ day }) => whole.some((span) => span !== null && within(day, span)))
}

/** 메모리 없음(불러오기 전) · v2 답(접수 줄 없음) · 기간이 불러온 범위 밖이면 null. 견줄 기간은 범위 안일 때만 */
export function boardJob(bit: BitMemory | null, ask: Pick<StatsBoardRequest, 'from' | 'to' | 'previous' | 'today' | 'appts' | 'stay'>): BoardTotals | null {
  if (bit === null || bit.extra === null) return null
  const range = { from: ask.from, to: ask.to }
  if (!isInside(bit.range, range)) return null
  const prev = ask.previous !== null && isInside(bit.range, ask.previous) ? { from: ask.previous.from, to: ask.previous.to } : null
  const rsv = bit.rsv ?? null
  const board = computeBoard({
    range,
    prev,
    today: ask.today,
    rows: bit.data,
    groups: bit.groups,
    codeNames: Object.fromEntries(bit.data.codes),
    appts: rsv === null ? ask.appts : uisAppts(rsv, [range, prev], ask.today),
    stay: cleanStayCodes(ask.stay),
  })
  const newOnes = () => bit.data.patientDays.map(([chart, day, , , , newMark = 0]) => ({ chart, day: dashed(day), isNew: newMark > 0 }))
  const totals: BoardTotals =
    rsv === null || board.ops === null ? board : { ...board, ops: { ...board.ops, uisRsv: { months: countRsvMonths(rsv, ask.today), next: countNext(rsv, newOnes(), range) } } }
  // 탭 하나씩 검사한다(한 탭이 걸려도 다른 탭 카드는 그대로)
  const checked: BoardTotals = { ...NO_TABS }
  for (const tab of BOARD_TOTALS_TABS) {
    if (validateBoardTotals({ ...NO_TABS, [tab]: totals[tab] }) !== null) Object.assign(checked, { [tab]: totals[tab] })
  }
  return checked
}
