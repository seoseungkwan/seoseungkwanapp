import { addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import { matchRange, monthPart, type DeepDay } from './days'
import { changeOf, feeOf, known, nonPayRate, one, perDay, rateOf, sumDeep, type DeepSum, type Need } from './sum'

// 한눈에 성적표(spec stats-deep REQ-20903): 최근 13달 한 줄씩 + 칸 정의 + 최고 · 최저 달 + 표 복사 글

export const MONTHS_SHOWN = 13

export type MonthRow = {
  month: string
  /** 덜 끝난 달이면 어느 날까지 센 것인지 */
  lastDay: string
  partial: boolean
  sum: DeepSum
  /** 작년 같은 달(덜 끝난 달은 같은 날까지)보다 %, 못 견주면 null */
  visitsChange: number | null
  revenueChange: number | null
}

/** 새 달부터. 저장된 첫 달보다 앞은 줄이 없다 */
export function monthRows(days: readonly DeepDay[], end: string, gaps: boolean): MonthRow[] {
  const first = days.length === 0 ? monthOf(end) : monthOf(days[0]!.day)
  return Array.from({ length: MONTHS_SHOWN }, (_, i) => addMonths(monthOf(end), -i))
    .filter((month) => month >= first)
    .map((month) => {
      const range = monthPart(month, end)
      const sum = sumDeep(days, range, gaps)
      const ago = sumDeep(days, matchRange(month, addMonths(month, -12), end), gaps)
      return {
        month,
        lastDay: range.to,
        partial: range.to !== monthRange(month).to,
        sum,
        visitsChange: changeOf(sum, ago, 'visits'),
        revenueChange: changeOf(sum, ago, 'revenue'),
      }
    })
}

/** 'avg' = 소수 첫째 자리까지, 'change' = 부호 있는 % */
export type ColumnUnit = '일' | '건' | '명' | 'avg' | '%' | 'change' | '원'
export type DeepColumn = {
  name: string
  unit: ColumnUnit
  /** 최고 · 최저를 가리려면 그 달에 빠짐없이 알아야 하는 것 */
  needs: Need
  /** 의사랑에는 없는 칸(계좌이체는 현금에 들어 있고 미수 입금은 엑셀에 없음) */
  bitOnly?: true
  of: (row: MonthRow) => number | null
}
/** 매출을 알아야 하는 칸인가 */
export const isMoney = ({ needs }: DeepColumn) => needs !== 'visits' && needs !== 'fresh' && needs !== 'back'

const floor = (n: number | null) => (n === null ? null : Math.floor(n))

export const BASE_COLUMNS: readonly DeepColumn[] = [
  { name: '진료한 날', unit: '일', needs: 'visits', of: ({ sum }) => sum.workDays },
  { name: '내원', unit: '건', needs: 'visits', of: ({ sum }) => sum.visits },
  { name: '작년보다 내원', unit: 'change', needs: 'visits', of: (row) => row.visitsChange },
  { name: '하루 평균 내원', unit: 'avg', needs: 'visits', of: ({ sum }) => perDay(sum, 'visits') },
  { name: '신환', unit: '명', needs: 'fresh', of: ({ sum }) => sum.fresh },
  { name: '신환 비율', unit: '%', needs: 'back', of: ({ sum }) => (sum.back === null ? null : rateOf(sum.fresh, sum.visits)) },
  { name: '재진', unit: '건', needs: 'back', of: ({ sum }) => sum.back },
  { name: '신환 1명당 내원', unit: 'avg', needs: 'back', of: ({ sum }) => (sum.back === null || !sum.fresh ? null : sum.visits! / sum.fresh) },
  { name: '매출', unit: '원', needs: 'revenue', of: ({ sum }) => sum.revenue },
  { name: '작년보다 매출', unit: 'change', needs: 'revenue', of: (row) => row.revenueChange },
  { name: '하루 평균 매출', unit: '원', needs: 'revenue', of: ({ sum }) => floor(perDay(sum, 'revenue')) },
  { name: '한 번 평균 진료비', unit: '원', needs: 'fee', of: ({ sum }) => feeOf(sum) },
  { name: '비급여 비율', unit: '%', needs: 'split', of: ({ sum }) => nonPayRate(sum) },
]

export const MONEY_COLUMNS: readonly DeepColumn[] = [
  { name: '매출', unit: '원', needs: 'revenue', of: ({ sum }) => sum.revenue },
  { name: '공단부담', unit: '원', needs: 'split', of: ({ sum }) => sum.split?.insurer ?? null },
  { name: '본인부담', unit: '원', needs: 'split', of: ({ sum }) => sum.split?.selfPay ?? null },
  { name: '비급여', unit: '원', needs: 'split', of: ({ sum }) => sum.split?.noncovered ?? null },
  { name: '기타', unit: '원', needs: 'split', of: ({ sum }) => sum.split?.other ?? null },
  { name: '카드', unit: '원', needs: 'paid', of: ({ sum }) => sum.card },
  { name: '계좌이체', unit: '원', needs: 'paid', bitOnly: true, of: ({ sum }) => sum.transfer },
  { name: '현금', unit: '원', needs: 'paid', of: ({ sum }) => sum.cash },
  { name: '미수금 받은 돈', unit: '원', needs: 'paid', bitOnly: true, of: ({ sum }) => sum.receivable },
]

/** 그 달 숫자에서 빠진 것(앞의 것이 더 큰 까닭). money = 매출 칸을 보이는가 */
export function lacksOf(sum: DeepSum, money: boolean): string[] {
  const list: [string, number][] = [
    ['빠진 날', sum.holes],
    ['내원 모르는 날', sum.noVisits],
    ['신환 모르는 날', sum.noFresh],
    ...(money ? ([['매출 모르는 날', sum.noRevenue], ['급여 · 비급여 모르는 날', sum.noSplit]] as [string, number][]) : []),
  ]
  return list.flatMap(([name, n]) => (n === 0 ? [] : [`${name} ${n}일`]))
}

/** 끝난 달(그 칸 숫자를 빠짐없이 아는 달) 셋 이상에서 가장 높은 달과 낮은 달. 같은 값이면 새 달. 모두 같으면 없음(AC-20903.3) */
export function extremeOf(rows: readonly MonthRow[], column: DeepColumn): { high: string | null; low: string | null } {
  const full = rows.flatMap((row) => {
    const value = column.of(row)
    return row.partial || value === null || !known(row.sum, column.needs) ? [] : [{ month: row.month, value }]
  })
  const values = full.map(({ value }) => value)
  const [max, min] = [Math.max(...values), Math.min(...values)]
  if (full.length < 3 || max === min) return { high: null, low: null }
  return { high: full.find(({ value }) => value === max)!.month, low: full.find(({ value }) => value === min)!.month }
}

/** 표 복사 칸: 금액 · 건수는 정수, 평균 · 비율은 소수 첫째 자리, 모르면 빈칸 */
function cellText(value: number | null, unit: ColumnUnit): string {
  if (value === null) return ''
  if (unit === 'avg') return one(value)
  if (unit !== '%' && unit !== 'change') return String(value)
  const text = one(value)
  return `${value < 0 && text !== '0.0' ? '-' : ''}${text}%`
}

/** 달 이름: 덜 끝난 달 · 숫자가 빠진 달은 '2026-12 (24일까지 · 빠진 날 1일)' */
export function monthsTsv(rows: readonly MonthRow[], columns: readonly DeepColumn[]): string {
  const money = columns.some(isMoney)
  const nameOf = ({ month, partial, lastDay, sum }: MonthRow) => {
    const notes = [...(partial ? [`${Number(lastDay.slice(8))}일까지`] : []), ...lacksOf(sum, money)]
    return notes.length === 0 ? month : `${month} (${notes.join(' · ')})`
  }
  const head = ['달', ...columns.map(({ name }) => name)]
  const body = rows.map((row) => [
    nameOf(row),
    ...columns.map((column) => cellText(column.of(row), column.unit)),
  ])
  return [head, ...body].map((line) => line.join('\t')).join('\n')
}
