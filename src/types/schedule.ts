// 일정 탭 모양 (spec schedule design.md 3절). 날짜는 'YYYY-MM-DD', 시각은 0시부터 분(정수, 5분 단위)이다.
// 원장(팀장)이 적은 자기 업무 일정이고 환자 정보는 없다

/** 고를 수 있는 여섯 색(차례 = 오른쪽 칸 색 단추 차례). 모두 예약 색판 CAL_COLORS 안이라 토큰 --cal-*을 같이 쓴다 */
export const SCHEDULE_COLORS = ['peacock', 'sage', 'banana', 'tomato', 'grape', 'graphite'] as const
export type ScheduleColor = (typeof SCHEDULE_COLORS)[number]
export type ScheduleRepeat = 'none' | 'week' | 'month'
export type ScheduleView = 'day' | 'week' | 'month'

/** 표 schedule_events 한 줄(한 번짜리 일정 또는 반복 묶음 하나) */
export type ScheduleEvent = {
  id: string
  title: string
  startDay: string
  endDay: string
  allDay: boolean
  startMin: number | null
  endMin: number | null
  repeat: ScheduleRepeat
  /** 반복 끝(그날까지 듦). null = 끝없음 */
  repeatUntil: string | null
  /** 반복에서 뺀 회차 날 */
  skipDays: string[]
  color: ScheduleColor
  memo: string
}

/** 펼친 회차 하나. key = `${id}@${day}`, span = 날 수(하루면 1) */
export type Occurrence = { key: string; event: ScheduleEvent; day: string; endDay: string; span: number }

/** 오른쪽 칸 값. 하루 종일이어도 숨은 시각을 쥔다(체크를 끄면 되살림) */
export type Draft = {
  title: string
  startDay: string
  endDay: string
  allDay: boolean
  startMin: number
  endMin: number
  repeat: ScheduleRepeat
  color: ScheduleColor
  memo: string
}

/** 보내는 칸 아홉(넣기·고치기·schedule_change 새 값 같음) */
export type ScheduleFields = {
  title: string
  start_day: string
  end_day: string
  all_day: boolean
  start_min: number | null
  end_min: number | null
  repeat: ScheduleRepeat
  color: ScheduleColor
  memo: string
}

export type ChangeScope = 'one' | 'future'
