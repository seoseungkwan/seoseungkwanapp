'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useShortNotice } from '@/components/library/ShortNotice'
import { Toast } from '@/components/ui/Toast'
import { LIVE_MS, WAIT_MS, syncQueue, toFetch, type Announcement, type PopupState } from '@/lib/announce/announce'
import { ANNOUNCE_CHECK, addLater, announceLive, readLater, requestAnnounceCheck } from '@/lib/announce/live'
import { listAnnouncements, markAnnouncementRead, unreadAnnouncementIds } from '@/lib/storage/announce'
import { AnnouncePopup } from './AnnouncePopup'

// 켜 둔 동안 공지 확인 + 뜨는 창 (spec announce REQ-2758 AC-2758.1~AC-2758.7, design.md 6절 '켜 둔 동안', ADR-066, 승인 시안 ?s=popup·popup-2·live).
// 앱 틀(AppShell)이 데스크가 아닐 때 늘 그린다(원장·관리자). 띄울 글이 없으면 아무것도 그리지 않는다.
// ── 확인 ── 처음 그릴 때 한 번 · 창이 보이는 동안 60초(LIVE_MS)마다 · 숨겼던 창이 다시 보이면 바로(그 뒤 다시 60초) · '지금 다시 확인' 사건(ANNOUNCE_CHECK).
//   창이 숨겨진 동안은 묻지 않는다. 늦게 온 앞 답은 버린다(차례 번호 — 뒤에 물은 답이 이긴다). 떠나면(빠지면) 더 묻지 않는다.
//   1. unreadAnnouncementIds() — 실패(null)면 숫자·창 모두 그대로
//   2. announceLive.set(안 읽은 id) — 탭 숫자·목록이 듣는다. 다른 의원 보는 중(viewing)이면 여기서 끝(숫자는 관리자 자기 것, 창 없음)
//   3. syncQueue로 지금 창을 맞춘다 — 이미 [확인]한 앞 글은 그대로, 지금 글부터는 안 읽음에 남은 것만(다른 탭에서 읽힌 글은 빠지고,
//      지금 글이 빠지면 다음 글, 남은 게 없으면 알림 없이 닫힘)
//   4. toFetch(안 읽음 − 그 탭의 다음에 보기 − 이미 창에 있는 글)가 있으면 listAnnouncements(그 id) — 실패면 다음 확인에 다시.
//      이 계정에 안 읽은 글(unread 참)만 popupOrder로 창 끝에 더한다(닫혀 있으면 새 창, 열려 있으면 '{i} / {전체}'의 전체가 는다)
// ── 띄우기 ── 창에 글이 있어도 다른 aria-modal 창(쓰기·지우기 확인·입력 창 등, 이 창 자신은 빼고)이 열려 있거나 인쇄 중(beforeprint~afterprint)이면
//   미룬다. 미룬 동안 2초(WAIT_MS)마다 다시 보고, 인쇄가 끝나면 바로 본다. 한 번 뜬 창은 닫힐 때까지 그대로다(인쇄에는 print:hidden으로 안 나옴)
// ── 단추 ── [확인]: 다음 글로(마지막이면 닫고 '새 공지를 모두 읽었어요.') + markAnnouncementRead — 되면 탭 숫자에서 빼고 다시 확인,
//   안 되면 알리지 않는다(서버에 안 읽음 그대로라 다음에 다시 뜬다). [다음에 보기]·Esc: 지금 글부터 남은 글 모두를 그 탭의 다음에 보기(sessionStorage,
//   [로그아웃] 때 지움)에 넣고 닫은 뒤 '다음에 웹앱을 켜면 다시 떠요.'. 닫힌 창도 마지막 글 묶음을 기억해 그 글들은 그 탭에서 다시 가져오지 않는다.
// 데스크·가입 전 글·자기 글은 서버(announce_unread)가 빼고, 데스크에는 이 부품이 없다. 짧은 알림은 자료실과 같은 아래 가운데 2.6초

const CLOSED: PopupState = { queue: [], index: 0 }
/** 이 창 말고 열린 다른 창 */
const OTHER_MODAL = '[aria-modal="true"]:not([data-announce-popup])'

const isOpen = (state: PopupState) => state.index < state.queue.length
/** 같은 글 묶음·같은 자리(바뀐 것 없음) */
const sameState = (a: PopupState, b: PopupState) =>
  a.index === b.index && a.queue.length === b.queue.length && a.queue.every((n, i) => n.id === b.queue[i]?.id)

/** [나중에] 뒤 짧은 알림 글(그대로) */
const LATER_TEXT = '다음에 웹앱을 켜면 다시 떠요.'

