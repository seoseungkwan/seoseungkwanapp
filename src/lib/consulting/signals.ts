import { groupKey } from '@/components/stats/treatmentView'
import { addDays, addMonths, compareYmd, diffDays, eachDay, monthOf, monthRange, weekdayOf, weekStartOf } from '@/lib/analytics/dates'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import { goalPace } from '@/lib/analytics/goalPace'
import { HOLIDAYS } from '@/lib/analytics/holidays'
import type { ClinicInput, DayRow, Health, HealthStatus, Signal, SignalKind, SignalLevel } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import { monthlyCost } from './forecast'
import { oneText, wonShort } from './metrics'
import { expectedOpen, isOpenRow, sumOf, type Sum } from './period'

// 이상 신호와 의원 상태(spec consulting REQ-13207, design.md §7).
// 마지막으로 다 끝난 4주(월~일)를 그 앞 4주와 하루 평균으로 견준다. 표본이 적거나 평소에도 그만큼 흔들리는 값이면 신호로 보지 않는다.
// won은 한 달로 친 '줄어든(또는 더 드는) 금액' 추정이고 늘 0 이상이다

const DAYS28 = 28
const MIN_OPEN = 10
const Z = 1.64 // 우연이라면 스무 번에 한 번쯤 나오는 크기
const MONTH_DAYS = 30.4

const holidays: ReadonlySet<string> = new Set(HOLIDAYS)
const md = (day: string) => `${Number(day.slice(5, 7))}.${Number(day.slice(8, 10))}`
const span = ({ from, to }: DateRange) => `${md(from)}~${md(to)}`
const monthName = (month: string) => `${Number(month.slice(5, 7))}월`
const pct = (n: number) => `${oneText(Math.abs(n))}%`
const back = ({ from, to }: DateRange, n: number): DateRange => ({ from: addDays(from, -n), to: addDays(to, -n) })
const monthly = (sum: Sum, days = DAYS28) => (sum.openDays / days) * MONTH_DAYS // 한 달로 친 문 연 날

// ── 질문과 제안(치료나 재방문을 늘리라는 말은 쓰지 않는다) ───────────

const TALK: Record<SignalKind, { ask: string; tip: string }> = {
  revenue: { ask: '지난 한 달 사이 진료 방식이나 진료 시간에서 달라진 것이 있었나요?', tip: '정밀분석의 ‘왜 달라졌나요’에서 날 수 · 신환 · 재진 · 진료비 가운데 무엇이 가장 큰지 먼저 봐요' },
  visits: { ask: '요즘 대기나 예약에서 환자분들이 불편해하시는 점이 있었나요?', tip: '요일과 시간대별 접수를 보고 비어 있는 시간과 몰리는 시간을 나눠 봐요' },
  freshStreak: { ask: '최근에 광고나 검색 노출, 주변 의원에서 달라진 점이 있을까요?', tip: '신환이 어디에서 알고 오는지 접수 때 적고, 네이버 정보와 진료 시간 안내가 맞는지 확인해요' },
  fee: { ask: '진료비가 낮은 진료가 늘었거나 쉬고 있는 장비 · 치료가 있을까요?', tip: '급여와 비급여 나눔, 치료별 건수를 같은 기간끼리 견줘 어디서 달라졌는지 확인해요' },
  revisit: { ask: '처음 오신 분들께 다음에 언제 다시 보면 되는지 어떻게 안내하고 계신가요?', tip: '경과를 봐야 하는 분에게 다음에 볼 날을 안내하고 있는지, 접수대 안내가 빠지지 않는지 확인해요' },
  doctorRevisit: { ask: '최근 보신 환자분들의 상태나 진료 시간이 전과 달라졌나요?', tip: '숫자만으로 판단하지 말고 환자 구성(나이 · 보험 · 증상)이 달라졌는지 먼저 같은 조건으로 견줘 봐요' },
  labor: { ask: '새로 뽑았거나 초과근무가 많았던 달인가요?', tip: '시간대별 환자 수와 근무 인원을 겹쳐 보고 몰리는 시간으로 근무를 옮길 수 있는지 봐요' },
  cancel: { ask: '취소하실 때 환자분들이 가장 많이 말씀하시는 까닭은 무엇인가요?', tip: '예약 하루 전 안내와 취소 자리 채우기를 하고 있는지 확인해요' },
  noshow: { ask: '오지 않으신 분께 연락을 드리고 있나요?', tip: '예약 안내가 나가는지, 예약을 너무 먼 날로 잡고 있지 않은지 확인해요' },
  rsv: { ask: '진료 뒤 접수대에서 다음에 볼 날을 안내하는 순서가 바뀌었나요?', tip: '경과를 봐야 한다고 하신 분이 접수대에서 안내를 받고 가는지 흐름을 함께 봐요' },
  days: { ask: '쉬신 날이 미리 정해진 휴진이었나요?', tip: '휴진 안내와 대신 진료할 분을 미리 정할 수 있는지 이야기해요' },
  treatment: { ask: '그 치료를 맡은 분이나 장비에 변화가 있었나요?', tip: '담당자 근무, 장비 고장, 재료가 떨어진 적이 있는지부터 확인해요' },
  goal: { ask: '이번 달 목표가 지금 상황에 맞는다고 보시나요?', tip: '목표를 다시 정할지, 남은 날에 할 일을 정할지 함께 정해요' },
  breakeven: { ask: '다음 달에 줄일 수 있거나 미룰 수 있는 지출이 있을까요?', tip: '고정비부터 하나씩 적어 보고 시뮬레이터에서 바꿔 봐요' },
  stale: { ask: '비트 컴퓨터가 켜져 있고 웹앱이 열리나요?', tip: '비트 컴퓨터에서 웹앱을 한 번 열면 숫자가 다시 올라와요' },
}

