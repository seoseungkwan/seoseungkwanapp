import { describe, expect, it } from 'vitest'
import { calendarRange } from '@/lib/clinic/format'
import { averageText, foldHours, foldWindow, visitHours, withoutWeekdays } from '@/lib/analytics/visitHours'
import { DEFAULT_HOURS } from '@/types/clinicProfile'
import type { BoardCtx, CardModel, Viz } from '@/types/statsBoard'
import { blankSources, collectAll, type BoardData } from '../collect'
import type { OpsSlice } from '../collect/ops'
import type { StayTotals } from '@/lib/analytics/board/stays'
import type { StayCardData } from '../stay/types'
import { OPS_G1, OPS_HEAT, OPS_MONTHS, OPS_PERIODS, OPS_PREV_STAYS, OPS_SLICE, OPS_STAYS, opsData } from '../fixtures/ops'
import { itemById, itemsOf, SUMMARY_CELLS } from '../registry'
import { cardModel } from './index'
import { MODELS, stayView } from './ops'

// 운영·예약 탭 카드 모델(spec stats-board REQ-10016 · REQ-10004): 합계 조각(OpsSlice) + 거르기 → 카드 모델, 순수.
// 이미 있는 카드(70 · 69 · 71 · 93 · 94)의 숫자는 지금 셈(visitHours · 요일별 · holidayEffect · calendarCounts)과 같다.
// 숫자·이름은 모두 지어낸 값이다. 2026-12-05는 토요일이다
const G1 = OPS_G1
const Q30 = OPS_PERIODS.q30d
const M11 = OPS_PERIODS.m11
const YTD = OPS_PERIODS.ytd
const HEAT = OPS_HEAT
const MONTHS = OPS_MONTHS
const SLICE = OPS_SLICE
const data = opsData

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const DOC: BoardCtx = { ...ALL, doc: '01' }
const RX: BoardCtx = { ...ALL, rx: { kind: 'group', key: G1 } }
const DOC_CODE: BoardCtx = { ...ALL, doc: '01', rx: { kind: 'code', code: 'mm042' } }

type Ok = Extract<CardModel, { kind: 'ok' }>
function run(id: string, d: BoardData = data(), ctx: BoardCtx = ALL): CardModel {
  const model = MODELS[id]
  if (model === undefined) throw new Error(`${id} 모델 없음`)
  return model(d, ctx)
}
function ok(id: string, d?: BoardData, ctx?: BoardCtx): Ok {
  const got = run(id, d, ctx)
  if (got.kind !== 'ok') throw new Error(`${id}: ${JSON.stringify(got)}`)
  return got
}
function vizOf<K extends Viz['kind']>(model: Ok, kind: K): Extract<Viz, { kind: K }> {
  expect(model.viz?.kind).toBe(kind)
  return model.viz as Extract<Viz, { kind: K }>
}
const noteOf = (got: CardModel) => (got.kind === 'empty' ? got.note.title : `(${got.kind})`)

/** NaN · Infinity · undefined가 어느 칸에도 없다(AC-10004.7) */
function expectClean(value: unknown, path: string): void {
  if (typeof value === 'number') expect(Number.isFinite(value), path).toBe(true)
  else if (typeof value === 'string') expect(value, path).not.toMatch(/NaN|undefined|Infinity/)
  else if (Array.isArray(value)) value.forEach((item, i) => expectClean(item, `${path}[${i}]`))
  else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      expect(item, `${path}.${key}`).not.toBeUndefined()
      expectClean(item, `${path}.${key}`)
    }
  } else expect(value === null || typeof value === 'boolean', path).toBe(true)
}

describe('AC-10016.1 운영·예약 카드 12개가 모두 모델을 가진다', () => {
  it('AC-10016.1 · AC-10905.1: 운영·예약 탭 항목 12개(대기 시간 73 · 비트 예약 안 옴률 95 없음, 102 환자가 머문 시간 더함)에 모델이 하나씩 있다', () => {
    const ids = itemsOf('ops').map((one) => one.id)
    expect(ids).toHaveLength(12)
    expect(ids).toContain('c102')
    expect(ids).not.toContain('c73')
    expect(ids).not.toContain('c95')
    expect(MODELS.c95).toBeUndefined()
    expect(Object.keys(MODELS).sort()).toEqual([...ids].sort())
  })
})

