import {
  codeRxKey,
  docKey,
  NO_GROUP,
  type FollowCell,
  type FreshCounts,
  type GapCounts,
  type RetentionTotals,
  type Split,
} from '@/lib/analytics/board/retention'
import { addMonths, compareYmd, monthOf } from '@/lib/analytics/dates'
import type { DropoffLine } from '@/types/stats'
import type { BoardCtx, BoardNote, CardModel, Delta, NumUnit, TableModel, Viz } from '@/types/statsBoard'
import type { BoardData, ModelFn, ModelMap } from '../collect'
import type { RetentionSlice, RevisitCounts } from '../collect/retention'
import { doctorBars, shownDoc } from './skip'

// 재방문·끊김 탭 카드 모델 14개(spec stats-board REQ-10013 · REQ-10004, design.md §1). (BoardData, 거르기) → CardModel, 순수.
// 비율은 소수 첫째 자리 아래 버림, 비율 카드의 변화는 Delta(rate: true)로만 넘긴다 — 글('앞%→이번%')은 format.ts deltaView가 쓴다(AC-10034.6).
// 화면 글은 design.md §19-B(REQ-10034), 쉬운 그림은 §20(REQ-10035). 거르기로 나눌 수 없는 항목의 흐림(dim)은 cardModel(models/index.ts)이 한다 —
// 여기 모델은 따를 수 있는 거르기만 본다. 표 줄 열쇠는 'group:<묶음 열쇠>'(처방별 한눈에와 같은 꼴), 코드 줄은 children에 둔다.
// 원장님 체크 칸(AC-10044.4 · AC-10044.5): 34 · 39는 '전체'를 다 센 뒤 뺀 원장님(ctx.skip) 줄 · 막대 · 문장만 뺀다

// ── 자료 없음 글 ─────────────────────────────────────────

const NOT_HERE: BoardNote = { title: '비트 PC에서 불러오면 보여요', text: '환자 한 명 한 명의 진료 기록은 병원 밖에 두지 않아서, 비트가 깔린 PC에서 불러와야 볼 수 있어요.' }
const NOT_LOADED: BoardNote = {
  title: '이 기간 숫자가 아직 없어요',
  text: '비트 PC에서 [이 기간 불러오기]를 누르면 보여요. 다른 병원을 볼 때는 그 병원 비트 PC에서 웹앱을 열면 저장돼요.',
}
const UISARANG: CardModel = { kind: 'empty', note: { title: '', text: '의사랑 의원은 셀 수 없어요' } }
const NO_YOY = '작년 같은 달과는 견줄 수 없어요'
const NO_FRESH = '첫 내원 뒤 30일이 지난 신환이 아직 없어요'
const BUSY = '집계 중'

const missing = (data: BoardData): CardModel => ({ kind: 'empty', note: data.period.savedAt !== null ? NOT_HERE : NOT_LOADED })
const none = (text: string): CardModel => ({ kind: 'empty', note: { title: '', text } })

/** 의사랑이면 그 글, 모델이 null(자료 출처가 없음)이면 불러오기 · 비트 PC 글 */
const card =
  (body: (data: BoardData, ctx: BoardCtx, slice: RetentionSlice) => CardModel | null): ModelFn =>
  (data, ctx) =>
    data.notes.uisarang ? UISARANG : (body(data, ctx, data.slices.retention) ?? missing(data))

type Ok = Extract<CardModel, { kind: 'ok' }>
const ok = (parts: Partial<Omit<Ok, 'kind' | 'table'>> & { table: TableModel }): CardModel => ({
  kind: 'ok',
  num: null,
  phrase: null,
  delta: null,
  viz: null,
  alt: null,
  compare: null,
  tags: [],
  ...parts,
})

// ── 숫자 · 글 ─────────────────────────────────────────────

const rate = (part: number, whole: number): number | null => (whole > 0 ? Math.floor((part * 1000) / whole) / 10 : null)
const tenth = (value: number) => Math.floor(value * 10) / 10
/** 비율 글: 버린 값(소수 첫째)을 늘 한 자리로 — '50.0%' · '19.4%'(한 표에 '50%'와 '19.4%'가 섞이지 않게) */
const pctText = (value: number) => `${value.toFixed(1)}%`
const pct = (part: number, whole: number) => {
  const value = rate(part, whole)
  return value === null ? null : pctText(value)
}
const people = (n: number) => `${n}명`
const fmt = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1))
const dayText = (value: number | null) => (value === null ? null : `${fmt(value)}일`)

/** 끝 글자 받침이 있나. periods.ts finalOf와 같은 규칙(숫자는 읽는 소리, 영어는 L · M · N · R) + 단어 끝 소문자 k(Block = 블록) */
const DIGIT_HAS_FINAL = [true, true, false, true, false, false, true, true, true, false] // 영 일 이 삼 사 오 육 칠 팔 구
function hasFinal(word: string): boolean {
  const last = word.trim().slice(-1)
  const code = last.charCodeAt(0)
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0
  return /[0-9]/.test(last) ? DIGIT_HAS_FINAL[Number(last)]! : /[LMNRlmnrk]/.test(last)
}
/** 이름 + 조사: '은'(은/는) · '을'(을/를) */
const withJosa = (word: string, kind: '은' | '을') => `${word}${kind === '은' ? (hasFinal(word) ? '은' : '는') : hasFinal(word) ? '을' : '를'}`

