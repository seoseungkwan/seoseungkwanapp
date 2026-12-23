// ERP 화면에서 도는 채우기 프로그램(spec erp-tab REQ-11417 · 11418 · 11419, design.md 6-3). `npm run erp-fill:build`가
// helper/src/Precheck.Core/Erp/erp-fill.js 한 파일로 묶고, 도우미가 자기가 켠 창의 '화면과 떨어진 자리'(isolated world)에 넣는다.
//
// 도우미와의 약속
// - 묶은 글은 이름 하나 sskErpFillStart(job, signal)를 내놓는다. 도우미는 묶은 글 뒤에 이 한 줄을 붙여 넣는다:
//     sskErpFillStart(JSON.parse("…쪽지 JSON을 글자 값으로 싼 것…"), globalThis.sskErpFill)
// - job = 채울 숫자 쪽지(src/lib/erp/fillJob.ts FillJob). 여기서 readFillJob으로 다시 보고, 틀리면 아무것도 그리지 않는다
// - signal = 글자 하나를 받는 함수(도우미가 그 자리에만 만든 신호 통로 sskErpFill). 보내는 낱말은 셋뿐이다:
//     'running' 채우고 저장하기 시작 · 'idle' 멈춤 · 끝 · 화면 안 이동으로 그만둠 · 'drop' 닫음(쪽지를 지워 달라)
//   ERP 자동 마감(spec erp-auto design.md 8절)이 셋째 인자 {auto:true, skipConfirmed}를 주면 승인 없이 채우고, 끝나거나 멈추면
//   'report:{s, days, cells, skipped, failed, missed, why}' 하나 → 'drop'으로 끝난다(칸 값 · 병원 이름 · 화면 글 없음, 쪽지 하나는 이 문서에서 한 번만)
//   폰으로 채우기(spec phone-erp design.md 5절)가 거기에 steps:true를 더하면 그때만 두 가지가 더 있다:
//   · 날마다 'step:<몇째>:<모두>:<YYYY-MM-DD>:<scan|fill|save>' — scan은 살펴볼 날, fill은 그날 채우기 시작, save는 첫 저장 바로 앞
//   · 이 자리에 멈추는 문 globalThis.sskErpFillHalt() — 채우는 중이면 그날 두 저장까지 하고, 그 전이면 바로 report stopped로 끝난다. 끝난 뒤에는 아무 일도 없다
// - 새 화면마다 처음(document_start)에 넣어도 된다: 문서가 준비된 뒤 시작한다. 맨 위 창이고 주소가 ERP일 때만 돈다
//
// 흐름: 로그인 화면 · 다른 화면이면 안내만(주소로만 안다, 로그인 칸은 찾지도 읽지도 않음) → 마감일지 화면이면 저절로 살펴보기(scanRange) →
// 승인 안내 → 하루씩 채우고 두 저장(runRange) → 끝 · 멈춤. 살펴본 결과 · 남은 날은 이 화면 기억에만 두고 떠나면 잊는다(돌아오면 살펴보기부터)
import { ERP_URL, readFillJob, type FillJob } from '../../src/lib/erp/fillJob'
import { createDock, HOST_ID } from './dock'
import { blocker, dateLabels, draftNotice, journalGuard, readDate, readJournal, save as pressSave, setDate, todayOnly, waitLoaded } from './erpday'
import { fillAll, isEtcRow, locate, shortPlace, type Todo } from './fill'
import { runRange, scanRange, splitDays, type RangeDeps } from './range'
import type { Block, RangeAction, RunSummary, ScanSummary } from './rangeTypes'

export { AUTO_TEXT } from './rangeView'

/** 도우미에 알리는 세 낱말 */
export type Signal = 'running' | 'idle' | 'drop'

/**
 * ERP 자동 마감(spec erp-auto design.md 8절)이 넣은 쪽지. 승인 없이 채우고, 끝나거나 멈추면 report(`report:{…}`) 하나 → 'drop'으로 끝난다.
 * report는 sskErpFillStart가 같은 신호 통로로 보낸다
 */
