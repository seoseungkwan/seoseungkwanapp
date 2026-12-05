import { dayText, mbText, sizeText } from '@/lib/library/files'
import { dateTimeText } from '@/lib/notices/view'

// 공지사항 순수 함수 (specs/announce design.md 3절, REQ-2752).
// 줄 세우기(목록·뜨는 창)·읽은 의원 나누기·글자·쓰기 검사·뜨는 창 차례 맞추기. 결과는 승인 시안 docs/mockups/announce/index.html과 같다.
// React·supabase·네트워크·저장소·시계를 쓰지 않는다(announce.test.ts가 소스 글자로도 본다).
// 크기·날짜 글자는 자료실과 같은 규칙이라 lib/library/files 것을 그대로 다시 내보낸다(고치지 않음).
// 시각 인자는 DB가 주는 ISO 글자이고, 글자는 한국 시각으로 읽는다(PC 시간대와 상관없음)

export { dayText, mbText, sizeText }

export type AnnounceFile = {
  id: string
  /** 받을 때 저장 이름(원래 파일 이름) */
  name: string
  /** 바구니 announce 안 이름(uuid) */
  path: string
  size: number
}
export type Announcement = {
  id: string
  title: string
  body: string
  pinned: boolean
  createdAt: string
  editedAt: string | null
  files: AnnounceFile[]
  /** 이 계정에 안 읽은 글(가입 뒤 글 · 남의 글 · 읽음 줄 없음 — requirements 기본값 2) */
  unread: boolean
}
export type ReadClinic = { hospitalId: string; name: string; readAt: string | null; author: boolean }
export type ReadInfo = { total: number; read: ReadClinic[]; unread: ReadClinic[] }

/** 제목·내용 글자 수 한도 — 표 announcements 제약과 같다 */
export const TITLE_MAX = 80
export const BODY_MAX = 5000
/** 한 글 파일 수 한도 — announce_save가 넘으면 23514 */
export const MAX_FILES = 5
/** 한 파일 한도(50MB) — 바구니 file_size_limit·표 size 제약과 같다 */
export const MAX_BYTES = 52_428_800
/** 켜 둔 동안 확인 간격(requirements 기본값 5) */
export const LIVE_MS = 60_000
/** 다른 창·인쇄 때문에 미룬 창을 다시 보는 간격 */
export const WAIT_MS = 2_000

const timeOf = (iso: string) => Date.parse(iso)
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** 올린 때 견주기(이른 것이 음수). 읽지 못하는 시각은 같은 때로 본다 */
function earlier(a: string, b: string): number {
  const diff = timeOf(a) - timeOf(b)
  return Number.isNaN(diff) ? 0 : diff
}

/** 목록 차례: 고정 먼저 · 올린 때 늦은 것 먼저 · 같으면 id */
export function listOrder(items: readonly Announcement[]): Announcement[] {
  return [...items].sort((a, b) => Number(b.pinned) - Number(a.pinned) || earlier(b.createdAt, a.createdAt) || byId(a, b))
}

/** 뜨는 창 차례: 고정 먼저 · 올린 때 이른 것 먼저 · 같으면 id */
export function popupOrder(items: readonly Announcement[]): Announcement[] {
  return [...items].sort((a, b) => Number(b.pinned) - Number(a.pinned) || earlier(a.createdAt, b.createdAt) || byId(a, b))
}

/** 읽은 의원 칸: 안 읽은 의원은 이름 가나다, 읽은 의원은 읽은 때 이른 차례(같으면 이름). 전체 = 의원 수 */
export function readInfo(clinics: readonly ReadClinic[]): ReadInfo {
  const byName = (a: ReadClinic, b: ReadClinic) => a.name.localeCompare(b.name, 'ko')
  const read = clinics.filter((c) => c.readAt !== null).sort((a, b) => earlier(a.readAt ?? '', b.readAt ?? '') || byName(a, b))
  const unread = clinics.filter((c) => c.readAt === null).sort(byName)
  return { total: clinics.length, read, unread }
}

/** 한국 시각 'M월 D일 (요일) HH:mm' — 글 읽기 날짜 줄·읽은 의원의 읽은 때 */
export function fullText(iso: string): string {
  return dateTimeText(iso)
}

/** 천 단위 쉼표('5,000') — 글자 수 칸 */
export function countText(n: number): string {
  return n.toLocaleString('ko-KR')
}

/** 빈칸뿐인 제목·내용의 칸 아래 오류(없으면 빈 객체) */
export function draftProblems(d: { title: string; body: string }): { title?: string; body?: string } {
  const problems: { title?: string; body?: string } = {}
  if (d.title.trim() === '') problems.title = '제목을 적어 주세요.'
  if (d.body.trim() === '') problems.body = '내용을 적어 주세요.'
  return problems
}

/** 고른 파일 검사(네트워크 없음). 크기 → 개수(이미 붙인 수 count) 차례로 먼저 걸린 하나, 없으면 null */
export function pickProblem(file: { size: number }, count: number): 'E-ANNOUNCE-FILE-SIZE' | 'E-ANNOUNCE-FILE-COUNT' | null {
  if (file.size > MAX_BYTES) return 'E-ANNOUNCE-FILE-SIZE'
  if (count >= MAX_FILES) return 'E-ANNOUNCE-FILE-COUNT'
  return null
}

/** 뜨는 창: queue[index]가 지금 글, queue[0..index−1]은 이미 [확인]한 글. index ≥ queue.length = 닫힘 */
export type PopupState = { queue: Announcement[]; index: number }

const isClosed = (state: PopupState) => state.index >= state.queue.length

/**
 * 확인 답으로 창을 맞춘다. 이미 [확인]한 앞 글은 그대로, 지금 글부터는 안 읽음에 남은 것만(다른 탭에서 읽힌 글은 빠짐),
 * 그 뒤에 새 글(added, 이미 창에 있는 글 빼고)을 popupOrder로 더한다. 닫힌 창에 새 글이 오면 새 queue(index 0),
 * 닫힌 창에 새 글이 없으면 받은 상태 그대로(같은 값)다
 */
export function syncQueue(state: PopupState, unread: ReadonlySet<string>, added: readonly Announcement[]): PopupState {
  if (isClosed(state)) {
    if (added.length === 0) return state
    return { queue: popupOrder(uniqueNew(added, new Set())), index: 0 }
  }
  const kept = state.queue.slice(0, state.index)
  const rest = state.queue.slice(state.index).filter((n) => unread.has(n.id))
  const queue = [...kept, ...rest]
  const seen = new Set(queue.map((n) => n.id))
  return { queue: [...queue, ...popupOrder(uniqueNew(added, seen))], index: state.index }
}

/** seen에 없는 글만, 같은 id는 한 번만 */
function uniqueNew(added: readonly Announcement[], seen: Set<string>): Announcement[] {
  const fresh: Announcement[] = []
  for (const n of added) {
    if (seen.has(n.id)) continue
    seen.add(n.id)
    fresh.push(n)
  }
  return fresh
}

/** 창에 띄우려고 가져올 id: 안 읽음 − 다음에 보기 − 이미 창에 있는 것(닫힌 창에 남은 글 포함). 안 읽음 차례, 겹침 없음 */
export function toFetch(unread: readonly string[], later: ReadonlySet<string>, state: PopupState): string[] {
  const skip = new Set(state.queue.map((n) => n.id))
  const ids: string[] = []
  for (const id of unread) {
    if (later.has(id) || skip.has(id)) continue
    skip.add(id)
    ids.push(id)
  }
  return ids
}
