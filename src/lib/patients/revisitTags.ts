import { addDays, compareYmd, isYmd } from '@/lib/analytics/dates'
import { BridgeError, isRecord } from '@/lib/bridge/protocol'
import { paramsErrors, readRule } from '@/lib/revisit/tags'
import type { FollowupRow, RecallRow } from '@/types/patients'
import type { FuParams, LapsedParams, RecallParams, RevisitRxGroup, RevisitTagDraft, RevisitTagRule, RxParams } from '@/types/revisit'
import { LAPSED_BUCKETS, lastRxOf, monthsBack } from './lapsed'
import { badReply, compactToYmd, optionalText } from './reservations'

// 리비짓 꼬리표 판정(spec revisit-sync REQ-9709, design.md 3-3) [환자 자료 구역]. revisit Worker 안에서만 돈다.
// 켜진 꼬리표 규칙과 환자 탭이 이미 만드는 보기 줄(F/U · 정기 주사)·도우미 lastvisit 줄로 '차트번호 → 꼬리표 번호' 표를 만든다.
// 계산은 환자 탭과 같은 함수를 쓴다(장기 미방문 경계 monthsBack, 처방 묶음 겹침 lastRxOf). 날짜 계산은 lib/analytics/dates.ts로만 한다

/** 도우미 contact.targets {kind:'lastvisit'} 한 줄(AC-9714.1). last는 마지막 센 접수일 YYYY-MM-DD, days는 내원한 날 수(1 이상) */
export type LastVisitRow = { chart: string; last: string; days: number; rx: { code: string; name: string | null }[] }

type Facts = {
  today: string
  groups: readonly RevisitRxGroup[]
  followup: readonly FollowupRow[]
  recall: readonly RecallRow[]
  lastVisits: readonly LastVisitRow[]
}
export type RevisitTagsInput = Facts & { rules: readonly RevisitTagRule[] }
export type RevisitTagsResult = { tagNames: string[]; tags: Record<string, number[]>; counts: Record<string, number> }

// 마지막 진료 처방은 도우미가 20개까지 보낸다(장기 미방문과 같다)
const RX_MAX = 20
// 도우미 revisit.push가 받는 차트 수(RevisitPayload.MaxCharts)
const CHARTS_MAX = 50_000
const TAGS_FAILED = 'E-REVISIT-TAGS'
// 장기 미방문 명단이 빼는 경계(2년). 명단 묶음의 가장 긴 끝과 같다
const LAPSED_OLDEST = Math.max(...LAPSED_BUCKETS.map((b) => b.long))
// 장기 미방문은 두 번 이상 온 분만(장기 미방문 명단의 Days>=2와 같다)
const LAPSED_MIN_DAYS = 2

const chartOf = (chart: string) => chart.trim()

// ── 답 읽기(AC-9714.1) ──────────────────────────────────

const isDay = (x: unknown): x is string => typeof x === 'string' && isYmd(x)

// 처방 하나 [코드, 이름|null]. 빈 이름은 없는 것으로 본다(장기 미방문 readRx와 같다)
function readRx(cell: unknown): LastVisitRow['rx'][number] {
  if (!Array.isArray(cell) || cell.length !== 2) return badReply()
  const [code, name] = cell as unknown[]
  if (typeof code !== 'string' || !code.trim()) return badReply()
  return { code: code.trim(), name: optionalText(name) || null }
}

// 줄: [차트번호, 마지막 내원일 YYYYMMDD, 내원한 날 수, 마지막 진료 처방 [[코드, 이름|null], …]]
function readRow(row: unknown, range: { from: string; to: string }, charts: Set<string>): LastVisitRow {
  if (!Array.isArray(row) || row.length !== 4) return badReply()
  const [chartCell, lastCell, days, rx] = row as unknown[]
  if (typeof chartCell !== 'string' || !chartCell.trim() || typeof lastCell !== 'string') return badReply()
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 1) return badReply()
  if (!Array.isArray(rx) || rx.length > RX_MAX) return badReply()
  const last = compactToYmd(lastCell) ?? badReply()
  if (compareYmd(last, range.from) < 0 || compareYmd(last, range.to) > 0) return badReply()
  // 환자마다 한 줄이다
  const chart = chartOf(chartCell)
  if (charts.has(chart)) return badReply()
  charts.add(chart)
  return { chart, last, days, rx: rx.map(readRx) }
}

/**
 * 도우미 contact.targets {kind:'lastvisit'} 답 {v:1, kind, from, to, today, rows}. 오늘 접수도 센다(to ≤ 오늘).
 * 물어본 기간(expect)과 다르거나 · 줄이 기간 밖이거나 · 모양이 약속과 다르면 E-BRIDGE-BAD-REPLY로 던진다(환자 값을 싣지 않는다)
 */
export function readLastVisits(json: unknown, expect: { from: string; to: string }): LastVisitRow[] {
  if (!isRecord(json) || json.v !== 1 || json.kind !== 'lastvisit') return badReply()
  const { from, to, today, rows } = json
  if (!isDay(from) || !isDay(to) || !isDay(today) || compareYmd(from, to) > 0 || compareYmd(to, today) > 0 || !Array.isArray(rows)) return badReply()
  if (from !== expect.from || to !== expect.to) return badReply()
  const charts = new Set<string>()
  return (rows as unknown[]).map((row) => readRow(row, { from, to }, charts))
}