describe('AC-10016.1 이미 있는 카드는 지금 셈과 같은 숫자', () => {
  it('AC-10016.1: 70 시간대별 접수(전체)는 visitHours 칸을 병원 진료시간으로 접고(휴진 요일 뺌) 하루 평균을 칸마다 그린다', () => {
    const model = ok('c70')
    const want = withoutWeekdays(foldHours(HEAT, foldWindow(calendarRange(DEFAULT_HOURS))), [7])
    const heat = vizOf(model, 'heat')
    expect(heat.rows).toEqual(['월', '화', '수', '목', '금', '토'])
    expect(heat.cols).toEqual(want.hours.map((hour) => `${hour}시`))
    expect(heat.unit).toBe('건')
    want.rows.forEach((row, r) =>
      row.cells.forEach((sum, c) => expect(heat.cells[r][c]).toBe(row.openDays === 0 ? null : Number(averageText(sum / row.openDays) === '–' ? 0 : averageText(sum / row.openDays)))),
    )
    expect(model.phrase).toBe(`가장 붐비는 때: 월요일 10시 (하루 평균 ${averageText(want.peak!.average)}건)`)
    expect(model.num).toBeNull()
    expect(model.table.head).toEqual(['요일', ...want.hours.map((hour) => `${hour}시`)])
    expect(model.table.rows[0][0]).toBe('월')
  })

  it('AC-10016.1: 70 거르기 — 원장님은 그 원장님 접수, 처방은 그 처방 받은 접수, 둘 다면 겹친 접수를 같은 칸 규칙으로 그린다', () => {
    const byDoc = vizOf(ok('c70', data(), DOC), 'heat')
    // 원장 A: 월 08:50(9시 칸으로 접힘) · 13:00 → 월 9시 1건 ÷ 월 4일 = 0.25 → 0.3, 월 13시 0.3
    expect(byDoc.cells[0][0]).toBe(0.3)
    expect(byDoc.cells[0][4]).toBe(0.3)
    const byRx = vizOf(ok('c70', data(), RX), 'heat')
    expect(byRx.cells[0][0]).toBe(1.5) // 6 ÷ 4
    expect(byRx.cells[1][0]).toBe(1) // 4 ÷ 4
    const both = vizOf(ok('c70', data(), DOC_CODE), 'heat') // 코드는 대문자로 찾는다
    expect(both.cells[0][0]).toBe(1)
    // 저장하지 않은 코드(위 30개 밖)는 나눌 수 없어 흐리게
    expect(run('c70', data(), { ...ALL, rx: { kind: 'code', code: 'ZZ999' } })).toEqual({ kind: 'dim', why: 'rx' })
  })

  it('AC-10016.1 · AC-10034.3: 69 요일별 내원은 요일마다 하루 평균(WeekdaySection 값) 막대이고 큰 숫자는 하루 평균 내원 · 변화 · 꼬리 글 하루 평균 내원 {비교} → {기간}이다', () => {
    const model = ok('c69')
    const bars = vizOf(model, 'bars')
    expect(bars.labels).toEqual(['월', '화', '수', '목', '금', '토'])
    expect(bars.values).toEqual([112, 101, 96, 99, 103, 58])
    expect(bars.unit).toBe('건')
    expect(model.num).toEqual({ value: 95, unit: '건', digits: 0 })
    expect(model.delta).toEqual({ abs: 5, pct: 5.5, unit: '건', rate: false, better: 'up' })
    expect(model.phrase).toBe('월요일이 가장 많아요 (하루 112건)')
    expect(model.compare).toBe('하루 평균 내원 지난 30일 90건 → 최근 30일 95건')
    const yoy = ok('c69', data(), { ...ALL, cmp: 'yoy' })
    expect(yoy.delta).toEqual({ abs: 15, pct: 18.7, unit: '건', rate: false, better: 'up' })
    expect(yoy.compare).toBe('하루 평균 내원 작년 같은 때 80건 → 최근 30일 95건')
    const month = ok('c69', data({}, { period: M11 }), { ...ALL, cmp: 'yoy' })
    expect(month.compare).toBe('하루 평균 내원 작년 같은 달 80건 → 11월 95건')
  })

  it('AC-10016.1 · AC-10034.3: 69 거르기는 Worker 합계(요일 접수 ÷ 접수 있던 날, 버림)이고 작년 비교는 견줄 수 없다', () => {
    const model = ok('c69', data(), RX)
    // 접수 있던 날이 있는 요일 모두(그 처방 접수가 없는 요일은 0)
    expect(vizOf(model, 'bars').labels).toEqual(['월', '화', '수', '목', '금', '토', '일'])
    expect(vizOf(model, 'bars').values).toEqual([2, 1, 0, 0, 0, 0, 0])
    expect(model.num).toEqual({ value: 0, unit: '건', digits: 0 }) // 12건 ÷ 25일
    expect(model.delta).toEqual({ abs: 0, pct: null, unit: '건', rate: false, better: 'up' }) // 8 ÷ 24 = 0 → 앞 값 0이라 비율 없음
    const doc = ok('c69', data(), DOC) // 원장 A 접수 2건 ÷ 25일, 비교 기간에 원장 A 접수 없음
    expect(vizOf(doc, 'bars').values).toEqual([0, 0, 0, 0, 0, 0, 0])
    expect(doc.compare).toBe('하루 평균 내원 지난 30일 0건 → 최근 30일 0건')
    const yoy = ok('c69', data(), { ...RX, cmp: 'yoy' })
    expect(yoy.delta).toBeNull()
    expect(yoy.compare).toBe('작년 같은 달과는 견줄 수 없어요')
  })

  it('AC-10016.1 · AC-10034.3: 71 휴일 앞뒤는 holidayEffect 세 줄 표이고 한 줄 글은 평소와 가장 다른 연휴 앞뒤 날이다(날이 5일보다 적으면 그 칸은 아직 몰라요)', () => {
    const model = ok('c71')
    expect(model.table).toEqual({
      head: ['날', '날 수', '하루 평균 내원', '평소보다'],
      rows: [
        ['평소', '240일', '95건', '–'],
        ['연휴 전날', '6일', '118건', '+25%'],
        ['연휴 다음 날', '6일', '131건', '+38%'],
      ],
      lefts: [0],
    })
    expect(model.phrase).toBe('연휴 다음 날은 평소보다 38% 많아요')
    expect(vizOf(model, 'table').table).toEqual(model.table)
    const few = ok('c71', data({ holiday: [SLICE.holiday![0], { ...SLICE.holiday![1], days: 3 }, { ...SLICE.holiday![2], days: 2, vsUsual: -12 }] }))
    expect(few.table.rows[1][3]).toBe('날이 5일보다 적어 아직 몰라요')
    expect(few.phrase).toBeNull()
    expect(noteOf(run('c71', data({ holiday: null })))).toBe('자료 없음')
  })

  it('AC-10016.1 · AC-10034.3: 93 12달 예약은 monthTrend 막대(이번 달 집계 중)이고 큰 숫자는 마지막 다 찬 달, 꼬리 글은 그 달 예약 가운데 세 비율(버림)이다', () => {
    const model = ok('c93')
    const bars = vizOf(model, 'bars')
    expect(bars.labels).toEqual(['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'])
    expect(bars.values).toEqual(MONTHS.map((m) => m.total))
    expect(bars.partialLast).toBe(true)
    expect(model.num).toEqual({ value: 1284, unit: '건', digits: 0 })
    expect(model.delta).toEqual({ abs: 84, pct: 7, unit: '건', rate: false, better: 'up' })
    expect(model.compare).toBe('11월 예약 가운데 취소 8.4% · 날짜 바꿈 5.1% · 안 옴 6.4%')
    expect(model.tags).toEqual(['집계 중'])
    expect(model.table.head).toEqual(['달', '예약', '취소', '날짜 바꿈', '안 옴', '취소 비율', '날짜 바꾼 비율', '안 온 비율'])
    expect(model.table.rows[10]).toEqual(['11월', '1,284건', '108건', '66건', '83건', '8.4%', '5.1%', '6.4%'])
  })

  it('AC-10016.1 · AC-10034.3: 94 종류별 예약은 보는 기간 rateSummary 종류별 줄(예약 · 취소 · 안 온 비율)이고 한 줄 글은 안 온 비율이 가장 높은 종류다', () => {
    const model = ok('c94')
    expect(model.table.head).toEqual(['예약 종류', '예약', '취소', '안 온 비율'])
    expect(model.table.rows).toEqual([
      ['도수', '412건', '31건', '4.3%'],
      ['진료', '222건', '24건', '8.1%'],
      ['빈 종류', '0건', '0건', '–'],
    ])
    expect(model.phrase).toBe('진료 예약에서 안 온 비율이 가장 높아요 (8.1%)')
    expect(vizOf(model, 'table').sortable).toBe(true)
  })
})

