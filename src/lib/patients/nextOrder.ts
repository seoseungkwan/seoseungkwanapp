import { addDays, compareYmd, weekdayOf } from '@/lib/analytics/dates'
import type { ChartVisit, FuNext } from '@/types/patients'
import { aragan, COND_RE, dayAfter, fmtY, FU_RE, INJ_RE, INJECT_RE, NOT_INJ_RE, parseFU, ROUND_RE, visitKind } from './followup'

// 차트 전체에서 아직 남은 예정 고르기(specs/patients-keep-next) [환자 자료 구역].
// 원본(followup.ts)은 마지막 내원의 첫 지시 줄 하나만 봐서, 물리치료만 받고 간 날이 앞의 주사 · 진료 예정을 지웠다.
// 여기서는 온 날 모두 · 적힌 줄 모두를 본다. 적힌 예정은 없앨 까닭이 분명할 때만 없앤다:
//  ① 그 날짜이거나 지난 뒤에 오셨다  ② 같은 종류의 더 뒤 날짜를 새로 적었다
// 확실한 예정은 날짜로, 애매한 것은 '미정'으로 낸다.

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
  [/(?<![가-힣])일주\s*뒤/, 7],
  [/(?<![가-힣])이주\s*뒤/, 14],
  [/(?<![가-힣])삼주\s*뒤/, 21],
  [/(?:한\s*달|(?<!\d)1\s*(?:달|개월))\s*뒤/, 28],
]
const WEEK_AFTER_NEXT_RE = /다다음(?=\s*주)/
const NEXT_WEEK_RE = /내주(?=\s*[월화수목금토일](?:요일|\s|$))/ // '보내주세요'는 아니다
// '수술 2주뒤' · '다친 이틀뒤': 오늘이 아니라 지난 일에서 센 날짜. 날짜 말 바로 앞일 때만이다('내일 수술부위 드레싱'은 보통 지시)
const PAST_BEFORE_RE =
  /(?:수술|\bOP|다친|다쳐서?|다치고|수상|사고|s\/p\s.{0,40}?)\s{0,3}(?:후|받고|받은\s?지|하고|한\s?지|난\s?지)?\s{0,3}(?=(?:\d+|한|두|세|네)\s*(?:주|일|달|개월)|이틀|사흘|나흘|열흘|보름|일주)/i
const LIFE_RE = /부터|여행|출장|출국|귀국|이사|시험|휴가|입대|결혼|명절/ // 다시 오라는 말 없이 날짜만 있을 때
// 날짜는 못 읽어도 다시 온다는 말(원본 FU_RE 밖)
const NEXT_WORD_RE =
  /간격|예약|예정|매주|격주|매일\s*(?:주사|내원)|주\s*\d\s*회|(?<![A-Za-z\d])\d\s*(?:w|wks?|weeks?)(?![a-z])|\bRTC\b|(?:다음|담)\s*(?:주|달|번|내원|진료)|다음에\s*(?:주사|내원|또|오)|(?:이번\s*주|내주)\s*[월화수목금토일]|(?:\d|한|두|세|네)\s*(?:주|달|개월)\s*(?:뒤|후)|(?:이틀|사흘|나흘|열흘|보름)\s*(?:뒤|후)|(?:\d|한|두|세)\s*주\s*(?:마다|텀|있다|보자)|[달주]\s*에\s*한\s*번/i
const ONGOING_RE = /(?:전|후|뒤)\s*부터|\bago\b|\bonset\b/i // '3주전부터 통증'
const BARE_RE = /\bfu\b/i
const ARAGAN_OWN_DAYS = 5 // 이 안의 다른 예정(내일 드레싱)은 1주 뒤 2차주사와 따로다

