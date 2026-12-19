import { todayInKorea } from '@/lib/analytics/dates'
import type { Cite, ComputerStore, EngineState, IndexedSection, Verdict } from '@/types/mediai'
import { agree, checkParts, countIn, directCalc, pricedFor, shortAsk, showCalc, withoutCount, type Part } from './chat/calc'
import { withoutPrice } from './chat/follow'
import { readsAsNumbers } from './chat/turn'
import { fixedReply, partsMessages, readUnderstood, TOOLS, understandMessages, unitsMessages, type Tool, type Understood } from './chat/understand'
import { citesOf, flippedNot, foreignLetters, lostNot, missedLine, mixedRows, sourceOf, strayNumbers, withoutBlame } from './check'
import { agreeOn, choicesFor, type Choice } from './choose'
import { asksAlso, asksPrice, otherSide } from './item'
import type { Ollama } from './ollama'
import { amountsIn, askAgain, isPlainAsk, ownPrice, priceAnswer, priceFallback, pricedKinds, saysNoAmount } from './price'
import { callsAi, choiceOf, messagesOf, readChoice, readReply, readSame, sameOf, withoutOrders } from './prompt'
import { pick } from './rank'
import { sentences } from './text'
import { near, packVec, unpackVec } from './vec'

// AI 컴퓨터가 하는 일: 질문 하나 답하기 · 질문 가져오기 되풀이 (spec mediai design.md 5절, REQ-13003 · REQ-13004, ADR-079).
// 대화로 묻기(spec mediai-chat design.md 5-4절): 알아듣기 → 길마다 메뉴얼 답 · 계산 · 숫자 질문 돌려주기
// 대화 2차(spec mediai-chat-2 design.md 2-2절): 표 낱개 값은 코드가 바로 셈하고, 셈하지 못하면 메뉴얼의 값을 보이고, 잘못 알아들어 없음이면 한 번 더 찾는다
// 질문 · 답 · 메뉴얼 글은 어디에도 남기지 않고, 오류는 종류(status)만 화면에 준다

const REST_MS = 3_000
const RETRY_MS = 5_000
const BEAT_MS = 10_000
const BATCH = 8
/** 혼자 넣은 꼭지가 잇달아 이만큼 안 되면 AI가 꺼진 것으로 본다 */
const FAILS = 3
/** 물은 사람은 170초면 떠난다(AC-13005.5). 이보다 오래된 질문은 놓는다 */
const HOLD_MS = 180_000
const AI_TRIES = 2
/** 서버가 받는 답 길이 */
const ANSWER_MAX = 1000

const NONE: Verdict = { kind: 'none', answer: '', cites: [] }

const NEAR = 3

/** 준 글에서 질문과 뜻이 가장 가까운 문장들. 뜻을 못 재면 빈 목록 */
async function nearLines(qvec: Int8Array | null, picked: readonly IndexedSection[], ai: Ollama): Promise<string[]> {
  if (qvec === null) return []
  const lines = picked.flatMap((s) => sentences(s.body).filter((l) => !callsAi(l)).map((text) => ({ text, from: `${s.title}: ${text}` })))
  const vecs = await ai.embed(lines.map((l) => l.from)).catch(() => null)
  if (vecs === null || vecs.length !== lines.length) return []
  return lines
    .map(({ text }, at) => ({ text, close: near(qvec, unpackVec(packVec(vecs[at]))) }))
    .sort((a, b) => b.close - a.close)
    .slice(0, NEAR)
    .map((l) => l.text)
}

type Chosen = { picked: Choice[]; all: Choice[]; asked: string; heard: string }
/** 로컬 AI가 금액을 가린 항목 이름에서 고른 것. AI가 멈췄으면 null */
async function chooseByAi(question: string, qvec: Int8Array | null, sections: readonly IndexedSection[], ai: Ollama): Promise<Chosen | null> {
  const all = choicesFor(question, qvec, sections)
  if (all.length === 0) return { picked: [], all, asked: '', heard: '' }
  const raw = await ai.chat(choiceOf(question, all.map((c) => c.label)), 'choice').catch(() => null)
  if (raw === null) return null
  const { asked, heard, picks } = readChoice(raw, all.length, question)
  return { picked: picks.map((i) => all[i]), all, asked, heard }
}

