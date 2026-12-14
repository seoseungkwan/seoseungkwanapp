// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { eachDay, monthRange } from '@/lib/analytics/dates'
import { SAMPLE_TODAY, sampleCodes, sampleData } from '@/lib/cashbook/fixture'
import { nestedBoxes } from '@/testing/boxes'
import type { CareCodes, CashData } from '@/types/cashbook'
import { HomeView } from './HomeView'
import { StartView } from './StartView'

// 수입지출 한눈에 · 처음 열기(specs/cashbook AC-13508.2~13508.5, design.md §6 · §7, 시안 docs/mockups/cashbook ?s=home · dec · empty).
// 셈은 lib/cashbook 시험이 본다. 여기서는 셈한 값이 제자리에 맞는 글로 보이는지만 본다. 숫자 · 이름은 지어낸 값

afterEach(cleanup)

const NOV = '2026-11'
const DEC = '2026-12'
const READY: CareCodes = { state: 'ready', codes: sampleCodes(), reload: vi.fn() }

function open(month = NOV, more: Partial<CashData> = {}, codes: CareCodes = READY) {
  const onMonth = vi.fn()
  const onView = vi.fn()
  const view = render(<HomeView data={{ ...sampleData(), ...more }} month={month} today={SAMPLE_TODAY} codes={codes} onMonth={onMonth} onView={onView} />)
  return { ...view, onMonth, onView }
}

/** 눈에 보이는 글(화면 읽기 글은 뺀다) */
function seen(el: Element | null | undefined): string {
  const copy = el?.cloneNode(true) as Element
  copy.querySelectorAll('.sr-only').forEach((one) => one.remove())
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim()
}
const region = (name: string) => screen.getByRole('region', { name })
const rowsOf = (name: string) => [...region(name).querySelectorAll('tr')].map((tr) => [...tr.children].map(seen))
const kpis = (name = '11월 숫자') => [...region(name).querySelectorAll('[data-kpi]')].map((el) => [...el.children].map(seen))
const band = () => screen.queryByRole('note')
const bars = () => within(region('달마다 들어온 돈과 나간 돈')).getAllByRole('button')
const dots = () => within(region('재료비 비율')).queryAllByRole('button')
/** 그달 자료 한 가지를 뺀 것 */
function without(month: string, key: 'days' | 'receipts' | 'spends'): Partial<CashData> {
  const { days, receipts, spends } = sampleData()
  const keep = ({ day }: { day: string }) => !day.startsWith(month)
  if (key === 'days') return { days: days.filter(({ date }) => keep({ day: date })) }
  return key === 'receipts' ? { receipts: receipts.filter(keep) } : { spends: spends.filter(keep) }
}

