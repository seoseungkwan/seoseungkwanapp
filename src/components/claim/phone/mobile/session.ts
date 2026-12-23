import { isErrorCode } from '@/lib/errors'
import { linkCodeOf } from '@/lib/phoneLink/errors'
import { createPhoneKeys, type PhoneKeys, type PhoneOn } from '@/lib/phoneLink/keys'
import { checkPair, checkReveal, endPair, joinPhone, type PhoneJoin } from '@/lib/phoneLink/pair'
import { AWAY_MS, createPoller, isAway, POLL_MS } from '@/lib/phoneLink/poll'
import { createPhoneServer, type PhoneServer, type PolledMsg } from '@/lib/phoneLink/server'
import type { ErrorCode } from '@/types/errors'
import type { PcSay, PhoneAsk } from '@/types/phoneMemo'
import { createPhoneClient, PhoneWorkerError, type ApproveInput, type PhoneClient } from '@/workers/phoneClient'
import { createTicker, type TickSource } from '@/workers/tickClient'

export type PhonePorts = {
  keys?: PhoneKeys
  server?: PhoneServer
  client?: PhoneClient
  ticks?: TickSource
  now?: () => number
}

type Say<K extends PcSay['k']> = Extract<PcSay, { k: K }>
type Page =
  | { kind: 'start' }
  | { kind: 'pair'; code: string }
  | { kind: 'home'; emptyDay?: string }
  | { kind: 'away' }
  | { kind: 'list'; list: Say<'list'>; id: number }
  | { kind: 'run'; run: Say<'run'>; name?: string }
  | { kind: 'done'; result: Say<'done'> }

export type PhoneView = {
  page: Page
  info: Say<'state'> | null
  seen: string | null
  time: number
  waiting: 'pair' | 'off' | 'state' | 'list' | 'edit' | 'input' | 'stop' | null
  error: ErrorCode | null
}

type Request = Exclude<PhoneAsk, { k: 'input' }> | { k: 'input'; day: string; items: ApproveInput['items'] }
const ask = { k: 'ask', q: 'state' } as const
const pairLimit = 5 * 60_000
/** 보낸 요청(상태 · 목록 · 고치기 · 넣기)의 답을 기다리는 한도: 넘으면 PC가 살아 있어도 ⑧ 'PC 답 없음'으로 간다(멈추기는 묶음 끝까지 걸릴 수 있어 뺀다) */
const replyLimit = AWAY_MS
const replied = new Set<PhoneView['waiting']>(['state', 'list', 'edit', 'input'])
const errorOf = (error: unknown) => error instanceof PhoneWorkerError ? error.code : linkCodeOf(error)

function phoneLabel() {
  if (/Android/i.test(navigator.userAgent)) return 'Android 폰'
  return /iPhone/i.test(navigator.userAgent) ? 'iPhone' : '폰'
}