describe('AC-10016.2 진료시간 밖 접수', () => {
  it('AC-10016.2 · AC-10034.3: 병원 진료시간 기준 문 열기 전 · 점심시간 · 닫기 30분 전·닫은 뒤 접수 건수, 휴진 요일 접수는 세지 않는다', () => {
    const model = ok('c75')
    const bars = vizOf(model, 'bars')
    expect(bars.labels).toEqual(['문 열기 전', '점심시간', '닫기 30분 전·닫은 뒤'])
    expect(bars.values).toEqual([6, 5, 10])
    expect(model.num).toEqual({ value: 21, unit: '건', digits: 0 })
    expect(model.delta).toEqual({ abs: 16, pct: 320, unit: '건', rate: false, better: 'up' })
    expect(model.compare).toBe('병원 정보의 진료시간 기준')
    expect(model.table).toEqual({ head: ['언제', '접수 (건)'], rows: [['문 열기 전', '6건'], ['점심시간', '5건'], ['닫기 30분 전·닫은 뒤', '10건']], lefts: [0] })
  })

  it('AC-10016.2: 원장님을 고르면 그 원장님 접수만 세고, 비교 기간에 그 원장님 접수가 없으면 비율 없이 변화만', () => {
    const model = ok('c75', data(), DOC)
    expect(vizOf(model, 'bars').values).toEqual([1, 1, 0])
    expect(model.delta).toEqual({ abs: 2, pct: null, unit: '건', rate: false, better: 'up' })
  })

  it('AC-10016.2: 진료시간이 비어 있으면 빈 자리, 접수 합계가 없으면 까닭 한 줄', () => {
    expect(noteOf(run('c75', data({ clinicHours: null })))).toBe('병원 정보에 진료시간이 없어요')
    expect(noteOf(run('c75', data({ clinicHours: [null, null, null, null, null, null, null] })))).toBe('병원 정보에 진료시간이 없어요')
    expect(noteOf(run('c75', data({ board: false, visits: null })))).toBe('비트 PC에서 불러오면 보여요')
    expect(noteOf(run('c75', data({ visits: null })))).toBe('도우미를 업데이트하면 보여요')
    expect(noteOf(run('c75', data({ board: false, visits: null }, { notes: { helperOld: false, uisarang: true } })))).toBe('의사랑 의원은 셀 수 없어요')
  })
})

describe('AC-10016.3 직원 1명당 환자 · 계절 겹쳐 보기', () => {
  it('AC-10016.3 · AC-10034.3: 76은 시마다 1명당 접수 막대(9시 · 10시 …)이고, 근무표가 없으면 빈 자리', () => {
    const model = ok('c76')
    const bars = vizOf(model, 'bars')
    expect(bars.labels).toEqual(['9시', '10시', '11시', '12시', '13시', '14시', '15시', '16시', '17시'])
    expect(bars.values).toEqual([2.9, 4.1, 3.4, 1.6, null, 3, 2.9, 2.8, 2.2])
    expect(model.phrase).toBe('10시가 가장 바빠요: 직원 1명이 하루 평균 4.1건을 맞아요')
    expect(model.table.head).toEqual(['시간', '직원 1명이 맞은 접수 (하루 평균)'])
    expect(model.table.rows[1]).toEqual(['10시', '4.1건'])
    expect(model.compare).toBe('근무표의 시간대별 인원 기준')
    expect(noteOf(run('c76', data({ perStaff: 'no-schedule' })))).toBe('근무표가 없어요')
    expect(noteOf(run('c76', data({ perStaff: null, heat: null })))).toBe('비트 PC에서 불러오면 보여요')
  })

  it('AC-10016.3 · AC-10035.2: 77은 올해 · 작년 두 선(이번 달 뺌, 재작년은 표에만)이고 한 줄 글은 올해와 작년 같은 달의 차이 범위다', () => {
    const model = ok('c77')
    const lines = vizOf(model, 'lines')
    expect(lines.labels).toEqual(['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'])
    expect(lines.series.map((s) => s.name)).toEqual(['2025년', '2026년'])
    expect(lines.series[0].values).toEqual(SLICE.season!.values[1])
    expect(lines.series[1].values[11]).toBeNull()
    expect(lines.unit).toBe('건')
    expect(model.phrase).toBe('올해는 작년보다 달마다 5~9% 많아요')
    expect(model.table.head).toEqual(['달', '2024년', '2025년', '2026년'])
    expect(model.table.rows[11]).toEqual(['12월', '941건', '1,000건', null])
  })

  it('AC-10016.3 · AC-10035.2: 77 거르기는 저장본 달 열쇠 합계로 그 달만 잇고(선은 올해 · 작년 둘), 저장본 달이 없으면 빈 자리', () => {
    const model = ok('c77', data(), DOC)
    const lines = vizOf(model, 'lines')
    expect(lines.series.map((s) => s.name)).toEqual(['2025년', '2026년'])
    expect(lines.series[1].values[10]).toBe(150)
    expect(lines.series[0].values[10]).toBe(140)
    expect(lines.series[1].values[9]).toBeNull()
    expect(model.table.head).toEqual(['달', '2024년', '2025년', '2026년'])
    expect(model.phrase).toBe('올해는 작년보다 달마다 7% 많아요')
    expect(vizOf(ok('c77', data(), DOC_CODE), 'lines').series[1].values[10]).toBe(30)
    expect(noteOf(run('c77', data({ seasonBy: {} }), DOC))).toBe('비트 PC에서 불러오면 보여요')
    expect(run('c77', data(), { ...ALL, rx: { kind: 'code', code: 'ZZ999' } })).toEqual({ kind: 'dim', why: 'rx' })
    expect(noteOf(run('c77', data({ season: null, seasonBy: {} })))).toBe('자료 없음')
  })
})