describe('칸 넷 (AC-13508.2)', () => {
  it('AC-13508.2: 들어온 돈 · 나간 돈 · 남은 돈 · 재료비 비율과 앞 달과의 차이가 있다', () => {
    open()
    expect(kpis()).toEqual([
      ['들어온 돈', '2억 1,400만원', '▼ 11만원 10월보다'],
      ['나간 돈', '1억 6,010만원', '▲ 149만원 10월보다'],
      ['남은 돈', '5,389만원', '들어온 돈의 25.1% · ▼ 160만원 10월보다'],
      ['재료비 비율', '12.0%', '▲ 0.6%p 10월보다'],
    ])
    expect(band()).toBeNull()
  })

  it('AC-13508.2: 나간 돈 · 재료비 비율이 늘면 나쁨, 들어온 돈 · 남은 돈이 늘면 좋음이고 방향은 글로도 있다', () => {
    const tone = () => [...region('11월 숫자').querySelectorAll('[data-delta]')].map((el) => [el.className.includes('text-positive') ? '좋음' : '나쁨', el.querySelector('.sr-only')?.textContent])
    const first = open()
    expect(tone()).toEqual([['나쁨', '줄어듦'], ['나쁨', '늘어남'], ['나쁨', '줄어듦'], ['나쁨', '늘어남']]) // prettier-ignore
    first.unmount()
    // 11월 월세를 빼고 들어온 돈을 더한다
    const lines = [...sampleData().lines, { id: 'more', day: '2026-11-02', kind: 'in' as const, item: '임대 수입', memo: '', amount: 9_000_000 }]
    open(NOV, { lines, skips: [{ month: NOV, key: 'fix:rent' }, { month: NOV, key: 'inv:receipt-2026-11-05' }] })
    expect(tone()).toEqual([['좋음', '늘어남'], ['좋음', '줄어듦'], ['좋음', '늘어남'], ['좋음', '줄어듦']]) // prettier-ignore
  })

  it('AC-13508.2: 앞 달과 같으면 같다고 하고, 앞 달을 모르면 견주지 않는다', () => {
    const october = sampleData().lines.filter((l) => l.day.startsWith('2026-10'))
    const day = (date: string) => ({ date, total: 1_000_000, roughTotal: null, noncovered: null, copay: null, insurer: null })
    const one = (month: string) => ({ id: month, day: `${month}-05`, vendor: null, material: { amount: 120_000, lines: 1 }, office: { amount: 0, lines: 0 } })
    const pay = ['2026-10', NOV].map((month) => ({ month, cost: 300_000, count: 1 }))
    const days = ['2026-10', NOV].flatMap((m) => eachDay(monthRange(m)).map((date) => (date.endsWith('-30') ? day(date) : { ...day(date), total: 0 })))
    const same = { days, receipts: [one('2026-10'), one(NOV)], pay, spends: [], fixed: [], lines: [], skips: [] }
    const first = open(NOV, same)
    expect(kpis().map(([, , note]) => note)).toEqual(['10월과 같아요', '10월과 같아요', '들어온 돈의 58.0% · 10월과 같아요', '10월과 같아요'])
    first.unmount()
    open(NOV, { ...without('2026-10', 'days'), pay: pay.filter((p) => p.month === NOV), lines: october })
    const short = '10월 자료가 모자라 견주지 않았어요'
    expect(kpis().map(([, , note]) => note)).toEqual([short, short, expect.stringContaining(`· ${short}`), short])
  })

  it('AC-13508.2: 모르는 값은 0이 아니라 –이고 무엇을 적으면 보이는지 말한다', () => {
    open(NOV, { ...without(NOV, 'days'), pay: [], receipts: [], spends: [], fixed: [], lines: [] })
    expect(kpis()).toEqual([
      ['들어온 돈', '–', '매출이 들어오면 보여요'],
      ['나간 돈', '–', '아직 적은 돈이 없어요'],
      ['남은 돈', '–', '급여를 적으면 보여요'],
      ['재료비 비율', '–', '매출이 들어오면 보여요'],
    ])
  })
})

