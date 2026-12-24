'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { BridgeError } from '@/lib/bridge/protocol'
import { isErrorCode } from '@/lib/errors'
import { linkCodeOf } from '@/lib/phoneLink/errors'
import type { PcOn, PcWait, PhoneKeys } from '@/lib/phoneLink/keys'
import { endPair, startPc } from '@/lib/phoneLink/pair'
import { createPoller, NEAR_MS, POLL_MS, type Poller } from '@/lib/phoneLink/poll'
import { WAIT_MS, type LinkRow, type PhoneServer, type PolledMsg } from '@/lib/phoneLink/server'
import type { Progress } from '@/types/bridge'
import { spanOf, spanSelection } from '@/lib/phoneMemo/span'
import type { PhoneAbout, PhoneSpan } from '@/types/phoneMemo'
import type { PhoneCmd, PhoneSealWhat, PrecheckToScreen } from '@/types/precheck'
import type { TickSource } from '@/workers/tickClient'
import type { ClaimChannel } from '../../claimLoad'
import type { UseBridge } from '../../useBridge'
import { createErpRelay, type ErpCmd, type ErpPlace, type ErpRelay, type ErpRelayDeps, type ErpShown } from './erpRelay'

// PC 청구 탭의 폰 이어 주기(specs/phone-memo design.md 4-4 · 4-5).
// 이 화면 코드는 잠긴 글(iv · body)과 CryptoKey 손잡이만 다룬다. 푸는 것 · 목록 · 묶음은 precheck Worker가 하고(AC-19112.5),
// 여기에는 날짜 · 종류 · 수 · 폰 이름만 온다. 서버로 가는 것은 잠긴 글뿐이다(AC-19114.3). 오류는 번호만 남긴다(AC-19114.4)
// 한 PC에 폰 · 태블릿을 여러 대 잇는다(REQ-19118): 기기마다 따로 묻고, 받은 글은 한 줄로 하나씩 처리하고, 답은 물은 기기에만 보낸다

/** 넣는 중: 그날(기간) · 넣은 수 · 모두 수 · 멈추는 중 */
export type RelayRun = PhoneSpan & { done: number; total: number; stopping: boolean }
/** 이어진 기기 하나: 짝 id · 이름 · 이은 때 · 마지막 연락 */
export type RelayDevice = { link: string; label: string; pairedAt: string; seen: string | null }
/**
 * 카드 상태. none = 카드 없음(확인 중 · 옛 도우미 · 확장 길 · 관리자 보는 중, AC-19115.2 · AC-19113.3),
 * off = PC ①(앞 짝짓기가 오류로 끝났으면 그 번호), wait = PC ②, on = PC ③(이은 차례의 기기들, 넣는 중이면 run이 있고 PC ④).
 * on의 erp = 폰이 시킨 ERP 마감일지를 채우는 중(specs/phone-erp, 아니면 칸이 없다), adding = 기기를 더 잇는 중(PC ②의 글), code = 폰으로 목록 · 오류 · 끝을 몇 번 해 봐도 보내지 못했거나(다음에 보내지면 null) 더 잇기가 실패한 번호
 */
export type RelayView =
  | { k: 'none' }
  | { k: 'off'; code: string | null }
  | { k: 'wait' }
  | { k: 'on'; devices: RelayDevice[]; adding: boolean; run: RelayRun | null; erp?: ErpShown; code: string | null }

type Opened = Extract<PrecheckToScreen, { type: 'phoneOpen' }>
type Sealed = Extract<PrecheckToScreen, { type: 'phoneSeal' }>

export type RelayDeps = {
  keys: PhoneKeys
  server: Pick<PhoneServer, 'open' | 'findWaiting' | 'join' | 'readLink' | 'reveal' | 'on' | 'off' | 'send' | 'poll'>
  /** 시계 하나를 만든다(가려진 탭에서도 덜 늦는 Worker 시계, tickClient) */
  makeTicks(): TickSource
  call: UseBridge['call']
  channel: Pick<ClaimChannel, 'ask' | 'nextAsk' | 'nextRun' | 'startInput' | 'onPart' | 'onRefresh' | 'tell' | 'keptMemo' | 'keepMemo' | 'inputBusy' | 'setInputBusy'>
  /** 도우미 진행(지금 묶음 안에서 넣은 수) */
  onProgress?(fn: (progress: Progress) => void): () => void
  /** PC에서 사람이 청구 탭을 쓰는 중인가(입력 · 불러오기 · 비트 메모 읽기 중, AC-19107.1) */
  busy(): boolean
  /** PC 청구 탭이 비트 자료를 읽는 중인가: 도우미가 그 일이 끝나야 ERP 진행에 답한다 */
  reading(): boolean
  /** 그날(기간 전체)이 지금 불러온 기간 안인가. 다른 기기가 다른 날을 불러 갔으면 거짓이다(AC-19118.5) */
  has(day: string, to?: string): boolean
  /** [자료 불러오기]처럼 비트에서 다시 읽는다: 그날(기간 전체)이 불러온 기간 안이면 불러온 기간, 아니면 그날(기간)만. 되면 참 */
  load(day: string, to?: string): Promise<boolean>
  /** PC [비트에 입력] 앞과 같은 설정 확인(ClaimScreen checkFresh): 불러온 뒤 설정이 그대로면 참. 없으면 늘 참 */
  fresh?(): Promise<boolean>
  /** 폰 글을 Worker에 풀어 달라기 전에 PC 메모 칸과 같은 특정내역 · 상병 설정(noteCodes)을 알린다(MemoPanel.tellCodes와 같은 값) */
  prepare?(): void
  /** 도우미가 비트를 저절로 열고 날짜를 맞추는 판인가(specs/bit-open, BIT_OPEN_HELPER) */
  opensBit(): boolean
  /** ERP 마감(specs/phone-erp): 도우미가 새 명령을 아는 판인가 · 병원 이름과 코드 설정 읽기 */
  erpReady(): boolean
  readErp(): Promise<ErpPlace>
  /** ERP 이어 주기를 바꿔 끼운다(의사랑 병원, specs/phone-erp-uis design.md 5절). 없으면 비트용이다 */
  erp?(deps: ErpRelayDeps): ErpRelay
  /** 거짓이면 청구메모 글을 하지 않고 E-PHONE-UIS로 답한다(AC-20002.5) */
  memo?: false
  /** 늘 연결(specs/phone-always): 도우미가 연 이어 주는 쪽이 돌린다. 폰에 알리는 상태에 always를 싣고, 넣기 앞에 저장된 작업을 다시 읽는다 */
  always?: boolean
  /** 불러온 기간의 저장된 작업만 도우미에서 다시 읽는다(AC-19705.2: 그새 청구 탭에서 고친 것). 되면 참 */
  refresh?(): Promise<boolean>
  /** 폰이 보낸 글을 받았다(AC-19702.6의 30분 셈) */
  heard?(): void
  /** 다시 보내기 전 쉼(시험은 바로) */
  wait?(ms: number): Promise<void>
  now?: () => number
}

