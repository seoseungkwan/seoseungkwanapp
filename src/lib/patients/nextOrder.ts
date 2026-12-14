import { addDays, compareYmd } from '@/lib/analytics/dates'
import type { ChartVisit, FuNext } from '@/types/patients'
import { aragan, dayAfter, fmtY, FU_RE, INJ_RE, INJECT_RE, NOT_INJ_RE, parseFU, ROUND_RE } from './followup'

// 차트 전체에서 아직 남은 예정 고르기(specs/patients-keep-next) [환자 자료 구역].
// 원본(followup.ts)은 마지막 내원의 첫 지시 줄 하나만 봐서, 물리치료만 받고 간 날이 앞의 주사 · 진료 예정을 지웠다.
// 여기서는 온 날 모두 · 적힌 줄 모두를 본다. 확실한 예정은 날짜로, 애매한 것은 '미정'으로 내고 조용히 빼지 않는다.

// due: 예정일 전에 먼저 다녀가 '미정'이 된 지시의 원래 예정일
export type OpenOrder = { visit: ChartVisit; next: FuNext; due?: string }

// ── 한 내원의 지시 ────────────────────────────────────────

// 숫자 없이 적는 날 수. 한 달은 4주(같은 요일): 30일만 읽는 명단에서 달력 한 달이면 예정 전날에 안 보이는 달이 생긴다
const SPOKEN_DAYS: readonly (readonly [RegExp, number])[] = [
  [/(?<!열)이틀\s*뒤/, 2],
  [/(?<!열)사흘\s*뒤/, 3],
  [/(?<!열)나흘\s*뒤/, 4],
  [/열흘\s*뒤/, 10],
  [/보름\s*뒤/, 15],
  [/(?:한\s*달|(?<!\d)1\s*(?:달|개월))\s*뒤/, 28],
]
const WEEK_AFTER_NEXT_RE = /다다음(?=\s*주)/
// '수술 한달뒤 f/u' · '다친 이틀뒤부터'는 다음 예정이 아니라 지난 일일 수 있다
const PAST_RE = /수술|시술|\bOP\b|s\/p|다친|다쳐|수상|사고|골절|부터|이후/i
// 날짜는 못 읽어도 다시 온다는 말(원본 FU_RE 밖)
const NEXT_WORD_RE =
  /\bfu\b|간격|예약|예정|매주|격주|매일|주\s*\d\s*회|\d\s*(?:wks?|weeks?)(?![a-z])|(?:다음|담)\s*(?:주|달|번|내원|진료)|(?:\d|한|두|세|네)\s*(?:주|달|개월)\s*(?:뒤|후)|(?:이틀|사흘|나흘|열흘|보름)\s*(?:뒤|후)/i
const ARAGAN_OWN_DAYS = 5 // 이 안의 다른 예정(내일 드레싱)은 1주 뒤 2차주사와 따로다

const trimmed = (lines: readonly string[]) => lines.map((line) => String(line).trim()).filter(Boolean)
const isSure = (next: FuNext) => next.sortDate !== null && next.kind === '예정'
const undecided = (evidence: string): FuNext => ({ dateStr: '미정', sortDate: null, kind: '예정', evidence })

function readLine(visitDate: string, line: string): FuNext | null {
  if (WEEK_AFTER_NEXT_RE.test(line)) {
    const week = dayAfter(visitDate, 7)
    const read = week && parseFU(week, [line.replace(WEEK_AFTER_NEXT_RE, '다음')])
    return read && read.sortDate ? { ...read, evidence: line } : null
  }
  const read = parseFU(visitDate, [line])
  return read.dateStr && read.evidence === line ? read : null // 아라간 회차(근거 글이 다르다)는 내원 전체로 따로 본다
}

function readSpoken(visitDate: string, line: string): FuNext | null {
  if (PAST_RE.test(line) || !(FU_RE.test(line) || INJECT_RE.test(line))) return null
  const spoken = SPOKEN_DAYS.find(([re]) => re.test(line))
  const day = spoken && dayAfter(visitDate, spoken[1])
  return day ? { dateStr: fmtY(day), sortDate: day, kind: '예정', evidence: line } : null
}

// 확실한 예정이 있으면 그것들(날짜 차례, 같은 날은 하나), 없으면 첫 조건부 · 미정, 그것도 없으면 다시 온다는 말이 든 줄
export function ordersOf(visit: Pick<ChartVisit, 'date' | 'lines'>): FuNext[] {
  const lines = trimmed(visit.lines)
  const read = lines.map((line) => readLine(visit.date, line) ?? readSpoken(visit.date, line)).filter((next) => next !== null)
  const dated = read.filter(isSure)
  const plain = dated.filter((next) => !PAST_RE.test(next.evidence))
  const sure = plain.length ? plain : dated.slice(0, 1)
  const round = aragan(visit.date, lines)
  if (round && sure.every((next) => next.sortDate! < addDays(visit.date, ARAGAN_OWN_DAYS))) sure.push(round)
  if (sure.length) {
    const byDay = new Map<string, FuNext>()
    for (const next of sure) if (!byDay.has(next.sortDate!)) byDay.set(next.sortDate!, next)
    return [...byDay.values()].sort((a, b) => compareYmd(a.sortDate!, b.sortDate!))
  }
  if (read.length) return [read[0]]
  const unread = lines.find((line) => FU_RE.test(line) || (NEXT_WORD_RE.test(line) && !PAST_RE.test(line)))
  return unread ? [undecided(unread)] : []
}

// ── 내원 잇기 ────────────────────────────────────────────

