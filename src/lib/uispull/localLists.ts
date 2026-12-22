import { addDays, compareYmd, diffDays, eachDay } from '@/lib/analytics/dates'
import { lapsedRange } from '@/lib/patients/lapsed'
import { reservationRange, shortDay } from '@/lib/patients/reservations'
import type { DateRange } from '@/types/dates'
import type { LapsedData, LapsedEntry, ReservationData, ReservationEntry } from '@/types/patients'
import type { Ymd } from '@/types/uisMerge'
import { blanksOf, chartKey, contactsOf, longDay, spanText, type LocalBook, type LocalContext, type LocalPerson } from './local'

// 이 PC의 의사랑 자료 → 장기 미방문 · 예약 문자 명단(specs/uis-helper AC-18115.1 · .2) [환자 자료 구역].
// 비트 명단과 같은 줄 모양(LapsedData · ReservationData)을 만들어 고르기 · 복사 · 엑셀은 lib/patients가 그대로 한다.
// 모르는 것은 채우지 않고 notes(화면에 보일 까닭 글, 환자 값 없음)로 알린다

/** 이만큼 이어서 빠졌으면 그 사이에 오셨는지 모른다고 보고 명단에서 뺀다. 더 짧으면 알리기만 한다 */
const LONG_BLANK_DAYS = 7

const compact = (day: Ymd) => day.replace(/-/g, '')
const lengthOf = ({ from, to }: DateRange) => diffDays(from, to) + 1
/** '9월 1일 ~ 9월 20일, 10월 3일' — 셋까지 */
export const listText = (spans: readonly DateRange[]) => `${spans.slice(0, 3).map(spanText).join(', ')}${spans.length > 3 ? ' 등' : ''}`

/** 자료가 어제보다 앞에서 끝나면 */
export function tailNote({ span }: LocalBook, today: Ymd): string[] {
  if (span === null || compareYmd(span.to, addDays(today, -1)) >= 0) return []
  return [`자료가 ${longDay(span.to)}까지예요. 그 뒤에 오신 분이 섞여 있을 수 있으니 대시보드의 [자료 불러오기]를 먼저 눌러 주세요.`]
}

// ── 장기 미방문 ──────────────────────────────────────────

/** 이 자료에서 센 온 날 수. 첫날이 신규가 아니면 그 앞에도 오신 분이라 한 번을 더하고 '이상'이다 */
function visitsOf({ days, isNew }: LocalPerson, blanks: readonly DateRange[]): Pick<LapsedEntry, 'visits' | 'atLeast'> {
  const [first, last] = [days[0]!, days.at(-1)!]
  const holed = blanks.some(({ from, to }) => compareYmd(from, last) < 0 && compareYmd(to, first) > 0)
  return { visits: days.length + (isNew === false ? 1 : 0), ...((isNew !== true || holed) && { atLeast: true as const }) }
}

export function localLapsed(ctx: LocalContext): { data: LapsedData; notes: string[] } {
  const { book, rsv, today } = ctx
  const range = lapsedRange(today)
  const who = contactsOf(ctx)
  const blanks = blanksOf(book, book.known)
  const long = blanks.filter((blank) => lengthOf(blank) >= LONG_BLANK_DAYS)
  const reserved = new Set((rsv?.rows ?? []).flatMap(([day, chart, visited]) => (!visited && compareYmd(day, today) >= 0 ? [chartKey(chart)] : [])))

  const rows: LapsedEntry[] = []
  const unsure: Ymd[] = []
  for (const [key, person] of book.people) {
    const last = person.days.at(-1)!
    if (compareYmd(last, range.from) < 0 || compareYmd(last, range.to) > 0) continue
    // 비트 명단처럼 두 번 이상 오신 분만. 신규로 한 번 오신 분은 뺀다
    if (person.isNew === true && person.days.length === 1) continue
    if (long.some((blank) => compareYmd(blank.from, last) > 0)) {
      unsure.push(last)
      continue
    }
    const { chart, name, phone } = who(person.chart)
    rows.push({ key: `l|${chart}|${compact(last)}`, chart, name, phone, last, ...visitsOf(person, blanks), reserved: reserved.has(key), rx: person.rx })
  }

  const { span } = book
  const nameless = rows.filter((row) => row.name === '').length
  const short = blanks.filter((blank) => !long.includes(blank) && compareYmd(blank.to, range.from) >= 0)
  const notes = [
    ...(span === null
      ? []
      : [
          `이 PC에 불러온 ${longDay(span.from)} ~ ${longDay(span.to)} 자료로 만든 명단이에요.${compareYmd(span.from, range.from) > 0 ? ` ${longDay(span.from)}보다 앞에 마지막으로 오신 분은 여기 없어요.` : ''}`,
        ]),
    ...tailNote(book, today),
    ...(unsure.length > 0 ? [`자료가 빠진 기간(${listText(long.filter((blank) => unsure.some((last) => compareYmd(blank.from, last) > 0)))})에 오셨는지 몰라 ${unsure.length}명은 뺐어요. 그 기간을 불러오면 나와요.`] : []),
    ...(short.length > 0 ? [`자료가 빠진 날(${listText(short)})에 오신 분이 섞여 있을 수 있어요.`] : []),
    ...(rsv === null ? ["앞으로의 예약을 아직 못 불러와 '예약 있음'은 보이지 않아요."] : []),
    ...(nameless > 0 ? [`이름을 못 찾은 분이 ${nameless}명 있어요. 이름과 전화번호 칸을 비워 두었어요.`] : []),
  ]
  return { data: { from: range.from, to: range.to, today, rows, since: span?.from ?? today }, notes }
}

