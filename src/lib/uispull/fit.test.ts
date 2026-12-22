import { describe, expect, it } from 'vitest'
import type { PaidRow, PersonRow } from '@/types/uisMerge'
import { fitPaid, fitPeople } from './fit'

// 하루짜리 아래쪽 표 맞추기(specs/uis-helper AC-18108.5). 환자 글자는 모두 지어낸 것이다

const person = (chart: string, isNew = false): PersonRow => ({ chart, day: '2026-12-01', birth: null, sex: null, area: null, insurance: null, room: null, isNew })
const paid = (chart: string, total: number, insurance = '건강보험'): PaidRow => ({
  chart, day: '2026-12-01', insurance, total, covered: total, insurer: 0, copay: total, noncovered: 0, paid: total, cash: total, card: 0, cashReceipt: null,
})
const charts = (rows: readonly { chart: string }[] | null) => rows?.map((r) => r.chart).sort() ?? null

describe('AC-18108.5 환자 목록 맞추기', () => {
  const want = { patients: 3, newPatients: 1 }
  const [a, b, c, d] = [person('1', true), person('2'), person('3'), person('4')]

  it('AC-18108.5 처음 받은 표가 위쪽 인원 · 신규와 맞으면 그대로', () => {
    expect(fitPeople([[a, b, c]], want)).toEqual([a, b, c])
  })

  it('AC-18108.5 인원만 맞고 신규가 다르면 맞지 않은 것이다', () => {
    expect(fitPeople([[b, c, d]], want)).toBeNull()
  })

  it('AC-18108.5 위 줄을 눌러 받은 것 가운데 맞는 하나', () => {
    expect(charts(fitPeople([[a], [b, c], [a, b, c]], want))).toEqual(['1', '2', '3'])
  })

  it('AC-18108.5 겹치지 않는 줄들의 합이 맞으면 그 합', () => {
    expect(charts(fitPeople([[a], [b, c]], want))).toEqual(['1', '2', '3'])
    expect(charts(fitPeople([[a], [a], [b], [], [c]], want))).toEqual(['1', '2', '3'])
  })

  it('AC-18108.5 같은 환자가 겹친 줄들은 더하지 않는다', () => {
    expect(fitPeople([[a, b], [b]], want)).toBeNull()
    expect(fitPeople([[a, b], [b, c]], want)).toBeNull()
  })

  it('AC-18108.5 맞는 합이 둘이면 정하지 않는다(짐작하지 않음)', () => {
    expect(fitPeople([[a, b], [c], [d]], want)).toBeNull()
  })

  it('AC-18108.5 아무것도 안 맞거나 받은 것이 없으면 못 받음(0명으로 채우지 않음)', () => {
    expect(fitPeople([], want)).toBeNull()
    expect(fitPeople([[]], want)).toBeNull()
    expect(fitPeople([[a]], want)).toBeNull()
  })

  it('AC-18108.5 한 표 안에 같은 차트번호가 두 번이면 맞지 않은 것이다', () => {
    expect(fitPeople([[a, b, b]], want)).toBeNull()
  })
})

describe('AC-18108.5 환자별 수납 맞추기', () => {
  it('AC-18108.5 총진료비 합이 위쪽 합계와 맞으면 그대로', () => {
    expect(charts(fitPaid([[paid('1', 10_000), paid('2', 20_000)]], 30_000))).toEqual(['1', '2'])
  })

  it('AC-18108.5 원 미만을 버린 차이는 줄 수만큼만 봐 준다', () => {
    const rows = [paid('1', 10_000), paid('2', 20_000)]
    expect(fitPaid([rows], 30_002)).not.toBeNull()
    expect(fitPaid([rows], 30_003)).toBeNull()
  })

  it('AC-18108.5 보험마다 눌러 받은 줄들의 합이 맞으면 그 합, 같은 차트 · 날은 한 줄로 더한다', () => {
    const rows = fitPaid([[paid('1', 10_000), paid('2', 5_000)], [paid('1', 15_000, '자동차보험')]], 30_000)
    expect(rows).toHaveLength(2)
    expect(rows?.find((r) => r.chart === '1')).toMatchObject({ total: 25_000, copay: 25_000, insurance: '건강보험' })
  })

  it('AC-18108.5 맞는 것이 없거나 견줄 합계를 모르면 못 받음', () => {
    expect(fitPaid([[paid('1', 10_000)]], 30_000)).toBeNull()
    expect(fitPaid([[paid('1', 10_000)]], null)).toBeNull()
    expect(fitPaid([[]], 0)).toBeNull()
  })
})
