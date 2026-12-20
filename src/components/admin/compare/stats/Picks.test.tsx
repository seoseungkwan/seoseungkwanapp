// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { compareMonths } from '@/lib/admin/compare/months'
import { SIDO_LIST } from '@/lib/admin/region'
import { COMPARE_SECTIONS, firstPick, hospitalsIn, pickedHospitals, Picks, type ComparePick } from './Picks'
import type { CompareHospital } from './types'

// 의원 비교 고르기(spec compare-all REQ-12508, 시안 docs/mockups/compare-all .picks · .toc). 의원 이름은 모두 지어낸 것이다. 오늘 = 2026년 12월 12일
afterEach(cleanup)

const TODAY = '2026-12-12'
const hospital = (id: string, name: string, region: string, own = false): CompareHospital => ({ id, name: `${name} 정형외과의원`, own, region })
const GEONEO = hospital('h-2', '거너', '서울')
const GANA = hospital('h-1', '가나', '서울', true)
const DARA = hospital('h-3', '다라', '부산')
const MABA = hospital('h-4', '마바', '부산')
const SAA = hospital('h-5', '사아', '경기')
const JACHA = hospital('h-6', '자차', '대구')
const SIX = [GEONEO, GANA, DARA, MABA, SAA, JACHA]

/** 고른 것을 들고 있는 작은 화면(진짜 화면에서는 useCompareData가 든다) */
function draw(a: { today?: string; first?: string | null; hospitals?: readonly CompareHospital[]; start?: Partial<ComparePick> } = {}) {
  const { today = TODAY, first = '2024-01', hospitals = SIX } = a
  const onChange = vi.fn<(next: ComparePick) => void>()
  function Screen() {
    const [pick, setPick] = useState<ComparePick>(() => ({ ...firstPick(today), ...a.start }))
    return (
      <Picks
        {...pick}
        today={today}
        months={compareMonths(first, today)}
        hospitals={hospitals}
        nav={<nav aria-label="관리자 안 메뉴">안쪽 메뉴</nav>}
        onChange={(next) => {
          onChange(next)
          setPick(next)
        }}
      />
    )
  }
  return { ...render(<Screen />), onChange }
}

const region = () => screen.getByRole<HTMLSelectElement>('combobox', { name: '지역' })
const periods = () => screen.getByRole('group', { name: '기간 고르기' })
const period = (name: string) => within(periods()).getByRole<HTMLButtonElement>('button', { name })
const pressed = () => within(periods()).getAllByRole('button').filter((button) => button.getAttribute('aria-pressed') === 'true').map((button) => button.textContent)
const monthGroup = () => screen.queryByRole('group', { name: '달 고르기' })
const select = (name: string) => screen.getByRole<HTMLSelectElement>('combobox', { name })
const optionTexts = (one: HTMLElement) => within(one).getAllByRole('option').map((option) => option.textContent)
const step = (name: '앞 달' | '다음 달') => screen.getByRole<HTMLButtonElement>('button', { name })
const boxes = () => screen.queryAllByRole<HTMLInputElement>('checkbox')
const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name: new RegExp(`^${name}`) })
const line = () => screen.getByText((_, node) => node?.tagName === 'P' && / 의원 \d+곳/.test(node.textContent ?? '')).textContent
const links = () => within(screen.getByRole('navigation', { name: '의원 비교 바로가기' })).getAllByRole('link')
const lit = () => links().filter((link) => link.getAttribute('aria-current') === 'true').map((link) => link.textContent)

