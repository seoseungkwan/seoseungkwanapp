import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import type { ChartVisit, FuNext, InjectionItem } from '@/types/patients'
import { aragan, parseFU, prepareSchedule, visitKind } from './followup'
import { CHART_WORDS_DEFAULT, INJECTION_DEFAULTS, wordsOf, type ChartWords } from './injections'
import { openOrders, ordersOf, pickOrders } from './nextOrder'

// 병원이 차트에 적는 이름으로 예정 읽기(specs/plan-count REQ-14902). 약 이름 · 환자는 지어낸 값이다

const DAY = '2026-12-01' // 화요일

const shot = (over: Partial<InjectionItem> = {}): InjectionItem => ({
  id: 'inj-1',
  enabled: true,
  label: '콘쥬란',
  codes: [{ code: 'CJ10', name: '콘쥬란주' }],
  words: ['콘쥬란'],
  times: 1,
  gapDays: 7,
  months: 6,
  ...over,
})
const WORDS = wordsOf([shot(), shot({ id: 'inj-2', label: '비타민D', words: ['비타민D', '비타민디'] })])

const read = (words: ChartWords, ...lines: string[]) => ordersOf({ date: DAY, lines }, words)
// [날짜, 종류] 목록
const told = (words: ChartWords, ...lines: string[]) => read(words, ...lines).map((next) => [next.sortDate ?? next.dateStr, visitKind({ next }, words)])

type Visit = [date: string, ...lines: string[]]
const visitsOf = (...visits: Visit[]): ChartVisit[] =>
  prepareSchedule([
    ['내원번호', '차트번호', '환자명', '증상', '기록날짜'],
    ...visits.flatMap(([date, ...lines], i) => lines.map((line) => [`V${i + 1}`, '900001', '가상환자01', line, date])),
  ]).visits
const open = (words: ChartWords, ...visits: Visit[]) =>
  openOrders(visitsOf(...visits), words)
    .get('900001')!
    .map((order) => [order.visit.visitNo, order.next.sortDate ?? order.next.dateStr])

describe('AC-14902.1 기본 낱말', () => {
  const file = new URL('../../../fixtures/patients/fake/followup-cases.json', import.meta.url)
  const cases = (JSON.parse(readFileSync(file, 'utf8')) as { parse: { id: string; visitDate: string; lines: string[] }[] }).parse

  it('AC-14902.1 낱말을 주지 않으면 기본 낱말이고 원본 견줌 자료의 결과가 같다', () => {
    expect(cases.length).toBeGreaterThan(20)
    for (const { id, visitDate: date, lines } of cases) {
      const orders = ordersOf({ date, lines })
      expect(ordersOf({ date, lines }, CHART_WORDS_DEFAULT), id).toEqual(orders)
      expect(parseFU(date, lines, CHART_WORDS_DEFAULT.rounds), id).toEqual(parseFU(date, lines))
      for (const next of orders) {
        expect(visitKind({ next }, CHART_WORDS_DEFAULT), id).toBe(visitKind({ next }))
        expect(Object.keys(next).sort(), id).toEqual(['dateStr', 'evidence', 'kind', 'sortDate']) // visit 칸을 몰래 더하지 않는다
      }
    }
  })

  it('AC-14902.1 기본 낱말은 병원 이름을 모른다(지금과 같다)', () => {
    expect(told(CHART_WORDS_DEFAULT, '2주뒤 콘쥬란')).toEqual([['2026-12-15', 'F/U']])
    expect(told(CHART_WORDS_DEFAULT, '금요일 비타민D')).toEqual([])
    expect(aragan(DAY, ['아라간 1차'])).toEqual({ dateStr: '2026-12-08 (화)', sortDate: '2026-12-08', kind: '예정', evidence: '아라간 1차 → 1주뒤 2차주사 (자동)' })
    expect(aragan(DAY, ['아라간 3차'])).toBeNull()
  })

  it('AC-14902.1 정한 것이 하나도 없어도 원본 주사 낱말은 그대로 주사다', () => {
    const none = wordsOf([])
    expect(told(none, '2주뒤 주사')).toEqual([['2026-12-15', '주사']])
    expect(told(none, '2주뒤 아라간')).toEqual([['2026-12-15', '주사']])
    expect(told(none, '2주뒤 f/u')).toEqual([['2026-12-15', 'F/U']])
  })
})

