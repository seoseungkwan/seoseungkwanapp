import { BridgeError, isErrorCode, isRecord } from '@/lib/bridge/protocol'
import { buildLedger, closeLocal, dayTotals, ledgerDoctors, reopenLocal } from '@/lib/sunap/ledger'
import { ackShared, mergeShared, outboxCells, withUnsent, type ShareServer } from '@/lib/sunap/share'
import { SHARE_CELLS_MAX, type LedgerRow, type LedgerSettings, type SunapLocalDay, type SunapReply, type SunapShareCell } from '@/types/sunap'
import { createAssembler, type AssembleResult } from '../patients/assemble'
import type { SunapLedgerView, SunapOp, SunapPatch, SunapWorkerMessage } from './messages'
import {
  applyEdit,
  BAD_REPLY,
  isAsk,
  own,
  readLoad,
  readLocalDay,
  readMerge,
  readPatch,
  readReply,
  readShareCells,
  readStoreMonth,
  readStreamRef,
  REJECTED,
  withDay,
} from './read'

// 수납일지 장부 Worker 메시지(spec sunap-ilji design.md 'Worker 메시지', REQ-4904 · spec sunap-share REQ-1104) [환자 자료 구역].
// sunap.worker.ts가 잇기만 하고 시험은 이 함수를 바로 부른다.
// 화면으로 가는 것은 장부 보기(ledger)·마감 숫자(closed)·서버로 보낼 칸(outbox)·합친 수(merged)·오류 번호(error)뿐이다.
// outbox·merged에는 차트번호·칸 이름·고친 값·고정값·숫자만 싣는다(이름·시각·구분·처방코드·비트 금액·메모 없음, AC-1104.7).
// 조각 글자와 store.save 글자는 통로 포트로만 오간다(AC-4904.4).
// PC 저장은 한 번에 하나만 보내고, 됐다는 답(sent ok)이 온 뒤에만 메모리에 넣고 장부를 다시 보낸다. 실패하면 PC 저장도 메모리도 그 전 그대로다.
// 모든 일(edit·close·reopen·merge·share-done·share-all)은 한 줄에서 차례대로 한다. merge·share-done은 바뀌었을 때만 저장하고, share-all은 저장하지 않는다
// 지금 날이 아닐 때 온 share-done(서버가 받은 칸)은 메모리에 쥐었다가 그 날을 다시 불러올 때 뺀다(아래 lateAcks)

const STORE_FAILED = 'E-STORE-FAILED'
const DISCONNECTED = 'E-BRIDGE-DISCONNECTED'
// 포트의 end는 화면이 load를 보내기 전에 이미 떠났다. 이만큼 안 오면 오지 않는 것으로 친다
const TAKE_WAIT_MS = 60_000
// 받은 칸을 쥐어 둘 날 수(장부를 여는 날 수 LEDGER_DAYS와 같다). 넘으면 오래 쥔 날부터 버린다
const LATE_DAYS_MAX = 62
const YMD = /^\d{4}-\d{2}-\d{2}$/

type Port = { postMessage(message: unknown): void }
type Rec = Record<string, unknown>

// 불러온 날 하나. bit = 고친 칸 없는 장부 줄(비트 값, 차트번호 열쇠). month = 그 달 sunap 칸 전체(다른 날 값 포함, store.save가 칸째 바꾼다)
type Session = {
  epoch: number
  day: string
  month: string
  settings: LedgerSettings
  reply: SunapReply
  bit: Map<string, LedgerRow>
  stored: Rec
  local: SunapLocalDay
}
type Job =
  | { op: 'edit'; chart: string; patch: SunapPatch }
  | { op: 'close'; now: Date }
  | { op: 'reopen' }
  | { op: 'merge'; ask: number; server: ShareServer }
  // opened = 불러올 때 쥐어 둔 받은 칸을 빼는 일(저장 뒤·실패 뒤에도 그날 outbox를 보낸다)
  | { op: 'share-done'; day: string; cells: SunapShareCell[]; opened?: true }
  | { op: 'share-all'; ask: number }
type SaveJob = Exclude<Job, { op: 'share-all' }>
// 일 하나를 한 그날 새 값. taken·needFixed는 merge만(mergeShared 결과)
type Step = { local: SunapLocalDay; taken: number; needFixed: boolean }
type Flight = { ticket: number; job: SaveJob; epoch: number; step: Step; stored: Rec }

// 번호가 있는 오류는 그 번호, 나머지는 글(환자 값이 섞일 수 있다)을 버리고 기본 번호
const codeOf = (error: unknown, fallback = BAD_REPLY) => (error instanceof BridgeError ? error.code : fallback)