const NONE: RelayView = { k: 'none' }
/** 진행 글 사이(묶음이 바뀔 때는 바로): 서버 한도 1시간 300글(R3) */
export const RUN_GAP_MS = 2000
/** 목록 · 오류 · 상태 · 끝을 보내 보는 수와 그 사이 쉼 */
const SEND_TRIES = 3
const SEND_GAP_MS = 1500
/** 마지막 연락 때가 이보다 덜 바뀌면 카드를 다시 그리지 않는다(AC-19119.3) */
const REDRAW_MS = 30_000
/** Worker가 고치기를 못 했는데 번호를 주지 않았을 때: 그새 PC 자료가 바뀌었다(대상 없음) */
const EDIT_FAILED = 'E-PHONE-CHANGED'
/** 폰이 저절로 부른 목록은 그 PC의 마우스 · 키보드를 이만큼(초) 쓰지 않았을 때만(AC-19116.6): 청구 탭의 2분(PHONE_BUSY_MS)과 같다 */
const IDLE_SECONDS = 120
/** 청구메모 글마다 거절할 때 알릴 일(멈추기는 넣기의 것이다) */
const MEMO_ABOUT: Readonly<Record<Exclude<PhoneCmd['k'], ErpCmd['k']>, PhoneAbout>> = { ask: 'state', list: 'list', edit: 'edit', input: 'input', stop: 'input' }
const isErp = (cmd: PhoneCmd): cmd is ErpCmd => !(cmd.k in MEMO_ABOUT)

