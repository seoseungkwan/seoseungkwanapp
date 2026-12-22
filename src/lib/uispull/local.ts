import { addDays, addMonthsToDay, compareYmd, eachDay, isYmd } from '@/lib/analytics/dates'
import { addQty, rxCodeOf } from '@/lib/parsers/uisarang/erp/rxCode'
import { compactToYmd, shortDay } from '@/lib/patients/reservations'
import type { DateRange } from '@/types/dates'
import type { LapsedRx } from '@/types/patients'
import type { Ymd } from '@/types/uisMerge'
import type { UisPeopleBlob, UisRsvBlob } from '@/types/uisPull'
import { draftOf, type MonthDraft, type MonthSaved } from './blob'
import { boundsOf, rangesOf } from './plan'

// 이 PC에 둔 의사랑 달 덩이 → 환자 탭이 쓰는 한 권(specs/uis-helper REQ-18115, design.md 7절) [환자 자료 구역]. Worker 안에서만 쓴다.
// 환자마다 온 날 · 마지막 날 처방 · 코드마다 맞은 날과, 무엇을 모르는지(안 불러온 날 · 누가 맞았는지 안 불러온 처방)를 함께 든다.
// 모르는 것은 0명으로 치지 않는다: 부르는 쪽이 known · unlisted를 보고 빼거나 알린다

/** 환자 한 분. days · shots는 앞 날부터 */
export type LocalPerson = {
  /** 보이는 차트번호(앞 0이 다르면 긴 글자) */
  chart: string
  days: Ymd[]
  /** 이 자료의 첫날에 신규였나. 그날 환자 목록이 없으면 null */
  isNew: boolean | null
  /** 마지막 날 처방(처음 나온 차례) */
  rx: LapsedRx[]
  /** 처방 코드 → 받은 날 */
  shots: Map<string, Ymd[]>
}

export type LocalBook = {
  /** 아는 날의 처음 ~ 끝. 하나도 없으면 null */
  span: DateRange | null
  /** 누가 왔는지 아는 날(쉰 날 포함) */
  known: ReadonlySet<Ymd>
  /** 누가 무슨 처방을 받았는지 아는 날(쉰 날 포함). unlisted의 코드는 빼고 */
  rxKnown: ReadonlySet<Ymd>
  /** 앞 0을 뗀 차트번호 → 환자 */
  people: ReadonlyMap<string, LocalPerson>
  /** 이 자료에 나온 처방 코드 */
  codes: ReadonlySet<string>
  /** 양은 있는데 누가 받았는지 줄이 없거나 모자란 코드 → 그 날들 */
  unlisted: ReadonlyMap<string, ReadonlySet<Ymd>>
  /** 줄까지 아는 지난 예약 */
  rsv: ReadonlyMap<Ymd, ReadonlyArray<[chart: string, visited: boolean]>>
}

/** 명단 셋이 같이 쓰는 재료 */
export type LocalContext = { book: LocalBook; people: UisPeopleBlob | null; rsv: UisRsvBlob | null; today: Ymd }

/** 마지막 진료 처방은 비트 명단처럼 20개까지 */
const RX_MAX = 20

/** 앞 0이 빠져도 같은 분 */
export const chartKey = (chart: string): string => chart.trim().replace(/^0+(?=.)/, '')
const longer = (a: string, b: string) => (b.length > a.length ? b : a)

/** '2026년 6월 1일' */
export const longDay = (day: Ymd): string => `${Number(day.slice(0, 4))}년 ${shortDay(day)}`
/** '9월 1일 ~ 9월 20일' · 하루면 '9월 1일' */
export const spanText = ({ from, to }: DateRange): string => (from === to ? shortDay(from) : `${shortDay(from)} ~ ${shortDay(to)}`)

const addTo = <K, V>(map: Map<K, Set<V>>, key: K, value: V) => {
  const set = map.get(key)
  if (set === undefined) map.set(key, new Set([value]))
  else set.add(value)
}

