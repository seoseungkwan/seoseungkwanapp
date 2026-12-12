import { describe, expect, it } from 'vitest'
import { countedValues, endsOf, median, sortHospitals, toneOf } from './math'
import type { Cell, CompareHospital } from './types'

// 의원 비교 가운데값 · 높음/낮음 · 줄 세우기(spec compare-all design.md §9). 의원 이름과 숫자는 지어낸 것이다
const num = (value: number, text = `${Math.trunc(value)}명`, late = false): Cell => ({ kind: 'num', value, text, small: null, title: null, late })
const late = (value: number, text?: string): Cell => num(value, text, true)
const NONE: Cell = { kind: 'none', why: '저장 안 됨', long: '' }
const TEXT: Cell = { kind: 'text', big: '도수치료', small: null, title: null, late: false }

const hospital = (name: string, own = false): CompareHospital => ({ id: `h-${name}`, name, own, region: '부산' })
const list = (cells: Record<string, Cell>) => Object.entries(cells).map(([name, cell]) => ({ hospital: hospital(name), cell }))
const names = (rows: { hospital: CompareHospital }[]) => rows.map((row) => row.hospital.name)

describe('AC-12512.1 가운데값', () => {
  it('AC-12512.1: 홀수면 차례로 세운 한가운데, 짝수면 가운데 둘의 평균이다', () => {
    expect(median([30, 10, 20])).toBe(20)
    expect(median([40, 10, 30, 20])).toBe(25)
    expect(median([7, 7])).toBe(7)
  })

  it('AC-12512.1: 글자가 아니라 숫자 차례로 세운다(9 < 10 < 100, 빼기 값도)', () => {
    expect(median([100, 9, 10])).toBe(10)
    expect(median([-5, 3, -20])).toBe(-5)
  })

  it('AC-12512.1: 버리기 전 값으로 셈한다', () => {
    expect(median([12.34, 12.38])).toBeCloseTo(12.36, 10)
  })

  it('AC-12512.1: 하나뿐이거나 없으면 null이다(화면 –)', () => {
    expect(median([5])).toBeNull()
    expect(median([])).toBeNull()
  })

  it('AC-12512.1: 받은 목록을 바꾸지 않는다', () => {
    const values = [3, 1, 2]
    median(values)
    expect(values).toEqual([3, 1, 2])
  })
})

describe('AC-12512.5 견주는 값: 흐린 칸은 없는 것으로 친다', () => {
  it('AC-12512.5: 늦지 않은 숫자 칸의 값만 뽑는다(글 · 빈칸 · 펼쳐 보기 · 읽는 중 · 못 읽음 · 흐린 숫자는 뺀다)', () => {
    expect(countedValues([num(1), late(99), TEXT, NONE, { kind: 'open' }, { kind: 'wait' }, { kind: 'failed' }, num(2)])).toEqual([1, 2])
  })

  it('AC-12512.5: 다섯 가운데 흐린 값이 가장 크면 가운데값은 나머지 넷으로, 높음은 나머지 넷 가운데 가장 큰 곳에 붙는다', () => {
    const cells = [num(10), num(20), late(999), num(30), num(40)]
    expect(median(countedValues(cells))).toBe(25)
    expect(endsOf(cells)).toEqual(['low', null, null, null, 'high'])
  })

  it('AC-12512.5: 흐린 값이 가장 작아도 낮음은 흐리지 않은 곳에 붙는다', () => {
    expect(endsOf([late(1), num(10), num(20)])).toEqual([null, 'low', 'high'])
  })

  it('AC-12512.5: 흐린 값의 글이 가장 높은 글과 같아도 견주지 않으니 높음은 그대로 붙는다', () => {
    expect(endsOf([num(10), num(40), late(40)])).toEqual(['low', 'high', null])
  })

  it('AC-12512.5: 흐리지 않은 숫자가 하나뿐이면 가운데값도 표시도 없다', () => {
    const cells = [num(10), late(20), late(30), NONE]
    expect(median(countedValues(cells))).toBeNull()
    expect(endsOf(cells)).toEqual([null, null, null, null])
  })
})

