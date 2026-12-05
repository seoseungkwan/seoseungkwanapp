import { formatCount, truncatedOne } from '@/components/charts/format'
import { rateOf } from '@/components/stats/monthOnceView'
import { injRates } from '@/components/stats/report/injRate'
import { injPct } from '@/components/stats/report/injWeekText'
import { sunapPct } from '@/components/stats/sunapView'
import { doctorAmountsKnown, doctorShareText, NO_DOCTOR } from '@/lib/analytics/doctorStats'
import { monthOf } from '@/lib/analytics/dates'
import { ratePct } from '@/lib/calendar/counts'
import type { InjCell } from '@/types/injWeek'
import type { DoctorRow } from '@/types/stats'
import type { SunapRates } from '@/types/sunap'
import type { BoardCtx, CardModel, Delta, Num, NumUnit, TableModel, Viz } from '@/types/statsBoard'
import type { BoardData, ModelFn, ModelMap } from '../collect'
import type { PeopleInjGroup, PeopleSlice } from '../collect/people'

// 원장님·치료사 탭 카드 모델 22개(spec stats-board REQ-10015 · REQ-10004, 시안 docs/mockups/stats-board ?s=people). 순수 함수다.
// 이미 있는 카드는 지금 셈 결과(slice에 그대로 실은 doctorStats · sunapRates · doctorRx · injRate · lib/calendar)를 글로 옮기고,
// 새 카드는 Worker 합계로 그린다. 글 규칙: 내원 · 처방 · 예약 '건', 환자 · 신환 '명', 비율은 소수 첫째 자리 버림(지금 셈이 반올림하는 칸은
// 그 셈 글 그대로), 금액은 원 정수 · 만원은 버림. 자료가 없으면 까닭 한 줄(AC-10004.6): 의사랑 · 옛 도우미 · BitEmpty 상자 글 · 칸마다 안내

type Ok = Extract<CardModel, { kind: 'ok' }>
type People = PeopleSlice

const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18]
const WEEKDAY = ['월', '화', '수', '목', '금', '토', '일']
const SINGLE_TEXT = '원장님이 한 분이라 나누어 볼 것이 없어요.'
const GOAL_NONE = '설정에서 원장님마다 달 목표를 적으면 채운 만큼 보여요.'
const NO_SUNAP_GROUPS = '수납일지 설정에서 Block·물리치료 묶음을 고르면 보여요'
const NO_RX = '이 처방을 받은 내원이 이 기간에 없어요.'
const SHOWN = 3 // 한 줄 글에 이름을 넣는 원장님 · 시행자 수
const SERIES_MAX = 5

const note = (text: string): CardModel => ({ kind: 'empty', note: { title: '', text } })
const NOT_LOADED: CardModel = { kind: 'empty', note: { title: '이 기간은 아직 불러오지 않았어요', text: '[이 기간 불러오기]를 누르면 보여요.' } }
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
    const { rows, total, known } = found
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
      head: ['원장님', '환자', '신환', '내원', '매출', '건당 진료비', '매출 몫'],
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
      phrase: top.map((row) => `${row.name} ${known ? manText(row.amount ?? 0) : cnt(row.visits, '건')}`).join(' · ') || null,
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
    const rows = found.rows.filter((row) => row.newPatients > 0)
    const total = found.total.newPatients
    if (total === 0) return note('이 기간에 신환이 없어요.')
    return ok({
      num: num(total, '명'),
      viz: { kind: 'donut', parts: rows.map((row) => ({ name: row.name, value: row.newPatients })) },
      compare: rows.map((row) => `${row.name} ${cnt(row.newPatients, '명')}`).join(' · '),
      table: { head: ['원장님', '신환'], rows: rows.map((row) => [row.name, cnt(row.newPatients, '명')]), lefts: [0] },
    })
  },
  () => true,
)