const trimmed = (lines: readonly string[]) => lines.map((line) => String(line).trim()).filter(Boolean)
const isSure = (next: FuNext) => next.sortDate !== null && next.kind === '예정'
const isCond = (next: FuNext) => next.kind === '조건부'
const undecided = (evidence: string): FuNext => ({ dateStr: '미정', sortDate: null, kind: '예정', evidence })
const isInject = (line: string) => INJECT_RE.test(line) || (ROUND_RE.test(line) && !NOT_INJ_RE.test(line))
const tellsOrder = (line: string) => FU_RE.test(line) || INJECT_RE.test(line)
// 명단 날짜로 쓰기 어려운 날짜 줄(다른 확실한 줄이 있을 때만 뒤로 뺀다)
const isDoubtful = (line: string) => PAST_BEFORE_RE.test(line) || (LIFE_RE.test(line) && !tellsOrder(line))

function readLine(visitDate: string, line: string): FuNext | null {
  if (WEEK_AFTER_NEXT_RE.test(line)) {
    const week = dayAfter(visitDate, 7)
    const read = week && parseFU(week, [line.replace(WEEK_AFTER_NEXT_RE, '다음')])
    return read && read.sortDate ? { ...read, evidence: line } : null
  }
  const text = line.replace(NEXT_WEEK_RE, '다음주')
  const read = parseFU(visitDate, [text])
  return read.dateStr && read.evidence === text ? { ...read, evidence: line } : null // 아라간 회차(근거 글이 다르다)는 내원 전체로 따로 본다
}

function readSpoken(visitDate: string, line: string): FuNext | null {
  if (PAST_BEFORE_RE.test(line) || !tellsOrder(line)) return null
  const spoken = SPOKEN_DAYS.find(([re]) => re.test(line))
  const day = spoken && dayAfter(visitDate, spoken[1])
  return day ? { dateStr: fmtY(day), sortDate: day, kind: COND_RE.test(line) ? '조건부' : '예정', evidence: line } : null
}

// '금요일 2차' · '12월 20일 MBB': 다시 오라는 말 없이 날짜와 주사만 적은 줄
const DAY_HEAD_RE = /^(?:(?:이번|다음)\s*주\s*)?[월화수목금토일]요일|^\d{1,2}\s*월\s*\d{1,2}\s*일/
const LOOSE_DAY_RE = /[월화수목금토일]요일|^\d{1,2}일\s|^\d{1,2}\/\d{1,2}\s*(?:\d\s*차|주사)/ // '4/5 MBB'는 허리 마디일 수 있다
const HISTORY_RE = /지난|맞|했|시행|(?<!오)[전후]|부터|타병원|받|호전|재발|통증|아프|아파/
function readInjectDay(visitDate: string, line: string): FuNext | null {
  if (!isInject(line) || HISTORY_RE.test(line)) return null
  const head = DAY_HEAD_RE.test(line)
  if (!head && !LOOSE_DAY_RE.test(line)) return null
  const read = parseFU(visitDate, [`${line} f/u`])
  if (read.sortDate === null ? /^\d{1,2}\s*[/월]/.test(line) : read.sortDate <= visitDate) return null // 지난 날짜
  const sameWeekday = /^[월화수목금토일]요일/.test(line) && read.sortDate !== null && weekdayOf(read.sortDate) === weekdayOf(visitDate)
  return head && read.sortDate !== null && !sameWeekday ? { ...read, evidence: line } : undecided(line)
}

// 물리치료 말만 있는 예약 0 · F/U 1 · 주사 2
const THERAPY_RE = /(?<![A-Za-z])P\.?T(?![A-Za-z]|\/INR)|물리\s*치료|물치|견인|(?<!각)도수|충격파|ESWT|재활/i
const isTherapyOrder = (next: FuNext) => THERAPY_RE.test(next.evidence) && !INJECT_RE.test(next.evidence)
function rank(next: FuNext): 0 | 1 | 2 {
  if (isTherapyOrder(next) && !FU_RE.test(next.evidence)) return 0
  return visitKind({ next }) === '주사' ? 2 : 1
}

