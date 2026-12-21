import { cellNumber } from '@/components/stats/board/format'
import { c43Blank, type C43Data, type C48Data } from '@/components/stats/board/models/rx'
import { codeKey } from '@/components/stats/view'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import type { CardModel } from '@/types/statsBoard'
import { FMT } from '../fmt'
import type { CardSpec, CellInput, CellOut } from '../types'

// 의원 비교 칸 값 — 진료·처방 9장(spec compare-all design.md §7 진료·처방). 차례는 통계 탭 목록(itemsOf('rx'))과 같다.
// 값은 통계 탭 카드 모델이 낸 그림 · 표 · 글에서 고른다(비율은 모델이 이미 버린 값). 모델이 빈 글이면 null을 내고 까닭은 reasons.ts가 찾는다.
// 묶음으로 세는 카드는 처방 묶음이 하나도 없으면 묶음 없음이다(모델은 빈 표나 '셀 것 없음'으로 보인다)

const NO_GROUPS: CellOut = { kind: 'why', why: '묶음 없음' }
const NOT_SAVED: CellOut = { kind: 'why', why: '저장 안 됨' }
const NOTHING: CellOut = { kind: 'why', why: '셀 것 없음' }

const hasNoGroups = ({ data }: CellInput) => data.clinic.groups.length === 0
/** 비율(%) → '100번 중 n번'(버림) */
const outOf100 = (pct: number) => `100번 중 ${Math.trunc(pct)}번`

/** 가장 큰 양수의 자리(같으면 앞). 없으면 −1 */
function topIndex(values: readonly (number | null)[]): number {
  let top = -1
  values.forEach((value, i) => {
    if (value !== null && value > (top < 0 ? 0 : (values[top] ?? 0))) top = i
  })
  return top
}

/** cRX: 펼쳐 보기. 묶음이 없으면 보여 줄 줄이 없다 */
const overview = (input: CellInput): CellOut => (input.model.kind === 'ok' && hasNoGroups(input) ? NO_GROUPS : null)

/**
 * 42: 모델 표의 {비교}보다 칸('▲ +5.1%') 가운데 가장 많이 늘어난 묶음. 늘어난 것이 없으면 셀 것 없음.
 * 칸은 머리 이름으로 찾는다 — 두 비교 조건이면 그 뒤에 '작년 같은 달보다' 칸이 붙고(stats-restore AC-17701.5), 비교 칸은 늘 '…보다' 칸 가운데 첫째다
 */
function mostGrown(input: CellInput): CellOut {
  const { model } = input
  if (model.kind !== 'ok') return null
  if (hasNoGroups(input)) return NO_GROUPS
  const at = model.table.head.findIndex((name) => name.endsWith('보다'))
  if (at < 0) return null
  const rows = model.table.rows.map((row) => ({ name: String(row[0]), pct: cellNumber(String(row[at] ?? '').replace(/^▲ /, '')) }))
  const top = rows[topIndex(rows.map((row) => row.pct))]
  return top === undefined || top.pct === null ? null : { kind: 'text', big: top.name, small: FMT.pctSigned(top.pct) }
}

/** 45: 막대 가운데 가장 긴 묶음과 그 글('1,234건') */
function mostDone(input: CellInput): CellOut {
  const { model } = input
  if (model.kind !== 'ok') return null
  if (hasNoGroups(input)) return NO_GROUPS
  const rows = model.viz?.kind === 'hbars' ? model.viz.rows : []
  const top = rows[topIndex(rows.map((row) => row.value))]
  return top === undefined ? null : { kind: 'text', big: top.label, small: top.text }
}

/**
 * 46: 달 조각의 마지막 다 찬 달 값(모델 큰 숫자). 그 달이 지난달이 아니면 작은 글에 그 달(AC-12509.7).
 * 다 찬 달이 하나도 없으면 모델은 고른 기간 값을 대신 내는데, 줄 작은 글이 지난달이라 쓰지 않는다
 */
function plainShare({ model, data }: CellInput): CellOut {
  if (model.kind !== 'ok') return null
  const full = data.slices.rx.months.filter((one) => !one.partial && one.all !== null && one.all.visits > 0).at(-1)
  if (full === undefined || model.num === null) return NOT_SAVED
  const isLast = full.month === addMonths(monthOf(data.period.today), -1)
  return { kind: 'num', value: model.num.value, ...(isLast ? {} : { small: `${Number(full.month.slice(5, 7))}월` }) }
}

/** 43: 펼쳐 보기. 그 의원이 골라 둔 처방이 없으면 셀 것 없음 */
const picked = ({ model, picks }: CellInput): CellOut => (model.kind === 'ok' && picks.length === 0 ? NOTHING : null)

