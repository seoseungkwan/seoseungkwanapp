import { groupKey } from '@/components/stats/treatmentView'
import type { FateRow, FreshCounts, RetentionTotals, Split } from '@/lib/analytics/board/retention'
import type { RxTotals } from '@/lib/analytics/board/rx'
import { addDays } from '@/lib/analytics/dates'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import { josa } from '@/lib/calendar/josa'
import type { CalSlotRow } from '@/types/calendar'
import type { ClinicInput, MonthBoard } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import type { InjCell, InjCohortCell, InjWeekSaved } from '@/types/injWeek'
import type { Why } from './forecast'
import { oneText } from './metrics'
import { sumOf, type KindSum, type SunapSum } from './period'

// 환자 진료 과정(spec consulting REQ-13212, design.md §10): 신환이 어디서 끊기는지 · 블락 다시 받음 · 치료 흐름 · 원장님별 행방 · 예약.
// 저장된 합계로만 본다(환자 한 사람의 길은 의원 PC 밖으로 나오지 않는다). 자료마다 세는 사람이 달라서 단계마다 그 단계의 분모를 적고,
// 모르는 단계는 0으로 치지 않고 빼고 까닭을 준다. 치료가 끝나서 안 온 것인지는 알 수 없어 '나쁘다'고 쓰지 않는다

/** 저장본 조각. BoardData라면 range = period.range, prev = period.prev, retention · rx = slices.<탭>.totals */
export type JourneyParts = {
  range: DateRange
  prev?: DateRange | null
  retention: RetentionTotals | null
  rx: Pick<RxTotals, 'all' | 'byDoc'> | null
  inj: readonly InjWeekSaved[] // 주사 저장본(달마다)
  slots: readonly CalSlotRow[] | null // 예약 한 건마다(admin_calendar_rows, mark가 있는 줄). 다시 예약을 보려면 기간 끝 뒤 14일까지 읽는다. 못 읽었으면 null
  doctor?: string | null // 원장님 열쇠('d:…'). 단계 · 치료 흐름 · 치료별 재방문을 그 원장님 신환으로 거른다
}

export type StepId = 'fresh' | 'firstDay' | 'booked' | 'back30'
export type Step = {
  id: StepId
  name: string
  base: number | null // 이 단계의 분모(누구 가운데). 첫 단계는 null
  baseText: string
  n: number
  rate: number | null // %
  lost: number | null // 분모 − 사람 수
  prevRate: number | null // 앞 기간 비율
  change: number | null // %p
  few: boolean // 분모가 10명이 안 됨
  counted: boolean // '끊긴 단계' 견주기에 넣는가. 첫날 치료를 안 받은 것은 끊긴 것이 아니라 넣지 않는다
  text: string
}
export type Funnel = {
  steps: Step[]
  skipped: { id: StepId; name: string; why: string }[]
  linked: boolean // 모든 단계가 같은 신환 무리인가. 거짓이면 이어진 깔때기로 그리지 않는다
  worst: { id: StepId; text: string } | null
}
/** 묶음(블락)을 받은 신환. null = 옛 저장본이라 모름. back = 다음 달 말까지 다시 받은 사람, repeat = 다시 받은 분의 평균 횟수, gap = 첫날부터 두 번째까지 평균 날 수 */
export type BlockCell = {
  fresh: number
  first: number // 첫날 받음
  later: number | null // 첫날은 안 받고 뒤에 받음
  backInMonth: number | null // 첫날 받은 분 가운데 그 달 안에 다시 받음
  back: number | null
  backRate: number | null
  repeat: number | null
  gap: number | null
}
export type BlockMonth = { month: string; partial: boolean; until: string; all: BlockCell; doctors: ({ name: string } & BlockCell)[] }
export type BlockPath = { group: string; months: BlockMonth[]; total: BlockCell | null; text: string } // total = 덜 지난 달을 뺀 합
export type Move = { from: string; fromName: string; to: string; toName: string; n: number; base: number; rate: number; text: string }
export type Moves = { starts: { key: string; name: string; n: number }[]; rows: Move[] }
/** 치료 하나의 재방문(첫날 받은 신환이 같은 치료를 다시)과 회차 간격(1→2 · 2→3 · 3→4 · 4→5회 가운데값, 일) */
export type TreatmentRow = {
  key: string
  name: string
  cohort: number | null
  back7: number | null
  back14: number | null
  back30: number | null
  rate: number | null
  once: number | null // 자료 끝까지 다시 안 받음
  started: number | null // 기간 안에 그 치료를 새로 시작한 환자
  steps: (number | null)[]
  gap: number | null
}
export type Fate = FateRow & { sameRate: number | null; otherRate: number | null; noneRate: number | null }
export type Fates = { rows: Fate[]; total: Fate; unnamed: number; single: boolean; shifted: boolean; text: string }
export type BackWithin = { days: 7 | 14 | 30; n: number; back: number; rate: number | null }
export type Bookings = {
  noshow: { n: number; noshow: number; cancel: number; noshowRate: number; cancelRate: number; kinds: KindSum[] } | Why
  comeBack: BackWithin[] | Why // 안 온 예약 뒤 다시 옴
  rebook: { n: number; back: number; rate: number } | Why // 취소 뒤 14일 안 다시 예약
  noNext: { n: number; base: number; rate: number; days: number } | Why // 다음 예약 없이 간 신환
}
export type Journey = {
  funnel: Funnel | Why
  blockPath: BlockPath | Why
  moves: Moves | Why
  treatments: TreatmentRow[] | Why
  fates: Fates | Why
  bookings: Bookings
  checks: string[] // 확인해 볼 것
  caveats: string[] // 이 숫자를 읽을 때 알아 둘 것
}

