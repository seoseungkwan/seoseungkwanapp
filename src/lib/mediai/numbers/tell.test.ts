import { describe, expect, it } from 'vitest'
import type { DateRange } from '@/types/dates'
import type { RevenueDayRow } from '@/types/revenue'
import { tellNumbers } from './tell'
import type { AskHospital, DayTotals, Heard, Metric, NumberRows } from './types'

// 답 글(spec mediai-numbers REQ-13403). 병원 이름과 숫자는 모두 지어낸 것이다. 오늘은 2026-12-13 일요일

const TODAY = '2026-12-13'
const H: AskHospital = { id: null, name: '하이튼튼의원', mine: true }

const day = (ymd: string, patients: number, newPatients: number, first90: number | undefined, unknown = 0, partial = false): DayTotals => ({
  day: ymd,
  partial,
  totals: { patients, newPatients, returning: patients - newPatients - (first90 ?? 0) - unknown, unknown, ...(first90 === undefined ? {} : { first90 }) },
})
const sale = (date: string, total: number | null, over: Partial<RevenueDayRow> = {}): RevenueDayRow => ({
  date,
  visits: 10,
  newPatients: 1,
  returnVisits: 9,
  total,
  insurer: total,
  noncovered: 0,
  copay: 0,
  otherTotal: 0,
  cash: total,
  card: 0,
  transfer: 0,
  receivableIn: 0,
  unconfirmed: false,
  splitUnconfirmed: false,
  ...over,
})
const closed = (date: string) => sale(date, 0, { visits: 0, newPatients: 0, returnVisits: 0 })
const span = (from: string, to = from): DateRange => ({ from, to })

const tell = (metrics: Metric[], range: DateRange, rows: Partial<NumberRows>) =>
  tellNumbers({ kind: 'ask', hospitals: [H], metrics, range }, new Map([[H, { stats: null, sales: null, ...rows }]]), TODAY).split('\n')
const stats = (days: DayTotals[], ...covered: DateRange[]) => ({ stats: { days, covered } })

describe('AC-13403.1: 하루', () => {
  const D3 = span('2026-12-03')
  const FULL = stats([day('2026-12-03', 87, 9, 4)], D3)

  it('AC-13403.1: 머리와 내원 · 매출 줄이 저장된 값 그대로다', () => {
    expect(tell(['visits', 'revenue'], D3, { ...FULL, sales: [sale('2026-12-03', 4_512_300)] })).toEqual([
      '하이튼튼의원 · 12월 3일 목요일',
      '내원 87건 (신환 9명 · 90일초진 4건 · 재진 74건)',
      '매출 4,512,300원',
    ])
  })
  it('AC-13403.1: 하나만 물으면 그 줄만 나온다', () => {
    expect(tell(['new'], D3, FULL).slice(1)).toEqual(['신환 9명'])
    expect(tell(['new', 'first90'], D3, FULL).slice(1)).toEqual(['신환 9명', '90일초진 4건'])
    expect(tell(['returning'], D3, FULL).slice(1)).toEqual(['재진 74건'])
    expect(tell(['revenue'], D3, { sales: [sale('2026-12-03', 1_000)] }).slice(1)).toEqual(['매출 1,000원'])
  })
  it('AC-13403.1: 올해가 아니면 머리에 해를 붙인다', () => {
    expect(tell(['new'], span('2025-12-03'), stats([day('2025-12-03', 5, 1, 0)], span('2025-12-03')))[0]).toBe('하이튼튼의원 · 2025년 12월 3일 수요일')
  })
  it('AC-13403.1: 알 수 없는 건은 괄호 끝에 적는다', () => {
    expect(tell(['visits'], D3, stats([day('2026-12-03', 1_087, 9, 4, 2)], D3))[1]).toBe('내원 1,087건 (신환 9명 · 90일초진 4건 · 재진 1,072건 · 알 수 없음 2건)')
  })

  it('AC-13403.1: 줄이 없고 덮은 날이나 0건인 날은 쉬는 날 글이다', () => {
    const CLOSED = '이 날은 내원 기록이 없어요. 쉬는 날일 수 있어요.'
    expect(tell(['visits'], D3, stats([], span('2026-11-01', '2026-12-12'))).slice(1)).toEqual([CLOSED])
    expect(tell(['new'], D3, stats([day('2026-12-03', 0, 0, undefined)])).slice(1)).toEqual([CLOSED])
    expect(tell(['revenue'], D3, { sales: [closed('2026-12-03')] }).slice(1)).toEqual([CLOSED])
    expect(tell(['visits', 'revenue'], D3, { ...stats([], D3), sales: [closed('2026-12-03')] }).slice(1)).toEqual([CLOSED])
  })
  it('AC-13403.3: 오늘이 아직 0건이면 쉬는 날 글에 덜 찬 날 글을 붙인다', () => {
    const notes = ['이 날은 내원 기록이 없어요. 쉬는 날일 수 있어요.', '아직 다 들어오지 않은 날이 있어 더 늘 수 있어요.']
    const today = { ...stats([day(TODAY, 0, 0, 0, 0, true)]), sales: [closed(TODAY)] }
    expect(tell(['visits'], span(TODAY), today).slice(1)).toEqual(notes)
    expect(tell(['visits', 'revenue'], span(TODAY), today).slice(1)).toEqual(notes)
  })
  it('AC-13403.1: 덮지 않은 날은 자료가 없다고 하고 0건이라고 하지 않는다', () => {
    const NONE = stats([], span('2026-11-01', '2026-12-02'))
    expect(tell(['visits'], D3, NONE).slice(1)).toEqual(['이 날 자료가 아직 웹앱에 없어요.'])
    expect(tell(['revenue'], D3, { sales: [] }).slice(1)).toEqual(['이 날 매출 자료가 아직 웹앱에 없어요.'])
    expect(tell(['visits', 'revenue'], D3, { ...NONE, sales: [] }).slice(1)).toEqual(['이 날 자료가 아직 웹앱에 없어요.'])
    expect(tell(['visits', 'revenue'], D3, { ...FULL, sales: [] }).slice(1)).toEqual(['내원 87건 (신환 9명 · 90일초진 4건 · 재진 74건)', '이 날 매출 자료가 아직 웹앱에 없어요.'])
    expect(tell(['visits', 'revenue'], D3, { ...NONE, sales: [sale('2026-12-03', 5_000)] }).slice(1)).toEqual(['이 날 내원 자료가 아직 웹앱에 없어요.', '매출 5,000원'])
  })
})