describe('AC-10016.4 예약 vs 그냥 온 환자 · 놓친 매출 · 미리 잡는 날수', () => {
  it('AC-10016.4 · AC-10034.3 · AC-10034.6: 97 = 예약 있던 내원 ÷ 내원(소수 첫째 자리 버림), 변화는 비율 변화(rate)이고 꼬리 글은 {앞}%에서 {이번}%로', () => {
    const model = ok('c97')
    expect(model.num).toEqual({ value: 54.8, unit: '%', digits: 1 })
    expect(model.delta).toEqual({ abs: 2.2, pct: null, unit: '%', rate: true, better: 'up' })
    expect(model.compare).toBe('지난 30일 52.6%에서 최근 30일 54.8%로')
    expect(vizOf(model, 'donut').parts).toEqual([
      { name: '예약', value: 1096 },
      { name: '예약 없이 옴', value: 904 },
    ])
    expect(model.table).toEqual({ head: ['구분', '내원 (건)', '비율'], rows: [['예약', '1,096건', '54.8%'], ['예약 없이 옴', '904건', '45.2%']], lefts: [0] })
    expect(ok('c97', data(), { ...ALL, cmp: 'yoy' }).compare).toBe('작년 같은 달과는 견줄 수 없어요')
  })

  it('AC-10016.4 · AC-10034.3: 98 = 놓친 매출(만 원 버림), 줄면 좋은 카드, 12달 작은 선', () => {
    const model = ok('c98')
    expect(model.num).toEqual({ value: 410, unit: '만원', digits: 0 })
    expect(model.delta).toEqual({ abs: -60, pct: -12.7, unit: '만원', rate: false, better: 'down' })
    expect(model.compare).toBe('안 온 예약 82건에 같은 종류 예약 평균 진료비를 곱해 어림했어요')
    expect(vizOf(model, 'spark')).toEqual({ kind: 'spark', values: SLICE.lostMonths!.values, partialLast: true })
    expect(noteOf(run('c98', data({ appts: { ...SLICE.appts!, lost: null } })))).toBe('도우미를 업데이트하면 보여요')
    expect(ok('c98', data({ lostMonths: null })).viz).toBeNull()
  })

  it('AC-10016.4 · AC-10034.3: 96 = 미리 잡은 날 다섯 칸의 비율 막대(버림)이고 한 줄 글은 가장 많은 칸이다', () => {
    const model = ok('c96')
    const bars = vizOf(model, 'bars')
    expect(bars.labels).toEqual(['당일', '1일 전', '2–3일 전', '4–7일 전', '8일 넘게'])
    expect(bars.values).toEqual([18.2, 26.4, 22.1, 21.6, 11.7])
    expect(bars.unit).toBe('%')
    expect(model.phrase).toBe('1일 전에 잡는 예약이 가장 많아요 (전체 예약의 26.4%)')
    expect(model.table.head).toEqual(['며칠 전에 잡았나', '예약 (건)', '비율'])
    expect(model.table.rows[1]).toEqual(['1일 전', '264건', '26.4%'])
    expect(noteOf(run('c96', data({ appts: { ...SLICE.appts!, lead: [0, 0, 0, 0, 0] } })))).toBe('자료 없음')
  })

  it('AC-10016.4: 예약 합계가 없으면 까닭 한 줄 — 이 기기 합계가 없으면 비트 PC 글, 예약이 없으면 예약 탭 글', () => {
    for (const id of ['c97', 'c98', 'c96']) {
      expect(noteOf(run(id, data({ board: false, appts: null, prevAppts: null })))).toBe('비트 PC에서 불러오면 보여요')
      expect(noteOf(run(id, data({ appts: null })))).toBe('예약 탭에 적은 예약이 없어요')
    }
    expect(noteOf(run('c97', data({ appts: { ...SLICE.appts!, visits: 0, booked: 0 } })))).toBe('자료 없음')
  })

  it('AC-10016.4: 93 · 94 예약 자료가 없거나 읽지 못하면 까닭 한 줄', () => {
    for (const id of ['c93', 'c94']) {
      expect(noteOf(run(id, data({ calendar: null })))).toBe('예약 탭에 적은 예약이 없어요')
      expect(noteOf(run(id, data({ calendar: 'failed' })))).toBe('저장된 통계를 읽지 못했어요')
      expect(run(id, data({ calendar: 'reading' }))).toEqual({ kind: 'empty', note: { title: '', text: '' } })
    }
    expect(noteOf(run('c94', data({ calendar: { ...(SLICE.calendar as Exclude<OpsSlice['calendar'], string | null>), kinds: [] } })))).toBe('예약 탭에 적은 예약이 없어요')
  })
})

describe('AC-10001.7 운영·예약 위 4칸 · 93 마지막 다 찬 달 네 칸', () => {
  it('AC-10001.7 · AC-10034.3 · AC-10034.6: 93은 마지막 다 찬 달(11월)의 예약 · 취소 비율 · 날짜 바꾼 비율 · 안 온 비율 네 칸(stat4)을 alt로 더 낸다(앞 달과 견준 변화, 비율 변화는 rate · 줄면 좋음)', () => {
    const model = ok('c93')
    expect(model.alt).toEqual({
      kind: 'stat4',
      cells: [
        { label: '예약', num: { value: 1284, unit: '건', digits: 0 }, delta: { abs: 84, pct: 7, unit: '건', rate: false, better: 'up' } },
        { label: '취소 비율', num: { value: 8.4, unit: '%', digits: 1 }, delta: { abs: 0.1, pct: null, unit: '%', rate: true, better: 'down' } },
        { label: '날짜 바꾼 비율', num: { value: 5.1, unit: '%', digits: 1 }, delta: { abs: 0.1, pct: null, unit: '%', rate: true, better: 'down' } },
        { label: '안 온 비율', num: { value: 6.4, unit: '%', digits: 1 }, delta: { abs: 0.2, pct: null, unit: '%', rate: true, better: 'down' } },
      ],
    })
  })

  it('AC-10001.7: 93 마지막 다 찬 달 예약이 0건이면 네 칸을 내지 않는다(alt null)', () => {
    const calendar = SLICE.calendar as Exclude<OpsSlice['calendar'], string | null>
    const months = calendar.months.map((m, i) => (i === calendar.months.length - 2 ? { ...m, total: 0, cancel: 0, moved: 0, noshow: 0 } : m))
    expect(ok('c93', data({ calendar: { ...calendar, months } })).alt).toBeNull()
  })

  it('AC-10001.7 · AC-10034.3: 운영·예약 위 4칸(하루 평균 내원 · 예약하고 안 온 비율 (11월) · 놓친 매출 · 예약하고 온 비율) — 둘째 칸 값은 93 alt의 안 온 비율이다', () => {
    // 칸 이름 · pick 글은 registry.ts(TASK-30)가 정한다. 여기서는 칸이 고르는 카드와 93 alt 칸 값만 본다
    const cells = SUMMARY_CELLS.ops
    expect(cells.map((cell) => cell.item)).toEqual(['c69', 'c93', 'c98', 'c97'])
    expect(ok('c69').num?.value).toBe(95)
    const alt = ok('c93').alt
    expect(alt?.kind === 'stat4' ? alt.cells.find((cell) => cell.label === '안 온 비율')?.num : null).toEqual({ value: 6.4, unit: '%', digits: 1 })
    expect(ok('c98').num?.value).toBe(410)
    expect(ok('c97').num?.value).toBe(54.8)
  })
})

