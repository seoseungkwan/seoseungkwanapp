import { isYmd } from '@/lib/analytics/dates'
import { createMemoEngine, validatePhrases, type MemoEngine, type Phrases } from '@/lib/precheck/memo'
import { buildFirst } from '@/lib/precheck/memo/autoBuild'
import { canon } from '@/lib/precheck/memo/autoFields'
import type { AutoEngine } from '@/lib/precheck/memo/autoMeasure'
import { emptyState } from '@/lib/precheck/memo/autoState'
import { tuneLoad } from '@/lib/precheck/memo/autoTune'
import { groupCodes, type MustMatch } from '@/lib/precheck/memo/autoWarn'
import type { LineOrigin } from '@/lib/precheck/memo/learn'
import type { LineFact, MemoVisit } from '@/lib/precheck/memo/types'
import type { BuildResult, MemoAutoState, TuneResult } from '@/types/memoAuto'
import type { ClaimMonth, Tables, Visit } from '@/types/precheck'
import { drugTablesOf, learnSetup, needsFacts, overlayVisit } from './learnJobs'

// 메모 설정 저절로 맞추기의 Worker 일(specs/memo-auto design.md 7절, REQ-10707) [환자 자료 구역]. 메시지를 받고 보내는 것은 jobs.ts다.
// 차트 글 · 비트 메모를 읽고 견주는 일은 모두 여기와 lib/precheck/memo/auto*.ts(순수)에서 하고, 화면에는 틀 글 · 숫자 · 칸 고침만 간다.
// 실패(시간 넘음 · 새 불러오기 · 모양 틀림 · 오류)는 ok: false 하나로 답한다: 원래 오류 글은 환자 글자를 담을 수 있어 어디에도 싣지 않는다

/** 처음 만들기 · 다듬기를 기다리는 가장 긴 시간(ms, AC-10707.1 · .2). 넘으면 멈추고 ok: false */
export const AUTO_TIME = { build: 60_000, tune: 30_000 } as const
/** 엔진 글을 담아 둘 설정 수(학습만 다른 설정은 엔진 글을 함께 쓴다). 넘으면 오래 안 쓴 것부터 버린다 */
const ENGINE_KEEP = 6

/** 시간 재기와 새 불러오기 표시(jobs.ts가 채운다): now = 지금 시각(ms), replaced = 시작한 뒤 새 loadStart가 왔나 */
export type AutoClock = { now: () => number; replaced: () => boolean }
/** Worker 답의 몸: 끝까지 했으면 결과, 아니면 ok: false뿐 */
export type AutoAnswer<T> = { ok: true; result: T } | { ok: false }

type Rec = Record<string, unknown>
const isRecord = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value)
const isDay = (value: unknown): value is string => typeof value === 'string' && isYmd(value)

/**
 * 불러온 기간 진료의 금지어(specs/memo-book AC-10502.1 · memo-auto AC-10715.1): 이름(앞뒤 빈칸 뗌, 2자 이상) · 차트번호(6자 이상, 앞 0을 뗀 글도).
 * 짧은 차트번호 '30'이 '도수치료 30분'을 지우지 않게 6자부터다. 지난 메모(postMemoBook)와 저절로 맞추기가 이 함수 하나를 함께 쓴다
 */
export function loadForbidden(visits: readonly Pick<Visit, 'name' | 'chart'>[]): string[] {
  const forbidden = new Set<string>()
  for (const visit of visits) {
    const name = visit.name.trim()
    if (name.length >= 2) forbidden.add(name)
    const chart = visit.chart.trim()
    for (const value of [chart, chart.replace(/^0+(?=\d)/, '')]) if (value.length >= 6) forbidden.add(value)
  }
  return [...forbidden]
}

/** 학습만 뺀 설정이 같으면 엔진 글이 같다: 엔진은 학습(learned)을 보지 않고, 학습은 엔진 글 위에 덧씌운다 */
type EngineRun = { engine: MemoEngine; visits: MemoVisit[]; texts: Map<string, string>; facts: Map<string, LineFact[]> }
/** 한 설정의 우리 메모: 진료마다 덧씌운 글 · 줄 출처 */
type Rendered = { run: EngineRun; texts: Map<string, string>; origins: Map<string, LineOrigin[]> }

