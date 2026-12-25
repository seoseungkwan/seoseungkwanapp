'use client'

import { usePathname } from 'next/navigation'
import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useDemo } from '@/components/demo/useDemo'
import { onLaneAsked } from '@/components/shell/openTabs'
import { todayInKorea } from '@/lib/analytics/dates'
import { canReachHelper, openHelper, type HelperLane } from '@/lib/helperLink/connect'
import { readMorningOn } from '@/lib/storage/claimMorning'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { enterBackground, waitBackground, wantBackground } from '../bitLane'
import type { ClaimChannel } from '../claimLoad'
import type { ClaimScreen } from '../ClaimScreen'
import { useStoreVisits } from '../useStoreVisits'
import { dayOf, mayStart, readMemo, usedLately, writeDay } from './memo'
import type { MorningEnd } from './useMorning'

// 앱 틀의 저절로 점검(specs/claim-morning design.md 6절, ADR-112): 청구 탭이 아닌 곳에서 웹앱을 열었을 때 어제까지 덜 끝난 날을 뒤에서 점검해 둔다.
// 점검은 보이지 않게 그린 청구 화면(quiet)이 그대로 하고, 여기는 언제 하나 · 통로 잡기와 비키기 · 하루 다섯 번 세기만 맡는다.
// 비트에 붙기 전에 차례로 본다: 청구 탭 밖 · 창이 보임 → 이 브라우저의 기록 → 도우미에 닿나 → 켜져 있나 → 남은 결과. 청구 화면 묶음은 그 뒤에만 받는다

/** 웹앱을 연 뒤 */
const START_MS = 8_000
const LOOK_MS = 5 * 60_000
/** 화면이 떠난 뒤 · 창으로 돌아온 뒤(다른 화면으로 옮기는 중이면 그 화면이 먼저) */
const SETTLE_MS = 5_000
/** 도우미 · 비트가 이만큼 답이 없으면 통로를 놓는다 */
const JOIN_MS = 60_000
/** 점검이 이만큼 끝나지 않으면 못 한 것이다 */
const RUN_MS = 15 * 60_000
/** 숨은 화면이 내려가기를 기다리는 가장 긴 시간 */
const GONE_MS = 1_000
const LOCK = 'ssk-claim-morning'

/** yield = 비트를 쓰는 화면에 비킴 · left = 앱 틀이 사라짐 · away = 도우미나 비트가 아직 준비되지 않음 */
type End = MorningEnd | 'yield' | 'left' | 'away'
type Hidden = { Screen: typeof ClaimScreen; channel: ClaimChannel; lane: HelperLane; version: string; onEnd(how: MorningEnd): void; onGone(): void }

const atClaim = (path: string | null) => path === '/claim' || path?.startsWith('/claim/') === true
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** 붙어서 비트까지 정상이면 도우미 판, 아니면 null */
async function join(lane: HelperLane): Promise<string | null> {
  const hello = await lane.hello()
  if (hello.state !== 'ready' || !hello.helperVersion) return null
  const check = await lane.call('bit.check', {})
  return check.registered && check.steps.every((step) => step.ok) ? hello.helperVersion : null
}

