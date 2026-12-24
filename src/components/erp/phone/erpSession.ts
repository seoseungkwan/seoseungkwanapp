import { isErrorCode } from '@/lib/errors'
import { linkCodeOf } from '@/lib/phoneLink/errors'
import { createPhoneKeys, type PhoneKeys, type PhoneOn } from '@/lib/phoneLink/keys'
import { checkPair, type PairServer } from '@/lib/phoneLink/pair'
import { createPoller, isAway, phoneEvery } from '@/lib/phoneLink/poll'
import { createPhoneServer, type PhoneServer, type PolledMsg } from '@/lib/phoneLink/server'
import type { ErrorCode } from '@/types/errors'
import type { ErpEnd, ErpPull, ErpRun, PcSay, PhoneAsk, PhoneSealed } from '@/types/phoneMemo'
import { createPhoneClient, PhoneWorkerError, type PhoneClient } from '@/workers/phoneClient'
import { createTicker, type TickSource } from '@/workers/tickClient'
import { numbersOf, type ErpNumbers } from './numbers'
import { phoneCode, type PhoneEmr } from './words'

// 폰 ERP 화면 한 번의 흐름(specs/phone-erp design.md 7절). 화면 없이 도는 곳이라 가짜 통로로 시험한다.
// 짝은 청구메모 폰 화면이 지은 것을 같이 쓰고(짝이 없으면 pair), 글은 폰 Worker만 풀고 잠근다. 숫자는 이 화면 메모리에만 있다.
// PC 웹앱이 옛 화면이면 답이 아예 오지 않으므로 기다리는 한도를 둔다(AC-19401.6)

export type ErpPorts = {
  emr?: PhoneEmr
  keys?: PhoneKeys
  server?: PairServer & Pick<PhoneServer, 'send' | 'poll'>
  client?: Pick<PhoneClient, 'open' | 'seal' | 'approveErp' | 'close'>
  ticks?: TickSource
  now?: () => number
}

/** 고른 기간. 하루면 from = to */
export type Span = { from: string; to: string }
type Sheet = Span & { id: string }
const sameSpan = (a: Span, b: Span) => a.from === b.from && a.to === b.to
const spanOf = ({ from, to }: Span): Span => ({ from, to })
export type ErpAsking = 'erp' | 'erpNums' | 'erpFill' | 'erpStop'
export type ErpPage =
  | { kind: 'start' }
  /** 이 폰에 짝이 없음 */
  | { kind: 'pair' }
  /** span = 앞서 고른 날(없으면 오늘) */
  | { kind: 'home'; span: Span | null }
  | { kind: 'away' }
  | { kind: 'wait' | 'pull'; pull: ErpPull }
  | { kind: 'login'; target: 'uis' | 'erp'; span: Span }
  | { kind: 'nums'; span: Span; nums: ErpNumbers }
  | { kind: 'run'; run: ErpRun }
  /** end.report null = 결과 모름 */
  | { kind: 'end'; end: ErpEnd }
export type ErpInfo = { institution: string; hospital: string; code: ErrorCode | null }
export type ErpView = {
  page: ErpPage
  /** PC의 상태 답. 아직 모르면 null */
  info: ErpInfo | null
  /** PC 마지막 연락 · 지금 */
  seen: string | null
  time: number
  waiting: ErpAsking | null
  error: ErrorCode | null
}

const MIN = 60_000
/** 답을 기다리는 한도(design.md 7절). 멈추기는 그날 저장까지 끝나야 답이 오므로 한도가 없다 */
const LIMIT: Readonly<Record<ErpAsking, number>> = { erp: 2 * MIN, erpNums: 4 * MIN, erpFill: 2 * MIN, erpStop: Number.POSITIVE_INFINITY }
/** 상태를 저절로 다시 묻는 사이: 채우는 중(PC 청구 탭을 새로 고치면 그쪽이 이 폰을 잊는다) · 아직 쓸 수 없음 */
const AGAIN_MS = MIN
const PULL_AGAIN_MS = 2 * MIN
/** 끝난 결과를 다시 보이는 동안(AC-19405.2) */
const KEEP_END_MS = 3 * 60 * MIN
/** 본 숫자로는 더 채울 수 없는 까닭: 날짜 고르기로 돌아가 다시 부른다 */
const RELOAD: ReadonlySet<string> = new Set(['E-PHONE-ERP-CHANGED', 'E-PHONE-ERP-SIGN'])

