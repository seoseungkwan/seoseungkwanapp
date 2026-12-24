import { todayInKorea } from '@/lib/analytics/dates'
import { isErrorCode } from '@/lib/errors'
import { linkCodeOf } from '@/lib/phoneLink/errors'
import { createPhoneKeys, type PhoneKeys, type PhoneOn } from '@/lib/phoneLink/keys'
import { checkPair, checkReveal, endPair, joinPhone, type PhoneJoin } from '@/lib/phoneLink/pair'
import { AWAY_MS, createPoller, isAway, phoneEvery, POLL_MS } from '@/lib/phoneLink/poll'
import { createPhoneServer, type PhoneServer, type PolledMsg } from '@/lib/phoneLink/server'
import type { ErrorCode } from '@/types/errors'
import { sameSpan, spanOf } from '@/lib/phoneMemo/span'
import type { PcSay, PhoneAsk, PhoneItem, PhoneSpan } from '@/types/phoneMemo'
import { createPhoneClient, PhoneWorkerError, type ApproveInput, type PhoneClient } from '@/workers/phoneClient'
import { createTicker, type TickSource } from '@/workers/tickClient'

export type PhonePorts = {
  keys?: PhoneKeys
  server?: PhoneServer
  client?: Pick<PhoneClient, 'open' | 'seal' | 'approve' | 'close'>
  ticks?: TickSource
  now?: () => number
  /** 짝만 짓는 화면(ERP 마감 폰 화면, specs/phone-erp AC-19401.2): 짝이 지어지면 메모 화면 대신 알린다 */
  onPaired?: () => void
}

type Say<K extends PcSay['k']> = Extract<PcSay, { k: K }>
type Page =
  | { kind: 'start' }
  | { kind: 'pair'; code: string }
  /** empty = 부른 날(기간)에 넣을 메모가 없었다 */
  | { kind: 'home'; empty?: PhoneSpan }
  | { kind: 'away' }
  /** byRange = 기간 고르기에서 부른 목록(시작 = 끝인 하루도): 저절로 넣거나 부르지 않는다(AC-19120.6) */
  | { kind: 'list'; list: Say<'list'>; id: number; byRange: boolean }
  | { kind: 'run'; run: Say<'run'>; name?: string }
  | { kind: 'done'; result: Say<'done'> }

export type PhoneView = {
  page: Page
  info: Say<'state'> | null
  seen: string | null
  time: number
  waiting: 'pair' | 'off' | 'state' | 'list' | 'edit' | 'input' | 'stop' | null
  error: ErrorCode | null
  /** 자동 승인(REQ-19116) */
  auto: boolean
  /** 손으로 켜고 끈 사람(id): 끔 = null, 켬 = 그때 본 내용 해시와 경고(seenOf). 이 화면이 열려 있는 동안만 둔다 */
  choices: ReadonlyMap<string, string | null>
  /** 웹앱을 닫아도 답하는 PC다(specs/phone-always AC-19706.1). 이 화면이 열려 있는 동안만 기억한다 */
  always: boolean
  /** 늘 연결을 켜서 끊겼다: ① 대신 다시 연결을 권한다(시안 ⑥, AC-19706.2) */
  rejoin: boolean
}

/** 손으로 켤 때 본 것: 내용이나 규칙 경고가 달라지면 켠 선택이 풀린다 */
const seenOf = (item: PhoneItem) => [item.c, ...item.warns].join('\n')

/** 지금 켜진 사람인가. 손으로 끈 사람은 다음 목록에서도 꺼 두고, 경고를 보고 켠 선택은 본 것이 그대로일 때만 이어진다 */
export function isOn(choices: PhoneView['choices'], item: PhoneItem) {
  const choice = choices.get(item.id)
  return choice !== null && (item.on || seenOf(item) === choice)
}