describe("AC-10026.1 원장님 열쇠 'd:' + 코드", () => {
  // 시험 자료의 원장님 열쇠 'd:01'을 숫자만 6자리 코드 'd:123456'으로 바꿔도 그 원장님을 고르면 같은 카드다
  const renamed = (): Partial<OpsSlice> => JSON.parse(JSON.stringify(SLICE).replaceAll('"d:01"', '"d:123456"')) as Partial<OpsSlice>
  const NUM: BoardCtx = { ...ALL, doc: '123456' }

  it("AC-10026.1: 시험 자료 원장님 칸 열쇠는 'd:' + 코드다", () => {
    expect(Object.keys(SLICE.visits!.byDoc)).toEqual(['d:01'])
    expect(Object.keys(SLICE.visits!.byDocRx)).toEqual(['d:01'])
  })

  it('AC-10026.1: 숫자만 6자리 원장님 코드를 골라도 docKey로 읽어 70 · 69 · 75 · 76 · 77이 같은 값이다', () => {
    for (const id of ['c70', 'c69', 'c75', 'c76', 'c77']) {
      expect(run(id, data(renamed()), NUM), id).toEqual(run(id, data(), DOC))
      expect(run(id, data(renamed()), { ...NUM, rx: { kind: 'code', code: 'mm042' } }), id).toEqual(run(id, data(), DOC_CODE))
    }
    expect(vizOf(ok('c70', data(renamed()), NUM), 'heat').cells[0][0]).toBe(0.3)
  })
})

describe('AC-12606.2 비교할 쪽 저장본이 싣지 않은 처방 접수(stats-compare)', () => {
  // 저장본 합계는 접수 많은 코드만 싣는다. 비교 칸을 바꿔 끼울 때 모르는 코드는 열쇠를 빼므로 0건이 아니라 '모름'이다
  const prev = SLICE.prevVisits!
  const without = (map: Record<string, number>, key: string) => Object.fromEntries(Object.entries(map).filter(([one]) => one !== key))
  const KEY = 'code:MM042'

  it('AC-12606.2: 비교 접수에 그 처방 열쇠가 없으면 ▲▼와 비교 글을 내지 않는다(0건과 견주지 않는다)', () => {
    const unknown = data({ prevVisits: { ...prev, byRx: without(prev.byRx, KEY), byDocRx: {} } })
    for (const ctx of [{ ...ALL, rx: DOC_CODE.rx }, DOC_CODE]) {
      const model = ok('c69', unknown, ctx)
      expect(model.num).not.toBeNull()
      expect(model.delta).toBeNull()
      expect(model.compare).toBeNull()
    }
  })

  it('AC-12606.2: 처방 합은 아는데 원장님 줄만 없으면 그 원장님 0건인지 모르는지 합으로 가른다', () => {
    const full = { ...prev, all: { ...prev.all, n: 100 }, byDoc: { 'd:01': { ...prev.all, n: 60 }, 'd:02': { ...prev.all, n: 40 } } }
    const zero = data({ prevVisits: { ...full, byRx: { ...prev.byRx, [KEY]: 8 }, byDocRx: { 'd:02': { [KEY]: 8 } } } })
    const unknown = data({ prevVisits: { ...full, byRx: { ...prev.byRx, [KEY]: 8 }, byDocRx: { 'd:02': { [KEY]: 5 } } } })
    expect(ok('c69', zero, DOC_CODE).delta).not.toBeNull()
    expect(ok('c69', unknown, DOC_CODE).delta).toBeNull()
  })
})

describe('AC-10034.3 운영·예약 안내 글(§19-C)', () => {
  const LOCAL = '환자 한 명 한 명의 기록은 병원 PC 밖에 두지 않아서, 비트가 깔린 PC에서 불러온 화면에서만 볼 수 있어요.'
  const textOf = (got: CardModel) => (got.kind === 'empty' ? got.note.text : `(${got.kind})`)

  it('AC-10034.3: 비트 PC에서만 보는 카드(70 · 69 · 77 · 75 · 97 · 98 · 96)의 안내 뒤 글은 병원 PC 밖에 두지 않는다는 쉬운 말이다', () => {
    const away = data({ board: false, heat: null, visits: null, appts: null, prevAppts: null, seasonBy: {} })
    const cases: [string, BoardCtx][] = [
      ['c70', ALL],
      ['c70', DOC],
      ['c69', RX],
      ['c77', DOC],
      ['c75', ALL],
      ['c97', ALL],
      ['c98', ALL],
      ['c96', ALL],
    ]
    for (const [id, ctx] of cases) {
      const got = run(id, away, ctx)
      expect(noteOf(got), id).toBe('비트 PC에서 불러오면 보여요')
      expect(textOf(got), id).toBe(LOCAL)
    }
  })
})

describe('AC-10034.6 운영·예약 비율 변화 글', () => {
  it('AC-10034.6: 운영·예약 카드 모델 글 어디에도 %p가 없다(97 · 93 비율 변화는 delta rate로만 낸다)', () => {
    const ctxs: BoardCtx[] = [ALL, DOC, RX, DOC_CODE, { ...ALL, cmp: 'yoy' }]
    for (const period of [Q30, M11, YTD])
      for (const ctx of ctxs)
        for (const item of itemsOf('ops')) expect(JSON.stringify(cardModel(item, data({}, { period }), ctx)), item.id).not.toContain('%p')
    expect(ok('c97').delta).toEqual({ abs: 2.2, pct: null, unit: '%', rate: true, better: 'up' })
    expect(ok('c97', data({}, { period: M11 })).compare).toBe('10월 52.6%에서 11월 54.8%로')
  })
})

