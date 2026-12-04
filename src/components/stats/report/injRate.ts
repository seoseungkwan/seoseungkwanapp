import type { InjCell, InjWeekMonth, InjWeekPage } from '@/types/injWeek'
import { injBandRight, injColorOf, injMonthRange, injPct, injViewChip, type InjBand, type InjPaperContext } from './injWeekText'

// 원장님별 치료율 보기 (spec treat-rate REQ-2563, design.md 'injRate.ts', 시안 docs/mockups/treat-rate mock3 5쪽 위).
// React 없는 순수 함수: 고른 묶음의 그 달 장 + 묶음마다 그 달 InjWeekMonth → 원장님마다 묶음별 신환·재진 치료율 한 표.
// 셈은 1장과 같다: 신환치료율 = freshInj ÷ fresh, 재진치료율 = againInj ÷ again(분모 0이면 '–'). 글 꼴·색·머리 띠 글은 injWeekText 것을 쓴다.
// 원장님 한 분만 보기(spec doctor-pick AC-2723.1): ctx.only = X면 원장님 줄은 X 하나(첫째 색 0), '병원 전체' 줄은 둘째 색(1)이고 숫자는 그대로,
// 머리 띠 셋째 꼬리표 '{X}만 보기'. 부르는 쪽은 그 달에 X가 있는 장에만 준다
// 원장님 한 분 빼고 보기(spec doctor-skip AC-2732.2): ctx.skip = X면 원장님 줄은 이름이 X가 아닌 줄(차례 그대로 — 다른 묶음에만 있는 X도 뺀다),
// 색은 X를 뺀 그 달 원장님 차례(1장과 같은 색, 첫째 색부터) · 더한 이름은 그다음 차례, '병원 전체' 줄은 숫자 그대로 · 색 = 나머지 줄 수, 셋째 꼬리표 '{X} 빼고 보기'
// 원장님 체크 칸(spec doctor-check AC-2742.4): ctx.skip은 뺀 이름 목록 — 그 이름 줄을 모두 뺀다(규칙은 위와 같음), 꼬리표 '{뺀 이름들} 빼고 보기'

/** 묶음 하나: 이름 + 그 묶음의 그 달(없으면 null) */
export type InjRateGroup = { name: string; month: InjWeekMonth | null }
/** 칸 하나: '67.9%' · '57/84' | '–' · null */
export type InjRateCell = { text: string; sub: string | null }
/** 줄 하나. cells = 묶음마다 [신환, 재진] 차례로 2 × 묶음 수 */
export type InjRateRow = { name: string; color: number; total: boolean; cells: InjRateCell[] }
export type InjRateView = {
  band: InjBand
  title: '원장님별 치료율'
  sub: '신환·재진 가운데 그날 그 묶음을 받은 비율'
  /** 묶음 이름(첫째 = 고른 묶음) */
  groups: string[]
  /** 원장님 줄들 + 마지막 병원 전체 */
  rows: InjRateRow[]
  /** 표 아래 글(계산 줄 없음) */
  note: string
}

const TITLE = '원장님별 치료율'
const SUB = '신환·재진 가운데 그날 그 묶음을 받은 비율'
const NOTE = '신환치료율 = 그 원장님 신환 중 첫날 그 묶음을 받은 비율 · 재진치료율 = 재진 중 그날 그 묶음을 받은 비율. 원장님 = 접수할 때 정한 진료의.'
const HOSPITAL = '병원 전체'
const DASH: InjRateCell = { text: '–', sub: null }

const num = (v: number) => v.toLocaleString('ko-KR')
/** 율 칸: 1장과 같은 셈(정수 곱 먼저) · 같은 글 꼴. 칸이 없거나 분모 0이면 '–' */
function rateCell(part: number, whole: number): InjRateCell {
  if (whole <= 0) return { ...DASH }
  return { text: injPct((part * 100) / whole), sub: `${num(part)}/${num(whole)}` }
}
/** 같은 이름 원장님 줄들의 칸을 더한다(율에 쓰는 네 칸만). 줄이 없으면 null */
function sumOf(cells: readonly InjCell[]): InjCell | null {
  if (cells.length === 0) return null
  return cells.reduce((s, c) => ({ ...s, fresh: s.fresh + c.fresh, freshInj: s.freshInj + c.freshInj, again: s.again + c.again, againInj: s.againInj + c.againInj }))
}
/** 묶음마다 [신환, 재진] 두 칸 */
const cellsOf = (pick: (m: InjWeekMonth) => InjCell | null, groups: readonly InjRateGroup[]): InjRateCell[] =>
  groups.flatMap((g) => {
    const c = g.month === null ? null : pick(g.month)
    return c === null ? [{ ...DASH }, { ...DASH }] : [rateCell(c.freshInj, c.fresh), rateCell(c.againInj, c.again)]
  })

/** base = 고른 묶음의 그 달 장, groups = [고른 묶음(month = base.month), …함께 볼 묶음] */
export function injRates(base: InjWeekPage, groups: readonly InjRateGroup[], ctx: InjPaperContext): InjRateView {
  const m = base.month
  // 줄 이름(AC-2563.2): 고른 묶음 달 원장님 차례 → 다른 묶음 달에만 있는 이름(묶음 차례 · 그 안 차례).
  // 이름마다 한 줄 — 진료의 코드 둘이 이름 하나를 쓰면 그 달 doctors에 같은 이름이 두 줄 있다(신환 따라가기 표와 같이 한 줄로 본다)
  const names: string[] = []
  const seen = new Set<string>()
  for (const d of [...m.doctors, ...groups.flatMap((g) => g.month?.doctors ?? [])]) {
    if (seen.has(d.name)) continue
    seen.add(d.name)
    names.push(d.name)
  }
  // 빼고 보기면 뺀 이름 줄을 모두 뺀 그 달(색 차례 · 줄 이름 모두 뺀 이름 없이)
  const skip = new Set(ctx.only === undefined ? ctx.skip : undefined)
  const kept = skip.size === 0 ? m : { ...m, doctors: m.doctors.filter((d) => !skip.has(d.name)) }
  const inBase = new Set(kept.doctors.map((d) => d.name))
  let added = 0
  // 한 분 보기면 X 한 줄(첫째 색)
  const only = ctx.only
  const doctorRows = (only === undefined ? names.filter((name) => !skip.has(name)) : [only]).map(
    (name): InjRateRow => ({
      name,
      // 고른 묶음 달 원장님은 1장과 같은 색, 더한 이름은 그다음 색 차례(그 달 원장님 줄 수부터 하나씩). 한 분 보기면 0
      color: only !== undefined ? 0 : inBase.has(name) ? injColorOf(kept, name) : kept.doctors.length + added++,
      total: false,
      cells: cellsOf((gm) => sumOf(gm.doctors.filter((d) => d.name === name).map((d) => d.total)), groups),
    }),
  )
  const hospital: InjRateRow = { name: HOSPITAL, color: doctorRows.length, total: true, cells: cellsOf((gm) => gm.total, groups) }

  return {
    band: {
      title: `${m.month.slice(0, 4)}년 ${Number(m.month.slice(5, 7))}월 ${TITLE}`,
      chips: [ctx.hospitalName, injMonthRange(m), injViewChip(ctx) ?? `원장님 ${doctorRows.length}명`, `묶음: ${groups.map((g) => g.name).join(' · ')}`],
      right: injBandRight(ctx),
    },
    title: TITLE,
    sub: SUB,
    groups: groups.map((g) => g.name),
    rows: [...doctorRows, hospital],
    note: NOTE,
  }
}
