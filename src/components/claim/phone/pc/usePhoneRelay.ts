'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { BridgeError } from '@/lib/bridge/protocol'
import { isErrorCode } from '@/lib/errors'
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
 * off = PC ①(앞 짝짓기가 오류로 끝났으면 그 번호), wait = PC ②, on = PC ③(넣는 중이면 run이 있고 PC ④).
 * on의 code = 폰으로 목록 · 오류 · 끝을 몇 번 해 봐도 보내지 못한 번호(다음에 보내지면 null)
 */
export type RelayView =
  | { k: 'none' }
  | { k: 'off'; code: string | null }
  | { k: 'wait' }
  | { k: 'on'; label: string; pairedAt: string; seen: string | null; run: RelayRun | null; code: string | null }

type Opened = Extract<PrecheckToScreen, { type: 'phoneOpen' }>
type Sealed = Extract<PrecheckToScreen, { type: 'phoneSeal' }>

export type RelayDeps = {
  keys: PhoneKeys
  server: Pick<PhoneServer, 'open' | 'findWaiting' | 'join' | 'readLink' | 'reveal' | 'on' | 'off' | 'send' | 'poll'>
  /** 시계 하나를 만든다(가려진 탭에서도 덜 늦는 Worker 시계, tickClient) */
  makeTicks(): TickSource
  call: UseBridge['call']
  channel: Pick<ClaimChannel, 'ask' | 'nextAsk' | 'nextRun' | 'startInput' | 'onPart' | 'tell' | 'keptMemo' | 'keepMemo' | 'inputBusy' | 'setInputBusy'>
  /** 도우미 진행(지금 묶음 안에서 넣은 수) */
  onProgress?(fn: (progress: Progress) => void): () => void
  /** PC에서 사람이 청구 탭을 쓰는 중인가(입력 · 불러오기 · 비트 메모 읽기 중, AC-19107.1) */
  busy(): boolean
  /** [자료 불러오기]처럼 비트에서 다시 읽는다: 그날이 불러온 기간 안이면 그 기간, 아니면 그날만. 되면 참 */
  load(day: string): Promise<boolean>
  /** PC [비트에 입력] 앞과 같은 설정 확인(ClaimScreen checkFresh): 불러온 뒤 설정이 그대로면 참. 없으면 늘 참 */
  fresh?(): Promise<boolean>
  /** 폰 글을 Worker에 풀어 달라기 전에 PC 메모 칸과 같은 특정내역 · 상병 설정(noteCodes)을 알린다(MemoPanel.tellCodes와 같은 값) */
  prepare?(): void
  /** 다시 보내기 전 쉼(시험은 바로) */
  wait?(ms: number): Promise<void>
  now?: () => number
}