// ── 56 진료일 하루당 진료비 · 59 비급여 몫 ──
const c56: ModelFn = doctorCard(
  (p) => {
    const docs = p.docs!.filter((doc) => named(doc.name) && doc.days > 0)
    if (docs.some((doc) => doc.amount === null)) return HELPER_OLD
    if (docs.length === 0) return note('이 기간에 진료한 원장님이 없어요.')
    const rows = docs.map((doc) => ({ ...doc, perDay: Math.trunc(doc.amount! / doc.days) || 0 })).sort((a, b) => b.perDay - a.perDay)
    return ok({
      phrase: rows
        .slice(0, SHOWN)
        .map((row, i) => `${row.name}${i === 0 ? ' 하루' : ''} ${manText(row.perDay)}`)
        .join(' · '),
      viz: { kind: 'hbars', rows: rows.map((row) => ({ label: row.name, value: row.perDay, text: manText(row.perDay) })) },
      compare: `진료일: ${rows.map((row) => `${row.name} ${row.days}일`).join(' · ')}`,
      table: {
        head: ['원장님', '진료일', '매출', '하루당 진료비'],
        rows: rows.map((row) => [row.name, cnt(row.days, '일'), manText(row.amount!), manText(row.perDay)]),
        lefts: [0],
      },
    })
  },
  (p) => p.docs !== null,
)

const c59: ModelFn = (data) => {
  if (data.notes.uisarang) return UIS
  if (data.notes.helperOld) return HELPER_OLD
  const p = data.slices.people
  if (p.single) return SINGLE
  if (p.docs === null) return NOT_LOADED
  if (!p.nonPay) return HELPER_OLD
  const docs = p.docs.filter((doc) => named(doc.name) && doc.amount !== null && doc.amount > 0 && doc.nonPay !== null)
  if (docs.length === 0) return note('이 기간 매출이 없어요.')
  const rows = docs.map((doc) => ({ name: doc.name, amount: doc.amount!, nonPay: doc.nonPay!, share: pct1(doc.nonPay!, doc.amount!)! }))
  const all = pct1(
    rows.reduce((sum, row) => sum + row.nonPay, 0),
    rows.reduce((sum, row) => sum + row.amount, 0),
  )
  return ok({
    phrase: rows
      .slice(0, SHOWN)
      .map((row) => `${row.name} ${pctText(row.share)}`)
      .join(' · '),
    viz: { kind: 'hbars', rows: rows.map((row) => ({ label: row.name, value: row.share, text: pctText(row.share), max: 100 })) },
    compare: `전체 ${pctText(all)}`,
    table: {
      head: ['원장님', '비급여', '매출', '비급여 몫'],
      rows: rows.map((row) => [row.name, manText(row.nonPay), manText(row.amount), pctText(row.share)]),
      lefts: [0],
    },
  })
}

// ── 58 오래 다니는 환자 · 57 시간대 부하 ──
const c58: ModelFn = doctorCard(
  (p) => {
    const long = p.long
    if (long === null) return note('최근 6달을 불러오면 셀 수 있어요.')
    return ok({
      num: num(long.n, '명'),
      viz: { kind: 'hbars', rows: long.docs.map((doc) => ({ label: doc.name, value: doc.n, text: cnt(doc.n, '명') })) },
      compare: '첫 내원이 6달 넘었고 최근 6달 중 4달 이상 온 환자예요.',
      table: { head: ['원장님', '환자'], rows: [...long.docs.map((doc) => [doc.name, cnt(doc.n, '명')]), ['합계', cnt(long.n, '명')]], lefts: [0] },
    })
  },
  (p) => p.docs !== null,
)

const c57: ModelFn = doctorCard(
  (p, _data, ctx) => {
    const hours = p.hours!
    const key = rxKey(ctx)
    const rows = (key === null ? hours.docs : (hours.rx[key] ?? [])).filter((row) => row.days > 0)
    if (rows.length === 0) return note(key === null ? '이 기간에 접수가 없어요.' : NO_RX)
    const daysOf = (name: string, own: number) => hours.docs.find((row) => row.name === name)?.days ?? own
    const cells = rows.map((row) => row.cells.map((n) => trunc1(n / daysOf(row.name, row.days))))
    let best = { row: 0, col: 0, value: -1 }
    cells.forEach((line, r) => line.forEach((value, c) => (value > best.value ? (best = { row: r, col: c, value }) : undefined)))
    return ok({
      phrase: best.value > 0 ? `${rows[best.row]!.name} ${HOURS[best.col]}시가 가장 바빠요 (하루 ${best.value.toFixed(1)}건)` : null,
      viz: { kind: 'heat', rows: rows.map((row) => row.name), cols: HOURS.map(String), cells, unit: '건' },
      compare: '시간대별 하루 평균 접수(9시 앞은 9시, 18시 뒤는 18시 칸)',
      table: { head: ['원장님', ...HOURS.map((h) => `${h}시`)], rows: rows.map((row, r) => [row.name, ...cells[r]!]), lefts: [0] },
    })
  },
  (p) => p.hours !== null,
)

