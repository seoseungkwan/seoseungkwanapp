import { addDays, addMonths, diffDays, monthOf, weekdayOf } from '@/lib/analytics/dates'
import { HOLIDAYS } from '@/lib/analytics/holidays'
import type { DemoInsurance, DemoNextKind, DemoVisitKind } from '../types'
import { DOCTORS, ESWT_STAFF, MANUAL_STAFF } from './people'
import { mix, rngOf, seedOf, type Rng } from './rng'

// 누가 언제 무슨 일로 왔는가만 24달 치 흉내 낸다(가벼운 뼈대). 처방 · 차트 · 금액은 그날을 볼 때 detail.ts가 만든다.
// 날마다 씨앗을 따로 써서, 같은 달 안에서는 하루가 지나도 지난날이 바뀌지 않는다

export type Site = 'lumbar' | 'neck' | 'shoulder' | 'knee' | 'elbow' | 'hand' | 'heel' | 'ankle' | 'crash'
export type Flow = 'block' | 'ha' | 'once' | 'hydro' | 'manual' | 'eswt' | 'pt' | 'consult'
/** 그날 한 일. ptonly = 원장님을 안 보고 물리치료만 */
export type Act = 'exam' | 'fu' | 'block' | 'ha' | 'once' | 'hydro' | 'manual' | 'eswt' | 'pt' | 'ptonly'

export type Person = {
  seed: number
  order: number
  sex: 'M' | 'F'
  age: number
  insurance: DemoInsurance
  site: Site
  flow: Flow
  doctor: 0 | 1 | 2
  /** 처음 · 마지막으로 온 날(날 번호) */
  first: number
  last: number
  /** 마지막으로 엑스레이를 찍은 날 · 연골주사를 시작한 날 · 신경차단을 시작한 날 */
  shot: number
  gel: number
  nerve: number
  /** 아직 안 온 일 수와 잡아 둔 예약 */
  open: number
  book: Booking | null
}

export type Booking = {
  id: number
  person: Person
  day: number
  /** 자정부터 분 */
  time: number
  minutes: number
  kind: DemoNextKind
  who: string
  act: Act
  round: number
  outcome: 'came' | 'noshow' | 'cancelled'
  /** 취소했으면 취소한 날 */
  cancelDay: number
  /** 잡은 때(날 번호 × 1440 + 분) */
  made: number
}

export type Slot = {
  person: Person
  day: number
  time: number
  doctor: 0 | 1 | 2
  kind: DemoVisitKind
  act: Act
  round: number
  /** 이번 아픔으로 처음 온 날(진찰 · 엑스레이) */
  start: boolean
  shoot: boolean
  next: Booking | null
}

export type Flowed = {
  /** 날 번호 0의 날짜(자료가 시작하기 넉 달 전부터 흉내 낸다) */
  origin: string
  slots: Slot[][]
  books: Booking[][]
  open: boolean[]
}

const WARM = 120
const AHEAD = 100 // 앞으로의 예약을 잡을 자리
const SOLAR = /-(01-01|03-01|05-05|06-06|08-15|10-03|10-09|12-25)$/ // 공휴일 목록에 없는 해의 날짜가 정해진 공휴일

const WEEKDAY = [0, 98, 88, 83, 86, 92, 70, 0]
/** 1 · 2 · 8월은 적고 봄 · 가을은 많다 */
const SEASON = [0, 0.95, 0.94, 1, 1.03, 1.02, 1, 0.99, 0.94, 1, 1.04, 1.04, 1]
/** 원장님마다 쉬는 요일 */
const DAY_OFF = [3, 5, 2]

const SITES: readonly (readonly [Site, number])[] = [['lumbar', 30], ['neck', 17], ['shoulder', 16], ['knee', 17], ['elbow', 5], ['hand', 7], ['heel', 5], ['ankle', 4]]
const FLOWS: Record<Site, readonly (readonly [Flow, number])[]> = {
  lumbar: [['block', 42], ['pt', 22], ['manual', 15], ['consult', 16], ['eswt', 4]],
  neck: [['block', 30], ['pt', 25], ['manual', 23], ['consult', 16], ['eswt', 6]],
  shoulder: [['block', 34], ['once', 18], ['eswt', 13], ['manual', 13], ['pt', 13], ['hydro', 9]],
  knee: [['ha', 44], ['block', 14], ['once', 14], ['pt', 18], ['consult', 10]],
  elbow: [['eswt', 45], ['once', 35], ['pt', 20]],
  hand: [['once', 58], ['pt', 20], ['consult', 22]],
  heel: [['eswt', 60], ['once', 20], ['consult', 20]],
  ankle: [['pt', 62], ['consult', 38]],
  crash: [['pt', 78], ['block', 22]],
}
const AGES: Record<Site, readonly [number, number]> = { lumbar: [28, 82], neck: [22, 72], shoulder: [42, 78], knee: [52, 84], elbow: [34, 64], hand: [36, 72], heel: [30, 66], ankle: [14, 55], crash: [23, 64] }

