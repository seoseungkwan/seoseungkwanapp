import { describe, expect, it } from 'vitest'
import type { BoardPeriod, Delta, TableModel, Viz } from '@/types/statsBoard'
import {
  cellNumber,
  cellText,
  deltaText,
  deltaView,
  fmtMan,
  fmtNumber,
  fmtValue,
  isZeroRow,
  numParts,
  pctChange,
  periodTag,
  rxKey,
  rxName,
  tableTsv,
  vizPartial,
} from './format'

// 카드 글자 모양 한 곳(stats-board REQ-10004, notes.md '말 규칙'): 숫자는 버리고(반올림 안 함) 세 자리 쉼표, 빼기는 U+2212(−).
// 변화는 '▲ 절대값 +비율%' 한 모양, 비율 숫자의 변화는 '▲ 앞%→이번%'(AC-10034.6). 끝나지 않는 수(NaN · Infinity)는 '–'로 그린다(AC-10004.7)

const PERIOD: BoardPeriod = {
  key: 'q30d',
  name: '최근 30일',
  range: { from: '2026-11-05', to: '2026-12-04' },
  prev: { from: '2026-10-06', to: '2026-11-04' },
  prevName: '지난 30일',
  yoy: null,
  partial: false,
  savedAt: null,
  today: '2026-12-05',
}
const delta = (abs: number, pct: number | null, unit: NonNullable<Delta>['unit'], rate = false, better: 'up' | 'down' = 'up'): Delta => ({ abs, pct, unit, rate, better })

describe('AC-10004.3: 숫자 글자 — 버림 · 세 자리 쉼표 · 단위', () => {
  it('AC-10004.3: fmtNumber는 버리고(반올림 안 함) 세 자리 쉼표를 붙이며 빼기는 U+2212다', () => {
    expect(fmtNumber(1234567)).toBe('1,234,567')
    expect(fmtNumber(1234.99)).toBe('1,234')
    expect(fmtNumber(23.49, 1)).toBe('23.4')
    expect(fmtNumber(0.29 * 100, 1)).toBe('29.0')
    expect(fmtNumber(12345.67, 1)).toBe('12,345.6')
    expect(fmtNumber(-1234)).toBe('−1,234')
    expect(fmtNumber(-0.04, 1)).toBe('0.0')
    expect(fmtNumber(0)).toBe('0')
  })

  it('AC-10004.7: 끝나지 않는 수는 숫자 대신 –다', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(fmtNumber(bad)).toBe('–')
      expect(fmtNumber(bad, 1)).toBe('–')
      expect(fmtMan(bad)).toBe('–')
      expect(fmtValue(bad, '명')).toBe('–')
    }
  })

  it('AC-10004.3: 만 원은 억 · 만으로 나눠 버린다(값은 만 원 단위)', () => {
    expect(fmtMan(12345)).toBe('1억 2,345')
    expect(fmtMan(10000)).toBe('1억')
    expect(fmtMan(3456.9)).toBe('3,456')
    expect(fmtMan(123450000)).toBe('12,345억')
    expect(fmtMan(-2500)).toBe('−2,500')
  })

  it('AC-10004.3: fmtValue는 숫자 바로 뒤에 단위를 붙인다(비율은 소수 첫째 자리)', () => {
    expect(fmtValue(1234, '건')).toBe('1,234건')
    expect(fmtValue(263, '명')).toBe('263명')
    expect(fmtValue(52300, '원')).toBe('52,300원')
    expect(fmtValue(12345, '만원')).toBe('1억 2,345만원')
    expect(fmtValue(23.47, '%')).toBe('23.4%')
    expect(fmtValue(30, '%')).toBe('30.0%')
    expect(fmtValue(12.5, '시간')).toBe('12.5시간')
    expect(fmtValue(3, '일')).toBe('3일')
    expect(fmtValue(1.75, '')).toBe('1.7')
    expect(fmtValue(9.99, '%', 0)).toBe('9%')
  })

  it('AC-10004.1: numParts는 큰 숫자 칸에 쓸 숫자 글과 작은 단위를 나눠 준다', () => {
    expect(numParts({ value: 12345, unit: '만원', digits: 0 })).toEqual({ text: '1억 2,345', unit: '만원' })
    expect(numParts({ value: 23.47, unit: '%', digits: 1 })).toEqual({ text: '23.4', unit: '%' })
    expect(numParts({ value: 1234.9, unit: '건', digits: 0 })).toEqual({ text: '1,234', unit: '건' })
    expect(numParts({ value: Number.NaN, unit: '건', digits: 0 })).toEqual({ text: '–', unit: '' })
  })
})

