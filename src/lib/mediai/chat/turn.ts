import { readDx } from '@/components/mediai/dx/read'
import { greets, readStats } from '@/components/mediai/stats/read'
import type { StatsAsk } from '@/components/mediai/stats/types'
import { findDays } from '@/lib/mediai/numbers/days'
import { HOW_MANY, readNumbers, WHATS, WHEN, WHICH } from '@/lib/mediai/numbers/read'
import type { Ask, AskHospital } from '@/lib/mediai/numbers/types'
import { privacyProblem } from '@/lib/worklog/notes'
import { dividesByZero, plainCalc, ZERO_DIVIDE } from './calc'
import { followUp, looksFollow, priceItem, spellTimes } from './follow'
import { CONTEXT_MAX, CONTEXT_TURNS, KEEP_TURNS, SENDABLE, type Frame, type Turn } from './types'
import { ASK_WHAT } from './understand'

// 대화 두뇌 (specs/mediai-chat design.md 2 · 6절). 질문마다 어느 길로 갈지 정한다.
// 순수 함수이고 AI · 서버를 부르지 않는다. 화면(useAsk)과 정확도 시험 스크립트가 같이 쓴다

/** 화면이 아는 것: 오늘 · 볼 수 있는 병원 · 관리자인가 · 청구 탭이 가려졌는가 */
export type TurnKnown = { today: string; hospitals: readonly AskHospital[]; isAdmin: boolean; dxHidden: boolean }

/** 화면 코드가 읽은 것. say의 why = 지금 읽기 코드의 '언제' · '어느 병원' 되묻기 */
export type HereRead =
  | { kind: 'hello' }
  | { kind: 'dx'; word: string }
  | { kind: 'say'; text: string; why: 'when' | 'which' | null }
  | { kind: 'numbers'; ask: Ask }
  | { kind: 'stats'; ask: StatsAsk }

/**
 * private = 개인정보 모양이라 읽지도 보내지도 않음 · calc = 코드가 셈한 글 · here = 화면 코드가 답함 ·
 * server = AI 컴퓨터로 보냄. heard = 친 글과 다르게 알아들은 질문(없으면 null)
 */
export type Plan =
  | { go: 'private' }
  | { go: 'calc'; text: string }
  | { go: 'here'; read: HereRead; heard: string | null; frame: Frame | null }
  | { go: 'server'; text: string; context: string[]; heard: string | null; frame: Frame | null }

const whyOf = (text: string): 'when' | 'which' | null => (text === WHEN ? 'when' : text === WHICH ? 'which' : null)

/** 지금 읽기 코드(인사 · 숫자 · 상병 · 통계). useAsk의 바로 답하기와 같은 차례다. 읽지 못하면 null */
function readHere(question: string, known: TurnKnown): HereRead | null {
  if (greets(question)) return { kind: 'hello' }
  const { today, hospitals, isAdmin, dxHidden } = known
  const numbers = readNumbers(question, { today, hospitals })
  // 청구 탭이 가려진 계정은 상병을 읽지 않는다
  const dx = numbers?.kind === 'ask' || dxHidden ? null : readDx(question)
  if (dx) return dx.kind === 'say' ? { kind: 'say', text: dx.text, why: null } : { kind: 'dx', word: dx.word }
  const read = numbers?.kind === 'ask' ? numbers : (readStats(question, { today, hospitals, isAdmin, why: numbers?.why ?? null }) ?? numbers)
  if (read === null) return null
  if (read.kind === 'say') return { kind: 'say', text: read.text, why: whyOf(read.text) }
  return read.kind === 'stats' ? { kind: 'stats', ask: read } : { kind: 'numbers', ask: read }
}

/**
 * AI가 숫자 질문이라 한 글을 화면의 읽기 코드가 읽을 만한가(specs/mediai-chat-2 REQ-16703): 숫자 이름 말(신환 · 매출 · 몇 명 …)이나
 * 때 말(어제 · 지난달)이 있거나 읽기 코드가 읽는다(되묻는 글 포함). AI 컴퓨터가 쓰는 순수 코드라 글과 오늘만 받고 병원 목록 · 집계를 읽지 않는다
 */
export function readsAsNumbers(text: string, today: string): boolean {
  // HOW_MANY는 g 깃발이 있어 그대로 test하면 부를 때마다 답이 달라진다
  const word = WHATS.some(([, words]) => new RegExp(words.source).test(text)) || new RegExp(HOW_MANY.source).test(text)
  if (word || findDays(text, today).days !== null) return true
  // 병원 목록 없이 관리자 기준으로: '읽을 수 있는 글인가'만 본다. 누가 볼 수 있는지는 화면(planRoute)이 정한다
  return readHere(text, { today, hospitals: [], isAdmin: true, dxHidden: false }) !== null
}