describe('AC-10035.2 70 시간대별 접수 꼬리 글 · 77 두 선', () => {
  const from = Q30.range.from
  const to = Q30.range.to
  const many = (d: string, h: number, n: number) => Array.from({ length: n }, () => ({ d, h }))

  it('AC-10035.2: 70 그림은 그대로이고 꼬리 글은 0 아닌 칸 가운데 가장 붐비는 3칸 / 가장 한가한 3칸이다(시험 자료: 0 아닌 칸 4개)', () => {
    const model = ok('c70')
    expect(model.viz?.kind).toBe('heat')
    expect(model.compare).toBe('가장 붐비는 때: 월요일 10시 · 월요일 9시 · 화요일 9시 / 가장 한가한 때: 토요일 9시')
  })

  it('AC-10035.2: 70 꼬리 글 — 붐비는 때는 큰 차례, 한가한 때는 작은 차례(붐비는 때에 든 칸은 빼고), 하루 평균이 없는 요일 칸은 세지 않는다', () => {
    // 월 11/9 · 화 11/10 · 수 11/11 · 목 11/12 하루씩(문 연 날 1일): 목 15시 7 · 월 9시 6 · 화 9시 5 · 수 9시 4 · 수 14시 3 · 화 11시 2 · 월 10시 1
    const heat = visitHours(
      [
        ...many('2026-11-09', 9, 6),
        ...many('2026-11-09', 10, 1),
        ...many('2026-11-10', 9, 5),
        ...many('2026-11-10', 11, 2),
        ...many('2026-11-11', 9, 4),
        ...many('2026-11-11', 14, 3),
        ...many('2026-11-12', 15, 7),
      ],
      from,
      to,
    )
    const model = ok('c70', data({ heat }))
    expect(model.compare).toBe('가장 붐비는 때: 목요일 15시 · 월요일 9시 · 화요일 9시 / 가장 한가한 때: 월요일 10시 · 화요일 11시 · 수요일 14시')
  })

  it('AC-10035.2: 70 꼬리 글 — 같은 값이면 요일 · 시 차례이고, 붐비는 3칸 밖에 남은 칸이 없으면 한가한 때는 쓰지 않으며, 0 아닌 칸이 없으면 꼬리 글이 없다', () => {
    const tie = visitHours([...many('2026-11-09', 9, 2), ...many('2026-11-10', 10, 2), ...many('2026-11-11', 9, 1)], from, to)
    expect(ok('c70', data({ heat: tie })).compare).toBe('가장 붐비는 때: 월요일 9시 · 화요일 10시 · 수요일 9시')
    expect(ok('c70', data({ heat: visitHours([], from, to) })).compare).toBeNull()
  })

  it('AC-10035.2: 70 거르기(원장님)도 같은 꼬리 글 규칙이다', () => {
    // 원장 A: 월 9시 칸 0.3 · 월 13시 0.3
    expect(ok('c70', data(), DOC).compare).toBe('가장 붐비는 때: 월요일 9시 · 월요일 13시')
  })
})

describe('AC-10004.7 어느 칸에도 NaN · undefined · Infinity가 없다', () => {
  const periods = [Q30, M11, YTD]
  const ctxs: BoardCtx[] = [ALL, DOC, RX, DOC_CODE, { ...ALL, cmp: 'yoy' }]
  const items = itemsOf('ops')

  it.each(periods.map((period) => [period.key, period] as const))('AC-10004.7: %s 기간 · 거르기 다섯 · 12개 카드', (_key, period) => {
    for (const ctx of ctxs) for (const item of items) expectClean(cardModel(item, data({}, { period }), ctx), `${item.id} ${JSON.stringify(ctx)}`)
  })

  it('AC-10004.7: 빈 자료(아무것도 없음 · 0건 합계 · 의사랑)에서도 깨끗하다', () => {
    const zero: Partial<OpsSlice> = {
      week: { rows: SLICE.week!.rows.map((row) => ({ ...row, average: null })), average: null, prev: null, yoy: null },
      visits: { ...SLICE.visits!, open: [0, 0, 0, 0, 0, 0, 0], all: { n: 0, wd: [0, 0, 0, 0, 0, 0, 0], mn: [] }, byDoc: {}, byDocRx: {} },
      prevVisits: null,
      appts: { visits: 0, booked: 0, noshow: 0, lost: 0, lead: [0, 0, 0, 0, 0] },
      prevAppts: { visits: 0, booked: 0, noshow: 0, lost: 0, lead: [0, 0, 0, 0, 0] },
      calendar: { current: '2026-12', months: MONTHS.map((m) => ({ ...m, total: 0, cancel: 0, moved: 0, noshow: 0 })), kinds: [] },
      season: { years: [2024, 2025, 2026], values: [Array(12).fill(null), Array(12).fill(null), Array(12).fill(null)] },
      perStaff: { hours: [9, 10], values: [null, null] },
    }
    const blank = collectAll(blankSources(Q30))
    for (const ctx of ctxs)
      for (const item of items) {
        expectClean(cardModel(item, data(zero), ctx), `0건 ${item.id}`)
        expectClean(cardModel(item, blank, ctx), `빈 ${item.id}`)
        expectClean(cardModel(item, data({}, { notes: { helperOld: true, uisarang: true } }), ctx), `의사랑 ${item.id}`)
      }
  })
})

