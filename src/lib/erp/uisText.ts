import { josa } from '@/lib/calendar/josa'
import type { UisKind } from '@/types/uisarang'

// 의사랑 목록의 '확인할 것' · 참고 글(specs/erp-tab design.md 5절). 맞춰 보기 · 못 읽음 글은 의사랑판(extension-erp uisText.ts) 글자 그대로다.
// 숫자 · 칸 이름 · 보고서 이름만 받는다 — 환자 정보는 받을 자리가 없다

const count = (n: number) => n.toLocaleString('ko-KR')
const joined = (names: readonly string[]) => names.join(' · ')

/** 보고서 이름(차례 = 넣는 엑셀 여섯) */
export const UIS_REPORT_NAMES: Readonly<Record<UisKind, string>> = {
  income: '일일수입통계',
  rx: '기간별처방통계',
  visits: '내원일별환자현황 위쪽 표',
  visitPatients: '내원일별환자현황 아래쪽 표',
  rsv: '예약환자통계 위쪽 표',
  rsvPatients: '예약환자통계 아래쪽 표',
}

/** 합계가 서로 맞지 않음(글 속 숫자 차례 = 인자 차례) */
export const UIS_CHECK_TEXT = {
  totalFee: (fee: number, sum: number) => `총진료비(${count(fee)}원)가 급여총액 + 비급여(${count(sum)}원)와 달라요.`,
  received: (received: number, sum: number) => `진료수납액(${count(received)}원)이 현금 + 카드(${count(sum)}원)와 달라요.`,
  heads: (n: number, sum: number) => `인원계(${count(n)}명)가 초진 + 재진(${count(sum)}명)과 달라요.`,
  rxSum: (codes: number, total: number) => `기간별처방통계 코드 줄 총액 합(${count(codes)}원)이 합계 줄(${count(total)}원)과 달라요.`,
  visitRows: (rows: number, people: number) =>
    `내원일별환자현황 아래쪽 표 환자 수(${count(rows)}명)가 인원수(${count(people)}명)와 달라요. ` +
    `연령별 표가 ${count(Math.abs(people - rows))}명 ${rows < people ? '모자랄' : '많을'} 수 있어요.`,
  visitFresh: (lower: number, upper: number) => `내원일별환자현황 아래쪽 표 신규(${count(lower)}명)가 위쪽 표 신규환자(${count(upper)}명)와 달라요.`,
  rsvRows: (lower: number, upper: number) => `예약환자통계 아래쪽 표 예약(${count(lower)}건)이 위쪽 표 예약건수(${count(upper)}건)와 달라요.`,
  rsvVisited: (lower: number, upper: number) => `예약환자통계 아래쪽 표 방문(${count(lower)}건)이 위쪽 표 이행건수(${count(upper)}건)와 달라요.`,
} as const

export const uisNoAgeText = (n: number) => `주민번호로 나이를 셀 수 없는 환자 ${count(n)}명은 연령별 표에 넣지 않았어요.`

/** 엑셀은 있는데 못 읽은 칸의 까닭 */
export const UIS_UNREAD_TEXT = {
  column: (report: string, columns: readonly string[]) => `${report}에 ${joined(columns.map((c) => `'${c}'`))} 칸이 없어요.`,
  fraction: (group: string) => `${group} 건수: 고른 코드의 총투여량에 소수가 있어요.`,
  negativeAgain: '재진: 재진수에서 물리치료내원을 빼니 0보다 작아요.',
  negativeNoFee: '진찰료 산정안함: 환자 합계가 초진수 + 재진수보다 작아요.',
} as const

/** 빠진 엑셀과 그래서 비운 칸 묶음 */
export function uisAbsentText(report: string, blanks: readonly string[]): string {
  const names = joined(blanks)
  return `${report}${josa(report, '이/가')} 없어 ${names}${josa(names, '을/를')} 비워 두었어요.`
}

// ── 빈 칸 까닭 상자 끝 참고 글 ───────────────────────────────

export const UIS_QTY_NOTE = '진료 · 치료현황 · ESWT · 물리치료내원 줄은 고른 코드의 총투여량(처방량)을 더한 값이에요. 비트처럼 환자 수가 아니에요.'

/** 예약환자통계 합계를 날마다(날짜 차례). 아는 날이 없으면 앞 글만 */
export function uisRsvNote(days: ReadonlyArray<{ date: string; total: number; visited: number }>): string {
  const lead = '예약은 의사랑에 종류가 없어 비워 두었어요.'
  if (days.length === 0) return lead
  const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`
  return `${lead} 예약환자통계 합계: ${joined(days.map((d) => `${md(d.date)} ${count(d.total)}건(내원 ${count(d.visited)})`))}`
}
