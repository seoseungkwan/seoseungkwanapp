// 저절로 올리기가 끝났다는 같은 창 신호(spec saved-first REQ-12702). 앱 틀(AutoUpload)이 내고 저장본 읽기(useSavedSnapshot)가 듣는다.
// 자료는 싣지 않는다 — 듣는 쪽이 저장본을 다시 읽는다

export const SNAPSHOTS_SAVED = 'ssk-snapshots-saved'

export function tellSnapshotsSaved(): void {
  window.dispatchEvent(new Event(SNAPSHOTS_SAVED))
}

/** 신호마다 run을 부른다. 돌려준 함수로 끊는다 */
export function onSnapshotsSaved(run: () => void): () => void {
  window.addEventListener(SNAPSHOTS_SAVED, run)
  return () => window.removeEventListener(SNAPSHOTS_SAVED, run)
}
