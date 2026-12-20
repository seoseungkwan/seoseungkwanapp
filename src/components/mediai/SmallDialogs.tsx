'use client'

import { useCallback, useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { keepTabInside, useEscape, useReturnFocus } from '@/components/library/dialogBits'
import { look } from '@/components/library/look'
import { ds } from '@/components/ui/classes'
import { closeLeft, dropDoc, listNotes, saveNote, writeAnswer } from '@/lib/storage/mediai'
import type { DocRow, LeftRow, NoteRow } from '@/types/mediai'
import { AGAIN, errorLine, READ_FAILED } from './texts'

// 메뉴얼 관리의 창들(specs/mediai REQ-13006, design.md 7절 SmallDialogs): 창 틀 Dialog(메뉴얼 넣기 창도 쓴다) · 빼기 · 답 적기 · 직접 적은 답 고치기.
// 저장이 실패하면 창과 적은 글을 그대로 두고 창 안 빨간 글로 알린다(AC-13006.6)

const TITLE_MAX = 120
const ANSWER_MAX = 1000
const area = `min-h-30 w-full min-w-0 resize-y rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink hover:border-muted read-only:text-muted focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-hidden`

/** 창 안 빨간 글 */
export const Failure = ({ text }: { text: string }) => (
  <p role="alert" className="text-small text-negative">
    {text}
  </p>
)

type DialogProps = {
  title: string
  kind?: 'dialog' | 'alertdialog'
  /** 창 너비 클래스(통째로) */
  width: string
  /** 저장하는 중: Esc · 바깥 누름으로 닫히지 않는다 */
  busy: boolean
  /** 적은 글이 있음: 바깥을 눌러도 닫히지 않는다 */
  written?: boolean
  onClose(): void
  children: ReactNode
}

/**
 * 창 틀. 열리면 data-first가 붙은 것(없으면 창 자체)이 초점을 받고, Tab은 창 안에서만 돌고, 닫히면 연 단추로 돌아간다.
 * 초점을 가진 것이 창에서 사라지면 창 자체가 초점을 받는다
 */
export function Dialog({ title, kind = 'dialog', width, busy, written = false, onClose, children }: DialogProps) {
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)

  useReturnFocus()
  useEscape(onClose, busy)
  useEffect(() => {
    const first = panel.current?.querySelector<HTMLElement>('[data-first]') ?? panel.current
    first?.focus()
  }, [])
  useEffect(() => {
    if (document.activeElement === null || document.activeElement === document.body) panel.current?.focus()
  })

  return (
    <>
      <div
        data-scrim
        aria-hidden="true"
        onMouseDown={(event: MouseEvent) => event.preventDefault()}
        onClick={busy || written ? undefined : onClose}
        className={`fixed inset-0 z-40 ${ds.tone.scrim}`}
      />
      <div
        ref={panel}
        role={kind}
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={keepTabInside}
        className={`fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100vh-32px)] max-w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto p-6 outline-hidden ${width} ${look.layer}`}
      >
        <h2 id={titleId} className="text-subtitle font-semibold wrap-anywhere text-ink">
          {title}
        </h2>
        {children}
      </div>
    </>
  )
}

