import { describe, expect, it } from 'vitest'
import { monthlyReport } from '@/components/stats/report/reportData'
import { buildAlerts } from '@/lib/analytics/alerts'
import { addDays, addMonths, eachDay, weekdayOf } from '@/lib/analytics/dates'
import { goalPace, statsDayValues } from '@/lib/analytics/goalPace'
import type { BoardCtx, BoardPeriod, CardModel, Viz } from '@/types/statsBoard'
import { blankSources, collectAll, type BoardData, type BoardSlices } from '../collect'
import type { SummarySlice } from '../collect/summary'
import { GROUPS, K1, K2, M11, Q30, THIS, TODAY, payload, summaryPeriod as period, summarySources as sources, won, workDays } from '../fixtures/summary'
import { itemById, itemsOf } from '../registry'
import { cardModel } from './index'
import { MODELS, fillPeerHow } from './summary'

// 요약 탭 카드 모델(stats-board REQ-10010 · AC-10009.4 · AC-10004.7): 합계 조각 → 카드 모델(순수).
// 이미 있는 카드(72 · 85 · 87 · 88)는 지금 셈 함수(alerts · goalPace · reportData)와 같은 숫자다. 시험 자료는 fixtures/summary.ts(모두 지어낸 값)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const DAYS = sources().days!
const REVENUE = sources().revenue!

const SUMMARY_IDS = ['c72', 'c85', 'c91', 'c89', 'c90', 'c101', 'c87', 'c88', 'c92']
const model = (id: string, data: BoardData, ctx: BoardCtx = ALL) => MODELS[id]!(data, ctx)
function ok(card: CardModel): Extract<CardModel, { kind: 'ok' }> {
  if (card.kind !== 'ok') throw new Error(`ok가 아님: ${JSON.stringify(card)}`)
  return card
}
function vizOf<K extends Viz['kind']>(card: CardModel, kind: K): Extract<Viz, { kind: K }> {
  const viz = ok(card).viz
  if (viz === null || viz.kind !== kind) throw new Error(`${kind}가 아님`)
  return viz as Extract<Viz, { kind: K }>
}

// 손으로 만든 조각(모델만 보는 시험)
function slice(over: Partial<SummarySlice> = {}): SummarySlice {
  return { ...collectAll(sources(Q30)).slices.summary, ...over }
}
function dataWith(summary: SummarySlice, at: BoardPeriod = Q30, notes = { helperOld: false, uisarang: false }): BoardData {
  const base = collectAll(sources(at))
  return { ...base, slices: { ...base.slices, summary } as BoardSlices, notes }
}

