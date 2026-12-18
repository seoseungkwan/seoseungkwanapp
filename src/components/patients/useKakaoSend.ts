'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { cardCode, isSender, type Clinic } from '@/components/kakao/panes/settings/model'
import type { KakaoAnswer, KakaoHelper } from '@/components/kakao/useKakaoHelper'
import { talkVars } from '@/lib/kakao/talk'
import { sendCode } from '@/lib/kakao/view'
import { nameWhy, valuesOf, type SendRow, type SendTally } from '@/lib/patients/kakaoSend'
import { claimSend, report, type KakaoClaim } from '@/lib/storage/kakao'
import type { ErrorCode } from '@/types/errors'
import type { KakaoAsk, KakaoPerson, KakaoReplyOf, KakaoSendLine, KakaoSettings, KakaoTemplate } from '@/types/kakao'

// 환자에게 카톡을 한 분씩 차례로 보낸다(spec kakao-fu-send REQ-15005, design.md 1절). 확인 창의 [n명에게 보내기]만 start를 부른다.
// 한 분 = 차지하기(claimSend) → 도우미 patient → 적기(report). 적기까지 끝나야 다음 분이고, 어떤 때도 다시 보내지 않는다 — 나간 카톡은 되돌릴 수 없다.
// 갔는지 모르면(끊김 · 시간 넘음 · 틀린 답) E-KAKAO-NET으로 적어 DB가 '확인 못 함'으로 막게 하고 멈춘다.
// 구글 예약은 손으로 적은 이름 · 차트번호라, 차지하기 바로 전에 비트 이름을 다시 묻고 견줘 다르면 그분을 건너뛴다(AC-15004.6)
// 차지할 종류(src)는 줄이 저마다 싣고 온다: 명단 줄은 그 명단의 종류, 더한 분은 fu(spec kakao-add-easy AC-15403.1)
// 서버에는 차트번호 · 날 · 문구 id · 명단 종류만, 도우미에는 거기에 병원 이름 · 날 같은 칸 값만 간다. 직접 입력은 도우미에만 번호와 이름을 보내며 서버에는 중복 확인용 식별값만 간다

/** 멈춘 까닭: 오류 카드 번호, 또는 방식이 꺼졌거나 보내는 PC가 바뀜 */
export type SendStop = { code: ErrorCode } | 'off'
/** added = 그 가운데 더한 분의 수(명단 표시도 [명단 복사]도 없는 분들이라 결과 글이 다르다) */
export type SendResult = SendTally & { added: Pick<SendTally, 'sent' | 'noTalk'>; stop: SendStop | null }
export type SendOrder = { template: KakaoTemplate; rows: readonly SendRow[] }
/** 한 분이 끝날 때마다 알린다. line = 표에 보일 결과(그대로면 null), sent = 간 것, changed = 비트의 이름 · 번호가 달라져 차지하지 않고 건너뜀 */
export type SendStep = { row: SendRow; sent: boolean; booked: boolean; changed?: boolean; line: KakaoSendLine | null }

type Outcome = Omit<KakaoReplyOf<'patient'>, 'do'>
type PatientAnswer = KakaoAnswer<Extract<KakaoAsk, { do: 'patient' | 'direct' }>>

/** 도우미 답을 기다리는 가장 긴 시간(비트 읽기 + 보내기 30초 + 도착 확인 20초보다 넉넉히) */
const ANSWER_MS = 120_000
const UNSURE = 'E-KAKAO-NET'
const NO_HELPER: ErrorCode = 'E-BRIDGE-DISCONNECTED'
const SKIPPED: readonly string[] = ['E-KAKAO-NOTALK', 'E-KAKAO-PHONE']
const notSent = (code: string): Outcome => ({ sent: false, arrived: false, type: null, code })

/** 도우미 답 → 적을 것. 안 간 것이 분명할 때만 그 번호이고 나머지는 모두 '모름'이다 */
function outcomeOf(answer: PatientAnswer): Outcome {
  // 비트가 안 열리거나 도우미가 줄 번호를 못 적으면 보내기 전에 통로 오류로 온다(helper KakaoLive)
  if (!answer.ok) return notSent(answer.code.startsWith('E-BIT-') || answer.code === 'E-STORE-FAILED' ? answer.code : UNSURE)
  const { sent, arrived, type, code } = answer.reply
  if (sent || arrived) return { sent: true, arrived, type, code: null }
  // AGAIN = 이 줄 번호로 이미 부른 적이 있다: 앞의 것이 갔을 수 있다
  return notSent(code === null || code === 'E-KAKAO-AGAIN' ? UNSURE : code)
}