/** 저장 하나: 두 번 누르지 않게 막고, 실패하면 창 안 글. 창이 빠진 뒤 온 답은 버린다 */
export function useSave(onDone: () => void) {
  const live = useRef(true)
  const sending = useRef(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  /** name = 누른 단추(기다림 모양을 보일 자리) */
  async function save(name: string, run: () => Promise<void>) {
    if (sending.current) return
    sending.current = true
    setBusy(name)
    setFailure(null)
    try {
      await run()
      if (live.current) onDone()
    } catch (error) {
      if (live.current) setFailure(errorLine(error, 'E-MEDIAI-SAVE'))
    } finally {
      sending.current = false
      if (live.current) setBusy(null)
    }
  }
  return { busy, failure, save }
}

// ── 빼기 ──────────────────────────────────────────────

export function DropDialog({ doc, onDone, onClose }: { doc: DocRow; onDone(): void; onClose(): void }) {
  const { busy, failure, save } = useSave(onDone)
  const waiting = busy !== null
  return (
    <Dialog title={`'${doc.name}'을(를) 뺄까요?`} kind="alertdialog" width="w-100" busy={waiting} onClose={onClose}>
      <p className="text-ink-2">빼면 모든 병원에서 이 메뉴얼로 답하지 않아요.</p>
      {failure && <Failure text={failure} />}
      <div className="flex justify-end gap-2">
        <button data-first type="button" aria-disabled={waiting || undefined} onClick={() => !waiting && onClose()} className={look.button}>
          취소
        </button>
        <button type="button" aria-busy={waiting || undefined} onClick={() => void save('drop', () => dropDoc(doc.id))} className={look.danger}>
          빼기
        </button>
      </div>
    </Dialog>
  )
}

// ── 답 적기 ──────────────────────────────────────────────

export function AnswerDialog({ left, onDone, onClose }: { left: LeftRow; onDone(): void; onClose(): void }) {
  const id = useId()
  const [title, setTitle] = useState(() => Array.from(left.text).slice(0, TITLE_MAX).join('').trim())
  const [text, setText] = useState('')
  const { busy, failure, save } = useSave(onDone)
  const waiting = busy !== null
  return (
    <Dialog title="답 적기" width="w-140" busy={waiting} written={text.trim() !== ''} onClose={onClose}>
      <p className="max-h-30 overflow-y-auto wrap-anywhere text-ink-2">{left.text}</p>
      <div className={look.field}>
        <label htmlFor={`${id}title`} className={look.label}>
          제목
        </label>
        <input
          data-first
          id={`${id}title`}
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={TITLE_MAX}
          readOnly={waiting}
          autoComplete="off"
          aria-describedby={`${id}help`}
          className={look.input}
        />
        <p id={`${id}help`} className={look.help}>
          제목은 모든 병원에 보여요. 사람 이름이 있으면 지워 주세요.
        </p>
      </div>
      <div className={look.field}>
        <label htmlFor={`${id}text`} className={look.label}>
          답
        </label>
        <textarea id={`${id}text`} value={text} onChange={(event) => setText(event.target.value)} maxLength={ANSWER_MAX} readOnly={waiting} className={area} />
      </div>
      {failure && <Failure text={failure} />}
      <div className="flex gap-2">
        <button type="button" aria-busy={busy === 'close' || undefined} onClick={() => void save('close', () => closeLeft(left.id))} className={`${look.danger} mr-auto`}>
          답 없이 치우기
        </button>
        <button type="button" aria-disabled={waiting || undefined} onClick={() => !waiting && onClose()} className={look.button}>
          취소
        </button>
        <button
          type="button"
          disabled={title.trim() === '' || text.trim() === ''}
          aria-busy={busy === 'save' || undefined}
          onClick={() => void save('save', () => writeAnswer(left.id, title.trim(), text.trim()))}
          className={look.primary}
        >
          저장
        </button>
      </div>
    </Dialog>
  )
}

// ── 직접 적은 답 ──────────────────────────────────────────────

/** 저장하면 그 답의 꼭지 id가 바뀐다 → 저장할 때마다 목록을 다시 받고, 저장하지 않은 다른 칸의 글은 남긴다. 모두 빠지면 닫힌다 */
export function NotesDialog({ onChanged, onClose }: { onChanged(): void; onClose(): void }) {
  const id = useId()
  const turn = useRef(0)
  const sending = useRef(false)
  const [notes, setNotes] = useState<NoteRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<string | null>(null)
  const [failure, setFailure] = useState<{ id: string; text: string } | null>(null)

  const read = useCallback(async () => {
    const mine = ++turn.current
    try {
      const rows = await listNotes()
      if (mine !== turn.current) return null
      setNotes(rows)
      setFailed(false)
      return rows
    } catch {
      if (mine !== turn.current) return null
      setNotes(null)
      setFailed(true)
      return null
    }
  }, [])
  useEffect(() => {
    void read()
    return () => {
      turn.current += 1
    }
  }, [read])

  const textOf = (note: NoteRow) => drafts[note.id] ?? note.body
  const changed = (note: NoteRow) => textOf(note).trim() !== note.body.trim()

  async function save(note: NoteRow) {
    if (sending.current || !changed(note)) return
    sending.current = true
    setSaving(note.id)
    setFailure(null)
    const problem = await saveNote(note.id, textOf(note).trim()).then(
      () => null,
      (error: unknown) => errorLine(error, 'E-MEDIAI-SAVE'),
    )
    let rows: NoteRow[] | null = null
    if (problem === null) {
      onChanged()
      rows = await read()
    } else setFailure({ id: note.id, text: problem })
    sending.current = false
    setSaving(null)
    if (rows?.length === 0) onClose()
  }

  return (
    <Dialog title="직접 적은 답" width="w-140" busy={saving !== null} written={notes?.some(changed) ?? false} onClose={onClose}>
      <p className="text-small text-muted">글을 모두 지우고 저장하면 그 답을 빼요.</p>
      {failed && (
        <div className="flex items-center gap-3">
          <Failure text={READ_FAILED} />
          <button type="button" onClick={() => void read()} className={look.buttonSmall}>
            {AGAIN}
          </button>
        </div>
      )}
      {notes?.map((note, i) => (
        <div key={i} className={look.field}>
          <label htmlFor={`${id}${i}`} className={`${look.label} wrap-anywhere`}>
            {note.title}
          </label>
          <textarea
            id={`${id}${i}`}
            value={textOf(note)}
            onChange={(event) => setDrafts((now) => ({ ...now, [note.id]: event.target.value }))}
            maxLength={ANSWER_MAX}
            readOnly={saving === note.id}
            className={area}
          />
          {failure?.id === note.id && <Failure text={failure.text} />}
          <button
            type="button"
            aria-label={`${note.title} 저장`}
            aria-disabled={!changed(note) || undefined}
            aria-busy={saving === note.id || undefined}
            onClick={() => void save(note)}
            className={`${look.buttonSmall} justify-self-end`}
          >
            저장
          </button>
        </div>
      ))}
      <div className="flex justify-end">
        <button type="button" aria-disabled={saving !== null || undefined} onClick={() => saving === null && onClose()} className={look.button}>
          닫기
        </button>
      </div>
    </Dialog>
  )
}