describe('어디에 썼나 · 들어온 돈 나눔 (AC-13508.2)', () => {
  it("AC-13508.2: '어디에 썼나' 표는 많이 쓴 차례로 금액 · 매출에서 · 앞 달보다를 보이고 합계가 있다", () => {
    open()
    const rows = rowsOf('어디에 썼나')
    expect(rows[0]).toEqual(['항목', '', '금액(원)', '매출에서', '10월보다'])
    expect(rows[1]).toEqual(['직원 급여', '', '62,400,000', '29.2%', '같음'])
    expect(rows[3]).toEqual(['재료비', '', '25,620,000', '12.0%', '▲ 119만'])
    expect(rows.find(([item]) => item === '이자')).toEqual(['이자', '', '1,850,000', '0.8%', '▼ 1만'])
    expect(rows).toHaveLength(15)
    expect(rows.at(-1)).toEqual(['합계', '', '160,109,000', '74.9%', ''])
  })

  it("AC-13508.2: 급여를 모르는 달은 맨 뒤에 '아직 없음'이고, 이번 달은 항목도 견주지 않는다", () => {
    open(DEC)
    const rows = rowsOf('어디에 썼나')
    expect(rows.at(-2)).toEqual(['직원 급여', '', '아직 없음', '–', '–'])
    expect(rows.slice(1, -1).every((row) => row.at(-1) === '–')).toBe(true)
  })

  it('AC-13508.2: 들어온 돈 나눔은 금액과 몫이고, 매출을 모르면 –다', () => {
    const first = open()
    expect(rowsOf('11월에 들어온 돈')).toEqual([
      ['비급여', '98,600,000', '46.0%'],
      ['환자가 낸 급여 진료비', '53,400,000', '24.9%'],
      ['공단에서 받을 돈', '61,500,000', '28.7%'],
      ['그 밖의 수입', '500,000', '0.2%'],
    ])
    first.unmount()
    open(NOV, without(NOV, 'days'))
    expect(rowsOf('11월에 들어온 돈')[0]).toEqual(['비급여', '–', '–'])
  })
})

