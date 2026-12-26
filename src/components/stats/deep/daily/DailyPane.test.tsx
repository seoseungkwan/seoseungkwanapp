// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dailyView, makeDaily, orderRange, periodOf } from '@/lib/revenue/deep/daily/book'
import { averageView } from '@/lib/revenue/deep/daily/average'
import { madeCounts, madeDaily } from '@/lib/revenue/deep/daily/fixture'
import { dailyGrid } from '@/lib/revenue/deep/daily/grid'
import { crowdView, detailOf, weekdayView } from '@/lib/revenue/deep/daily/spread'
import { talkDaily } from '@/lib/revenue/deep/daily/talk'
import { closedRow, madeYears } from '@/lib/revenue/deep/fixture'
import { codeUnit, groupUnit, rxSpanOf } from '@/lib/revenue/deep/rx/book'
import { madeSaved, madeTotals, RX_GROUPS, RX_NAMES } from '@/lib/revenue/deep/rx/fixture'
import { DailyPane, type DailyPaneProps } from './DailyPane'

// 깊이 보기 [하루 치료량] 화면(specs/stats-deep-daily TASK-3): 칸 여섯 · 고르기 · 글 · 복사. 처방 이름과 숫자는 모두 지어낸 값이다

const END = '2026-12-24'
const YEARS = madeYears()
const CODES = madeDaily(YEARS)
const TITLES = ['원장님께 보고할 내용', '하루에 몇 건 했나', '치료마다 하루 평균', '요일마다 하루 평균', '환자가 몰리는 날에도 느나', '하루 치료량 성적표']
const copied: string[] = []

function bookOf({ rows = YEARS, codes = CODES, blank = [], last = END }: { rows?: typeof YEARS; codes?: typeof CODES; blank?: readonly string[]; last?: string } = {}) {
  const sales = madeSaved(rows, blank)
  const span = rxSpanOf(sales, last)!
  return makeDaily(sales, span, madeCounts(codes.filter(([day]) => !blank.includes(day))), madeTotals(codes, orderRange(span)))
}
const BOOK = bookOf()
const VIEW = dailyView(BOOK, groupUnit(RX_GROUPS))
const Q = periodOf(BOOK, 3)!

function draw(over: Partial<DailyPaneProps> = {}, daily: Partial<DailyPaneProps['daily']> = {}) {
  const onToast = vi.fn()
  const retry = vi.fn()
  render(<DailyPane daily={{ state: 'ready', book: BOOK, names: RX_NAMES, retry, ...daily }} groups={RX_GROUPS} hospitalName="가짜정형외과" onToast={onToast} {...over} />)
  return { onToast, retry }
}
const card = (name: string) => screen.getByRole('region', { name })
const rowOf = (name: string, title: string) => within(card(title)).getByRole('row', { name: (label) => label.startsWith(name) })
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((one) => one.textContent)
const heads = (title: string) => within(card(title)).getAllByRole('columnheader').map((one) => one.textContent)
const pick = (group: string, name: string) => fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('button', { name }))
const one = (n: number) => (Math.trunc(Math.abs(n) * 10 + 1e-9) / 10).toFixed(1)