const HOURS: readonly (readonly [number, number])[] = [[9, 16], [10, 17], [11, 13], [12, 7], [14, 13], [15, 11], [16, 11], [17, 8], [18, 3]]
const SAT_HOURS: readonly (readonly [number, number])[] = [[9, 30], [10, 30], [11, 25], [12, 14]]

/** 예약 자리(분): 오전 9~13시, 평일은 오후 14~18시 반도. 도수 · 체외충격파는 30분, 원장님은 10분마다 */
const seats = (step: number) => {
  const morning = Array.from({ length: 230 / step }, (_, i) => 540 + i * step)
  return { saturday: morning, weekday: [...morning, ...Array.from({ length: 260 / step }, (_, i) => 840 + i * step)] }
}
const HALF_HOURS = seats(30)
const TEN_MINUTES = seats(10)

type Plan = { act: Act; round: number; gap: number; /** 예약을 잡으면 종류 */ kind: DemoNextKind | null; /** 사이에 물리치료만 받으러 오는 날 */ between?: readonly number[] }
type Event = { person: Person; act: Act; round: number }

export function flowOf(from: string, today: string): Flowed {
  const origin = addDays(from, -WARM)
  const last = diffDays(origin, today)
  const size = last + AHEAD
  const base = seedOf(`demo ${from}`)

  // ── 달력: 문 여는 날 · 하루에 올 사람 수 · 신환 수 ──
  const dates = Array.from({ length: size }, (_, i) => addDays(origin, i))
  const weekday = dates.map(weekdayOf)
  const shut = new Set(HOLIDAYS)
  const open = dates.map((date, i) => weekday[i] !== 7 && !shut.has(date) && !SOLAR.test(date))
  const firstMonth = monthOf(from)
  const monthNo = new Map(Array.from({ length: 36 }, (_, i) => [addMonths(firstMonth, i - 6), i - 6] as const))
  const t = dates.map((date) => Math.max(0, Math.min(24, monthNo.get(monthOf(date)) ?? 24)))
  const target = dates.map((date, i) => {
    if (!open[i]) return 0
    const wobble = 0.94 + rngOf(mix(base, i)).next() * 0.12
    const after = i > 0 && weekday[i] !== 1 && !open[i - 1] ? 1.06 : 1
    const n = WEEKDAY[weekday[i]!]! * (0.89 + 0.0065 * t[i]!) * SEASON[Number(date.slice(5, 7))]! * wobble * after
    return Math.max(62, Math.min(108, Math.round(n)))
  })
  const quota = newcomers(dates, target, t, base)

  // ── 흉내 ──
  const slots: Slot[][] = Array.from({ length: size }, () => [])
  const books: Booking[][] = Array.from({ length: size }, () => [])
  const events: Event[][] = Array.from({ length: size }, () => [])
  /** 찬 예약 자리: (날 × 1440 + 분) × 8 + 시행자 */
  const taken = new Set<number>()
  const booked = new Array<number>(size).fill(0)
  /** 그날이 마지막으로 온 날인 사람들(다시 올 사람을 고를 때 본다) */
  const left = new Map<number, Person[]>()
  let order = 0
  let bookNo = 0

  const present = (doctor: number, day: number) => weekday[day] !== DAY_OFF[doctor] && !(weekday[day] === 6 && Math.floor(day / 7) % 3 === doctor)
  const nextOpen = (day: number) => {
    let at = day
    while (at < size - 1 && !open[at]) at++
    return at
  }

  function born(rng: Rng, day: number): Person {
    const insurance = rng.weigh<DemoInsurance>([['건강보험', 88], ['의료급여1종', 3], ['의료급여2종', 2], ['자동차보험', 4], ['산재', 1], ['일반', 2]])
    const site = insurance === '자동차보험' ? 'crash' : insurance === '산재' ? rng.pick<Site>(['lumbar', 'ankle']) : rng.weigh(SITES)
    const [young, old] = AGES[site]
    const grow = t[Math.max(0, Math.min(size - 1, day))]!
    const person: Person = {
      seed: mix(base, 900_000 + order),
      order: order++,
      sex: rng.chance(0.57) ? 'F' : 'M',
      age: Math.round(young + (old - young) * (rng.next() + rng.next()) / 2),
      insurance,
      site,
      flow: 'consult',
      // 셋째 원장님을 찾는 사람이 조금씩 는다
      doctor: rng.weigh<0 | 1 | 2>([[0, 46], [1, 35], [2, 14 + grow * 0.6]]),
      first: day,
      last: day,
      shot: -999,
      gel: -999,
      nerve: -999,
      open: 0,
      book: null,
    }
    person.flow = flowFor(rng, person, grow)
    return person
  }

  function flowFor(rng: Rng, person: Person, grow: number): Flow {
    if (person.insurance === '산재') return 'pt'
    // 체외충격파를 찾는 사람이 는다
    return rng.weigh(FLOWS[person.site].map(([flow, weight]) => [flow, flow === 'eswt' ? weight * (0.7 + grow * 0.035) : weight] as const))
  }

  const remember = (person: Person, day: number) => {
    person.last = day
    const list = left.get(day)
    if (list) list.push(person)
    else left.set(day, [person])
  }

  /** 예약을 잡는다. 그날 예약이 많거나 원장님이 쉬면 다음 날로 */
  function book(rng: Rng, person: Person, plan: Plan & { kind: DemoNextKind }, on: number, clock: number): Booking | null {
    const machine = plan.kind === '체외충격파'
    const hands = plan.kind === '도수'
    const hand = person.seed % MANUAL_STAFF.length
    const who = machine ? ESWT_STAFF : hands ? MANUAL_STAFF[hand]! : DOCTORS[person.doctor]!.name
    const seat = machine ? 7 : hands ? 3 + hand : person.doctor
    for (let day = nextOpen(on + plan.gap), tries = 0; tries < 20 && day < size - 1; day = nextOpen(day + 1), tries++) {
      if (!open[day] || booked[day]! >= target[day]! * 0.55) continue
      if (!machine && !hands && !present(person.doctor, day)) continue
      const times = (machine || hands ? HALF_HOURS : TEN_MINUTES)[weekday[day] === 6 ? 'saturday' : 'weekday']
      const first = rng.int(0, times.length - 1)
      let at = 0
      const key = (i: number) => (day * 1440 + times[i % times.length]!) * 8 + seat
      while (at < times.length && taken.has(key(first + at))) at++
      if (at === times.length) continue
      const time = times[(first + at) % times.length]!
      taken.add(key(first + at))
      booked[day] = booked[day]! + 1
      const outcome = rng.weigh<Booking['outcome']>([['came', 88], ['noshow', 5], ['cancelled', 7]])
      const made: Booking = { id: ++bookNo, person, day, time, minutes: hands ? 30 : machine ? 20 : 10, kind: plan.kind, who, act: plan.act, round: plan.round, outcome, cancelDay: Math.max(on, day - rng.int(0, 3)), made: on * 1440 + clock }
      books[day]!.push(made)
      person.open++
      person.book = made
      return made
    }
    return null
  }

  function push(person: Person, act: Act, round: number, day: number) {
    const at = nextOpen(day)
    if (at >= size - 1 || (person.book && at >= person.book.day)) return
    events[at]!.push({ person, act, round })
    person.open++
  }

  function schedule(rng: Rng, person: Person, plan: Plan, day: number, at: number) {
    const made = plan.kind ? book(rng, person, plan as Plan & { kind: DemoNextKind }, day, at) : null
    for (const gap of plan.between ?? []) push(person, rng.chance(0.5) ? 'pt' : 'ptonly', 0, day + gap)
    if (!made) push(person, plan.act, plan.round, day + plan.gap)
  }

  for (let day = -700; day < 0; day++) {
    // 예전부터 다니던 사람. 흉내가 시작할 때 이미 환자다
    const rng = rngOf(mix(base, 500_000 - day))
    for (let i = rng.int(0, 3); i > 0; i--) {
      const person = born(rng, day)
      person.first = day - rng.int(0, 1500)
      remember(person, day)
    }
  }

  for (let day = 0; day <= last; day++) {
    if (!open[day]) continue
    const rng = rngOf(mix(base, 100_000 + day))
    const saturday = weekday[day] === 6
    const seen = new Set<Person>()
    const list = slots[day]!

    const visit = (person: Person, act: Act, round: number, start: boolean, at?: number) => {
      const gap = day - person.last
      const kind: DemoVisitKind = person.first === day ? 'new' : gap > 90 ? 'first90' : 'return'
      let time = at === undefined ? 0 : Math.max(540, at + rng.int(-7, 6))
      if (at === undefined) {
        const hour = rng.weigh(saturday ? SAT_HOURS : HOURS)
        time = hour * 60 + rng.int(0, hour === 18 ? 20 : hour === 12 ? 50 : 59)
      }
      const doctor = ([person.doctor, (person.doctor + 1) % 3, (person.doctor + 2) % 3] as (0 | 1 | 2)[]).find((item) => present(item, day)) ?? person.doctor
      const shoot = start && day - person.shot > 180
      if (shoot) person.shot = day
      if (act === 'ha' && round === 1) person.gel = day
      if (act === 'block' && round === 1) person.nerve = day
      const slot: Slot = { person, day, time, doctor, kind, act, round, start, shoot, next: null }
      seen.add(person)
      list.push(slot)
      const plan = act === 'ptonly' && person.open > 0 ? null : follow(rng, person, act, round, t[day]!)
      if (plan && person.open === 0) schedule(rng, person, plan, day, time)
      if (person.book && person.book.day > day) slot.next = person.book
      remember(person, day)
    }
    /** 새로 아픈 일로 왔다 */
    const begin = (person: Person) => {
      const act = firstAct(rng, person, day)
      visit(person, act, act === 'exam' || act === 'fu' ? 0 : 1, true)
    }
    /** 마지막으로 온 지 a~b일 지난 사람 하나 */
    const again = (a: number, b: number) => {
      for (let tries = 0; tries < 60; tries++) {
        const at = day - rng.int(a, b)
        const group = left.get(at)
        if (!group?.length) continue
        const person = rng.pick(group)
        if (person.last === at && person.open === 0 && !seen.has(person)) return person
      }
      return null
    }

    // 예약한 사람 → 신환 → 90일초진 → 그냥 온다던 사람 → 얼마 전에 왔던 사람 순서로 그날 자리를 채운다
    for (const item of books[day]!) {
      const { person } = item
      person.open--
      if (person.book === item) person.book = null
      if (item.outcome === 'came') visit(person, item.act, item.round, false, item.time)
      else {
        seen.add(person)
        if (person.open === 0 && rng.chance(0.65)) schedule(rng, person, { act: item.act, round: item.round, gap: rng.int(2, 7), kind: item.kind }, day, item.time + 60)
      }
    }
    for (let i = quota[day]!; i > 0; i--) begin(born(rng, day))
    for (let i = Math.round(target[day]! * (0.04 + rng.next() * 0.025)); i > 0; i--) {
      const person = again(91, 600)
      if (!person) continue
      person.flow = flowFor(rng, person, t[day]!)
      begin(person)
    }
    for (const event of events[day]!) {
      const { person } = event
      person.open--
      if (seen.has(person)) continue
      if (list.length < target[day]!) visit(person, event.act, event.round, event.act === 'exam')
      else push(person, event.act, event.round, day + 1)
    }
    for (let tries = 0; list.length < target[day]! && tries < 300; tries++) {
      const person = again(8, 88)
      if (!person) continue
      if (rng.chance(0.35)) visit(person, 'fu', 0, false)
      else {
        if (rng.chance(0.5)) person.flow = flowFor(rng, person, t[day]!)
        begin(person)
      }
    }
    list.sort((a, b) => a.time - b.time || a.person.order - b.person.order)
  }
  return { origin, slots, books, open }
}

