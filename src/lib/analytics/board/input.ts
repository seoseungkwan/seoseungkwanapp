import { compareYmd } from '@/lib/analytics/dates'
import type { RxGroupDef } from '@/types/analysis'
import type { DateRange } from '@/types/dates'
import type { StatsRowsData } from '@/workers/stats/helperData'
import type { StayCodes } from './stays'

// 통계 카드 새 합계 셈의 입력(spec stats-board design.md §3, 환자 자료 구역). Worker 'board' 일이 이미 받은 도우미 답(그 기간)과
// 화면이 넘긴 처방 묶음 · 코드 이름 · 예약 탭 예약으로 만든다. 이 모양은 Worker 안에서만 쓴다(차트번호가 있다)

/**
 * 예약 한 건(예약 탭 또는 의사랑 예약환자통계). day · made = 'YYYY-MM-DD', staff = 시행자 id, kind = 예약 종류 id, made = 예약을 만든 날(모르면 null).
 * open = 예약은 있는데 왔는지 아직 모름(의사랑에서 그 날이 지나기 전에 받음) — 예약하고 온 비율에만 센다
 */
export type BoardAppt = {
  chart: string
  day: string
  staff: string | null
  kind: string | null
  state: 'came' | 'noshow' | 'cancel' | 'change' | 'open'
  made: string | null
}

export type BoardComputeInput = {
  range: DateRange
  prev: DateRange | null
  today: string
  rows: StatsRowsData // helperData가 받은 답(v3~v8). v7 · v8 열쇠는 extra 아래 optional
  groups: readonly RxGroupDef[]
  codeNames: Record<string, string>
  appts: readonly BoardAppt[]
  // 환자가 머문 시간 카드의 볼 · 뺄 처방 코드(병원 설정, new-stay AC-10903.2). 없으면 빈 코드(모든 내원)
  stay?: StayCodes
  /**
   * 아는 날 덩어리(자료 불러오기로 받은 의사랑, specs/uis-helper AC-18113.2). 없으면(비트 · 손으로 넣은 엑셀) rows의 기간 하나다.
   * rows는 보는 기간이 든 덩어리까지만 자른 것이고(from · to = 그 덩어리), 견줄 기간은 다른 덩어리에 있을 수 있어 그 앞 줄도 들어 있다
   */
  held?: readonly DateRange[]
}

/** 그 기간이 다 드는 아는 날 덩어리. 없으면 null */
export function knownRun({ rows, held }: Pick<BoardComputeInput, 'rows' | 'held'>, { from, to }: DateRange): DateRange | null {
  const runs = held ?? [{ from: rows.from, to: rows.to }]
  return runs.find((run) => compareYmd(run.from, from) <= 0 && compareYmd(to, run.to) <= 0) ?? null
}
