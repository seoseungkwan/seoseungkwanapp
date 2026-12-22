import { codeKey } from '@/components/stats/view'
import { BODY_PARTS } from '@/lib/analytics/board/bodyParts'
import { docKey } from '@/lib/analytics/board/docKey'
import type { DxTotals, RxLineTotals, RxSet } from '@/lib/analytics/board/rx'
import type { BoardCtx, BoardPeriod, CardModel, Delta, GroupChart, Num, TableModel, Viz } from '@/types/statsBoard'
import type { BoardData, BoardRxGroup, ModelMap } from '../collect'
import type { PlainTotals, RxSaved, RxSavedCode, RxSavedLine, RxSlice } from '../collect/rx'
import { yearAgoOf } from '../yearAgo'

// 진료·처방 탭 카드 모델(spec stats-board REQ-10014 · design.md §1). slice(합계)만 읽는 순수 함수다.
// 처방별 한눈에(cRX)는 표 그림(줄 열쇠 = 묶음 열쇠, 펼친 코드 줄 첫 칸 = '코드 이름'), 43 · 48은 특수 부품(custom/rx.tsx)이고 받는 HTML은 fallback 표다.
// 글은 쉬운 말 표(design.md §19-C), 44 · 49 그림은 §20(44 막대 · 49 문장, 색칸은 표에만)이다.
// 비율은 소수 첫째 자리까지 버리고, 금액은 원 단위에서 만 원 아래를 버린다. 빼기 표시는 '−'(U+2212)

const MINUS = '−'
const YOY_NOTE = '작년 같은 달과는 견줄 수 없어요'
const YEAR_AGO_HEAD = '작년 같은 달보다'
const TOP_FLOW = 6
const TOP_PAIRS = 6 // 44 함께 받은 치료 막대 줄 수(design.md §20)
const HEAT_GROUPS = 5

const UIS: CardModel = { kind: 'empty', note: { title: '의사랑 의원은 셀 수 없어요', text: '' } }
const OLD_HELPER: CardModel = { kind: 'empty', note: { title: '도우미를 업데이트하면 보여요', text: '' } }
const NOT_LOADED: CardModel = {
  kind: 'empty',
  note: { title: '이 기간 숫자가 아직 없어요', text: '비트 PC에서 [이 기간 불러오기]를 누르면 보여요. 다른 병원을 볼 때는 그 병원 비트 PC에서 웹앱을 열면 저장돼요.' },
}
const NO_SAVED: CardModel = { kind: 'empty', note: { title: '자료 없음', text: '이 기간에 저장된 처방 숫자가 없어요.' } }
const NO_FLOW: CardModel = { kind: 'empty', note: { title: '자료 없음', text: '이 기간에 다음 내원에서 치료를 바꾼 신환이 없어요.' } }
const NO_DX: CardModel = { kind: 'empty', note: { title: '자료 없음', text: '이 기간에 주상병이 있는 내원이 없어요.' } }

// ── 글자 ─────────────────────────────────────────────────

const nf = (n: number) => `${n < 0 ? MINUS : ''}${Math.trunc(Math.abs(n)).toLocaleString('en-US')}`
const man = (won: number) => nf(Math.trunc(won / 10000))
/** 천분율 정수 → '12.3' */
const f1 = (permille: number) => {
  const abs = Math.abs(permille)
  return `${permille < 0 ? MINUS : ''}${Math.trunc(abs / 10).toLocaleString('en-US')}.${abs % 10}`
}
const permille = (part: number, whole: number) => Math.trunc((part * 1000) / whole)
const shareNum = (part: number, whole: number) => permille(part, whole) / 10
const rateText = (part: number, whole: number) => (whole > 0 ? `${f1(permille(part, whole))}%` : null)
const round1 = (x: number) => Math.round(x * 10) / 10

function deltaText(current: number, base: number | null): string | null {
  if (base === null || base <= 0) return null
  const p = permille(current - base, base)
  if (p > 0) return `▲ +${f1(p)}%`
  if (p < 0) return `▼ ${MINUS}${f1(-p)}%`
  return '– 0' // 버려서 0이면 화살표 · 소수 없이(AC-10004.3)
}

// 받침: 한글이면 글자로, 숫자 · %는 읽는 소리로. ㄹ 받침은 '로'를 쓰므로 따로 본다
const DIGIT_BATCHIM: Record<string, 'none' | 'rieul' | 'other'> = { '0': 'other', '1': 'rieul', '2': 'none', '3': 'other', '4': 'none', '5': 'none', '6': 'other', '7': 'rieul', '8': 'rieul', '9': 'none' }
function batchim(word: string): 'none' | 'rieul' | 'other' {
  const last = word.trim().at(-1) ?? ''
  const code = last.charCodeAt(0)
  if (code >= 0xac00 && code <= 0xd7a3) {
    const tail = (code - 0xac00) % 28
    return tail === 0 ? 'none' : tail === 8 ? 'rieul' : 'other'
  }
  return DIGIT_BATCHIM[last] ?? 'none'
}
const iGa = (word: string) => `${word}${batchim(word) === 'none' ? '가' : '이'}`
const eulReul = (word: string) => `${word}${batchim(word) === 'none' ? '를' : '을'}`
const euro = (word: string) => `${word}${batchim(word) === 'other' ? '으로' : '로'}`

