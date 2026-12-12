import { cellNumber } from '@/components/stats/board/format'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import { FMT } from '../fmt'
import type { CardSpec, CellInput, CellOut } from '../types'

// 의원 비교 칸 값 — 운영·예약 12장(spec compare-all design.md §7 운영·예약). 차례는 통계 탭 목록(itemsOf('ops'))과 같다.
// 값은 통계 탭 카드 모델의 큰 숫자이고, 큰 숫자가 없는 카드만 모델 그림 · 표 · 글이나 운영 조각(data.slices.ops)에서 고르거나 나눈다.
// 모델이 빈 글이면 null을 내고 까닭은 reasons.ts가 그 글에서 찾는다. c98 모델 숫자는 이미 만 원 값이다

const FEW_DAYS = 5 // 71: 연휴 다음 날이 이보다 적으면 모델도 '아직 몰라요'

const opsOf = ({ data }: CellInput) => data.slices.ops
/** 오늘 기준 지난달 'YYYY-MM' */
const lastMonthOf = ({ data }: CellInput) => addMonths(monthOf(data.period.today), -1)
const modelNum = ({ model }: CellInput): CellOut => (model.kind === 'ok' && model.num !== null ? { kind: 'num', value: model.num.value } : null)

/** 가장 큰 양수의 자리(같으면 앞). 없으면 −1 */
function topIndex(values: readonly (number | null)[]): number {
  let top = -1
  values.forEach((value, i) => {
    if (value !== null && value > (top < 0 ? 0 : (values[top] ?? 0))) top = i
  })
  return top
}

/** 70 모델 첫 글: 진료시간에 맞춰 접은 표에서 하루 평균이 가장 큰 칸 */
const PEAK_PHRASE = /^가장 붐비는 때: (.+) \(하루 평균 (.+건)\)$/
function peakHour({ model }: CellInput): CellOut {
  const found = model.kind === 'ok' ? PEAK_PHRASE.exec(model.phrase ?? '') : null
  return found === null ? null : { kind: 'text', big: found[1], small: `하루 ${found[2]}` }
}

/** 102: 모델 표 첫 줄(전체)의 가운데값(분) */
function stayMinutes({ model }: CellInput): CellOut {
  const value = model.kind === 'ok' ? cellNumber(model.table.rows[0]?.[1]) : null
  return value === null ? null : { kind: 'num', value }
}

/** 75: 모델 큰 숫자(진료시간 밖 접수 건) ÷ 모든 접수 */
function outsideHours(input: CellInput): CellOut {
  const { model } = input
  const whole = opsOf(input).visits?.all.n ?? 0
  if (model.kind !== 'ok' || model.num === null || whole <= 0) return null
  return { kind: 'num', value: (model.num.value / whole) * 100, small: FMT.count(model.num.value) }
}

/** 76: 시간마다 막대 가운데 가장 큰 값 */
function perStaff({ model }: CellInput): CellOut {
  if (model.kind !== 'ok' || model.viz?.kind !== 'bars') return null
  const { values } = model.viz
  const top = values[topIndex(values)] ?? null
  return top === null ? null : { kind: 'num', value: top }
}

/** 77: 지난달 ÷ 작년 같은 달. 지난달이 비면 저장 안 됨, 작년 그 달이 비면 셀 것 없음(다른 달로 바꿔 견주지 않는다) */
function againstLastYear(input: CellInput): CellOut {
  const { season } = opsOf(input)
  if (season === null) return null
  const [year, month] = lastMonthOf(input).split('-').map(Number)
  const at = season.years.indexOf(year)
  const now = season.values[at]?.[month - 1] ?? null
  const base = season.values[at - 1]?.[month - 1] ?? null
  if (now === null) return { kind: 'why', why: '저장 안 됨' }
  return base === null || base <= 0 ? null : { kind: 'num', value: ((now - base) / base) * 100 }
}

