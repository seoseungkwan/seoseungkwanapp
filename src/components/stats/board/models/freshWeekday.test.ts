import { describe, expect, it } from 'vitest'
import type { BoardCtx, CardModel, Viz } from '@/types/statsBoard'
import type { BoardData } from '../collect'
import { DS, OCT_PERIOD, Q30, retentionBoard } from '../fixtures/retention'
import { pairViz, type PairView } from '../pairViz'
import { MODELS } from './retention'

// 28 카드 안 탭 [며칠 안에 · 처음 온 요일별](spec fresh-weekday REQ-16602). 시험 자료는 fixtures/retention.ts의 지어낸 환자.
// 10월 신환: 월 A(3일 뒤) · 월 C(18일 뒤) · 화 F(안 옴) · 수 E(10일 뒤) · 토 D(49일 뒤). A · C · D는 원장 A(D1), E · F는 원장 B(D2)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const NOTE = '그 요일에 처음 온 신환(첫 내원 뒤 30일 지남) 가운데 30일 안에 다시 온 비율이에요'
const EMPTY = '요일별로 셀 신환(첫 내원 뒤 30일 지남)이 아직 없어요'

function ok(m: CardModel): Extract<CardModel, { kind: 'ok' }> {
  if (m.kind !== 'ok') throw new Error(`ok가 아님: ${JSON.stringify(m)}`)
  return m
}
const c28 = (ctx: BoardCtx = ALL, data: BoardData = retentionBoard(OCT_PERIOD)) => ok(MODELS.c28!(data, ctx))
function tabsOf(viz: Viz | null) {
  if (viz?.kind !== 'tabs') throw new Error(`탭이 아님: ${viz?.kind}`)
  return viz.tabs
}
function weekRows(viz: Viz | null) {
  const tab = tabsOf(viz)[1]!
  if (tab.viz.kind !== 'hbars') throw new Error('가로 막대가 아님')
  return tab.viz.rows.map(({ label, value, text }) => ({ label, value, text }))
}
function withoutWeekday(data: BoardData): BoardData {
  const { freshWd: _drop, ...old } = data.slices.retention.totals!
  return { ...data, slices: { ...data.slices, retention: { ...data.slices.retention, totals: old } } }
}

describe('AC-16602.1 28 그림은 카드 안 탭, 첫 탭은 지금 막대', () => {
  it('AC-16602.1: 탭 이름 [며칠 안에 · 처음 온 요일별], 첫 탭은 7·14·30일 안 막대이고 큰 숫자 · 표는 그대로', () => {
    const m = c28()
    const tabs = tabsOf(m.viz)
    expect(tabs.map((tab) => tab.name)).toEqual(['며칠 안에', '처음 온 요일별'])
    const first = tabs[0]!.viz
    if (first.kind !== 'bars') throw new Error('막대가 아님')
    expect(first.labels).toEqual(['7일 안', '14일 안', '30일 안'])
    expect(first.values[2]).toBe(m.num?.value)
    expect(m.table.rows.map((row) => row[0])).toEqual(['7일', '14일', '30일'])
  })
})

describe('AC-16602.2 [처음 온 요일별]: 신환이 있던 요일만, 30일 안 비율 막대', () => {
  it('AC-16602.2: 월 → 일 차례, 길이 = 30일 안 비율, 글 = 비율 · n명 중 다시 온 명, 탭 아래 작은 글', () => {
    const m = c28()
    expect(weekRows(m.viz)).toEqual([
      { label: '월요일', value: 100, text: '100.0% · 2명 중 2명' },
      { label: '화요일', value: 0, text: '0.0% · 1명 중 0명' },
      { label: '수요일', value: 100, text: '100.0% · 1명 중 1명' },
      { label: '토요일', value: 0, text: '0.0% · 1명 중 0명' },
    ])
    expect(tabsOf(m.viz)[1]!.note).toBe(NOTE)
    const week = tabsOf(m.viz)[1]!.viz
    if (week.kind !== 'hbars') throw new Error('가로 막대가 아님')
    expect(week.rows.map((row) => row.max)).toEqual([100, 100, 100, 100]) // 막대 기준은 100%
  })
})

describe('AC-16602.2 셀 신환이 없어도 탭은 그대로', () => {
  it('AC-16602.2: 요일 칸이 비면 [처음 온 요일별]은 빈 막대와 없다는 작은 글', () => {
    const data = retentionBoard(OCT_PERIOD)
    const totals = data.slices.retention.totals!
    const blank: BoardData = { ...data, slices: { ...data.slices, retention: { ...data.slices.retention, totals: { ...totals, freshWd: { cur: { all: {}, byDoc: {} }, prev: null } } } } }
    const tabs = tabsOf(c28(ALL, blank).viz)
    expect(tabs.map((tab) => tab.name)).toEqual(['며칠 안에', '처음 온 요일별'])
    expect(tabs[1]).toEqual({ name: '처음 온 요일별', viz: { kind: 'hbars', rows: [] }, note: EMPTY })
  })
})

describe('AC-16602.3 원장님을 고르면 그 원장님이 첫날 접수한 신환만', () => {
  it('AC-16602.3: 원장 A(D1) — 월 2명 · 토 1명', () => {
    expect(weekRows(c28({ ...ALL, doc: 'D1' }).viz)).toEqual([
      { label: '월요일', value: 100, text: '100.0% · 2명 중 2명' },
      { label: '토요일', value: 0, text: '0.0% · 1명 중 0명' },
    ])
  })
})