describe('AC-10004.3: 변화 한 모양 — ▲ 절대값 +비율% · %p · 줄면 좋은 카드', () => {
  it('AC-10004.3: 늘면 ▲ · +, 줄면 ▼ · −(U+2212), 비율은 소수 첫째 자리 버림', () => {
    expect(deltaText(delta(50, 23.47, '명'))).toBe('▲ 50명 +23.4%')
    expect(deltaText(delta(-50, -23.47, '명'))).toBe('▼ 50명 −23.4%')
    expect(deltaText(delta(1234.9, 3.1, '건'))).toBe('▲ 1,234건 +3.1%')
  })

  it('AC-10004.3: 같으면 – 0(비율 · 단위 없이), 화살표 없음', () => {
    expect(deltaText(delta(0, 0, '명'))).toBe('– 0')
    expect(deltaText(delta(0.4, 0.1, '건'))).toBe('– 0')
    expect(deltaView(delta(0, 0, '명'))?.tone).toBe('flat')
    expect(deltaView(delta(0, 0, '명'))?.text).not.toMatch(/[▲▼]/)
  })

  it('AC-10034.6: 비율 카드가 같으면 – 그대로(%p를 쓰지 않음, 앞 큰 숫자와 붙어 읽히지 않게)', () => {
    expect(deltaText(delta(0.04, null, '%', true))).toBe('– 그대로')
    expect(deltaText(delta(0, 0, '%', true, 'down'))).toBe('– 그대로')
    expect(deltaView(delta(-0.09, null, '%', true), 69.9)).toMatchObject({ dir: 'flat', tone: 'flat', text: '– 그대로' })
  })

  it('AC-10034.6: 비율 카드의 변화는 {▲|▼} 앞%→이번%(앞 = 이번 − 변화, 둘 다 소수 첫째 자리 아래 버림), %p · 비율 %를 쓰지 않는다', () => {
    expect(deltaView(delta(2.1, 9.9, '%', true), 8.4)?.text).toBe('▲ 6.3%→8.4%')
    expect(deltaView(delta(-1.05, null, '%', true), 30.27)?.text).toBe('▼ 31.3%→30.2%')
    expect(deltaView(delta(0.1, null, '%', true), 0.3)?.text).toBe('▲ 0.2%→0.3%')
    expect(deltaView(delta(5.4, null, '%', true), 62.4)?.text).toBe('▲ 57.0%→62.4%')
    for (const view of [deltaView(delta(2.1, 9.9, '%', true), 8.4), deltaView(delta(2.1, null, '%', true))]) expect(view?.text).not.toMatch(/%p/)
  })

  it('AC-10034.6: 이번 값을 모르면 화살표 뒤 변화 크기만(단위 없음)', () => {
    expect(deltaText(delta(2.17, 9.9, '%', true))).toBe('▲ 2.1')
    expect(deltaView(delta(-1.05, null, '%', true), null)?.text).toBe('▼ 1.0')
    expect(deltaView(delta(-1.05, null, '%', true), Number.NaN)?.text).toBe('▼ 1.0')
  })

  it('AC-10037.1: 넘긴 now가 없으면(null · undefined) 변화에 실린 d.now로 ▲ 앞%→이번%를 쓴다(단위 없는 ▲ 2.1이 아니다)', () => {
    const withNow = (abs: number, now: number, better: 'up' | 'down' = 'up'): Delta => ({ abs, pct: null, unit: '%', rate: true, better, now })
    expect(deltaText(withNow(2.1, 8.4))).toBe('▲ 6.3%→8.4%')
    expect(deltaView(withNow(2.1, 8.4))?.text).toBe('▲ 6.3%→8.4%')
    expect(deltaView(withNow(-1.05, 30.27), null)?.text).toBe('▼ 31.3%→30.2%')
    expect(deltaView(withNow(-1.05, 30.27), undefined)?.text).toBe('▼ 31.3%→30.2%')
    expect(deltaView(withNow(-2.1, 17.4, 'down'))).toMatchObject({ tone: 'good', text: '▼ 19.5%→17.4%' })
    expect(deltaText(withNow(0.04, 30))).toBe('– 그대로')
  })

  it('AC-10037.1: 넘긴 now가 있으면 그 값이 d.now보다 이긴다', () => {
    const d: Delta = { abs: 2.1, pct: null, unit: '%', rate: true, better: 'up', now: 8.4 }
    expect(deltaView(d, 9)?.text).toBe('▲ 6.9%→9.0%')
  })

  it('AC-10034.6: 비율 아닌 변화는 이번 값을 줘도 그대로다', () => {
    expect(deltaView(delta(50, 23.47, '명'), 263)?.text).toBe('▲ 50명 +23.4%')
  })

  it('AC-10004.3: 앞 값이 0이면(pct null) 비율을 쓰지 않는다', () => {
    expect(deltaText(delta(12, null, '건'))).toBe('▲ 12건')
    expect(deltaText(delta(12, Number.POSITIVE_INFINITY, '건'))).toBe('▲ 12건')
  })

  it('AC-10004.3: 만 원 · 원 · 소수 단위도 같은 모양이다', () => {
    expect(deltaText(delta(12345, 3.12, '만원'))).toBe('▲ 1억 2,345만원 +3.1%')
    expect(deltaText(delta(-52300, -1.5, '원'))).toBe('▼ 52,300원 −1.5%')
    expect(deltaText(delta(1.5, 12, '일'))).toBe('▲ 1.5일 +12.0%')
    expect(deltaText(delta(2, 12, '일'))).toBe('▲ 2일 +12.0%')
  })

  it('AC-10004.3: 좋아진 쪽 good(초록) · 나빠진 쪽 bad(주황), 줄면 좋은 카드(better down)는 반대다', () => {
    expect(deltaView(delta(5, 1, '건'))?.tone).toBe('good')
    expect(deltaView(delta(-5, -1, '건'))?.tone).toBe('bad')
    expect(deltaView(delta(-2.1, null, '%', true, 'down'))?.tone).toBe('good')
    expect(deltaView(delta(2.1, null, '%', true, 'down'))?.tone).toBe('bad')
    expect(deltaView(delta(5, 1, '건'))).toMatchObject({ dir: 'up', arrow: '▲' })
    expect(deltaView(delta(-5, -1, '건'))).toMatchObject({ dir: 'down', arrow: '▼' })
  })

  it('AC-10004.7: 변화가 없거나(null) 끝나지 않는 수면 아무것도 그리지 않는다', () => {
    expect(deltaView(null)).toBeNull()
    expect(deltaText(null)).toBe('')
    expect(deltaView(delta(Number.NaN, 1, '건'))).toBeNull()
    expect(deltaText(delta(Number.POSITIVE_INFINITY, 1, '건'))).toBe('')
  })
})

