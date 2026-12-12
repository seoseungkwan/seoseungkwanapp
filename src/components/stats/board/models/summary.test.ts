import { describe, expect, it } from 'vitest'
import { monthlyReport } from '@/components/stats/report/reportData'
import { buildAlerts } from '@/lib/analytics/alerts'
import { addDays, eachDay, weekdayOf } from '@/lib/analytics/dates'
import { goalPace, statsDayValues } from '@/lib/analytics/goalPace'
import type { BoardCtx, BoardPeriod, CardModel, Viz } from '@/types/statsBoard'
import { blankSources, collectAll, type BoardData, type BoardSlices } from '../collect'
import type { SummarySlice } from '../collect/summary'
import { GROUPS, K1, K2, M11, Q30, THIS, TODAY, payload, summaryPeriod as period, summarySources as sources, won, workDays } from '../fixtures/summary'
import { itemsOf } from '../registry'
import { cardModel } from './index'
import { MODELS, fillPeerHow } from './summary'

// 요약 탭 카드 모델(stats-board REQ-10010 · AC-10009.4 · AC-10004.7): 합계 조각 → 카드 모델(순수).
// 이미 있는 카드(72 · 85 · 87 · 88)는 지금 셈 함수(alerts · goalPace · reportData)와 같은 숫자다. 시험 자료는 fixtures/summary.ts(모두 지어낸 값)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const DAYS = sources().days!
const REVENUE = sources().revenue!

const SUMMARY_IDS = ['c72', 'c85', 'c91', 'c89', 'c101', 'c87', 'c88', 'c92']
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

