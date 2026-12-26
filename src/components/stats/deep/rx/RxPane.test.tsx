// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeBook, rxRanges, rxSpanOf } from '@/lib/revenue/deep/rx/book'
import { madeDayCodes, madeSaved, madeTotals, RX_GROUPS, RX_NAMES } from '@/lib/revenue/deep/rx/fixture'
import { madeYears } from '@/lib/revenue/deep/fixture'
import type { RevenueDayCodeRow } from '@/types/revenue'
import { RxPane, type RxPaneProps } from './RxPane'

// 깊이 보기 [처방] 화면(specs/stats-deep-rx TASK-2): 칸 여섯 · 글 · 복사. 처방 이름과 숫자는 모두 지어낸 값이다

const END = '2026-12-24'
const YEARS = madeYears()
const CODES = madeDayCodes(YEARS)
const TITLES = ['원장님께 보고할 내용', '몇 가지 처방에 몰렸나', '늘고 준 처방', '처방 성적표', '새로 시작한 처방 · 안 하게 된 처방', '한 건 값이 달라진 처방']
const copied: string[] = []

function bookOf(rows = YEARS, codes: readonly RevenueDayCodeRow[] = CODES, blank: readonly string[] = []) {
  const sales = madeSaved(rows, blank)
  const span = rxSpanOf(sales, END)!
  return makeBook(sales, span, new Map(rxRanges(span).map((range) => [range, madeTotals(codes, range)])))
}
const BOOK = bookOf()