describe('AC-14902.2 병원이 적는 이름', () => {
  it.each([
    ['2주뒤 콘쥬란', '2026-12-15'],
    ['콘쥬란 2주뒤', '2026-12-15'],
    ['금요일 콘쥬란', '2026-12-04'],
    ['금요일 비타민D', '2026-12-04'],
    ['다음주 수요일 비타민 D 주세요', '2026-12-09'],
    ['12월 18일 비타민디 예약', '2026-12-18'],
    ['한달뒤 비타민D', '2026-12-29'],
    ['열흘뒤 콘쥬란', '2026-12-11'],
    ['18일 금요일 콘쥬란', '2026-12-18'],
    ['2주뒤 비타민D 검사 후 비타민D', '2026-12-15'],
    ['2주뒤 콘쥬란 PT', '2026-12-15'],
  ])('AC-14902.2 %s → 주사 예정 %s', (line, day) => {
    expect(told(WORDS, line)).toEqual([[day, '주사']])
  })

  it.each(['12/20 비타민D', '20일에 콘쥬란', '12.20 콘쥬란 2차'])('AC-14902.2 날짜를 확실히 못 읽은 주사 줄은 날짜 미정의 주사다: %s', (line) => {
    expect(told(WORDS, line)).toEqual([['미정', '주사']])
  })

  it.each([
    ['2주뒤 비타민D 검사', [['2026-12-15', 'F/U']]],
    ['2주뒤 비타민D 수치 확인', [['2026-12-15', 'F/U']]],
    ['2주뒤 비타민D level f/u', [['2026-12-15', 'F/U']]],
    ['금요일 비타민D 검사', []],
    ['금요일 비타민D 수치', []],
    ['지난 금요일 콘쥬란', []],
    ['금요일 콘쥬란 맞고 호전', []],
    ['비타민D', []],
  ] as [string, string[][]][])('AC-14902.2 검사 · 지난 일 이야기는 주사 예정이 아니다: %s', (line, want) => {
    expect(told(WORDS, line)).toEqual(want)
  })

  it('AC-14902.2 같은 날이면 병원 이름의 주사가 F/U · 치료 예약보다 먼저다', () => {
    expect(read(WORDS, '2주뒤 f/u', '2주뒤 PT', '2주뒤 비타민D').map((next) => next.evidence)).toEqual(['2주뒤 비타민D'])
  })

  it('AC-14902.2 앞의 주사 예정은 그날 병원 이름의 주사를 놓았을 때만 새 F/U 날짜로 끝난다', () => {
    const later = (line: string) => open(WORDS, ['2026-12-01', '2주뒤 비타민D'], ['2026-12-05', line, '3주뒤 f/u'])
    expect(later('비타민D 시행함')).toEqual([['V2', '2026-12-26']])
    for (const line of ['비타민D 검사', '비타민D 수치 낮음', '비타민D 부족', '비타민D 결핍', '비타민D 상담', '지난 비타민D 효과 좋음']) {
      expect(later(line), line).toEqual([['V2', '2026-12-26'], ['V2', '미정']])
    }
  })

  it('AC-14902.2 병원 이름의 주사 예정은 물리치료만 받고 간 날에 지워지지 않고, 그 이름이 든 날은 물리치료만이 아니다', () => {
    expect(open(WORDS, ['2026-12-01', '2주뒤 콘쥬란 PT'], ['2026-12-03', 'PT'])).toEqual([['V1', '2026-12-15']])
    expect(open(WORDS, ['2026-12-01', '2주뒤 비타민D'], ['2026-12-13', 'PT', '비타민D'])).toEqual([['V2', '미정']])
  })

  // 병원 이름은 원본의 '아라간'과 똑같이 읽힌다(같은 횟수 · 간격이면 이름만 다르다)
  it.each([
    ...['2주뒤 아라간', '금요일 아라간', '아라간 1차', '아라간 2차', '아라간 3차', '12/20 아라간 2차', '20일 아라간 1차 주사', '아라간 1차 추후 재내원', '금요일(12/4) 아라간 2차'],
    ...['1월 5일 아라간 2차 예약', '아라간 하기로 함', '금요일 아라간 맞기로 했음', '금요일 아라간 취소', '아라간 효과 좋음', '매주 아라간', '아라간 간격 조절', '아프면 아라간', '1주뒤 아라간 PT'],
  ])('AC-14902.2 아라간과 똑같이 읽는다: %s', (line) => {
    const named = wordsOf([shot({ words: ['콘쥬란'], times: 3 })])
    const swap = (next: FuNext) => ({ ...next, evidence: next.evidence.replaceAll('콘쥬란', '아라간') })
    expect(read(named, line.replaceAll('아라간', '콘쥬란')).map(swap)).toEqual(read(CHART_WORDS_DEFAULT, line))
    expect(told(named, line.replaceAll('아라간', '콘쥬란'))).toEqual(told(CHART_WORDS_DEFAULT, line))
  })
})