// ── 판정(AC-9709.2~9709.5) ──────────────────────────────

/** 오늘부터 days일 안(T ~ T+days−1) */
const within = (day: string, today: string, days: number) => compareYmd(day, today) >= 0 && compareYmd(day, addDays(today, days - 1)) <= 0

function fuCharts(p: FuParams, f: Facts): Set<string> {
  const out = new Set<string>()
  for (const row of f.followup) {
    if (row.plan !== '예정' && !(p.cond && row.plan === '조건부')) continue
    if (p.split !== 'all' && row.visitKind !== p.split) continue
    if (within(row.next, f.today, p.days)) out.add(chartOf(row.chart))
  }
  return out
}

function recallCharts(p: RecallParams, f: Facts): Set<string> {
  const out = new Set<string>()
  for (const row of f.recall) {
    if (p.rule !== 'all' && row.ruleId !== p.rule) continue
    if (within(row.due, f.today, p.days) || (p.past && compareYmd(row.due, f.today) < 0)) out.add(chartOf(row.chart))
  }
  return out
}

// monthsBack(T, 24) < 마지막 내원 ≤ monthsBack(T, k) · 내원한 날 2 이상(장기 미방문 명단 bucketOf와 같은 경계)
function lapsedCharts(p: LapsedParams, f: Facts): Set<string> {
  const oldest = monthsBack(f.today, LAPSED_OLDEST)
  const edge = monthsBack(f.today, p.months)
  const out = new Set<string>()
  for (const row of f.lastVisits) {
    if (row.days >= LAPSED_MIN_DAYS && compareYmd(row.last, oldest) > 0 && compareYmd(row.last, edge) <= 0) out.add(chartOf(row.chart))
  }
  return out
}

// 마지막 진료 처방이 묶음 코드와 하나라도 같다(대소문자 무시, lastRxOf). 묶음을 못 찾으면 아무도 없다. 내원 날 수와 상관없다
function rxCharts(p: RxParams, f: Facts): Set<string> {
  const out = new Set<string>()
  const group = f.groups.find((g) => g.id === p.group)
  if (!group) return out
  const only = [{ name: group.name, codes: group.codes }]
  for (const row of f.lastVisits) {
    if (lastRxOf(row.rx, only).groups.length > 0) out.add(chartOf(row.chart))
  }
  return out
}

/** 조건 하나에 맞는 차트(앞뒤 빈칸 뺀 차트번호, 빈 글 없음). 모양을 이미 본 조건만 받는다(kind와 params가 짝이 맞음) */
function chartsFor(rule: Pick<RevisitTagDraft, 'kind' | 'params'>, f: Facts): Set<string> {
  let charts: Set<string>
  switch (rule.kind) {
    case 'fu':
      charts = fuCharts(rule.params as FuParams, f)
      break
    case 'recall':
      charts = recallCharts(rule.params as RecallParams, f)
      break
    case 'lapsed':
      charts = lapsedCharts(rule.params as LapsedParams, f)
      break
    case 'rx':
      charts = rxCharts(rule.params as RxParams, f)
      break
  }
  charts.delete('')
  return charts
}

/**
 * 켜진 꼬리표 규칙으로 판정한다(AC-9709.1). tagNames = 켜진 규칙 이름(sort 차례, 같으면 받은 차례),
 * tags = 차트번호 → tagNames 자리 번호(오름차순 · 겹침 없음 · 꼬리표 없는 차트는 없음), counts = 규칙 id → 붙은 분 수.
 * 꺼진 규칙 · 모르는 모양의 규칙(readRule이 못 읽음)은 빼고 판정한다(AC-9709.6). 붙은 차트가 50,000을 넘으면 E-REVISIT-TAGS로 던진다
 */
export function revisitTags(input: RevisitTagsInput): RevisitTagsResult {
  const active = input.rules
    .map((rule) => readRule(rule))
    .filter((rule): rule is RevisitTagRule => rule !== null && rule.enabled)
    .map((rule, order) => ({ rule, order }))
    .sort((a, b) => a.rule.sort - b.rule.sort || a.order - b.order)
    .map(({ rule }) => rule)

  const tagged = new Map<string, number[]>()
  const counts: [string, number][] = []
  active.forEach((rule, index) => {
    const charts = chartsFor(rule, input)
    counts.push([rule.id, charts.size])
    for (const chart of charts) {
      const list = tagged.get(chart)
      if (list) list.push(index)
      else tagged.set(chart, [index])
    }
  })
  if (tagged.size > CHARTS_MAX) throw new BridgeError(TAGS_FAILED)
  // Object.fromEntries는 '__proto__' 같은 열쇠도 제 칸으로 둔다
  return { tagNames: active.map((rule) => rule.name), tags: Object.fromEntries(tagged), counts: Object.fromEntries(counts) }
}

/**
 * 편집기 규칙 하나에 지금 맞는 분 수(AC-9708.6 '지금 이 조건에 맞는 분 n명'). 켜기 · 이름은 보지 않고 조건으로만 센다.
 * 모르는 모양의 조건이면 0명
 */
export function countRule(input: Facts & { rule: RevisitTagDraft }): number {
  const { rule } = input
  if (paramsErrors(rule.kind, rule.params).length > 0) return 0
  return chartsFor(rule, input).size
}