function draw(over: Partial<RxPaneProps> = {}, rx: Partial<RxPaneProps['rx']> = {}) {
  const onToast = vi.fn()
  const retry = vi.fn()
  const props: RxPaneProps = { rx: { state: 'ready', book: BOOK, names: RX_NAMES, retry, ...rx }, groups: null, hospitalName: '가짜정형외과', onToast, ...over }
  render(<RxPane {...props} />)
  return { onToast, retry }
}
const card = (name: string) => screen.getByRole('region', { name })
const rowOf = (name: string, title: string) => within(card(title)).getByRole('row', { name: (label) => label.startsWith(name) })
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((one) => one.textContent)
const sum = (code: string, from: string, to: string) => {
  const list = CODES.filter((row) => row[1].toUpperCase() === code && row[0] >= from && row[0] <= to)
  return { count: list.reduce((n, row) => n + row[2], 0), won: list.reduce((n, row) => n + row[3]!, 0) }
}
const comma = (n: number) => `${n}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')

beforeEach(() => {
  copied.length = 0
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => void copied.push(text) } })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AC-21101.3 읽는 중 · 실패 · 없음', () => {
  it('AC-21101.3 저마다 정해 둔 글을 보인다', () => {
    draw({}, { state: 'reading', book: null })
    expect(screen.getByRole('status').textContent).toBe('읽는 중이에요')
    cleanup()
    const { retry } = draw({}, { state: 'failed', book: null })
    expect(screen.getByRole('alert').textContent).toContain('E-STATS-READ-FAILED')
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(retry).toHaveBeenCalledTimes(1)
    cleanup()
    draw({}, { book: bookOf(YEARS, []) })
    expect(screen.getByText('아직 저장된 처방 숫자가 없어요')).toBeTruthy()
    expect(screen.queryAllByRole('region')).toEqual([])
  })

  it('AC-21101.1 칸은 여섯이고, 처방 금액이 매출과 다른 까닭을 적는다', () => {
    draw()
    expect(screen.getAllByRole('region').map((one) => document.getElementById(one.getAttribute('aria-labelledby')!)!.textContent)).toEqual(TITLES)
    expect(screen.getByText(/처방 금액은 처방한 날 기준/).textContent).toContain('할인 · 환불이 빠지지 않아 매출과 조금 달라요')
  })

  it('AC-21101.3 이름을 못 읽으면 코드로 보인다', () => {
    draw({}, { names: new Map() })
    expect(rowOf('MT030', '처방 성적표')).toBeTruthy()
  })
})

describe('AC-21101.4 묶음 · 처방 하나씩', () => {
  it('AC-21101.4 저장된 묶음이 있으면 묶음으로 시작하고, 바꾸면 세 칸이 함께 바뀐다', () => {
    draw({ groups: RX_GROUPS })
    expect(screen.getByRole('button', { name: '묶음' }).getAttribute('aria-pressed')).toBe('true')
    expect(rowOf('도수치료', '처방 성적표')).toBeTruthy()
    expect(rowOf('묶음에 없는 처방', '처방 성적표')).toBeTruthy()
    expect(card('원장님께 보고할 내용').textContent).toContain('가장 많이 줄어든 묶음 — 도수치료:')
    fireEvent.click(screen.getByRole('button', { name: '처방 하나씩' }))
    expect(rowOf('도수치료 30분 (MT030)', '처방 성적표')).toBeTruthy()
    expect(rowOf('도수치료 30분 (MT030)', '늘고 준 처방')).toBeTruthy()
    expect(card('원장님께 보고할 내용').textContent).toContain('가장 많이 줄어든 처방 — 도수치료 30분 (MT030):')
  })

  it('AC-21101.4 묶음이 없거나 못 읽었으면 단추 없이 처방 하나씩이다', () => {
    for (const groups of [null, []]) {
      draw({ groups })
      expect(screen.queryByRole('button', { name: '묶음' })).toBeNull()
      expect(rowOf('도수치료 30분 (MT030)', '처방 성적표')).toBeTruthy()
      cleanup()
    }
  })
})

describe('늘고 준 처방 (REQ-21103)', () => {
  it('AC-21103.1 · AC-21103.2 건수 · 한 건 값 · 두 몫 · 차이를 보인다', () => {
    draw()
    const [was, now] = [sum('MT030', '2025-12-01', '2025-12-24'), sum('MT030', '2026-12-01', END)]
    const byCount = Math.trunc(((now.count - was.count) * was.won) / was.count)
    const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${comma(Math.abs(n))}원`
    expect(cells(rowOf('도수치료 30분 (MT030)', '늘고 준 처방'))).toEqual([
      `${comma(was.count)}건 → ${comma(now.count)}건`,
      `70,000원 → 70,000원`,
      signed(byCount),
      signed(now.won - was.won - byCount),
      signed(now.won - was.won),
    ])
    expect(rowOf('새 주사 가 (NEWA1)', '늘고 준 처방').textContent).toContain('앞에는 없음')
    expect(card('늘고 준 처방').textContent).toMatch(/2026년 12월 1~24일 처방 금액 [\d,]+원, 2025년 12월 1~24일보다 [+−][\d,]+원/)
  })

  it('AC-21103.3 그 밖과 모두 줄까지 더하면 차이와 같다', () => {
    draw()
    const region = card('늘고 준 처방')
    const num = (text: string) => Number(text.replace('−', '-').replace(/[+,원]/g, ''))
    const rows = within(region).getAllByRole('row').filter((row) => within(row).queryAllByRole('cell').length === 5)
    const values = rows.map((row) => num(cells(row).at(-1)!))
    expect(values.at(-1)).toBe(values.slice(0, -1).reduce((n, one) => n + one, 0))
    expect(within(rows.at(-1)!).getByRole('rowheader').textContent).toBe('모두')
    expect(within(rows.at(-2)!).getByRole('rowheader').textContent).toMatch(/^그 밖 \d+가지$/)
  })

  it('AC-21103.1 달과 견줄 때를 바꾸면 그 달끼리 견준다', () => {
    draw()
    const region = card('늘고 준 처방')
    fireEvent.change(within(region).getByRole('combobox', { name: '달' }), { target: { value: '2026-10' } })
    fireEvent.click(within(region).getByRole('button', { name: '지난달' }))
    expect(region.textContent).toMatch(/2026년 10월 처방 금액 [\d,]+원, 2026년 9월보다/)
    expect(within(region).getAllByRole('option')).toHaveLength(13)
  })

  it('AC-21102.3 · AC-21102.4 모르는 날이 있으면 견주지 않고, 금액을 모르는 처방은 뺀 수를 적는다', () => {
    draw({}, { book: bookOf(YEARS, CODES, ['2026-12-01', '2026-12-02']) })
    expect(card('늘고 준 처방').textContent).toContain('처방을 모르는 날이 2일 있어 견주지 않아요')
    cleanup()
    draw({}, { book: bookOf(YEARS.filter(({ date }) => date >= '2026-10-01')) })
    expect(card('늘고 준 처방').textContent).toContain('2025년 12월은 저장된 숫자가 없어 견주지 않아요')
    cleanup()
    draw({}, { book: bookOf(YEARS, CODES.map((row): RevenueDayCodeRow => (row[1] === 'CRYO' && row[0] === '2026-12-02' ? [row[0], row[1], row[2], null, 1] : row))) })
    expect(card('늘고 준 처방').textContent).toContain('금액을 모르는 처방 1가지는 빼고 견줬어요')
    expect(within(rowOf('냉동치료 (CRYO)', '처방 성적표')).getAllByRole('cell')[0]!.textContent).toBe('–')
    expect(card('처방 성적표').textContent).toContain('금액을 모르는 줄이 든 처방 1가지는 그 달 금액에서 뺐어요.')
    expect(card('몇 가지 처방에 몰렸나').textContent).not.toContain('금액을 모르는')
    cleanup()
    // 도수 30분은 두 12달에, 충격파는 최근 석 달에 금액이 빈 날이 있다
    const lost = ['2025-03-04 MT030', '2026-05-06 MT030', '2026-10-07 ESWT1']
    draw({}, { book: bookOf(YEARS, CODES.map((row): RevenueDayCodeRow => (lost.includes(`${row[0]} ${row[1]}`) ? [row[0], row[1], row[2], null, 1] : row))) })
    expect(card('몇 가지 처방에 몰렸나').textContent).toContain('금액을 모르는 처방은 금액에서 뺐어요(끝난 12달 2가지 · 그 앞 12달 1가지)')
    expect(card('한 건 값이 달라진 처방').textContent).toContain('금액을 모르는 처방 1가지는 견주지 않았어요.')
  })
})

