// 청구메모 빈 줄 모양(TPL.lineGap, specs/memo-blank-choice) [환자 자료 구역]. 순수 함수만 있다. 엔진 · 학습 덧씌우기 · 설정 화면 보기가 같이 쓴다

/** region = 부위가 바뀔 때(고르지 않았을 때의 모양) · reason = 사유 앞만 · none = 모두 붙임 · all = 줄마다 */
export const LINE_GAPS = ['region', 'reason', 'none', 'all'] as const
export type LineGap = (typeof LINE_GAPS)[number]
/** 설정 화면 글(AC-18804.1) */
export const LINE_GAP_LABELS: Readonly<Record<LineGap, string>> = { region: '부위가 바뀔 때만 띄우기 (기본)', reason: '사유 앞만 띄우기', none: '모두 붙여 쓰기', all: '줄마다 띄우기' }

/**
 * 그 모양으로 남길 줄 번호의 차례. -1 = 새로 두는 빈 줄. reasonAt = 첫 사유 줄 번호(없으면 -1).
 * region이나 모르는 값이면 받은 줄 그대로다(AC-18801.1). 나머지는 글이 있는 줄만 남기고 빈 줄을 새로 둔다
 */
export function gapOrder(lines: readonly string[], gap: unknown, reasonAt: number): number[] {
  const all = lines.map((_, at) => at)
  if (gap !== 'reason' && gap !== 'none' && gap !== 'all') return all
  return all.filter((at) => lines[at].trim()).flatMap((at, n) => (n > 0 && (gap === 'all' || (gap === 'reason' && at === reasonAt)) ? [-1, at] : [at]))
}