const THERAPY_RE = /(?<![A-Za-z])P\.?T(?![A-Za-z]|\/INR)|물리\s*치료|물치|견인|(?<!각)도수|충격파|ESWT|재활/i
const THERAPY_MAX = 20 // 빈칸 뺀 글자 수. 길면 진료를 다시 본 기록일 수 있다
const CARE_RE = /콘쥬란|프롤로|블럭|TFESI|수술|시술|제거|전원|의뢰|종결|종료/i
const EARLY_DAYS = 3 // 치료 예약보다 이만큼 안에 먼저 치료를 받았으면 그 치료였을 수 있다

const isCare = (line: string) =>
  INJECT_RE.test(line) || INJ_RE.test(line.replace(/ESWT/gi, '')) || CARE_RE.test(line) || (ROUND_RE.test(line) && !NOT_INJ_RE.test(line))

// 지시가 없는 내원만 넘긴다
function isTherapyOnly(visit: ChartVisit): boolean {
  const lines = trimmed(visit.lines)
  return lines.join('').replace(/\s/g, '').length <= THERAPY_MAX && lines.some((line) => THERAPY_RE.test(line)) && !lines.some(isCare)
}

const isTherapyOrder = (next: FuNext) => THERAPY_RE.test(next.evidence) && !INJECT_RE.test(next.evidence)
const monthDay = (ymd: string) => ymd.slice(5)

const dueOf = (order: OpenOrder) => order.due ?? order.next.sortDate
// 날짜가 있던 확실한 예정(먼저 다녀가 미정이 된 것도)
const isPlanned = (order: OpenOrder) => order.due !== undefined || isSure(order.next)
const byDue = (a: OpenOrder, b: OpenOrder) => compareYmd(dueOf(a) ?? '', dueOf(b) ?? '')

// 예정일 전에 다녀갔고 새 날짜가 없다: 이미 받았는지 알 수 없어 사람이 보게 한다. 또 먼저 다녀가도 처음 적은 것 그대로다
function cameEarly(order: OpenOrder, visit: ChartVisit): OpenOrder {
  if (order.due !== undefined) return order
  const due = order.next.sortDate!
  return { visit, due, next: undecided(`${order.next.evidence} → ${monthDay(due)} 예정 · ${monthDay(visit.date)}에 먼저 오심`) }
}

function nextOpen(open: readonly OpenOrder[], visit: ChartVisit): OpenOrder[] {
  const orders = ordersOf(visit).map((next): OpenOrder => ({ visit, next }))
  const left = open.filter((order) => (dueOf(order) ?? '9') > visit.date)
  const planned = left.filter(isPlanned).sort(byDue)
  const met = open.some((order) => isPlanned(order) && dueOf(order)! <= visit.date) // 앞 예정 하나로 오셨다

  if (orders.some(({ next }) => isSure(next))) {
    if (orders.every(({ next }) => isTherapyOrder(next) && !FU_RE.test(next.evidence))) return [...planned, ...orders]
    const last = orders[orders.length - 1].next.sortDate!
    return met ? [...orders, ...planned.filter((order) => dueOf(order)! > last)] : orders
  }
  if (!orders.length && isTherapyOnly(visit)) {
    return left.map((order) =>
      isSure(order.next) && isTherapyOrder(order.next) && order.next.sortDate! <= addDays(visit.date, EARLY_DAYS) ? cameEarly(order, visit) : order,
    )
  }
  if (!planned.length) return orders
  if (met) return planned
  const decided = orders.some(({ next }) => next.sortDate !== null || parseFU(visit.date, [next.evidence]).dateStr !== '') // 새 조건부 · 추후 지시
  return decided ? orders : [cameEarly(planned[0], visit), ...planned.slice(1)]
}

// 차트번호 → 남은 예정(날짜 차례, 미정은 뒤). visits는 prepareSchedule이 준 날짜 → 내원번호 차례
export function openOrders(visits: readonly ChartVisit[]): Map<string, OpenOrder[]> {
  const all = new Map<string, OpenOrder[]>()
  for (const visit of visits) all.set(visit.chart, nextOpen(all.get(visit.chart) ?? [], visit))
  for (const orders of all.values()) {
    orders.sort((a, b) => Number(a.next.sortDate === null) - Number(b.next.sortDate === null) || byDue(a, b))
  }
  return all
}

// 환자마다 보일 지시: 오늘 이후 가장 가까운 확실한 예정 → 조건부 → 지난 예정. 날짜가 없으면 미정.
// 먼저 다녀가 미정이 된 지시는 뒤에 다른 예정이 있어도 따로 보인다(그 예정 전에 확인해야 한다).
// 둘 다 원본 prepareSchedule의 latest와 같은 모양이라 scheduleRows · undecidedRows가 그대로 읽는다
type Picked = Record<string /* 차트번호 */, ChartVisit>
export function pickOrders(visits: readonly ChartVisit[], today: string): { dated: Picked; undecided: Picked } {
  const picked: { dated: Picked; undecided: Picked } = { dated: Object.create(null), undecided: Object.create(null) }
  for (const [chart, orders] of openOrders(visits)) {
    const dated = orders.filter(({ next }) => next.sortDate !== null)
    const ahead = dated.filter(({ next }) => next.sortDate! >= today)
    const shown = ahead.find(({ next }) => isSure(next)) ?? ahead[0] ?? dated[0]
    const unsure = orders.find((order) => order.next.sortDate === null && (!shown || order.due !== undefined))
    if (shown) picked.dated[chart] = { ...shown.visit, next: shown.next }
    if (unsure) picked.undecided[chart] = { ...unsure.visit, next: unsure.next }
  }
  return picked
}
