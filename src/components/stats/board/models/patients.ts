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
const iGa = (word: string) => `${word}${hasFinal(word) ? '이' : '가'}`
const eunNeun = (word: string) => `${word}${hasFinal(word) ? '은' : '는'}`
const eulReul = (word: string) => `${word}${hasFinal(word) ? '을' : '를'}`

const EMPTY_TABLE: TableModel = { head: [], rows: [], lefts: [] }
const note = (title: string, text: string): CardModel => ({ kind: 'empty', note: { title, text } })
const HELPER_OLD = note('', '도우미를 업데이트하면 보여요')
const UISARANG = note('', '의사랑 의원은 셀 수 없어요')
const NOT_HERE = note('비트 PC에서 불러오면 보여요', '진료 줄은 서버에 저장하지 않아서, 비트 PC에서 불러온 화면에서만 볼 수 있어요.')
const NO_SAVED = note('자료 없음', '이 기간에 저장된 숫자가 없어요.')
const NO_VISITS = note('자료 없음', '이 기간에 불러온 접수가 없어요.')
const NO_DOCTOR = note('', '이 기간에 이 원장님 접수가 없어요')
const OLD_FIRST90 = note('', '예전 도우미(0.6.0)는 90일초진을 따로 세지 못해요. 지금은 재진에 들어 있어요.')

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