describe('AC-10004.2: 기간 꼬리표 — 보는 기간은 회색 이름, 정해진 카드는 노란 꼬리표', () => {
  it('AC-10004.2: 보는 기간을 따르는 카드는 그 기간 이름(회색)이다', () => {
    expect(periodTag('view', PERIOD)).toEqual({ text: '최근 30일', fixed: false })
    expect(periodTag('view', { ...PERIOD, key: 'last', name: '11월' })).toEqual({ text: '11월', fixed: false })
  })

  it('AC-10004.2: 기간이 정해진 카드는 노란 꼬리표 이름이다', () => {
    expect(periodTag('m12', PERIOD)).toEqual({ text: '최근 12달', fixed: true })
    expect(periodTag('week', PERIOD)).toEqual({ text: '이번 주', fixed: true })
    expect(periodTag('lastMonthNew', PERIOD)).toEqual({ text: '지난달 신환', fixed: true })
    expect(periodTag('m6', PERIOD)).toEqual({ text: '최근 6달', fixed: true })
    expect(periodTag('w5', PERIOD)).toEqual({ text: '최근 5주', fixed: true })
    expect(periodTag('y3', PERIOD)).toEqual({ text: '최근 3년', fixed: true })
    expect(periodTag('year', PERIOD)).toEqual({ text: '올해', fixed: true })
  })

  it('AC-10004.2: 다음 달 예상은 오늘 다음 달 이름(12월이면 1월)이다', () => {
    expect(periodTag('nextMonth', PERIOD)).toEqual({ text: '1월', fixed: true })
    expect(periodTag('nextMonth', { ...PERIOD, today: '2026-04-20' })).toEqual({ text: '5월', fixed: true })
  })

  it('AC-10004.2: 목표 카드는 다 끝난 달을 보면 그 달 이름, 그 밖에는 이번 달이다', () => {
    const last: BoardPeriod = { ...PERIOD, key: 'last', name: '11월', range: { from: '2026-11-01', to: '2026-11-30' } }
    expect(periodTag('goalMonth', last)).toEqual({ text: '11월', fixed: true })
    expect(periodTag('goalMonth', { ...last, key: 'm10', range: { from: '2026-10-01', to: '2026-10-31' } })).toEqual({ text: '10월', fixed: true })
    expect(periodTag('goalMonth', { ...last, key: 'this', partial: true, range: { from: '2026-12-01', to: '2026-12-04' } })).toEqual({ text: '이번 달', fixed: true })
    expect(periodTag('goalMonth', PERIOD)).toEqual({ text: '이번 달', fixed: true })
  })
})

