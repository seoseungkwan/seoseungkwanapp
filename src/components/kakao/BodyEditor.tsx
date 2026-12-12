import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { SLOTS } from '@/lib/kakao/template'
import { KEY } from './panes/settings/ui'

// 문구 글 칸과 넣을 수 있는 칸 칩(spec kakao-alimtalk AC-11305.2 · AC-11322.1). 안 탭 '문구'와 미리 보기의 [문구 고치기]가 함께 쓴다.
// 칩은 커서 자리(고른 글이 있으면 그 글 대신)에 들어가고, 글 칸에 들어간 적이 없으면 맨 뒤다. 문구가 바뀌면 부르는 쪽이 key를 바꾼다
export function BodyEditor({
  title,
  body,
  slotTitle,
  height,
  locked,
  onBody,
}: {
  /** 글 칸 이름(화면에 보인다) */
  title: string
  body: string
  /** 칩 위 이름 줄. 없으면 칩만 보인다 */
  slotTitle?: ReactNode
  /** 글 칸 높이 클래스 */
  height: string
  /** 저장하는 중이라 고칠 수 없다 */
  locked: boolean
  onBody(next: string): void
}) {
  const slotsId = useId()
  const area = useRef<HTMLTextAreaElement>(null)
  const visited = useRef(false)
  /** 칸을 넣은 뒤 커서를 둘 자리 */
  const caret = useRef<number | null>(null)

  const putSlot = (slot: string) => {
    const box = area.current
    if (box === null || locked) return
    const end = body.length
    const [from, to] = visited.current ? [box.selectionStart, box.selectionEnd] : [end, end]
    const text = `{${slot}}`
    caret.current = from + text.length
    onBody(body.slice(0, from) + text + body.slice(to))
  }
  useLayoutEffect(() => {
    const at = caret.current
    if (at === null) return
    caret.current = null
    area.current?.focus()
    area.current?.setSelectionRange(at, at)
  }, [body])

  return (
    <>
      <label className="grid gap-1.5">
        <span className={KEY}>{title}</span>
        <textarea
          ref={area}
          className={`${ds.input} block ${height} resize-y py-2`}
          value={body}
          onFocus={() => {
            visited.current = true
          }}
          onChange={(event) => {
            if (!locked) onBody(event.target.value)
          }}
        />
      </label>
      <div role="group" aria-label={slotTitle ? undefined : '넣을 수 있는 칸'} aria-labelledby={slotTitle ? slotsId : undefined} className="grid gap-1.5">
        {slotTitle && (
          <span id={slotsId} className={KEY}>
            {slotTitle}
          </span>
        )}
        <span className="flex flex-wrap gap-1.5">
          {SLOTS.map((slot) => (
            <button key={slot} type="button" className={`${ds.chip.accent} ${ds.focusRing} cursor-pointer`} onClick={() => putSlot(slot)}>
              {`{${slot}}`}
            </button>
          ))}
        </span>
      </div>
    </>
  )
}