describe('AC-10010.1 요약 탭 모델 여덟', () => {
  it('AC-10010.1: 요약 탭 항목 8개(90 뺌) 모두 모델이 있고 그 밖 열쇠는 없다', () => {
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

  it('AC-10010.1·AC-10034.1·AC-10035.2: 85 목표·월말 예상 — 8일부터는 지금까지 · 채움 · 월말 예상이 goalPace와 같고 꼬리 글은 세로줄 뜻', () => {
    const today = '2026-11-18'
    const at = period({ today })
    const data = collectAll(sources(at, { goals: { ...sources(at).goals!, today, revenue: 'failed' } }))
    const sundays = eachDay({ from: addDays(today, -56), to: '2026-11-30' }).filter((day) => weekdayOf(day) === 7)
    const pace = goalPace({ today, goal: 600, days: statsDayValues(DAYS, 'visits'), closed: sundays })
    const card = ok(model('c85', data))
    expect(card.phrase).toBe('11/1–11/17 · 17일 지났어요')
    expect(card.compare).toBe('세로줄은 오늘이에요. 파란 막대가 세로줄보다 길면 목표보다 빨라요.')
    expect(card.tags).toEqual(['집계 중'])
    expect(card.table.head).toEqual(['항목', '지금까지', '목표', '목표의 몇 %', '이 속도면 월말'])
    expect(card.table.rows[0]).toEqual(['내원', `${pace.soFar.toLocaleString('en-US')}건`, '600건', `${pace.donePct}%`, `${pace.forecast.toLocaleString('en-US')}건`])
    // 매출 하루 숫자를 못 읽으면 그 줄은 숫자를 지어내지 않는다
    expect(card.table.rows[2]).toEqual(['매출', '–', '4,000만 원', '–', '–'])
  })

  it('AC-12603.5: 87 비교 글의 과/와는 닫는 괄호를 떼고 정한다 — 11/28 (토)와 · 11/27 (금)과', () => {
    const compareOf = (prev: string, prevName: string) =>
      ok(model('c87', collectAll(sources(period({ key: 'custom', name: '11/30 (월)', range: { from: '2026-11-30', to: '2026-11-30' }, prev: { from: prev, to: prev }, prevName, span: 'day' }))))).compare
    expect(compareOf('2026-11-28', '11/28 (토)')).toBe('11/28 (토)와 비교')
    expect(compareOf('2026-11-27', '11/27 (금)')).toBe('11/27 (금)과 비교')
  })

  it('AC-10010.1·AC-10034.1: 87 달라진 것 — 다 끝난 달(11월)이면 reportData 달라진 것의 앞 값 → 이번 값과 같다', () => {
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
    expect(card.phrase).toBe(`가장 크게 달라진 것: ${card.table.rows[0]![0]} ${card.table.rows[0]![3]}`)
    expect(card.compare).toBe('10월과 비교')
    const list = vizOf(card, 'list')
    expect(list.rows).toHaveLength(card.table.rows.length)
    expect(card.table.rows.length).toBeLessThanOrEqual(5)
  })

  it('AC-10010.1·AC-10034.1: 87 같은 항목은 화살표 없이 – 0(+0.0% ▲를 쓰지 않음), 앞 값이 0이면 비율 없이 늘어남', () => {
    const base = collectAll(sources())
    const rows = [
      { name: '내원', unit: '건' as const, now: 830, before: 597 },
      { name: '신환', unit: '명' as const, now: 52, before: 52 },
      { name: '주사', unit: '건' as const, now: 5, before: 0 },
    ]
    const data: BoardData = { ...base, slices: { ...base.slices, summary: { ...base.slices.summary, changes: { kind: 'ok', rows } } } }
    const card = ok(model('c87', data))
    const list = vizOf(card, 'list')
    const byText = Object.fromEntries(list.rows.map((row) => [row.text, row]))
    expect(byText['내원 830건']).toMatchObject({ dir: 'up', pct: 39 })
    expect(byText['신환 52명']).toMatchObject({ dir: 'flat', pct: 0 })
    expect(byText['주사 5건']).toMatchObject({ dir: 'up', pct: null })
    const change = Object.fromEntries(card.table.rows.map((row) => [row[0], row[3]]))
    expect(change).toEqual({ 내원: '+39.0%', 신환: '– 0', 주사: '+5건' })
    // AC-10034.1: 머리 글은 가장 크게 달라진 첫 줄 이름과 그 변화
    expect(card.phrase).toBe('가장 크게 달라진 것: 내원 +39.0%')
  })

  it('AC-10010.1·AC-10034.1: 88 내원 흐름 12달 — 달 막대는 reportData 내원 흐름과 같고 이번 달은 아직 세는 중이다', () => {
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
    expect(card.phrase).toBe(`11월 내원 ${trend.bars[10]!.value!.toLocaleString('en-US')}건 · 12월은 아직 세는 중`)
    expect(card.alt?.kind).toBe('lines')
  })

  it('AC-10010.1: 88은 처방 거르기(묶음 · 코드)를 따르고 원장님 거르기는 저장본 달 board로 따른다', () => {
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
  it('AC-10009.4·AC-10034.1·AC-10035.2: 오늘이 7일 이하(12/5)면 월말 예상 대신 "월말 예상은 12/8부터 보여요 (7일은 지나야 믿을 만해요)"와 세로줄 꼬리 글', () => {
    const card = ok(model('c85', collectAll(sources(Q30))))
    expect(card.phrase).toBe('12/1–12/4 · 4일 지났어요')
    expect(card.compare).toBe('월말 예상은 12/8부터 보여요 (7일은 지나야 믿을 만해요) · 세로줄은 오늘이에요. 파란 막대가 세로줄보다 길면 목표보다 빨라요.')
    for (const row of card.table.rows) expect(row[4]).toBe('–')
  })

  it('AC-10009.4·AC-10034.1: 다 끝난 달을 고르면 "{M}월 목표 3가지 가운데 {n}가지를 채웠어요"와 그 달 값이다', () => {
    const nov = workDays('2026-11-01', '2026-11-30')
    const visits = nov.reduce((sum, day) => sum + payload(day).totals.patients, 0)
    const goal = { visits: 600, newPatients: 1_000, revenue: 30 * 50_000 * nov.length }
    const data = collectAll(sources(M11, { goals: { ...sources(M11).goals!, today: '2026-11-20', goal } }))
    const card = ok(model('c85', data))
    expect(card.phrase).toBe('11월 목표 3가지 가운데 2가지를 채웠어요')
    expect(card.table.head).toEqual(['항목', '그 달 결과', '목표', '목표의 몇 %'])
    // 다 끝난 달은 세로줄(오늘)이 없어 꼬리 글도 없다
    expect(card.compare).toBeNull()
    expect(card.table.rows[0]).toEqual(['내원', `${visits.toLocaleString('en-US')}건`, '600건', `${Math.floor((visits * 100) / 600)}%`])
    expect(card.tags).toEqual([])
    const none = collectAll(sources(M11, { goals: { ...sources(M11).goals!, today: '2026-11-20', goal: { visits: null, newPatients: null, revenue: null } } }))
    expect(model('c85', none)).toEqual({ kind: 'empty', note: { title: '', text: '11월에 적은 목표가 없어요' } })
  })

  it('AC-10035.2: 이번 달 목표를 하나도 적지 않았으면(막대 · 세로줄 없음) 8일부터는 꼬리 글이 없다', () => {
    const today = '2026-11-18'
    const at = period({ today })
    const data = collectAll(sources(at, { goals: { ...sources(at).goals!, today, goal: { visits: null, newPatients: null, revenue: null } } }))
    const card = ok(model('c85', data))
    expect(card.compare).toBeNull()
  })

  it('AC-10009.4: 목표를 읽지 못했으면 빈 자리 한 줄이다(모자라요를 그리지 않는다)', () => {
    const card = model('c85', collectAll(sources(Q30, { goals: null })))
    expect(card.kind).toBe('empty')
  })
})

describe('AC-10010.2 91 묶음·주 단위 목표', () => {
  it('AC-10010.2·AC-10034.1: 묶음마다 이번 주 건수 ÷ 주 목표 막대, 채운 치료 수 한 줄', () => {
    const card = ok(model('c91', collectAll(sources(Q30))))
    expect(vizOf(card, 'progress').rows).toEqual([
      { label: '도수치료', value: 60, goal: 70, unit: '건' },
      { label: '주사', value: 15, goal: 10, unit: '건' },
    ])
    expect(card.phrase).toBe('치료 2가지 가운데 1가지가 이번 주 목표를 채웠어요')
    expect(card.table.head).toEqual(['치료', '이번 주', '주 목표', '목표의 몇 %'])
    expect(card.compare).toBe('11/30–12/4')
    expect(card.table.rows).toEqual([
      ['도수치료', '60건', '70건', '85.7%'],
      ['주사', '15건', '10건', '150.0%'],
    ])
  })

  it('AC-10010.2·AC-10034.1: 목표가 하나도 없으면 안내 한 줄만 보인다', () => {
    const card = model('c91', dataWith(slice({ week: { kind: 'noGoals' } })))
    expect(card).toEqual({ kind: 'empty', note: { title: '', text: '설정에서 치료마다 주 목표를 적으면 이번 주(월–토) 얼마나 채웠는지 보여요.' } })
  })
})

describe('AC-10010.3 89 올해 누적 매출', () => {
  it('AC-10010.3·AC-10034.1: 1/1~어제 매출 합 · 작년 같은 때와 견준 변화 · 비교 줄', () => {
    const card = ok(model('c89', collectAll(sources(Q30))))
    const now = workDays('2026-01-01', '2026-12-04').reduce((sum, day) => sum + won(day), 0)
    const before = workDays('2025-01-01', '2025-12-04').reduce((sum, day) => sum + won(day), 0)
    expect(card.num).toEqual({ value: now, unit: '원', digits: 0 })
    expect(card.delta).toEqual({ abs: now - before, pct: Math.trunc(((now - before) * 1000) / before) / 10, unit: '원', rate: false, better: 'up' })
    expect(card.compare).toBe(`작년 같은 때 ${before.toLocaleString('en-US')}원`)
    expect(vizOf(card, 'spark').values).toHaveLength(12)
    expect(card.table.head).toEqual(['달', '1월부터 그 달까지 매출'])
  })

  it('AC-10010.3·AC-10034.1: 원장님 거르기는 저장본 달 board의 그 원장님 매출을 올해 달마다 더한다(작년과는 견주지 않음)', () => {
    const card = ok(model('c89', collectAll(sources(Q30)), { ...ALL, doc: 'D01' }))
    expect(card.num?.value).toBe(Array.from({ length: 12 }, (_, i) => 15_000_000 + i).reduce((a, b) => a + b, 0))
    expect(card.delta).toBeNull()
    expect(card.compare).toBe('원장 A · 2026년 달마다 저장된 매출을 더했어요')
    expect(card.table.head).toEqual(['달', '1월부터 그 달까지 매출'])
  })
})

describe('AC-10001.1 90 다음 달 예상 내원은 뺐다', () => {
  it('AC-10001.1: 90 모델이 없고 요약 조각의 달 합계는 12달만 둔다(90만 쓰던 48달은 지움)', () => {
    expect(MODELS.c90).toBeUndefined()
    expect(slice().monthly?.months).toHaveLength(12)
    expect(slice().monthly?.months.at(-1)).toBe('2026-12')
  })
})

describe("AC-10026.1 원장님 열쇠 'd:' + 코드", () => {
  // 저장본 board 원장님 줄 열쇠 'd:D01'을 숫자만 6자리 코드 'd:123456'으로 바꿔도 그 원장님을 고르면 같은 숫자다
  const swap = <T,>(value: T): T => JSON.parse(JSON.stringify(value).replaceAll('"d:D01"', '"d:123456"')) as T
  const renamed = (at: BoardPeriod) => {
    const src = sources(at)
    return { ...src, totals: swap(src.totals), months: swap(src.months) }
  }
  const D01: BoardCtx = { ...ALL, doc: 'D01' }
  const NUM: BoardCtx = { ...ALL, doc: '123456' }

  it("AC-10026.1: 요약 조각의 원장님 달 칸 · 원장님 줄 열쇠는 'd:' + 코드다", () => {
    expect(Object.keys(slice().docMonths.visits)).toEqual(['d:D01'])
    expect(Object.keys(slice().docMonths.revenue)).toEqual(['d:D01'])
    expect(slice().docs?.map((doc) => doc.key)).toEqual(['d:D01'])
  })

  it('AC-10026.1: 숫자만 6자리 원장님 코드를 골라도 docKey로 읽어 88 · 89 · 87이 같은 숫자다', () => {
    const before = collectAll(sources(Q30))
    const after = collectAll(renamed(Q30))
    expect(vizOf(model('c88', after, NUM), 'bars').values).toEqual(vizOf(model('c88', before, D01), 'bars').values)
    expect(ok(model('c89', after, NUM)).num).toEqual(ok(model('c89', before, D01)).num)
    expect(ok(model('c87', after, NUM)).table).toEqual(ok(model('c87', before, D01)).table)
  })
})

describe('AC-10010.5 101 자료 점검', () => {
  it('AC-10010.5·AC-10034.1·AC-10035.2·AC-10037.6: 다 있는 날 수를 머리 글로, 빠진 날은 날짜와 무엇이 빠졌는지 문장 한 줄로만 적는다(꼬리 글 없음)', () => {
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
    expect(card.num).toBeNull()
    expect(card.phrase).toBe('2일은 내원·매출이 다 저장됐어요')
    expect(card.compare).toBeNull()
    expect(vizOf(card, 'sentences').rows).toEqual([{ text: '진료한 4일 가운데 2일이 빠졌어요: 11/21 (내원 숫자 빠짐), 11/24 (매출 숫자 빠짐)', tone: 'bad', sub: null }])
    expect(card.table.head).toEqual(['날', '내원', '매출'])
    expect(card.table.rows[1]).toEqual(['11/21', '없음', '있음'])
    const clean = ok(model('c101', dataWith(slice({ check: { kind: 'ok', worked: 1, complete: 1, days: [{ day: '11/20', has: 'both' }] } }))))
    expect(clean.compare).toBeNull()
    expect(clean.phrase).toBe('1일은 내원·매출이 다 저장됐어요')
    expect(vizOf(clean, 'sentences').rows).toEqual([{ text: '진료한 1일 모두 저장됐어요', tone: 'good', sub: null }])
  })

  it('AC-10035.2·AC-10037.6: 빠진 날이 5일을 넘으면 앞 5일만 적고 " 외 {r}일"을 붙인다(꼬리 글에 날 목록을 다시 쓰지 않음)', () => {
    const days = [
      { day: '11/2', has: 'both' as const },
      ...['11/3', '11/4', '11/5', '11/6', '11/7', '11/9', '11/10'].map((day, i) => ({ day, has: i % 2 === 0 ? ('visits' as const) : ('revenue' as const) })),
    ]
    const card = ok(model('c101', dataWith(slice({ check: { kind: 'ok', worked: 8, complete: 1, days } }))))
    expect(card.compare).toBeNull()
    expect(vizOf(card, 'sentences').rows).toEqual([
      {
        text: '진료한 8일 가운데 7일이 빠졌어요: 11/3 (매출 숫자 빠짐), 11/4 (내원 숫자 빠짐), 11/5 (매출 숫자 빠짐), 11/6 (내원 숫자 빠짐), 11/7 (매출 숫자 빠짐) 외 2일',
        tone: 'bad',
        sub: null,
      },
    ])
  })
})

describe('AC-10010.6 92 비슷한 병원 평균', () => {
  it('AC-10010.6·AC-10034.1·AC-10034.6: 지표마다 우리 값 · 보통 병원 · 보통 병원보다(비율 줄은 %p 없이 더 높아요 · 더 낮아요), 병원 수는 받은 수', () => {
    const data = collectAll(sources(Q30))
    const card = ok(model('c92', data))
    expect(card.table.head).toEqual(['항목', '우리 병원', '보통 병원', '보통 병원보다'])
    expect(card.table.rows).toEqual([
      ['내원', '700건', '650건', '50건 많아요'],
      ['한 번 평균 진료비', '50,000원', '45,200원', '4,800원 많아요'],
      ['30일 안에 다시 온 신환 비율', '62.4%', '57.0%', '더 높아요'],
      ['한 번만 온 신환 비율', '31.8%', '35.2%', '더 낮아요'],
    ])
    expect(JSON.stringify(card)).not.toContain('%p')
    expect(card.phrase).toBe('4가지 모두 보통 병원보다 좋아요')
    expect(card.compare).toBe('보통 병원 = 정형외과 9곳을 줄 세운 한가운데 병원 · 다른 병원 이름은 보이지 않아요')
    const how = "우리 병원 숫자가 이 웹앱을 쓰는 다른 정형외과와 견줘 어떤지 보여요. 정형외과 {n}곳의 숫자를 차례로 줄 세워 한가운데 병원 값을 '보통 병원'으로 쓰고, 다른 병원 이름은 보이지 않아요."
    expect(fillPeerHow(how, data)).toBe("우리 병원 숫자가 이 웹앱을 쓰는 다른 정형외과와 견줘 어떤지 보여요. 정형외과 9곳의 숫자를 차례로 줄 세워 한가운데 병원 값을 '보통 병원'으로 쓰고, 다른 병원 이름은 보이지 않아요.")
  })

  it('AC-10034.1·AC-10034.6: 같으면 같아요, 적으면 {n}{단위} 적어요, 일부 줄만 좋으면 "{k}가지 가운데 {g}가지가 보통 병원보다 좋아요"', () => {
    const peers = {
      kind: 'ok' as const,
      n: 9,
      rows: [
        { metric: 'newPatients', ours: 60, median: 60, n: 9 },
        { metric: 'perDay', ours: 27.5, median: 30.1, n: 9 },
        { metric: 'revisit30', ours: 57, median: 57, n: 9 },
        { metric: 'visits', ours: 700, median: 650, n: 9 },
      ],
    }
    const card = ok(model('c92', dataWith(slice({ peers }))))
    expect(card.table.rows).toEqual([
      ['신환', '60명', '60명', '같아요'],
      ['하루 평균 내원', '27.5건', '30.1건', '2.6건 적어요'],
      ['30일 안에 다시 온 신환 비율', '57.0%', '57.0%', '같아요'],
      ['내원', '700건', '650건', '50건 많아요'],
    ])
    expect(card.phrase).toBe('4가지 가운데 1가지가 보통 병원보다 좋아요')
  })

  it('AC-10010.6: 0줄이면 "견줄 병원이 아직 5곳보다 적어요"만 보인다', () => {
    const data = collectAll(sources(Q30, { server: { ...sources(Q30).server, peers: [] } }))
    expect(model('c92', data)).toEqual({ kind: 'empty', note: { title: '', text: '견줄 병원이 아직 5곳보다 적어요' } })
  })
})

describe('AC-10034.5 아직 불러오지 않음 안내', () => {
  const NOT_LOADED = {
    title: '이 기간 숫자가 아직 없어요',
    text: '비트 PC에서 [이 기간 불러오기]를 누르면 보여요. 다른 병원을 볼 때는 그 병원 비트 PC에서 웹앱을 열면 저장돼요.',
  }
  it('AC-10034.5: 91 · 92 · 87(원장님)이 아직 불러오지 않은 기간이면 굵은 글 · 뒤 글이 새 안내다', () => {
    expect(model('c91', dataWith(slice({ week: { kind: 'missing' } })))).toEqual({ kind: 'empty', note: NOT_LOADED })
    expect(model('c92', dataWith(slice({ peers: { kind: 'notLoaded' } })))).toEqual({ kind: 'empty', note: NOT_LOADED })
    expect(model('c87', dataWith(slice({ docs: null })), { ...ALL, doc: 'D01' })).toEqual({ kind: 'empty', note: NOT_LOADED })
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

describe('AC-10004.7 요약 탭 카드 8개 × 기간 셋 × 거르기 셋: NaN · undefined · Infinity 없음', () => {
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