describe('처방 성적표 (REQ-21104)', () => {
  it('AC-21104.1 새 달부터 13달이고 덜 끝난 달 · 모르는 날이 있는 달에 꼬리표가 있다. 숫자를 바꿔 볼 수 있다', () => {
    draw({}, { book: bookOf(YEARS, CODES, ['2026-10-06']) })
    const region = card('처방 성적표')
    const heads = within(region).getAllByRole('columnheader').map((one) => one.textContent)
    expect(heads).toHaveLength(14)
    expect(heads.slice(1, 4)).toEqual(['26년 12월24일까지', '26년 11월', '26년 10월모르는 날 1일'])
    const now = sum('MT030', '2026-12-01', END)
    const first = () => within(rowOf('도수치료 30분 (MT030)', '처방 성적표')).getAllByRole('cell')[0]!
    expect(first().textContent).toBe(`${comma(Math.trunc(now.won / 10_000))}만`)
    expect(first().title).toBe(`${comma(now.won)}원`)
    fireEvent.click(within(region).getByRole('button', { name: '건수' }))
    expect(first().textContent).toBe(`${comma(now.count)}`)
    fireEvent.click(within(region).getByRole('button', { name: '한 건 값' }))
    expect(first().textContent).toBe('70,000')
    fireEvent.click(within(region).getByRole('button', { name: '내원 100건당' }))
    const visits = YEARS.filter(({ date }) => date >= '2026-12-01').reduce((n, row) => n + row.visits!, 0)
    expect(first().textContent).toBe((Math.trunc((now.count / visits) * 1000 + 1e-9) / 10).toFixed(1))
  })

  it('AC-21104.2 최고 달은 읽어 주는 글로도 알린다', () => {
    draw()
    fireEvent.click(within(card('처방 성적표')).getByRole('button', { name: '건수' }))
    const row = rowOf('도수치료 30분 (MT030)', '처방 성적표')
    const best = within(row).getAllByRole('cell').filter((one) => one.textContent!.includes('최고'))
    expect(best).toHaveLength(1)
    const said = within(best[0]!).getByText('최고')
    expect(said.className).toContain('sr-only')
    // 숨은 글자의 자리가 표 칸 안이어야 좁은 화면에서 쪽이 옆으로 넘치지 않는다
    expect(said.parentElement!.className).toContain('relative')
  })

  it('AC-21104.3 [표 복사]는 처방 모두를 원 단위로 복사하고 알린다', async () => {
    const { onToast } = draw()
    await act(async () => void fireEvent.click(within(card('처방 성적표')).getByRole('button', { name: '표 복사' })))
    const lines = copied[0]!.split('\n')
    expect(lines).toHaveLength(1 + 22 + 1)
    expect(lines.find((line) => line.startsWith('도수치료 30분'))!.split('\t')[1]).toBe(String(sum('MT030', '2026-12-01', END).won))
    expect(onToast).toHaveBeenCalledWith('처방 성적표를 복사했어요. 엑셀에 붙여 넣으세요')
  })
})

