// 로그인 오른쪽 '숫자로 보는 우리 의원' 예시 자료 (login-numbers REQ-9803 AC-9803.2, design.md '파일').
// 값은 승인 시안 docs/mockups/login-numbers/index.html 그대로다. 숫자는 모두 가상의 예시이고 실제 의원 자료를 읽지 않는다.
// 화면 글(증감 칩·비교 문장·붐비는 시간)은 이 값에서 만든다. 장 이름과 시간 상수도 여기 둔다

export const SLIDE_NAMES = ['내원 환자', '신환과 재진', '매출', '처방 비중', '붐비는 시간', '재방문'] as const

/** 한 장을 보여 주는 시간(ms). 2판(AC-9805.4): 6.5초 → 4초 */
export const SLIDE_MS = 4000
/** 큰 숫자가 0에서 끝 값까지 올라가는 시간(ms). 2판: 1.1초 → 0.7초 */
export const COUNT_MS = 700
/** 나간 장의 ln-out을 떼는 때(ms) — 왼쪽으로 빠지는 움직임(2판 400ms)이 끝난 뒤 */
export const OUT_MS = 450

/** 세 자리마다 쉼표 */
export const fmt = (n: number) => n.toLocaleString('ko-KR')

// ── 1장: 12달(12월~11월) 내원 환자
export const VISIT_MONTHS = ['12월', '1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월'] as const
export const VISITS = [1052, 1018, 1096, 1143, 1121, 1160, 1102, 1165, 1140, 1188, 1197, 1284] as const
/** 선 그래프 세로 범위(아래·위)와 기준선 */
export const VISIT_RANGE = { lo: 900, hi: 1350 } as const
export const VISIT_GRID = [1000, 1150, 1300] as const

// ── 2장: 6달(6월~11월) 신환과 합계. 재진 = 합계 − 신환
export const SIX_MONTHS = VISIT_MONTHS.slice(-6)
export const NEW_PATIENTS = [88, 94, 91, 97, 100, 96] as const
export const TOTAL_PATIENTS = [1102, 1165, 1140, 1188, 1197, 1284] as const
export const returning = (i: number) => TOTAL_PATIENTS[i]! - NEW_PATIENTS[i]!
/** 막대 높이 기준(이 값이 88%) */
export const PATIENT_TOP = 1400

// ── 3장: 6달 매출(만 원)과 11월 급여·비급여
export const REVENUE = [7650, 7980, 7720, 8150, 8011, 8420] as const
export const REVENUE_TOP = 9000
export const REVENUE_SPLIT = { covered: 5940, uncovered: 2480 } as const

// ── 4장: 11월 처방 다섯(건수). 비중은 건수에서 반올림 %로 낸다
export const RX = [
  { name: '물리치료', count: 1604 },
  { name: '주사', count: 939 },
  { name: '체외충격파', count: 587 },
  { name: '도수치료', count: 469 },
  { name: '기타', count: 313 },
] as const
export const RX_TOTAL = RX.reduce((sum, r) => sum + r.count, 0)
export const rxShare = (count: number) => Math.round((count / RX_TOTAL) * 100)
/** 10월 주사 비중(%) — "주사는 10월보다 3%p 늘었어요" */
export const INJECTION_PREV_SHARE = 21

// ── 5장: 요일 × 시간 평균 내원(한 시간). 시간마다 바탕 값 × 요일 비율, 토요일 13시부터는 휴진
export const BUSY_DAYS = ['월', '화', '수', '목', '금', '토'] as const
export const BUSY_HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17] as const
const HOUR_BASE = [10, 14, 12, 7, 3, 9, 10, 9, 7] as const
const DAY_FACTOR = [1, 0.86, 0.8, 0.83, 0.9, 0.95] as const

export const isClosed = (day: number, hour: number) => BUSY_DAYS[day] === '토' && hour >= 13

/** 그 칸의 한 시간 평균(명). 휴진이면 null */
export function busyAt(day: number, hourIndex: number): number | null {
  if (isClosed(day, BUSY_HOURS[hourIndex]!)) return null
  return HOUR_BASE[hourIndex]! * DAY_FACTOR[day]!
}

export type BusyCell = { day: number; hour: number; value: number }

/** 가장 붐비는 칸(같으면 앞 칸) */
export function busiest(): BusyCell {
  let best: BusyCell = { day: 0, hour: BUSY_HOURS[0], value: -1 }
  BUSY_DAYS.forEach((_, day) =>
    BUSY_HOURS.forEach((hour, h) => {
      const value = busyAt(day, h)
      if (value !== null && value > best.value) best = { day, hour, value }
    }),
  )
  return best
}

/** '월요일 오전 10시' */
export const busyLabel = ({ day, hour }: BusyCell) => `${BUSY_DAYS[day]}요일 ${hour < 12 ? '오전' : '오후'} ${hour > 12 ? hour - 12 : hour}시`

// ── 6장: 한 달 안에 다시 온 환자(%) — 11월·10월, 처방 묶음별(높은 차례)
export const REVISIT = { now: 68, prev: 65.9 } as const
export const REVISIT_BY_RX = [
  { name: '도수치료', rate: 81 },
  { name: '물리치료', rate: 72 },
  { name: '주사', rate: 64 },
  { name: '체외충격파', rate: 58 },
] as const

// ── 증감 칩: 소수 첫째 자리(둘째 자리에서 반올림). 오르거나 같으면 ▲, 내리면 ▼
export type Chip = { text: string; up: boolean }

const oneDecimal = (value: number) => (Math.round(value * 10) / 10).toFixed(1)

/** 지난달 대비 증감률 — '▲ 7.3%' */
export function deltaChip(now: number, prev: number): Chip {
  const up = now >= prev
  return { text: `${up ? '▲' : '▼'} ${oneDecimal((Math.abs(now - prev) / prev) * 100)}%`, up }
}

/** 비율의 차이(%p) — '▲ 2.1%p' */
export function pointChip(now: number, prev: number): Chip {
  const up = now >= prev
  return { text: `${up ? '▲' : '▼'} ${oneDecimal(Math.abs(now - prev))}%p`, up }
}