// ── 견주는 도구 ───────────────────────────────────────────

type Windows = { recent: DateRange; prior: DateRange }

/** 숫자가 다 들어온 마지막 주에서 끝나는 최근 4주와 그 앞 4주. 8주 안에 없으면 null */
function windowsOf(input: ClinicInput): Windows | null {
  const { lastDay } = input.series
  if (lastDay === null) return null
  let sunday = addDays(weekStartOf(input.today), -1)
  for (let i = 0; i < 8; i++, sunday = addDays(sunday, -7)) {
    const late = eachDay({ from: addDays(sunday, -6), to: sunday }).some((d) => d > lastDay && expectedOpen(d, input.facts))
    if (late) continue
    const recent = { from: addDays(sunday, -(DAYS28 - 1)), to: sunday }
    return { recent, prior: back(recent, DAYS28) }
  }
  return null
}

const rowsOf = (input: ClinicInput, { from, to }: DateRange) => input.series.days.filter((r) => r.day >= from && r.day <= to && isOpenRow(r))

/** 요일 차이를 뺀 하루 흔들림에 견준 차이의 크기. 흔들림이 전혀 없으면 무한대 */
function swing(a: readonly DayRow[], b: readonly DayRow[], key: 'visits' | 'fresh' | 'revenue'): number {
  let squares = 0
  let free = 0
  const mean = (rows: readonly DayRow[]) => rows.reduce((s, r) => s + (r[key] ?? 0), 0) / Math.max(1, rows.length)
  for (const rows of [a, b]) {
    for (let weekday = 1; weekday <= 7; weekday++) {
      const mine = rows.filter((r) => weekdayOf(r.day) === weekday && r[key] !== null)
      if (mine.length === 0) continue
      const m = mean(mine)
      squares += mine.reduce((s, r) => s + ((r[key] ?? 0) - m) ** 2, 0)
      free += mine.length - 1
    }
  }
  const gap = Math.abs(mean(a) - mean(b))
  if (gap === 0) return 0
  const error = Math.sqrt((squares / Math.max(1, free)) * (1 / Math.max(1, a.length) + 1 / Math.max(1, b.length)))
  return error === 0 ? Infinity : gap / error
}

/** 두 비율의 차이가 우연보다 큰가 */
function ratioZ(hitA: number, nA: number, hitB: number, nB: number): number {
  const p = (hitA + hitB) / (nA + nB)
  const error = Math.sqrt(p * (1 - p) * (1 / nA + 1 / nB))
  const gap = Math.abs(hitA / nA - hitB / nB)
  return gap === 0 ? 0 : error === 0 ? Infinity : gap / error
}

const levelOf = (value: number, watch: number, danger: number): SignalLevel | null => (value <= danger ? 'danger' : value <= watch ? 'watch' : null)
const rate = (now: number, before: number) => ((now - before) / before) * 100

type Draft = Omit<Signal, 'id' | 'seasonal' | 'ask' | 'tip' | 'subject'> & { subject?: string; seasonalDrop?: boolean }
type Found = { signals: Signal[]; notes: string[] }

/** 작년 이맘때도 비슷했으면 한 단계 낮춘다(위험 → 주의, 주의 → 신호에서 빼고 참고 글로) */
function push(out: Found, draft: Draft): void {
  const { subject, seasonalDrop = false, ...rest } = draft
  if (seasonalDrop && rest.level === 'watch') {
    out.notes.push(`${rest.title} — 작년 이맘때도 줄었어요`)
    return
  }
  out.signals.push({
    ...rest,
    id: subject ? `${rest.kind}:${subject}` : rest.kind,
    level: seasonalDrop ? 'watch' : rest.level,
    detail: seasonalDrop ? `${rest.detail} 작년 이맘때도 줄었어요.` : rest.detail,
    subject: subject ?? null,
    seasonal: seasonalDrop,
    won: rest.won === null ? null : Math.max(0, Math.trunc(rest.won)),
    ...TALK[rest.kind],
  })
}