function rateDelta(cur: number | null, prev: number | null, better: 'up' | 'down'): Delta {
  if (cur === null || prev === null) return null
  return { abs: Math.round((cur - prev) * 10) / 10, pct: null, unit: '%', rate: true, better }
}
function countDelta(cur: number, prev: number | null, unit: NumUnit): Delta {
  if (prev === null) return null
  const abs = cur - prev
  return { abs, pct: prev > 0 ? Math.round((abs * 1000) / prev) / 10 : null, unit, rate: false, better: 'up' }
}

const monthLabel = (month: string, today: string) =>
  month.slice(0, 4) === today.slice(0, 4) ? `${Number(month.slice(5))}월` : `${month.slice(2, 4)}년 ${Number(month.slice(5))}월`
/** last가 끝인 n달(옛 달부터) */
const lastMonths = (last: string, n: number) => Array.from({ length: n }, (_, i) => addMonths(last, i - n + 1))
function monthsBetween(from: string, to: string): string[] {
  const months: string[] = []
  for (let month = monthOf(from); compareYmd(month, monthOf(to)) <= 0; month = addMonths(month, 1)) months.push(month)
  return months
}

// ── 거르기 ───────────────────────────────────────────────

const rxKeyOf = (ctx: BoardCtx): string | null => (ctx.rx.kind === 'all' ? null : ctx.rx.kind === 'group' ? ctx.rx.key : codeRxKey(ctx.rx.code))
const docKeyOf = (ctx: BoardCtx): string | null => (ctx.doc === null ? null : docKey(ctx.doc))
const filtered = (ctx: BoardCtx) => ctx.doc !== null || ctx.rx.kind !== 'all'

function pick<V>(split: Split<V> | null | undefined, ctx: BoardCtx): V | null {
  if (split === null || split === undefined) return null
  const rx = rxKeyOf(ctx)
  const doc = docKeyOf(ctx)
  if (doc !== null && rx !== null) return split.byDocRx[doc]?.[rx] ?? null
  if (doc !== null) return split.byDoc[doc] ?? null
  if (rx !== null) return split.byRx[rx] ?? null
  return split.all
}
/** 처방 열쇠 → 이름(묶음 이름 · 코드) */
function rxName(data: BoardData, key: string): string {
  const group = data.clinic.groups.find((g) => g.key === key)
  if (group !== undefined) return group.name
  return key.startsWith('code:') ? key.slice('code:'.length) : '그 밖 묶음'
}
/** 최근 30일은 30일이 지난 무리(비교 기간 칸)를 지금으로 쓰고 견주지 않는다(28 [?]와 같은 규칙) */
function finishedPair<V>(data: BoardData, pair: { cur: V; prev: V | null }): { cur: V | null; prev: V | null } {
  return data.period.key === 'q30d' ? { cur: pair.prev, prev: null } : pair
}

type Cell = string | number | null
/** 묶음 줄 + 코드 펼침 표 */
function rxTable<V>(data: BoardData, head: string[], set: Readonly<Record<string, V>>, rowOf: (name: string, value: V) => Cell[]): TableModel {
  const rows: Cell[][] = []
  const rowKeys: string[] = []
  const children: Record<string, Cell[][]> = {}
  for (const group of data.clinic.groups) {
    const value = set[group.key]
    if (value === undefined) continue
    const key = `group:${group.key}`
    rows.push(rowOf(group.name, value))
    rowKeys.push(key)
    const kids = [...new Set(group.codes.map((code) => code.toUpperCase()))].flatMap((code) => {
      const kid = set[codeRxKey(code)]
      return kid === undefined ? [] : [rowOf(code, kid)]
    })
    if (kids.length > 0) children[key] = kids
  }
  return Object.keys(children).length > 0 ? { head, rows, lefts: [0], rowKeys, children } : { head, rows, lefts: [0], rowKeys }
}
const tableViz = (table: TableModel): Viz => ({ kind: 'table', table, sortable: true, expandable: table.children !== undefined, clickRows: false })

// ── 28·29 신환 재방문 ──────────────────────────────────────

type Revisit = { cur: RevisitCounts; prev: RevisitCounts | null; noYoy: boolean }
const fromFresh = (c: FreshCounts): RevisitCounts => ({ n: c.n, d7: c.d7, d14: c.d14, d30: c.d30, later: c.later })

/** 전체는 저장된 날 숫자(지금 셈과 같음), 거르기는 board 합계(첫날 받은 처방 · 첫날 접수 원장님) */
function revisitOf(data: BoardData, ctx: BoardCtx, slice: RetentionSlice): Revisit | 'none' | null {
  const yoy = ctx.cmp === 'yoy'
  const saved = slice.revisit
  if (!filtered(ctx) && saved !== null && saved.cur !== null) {
    const prev = yoy ? saved.yoy : saved.prev
    return { cur: saved.cur, prev, noYoy: yoy && prev === null }
  }
  const totals = slice.totals
  if (totals !== null) {
    const { cur, prev } = finishedPair(data, totals.fresh)
    const now = pick(cur, ctx)
    if (now === null) return 'none'
    const before = yoy ? null : pick(prev, ctx)
    return { cur: fromFresh(now), prev: before === null ? null : fromFresh(before), noYoy: yoy }
  }
  return saved === null ? null : 'none'
}

