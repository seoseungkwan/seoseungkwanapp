import { FMT } from '../fmt'
import type { CardSpec, CellInput, CellOut, NoteWords } from '../types'

// 의원 비교 칸 값 — 매출 16장(spec compare-all design.md §7 매출). 차례는 통계 탭 목록(itemsOf('revenue'))과 같다.
// 값은 통계 탭 카드 모델의 큰 숫자이고, 큰 숫자가 없는 카드만 매출 조각(data.slices.revenue)이나 모델 그림에서 고르거나 나눈다.
// 조각 · 모델의 금액은 원, 글 함수(FMT.man · manSigned)는 만 원 값을 받는다 → 여기서 한 번만 나눈다.
// 모델이 빈 글이면 null을 내고 까닭은 reasons.ts가 그 글에서 찾는다. 모델 글이 뭉뚱그린 카드(4 · 9 · 15 · 17)만 까닭을 여기서 낸다

const WON_PER_MAN = 10_000
const WEEKDAY = ['월', '화', '수', '목', '금', '토', '일']
const NO_GROUPS: CellOut = { kind: 'why', why: '묶음 없음' }

const toMan = (won: number) => won / WON_PER_MAN
const sum = (values: readonly (number | null)[]) => values.reduce<number>((n, v) => n + (v ?? 0), 0)
const revenueOf = ({ data }: CellInput) => data.slices.revenue
/** 몫(%). 전체가 0 이하면 null */
const share = (part: number, whole: number): CellOut => (whole > 0 ? { kind: 'num', value: (part / whole) * 100 } : null)

/** 가장 큰 값의 자리(같으면 앞). 양수가 하나도 없으면 −1 */
function topIndex(values: readonly (number | null)[]): number {
  let top = -1
  values.forEach((value, i) => {
    if (value !== null && value > (top < 0 ? 0 : (values[top] ?? 0))) top = i
  })
  return top
}

/** 모델 큰 숫자 그대로 */
const modelNum = ({ model }: CellInput): CellOut => (model.kind === 'ok' && model.num !== null ? { kind: 'num', value: model.num.value } : null)
/** 모델 큰 숫자(원)를 만 원으로 */
const modelMan = ({ model }: CellInput): CellOut => (model.kind === 'ok' && model.num !== null ? { kind: 'num', value: toMan(model.num.value) } : null)

/** 1: 총매출, 작은 글은 모델 네 칸의 첫 칸(하루 평균) */
function total({ model }: CellInput): CellOut {
  if (model.kind !== 'ok' || model.num === null || model.viz?.kind !== 'stat4') return null
  const daily = model.viz.cells[0]?.num
  return { kind: 'num', value: toMan(model.num.value), ...(daily ? { small: `하루 ${FMT.man(toMan(daily.value))}` } : {}) }
}

/** 15: 매출은 있는데 진료시간을 안 적었으면(모두 쉼 포함) 모델 글 대신 진료시간 없음 */
function perHour(input: CellInput): CellOut {
  const { days, hours } = revenueOf(input)
  if (days !== null && (hours === null || hours.every((minutes) => minutes <= 0))) return { kind: 'why', why: '진료시간 없음' }
  return modelNum(input)
}

/** 2 작은 글: 비교 기간에서 통계 탭이 달로 그리는 것은 작년과 견주는 둘(최근 12달 · 올해 누적)뿐이고 나머지는 날이다 */
const bestSlot = ({ prevName }: NoteWords) => `매출이 가장 높은 ${prevName.startsWith('작년 같은') ? '달' : '날'}`

/** 2: 막대 값은 이미 만 원이다 */
function bestDay({ model }: CellInput): CellOut {
  if (model.kind !== 'ok' || model.viz?.kind !== 'bars') return null
  const { labels, values } = model.viz
  const top = topIndex(values)
  return top < 0 ? null : { kind: 'text', big: FMT.man(values[top] ?? 0), small: labels[top] ?? '' }
}

function noncovered(input: CellInput): CellOut {
  const split = revenueOf(input).days?.now.split ?? null
  return split === null ? null : share(split.noncovered, split.splitTotal)
}

/** 4: 나머지 줄을 뺀 첫 치료(조각이 금액 차례) */
function topTreatment(input: CellInput): CellOut {
  const { treatments } = revenueOf(input)
  if (treatments !== null && input.data.clinic.groups.length === 0) return NO_GROUPS
  const top = treatments?.find((line) => !line.rest && line.amount !== null)
  const whole = sum((treatments ?? []).map((line) => line.amount))
  if (top === undefined || top.amount === null || whole <= 0) return null
  return { kind: 'text', big: top.name, small: `매출의 ${FMT.pct((top.amount / whole) * 100)}` }
}

/** 9: 금액이 가장 큰 코드(모델 첫 선)의 값 있는 첫 달 → 끝 달. 값 있는 달이 하나뿐이면 셀 것 없음 */
function priceChange(input: CellInput): CellOut {
  const { model, data } = input
  if (revenueOf(input).prices !== null && data.clinic.groups.length === 0) return NO_GROUPS
  if (model.kind !== 'ok' || model.alt?.kind !== 'lines') return null
  const line = model.alt.series[0]
  const known = (line?.values ?? []).filter((value): value is number => value !== null)
  const start = known[0] ?? 0
  if (line === undefined || known.length < 2 || start <= 0) return { kind: 'why', why: '셀 것 없음' }
  return { kind: 'text', big: line.name, small: FMT.pctSigned((((known.at(-1) ?? start) - start) / start) * 100) }
}

