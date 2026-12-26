// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { againPair, againShown, freshIn, makeAgain, monthIn, type AgainBook } from '@/lib/revenue/deep/again/book'
import { madeCame, madeDayRows } from '@/lib/revenue/deep/again/fixture'
import { monthsTsv, monthsView, stepsOf, weekdayTsv, weekdayView } from '@/lib/revenue/deep/again/fresh'
import { againGrid, againItems, gridTsv, rxTsv, rxView } from '@/lib/revenue/deep/again/rx'
import { talkAgain } from '@/lib/revenue/deep/again/talk'
import { toDeepDays } from '@/lib/revenue/deep/days'
import { madeYears } from '@/lib/revenue/deep/fixture'
import { RX_GROUPS } from '@/lib/revenue/deep/rx/fixture'
import type { AgainWindow } from '@/types/payload'
import { AgainPane, type AgainPaneProps } from './AgainPane'

// 깊이 보기 [재방문] 화면(specs/stats-deep-again TASK-2): 칸 여섯 · 고르기 · 글 · 복사. 처방 이름과 숫자는 모두 지어낸 값이다

const LAST = '2026-12-24'
const YEARS = madeYears({ from: '2024-10-01' })
const DAYS = toDeepDays(YEARS, [])
const ROWS = madeDayRows(madeCame(YEARS), LAST)
const BOOK = makeAgain(DAYS, LAST, ROWS)
const without = (...days: readonly string[]) => makeAgain(DAYS, LAST, ROWS.filter(({ day }) => !days.includes(day)))
const CODES = RX_GROUPS.flatMap(({ codes }) => codes)
const ITEMS = againItems(BOOK, CODES)
const PAIR = againPair(BOOK, '2026-10', 'year', 30)
const TITLES = ['원장님께 보고할 내용', '며칠 만에 다시 왔나', '신환이 다시 왔나', '처음 온 요일마다', '처방을 시작한 분이 또 받았나', '또 받은 비율 성적표']
const [TALK, STEPS, MONTHS, WEEK, RX, GRID] = TITLES as [string, string, string, string, string, string]
const copied: string[] = []

function draw(over: Partial<AgainPaneProps> = {}, again: Partial<AgainPaneProps['again']> = {}) {
  const onToast = vi.fn()
  const retry = vi.fn()
  render(<AgainPane again={{ state: 'ready', book: BOOK, retry, ...again }} groups={RX_GROUPS} hospitalName="가짜정형외과" onToast={onToast} {...over} />)
  return { onToast, retry }
}
const card = (name: string) => screen.getByRole('region', { name })
const titles = () => screen.getAllByRole('region').map((one) => document.getElementById(one.getAttribute('aria-labelledby')!)!.textContent)
const rowOf = (name: string, title: string) => within(card(title)).getByRole('row', { name: (label) => label.startsWith(name) })
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((one) => one.textContent)
const heads = (title: string) => within(card(title)).getAllByRole('columnheader').map((one) => one.textContent)
const names = (title: string) => within(card(title)).getAllByRole('row').slice(1).map((row) => within(row).getByRole('rowheader').textContent)
const pick = (group: string, name: string) => fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('button', { name }))
const choose = (name: string, value: string) => fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } })
const count = (n: number) => n.toLocaleString('ko-KR')
const one = (n: number) => (Math.trunc(Math.abs(n) * 10 + 1e-9) / 10).toFixed(1)
const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '')
const people = (n: number | null) => (n === null ? '–' : `${count(n)}명`)
const rate = (n: number | null) => (n === null ? '–' : `${one(n)}%`)
const gap = (n: number | null) => (n === null ? '–' : `${sign(n)}${one(n)}%p`)
const signed = (n: number | null) => (n === null ? '–' : `${sign(n)}${count(Math.abs(n))}명`)
const monthName = (month: string) => `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`
const copy = async (title: string) => act(async () => void fireEvent.click(within(card(title)).getByRole('button', { name: '표 복사' })))

