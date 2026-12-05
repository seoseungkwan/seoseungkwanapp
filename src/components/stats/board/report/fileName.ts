import type { DateRange } from '@/types/dates'

// 받는 보고서 파일 이름(spec stats-board REQ-10022.1 · REQ-10023.1 · 시안과 다르게 정한 것 10).
// {병원이름}_{틀이름}_{YYYY-MM}, 직접 기간이면 {병원이름}_{틀이름}_{YYYY-MM-DD}~{YYYY-MM-DD}. 확장자는 붙이지 않는다 —
// [HTML로 받기]는 '.html'을 붙여 넘기고, [PDF로 받기]는 이 글을 문서 제목으로 쓴다(인쇄 창이 '.pdf'를 붙인다).
// 띄어쓰기와 파일 이름에 못 쓰는 글자(\/:*?"<>| · 줄바꿈 같은 제어 글자)는 뺀다. 빼고 나서 빈 조각(병원 이름을 아직 모름)은 넣지 않는다

export type FilePeriod = { kind: 'month'; month: string } | { kind: 'custom'; from: string; to: string }

const NOT_IN_NAME = /[\s\\/:*?"<>|\p{Cc}]/gu

/** 띄어쓰기 · 파일 이름에 못 쓰는 글자를 뺀 조각 */
export function cleanPart(text: string): string {
  return text.replace(NOT_IN_NAME, '')
}

/** 보고 기간 → 파일 이름 기간: 이번 달 · 지난달은 범위 첫날의 달, 직접은 범위 그대로 */
export function filePeriod(custom: boolean, range: DateRange): FilePeriod {
  return custom ? { kind: 'custom', from: range.from, to: range.to } : { kind: 'month', month: range.from.slice(0, 7) }
}

export function reportFileName(clinic: string, template: string, period: FilePeriod): string {
  const when = period.kind === 'month' ? period.month : `${period.from}~${period.to}`
  return [cleanPart(clinic), cleanPart(template), when].filter((part) => part !== '').join('_')
}