function cmpName(period: BoardPeriod, ctx: BoardCtx): string {
  if (ctx.cmp === 'prev') return period.prevName
  return period.key === 'this' || period.key === 'last' || period.key.startsWith('m') ? '작년 같은 달' : '작년 같은 때'
}

function table(head: string[], rows: TableModel['rows'], lefts: number[], rowKeys?: string[]): TableModel {
  return rowKeys === undefined ? { head, rows, lefts } : { head, rows, lefts, rowKeys }
}

function ok(fields: Partial<Extract<CardModel, { kind: 'ok' }>> & { table: TableModel }): CardModel {
  return { kind: 'ok', num: null, phrase: null, delta: null, viz: null, alt: null, compare: null, tags: [], ...fields }
}

// ── 자료 고르기 ───────────────────────────────────────────

const sliceOf = (data: BoardData): RxSlice => data.slices.rx

function bitEmpty(data: BoardData): CardModel {
  if (data.notes.uisarang) return UIS
  return data.notes.helperOld ? OLD_HELPER : NOT_LOADED
}

const ZERO_LINE: RxLineTotals = { patients: 0, newPatients: 0, visits: 0, returning: 0, prevVisits: null, cohort: 0, back7: 0, back14: 0, back30: 0, once: 0 }
const EMPTY_SET: RxSet = { lines: {}, plain: { visits: 0, plain: 0 }, together: { base: {}, pairs: {} }, flow: { base: {}, pairs: {} }, dx: null }

/** 이 거르기의 board 합계(원장님을 골랐는데 그 원장님 줄이 없으면 0). board 합계가 없으면 null */
function setOf(data: BoardData, ctx: BoardCtx): RxSet | null {
  const totals = sliceOf(data).totals
  if (totals === null) return null
  if (ctx.doc === null) return totals.all
  return totals.byDoc[docKey(ctx.doc)] ?? { ...EMPTY_SET, dx: totals.all.dx === null ? null : emptyDx() }
}
const emptyDx = (): DxTotals => ({ parts: BODY_PARTS.map((part) => ({ part: part.id, patients: 0, amount: 0, visits: 0, groups: {} })), other: { codes: [], restCodes: 0, restPatients: 0 } })

const lineOf = (set: RxSet, key: string): RxLineTotals => set.lines[key] ?? ZERO_LINE
const groupCodes = (group: BoardRxGroup) => [...new Set(group.codes.map(codeKey))]
const codeName = (slice: RxSlice, code: string) => {
  const name = slice.names[`code:${code}`]
  return name === undefined || name === code ? code : `${code} ${name}`
}

/** 묶음마다 건수 · 신환 · 재진 · 비교(42 · 45). 원장님을 고르면 board 합계 줄, 아니면 저장된 날 줄. null = 그 거르기에 자료 없음 */
type GroupCount = { group: BoardRxGroup; line: RxSavedLine | null }
function groupCounts(data: BoardData, ctx: BoardCtx): { rows: GroupCount[]; visits: number } | CardModel {
  const slice = sliceOf(data)
  if (ctx.doc !== null) {
    const set = setOf(data, ctx)
    if (set === null) return bitEmpty(data)
    const rows = data.clinic.groups.map((group) => {
      const line = lineOf(set, group.key)
      return { group, line: { count: line.visits, newCount: line.newPatients, returningCount: line.returning, prev: line.prevVisits, yoy: null } }
    })
    return { rows, visits: set.plain.visits }
  }
  const saved = slice.saved
  if (saved === null) return NO_SAVED
  return { rows: data.clinic.groups.map((group) => ({ group, line: saved.groups[group.key] ?? null })), visits: saved.visits }
}
const isModel = (x: unknown): x is CardModel => typeof x === 'object' && x !== null && 'kind' in x
const baseOf = (line: RxSavedLine, ctx: BoardCtx) => (ctx.cmp === 'prev' ? line.prev : line.yoy)

function countDelta(current: number, base: number | null): Delta {
  if (base === null) return null
  return { abs: current - base, pct: base > 0 ? permille(current - base, base) / 10 : null, unit: '건', rate: false, better: 'up' }
}

// ── cRX 처방별 한눈에 ─────────────────────────────────────

