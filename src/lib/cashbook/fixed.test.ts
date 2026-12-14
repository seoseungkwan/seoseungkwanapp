import { describe, expect, it } from 'vitest'
import type { CashFixed } from '@/types/cashbook'
import { activeFixed, editFixed, endFixed, fixedAmount, newFixed, payDate, payDayText, stepAt, type FixedEdit } from './fixed'

// 달마다 나가는 돈 셈 (spec cashbook REQ-13504, design.md 5절)

const rent = (more: Partial<CashFixed> = {}): CashFixed => ({
  id: 'f1',
  name: '월세',
  payDay: 31,
  memo: '',
  until: null,
  steps: [
    { from: '2026-06', amount: 14_000_000 },
    { from: '2026-10', amount: 15_000_000 },
  ],
  ...more,
})
const edit = (more: Partial<FixedEdit>): FixedEdit => ({ name: '월세', payDay: 31, memo: '', from: '2026-10', amount: 15_000_000, ...more })

describe('어느 달 금액', () => {
  it('AC-13504.1: 그 달 이전 마지막 단계의 금액이고 처음 단계 전 달에는 없다', () => {
    expect(fixedAmount(rent(), '2026-05')).toBeNull()
    expect(fixedAmount(rent(), '2026-06')).toBe(14_000_000)
    expect(fixedAmount(rent(), '2026-09')).toBe(14_000_000)
    expect(fixedAmount(rent(), '2026-10')).toBe(15_000_000)
    expect(fixedAmount(rent(), '2027-03')).toBe(15_000_000)
    expect(stepAt(rent(), '2026-11')).toEqual({ from: '2026-10', amount: 15_000_000 })
    expect(stepAt(rent(), '2026-05')).toBeNull()
  })

  it('AC-13504.1: 끝난 달까지는 있고 그 뒤에는 없다', () => {
    const ended = rent({ until: '2026-11' })
    expect(fixedAmount(ended, '2026-11')).toBe(15_000_000)
    expect(fixedAmount(ended, '2026-12')).toBeNull()
  })
})

describe('나가는 날', () => {
  it('AC-13504.2: 말일이거나 그 달에 없는 날이면 그 달 마지막 날이다', () => {
    expect(payDate(31, '2026-11')).toBe('2026-11-30')
    expect(payDate(31, '2026-12')).toBe('2026-12-31')
    expect(payDate(30, '2026-02')).toBe('2026-02-28')
    expect(payDate(29, '2028-02')).toBe('2028-02-29')
    expect(payDate(5, '2026-11')).toBe('2026-11-05')
    expect(payDayText(31)).toBe('말일')
    expect(payDayText(25)).toBe('25일')
  })
})

