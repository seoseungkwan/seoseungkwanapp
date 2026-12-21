import type { BoardData } from '@/components/stats/board/collect'
import type { PeopleSlice } from '@/components/stats/board/collect/people'
import { cardModel } from '@/components/stats/board/models'
import type { BlockData } from '@/components/stats/board/models/people'
import { itemById } from '@/components/stats/board/registry'
import { injPct } from '@/components/stats/report/injWeekText'
import { sunapPct } from '@/components/stats/sunapView'
import { addMonths, compareYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import type { InjCell } from '@/types/injWeek'
import type { BoardCtx, CardModel, GroupPick, Num, RatesData } from '@/types/statsBoard'
import { FMT } from '../fmt'
import { whyOf } from '../reasons'
import type { CardSpec, CellInput, CellOut } from '../types'

// 의원 비교 원장님 15장의 칸 값(spec compare-all design.md §7 '원장님 15'). 큰 숫자가 있는 카드는 통계 탭 모델의 그 숫자를,
// 없는 카드만 모델 그림 · 표와 원장님 합계 조각에 이미 있는 값에서 고르거나 나눈다. 값을 못 내면 null(까닭은 reasons.ts가 모델 글로 찾는다).
// 원장님이 한 분인 의원: 여덟 장(show)은 people.single만 거짓으로 바꾼 사본으로 같은 모델을 다시 불러 값과 그림을 얻고(통계 탭 모델은 그대로),
// 일곱 장(blank)은 비운다. 원장님 줄 이름 '진료의 미지정'은 원장님으로 세지 않는다.
// 통계 탭이 반올림해 적는 비율 셋(c51 · c55 · c54)은 그 셈의 글 값을 쓴다 — 펼친 카드와 같은 숫자.
// 옛 통계 화면 되살리기(spec stats-restore AC-17706.3 · AC-17708.5): 원장님 한 분 병원 51은 통계 탭 모델(병원 전체 Block 다섯 줄)을 그대로 쓰고,
// 53c는 그림 자리가 나눠 보기 부품이라 묶음 탭 그림을 alt에서 읽는다

const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }

type Of<K extends CardModel['kind']> = Extract<CardModel, { kind: K }>
/** 모델이 그려진 카드의 입력. p = 원장님 합계 조각 */
type Shown = { data: BoardData; p: PeopleSlice; model: Of<'ok'> }