const WEEKDAYS = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일']
const WEEKDAY_NOTE = '그 요일에 처음 온 신환(첫 내원 뒤 30일 지남) 가운데 30일 안에 다시 온 비율이에요'
const WEEKDAY_NONE = '요일별로 셀 신환(첫 내원 뒤 30일 지남)이 아직 없어요'

/**
 * 28 [처음 온 요일별] 탭(spec fresh-weekday REQ-16602): 처방 '전체'이고 요일 칸이 있을 때만. 원장님 거르기 · 최근 30일 무리는 28과 같다.
 * 셀 신환이 없어도 탭은 둔다(견줄 때 두 쪽 모양이 같아야 짝이 맞는다, AC-16602.6)
 */
function weekdayTab(data: BoardData, ctx: BoardCtx, slice: RetentionSlice): { name: string; viz: Viz; note: string } | null {
  const wd = slice.totals?.freshWd
  if (ctx.rx.kind !== 'all' || wd === undefined) return null
  const { cur } = finishedPair(data, wd)
  if (cur === null) return null
  const doc = docKeyOf(ctx)
  const set = doc === null ? cur.all : (cur.byDoc[doc] ?? {})
  const rows = WEEKDAYS.flatMap((label, i) => {
    const c = set[String(i + 1)]
    if (c === undefined || c.n === 0) return []
    const value = rate(c.d30, c.n) ?? 0
    return [{ label, value, text: `${pctText(value)} · ${people(c.n)} 중 ${people(c.d30)}`, max: 100 }]
  })
  return { name: '처음 온 요일별', viz: { kind: 'hbars', rows }, note: rows.length === 0 ? WEEKDAY_NONE : WEEKDAY_NOTE }
}

const c28: ModelFn = card((data, ctx, slice) => {
  const src = revisitOf(data, ctx, slice)
  if (src === null) return null
  if (src === 'none' || src.cur.n === 0) return none(NO_FRESH)
  const { cur, prev } = src
  const values = [cur.d7, cur.d14, cur.d30].map((k) => rate(k, cur.n) ?? 0)
  const d30 = values[2]!
  const bars: Viz = { kind: 'bars', labels: ['7일 안', '14일 안', '30일 안'], values, unit: '%', partialLast: false }
  const byDay = weekdayTab(data, ctx, slice)
  return ok({
    num: { value: d30, unit: '%', digits: 1 },
    phrase: `첫 내원 뒤 30일이 지난 신환 ${cur.n}명 중 ${cur.d30}명이 30일 안에 다시 왔어요`,
    delta: rateDelta(d30, prev === null ? null : rate(prev.d30, prev.n), 'up'),
    viz: byDay === null ? bars : { kind: 'tabs', tabs: [{ name: '며칠 안에', viz: bars }, byDay] },
    compare: src.noYoy ? NO_YOY : `7·14·30일 모두 같은 신환 ${cur.n}명(첫 내원 뒤 30일 지남)으로 셌어요`,
    table: {
      head: ['며칠 안에', '다시 온 신환', '다시 온 비율'],
      rows: [
        ['7일', people(cur.d7), pctText(values[0]!)],
        ['14일', people(cur.d14), pctText(values[1]!)],
        ['30일', people(cur.d30), pctText(d30)],
      ],
      lefts: [0],
    },
  })
})

const c29: ModelFn = card((data, ctx, slice) => {
  const src = revisitOf(data, ctx, slice)
  if (src === null) return null
  if (src === 'none' || src.cur.n === 0) return none(NO_FRESH)
  const c = src.cur
  const head: [string, number][] = [
    ['7일 안', c.d7],
    ['8~14일', c.d14 - c.d7],
    ['15~30일', c.d30 - c.d14],
  ]
  const items: [string, number][] =
    c.later === null
      ? [...head, ['30일 넘어 다시 왔거나 아직 안 옴', c.n - c.d30]]
      : [...head, ['30일 넘어 다시 옴', c.later], ['아직 다시 안 옴', c.n - c.d30 - c.later]]
  const back = c.d30 + (c.later ?? 0)
  const early = rate(c.d7, back)
  return ok({
    phrase: early === null ? '첫 내원 뒤 30일이 지난 신환이 아직 아무도 다시 오지 않았어요' : `다시 온 신환의 ${pctText(early)}가 7일 안에 왔어요`,
    viz: { kind: 'bars', labels: items.map(([label]) => label), values: items.map(([, n]) => n), unit: '명', partialLast: false },
    compare: src.noYoy ? NO_YOY : `첫 내원 뒤 30일이 지난 신환 ${c.n}명`,
    table: { head: ['다시 오기까지', '신환'], rows: items.map(([label, n]) => [label, people(n)]), lefts: [0] },
  })
})

// ── 41 회차 사이 간격 · 30 같은 처방 재방문 ─────────────────