function rxOverview(data: BoardData, ctx: BoardCtx): CardModel {
  if (data.notes.uisarang) return UIS
  const set = setOf(data, ctx)
  if (set === null) return bitEmpty(data)
  const slice = sliceOf(data)
  const groups = data.clinic.groups
  const amounts = ctx.doc === null ? slice.amounts : null
  const cmp = cmpName(data.period, ctx)
  const head = ['처방', '환자 (명)', '신환 (명)', '재진 (건)', '내원 (건)', '매출', '한 번 평균 진료비', '7일 안 다시 받음', '14일 안 다시 받음', '30일 안 다시 받음', '한 번만 받음', `${cmp}보다 내원`]
  const row = (label: string, line: RxLineTotals, amount: number | null): (string | null)[] => [
    label,
    `${nf(line.patients)}명`,
    `${nf(line.newPatients)}명`,
    `${nf(line.returning)}건`,
    `${nf(line.visits)}건`,
    amount === null ? null : `${man(amount)}만원`,
    amount === null || line.visits <= 0 ? null : `${nf(Math.trunc(amount / line.visits))}원`,
    rateText(line.back7, line.cohort),
    rateText(line.back14, line.cohort),
    rateText(line.back30, line.cohort),
    rateText(line.once, line.cohort),
    ctx.cmp === 'prev' ? deltaText(line.visits, line.prevVisits) : null,
  ]
  const children: Record<string, (string | null)[][]> = {}
  for (const group of groups) {
    children[group.key] = groupCodes(group).map((code) => row(codeName(slice, code), lineOf(set, `code:${code}`), amounts === null ? null : (amounts[`code:${code}`] ?? 0)))
  }
  const shown: TableModel = {
    head,
    rows: groups.map((group) => row(group.name, lineOf(set, group.key), amounts === null ? null : (amounts[group.key] ?? 0))),
    lefts: [0],
    rowKeys: groups.map((group) => group.key),
    children,
  }
  const codes = new Set(groups.flatMap(groupCodes))
  let phrase = `처방 묶음 ${groups.length}개 · 코드 ${codes.size}개를 한 표에 모았어요`
  const pick = ctx.rx
  if (pick.kind === 'group') {
    const group = groups.find((item) => item.key === pick.key)
    if (group !== undefined) {
      const line = lineOf(set, group.key)
      phrase = `${group.name}: 환자 ${nf(line.patients)}명이 모두 ${nf(line.visits)}건 받았어요`
    }
  } else if (pick.kind === 'code') {
    const code = codeKey(pick.code)
    const line = lineOf(set, `code:${code}`)
    phrase = `${codeName(slice, code)}: 환자 ${nf(line.patients)}명이 모두 ${nf(line.visits)}건 받았어요`
  }
  return ok({
    phrase,
    viz: { kind: 'table', table: shown, sortable: true, expandable: true, clickRows: true },
    // 아래 안내 글('줄을 누르면 …')은 표 그림(viz/Table, clickRows)이 그린다 — 여기 또 쓰면 두 번 보인다
    compare: ctx.cmp === 'yoy' ? YOY_NOTE : null,
    table: shown,
  })
}

// ── 42 묶음별 추세 · 45 치료 건수 ──────────────────────────

// 42 · 43 공통: 한 달을 바로 앞과 견주면 작년 같은 날들과도 견준다(rx-pick-yoy AC-17601.1 · stats-restore AC-17701.5). 작년 날 줄이 하나도 없거나
// 원장님을 고르면(원장님별 작년 숫자 없음) 칸을 붙이지 않는다 — 모두 '–'인 칸을 만들지 않는다(AC-17601.2)
function yearAgoOn(data: BoardData, ctx: BoardCtx): boolean {
  const saved = sliceOf(data).saved
  return ctx.cmp === 'prev' && ctx.doc === null && yearAgoOf(data.period) !== null && saved !== null && saved.yoyVisits !== null
}

function groupTrend(data: BoardData, ctx: BoardCtx): CardModel {
  const counts = groupCounts(data, ctx)
  if (isModel(counts)) return counts
  const cmp = cmpName(data.period, ctx)
  const yearAgo = yearAgoOn(data, ctx)
  const rows = counts.rows.map(({ group, line }) =>
    line === null
      ? [group.name, null, null, null, null, ...(yearAgo ? [null] : [])]
      : [
          group.name,
          `${nf(line.newCount)}명`,
          `${nf(line.returningCount)}건`,
          rateText(line.count, counts.visits),
          deltaText(line.count, baseOf(line, ctx)),
          ...(yearAgo ? [deltaText(line.count, line.yoy)] : []),
        ],
  )
  const head = ['치료 묶음', '신환 (명)', '재진 (건)', '전체 내원 중', `${cmp}보다`, ...(yearAgo ? [YEAR_AGO_HEAD] : [])]
  const shown = table(head, rows, [0], counts.rows.map(({ group }) => group.key))
  // 묶음 그래프(stats-restore AC-17705.1): 저장된 날 줄로 센 묶음만(원장님별 날 줄이 없어 원장님을 고르면 없음, 작년과 견주면 회색 막대가 맞지 않아 없음).
  // 그림에만 싣는다 — 카드 표 글(table)은 MediAi · 받는 HTML 표 그대로(AC-17705.4)
  const charts = ctx.doc === null && ctx.cmp === 'prev' ? chartsIn(sliceOf(data).saved, counts.rows) : null
  let phrase: string | null = null
  const pick = ctx.rx
  const picked = pick.kind === 'group' ? counts.rows.find(({ group }) => group.key === pick.key) : undefined
  if (picked?.line) phrase = `${picked.group.name} 신환 ${nf(picked.line.newCount)}명 · 재진 ${nf(picked.line.returningCount)}건`
  else {
    const grown = counts.rows
      .flatMap(({ group, line }) => {
        const base = line === null ? null : baseOf(line, ctx)
        return line === null || base === null || base <= 0 ? [] : [{ group, p: permille(line.count - base, base) }]
      })
      .sort((a, b) => b.p - a.p)[0]
    if (grown !== undefined && grown.p > 0) phrase = `${iGa(grown.group.name)} ${cmp}보다 가장 많이 늘었어요 (건수 ▲ ${f1(grown.p)}%)`
  }
  const viz: Viz = { kind: 'table', table: shown, sortable: true, expandable: false, clickRows: false, ...(charts === null ? {} : { charts }) }
  return ok({ phrase, viz, table: shown })
}

