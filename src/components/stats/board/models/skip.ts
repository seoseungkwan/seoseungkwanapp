import type { BoardCtx, Viz } from '@/types/statsBoard'

// 원장님 체크 칸 도움 함수(spec stats-board AC-10044.4 · AC-10044.5, design.md §28). 순수 함수다.
// 모델은 합계 · 몫을 다 센 뒤 뺀 원장님(ctx.skip)의 줄 · 이름표 · 문장만 뺀다 — 병원 숫자는 뺀 원장님까지 다 센 값 그대로다.
// skip이 없거나 빈 목록이면 아무것도 바꾸지 않는다(지금 결과 그대로)

type HBarRow = Extract<Viz, { kind: 'hbars' }>['rows'][number]

/** 원 그래프 24에서 뺀 원장님 줄을 합친 조각 이름 */
export const DROPPED_DOCTORS = '체크 푼 원장님'

/** 뺀 원장님 이름(없음 = 빈 목록) */
export const skipOf = (ctx: BoardCtx): readonly string[] => ctx.skip ?? []

/** 그 이름이 보이는 원장님인가(뺀 목록에 없음) */
export function shownDoc(ctx: BoardCtx): (name: string) => boolean {
  const skip = skipOf(ctx)
  return skip.length === 0 ? () => true : (name) => !skip.includes(name)
}

/**
 * max가 없는 원장님 가로 막대(이름표 = 원장님 이름): skip이 있으면 빼기 전 모든 막대 가운데 가장 큰 값을 max로 두고
 * 뺀 원장님 막대를 뺀다 — 남은 막대 길이가 체크를 바꿔도 그대로다. skip이 없으면 그대로
 */
export function doctorBars(rows: HBarRow[], ctx: BoardCtx): HBarRow[] {
  const skip = skipOf(ctx)
  if (skip.length === 0) return rows
  const max = Math.max(0, ...rows.map((row) => row.value))
  return rows.filter((row) => !skip.includes(row.label)).map((row) => ({ ...row, max }))
}
