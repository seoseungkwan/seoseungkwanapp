'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { askLane } from '@/components/shell/openTabs'
import { useReadOnly } from '@/components/shell/viewing'
import { BridgeError } from '@/lib/bridge/protocol'
import type { ParkingBridge, ScreenBridge, WokeResult, WorkerLike } from '@/lib/bridge/workerSink'
import { helperLinkKind, startHelper, type HelperLinkKind, type HelperRoute, type OpenedHelper } from '@/lib/helperLink/connect'
import { queryLoopback } from '@/lib/helperLink/loopback'
import type { BridgeState, HelloResult, Progress, SmallCommand } from '@/types/bridge'
import { enterScreen, leaveScreen, lendScreenCall, wantsLane } from './bitLane'

// 화면이 쓰는 통로 훅 (design.md 5절·6-1, REQ-006). 환자 자료 구역 밖이다: 화면은 connectScreenBridge에 크롬 runtime과 Worker 객체만 넘기고,
// 상태·버전·검사한 답·진행 숫자만 받는다. 조각과 보낼 글자는 받지 않는다(send 없음 — 보낼 글자는 Worker가 통로 포트로 보낸다, AC-004.11).
// 화면을 떠나면 연결을 닫는다(창 하나 규칙: 확장은 웹 연결을 하나만 받는다). 연결 상태·버전은 어디에도 기억하지 않는다(열 때마다 hello)
// 비트 통로 차례(admin-view AC-8021.8, bitLane): 붙기 전 enterScreen, 닫을 때·떠날 때 leaveScreen. 저절로 올리기가 쥐고 있으면 끊기를 알리고 놓인 뒤 붙는다.
// 쥔 쪽이 없으면 지금과 같은 차례로 바로 붙는다.
// 다른 의원을 보는 중(admin-view AC-8008.4, useReadOnly)이면 이 PC 비트에 붙지 않는다: chrome.runtime을 건드리지 않고 통로 차례에도 들지 않으며,
// 상태는 no-extension이고 call·stream은 보내지 않고 E-EXT-MISSING으로 끝난다
// 화면 통로 빌려주기(spec google-link AC-8513.4, design.md 11절): ready인 동안 이 연결의 숫자 명령 부르기를 bitLane에 빌려주고(hello 판 글자와 함께),
// ready가 아니게 되거나 닫을 때 거둔다. busy = 이 화면이 보내는 중인 call·stream이 있음, 또는 Worker가 보낸 청구 입력(bit.input)의
// 진행 숫자가 아직 끝(total)에 닿지 않았고 마지막 숫자가 INPUT_QUIET_MS 안에 왔음(멈춤 단추 등으로 끝 숫자가 안 오면 그 뒤 풀림).
// 빌린 부르기는 이 훅의 call을 거치지 않아 busy로 세지 않는다. 보는 중에는 빌려주지 않는다
// 쉬는 화면(spec stats-board REQ-10039, design.md 24절): 저절로 올리기가 통로를 바라고(wantsLane) 이 통로가 ready인데 PARK_IDLE_MS 동안
// 일이 없으면(PARK_CHECK_MS마다 봄) 확장 연결만 닫고 차례에서 빠지며 빌려주기를 거둔다(AC-10039.1). 깸은 workerSink가 맡고, 이 훅은 차례만
// 다시 잡아 준다(wake). 쉬는 동안·깨는 동안 훅 값은 그대로고, 깨어 받은 hello가 같으면 두며 ready면 빌려주기를 다시 건다(AC-10039.2·AC-10039.3).
// 진행 듣기는 이 훅이 함수 목록을 들고 연결마다 다시 잇는다(AC-10039.4). 쉬는 동안 정리되면 차례 수를 다시 빼지 않는다(AC-10039.5).
// 쉬는 중 바람이 없어지면 다음 확인에서 스스로 깨고(AC-10039.11), 탭이 숨어 있으면 쉬지 않는다(AC-10039.12)
// 확장 없이 바로 잇기(spec helper-direct AC-10804.5·AC-10804.6, design.md 5.1): 통로는 helperLink/connect의 startHelper로 연다.
// 확장이 있으면 지금처럼 그 자리에서, 없으면 크롬 허용 상태를 묻기만 한 뒤(묻는 창 없음) 연다 — 그사이 상태는 connecting이고, 떠나면 열지 않는다.
// allowPrompt(비트 PC 연결 화면만 참)면 허용이 prompt일 때 창구를 열어 크롬이 묻게 하고(asking), 창구가 열리지 못해 도우미 없음(no-helper)이
// 왔는데 허용이 아직 prompt·denied면(묻는 창에서 막았거나 닫음) 크롬에서 막힘(not-allowed)으로 보인다. 다른 화면(청구 등)은 묻지 않는다.
// link = 이 브라우저가 붙는 길(확장이 있거나 허용을 물을 길이 없으면 extension). 서버 그림은 늘 extension이다(맞물림 어긋남 없음)
// route 'direct'(ERP 마감 탭만, spec erp-tab AC-11402.4)면 확장이 있어도 늘 창구로 잇는다. 안 주면 지금 길 그대로다