describe('AC-12512.2 높음 · 낮음', () => {
  it('AC-12512.2: 가장 높은 글과 낮은 글이 하나씩일 때 붙는다(자리마다, 숫자 아닌 칸은 null)', () => {
    expect(endsOf([num(3), NONE, num(1), TEXT, num(2)])).toEqual(['high', null, 'low', null, null])
  })

  it('AC-12512.2: 값이 조금 달라도 화면 글자가 모두 같으면 아무 표시도 없다', () => {
    expect(endsOf([num(12.31, '12.3%'), num(12.34, '12.3%')])).toEqual([null, null])
  })

  it('AC-12512.2: 가장 높은 글이 둘이면 높음은 없고 낮음만 붙는다', () => {
    expect(endsOf([num(40.02, '40.0%'), num(40.07, '40.0%'), num(10, '10.0%')])).toEqual([null, null, 'low'])
  })

  it('AC-12512.2: 가장 낮은 글이 둘이면 높음만 붙는다', () => {
    expect(endsOf([num(40, '40.0%'), num(10.01, '10.0%'), num(10.04, '10.0%')])).toEqual(['high', null, null])
  })

  it('AC-12512.2: 값이 하나뿐이거나 없으면 표시가 없다', () => {
    expect(endsOf([num(1), NONE])).toEqual([null, null])
    expect(endsOf([])).toEqual([])
  })

  it('AC-12512.2: 빼기 값이 있으면 가장 작은 쪽이 낮음이다', () => {
    expect(endsOf([num(-3, '−3만 원'), num(0, '0만 원'), num(5, '+5만 원')])).toEqual(['low', null, 'high'])
  })

  it('AC-12512.2: 색은 높을수록 좋으면 높음이 좋은 쪽, 낮을수록 좋으면 낮음이 좋은 쪽, 중립이면 회색이다', () => {
    expect([toneOf('high', 1), toneOf('low', 1)]).toEqual(['good', 'bad'])
    expect([toneOf('high', -1), toneOf('low', -1)]).toEqual(['bad', 'good'])
    expect([toneOf('high', 0), toneOf('low', 0)]).toEqual(['flat', 'flat'])
  })
})

describe('AC-12512.4 줄 세우기', () => {
  it('AC-12512.4: 높은 차례 · 낮은 차례로 서고 숫자 없는 의원은 늘 뒤에 이름 차례로 선다', () => {
    const rows = list({ 하늘의원: NONE, 바다의원: num(10), 가람의원: { kind: 'failed' }, 노을의원: num(30), 나무의원: { kind: 'wait' }, 다솔의원: num(20) })
    expect(names(sortHospitals(rows, 'desc'))).toEqual(['노을의원', '다솔의원', '바다의원', '가람의원', '나무의원', '하늘의원'])
    expect(names(sortHospitals(rows, 'asc'))).toEqual(['바다의원', '다솔의원', '노을의원', '가람의원', '나무의원', '하늘의원'])
  })

  it('AC-12512.4: 같은 값은 높은 차례든 낮은 차례든 이름 차례다', () => {
    const rows = list({ 하늘의원: num(10), 가람의원: num(10), 노을의원: num(5) })
    expect(names(sortHospitals(rows, 'desc'))).toEqual(['가람의원', '하늘의원', '노을의원'])
    expect(names(sortHospitals(rows, 'asc'))).toEqual(['노을의원', '가람의원', '하늘의원'])
  })

  it('AC-12512.4: 내 의원도 숫자 차례를 따르고, 받은 목록과 줄의 다른 칸은 그대로다', () => {
    const mine = { hospital: hospital('마루의원', true), cell: num(1), extra: 'x' }
    const other = { hospital: hospital('가람의원'), cell: num(2), extra: 'y' }
    const rows = [mine, other]
    const sorted = sortHospitals(rows, 'desc')
    expect(sorted).toEqual([other, mine])
    expect(sorted[0]).toBe(other)
    expect(rows).toEqual([mine, other])
  })

  it('AC-12512.5: 흐린 의원은 두 차례 모두 숫자 있는 의원 뒤 · 빈칸 의원 앞에 이름 차례로 선다', () => {
    const rows = list({ 하늘의원: late(999), 바다의원: num(10), 가람의원: NONE, 노을의원: num(30), 나무의원: late(1) })
    expect(names(sortHospitals(rows, 'desc'))).toEqual(['노을의원', '바다의원', '나무의원', '하늘의원', '가람의원'])
    expect(names(sortHospitals(rows, 'asc'))).toEqual(['바다의원', '노을의원', '나무의원', '하늘의원', '가람의원'])
  })
})