export function AnnounceLive({ viewing }: { viewing: boolean }) {
  const [popup, setPopupState] = useState<PopupState>(CLOSED)
  const popupRef = useRef(popup)
  // 이번에 연 창을 띄워도 되는가(다른 창·인쇄를 기다림). 창이 닫히면 거짓으로 돌아간다
  const [ready, setReady] = useState(false)
  const printingRef = useRef(false)
  const lookRef = useRef<() => void>(() => {})
  const mountedRef = useRef(false)
  const { notice, say } = useShortNotice()

  const setPopup = useCallback((next: PopupState) => {
    if (sameState(popupRef.current, next)) return
    popupRef.current = next
    setPopupState(next)
    if (!isOpen(next)) setReady(false)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // 확인: 처음 한 번 · 보이는 동안 60초마다 · 다시 보이면 바로 · 사건이 오면 바로
  useEffect(() => {
    let alive = true
    let turn = 0
    let timer: ReturnType<typeof setInterval> | undefined

    async function check() {
      const mine = ++turn
      const ids = await unreadAnnouncementIds()
      if (!alive || mine !== turn || ids === null) return
      announceLive.set(ids)
      if (viewing) return
      const unread = new Set(ids)
      const synced = syncQueue(popupRef.current, unread, [])
      setPopup(synced)
      const want = toFetch(ids, readLater(), synced)
      if (want.length === 0) return
      let fetched: Announcement[]
      try {
        fetched = await listAnnouncements(want)
      } catch {
        return // 다음 확인에 다시 가져온다
      }
      if (!alive || mine !== turn) return
      const later = readLater()
      const added = fetched.filter((n) => n.unread && unread.has(n.id) && !later.has(n.id))
      if (added.length > 0) setPopup(syncQueue(popupRef.current, unread, added))
    }

    const stop = () => {
      if (timer !== undefined) clearInterval(timer)
      timer = undefined
    }
    const restart = () => {
      stop()
      timer = setInterval(() => {
        if (document.visibilityState !== 'hidden') void check()
      }, LIVE_MS)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stop()
        return
      }
      void check()
      restart()
    }
    const onCheck = () => void check()

    void check()
    if (document.visibilityState !== 'hidden') restart()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener(ANNOUNCE_CHECK, onCheck)
    return () => {
      alive = false
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener(ANNOUNCE_CHECK, onCheck)
    }
  }, [viewing, setPopup])

  // 인쇄 중 표시. 끝나면 미룬 창을 바로 다시 본다
  useEffect(() => {
    const before = () => {
      printingRef.current = true
    }
    const after = () => {
      printingRef.current = false
      lookRef.current()
    }
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
    }
  }, [])

  // 띄우기 전 기다림: 다른 창이 없고 인쇄 중이 아니면 띄운다. 막히면 2초마다 다시 본다
  const open = !viewing && isOpen(popup)
  useEffect(() => {
    if (!open || ready) return
    const look = () => {
      if (!printingRef.current && document.querySelector(OTHER_MODAL) === null) setReady(true)
    }
    lookRef.current = look
    look()
    const timer = setInterval(look, WAIT_MS)
    return () => {
      clearInterval(timer)
      lookRef.current = () => {}
    }
  }, [open, ready])

  async function markRead(id: string) {
    let done = false
    try {
      done = await markAnnouncementRead(id)
    } catch {
      done = false
    }
    if (!done || !mountedRef.current) return // 알리지 않는다 — 다음에 다시 뜬다
    const ids = announceLive.get()
    if (ids !== null) announceLive.set(ids.filter((x) => x !== id))
    requestAnnounceCheck()
  }

  const ok = () => {
    const cur = popupRef.current
    const item = cur.queue[cur.index]
    if (item === undefined) return
    const next = { queue: cur.queue, index: cur.index + 1 }
    setPopup(next)
    if (!isOpen(next)) say('새 공지를 모두 읽었어요.')
    void markRead(item.id)
  }

  const later = () => {
    const cur = popupRef.current
    if (!isOpen(cur)) return
    addLater(cur.queue.slice(cur.index).map((n) => n.id))
    setPopup({ queue: cur.queue, index: cur.queue.length })
    say(LATER_TEXT)
  }

  const current = popup.queue[popup.index]
  return (
    <>
      {open && ready && current !== undefined && (
        <AnnouncePopup item={current} index={popup.index} total={popup.queue.length} onOk={ok} onLater={later} />
      )}
      {/* 짧은 알림 = 공용 알림 띠(ui-mockb AC-17208.2). [나중에]는 정보(i) 그림 */}
      {notice && <Toast key={notice.n} text={notice.text} tone={notice.text === LATER_TEXT ? 'info' : 'ok'} />}
    </>
  )
}
