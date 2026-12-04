import { formatCount } from '@/components/charts/format'
import { addMonths, monthRange } from '@/lib/analytics/dates'
import type { InjCohort, InjCohortCell, InjWeekPage } from '@/types/injWeek'
import { injBandRight, injColorOf, injPct, injViewChip, type InjBand, type InjPaperContext } from './injWeekText'

// 신환 따라가기 보기 (spec treat-cohort REQ-2574 · cohort-revisit REQ-2584 · cohort-repeat REQ-2594, 시안 docs/mockups/treat-rate mock3 5쪽 아래 · mock4 칸 · mock5 작은 표).
// React 없는 순수 함수: 그 달 장(InjWeekPage)의 cohort(Worker가 센 원장님마다 + 병원 전체 칸) → 큰 표와 그 아래 작은 표에 그릴 글자·막대 폭.
// 따라가는 기간은 그 달 1일 ~ 다음 달 말일(last). last는 cohort.last, cohort가 없으면 dates.ts로 다음 달 말일을 셈한다.
// 집계 중(cohort.to < cohort.last)이면 기간 글 뒤에 '({m}월 {d}일까지)'(m·d = to의 달·날) — cohort가 없으면 붙이지 않는다.
// 줄은 그 달 원장님 줄(1장 원장님 표) 차례 — 같은 이름이 둘이면(진료의 코드 둘 · 이름표 하나) 처음 나온 자리에 한 줄만.
// 나누는 값: 첫날·다시 온 율·전환율 = grpFirst(또는 back · grpFresh) ÷ fresh, 재진 중 율 = (grpVisits − grpFirst) ÷ (visits − fresh),
// 평균 재진 간격 = span ÷ (visits − fresh)일. 나눌 수가 0이면 '–'. 평균·%는 소수 한 자리(injPct와 같은 꼴), 수는 천 단위 쉼표.
// 작은 표(repeat, 첫날 묶음 신환만): 다시 받은 율 = firstBack ÷ grpFirst, 1명 평균 = firstRepeat ÷ firstBack번, 다음 묶음까지 = firstGap ÷ firstBack일.
// cohort가 없는 장(이 기능 전 저장본)은 줄 없이 '아직 없어요' 상자 글(missing), 작은 표는 null. 칸에 firstBack이 없으면(cohort-repeat 전 저장본) 작은 표만 missing 한 줄.
// 원장님 한 분만 보기(spec doctor-pick AC-2723.2): ctx.only = X면 두 표 모두 원장님 줄은 X 하나(첫째 색 0 — cohort에 X 칸이 없으면 0),
// '병원 전체' 줄은 둘째 색(1)이고 병원 모든 신환 그대로, 머리 띠 셋째 꼬리표 '{X}만 보기'
// 원장님 한 분 빼고 보기(spec doctor-skip AC-2732.2): ctx.skip = X면 두 표 모두 원장님 줄은 이름이 X가 아닌 줄(그 달 차례, 색 = X를 뺀 그 달 차례 — 첫째 색부터),
// '병원 전체' 줄은 병원 모든 신환 그대로 · 색 = 나머지 줄 수, 머리 띠 셋째 꼬리표 '{X} 빼고 보기'
// 원장님 체크 칸(spec doctor-check AC-2742.4): ctx.skip은 뺀 이름 목록 — 그 이름 줄을 모두 뺀다(규칙은 위와 같음), 꼬리표 '{뺀 이름들} 빼고 보기'

/** 표 칸 하나. sub = 전환율 칸 둘째 줄, bar = 막대 폭 0~1 */
export type InjCohortTd = { text: string; sub?: string; bar?: number }
/** 줄 하나. cells = 원장님 칸을 뺀 칸 차례(큰 표 일곱 · 작은 표 다섯) */
export type InjCohortRow = { name: string; color: number; total: boolean; cells: InjCohortTd[] }
export type InjCohortView = {
  /** 따로 한 장일 때의 머리 띠(AC-2574.1) */
  band: InjBand
  title: '신환 따라가기'
  /** 절 제목 아래 작은 글(AC-2574.2) */
  sub: string
  /** 칸 이름 여덟(AC-2594.1) */
  columns: string[]
  /** 원장님 줄들 + 마지막 병원 전체(AC-2574.3). missing이면 [] */
  rows: InjCohortRow[]
  /** 집계 중 한 줄(AC-2574.5). missing이면 null */
  partial: string | null
  /** 표 아래 글(AC-2574.5, 계산 줄 없음) */
  note: string
  /** cohort 없는 장(AC-2574.6) */
  missing: { title: string; text: string } | null
  /** 작은 표(AC-2594.3). cohort가 없는 장이면 null */
  repeat: InjCohortRepeat | null
}
/** 작은 표 '첫날 묶음 받은 신환 — 다시 묶음 하러 왔나'(cohort-repeat AC-2594.3~2594.5). rows의 cells = 원장님 칸을 뺀 다섯 칸 */
export type InjCohortRepeat = { title: string; columns: string[]; rows: InjCohortRow[]; note: string; missing: string | null }

