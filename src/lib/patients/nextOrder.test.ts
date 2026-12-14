import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { ChartVisit, FuNext } from '@/types/patients'
import { parseFU, prepareSchedule } from './followup'
import { openOrders, ordersOf } from './nextOrder'

// 차트 전체에서 남은 예정 고르기(specs/patients-keep-next). 자료는 모두 지어낸 값이다

const DAY = '2026-12-01' // 화요일
const of = (...lines: string[]) => ordersOf({ date: DAY, lines })
const dates = (orders: readonly FuNext[]) => orders.map((o) => o.sortDate ?? o.dateStr)

type Visit = [date: string, ...lines: string[]]
// 한 사람의 내원들 → 83 표 → 내원
const visitsOf = (...visits: Visit[]): ChartVisit[] =>
  prepareSchedule([
    ['내원번호', '차트번호', '환자명', '증상', '기록날짜'],
    ...visits.flatMap(([date, ...lines], i) => (lines.length ? lines : ['']).map((line) => [`V${i + 1}`, '900001', '가상환자01', line, date])),
  ]).visits
const open = (...visits: Visit[]) =>
  (openOrders(visitsOf(...visits)).get('900001') ?? []).map((o) => [o.visit.visitNo, o.next.sortDate ?? o.next.dateStr])

describe('REQ-14801 한 내원의 지시를 모두 읽는다', () => {
  it.each([
    '2주뒤 주사',
    '다음주 화 재내원',
    '12/15 f/u',
    '12월 15일 재내원',
    '아라간 1차',
    '12월 중순 f/u',
    '추후 재내원',
    '아프면 재내원',
    '2주뒤 아프면 재내원',
    '내일 드레싱',
    '10일 뒤 s/o',
  ])('AC-14801.1 원본이 읽는 한 줄은 원본과 같은 지시 하나다: %s', (line) => {
    const original = parseFU(DAY, [line])
    expect(original.dateStr).not.toBe('')
    expect(of(line)).toEqual([original])
  })

  it('AC-14801.1 원본 견줌 자료에서 원본이 확실한 날짜를 읽은 글은 그 날짜가 빠지지 않는다', () => {
    const file = new URL('../../../fixtures/patients/fake/followup-cases.json', import.meta.url)
    const cases = (JSON.parse(readFileSync(file, 'utf8')) as { parse: { id: string; visitDate: string; lines: string[] }[] }).parse
    let seen = 0
    for (const c of cases) {
      const original = parseFU(c.visitDate, c.lines)
      const ours = ordersOf({ date: c.visitDate, lines: c.lines })
      if (original.dateStr) expect(ours.length, c.id).toBeGreaterThan(0)
      if (original.sortDate === null || original.kind !== '예정') continue
      seen += 1
      expect(dates(ours), c.id).toContain(original.sortDate)
    }
    expect(seen).toBeGreaterThan(20)
  })

  it.each([
    [['아프면 1주뒤 재내원', '2주뒤 주사'], ['2026-12-15']],
    [['추후 MRI 고려, 필요시 재내원', '3주뒤 f/u'], ['2026-12-22']],
    [['추후 재내원', '아라간 1차'], ['2026-12-08']],
  ])('AC-14801.2 조건부 · 추후보다 확실한 날짜가 먼저다: %j', (lines, want) => {
    const orders = of(...lines)
    expect(dates(orders)).toEqual(want)
    expect(orders.every((o) => o.kind === '예정')).toBe(true)
  })

  it.each([
    [['내일 드레싱', '2주뒤 s/o'], ['2026-12-02', '2026-12-15']],
    [['2주뒤 s/o', '내일 드레싱'], ['2026-12-02', '2026-12-15']],
    [['2주뒤 f/u', '12/15 주사'], ['2026-12-15']],
    [['아라간 1차', '이틀뒤 드레싱'], ['2026-12-03', '2026-12-08']],
    [['아라간 1차', '2주뒤 f/u'], ['2026-12-15']],
  ])('AC-14801.3 날짜가 둘이면 둘 다 날짜 차례로 낸다: %j', (lines, want) => {
    expect(dates(of(...lines))).toEqual(want)
  })

  it.each([
    ['이틀뒤 드레싱', '2026-12-03'],
    ['사흘 뒤 재내원', '2026-12-04'],
    ['나흘뒤 s/o', '2026-12-05'],
    ['열흘뒤 f/u', '2026-12-11'],
    ['보름 뒤 오세요', '2026-12-16'],
    ['한달뒤 주사', '2026-12-29'],
    ['한 달 뒤 재내원', '2026-12-29'],
    ['1달 뒤 f/u', '2026-12-29'],
    ['1개월 뒤 xr f/u', '2026-12-29'],
    ['다다음주 화 재내원', '2026-12-15'],
    ['다다음 주 금요일 주사', '2026-12-18'],
  ])('AC-14801.4 %s → %s', (line, day) => {
    expect(of(line)).toMatchObject([{ sortDate: day, kind: '예정', evidence: line }])
  })

  it.each(['열이틀 뒤 f/u', '열사흘뒤 f/u', '11개월 뒤 f/u'])('AC-14801.4 %s를 짧은 날로 읽지 않는다', (line) => {
    expect(dates(of(line))).toEqual(['미정'])
  })

  it.each([
    [['수술 한달뒤 f/u', '2주뒤 재내원'], ['2026-12-15']],
    [['다친 이틀뒤 타병원 드레싱', '1주뒤 s/o'], ['2026-12-08']],
    [['수술 2주뒤 f/u', '다음주 화 xr f/u'], ['2026-12-08']],
    [['수술 2주뒤 f/u'], ['2026-12-15']],
    [['수술 한달뒤 f/u'], ['미정']],
    [['s/p ACLR 1달뒤 f/u'], ['미정']],
  ])('AC-14801.5 지난 일 말이 든 줄: %j → %j', (lines, want) => {
    expect(dates(of(...lines))).toEqual(want)
  })

  it.each(['f/u', 'fu', '다음주 재내원', '3주간격 주사', '2wks f/u', '2wks later', '2주 후 재내원', '세달뒤 xr', '매주 주사', '주1회 주사', '다음 번 주사', '예약함'])(
    'AC-14801.6 다시 오라는 말은 있는데 날짜를 못 읽으면 날짜 미정이다: %s',
    (line) => {
      expect(of('무릎 통증', line)).toEqual([{ dateStr: '미정', sortDate: null, kind: '예정', evidence: line }])
    },
  )

  it.each(['PT', '진단서', '3주전부터 통증', '2주 후부터 통증', 'full ROM', '아라간 3차', 'L-spine MBB', ''])(
    'AC-14801.6 다시 오라는 말이 없으면 지시가 없다: %s',
    (line) => {
      expect(of(line)).toEqual([])
    },
  )
})