beforeEach(() => {
  copied.length = 0
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => void copied.push(text) } })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('REQ-21501 읽는 중 · 실패 · 없음 · 칸 여섯', () => {
  it('AC-21501.3 저마다 정해 둔 글을 보인다', () => {
    draw({}, { state: 'reading', book: null })
    expect(screen.getByRole('status').textContent).toBe('읽는 중이에요')
    cleanup()
    const { retry } = draw({}, { state: 'failed', book: null })
    expect(screen.getByRole('alert').textContent).toContain('E-STATS-READ-FAILED')
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(retry).toHaveBeenCalledTimes(1)
    cleanup()
    for (const book of [null, makeAgain(DAYS, LAST, []), makeAgain([], LAST, [])]) {
      draw({}, { book })
      expect(screen.getByText('아직 볼 수 있는 달이 없어요. 비트 PC에서 통계를 불러오면 보여요')).toBeTruthy()
      expect(screen.queryAllByRole('region')).toEqual([])
      cleanup()
    }
  })

  it('AC-21501.1 · AC-21501.4 칸은 여섯이고 30일 · 다 지난 가장 새 달 · 작년 같은 달 · 묶음에 든 처방으로 시작한다', () => {
    draw()
    expect(titles()).toEqual(TITLES)
    for (const [group, name] of [['며칠 안에', '30일'], ['견줄 때', '작년 같은 달'], ['볼 처방', '묶음에 든 처방'], ['성적표 숫자', '또 받은 %']] as const)
      expect(within(screen.getByRole('group', { name: group })).getByRole('button', { name }).getAttribute('aria-pressed'), group).toBe('true')
    const month = screen.getByRole('combobox', { name: '볼 달' }) as HTMLSelectElement
    expect([month.value, month.options.length, month.options[0]!.textContent]).toEqual(['2026-10', 13, '2026년 11월 (12월 31일부터)'])
    const line = freshIn(PAIR.month, 30)!
    expect(screen.getByText(`2026년 10월 · 신환 ${count(line.fresh)}명 · 30일 안에 다시 온 신환 ${count(line.back)}명`)).toBeTruthy()
    expect(screen.getByText('2026년 11월은 30일이 다 지나는 12월 31일부터 볼 수 있어요.')).toBeTruthy()
    // 덜 끝난 달은 끝나자마자가 아니라 고른 날 수까지 지나야 보인다
    expect(screen.getByText(/^끝난 달만 담았어요\. 12월은 30일이 다 지나는 1월 31일부터 보여요\. 다시 온 분은/)).toBeTruthy()
    pick('며칠 안에', '7일')
    expect(screen.getByText(/12월은 7일이 다 지나는 1월 8일부터 보여요\./)).toBeTruthy()
  })

  it('AC-21501.4 날 수를 바꾸면 여섯 칸이 모두 그 날 수로 바뀌고, 안 고른 달은 그 날 수로 볼 수 있는 가장 새 달이 된다', () => {
    draw()
    pick('며칠 안에', '7일')
    expect((screen.getByRole('combobox', { name: '볼 달' }) as HTMLSelectElement).value).toBe('2026-11')
    expect(screen.queryByText(/다 지나는 .*볼 수 있어요/)).toBeNull()
    const pair = againPair(BOOK, '2026-11', 'year', 7)
    expect(within(card(TALK)).getAllByRole('listitem').map((line) => line.textContent)).toEqual(talkAgain(BOOK, ITEMS, pair, true))
    expect(within(card(STEPS)).getAllByRole('listitem')).toHaveLength(2)
    expect(cells(rowOf('2026년 11월', MONTHS))[1]).toBe(people(freshIn(pair.month, 7)!.back))
    expect(cells(rowOf('전체', WEEK))[1]).toBe(people(weekdayView(BOOK, 7).head.back))
    expect(names(RX)).toEqual(rxView(ITEMS, pair).rows.map(({ name }) => name))
    expect(cells(rowOf('체외충격파', GRID))[0]).not.toBe('–')
    // 고른 달은 날 수를 바꿔도 그대로다
    choose('볼 달', '2026-05')
    pick('며칠 안에', '14일')
    expect((screen.getByRole('combobox', { name: '볼 달' }) as HTMLSelectElement).value).toBe('2026-05')
  })
})