const TITLE = '신환 따라가기'
const HOSPITAL = '병원 전체'
const DASH = '–'
const MISSING_TITLE = '이 달은 신환 따라가기 숫자가 아직 없어요'
const MISSING_TEXT: Record<'admin' | 'clinic', string> = {
  admin: '그 병원 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 저장돼요.',
  clinic: '비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 저장돼요.',
}
const REPEAT_MISSING = '이 표는 숫자가 아직 없어요. '
const ZERO: InjCohortCell = { fresh: 0, back: 0, visits: 0, grpVisits: 0, grpFresh: 0, grpFirst: 0, span: 0, grpSpan: 0, firstBack: 0, firstRepeat: 0, firstGap: 0 }

const monthNo = (ymd: string) => Number(ymd.slice(5, 7))
const dayNo = (ymd: string) => Number(ymd.slice(8, 10))
const dotted = (ymd: string) => ymd.replaceAll('-', '.')
/** '{m}월 {d}일' */
const monthDay = (ymd: string) => `${monthNo(ymd)}월 ${dayNo(ymd)}일`

// 칸 이름 여덟(cohort-repeat AC-2594.1, 시안 mock5 — 평균 재 묶음 간격은 작은 표 '다음 묶음까지'로 옮김)
const columns = (g: string): string[] => ['원장님', '신환', `첫날 '${g}'`, '다시 온 신환', '재진 횟수', `재진 중 '${g}'`, '평균 재진 간격', `'${g}' 전환율`]
// 표 아래 글(AC-2594.2)
const note = (M: number, last: string, g: string) =>
  `신환 = ${M}월에 비트 신환 표시로 처음 온 환자(한 사람은 한 번), 원장님 = 그 첫날의 원장님 · 첫날 '${g}' = 첫날 '${g}' 묶음을 받은 신환 · 재진 횟수 = 첫날 뒤 ${monthDay(last)}까지 다시 온 날(하루 여러 번 접수해도 1번) · 재진 중 '${g}' = 그중 '${g}' 묶음 처방을 받은 날 · 평균 재진 간격 = 다시 온 날 사이 날수의 평균 · '${g}' 전환율 = 그 기간에 '${g}' 묶음을 한 번이라도 받은 신환 ÷ 신환(첫날 = 첫날 받음, 나중 = 첫날엔 안 받고 나중에 받음)`
// 작은 표 제목 · 칸 이름 여섯 · 표 아래 글(AC-2594.3, 부장님 요청: 신환 블락 한 사람이 다시 블락 하러 오는지 → 그렇다면 몇 번)
const repeatTitle = (g: string) => `첫날 '${g}' 받은 신환 — 다시 '${g}' 하러 왔나`
const repeatColumns = (g: string): string[] => ['원장님', `첫날 '${g}' 신환`, `다시 '${g}' 받은 신환`, `다시 받은 '${g}'`, '1명 평균', `다음 '${g}'까지`]
const repeatNote = (last: string, g: string) =>
  `첫날 '${g}' 신환 = 첫날 '${g}' 묶음을 받은 신환 · 다시 '${g}' 받은 신환 = 그중 첫날 뒤 ${monthDay(last)}까지 '${g}' 묶음을 한 번 더 받은 사람 · 다시 받은 '${g}' = 그 사람들이 첫날 뒤 '${g}' 묶음을 받은 날 수(하루 여러 번이어도 1번) · 1명 평균 = 다시 받은 '${g}' ÷ 다시 '${g}' 받은 신환 · 다음 '${g}'까지 = 첫날에서 두 번째 '${g}'까지 날수의 평균`

/** 평균 글(소수 한 자리 + 단위). 나눌 수가 0 이하면 '–' */
const mean = (part: number, whole: number, unit: string) => (whole > 0 ? `${(part / whole).toFixed(1)}${unit}` : DASH)
/** '{n}명 ({율})' — 신환 0이면 괄호 없이. 율은 정수 곱 먼저(1장과 같은 셈) */
const people = (part: number, fresh: number) => (fresh > 0 ? `${formatCount(part)}명 (${injPct((part * 100) / fresh)})` : `${formatCount(part)}명`)
/** '{n}번 ({율})' — 나눌 수가 0 이하면 괄호 없이 */
const times = (part: number, whole: number) => (whole > 0 ? `${formatCount(part)}번 (${injPct((part * 100) / whole)})` : `${formatCount(part)}번`)