const OFF: RelayView = { k: 'off', code: null }
const NONE: RelayView = { k: 'none' }
/** 진행 글 사이(묶음이 바뀔 때는 바로): 서버 한도 1시간 300글(R3) */
export const RUN_GAP_MS = 2000
/** 목록 · 오류 · 상태 · 끝을 보내 보는 수와 그 사이 쉼 */
const SEND_TRIES = 3
const SEND_GAP_MS = 1500
/** Worker가 고치기를 못 했는데 번호를 주지 않았을 때: 그새 PC 자료가 바뀌었다(대상 없음) */
const EDIT_FAILED = 'E-PHONE-CHANGED'
/** 폰이 저절로 부른 목록은 그 PC의 마우스 · 키보드를 이만큼(초) 쓰지 않았을 때만(AC-19116.6): 청구 탭의 2분(PHONE_BUSY_MS)과 같다 */
const IDLE_SECONDS = 120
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
  /** 넣는 중. sent = 폰에 보낸 수 · at = 그때, held = 2초가 안 돼 미룬 수 */
  let run: (RelayRun & { from: number; sent: number; at: number; held: boolean }) | null = null
  /** 폰 넣기를 시작하는 중(설정 확인 등): 그사이 온 목록 · 넣기는 바쁨 */
  let starting = false
  let queue: Promise<void> = Promise.resolve()
  /** 보내기 차례 줄: 진행 · 끝이 보낸 차례대로 나간다(U3) */
  let outbox: Promise<void> = Promise.resolve()
  const pause = deps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const inputOn = () => run !== null || starting

  const set = (next: RelayView) => {
    view = next
    for (const fn of [...subs]) fn(next)
  }
  const showRun = () => {
    if (view.k !== 'on') return
    set({ ...view, run: run ? { day: run.day, done: run.done, total: run.total, stopping: run.stopping } : null })
  }
  const showCode = (code: string | null) => {
    if (view.k === 'on' && view.code !== code) set({ ...view, code })
  }

  const poller = createPoller({
    poll: (link, side, after) => deps.server.poll(link, side, after),
    ticks: deps.makeTicks(),
    now,
    // 글은 차례로 하나씩 처리한다. 하나가 실패해도 다음 글은 그대로 받는다
    onMsg: (msg) => void (queue = queue.then(() => take(msg)).catch(() => undefined)),
    onState: (state) => {
      if (view.k === 'on' && view.seen !== state.otherSeen) set({ ...view, seen: state.otherSeen })
      flushRun() // 2초가 안 돼 미룬 진행 수를 시계마다 보낸다(마지막 수는 늘 간다)
    },
    onOff: () => void goneOff(),
  })

  function stopWait() {
    waitTicks?.stop()
    waitTicks = null
  }

  function goOn(next: PcOn, phoneSeen: string | null) {
    record = next
    set({ k: 'on', label: next.label, pairedAt: next.pairedAt, seen: phoneSeen, run: null, code: null })
    // 다시 연 탭은 처리한 글 뒤부터 받는다: 지난 한 시간의 고치기 · 넣기를 다시 하지 않는다(U1)
    poller.start(next.link, 'pc', POLL_MS.pc, next.read ?? 0)
  }

  /** 처리하기 전에 그 글 번호를 열쇠 상자에 남긴다. 남기지 못하면 처리하지 않는다(다시 열었을 때 두 번 넣지 않게) */
  async function take(msg: PolledMsg) {
    const mine = record
    if (!mine) return
    if (!(await deps.keys.markRead(mine.link, msg.id).catch(() => false)) || record !== mine) return
    await handle(msg)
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

  /** 잠가 보낸다(보내기 차례 줄에 선다). Worker가 잠그지 못하면 그 번호를 오류 글로 보낸다 */
  function say(link: string, key: CryptoKey, what: PhoneSealWhat, about: PhoneAbout): Promise<void> {
    const job = outbox.then(() => deliver(link, key, what, about))
    outbox = job.catch(() => undefined)
    return job
  }

  async function deliver(link: string, key: CryptoKey, what: PhoneSealWhat, about: PhoneAbout): Promise<void> {
    const answer = await deps.channel.ask<Sealed>({ type: 'phoneSeal', ask: deps.channel.nextAsk(), key, link, what })
    if (!answer.ok) {
      if (what.k !== 'error') await deliver(link, key, { k: 'error', code: answer.code, about }, about)
      return
    }
    // 진행 글은 다음 진행이 대신하므로 한 번만 해 본다. 목록 · 오류 · 상태 · 끝은 몇 번 다시 해 본다(넣기는 폰이 저절로 다시 보내지 않는다)
    const tries = what.k === 'run' ? 1 : SEND_TRIES
    for (let n = 1; ; n++) {
      try {
        await deps.server.send(link, 'pc', answer.sealed)
        if (record?.link === link) showCode(null)
        return
      } catch (error) {
        const code = linkCodeOf(error)
        if (code === 'E-PHONE-TOO-BIG') {
          // 다시 해도 크다: 폰에 그 번호를 보낸다
          if (what.k !== 'error') await deliver(link, key, { k: 'error', code, about }, about)
          return
        }
        if (n >= tries) {
          if (what.k !== 'run' && record?.link === link) showCode(code)
          return
        }
        await pause(SEND_GAP_MS * n)
      }
    }
  }

  /** 미룬 진행 수를 보낸다(2초가 지났으면) */
  function flushRun() {
    const mine = record
    if (!run || !run.held || !mine || now() - run.at < RUN_GAP_MS) return
    sendRun(mine)
  }
  function sendRun(mine: PcOn) {
    if (!run) return
    run.held = false
    run.sent = run.done
    run.at = now()
    void say(mine.link, mine.key, { k: 'run', done: run.done }, 'input')
  }
  /** 바쁨 · 설정 확인: 확인이 던지면 바뀐 것으로 본다(넣지 않는다) */
  const fresh = () => (deps.fresh ? deps.fresh().catch(() => false) : Promise.resolve(true))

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

  /** 그 PC를 사람이 쓰는 중인가. 못 재면(도우미가 답하지 않음 · 내원내역 창 없음) 쓰는 중으로 본다 */
  async function inUse(): Promise<boolean> {
    const listed = await deps.call('bit.listPeriod', {}).catch(() => null)
    return listed === null || listed.idle === null || listed.idle < IDLE_SECONDS
  }

  /** 폰이 저절로 부른 목록(auto)을 마지막으로 보낸 날. 사람이 부른 목록을 보내면 없다: 그 목록의 넣기만 첫 묶음 앞에 다시 본다(AC-19116.6) */
  let autoDay: string | null = null

  async function handle(msg: PolledMsg) {
    const mine = record
    if (!mine) return
    const { link, key } = mine
    // 고치기 · 목록 · 넣기는 Worker의 특정내역 · 상병 설정을 쓴다: 날짜 칸에 머문 PC도 메모 칸과 같은 설정을 먼저 알린다(U7)
    deps.prepare?.()
    const opened = await deps.channel.ask<Opened>({ type: 'phoneOpen', ask: deps.channel.nextAsk(), key, link, sealed: { iv: msg.iv, body: msg.body } })
    if (record !== mine) return
    if (!opened.ok) {
      // 풀지 못한 글은 버린다(번호도 폰에 보내지 않는다). 푼 뒤 고치기를 거절한 번호(바쁨 · 저장 실패)는 폰 고치기 화면에 보낸다
      if (opened.code !== 'E-PHONE-BAD') return say(link, key, { k: 'error', code: opened.code, about: 'edit' }, 'edit')
      return
    }
    const cmd = opened.cmd
    switch (cmd.k) {
      case 'ask':
        return say(link, key, await stateWhat(), 'state')
      case 'list': {
        if (inputOn() || deps.busy() || deps.channel.inputBusy()) return say(link, key, { k: 'error', code: 'E-PHONE-BUSY', about: 'list' }, 'list')
        if (cmd.auto && (await inUse())) return say(link, key, { k: 'error', code: 'E-PHONE-BUSY', about: 'list' }, 'list')
        // 늘 다시 읽는다: 그새 비트에 적힌 메모 · 새 환자 · 바뀐 설정이 든다(AC-19107.1)
        if (!(await deps.load(cmd.day).catch(() => false))) return say(link, key, { k: 'error', code: 'E-CLAIM-PARTIAL', about: 'list' }, 'list')
        autoDay = cmd.auto ? cmd.day : null
        return say(link, key, { k: 'list', day: cmd.day }, 'list')
      }
      case 'edit': {
        // 고친 것은 Worker가 그 PC에 저장했다(AC-19108.2). 새 목록을 보내면 폰이 목록으로 돌아간다.
        // 못 했으면(넣는 중 · 대상 없음 · 저장 실패) 목록 대신 그 번호를 보내 폰이 고치기 화면에 머문다(U2)
        if (!cmd.ok) {
          const code: unknown = 'code' in cmd ? cmd.code : undefined
          return say(link, key, { k: 'error', code: typeof code === 'string' && isErrorCode(code) ? code : EDIT_FAILED, about: 'edit' }, 'edit')
        }
        return say(link, key, { k: 'list', day: cmd.day }, 'edit')
      }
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
    if (inputOn() || deps.busy() || deps.channel.inputBusy()) return say(link, key, { k: 'error', code: 'E-PHONE-BUSY', about: 'input' }, 'input')
    starting = true
    let same: boolean
    let used: boolean
    try {
      same = await fresh()
      // 목록을 읽는 사이 사람이 비트를 쓰기 시작했을 수 있다: 넣기는 비트 화면을 움직인다
      used = autoDay === day && (await inUse())
    } finally {
      starting = false
    }
    if (record !== mine) return
    // 불러온 뒤 설정이 바뀌었다: PC [비트에 입력]처럼 넣지 않고, 폰이 다시 불러와 보게 한다(U6)
    if (!same) return say(link, key, { k: 'error', code: 'E-PHONE-CHANGED', about: 'input' }, 'input')
    if (used || inputOn() || deps.busy() || deps.channel.inputBusy()) return say(link, key, { k: 'error', code: 'E-PHONE-BUSY', about: 'input' }, 'input')
    const number = deps.channel.nextRun()
    const current = { day, done: 0, total: count, stopping: false, from: 0, sent: -1, at: Number.NEGATIVE_INFINITY, held: false }
    run = current
    // PC 청구 탭도 입력 중이다: [비트에 입력] · 떠날 때 맡긴 결과 버리기가 PC 입력과 같은 길을 쓴다(U5).
    // 짝이 끊겨도 Worker는 끝까지 넣으므로 끝 답이 올 때 푼다
    deps.channel.setInputBusy(true)
    /** 묶음이 바뀌면(part) 바로, 그 밖에는 2초에 한 번 보낸다. 미룬 수는 다음 진행이나 시계에 보낸다 */
    const progress = (done: number, part = false) => {
      if (run !== current) return
      current.done = Math.min(Math.max(done, 0), current.total)
      showRun()
      if (current.done === current.sent) {
        current.held = false
        return
      }
      if (!part && now() - current.at < RUN_GAP_MS) {
        current.held = true
        return
      }
      sendRun(mine)
    }
    const offPart = deps.channel.onPart((part) => {
      if (part.run !== number) return
      current.from = part.from
      current.total = part.total
      progress(part.from, true)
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
      deps.channel.setInputBusy(false)
      if (run === current) {
        run = null
        showRun()
      }
    }
  }

  /**
   * 기다리는 짝 보기(4초마다): 폰이 열쇠를 넣으면(meet) 먼저 PC 열쇠 · 한 번 값을 드러내고(phone_link_reveal, design.md 2-2),
   * 서버가 받으면 도우미 창을 띄운다(AC-19104.5). 드러내기가 거절 · 실패하거나 도우미가 거절하면 짝을 끊고 열쇠를 지우고 ①
   */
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
    let revealed: boolean
    try {
      revealed = await deps.server.reveal(wait.link, wait.pcKey, wait.pcNonce)
    } catch (error) {
      pairing = false
      if (g === gen) await relay.cancel(linkCodeOf(error))
      return
    }
    if (g !== gen) {
      pairing = false
      return
    }
    // 그새 짝이 바뀜 · 이미 드러냄 · 잠금 값이 다름: 도우미 창을 띄우지 않는다
    if (!revealed) {
      pairing = false
      return void relay.cancel()
    }
    let paired = false
    /** 도우미가 거절한 번호(등록 없음 E-PHONE-NOT-PAIRED 등). 번호 없는 실패 · [취소]는 null */
    let refused: string | null = null
    try {
      paired = (await deps.call('phone.pair', { link: wait.link, pcKey: wait.pcKey, pcNonce: wait.pcNonce, ...phone })).paired === true
    } catch (error) {
      paired = false
      refused = error instanceof BridgeError ? error.code : null
    } finally {
      pairing = false
    }
    if (g !== gen) {
      // 그사이 PC [취소] · 다시 열기가 이겼다: 뒤늦게 [연결]이 왔으면 도우미에만 남은 그 짝을 지운다(U8)
      if (paired) await deps.call('phone.off', { link: wait.link }).catch(() => null)
      return
    }
    if (!paired) return void relay.cancel(refused) // 도우미 창 [취소] · 5분 지남(AC-19104.7) · 도우미 거절(AC-19105.1)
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
      // 서버가 끝냈으면 checkPair가 열쇠를 지우므로 이 브라우저 짝 id를 먼저 본다
      const own = (await deps.keys.load('pc').catch(() => null))?.link ?? null
      let pair: Awaited<ReturnType<typeof checkPair<'pc'>>>
      try {
        pair = await checkPair(pairDeps, 'pc')
      } catch (error) {
        if (g === gen) set({ k: 'off', code: linkCodeOf(error) })
        return
      }
      if (g !== gen) return
      // 한 PC 도우미에는 다른 브라우저(크롬 사람) 짝도 있다(20개까지, design.md). 이 브라우저 짝이 아닌 것은
      // 서버가 끝낸(off) 것만 지운다(U9 · AC-19112.4 도우미에만 남은 짝)
      const ended = async (skip: string | null) => {
        for (const { link } of links) {
          if (link === skip || link === own) continue
          const other = await deps.server.readLink(link).catch(() => undefined)
          if (other?.state === 'off') await deps.call('phone.off', { link }).catch(() => null)
        }
      }
      if (!pair) {
        // 서버가 끝낸 이 브라우저 짝(checkPair가 열쇠를 지웠다)도 도우미에서 지운다
        if (own && links.some((item) => item.link === own)) await deps.call('phone.off', { link: own }).catch(() => null)
        await ended(null)
        if (g === gen) set(OFF)
        return
      }
      if (pair.row === null) return set(NONE) // 관리자 보는 중: RLS가 짝 줄을 숨긴다
      const { record: found, row } = pair
      if (found.stage !== 'on' || row.state !== 'on' || !links.some((item) => item.link === found.link)) {
        // 기다리던 짝(탭을 다시 열었다) · 도우미에 없는 짝 · 서버가 끝낸 짝: 도우미에 있으면 지우고, 끊고 처음으로
        if (links.some((item) => item.link === found.link)) await deps.call('phone.off', { link: found.link }).catch(() => null)
        await endPair(pairDeps, 'pc').catch(() => undefined)
        await ended(null)
        if (g === gen) set(OFF)
        return
      }
      goOn(found, row.phoneSeen)
      await ended(found.link)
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
    /** PC [취소] · 기다림 10분 지남 · 도우미 창 [취소](AC-19104.7). 짝짓기가 오류로 끝났으면 그 번호를 ①에 보인다(AC-19104.5 · AC-19105.1) */
    async cancel(code: string | null = null) {
      gen++
      stopWait()
      poller.stop()
      record = null
      await endPair(pairDeps, 'pc').catch(() => undefined)
      set(code ? { k: 'off', code } : OFF)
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
