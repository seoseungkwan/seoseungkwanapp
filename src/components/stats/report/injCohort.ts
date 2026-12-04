import { formatCount } from '@/components/charts/format'
import { addMonths, monthRange } from '@/lib/analytics/dates'
import type { InjCohort, InjCohortCell, InjWeekPage } from '@/types/injWeek'
import { injBandRight, injColorOf, injPct, type InjBand, type InjPaperContext } from './injWeekText'

// 신환 따라가기 보기 (spec treat-cohort REQ-2574, design.md §6 'injCohort.ts', 시안 docs/mockups/treat-rate mock3 5쪽 아래).
// React 없는 순수 함수: 그 달 장(InjWeekPage)의 cohort(Worker가 센 원장님마다 + 병원 전체 칸) → 표 하나에 그릴 글자·막대 폭.
// 따라가는 기간은 그 달 1일 ~ 다음 달 말일(last). last는 cohort.last, cohort가 없으면 dates.ts로 다음 달 말일을 셈한다.
// 집계 중(cohort.to < cohort.last)이면 기간 글 뒤에 '({m}월 {d}일까지)'(m·d = to의 달·날) — cohort가 없으면 붙이지 않는다.
// 줄은 그 달 원장님 줄(1장 원장님 표) 차례 — 같은 이름이 둘이면(진료의 코드 둘 · 이름표 하나) 처음 나온 자리에 한 줄만.
// 나누는 값: 1명 평균 = visits(또는 grpVisits) ÷ fresh, 다시 온 율·전환율 = back(또는 grpFresh) ÷ fresh,
// 평균 F/U 주기 = span ÷ (visits − fresh)일. 나눌 수가 0이면 '–'. 평균·%는 소수 한 자리(injPct와 같은 꼴), 수는 천 단위 쉼표.
// cohort가 없는 장(이 기능 전 저장본)은 줄 없이 '아직 없어요' 상자 글(missing).

/** 표 칸 하나. sub = 전환율 칸 둘째 줄, bar = 막대 폭 0~1 */
export type InjCohortTd = { text: string; sub?: string; bar?: number }
/** 줄 하나. cells = 원장님 칸을 뺀 여덟 칸 차례 */
export type InjCohortRow = { name: string; color: number; total: boolean; cells: InjCohortTd[] }
export type InjCohortView = {
  /** 따로 한 장일 때의 머리 띠(AC-2574.1) */
  band: InjBand
  title: '신환 따라가기'
  /** 절 제목 아래 작은 글(AC-2574.2) */
  sub: string
  /** 칸 이름 아홉(AC-2574.2) */
  columns: string[]
  /** 원장님 줄들 + 마지막 병원 전체(AC-2574.3). missing이면 [] */
  rows: InjCohortRow[]
  /** 집계 중 한 줄(AC-2574.5). missing이면 null */
  partial: string | null
  /** 표 아래 글(AC-2574.5, 계산 줄 없음) */
  note: string
  /** cohort 없는 장(AC-2574.6) */
  missing: { title: string; text: string } | null
}

const TITLE = '신환 따라가기'
const HOSPITAL = '병원 전체'
const DASH = '–'
const MISSING_TITLE = '이 달은 신환 따라가기 숫자가 아직 없어요'
const MISSING_TEXT: Record<'admin' | 'clinic', string> = {
  admin: '그 병원 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 저장돼요.',
  clinic: '비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 저장돼요.',
}
const ZERO: InjCohortCell = { fresh: 0, back: 0, visits: 0, grpVisits: 0, grpFresh: 0, grpFirst: 0, span: 0 }

const monthNo = (ymd: string) => Number(ymd.slice(5, 7))
const dayNo = (ymd: string) => Number(ymd.slice(8, 10))
const dotted = (ymd: string) => ymd.replaceAll('-', '.')
/** '{m}월 {d}일' */
const monthDay = (ymd: string) => `${monthNo(ymd)}월 ${dayNo(ymd)}일`