/**
 * 저절로 맞추기의 글 만들기 꼴(design.md 7절). 우리 메모 = createMemoEngine(설정, 약 역할 표)의 엔진 글에 그 설정의 학습을 덧씌운 글(overlayVisit, 줄 정보 · 오늘) —
 * 지금 메모 칸이 editMemo 학습 재료로 쓰는 셈과 같다. 비트 메모는 그 진료의 차트로 만든 글과 견주므로 비트 메모가 있는 진료도 학습을 쓴다.
 * 비트 메모(빈 글 아님)가 있는 진료만 만든다(증거가 될 수 있는 진료). 같은 설정 객체는 다시 만들지 않고, 학습만 다른 설정은 엔진 글을 함께 쓴다.
 * 받은 설정은 고치지 않는다(설정은 바꾸지 않는 값으로 다룬다: 고친 설정은 새 객체다)
 */
export function makeAutoEngine(month: ClaimMonth, tables: Tables, holder: { today: string }): AutoEngine {
  const withMemo = new Set(month.visits.filter((visit) => visit.memosInBit.some((memo) => memo.trim() !== '')).map((visit) => visit.key))
  const runs = new Map<string, EngineRun>()
  const rendered = new WeakMap<Phrases, Rendered>()

  function runOf(phrases: Phrases): EngineRun {
    const key = canon({ ...phrases, learned: undefined }) // canon은 없음(undefined) 칸을 뺀다
    const kept = runs.get(key)
    if (kept) {
      runs.delete(key)
      runs.set(key, kept)
      return kept
    }
    const { roles, cartilageNames } = drugTablesOf(month, tables, phrases)
    const engine = createMemoEngine(phrases, { ...tables, roles, cartilageNames })
    const visits = engine.analyzeMonth(month).filter((visit) => withMemo.has(visit.key))
    const run: EngineRun = { engine, visits, texts: new Map(visits.map((visit) => [visit.key, engine.fullText(visit)])), facts: new Map() }
    runs.set(key, run)
    if (runs.size > ENGINE_KEEP) runs.delete(runs.keys().next().value!)
    return run
  }

  function factsOf(run: EngineRun, visit: MemoVisit): LineFact[] {
    let facts = run.facts.get(visit.key)
    if (!facts) run.facts.set(visit.key, (facts = run.engine.lineFacts(visit)))
    return facts
  }

  function renderOf(phrases: Phrases): Rendered {
    const hit = rendered.get(phrases)
    if (hit) return hit
    const run = runOf(phrases)
    const setup = learnSetup(phrases)
    const lineRules = needsFacts(setup)
    const texts = new Map<string, string>()
    const origins = new Map<string, LineOrigin[]>()
    for (const visit of run.visits) {
      const learn = overlayVisit(visit, run.texts.get(visit.key) ?? '', setup, true, { ...(lineRules ? { facts: factsOf(run, visit) } : {}), ...(holder.today ? { today: holder.today } : {}) })
      texts.set(visit.key, learn.text)
      origins.set(visit.key, learn.origins)
    }
    const out: Rendered = { run, texts, origins }
    rendered.set(phrases, out)
    return out
  }

  return {
    render: (phrases) => renderOf(phrases).texts,
    facts(phrases, visitKey) {
      const { run } = renderOf(phrases)
      const visit = run.visits.find((row) => row.key === visitKey)
      return visit ? factsOf(run, visit) : []
    },
    origins: (phrases, visitKey) => renderOf(phrases).origins.get(visitKey) ?? [],
  }
}

/** 받은 병원 문구: null = 기본 문구(그대로 null), 검사를 지나면 그 값, 못 지나면 undefined(물음이 틀림) */
function phrasesOf(raw: unknown): Phrases | null | undefined {
  if (raw === null) return null
  const checked = validatePhrases(raw)
  return checked.ok ? checked.value : undefined
}

/** 받은 기록: null = 빈 기록, 모양이 맞으면 그 값, 틀리면 null 대신 undefined(물음이 틀림). 화면은 서버에서 읽어 검사한 기록을 보낸다 */
function stateOf(raw: unknown): MemoAutoState | undefined {
  if (raw === null) return emptyState()
  if (!isRecord(raw) || typeof raw.on !== 'boolean') return undefined
  if (!['changes', 'blocked', 'pending', 'asks'].every((key) => Array.isArray(raw[key]))) return undefined
  if (!isRecord(raw.origin) || !isRecord(raw.months)) return undefined
  if (!(raw.lastEval === null || isRecord(raw.lastEval)) || !(raw.updatedAt === null || typeof raw.updatedAt === 'string')) return undefined
  return raw as MemoAutoState
}

