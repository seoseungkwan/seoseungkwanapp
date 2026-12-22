import { compareYmd } from '@/lib/analytics/dates'
import { readGrid } from '@/lib/parsers/common'
import type { DateRange } from '@/types/dates'
import type { Ymd } from '@/types/uisMerge'
import { bodyRows, dayOf, findRoles, numberOf, squash, textOf } from './cells'
import { addQty } from './erp/rxCode'
import { HEADER_SCAN_ROWS } from './kind'
import { readLabels } from './labels'

// 기간별처방통계 아래 오른쪽 표(처방 하나의 환자 줄) 읽기(specs/uis-helper AC-18109.1, 본 C# UisErpRead.ReadSlip) [환자 자료 구역].
// 줄마다 내원일 · 차트번호 · 총투여량만 읽는다 — 수진자명 등 다른 칸은 찾지 않는다. 처방 코드는 표에 없어 도우미가 준 것을 쓴다

export type RxPatientRow = { chart: string; day: Ymd; dose: number }

const ROLES = { day: ['내원일'], chart: ['차트번호'], dose: ['총투여량'] } as const
const CHART = /^\d{1,12}$/
const DRUG_LABEL = '처방'
const TOTAL = '합계'

/**
 * 환자 줄 → (차트, 날)마다 총투여량 합. 날이 span 밖 · 못 읽는 칸 · 합계 줄 · 다른 처방 이름 · 합이 위쪽 표 총투여량(qty)과 다르면 null —
 * 다른 줄의 표가 섞이지 않게 통째로 버린다. 앞 0만 다른 차트번호는 같은 사람. 넣었다 뺀 처방(음수 줄이 있고 합이 0 이하)은 받지 않은 것이라 뺀다
 */
export function readRxPatients(bytes: Uint8Array, span: DateRange, drug: { name: string; qty: number | null }): RxPatientRow[] | null {
  const read = readGrid(bytes)
  if (!read.ok) return null
  const grid = read.value
  for (let at = 0; at < Math.min(grid.length, HEADER_SCAN_ROWS); at++) {
    const { day, chart, dose } = findRoles(grid[at], ROLES)
    if (typeof day !== 'number' || typeof chart !== 'number' || typeof dose !== 'number') continue
    const label = readLabels(grid, at).get(DRUG_LABEL)
    if (label !== undefined && squash(label) !== '' && drug.name !== '' && squash(label) !== squash(drug.name)) return null

    const lines = new Map<string, RxPatientRow & { back: boolean }>()
    let sum = 0
    for (const { row } of bodyRows({ grid, at, header: grid[at].map(squash), col: {} })) {
      if (row.some((cell) => squash(cell) === TOTAL)) return null
      const chartText = textOf(row[chart])
      const dayText = dayOf(row[day])
      const amount = numberOf(row[dose]) ?? 0
      if (!CHART.test(chartText) || dayText === null || Number.isNaN(amount)) return null
      if (compareYmd(dayText, span.from) < 0 || compareYmd(dayText, span.to) > 0) return null
      sum = addQty(sum, amount)
      const key = `${chartText.replace(/^0+(?=.)/, '')}|${dayText}`
      const before = lines.get(key)
      if (before === undefined) lines.set(key, { chart: chartText, day: dayText, dose: amount, back: amount < 0 })
      else {
        if (chartText.length > before.chart.length) before.chart = chartText
        before.dose = addQty(before.dose, amount)
        before.back ||= amount < 0
      }
    }
    if (drug.qty !== null && addQty(sum, -drug.qty) !== 0) return null
    return [...lines.values()].filter((line) => !(line.back && line.dose <= 0)).map(({ chart: c, day: d, dose: n }) => ({ chart: c, day: d, dose: n }))
  }
  return null
}