describe('AC-13403.2: 기간', () => {
  const WEEK = span('2026-11-30', '2026-12-06')
  const DAYS = [day('2026-11-30', 100, 10, 5), day('2026-12-01', 81, 9, 4), day('2026-12-02', 80, 8, 3)]

  it('AC-13403.2: 저장된 날의 합과 진료한 날 · 하루 평균(버림)이고 빠진 날을 적는다', () => {
    expect(tell(['visits'], WEEK, stats(DAYS, span('2026-11-01', '2026-12-03')))).toEqual([
      '하이튼튼의원 · 11월 30일 ~ 12월 6일',
      '내원 261건 (신환 27명 · 90일초진 12건 · 재진 222건) · 진료한 날 3일, 하루 평균 87건',
      '자료가 없는 3일은 뺐어요: 12월 4일, 12월 5일, 12월 6일',
    ])
  })
  it('AC-13403.2: 매출도 줄이 없는 날을 빼고, 쉬는 날은 평균에 넣지 않는다', () => {
    const sales = [sale('2026-11-30', 1_000_001), sale('2026-12-01', 2_000_000), closed('2026-12-02'), closed('2026-12-03')]
    expect(tell(['revenue'], WEEK, { sales }).slice(1)).toEqual(['매출 3,000,001원 · 진료한 날 2일, 하루 평균 1,500,000원', '자료가 없는 3일은 뺐어요: 12월 4일, 12월 5일, 12월 6일'])
  })
  it('AC-13403.2: 내원과 매출의 빠진 날이 같으면 한 번만, 다르면 저마다 아래에 적는다', () => {
    const covered = stats(DAYS, span('2026-11-01', '2026-12-05'))
    const sales = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'].map((date) => sale(date, 100))
    const visits = '내원 261건 (신환 27명 · 90일초진 12건 · 재진 222건) · 진료한 날 3일, 하루 평균 87건'
    expect(tell(['visits', 'revenue'], WEEK, { ...covered, sales }).slice(1)).toEqual([visits, '매출 600원 · 진료한 날 6일, 하루 평균 100원', '자료가 없는 1일은 뺐어요: 12월 6일'])
    expect(tell(['visits', 'revenue'], WEEK, { ...covered, sales: sales.slice(0, 5) }).slice(1)).toEqual([
      visits,
      '자료가 없는 1일은 뺐어요: 12월 6일',
      '매출 500원 · 진료한 날 5일, 하루 평균 100원',
      '자료가 없는 2일은 뺐어요: 12월 5일, 12월 6일',
    ])
  })
  it('AC-13403.2: 빠진 날은 다섯 날까지 적고 더 있으면 등을 붙인다', () => {
    const two = stats([day('2026-11-30', 10, 1, 0)])
    expect(tell(['new'], span('2026-11-30', '2026-12-05'), two)[2]).toBe('자료가 없는 5일은 뺐어요: 12월 1일, 12월 2일, 12월 3일, 12월 4일, 12월 5일')
    expect(tell(['new'], WEEK, two)[2]).toBe('자료가 없는 6일은 뺐어요: 12월 1일, 12월 2일, 12월 3일, 12월 4일, 12월 5일 등')
  })
  it('AC-13403.2: 한 날도 자료가 없으면 자료가 없다는 글이다', () => {
    expect(tell(['visits'], WEEK, stats([])).slice(1)).toEqual(['이 기간 자료가 아직 웹앱에 없어요.'])
    expect(tell(['revenue'], WEEK, { sales: [] }).slice(1)).toEqual(['이 기간 매출 자료가 아직 웹앱에 없어요.'])
  })
  it('AC-13403.2: 덮은 기간에 진료한 날이 없으면 평균을 내지 않는다', () => {
    expect(tell(['visits'], WEEK, stats([], WEEK)).slice(1)).toEqual(['내원 0건 (신환 0명 · 90일초진 0건 · 재진 0건) · 진료한 날 0일'])
    expect(tell(['revenue'], span('2026-12-05', '2026-12-06'), { sales: [closed('2026-12-05'), closed('2026-12-06')] }).slice(1)).toEqual(['매출 0원 · 진료한 날 0일'])
  })
  it('AC-13403.2: 지난해가 든 기간은 해를 붙인다', () => {
    const head = (from: string, to: string) => tell(['visits'], span(from, to), stats([]))[0]
    expect(head('2025-12-01', '2025-12-31')).toBe('하이튼튼의원 · 2025년 12월 1일 ~ 12월 31일')
    expect(head('2025-12-28', '2026-01-03')).toBe('하이튼튼의원 · 2025년 12월 28일 ~ 2026년 1월 3일')
  })
  it('AC-13403.2: 기간 밖의 줄은 세지 않는다', () => {
    const rows = { ...stats([...DAYS, day('2026-12-07', 999, 0, 0)], WEEK), sales: [sale('2026-11-29', 9), sale('2026-11-30', 1)] }
    expect(tell(['visits', 'revenue'], WEEK, rows).join()).toMatch(/내원 261건.*매출 1원/)
  })
})

