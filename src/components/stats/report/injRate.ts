import type { InjCell, InjWeekMonth, InjWeekPage } from '@/types/injWeek'
import { injBandRight, injColorOf, injMonthRange, injPct, type InjBand, type InjPaperContext } from './injWeekText'

// 원장님별 치료율 보기 (spec treat-rate REQ-2563, design.md 'injRate.ts', 시안 docs/mockups/treat-rate mock3 5쪽 위).
// React 없는 순수 함수: 고른 묶음의 그 달 장 + 묶음마다 그 달 InjWeekMonth → 원장님마다 묶음별 신환·재진 치료율 한 표.
// 셈은 1장과 같다: 신환치료율 = freshInj ÷ fresh, 재진치료율 = againInj ÷ again(분모 0이면 '–'). 글 꼴·색·머리 띠 글은 injWeekText 것을 쓴다.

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
/** 묶음마다 [신환, 재진] 두 칸 */
const cellsOf = (pick: (m: InjWeekMonth) => InjCell | null, groups: readonly InjRateGroup[]): InjRateCell[] =>
  groups.flatMap((g) => {
    const c = g.month === null ? null : pick(g.month)
    return c === null ? [{ ...DASH }, { ...DASH }] : [rateCell(c.freshInj, c.fresh), rateCell(c.againInj, c.again)]
  })

/** base = 고른 묶음의 그 달 장, groups = [고른 묶음(month = base.month), …함께 볼 묶음] */
export function injRates(base: InjWeekPage, groups: readonly InjRateGroup[], ctx: InjPaperContext): InjRateView {
  const m = base.month
  // 줄 이름(AC-2563.2): 고른 묶음 달 원장님 차례 → 다른 묶음 달에만 있는 이름(묶음 차례 · 그 안 차례, 한 번만)
  const names = m.doctors.map((d) => d.name)
  const seen = new Set(names)
  for (const g of groups) {
    for (const d of g.month?.doctors ?? []) {
      if (seen.has(d.name)) continue
      seen.add(d.name)
      names.push(d.name)
    }
  }
  const doctorRows = names.map(
    (name, k): InjRateRow => ({
      name,
      // 고른 묶음 달 원장님은 1장과 같은 색, 더한 이름은 그 줄 차례(앞 줄 수부터 하나씩)
      color: k < m.doctors.length ? injColorOf(m, name) : k,
      total: false,
      cells: cellsOf((gm) => gm.doctors.find((d) => d.name === name)?.total ?? null, groups),
    }),
  )
  const hospital: InjRateRow = { name: HOSPITAL, color: doctorRows.length, total: true, cells: cellsOf((gm) => gm.total, groups) }

  return {
    band: {
      title: `${m.month.slice(0, 4)}년 ${Number(m.month.slice(5, 7))}월 ${TITLE}`,
      chips: [ctx.hospitalName, injMonthRange(m), `원장님 ${doctorRows.length}명`, `묶음: ${groups.map((g) => g.name).join(' · ')}`],
      right: injBandRight(ctx),
    },
    title: TITLE,
    sub: SUB,
    groups: groups.map((g) => g.name),
    rows: [...doctorRows, hospital],
    note: NOTE,
  }
}