describe('AC-10010.1 요약 탭 모델 아홉', () => {
  it('AC-10010.1: 요약 탭 항목 9개 모두 모델이 있고 그 밖 열쇠는 없다', () => {
    expect(itemsOf('summary').map((item) => item.id)).toEqual(SUMMARY_IDS)
    expect(Object.keys(MODELS).sort()).toEqual([...SUMMARY_IDS].sort())
  })

  it('AC-10010.1: 72 평소와 다른 것 — 알림 줄은 buildAlerts와 같고 표는 알림 · 기간이다', () => {
    const data = collectAll(sources(Q30))
    const alerts = buildAlerts({ today: TODAY, days: DAYS, groups: [{ id: K1, name: '도수치료' }, { id: K2, name: '주사' }], cal: [] })!
    const card = ok(model('c72', data))
    expect(card.phrase).toBe(`${alerts.length}가지가 평소와 달라요`)
    expect(card.compare).toBe('11/30–12/4 · 지난 4주 같은 요일 평균과 비교')
    expect(vizOf(card, 'custom')).toMatchObject({ key: 'c72', data: { rows: alerts } })
    expect(card.table.head).toEqual(['알림', '기간'])
    expect(card.table.rows).toEqual(alerts.map((alert) => [alert.text, alert.range]))
  })

  it('AC-10010.1: 85 목표·월말 예상 — 8일부터는 지금까지 · 채움 · 월말 예상이 goalPace와 같다', () => {
    const today = '2026-11-18'
    const at = period({ today })
    const data = collectAll(sources(at, { goals: { ...sources(at).goals!, today, revenue: 'failed' } }))
    const sundays = eachDay({ from: addDays(today, -56), to: '2026-11-30' }).filter((day) => weekdayOf(day) === 7)
    const pace = goalPace({ today, goal: 600, days: statsDayValues(DAYS, 'visits'), closed: sundays })
    const card = ok(model('c85', data))
    expect(card.phrase).toBe('11/1–11/17 · 17일 지났어요')
    expect(card.tags).toEqual(['집계 중'])
    expect(card.compare).toBeNull()
    expect(card.table.head).toEqual(['지표', '지금까지', '목표', '채움', '월말 예상'])
    expect(card.table.rows[0]).toEqual(['내원', `${pace.soFar.toLocaleString('en-US')}건`, '600건', `${pace.donePct}%`, `${pace.forecast.toLocaleString('en-US')}건`])
    // 매출 하루 숫자를 못 읽으면 그 줄은 숫자를 지어내지 않는다
    expect(card.table.rows[2]).toEqual(['매출', '–', '4,000만 원', '–', '–'])
  })

  it('AC-10010.1: 87 달라진 것 — 다 끝난 달(11월)이면 reportData 달라진 것의 앞 값 → 이번 값과 같다', () => {
    const data = collectAll(sources(M11))
    const report = monthlyReport({
      month: '2026-11',
      today: TODAY,
      hospitalName: '샘플정형외과의원',
      days: DAYS,
      daysFrom: '2023-01-01',
      groups: GROUPS,
      sales: REVENUE.days.map((row) => ({ day: row.date, value: row.total! })),
      goal: null,
      calendar: null,
      bit: null,
    })
    const block = report.blocks.find((one) => one.key === 'changes')
    if (block === undefined || block.key !== 'changes') throw new Error('changes')
    expect(block.changes.length).toBeGreaterThan(0)
    const card = ok(model('c87', data))
    expect(card.table.head).toEqual(['항목', '11월', '10월', '변화'])
    for (const change of block.changes) {
      const row = card.table.rows.find((one) => change.text.startsWith(`${one[0]} · `))
      expect(row, change.text).toBeDefined()
      expect(change.text).toContain(`(${row![2]} → ${row![1]})`)
    }
    expect(card.phrase).toBe(`크게 달라진 것 ${card.table.rows.length}개`)
    expect(card.compare).toBe('10월과 비교')
    const list = vizOf(card, 'list')
    expect(list.rows).toHaveLength(card.table.rows.length)
    expect(card.table.rows.length).toBeLessThanOrEqual(5)
  })

  it('AC-10010.1: 88 내원 흐름 12달 — 달 막대는 reportData 내원 흐름과 같고 이번 달은 집계 중이다', () => {
    const data = collectAll(sources(Q30))
    const report = monthlyReport({ month: '2026-11', today: TODAY, hospitalName: 'x', days: DAYS, daysFrom: '2023-01-01', groups: GROUPS, sales: null, goal: null, calendar: null, bit: null })
    const trend = report.blocks.find((one) => one.key === 'trend')
    if (trend === undefined || trend.key !== 'trend') throw new Error('trend')
    const card = ok(model('c88', data))
    const bars = vizOf(card, 'bars')
    expect(bars.values).toEqual(trend.bars.map((bar) => bar.value))
    expect(bars.labels).toEqual(trend.bars.map((bar) => bar.label))
    expect(bars.partialLast).toBe(true)
    expect(bars.unit).toBe('건')
    expect(card.tags).toEqual(['집계 중'])
    expect(card.phrase).toBe(`11월 ${trend.bars[10]!.value!.toLocaleString('en-US')}건 · 12월은 집계 중`)
    expect(card.alt?.kind).toBe('lines')
  })

  it('AC-10010.1: 88 · 90은 처방 거르기(묶음 · 코드)를 따르고 원장님 거르기는 저장본 달 board로 따른다', () => {
    const data = collectAll(sources(Q30))
    const group = vizOf(model('c88', data, { ...ALL, rx: { kind: 'group', key: K1 } }), 'bars')
    expect(group.values[10]).toBe(workDays('2026-11-01', '2026-11-30').reduce((sum, day) => sum + payload(day).groups[0]!.patients, 0))
    const code = vizOf(model('c88', data, { ...ALL, rx: { kind: 'code', code: 'ds060' } }), 'bars')
    expect(code.values).toEqual(group.values)
    const doc = vizOf(model('c88', data, { ...ALL, doc: 'D01' }), 'bars')
    expect(doc.values).toEqual(Array.from({ length: 12 }, (_, i) => 311 - i))
    // 89는 처방으로 나눈 매출이 없어 흐리게
    expect(model('c89', data, { ...ALL, rx: { kind: 'group', key: K1 } })).toEqual({ kind: 'dim', why: 'rx' })
  })
})