/** 질문 하나 답하기. 로컬 AI가 답하지 않으면 던진다 */
export async function answerOne(question: string, sections: readonly IndexedSection[], ai: Ollama): Promise<Verdict> {
  // 가격은 물은 항목과 금액이 같은 줄에 있을 때만 답한다. 이름만 적은 짧은 질문은 코드가 줄을 찾는다
  const read = priceAnswer(question, sections)
  if (read && read.kind !== 'none' && isPlainAsk(question, sections)) return read
  // 물은 글의 찾기 값을 못 만들면 글자로만 찾는다
  const qvec = await ai.embed([question]).then(
    ([v]) => unpackVec(packVec(v)),
    () => null,
  )
  const price = asksPrice(question)
  const chosen = price ? await chooseByAi(question, qvec, sections, ai) : null
  /** 고른 항목을 글을 읽은 AI가 말한 금액과 맞댄다 */
  const agree = (said: readonly number[]) => (chosen === null ? null : agreeOn(question, chosen.picked, chosen.all, said, chosen.asked, chosen.heard))
  const blank = agree([])
  const doubt = blank?.verdict ?? (price ? priceFallback(question, sections) : NONE)
  // 맞는 항목이 없으면, 금액 없이 값을 어떻게 말할지 정해 둔 문장이나 물은 이름이 그대로 든 코드의 글을 쓴다
  const kept = read !== null && (saysNoAmount(read) || isPlainAsk(question, sections)) ? read : null
  const none = price && doubt.kind === 'none' ? (kept ?? doubt) : doubt
  /** 값만 물었나. 며칠 · 어디 같은 다른 것도 함께 물었으면 AI가 쓴 글로 답한다 */
  const only = price && !asksAlso(question)
  // 고른 것 가운데 물은 것에 맞는 항목이 없으면 글을 읽어도 답하지 않으므로 여기서 마친다
  if (price && (blank === null || (only && !blank.open))) return none
  const picked = pick(question, qvec, sections).map(withoutOrders)
  if (picked.length === 0) return none

  const closest = await nearLines(qvec, picked, ai)
  const messages = messagesOf(question, picked, closest)
  let raw = await ai.chat(messages)
  let reply = readReply(raw)
  if (!reply) {
    // 같은 글을 또 주면 같은 답이 나온다. 모양을 다시 일러 준다
    messages.push({ role: 'user', content: '정해 둔 모양으로 짧게 다시 써라.' })
    raw = await ai.chat(messages)
    reply = readReply(raw)
  }
  const hold = (seen: Cite[]): Verdict => (price ? none : { kind: 'check', answer: '', cites: seen })
  if (!reply) return hold(citesOf(question, picked))
  if (!reply.found) return none
  reply = { ...reply, answer: withoutBlame(reply.answer, picked) }
  if (reply.answer === '') return hold(citesOf(question, picked))
  const source = sourceOf(reply.line, picked)
  const told = agree(amountsIn(reply.answer))
  if (only && told?.verdict.kind !== 'answer') return none
  const cites = only ? citesOf(reply.answer, picked) : ownPrice(question, reply.answer, citesOf(reply.answer, picked), sections, told?.own)
  // 말한 금액이 물은 항목의 줄에 없다(독감 주사를 물었는데 폐렴 주사 값)
  // 값을 물은 것이 아니면 그 문장을 짚지 않고 꼭지만 보인다
  if (cites === null) return hold(citesOf(question, picked).map(({ id }) => ({ id, quotes: [] })))
  // 작은 모델은 메뉴얼에 없는 것을 물으면 비슷한 다른 것(독감 주사 → 폐렴 주사)으로 답하는 일이 있다. 고른 문장이 물은 일이 맞는지 늘 한 번 되묻는다
  const again = [...messages, { role: 'assistant' as const, content: raw }, sameOf(question, reply.line || reply.answer)]
  // 되묻다 AI가 멈췄으면 답을 처음부터 다시 만들지 않는다
  if (!(await ai.chat(again, 'same').then(readSame, () => false))) return hold(source ? [source] : cites)
  if (strayNumbers(reply.answer, question, picked).length > 0 || mixedRows(reply.answer, question, picked)) return hold(cites)
  // 토요일을 물었는데 평일만, 취소를 물었는데 변경만 적힌 문장에 기댄 답은 보내지 않는다
  const leaned = [...(source ? [source] : []), ...cites].flatMap((c) => [picked.find((s) => s.id === c.id)?.title ?? '', ...c.quotes]).join('\n')
  if (otherSide(question, leaned)) return hold(cites)
  // 둘이 같은 금액을 말했다. 금액은 AI의 글이 아니라 코드가 그 자리에서 읽은 것을 보인다
  if (only && told) return told.verdict
  // 고쳐 쓰다 '하지 말라'가 '하라'로 뒤집히는 일이 있다. 옮긴 문장은 맞으니 원문 그대로 답한다
  // (바꿔 옮겼으면 답과 가장 겹치는 문장에 견준다)
  // 한자 · 일본 글자가 섞인 답도 원문으로 바꾼다
  if (foreignLetters(reply.answer, question, picked) || flippedNot(reply.answer, picked) || lostNot(reply.answer, (source ?? cites[0])?.quotes ?? []))
    return source ? { kind: 'answer', answer: `메뉴얼에는 이렇게 적혀 있어요: “${source.quotes.join(' ')}”`, cites: [source] } : hold(cites)
  // 작은 모델이 빠뜨린 조건은 다시 묻지 않고 원문을 그대로 덧붙인다
  // AI에게 줄만 골라 준 꼭지는 원래 글에서 본다(골라낸 줄끼리는 이어진 글이 아니다)
  const whole = picked.map((p) => withoutOrders(sections.find((s) => s.id === p.id) ?? p))
  const missed = missedLine(reply.answer, whole)
  const full = `${reply.answer}\n메뉴얼에는 이 말도 있어요: “${missed}”`
  if (missed === null || full.length > ANSWER_MAX) return { kind: 'answer', answer: reply.answer, cites }
  const all = ownPrice(question, full, citesOf(full, whole), sections, told?.own)
  return all === null ? { kind: 'answer', answer: reply.answer, cites } : { kind: 'answer', answer: full, cites: all }
}