const FEW = 10 // 이보다 적은 무리는 견주지 않는다
const REBOOK_DAYS = 14
const NO_BOARD = '이 기간 통계 저장본이 아직 없어요'
const NO_SUNAP = '마감한 수납일지가 없어서 셀 수 없어요'
const NO_FRESH = '이 기간에 처음 온 환자 숫자가 아직 없어요'

const count = (n: number) => `${oneText(n)}명`
const pct = (n: number) => `${oneText(n)}%`
const rateOf = (n: number, base: number): number | null => (base > 0 ? (n / base) * 100 : null)
const within = (day: string, { from, to }: DateRange) => day >= from && day <= to
const failed = (value: object): value is Why => 'why' in value

/** 달 저장본에서 원장님 열쇠 → 이름(가장 새 이름). 원장님 고르기에 쓴다 */
export function doctorNames(months: readonly MonthBoard[]): Map<string, string> {
  return new Map(months.flatMap((m) => m.doctors.flatMap((d) => (d.key === null || d.name === NO_DOCTOR ? [] : [[d.key, d.name] as const]))))
}

function groupNames(input: ClinicInput): Map<string, string> {
  const names = new Map<string, string>()
  for (const group of input.facts?.groups ?? []) {
    const key = groupKey(group.codes, group)
    if (group.codes.length > 0 && !names.has(key)) names.set(key, group.name)
  }
  return names
}

// ── 신환이 어디서 끊기나 ──────────────────────────────────────

type Pool = { all: FreshCounts; byRx: Record<string, FreshCounts>; before: Omit<Pool, 'before' | 'shifted'> | null; shifted: boolean }

/** 첫 내원 뒤 30일이 지난 신환 무리. 짧은 기간이라 거의 없으면 앞 기간 무리를 쓴다(통계 탭 '최근 30일'과 같은 규칙) */
function poolOf({ retention, doctor }: JourneyParts): Pool | null {
  if (retention === null) return null
  const pick = (split: Split<FreshCounts> | null) => {
    const all = split === null ? undefined : doctor ? split.byDoc[doctor] : split.all
    return all === undefined || split === null || all.n === 0 ? null : { all, byRx: (doctor ? split.byDocRx[doctor] : split.byRx) ?? {} }
  }
  const [cur, prev] = [pick(retention.fresh.cur), pick(retention.fresh.prev)]
  if (prev !== null && prev.all.n >= FEW && (cur === null || cur.all.n < FEW)) return { ...prev, before: null, shifted: true }
  return cur === null ? null : { ...cur, before: prev, shifted: false }
}

type Source = 'pool' | 'days' | 'sunap' | 'inj'
type Found = { who: Source; n: number; base: number; baseText: string; prevRate: number | null; name?: string }