describe('AC-14902.2 저장한 것이 없는 병원이 쓰는 낱말(연골주사 · 비타민D)', () => {
  const BASE = wordsOf(INJECTION_DEFAULTS)
  const NOT_A_SHOT = ['비타민D 낮음', '비타민D 12.3', '비타민D 8', '비타민D 처방', '비타민D 복용중', '비타민D3 검사', '비타민D 저하', '비타민D 약 추가', '혈액검사 비타민D', '비타민D (25-OH) 검사', '비타민D 보충', '비타민D 정상', '칼슘 비타민D']

  it.each(NOT_A_SHOT)('AC-14902.2 AC-14802.6 검사 · 약 이야기는 그날 놓은 주사가 아니다: %s', (line) => {
    expect(open(BASE, ['2026-12-08', '2주뒤 아라간 2차'], ['2026-12-12', line, '4주뒤 f/u'])).toEqual([['V2', '2027-01-09'], ['V2', '미정']])
    expect(open(BASE, ['2026-12-08', '2주뒤 비타민D'], ['2026-12-12', line, '4주뒤 f/u'])).toEqual([['V2', '2027-01-09'], ['V2', '미정']])
    // 물리치료만 받은 날에 검사 · 약 이야기가 더 있어도 앞 예정의 날짜가 남는다(AC-14802.1)
    expect(open(BASE, ['2026-12-07', '2주뒤 주사'], ['2026-12-10', 'PT', line])).toEqual([['V1', '2026-12-21']])
  })

  it.each(['2주뒤 비타민D3 검사', '2주뒤 비타민D 혈액검사', '2주뒤 비타민D 약 처방', '2주뒤 비타민D 복용 후 재검', '2주뒤 피검사(비타민D)', '2주뒤 lab 비타민D', '비타민D 낮음, 2주뒤 f/u'])(
    'AC-14902.2 검사 · 약 이야기의 날짜는 주사가 아니라 F/U다: %s',
    (line) => {
      expect(told(BASE, line)).toEqual([['2026-12-15', 'F/U']])
      expect(open(BASE, ['2026-11-30', '1주뒤 아라간 2차'], ['2026-12-01', line]).map(([visit]) => visit)).toEqual(['V2', 'V2'])
    },
  )

  it.each(['비타민D', '비타민 D 시행함', '비타민D 주입', '비타민D IM', 'Lt 비타민D', '비타민D 투여 완료'])('AC-14902.2 그날 놓은 비타민D는 앞의 비타민D 예정만 끝낸다: %s', (line) => {
    expect(open(BASE, ['2026-12-08', '2주뒤 비타민D'], ['2026-12-12', line, '4주뒤 f/u'])).toEqual([['V2', '2027-01-09']])
    expect(open(BASE, ['2026-12-08', '2주뒤 아라간 2차'], ['2026-12-12', line, '4주뒤 f/u'])).toEqual([['V2', '2027-01-09'], ['V2', '미정']])
    // 'IM'은 원본도 그날 주사로 읽는다
    if (!line.includes('IM')) expect(open(BASE, ['2026-12-07', '2주뒤 주사'], ['2026-12-10', 'PT', line])).toEqual([['V1', '2026-12-21']])
  })

  it('AC-14902.2 다른 주사의 더 뒤 날짜를 적어도 앞의 주사 예정이 지워지지 않는다', () => {
    expect(open(BASE, ['2026-12-01', '2주뒤 아라간 2차'], ['2026-12-05', '4주뒤 비타민D'])).toEqual([['V2', '2027-01-02'], ['V2', '미정']])
    expect(open(WORDS, ['2026-12-01', '2주뒤 비타민D'], ['2026-12-05', '4주뒤 콘쥬란'])).toEqual([['V2', '2027-01-02'], ['V2', '미정']])
    expect(open(BASE, ['2026-12-01', '2주뒤 비타민D'], ['2026-12-05', '4주뒤 비타민디'])).toEqual([['V2', '2027-01-02']])
  })

  it.each([
    ['때만 적은 다른 주사', [['2026-12-09', '1주뒤 2차주사'], ['2026-12-13', 'PT', '12월 말 비타민D']], ['V1', '2026-12-16']],
    ['때만 적은 다른 주사, 먼저 오심', [['2026-11-30', '3주뒤 아라간'], ['2026-12-07', '12월 말 비타민D']], ['V2', '미정']],
    ['때만 적은 주사 뒤의 F/U', [['2026-12-01', '3주뒤 f/u'], ['2026-12-07', 'PT', '1월 초 비타민D']], ['V1', '2026-12-22']],
    ['추후로 적은 다른 주사', [['2026-12-09', '2주뒤 아라간 2차'], ['2026-12-13', '추후 비타민D f/u']], ['V2', '미정']],
    ['저절로 센 다른 주사의 다음 회차', [['2026-12-10', '1주뒤 아라간 2차'], ['2026-12-11', '콘쥬란 1차']], ['V2', '미정']],
    ['저절로 센 회차 뒤의 다른 주사', [['2026-12-10', '아라간 1차'], ['2026-12-11', '콘쥬란 1차']], ['V2', '미정']],
    ['artrogen 뒤의 다른 주사', [['2026-12-10', 'artrogen 1차'], ['2026-12-11', '콘쥬란 1차']], ['V2', '미정']],
  ] as [string, Visit[], string[]][])('AC-14902.2 다른 주사 이야기는 앞 예정을 끝내지 않는다: %s', (_why, visits, want) => {
    const words = wordsOf([...INJECTION_DEFAULTS, shot({ times: 3 })])
    expect(open(words, ...visits)).toContainEqual(want)
  })

  it('AC-14902.2 같은 주사를 때만 새로 적으면 아라간과 똑같이 앞 예정을 바꾼다', () => {
    expect(open(BASE, ['2026-12-01', '3주뒤 비타민D'], ['2026-12-07', '1월 초 비타민D'])).toEqual([['V2', '1월 초']])
    expect(open(BASE, ['2026-12-01', '3주뒤 아라간'], ['2026-12-07', '1월 초 아라간'])).toEqual([['V2', '1월 초']])
    expect(open(BASE, ['2026-12-10', 'artrogen 1차'], ['2026-12-12', '아라간 2차'])).toEqual([['V2', '2026-12-19']])
  })

  it.each(['콘쥬란', '프리페라', 'Prifera', 'PN', '히알'])('AC-14902.2 쉼표 · 빗금 · 괄호 너머의 약 · 검사 이야기는 주사 예정을 바꾸지 않는다: %s', (name) => {
    const words = wordsOf([shot({ words: [name] })])
    for (const line of [`2주뒤 ${name}, 약 처방`, `2주뒤 ${name} / 진통제 처방함`, `${name} 약 2주 뒤`, `2주뒤 ${name} (MRI 결과 보고)`, `2주뒤 ${name} 2.5cc`, `2주뒤 ${name} 예약`]) {
      expect(told(words, line), line).toEqual([['2026-12-15', '주사']])
    }
    expect(told(words, `금요일 ${name}, 약 7일`)).toEqual([['미정', '주사']])
    for (const line of [`2주뒤 ${name}(수치 확인)`, `2주뒤 ${name} 약 처방`, `2주뒤 ${name} 12.3`]) expect(told(words, line), line).toEqual([['2026-12-15', 'F/U']])
    expect(open(words, ['2026-12-07', `2주뒤 ${name}, 약 처방`], ['2026-12-10', '3주뒤 f/u'])).toEqual([['V2', '2026-12-31'], ['V2', '미정']])
  })

  it('AC-14902.3 회차 주사와 다른 주사의 날짜를 함께 적으면 둘 다 남고, 검사 날짜면 지금까지처럼 그 날짜 하나다', () => {
    expect(told(BASE, '아라간 1차', '4주뒤 비타민D')).toEqual([['2026-12-08', '주사'], ['2026-12-29', '주사']])
    expect(told(BASE, '아라간 1차', '4주뒤 비타민D 검사')).toEqual([['2026-12-29', 'F/U']])
    expect(told(BASE, '아라간 1차', '4주뒤 아르간')).toEqual([['2026-12-29', '주사']])
  })

  it('AC-14902.2 겹치는 이름을 둘 다 넣어도 검사는 주사가 아니다', () => {
    const words = wordsOf([shot({ words: ['비타민', '비타민D'] })])
    expect(told(words, '2주뒤 비타민D 검사')).toEqual([['2026-12-15', 'F/U']])
    expect(told(words, '2주뒤 비타민D')).toEqual([['2026-12-15', '주사']])
  })

  it('AC-14902.2 비타민D 말이 없는 글은 지금까지와 똑같이 읽는다(아라간 · 아르간 · artrogen)', () => {
    const file = new URL('../../../fixtures/patients/fake/followup-cases.json', import.meta.url)
    const cases = (JSON.parse(readFileSync(file, 'utf8')) as { parse: { id: string; visitDate: string; lines: string[] }[] }).parse
    for (const { id, visitDate: date, lines } of [...cases, ...['아라간 1차', '아르간 2차', 'artrogen 1차', 'Artrogen 2차', 'artrogen 3차', '2주뒤 artrogen'].map((line) => ({ id: line, visitDate: DAY, lines: [line] }))]) {
      const orders = ordersOf({ date, lines })
      expect(ordersOf({ date, lines }, BASE), id).toEqual(orders)
      for (const next of orders) expect(visitKind({ next }, BASE), id).toBe(visitKind({ next }))
    }
    expect(told(BASE, 'artrogen 1차')).toEqual([['2026-12-08', '주사']])
  })
})

