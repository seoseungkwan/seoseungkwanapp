import { addDays, eachDay } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type {
  CodeRow,
  RxlogRow,
  RxPeriod,
  UisCoverage,
  UisCoverKind,
  UisDayKind,
  UisDayRows,
  UisMergedSnapshot,
  UisMergeNotice,
  UisOwner,
  UisPeopleSpan,
  Ymd,
} from '@/types/uisMerge'
import { byNumber, comparePriority, noticeBook, type UisDrop, type UisDropUnit } from './batch'

// 창 메모리(UisStore, specs/uis-merge design.md §3-1 · §3-3 · §3-5) [환자 자료 구역]. 통계 Worker 안에만 있고 창을 닫으면 없어진다(AC-11107.5).
// add(drop)은 새 store를 돌려주고 앞 store는 고치지 않는다 — 합치기 뒤 실패 · 한도 넘음이면 Worker가 앞 store를 그대로 쓴다.
// 앞 번과 같은 단위: 숫자가 같으면 알림 · 바뀜 없음(앞서는 쪽 줄을 씀, AC-11107.1). 다르면 원본 > 합본 · 원본끼리 나중 번 · 합본끼리 만든 때 늦은 쪽
// (같으면 나중 번)이 이기고, 이번 번 그 단위를 낸 파일에 E-UIS-REPLACED — 이번 번 파일이 졌어도 알린다(AC-11107.2). 처방 목록은 알림 없음(AC-11105.2)

/** 단위 하나의 주인 · 줄 · 견주는 숫자 글 */
type Slot<R> = { owner: UisOwner; rows: R; sign: string }

type State = {
  drops: number
  days: { [K in UisDayKind]: ReadonlyMap<Ymd, Slot<UisDayRows[K]>> }
  dayppl: ReadonlyMap<string, Slot<UisPeopleSpan>>
  rxqty: ReadonlyMap<string, Slot<RxPeriod>>
  codes: Slot<CodeRow[]> | null
}

/** 바뀐 단위와 그 줄을 낸 이번 번 파일 차례(같은 엑셀로 건너뛴 파일 포함) */
export type UisChangedDay = { day: Ymd; files: number[] }
export type UisChangedSpan = { span: DateRange; files: number[] }

/**
 * 이번 번에 새로 덮이거나 숫자가 바뀐 것(저장 대상, design.md §3-5 · §8). 날 차례 · 기간 차례.
 * age = 나이대를 다시 셀 날(환자 목록이 덮은 날만): 바뀐 환자 목록 덩어리 기간의 모든 날 + 그날 환자(patientDays) · 환자의 newMark 날 ·
 * 생년월일이 바뀐 날. 다른 종류로만 바뀐 날의 files는 그 날을 바꾼 파일(없으면 이번 번에 무엇이든 바꾼 파일 모두)
 */
export type UisChanged = {
  days: Record<UisDayKind, UisChangedDay[]>
  dayppl: UisChangedSpan[]
  rxqty: UisChangedSpan[]
  age: UisChangedDay[]
  codes: boolean
}