// 화면 훅의 약속 번호가 있는 일(merge·share-all)
const askOf = (job: Job): number | undefined => ('ask' in job ? job.ask : undefined)

export function createHandler(deps: { post(message: unknown): void }) {
  const post = (message: SunapWorkerMessage) => deps.post(message)
  const postError = (op: SunapOp, code: string, ask?: number) =>
    post(ask === undefined ? { type: 'error', op, code } : { type: 'error', op, code, ask })
  const failJob = (job: Job, code: string) => postError(job.op, code, askOf(job))
  const assembler = createAssembler()
  let port: Port | null = null

  // load마다 늘린다. 그 전 load의 답·그 전 날의 저장 답은 메모리에 넣지 않는다
  let epoch = 0
  let session: Session | null = null
  let queue: Job[] = []
  let flight: Flight | null = null
  let tickets = 0
  // 날 → (차트·칸 → 서버가 받은 칸). 그 날을 보고 있지 않을 때 온 share-done이다(날을 바꾼 사이·다시 불러오는 사이).
  // 여기서 버리면 그 칸이 PC 저장 unsent에 남아, 그날을 다시 열 때 옛 값을 또 보내 그 사이 다른 PC가 고친 나중 값을 덮는다.
  // 같은 칸은 나중 것이 이긴다(한 날 보내기는 한 번에 하나씩, 보낸 차례대로 온다). 메모리에만 둔다(Worker가 끝나면 사라진다)
  const lateAcks = new Map<string, Map<string, SunapShareCell>>()

  function keepLate(day: string, cells: readonly SunapShareCell[]) {
    const kept = lateAcks.get(day) ?? new Map<string, SunapShareCell>()
    for (const cell of cells) {
      const key = JSON.stringify([cell.chart, cell.field])
      if (kept.has(key) || kept.size < SHARE_CELLS_MAX) kept.set(key, cell)
    }
    lateAcks.delete(day)
    lateAcks.set(day, kept)
    for (const old of lateAcks.keys()) {
      if (lateAcks.size <= LATE_DAYS_MAX) break
      lateAcks.delete(old)
    }
  }

  function takeInTime(id: string): Promise<AssembleResult> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        // 모으던 글자를 지우고 늦은 조각·end를 받지 않는다
        assembler.abort(id, BAD_REPLY)
        resolve({ ok: false, code: BAD_REPLY })
      }, TAKE_WAIT_MS)
      void assembler.take(id).then((result) => {
        clearTimeout(timer)
        resolve(result)
      })
    })
  }

  // 처음·고침·마감·풀기 모두 여기서 보낸다: 원장님별 수도 고친 값(Block·물리치료)이 든 장부로 센다(spec sunap-doctors AC-5003.2)
  function postLedger(current: Session): SunapLedgerView {
    const ledger = buildLedger(current.reply, current.local, current.settings)
    const view: SunapLedgerView = { ...ledger, totals: dayTotals(ledger, current.settings.kinds), doctors: ledgerDoctors(ledger) }
    post({ type: 'ledger', ...view })
    return view
  }

  // 서버로 보낼 그날 칸(spec sunap-share AC-1104.1·1104.5). all = [저장]이 부른 모든 고친 칸, withFixed = 이 PC 고정값도 싣기
  function postOutbox(current: Session, ask: number | null, all: boolean, withFixed: boolean) {
    const { cells, held } = outboxCells(current.local, all)
    const { fixed, late } = current.local
    const shared = withFixed && fixed !== undefined ? { late: late ?? false, fixed: { ...fixed } } : null
    post({ type: 'outbox', ask, day: current.day, cells, fixed: shared, held })
  }

  // ── 불러오기(AC-4904.1) ───────────────────────────────

  function onLoad(m: Rec) {
    epoch++
    const asked = epoch
    session = null
    // 앞 날에 하려던 일은 보내지 않는다(그 날 장부를 이제 들고 있지 않다). merge·share-all은 ask를 실어 화면 약속을 푼다.
    // 받은 칸(share-done)은 그 날에 쥔다: 저장 답을 못 받았거나 줄에서 빠져도 그 날을 다시 불러올 때 뺀다(같은 칸을 두 번 빼도 그대로다)
    const dropped = queue
    queue = []
    if (flight?.job.op === 'share-done') keepLate(flight.job.day, flight.job.cells)
    for (const job of dropped) {
      if (job.op === 'share-done') keepLate(job.day, job.cells)
      failJob(job, REJECTED)
    }

    const refs = [readStreamRef(m.targets), readStreamRef(m.store)]
    // 표가 맞으면 나머지가 틀려도 그 답을 가져가 메모리에서 지운다
    const takes = refs.map((ref) =>
      ref && 'id' in ref ? takeInTime(ref.id) : Promise.resolve<AssembleResult>({ ok: false, code: ref?.code ?? REJECTED }),
    )
    const ask = readLoad(m)
    const [targets, store] = refs
    if (!ask || !targets || !store) return postError('load', REJECTED)

    void Promise.all(takes).then(([bit, saved]) => {
      if (asked !== epoch) return // 새 load가 앞섰다. 그쪽이 답한다
      if (!bit.ok) return postError('load', bit.code)
      if (!saved.ok) return postError('load', saved.code)
      try {
        const reply = readReply(bit.json, ask.day)
        const stored = readStoreMonth(saved.json, ask.month)
        const local = readLocalDay(own(stored, ask.day))
        const settings: LedgerSettings = { kinds: ask.kinds, blockDef: ask.blockDef, ptDef: ask.ptDef }
        const bitRows = buildLedger(reply, {}, settings).rows
        session = {
          epoch: asked,
          day: ask.day,
          month: ask.month,
          settings,
          reply,
          bit: new Map(bitRows.map((row) => [row.chart, row])),
          stored,
          local,
        }
        postLedger(session)
        // 이 날을 보고 있지 않을 때 서버가 받은 칸: unsent에서 빼 저장한 뒤 outbox를 보낸다(옛 값을 다시 보내지 않게)
        const late = [...(lateAcks.get(ask.day)?.values() ?? [])]
        if (late.length > 0 && ackShared(local, late) !== local) {
          queue.push({ op: 'share-done', day: ask.day, cells: late, opened: true })
          pump()
          return
        }
        lateAcks.delete(ask.day)
        // 장부 바로 뒤에 아직 서버가 받지 않은 칸(spec sunap-share AC-1104.2)
        postOutbox(session, null, false, false)
      } catch (error) {
        session = null
        postError('load', codeOf(error))
      }
    })
  }

  // ── 고치기·마감·풀기(AC-4904.2·4904.3): 저장 줄 ─────────

  function onEdit(m: Rec) {
    const patch = readPatch(m.patch)
    const { chart } = m
    if (!session || typeof chart !== 'string' || !session.bit.has(chart) || !patch) return postError('edit', REJECTED)
    queue.push({ op: 'edit', chart, patch })
    pump()
  }

  function onClose(m: Rec) {
    const { now } = m
    const at = typeof now === 'number' && Number.isFinite(now) ? new Date(now) : null
    if (!session || !at || Number.isNaN(at.getTime())) return postError('close', REJECTED)
    queue.push({ op: 'close', now: at })
    pump()
  }

  function onReopen() {
    if (!session) return postError('reopen', REJECTED)
    queue.push({ op: 'reopen' })
    pump()
  }

  // ── 함께 보기(spec sunap-share AC-1104.3~1104.5): 같은 저장 줄 ─────

  function onMerge(m: Rec) {
    const ask = isAsk(m.ask) ? m.ask : undefined
    const server = readMerge(m)
    // 받은 글은 어디에도 싣지 않는다. ask가 정수가 아니면 ask 없이
    if (ask === undefined || !session || m.day !== session.day || !server) return postError('merge', REJECTED, ask)
    queue.push({ op: 'merge', ask, server })
    pump()
  }

  function onShareDone(m: Rec) {
    const cells = readShareCells(m.cells)
    const { day } = m
    if (!session || day !== session.day) {
      // 지금 날이 아니면(다른 날·불러오는 중) 답하지 않고 쥔다: 그 날을 다시 불러올 때 PC 값을 읽은 바로 뒤에 뺀다
      if (cells && typeof day === 'string' && YMD.test(day)) keepLate(day, cells)
      return
    }
    if (!cells) return postError('share-done', REJECTED)
    queue.push({ op: 'share-done', day: session.day, cells })
    pump()
  }

  function onShareAll(m: Rec) {
    const ask = isAsk(m.ask) ? m.ask : undefined
    if (ask === undefined || !session) return postError('share-all', REJECTED, ask)
    queue.push({ op: 'share-all', ask })
    pump()
  }

  // 지금 PC 저장 위에 그 일을 한 그날 값. 받을 수 없으면 null(마감한 날 고치기)
  function nextStep(current: Session, job: SaveJob): Step | null {
    const plain = (local: SunapLocalDay): Step => ({ local, taken: 0, needFixed: false })
    switch (job.op) {
      case 'edit':
        if (current.local.closedAt !== undefined) return null
        // 바뀐 칸은 서버가 받을 때까지 unsent에 둔다(AC-1104.1)
        return plain(withUnsent(current.local, applyEdit(current.local, job.chart, job.patch, current.bit.get(job.chart)!), job.chart))
      case 'close':
        return plain(closeLocal(current.local, buildLedger(current.reply, current.local, current.settings), job.now))
      case 'reopen':
        return plain(reopenLocal(current.local))
      case 'merge': {
        const merged = mergeShared(current.local, job.server, current.bit)
        return { local: merged.local, taken: merged.taken, needFixed: merged.needFixed }
      }
      case 'share-done':
        return plain(ackShared(current.local, job.cells))
    }
  }

  // 일을 마친 뒤(저장 답이 왔거나 바뀐 것이 없어 저장하지 않았을 때) 화면에 보낸다
  function answer(current: Session, job: SaveJob, step: Step, saved: boolean) {
    if (job.op === 'share-done') {
      if (job.opened) lateAcks.delete(current.day)
      if (saved || job.opened) postOutbox(current, null, false, false)
      return
    }
    if (saved) {
      const view = postLedger(current)
      if (job.op === 'close') {
        post({ type: 'closed', day: current.day, totals: view.totals, late: view.late, fixed: { ...(current.local.fixed ?? {}) } })
      }
    }
    if (job.op === 'merge') post({ type: 'merged', ask: job.ask, day: current.day, taken: step.taken })
    postOutbox(current, null, false, step.needFixed)
  }

  function pump() {
    while (!flight && queue.length > 0) {
      const job = queue.shift()!
      const current = session
      if (!current) {
        failJob(job, REJECTED)
        continue
      }
      // 앞 일이 다 끝난 PC 값으로 저장 없이 답한다(AC-1104.5)
      if (job.op === 'share-all') {
        postOutbox(current, job.ask, true, true)
        continue
      }
      let step: Step | null = null
      try {
        step = nextStep(current, job)
      } catch {
        step = null
      }
      if (!step) {
        failJob(job, REJECTED)
        continue
      }
      // 합치기·받음은 바뀐 것이 없으면 저장하지 않는다(share 규칙은 그때 받은 값을 그대로 돌려준다)
      if ((job.op === 'merge' || job.op === 'share-done') && step.local === current.local) {
        try {
          answer(current, job, step, false)
        } catch {
          failJob(job, BAD_REPLY)
        }
        continue
      }
      const stored = withDay(current.stored, current.day, step.local)
      const ticket = ++tickets
      flight = { ticket, job, epoch: current.epoch, step, stored }
      try {
        if (!port) throw new BridgeError(DISCONNECTED)
        // store.save는 보낸 칸만 바꾼다: month와 그 달 sunap 전체만 보낸다(drafts·done·journal은 그대로)
        port.postMessage({ type: 'send', ticket, cmd: 'store.save', payload: JSON.stringify({ month: current.month, sunap: stored }) })
      } catch {
        settle(false, DISCONNECTED)
      }
    }
  }

  // 지금 나간 저장의 답
  function settle(ok: boolean, code: string) {
    const done = flight
    if (!done) return
    flight = null
    if (!ok) {
      failJob(done.job, code)
      // 불러올 때 받은 칸 빼기를 저장하지 못했다: 그날 outbox는 그래도 보낸다(쥔 칸은 남아 다음에 그날을 열 때 다시 뺀다)
      if (done.job.op === 'share-done' && done.job.opened && session?.epoch === done.epoch) postOutbox(session, null, false, false)
    } else if (session && session.epoch === done.epoch) {
      session = { ...session, local: done.step.local, stored: done.stored }
      try {
        answer(session, done.job, done.step, true)
      } catch {
        failJob(done.job, BAD_REPLY)
      }
    } else if (done.job.op === 'merge') {
      // 새 load가 앞섰다: 합친 값은 메모리에 넣지 않고 화면 약속만 푼다
      failJob(done.job, REJECTED)
    }
    pump()
  }

  function route(message: unknown) {
    if (!isRecord(message)) return
    switch (message.type) {
      case 'load':
        return onLoad(message)
      case 'edit':
        return onEdit(message)
      case 'close':
        return onClose(message)
      case 'reopen':
        return onReopen()
      case 'merge':
        return onMerge(message)
      case 'share-done':
        return onShareDone(message)
      case 'share-all':
        return onShareAll(message)
    }
  }

  function routePort(message: unknown) {
    if (!isRecord(message)) return
    const { type, id } = message
    if (type === 'sent') {
      if (flight && message.ticket === flight.ticket) settle(message.ok === true, isErrorCode(message.code) ? message.code : STORE_FAILED)
      return
    }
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

    // 새 포트를 받으면 옛 포트의 답은 오지 않는다. 줄이 멈추지 않게 지금 저장은 실패로 친다
    setPort(next: Port): void {
      port = next
      if (flight) settle(false, DISCONNECTED)
    },
  }
}