describe('그래프 둘 (AC-13508.2 · AC-13508.5)', () => {
  it('AC-13508.2: 여섯 달 막대 그래프 아래 달마다 남은 돈이 있고, 눈금은 0에서 다섯 칸 안이다', () => {
    open()
    expect(bars().map((b) => b.getAttribute('aria-label'))).toHaveLength(6)
    const chart = region('달마다 들어온 돈과 나간 돈')
    expect([...chart.querySelectorAll('[data-tick]')].map(seen)).toEqual(['0', '5,000만', '1억', '1억 5,000만', '2억', '2억 5,000만'])
    expect([...chart.querySelectorAll('[data-month]')].map(seen)).toEqual(['6월 4,403만', '7월 4,560만', '8월 3,786만', '9월 4,659만', '10월 5,549만', '11월 5,389만'])
    expect(seen(chart)).toContain('달 아래 숫자는 남은 돈(원)이에요.')
    const [income, out] = [...bars()[5].querySelectorAll('[data-bar]')] as HTMLElement[]
    expect([income.className, out.className].map((c) => /bg-(\w+)/.exec(c)?.[1])).toEqual(['accent', 'warning'])
    expect(Number.parseFloat(income.style.height)).toBeCloseTo(85.6, 1)
    expect(Number.parseFloat(out.style.height)).toBeCloseTo(64.04, 1)
  })

  it('AC-13508.5: 막대는 단추이고 이름에 그 달 숫자가 있다. 마우스를 올리거나 키보드로 가면 말풍선이 보인다', () => {
    open()
    const last = bars()[5]
    expect(last.getAttribute('aria-label')).toBe('11월 들어온 돈 2억 1,400만원, 나간 돈 1억 6,010만원, 남은 돈 5,389만원')
    expect(bars().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false', 'false', 'false', 'true'])
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.mouseEnter(last)
    expect([...screen.getByRole('tooltip').children].map(seen)).toEqual(['2026년 11월', '들어온 돈2억 1,400만원', '나간 돈1억 6,010만원', '남은 돈5,389만원'])
    fireEvent.mouseLeave(last)
    expect(screen.queryByRole('tooltip')).toBeNull()
    act(() => bars()[0].focus())
    expect(seen(screen.getByRole('tooltip').children[0])).toBe('2026년 6월')
    act(() => bars()[0].blur())
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('AC-13508.5: 막대를 누르면 그 달로 바꾸고 말풍선을 거둔다(키보드 Enter도)', async () => {
    const user = userEvent.setup()
    const { onMonth } = open()
    await user.click(bars()[2])
    expect(onMonth).toHaveBeenLastCalledWith('2026-08')
    expect(screen.queryByRole('tooltip')).toBeNull()
    act(() => bars()[0].focus())
    await user.keyboard('{Enter}')
    expect(onMonth).toHaveBeenLastCalledWith('2026-06')
  })

  it('AC-13508.5: 점은 이름에 비율이 있고 말풍선에 재료비 · 매출 · 비율이 보인다', () => {
    open()
    expect(dots().map((d) => d.getAttribute('aria-label'))).toEqual(['6월', '7월', '8월', '9월', '10월', '11월'].map((m, i) => `${m} 재료비 비율 ${['11.3%', '12.3%', '11.4%', '12.2%', '11.4%', '12.0%'][i]}`))
    act(() => dots()[5].focus())
    expect([...screen.getByRole('tooltip').children].map(seen)).toEqual(['2026년 11월', '재료비2,562만원', '매출2억 1,350만원', '비율12.0%'])
    act(() => dots()[5].blur())
    fireEvent.mouseEnter(dots()[0])
    expect(seen(screen.getByRole('tooltip').children[0])).toBe('2026년 6월')
  })

  it('AC-13508.2: 비율을 모르는 달은 점이 없고 선이 끊긴다. 막대 이름은 모르는 값을 아직 없음이라 한다', () => {
    const first = open()
    expect(region('재료비 비율').querySelectorAll('polyline')).toHaveLength(1)
    first.unmount()
    open(NOV, without('2026-08', 'days'))
    expect(dots()).toHaveLength(5)
    expect(region('재료비 비율').querySelectorAll('polyline')).toHaveLength(2)
    expect(bars()[2].getAttribute('aria-label')).toBe('8월 들어온 돈 아직 없음, 나간 돈 1억 5,563만원, 남은 돈 아직 없음')
    expect(bars()[2].querySelectorAll('[data-bar]')).toHaveLength(1)
    expect([...region('달마다 들어온 돈과 나간 돈').querySelectorAll('[data-month]')].map(seen)[2]).toBe('8월 –')
  })

  it('AC-13508.2: 여섯 달에 아는 숫자가 하나도 없으면 빈 그래프 대신 글로 말한다', () => {
    open(NOV, { days: [], pay: [], receipts: [], spends: [], fixed: [], lines: [] })
    expect(within(region('달마다 들어온 돈과 나간 돈')).queryAllByRole('button')).toEqual([])
    expect(seen(region('달마다 들어온 돈과 나간 돈'))).toContain('아직 보여 줄 달이 없어요.')
    expect(dots()).toEqual([])
    expect(seen(region('재료비 비율'))).toContain('매출과 재료비가 들어온 달부터 보여요.')
  })
})

describe('재료비 비율이 높은 치료 (AC-13508.2)', () => {
  const TOP = '재료비 비율이 높은 치료'

  it('AC-13508.2: 비율이 높은 넷과 목표 넘음이 보이고 [모두 보기]는 치료별 재료비로 간다', async () => {
    const { onView } = open()
    expect(rowsOf(TOP).slice(1)).toEqual([
      ['콜라겐 주사', '62,000', '41.3%', '목표 넘음'],
      ['관절 주사', '22,700', '28.3%', '괜찮아요'],
      ['수액', '14,800', '21.1%', '괜찮아요'],
      ['신경차단 주사', '12,600', '14.0%', '괜찮아요'],
    ])
    await userEvent.setup().click(within(region(TOP)).getByRole('button', { name: '모두 보기' }))
    expect(onView).toHaveBeenCalledExactlyOnceWith('care')
  })

  it('AC-13508.2: 적은 재료가 없으면 [재료 적기], 묶음이 없으면 [통계로 가기], 그달 처방이 없으면 그렇다고 말한다', async () => {
    const first = open(NOV, { recipes: [] })
    expect(seen(region(TOP))).toContain('치료마다 들어가는 재료를 적으면 보여요.')
    await userEvent.setup().click(within(region(TOP)).getByRole('button', { name: '재료 적기' }))
    expect(first.onView).toHaveBeenCalledExactlyOnceWith('care')
    first.unmount()
    const second = open(NOV, { groups: [] })
    expect(seen(region(TOP))).toContain('통계 탭 › 처방별 추세에서 치료 묶음을 만들면 여기에 보여요.')
    expect(within(region(TOP)).getByRole('link', { name: '통계로 가기' }).getAttribute('href')).toBe('/stats')
    second.unmount()
    open(NOV, {}, { ...READY, codes: [] })
    expect(seen(region(TOP))).toContain('11월 치료 자료가 아직 없어요. 통계 탭에서 11월을 불러오면 보여요.')
  })

  it('AC-13513.2: 여기서 추가한 치료만 있어도 줄이 보이고, 모두 지웠으면 그렇다고 말한다', () => {
    const own = { id: 'new', name: '촬영', codes: ['XRAY01'], pay: 10_000, hidden: false }
    const first = open(NOV, { groups: [], cares: [own], recipes: [{ groupId: 'new', uses: [{ src: 'own', name: '필름', price: 500, qty: 1 }] }] })
    expect(seen(region(TOP))).toContain('촬영')
    expect(seen(region(TOP))).toContain('5.0%')
    first.unmount()
    open(NOV, { groups: [], cares: [{ ...own, hidden: true }] })
    expect(seen(region(TOP))).toContain('치료별 재료비에서 치료를 모두 지웠어요.')
  })

  it('AC-13513.3: 재료를 적은 치료가 모두 0원 처방이면 재료를 적으라고 하지 않고 1건 받는 돈을 적게 한다', async () => {
    const { onView } = open(NOV, {}, { ...READY, codes: [{ code: 'SONO01', count: 5, amount: 0 }] })
    expect(seen(region(TOP))).toContain('처방 금액이 0원이라 비율을 몰라요. 1건 받는 돈을 적으면 보여요.')
    expect(seen(region(TOP))).not.toContain('재료를 적으면')
    await userEvent.setup().click(within(region(TOP)).getByRole('button', { name: '1건 받는 돈 적기' }))
    expect(onView).toHaveBeenCalledExactlyOnceWith('care')
  })

  it('AC-13508.6: 치료 자료만 못 읽었으면 이 칸만 실패를 말하고 다시 읽을 수 있다', async () => {
    const reload = vi.fn()
    const first = open(NOV, {}, { state: 'failed', codes: [], reload })
    expect(seen(region(TOP))).toContain('치료 자료를 불러오지 못했어요.')
    await userEvent.setup().click(within(region(TOP)).getByRole('button', { name: '다시 불러오기' }))
    expect(reload).toHaveBeenCalledTimes(1)
    expect(kpis()[0][1]).toBe('2억 1,400만원')
    first.unmount()
    open(NOV, {}, { state: 'loading', codes: [], reload })
    expect(seen(region(TOP))).toContain('치료 자료를 불러오는 중이에요')
  })
})

describe('위 띠 (AC-13508.3)', () => {
  const lines = () => [...(band()?.querySelectorAll('p') ?? [])].map(seen)
  const links = () => within(band()!).queryAllByRole('link').map((a) => [seen(a), a.getAttribute('href')])
  const PAY = ['급여 적으러 가기', '/staff/pay']
  const STATS = ['통계로 가기', '/stats']
  const INVENTORY = ['재고로 가기', '/inventory?tool=in']

  it('AC-13508.3: 이번 달은 어디까지 들어왔는지와 급여가 없다는 것을 말하고 급여 화면으로 가는 단추가 있다', () => {
    open(DEC)
    expect(lines()).toEqual([
      '12월은 아직 안 끝났어요. 12월 13일까지 들어온 매출이에요.',
      '직원 급여가 아직 없어서 남은 돈은 셈하지 않았어요. 직원 탭에서 12월 급여를 적으면 저절로 들어와요.',
    ])
    expect(links()).toEqual([PAY])
    expect(kpis('12월 숫자')).toEqual([
      ['들어온 돈', '9,580만원', '12월 13일까지'],
      ['나간 돈', '8,167만원', '직원 급여 빼고'],
      ['남은 돈', '–', '급여를 적으면 보여요'],
      ['재료비 비율', '10.3%', '12월 13일까지'],
    ])
  })

  it('AC-13508.3: 이번 달에 급여가 이미 있으면 남은 돈은 달이 끝나면 보인다고 하고, 매출이 없으면 없다고 말한다', () => {
    const pay = [{ month: DEC, cost: 62_400_000, count: 14 }]
    const first = open(DEC, { pay })
    expect(lines()).toEqual(['12월은 아직 안 끝났어요. 12월 13일까지 들어온 매출이에요.'])
    expect(links()).toEqual([])
    expect(kpis('12월 숫자').slice(1, 3)).toEqual([['나간 돈', '1억 4,407만원', '직원 급여까지 넣었어요'], ['남은 돈', '–', '달이 끝나면 보여요']]) // prettier-ignore
    first.unmount()
    open(DEC, { ...without(DEC, 'days'), pay })
    expect(lines()).toEqual(['12월은 아직 안 끝났어요. 이번 달 매출이 아직 없어요.'])
  })

  it.each([
    ['급여', () => ({ pay: [] }), ['11월 직원 급여가 아직 없어요. 그래서 남은 돈은 셈하지 않았어요. 직원 탭에서 11월 급여를 적으면 저절로 들어와요.'], [PAY]],
    ['매출', () => without(NOV, 'days'), ['11월 매출이 아직 없어요. 통계 탭에서 11월을 불러오면 저절로 들어와요.'], [STATS]],
    ['덜 찬 매출', () => ({ days: sampleData().days.filter((d) => d.date <= '2026-11-20' || d.date >= DEC) }), ['11월 매출에 빠진 날이 있어요. 11월 21일부터 11월 30일까지 매출이 없어서 남은 돈과 재료비 비율은 셈하지 않았어요. 통계 탭에서 11월을 불러오면 저절로 들어와요.'], [STATS]],
    ['재료비', () => ({ ...without(NOV, 'receipts'), ...without(NOV, 'spends') }), ['11월 재료비가 아직 없어요. 재고 탭에서 거래명세서를 넣으면 저절로 들어와요.'], [INVENTORY]],
  ])('AC-13508.3: 지난 달에 빠진 것이 있으면 무엇이 빠졌고 어디서 적는지 말한다 — %s', (_name, more, texts, hrefs) => {
    open(NOV, more())
    expect(lines()).toEqual(texts)
    expect(links()).toEqual(hrefs)
  })

  it('AC-13506.7: 매출이 덜 찬 달은 들어온 만큼만 보이고 남은 돈 · 비율 · 매출에서 칸은 –다', () => {
    open(NOV, { days: sampleData().days.filter((d) => d.date < '2026-11-01' || d.date >= '2026-11-13') })
    expect(lines()[0]).toContain('11월 1일부터 11월 12일까지 매출이 없어서')
    expect(kpis().map(([, value, note]) => [value === '–', note])).toEqual([
      [false, '빠진 날이 있어요'],
      [false, expect.stringContaining('10월보다')],
      [true, '매출이 다 들어오면 보여요'],
      [true, '매출이 다 들어오면 보여요'],
    ])
    expect(rowsOf('어디에 썼나').every((row) => !row.join(' ').includes('%'))).toBe(true)
  })

  it('AC-13508.2: 처방은 있는데 치료 묶음에 든 것이 없으면 자료가 없다고 하지 않는다', () => {
    open(NOV, { groups: sampleData().groups.map((g) => ({ ...g, codes: ['없는코드'] })) })
    expect(region('재료비 비율이 높은 치료').textContent).toContain('11월에는 치료 묶음에 든 처방이 없어요.')
  })

  it('AC-13508.3: 여럿이면 매출 → 급여 → 재료비 차례로 한 띠에 잇고 단추도 나란하다', () => {
    open(NOV, { ...without(NOV, 'days'), pay: [] })
    expect(lines().map((text) => text.slice(0, 7))).toEqual(['11월 매출이', '11월 직원 '])
    expect(links()).toEqual([STATS, PAY])
  })
})

describe('처음 열기 (AC-13508.4)', () => {
  const start = (more: Partial<CashData> = {}) => {
    const onView = vi.fn()
    render(<StartView data={{ ...sampleData(), fixed: [], lines: [], ...more }} today={SAMPLE_TODAY} onView={onView} />)
    return onView
  }
  const step = (name: string) => screen.getByText(name).closest('li')!

  it('AC-13508.4: 세 가지와 매출 · 직원 급여가 들어와 있는지, 적고 나면 보이는 것을 말한다', async () => {
    const onView = start()
    expect(screen.getByRole('heading', { name: '세 가지만 하면 다 보여요' })).toBeTruthy()
    expect(seen(step('매출'))).toBe('매출통계에 저장된 날마다 매출을 써요들어와 있어요')
    expect(seen(step('직원 급여'))).toBe('직원 급여직원 탭에 적은 11월 급여를 써요들어와 있어요')
    expect(within(region('적고 나면 이렇게 보여요')).getAllByRole('listitem')).toHaveLength(4)
    const user = userEvent.setup()
    await user.click(within(step('1. 달마다 나가는 돈 적기')).getByRole('button'))
    await user.click(within(step('3. 치료마다 들어가는 재료 적기')).getByRole('button'))
    expect(onView.mock.calls).toEqual([['fixed'], ['care']])
    expect(within(step('2. 재료비 넣기')).getByRole('link', { name: '재고 탭으로' }).getAttribute('href')).toBe('/inventory?tool=in')
  })

  it('AC-13508.4: 매출 · 급여가 없으면 없다고 하고 그 탭으로 가는 단추를 준다', () => {
    start({ days: [], pay: [] })
    expect(seen(step('매출'))).toContain('아직 없어요')
    expect(within(step('매출')).getByRole('link', { name: '통계로 가기' }).getAttribute('href')).toBe('/stats')
    expect(seen(step('직원 급여'))).toContain('아직 없어요')
    expect(within(step('직원 급여')).getByRole('link', { name: '급여 적으러 가기' }).getAttribute('href')).toBe('/staff/pay')
  })
})

describe('모양 규칙 (AC-13508.2)', () => {
  it('AC-13508.2: 상자 안 상자가 없다', () => {
    const first = open(DEC)
    expect(nestedBoxes(first.container)).toEqual([])
    first.unmount()
    const { container } = render(<StartView data={sampleData()} today={SAMPLE_TODAY} onView={vi.fn()} />)
    expect(nestedBoxes(container)).toEqual([])
  })

  it('AC-13508.2: 폭에 따라 바뀌는 클래스 · 700 굵기 · 그라데이션 · 움직임 · 16진수 색이 없다', () => {
    const home = join(process.cwd(), 'src/components/cashbook/home')
    const files = readdirSync(home).filter((name) => /\.tsx?$/.test(name) && !name.includes('.test.')).map((name) => join(home, name)) // prettier-ignore
    expect(files.length).toBeGreaterThan(3)
    for (const file of [...files, join(home, '../CashbookScreen.tsx')]) {
      const code = readFileSync(file, 'utf8').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
      expect(code, file).not.toMatch(/(^|[\s'"`])(sm|md|lg|xl|2xl|max-[a-z0-9]+):/m)
      expect(code, file).not.toMatch(/font-bold|font-\[|gradient|animate-|#[0-9a-fA-F]{3,6}\b|data-wide-page/)
    }
  })
})