beforeEach(() => {
  copied.length = 0
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => void copied.push(text) } })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('REQ-21301 읽는 중 · 실패 · 없음 · 칸 여섯', () => {
  it('AC-21301.3 저마다 정해 둔 글을 보인다', () => {
    draw({}, { state: 'reading', book: null })
    expect(screen.getByRole('status').textContent).toBe('읽는 중이에요')
    cleanup()
    const { retry } = draw({}, { state: 'failed', book: null })
    expect(screen.getByRole('alert').textContent).toContain('E-STATS-READ-FAILED')
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(retry).toHaveBeenCalledTimes(1)
    cleanup()
    draw({}, { book: null })
    expect(screen.getByText('아직 저장된 처방 숫자가 없어요')).toBeTruthy()
    cleanup()
    draw({}, { book: bookOf({ codes: [] }) })
    expect(screen.getByText('아직 저장된 처방 숫자가 없어요')).toBeTruthy()
    cleanup()
    const rows = YEARS.filter(({ date }) => date >= '2026-12-01')
    draw({}, { book: bookOf({ rows, codes: CODES.filter(([day]) => day >= '2026-12-01') }) })
    expect(screen.getByText('한 달이 끝나고 다 저장되면 보여요')).toBeTruthy()
    expect(screen.queryAllByRole('region')).toEqual([])
  })

  it('AC-21301.1 칸은 여섯이고 끝난 3달 · 묶음 · 금액이 가장 큰 치료로 시작한다', () => {
    draw()
    expect(screen.getAllByRole('region').map((one) => document.getElementById(one.getAttribute('aria-labelledby')!)!.textContent)).toEqual(TITLES)
    expect(screen.getByRole('button', { name: '끝난 3달' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '묶음' }).getAttribute('aria-pressed')).toBe('true')
    expect((screen.getByRole('combobox', { name: '볼 치료' }) as HTMLSelectElement).selectedOptions[0]!.textContent).toBe('도수치료')
    expect(screen.getByText(`2026년 9월 ~ 11월 · 진료한 날 ${Q.at.length}일`)).toBeTruthy()
  })

  it('AC-21301.4 묶음이 없으면 단추 없이 처방 하나씩이고, 묶음으로 볼 때는 묶음에 없는 처방을 어디서 보는지 적는다', () => {
    draw()
    expect(screen.getByText(/묶음에 넣지 않은 처방은 \[처방 하나씩\]에서 볼 수 있어요/)).toBeTruthy()
    expect(screen.queryByText(/코드가 특이해 합친 처방|묶음에 없는 처방/)).toBeNull()
    pick('나눌 단위', '처방 하나씩')
    expect(screen.queryByText(/묶음에 넣지 않은 처방/)).toBeNull()
    expect(rowOf('도수치료 30분 (MT030)', '치료마다 하루 평균')).toBeTruthy()
    cleanup()
    for (const groups of [null, []]) {
      draw({ groups })
      expect(screen.queryByRole('group', { name: '나눌 단위' })).toBeNull()
      expect(rowOf('도수치료 30분 (MT030)', '치료마다 하루 평균')).toBeTruthy()
      cleanup()
    }
    draw({ groups: [{ id: 'x', name: '안 쓰는 묶음', codes: ['NOPE9'], sortOrder: 0 }] })
    expect(screen.getByText('묶음에 든 처방이 아직 없어요. [처방 하나씩]을 눌러 보세요')).toBeTruthy()
    pick('나눌 단위', '처방 하나씩')
    expect(screen.getAllByRole('region')).toHaveLength(6)
  })

  it('AC-21301.3 코드가 특이해 합친 처방뿐이면 처방 숫자가 없다고 적는다(없는 단추를 누르라고 하지 않는다)', () => {
    const codes = CODES.map(([day, , count, amount]) => [day, '_REST', count, amount] as (typeof CODES)[number])
    for (const groups of [null, RX_GROUPS]) {
      draw({ groups }, { book: bookOf({ codes }) })
      expect(screen.getByText('아직 저장된 처방 숫자가 없어요')).toBeTruthy()
      cleanup()
    }
  })

  it('AC-21302.2 볼 기간을 하루도 모르면 0으로 그리지 않고 어디서 채우는지 적는다. 성적표는 그대로 보인다', () => {
    const blank = YEARS.filter(({ date, visits }) => date >= '2026-11-01' && date <= '2026-11-30' && visits !== 0).map(({ date }) => date)
    draw({}, { book: bookOf({ blank }) })
    pick('볼 기간', '끝난 1달')
    expect(screen.getByText('이 기간은 처방을 아는 날이 없어요. 위 [비트와 맞춰 보기]에서 그 달을 맞춰 주세요.')).toBeTruthy()
    expect(screen.getAllByRole('region')).toEqual([card('하루 치료량 성적표')])
    expect(screen.queryByRole('combobox', { name: '볼 치료' })).toBeNull()
    pick('볼 기간', '끝난 3달')
    expect(screen.getAllByRole('region')).toHaveLength(6)
    cleanup()
    // 한 달 내내 쉰 의원
    const rows = YEARS.map((row) => (row.date.startsWith('2026-11') ? closedRow(row.date) : row))
    draw({}, { book: bookOf({ rows, codes: CODES.filter(([day]) => !day.startsWith('2026-11')) }) })
    pick('볼 기간', '끝난 1달')
    expect(screen.getByText('이 기간에는 진료한 날이 없어요')).toBeTruthy()
  })

  it('AC-21302.2 작년 같은 때에만 모르는 날이 있으면 며칠인지 적는다', () => {
    draw({}, { book: bookOf({ blank: ['2025-10-07', '2025-10-08'] }) })
    expect(screen.getByText('작년 같은 때는 처방을 모르는 날이 2일 있어 견주지 않아요.')).toBeTruthy()
    expect(screen.queryByText(/은 뺐어요/)).toBeNull()
  })

  it('AC-21302.2 모르는 날을 뺐으면 며칠인지 적고 작년 칸이 비어 있다', () => {
    draw({}, { book: bookOf({ blank: ['2026-10-07', '2026-10-08'] }) })
    expect(screen.getByText('처방을 모르는 날 2일은 뺐어요. 작년 같은 때와는 견주지 않아요.')).toBeTruthy()
    expect(cells(rowOf('도수치료', '치료마다 하루 평균')).slice(1, 3)).toEqual(['–', '–'])
  })
})

