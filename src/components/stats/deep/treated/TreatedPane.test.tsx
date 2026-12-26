// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { groupDefs } from '@/components/stats/treatmentView'
import { makeDaily } from '@/lib/revenue/deep/daily/book'
import { madeCounts, madeDaily } from '@/lib/revenue/deep/daily/fixture'
import { toDeepDays } from '@/lib/revenue/deep/days'
import { madeYears } from '@/lib/revenue/deep/fixture'
import { madeSaved, RX_GROUPS } from '@/lib/revenue/deep/rx/fixture'
import { codeItems, figuresOf, makeTreated, monthIn, pairOf, treatedSpan, treatedView } from '@/lib/revenue/deep/treated/book'
import { madeGiven, madePayloads } from '@/lib/revenue/deep/treated/fixture'
import { gridTsv, treatedGrid } from '@/lib/revenue/deep/treated/grid'
import { freshTsv, freshView, peopleTsv, peopleView } from '@/lib/revenue/deep/treated/people'
import { reasonsTsv, reasonView } from '@/lib/revenue/deep/treated/reasons'
import { talkTreated } from '@/lib/revenue/deep/treated/talk'
import { makeWho } from '@/lib/revenue/deep/who/book'
import { madeMonths } from '@/lib/revenue/deep/who/fixture'
import type { StatsRxGroup } from '@/types/rxGroups'
import { groupItems } from './items'
import { TreatedPane, type TreatedPaneProps } from './TreatedPane'

// 깊이 보기 [치료받은 분] 화면(specs/stats-deep-people TASK-2): 칸 여섯 · 고르기 · 글 · 복사. 처방 이름과 숫자는 모두 지어낸 값이다

const LAST = '2026-12-24'
const YEARS = madeYears()
const CODES = madeDaily(YEARS)
const GIVEN = madeGiven(YEARS, CODES)
/** 빼는 처방이 있는 묶음 하나를 더한 저장된 묶음 */
const GROUPS: readonly StatsRxGroup[] = [...RX_GROUPS, { id: 'g4', name: '견인만', codes: ['MM015', 'MM010'], out: ['MM070'], sortOrder: 3 }]
const TITLES = ['원장님께 보고할 내용', '한 달에 몇 번 받았나', '건수가 왜 달라졌나', '치료마다 받은 분', '신환이 처음 온 날 받은 치료', '치료받은 분 성적표']
const [REASONS, PEOPLE, FRESH, GRID] = TITLES.slice(2) as [string, string, string, string]
const copied: string[] = []

/** skip = 저장 안 된 달, plain = 묶음 없이 불러온 달, noCodes = 처방을 모르는 날 */
function bookOf({ skip = [], bare = [], blank = [] }: { skip?: readonly string[]; bare?: readonly string[]; blank?: readonly string[] } = {}) {
  const sales = madeSaved(YEARS, blank)
  const who = makeWho(toDeepDays(sales, []), LAST, madeMonths(YEARS).filter(({ month }) => !skip.includes(month)))
  const counts = madeCounts(CODES.filter(([day]) => !blank.includes(day)))
  const payloads = madePayloads(YEARS, GIVEN, groupDefs(GROUPS)).map((row) => (bare.includes(row.month) ? { ...row, groups: [] } : row))
  return makeTreated(who, payloads, makeDaily(sales, treatedSpan(LAST), counts, []), counts)
}
const BOOK = bookOf()
const VIEW = treatedView(BOOK, groupItems(GROUPS))
const YEAR = pairOf(BOOK, '2026-11', 'year')

