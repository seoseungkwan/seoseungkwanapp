import { describe, expect, it, vi } from 'vitest'
import type { BoardCtx, BoardPeriod, CardModel } from '@/types/statsBoard'
import { blankSources, collectAll, type BoardData } from '../collect'
import { collectRevenue } from '../collect/revenue'
import type { RxSavedLine } from '../collect/rx'
import { ptData, ptPeriod } from '../fixtures/patients'
import { Q30 as RETENTION_Q30, retentionBoard } from '../fixtures/retention'
import { FIXTURE_DOCTORS, revenueSources } from '../fixtures/revenue'
import { RX_CODE_NAMES, RX_PERIOD_LAST, rxData } from '../fixtures/rx'
import { deltaView, numParts } from '../format'
import { cardModel } from '../models'
import { itemById } from '../registry'
import { compareName, filterName, lineText, summaryLines } from './summaryLines'

// 카드 31 머리 글은 진료·처방 쉬운 말 TASK가 `{k}번째 치료에 …`로 바꾼다 — 이 시험은 그 글을 직접 넣어 본다(AC-10034.7)
const c31Phrase = vi.hoisted(() => ({ value: null as string | null }))
// 요약이 카드 모델에 넘긴 ctx(원장님 체크 칸 skip을 그대로 넘기는지 본다, AC-10044.7)
const modelCtx = vi.hoisted(() => ({ seen: [] as { id: string; ctx: BoardCtx }[] }))
vi.mock('../models', async (load) => {
  const real = await load<typeof import('../models')>()
  return {
    ...real,
    cardModel: (...args: Parameters<typeof real.cardModel>) => {
      modelCtx.seen.push({ id: args[0].id, ctx: args[2] })
      const model = real.cardModel(...args)
      return args[0].id === 'c31' && c31Phrase.value !== null && model.kind === 'ok' ? { ...model, phrase: c31Phrase.value } : model
    },
  }
})

// 받는 HTML 머리의 '핵심 요약' 4줄(spec stats-board AC-10022.3 · AC-10022.4, 시안 report.html cover · notes.md 'report.html').
// 1 총매출 · 비교 기간보다 변화 / 2 신환 · 30일 안에 다시 온 신환 / 3 가장 많이 늘어난 처방 · 가장 많이 준 처방 / 4 살펴볼 것: 한 번만 온 신환 · {k}번째 치료에 안 온 신환이 가장 많아요(AC-10034.7).
// 숫자는 따로 셈하지 않고 그 카드 모델(1 총매출 c1 · 2 신환 c18 · 30일 재방문율 c28 · 3 묶음별 추세 c42 · 4 1회 신환 c32 · 몇 번까지 c31)을 다시 읽는다 →
// 카드와 요약 숫자가 다르게 나오지 않고, 달 · 비교 · 원장님 · 처방 거르기를 그대로 따른다. 숫자 · 이름은 모두 지어낸 시험 자료다

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
type Ok = Extract<CardModel, { kind: 'ok' }>

function okModel(id: string, data: BoardData, ctx: BoardCtx = ALL): Ok {
  const model = cardModel(itemById(id)!, data, ctx)
  if (model.kind !== 'ok') throw new Error(`${id} 카드가 ok가 아니에요: ${model.kind}`)
  return model
}
function numText(id: string, data: BoardData, ctx: BoardCtx = ALL): string {
  const num = okModel(id, data, ctx).num
  if (num === null) throw new Error(`${id} 카드에 큰 숫자가 없어요`)
  const parts = numParts(num)
  return `${parts.text}${parts.unit}`
}

/** 매출 탭 시험 자료만 든 BoardData(원장님 둘) */
function revenueData(): BoardData {
  const src = revenueSources('q30d')
  const base = collectAll(blankSources(src.period))
  return { ...base, clinic: { ...base.clinic, doctors: FIXTURE_DOCTORS.map((one) => ({ ...one })) }, slices: { ...base.slices, revenue: collectRevenue(src) } }
}