/**
 * 큰 표 칸 일곱(cohort-repeat AC-2594.1): 신환 · 첫날 g · 다시 온 신환 · 재진 횟수 · 재진 중 g · 평균 재진 간격 · g 전환율.
 * 재진 = visits − fresh, 재진 중 g = grpVisits − grpFirst(첫날 받은 것은 뺌)
 */
function cellsOf(c: InjCohortCell): InjCohortTd[] {
  const turn: InjCohortTd =
    c.fresh > 0
      ? {
          text: people(c.grpFresh, c.fresh),
          sub: `첫날 ${formatCount(c.grpFirst)} · 나중 ${formatCount(c.grpFresh - c.grpFirst)}`,
          bar: c.grpFresh / c.fresh,
        }
      : { text: people(c.grpFresh, c.fresh) }
  const again = c.visits - c.fresh
  return [
    { text: `${formatCount(c.fresh)}명` },
    { text: people(c.grpFirst, c.fresh) },
    { text: people(c.back, c.fresh) },
    { text: `${formatCount(again)}번` },
    { text: times(c.grpVisits - c.grpFirst, again) },
    { text: mean(c.span, again, '일') },
    turn,
  ]
}

/** 작은 표 칸 다섯(AC-2594.4): 첫날 g 신환 · 다시 g 받은 신환 · 다시 받은 g · 1명 평균 · 다음 g까지. 셋이 없는 칸은 부르지 않는다(AC-2594.5) */
function repeatCellsOf(c: InjCohortCell): InjCohortTd[] {
  const back = c.firstBack ?? 0
  const repeat = c.firstRepeat ?? 0
  return [
    { text: `${formatCount(c.grpFirst)}명` },
    { text: people(back, c.grpFirst) },
    { text: `${formatCount(repeat)}번` },
    { text: mean(repeat, back, '번') },
    { text: mean(c.firstGap ?? 0, back, '일') },
  ]
}

/**
 * 줄(AC-2574.3 · AC-2594.3): 그 달 원장님 줄 차례(같은 이름은 처음 한 번) + 병원 전체. 두 표가 같은 줄을 쓴다. only = 한 분 보기 이름(X 한 줄, 색 0),
 * skip = 뺀 이름 목록(그 이름이 아닌 줄, 색 = 뺀 이름을 뺀 그 달 차례 — doctor-skip AC-2732.2 · doctor-check AC-2742.4)
 */
function rowsOf(page: InjWeekPage, cohort: InjCohort, cellsOf: (c: InjCohortCell) => InjCohortTd[], ctx: InjPaperContext): InjCohortRow[] {
  const only = ctx.only
  const skip = new Set(only === undefined ? ctx.skip : undefined)
  const m = skip.size === 0 ? page.month : { ...page.month, doctors: page.month.doctors.filter((d) => !skip.has(d.name)) }
  const names = only === undefined ? [...new Set(m.doctors.map((d) => d.name))] : [only]
  const doctorRows = names.map(
    (name): InjCohortRow => ({
      name,
      color: only === undefined ? injColorOf(m, name) : 0,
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
      chips: [ctx.hospitalName, range, injViewChip(ctx) ?? `원장님 ${m.doctors.length}명`, `치료 묶음: ${g}`],
      right: injBandRight(ctx),
    },
    title: TITLE,
    sub: `${M}월 신환이 ${monthDay(last)}까지 몇 번 다시 왔고, 그중 '${g}' 묶음은 몇 번인지`,
    columns: columns(g),
    rows: cohort === undefined ? [] : rowsOf(page, cohort, cellsOf, ctx),
    partial: upTo === null ? null : `${monthDay(upTo)}까지 센 숫자예요. ${N}월이 끝나면 굳어요.`,
    note: note(M, last, g),
    missing: cohort === undefined ? { title: MISSING_TITLE, text: MISSING_TEXT[who] } : null,
    repeat: cohort === undefined ? null : repeatOf(page, cohort, last, g, who, ctx),
  }
}

/** 작은 표(AC-2594.3·2594.5). 저장본 검사가 한 cohort 안 칸의 열쇠 모음을 같게 하므로 total만 보고 셋이 있는지 정한다 */
function repeatOf(page: InjWeekPage, cohort: InjCohort, last: string, g: string, who: 'admin' | 'clinic', ctx: InjPaperContext): InjCohortRepeat {
  const ready = cohort.total.firstBack !== undefined
  return {
    title: repeatTitle(g),
    columns: repeatColumns(g),
    rows: ready ? rowsOf(page, cohort, repeatCellsOf, ctx) : [],
    note: repeatNote(last, g),
    missing: ready ? null : `${REPEAT_MISSING}${MISSING_TEXT[who]}`,
  }
}