/** 의사랑 엑셀이 그 PC에 남았을 수 있다(환자 정보): 그만둔 뒤에 늦게 와도 보인다(AC-20004.4) */
const LEFT: ReadonlySet<string> = new Set(['E-AUTO-UIS-LEFT', 'E-AUTO-UIS-SAVE'])

const errorOf = (error: unknown): ErrorCode => (error instanceof PhoneWorkerError ? error.code : linkCodeOf(error))
const codeOf = (code: string): ErrorCode => (isErrorCode(code) ? code : 'E-PHONE-BAD')

export function createErpSession(ports: ErpPorts, show: (view: ErpView) => void) {
  const { emr = 'bit', now = Date.now, keys = createPhoneKeys(), server = createPhoneServer(), client = createPhoneClient(), ticks = createTicker() } = ports
  const uis = emr === 'uisarang'
  const initial = (): ErpView => ({ page: { kind: 'start' }, info: null, seen: null, time: now(), waiting: null, error: null })
  let view = initial()
  let closed = false
  let current: PhoneOn | null = null
  let lastSeen: string | null = null
  /** 이 화면이 처음 보낸 글의 번호: 그보다 앞 글은 지난 일이라 풀지도 않는다 */
  let firstAsk: number | null = null
  /** 지금 기다리는 것을 보낸 때 · 상태를 마지막으로 물은 때 */
  let asked = 0
  let statedAt = 0
  /** 숫자나 채우기에 답이 없어 상태를 되묻는 중: 무엇에 답이 없었나 */
  let missing: { about: 'erpNums' } | { about: 'erpFill'; span: Span; id: string } | null = null
  /** [다른 날 채우기]로 닫은 결과(같은 것을 다시 띄우지 않는다) */
  let closedEnd: number | null = null
  /** 의사랑 도우미가 쥔 숫자. 받기 이름표는 채우기 쪽지의 id와 다를 수 있다 */
  let sheet: (Sheet & { jobId?: string }) | null = null
  const pulling = () => view.page.kind === 'wait' || view.page.kind === 'pull' ? view.page.pull : null
  /** 숫자에 답이 늦어 상태를 되묻는 동안에도 받기 글은 올 수 있다. */
  function requested() {
    const { page, waiting } = view
    if (page.kind === 'home' && (waiting === 'erpNums' || (uis && missing?.about === 'erpNums'))) return page.span
    return pulling()
  }
  /** 이 화면이 보고 있는 채우기의 쪽지: 시킨 것(답을 기다리거나 되묻는 중) 또는 보이는 진행. 다른 쪽지의 진행 · 결과를 제 것으로 보이지 않게 */
  const tracked = (): string | null => {
    const { page, waiting } = view
    if (page.kind === 'run') return page.run.id
    if (missing?.about === 'erpFill') return missing.id
    return waiting === 'erpFill' && page.kind === 'nums' ? page.nums.id : null
  }
  /** 서버를 못 읽어 번호를 보이고 있다: 다시 읽히면 지운다 */
  let offline = false

  function update(change: Partial<ErpView>) {
    if (closed) return
    view = { ...view, ...change }
    if (change.error) view.error = phoneCode(emr, change.error)
    show(view)
    poller.setInterval(phoneEvery(view))
  }

  function reset(page: ErpPage) {
    poller.stop()
    current = null
    lastSeen = null
    firstAsk = null
    sheet = null
    missing = null
    offline = false
    view = { ...initial(), page }
  }

  // ── 보내기 ──
  /** quiet = 기다림을 보이지 않고 저절로 묻는다. 앞 오류는 답이 올 때까지 그대로 둔다 */
  async function post(about: ErpAsking | 'erpDrop', seal: (record: PhoneOn) => Promise<PhoneSealed>, quiet = false) {
    const record = current
    // 멈추기를 기다리는 동안에도 저절로 묻기는 한다(PC 청구 탭을 새로 고치면 끝을 알려 줄 곳이 없다)
    if (!record || closed || (view.waiting !== null && !(quiet && view.waiting === 'erpStop'))) return
    if (about === 'erp') statedAt = now()
    if (!quiet && about !== 'erpDrop') {
      asked = now()
      update({ waiting: about, error: null })
    }
    try {
      const sealed = await seal(record)
      if (current !== record || closed) return
      const id = await server.send(record.link, 'phone', sealed)
      if (current === record) firstAsk ??= id
    } catch (error) {
      if (current === record && !quiet && view.waiting === (about === 'erpDrop' ? null : about)) update({ waiting: null, error: errorOf(error) })
    }
  }
  const ask = (msg: Extract<PhoneAsk, { k: 'erp' | 'erpNums' | 'erpStop' | 'erpDrop' }>, quiet = false) => post(msg.k, ({ key, link }) => client.seal(key, link, msg), quiet)

  function dropSheet() {
    if (!sheet) return
    const { id } = sheet
    sheet = null
    void ask({ k: 'erpDrop', id })
  }

  /** 날짜 고르기로. 병원 이름 · 못 쓰는 까닭을 모르면 상태부터 묻는다 */
  function home(span: Span | null = null) {
    if (view.page.kind === 'nums' || view.page.kind === 'login') dropSheet()
    if (view.page.kind === 'end') closedEnd = view.page.end.at
    update({ page: { kind: 'home', span }, error: null })
    if (view.info === null) void ask({ k: 'erp' })
  }

  function load(span: Span) {
    if (view.info === null || view.info.code !== null || view.waiting !== null) return
    home(span)
    sheet = null
    void ask({ k: 'erpNums', ...span })
  }

  function restore(ready: Sheet) {
    sheet = ready
    const span = spanOf(ready)
    update({ page: { kind: 'home', span }, waiting: null, error: null })
    void ask({ k: 'erpNums', ...span, kept: true })
  }

  /** [채우고 저장](AC-19403.2): 화면에 그린 바로 그 글을 폰 Worker가 서명해 잠근다 */
  function fill() {
    const { page, info } = view
    if (page.kind !== 'nums' || info === null) return
    void post('erpFill', ({ key, sign, link }) => client.approveErp({ key, sign, link, institution: info.institution, job: page.nums.job }))
  }

  // ── 받기 ──
  function showPull(pull: ErpPull) {
    missing = null
    sheet = null
    // 진행을 받은 뒤에는 처음 숫자 요청의 한도 대신 2분마다 상태만 묻는다.
    if (!pulling()) statedAt = now()
    update({ page: { kind: pull.step === 'wait' ? 'wait' : 'pull', pull }, waiting: view.waiting === 'erpStop' ? 'erpStop' : null, error: null })
  }

  const showRun = (run: ErpRun) => {
    missing = null
    update({ page: { kind: 'run', run }, waiting: view.waiting === 'erpStop' ? 'erpStop' : null, error: null })
  }
  const showEnd = (end: ErpEnd) => {
    missing = null
    if (uis && end.report?.s === 'login') {
      closedEnd = end.at
      // 채우는 중에 다시 연 폰은 숫자를 모른다: 채우기의 이름표가 곧 도우미가 쥔 숫자의 이름표다
      sheet ??= { ...spanOf(end), id: end.id, jobId: end.id }
      return update({ page: { kind: 'login', target: 'erp', span: spanOf(end) }, waiting: null, error: null })
    }
    update({ page: { kind: 'end', end }, waiting: null, error: null })
    if (sheet?.jobId === end.id) dropSheet()
  }
  /** 채웠는지 알 길이 없다(AC-19405.5) */
  const showLost = (id: string, { from, to }: Span) => showEnd({ id, at: now(), from, to, days: 0, blank: 0, report: null })

  function stateCame(say: Extract<PcSay, { k: 'erpState' }>) {
    const { institution, hospital, run, end } = say
    const waited = view.waiting === 'erp'
    const lost = missing
    const mine = tracked()
    // 처음 물음에 답을 못 받았으면 저절로 다시 물어 온 이 답이 이어 볼 것이다
    const first = view.info === null
    missing = null
    view = { ...view, info: { institution, hospital, code: say.code === null ? null : phoneCode(emr, codeOf(say.code)) } }
    const progress = uis ? say.uis : undefined
    if (run && (mine === null || run.id === mine)) return showRun(run)
    const { page } = view
    // 하던 채우기를 PC가 하고 있지 않다: 그 쪽지의 결과가 있으면 그것, 아니면 모름
    const span = page.kind === 'run' ? page.run : lost?.about === 'erpFill' ? lost.span : null
    if (mine !== null && span !== null) return end?.id === mine ? showEnd(end) : showLost(mine, span)
    const fresh = end !== null && end.at !== closedEnd && now() - end.at < KEEP_END_MS
    const active = pulling()
    if (progress && view.waiting === 'erpNums') {
      asked = now()
      if (page.kind === 'home' && page.span && !sheet) {
        if (progress.pull && sameSpan(page.span, progress.pull)) return showPull(progress.pull)
        if (progress.ready && sameSpan(page.span, progress.ready)) return restore(progress.ready)
      }
    }
    if (progress && (first || waited || active)) {
      const { pull, ready } = progress
      if (pull) return showPull(pull)
      if (ready) {
        // 이 숫자로 채우다 칸을 하나도 못 바꾸고 끝났다: 까닭을 먼저 보인다(AC-20006.2)
        if (fresh && end.id === ready.id) {
          sheet = { ...ready, jobId: end.id }
          return showEnd(end)
        }
        return restore(ready)
      }
      if (active) return update({ page: { kind: 'home', span: spanOf(active) }, waiting: null, error: null })
    }
    if ((waited || first) && lost === null && fresh) return showEnd(end)
    // 숫자에는 답이 없었는데 상태에는 답한다: PC가 다른 일로 바쁘다
    update({ waiting: waited ? null : view.waiting, error: lost ? (uis ? 'E-PHONE-UIS-BUSY' : 'E-PHONE-BUSY') : null })
  }

  function failed({ code, about }: Extract<PcSay, { k: 'error' }>) {
    const { page } = view
    if (uis && about === 'erpNums') {
      const span = requested()
      if (!span) return LEFT.has(code) ? update({ error: codeOf(code) }) : undefined
      missing = null
      sheet = null
      if (code === 'E-AUTO-UIS-LOGIN') return update({ page: { kind: 'login', target: 'uis', span: spanOf(span) }, waiting: null, error: null })
      return update({ page: { kind: 'home', span: spanOf(span) }, waiting: null, error: codeOf(code) })
    }
    const mine = about === 'erp' || about === 'erpNums' || about === 'erpFill' || about === 'erpStop'
    if (!mine || (about !== view.waiting && about !== 'erp')) return
    const again = about === 'erpFill' && page.kind === 'nums' && RELOAD.has(code)
    if (about === 'erp') missing = null
    update({ waiting: about === view.waiting ? null : view.waiting, error: codeOf(code), ...(again ? { page: { kind: 'home', span: page.span } } : {}) })
  }

  function receive(say: PcSay) {
    switch (say.k) {
      case 'erpState':
        return stateCame(say)
      case 'erpPull': {
        if (!uis || sheet || view.waiting === 'erpStop') return
        const span = requested()
        const active = pulling()
        if (!span || !sameSpan(span, say.pull) || (active && active.id !== say.pull.id)) return
        return showPull(say.pull)
      }
      case 'erpNums': {
        // 기다리던 바로 그 기간의 숫자만 받는다(같은 짝을 쓰는 다른 화면이 부른 것일 수 있다)
        const wanted = requested()
        if (!wanted || !sameSpan(say, wanted) || view.waiting === 'erpStop' || uis !== !!say.uis) return
        const id = pulling()?.id ?? sheet?.id
        if (id && say.uis?.id !== id) return
        const nums = numbersOf(say)
        if (!nums) return
        const span = spanOf(wanted)
        missing = null
        if (say.uis) sheet = { ...span, id: say.uis.id, jobId: nums.id }
        return update({ page: { kind: 'nums', span, nums }, waiting: null, error: null })
      }
      case 'erpRun':
      case 'erpEnd': {
        const mine = tracked()
        if (uis && mine === null && say.k === 'erpEnd' && (requested() || view.page.kind === 'nums')) return
        if (mine !== null && mine !== (say.k === 'erpRun' ? say.run : say.end).id) return
        if (say.k === 'erpRun') return showRun(say.run)
        // 상태 답으로 이미 보고 닫은 결과가 뒤따라 온 것이다
        return say.end.at === closedEnd ? undefined : showEnd(say.end)
      }
      case 'error':
        return failed(say)
      default: // 청구메모 글은 이 화면의 것이 아니다
    }
  }

  // 같은 묻기로 온 글도 번호 차례대로 푼다
  let pending = Promise.resolve()
  function enqueue(msg: PolledMsg) {
    const record = current
    if (!record || firstAsk === null || msg.id < firstAsk) return
    pending = pending.then(async () => {
      if (record !== current || closed) return
      const say = await client.open(record.key, record.link, { iv: msg.iv, body: msg.body })
      if (record === current && !closed) receive(say)
    }).catch((error) => {
      if (record === current) update({ waiting: null, error: errorOf(error) })
    })
  }

  // ── 연락 ──
  /** 보낸 것에 한도 안에 답이 없다. 숫자 · 채우기는 PC가 새 화면인지 상태로 먼저 알아본다 */
  function overdue(about: ErpAsking) {
    const { page } = view
    const probe = about === 'erpNums' ? { about } : about === 'erpFill' && page.kind === 'nums' ? { about, span: page.span, id: page.nums.id } : null
    view = { ...view, waiting: null }
    if (probe) {
      missing = probe
      return void ask({ k: 'erp' })
    }
    missing = null
    statedAt = now()
    update({ error: 'E-PHONE-ERP-OLD' })
  }

  function contact(otherSeen: string | null, error: ErrorCode | null) {
    const time = now()
    lastSeen = otherSeen ?? lastSeen
    if (isAway(lastSeen, time)) {
      // 끝 화면은 PC를 꺼도 그대로 둔다
      if (view.page.kind === 'end') return update({ time, seen: lastSeen })
      missing = null
      return update({ page: { kind: 'away' }, info: null, waiting: null, time, seen: lastSeen, error })
    }
    if (error) {
      offline = true
      return update({ time, error })
    }
    if (view.page.kind === 'away') return void home()
    update({ time, seen: lastSeen, ...(offline ? { error: null } : {}) })
    offline = false
    const { waiting, page, info } = view
    if (pulling()) {
      if (time - statedAt >= PULL_AGAIN_MS) void ask({ k: 'erp' }, true)
      return
    }
    if (waiting !== null && time - asked > LIMIT[waiting]) return overdue(waiting)
    if ((waiting === null || waiting === 'erpStop') && time - statedAt >= AGAIN_MS && (page.kind === 'run' || (page.kind === 'home' && (info === null || info.code !== null)))) {
      void ask({ k: 'erp' }, true)
    }
  }

  const poller = createPoller({
    poll: server.poll, ticks, now,
    onMsg: enqueue,
    onState({ otherSeen, state }) {
      if (state === 'on') contact(otherSeen, null)
    },
    onOff() {
      const link = current?.link
      reset({ kind: 'pair' })
      update({})
      if (link) void keys.drop('phone', link).catch((error) => update({ error: errorOf(error) }))
    },
    onError: (error) => contact(null, error),
  })

  /** 화면을 열 때 · 짝을 막 지었을 때 */
  async function start() {
    try {
      const pair = await checkPair({ keys, server }, 'phone')
      if (closed) return
      if (pair?.row.state !== 'on') {
        reset({ kind: 'pair' })
        return update({})
      }
      reset({ kind: 'home', span: null })
      const { record, row } = pair
      current = record
      lastSeen = row.pcSeen ?? row.pairedAt
      update({ seen: lastSeen })
      await ask({ k: 'erp' })
      if (closed || current !== record) return
      poller.start(record.link, 'phone', phoneEvery(view))
    } catch (error) {
      update({ error: errorOf(error) })
    }
  }

  return {
    start, home, load, fill,
    /** 받기는 보낸 뒤 돌아가고, 채우기는 그날 저장 결과가 올 때까지 기다린다 */
    stop() {
      if (view.page.kind === 'run') void ask({ k: 'erpStop', id: view.page.run.id })
      const pull = pulling()
      if (pull && view.waiting === null) {
        void ask({ k: 'erpStop', id: pull.id }).then(() => {
          if (pulling()?.id === pull.id && view.waiting === 'erpStop') update({ page: { kind: 'home', span: spanOf(pull) }, waiting: null })
        })
      }
    },
    /** [다시 확인] */
    recheck: () => void ask({ k: 'erp' }),
    /** 로그인 안내의 [다시 하기]: 같은 날 숫자를 다시 부른다(AC-19405.6) */
    retry() {
      if (view.page.kind === 'login') {
        if (view.page.target === 'erp' && sheet) restore(sheet)
        else load(view.page.span)
        return
      }
      if (view.page.kind !== 'end') return
      const { from, to } = view.page.end
      if (view.info === null) home({ from, to })
      else load({ from, to })
    },
    close() {
      closed = true
      poller.stop()
      client.close()
    },
  }
}
export type ErpSession = ReturnType<typeof createErpSession>