// ── new-stay: 102 환자가 머문 시간(REQ-10905 · AC-10907.2) ──
describe('AC-10905 102 환자가 머문 시간 모델', () => {
  const SUB = '큰 숫자는 가운데값이에요(절반은 이보다 빨리 갔어요)'
  const TAIL2 = '접수부터 수납이 끝날 때까지예요. 수납 뒤 받는 물리치료 시간은 들어가지 않아요.'
  const stayData = (now: StayTotals | null, prev: StayTotals | null = OPS_PREV_STAYS, period = Q30) =>
    data({ stay: { now, prev, known: now !== null } }, { period })
  const typeOf = (one: StayTotals, i: number, over: Partial<StayTotals['types'][number]>): StayTotals => ({
    ...one,
    types: one.types.map((type, k) => (k === i ? { ...type, ...over } : type)),
  })
  const cardOf = (model: Ok): StayCardData => {
    const viz = vizOf(model, 'custom')
    expect(viz.key).toBe('c102')
    return viz.data as StayCardData
  }

  it('AC-10905.2: 머문 시간이 모름(옛 도우미 · 옛 저장 줄)이면 도우미 업데이트 글, 불러온 자료도 저장본도 없으면 운영·예약 다른 카드와 같은 비트 PC 글, 의사랑이면 의사랑 글이다', () => {
    const old = run('c102', data({ stay: { now: null, prev: null, known: false } }))
    expect(old).toEqual({ kind: 'empty', note: { title: '도우미를 업데이트하면 보여요', text: '비트 PC의 청구 도우미를 새 판으로 바꾸면 이 숫자를 셀 수 있어요.' } })
    const away = run('c102', data({ board: false, stay: null }))
    expect(noteOf(away)).toBe(noteOf(run('c70', data({ board: false, heat: null, visits: null }))))
    expect(noteOf(away)).toBe('비트 PC에서 불러오면 보여요')
    expect(noteOf(run('c102', data({}, { notes: { helperOld: false, uisarang: true } })))).toBe('의사랑 의원은 셀 수 없어요')
    expect(noteOf(run('c102', collectAll(blankSources(Q30))))).toBe('비트 PC에서 불러오면 보여요')
  })

  it('AC-10905.2: 환자 내원(all)이 0이거나, 센 내원이 0건인데 코드로 뺀 내원도 없으면 자료 없음 글이다', () => {
    const zero: StayTotals = { ...OPS_STAYS, all: 0, noPay: 0, types: OPS_STAYS.types.map(() => ({ n: 0, med: null, sum: 0, over: 0 })) }
    const want = { kind: 'empty', note: { title: '자료 없음', text: '불러온 숫자에 이 기간 자료가 없어요.' } }
    expect(run('c102', stayData(zero))).toEqual(want)
    expect(run('c102', stayData({ ...zero, all: 7, noPay: 7 }))).toEqual(want)
  })

  it('AC-10905.12: 센 내원이 0건이고 코드로 뺀 내원이 있으면 띠를 그릴 custom 그림(none)이고 비교 글은 꼬리 첫 줄만이다', () => {
    const none: StayTotals = { ...OPS_STAYS, noView: 110, types: OPS_STAYS.types.map(() => ({ n: 0, med: null, sum: 0, over: 0 })) }
    const model = ok('c102', stayData(none))
    expect(cardOf(model).none).toBe(true)
    expect(model.compare).toBe('환자 내원 120건 가운데 0건을 셌어요 · 수납 기록이 없거나 다른 날 수납한 10건, 볼 코드가 없는 110건은 뺐어요')
    const skip: StayTotals = { ...none, noView: 0, withSkip: 110 }
    expect(ok('c102', stayData(skip)).compare).toBe('환자 내원 120건 가운데 0건을 셌어요 · 수납 기록이 없거나 다른 날 수납한 10건, 뺄 코드가 든 110건은 뺐어요')
  })

  it('AC-10905.7: 띠 아래 한 줄 — 견줄 기간 전체 가운데값(화면 숫자)보다 줄면 줄었어요 · 늘면 늘었어요 · 같으면 {prevName}와(과) 같아요', () => {
    expect(cardOf(ok('c102')).sub).toBe(`${SUB} · 전체는 지난 30일보다 3분 줄었어요`)
    expect(cardOf(ok('c102', stayData(OPS_STAYS, OPS_PREV_STAYS, M11))).sub).toBe(`${SUB} · 전체는 10월보다 3분 줄었어요`)
    expect(cardOf(ok('c102', stayData(OPS_STAYS, typeOf(OPS_PREV_STAYS, 0, { med: 40 })))).sub).toBe(`${SUB} · 전체는 지난 30일보다 3분 늘었어요`)
    // 43.5 → 화면 43, 43.9 → 화면 43: 화면 숫자가 같으면 같아요(받침 있으면 과)
    expect(cardOf(ok('c102', stayData(OPS_STAYS, typeOf(OPS_PREV_STAYS, 0, { med: 43.9 })))).sub).toBe(`${SUB} · 전체는 지난 30일과 같아요`)
    const week = { ...Q30, key: 'q7d' as const, name: '최근 7일', prevName: '지난주' }
    expect(cardOf(ok('c102', stayData(OPS_STAYS, typeOf(OPS_PREV_STAYS, 0, { med: 43 }), week))).sub).toBe(`${SUB} · 전체는 지난주와 같아요`)
  })

  it('AC-10905.7: 견줄 기간이 없거나 견줄 기간 가운데값이 없으면 뒤 글이 없고, 작년과 견주기면 작년 같은 달과는 견줄 수 없어요다', () => {
    expect(cardOf(ok('c102', stayData(OPS_STAYS, null))).sub).toBe(SUB)
    expect(cardOf(ok('c102', stayData(OPS_STAYS, OPS_PREV_STAYS, YTD))).sub).toBe(SUB)
    expect(cardOf(ok('c102', stayData(OPS_STAYS, typeOf(OPS_PREV_STAYS, 0, { n: 0, med: null, sum: 0, over: 0 })))).sub).toBe(SUB)
    expect(cardOf(ok('c102', data(), { ...ALL, cmp: 'yoy' })).sub).toBe(`${SUB} · 작년 같은 달과는 견줄 수 없어요`)
  })

  it('AC-10905.8: 네 칸은 전체 · 신환 · 90일초진 · 재진, 가운데값 버림 정수(0건이면 null) · 평균(합 ÷ 건수 버림) · 건수이고 변화는 전체 칸에만(줄면 좋음)', () => {
    const view = cardOf(ok('c102'))
    expect(view.cells).toEqual([
      { name: '전체', med: 43, foot: '평균 47분 · 110건', delta: { abs: -3, pct: -6.5, unit: '분', rate: false, better: 'down' } },
      { name: '신환', med: 67, foot: '평균 71분 · 12건', delta: null },
      { name: '90일초진', med: null, foot: '0건', delta: null },
      { name: '재진', med: 41, foot: '평균 44분 · 98건', delta: null },
    ])
    expect(cardOf(ok('c102', data(), { ...ALL, cmp: 'yoy' })).cells[0]!.delta).toBeNull()
    expect(cardOf(ok('c102', stayData(OPS_STAYS, null))).cells[0]!.delta).toBeNull()
    const big = typeOf(OPS_STAYS, 0, { n: 1234, sum: 61700 })
    expect(cardOf(ok('c102', stayData(big))).cells[0]!.foot).toBe('평균 50분 · 1,234건')
  })

  it('AC-10905.9: 종류마다 1시간 넘게 줄 — 이름 · {pct}%(소수 첫째까지 버림) · {over}건 · 막대 너비 · 풍선, 0건이면 –', () => {
    const kinds = cardOf(ok('c102')).kinds
    expect(kinds.map((kind) => kind.over)).toEqual([
      { label: '1시간 넘게 있었던 환자', pct: '20.0%', width: 20, count: '22건', tip: '1시간 넘게 있었던 환자 · 22건 / 110건' },
      { label: '1시간 넘게 있었던 신환', pct: '58.3%', width: 58.3, count: '7건', tip: '1시간 넘게 있었던 신환 · 7건 / 12건' },
      { label: '1시간 넘게 있었던 90일초진 환자', pct: '–', width: 0, count: '0건', tip: '1시간 넘게 있었던 90일초진 환자 · 0건 / 0건' },
      { label: '1시간 넘게 있었던 재진 환자', pct: '15.3%', width: 15.3, count: '15건', tip: '1시간 넘게 있었던 재진 환자 · 15건 / 98건' },
    ])
  })

  it('AC-10905.10: 그림 둘 — 요일 월~토(전체 일요일 내원 5건 이상이면 일), 시간대 9시~18시, 막대는 칸 가운데값 버림 정수이고 5건이 안 되는 칸은 null', () => {
    const kinds = cardOf(ok('c102')).kinds
    expect(kinds[0]!.days).toEqual({ labels: ['월', '화', '수', '목', '금', '토'], values: [47, 42, 41, 40, 44, null] })
    expect(kinds[0]!.hours).toEqual({ labels: ['9시', '10시', '11시', '12시', '13시', '14시', '15시', '16시', '17시', '18시'], values: [40, 45, 47, 38, 42, 44, 43, 41, 39, null] })
    expect(kinds[1]!.days.values.every((value) => value === null)).toBe(true)
    expect(kinds[2]!.hours.values.every((value) => value === null)).toBe(true)
    // 일요일: 그 기간 전체 종류 일요일 내원이 5건 이상이면 모든 종류 그림 끝에 일
    const sunday: StayTotals = { ...OPS_STAYS, days: OPS_STAYS.days.map((row, k) => row.map((cell, i) => (i === 6 ? { n: k === 0 ? 5 : 1, med: 31.5 } : cell))) }
    const withSun = cardOf(ok('c102', stayData(sunday))).kinds
    expect(withSun[0]!.days).toEqual({ labels: ['월', '화', '수', '목', '금', '토', '일'], values: [47, 42, 41, 40, 44, null, 31] })
    expect(withSun[3]!.days.labels).toHaveLength(7)
    expect(withSun[3]!.days.values[6]).toBeNull()
  })

  it('AC-10905.11: 꼬리 — 첫 줄은 센 건 · 0이 아닌 뺀 것만 쉼표로, 둘째 줄은 수납 뒤 물리치료 글(비교 글은 두 줄)', () => {
    expect(ok('c102').compare).toBe(`환자 내원 120건 가운데 110건을 셌어요 · 수납 기록이 없거나 다른 날 수납한 10건은 뺐어요\n${TAIL2}`)
    const drops: StayTotals = { ...OPS_STAYS, all: 1785, noPay: 0, noView: 1272, withSkip: 403 }
    expect(ok('c102', stayData(drops)).compare).toBe(`환자 내원 1,785건 가운데 110건을 셌어요 · 볼 코드가 없는 1,272건, 뺄 코드가 든 403건은 뺐어요\n${TAIL2}`)
    const clean: StayTotals = { ...OPS_STAYS, all: 110, noPay: 0 }
    expect(ok('c102', stayData(clean)).compare).toBe(`환자 내원 110건 가운데 110건을 셌어요\n${TAIL2}`)
  })

  it('AC-10907.2: 대체 표(받는 HTML · 표로 보기)는 머리 환자 · 가운데값(분) · 평균(분) · 건수 · 1시간 넘게(%)와 종류 네 줄이다', () => {
    const model = ok('c102')
    const want = {
      head: ['환자', '가운데값(분)', '평균(분)', '건수', '1시간 넘게(%)'],
      rows: [
        ['전체', 43, 47, 110, 20],
        ['신환', 67, 71, 12, 58.3],
        ['90일초진', null, null, 0, null],
        ['재진', 41, 44, 98, 15.3],
      ],
      lefts: [0],
    }
    expect(model.table).toEqual(want)
    expect(vizOf(model, 'custom').fallback).toEqual(want)
    expect([model.num, model.phrase, model.delta, model.alt]).toEqual([null, null, null, null])
  })

  it('AC-10905.4: 찾기 목록은 코드 찾기 목록(catalog) + 그 코드가 든 처방 묶음의 첫 이름(대소문자 없이, 없으면 빈 글)이다', () => {
    expect(cardOf(ok('c102')).catalog).toEqual([
      { code: 'MM042', name: '표층열 치료', group: '물리치료' },
      { code: 'DS060', name: '도수치료 60분', group: '도수치료' },
      { code: 'IJ201', name: '관절강 주사', group: '' },
      { code: 'PT101', name: '간섭파 전류', group: '' },
    ])
    expect(cardOf(ok('c102', data({ catalog: [{ code: 'ds060', name: '도수' }] }))).catalog).toEqual([{ code: 'ds060', name: '도수', group: '도수치료' }])
  })

  it('AC-10905.13: 원장님 체크 칸 · 원장님 고르기 · 처방 고르기를 바꿔도 모델 숫자는 같고, 카드는 흐린 자리(거르기 없음)다', () => {
    const base = run('c102')
    for (const ctx of [DOC, RX, DOC_CODE, { ...ALL, skip: ['01'] }]) expect(run('c102', data(), ctx), JSON.stringify(ctx)).toEqual(base)
    const item = itemById('c102')!
    expect(cardModel(item, data(), DOC)).toEqual({ kind: 'dim', why: 'doc' })
    expect(cardModel(item, data(), RX)).toEqual({ kind: 'dim', why: 'rx' })
    expect(cardModel(item, data(), { ...ALL, skip: ['01'] })).toEqual(base)
  })

  it('AC-10905.7 · AC-10905.8: stayView는 합계 둘 · 기간 · 거르기만 받는 순수 함수이고 모델 custom 자료와 같은 글을 낸다', () => {
    const view = stayView({ now: OPS_STAYS, prev: OPS_PREV_STAYS }, Q30, ALL)
    const card = cardOf(ok('c102'))
    expect(view.sub).toBe(card.sub)
    expect(view.cells).toEqual(card.cells)
    expect(view.kinds).toEqual(card.kinds)
    expect(view.tail).toBe('환자 내원 120건 가운데 110건을 셌어요 · 수납 기록이 없거나 다른 날 수납한 10건은 뺐어요')
    expect(view.none).toBe(false)
  })
})