function funnelOf(input: ClinicInput, parts: JourneyParts, names: ReadonlyMap<string, string>): Funnel | Why {
  const doctor = parts.doctor ?? null
  const sum = sumOf(input.series, parts.range, input.facts, input.today)
  const before = parts.prev ? sumOf(input.series, parts.prev, input.facts, input.today) : null
  const pool = poolOf(parts)
  const poolText = (n: number) => `첫 내원 뒤 30일이 지난 ${pool?.shifted ? '앞 기간 ' : ''}신환 ${count(n)}`
  const sunapText = (s: SunapSum) => `수납일지를 마감한 ${s.days}일의 신환 ${count(s.fresh)}`
  const sunapRate = (s: SunapSum | null | undefined, key: 'rsvFresh' | 'blockFresh') => (s && s.fresh >= FEW ? rateOf(s[key], s.fresh) : null)

  const total = doctor ? (pool?.all.n ?? 0) : (sum.fresh ?? pool?.all.n ?? 0)
  if (total === 0) return { why: doctor ? '첫 내원 뒤 30일이 지난 이 원장님 신환이 아직 없어요. 더 긴 기간을 골라 보세요' : NO_FRESH }
  const fromDays = !doctor && sum.fresh !== null
  const steps: Step[] = [{
    id: 'fresh', name: '신환', base: null, baseText: fromDays ? '이 기간에 처음 온 환자' : poolText(total), n: total, rate: null, lost: null,
    prevRate: null, change: null, few: total < FEW, counted: false, text: fromDays ? `처음 온 환자가 ${count(total)}이에요` : `첫 내원 뒤 30일이 지난 신환이 ${count(total)}이에요`,
  }]
  const used: Source[] = [fromDays ? 'days' : 'pool']
  const skipped: Funnel['skipped'] = []
  const add = (id: StepId, name: string, found: Found | Why, textOf: (n: string, base: string) => string) => {
    if (failed(found)) {
      skipped.push({ id, name, why: found.why })
      return
    }
    const rate = rateOf(found.n, found.base) ?? 0
    used.push(found.who)
    steps.push({
      id, name: found.name ?? name, base: found.base, baseText: found.baseText, n: found.n, rate, lost: found.base - found.n, prevRate: found.prevRate,
      change: found.prevRate === null ? null : rate - found.prevRate, few: found.base < FEW, counted: id !== 'firstDay', text: textOf(count(found.n), count(found.base)),
    })
  }

  const key = input.facts?.blockKey ?? null
  const block = (key && names.get(key)) || '블락'
  const firstName = (name: string) => `첫날 ${name} 받음`
  const firstDay = (): Found | Why => {
    const lines = (doctor ? parts.rx?.byDoc[doctor] : parts.rx?.all)?.lines
    const hit = key && pool ? (pool.byRx[key]?.n ?? (lines?.[key] ? 0 : null)) : null
    if (pool && key && hit !== null) {
      const prev = pool.before
      return { who: 'pool', n: hit, base: pool.all.n, baseText: poolText(pool.all.n), prevRate: prev && prev.all.n >= FEW && prev.byRx[key] ? rateOf(prev.byRx[key].n, prev.all.n) : null }
    }
    if (doctor) return { why: `이 저장본은 원장님별 첫날 ${block}${josa(block, '을/를')} 세지 않았어요` }
    if (sum.sunap && sum.sunap.fresh > 0) return { who: 'sunap', n: sum.sunap.blockFresh, base: sum.sunap.fresh, baseText: sunapText(sum.sunap), prevRate: sunapRate(before?.sunap, 'blockFresh') }
    const saved = injOf(input, parts).filter((s) => s.page.cohort && s.page.month.from <= parts.range.to && s.page.month.last >= parts.range.from)
    const fresh = saved.reduce((s, x) => s + (x.page.cohort?.total.fresh ?? 0), 0)
    if (fresh === 0) return { why: '첫날 무슨 치료를 받았는지는 수납일지나 주사 저장본이 있어야 알 수 있어요' }
    return { who: 'inj', name: firstName(saved[0].group), n: saved.reduce((s, x) => s + (x.page.cohort?.total.grpFirst ?? 0), 0), base: fresh, baseText: `주사 저장본 ${saved.length}달의 신환 ${count(fresh)}`, prevRate: null }
  }
  add('firstDay', firstName(block), firstDay(), (n, base) => `신환 ${base} 가운데 ${n}이 첫날 ${block}${josa(block, '을/를')} 받았어요`)

  const booked = (): Found | Why => {
    if (doctor) return { why: '수납일지 예약은 원장님별로 나뉘어 있지 않아요' }
    if (!sum.sunap || sum.sunap.fresh === 0) return { why: NO_SUNAP }
    return { who: 'sunap', n: sum.sunap.rsvFresh, base: sum.sunap.fresh, baseText: sunapText(sum.sunap), prevRate: sunapRate(before?.sunap, 'rsvFresh') }
  }
  add('booked', '다음 예약 잡음', booked(), (n, base) => `신환 ${base} 가운데 ${n}이 다음 예약을 잡고 갔어요`)

  const back30 = (): Found | Why => {
    if (pool) {
      const prev = pool.before
      return { who: 'pool', n: pool.all.d30, base: pool.all.n, baseText: poolText(pool.all.n), prevRate: prev && prev.all.n >= FEW ? rateOf(prev.all.d30, prev.all.n) : null }
    }
    const cohort = sum.cohort[30]
    if (doctor || cohort.n === 0) return { why: '처음 온 환자가 없거나 30일이 아직 다 지나지 않았어요' }
    const was = before?.cohort[30]
    return { who: 'days', n: cohort.back, base: cohort.n, baseText: `첫 내원 뒤 30일이 지난 신환 ${count(cohort.n)}`, prevRate: was && was.n >= FEW ? rateOf(was.back, was.n) : null }
  }
  add('back30', '30일 안에 다시 옴', back30(), (n, base) => `신환 ${base} 가운데 ${n}이 30일 안에 다시 왔어요`)

  const judged = steps.filter((s) => s.counted && !s.few && (s.lost ?? 0) > 0)
  const low = judged.reduce<Step | null>((best, s) => (best === null || (s.rate ?? 0) < (best.rate ?? 0) ? s : best), null)
  const cut = low && `가장 많이 끊기는 곳은 ‘${low.name}’이에요. ${count(low.base ?? 0)} 가운데 ${count(low.lost ?? 0)}(${pct(100 - (low.rate ?? 0))})`
  const worst = low && { id: low.id, text: `${cut}이 ${low.id === 'booked' ? '다음 예약 없이 갔어요' : '30일 안에 오지 않았어요'}` }
  return { steps, skipped, linked: new Set(used).size === 1, worst }
}

