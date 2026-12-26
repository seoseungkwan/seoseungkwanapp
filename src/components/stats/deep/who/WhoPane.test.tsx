// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toDeepDays } from '@/lib/revenue/deep/days'
import { madeYears } from '@/lib/revenue/deep/fixture'
import { makeWho, type SavedSections } from '@/lib/revenue/deep/who/book'
import { DOC_A, DOC_B, madeMonths } from '@/lib/revenue/deep/who/fixture'
import { WhoPane, type WhoPaneProps } from './WhoPane'

// 깊이 보기 [환자] 화면(specs/stats-deep-who TASK-2): 칸 여섯 · 글 · 복사. 이름과 숫자는 모두 지어낸 값이다

const END = '2026-12-24'
const YEARS = madeYears()
const SAVED = madeMonths(YEARS)
const TITLES = ['원장님께 보고할 내용', '늘고 준 나이대', '환자 한 분', '나이대 성적표', '요일 · 시간 성적표', '원장님 성적표']
const copied: string[] = []
const bookOf = (saved: readonly SavedSections[] = SAVED) => makeWho(toDeepDays(YEARS, []), END, saved)
const mixOf = (month: string) => SAVED.find((one) => one.month === month)!.sections!.mix
const comma = (n: number) => `${n}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')

function draw(over: Partial<WhoPaneProps['who']> = {}) {
  const onToast = vi.fn()
  const retry = vi.fn()
  render(<WhoPane who={{ state: 'ready', book: bookOf(), retry, ...over }} hospitalName="가짜정형외과" onToast={onToast} />)
  return { onToast, retry }
}
const card = (name: string) => within(screen.getByRole('region', { name }))
const rowOf = (name: string, title: string) => card(title).getByRole('row', { name: (label) => label.startsWith(name) })
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((one) => one.textContent)
const press = (title: string, name: string) => fireEvent.click(card(title).getByRole('button', { name }))

beforeEach(() => {
  copied.length = 0
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => void copied.push(text) } })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AC-21201.3 읽는 중 · 실패 · 없음', () => {
  it('AC-21201.3 저마다 정해 둔 글을 보인다', () => {
    draw({ state: 'reading', book: null })
    expect(screen.getByRole('status').textContent).toBe('읽는 중이에요')
    cleanup()
    const { retry } = draw({ state: 'failed', book: null })
    expect(screen.getByRole('alert').textContent).toContain('E-STATS-READ-FAILED')
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(retry).toHaveBeenCalledTimes(1)
    cleanup()
    for (const book of [null, bookOf([])]) {
      draw({ book })
      expect(screen.getByText('아직 볼 수 있는 달이 없어요. 비트 PC에서 통계를 불러오면 보여요')).toBeTruthy()
      expect(screen.queryAllByRole('region')).toEqual([])
      cleanup()
    }
  })
})

describe('REQ-21202 달', () => {
  it('AC-21202.1 칸은 여섯이고, 이번 달은 끝나면 보인다고 적는다', () => {
    draw()
    expect(screen.getAllByRole('region').map((one) => document.getElementById(one.getAttribute('aria-labelledby')!)!.textContent)).toEqual(TITLES)
    expect(screen.getByText('끝난 달만 담았어요. 12월은 끝나면 보여요.')).toBeTruthy()
    expect(screen.queryByText(/다시 불러오면/)).toBeNull()
  })

  it('AC-21202.3 쓸 수 없는 달은 –와 꼬리표이고, 어떻게 하면 되는지 맨 위에 적는다', () => {
    const saved = SAVED.filter(({ month }) => month !== '2026-09').map((one) => (one.month === '2026-08' ? { ...one, sections: { ...one.sections!, partial: true } } : one))
    draw({ book: bookOf(saved) })
    expect(screen.getByText('비어 있는 달 2개는 통계에서 그 달을 다시 불러오면 보여요. 그래도 비어 있으면 위 [비트와 맞춰 보기]에서 그 달을 맞춰 주세요.')).toBeTruthy()
    expect(within(rowOf('2026년 9월', '환자 한 분')).getByText('저장 안 됨')).toBeTruthy()
    expect(within(rowOf('2026년 8월', '환자 한 분')).getByText('다시 불러올 달')).toBeTruthy()
    expect(cells(rowOf('2026년 9월', '환자 한 분'))).toEqual(['–', '–', '–', '–', '–'])
    expect(cells(rowOf('40대', '나이대 성적표'))[2]).toBe('–')
    expect(card('나이대 성적표').getByText('저장 안 됨')).toBeTruthy()
  })
})

describe('AC-21202.3 까닭에 맞는 안내', () => {
  it('AC-21202.3 저장만 안 된 달이면 맞춰 보라는 말은 없다', () => {
    draw({ book: bookOf(SAVED.filter(({ month }) => month !== '2026-09')) })
    expect(screen.getByText('비어 있는 달 1개는 통계에서 그 달을 다시 불러오면 보여요.')).toBeTruthy()
  })

  it('AC-21208.1 마지막으로 끝난 달을 쓸 수 없으면 보고할 내용에 그 달을 말한다', () => {
    draw({ book: bookOf(SAVED.filter(({ month }) => month !== '2026-11')) })
    expect(card('원장님께 보고할 내용').getByText('11월 숫자가 비어 있어 아직 보고할 내용이 없어요')).toBeTruthy()
    expect(card('원장님께 보고할 내용').queryByRole('button')).toBeNull()
  })
})

describe('REQ-21203 환자 한 분', () => {
  it('AC-21203.1 · AC-21203.2 새 달부터 13줄이고 최고 · 최저가 하나씩 붙는다', () => {
    draw()
    const rows = card('환자 한 분').getAllByRole('row').slice(1)
    expect(rows).toHaveLength(13)
    expect(rows[0]!.textContent).toContain('2026년 11월')
    expect(cells(rows[0]!)[0]).toContain(`${comma(mixOf('2026-11').people)}명`)
    expect(cells(rows[0]!)[2]).toMatch(/^\d\.\d\d번/)
    expect(card('환자 한 분').getAllByText('최고')).toHaveLength(3)
    expect(card('환자 한 분').getAllByText('최저')).toHaveLength(3)
  })

  it('AC-21208.2 [표 복사]를 누르면 표가 복사되고 알린다', async () => {
    const { onToast } = draw()
    await act(async () => press('환자 한 분', '표 복사'))
    expect(copied[0]!.split('\n')).toHaveLength(14)
    expect(copied[0]!.split('\n')[1]!.split('\t')[1]).toBe(String(mixOf('2026-11').people))
    expect(onToast).toHaveBeenCalledWith('표를 복사했어요. 엑셀에 붙여 넣으세요')
  })
})

describe('REQ-21204 늘고 준 나이대', () => {
  const title = '늘고 준 나이대'
  it('AC-21204.1 작년 같은 달로 시작하고, 달과 견줄 때를 바꾸면 숫자가 바뀐다', () => {
    draw()
    const [now, ago] = [mixOf('2026-11'), mixOf('2025-11')]
    const at = (mix: typeof now, name: string) => mix.age.find((one) => one.name === name)!.people
    expect(cells(rowOf('60대', title))[0]).toBe(`${at(ago, '60대')}명 → ${at(now, '60대')}명`)
    const diff = now.people - ago.people
    expect(cells(rowOf('모두', title)).at(-1)).toBe(`${diff > 0 ? '+' : '−'}${Math.abs(diff)}명`)
    press(title, '지난달')
    expect(cells(rowOf('60대', title))[0]).toBe(`${at(mixOf('2026-10'), '60대')}명 → ${at(now, '60대')}명`)
    fireEvent.change(card(title).getByRole('combobox', { name: '달' }), { target: { value: '2026-09' } })
    expect(cells(rowOf('60대', title))[0]).toBe(`${at(mixOf('2026-08'), '60대')}명 → ${at(mixOf('2026-09'), '60대')}명`)
  })

  it('AC-21208.2 견준 표도 [표 복사]로 복사되고, 견줄 수 없으면 단추가 없다', async () => {
    const { onToast } = draw()
    await act(async () => press(title, '표 복사'))
    expect(copied[0]!.split('\n')[0]).toBe('나이대\t2025-11 환자\t2026-11 환자\t2025-11 비율\t2026-11 비율\t차이')
    expect(onToast).toHaveBeenCalledWith('표를 복사했어요. 엑셀에 붙여 넣으세요')
    cleanup()
    draw({ book: bookOf(SAVED.filter(({ month }) => month !== '2025-11')) })
    expect(card(title).queryByRole('button', { name: '표 복사' })).toBeNull()
  })

  it('AC-21204.1 막대의 0 자리가 줄마다 같도록 숫자 칸 너비가 정해져 있다', () => {
    draw()
    const texts = card(title).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell').at(-1)!.querySelector(':scope > span > span:last-child')!)
    expect(texts.length).toBeGreaterThan(8)
    for (const one of texts) expect(one.className).toContain('min-w-16')
  })

  it('AC-21204.2 쓸 수 없는 달이면 그 달을 말한다', () => {
    draw({ book: bookOf(SAVED.filter(({ month }) => month !== '2025-11')) })
    expect(card(title).getByText('2025년 11월 숫자가 없어 견주지 않아요')).toBeTruthy()
    expect(card(title).queryByRole('table')).toBeNull()
  })
})

describe('REQ-21205 ~ REQ-21207 성적표', () => {
  it('AC-21205.1 · AC-21205.2 나이대: 명과 비율, 가장 많은 달은 최고로 읽힌다', () => {
    draw()
    const row = rowOf('60대', '나이대 성적표')
    expect(cells(row)).toHaveLength(13)
    expect(within(row).getAllByText('최고')).toHaveLength(1)
    expect(cells(rowOf('모두', '나이대 성적표'))[0]).toContain(comma(mixOf('2026-11').people))
    press('나이대 성적표', '비율')
    expect(cells(rowOf('60대', '나이대 성적표'))[0]).toMatch(/^\d+\.\d%/)
    expect(card('나이대 성적표').queryByRole('row', { name: /^모두/ })).toBeNull()
  })

  it('AC-21206.1 요일 하루 평균으로 시작하고 시간 · 접수 · 비율로 바뀐다', async () => {
    const title = '요일 · 시간 성적표'
    draw()
    expect(card(title).getAllByRole('row').slice(1).map((one) => within(one).getByRole('rowheader').textContent)).toEqual(['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '모두'])
    expect(cells(rowOf('월요일', title))[0]).toMatch(/^\d+\.\d/)
    press(title, '시간')
    press(title, '접수')
    const { hours } = SAVED.find(({ month }) => month === '2026-11')!.sections!
    expect(cells(rowOf('9시대', title))[0]).toContain(comma(hours.hours[1]!))
    expect(card(title).queryByRole('row', { name: /^20시대/ })).toBeNull()
    await act(async () => press(title, '표 복사'))
    expect(copied[0]!.split('\n')[0]!.split('\t')[0]).toBe('시간')
  })

  it('AC-21206.2 시각을 모르는 접수가 있으면 몇 건을 뺐는지 적는다', () => {
    const saved = SAVED.map((one) => (one.month === '2026-10' ? { ...one, sections: { ...one.sections!, hours: { ...one.sections!.hours, weekdays: one.sections!.hours.weekdays.map((n, i) => (i === 0 ? n - 3 : n)), unknown: 3 } } } : one))
    draw({ book: bookOf(saved) })
    expect(card('요일 · 시간 성적표').getByText(/접수 시각을 모르는 3건은 뺐어요/)).toBeTruthy()
  })

  it('AC-21207.1 원장님마다 한 줄이고 한 분만 진료한 달은 –이다', () => {
    const title = '원장님 성적표'
    draw()
    expect(cells(rowOf(DOC_A, title)).at(-1)).toBe('–')
    expect(cells(rowOf(DOC_B, title))[0]).toMatch(/^\d/)
    expect(card(title).getByText(/한 분만 진료한 달/)).toBeTruthy()
    expect(within(card(title).getByRole('group', { name: '원장님 숫자' })).getAllByRole('button').map((one) => one.textContent)).toEqual(['환자', '신환', '매출', '환자 한 분당 매출'])
    press(title, '매출')
    expect(cells(rowOf(DOC_A, title))[0]).toMatch(/만/)
    expect(within(rowOf(DOC_A, title)).getAllByRole('cell')[0]!.getAttribute('title')).toMatch(/^[\d,]+원$/)
  })

  it('AC-21207.2 두 분 이상 진료한 달이 없으면 언제 보이는지 말한다', () => {
    draw({ book: bookOf(SAVED.map((one) => ({ ...one, sections: { ...one.sections!, doctors: [] } }))) })
    expect(card('원장님 성적표').getByText('원장님 두 분 이상이 진료한 달이 있으면 보여요')).toBeTruthy()
    expect(card('원장님 성적표').queryByRole('button')).toBeNull()
  })

  it('AC-21207.2 두 분이 진료했지만 모두 옛 셈으로 저장된 달이면 다시 불러오라고 말한다', () => {
    draw({ book: bookOf(SAVED.map((one) => ({ ...one, savedAt: '2026-12-09T00:00:00+00:00' }))) })
    expect(card('원장님 성적표').getByText('2026년 12월 10일 전에 저장한 달은 통계에서 그 달을 다시 불러오면 보여요')).toBeTruthy()
  })

  it('AC-21202.4 원장님 매출 합이 그 달 매출과 다르면 매출만 –이다', () => {
    const title = '원장님 성적표'
    draw({ book: bookOf(SAVED.map((one) => (one.month === '2026-11' ? { ...one, sections: { ...one.sections!, doctors: one.sections!.doctors.map((doctor) => ({ ...doctor, amount: doctor.amount + 1 })) } } : one))) })
    expect(cells(rowOf(DOC_A, title))[0]).toMatch(/^\d/)
    press(title, '매출')
    expect(cells(rowOf(DOC_A, title)).slice(0, 2)).toEqual(['–', expect.stringMatching(/만$/)])
  })
})

describe('REQ-21208 보고할 내용', () => {
  it('AC-21208.2 [글 복사]는 병원 이름 · 끝난 달 끝 날과 문장을 줄로 복사한다', async () => {
    const { onToast } = draw()
    await act(async () => press('원장님께 보고할 내용', '글 복사'))
    const lines = copied[0]!.split('\n')
    expect(lines[0]).toBe('가짜정형외과 · 2026년 11월 30일까지')
    expect(lines[1]).toContain(`11월에 다녀간 환자는 ${comma(mixOf('2026-11').people)}명이에요.`)
    expect(onToast).toHaveBeenCalledWith('글을 복사했어요')
  })
})
