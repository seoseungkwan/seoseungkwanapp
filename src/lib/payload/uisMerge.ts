import { addDays, compareYmd, eachDay } from '@/lib/analytics/dates'
import { derivePatientDays, peopleOf } from '@/lib/parsers/uisarang/merge/toStatsRows'
import type { UisChanged, UisChangedDay } from '@/lib/parsers/uisarang/merge/store'
import { paidRevenueRow } from '@/lib/parsers/uisarang/money'
import { AGE_ROWS, ageBandOf } from '@/lib/parsers/uisarang/visitPatients'
import { toUisDayPayload, uisUnitOf, validateUisAgePayload, validateUisRxPayload } from '@/lib/payload/uisarang'
import { validateDayPayload } from '@/lib/payload/validate'
import { REVENUE_DAY_KEYS, type RevenueDayRow } from '@/types/revenue'
import type { UisPlan } from '@/types/uisarang'
import type { UisMergedSnapshot, Ymd } from '@/types/uisMerge'

// 합친 의사랑 자료의 저장 계획(specs/uis-merge design.md §8, TASK-10) [환자 자료 구역].
// 지금 의사랑 저장과 같은 UisPlan 모양 — 화면이 지금 saveUisPlan으로 stats_days(uisarang) · sales_days · uis_periods에 보낸다(새 SQL 없음).
// 이번 넣기로 새로 덮이거나 바뀐 것(store.changed)만 보낸다(AC-11112.4). 줄마다 그 줄을 낸 이번 번 파일 차례(changed가 준 것)가 붙는다.
// 보내는 값은 날 숫자 · 매출 줄 · 처방 코드별 숫자 · 나이대 칸 수뿐이다 — 차트번호 · 이름 · 생년월일 · 동네 · 파일 이름은 없다.
// 사람 값 · newMark는 TASK-7(peopleOf · derivePatientDays), 환자별 수납 매출 줄은 TASK-4(paidRevenueRow), 나이대 규칙은 visitPatients.ts(ageBandOf)를 그대로 쓴다

export type UisMergeSaveInput = { snapshot: UisMergedSnapshot; changed: UisChanged }

/** stats_coverage 제약(to_day − from_day < 800)과 같다 — 이어진 날 합계 덩어리를 이 안으로 나눈다 */
const MAX_COVERED_DAYS = 800

const byNumber = (a: number, b: number) => a - b
const filesOf = (lists: Iterable<readonly number[]>): number[] => [...new Set([...lists].flat())].sort(byNumber)

// ── 날 합계 → stats_days ────────────────────────────────

/** 바뀐 날들 → 이어진 날 덩어리(덩어리마다 MAX_COVERED_DAYS일까지) */
function runsOf(changed: readonly UisChangedDay[]): UisChangedDay[][] {
  const runs: UisChangedDay[][] = []
  for (const item of [...changed].sort((a, b) => compareYmd(a.day, b.day))) {
    const run = runs.at(-1)
    const last = run?.at(-1)
    if (run !== undefined && last !== undefined && addDays(last.day, 1) === item.day && run.length < MAX_COVERED_DAYS) run.push(item)
    else runs.push([item])
  }
  return runs
}

/** 덜 끝난 날(자료 불러오기로 진료 중에 받은 오늘, specs/uis-helper) */
const isOpen = (snapshot: UisMergedSnapshot, day: Ymd) => snapshot.days.daysum[day]?.[0]?.open === true

/**
 * 덩어리마다 {덮은 기간, 날 합계 줄}(지금 toUisDayPayload). 줄 없이 덮은 날(휴진)은 덮은 기간에만 든다.
 * 덜 끝난 날은 덮은 날이 아니라서 줄만(partial) 보내고, 아직 0명이면 줄도 없다
 */
function statsOf(snapshot: UisMergedSnapshot, changed: readonly UisChangedDay[], refused: Set<number>): UisPlan['stats'] {
  const stats: UisPlan['stats'] = []
  for (const { day, files } of changed) {
    const row = snapshot.days.daysum[day]?.[0]
    if (row?.open === true && row.patients > 0) stats.push({ files: [...files], covered: null, days: [toUisDayPayload(row)] })
  }
  for (const run of runsOf(changed.filter(({ day }) => !isOpen(snapshot, day)))) {
    const files = filesOf(run.map((item) => item.files))
    const days = run.flatMap((item) => (snapshot.days.daysum[item.day] ?? []).map(toUisDayPayload))
    if (days.some((payload) => validateDayPayload(payload) === null)) {
      for (const file of files) refused.add(file)
      continue
    }
    stats.push({ files, covered: { from: run[0].day, to: (run.at(-1) as UisChangedDay).day }, days })
  }
  return stats
}

// ── 매출 → sales_days ───────────────────────────────────

// 매출 줄은 정해 둔 열다섯 칸만 새 객체로(지금 planUisSave와 같다)
const revenueRowOf = (row: RevenueDayRow): RevenueDayRow => Object.fromEntries(REVENUE_DAY_KEYS.map((key) => [key, row[key]])) as RevenueDayRow