// ── 블락 받은 신환(주사 저장본) ─────────────────────────────────

/** 수납일지가 쓰는 블락 묶음의 저장본, 없으면 달이 가장 많은 묶음. 달 차례 */
function injOf(input: ClinicInput, { inj }: JourneyParts): InjWeekSaved[] {
  const groups = new Map<string, InjWeekSaved[]>()
  for (const saved of inj) groups.set(saved.grp, [...(groups.get(saved.grp) ?? []), saved])
  const rows = groups.get(input.facts?.blockKey ?? '') ?? [...groups.values()].sort((a, b) => b.length - a.length)[0] ?? []
  return [...rows].sort((a, b) => (a.month < b.month ? -1 : 1))
}

/** 여러 칸의 합. 칸을 모르는 저장본은 그 칸의 분모에서도 뺀다 */
function blockCell(cells: readonly { cohort: InjCohortCell | undefined; inj: InjCell | undefined }[]): BlockCell {
  const add = (pick: (c: (typeof cells)[number]) => number | undefined) => {
    const known = cells.map(pick).filter((v): v is number => v !== undefined)
    return known.length === 0 ? null : known.reduce((s, v) => s + v, 0)
  }
  const followed = cells.flatMap(({ cohort: c }) => (c?.firstBack === undefined ? [] : [c]))
  const sum = (pick: (c: InjCohortCell) => number) => followed.reduce((s, c) => s + pick(c), 0)
  const back = followed.length === 0 ? null : sum((c) => c.firstBack ?? 0)
  return {
    fresh: add((c) => c.cohort?.fresh ?? c.inj?.fresh) ?? 0,
    first: add((c) => c.cohort?.grpFirst ?? c.inj?.freshInj) ?? 0,
    later: add((c) => c.cohort && c.cohort.grpFresh - c.cohort.grpFirst),
    backInMonth: add((c) => (c.inj?.once === undefined ? undefined : c.inj.freshInj - c.inj.once)),
    back,
    backRate: back === null ? null : rateOf(back, sum((c) => c.grpFirst)),
    repeat: back ? sum((c) => c.firstRepeat ?? 0) / back : null,
    gap: back ? sum((c) => c.firstGap ?? 0) / back : null,
  }
}