// 확실한 예정들(날짜 차례) → 날짜 있는 조건부 → 날짜 미정 하나
export function ordersOf(visit: Pick<ChartVisit, 'date' | 'lines'>): FuNext[] {
  const lines = trimmed(visit.lines)
  const written = lines.map((line) => readLine(visit.date, line)) // 원본이 읽는 줄
  const added = lines.map((line, i) => (written[i] ? null : (readSpoken(visit.date, line) ?? readInjectDay(visit.date, line))))
  const read = lines.map((_line, i) => written[i] ?? added[i]).filter((next) => next !== null)

  const dated = read.filter(isSure)
  const plain = dated.filter((next) => !isDoubtful(next.evidence))
  const sure = plain.length ? plain : dated
  const round = aragan(visit.date, lines)
  // 다음 회차를 직접 적었거나('금요일 2차'), 원본이 읽는 다른 날짜가 있으면 1주 뒤 2차주사를 보태지 않는다
  const replacesRound = (next: FuNext) =>
    (isInject(next.evidence) && ROUND_RE.test(next.evidence)) || (written.includes(next) && next.sortDate! >= addDays(visit.date, ARAGAN_OWN_DAYS))
  if (round && !sure.some(replacesRound)) sure.push(round)
  const byDay = new Map<string, FuNext>()
  for (const next of sure) {
    const same = byDay.get(next.sortDate!)
    if (!same || rank(next) > rank(same)) byDay.set(next.sortDate!, next)
  }
  const orders = [...byDay.values()].sort((a, b) => compareYmd(a.sortDate!, b.sortDate!))
  const hasSure = orders.length > 0
  const cond = read.find((next) => isCond(next) && next.sortDate !== null)
  if (cond) orders.push(cond)

  // '2주뒤 f/u' 옆의 '12/15 주사'처럼 같은 날을 또 적은 줄은 뺀다
  const told = read.find((next) => next.sortDate === null && !isCond(next) && !byDay.has(parseFU(visit.date, [`${next.evidence} f/u`]).sortDate ?? ''))
  if (told) return [...orders, told]
  const aside = plain.length ? lines.find((line) => PAST_BEFORE_RE.test(line) && tellsOrder(line)) : undefined // 날짜로 쓰지 않은 '수술 2주뒤 f/u'
  // 날짜 없이 앞날만 적은 줄. 확실한 날짜가 있으면 보태지 않고, 'dressing'처럼 오늘 한 일일 수 있는 말은 다른 지시가 없을 때만 쓴다
  const hint = hasSure ? undefined : lines.find((line) => NEXT_WORD_RE.test(line) && !COND_RE.test(line) && !ONGOING_RE.test(line))
  const unread = aside ?? hint
  if (unread) return [...orders, undecided(unread)]
  if (orders.length) return orders
  const open = read.find(isCond)
  if (open) return [open]
  const bare = lines.find((line) => FU_RE.test(line) || BARE_RE.test(line))
  return bare ? [undecided(bare)] : []
}

// ── 날마다 잇기 ───────────────────────────────────────────

const THERAPY_MAX = 20 // 빈칸 뺀 글자 수. 길면 진료를 다시 본 기록일 수 있다
const CARE_RE = /콘쥬란|프롤로|블럭|TFESI|수술|시술|제거|전원|의뢰|종결|종료/i
const EARLY_DAYS = 3 // 치료 예약보다 이만큼 안에 먼저 치료를 받았으면 그 치료였을 수 있다

const isCare = (line: string) => isInject(line) || INJ_RE.test(line.replace(/ESWT/gi, '')) || CARE_RE.test(line)
const monthDay = (ymd: string) => ymd.slice(5)
const dueOf = (order: OpenOrder) => order.due ?? order.next.sortDate
// 날짜가 있던 확실한 예정(먼저 다녀가 미정이 된 것도)
const isPlanned = (order: OpenOrder) => order.due !== undefined || isSure(order.next)
const byDue = (a: OpenOrder, b: OpenOrder) => compareYmd(dueOf(a) ?? '9', dueOf(b) ?? '9') // 날짜 없는 것은 뒤

