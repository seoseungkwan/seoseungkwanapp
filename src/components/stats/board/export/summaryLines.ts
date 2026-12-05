import type { BoardCtx, BoardItem, BoardPeriod, CardModel } from '@/types/statsBoard'
import type { BoardData } from '../collect'
import { deltaView, NONE, numParts, rxName } from '../format'
import { cardModel } from '../models'
import { itemById } from '../registry'

// 받는 HTML 머리의 '핵심 요약' 4줄(spec stats-board AC-10022.3 · AC-10022.4, 시안 report.html cover).
// 1 총매출(c1) · {비교}보다 변화 / 2 신환(c18) 변화 · 30일 안에 다시 온 신환(c28) / 3 묶음별(c42) 비교 칸의 가장 많이 늘어난 처방 · 가장 많이 준 처방 /
// 4 살펴볼 것: 한 번만 온 신환(c32) · 카드 31 머리 글에 '{k}번째 치료에'가 있으면 '{k}번째 치료에 안 온 신환이 가장 많아요'(AC-10034.7). 따로 셈하지 않고 카드 모델을 다시 읽어 카드와 숫자가 늘 같다.
// 거르기는 그 카드가 따를 수 있는 것만 쓴다(따를 수 없으면 전체). 없는 숫자는 –

export type LinePart = { text: string; strong?: boolean; tone?: 'good' | 'bad' | 'flat' }
export type SummaryLine = LinePart[]

type Ok = Extract<CardModel, { kind: 'ok' }>

export const lineText = (line: SummaryLine): string => line.map((part) => part.text).join('')

const monthLike = (period: BoardPeriod) => period.key === 'this' || period.key === 'last' || period.key.startsWith('m')

/** 비교 이름: 바로 전 기간이면 그 이름, 작년이면 '작년 같은 달'(달) · '작년 같은 때'(그 밖). 올해 누적은 늘 바로 전(작년 같은 때) */
export function compareName(period: BoardPeriod, cmp: BoardCtx['cmp']): string {
  if (cmp === 'prev' || period.key === 'ytd') return period.prevName
  return monthLike(period) ? '작년 같은 달' : '작년 같은 때'
}

/** 거르기 이름: '원장 A × 도수치료', 거르기가 없으면 빈 글 */
export function filterName(data: BoardData, ctx: BoardCtx, codeNames?: Readonly<Record<string, string>>): string {
  const parts: string[] = []
  if (ctx.doc !== null) parts.push(data.clinic.doctors.find((one) => one.code === ctx.doc)?.name ?? ctx.doc)
  if (ctx.rx.kind !== 'all') parts.push(rxName(ctx.rx, data.clinic.groups, codeNames))
  return parts.join(' × ')
}

const follow = (item: BoardItem, ctx: BoardCtx): BoardCtx => ({ ...ctx, rx: item.rx ? ctx.rx : { kind: 'all' }, doc: item.doc ? ctx.doc : null })

function okOf(id: string, data: BoardData, ctx: BoardCtx): Ok | null {
  const item = itemById(id)
  if (item === undefined) return null
  try {
    const model = cardModel(item, data, follow(item, ctx))
    return model.kind === 'ok' ? model : null
  } catch {
    return null
  }
}

function numOf(model: Ok | null): string {
  if (model === null || model.num === null) return NONE
  const parts = numParts(model.num)
  return `${parts.text}${parts.unit}`
}

function deltaPart(model: Ok | null): LinePart | null {
  const view = model === null ? null : deltaView(model.delta, model.num?.value ?? null)
  return view === null ? null : { text: view.text, tone: view.tone }
}

type Trend = { name: string; value: number; text: string }

/** 묶음별 표의 비교 칸('▲ +12.3%' · '▼ −4.5%')에서 가장 큰 오름 · 내림 */
function trendOf(model: Ok | null): { up: Trend | null; down: Trend | null } {
  if (model === null) return { up: null, down: null }
  // 비교 칸은 맨 뒤 '{비교}보다'(쉬운 말 AC-10034.3, 옛 '… 대비')
  const col = model.table.head.map((head) => head.endsWith('보다') || head.endsWith(' 대비')).lastIndexOf(true)
  if (col < 0) return { up: null, down: null }
  let up: Trend | null = null
  let down: Trend | null = null
  for (const row of model.table.rows) {
    const hit = /^([▲▼])\s*[+−-]?([\d,.]+)%$/.exec(String(row[col] ?? '').trim())
    if (hit === null) continue
    const size = Number(hit[2]!.replace(/,/g, ''))
    if (!Number.isFinite(size) || size === 0) continue
    const one: Trend = { name: String(row[0] ?? ''), value: hit[1] === '▲' ? size : -size, text: `${hit[1]} ${hit[2]}%` }
    if (one.value > 0 && (up === null || one.value > up.value)) up = one
    if (one.value < 0 && (down === null || one.value < down.value)) down = one
  }
  return { up, down }
}

export function summaryLines(data: BoardData, ctx: BoardCtx): SummaryLine[] {
  const cmpName = compareName(data.period, ctx.cmp)

  const c1 = okOf('c1', data, ctx)
  const first: SummaryLine = [{ text: '총매출 ' }, { text: numOf(c1), strong: true }]
  const d1 = c1?.num === null ? null : deltaPart(c1)
  if (d1 !== null) first.push({ text: ` · ${cmpName}보다 ` }, d1)

  const c18 = okOf('c18', data, ctx)
  const second: SummaryLine = [{ text: '신환 ' }, { text: numOf(c18), strong: true }]
  const d18 = c18?.num === null ? null : deltaPart(c18)
  if (d18 !== null) second.push({ text: ' ' }, d18)
  second.push({ text: ' · 30일 안에 다시 온 신환 ' }, { text: numOf(okOf('c28', data, ctx)), strong: true })

  const { up, down } = trendOf(okOf('c42', data, ctx))
  const third: SummaryLine = []
  if (up !== null) third.push({ text: '가장 많이 늘어난 처방 ' }, { text: up.name, strong: true }, { text: ' ' }, { text: up.text, tone: 'good' })
  if (up !== null && down !== null) third.push({ text: ' · ' })
  if (down !== null) third.push({ text: '가장 많이 준 처방 ' }, { text: down.name, strong: true }, { text: ' ' }, { text: down.text, tone: 'bad' })
  if (third.length === 0) third.push({ text: '처방 묶음은 견줄 숫자가 없어요' })

  const fourth: SummaryLine = [{ text: '살펴볼 것: 한 번만 온 신환 ' }, { text: numOf(okOf('c32', data, ctx)), strong: true }]
  const drop = /(\d+)번째 치료에/.exec(okOf('c31', data, ctx)?.phrase ?? '')
  if (drop !== null) fourth.push({ text: ` · ${drop[1]}번째 치료에 안 온 신환이 가장 많아요` })

  return [first, second, third, fourth]
}