const sumInj = (cells: readonly InjCell[]): InjCell | undefined =>
  cells.length === 0 ? undefined : cells.reduce((a, b) => ({ ...a, fresh: a.fresh + b.fresh, freshInj: a.freshInj + b.freshInj, once: a.once === undefined || b.once === undefined ? undefined : a.once + b.once }))

function blockPathOf(input: ClinicInput, parts: JourneyParts): BlockPath | Why {
  const saved = injOf(input, parts)
  if (saved.length === 0) return { why: '주사 저장본이 아직 없어요. 그 의원 비트 컴퓨터에서 웹앱을 열면 저장돼요' }
  const months = saved.map(({ month, page }): BlockMonth => {
    const { cohort } = page
    const names = cohort ? cohort.doctors.map((d) => d.name) : [...new Set(page.month.doctors.filter((d) => d.total.fresh > 0).map((d) => d.name))]
    const injFor = (name: string) => sumInj(page.month.doctors.filter((d) => d.name === name).map((d) => d.total))
    return {
      month,
      partial: cohort ? cohort.to < cohort.last : page.month.to < page.month.last,
      until: cohort?.to ?? page.month.to,
      all: blockCell([{ cohort: cohort?.total, inj: page.month.total }]),
      doctors: names.map((name) => ({ name, ...blockCell([{ cohort: cohort?.doctors.find((d) => d.name === name)?.cell, inj: injFor(name) }]) })),
    }
  })
  const done = saved.filter((_, i) => !months[i].partial)
  const total = done.length === 0 ? null : blockCell(done.map(({ page }) => ({ cohort: page.cohort?.total, inj: page.month.total })))
  const group = saved[saved.length - 1].group
  const known = blockCell(done.filter(({ page }) => page.cohort?.total.firstBack !== undefined).map(({ page }) => ({ cohort: page.cohort?.total, inj: page.month.total })))
  const text =
    known.back === null || known.first === 0
      ? '다시 받았는지까지 다 지난 달이 아직 없어요'
      : `첫날 ${group}${josa(group, '을/를')} 받은 신환 ${count(known.first)} 가운데 ${count(known.back)}이 다음 달 말까지 다시 받았어요${known.gap === null ? '' : `. 두 번째까지 평균 ${oneText(known.gap)}일이에요`}`
  return { group, months, total, text }
}

// ── 치료 흐름 · 치료별 재방문 · 간격 ──────────────────────────────

function movesOf(parts: JourneyParts, names: ReadonlyMap<string, string>): Moves | Why {
  if (parts.rx === null) return { why: NO_BOARD }
  const flow = (parts.doctor ? parts.rx.byDoc[parts.doctor] : parts.rx.all)?.flow
  const starts = Object.entries(flow?.base ?? {})
    .flatMap(([key, n]) => (names.has(key) && n > 0 ? [{ key, name: names.get(key) ?? '', n }] : []))
    .sort((a, b) => b.n - a.n)
  if (!flow || starts.length === 0) return { why: '이 기간 첫날 치료 묶음을 받은 신환이 없어요' }
  const rows = Object.entries(flow.pairs).flatMap(([pair, n]): Move[] => {
    const [from, to] = pair.split('>')
    const [fromName, toName] = [names.get(from), names.get(to)]
    const base = flow.base[from] ?? 0
    if (!fromName || !toName || base === 0 || n === 0) return []
    const text = `${fromName}${josa(fromName, '로/으로')} 시작한 신환 ${count(base)} 가운데 ${count(n)}이 다음에 올 때 ${toName}${josa(toName, '을/를')} 새로 받았어요`
    return [{ from, fromName, to, toName, n, base, rate: (n / base) * 100, text }]
  })
  return { starts, rows: rows.sort((a, b) => b.n - a.n || b.rate - a.rate) }
}

