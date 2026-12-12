import { describe, expect, it } from 'vitest'
import { blankSources, collectAll, type BoardSources } from '@/components/stats/board/collect'
import { GROUPS, M11, payload, Q30, revenueDay, revenueInput, summarySources, TODAY, won, workDays } from '@/components/stats/board/fixtures/summary'
import { cardModel } from '@/components/stats/board/models'
import { itemById, itemsOf } from '@/components/stats/board/registry'
import type { BoardCtx, ItemId } from '@/types/statsBoard'
import { noteWords } from '../period'
import { whyOf } from '../reasons'
import type { CellOut } from '../types'
import { SPECS } from './summary'

// 요약 탭 칸 값 여덟(spec compare-all design.md §7 요약). 자료는 stats/board/fixtures/summary.ts(모두 지어낸 값, 오늘 2026-12-05)
const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const specOf = (id: ItemId) => SPECS.find((one) => one.id === id)!
const inputOf = (id: ItemId, src: BoardSources) => {
  const data = collectAll(src)
  const item = itemById(id)!
  return { item, data, model: cardModel(item, data, CTX), src, picks: [] }
}
const cell = (id: ItemId, src: BoardSources = summarySources()): CellOut => specOf(id).cell(inputOf(id, src))
const numText = (id: ItemId, src?: BoardSources) => {
  const out = cell(id, src)
  return out?.kind === 'num' ? specOf(id).fmt!(out.value) : out
}
/** 화면에 나올 까닭(저장본 · 날 줄이 있다고 치고) */
const why = (id: ItemId, src: BoardSources) => whyOf({ spec: specOf(id), saved: 'ready', hasDays: true, out: cell(id, src), model: inputOf(id, src).model })?.why ?? null
const sum = (values: number[]) => values.reduce((n, v) => n + v, 0)
/** 목표 칸 일부만 바꾼 자료(달 목표 · 날 매출 · 세는 날) */
const goals = (over: Partial<NonNullable<BoardSources['goals']>>): BoardSources['goals'] => ({ ...summarySources().goals!, ...over })
const NO_REVENUE_GOAL = { visits: 600, newPatients: 40, revenue: null }

describe('AC-12509.3 요약 카드 정의', () => {
  it('AC-12509.3: 여덟 장이 통계 탭 차례대로 있고 꼴 · 방향 · 작은 글 · 되는 곳이 §7 표와 같다', () => {
    const words = noteWords({ kind: 'q30d' }, '2026-12-12')
    expect(SPECS.map((one) => one.id)).toEqual(itemsOf('summary').map((one) => one.id))
    expect(SPECS.map((one) => [one.id, one.shape, one.dir, one.note(words), one.snap, one.old, one.uis, one.tail ?? false])).toEqual([
      ['c72', 'num', 0, '평소와 다른 숫자', false, 'month', true, false],
      ['c85', 'num', 1, '이번 달 매출 목표 가운데', false, 'month', true, false],
      ['c91', 'text', 0, '이번 주 목표를 채운 치료', true, 'no', false, false],
      ['c89', 'num', 1, '1월 1일부터 어제까지', false, 'month', true, false],
      ['c101', 'num', 0, '내원 · 매출이 빠진 날', false, 'month', true, true],
      ['c87', 'text', 0, '가장 크게 달라진 것', false, 'month', true, false],
      ['c88', 'num', 1, '11월 내원', false, 'month', true, false],
      ['c92', 'skip', 0, '', false, 'no', false, true],
    ])
  })

  it('AC-12509.3: 숫자 카드만 글 함수가 있고, 한 달을 보면 c85 작은 글이 그 달이다', () => {
    for (const one of SPECS) expect(one.fmt !== undefined, one.id).toBe(one.shape === 'num')
    expect(specOf('c85').note(noteWords({ kind: 'month', month: '2026-11' }, '2026-12-12'))).toBe('11월 매출 목표 가운데')
  })
})

