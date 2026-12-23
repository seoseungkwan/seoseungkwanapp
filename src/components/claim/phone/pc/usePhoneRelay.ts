'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { linkCodeOf } from '@/lib/phoneLink/errors'
import type { PcOn, PcWait, PhoneKeys } from '@/lib/phoneLink/keys'
import { checkPair, endPair, startPc } from '@/lib/phoneLink/pair'
import { createPoller, POLL_MS } from '@/lib/phoneLink/poll'
import { WAIT_MS, type PhoneServer, type PolledMsg } from '@/lib/phoneLink/server'
import type { Progress } from '@/types/bridge'
import type { PhoneAbout } from '@/types/phoneMemo'
import type { InputSelection, PhoneSealWhat, PrecheckToScreen } from '@/types/precheck'
import type { TickSource } from '@/workers/tickClient'
import type { ClaimChannel } from '../../claimLoad'
import type { UseBridge } from '../../useBridge'

// PC 청구 탭의 폰 이어 주기(specs/phone-memo design.md 4-4 · 4-5).
// 이 화면 코드는 잠긴 글(iv · body)과 CryptoKey 손잡이만 다룬다. 푸는 것 · 목록 · 묶음은 precheck Worker가 하고(AC-19112.5),
// 여기에는 날짜 · 종류 · 수 · 폰 이름만 온다. 서버로 가는 것은 잠긴 글뿐이다(AC-19114.3). 오류는 번호만 남긴다(AC-19114.4)

/** 넣는 중: 그날 · 넣은 수 · 모두 수 · 멈추는 중 */
export type RelayRun = { day: string; done: number; total: number; stopping: boolean }
/**
 * 카드 상태. none = 카드 없음(확인 중 · 옛 도우미 · 확장 길 · 관리자 보는 중, AC-19115.2 · AC-19113.3),
 * off = PC ①(앞 짝짓기가 오류로 끝났으면 그 번호), wait = PC ②, on = PC ③(넣는 중이면 run이 있고 PC ④)
 */
export type RelayView =
  | { k: 'none' }
  | { k: 'off'; code: string | null }
  | { k: 'wait' }
  | { k: 'on'; label: string; pairedAt: string; seen: string | null; run: RelayRun | null }

type Opened = Extract<PrecheckToScreen, { type: 'phoneOpen' }>
type Sealed = Extract<PrecheckToScreen, { type: 'phoneSeal' }>

export type RelayDeps = {
  keys: PhoneKeys
  server: Pick<PhoneServer, 'open' | 'findWaiting' | 'join' | 'readLink' | 'on' | 'off' | 'send' | 'poll'>
  /** 시계 하나를 만든다(가려진 탭에서도 덜 늦는 Worker 시계, tickClient) */
  makeTicks(): TickSource
  call: UseBridge['call']
  channel: Pick<ClaimChannel, 'ask' | 'nextAsk' | 'nextRun' | 'startInput' | 'onPart' | 'tell' | 'keptMemo' | 'keepMemo'>
  /** 도우미 진행(지금 묶음 안에서 넣은 수) */
  onProgress?(fn: (progress: Progress) => void): () => void
  /** PC에서 사람이 청구 탭을 쓰는 중인가(입력 · 불러오기 · 비트 메모 읽기 중, AC-19107.1) */
  busy(): boolean
  /** 그날이 불러온 기간 안인가 */
  loaded(day: string): boolean
  /** 그날만 [자료 불러오기]처럼 불러온다. 되면 참 */
  load(day: string): Promise<boolean>
  now?: () => number
}

const OFF: RelayView = { k: 'off', code: null }
const NONE: RelayView = { k: 'none' }
const daySelection = (day: string): InputSelection => ({ mode: 'date', from: day, to: day, typed: '', chip: '', kind: 'day', day, rangeFrom: day, rangeTo: day })