/** 표 줄(묶음 숫자가 있는 줄)의 그래프만. 하나도 없으면 null */
function chartsIn(saved: RxSaved | null, rows: readonly GroupCount[]): Record<string, GroupChart> | null {
  if (saved === null) return null
  const charts: Record<string, GroupChart> = {}
  for (const { group, line } of rows) {
    const chart = saved.charts[group.key]
    if (line !== null && chart !== undefined) charts[group.key] = chart
  }
  return Object.keys(charts).length === 0 ? null : charts
}

function groupCount(data: BoardData, ctx: BoardCtx): CardModel {
  const counts = groupCounts(data, ctx)
  if (isModel(counts)) return counts
  const filled = counts.rows.flatMap(({ group, line }) => (line !== null && line.count > 0 ? [{ group, line }] : []))
  const bars = filled.map(({ group, line }) => ({ label: group.name, value: line.count, text: `${nf(line.count)}건` }))
  const cmp = cmpName(data.period, ctx)
  const shown = table(
    ['치료 묶음', '건수', `${cmp}보다`],
    filled.map(({ group, line }) => [group.name, `${nf(line.count)}건`, deltaText(line.count, baseOf(line, ctx))]),
    [0],
    filled.map(({ group }) => group.key),
  )
  const pick = ctx.rx
  const picked = pick.kind === 'group' ? bars.find((_, i) => filled[i]!.group.key === pick.key) : undefined
  const top = [...bars].sort((a, b) => b.value - a.value)[0]
  const phrase = picked !== undefined ? `${picked.label} ${picked.text}` : top === undefined ? null : `${top.label} ${iGa(top.text)} 가장 많아요`
  return ok({ phrase, viz: { kind: 'hbars', rows: bars }, table: shown })
}

// ── 43 처방 골라 보기 ─────────────────────────────────────

/**
 * 줄 하나: 칸 글(cells, 머리와 같은 수)과 합계 줄(c43Total)을 셀 숫자 — 건수 · 신환 · 재진, 비교 밑수(base = {비교}보다 칸의 앞 건수,
 * yoy = 작년 같은 달보다 칸의 작년 건수). 밑수 null = 견줄 수 없음
 */
export type C43Row = { code: string; name: string; count: number; newCount: number; returningCount: number; base: number | null; yoy: number | null; cells: (string | null)[] }
/**
 * rows = 그 기간 처방 모두(건수 많은 차례). gone = 그 기간엔 없고 비교 기간에만 있던 처방(0건 줄 칸, 밑수만 실음 — 옛 받는 HTML엔 없다).
 * groupedOnly = 의사랑(specs/uis-helper REQ-18119): 치료 묶음에 든 처방만 셌고 날마다 숫자는 없다. rows · gone에 없는 처방은 0건이 아니라 모른다
 */
export type C43Data = { head: string[]; rows: C43Row[]; gone?: C43Row[]; groupedOnly?: true }
const C43_FALLBACK = 10
/** 비교 칸이 시작하는 자리: 코드 · 이름 · 건수 · 신환 · 재진 · 신환율 · 재진율 다음(stats-restore AC-17702.1) */
const C43_COMPARE_AT = 7

/** 그 기간 줄이 없는 고른 처방(0건 줄): 0건 · 0명 · 0건 뒤 칸은 모두 비어 있고 칸 수는 머리와 같다(AC-17702.1 · rx-pick-yoy AC-17601.4) */
export function c43Blank(head: readonly string[], pick: { code: string; name: string }): C43Row {
  return {
    code: pick.code,
    name: pick.name,
    count: 0,
    newCount: 0,
    returningCount: 0,
    base: null,
    yoy: null,
    cells: [pick.code, pick.name, `${nf(0)}건`, `${nf(0)}명`, `${nf(0)}건`, ...head.slice(5).map(() => null)],
  }
}

/**
 * 고른 처방 한 줄(통계 탭 부품 · 의원 비교 펼친 표가 같이 쓴다): 그 기간 줄 → 비교 기간에만 있던 처방(칸은 0건 줄 그대로 · 비교 밑수는 비교 기간 건수,
 * 합계 줄이 표 복사 rxPickTotal처럼 그 건수도 센다, AC-17702.2) → 두 기간 모두 없으면 0건 줄(AC-17702.1)
 */
export function c43Pick(data: C43Data, pick: { code: string; name: string }): C43Row {
  const key = codeKey(pick.code)
  const now = data.rows.find((row) => codeKey(row.code) === key)
  if (now !== undefined) return now
  const gone = data.gone?.find((row) => codeKey(row.code) === key)
  const blank = c43Blank(data.head, pick)
  if (gone === undefined && data.groupedOnly) return { ...blank, cells: [pick.code, pick.name, ...data.head.slice(2).map(() => null)] }
  return gone === undefined ? blank : { ...blank, base: gone.base, yoy: gone.yoy }
}

