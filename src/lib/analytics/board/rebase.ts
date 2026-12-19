import type { BoardTotals } from './index'
import { OPS_TOP_CODES, type OpsPrevVisits, type OpsTotals, type OpsVisits } from './ops'
import type { MixLite, PatientsCount, PatientsCut, PatientsTotals, SexSplit } from './patients'
import type { PeopleTotals } from './people'
import type { RetentionTotals } from './retention'
import type { RevenueMain, RevenuePrev, RevenueScope, RevenueTotals } from './revenue'
import type { RxSet, RxTotals } from './rx'
import type { SummaryCount, SummaryDoc, SummaryTotals } from './summary'

// 저장된 합계의 비교 칸 바꾸기(spec stats-compare REQ-12606, design.md §6, 환자 자료 구역 — 합계만 다루는 순수 함수).
// now의 비교 칸을 base의 '지금' 값으로 바꾼다. 같은 줄로 센 둘이면 computeBoard(range = now, prev = base)와 깊이 같다:
// - 한쪽에만 있는 원장님 · 처방 줄의 있고 없음 · 차례도 computeBoard를 따른다. now · base가 이미 다른 상대와 견준 저장본이면
//   그 상대에만 있던 빈 줄(이 기간 0건)은 이 기간 것이 아니라서 뺀다
// - base에 줄이 없으면: 다 세는 칸은 정말 0, 다른 묶음 설정으로 세었거나 줄 수가 잘려 모르는 칸은 null(0으로 적지 않는다. null이 없는 칸은 열쇠를 뺀다)
// computeBoard와 다른 곳은 둘이다:
// - base에만 온 원장님의 patients.doc.byDoc 줄: 열두 달을 다시 세야 하는 칸(84)이 있어 두 합계로는 알 수 없다. 줄을 빼 둔다
// - 두 기간이 겹칠 때(한 해 넘는 기간의 작년 같은 때) 매출: computeRevenue는 겹친 날을 보는 기간에만 세지만 여기서는 base 온 기간의 값이다

type Seen = (key: string) => boolean

const CODE = 'code:'
const isCode = (key: string) => key.startsWith(CODE)
const zeros = (n: number) => Array.from({ length: n }, () => 0)
const union = (a: readonly string[], b: readonly string[]) => [...new Set([...a, ...b])]
const mapOf = <A, B>(table: Record<string, A>, to: (value: A, key: string) => B): Record<string, B> =>
  Object.fromEntries(Object.entries(table).map(([key, value]) => [key, to(value, key)]))

// 그 합계를 센 처방 묶음. 세 탭 모두 0건이어도 묶음 열쇠를 늘 싣는다
const groupsOf = (totals: BoardTotals) =>
  Object.keys(totals.rx?.all.lines ?? totals.patients?.byRx ?? totals.ops?.arrivals?.byRx ?? {}).filter((key) => !isCode(key))

/** totals가 그 처방을 세었는가(세었는데 줄이 없으면 0건). 묶음 열쇠는 처방 목록의 지문이라 상대의 묶음이 모두 있으면 그 안의 코드도 세었다 */
function seenBy(totals: BoardTotals, other: BoardTotals): Seen {
  const groups = new Set(groupsOf(totals))
  const same = groupsOf(other).every((key) => groups.has(key))
  return (key) => (isCode(key) ? same : groups.has(key))
}

// ── 요약: 원장님 ──

function summaryOf(now: BoardTotals, base: BoardTotals | null): SummaryTotals | null {
  if (now.summary === null) return null
  // 그 기간에 온 원장님은 접수가 1건은 있다(0건 줄은 옛 비교 상대에만 있던 원장님)
  const docsOf = (docs: readonly SummaryDoc[]) => new Map(docs.filter((doc) => doc.now.visits > 0).map((doc) => [doc.key, doc.now]))
  const none = (totals: BoardTotals): SummaryCount => {
    const paid = (totals.summary?.docs[0]?.now.revenue ?? totals.revenue) !== null // 금액 줄이 있는 답이었는지
    return { visits: 0, newPatients: 0, revenue: paid ? 0 : null }
  }
  const mine = docsOf(now.summary.docs)
  const theirs = docsOf(base?.summary?.docs ?? [])
  const docs = union([...mine.keys()], [...theirs.keys()]).sort()
  return {
    ...now.summary,
    docs: docs.map((key) => ({ key, now: mine.get(key) ?? none(now), prev: !base?.summary ? null : (theirs.get(key) ?? none(base)) })),
  }
}