// ── 예약 문자 ────────────────────────────────────────────

/** 한 분이 하루에 여러 예약이면 한 줄로 본다: 의사랑 표에 시각이 없어 가를 수 없고, 같은 글을 두 번 보내게 된다 */
const byPerson = (lines: ReadonlyArray<[chart: string, visited: boolean]>) => {
  const people = new Map<string, { chart: string; visited: boolean }>()
  for (const [chart, visited] of lines) {
    const before = people.get(chartKey(chart))
    people.set(chartKey(chart), { chart: before?.chart ?? chart, visited: visited || before?.visited === true })
  }
  return people
}

export function localReservations(ctx: LocalContext): { data: ReservationData; notes: string[] } {
  const { book, rsv, today } = ctx
  const range = reservationRange(today)
  const who = contactsOf(ctx)
  const days = eachDay(range)
  // 지난 날은 그 날이 지난 뒤 받은 달 덩이, 오늘부터는 앞으로의 예약 덩이. 받지 않은 날은 known에 없다
  const linesOf = (day: Ymd): ReadonlyArray<[string, boolean]> | null => {
    if (compareYmd(day, today) < 0) return book.rsv.get(day) ?? null
    if (rsv === null || compareYmd(day, rsv.span.from) < 0 || compareYmd(day, rsv.span.to) > 0) return null
    return rsv.rows.flatMap(([at, chart, visited]): Array<[string, boolean]> => (at === day ? [[chart, visited]] : []))
  }

  const known = new Set<string>()
  const rows: ReservationEntry[] = []
  for (const day of days) {
    const lines = linesOf(day)
    if (lines === null) continue
    known.add(day)
    for (const [key, { chart: raw, visited }] of byPerson(lines)) {
      const visits = book.people.get(key)?.days ?? []
      const { chart, name, phone } = who(raw)
      rows.push({
        key: `s|${chart}|${compact(day)}`,
        chart,
        name,
        phone,
        at: null,
        day,
        status: null,
        rsv: null,
        came: visited || visits.includes(day),
        cameAfter: visits.find((came) => compareYmd(came, day) > 0) ?? null,
      })
    }
  }

  const holes = days.filter((day) => compareYmd(day, today) < 0 && !book.known.has(day)).length
  const notes = [
    rsv === null
      ? '앞으로의 예약을 아직 못 불러왔어요. 대시보드의 [자료 불러오기]를 누르면 예약도 함께 들어와요.'
      : `예약은 ${shortDay(rsv.at.slice(0, 10))} ${rsv.at.slice(11)}에 불러온 것이에요. 그 뒤에 바뀐 예약은 대시보드의 [자료 불러오기]를 누르면 들어와요.`,
    '의사랑 예약 표에는 예약 시각과 취소 표시가 없어요. 취소하신 분이 섞여 있을 수 있어요.',
    ...(holes > 0 ? [`지난 30일 가운데 진료 자료가 없는 날이 ${holes}일 있어, 그날 오신 분도 안 오신 분으로 보일 수 있어요.`] : []),
  ]
  return { data: { from: range.from, to: range.to, today, rows, known }, notes }
}