// ── 4주 신호: 매출 · 내원 · 신환 연속 · 진료비 · 날 수 ───────────────

function fourWeeks(input: ClinicInput, { recent, prior }: Windows, out: Found): void {
  const sum = (range: DateRange) => sumOf(input.series, range, input.facts, input.today)
  const [now, before] = [sum(recent), sum(prior)]
  const [last, lastBefore] = [sum(back(recent, 364)), sum(back(prior, 364))]
  const enough = now.openDays >= MIN_OPEN && before.openDays >= MIN_OPEN
  const yearEnough = last.openDays >= MIN_OPEN && lastBefore.openDays >= MIN_OPEN
  const rows = { now: rowsOf(input, recent), before: rowsOf(input, prior) }
  const avg = (s: Sum, key: 'revenue' | 'visits') => {
    const days = key === 'revenue' ? s.revenueDays : s.visitDays
    return s[key] === null || days === 0 ? null : (s[key] ?? 0) / days
  }
  const change = (a: Sum, b: Sum, key: 'revenue' | 'visits') => {
    const [x, y] = [avg(a, key), avg(b, key)]
    return x === null || !y ? null : rate(x, y)
  }
  const perVisit = now.pair.visits > 0 ? now.pair.revenue / now.pair.visits : null
  const money = enough ? change(now, before, 'revenue') : null
  const people = enough ? change(now, before, 'visits') : null
  const yearDrop = (key: 'revenue' | 'visits', watch: number) => yearEnough && (change(last, lastBefore, key) ?? 0) <= watch

  if (money !== null && people !== null && people >= 2 && money <= -2 && swing(rows.now, rows.before, 'revenue') >= 1.28) {
    const level = levelOf(money, -2, -8)
    if (level)
      push(out, {
        kind: 'fee', level, title: '내원은 늘었는데 매출이 줄었어요', since: recent.from,
        detail: `하루 평균 내원은 ${pct(people)} 늘고 매출은 ${pct(money)} 줄었어요.`,
        evidence: [
          { label: `최근 4주(${span(recent)})`, value: `하루 ${oneText(avg(now, 'visits') ?? 0)}명 · ${wonShort(avg(now, 'revenue') ?? 0)}` },
          { label: `그 앞 4주(${span(prior)})`, value: `하루 ${oneText(avg(before, 'visits') ?? 0)}명 · ${wonShort(avg(before, 'revenue') ?? 0)}` },
        ],
        rule: '최근 4주 내원이 2% 넘게 늘고 매출이 2% 넘게 줄면 주의, 매출이 8% 넘게 줄면 위험이에요',
        won: ((avg(before, 'revenue') ?? 0) - (avg(now, 'revenue') ?? 0)) * monthly(now),
      })
  } else if (money !== null && swing(rows.now, rows.before, 'revenue') >= Z) {
    const level = levelOf(money, -8, -15)
    if (level)
      push(out, {
        kind: 'revenue', level, title: '하루 평균 매출이 줄었어요', since: recent.from,
        detail: `문 연 날 하루 평균 매출이 그 앞 4주보다 ${pct(money)} 줄었어요.`,
        evidence: [
          { label: `최근 4주(${span(recent)})`, value: `하루 ${wonShort(avg(now, 'revenue') ?? 0)} · 문 연 날 ${now.revenueDays}일` },
          { label: `그 앞 4주(${span(prior)})`, value: `하루 ${wonShort(avg(before, 'revenue') ?? 0)} · 문 연 날 ${before.revenueDays}일` },
        ],
        rule: '최근 4주 하루 평균이 그 앞 4주보다 8% 넘게 줄면 주의, 15% 넘게 줄면 위험이에요',
        won: ((avg(before, 'revenue') ?? 0) - (avg(now, 'revenue') ?? 0)) * monthly(now),
        seasonalDrop: yearDrop('revenue', -8),
      })
  }

  if (people !== null && swing(rows.now, rows.before, 'visits') >= Z) {
    const level = levelOf(people, -6, -12)
    if (level)
      push(out, {
        kind: 'visits', level, title: '하루 평균 내원이 줄었어요', since: recent.from,
        detail: `문 연 날 하루 평균 내원이 그 앞 4주보다 ${pct(people)} 줄었어요.`,
        evidence: [
          { label: `최근 4주(${span(recent)})`, value: `하루 ${oneText(avg(now, 'visits') ?? 0)}명` },
          { label: `그 앞 4주(${span(prior)})`, value: `하루 ${oneText(avg(before, 'visits') ?? 0)}명` },
        ],
        rule: '최근 4주 하루 평균이 그 앞 4주보다 6% 넘게 줄면 주의, 12% 넘게 줄면 위험이에요',
        won: perVisit === null ? null : ((avg(before, 'visits') ?? 0) - (avg(now, 'visits') ?? 0)) * perVisit * monthly(now),
        seasonalDrop: yearDrop('visits', -6),
      })
  }

  freshStreak(input, recent, perVisit, monthly(now), out)

  // 문 연 날: 쉰 공휴일 수의 차이를 뺀다(공휴일에 열었으면 이미 문 연 날이다). 숫자가 빠진 날이 있으면 쉰 날인지 알 수 없어 보지 않는다
  const shut = (range: DateRange, opened: readonly DayRow[]) => eachDay(range).filter((d) => holidays.has(d) && input.facts?.hours[weekdayOf(d) - 1] != null && !opened.some((r) => r.day === d)).length
  const fewer = before.openDays + shut(prior, rows.before) - (now.openDays + shut(recent, rows.now))
  if (now.openDays > 0 && before.openDays > 0 && now.missing === 0 && before.missing === 0 && fewer >= 2)
    push(out, {
      kind: 'days', level: fewer >= 4 ? 'danger' : 'watch', title: '문 연 날이 줄었어요', since: recent.from,
      detail: `공휴일 차이를 빼고도 그 앞 4주보다 ${fewer}일 덜 열었어요.`,
      evidence: [
        { label: `최근 4주(${span(recent)})`, value: `${now.openDays}일` },
        { label: `그 앞 4주(${span(prior)})`, value: `${before.openDays}일` },
      ],
      rule: '공휴일 차이를 뺀 문 연 날이 2일 넘게 줄면 주의, 4일 넘게 줄면 위험이에요',
      won: avg(before, 'revenue') === null ? null : fewer * (avg(before, 'revenue') ?? 0),
    })

  appointments(input, recent, perVisit, out)
  nextBooking(now, before, { recent, prior }, out)
}