type Seen = { chart: string; isNew: boolean | null; rx: Map<string, LapsedRx> }

/** 그날 오신 분: 환자 목록 · 환자별 수납 · 처방 줄 가운데 하나라도 있는 분 */
function cameOn(draft: MonthDraft, day: Ymd): Map<string, Seen> {
  const seen = new Map<string, Seen>()
  const at = (chart: string): Seen => {
    const key = chartKey(chart)
    const one = seen.get(key) ?? { chart, isNew: null, rx: new Map<string, LapsedRx>() }
    one.chart = longer(one.chart, chart)
    seen.set(key, one)
    return one
  }
  for (const row of draft.dayppl.get(day) ?? []) at(row.chart).isNew = row.isNew
  for (const row of draft.paid.get(day) ?? []) at(row.chart)
  for (const row of draft.rxlog.get(day) ?? []) {
    const code = rxCodeOf(row.code)
    const { rx } = at(row.chart)
    if (!rx.has(code)) rx.set(code, { code: row.code, name: row.name })
  }
  return seen
}

/** 기간 처방량과 환자 줄의 합이 다른 코드: 누가 받았는지 다 모른다 */
function unlistedIn(draft: MonthDraft, unlisted: Map<string, Set<Ymd>>) {
  for (const { from, to, payload } of draft.rxqty) {
    const days = eachDay({ from, to }).filter((day) => (draft.daysum.get(day)?.patients ?? 0) > 0)
    const sums = new Map<string, number>()
    for (const day of days) {
      for (const { code, dose } of draft.rxlog.get(day) ?? []) sums.set(rxCodeOf(code), dose === null || dose === undefined ? NaN : addQty(sums.get(rxCodeOf(code)) ?? 0, dose))
    }
    for (const { code, qty } of payload.rows) {
      const key = rxCodeOf(code)
      if (qty !== 0 && sums.get(key) !== qty) for (const day of days) addTo(unlisted, key, day)
    }
  }
}

/** 달을 앞에서부터 하나씩 담는다(풀어 둔 달 여럿을 한꺼번에 들고 있지 않게) */
export function createBook() {
  const known = new Set<Ymd>()
  const rxKnown = new Set<Ymd>()
  const people = new Map<string, LocalPerson>()
  const codes = new Set<string>()
  const unlisted = new Map<string, Set<Ymd>>()
  const rsv = new Map<Ymd, Array<[string, boolean]>>()

  function came(day: Ymd, key: string, seen: Seen) {
    const person = people.get(key) ?? { chart: seen.chart, days: [], isNew: seen.isNew, rx: [], shots: new Map<string, Ymd[]>() }
    person.chart = longer(person.chart, seen.chart)
    person.days.push(day)
    person.rx = [...seen.rx.values()].slice(0, RX_MAX)
    for (const code of seen.rx.keys()) {
      codes.add(code)
      person.shots.set(code, [...(person.shots.get(code) ?? []), day])
    }
    people.set(key, person)
  }

  function add(saved: MonthSaved) {
    const draft = draftOf(saved)
    const { fresh } = draft
    for (const { day, patients } of draft.daysum.values()) {
      if (!fresh.daysum.has(day)) continue
      if (patients === 0 || fresh.dayppl.has(day) || fresh.paid.has(day)) known.add(day)
      if (patients === 0 || (fresh.rxlog.has(day) && fresh.rxqty.has(day))) rxKnown.add(day)
    }
    const days = [...new Set([...draft.dayppl.keys(), ...draft.paid.keys(), ...draft.rxlog.keys()])].sort(compareYmd)
    for (const day of days) for (const [key, seen] of cameOn(draft, day)) came(day, key, seen)
    unlistedIn(draft, unlisted)
    for (const { payload } of draft.rxqty) for (const { code } of payload.rows) codes.add(rxCodeOf(code))
    for (const [day, { rows }] of draft.rsv) if (rows !== null && fresh.rsv.has(day)) rsv.set(day, rows)
  }

  return { add, done: (): LocalBook => ({ span: boundsOf(known), known, rxKnown, people, codes, unlisted, rsv }) }
}