export function createPhoneRelay(deps: RelayDeps) {
  const now = deps.now ?? Date.now
  const pairDeps = { keys: deps.keys, server: deps.server }
  const subs = new Set<(view: RelayView) => void>()
  let view: RelayView = NONE
  /** 상태가 바뀔 때마다 오른다: 늦게 온 답은 버린다 */
  let gen = 0
  let record: PcOn | null = null
  let waitTicks: TickSource | null = null
  let waitFrom = 0
  let pairing = false
  let run: (RelayRun & { from: number; sent: number }) | null = null
  let queue: Promise<void> = Promise.resolve()

  const set = (next: RelayView) => {
    view = next
    for (const fn of [...subs]) fn(next)
  }
  const showRun = () => {
    if (view.k !== 'on') return
    set({ ...view, run: run ? { day: run.day, done: run.done, total: run.total, stopping: run.stopping } : null })
  }

  const poller = createPoller({
    poll: (link, side, after) => deps.server.poll(link, side, after),
    ticks: deps.makeTicks(),
    now,
    // 글은 차례로 하나씩 처리한다. 하나가 실패해도 다음 글은 그대로 받는다
    onMsg: (msg) => void (queue = queue.then(() => handle(msg)).catch(() => undefined)),
    onState: (state) => {
      if (view.k === 'on' && view.seen !== state.otherSeen) set({ ...view, seen: state.otherSeen })
    },
    onOff: () => void goneOff(),
  })

  function stopWait() {
    waitTicks?.stop()
    waitTicks = null
  }

  function goOn(next: PcOn, phoneSeen: string | null) {
    record = next
    set({ k: 'on', label: next.label, pairedAt: next.pairedAt, seen: phoneSeen, run: null })
    poller.start(next.link, 'pc', POLL_MS.pc)
  }

  /** 서버가 off(폰이 끊음 · 다른 PC 짝): 도우미 짝과 열쇠를 지우고 PC ① (AC-19112.4) */
  async function goneOff() {
    const link = record?.link
    gen++
    record = null
    run = null
    if (link) await deps.call('phone.off', { link }).catch(() => null)
    await deps.keys.drop('pc').catch(() => undefined)
    set(OFF)
  }

  /** 잠가 보낸다. Worker가 잠그지 못하면 그 번호를 오류 글로 보낸다 */
  async function say(link: string, key: CryptoKey, what: PhoneSealWhat, about: PhoneAbout): Promise<void> {
    const answer = await deps.channel.ask<Sealed>({ type: 'phoneSeal', ask: deps.channel.nextAsk(), key, link, what })
    if (answer.ok) {
      await deps.server.send(link, 'pc', answer.sealed).catch(() => undefined)
      return
    }
    if (what.k !== 'error') await say(link, key, { k: 'error', code: answer.code, about }, about)
  }

  /** 폰 [불러오기] 앞의 PC 상태(AC-19106.1): 비트 내원내역 기간 · 기관기호 · 준비됨 */
  async function stateWhat(): Promise<PhoneSealWhat> {
    let period: { from: string; to: string } | null = null
    let institution = ''
    let registered = false
    try {
      const listed = await deps.call('bit.listPeriod', {})
      if (listed.from && listed.to) period = { from: listed.from, to: listed.to }
    } catch {
      // 내원내역 창이 없다: 기간 없음
    }
    try {
      const check = await deps.call('bit.check', {})
      institution = check.institutionCode ?? ''
      registered = check.registered && check.steps.every((step) => step.ok)
    } catch {
      // 도우미가 답하지 않는다: 준비 안 됨
    }
    return { k: 'state', period, institution, ready: period !== null && registered }
  }

  async function handle(msg: PolledMsg) {
    const mine = record
    if (!mine) return
    const { link, key } = mine
    const opened = await deps.channel.ask<Opened>({ type: 'phoneOpen', ask: deps.channel.nextAsk(), key, link, sealed: { iv: msg.iv, body: msg.body } })
    if (!opened.ok || record !== mine) return // 풀지 못한 글은 버린다(번호도 폰에 보내지 않는다)
    const cmd = opened.cmd
    switch (cmd.k) {
      case 'ask':
        return say(link, key, await stateWhat(), 'state')
      case 'list': {
        if (run || deps.busy()) return say(link, key, { k: 'error', code: 'E-PHONE-BUSY', about: 'list' }, 'list')
        if (!deps.loaded(cmd.day) && !(await deps.load(cmd.day).catch(() => false))) return say(link, key, { k: 'error', code: 'E-CLAIM-PARTIAL', about: 'list' }, 'list')
        return say(link, key, { k: 'list', day: cmd.day }, 'list')
      }
      case 'edit':
        // 고친 것은 Worker가 이미 그 PC에 저장했다(AC-19108.2). 새 목록을 보내면 폰이 목록으로 돌아간다
        return say(link, key, { k: 'list', day: cmd.day }, 'edit')
      case 'input':
        void runInput(mine, cmd.day, cmd.count) // 넣는 동안에도 멈추기 글을 받아야 해서 기다리지 않는다
        return
      case 'stop':
        if (run) {
          run.stopping = true
          showRun()
        }
        return
    }
  }

  /** 폰 [넣기](AC-19109.4 · .5 · .6): 그날 고르기로 폰 입력을 시키고 진행 · 끝을 잠가 보낸다 */
  async function runInput(mine: PcOn, day: string, count: number) {
    const { link, key } = mine
    if (run || deps.busy()) return say(link, key, { k: 'error', code: 'E-PHONE-BUSY', about: 'input' }, 'input')
    const number = deps.channel.nextRun()
    const current = { day, done: 0, total: count, stopping: false, from: 0, sent: -1 }
    run = current
    const progress = (done: number) => {
      if (run !== current) return
      current.done = Math.min(Math.max(done, 0), current.total)
      showRun()
      if (current.done === current.sent) return
      current.sent = current.done
      void say(link, key, { k: 'run', done: current.done }, 'input')
    }
    const offPart = deps.channel.onPart((part) => {
      if (part.run !== number) return
      current.from = part.from
      current.total = part.total
      progress(part.from)
    })
    const offProgress = deps.onProgress?.(({ done }) => progress(current.from + done))
    const { started, finished } = deps.channel.startInput(number, 'selection', daySelection(day), { phone: true })
    showRun()
    try {
      const start = await started
      if (!start.ok) return await say(link, key, { k: 'error', code: start.code, about: 'input' }, 'input')
      current.total = start.count
      showRun()
      const end = await finished
      if (end.ok) {
        // 메모 칸을 열면 PC에서 넣은 것처럼 결과가 보인다(design.md 4-4)
        deps.channel.keepMemo({ result: end.result, bit: deps.channel.keptMemo()?.bit ?? null })
        await say(link, key, { k: 'done' }, 'input')
      } else {
        await say(link, key, { k: 'error', code: end.code, about: 'input' }, 'input')
      }
    } finally {
      offPart()
      offProgress?.()
      if (run === current) {
        run = null
        showRun()
      }
    }
  }

  /** 기다리는 짝 보기(4초마다): 폰이 열쇠를 넣으면(meet) 도우미 창을 띄운다(AC-19104.5) */
  async function watch(wait: PcWait, g: number) {
    if (g !== gen || pairing) return
    if (now() - waitFrom > WAIT_MS) return void relay.cancel()
    const row = await deps.server.readLink(wait.link).catch(() => undefined)
    if (g !== gen || row === undefined) return
    if (row === null || row.state === 'off') {
      stopWait()
      await deps.keys.drop('pc').catch(() => undefined)
      if (g === gen) set(OFF)
      return
    }
    if (row.state !== 'meet' || !row.phoneKey || !row.signKey || !row.label) return
    pairing = true
    stopWait()
    const phone = { phoneKey: row.phoneKey, signKey: row.signKey, label: row.label }
    let paired = false
    try {
      paired = (await deps.call('phone.pair', { link: wait.link, pcKey: wait.pcKey, ...phone })).paired === true
    } catch {
      paired = false
    } finally {
      pairing = false
    }
    if (g !== gen) return
    if (!paired) return void relay.cancel() // 도우미 창 [취소] · 5분 지남(AC-19104.7)
    try {
      if (!(await deps.server.on(wait.link))) throw new Error('on')
      const after = await deps.server.readLink(wait.link).catch(() => null)
      const on = await deps.keys.finishPc(wait, { ...phone, pairedAt: after?.pairedAt ?? new Date(now()).toISOString() })
      if (g === gen) goOn(on, after?.phoneSeen ?? null)
    } catch {
      // 도우미에만 짝이 남지 않게 지운다
      await deps.call('phone.off', { link: wait.link }).catch(() => null)
      if (g === gen) await relay.cancel()
    }
  }

  const relay = {
    deps,
    view: () => view,
    subscribe(fn: (view: RelayView) => void) {
      subs.add(fn)
      return () => void subs.delete(fn)
    },
    /** 청구 탭을 열 때(AC-19112.1 · .4 · AC-19115.2) */
    async start() {
      const g = ++gen
      let links: { link: string }[]
      try {
        const answer: unknown = (await deps.call('phone.links', {}))?.links
        if (!Array.isArray(answer) || !answer.every((item) => typeof item?.link === 'string')) throw new Error('E-BRIDGE-BAD-REPLY')
        links = answer
      } catch {
        if (g === gen) set(NONE) // 옛 도우미 · 확장 길(새 명령을 모름) · 틀린 답
        return
      }
      let pair: Awaited<ReturnType<typeof checkPair<'pc'>>>
      try {
        pair = await checkPair(pairDeps, 'pc')
      } catch (error) {
        if (g === gen) set({ k: 'off', code: linkCodeOf(error) })
        return
      }
      if (g !== gen) return
      const mine = pair?.record.stage === 'on' ? pair.record.link : null
      for (const { link } of links) if (link !== mine) await deps.call('phone.off', { link }).catch(() => null)
      if (g !== gen) return
      if (!pair) return set(OFF)
      if (pair.row === null) return set(NONE) // 관리자 보는 중: RLS가 짝 줄을 숨긴다
      const { record: found, row } = pair
      if (found.stage !== 'on' || row.state !== 'on' || !links.some((item) => item.link === found.link)) {
        // 기다리던 짝(탭을 다시 열었다) · 도우미에 없는 짝 · 서버가 끝낸 짝: 끊고 처음으로
        await endPair(pairDeps, 'pc').catch(() => undefined)
        if (g === gen) set(OFF)
        return
      }
      goOn(found, row.phoneSeen)
    },
    /** [폰 연결하기](AC-19104.3) */
    async connect() {
      if (view.k !== 'off') return
      const g = ++gen
      let wait: PcWait
      try {
        wait = await startPc(pairDeps)
      } catch (error) {
        if (g === gen) set({ k: 'off', code: linkCodeOf(error) })
        return
      }
      if (g !== gen) return
      set({ k: 'wait' })
      waitFrom = now()
      waitTicks = deps.makeTicks()
      waitTicks.start(POLL_MS.pc, () => void watch(wait, g))
    },
    /** PC [취소] · 기다림 10분 지남 · 도우미 창 [취소](AC-19104.7) */
    async cancel() {
      gen++
      stopWait()
      poller.stop()
      record = null
      await endPair(pairDeps, 'pc').catch(() => undefined)
      set(OFF)
    },
    /** [연결 끊기](AC-19112.3) */
    async disconnect() {
      const link = record?.link
      gen++
      poller.stop()
      record = null
      run = null
      if (link) await deps.call('phone.off', { link }).catch(() => null)
      await endPair(pairDeps, 'pc').catch(() => undefined)
      set(OFF)
    },
    /** 카드 [멈추기](AC-19111.1): 다음 묶음을 보내지 않는다 */
    stop() {
      if (!run || run.stopping) return
      deps.channel.tell({ type: 'phoneStop' })
      run.stopping = true
      showRun()
    },
    /** 청구 탭을 떠날 때: 시계를 멈춘다(짝은 그대로) */
    dispose() {
      gen++
      stopWait()
      poller.stop()
      subs.clear()
    },
  }
  return relay
}
export type PhoneRelay = ReturnType<typeof createPhoneRelay>

/** ClaimScreen 안: make가 null이면(체험판 · 관리자 보기) 돌지 않는다 */
export function usePhoneRelay(make: (() => RelayDeps) | null) {
  const [relay] = useState(() => (make ? createPhoneRelay(make()) : null))
  useEffect(() => {
    if (!relay) return
    void relay.start()
    return () => relay.dispose()
  }, [relay])
  const view = useSyncExternalStore(
    (fn) => (relay ? relay.subscribe(fn) : () => undefined),
    () => (relay ? relay.view() : NONE),
    () => NONE,
  )
  return { relay, view }
}