function freshStreak(input: ClinicInput, recent: DateRange, perVisit: number | null, openPerMonth: number, out: Found): void {
  const weeksOf = (range: DateRange) =>
    [0, 1, 2, 3].map((i) => {
      const week = { from: addDays(range.from, i * 7), to: addDays(range.from, i * 7 + 6) }
      const sum = sumOf(input.series, week, input.facts, input.today)
      return { week, days: sum.freshDays, total: sum.fresh ?? 0, average: sum.freshDays >= 3 ? (sum.fresh ?? 0) / sum.freshDays : null }
    })
  type Weeks = ReturnType<typeof weeksOf>
  const falls = (weeks: Weeks) => weeks.every((w, i) => w.average !== null && (i === 0 || w.average < (weeks[i - 1].average ?? 0)))
  const weeks = weeksOf(recent)
  const [first, last] = [weeks[0], weeks[3]]
  if (!falls(weeks) || first.total < 10 || !first.average || last.average === null) return
  const drop = rate(last.average, first.average)
  const noise = (first.total - (last.average * first.days)) / Math.sqrt(first.total + last.total)
  const level = levelOf(drop, -15, -30)
  if (!level || noise < 1) return
  push(out, {
    kind: 'freshStreak', level, title: '신환이 3주 이어 줄었어요', since: weeks[1].week.from,
    detail: `하루 평균 신환이 ${oneText(first.average)}명에서 ${oneText(last.average)}명으로 주마다 내려갔어요.`,
    evidence: weeks.map((w) => ({ label: span(w.week), value: `하루 ${oneText(w.average ?? 0)}명` })),
    rule: '주마다 하루 평균 신환이 3주 이어 내려가고 합쳐 15% 넘게 줄면 주의, 30% 넘게 줄면 위험이에요(문 연 날이 3일 넘는 주만)',
    won: perVisit === null ? null : (first.average - last.average) * perVisit * openPerMonth,
    seasonalDrop: falls(weeksOf(back(recent, 364))),
  })
}

// ── 예약: 종류마다 취소 · 안 옴(최근 4주와 그 앞 8주) ─────────────────

function appointments(input: ClinicInput, recent: DateRange, perVisit: number | null, out: Found): void {
  const before = { from: addDays(recent.from, -2 * DAYS28), to: addDays(recent.from, -1) }
  const [a, b] = [recent, before].map((range) => sumOf(input.series, range, input.facts, input.today).kinds)
  for (const now of a) {
    const was = b.find((k) => k.id === now.id)
    if (!was || now.n < 20 || was.n < 20) continue
    for (const [kind, key, word] of [['cancel', 'cancel', '취소가'], ['noshow', 'noshow', '안 온 예약이']] as const) {
      const [p, q] = [(now[key] / now.n) * 100, (was[key] / was.n) * 100]
      if (p - q < 5 || ratioZ(now[key], now.n, was[key], was.n) < Z) continue
      push(out, {
        kind, subject: now.name, level: p - q >= 10 ? 'danger' : 'watch', title: `${now.name} ${kind === 'cancel' ? '예약 ' : ''}${word} 늘었어요`, since: recent.from,
        detail: `예약 100건 가운데 ${oneText(q)}건이던 것이 ${oneText(p)}건이 됐어요.`,
        evidence: [
          { label: `최근 4주(${span(recent)})`, value: `${now.n}건 중 ${now[key]}건` },
          { label: `그 앞 8주(${span(before)})`, value: `${was.n}건 중 ${was[key]}건` },
        ],
        rule: '최근 4주 비율이 그 앞 8주보다 5%p 넘게 오르면 주의, 10%p 넘게 오르면 위험이에요(각 20건 이상)',
        won: perVisit === null ? null : ((p - q) / 100) * now.n * perVisit * (MONTH_DAYS / DAYS28),
      })
    }
  }
}