describe('새로 시작한 · 몰림 · 한 건 값', () => {
  it('AC-21105.1 · AC-21105.2 시작한 달 · 마지막 달과 건수 · 금액을 보인다', () => {
    draw()
    const fresh = sum('NEWA1', '2026-07-01', END)
    expect(cells(rowOf('새 주사 가 (NEWA1)', TITLES[4]!))).toEqual(['2026년 9월', `${comma(fresh.count)}건`, `${comma(Math.trunc(fresh.won / 10_000))}만 원`])
    expect(cells(rowOf('옛 치료 다 (OLDC3)', TITLES[4]!))[0]).toBe('2026년 7월')
  })

  it('AC-21105.3 · AC-21106.2 · AC-21107.2 모자라면 언제 보이는지, 없으면 없다고 말한다', () => {
    draw({}, { book: bookOf(YEARS.filter(({ date }) => date >= '2026-08-01')) })
    expect(within(card(TITLES[4]!)).getAllByText('앞 달이 빠짐없이 저장되면 보여요')).toHaveLength(2)
    expect(card(TITLES[1]!).textContent).toContain('끝난 12달이 빠짐없이 저장되면 보여요')
    expect(card(TITLES[5]!).textContent).toContain('작년 같은 석 달까지 빠짐없이 저장되면 보여요')
    cleanup()
    const same = CODES.filter((row) => !['NEWA1', 'NEWB2', 'OLDC3', 'ESWT1', 'AA157', 'AA154'].includes(row[1]))
    draw({}, { book: bookOf(YEARS, same) })
    expect(within(card(TITLES[4]!)).getAllByText('없어요')).toHaveLength(2)
    expect(card(TITLES[5]!).textContent).toContain('3% 넘게 달라진 처방이 없어요')
  })

  it('AC-21106.1 큰 처방 다섯과 몰린 정도를 앞 12달과 나란히 보인다', () => {
    draw()
    const region = card(TITLES[1]!)
    expect(within(region).getAllByRole('listitem')).toHaveLength(5)
    expect(cells(rowOf('큰 처방 5가지', TITLES[1]!))).toHaveLength(2)
    expect(cells(rowOf('쓴 처방', TITLES[1]!))).toEqual(['21가지', '19가지'])
    expect(cells(rowOf('금액 절반을 채우는 처방', TITLES[1]!))[0]).toMatch(/^\d+가지$/)
  })

  it('AC-21107.1 작년 값 · 요즘 값 · 달라진 % · 요즘 건수 · 값이 달라진 몫을 보인다', () => {
    draw()
    const now = sum('ESWT1', '2026-09-01', '2026-11-30')
    const row = cells(rowOf('체외충격파 (ESWT1)', TITLES[5]!))
    expect(row.slice(0, 2)).toEqual(['60,000원', `${comma(Math.floor(now.won / now.count))}원`])
    expect(row[2]).toMatch(/^▲ \+\d\.\d%$/)
    expect(row[3]).toBe(`${comma(now.count)}건`)
    expect(row[4]).toMatch(/^\+[\d,]+원$/)
  })

  it('AC-21108.2 [글 복사]는 병원 이름 · 끝 날 · 문장들을 줄로 복사한다', async () => {
    const { onToast } = draw()
    await act(async () => void fireEvent.click(within(card(TITLES[0]!)).getByRole('button', { name: '글 복사' })))
    const lines = copied[0]!.split('\n')
    expect(lines[0]).toBe('가짜정형외과 · 2026년 12월 24일까지')
    expect(lines).toHaveLength(6)
    expect(lines.slice(1).every((line) => line.startsWith('· '))).toBe(true)
    expect(onToast).toHaveBeenCalledWith('글을 복사했어요')
  })
})