/**
 * 고른 처방 합계 줄(AC-17702.2, rxPickView rxPickTotal과 같은 규칙): 둘 이상일 때만. 코드 칸 `합계` · 이름 칸 `{n}가지`, 건수 · 신환 · 재진은 합,
 * 비율은 합으로 다시 세고, 비교 칸은 견준 짝(밑수가 있는 줄)의 건수 합과 밑수 합끼리 증감이다. 칸 수는 머리와 같다
 */
export function c43Total(head: readonly string[], rows: readonly C43Row[]): (string | null)[] | null {
  if (rows.length < 2) return null
  const sum = (list: readonly C43Row[], of: (row: C43Row) => number) => list.reduce((total, row) => total + of(row), 0)
  const compared = (baseOf: (row: C43Row) => number | null) => {
    const pairs = rows.filter((row) => baseOf(row) !== null)
    return pairs.length === 0 ? null : deltaText(sum(pairs, (row) => row.count), sum(pairs, (row) => baseOf(row) ?? 0))
  }
  const count = sum(rows, (row) => row.count)
  const fresh = sum(rows, (row) => row.newCount)
  const back = sum(rows, (row) => row.returningCount)
  return [
    '합계',
    `${nf(rows.length)}가지`,
    `${nf(count)}건`,
    `${nf(fresh)}명`,
    `${nf(back)}건`,
    rateText(fresh, count),
    rateText(back, count),
    ...head.slice(C43_COMPARE_AT).map((_, i) => compared(i === 0 ? (row) => row.base : (row) => row.yoy)),
  ]
}

function rxPicker(data: BoardData, ctx: BoardCtx): CardModel {
  const slice = sliceOf(data)
  const cmp = cmpName(data.period, ctx)
  const yearAgo = yearAgoOn(data, ctx)
  const head = ['코드', '이름', '건수', '신환 (명)', '재진 (건)', '신환율', '재진율', `${cmp}보다`, ...(yearAgo ? [YEAR_AGO_HEAD] : [])]
  type Line = { code: string; name: string; line: RxSavedLine }
  let lines: Line[]
  let goneLines: Line[]
  // 이 기간 줄이 없는 처방은 견주는 쪽(비교 밑수 · 작년 칸)에 건수가 있을 때만 싣는다(AC-17702.2) — 안 보이는 쪽 날을 읽었는지에 따라 카드가 달라지지 않게(MediAi · 의원 비교 같은 카드)
  const compared = ({ line }: Line) => (baseOf(line, ctx) ?? 0) > 0 || (yearAgo && (line.yoy ?? 0) > 0)
  if (ctx.doc !== null) {
    const set = setOf(data, ctx)
    if (set === null) return bitEmpty(data)
    const all = Object.entries(set.lines).flatMap(([key, line]) =>
      key.startsWith('code:')
        ? [{ code: key.slice(5), name: slice.names[key] ?? key.slice(5), line: { count: line.visits, newCount: line.newPatients, returningCount: line.returning, prev: line.prevVisits, yoy: null } }]
        : [],
    )
    lines = all.filter(({ line }) => line.count > 0).sort((a, b) => b.line.count - a.line.count || (a.code < b.code ? -1 : 1))
    goneLines = all.filter((one) => one.line.count <= 0 && compared(one))
  } else {
    if (slice.saved === null) return NO_SAVED
    const lineOf = (code: RxSavedCode): Line => ({ code: code.key.slice(5), name: code.name, line: code })
    lines = slice.saved.codes.map(lineOf)
    goneLines = slice.saved.gone.map(lineOf).filter((one) => slice.saved?.fromTotals === true || compared(one))
  }
  // 신환율 · 재진율은 건수가 밑수다(stats-restore AC-17702.1). 건수 0이면 빈 칸(–)
  const rows: C43Row[] = lines.map(({ code, name, line }) => ({
    code,
    name,
    count: line.count,
    newCount: line.newCount,
    returningCount: line.returningCount,
    base: baseOf(line, ctx),
    yoy: yearAgo ? line.yoy : null,
    cells: [
      code,
      name,
      `${nf(line.count)}건`,
      `${nf(line.newCount)}명`,
      `${nf(line.returningCount)}건`,
      rateText(line.newCount, line.count),
      rateText(line.returningCount, line.count),
      deltaText(line.count, baseOf(line, ctx)),
      ...(yearAgo ? [deltaText(line.count, line.yoy)] : []),
    ],
  }))
  const top = rows.slice(0, C43_FALLBACK)
  const fallback = table(
    head,
    top.map((row) => row.cells),
    [0, 1],
    top.map((row) => `code:${row.code}`),
  )
  // 비교 기간에만 있던 처방: 칸은 0건 줄 그대로(AC-17702.1), 합계 줄이 셀 밑수만(AC-17702.2)
  const gone = goneLines.map(({ code, name, line }) => ({ ...c43Blank(head, { code, name }), base: baseOf(line, ctx), yoy: yearAgo ? line.yoy : null }))
  const grouped = slice.saved?.fromTotals === true
  const shown: C43Data = { head, rows, ...(gone.length === 0 ? {} : { gone }), ...(grouped ? { groupedOnly: true } : {}) }
  return ok({ viz: { kind: 'custom', key: 'c43', data: shown, fallback }, table: fallback, ...(grouped ? { compare: '의사랑은 치료 묶음에 든 처방만 셀 수 있어요.' } : {}) })
}