async function askInTime<A extends KakaoAsk>(ask: Promise<KakaoAnswer<A>>): Promise<KakaoAnswer<A>> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<KakaoAnswer<A>>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, code: UNSURE }), ANSWER_MS)
  })
  try {
    return await Promise.race([ask, late])
  } catch {
    return { ok: false, code: UNSURE }
  } finally {
    clearTimeout(timer)
  }
}

type Deps = {
  helper: KakaoHelper | undefined
  settings: Pick<KakaoSettings, 'pcTag'>
  clinic: Clinic
  /** 지금 명단에 적힌 그분의 이름. 그 예약이 바뀌었거나 없어졌으면 null. 주지 않으면 확인 창의 이름으로 견준다 */
  nameNow?(row: SendRow): string | null
  /** 보내기 바로 전에 다시 물은 비트 이름(표의 까닭을 새로 그린다) */
  onNames?(people: readonly KakaoPerson[]): void
}
type Done = Omit<SendStep, 'row'> & { tally: 'sent' | 'noTalk' | 'noPhone' | 'booked' | null; stop: SendStop | null }

/** 구글 예약의 이름이 지금도 비트와 같은가. 못 물었으면 멈출 까닭. 차지하기 전이라 여기서 그만두면 아무것도 남지 않는다 */
async function checkName(deps: () => Deps, row: SendRow): Promise<'same' | 'differs' | { code: ErrorCode }> {
  const { helper } = deps()
  if (helper === undefined) return { code: NO_HELPER }
  const answer = await askInTime(helper.ask({ do: 'people', charts: [row.chart], appts: [] }))
  if (!answer.ok) return { code: answer.code === UNSURE ? NO_HELPER : cardCode(answer.code) }
  const { people } = answer.reply
  // 기다리는 사이 명단이 바뀌었을 수 있어 답이 온 뒤의 이름으로 견준다
  const { nameNow, onNames } = deps()
  onNames?.(people)
  if (row.manual && !people.some((p) => p.chart === row.chart && p.kind === 'm' && p.mask === row.phone && p.name === row.name)) return 'differs'
  const name = nameNow === undefined ? row.name : nameNow(row)
  return name !== null && nameWhy(name, people.find(({ chart }) => chart === row.chart)?.name) === null ? 'same' : 'differs'
}

async function sendOne({ helper, settings, clinic }: Deps, { template }: SendOrder, row: SendRow): Promise<Done> {
  const halt = (stop: SendStop | null, over: Partial<Done> = {}): Done => ({ sent: false, booked: false, line: null, tally: null, stop, ...over })
  const pc = settings.pcTag
  // 차지한 뒤 도우미가 없으면 '확인 못 함'이 되어 그분께 다시 못 보낸다. 차지하기 전에 본다
  if (helper === undefined || pc === null || !helper.patient || !isSender(settings, helper)) return halt({ code: NO_HELPER })

  if (row.directPhone && !helper.direct) return halt({ code: NO_HELPER })
  let taken: Awaited<ReturnType<typeof claimSend>>
  try {
    taken = await claimSend(pc, row.src, row.chart, row.day, template.id)
  } catch {
    return halt({ code: 'E-KAKAO-SAVE' })
  }
  if (!('msg' in taken)) {
    switch (taken.why) {
      case 'again':
        return halt(null, { tally: 'booked' })
      case 'appt':
        return halt(null, { tally: 'booked', booked: true })
      case 'night':
        return halt({ code: 'E-KAKAO-NIGHT' })
      case 'limit':
        return halt({ code: 'E-KAKAO-DAYMAX' })
      case 'off':
        return halt('off')
    }
  }

  const outcome = await askHelper(helper, clinic, template, row, taken)
  let saved = false
  try {
    saved = await report(taken.msg.id, pc, outcome)
  } catch {
    // 종류만 있는 오류다. 화면은 E-KAKAO-SAVE 하나
  }
  const { sent, arrived, code } = outcome
  const unsure = code === UNSURE
  const line: KakaoSendLine = {
    chart: row.chart,
    day: row.day,
    state: sent ? (arrived ? 'arrived' : 'sent') : unsure ? 'unsure' : 'fail',
    code,
    src: row.src,
    doneAt: new Date().toISOString(),
  }
  const skipped = code !== null && SKIPPED.includes(code)
  const stop: SendStop | null = !sent && !skipped ? { code: cardCode(sendCode(code)) } : saved ? null : { code: 'E-KAKAO-SAVE' }
  return { sent, booked: false, line, tally: sent ? 'sent' : code === 'E-KAKAO-NOTALK' ? 'noTalk' : code === 'E-KAKAO-PHONE' ? 'noPhone' : null, stop }
}