const c41: ModelFn = card((data, ctx, slice) => {
  const totals = slice.totals
  if (totals === null) return null
  const doc = docKeyOf(ctx)
  const set = doc === null ? totals.gaps.all : (totals.gaps.byDoc[doc] ?? {})
  const row = (name: string, g: GapCounts): Cell[] => [name, ...g.steps.map(dayText), dayText(g.median), people(g.n)]
  const table = rxTable(data, ['처방 묶음', '1→2회', '2→3회', '3→4회', '4→5회', '보통 걸린 날(가운데)', '새로 시작한 환자'], set, row)
  const rx = rxKeyOf(ctx)
  const picked = rx === null ? null : (set[rx] ?? null)
  if (table.rows.length === 0 && picked === null) return none('기간 안에 그 처방을 새로 시작한 환자가 없어요')
  // 그림은 묶음마다 가로 막대 = 보통 걸린 날(design.md §20). 가운데 날수가 있는 묶음이 없으면 지금 표 그림 그대로
  const bars = data.clinic.groups.flatMap((g) => {
    const median = set[g.key]?.median ?? null
    return median === null ? [] : [{ label: g.name, value: median, text: `보통 ${fmt(median)}일 만에 다시 받아요` }]
  })
  return ok({
    num: picked === null || picked.median === null ? null : { value: picked.median, unit: '일', digits: 1 },
    phrase: picked === null || picked.median === null || rx === null ? null : `${withJosa(rxName(data, rx), '은')} 보통 ${fmt(picked.median)}일 만에 다시 받아요`,
    compare: picked === null ? null : `새로 시작한 환자 ${picked.n}명`,
    viz: bars.length > 0 ? { kind: 'hbars', rows: bars } : tableViz(table),
    table,
  })
})

const c30: ModelFn = card((data, ctx, slice) => {
  const totals = slice.totals
  if (totals === null) return null
  const doc = docKeyOf(ctx)
  const { cur, prev } = finishedPair(data, totals.again)
  const setOf = (pair: RetentionTotals['again']['cur'] | null) => (pair === null ? null : doc === null ? pair.all : (pair.byDoc[doc] ?? {}))
  const set = setOf(cur) ?? {}
  const table = rxTable(data, ['처방 묶음', '첫날 받은 신환', '7일 안', '14일 안', '30일 안'], set, (name, a) => [
    name,
    people(a.n),
    pct(a.d7, a.n),
    pct(a.d14, a.n),
    pct(a.d30, a.n),
  ])
  const rx = rxKeyOf(ctx)
  const picked = rx === null ? null : (set[rx] ?? null)
  if (table.rows.length === 0 && picked === null) return none(NO_FRESH)
  const value = picked === null ? null : rate(picked.d30, picked.n)
  const before = rx === null || ctx.cmp === 'yoy' ? null : (setOf(prev)?.[rx] ?? null)
  return ok({
    num: value === null ? null : { value, unit: '%', digits: 1 },
    phrase: picked === null || rx === null ? null : `${rxName(data, rx)} 신환 ${picked.n}명 중 ${picked.d30}명이 30일 안에 같은 처방을 다시 받았어요`,
    delta: rateDelta(value, before === null ? null : rate(before.d30, before.n), 'up'),
    compare: picked === null ? null : ctx.cmp === 'yoy' ? NO_YOY : '첫 내원 뒤 30일이 지난 신환으로 셌어요',
    viz: tableViz(table),
    table,
  })
})

// ── 31 몇 번까지 받나 ─────────────────────────────────────

const STEP_LABELS = ['1번 이상', '2번 이상', '3번 이상', '4번 이상', '5번 이상', '6번 이상', '10번 이상']
/** 가로 막대: 첫 줄(1번 이상 = 늘 100%)은 빼고 2번 이상부터(design.md §20), 글 '{명}명 ({비율})' */
function dropBars(line: DropoffLine): Viz {
  const counts = [...line.atLeast, line.ten]
  return {
    kind: 'hbars',
    rows: counts.slice(1).map((n, i) => {
      const value = rate(n, line.n) ?? 0
      return { label: STEP_LABELS[i + 1]!, value, text: `${people(n)} (${pctText(value)})`, max: 100 }
    }),
  }
}
/** 가장 많이 빠진 회차에 빠진 사람 수(atLeast[drop−1] − atLeast[drop]) = 그다음 번째 치료에 안 온 신환 */
const dropLost = (line: DropoffLine) => line.atLeast[line.drop - 1]! - line.atLeast[line.drop]!
const dropShare = (line: DropoffLine) => pctText(rate(dropLost(line), line.n) ?? 0)
/** 머리 글 · 칸 글. '{k}번째 치료에'는 받는 HTML 핵심 요약 4줄이 읽는다(AC-10034.7, export/summaryLines.ts) */
const dropPhrase = (line: DropoffLine) => `${line.drop + 1}번째 치료에 안 온 신환이 가장 많아요 (신환의 ${dropShare(line)})`
const dropRow = (name: string, line: DropoffLine): Cell[] => [name, people(line.n), ...[...line.atLeast, line.ten].map((n) => pct(n, line.n)), `${line.average}회`]
const DROP_HEAD = ['묶음', '신환', ...STEP_LABELS, '평균 받은 횟수']