describe('고치기', () => {
  it("AC-13504.3: '언제부터'를 그대로 두면 그 단계의 금액만 바뀐다", () => {
    const before = rent()
    const after = editFixed(before, '2026-10', edit({ amount: 16_000_000 }))
    expect(after.steps).toEqual([
      { from: '2026-06', amount: 14_000_000 },
      { from: '2026-10', amount: 16_000_000 },
    ])
    expect(after.id).toBe('f1')
    expect(before).toEqual(rent()) // 받은 값은 그대로
    // 앞 단계를 그대로 고치면 뒤 단계는 남는다
    expect(editFixed(rent(), '2026-06', edit({ from: '2026-06', amount: 13_000_000 })).steps).toEqual([
      { from: '2026-06', amount: 13_000_000 },
      { from: '2026-10', amount: 15_000_000 },
    ])
  })

  it('AC-13504.3: 더 뒤 달을 고르면 앞 금액은 남고 그 달부터 새 금액이다', () => {
    const after = editFixed(rent(), '2026-10', edit({ from: '2026-12', amount: 17_000_000 }))
    expect(after.steps).toEqual([
      { from: '2026-06', amount: 14_000_000 },
      { from: '2026-10', amount: 15_000_000 },
      { from: '2026-12', amount: 17_000_000 },
    ])
    expect(fixedAmount(after, '2026-11')).toBe(15_000_000)
    expect(fixedAmount(after, '2026-12')).toBe(17_000_000)
    // 같은 달 단계가 이미 있으면 바꾼다
    expect(editFixed(rent(), '2026-06', edit({ from: '2026-10', amount: 18_000_000 })).steps).toEqual([
      { from: '2026-06', amount: 14_000_000 },
      { from: '2026-10', amount: 18_000_000 },
    ])
  })

  it('AC-13504.3: 더 앞 달을 고르면 그 달부터 새 금액이고 사이 단계는 없어진다', () => {
    const many = rent({
      steps: [
        { from: '2026-05', amount: 10 },
        { from: '2026-07', amount: 20 },
        { from: '2026-09', amount: 30 },
        { from: '2026-11', amount: 40 },
        { from: '2027-01', amount: 50 },
      ],
    })
    expect(editFixed(many, '2026-11', edit({ from: '2026-06', amount: 60 })).steps).toEqual([
      { from: '2026-05', amount: 10 },
      { from: '2026-06', amount: 60 },
      { from: '2027-01', amount: 50 },
    ])
    expect(editFixed(many, '2026-11', edit({ from: '2026-04', amount: 60 })).steps).toEqual([
      { from: '2026-04', amount: 60 },
      { from: '2027-01', amount: 50 },
    ])
  })

  it('AC-13504.3: 이웃 단계 금액이 같아지면 하나로 합친다', () => {
    expect(editFixed(rent(), '2026-10', edit({ amount: 14_000_000 })).steps).toEqual([{ from: '2026-06', amount: 14_000_000 }])
    expect(editFixed(rent(), '2026-10', edit({ from: '2026-12', amount: 15_000_000 })).steps).toEqual(rent().steps)
  })

  it('AC-13504.5: 이름 · 나가는 날 · 메모만 고치면 단계는 그대로다', () => {
    const after = editFixed(rent(), '2026-10', edit({ name: '건물 월세', payDay: 25, memo: '관리비 포함' }))
    expect(after).toEqual({ ...rent(), name: '건물 월세', payDay: 25, memo: '관리비 포함' })
  })

  it('AC-13504.3: 새 항목은 고른 달부터 시작하는 단계 하나다', () => {
    expect(newFixed(edit({ name: '정수기', payDay: 15, memo: '', from: '2026-12', amount: 88_000 }))).toEqual({
      name: '정수기',
      payDay: 15,
      memo: '',
      until: null,
      steps: [{ from: '2026-12', amount: 88_000 }],
    })
  })
})

describe('지우기와 표', () => {
  it('AC-13504.4: 지우면 지난달까지는 남고 이번 달부터 없다', () => {
    const result = endFixed(rent(), '2026-12')
    expect(result).toEqual({ fixed: { ...rent(), until: '2026-11' } })
    if (result === 'delete') throw new Error('지워지면 안 된다')
    expect(fixedAmount(result.fixed, '2026-11')).toBe(15_000_000)
    expect(fixedAmount(result.fixed, '2026-12')).toBeNull()
    // 해를 넘어도 지난달이다
    expect(endFixed(rent(), '2027-01')).toEqual({ fixed: { ...rent(), until: '2026-12' } })
  })

  it('AC-13504.4: 아직 지난달까지 들어간 적이 없으면 줄이 없어진다', () => {
    expect(endFixed(rent({ steps: [{ from: '2026-12', amount: 1 }] }), '2026-12')).toBe('delete')
    expect(endFixed(rent({ steps: [{ from: '2027-02', amount: 1 }] }), '2026-12')).toBe('delete')
    expect(endFixed(rent({ steps: [{ from: '2026-11', amount: 1 }] }), '2026-12')).not.toBe('delete')
  })

  it('AC-13504.4: 이미 더 앞에서 끝난 항목은 끝난 달이 늘어나지 않는다', () => {
    expect(endFixed(rent({ until: '2026-08' }), '2026-12')).toEqual({ fixed: rent({ until: '2026-08' }) })
  })

  it('AC-13504.1: 표에는 끝나지 않은 항목만, 지금 단계(아직이면 처음 단계)와 다음 단계를 준다', () => {
    const now = rent()
    const ended = rent({ id: 'f2', until: '2026-08' })
    const future = rent({ id: 'f3', steps: [{ from: '2027-01', amount: 7 }, { from: '2027-03', amount: 8 }] })
    expect(activeFixed([now, ended, future], '2026-09')).toEqual([
      { fixed: now, step: now.steps[0], next: now.steps[1] },
      { fixed: future, step: future.steps[0], next: future.steps[1] },
    ])
    expect(activeFixed([now], '2026-11')).toEqual([{ fixed: now, step: now.steps[1], next: null }])
    expect(activeFixed([ended], '2026-08')).toHaveLength(1) // 끝나는 달까지는 보인다
  })
})