// 거르기 칸(원장님 · 처방 묶음 · 묶음에 든 코드 · 원장님 × 묶음)
function cutOf(totals: PatientsTotals, ctx: BoardCtx): PatientsCut | CardModel {
  const rx = rxKey(ctx)
  if (ctx.doc === null) return rx === null ? totals.all : (totals.byRx[rx] ?? note('', '처방 묶음에 든 코드만 나눠 볼 수 있어요'))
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
  if (!flow.prevKnown) return '작년 같은 때와는 거르기 칸을 견줄 수 없어요'
  if (prev === null) return null
  return `${compareName(data, ctx)} ${comma(prev)}${unit} → ${data.period.name} ${comma(now)}${unit}`
}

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
    return ok({
      num: num(now, '명'),
      delta: countDelta(now, prev, '명'),
      viz: { kind: 'spark', values, partialLast: data.period.partial },
      compare: flowCompare(data, ctx, flow, now, prev, '명'),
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
    ? `내원 ${comma(now.visits)}건 = 신환 ${comma(fresh)} · 90일초진 ${comma(f90)} · 재진 ${comma(back)}`
    : `내원 ${comma(now.visits)}건 = 신환 ${comma(fresh)} · 재진 ${comma(back)} (90일초진 포함)`
  const prevVisits = prev === null ? null : prev.visits
  return ok({
    num: num(now.visits, '건'),
    phrase,
    delta: countDelta(now.visits, prevVisits, '건'),
    viz: { kind: 'stack', labels: flow.labels, series },
    compare: flowCompare(data, ctx, flow, now.visits, prevVisits, '건'),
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
    compare: `신환 ${comma(value.n)}명 · 내원 평균 ${value.times}회`,
    table: {
      head: ['항목', '값'],
      rows: [
        ['신환', `${comma(value.n)}명`],
        ['1명당 매출', `${comma(value.average)}원`],
        ['내원 평균', `${value.times}회`],
        ...months.map((one): (string | number | null)[] => [`${Number(one.month.slice(5))}월 1명당`, `${comma(one.average)}원`]),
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
    compare: `수납일지 마감한 ${rsv.days}일 기준${rsv.late > 0 ? ` · 늦은 마감 ${rsv.late}일` : ''}`,
    table: {
      head: ['항목', '값'],
      rows: [
        ['마감한 날', `${rsv.days}일`],
        ['신환', `${comma(rsv.first)}명`],
        ['예약 잡은 신환', `${comma(rsv.rsvFirst)}명`],
        ['늦은 마감', `${rsv.late}일`],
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
  return ok({
    phrase: best.n === 0 ? '이 기간에 신환이 없어요' : `${WEEKDAYS[best.row]}요일 ${HOURS[best.col]}시에 신환이 가장 많아요 (${comma(best.n)}명)`,
    viz: { kind: 'heat', rows: [...WEEKDAYS], cols: HOURS.map(String), cells: cut.heat.map((row) => [...row]), unit: '명' },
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
    head: ['달', '광고비', '신환', '1명당 광고비'],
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
    compare: `광고비 ${manText(shown.amount ?? 0)} ÷ 신환 ${comma(shown.newPatients ?? 0)}명`,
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
  const codes = rx.kind === 'group' ? new Set(data.clinic.groups.find((group) => group.key === rx.key)?.codes ?? []) : null
  const shown = (lines ?? []).filter(([key]) => (rx.kind === 'code' ? key === `code:${rx.code}` : codes === null || codes.has(key.slice(5))))
  const rows = shown.map(([key, label, fresh, total]): (string | number | null)[] => [label ?? key.slice(5), fresh, total - fresh, pct(rate(fresh, total))])
  let top: SplitLite | null = null
  for (const line of shown) if (top === null || line[2] > top[2]) top = line
  const table: TableModel = { head: ['처방', '신환 (명)', '재진 (명)', '신환 몫'], rows, lefts: [0], rowKeys: shown.map(([key]) => key) }
  return ok({
    phrase:
      top === null ? '이 기간에 처방 줄이 없어요' : top[2] === 0 ? '이 기간에 처방을 받은 신환이 없어요' : `신환이 가장 많이 받은 처방: ${top[1] ?? top[0].slice(5)} (${comma(top[2])}명)`,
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
    head: ['묶음', '이름', '사람', '몫'],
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
    if (mix === null) return note('', '이 거르기로는 환자층을 나눠 셀 수 없어요')
  }
  const { all } = mix
  let top: [string, number] | null = null
  for (const row of all.age) if (row[0] !== '생년월일 없음' && (top === null || row[1] > top[1])) top = row
  const table = mixTable(all)
  return ok({
    num: num(all.people, '명'),
    phrase: top === null ? null : `${iGa(top[0])} 가장 많아요 (${pct(rate(top[1], all.people))})`,
    viz: { kind: 'custom', key: 'c21', data: mix, fallback: table },
    compare: `환자 ${comma(all.people)}명 · 5명 넘는 묶음만 보여요`,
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
    ...(u + nu > 0 ? [{ name: '모름', values: [share(u, total), share(nu, fresh)] }] : []),
  ]
  return ok({
    phrase: fresh === 0 ? `여성 ${pct(share(f, total))}` : `여성 ${pct(share(f, total))} · 신환은 여성 ${pct(share(nf, fresh))}`,
    viz: { kind: 'stack', labels: ['전체', '신환'], series },
    table: {
      head: ['무리', '여성', '남성', '모름'],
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
  if (revisit.age.length === 0 && revisit.town.length === 0) return note('', '5명 넘는 연령대 · 동네가 없어요')
  const line = ([label, people, cohort, back, amount]: PatientsDoc['revisit']['age'][number]): (string | number | null)[] => [
    label,
    cohort === 0 ? '–' : pct(rate(back, cohort)),
    amount === null || people === 0 ? '–' : `${comma(man1(Math.trunc(amount / people)))}만원`,
  ]
  const part = (name: string, rows: PatientsDoc['revisit']['age']): TableModel => ({ head: [name, '30일 재방문율', '1명당 매출'], rows: rows.map(line), lefts: [0] })
  let best: { label: string; value: number } | null = null
  for (const [label, , cohort, back] of [...revisit.age, ...revisit.town]) {
    const value = rate(back, cohort)
    if (value !== null && (best === null || value > best.value)) best = { label, value }
  }
  const counted = revisit.from <= revisit.to
  return ok({
    phrase: best === null ? null : `${best.label} 재방문율이 가장 높아요 (${pct(best.value)})`,
    viz: {
      kind: 'tabs',
      tabs: [
        { name: '연령대', viz: tableViz(part('연령대', revisit.age)) },
        { name: '동네', viz: tableViz(part('동네', revisit.town)) },
      ],
    },
    compare: counted ? `${md(revisit.from)}–${md(revisit.to)}에 온 환자가 30일 안에 다시 온 몫` : '불러온 범위가 짧아 30일 재방문율은 셀 수 없어요',
    table: {
      head: ['묶음', '이름', '30일 재방문율', '1명당 매출'],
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
  if (doc.ageRx.length === 0) return note('', '5명 넘는 연령대가 없어요')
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
  return ok({
    phrase,
    viz: { kind: 'heat', rows: doc.ageRx.map(([label]) => label), cols: groups.map((group) => group.name), cells, unit: '%' },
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
  const table: TableModel = { head: ['보험', '내원', '매출', '건당', '몫'], rows, lefts: [0] }
  return ok({
    phrase: auto === null ? null : `자보 건당 ${comma(auto)}원${times === null ? '' : ` · 건보의 ${times}배`}`,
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
    ...(share === null ? [] : [{ label: '매출 몫', num: num(share, '%', 1), delta: null }]),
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
        ['매출 몫', pct(share)],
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
    head: ['등급', '사람', '사람 몫', '매출 몫'],
    rows: rows.map((row) => [row.label, `${comma(row.people)}명`, pct(row.peopleShare), pct(row.amountShare)]),
    lefts: [0],
  }
  const loyal = rows[rows.length - 1]!
  return ok({
    phrase: `1년에 21번 넘게 온 환자 ${pct(loyal.peopleShare)}${loyal.amountShare === null ? '' : `가 매출의 ${pct(loyal.amountShare)}`}`,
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