export function ClaimMorning() {
  const demo = useDemo()
  const path = usePathname()
  const [hidden, setHidden] = useState<Hidden | null>(null)
  const place = useRef(path)
  const moved = useRef<() => void>(() => {})

  useEffect(() => {
    if (demo) return
    const openedAt = Date.now()
    let alive = true
    let busy = false
    let timer: number | undefined
    let leave = () => {}
    let dropWant: (() => void) | null = null
    let cancelWait: (() => void) | null = null

    const soon = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(look, Math.max(SETTLE_MS, openedAt + START_MS - Date.now()))
    }
    /** 쉬는 화면이 비켜 주기를 바라고, 통로가 풀리면 다시 본다. 청구 탭으로 갔으면 그 화면이 스스로 한다 */
    const queueUp = () => {
      if (!alive || atClaim(place.current)) return giveUp()
      dropWant ??= wantBackground()
      cancelWait ??= waitBackground(() => {
        cancelWait = null
        soon()
      })
    }
    const giveUp = () => {
      cancelWait?.()
      cancelWait = null
      dropWant?.()
      dropWant = null
    }

    /** 통로를 잡아 한 번 점검한다 */
    const run = async (channel: ClaimChannel, Screen: typeof ClaimScreen, user: string): Promise<End> => {
      let finish: (how: End) => void = () => {}
      const ended = new Promise<End>((resolve) => {
        finish = resolve
      })
      const lane = { now: null as HelperLane | null }
      const quit = (how: End) => {
        lane.now?.close()
        finish(how)
      }
      const release = enterBackground(() => quit('yield'))
      if (release === null) return 'yield'
      // 하는 동안에도 바람은 쥔다: 놓으면 쉬던 화면이 스스로 깨어나 점검을 끊는다
      cancelWait?.()
      cancelWait = null
      dropWant ??= wantBackground()
      const deaf = onLaneAsked(() => quit('yield')) // 같은 브라우저의 다른 창이 비트에 붙으려 한다
      leave = () => quit('left')
      let limit = window.setTimeout(() => quit('away'), JOIN_MS)
      let shown = false
      let gone: Promise<void> = Promise.resolve()
      try {
        const helper = openHelper({ allowPrompt: false, worker: channel.worker, retryBusy: false })
        lane.now = helper
        const version = await Promise.race([join(helper).catch(() => null), ended.then(() => null)])
        window.clearTimeout(limit)
        if (version === null) finish('away')
        else {
          limit = window.setTimeout(() => quit('failed'), RUN_MS)
          shown = true
          gone = new Promise((onGone) => setHidden({ Screen, channel, lane: helper, version, onEnd: finish, onGone }))
        }
        const how = await ended
        // 통로를 닫고 → 숨은 화면을 내리고(달을 버림) → 차례를 놓는다
        helper.close()
        if (shown && alive) {
          setHidden(null)
          await Promise.race([gone, sleep(GONE_MS)])
        }
        const today = todayInKorea()
        const day = dayOf(readMemo(user), today)
        if (shown && (how === 'failed' || how === 'yield') && !day.done) writeDay(user, today, { tries: (day.tries ?? 0) + 1 })
        return how
      } finally {
        window.clearTimeout(limit)
        deaf()
        lane.now?.close()
        leave = () => {}
        release()
      }
    }

    /** 자리와 이 브라우저의 기록으로 보아 지금 해도 되나 */
    const mayGo = (user: string) => {
      const today = todayInKorea()
      const memo = readMemo(user)
      return alive && !atClaim(place.current) && !document.hidden && usedLately(memo, today) && !dayOf(memo, today).done && mayStart(memo, today)
    }

    const turn = async () => {
      if (atClaim(place.current) || document.hidden) return giveUp()
      const supabase = supabaseBrowser()
      const user = (await supabase.auth.getSession()).data.session?.user.id
      if (!user || !mayGo(user)) return giveUp()
      if (!(await canReachHelper()) || !(await readMorningOn(supabase))) return giveUp()
      const [{ openClaimChannel }, { ClaimScreen: Screen }] = await Promise.all([import('../claimLoad'), import('../ClaimScreen')])
      const channel = openClaimChannel({ reachable: true })
      const kept = channel?.kept()
      if (!channel || channel.inputBusy() || (kept && todayInKorea(kept.result.at) === todayInKorea())) return giveUp()
      const work = async () => {
        // 읽고 차례를 기다리는 사이 청구 탭으로 갔거나, 다른 창이 끝냈거나, 사람이 멈췄을 수 있다
        if (mayGo(user) && (await run(channel, Screen, user)) === 'yield') queueUp()
        else giveUp()
      }
      if (navigator.locks) await navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => (lock ? work() : giveUp()))
      else await work()
    }
    function look() {
      if (busy || !alive) return
      busy = true
      void turn()
        .catch(giveUp) // 못 읽었거나 묶음을 못 받았다: 다음 차례에 다시 본다
        .finally(() => {
          busy = false
        })
    }
    const back = () => {
      if (!document.hidden) soon()
    }

    moved.current = () => {
      if (atClaim(place.current)) giveUp()
      else soon()
    }
    soon()
    const every = window.setInterval(look, LOOK_MS)
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => {
      alive = false
      moved.current = () => {}
      window.clearTimeout(timer)
      window.clearInterval(every)
      window.removeEventListener('focus', back)
      document.removeEventListener('visibilitychange', back)
      giveUp()
      leave()
    }
  }, [demo])

  useEffect(() => {
    if (place.current === path) return
    place.current = path
    moved.current()
  }, [path])

  if (!hidden) return null
  return (
    <Stage onGone={hidden.onGone}>
      <Catch onError={hidden.onEnd}>
        <Quiet {...hidden} />
      </Catch>
    </Stage>
  )
}

/** 숨은 화면이 다 내려갔음을 알린다 */
function Stage({ onGone, children }: { onGone(): void; children: ReactNode }) {
  useEffect(() => onGone, [onGone])
  return children
}

/** 숨은 화면이 그리다 멈춰도 앱 화면은 그대로다 */
class Catch extends Component<{ onError(how: 'failed'): void; children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() {
    return { broken: true }
  }
  componentDidCatch() {
    this.props.onError('failed')
  }
  render() {
    return this.state.broken ? null : this.props.children
  }
}

function Quiet({ Screen, channel, lane, version, onEnd }: Hidden) {
  useStoreVisits(channel, 'ready', version)
  const [morning] = useState(() => ({ mode: 'quiet' as const, onEnd }))
  const call = useCallback<HelperLane['call']>((cmd, args) => lane.call(cmd, args), [lane])
  const stream = useCallback<HelperLane['stream']>((cmd, args) => lane.stream(cmd, args), [lane])
  return <Screen channel={channel} call={call} stream={stream} helperVersion={version} share="once" morning={morning} />
}