/** 재방문·이탈 탭 시험 자료 + 환자 탭 신환 */
function peopleFlowData(): BoardData {
  const base = retentionBoard(RETENTION_Q30)
  return { ...base, slices: { ...base.slices, patients: ptData(ptPeriod('q30d')).slices.patients } }
}

/** 진료·처방 탭 시험 자료에서 한 묶음은 늘고(prev 줄임) 한 묶음은 줄게(prev 늘림) 고친다 */
function rxTrendData(): BoardData {
  const data = structuredClone(rxData())
  const saved = data.slices.rx.saved
  if (saved === null) throw new Error('진료·처방 시험 자료에 저장된 날 숫자가 없어요')
  const [up, down] = data.clinic.groups
  const set = (key: string, prev: number) => {
    const line = saved.groups[key] as RxSavedLine
    saved.groups[key] = { ...line, prev }
  }
  set(up!.key, Math.trunc((saved.groups[up!.key] as RxSavedLine).count / 2))
  set(down!.key, (saved.groups[down!.key] as RxSavedLine).count * 2)
  return data
}

/** 묶음별 추세(c42) 표의 비교 칸에서 가장 큰 오름 · 가장 큰 내림 줄 */
function trendExtremes(data: BoardData, ctx: BoardCtx = ALL) {
  const table = okModel('c42', data, ctx).table
  // 비교 칸 머리는 쉬운 말로 '{비교}보다'(AC-10034.3, 옛 '… 대비')
  const col = table.head.map((head) => head.endsWith('보다')).lastIndexOf(true)
  const rows = table.rows.flatMap((row) => {
    const cell = String(row[col] ?? '')
    const hit = /^([▲▼])\s*[+−]?([\d,.]+)%$/.exec(cell)
    if (hit === null) return []
    const value = Number(hit[2]!.replace(/,/g, '')) * (hit[1] === '▲' ? 1 : -1)
    return value === 0 ? [] : [{ name: String(row[0]), value, text: `${hit[1]} ${hit[2]}%` }]
  })
  const up = [...rows].filter((row) => row.value > 0).sort((a, b) => b.value - a.value)[0]
  const down = [...rows].filter((row) => row.value < 0).sort((a, b) => a.value - b.value)[0]
  return { up, down }
}