export function bookOf(months: readonly MonthSaved[]): LocalBook {
  const book = createBook()
  for (const month of [...months].sort((a, b) => (a.month < b.month ? -1 : 1))) book.add(month)
  return book.done()
}

/** 자료의 처음 ~ 끝 사이에 빠진 날(이어진 덩어리) */
export const blanksOf = ({ span }: LocalBook, known: ReadonlySet<Ymd>): DateRange[] => (span === null ? [] : rangesOf(eachDay(span).filter((day) => !known.has(day))))

/** 이름 · 전화 · 보이는 차트번호 찾기 */
export function contactsOf({ book, people }: Pick<LocalContext, 'book' | 'people'>) {
  const table = new Map((people?.rows ?? []).map((row) => [chartKey(row[0]), row]))
  return (chart: string): { chart: string; name: string; phone: string } => {
    const key = chartKey(chart)
    const [saved = '', name = '', phone = null] = table.get(key) ?? []
    return { chart: longer(longer(chart, book.people.get(key)?.chart ?? ''), saved), name, phone: phone ?? '' }
  }
}

// ── 이 PC에서 볼 수 있는가(AC-18115.6) ───────────────────

/** ready 명단을 읽음 · finding 도우미를 찾는 중 · empty 이어졌는데 불러온 자료가 없음 · away 의사랑 PC가 아님 */
export type LocalPlace = 'ready' | 'finding' | 'empty' | 'away'
const AWAY: readonly string[] = ['off', 'no-helper', 'not-allowed', 'other-clinic']

/** epoch = 이 PC 덩이를 읽은 번(0이면 읽을 것이 없음). 자료를 한 번 찾은 뒤에는 잠깐 끊겨도 자리를 바꾸지 않는다 */
export function placeOf({ on, link, index, epoch }: { on: boolean; link: { state: string }; index: object | null; epoch: number }): LocalPlace {
  if (!on || AWAY.includes(link.state)) return 'away'
  if (index !== null && epoch > 0) return 'ready'
  return link.state === 'ready' && index !== null ? 'empty' : 'finding'
}

// ── 보냄 · 연락함 표시(marks, AC-18115.4) ────────────────

export type LocalMarks = Record<string, Ymd>
export type MarksBlob = { v: 1; marks: LocalMarks }

export const isMarksBlob = (value: unknown): value is MarksBlob => {
  if (typeof value !== 'object' || value === null || !('v' in value) || value.v !== 1 || !('marks' in value)) return false
  const { marks } = value
  return typeof marks === 'object' && marks !== null && !Array.isArray(marks) && Object.values(marks).every((day) => typeof day === 'string' && isYmd(day))
}

/** 예약 표시는 예약 날이 이만큼 지나면 지운다(비트 명단과 같은 날 수) */
const RSV_MARK_DAYS = 31
/** 다른 표시는 표시한 지 이만큼 지나면 지운다(읽는 자료가 36달이라 그 앞 줄은 다시 나오지 않는다) */
const MARK_MONTHS = 36

/** 저장할 때 남길 표시. 명단에 없다고 지우지 않는다: 자료를 덜 불러온 때에 연락한 분이 '안 함'으로 돌아가지 않게 */
export function keepMarks(marks: Readonly<LocalMarks>, today: Ymd): LocalMarks {
  const oldRsv = addDays(today, -RSV_MARK_DAYS)
  const oldMark = addMonthsToDay(today, -MARK_MONTHS)
  return Object.fromEntries(
    Object.entries(marks).filter(([key, on]) => {
      const day = key.startsWith('s|') ? compactToYmd((key.split('|')[2] ?? '').slice(0, 8)) : null
      return day === null ? compareYmd(on, oldMark) >= 0 : compareYmd(day, oldRsv) >= 0
    }),
  )
}