describe('AC-10009.4 85 목표·월말 예상 — 7일까지 · 다 끝난 달 · 목표 없음', () => {
  it('AC-10009.4: 오늘이 7일 이하(12/5)면 월말 예상 대신 "월말 예상은 12/8부터"', () => {
    const card = ok(model('c85', collectAll(sources(Q30))))
    expect(card.phrase).toBe('12/1–12/4 · 4일 지났어요')
    expect(card.compare).toBe('월말 예상은 12/8부터')
    for (const row of card.table.rows) expect(row[4]).toBe('–')
  })

  it('AC-10009.4: 다 끝난 달을 고르면 "{M}월 목표 3가지 가운데 {n}가지를 채웠어요"와 그 달 값이다', () => {
    const nov = workDays('2026-11-01', '2026-11-30')
    const visits = nov.reduce((sum, day) => sum + payload(day).totals.patients, 0)
    const goal = { visits: 600, newPatients: 1_000, revenue: 30 * 50_000 * nov.length }
    const data = collectAll(sources(M11, { goals: { ...sources(M11).goals!, today: '2026-11-20', goal } }))
    const card = ok(model('c85', data))
    expect(card.phrase).toBe('11월 목표 3가지 가운데 2가지를 채웠어요')
    expect(card.table.head).toEqual(['지표', '실적', '목표', '채움'])
    expect(card.table.rows[0]).toEqual(['내원', `${visits.toLocaleString('en-US')}건`, '600건', `${Math.floor((visits * 100) / 600)}%`])
    expect(card.tags).toEqual([])
    const none = collectAll(sources(M11, { goals: { ...sources(M11).goals!, today: '2026-11-20', goal: { visits: null, newPatients: null, revenue: null } } }))
    expect(model('c85', none)).toEqual({ kind: 'empty', note: { title: '', text: '11월에 적은 목표가 없어요' } })
  })

  it('AC-10009.4: 목표를 읽지 못했으면 빈 자리 한 줄이다(모자라요를 그리지 않는다)', () => {
    const card = model('c85', collectAll(sources(Q30, { goals: null })))
    expect(card.kind).toBe('empty')
  })
})

describe('AC-10010.2 91 묶음·주 단위 목표', () => {
  it('AC-10010.2: 묶음마다 이번 주 건수 ÷ 주 목표 막대, 채운 묶음 수 한 줄', () => {
    const card = ok(model('c91', collectAll(sources(Q30))))
    expect(vizOf(card, 'progress').rows).toEqual([
      { label: '도수치료', value: 60, goal: 70, unit: '건' },
      { label: '주사', value: 15, goal: 10, unit: '건' },
    ])
    expect(card.phrase).toBe('묶음 2개 가운데 1개가 주 목표를 채웠어요')
    expect(card.compare).toBe('11/30–12/4')
    expect(card.table.rows).toEqual([
      ['도수치료', '60건', '70건', '85.7%'],
      ['주사', '15건', '10건', '150.0%'],
    ])
  })

  it('AC-10010.2: 목표가 하나도 없으면 안내 한 줄만 보인다', () => {
    const card = model('c91', dataWith(slice({ week: { kind: 'noGoals' } })))
    expect(card).toEqual({ kind: 'empty', note: { title: '', text: '설정에서 묶음마다 주 목표를 적으면 이번 주(월–토) 채운 만큼 보여요.' } })
  })
})

