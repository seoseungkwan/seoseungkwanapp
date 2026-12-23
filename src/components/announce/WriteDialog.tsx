'use client'

import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { keepTabInside, useReturnFocus } from '@/components/library/dialogBits'
import { FileIcon } from '@/components/library/icons'
import { look } from '@/components/library/look'
import { ds } from '@/components/ui/classes'
import {
  BODY_MAX,
  countText,
  draftProblems,
  MAX_FILES,
  mbText,
  pickProblem,
  sizeText,
  TITLE_MAX,
  type AnnounceFile,
  type Announcement,
} from '@/lib/announce/announce'
import { AnnounceError, AnnounceStopped, saveAnnouncement, type AnnounceErrorCode, type AnnounceFill } from '@/lib/storage/announce'
import { ClipIcon } from './parts/icons'

// 새 공지 · 고치기 창 (spec announce REQ-2756 AC-2756.2~AC-2756.7, design.md 6절 WriteDialog, 승인 시안 ?s=write·uploading·too-big·edit의 writeHtml: 폭 640·안쪽 24·칸 사이 20).
// 제목(80자) · 내용(5,000자) · 파일 붙이기(어떤 형식이든 한 번에 하나, 5개까지, 한 파일 50MB까지) · 맨 위에 고정 · [취소] [올리기]|[저장].
// 고치기(item)는 칸이 채워져 열리고 붙은 파일을 빼거나 더할 수 있다(남긴 것 keep · 뺀 것 drop · 새로 고른 것 add로 저장 함수에 넘긴다).
// 폰의 뒤로 가기는 [취소]와 같다(phone-app AC-19304.6) — 올리는 중에는 멈추지도 닫지도 않는다
// 바깥 누름·Esc로는 닫히지 않는다(적은 글이 사라지지 않게) — [취소]로만 닫는다. 너무 큰 파일은 고르자마자 붙이지 않고 그 파일 이름·크기를 단 카드.
// [올리기]|[저장] → 빈칸 검사(칸 아래 오류·aria-invalid·첫 빈 칸에 초점) → saveAnnouncement(진행률 onProgress · 멈춤 AbortController).
// 올리는 중에는 칸이 잠기고 [취소]가 멈춤이다(멈추면 칸 그대로 + onStopped). 실패면 단추 줄 위 그 번호 카드(적은 값 그대로). 창이 빠지면 저장을 멈춘다

type Picked = { key: string; kind: 'old'; file: AnnounceFile } | { key: string; kind: 'new'; file: File }
type Progress = { sent: number; total: number }
type Failure = { code: AnnounceErrorCode; fill?: AnnounceFill }

type WriteDialogProps = {
  /** 고칠 글. null이면 새 공지 */
  item: Announcement | null
  onSaved(id: string): void
  onClose(): void
  onStopped(): void
}

const TEXTAREA = `block min-h-44 w-full min-w-0 resize-y rounded-control border border-line-strong bg-surface px-3 py-2.5 text-body text-ink placeholder:text-muted not-disabled:hover:border-muted focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-hidden aria-invalid:border-negative disabled:cursor-not-allowed disabled:border-line disabled:bg-canvas disabled:text-ink-2`
// 잠긴 칸은 시안 .inp:disabled 그대로(canvas 바탕 · line 테두리 · ink-2 글자, 흐리지 않음) → 자료실 칸 모양에서 40% 흐림만 뺀다
const INPUT = `${look.input
  .split(' ')
  .filter((c) => c !== 'disabled:opacity-40' && c !== 'aria-disabled:opacity-40')
  .join(' ')} disabled:border-line disabled:bg-canvas disabled:text-ink-2`
const COUNT = 'whitespace-nowrap text-caption text-muted tabular-nums'
const X_BUTTON = `inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-control text-muted not-disabled:hover:bg-canvas not-disabled:hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 ${ds.focusRing}`

let serial = 0
const newKey = () => `new-${++serial}`

