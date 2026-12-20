import { Toast as AppToast } from '@/components/ui/Toast'
import { FAILED_MS } from './useCopyCell'

/** head = 무엇을 했나, tail = 어느 칸 · 무슨 파일 */
export type ToastNote = { ok: boolean; head: string; tail: string }

// 쪽지마다 새 번호: 같은 글을 이어 띄워도 공용 알림 띠가 새로 그려져 시간을 다시 센다
const turns = new WeakMap<ToastNote, number>()
let lastTurn = 0
const turnOf = (note: ToastNote) => {
  const known = turns.get(note)
  if (known !== undefined) return known
  turns.set(note, ++lastTurn)
  return lastTurn
}

/** 화면 아래 쪽지 = 공용 알림 띠(ui-mockb AC-17208.2, 시안 #toast). 글은 '무엇 · 어디'(erp-tab AC-11412.2), 못 했으면 정보(i) 그림. 없앨 때는 부르는 쪽이 정한다 */
export function Toast({ note }: { note: ToastNote | null }) {
  if (note === null) return null
  // 못 했을 때는 옛 쪽지처럼 6초 남긴다(다시 누르거나 직접 적으라는 글을 읽을 시간)
  return <AppToast key={turnOf(note)} text={`${note.head} · ${note.tail}`} tone={note.ok ? 'ok' : 'info'} ms={note.ok ? undefined : FAILED_MS} />
}