const c31: ModelFn = card((data, ctx, slice) => {
  const doc = docKeyOf(ctx)
  // 원장님 · 코드 거르기가 없으면 저장본 wide 줄(지금 셈 그대로), 있으면 board 합계 줄
  const wide = doc === null && ctx.rx.kind !== 'code' ? slice.dropoff : null
  const totals = slice.totals
  const lines = wide ?? (totals === null ? null : doc === null ? totals.dropoff.all : (totals.dropoff.byDoc[doc] ?? []))
  if (lines === null) return null
  const rx = rxKeyOf(ctx)
  const shown =
    rx === null
      ? data.clinic.groups.flatMap((g) => lines.filter((line) => line.group === g.key).map((line) => ({ name: g.name, line })))
      : lines.filter((line) => line.group === rx).map((line) => ({ name: rxName(data, rx), line }))
  const first = shown[0]
  if (first === undefined) return none('치료를 마친 신환(마지막으로 받은 뒤 30일 지남)이 없어요')
  const table: TableModel = { head: DROP_HEAD, rows: shown.map(({ name, line }) => dropRow(name, line)), lefts: [0] }
  if (shown.length === 1) return ok({ phrase: dropPhrase(first.line), compare: `${first.name} 신환 ${first.line.n}명`, viz: dropBars(first.line), table })
  // 묶음이 여럿(AC-10030.3): 칸마다 글, 머리 글은 한 회차에 빠진 비율이 가장 큰 묶음(같으면 앞 묶음), 꼬리 글 없음
  const lostOf = (line: DropoffLine) => (line.n > 0 ? dropLost(line) / line.n : 0)
  const most = shown.reduce((best, cur) => (lostOf(cur.line) > lostOf(best.line) ? cur : best))
  return ok({
    phrase: `${most.name}에서 ${most.line.drop + 1}번째 치료에 안 온 신환이 가장 많아요 (${most.name} 신환의 ${dropShare(most.line)})`,
    viz: { kind: 'tabs', tabs: shown.map(({ name, line }) => ({ name, viz: dropBars(line), note: `${name} 신환 ${line.n}명 · ${dropPhrase(line)}` })) },
    table,
  })
})

// ── 32 1회 신환 · 33 신환 따라가기 ──────────────────────────

const followIn = (slice: RetentionSlice, month: string, ctx: BoardCtx): FollowCell | null => pick(slice.months[month]?.follow, ctx)
const hasMonths = (slice: RetentionSlice) => Object.keys(slice.months).length > 0
const onceRate = (c: FollowCell | null) => (c === null ? null : rate(c.fresh - c.back, c.fresh))

const c32: ModelFn = card((data, ctx, slice) => {
  if (!hasMonths(slice)) return null
  const { today } = data.period
  const months = lastMonths(addMonths(monthOf(today), -1), 12)
  const cells = months.map((month) => followIn(slice, month, ctx))
  if (cells.every((c) => c === null || c.fresh === 0)) return none('신환이 없어요')
  const values = cells.map(onceRate)
  const lastAt = cells.findLastIndex((c) => c !== null && !c.partial && c.fresh > 0)
  const last = lastAt < 0 ? null : cells[lastAt]!
  const value = onceRate(last)
  const label = lastAt < 0 ? '' : monthLabel(months[lastAt]!, today)
  const before = lastAt < 0 ? null : ctx.cmp === 'yoy' ? followIn(slice, addMonths(months[lastAt]!, -12), ctx) : (cells[lastAt - 1] ?? null)
  const partialLast = cells[cells.length - 1]?.partial ?? false
  return ok({
    num: value === null ? null : { value, unit: '%', digits: 1 },
    phrase: last === null ? null : `${label} 신환 ${last.fresh}명 중 ${last.fresh - last.back}명이 다음 달 말까지 다시 안 왔어요`,
    delta: rateDelta(value, onceRate(before), 'down'),
    compare: ctx.cmp === 'yoy' && onceRate(before) === null ? NO_YOY : null,
    viz: { kind: 'bars', labels: months.map((m) => monthLabel(m, today)), values, unit: '%', partialLast },
    tags: partialLast ? [BUSY] : [],
    table: {
      head: ['달', '신환', '한 번만 온 신환', '비율'],
      rows: months.flatMap((month, i) => {
        const c = cells[i]
        return c === null || c === undefined ? [] : [[monthLabel(month, today), people(c.fresh), people(c.fresh - c.back), pct(c.fresh - c.back, c.fresh)]]
      }),
      lefts: [0],
    },
  })
})

/** 33 네 칸 이름(위 칸 · 표 줄 같이) */
const FOLLOW_NAMES = ['이번 달 말까지 다시 온 비율', '한 사람 평균 내원', '다시 와서 새 치료 받은 비율', '내원 사이 평균 날수'] as const

const c33: ModelFn = card((data, ctx, slice) => {
  if (!hasMonths(slice)) return null
  const month = addMonths(monthOf(data.period.today), -1)
  const entry = slice.months[month]
  if (entry === undefined || entry.follow === null) return none('지난달 신환 숫자가 아직 저장되지 않았어요')
  const c = pick(entry.follow, ctx)
  if (c === null || c.fresh === 0) return none('지난달 신환이 없어요')
  const before = followIn(slice, addMonths(month, -1), ctx)
  const backRate = rate(c.back, c.fresh) ?? 0
  const visits = tenth(c.visits / c.fresh)
  const switched = rate(c.switched, c.back) ?? 0
  const returns = c.visits - c.fresh
  const gap = returns > 0 ? tenth(c.span / returns) : 0
  return ok({
    phrase: `지난달 신환 ${c.fresh}명`,
    viz: {
      kind: 'stat4',
      cells: [
        { label: FOLLOW_NAMES[0], num: { value: backRate, unit: '%', digits: 1 }, delta: rateDelta(backRate, before === null ? null : rate(before.back, before.fresh), 'up') },
        { label: FOLLOW_NAMES[1], num: { value: visits, unit: '회', digits: 1 }, delta: null },
        { label: FOLLOW_NAMES[2], num: { value: switched, unit: '%', digits: 1 }, delta: null },
        { label: FOLLOW_NAMES[3], num: { value: gap, unit: '일', digits: 1 }, delta: null },
      ],
    },
    tags: c.partial ? [BUSY] : [],
    table: {
      head: ['항목', '값'],
      rows: [
        [FOLLOW_NAMES[0], pctText(backRate)],
        [FOLLOW_NAMES[1], `${visits}회`],
        [FOLLOW_NAMES[2], pctText(switched)],
        [FOLLOW_NAMES[3], `${gap}일`],
      ],
      lefts: [0],
    },
  })
})

