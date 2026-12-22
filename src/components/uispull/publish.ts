import { boardRow, keyRows, snapshotSig, wideRow } from '@/components/stats/snapshot/forSave'
import { snapshotJobs, type SnapshotJob } from '@/components/stats/snapshot/spans'
import { BOARD_ITEMS } from '@/components/stats/board/registry'
import { uisCover } from '@/components/stats/board/models/uisCaps'
import { boardPeriod } from '@/components/stats/board/periods'
import { rangeOf } from '@/components/stats/view'
import type { StayCodes } from '@/lib/analytics/board/stays'
import { addDays, compareYmd, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import { uisCapsOf, uisRxSums } from '@/lib/analytics/uisCaps'
import { dayRead, monthRead } from '@/lib/snapshot/keys'
import { uisBook } from '@/lib/uispull/book'
import type { RxGroupDef } from '@/types/analysis'
import type { DateRange } from '@/types/dates'
import type { PickSet } from '@/types/monthOnce'
import type { SnapshotRow, UisSavedCaps } from '@/types/snapshot'
import type { BitSectionsView, DoctorLines, StatsSunapGroups } from '@/types/stats'
import type { UisPlan } from '@/types/uisarang'
import type { UisCoverage, UisMergeReply } from '@/types/uisMerge'
import type { UisSpanRow } from '@/lib/storage/uisSpans'
import { requestBoard, requestSections, requestSplit, requestUisStore } from '@/workers/statsClient'
import { missesOf } from './pick'
import type { CardCount } from './PullContext'

// 불러온 자료를 서버에 올리기(spec uis-helper REQ-18110 · REQ-18111). 올리기 전용 통계 Worker 하나에 이 PC 자료를 넣어 합계만 받아 보낸다:
// 날 숫자 · 매출 · 처방량(saveUisPlan) → 새 엑셀(달마다) → 빠른 기간 저장본 → 고른 기간 저장본. 환자 줄은 Worker 밖으로 나오지 않는다.
// 덮지 못한 날이 하나라도 있는 기간은 올리지 않는다(적게 센 숫자를 다 센 것처럼 보이지 않게). 실패한 묶음만 [다시 올리기]로 다시 한다

export type PublishPart = 'days' | 'books' | 'quick' | 'span'
export const PUBLISH_PARTS: readonly PublishPart[] = ['days', 'books', 'quick', 'span']

export type PublishInputs = { rx: readonly RxGroupDef[]; sunap: StatsSunapGroups | null; picks: PickSet | null; lines: DoctorLines; stay: StayCodes }
export type PublishAsk = {
  /** 고른 기간 */
  span: DateRange
  today: string
  nowHm: string
  /** 새로 받은 날이 든 달 'YYYY-MM' */
  months: readonly string[]
  /** 이번에 못 받은 것의 이름(처방 이름 · 날짜). 이 PC에 저장해 둔 것이 있으면 그쪽을 쓴다 */
  misses: readonly string[]
  parts?: readonly PublishPart[]
  onStep?(step: 'book' | 'publish', done: number, total: number): void
}
export type PublishDeps = {
  makeWorker(): Worker
  /** 이 PC 자료 통로를 Worker에 준다. 도우미가 없으면 거짓 */
  attach(worker: Worker): boolean
  readInputs(): Promise<PublishInputs>
  savePlan(plan: UisPlan): Promise<{ failed: number[] }>
  saveSnapshots(rows: readonly SnapshotRow[]): Promise<unknown>
  saveSpans(rows: readonly UisSpanRow[]): Promise<unknown>
  saveBook(month: string, bytes: ArrayBuffer): Promise<unknown>
}
export type PublishEnd = { failed: PublishPart[]; cards: CardCount | null }

type Session = { ask: PublishAsk; deps: PublishDeps; worker: Worker; reply: UisMergeReply; inputs: PublishInputs; sig: string; lastDay: string }

const MISSES_MAX = 20
/** 2년치 줄의 달마다 신환 1명당 값(저장본 검사의 한도) */
const VALUE_MONTHS = 25
const inside = (day: string, { from, to }: DateRange) => compareYmd(from, day) <= 0 && compareYmd(day, to) <= 0

/** 그 기간의 모든 날을 받았나(쉰 날도 받은 날이다) */
export function coversAll(coverage: UisCoverage, span: DateRange): boolean {
  return eachDay(span).every((day) => coverage.kinds.daysum.some((held) => inside(day, held)))
}

/** 그 기간에 못 받은 것의 이름. 이 PC에 적어 둔 것이라 이번에 새로 받은 것이 없어도(이 기간 보기 · 밀린 엑셀) 남아 있다(AC-18109.3) */
function missesIn({ ask, reply }: Session, range: DateRange): readonly string[] {
  if (reply.gaps === undefined) return ask.misses
  const months = reply.gaps.filter(({ month }) => monthOf(range.from) <= month && month <= monthOf(range.to))
  return missesOf({ rx: months.flatMap(({ rx }) => rx), sheets: months.flatMap(({ sheets }) => sheets).filter(({ day }) => inside(day, range)) })
}

/** 통계 카드 수: 이 자료로 채울 수 있는 것과 의사랑 자료가 더 필요한 것 */
export function countCards(coverage: UisCoverage, span: DateRange, lastDay: string): CardCount {
  const { caps } = uisCapsOf({ coverage, range: span, lastDay, periodName: '이 기간' })
  const filled = BOARD_ITEMS.filter(({ id }) => uisCover(id, caps) === null).length
  return { all: BOARD_ITEMS.length, filled, need: BOARD_ITEMS.length - filled }
}

/** 이 PC의 모든 날 가운데 새로 받은 달의 것만. 여러 해가 쌓여도 날마다 다 다시 보내지 않게 한다. 덮은 기간은 그 달 안으로 자른다 */
function planIn(save: UisPlan, months: readonly string[]): UisPlan {
  const has = (day: string) => months.includes(monthOf(day))
  return {
    ...save,
    stats: save.stats.flatMap(({ files, covered, days }): UisPlan['stats'] => {
      if (covered === null) return days.some((row) => has(row.day)) ? [{ files, covered, days: days.filter((row) => has(row.day)) }] : []
      return months.flatMap((month) => {
        const { from, to } = monthRange(month)
        const cut = { from: compareYmd(from, covered.from) > 0 ? from : covered.from, to: compareYmd(to, covered.to) < 0 ? to : covered.to }
        return compareYmd(cut.from, cut.to) > 0 ? [] : [{ files, covered: cut, days: days.filter((row) => inside(row.day, cut)) }]
      })
    }),
    revenue: save.revenue.filter(({ row }) => has(row.date)),
    periods: save.periods.filter(({ from, to }) => has(from) || has(to)),
  }
}

/** 고른 기간 하나를 저장본 만드는 일 모양으로. 열쇠는 검사용 자리일 뿐 저장하지 않는다 */
function spanJob(span: DateRange, today: string): SnapshotJob {
  const { range, prev } = boardPeriod({ key: 'custom', ...span }, { today, savedAt: null })
  const stats = rangeOf(today, { kind: 'custom', unit: 'day', from: range.from, to: range.to }, false)
  const previous = prev ?? stats.previous
  return { key: 'q30d', range: stats, span: { from: range.from, to: range.to, prevFrom: previous.from, prevTo: previous.to } }
}

/** 2년치 줄(치료를 몇 번까지 받나 · 달마다 신환 1명당 값). 묻는 기간과 상관없이 asOf가 든 이어진 날 모두로 센 값이다 */
function wideOf({ reply, sig }: Session, sections: BitSectionsView, asOf: string): SnapshotRow | null {
  const held = reply.coverage.known?.find((range) => inside(asOf, range))
  if (held === undefined || sections.kind !== 'ready') return null
  return wideRow({ read: { from: held.from, to: asOf }, sig, sections: { ...sections, values: sections.values?.slice(-VALUE_MONTHS) } })
}

/** 기간 하나의 저장본 줄들. wide = 2년치 줄도 함께 */
async function rowsOf(session: Session, job: SnapshotJob, asOf: string, wide = false): Promise<SnapshotRow[]> {
  const { ask, worker, reply, inputs, sig, lastDay } = session
  const { from, to, prevFrom, prevTo } = job.span
  const previous = prevFrom === null || prevTo === null ? null : { from: prevFrom, to: prevTo }
  const sections = await requestSections(worker, { from, to, previous, sunap: inputs.sunap, lines: inputs.lines })
  const split = await requestSplit(worker, { from, to })
  // 의사랑은 이 PC 자료보다 앞부터 다닌 분의 첫 내원을 늘 모른다. 고칠 기록이 아니라서 '첫 내원을 못 찾은 환자'로 알리지 않는다
  const checks = { noChart: 0, duplicate: 0, ...reply.view?.checks, noFirst: 0 }
  const rows = keyRows({ job, asOf, sig, sections, split, checks, lines: inputs.lines })
  if (rows.length === 0) return []
  const totals = await requestBoard(worker, { from, to, previous, today: ask.today, appts: [], stay: inputs.stay })
  const { caps } = uisCapsOf({ coverage: reply.coverage, range: { from, to }, lastDay, periodName: '이 기간' })
  const uis: UisSavedCaps = { caps, asOf, misses: missesIn(session, { from, to }).slice(0, MISSES_MAX) }
  return [...rows, boardRow({ job, asOf, sig, totals, uis }), wide ? wideOf(session, sections, asOf) : null].filter((row) => row !== null)
}

/** 새 엑셀 한 달(합계만). 그 달에 진료한 날이 없으면 null */
async function bookOf(session: Session, month: string): Promise<ArrayBuffer | null> {
  const { ask, worker, reply, inputs } = session
  const whole = monthRange(month)
  const range = { from: whole.from, to: compareYmd(whole.to, ask.today) > 0 ? ask.today : whole.to }
  const days = reply.save.stats.flatMap((part) => part.days).filter((row) => inside(row.day, range))
  if (days.length === 0) return null
  const rx = uisRxSums(reply.rxPeriods, range, reply.coverage, ask.today)
  const sections = await requestSections(worker, { ...range, previous: null, sunap: inputs.sunap, lines: inputs.lines })
  const totals = await requestBoard(worker, { ...range, previous: null, today: ask.today, appts: [], stay: inputs.stay })
  const mix = sections.kind === 'ready' ? sections.mix.all : null
  const doctors = sections.kind === 'ready' && sections.doctors.kind === 'table' ? sections.doctors.rows : []
  const sex = totals?.patients?.all.sex?.all ?? null
  const gaps = [
    ...(coversAll(reply.coverage, range) ? [] : ['이 달에 아직 안 불러온 날이 있어요']),
    ...(rx === null ? ['처방별 합계는 안 불러온 날이 있어서 비웠어요'] : []),
    ...missesIn(session, range),
  ]
  return uisBook({
    month,
    made: `${ask.today} ${ask.nowHm}`,
    days: days.map(({ day, totals: count }) => ({ day, visits: count.patients, fresh: count.newPatients })),
    sales: reply.save.revenue
      .map(({ row }) => row)
      .filter((row) => inside(row.date, range))
      // 모르는 금액은 0이 아니라 빈칸이다(AC-18110.5)
      .map((row) => ({
        day: row.date,
        total: row.total,
        covered: row.insurer === null || row.copay === null ? null : row.insurer + row.copay,
        uncovered: row.noncovered,
        cash: row.cash,
        card: row.card,
      })),
    rx: rx ?? [],
    doctors: doctors.map((row) => ({ room: row.label, visits: row.visits, fresh: row.newPatients, amount: row.amount })),
    people: {
      ages: (mix?.age ?? []).map((row) => ({ label: row.label, count: row.people })),
      sexes: sex === null ? [] : [['여자', sex[0]], ['남자', sex[1]], ['모름', sex[2]]].map(([label, count]) => ({ label: label as string, count: count as number })),
      towns: (mix?.town ?? []).map((row) => ({ label: row.kind === 'rest' ? '그 밖' : row.label, count: row.people })),
    },
    gaps,
  })
}

/** 무엇이 실패해도 던지지 않는다. 실패한 묶음 이름과 카드 수만 준다 */
export async function publishUis(ask: PublishAsk, deps: PublishDeps): Promise<PublishEnd> {
  const parts = ask.parts ?? PUBLISH_PARTS
  const worker = deps.makeWorker()
  const failed = new Set<PublishPart>()
  let cards: CardCount | null = null
  try {
    if (!deps.attach(worker)) return { failed: [...parts], cards }
    const inputs = await deps.readInputs()
    const reply = await requestUisStore(worker, { span: null, today: ask.today, closeToday: false, groups: inputs.rx, sunap: inputs.sunap, monthOnce: { picks: inputs.picks } })
    const lastDay = addDays(ask.today, -1)
    const sig = snapshotSig(inputs.rx, inputs.sunap, inputs.lines, { view: inputs.stay.view, skip: inputs.stay.skip, on: false })
    const session: Session = { ask, deps, worker, reply, inputs, sig, lastDay }
    cards = countCards(reply.coverage, ask.span, lastDay)
    const jobs = parts.includes('quick') ? quickJobs(session) : []
    const books: Array<[month: string, bytes: ArrayBuffer]> = []
    // 한 묶음이 실패해도 다음 묶음은 한다
    const run = async (part: PublishPart, work: () => Promise<void>) => {
      if (!parts.includes(part)) return
      try {
        await work()
      } catch {
        failed.add(part)
      }
    }
    await run('books', async () => {
      for (const [i, month] of ask.months.entries()) {
        ask.onStep?.('book', i, ask.months.length)
        const bytes = await bookOf(session, month)
        if (bytes !== null) books.push([month, bytes])
      }
    })
    const total = 2 + books.length + jobs.length
    let done = 0
    const step = () => ask.onStep?.('publish', done++, total)
    await run('days', async () => {
      step()
      if ((await deps.savePlan(planIn(reply.save, ask.months))).failed.length > 0) throw new Error('days')
    })
    await run('books', async () => {
      for (const [month, bytes] of books) {
        step()
        await deps.saveBook(month, bytes)
      }
    })
    await run('quick', async () => {
      // 2년치 줄은 어제까지의 기간 가운데 첫째 것과 함께 한 번
      const first = jobs.find(({ asOf }) => asOf === lastDay)
      for (const one of jobs) {
        step()
        const rows = await rowsOf(session, one.job, one.asOf, one === first)
        if (rows.length > 0) await deps.saveSnapshots(rows)
      }
    })
    await run('span', async () => {
      step()
      if (!coversAll(reply.coverage, ask.span)) return
      const rows = await rowsOf(session, spanJob(ask.span, ask.today), ask.span.to)
      const saved = rows.map(({ part, asOf, sig: mark, body }) => ({ span: ask.span, part, asOf, sig: mark, body }) as UisSpanRow)
      if (saved.length > 0) await deps.saveSpans(saved)
    })
  } catch {
    return { failed: [...parts], cards }
  } finally {
    worker.terminate()
  }
  return { failed: PUBLISH_PARTS.filter((part) => failed.has(part)), cards }
}

/** 다시 올릴 빠른 기간: 모든 날을 받았고, 이번에 새로 받은 달이 (견줄 기간까지) 든 것. 날마다 바뀌는 최근 기간은 늘 */
function quickJobs({ ask, reply }: Session): Array<{ job: SnapshotJob; asOf: string }> {
  if (ask.months.length === 0) return []
  const { today, months } = ask
  const touched = ({ span }: SnapshotJob) =>
    months.some((month) => {
      const hit = (from: string | null, to: string | null) => from !== null && to !== null && monthOf(from) <= month && month <= monthOf(to)
      return hit(span.from, span.to) || hit(span.prevFrom, span.prevTo)
    })
  const all = [
    ...snapshotJobs(today, 'day').map((job) => ({ job, asOf: dayRead(today).to })),
    ...snapshotJobs(today, 'month')
      .filter(touched)
      .map((job) => ({ job, asOf: monthRead(today).to })),
  ]
  return all.filter(({ job }) => coversAll(reply.coverage, job.span))
}
