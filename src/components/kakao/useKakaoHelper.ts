'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useBridge, type UseBridge } from '@/components/claim/useBridge'
import { todayInKorea } from '@/lib/analytics/dates'
import { compareVersions } from '@/lib/bridge/handshake'
import { BridgeError } from '@/lib/bridge/protocol'
import { KAKAO_HELPER, PATIENT_HELPER, TALK_HELPER } from '@/lib/bridge/versions'
import type { WorkerLike } from '@/lib/bridge/workerSink'
import { phonesOf, type KakaoPhones } from '@/lib/kakao/view'
import { KAKAO_ASK_MAX, type KakaoAsk, type KakaoKept, type KakaoLinkState, type KakaoMsg, type KakaoPerson, type KakaoReplyOf } from '@/types/kakao'
import type { KakaoScreenMessage, KakaoStreamRef, KakaoWorkerMessage } from '@/workers/kakao/messages'

// 카톡알림 화면의 도우미 통로(spec kakao-alimtalk design.md 3-4 · 3-5, 본보기 calendar/useCalendarWorker).
// 비트 PC = 통로(useBridge)가 ready이고 도우미 판이 KAKAO_HELPER(0.21.0) 이상. 아니면 아무것도 묻지 않는다(AC-11315.3).
// 화면은 스트림(contact.targets kind 'kakao')을 열어 {id} · 오류 번호만 Worker에 넘기고, 검사를 지난 답(가린 번호 · 이름 · 상태)만 받는다.
// 물음마다 표 번호(ticket)를 새로 붙여 답을 맞춘다(답 차례는 바뀔 수 있다). Worker가 멈추면 기다리던 물음을 모두 실패로 끝낸다
// 데스크 /kakao는 자기 통로를 열고(useKakaoHelper), 환자 탭 안에서는 그 탭이 쥔 통로 · 환자 Worker를 함께 쓴다(useKakaoHelperOn, AC-11301.5 — 확장은 연결 하나만 받는다)

const OLD = 'E-HELPER-OLD'
const NOT_LINKED = 'E-BRIDGE-DISCONNECTED'
const REJECTED = 'E-BRIDGE-REJECTED'
const FAILED = 'E-ANALYZE-FAILED'
/** 도우미가 받는 차트번호 꼴. 하나라도 틀리면 물음을 통째로 거절하므로 미리 뺀다 */
const CHART = /^\d{1,10}$/

type WorkerEventType = 'message' | 'error' | 'messageerror'
export type KakaoWorkerHandle = WorkerLike & {
  addEventListener(type: WorkerEventType, listener: (event: Event) => void): void
  removeEventListener(type: WorkerEventType, listener: (event: Event) => void): void
}

/** 통로에서 쓰는 것. 환자 탭은 자기가 쥔 통로(useBridge)를 그대로 넘긴다 */
export type KakaoBridge = Pick<UseBridge, 'state' | 'hello' | 'stream'>

/** 답: 검사를 지난 답(솔라피 거절 · 한도는 reply.code), 또는 통로 · 도우미 · Worker의 오류 번호 */
export type KakaoAnswer<A extends KakaoAsk> = { ok: true; reply: KakaoReplyOf<A['do']> } | { ok: false; code: string }

export type KakaoHelper = {
  /** 이 PC가 비트 PC(도우미 0.21.0 이상과 이어짐) */
  bit: boolean
  /** 그 도우미가 시험 카톡 · 솔라피 채널과 문구 읽기를 안다(0.23.0 이상) */
  talk: boolean
  /** 그 도우미가 환자에게 보내기(ask patient)를 안다(0.25.0 이상, spec kakao-fu-send AC-15003.5) */
  patient: boolean
  direct?: boolean
  /** 이 PC 도우미의 열쇠 상태(이어지면 한 번 묻고, [열쇠 넣기] 답으로 바뀐다). 모르면 null. 이 PC가 보내는 PC = link.pcTag가 settings.pcTag와 같음 */
  link: KakaoLinkState | null
  /** look으로 찾은 이름 · 가린 번호(lib/kakao/view의 phoneView · whoView에 그대로 넘긴다). 비트 PC가 아니면 null */
  phones: KakaoPhones | null
  /** 도우미에 묻는다. 늘 답으로 끝난다(던지지 않음). keep이 되면 그 예약의 가린 번호를 저절로 다시 찾는다 */
  ask<A extends KakaoAsk>(ask: A): Promise<KakaoAnswer<A>>
  /** 이 줄들의 가린 번호를 찾아 phones에 더한다(이미 물은 것은 빼고 100개씩, 실패한 것은 다음에 다시) */
  look(msgs: readonly Pick<KakaoMsg, 'chart' | 'apptId'>[]): void
}