export function WriteDialog({ item, onSaved, onClose, onStopped }: WriteDialogProps) {
  const editing = item !== null
  const headingId = useId()
  const titleId = useId()
  const bodyId = useId()
  const titleRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const controller = useRef<AbortController | null>(null)
  const mounted = useRef(true)

  const [title, setTitle] = useState(item?.title ?? '')
  const [body, setBody] = useState(item?.body ?? '')
  const [pinned, setPinned] = useState(item?.pinned ?? false)
  const [files, setFiles] = useState<Picked[]>(() => (item?.files ?? []).map((file) => ({ key: file.id, kind: 'old', file })))
  const [pickError, setPickError] = useState<Failure | null>(null)
  const [problems, setProblems] = useState<{ title?: string; body?: string }>({})
  const [progress, setProgress] = useState<Progress | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)

  const uploading = progress !== null
  const full = files.length >= MAX_FILES

  useReturnFocus()
  useEffect(() => {
    titleRef.current?.focus()
    mounted.current = true
    return () => {
      // 창이 빠지면(다른 탭으로 감) 저장을 멈춘다 — 이번에 올린 파일은 저장 함수가 지운다
      mounted.current = false
      controller.current?.abort()
    }
  }, [])

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = '' // 같은 파일을 다시 골라도 바뀜이 오게
    if (!file) return
    const problem = pickProblem(file, files.length)
    if (problem === 'E-ANNOUNCE-FILE-SIZE') {
      setPickError({ code: problem, fill: { file: file.name, size: sizeText(file.size) } })
      return
    }
    if (problem) {
      setPickError({ code: problem })
      return
    }
    setPickError(null)
    setFiles((prev) => [...prev, { key: newKey(), kind: 'new', file }])
  }

  function unpick(key: string) {
    setFiles((prev) => prev.filter((picked) => picked.key !== key))
  }

  async function send() {
    if (uploading) return
    const found = draftProblems({ title, body })
    setProblems(found)
    if (found.title || found.body) {
      ;(found.title ? titleRef.current : bodyRef.current)?.focus()
      return
    }
    const add = files.flatMap((picked) => (picked.kind === 'new' ? [picked.file] : []))
    const keep = files.flatMap((picked) => (picked.kind === 'old' ? [picked.file] : []))
    const kept = new Set(keep.map((file) => file.id))
    const drop = (item?.files ?? []).filter((file) => !kept.has(file.id))
    setFailure(null)
    setProgress({ sent: 0, total: add.reduce((sum, file) => sum + file.size, 0) })
    const stop = new AbortController()
    controller.current = stop
    try {
      const id = await saveAnnouncement(
        { id: item?.id ?? null, title, body, pinned, keep, drop, add },
        {
          signal: stop.signal,
          onProgress: (sent, total) => {
            if (mounted.current && !stop.signal.aborted) setProgress({ sent, total })
          },
        },
      )
      controller.current = null
      if (mounted.current) onSaved(id)
    } catch (error) {
      controller.current = null
      if (!mounted.current) return
      setProgress(null)
      if (error instanceof AnnounceStopped) onStopped()
      else if (error instanceof AnnounceError) setFailure({ code: error.code, fill: error.fill })
      else setFailure({ code: 'E-ANNOUNCE-SAVE-FAILED' })
    }
  }

  function cancel() {
    if (uploading) controller.current?.abort()
    else onClose()
  }

  const percent = progress && progress.total > 0 ? Math.min(100, Math.floor((progress.sent / progress.total) * 100)) : 0
  const titleNote = `${titleId}-note`
  const bodyNote = `${bodyId}-note`
  const doing = editing ? '저장하는 중' : '올리는 중'

  return (
    <>
      {/* 바깥 누름으로 닫지 않는다(적은 글이 사라지지 않게) */}
      <div data-scrim aria-hidden="true" className={`fixed inset-0 z-40 ${ds.tone.scrim}`} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        onKeyDown={keepTabInside}
        className={`fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100vh-32px)] w-160 max-w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 gap-5 overflow-y-auto p-6 ${look.layer}`}
      >
        <h2 id={headingId} className="text-subtitle font-semibold wrap-anywhere text-ink">
          {editing ? '공지 고치기' : '새 공지'}
        </h2>

        <div className={look.field}>
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor={titleId} className={look.label}>
              제목
            </label>
            <span className={COUNT}>{`${title.length} / ${TITLE_MAX}`}</span>
          </div>
          <input
            ref={titleRef}
            id={titleId}
            type="text"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value)
              if (problems.title) setProblems((prev) => ({ ...prev, title: undefined }))
            }}
            maxLength={TITLE_MAX}
            placeholder="예) 도우미 새 판 설치 부탁드려요"
            disabled={uploading}
            autoComplete="off"
            aria-invalid={problems.title ? true : undefined}
            aria-describedby={problems.title ? titleNote : undefined}
            className={INPUT}
          />
          {problems.title && (
            <p id={titleNote} className={look.fieldError}>
              {problems.title}
            </p>
          )}
        </div>

        <div className={look.field}>
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor={bodyId} className={look.label}>
              내용
            </label>
            <span className={COUNT}>{`${countText(body.length)} / ${countText(BODY_MAX)}`}</span>
          </div>
          <textarea
            ref={bodyRef}
            id={bodyId}
            value={body}
            onChange={(event) => {
              setBody(event.target.value)
              if (problems.body) setProblems((prev) => ({ ...prev, body: undefined }))
            }}
            maxLength={BODY_MAX}
            rows={8}
            placeholder="원장님께 알릴 내용을 적어 주세요. 줄바꿈은 그대로 보이고, 인터넷 주소는 눌러 열 수 있게 돼요."
            disabled={uploading}
            aria-invalid={problems.body ? true : undefined}
            aria-describedby={problems.body ? bodyNote : undefined}
            className={TEXTAREA}
          />
          {problems.body && (
            <p id={bodyNote} className={look.fieldError}>
              {problems.body}
            </p>
          )}
        </div>

        <div className={look.field}>
          <div className="flex items-baseline justify-between gap-2">
            <span className={look.label}>
              파일 붙이기 <span className={look.labelHint}>선택</span>
            </span>
            <span className={COUNT}>{`${files.length} / ${MAX_FILES}개`}</span>
          </div>
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" disabled={uploading || full} onClick={() => inputRef.current?.click()} className={look.buttonSmall}>
              <ClipIcon />
              파일 고르기
            </button>
            <span className={look.help}>{full ? '5개를 다 붙였어요. 더 붙이려면 하나를 빼 주세요.' : '어떤 파일이든 돼요. 5개까지, 한 파일에 50MB까지.'}</span>
          </div>
          <input ref={inputRef} type="file" hidden tabIndex={-1} onChange={choose} />
          {files.length > 0 && (
            <ul className="m-0 list-none rounded-control border border-line p-0">
              {files.map((picked) => (
                <li key={picked.key} className="flex h-10 items-center gap-2 border-b border-line pr-1 pl-3 text-small last:border-b-0">
                  <FileIcon className="shrink-0 text-muted" />
                  <span title={picked.file.name} className="min-w-0 flex-1 truncate text-ink">
                    {picked.file.name}
                  </span>
                  <span className="whitespace-nowrap text-muted">{sizeText(picked.file.size)}</span>
                  <button type="button" aria-label={`${picked.file.name} 빼기`} disabled={uploading} onClick={() => unpick(picked.key)} className={X_BUTTON}>
                    <Icon name="x" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {pickError && <ErrorCard code={pickError.code} fill={pickError.fill} />}
        </div>

        <label className="flex cursor-pointer items-start gap-2.5">
          <span className={`${ds.checkboxWrap} mt-0.75`}>
            <input type="checkbox" checked={pinned} onChange={(event) => setPinned(event.target.checked)} disabled={uploading} className={ds.checkbox} />
            <svg aria-hidden="true" className={ds.checkboxMark} width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="m4 8.5 2.5 2.5 5.5-6" />
            </svg>
          </span>
          <span>
            <span className="block text-body font-medium text-ink">맨 위에 고정</span>
            <span className={`mt-0.5 block ${look.help}`}>목록 맨 위에 늘 보여요.</span>
          </span>
        </label>

        {progress && (
          <div role="status" className="grid gap-1.5 rounded-control bg-canvas px-4 py-3">
            <div className="flex justify-between gap-3 text-small text-ink-2">
              <b className="font-semibold text-ink">{`${doing}… ${percent}%`}</b>
              {progress.total > 0 && <span>{`${mbText(progress.sent)} / ${mbText(progress.total)}`}</span>}
            </div>
            <div aria-hidden="true" className="h-1.5 overflow-clip rounded-control bg-line">
              <i data-bar className="block h-full bg-accent transition-[width] duration-200 ease-linear" style={{ width: `${percent}%` }} />
            </div>
            <p className={look.help}>다 올라갈 때까지 이 창을 열어 두세요.</p>
          </div>
        )}

        {failure && <ErrorCard code={failure.code} fill={failure.fill} />}

        <div className="mt-1 flex flex-wrap justify-end gap-2">
          <button type="button" data-back-close={uploading ? undefined : ''} onClick={cancel} className={look.button}>
            취소
          </button>
          <button type="button" aria-busy={uploading || undefined} onClick={() => void send()} className={look.primary}>
            {!editing && <Icon name="upload" />}
            {uploading ? `${doing}…` : editing ? '저장' : '올리기'}
          </button>
        </div>
      </div>
    </>
  )
}