describe('AC-14902.3 회차로 센 다음 주사', () => {
  const rounds = (over: Partial<InjectionItem>) => wordsOf([shot({ times: 5, ...over })])
  const next = (words: ChartWords, ...lines: string[]) => read(words, ...lines).map((order) => [order.sortDate, order.evidence])

  it.each([
    [7, '2026-12-08', '콘쥬란 1차 → 1주뒤 2차주사 (자동)'],
    [14, '2026-12-15', '콘쥬란 1차 → 2주뒤 2차주사 (자동)'],
    [10, '2026-12-11', '콘쥬란 1차 → 10일뒤 2차주사 (자동)'],
    [1, '2026-12-02', '콘쥬란 1차 → 1일뒤 2차주사 (자동)'],
  ])('AC-14902.3 정한 간격 %d일 뒤가 다음 회차다', (gapDays, day, evidence) => {
    expect(next(rounds({ gapDays }), '콘쥬란 1차')).toEqual([[day, evidence]])
    expect(told(rounds({ gapDays }), '콘쥬란 1차')).toEqual([[day, '주사']])
  })

  it('AC-14902.3 마지막 회차 · 한 번 맞는 주사 · 끈 주사면 없다', () => {
    expect(next(rounds({}), '콘쥬란 4차')).toEqual([['2026-12-08', '콘쥬란 4차 → 1주뒤 5차주사 (자동)']])
    expect(next(rounds({}), '콘쥬란 5차')).toEqual([])
    expect(next(rounds({ times: 1 }), '콘쥬란 1차')).toEqual([])
    expect(next(rounds({ enabled: false }), '콘쥬란 1차')).toEqual([])
    const off = wordsOf(INJECTION_DEFAULTS.map((item) => ({ ...item, enabled: false })))
    expect(next(off, '아라간 1차')).toEqual([])
    expect(next(wordsOf(INJECTION_DEFAULTS), '아라간 1차')).toEqual([['2026-12-08', '아라간 1차 → 1주뒤 2차주사 (자동)']])
  })

  it('AC-14902.3 차트에 다음 날짜를 적었으면 그 날짜다. 곧 오실 드레싱은 따로다', () => {
    expect(next(rounds({}), '콘쥬란 1차', '3주뒤 f/u')).toEqual([['2026-12-22', '3주뒤 f/u']])
    expect(next(rounds({}), '콘쥬란 1차', '금요일 2차')).toEqual([['2026-12-04', '금요일 2차']])
    expect(next(rounds({}), '콘쥬란 1차', '내일 드레싱').map(([day]) => day)).toEqual(['2026-12-02', '2026-12-08'])
    expect(next(rounds({ gapDays: 3 }), '콘쥬란 1차', '내일 드레싱').map(([day]) => day)).toEqual(['2026-12-02', '2026-12-04'])
    expect(next(rounds({ gapDays: 21 }), '콘쥬란 1차', '1주뒤 f/u').map(([day]) => day)).toEqual(['2026-12-08', '2026-12-22'])
    expect(next(rounds({ gapDays: 21 }), '콘쥬란 1차', '3주뒤 f/u').map(([day]) => day)).toEqual(['2026-12-22'])
  })

  it('AC-14902.3 여럿이면 가장 이른 날이다', () => {
    const both = wordsOf([shot({ times: 3, gapDays: 14 }), shot({ id: 'inj-2', words: ['프리페라'], times: 3, gapDays: 7 })])
    expect(aragan(DAY, ['콘쥬란 1차', '프리페라 2차'], both.rounds)).toMatchObject({ sortDate: '2026-12-08', evidence: '프리페라 2차 → 1주뒤 3차주사 (자동)' })
    expect(aragan(DAY, ['콘쥬란 1차', '프리페라 3차'], both.rounds)).toMatchObject({ sortDate: '2026-12-15', evidence: '콘쥬란 1차 → 2주뒤 2차주사 (자동)' })
  })

  it('AC-14902.3 이어진 내원에서도 다음 회차가 앞 회차를 잇는다', () => {
    const words = rounds({ gapDays: 14 })
    expect(open(words, ['2026-12-01', '콘쥬란 1차'], ['2026-12-03', 'PT'])).toEqual([['V1', '2026-12-15']])
    expect(open(words, ['2026-12-01', '콘쥬란 1차'], ['2026-12-12', '콘쥬란 2차'])).toEqual([['V2', '2026-12-26']])
  })
})