describe('AC-12508.1 처음 화면', () => {
  it('AC-17117.1: 고르기가 열린 뒤에도 의원 비교 위에 userCheck와 관리자 한 줄만 보인다', () => {
    draw()
    const h1 = screen.getByRole('heading', { level: 1 })
    const label = screen.getByText('관리자')
    expect(h1.textContent).toBe('의원 비교')
    expect(h1.previousElementSibling).toBe(label)
    expect(label.textContent).toBe('관리자')
    const icon = render(<Icon name="userCheck" size={14} />).container.querySelector('svg')!
    const svg = label.querySelector('svg')
    expect(svg?.innerHTML).toBe(icon.innerHTML)
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
    expect([svg?.getAttribute('width'), svg?.getAttribute('height')]).toEqual(['14', '14'])
    expect(h1.classList).toContain('text-headline')
    expect(h1.closest('[data-rise="0"]')?.querySelectorAll('p')).toHaveLength(1)
    expect([...label.classList]).toEqual(expect.arrayContaining(['text-body', 'font-semibold', 'text-accent']))
  })

  it('AC-17118.4: 지금 보고 있는 구역의 바로가기에만 ds.tone.on이 붙는다', () => {
    draw()
    const on = ds.tone.on.split(' ')
    expect(links().filter((a) => on.every((token) => a.classList.contains(token)))).toEqual([links()[0]])
  })

  it('AC-12508.1: 처음 고른 것 = 지역 전체 · 지난달 · 뺀 의원 없음', () => {
    expect(firstPick(TODAY)).toEqual({ region: '전체', span: { kind: 'month', month: '2026-11' }, off: new Set() })
    expect(firstPick('2027-01-05').span).toEqual({ kind: 'month', month: '2026-12' })
  })

  it('AC-12508.1: 지역 `전체` · 기간 `한 달`(지난달) · 견줄 의원 모두 고름으로 보인다', () => {
    draw()
    expect(region().value).toBe('전체')
    expect(pressed()).toEqual(['한 달'])
    expect([select('연도').value, select('월').value]).toEqual(['2026', '11'])
    expect(boxes()).toHaveLength(6)
    expect(boxes().every((one) => one.checked)).toBe(true)
    expect(line()).toBe('2026년 11월 · 11월 1일 – 11월 30일 · 의원 6곳')
  })

  it('AC-12508.1 · AC-12518.1: 머리(관리자 → 의원 비교 → 안쪽 메뉴 → 안내)와 고르기 이름표 셋이 시안 글 · 차례다', () => {
    const { container } = draw()
    const order = [
      screen.getByText('관리자'),
      screen.getByRole('heading', { level: 1, name: '의원 비교' }),
      screen.getByRole('navigation', { name: '관리자 안 메뉴' }),
      screen.getByText('승인한 의원들의 숫자를 나란히 봐요. 의원마다 저장된 숫자로 세고, 환자 이름 같은 개인정보는 없어요.'),
      screen.getByText('지역'),
      screen.getByText('기간'),
      screen.getByText('견줄 의원'),
      screen.getByRole('navigation', { name: '의원 비교 바로가기' }),
    ]
    order.slice(1).forEach((node, index) => {
      expect(order[index]!.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING, `${index + 1}번째`).toBeTruthy()
    })
    expect(container.textContent).not.toContain('고를 수 있어요') // 시안에 없는 옛 옆 글
  })

  it('AC-12508.1: 지역 고르기 = 전체 + 시 · 도 열일곱, 지역 모름인 의원이 있을 때만 끝에 `지역 모름`', async () => {
    const first = draw()
    expect(optionTexts(region())).toEqual(['전체', ...SIDO_LIST])
    first.unmount()
    const unknown = hospital('h-7', '카타', '지역 모름')
    draw({ hospitals: [...SIX, unknown] })
    expect(optionTexts(region())).toEqual(['전체', ...SIDO_LIST, '지역 모름'])
    await userEvent.selectOptions(region(), '지역 모름')
    expect(boxes()).toHaveLength(1)
    expect(line()).toBe('2026년 11월 · 11월 1일 – 11월 30일 · 지역 모름 의원 1곳')
  })

  it('AC-12508.1: 지역을 바꾸면 그 지역 의원만 남고 기간은 그대로다', async () => {
    const { onChange } = draw({ start: { span: { kind: 'q90d' } } })
    await userEvent.selectOptions(region(), '부산')
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenLastCalledWith({ region: '부산', span: { kind: 'q90d' }, off: new Set() })
    expect(boxes().map((one) => one.closest('label')!.textContent)).toEqual(['다라 정형외과의원 부산', '마바 정형외과의원 부산'])
    expect(line()).toBe('최근 90일 · 9월 13일 – 12월 11일 · 부산 의원 2곳')
  })
})