function nextBooking(now: Sum, before: Sum, { recent, prior }: Windows, out: Found): void {
  const [a, b] = [now.sunap, before.sunap]
  if (!a || !b || a.fresh < 20 || b.fresh < 20) return
  const [p, q] = [(a.rsvFresh / a.fresh) * 100, (b.rsvFresh / b.fresh) * 100]
  const level = levelOf(p - q, -8, -15)
  if (!level || ratioZ(a.rsvFresh, a.fresh, b.rsvFresh, b.fresh) < Z) return
  push(out, {
    kind: 'rsv', level, title: '다음 예약을 잡고 간 신환이 줄었어요', since: recent.from,
    detail: `신환 100명 가운데 ${oneText(q)}명이 다음 예약을 잡았는데 ${oneText(p)}명이 됐어요.`,
    evidence: [
      { label: `최근 4주(${span(recent)})`, value: `신환 ${a.fresh}명 중 ${a.rsvFresh}명` },
      { label: `그 앞 4주(${span(prior)})`, value: `신환 ${b.fresh}명 중 ${b.rsvFresh}명` },
    ],
    rule: '최근 4주 비율이 그 앞 4주보다 8%p 넘게 내려가면 주의, 15%p 넘게 내려가면 위험이에요(각 20명 이상)',
    won: null,
  })
}

// ── 재방문율: 30일이 다 지난 4주 무리 ─────────────────────────────

function revisit(input: ClinicInput, out: Found): void {
  const ripe = input.series.days.filter((r) => r.back30 !== null && r.cohort !== null && compareYmd(addDays(r.day, 30), input.today) < 0)
  const lastRipe = ripe[ripe.length - 1]?.day
  if (lastRipe === undefined || diffDays(lastRipe, input.today) > 60) return
  const recent = { from: addDays(lastRipe, -(DAYS28 - 1)), to: lastRipe }
  const prior = back(recent, DAYS28)
  const [a, b] = [recent, prior].map((range) => sumOf(input.series, range, input.facts, input.today))
  const [x, y] = [a.cohort[30], b.cohort[30]]
  if (x.n < 30 || y.n < 30) return
  const [p, q] = [(x.back / x.n) * 100, (y.back / y.n) * 100]
  const level = levelOf(p - q, -5, -10)
  if (!level || ratioZ(x.back, x.n, y.back, y.n) < Z) return
  const perVisit = a.pair.visits > 0 ? a.pair.revenue / a.pair.visits : null
  push(out, {
    kind: 'revisit', level, title: '신환 30일 재방문율이 떨어졌어요', since: recent.from,
    detail: `처음 온 환자 100명 가운데 ${oneText(q)}명이 30일 안에 다시 왔는데 ${oneText(p)}명이 됐어요.`,
    evidence: [
      { label: `신환 ${span(recent)}`, value: `${x.n}명 중 ${x.back}명` },
      { label: `신환 ${span(prior)}`, value: `${y.n}명 중 ${y.back}명` },
    ],
    rule: '30일이 다 지난 최근 4주 신환의 재방문율이 그 앞 4주보다 5%p 넘게 내려가면 주의, 10%p 넘게 내려가면 위험이에요(각 30명 이상)',
    won: perVisit === null ? null : ((q - p) / 100) * x.n * perVisit * (MONTH_DAYS / DAYS28),
  })
}

// ── 달 저장본: 원장님 재방문율 · 치료 건수 · 인건비율 ─────────────────