// 예정일 전에 다녀갔고 새 날짜가 없다: 이미 받았는지 알 수 없어 사람이 보게 한다. 또 먼저 다녀가도 처음 적은 것 그대로다
function cameEarly(order: OpenOrder, visit: ChartVisit): OpenOrder {
  if (order.due !== undefined) return order
  const due = order.next.sortDate!
  return { visit, due, next: undecided(`${order.next.evidence} → ${monthDay(due)} 예정 · ${monthDay(visit.date)}에 먼저 오심`) }
}

// 'N월 초·중·말'이 시작하는 날. 다른 글이면 ''
const PART_DAY: Record<string, string> = { 초: '01', 중: '11', 말: '21' }
function monthPartStart(order: OpenOrder): string {
  const part = order.next.dateStr.match(/^(\d{1,2})월 ([초중말])$/)
  if (!part) return ''
  const month = part[1].padStart(2, '0')
  const year = Number(order.visit.date.slice(0, 4)) + (month < order.visit.date.slice(5, 7) ? 1 : 0)
  return `${year}-${month}-${PART_DAY[part[2]]}`
}

// 원본이 날짜는 못 읽어도 지시로 읽는 글: '추후 재내원' · '12월 말 f/u'
const isPutOff = ({ visit, next }: OpenOrder) => next.sortDate === null && !isCond(next) && parseFU(visit.date, [next.evidence]).sortDate === null && parseFU(visit.date, [next.evidence]).dateStr !== ''
// 'f/u' · 'dressing'뿐인 글. 오늘 한 일일 수 있어 앞 예정이 남아 있으면 보태지 않는다
const isBare = (order: OpenOrder) => order.next.sortDate === null && !isCond(order.next) && !isPutOff(order) && !NEXT_WORD_RE.test(order.next.evidence) && !isInject(order.next.evidence)

// 그날 글: 새 지시(fresh)와 나머지 글에서 본 것
function readDay(day: readonly ChartVisit[]) {
  const fresh = day.flatMap((visit) => ordersOf(visit).map((next): OpenOrder => ({ visit, next })))
  const used = new Set(fresh.map((order) => order.next.evidence))
  const rest = day.flatMap((visit) => trimmed(visit.lines)).filter((line) => !used.has(line))
  const treated = rest.some((line) => THERAPY_RE.test(line))
  const care = rest.some(isCare)
  const therapyOnly =
    fresh.every((order) => rank(order.next) === 0) && (treated || (fresh.length > 0 && !rest.length)) && !care && rest.join('').replace(/\s/g, '').length <= THERAPY_MAX
  return { fresh, treated, care, therapyOnly }
}

// 앞 예정 order를 새 날짜 next가 대신한다: 같거나 더 뒤이고 같은 종류. F/U는 주사 날짜로도, 주사는 그날 주사를 했으면 F/U 날짜로도 끝난다
function replaces(next: FuNext, order: OpenOrder, care: boolean): boolean {
  if (next.sortDate! < dueOf(order)!) return false
  const [was, now] = [rank(order.next), rank(next)]
  return was === 0 ? now === 0 : was === 1 ? now >= 1 : now === 2 || (now === 1 && care)
}

