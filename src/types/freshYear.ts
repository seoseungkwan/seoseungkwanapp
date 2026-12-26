// 신환 1년(spec fresh-year): 신환이 처음 온 날부터 1년 동안의 매출 · 온 날과, 달마다 매출이 어느 분에게서 나왔는지 센 합계.
// 달 · 처방 묶음 열쇠와 수 · 합뿐이다(차트번호 · 이름 · 사람마다 나눈 줄 없음. 신환이 한 분뿐인 달은 그 달 합이 그 한 분의 것이다)

/** 처음 온 날부터 1 · 30 · 90 · 180 · 365일 안의 합. 그달 말일에 온 분까지 그만큼 안 지났으면 null */
export type YearSteps = (number | null)[]
/** 처음 온 달 하나. n = 신환, sums = 매출(원), days = 온 날, once = 1년 동안 온 날이 하루뿐인 분 */
export type YearMonth = { month: string; n: number; sums: YearSteps; days: YearSteps; once: number | null }
/** 처음 온 날 받은 묶음 하나(1년이 다 지난 신환만). id null = 어느 묶음에도 안 맞은 분 */
export type YearFirst = { id: string | null; n: number; sum: number; days: number; once: number }
export type Three = [fresh: number, year: number, old: number]
/** 한 달 매출을 그 달 신환 · 앞 열한 달에 처음 오신 분 · 그 밖의 분으로 나눈 것 */
export type YearShare = { month: string; people: Three; sums: Three }
export type YearTop = { percent: number; people: number; sum: number }
/** from ~ to = 스물네 달. months는 옛 달부터, shares는 뒤 열두 달(옛 달부터) */
export type YearTotals = {
  from: string
  to: string
  months: YearMonth[]
  /** 1년 매출 크기마다 분 수(여섯 나눔) */
  bands: number[]
  first: YearFirst[]
  shares: YearShare[]
  /** 뒤 열두 달 매출이 0원보다 큰 분들 */
  top: { people: number; sum: number; tops: YearTop[] }
}
/** 저장하는 몸: 합계 + 묶음 열쇠의 이름 */
export type YearBody = YearTotals & { v: 1; names: Record<string, string> }
export type YearSaved = { body: YearBody; savedAt: string; hospitalId: string }
/** 나눠 읽기: 스물네 달과 몇 번째 조각(0부터) */
export type YearAsk = { from: string; to: string; part: number }