describe('AC-17711.1 71 꼬리표 병원 휴진일 포함', () => {
  it('AC-17711.1: 세는 범위 안 병원 휴진일을 쳐서 셌으면(holidayClosed) 꼬리표 병원 휴진일 포함이 붙고 표 · 한 줄 글은 그대로다', () => {
    const plain = ok('c71')
    const closed = ok('c71', data({ holidayClosed: true }))
    expect(closed.tags).toEqual(['병원 휴진일 포함'])
    expect({ ...closed, tags: [] }).toEqual(plain)
  })

  it('AC-17711.1: 휴진일이 없거나 모두 세는 범위 밖이면(holidayClosed 거짓 · 옛 조각에 칸 없음) 꼬리표가 없다(지금 그대로)', () => {
    expect(ok('c71', data({ holidayClosed: false })).tags).toEqual([])
    expect(ok('c71').tags).toEqual([])
    expect(noteOf(run('c71', data({ holiday: null, holidayClosed: true })))).toBe('자료 없음')
  })

  it('AC-17711.1: 꼬리표는 원장님 · 처방 거르기와 상관없이 같다(전체 숫자 카드)', () => {
    for (const ctx of [DOC, RX, DOC_CODE]) expect(ok('c71', data({ holidayClosed: true }), ctx).tags, JSON.stringify(ctx)).toEqual(['병원 휴진일 포함'])
  })
})
