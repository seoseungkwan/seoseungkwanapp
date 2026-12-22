import { addDays, addMonthsToDay, compareYmd, diffDays, eachDay } from '@/lib/analytics/dates'
import { rxCodeOf } from '@/lib/parsers/uisarang/erp/rxCode'
import { recallStatus } from '@/lib/patients/recall'
import { shortDay } from '@/lib/patients/reservations'
import type { InjectionItem, RecallRow, RecallView } from '@/types/patients'
import type { Ymd } from '@/types/uisMerge'
import { blanksOf, contactsOf, longDay, spanText, type LocalBook, type LocalContext, type LocalPerson } from './local'
import { listText, tailNote } from './localLists'
import { boundsOf } from './plan'

// 이 PC의 의사랑 자료 → 정기 주사 문자 명단(specs/uis-helper AC-18115.3) [환자 자료 구역].
// 의사랑 처방에는 몇 차인지가 없어 맞은 날 수로 센다: 간격이 길게 벌어지면 새로 첫 번째이고, times번을 다 맞은 분만 months달 뒤를 부른다.
// 첫 번째로 센 날 앞에 모르는 날이 있으면 몇 번째인지 모른다 → 지어내지 않고 명단에서 빼고 수를 알린다

/** 다음 주사까지 이보다 오래 비면 새로 시작한 것으로 본다: 맞는 간격의 세 배, 짧아도 30일 */
const REST_DAYS = 30
const restOf = ({ gapDays }: InjectionItem) => Math.max(REST_DAYS, gapDays * 3)

/** 끝에서부터 이어 맞은 날들(앞 날부터) */
function lastRun(days: readonly Ymd[], rest: number): Ymd[] {
  let start = days.length - 1
  while (start > 0 && diffDays(days[start - 1]!, days[start]!) <= rest) start--
  return days.slice(start)
}

type Unsure = 'start' | 'blank' | null

/** 이어 맞은 첫날 앞 rest일 ~ 마지막 날에 모르는 날이 있나. 한 번이면 끝나는 주사는 몇 번째인지 셀 것이 없다 */
function unsureOf(book: LocalBook, codes: ReadonlySet<string>, run: readonly Ymd[], rest: number): Unsure {
  const from = addDays(run[0]!, -rest)
  if (book.span === null || compareYmd(from, book.span.from) < 0) return 'start'
  const missing = [...codes].flatMap((code) => book.unlisted.get(code) ?? [])
  return eachDay({ from, to: run.at(-1)! }).some((day) => !book.rxKnown.has(day) || missing.some((days) => days.has(day))) ? 'blank' : null
}

const shotsOf = (person: LocalPerson, codes: ReadonlySet<string>): Ymd[] => [...new Set([...codes].flatMap((code) => person.shots.get(code) ?? []))].sort(compareYmd)

/** 명단으로 끝나지 않는 까닭: 코드가 의사랑 것이 아님 · 누가 맞았는지 안 불러옴 */
function codeNotes(book: LocalBook, item: InjectionItem, codes: ReadonlySet<string>): string[] {
  if (codes.size === 0) return [`${item.label}: 처방코드가 없어 찾지 못했어요. [정기 주사 정하기]에서 의사랑 처방코드를 넣어 주세요.`]
  const names = [...codes].join(' · ')
  if (![...codes].some((code) => book.codes.has(code))) {
    return [`${item.label}(${names}): 이 PC 자료에 한 번도 없는 코드예요. [정기 주사 정하기]에서 의사랑 처방코드가 맞는지 봐 주세요.`]
  }
  const days = boundsOf([...codes].flatMap((code) => [...(book.unlisted.get(code) ?? [])]))
  if (days === null) return []
  return [
    `${item.label}(${names}): ${spanText(days)}에 누가 맞았는지 아직 안 불러왔어요. 통계 탭 처방 묶음에 이 코드를 넣고, [자료 불러오기]에서 '이미 불러온 날도 다시 받기'를 켜서 그 기간을 다시 불러와 주세요.`,
  ]
}

export function localRecall(ctx: LocalContext, items: readonly InjectionItem[]): RecallView {
  const { book, today } = ctx
  const who = contactsOf(ctx)
  const on = items.filter((item) => item.enabled)
  const rows: RecallRow[] = []
  const notes: string[] = []
  let records = 0

  for (const item of on) {
    const codes = new Set(item.codes.map(({ code }) => rxCodeOf(code)).filter((code) => code !== ''))
    const { id: ruleId, label, months, times } = item
    const rest = restOf(item)
    const left = new Map<number, number>()
    const unsure = { start: 0, blank: 0 }
    notes.push(...codeNotes(book, item, codes))

    for (const person of book.people.values()) {
      const days = shotsOf(person, codes)
      if (days.length === 0) continue
      records += days.length
      const run = times === 1 ? days.slice(-1) : lastRun(days, rest)
      const why = times === 1 ? null : unsureOf(book, codes, run, rest)
      if (why !== null) {
        unsure[why]++
        continue
      }
      const at = ((run.length - 1) % times) + 1
      if (at !== times) {
        left.set(at, (left.get(at) ?? 0) + 1)
        continue
      }
      const { chart, name, phone } = who(person.chart)
      const last = run.at(-1)!
      const due = addMonthsToDay(last, months)
      rows.push({
        key: `r|${ruleId}|${chart}|${due}`,
        ruleId,
        label,
        months,
        chart,
        name,
        phone,
        last,
        due,
        status: recallStatus({ ruleId, label, months, chart, name, phone, last, due, evidence: '' }, today),
        evidence: times === 1 ? `${shortDay(last)}에 맞음` : `${times}번 중 ${times}번째 · ${run.slice(-times).map(shortDay).join(' · ')}`,
        contacted: false,
      })
    }

    if (left.size > 0) {
      const counts = [...left].sort(([a], [b]) => a - b).map(([at, count]) => `${at}번째 ${count}명`)
      notes.push(`${label}: 아직 ${times}번을 다 안 맞은 분은 명단에 없어요(${counts.join(' · ')}).`)
    }
    if (unsure.start > 0 && book.span !== null) notes.push(`${label}: ${longDay(book.span.from)}보다 앞은 자료가 없어, 몇 번째인지 모르는 분 ${unsure.start}명은 뺐어요.`)
    if (unsure.blank > 0) notes.push(`${label}: 맞던 기간에 자료가 빠진 날이 있어, 몇 번째인지 모르는 분 ${unsure.blank}명은 뺐어요.`)
  }

  const holes = blanksOf(book, book.rxKnown)
  if (holes.length > 0) notes.push(`처방 자료가 빠진 날(${listText(holes)})에 맞으신 분은 빠졌거나 다음 날짜가 이르게 나올 수 있어요.`)

  rows.sort((a, b) => compareYmd(a.due, b.due) || a.label.localeCompare(b.label, 'ko') || a.chart.localeCompare(b.chart, 'ko', { numeric: true }))
  const from = book.span?.from ?? null
  const short = on.filter(({ months }) => from === null || compareYmd(from, addMonthsToDay(today, -months)) > 0).map(({ label, months }) => ({ label, months }))
  return { rows, coverage: { records, from, short, trimmed: 0, notes: [...tailNote(book, today), ...notes] } }
}
