'use client'

import Link from 'next/link'
import { useRef, useState, type MouseEvent } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { look } from '@/components/library/look'
import { ds } from '@/components/ui/classes'
import { fullText, type AnnounceFile, type Announcement, type ReadInfo } from '@/lib/announce/announce'
import { downloadAnnounceFile } from '@/lib/storage/announce'
import { BodyText } from './parts/BodyText'
import { FileList } from './parts/FileList'
import { BackIcon, PinIcon } from './parts/icons'
import { ReadPanel } from './ReadPanel'

// 글 읽기 (spec announce AC-2755.3·AC-2755.4·AC-2756.6·AC-2757.2, design.md 6절 Article, 승인 시안 readHtml · ?s=read·admin-read: 글 폭 800).
// 차례: [목록으로] → 머리(고정 칩 · h1 · '{M}월 {D}일 ({요일}) {HH:mm} 올림'(+ · 고침) | 관리자 오른쪽 위 [고치기] [지우기]) →
// (관리자 자기 로그인) 읽은 의원 칸 → 내용(글자 노드, http·https만 새 창 링크) → (받기 실패 카드) → 붙은 파일 칸(위 24px).
// [받기]는 파일마다 한 번만(기다리는 동안 다시 눌러도 안 부름), 실패면 붙은 파일 칸 바로 위에 E-ANNOUNCE-DOWNLOAD-FAILED 카드다.
// [목록으로]는 같은 탭에서 router.push(부르는 쪽 onBack)로 돌아간다 — 보조 키와 함께 누르면 브라우저(새 탭)에 맡긴다.
// 글마다 새로 그린다(부르는 쪽이 key=id) — 앞 글의 받기 상태가 남지 않게

type ArticleProps = {
  item: Announcement
  /** 관리자 자기 로그인의 읽은 의원(없으면 칸을 그리지 않는다) */
  info: ReadInfo | undefined
  canWrite: boolean
  onBack(): void
  onEdit(): void
  onDelete(): void
}

const BACK = `-ml-1 inline-flex h-7 items-center gap-1 rounded-control px-1 text-body font-medium whitespace-nowrap text-accent no-underline underline-offset-3 hover:underline ${ds.focusRing}`

export function Article({ item, info, canWrite, onBack, onEdit, onDelete }: ArticleProps) {
  const busy = useRef<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [downloadFailed, setDownloadFailed] = useState(false)

  async function download(file: AnnounceFile) {
    if (busy.current !== null) return
    busy.current = file.id
    setBusyId(file.id)
    setDownloadFailed(false)
    try {
      await downloadAnnounceFile(file)
    } catch {
      setDownloadFailed(true)
    } finally {
      busy.current = null
      setBusyId(null)
    }
  }

  const back = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
    event.preventDefault()
    onBack()
  }

  return (
    <article className="max-w-200 min-w-0">
      <div className="mb-3">
        <Link href="/announce" prefetch={false} onClick={back} className={BACK}>
          <BackIcon />
          목록으로
        </Link>
      </div>
      <header className="flex items-start justify-between gap-4 border-b border-line pb-4">
        <div className="min-w-0">
          {item.pinned && (
            <div className="mb-1.5 flex gap-1.5">
              <span className={ds.chip.neutral}>
                <PinIcon />
                고정
              </span>
            </div>
          )}
          <h1 className="text-title font-semibold wrap-anywhere text-ink">{item.title}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-small text-muted">
            <span>{`${fullText(item.createdAt)} 올림`}</span>
            {item.editedAt !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>{`${fullText(item.editedAt)} 고침`}</span>
              </>
            )}
          </p>
        </div>
        {canWrite && (
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={onEdit} className={look.buttonSmall}>
              고치기
            </button>
            <button type="button" onClick={onDelete} className={look.dangerSmall}>
              지우기
            </button>
          </div>
        )}
      </header>
      {canWrite && info && <ReadPanel info={info} />}
      <BodyText text={item.body} className="mt-5" />
      {downloadFailed && (
        <div className="mt-6">
          <ErrorCard code="E-ANNOUNCE-DOWNLOAD-FAILED" />
        </div>
      )}
      <FileList files={item.files} busyId={busyId} onDownload={(file) => void download(file)} heading="h2" className={downloadFailed ? 'mt-3' : 'mt-6'} />
    </article>
  )
}
