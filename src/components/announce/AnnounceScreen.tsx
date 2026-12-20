'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { useShortNotice } from '@/components/library/ShortNotice'
import { look } from '@/components/library/look'
import { NoticeSwitch } from '@/components/shell/NoticeSwitch'
import { useReadOnly } from '@/components/shell/viewing'
import { PageHeadline } from '@/components/ui/PageHeadline'
import { Toast } from '@/components/ui/Toast'
import { listOrder, type Announcement } from '@/lib/announce/announce'
import { announceLive, requestAnnounceCheck } from '@/lib/announce/live'
import { markAnnouncementRead } from '@/lib/storage/announce'
import { AnnounceTable, articleHref } from './AnnounceTable'
import { Article } from './Article'
import { DeleteDialog } from './DeleteDialog'
import { PlusIcon } from './parts/icons'
import { useAnnounce } from './useAnnounce'
import { WriteDialog } from './WriteDialog'

// 공지사항 화면 (spec announce REQ-2755·REQ-2756·REQ-2757, design.md 6절 AnnounceScreen, 승인 시안 docs/mockups/announce/index.html listHtml·readHtml).
// 주소 ?id=가 있고 그 글이 목록에 있으면 글 읽기, 아니면 목록이다(없는 id면 목록). 줄을 누르면 router.push('/announce?id=')로 같은 탭에서 열리고
// 목록은 다시 읽지 않는다. 안 읽은 글을 열면(읽기만이 아닐 때) 읽음 함수 한 번 → 그 줄·탭 숫자에서 빼고 켜 둔 동안 확인에 다시 확인을 부탁한다.
// 쓰기·읽은 의원은 관리자 자기 로그인(canWrite = isAdmin && !보는 중)만 — 원장·보는 중에는 [새 공지]·[고치기]·[지우기]·읽은 의원 칸·표 아래 줄이 없고
// readClinics도 부르지 않으며, 보는 중에는 글을 열어도 읽음 함수를 부르지 않는다. 읽는 중에는 h1·안내만, 못 읽으면 카드(640) + [다시 읽기].
// 다른 곳(뜨는 창·다른 탭)에서 안 읽음이 바뀌면(announceLive) 지금 표와 다를 때만 표를 그대로 둔 채 조용히 다시 읽는다.
// 공지사항은 모든 의원이 같은 하나다 — 병원 id를 다루지 않는다. 화면 글자는 requirements.md '화면 글자' 그대로다. 폰 전용 모양은 없다
// 목록 보기의 제목 줄(제목 · [새 공지] · 안내 글) 바로 아래에 공지 안 메뉴 [고시·공지 | 공지사항](specs/tab-tidy AC-16902.4, 둘 다 보일 때만). 글 읽기에는 없다

const LEAD = '관리자가 올린 안내를 여기서 봐요.'
const FOOT =
  "올린 공지는 모든 의원의 원장님이 봐요(데스크에게는 보이지 않아요). '읽은 의원'은 읽은 의원 수 / 글을 올린 때 가입해 있던 의원 수예요. 누가 읽었는지와 고치기·지우기는 글을 열면 있어요. 파일은 5개까지, 한 파일에 50MB까지 붙일 수 있어요."
const LIST_HREF = '/announce'

type Dialog = { kind: 'write'; item: Announcement | null } | { kind: 'delete'; item: Announcement } | null

/** 서버에서 그릴 때는 안 읽은 id를 모른다 */
const NO_LIVE = () => null

/** 두 id 묶음이 같은가(차례 상관없음) */
function sameIds(a: ReadonlySet<string>, b: readonly string[]): boolean {
  const set = new Set(b)
  return set.size === a.size && [...set].every((id) => a.has(id))
}

// 창을 멈췄을 때 짧은 알림 글(그대로)
const STOPPED_EDIT = '저장을 멈췄어요. 고치기 전 글 그대로예요.'
const STOPPED_NEW = '올리기를 멈췄어요. 아무것도 올라가지 않았어요.'

