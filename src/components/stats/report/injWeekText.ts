import { formatCount } from '@/components/charts/format'
import { formatWon } from '@/components/revenue/money'
import type { InjCell, InjWeekMonth, InjWeekPage, InjWeekSpan } from '@/types/injWeek'

// 주차별 주사치료 현황 종이의 글자·계산 보기 (spec inj-week REQ-8403 AC-8403.1~AC-8403.8, design.md §5, 시안 paper()).
// React 없는 순수 함수: Worker가 센 한 장(InjWeekPage) → 종이에 그릴 글자·숫자. 화면(InjWeekPaper)은 글자를 그대로 놓고 대비 방향에 색만 입힌다.
// 금액은 원 미만 버림(N,NNN원), 주사율·하루 재진·대비는 소수 한 자리(시안 toFixed), 몫은 반올림 %.
// 원장님 전월 대비는 앞 달의 같은 이름 줄과 견준다(시안은 순번). 나눌 수가 0이면 그 값과 대비는 '–'.

/** 그 주 신환(또는 재진)이 이보다 적으면 그 주사율은 흐리고 전주 대비를 뺀다(AC-8403.4) */
export const INJ_THIN = 10
/** 요약 칸 대비 글 앞에 붙는 말(색 밖). 대비 글은 InjKpi.delta */
export const INJ_KPI_LEAD = '전월 대비 '

export type InjDir = 'up' | 'down' | 'same' | null
/** 대비 글. dir null = 견줄 수 없음('–' 등, 색 없음) */
export type InjDelta = { text: string; dir: InjDir }
export type InjKpi = { label: string; value: string; delta: InjDelta }
/** 표 칸 하나. lead는 색 밖 앞 글('전월 '), dir은 text에 입힐 색, rate = 주차 줄 주사율 칸(굵게), thin = 흐린 주사율 */
export type InjTd = { text: string; dir?: InjDir; lead?: string; rate?: true; thin?: true }
/** 주차 줄·총합 줄은 칸 12개, 불러오지 않은 주차는 머리 칸 + 한 칸 글 */
export type InjRow = { kind: 'week' | 'total'; cells: InjTd[] } | { kind: 'wait'; label: string; text: string }
export type InjRoom = { name: string; title: string; summary: string; columns: readonly string[]; rows: InjRow[] }
/** 총평 한 줄: 글 조각과 대비 조각(색) */
export type InjLine = (string | InjDelta)[]
export type InjSide = { title: string; columns: readonly string[]; rows: InjTd[][]; foot: string }
/** series = 원장님마다(doctors 차례) 주차별 값, null = 점 없음. ticks = 0 · 가운데 · 위 */
export type InjChart = { name: string; series: (number | null)[][]; ticks: [string, string, string]; top: number; weeks: string[] }
export type InjPaperView = {
  title: string
  sub: string
  right: [string, string]
  kpis: InjKpi[]
  rooms: InjRoom[]
  review: { title: string; lines: InjLine[]; mine: string | null }
  side: InjSide | null
  doctors: string[] // 그래프 범례(원장님 색 cat-1~ 차례)
  charts: InjChart[]
  foot: string
}
export type InjPaperContext = { hospitalName: string; groupName: string; loadedOn: string; note: string }

const DASH = '–'
const NONE: InjDelta = { text: DASH, dir: null }
const WAIT = '아직 불러오지 않았어요'
const ROOM_COLUMNS = ['구분', '진료일수', '신환', '신환 주사', '신환주사율', '신환 전주 대비', '재진', '재진 주사', '재진주사율', '재진 전주 대비', '총 진료비', '일평균 진료비'] as const
const SIDE_COLUMNS = ['원장님', '신환(몫)', '재진(몫)', '하루 재진', '1회 진료비', '진료비(몫)', '일평균 진료비 전월 대비'] as const
const SIDE_FOOT = "신환이 다시 오는지는 [원장님별] 탭 '원장님별 진료 › 신환 재방문'에서 봐요."
const RATE_TICKS: [string, string, string] = ['0%', '50%', '100%']
const MONEY_HEADROOM = 1.15
const WON_PER_MAN = 10_000

// ── 숫자 → 글자 ──────────────────────────────────────────