describe('AC-14905.2 오래된 내원에서는 오늘 이후의 확실한 예정만 고른다', () => {
  const TODAY = '2026-12-14'
  const SINCE = '2026-11-15'
  const pick = (...visits: Visit[]) => {
    const { dated, undecided } = pickOrders(visitsOf(...visits), TODAY, CHART_WORDS_DEFAULT, SINCE)
    return { dated: Object.values(dated).map((v) => v.next.sortDate), undecided: Object.values(undecided).map((v) => v.next.evidence) }
  }

  it.each([
    ['오늘 이후의 확실한 예정', ['2026-10-20', '10주뒤 주사'], ['2026-12-29'], []],
    ['오늘이 예정일', ['2026-10-19', '8주뒤 주사'], ['2026-12-14'], []],
    ['지난 예정', ['2026-10-20', '2주뒤 주사'], [], []],
    ['조건부', ['2026-10-20', '10주뒤 아프면 재내원'], [], []],
    ['날짜 미정', ['2026-10-20', '추후 재내원'], [], []],
  ] as [string, Visit, string[], string[]][])('AC-14905.2 %s', (_why, visit, dated, undecided) => {
    expect(pick(visit)).toEqual({ dated, undecided })
  })

  it('AC-14905.2 최근 30일의 내원은 지난 예정 · 조건부 · 날짜 미정도 그대로다', () => {
    expect(pick(['2026-11-15', '2주뒤 주사'])).toEqual({ dated: ['2026-11-29'], undecided: [] })
    expect(pick(['2026-12-01', '추후 재내원'])).toEqual({ dated: [], undecided: ['추후 재내원'] })
  })

  it('AC-14905.2 앞으로의 예정보다 먼저 다녀가셨으면 최근에 오신 날의 날짜 미정으로 보인다. 예정일이 이미 지났으면 더하지 않는다', () => {
    expect(pick(['2026-10-20', '10주뒤 주사'], ['2026-12-09', 'TPI'])).toEqual({ dated: [], undecided: ['10주뒤 주사 → 12-29 예정 · 12-09에 먼저 오심'] })
    expect(pick(['2026-10-20', '6주뒤 주사'], ['2026-11-20', 'TPI'])).toEqual({ dated: [], undecided: [] })
  })

  it('AC-14905.2 먼저 다녀가신 날도 31일 넘게 앞이면 날짜 미정을 더하지 않는다', () => {
    expect(pick(['2026-10-01', '12주뒤 주사'], ['2026-10-20', 'TPI'])).toEqual({ dated: [], undecided: [] })
    expect(pick(['2026-10-01', '12주뒤 주사'], ['2026-10-20', 'TPI', '9주뒤 f/u'])).toEqual({ dated: ['2026-12-22'], undecided: [] })
    expect(pick(['2026-10-01', '12주뒤 주사'], ['2026-10-20', 'TPI'], ['2026-12-02', '추후 재내원'])).toEqual({ dated: [], undecided: ['추후 재내원'] })
  })

  it('AC-14905.2 오래된 줄을 빼느라 최근 30일 명단에 보이던 분이 사라지지 않는다', () => {
    const recent: Visit = ['2026-12-02', 'f/u']
    expect(pick(recent)).toEqual({ dated: [], undecided: ['f/u'] })
    // 11-04 · 12-09 두 예정 가운데 앞 것으로 오셨고, 뒤 것은 지난 예정이라 빠진다
    expect(pick(['2026-10-07', '8주뒤 s/o', '9주뒤 주사'], recent)).toEqual({ dated: [], undecided: ['f/u'] })
  })

  it.each([
    ['조건부만 남음', [['2026-10-28', '12월 말 f/u'], ['2026-11-17', 'f/u'], ['2026-11-24', '2주뒤 아프면 재내원']], 'f/u'],
    ['지난 치료 예약만 남음', [['2026-10-28', '12월 말 f/u'], ['2026-11-17', 'dressing'], ['2026-12-01', '1주뒤 충격파']], 'dressing'],
    ['남은 것이 없음', [['2026-10-07', '8주뒤 주사'], ['2026-11-18', 'f/u'], ['2026-12-06', 'PT']], 'f/u'],
  ] as [string, Visit[], string][])('AC-14905.2 처음 화면에서 가려지는 줄만 남아도 최근 30일의 날짜 미정이 남는다: %s', (_why, visits, want) => {
    expect(pick(...visits.filter(([date]) => date >= SINCE)).undecided).toEqual([want])
    expect(pick(...visits).undecided).toEqual([want])
  })

  it('AC-14905.2 지어낸 환자 4,000명: 최근 30일 명단의 처음 화면에 보이던 분이 92일 명단에도 모두 보인다', () => {
    const words = wordsOf(INJECTION_DEFAULTS)
    const texts = [
      ...['PT', 'PT', '2주뒤 주사', '1주뒤 f/u', '2주뒤 f/u', '4주뒤 f/u', '8주뒤 주사', '10주뒤 재내원', '아라간 1차', 'f/u', '추후 재내원', '3주간격 주사', '12월 말 f/u', '12월 말 재방문'],
      ...['2주뒤 아프면 재내원', '1주뒤 충격파', 'MBB 시행', 'dressing', '6주뒤 도수', '비타민D', '비타민D 낮음', '4주뒤 비타민D'],
    ]
    let seed = 7
    const random = (max: number) => {
      seed = (seed * 48271) % 2147483647
      return seed % max
    }
    let shown = 0
    for (let i = 0; i < 4000; i++) {
      const dates = [...new Set(Array.from({ length: 2 + random(4) }, () => addDays('2026-09-14', random(92))))].sort()
      const visits = dates.map((date): Visit => [date, ...Array.from({ length: 1 + random(2) }, () => texts[random(texts.length)]!)])
      const seen = (list: Visit[]) => {
        const { dated, undecided } = pickOrders(visitsOf(...list), TODAY, words, SINCE)
        return Object.values(dated).some(({ next }) => next.kind === '예정' && next.sortDate! >= TODAY) || Object.keys(undecided).length > 0
      }
      const near = visits.filter(([date]) => date >= SINCE)
      if (!near.length || !seen(near)) continue
      shown += 1
      expect(seen(visits), JSON.stringify(visits)).toBe(true)
    }
    expect(shown).toBeGreaterThan(1500)
  })
})

