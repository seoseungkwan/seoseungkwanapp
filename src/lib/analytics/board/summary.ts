import { createPatientIds } from '@/lib/parsers/bit/patientIds'
import type { DateRange } from '@/types/dates'
import { dashed, toFirstVisits, toPatientDays, toPatientPays, toStatsExtra, type StatsRowsData } from '@/workers/stats/helperData'
import { addDays, addMonths, compareYmd, monthOf, monthRange, weekStartOf } from '../dates'
import { groupMatches } from '../groupMatch'
import { docKey } from './docKey'
import type { BoardComputeInput } from './input'

// 요약 탭 합계 셈(spec stats-board design.md §3 · REQ-10010, 환자 자료 구역 — Worker 안에서만).
// 합계만 낸다: 숫자 · 묶음 열쇠 · 원장님 열쇠('d:' + 코드) · 'M/D' 글. 차트번호 · 환자별 날짜 줄은 내지 않는다.
// - peer: 비슷한 병원과 견줄 지표 여섯(AC-10010.6). 칸 이름은 SQL 함수 stats_peer_medians가 읽는 이름 그대로다.
//   visits = 기간 접수 건수 합, newPatients = 신환 날 수(통계 탭 신환 규칙), revenuePerVisit = 환자·날 진료비 합 ÷ 내원(원 미만 버림),
//   perDay = 내원 ÷ 접수가 있는 날 수(소수 첫째 자리 버림),
//   revisit30 = 기간 신환 가운데 자료 끝(불러온 끝 · 어제 중 이른 날) 30일 앞까지 온 사람이 30일 안에 다시 온 몫(%),
//   onceRate = 기간 신환 가운데 첫 내원 뒤 다음 달 말이 자료 끝까지 지난 사람이 그때까지 다시 안 온 몫(%, 32 1회 신환과 한 정의 — AC-10026.5).
//   셀 대상이 없으면 null(지어내지 않음)
// - week: 이번 주 월요일 ~ 어제 묶음마다 건수(AC-10010.2). 환자·날마다 그날 처방 코드로 묶음 규칙(groupMatches, 빼는 처방 · 조건 포함)을
//   보아 맞으면 1건. 열쇠 = 통계 탭 묶음 열쇠(RxGroupDef.id = groupKey = stats_group_goals.grp). 불러온 줄이 이번 주를 덮지 않으면 null
// - docs: 접수 원장님(접수 줄 진료의 코드, 열쇠 key = docKey(코드))마다 지금 기간 · 비교 기간 내원 · 신환 · 매출(원장님 거르기용, AC-10010.1).
//   내원 = 그 원장님 접수 줄 수, 신환 = 첫 내원일에 그 원장님 접수 줄이 있는 신환, 매출 = 환자·날 진료비를 그날 그 환자 접수 줄의
//   null 아닌 가장 작은 진료의 코드에 더함(doctorStats와 같은 규칙). 금액 줄이 없는 답이면 매출 null, 접수 줄이 없는 옛 답이면 빈 목록

export const PEER_METRICS = ['visits', 'newPatients', 'revenuePerVisit', 'revisit30', 'onceRate', 'perDay'] as const
export type PeerMetric = (typeof PEER_METRICS)[number]
export type SummaryPeer = Record<PeerMetric, number | null>
export type SummaryCount = { visits: number; newPatients: number; revenue: number | null }
/** key = 원장님 열쇠 docKey(코드) — 모든 탭과 같은 꼴(AC-10026.1) */
export type SummaryDoc = { key: string; now: SummaryCount; prev: SummaryCount | null }
/** from · to = 'M/D', groups = 묶음 열쇠 → 이번 주 건수 */
export type SummaryWeek = { from: string; to: string; groups: Record<string, number> }
export type SummaryTotals = { peer: SummaryPeer; week: SummaryWeek | null; docs: SummaryDoc[] }

const REVISIT_DAYS = 30