/** 주사율(%) — 분모 0이면 null. 정수 곱을 먼저 해 75·80 같은 값이 딱 떨어지게 */
const rate = (part: number, whole: number) => (whole > 0 ? (part * 100) / whole : null)
const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : null)
const pct = (v: number | null) => (v === null ? DASH : `${v.toFixed(1)}%`)
const won = (v: number | null) => (v === null ? DASH : formatWon(Math.floor(v)))
const count = (v: number | null) => (v === null ? DASH : `${v.toFixed(1)}건`)
/** 몫: 반올림 %, 전체가 0이면 – */
const share = (part: number, whole: number) => (whole > 0 ? `${Math.round((part * 100) / whole)}%` : DASH)
/** 만 원 눈금: 만 원 반올림, 0이면 '0' */
function man(v: number): string {
  const n = Math.round(v / WON_PER_MAN)
  return n === 0 ? '0' : `${formatCount(n)}만`
}

// 주사율 차이(%p). paren = 괄호로 감쌈(표·요약 칸), 총평 견주기 줄은 괄호 없이
function pp(now: number | null, before: number | null, paren = true): InjDelta {
  if (now === null || before === null) return NONE
  const d = now - before
  const size = Math.abs(d).toFixed(1)
  const wrap = (s: string) => (paren ? `(${s})` : s)
  if (size === '0.0') return { text: wrap('＝ 0.0%p'), dir: 'same' }
  return { text: wrap(`${d > 0 ? '▲' : '▼'} ${size}%p`), dir: d > 0 ? 'up' : 'down' }
}
// 늘고 준 것(시안 delta·rel): 0 이상이면 ▲
function step(d: number, unit: string): InjDelta {
  const up = d >= 0
  return { text: `${up ? '▲' : '▼'} ${Math.abs(d).toFixed(1)}${unit}`, dir: up ? 'up' : 'down' }
}
/** 차이(건) */
const diff = (now: number | null, before: number | null, unit: string) => (now === null || before === null ? NONE : step(now - before, unit))
/** 늘어난 몫(%) — 앞 값이 없거나 0이면 – */
const rel = (now: number | null, before: number | null) => (now === null || !before ? NONE : step(((now - before) / before) * 100, '%'))

// ── 날짜 → 글자 ──────────────────────────────────────────

const monthNo = (ymd: string) => Number(ymd.slice(5, 7))
const dayNo = (ymd: string) => Number(ymd.slice(8, 10))
const dotted = (ymd: string) => ymd.replaceAll('-', '.')
const weekLabel = (span: InjWeekSpan, k: number) => `${k + 1}주차 (${monthNo(span.from)}/${dayNo(span.from)}~${monthNo(span.to)}/${dayNo(span.to)})`

// ── 칸 셈 ────────────────────────────────────────────────

const freshRate = (c: InjCell) => rate(c.freshInj, c.fresh)
const againRate = (c: InjCell) => rate(c.againInj, c.again)
const perDay = (c: InjCell) => ratio(c.again, c.days) // 하루 재진
const daily = (c: InjCell) => ratio(c.amount, c.days) // 일평균 진료비
const perVisit = (c: InjCell) => ratio(c.amount, c.fresh + c.again) // 1회 진료비

type Doctor = InjWeekMonth['doctors'][number]
const sameName = (prev: InjWeekMonth | null, name: string) => prev?.doctors.find((d) => d.name === name) ?? null
/** 불러온 주차의 칸(불러오지 않았으면 null) */
const loadedCell = (month: InjWeekMonth, doc: Doctor, k: number) => (month.weeks[k]?.loaded ? (doc.weeks[k] ?? null) : null)

// ── 종이 한 장 ──────────────────────────────────────────

export function lineText(line: InjLine): string {
  return line.map((part) => (typeof part === 'string' ? part : part.text)).join('')
}

export function injPaper(page: InjWeekPage, ctx: InjPaperContext): InjPaperView {
  const m = page.month
  const prev = page.previous
  const M = monthNo(`${m.month}-01`)
  const partial = m.to < m.last
  const upTo = dayNo(m.to)
  const n = m.doctors.length

  return {
    title: `${m.month.slice(0, 4)}년 ${M}월 주차별 주사치료 현황`,
    sub: `${ctx.hospitalName} · ${dotted(`${m.month}-01`)} ~ ${dotted(m.last)}${partial ? ` (${upTo}일까지)` : ''} · 원장님 ${n}명${n > 1 ? ' 통합' : ''} · 주사 묶음: ${ctx.groupName}`,
    right: ['통계 보고서 · 비트 숫자로 저절로 계산', `${ctx.loadedOn} 불러옴`],
    kpis: kpis(m.total, prev?.total ?? null, partial ? upTo : null),
    rooms: m.doctors.map((doc) => room(m, doc, sameName(prev, doc.name), M)),
    review: review(m, prev, M, partial ? upTo : null, ctx.note),
    side: n < 2 ? null : side(m, prev, M),
    doctors: m.doctors.map((d) => d.name),
    charts: charts(m),
    foot: `계산: 원장님 = 접수할 때 정한 진료의 · 주차 = 그 달 안 일~토 · 신환 = 비트 신환 표시가 있는 환자·날, 재진 = 그 밖의 환자·날(하루에 여러 번 접수해도 1건) · 주사 = 그날 '${ctx.groupName}' 묶음 처방을 받음 · 진료일수 = 그 원장님이 환자를 본 날 · 진료비 = 비트 총진료비(수납한 날·수납 진료의, '원장님별 환자·매출'과 같음) · 일평균 = 총 진료비 ÷ 진료일수 · 1회 진료비 = 총 진료비 ÷ (신환+재진) · 회색 주사율 = 그 주 건수가 ${INJ_THIN}건보다 적어 흔들림이 커요(전주 대비도 빼요)`,
  }
}