// ── 매출: 전체 · 처방 · 원장님 · 원장님 × 처방 ──

function revenueOf(now: RevenueTotals | null, base: RevenueTotals | null, nowSaw: Seen, baseSaw: Seen): RevenueTotals | null {
  if (now === null) return null
  const blank = (): RevenueScope => ({
    rev: 0,
    visits: 0,
    days: 0,
    wdDays: zeros(7),
    wdRev: zeros(7),
    wdVisits: zeros(7),
    hourRev: zeros(24),
    trend: zeros(now.labels.length),
    prev: null,
  })
  const blankMain = (): RevenueMain => ({
    ...blank(),
    bands: { counts: zeros(4), amounts: zeros(4) },
    nonPay: now.all.nonPay === null ? null : 0,
    mix: {},
    prevMix: null,
  })
  const prevOf = ({ rev, visits, days, wdDays }: RevenueScope): RevenuePrev => ({ rev, visits, days, wdDays })
  // 이 기간 줄인지: 다른 상대와 견준 저장본(prev 있음)에서 내원도 금액도 없는 줄은 그 상대 것이다
  const own = (scope: RevenueScope) => scope.prev === null || scope.visits > 0 || scope.wdRev.some((won) => won !== 0)
  const ownKeys = (table: Record<string, RevenueScope> = {}) => Object.keys(table).filter((key) => own(table[key]))

  const scopes = (mine: Record<string, RevenueScope> = {}, theirs: Record<string, RevenueScope> = {}): Record<string, RevenueScope> =>
    Object.fromEntries(
      union(ownKeys(mine), ownKeys(theirs).filter(nowSaw)).map((key) => {
        const before = theirs[key] ?? (baseSaw(key) ? blank() : null)
        return [key, { ...(mine[key] ?? blank()), prev: base === null || before === null ? null : prevOf(before) }]
      }),
    )
  const withPrev = (mine: RevenueMain, theirs: RevenueMain): RevenueMain => ({
    ...mine,
    prev: base === null ? null : prevOf(theirs),
    prevMix: base === null ? null : theirs.mix,
  })
  const docs = union(ownKeys(now.byDoc), ownKeys(base?.byDoc))
  const byDocRx = docs.map((doc) => [doc, scopes(now.byDocRx[doc], base?.byDocRx[doc])] as const)
  return {
    ...now,
    all: withPrev(now.all, base?.all ?? blankMain()),
    byRx: scopes(now.byRx, base?.byRx),
    byDoc: Object.fromEntries(docs.map((doc) => [doc, withPrev(now.byDoc[doc] ?? blankMain(), base?.byDoc[doc] ?? blankMain())])),
    byDocRx: Object.fromEntries(byDocRx.filter(([, inner]) => Object.keys(inner).length > 0)),
  }
}

// ── 환자: 전체 · 처방 · 원장님 · 원장님 × 묶음 ──