const columns = (g: string): string[] => [
  '원장님',
  '신환',
  '다시 온 신환',
  '총 내원',
  '1명 평균',
  `'${g}' 받은 내원`,
  '1명 평균',
  `'${g}' 전환율`,
  '평균 F/U 주기',
]
const note = (M: number, last: string, g: string) =>
  `신환 = ${M}월에 비트 신환 표시로 처음 온 환자(한 사람은 한 번), 원장님 = 그 첫날의 원장님 · 총 내원 = 첫날부터 ${monthDay(last)}까지 온 날(하루 여러 번 접수해도 1번, 첫날 포함) · '${g}' 받은 내원 = 그중 '${g}' 묶음 처방을 받은 날 · '${g}' 전환율 = 그 기간에 '${g}' 묶음을 한 번이라도 받은 신환 ÷ 신환(첫날 = 첫날 받음, 나중 = 첫날엔 안 받고 나중에 받음) · 평균 F/U 주기 = 다시 온 날 사이 날수의 평균`

/** 평균 글(소수 한 자리 + 단위). 나눌 수가 0 이하면 '–' */
const mean = (part: number, whole: number, unit: string) => (whole > 0 ? `${(part / whole).toFixed(1)}${unit}` : DASH)
/** '{n}명 ({율})' — 신환 0이면 괄호 없이. 율은 정수 곱 먼저(1장과 같은 셈) */
const people = (part: number, fresh: number) => (fresh > 0 ? `${formatCount(part)}명 (${injPct((part * 100) / fresh)})` : `${formatCount(part)}명`)

/** 칸 여덟(AC-2574.4) */
function cellsOf(c: InjCohortCell): InjCohortTd[] {
  const turn: InjCohortTd =
    c.fresh > 0
      ? {
          text: people(c.grpFresh, c.fresh),
          sub: `첫날 ${formatCount(c.grpFirst)} · 나중 ${formatCount(c.grpFresh - c.grpFirst)}`,
          bar: c.grpFresh / c.fresh,
        }
      : { text: people(c.grpFresh, c.fresh) }
  return [
    { text: `${formatCount(c.fresh)}명` },
    { text: people(c.back, c.fresh) },
    { text: `${formatCount(c.visits)}번` },
    { text: mean(c.visits, c.fresh, '번') },
    { text: `${formatCount(c.grpVisits)}번` },
    { text: mean(c.grpVisits, c.fresh, '번') },
    turn,
    { text: mean(c.span, c.visits - c.fresh, '일') },
  ]
}

/** 줄(AC-2574.3): 그 달 원장님 줄 차례(같은 이름은 처음 한 번) + 병원 전체 */
function rowsOf(page: InjWeekPage, cohort: InjCohort): InjCohortRow[] {
  const m = page.month
  const names = [...new Set(m.doctors.map((d) => d.name))]
  const doctorRows = names.map(
    (name): InjCohortRow => ({
      name,
      color: injColorOf(m, name),
      total: false,
      cells: cellsOf(cohort.doctors.find((d) => d.name === name)?.cell ?? ZERO),
    }),
  )
  return [...doctorRows, { name: HOSPITAL, color: doctorRows.length, total: true, cells: cellsOf(cohort.total) }]
}

export function injCohort(page: InjWeekPage, ctx: InjPaperContext, who: 'admin' | 'clinic'): InjCohortView {
  const m = page.month
  const M = monthNo(`${m.month}-01`)
  const g = ctx.groupName
  const cohort = page.cohort
  // 다음 달 말일(AC-2574.1·2·5의 {N}월 {last}일)
  const last = cohort?.last ?? monthRange(addMonths(m.month, 1)).to
  const N = monthNo(last)
  // 집계 중이면 센 끝 날(to), 아니면 null
  const upTo = cohort !== undefined && cohort.to < cohort.last ? cohort.to : null
  const range = `${dotted(`${m.month}-01`)} ~ ${dotted(last)}${upTo === null ? '' : ` (${monthDay(upTo)}까지)`}`

  return {
    band: {
      title: `${m.month.slice(0, 4)}년 ${M}월 ${TITLE}`,
      chips: [ctx.hospitalName, range, `원장님 ${m.doctors.length}명`, `치료 묶음: ${g}`],
      right: injBandRight(ctx),
    },
    title: TITLE,
    sub: `${M}월 신환이 ${monthDay(last)}까지 몇 번 왔고, 그중 '${g}' 묶음은 몇 번인지`,
    columns: columns(g),
    rows: cohort === undefined ? [] : rowsOf(page, cohort),
    partial: upTo === null ? null : `${monthDay(upTo)}까지 센 숫자예요. ${N}월이 끝나면 굳어요.`,
    note: note(M, last, g),
    missing: cohort === undefined ? { title: MISSING_TITLE, text: MISSING_TEXT[who] } : null,
  }
}
