import { compareYmd, isYmd } from '@/lib/analytics/dates'
import { BridgeError, isErrorCode, isRecord } from '@/lib/bridge/protocol'
import { CHART_WORDS_DEFAULT, INJECTION_DEFAULTS, injectionsPayload, readInjections, rulesOf, wordsOf, type ChartWords } from '@/lib/patients/injections'
import type { RecallHistory, RecallRule } from '@/lib/patients/recall'
import { countRule, readLastVisits, revisitTags, type LastVisitRow } from '@/lib/patients/revisitTags'
import { readPushReply } from '@/lib/revisit/reply'
import type { FollowupRow, PatientsRange, RecallRow } from '@/types/patients'
import type { RevisitRunKind, RevisitRxGroup, RevisitTagDraft, RevisitWorkerMessage } from '@/types/revisit'
import { createAssembler, type AssembleResult } from '../patients/assemble'
import { buildFollowup, buildRecall, mergeRecall, readStoreReply, readTargets } from '../patients/jobs'
import { followupPlan, recallPlan } from '../patients/plan'

// 리비짓 넣기 Worker 메시지(spec revisit-sync design.md 3-1·3-4, TASK-11) [환자 자료 구역]. revisit.worker.ts가 잇기만 하고 시험은 이 함수를 바로 부른다.
// 환자 탭 Worker와 따로다: 환자 탭 저장은 읽기만 하고(정기 주사 기록) 쓰지 않으며, 계산은 환자 탭 부품(workers/patients의 jobs·plan·assemble)을
// 가져다 쓰기만 한다. 차례: stored → plan → piece × n → lastvisit → tags(차트 → 꼬리표 표는 여기에만 둔다) → push(도우미 revisit.push) × n.
// 화면으로 가는 것은 숫자·참거짓·오류 번호뿐이다(AC-9719.2). 차트번호·이름·꼬리표 표·보낼 글자는 통로 포트로만 오간다.
// 오류 글은 싣지 않는다(번호만). 어떤 답이 틀려도 그 메시지만 실패하고 Worker는 산다

const BAD_REPLY = 'E-BRIDGE-BAD-REPLY'
const REJECTED = 'E-BRIDGE-REJECTED'
const DISCONNECTED = 'E-BRIDGE-DISCONNECTED'
const TAGS_FAILED = 'E-REVISIT-TAGS'
// 포트의 end는 화면이 piece를 보내기 전에 이미 떠났다. 이만큼 안 오면 오지 않는 것으로 친다(환자 탭 Worker와 같다)
const TAKE_WAIT_MS = 60_000
const PUSH_CMD = 'revisit.push'
const RUNS: readonly RevisitRunKind[] = ['first', 'open', 'evening', 'manual']
// 도우미 RevisitPayload가 받는 차트번호 열쇠. 하나라도 다르면 넣기 전체를 E-HELPER-BAD-MESSAGE로 거절하므로 이 꼴이 아닌 차트는 표에서 뺀다
const CHART_KEY = /^[0-9]{1,20}$/

// 병원이 정한 정기 주사(화면이 plan에 실음, spec plan-count AC-14904.4). 싣지 않았으면 지금까지 쓰던 기본값이다
type Shots = { rules: readonly RecallRule[]; words: ChartWords }
const DEFAULT_SHOTS: Shots = { rules: rulesOf(INJECTION_DEFAULTS), words: CHART_WORDS_DEFAULT }
const EMPTY_HISTORY: RecallHistory = { from: null, readThrough: null, records: [] }

type Port = { postMessage(message: unknown): void }
type Piece = { range: PatientsRange; chart: string[][]; rx: string[][] }
type ViewKind = 'followup' | 'recall'
type Facts = { today: string; followup: FollowupRow[]; recall: RecallRow[]; lastVisits: LastVisitRow[] }
type Table = { tagNames: string[]; tags: Record<string, number[]> }
type Flight = { ticket: number; finish(message: RevisitWorkerMessage): void }

const rangeKey = (from: string, to: string) => `${from}|${to}`
const isDay = (x: unknown): x is string => typeof x === 'string' && isYmd(x)
const noop = () => {}

// 번호가 있는 오류는 그 번호, 나머지는 글(환자 값이 섞일 수 있다)을 버리고 기본 번호
const codeOf = (error: unknown, fallback = BAD_REPLY) => (error instanceof BridgeError ? error.code : fallback)

// 처방 묶음(화면이 서버에서 읽어 실어 보낸 id·이름·코드)은 글자 칸만 옮긴다. 배열이 아니면 못 읽은 것(null)
function readGroups(x: unknown): RevisitRxGroup[] | null {
  if (!Array.isArray(x)) return null
  return (x as unknown[]).flatMap((group): RevisitRxGroup[] => {
    if (!isRecord(group) || typeof group.id !== 'string' || typeof group.name !== 'string' || !Array.isArray(group.codes)) return []
    const codes: unknown[] = group.codes
    return codes.every((code): code is string => typeof code === 'string') ? [{ id: group.id, name: group.name, codes: [...codes] }] : []
  })
}