describe('AC-16602.4 처방을 고르거나 요일 칸이 없으면 탭 없이 지금 그림', () => {
  it('AC-16602.4: 처방 묶음을 고르면 막대 하나', () => {
    expect(c28({ ...ALL, rx: { kind: 'group', key: DS } }).viz?.kind).toBe('bars')
  })

  it('AC-16602.4: 요일 칸 없는 옛 합계면 막대 하나, 다른 칸은 그대로', () => {
    const data = retentionBoard(OCT_PERIOD)
    const now = c28(ALL, data)
    const old = c28(ALL, withoutWeekday(data))
    expect(old.viz?.kind).toBe('bars')
    expect(old.viz).toEqual(tabsOf(now.viz)[0]!.viz)
    expect({ ...old, viz: null }).toEqual({ ...now, viz: null })
  })
})

describe('AC-16602.5 최근 30일은 30일이 지난 무리(비교 기간 칸)', () => {
  it('AC-16602.5: 10/6 ~ 11/4 신환 — 월 A · 화 F · 수 E · 토 D', () => {
    const data = retentionBoard(Q30)
    const rows = weekRows(c28(ALL, data).viz)
    expect(rows).toEqual([
      { label: '월요일', value: 100, text: '100.0% · 1명 중 1명' },
      { label: '화요일', value: 0, text: '0.0% · 1명 중 0명' },
      { label: '수요일', value: 100, text: '100.0% · 1명 중 1명' },
      { label: '토요일', value: 0, text: '0.0% · 1명 중 0명' },
    ])
  })
})

describe('AC-16602.6 견줄 때 28은 한쪽만 요일 칸이 있어도 [며칠 안에]에 회색 짝', () => {
  const VIEW: PairView = { span: 'month', name: '10월', nowName: '11월', now: { from: '2026-11-01', to: '2026-11-30' }, was: { from: '2026-10-01', to: '2026-10-31' }, total: null }
  const data = retentionBoard(OCT_PERIOD)
  const tabs = c28().viz
  const plain = c28(ALL, withoutWeekday(data)).viz
  const prevOf = (viz: Viz | null) => {
    if (viz?.kind !== 'bars') throw new Error(`막대가 아님: ${viz?.kind}`)
    return viz.prev?.values ?? null
  }
  it('AC-16602.6: 보는 쪽만 탭 — 첫 탭 막대가 비교할 쪽 막대와 짝, 요일 탭은 짝 없이 그대로', () => {
    const made = pairViz('c28', tabs, plain, VIEW)
    const [days, week] = tabsOf(made)
    expect(prevOf(days!.viz)).toEqual((plain as Extract<Viz, { kind: 'bars' }>).values)
    expect(week).toEqual(tabsOf(tabs)[1])
  })
  it('AC-16602.6: 비교할 쪽만 탭 — 막대가 그 쪽 첫 탭과 짝', () => {
    expect(prevOf(pairViz('c28', plain, tabs, VIEW))).toEqual((tabsOf(tabs)[0]!.viz as Extract<Viz, { kind: 'bars' }>).values)
  })
  it('AC-16602.6: 두 쪽 다 탭 — 요일 막대는 요일마다 회색 짝', () => {
    const week = tabsOf(pairViz('c28', tabs, tabs, VIEW))[1]!.viz
    if (week.kind !== 'hbars') throw new Error('가로 막대가 아님')
    expect(week.pairNames).toEqual(['10월', '11월'])
    expect(week.rows.map((row) => row.prev?.value)).toEqual(week.rows.map((row) => row.value))
  })
  it('AC-16602.6: 두 쪽 요일이 달라도 줄은 월 → 일 차례(한쪽에만 있는 요일도 제자리)', () => {
    const row = (label: string, value: number) => ({ label, value, text: `${value}%`, max: 100 })
    const side = (rows: ReturnType<typeof row>[]): Viz => ({ kind: 'tabs', tabs: [{ name: '며칠 안에', viz: tabsOf(tabs)[0]!.viz }, { name: '처음 온 요일별', viz: { kind: 'hbars', rows } }] })
    const now = side([row('월요일', 50), row('화요일', 40), row('목요일', 30), row('토요일', 20)])
    const was = side([row('월요일', 10), row('수요일', 20), row('목요일', 30), row('일요일', 5)])
    const week = tabsOf(pairViz('c28', now, was, VIEW))[1]!.viz
    if (week.kind !== 'hbars') throw new Error('가로 막대가 아님')
    expect(week.rows.map((r) => [r.label, r.prev?.value ?? null])).toEqual([
      ['월요일', 10],
      ['화요일', null],
      ['수요일', 20],
      ['목요일', 30],
      ['토요일', null],
      ['일요일', 5],
    ])
  })
  it('AC-16602.6: 다른 탭 카드(39)는 한쪽만 탭이면 짝짓지 않는다(지금 그대로)', () => {
    const one: Viz = { kind: 'hbars', rows: [{ label: '도수', value: 50, text: '1/2건' }] }
    const both: Viz = { kind: 'tabs', tabs: [{ name: '원장님별', viz: { kind: 'hbars', rows: [{ label: '원장 A', value: 40, text: '2/5건' }] } }, { name: '치료별', viz: one }] }
    expect(pairViz('c39', both, one, VIEW)).toEqual(both)
  })
})