const numOf = ({ model }: Shown): CellOut => (model.num === null ? null : { kind: 'num', value: model.num.value })
const share = (part: number, whole: number): CellOut => (whole > 0 ? { kind: 'num', value: (part * 100) / whole } : null)
/** 통계 탭 비율 글('66.7%' · '–')의 값 */
function textShare(text: string): CellOut {
  const value = Number.parseFloat(text)
  return Number.isFinite(value) ? { kind: 'num', value } : null
}
const sum = (list: readonly number[]) => list.reduce((all, n) => all + n, 0)
const sumOf = <T>(list: readonly T[], valueOf: (one: T) => number) => sum(list.map(valueOf))
/** 값이 가장 큰 것(같으면 앞). 가장 큰 값이 0이면 고르지 않는다 */
function topOf<T>(list: readonly T[], valueOf: (one: T) => number): T | null {
  let best: T | null = null
  for (const one of list) if (valueOf(one) > (best === null ? 0 : valueOf(best))) best = one
  return best
}
const named = (name: string) => name !== NO_DOCTOR
const dayText = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`

// ── 원장님 한 분 ──────────────────────────────────────────

type Card = Pick<CardSpec, 'id' | 'shape' | 'dir' | 'note' | 'fmt'> & { value: (shown: Shown) => CellOut }
/** 모두 고른 기간 저장본이 있어야 하고, 의사랑 · 옛 달에서는 안 된다 */
const BASE = { snap: true, old: 'no', uis: false } as const

const isSingle = (data: BoardData) => data.slices.people.single
const valueOf = (value: Card['value'], data: BoardData, model: CardModel): CellOut => (model.kind === 'ok' ? value({ data, p: data.slices.people, model }) : null)

/** 원장님이 한 분이면 비우는 카드(모델이 낸 '원장님 한 분' 글이 까닭이 된다) */
const blank = ({ value, ...card }: Card): CardSpec => ({
  ...BASE,
  ...card,
  single: 'blank',
  cell: ({ data, model }) => (isSingle(data) ? null : valueOf(value, data, model)),
})

/** 원장님 한 분 표시만 뺀 사본 */
const openedOf = (data: BoardData): BoardData => ({ ...data, slices: { ...data.slices, people: { ...data.slices.people, single: false } } })
const reopen = ({ item, data }: CellInput): CardModel => cardModel(item, openedOf(data), CTX)

/** 원장님이 한 분이어도 값을 내는 카드. one = 그때 그릴 모델(없으면 같은 모델을 사본으로 다시 부른다) */
function show({ value, ...card }: Card, one: (input: CellInput) => CardModel = reopen): CardSpec {
  const spec: CardSpec = {
    ...BASE,
    ...card,
    single: 'show',
    view: (input) => (isSingle(input.data) ? one(input) : input.model),
    cell: (input) => {
      if (!isSingle(input.data)) return valueOf(value, input.data, input.model)
      const model = one(input)
      const out = valueOf(value, openedOf(input.data), model)
      if (out !== null) return out
      // 원래 모델의 글은 '원장님 한 분'이라 null로 두면 까닭이 틀린다 — 다시 부른 모델의 글로 찾는다
      const why = whyOf({ spec, saved: 'ready', hasDays: true, out, model })
      return why === null ? null : { kind: 'why', ...why }
    },
  }
  return spec
}

const onlyNumber = (num: Num | null): CardModel => ({ kind: 'ok', num, phrase: null, delta: null, viz: null, alt: null, compare: null, table: { head: [], rows: [], lefts: [] }, tags: [] })

/** c24 한 분: 저장본에 원장님 표가 없어 그 기간 신환(c18 숫자). 그림 없음 */
function newPatientsOfOne({ data }: CellInput): CardModel {
  const model = cardModel(itemById('c18')!, data, CTX)
  return model.kind === 'ok' ? onlyNumber(model.num) : model
}
/** c51 모델이 원장님 한 분 병원 병원 전체 Block 다섯 줄(c51:block)이면 그 자료, 아니면 null */
function blockOf(model: CardModel): BlockData | null {
  if (model.kind !== 'ok' || model.viz?.kind !== 'custom' || model.viz.key !== 'c51:block') return null
  return model.viz.data as BlockData
}
/**
 * c51 한 분: 통계 탭 모델이 병원 전체 Block 다섯 줄(stats-restore AC-17706.3)이면 그 모델 그대로(숫자 · 그림 모두).
 * 묶음이 없거나 · 안 불러왔거나 · 전환 수가 없어 원장님 한 분 글이면 그 표시만 뺀 모델(진짜 까닭 글)
 */
const blockOfOne = (input: CellInput): CardModel => (blockOf(input.model) === null ? reopen(input) : input.model)

// ── 카드 값 ──────────────────────────────────────────────

/** c24 신환 합 ÷ 원장님 수. 원장님 표가 없으면(한 분) 그 숫자 그대로 */
function newPerDoctor(shown: Shown): CellOut {
  const doctors = shown.p.doctors?.rows.filter((row) => named(row.label)).length ?? 1
  const out = numOf(shown)
  return out?.kind !== 'num' || doctors === 0 ? null : { ...out, value: out.value / doctors }
}

/** c56 원장님들 매출 합 ÷ 진료일 합(만 원). 모델 막대와 같은 원장님(진료한 날이 있는 분) */
function perDoctorDay({ p }: Shown): CellOut {
  const docs = (p.docs ?? []).filter((doc) => named(doc.name) && doc.days > 0)
  const days = sumOf(docs, (doc) => doc.days)
  return days === 0 ? null : { kind: 'num', value: sumOf(docs, (doc) => doc.amount ?? 0) / days / 10_000 }
}

/** c59 모델 막대에서 비율이 가장 높은 원장님 */
function topNonPay({ model }: Shown): CellOut {
  const top = model.viz?.kind === 'hbars' ? topOf(model.viz.rows, (row) => row.value) : null
  return top === null ? null : { kind: 'text', big: top.label, small: top.text }
}

/** c50 모델 매출 네 칸(만 원)에서 가장 큰 원장님 */
function topSales({ model }: Shown): CellOut {
  const top = model.alt?.kind === 'stat4' ? topOf(model.alt.cells, (cell) => cell.num.value) : null
  return top === null ? null : { kind: 'text', big: top.label, small: FMT.man(top.num.value) }
}

/** c51 합계 줄의 신환 중 Block. 원장님 한 분 병원은 병원 전체 Block 첫 줄(신환+Block)의 글 값 — 통계 탭과 같은 숫자(소수 첫째 아래 버림) */
function blockShare({ p, model }: Shown): CellOut {
  const block = blockOf(model)
  if (block !== null) return textShare(block.top[0]?.value ?? '')
  return p.sunap.state === 'ready' ? textShare(sunapPct(p.sunap.total.first_block, p.sunap.total.first_n)) : null
}

/** c52 줄 작은 글의 달(지지난달)의 합. 그 달을 못 세면 말일까지 다 센 마지막 달(신환이 있는 달)을 세고 그 달을 적는다 */
function onceShare({ data, p }: Shown): CellOut {
  const rows = (p.once?.all ?? []).map((row) => ({ ...row, fresh: sumOf(row.docs, (doc) => doc.newPatients ?? 0) })).filter((row) => row.settled && row.fresh > 0)
  const noted = addMonths(monthOf(data.period.today), -2)
  const pick = rows.find((row) => row.month === noted) ?? rows.reduce<(typeof rows)[number] | null>((best, row) => (best === null || row.month > best.month ? row : best), null)
  if (pick === null) return null
  const out: CellOut = { kind: 'num', value: (sumOf(pick.docs, (doc) => doc.once ?? 0) * 100) / pick.fresh }
  return pick.month === noted ? out : { ...out, small: `${Number(pick.month.slice(5))}월` }
}

/** c60 매출 목표가 있는 원장님 가운데 채운 분(모델처럼 만 원까지 버려 견준다) */
function goalsMet({ p }: Shown): CellOut {
  const man = (won: number) => Math.trunc(won / 10_000)
  const rows = p.goals.rows.filter((row) => man(row.goal.revenue ?? 0) > 0)
  if (rows.length === 0) return { kind: 'why', why: '목표 없음' }
  const met = rows.filter((row) => man(row.cur?.amount ?? 0) >= man(row.goal.revenue ?? 0))
  return { kind: 'text', big: `${rows.length}분 중 ${met.length}분` }
}

/** c53a 첫 묶음: 보는 기간에서 다 찬 마지막 달(30일이 지난 날이 있는 달)의 30일 안 ÷ 센 날 */
function backAfterCare({ data, p }: Shown): CellOut {
  const { range, today } = data.period
  const done = (p.doctorRx?.view.bases[0]?.interval.visit.month.slice(-6) ?? []).findLast(({ key, value }) => {
    const end = monthRange(key).to
    return compareYmd(end, range.to) <= 0 && compareYmd(end, today) < 0 && sum(value.counted) > 0
  })
  return done === undefined ? null : share(sum(done.value.d30), sum(done.value.counted))
}

/** c53b 모든 신환 줄의 30일 안 ÷ 신환 */
function freshBack({ p }: Shown): CellOut {
  const row = p.doctorRx?.view.fresh.find((one) => one.line === null)
  return row === undefined ? null : share(sum(row.d30.within.sum), sum(row.d30.cohort.sum))
}

/** c53c 모델 탭(묶음)마다 원장님 막대의 가장 큰 값 − 가장 작은 값이 가장 큰 묶음. 그림 자리는 나눠 보기 부품이라 지금 묶음 탭 그림(alt)에서 읽는다 */
function widestRx({ model }: Shown): CellOut {
  const tabs = model.alt?.kind === 'tabs' ? model.alt.tabs : []
  const spreads = tabs.flatMap(({ name, viz }) => {
    const rates = viz.kind === 'hbars' ? viz.rows.map((row) => row.value) : []
    return rates.length < 2 ? [] : [{ name, max: Math.max(...rates), min: Math.min(...rates) }]
  })
  const top = topOf(spreads, (one) => one.max - one.min)
  return top === null ? null : { kind: 'text', big: top.name, small: `100건에 ${FMT.count(top.max)} · ${FMT.count(top.min)}` }
}

/** c53d 펼쳐 보기. 양 자료가 없는 답(도우미 0.17.0 앞)과 골라 둔 약이 없는 의원만 비운다 */
function doseOpen({ p }: Shown): CellOut {
  const view = p.doctorRx?.view
  if (view?.hasDose === false) return { kind: 'why', why: '도우미 옛 판' }
  return view?.dose.length === 0 ? { kind: 'why', why: '셀 것 없음' } : null
}

/** 모델이 고른 첫 묶음 이름([묶음 고르기]의 처음 값) */
const firstGroup = (pick: GroupPick | undefined) => pick?.chosen[0]

/** c55 첫 묶음 탭의 병원 전체 줄 신환 비율 */
function freshCare({ model }: Shown): CellOut {
  if (model.viz?.kind !== 'tabs') return null
  const first = model.viz.tabs[0]?.viz
  if (first?.kind !== 'custom') return null
  const value = (first.data as RatesData).rows.find((row) => row.total)?.fresh.value ?? null
  return value === null ? null : { kind: 'num', value, title: firstGroup(model.viz.pick) }
}

/** c54 첫 묶음: 끝난 주 가운데 환자가 온 마지막 주의 원장님 합(신환 + 재진) */
function weekCare({ data, p, model }: Shown): CellOut {
  const name = model.viz?.kind === 'tabs' ? firstGroup(model.viz.pick) : undefined
  const months = p.inj?.find((group) => group.name === name)?.weeks ?? []
  const weeks = months.flatMap((month) =>
    month.weeks.flatMap((span, i) => {
      if (!span.loaded || compareYmd(span.to, data.period.today) >= 0) return []
      const cells = month.doctors.map((doctor) => doctor.weeks[i] ?? null).filter((cell): cell is InjCell => cell !== null)
      const all = sumOf(cells, (cell) => cell.fresh + cell.again)
      return all === 0 ? [] : [{ ...span, all, care: sumOf(cells, (cell) => cell.freshInj + cell.againInj) }]
    }),
  )
  const last = weeks.sort((a, b) => compareYmd(a.from, b.from)).at(-1)
  const out = last === undefined ? null : textShare(injPct((last.care * 100) / last.all))
  return last === undefined || out?.kind !== 'num' ? null : { ...out, title: `${name} · ${dayText(last.from)}–${dayText(last.to)}` }
}

/** c57 모델 표(원장님 × 시각, 하루 평균 접수)에서 가장 큰 칸 */
function busiest({ model }: Shown): CellOut {
  const { head, rows } = model.table
  const top = topOf(
    rows.flatMap(([doctor, ...cells]) => cells.map((n, i) => ({ name: `${doctor} · ${head[i + 1]}`, n: Number(n) }))),
    (one) => one.n,
  )
  return top === null ? null : { kind: 'text', big: top.name, small: `하루 ${FMT.countOne(top.n)}` }
}

// BOARD_ITEMS 차례
export const PEOPLE_SPECS: readonly CardSpec[] = [
  show({ id: 'c24', shape: 'num', dir: 1, note: () => '원장님 한 분당 신환', fmt: FMT.people, value: newPerDoctor }, newPatientsOfOne),
  show({ id: 'c56', shape: 'num', dir: 1, note: () => '원장님 한 분 하루 평균', fmt: FMT.man, value: perDoctorDay }),
  show({ id: 'c58', shape: 'num', dir: 1, note: () => '6달 넘게 꾸준히 오는 환자', fmt: FMT.people, value: numOf }),
  blank({ id: 'c59', shape: 'text', dir: 0, note: () => '비급여가 가장 높은 원장님', value: topNonPay }),
  blank({ id: 'c50', shape: 'text', dir: 0, note: () => '매출이 가장 많은 원장님', value: topSales }),
  show({ id: 'c51', shape: 'num', dir: 1, note: () => '신환 가운데 Block 받은', fmt: FMT.pct, value: blockShare }, blockOfOne),
  show({ id: 'c52', shape: 'num', dir: -1, note: ({ before }) => `${before} 신환 가운데 한 번만`, fmt: FMT.pct, value: onceShare }),
  show({ id: 'c60', shape: 'text', dir: 0, note: () => '매출 목표를 채운 원장님', value: goalsMet }),
  blank({ id: 'c53a', shape: 'num', dir: 1, note: () => '치료 받은 환자 가운데', fmt: FMT.pct, value: backAfterCare }),
  blank({ id: 'c53b', shape: 'num', dir: 1, note: () => '30일 안 · 원장님들 평균', fmt: FMT.pct, value: freshBack }),
  blank({ id: 'c53c', shape: 'text', dir: 0, note: () => '원장님끼리 차이가 가장 큰 치료', value: widestRx }),
  blank({ id: 'c53d', shape: 'open', dir: 0, note: () => '의원마다 골라 둔 약의 총 투여량', value: doseOpen }),
  show({ id: 'c55', shape: 'num', dir: 1, note: () => '신환 가운데 그날 치료 받은', fmt: FMT.pct, value: freshCare }),
  show({ id: 'c54', shape: 'num', dir: 1, note: () => '지난주에 주사 받은 환자', fmt: FMT.pct, value: weekCare }),
  blank({ id: 'c57', shape: 'text', dir: 0, note: () => '가장 바쁜 원장님과 시각', value: busiest }),
]