function patientsOf(now: PatientsTotals | null, base: PatientsTotals | null): PatientsTotals | null {
  if (now === null) return null
  const none = (): PatientsCount => [0, 0, 0, 0]
  const noSex = (): SexSplit => [0, 0, 0]
  const noMix = (): MixLite => ({ people: 0, age: [], insurance: [], town: [] })
  const blank = (split: boolean): PatientsCut => ({
    now: none(),
    prev: null,
    value: now.paysKnown ? [0, 0, 0] : null,
    series: now.buckets.map(() => [0, 0, 0]),
    heat: now.all.heat.map((row) => zeros(row.length)),
    heatUnknown: 0,
    sex: now.sexKnown ? { all: noSex(), new: noSex() } : null,
    mix: { all: noMix(), new: noMix() },
    split: split ? [] : null,
  })
  // 그 기간에 온 원장님은 환자가 1명은 있다
  const docsIn = (totals: PatientsTotals | null) => (totals === null ? [] : Object.keys(totals.byDoc).filter((doc) => totals.byDoc[doc].now[1] > 0))
  const docs = union(docsIn(now), docsIn(base)).sort()
  const groups = Object.keys(now.byRx).filter((key) => !isCode(key))
  // 처방 줄은 0명이어도 늘 싣는다(코드는 앞 40가지까지) — 없으면 다른 묶음으로 세었거나 잘린 것이라 모른다
  const docRx = (doc: string) =>
    Object.fromEntries(
      groups.map((key) => {
        const prev = base?.byRx[key] === undefined ? null : (base.byDocRx[doc]?.[key]?.now ?? none())
        return [key, { ...(now.byDocRx[doc]?.[key] ?? blank(false)), prev }]
      }),
    )
  return {
    ...now,
    all: { ...now.all, prev: base?.all.now ?? null },
    byRx: mapOf(now.byRx, (cut, key) => ({ ...cut, prev: base?.byRx[key]?.now ?? null })),
    byDoc: Object.fromEntries(
      docs.map((doc) => [doc, { ...(now.byDoc[doc] ?? blank(true)), prev: base === null ? null : (base.byDoc[doc]?.now ?? none()) }]),
    ),
    byDocRx: Object.fromEntries(docs.map((doc) => [doc, docRx(doc)])),
    doc: { ...now.doc, byDoc: Object.fromEntries(docs.flatMap((doc) => (now.doc.byDoc[doc] === undefined ? [] : [[doc, now.doc.byDoc[doc]]]))) },
  }
}

// ── 재방문 ──

function retentionOf(now: RetentionTotals | null, base: RetentionTotals | null): RetentionTotals | null {
  if (now === null) return null
  return {
    ...now,
    fresh: { cur: now.fresh.cur, prev: base?.fresh.cur ?? null },
    again: { cur: now.again.cur, prev: base?.again.cur ?? null },
    fates: { cur: now.fates.cur, prev: base?.fates.cur ?? null },
    keep: { cur: now.keep.cur, prev: base?.keep.cur ?? null },
    comeBack: { cur: now.comeBack.cur, prev: base?.comeBack.cur ?? null },
    // 요일 칸(fresh-weekday AC-16601.3)은 지금 합계에 있을 때만 — 옛 합계에 열쇠를 만들면 모양 검사가 열쇠 수로 버린다
    ...(now.freshWd === undefined ? {} : { freshWd: { cur: now.freshWd.cur, prev: base?.freshWd?.cur ?? null } }),
  }
}

// ── 처방: 줄마다 비교 내원(원장님 줄은 now에 온 원장님만 — computeRx와 같다) ──

function rxOf(now: RxTotals | null, base: RxTotals | null, baseSaw: Seen): RxTotals | null {
  if (now === null) return null
  const setOf = (set: RxSet, theirs: RxSet | undefined): RxSet => ({
    ...set,
    lines: mapOf(set.lines, (line, key) => ({ ...line, prevVisits: theirs?.lines[key]?.visits ?? (base !== null && baseSaw(key) ? 0 : null) })),
  })
  return { ...now, all: setOf(now.all, base?.all), byDoc: mapOf(now.byDoc, (set, doc) => setOf(set, base?.byDoc[doc])) }
}

// ── 운영: 접수 · 예약 · 머문 시간 ──

/** 원장님 열쇠 → 원장님 탭 이름. 두 탭이 같은 접수 줄을 세므로 접수 수가 양쪽에 하나뿐이면 같은 분이다. 수나 이름이 겹치면 싣지 않는다 */
function docNames(arrivals: OpsVisits, people: PeopleTotals): Map<string, string> {
  const counts = Object.values(arrivals.byDoc).map((doc) => doc.n)
  const names = new Map<string, string>()
  for (const [doc, { n }] of Object.entries(arrivals.byDoc)) {
    const same = people.docs.filter((row) => row.visits === n)
    if (same.length !== 1 || counts.filter((count) => count === n).length !== 1) continue
    if (people.docs.filter((row) => row.name === same[0].name).length === 1) names.set(doc, same[0].name)
  }
  return names
}