export type UisStore = {
  /** 넣은 번 수(다음 번 차례) */
  readonly drops: number
  /** 마지막 add가 바꾼 것 */
  readonly changed: UisChanged
  /** 마지막 add의 E-UIS-REPLACED(같은 번에서 진 파일 + 앞 번과 다른 파일) */
  readonly notices: UisMergeNotice[]
  add(drop: UisDrop): UisStore
  coverage(): UisCoverage
  /** 읽기만(줄 배열은 store와 함께 쓴다) */
  snapshot(): UisMergedSnapshot
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const noChange = (): UisChanged => ({ days: { rxlog: [], paid: [], daysum: [], paysum: [] }, dayppl: [], rxqty: [], age: [], codes: false })
const filesOf = (unit: UisDropUnit<unknown>) => [...new Set([...unit.files, ...unit.twins])].sort(byNumber)

/**
 * 단위마다 앞 주인과 견줘 넣는다(열쇠 차례). seen(열쇠, 단위, 바뀜, 숫자 다름)
 */
function mergeMap<R>(
  prev: ReadonlyMap<string, Slot<R>>,
  units: Readonly<Record<string, UisDropUnit<R>>>,
  drop: number,
  seen: (key: string, unit: UisDropUnit<R>, changed: boolean, differs: boolean) => void,
): Map<string, Slot<R>> {
  const next = new Map(prev)
  for (const key of Object.keys(units).sort(byText)) {
    const unit = units[key]
    const old = next.get(key)
    const fresh: Slot<R> = { owner: { ...unit.owner, drop }, rows: unit.rows, sign: unit.sign }
    const wins = old === undefined || comparePriority(fresh.owner, old.owner) > 0
    if (wins) next.set(key, fresh)
    const differs = old !== undefined && old.sign !== unit.sign
    seen(key, unit, old === undefined || (wins && differs), differs)
  }
  return next
}

// ── 환자 목록이 덮은 날의 나이대 글(바뀜 찾기 — 셈은 저장 계획이 한다) ──────────────

/** (차트, 날) = 처방 기록 ∪ 환자별 수납 ∪ 날이 정해진 환자 목록 줄(design.md §3-4) → 날 → 차트 */
function visitsOf(state: State): Map<Ymd, Set<string>> {
  const visits = new Map<Ymd, Set<string>>()
  const add = (chart: string, d: Ymd) => {
    const set = visits.get(d)
    if (set === undefined) visits.set(d, new Set([chart]))
    else set.add(chart)
  }
  for (const slot of state.days.rxlog.values()) for (const row of slot.rows) add(row.chart, row.day)
  for (const slot of state.days.paid.values()) for (const row of slot.rows) add(row.chart, row.day)
  for (const slot of state.dayppl.values()) for (const row of slot.rows.rows) if (row.day !== null) add(row.chart, row.day)
  return visits
}

/** 환자마다 신규 후보 날 가운데 가장 이른 하루(design.md §3-4) */
function newMarksOf(state: State, visits: ReadonlyMap<Ymd, ReadonlySet<string>>): Map<string, Ymd> {
  const daysOf = new Map<string, Ymd[]>()
  for (const [d, charts] of visits) for (const chart of charts) daysOf.set(chart, [...(daysOf.get(chart) ?? []), d])
  for (const list of daysOf.values()) list.sort(byText)
  const marks = new Map<string, Ymd>()
  for (const { rows: chunk } of state.dayppl.values()) {
    for (const row of chunk.rows) {
      if (!row.isNew) continue
      const mark = row.day ?? daysOf.get(row.chart)?.find((d) => d >= chunk.span.from && d <= chunk.span.to)
      if (mark === undefined) continue
      const old = marks.get(row.chart)
      if (old === undefined || mark < old) marks.set(row.chart, mark)
    }
  }
  return marks
}

/** 환자 목록이 덮은 날 → 그날 환자(차트 · 덩어리들의 생년월일 · newMark 날인가) 글 */
function ageSignsOf(state: State): Map<Ymd, string> {
  const covered = new Set<Ymd>()
  for (const { rows: chunk } of state.dayppl.values()) for (const d of eachDay(chunk.span)) covered.add(d)
  if (covered.size === 0) return new Map()
  const visits = visitsOf(state)
  const marks = newMarksOf(state, visits)
  const births = new Map<string, Set<string>>()
  for (const { rows: chunk } of state.dayppl.values()) {
    for (const row of chunk.rows) if (row.birth !== null) births.set(row.chart, (births.get(row.chart) ?? new Set()).add(row.birth))
  }
  const birthOf = (chart: string) => [...(births.get(chart) ?? [])].sort(byText).join(',')
  return new Map(
    [...covered].sort(byText).map((d) => {
      const charts = [...(visits.get(d) ?? [])].map((chart) => `${chart}|${birthOf(chart)}|${marks.get(chart) === d ? 1 : 0}`)
      return [d, charts.sort(byText).join('\n')]
    }),
  )
}

function ageChanged(before: State, after: State, changed: UisChanged): UisChangedDay[] {
  if (changed.days.rxlog.length + changed.days.paid.length + changed.dayppl.length === 0) return []
  const old = ageSignsOf(before)
  const now = ageSignsOf(after)
  const filesAt = new Map<Ymd, Set<number>>()
  const add = (d: Ymd, files: readonly number[]) => filesAt.set(d, new Set([...(filesAt.get(d) ?? []), ...files]))
  for (const { span, files } of changed.dayppl) for (const d of eachDay(span)) add(d, files)
  const chunkDays = new Set(filesAt.keys())
  for (const { day: d, files } of [...changed.days.rxlog, ...changed.days.paid]) add(d, files)
  const all = [...changed.days.rxlog, ...changed.days.paid, ...changed.dayppl].flatMap(({ files }) => files)
  const anyFiles = [...new Set(all)].sort(byNumber)
  const ages: UisChangedDay[] = []
  for (const [d, sign] of now) {
    if (!chunkDays.has(d) && old.get(d) === sign) continue
    const files = filesAt.get(d)
    ages.push({ day: d, files: files === undefined ? anyFiles : [...files].sort(byNumber) })
  }
  return ages
}

// ── 넣기 ────────────────────────────────────────────────

function addDrop(state: State, drop: UisDrop): { state: State; changed: UisChanged; notices: UisMergeNotice[] } {
  const at = state.drops
  const book = noticeBook(drop.notices)
  const changed = noChange()

  const dayHook =
    <K extends UisDayKind>(kind: K) =>
    (d: string, unit: UisDropUnit<UisDayRows[K]>, isChanged: boolean, differs: boolean) => {
      if (isChanged) changed.days[kind].push({ day: d, files: filesOf(unit) })
      if (differs) for (const file of unit.files) book.add(file, kind, [d])
    }
  const spanHook =
    <R extends DateRange | UisPeopleSpan>(kind: 'dayppl' | 'rxqty', list: UisChangedSpan[], spanOf: (rows: R) => DateRange) =>
    (_key: string, unit: UisDropUnit<R>, isChanged: boolean, differs: boolean) => {
      const span = spanOf(unit.rows)
      if (isChanged) list.push({ span: { from: span.from, to: span.to }, files: filesOf(unit) })
      if (differs) for (const file of unit.files) book.add(file, kind, eachDay(span))
    }

  const next: State = {
    drops: at + 1,
    days: {
      rxlog: mergeMap(state.days.rxlog, drop.days.rxlog, at, dayHook('rxlog')),
      paid: mergeMap(state.days.paid, drop.days.paid, at, dayHook('paid')),
      daysum: mergeMap(state.days.daysum, drop.days.daysum, at, dayHook('daysum')),
      paysum: mergeMap(state.days.paysum, drop.days.paysum, at, dayHook('paysum')),
    },
    dayppl: mergeMap(state.dayppl, drop.dayppl, at, spanHook<UisPeopleSpan>('dayppl', changed.dayppl, (rows) => rows.span)),
    rxqty: mergeMap(state.rxqty, drop.rxqty, at, spanHook<RxPeriod>('rxqty', changed.rxqty, (rows) => rows)),
    codes: state.codes,
  }
  if (drop.codes !== null) {
    const codes = mergeMap(new Map(state.codes === null ? [] : [['', state.codes]]), { '': drop.codes }, at, (_key, _unit, isChanged) => {
      changed.codes = isChanged
    })
    next.codes = codes.get('') ?? null
  }
  changed.age = ageChanged(state, next, changed)
  return { state: next, changed, notices: book.list() }
}

// ── 덮은 날 · 한때 찍기 ─────────────────────────────────

/** 차례대로인 날들 → 이어진 덩어리 */
function rangesOf(days: readonly Ymd[]): DateRange[] {
  const ranges: DateRange[] = []
  for (const d of days) {
    const last = ranges[ranges.length - 1]
    if (last !== undefined && addDays(last.to, 1) === d) last.to = d
    else ranges.push({ from: d, to: d })
  }
  return ranges
}

/**
 * 합친 범위(design.md §3-5 · §4, AC-11108.1): 날을 덮는 모든 것 — 날 종류 열쇠 · 환자 목록 덩어리 · 처방량 기간 — 의 처음 ~ 끝. 없으면 null.
 * 화면이 받는 coverage().range · Worker 통계 메모리 범위(toStatsRows from · to) · 합본 기간이 모두 이 함수다 — 셋이 다르면 화면은 옛 의사랑 글을
 * 그리는데 Worker 보드는 그 기간을 답하는 일이 생긴다(AC-11109.4)
 */
export function mergedRange(snapshot: UisMergedSnapshot): DateRange | null {
  const ends: Ymd[] = []
  for (const days of Object.values(snapshot.days)) ends.push(...Object.keys(days))
  for (const { span } of snapshot.dayppl) ends.push(span.from, span.to)
  for (const { from, to } of snapshot.rxqty) ends.push(from, to)
  if (ends.length === 0) return null
  ends.sort(byText)
  return { from: ends[0], to: ends[ends.length - 1] }
}

/** 덮은 날 가운데 처방 줄마다 총투여량이 있는 날(처방이 없는 날도). 손으로 넣은 처방 기록뿐이라 총투여량이 하나도 없으면 undefined */
function doseDaysOf(rxlog: State['days']['rxlog']): Ymd[] | undefined {
  const given = ({ dose }: RxlogRow) => typeof dose === 'number'
  if (![...rxlog.values()].some(({ owner, rows }) => owner.pulled === true || rows.some(given))) return undefined
  return [...rxlog].filter(([, { rows }]) => rows.every(given)).map(([day]) => day).sort(byText)
}

/**
 * 자료 불러오기로 받은 것이 있을 때만 있는 두 칸(specs/uis-helper AC-18113.2 · REQ-18119).
 * known = 아는 날: 손으로 넣은 것은 지금 약속대로 처음 ~ 끝, 받은 것은 위쪽 표(그날 온 분 수)를 받은 날뿐이다.
 * came = 90일초진을 내원 날로 셀 날: 이긴 처방 기록이 받은 것이거나, 처방 기록 없이 받은 환자 목록만 있는 날
 */
function pulledDaysOf(state: State): Pick<UisCoverage, 'known' | 'came'> {
  const hand: Ymd[] = []
  const known = new Set<Ymd>()
  const came = new Set<Ymd>()
  let any = false
  const see = (owner: UisOwner, from: Ymd, to: Ymd) => {
    if (owner.pulled === true) any = true
    else hand.push(from, to)
  }
  for (const slots of Object.values(state.days)) for (const [d, { owner }] of slots as ReadonlyMap<Ymd, Slot<unknown>>) see(owner, d, d)
  for (const { owner, rows } of state.rxqty.values()) see(owner, rows.from, rows.to)
  for (const { owner, rows } of state.dayppl.values()) {
    see(owner, rows.span.from, rows.span.to)
    if (owner.pulled === true) for (const d of eachDay(rows.span)) if (!state.days.rxlog.has(d)) came.add(d)
  }
  if (!any) return {}
  for (const [d, { owner }] of state.days.daysum) if (owner.pulled === true) known.add(d)
  for (const [d, { owner }] of state.days.rxlog) if (owner.pulled === true) came.add(d)
  hand.sort(byText)
  if (hand.length > 0) for (const d of eachDay({ from: hand[0], to: hand[hand.length - 1] })) known.add(d)
  return { known: rangesOf([...known].sort(byText)), came: rangesOf([...came].sort(byText)) }
}

function coverageOf(state: State): UisCoverage {
  const peopleDays = new Set<Ymd>()
  for (const { rows: chunk } of state.dayppl.values()) for (const d of eachDay(chunk.span)) peopleDays.add(d)
  const covered: Record<UisCoverKind, Ymd[]> = {
    rxlog: [...state.days.rxlog.keys()].sort(byText),
    paid: [...state.days.paid.keys()].sort(byText),
    dayppl: [...peopleDays].sort(byText),
    daysum: [...state.days.daysum.keys()].sort(byText),
    paysum: [...state.days.paysum.keys()].sort(byText),
  }
  const worked = new Set(visitsOf(state).keys())
  for (const slot of state.days.daysum.values()) for (const row of slot.rows) if (row.patients > 0) worked.add(row.day)
  const dose = doseDaysOf(state.days.rxlog)
  return {
    kinds: {
      rxlog: rangesOf(covered.rxlog),
      paid: rangesOf(covered.paid),
      dayppl: rangesOf(covered.dayppl),
      daysum: rangesOf(covered.daysum),
      paysum: rangesOf(covered.paysum),
    },
    rxPeriods: [...state.rxqty.keys()].sort(byText).map((key) => {
      const { from, to } = (state.rxqty.get(key) as Slot<RxPeriod>).rows
      return { from, to }
    }),
    codes: state.codes?.rows.length ?? 0,
    worked: [...worked].sort(byText),
    range: mergedRange(snapshotOf(state)),
    ...pulledDaysOf(state),
    ...(dose === undefined ? {} : { dose: rangesOf(dose) }),
  }
}

function recordOf<R>(map: ReadonlyMap<Ymd, Slot<R>>): Record<Ymd, R> {
  return Object.fromEntries([...map.keys()].sort(byText).map((d) => [d, (map.get(d) as Slot<R>).rows]))
}

/** 받은 표시는 창 메모리 안에서만 쓴다 — 찍은 것은 합본으로 넣었을 때와 같은 모양이다(AC-18109.4) */
const shownOwner = ({ source, drop, made }: UisOwner): UisOwner => ({ source, drop, made })

function snapshotOf(state: State): UisMergedSnapshot {
  const sorted = <R>(map: ReadonlyMap<string, Slot<R>>) => [...map.keys()].sort(byText).map((key) => map.get(key) as Slot<R>)
  return {
    days: {
      rxlog: recordOf(state.days.rxlog),
      paid: recordOf(state.days.paid),
      daysum: recordOf(state.days.daysum),
      paysum: recordOf(state.days.paysum),
    },
    dayppl: sorted(state.dayppl).map(({ rows, owner }) => ({ span: { ...rows.span }, rows: rows.rows, owner: shownOwner(owner) })),
    rxqty: sorted(state.rxqty).map(({ rows, owner }) => ({ from: rows.from, to: rows.to, payload: rows.payload, owner: shownOwner(owner) })),
    codes: state.codes?.rows ?? [],
  }
}

function storeOf(state: State, changed: UisChanged, notices: UisMergeNotice[]): UisStore {
  return {
    drops: state.drops,
    changed,
    notices,
    add: (drop) => {
      const next = addDrop(state, drop)
      return storeOf(next.state, next.changed, next.notices)
    },
    coverage: () => coverageOf(state),
    snapshot: () => snapshotOf(state),
  }
}

const EMPTY: State = {
  drops: 0,
  days: { rxlog: new Map(), paid: new Map(), daysum: new Map(), paysum: new Map() },
  dayppl: new Map(),
  rxqty: new Map(),
  codes: null,
}

/** 빈 창 메모리(창을 열 때 · 비트 불러오기가 오면) */
export function emptyUisStore(): UisStore {
  return storeOf(EMPTY, noChange(), [])
}
