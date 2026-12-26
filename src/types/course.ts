import type { DateRange } from './dates'

// 우리 의원 경험(spec dx-course): 같은 상병으로 새로 오신 분들이 12주 동안 몇 번 · 언제까지 오셨는지 센 합계.
// 상병 코드 · 처방 묶음 열쇠와 수뿐이다(차트번호 · 이름 · 날짜마다의 줄 없음)

/** 그 상병이 적힌 날에 그 묶음 처방을 받은 분 수 · 받은 분이 받은 날 수의 가운데 값 */
export type CourseRx = { id: string; people: number; days: number }
export type CourseDx = {
  /** 상병 앞 세 자리(M75) 또는 네 자리(M750), 점 없음 */
  code: string
  /** 새로 오신 분 */
  n: number
  /** visits[i] = 84일 동안 i+1번 온 분 수. 합 = n, 끝 칸은 0이 아니다 */
  visits: number[]
  /** weeks[i] = 마지막으로 온 날이 i+1주째인 분 수(열두 칸). 합 = n */
  weeks: number[]
  /** 시작한 날부터 두 번째로 온 날까지 날 수의 가운데 값. 두 번 온 분이 없으면 null */
  gap: number | null
  /** 받은 분이 많은 차례 */
  rx: CourseRx[]
}
/** span = 시작한 날을 센 열두 달. dx는 새로 오신 분이 많은 차례 */
export type CourseTotals = { span: DateRange; dx: CourseDx[] }
/** 저장하는 몸: 합계 + 묶음 열쇠의 이름 */
export type CourseBody = CourseTotals & { v: 1; names: Record<string, string> }
/** hospitalId = 그 줄의 의원(DB가 정한다). 환자분 화면이 이름과 숫자가 같은 의원 것인지 본다 */
export type CourseSaved = { body: CourseBody; savedAt: string; hospitalId: string }