/** 43 펼친 표: 모델 줄에서 그 의원이 고른 처방만 고른 차례로(통계 탭 부품과 같은 고르기). 그 기간에 없는 처방은 0건 */
function pickedView({ model, picks }: CellInput): CardModel {
  if (model.kind !== 'ok' || model.viz?.kind !== 'custom') return model
  const all = model.viz.data as C43Data
  const byCode = new Map(all.rows.map((row) => [codeKey(row.code), row]))
  // 신환율 · 재진율 · 비교 칸(하나 또는 작년 같은 달까지 둘)은 비어 있다 — 머리 칸 수와 같다(rx-pick-yoy AC-17604.3 · stats-restore AC-17702.1)
  const rows = picks.map(({ code, name }) => byCode.get(codeKey(code)) ?? c43Blank(all.head, { code, name }))
  const table = { head: all.head, rows: rows.map((row) => row.cells), lefts: [0, 1], rowKeys: rows.map((row) => `code:${row.code}`) }
  const data: C43Data = { head: all.head, rows }
  return { ...model, viz: { ...model.viz, data, fallback: table }, table }
}

/** 44: 모델 표(줄 = 그 치료를 받은 날, 칸 = 함께 받은 치료 %)에서 가장 큰 칸 */
function together(input: CellInput): CellOut {
  const { model } = input
  if (model.kind !== 'ok') return null
  if (hasNoGroups(input)) return NO_GROUPS
  const cells = model.table.rows.flatMap((row) => row.slice(1).map((cell, i) => ({ pair: `${row[0]} + ${model.table.head[i + 1]}`, pct: cellNumber(cell) })))
  const top = cells[topIndex(cells.map((cell) => cell.pct))]
  return top === undefined || top.pct === null ? null : { kind: 'text', big: top.pair, small: outOf100(top.pct) }
}

/** 47: 모델이 몫이 큰 차례로 세운 막대의 첫 줄('A → B'). 저장본은 있는데 묶음이 없으면 모델 글 대신 묶음 없음 */
function changed(input: CellInput): CellOut {
  const { model, data } = input
  if (data.slices.rx.totals !== null && hasNoGroups(input)) return NO_GROUPS
  const top = model.kind === 'ok' && model.viz?.kind === 'hbars' ? model.viz.rows[0] : undefined
  return top === undefined ? null : { kind: 'text', big: top.label, small: `신환의 ${top.text}` }
}

/** 48: 환자가 가장 많은 부위(기타 뺌) ÷ 모든 부위 환자 */
function topPart({ model }: CellInput): CellOut {
  if (model.kind !== 'ok' || model.viz?.kind !== 'custom') return null
  const { rows } = model.viz.data as C48Data
  const top = rows.find((row) => row.key !== 'part:other')
  const whole = rows.reduce((n, row) => n + row.value, 0)
  return top === undefined || whole <= 0 ? null : { kind: 'text', big: top.label, small: `환자의 ${FMT.pct((top.value / whole) * 100)}` }
}

/** 49 모델 첫 글: 다른 부위와 차이가 가장 큰 칸(부위 · 묶음 · 그 부위 내원의 몇 %) */
const PART_PHRASE = /^(.+) 환자는 다른 부위보다 (.+)[을를] 더 많이 받아요 \(내원의 ([\d.]+)%\)$/
function partTreatment(input: CellInput): CellOut {
  const { model } = input
  if (model.kind !== 'ok') return null
  if (hasNoGroups(input)) return NO_GROUPS
  const found = PART_PHRASE.exec(model.phrase ?? '')
  return found === null ? null : { kind: 'text', big: `${found[1]} · ${found[2]}`, small: outOf100(Number(found[3])) }
}

export const SPECS: readonly CardSpec[] = [
  { id: 'cRX', shape: 'open', dir: 0, note: () => '처방마다 환자 · 매출 · 다시 옴', snap: true, old: 'no', uis: false, cell: overview },
  { id: 'c42', shape: 'text', dir: 0, note: ({ prevName }) => `${prevName}보다 가장 늘어난 치료`, snap: false, old: 'month', uis: false, cell: mostGrown },
  { id: 'c45', shape: 'text', dir: 0, note: () => '가장 많이 한 치료', snap: false, old: 'month', uis: false, cell: mostDone },
  { id: 'c46', shape: 'num', dir: -1, note: ({ last }) => `${last} 내원 가운데`, fmt: FMT.pct, snap: false, months: true, old: 'today', uis: false, cell: plainShare },
  { id: 'c43', shape: 'open', dir: 0, note: () => '의원마다 골라 둔 처방 코드 건수', snap: false, old: 'month', uis: false, cell: picked, view: pickedView },
  { id: 'c44', shape: 'text', dir: 0, note: () => '같은 날 가장 자주 함께 받는 치료', snap: true, old: 'no', uis: false, cell: together },
  { id: 'c47', shape: 'text', dir: 0, note: () => '가장 많은 바꿈(첫날 → 다음 번)', snap: true, old: 'no', uis: false, cell: changed },
  { id: 'c48', shape: 'text', dir: 0, note: () => '가장 많은 부위', snap: true, old: 'no', uis: false, cell: topPart },
  { id: 'c49', shape: 'text', dir: 0, note: () => '다른 부위보다 많이 받는 치료', snap: true, old: 'no', uis: false, cell: partTreatment },
]