// ── 44 함께 받은 치료 ─────────────────────────────────────

function together(data: BoardData, ctx: BoardCtx): CardModel {
  if (data.notes.uisarang) return UIS
  const set = setOf(data, ctx)
  if (set === null) return bitEmpty(data)
  const groups = data.clinic.groups.slice(0, HEAT_GROUPS)
  const cells = groups.map((row) =>
    groups.map((col) => {
      if (row.key === col.key) return null
      const base = set.together.base[row.key] ?? 0
      return base > 0 ? shareNum(set.together.pairs[`${row.key}>${col.key}`] ?? 0, base) : null
    }),
  )
  const names = groups.map((group) => group.name)
  const pct = (cell: number) => `${cell.toFixed(1)}%`
  const shown = table(
    ['이 치료를 받은 날', ...names],
    groups.map((group, i) => [group.name, ...cells[i]!.map((cell) => (cell === null ? null : pct(cell)))]),
    [0],
    groups.map((group) => group.key),
  )
  const pick = ctx.rx
  const rowIndex = pick.kind === 'group' ? groups.findIndex((group) => group.key === pick.key) : -1
  let best: { i: number; j: number; v: number } | null = null
  cells.forEach((line, i) => {
    if (rowIndex >= 0 && i !== rowIndex) return
    line.forEach((v, j) => {
      if (v !== null && v > 0 && (best === null || v > best.v)) best = { i, j, v }
    })
  })
  const found = best as { i: number; j: number; v: number } | null
  const phrase = found === null ? null : `${eulReul(names[found.i]!)} 받은 날 가운데 ${pct(found.v)}는 ${names[found.j]!}도 함께 받아요`
  // 그림은 짝마다 막대(큰 차례 6줄, 같으면 표 차례) — 색칸(모든 짝)은 표에만(design.md §20 카드 44)
  const pairs = cells
    .flatMap((line, i) => line.flatMap((v, j) => (v !== null && v > 0 ? [{ i, j, v }] : [])))
    .sort((a, b) => b.v - a.v || a.i - b.i || a.j - b.j)
    .slice(0, TOP_PAIRS)
  const rows = pairs.map(({ i, j, v }) => ({ label: `${names[i]!} 받은 날 → ${names[j]!}도`, value: v, text: pct(v) }))
  return ok({ phrase, viz: rows.length === 0 ? null : { kind: 'hbars', rows }, table: shown })
}

// ── 46 진료만 온 비율 ─────────────────────────────────────

const monthLabel = (month: string) => `${Number(month.slice(5))}월`
const plainShare = (plain: PlainTotals | null | undefined) => (plain === null || plain === undefined || plain.visits <= 0 ? null : shareNum(plain.plain, plain.visits))

type MonthPoint = { month: string; partial: boolean; plain: PlainTotals | null }
function monthPoints(data: BoardData, ctx: BoardCtx): MonthPoint[] {
  return sliceOf(data).months.map((m) => ({ month: m.month, partial: m.partial, plain: ctx.doc === null ? m.all : (m.byDoc[docKey(ctx.doc)] ?? null) }))
}
/** 마지막 다 찬 달과 그 앞 달(값이 있을 때만) */
function lastFull(points: readonly MonthPoint[]): { now: MonthPoint; before: MonthPoint | null } | null {
  for (let i = points.length - 1; i >= 0; i--) {
    const point = points[i]!
    if (point.partial || point.plain === null || point.plain.visits <= 0) continue
    const before = points[i - 1]
    return { now: point, before: before !== undefined && before.plain !== null && before.plain.visits > 0 ? before : null }
  }
  return null
}

function plainVisits(data: BoardData, ctx: BoardCtx): CardModel {
  if (data.notes.uisarang) return UIS
  const points = monthPoints(data, ctx)
  const values = points.map((point) => plainShare(point.plain))
  if (values.every((v) => v === null)) {
    const set = setOf(data, ctx)
    if (set === null) return bitEmpty(data)
    const value = plainShare(set.plain)
    return ok({
      num: value === null ? null : { value, unit: '%', digits: 1 },
      compare: `${data.period.name} 내원 ${nf(set.plain.visits)}건 가운데 ${nf(set.plain.plain)}건이 진찰·약만 받았어요`,
      table: table(['기간', '진찰·약만 비율', '진찰·약만 받은 내원', '전체 내원'], [[data.period.name, rateText(set.plain.plain, set.plain.visits), `${nf(set.plain.plain)}건`, `${nf(set.plain.visits)}건`]], [0]),
    })
  }
  const labels = points.map((point) => monthLabel(point.month))
  const full = lastFull(points)
  const now = full === null ? null : plainShare(full.now.plain)
  const before = full?.before ? plainShare(full.before.plain) : null
  const shown = table(
    ['달', '진찰·약만 비율', '진찰·약만 받은 내원', '전체 내원'],
    points.map((point) => [
      monthLabel(point.month),
      point.plain === null ? null : rateText(point.plain.plain, point.plain.visits),
      point.plain === null ? null : `${nf(point.plain.plain)}건`,
      point.plain === null ? null : `${nf(point.plain.visits)}건`,
    ]),
    [0],
  )
  return ok({
    num: now === null ? null : { value: now, unit: '%', digits: 1 },
    delta: now === null || before === null ? null : { abs: round1(now - before), pct: null, unit: '%', rate: true, better: 'down' },
    viz: { kind: 'bars', labels, values, unit: '%', partialLast: points.at(-1)?.partial ?? false },
    alt: { kind: 'lines', labels, series: [{ name: '진찰·약만 비율', values }], unit: '%' },
    compare: full === null ? null : `${monthLabel(full.now.month)} 내원 ${nf(full.now.plain!.visits)}건 가운데 ${nf(full.now.plain!.plain)}건이 진찰·약만 받았어요`,
    table: shown,
  })
}