/** 71: 연휴 다음 날 줄의 '평소보다'(정수 %) */
function afterHoliday(input: CellInput): CellOut {
  const row = opsOf(input).holiday?.find((one) => one.key === 'after')
  return row === undefined || row.days < FEW_DAYS || row.vsUsual === null ? null : { kind: 'num', value: row.vsUsual }
}

/** 93: 지난달 안 온 예약 ÷ 예약. 예약이 0건인 달이면 예약 없음 */
function lastMonthNoShow(input: CellInput): CellOut {
  const { calendar } = opsOf(input)
  if (calendar === null || calendar === 'reading' || calendar === 'failed') return null
  const month = calendar.months.find((one) => one.month === lastMonthOf(input))
  if (month === undefined || month.total <= 0) return { kind: 'why', why: '예약 없음' }
  return { kind: 'num', value: (month.noshow / month.total) * 100 }
}

/** 94: 모델 표의 '안 온 비율' 칸이 가장 큰 종류 */
function noShowKind({ model }: CellInput): CellOut {
  if (model.kind !== 'ok') return null
  const row = model.table.rows[topIndex(model.table.rows.map((one) => cellNumber(one[3])))]
  return row === undefined ? null : { kind: 'text', big: String(row[0]), small: `${row[3]}가 안 옴` }
}

/** 96: 며칠 전에 잡았나 막대(%) 가운데 가장 큰 구간 */
function leadTime({ model }: CellInput): CellOut {
  if (model.kind !== 'ok' || model.viz?.kind !== 'bars') return null
  const { labels, values } = model.viz
  const top = topIndex(values)
  return top < 0 ? null : { kind: 'text', big: labels[top], small: `예약의 ${FMT.pct(values[top] ?? 0)}` }
}

export const SPECS: readonly CardSpec[] = [
  { id: 'c70', shape: 'text', dir: 0, note: () => '가장 붐비는 때', snap: true, old: 'no', uis: false, cell: peakHour },
  { id: 'c102', shape: 'num', dir: -1, note: () => '접수부터 수납까지 보통', fmt: FMT.minutes, snap: true, old: 'no', uis: false, cell: stayMinutes },
  { id: 'c69', shape: 'num', dir: 1, note: () => '하루 평균 내원', fmt: FMT.count, snap: false, old: 'month', uis: true, cell: modelNum },
  { id: 'c75', shape: 'num', dir: 0, note: () => '접수 가운데 진료시간 밖', fmt: FMT.pct, snap: true, old: 'no', uis: false, cell: outsideHours },
  { id: 'c76', shape: 'num', dir: 0, note: () => '가장 바쁜 시간 하루 평균', fmt: FMT.countOne, snap: true, old: 'no', uis: false, cell: perStaff },
  { id: 'c77', shape: 'num', dir: 1, note: ({ last }) => `${last}이 작년 ${last}보다`, fmt: FMT.pctSigned, snap: false, old: 'month', uis: true, cell: againstLastYear },
  { id: 'c71', shape: 'num', dir: 0, note: () => '연휴 다음 날, 평소 날보다', fmt: FMT.pctSigned, snap: false, old: 'month', uis: true, cell: afterHoliday },
  { id: 'c97', shape: 'num', dir: 1, note: () => '내원 가운데', fmt: FMT.pct, snap: true, old: 'no', uis: false, cell: modelNum },
  { id: 'c98', shape: 'num', dir: -1, note: () => '안 온 예약으로 놓친 돈(어림)', fmt: FMT.man, snap: true, old: 'no', uis: false, cell: modelNum },
  { id: 'c93', shape: 'num', dir: -1, note: ({ last }) => `${last} 예약 가운데 안 온`, fmt: FMT.pct, snap: false, old: 'month', uis: true, cell: lastMonthNoShow },
  { id: 'c94', shape: 'text', dir: 0, note: () => '안 온 비율이 가장 높은 예약', snap: false, old: 'no', uis: true, cell: noShowKind },
  { id: 'c96', shape: 'text', dir: 0, note: () => '예약을 가장 많이 잡는 때', snap: true, old: 'no', uis: false, cell: leadTime },
]