function draw(over: Partial<TreatedPaneProps> = {}, treated: Partial<TreatedPaneProps['treated']> = {}) {
  const onToast = vi.fn()
  const retry = vi.fn()
  render(<TreatedPane treated={{ state: 'ready', book: BOOK, retry, ...treated }} groups={GROUPS} hospitalName="가짜정형외과" onToast={onToast} {...over} />)
  return { onToast, retry }
}
const card = (name: string) => screen.getByRole('region', { name })
const rowOf = (name: string, title: string) => within(card(title)).getByRole('row', { name: (label) => label.startsWith(name) })
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((one) => one.textContent)
const heads = (title: string) => within(card(title)).getAllByRole('columnheader').map((one) => one.textContent)
const names = (title: string) => within(card(title)).getAllByRole('row').slice(1).map((row) => within(row).getByRole('rowheader').textContent)
const pick = (group: string, name: string) => fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('button', { name }))
const choose = (name: string, value: string) => fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } })
const count = (n: number) => n.toLocaleString('ko-KR')
const cut = (n: number, digits: number) => (Math.trunc(Math.abs(n) * 10 ** digits + 1e-9) / 10 ** digits).toFixed(digits)
const one = (n: number) => cut(n, 1)
const signed = (n: number, unit: string) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${count(Math.abs(n))}${unit}`
const copy = async (title: string) => act(async () => void fireEvent.click(within(card(title)).getByRole('button', { name: '표 복사' })))

beforeEach(() => {
  copied.length = 0
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => void copied.push(text) } })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('저장된 묶음 → 줄', () => {
  it('AC-21402.2 · AC-21402.3 묶음 열쇠는 불러올 때와 같고, 빼는 처방 · 조건이 남은 묶음만 plain이 아니다. 빈 묶음은 없다', () => {
    const items = groupItems([
      ...GROUPS,
      { id: 'g5', name: '조건', codes: ['CARM1'], cond: [{ code: 'carm1', unless: ['LA222'] }], sortOrder: 4 },
      { id: 'g6', name: '남지 않는 조건', codes: ['CARM1'], cond: [{ code: 'NOPE', unless: ['LA222'] }], sortOrder: 5 },
      { id: 'g7', name: '빈 묶음', codes: [], sortOrder: 6 },
    ])
    expect(items.map(({ name, plain }) => [name, plain])).toEqual([
      ['도수치료', true],
      ['충격파', true],
      ['주사', true],
      ['견인만', false],
      ['조건', false],
      ['남지 않는 조건', true],
    ])
    expect(items.slice(0, 4).map(({ group }) => group)).toEqual(groupDefs(GROUPS).map(({ id }) => id))
    expect(new Set(items.map(({ key }) => key)).size).toBe(6)
  })
})

describe('REQ-21401 읽는 중 · 실패 · 없음 · 칸 여섯', () => {
  it('AC-21401.3 저마다 정해 둔 글을 보인다', () => {
    draw({}, { state: 'reading', book: null })
    expect(screen.getByRole('status').textContent).toBe('읽는 중이에요')
    cleanup()
    const { retry } = draw({}, { state: 'failed', book: null })
    expect(screen.getByRole('alert').textContent).toContain('E-STATS-READ-FAILED')
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(retry).toHaveBeenCalledTimes(1)
    cleanup()
    const all = BOOK.months.map(({ month }) => month)
    for (const book of [null, bookOf({ skip: all })]) {
      draw({}, { book })
      expect(screen.getByText('아직 볼 수 있는 달이 없어요. 비트 PC에서 통계를 불러오면 보여요')).toBeTruthy()
      expect(screen.queryAllByRole('region')).toEqual([])
      cleanup()
    }
  })

  it('AC-21401.1 칸은 여섯이고 묶음 · 마지막으로 끝난 달 · 작년 같은 달 · 받은 분이 가장 많은 치료로 시작한다', () => {
    draw()
    expect(screen.getAllByRole('region').map((one) => document.getElementById(one.getAttribute('aria-labelledby')!)!.textContent)).toEqual(TITLES)
    expect(screen.getByRole('button', { name: '묶음' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '작년 같은 달' }).getAttribute('aria-pressed')).toBe('true')
    const month = screen.getByRole('combobox', { name: '볼 달' }) as HTMLSelectElement
    expect([month.value, month.options.length]).toEqual(['2026-11', 13])
    expect((screen.getByRole('combobox', { name: '볼 치료' }) as HTMLSelectElement).value).toBe(VIEW.items[0]!.key)
    const { people, fresh } = BOOK.months[0]!
    expect(screen.getByText(`2026년 11월 · 온 환자 ${count(people!)}명 · 신환 ${count(fresh!)}명`)).toBeTruthy()
    expect(screen.queryByText(/비어 있|다시 불러오/)).toBeNull()
  })

  it('AC-21401.4 묶음이 없으면 단추 없이 처방 하나씩이고, 안 쓰는 묶음뿐이면 처방 하나씩을 눌러 보라고 한다', () => {
    draw()
    pick('나눌 단위', '처방 하나씩')
    expect(rowOf('도수치료 30분 (MT030)', PEOPLE)).toBeTruthy()
    cleanup()
    for (const groups of [null, []]) {
      draw({ groups })
      expect(screen.queryByRole('group', { name: '나눌 단위' })).toBeNull()
      expect(rowOf('도수치료 30분 (MT030)', PEOPLE)).toBeTruthy()
      cleanup()
    }
    draw({ groups: [{ id: 'x', name: '안 쓰는 묶음', codes: ['NOPE9'], sortOrder: 0 }] })
    expect(screen.getByText('묶음에 든 처방을 받은 분이 아직 없어요. [처방 하나씩]을 눌러 보세요')).toBeTruthy()
    expect(screen.queryAllByRole('region')).toEqual([])
    pick('나눌 단위', '처방 하나씩')
    expect(screen.getAllByRole('region')).toHaveLength(6)
  })
})

describe('REQ-21402 비어 있는 달', () => {
  it('AC-21402.1 볼 달이 비어 있으면 까닭과 성적표만 보이고, 고르는 칸에도 꼬리표가 붙는다', () => {
    draw({}, { book: bookOf({ skip: ['2026-11'] }) })
    expect(screen.getByText('2026년 11월 숫자가 비어 있어요. 통계에서 그 달을 다시 불러오면 보여요.')).toBeTruthy()
    expect(screen.getAllByRole('region')).toEqual([card(GRID)])
    expect(within(screen.getByRole('combobox', { name: '볼 달' })).getAllByRole('option')[0]!.textContent).toBe('2026년 11월 (저장 안 됨)')
    expect(heads(GRID)[1]).toBe('26년 11월저장 안 됨')
    expect(cells(rowOf('도수치료', GRID))[0]).toBe('–')
    choose('볼 달', '2026-10')
    expect(screen.getAllByRole('region')).toHaveLength(6)
  })

  it('AC-21403.2 견줄 달을 쓸 수 없으면 까닭 표 대신 어느 달 때문인지 말하고, 다른 표의 그 칸은 –다', () => {
    draw({}, { book: bookOf({ skip: ['2025-11'] }) })
    const why = '작년 같은 달(2025년 11월) 숫자가 비어 있어 견주지 않아요'
    expect(within(card(REASONS)).getByText(why)).toBeTruthy()
    expect(within(card(REASONS)).queryByRole('table')).toBeNull()
    expect(within(card(REASONS)).queryByRole('button', { name: '표 복사' })).toBeNull()
    expect(cells(rowOf('온 환자', PEOPLE)).slice(1, 3)).toEqual(['–', '–'])
    pick('견줄 때', '앞 달')
    expect(within(card(REASONS)).getByRole('table')).toBeTruthy()
    cleanup()
    // 저장된 첫 달보다 앞
    draw()
    choose('볼 달', '2025-11')
    expect(within(card(REASONS)).getByText('작년 같은 달(2024년 11월) 숫자가 비어 있어 견주지 않아요')).toBeTruthy()
  })

  it('AC-21402.2 묶음을 바꾼 뒤 다시 불러오지 않은 달은 –이고 몇 달인지 적는다. 처방 하나씩에는 그 말이 없다', () => {
    draw({ groups: RX_GROUPS }, { book: bookOf({ bare: ['2026-10', '2026-09'] }) })
    const said = '묶음을 바꾼 뒤 다시 불러오지 않은 달 2개는 –로 보여요. 통계에서 그 달을 다시 불러오면 채워져요.'
    expect(screen.getByText(said)).toBeTruthy()
    expect(cells(rowOf('주사', GRID)).slice(1, 3)).toEqual(['–', '–'])
    choose('볼 달', '2026-10')
    choose('볼 치료', 'g3')
    expect(within(card('한 달에 몇 번 받았나')).getByText('이 달은 이 묶음으로 세어 둔 숫자가 없어요. 통계에서 그 달을 다시 불러오면 보여요')).toBeTruthy()
    expect(within(card('원장님께 보고할 내용')).getByText('이 달은 이 치료의 숫자가 비어 있어 보고할 내용이 없어요')).toBeTruthy()
    pick('나눌 단위', '처방 하나씩')
    expect(screen.queryByText(said)).toBeNull()
  })

  it('AC-21402.2 견줄 달만 옛 묶음이면 그 달도 세어 알리고, 횟수 칸도 견주지 않은 까닭을 적는다', () => {
    draw({ groups: RX_GROUPS }, { book: bookOf({ bare: ['2025-08'] }) })
    choose('볼 치료', 'g3')
    expect(screen.queryByText(/다시 불러오지 않은 달/)).toBeNull()
    choose('볼 달', '2026-08')
    expect(screen.getByText(/^묶음을 바꾼 뒤 다시 불러오지 않은 달 1개는 –로 보여요/)).toBeTruthy()
    expect(within(card('한 달에 몇 번 받았나')).getByText('작년 같은 달은 이 묶음으로 세어 둔 숫자가 없어 견주지 않았어요')).toBeTruthy()
  })

  it('AC-21406.1 견줄 달에 받은 분이 없었으면 막대 대신 그 말을 적는다', () => {
    draw({ groups: [] })
    choose('볼 치료', 'NEWA1')
    expect(within(card('한 달에 몇 번 받았나')).getByText('작년 같은 달에는 받은 분이 없었어요')).toBeTruthy()
  })

  it('AC-21402.2 빼는 처방이 있는 묶음은 받은 분이 없던 달일 수도 있어, 다시 불러오면 채워진다고만 하지 않는다', () => {
    draw({}, { book: bookOf({ bare: ['2026-10'] }) })
    const said = '이 묶음대로 세어 둔 숫자가 없는 달 1개는 –로 보여요. 통계에서 그 달을 다시 불러오면 채워지지만, 빼는 처방이나 조건이 있는 묶음은 받은 분이 없는 달도 –예요.'
    expect(screen.getByText(said)).toBeTruthy()
    choose('볼 달', '2026-10')
    choose('볼 치료', 'g4')
    expect(within(card('한 달에 몇 번 받았나')).getByText('이 달은 이 묶음으로 세어 둔 숫자가 없어요. 받은 분이 없었거나, 묶음을 바꾼 뒤 그 달을 다시 불러오지 않은 거예요')).toBeTruthy()
  })

  it('AC-21402.3 처방을 모르는 날이 있는 달은 건수만 –이고 받은 분은 그대로다', () => {
    const book = bookOf({ blank: ['2026-11-04'] })
    draw({}, { book })
    const people = figuresOf(monthIn(book, '2026-11'), VIEW.items.find(({ name }) => name === '도수치료')!).people!
    const row = cells(rowOf('도수치료', PEOPLE))
    expect([row[0], row[5]]).toEqual([`${count(people)}명`, '–'])
    expect(cells(rowOf('도수치료', REASONS)).slice(1)).toEqual(['–', '–', '–', '–', '–'])
    expect(screen.getByText('2026년 11월은 처방을 모르는 날이 있어 건수를 셀 수 없어요. 위 [비트와 맞춰 보기]에서 그 달을 맞춰 주세요.')).toBeTruthy()
  })
})

describe('REQ-21403 건수가 왜 달라졌나', () => {
  it('AC-21403.1 셈과 같은 숫자가 차이가 큰 차례로 나오고, 견줄 때와 볼 달을 바꾸면 따라 바뀐다', () => {
    draw()
    const check = (month: string, against: 'year' | 'month', titles: readonly string[]) => {
      const { rows } = reasonView(VIEW, pairOf(BOOK, month, against))
      expect(heads(REASONS)).toEqual(['치료', ...titles, '차이', '온 환자 수', '받은 비율', '한 분당 건수'])
      expect(names(REASONS)).toEqual(rows.map(({ name }) => name))
      for (const { name, from, to, diff, parts } of rows)
        expect(cells(rowOf(name, REASONS))).toEqual([`${count(from!)}건`, `${count(to!)}건`, signed(diff!, '건'), ...(parts === null ? ['–', '–', '–'] : parts.map((n) => signed(n, '건')))])
    }
    check('2026-11', 'year', ['작년 같은 달25년 11월', '볼 달26년 11월'])
    expect(within(card(REASONS)).getByText(/빼는 처방이나 조건이 있는 묶음 1개는 건수를 나누지 않아요/)).toBeTruthy()
    pick('견줄 때', '앞 달')
    choose('볼 달', '2026-08')
    check('2026-08', 'month', ['앞 달26년 7월', '볼 달26년 8월'])
  })
})

describe('REQ-21404 치료마다 받은 분 · REQ-21405 신환이 처음 온 날', () => {
  it('AC-21404.1 온 환자가 맨 위이고 셈과 같은 숫자가 나온다', () => {
    draw()
    expect(heads(PEOPLE)).toEqual(['치료', '받은 분26년 11월', '받은 분25년 11월', '달라진 %', '환자 100명 가운데26년 11월', '환자 100명 가운데25년 11월', '한 분당 건수26년 11월', '한 분당 건수25년 11월'])
    const { head, rows } = peopleView(VIEW, YEAR)
    expect(names(PEOPLE)).toEqual(['온 환자', ...rows.map(({ name }) => name)])
    expect(cells(rowOf('온 환자', PEOPLE)).slice(3)).toEqual(['', '', '', ''])
    for (const { name, now, ago, rate } of [head, ...rows].slice(1)) {
      const moved = one(rate!) === '0.0' ? '0.0%' : `${rate! > 0 ? '▲ +' : '▼ −'}${one(rate!)}%`
      const each = (n: number | null) => (n === null ? '–' : `${cut(n, 2)}건`)
      expect(cells(rowOf(name, PEOPLE))).toEqual([`${count(now.people!)}명`, `${count(ago.people!)}명`, moved, `${one(now.per100!)}명`, `${one(ago.per100!)}명`, each(now.each), each(ago.each)])
    }
  })

  it('AC-21405.1 신환이 맨 위이고 차이는 보이는 두 숫자의 차이다', () => {
    draw()
    const { head, rows } = freshView(VIEW, YEAR)
    expect(names(FRESH)).toEqual(['신환', ...rows.map(({ name }) => name)])
    expect(cells(rowOf('신환', FRESH))).toEqual([`${count(head.now!)}명`, `${count(head.ago!)}명`, '', '', ''])
    for (const { name, now, ago, per100, agoPer100, gap } of rows)
      expect(cells(rowOf(name, FRESH))).toEqual([`${count(now!)}명`, `${count(ago!)}명`, `${one(per100!)}명`, `${one(agoPer100!)}명`, `${gap! > 0 ? '+' : gap! < 0 ? '−' : ''}${one(gap!)}명`])
  })
})

describe('REQ-21406 한 달에 몇 번 받았나', () => {
  const TIMES = '한 달에 몇 번 받았나'
  it('AC-21406.1 1번 · 2번 · 3~5번 · 6번 이상으로 나눈 수와 비율이 견줄 때와 함께 나오고 더하면 받은 분이다', () => {
    draw()
    const check = (key: string) => {
      const item = VIEW.items.find((row) => row.key === key)!
      const [now, ago] = [figuresOf(YEAR.month, item), figuresOf(YEAR.other, item)]
      const lines = within(card(TIMES)).getAllByRole('listitem').map((line) => line.textContent)
      const part = (list: readonly number[], people: number, i: number) => `${count(list[i]!)}명${one((list[i]! / people) * 100)}%`
      expect(lines).toEqual(['1번', '2번', '3~5번', '6번 이상'].map((name, i) => `${name}26년 11월${part(now.days!, now.people!, i)}25년 11월${part(ago.days!, ago.people!, i)}`))
      expect(now.days!.reduce((a, b) => a + b, 0)).toBe(now.people)
      expect(within(card(TIMES)).getByText(`${item.name} · 받은 분 ${count(now.people!)}명`)).toBeTruthy()
    }
    check(VIEW.items[0]!.key)
    choose('볼 치료', 'g2')
    check('g2')
  })

  it('AC-21406.1 받은 분이 없으면 없다고 하고, 견줄 달을 모르면 볼 달만 보인다', () => {
    draw({}, { book: bookOf({ skip: ['2025-11'] }) })
    expect(within(card(TIMES)).getAllByRole('listitem')[0]!.textContent).not.toContain('25년 11월')
    pick('나눌 단위', '처방 하나씩')
    // 3월에 새로 생긴 처방은 작년 12월에 받은 분이 없다
    choose('볼 치료', 'NEWA1')
    choose('볼 달', '2025-12')
    expect(within(card(TIMES)).getByText('이 달에는 받은 분이 없어요')).toBeTruthy()
  })
})

describe('REQ-21407 치료받은 분 성적표', () => {
  it('AC-21407.1 · AC-21407.2 숫자 다섯을 바꿔 보고 최고 달이 읽힌다. 볼 달을 바꿔도 그대로다', () => {
    draw()
    expect(heads(GRID).slice(0, 3)).toEqual(['치료', '26년 11월', '26년 10월'])
    expect(heads(GRID)).toHaveLength(14)
    const check = (name: string, measure: 'people' | 'per100' | 'fresh100' | 'each' | 'again') => {
      pick('성적표 숫자', name)
      const { head, rows, months } = treatedGrid(VIEW, measure)
      const text = (n: number) => (measure === 'people' ? count(n) : cut(n, measure === 'each' ? 2 : 1))
      expect(names(GRID)).toEqual([...(head === null ? [] : [head]), ...rows].map((row) => row.name))
      for (const row of rows) expect(cells(rowOf(row.name, GRID)), row.name).toEqual(row.values.map((n, i) => `${n === null ? '–' : text(n)}${row.peaks.includes(months[i]!.month) ? '최고' : ''}`))
    }
    check('환자 100명 가운데', 'per100')
    check('신환 100명 가운데', 'fresh100')
    check('한 분당 건수', 'each')
    check('두 번 이상 받은 %', 'again')
    choose('볼 달', '2026-05')
    check('받은 분', 'people')
    expect(names(GRID)[0]).toBe('온 환자')
  })
})

describe('AC-21407.1 고른 숫자는 그대로', () => {
  it('AC-21407.1 비어 있는 달을 골랐다 와도 성적표에서 고른 숫자가 남는다', () => {
    draw({}, { book: bookOf({ skip: ['2026-09'] }) })
    pick('성적표 숫자', '신환 100명 가운데')
    for (const month of ['2026-09', '2026-10']) {
      choose('볼 달', month)
      expect(within(card(GRID)).getByRole('button', { name: '신환 100명 가운데' }).getAttribute('aria-pressed')).toBe('true')
    }
  })
})

describe('REQ-21408 보고할 내용 · 복사', () => {
  it('AC-21408.1 · AC-21408.2 고른 치료로 만든 글이 병원 이름 · 끝 날과 함께 복사된다', async () => {
    const { onToast } = draw()
    const said = () => within(card('원장님께 보고할 내용')).getAllByRole('listitem').map((line) => line.textContent)
    expect(said()).toEqual(talkTreated(VIEW, VIEW.items[0]!, YEAR))
    choose('볼 치료', 'g2')
    choose('볼 달', '2026-10')
    pick('견줄 때', '앞 달')
    const lines = talkTreated(VIEW, VIEW.items.find(({ key }) => key === 'g2')!, pairOf(BOOK, '2026-10', 'month'))
    expect(said()).toEqual(lines)
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: '글 복사' })))
    expect(copied).toEqual([['가짜정형외과 · 2026년 10월 31일까지', ...lines.map((line) => `· ${line}`)].join('\n')])
    expect(onToast).toHaveBeenCalledWith('글을 복사했어요')
  })

  it('AC-21408.2 표 넷이 모든 치료를 엑셀 글로 복사하고, 열다섯 넘으면 나머지가 몇 가지인지 적는다', async () => {
    const { onToast } = draw()
    for (const title of [REASONS, PEOPLE, FRESH, GRID]) await copy(title)
    expect(copied).toEqual([reasonsTsv(reasonView(VIEW, YEAR), YEAR), peopleTsv(peopleView(VIEW, YEAR), YEAR), freshTsv(freshView(VIEW, YEAR), YEAR), gridTsv(treatedGrid(VIEW, 'people'))])
    expect(onToast).toHaveBeenCalledTimes(4)
    pick('나눌 단위', '처방 하나씩')
    const { rows, more } = peopleView(treatedView(BOOK, codeItems(BOOK)), YEAR)
    expect(names(PEOPLE)).toHaveLength(1 + rows.length)
    expect(rows).toHaveLength(15)
    expect(within(card(PEOPLE)).getByText(new RegExp(`그 밖 ${more.length}가지는 \\[표 복사\\]에 들어 있어요`))).toBeTruthy()
  })

  it('AC-21406.1 단위를 바꿔 고른 치료가 없으면 첫 치료로 돌아간다', () => {
    draw()
    choose('볼 치료', 'g2')
    pick('나눌 단위', '처방 하나씩')
    expect((screen.getByRole('combobox', { name: '볼 치료' }) as HTMLSelectElement).value).toBe(treatedView(BOOK, codeItems(BOOK)).items[0]!.key)
  })
})
