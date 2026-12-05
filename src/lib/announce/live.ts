// 공지사항 앱 전체 상태 (specs/announce design.md 3절 live.ts, REQ-2752 AC-2752.6) — lib/gsheet/status의 fillStatus 모양.
// 안 읽은 공지 id: 켜 둔 동안 확인(AnnounceLive, TASK-5)이 넣고 탭 숫자(AnnounceBadge)·목록(AnnounceScreen)이 듣는다.
// 한 화면 안의 메모리 값뿐이다 — 서버·브라우저 저장소에 두지 않는다. null = 아직 모름·확인 실패.
// subscribe(듣기)·get(지금 값 — 바뀌기 전에는 같은 배열)은 React useSyncExternalStore에 그대로 넘길 수 있다.
// 같은 id 묶음(차례만 다름)을 다시 넣으면 알리지 않는다(60초마다 같은 답에 목록을 다시 읽지 않게).
// [다음에 보기]한 글 id만 그 브라우저 탭의 sessionStorage 한 키(LATER_KEY)에 둔다(requirements 기본값 6, [로그아웃] 때 clearLater).
// 저장소가 막히면(읽기·쓰기가 던짐) 조용히 빈 목록으로 본다 — 그때는 다음 확인에 다시 뜬다

type Ids = readonly string[] | null

let current: Ids = null
const listeners = new Set<() => void>()

function sameIds(a: Ids, b: Ids): boolean {
  if (a === null || b === null) return a === b
  if (a.length !== b.length) return false
  const set = new Set(a)
  return b.every((id) => set.has(id))
}

/** 지금 값(바뀌기 전에는 같은 값) */
function get(): Ids {
  return current
}

/** 안 읽은 id를 넣는다(겹친 id는 하나로). 같은 묶음이면 그대로 두고 알리지 않는다 */
function set(ids: Ids): void {
  const next = ids === null ? null : Object.freeze([...new Set(ids)])
  if (sameIds(current, next)) return
  current = next
  for (const listener of [...listeners]) listener()
}

/** 바뀔 때마다 부른다. 돌려준 함수로 거둔다 */
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const announceLive = { get, set, subscribe }

/** 창 사건 이름: 지금 다시 확인(글을 열어 읽음 표시한 뒤 등) */
export const ANNOUNCE_CHECK = 'announce:check'

export function requestAnnounceCheck(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ANNOUNCE_CHECK))
}

/** [다음에 보기]한 글 id를 두는 sessionStorage 키(이 키 하나뿐) */
export const LATER_KEY = 'ssk-announce-later'

/** 그 탭의 sessionStorage. 막혀 있으면(꺼내기가 던짐) 던진다 — 부르는 쪽이 삼킨다 */
const store = (): Storage => globalThis.sessionStorage

/** 다음에 보기 목록. 없거나 틀리거나 저장소가 막히면 빈 묶음 */
export function readLater(): Set<string> {
  try {
    const raw = store().getItem(LATER_KEY)
    if (raw === null) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((id): id is string => typeof id === 'string' && id !== ''))
  } catch {
    return new Set()
  }
}

/** 다음에 보기에 더한다(던지지 않는다) */
export function addLater(ids: readonly string[]): void {
  try {
    const all = readLater()
    for (const id of ids) all.add(id)
    store().setItem(LATER_KEY, JSON.stringify([...all]))
  } catch {
    // 저장소가 막힘: 이 탭에서도 다음 확인에 다시 뜬다
  }
}

/** 다음에 보기를 지운다([로그아웃] 때, 던지지 않는다) */
export function clearLater(): void {
  try {
    store().removeItem(LATER_KEY)
  } catch {
    // 저장소가 막힘: 지울 것도 없다
  }
}