// ── 34 신환 행방 ──────────────────────────────────────────

const FATES = [
  ['같은 원장님', 'same'],
  ['다른 원장님', 'other'],
  ['30일 안에 안 옴', 'none'],
] as const

// 원장님 한 분(병원 자료 data.slices.people?.single === true — people 조각이 없으면 한 분 아님): 원장님 탭 카드와 같은 모양(AC-10051.2)
const SINGLE_TEXT = '원장님이 한 분이라 나누어 볼 것이 없어요.'
const ONE_DOCTOR = ok({ phrase: '원장님 한 분', compare: SINGLE_TEXT, table: { head: ['원장님'], rows: [[SINGLE_TEXT]], lefts: [0] } })

const c34: ModelFn = card((data, ctx, slice) => {
  if (data.slices.people?.single === true) return ONE_DOCTOR
  const totals = slice.totals
  if (totals === null) return null
  const set = finishedPair(data, totals.fates).cur
  if (set === null) return none(NO_FRESH)
  const rx = rxKeyOf(ctx)
  const rows = rx === null ? set.all : (set.byRx[rx] ?? [])
  const total = rows.reduce((sum, row) => ({ cohort: sum.cohort + row.cohort, same: sum.same + row.same, other: sum.other + row.other, none: sum.none + row.none, waiting: sum.waiting + row.waiting }), {
    cohort: 0,
    same: 0,
    other: 0,
    none: 0,
    waiting: 0,
  })
  if (total.cohort === 0) return none(NO_FRESH)
  const names = data.clinic.doctors.map((d) => d.name)
  const rank = (name: string) => (names.includes(name) ? names.indexOf(name) : names.length)
  const show = shownDoc(ctx)
  const ordered = rows
    .filter((row) => row.cohort > 0 && show(row.name))
    .sort((a, b) => rank(a.name) - rank(b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const lines: [string, typeof total][] = [['전체', total], ...ordered.map((row): [string, typeof total] => [`${row.name} 신환`, row])]
  const share = (x: typeof total, key: (typeof FATES)[number][1]) => pctText(rate(x[key], x.cohort) ?? 0)
  const fateRow = (name: string, x: typeof total): Cell[] => [`${name} · 신환 ${people(x.cohort)}`, ...FATES.map(([, key]) => share(x, key))]
  return ok({
    phrase: `신환의 ${share(total, 'same')}가 30일 안에 같은 원장님께 다시 왔어요`,
    compare: total.waiting > 0 ? `아직 30일이 안 된 신환 ${total.waiting}명은 빼고 셌어요` : `첫 내원 뒤 30일이 지난 신환 ${total.cohort}명`,
    // 원장님 줄 표(AC-10051.1, design.md §32): 첫 칸 두 줄 '{이름} · 신환 {n}명', 맨 아래 전체(뺀 원장님까지 다 센 값)
    viz: {
      kind: 'table',
      table: {
        head: ['원장님', ...FATES.map(([name]) => name)],
        rows: [...ordered.map((row) => fateRow(row.name, row)), fateRow('전체', total)],
        lefts: [0],
        split: true,
      },
      sortable: false,
      expandable: false,
      clickRows: false,
    },
    table: {
      head: ['누구 신환', '신환 수', ...FATES.map(([name]) => name)],
      rows: lines.map(([label, x]) => [label, people(x.cohort), ...FATES.map(([, key]) => pct(x[key], x.cohort))]),
      lefts: [0],
    },
  })
})

// ── 35 다니는 환자 · 36 환자 흐름 · 37 남은 비율 ─────────────

const c35: ModelFn = card((data, ctx, slice) => {
  if (!hasMonths(slice)) return null
  const { today } = data.period
  const months = lastMonths(monthOf(today), 12)
  const flows = months.map((month) => slice.months[month]?.flow ?? null)
  if (flows.every((f) => f === null)) return none('다니는 환자 숫자가 아직 저장되지 않았어요')
  const lastAt = flows.findLastIndex((f) => f !== null && !f.partial)
  const last = lastAt < 0 ? null : flows[lastAt]!
  const before = lastAt < 0 ? null : ctx.cmp === 'yoy' ? (slice.months[addMonths(months[lastAt]!, -12)]?.flow ?? null) : (flows[lastAt - 1] ?? null)
  const partialLast = flows[flows.length - 1]?.partial ?? false
  return ok({
    num: last === null ? null : { value: last.active, unit: '명', digits: 0 },
    phrase: last === null ? null : `${monthLabel(months[lastAt]!, today)} 말일까지 최근 90일 안에 온 환자예요`,
    delta: last === null ? null : countDelta(last.active, before?.active ?? null, '명'),
    compare: ctx.cmp === 'yoy' && before === null ? NO_YOY : null,
    viz: { kind: 'lines', labels: months.map((m) => monthLabel(m, today)), series: [{ name: '다니는 환자', values: flows.map((f) => f?.active ?? null) }], unit: '명' },
    tags: partialLast ? [BUSY] : [],
    table: {
      head: ['달', '다니는 환자'],
      rows: months.flatMap((month, i) => {
        const f = flows[i]
        return f === null || f === undefined ? [] : [[monthLabel(month, today), people(f.active)]]
      }),
      lefts: [0],
    },
  })
})

const c36: ModelFn = card((data, _ctx, slice) => {
  if (!hasMonths(slice)) return null
  const { today } = data.period
  const all = lastMonths(monthOf(today), 12)
  const months = all.filter((month) => (slice.months[month]?.flow ?? null) !== null)
  if (months.length === 0) return none('달마다 환자 숫자가 아직 저장되지 않았어요')
  const flows = months.map((month) => slice.months[month]!.flow!)
  const labels = months.map((month) => monthLabel(month, today))
  const table: TableModel = {
    head: ['달', '새로 온', '돌아온', '계속 다니는', '끊긴'],
    rows: flows.map((f, i) => [labels[i]!, f.fresh, f.back, f.stay, f.lost]),
    lefts: [0],
  }
  const lastAt = flows.findLastIndex((f) => !f.partial)
  // 12달 선 두 줄(design.md §20): 새로 오거나 돌아온 환자(새로 온 + 돌아온) · 끊긴 환자. 저장되지 않은 달은 빈 점
  const flowOf = (month: string) => slice.months[month]?.flow ?? null
  const cameIn = (month: string) => {
    const f = flowOf(month)
    return f === null ? null : f.fresh + f.back
  }
  return ok({
    num: lastAt < 0 ? null : { value: flows[lastAt]!.lost, unit: '명', digits: 0 },
    phrase: lastAt < 0 ? null : `${labels[lastAt]}에 90일을 넘겨 끊긴 환자 ${flows[lastAt]!.lost}명`,
    viz: {
      kind: 'lines',
      labels: all.map((month) => monthLabel(month, today)),
      series: [
        { name: '새로 오거나 돌아온 환자', values: all.map(cameIn) },
        { name: '끊긴 환자', values: all.map((month) => flowOf(month)?.lost ?? null) },
      ],
      unit: '명',
    },
    tags: flows[flows.length - 1]!.partial ? [BUSY] : [],
    table,
  })
})

const AFTER_COLS = ['1달 뒤', '2달 뒤', '3달 뒤', '6달 뒤']

const c37: ModelFn = card((data, _ctx, slice) => {
  if (!hasMonths(slice)) return null
  const { today, range } = data.period
  const to = compareYmd(range.to, today) < 0 ? range.to : today
  const rows = monthsBetween(range.from, to).flatMap((month) => {
    const cohort = slice.months[month]?.cohort ?? null
    return cohort === null || cohort.n === 0 ? [] : [{ month, label: monthLabel(month, today), cohort }]
  })
  if (rows.length === 0) return none('이 기간 신환이 없어요')
  const cells = rows.map(({ cohort }) => cohort.after.map((n) => (n === null ? null : (rate(n, cohort.n) ?? 0))))
  const lastAt = cells.findLastIndex((row) => row[0] !== null)
  // 첫 내원 달마다 가로 막대 = 1달 뒤 비율(design.md §20). 아직 1달이 안 된 달은 막대 없이 표에만(점), 2·3·6달 뒤도 표에만
  const bars = rows.flatMap(({ month }, i) => {
    const value = cells[i]![0] ?? null
    return value === null ? [] : [{ label: `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월 신환`, value, text: `${pctText(value)} 다음 달에도 왔어요`, max: 100 }]
  })
  const table: TableModel = {
    head: ['첫 내원 달', '신환', ...AFTER_COLS],
    rows: rows.map(({ label }, i) => [label, people(rows[i]!.cohort.n), ...cells[i]!.map((value) => (value === null ? '·' : pctText(value)))]),
    lefts: [0],
  }
  return ok({
    phrase: lastAt < 0 ? null : `${rows[lastAt]!.label} 신환의 ${pctText(cells[lastAt]![0] ?? 0)}가 다음 달에도 왔어요`,
    // 그릴 막대가 없으면(1달 뒤를 아직 모르는 달뿐) 그림 자리에 이 표(AC-10037.4) — 빈 카드가 아니게
    viz: bars.length === 0 ? { kind: 'table', table, sortable: false, expandable: false, clickRows: false } : { kind: 'hbars', rows: bars },
    table,
  })
})

// ── 38 끊긴 환자의 마지막 치료 ─────────────────────────────

const c38: ModelFn = card((data, ctx, slice) => {
  const totals = slice.totals
  if (totals === null) return null
  const doc = docKeyOf(ctx)
  const counts = doc === null ? totals.lost.all : (totals.lost.byDoc[doc] ?? {})
  const order = (key: string) => {
    const at = data.clinic.groups.findIndex((g) => g.key === key)
    return key === NO_GROUP ? data.clinic.groups.length + 1 : at < 0 ? data.clinic.groups.length : at
  }
  const entries = Object.entries(counts)
    .filter(([, n]) => n > 0)
    .sort(([a, x], [b, y]) => y - x || order(a) - order(b))
  const total = entries.reduce((sum, [, n]) => sum + n, 0)
  if (total === 0) return none('이 기간에 마지막으로 온 뒤 90일 넘게 안 온 환자가 없어요 · 최근 30일·90일은 늘 비어요. 더 긴 기간을 골라 주세요')
  const label = (key: string) => (key === NO_GROUP ? '진찰·약만' : rxName(data, key))
  const [topKey, topN] = entries[0]!
  return ok({
    phrase: `끊긴 환자의 ${pctText(rate(topN, total) ?? 0)}가 마지막에 ${withJosa(label(topKey), '을')} 받았어요`,
    compare: `끊긴 환자 ${total}명`,
    viz: { kind: 'hbars', rows: entries.map(([key, n]) => ({ label: label(key), value: rate(n, total) ?? 0, text: people(n) })) },
    table: { head: ['마지막 치료', '환자', '비율'], rows: entries.map(([key, n]) => [label(key), people(n), pct(n, total)]), lefts: [0] },
  })
})

// ── 39 예약 지킴 · 40 안 온 예약 뒤 다시 옴 ───────────────────

const c39: ModelFn = card((data, ctx, slice) => {
  const totals = slice.totals
  if (totals === null) return null
  const doc = docKeyOf(ctx)
  const { cur, prev } = totals.keep
  const now = doc === null ? cur.all : (cur.byDoc[doc] ?? { n: 0, kept: 0 })
  if (now.n === 0) return none('이 기간에 셀 예약이 없어요')
  const value = rate(now.kept, now.n) ?? 0
  const before = ctx.cmp === 'yoy' || prev === null ? null : doc === null ? prev.all : (prev.byDoc[doc] ?? null)
  const bar = (label: string, c: { n: number; kept: number }) => ({ label, value: rate(c.kept, c.n) ?? 0, text: `${c.kept}/${c.n}건` })
  const every = data.clinic.doctors.flatMap((d) => {
    const c = cur.byDoc[docKey(d.code)]
    return c === undefined ? [] : [{ name: d.name, c }]
  })
  const doctors = every.filter(({ name }) => shownDoc(ctx)(name))
  const groups = data.clinic.groups.flatMap((g) => {
    const c = cur.byGrp[g.key]
    return c === undefined ? [] : [{ name: g.name, c }]
  })
  const row = (name: string, c: { n: number; kept: number }): Cell[] => [name, `${c.n}건`, `${c.kept}건`, pct(c.kept, c.n)]
  // 그림 바꾸는 단추(alt) 대신 카드 안 탭 [원장님별 · 치료별](design.md §20). 원장님을 고르면 나눌 막대가 없다.
  // 원장님별 탭은 보이는 원장님이 두 분 이상일 때만(AC-10051.3), 남은 탭이 하나면 탭 단추 줄 없이 그 막대를 그림으로
  const tabs: { name: string; viz: Viz }[] = []
  // 원장님 막대 길이 기준은 뺀 원장님까지 모든 원장님 가운데 가장 큰 값(doctorBars)
  if (doc === null && doctors.length >= 2) tabs.push({ name: '원장님별', viz: { kind: 'hbars', rows: doctorBars(every.map(({ name, c }) => bar(name, c)), ctx) } })
  if (doc === null && groups.length > 0) tabs.push({ name: '치료별', viz: { kind: 'hbars', rows: groups.map(({ name, c }) => bar(name, c)) } })
  const viz: Viz | null = tabs.length === 0 ? null : tabs.length === 1 ? tabs[0]!.viz : { kind: 'tabs', tabs }
  return ok({
    num: { value, unit: '%', digits: 1 },
    phrase: `예약 ${now.n}건 중 ${now.kept}건은 예약 날 앞뒤 3일 안에 왔어요`,
    delta: rateDelta(value, before === null ? null : rate(before.kept, before.n), 'up'),
    compare: ctx.cmp === 'yoy' ? NO_YOY : `예약 ${now.n}건`,
    viz,
    table: {
      head: ['나눈 기준', '예약', '지킨 예약', '비율'],
      rows: [row('전체', now), ...(doc === null ? [...doctors, ...groups].map(({ name, c }) => row(name, c)) : [])],
      lefts: [0],
    },
  })
})

const c40: ModelFn = card((_data, ctx, slice) => {
  const totals = slice.totals
  if (totals === null) return null
  const c = totals.comeBack.cur
  if (c.n7 === 0) return none('이 기간에 안 온 예약이 없어요')
  const values = [rate(c.k7, c.n7), rate(c.k14, c.n14), rate(c.k30, c.n30)]
  const prev = totals.comeBack.prev
  const before = ctx.cmp === 'yoy' || prev === null ? null : rate(prev.k14, prev.n14)
  const rows: [string, number, number][] = [
    ['7일 안', c.n7, c.k7],
    ['14일 안', c.n14, c.k14],
    ['30일 안', c.n30, c.k30],
  ]
  return ok({
    num: values[1] === null ? null : { value: values[1]!, unit: '%', digits: 1 },
    phrase: values[1] === null ? null : `안 온 예약 가운데 ${c.k14}건은 14일 안에 환자가 다시 왔어요`,
    delta: rateDelta(values[1] ?? null, before, 'up'),
    compare: ctx.cmp === 'yoy' ? NO_YOY : `안 온 예약 ${c.n7}건`,
    viz: { kind: 'bars', labels: rows.map(([label]) => label), values, unit: '%', partialLast: false },
    table: { head: ['며칠 안에', '안 온 예약', '다시 온 예약', '비율'], rows: rows.map(([label, n, k]) => [label, `${n}건`, `${k}건`, pct(k, n)]), lefts: [0] },
  })
})

export const MODELS: ModelMap = { c28, c29, c41, c30, c31, c32, c33, c34, c35, c38, c36, c37, c39, c40 }