// ── 51 원장님별 예약·전환 ──
const SUNAP_HEAD = ['원장님', '내원', '신환', '90일초진', 'Block', '물리치료', '신환+Block', '90일+Block', '재진+Block']
function sunapCells(rates: SunapRates): string[] {
  const parts: [number, number][] = [
    [rates.first_n, rates.visits],
    [rates.d90_n, rates.visits],
    [rates.block_n, rates.visits],
    [rates.pt_n, rates.visits],
    [rates.first_block, rates.first_n],
    [rates.d90_block, rates.d90_n],
    [rates.ret_block, rates.block_n],
  ]
  return [cnt(rates.visits, '건'), ...parts.map(([part, whole]) => `${formatCount(part)} (${sunapPct(part, whole)})`)]
}
const c51: ModelFn = (data) => {
  if (data.notes.uisarang) return UIS
  const p = data.slices.people
  if (p.single) return SINGLE
  const sunap = p.sunap
  if (sunap.state !== 'ready') {
    if (sunap.state === 'nogroups') return note(NO_SUNAP_GROUPS)
    return sunap.state === 'none' ? NOT_LOADED : note('수납일지 묶음을 고른 뒤 이 기간을 다시 불러오면 보여요.')
  }
  const table: TableModel = {
    head: SUNAP_HEAD,
    rows: [...sunap.rows.map((row) => [row.label, ...sunapCells(row.rates)]), ['합계', ...sunapCells(sunap.total)]],
    lefts: [0],
  }
  return ok({
    phrase: `신환 Block 전환: ${sunap.rows
      .filter((row) => row.code !== null)
      .slice(0, SHOWN)
      .map((row) => `${row.label} ${sunapPct(row.rates.first_block, row.rates.first_n)}`)
      .join(' · ')}`,
    viz: tableViz(table),
    compare: '수납일지 Block·물리치료 묶음으로 센 수예요(수납일지에서 고친 체크는 안 들어가요).',
    table,
  })
}

// ── 52 원장님별 1회 신환 ──
const c52: ModelFn = doctorCard(
  (p, data, ctx) => {
    const once = p.once!
    const key = rxKey(ctx)
    const rows = key === null ? once.all : (once.byRx[key] ?? [])
    const names = byClinic(
      rows.flatMap((row) => row.docs.filter((doc) => (doc.newPatients ?? 0) > 0).map((doc) => doc.name)),
      data,
    )
    if (names.length === 0) return note(key === null ? '최근 6달에 신환이 없어요.' : '최근 6달에 이 처방을 받은 신환이 없어요.')
    const rateAt = (month: string, name: string) => {
      const doc = rows.find((row) => row.month === month)?.docs.find((item) => item.name === name)
      return doc === undefined ? { rate: null, doc } : { rate: rateOf(doc.newPatients, doc.once), doc }
    }
    const cell = (month: string, name: string) => {
      const { rate, doc } = rateAt(month, name)
      return rate === null || doc === undefined ? '–' : `${rate.toFixed(1)}% (${formatCount(doc.once ?? 0)}/${cnt(doc.newPatients ?? 0, '명')})`
    }
    const table: TableModel = {
      head: ['달', ...names],
      rows: once.months.map((month) => [monthLabel(month), ...names.map((name) => cell(month, name))]),
      lefts: [0],
    }
    const latest = [...once.months].reverse().find((month) => names.some((name) => rateAt(month, name).rate !== null))
    const last = rows.find((row) => row.month === once.months.at(-1))
    return ok({
      phrase:
        latest === undefined
          ? null
          : `${monthLabel(latest)}: ${names
              .slice(0, SHOWN)
              .map((name) => `${name} ${pctText(rateAt(latest, name).rate)}`)
              .join(' · ')}`,
      viz: { kind: 'lines', labels: once.months.map(monthLabel), series: names.map((name) => ({ name, values: once.months.map((month) => rateAt(month, name).rate) })), unit: '%' },
      compare: '신환 가운데 그 달 말일까지 다시 오지 않은 몫(줄수록 좋아요)',
      table,
      tags: last !== undefined && !last.settled ? ['집계 중'] : [],
    })
  },
  (p) => p.once !== null,
)

