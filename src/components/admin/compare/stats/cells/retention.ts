import type { BoardData } from '@/components/stats/board/collect'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import type { CardModel } from '@/types/statsBoard'
import { FMT } from '../fmt'
import type { CardSpec, CellInput, CellOut } from '../types'

// 의원 비교 재방문·끊김 14장의 칸 값(spec compare-all design.md §7 '재방문·끊김 14'). 큰 숫자가 있는 카드는 통계 탭 모델의 그 숫자를,
// 없는 카드만 모델 그림 · 표와 합계 조각에 이미 있는 값에서 고르거나 나눈다. 값을 못 내면 null(까닭은 reasons.ts가 모델 글로 찾는다).
// 나눈 비율은 버리지 않고 넘긴다. 달 카드는 줄 작은 글의 달과 다른 달 값이면 칸 작은 글에 그 달을 적는다(AC-12509.7)

const numOf = (model: CardModel): CellOut => (model.kind === 'ok' && model.num !== null ? { kind: 'num', value: model.num.value } : null)
const share = (part: number, whole: number): CellOut => (whole <= 0 ? null : { kind: 'num', value: (part * 100) / whole })
/** 값이 가장 큰 것(같으면 앞). 가장 큰 값이 0이면 고르지 않는다 */
function topOf<T>(list: readonly T[], valueOf: (one: T) => number): T | null {
  let best: T | null = null
  for (const one of list) if (valueOf(one) > (best === null ? 0 : valueOf(best))) best = one
  return best
}

const ago = (data: BoardData, months: number) => addMonths(monthOf(data.period.today), -months)
/** month의 값. noted = 줄 작은 글의 달 — 다르면 그 달을 적는다 */
const inMonth = (out: CellOut, month: string | undefined, noted: string): CellOut =>
  out?.kind !== 'num' || month === undefined || month === noted ? out : { ...out, small: `${Number(month.slice(5))}월` }
const monthsOf = (data: BoardData) => Object.entries(data.slices.retention.months).sort(([a], [b]) => (a < b ? -1 : 1))

/** 묶음마다 세는 세 장(c41 · c30 · c31): 셀 자료는 있는데 의원이 만든 묶음이 없으면 모델은 '환자가 없어요'라고 하므로 까닭을 바로 낸다 */
const NO_GROUPS: CellOut = { kind: 'why', why: '묶음 없음' }
const groupless = (data: BoardData, known: boolean) => known && data.clinic.groups.length === 0

/** c29 7일 안 ÷ 다시 온 신환(모델 막대의 마지막 칸 = 아직 안 온 신환) */
function soonCell({ model }: CellInput): CellOut {
  if (model.kind !== 'ok' || model.viz?.kind !== 'bars') return null
  const back = model.viz.values.slice(0, -1).map((n) => n ?? 0)
  return share(back[0] ?? 0, back.reduce((sum, n) => sum + n, 0))
}

/** c41 간격 건수가 가장 많은 묶음의 보통 걸린 날 */
function gapCell({ data }: CellInput): CellOut {
  const gaps = data.slices.retention.totals?.gaps.all ?? null
  if (groupless(data, gaps !== null)) return NO_GROUPS
  const rows = data.clinic.groups.flatMap((group) => {
    const one = gaps?.[group.key]
    return one === undefined || one.median === null ? [] : [{ name: group.name, median: one.median, gaps: one.gaps }]
  })
  const top = topOf(rows, (one) => one.gaps)
  return top === null ? null : { kind: 'text', big: top.name, small: FMT.daysOne(top.median) }
}

/** c30 30일 안에 또 받은 비율이 가장 높은 묶음(모델 표의 마지막 칸, 모델이 쓴 무리 그대로) */
function againCell({ data, model }: CellInput): CellOut {
  if (groupless(data, data.slices.retention.totals !== null)) return NO_GROUPS
  const rows = model.kind === 'ok' ? model.table.rows : []
  const top = topOf(rows, (row) => Number.parseFloat(String(row.at(-1) ?? 0)))
  return top === null ? null : { kind: 'text', big: String(top[0]), small: `${top.at(-1)}가 또 받음` }
}

/** c31 신환이 가장 많은 묶음에서 세 번 넘게 받은 비율 */
function timesCell({ data }: CellInput): CellOut {
  const { dropoff, totals } = data.slices.retention
  const lines = dropoff ?? totals?.dropoff.all ?? null
  if (groupless(data, lines !== null)) return NO_GROUPS
  const rows = data.clinic.groups.flatMap((group) => (lines ?? []).filter((line) => line.group === group.key).map((line) => ({ name: group.name, line })))
  const top = topOf(rows, ({ line }) => line.n)
  return top === null ? null : { kind: 'text', big: top.name, small: `신환의 ${FMT.pct((top.line.atLeast[2] * 100) / top.line.n)}` }
}

/** c34 같은 분 ÷ 다시 온 신환. 최근 30일은 모델처럼 30일이 지난 무리(앞 30일)로 센다 */
function sameDoctorCell({ data, model }: CellInput): CellOut {
  const fates = data.slices.retention.totals?.fates
  if (model.kind !== 'ok' || fates === undefined || data.slices.people?.single === true) return null
  const rows = (data.period.key === 'q30d' ? fates.prev : fates.cur)?.all ?? []
  const same = rows.reduce((sum, row) => sum + row.same, 0)
  return share(same, rows.reduce((sum, row) => sum + row.other, same))
}