describe('REQ-21502 볼 수 없는 달', () => {
  it('AC-21502.1 · AC-21502.2 볼 달이 비어 있으면 까닭과 달마다 보는 세 칸만 보인다', () => {
    draw({}, { book: without('2026-09-16') })
    choose('볼 달', '2026-09')
    expect(screen.getByText('2026년 9월 숫자가 비어 있어요. 통계에서 그 달을 다시 불러오면 보여요.')).toBeTruthy()
    expect(titles()).toEqual([MONTHS, WEEK, GRID])
    expect(names(MONTHS)[2]).toBe('2026년 9월저장 안 됨')
    expect(cells(rowOf('2026년 9월', MONTHS))).toEqual(Array(8).fill('–'))
    expect(heads(GRID).slice(1, 4)).toEqual(['26년 11월12월 31일부터', '26년 10월', '26년 9월저장 안 됨'])
    choose('볼 달', '2026-11')
    expect(screen.getByText('2026년 11월은 아직 30일이 다 안 지났어요. 12월 31일부터 볼 수 있어요.')).toBeTruthy()
    choose('볼 달', '2026-10')
    expect(titles()).toEqual(TITLES)
  })

  it('AC-21502.2 하루 숫자와 다른 달은 맞추는 길을 함께 알린다', () => {
    const wrong = ROWS.map((row) => (row.day === '2026-10-14' ? { ...row, totals: { ...row.totals, patients: row.totals.patients + 1 } } : row))
    draw({}, { book: makeAgain(DAYS, LAST, wrong) })
    choose('볼 달', '2026-10')
    expect(screen.getByText('2026년 10월 숫자가 비어 있어요. 통계에서 그 달을 다시 불러오면 보여요. 그래도 비어 있으면 위 [비트와 맞춰 보기]에서 그 달을 맞춰 주세요.')).toBeTruthy()
    expect(within(screen.getByRole('combobox', { name: '볼 달' })).getAllByRole('option')[1]!.textContent).toBe('2026년 10월 (다시 불러올 달)')
  })

  it('AC-21502.4 앞 달 숫자 없이 저장된 달은 처방 칸에만 까닭을 적고 신환 칸은 그대로 보인다', () => {
    // 10월 1일부터 읽어 저장한 줄: 그 앞 방문을 모른다
    const later = new Map(madeDayRows(madeCame(YEARS).filter(({ day }) => day >= '2026-10-01'), LAST).map((row) => [row.day, row]))
    const book = makeAgain(DAYS, LAST, ROWS.map((row) => (row.day >= '2026-10-01' ? { ...row, again: later.get(row.day)!.again } : row)))
    draw({}, { book })
    expect(titles()).toEqual(TITLES)
    expect(within(card(RX)).getByText('2026년 10월은 앞 달 숫자 없이 저장돼서 처방을 시작한 분을 셀 수 없어요. 통계에서 앞 달부터 다시 불러오면 보여요.')).toBeTruthy()
    expect(within(card(RX)).queryByRole('table')).toBeNull()
    expect(heads(GRID).slice(1, 4)).toEqual(['26년 11월12월 31일부터', '26년 10월다시 불러올 달', '26년 9월'])
    expect(cells(rowOf('체외충격파', GRID)).slice(0, 2)).toEqual(['–', '–'])
    expect(cells(rowOf('2026년 10월', MONTHS))[1]).toBe(people(freshIn(PAIR.month, 30)!.back))
    // 견줄 달만 그러면 볼 달 숫자는 보이고 견줌만 –다
    pick('며칠 안에', '14일')
    choose('볼 달', '2026-11')
    pick('견줄 때', '앞 달')
    expect(within(card(RX)).getByText(/앞 달\(2026년 10월\)은 앞 달 숫자 없이 저장돼서 견주지 않아요\./)).toBeTruthy()
    expect(cells(rowOf('체외충격파', RX))[1]).toBe('–')
    expect(within(card(RX)).queryByText(/섞여 저장된/)).toBeNull()
  })

  it('AC-21507.1 처방을 셀 수 있는 달이 하나도 없으면 시작한 분이 없다고 하지 않는다', () => {
    // 11월부터 저장한 의원: 30일로는 볼 수 있는 달이 아직 없다
    const some = YEARS.filter(({ date }) => date >= '2026-10-01')
    draw({}, { book: makeAgain(toDeepDays(some, []), LAST, madeDayRows(madeCame(some), LAST).filter(({ day }) => day >= '2026-11-01')) })
    expect(within(card(GRID)).getByText('아직 처방을 시작한 분을 셀 수 있는 달이 없어요')).toBeTruthy()
    expect(within(card(GRID)).queryByText(/시작한 분이 없어요/)).toBeNull()
  })

  it('AC-21502.3 비율을 안 보이는 까닭을 적는다', () => {
    draw()
    expect(screen.getByText(/신환이나 시작한 분이 10명보다 적으면 한두 분에 크게 흔들려서 비율과 한 분 평균은 –로 보여요/)).toBeTruthy()
  })
})

