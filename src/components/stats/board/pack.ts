import type { ItemSize } from '@/types/statsBoard'

// 묶음 안 카드 줄 짓기(spec stats-board AC-10002.6, 시안 notes.md 결정 8 · index.html rowsHTML). 12칸 틀이다.
// 같은 크기가 이어진 차례 안에서: 작은 카드는 3칸 띠로 셋씩(딱 4개면 4칸 띠 하나), 중간 카드는 둘씩(혼자 남으면 한 줄 전체), 큰 카드는 한 줄 전체.
// 차례는 바꾸지 않는다. React · 저장소를 쓰지 않는 순수 함수라 보고 미리 보기 · 받는 HTML도 쓸 수 있다

export type PackKind = 's3' | 's4' | 'm2' | 'full'
export type PackRow<T> = { kind: PackKind; items: T[] }

function chunk<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

function runRows<T>(size: ItemSize, run: T[]): PackRow<T>[] {
  if (size === 'L') return run.map((one) => ({ kind: 'full', items: [one] }))
  if (size === 'S') return run.length === 4 ? [{ kind: 's4', items: run }] : chunk(run, 3).map((items) => ({ kind: 's3', items }))
  return chunk(run, 2).map((items) => ({ kind: items.length === 2 ? 'm2' : 'full', items }))
}

export function pack<T extends { size: ItemSize }>(items: readonly T[]): PackRow<T>[] {
  const rows: PackRow<T>[] = []
  let run: T[] = []
  for (const one of items) {
    if (run.length > 0 && run[0]!.size !== one.size) {
      rows.push(...runRows(run[0]!.size, run))
      run = []
    }
    run.push(one)
  }
  if (run.length > 0) rows.push(...runRows(run[0]!.size, run))
  return rows
}
