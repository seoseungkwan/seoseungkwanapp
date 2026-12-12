import type { PatientsTotals } from '@/lib/analytics/board/patients'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import type { CardModel } from '@/types/statsBoard'
import { FMT } from '../fmt'
import type { CardSpec, CellInput, CellOut } from '../types'

// 의원 비교 환자 15장의 칸 값(spec compare-all design.md §7 '환자 15'). 큰 숫자가 있는 카드는 통계 탭 모델의 그 숫자를,
// 없는 카드만 모델 표 · 합계 조각에 이미 있는 값에서 고르거나 나눈다. 값을 못 내면 null(까닭은 reasons.ts가 모델 글로 찾는다).
// 나눈 비율은 버리지 않고 넘긴다 — 가운데값은 버리기 전 값으로 셈하고 글은 FMT가 버린다

const numOf = (model: CardModel): CellOut => (model.kind === 'ok' && model.num !== null ? { kind: 'num', value: model.num.value } : null)
const share = (part: number | null, whole: number | null): CellOut => (part === null || whole === null || whole <= 0 ? null : { kind: 'num', value: (part * 100) / whole })
const tableRows = (model: CardModel) => (model.kind === 'ok' ? model.table.rows : [])
/** 값이 가장 큰 것(같으면 앞). 가장 큰 값이 0이면 고르지 않는다 */
function topOf<T>(list: readonly T[], valueOf: (one: T) => number): T | null {
  let best: T | null = null
  for (const one of list) if (valueOf(one) > (best === null ? 0 : valueOf(best))) best = one
  return best
}
/** 이 기간 합계. 모델이 카드를 못 그렸으면(합계 없음 · 옛 도우미 · 의사랑 · 묶음 없음) null */
const totalsOf = ({ data, model }: CellInput): PatientsTotals | null => (model.kind === 'ok' ? data.slices.patients.totals : null)

/** c21 환자 수 + 가장 많은 나이대(모델 표의 연령대 줄) */
function mixCell({ model }: CellInput): CellOut {
  const out = numOf(model)
  if (out?.kind !== 'num') return out
  const ages = tableRows(model).filter(([part, label]) => part === '연령대' && label !== '생년월일 없음')
  const top = topOf(ages, (row) => Number(row[2]))
  return top === null ? out : { ...out, small: String(top[1]) }
}

/** c25 요일 × 시각 표에서 가장 큰 칸(모델 문장과 같은 칸) */
function heatCell({ model }: CellInput): CellOut {
  if (model.kind !== 'ok') return null
  const { head, rows } = model.table
  const top = topOf(
    rows.flatMap(([day, ...counts]) => counts.map((n, i) => ({ name: `${day}요일 ${head[i + 1]}`, n: Number(n) }))),
    (one) => one.n,
  )
  return top === null ? null : { kind: 'text', big: top.name, small: `신환 ${FMT.people(top.n)}` }
}

/** c27 모델이 고른 달(오늘이 든 달은 다른 달이 없을 때만) — 지난달이 아니면 그 달을 적는다 */
function adCell({ data, model }: CellInput): CellOut {
  const out = numOf(model)
  if (out?.kind !== 'num' || model.kind !== 'ok' || model.viz?.kind !== 'bars') return out
  const { labels, values, partialLast } = model.viz
  let at = values.findLastIndex((value, i) => value !== null && !(partialLast && i === values.length - 1))
  if (at < 0) at = values.findLastIndex((value) => value !== null)
  const last = `${Number(addMonths(monthOf(data.period.today), -1).slice(5))}월`
  const shown = labels[at]
  return shown === undefined || shown === last ? out : { ...out, small: shown }
}

/** c22 신환이 가장 많은 처방 줄: [이름, 신환, 재진, 받은 사람 중 신환] */
function splitCell({ model }: CellInput): CellOut {
  const top = topOf(tableRows(model), (row) => Number(row[1]))
  return top === null ? null : { kind: 'text', big: String(top[0]), small: `${top[3]}가 신환` }
}

/** c80 나이대 가운데 30일 안에 다시 온 비율이 가장 높은 것 */
function revisitCell(input: CellInput): CellOut {
  const ages = (totalsOf(input)?.doc.all.revisit.age ?? []).map(([label, , cohort, back]) => ({ label, value: cohort > 0 ? (back * 100) / cohort : 0 }))
  const top = topOf(ages, (one) => one.value)
  return top === null ? null : { kind: 'text', big: top.label, small: `${FMT.pct(top.value)}가 다시 옴` }
}