// ── 대화로 묻기 (specs/mediai-chat design.md 5-3 · 5-4절) ─────────────────────

const CALC_NOTE = '계산은 메뉴얼 금액으로 한 거예요. 할인 · 감면은 넣지 않았어요.'
const CALC_FAILED = '셈은 하지 못했어요. 메뉴얼에 적힌 값을 그대로 보여 드려요.'

/** 계산 답 세 줄: 식 = 값 · 메뉴얼 문장 · 덧붙임 */
function calcVerdict(section: IndexedSection, quotes: string[], parts: readonly Part[]): Verdict {
  const line = quotes.join(' ')
  const { shown } = showCalc(line, parts)
  return { kind: 'answer', answer: `${shown}\n메뉴얼 문장: “${line}”\n${CALC_NOTE}`, cites: [{ id: section.id, quotes }] }
}

/** 계산하지 못했을 때 보일 메뉴얼의 값(AC-16702.1). 짧은 계산 질문이 아니면 null */
function shownInstead(question: string, sections: readonly IndexedSection[]): Verdict | null {
  const plain = shortAsk(question, sections)
  const told = plain === null ? null : priceAnswer(plain, sections)
  if (told?.kind !== 'answer') return null
  const full = `${CALC_FAILED}\n${told.answer}`
  return { kind: 'answer', answer: full.length > ANSWER_MAX ? told.answer : full, cites: told.cites }
}