// ── 47 치료 넘어감 흐름 ───────────────────────────────────

function flow(data: BoardData, ctx: BoardCtx): CardModel {
  if (data.notes.uisarang) return UIS
  const set = setOf(data, ctx)
  if (set === null) return bitEmpty(data)
  const groups = data.clinic.groups
  const order = new Map(groups.map((group, i) => [group.key, i]))
  const pairs = Object.entries(set.flow.pairs).flatMap(([key, n]) => {
    const [a, b] = key.split('>')
    const base = set.flow.base[a ?? ''] ?? 0
    if (a === undefined || b === undefined || !order.has(a) || !order.has(b) || base <= 0 || n <= 0) return []
    return [{ a, b, n, p: permille(n, base) }]
  })
  pairs.sort((x, y) => y.p - x.p || y.n - x.n || order.get(x.a)! - order.get(y.a)! || order.get(x.b)! - order.get(y.b)!)
  const pick = ctx.rx
  const mine = pick.kind === 'group' ? pairs.filter((pair) => pair.a === pick.key) : []
  const top = (mine.length > 0 ? mine : pairs).slice(0, TOP_FLOW)
  if (top.length === 0) return NO_FLOW
  const nameOf = (key: string) => groups[order.get(key)!]!.name
  const rows = top.map((pair) => ({ label: `${nameOf(pair.a)} → ${nameOf(pair.b)}`, value: pair.p / 10, text: `${f1(pair.p)}%` }))
  const first = top[0]!
  return ok({
    phrase: `${nameOf(first.a)} 받은 신환 ${iGa(rows[0]!.text)} 다음에 ${euro(nameOf(first.b))} 넘어가요`,
    viz: { kind: 'hbars', rows },
    table: table(
      ['첫날 치료', '다음 번 치료', '첫날 그 치료 받은 신환 중'],
      top.map((pair, i) => [nameOf(pair.a), nameOf(pair.b), rows[i]!.text]),
      [0, 1],
    ),
  })
}

// ── 48 · 49 상병 부위 ─────────────────────────────────────

export type C48Row = { key: string; label: string; value: number; text: string }
export type C48Other = { label: string; text: string; mono: boolean }
export type C48Data = { rows: C48Row[]; other: C48Other[] }

const partName = new Map(BODY_PARTS.map((part) => [part.id, part.name]))
const partOrder = new Map(BODY_PARTS.map((part, i) => [part.id, i]))

function dxOf(data: BoardData, ctx: BoardCtx): DxTotals | CardModel {
  if (data.notes.uisarang) return UIS
  const set = setOf(data, ctx)
  if (set === null) return data.notes.helperOld ? OLD_HELPER : NOT_LOADED
  return set.dx ?? OLD_HELPER
}

// 큰 차례, 같으면 표 차례, 기타는 끝(0인 부위는 뺀다)
function rankParts<T extends { part: string }>(parts: readonly T[], size: (part: T) => number): T[] {
  return parts
    .filter((part) => size(part) > 0)
    .sort((a, b) => Number(a.part === 'other') - Number(b.part === 'other') || size(b) - size(a) || partOrder.get(a.part as never)! - partOrder.get(b.part as never)!)
}

function dxPatients(data: BoardData, ctx: BoardCtx): CardModel {
  const dx = dxOf(data, ctx)
  if (isModel(dx)) return dx
  const parts = rankParts(dx.parts, (part) => part.patients)
  if (parts.length === 0) return NO_DX
  const total = dx.parts.reduce((sum, part) => sum + part.patients, 0)
  const rows: C48Row[] = parts.map((part) => ({
    key: `part:${part.part}`,
    label: partName.get(part.part)!,
    value: part.patients,
    text: `${nf(part.patients)}명 · ${man(part.amount)}만원`,
  }))
  const other: C48Other[] = [
    ...dx.other.codes.map((code) => ({ label: code.code, text: `${nf(code.patients)}명`, mono: true })),
    ...(dx.other.restCodes > 0 ? [{ label: `그 밖 ${nf(dx.other.restCodes)}개 코드`, text: `${nf(dx.other.restPatients)}명`, mono: false }] : []),
  ]
  const fallback: TableModel = {
    head: ['부위', '환자', '매출'],
    rows: parts.map((part) => [partName.get(part.part)!, `${nf(part.patients)}명`, `${man(part.amount)}만원`]),
    lefts: [0],
    rowKeys: rows.map((row) => row.key),
    ...(other.length > 0 && parts.some((part) => part.part === 'other') ? { children: { 'part:other': other.map((item) => [item.label, item.text, null]) } } : {}),
  }
  const top = parts.find((part) => part.part !== 'other')
  const shown: C48Data = { rows, other }
  return ok({
    phrase: top === undefined ? null : `${partName.get(top.part)!} 환자가 가장 많아요 (전체 환자의 ${f1(permille(top.patients, total))}%)`,
    viz: { kind: 'custom', key: 'c48', data: shown, fallback },
    table: fallback,
  })
}

