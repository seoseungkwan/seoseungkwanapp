import { FMT } from '../fmt'
import type { CardSpec, CellInput, CellOut } from '../types'

// 의원 비교 칸 값 — 요약 8장(spec compare-all design.md §7 요약). 차례는 통계 탭 목록(itemsOf('summary'))과 같다.
// 값은 통계 탭 카드 모델의 큰 숫자이고, 큰 숫자가 없는 카드만 요약 조각(data.slices.summary)에서 고르거나 나눈다.
// 모델이 빈 글이면 null을 내고 까닭은 reasons.ts가 그 글에서 찾는다

const WON_PER_MAN = 10_000
/** 87 표의 '같아요' 글(변화 없음) */
const FLAT = '– 0'

const summaryOf = ({ data }: CellInput) => data.slices.summary

/** 72: 알림 줄 수. 알림이 없으면 0가지(모델이 '평소와 비슷해요'를 낸다) */
function alerts(input: CellInput): CellOut {
  const got = summaryOf(input).alerts
  return got.kind === 'ok' ? { kind: 'num', value: got.rows.length } : null
}

/** 85: 매출 ÷ 매출 목표. 내원 · 신환 목표만 있으면 목표 없음이다 */
function revenueGoal(input: CellInput): CellOut {
  const { goal } = summaryOf(input)
  if (input.model.kind !== 'ok' || goal.kind === 'missing') return null
  const line = goal.lines.find((one) => one.key === 'revenue')
  if (line === undefined || line.goal === null || line.goal <= 0) return { kind: 'why', why: '목표 없음' }
  if (line.soFar === null) return { kind: 'why', why: '저장 안 됨' }
  return { kind: 'num', value: (line.soFar / line.goal) * 100 }
}

/** 91: 이번 주 목표를 채운 치료 수(모델 첫 글과 같은 셈). title = 그 주 날짜. 지난달 같은 기간의 저장본에는 이번 주가 없다 → 어디서 보이는지 적는다 */
function weekGoals(input: CellInput): CellOut {
  const { week } = summaryOf(input)
  if (week.kind === 'missing' && input.src.totals?.summary) return { kind: 'why', why: '셀 것 없음', long: '이번 주 목표는 최근 7일 · 30일 · 90일을 고르면 나와요.' }
  if (week.kind !== 'ok') return null
  const met = week.rows.filter((row) => row.value >= row.goal).length
  return { kind: 'text', big: FMT.kinds(met), small: `${FMT.kinds(week.rows.length)} 중`, title: `${week.from}–${week.to}` }
}

/** 89: 1월 1일 ~ 어제 매출(모델 큰 숫자는 원) */
function yearSales({ model }: CellInput): CellOut {
  return model.kind === 'ok' && model.num !== null ? { kind: 'num', value: model.num.value / WON_PER_MAN } : null
}

/** 101: 진료한 날 − 내원 · 매출이 다 저장된 날 */
function missingDays(input: CellInput): CellOut {
  const { check } = summaryOf(input)
  return check.kind === 'ok' ? { kind: 'num', value: check.worked - check.complete } : null
}

/** 87: 모델이 변화 크기 차례로 세운 표의 첫 줄. 앞 값이 0이던 줄은 모델 글 그대로('+5건') */
function topChange({ model }: CellInput): CellOut {
  const row = model.kind === 'ok' ? model.table.rows[0] : undefined
  if (row === undefined) return null
  return { kind: 'text', big: String(row[0]), small: row[3] === FLAT ? FMT.pctSigned(0) : String(row[3]) }
}

/** 88: 지난달 내원(12달 줄의 끝에서 둘째, 끝은 이번 달). 지난달이 비면 다른 달을 대신 적지 않는다 */
function lastMonthVisits(input: CellInput): CellOut {
  const { monthly } = summaryOf(input)
  if (input.model.kind !== 'ok' || monthly === null) return null
  const value = monthly.all.at(-2) ?? null
  return value === null ? { kind: 'why', why: '저장 안 됨' } : { kind: 'num', value }
}

export const SPECS: readonly CardSpec[] = [
  { id: 'c72', shape: 'num', dir: 0, note: () => '평소와 다른 숫자', fmt: FMT.kinds, snap: false, old: 'month', uis: true, cell: alerts },
  { id: 'c85', shape: 'num', dir: 1, note: ({ goal }) => `${goal} 매출 목표 가운데`, fmt: FMT.pct, snap: false, old: 'month', uis: true, cell: revenueGoal },
  { id: 'c91', shape: 'text', dir: 0, note: () => '이번 주 목표를 채운 치료', snap: true, old: 'no', uis: false, cell: weekGoals },
  { id: 'c89', shape: 'num', dir: 1, note: () => '1월 1일부터 어제까지', fmt: FMT.man, snap: false, old: 'month', uis: true, cell: yearSales },
  { id: 'c101', shape: 'num', dir: 0, note: () => '내원 · 매출이 빠진 날', fmt: FMT.days, tail: true, snap: false, old: 'month', uis: true, cell: missingDays },
  { id: 'c87', shape: 'text', dir: 0, note: () => '가장 크게 달라진 것', snap: false, old: 'month', uis: true, cell: topChange },
  { id: 'c88', shape: 'num', dir: 1, note: ({ last }) => `${last} 내원`, fmt: FMT.count, snap: false, old: 'month', uis: true, cell: lastMonthVisits },
  // 이미 다른 의원들과 견준 카드라 세지 않는다. 의원 칸을 모두 이어 안내 글 한 줄
  { id: 'c92', shape: 'skip', dir: 0, note: () => '', tail: true, snap: false, old: 'no', uis: false, cell: () => null },
]