/**
 * 매출 합계 또는 환자별 수납이 바뀐 날마다 그 날 매출 줄(AC-11112.2): 매출 합계 줄 그대로 → 없으면 환자별 수납 합(paidRevenueRow).
 * 매출 합계 줄이 있는 날에 환자별 수납만 바뀌었으면 보낼 줄이 그대로라 보내지 않는다. 수납 줄이 없는 날(휴진)은 줄이 없다
 */
function revenueOf(snapshot: UisMergedSnapshot, changed: UisChanged['days']): UisPlan['revenue'] {
  const filesAt = new Map<Ymd, number[][]>()
  const note = (list: readonly UisChangedDay[]) => {
    for (const { day, files } of list) filesAt.set(day, [...(filesAt.get(day) ?? []), files])
  }
  note(changed.paysum)
  note(changed.paid)
  const sumChanged = new Set(changed.paysum.map((item) => item.day))
  const revenue: UisPlan['revenue'] = []
  for (const day of [...filesAt.keys()].sort(compareYmd)) {
    if (isOpen(snapshot, day)) continue // 매출에는 '덜 끝남' 표시가 없다. 다 센 날만 보낸다(비트의 오늘 숫자와 같다)
    const files = filesOf(filesAt.get(day) as number[][])
    const sum = snapshot.days.paysum[day]?.[0]
    if (sum !== undefined) {
      if (sumChanged.has(day)) revenue.push({ files, row: revenueRowOf(sum) })
      continue
    }
    const rows = snapshot.days.paid[day] ?? []
    if (rows.length > 0) revenue.push({ files, row: paidRevenueRow(day, rows) })
  }
  return revenue
}

// ── 처방량 → uis_periods rx ─────────────────────────────

/** 바뀐 처방량 기간 그대로(validateUisRxPayload · 하루/한 주/한 달). 못 지나면 그 파일을 refused로 */
function rxOf(snapshot: UisMergedSnapshot, changed: UisChanged['rxqty'], refused: Set<number>): UisPlan['periods'] {
  const periods: UisPlan['periods'] = []
  const sorted = [...changed].sort((a, b) => compareYmd(a.span.from, b.span.from) || compareYmd(a.span.to, b.span.to))
  for (const { span, files } of sorted) {
    const period = snapshot.rxqty.find((item) => item.from === span.from && item.to === span.to)
    if (period === undefined || eachDay(span).some((day) => isOpen(snapshot, day))) continue
    const payload = uisUnitOf(span.from, span.to) === null ? null : validateUisRxPayload(period.payload)
    if (payload === null) for (const file of files) refused.add(file)
    else periods.push({ files: [...files], kind: 'rx', from: span.from, to: span.to, payload })
  }
  return periods
}

// ── 나이대 → uis_periods age ────────────────────────────

/**
 * 나이대를 다시 셀 날(changed.age — 환자 목록이 덮은 날)마다 그날 patientDays 환자로 하루 줄(AC-11112.3).
 * 칸 합 = 그날 환자 수(생년월일 없음은 열째 칸), newBands = 그날 newMark 환자. 그날 환자가 0명이면 줄이 없다
 */
function ageOf(snapshot: UisMergedSnapshot, changed: readonly UisChangedDay[], refused: Set<number>): UisPlan['periods'] {
  if (changed.length === 0) return []
  const { persons } = peopleOf(snapshot)
  const onDay = new Map<Ymd, Array<{ chart: string; newMark: boolean }>>()
  for (const line of derivePatientDays(snapshot)) {
    const list = onDay.get(line.day)
    if (list === undefined) onDay.set(line.day, [line])
    else list.push(line)
  }
  const periods: UisPlan['periods'] = []
  for (const { day, files } of [...changed].sort((a, b) => compareYmd(a.day, b.day))) {
    const lines = onDay.get(day) ?? []
    if (lines.length === 0 || isOpen(snapshot, day)) continue
    const bands = Array<number>(AGE_ROWS).fill(0)
    const newBands = Array<number>(AGE_ROWS).fill(0)
    for (const line of lines) {
      const at = ageBandOf(persons.get(line.chart)?.birth ?? null, day) // 나이대 규칙은 visitPatients.ts 하나
      bands[at] += 1
      if (line.newMark) newBands[at] += 1
    }
    const newPatients = lines.filter((line) => line.newMark).length
    const payload = validateUisAgePayload({ v: 1, patients: lines.length, newPatients, bands, newBands })
    if (payload === null) for (const file of files) refused.add(file)
    else periods.push({ files: [...files], kind: 'age', from: day, to: day, payload })
  }
  return periods
}

/**
 * 창 메모리 snapshot + 이번 번 changed → 저장 계획(design.md §8). 지금 UisPlan 모양이라 화면이 지금 saveUisPlan으로 보낸다.
 * 검사를 못 지난 줄은 계획에 넣지 않고 그 파일 차례를 refused에 둔다(지금 planUisSave와 같은 뜻)
 */
export function planMergeSave({ snapshot, changed }: UisMergeSaveInput): UisPlan {
  const refused = new Set<number>()
  const stats = statsOf(snapshot, changed.days.daysum, refused)
  const revenue = revenueOf(snapshot, changed.days)
  const periods = [...rxOf(snapshot, changed.rxqty, refused), ...ageOf(snapshot, changed.age, refused)]
  return { stats, revenue, periods, refused: [...refused].sort(byNumber) }
}