function byDoctor(input: ClinicInput, out: Found): void {
  const boards = input.months.filter((m) => m.full)
  const names = new Map(boards.flatMap((m) => m.doctors.filter((d) => d.name !== NO_DOCTOR).map((d) => [d.key ?? d.name, d.name] as const)))
  for (const [key, name] of names) {
    const line = boards.flatMap((m) => {
      const c = m.doctors.find((d) => (d.key ?? d.name) === key)?.revisit
      return c && c.n > 0 ? [{ month: m.month, n: c.n, back: c.d30 }] : []
    })
    const now = line[line.length - 1]
    // 가장 새 두 저장본 안의 달이어야 요즘 이야기다
    if (!now || now.n < 15 || !boards.slice(-2).some((m) => m.month === now.month)) continue
    const before = line.filter((l) => l.month < now.month && l.month >= addMonths(now.month, -3))
    const n = before.reduce((s, l) => s + l.n, 0)
    const hit = before.reduce((s, l) => s + l.back, 0)
    if (n < 15) continue
    const [p, q] = [(now.back / now.n) * 100, (hit / n) * 100]
    const level = levelOf(p - q, -8, -15)
    if (!level || ratioZ(now.back, now.n, hit, n) < Z) continue
    push(out, {
      kind: 'doctorRevisit', subject: name, level, title: `${name} 원장님 신환 재방문율이 떨어졌어요`, since: `${now.month}-01`,
      detail: `앞 석 달 ${oneText(q)}%에서 ${monthName(now.month)} ${oneText(p)}%가 됐어요.`,
      evidence: [
        { label: `${monthName(now.month)} 신환`, value: `${now.n}명 중 ${now.back}명이 30일 안에 다시 옴` },
        { label: '앞 석 달 신환', value: `${n}명 중 ${hit}명이 30일 안에 다시 옴` },
      ],
      rule: '마지막 달이 앞 석 달보다 8%p 넘게 내려가면 주의, 15%p 넘게 내려가면 위험이에요(각 15명 이상)',
      won: null,
    })
  }
}

function treatments(input: ClinicInput, out: Found): void {
  const boards = input.months.filter((m) => m.full)
  const now = boards[boards.length - 1]
  if (!now) return
  const before = boards.filter((m) => m.month < now.month && m.month >= addMonths(now.month, -3))
  if (before.length < 2) return
  const openDays = (month: string) => {
    const range = monthRange(month)
    return sumOf(input.series, range, input.facts, input.today).openDays || eachDay(range).filter((d) => expectedOpen(d, input.facts)).length
  }
  const days = openDays(now.month)
  const daysBefore = before.reduce((s, m) => s + openDays(m.month), 0)
  if (days === 0 || daysBefore === 0) return
  for (const group of input.facts?.groups ?? []) {
    if (group.codes.length === 0) continue
    const key = groupKey(group.codes, group)
    const [x, y] = [now.lines[key]?.visits ?? null, before.reduce((s, m) => s + (m.lines[key]?.visits ?? 0), 0)]
    if (x === null || y / before.length < 30) continue
    const expected = (y / daysBefore) * days
    const drop = rate(x, expected)
    const level = levelOf(drop, -30, -50)
    if (!level || (expected - x) / Math.sqrt(expected + x) < Z) continue
    const won = before.reduce((s, m) => s + (m.mix[key]?.[1] ?? 0), 0)
    push(out, {
      kind: 'treatment', subject: group.name, level, title: `${group.name} 건수가 크게 줄었어요`, since: `${now.month}-01`,
      detail: `앞 석 달 흐름이면 ${monthName(now.month)}에 ${oneText(Math.trunc(expected))}건쯤인데 ${x}건이었어요.`,
      evidence: [
        { label: monthName(now.month), value: `${x}건 · 문 연 날 ${days}일` },
        { label: `앞 ${before.length}달`, value: `${y}건 · 문 연 날 ${daysBefore}일` },
      ],
      rule: '하루 평균 건수가 앞 석 달보다 30% 넘게 줄면 주의, 50% 넘게 줄면 위험이에요(한 달 30건 이상)',
      won: won > 0 && y > 0 ? (won / y) * (expected - x) : null,
    })
  }
}

function labor(input: ClinicInput, out: Found): void {
  const month = monthOf(input.today)
  const line = Array.from({ length: 8 }, (_, i) => addMonths(month, i - 8)).flatMap((m) => {
    const pay = input.facts?.pay.find((p) => p.month === m && p.staff > 0)
    const sum = sumOf(input.series, monthRange(m), input.facts, input.today)
    if (pay === undefined || !sum.revenue || sum.missing > 3 || sum.revenueDays < 15) return []
    return [{ month: m, pay, revenue: sum.revenue }]
  })
  const newest = line[line.length - 1]
  if (!newest) return
  const seen = line.filter((l) => l.month >= addMonths(newest.month, -3))
  if (seen.length < 3) return
  // 회사 부담금을 적은 달과 안 적은 달이 섞이면 모두 빼고 견준다
  const burdens = seen.filter((l) => l.pay.employer !== null).length
  const whole = burdens === seen.length
  const costs = seen.map(({ month: at, pay, revenue }) => ({ month: at, revenue, cost: pay.staff + (whole ? (pay.employer ?? 0) : 0) }))
  const [now, before] = [costs[costs.length - 1]!, costs.slice(0, -1)]
  const p = (now.cost / now.revenue) * 100
  const q = (before.reduce((s, l) => s + l.cost, 0) / before.reduce((s, l) => s + l.revenue, 0)) * 100
  if (p - q < 3) return
  push(out, {
    kind: 'labor', level: p - q >= 5 ? 'danger' : 'watch', title: '인건비율이 올랐어요', since: `${now.month}-01`,
    detail: `앞 ${before.length}달 ${oneText(q)}%에서 ${monthName(now.month)} ${oneText(p)}%가 됐어요.`,
    evidence: [
      { label: `${monthName(now.month)} 인건비${burdens > 0 && !whole ? '(회사 부담금 빼고)' : ''} ÷ 매출`, value: `${wonShort(now.cost)} ÷ ${wonShort(now.revenue)}` },
      { label: `앞 ${before.length}달 평균`, value: `${oneText(q)}%` },
    ],
    rule: '마지막 달 인건비율이 앞 석 달보다 3%p 넘게 오르면 주의, 5%p 넘게 오르면 위험이에요',
    won: ((p - q) / 100) * now.revenue,
  })
}

