import { weekdayOf } from '@/lib/analytics/dates'

// 보이는 숫자 · 날짜 글 (spec cashbook REQ-13506, design.md 5절). 모두 버림이고 모르는 값은 '–'다

const MINUS = '−'
const WEEKDAYS = '월화수목금토일' // weekdayOf 1=월 … 7=일
const comma = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const signed = (n: number, text: string) => (n < 0 ? `${MINUS}${text}` : text)

/** 9120000 → '9,120,000' */
export const won = (n: number): string => signed(n, comma(Math.abs(n)))

/** 만 아래 버림: '1억 5,320만' · '6,240만'. 1만 미만은 그대로 '9,999' */
export function shortWon(n: number): string {
  const abs = Math.abs(n)
  if (abs < 10_000) return won(n)
  const man = Math.floor(abs / 10_000)
  const [eok, rest] = [Math.floor(man / 10_000), man % 10_000]
  return signed(n, [eok > 0 ? `${comma(eok)}억` : '', rest > 0 ? `${comma(rest)}만` : ''].filter(Boolean).join(' '))
}

/** 비율을 0.1% 단위 정수로(0 쪽으로 버림). 분모가 0 이하면 null. 나머지를 뺀 뒤 나눠 부동소수 오차가 없다 */
export function ratioOf(part: number, whole: number): number | null {
  if (whole <= 0) return null
  const scaled = part * 1000
  return (scaled - (scaled % whole)) / whole + 0 // + 0: −0을 0으로
}

const tenths = (t: number) => `${comma(Math.floor(Math.abs(t) / 10))}.${Math.abs(t) % 10}`

/** 123 → '12.3%', null → '–' */
export const ratioText = (t: number | null): string => (t === null ? '–' : signed(t, `${tenths(t)}%`))

/** 앞 달과의 비율 차이(0.1%p 단위 정수) → 부호 없는 '0.8%p' */
export const pointText = (t: number): string => `${tenths(t)}%p`

/** '2026-11' → '11월' */
export const monthShort = (month: string): string => `${Number(month.slice(5, 7))}월`

/** '2026-11' → '2026년 11월' */
export const monthName = (month: string): string => `${month.slice(0, 4)}년 ${monthShort(month)}`

/** '2026-12-13' → '12월 13일' */
export const dayName = (ymd: string): string => `${monthShort(ymd)} ${Number(ymd.slice(8))}일`

/** '2026-11-30' → '11/30 (월)' */
export const dayTitle = (ymd: string): string => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8))} (${WEEKDAYS[weekdayOf(ymd) - 1]})`

/** '11월 1일부터 11월 12일까지' */
export const spanText = ({ from, to }: { from: string; to: string }): string => `${dayName(from)}부터 ${dayName(to)}까지`

/** 치료 줄이 하나도 없는 까닭: 그달 처방이 아직 없음 / 처방은 있는데 묶음에 든 것이 없음 */
export const noCareText = (month: string, hasCodes: boolean): string =>
  hasCodes
    ? `${month}에는 치료 묶음에 든 처방이 없어요. 통계 탭 › 처방별 추세에서 묶음에 든 처방을 확인해 주세요.`
    : `${month} 치료 자료가 아직 없어요. 통계 탭에서 ${month}을 불러오면 보여요.`