describe('REQ-14802 남은 예정 잇기', () => {
  it.each(['PT', 'pt', '견인 PT', '견인PT', 'P.T', '도수치료 2회', '물리 치료', '물치', '충격파', 'ESWT 3회', 'PT + 재활'])(
    "AC-14802.1 '2주뒤 주사' 뒤에 '%s'만 받고 가도 예정이 남는다",
    (note) => {
      expect(open(['2026-12-01', '무릎 통증', '2주뒤 주사'], ['2026-12-03', note])).toEqual([['V1', '2026-12-15']])
    },
  )

  it('AC-14802.1 여러 번 받아도, 같은 날 받아도 남는다', () => {
    expect(open(['2026-12-01', '2주뒤 주사'], ['2026-12-01', 'PT'], ['2026-12-03', 'PT'], ['2026-12-07', '견인', 'PT'])).toEqual([['V1', '2026-12-15']])
  })

  it.each([
    ['2주뒤 아프면 재내원', '2026-12-15'],
    ['추후 재내원', '미정'],
    ['12월 중순 f/u', '12월 중'],
  ])('AC-14802.1 조건부 · 날짜 미정도 남는다: %s', (order, want) => {
    expect(open(['2026-12-01', order], ['2026-12-03', 'PT'])).toEqual([['V1', want]])
  })

  it.each(['2026-12-15', '2026-12-16'])('AC-14802.2 예정일이거나 지난 %s에 오면 끝난 예정이다', (day) => {
    expect(open(['2026-12-01', '2주뒤 주사'], [day, 'PT'])).toEqual([])
    expect(open(['2026-12-01', '2주뒤 주사'], [day, 'TPI'])).toEqual([])
  })

  it('AC-14802.3 첫 예정에 오고 새 날짜가 없으면 둘째 예정이 남는다', () => {
    expect(open(['2026-12-01', '내일 드레싱', '2주뒤 s/o'], ['2026-12-02', 'dressing'])).toEqual([['V1', '2026-12-15']])
    expect(open(['2026-12-01', '내일 드레싱', '2주뒤 s/o'], ['2026-12-02', 'dressing'], ['2026-12-15', 's/o'])).toEqual([['V3', '미정']])
  })

  it('AC-14802.3 첫 예정에 와서 더 이른 새 예정을 적으면 둘 다 남는다', () => {
    expect(open(['2026-12-01', '내일 드레싱', '2주뒤 s/o'], ['2026-12-02', '모레 드레싱'])).toEqual([
      ['V2', '2026-12-04'],
      ['V1', '2026-12-15'],
    ])
    expect(open(['2026-12-01', '내일 드레싱', '2주뒤 s/o'], ['2026-12-02', '3주뒤 s/o'])).toEqual([['V2', '2026-12-23']])
  })

  it.each([['TPI'], ['2차 PT'], ['콘쥬란 PT'], ['프롤로 PT'], ['캐스트 제거 PT'], ['PT 종결'], ['진단서'], ['dressing'], ['PT', '가'.repeat(19)], []] as string[][])(
    'AC-14802.4 먼저 왔는데 물리치료만이 아니면 날짜 미정이 된다: %s',
    (...lines) => {
      const visits = visitsOf(['2026-12-01', '1주뒤 2차주사'], ['2026-12-05', ...lines])
      const [left, ...rest] = openOrders(visits).get('900001')!
      expect(rest).toEqual([])
      expect(left.visit.visitNo).toBe('V2')
      expect(left.next).toEqual({ dateStr: '미정', sortDate: null, kind: '예정', evidence: '1주뒤 2차주사 → 12-08 예정 · 12-05에 먼저 오심' })
    },
  )

  it('AC-14802.4 예정 전에 여러 번 다녀가도 사라지지 않고, 예정일에 오면 끝난다', () => {
    const early: Visit[] = [['2026-12-01', '2주뒤 주사'], ['2026-12-05', 'TPI'], ['2026-12-08', '진단서'], ['2026-12-10', 'f/u']]
    expect(open(...early)).toEqual([['V2', '미정']])
    expect(openOrders(visitsOf(...early)).get('900001')![0].next.evidence).toBe('2주뒤 주사 → 12-15 예정 · 12-05에 먼저 오심')
    expect(open(...early, ['2026-12-15', 'TPI'])).toEqual([])
  })

  it('AC-14802.4 예정이 둘이면 먼저 온 날 때문에 가까운 것만 날짜 미정이 되고 먼 것은 남는다', () => {
    expect(open(['2026-12-01', '2주뒤 주사', '4주뒤 f/u'], ['2026-12-12', 'TPI'])).toEqual([
      ['V1', '2026-12-29'],
      ['V2', '미정'],
    ])
  })

  it('AC-14802.4 날짜 미정이 된 뒤 물리치료만 받아도 남고, 새 지시를 적으면 새 지시만 본다', () => {
    const early: Visit[] = [['2026-12-01', '2주뒤 주사'], ['2026-12-05', 'TPI']]
    expect(open(...early, ['2026-12-07', 'PT'])).toEqual([['V2', '미정']])
    expect(open(...early, ['2026-12-07', '1주뒤 f/u'])).toEqual([['V3', '2026-12-14']])
  })

  it('AC-14802.5 치료 예약은 3일 안에 먼저 치료를 받았으면 날짜 미정, 그보다 앞이면 그대로다', () => {
    expect(open(['2026-12-01', '1주뒤 충격파'], ['2026-12-07', '충격파 2회'])).toEqual([['V2', '미정']])
    expect(open(['2026-12-01', '2주뒤 ESWT f/u'], ['2026-12-13', 'ESWT 2회'])).toEqual([['V2', '미정']])
    expect(open(['2026-12-01', '1주뒤 충격파'], ['2026-12-03', 'PT'])).toEqual([['V1', '2026-12-08']])
    expect(open(['2026-12-01', '1주뒤 주사'], ['2026-12-07', 'PT'])).toEqual([['V1', '2026-12-08']])
  })

  it('AC-14802.6 다시 진료해 새 지시를 적으면 새 지시만 본다', () => {
    expect(open(['2026-12-01', '2주뒤 주사'], ['2026-12-05', '3주뒤 f/u'])).toEqual([['V2', '2026-12-26']])
    expect(open(['2026-12-01', '2주뒤 주사'], ['2026-12-05', '2주뒤 아프면 재내원'])).toEqual([['V2', '2026-12-19']])
    expect(open(['2026-12-01', '2주뒤 주사'], ['2026-12-05', '추후 재내원'])).toEqual([['V2', '미정']])
  })

  it('AC-14802.6 새 지시가 치료 예약뿐이면 앞의 주사 예정도 남는다', () => {
    expect(open(['2026-12-01', '2주뒤 주사'], ['2026-12-03', 'PT', '1주뒤 PT'])).toEqual([
      ['V2', '2026-12-10'],
      ['V1', '2026-12-15'],
    ])
    expect(open(['2026-12-01', '2주뒤 주사'], ['2026-12-03', '1주뒤 PT'], ['2026-12-10', 'PT'])).toEqual([['V1', '2026-12-15']])
  })

  it('AC-14802.6 환자가 여럿이면 서로 섞이지 않는다', () => {
    const { visits } = prepareSchedule([
      ['내원번호', '차트번호', '환자명', '증상', '기록날짜'],
      ['V1', '900001', '가상환자01', '2주뒤 주사', '2026-12-01'],
      ['V2', '900002', '가상환자02', 'PT', '2026-12-03'],
      ['V3', 'constructor', '가상환자03', '1주뒤 f/u', '2026-12-04'],
    ])
    const all = openOrders(visits)
    expect([...all].map(([chart, orders]) => [chart, orders.length])).toEqual([['900001', 1], ['900002', 0], ['constructor', 1]])
  })
})