// 못 읽었거나 모양이 틀린 설정은 null: 기본값으로 바꾸면 다른 약을 쓰는 병원에 엉뚱한 꼬리표가 붙는다
function readShots(x: unknown): Shots | null {
  if (x === undefined) return DEFAULT_SHOTS
  const items = isRecord(x) && x.ok === true && Array.isArray(x.items) ? readInjections(injectionsPayload(x.items)) : null
  return items && { rules: rulesOf(items), words: wordsOf(items) }
}

// push 요청의 기간: 둘 다 없음(꼬리표만) 또는 둘 다 날짜이고 from ≤ to. 아니면 undefined
function readWindow(from: unknown, to: unknown): { from: string; to: string } | null | undefined {
  if (from === null && to === null) return null
  if (isDay(from) && isDay(to) && compareYmd(from, to) <= 0) return { from, to }
  return undefined
}

export function createHandler(deps: { post(message: unknown): void }) {
  const post = (message: RevisitWorkerMessage) => deps.post(message)
  const assembler = createAssembler()
  let port: Port | null = null

  // 환자 탭 저장의 정기 주사 기록(읽기만). 못 불러오면 기록 없이 계속한다
  let history: RecallHistory = EMPTY_HISTORY
  let storeEpoch = 0
  let storeLoad: Promise<void> = Promise.resolve()

  // 읽기 한 번(plan마다 새로). 그 전에 시작한 조각의 결과는 쓰지 않는다
  let cycle = 0
  let today: string | null = null
  let shots: Shots = DEFAULT_SHOTS
  let planned: Record<ViewKind, PatientsRange[]> | null = null
  let pieces: Record<ViewKind, Map<string, Piece>> = { followup: new Map(), recall: new Map() }
  let lastVisits: LastVisitRow[] | null = null
  // 이번 읽기에서 조각·lastvisit 하나라도 실패했다(반쪽 자료로 판정하지 않는다)
  let broken = false
  // 보기 모양 줄(count가 여러 번 와도 한 번만 만든다). 조각·기록이 바뀌면 버린다
  let facts: Facts | null = null
  // 마지막 tags로 만든 차트 → 꼬리표 표. push만 쓴다. tags가 실패하거나 새 읽기면 버린다
  let table: Table | null = null

  // 진행 중인 take. tags·count는 이것들이 끝난 뒤에 만든다
  const working = new Set<Promise<unknown>>()
  const track = (job: Promise<unknown>) => {
    const tracked: Promise<unknown> = job.catch(noop).finally(() => working.delete(tracked))
    working.add(tracked)
  }
  // tags·count·push는 받은 차례대로 하나씩 한다(push 답을 기다리는 동안 다음 것을 시작하지 않는다)
  let line: Promise<void> = Promise.resolve()
  const enqueue = (job: () => Promise<void> | void) => {
    line = line.then(job).catch(noop)
  }

  let flight: Flight | null = null
  let tickets = 0

  function takeInTime(id: string): Promise<AssembleResult> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        assembler.abort(id, BAD_REPLY)
        resolve({ ok: false, code: BAD_REPLY })
      }, TAKE_WAIT_MS)
      void assembler.take(id).then((result) => {
        clearTimeout(timer)
        resolve(result)
      })
    })
  }

  // ── 저장 읽기(정기 주사 기록) ─────────────────────────

  function onStored(m: Record<string, unknown>) {
    const asked = ++storeEpoch
    history = EMPTY_HISTORY
    facts = null
    // 스트림이 거절됐으면(id 없음) 기록 없이 계속한다
    if (typeof m.id !== 'string') {
      storeLoad = Promise.resolve()
      post({ type: 'stored', ok: true })
      return
    }
    storeLoad = takeInTime(m.id).then((result) => {
      if (asked !== storeEpoch) return // 새 stored가 앞섰다. 그쪽 답이 온다
      if (result.ok) {
        try {
          history = readStoreReply(result.json).recall
        } catch {
          history = EMPTY_HISTORY
        }
      }
      facts = null
      post({ type: 'stored', ok: true })
    })
    track(storeLoad)
  }

  // ── 읽기 ──────────────────────────────────────────────

  function startCycle() {
    cycle++
    today = null
    planned = null
    pieces = { followup: new Map(), recall: new Map() }
    lastVisits = null
    broken = false
    facts = null
    table = null
  }

  // 앞서 보낸 stored 읽기가 끝난 뒤 답한다(정기 주사 조각 범위가 저장 기록에 달렸다). 날짜나 정기 주사 설정이 틀리면 빈 계획이고 tags는 실패한다
  function onPlan(m: Record<string, unknown>) {
    startCycle()
    const asked = cycle
    const day = m.today
    const read = readShots(m.injections)
    void storeLoad.then(() => {
      if (asked !== cycle) return
      try {
        if (!isDay(day) || !read) throw new BridgeError(REJECTED)
        const followup = followupPlan(day)
        const recall = recallPlan(history, read.rules, day)
        today = day
        shots = read
        planned = { followup, recall }
        post({ type: 'plan', followup, recall })
      } catch {
        post({ type: 'plan', followup: [], recall: [] })
      }
    })
  }

  // 화면이 스트림을 연 뒤 보낸다. 스트림이 거절되면 화면은 id 없이 받은 번호를 알린다(번호 모양일 때만 믿는다)
  function take(m: Record<string, unknown>, type: 'piece' | 'lastvisit', valid: boolean, use: (json: unknown) => void) {
    const asked = cycle
    const fail = (code: string) => {
      if (asked === cycle) broken = true
      post({ type, ok: false, code })
    }
    if (!valid) return fail(REJECTED)
    const { id } = m
    if (typeof id !== 'string' || m.code !== undefined) return fail(isErrorCode(m.code) ? m.code : BAD_REPLY)
    track(
      takeInTime(id).then((result) => {
        if (!result.ok) return fail(result.code)
        if (asked !== cycle) return fail(BAD_REPLY)
        try {
          use(result.json)
          facts = null
          post({ type, ok: true })
        } catch (error) {
          fail(codeOf(error))
        }
      }),
    )
  }

  function onPiece(m: Record<string, unknown>) {
    const { kind, from, to } = m
    const viewKind: ViewKind | null = kind === 'followup' ? 'followup' : kind === 'injection' ? 'recall' : null
    const valid = viewKind !== null && isDay(from) && isDay(to)
    take(m, 'piece', valid, (json) => {
      const tables = readTargets(json, { kind: kind as 'followup' | 'injection', from: from as string, to: to as string })
      pieces[viewKind!].set(rangeKey(from as string, to as string), { range: { from: from as string, to: to as string }, ...tables })
    })
  }

  function onLastvisit(m: Record<string, unknown>) {
    const { from, to } = m
    take(m, 'lastvisit', isDay(from) && isDay(to), (json) => {
      lastVisits = readLastVisits(json, { from: from as string, to: to as string })
    })
  }

  // 그 종류의 조각을 계획 차례로. 하나라도 없으면 null(반쪽 자료를 쓰지 않는다)
  function piecesOf(kind: ViewKind): Piece[] | null {
    const ranges = planned?.[kind]
    if (!ranges) return null
    const found = ranges.map((r) => pieces[kind].get(rangeKey(r.from, r.to)))
    return found.every((piece): piece is Piece => piece !== undefined) ? found : null
  }

  // 환자 탭과 같은 보기 줄(F/U · 정기 주사)과 마지막 내원 줄. 계획한 날이 아니거나 하나라도 빠졌으면 E-REVISIT-TAGS
  function factsFor(day: unknown): Facts {
    if (!isDay(day) || day !== today || broken || !lastVisits) throw new BridgeError(TAGS_FAILED)
    if (facts) return facts
    const followupPieces = piecesOf('followup')
    const recallPieces = piecesOf('recall')
    if (!followupPieces || !recallPieces) throw new BridgeError(TAGS_FAILED)
    const followup = buildFollowup(followupPieces, Object.create(null), day, shots.words).rows
    const merged = mergeRecall(history, recallPieces, shots.rules, day)
    const recall = buildRecall(merged, shots.rules, Object.create(null), Object.create(null), day, 0).rows
    facts = { today: day, followup, recall, lastVisits }
    return facts
  }

  // ── 판정 ──────────────────────────────────────────────

  function onTags(m: Record<string, unknown>) {
    const asked = cycle
    table = null
    enqueue(async () => {
      await Promise.all([...working])
      try {
        if (asked !== cycle) throw new BridgeError(TAGS_FAILED)
        const groups = readGroups(m.groups)
        if (!groups || !Array.isArray(m.rules)) throw new BridgeError(TAGS_FAILED)
        const result = revisitTags({ ...factsFor(m.today), groups, rules: m.rules })
        const tags = Object.fromEntries(Object.entries(result.tags).filter(([chart]) => CHART_KEY.test(chart)))
        table = { tagNames: result.tagNames, tags }
        post({ type: 'tags', ok: true, counts: result.counts, charts: Object.keys(tags).length })
      } catch {
        table = null
        post({ type: 'tags', ok: false, code: TAGS_FAILED })
      }
    })
  }

  // 편집기 '맞는 분 n명'(AC-9708.6). 같은 보기 줄로 규칙 하나만 센다. push 표는 건드리지 않는다
  function onCount(m: Record<string, unknown>) {
    const asked = cycle
    enqueue(async () => {
      await Promise.all([...working])
      try {
        if (asked !== cycle) throw new BridgeError(TAGS_FAILED)
        const groups = readGroups(m.groups)
        if (!groups || !isRecord(m.rule)) throw new BridgeError(TAGS_FAILED)
        const n = countRule({ ...factsFor(m.today), groups, rule: m.rule as RevisitTagDraft })
        post({ type: 'count', ok: true, n })
      } catch {
        post({ type: 'count', ok: false, code: TAGS_FAILED })
      }
    })
  }

  // ── 넣기(도우미 revisit.push) ─────────────────────────

  // 포트로 보내고 sent → 조각 모으기 → readPushReply까지 기다린다. 답이 올 때까지 다음 push는 줄에서 기다린다
  function sendPush(m: Record<string, unknown>): Promise<void> {
    const window = readWindow(m.from, m.to)
    const run = RUNS.find((r) => r === m.run)
    if (!run || typeof m.dry !== 'boolean' || window === undefined) {
      post({ type: 'pushed', ok: false, code: REJECTED })
      return Promise.resolve()
    }
    if (!table) {
      post({ type: 'pushed', ok: false, code: TAGS_FAILED })
      return Promise.resolve()
    }
    if (!port) {
      post({ type: 'pushed', ok: false, code: DISCONNECTED })
      return Promise.resolve()
    }
    const payload = JSON.stringify({ v: 1, run, ...(window ?? {}), dry: m.dry, tagNames: table.tagNames, tags: table.tags })
    const ticket = ++tickets
    const target = port
    return new Promise<void>((resolve) => {
      flight = {
        ticket,
        finish(message) {
          if (flight?.ticket === ticket) flight = null
          post(message)
          resolve()
        },
      }
      try {
        target.postMessage({ type: 'send', ticket, cmd: PUSH_CMD, payload })
      } catch {
        flight.finish({ type: 'pushed', ok: false, code: DISCONNECTED })
      }
    })
  }

  function onSent(message: Record<string, unknown>) {
    const current = flight
    if (!current || message.ticket !== current.ticket) return
    flight = null
    if (message.ok !== true) {
      current.finish({ type: 'pushed', ok: false, code: isErrorCode(message.code) ? message.code : BAD_REPLY })
      return
    }
    if (typeof message.id !== 'string') {
      current.finish({ type: 'pushed', ok: false, code: BAD_REPLY })
      return
    }
    void takeInTime(message.id).then((result) => {
      if (!result.ok) return current.finish({ type: 'pushed', ok: false, code: result.code })
      const reply = readPushReply(result.json)
      current.finish(reply ? { type: 'pushed', ok: true, reply } : { type: 'pushed', ok: false, code: BAD_REPLY })
    })
  }

  function route(message: unknown) {
    if (!isRecord(message)) return
    switch (message.type) {
      case 'stored':
        return onStored(message)
      case 'plan':
        return onPlan(message)
      case 'piece':
        return onPiece(message)
      case 'lastvisit':
        return onLastvisit(message)
      case 'tags':
        return onTags(message)
      case 'count':
        return onCount(message)
      case 'push':
        return enqueue(() => sendPush(message))
    }
  }

  function routePort(message: unknown) {
    if (!isRecord(message)) return
    const { type, id } = message
    if (type === 'sent') return onSent(message)
    if (typeof id !== 'string') return
    if (type === 'chunk') {
      if (typeof message.seq === 'number' && typeof message.data === 'string') assembler.chunk(id, message.seq, message.data)
      else assembler.abort(id, BAD_REPLY)
    } else if (type === 'end') {
      if (typeof message.count === 'number' && typeof message.bytes === 'number' && typeof message.sha256 === 'string') {
        assembler.end(id, message.count, message.bytes, message.sha256)
      } else assembler.abort(id, BAD_REPLY)
    } else if (type === 'abort') {
      assembler.abort(id, isErrorCode(message.code) ? message.code : BAD_REPLY)
    }
  }

  return {
    onScreen(message: unknown): void {
      try {
        route(message)
      } catch {
        // 메시지 하나로 Worker가 멈추지 않는다. 오류 글에는 환자 값이 섞일 수 있어 어디에도 싣지 않는다
      }
    },

    onPort(message: unknown): void {
      try {
        routePort(message)
      } catch {
        // onScreen과 같다
      }
    },

    // 새 포트를 받으면 옛 포트의 답은 오지 않는다(통로를 닫으면 답이 사라진다). 줄이 멈추지 않게 실패로 친다
    setPort(next: Port): void {
      port = next
      const current = flight
      if (current) {
        flight = null
        current.finish({ type: 'pushed', ok: false, code: DISCONNECTED })
      }
    },
  }
}
