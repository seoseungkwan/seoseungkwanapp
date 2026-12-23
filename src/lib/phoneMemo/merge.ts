/**
 * 폰 입력을 5명씩 나눠 보내고 묶음 답을 한 번의 입력 답으로 합친다(specs/phone-memo design.md 4-3).
 * 도우미는 연결 하나에 글 하나씩만 받아서, 폰 [멈추기]는 묶음 사이에서만 멈출 수 있다.
 */

/** 한 번에 보내는 사람 수 */
export const CHUNK = 5
export const STOPPED_CODE = 'E-PHONE-STOPPED'
export const STOPPED_REASON = '폰에서 [멈추기]를 눌러 멈췄어요.'

export function chunk<T>(items: readonly T[], size = CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/** 도우미 끝 JSON(jobs.ts readInputEnd)과 같은 모양. L은 결과 한 줄 */
export type ChunkEnd<L> = { status: 'finished' | 'cancelled' | 'stopped'; code: string | null; reason: string | null; fields: string[]; results: L[]; unconfirmed?: { visitKey: string; date: string }[]; noAsk: boolean }

/**
 * 묶음 답을 차례대로 합친다. 상태 · 번호 · 까닭은 처음으로 다 끝나지 않았거나 번호가 있는 답의 것, 없고 폰에서 멈췄으면(보내지 않은 사람이 남음) stopped · E-PHONE-STOPPED.
 * 다 끝났지만 번호가 있는 답(입력 기록 저장 실패 finished + E-STORE-FAILED)은 번호를 지키고, 그 뒤에 보내지 않은 사람이 남았으면(unsent) stopped다(AC-19109.4).
 * 결과 · 확인 못 한 줄은 잇고, 칸은 합집합, 묻지 않기는 마지막 답.
 */
export function mergeEnds<L>(ends: readonly ChunkEnd<L>[], phoneStopped: boolean, unsent = false): ChunkEnd<L> {
  const cut = ends.find((end) => end.status !== 'finished' || end.code !== null)
  const short = cut?.status === 'finished' && (unsent || cut !== ends.at(-1))
  const head = cut ? { status: short ? ('stopped' as const) : cut.status, code: cut.code, reason: cut.reason } : phoneStopped ? { status: 'stopped' as const, code: STOPPED_CODE, reason: STOPPED_REASON } : { status: 'finished' as const, code: null, reason: null }
  const unconfirmed = ends.flatMap((end) => end.unconfirmed ?? [])
  return {
    ...head,
    fields: [...new Set(ends.flatMap((end) => end.fields))],
    results: ends.flatMap((end) => end.results),
    ...(ends.some((end) => end.unconfirmed) ? { unconfirmed } : {}),
    noAsk: ends.at(-1)?.noAsk ?? false,
  }
}