function dxTreat(data: BoardData, ctx: BoardCtx): CardModel {
  const dx = dxOf(data, ctx)
  if (isModel(dx)) return dx
  const parts = rankParts(dx.parts, (part) => part.visits)
  if (parts.length === 0) return NO_DX
  const groups = data.clinic.groups.slice(0, HEAT_GROUPS)
  const cells = parts.map((part) => groups.map((group) => shareNum(part.groups[group.key] ?? 0, part.visits)))
  const names = groups.map((group) => group.name)
  const rowNames = parts.map((part) => partName.get(part.part)!)
  // 부위 몫이 전체 몫보다 가장 많이 높은 칸(기타 뺌)
  const visits = dx.parts.reduce((sum, part) => sum + part.visits, 0)
  let best: { i: number; j: number; lift: number } | null = null
  parts.forEach((part, i) => {
    if (part.part === 'other') return
    groups.forEach((group, j) => {
      const all = dx.parts.reduce((sum, item) => sum + (item.groups[group.key] ?? 0), 0)
      const lift = cells[i]![j]! - (visits > 0 ? shareNum(all, visits) : 0)
      if (cells[i]![j]! > 0 && lift > 0 && (best === null || lift > best.lift)) best = { i, j, lift }
    })
  })
  const found = best as { i: number; j: number; lift: number } | null
  // 그림은 부위마다 한 문장: 그 줄 큰 두 칸(같으면 묶음 차례, 0은 뺌 · 모두 0이면 그 부위 줄 없음) — 모든 칸은 표에(design.md §20 카드 49)
  const lines = parts.flatMap((_, i) => {
    const top = cells[i]!
      .map((value, j) => ({ value, j }))
      .filter((cell) => cell.value > 0)
      .sort((a, b) => b.value - a.value || a.j - b.j)
      .slice(0, 2)
    if (top.length === 0) return []
    return [{ text: `${rowNames[i]!} 환자: ${top.map((cell) => `${names[cell.j]!} ${cell.value.toFixed(1)}%`).join(' · ')}`, tone: null, sub: null }]
  })
  return ok({
    phrase: found === null ? null : `${rowNames[found.i]} 환자는 다른 부위보다 ${eulReul(names[found.j]!)} 더 많이 받아요 (내원의 ${cells[found.i]![found.j]!.toFixed(1)}%)`,
    viz: lines.length === 0 ? null : { kind: 'sentences', rows: lines },
    table: table(
      ['부위', ...names],
      parts.map((_, i) => [rowNames[i]!, ...cells[i]!.map((cell) => `${cell.toFixed(1)}%`)]),
      [0],
      parts.map((part) => `part:${part.part}`),
    ),
  })
}

export const MODELS: ModelMap = {
  cRX: rxOverview,
  c42: groupTrend,
  c45: groupCount,
  c46: plainVisits,
  c43: rxPicker,
  c44: together,
  c47: flow,
  c48: dxPatients,
  c49: dxTreat,
}

// ── 위 4칸(SUMMARY_CELLS.rx) ───────────────────────────────

/**
 * 진료·처방 탭 위 칸 값. '치료 받은 내원' = 46의 마지막 다 찬 달 (내원 − 진료만) ÷ 내원(변화는 비율 변화 rate — 글은 format.ts가 앞%→이번%로 씀),
 * 'grp1'~'grp3' = 45의 그 차례 묶음 건수와 비교 변화. 셀 수 없으면 null
 */
export function rxSummaryCell(data: BoardData, ctx: BoardCtx, pick: string): { num: Num; delta: Delta } | null {
  if (pick === '치료 받은 내원') {
    const treated = (plain: PlainTotals) => shareNum(plain.visits - plain.plain, plain.visits)
    const full = lastFull(monthPoints(data, ctx))
    if (full !== null) {
      const now = treated(full.now.plain!)
      const before = full.before === null ? null : treated(full.before.plain!)
      return { num: { value: now, unit: '%', digits: 1 }, delta: before === null ? null : { abs: round1(now - before), pct: null, unit: '%', rate: true, better: 'up' } }
    }
    const set = setOf(data, ctx)
    if (set === null || set.plain.visits <= 0) return null
    return { num: { value: treated(set.plain), unit: '%', digits: 1 }, delta: null }
  }
  const match = /^grp([1-9])$/.exec(pick)
  if (match === null) return null
  const counts = groupCounts(data, ctx)
  if (isModel(counts)) return null
  const row = counts.rows[Number(match[1]) - 1]
  if (row === undefined || row.line === null) return null
  return { num: { value: row.line.count, unit: '건', digits: 0 }, delta: countDelta(row.line.count, baseOf(row.line, ctx)) }
}