describe('REQ-21303 치료마다 하루 평균', () => {
  it('AC-21303.1 셈과 같은 숫자가 줄마다 나오고 내원이 맨 위다. 볼 기간을 바꾸면 따라 바뀐다', () => {
    draw()
    const title = '치료마다 하루 평균'
    expect(heads(title)).toEqual(['치료', '하루 평균', '작년 같은 때', '달라진 %', '가장 많이 한 날', '하루 평균은 그 몇 %', '한 건도 없던 날'])
    const body = within(card(title)).getAllByRole('row').slice(1)
    const { head, rows } = averageView(VIEW, Q)
    expect(body.map((row) => within(row).getByRole('rowheader').textContent)).toEqual([head, ...rows].map(({ name }) => name))
    ;[head, ...rows].forEach((want, i) => {
      const [y, m, d] = want.best!.day.split('-').map(Number)
      const day = `${m}월 ${d}일(${'일월화수목금토'[new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay()]})`
      const rate = `${want.rate! > 0 ? '▲ +' : want.rate! < 0 ? '▼ −' : ''}${one(want.rate!)}%`
      expect(cells(body[i]!)).toEqual([`${one(want.avg!)}건`, `${one(want.ago!)}건`, rate, `${want.best!.count}건${day}`, `${one(want.share!)}%`, `${want.zero}일`])
    })
    pick('볼 기간', '끝난 1달')
    const month = averageView(VIEW, periodOf(BOOK, 1)!).rows[0]!
    expect(cells(rowOf('도수치료', title))[0]).toBe(`${one(month.avg!)}건`)
    expect(screen.getByText(/^2026년 11월 · 진료한 날/)).toBeTruthy()
  })

  it('AC-21303.2 열다섯 넘으면 나머지가 몇 가지인지 적고 [표 복사]에는 모두 들어간다', async () => {
    const { onToast } = draw()
    pick('나눌 단위', '처방 하나씩')
    const { rows, more } = averageView(dailyView(BOOK, codeUnit(RX_NAMES)), Q)
    expect(within(card('치료마다 하루 평균')).getAllByRole('row')).toHaveLength(2 + 15)
    expect(within(card('치료마다 하루 평균')).getByText(new RegExp(`그 밖 ${more.length}가지는 \\[표 복사\\]에 들어 있어요`))).toBeTruthy()
    await act(async () => fireEvent.click(within(card('치료마다 하루 평균')).getByRole('button', { name: '표 복사' })))
    expect(copied[0]!.split('\n')).toHaveLength(2 + rows.length + more.length)
    expect(onToast).toHaveBeenCalledWith('표를 복사했어요. 엑셀에 붙여 넣으세요')
  })
})

describe('REQ-21304 요일마다', () => {
  it('AC-21304.1 · AC-21304.2 요일마다 숫자와 며칠인지, 최고 · 최저가 읽힌다', () => {
    draw()
    const title = '요일마다 하루 평균'
    const view = weekdayView(VIEW, Q, 'avg')
    expect(heads(title)).toEqual(['치료', ...view.columns.map(({ name, days }) => `${name}${days}일`)])
    const shock = view.rows.find(({ name }) => name === '충격파')!
    const row = rowOf('충격파', title)
    expect(cells(row)).toEqual(shock.values.map((value, i) => `${one(value!)}${shock.high.includes(i) ? '최고' : shock.low.includes(i) ? '최저' : ''}`))
    expect(within(row).getByText('최저').closest('td')!.textContent).toBe('0.0최저')
    expect(rowOf('내원', title)).toBeTruthy()
    pick('요일 숫자', '내원 100건당')
    expect(within(card(title)).queryByRole('row', { name: /^내원/ })).toBeNull()
    expect(cells(rowOf('주사', title))[0]).toContain(one(weekdayView(VIEW, Q, 'per').rows.find(({ name }) => name === '주사')!.values[0]!))
  })
})

describe('REQ-21305 환자가 몰리는 날', () => {
  it('AC-21305.1 묶음마다 하루 평균과 몇 배인지 나온다', () => {
    draw()
    const title = '환자가 몰리는 날에도 느나'
    const crowd = crowdView(VIEW, Q)!
    expect(heads(title)).toEqual(['치료', ...crowd.groups.map(({ name, min, max, days }) => `${name}내원 ${min}~${max}건 · ${days}일`), '붐비는 날은 한산한 날의'])
    for (const want of [crowd.head, ...crowd.rows]) expect(cells(rowOf(want.name, title))).toEqual([...want.values.map((n) => one(n)), `${one(want.times!)}배`])
  })

  it('AC-21305.2 나눌 수 없으면 까닭을 적는다', () => {
    const rows = YEARS.map((row) => (row.visits === 0 ? row : { ...row, visits: 50 }))
    draw({}, { book: bookOf({ rows }) })
    expect(within(card('환자가 몰리는 날에도 느나')).getByText('진료한 날이 더 모이면 보여요')).toBeTruthy()
  })
})