/** Worker를 한 번 만들고 화면을 떠나면 끝낸다. 만들기 전에는 null — 통로(useBridge)는 Worker가 생긴 뒤에 연다 */
export function useKakaoWorker(): Worker | null {
  const [worker, setWorker] = useState<Worker | null>(null)
  useEffect(() => {
    const created = new Worker(new URL('@/workers/kakao.worker.ts', import.meta.url), { type: 'module' })
    setWorker(created)
    return () => created.terminate()
  }, [])
  return worker
}

// 번호가 있는 오류만 번호로 알린다. 다른 오류의 글은 싣지 않는다
const opened = (stream: Promise<{ id: string }>): Promise<KakaoStreamRef> =>
  stream.then(
    ({ id }) => ({ id }),
    (error: unknown) => ({ code: error instanceof BridgeError ? error.code : REJECTED }),
  )

type Found = { people: KakaoPerson[]; kept: KakaoKept[] }
const NONE: KakaoPhones = phonesOf([], [])

/** 찾은 것을 더한다. 물은 예약(appts)이 답에 없으면 이 PC에 넣은 번호가 없는 것이라 지운다 */
function merge(phones: KakaoPhones, appts: readonly string[], { people, kept }: Found): KakaoPhones {
  const more = phonesOf(people, kept)
  return {
    people: new Map([...phones.people, ...more.people]),
    kept: new Map([...[...phones.kept].filter(([id]) => !appts.includes(id)), ...more.kept]),
  }
}

// 마지막 표 번호. 환자 Worker는 카톡알림을 떠나도 살아 있어, 다시 열었을 때 앞 화면의 늦은 답과 겹치지 않게 화면마다 새로 세지 않는다
let lastTicket = 0

/** 자기 통로를 열어 쓴다(데스크 /kakao) */
export function useKakaoHelper(worker: KakaoWorkerHandle): KakaoHelper {
  return useKakaoHelperOn(useBridge({ worker }), worker)
}