describe('AC-12509.3 요약 칸 값', () => {
  it('AC-12509.3: c72는 알림 줄 수이고 알림이 없으면 0가지다', () => {
    const rows = collectAll(summarySources()).slices.summary.alerts
    expect(rows.kind === 'ok' && rows.rows.length).toBeGreaterThan(0)
    expect(cell('c72')).toEqual({ kind: 'num', value: rows.kind === 'ok' ? rows.rows.length : -1 })
    // 이번 주도 지난 4주와 같은 날 숫자면 알림이 없다
    const same = workDays('2026-10-01', '2026-12-04').map((day) => ({ ...payload('2026-11-04'), day }))
    const calm = { ...summarySources(), days: same, revenue: null }
    expect(numText('c72', calm)).toBe('0가지')
    expect(cell('c72', blankSources(Q30))).toBeNull()
  })

  it('AC-12509.3: c85는 매출 ÷ 매출 목표다(12월 1–4일 800만 원 ÷ 4,000만 원)', () => {
    expect(cell('c85')).toEqual({ kind: 'num', value: 20 })
    expect(numText('c85')).toBe('20.0%')
  })

  it('AC-12509.3: c85는 매출 목표가 없으면 목표 없음, 목표는 있는데 매출이 없으면 저장 안 됨이다', () => {
    expect(why('c85', summarySources(Q30, { goals: goals({ goal: NO_REVENUE_GOAL }) }))).toBe('목표 없음')
    expect(why('c85', summarySources(Q30, { goals: goals({ goal: { visits: null, newPatients: null, revenue: null } }) }))).toBe('목표 없음')
    expect(why('c85', summarySources(Q30, { goals: goals({ revenue: 'reading' }) }))).toBe('저장 안 됨')
  })

  it('AC-12509.3: c85는 끝난 한 달이면 그 달 매출 ÷ 그 달 목표다(11월 3,800만 원 ÷ 4,000만 원)', () => {
    const today = '2026-11-30'
    expect(numText('c85', summarySources(M11, { goals: goals({ today }) }))).toBe('95.0%')
    expect(why('c85', summarySources(M11, { goals: goals({ today }), revenue: null }))).toBe('저장 안 됨')
    expect(why('c85', summarySources(M11, { goals: goals({ today, goal: NO_REVENUE_GOAL }) }))).toBe('목표 없음')
  })

  it('AC-12509.3: c91은 이번 주 목표를 채운 치료 수이고 title이 그 주 날짜다', () => {
    expect(cell('c91')).toEqual({ kind: 'text', big: '1가지', small: '2가지 중', title: '11/30–12/4' })
    expect(why('c91', summarySources(Q30, { server: { ...summarySources().server, groupGoals: [] } }))).toBe('목표 없음')
  })

  it('AC-12509.3: c91은 이번 주가 들지 않은 기간(지난달 들)의 저장본이면 어느 기간에서 나오는지 적는다 — 저장이 안 된 것이 아니다', () => {
    const src = summarySources(Q30)
    const month = { ...src, totals: { ...src.totals!, summary: { ...src.totals!.summary!, week: null } } }
    expect(cell('c91', month)).toEqual({ kind: 'why', why: '셀 것 없음', long: '이번 주 목표는 최근 7일 · 30일 · 90일을 고르면 나와요.' })
  })

  it('AC-12509.3: c101은 진료한 날 가운데 내원이나 매출이 빠진 날 수다', () => {
    expect(numText('c101')).toBe('0일')
    const gap = workDays('2025-01-01', '2026-12-04').filter((day) => day !== '2026-11-10' && day !== '2026-11-11')
    const src = summarySources(Q30, { revenue: revenueInput(gap.map((day) => revenueDay(day)), '2025-01-01', '2026-12-04') })
    expect(cell('c101', src)).toEqual({ kind: 'num', value: 2 })
    expect(numText('c101', src)).toBe('2일')
  })

  it('AC-12509.3: c87은 변화가 가장 큰 줄의 이름과 변화다(카드 첫 글과 같은 줄)', () => {
    const out = cell('c87', summarySources(M11))
    const { model } = inputOf('c87', summarySources(M11))
    if (out?.kind !== 'text' || model.kind !== 'ok') throw new Error('글 칸이 아니다')
    expect(model.phrase).toBe(`가장 크게 달라진 것: ${out.big} ${out.small}`)
    expect(out.small).toMatch(/^[+−]\d+\.\d%$/)
    expect(why('c87', blankSources(Q30))).toBe('셀 것 없음')
  })

  it('AC-12509.3: c87은 달라진 것이 하나도 없으면 0.0%다', () => {
    const same = workDays('2026-09-01', '2026-12-04').map((day) => ({ ...payload('2026-11-04'), day }))
    const week = { ...Q30, range: { from: '2026-11-25', to: '2026-12-01' }, prev: { from: '2026-11-18', to: '2026-11-24' } }
    expect(cell('c87', { ...summarySources(week), days: same, revenue: null, goals: null })).toMatchObject({ kind: 'text', small: '0.0%' })
  })

  it('AC-12509.3: c92는 세지 않는다', () => {
    expect(cell('c92')).toBeNull()
  })
})

describe('AC-12506.2 · AC-12509.7 큰 숫자와 달', () => {
  it('AC-12506.2: c89는 모델 큰 숫자(원)를 만 원으로 바꾼 값이다', () => {
    const { model } = inputOf('c89', summarySources())
    const year = sum(workDays('2026-01-01', '2026-12-04').map(won))
    expect(model.kind === 'ok' && model.num).toMatchObject({ value: year, unit: '원' })
    expect(cell('c89')).toEqual({ kind: 'num', value: year / 10_000 })
    expect(year).toBe(333_000_000)
    expect(numText('c89')).toBe('3억 3,300만 원')
  })

  it('AC-12509.7: c88은 늘 오늘 기준 지난달 내원이고, 그 달이 없으면 다른 달을 대신 적지 않는다', () => {
    const november = sum(workDays('2026-11-01', '2026-11-30').map((day) => payload(day).totals.patients))
    expect(cell('c88')).toEqual({ kind: 'num', value: november })
    expect(numText('c88', summarySources(M11))).toBe(`${november}건`)
    const noNovember = summarySources().days!.filter((day) => !day.day.startsWith('2026-11'))
    expect(cell('c88', summarySources(Q30, { days: noNovember }))).toEqual({ kind: 'why', why: '저장 안 됨' })
    expect(TODAY.startsWith('2026-12')).toBe(true)
  })

  it('AC-12509.7: 자료가 하나도 없으면 모든 카드가 값을 내지 않는다', () => {
    for (const one of SPECS) expect(cell(one.id, blankSources(Q30))?.kind ?? 'why', one.id).toBe('why')
    expect(GROUPS.length).toBeGreaterThan(0)
  })
})
