'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { BackWord } from '@/lib/auth/backWay'
import type { PhoneHostDoor } from '@/lib/auth/phoneHostDoor.server'
import { endPair } from '@/lib/phoneLink/pair'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { BridgeState, HostOrder } from '@/types/bridge'
import type { PhoneLink } from '../../ClaimScreen'
import { phoneParts } from '../pc/parts'
import { HostLogin } from './HostLogin'
import { createHostTalk, EMPTY_SAY, runOrders, toHostSay, within, type HostNews, type HostReply, type HostTalk } from './hostSay'
import { createBuildWatch, readOwnPage } from './newBuild'

// 폰을 이어 주는 쪽의 뼈대(specs/phone-always REQ-19702, design.md 5절). 도우미가 전용 크롬 자리로 연 쪽이 웹앱 탭이 모두 닫혀도 폰 이어 주기를 돌린다.
// 비트용(PhoneHost)과 의사랑용(components/erp/uis/phone/UisPhoneHost, specs/phone-erp-uis design.md 5절)이 통로 · 병원 확인 · 이어 주기만 바꿔 꽂는다.
// 도우미에는 2초마다 모습을 알리고 카드에서 시킨 일을 받는다(hostSay.ts).
// - 도우미가 연 것이 아니면(창구가 폰 자리를 주지 않음) 아무것도 읽지 않고 안내 글만 보인다. 그때 잡은 사람 자리는 바로 놓는다(AC-19702.2)
// - 보이는 창(window: true)은 로그인만 한다. 로그인돼 있으면 도우미가 닫고 화면 없이 다시 연다(AC-19701.3)
// - 화면 없는 쪽은 로그인 · 계정 · 병원을 확인한 뒤에만 이어 주기를 돌린다(AC-19702.3 · AC-19702.4). 끊겨도 그대로 두고 스스로 다시 붙는다
// - 새 판 · 30분 쉼 · 막힘은 하던 일이 없을 때 페이지를 다시 열어 푼다(AC-19702.5 · AC-19702.6)
// 환자 글자는 이 파일에 오지 않는다: 여기 있는 것은 이어 주기의 모습(기기 이름 · 날짜 · 수 · 번호)뿐이다

const RETRY_MS = 5000
const LOOK_MS = 10_000
const CHECK_AGAIN_MS = 30_000
/** 로그인이 필요하거나 막힌 계정이면 이만큼마다 다시 열어 본다 */
const REOPEN_MS = 5 * 60_000
/** 폰 글이 이만큼 없으면 들고 있는 환자 자료를 비운다(AC-19702.6) */
const QUIET_MS = 30 * 60_000
/** 폰 글을 처리한 바로 뒤에는 다시 열지 않는다: 고친 글이 도우미에 저장될 틈 */
const SETTLE_MS = 10_000
/** 끄기: 서버에 안 닿아도 이만큼만 기다리고 닫는다(AC-19701.5) */
const LEAVE_MS = 5000

export type HostPorts = { reload(): void; close(): void; read(): Promise<string | null> }
/** path = 이 쪽의 고정 주소(새 판을 알아볼 때 읽는다) */
export const browserPorts = (path: string): HostPorts => ({ reload: () => window.location.reload(), close: () => window.close(), read: () => readOwnPage(path) })

/** 도우미 창구: 뼈대가 쓰는 것만 */
export type HostLine = {
  state: BridgeState
  helloError: string | null
  /** 이어진 도우미의 판 */
  version: string | undefined
  /** 병원을 확인할 연결의 차례: 바뀌면 다시 확인한다. 연결마다 확인하지 않는 비트용은 없다 */
  turn?: number
  call: { (cmd: 'phone.hostSay', args: HostNews): Promise<HostReply>; (cmd: 'phone.off', args: { link: string }): Promise<unknown> }
  close(): void
  retry(): void
}
/** 이어 주기 부품에 주는 것: 도우미 판 · 이어 주기의 모습을 알리는 길 · 폰 글을 받았다고 알리는 길 */
export type HostSeat = { version: string | undefined; onLink(link: PhoneLink): void; heard(): void }
type HostFrameProps = {
  door: KnownDoor
  failed: boolean
  ports: HostPorts
  line: HostLine
  /** 이 PC와 맞는 병원의 계정인가. 맞으면 null, 아니면 카드에 보일 번호 */
  check(): Promise<string | null>
  /** 이 브라우저에서 이어 주기를 돌릴 수 없는 까닭 번호 */
  broken?: string | null
  /** 로그인 뒤 이 쪽으로 돌아올 낱말 */
  back: BackWord
  /** 이어 주기 부품. 병원을 확인한 뒤에만 그린다 */
  children(seat: HostSeat): ReactNode
}

/** asking = 도우미의 첫 답을 기다림, none = 도우미가 연 것이 아님, window = 로그인 창, hidden = 화면 없이 도는 쪽 */
type Seat = 'asking' | 'none' | 'window' | 'hidden'