/** 14: 첫 두 칸(1만 원 미만 · 1만~3만 원) ÷ 모두 */
function underThreeMan({ model }: CellInput): CellOut {
  if (model.kind !== 'ok' || model.viz?.kind !== 'bars') return null
  const { values } = model.viz
  return share(sum(values.slice(0, 2)), sum(values))
}

/** 7: 모델 변화(이번 매출 − 앞 기간 매출, 원) */
function salesGap({ model }: CellInput): CellOut {
  return model.kind === 'ok' && model.delta !== null ? { kind: 'num', value: toMan(model.delta.abs) } : null
}

/** 8: 매출 합이 가장 큰 요일(모델 첫 글과 같음), 작은 글은 그 요일 하루 평균 */
function bestWeekday(input: CellInput): CellOut {
  const now = revenueOf(input).days?.now
  const top = now === undefined ? -1 : topIndex(now.wdRev)
  if (input.model.kind !== 'ok' || now === undefined || top < 0) return null
  const days = now.wdDays[top]
  return { kind: 'text', big: `${WEEKDAY[top]}요일`, ...(days > 0 ? { small: `하루 ${FMT.man(toMan(now.wdRev[top] / days))}` } : {}) }
}

function bestHour(input: CellInput): CellOut {
  const hours = revenueOf(input).bit?.all.hourRev ?? []
  const top = topIndex(hours)
  return top < 0 ? null : { kind: 'text', big: `${top}시`, small: `매출의 ${FMT.pct((hours[top] / sum(hours)) * 100)}` }
}

function topPatients(input: CellInput): CellOut {
  const spread = revenueOf(input).bit?.spread ?? null
  return spread === null ? null : share(spread.top[0] ?? 0, spread.total)
}

/** 17: 매출은 있는데 그 기간 급여 줄이 없으면 셀 것 없음(모델은 '저장 안 됨'과 같은 글을 낸다) */
function laborShare(input: CellInput): CellOut {
  const { days, labor } = revenueOf(input)
  const now = labor?.now ?? null
  if (now === null || now.rev <= 0) return days === null ? null : { kind: 'why', why: '셀 것 없음' }
  return share(now.pay, now.rev)
}

/** 16: 조각이 비율 높은 차례다 */
function topMaterial(input: CellInput): CellOut {
  const line = revenueOf(input).material?.[0]
  return line === undefined ? null : { kind: 'text', big: line.name, small: `매출의 ${FMT.pct((line.cost / line.amount) * 100)}` }
}

export const SPECS: readonly CardSpec[] = [
  { id: 'c1', shape: 'num', dir: 1, note: () => '위는 총매출, 아래는 하루 평균', fmt: FMT.man, snap: false, old: 'month', uis: true, cell: total },
  { id: 'c5', shape: 'num', dir: 1, note: () => '총매출 ÷ 내원', fmt: FMT.won, snap: false, old: 'month', uis: true, cell: modelNum },
  { id: 'c15', shape: 'num', dir: 1, note: () => '총매출 ÷ 문 연 시간', fmt: FMT.won, snap: false, old: 'month', uis: true, cell: perHour },
  { id: 'c2', shape: 'text', dir: 0, note: bestSlot, snap: false, old: 'month', uis: true, cell: bestDay },
  { id: 'c3', shape: 'num', dir: 0, note: () => '매출 가운데 비급여', fmt: FMT.pct, snap: false, old: 'month', uis: true, cell: noncovered },
  { id: 'c4', shape: 'text', dir: 0, note: () => '매출이 가장 많은 치료', snap: false, old: 'month', uis: false, cell: topTreatment },
  { id: 'c9', shape: 'text', dir: 0, note: () => '한 건 값이 첫 달보다', snap: false, old: 'month', uis: false, cell: priceChange },
  { id: 'c14', shape: 'num', dir: 0, note: () => '3만 원 아래로 낸 내원', fmt: FMT.pct, snap: true, old: 'no', uis: false, cell: underThreeMan },
  { id: 'c7', shape: 'num', dir: 1, note: () => '앞 기간과 매출 차이', fmt: FMT.manSigned, snap: true, old: 'no', uis: false, cell: salesGap },
  { id: 'c8', shape: 'text', dir: 0, note: () => '매출이 가장 많은 요일', snap: false, old: 'month', uis: true, cell: bestWeekday },
  { id: 'c74', shape: 'text', dir: 0, note: () => '매출이 가장 많은 시각', snap: true, old: 'no', uis: false, cell: bestHour },
  { id: 'c13', shape: 'num', dir: 0, note: () => '많이 낸 10명 중 1명이 낸 몫', fmt: FMT.pct, snap: true, old: 'no', uis: false, cell: topPatients },
  { id: 'c10', shape: 'num', dir: 0, note: () => '받은 돈 가운데 카드', fmt: FMT.pct, snap: false, old: 'month', uis: true, cell: modelNum },
  { id: 'c11', shape: 'num', dir: 0, note: () => '이 기간에 받은 미수금', fmt: FMT.man, snap: false, old: 'month', uis: false, cell: modelMan },
  { id: 'c17', shape: 'num', dir: -1, note: () => '직원 급여 ÷ 총매출', fmt: FMT.pct, snap: false, old: 'month', uis: true, cell: laborShare },
  { id: 'c16', shape: 'text', dir: 0, note: () => '재료비 비율이 가장 높은 치료', snap: false, old: 'month', uis: false, cell: topMaterial },
]