type Request = Extract<PhoneAsk, { k: 'ask' | 'list' | 'edit' | 'stop' }> | ({ k: 'input'; items: ApproveInput['items'] } & PhoneSpan)
const ask = { k: 'ask', q: 'state' } as const
const pairLimit = 5 * 60_000
/** 보낸 요청(상태 · 목록 · 고치기 · 넣기)의 답을 기다리는 한도: 넘으면 PC가 살아 있어도 ⑧ 'PC 답 없음'으로 간다(멈추기는 묶음 끝까지 걸릴 수 있어 뺀다) */
const replyLimit = AWAY_MS
const replied = new Set<PhoneView['waiting']>(['state', 'list', 'edit', 'input'])
/** 자동 확인 사이(AC-19116.3) */
const AUTO_MS = 5 * 60_000
/** ③에서 PC 상태를 모를 때 다시 묻는 사이(AC-19118.8). 물음과 답을 합쳐 1시간 240글로, 서버 한도(300글) 안이다 */
const REASK_MS = 30_000
/** 자동 승인을 켜 둔 채 다음 확인에 다시 보내는 넣기 오류(AC-19116.5) */
const RETRY: ReadonlySet<string> = new Set(['E-PHONE-BUSY', 'E-PHONE-CHANGED'])
const errorOf = (error: unknown) => error instanceof PhoneWorkerError ? error.code : linkCodeOf(error)

/** 태블릿은 화면 짧은 변으로 안다 */
export const isTablet = () => !/iPhone/i.test(navigator.userAgent) && Math.min(window.screen.width, window.screen.height) >= 600

/** PC 카드 · 도우미 창에 보일 이 기기 이름(AC-19118.7). 태블릿은 화면 짧은 변으로 안다: 태블릿 크롬은 리눅스 PC로, 아이패드는 맥으로 나오기도 한다 */
function phoneLabel() {
  const agent = navigator.userAgent
  if (/iPhone/i.test(agent)) return 'iPhone'
  const android = /Android/i.test(agent)
  if (!isTablet()) return android ? 'Android 폰' : '폰'
  return android ? 'Android 태블릿' : /iPad|Macintosh/i.test(agent) ? 'iPad' : '태블릿'
}