describe('AC-10005.1·AC-10005.4: 처방 이름 · 표 줄 열쇠', () => {
  const groups = [
    { key: 'tA', name: '도수치료', codes: ['DS030', 'DS060'] },
    { key: 'tB', name: '주사', codes: ['IJ201'] },
  ]
  it('AC-10005.1: 처방 전체 · 묶음 이름 · 코드(이름이 있으면 코드 이름)', () => {
    expect(rxName({ kind: 'all' }, groups)).toBe('처방 전체')
    expect(rxName({ kind: 'group', key: 'tA' }, groups)).toBe('도수치료')
    expect(rxName({ kind: 'code', code: 'DS060' }, groups, { DS060: '도수치료 60분' })).toBe('DS060 도수치료 60분')
    expect(rxName({ kind: 'code', code: 'XX999' }, groups)).toBe('XX999')
  })

  it("AC-10005.4: 표 줄 열쇠는 묶음이면 묶음 열쇠, 코드면 'code:' + 코드(slice byRx 열쇠와 같다)", () => {
    expect(rxKey({ kind: 'all' })).toBeNull()
    expect(rxKey({ kind: 'group', key: 'tA' })).toBe('tA')
    expect(rxKey({ kind: 'code', code: 'DS060' })).toBe('code:DS060')
  })
})

describe('AC-10004.3: 비율 변화 한 칸(목록 · 표) — pctChange', () => {
  it('AC-10004.3: 늘면 +, 줄면 −(U+2212), 소수 첫째 자리 버림', () => {
    expect(pctChange(11.19)).toEqual({ dir: 'up', arrow: '▲', text: '+11.1%' })
    expect(pctChange(-9.07)).toEqual({ dir: 'down', arrow: '▼', text: '−9.0%' })
    expect(pctChange(0.1)).toEqual({ dir: 'up', arrow: '▲', text: '+0.1%' })
  })

  it('AC-10004.3: 버려서 0이면 – 0이고 화살표가 없다(+0.0% · −0.0% · – 0.0%를 쓰지 않는다)', () => {
    expect(pctChange(0)).toEqual({ dir: 'flat', arrow: '', text: '– 0' })
    expect(pctChange(0.04)).toEqual({ dir: 'flat', arrow: '', text: '– 0' })
    expect(pctChange(-0.09)).toEqual({ dir: 'flat', arrow: '', text: '– 0' })
  })

  it('AC-10004.7: 못 세는 변화(null · NaN · Infinity)는 null이다', () => {
    expect(pctChange(null)).toBeNull()
    expect(pctChange(undefined)).toBeNull()
    expect(pctChange(Number.NaN)).toBeNull()
    expect(pctChange(Number.POSITIVE_INFINITY)).toBeNull()
  })
})