// ── 목표 · 손익분기 · 자료 ────────────────────────────────────

function goal(input: ClinicInput, out: Found): void {
  const month = monthOf(input.today)
  const target = input.facts?.goals.find((g) => g.month === month)
  if (!target || Number(input.today.slice(8, 10)) <= 10) return
  const paces = ([['revenue', '매출'], ['visits', '내원'], ['fresh', '신환']] as const).flatMap(([key, name]) => {
    const want = target[key]
    if (!want) return []
    const days = input.series.days.flatMap((r) => (r[key] === null ? [] : [{ day: r.day, value: r[key] }]))
    if (days.length === 0) return []
    const pace = goalPace({ today: input.today, goal: want, days, closed: input.facts?.closedDates })
    const text = (n: number) => (key === 'revenue' ? wonShort(n) : `${oneText(n)}명`)
    return [{ key, name, want, ...pace, text }]
  })
  const worst = paces.sort((a, b) => a.forecastPct - b.forecastPct)[0]
  if (!worst || worst.forecastPct >= 90) return
  push(out, {
    kind: 'goal', subject: worst.name, level: worst.forecastPct < 75 ? 'danger' : 'watch', title: `이번 달 ${worst.name} 목표에 못 미칠 것 같아요`, since: `${month}-01`,
    detail: `지금 흐름이면 목표의 ${worst.forecastPct}%쯤에서 끝날 것 같아요.`,
    evidence: [
      { label: '목표', value: worst.text(worst.want) },
      { label: '월말 예상(추정)', value: worst.text(worst.forecast) },
    ],
    rule: '달이 열흘 지난 뒤 월말 예상이 목표의 90%보다 낮으면 주의, 75%보다 낮으면 위험이에요',
    won: worst.key === 'revenue' ? worst.want - worst.forecast : null,
  })
}

function breakeven(input: ClinicInput, windows: Windows, out: Found): void {
  const cost = monthlyCost(input, monthOf(input.today))
  const sum = sumOf(input.series, windows.recent, input.facts, input.today)
  if (!cost.ready || sum.revenue === null || sum.revenueDays < MIN_OPEN || cost.known <= 0) return
  const revenue = (sum.revenue / sum.revenueDays) * monthly(sum)
  const share = (revenue / cost.known) * 100
  if (share >= 105) return
  push(out, {
    kind: 'breakeven', level: share < 100 ? 'danger' : 'watch', title: share < 100 ? '지금 매출이 한 달 비용보다 적어요' : '지금 매출이 한 달 비용과 거의 같아요', since: windows.recent.from,
    detail: `최근 4주 흐름으로 한 달 매출을 치면 비용의 ${oneText(share)}%예요.`,
    evidence: [
      { label: '한 달로 친 매출(추정)', value: wonShort(revenue) },
      { label: '한 달 비용', value: `${wonShort(cost.known)}${cost.missing.length ? ` (${cost.missing.join(' · ')} 빼고)` : ''}` },
    ],
    rule: '한 달로 친 매출이 비용의 105%보다 낮으면 주의, 100%보다 낮으면 위험이에요',
    won: Math.max(0, cost.known - revenue),
  })
}

function stale(input: ClinicInput, out: Found): void {
  const { lastDay } = input.series
  if (lastDay === null) return
  const days = eachDay({ from: addDays(lastDay, 1), to: addDays(input.today, -1) }).filter((d) => expectedOpen(d, input.facts)).length
  if (days < 3) return
  push(out, {
    kind: 'stale', level: days >= 7 ? 'danger' : 'watch', title: `숫자가 ${days}일째 안 들어와요`, since: addDays(lastDay, 1),
    detail: `${md(lastDay)} 뒤로 문 여는 날인데 숫자가 없어요. 그 사이 변화는 보이지 않아요.`,
    evidence: [{ label: '마지막 숫자', value: lastDay.replaceAll('-', '.') }],
    rule: '문 여는 날 기준 3일 넘게 안 들어오면 주의, 7일 넘으면 위험이에요',
    won: null,
  })
}