/** 멈춤 셈: 시간 넘음 또는 새 불러오기. 한 번 참이면 계속 참이다 */
function stopper(clock: AutoClock, limit: number): () => boolean {
  const start = clock.now()
  let stopped = false
  return () => (stopped ||= clock.replaced() || clock.now() - start > limit)
}

/** 처음 만들기 결과에서 정한 칸만 옮긴다(AC-10715.3) */
function buildOnly(result: Exclude<BuildResult, { kind: 'stopped' }>): BuildResult {
  if (result.kind === 'few') return { kind: 'few', memos: result.memos }
  if (result.kind === 'none') return { kind: 'none', memos: result.memos, visits: result.visits, before: result.before }
  const { phrases, changes, origin, memos, visits, before, after } = result
  return { kind: 'made', phrases, changes, origin, memos, visits, before, after }
}

/**
 * 처음 만들기(AC-10707.1): 물음 모양(오늘 · since 날짜, 병원 문구 · 기록)을 보고 buildFirst를 부른다. 60초를 넘기거나 새 불러오기가 오면 멈추고,
 * 멈췄거나(stopped · 끝날 때 멈춤 참) 오류면 ok: false뿐이다
 */
export async function runBuild(input: { month: ClaimMonth; tables: Tables; phrases: unknown; state: unknown; since: unknown; today: unknown }, clock: AutoClock): Promise<AutoAnswer<BuildResult>> {
  const { month, tables, today, since } = input
  const phrases = phrasesOf(input.phrases)
  const state = stateOf(input.state)
  if (!isDay(today) || !(since === null || isDay(since)) || phrases === undefined || state === undefined) return { ok: false }
  const stop = stopper(clock, AUTO_TIME.build)
  try {
    const engine = makeAutoEngine(month, tables, { today })
    const result = await buildFirst({ month, phrases, state, since, today, forbidden: loadForbidden(month.visits), stop }, engine)
    if (result.kind === 'stopped' || stop()) return { ok: false }
    return { ok: true, result: buildOnly(result) }
  } catch {
    return { ok: false } // 원래 글은 환자 글자를 담을 수 있어 싣지 않는다
  }
}

/**
 * 청구 기준 경고 재료(design.md 6절): 약 역할로 고르면 그 설정의 약 역할 표에서 그 역할인 코드, 묶음으로 고르면 rules.json code_groups 코드.
 * 규칙 이름은 rules.json 규칙의 번호 · 이름만
 */
function warnOf(month: ClaimMonth, tables: Tables, phrases: Phrases | null): { codesOf: (match: MustMatch) => string[]; rules: { id: string; title: string }[] } {
  const { roles } = drugTablesOf(month, tables, phrases)
  return {
    codesOf: (match) => ('role' in match ? [...roles].filter(([, role]) => role === match.role).map(([code]) => code) : groupCodes(tables.rules, match.group)),
    rules: tables.rules.rules.map((rule) => ({ id: rule.id, title: rule.title })),
  }
}

/**
 * 다듬기 · 재기(AC-10707.2): 물음 모양(오늘 날짜 · 켬, 병원 문구 · 기록)을 보고 tuneLoad를 부른다. 30초를 넘기거나 새 불러오기가 오면 멈추고,
 * 멈췄거나(셈만 한 결과가 와도) 오류면 ok: false뿐이다
 */
export async function runTune(input: { month: ClaimMonth; tables: Tables; phrases: unknown; state: unknown; on: unknown; today: unknown }, clock: AutoClock): Promise<AutoAnswer<TuneResult>> {
  const { month, tables, today, on } = input
  const phrases = phrasesOf(input.phrases)
  const state = stateOf(input.state)
  if (!isDay(today) || typeof on !== 'boolean' || phrases === undefined || state === undefined) return { ok: false }
  const stop = stopper(clock, AUTO_TIME.tune)
  try {
    const engine = makeAutoEngine(month, tables, { today })
    const result = await tuneLoad({ month, phrases, state, on, today, forbidden: loadForbidden(month.visits), stop, warn: warnOf(month, tables, phrases) }, engine)
    if (stop()) return { ok: false }
    const { pending, asks, eval: measured, months, warns } = result
    return { ok: true, result: { pending, asks, eval: measured, months, warns } }
  } catch {
    return { ok: false }
  }
}