/** 알아듣기 답이 정해 둔 모양부터 깨졌나(JSON이 아니거나 tool · question이 없음). 모양은 맞는데 검사에 걸린 답은 다시 묻지 않는다(AC-13904.5) */
function broken(raw: string): boolean {
  try {
    const data: unknown = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''))
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return true
    const { tool, question } = data as Record<string, unknown>
    return !TOOLS.includes(tool as Tool) || typeof question !== 'string'
  } catch {
    return true
  }
}

/** 로컬 AI가 알아들은 것. 두 번 깨졌거나 검사에 걸렸거나 AI가 멈췄으면 null(친 글로 메뉴얼을 찾는다) */
async function understand(text: string, context: readonly string[], ai: Ollama): Promise<Understood | null> {
  for (let tries = 0; tries < 2; tries++) {
    const raw = await ai.chat(understandMessages(text, context), 'understand').catch(() => null)
    if (raw === null) return null
    const got = readUnderstood(raw, text, context)
    if (got !== null || !broken(raw)) return got
  }
  return null
}

/**
 * 메뉴얼 금액이 드는 계산(AC-13905.2 · AC-13905.3). 숫자는 AI가 말하지 않는다:
 * 표 줄의 낱개 값은 코드가 바로 셈하고(AC-16701.5), 그 밖은 AI가 근거와 나눔을 쓰고 코드가 원문 · 항목 이름 · 조건으로 다시 보고,
 * 따로 쓴 낱개 목록과 맞을 때만 코드가 셈한다. 개수는 읽었는데 셈하지 못하면 메뉴얼에 적힌 값을 먼저 보인다(AC-16702.1)
 */
async function calcOne(question: string, sections: readonly IndexedSection[], ai: Ollama, today: string): Promise<Verdict> {
  const count = countIn(question)
  if (count === null) return answerOne(question, sections, ai)
  const bare = withoutCount(question)
  const kinds = pricedKinds(bare, sections)
  // 바로 그 개수의 값이 적힌 줄(두 곳 · 10회 묶음)이면 셈하지 않고 지금 가격 코드의 답이다
  if (pricedFor(count, [...pricedKinds(question, sections).lines, ...kinds.lines])) {
    const told = priceAnswer(question, sections)
    return told?.kind === 'answer' ? told : answerOne(question, sections, ai)
  }
  // 개수를 뺀 질문의 가격 줄이 여럿이면(도수치료 40분 · 60분) 어느 것인지 묻는다
  if (kinds.lines.length > 1) return askAgain(question, kinds.units, '')
  /** 셈하지 못했다. 짧은 계산 질문이면 그 항목의 가격 답을, 아니면 1차 그대로 메뉴얼 답을 준다 */
  const failed = async () => shownInstead(question, sections) ?? (await answerOne(question, sections, ai))
  const direct = directCalc(question, sections, today)
  if (direct?.kind === 'calc') return calcVerdict(direct.section, [direct.line], direct.parts)
  // 묶음이 걸리는 개수는 어느 값을 받을지 코드가 정하지 않는다(AC-16701.2)
  if (direct?.kind === 'bundle') return failed()
  const qvec = await ai.embed([question]).then(
    ([v]) => unpackVec(packVec(v)),
    () => null,
  )
  const picked = pick(question, qvec, sections).map(withoutOrders)
  if (picked.length === 0) return failed()
  // AI에게 줄만 골라 준 꼭지도 근거가 이어졌는지 · 누구 값인지는 원래 글에서 본다(골라낸 줄끼리는 이어진 글이 아니다)
  const whole = picked.map((p) => withoutOrders(sections.find((s) => s.id === p.id) ?? p))
  const split = checkParts(await ai.chat(partsMessages(question, picked), 'parts'), whole, question, today)
  if (split === null) return failed()
  // 첫 나눔을 보이지 않고 따로 하나씩의 금액을 쓰게 한다
  const line = split.quotes.join(' ')
  if (!agree(split.parts, await ai.chat(unitsMessages(question, count.n, picked), 'units'), line, count.n)) return failed()
  return calcVerdict(split.section, split.quotes, split.parts)
}