/** 받은 통로와, 그 통로의 조각이 가는 Worker를 쓴다. 통로를 새로 열지 않는다 */
export function useKakaoHelperOn({ state, hello, stream }: KakaoBridge, worker: KakaoWorkerHandle): KakaoHelper {
  const ready = state === 'ready'
  const version = hello?.helperVersion
  const bit = ready && version !== undefined && compareVersions(version, KAKAO_HELPER) >= 0
  const talk = bit && compareVersions(version, TALK_HELPER) >= 0
  const direct = bit && compareVersions(version, '0.26.0') >= 0
  const patient = bit && compareVersions(version, PATIENT_HELPER) >= 0
  const [link, setLink] = useState<KakaoLinkState | null>(null)
  const [phones, setPhones] = useState<KakaoPhones>(NONE)
  const waiting = useRef(new Map<number, (message: KakaoWorkerMessage) => void>())
  const broken = useRef(false) // Worker를 못 불러왔다 — 물어도 답이 오지 않는다
  const asked = useRef({ charts: new Set<string>(), appts: new Set<string>() })

  useEffect(() => {
    const pending = waiting.current
    broken.current = false
    const failAll = () => {
      const all = [...pending]
      pending.clear()
      for (const [number, end] of all) end({ type: 'kakao', ticket: number, ok: false, code: FAILED })
    }
    const onMessage = (event: Event) => {
      const message = (event as MessageEvent<KakaoWorkerMessage>).data
      if (message.type !== 'kakao') return // 환자 Worker는 명단 답도 보낸다
      const end = pending.get(message.ticket)
      pending.delete(message.ticket)
      end?.(message)
    }
    const onFail = (event: Event) => {
      event.preventDefault()
      if (event.type === 'error') broken.current = true
      failAll()
    }
    worker.addEventListener('message', onMessage)
    worker.addEventListener('error', onFail)
    worker.addEventListener('messageerror', onFail)
    return () => {
      worker.removeEventListener('message', onMessage)
      worker.removeEventListener('error', onFail)
      worker.removeEventListener('messageerror', onFail)
      failAll()
    }
  }, [worker])

  /** 표 번호를 붙여 묻고 그 답을 기다린다 */
  const send = useCallback(
    async <A extends KakaoAsk>(ask: A): Promise<KakaoAnswer<A>> => {
      if (!bit) return { ok: false, code: ready ? OLD : NOT_LINKED }
      if (!direct && ['token', 'direct', 'lookup'].includes(ask.do)) return { ok: false, code: OLD }
      if (ask.do === 'patient' && !patient) return { ok: false, code: OLD }
      if (broken.current) return { ok: false, code: FAILED }
      const number = ++lastTicket
      const answer = new Promise<KakaoWorkerMessage>((resolve) => waiting.current.set(number, resolve))
      const today = todayInKorea()
      void opened(stream('contact.targets', { kind: 'kakao', from: today, to: today, ask })).then((targets) => {
        // 그 사이 Worker가 멈췄거나 화면을 떠났으면 이미 실패로 끝났다
        if (waiting.current.has(number)) worker.postMessage({ type: 'kakao', ticket: number, do: ask.do, targets } satisfies KakaoScreenMessage, [])
      })
      const message = await answer
      // 답의 do는 Worker가 물은 일과 맞춰 본 뒤에만 준다(workers/kakao/answer)
      return message.ok ? { ok: true, reply: message.reply as KakaoReplyOf<A['do']> } : { ok: false, code: message.code }
    },
    [bit, direct, patient, ready, stream, worker],
  )

  const find = useCallback(
    async (charts: string[], appts: string[]) => {
      const answer = await send({ do: 'people', charts, appts })
      if (answer.ok) return setPhones((now) => merge(now, appts, answer.reply))
      for (const chart of charts) asked.current.charts.delete(chart)
      for (const appt of appts) asked.current.appts.delete(appt)
    },
    [send],
  )

  const look = useCallback(
    (msgs: readonly Pick<KakaoMsg, 'chart' | 'apptId'>[]) => {
      if (!bit) return
      const { charts: knownCharts, appts: knownAppts } = asked.current
      const charts = [...new Set(msgs.flatMap(({ chart }) => (chart !== null && CHART.test(chart) && !knownCharts.has(chart) ? chart : [])))]
      const appts = [...new Set(msgs.flatMap(({ chart, apptId }) => (chart === null && apptId !== null && !knownAppts.has(apptId) ? apptId : [])))]
      for (const chart of charts) knownCharts.add(chart)
      for (const appt of appts) knownAppts.add(appt)
      void (async () => {
        for (let at = 0; at < Math.max(charts.length, appts.length); at += KAKAO_ASK_MAX) {
          await find(charts.slice(at, at + KAKAO_ASK_MAX), appts.slice(at, at + KAKAO_ASK_MAX))
        }
      })()
    },
    [bit, find],
  )

  const ask = useCallback(
    async <A extends KakaoAsk>(what: A): Promise<KakaoAnswer<A>> => {
      const answer = await send(what)
      if (!answer.ok) return answer
      const { reply }: { reply: KakaoReplyOf<KakaoAsk['do']> } = answer
      if (reply.do === 'status' || reply.do === 'link') {
        const { linked, pcTag, sender, test, sentToday } = reply
        setLink({ linked, pcTag, sender, test, sentToday })
      }
      if (reply.do === 'keep' && reply.ok && what.do === 'keep') void find([], [what.appt])
      return answer
    },
    [find, send],
  )

  // 이어지면 이 PC 열쇠 상태를 한 번 묻는다
  useEffect(() => {
    if (bit) void ask({ do: 'status' })
  }, [ask, bit])

  return { bit, talk, patient, direct, link: bit ? link : null, phones: bit ? phones : null, ask, look }
}