// 요약 칸 여섯(AC-8403.2). upTo = 덜 불러온 달의 끝 날(총 진료비는 견주지 않음)
function kpis(h: InjCell, ph: InjCell | null, upTo: number | null): InjKpi[] {
  const before = <T>(pick: (c: InjCell) => T) => (ph === null ? null : pick(ph))
  return [
    { label: '병원 신환주사율', value: pct(freshRate(h)), delta: pp(freshRate(h), before(freshRate)) },
    { label: '병원 재진주사율', value: pct(againRate(h)), delta: pp(againRate(h), before(againRate)) },
    { label: '하루 재진', value: count(perDay(h)), delta: diff(perDay(h), before(perDay), '건') },
    { label: '일평균 진료비', value: won(daily(h)), delta: rel(daily(h), before(daily)) },
    { label: '1회 진료비', value: won(perVisit(h)), delta: rel(perVisit(h), before(perVisit)) },
    {
      label: '병원 총 진료비',
      value: won(h.amount),
      delta: upTo !== null ? { text: `${DASH} (${upTo}일까지라 견주지 않아요)`, dir: null } : rel(h.amount, before((c) => c.amount)),
    },
  ]
}

// 원장님 표(AC-8403.3·8403.4). 전주 대비는 흐리지 않은 가장 가까운 앞 주와 견준다
function room(m: InjWeekMonth, doc: Doctor, before: Doctor | null, M: number): InjRoom {
  let lastFresh: number | null = null
  let lastAgain: number | null = null
  const rows: InjRow[] = m.weeks.map((span, k) => {
    const label = weekLabel(span, k)
    const cell = loadedCell(m, doc, k)
    if (cell === null) return { kind: 'wait', label, text: WAIT }
    const fresh = freshRate(cell)
    const again = againRate(cell)
    const freshThin = cell.fresh < INJ_THIN
    const againThin = cell.again < INJ_THIN
    const freshDelta = freshThin ? NONE : pp(fresh, lastFresh)
    const againDelta = againThin ? NONE : pp(again, lastAgain)
    if (!freshThin) lastFresh = fresh
    if (!againThin) lastAgain = again
    const rateTd = (v: number | null, thin: boolean): InjTd => (thin ? { text: pct(v), rate: true, thin: true } : { text: pct(v), rate: true })
    return {
      kind: 'week',
      cells: [
        { text: label },
        { text: formatCount(cell.days) },
        { text: formatCount(cell.fresh) },
        { text: formatCount(cell.freshInj) },
        rateTd(fresh, freshThin),
        { ...freshDelta },
        { text: formatCount(cell.again) },
        { text: formatCount(cell.againInj) },
        rateTd(again, againThin),
        { ...againDelta },
        { text: won(cell.amount) },
        { text: won(daily(cell)) },
      ],
    }
  })
  const t = doc.total
  // 총합 줄 전월: 앞 달 같은 이름 줄과 견줌, 견줄 수 없으면 '–' 하나
  const lastMonth = (now: number | null, then: number | null): InjTd => {
    const d = pp(now, then)
    return d.dir === null ? { ...NONE } : { lead: '전월 ', ...d }
  }
  rows.push({
    kind: 'total',
    cells: [
      { text: '총합' },
      { text: formatCount(t.days) },
      { text: formatCount(t.fresh) },
      { text: formatCount(t.freshInj) },
      { text: pct(freshRate(t)) },
      lastMonth(freshRate(t), before && freshRate(before.total)),
      { text: formatCount(t.again) },
      { text: formatCount(t.againInj) },
      { text: pct(againRate(t)) },
      lastMonth(againRate(t), before && againRate(before.total)),
      { text: won(t.amount) },
      { text: won(daily(t)) },
    ],
  })
  return {
    name: doc.name,
    title: `${doc.name} · ${M}월 주차별 주사치료 현황`,
    summary: `하루 재진 ${count(perDay(t))} · 1회 진료비 ${won(perVisit(t))}`,
    columns: ROOM_COLUMNS,
    rows,
  }
}

