import { formatCount, truncatedOne } from '@/components/charts/format'
import { rateOf } from '@/components/stats/monthOnceView'
import { injRates, type InjRateCell, type InjRateRow } from '@/components/stats/report/injRate'
import { injPct } from '@/components/stats/report/injWeekText'
import { sunapPct } from '@/components/stats/sunapView'
import { doctorAmountsKnown, doctorShareText, NO_DOCTOR } from '@/lib/analytics/doctorStats'
import type { InjCell } from '@/types/injWeek'
import type { DoctorRow, DoseRow, Per, RxInterval, RxTimes, Split } from '@/types/stats'
import type { SunapRates } from '@/types/sunap'
import type { BoardCtx, CardModel, Delta, GoalCell, GoalsData, GroupPick, ItemId, Num, NumUnit, RateCell, RatesData, TableModel, Viz } from '@/types/statsBoard'
import type { BoardData, ModelFn, ModelMap } from '../collect'
import type { PeopleGoalRow, PeopleInjGroup, PeopleSlice } from '../collect/people'
import { pairViz } from '../pairViz'
import { doctorBars, shownDoc, skipOf } from './skip'

// 원장님 탭 카드 모델 15개(spec stats-board REQ-10015 · REQ-10004, 시안 docs/mockups/stats-board ?s=people). 순수 함수다.
// 치료사 카드(61~67)는 뺐다(REQ-10032). 글은 design.md §19-C 쉬운 말, 53c · 54 · 55 · 52 · 53a · 57 그림은 §20(REQ-10035)이다.
// 이미 있는 카드는 지금 셈 결과(slice에 그대로 실은 doctorStats · sunapRates · doctorRx · injRate)를 글로 옮기고,
// 새 카드는 Worker 합계로 그린다. 글 규칙: 내원 · 처방 '건', 환자 · 신환 '명', 비율은 소수 첫째 자리 버림(지금 셈이 반올림하는 칸은
// 그 셈 글 그대로), 금액은 원 정수 · 만원은 버림. 자료가 없으면 까닭 한 줄(AC-10004.6 · AC-10034.5): 의사랑 · 옛 도우미 · 아직 숫자 없음 · 칸마다 안내.
// 원장님 체크 칸(AC-10044.4 · AC-10044.5): 합계 · 몫 · 병원 숫자를 다 센 뒤 뺀 원장님(ctx.skip)의 줄 · 이름표 · 문장만 빼고(models/skip.ts),
// 원장님끼리 견주는 글(위 셋 · 가장 바쁜 · 100건당 차이 · 가장 많이 채운)은 보이는 원장님끼리 고른다
// 원장님이 많을 때(REQ-10050, design.md §32): 원장님 줄 표는 원장님이 줄이라 아래로 길어지고(c52 · c53a · c53b · c53d), 24는 가로 막대,
// 55 · 60은 특수 부품 자료(c55:rates · c60:goals), 57 · 54는 보이는 원장님 다섯 분부터 칸 색표다. 문턱은 체크로 뺀 분을 지운 보이는 원장님 수로 센다
// 옛 통계 화면 되살리기(spec stats-restore REQ-17706 · REQ-17708, design.md §6 · §8): 원장님 한 분 병원 51은 병원 전체 Block 다섯 줄(c51:block),
// 53a는 원장님별 진료(c53a:fu — 기준 묶음 · 세는 것 · 날수 · F/U · 함께 받은 치료), 53c는 나눠 보기(c53c:split — 기간 합계 · 요일별 · 월별).
// 큰 줄 글 · 비교 줄 · 표는 그대로이고 부품 자료 타입은 여기서 내보낸다. 받는 HTML은 부품 대신 fallback 표다(53c는 지금 묶음 탭 그림을 alt로 둔다)

type Ok = Extract<CardModel, { kind: 'ok' }>
type People = PeopleSlice

const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18]
const SINGLE_TEXT = '원장님이 한 분이라 나누어 볼 것이 없어요.'
const GOAL_NONE = '설정에서 원장님마다 달 목표를 적으면 채운 만큼 보여요.'
const NO_SUNAP_GROUPS = '수납일지 설정에서 Block·물리치료 묶음을 고르면 보여요'
const NO_RX = '이 처방을 받은 내원이 이 기간에 없어요.'
const NO_GROUPS = '처방 묶음이 아직 없어요. 처방 묶음을 만든 뒤 다시 불러오면 보여요.'
const SHOWN = 3 // 한 줄 글에 이름을 넣는 원장님 수
const HEAT_FROM = 5 // 57 · 54가 선 대신 칸 색표를 그리는 보이는 원장님 수(AC-10050.7 · AC-10050.8)
const GOALS_FROM = 2 // 60이 목표 막대 대신 목표 표(c60:goals)를 그리는 목표 있는 보이는 원장님 수(AC-10050.10)
const NO_GOAL = '목표 없음'

const note = (text: string): CardModel => ({ kind: 'empty', note: { title: '', text } })
// 아직 불러오지 않은 기간(AC-10034.5, 관리자 보기에서도 같은 글)
const NOT_LOADED: CardModel = {
  kind: 'empty',
  note: {
    title: '이 기간 숫자가 아직 없어요',
    text: '비트 PC에서 [이 기간 불러오기]를 누르면 보여요. 다른 병원을 볼 때는 그 병원 비트 PC에서 웹앱을 열면 저장돼요.',
  },
}
const UIS = note('의사랑 의원은 셀 수 없어요')
const HELPER_OLD = note('도우미를 업데이트하면 보여요')

function ok(parts: Partial<Ok> & { table: TableModel }): CardModel {
  return { kind: 'ok', num: null, phrase: null, delta: null, viz: null, alt: null, compare: null, tags: [], ...parts }
}
const SINGLE = ok({ phrase: '원장님 한 분', compare: SINGLE_TEXT, table: { head: ['원장님'], rows: [[SINGLE_TEXT]], lefts: [0] } })