function treatmentsOf({ retention, doctor }: JourneyParts, names: ReadonlyMap<string, string>): TreatmentRow[] | Why {
  if (retention === null) return { why: NO_BOARD }
  const again = doctor ? retention.again.cur.byDoc[doctor] : retention.again.cur.all
  const gaps = doctor ? retention.gaps.byDoc[doctor] : retention.gaps.all
  const rows = [...names].flatMap(([key, name]): TreatmentRow[] => {
    const [a, g] = [again?.[key], gaps?.[key]]
    if (!a && !g) return []
    return [{
      key, name, cohort: a?.n ?? null, back7: a?.d7 ?? null, back14: a?.d14 ?? null, back30: a?.d30 ?? null, rate: a ? rateOf(a.d30, a.n) : null, once: a?.once ?? null,
      started: g?.n ?? null, steps: g ? [...g.steps] : [null, null, null, null], gap: g?.median ?? null,
    }]
  })
  return rows.length === 0 ? { why: '이 기간에 치료 묶음을 받은 신환이 없어요' } : rows
}

// ── 원장님별 행방 ────────────────────────────────────────────

const fateOf = (row: FateRow): Fate => ({ ...row, sameRate: rateOf(row.same, row.cohort), otherRate: rateOf(row.other, row.cohort), noneRate: rateOf(row.none, row.cohort) })

function fatesOf({ retention }: JourneyParts): Fates | Why {
  if (retention === null) return { why: NO_BOARD }
  const size = (rows: readonly FateRow[] | undefined) => (rows ?? []).reduce((s, r) => s + r.cohort, 0)
  const [cur, prev] = [retention.fates.cur.all, retention.fates.prev?.all]
  const shifted = size(cur) < FEW && size(prev) >= FEW
  const all = shifted ? (prev ?? []) : cur
  if (size(all) === 0) return { why: '처음 온 환자가 없거나 30일이 아직 다 지나지 않았어요' }
  const total = all.reduce<FateRow>((t, r) => ({ name: '전체', cohort: t.cohort + r.cohort, same: t.same + r.same, other: t.other + r.other, none: t.none + r.none, waiting: t.waiting + r.waiting }), {
    name: '전체', cohort: 0, same: 0, other: 0, none: 0, waiting: 0,
  })
  const rows = all.filter((r) => r.name !== NO_DOCTOR && r.cohort + r.waiting > 0).sort((a, b) => b.cohort - a.cohort)
  const single = rows.length <= 1
  const part = (n: number) => pct(rateOf(n, total.cohort) ?? 0)
  const text = `30일이 지난 신환 ${count(total.cohort)} 가운데 ${single ? '' : `${part(total.same)}는 같은 원장님께, ${part(total.other)}는 다른 원장님께 다시 왔고 `}${part(total.none)}는 30일 안에 오지 않았어요`
  return { rows: rows.map(fateOf), total: fateOf(total), unnamed: size(all.filter((r) => r.name === NO_DOCTOR)), single, shifted, text }
}

// ── 예약 ────────────────────────────────────────────────

function bookingsOf(input: ClinicInput, { range, retention, slots }: JourneyParts): Bookings {
  const sum = sumOf(input.series, range, input.facts, input.today)
  const add = (key: 'n' | 'noshow' | 'cancel') => sum.kinds.reduce((s, k) => s + k[key], 0)
  const n = add('n')
  const noshow: Bookings['noshow'] = n === 0 ? { why: '예약 탭에 이 기간 예약이 없어요' } : { n, noshow: add('noshow'), cancel: add('cancel'), noshowRate: (add('noshow') / n) * 100, cancelRate: (add('cancel') / n) * 100, kinds: sum.kinds }

  const c = retention?.comeBack.cur
  const comeBack: Bookings['comeBack'] = !c
    ? { why: NO_BOARD }
    : c.n7 === 0
      ? { why: '이 기간에 안 온 예약이 없거나 7일이 아직 지나지 않았어요' }
      : ([[7, c.n7, c.k7], [14, c.n14, c.k14], [30, c.n30, c.k30]] as const).map(([days, all, hit]) => ({ days, n: all, back: hit, rate: rateOf(hit, all) }))

  const canceled = (slots ?? []).filter((s) => s.status === 'cancel' && s.mark?.charted && within(s.day, range))
  const old = canceled.filter((s) => s.day <= addDays(input.today, -REBOOK_DAYS))
  const back = old.filter((s) => s.mark?.rebook).length
  const rebook: Bookings['rebook'] =
    slots === null
      ? { why: '예약 한 건마다의 자료를 읽지 못해서 셀 수 없어요' }
      : old.length === 0
        ? { why: canceled.length === 0 ? '이 기간에 취소한 예약이 없어요' : '취소한 뒤 14일이 아직 다 지나지 않았어요' }
        : { n: old.length, back, rate: (back / old.length) * 100 }

  const s = sum.sunap
  const noNext: Bookings['noNext'] = !s || s.fresh === 0 ? { why: NO_SUNAP } : { n: s.fresh - s.rsvFresh, base: s.fresh, rate: ((s.fresh - s.rsvFresh) / s.fresh) * 100, days: s.days }
  return { noshow, comeBack, rebook, noNext }
}

