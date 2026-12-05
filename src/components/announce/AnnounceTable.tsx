'use client'

import Link from 'next/link'
import type { MouseEvent } from 'react'
import { look } from '@/components/library/look'
import { ds } from '@/components/ui/classes'
import { dayText, type Announcement, type ReadInfo } from '@/lib/announce/announce'
import { ClipIcon, PinIcon, PlusIcon } from './parts/icons'

// 공지사항 표 (spec announce AC-2755.1·AC-2755.2·AC-2755.3·AC-2756.1·AC-2757.1, 승인 시안 listHtml·rowHtml의 .tb).
// 줄은 부르는 쪽이 listOrder로 세운 차례 그대로 그린다. 제목 칸: (고정) 칩 '고정'(압정) · 제목 링크(안 읽음 600 · 읽음 500) ·
// (파일) 클립 + 수(말풍선 '붙은 파일 {n}개', 화면 읽기 '개 파일 붙음') · (안 읽음) 칩 '새 글'. 관리자 자기 로그인(showReads)만 '읽은 의원' 칸
// ('{읽은 수} / {전체}', 화면 읽기 '{전체}곳 가운데 {읽은 수}곳 읽음', 오른쪽 맞춤 104px) · 올린 날(120px). 방금 올린 줄은 옅은 파랑이다.
// 줄 어디를 눌러도 그 글이 열린다(제목 링크는 키보드·새 탭 열기용 — 보조 키와 함께 누르면 브라우저에 맡긴다. 줄마다 미리 읽지 않는다). 감싸개가 옆으로 밀린다(폰 전용 모양 없음)

type AnnounceTableProps = {
  items: readonly Announcement[]
  reads: ReadonlyMap<string, ReadInfo>
  showReads: boolean
  freshId: string | null
  onOpen(id: string): void
  onNew(): void
}

export const articleHref = (id: string) => `/announce?id=${encodeURIComponent(id)}`

/** 같은 속성 클래스 하나를 바꾼다(겹치면 어느 쪽이 이길지 모르므로 더하지 않고 바꾼다) */
const swap = (classes: string, from: string, to: string) =>
  classes
    .split(' ')
    .map((c) => (c === from ? to : c))
    .join(' ')
// 제목 칸만 줄바꿈(위아래 11px — 시안 td.tc), 읽은 의원 칸은 보조 글자색(시안 td.num.sub)
const TITLE_CELL = `${swap(look.td, 'whitespace-nowrap', 'whitespace-normal')} py-2.75`
const READS_CELL = swap(look.tdNum, 'text-ink', 'text-ink-2')
const TITLE_LINK = `rounded-control text-body wrap-anywhere text-ink no-underline underline-offset-3 hover:underline ${ds.focusRing}`

export function AnnounceTable({ items, reads, showReads, freshId, onOpen, onNew }: AnnounceTableProps) {
  return (
    <div className={`${look.panel} mt-4`}>
      <div className={look.tableWrap}>
        <table aria-label="공지사항 글" className={look.table}>
          <thead>
            <tr>
              <th scope="col" className={look.th}>
                제목
              </th>
              {showReads && (
                <th scope="col" className={`${look.thNum} w-26`}>
                  읽은 의원
                </th>
              )}
              <th scope="col" className={`${look.th} w-30`}>
                올린 날
              </th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <EmptyRow showReads={showReads} onNew={onNew} />
            ) : (
              items.map((item) => (
                <Row key={item.id} item={item} info={showReads ? reads.get(item.id) : undefined} showReads={showReads} fresh={item.id === freshId} onOpen={onOpen} />
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** 빈 목록 — 칸 전체를 잇는 한 줄(관리자는 [새 공지]까지) */
function EmptyRow({ showReads, onNew }: { showReads: boolean; onNew(): void }) {
  return (
    <tr>
      <td colSpan={showReads ? 3 : 2} className="px-5 py-8 whitespace-normal">
        {showReads ? (
          <>
            <b className="block text-subtitle font-semibold text-ink">아직 올린 공지가 없어요</b>
            <p className="mt-1 text-muted">[새 공지]로 첫 공지를 올려 보세요. 올린 공지는 모든 의원의 원장님이 여기서 봐요.</p>
            <button type="button" onClick={onNew} className={`mt-4 ${look.primary}`}>
              <PlusIcon />
              새 공지
            </button>
          </>
        ) : (
          <>
            <b className="block text-subtitle font-semibold text-ink">아직 공지가 없어요</b>
            <p className="mt-1 text-muted">관리자가 공지를 올리면 여기에 보여요.</p>
          </>
        )}
      </td>
    </tr>
  )
}

type RowProps = { item: Announcement; info: ReadInfo | undefined; showReads: boolean; fresh: boolean; onOpen(id: string): void }

function Row({ item, info, showReads, fresh, onOpen }: RowProps) {
  const fileCount = item.files.length
  // 보조 키(새 탭·새 창)나 가운데 단추로 누른 링크는 브라우저에 맡긴다 — 줄 열기로 넘기지 않는다
  const onLink = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      event.stopPropagation()
      return
    }
    event.preventDefault()
  }
  return (
    <tr onClick={() => onOpen(item.id)} className={`${look.row} cursor-pointer ${fresh ? 'bg-accent-soft' : ''}`}>
      <td className={TITLE_CELL}>
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
          {item.pinned && (
            <span className={ds.chip.neutral}>
              <PinIcon />
              고정
            </span>
          )}
          <Link href={articleHref(item.id)} prefetch={false} onClick={onLink} className={`${TITLE_LINK} ${item.unread ? 'font-semibold' : 'font-medium'}`}>
            {item.title}
          </Link>
          {fileCount > 0 && (
            <span title={`붙은 파일 ${fileCount}개`} className="inline-flex items-center gap-0.5 text-small whitespace-nowrap text-muted">
              <ClipIcon />
              {fileCount}
              <span className="sr-only">개 파일 붙음</span>
            </span>
          )}
          {item.unread && <span className={ds.chip.accent}>새 글</span>}
        </span>
      </td>
      {showReads && (
        <td className={READS_CELL}>
          {info && (
            <>
              <span aria-hidden="true">{`${info.read.length} / ${info.total}`}</span>
              <span className="sr-only">{`${info.total}곳 가운데 ${info.read.length}곳 읽음`}</span>
            </>
          )}
        </td>
      )}
      <td className={look.tdSub}>{dayText(item.createdAt)}</td>
    </tr>
  )
}