async function askHelper(helper: KakaoHelper, clinic: Clinic, template: KakaoTemplate, row: SendRow, { msg, body, solapiId, talk }: KakaoClaim): Promise<Outcome> {
  // 사람이 확인한 글과 다른 글(그 사이 다른 PC에서 문구를 바꿔 이음)은 보내지 않는다
  if (talk === null || solapiId === null || solapiId !== template.solapiId || body !== template.body) return notSent('E-KAKAO-TEMPLATE')
  // 줄 번호는 늘 방금 받은 것이다. 못 간 분을 다시 차지하면 번호가 바뀐다
  if (row.directPhone) {
    return outcomeOf(await askInTime(helper.ask({ do: 'direct', id: msg.id, name: row.name, phone: row.directPhone, channel: talk.channelId, template: solapiId, vars: talkVars({ talk }, valuesOf(row.src, row, clinic)) })))
  }
  return outcomeOf(
    await askInTime(helper.ask({ do: 'patient', id: msg.id, chart: row.chart, channel: talk.channelId, template: solapiId, vars: talkVars({ talk }, valuesOf(row.src, row, clinic)) })),
  )
}

/** run = 지금 몇 번째인가(아니면 null). start는 앞 것이 다 끝나기 전에는 아무것도 하지 않는다 */
export function useKakaoSend(deps: Deps, onStep: (step: SendStep) => void) {
  const latest = useRef({ deps, onStep })
  useEffect(() => {
    latest.current = { deps, onStep }
  })
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const running = useRef(false)
  const [run, setRun] = useState<{ at: number; total: number } | null>(null)
  const [result, setResult] = useState<SendResult | null>(null)

  const start = useCallback(async (order: SendOrder) => {
    const { rows } = order
    if (running.current || rows.length === 0) return
    running.current = true
    setResult(null)
    const tally: SendTally = { sent: 0, noTalk: 0, noPhone: 0, booked: 0, left: 0 }
    const added = { sent: 0, noTalk: 0 }
    let stop: SendStop | null = null
    let done = 0
    for (const row of rows) {
      // 화면을 떠났으면 다음 분부터 차지하지 않는다
      if (!alive.current || stop !== null) break
      setRun({ at: done + 1, total: rows.length })
      if (row.src === 'gcal' || (row.manual && !row.directPhone)) {
        const name = await checkName(() => latest.current.deps, row)
        if (!alive.current) break
        if (name === 'differs') {
          // '남은 분'으로 센다. 까닭은 표에 보인다
          latest.current.onStep({ row, sent: false, booked: false, changed: true, line: null })
          continue
        }
        if (name !== 'same') {
          stop = name
          break
        }
      }
      const step = await sendOne(latest.current.deps, order, row)
      stop = step.stop
      // 차지하지도 못하고 멈춘 분은 '남은 분'이다
      if (step.tally !== null || step.line !== null) done += 1
      if (step.tally !== null) tally[step.tally] += 1
      if (row.manual && (step.tally === 'sent' || step.tally === 'noTalk')) added[step.tally] += 1
      latest.current.onStep({ row, sent: step.sent, booked: step.booked, line: step.line })
    }
    running.current = false
    setRun(null)
    setResult({ ...tally, left: rows.length - done, added, stop })
  }, [])
  const clear = useCallback(() => {
    if (!running.current) setResult(null)
  }, [])

  return { run, result, start, clear }
}
