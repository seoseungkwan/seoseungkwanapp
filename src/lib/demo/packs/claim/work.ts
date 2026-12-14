import { addDays, eachDay, monthOf } from '@/lib/analytics/dates'
import { createMemoEngine } from '@/lib/precheck/memo'
import type { LineHint, Visit } from '@/types/precheck'
import type { DemoVisit, DemoWorld, Row } from '../../types'
import { at, demoPhrases } from './clinic'
import { needsMemo } from './month'

// 청구메모를 어디까지 했나(specs/demo AC-14005.1): 날짜마다 올린 건수 · 사람이 완료로 바꾼 날 · 그 PC의 완료 표시와 고치던 메모.
// 오늘 치는 아직 손대지 않았고, 최근 사흘은 하던 중이고, 그 앞은 다 끝났다(두 날은 남은 것이 있는 채 사람이 완료로 바꿨다)

const COUNT_DAYS = 90
const OPEN_DAYS = 3

const HINT: Record<DemoVisit['notes'][number]['kind'], LineHint> = { subj: 'subj', exam: 'exam', img: 'exam', dx: 'dx', plan: 'plan' }
const toVisit = (w: DemoWorld, visit: DemoVisit): Visit => ({
  key: visit.key,
  chart: visit.chart,
  date: visit.date,
  month: monthOf(visit.date),
  name: w.patient(visit.chart)?.name ?? '',
  lines: visit.notes.map((note) => note.text),
  hints: visit.notes.map((note) => HINT[note.kind]),
  rx: visit.orders.map((order) => ({ code: order.code, name: order.name, qty: order.qty * order.days, benefit: order.covered, pay: order.covered ? '급여' : '비급여' })),
  dx: visit.dx.map((dx) => ({ c: dx.code, n: dx.name, m: dx.main, s: '', d: 'OS', t: visit.date })),
  memosInBit: [],
})

type Work = { counts: Row[]; closes: Row[]; pc: Row[] }

function make(w: DemoWorld): Work {
  const engine = createMemoEngine(demoPhrases(), {})
  const openFrom = addDays(w.today, -OPEN_DAYS)
  const days = eachDay({ from: addDays(w.today, -COUNT_DAYS), to: w.today })
    .map((date) => ({ date, visits: w.visitsOn(date) }))
    .filter((day) => day.visits.length > 0)
  const missing = (visit: DemoVisit) => needsMemo(visit) && visit.memo === null
  // 비트에 없는 메모가 남은 채 사람이 완료로 바꾼 두 날
  const closed = days.filter(({ date, visits }) => date < addDays(openFrom, -2) && visits.some(missing)).slice(-2)
  const closedOn = new Set(closed.map((day) => day.date))

  const months = new Map<string, { drafts: Record<string, string>; done: Record<string, string | boolean> }>()
  const pcOf = (date: string) => {
    const known = months.get(monthOf(date)) ?? { drafts: {}, done: {} }
    months.set(monthOf(date), known)
    return known
  }
  const counts: Row[] = []
  let waiting = 0
  for (const { date, visits } of days) {
    if (date === w.today) continue // 오늘 것은 아직 불러오지 않았다
    const need = visits.filter(needsMemo)
    let entered = 0
    let skipped = 0
    for (const visit of need) {
      if (date < openFrom) {
        if (closedOn.has(date) && missing(visit)) continue
        pcOf(date).done[visit.key] = true
        entered++
        continue
      }
      const ours = engine.fullText(toVisit(w, visit))
      if (visit.memo === ours) entered++
      else if (visit.memo !== null) skipped++
      else if (!/\[[^\]]*확인\]/.test(ours)) {
        // 아직 비트에 없는 사람: 셋에 하나는 완료로 표시해 뒀고, 한 사람은 글을 고치던 중이다
        waiting++
        if (waiting % 3 === 1) {
          pcOf(date).done[visit.key] = ours
          entered++
        } else if (waiting === 2) pcOf(date).drafts[visit.key] = `${ours}\n시술 후 특이 소견 없음.`
      }
    }
    counts.push({ visit_date: date, visits: visits.length, need_memo: need.length, entered, needs_check: 0, skipped, updated_at: at(date, 19, 8) })
  }
  return {
    counts,
    closes: closed.map(({ date }) => ({ visit_date: date, closed_at: at(addDays(date, 1), 9, 12) })),
    pc: [...months].map(([month, { drafts, done }]) => ({ month, drafts, done, journal: {} })),
  }
}

export function workTables(w: DemoWorld): Record<string, Row[]> {
  let known: Work | null = null
  const work = () => (known ??= make(w))
  return {
    get claim_day_counts() {
      return work().counts
    },
    get claim_day_closes() {
      return work().closes
    },
    get pc_work() {
      return work().pc
    },
  }
}