describe('REQ-21306 하루 치료량 성적표', () => {
  it('AC-21306.1 · AC-21306.2 13달, 덜 끝난 달 꼬리표, 최고 달, 숫자 셋', async () => {
    draw()
    const title = '하루 치료량 성적표'
    expect(heads(title).slice(0, 3)).toEqual(['치료', '26년 12월24일까지', '26년 11월'])
    expect(heads(title)).toHaveLength(14)
    const row = dailyGrid(VIEW, 'avg').rows[0]!
    const months = dailyGrid(VIEW, 'avg').months
    expect(cells(rowOf(row.name, title))).toEqual(row.values.map((n, i) => `${one(n!)}${months[i]!.month === row.peak ? '최고' : ''}`))
    pick('성적표 숫자', '한 건도 없던 날')
    expect(cells(rowOf('충격파', title))).toEqual(dailyGrid(VIEW, 'zero').rows.find(({ name }) => name === '충격파')!.values.map(String))
    pick('성적표 숫자', '가장 많은 날')
    await act(async () => fireEvent.click(within(card(title)).getByRole('button', { name: '표 복사' })))
    expect(copied[0]!.split('\n')[0]).toBe(`치료\t2026-12 (24일까지)\t${months.slice(1).map(({ month }) => month).join('\t')}`)
  })

  it('AC-21306.1 하루도 모르는 달은 –이고 며칠을 모르는지 적는다', () => {
    const blank = YEARS.filter(({ date, visits }) => date.startsWith('2026-10') && visits !== 0).map(({ date }) => date)
    draw({}, { book: bookOf({ blank }) })
    expect(heads('하루 치료량 성적표')[3]).toBe(`26년 10월모르는 날 ${blank.length}일`)
    expect(cells(rowOf('도수치료', '하루 치료량 성적표'))[2]).toBe('–')
  })
})

describe('REQ-21307 하루에 몇 건 했나 · REQ-21308 보고할 내용', () => {
  it('AC-21307.1 · AC-21307.2 고른 치료의 막대와 가장 많이 한 다섯 날이 나온다', () => {
    draw()
    const title = '하루에 몇 건 했나'
    const check = (key: string) => {
      const { bins, top } = detailOf(VIEW, key, Q)
      const [bars, days] = within(card(title)).getAllByRole('list')
      expect(within(bars!).getAllByRole('listitem').map((one) => one.textContent)).toEqual(bins.map(({ from, to, days }) => `${from === to ? `${from}건` : `${from}~${to}건`}${days}일`))
      expect(within(days!).getAllByRole('listitem').map((one) => one.textContent)).toEqual(top.map(({ day, count, visits }) => expect.stringMatching(new RegExp(`^${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일\\(.\\)${count}건내원 ${visits}건$`))))
    }
    check(VIEW.rows[0]!.key)
    const shock = VIEW.rows.find(({ name }) => name === '충격파')!
    fireEvent.change(screen.getByRole('combobox', { name: '볼 치료' }), { target: { value: shock.key } })
    check(shock.key)
    expect(within(card(title)).getByText('충격파 · 2026년 9월 ~ 11월')).toBeTruthy()
  })

  it('AC-21308.1 · AC-21308.2 고른 치료로 만든 글이 나오고 병원 이름 · 끝 날과 함께 복사된다', async () => {
    const { onToast } = draw()
    const said = () => within(card('원장님께 보고할 내용')).getAllByRole('listitem').map((one) => one.textContent)
    expect(said()).toEqual(talkDaily(VIEW, VIEW.rows[0]!.key, Q))
    const shock = VIEW.rows.find(({ name }) => name === '충격파')!
    fireEvent.change(screen.getByRole('combobox', { name: '볼 치료' }), { target: { value: shock.key } })
    pick('볼 기간', '끝난 12달')
    const lines = talkDaily(VIEW, shock.key, periodOf(BOOK, 12)!)
    expect(said()).toEqual(lines)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '글 복사' })))
    expect(copied).toEqual([['가짜정형외과 · 2026년 11월 30일까지', ...lines.map((line) => `· ${line}`)].join('\n')])
    expect(onToast).toHaveBeenCalledWith('글을 복사했어요')
  })

  it('AC-21307.1 단위를 바꿔 고른 치료가 없으면 첫 치료로 돌아간다', () => {
    draw()
    fireEvent.change(screen.getByRole('combobox', { name: '볼 치료' }), { target: { value: VIEW.rows[1]!.key } })
    pick('나눌 단위', '처방 하나씩')
    expect((screen.getByRole('combobox', { name: '볼 치료' }) as HTMLSelectElement).value).toBe(dailyView(BOOK, codeUnit(RX_NAMES)).rows[0]!.key)
  })
})