describe('AC-10022.3: 핵심 요약은 늘 네 줄', () => {
  it('AC-10022.3 · AC-10034.7: 자료가 하나도 없어도 네 줄이고, 없는 숫자는 – 로 둔다', () => {
    const data = collectAll(blankSources(RX_PERIOD_LAST))
    const lines = summaryLines(data, ALL).map(lineText)
    expect(lines).toEqual(['총매출 –', '신환 – · 30일 안에 다시 온 신환 –', '처방 묶음은 견줄 숫자가 없어요', '살펴볼 것: 한 번만 온 신환 –'])
  })

  it('AC-10022.3: 1줄 = 총매출 카드(c1)의 큰 숫자 · {비교 이름}보다 변화(좋아진 쪽 good · 나빠진 쪽 bad)', () => {
    const data = revenueData()
    const c1 = okModel('c1', data)
    const view = deltaView(c1.delta)!
    const [line] = summaryLines(data, ALL)
    expect(lineText(line!)).toBe(`총매출 ${numText('c1', data)} · ${data.period.prevName}보다 ${view.text}`)
    expect(line!.find((part) => part.strong)?.text).toBe(numText('c1', data))
    expect(line!.find((part) => part.tone !== undefined)).toEqual({ text: view.text, tone: view.tone })
  })

  it('AC-10034.7: 2줄 = 신환 카드(c18) 숫자 · 변화 · 30일 안에 다시 온 신환(c28)', () => {
    const data = peopleFlowData()
    const view = deltaView(okModel('c18', data).delta)!
    const line = summaryLines(data, ALL)[1]!
    expect(lineText(line)).toBe(`신환 ${numText('c18', data)} ${view.text} · 30일 안에 다시 온 신환 ${numText('c28', data)}`)
  })

  it('AC-10034.7: 3줄 = 묶음별(c42) 비교 칸({비교}보다)의 가장 많이 늘어난 처방 · 가장 많이 준 처방', () => {
    const data = rxTrendData()
    const { up, down } = trendExtremes(data)
    expect(up).toBeDefined()
    expect(down).toBeDefined()
    const line = summaryLines(data, ALL)[2]!
    expect(lineText(line)).toBe(`가장 많이 늘어난 처방 ${up!.name} ${up!.text} · 가장 많이 준 처방 ${down!.name} ${down!.text}`)
    expect(line.filter((part) => part.tone !== undefined).map((part) => part.tone)).toEqual(['good', 'bad'])
  })

  it('AC-10034.7: 3줄은 늘어난 묶음이 없으면 준 쪽만 쓴다', () => {
    const data = rxData()
    const { up, down } = trendExtremes(data)
    expect(up).toBeUndefined()
    const line = lineText(summaryLines(data, ALL)[2]!)
    expect(line).toBe(down === undefined ? '처방 묶음은 견줄 숫자가 없어요' : `가장 많이 준 처방 ${down.name} ${down.text}`)
  })

  it('AC-10034.7: 4줄 = 살펴볼 것: 한 번만 온 신환(c32) · 카드 31 머리 글의 {k}번째 치료에 안 온 신환이 가장 많아요', () => {
    const data = peopleFlowData()
    try {
      c31Phrase.value = '3번째 치료에 가장 많이 안 와요 — 도수치료 41명'
      expect(lineText(summaryLines(data, ALL)[3]!)).toBe(`살펴볼 것: 한 번만 온 신환 ${numText('c32', data)} · 3번째 치료에 안 온 신환이 가장 많아요`)
      c31Phrase.value = '12번째 치료에 가장 많이 안 오는 묶음은 체외충격파예요'
      expect(lineText(summaryLines(data, ALL)[3]!)).toBe(`살펴볼 것: 한 번만 온 신환 ${numText('c32', data)} · 12번째 치료에 안 온 신환이 가장 많아요`)
    } finally {
      c31Phrase.value = null
    }
  })

  it('AC-10034.7: 카드 31 머리 글에 {k}번째 치료에가 없으면 4줄은 한 번만 온 신환뿐이다(묶음 이름 · 옛 회째 글을 넣지 않음)', () => {
    const data = peopleFlowData()
    try {
      c31Phrase.value = '3회째에 가장 많이 빠져요'
      expect(lineText(summaryLines(data, ALL)[3]!)).toBe(`살펴볼 것: 한 번만 온 신환 ${numText('c32', data)}`)
    } finally {
      c31Phrase.value = null
    }
  })
})

