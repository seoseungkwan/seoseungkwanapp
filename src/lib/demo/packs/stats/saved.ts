import { boardRow, keyRows, reportRow, snapshotSig, wideRow } from '@/components/stats/snapshot/forSave'
import { snapshotJobs, type SnapshotJob } from '@/components/stats/snapshot/spans'
import { countCourse } from '@/lib/analytics/course/count'
import { courseSpan } from '@/lib/analytics/course/span'
import { addDays, addMonths, eachDay, monthOf } from '@/lib/analytics/dates'
import { createYearBook } from '@/lib/analytics/freshYear/count'
import { yearParts, yearSpan } from '@/lib/analytics/freshYear/span'
import type { BoardAppt } from '@/lib/analytics/board/input'
import { dayRead, monthRead } from '@/lib/snapshot/keys'
import type { CourseBody } from '@/types/course'
import type { DateRange } from '@/types/dates'
import type { YearBody } from '@/types/freshYear'
import type { SnapshotPart, SnapshotRow, SnapshotSpan } from '@/types/snapshot'
import { boardJob } from '@/workers/stats/board'
import { loadJob, sectionsJob, splitJob } from '@/workers/stats/jobs'
import type { DemoAppt, DemoWorld } from '../../types'
import { countStats, injBody, injMonths, monthSlots, oldSlots, once, recentFrom, savedDays, savedMonths, type Slots } from './days'
import { statsRows } from './raw'
import { DEFS, INJ_GROUPS, LINES, SUNAP } from './settings'

// 저장본(stats_snapshots): 켜자마자 통계 탭을 채우는 기간마다의 합계. 저절로 올리기(components/autoUpload)가 밤새 두는 것과 같은 열쇠 · 기간 · 셈이다.
// 열쇠 하나에 몇 초가 걸려 뒤 Worker(warm.worker.ts)가 savedWorks를 하나씩 돌린다

/** 머문 시간 줄까지 보내는 최신 도우미로 저장한 서명 */
const SIG = snapshotSig(DEFS, SUNAP, LINES, { view: [], skip: [], on: true })
const PARTS = ['bit', 'split', 'rx', 'board'] as const

export type SavedMark = { slot: string; key: string; part: SnapshotPart; asOf: string; span: SnapshotSpan; sig: string }

/** 저장본 줄 목록(몸 없음). 세계를 만들지 않고도 안다 */
export function savedMarks(today: string): SavedMark[] {
  const marks = (kind: 'day' | 'month', asOf: string) =>
    snapshotJobs(today, kind).flatMap(({ key, span }) => PARTS.map((part) => ({ slot: `${key}/${part}`, key, part, asOf, span, sig: SIG })))
  const all = (part: SnapshotPart, read: DateRange) => ({ slot: `all/${part}`, key: 'all', part, asOf: read.to, span: { ...read, prevFrom: null, prevTo: null }, sig: SIG })
  return [...marks('day', dayRead(today).to), ...marks('month', monthRead(today).to), all('report', dayRead(today)), all('wide', monthRead(today))]
}

const KIND = { 도수: 'dosu', 체외충격파: 'shock', 주사: 'inj', 진료: 'visit' } as const
const STATE: Record<DemoAppt['state'], BoardAppt['state']> = { planned: 'came', came: 'came', noshow: 'noshow', cancelled: 'cancel' }

/** 그 기간들의 예약(저절로 올리기가 예약 탭에서 읽어 싣는 여섯 칸). 잡은 날 = 그 예약을 잡아 준 접수의 날 */
function apptsIn(w: DemoWorld, spans: readonly DateRange[]): BoardAppt[] {
  const days = [...new Set(spans.flatMap(eachDay))]
  return days.flatMap((day) =>
    w.apptsOn(day).map((appt) => ({ chart: appt.chart, day, staff: w.staff.find(({ name }) => name === appt.who)?.id ?? null, kind: KIND[appt.kind], state: STATE[appt.state], made: madeOn(w, appt) })),
  )
}
const booked = once((w) => {
  const days = new Map<string, string>()
  for (const date of eachDay({ from: w.from, to: w.today })) for (const { chart, next } of w.visitsOn(date)) if (next) days.set(`${chart}|${next.date}`, date)
  return days
})
const madeOn = (w: DemoWorld, { chart, date }: DemoAppt) => booked(w).get(`${chart}|${date}`) ?? null

const dayMemory = once((w) => countStats(w, dayRead(w.today)))
const monthMemory = once((w) => countStats(w, monthRead(w.today)))

const bodies = (key: string, rows: readonly (SnapshotRow | null)[]): Slots => PARTS.map((part) => [`${key}/${part}`, rows.find((row) => row?.part === part)?.body ?? null])

function countKey(w: DemoWorld, { key, range, span }: SnapshotJob, kind: 'day' | 'month'): Slots {
  const { view, memory, bit } = kind === 'day' ? dayMemory(w) : monthMemory(w)
  const at = { from: span.from, to: span.to }
  const previous = span.prevFrom !== null && span.prevTo !== null ? { from: span.prevFrom, to: span.prevTo } : null
  const head = { job: { key, range, span }, asOf: bit.range.to, sig: SIG }
  const sections = sectionsJob(bit, { ...at, previous, sunap: SUNAP, lines: LINES })
  const totals = boardJob(bit, { ...at, previous, today: w.today, appts: apptsIn(w, previous ? [at, previous] : [at]), stay: { view: [], skip: [] } })
  return bodies(key, [...keyRows({ ...head, sections, split: splitJob(memory, at), checks: view.checks, lines: LINES }), boardRow({ ...head, totals })])
}