export type AutoOptions = {
  skipConfirmed: boolean
  report: (text: string) => void
  /** 폰으로 채우기(steps:true)에만 있다: 걸음 한 줄 */
  step?: (text: string) => void
}

/** report:의 상태 */
export type ReportStatus = 'done' | 'failed' | 'blocked' | 'stopped' | 'login' | 'hospital' | 'elsewhere'
/** report:의 까닭: Block 여덟 · 저장 안 한 입력이 남음(draft) · 저장 못 한 까닭 셋 · 없음 */
export const REPORT_WHY = [
  'dialog',
  'todayOnly',
  'noSaveBar',
  'readOnly',
  'noSaveButton',
  'dateChanged',
  'cellsMissing',
  'unexpected',
  'draft',
  'load',
  'w1',
  'w2',
  'none',
] as const satisfies readonly (Block['kind'] | 'draft' | 'load' | 'w1' | 'w2' | 'none')[]
export type ReportWhy = (typeof REPORT_WHY)[number]
/** report: JSON. 칸 값 · 병원 이름 · 화면 글은 없다 */
export type Report = { s: ReportStatus; days: number; cells: number; skipped: number; failed: number; missed: number; why: ReportWhy }

/** 이 문서에서 이미 report를 보낸 쪽지 번호(쪽 안 기억, 저장소 아님) */
type UsedWindow = Window & { sskErpFillUsed?: string[]; sskErpFillHalt?: () => void }

/** 화면 안 이동을 보는 간격 */
export const WATCH_MS = 500
/** 마감일지 주소인데 화면이 이만큼 안 그려지면 [마감일지 열기]를 보인다 */
export const OPENING_MS = 10_000
/** auto: ERP가 따로 불러오는 기타 줄 이름을 기다리는 한도(spec erp-auto AC-17013.14) */
const ETC_WAIT_MS = 3_000

const CLOSING = new URL(ERP_URL)
const LOGIN_PATH = '/login'

const at = (win: Window, path: string) => win.location.pathname === path || win.location.pathname === `${path}/`

/**
 * 지금 화면: login 로그인 · closing 마감일지 · opening 마감일지 주소인데 아직 '마감 일자' 줄이 없음 · late opening이 오래감 · elsewhere 그 밖
 */
type Place = 'login' | 'closing' | 'opening' | 'late' | 'elsewhere'

/**
 * 채우기 한 번의 화면 기억. phase: scanning 살펴보는 중 · confirm 승인 기다림 · running 채우는 중 · paused 멈춤 · done 끝.
 * run이 있으면 [이어서 하기]는 남은 날부터, 없으면(살펴보다 멈춤) 다시 살펴본다
 */
type Flow = { phase: 'scanning' | 'confirm' | 'running' | 'paused' | 'done'; scan?: ScanSummary; run?: RunSummary; halt: boolean }

/**
 * 안내를 만들고 화면을 지킨다. stop()은 안내를 떼고 보기를 멈춘다(신호는 보내지 않음). open은 [마감일지 열기](시험이 바꿔 끼움).
 * halt()는 auto의 멈추기다: 채우는 중이면 지금 날의 두 저장까지 하고, 그 전이면 바로 stopped로 끝난다
 */