/**
 * 대화로 묻기의 질문 하나(AC-13904.2~6). 짧은 가격 · 표 낱개 값 계산(AC-16701.4)은 알아듣기 전에 코드가 답하고,
 * 그 밖은 로컬 AI가 알아들은 길로 간다: numbers → 바꾼 질문 글만 route(화면이 읽는다. 숫자로 읽을 만한 글이 아니면 메뉴얼 답, AC-16703.1)
 * · manual → 메뉴얼 답 · calc → 계산 · ask · other → 정해 둔 글.
 * 친 글 · 앞 대화에 없던 값 말로 찾아 없음이면 그 말을 떼고 한 번 더 찾는다(AC-16704.1).
 * heard = 친 글과 다르게 알아들은 질문(같거나 못 알아들었으면 빈 글)
 */
export async function answerJob(job: { text: string; context: readonly string[] }, sections: readonly IndexedSection[], ai: Ollama, today = todayInKorea()): Promise<Verdict> {
  const { text, context } = job
  const read = priceAnswer(text, sections)
  if (read && read.kind !== 'none' && countIn(text) === null && isPlainAsk(text, sections)) return { ...read, heard: '' }
  const direct = directCalc(text, sections, today)
  if (direct?.kind === 'calc') return { ...calcVerdict(direct.section, [direct.line], direct.parts), heard: '' }
  const instead = direct?.kind === 'bundle' ? shownInstead(text, sections) : null
  if (instead !== null) return { ...instead, heard: '' }
  const got = await understand(text, context, ai)
  if (got === null) return { ...(await answerOne(text, sections, ai)), heard: '' }
  const fixed = fixedReply(got.tool)
  if (fixed !== null) return fixed
  const { question } = got
  // 숫자 이름 말도 때 말도 없고 읽기 코드도 못 읽는 글(월급날 언제)은 숫자 질문으로 돌려주지 않는다
  if (got.tool === 'numbers' && readsAsNumbers(question, today)) return { kind: 'route', answer: question, cites: [], heard: question }
  const heard = question === text ? '' : question
  const told = got.tool === 'calc' ? await calcOne(question, sections, ai, today) : await answerOne(question, sections, ai)
  // AI가 없던 값 말을 붙여(조퇴 세번 하면? → … 얼마예요) 가격을 못 찾았으면, 그 말을 떼고 한 번만 더 찾는다
  if (told.kind !== 'none' || !asksPrice(question) || [text, ...context].some(asksPrice)) return { ...told, heard }
  const cut = withoutPrice(question)
  return { ...(await answerOne(cut ?? text, sections, ai)), heard: cut === null || cut === text ? '' : cut }
}

class AiError extends Error {}
const fromAi = <T>(work: Promise<T>): Promise<T> =>
  work.catch(() => {
    throw new AiError('로컬 AI 실패')
  })
const isLogin = (error: unknown) => typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'E-MEDIAI-LOGIN'

type Held = { id: string; text: string; context: readonly string[]; since: number; tries: number; verdict: Verdict | null }