// 처방 열쇠는 now에 있는 것만 둔다. 묶음 밖 코드는 base에서 접수 많은 위 OPS_TOP_CODES가지에 못 들면 줄이 없는데, 코드를 자르지 않는
// 원장님 탭(people.rx)이 같은 접수 줄을 세므로 거기서 읽는다. 그래도 모르면 열쇠를 뺀다 — 이 칸 모양에는 null이 없다
function prevArrivalsOf(now: OpsVisits, base: OpsVisits, people: PeopleTotals | null): OpsPrevVisits {
  const keys = Object.keys(now.byRx)
  const whole = Object.keys(base.byRx).filter(isCode).length < OPS_TOP_CODES // 잘리지 않았다
  const rowsOf = (key: string) => (whole || !isCode(key) || people === null ? [] : (people.rx[key] ?? []))
  const total = (key: string): number | null => {
    if (base.byRx[key] !== undefined) return base.byRx[key].n
    return isCode(key) && (whole || people !== null) ? rowsOf(key).reduce((sum, row) => sum + row.visits, 0) : null
  }
  const names = whole || people === null ? new Map<string, string>() : docNames(base, people)
  const ofDoc = (doc: string, key: string): number => {
    if (base.byRx[key] !== undefined) return base.byDocRx[doc]?.[key]?.n ?? 0
    return rowsOf(key).find((row) => row.name === names.get(doc))?.visits ?? 0
  }
  const pairs = (of: (key: string) => number | null) => keys.map((key) => [key, of(key)] as const).filter((pair): pair is [string, number] => pair[1] !== null)
  // 원장님 × 처방은 0건 칸을 싣지 않는다(computeOps와 같다)
  const byDocRx = Object.keys(base.byDoc).map((doc) => [doc, pairs((key) => ofDoc(doc, key) || null)] as const)
  return {
    open: base.open,
    all: base.all,
    byDoc: base.byDoc,
    byRx: Object.fromEntries(pairs(total)),
    byDocRx: Object.fromEntries(byDocRx.flatMap(([doc, inner]) => (inner.length === 0 ? [] : [[doc, Object.fromEntries(inner)]]))),
  }
}

function opsOf(now: OpsTotals | null, base: OpsTotals | null, people: PeopleTotals | null): OpsTotals | null {
  if (now === null) return null
  return {
    ...now,
    prevArrivals: now.arrivals === null || !base?.arrivals ? null : prevArrivalsOf(now.arrivals, base.arrivals, people),
    prevAppts: base?.appts ?? null,
    prevStays: now.stays ? (base?.stays ?? null) : null,
  }
}

/**
 * now(보는 기간 합계, 비교 칸이 무엇이든)의 비교 칸을 base(견줄 기간 합계)의 '지금' 값으로 바꾼 새 합계. base가 null이면 비교 칸은 모두 null.
 * keepRetention이면 재방문 칸은 그대로 둔다 — 최근 30일은 그 prev가 비교가 아니라 '30일이 지난 신환 무리'의 값이다(AC-12606.3)
 */
export function rebaseTotals(now: BoardTotals, base: BoardTotals | null, keepRetention = false): BoardTotals {
  const nowSaw: Seen = base === null ? () => false : seenBy(now, base)
  const baseSaw: Seen = base === null ? () => false : seenBy(base, now)
  return {
    v: 1,
    summary: summaryOf(now, base),
    revenue: revenueOf(now.revenue, base?.revenue ?? null, nowSaw, baseSaw),
    patients: patientsOf(now.patients, base?.patients ?? null),
    retention: keepRetention ? now.retention : retentionOf(now.retention, base?.retention ?? null),
    rx: rxOf(now.rx, base?.rx ?? null, baseSaw),
    people: now.people,
    ops: opsOf(now.ops, base?.ops ?? null, base?.people ?? null),
  }
}