/** 날마다 신환 수. 지난달(23)은 그 전달(22)보다 여섯에 하나쯤 많게 둔다 — 원장님께 보여 줄 이야기 */
function newcomers(dates: readonly string[], target: readonly number[], t: readonly number[], base: number): number[] {
  const quota = dates.map(() => 0)
  const months = new Map<string, number[]>()
  dates.forEach((date, i) => {
    const list = months.get(monthOf(date))
    if (list) list.push(i)
    else months.set(monthOf(date), [i])
  })
  let before = 0
  for (const [, days] of months) {
    const whole = days.reduce((sum, i) => sum + target[i]!, 0)
    const at = t[days[days.length - 1]!]!
    const rate = at === 22 ? 0.088 : at === 23 ? 0.104 : at === 24 ? 0.102 : 0.092 + rngOf(mix(base, 700_000 + at)).next() * 0.01
    const total = Math.max(Math.round(whole * rate), at === 23 ? Math.ceil(before * 1.16) : 0)
    before = total
    let sum = 0
    let done = 0
    for (const i of days) {
      sum += target[i]!
      quota[i] = whole ? Math.round((total * sum) / whole) - done : 0
      done += quota[i]!
    }
  }
  return quota
}

function firstAct(rng: Rng, person: Person, day: number): Act {
  const { flow } = person
  if (flow === 'ha' && day - person.gel < 200) return 'fu'
  // 신경차단을 막 끝낸 사람은 대개 쉬어 간다(같은 자리는 두 달이 기준)
  if (flow === 'block') return day - person.nerve < 100 && rng.chance(0.85) ? 'fu' : rng.chance(0.55) ? 'block' : 'exam'
  if (flow === 'once') return rng.chance(0.6) ? 'once' : 'exam'
  if (flow === 'eswt') return rng.chance(0.45) ? 'eswt' : 'exam'
  return 'exam'
}