describe('AC-10010.3 89 올해 누적 매출', () => {
  it('AC-10010.3: 1/1~어제 매출 합 · 작년 같은 때와 견준 변화 · 비교 줄', () => {
    const card = ok(model('c89', collectAll(sources(Q30))))
    const now = workDays('2026-01-01', '2026-12-04').reduce((sum, day) => sum + won(day), 0)
    const before = workDays('2025-01-01', '2025-12-04').reduce((sum, day) => sum + won(day), 0)
    expect(card.num).toEqual({ value: now, unit: '원', digits: 0 })
    expect(card.delta).toEqual({ abs: now - before, pct: Math.trunc(((now - before) * 1000) / before) / 10, unit: '원', rate: false, better: 'up' })
    expect(card.compare).toBe(`작년 같은 때 ${before.toLocaleString('en-US')}원`)
    expect(vizOf(card, 'spark').values).toHaveLength(12)
  })

  it('AC-10010.3: 원장님 거르기는 저장본 달 board의 그 원장님 매출을 올해 달마다 더한다(작년과는 견주지 않음)', () => {
    const card = ok(model('c89', collectAll(sources(Q30)), { ...ALL, doc: 'D01' }))
    expect(card.num?.value).toBe(Array.from({ length: 12 }, (_, i) => 15_000_000 + i).reduce((a, b) => a + b, 0))
    expect(card.delta).toBeNull()
  })
})

describe('AC-10010.4 90 다음 달 예상 내원', () => {
  // 달마다 100건, 1월만 150건, 9~11월(올해)만 110건 → 최근 3달 평균 110 × 지난 세 해 1월 흐름 1.5 = 165
  const months = Array.from({ length: 48 }, (_, i) => addMonths('2023-01', i))
  const value = (month: string) => (month.endsWith('-01') ? 150 : ['2026-09', '2026-10', '2026-11'].includes(month) ? 110 : 100)

  it('AC-10010.4: 예상 = 최근 3달 월평균 × 지난 해들 같은 달 흐름의 평균, 범위 = 지난 6달 예상이 틀린 비율의 가운데값', () => {
    const monthly = { months, all: months.map(value), byRx: {} }
    const card = ok(model('c90', dataWith(slice({ monthly }))))
    expect(card.num).toEqual({ value: 165, unit: '건', digits: 0 })
    expect(card.delta).toEqual({ abs: 15, pct: 10, unit: '건', rate: false, better: 'up' })
    // 지난 6달(6~11월)을 그 앞 자료로 예상해 본 틀린 비율: 11월 7/103 · 10월 0.1 · 9월 0.1 · 8~6월 0 → 가운데값 (0 + 7/103) ÷ 2
    // → 165 × (1 ± 0.0339…) = 159.4… – 170.6… → 반올림 159–171
    expect(card.compare).toBe('예상 범위 159–171건 · 작년 1월 150건')
    const spark = vizOf(card, 'spark')
    expect(spark.values).toEqual([...months.slice(-13, -1).map(value), 165])
    expect(spark.partialLast).toBe(true)
  })

  it('AC-10010.4: 지난 해 자료가 하나도 없으면 빈 자리다', () => {
    const monthly = { months, all: months.map((month) => (month >= '2026-01' ? value(month) : null)), byRx: {} }
    expect(model('c90', dataWith(slice({ monthly }))).kind).toBe('empty')
  })
})