describe('AC-13403.3: 덧붙이는 글', () => {
  const D = span('2026-12-03')
  const TWO = span('2026-12-02', '2026-12-03')
  const MORE = '아직 다 들어오지 않은 날이 있어 더 늘 수 있어요.'

  it('AC-13403.3: 덜 찬 날이 들었으면 더 늘 수 있다고 한다', () => {
    expect(tell(['new'], D, stats([day('2026-12-03', 10, 1, 0, 0, true)])).slice(1)).toEqual(['신환 1명', MORE])
    expect(tell(['revenue'], span(TODAY), { sales: [sale(TODAY, 100)] }).slice(1)).toEqual(['매출 100원', MORE])
    expect(tell(['visits', 'revenue'], span(TODAY), { ...stats([day(TODAY, 10, 1, 0, 0, true)]), sales: [sale(TODAY, 100)] }).slice(1)).toEqual([
      '내원 10건 (신환 1명 · 90일초진 0건 · 재진 9건)',
      '매출 100원',
      MORE,
    ])
  })
  it('AC-13403.3: 90일초진을 모르는 날이 들었으면 재진에 들어 있다고 하고 따로 세지 않는다', () => {
    const mixed = stats([day('2026-12-02', 50, 5, undefined), day('2026-12-03', 37, 4, 3)], TWO)
    expect(tell(['visits'], D, stats([day('2026-12-03', 87, 9, undefined)])).slice(1)).toEqual(['내원 87건 (신환 9명 · 재진 78건, 재진에 90일초진이 들어 있어요)'])
    expect(tell(['visits'], TWO, mixed)[1]).toBe('내원 87건 (신환 9명 · 재진 78건, 재진에 90일초진이 들어 있어요) · 진료한 날 2일, 하루 평균 43건')
    expect(tell(['returning'], TWO, mixed)[1]).toBe('재진 78건 (90일초진 포함)')
    expect(tell(['new', 'first90'], TWO, mixed).slice(1)).toEqual(['신환 9명', '90일초진은 이 날 자료로 셀 수 없어요. 통계를 다시 불러오면 나와요.'])
  })
  it('AC-13403.3: 환자가 없던 날에 90일초진 칸이 없는 것은 모르는 날이 아니다', () => {
    expect(tell(['first90'], TWO, stats([day('2026-12-02', 0, 0, undefined), day('2026-12-03', 37, 4, 3)])).slice(1)).toEqual(['90일초진 3건'])
  })
  it('AC-13403.3: 확인 필요로 저장된 날은 참고 금액으로 세고, 그것도 없으면 빼고 적는다', () => {
    const unsure = { unconfirmed: true, insurer: null, cash: null }
    expect(tell(['revenue'], TWO, { sales: [sale('2026-12-02', null, { ...unsure, roughTotal: 700 }), sale('2026-12-03', 300)] }).slice(1)).toEqual(['매출 1,000원 · 진료한 날 2일, 하루 평균 500원'])
    expect(tell(['revenue'], TWO, { sales: [sale('2026-12-02', null, { ...unsure, roughTotal: null }), sale('2026-12-03', 300)] }).slice(1)).toEqual([
      '매출 300원 · 진료한 날 1일, 하루 평균 300원',
      '금액을 확인하지 못한 1일은 뺐어요: 12월 2일',
    ])
    expect(tell(['revenue'], D, { sales: [sale('2026-12-03', null, unsure)] }).slice(1)).toEqual(['금액을 확인하지 못한 1일은 뺐어요: 12월 3일'])
  })
})