/** 로그인을 아는 문. 모르면(unread) 창구에 붙지 않는다: 도우미는 로그인 확인이 끝난 말만 듣는다 */
export type KnownDoor = Exclude<PhoneHostDoor, { k: 'unread' }>

const alonePage = (
  <main className="app-ui grid min-h-dvh place-items-center bg-canvas p-6">
    <p className="text-body text-muted">이 화면은 도우미가 저절로 여는 화면이에요.</p>
  </main>
)

/** 서버에 닿지 못해 로그인을 모른다: 닿을 때까지 다시 열어 본다(소식이 없으면 도우미도 2분 뒤 새로 켠다) */
export function HostUnread({ ports }: { ports: HostPorts }) {
  useEffect(() => {
    const timer = setInterval(() => ports.reload(), LOOK_MS)
    return () => clearInterval(timer)
  }, [ports])
  return alonePage
}

export function HostFrame({ door, failed, ports, line, check: lookUp, broken = null, back, children }: HostFrameProps) {
  const { state, helloError, turn = 0, call, close, retry } = line
  const [seat, setSeat] = useState<Seat>('asking')
  /** 병원 확인: 지났으면 'pass', 아니면 막힌 번호(확인 중이면 null) */
  const [check, setCheck] = useState<'pass' | { code: string | null }>({ code: null })
  /** 확인을 지난 연결의 차례. 한 번 지났으면(null 아님) 이어 주기를 띄워 두고, 다시 붙은 연결은 다시 확인한다 */
  const [passed, setPassed] = useState<number | null>(null)
  /** 이어 주기를 거뒀다: out = 로그인이 풀림(다시 연다), off = 도우미가 끄라고 함(닫는다) */
  const [ended, setEnded] = useState<'out' | 'off' | null>(null)
  const [version, setVersion] = useState<string>()
  if (line.version && line.version !== version) setVersion(line.version)
  const ready = state === 'ready'
  /** 첫 답을 받기 전에 다른 연결이 쥐고 있어 바빴다(앞 연결이 덜 풀림): 안내 글을 보이며 다시 붙어 본다 */
  const [crowded, setCrowded] = useState(false)
  if (seat === 'asking' && state === 'busy' && !crowded) setCrowded(true)

  const [link, setLink] = useState<PhoneLink | null>(null)
  const heardAt = useRef(0)
  const heard = useCallback(() => void (heardAt.current = Date.now()), [])

  // ── 도우미에 알리는 모습: 소식 때마다 지금 값을 읽는다 ──
  const news = useRef<() => HostNews>(() => ({ login: 'ok', say: EMPTY_SAY }))
  const busyNow = useRef<() => boolean>(() => false)
  busyNow.current = () => link !== null && ended === null && (link.working || !link.relay.idle())
  news.current = () => {
    const login = door.k === 'login' || ended === 'out' ? 'needed' : 'ok'
    if (door.k === 'blocked') return { login, say: { ...EMPTY_SAY, code: door.code } }
    if (door.k === 'login' || ended !== null) return { login, say: EMPTY_SAY }
    if (check !== 'pass') return { login, say: { ...EMPTY_SAY, code: check.code } }
    if (broken !== null) return { login, say: { ...EMPTY_SAY, code: broken } }
    return { login, say: link ? toHostSay(link.view, { working: busyNow.current() }) : EMPTY_SAY }
  }

  // ── 시킨 일 ──
  const linkNow = useRef(link)
  linkNow.current = link
  /** 이어 주는 쪽이 준비되기 전(병원 확인 · 화면 띄우기 · 짝 읽기)에 시킨 [폰 연결하기] 하나: 준비되면 한다(AC-19704.2 · AC-19706.2) */
  const pairWaits = useRef(false)
  const talk = useRef<HostTalk | null>(null)
  const seatNow = useRef(seat)
  /** 앞 소식에 온 일이 끝난 뒤에 다음 일을 한다 */
  const doing = useRef<Promise<void>>(Promise.resolve())
  const obey = useCallback(
    (orders: readonly HostOrder[]) =>
      runOrders(orders, {
        pair: () => {
          const now = linkNow.current
          if (now && now.view.k !== 'none') return now.relay.connect()
          pairWaits.current = true
        },
        cancelPair: () => {
          pairWaits.current = false
          return linkNow.current?.relay.cancel()
        },
        unpair: (id) => linkNow.current?.relay.disconnect(id),
        stop: () => linkNow.current?.relay.stop(),
        /** 늘 연결 끄기: 이어 주기를 먼저 거두고(더 넣지 않게) 기기를 모두 끊은 뒤 이 자리만 로그아웃한다. 원장님이 평소 쓰는 크롬의 로그인은 그대로다 */
        async signOut() {
          pairWaits.current = false
          setEnded('off')
          setLink(null)
          const { keys, server } = phoneParts()
          const unpairAll = async () =>
            Promise.all((await keys.pcs()).map(({ link: id }) => Promise.all([call('phone.off', { link: id }).catch(() => null), endPair({ keys, server }, 'pc', id).catch(() => undefined)])))
          await within(unpairAll(), LEAVE_MS / 2)
          await within(supabaseBrowser().auth.signOut({ scope: 'local' }), LEAVE_MS / 2)
        },
        close() {
          pairWaits.current = false
          setEnded((now) => now ?? 'off')
          setLink(null)
          talk.current?.stop()
          ports.close()
        },
      }),
    [call, ports],
  )

  useEffect(() => {
    if (!pairWaits.current || !link || link.view.k === 'none') return
    pairWaits.current = false
    void link.relay.connect()
  }, [link])

  // ── 붙기: 창구에 붙으면 알리기 시작, 도우미가 연 것이 아니면 놓는다 ──
  const alone = useCallback(() => {
    seatNow.current = 'none'
    setSeat('none')
    talk.current?.stop()
    close()
  }, [close])
  useEffect(() => {
    if (!ready || seatNow.current === 'none') return
    const mine = createHostTalk({
      send: (next) => call('phone.hostSay', next),
      read: () => news.current(),
      onReply: (reply) => {
        if (seatNow.current === 'asking') heardAt.current = Date.now()
        seatNow.current = reply.window ? 'window' : 'hidden'
        setSeat(seatNow.current)
        if (reply.do.length > 0) doing.current = doing.current.then(() => obey(reply.do))
      },
      onFail: () => {
        if (seatNow.current === 'asking') alone()
      },
    })
    talk.current = mine
    mine.start()
    // 끊겨 있는 동안 이어 주기가 도우미에게 묻지 못했으면 다시 연다
    if (linkNow.current?.view.k === 'none') void linkNow.current.relay.start()
    return () => mine.stop()
  }, [ready, call, obey, alone])
  useEffect(() => talk.current?.changed())
  const down = !ready && (state !== 'connecting' || helloError !== null)
  useEffect(() => {
    if (!down || seatNow.current === 'none') return
    if (seatNow.current === 'asking' && state !== 'busy') return alone()
    const timer = setInterval(retry, RETRY_MS)
    return () => clearInterval(timer)
  }, [down, state, retry, alone])

  // ── 이 PC와 맞는 병원의 계정인가 ──
  const hidden = seat === 'hidden' && ended === null
  const asks = hidden && ready && door.k === 'ok' && (check !== 'pass' || passed !== turn) && version !== undefined
  useEffect(() => {
    if (!asks) return
    let live = true
    const look = async () => {
      const code = await lookUp()
      if (!live) return
      setCheck(code === null ? 'pass' : { code })
      if (code === null) setPassed(turn)
    }
    void look()
    const timer = setInterval(() => void look(), CHECK_AGAIN_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [asks, lookUp, turn])

  // ── 로그인이 풀림: 이어 주기를 거두고 알린 뒤 다시 열어 메모리를 비운다 ──
  useEffect(() => {
    if (!hidden || door.k !== 'ok') return
    const { data } = supabaseBrowser().auth.onAuthStateChange((event) => {
      if (event !== 'SIGNED_OUT') return
      pairWaits.current = false
      setEnded('out')
      setLink(null)
    })
    return () => data.subscription.unsubscribe()
  }, [hidden, door.k])
  useEffect(() => {
    if (ended !== 'out' || !ready) return
    const timer = setTimeout(() => ports.reload(), 500)
    return () => clearTimeout(timer)
  }, [ended, ready, ports])

  // ── 스스로 다시 열기: 창구에 붙어 있을 때만(끊긴 채 다시 열면 도우미가 연 화면인지 알 수 없다) ──
  const readyNow = useRef(ready)
  readyNow.current = ready
  useEffect(() => {
    if (!hidden) return
    const from = Date.now()
    const build = createBuildWatch(ports.read)
    build.start()
    const timer = setInterval(() => {
      const now = Date.now()
      if (!readyNow.current || busyNow.current() || now - heardAt.current < SETTLE_MS) return
      const stuck = door.k !== 'ok' && now - from >= REOPEN_MS
      const resting = linkNow.current?.loaded === true && now - heardAt.current >= QUIET_MS
      if (build.changed() || stuck || resting) ports.reload()
    }, LOOK_MS)
    return () => {
      clearInterval(timer)
      build.stop()
    }
  }, [hidden, door.k, ports])

  if (seat === 'none' || (seat === 'asking' && crowded)) return alonePage
  if (seat === 'window' && door.k === 'login') return <HostLogin failed={failed} back={back} />
  if (!hidden || passed === null || broken !== null) return null
  return <div hidden>{children({ version, onLink: setLink, heard })}</div>
}