describe('REQ-21503 신환이 다시 왔나', () => {
  it.each([['작년 같은 달', 'year'], ['앞 달', 'month']] as const)('AC-21503.1 · AC-21503.2 셈과 같은 숫자가 나오고 최고 · 최저 꼬리표가 붙는다(%s)', (name, against) => {
    draw()
    pick('견줄 때', name)
    expect(heads(MONTHS)).toEqual(['달', '신환', '다시 온 신환30일 안', '다시 온 %', `${name} %`, '차이', '달라진 수다시 온 신환', '신환 수', '다시 온 비율'])
    const { rows, high, low } = monthsView(BOOK, against, 30)
    expect(names(MONTHS)).toEqual(rows.map(({ month }, i) => `${monthName(month)}${i === 0 ? '12월 31일부터' : ''}`))
    for (const row of rows)
      expect(cells(rowOf(monthName(row.month), MONTHS)), row.month).toEqual([
        people(row.fresh),
        people(row.back),
        `${rate(row.rate)}${high.includes(row.month) ? '최고' : ''}${low.includes(row.month) ? '최저' : ''}`,
        rate(row.agoRate),
        gap(row.gap),
        signed(row.diff),
        ...[0, 1].map((i) => signed(row.parts === null ? null : row.parts[i]!)),
      ])
    expect(high.length + low.length).toBeGreaterThan(1)
  })
})

describe('REQ-21504 며칠 만에 다시 왔나', () => {
  const lines = () => within(card(STEPS)).getAllByRole('listitem').map((line) => line.textContent)
  const steps = (month: string, win: AgainWindow) => stepsOf(freshIn(monthIn(BOOK, month), win), win)!

  it('AC-21504.1 볼 달과 견줄 때가 함께 나오고, 견줄 달을 못 쓰면 까닭을 적는다', () => {
    draw()
    const [now, ago] = [steps('2026-10', 30), steps('2025-10', 30)]
    expect(lines()).toEqual(now.map(({ name, people: n, share }, i) => `${name}26년 10월${people(n)}${rate(share)}25년 10월${people(ago[i]!.people)}${rate(ago[i]!.share)}`))
    cleanup()
    draw({}, { book: without('2025-10-15') })
    expect(lines()).toEqual(now.map(({ name, people: n, share }) => `${name}26년 10월${people(n)}${rate(share)}`))
    expect(within(card(STEPS)).getByText('작년 같은 달(2025년 10월) 숫자가 비어 있어 견주지 않아요')).toBeTruthy()
    expect(screen.getAllByText('작년 같은 달(2025년 10월) 숫자가 비어 있어 견주지 않아요.')).toHaveLength(1)
  })
})

