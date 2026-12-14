import { docKey } from '@/lib/analytics/board/docKey'
import type { MixLite, PatientsCut, PatientsDoc, PatientsTotals, SplitLite } from '@/lib/analytics/board/patients'
import type { BoardCtx, BoardPeriod, CardModel, Delta, Num, NumUnit, TableModel, Viz } from '@/types/statsBoard'
import type { BoardData, ModelMap } from '../collect'
import type { DaySums, PatientsSlice } from '../collect/patients'

// 환자 탭 카드 모델(spec stats-board REQ-10012 · REQ-10004, design.md §1): 항목 id → (BoardData, 거르기) → CardModel, 순수.
// 받는 HTML도 이 파일을 담으므로 타입 말고는 아무것도 불러오지 않는다.
// 거르기가 꺼져 있으면 이미 있는 카드는 저장된 숫자(지금 셈과 같은 값)를, 켜져 있으면 Worker 합계(totals)의 그 칸을 쓴다.
// 비율은 소수 첫째까지 버림, 만원은 버림, 금액은 원 단위 정수(requirements '말 규칙')

// ── 글 · 수 ─────────────────────────────────────────────

const comma = (n: number) => n.toLocaleString('en-US')
const rate = (part: number, whole: number): number | null => (whole === 0 ? null : Math.floor((part * 1000) / whole) / 10)
const man1 = (won: number) => Math.floor(won / 1000) / 10 // 만원, 소수 첫째 버림
const manText = (won: number) => (Math.abs(won) >= 10_000 ? `${comma(Math.floor(won / 10_000))}만원` : `${comma(won)}원`)
/** 비율 글: 버린 값(소수 첫째)을 늘 한 자리로 — '20.0%' · '19.4%'(한 표에 '20%'와 '19.4%'가 섞이지 않게) */
const one = (value: number) => value.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const pct = (value: number | null) => (value === null ? '–' : `${one(value)}%`)
const md = (ymd: string) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`
const num = (value: number, unit: NumUnit, digits: 0 | 1 = 0): Num => ({ value, unit, digits })

function hasFinal(word: string): boolean {
  const code = word.charCodeAt(word.length - 1)
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0
  return /[013678]$/.test(word) // 영 · 일 · 삼 · 육 · 칠 · 팔
}
const eunNeun = (word: string) => `${word}${hasFinal(word) ? '은' : '는'}`
const eulReul = (word: string) => `${word}${hasFinal(word) ? '을' : '를'}`

const EMPTY_TABLE: TableModel = { head: [], rows: [], lefts: [] }
const note = (title: string, text: string): CardModel => ({ kind: 'empty', note: { title, text } })
const HELPER_OLD = note('', '도우미를 업데이트하면 보여요')
const UISARANG = note('', '의사랑 의원은 셀 수 없어요')
const NOT_HERE = note('비트 PC에서 불러오면 보여요', '환자 한 명 한 명의 진료 기록은 병원 밖에 두지 않아서, 비트가 깔린 PC에서 불러와야 볼 수 있어요.')
const NO_SAVED = note('자료 없음', '이 기간에 저장된 숫자가 없어요.')
const NO_VISITS = note('자료 없음', '이 기간에 불러온 접수가 없어요.')
const NO_DOCTOR = note('', '이 기간에 이 원장님 접수가 없어요')
const OLD_FIRST90 = note('', '도우미 프로그램이 옛날 판이라 90일초진을 따로 세지 못해요. 지금은 재진 숫자에 들어 있어요.')

type OkFields = { num?: Num | null; phrase?: string | null; delta?: Delta; viz?: Viz | null; compare?: string | null; table?: TableModel }
function ok(fields: OkFields): CardModel {
  return {
    kind: 'ok',
    num: fields.num ?? null,
    phrase: fields.phrase ?? null,
    delta: fields.delta ?? null,
    viz: fields.viz ?? null,
    alt: null,
    compare: fields.compare ?? null,
    table: fields.table ?? EMPTY_TABLE,
    tags: [],
  }
}
const tableViz = (table: TableModel, clickRows = false): Viz => ({ kind: 'table', table, sortable: true, expandable: false, clickRows })

function countDelta(now: number, prev: number | null, unit: NumUnit, better: 'up' | 'down' = 'up'): Delta {
  if (prev === null) return null
  return { abs: now - prev, pct: prev === 0 ? null : Math.trunc(((now - prev) * 1000) / prev) / 10, unit, rate: false, better }
}
// 소수 첫째 자리 두 값의 차이(10배 정수로 셈해 오차 없이)
function tenthDelta(now: number, prev: number | null, unit: NumUnit, isRate: boolean, better: 'up' | 'down'): Delta {
  if (prev === null) return null
  const a = Math.round(now * 10)
  const b = Math.round(prev * 10)
  return { abs: (a - b) / 10, pct: isRate || b === 0 ? null : Math.trunc(((a - b) * 1000) / b) / 10, unit, rate: isRate, better }
}

const yoyName = (period: BoardPeriod) => (period.key === 'this' || period.key === 'last' || /^m\d/.test(period.key) ? '작년 같은 달' : '작년 같은 때')
const compareName = (data: BoardData, ctx: BoardCtx) => (ctx.cmp === 'yoy' ? yoyName(data.period) : data.period.prevName)
const BUCKET_HEAD: Record<PatientsTotals['bucket'], string> = { day: '날', week: '주', month: '달' }

// ── 자료 고르기 ─────────────────────────────────────────

const isModel = (x: object): x is CardModel => 'kind' in x
const sliceOf = (data: BoardData): PatientsSlice => data.slices.patients
const filtered = (ctx: BoardCtx) => ctx.doc !== null || ctx.rx.kind !== 'all'

// 새 합계가 필요한 카드: 의사랑 → 옛 도우미 → 비트 칸 없음
function totalsOf(data: BoardData): PatientsTotals | CardModel {
  if (data.notes.uisarang) return UISARANG
  const totals = sliceOf(data).totals
  if (totals === null) return data.notes.helperOld ? HELPER_OLD : NOT_HERE
  return totals
}

const rxKey = (ctx: BoardCtx) => (ctx.rx.kind === 'group' ? ctx.rx.key : ctx.rx.kind === 'code' ? `code:${ctx.rx.code}` : null)

/** 처방 코드는 대소문자를 가리지 않는다(misread-fix AC-14703.1). 열쇠는 묶음에 적힌 글자이고, 처방 표 · 보고 · MediAi는 대문자로 고른다 */
const sameCode = (a: string, b: string) => a.toUpperCase() === b.toUpperCase()
function byRxOf({ byRx }: PatientsTotals, rx: string): PatientsCut | undefined {
  if (byRx[rx] !== undefined || !rx.startsWith('code:')) return byRx[rx]
  return Object.entries(byRx).find(([key]) => key.startsWith('code:') && sameCode(key, rx))?.[1]
}

// 거르기 칸(원장님 · 처방 묶음 · 묶음에 든 코드 · 원장님 × 묶음)
function cutOf(totals: PatientsTotals, ctx: BoardCtx): PatientsCut | CardModel {
  const rx = rxKey(ctx)
  if (ctx.doc === null) return rx === null ? totals.all : (byRxOf(totals, rx) ?? note('', '처방 묶음에 든 코드만 나눠 볼 수 있어요'))
  const doc = totals.byDoc[docKey(ctx.doc)]
  if (doc === undefined) return NO_DOCTOR
  if (rx === null) return doc
  if (ctx.rx.kind === 'code') return note('', '원장님과 함께 볼 때는 처방 묶음으로 골라 주세요')
  return totals.byDocRx[docKey(ctx.doc)]?.[rx] ?? note('', '이 처방 묶음은 나눠 셀 수 없어요')
}

function docOf(totals: PatientsTotals, ctx: BoardCtx): PatientsDoc | CardModel {
  if (ctx.doc === null) return totals.doc.all
  return totals.doc.byDoc[docKey(ctx.doc)] ?? NO_DOCTOR
}

// ── 18 · 20 · 19: 신환 · 90일초진 · 내원 ─────────────────

type Flow = { now: DaySums; prev: DaySums | null; series: [number, number | null, number][]; labels: string[]; bucket: PatientsTotals['bucket']; prevKnown: boolean }

const cutSums = ([visits, , newPatients, first90]: PatientsCut['now'], series: PatientsCut['series']): DaySums => {
  const fresh = series.reduce((sum, [n]) => sum + n, 0)
  return { visits, newPatients, first90, returning: visits - fresh - first90 }
}

function flowOf(data: BoardData, ctx: BoardCtx): Flow | CardModel {
  const days = sliceOf(data).days
  if (!filtered(ctx) && days !== null) {
    const prev = ctx.cmp === 'yoy' ? days.yoy : days.prev
    return { now: days.now, prev, series: days.series, labels: days.labels, bucket: days.bucket, prevKnown: true }
  }
  if (!filtered(ctx) && sliceOf(data).totals === null) return data.notes.uisarang ? UISARANG : NO_SAVED
  const totals = totalsOf(data)
  if (isModel(totals)) return totals
  const cut = cutOf(totals, ctx)
  if (isModel(cut)) return cut
  const prev = ctx.cmp === 'yoy' || cut.prev === null ? null : cutSums(cut.prev, [])
  return { now: cutSums(cut.now, cut.series), prev, series: cut.series, labels: totals.buckets, bucket: totals.bucket, prevKnown: ctx.cmp !== 'yoy' }
}

function flowCompare(data: BoardData, ctx: BoardCtx, flow: Flow, now: number, prev: number | null, unit: NumUnit): string | null {
  if (!flow.prevKnown) return '원장님·처방을 골라 볼 때는 작년 같은 때와 견줄 수 없어요'
  if (prev === null) return null
  return `${compareName(data, ctx)} ${comma(prev)}${unit} → ${data.period.name} ${comma(now)}${unit}`
}

// 합친 의사랑 자료로 그린 20은 숫자 아래 마지막 줄에 의사랑 셈 방법 한 줄(specs/uis-merge design.md §5-2, AC-11110.8)
const UIS_F90 = "90일초진은 의사랑 '초진' 가운데 신환이 아닌 접수로 셌어요."
const withUisF90 = (compare: string | null) => (compare === null || compare === '' ? UIS_F90 : `${compare}\n${UIS_F90}`)

function countCard(pick: 'new' | 'f90') {
  return (data: BoardData, ctx: BoardCtx): CardModel => {
    const flow = flowOf(data, ctx)
    if (isModel(flow)) return flow
    const of = (sums: DaySums) => (pick === 'new' ? sums.newPatients : sums.first90)
    const now = of(flow.now)
    if (now === null) return OLD_FIRST90
    // 새 합계의 신환은 사람 수(한 사람 한 번), 지난 기간도 같은 셈이다
    const prev = flow.prev === null ? null : of(flow.prev)
    const values = flow.series.map(([n, f]) => (pick === 'new' ? n : f))
    const name = pick === 'new' ? '신환' : '90일초진'
    const compare = flowCompare(data, ctx, flow, now, prev, '명')
    return ok({
      num: num(now, '명'),
      delta: countDelta(now, prev, '명'),
      viz: { kind: 'spark', values, partialLast: data.period.partial },
      compare: pick === 'f90' && (data.notes.uisCaps ?? null) !== null ? withUisF90(compare) : compare,
      table: { head: [BUCKET_HEAD[flow.bucket], name], rows: flow.labels.map((label, i) => [label, values[i] ?? null]), lefts: [0] },
    })
  }
}

function visitsCard(data: BoardData, ctx: BoardCtx): CardModel {
  const flow = flowOf(data, ctx)
  if (isModel(flow)) return flow
  const { now, prev } = flow
  const known = now.first90 !== null
  const fresh = flow.series.reduce((sum, [n]) => sum + n, 0)
  const f90 = now.first90 ?? 0
  const back = now.visits - fresh - f90
  const series = known
    ? [
        { name: '신환', values: flow.series.map(([n]) => n) },
        { name: '90일초진', values: flow.series.map(([, f]) => f ?? 0) },
        { name: '재진', values: flow.series.map(([, , r]) => r) },
      ]
    : [
        { name: '신환', values: flow.series.map(([n]) => n) },
        { name: '재진', values: flow.series.map(([, f, r]) => r + (f ?? 0)) },
      ]
  const phrase = known
    ? `내원 ${comma(now.visits)}건 가운데 신환 ${comma(fresh)}건 · 90일초진 ${comma(f90)}건 · 재진 ${comma(back)}건`
    : `내원 ${comma(now.visits)}건 가운데 신환 ${comma(fresh)}건 · 재진 ${comma(back)}건 (90일초진은 재진에 넣음)`
  const prevVisits = prev === null ? null : prev.visits
  // 꼬리 글 = 그림 막대의 기간 합(design.md §20 카드 19). 90일초진을 모르면 셋으로 나눌 수 없어 지금 비교 글 그대로
  const total = (i: number) => comma(series[i]?.values.reduce((sum, n) => sum + n, 0) ?? 0)
  return ok({
    num: num(now.visits, '건'),
    phrase,
    delta: countDelta(now.visits, prevVisits, '건'),
    viz: { kind: 'stack', labels: flow.labels, series },
    compare: known ? `신환 ${total(0)}건 · 90일초진 ${total(1)}건 · 재진 ${total(2)}건` : flowCompare(data, ctx, flow, now.visits, prevVisits, '건'),
    table: {
      head: [BUCKET_HEAD[flow.bucket], '신환', '90일초진', '재진', '합계'],
      rows: flow.labels.map((label, i) => {
        const [n, f, r] = flow.series[i] ?? [0, null, 0]
        return [label, n, f, r, n + (f ?? 0) + r]
      }),
      lefts: [0],
    },
  })
}

// ── 6 신환 1명당 매출 ───────────────────────────────────

function valueCard(data: BoardData, ctx: BoardCtx): CardModel {
  const slice = sliceOf(data)
  let value: { n: number; average: number; times: number } | null = filtered(ctx) ? null : slice.value
  if (value === null) {
    const totals = totalsOf(data)
    if (isModel(totals)) return totals
    const cut = cutOf(totals, ctx)
    if (isModel(cut)) return cut
    if (cut.value === null) return HELPER_OLD
    const [n, amount, days] = cut.value
    value = { n, average: n === 0 ? 0 : Math.trunc(amount / n), times: n === 0 ? 0 : Math.trunc((days * 10) / n) / 10 }
  }
  if (value.n === 0) return note('', '이 기간에 신환이 없어요')
  const months = filtered(ctx) ? [] : slice.valueMonths
  return ok({
    num: num(man1(value.average), '만원', 1),
    viz: months.length === 0 ? null : { kind: 'spark', values: months.map((one) => (one.n === 0 ? null : man1(one.average))), partialLast: false },
    compare: `신환 ${comma(value.n)}명 · 한 사람이 평균 ${value.times}번 왔어요`,
    table: {
      head: ['항목', '값'],
      rows: [
        ['신환', `${comma(value.n)}명`],
        ['1명당 매출', `${comma(value.average)}원`],
        ['한 사람 평균 내원', `${value.times}회`],
        ...months.map((one): (string | number | null)[] => [`${Number(one.month.slice(5))}월 신환 1명당 매출`, `${comma(one.average)}원`]),
      ],
      lefts: [0],
    },
  })
}

// ── 23 신환 예약률 ─────────────────────────────────────

function reserveCard(data: BoardData, ctx: BoardCtx): CardModel {
  if (ctx.doc !== null) return { kind: 'dim', why: 'doc' } // 수납일지에는 원장님 칸이 없다
  const { rsv, rsvPrev } = sliceOf(data)
  if (rsv === null) return note('', '수납일지를 읽으면 보여요')
  if (rsv === 'reading') return note('', '수납일지를 읽는 중이에요')
  if (rsv === 'failed') return note('', '수납일지를 읽지 못했어요')
  if (rsv.days === 0) return note('', '보는 기간에 수납일지를 마감한 날이 없어요')
  const now = rate(rsv.rsvFirst, rsv.first)
  if (now === null) return note('', '마감한 날에 신환이 없어요')
  const prev = ctx.cmp === 'prev' && rsvPrev !== null ? rate(rsvPrev.rsvFirst, rsvPrev.first) : null
  return ok({
    num: num(now, '%', 1),
    phrase: `신환 ${comma(rsv.first)}명 가운데 ${comma(rsv.rsvFirst)}명이 다음 예약을 잡고 갔어요`,
    delta: tenthDelta(now, prev, '%', true, 'up'),
    compare: `수납일지를 마감한 ${rsv.days}일만 셌어요${rsv.late > 0 ? ` · 그날 넘겨 마감한 날 ${rsv.late}일` : ''}`,
    table: {
      head: ['항목', '값'],
      rows: [
        ['마감한 날', `${rsv.days}일`],
        ['신환', `${comma(rsv.first)}명`],
        ['예약 잡은 신환', `${comma(rsv.rsvFirst)}명`],
        ['그날 넘겨 마감한 날', `${rsv.late}일`],
      ],
      lefts: [0],
    },
  })
}

// ── 25 신환 요일·시간대 ─────────────────────────────────

const WEEKDAYS = ['월', '화', '수', '목', '금', '토']
const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17]

function heatCard(data: BoardData, ctx: BoardCtx): CardModel {
  const totals = totalsOf(data)
  if (isModel(totals)) return totals
  const cut = cutOf(totals, ctx)
  if (isModel(cut)) return cut
  let best = { row: -1, col: -1, n: 0 }
  cut.heat.forEach((row, r) =>
    row.forEach((n, c) => {
      if (n > best.n) best = { row: r, col: c, n }
    }),
  )
  // 그림 = [요일별 | 시간별] 막대(design.md §20 카드 25): 요일 줄 합 · 시간 칸 합. 요일 × 시간 칸은 표에 그대로
  const byDay = cut.heat.map((row) => row.reduce((sum, n) => sum + n, 0))
  const byHour = HOURS.map((_, c) => cut.heat.reduce((sum, row) => sum + (row[c] ?? 0), 0))
  return ok({
    phrase: best.n === 0 ? '이 기간에 신환이 없어요' : `${WEEKDAYS[best.row]}요일 ${HOURS[best.col]}시에 신환이 가장 많아요 (${comma(best.n)}명)`,
    viz: {
      kind: 'tabs',
      tabs: [
        { name: '요일별', viz: { kind: 'bars', labels: [...WEEKDAYS], values: byDay, unit: '명', partialLast: false } },
        { name: '시간별', viz: { kind: 'bars', labels: HOURS.map((hour) => `${hour}시`), values: byHour, unit: '명', partialLast: false } },
      ],
    },
    compare: cut.heatUnknown > 0 ? `접수 시각을 모르는 신환 ${comma(cut.heatUnknown)}명은 빼고 셌어요` : null,
    table: { head: ['요일', ...HOURS.map((hour) => `${hour}시`)], rows: cut.heat.map((row, r) => [WEEKDAYS[r] ?? '', ...row]), lefts: [0] },
  })
}

// ── 27 광고비 대비 신환 ─────────────────────────────────

function adCard(data: BoardData): CardModel {
  const { ad } = sliceOf(data)
  if (ad.every((one) => one.amount === null)) return note('', '설정에 달마다 광고비를 적으면 보여요')
  const values = ad.map((one) => (one.amount === null || one.newPatients === null || one.newPatients === 0 ? null : Math.floor(one.amount / (one.newPatients * 1000)) / 10))
  const labels = ad.map((one) => `${Number(one.month.slice(5))}월`)
  const done = values.map((value, i) => (ad[i]?.partial ? null : value))
  let at = done.findLastIndex((value) => value !== null)
  if (at < 0) at = values.findLastIndex((value) => value !== null)
  const table: TableModel = {
    head: ['달', '광고비', '신환', '신환 1명당 광고비'],
    rows: ad.map((one, i) => [
      labels[i] ?? '',
      one.amount === null ? '–' : manText(one.amount),
      one.newPatients === null ? '–' : `${comma(one.newPatients)}명`,
      values[i] === null ? '–' : `${values[i]}만원`,
    ]),
    lefts: [0],
  }
  const viz: Viz = { kind: 'bars', labels, values, unit: '만원', partialLast: ad[ad.length - 1]?.partial ?? false }
  const shown = ad[at]
  const value = values[at] ?? null
  if (shown === undefined || value === null) return ok({ phrase: '광고비를 적은 달의 신환 숫자가 없어요', viz, table })
  const before = at > 0 ? (values[at - 1] ?? null) : null
  return ok({
    num: num(value, '만원', 1),
    delta: tenthDelta(value, before, '만원', false, 'down'),
    viz,
    compare: `광고비 ${manText(shown.amount ?? 0)}을 신환 ${comma(shown.newPatients ?? 0)}명으로 나눴어요`,
    table,
  })
}

// ── 22 처방별 신환·재진 ─────────────────────────────────

function splitCard(data: BoardData, ctx: BoardCtx): CardModel {
  let lines: SplitLite[] | null = ctx.doc === null ? sliceOf(data).split : null
  if (lines === null) {
    const totals = totalsOf(data)
    if (isModel(totals)) return totals
    if (ctx.doc === null) lines = totals.all.split
    else {
      const doc = totals.byDoc[docKey(ctx.doc)]
      if (doc === undefined) return NO_DOCTOR
      lines = doc.split
    }
  }
  const rx = ctx.rx
  const codes = rx.kind === 'group' ? new Set(data.clinic.groups.find((group) => group.key === rx.key)?.codes.map((code) => code.toUpperCase())) : null
  const shown = (lines ?? []).filter(([key]) => (rx.kind === 'code' ? sameCode(key, `code:${rx.code}`) : codes === null || codes.has(key.slice(5).toUpperCase())))
  const rows = shown.map(([key, label, fresh, total]): (string | number | null)[] => [label ?? key.slice(5), fresh, total - fresh, pct(rate(fresh, total))])
  let top: SplitLite | null = null
  for (const line of shown) if (top === null || line[2] > top[2]) top = line
  const table: TableModel = { head: ['처방', '신환 (명)', '재진 (명)', '받은 사람 중 신환'], rows, lefts: [0], rowKeys: shown.map(([key]) => key) }
  return ok({
    phrase:
      top === null ? '이 기간에 받은 처방이 없어요' : top[2] === 0 ? '이 기간에 처방을 받은 신환이 없어요' : `신환이 가장 많이 받은 처방: ${top[1] ?? top[0].slice(5)} (${comma(top[2])}명)`,
    viz: tableViz(table, true),
    table,
  })
}

// ── 21 연령·보험·동네 ───────────────────────────────────

const MIX_PARTS: [keyof Omit<MixLite, 'people'>, string][] = [
  ['age', '연령대'],
  ['insurance', '보험'],
  ['town', '동네'],
]

function mixTable(mix: MixLite): TableModel {
  return {
    head: ['나눈 기준', '항목', '사람 수', '비율'],
    rows: MIX_PARTS.flatMap(([part, name]) => mix[part].map(([label, people]) => [name, label, people, pct(rate(people, mix.people))])),
    lefts: [0, 1],
  }
}

function mixCard(data: BoardData, ctx: BoardCtx): CardModel {
  if (ctx.rx.kind === 'code') return { kind: 'dim', why: 'rx' } // 환자층은 처방 묶음까지만 나눈다
  let mix = filtered(ctx) ? null : sliceOf(data).mix
  if (mix === null) {
    const totals = totalsOf(data)
    if (isModel(totals)) return totals
    const cut = cutOf(totals, ctx)
    if (isModel(cut)) return cut
    mix = cut.mix
    if (mix === null) return note('', '이렇게 골라 보면 나이·보험·동네로 나눠 셀 수 없어요')
  }
  const { all } = mix
  let top: [string, number] | null = null
  for (const row of all.age) if (row[0] !== '생년월일 없음' && (top === null || row[1] > top[1])) top = row
  const table = mixTable(all)
  return ok({
    num: num(all.people, '명'),
    phrase: top === null ? null : `${top[0]} 환자가 가장 많아요 (온 환자의 ${pct(rate(top[1], all.people))})`,
    viz: { kind: 'custom', key: 'c21', data: mix, fallback: table },
    compare: `환자 ${comma(all.people)}명 · 5명 이상인 항목만 보여요`,
    table,
  })
}

// ── 79 성별 ────────────────────────────────────────────

function sexCard(data: BoardData, ctx: BoardCtx): CardModel {
  const totals = totalsOf(data)
  if (isModel(totals)) return totals
  if (!totals.sexKnown) return HELPER_OLD
  const cut = cutOf(totals, ctx)
  if (isModel(cut)) return cut
  if (cut.sex === null) return HELPER_OLD
  const [f, m, u] = cut.sex.all
  const [nf, nm, nu] = cut.sex.new
  const total = f + m + u
  const fresh = nf + nm + nu
  if (total === 0) return NO_VISITS
  const share = (part: number, whole: number) => rate(part, whole) ?? 0
  const series = [
    { name: '여성', values: [share(f, total), share(nf, fresh)] },
    { name: '남성', values: [share(m, total), share(nm, fresh)] },
    ...(u + nu > 0 ? [{ name: '성별 모름', values: [share(u, total), share(nu, fresh)] }] : []),
  ]
  return ok({
    phrase: fresh === 0 ? `온 환자의 ${pct(share(f, total))}가 여성` : `온 환자의 ${pct(share(f, total))}가 여성 · 신환은 ${pct(share(nf, fresh))}가 여성`,
    viz: { kind: 'stack', labels: ['전체', '신환'], series },
    table: {
      head: ['누구', '여성', '남성', '성별 모름'],
      rows: [
        ['전체', `${comma(f)}명`, `${comma(m)}명`, `${comma(u)}명`],
        ['신환', `${comma(nf)}명`, `${comma(nm)}명`, `${comma(nu)}명`],
      ],
      lefts: [0],
    },
  })
}

// ── 80 연령·동네별 재방문율·1명당 매출 ──────────────────

function revisitCard(data: BoardData, ctx: BoardCtx): CardModel {
  const totals = totalsOf(data)
  if (isModel(totals)) return totals
  const doc = docOf(totals, ctx)
  if (isModel(doc)) return doc
  const { revisit } = doc
  if (revisit.age.length === 0 && revisit.town.length === 0) return note('', '5명 이상인 나이대·동네가 없어요')
  const line = ([label, people, cohort, back, amount]: PatientsDoc['revisit']['age'][number]): (string | number | null)[] => [
    label,
    cohort === 0 ? '–' : pct(rate(back, cohort)),
    amount === null || people === 0 ? '–' : `${comma(man1(Math.trunc(amount / people)))}만원`,
  ]
  const part = (name: string, rows: PatientsDoc['revisit']['age']): TableModel => ({ head: [name, '30일 안 다시 온 비율', '1명당 매출'], rows: rows.map(line), lefts: [0] })
  let best: { label: string; value: number } | null = null
  for (const [label, , cohort, back] of [...revisit.age, ...revisit.town]) {
    const value = rate(back, cohort)
    if (value !== null && (best === null || value > best.value)) best = { label, value }
  }
  const counted = revisit.from <= revisit.to
  return ok({
    phrase: best === null ? null : `${best.label} 환자가 30일 안에 가장 잘 다시 와요 (${pct(best.value)})`,
    viz: {
      kind: 'tabs',
      tabs: [
        { name: '연령대', viz: tableViz(part('연령대', revisit.age)) },
        { name: '동네', viz: tableViz(part('동네', revisit.town)) },
      ],
    },
    compare: counted ? `${md(revisit.from)}–${md(revisit.to)}에 온 환자 가운데 30일 안에 다시 온 비율이에요` : '불러온 기간이 짧아 30일 안에 다시 왔는지 셀 수 없어요',
    table: {
      head: ['나눈 기준', '항목', '30일 안 다시 온 비율', '1명당 매출'],
      rows: [...revisit.age.map((row) => ['연령대', ...line(row)]), ...revisit.town.map((row) => ['동네', ...line(row)])],
      lefts: [0, 1],
    },
  })
}

// ── 83 연령대별 많이 받는 치료 ──────────────────────────

function ageRxCard(data: BoardData, ctx: BoardCtx): CardModel {
  const totals = totalsOf(data)
  if (isModel(totals)) return totals
  const doc = docOf(totals, ctx)
  if (isModel(doc)) return doc
  const groups = data.clinic.groups
  if (groups.length === 0) return note('', '통계 탭에서 처방 묶음을 만들면 보여요')
  if (doc.ageRx.length === 0) return note('', '5명 이상인 나이대가 없어요')
  const cells = doc.ageRx.map(([, , visits, by]) => groups.map((group) => rate(by[group.key] ?? 0, visits) ?? 0))
  const topOf = (i: number) => {
    const row = cells[i] ?? []
    let at = -1
    row.forEach((value, j) => {
      if (value > 0 && (at < 0 || value > (row[at] ?? 0))) at = j
    })
    return at < 0 ? null : (groups[at]?.name ?? null)
  }
  const first = doc.ageRx[0]?.[0] ?? ''
  const last = doc.ageRx[doc.ageRx.length - 1]?.[0] ?? ''
  const a = topOf(0)
  const b = topOf(doc.ageRx.length - 1)
  const phrase =
    a === null
      ? null
      : doc.ageRx.length === 1 || b === null
        ? `${eunNeun(first)} ${eulReul(a)} 가장 많이 받아요`
        : `${eunNeun(first)} ${a}, ${eunNeun(last)} ${eulReul(b)} 많이 받아요`
  // 그림 = 나이대마다 한 줄 문장(design.md §20 카드 83): 그 줄에서 큰 두 칸, 0은 뺌(남는 칸이 없으면 그 나이대 줄은 없다)
  const rows = doc.ageRx.flatMap(([label], i) => {
    const row = cells[i] ?? []
    const top = groups
      .map((group, j) => ({ name: group.name, value: row[j] ?? 0 }))
      .filter((cell) => cell.value > 0)
      .sort((x, y) => y.value - x.value)
      .slice(0, 2)
    return top.length === 0 ? [] : [{ text: `${label}: ${top.map((cell) => `${cell.name} ${pct(cell.value)}`).join(' · ')}`, tone: null, sub: null }]
  })
  return ok({
    phrase,
    viz: { kind: 'sentences', rows },
    table: { head: ['연령대', ...groups.map((group) => group.name)], rows: doc.ageRx.map(([label], i) => [label, ...(cells[i] ?? []).map((value) => pct(value))]), lefts: [0] },
  })
}

// ── 81 보험 종류별 매출·건당 ────────────────────────────

function insuranceCard(data: BoardData, ctx: BoardCtx): CardModel {
  const totals = totalsOf(data)
  if (isModel(totals)) return totals
  const doc = docOf(totals, ctx)
  if (isModel(doc)) return doc
  const whole = doc.insurance.reduce((sum, row) => sum + (row[3] ?? 0), 0)
  const shown = doc.insurance.filter(([name, people]) => name !== '그 밖' || people > 0)
  if (shown.every(([, , visits]) => visits === 0)) return NO_VISITS
  const rows = shown.map(([name, , visits, amount]): (string | number | null)[] => [
    name,
    `${comma(visits)}건`,
    amount === null ? '–' : `${comma(man1(amount))}만원`,
    amount === null || visits === 0 ? '–' : `${comma(Math.trunc(amount / visits))}원`,
    amount === null ? '–' : pct(rate(amount, whole)),
  ])
  const per = (name: string) => {
    const row = doc.insurance.find((one) => one[0] === name)
    return row === undefined || row[3] === null || row[2] === 0 ? null : Math.trunc(row[3] / row[2])
  }
  const auto = per('자동차보험')
  const health = per('건강보험')
  const times = auto === null || health === null || health <= 0 ? null : Math.floor((auto * 10) / health) / 10
  const table: TableModel = { head: ['보험', '내원', '매출', '한 번 평균 진료비', '매출 비율'], rows, lefts: [0] }
  return ok({
    phrase: auto === null ? null : `자보는 한 번에 ${comma(auto)}원${times === null ? '' : ` · 건강보험의 ${times}배`}`,
    viz: tableViz(table),
    table,
  })
}

// ── 82 자보 따로 보기 ──────────────────────────────────

function autoCard(data: BoardData, ctx: BoardCtx): CardModel {
  const totals = totalsOf(data)
  if (isModel(totals)) return totals
  const doc = docOf(totals, ctx)
  if (isModel(doc)) return doc
  const [people, visits, amount, whole] = doc.auto
  const share = amount === null || whole === null ? null : rate(amount, whole)
  const cells: { label: string; num: Num; delta: Delta }[] = [
    { label: '자보 환자', num: num(people, '명'), delta: null },
    { label: '자보 내원', num: num(visits, '건'), delta: null },
    ...(amount === null ? [] : [{ label: '자보 매출', num: num(man1(amount), '만원', 1), delta: null }]),
    ...(share === null ? [] : [{ label: '전체 매출 중 자보', num: num(share, '%', 1), delta: null }]),
  ]
  return ok({
    phrase: share === null ? `자보 환자 ${comma(people)}명` : `자보 환자 ${comma(people)}명 · 매출의 ${pct(share)}`,
    viz: { kind: 'stat4', cells },
    table: {
      head: ['항목', '값'],
      rows: [
        ['자보 환자', `${comma(people)}명`],
        ['자보 내원', `${comma(visits)}건`],
        ['자보 매출', amount === null ? '–' : `${comma(man1(amount))}만원`],
        ['전체 매출 중 자보', pct(share)],
      ],
      lefts: [0],
    },
  })
}

// ── 84 단골 등급 ───────────────────────────────────────

const TIER_LABELS = ['1회', '2–5회', '6–20회', '21회 넘게']

function tierCard(data: BoardData, ctx: BoardCtx): CardModel {
  const totals = totalsOf(data)
  if (isModel(totals)) return totals
  const doc = docOf(totals, ctx)
  if (isModel(doc)) return doc
  const { tiers } = doc
  if (tiers.people === 0) return NO_VISITS
  const rows = TIER_LABELS.map((label, i) => {
    const [people, amount] = tiers.cells[i] ?? [0, null]
    return {
      label,
      people,
      peopleShare: rate(people, tiers.people) ?? 0,
      amountShare: tiers.amount === null || tiers.amount === 0 ? null : (rate(amount ?? 0, tiers.amount) ?? 0),
    }
  })
  const fallback: TableModel = {
    head: ['1년에 온 횟수', '사람 수', '사람 수 비율', '매출 비율'],
    rows: rows.map((row) => [row.label, `${comma(row.people)}명`, pct(row.peopleShare), pct(row.amountShare)]),
    lefts: [0],
  }
  const loyal = rows[rows.length - 1]!
  return ok({
    phrase: `1년에 21번 넘게 온 환자는 전체의 ${pct(loyal.peopleShare)}${loyal.amountShare === null ? '' : `인데 매출의 ${pct(loyal.amountShare)}를 내요`}`,
    viz: { kind: 'custom', key: 'c84', data: { rows }, fallback },
    compare: `${md(tiers.from)}–${md(tiers.to)} 내원 날 수로 나눴어요`,
    table: fallback,
  })
}

export const MODELS: ModelMap = {
  c18: countCard('new'),
  c20: countCard('f90'),
  c6: valueCard,
  c23: reserveCard,
  c25: heatCard,
  c27: adCard,
  c19: visitsCard,
  c22: splitCard,
  c21: mixCard,
  c79: sexCard,
  c80: revisitCard,
  c83: ageRxCard,
  c81: insuranceCard,
  c82: autoCard,
  c84: tierCard,
}