export function startPage(
  win: Window,
  job: FillJob,
  signal: (word: Signal) => void,
  options: { open?: () => void; auto?: AutoOptions } = {},
): { stop(): void; halt(): void } {
  const doc = win.document
  const auto = options.auto
  const open = options.open ?? (() => win.location.assign(ERP_URL))
  const days = splitDays(job.days)
  /** 날마다 넣을 칸(값이 있는 칸만). 값이 없는 칸은 여기서부터 없는 칸이다 */
  const plans = new Map<string, Todo[]>(
    job.days.map((day) => [day.date, job.cells.flatMap((where, i) => (day.values[i] === null ? [] : [{ where, value: day.values[i] }]))]),
  )
  const planOf = (date: string) => plans.get(date) ?? []

  const dock = createDock(doc, act)
  let place: Place | null = null
  /** 'opening'으로 있은 시간 */
  let openingFor = 0
  let flow: Flow | null = null
  /** 'running'을 알리고 아직 'idle'을 알리지 않았다 */
  let busy = false
  let ended = false
  /** auto: report를 보냈다 */
  let reported = false

  /** auto: report 하나 → drop. 이 쪽지는 이 문서에서 다시 돌지 않는다 */
  function finish(s: ReportStatus, run?: RunSummary, why?: ReportWhy) {
    if (!auto || reported || ended) return
    reported = true
    setBusy(false)
    const saved = new Set(run?.saved ?? [])
    const kept = run?.kept.length ?? 0
    const first = run?.failed[0]?.why
    const report: Report = {
      s,
      days: saved.size,
      cells: [...saved].reduce((n, date) => n + planOf(date).length, 0) - kept,
      skipped: run?.skipped.length ?? 0,
      failed: run?.failed.length ?? 0,
      missed: kept,
      why: why ?? (first === undefined ? 'none' : first === 'load' ? 'load' : first.startsWith('w1') ? 'w1' : 'w2'),
    }
    const used = win as UsedWindow
    used.sskErpFillUsed = [...(used.sskErpFillUsed ?? []), job.id]
    end()
    auto.report(`report:${JSON.stringify(report)}`)
    signal('drop')
  }

  /** 폰으로 채우기: 지금 걸음. date가 없으면(다 끝남) 보내지 않는다 */
  function step(i: number, of: number, date: string | undefined, name: 'scan' | 'fill' | 'save') {
    if (date !== undefined) auto?.step?.(`step:${i}:${of}:${date}:${name}`)
  }

  /** auto: 멈추기. 저장하다 만 날이 생기지 않게 채우는 중에는 표시만 하고, runRange가 다음 날짜를 바꾸기 전에 본다 */
  function halt() {
    if (!auto || ended) return
    if (flow?.phase === 'running') flow.halt = true
    else finish('stopped')
  }

  function setBusy(on: boolean) {
    if (on === busy) return
    busy = on
    if (on) signal('running')
    else signal('idle')
  }

  /** auto: 기타 줄 이름이 다 보일 때까지 잠깐 기다린다(ERP가 이름을 늦게 불러옴) */
  async function waitEtc(date: string) {
    const etc = planOf(date).filter(({ where }) => isEtcRow(where))
    const missing = () => etc.some(({ where }) => 'skip' in locate(doc, where))
    for (let waited = 0; waited < ETC_WAIT_MS && missing(); waited += 100) await new Promise((done) => setTimeout(done, 100))
  }

  /** 흐름이 쓰는 부품: erpday.ts 함수에 doc을 묶는다. 화면을 떠났거나 안내를 닫았으면 gone */
  function depsFor(f: Flow): RangeDeps {
    return {
      setDate: (date) => setDate(doc, date),
      waitLoaded: (date) => waitLoaded(doc, date),
      blocker: () => blocker(doc),
      draftNotice: () => draftNotice(doc),
      readJournal: () => readJournal(doc),
      dateIs: (date) => readDate(doc) === date,
      // 업무일지 1 칸은 waitLoaded가 둔 1 탭에서 찾는다
      missingCells: (date) =>
        planOf(date).flatMap(({ where }) => {
          const found = locate(doc, where)
          // auto: 기타 줄 이름은 의원이 정해 ERP에서 바뀔 수 있다. 그 줄 때문에 하루를 막지 않고 못 넣은 칸으로 센다
          if (auto && isEtcRow(where)) return []
          return 'skip' in found && found.skip === 'notFound' ? [shortPlace(where)] : []
        }),
      async fill(date) {
        if (auto) await waitEtc(date)
        const { skipped } = await fillAll(doc, planOf(date))
        return skipped.map(({ where, skip }) => ({ place: shortPlace(where), why: skip }))
      },
      save: (which) => pressSave(doc, which),
      gone: () => flow !== f || !at(win, CLOSING.pathname),
    }
  }

  /** 흐름이 '떠남'으로 끝났다. 보기(0.5초)가 떠난 것을 못 봤으면(그사이 돌아옴) 여기서 처음부터 다시 한다 */
  function lost(f: Flow) {
    if (flow !== f) return
    // auto: 끊기면 다시 살펴보지 않고 알린다
    if (auto) return finish('elsewhere')
    leave()
    watch()
  }

  /** 멈춤 안내. run이 없으면 살펴보다 멈춘 것(저장 0일) */
  function pause(f: Flow, block: Block, run?: RunSummary) {
    if (auto) return finish('blocked', run, block.kind)
    f.phase = 'paused'
    f.run = run
    const total = days.open.length
    const none: RunSummary = { from: days.from, to: days.to, total, saved: [], skipped: [], failed: [], kept: [], remaining: days.open }
    dock.show({ kind: 'blocked', block, run: run ?? none })
  }

  /** 살펴보기 → 승인 안내 · 멈춤 안내 */
  async function scanFlow(f: Flow) {
    const deps = depsFor(f)
    f.phase = 'scanning'
    const total = days.open.length
    const progress = (done: number) => {
      if (flow !== f) return
      dock.show({ kind: 'scanning', total, done, ...(auto ? { auto: true as const } : {}) })
      step(done + 1, total, days.open[done], 'scan')
    }
    progress(0)
    // 막 열린 화면은 지금 날을 불러오는 중일 수 있다: 다 그려진 뒤 시작하고, 오늘만 여는 계정이면 날마다 기다리지 않고 바로 알린다
    if (total > 0) {
      try {
        await waitLoaded(doc, null)
        if (deps.gone()) return lost(f)
        if (todayOnly(doc)) return pause(f, { kind: 'todayOnly' })
      } catch {
        return deps.gone() ? lost(f) : pause(f, { kind: 'unexpected' })
      }
    }
    const out = await scanRange(days, deps, progress)
    if ('gone' in out || flow !== f) return lost(f)
    if ('block' in out) return pause(f, out.block)
    f.scan = out.scan
    if (auto) return autoStart(f, out.scan)
    f.phase = 'confirm'
    dock.show({ kind: 'confirm', hospital: job.hospital, scan: out.scan })
  }

  /** auto: 승인 없이 곧바로 채운다. skipConfirmed면 살펴보기 때 확정인 날은 열지 않고 건너뛴 날로 센다 */
  function autoStart(f: Flow, scan: ScanSummary) {
    const confirmed = new Set(auto?.skipConfirmed ? scan.written.filter((w) => w.status === 'confirmed').map((w) => w.date) : [])
    const todo = scan.fill.filter((date) => !confirmed.has(date))
    const skipped = [
      ...scan.zero.map((date) => ({ date, why: 'zero' as const })),
      ...scan.empty.map((date) => ({ date, why: 'empty' as const })),
      ...[...confirmed].map((date) => ({ date, why: 'confirmed' as const })),
    ]
    void fillFlow(f, todo, { from: scan.from, to: scan.to, total: todo.length, saved: [], skipped, failed: [], kept: [], remaining: [...todo] })
  }

  /** 하루씩 채우고 저장 → 끝 · 멈춤 안내. prior = 앞 결과(처음이면 열지 않은 날을 건너뛴 날로 넣은 것) */
  async function fillFlow(f: Flow, rest: string[], prior: RunSummary) {
    f.phase = 'running'
    f.halt = false
    setBusy(true)
    const deps = depsFor(f)
    let day = ''
    const mark = (name: 'fill' | 'save') => step(rest.indexOf(day) + 1, rest.length, day, name)
    const out = await runRange(
      rest,
      {
        ...deps,
        save(which) {
          if (which === 'w1') mark('save')
          return deps.save(which)
        },
      },
      (saved, current) => {
        if (flow !== f) return
        dock.show({ kind: 'running', total: prior.total, saved, current, stopping: f.halt, ...(auto ? { auto: true as const } : {}) })
        day = current
        mark('fill')
      },
      () => f.halt,
      prior,
      auto ? { skipConfirmed: auto.skipConfirmed, ...(auto.step ? { guard: () => journalGuard(doc) } : {}) } : undefined,
    )
    if ('gone' in out || flow !== f) return lost(f)
    setBusy(false)
    if (auto) {
      if (out.outcome === 'blocked') return finish('blocked', out.run, out.block?.kind ?? 'unexpected')
      if (out.outcome === 'stopped') return finish('stopped', out.run)
      // 저장 안 한 입력이 남은 날은 채운 것도 확정된 것도 아니다(AC-17013.13)
      if (out.run.saved.length + out.run.failed.length === 0 && out.run.skipped.some((s) => s.why === 'draft')) return finish('blocked', out.run, 'draft')
      return finish(out.run.saved.length === 0 && out.run.failed.length > 0 ? 'failed' : 'done', out.run)
    }
    if (out.outcome === 'blocked' && out.block) return pause(f, out.block, out.run)
    f.run = out.run
    f.phase = out.outcome === 'stopped' ? 'paused' : 'done'
    dock.show({ kind: out.outcome === 'stopped' ? 'stopped' : 'end', run: out.run })
  }

  /** 안내 단추. 단계에 맞지 않는 동작(떨어진 단추 · 두 번 누름)은 무시한다 */
  function act(action: RangeAction) {
    const f = flow
    switch (action.kind) {
      case 'open':
        open()
        return
      case 'start': {
        if (f?.phase !== 'confirm' || !f.scan) return
        const { from, to, fill, zero, empty } = f.scan
        const skipped = [...zero.map((date) => ({ date, why: 'zero' as const })), ...empty.map((date) => ({ date, why: 'empty' as const }))]
        void fillFlow(f, fill, { from, to, total: fill.length, saved: [], skipped, failed: [], kept: [], remaining: [...fill] })
        return
      }
      case 'stop':
        // 멈춤 표시만: runRange가 다음 날짜를 바꾸기 전에 본다
        if (f?.phase === 'running') f.halt = true
        return
      case 'resume':
        if (f?.phase !== 'paused') return
        if (f.run) void fillFlow(f, f.run.remaining, f.run)
        else void scanFlow(f)
        return
      case 'close':
        // 채우는 중에는 닫기가 없다([멈추기]가 먼저)
        if (ended || f?.phase === 'running') return
        if (auto) return finish('stopped', f?.run)
        end()
        signal('drop')
        return
    }
  }

  /** 화면을 떠났다: 도는 흐름을 버리고 처음 모습으로 */
  function leave() {
    flow = null
    place = null
    dock.hide()
    setBusy(false)
  }

  function end() {
    ended = true
    flow = null
    win.clearInterval(timer)
    win.removeEventListener('pagehide', hide)
    dock.remove()
  }

  function placeNow(): Place {
    if (at(win, LOGIN_PATH)) return 'login'
    if (!at(win, CLOSING.pathname)) return 'elsewhere'
    // 한 번 열린 마감일지는 주소가 그대로인 동안 떠난 것으로 보지 않는다(ERP가 그날을 다시 그리는 사이 줄이 잠깐 없어질 수 있다)
    if (place === 'closing' || dateLabels(doc).length > 0) return 'closing'
    if (place !== 'opening' && place !== 'late') openingFor = 0
    return openingFor >= OPENING_MS ? 'late' : 'opening'
  }

  function watch() {
    if (ended) return
    dock.attach()
    const now = placeNow()
    if (now === 'opening') openingFor += WATCH_MS
    if (now === place) return
    if (auto && now !== 'opening' && now !== 'closing') return finish(now === 'login' ? 'login' : 'elsewhere')
    leave()
    place = now
    if (now === 'login') dock.show({ kind: 'login', hospital: job.hospital })
    else if (now === 'elsewhere' || now === 'late') dock.show({ kind: 'elsewhere' })
    else if (now === 'closing') {
      flow = { phase: 'scanning', halt: false }
      void scanFlow(flow)
    }
  }

  const timer = win.setInterval(watch, WATCH_MS)
  /** 떠날 때. auto면 도는 흐름이 있으면 다시 살펴보지 않고 알린다 */
  const hide = auto ? () => (flow ? finish('elsewhere') : undefined) : leave
  // 다른 사이트 · 새로고침으로 떠날 때. 뒤로 가기로 이 화면이 그대로 되살아나면 보기(0.5초)가 처음부터 다시 시작한다
  win.addEventListener('pagehide', hide)
  watch()
  return { stop: end, halt }
}

