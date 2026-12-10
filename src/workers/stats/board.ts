import { BOARD_TOTALS_TABS, computeBoard, type BoardTotals } from '@/lib/analytics/board'
import { cleanStayCodes } from '@/lib/analytics/board/stays'
import { compareYmd, isYmd } from '@/lib/analytics/dates'
import { validateBoardTotals } from '@/lib/payload/board'
import type { DateRange } from '@/types/dates'
import type { StatsBoardRequest } from '@/types/stats'
import type { BitMemory } from './jobs'

// 통계 Worker 'board' 일 [환자 자료 구역](spec stats-board AC-10007.1·AC-10024.1, design.md §4). 남긴 메모리(BitMemory)의 도우미 답 그대로 ·
// 그 load가 실은 묶음 · 코드 이름 표 · 화면이 준 예약(여섯 칸) · 고른 처방 코드(볼 · 뺄, 대문자로 한 번 더 맞춤 — new-stay)로 computeBoard를 부르고,
// 탭마다 lib/payload/board 검사를 지난 합계만 돌려준다.
// 검사에 걸린 탭(차트번호 모양 글 · 날짜 줄 · 모양이 다름)은 그 탭만 null이다 — 환자 자료가 Worker 밖으로 나가지 않는다.
// 메모리를 바꾸지 않는다. rows는 불러온 범위 전체이고 기간은 range · prev로 준다(탭 셈이 그 기간을 고른다)

const NO_TABS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }

// 기간이 맞는 날짜이고 불러온 범위 안에 다 들어가는지(jobs.ts isInside와 같은 규칙 — jobs.ts가 이 파일을 불러 쓰므로 따로 둔다)
function isInside(range: DateRange, { from, to }: DateRange): boolean {
  if (!isYmd(from) || !isYmd(to)) return false
  return compareYmd(from, to) <= 0 && compareYmd(from, range.from) >= 0 && compareYmd(to, range.to) <= 0
}

/** 메모리 없음(불러오기 전) · v2 답(접수 줄 없음) · 기간이 불러온 범위 밖이면 null. 견줄 기간은 범위 안일 때만 */
export function boardJob(bit: BitMemory | null, ask: Pick<StatsBoardRequest, 'from' | 'to' | 'previous' | 'today' | 'appts' | 'stay'>): BoardTotals | null {
  if (bit === null || bit.extra === null) return null
  const range = { from: ask.from, to: ask.to }
  if (!isInside(bit.range, range)) return null
  const prev = ask.previous !== null && isInside(bit.range, ask.previous) ? { from: ask.previous.from, to: ask.previous.to } : null
  const totals = computeBoard({
    range,
    prev,
    today: ask.today,
    rows: bit.data,
    groups: bit.groups,
    codeNames: Object.fromEntries(bit.data.codes),
    appts: ask.appts,
    stay: cleanStayCodes(ask.stay),
  })
  // 탭 하나씩 검사한다(한 탭이 걸려도 다른 탭 카드는 그대로)
  const checked: BoardTotals = { ...NO_TABS }
  for (const tab of BOARD_TOTALS_TABS) {
    if (validateBoardTotals({ ...NO_TABS, [tab]: totals[tab] }) !== null) Object.assign(checked, { [tab]: totals[tab] })
  }
  return checked
}