describe('AC-10022.4: 핵심 요약도 달 · 비교 · 거르기를 따른다', () => {
  it('AC-10022.4: 원장님을 고르면 1줄이 그 원장님 총매출이다', () => {
    const data = revenueData()
    const doc: BoardCtx = { ...ALL, doc: FIXTURE_DOCTORS[0]!.code }
    const mine = numText('c1', data, doc)
    expect(mine).not.toBe(numText('c1', data))
    expect(lineText(summaryLines(data, doc)[0]!)).toContain(`총매출 ${mine}`)
  })

  it('AC-10022.4: 처방을 고르면 2줄 신환이 그 처방 신환이다', () => {
    const data = ptData(ptPeriod('q30d'))
    const ptGroup = data.clinic.groups[0]!
    const rx: BoardCtx = { ...ALL, rx: { kind: 'group', key: ptGroup.key } }
    const mine = numText('c18', data, rx)
    expect(mine).not.toBe(numText('c18', data))
    expect(lineText(summaryLines(data, rx)[1]!)).toContain(`신환 ${mine}`)
  })

  it('AC-10022.4: 비교를 작년 같은 때로 바꾸면 비교 이름도 바뀐다', () => {
    const lastMonth: BoardPeriod = RX_PERIOD_LAST
    const q30: BoardPeriod = { ...RX_PERIOD_LAST, key: 'q30d', name: '최근 30일', prevName: '지난 30일' }
    const ytd: BoardPeriod = { ...RX_PERIOD_LAST, key: 'ytd', name: '올해 누적', prevName: '작년 같은 때' }
    expect(compareName(lastMonth, 'prev')).toBe('10월')
    expect(compareName(lastMonth, 'yoy')).toBe('작년 같은 달')
    expect(compareName({ ...lastMonth, key: 'm2026-10' }, 'yoy')).toBe('작년 같은 달')
    expect(compareName(q30, 'prev')).toBe('지난 30일')
    expect(compareName(q30, 'yoy')).toBe('작년 같은 때')
    expect(compareName(ytd, 'prev')).toBe('작년 같은 때')
  })

  it('AC-10022.4: 거르기 이름은 원장님 × 처방(묶음 이름 · 코드 이름), 거르기가 없으면 빈 글', () => {
    const data = rxData()
    const doctors = [{ code: 'D1', name: '원장 A' }]
    const withDoc = { ...data, clinic: { ...data.clinic, doctors } }
    const group = data.clinic.groups.find((one) => one.name === '도수치료')!
    expect(filterName(withDoc, ALL)).toBe('')
    expect(filterName(withDoc, { ...ALL, doc: 'D1' })).toBe('원장 A')
    expect(filterName(withDoc, { ...ALL, doc: 'D1', rx: { kind: 'group', key: group.key } })).toBe('원장 A × 도수치료')
    expect(filterName(withDoc, { ...ALL, rx: { kind: 'code', code: 'DS060' } }, RX_CODE_NAMES)).toBe(`DS060 ${RX_CODE_NAMES.DS060}`)
  })
})

// 원장님 체크 칸(spec stats-board AC-10044.7, design.md §28 화면 잇기): 받은 화면은 ctx.skip = payload.skip으로 핵심 요약을 그린다.
// 요약은 카드 모델을 다시 읽으므로 그 ctx의 skip을 모델마다 그대로 넘긴다(병원 숫자 줄은 skip이 있어도 같다)
describe('AC-10044.7: 핵심 요약도 뺀 원장님(ctx.skip)을 따른다', () => {
  it('AC-10044.7: skip이 있으면 요약이 읽는 카드 모델(c1 · c18 · c28 · c42 · c32 · c31) 모두 그 skip을 받고, 병원 숫자 줄은 skip 없음과 같다', () => {
    const data = revenueData()
    const skip = [FIXTURE_DOCTORS[1]!.name]
    modelCtx.seen.length = 0
    const lines = summaryLines(data, { ...ALL, skip }).map(lineText)
    expect(modelCtx.seen.map((one) => one.id)).toEqual(['c1', 'c18', 'c28', 'c42', 'c32', 'c31'])
    for (const { id, ctx } of modelCtx.seen) expect(ctx.skip, id).toEqual(skip)
    expect(lines).toEqual(summaryLines(data, ALL).map(lineText))
    for (const line of lines) expect(line).not.toContain(skip[0]!)
  })

  it('AC-10044.7: 한 분 보기(ctx.doc)와 함께여도 skip을 넘기고, 원장님으로 나눌 수 없는 카드만 doc을 푼다', () => {
    const data = revenueData()
    const skip = [FIXTURE_DOCTORS[1]!.name]
    const mine = numText('c1', data, { ...ALL, doc: FIXTURE_DOCTORS[0]!.code })
    modelCtx.seen.length = 0
    const doc: BoardCtx = { ...ALL, doc: FIXTURE_DOCTORS[0]!.code, skip }
    expect(lineText(summaryLines(data, doc)[0]!)).toContain(`총매출 ${mine}`)
    expect(modelCtx.seen.find((one) => one.id === 'c1')!.ctx.doc).toBe(FIXTURE_DOCTORS[0]!.code)
    for (const { id, ctx } of modelCtx.seen) expect(ctx.skip, id).toEqual(skip)
  })
})