describe('AC-10010.5 101 자료 점검', () => {
  it('AC-10010.5: 다 있는 날 수가 큰 숫자이고 빠진 날은 날짜와 무엇만 있는지 적는다', () => {
    const check = {
      kind: 'ok' as const,
      worked: 4,
      complete: 2,
      days: [
        { day: '11/20', has: 'both' as const },
        { day: '11/21', has: 'revenue' as const },
        { day: '11/22', has: 'both' as const },
        { day: '11/24', has: 'visits' as const },
      ],
    }
    const card = ok(model('c101', dataWith(slice({ check }))))
    expect(card.num).toEqual({ value: 2, unit: '일', digits: 0 })
    expect(card.compare).toBe('확인할 날 2일: 11/21 (매출만 있음), 11/24 (내원만 있음)')
    expect(vizOf(card, 'custom')).toMatchObject({ key: 'c101', data: { days: check.days } })
    expect(card.table.rows[1]).toEqual(['11/21', '없음', '있음'])
    const clean = ok(model('c101', dataWith(slice({ check: { kind: 'ok', worked: 1, complete: 1, days: [{ day: '11/20', has: 'both' }] } }))))
    expect(clean.compare).toBe('빠진 날 없음')
  })
})

describe('AC-10010.6 92 비슷한 병원 평균', () => {
  it('AC-10010.6: 지표마다 우리 값 · 가운데값 · 차이, 병원 수는 받은 수', () => {
    const data = collectAll(sources(Q30))
    const card = ok(model('c92', data))
    expect(card.table.head).toEqual(['항목', '우리 병원', '가운데값', '차이'])
    expect(card.table.rows).toEqual([
      ['내원', '700건', '650건', '+50건'],
      ['건당 진료비', '50,000원', '45,200원', '+4,800원'],
      ['30일 재방문율', '62.4%', '57.0%', '+5.4%p'],
      ['1회 신환', '31.8%', '35.2%', '−3.4%p'],
    ])
    expect(card.phrase).toBe('4가지 모두 가운데값보다 좋아요')
    expect(card.compare).toBe('정형외과 9곳 가운데값 · 다른 병원 이름은 보이지 않아요')
    expect(fillPeerHow(itemById('c92')!.how, data)).toBe('이 웹앱을 쓰는 정형외과 9곳의 가운데값이에요. 다른 병원 이름은 보이지 않아요.')
  })

  it('AC-10010.6: 0줄이면 "견줄 병원이 아직 5곳보다 적어요"만 보인다', () => {
    const data = collectAll(sources(Q30, { server: { ...sources(Q30).server, peers: [] } }))
    expect(model('c92', data)).toEqual({ kind: 'empty', note: { title: '', text: '견줄 병원이 아직 5곳보다 적어요' } })
  })
})

// 모델이 낸 모든 값에 NaN · undefined · Infinity가 없는지(글자 안의 'NaN' 등 포함)
function clean(value: unknown, path: string): void {
  if (value === undefined) throw new Error(`${path}: undefined`)
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`${path}: ${value}`)
    return
  }
  if (typeof value === 'string') {
    if (/NaN|undefined|Infinity/.test(value)) throw new Error(`${path}: ${value}`)
    return
  }
  if (Array.isArray(value)) value.forEach((item, i) => clean(item, `${path}[${i}]`))
  else if (typeof value === 'object' && value !== null) for (const [key, item] of Object.entries(value)) clean(item, `${path}.${key}`)
}

describe('AC-10004.7 요약 탭 카드 9개 × 기간 셋 × 거르기 셋: NaN · undefined · Infinity 없음', () => {
  const periods = [Q30, M11, THIS]
  const ctxs: BoardCtx[] = [ALL, { ...ALL, rx: { kind: 'group', key: K1 } }, { ...ALL, doc: 'D01' }]
  it.each(periods.map((at) => [at.key, at] as const))('AC-10004.7: 기간 %s', (_key, at) => {
    const datas = [collectAll(sources(at)), collectAll({ ...blankSources(at), clinic: { name: 'x', emr: 'bit', hours: null } }), collectAll({ ...sources(at), clinic: { name: 'x', emr: 'uisarang', hours: null } })]
    for (const data of datas) {
      for (const item of itemsOf('summary')) {
        for (const ctx of ctxs) {
          const card = cardModel(item, data, ctx)
          expect(card.kind).not.toBe(undefined)
          expect(() => clean(card, `${item.id}`)).not.toThrow()
        }
      }
    }
  })
})