export function AnnounceScreen({ isAdmin }: { isAdmin: boolean }) {
  const readOnly = useReadOnly()
  const canWrite = isAdmin && !readOnly
  const router = useRouter()
  const openId = useSearchParams().get('id')
  const { load, reload, update } = useAnnounce(canWrite)
  const { notice, say } = useShortNotice()
  const liveIds = useSyncExternalStore(announceLive.subscribe, announceLive.get, NO_LIVE)

  const [dialog, setDialog] = useState<Dialog>(null)
  const [freshId, setFreshId] = useState<string | null>(null)

  const items = useMemo(() => (load.status === 'ready' ? listOrder(load.items) : []), [load])
  const current = openId === null ? undefined : items.find((item) => item.id === openId)
  const unreadIds = useMemo(() => new Set(items.filter((item) => item.unread).map((item) => item.id)), [items])

  // 글을 열면 읽음(안 읽은 글 · 읽기만 아님) — 연 동안 한 번. 실패는 알리지 않는다(다음에 다시 뜬다)
  const marked = useRef<string | null>(null)
  const handledLive = useRef<readonly string[] | null>(null)
  const markId = current && current.unread && !readOnly ? current.id : null
  useEffect(() => {
    if (openId === null) marked.current = null
    if (markId === null || marked.current === markId) return
    marked.current = markId
    void markAnnouncementRead(markId).then((ok) => {
      if (!ok) return
      update((list) => list.map((item) => (item.id === markId ? { ...item, unread: false } : item)))
      // 탭 숫자에서 바로 빼고(이 화면이 맞춘 값이라 다시 읽지 않음) 켜 둔 동안 확인에 다시 확인을 부탁한다
      const ids = announceLive.get()
      if (ids !== null) {
        announceLive.set(ids.filter((id) => id !== markId))
        handledLive.current = announceLive.get()
      }
      requestAnnounceCheck()
    })
  }, [openId, markId, update])

  // 다른 곳에서 안 읽음이 바뀜: 지금 표와 다를 때만 표를 그대로 둔 채 조용히 다시 읽는다(같은 값은 한 번만 본다)
  const ready = load.status === 'ready'
  useEffect(() => {
    if (!ready || liveIds === null || liveIds === handledLive.current) return
    handledLive.current = liveIds
    if (!sameIds(unreadIds, liveIds)) void reload()
  }, [ready, liveIds, unreadIds, reload])

  function open(id: string) {
    setFreshId(null)
    router.push(articleHref(id))
  }

  function backToList() {
    router.push(LIST_HREF)
  }

  function openNew() {
    setFreshId(null)
    setDialog({ kind: 'write', item: null })
  }

  async function retry() {
    if (await reload()) say('다시 읽었어요.')
  }

  function saved(id: string, editing: boolean) {
    setDialog(null)
    if (editing) {
      say('고친 내용을 저장했어요.')
    } else {
      setFreshId(id)
      if (openId !== null) router.push(LIST_HREF)
      window.scrollTo(0, 0)
      say('공지를 올렸어요. 모든 의원의 원장님께 보여요.')
    }
    void reload()
  }

  function deleted(item: Announcement) {
    setDialog(null)
    update((list) => list.filter((one) => one.id !== item.id))
    router.push(LIST_HREF)
    say('공지를 지웠어요.')
    void reload()
  }

  const count = items.length
  const unread = unreadIds.size

  return (
    <div className="min-w-0">
      {current ? (
        <Article
          key={current.id}
          item={current}
          info={canWrite && load.status === 'ready' ? load.reads.get(current.id) : undefined}
          canWrite={canWrite}
          onBack={backToList}
          onEdit={() => setDialog({ kind: 'write', item: current })}
          onDelete={() => setDialog({ kind: 'delete', item: current })}
        />
      ) : (
        <>
          <PageHeadline
            size="hero"
            eyebrow="공지사항"
            aside={
              load.status === 'ready' && (count > 0 || canWrite) ? (
                <>
                  {count > 0 && <span className="text-small whitespace-nowrap text-muted">{`글 ${count}개${unread > 0 ? ` · 새 글 ${unread}개` : ''}`}</span>}
                  {canWrite && (
                    <button type="button" onClick={openNew} className={look.primary}>
                      <PlusIcon />
                      새 공지
                    </button>
                  )}
                </>
              ) : undefined
            }
          >
            공지사항
          </PageHeadline>
          <p className="mt-1 text-body text-ink-2">{LEAD}</p>
          <NoticeSwitch />

          {load.status === 'failed' && (
            <>
              <div className="mt-4 max-w-160">
                <ErrorCard code={load.code} />
              </div>
              <div className="mt-3">
                <button type="button" onClick={() => void retry()} className={look.button}>
                  다시 읽기
                </button>
              </div>
            </>
          )}

          {load.status === 'ready' && (
            <>
              <AnnounceTable items={items} reads={load.reads} showReads={canWrite} freshId={freshId} onOpen={open} onNew={openNew} />
              {canWrite && count > 0 && <p className="mt-3 pl-5 text-small text-muted">{FOOT}</p>}
            </>
          )}
        </>
      )}

      {canWrite && dialog?.kind === 'write' && (
        <WriteDialog
          item={dialog.item}
          onSaved={(id) => saved(id, dialog.item !== null)}
          onClose={() => setDialog(null)}
          onStopped={() => say(dialog.item ? STOPPED_EDIT : STOPPED_NEW)}
        />
      )}
      {canWrite && dialog?.kind === 'delete' && <DeleteDialog item={dialog.item} onDone={() => deleted(dialog.item)} onClose={() => setDialog(null)} />}
      {/* 짧은 알림 = 공용 알림 띠(ui-mockb AC-17208.2). 멈춘 일은 정보(i) 그림 */}
      {notice && <Toast key={notice.n} text={notice.text} tone={notice.text === STOPPED_EDIT || notice.text === STOPPED_NEW ? 'info' : 'ok'} />}
    </div>
  )
}