const md = (ymd: string) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`
const inside = (day: string, range: DateRange) => compareYmd(day, range.from) >= 0 && compareYmd(day, range.to) <= 0
const minYmd = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)
/** 비율(0~1) → % 소수 첫째 자리 버림 */
const pctOne = (part: number, whole: number) => (whole > 0 ? Math.floor((part * 1000) / whole) / 10 : null)

type Visit = { p: number; d: string; receptions: number; first: boolean }

/** 환자 → 온 날(정렬) */
function visitDays(visits: readonly Visit[]): Map<number, string[]> {
  const out = new Map<number, string[]>()
  for (const { p, d } of visits) {
    const list = out.get(p)
    if (list === undefined) out.set(p, [d])
    else list.push(d)
  }
  for (const list of out.values()) list.sort(compareYmd)
  return out
}

function peerOf(range: DateRange, end: string, visits: readonly Visit[], days: Map<number, string[]>, firsts: ReadonlyMap<number, string>, pays: ReturnType<typeof toPatientPays>): SummaryPeer {
  let count = 0
  let newPatients = 0
  const worked = new Set<string>()
  for (const visit of visits) {
    if (!inside(visit.d, range)) continue
    count += visit.receptions
    if (visit.receptions > 0) worked.add(visit.d)
    if (visit.first) newPatients++
  }
  let revenue: number | null = null
  if (pays !== null) {
    revenue = 0
    for (const pay of pays) if (inside(pay.d, range)) revenue += pay.amount
  }

  const revisitLast = addDays(end, -REVISIT_DAYS)
  let revisitCohort = 0
  let revisited = 0
  let onceCohort = 0
  let once = 0
  for (const [patient, first] of firsts) {
    if (!inside(first, range)) continue
    const seen = days.get(patient) ?? []
    if (compareYmd(first, revisitLast) <= 0) {
      revisitCohort++
      const limit = addDays(first, REVISIT_DAYS)
      if (seen.some((day) => compareYmd(day, first) > 0 && compareYmd(day, limit) <= 0)) revisited++
    }
    // 1회 신환(32와 한 정의): 첫 내원 뒤 다음 달 말까지 다시 오지 않음. 다음 달 말이 자료 끝을 넘으면 아직 셀 수 없다
    const nextEnd = monthRange(addMonths(monthOf(first), 1)).to
    if (compareYmd(nextEnd, end) <= 0) {
      onceCohort++
      if (!seen.some((day) => compareYmd(day, first) > 0 && compareYmd(day, nextEnd) <= 0)) once++
    }
  }

  return {
    visits: count,
    newPatients,
    revenuePerVisit: revenue === null || count === 0 || revenue < 0 ? null : Math.trunc(revenue / count),
    revisit30: pctOne(revisited, revisitCohort),
    onceRate: pctOne(once, onceCohort),
    perDay: worked.size === 0 ? null : Math.floor((count * 10) / worked.size) / 10,
  }
}

function weekOf(input: BoardComputeInput, data: StatsRowsData, end: string): SummaryWeek | null {
  const yesterday = addDays(input.today, -1)
  const from = weekStartOf(yesterday)
  if (compareYmd(data.from, from) > 0 || compareYmd(end, yesterday) < 0) return null
  const week = { from, to: yesterday }
  // 환자 · 날 → 그날 처방 코드(이번 주만)
  const codes = new Map<string, string[]>()
  for (const [chart, day, code] of data.rows) {
    const date = dashed(day)
    if (!inside(date, week)) continue
    const key = `${chart.trim()}|${date}`
    const list = codes.get(key)
    if (list === undefined) codes.set(key, [code])
    else list.push(code)
  }
  const groups: Record<string, number> = {}
  for (const def of input.groups) {
    let n = 0
    for (const list of codes.values()) if (groupMatches(def, list)) n++
    groups[def.id] = n
  }
  return { from: md(from), to: md(yesterday), groups }
}

type DocTally = { visits: number; newPatients: Set<number>; revenue: number }

function docsOf(input: BoardComputeInput, extra: NonNullable<ReturnType<typeof toStatsExtra>>, firsts: ReadonlyMap<number, string>, pays: ReturnType<typeof toPatientPays>): SummaryDoc[] {
  // 환자 · 날 → 그날 접수 줄의 null 아닌 가장 작은 진료의 코드
  const doctorOn = new Map<string, string>()
  for (const { p, d, doc } of extra.visits) {
    if (p < 0 || doc === null) continue
    const key = `${p}|${d}`
    const seen = doctorOn.get(key)
    if (seen === undefined || doc < seen) doctorOn.set(key, doc)
  }
  const tally = (range: DateRange): Map<string, DocTally> => {
    const out = new Map<string, DocTally>()
    const of = (doc: string) => {
      let row = out.get(doc)
      if (row === undefined) {
        row = { visits: 0, newPatients: new Set(), revenue: 0 }
        out.set(doc, row)
      }
      return row
    }
    for (const { p, d, doc } of extra.visits) {
      if (doc === null || !inside(d, range)) continue
      const row = of(doc)
      row.visits++
      if (p >= 0 && firsts.get(p) === d) row.newPatients.add(p)
    }
    if (pays !== null) {
      for (const { p, d, amount } of pays) {
        if (!inside(d, range)) continue
        const doc = doctorOn.get(`${p}|${d}`)
        if (doc !== undefined) of(doc).revenue += amount
      }
    }
    return out
  }
  const countOf = (row: DocTally | undefined): SummaryCount => ({
    visits: row?.visits ?? 0,
    newPatients: row?.newPatients.size ?? 0,
    revenue: pays === null ? null : (row?.revenue ?? 0),
  })
  const now = tally(input.range)
  const prev = input.prev === null ? null : tally(input.prev)
  // 열쇠는 docKey — 숫자만 5자리 넘는 코드도 빼지 않는다(AC-10026.1)
  const codes = [...new Set([...now.keys(), ...(prev?.keys() ?? [])])].filter((code) => code.length > 0).sort()
  return codes.map((code) => ({ key: docKey(code), now: countOf(now.get(code)), prev: prev === null ? null : countOf(prev.get(code)) }))
}

export function computeSummary(input: BoardComputeInput): SummaryTotals | null {
  const data = input.rows
  const ids = createPatientIds()
  const visits: Visit[] = toPatientDays(data, ids).map((line) => ({ p: line.patient, d: line.date, receptions: line.receptions, first: line.firstVisit }))
  const firsts = toFirstVisits(data, ids)
  const pays = toPatientPays(data, ids)
  const extra = toStatsExtra(data, ids)
  const end = minYmd(data.to, addDays(input.today, -1))
  const days = visitDays(visits)
  return {
    peer: peerOf(input.range, end, visits, days, firsts, pays),
    week: weekOf(input, data, end),
    docs: extra === null ? [] : docsOf(input, extra, firsts, pays),
  }
}