/** 센 것에 나온 묶음의 이름만 */
function namesOf(ids: readonly string[]): Record<string, string> {
  const used = new Set(ids)
  return Object.fromEntries(INJ_GROUPS.flatMap(({ key, name }) => (used.has(key) ? [[key, name]] : [])))
}

/** 우리 의원 경험(stats_courses 한 줄, spec dx-course)이 있는 자리 */
export const COURSE_SLOT = 'all/course'
/** [비트에서 세기]와 같은 셈: 체험 비트의 상병 줄 · 처방 줄로 새로 오신 분의 12주를 센 합계 */
export const courseBody = once((w): CourseBody | null => {
  const { span, read } = courseSpan(addDays(w.today, -1))
  const { rows, extra } = loadJob(statsRows(w, read), { ...read, today: w.today, closeToday: false }).bit.data
  if (extra?.dx === undefined) return null
  const totals = countCourse({ dx: extra.dx, rows, span, groups: DEFS })
  return { v: 1, ...totals, names: namesOf(totals.dx.flatMap(({ rx }) => rx.map(({ id }) => id))) }
})

/** 신환 1년(stats_fresh_years 한 줄, spec fresh-year)이 있는 자리 */
export const YEAR_SLOT = 'all/fresh-year'
/** [비트에서 세기]와 같은 셈: 체험 비트를 여섯 달씩 네 번 읽어 이어 센 합계 */
export const yearBody = once((w): YearBody | null => {
  const span = yearSpan(addDays(w.today, -1))
  const book = createYearBook(span, DEFS)
  for (const part of yearParts(span)) {
    const { patientDays, rows, extra } = loadJob(statsRows(w, part), { ...part, today: w.today, closeToday: false }).bit.data
    if (extra?.pays === undefined) return null
    book.add({ patientDays, rows, pays: extra.pays })
  }
  const totals = book.finish()
  return { v: 1, ...totals, names: namesOf(totals.first.flatMap(({ id }) => id ?? [])) }
})

/** 뒤 Worker가 도는 일 하나. lane이 다르면 다른 Worker가 나란히 돈다 */
export type SavedWork = { lane: 0 | 1 | 2; name: string; slots: string[]; run(): Slots }

/**
 * 차례가 곧 먼저 보이는 차례다.
 *  0 매일 바뀌는 열쇠(처음 열리는 최근 30일부터)와 주차별 치료 현황 · 1 최근 앞의 날 · 달 줄, 지난 달 절반 · 2 나머지 지난 달과 올해 · 12달
 */
export function savedWorks(w: DemoWorld): SavedWork[] {
  const { today } = w
  const lastYear = addMonths(monthOf(today), -13)
  const recentDay = recentFrom(today)
  const keyed = (lane: SavedWork['lane'], job: SnapshotJob, kind: 'day' | 'month'): SavedWork => ({
    lane,
    name: job.key,
    slots: PARTS.map((part) => `${job.key}/${part}`),
    run: () => countKey(w, job, kind),
  })
  const report = (): SavedWork => ({
    lane: 0,
    name: 'report',
    slots: ['all/report'],
    run: () => [['all/report', reportRow({ read: dayRead(today), sig: SIG, report: dayMemory(w).view.report })?.body ?? null]],
  })
  const wide = (): SavedWork => ({
    lane: 2,
    name: 'wide',
    slots: ['all/wide'],
    run: () => {
      const { from, to } = monthRead(today)
      const sections = sectionsJob(monthMemory(w).bit, { from: addDays(to, -29), to, previous: null, sunap: SUNAP, lines: LINES })
      return [['all/wide', wideRow({ read: { from, to }, sig: SIG, sections })?.body ?? null]]
    },
  })
  const weeks = injMonths(today).reverse().map(
    (month): SavedWork => ({
      lane: 0,
      name: `inj/${month}`,
      slots: INJ_GROUPS.map(({ key }) => `inj/${month}/${key}`),
      run: () => INJ_GROUPS.map((group) => [`inj/${month}/${group.key}`, injBody(w, month, group)]),
    }),
  )
  const old: SavedWork[] = [
    { lane: 1, name: 'last-year', slots: [`month/${lastYear}`], run: () => monthSlots(w, lastYear) },
    {
      lane: 1,
      name: 'old',
      slots: [...savedMonths(w).filter((month) => `${month}-01` < recentDay).map((month) => `month/${month}`), ...savedDays(w).filter((day) => day < recentDay).map((day) => `day/${day}`)],
      run: () => oldSlots(w),
    },
  ]
  const [first, ...daily] = snapshotJobs(today, 'day').reverse().sort((a, b) => Number(b.key === 'q30d') - Number(a.key === 'q30d'))
  const monthly = snapshotJobs(today, 'month')
  const past = monthly.filter(({ key }) => key.startsWith('m')).reverse()
  const whole = monthly.filter(({ key }) => !key.startsWith('m'))
  return [
    keyed(0, first!, 'day'),
    report(),
    ...daily.map((job) => keyed(0, job, 'day')),
    ...weeks,
    ...old,
    ...past.filter((_, i) => i % 2 === 0).map((job) => keyed(1, job, 'month')),
    wide(),
    { lane: 2, name: 'course', slots: [COURSE_SLOT], run: () => [[COURSE_SLOT, courseBody(w)]] },
    { lane: 2, name: 'fresh-year', slots: [YEAR_SLOT], run: () => [[YEAR_SLOT, yearBody(w)]] },
    ...past.filter((_, i) => i % 2 === 1).map((job) => keyed(2, job, 'month')),
    ...whole.map((job) => keyed(2, job, 'month')),
  ]
}