/** 폰 화면 한 번의 수명. 탭을 떠나거나 짝을 끊으면 늦게 도착한 응답도 무시한다. */
export function createSession(ports: PhonePorts, show: (view: PhoneView) => void) {
  const { now = Date.now, keys = createPhoneKeys(), server = createPhoneServer(), client = createPhoneClient(), ticks = createTicker() } = ports
  const deps = { keys, server }
  const initial = (): PhoneView => ({ page: { kind: 'start' }, info: null, seen: null, time: now(), waiting: null, error: null })
  let view = initial()
  let closed = false
  let joining: PhoneJoin | null = null
  let current: PhoneOn | null = null
  let names = new Map<string, string>()
  let requestedDay: string | null = null
  let firstAsk: number | null = null
  let lastSeen: string | null = null
  let resume: Say<'run'> | null = null
  /** 지금 기다리는 요청을 보낸 때 */
  let asked = 0
  /** PC는 살아 있는데 보낸 요청에 답이 없어 ⑧에 와 있다: PC 글이 오면 풀린다 */
  let stalled = false
  /** 이 넣기의 끝(done · 넣기 오류)을 받았다: 늦게 온 그 넣기의 진행은 버린다. 새 넣기를 보내면 풀린다 */
  let ended = false

  function update(change: Partial<PhoneView>) {
    if (closed) return
    view = { ...view, ...change }
    show(view)
    poller.setInterval(view.waiting ? POLL_MS.phoneWait : POLL_MS.phone)
  }

  function reset() {
    poller.stop()
    current = null
    joining = null
    requestedDay = null
    lastSeen = null
    firstAsk = null
    names.clear()
    resume = null
    stalled = false
    ended = false
    view = initial()
  }

  // 승인 글은 반드시 Worker에서 만들고 그 밖의 요청도 잠긴 답만 서버에 건넨다.
  async function send(request: Request) {
    const record = current
    if (!record || closed) return
    if (view.waiting && !(request.k === 'ask' && view.waiting === 'state')) return
    const { key, sign, link } = record
    const waiting = request.k === 'ask' ? 'state' : request.k
    const institution = view.info?.institution ?? ''
    if (request.k === 'input' && !institution) return
    if (request.k === 'list' || request.k === 'edit') requestedDay = request.day
    if (request.k === 'input') ended = false
    asked = now()
    update({ waiting, error: null })
    try {
      const sealed = request.k === 'input'
        ? await client.approve({ key, sign, link, institution, day: request.day, items: request.items })
        : await client.seal(key, link, request)
      if (current !== record || closed) return
      const id = await server.send(link, 'phone', sealed)
      if (current === record && request.k === 'ask') firstAsk ??= id
    } catch (error) {
      if (current === record) update({ waiting: null, error: errorOf(error) })
    }
  }

  function progress(run: Say<'run'>) {
    const name = names.get(run.order[run.done])
    update({ page: { kind: 'run', run, name }, waiting: view.waiting === 'stop' ? 'stop' : null, error: null })
  }

  function receive(say: PcSay, id: number) {
    // 서버에 남은 한 시간의 이전 글은 새 요청의 답이 아니다. 진행 중이던 입력만 이어 본다.
    if (firstAsk === null || id < firstAsk) {
      if (say.k === 'list') names = new Map(say.items.map((item) => [item.id, item.name]))
      if (say.k === 'run') resume = say
      if (say.k === 'done') {
        resume = null
        names.clear()
      }
      return
    }
    if (view.page.kind === 'away') {
      if (!stalled) return
      // 늦게라도 PC가 답했다: 넣기의 진행 · 끝이면 그 화면으로, 상태면 ③으로, 그 밖이면 ③에서 다시 묻는다
      stalled = false
      if (say.k === 'state') {
        names.clear()
        update({ page: { kind: 'home' }, info: say, time: now(), seen: lastSeen, waiting: null, error: null })
        return
      }
      if (say.k !== 'run' && say.k !== 'done') return home()
    }
    switch (say.k) {
      case 'state':
        update({ info: say, ...(view.waiting === 'state' ? { waiting: null, error: null } : {}) })
        if (view.page.kind === 'home') {
          if (resume) progress(resume)
          else names.clear()
        }
        resume = null
        break
      case 'list': {
        if (say.day !== requestedDay || (view.waiting !== 'list' && view.waiting !== 'edit')) return
        requestedDay = null
        names = new Map(say.items.map((item) => [item.id, item.name]))
        // 빈 목록에서도 다른 날을 고를 수 있도록 날짜 칸에 안내를 남긴다.
        const page: Page = say.items.length ? { kind: 'list', list: say, id } : { kind: 'home', emptyDay: say.day }
        update({ page, waiting: null, error: null })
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
        // 멈춘 까닭이 있으면 ⑦ 위에 그 번호의 오류 카드를 보인다(시안에 글이 없어 lib/errors.ts 문구, AC-19109.7)
        const reason: ErrorCode | null = say.code && isErrorCode(say.code) ? say.code : say.stopped || say.left > 0 ? 'E-INPUT-STOPPED' : null
        update({ page: { kind: 'done', result: say }, waiting: null, error: reason })
        break
      }
      case 'error': {
        // 진행 · 멈추기를 보낸 뒤에도 그 넣기의 끝 오류는 받는다: ⑥에 갇히지 않고 ③에서 번호를 보인다
        const inputEnd = say.about === 'input' && (view.page.kind === 'run' || view.waiting === 'stop')
        if (say.about !== view.waiting && !inputEnd) break
        const code = isErrorCode(say.code) ? say.code : 'E-PHONE-BAD'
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

  // 같은 poll로 온 목록 · 진행 · 끝도 번호 순서대로 푼다.
  let pending = Promise.resolve()
  function enqueue(msg: PolledMsg) {
    const record = current
    if (!record) return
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
    update({ page: { kind: 'home' }, info: null, time: now(), seen: lastSeen, waiting: null, error: null })
    void send(ask)
  }

  function contact(otherSeen: string | null, error: ErrorCode | null = null) {
    const time = now()
    lastSeen = otherSeen ?? lastSeen
    if (isAway(lastSeen, time)) {
      stalled = false
      names.clear()
      resume = null
      update({ time, seen: lastSeen, page: { kind: 'away' }, info: null, waiting: null, error })
    } else if (error) {
      update({ error })
    } else if (stalled) {
      update({ time })
    } else if (replied.has(view.waiting) && time - asked > replyLimit) {
      // PC는 살아 있지만 보낸 요청에 답이 없다: ⑧. "n분째"와 "마지막 답"은 요청을 보낸 때부터 센다. 넣기는 다시 보내지 않는다
      stalled = true
      names.clear()
      resume = null
      update({ time, seen: new Date(asked).toISOString(), page: { kind: 'away' }, info: null, waiting: null, error: null })
    } else if (view.page.kind === 'away' && otherSeen) {
      home()
    } else if (view.page.kind === 'home') {
      update({ time, seen: lastSeen })
      // 첫 상태 요청을 보내지 못했다면 통신이 돌아왔을 때 재시도한다. 넣기 · 고치기는 자동으로 다시 보내지 않는다.
      if (firstAsk === null && !view.waiting) void send(ask)
    }
  }

  const poller = createPoller({
    poll: server.poll, ticks, now,
    onMsg: enqueue,
    onState({ otherSeen, state }) {
      if (state === 'on') contact(otherSeen)
    },
    onOff() {
      reset()
      update({ waiting: 'off' })
      void keys.drop('phone').then(() => update({ waiting: null }), (error) => update({ waiting: null, error: errorOf(error) }))
    },
    onError: (error) => contact(null, error),
  })

  async function connected(record: PhoneOn, seen: string | null) {
    current = record
    lastSeen = seen
    update({ page: { kind: 'home' }, seen, time: now(), waiting: null, error: null })
    await send(ask)
    if (closed || current !== record) return
    poller.start(record.link, 'phone', view.waiting ? POLL_MS.phoneWait : POLL_MS.phone)
  }

  async function disconnect() {
    const pair = joining
    reset()
    update({ waiting: 'off' })
    try {
      // ②에서는 아직 상자에 열쇠가 없으므로 endPair만으로는 짝을 끊지 못한다.
      if (pair) {
        try {
          await server.off(pair.link)
        } finally {
          await keys.drop('phone')
        }
      } else await endPair(deps, 'phone')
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
              if ((await keys.load('phone'))?.link === pair.link) await keys.drop('phone')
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
      if (pair?.row?.state === 'on') await connected(pair.record, pair.row.pcSeen ?? pair.row.pairedAt)
      else update({})
    } catch (error) {
      update({ error: errorOf(error) })
    }
  }

  return {
    start, join, disconnect, send, home,
    close() {
      closed = true
      reset()
      client.close()
    },
  }
}

export type PhoneSession = ReturnType<typeof createSession>