describe('AC-12508.2 기간 단추 여섯', () => {
  it('AC-12508.2: 단추 여섯의 글 · 차례, 눌린 것은 하나(aria-pressed)', () => {
    draw()
    expect(within(periods()).getAllByRole('button').map((button) => button.textContent)).toEqual(['한 달', '최근 7일', '최근 30일', '최근 90일', '최근 12달', '올해 누적'])
    expect(within(periods()).getAllByRole('button').map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false', 'false', 'false'])
  })

  it('AC-12508.2: `최근 30일`을 누르면 달 고르기가 사라지고 아래 줄이 바뀐다', async () => {
    const { onChange } = draw()
    expect(monthGroup()).not.toBeNull()
    await userEvent.click(period('최근 30일'))
    expect(onChange).toHaveBeenLastCalledWith({ region: '전체', span: { kind: 'q30d' }, off: new Set() })
    expect(pressed()).toEqual(['최근 30일'])
    expect(monthGroup()).toBeNull()
    expect(line()).toBe('최근 30일 · 11월 12일 – 12월 11일 · 의원 6곳')
  })

  it('AC-12508.2: 나머지 단추의 아래 줄(최근 12달 · 올해 누적은 해를 붙인다)', async () => {
    draw()
    const lines: (string | null)[] = []
    for (const name of ['최근 7일', '최근 90일', '최근 12달', '올해 누적']) {
      await userEvent.click(period(name))
      lines.push(line())
    }
    expect(lines).toEqual([
      '최근 7일 · 12월 5일 – 12월 11일 · 의원 6곳',
      '최근 90일 · 9월 13일 – 12월 11일 · 의원 6곳',
      '최근 12달 · 2026년 1월 1일 – 11월 30일 · 의원 6곳',
      '올해 누적 · 2026년 1월 1일 – 11월 30일 · 의원 6곳',
    ])
  })

  it('AC-12508.2: 다른 기간에서 `한 달`을 누르면 지난달로 돌아온다', async () => {
    const { onChange } = draw({ start: { span: { kind: 'month', month: '2025-03' } } })
    await userEvent.click(period('최근 7일'))
    await userEvent.click(period('한 달'))
    expect(onChange).toHaveBeenLastCalledWith({ region: '전체', span: { kind: 'month', month: '2026-11' }, off: new Set() })
    expect(monthGroup()).not.toBeNull()
    expect(line()).toBe('2026년 11월 · 11월 1일 – 11월 30일 · 의원 6곳')
  })

  it('AC-12508.2: 이미 눌린 단추를 다시 누르면 고른 달이 그대로다(시안과 같음)', async () => {
    const { onChange } = draw({ start: { span: { kind: 'month', month: '2026-03' } } })
    await userEvent.click(period('한 달'))
    expect(onChange).not.toHaveBeenCalled()
    expect(line()).toBe('2026년 3월 · 3월 1일 – 3월 31일 · 의원 6곳')
  })

  it('AC-12508.2: 오늘이 1월이면 `올해 누적`만 막혀 있다', async () => {
    const { onChange } = draw({ today: '2027-01-15' })
    expect(within(periods()).getAllByRole<HTMLButtonElement>('button').filter((button) => button.disabled).map((button) => button.textContent)).toEqual(['올해 누적'])
    await userEvent.click(period('올해 누적'))
    expect(onChange).not.toHaveBeenCalled()
    cleanup()
    draw()
    expect(period('올해 누적').disabled).toBe(false)
  })

  it('AC-12508.2: 자판으로도 고른다 — Tab으로 옮겨 Enter · 빈칸, 초점은 그 단추에 남는다', async () => {
    draw()
    const user = userEvent.setup()
    region().focus()
    await user.tab()
    expect(document.activeElement).toBe(period('한 달'))
    await user.tab()
    await user.keyboard('{Enter}')
    expect(pressed()).toEqual(['최근 7일'])
    expect(document.activeElement).toBe(period('최근 7일'))
    await user.tab()
    await user.keyboard(' ')
    expect(pressed()).toEqual(['최근 30일'])
  })
})

describe('AC-12508.3 달 고르기', () => {
  it('AC-12508.3: 차례 = 앞 달 · 연도 · 월 · 다음 달, 지난달이면 다음 달이 막힌다', () => {
    draw()
    expect([...monthGroup()!.querySelectorAll('button, select')].map((one) => one.getAttribute('aria-label'))).toEqual(['앞 달', '연도', '월', '다음 달'])
    expect([step('앞 달').disabled, step('다음 달').disabled]).toEqual([false, true])
  })

  it('AC-12508.3: 연도는 최근 해가 위, 월은 그 해에 고를 수 있는 달만', async () => {
    draw({ first: '2024-11' })
    expect(optionTexts(select('연도'))).toEqual(['2026년', '2025년', '2024년'])
    expect(optionTexts(select('월'))).toEqual(['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월'])
    await userEvent.selectOptions(select('연도'), '2024')
    expect(optionTexts(select('월'))).toEqual(['11월', '12월'])
  })

  it('AC-12508.3: ◀ ▶는 한 달씩(해를 넘김), 첫 달에서 앞 달이 막힌다', async () => {
    const { onChange } = draw({ first: '2025-12', start: { span: { kind: 'month', month: '2026-01' } } })
    await userEvent.click(step('앞 달'))
    expect(onChange).toHaveBeenLastCalledWith({ region: '전체', span: { kind: 'month', month: '2025-12' }, off: new Set() })
    expect([step('앞 달').disabled, step('다음 달').disabled]).toEqual([true, false])
    await userEvent.click(step('다음 달'))
    expect(onChange).toHaveBeenLastCalledWith({ region: '전체', span: { kind: 'month', month: '2026-01' }, off: new Set() })
  })

  it('AC-12508.3: 연도를 바꾸면 그 해의 가장 가까운 달, 월을 고르면 그 달', async () => {
    const { onChange } = draw({ first: '2024-12' })
    await userEvent.selectOptions(select('연도'), '2024')
    expect(onChange.mock.lastCall![0].span).toEqual({ kind: 'month', month: '2024-12' })
    await userEvent.selectOptions(select('연도'), '2026')
    expect(onChange.mock.lastCall![0].span).toEqual({ kind: 'month', month: '2026-11' })
    await userEvent.selectOptions(select('월'), '3')
    expect(onChange.mock.lastCall![0].span).toEqual({ kind: 'month', month: '2026-03' })
  })

  it('AC-12508.3: 10년보다 앞은 고를 수 없고, 저장된 숫자가 없으면 지난달 하나다', () => {
    const ten = draw({ first: '2010-01' })
    expect(optionTexts(select('연도')).at(-1)).toBe('2016년')
    ten.unmount()
    draw({ first: null })
    expect([step('앞 달').disabled, step('다음 달').disabled]).toEqual([true, true])
    expect([optionTexts(select('연도')), optionTexts(select('월'))]).toEqual([['2026년'], ['11월']])
  })

  it('AC-12508.3: 이번 달 −11보다 앞 달이면 아래 줄에 옛 달 글이 붙는다', async () => {
    draw({ start: { span: { kind: 'month', month: '2026-01' } } })
    expect(line()).toBe('2026년 1월 · 1월 1일 – 1월 31일 · 의원 6곳')
    await userEvent.click(step('앞 달'))
    expect(line()).toBe('2025년 12월 · 12월 1일 – 12월 31일 · 의원 6곳 · 12달이 넘은 달이라 날마다 저장한 숫자로 셀 수 있는 것만 보여요')
  })
})

describe('AC-12508.4 견줄 의원', () => {
  it('AC-12508.4: 내 의원 먼저 · 이름 차례, 내 의원은 칩 · 다른 의원은 지역', () => {
    draw()
    expect(boxes().map((one) => one.closest('label')!.textContent)).toEqual([
      '가나 정형외과의원 내 의원',
      '거너 정형외과의원 서울',
      '다라 정형외과의원 부산',
      '마바 정형외과의원 부산',
      '사아 정형외과의원 경기',
      '자차 정형외과의원 대구',
    ])
    expect(screen.getByRole('group', { name: '견줄 의원' })).toBeTruthy()
  })

  it('AC-12508.4: 체크를 끄고 켜면 뺀 의원이 바뀌고 아래 줄 · 끝 단추가 따라온다', async () => {
    const { onChange } = draw()
    expect(screen.getByRole('button', { name: '모두 빼기' })).toBeTruthy()
    await userEvent.click(box('다라'))
    expect(onChange).toHaveBeenLastCalledWith({ region: '전체', span: { kind: 'month', month: '2026-11' }, off: new Set(['h-3']) })
    await userEvent.click(box('자차'))
    expect(line()).toBe('2026년 11월 · 11월 1일 – 11월 30일 · 의원 6곳 가운데 4곳')
    expect([box('다라').checked, box('자차').checked, box('가나').checked]).toEqual([false, false, true])
    expect(screen.queryByRole('button', { name: '모두 빼기' })).toBeNull()
    expect(screen.getByRole('button', { name: '모두 고르기' })).toBeTruthy()
    await userEvent.click(box('다라'))
    expect(onChange.mock.lastCall![0].off).toEqual(new Set(['h-6']))
    expect(line()).toBe('2026년 11월 · 11월 1일 – 11월 30일 · 의원 6곳 가운데 5곳')
  })

  it('AC-12508.4: `모두 빼기` → 0곳, `모두 고르기` → 다시 모두', async () => {
    draw()
    await userEvent.click(screen.getByRole('button', { name: '모두 빼기' }))
    expect(boxes().some((one) => one.checked)).toBe(false)
    expect(line()).toBe('2026년 11월 · 11월 1일 – 11월 30일 · 의원 6곳 가운데 0곳')
    await userEvent.click(screen.getByRole('button', { name: '모두 고르기' }))
    expect(boxes().every((one) => one.checked)).toBe(true)
    expect(line()).toBe('2026년 11월 · 11월 1일 – 11월 30일 · 의원 6곳')
  })

  it('AC-12508.4: 지역을 바꿔도 뺀 의원은 뺀 채로 있고, 끝 단추는 보이는 지역 의원만 바꾼다', async () => {
    const { onChange } = draw()
    await userEvent.click(box('다라'))
    await userEvent.selectOptions(region(), '서울')
    expect(line()).toBe('2026년 11월 · 11월 1일 – 11월 30일 · 서울 의원 2곳')
    await userEvent.click(screen.getByRole('button', { name: '모두 빼기' }))
    expect(onChange.mock.lastCall![0].off).toEqual(new Set(['h-1', 'h-2', 'h-3']))
    await userEvent.click(screen.getByRole('button', { name: '모두 고르기' }))
    expect(onChange.mock.lastCall![0].off).toEqual(new Set(['h-3']))
    await userEvent.selectOptions(region(), '부산')
    expect([box('다라').checked, box('마바').checked]).toEqual([false, true])
    expect(line()).toBe('2026년 11월 · 11월 1일 – 11월 30일 · 부산 의원 2곳 가운데 1곳')
  })

  it('AC-12508.4: 의원이 한 곳이면 끝 단추가 없고, 한 곳도 없으면 견줄 의원 칸이 없다', async () => {
    draw()
    await userEvent.selectOptions(region(), '대구')
    expect(boxes()).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /^모두 / })).toBeNull()
    await userEvent.selectOptions(region(), '제주')
    expect(boxes()).toHaveLength(0)
    expect(screen.queryByText('견줄 의원')).toBeNull()
    expect(line()).toBe('2026년 11월 · 11월 1일 – 11월 30일 · 제주 의원 0곳')
  })

  it('AC-12508.4: 자판으로도 — 빈칸으로 끄고 켜고, 끝 단추는 Enter. 초점이 남는다', async () => {
    draw()
    const user = userEvent.setup()
    box('자차').focus()
    await user.keyboard(' ')
    expect(box('자차').checked).toBe(false)
    expect(document.activeElement).toBe(box('자차'))
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '모두 고르기' }))
    await user.keyboard('{Enter}')
    expect(box('자차').checked).toBe(true)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '모두 빼기' }))
  })

  it('AC-12508.4: 표가 쓸 의원 = 지역 안에서 빼지 않은 의원(내 의원 먼저 · 이름 차례)', () => {
    const pick: ComparePick = { region: '전체', span: { kind: 'q7d' }, off: new Set(['h-3', 'h-6']) }
    expect(hospitalsIn(SIX, '전체').map((one) => one.id)).toEqual(['h-1', 'h-2', 'h-3', 'h-4', 'h-5', 'h-6'])
    expect(pickedHospitals(SIX, pick).map((one) => one.id)).toEqual(['h-1', 'h-2', 'h-4', 'h-5'])
    expect(pickedHospitals(SIX, { ...pick, region: '부산' })).toEqual([MABA])
    expect(pickedHospitals(SIX, { ...pick, region: '제주' })).toEqual([])
  })
})