/** 다음 질문을 이을 뼈대. text = 알아들은 온전한 질문 */
function frameOf(read: HereRead, text: string): Frame | null {
  switch (read.kind) {
    case 'numbers':
    case 'stats':
      return { kind: read.kind, text }
    case 'dx':
      return { kind: 'dx', word: read.word }
    case 'say':
      return read.why === null ? null : { kind: 'pending', why: read.why, text }
    case 'hello':
      return null
  }
}

const here = (read: HereRead, heard: string | null, text: string): Plan => ({ go: 'here', read, heard, frame: frameOf(read, text) })

function server(text: string, context: string[], heard: string | null): Plan {
  const item = priceItem(text)
  return { go: 'server', text, context, heard, frame: item === null ? { kind: 'manual', text } : { kind: 'price', item, text } }
}

/**
 * 서버로 보내는 앞 대화(AC-13904.1): 최근 여섯 차례 가운데 메뉴얼 · 가격 차례의 알아들은 질문만,
 * 개인정보 모양은 빼고 최근 것부터 셋. 줄바꿈으로 이은 글이 600자를 넘으면 오래된 차례부터 뺀다
 */
export function contextOf(turns: readonly Turn[]): string[] {
  const lines = turns
    .slice(-KEEP_TURNS)
    .filter((one) => one.frame !== null && SENDABLE.has(one.frame.kind))
    .map((one) => one.heard ?? one.said)
    .reverse()
    .filter((line) => !privacyProblem(line))
    .slice(0, CONTEXT_TURNS)
  while (lines.length > 0 && lines.join('\n').length > CONTEXT_MAX) lines.pop()
  return lines
}

/** 질문 하나의 길(design.md 2절 0~5) */
export function planTurn(said: string, turns: readonly Turn[], known: TurnKnown): Plan {
  // 0. 개인정보
  if (privacyProblem(said)) return { go: 'private' }
  // 1. 셈만 있는 글
  if (dividesByZero(said, known.today)) return { go: 'calc', text: ZERO_DIVIDE }
  const calc = plainCalc(said, known.today)
  if (calc !== null) return { go: 'calc', text: calc.shown }
  // 2. 초성 때
  const spelled = spellTimes(said)
  // 3. 지금 읽기 코드
  const read = readHere(spelled, known)
  const recent = turns.slice(-KEEP_TURNS)
  // 4. 앞 대화가 있고 못 읽었거나 '언제' · '어느 병원'을 되물었으면 앞 질문에 잇는다
  if (recent.length > 0 && (read === null || (read.kind === 'say' && read.why !== null))) {
    const followed = followUp(spelled, recent.at(-1)!.frame, known)
    // 코드가 이은 가격 · 계산 글은 그 글만으로 온전하므로 앞 대화 없이 보낸다.
    // 코드가 이미 숫자 · 통계로 읽은 글(되묻기)은 보내지 않는다(이미 정한 것 5, AC-13909.1)
    if (followed?.kind === 'server' && read === null) return server(followed.text, [], followed.text)
    if (followed?.kind === 'read') {
      const again = readHere(followed.text, known)
      if (again !== null) return here(again, followed.text, followed.text)
    }
  }
  if (read !== null) return here(read, spelled === said ? null : spelled, spelled)
  // 5. AI 컴퓨터로
  return server(said, contextOf(turns), null)
}

/** AI 컴퓨터가 숫자 질문으로 돌려준 글(route)을 지금 읽기 코드로 읽는다(AC-13904.3). 읽지 못하면 무엇을 물었는지 되묻는다 */
export function planRoute(text: string, known: TurnKnown): Plan {
  const read = readHere(text, known)
  if (read === null) return { go: 'here', read: { kind: 'say', text: ASK_WHAT, why: null }, heard: null, frame: null }
  return here(read, text, text)
}

/**
 * AI 컴퓨터가 답하지 못할 때 글자로 찾을 글(AC-13904.7). 코드가 이은 글이 있으면 그 글이고,
 * 잇지 못한 이어 묻기 모양이면 lost(이어 묻기를 알아듣지 못함), 그 밖은 친 글이다
 */
export function whenOff(said: string, plan: Plan, turns: readonly Turn[]): { text: string } | { lost: true } {
  if ((plan.go === 'here' || plan.go === 'server') && plan.heard !== null) return { text: plan.heard }
  if (turns.length > 0 && looksFollow(said)) return { lost: true }
  return { text: said }
}