// 이달의 총평(AC-8403.5): ① 병원 ② 진료비 가장 많은 원장님 기준 견주기 ③ 덜 불러온 달 + 직접 쓴 말(따로)
function review(m: InjWeekMonth, prev: InjWeekMonth | null, M: number, upTo: number | null, note: string): InjPaperView['review'] {
  const h = m.total
  const ph = prev?.total ?? null
  const lines: InjLine[] = [
    [
      `병원: 신환주사율 ${pct(freshRate(h))} `,
      pp(freshRate(h), ph && freshRate(ph)),
      ` · 재진주사율 ${pct(againRate(h))} `,
      pp(againRate(h), ph && againRate(ph)),
      ` · 하루 재진 ${count(perDay(h))} `,
      diff(perDay(h), ph && perDay(ph), '건'),
      ' · 일평균 진료비 ',
      rel(daily(h), ph && daily(ph)),
    ],
  ]
  if (m.doctors.length > 1) {
    // 같으면 줄 차례가 앞인 분
    const lead = m.doctors.reduce((best, d) => (d.total.amount > best.total.amount ? d : best), m.doctors[0])
    for (const x of m.doctors) {
      if (x === lead) continue
      lines.push([
        `${lead.name}(진료비 가장 많음) 기준 ${x.name}: 신환주사율 `,
        pp(freshRate(x.total), freshRate(lead.total), false),
        ' · 재진주사율 ',
        pp(againRate(x.total), againRate(lead.total), false),
        ` · 진료비 ${share(x.total.amount, lead.total.amount)}`,
      ])
    }
  }
  if (upTo !== null) lines.push([`${M}월은 ${upTo}일까지 불러온 숫자예요.`])
  const mine = note.trim()
  return { title: `이달의 총평 · ${M}월`, lines, mine: mine ? `직접 쓴 말: ${mine}` : null }
}

// 원장님 나란히(AC-8403.6, 둘 이상일 때만)
function side(m: InjWeekMonth, prev: InjWeekMonth | null, M: number): InjSide {
  const h = m.total
  return {
    title: `원장님 나란히 · ${M}월`,
    columns: SIDE_COLUMNS,
    rows: m.doctors.map((doc) => {
      const t = doc.total
      const before = sameName(prev, doc.name)
      return [
        { text: doc.name },
        { text: `${formatCount(t.fresh)} (${share(t.fresh, h.fresh)})` },
        { text: `${formatCount(t.again)} (${share(t.again, h.again)})` },
        { text: count(perDay(t)) },
        { text: won(perVisit(t)) },
        { text: share(t.amount, h.amount) },
        { ...rel(daily(t), before && daily(before.total)) },
      ]
    }),
    foot: SIDE_FOOT,
  }
}

// 그래프 넷(AC-8403.7). 불러오지 않은 주차·나눌 수 0인 주는 점이 없다(null)
function charts(m: InjWeekMonth): InjChart[] {
  const weeks = m.weeks.map((_, k) => `${k + 1}주`)
  const series = (pick: (c: InjCell) => number | null) => m.doctors.map((doc) => m.weeks.map((_, k) => {
    const cell = loadedCell(m, doc, k)
    return cell === null ? null : pick(cell)
  }))
  const rateChart = (name: string, pick: (c: InjCell) => number | null): InjChart => ({ name, series: series(pick), ticks: RATE_TICKS, top: 100, weeks })
  const moneyChart = (name: string, pick: (c: InjCell) => number | null): InjChart => {
    const values = series(pick)
    const max = Math.max(0, ...values.flat().filter((v): v is number => v !== null))
    // 금액이 모두 0이면 그리는 쪽이 0으로 나누지 않게 위를 1로 둔다(눈금은 모두 '0')
    const top = max > 0 ? max * MONEY_HEADROOM : 1
    return { name, series: values, ticks: [man(0), man(top / 2), man(top)], top, weeks }
  }
  return [
    rateChart('신환주사율 추이', freshRate),
    rateChart('재진주사율 추이', againRate),
    moneyChart('일평균 진료비 추이', (c) => (c.days > 0 ? Math.floor(c.amount / c.days) : null)),
    moneyChart('주차별 총 진료비', (c) => c.amount),
  ]
}