/** c32 모델이 고른 달 = 다음 달 말까지 다 지난 마지막 달 */
const onceCell = ({ data, model }: CellInput): CellOut =>
  inMonth(numOf(model), monthsOf(data).findLast(([month, one]) => month <= ago(data, 1) && one.follow !== null && !one.follow.all.partial && one.follow.all.fresh > 0)?.[0], ago(data, 2))

/** c35 · c36 모델이 고른 달 = 다 찬 마지막 달 */
const flowCell = ({ data, model }: CellInput): CellOut =>
  inMonth(numOf(model), monthsOf(data).findLast(([, one]) => one.flow !== null && !one.flow.partial)?.[0], ago(data, 1))

/** c33 모델 네 칸의 첫 칸(늘 지난달 신환) */
function backCell({ model }: CellInput): CellOut {
  const first = model.kind === 'ok' && model.viz?.kind === 'stat4' ? model.viz.cells[0] : undefined
  return first === undefined ? null : { kind: 'num', value: first.num.value }
}

/**
 * c37 모델이 고른 달 = 보는 기간에서 다음 달까지 다 지난 마지막 첫 내원 달. 보는 기간에 그런 달이 없으면
 * (지난달 · 최근 7일 · 최근 30일은 늘 그렇다) 줄 작은 글의 달인 지지난달을 달 숫자에서 쓴다
 */
function stayCell({ data, model }: CellInput): CellOut {
  if (model.kind !== 'ok') return null
  const noted = ago(data, 2)
  const { from, to } = data.period.range
  const known = monthsOf(data).filter(([, one]) => one.cohort !== null && one.cohort.n > 0 && one.cohort.after[0] !== null)
  const [month, shown] = known.findLast(([month]) => month >= monthOf(from) && month <= monthOf(to)) ?? known.find(([month]) => month === noted) ?? []
  return inMonth(share(shown?.cohort?.after[0] ?? 0, shown?.cohort?.n ?? 0), month, noted)
}

/** c38 끊긴 환자가 가장 많은 마지막 치료(모델 막대 첫 줄) */
function lastRxCell({ model }: CellInput): CellOut {
  const first = model.kind === 'ok' && model.viz?.kind === 'hbars' ? model.viz.rows[0] : undefined
  return first === undefined ? null : { kind: 'text', big: first.label, small: `끊긴 환자의 ${FMT.pct(first.value)}` }
}

// BOARD_ITEMS 차례. 의사랑은 모두 안 된다
export const RETENTION_SPECS: readonly CardSpec[] = [
  { id: 'c28', shape: 'num', dir: 1, note: () => '30일 안에 다시 온 신환', fmt: FMT.pct, snap: false, old: 'month', uis: false, cell: ({ model }) => numOf(model) },
  { id: 'c29', shape: 'num', dir: 1, note: () => '다시 온 신환 가운데 7일 안', fmt: FMT.pct, snap: false, old: 'month', uis: false, cell: soonCell },
  { id: 'c41', shape: 'text', dir: 0, note: () => '다음에 받기까지 보통', snap: true, old: 'no', uis: false, cell: gapCell },
  { id: 'c30', shape: 'text', dir: 0, note: () => '30일 안에 가장 많이 또 받는 치료', snap: true, old: 'no', uis: false, cell: againCell },
  { id: 'c31', shape: 'text', dir: 0, note: () => '3번 넘게 받은 신환', snap: true, old: 'no', uis: false, cell: timesCell },
  { id: 'c32', shape: 'num', dir: -1, note: ({ before }) => `${before} 신환 가운데`, fmt: FMT.pct, snap: false, months: true, old: 'today', uis: false, cell: onceCell },
  { id: 'c33', shape: 'num', dir: 1, note: () => '다음 달 말까지 다시 온 신환', fmt: FMT.pct, snap: false, months: true, old: 'today', uis: false, cell: backCell },
  { id: 'c34', shape: 'num', dir: 0, note: () => '같은 원장님께 다시 온 신환', fmt: FMT.pct, snap: true, old: 'no', uis: false, single: 'blank', cell: sameDoctorCell },
  { id: 'c35', shape: 'num', dir: 1, note: () => '최근 90일 안에 온 환자', fmt: FMT.people, snap: false, months: true, old: 'today', uis: false, cell: flowCell },
  { id: 'c38', shape: 'text', dir: 0, note: () => '끊기기 전에 가장 많이 받은 치료', snap: true, old: 'no', uis: false, cell: lastRxCell },
  { id: 'c36', shape: 'num', dir: -1, note: ({ last }) => `${last}에 끊긴 환자`, fmt: FMT.people, snap: false, months: true, old: 'today', uis: false, cell: flowCell },
  { id: 'c37', shape: 'num', dir: 1, note: ({ before }) => `${before} 신환 가운데 다음 달에도 온`, fmt: FMT.pct, snap: true, old: 'no', uis: false, cell: stayCell },
  { id: 'c39', shape: 'num', dir: 1, note: () => '예약 날 앞뒤 3일 안에 옴', fmt: FMT.pct, snap: true, old: 'no', uis: false, cell: ({ model }) => numOf(model) },
  { id: 'c40', shape: 'num', dir: 1, note: () => '14일 안에 다시 온 환자', fmt: FMT.pct, snap: true, old: 'no', uis: false, cell: ({ model }) => numOf(model) },
]