export type UseBridge = {
  state: BridgeState
  hello: HelloResult | null
  /**
   * hello가 상태를 바꾸지 않고 오류 번호로 끝났다(모르는 모양의 hello 답 E-BRIDGE-BAD-REPLY, E-HELPER-MISSING 밖의 오류 답 등).
   * 그때 state는 'connecting'에 머문다 → 화면은 이 번호를 보이고 [다시 확인]을 열어 둔다
   */
  helloError: string | null
  helperUpdateAvailable: boolean
  call: ScreenBridge['call']
  stream: ScreenBridge['stream']
  onProgress: ScreenBridge['onProgress']
  /** 지금 연결을 닫는다. 기다리던 요청은 E-BRIDGE-DISCONNECTED로 끝나고 상태는 disconnected다(stats AC-514.12) */
  close: ScreenBridge['close']
  /** 다시 확인: 붙어 있으면 같은 연결로 hello부터, 끊겼거나 막혔으면 새 연결로 */
  retry(): void
  /** 붙는 길: 확장(지금 길) 또는 바로 잇기(spec helper-direct) */
  link: HelperLinkKind
}

// 붙는 길은 이 브라우저가 정한다(사는 동안 바뀌지 않는다). 서버에서 그릴 때는 extension
const noSubscribe = () => () => {}
const linkNow = () => helperLinkKind()
const directLinkNow = () => helperLinkKind(undefined, 'direct')
const linkOnServer = (): HelperLinkKind => 'extension'

const notOpen = () => Promise.reject(new BridgeError('E-BRIDGE-REJECTED'))
const missing = () => Promise.reject(new BridgeError('E-EXT-MISSING'))
/** 보는 중의 hello: 확장이 없는 브라우저와 같은 값 */
const VIEW_HELLO: HelloResult = { state: 'no-extension', helperUpdateAvailable: false }
const VIEW_COMMANDS = {
  call: (() => missing()) as ScreenBridge['call'],
  stream: (() => missing()) as ScreenBridge['stream'],
  onProgress: (() => () => {}) as ScreenBridge['onProgress'],
  close: () => {},
}
const codeOf = (e: unknown) => (e instanceof BridgeError ? e.code : 'E-BRIDGE-REJECTED')

/** 청구 입력 진행 숫자가 이만큼 오지 않으면 입력이 끝난 것으로 본다(빌려주기만 풀 뿐, 입력은 건드리지 않는다) */
export const INPUT_QUIET_MS = 30_000
/** 쉼 조건을 보는 간격과, 통로 일이 이만큼 없으면 쉰다(AC-10039.1) */
export const PARK_CHECK_MS = 15_000
export const PARK_IDLE_MS = 120_000

/** 깨어 받은 hello가 앞 hello와 같은가(같으면 화면 값을 바꾸지 않는다, AC-10039.3) */
const sameHello = (a: HelloResult | null, b: HelloResult) =>
  a !== null &&
  a.state === b.state &&
  a.helperVersion === b.helperVersion &&
  a.extensionVersion === b.extensionVersion &&
  a.link === b.link &&
  a.helperUpdateAvailable === b.helperUpdateAvailable