describe('AC-12508.5 바로가기', () => {
  /** 구역 넷을 그 위 자리(px)에 놓고 스크롤을 알린다. null = 화면에 없음 */
  function scrollTo(tops: readonly (number | null)[]) {
    document.querySelectorAll('[data-test-section]').forEach((node) => node.remove())
    tops.forEach((top, index) => {
      if (top === null) return
      const node = document.createElement('section')
      node.id = COMPARE_SECTIONS[index]!.id
      node.dataset.testSection = ''
      node.getBoundingClientRect = () => ({ top }) as DOMRect
      node.scrollIntoView = vi.fn()
      document.body.append(node)
    })
    fireEvent.scroll(window)
  }
  afterEach(() => document.querySelectorAll('[data-test-section]').forEach((node) => node.remove()))

  it('AC-12508.5: 바로가기 넷의 글 · 자리, 처음은 `의원 순위`에 불', () => {
    draw()
    expect(links().map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['의원 순위', '#cmp-rank'],
      ['통계 나란히 보기', '#cmp-side'],
      ['직군별 월급', '#cmp-pay'],
      ['매출·환자 수', '#cmp-sales'],
    ])
    expect(lit()).toEqual(['의원 순위'])
  })

  it('AC-12508.5: 스크롤해 구역 위가 260px 안에 들어오면 그 바로가기에 불이 켜진다', () => {
    draw()
    const seen = [
      [400, 900, 1800, 2400],
      [164, 700, 1600, 2200],
      [-340, 260, 1100, 1700],
      [-341, 259, 1099, 1699],
      [-1200, -600, 240, 840],
      [-2000, -1400, -560, 40],
      [164, 700, 1600, 2200],
    ].map((tops) => {
      scrollTo(tops)
      return lit()
    })
    expect(seen).toEqual([['의원 순위'], ['의원 순위'], ['의원 순위'], ['통계 나란히 보기'], ['직군별 월급'], ['매출·환자 수'], ['의원 순위']])
  })

  it('AC-12508.5: 화면에 없는 구역은 건너뛴다', () => {
    draw()
    scrollTo([-900, null, 200, null])
    expect(lit()).toEqual(['직군별 월급'])
    scrollTo([null, null, null, null])
    expect(lit()).toEqual(['의원 순위'])
  })

  it('AC-12508.5: 누르면(Enter도) 그 구역으로 옮기고 주소는 그대로, 누른 바로가기에 불', async () => {
    draw()
    scrollTo([164, 700, 1600, 2200])
    await userEvent.click(links()[2]!)
    expect(document.getElementById('cmp-pay')!.scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'start' })
    expect(lit()).toEqual(['직군별 월급'])
    links()[1]!.focus()
    await userEvent.keyboard('{Enter}')
    expect(document.getElementById('cmp-side')!.scrollIntoView).toHaveBeenCalledTimes(1)
    expect(lit()).toEqual(['통계 나란히 보기'])
    expect(window.location.hash).toBe('')
  })

  it('AC-12508.5: 화면을 떠나면 스크롤을 더 듣지 않는다', () => {
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    const view = draw()
    const added = add.mock.calls.filter(([type]) => type === 'scroll')
    expect(added).toHaveLength(1)
    view.unmount()
    expect(remove.mock.calls.some(([type, listener]) => type === 'scroll' && listener === added[0]![1])).toBe(true)
    add.mockRestore()
    remove.mockRestore()
  })
})

describe('AC-12518.1 모양', () => {
  it('AC-12518.1·AC-17202.1: 폰 전용 모양(화면 폭 접두사)이 없고, 바로가기는 머리 묶음 아래 117px에 붙으며 본문 폭 밖으로 넓히지 않는다', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/admin/compare/stats/Picks.tsx'), 'utf8')
    expect(source).not.toMatch(/(?:max-|min-)?(?:sm|md|lg|xl):|(?:max|min)-\[[^\]]*\]:/)
    expect(source).not.toMatch(/ds\.(?:button|segment|textButton|input)/) // 폰 모양이 든 공통 묶음
    draw()
    const toc = screen.getByRole('navigation', { name: '의원 비교 바로가기' }).className.split(' ')
    expect(toc).toEqual(expect.arrayContaining(['sticky', 'top-29.25']))
    expect(toc).not.toContain('top-25.5')
    // 본문 안쪽 감싸개에 좌우 여백이 없다(ui-mockb INNER) → 옛 좌우 24px 넓힘(-mx-6 · px-6)이 없다
    expect(toc.filter((t) => /^-?m[xlr]-|^p[xlr]-/.test(t))).toEqual([])
  })
})