// ── 60 원장님별 목표 ──
const c60: ModelFn = (data) => {
  if (data.notes.uisarang) return UIS
  const goals = data.slices.people.goals
  if (goals.rows.length === 0) return note(GOAL_NONE)
  type Bar = { label: string; value: number; goal: number; unit: NumUnit }
  const bars: Bar[] = []
  const lines: (string | number | null)[][] = []
  for (const row of goals.rows) {
    const items: [string, number | null, number | null, NumUnit][] = [
      ['내원', row.goal.visits, row.cur?.visits ?? null, '건'],
      ['신환', row.goal.newPatients, row.cur?.newPatients ?? null, '명'],
      ['매출', row.goal.revenue === null ? null : man(row.goal.revenue), row.cur === null || row.cur.amount === null ? null : man(row.cur.amount), '만원'],
    ]
    for (const [what, goal, cur, unit] of items) {
      if (goal === null || goal <= 0) continue
      const label = `${row.name} ${what}`
      if (cur !== null) bars.push({ label, value: cur, goal, unit })
      lines.push([label, cur === null ? '–' : pctText(pct1(cur, goal)), cnt(goal, unit)])
    }
  }
  if (lines.length === 0) return note(GOAL_NONE)
  if (bars.length === 0) return note(`${monthLabel(goals.month)} 자료를 불러오면 채운 만큼 보여요.`)
  const best = [...bars].sort((a, b) => b.value / b.goal - a.value / a.goal)[0]!
  const fill = pctText(pct1(best.value, best.goal))
  return ok({
    phrase: best.value >= best.goal ? `${best.label} 목표를 넘었어요 (${fill})` : `${best.label} ${fill} 채웠어요`,
    viz: { kind: 'progress', rows: bars },
    compare: `${monthLabel(goals.month)} 목표 대비`,
    table: { head: ['목표', '채움', '목표 값'], rows: lines, lefts: [0] },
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

const c53a: ModelFn = doctorRxCard((view, _p, data) => {
  const base = view.bases[0]
  if (base === undefined) return note("'묶음별 추세'에서 처방 묶음을 만들고 다시 불러오면 보여요.")
  const name = groupName(data, base.key)
  const months = base.interval.visit.month.slice(-6)
  const rateOf30 = (i: number, m: (typeof months)[number]) => pct1(at(m.value.d30, i), at(m.value.counted, i))
  const series = view.doctors.map((doctor, i) => ({ name: doctor, values: months.map((m) => rateOf30(i, m)) }))
  const latest = [...months].reverse().find((m) => view.doctors.some((_d, i) => rateOf30(i, m) !== null))
  return ok({
    phrase:
      latest === undefined
        ? '30일이 다 지난 날이 없어 아직 셀 수 없어요'
        : `${monthLabel(latest.key)}: ${view.doctors
            .slice(0, SHOWN)
            .map((doctor, i) => `${doctor} ${pctText(rateOf30(i, latest))}`)
            .join(' · ')}`,
    viz: { kind: 'lines', labels: months.map((m) => monthLabel(m.key)), series, unit: '%' },
    compare: `${name} 받은 뒤 30일 안에 다시 온 몫이에요(차트 F/U 날 칸은 아직 읽지 못해요).`,
    table: { head: ['달', ...view.doctors], rows: months.map((m) => [monthLabel(m.key), ...view.doctors.map((_d, i) => pctText(rateOf30(i, m)))]), lefts: [0] },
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
    if (found < 0) return note('이 처방으로 만든 신환 재방문 줄이 없어요. 처방 거르기를 끄고 줄을 더하면 다음에 불러올 때 보여요.')
    line = found
  }
  const row = view.fresh.find((item) => item.line === line)
  if (row === undefined) return note('이 줄은 다음에 불러올 때 숫자가 들어가요.')
  const windows = [7, 14, 30] as const
  const rateAt = (w: (typeof windows)[number], i: number) => pct1(at(row[`d${w}`].within.sum, i), at(row[`d${w}`].cohort.sum, i))
  const table: TableModel = {
    head: ['기간', ...view.doctors],
    rows: windows.map((w) => [
      `${w}일 안`,
      ...view.doctors.map((_d, i) => {
        const cohort = at(row[`d${w}`].cohort.sum, i)
        return cohort > 0 ? `${pctText(rateAt(w, i))} (${formatCount(at(row[`d${w}`].within.sum, i))}/${cnt(cohort, '명')})` : '–'
      }),
    ]),
    lefts: [0],
  }
  const shown = view.doctors.map((doctor, i) => ({ doctor, rate: rateAt(30, i) })).filter((item) => item.rate !== null)
  return ok({
    phrase:
      shown.length === 0
        ? '30일이 다 지난 신환이 없어 아직 셀 수 없어요'
        : `30일 재방문: ${shown
            .slice(0, SHOWN)
            .map((item) => `${item.doctor} ${pctText(item.rate)}`)
            .join(' · ')}`,
    viz: { kind: 'custom', key: 'c53b:lines', data: { catalog: p.catalog }, fallback: table },
    compare: line === null ? '모든 신환' : `${lines[line]!.name} 받은 신환`,
    table,
  })
})

const c53c: ModelFn = doctorRxCard((view, _p, data, ctx) => {
  const visits = view.visits.sum
  type Line = { key: string; name: string; counts: readonly number[] }
  let lines: Line[] = view.compare.map((group) => ({ key: `group:${group.key}`, name: groupName(data, group.key), counts: group.counts.sum }))
  if (ctx.rx.kind === 'group') {
    const key = `group:${ctx.rx.key}`
    const picked = lines.find((item) => item.key === key)
    if (picked === undefined) return note(NO_RX)
    lines = [picked, ...lines.filter((item) => item !== picked)]
  } else if (ctx.rx.kind === 'code') {
    const code = ctx.rx.code.toUpperCase()
    const found = view.compare.flatMap((group) => group.codes).find((item) => item.code.toUpperCase() === code)
    if (found === undefined) return note('이 처방은 이 기간 원장님 진료에 없어요.')
    lines = [{ key: `code:${code}`, name: code, counts: found.counts }, ...lines]
  }
  if (lines.length === 0) return note("'묶음별 추세'에서 처방 묶음을 만들고 다시 불러오면 보여요.")
  const rates = lines.map((item) => view.doctors.map((_d, i) => pct1(at(item.counts, i), at(visits, i))))
  const spread = rates.map((values) => {
    const known = values.filter((v): v is number => v !== null)
    return known.length < 2 ? null : trunc1(Math.max(...known) - Math.min(...known))
  })
  const table: TableModel = {
    head: ['묶음', ...view.doctors, '차이'],
    rows: lines.map((item, r) => [item.name, ...rates[r]!.map(pctText), spread[r] === null ? '–' : `${spread[r]!.toFixed(1)}%p`]),
    lefts: [0],
    rowKeys: lines.map((item) => item.key),
  }
  const widest = spread.reduce<number>((best, value, r) => (value !== null && (best < 0 || value > spread[best]!) ? r : best), -1)
  let phrase: string | null = null
  if (widest >= 0) {
    const values = rates[widest]!
    const top = values.reduce<number>((best, v, i) => (v !== null && (best < 0 || v > values[best]!) ? i : best), -1)
    phrase = `${lines[widest]!.name}: ${view.doctors[top]} ${spread[widest]!.toFixed(1)}%p 더 많아요`
  }
  return ok({ phrase, viz: tableViz(table), compare: '원장님 진료 100건 가운데 그 묶음을 처방한 몫', table })
})

const c53d: ModelFn = doctorRxCard((view, p) => {
  const lines = p.doctorRx!.lines.dose
  const table: TableModel = {
    head: ['줄', ...view.doctors],
    rows: view.dose.map((row) => [
      lines[row.line]?.name ?? `줄 ${row.line + 1}`,
      ...view.doctors.map((_d, i) => {
        const q = row.q.sum[i] ?? null
        return q === null ? cnt(at(row.n.sum, i), '건') : truncatedOne(q)
      }),
    ]),
    lefts: [0],
  }
  return ok({
    phrase: view.dose.length === 0 ? '총투여량 줄을 만들면 보여요' : view.hasDose ? `줄 ${view.dose.length}개 · 보는 기간 합계` : '양 자료가 없어 처방 건수로 보여요',
    viz: { kind: 'custom', key: 'c53d:lines', data: { catalog: p.catalog }, fallback: table },
    compare: '만든 줄의 처방 코드 양(투여량 × 일수)을 원장님마다 더해요.',
    table,
  })
})

// ── 55 여러 묶음 치료율 · 54 주차별 치료율 ──
const treated = (group: PeopleInjGroup) => group.sum.total.fresh + group.sum.total.again > 0
/** 주사 · 도수 묶음을 먼저(이름으로), 나머지는 묶음 차례 */
function pickGroups(groups: readonly PeopleInjGroup[], max: number): PeopleInjGroup[] {
  const live = groups.filter(treated)
  const first = ['주사', '도수'].flatMap((word) => live.filter((group) => group.name.includes(word)))
  return [...new Set([...first, ...live])].slice(0, max)
}

const c55: ModelFn = doctorCard(
  (p, data) => {
    const groups = pickGroups(p.inj!, 3)
    if (groups.length === 0) return note("'묶음별 추세'에서 처방 묶음을 만들고 다시 불러오면 보여요.")
    const view = injRates(
      { month: groups[0]!.sum, previous: null, fates: [], fees: null },
      groups.map((group) => ({ name: group.name, month: group.sum })),
      { hospitalName: data.clinic.name, groupName: groups[0]!.name, loadedOn: '', note: '' },
    )
    const table: TableModel = {
      head: ['원장님', ...groups.flatMap((group) => [`${group.name} 신환`, `${group.name} 재진`])],
      rows: view.rows.map((row) => [row.name, ...row.cells.map((cell) => cell.text)]),
      lefts: [0],
    }
    const doctors = view.rows.filter((row) => !row.total).slice(0, SHOWN)
    return ok({
      phrase: `${groups[0]!.name} 재진치료율: ${doctors.map((row) => `${row.name} ${row.cells[1]!.text}`).join(' · ')}`,
      viz: tableViz(table),
      compare: '신환·재진 가운데 그날 그 묶음을 받은 몫(원장님 = 접수할 때 정한 진료의)',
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
  (p, data) => {
    const groups = pickGroups(p.inj!, 2)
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
    if (groups.length === 0 || recent.length === 0) return note("'묶음별 추세'에서 처방 묶음을 만들고 다시 불러오면 보여요.")
    const doctors = byClinic(names.filter(named), data)
    const cols = doctors.flatMap((doctor) => groups.map((group) => ({ doctor, group })))
    const today = data.period.today
    const counting = (week: Week) => week.to >= today
    const label = (week: Week) => `${dayLabel(week.from)}–${dayLabel(week.to)}${counting(week) ? ' (집계 중)' : ''}`
    const table: TableModel = {
      head: ['주', ...cols.map(({ doctor, group }) => `${doctor} ${group.name}율`)],
      rows: recent.map((week) => [label(week), ...cols.map(({ doctor, group }) => injPct(rateOfCell(week.cells.get(`${doctor}\u0000${group.key}`))))]),
      lefts: [0],
    }
    const last = recent.at(-1)!
    const first = cols[0]
    return ok({
      phrase: first === undefined ? null : `${label(last)}: ${first.doctor} ${first.group.name}율 ${injPct(rateOfCell(last.cells.get(`${first.doctor}\u0000${first.group.key}`)))}`,
      viz: tableViz(table),
      compare: '주마다 원장님 내원 가운데 그 묶음을 받은 몫',
      table,
      tags: recent.some(counting) ? ['집계 중'] : [],
    })
  },
  (p) => p.inj !== null,
)

// ── 예약 탭 카드(61~64) ──
type Ready = Extract<People['calendar'], { state: 'ready' }>
const CALENDAR_NOTE = {
  none: '예약 탭에 예약을 넣으면 보여요.',
  reading: '예약을 읽고 있어요.',
  failed: '예약을 읽지 못했어요. 통계 화면을 다시 열어 주세요.',
} as const
function calendarCard(build: (cal: Ready, data: BoardData) => CardModel): ModelFn {
  return (data) => {
    const cal = data.slices.people.calendar
    if (cal.state !== 'ready') return note(CALENDAR_NOTE[cal.state])
    return build(cal, data)
  }
}
const staffName = (cal: Ready, id: string) => cal.staff.find((person) => person.id === id)?.name ?? '시행자'

const c61: ModelFn = calendarCard((cal) => {
  const { rates } = cal
  if (rates.total === 0) return note('이 기간 예약이 없어요.')
  const ids = new Set(cal.staff.map((person) => person.id))
  const listed = cal.staff.map((person) => rates.byStaff.find((row) => row.id === person.id) ?? { id: person.id, label: person.name, total: 0, cancel: 0, moved: 0, noshow: 0 })
  const rows = [...listed, ...rates.byStaff.filter((row) => !ids.has(row.id))]
  const line = (name: string, c: { total: number; cancel: number; moved: number; noshow: number }) => [
    name,
    cnt(c.total, '건'),
    cnt(c.cancel, '건'),
    cnt(c.moved, '건'),
    cnt(c.noshow, '건'),
    ratePct(c.noshow, c.total),
  ]
  const table: TableModel = {
    head: ['시행자', '예약', '취소', '변경', '안 옴', '안 옴률'],
    rows: [...rows.map((row) => line(staffName(cal, row.id), row)), line('합계', rates)],
    lefts: [0],
  }
  return ok({
    num: num(rates.total, '건'),
    phrase: `예약 ${cnt(rates.total, '건')} · 안 옴률 ${ratePct(rates.noshow, rates.total)}`,
    delta: delta(rates.total, cal.prevRates?.total ?? null, '건', false),
    viz: tableViz(table),
    table,
  })
})

const rebookAll = (rows: NonNullable<Ready['rebook']>) => {
  const targets = rows.reduce((sum, row) => sum + row.targets, 0)
  const rebooked = rows.reduce((sum, row) => sum + row.rebooked, 0)
  return targets < 5 ? null : pct1(rebooked, targets)
}
const c62: ModelFn = calendarCard((cal) => {
  if (cal.rebook === null) return note('예약 칸을 읽으면 보여요.')
  const rows = cal.rebook.filter((row) => row.targets > 0)
  if (rows.length === 0) return note('다시 잡을 14일이 지난 예약이 이 기간에 없어요.')
  const all = rebookAll(cal.rebook)
  const prev = cal.prevRebook === null ? null : rebookAll(cal.prevRebook)
  // 시행자 줄 몫도 위 큰 숫자처럼 소수 첫째 자리 버림('50.0%'). 대상이 적어 rebookRates가 몫을 안 낸 줄(pct null)은 –
  const share = (row: (typeof rows)[number]) => (row.pct === null ? null : pct1(row.rebooked, row.targets))
  const bars = rows.filter((row) => share(row) !== null)
  return ok({
    num: all === null ? null : num(all, '%', 1),
    phrase: all === null ? `대상 예약이 적어요 (${cnt(rows.reduce((sum, row) => sum + row.targets, 0), '건')})` : null,
    delta: all === null ? null : delta(all, prev, '%', true),
    viz: bars.length === 0 ? null : { kind: 'hbars', rows: bars.map((row) => ({ label: staffName(cal, row.staffId), value: share(row)!, text: `${truncatedOne(share(row)!)}%`, max: 100 })) },
    compare: '치료 뒤 14일 안에 같은 시행자 예약을 다시 잡은 몫',
    table: {
      head: ['시행자', '대상', '다시 예약', '몫'],
      rows: rows.map((row) => [staffName(cal, row.staffId), cnt(row.targets, '건'), cnt(row.rebooked, '건'), share(row) === null ? '–' : `${truncatedOne(share(row)!)}%`]),
      lefts: [0],
    },
  })
})

const c63: ModelFn = calendarCard((cal, data) => {
  const { months, rows } = cal.trend
  const live = rows
    .map((row) => ({ ...row, sum: row.values.reduce((all, n) => all + n, 0) }))
    .filter((row) => row.sum > 0)
    .sort((a, b) => b.sum - a.sum)
    .slice(0, SERIES_MAX)
  if (live.length === 0) return note('최근 12달 예약이 없어요.')
  const counting = months.at(-1) === monthOf(data.period.today)
  return ok({
    phrase: `${live[0]!.name} 예약이 가장 많아요`,
    viz: { kind: 'lines', labels: months.map(monthLabel), series: live.map((row) => ({ name: row.name, values: row.values })), unit: '건' },
    table: { head: ['달', ...live.map((row) => row.name)], rows: months.map((month, i) => [monthLabel(month), ...live.map((row) => cnt(row.values[i]!, '건'))]), lefts: [0] },
    tags: counting ? ['집계 중'] : [],
  })
})

const c64: ModelFn = calendarCard((cal) => {
  const occ = cal.occupancy
  if (occ === null) return note('예약 칸을 읽으면 보여요.')
  if (occ.booked === 0) return note('최근 8주 예약이 없어요.')
  const days = occ.weekdays.map((w) => WEEKDAY[w - 1]!)
  let low: { r: number; c: number; v: number } | null = null
  occ.cells.forEach((line, r) => line.forEach((v, c) => (v !== null && (low === null || v < low.v) ? (low = { r, c, v }) : undefined)))
  const found = low as { r: number; c: number; v: number } | null
  return ok({
    phrase: found === null ? null : `${days[found.r]}요일 ${occ.hours[found.c]}시가 가장 비어요`,
    viz: { kind: 'heat', rows: days, cols: occ.hours.map(String), cells: occ.cells, unit: '%' },
    compare: '기간 끝 앞 8주 · 예약 칸이 찬 정도(진할수록 꽉 참)',
    table: { head: ['요일', ...occ.hours.map((h) => `${h}시`)], rows: days.map((day, r) => [day, ...occ.cells[r]!]), lefts: [0] },
  })
})

// ── 시행자 매출(65) · 인센티브 실적(66) · 물리치료사 1시간당(67) ──
function staffCard(build: (rows: NonNullable<People['staff']>, data: BoardData) => CardModel): ModelFn {
  return (data) => {
    if (data.notes.uisarang) return UIS
    const rows = data.slices.people.staff
    if (rows === null) return NOT_LOADED
    if (rows.length === 0) return note('예약 탭에서 시행자를 고른 예약이 이 기간에 없어요.')
    return build(rows, data)
  }
}

const c65: ModelFn = staffCard((rows) => {
  const known = rows.filter((row) => row.amount !== null)
  if (known.length === 0) return HELPER_OLD
  const sum = known.reduce((all, row) => all + row.amount!, 0)
  return ok({
    phrase: `합계 ${manText(sum)}`,
    viz: { kind: 'hbars', rows: known.map((row) => ({ label: row.name, value: row.amount!, text: manText(row.amount!) })) },
    compare: '시행자가 맡은 예약 환자(그날 온)의 그날 진료비 합',
    table: { head: ['시행자', '맡은 내원', '담당 매출'], rows: known.map((row) => [row.name, cnt(row.n, '건'), manText(row.amount!)]), lefts: [0] },
  })
})

const c66: ModelFn = staffCard((rows, data) => {
  const keyOf = (word: string) => data.clinic.groups.find((group) => group.name.includes(word))?.key ?? null
  const dosu = keyOf('도수')
  const shock = keyOf('충격')
  const count = (row: (typeof rows)[number], key: string | null) => (key === null ? '–' : cnt(row.groups[key] ?? 0, '건'))
  const table: TableModel = {
    head: ['시행자', '도수 건수', '충격파 건수', '담당 매출', '지난달'],
    rows: rows.map((row) => [
      row.name,
      count(row, dosu),
      count(row, shock),
      row.amount === null ? '–' : manText(row.amount),
      row.prevAmount === null ? '–' : manText(row.prevAmount),
    ]),
    lefts: [0],
  }
  return ok({
    phrase: '직원 탭에 손으로 적던 실적을 표 복사로 붙여 넣어요',
    viz: tableViz(table),
    compare: dosu === null || shock === null ? "'도수' · '충격파' 이름이 든 처방 묶음이 있어야 건수가 채워져요." : null,
    table,
  })
})

const c67: ModelFn = (data) => {
  if (data.notes.uisarang) return UIS
  const p = data.slices.people
  const { count, minutes } = p.pt
  if (count === null) return p.doctors === null && p.docs === null ? NOT_LOADED : note(NO_SUNAP_GROUPS)
  if (minutes === null || minutes <= 0) return note('근무표에 물리치료사 근무를 넣으면 보여요.')
  const hours = minutes / 60
  const value = trunc1(count / hours)
  return ok({
    num: num(value, '건', 1),
    compare: `물리치료 ${cnt(count, '건')} ÷ 근무 ${formatCount(Math.trunc(hours))}시간`,
    table: { head: ['물리치료', '근무 시간', '1시간당'], rows: [[cnt(count, '건'), `${formatCount(Math.trunc(hours))}시간`, `${value.toFixed(1)}건`]], lefts: [] },
  })
}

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
  c62,
  c67,
  c65,
  c61,
  c63,
  c64,
  c66,
}

