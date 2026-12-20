import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'

/** head = 무엇을 했나, tail = 어느 칸 · 무슨 파일 */
export type ToastNote = { ok: boolean; head: string; tail: string }

/** 화면 아래 쪽지(시안 .toast). 알림 칸은 늘 두고 글만 바꿔야 화면 읽기 프로그램이 읽는다 */
export function Toast({ note }: { note: ToastNote | null }) {
  return (
    <div role="status" aria-live="polite" aria-label="알림">
      {note !== null && (
        <p className={`fixed bottom-6 left-1/2 z-60 flex w-max max-w-[calc(100%-32px)] -translate-x-1/2 items-center gap-3 rounded-control px-4 py-3 text-small ${ds.tone.toast}`}>
          <span aria-hidden="true" className={`grid size-4.5 shrink-0 place-items-center rounded-control ${note.ok ? 'bg-positive text-surface' : 'bg-negative text-surface'}`}>
            <Icon name={note.ok ? 'check' : 'x'} size={12} />
          </span>
          <b className="font-semibold">{note.head}</b>
          <span className="text-ink-2">{note.tail}</span>
        </p>
      )}
    </div>
  )
}