// ── 숫자 글 ──
const EPSILON = 1e-9
/** 소수 첫째 자리 버림(0 이상) */
const trunc1 = (x: number) => Math.trunc(x * 10 + EPSILON) / 10
/** 부호 있는 버림(변화 값) */
const trunc1s = (x: number) => (x < 0 ? -trunc1(-x) : trunc1(x)) || 0
/** part ÷ whole %(소수 첫째 자리 버림), whole 0 이하면 null */
const pct1 = (part: number, whole: number) => (whole > 0 ? Math.trunc((part / whole) * 1000 + EPSILON) / 10 : null)
const pctText = (v: number | null) => (v === null ? '–' : `${v.toFixed(1)}%`)
const cnt = (n: number, unit: string) => `${formatCount(n)}${unit}`
const man = (won: number) => Math.trunc(won / 10000) || 0
const manText = (won: number) => `${formatCount(man(won))}만원`
const wonText = (won: number) => `${formatCount(won)}원`
const num = (value: number, unit: NumUnit, digits: 0 | 1 = 0): Num => ({ value, unit, digits })
const monthLabel = (month: string) => `${Number(month.slice(5, 7))}월`
const dayLabel = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`

function delta(cur: number, prev: number | null, unit: NumUnit, rate: boolean, better: 'up' | 'down' = 'up'): Delta {
  if (prev === null) return null
  const abs = rate ? trunc1s(cur - prev) : cur - prev
  const pct = rate || prev === 0 ? null : trunc1s(((cur - prev) / Math.abs(prev)) * 100)
  return { abs, pct, unit, rate, better }
}
const tableViz = (table: TableModel, sortable = false): Viz => ({ kind: 'table', table, sortable, expandable: false, clickRows: false })
type HBarRow = Extract<Viz, { kind: 'hbars' }>['rows'][number]
/** 비율 가로 막대 한 줄(0~100%). 값을 모르면 줄을 그리지 않는다 */
const rateBar = (label: string, value: number | null, text: string): HBarRow[] => (value === null ? [] : [{ label, value, text, max: 100 }])
/** 지금 셈이 낸 비율 글('67.9%')의 값 — 막대 · 선 값을 표 칸 글과 같게 한다. '–'면 null */
const textValue = (text: string) => {
  const value = Number.parseFloat(text)
  return Number.isFinite(value) ? value : null
}

// ── 공통 갈래 ──
/** 처방 거르기 열쇠: 묶음 열쇠 · 'code:' 코드, 전체면 null */
function rxKey(ctx: BoardCtx): string | null {
  if (ctx.rx.kind === 'group') return ctx.rx.key
  if (ctx.rx.kind === 'code') return `code:${ctx.rx.code.toUpperCase()}`
  return null
}
/** 원장님 카드(비트 자료): 의사랑 → 원장님 한 분 → 자료 없음 차례 */
function doctorCard(build: (p: People, data: BoardData, ctx: BoardCtx) => CardModel, has: (p: People) => boolean): ModelFn {
  return (data, ctx) => {
    if (data.notes.uisarang) return UIS
    const p = data.slices.people
    if (p.single) return SINGLE
    if (!has(p)) return NOT_LOADED
    return build(p, data, ctx)
  }
}
/** 이름 차례: 병원 원장님 차례 먼저, 나머지는 받은 차례 */
function byClinic(names: readonly string[], data: BoardData): string[] {
  const unique = [...new Set(names)]
  const clinic = data.clinic.doctors.map((doctor) => doctor.name).filter((name) => unique.includes(name))
  return [...clinic, ...unique.filter((name) => !clinic.includes(name))]
}
const named = (name: string) => name !== NO_DOCTOR
const groupName = (data: BoardData, key: string) => data.clinic.groups.find((group) => group.key === key)?.name ?? key

// ── 50 · 24 원장님 환자·매출 ──
type DocLine = { name: string; patients: number; newPatients: number; visits: number; amount: number | null; perVisit: number | null; share: number | null }

function docLines(p: People, ctx: BoardCtx): { rows: DocLine[]; total: DocLine; known: boolean } | 'none' | 'empty' {
  const key = rxKey(ctx)
  if (key === null) {
    const table = p.doctors
    if (table === null) return 'none'
    const known = doctorAmountsKnown(table)
    const line = (row: DoctorRow): DocLine => ({ name: row.label, ...row, amount: known ? row.amount : null })
    return { rows: table.rows.map(line), total: line(table.total), known }
  }
  if (p.docs === null) return 'none'
  const rows = p.byRx[key] ?? []
  if (rows.length === 0) return 'empty'
  const known = rows.every((row) => row.amount !== null)
  const sum = (pick: (row: (typeof rows)[number]) => number) => rows.reduce((all, row) => all + pick(row), 0)
  const amount = sum((row) => row.amount ?? 0)
  const lineOf = (name: string, patients: number, newPatients: number, visits: number, won: number | null): DocLine => ({
    name,
    patients,
    newPatients,
    visits,
    amount: known ? won : null,
    perVisit: known && visits > 0 ? Math.trunc((won ?? 0) / visits) || 0 : null,
    share: known && amount !== 0 ? (won ?? 0) / amount : null,
  })
  return {
    rows: rows.map((row) => lineOf(row.name, row.patients, row.newPatients, row.visits, row.amount)),
    total: lineOf('합계', sum((row) => row.patients), sum((row) => row.newPatients), sum((row) => row.visits), amount),
    known,
  }
}

const c50: ModelFn = doctorCard(
  (p, data, ctx) => {
    const found = docLines(p, ctx)
    if (found === 'none') return NOT_LOADED
    if (found === 'empty') return note(NO_RX)
    // 합계 · 매출 중 비율은 뺀 원장님까지 다 센 값 그대로, 원장님 줄만 뺀다
    const { total, known } = found
    const rows = found.rows.filter((row) => shownDoc(ctx)(row.name))
    const cells = (row: DocLine) => [
      row.name,
      cnt(row.patients, '명'),
      cnt(row.newPatients, '명'),
      cnt(row.visits, '건'),
      row.amount === null ? '–' : manText(row.amount),
      row.perVisit === null ? '–' : wonText(row.perVisit),
      doctorShareText(row.share),
    ]
    const table: TableModel = {
      head: ['원장님', '환자', '신환', '내원', '매출', '한 번 평균 진료비', '매출 중 비율'],
      rows: [...rows.map(cells), cells({ ...total, name: '합계' })],
      lefts: [0],
    }
    const shown = rows.filter((row) => named(row.name))
    const order = byClinic(
      shown.map((row) => row.name),
      data,
    )
    const prevAmount = (name: string) => p.prevDocs?.find((doc) => doc.name === name)?.amount ?? null
    const alt: Viz | null = known
      ? {
          kind: 'stat4',
          cells: order.map((name) => {
            const row = shown.find((item) => item.name === name)!
            const prev = rxKey(ctx) === null ? prevAmount(name) : null
            return { label: name, num: num(man(row.amount ?? 0), '만원'), delta: delta(man(row.amount ?? 0), prev === null ? null : man(prev), '만원', false) }
          }),
        }
      : null
    const top = [...shown].sort((a, b) => (known ? (b.amount ?? 0) - (a.amount ?? 0) : b.visits - a.visits)).slice(0, SHOWN)
    return ok({
      phrase: top.length === 0 ? null : `${known ? '매출' : '내원'} ${top.map((row) => `${row.name} ${known ? manText(row.amount ?? 0) : cnt(row.visits, '건')}`).join(' · ')}`,
      viz: tableViz(table, true),
      alt,
      compare: `합계 환자 ${cnt(total.patients, '명')} · 내원 ${cnt(total.visits, '건')}`,
      table,
    })
  },
  () => true,
)

const c24: ModelFn = doctorCard(
  (p, _data, ctx) => {
    const found = docLines(p, ctx)
    if (found === 'none') return NOT_LOADED
    if (found === 'empty') return note(NO_RX)
    const all = found.rows.filter((row) => row.newPatients > 0)
    const total = found.total.newPatients
    if (total === 0) return note('이 기간에 신환이 없어요.')
    // 가로 막대(AC-10050.2): 글 %는 뺀 원장님까지 다 센 신환 합(큰 숫자)으로 나누고, 뺀 원장님 줄은 doctorBars가 지운다(남은 막대 길이 그대로)
    const rows = all.filter((row) => shownDoc(ctx)(row.name))
    const bars = all.map((row) => ({ label: row.name, value: row.newPatients, text: `${cnt(row.newPatients, '명')} · ${pctText(pct1(row.newPatients, total))}` }))
    return ok({
      num: num(total, '명'),
      viz: { kind: 'hbars', keepNames: true, rows: doctorBars(bars, ctx) },
      table: { head: ['원장님', '신환'], rows: rows.map((row) => [row.name, cnt(row.newPatients, '명')]), lefts: [0] },
    })
  },
  () => true,
)

// ── 56 원장님 하루 평균 매출 · 59 매출 중 비급여 비율 ──
const c56: ModelFn = doctorCard(
  (p, _data, ctx) => {
    const docs = p.docs!.filter((doc) => named(doc.name) && doc.days > 0)
    if (docs.some((doc) => doc.amount === null)) return HELPER_OLD
    if (docs.length === 0) return note('이 기간에 진료한 원장님이 없어요.')
    const all = docs.map((doc) => ({ ...doc, perDay: Math.trunc(doc.amount! / doc.days) || 0 })).sort((a, b) => b.perDay - a.perDay)
    const show = shownDoc(ctx)
    const rows = all.filter((row) => show(row.name))
    return ok({
      phrase: rows
        .slice(0, SHOWN)
        .map((row, i) => `${row.name}${i === 0 ? ' 하루' : ''} ${manText(row.perDay)}`)
        .join(' · '),
      viz: { kind: 'hbars', rows: doctorBars(all.map((row) => ({ label: row.name, value: row.perDay, text: manText(row.perDay) })), ctx) },
      compare: `진료일: ${rows.map((row) => `${row.name} ${row.days}일`).join(' · ')}`,
      table: {
        head: ['원장님', '진료한 날', '매출', '하루 평균 매출'],
        rows: rows.map((row) => [row.name, cnt(row.days, '일'), manText(row.amount!), manText(row.perDay)]),
        lefts: [0],
      },
    })
  },
  (p) => p.docs !== null,
)

const c59: ModelFn = (data, ctx) => {
  if (data.notes.uisarang) return UIS
  if (data.notes.helperOld) return HELPER_OLD
  const p = data.slices.people
  if (p.single) return SINGLE
  if (p.docs === null) return NOT_LOADED
  if (!p.nonPay) return HELPER_OLD
  const docs = p.docs.filter((doc) => named(doc.name) && doc.amount !== null && doc.amount > 0 && doc.nonPay !== null)
  if (docs.length === 0) return note('이 기간 매출이 없어요.')
  const every = docs.map((doc) => ({ name: doc.name, amount: doc.amount!, nonPay: doc.nonPay!, share: pct1(doc.nonPay!, doc.amount!)! }))
  // 병원 전체 비율은 뺀 원장님까지 다 센 값
  const all = pct1(
    every.reduce((sum, row) => sum + row.nonPay, 0),
    every.reduce((sum, row) => sum + row.amount, 0),
  )
  const rows = every.filter((row) => shownDoc(ctx)(row.name))
  return ok({
    phrase: `매출 중 비급여: ${rows
      .slice(0, SHOWN)
      .map((row) => `${row.name} ${pctText(row.share)}`)
      .join(' · ')}`,
    viz: { kind: 'hbars', rows: rows.map((row) => ({ label: row.name, value: row.share, text: pctText(row.share), max: 100 })) },
    compare: `병원 전체 ${pctText(all)}`,
    table: {
      head: ['원장님', '비급여', '매출', '매출 중 비급여'],
      rows: rows.map((row) => [row.name, manText(row.nonPay), manText(row.amount), pctText(row.share)]),
      lefts: [0],
    },
  })
}

// ── 58 오래 다니는 환자 · 57 원장님별 바쁜 시간 ──
const c58: ModelFn = doctorCard(
  (p, _data, ctx) => {
    const long = p.long
    if (long === null) return note('최근 6달을 불러오면 셀 수 있어요.')
    const docs = long.docs.filter((doc) => shownDoc(ctx)(doc.name))
    return ok({
      num: num(long.n, '명'),
      viz: { kind: 'hbars', rows: doctorBars(long.docs.map((doc) => ({ label: doc.name, value: doc.n, text: cnt(doc.n, '명') })), ctx) },
      compare: '첫 내원이 6달 넘었고 최근 6달 중 4달 이상 온 환자예요.',
      table: { head: ['원장님', '환자'], rows: [...docs.map((doc) => [doc.name, cnt(doc.n, '명')]), ['합계', cnt(long.n, '명')]], lefts: [0] },
    })
  },
  (p) => p.docs !== null,
)

const c57: ModelFn = doctorCard(
  (p, _data, ctx) => {
    const hours = p.hours!
    const key = rxKey(ctx)
    const all = (key === null ? hours.docs : (hours.rx[key] ?? [])).filter((row) => row.days > 0)
    if (all.length === 0) return note(key === null ? '이 기간에 접수가 없어요.' : NO_RX)
    // 가장 바쁜 때는 보이는 원장님끼리 고른다
    const rows = all.filter((row) => shownDoc(ctx)(row.name))
    const daysOf = (name: string, own: number) => hours.docs.find((row) => row.name === name)?.days ?? own
    const cells = rows.map((row) => row.cells.map((n) => trunc1(n / daysOf(row.name, row.days))))
    let best = { row: 0, col: 0, value: -1 }
    cells.forEach((line, r) => line.forEach((value, c) => (value > best.value ? (best = { row: r, col: c, value }) : undefined)))
    const labels = HOURS.map((h) => `${h}시`)
    // 보이는 원장님(접수 있음) 다섯 분부터 칸 색표(AC-10050.7), 그 아래는 선
    const viz: Viz =
      rows.length >= HEAT_FROM
        ? { kind: 'heat', rows: rows.map((row) => row.name), cols: labels, cells, unit: '건', docRows: true }
        : { kind: 'lines', labels, series: rows.map((row, r) => ({ name: row.name, values: cells[r]! })), unit: '건' }
    return ok({
      phrase: best.value > 0 ? `${rows[best.row]!.name} ${HOURS[best.col]}시가 가장 바빠요 (하루 평균 접수 ${best.value.toFixed(1)}건)` : null,
      viz,
      compare: '하루 평균 접수 건수예요. 9시 전 접수는 9시 칸, 18시 뒤 접수는 18시 칸에 넣었어요.',
      table: { head: ['원장님', ...labels], rows: rows.map((row, r) => [row.name, ...cells[r]!]), lefts: [0] },
    })
  },
  (p) => p.hours !== null,
)

// ── 51 원장님별 Block·물리치료 받은 내원 ──
const SUNAP_HEAD = ['원장님', '내원', '신환', '90일초진', 'Block', '물리치료', '신환 중 Block', '90일초진 중 Block', 'Block 중 재진']
function sunapCells(rates: SunapRates, rate: (part: number, whole: number) => string = sunapPct): string[] {
  const parts: [number, number][] = [
    [rates.first_n, rates.visits],
    [rates.d90_n, rates.visits],
    [rates.block_n, rates.visits],
    [rates.pt_n, rates.visits],
    [rates.first_block, rates.first_n],
    [rates.d90_block, rates.d90_n],
    [rates.ret_block, rates.block_n],
  ]
  return [cnt(rates.visits, '건'), ...parts.map(([part, whole]) => `${formatCount(part)} (${rate(part, whole)})`)]
}

/** 51 병원 전체 Block 한 줄(c51:block): 이름 · 옆 흐린 글 · 가운데 `{a}/{b}` · 값 */
export type BlockRow = { label: string; note: string | null; middle: string; value: string }
/** 51 원장님 한 분 병원 부품 자료: 위 세 줄(신환 · 90일 · 재진 Block) · 가는 선 아래 두 줄(Block · 물리치료 — 내원 중) */
export type BlockData = { top: BlockRow[]; below: BlockRow[] }
const BLOCK_NOTE = '신환+Block % = 신환 중 · 90일+Block % = 90일초진 중 · 재진+Block % = Block 받은 사람 중(엑셀과 같음)\nBlock·물리치료 % = 내원 중'
/** 의사랑 자료에는 마감한 날이 없어 내원을 모두 센다(specs/uis-helper AC-18119.6) */
const CLOSED_ONLY = ' · 수납일지를 마감한 날만 세요'
const pct1Text = (part: number, whole: number) => pctText(pct1(part, whole))
const blockRow = (label: string, part: number, whole: number, note: string | null = null): BlockRow => ({
  label,
  note,
  middle: `${formatCount(part)}/${formatCount(whole)}`,
  value: pct1Text(part, whole),
})
/**
 * 원장님 한 분 병원 51(stats-restore AC-17706.3, design.md §6): 병원 전체 Block 전환 수 다섯 줄(옛 SunapSection BlockRows).
 * 비율은 소수 첫째 자리 버림(pct1) — 표로 보기도 같은 셈이라 그림 · 표 숫자가 같다
 */
function hospitalBlock(rates: SunapRates, uis: boolean): CardModel {
  const table: TableModel = { head: SUNAP_HEAD, rows: [['병원 전체', ...sunapCells(rates, pct1Text)]], lefts: [0] }
  const data: BlockData = {
    top: [
      blockRow('신환+Block', rates.first_block, rates.first_n),
      blockRow('90일+Block', rates.d90_block, rates.d90_n),
      blockRow('재진+Block', rates.ret_block, rates.block_n, '(Block 중)'),
    ],
    below: [blockRow('Block', rates.block_n, rates.visits), blockRow('물리치료', rates.pt_n, rates.visits)],
  }
  const first = pct1(rates.first_block, rates.first_n)
  return ok({
    phrase: first === null ? null : `병원 전체 · 신환 중 Block 받은 비율 ${pctText(first)}`,
    viz: { kind: 'custom', key: 'c51:block', data, fallback: table },
    compare: uis ? BLOCK_NOTE : `${BLOCK_NOTE}${CLOSED_ONLY}`,
    table,
  })
}

const c51: ModelFn = (data, ctx) => {
  if (data.notes.uisarang) return UIS
  const p = data.slices.people
  // 원장님 한 분: 병원 전체 Block 전환 수가 있으면 다섯 줄, 묶음이 없거나 · 안 불러왔거나 · 수가 없으면 지금 글 그대로(AC-17706.3)
  if (p.single) return p.sunap.state === 'ready' ? hospitalBlock(p.sunap.total, (data.notes.uisCaps ?? null) !== null) : SINGLE
  const sunap = p.sunap
  if (sunap.state !== 'ready') {
    if (sunap.state === 'nogroups') return note(NO_SUNAP_GROUPS)
    return sunap.state === 'none' ? NOT_LOADED : note('수납일지 묶음을 고른 뒤 이 기간을 다시 불러오면 보여요.')
  }
  const shown = sunap.rows.filter((row) => shownDoc(ctx)(row.label))
  const table: TableModel = {
    head: SUNAP_HEAD,
    rows: [...shown.map((row) => [row.label, ...sunapCells(row.rates)]), ['합계', ...sunapCells(sunap.total)]],
    lefts: [0],
  }
  const named = shown.filter((row) => row.code !== null).slice(0, SHOWN)
  return ok({
    phrase: named.length === 0 ? null : `신환 중 Block 받은 비율: ${named.map((row) => `${row.label} ${sunapPct(row.rates.first_block, row.rates.first_n)}`).join(' · ')}`,
    viz: tableViz(table),
    compare: "괄호 안 %는 앞 네 칸은 내원 가운데, 뒤 세 칸은 칸 이름의 '중' 앞에 적힌 사람 가운데 비율이에요. 수납일지에서 고친 체크는 안 들어가요.",
    table,
  })
}

// ── 52 원장님별 1회 신환 ──
const c52: ModelFn = doctorCard(
  (p, data, ctx) => {
    const once = p.once!
    const key = rxKey(ctx)
    const rows = key === null ? once.all : (once.byRx[key] ?? [])
    const all = byClinic(
      rows.flatMap((row) => row.docs.filter((doc) => (doc.newPatients ?? 0) > 0).map((doc) => doc.name)),
      data,
    )
    if (all.length === 0) return note(key === null ? '최근 6달에 신환이 없어요.' : '최근 6달에 이 처방을 받은 신환이 없어요.')
    // 표 칸 · 선 · 막대 · 머리 글은 보이는 원장님만
    const names = all.filter(shownDoc(ctx))
    const rateAt = (month: string, name: string) => {
      const doc = rows.find((row) => row.month === month)?.docs.find((item) => item.name === name)
      return doc === undefined ? { rate: null, doc } : { rate: rateOf(doc.newPatients, doc.once), doc }
    }
    // 표(AC-10050.3): 원장님이 줄 · 달이 칸, 칸 `{n.n}% · {다시 안 온}/{신환}명`(두 줄), 칸 풍선은 비율 풀이 · 그 달 신환 없음
    const cell = (month: string, name: string) => {
      const { rate, doc } = rateAt(month, name)
      return rate === null || doc === undefined ? '–' : `${rate.toFixed(1)}% · ${formatCount(doc.once ?? 0)}/${cnt(doc.newPatients ?? 0, '명')}`
    }
    const tip = (month: string, name: string): string | null => {
      // 불러오지 않은 달(그 달 줄 없음)은 풍선 없음
      if (!rows.some((row) => row.month === month)) return null
      const { rate, doc } = rateAt(month, name)
      if (rate !== null && doc !== undefined) return `신환 ${cnt(doc.newPatients ?? 0, '명')} 중 ${cnt(doc.once ?? 0, '명')}이 다시 안 왔어요`
      return doc === undefined || doc.newPatients === 0 ? '그 달 신환 없음' : null
    }
    const table: TableModel = {
      head: ['원장님', ...once.months.map(monthLabel)],
      rows: names.map((name) => [name, ...once.months.map((month) => cell(month, name))]),
      lefts: [0],
      split: true,
      tips: names.map((name) => [null, ...once.months.map((month) => tip(month, name))]),
    }
    const hasRate = (month: string) => names.some((name) => rateAt(month, name).rate !== null)
    const latest = [...once.months].reverse().find(hasRate)
    const last = rows.find((row) => row.month === once.months.at(-1))
    // 그림(§20): 마지막 다 찬 달(settled)의 원장님마다 막대, 바꿔 볼 그림은 달마다 선. 다 찬 달이 없으면 선만
    const done = [...once.months].reverse().find((month) => rows.find((row) => row.month === month)?.settled === true && hasRate(month))
    const lines: Viz = { kind: 'lines', labels: once.months.map(monthLabel), series: names.map((name) => ({ name, values: once.months.map((month) => rateAt(month, name).rate) })), unit: '%' }
    const bars: Viz | null =
      done === undefined
        ? null
        : {
            kind: 'hbars',
            rows: names.flatMap((name) => {
              const { rate } = rateAt(done, name)
              return rateBar(name, rate, pctText(rate))
            }),
          }
    return ok({
      phrase:
        latest === undefined
          ? null
          : `${monthLabel(latest)} 다시 안 온 신환: ${names
              .slice(0, SHOWN)
              .map((name) => `${name} ${pctText(rateAt(latest, name).rate)}`)
              .join(' · ')}`,
      viz: bars ?? lines,
      alt: bars === null ? null : lines,
      compare: '신환 가운데 그 달 말일까지 다시 오지 않은 사람 비율이에요. 줄수록 좋아요.',
      table,
      tags: last !== undefined && !last.settled ? ['집계 중'] : [],
    })
  },
  (p) => p.once !== null,
)

// ── 60 원장님별 목표 ──
type GoalItem = [string, number | null, number | null, NumUnit]
/** 목표 한 줄의 내원 · 신환 · 매출 [이름, 목표, 그 달 숫자(모르면 null), 단위] — 매출은 만원(버림) */
const goalItems = (row: PeopleGoalRow): GoalItem[] => [
  ['내원', row.goal.visits, row.cur?.visits ?? null, '건'],
  ['신환', row.goal.newPatients, row.cur?.newPatients ?? null, '명'],
  ['매출', row.goal.revenue === null ? null : man(row.goal.revenue), row.cur === null || row.cur.amount === null ? null : man(row.cur.amount), '만원'],
]
const hasGoal = (goal: number | null): goal is number => goal !== null && goal > 0
/** 목표 표 칸(AC-10050.10): 목표 없음 · 숫자 모름 · 채운 비율 */
function goalCell([, goal, cur, unit]: GoalItem): GoalCell {
  if (!hasGoal(goal)) return { text: '–', tip: NO_GOAL, good: false }
  if (cur === null) return { text: '–', tip: null, good: false }
  return { text: pctText(pct1(cur, goal)), tip: `${cnt(cur, unit)} / 목표 ${cnt(goal, unit)}`, good: cur >= goal }
}
/** 목표 표 특수 부품(c60:goals): 원장님이 줄 · 내원 · 신환 · 매출이 칸 */
function goalsViz(rows: readonly PeopleGoalRow[]): Viz {
  const data: GoalsData = {
    rows: rows.map((row) => {
      const [visits, newPatients, revenue] = goalItems(row).map(goalCell) as [GoalCell, GoalCell, GoalCell]
      return { name: row.name, visits, newPatients, revenue }
    }),
  }
  const fallback: TableModel = {
    head: ['원장님', '내원', '신환', '매출'],
    rows: data.rows.map((row) => [row.name, row.visits.text, row.newPatients.text, row.revenue.text]),
    lefts: [0],
    tips: data.rows.map((row) => [null, row.visits.tip, row.newPatients.tip, row.revenue.tip]),
  }
  return { kind: 'custom', key: 'c60:goals', data, fallback }
}

const c60: ModelFn = (data, ctx) => {
  if (data.notes.uisarang) return UIS
  const goals = data.slices.people.goals
  if (goals.rows.length === 0) return note(GOAL_NONE)
  type Bar = { label: string; value: number; goal: number; unit: NumUnit }
  const bars: Bar[] = []
  const lines: (string | number | null)[][] = []
  // 채운 목표가 있는지는 모든 원장님으로 보고, 막대 · 표 줄 · 가장 많이 채운 원장님은 보이는 원장님만
  let anyLine = false
  let anyBar = false
  const show = shownDoc(ctx)
  for (const row of goals.rows) {
    for (const [what, goal, cur, unit] of goalItems(row)) {
      if (!hasGoal(goal)) continue
      anyLine = true
      if (cur !== null) anyBar = true
      if (!show(row.name)) continue
      const label = `${row.name} ${what}`
      if (cur !== null) bars.push({ label, value: cur, goal, unit })
      lines.push([label, cur === null ? '–' : pctText(pct1(cur, goal)), cnt(goal, unit)])
    }
  }
  if (!anyLine) return note(GOAL_NONE)
  if (!anyBar) return note(`${monthLabel(goals.month)} 자료를 불러오면 채운 만큼 보여요.`)
  const best = [...bars].sort((a, b) => b.value / b.goal - a.value / a.goal)[0]
  const fill = best === undefined ? '' : pctText(pct1(best.value, best.goal))
  // 그 달 목표가 하나라도 있는 보이는 원장님(목표 줄 차례, 같은 이름 하나)이 두 분 이상이면 목표 표(AC-10050.10), 한 분이면 목표 막대
  const seen = new Set<string>()
  const goalRows = goals.rows.filter((row) => {
    if (!show(row.name) || seen.has(row.name) || !goalItems(row).some(([, goal]) => hasGoal(goal))) return false
    seen.add(row.name)
    return true
  })
  return ok({
    phrase: best === undefined ? null : best.value >= best.goal ? `${best.label} 목표를 넘었어요 (${fill})` : `${best.label} ${fill} 채웠어요`,
    viz: goalRows.length >= GOALS_FROM ? goalsViz(goalRows) : { kind: 'progress', rows: bars },
    compare: `${monthLabel(goals.month)} 목표를 얼마나 채웠나`,
    table: { head: ['목표', '채운 비율', '목표 숫자'], rows: lines, lefts: [0] },
  })
}

// ── 53a~53d 원장님별 진료(doctorRx) ──
type RxView = NonNullable<People['doctorRx']>['view']
const doctorRxCard = (build: (view: RxView, p: People, data: BoardData, ctx: BoardCtx) => CardModel): ModelFn =>
  doctorCard(
    (p, data, ctx) => build(p.doctorRx!.view, p, data, ctx),
    (p) => p.doctorRx !== null,
  )
const at = (per: readonly number[] | undefined, i: number) => per?.[i] ?? 0
type DocCol = { doctor: string; i: number }
/** 보이는 원장님 칸(이름 · doctorRx 숫자 자리 i). skip이 없으면 view.doctors 모두 */
const docCols = (view: RxView, ctx: BoardCtx): DocCol[] => view.doctors.map((doctor, i) => ({ doctor, i })).filter(({ doctor }) => shownDoc(ctx)(doctor))
/** 원장님 숫자 자리를 보이는 원장님 차례로 옮긴다(부품 자료 — 뺀 원장님 칸 없음) */
const perOf = (cols: readonly DocCol[]) => (per: readonly number[] | undefined) => cols.map(({ i }) => at(per, i))
/** 병원 묶음 이름(묶음 목록에 없으면 undefined — 옛 원장님별 진료처럼 이름 없는 묶음은 부품에서 뺀다) */
const namedGroup = (data: BoardData, key: string) => data.clinic.groups.find((group) => group.key === key)?.name

/** 53a 부품 한 쪽(방문 기준 · 묶음 기준): 보는 기간 합의 간격(센 기준 날 · 7 · 14 · 30일 안 · 30일 안 간격 합)과 횟수(환자 · 횟수 합). 숫자 자리 = FuData.doctors 차례 */
export type FuSide = { counted: number[]; d7: number[]; d14: number[]; d30: number[]; days: number[]; patients: number[]; times: number[] }
/** 53a 기준 묶음 하나: 방문 · 묶음 기준, 그 묶음 받은 날(got) · 같은 날 함께 받은 다른 묶음(with) · 그것만 받은 날(only) */
export type FuBase = { key: string; name: string; visit: FuSide; base: FuSide; got: number[]; with: { key: string; name: string; days: number[] }[]; only: number[] }
/** 53a 원장님별 진료 부품(c53a:fu) 자료: 보이는 원장님 · 이름 있는 기준 묶음(doctorRx 차례) */
export type FuData = { doctors: string[]; bases: FuBase[] }

function fuData(view: RxView, data: BoardData, cols: readonly DocCol[]): FuData {
  const per = perOf(cols)
  const side = (interval: RxInterval, times: RxTimes): FuSide => ({
    counted: per(interval.counted),
    d7: per(interval.d7),
    d14: per(interval.d14),
    d30: per(interval.d30),
    days: per(interval.days),
    patients: per(times.patients),
    times: per(times.sum),
  })
  const bases = view.bases.flatMap((base): FuBase[] => {
    const name = namedGroup(data, base.key)
    if (name === undefined) return []
    const others = base.with.flatMap((key, w) => {
      const other = namedGroup(data, key)
      const counts = base.withCounts[w]
      return other === undefined || counts === undefined ? [] : [{ key, name: other, days: per(counts.sum) }]
    })
    return [
      {
        key: base.key,
        name,
        visit: side(base.interval.visit.sum, base.times.visit),
        base: side(base.interval.base.sum, base.times.base),
        got: per(base.base.sum),
        with: others,
        only: per(base.only.sum),
      },
    ]
  })
  return { doctors: cols.map(({ doctor }) => doctor), bases }
}

const c53a: ModelFn = doctorRxCard((view, _p, data, ctx) => {
  const base = view.bases[0]
  if (base === undefined) return note(NO_GROUPS)
  const name = groupName(data, base.key)
  const months = base.interval.visit.month.slice(-6)
  const cols = docCols(view, ctx)
  const rateOf30 = (i: number, m: (typeof months)[number]) => pct1(at(m.value.d30, i), at(m.value.counted, i))
  const hasRate = (m: (typeof months)[number]) => cols.some(({ i }) => rateOf30(i, m) !== null)
  const latest = [...months].reverse().find(hasRate)
  // 표(AC-10050.4): 원장님이 줄 · 달이 칸
  const table: TableModel = {
    head: ['원장님', ...months.map((m) => monthLabel(m.key))],
    rows: cols.map(({ doctor, i }) => [doctor, ...months.map((m) => pctText(rateOf30(i, m)))]),
    lefts: [0],
  }
  return ok({
    phrase:
      latest === undefined
        ? '30일이 다 지난 날이 없어 아직 셀 수 없어요'
        : `${monthLabel(latest.key)} 30일 안에 다시 온 비율: ${cols
            .filter(({ i }) => rateOf30(i, latest) !== null)
            .slice(0, SHOWN)
            .map(({ doctor, i }) => `${doctor} ${pctText(rateOf30(i, latest))}`)
            .join(' · ')}`,
    // 그림(stats-restore AC-17708.1): 원장님별 진료 부품. 받는 HTML · 보고 미리 보기는 지금 표(fallback, AC-17708.5)
    viz: { kind: 'custom', key: 'c53a:fu', data: fuData(view, data, cols), fallback: table },
    compare: `${name} 받은 뒤 30일 안에 다시 온 비율이에요.`,
    table,
  })
})

const sameCodes = (a: readonly string[], b: readonly string[]) => {
  const x = new Set(a.map((code) => code.toUpperCase()))
  const y = new Set(b.map((code) => code.toUpperCase()))
  return x.size === y.size && [...x].every((code) => y.has(code))
}

const c53b: ModelFn = doctorRxCard((view, p, data, ctx) => {
  const lines = p.doctorRx!.lines.fresh
  let line: number | null = null
  const rx = ctx.rx
  if (rx.kind !== 'all') {
    const codes = rx.kind === 'code' ? [rx.code] : (data.clinic.groups.find((group) => group.key === rx.key)?.codes ?? [])
    const found = lines.findIndex((item) => sameCodes(item.codes, codes))
    if (found < 0) return note("이 처방으로 센 줄이 아직 없어요. 처방 고르기를 '처방 전체'로 돌리고 아래 '볼 처방 더하기'에서 이 처방을 더하면 다음에 불러올 때 보여요.")
    line = found
  }
  const row = view.fresh.find((item) => item.line === line)
  if (row === undefined) return note('이 줄은 다음에 불러올 때 숫자가 들어가요.')
  const windows = [7, 14, 30] as const
  const cols = docCols(view, ctx)
  const rateAt = (w: (typeof windows)[number], i: number) => pct1(at(row[`d${w}`].within.sum, i), at(row[`d${w}`].cohort.sum, i))
  // 표(AC-10050.5): 원장님이 줄 · 기간이 칸, 칸 `{n.n}% · {무리}명 중 {다시 온}명`(두 줄)
  const table: TableModel = {
    head: ['원장님', ...windows.map((w) => `${w}일 안`)],
    rows: cols.map(({ doctor, i }) => [
      doctor,
      ...windows.map((w) => {
        const cohort = at(row[`d${w}`].cohort.sum, i)
        return cohort > 0 ? `${pctText(rateAt(w, i))} · ${cnt(cohort, '명')} 중 ${cnt(at(row[`d${w}`].within.sum, i), '명')}` : '–'
      }),
    ]),
    lefts: [0],
    split: true,
  }
  const shown = cols.map(({ doctor, i }) => ({ doctor, rate: rateAt(30, i) })).filter((item) => item.rate !== null)
  return ok({
    phrase:
      shown.length === 0
        ? '30일이 다 지난 신환이 없어 아직 셀 수 없어요'
        : `30일 안에 다시 온 신환: ${shown
            .slice(0, SHOWN)
            .map((item) => `${item.doctor} ${pctText(item.rate)}`)
            .join(' · ')}`,
    viz: { kind: 'custom', key: 'c53b:lines', data: { catalog: p.catalog }, fallback: table },
    compare: line === null ? '모든 신환' : `${lines[line]!.name} 받은 신환`,
    table,
  })
})

/** 53c 나눠 보기 숫자(보는 기간 합 · 요일 월~일 · 기간 안 달). 숫자 자리 = SplitData.doctors 차례 */
export type SplitCounts = { sum: number[]; week: number[][]; month: { key: string; value: number[] }[] }
/** 53c 묶음 줄 하나(rowKeys와 같은 열쇠 `group:{묶음}`) */
export type SplitLine = SplitCounts & { key: string; name: string }
/**
 * 53c 원장님별 처방 비교 부품(c53c:split) 자료: 보이는 원장님 · 진료 건 · 묶음 줄(지금 묶음 차례, 코드 줄은 요일 · 달 숫자가 없어 뺀다) ·
 * [기간 합계]에 그릴 지금 묶음 탭 그림(하루 · 한 주 · 한 달로 볼 때는 비교할 쪽과 짝지은 것)
 */
export type SplitData = { doctors: string[]; visits: SplitCounts; lines: SplitLine[]; tabs: Viz }

/**
 * 53c 탭 그림을 비교할 쪽과 짝짓는다(stats-compare REQ-12609 — 지금 그림 그대로). 그림 자리가 부품이라 카드 짝짓기(pairCard)가 안까지 들어가지 못해
 * 같은 모델 · 같은 거르기로 센 그쪽 탭 그림을 여기서 묶는다. 비교할 자료가 없거나 쉰 날이면 그대로
 */
function pairedTabs(tabs: Viz, data: BoardData, ctx: BoardCtx): Viz {
  const base = data.base
  if (base === undefined || base.data === null || base.lack === 'closed') return tabs
  const was = c53c(base.data, ctx)
  const other = was.kind === 'ok' && was.alt?.kind === 'tabs' ? was.alt : null
  // 한 해는 날 칸으로 묶지 않는다(stats-restore AC-17704.4)
  const view = { span: data.period.span === 'year' ? undefined : data.period.span, name: base.name, nowName: base.nowName, now: data.period.range, was: base.data.period.range, total: null }
  return pairViz('c53c', tabs, other, view) ?? tabs
}

const c53c: ModelFn = doctorRxCard((view, _p, data, ctx) => {
  const visits = view.visits.sum
  type Line = { key: string; name: string; counts: readonly number[]; split: Split<Per> | null }
  let lines: Line[] = view.compare.map((group) => ({ key: `group:${group.key}`, name: groupName(data, group.key), counts: group.counts.sum, split: group.counts }))
  if (ctx.rx.kind === 'group') {
    const key = `group:${ctx.rx.key}`
    const picked = lines.find((item) => item.key === key)
    if (picked === undefined) return note(NO_RX)
    lines = [picked, ...lines.filter((item) => item !== picked)]
  } else if (ctx.rx.kind === 'code') {
    const code = ctx.rx.code.toUpperCase()
    const found = view.compare.flatMap((group) => group.codes).find((item) => item.code.toUpperCase() === code)
    if (found === undefined) return note('이 처방은 이 기간 원장님 진료에 없어요.')
    lines = [{ key: `code:${code}`, name: code, counts: found.counts, split: null }, ...lines]
  }
  if (lines.length === 0) return note(NO_GROUPS)
  // 비율 · 100건당 차이 · 가장 많이 처방하는 쪽은 보이는 원장님끼리
  const cols = docCols(view, ctx)
  const rates = lines.map((item) => cols.map(({ i }) => pct1(at(item.counts, i), at(visits, i))))
  const spread = rates.map((values) => {
    const known = values.filter((v): v is number => v !== null)
    return known.length < 2 ? null : trunc1(Math.max(...known) - Math.min(...known))
  })
  const table: TableModel = {
    head: ['치료 묶음', ...cols.map(({ doctor }) => doctor), '100건당 차이'],
    rows: lines.map((item, r) => [item.name, ...rates[r]!.map(pctText), spread[r] === null ? '–' : `${spread[r]!.toFixed(1)}건`]),
    lefts: [0],
    rowKeys: lines.map((item) => item.key),
  }
  const widest = spread.reduce<number>((best, value, r) => (value !== null && (best < 0 || value > spread[best]!) ? r : best), -1)
  let phrase: string | null = null
  if (widest >= 0) {
    const values = rates[widest]!
    const top = values.reduce<number>((best, v, i) => (v !== null && (best < 0 || v > values[best]!) ? i : best), -1)
    phrase = `${lines[widest]!.name}: ${cols[top]?.doctor} 쪽이 내원 100건마다 ${spread[widest]!.toFixed(1)}건 더 처방해요`
  }
  // 그림(§20): 묶음마다 탭, 탭 안은 원장님마다 가로 막대
  const plain: Viz = {
    kind: 'tabs',
    tabs: lines.map((item, r) => ({
      name: item.name,
      viz: {
        kind: 'hbars',
        rows: cols.flatMap(({ doctor }, c) => {
          const rate = rates[r]![c] ?? null
          return rateBar(doctor, rate, pctText(rate))
        }),
      },
    })),
  }
  // 그림 자리(stats-restore AC-17708.4): 나눠 보기 부품. 받는 HTML은 부품 대신 표를 그려서, 지금 묶음 탭 그림은 바꿔 볼 그림(alt)으로 둔다(AC-17708.5)
  const tabs = pairedTabs(plain, data, ctx)
  const per = perOf(cols)
  const split = (counts: Split<Per>): SplitCounts => ({
    sum: per(counts.sum),
    week: counts.week.map(per),
    month: counts.month.map((month) => ({ key: month.key, value: per(month.value) })),
  })
  const parts: SplitData = {
    doctors: cols.map(({ doctor }) => doctor),
    visits: split(view.visits),
    lines: lines.flatMap((item) => (item.split === null ? [] : [{ key: item.key, name: item.name, ...split(item.split) }])),
    tabs,
  }
  return ok({
    phrase,
    viz: { kind: 'custom', key: 'c53c:split', data: parts, fallback: table },
    alt: tabs,
    compare: '원장님 내원 100건 가운데 그 치료를 처방한 건수(%)예요',
    table,
  })
})

// 한 번 평균 = ⌊q × 100 ÷ n⌋ ÷ 100(소수 둘째 자리 버림 · 끝 0 뺌 · 천 단위 쉼표, room-rx AC-9905.9 '1건당'과 같은 셈). 부동소수 셈이 내려가지 않게 아주 작은 값을 더한다
const perOne = (q: number, n: number) => (Math.floor((q * 100) / n + 1e-9) / 100).toLocaleString('ko-KR', { maximumFractionDigits: 2 })

// 53d 원장님별 총 투여량(AC-10047.1): 원장님이 줄 · 만든 줄이 칸이라 원장님이 열 분이어도 옆으로 밀리지 않는다.
// 칸 = `{양} · {n}건 · 한 번 평균 {r}`(n = 0이면 `0건`, 양 자료가 없으면 `{n}건`). 표의 split으로 화면 부품이 첫 ` · `에서 두 줄로 나눈다(AC-10049.2)
const doseCell = (row: DoseRow, i: number) => {
  const n = at(row.n.sum, i)
  const q = row.q.sum[i] ?? null
  if (q === null) return cnt(n, '건')
  return n > 0 ? `${truncatedOne(q)} · ${formatCount(n)}건 · 한 번 평균 ${perOne(q, n)}` : '0건'
}

const c53d: ModelFn = doctorRxCard((view, p, _data, ctx) => {
  const lines = p.doctorRx!.lines.dose
  const cols = docCols(view, ctx)
  const table: TableModel = {
    head: ['원장님', ...view.dose.map((row) => lines[row.line]?.name ?? `줄 ${row.line + 1}`)],
    rows: view.dose.length === 0 ? [] : cols.map(({ doctor, i }) => [doctor, ...view.dose.map((row) => doseCell(row, i))]),
    lefts: [0],
    split: true, // 칸 글을 첫 ` · `에서 두 줄로(AC-10050.6 · AC-10049.2)
  }
  return ok({
    phrase: view.dose.length === 0 ? '아래에서 볼 약을 더하면 보여요' : view.hasDose ? `약·처방 ${view.dose.length}가지 · 보는 기간 총 투여량` : '총 투여량 자료가 없어 처방 건수로 보여요',
    viz: { kind: 'custom', key: 'c53d:lines', data: { catalog: p.catalog }, fallback: table },
    compare: '만든 줄의 처방 코드 총 투여량(투여량 × 일수)을 원장님마다 더해요. 건은 그 처방이 들어간 진료 건수, 한 번 평균은 총 투여량 ÷ 건이에요.',
    table,
  })
})

// ── 55 원장님별 신환·재진 치료율 · 54 주마다 주사·도수 받은 비율 ──
// 묶음 고르기(REQ-10053, design.md §33): 목록은 모든 묶음, 고른 묶음은 ctx.picks(그 카드 칸) ∩ 고를 수 있는 줄 — 없으면 앞 max개
type PickRow = { group: PeopleInjGroup; none: boolean }
/** 고르기 목록: 이름에 '주사' → '도수' → 나머지(받은 차례), 같은 묶음 · 같은 이름은 한 번. none = 이 기간 신환 + 재진 0 */
function pickList(groups: readonly PeopleInjGroup[]): PickRow[] {
  const first = ['주사', '도수'].flatMap((word) => groups.filter((group) => group.name.includes(word)))
  const names = new Set<string>()
  return [...new Set([...first, ...groups])].flatMap((group) => {
    if (names.has(group.name)) return []
    names.add(group.name)
    return [{ group, none: group.sum.total.fresh + group.sum.total.again === 0 }]
  })
}
/** 고른 묶음: picks(그 카드 칸) ∩ 고를 수 있는 줄 이름(목록 차례), 비면 고를 수 있는 줄 앞 max개 */
function chosenOf(list: readonly PickRow[], picks: readonly string[] | undefined, max: number): PeopleInjGroup[] {
  const live = list.filter((row) => !row.none).map((row) => row.group)
  const picked = live.filter((group) => picks?.includes(group.name) === true)
  return picked.length > 0 ? picked : live.slice(0, max)
}
const pickOf = (card: ItemId, list: readonly PickRow[], chosen: readonly PeopleInjGroup[]): GroupPick => ({
  card,
  items: list.map((row) => ({ name: row.group.name, none: row.none })),
  chosen: chosen.map((group) => group.name),
})

/** 55 칸 하나: 글 = 지금 셈 칸 글, 막대 값 = 그 글의 수(모르면 null), 풍선 = 원장님 줄 분자/분모(병원 전체 줄 · 분자/분모 없는 칸은 null) */
const rateCell = (row: InjRateRow, cell: InjRateCell, what: '신환' | '재진', unit: '명' | '건'): RateCell => ({
  text: cell.text,
  value: textValue(cell.text),
  tip: row.total || cell.sub === null ? null : `${row.name} ${what} ${cell.sub}${unit}`,
})

const c55: ModelFn = doctorCard(
  (p, data, ctx) => {
    const list = pickList(p.inj!)
    const groups = chosenOf(list, ctx.picks?.c55, 3)
    if (groups.length === 0) return note(NO_GROUPS)
    // 뺀 원장님 줄은 지금 셈(injRates)의 빼고 보기로 뺀다 — '병원 전체' 줄은 숫자 그대로
    const skip = skipOf(ctx)
    const view = injRates(
      { month: groups[0]!.sum, previous: null, fates: [], fees: null },
      groups.map((group) => ({ name: group.name, month: group.sum })),
      { hospitalName: data.clinic.name, groupName: groups[0]!.name, loadedOn: '', note: '', ...(skip.length === 0 ? {} : { skip }) },
    )
    const table: TableModel = {
      head: ['원장님', ...groups.flatMap((group) => [`신환 중 ${group.name}`, `재진 중 ${group.name}`])],
      rows: view.rows.map((row) => [row.name, ...row.cells.map((cell) => cell.text)]),
      lefts: [0],
    }
    const doctorRows = view.rows.filter((row) => !row.total)
    // 그림(AC-10050.9): 묶음마다 탭, 탭 안은 특수 부품 c55:rates — 줄 = 지금 셈 원장님 줄 + 병원 전체, 칸 = [신환, 재진](글 · 막대 값 · 풍선)
    const viz: Viz = {
      kind: 'tabs',
      tabs: groups.map((group, g) => {
        const data: RatesData = {
          rows: view.rows.map((row) => ({ name: row.name, total: row.total, fresh: rateCell(row, row.cells[g * 2]!, '신환', '명'), again: rateCell(row, row.cells[g * 2 + 1]!, '재진', '건') })),
        }
        const fallback: TableModel = {
          head: ['원장님', '신환', '재진'],
          rows: data.rows.map((row) => [row.name, row.fresh.text, row.again.text]),
          lefts: [0],
          tips: data.rows.map((row) => [null, row.fresh.tip, row.again.tip]),
        }
        return { name: group.name, viz: { kind: 'custom', key: 'c55:rates', data, fallback } }
      }),
      pick: pickOf('c55', list, groups),
    }
    return ok({
      phrase: `재진 중 ${groups[0]!.name} 받은 비율: ${doctorRows
        .slice(0, SHOWN)
        .map((row) => `${row.name} ${row.cells[1]!.text}`)
        .join(' · ')}`,
      viz,
      compare: '신환·재진 가운데 그날 그 묶음을 받은 비율이에요(원장님은 접수 때 정한 원장님).',
      table,
    })
  },
  (p) => p.inj !== null,
)

const rateOfCell = (cell: InjCell | null | undefined) => {
  if (cell === null || cell === undefined) return null
  const whole = cell.fresh + cell.again
  return whole > 0 ? ((cell.freshInj + cell.againInj) * 100) / whole : null
}
const c54: ModelFn = doctorCard(
  (p, data, ctx) => {
    const list = pickList(p.inj!)
    const groups = chosenOf(list, ctx.picks?.c54, 2)
    type Week = { from: string; to: string; cells: Map<string, InjCell | null> }
    const weeks = new Map<string, Week>()
    const names: string[] = []
    for (const group of groups) {
      for (const month of group.weeks) {
        month.weeks.forEach((span, w) => {
          if (!span.loaded) return
          const key = span.from
          const week = weeks.get(key) ?? { from: span.from, to: span.to, cells: new Map() }
          weeks.set(key, week)
          for (const doctor of month.doctors) {
            if (!names.includes(doctor.name)) names.push(doctor.name)
            week.cells.set(`${doctor.name}\u0000${group.key}`, doctor.weeks[w] ?? null)
          }
        })
      }
    }
    const recent = [...weeks.values()].sort((a, b) => (a.from < b.from ? -1 : 1)).slice(-5)
    if (groups.length === 0 || recent.length === 0) return note(NO_GROUPS)
    const doctors = byClinic(names.filter(named), data).filter(shownDoc(ctx))
    const cols = doctors.flatMap((doctor) => groups.map((group) => ({ doctor, group })))
    const today = data.period.today
    const counting = (week: Week) => week.to >= today
    const range = (week: Week) => `${dayLabel(week.from)}–${dayLabel(week.to)}`
    const label = (week: Week) => `${range(week)}${counting(week) ? ' (아직 세는 중)' : ''}`
    const rateText = (week: Week, doctor: string, group: PeopleInjGroup) => injPct(rateOfCell(week.cells.get(`${doctor}\u0000${group.key}`)))
    const table: TableModel = {
      head: ['주', ...cols.map(({ doctor, group }) => `${doctor} · ${group.name} 받은 비율`)],
      rows: recent.map((week) => [label(week), ...cols.map(({ doctor, group }) => rateText(week, doctor, group))]),
      lefts: [0],
    }
    const last = recent.at(-1)!
    const first = cols[0]
    // 그림(§20): 묶음마다 탭, 탭 안은 원장님마다 선(최근 주, 값 = 표 칸 글). 보이는 원장님 다섯 분부터 칸 색표(AC-10050.8)
    const values = (doctor: string, group: PeopleInjGroup) => recent.map((week) => textValue(rateText(week, doctor, group)))
    const viz: Viz = {
      kind: 'tabs',
      tabs: groups.map((group) => ({
        name: group.name,
        viz:
          doctors.length >= HEAT_FROM
            ? { kind: 'heat', rows: doctors, cols: recent.map(label), cells: doctors.map((doctor) => values(doctor, group)), unit: '%', docRows: true }
            : { kind: 'lines', labels: recent.map(label), series: doctors.map((doctor) => ({ name: doctor, values: values(doctor, group) })), unit: '%' },
      })),
      pick: pickOf('c54', list, groups),
    }
    return ok({
      // 머리 글엔 꼬리 없이 기간만(카드 꼬리표가 아직 세는 중을 알림, AC-10037.11)
      phrase: first === undefined ? null : `${range(last)} ${first.doctor} 환자 가운데 ${first.group.name} 받은 비율 ${rateText(last, first.doctor, first.group)}`,
      viz,
      compare: '주마다 원장님 내원 가운데 그 묶음을 받은 비율이에요',
      table,
      tags: recent.some(counting) ? ['집계 중'] : [],
    })
  },
  (p) => p.inj !== null,
)

export const MODELS: ModelMap = {
  c24,
  c56,
  c58,
  c59,
  c50,
  c51,
  c52,
  c60,
  c53a,
  c53b,
  c53c,
  c53d,
  c55,
  c54,
  c57,
}