describe('AC-13403.4: 병원 여럿', () => {
  it('AC-13403.4: 이름 차례로 머리와 줄을 보이고 자료가 없는 병원도 나머지를 막지 않는다', () => {
    const [b, a]: AskHospital[] = [
      { id: 'b', name: '물금 나의원', mine: false },
      { id: 'a', name: '물금 가의원', mine: false },
    ]
    const range = span('2026-12-03')
    const rows = new Map<AskHospital, NumberRows>([
      [b!, { stats: { days: [], covered: [] }, sales: null }],
      [a!, { stats: { days: [day('2026-12-03', 3, 1, 1)], covered: [] }, sales: null }],
    ])
    expect(tellNumbers({ kind: 'ask', hospitals: [b!, a!], metrics: ['visits'], range }, rows, TODAY)).toBe(
      '물금 가의원 · 12월 3일 목요일\n내원 3건 (신환 1명 · 90일초진 1건 · 재진 1건)\n\n물금 나의원 · 12월 3일 목요일\n이 날 자료가 아직 웹앱에 없어요.',
    )
  })
})

describe('AC-13403.5: 모든 병원', () => {
  const list: AskHospital[] = [
    { id: 'b', name: '물금 나의원', mine: false },
    { id: 'a', name: '물금 가의원', mine: false },
    { id: 'c', name: '물금 다의원', mine: true },
  ]
  const told = (metrics: Metric[], range: DateRange, rows: Partial<NumberRows>[]) =>
    tellNumbers({ kind: 'ask', every: true, hospitals: list, metrics, range }, new Map(list.map((one, i) => [one, { stats: null, sales: null, ...rows[i] }])), TODAY)

  it('AC-13403.5: 날짜는 첫 줄에 한 번, 병원마다 이름 차례로 한 줄이고 빠진 날은 그 줄 끝 괄호다', () => {
    const range = span('2026-12-01', '2026-12-03')
    expect(
      told(['new'], range, [
        stats([day('2026-12-01', 9, 2, 1)], span('2026-12-01', '2026-12-02')),
        stats([day('2026-12-01', 30, 9, 1), day('2026-12-02', 30, 1234, 1), day('2026-12-03', 30, 1, 1)]),
        stats([]),
      ]),
    ).toBe(
      ['모든 병원 · 12월 1일 ~ 12월 3일', '· 물금 가의원: 신환 1,244명', '· 물금 나의원: 신환 2명 (자료가 없는 1일은 뺐어요: 12월 3일)', '· 물금 다의원: 이 기간 자료가 아직 웹앱에 없어요.'].join('\n'),
    )
  })

  it('AC-13403.5: 둘을 물으면 빗금으로 잇고, 자료가 있는 병원에 똑같이 붙는 글은 맨 끝에 한 번이다', () => {
    const range = span(TODAY)
    const rows = (n: number) => ({ ...stats([day(TODAY, n, 1, 0, 0, true)]), sales: [sale(TODAY, n * 1000)] })
    expect(told(['new', 'revenue'], range, [rows(10), rows(20), { ...stats([]), sales: [] }])).toBe(
      ['모든 병원 · 12월 13일 일요일', '· 물금 가의원: 신환 1명 / 매출 20,000원', '· 물금 나의원: 신환 1명 / 매출 10,000원', '· 물금 다의원: 이 날 자료가 아직 웹앱에 없어요.', '아직 다 들어오지 않은 날이 있어 더 늘 수 있어요.'].join('\n'),
    )
  })
})