/** 폰 화면 한 번의 수명. 탭을 떠나거나 짝을 끊으면 늦게 도착한 응답도 무시한다. */
export function createSession(ports: PhonePorts, show: (view: PhoneView) => void) {
  const { now = Date.now, keys = createPhoneKeys(), server = createPhoneServer(), client = createPhoneClient(), ticks = createTicker() } = ports
  const deps = { keys, server }
  /** 짝을 끊고 다시 짓는 사이에도 남는다: 늘 연결 PC였나 · 늘 연결을 켜서 끊겼나 */
  let always = false
  let rejoin = false
  const initial = (): PhoneView => ({ page: { kind: 'start' }, info: null, seen: null, time: now(), waiting: null, error: null, auto: false, choices: new Map(), always, rejoin })
  let view = initial()
  let closed = false
  let joining: PhoneJoin | null = null
  let current: PhoneOn | null = null
  let names = new Map<string, string>()
  let requested: PhoneSpan | null = null
  /** 마지막에 부른 목록을 기간 고르기에서 불렀나. 그 목록을 고친 뒤 온 목록에도 이어진다 */
  let byRange = false
  let firstAsk: number | null = null
  let lastSeen: string | null = null
  let resume: Say<'run'> | null = null
  /** 지금 기다리는 요청을 보낸 때 */
  let asked = 0
  /** PC는 살아 있는데 보낸 요청에 답이 없어 ⑧에 와 있다: PC 글이 오면 풀린다 */
  let stalled = false
  /** 이 넣기의 끝(done · 넣기 오류)을 받았다: 늦게 온 그 넣기의 진행은 버린다. 새 넣기를 보내면 풀린다 */
  let ended = false
  /** 마지막 자동 확인이나 넣기가 끝난 때(AC-19116.3). 없으면 바로 확인한다 */
  let checkedAt: number | null = null
  /** 마지막으로 상태를 물은 때: 준비 안 됨 · ⑧이면 5분마다 다시 묻는다 */
  let statedAt = 0
  /** 받거나 보낸 글의 마지막 번호와, 자동 승인을 켠 때의 그 번호(AC-19116.5) */
  let lastId = 0
  let autoFrom = 0
  /** 폰 화면이 닫힌 사이 자동이 꺼진 까닭: 첫 상태 답 뒤에 보인다 */
  let notice: ErrorCode | null = null
  /** 자동 승인이 보낸 사람 `id:c`(AC-19116.4)와 그 가운데 지금 넣기의 것 */
  const autoSent = new Set<string>()
  let batch: string[] = []
  /** 고치는 중 · 확인 창(AC-19116.3) */
  let held = false
  /** 처방코드로 거르는 중(AC-19121.6). 고치는 중과 따로 두어 서로를 풀지 않는다 */
  let filtering = false
  /** 거르는 동안 자동 승인이 보내지 않고 미룬 목록이 있다 */
  let owed = false
  /** 고치는 중인 글(화면이 알린다, 고치지 않으면 null). 고치는 중에는 연락이 끊겨도 목록과 쓰던 글을 두고 ⑧로 가지 않는다(AC-19117.6) */
  let draft: string | null = null
  /** 고치는 중에 끊겨 E-PHONE-AWAY를 보이고 있다: 연락이 돌아오면 지운다 */
  let lost = false
  /** 마지막으로 [저장]을 보낸 글 */
  let saved: string | null = null
  /** 답을 못 받고 기다리기를 그만둔 [저장] 수. PC는 차례로 답하므로 늦은 답이 오면 하나씩 센다 */
  let missed = 0
  /** 지금 [저장]을 기다리는 동안 앞 저장의 답으로 보고 건너뛴 것이 있다 */
  let skipped = false
  /** 저장됐는지 모르거나 PC가 그 사람을 못 찾았다: 이 목록은 믿을 수 없어 고치기를 그만두면 다시 불러오게 한다 */
  let unsure = false

  function settle() {
    missed = 0
    skipped = false
    unsure = false
    saved = null
  }

  function update(change: Partial<PhoneView>) {
    if (closed) return
    view = { ...view, ...change }
    if (view.page.kind !== 'list') filtering = owed = false
    show(view)
    poller.setInterval(phoneEvery(view))
  }

  function reset() {
    poller.stop()
    current = null
    joining = null
    requested = null
    byRange = false
    lastSeen = null
    firstAsk = null
    names.clear()
    resume = null
    stalled = false
    ended = false
    checkedAt = null
    lastId = 0
    notice = null
    autoSent.clear()
    batch = []
    held = false
    filtering = false
    owed = false
    draft = null
    lost = false
    settle()
    view = initial()
  }

  // 승인 글은 반드시 Worker에서 만들고 그 밖의 요청도 잠긴 답만 서버에 건넨다.
  async function send(request: Request, ranged = false) {
    const record = current
    if (!record || closed) return
    if (view.waiting && !(request.k === 'ask' && view.waiting === 'state')) return
    const { key, sign, link } = record
    const waiting = request.k === 'ask' ? 'state' : request.k
    const institution = view.info?.institution ?? ''
    if (request.k === 'input' && !institution) return
    const byAuto = request.k === 'input' && view.auto
    if (request.k === 'list' || request.k === 'edit') requested = spanOf(request)
    if (request.k === 'list') byRange = ranged
    // 고친 뒤 올 목록은 보고 있는 그 목록이다: 그사이 다른 날을 부르다 실패했으면 byRange가 그 날의 것으로 남아 있다(AC-19123.5)
    if (request.k === 'edit' && view.page.kind === 'list') byRange = view.page.byRange
    if (request.k === 'input') {
      ended = false
      batch = view.auto ? request.items.map(({ id, c }) => `${id}:${c}`) : []
      for (const sent of batch) autoSent.add(sent)
    }
    if (request.k === 'stop') autoOff()
    if (request.k === 'ask') statedAt = now()
    asked = now()
    lost = false
    const before = { saved, missed }
    if (request.k === 'edit') {
      // 같은 글을 다시 저장하면 앞 저장의 답도 이 저장의 답이다
      if (draft === saved) missed = 0
      saved = draft
      skipped = false
    }
    update({ waiting, error: null })
    try {
      const sealed = request.k === 'input'
        ? await client.approve({ key, sign, link, institution, ...spanOf(request), items: request.items })
        : await client.seal(key, link, request)
      if (current !== record || closed) return
      if (byAuto && !view.auto) {
        // 서명하는 사이 자동 승인을 껐다: 보내지 않는다
        forgetBatch()
        return update({ waiting: null })
      }
      const id = await server.send(link, 'phone', sealed)
      if (current === record) lastId = Math.max(lastId, id)
      if (current === record && request.k === 'ask') firstAsk ??= id
    } catch (error) {
      if (current !== record) return
      if (request.k === 'input') forgetBatch() // 보내지 못했다: 다음 확인에 다시 보낸다. 답만 끊기고 PC가 받았으면 진행 · 끝이 와서 되돌린다
      if (request.k === 'edit') {
        // 보내지 못한 글은 저장한 글이 아니다: 늦게 온 앞 저장의 답과 섞지 않는다. 답만 끊기고 PC는 받았을 수도 있다
        ;({ saved, missed } = before)
        unsure = true
      }
      update({ waiting: null, error: errorOf(error) })
    }
  }

  // ── 자동 승인(REQ-19116) ──
  function forgetBatch() {
    for (const sent of batch) autoSent.delete(sent)
  }
  /** PC가 그 넣기를 받았다 */
  function keepBatch() {
    for (const sent of batch) autoSent.add(sent)
  }

  function autoOff() {
    const record = current
    if (!record || !view.auto) return
    update({ auto: false })
    void keys.setAuto(record.link, null).catch((error) => {
      if (current === record) update({ error: errorOf(error) })
    })
  }

  async function setAuto(on: boolean) {
    const record = current
    if (!record || closed) return
    if (!on) return autoOff()
    const from = Math.max(lastId, 1)
    try {
      if (!(await keys.setAuto(record.link, from))) return
    } catch (error) {
      if (current === record) update({ error: errorOf(error) })
      return
    }
    if (current !== record || closed) return
    // 새로 켠 것은 새 승인이다: 앞서 보낸 사람도 다시 보낸다
    autoSent.clear()
    checkedAt = null
    autoFrom = from
    update({ auto: true })
    // 켜는 동안 고치기 시작했으면 보내지 않는다. autoSend 안에서 막지 않는다: [저장] 뒤에 온 목록은 아직 고치는 중으로 남아 있어도 보내야 한다
    if (!held) autoSend()
    autoCheck()
  }

  /** 보고 있는 목록에서 처음 켜져 나온(경고 없는) 사람 가운데 손으로 끄지 않았고 아직 보내지 않은 사람을 확인 창 없이 보낸다. 기간 목록은 보고 직접 누른다(AC-19120.6) */
  function autoSend() {
    if (!view.auto || view.waiting || view.page.kind !== 'list' || view.page.byRange) return
    if (filtering) {
      owed = true
      return
    }
    const { day, items } = view.page.list
    const chosen = items.filter((item) => item.on && isOn(view.choices, item) && !autoSent.has(`${item.id}:${item.c}`))
    if (chosen.length) void send({ k: 'input', day, items: chosen.map(({ id, c }) => ({ id, c })) })
  }

  /** 오늘 목록을 저절로 부를 때인가(묻기마다 본다) */
  function autoCheck() {
    if (!view.auto || view.waiting || held || filtering || document.visibilityState === 'hidden') return
    const { page, info } = view
    const time = now()
    const today = todayInKorea(new Date(time))
    // PC는 물어야 답한다: 준비 안 됨 · 오늘이 기간 밖(날이 바뀜 포함) · ⑧(보낸 요청에 답 없음)이면 상태를 다시 물어 저절로 이어 간다
    const askAgain = () => {
      if (time - statedAt >= AUTO_MS) void send(ask)
    }
    if (page.kind === 'away') return stalled ? askAgain() : undefined
    if (page.kind !== 'home' && page.kind !== 'done' && !(page.kind === 'list' && page.list.day === today && !page.byRange)) return
    // 비트를 저절로 여는 PC면 내원내역 기간을 보지 않는다(bit-open AC-19603.3)
    if (!info?.ready || (!info.opens && (!info.period || today < info.period.from || today > info.period.to))) return askAgain()
    if (checkedAt !== null && time - checkedAt < AUTO_MS) return
    checkedAt = time
    void send({ k: 'list', day: today, auto: true })
  }

  /** 넣기가 멈춘 까닭: 끝까지 넣었으면 null(AC-19109.7) */
  const stoppedBy = (say: Say<'done'>): ErrorCode | null => (say.code && isErrorCode(say.code) ? say.code : say.stopped || say.left > 0 ? 'E-INPUT-STOPPED' : null)
  const codeOf = (say: Say<'error'>): ErrorCode => (isErrorCode(say.code) ? say.code : 'E-PHONE-BAD')

  /** 폰 화면이 닫힌 사이 자동 넣기가 멈췄으면 끄고 까닭을 남긴다. 자동을 켜기 전의 글은 보지 않는다(AC-19116.5) */
  function endedAway(say: PcSay, id: number) {
    if (!view.auto || id <= autoFrom) return
    const reason = say.k === 'done' ? stoppedBy(say) : say.k === 'error' && say.about === 'input' && !RETRY.has(say.code) ? codeOf(say) : null
    if (reason === null) return
    notice = reason
    autoOff()
  }

  function progress(run: Say<'run'>) {
    keepBatch()
    const name = names.get(run.order[run.done])
    update({ page: { kind: 'run', run, name }, waiting: view.waiting === 'stop' ? 'stop' : null, error: null })
  }

  function receive(say: PcSay, id: number) {
    // ERP 마감 폰 화면의 글(specs/phone-erp)은 이 화면의 것이 아니다
    if (say.k.startsWith('erp') || (say.k === 'error' && say.about.startsWith('erp'))) return
    // 닫아 둔 사이 온 글이어도 끊긴 것은 지금 일이다
    if (say.k === 'bye') return void leave()
    if (say.k === 'state') {
      always = say.always === true
      if (view.always !== always) update({ always })
    }
    // 서버에 남은 한 시간의 이전 글은 새 요청의 답이 아니다. 진행 중이던 입력만 이어 본다.
    if (firstAsk === null || id < firstAsk) {
      endedAway(say, id)
      if (say.k === 'list') names = new Map(say.items.map((item) => [item.id, item.name]))
      if (say.k === 'run') resume = say
      if (say.k === 'done') {
        resume = null
        names.clear()
      }
      return
    }
    /** ⑧에서 늦게 온 그 목록: 버리지 않고 보인다 */
    const late = view.page.kind === 'away' && stalled && say.k === 'list' && requested !== null && sameSpan(say, requested)
    if (view.page.kind === 'away') {
      if (!stalled) return
      // 늦게라도 PC가 답했다: 넣기의 진행 · 끝이면 그 화면으로, 상태면 ③으로, 그 밖이면 ③에서 다시 묻는다
      stalled = false
      if (say.k === 'state') {
        names.clear()
        update({ page: { kind: 'home' }, info: say, time: now(), seen: lastSeen, waiting: null, error: null })
        return
      }
      if (say.k !== 'run' && say.k !== 'done' && !late) return home()
    }
    /** 기다리기를 그만둔 [저장]의 답: 화면의 글이 저장한 그대로면 받고, 더 고쳤거나 다시 저장했으면 앞 저장의 답이라 건너뛴다(AC-19117.6) */
    let lateSave = false
    if (missed > 0 && view.page.kind === 'list' && (view.waiting === null || view.waiting === 'edit') && (say.k === 'list' || (say.k === 'error' && say.about === 'edit'))) {
      lateSave = say.k === 'list' && view.waiting === null && missed === 1 && draft === saved
      if (!lateSave) {
        missed--
        skipped = true
        return
      }
    }
    switch (say.k) {
      case 'state':
        update({ info: say, ...(view.waiting === 'state' ? { waiting: null, error: notice } : {}) })
        notice = null
        if (view.page.kind === 'home') {
          if (resume) progress(resume)
          else names.clear()
        }
        resume = null
        autoCheck()
        break
      case 'list': {
        if (!requested || !sameSpan(say, requested) || (!late && !lateSave && view.waiting !== 'list' && view.waiting !== 'edit')) return
        requested = null
        settle()
        names = new Map(say.items.map((item) => [item.id, item.name]))
        // 빈 목록에서도 다른 날을 고를 수 있도록 날짜 칸에 안내를 남긴다.
        const page: Page = say.items.length ? { kind: 'list', list: say, id, byRange } : { kind: 'home', empty: spanOf(say) }
        update({ page, waiting: null, error: null })
        autoSend()
        break
      }
      case 'run':
        if (ended) return // 끝을 받은 뒤 늦게 온 그 넣기의 진행
        resume = null
        progress(say)
        break
      case 'done': {
        resume = null
        names.clear()
        ended = true
        checkedAt = now()
        keepBatch()
        batch = []
        // 멈춘 까닭이 있으면 ⑦ 위에 그 번호의 오류 카드를 보인다(시안에 글이 없어 lib/errors.ts 문구, AC-19109.7)
        const reason = stoppedBy(say)
        update({ page: { kind: 'done', result: say }, waiting: null, error: reason })
        if (reason) autoOff()
        break
      }
      case 'error': {
        // 진행 · 멈추기를 보낸 뒤에도 그 넣기의 끝 오류는 받는다: ⑥에 갇히지 않고 ③에서 번호를 보인다
        const inputEnd = say.about === 'input' && (view.page.kind === 'run' || view.waiting === 'stop')
        if (say.about !== view.waiting && !inputEnd) break
        const code = codeOf(say)
        // PC는 못 했다고 답하고도 고친 글을 들고 있을 수 있다(저장 실패 · 저장 뒤 목록을 못 만듦). E-PHONE-BUSY만 아무것도 저장하지 않은 것이다
        if (say.about === 'edit' && code !== 'E-PHONE-BUSY') unsure = true
        if (say.about === 'input') {
          checkedAt = now()
          if (RETRY.has(code)) forgetBatch()
          else autoOff()
          batch = []
        }
        if (inputEnd) {
          ended = true
          resume = null
          names.clear()
          update({ page: { kind: 'home' }, waiting: null, error: code })
        } else update({ waiting: null, error: code })
        break
      }
    }
  }

  /** 늘 연결을 켠 PC가 이 짝을 끊었다(AC-19706.2): 짝과 열쇠를 지우고 다시 연결을 권한다. 서버에 못 닿아도 PC가 그 짝을 정리한다 */
  async function leave() {
    always = rejoin = true
    const link = current?.link
    reset()
    update({ waiting: 'off' })
    if (link) await endPair(deps, 'phone', link).catch(() => undefined)
    update({ waiting: null })
  }

  // 같은 poll로 온 목록 · 진행 · 끝도 번호 순서대로 푼다.
  let pending = Promise.resolve()
  function enqueue(msg: PolledMsg) {
    const record = current
    if (!record) return
    lastId = Math.max(lastId, msg.id)
    pending = pending.then(async () => {
      if (record !== current || closed) return
      const say = await client.open(record.key, record.link, { iv: msg.iv, body: msg.body })
      if (record === current && !closed) receive(say, msg.id)
    }).catch((error) => {
      if (record === current) update({ error: errorOf(error), waiting: null })
    })
  }

  function home() {
    names.clear()
    settle()
    update({ page: { kind: 'home' }, info: null, time: now(), seen: lastSeen, waiting: null, error: null })
    void send(ask)
  }

  function contact(otherSeen: string | null, error: ErrorCode | null = null) {
    const time = now()
    lastSeen = otherSeen ?? lastSeen
    const away = isAway(lastSeen, time)
    /** PC는 살아 있어도 보낸 요청에 답이 없다 */
    const silent = replied.has(view.waiting) && time - asked > replyLimit
    if (lost && !away) {
      lost = false
      update({ error: null })
    }
    if (draft !== null && view.page.kind === 'list' && (away || silent)) {
      // ⑧로 넘기면 쓰던 글이 사라지고, 돌아왔을 때 자동 승인이 고치기 전 글을 보낸다(AC-19117.6)
      lost = away
      if (silent) {
        // 건너뛴 것이 있으면 이 저장의 답이었을 수도 있어 셈을 새로 한다
        missed = skipped ? 0 : missed + 1
        unsure = true
      }
      update({ time, seen: lastSeen, waiting: silent ? null : view.waiting, error: 'E-PHONE-AWAY' })
    } else if (away) {
      stalled = false
      names.clear()
      resume = null
      update({ time, seen: lastSeen, page: { kind: 'away' }, info: null, waiting: null, error })
    } else if (error) {
      update({ error })
    } else if (stalled) {
      update({ time })
    } else if (silent) {
      // PC는 살아 있지만 보낸 요청에 답이 없다: ⑧. "n분째"와 "마지막 답"은 요청을 보낸 때부터 센다. 넣기는 다시 보내지 않는다
      stalled = true
      names.clear()
      resume = null
      update({ time, seen: new Date(asked).toISOString(), page: { kind: 'away' }, waiting: null, error: null })
    } else if (view.page.kind === 'away' && otherSeen) {
      home()
    } else if (view.page.kind === 'home') {
      update({ time, seen: lastSeen })
      // 첫 상태 요청을 보내지 못했다면 통신이 돌아왔을 때 재시도한다. 넣기 · 고치기는 자동으로 다시 보내지 않는다.
      // 상태를 거절받았으면(다른 기기 · PC가 넣는 중) 날짜를 고를 수 없어 잠시 뒤 다시 묻는다(AC-19118.8)
      if (!view.waiting && (firstAsk === null || (view.info === null && time - statedAt >= REASK_MS))) void send(ask)
    }
  }

  const poller = createPoller({
    poll: server.poll, ticks, now,
    onMsg: enqueue,
    onState({ otherSeen, state }) {
      if (state !== 'on') return
      contact(otherSeen)
      autoCheck()
    },
    onOff() {
      const link = current?.link
      reset()
      if (!link) return update({})
      update({ waiting: 'off' })
      void keys.drop('phone', link).then(() => update({ waiting: null }), (error) => update({ waiting: null, error: errorOf(error) }))
    },
    onError: (error) => contact(null, error),
  })

  async function connected(record: PhoneOn, seen: string | null) {
    if (ports.onPaired) return ports.onPaired()
    rejoin = false
    current = record
    lastSeen = seen
    autoFrom = record.auto ?? 0
    update({ rejoin, auto: autoFrom > 0, page: { kind: 'home' }, seen, time: now(), waiting: null, error: null })
    await send(ask)
    if (closed || current !== record) return
    poller.start(record.link, 'phone', phoneEvery(view))
  }

  async function disconnect() {
    const pair = joining
    const link = current?.link
    reset()
    update({ waiting: 'off' })
    try {
      // ②에서는 아직 상자에 열쇠가 없으므로 endPair만으로는 짝을 끊지 못한다.
      if (pair) {
        try {
          await server.off(pair.link)
        } finally {
          await keys.drop('phone', pair.link)
        }
      } else if (link) await endPair(deps, 'phone', link)
      update({ waiting: null })
    } catch (error) {
      update({ waiting: null, error: errorOf(error) })
    }
  }

  /**
   * [이 폰 연결](AC-19104.4): 열쇠를 넣은 뒤 PC가 열쇠를 드러낼 때까지 ①에서 [이 폰 연결]을 잠근 채 기다린다(새 글 없음).
   * 드러낸 열쇠가 잠금 값과 맞으면 ②에 숫자를 보이고, 다르거나(E-PHONE-BAD) 60초 안에 오지 않으면(E-PHONE-NO-PC) 짝을 끊고 ①에서 그 번호를 보인다
   */
  async function join() {
    if (view.waiting || closed) return
    update({ waiting: 'pair', error: null })
    try {
      const pair = await joinPhone(deps, phoneLabel())
      if (closed) return
      joining = pair
      const since = now()
      /** PC가 드러내 잠금 값과 맞춰 본 PC 열쇠(②에 숫자를 보인 뒤부터 있음) */
      let pcKey: string | null = null
      let until = Number.POSITIVE_INFINITY
      let checking = false
      ticks.start(POLL_MS.phoneWait, async () => {
        if (checking || closed || joining !== pair) return
        if (pcKey && now() >= until) return disconnect()
        checking = true
        const verified = pcKey
        try {
          if (!verified) {
            const step = await checkReveal(deps, pair, since, now())
            if (closed || joining !== pair) return
            if (step.k === 'off') {
              reset()
              update({})
            } else if (step.k === 'code') {
              pcKey = step.pcKey
              until = now() + pairLimit
              update({ page: { kind: 'pair', code: step.code }, waiting: null, error: null })
            }
            return
          }
          const row = await server.readLink(pair.link)
          if (closed || joining !== pair) return
          if (row?.state === 'off') {
            reset()
            update({})
          } else if (row?.state === 'on') {
            const record = await keys.finishPhone(pair.draft, pair.link, verified)
            if (closed) return
            if (joining !== pair) {
              // 열쇠를 만드는 사이 [취소]를 누른 경우 방금 저장한 그 짝만 지운다.
              await keys.drop('phone', pair.link)
              return
            }
            joining = null
            ticks.stop()
            await connected(record, row.pcSeen ?? row.pairedAt)
          }
        } catch (error) {
          if (joining !== pair) return
          const code = errorOf(error)
          if (!verified && (code === 'E-PHONE-BAD' || code === 'E-PHONE-NO-PC')) {
            // checkReveal이 짝을 끊고 열쇠를 지웠다: ①로 돌아가 그 번호를 보인다
            reset()
            update({ error: code })
          } else update({ error: code })
        } finally {
          checking = false
        }
      })
    } catch (error) {
      update({ waiting: null, error: errorOf(error) })
    }
  }

  async function start() {
    try {
      const pair = await checkPair(deps, 'phone')
      if (closed) return
      if (pair?.row.state === 'on') await connected(pair.record, pair.row.pcSeen ?? pair.row.pairedAt)
      else update({})
    } catch (error) {
      update({ error: errorOf(error) })
    }
  }

  return {
    start, join, disconnect, send, home, setAuto,
    toggle(item: PhoneItem) {
      update({ choices: new Map(view.choices).set(item.id, isOn(view.choices, item) ? null : seenOf(item)) })
    },
    /** 목록의 모두를 한 번에 켜거나 끈다: 한 사람씩 누른 것과 같다(AC-19107.8) */
    toggleAll(items: readonly PhoneItem[], on: boolean) {
      update({ choices: new Map([...view.choices, ...items.map((item) => [item.id, on ? seenOf(item) : null] as const)]) })
    },
    /** 고치는 중(고친 글을 알린다) · 확인 창이 열린 동안은 저절로 부르지 않는다 */
    hold(on: boolean, text: string | null = null) {
      held = on
      draft = text
    },
    /** 목록에서 날짜 고르기를 연다: 켜 둔 채 날이 바뀌었으면 오늘 · 어제를 새로 세고, 고를 수 있는 기간도 PC에 다시 묻는다(AC-19123.5) */
    openDates() {
      const time = now()
      const turned = todayInKorea(new Date(time)) !== todayInKorea(new Date(view.time))
      update({ time })
      if (turned) void send(ask)
    },
    /** 처방코드로 거르는 동안은 저절로 부르거나 넣지 않는다. 풀면 미룬 목록을 넣는다(AC-19121.6) */
    filter(on: boolean) {
      filtering = on
      if (on || !owed) return
      owed = false
      autoSend()
    },
    /** 고치기를 그만뒀다([취소] · [되돌리기]) */
    giveUp() {
      if (view.page.kind !== 'list') return
      if (unsure) {
        // 그만둔 글이 PC에 저장돼 있을 수 있다: 보지 않은 채 저절로 들어가지 않게 자동 승인을 끄고, 상태 답 뒤에 까닭을 보인다
        const auto = view.auto
        autoOff()
        home()
        if (auto) notice = 'E-PHONE-RECHECK'
        return
      }
      lost = false
      if (view.error === 'E-PHONE-AWAY') update({ error: null })
    },
    close() {
      closed = true
      reset()
      client.close()
    },
  }
}

export type PhoneSession = ReturnType<typeof createSession>