/** c83 나이대 × 묶음 가운데 내원 100번 중 받은 번이 가장 많은 칸 */
function ageRxCell(input: CellInput): CellOut {
  const cells = (totalsOf(input)?.doc.all.ageRx ?? []).flatMap(([label, , visits, by]) =>
    input.data.clinic.groups.map((group) => ({ name: `${label} · ${group.name}`, value: visits > 0 ? ((by[group.key] ?? 0) * 100) / visits : 0 })),
  )
  const top = topOf(cells, (one) => one.value)
  return top === null ? null : { kind: 'text', big: top.name, small: `100번 중 ${Math.floor(top.value)}번` }
}

/** c81 자보 한 번 평균 = 자보 금액 ÷ 자보 내원 */
function autoVisitCell(input: CellInput): CellOut {
  const row = totalsOf(input)?.doc.all.insurance.find(([kind]) => kind === '자동차보험')
  if (row === undefined) return null
  const [, , visits, amount] = row
  return amount === null || visits === 0 ? null : { kind: 'num', value: amount / visits }
}

// BOARD_ITEMS 차례
export const PATIENT_SPECS: readonly CardSpec[] = [
  { id: 'c18', shape: 'num', dir: 1, note: () => '처음 온 환자', fmt: FMT.people, snap: false, old: 'month', uis: true, cell: ({ model }) => numOf(model) },
  { id: 'c20', shape: 'num', dir: 1, note: () => '90일 넘게 안 오다 다시 온 환자', fmt: FMT.people, snap: false, old: 'month', uis: false, cell: ({ model }) => numOf(model) },
  { id: 'c6', shape: 'num', dir: 1, note: () => '신환이 낸 돈 ÷ 신환 수', fmt: FMT.manOne, snap: true, old: 'no', uis: false, cell: ({ model }) => numOf(model) },
  { id: 'c23', shape: 'num', dir: 1, note: () => '신환 가운데', fmt: FMT.pct, snap: false, old: 'month', uis: false, cell: ({ model }) => numOf(model) },
  { id: 'c25', shape: 'text', dir: 0, note: () => '신환이 가장 많이 오는 때', snap: true, old: 'no', uis: false, cell: heatCell },
  { id: 'c27', shape: 'num', dir: -1, note: ({ last }) => `${last} 광고비 ÷ 신환`, fmt: FMT.manOne, snap: false, old: 'today', uis: true, cell: adCell },
  { id: 'c19', shape: 'num', dir: 1, note: () => '내원 모두', fmt: FMT.count, snap: false, old: 'month', uis: true, cell: ({ model }) => numOf(model) },
  { id: 'c22', shape: 'text', dir: 0, note: () => '신환이 가장 많이 받는 처방', snap: true, old: 'no', uis: false, cell: splitCell },
  { id: 'c21', shape: 'num', dir: 1, note: () => '다녀간 환자 · 가장 많은 나이', fmt: FMT.people, snap: true, old: 'no', uis: false, cell: mixCell },
  {
    id: 'c79', shape: 'num', dir: 0, note: () => '온 환자 가운데 여성', fmt: FMT.pct, snap: true, old: 'no', uis: false,
    cell: (input) => {
      const [female, male, unknown] = totalsOf(input)?.all.sex?.all ?? [0, 0, 0]
      return share(female, female + male + unknown)
    },
  },
  { id: 'c80', shape: 'text', dir: 0, note: () => '30일 안에 가장 잘 다시 오는 나이', snap: true, old: 'no', uis: false, cell: revisitCell },
  { id: 'c83', shape: 'text', dir: 0, note: () => '가장 많이 받는 나이와 치료', snap: true, old: 'no', uis: false, cell: ageRxCell },
  { id: 'c81', shape: 'num', dir: 0, note: () => '자보 환자 한 번 평균', fmt: FMT.won, snap: true, old: 'no', uis: false, cell: autoVisitCell },
  {
    id: 'c82', shape: 'num', dir: 0, note: () => '매출 가운데 자보', fmt: FMT.pct, snap: true, old: 'no', uis: false,
    cell: (input) => {
      const [, , amount, total] = totalsOf(input)?.doc.all.auto ?? [0, 0, null, null]
      return share(amount, total)
    },
  },
  {
    id: 'c84', shape: 'num', dir: 0, note: () => '1년에 21번 넘게 온 환자가 낸 몫', fmt: FMT.pct, snap: true, old: 'no', uis: false,
    cell: (input) => {
      const tiers = totalsOf(input)?.doc.all.tiers
      return share(tiers?.cells.at(-1)?.[1] ?? null, tiers?.amount ?? null)
    },
  },
]