/** 도우미가 부르는 문(머리 글의 약속). 쪽지가 틀리거나 ERP 맨 위 창이 아니면 아무것도 하지 않는다.
 * 셋째 인자는 ERP 자동 마감 옵션 {auto:true, skipConfirmed}(spec erp-auto design.md 8절), 폰으로 채우기는 steps:true를 더한다. 시험은 셋째(옛 길) · 넷째 자리에 창을 준다 */
export function sskErpFillStart(raw: unknown, channel: unknown, third?: unknown, fourth?: Window): void {
  const given = isWindow(third) ? third : fourth
  const win = given ?? window
  if (win.top !== win || win.location.origin !== CLOSING.origin) return
  const job = readFillJob(raw)
  if (!job) return
  const options = isWindow(third) ? null : readAutoOptions(third)
  // 쪽지 하나는 한 번만: 이 문서에서 이미 report를 보낸 쪽지면 아무것도 하지 않는다
  if (options && (win as UsedWindow).sskErpFillUsed?.includes(job.id)) return
  const signal = (word: Signal) => {
    if (typeof channel !== 'function') return
    try {
      channel(word)
    } catch {
      // 도우미와 끊겼다: 알릴 곳이 없을 뿐 화면 일은 그대로 한다
    }
  }
  const line = (head: 'report:' | 'step:') => (text: string) => {
    if (typeof channel !== 'function' || !text.startsWith(head)) return
    try {
      channel(text)
    } catch {
      // 도우미와 끊겼다
    }
  }
  const auto: AutoOptions | undefined = options
    ? { skipConfirmed: options.skipConfirmed, report: line('report:'), ...(options.steps ? { step: line('step:') } : {}) }
    : undefined
  // 멈추는 문은 문서가 준비되기 전에도 받는다: 그때 부른 것은 기억했다가 시작하자마자 멈춘다
  let page: ReturnType<typeof startPage> | null = null
  let halted = false
  if (options?.steps) {
    ;(win as UsedWindow).sskErpFillHalt = () => {
      halted = true
      page?.halt()
    }
  }
  // 한 문서에 하나만: 이미 안내가 있으면 두지 않는다(둘이 함께 채우고 저장하지 않게). 새 쪽지는 도우미가 화면을 다시 열어 넣는다
  const begin = () => {
    if (win.document.getElementById(HOST_ID)) return
    page = startPage(win, job, signal, auto ? { auto } : {})
    if (halted) page.halt()
  }
  if (win.document.readyState === 'loading') win.addEventListener('DOMContentLoaded', begin, { once: true })
  else begin()
}

function isWindow(value: unknown): value is Window {
  return typeof value === 'object' && value !== null && 'document' in value && 'location' in value
}

/** {auto:true, skipConfirmed?, steps?}만 auto다. 그 밖(없음 · 다른 모양)은 사람 길 */
function readAutoOptions(value: unknown): { skipConfirmed: boolean; steps: boolean } | null {
  if (typeof value !== 'object' || value === null) return null
  const o = value as { auto?: unknown; skipConfirmed?: unknown; steps?: unknown }
  return o.auto === true ? { skipConfirmed: o.skipConfirmed === true, steps: o.steps === true } : null
}