/**
 * worker는 같은 객체를 계속 넘긴다(바뀌면 새로 붙는다). allowPrompt는 비트 PC 연결 화면만 참(크롬이 허용을 묻게 한다).
 * route는 ERP 마감 탭만 direct(확장이 있어도 창구로), 안 주면 auto
 */
export function useBridge(opts?: { worker?: WorkerLike; allowPrompt?: boolean; route?: HelperRoute }): UseBridge {
  const worker = opts?.worker
  const allowPrompt = opts?.allowPrompt === true
  const route = opts?.route ?? 'auto'
  const readOnly = useReadOnly()
  // 보는 중에는 chrome.runtime을 건드리지 않는다(AC-8008.4)
  const link = useSyncExternalStore(noSubscribe, readOnly ? linkOnServer : route === 'direct' ? directLinkNow : linkNow, linkOnServer)
  /** 지금 연결이 바로 잇기 + allowPrompt: 도우미 없음이 오면 허용을 다시 본다 */
  const askAgainRef = useRef(false)
  const bridgeRef = useRef<ParkingBridge | null>(null)
  /** hello를 기다리는 중. 통로는 hello 답을 주기 전에 상태부터 바꾼다 → 그동안 상태는 hello 답과 함께 바꿔 둘이 어긋나지 않게 한다 */
  const helloPending = useRef(false)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<BridgeState>('connecting')
  const [hello, setHello] = useState<HelloResult | null>(null)
  const [helloError, setHelloError] = useState<string | null>(null)
  /** 이 화면이 보내고 답을 기다리는 call·stream 수(빌려주기 busy) */
  const waitingRef = useRef(0)
  /** 이 연결의 마지막 청구 입력 진행 숫자와 받은 때(빌려주기 busy) */
  const inputRef = useRef<{ done: number; total: number; at: number } | null>(null)
  /** 화면이 건 진행 듣기(연결이 바뀌어도 이어진다, AC-10039.4) */
  const progressFns = useRef(new Set<(p: Progress) => void>())
  /** 쉬는 중·깨는 중이면 참(빌려주지 않음). 깨어 ready면 거짓으로 돌려 빌려주기를 다시 건다 */
  const [resting, setResting] = useState(false)
  /** 지금 빌려준 것을 거두는 함수(쉴 때 바로 거둔다) */
  const lendRef = useRef<(() => void) | null>(null)

  /** 그 연결의 hello. 그동안 화면을 바꿨거나 새로 붙었으면 버린다. 끊긴 연결의 hello는 E-BRIDGE-DISCONNECTED로 거절된다 */
  const runHello = useCallback((bridge: ScreenBridge) => {
    helloPending.current = true
    setHelloError(null)
    const askAgain = askAgainRef.current
    const show = (h: HelloResult) => {
      if (bridgeRef.current !== bridge) return
      helloPending.current = false
      setHello(h)
      setState(h.state)
    }
    bridge.hello().then(
      (h) => {
        if (bridgeRef.current !== bridge) return
        // 창구가 열리지 못했는데 크롬 허용이 아직 없으면(묻는 창에서 막음·닫음) 크롬에서 막힘이다(AC-10804.6). 허용됐으면 도우미 없음 그대로
        if (askAgain && h.state === 'no-helper') {
          void queryLoopback().then(
            (permission) => show(permission === 'prompt' || permission === 'denied' ? { ...h, state: 'not-allowed' } : h),
            () => show(h),
          )
          return
        }
        show(h)
      },
      (e: unknown) => {
        if (bridgeRef.current !== bridge) return
        helloPending.current = false
        setHelloError(codeOf(e))
        setState(bridge.state())
      },
    )
  }, [])

  useEffect(() => {
    if (readOnly) return
    let gone = false
    let bridge: ParkingBridge | null = null
    let unsubscribe = () => {}
    /** 허용 상태를 묻는 중인 열기를 그만둔다(바로 잇기) */
    let cancelOpen = () => {}
    /** 통로 차례에 들어 있다(기다리는 중 포함). 쉬면 빠진다 */
    let inLane = true
    /** 깸이 차례를 기다리는 중(놓이면 참으로, 정리되면 거짓으로 끝낸다) */
    let wakeWait: { onFree: () => void; resolve: (ok: boolean) => void } | null = null

    // 깸(AC-10039.3): 차례만 잡는다(저절로 올리기가 쥐고 있으면 끊고 놓인 뒤). 새 연결·hello는 workerSink가 한다
    const wake = () =>
      new Promise<boolean>((resolve) => {
        if (gone) return resolve(false)
        inLane = true
        askLane()
        const onFree = () => {
          wakeWait = null
          resolve(!gone)
        }
        if (enterScreen(onFree)) resolve(true)
        else wakeWait = { onFree, resolve }
      })

    // 깨어 받은 hello: 같으면 화면 값을 두고, 다르면 새 값을 보인다. 오류면 그 번호를 보인다
    const onWoke = (result: WokeResult) => {
      if (gone || bridge === null || bridgeRef.current !== bridge) return
      if ('code' in result) {
        setHello(null)
        setHelloError(result.code)
        setState(bridge.state())
      } else {
        const next = result.hello
        setHello((prev) => (sameHello(prev, next) ? prev : next))
        setHelloError(null)
        setState(next.state)
      }
      setResting(false)
    }

    // 통로를 연 뒤: 상태·진행을 듣고 hello를 묻는다
    const attach = ({ bridge: opened, link: kind }: OpenedHelper) => {
      if (gone) return
      bridge = opened
      bridgeRef.current = opened
      askAgainRef.current = allowPrompt && kind === 'direct'
      inputRef.current = null
      setResting(false)
      setHello(null)
      setState(opened.state())
      const offState = opened.onState((s) => {
        if (bridgeRef.current === opened && !helloPending.current) setState(s)
      })
      const offProgress = opened.onProgress((p: Progress) => {
        if (bridgeRef.current !== opened) return
        inputRef.current = { done: p.done, total: p.total, at: Date.now() }
        for (const fn of [...progressFns.current]) fn(p)
      })
      unsubscribe = () => {
        offState()
        offProgress()
      }
      runHello(opened)
    }

    // 통로 차례가 비면 붙는다(바로, 또는 저절로 올리기가 놓은 뒤). 그 전에 떠났으면 붙지 않는다.
    // 확장 길은 그 자리에서, 바로 잇기는 크롬 허용 상태를 물은 뒤 연다(그동안 connecting)
    const connect = () => {
      if (gone) return
      setHello(null)
      setState('connecting')
      cancelOpen = startHelper({ allowPrompt, worker, wake, onWoke, route }, attach)
    }

    // 쉼(AC-10039.1): 저절로 올리기가 바라고, ready이고, 보내는 중 0이고, 마지막 일이 PARK_IDLE_MS보다 앞이면
    const checkPark = () => {
      const opened = bridge
      if (gone || opened === null || bridgeRef.current !== opened) return
      // 쉼은 저절로 올리기가 바랄 때만 이어진다: 바람이 없어지면 빈 줄로 스스로 깬다(AC-10039.11)
      if (opened.parked()) {
        if (!wantsLane()) opened.wake()
        return
      }
      if (!wantsLane() || helloPending.current || opened.state() !== 'ready') return
      // 숨은 탭에서는 저절로 올리기가 돌지 않아 쉬어도 쓸모가 없다(AC-10039.12)
      if (document.visibilityState !== 'visible') return
      const { pending, lastAt } = opened.activity()
      if (pending > 0 || Date.now() - lastAt < PARK_IDLE_MS) return
      opened.park()
      lendRef.current?.()
      lendRef.current = null
      inLane = false
      leaveScreen(connect)
      setResting(true)
    }
    const parkTimer = setInterval(checkPark, PARK_CHECK_MS)

    askLane() // 다른 창이 뒤에서 하던 저절로 점검이 있으면 비킨다(specs/claim-morning AC-20701.4)
    if (enterScreen(connect)) connect()
    else {
      setHello(null)
      setState('connecting')
    }
    return () => {
      gone = true
      cancelOpen()
      clearInterval(parkTimer)
      unsubscribe()
      const opened: ParkingBridge | null = bridge
      if (opened !== null) {
        if (bridgeRef.current === opened) bridgeRef.current = null
        opened.close()
      }
      // 쉬는 동안은 이미 차례에서 빠졌다(두 번 빼지 않음, AC-10039.5). 깸이 차례를 기다리던 중이면 그 기다림을 뺀다
      const waiting = wakeWait
      wakeWait = null
      waiting?.resolve(false)
      if (inLane) leaveScreen(waiting?.onFree ?? connect)
    }
  }, [attempt, worker, runHello, readOnly, allowPrompt, route])

  const retry = useCallback(() => {
    const bridge = bridgeRef.current
    // 쉬는 중·깨는 중이면 새 Worker 포트 없이(attempt 그대로) 깨기만 한다(AC-10039.3)
    if (bridge && bridge.parked()) {
      bridge.wake()
      return
    }
    // 붙어 있으면 같은 연결로 다시 묻는다. 새로 붙으면 확장이 아직 옛 연결을 잡고 있어 다른 창(E-BRIDGE-BUSY)으로 볼 수 있다
    if (bridge && bridge.state() === 'ready') {
      setHello(null)
      setState('connecting')
      runHello(bridge)
      return
    }
    setAttempt((n) => n + 1)
  }, [runHello])

  const commands = useMemo(() => {
    // 답을 기다리는 동안 센다(빌려주기 busy). 부른 쪽에는 같은 약속을 그대로 돌려준다
    const counted = <T,>(work: Promise<T>): Promise<T> => {
      waitingRef.current += 1
      const done = () => {
        waitingRef.current -= 1
      }
      work.then(done, done)
      return work
    }
    return {
      call: ((cmd, args) => counted(bridgeRef.current?.call(cmd, args) ?? notOpen())) as ScreenBridge['call'],
      stream: ((cmd, args) => counted(bridgeRef.current?.stream(cmd, args) ?? notOpen())) as ScreenBridge['stream'],
      // 진행 듣기는 이 훅이 들고 연결마다 다시 잇는다(AC-10039.4). 돌려준 함수로 끊는다
      onProgress: ((fn) => {
        const fns = progressFns.current
        const mine = (p: Progress) => fn(p)
        fns.add(mine)
        return () => void fns.delete(mine)
      }) as ScreenBridge['onProgress'],
      close: () => bridgeRef.current?.close(),
    }
  }, [])

  // ready인 동안 숫자 명령 부르기를 빌려준다(빌린 쪽은 sheet.* 만 — bitLane이 거른다). ready가 아니게 되거나 닫으면 거둔다.
  // 쉴 때는 쉼이 바로 거두고(lendRef), 깨어 ready면 resting이 풀려 다시 건다(AC-10039.3)
  useEffect(() => {
    if (readOnly || state !== 'ready' || resting) return
    const inputBusy = () => {
      const input = inputRef.current
      return input !== null && input.done < input.total && Date.now() - input.at < INPUT_QUIET_MS
    }
    const revoke = lendScreenCall({
      call: (cmd, args) => bridgeRef.current?.call(cmd as SmallCommand, args as never) ?? notOpen(),
      busy: () => waitingRef.current > 0 || inputBusy(),
      helperVersion: hello?.helperVersion ?? null,
      extensionVersion: hello?.extensionVersion ?? null,
      link: hello?.link,
    })
    lendRef.current = revoke
    return () => {
      revoke()
      if (lendRef.current === revoke) lendRef.current = null
    }
  }, [readOnly, state, hello, resting])

  if (readOnly) return { state: 'no-extension', hello: VIEW_HELLO, helloError: null, helperUpdateAvailable: false, ...VIEW_COMMANDS, retry, link: 'extension' }
  return { state, hello, helloError, helperUpdateAvailable: hello?.helperUpdateAvailable ?? false, ...commands, retry, link }
}