describe('AC-13403.7: 값을 말할 수 없는 병원', () => {
  it('AC-13403.7: 금액을 모르는 병원은 값 자리에 그 까닭을 적는다', () => {
    const list: AskHospital[] = [
      { id: 'a', name: '물금 가의원', mine: false },
      { id: 'b', name: '물금 나의원', mine: false },
    ]
    const unsure = { unconfirmed: true, insurer: null, cash: null }
    const range = span('2026-12-03')
    const rows = (second: RevenueDayRow) => new Map<AskHospital, NumberRows>([[list[0]!, { stats: null, sales: [sale('2026-12-03', null, unsure)] }], [list[1]!, { stats: null, sales: [second] }]])
    const told = (second: RevenueDayRow) => tellNumbers({ kind: 'ask', every: true, hospitals: list, metrics: ['revenue'], range }, rows(second), TODAY).split('\n')
    const why = '금액을 확인하지 못한 1일은 뺐어요: 12월 3일'
    expect(told(sale('2026-12-03', 5000))).toEqual(['모든 병원 · 12월 3일 목요일', `· 물금 가의원: ${why}`, '· 물금 나의원: 매출 5,000원'])
    expect(told(sale('2026-12-03', null, unsure))).toEqual(['모든 병원 · 12월 3일 목요일', `· 물금 가의원: ${why}`, `· 물금 나의원: ${why}`])
  })
})

describe('AC-13403.6: 오타를 고쳐 읽은 답', () => {
  const D3 = span('2026-12-03')
  const told = (heard: Heard[]) => tellNumbers({ kind: 'ask', hospitals: [H], metrics: ['new'], range: D3, heard }, new Map([[H, { ...stats([day('2026-12-03', 87, 9, 4)], D3), sales: null }]]), TODAY).split('\n')

  it('AC-13403.6: 무엇을 무엇으로 보았는지 맨 끝에 적는다', () => {
    expect(told([{ from: '신한', to: '신환' }])).toEqual(['하이튼튼의원 · 12월 3일 목요일', '신환 9명', '‘신한’을 ‘신환’으로 보고 답했어요.'])
    expect(told([{ from: '신한', to: '신환' }, { from: '어쟤', to: '어제' }]).at(-1)).toBe('‘신한’을 ‘신환’으로, ‘어쟤’를 ‘어제’로 보고 답했어요.')
    expect(told([{ from: '매충', to: '매출' }, { from: '', to: '어제 신환' }]).at(-1)).toBe('‘매충’을 ‘매출’로, ‘어제 신환’으로 보고 답했어요.')
    expect(told([{ from: '', to: '어제 신환' }]).at(-1)).toBe('‘어제 신환’으로 보고 답했어요.')
    expect(told([])).toEqual(['하이튼튼의원 · 12월 3일 목요일', '신환 9명'])
  })
})
