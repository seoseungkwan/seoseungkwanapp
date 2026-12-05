import { BOARD_GROUPS } from './registry'

// 묶음 접기 기억(spec stats-board AC-10002.5): 이 기기 브라우저 저장소에 접은 묶음 id 목록 하나(JSON 배열)만 둔다.
// 숫자 · 환자 자료는 두지 않는다. 읽기 · 쓰기가 막히거나 글이 깨졌으면 다 펼친 채(빈 목록)이고 던지지 않는다

export const FOLD_KEY = 'stats-board-fold'

const KNOWN = new Set(BOARD_GROUPS.map((group) => group.id))

/** 접은 묶음 id(목록에 있는 묶음만). 읽을 수 없으면 빈 목록 */
export function readFold(): Set<string> {
  try {
    const raw = globalThis.localStorage?.getItem(FOLD_KEY) ?? null
    if (raw === null) return new Set()
    const list: unknown = JSON.parse(raw)
    if (!Array.isArray(list)) return new Set()
    return new Set(list.filter((id): id is string => typeof id === 'string' && KNOWN.has(id)))
  } catch {
    return new Set()
  }
}

export function writeFold(folded: ReadonlySet<string>): void {
  try {
    globalThis.localStorage?.setItem(FOLD_KEY, JSON.stringify([...folded]))
  } catch {
    // 저장소가 막히면 이 창에서만 접는다
  }
}

/** 묶음 하나 접기/펼치기 — 새 목록 */
export function toggleFold(folded: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(folded)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

/** 그 탭 묶음(ids)을 모두 접거나(fold) 모두 펼친다 — 다른 탭 묶음은 그대로, 새 목록 */
export function foldAll(folded: ReadonlySet<string>, ids: readonly string[], fold: boolean): Set<string> {
  const next = new Set(folded)
  for (const id of ids) {
    if (fold) next.add(id)
    else next.delete(id)
  }
  return next
}
