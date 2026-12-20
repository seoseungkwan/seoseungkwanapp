'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { BodyText } from '@/components/announce/parts/BodyText'
import { FileList } from '@/components/announce/parts/FileList'
import { PinIcon } from '@/components/announce/parts/icons'
import { ErrorCard } from '@/components/common/ErrorCard'
import { keepTabInside, useEscape, useReturnFocus } from '@/components/library/dialogBits'
import { look } from '@/components/library/look'
import { ds } from '@/components/ui/classes'
import { fullText, type AnnounceFile, type Announcement } from '@/lib/announce/announce'
import { downloadAnnounceFile } from '@/lib/storage/announce'

// 뜨는 창 한 장 (spec announce REQ-2758 AC-2758.1·2·3·5·7, design.md 6절 '켜 둔 동안', 승인 시안 popHtml · .dlg.pop).
// 켤 때와 켜 둔 동안 같은 모양이다. 위 줄 칩 '새 공지' · (고정이면) '고정' · 오른쪽 '{i} / {전체}'(한 글이어도 늘, 화면 읽기 '공지 {전체}개 가운데 {i}번째')
// → 제목 h2 · 올린 날 줄(고쳤으면 '·' 고친 날) → 내용 칸(공지 내용 — 길면 그 칸만 밀림, 최대 360px) → 붙은 파일(h3, 창 모양) → (받기 실패 카드)
// → 아래 줄 왼쪽 안내 · [다음에 보기] [확인](주 단추). 폭 600, 화면 높이 − 64까지.
// 바깥(가림막)을 눌러도 닫히지 않는다. Esc는 [다음에 보기]와 같다. Tab은 창 안에서만 돈다. 열리면·다음 글로 바뀌면 초점은 [확인].
// 단 뜰 때 글 칸(글을 치는 input·textarea·편집 칸)에 초점이 있었으면 초점은 창 자체다 — 치던 스페이스·엔터가 [확인]을 누르지 않게(AC-2758.1).
// 그렇게 뜬 창은 다음 글로 바뀌어도(다른 탭의 [확인]) 초점이 창 자체에 있으면 그대로 두고, 원장이 창 안 단추로 옮겼으면 [확인]으로 간다.
// 닫히면(빠지면) 열릴 때 초점이 있던 곳으로 돌린다. 창·가림막은 인쇄되지 않는다(print:hidden).
// 다른 창이 열려 있는지 보는 AnnounceLive가 이 창은 빼고 보도록 data-announce-popup을 단다.
// [받기]는 글 읽기와 같은 저장 함수 downloadAnnounceFile — 받는 동안 그 단추는 기다림(다시 눌러도 또 부르지 않음), 실패면 단추 줄 바로 위에
// E-ANNOUNCE-DOWNLOAD-FAILED 카드(다시 받거나 다음 글로 가면 사라짐). 폰 전용 모양은 없다

type AnnouncePopupProps = {
  item: Announcement
  /** 지금 글 자리(0부터) */
  index: number
  /** 창에 든 글 수 */
  total: number
  onOk(): void
  onLater(): void
}

// 글을 치는 칸이 아닌 input 종류 — 여기에 초점이 있었으면 그대로 [확인]에 초점
const NOT_TEXT = new Set(['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'range', 'color', 'image', 'hidden'])

/** 원장이 글을 치던 칸인가(input 글 종류 · textarea · 편집 칸) */
function isTextEntry(el: Element | null): boolean {
  if (el instanceof HTMLTextAreaElement) return true
  if (el instanceof HTMLInputElement) return !NOT_TEXT.has(el.type)
  return el instanceof HTMLElement && el.closest('[contenteditable]:not([contenteditable="false"])') !== null
}

const SCRIM = `fixed inset-0 z-40 ${ds.tone.scrim} print:hidden`
// 시안 .dlg.pop은 overflow: hidden이지만, 낮은 화면(1366×768)에서 파일이 많으면 단추 줄이 잘려 창 전체를 세로로 밀리게 한다
const BOX = `fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100vh-64px)] w-150 max-w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto p-6 outline-none ${look.layer} print:hidden`
// 시안 .pop-body: 줄어들 수는 있고 늘지는 않음 · 최소 88 · 최대 360 · 세로 밀림 · 1px line · 4px · 안쪽 12px 16px
const BODY = `min-h-22 max-h-90 shrink grow-0 basis-auto overflow-y-auto rounded-control border border-line px-4 py-3 ${ds.focusRing}`

export function AnnouncePopup({ item, index, total, onOk, onLater }: AnnouncePopupProps) {
  const titleId = useId()
  const okRef = useRef<HTMLButtonElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  // 뜰 때 글 칸에 치던 중이었나 — 처음 그릴 때 한 번만 본다(초점을 옮기기 전)
  const [fromTyping] = useState(() => typeof document !== 'undefined' && isTextEntry(document.activeElement))
  const busyRef = useRef<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [failedFor, setFailedFor] = useState<string | null>(null)

  useReturnFocus()
  useEscape(onLater, false)
  useEffect(() => {
    const box = boxRef.current
    // 치던 중 뜬 창: 초점이 아직 창 밖(치던 칸)이거나 창 자체면 창 자체에 둔다
    if (fromTyping && box && (document.activeElement === box || !box.contains(document.activeElement))) {
      box.focus()
      return
    }
    okRef.current?.focus()
  }, [item.id, index, fromTyping])

  async function download(file: AnnounceFile) {
    if (busyRef.current !== null) return
    busyRef.current = file.id
    setBusyId(file.id)
    setFailedFor(null)
    try {
      await downloadAnnounceFile(file)
    } catch {
      setFailedFor(item.id)
    } finally {
      busyRef.current = null
      setBusyId(null)
    }
  }

  return (
    <>
      <div data-scrim aria-hidden="true" className={SCRIM} />
      <div ref={boxRef} role="dialog" aria-modal="true" aria-labelledby={titleId} data-announce-popup tabIndex={-1} onKeyDown={keepTabInside} className={BOX}>
        <div className="flex items-center gap-1.5">
          <span className={ds.chip.accent}>새 공지</span>
          {item.pinned && (
            <span className={ds.chip.neutral}>
              <PinIcon />
              고정
            </span>
          )}
          <span aria-hidden="true" className="ml-auto text-small text-muted tabular-nums">{`${index + 1} / ${total}`}</span>
          <span className="sr-only">{`공지 ${total}개 가운데 ${index + 1}번째`}</span>
        </div>
        <div>
          <h2 id={titleId} className="text-title font-semibold wrap-anywhere text-ink">
            {item.title}
          </h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-small text-muted">
            <span>{`${fullText(item.createdAt)} 올림`}</span>
            {item.editedAt !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>{`${fullText(item.editedAt)} 고침`}</span>
              </>
            )}
          </p>
        </div>
        <BodyText text={item.body} tabIndex={0} aria-label="공지 내용" className={BODY} />
        <FileList files={item.files} busyId={busyId} onDownload={(file) => void download(file)} heading="h3" compact />
        {failedFor === item.id && <ErrorCard code="E-ANNOUNCE-DOWNLOAD-FAILED" />}
        <div className="flex flex-none items-center justify-between gap-3">
          <p className={ds.help}>[다음에 보기]를 누르면 다음에 웹앱을 켤 때 다시 떠요.</p>
          <div className="flex flex-none gap-2">
            <button type="button" onClick={onLater} className={look.button}>
              다음에 보기
            </button>
            <button ref={okRef} type="button" onClick={onOk} className={look.primary}>
              확인
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