describe('많은 글에서도 느려지지 않는다', () => {
  const many = wordsOf(Array.from({ length: 10 }, (_, i) => shot({ id: `inj-${i}`, times: 5, words: Array.from({ length: 10 }, (_w, j) => `가나${i}번${j}`) })))

  it.each([
    ['긴 빈칸', ' '.repeat(150_000)],
    ['같은 글자', '가나다라마바사아자차'.repeat(15_000)],
    ['이름이 이어짐', '콘쥬란 '.repeat(37_500)],
    ['콘 쥬 란 반복', '콘  쥬  '.repeat(18_000)],
  ])('AC-14902.2 15만 자 한 줄: %s', { timeout: 20_000 }, (_why, text) => {
    const started = Date.now()
    for (const words of [WORDS, many]) read(words, `2주뒤 ${text} 검사`, `금요일 ${text}`, `12/20 ${text}`)
    expect(Date.now() - started).toBeLessThan(6000)
  })

  it('AC-14902.3 한 내원에 3,000줄', { timeout: 20_000 }, () => {
    const lines = Array.from({ length: 3000 }, (_, i) => `${(i % 80) + 1}일 뒤 콘쥬란 ${(i % 4) + 1}차 ${i}`)
    const started = Date.now()
    expect(read(many, ...lines).length).toBeGreaterThan(0)
    expect(read(WORDS, ...lines).length).toBeGreaterThan(0)
    expect(Date.now() - started).toBeLessThan(6000)
  })
})