/** 되풀이 시작. 돌려준 함수를 부르면 더는 질문을 가져가지 않는다(이미 답하던 것은 마저 보낸다) */
export function startEngine(deps: {
  store: ComputerStore
  ai: Ollama
  onState: (s: EngineState) => void
  sleep?: (ms: number) => Promise<void>
}): () => void {
  const { store, ai, onState } = deps
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
  let stopped = false
  let state: EngineState = { status: 'start', today: 0, busy: false }
  let sections: IndexedSection[] = []
  let ver: number | null = null
  let held: Held | null = null
  /** 혼자 넣어도 값을 못 만든 꼭지. 메뉴얼이 바뀌면 다시 해 본다 */
  let broken = new Set<string>()
  let size = BATCH
  let fails = 0

  const show = (change: Partial<EngineState>) => {
    const next = { ...state, ...change }
    if (stopped || (next.status === state.status && next.today === state.today && next.busy === state.busy)) return
    state = next
    onState(state)
  }

  /** 오래 걸리는 일을 하는 동안 10초마다 살아 있음을 알린다. 알리기가 실패해도 일은 이어 간다 */
  const alive = async <T>(work: Promise<T>): Promise<T> => {
    let done = false
    const beat = async () => {
      for (;;) {
        await sleep(BEAT_MS)
        if (done || stopped) return
        await store.next(false).catch(() => {})
      }
    }
    void beat()
    try {
      return await work
    } finally {
      done = true
    }
  }

  const load = async (newVer: number) => {
    sections = await alive(store.index())
    ver = newVer
    broken = new Set()
  }

  /** 값 만들기가 안 됐을 때: 묶음이면 다음부터 하나씩, 혼자서도 안 되는 꼭지는 건너뛴다(글자로는 찾아진다). 잇달아 안 되면 AI 탓이다 */
  const setAside = async (batch: readonly IndexedSection[]) => {
    if (batch.length > 1 && (await ai.ready())) {
      size = 1
      return
    }
    size = BATCH
    if (batch.length === 1 && ++fails < FAILS) {
      broken.add(batch[0].id)
      return
    }
    broken = new Set()
    fails = 0
    throw new AiError('로컬 AI 실패')
  }

  const fill = async (batch: readonly IndexedSection[]) => {
    show({ busy: true })
    const made = await alive(ai.embed(batch.map((s) => `${s.title}\n${s.body}`)).catch(() => null))
    if (!made) return setAside(batch)
    fails = 0
    const rows = batch.map((s, i) => ({ id: s.id, vec: packVec(made[i]) }))
    await store.setVecs(rows)
    const vecs = new Map(rows.map((r) => [r.id, unpackVec(r.vec)]))
    sections = sections.map((s) => (vecs.has(s.id) ? { ...s, vec: vecs.get(s.id)! } : s))
  }

  const answerHeld = async (job: Held) => {
    show({ busy: true })
    if (!job.verdict) {
      job.tries++
      job.verdict = await fromAi(alive(answerJob(job, sections, ai)))
    }
    await store.answer(job.id, job.verdict)
    held = null
  }

  /** 한 바퀴. 바로 이어 돌면 true, 쉬어야 하면 false */
  const turn = async (): Promise<boolean> => {
    if (ver === null) {
      const job = await store.next(false)
      await load(job.ver)
      show({ status: 'on', today: job.today })
      if (stopped) return false
    }
    if (held && (Date.now() - held.since > HOLD_MS || (!held.verdict && held.tries >= AI_TRIES))) held = null
    const job = await store.next(!held)
    show({ status: 'on', today: job.today })
    if (job.question) held = { id: job.question.id, text: job.question.text, context: job.question.context ?? [], since: Date.now(), tries: 0, verdict: null }
    if (job.ver !== ver) await load(job.ver)
    if (held) {
      await answerHeld(held)
      return true
    }
    const batch = job.todo > 0 ? sections.filter((s) => !s.vec && !broken.has(s.id)).slice(0, size) : []
    if (batch.length === 0) return false
    await fill(batch)
    return true
  }

  const run = async () => {
    onState(state)
    while (!stopped) {
      let rest = REST_MS
      if (!(await ai.ready())) {
        show({ status: 'no-ai', busy: false })
        rest = RETRY_MS
      } else if (!stopped) {
        try {
          if (await turn()) rest = 0
        } catch (error) {
          show({ status: error instanceof AiError ? 'no-ai' : isLogin(error) ? 'no-login' : 'no-net', busy: false })
          rest = RETRY_MS
        }
      }
      show({ busy: false })
      if (rest > 0 && !stopped) await sleep(rest)
    }
  }
  void run()
  return () => {
    stopped = true
  }
}