describe('AC-10004.5·AC-10004.6: 표 칸 · 표 복사 · 0인 줄', () => {
  it('AC-10004.7: 칸 글은 숫자면 쉼표(소수면 첫째 자리), null · 끝나지 않는 수는 –다', () => {
    expect(cellText(1234)).toBe('1,234')
    expect(cellText(12.34)).toBe('12.3')
    expect(cellText(null)).toBe('–')
    expect(cellText(Number.NaN)).toBe('–')
    expect(cellText('도수치료')).toBe('도수치료')
  })

  it('AC-10004.5: 줄 세우기용 숫자는 쉼표 · 단위 · 억 · 만을 읽는다', () => {
    expect(cellNumber(12)).toBe(12)
    expect(cellNumber('1,234건')).toBe(1234)
    expect(cellNumber('23.5%')).toBe(23.5)
    expect(cellNumber('1억 2,345만원')).toBe(12345)
    expect(cellNumber('−12.5%')).toBe(-12.5)
    expect(cellNumber('도수치료')).toBeNull()
    expect(cellNumber(null)).toBeNull()
  })

  it('AC-10004.6: 값 칸(왼쪽 칸 빼고)이 모두 0 · 0.0% · – 인 줄은 0인 줄이다', () => {
    expect(isZeroRow(['도수', '0.0%', 0, null, '–'], [0])).toBe(true)
    expect(isZeroRow(['도수', '0건', '0원'], [0])).toBe(true)
    expect(isZeroRow(['도수', '0.0%', '0.1%'], [0])).toBe(false)
    expect(isZeroRow(['도수', '없음'], [0])).toBe(false)
  })

  it('AC-10004.5: 표 복사는 머리 줄 + 줄마다 칸을 탭으로 나눈 글이고 펼침 줄도 담는다', () => {
    const table: TableModel = {
      head: ['처방', '환자', '몫'],
      rows: [
        ['도수치료', 1234, '23.4%'],
        ['주사', null, '0.0%'],
      ],
      lefts: [0],
      rowKeys: ['tA', 'tB'],
      children: { tA: [['DS060 도수치료 60분', 800, '15.0%']] },
    }
    expect(tableTsv(table)).toBe('처방\t환자\t몫\n도수치료\t1,234\t23.4%\nDS060 도수치료 60분\t800\t15.0%\n주사\t–\t0.0%')
  })
})

describe('AC-10003.4: 집계 중 그림', () => {
  it('AC-10003.4: 막대 · 작은 선의 마지막 칸이 집계 중이면(탭 안 그림까지) 집계 중이다', () => {
    const bars: Viz = { kind: 'bars', labels: ['11월', '12월'], values: [3, 1], unit: '건', partialLast: true }
    expect(vizPartial(bars)).toBe(true)
    expect(vizPartial({ ...bars, partialLast: false })).toBe(false)
    expect(vizPartial({ kind: 'spark', values: [1, 2], partialLast: true })).toBe(true)
    expect(vizPartial({ kind: 'tabs', tabs: [{ name: '전체', viz: { ...bars, partialLast: false } }, { name: '신환', viz: bars }] })).toBe(true)
    expect(vizPartial(null)).toBe(false)
  })
})

describe('AC-17801.5 목표 꼬리표는 다 끝난 한 달이면 열쇠와 상관없이 그 달', () => {
  it('AC-17801.5: 한 달 보기의 지난 달 · 12/1에 본 최근 30일(11/1–11/30)은 그 달 이름, 끝나지 않았거나 한 달이 아니면 이번 달이다', () => {
    const monthView: BoardPeriod = { ...PERIOD, key: 'custom', name: '10월', range: { from: '2026-10-01', to: '2026-10-31' }, span: 'month' }
    expect(periodTag('goalMonth', monthView)).toEqual({ text: '10월', fixed: true })
    expect(periodTag('goalMonth', { ...PERIOD, range: { from: '2026-11-01', to: '2026-11-30' }, today: '2026-12-01' })).toEqual({ text: '11월', fixed: true })
    expect(periodTag('goalMonth', { ...monthView, range: { from: '2026-12-01', to: '2026-12-31' } })).toEqual({ text: '이번 달', fixed: true })
    expect(periodTag('goalMonth', { ...monthView, range: { from: '2026-10-02', to: '2026-10-31' } })).toEqual({ text: '이번 달', fixed: true })
  })
})