function nextOpen(open: readonly OpenOrder[], day: readonly ChartVisit[]): OpenOrder[] {
  const visit = day[0]
  const { fresh, treated, care, therapyOnly } = readDay(day)
  const left = open.filter((order) => (dueOf(order) ?? '9') > visit.date)
  if (!left.length) return fresh
  const met = open.some((order) => isPlanned(order) && dueOf(order)! <= visit.date) // 앞 예정 하나로 오셨다
  const sure = fresh.filter((order) => isSure(order.next))
  const doctor = fresh.filter((order) => rank(order.next) > 0)
  const newDate = doctor.some((order) => isSure(order.next))
  const newText = doctor.some((order) => order.next.sortDate === null && !isCond(order.next))
  const putOff = !newDate && doctor.some(isPutOff) // 날짜 대신 '추후 재내원'으로 바꿔 적었다
  const nearest = left.filter((order) => isPlanned(order) && rank(order.next) > 0).sort(byDue)[0]

  const kept = left.flatMap((order): OpenOrder[] => {
    const due = dueOf(order)
    if (isPlanned(order) && due !== null) {
      if (sure.some(({ next }) => replaces(next, order, care))) return []
      if (rank(order.next) === 0 || therapyOnly) {
        return [treated && isTherapyOrder(order.next) && due <= addDays(visit.date, EARLY_DAYS) ? cameEarly(order, visit) : order]
      }
      if (met || sure.some(({ next }) => next.sortDate === due)) return [order]
      if (putOff) return []
      return [newDate || order === nearest ? cameEarly(order, visit) : order]
    }
    if (therapyOnly) return rank(order.next) === 0 && fresh.length ? [] : [order]
    if (isCond(order.next)) return fresh.length || due === null ? [] : [order]
    const start = monthPartStart(order)
    if (start) return start <= visit.date || newText || sure.some(({ next }) => rank(next) > 0 && next.sortDate! >= start) ? [] : [order]
    return newDate || newText ? [] : [order]
  })
  return kept.some((order) => isPlanned(order) && rank(order.next) > 0) ? [...kept, ...fresh.filter((order) => !isBare(order))] : [...kept, ...fresh]
}

// 차트번호 → 남은 예정(날짜 차례, 미정은 뒤). visits는 prepareSchedule이 준 날짜 → 내원번호 차례. 같은 날 접수가 둘이면 합쳐서 본다
export function openOrders(visits: readonly ChartVisit[]): Map<string, OpenOrder[]> {
  const charts = new Map<string, ChartVisit[][]>()
  for (const visit of visits) {
    const days = charts.get(visit.chart) ?? []
    if (!days.length) charts.set(visit.chart, days)
    const last = days[days.length - 1]
    if (last && last[0].date === visit.date) last.push(visit)
    else days.push([visit])
  }
  const all = new Map<string, OpenOrder[]>()
  for (const [chart, days] of charts) {
    const orders = days.reduce(nextOpen, [] as OpenOrder[])
    all.set(chart, [...orders].sort((a, b) => Number(a.next.sortDate === null) - Number(b.next.sortDate === null) || byDue(a, b)))
  }
  return all
}

// 명단 줄은 예정 날짜마다 하나(같은 날은 확실한 것 → 주사 → F/U → 치료 예약, 같으면 나중에 적은 것), 날짜 미정은 환자마다 하나.
// 날짜 미정은 앞으로 남은 확실한 예정이 없을 때만 보이고, 먼저 다녀간 예정은 늘 보인다(그 예정 전에 확인해야 한다).
// 둘 다 원본 prepareSchedule의 latest와 같은 모양이라 scheduleRows · undecidedRows가 그대로 읽는다
type Picked = Record<string, ChartVisit>
export function pickOrders(visits: readonly ChartVisit[], today: string): { dated: Picked; undecided: Picked } {
  const picked: { dated: Picked; undecided: Picked } = { dated: Object.create(null), undecided: Object.create(null) }
  const weight = (next: FuNext) => (isCond(next) ? 0 : 3) + rank(next)
  for (const [chart, orders] of openOrders(visits)) {
    for (const { visit, next } of orders) {
      if (next.sortDate === null) continue
      const key = `${chart}|${next.sortDate}`
      if (!picked.dated[key] || weight(next) >= weight(picked.dated[key].next)) picked.dated[key] = { ...visit, next }
    }
    const ahead = orders.some(({ next }) => isSure(next) && next.sortDate! >= today)
    const unsure = orders.filter((order) => order.next.sortDate === null)
    const early = unsure.find((order) => order.due !== undefined)
    const shown = early ?? (ahead ? undefined : (unsure.findLast((order) => rank(order.next) > 0) ?? unsure[unsure.length - 1]))
    if (shown) picked.undecided[chart] = { ...shown.visit, next: shown.next }
  }
  return picked
}