// ── 확인해 볼 것 · 알아 둘 것(치료나 재방문을 늘리라는 말은 쓰지 않는다) ────────

function checksOf(funnel: Journey['funnel'], fates: Journey['fates'], bookings: Bookings): string[] {
  const checks: string[] = []
  const worst = failed(funnel) ? null : (funnel.worst?.id ?? null)
  if (worst === 'booked') checks.push('진료가 끝난 뒤 다음에 볼 날을 누가 어떻게 안내하는지 접수대에서 함께 확인해 봐요')
  if (worst === 'back30') checks.push('30일 안에 오지 않은 분 가운데 경과를 보기로 했던 분이 있었는지 차트에서 확인해 봐요')
  if (!failed(funnel)) {
    const fell = funnel.steps.find((s) => s.counted && !s.few && (s.change ?? 0) <= -5)
    if (fell) checks.push(`‘${fell.name}’ 비율이 앞 기간보다 ${oneText(-(fell.change ?? 0))}%p 낮아요. 그사이 안내 순서나 담당자가 바뀌었는지 여쭤봐요`)
  }
  if (!failed(fates) && !fates.single && (fates.total.otherRate ?? 0) >= 30) checks.push('처음과 다른 원장님께 다시 온 분이 많아요. 요일이나 대기 때문인지, 환자분이 고르신 것인지 확인해 봐요')
  if (!failed(bookings.comeBack) && bookings.comeBack.some((b) => b.days === 14 && b.n >= FEW && (b.rate ?? 100) < 30)) checks.push('예약한 날 오지 않은 분께 연락을 드리는 순서가 있는지 확인해 봐요')
  if (!failed(bookings.rebook) && bookings.rebook.n >= FEW && bookings.rebook.rate < 50) checks.push('예약을 취소하실 때 다른 날을 여쭤보고 있는지 확인해 봐요')
  return checks.length > 0 ? checks : ['안 오신 분 몇 분의 차트를 함께 보고 치료가 끝난 것인지, 불편해서 안 오신 것인지 확인해 봐요']
}

function caveatsOf(parts: JourneyParts, funnel: Journey['funnel'], fates: Journey['fates'], bookings: Bookings): string[] {
  const list = ['치료가 끝나서 안 오신 분과 다시 오셔야 하는 분은 저장된 숫자로 나눌 수 없어요. 다시 오지 않은 것이 꼭 나쁜 것은 아니에요']
  if (!failed(funnel)) {
    if (!funnel.linked) list.push('단계마다 세는 사람이 달라서 한 줄로 이어진 숫자가 아니에요. 단계마다 ‘누구 가운데’를 함께 봐요')
    if (funnel.steps.some((s) => s.id === 'firstDay')) list.push('첫날 치료는 이 묶음 하나만 세었어요. 다른 치료나 진찰만 받은 분은 ‘안 받음’에 들어 있고, 끊긴 것으로 치지 않아요')
    if (funnel.steps.some((s) => s.few)) list.push('10명이 안 되는 단계는 참고만 해요')
  }
  if (poolOf(parts)?.shifted || (!failed(fates) && fates.shifted)) list.push('고른 기간의 신환은 아직 30일이 안 지나서, 다시 온 비율은 바로 앞 기간 신환으로 봤어요')
  if (!failed(bookings.rebook)) list.push('취소 뒤 다시 예약은 같은 담당자로 다시 잡은 것만 세어서 실제보다 적을 수 있어요')
  return list
}

export function journeyOf(input: ClinicInput, parts: JourneyParts): Journey {
  const names = groupNames(input)
  const funnel = funnelOf(input, parts, names)
  const fates = fatesOf(parts)
  const bookings = bookingsOf(input, parts)
  return {
    funnel,
    blockPath: blockPathOf(input, parts),
    moves: movesOf(parts, names),
    treatments: treatmentsOf(parts, names),
    fates,
    bookings,
    checks: checksOf(funnel, fates, bookings),
    caveats: caveatsOf(parts, funnel, fates, bookings),
  }
}