/** 오늘 이 일을 한 사람이 다음에 무엇을 하러 오나. null이면 여기서 끊긴다 */
function follow(rng: Rng, { flow, site, insurance }: Person, act: Act, round: number, t: number): Plan | null {
  const spine = site === 'lumbar' || site === 'neck' || site === 'crash'
  const later = (p: number): Plan | null => (rng.chance(p) ? { act: 'fu', round: 0, gap: rng.int(13, 28), kind: rng.chance(0.55) ? '진료' : null } : null)
  const therapy = (p: number): Plan | null => (rng.chance(p) ? { act: rng.chance(0.45) ? 'ptonly' : 'pt', round: 0, gap: rng.int(1, 5), kind: null } : null)

  if (act === 'fu') return flow === 'pt' || flow === 'manual' ? therapy(0.4) : later(0.2)
  switch (flow) {
    case 'block': {
      if (act === 'exam') return rng.chance(0.75) ? { act: 'block', round: 1, gap: rng.int(2, 6), kind: rng.chance(0.8) ? '주사' : null } : therapy(0.4)
      if (act !== 'block') return therapy(0.3)
      // 2차 · 3차로 이어지는 사람이 조금씩 는다
      if (round < 3 && rng.chance((round === 1 ? 0.62 : 0.56) + t * 0.006)) {
        // 척추 신경차단은 2주 간격. 몇 사람은 일찍 잡힌다(청구 점검에 걸릴 예)
        const gap = spine ? (rng.chance(0.05) ? rng.int(8, 11) : 14) : 7
        const between = gap === 14 ? [4, 9].filter(() => rng.chance(0.45)) : []
        return { act: 'block', round: round + 1, gap, kind: rng.chance(0.9) ? '주사' : null, between }
      }
      return later(0.4)
    }
    case 'ha':
      if (act === 'exam') return rng.chance(0.85) ? { act: 'ha', round: 1, gap: rng.int(1, 7), kind: '주사' } : therapy(0.4)
      if (act === 'ha') return round < 3 ? (rng.chance(0.9) ? { act: 'ha', round: round + 1, gap: 7, kind: '주사' } : null) : later(0.4)
      return null
    case 'once':
      if (act === 'exam') return rng.chance(0.7) ? { act: 'once', round: 1, gap: rng.int(2, 7), kind: '주사' } : therapy(0.4)
      if (act === 'once' && round === 1 && rng.chance(0.35)) return { act: 'once', round: 2, gap: rng.int(15, 22), kind: '주사' }
      return later(0.3)
    case 'hydro':
      if (act === 'exam') return { act: 'hydro', round: 1, gap: rng.int(2, 8), kind: '주사' }
      return act === 'hydro' ? { act: 'pt', round: 0, gap: 2, kind: null } : therapy(0.6)
    case 'manual':
      // 도수 전에 물리치료를 먼저 받는다(급여 기준)
      if (act === 'exam') return rng.chance(0.8) ? { act: 'manual', round: 1, gap: rng.int(15, 17), kind: '도수', between: [2, 5, 8, 12] } : therapy(0.5)
      if (act === 'manual') return round < 12 && rng.chance(0.84) ? { act: 'manual', round: round + 1, gap: rng.int(4, 7), kind: '도수' } : later(0.25)
      return null
    case 'eswt':
      if (act === 'exam') return rng.chance(0.75) ? { act: 'eswt', round: 1, gap: rng.int(2, 6), kind: '체외충격파' } : therapy(0.3)
      if (act === 'eswt') return round < 6 && rng.chance(0.8) ? { act: 'eswt', round: round + 1, gap: rng.int(5, 8), kind: '체외충격파' } : later(0.25)
      return null
    case 'pt':
      return therapy(insurance === '자동차보험' ? 0.88 : insurance === '산재' ? 0.8 : 0.66)
    default:
      return act === 'exam' ? later(0.4) : therapy(0.2)
  }
}