describe('REQ-21505 처음 온 요일마다', () => {
  it('AC-21505.1 · AC-21505.2 전체가 맨 위이고 셈과 같은 숫자가 나오며, 최고 · 최저가 읽힌다', () => {
    draw()
    expect(heads(WEEK)).toEqual(['처음 온 요일', '신환', '다시 온 신환', '다시 온 %', '앞 1년 %', '차이'])
    const { head, rows } = weekdayView(BOOK, 30)
    expect(names(WEEK)).toEqual(['전체', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'])
    for (const row of [head, ...rows])
      expect(cells(rowOf(row.name, WEEK))).toEqual([people(row.fresh), people(row.back), `${rate(row.rate)}${row.mark === null ? '' : row.mark === 'high' ? '최고' : '최저'}`, rate(row.agoRate), gap(row.gap)])
    expect(within(card(WEEK)).getByText('2025년 11월 ~ 2026년 10월에 처음 온 분')).toBeTruthy()
    expect(within(card(WEEK)).queryByText(/더했어요|견주지 않았어요/)).toBeNull()
  })

  it('AC-21505.2 못 쓰는 달이 있으면 몇 달을 더했는지, 앞 1년이 모자라면 견주지 않았다고 적는다', () => {
    draw({}, { book: without('2026-03-11', '2025-05-13') })
    expect(within(card(WEEK)).getByText(/12달 가운데 숫자를 아는 11달만 더했어요\. 앞 1년에 숫자가 비어 있는 달이 있어 앞 1년과는 견주지 않았어요\./)).toBeTruthy()
    expect(cells(rowOf('전체', WEEK)).slice(3)).toEqual(['–', '–'])
  })
})

describe('REQ-21506 처방을 시작한 분이 또 받았나', () => {
  const check = (items = ITEMS) => {
    const { rows } = rxView(items, PAIR)
    expect(names(RX)).toEqual(rows.map(({ name }) => name))
    const each = (n: number | null) => (n === null ? '–' : `${one(n)}번`)
    for (const { name, now, ago, gap: moved } of rows)
      expect(cells(rowOf(name, RX)), name).toEqual([people(now.starts), people(ago.starts), people(now.back), people(ago.back), rate(now.rate), rate(ago.rate), gap(moved), each(now.each), each(ago.each)])
  }

  it('AC-21506.1 · AC-21506.2 묶음에 든 처방과 모든 처방을 바꿔 보고 셈과 같은 숫자가 나온다', () => {
    draw()
    const both = (name: string) => [`${name}26년 10월`, `${name}25년 10월`]
    expect(heads(RX)).toEqual(['처방', ...both('시작한 분'), ...both('또 받은 분'), ...both('또 받은 %'), '차이', ...both('한 분이 더 받은 횟수')])
    check()
    expect(names(RX)).not.toContain('표층열 치료 (MM010)')
    pick('볼 처방', '모든 처방')
    check(againItems(BOOK, null))
    expect(names(RX)).toContain('표층열 치료 (MM010)')
    expect(names(GRID)).toContain('표층열 치료 (MM010)')
    expect(within(card(RX)).getByText(/다른 처방 코드로 바꿔 받으면 또 받은 것으로 세지 않아요/)).toBeTruthy()
  })

  it('AC-21506.2 묶음이 없으면 단추 없이 모든 처방이고, 안 쓰는 묶음뿐이면 모든 처방을 눌러 보라고 한다', () => {
    for (const groups of [null, []]) {
      draw({ groups })
      expect(screen.queryByRole('group', { name: '볼 처방' })).toBeNull()
      expect(names(RX)).toContain('표층열 치료 (MM010)')
      cleanup()
    }
    draw({ groups: [{ id: 'x', name: '안 쓰는 묶음', codes: ['NOPE9'], sortOrder: 0 }] })
    for (const title of [RX, GRID]) expect(within(card(title)).getByText('묶음에 든 처방을 시작한 분이 없어요. [모든 처방]을 눌러 보세요')).toBeTruthy()
    pick('볼 처방', '모든 처방')
    expect(names(GRID)).toContain('표층열 치료 (MM010)')
  })

  it('AC-21506.2 대문자 · 소문자가 섞여 못 세는 처방은 –이고 까닭을 적는다', () => {
    const mixed = ROWS.map((row) => (row.day === '2026-10-15' ? { ...row, rx: row.rx.map((line) => ({ ...line, code: line.code.toLowerCase() })), again: { ...row.again!, rx: row.again!.rx.map((line) => ({ ...line, code: line.code.toLowerCase() })) } } : row))
    draw({}, { book: makeAgain(DAYS, LAST, mixed) as AgainBook })
    expect(cells(rowOf('체외충격파', RX))[0]).toBe('–')
    expect(within(card(RX)).getByText(/처방 코드가 대문자 · 소문자로 섞여 저장된 처방은 이어서 셀 수 없어 –로 보여요/)).toBeTruthy()
    cleanup()
    draw()
    expect(within(card(RX)).queryByText(/섞여 저장된/)).toBeNull()
  })
})

describe('REQ-21507 또 받은 비율 성적표', () => {
  it('AC-21507.1 숫자 셋을 바꿔 보고 최고 달이 읽힌다. 볼 달을 바꿔도 고른 숫자가 남는다', () => {
    draw()
    expect(heads(GRID)).toHaveLength(14)
    const check = (name: string, measure: 'rate' | 'starts' | 'each') => {
      pick('성적표 숫자', name)
      const { rows } = againGrid(BOOK, ITEMS, measure, 30)
      const text = (n: number) => (measure === 'starts' ? count(n) : one(n))
      expect(names(GRID)).toEqual(rows.map((row) => row.name))
      for (const row of rows) expect(cells(rowOf(row.name, GRID)), row.name).toEqual(row.values.map((n, i) => `${n === null ? '–' : text(n)}${row.peaks.includes(i) ? '최고' : ''}`))
    }
    check('또 받은 %', 'rate')
    check('시작한 분', 'starts')
    check('더 받은 횟수', 'each')
    for (const month of ['2026-11', '2026-05']) {
      choose('볼 달', month)
      expect(within(card(GRID)).getByRole('button', { name: '더 받은 횟수' }).getAttribute('aria-pressed')).toBe('true')
    }
    expect(againShown(BOOK)).toHaveLength(13)
  })
})

describe('REQ-21508 보고할 내용 · 복사', () => {
  it('AC-21508.1 · AC-21508.2 다른 칸과 같은 숫자로 만든 글이 병원 이름 · 끝 날과 함께 복사된다', async () => {
    const { onToast } = draw()
    const lines = talkAgain(BOOK, ITEMS, PAIR, true)
    expect(within(card(TALK)).getAllByRole('listitem').map((line) => line.textContent)).toEqual(lines)
    await act(async () => void fireEvent.click(within(card(TALK)).getByRole('button', { name: '글 복사' })))
    expect(copied).toEqual([['가짜정형외과 · 2026년 10월 31일까지', ...lines.map((line) => `· ${line}`)].join('\n')])
    expect(onToast).toHaveBeenCalledWith('글을 복사했어요')
  })

  it('AC-21508.2 표 넷은 저마다 셈의 표 글을 복사한다', async () => {
    const { onToast } = draw()
    for (const title of [MONTHS, WEEK, RX, GRID]) await copy(title)
    expect(copied).toEqual([monthsTsv(monthsView(BOOK, 'year', 30), 30), weekdayTsv(weekdayView(BOOK, 30), 30), rxTsv(rxView(ITEMS, PAIR), PAIR), gridTsv(againGrid(BOOK, ITEMS, 'rate', 30))])
    expect(onToast).toHaveBeenCalledTimes(4)
  })
})