export function createPhoneRelay(deps: RelayDeps) {
  const now = deps.now ?? Date.now
  const pairDeps = { keys: deps.keys, server: deps.server }
  const subs = new Set<(view: RelayView) => void>()
  let view: RelayView = NONE
  /** 청구 탭을 연 차례 · 짝짓기 차례: 늦게 온 답은 버린다. 둘을 나눠 이어진 기기가 끊겨도 기다리던 짝짓기는 이어진다 */
  let life = 0
  let attempt = 0
  /** 청구 탭을 떠났다: 아직 처리하지 않은 글은 번호를 남기지 않고 두어 다시 연 화면이 한다 */
  let left = false
  /** 카드를 보일 수 있다: 도우미가 phone.links에 답했고 관리자 보는 중이 아니다 */
  let shown = false
  /** 이어진 기기(짝 id로, 이은 차례). autoDay = 그 기기가 저절로 부른 목록(auto)을 마지막으로 보낸 날. 사람이 부른 목록을 보내면 없다: 그 목록의 넣기만 첫 묶음 앞에 다시 본다(AC-19116.6) */
  type Device = { record: PcOn; seen: string | null; /** 카드에 그린 마지막 연락 때 */ drawn: string | null; /** 연락 때가 마지막으로 바뀐 때(이 PC 시계). 바뀐 적이 없으면 null */ metAt: number | null; poller: Poller; autoDay: string | null }
  const devices = new Map<string, Device>()
  /** 폰이 열쇠를 넣기를 기다리는 짝 */
  let waiting: PcWait | null = null
  let opening = false
  let waitTicks: TickSource | null = null
  let waitFrom = 0
  /** 도우미 짝 창이 떠 있다 */
  let pairing = false
  let code: string | null = null
  /** 여는 때 서버에서 못 읽은 기기가 있어 그 번호를 보이고 있다: 한 번 이어지면 거둔다 */
  let unread = false
  /** 넣는 중. link = 시킨 기기, sent = 폰에 보낸 수 · at = 그때, held = 2초가 안 돼 미룬 수 */
  let run: (RelayRun & { link: string; from: number; sent: number; at: number; held: boolean }) | null = null
  /** 폰이 시킨 넣기가 비트에서 도는 중: 시킨 기기가 끊겨 run이 없어져도 끝 답까지 참이다(PC 청구 화면을 막는다, AC-19118.1) */
  let entering = false
  /** 폰 넣기를 시작하는 중(설정 확인 등)인 기기: 그사이 온 목록 · 넣기는 바쁨 */
  let starting: string | null = null
  let queue: Promise<void> = Promise.resolve()
  /** 보내기 차례 줄: 진행 · 끝이 보낸 차례대로 나간다(U3) */
  let outbox: Promise<void> = Promise.resolve()
  /** 처리하는 중인 폰 글과 보내는 중인 답의 수 */
  let working = 0
  const counted = (job: Promise<void>): Promise<void> => {
    working++
    return job.finally(() => void working--)
  }
  const pause = deps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const inputOn = () => run !== null || starting !== null
  /** 비트에 넣는 중(폰이든 PC든)이거나 도우미 짝 창이 떠 있다. 도우미는 일을 하나씩 해서 그동안 부른 것은 그 일이 끝나야 답한다 */
  const helperTaken = () => pairing || inputOn() || deps.channel.inputBusy()
  const blocked = () => helperTaken() || deps.busy()
  const isOn = (device: Device) => devices.get(device.record.link) === device
  /** 폰이 시킨 ERP 마감일지(specs/phone-erp). 청구메모를 넣는 동안은 ERP를, ERP를 채우는 동안은 폰 청구메모 넣기를 막는다(AC-19403.6) */
  let erpShown: ErpShown | null = null
  const erp: ErpRelay = (deps.erp ?? createErpRelay)({
    call: deps.call,
    ticks: deps.makeTicks(),
    read: deps.readErp,
    ready: deps.erpReady,
    memoBusy: helperTaken,
    reading: deps.reading,
    say: async (link, what, about) => {
      const device = devices.get(link)
      if (device) await say(device, what, about)
    },
    onRun: (next) => {
      erpShown = next
      draw()
    },
    now,
  })

  const draw = () => {
    if (!shown) view = NONE
    else if (devices.size > 0) {
      for (const device of devices.values()) device.drawn = device.seen
      view = {
        k: 'on',
        devices: [...devices.values()].map(({ record: { link, label, pairedAt }, seen }) => ({ link, label, pairedAt, seen })),
        adding: waiting !== null,
        run: run ? { ...spanOf(run), done: run.done, total: run.total, stopping: run.stopping } : null,
        ...(erpShown ? { erp: erpShown } : {}),
        code,
      }
    } else view = waiting ? { k: 'wait' } : { k: 'off', code }
    for (const fn of [...subs]) fn(view)
  }
  const showCode = (next: string | null) => {
    if (code === next) return
    code = next
    draw()
  }

  function stopWait() {
    waitTicks?.stop()
    waitTicks = null
  }

  /** 그 기기가 연락하는 동안은 1초, 아니면 4초마다 묻는다(AC-19119.1). 서버가 준 때는 바뀌었는지만 본다: 이 PC 시계가 틀려도 된다 */
  const pace = (device: Device) => device.poller.setInterval(near(device) ? POLL_MS.pcNear : POLL_MS.pc)
  /** 음수는 이 PC 시계가 뒤로 당겨진 것이다: 멀어진 것으로 본다 */
  const near = ({ metAt }: Device) => metAt !== null && now() >= metAt && now() - metAt < NEAR_MS
  /** 카드의 마지막 연락 글자가 달라질 만큼 바뀌었나 */
  const moved = (drawn: string | null, seen: string | null) => drawn !== seen && !(drawn && seen && Math.abs(Date.parse(seen) - Date.parse(drawn)) < REDRAW_MS)

  function goOn(record: PcOn, seen: string | null) {
    const poller = createPoller({
      poll: (link, side, after) => deps.server.poll(link, side, after),
      ticks: deps.makeTicks(),
      now,
      // 글은 모든 기기 것을 합쳐 차례로 하나씩 처리한다(비트 읽기가 겹치지 않게). 하나가 실패해도 다음 글은 그대로 받는다
      onMsg: (msg) => void (queue = counted(queue.then(() => take(device, msg)).catch(() => undefined))),
      onState: (state) => {
        if (device.seen !== state.otherSeen) device.metAt = now()
        device.seen = state.otherSeen
        pace(device)
        // 연락이 멈추면 더 바뀌지 않는다: 그리지 않고 둔 마지막 때를 그린다
        const fresh = moved(device.drawn, device.seen) || (!near(device) && device.drawn !== device.seen) || unread
        if (unread) {
          unread = false
          code = null
        }
        if (fresh) draw()
        flushRun() // 2초가 안 돼 미룬 진행 수를 시계마다 보낸다(마지막 수는 늘 간다)
      },
      onOff: () => void goneOff(device),
      onError: () => pace(device),
    })
    const device: Device = { record, seen, drawn: seen, metAt: null, poller, autoDay: null }
    devices.set(record.link, device)
    draw()
    // 다시 연 탭은 처리한 글 뒤부터 받는다: 지난 한 시간의 고치기 · 넣기를 다시 하지 않는다(U1)
    poller.start(record.link, 'pc', POLL_MS.pc, record.read ?? 0)
  }

  /** 처리하기 전에 그 글 번호를 열쇠 상자에 남긴다. 남기지 못하면 처리하지 않는다(다시 열었을 때 두 번 넣지 않게) */
  async function take(device: Device, msg: PolledMsg) {
    if (left || !isOn(device)) return
    if (!(await deps.keys.markRead(device.record.link, msg.id).catch(() => false)) || !isOn(device)) return
    deps.heard?.()
    await handle(device, msg)
  }

  /** 그 기기를 잇던 것을 멈춘다. 그 기기가 시킨 넣기는 카드에서 거둔다(Worker는 끝까지 넣는다) */
  function forget(device: Device) {
    device.poller.stop()
    devices.delete(device.record.link)
    erp.forget(device.record.link)
    if (run?.link === device.record.link) run = null
  }

  /** 서버가 off(폰이 끊음 · 다섯을 넘어 끊김): 도우미 짝과 열쇠를 지운다. 남은 기기가 없으면 PC ① (AC-19112.4 · AC-19118.1) */
  async function goneOff(device: Device) {
    const { link } = device.record
    forget(device)
    draw()
    // 도우미는 넣는 중 · 짝 창이면 늦게 답한다: 기다리지 않고 열쇠부터 지운다
    await Promise.all([deps.call('phone.off', { link }).catch(() => null), deps.keys.drop('pc', link).catch(() => undefined)])
  }

  /** 잠가 보낸다(보내기 차례 줄에 선다). Worker가 잠그지 못하면 그 번호를 오류 글로 보낸다 */
  function say(device: Device, what: PhoneSealWhat, about: PhoneAbout): Promise<void> {
    const job = outbox.then(() => deliver(device, what, about))
    outbox = counted(job.catch(() => undefined))
    return job
  }

  async function deliver(device: Device, what: PhoneSealWhat, about: PhoneAbout): Promise<void> {
    if (!isOn(device)) return // 끊긴 기기에 다시 해 보느라 다른 기기의 답이 늦지 않게
    const { link, key } = device.record
    const answer = await deps.channel.ask<Sealed>({ type: 'phoneSeal', ask: deps.channel.nextAsk(), key, link, what })
    if (!answer.ok) {
      if (what.k !== 'error') await deliver(device, { k: 'error', code: answer.code, about }, about)
      return
    }
    // 진행 글은 다음 진행이 대신하므로 한 번만 해 본다. 목록 · 오류 · 상태 · 끝은 몇 번 다시 해 본다(넣기는 폰이 저절로 다시 보내지 않는다)
    const passing = what.k === 'run' || what.k === 'erpPull'
    const tries = passing ? 1 : SEND_TRIES
    for (let n = 1; ; n++) {
      try {
        await deps.server.send(link, 'pc', answer.sealed)
        if (isOn(device)) showCode(null)
        return
      } catch (error) {
        const failed = linkCodeOf(error)
        if (failed === 'E-PHONE-TOO-BIG') {
          // 다시 해도 크다: 폰에 그 번호를 보낸다
          if (what.k !== 'error') await deliver(device, { k: 'error', code: failed, about }, about)
          return
        }
        if (n >= tries || !isOn(device)) {
          if (!passing && isOn(device)) showCode(failed)
          return
        }
        await pause(SEND_GAP_MS * n)
      }
    }
  }

  /** 미룬 진행 수를 보낸다(2초가 지났으면) */
  function flushRun() {
    const device = run ? devices.get(run.link) : undefined
    if (!run || !run.held || !device || now() - run.at < RUN_GAP_MS) return
    sendRun(device)
  }
  function sendRun(device: Device) {
    if (!run) return
    run.held = false
    run.sent = run.done
    run.at = now()
    void say(device, { k: 'run', done: run.done }, 'input')
  }
  /** 바쁨 · 설정 확인: 확인이 던지면 바뀐 것으로 본다(넣지 않는다) */
  const fresh = () => (deps.fresh ? deps.fresh().catch(() => false) : Promise.resolve(true))

  /** 폰 [불러오기] 앞의 PC 상태(AC-19106.1): 비트 내원내역 기간 · 기관기호 · 준비됨. 비트를 저절로 여는 도우미면 기간이 없어도 된다(bit-open AC-19603.2) */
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
    const opens = deps.opensBit()
    return { k: 'state', period, institution, ready: registered && (opens || period !== null), ...(opens ? { opens } : {}), ...(deps.always ? { always: true as const } : {}) }
  }

  /** 그 PC를 사람이 쓰는 중인가. 못 재면(도우미가 답하지 않음 · 내원내역 창 없음) 쓰는 중으로 본다 */
  async function inUse(): Promise<boolean> {
    const listed = await deps.call('bit.listPeriod', {}).catch(() => null)
    return listed === null || listed.idle === null || listed.idle < IDLE_SECONDS
  }

  /**
   * 그 기기가 말한 날이 지금 불러온 기간에 없으면(다른 기기나 PC가 다른 날을 불러 감) 그날을 비트에서 다시 읽는다(AC-19118.5).
   * PC를 쓰는 중이거나 읽지 못하면 그 번호를 보내고 거짓. 저절로 부른 목록의 넣기는 첫 묶음 앞과 같이 PC를 쓰는 중인지도 본다
   */
  async function bring(device: Device, { day, to }: PhoneSpan, about: 'edit' | 'input'): Promise<boolean> {
    if (deps.has(day, to)) return true
    let failed: string | null = null
    if (blocked() || (about === 'input' && device.autoDay === day && (await inUse()))) failed = 'E-PHONE-BUSY'
    else if (!(await deps.load(day, to).catch(() => false))) failed = 'E-CLAIM-PARTIAL'
    if (failed === null) return isOn(device)
    void say(device, { k: 'error', code: failed, about }, about)
    return false
  }

  async function handle(device: Device, msg: PolledMsg) {
    const { link, key } = device.record
    // 거절은 보내기 줄에만 세우고 기다리지 않는다: 다시 보내는 동안 다른 기기의 [멈추기]가 밀리지 않게(AC-19118.4)
    const refuse = (failed: string, about: PhoneAbout) => void say(device, { k: 'error', code: failed, about }, about)
    const open = () => {
      // 고치기 · 목록 · 넣기는 Worker의 특정내역 · 상병 설정을 쓴다: 날짜 칸에 머문 PC도 메모 칸과 같은 설정을 먼저 알린다(U7)
      deps.prepare?.()
      return deps.channel.ask<Opened>({ type: 'phoneOpen', ask: deps.channel.nextAsk(), key, link, sealed: { iv: msg.iv, body: msg.body } })
    }
    let opened = await open()
    if (!isOn(device)) return
    if (deps.memo === false && opened.ok) {
      // 의사랑 병원: 청구메모 글은 비트 길을 타기 전에 거절한다
      const cmd: PhoneCmd = opened.cmd
      return isErp(cmd) ? erp.handle(link, cmd) : refuse('E-PHONE-UIS', MEMO_ABOUT[cmd.k])
    }
    if (opened.ok && opened.cmd.k === 'edit' && !opened.cmd.ok && opened.cmd.code === 'E-PHONE-GONE' && !deps.has(opened.cmd.day, opened.cmd.to)) {
      // Worker는 불러온 기간 밖의 날을 저장하지 않고 돌려보낸다: 그날을 다시 읽고 같은 글을 한 번 더 연다
      if (!(await bring(device, opened.cmd, 'edit'))) return
      opened = await open()
      if (!isOn(device)) return
    }
    if (!opened.ok) {
      // 풀지 못한 글은 버린다(번호도 폰에 보내지 않는다). 푼 뒤 고치기를 거절한 번호(바쁨 · 저장 실패)는 폰 고치기 화면에 보낸다
      if (opened.code !== 'E-PHONE-BAD') return refuse(opened.code, 'edit')
      return
    }
    const cmd = opened.cmd
    switch (cmd.k) {
      case 'ask':
        // 다른 기기가 넣는 중 · 짝 창이 떠 있는 중에 도우미를 부르면 이 줄이 막혀 넣는 기기의 [멈추기]도 늦는다(AC-19118.4 · .6)
        if (helperTaken() && (run?.link ?? starting) !== link) return refuse('E-PHONE-BUSY', 'state')
        return say(device, await stateWhat(), 'state')
      case 'list': {
        if (blocked()) return refuse('E-PHONE-BUSY', 'list')
        if (cmd.auto && (await inUse())) return refuse('E-PHONE-BUSY', 'list')
        // 늘 다시 읽는다: 그새 비트에 적힌 메모 · 새 환자 · 바뀐 설정이 든다(AC-19107.1)
        if (!(await deps.load(cmd.day, cmd.to).catch(() => false))) return refuse('E-CLAIM-PARTIAL', 'list')
        device.autoDay = cmd.auto ? cmd.day : null
        return say(device, { k: 'list', ...spanOf(cmd) }, 'list')
      }
      case 'edit': {
        // 고친 것은 Worker가 그 PC에 저장했다(AC-19108.2). 새 목록을 보내면 폰이 목록으로 돌아간다.
        // 못 했으면(넣는 중 · 대상 없음 · 저장 실패) 목록 대신 그 번호를 보내 폰이 고치기 화면에 머문다(U2)
        if (!cmd.ok) {
          const failed: unknown = 'code' in cmd ? cmd.code : undefined
          return refuse(typeof failed === 'string' && isErrorCode(failed) ? failed : EDIT_FAILED, 'edit')
        }
        return say(device, { k: 'list', ...spanOf(cmd) }, 'edit')
      }
      case 'input': {
        if (blocked() || (await erp.filling())) return refuse('E-PHONE-BUSY', 'input')
        if (!isOn(device)) return
        const held = deps.has(cmd.day, cmd.to)
        if (!(await bring(device, cmd, 'input'))) return
        // 폰이 본 뒤 청구 탭에서 고친 사람은 Worker가 새 글과 견줘 넣지 않는다(E-PHONE-CHANGED). 방금 비트에서 다시 읽었으면 저장된 작업도 이미 새것이다
        if (deps.always && held && !(await deps.refresh?.().catch(() => false))) return refuse('E-CLAIM-PARTIAL', 'input')
        if (!isOn(device)) return
        void runInput(device, spanOf(cmd), cmd.count) // 넣는 동안에도 멈추기 글을 받아야 해서 기다리지 않는다
        return
      }
      case 'stop':
        // 다른 기기가 시킨 넣기는 멈추지 않는다(Worker도 같다, AC-19118.4)
        if (run?.link === link) {
          run.stopping = true
          draw()
        }
        return
      case 'erp':
      case 'erpNums':
      case 'erpFill':
      case 'erpStop':
        // 저마다의 줄에서 한다: 여러 날 숫자를 세는 동안 다른 기기의 청구메모 [멈추기]가 밀리지 않게
        return erp.handle(link, cmd)
    }
  }

  /** 폰 [넣기](AC-19109.4 · .5 · .6): 그날 고르기로 폰 입력을 시키고 진행 · 끝을 잠가 보낸다 */
  async function runInput(device: Device, span: PhoneSpan, count: number) {
    const { link } = device.record
    const refuse = (failed: string) => say(device, { k: 'error', code: failed, about: 'input' }, 'input')
    if (blocked()) return refuse('E-PHONE-BUSY')
    starting = link
    let same: boolean
    let used: boolean
    try {
      same = await fresh()
      // 목록을 읽는 사이 사람이 비트를 쓰기 시작했을 수 있다: 넣기는 비트 화면을 움직인다
      used = device.autoDay === span.day && (await inUse())
    } finally {
      starting = null
    }
    if (!isOn(device)) return
    // 불러온 뒤 설정이 바뀌었다: PC [비트에 입력]처럼 넣지 않고, 폰이 다시 불러와 보게 한다(U6)
    if (!same) return refuse('E-PHONE-CHANGED')
    if (used || blocked() || erp.busy()) return refuse('E-PHONE-BUSY')
    const number = deps.channel.nextRun()
    const current = { link, ...span, done: 0, total: count, stopping: false, from: 0, sent: -1, at: Number.NEGATIVE_INFINITY, held: false }
    run = current
    entering = true
    // PC 청구 탭도 입력 중이다: [비트에 입력] · 떠날 때 맡긴 결과 버리기가 PC 입력과 같은 길을 쓴다(U5).
    // 짝이 끊겨도 Worker는 끝까지 넣으므로 끝 답이 올 때 푼다
    deps.channel.setInputBusy(true)
    /** 묶음이 바뀌면(part) 바로, 그 밖에는 2초에 한 번 보낸다. 미룬 수는 다음 진행이나 시계에 보낸다 */
    const progress = (done: number, part = false) => {
      if (run !== current) return
      current.done = Math.min(Math.max(done, 0), current.total)
      draw()
      if (current.done === current.sent) {
        current.held = false
        return
      }
      if (!part && now() - current.at < RUN_GAP_MS) {
        current.held = true
        return
      }
      sendRun(device)
    }
    const offPart = deps.channel.onPart((part) => {
      if (part.run !== number) return
      current.from = part.from
      current.total = part.total
      progress(part.from, true)
    })
    const offProgress = deps.onProgress?.(({ done }) => progress(current.from + done))
    // 늘 연결은 둘째 묶음부터도 보내기 직전에 저장된 작업을 다시 읽는다(AC-19705.2): 넣는 동안 청구 탭에서 고친 사람을 Worker가 뺀다
    const offRefresh = deps.always
      ? deps.channel.onRefresh((asked) => {
          if (asked !== number) return
          void Promise.resolve(deps.refresh?.()).then((ok) => ok === true, () => false).then((ok) => deps.channel.tell({ type: 'phoneRefreshed', run: number, ok }))
        })
      : null
    const { started, finished } = deps.channel.startInput(number, 'selection', spanSelection(span), { phone: link, ...(deps.always ? { reread: true as const } : {}) })
    draw()
    try {
      const start = await started
      if (!start.ok) return await refuse(start.code)
      current.total = start.count
      draw()
      const end = await finished
      if (end.ok) {
        // 메모 칸을 열면 PC에서 넣은 것처럼 결과가 보인다(design.md 4-4)
        deps.channel.keepMemo({ result: end.result, bit: deps.channel.keptMemo()?.bit ?? null })
        await say(device, { k: 'done' }, 'input')
      } else {
        await refuse(end.code)
      }
    } finally {
      offPart()
      offRefresh?.()
      offProgress?.()
      deps.channel.setInputBusy(false)
      entering = false
      if (run === current) run = null
      draw()
    }
  }

  /**
   * 기다리는 짝 보기(1초마다): 폰이 열쇠를 넣으면(meet) 먼저 PC 열쇠 · 한 번 값을 드러내고(phone_link_reveal, design.md 2-2),
   * 서버가 받으면 도우미 창을 띄운다(AC-19104.5). 드러내기가 거절 · 실패하거나 도우미가 거절하면 짝을 끊고 열쇠를 지우고 ①.
   * 비트에 넣는 중이면 드러내기만 하고(폰은 드러내기를 60초만 기다린다) 창은 넣기가 끝난 뒤 시계에 띄운다(AC-19118.6)
   */
  type Met = { phone: { phoneKey: string; signKey: string; label: string } | null; shown: boolean }
  async function watch(wait: PcWait, g: number, met: Met) {
    /** 이 짝은 끝났다(취소 · 이어짐): 늦게 끝난 읽기가 도우미 창을 또 띄우지 않게 */
    const over = () => g !== attempt || waiting !== wait
    if (over() || pairing) return
    if (now() - waitFrom > WAIT_MS) return void relay.cancel()
    const row = await deps.server.readLink(wait.link).catch(() => undefined)
    if (over() || pairing || row === undefined) return
    if (row === null || row.state === 'off') {
      stopWait()
      await deps.keys.drop('pc', wait.link).catch(() => undefined)
      if (g !== attempt) return
      waiting = null
      draw()
      return
    }
    if (!met.phone) {
      if (row.state !== 'meet' || !row.phoneKey || !row.signKey || !row.label) return
      met.phone = { phoneKey: row.phoneKey, signKey: row.signKey, label: row.label } // 먼저 잡아 겹친 시계가 두 번 드러내지 않게
      try {
        // 그새 짝이 바뀜 · 이미 드러냄 · 잠금 값이 다름(거짓): 도우미 창을 띄우지 않는다
        met.shown = await deps.server.reveal(wait.link, wait.pcKey, wait.pcNonce)
      } catch (error) {
        if (g === attempt) await relay.cancel(linkCodeOf(error))
        return
      }
      if (g !== attempt) return
      if (!met.shown) return void relay.cancel()
    }
    // 비트에 넣는 중이면 도우미 창이 그 화면을 가린다: 끝난 뒤 다음 시계에 띄운다
    // 의사랑 도우미는 짝 창이 떠 있으면 폰의 [멈추기]를 못 듣는다: 받는 중 · 채우는 중이면 이것도 미룬다(specs/phone-erp-uis AC-20004.4)
    if (!met.shown || inputOn() || deps.channel.inputBusy() || erp.holds?.()) return
    pairing = true
    stopWait()
    const { phone } = met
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
    if (g !== attempt) {
      // 그사이 PC [취소] · 다시 열기가 이겼다: 뒤늦게 [연결]이 왔으면 도우미에만 남은 그 짝을 지운다(U8)
      if (paired) await deps.call('phone.off', { link: wait.link }).catch(() => null)
      return
    }
    if (!paired) return void relay.cancel(refused) // 도우미 창 [취소] · 5분 지남(AC-19104.7) · 도우미 거절(AC-19105.1)
    try {
      if (!(await deps.server.on(wait.link))) throw new Error('on')
      const after = await deps.server.readLink(wait.link).catch(() => null)
      const on = await deps.keys.finishPc(wait, { ...phone, pairedAt: after?.pairedAt ?? new Date(now()).toISOString() })
      if (g !== attempt) return
      waiting = null
      goOn(on, after?.phoneSeen ?? null)
    } catch {
      // 도우미에만 짝이 남지 않게 지운다
      await deps.call('phone.off', { link: wait.link }).catch(() => null)
      if (g === attempt) await relay.cancel()
    }
  }

  const relay = {
    deps,
    view: () => view,
    entering: () => entering,
    /** 하던 일이 없다: 이때만 이어 주는 쪽을 다시 연다(specs/phone-always AC-19702.5) */
    idle: () => working === 0 && waiting === null && !opening && !entering && !helperTaken() && !erp.busy(),
    subscribe(fn: (view: RelayView) => void) {
      subs.add(fn)
      return () => void subs.delete(fn)
    },
    /** 청구 탭을 열 때(AC-19112.1 · .4 · AC-19115.2 · AC-19118.1) */
    async start() {
      const g = ++life
      attempt++
      left = false
      let links: { link: string }[]
      try {
        const answer: unknown = (await deps.call('phone.links', {}))?.links
        if (!Array.isArray(answer) || !answer.every((item) => typeof item?.link === 'string')) throw new Error('E-BRIDGE-BAD-REPLY')
        links = answer
      } catch {
        if (g !== life) return
        shown = false // 옛 도우미 · 확장 길(새 명령을 모름) · 틀린 답
        draw()
        return
      }
      const inHelper = (link: string) => links.some((item) => item.link === link)
      const helperOff = async (link: string) => {
        if (inHelper(link)) await deps.call('phone.off', { link }).catch(() => null)
      }
      const records = await deps.keys.pcs()
      let failed: string | null = null
      /** 서버 줄. 못 읽었으면 undefined */
      const rows = await Promise.all(
        records.map((record) =>
          deps.server.readLink(record.link).catch((error): undefined => {
            failed = linkCodeOf(error)
          }),
        ),
      )
      if (g !== life) return
      for (const device of [...devices.values()]) forget(device)
      // 관리자 보는 중: RLS가 짝 줄을 숨긴다
      shown = !rows.some((row) => row === null)
      code = failed
      unread = failed !== null
      if (!shown) return draw()
      const live: { record: PcOn; row: LinkRow | undefined }[] = []
      for (const [i, record] of records.entries()) {
        const row = rows[i] ?? undefined
        const off = row !== undefined && row.state !== 'on'
        if (record.stage === 'on' && !off && inHelper(record.link)) {
          // 서버를 못 읽은 기기도 이어 묻는다: 잠깐 안 읽혔다고 카드에서 사라지지 않게
          live.push({ record, row })
          continue
        }
        if (row === undefined) continue // 서버를 못 읽었다: 지우지 않는다(다음에 열 때 본다)
        // 기다리던 짝(탭을 다시 열었다) · 도우미에 없는 짝 · 서버가 끝낸 짝: 도우미에 있으면 지우고, 끊고 열쇠를 지운다
        await helperOff(record.link)
        if (row.state === 'off') await deps.keys.drop('pc', record.link).catch(() => undefined)
        else await endPair(pairDeps, 'pc', record.link).catch(() => undefined)
      }
      if (g !== life) return
      live.sort((a, b) => Date.parse(a.record.pairedAt) - Date.parse(b.record.pairedAt))
      for (const { record, row } of live) goOn(record, row?.phoneSeen ?? null)
      if (live.length === 0) draw()
      else erp.resume()
      // 한 PC 도우미에는 다른 브라우저(크롬 사람) 짝도 있다(20개까지, design.md). 이 브라우저 짝이 아닌 것은
      // 서버가 끝낸(off) 것만 지운다(U9 · AC-19112.4 도우미에만 남은 짝)
      for (const { link } of links) {
        if (records.some((record) => record.link === link)) continue
        const other = await deps.server.readLink(link).catch(() => undefined)
        if (other?.state === 'off') await helperOff(link)
      }
    },
    /** [폰 연결하기](AC-19104.3) · [폰 · 태블릿 더 연결하기](AC-19118.2). 이어진 기기는 그대로 둔다 */
    async connect() {
      if (!shown || waiting || opening || run) return
      const g = ++attempt
      opening = true
      let wait: PcWait
      try {
        wait = await startPc(pairDeps)
      } catch (error) {
        if (g !== attempt) return
        code = linkCodeOf(error)
        draw()
        return
      } finally {
        opening = false
      }
      if (g !== attempt) {
        await endPair(pairDeps, 'pc', wait.link).catch(() => undefined)
        return
      }
      waiting = wait
      code = null
      draw()
      waitFrom = now()
      const met: Met = { phone: null, shown: false }
      waitTicks = deps.makeTicks()
      waitTicks.start(POLL_MS.pcNear, () => void watch(wait, g, met))
    },
    /** PC [취소] · 기다림 10분 지남 · 도우미 창 [취소](AC-19104.7). 짝짓기가 오류로 끝났으면 그 번호를 보인다(AC-19104.5 · AC-19105.1) */
    async cancel(failed: string | null = null) {
      attempt++
      stopWait()
      if (waiting) await endPair(pairDeps, 'pc', waiting.link).catch(() => undefined)
      waiting = null
      code = failed
      draw()
    },
    /** 그 기기의 [연결 끊기](AC-19112.3 · AC-19118.1) */
    async disconnect(link: string) {
      const device = devices.get(link)
      if (!device) return
      forget(device)
      code = null
      draw()
      // 도우미는 넣는 중 · 짝 창이면 늦게 답한다: 기다리지 않고 서버 짝을 끊고 열쇠를 지운다
      await Promise.all([deps.call('phone.off', { link }).catch(() => null), endPair(pairDeps, 'pc', link).catch(() => undefined)])
    },
    /**
     * 늘 연결을 처음 켤 때 청구 탭의 짝을 모두 끊는다(specs/phone-always AC-19704.5). 끊은 수를 준다. 넣거나 채우는 중이면 그대로 두고 null.
     * 기기마다 마지막 글(bye)을 보내고 도우미 짝을 지운다. 서버 줄은 폰이 그 글을 읽을 때까지 두고 endOldPairs가 끊는다.
     * 이 PC의 다른 브라우저가 이은 짝은 열쇠가 없어 글을 못 보낸다: 켜진 뒤에는 아무도 이어 주지 않으므로 바로 끊는다
     */
    async leaveAll(): Promise<number | null> {
      if (helperTaken() || erp.busy()) return null
      await relay.cancel()
      const mine = [...devices.values()]
      await Promise.all(mine.map((device) => say(device, { k: 'bye', always: true }, 'state').catch(() => undefined)))
      for (const device of mine) forget(device)
      draw()
      const linked = await deps.call('phone.links', {}).catch(() => null)
      const others = (linked?.links ?? []).map((item) => item.link).filter((link) => !mine.some((device) => device.record.link === link))
      for (const { record } of mine) await deps.call('phone.off', { link: record.link }).catch(() => null)
      for (const link of others) await Promise.all([deps.call('phone.off', { link }).catch(() => null), deps.server.off(link).catch(() => false)])
      return mine.length + others.length
    },
    /** 카드 [멈추기](AC-19111.1): 다음 묶음을 보내지 않는다 */
    stop() {
      if (!run || run.stopping) return
      deps.channel.tell({ type: 'phoneStop' })
      run.stopping = true
      draw()
    },
    /** 청구 탭을 떠날 때: 시계를 멈춘다(짝은 그대로) */
    dispose() {
      life++
      attempt++
      left = true
      stopWait()
      for (const device of devices.values()) device.poller.stop()
      erp.dispose()
      erpShown = null
      subs.clear()
    },
  }
  return relay
}
export type PhoneRelay = ReturnType<typeof createPhoneRelay>

/** ClaimScreen 안: make가 null이면(체험판 · 관리자 보기) 돌지 않는다 */
export function usePhoneRelay(make: (() => RelayDeps) | null) {
  // 늘 연결을 켜면 이어 주기를 버리고, 끄면 새로 만든다(specs/phone-always AC-19704.1). 그 밖에는 화면을 여는 동안 하나다
  const build = () => ({ on: make !== null, relay: make ? createPhoneRelay(make()) : null })
  const [held, setHeld] = useState(build)
  if (held.on !== (make !== null)) setHeld(build())
  const { relay } = held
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
  const entering = useSyncExternalStore(
    (fn) => (relay ? relay.subscribe(fn) : () => undefined),
    () => relay?.entering() ?? false,
    () => false,
  )
  return { relay, view, entering }
}
