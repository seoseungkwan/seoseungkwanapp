import type { Occurrence, ScheduleColor, ScheduleEvent, ScheduleRepeat } from '@/types/schedule'

// 일정 탭 시험이 같이 쓰는 지어낸 팀장 업무 일정(spec schedule design.md 4절 '시험 자료').
// 승인 시안 docs/mockups/schedule/index.html의 BASE 스물여섯 그대로다 — 제목·메모는 모두 지어낸 것이고 환자 이름·차트번호는 없다.
// 오늘은 시안과 같은 2026-12-07 (월) 10:40(한국 시각). Phase 2·3 시험도 이 파일을 읽는다(고치지 않음)

export const TODAY = '2026-12-07'
/** 한국 시각 10:40 = 0시부터 640분 */
export const NOW_MIN = 10 * 60 + 40
/** 한국 2026-12-07 10:40 = UTC 01:40 */
export const NOW = new Date('2026-12-07T01:40:00Z')

const toMin = (text: string) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5))

/** 시안 E(…)와 같은 차례: 시작 시각 null = 하루 종일. 끝 날 null = 시작 날. 반복 끝·뺀 날은 비어 있다 */
export function ev(
  id: string,
  title: string,
  startDay: string,
  endDay: string | null,
  from: string | null,
  to: string | null,
  repeat: ScheduleRepeat,
  color: ScheduleColor,
  memo: string,
): ScheduleEvent {
  return {
    id,
    title,
    startDay,
    endDay: endDay ?? startDay,
    allDay: from === null,
    startMin: from === null ? null : toMin(from),
    endMin: to === null ? null : toMin(to),
    repeat,
    repeatUntil: null,
    skipDays: [],
    color,
    memo,
  }
}

export const EVENTS: readonly ScheduleEvent[] = [
  ev('e1', '주간 회의', '2026-11-30', null, '09:00', '09:30', 'week', 'peacock', '지난주 할 일 확인, 이번 주 예약 수 보기'),
  ev('e2', '새 직원 첫 출근 안내', '2026-12-01', null, '11:00', '12:00', 'none', 'grape', '사물함 열쇠, 근무표 전하기'),
  ev('e3', '물품 점검', '2026-12-03', null, '14:00', '15:00', 'month', 'sage', '주사기·거즈·소독약 남은 양 보기'),
  ev('e4', '보험사 담당자 통화', '2026-12-04', null, '15:00', '15:30', 'none', 'graphite', ''),
  ev('e5', '직원 연말정산 서류 받기', '2026-12-07', '2026-12-09', null, null, 'none', 'banana', '부양가족 서류는 9일까지'),
  ev('e6', '청구 점검 돌리기', '2026-12-07', null, '10:30', '11:30', 'none', 'peacock', '11월 진료분 마지막 점검'),
  ev('e7', '세무사 통화', '2026-12-07', null, '16:00', '16:30', 'none', 'graphite', '12월 부가세 자료 물어보기'),
  ev('e8', '의료기기 업체 미팅', '2026-12-08', null, '15:00', '16:00', 'none', 'grape', '충격파 기계 소모품 값 비교'),
  ev('e9', '택배 반품 접수', '2026-12-08', null, '15:30', '16:00', 'none', 'graphite', ''),
  ev('e10', '물리치료실 직원 면담', '2026-12-09', null, '11:00', '11:30', 'none', 'grape', ''),
  ev('e11', '청구 마감', '2026-12-10', null, null, null, 'month', 'tomato', '심평원 청구 보내기 마지막 날'),
  ev('e12', '원장님께 주간 보고', '2026-12-10', null, '14:00', '14:30', 'none', 'peacock', ''),
  ev('e13', '소방 점검 입회', '2026-12-11', null, '10:00', '11:00', 'none', 'sage', ''),
  ev('e14', '주간 매출 확인', '2026-12-12', null, '12:30', '13:00', 'none', 'peacock', ''),
  ev('e15', '물품 발주', '2026-12-14', null, '10:00', '10:30', 'none', 'sage', ''),
  ev('e16', '데스크 직원 면담', '2026-12-14', null, '11:00', '11:30', 'none', 'grape', ''),
  ev('e17', '인테리어 업체 미팅', '2026-12-14', null, '14:00', '15:00', 'none', 'grape', '대기실 의자 바꾸기 견적'),
  ev('e18', '세무사 통화', '2026-12-14', null, '16:00', '16:30', 'none', 'graphite', ''),
  ev('e19', '직원 건강검진 예약', '2026-12-16', null, '13:30', '14:00', 'none', 'banana', ''),
  ev('e20', '직원 송년회', '2026-12-18', null, '19:00', '21:00', 'none', 'grape', '식당 예약 확인'),
  ev('e21', '연말 재고 세기', '2026-12-23', null, '10:00', '11:00', 'none', 'sage', ''),
  ev('e22', '단축 진료 안내문 붙이기', '2026-12-24', null, '09:00', '09:30', 'none', 'banana', ''),
  ev('e23', '성탄절 휴진', '2026-12-25', null, null, null, 'none', 'graphite', ''),
  ev('e24', '연말 결산', '2026-12-28', '2026-12-31', null, null, 'none', 'graphite', '매출·지출 정리, 세무사에게 보낼 자료 모으기'),
  ev('e25', '세무사 미팅', '2026-12-31', null, '15:00', '16:00', 'none', 'graphite', ''),
  ev('e26', '신정 휴진', '2027-01-01', null, null, null, 'none', 'graphite', ''),
]

/** id로 시안 일정 하나 */
export function eventById(id: string): ScheduleEvent {
  const found = EVENTS.find((event) => event.id === id)
  if (!found) throw new Error(`시험 자료에 없는 일정: ${id}`)
  return found
}

/** 일정 하나의 그날 회차(펼치기 함수 없이 손으로 만든다 — 회차 날이 맞는지는 부르는 쪽 몫) */
export function occOf(event: ScheduleEvent, day: string = event.startDay): Occurrence {
  const span = Math.round((Date.parse(`${event.endDay}T00:00:00Z`) - Date.parse(`${event.startDay}T00:00:00Z`)) / 86_400_000) + 1
  const endDay = new Date(Date.parse(`${day}T00:00:00Z`) + (span - 1) * 86_400_000).toISOString().slice(0, 10)
  return { key: `${event.id}@${day}`, event, day, endDay, span }
}

/** DB 줄 모양(schedule_events 칸 이름) — 저장 함수 시험의 가짜 답 */
export function rowOf(event: ScheduleEvent): Record<string, unknown> {
  return {
    id: event.id,
    title: event.title,
    start_day: event.startDay,
    end_day: event.endDay,
    all_day: event.allDay,
    start_min: event.startMin,
    end_min: event.endMin,
    repeat: event.repeat,
    repeat_until: event.repeatUntil,
    skip_days: [...event.skipDays],
    color: event.color,
    memo: event.memo,
  }
}