/** 신호(위험 먼저, 금액 큰 차례)와 신호로 치지 않은 참고 글 */
export function signalsOf(input: ClinicInput): Found {
  const out: Found = { signals: [], notes: [] }
  const windows = windowsOf(input)
  if (windows) {
    fourWeeks(input, windows, out)
    breakeven(input, windows, out)
  }
  revisit(input, out)
  byDoctor(input, out)
  treatments(input, out)
  labor(input, out)
  goal(input, out)
  stale(input, out)
  const order = (s: Signal) => (s.level === 'danger' ? 0 : 1)
  out.signals.sort((a, b) => order(a) - order(b) || (b.won ?? 0) - (a.won ?? 0))
  return out
}

// ── 의원 상태와 차례 ─────────────────────────────────────────

/** 기록 표에서 온 것: 기한이 지난 중요한 과제 수 · 마지막 방문 날 */
export type WorkState = { overdue: number; lastVisit: string | null }
export const STATUS_NAMES: Record<HealthStatus, string> = { danger: '위험', watch: '주의', ok: '정상', none: '자료 없음' }
const LONG_VISIT = 60

export function healthOf(input: ClinicInput, work: WorkState = { overdue: 0, lastVisit: null }): Health {
  const { signals, notes } = signalsOf(input)
  const { lastDay } = input.series
  const reasons: string[] = []
  const noData = lastDay === null || diffDays(lastDay, input.today) > 14
  if (noData) reasons.push(lastDay === null ? '아직 들어온 숫자가 없어요' : '최근 14일 동안 들어온 숫자가 없어요')
  const status: HealthStatus = noData ? 'none' : signals.some((s) => s.level === 'danger') ? 'danger' : signals.length > 0 ? 'watch' : 'ok'
  const danger = signals.filter((s) => s.level === 'danger').length
  let score = danger * 30 + (signals.length - danger) * 10
  if (danger > 0) reasons.push(`위험 신호 ${danger}개`)
  if (signals.length > danger) reasons.push(`주의 신호 ${signals.length - danger}개`)
  // 같은 매출 감소가 여러 신호에 겹쳐 잡히므로 금액은 더하지 않고 가장 큰 것 하나만 본다
  const won = Math.max(0, ...signals.map((s) => s.won ?? 0))
  const month = sumOf(input.series, { from: addDays(input.today, -30), to: addDays(input.today, -1) }, input.facts, input.today).revenue
  if (won > 0 && month) {
    score += Math.min(30, (won / month) * 100)
    reasons.push(`한 달 ${wonShort(won)}쯤의 영향(추정)`)
  }
  if (work.overdue > 0) {
    score += Math.min(15, work.overdue * 5)
    reasons.push(`기한이 지난 중요한 과제 ${work.overdue}개`)
  }
  if (work.lastVisit !== null) {
    const days = diffDays(work.lastVisit, input.today)
    if (days > LONG_VISIT) {
      score += 10
      reasons.push(`마지막 방문 뒤 ${days}일`)
    }
  }
  return { id: input.clinic.id, status, signals, notes, score: Math.round(score * 10) / 10, reasons }
}

/** 급한 차례(점수 높은 차례, 같으면 받은 차례) */
export const rankClinics = <H extends Health>(list: readonly H[]): H[] => [...list].sort((a, b) => b.score - a.score)

export type CommonProblem = { kind: SignalKind; title: string; clinics: string[]; danger: number }

const COMMON_TITLES: Record<SignalKind, string> = {
  revenue: '하루 평균 매출 감소', visits: '하루 평균 내원 감소', freshStreak: '신환이 3주 이어 감소', fee: '내원은 늘고 매출은 감소', revisit: '신환 재방문율 하락',
  doctorRevisit: '원장님별 재방문율 하락', labor: '인건비율 상승', cancel: '예약 취소 증가', noshow: '안 온 예약 증가', rsv: '다음 예약 잡은 신환 감소',
  days: '문 연 날 감소', treatment: '한 치료의 건수 급감', goal: '이번 달 목표 미달 예상', breakeven: '비용에 못 미치는 매출', stale: '숫자가 안 들어옴',
}

/** 두 곳 넘게, 그리고 숫자가 있는 의원의 30% 넘게 함께 나온 문제. 많은 차례 */
export function commonProblems(healths: readonly Health[]): CommonProblem[] {
  const alive = healths.filter((h) => h.status !== 'none')
  const kinds = new Map<SignalKind, CommonProblem>()
  for (const h of alive) {
    for (const kind of new Set(h.signals.map((s) => s.kind))) {
      const found = kinds.get(kind) ?? { kind, title: COMMON_TITLES[kind], clinics: [], danger: 0 }
      found.clinics.push(h.id)
      if (h.signals.some((s) => s.kind === kind && s.level === 'danger')) found.danger++
      kinds.set(kind, found)
    }
  }
  return [...kinds.values()].filter((p) => p.clinics.length >= 2 && p.clinics.length >= alive.length * 0.3).sort((a, b) => b.clinics.length - a.clinics.length || b.danger - a.danger)
}
