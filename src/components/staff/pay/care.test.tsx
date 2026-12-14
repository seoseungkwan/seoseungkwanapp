// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { CareKind, PayLine } from '@/types/staff'
import { CARE, careDb, payDb, renderPay } from './payTestKit'

// 인센티브 치료 항목 화면 — 이달 건수 적기 · 치료 항목 고치기 (incentive-items REQ-13804 · 13805, 시안 docs/mockups/incentive-items).
// 가짜 저장 층 · 2026년 11월. 사람 · 금액은 지어낸 것이다

afterEach(cleanup)

const HINT = '충격파 · 도수처럼 가격의 몇 %를 주는 치료는 [치료 항목 · 가격 · % 고치기]에서 항목을 넣으면 건수만 적어 계산할 수 있어요.'
const COUNT_INFO = '이달 건수만 적으면 돼요. 건수 × 가격 × 그 사람 %로 저절로 계산해요.'
const DIFFERS = '월 표는 지금 치료 항목과 달라요. 지난 금액을 지키려고 그대로 뒀어요.'
const OPEN = '치료 항목 · 가격 · % 고치기'
const COUNTS = { 'lee-s2': 24, 'lee-s3': 31, 'lee-sv': 5, 'park-s2': 18, 'lee-m3': 14, 'choi-m3': 3, 'choi-mt': 2 }

const cells = (tr: Element) => [...tr.querySelectorAll('th, td')].map((c) => c.textContent?.trim() ?? '')
const bodyOf = (table: Element) => [...table.querySelectorAll('tbody tr')].map(cells)
const table = (name: string) => screen.findByRole('table', { name })
const button = (name: string) => screen.queryByRole('button', { name }) as HTMLButtonElement | null
const textIs = (text: string) => screen.queryByText((_, el) => el?.tagName === 'P' && el.textContent === text)
const box = (root: HTMLElement, label: string) => within(root).getByRole('textbox', { name: label }) as HTMLInputElement
const blurWith = async (input: HTMLInputElement, value: string) => {
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value } })
  await act(async () => {
    fireEvent.blur(input)
  })
}
const press = async (name: string, root: HTMLElement = document.body) => {
  await act(async () => {
    fireEvent.click(within(root).getByRole('button', { name }))
  })
}
const menu = () => screen.getByRole('group', { name: '급여 안 메뉴' })
const gate = () => {
  let free = () => {}
  const wait = new Promise<void>((resolve) => {
    free = resolve
  })
  return { wait, free: () => free() }
}

describe('AC-13804.1: 종류마다 건수 표', () => {
  it('AC-13804.1: 머리에 항목 이름과 가격, 줄에 건수 칸과 그 사람 %, 맨 아래 합계가 보인다. 하는 사람만 명단 차례로 나온다', async () => {
    renderPay({ db: careDb(COUNTS), part: 'incentive' })
    const shock = await table('충격파 건수 표')
    expect(cells(shock.querySelector('thead tr')!)).toEqual(['이름', '2000타50,000원', '3000타70,000원', '서비스0원', '인센티브 (원)'])
    expect(bodyOf(shock)).toEqual([
      ['이도윤물리치료사', '건10%', '건10%', '건0%', '337,000'],
      ['박서연물리치료사', '건8%', '건8%', '건0%', '72,000'],
    ])
    expect(cells(shock.querySelector('tfoot tr')!)).toEqual(['합계', '42건', '31건', '5건', '409,000'])
    expect(box(shock, '이도윤 충격파 2000타 건수').value).toBe('24')
    expect(box(shock, '이도윤 충격파 2000타 건수').dataset.filled).toBe('true')
    expect(box(shock, '박서연 충격파 3000타 건수').value).toBe('')
    // 최민준 체험은 %를 안 적어 0원
    expect(bodyOf(await table('도수치료 건수 표'))).toEqual([
      ['최민준방사선사', '건7.5%', '건% 없음', '18,000'],
      ['이도윤물리치료사', '건10%', '건5%', '112,000'],
    ])
    expect(textIs(COUNT_INFO)).toBeTruthy()
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '인센티브 합계 409,000원')).toBeTruthy()
    expect(textIs(HINT)).toBeNull()
  })
})

describe('AC-13804.2: 건수 적기', () => {
  it('AC-13804.2: 적고 나가면 그 사람 급여 줄 하나만 저장되고 금액 · 합계가 바로 바뀐다. 틀린 글은 저장하지 않는다', async () => {
    const { callsOf } = renderPay({ db: careDb(COUNTS), part: 'incentive' })
    const shock = await table('충격파 건수 표')
    await blurWith(box(shock, '박서연 충격파 3000타 건수'), '10')
    await waitFor(() => expect(callsOf('savePayLine')).toHaveLength(1))
    const saved = callsOf('savePayLine')[0]![0] as PayLine
    expect([saved.staffId, saved.month]).toEqual(['park', '2026-11'])
    expect(saved.incentives.map((e) => [e.method, e.itemId ?? e.ruleId, e.count, e.sales])).toEqual([
      ['priced', 's2', 18, null],
      ['priced', 's3', 10, null],
      ['priced', 'sv', null, null],
      ['percent', 'r-park', null, 3_150_000],
    ])
    expect(bodyOf(shock)[1]!.at(-1)).toBe('128,000')
    expect(cells(shock.querySelector('tfoot tr')!)).toEqual(['합계', '42건', '41건', '5건', '465,000'])
    await blurWith(box(shock, '이도윤 충격파 2000타 건수'), '-3')
    expect(box(shock, '이도윤 충격파 2000타 건수').getAttribute('aria-invalid')).toBe('true')
    expect(callsOf('savePayLine')).toHaveLength(1)
  })
})

describe('AC-13804.3: 사람별 합계', () => {
  it('AC-13804.3: 종류마다 금액 · 그 밖 · 합계가 보이고 합계는 이달 급여의 인센티브 칸과 같다', async () => {
    renderPay({ db: careDb(COUNTS), part: 'incentive' })
    const sums = await table('사람별 합계 표')
    expect(cells(sums.querySelector('thead tr')!)).toEqual(['이름', '충격파', '도수치료', '그 밖 (건당 · 매출의 % · 고정)', '합계 (원)'])
    expect(bodyOf(sums)).toEqual([
      ['최민준', '0', '18,000', '0', '18,000'],
      ['김하늘', '0', '0', '100,000', '100,000'],
      ['이도윤', '337,000', '112,000', '580,000', '1,029,000'],
      ['박서연', '72,000', '0', '315,000', '387,000'],
    ])
    expect(screen.getByText('이달 급여 표의 인센티브 칸으로 들어가요')).toBeTruthy()
    await press('이달 급여', menu())
    expect((await screen.findByRole('button', { name: '이도윤 인센티브 1,029,000원 — 이달 실적 보기' })).textContent).toBe('1,029,000 ›')
  })
})

describe('AC-13804.4: 지금 있던 규칙 표', () => {
  it('AC-13804.4: 치료 줄 없이 그대로 보이고, 실적을 적으면 치료 줄 건수가 지워지지 않는다', async () => {
    const { callsOf } = renderPay({ db: careDb(COUNTS), part: 'incentive' })
    const perf = await table('인센티브 실적 표')
    expect(bodyOf(perf).map((row) => [row[0], row.at(-1)])).toEqual([
      ['김하늘간호조무사', '100,000'],
      ['고정 수당', '100,000'],
      ['이도윤물리치료사', '580,000'],
      ['도수치료 급여', '160,000'],
      ['도수치료 비급여', '420,000'],
      ['박서연물리치료사', '315,000'],
      ['도수치료 비급여', '315,000'],
    ])
    expect(cells(perf.querySelector('tfoot tr')!)).toEqual(['합계 (3명)', '995,000'])
    await blurWith(box(perf, '이도윤 도수치료 급여 건수'), '40')
    await waitFor(() => expect(callsOf('savePayLine')).toHaveLength(1))
    const saved = callsOf('savePayLine')[0]![0] as PayLine
    expect(saved.incentives.find((e) => e.ruleId === 'r-lee-1')?.count).toBe(40)
    expect(saved.incentives.filter((e) => e.method === 'priced').map((e) => e.count)).toEqual([24, 31, 5, 14, null])
    expect(textIs('인센티브 규칙이 없는 사람: 정유나 · 한지우')).toBeTruthy()
  })

  it('AC-13804.4: 그런 규칙이 아무도 없으면 그 표를 그리지 않는다', async () => {
    const db = careDb(COUNTS, { rules: [] })
    db.lines = db.lines.map((line) => ({ ...line, incentives: line.incentives.filter((e) => e.method === 'priced') }))
    renderPay({ db, part: 'incentive' })
    await table('충격파 건수 표')
    expect(screen.queryByRole('table', { name: '인센티브 실적 표' })).toBeNull()
    expect(textIs('인센티브 규칙이 없는 사람: 김하늘 · 정유나 · 한지우')).toBeTruthy()
  })
})

describe('AC-13804.5: 항목 표가 없을 때', () => {
  it('AC-13804.5: 안내 한 줄과 지금 화면이 그대로 보인다', async () => {
    renderPay({ part: 'incentive' })
    const perf = await table('인센티브 실적 표')
    expect(cells(perf.querySelector('tfoot tr')!)).toEqual(['합계 (3명)', '995,000'])
    expect(textIs(HINT)).toBeTruthy()
    expect(button(OPEN)).toBeTruthy()
    expect(screen.queryByRole('table', { name: '사람별 합계 표' })).toBeNull()
    expect(textIs(`11${DIFFERS}`)).toBeNull()
  })
})

describe('AC-13804.6: 지금 항목으로 맞추기', () => {
  it('AC-13804.6: 항목을 만들기 앞에 저장한 달에만 안내가 보이고, 물은 뒤 그달 줄만 지금 표로 바꾼다', async () => {
    const db = careDb(COUNTS)
    // 10월 이도윤 줄에는 옛 값의 2000타가 들어 있다(건수 7)
    const oct = db.lines.find((line) => line.id === 'o-lee')!
    oct.incentives = [{ ruleId: null, name: '2000타', method: 'priced', unitAmount: 40_000, percent: 5, count: 7, sales: null, itemId: 's2', group: '충격파' }, ...oct.incentives]
    const { callsOf } = renderPay({ db, part: 'incentive' })
    await table('충격파 건수 표')
    expect(textIs(`11${DIFFERS}`)).toBeNull()
    await press('◀ 10월')
    await waitFor(() => expect(textIs(`10${DIFFERS}`)).toBeTruthy())
    // 지난 달은 그때 값 그대로다: 7건 × 40,000 × 5%
    expect(bodyOf(await table('충격파 건수 표'))).toEqual([['이도윤물리치료사', '건5%', '14,000']])
    await press('지금 항목으로 맞추기')
    expect(textIs('10월 인센티브를 지금 항목 · 가격 · %로 바꿀까요? 지금 없는 항목에 적은 건수는 없어져요.')).toBeTruthy()
    await press('그만두기')
    expect(callsOf('savePayLine')).toHaveLength(0)
    await press('지금 항목으로 맞추기')
    await press('맞추기')
    await waitFor(() => expect(callsOf('savePayLine')).toHaveLength(3))
    const saved = callsOf('savePayLine').map((args) => args[0] as PayLine)
    expect(saved.map((line) => [line.staffId, line.month])).toEqual([
      ['choi', '2026-10'],
      ['lee', '2026-10'],
      ['park', '2026-10'],
    ])
    expect(saved[1]!.incentives.map((e) => [e.name, e.unitAmount, e.percent, e.count])).toEqual([
      ['2000타', 50_000, 10, 7],
      ['3000타', 70_000, 10, null],
      ['서비스', 0, 0, null],
      ['30분', 80_000, 10, null],
      ['체험', 30_000, 5, null],
      ['도수치료 급여', 5_000, null, 30],
      ['도수치료 비급여', null, 10, null],
    ])
    expect(textIs(`10${DIFFERS}`)).toBeNull()
    expect(callsOf('saveCare')).toHaveLength(0)
  })
})

// ── 고치기 ──────────────────────────────────────────────────

const card = (name: string) => screen.getByRole('group', { name: `${name} 치료 항목` })
const asking = () => screen.getByRole('group', { name: '확인' })
const openEditor = async (db = careDb(COUNTS)) => {
  const view = renderPay({ db, part: 'incentive' })
  await waitFor(() => expect(button(OPEN)).toBeTruthy())
  await press(OPEN)
  const saves = () => view.callsOf('saveCare').map(([kinds, month]) => ({ kinds: kinds as CareKind[], month }))
  return { ...view, saves }
}

describe('AC-13805.1: 치료 항목 고치기 화면', () => {
  it('AC-13805.1: 종류마다 이름 칸 · 하는 사람 · 항목 표(이름 · 가격 · 사람마다 % · 1건 금액)가 보인다', async () => {
    await openEditor()
    expect(screen.getByRole('heading', { name: '치료 항목 · 가격 · %' })).toBeTruthy()
    expect(textIs('이름 · 가격 · %는 칸을 눌러 바로 고쳐요. 고치면 지금 보는 달(11월)부터 새 값으로 계산하고, 지난 달 금액은 그대로 둬요.')).toBeTruthy()
    const manual = card('도수치료')
    expect(box(manual, '도수치료 종류 이름').value).toBe('도수치료')
    const who = within(manual).getByRole('group', { name: '하는 사람' })
    expect(within(who).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['최민준', 'true'],
      ['김하늘', 'false'],
      ['이도윤', 'true'],
      ['정유나', 'false'],
      ['박서연', 'false'],
      ['한지우', 'false'],
    ])
    const rows = within(manual).getByRole('table', { name: '도수치료 항목 표' })
    expect(cells(rows.querySelector('thead tr')!).slice(0, 4)).toEqual(['항목 이름', '가격', '최민준 %', '이도윤 %'])
    expect(bodyOf(rows)).toEqual([
      ['', '원', '%1건 6,000원', '%1건 8,000원', '삭제'],
      ['', '원', '%적어 주세요', '%1건 1,500원', '삭제'],
    ])
    expect(box(manual, '30분 항목 이름').value).toBe('30분')
    expect(box(manual, '30분 가격').value).toBe('80,000')
    expect(box(manual, '30분 최민준 %').value).toBe('7.5')
    expect(box(manual, '체험 최민준 %').value).toBe('')
    for (const name of ['종류 삭제', '+ 항목 추가']) expect(within(manual).getByRole('button', { name })).toBeTruthy()
    expect(button('+ 치료 종류 추가')).toBeTruthy()
    await press('‹ 이달 실적으로')
    expect(await table('충격파 건수 표')).toBeTruthy()
  })
})

describe('AC-13805.2: 칸 고치기', () => {
  it('AC-13805.2: 가격 · %를 고치고 나가면 보는 달로 저장되고 이달 표와 1건 금액이 바로 바뀐다', async () => {
    const { saves, db } = await openEditor()
    await blurWith(box(card('충격파'), '2000타 가격'), '60,000')
    await waitFor(() => expect(saves()).toHaveLength(1))
    expect(saves()[0]!.month).toBe('2026-11')
    expect(saves()[0]!.kinds[0]!.items[0]).toEqual({ id: 's2', name: '2000타', price: 60_000, rates: { lee: 10, park: 8 } })
    expect(saves()[0]!.kinds[1]).toEqual(CARE[1])
    await blurWith(box(card('충격파'), '2000타 박서연 %'), '7.25')
    await waitFor(() => expect(saves()).toHaveLength(2))
    expect(saves()[1]!.kinds[0]!.items[0]!.rates).toEqual({ lee: 10, park: 7.25 })
    expect(within(card('충격파')).getByText('1건 4,350원')).toBeTruthy()
    await waitFor(() => expect(button('‹ 이달 실적으로')!.disabled).toBe(false))
    await press('‹ 이달 실적으로')
    expect(bodyOf(await table('충격파 건수 표'))[1]!.at(-1)).toBe('78,300') // 18건 × 60,000 × 7.25%
    expect(db.lines.find((l) => l.id === 'o-lee')!.incentives.some((e) => e.method === 'priced')).toBe(false)
  })

  it('AC-13805.2: 종류 이름 · 항목 이름을 고치고 %를 비울 수 있다. 빈 %는 적어 주세요로 보인다', async () => {
    const { saves } = await openEditor()
    await blurWith(box(card('충격파'), '충격파 종류 이름'), ' 체외충격파 ')
    await blurWith(box(card('체외충격파'), '서비스 항목 이름'), '무료')
    await blurWith(box(card('체외충격파'), '무료 이도윤 %'), '')
    await waitFor(() => expect(saves().at(-1)!.kinds[0]!.items[2]).toEqual({ id: 'sv', name: '무료', price: 0, rates: { park: 0 } }))
    expect(saves().at(-1)!.kinds[0]!.name).toBe('체외충격파')
    expect(within(card('체외충격파')).getByText('적어 주세요')).toBeTruthy()
  })

  it.each([
    ['2000타 가격', '-1', '가격은 0 이상 1억 원 이하 숫자로 적어 주세요.'],
    ['2000타 가격', '', '가격은 0 이상 1억 원 이하 숫자로 적어 주세요.'],
    ['2000타 이도윤 %', '120', '%는 0~100, 소수 둘째 자리까지 적어 주세요.'],
    ['2000타 이도윤 %', '7.255', '%는 0~100, 소수 둘째 자리까지 적어 주세요.'],
    ['2000타 항목 이름', ' ', '항목 이름은 1~20자로 적어 주세요.'],
    ['2000타 항목 이름', '3000타', '같은 이름의 항목이 있어요.'],
    ['충격파 종류 이름', '도수치료', '같은 이름의 치료 종류가 있어요.'],
  ])('AC-13805.2: %s에 "%s"을 적으면 저장하지 않고 그 카드에 까닭이 보이며 쓴 글은 남는다', async (label, value, problem) => {
    const { saves } = await openEditor()
    await blurWith(box(card('충격파'), label), value)
    expect(within(card('충격파')).getByRole('alert').textContent).toBe(problem)
    expect(within(card('도수치료')).queryByRole('alert')).toBeNull()
    expect(box(card('충격파'), label).value).toBe(value)
    expect(box(card('충격파'), label).getAttribute('aria-invalid')).toBe('true')
    expect(saves()).toHaveLength(0)
  })
})

describe('AC-13805.3: 항목 · 종류 추가', () => {
  const fill = (root: HTMLElement, name: string, price: string, all: string) => {
    fireEvent.change(box(root, '새 항목 이름'), { target: { value: name } })
    fireEvent.change(box(root, '새 항목 가격'), { target: { value: price } })
    fireEvent.change(box(root, '새 항목 모두 %'), { target: { value: all } })
  }

  it('AC-13805.3: 이름 · 가격 · 모두 %를 적고 [넣기]를 누르면 맨 아래에 생기고 하는 사람 모두 그 %다. 비우면 안 적은 것이다', async () => {
    const { saves } = await openEditor()
    await press('+ 항목 추가', card('충격파'))
    expect(within(card('충격파')).getByText('넣은 뒤 사람마다 고칠 수 있어요')).toBeTruthy()
    expect(box(card('충격파'), '새 항목 이름').placeholder).toBe('예: 5000타')
    fill(card('충격파'), '5000타', '110,000', '9')
    await press('넣기', card('충격파'))
    await waitFor(() => expect(saves()).toHaveLength(1))
    const added = saves()[0]!.kinds[0]!.items[3]!
    expect(added).toEqual({ id: added.id, name: '5000타', price: 110_000, rates: { lee: 9, park: 9 } })
    expect(['s2', 's3', 'sv', 'm3', 'mt', '']).not.toContain(added.id)
    await press('+ 항목 추가', card('도수치료'))
    fill(card('도수치료'), '60분', '150000', '')
    await press('넣기', card('도수치료'))
    await waitFor(() => expect(saves()).toHaveLength(2))
    expect(saves()[1]!.kinds[1]!.items[2]).toMatchObject({ name: '60분', rates: {} })
    expect(saves()[1]!.kinds[0]!.items).toHaveLength(4)
  })

  it('AC-13805.3: [그만두기]는 아무것도 하지 않고, 틀린 값은 까닭이 보이며 저장하지 않는다', async () => {
    const { saves } = await openEditor()
    await press('+ 항목 추가', card('충격파'))
    await press('넣기', card('충격파'))
    expect(within(card('충격파')).getByRole('alert').textContent).toBe('항목 이름은 1~20자로 적어 주세요.')
    await press('그만두기', card('충격파'))
    expect(within(card('충격파')).queryByRole('alert')).toBeNull()
    expect(within(card('충격파')).queryByRole('textbox', { name: '새 항목 이름' })).toBeNull()
    expect(saves()).toHaveLength(0)
  })

  it('AC-13805.1: [+ 치료 종류 추가]로 이름을 적어 넣으면 빈 종류가 생기고, 하는 사람을 고르라는 안내가 보인다', async () => {
    const { saves } = await openEditor()
    await press('+ 치료 종류 추가')
    const name = screen.getByRole('textbox', { name: '새 치료 종류 이름' }) as HTMLInputElement
    expect(name.placeholder).toBe('예: 주사 · 운동치료')
    fireEvent.change(name, { target: { value: '도수치료' } })
    await press('넣기')
    expect(screen.getByRole('alert').textContent).toBe('같은 이름의 치료 종류가 있어요.')
    fireEvent.change(name, { target: { value: '운동치료' } })
    await press('넣기')
    await waitFor(() => expect(saves()).toHaveLength(1))
    expect(saves()[0]!.kinds[2]).toMatchObject({ name: '운동치료', staff: [], items: [] })
    expect(within(card('운동치료')).getByText('하는 사람을 고르면 %를 적는 칸이 나와요.')).toBeTruthy()
  })
})

describe('AC-13805.4: 삭제 · 사람 빼기', () => {
  it('AC-13805.4: 항목 [삭제]는 먼저 묻고, [그만두기]는 그대로, [삭제]를 눌러야 저장된다', async () => {
    const { saves } = await openEditor()
    const second = () => within(card('충격파')).getAllByRole('button', { name: '삭제' })[1]!
    fireEvent.click(second())
    expect(textIs('3000타 항목을 삭제할까요? 11월부터 적은 건수가 함께 없어져요. 앞 달 것은 그대로 남아요.')).toBeTruthy()
    await press('그만두기', asking())
    expect(saves()).toHaveLength(0)
    fireEvent.click(second())
    await press('삭제', asking())
    await waitFor(() => expect(saves()).toHaveLength(1))
    expect(saves()[0]!.kinds[0]!.items.map((item) => item.name)).toEqual(['2000타', '서비스'])
  })

  it('AC-13805.4: [종류 삭제]는 항목 수를 알리고 묻는다', async () => {
    const { saves } = await openEditor()
    await press('종류 삭제', card('충격파'))
    expect(textIs('충격파의 항목 3개를 모두 삭제할까요? 11월부터 적은 건수가 함께 없어져요. 앞 달 것은 그대로 남아요.')).toBeTruthy()
    await press('삭제', asking())
    await waitFor(() => expect(saves()).toHaveLength(1))
    expect(saves()[0]!.kinds.map((kind) => kind.name)).toEqual(['도수치료'])
  })

  it('AC-13805.4: 켜져 있는 사람은 묻고 빼며 %는 남겨 두고, 꺼져 있는 사람은 바로 켠다(앞 %가 다시 나온다)', async () => {
    const { saves } = await openEditor()
    await press('박서연', card('충격파'))
    expect(textIs('충격파에서 박서연 님을 뺄까요? 11월부터 적은 건수가 함께 없어져요. 앞 달 것은 그대로 남아요.')).toBeTruthy()
    expect(saves()).toHaveLength(0)
    await press('빼기', asking())
    await waitFor(() => expect(saves()).toHaveLength(1))
    expect(saves()[0]!.kinds[0]!.staff).toEqual(['lee'])
    expect(saves()[0]!.kinds[0]!.items[0]!.rates).toEqual({ lee: 10, park: 8 })
    await press('박서연', card('충격파'))
    await waitFor(() => expect(saves()).toHaveLength(2))
    expect(saves()[1]!.kinds[0]!.staff).toEqual(['lee', 'park'])
    expect(box(card('충격파'), '2000타 박서연 %').value).toBe('8')
  })
})

describe('AC-13805.5: 처음 시작', () => {
  it('AC-13805.5: 표가 비어 있으면 [충격파 · 도수치료로 시작하기] 한 번으로 두 종류가 생긴다', async () => {
    const { saves } = await openEditor(payDb())
    await press('충격파 · 도수치료로 시작하기')
    await waitFor(() => expect(saves()).toHaveLength(1))
    expect(saves()[0]!.kinds.map((kind) => [kind.name, kind.items.map((item) => item.name)])).toEqual([
      ['충격파', ['2000타', '3000타', '4000타', '서비스']],
      ['도수치료', []],
    ])
    expect(card('충격파')).toBeTruthy()
    expect(button('충격파 · 도수치료로 시작하기')).toBeNull()
  })
})

describe('AC-13805.6: 저장 차례와 실패', () => {
  it('AC-13805.6: 앞 저장이 안 끝났어도 이어 적을 수 있고, 저장은 하나씩 · 마지막 표로 한 번 더 한다. 그동안 [‹ 이달 실적으로]는 막힌다', async () => {
    const db = careDb(COUNTS)
    const { wait, free } = gate()
    db.waits = new Map([['saveCare', wait]])
    const { saves } = await openEditor(db)
    await blurWith(box(card('충격파'), '2000타 이도윤 %'), '11')
    await blurWith(box(card('충격파'), '3000타 이도윤 %'), '12')
    await blurWith(box(card('충격파'), '서비스 이도윤 %'), '13')
    expect(saves()).toHaveLength(1)
    expect(button('‹ 이달 실적으로')!.disabled).toBe(true)
    expect(box(card('충격파'), '3000타 이도윤 %').value).toBe('12')
    await act(async () => free())
    await waitFor(() => expect(saves()).toHaveLength(2))
    expect(saves()[1]!.kinds[0]!.items.map((item) => item.rates.lee)).toEqual([11, 12, 13])
    await waitFor(() => expect(button('‹ 이달 실적으로')!.disabled).toBe(false))
    expect(db.care[0]!.items.map((item) => item.rates.lee)).toEqual([11, 12, 13])
  })

  it('AC-13805.6: 저장이 실패하면 E-STAFF-SAVE-FAILED가 보이고 고친 값은 화면에 남는다. 다시 저장에 성공하면 사라진다', async () => {
    const db = careDb(COUNTS)
    db.failing.add('saveCare')
    await openEditor(db)
    await blurWith(box(card('충격파'), '2000타 가격'), '60000')
    expect(await screen.findByText('오류 번호 E-STAFF-SAVE-FAILED')).toBeTruthy()
    expect(box(card('충격파'), '2000타 가격').value).toBe('60,000')
    db.failing.delete('saveCare')
    await blurWith(box(card('충격파'), '3000타 가격'), '75000')
    await waitFor(() => expect(screen.queryByText('오류 번호 E-STAFF-SAVE-FAILED')).toBeNull())
    expect(db.care[0]!.items.map((item) => item.price)).toEqual([60_000, 75_000, 0])
  })

  it('AC-13803.2: 이미 다르던 지난 달을 보며 다른 칸을 고쳐도 그 달 줄은 건수까지 그대로이고 안내가 남는다. 같던 달은 새 값이 된다', async () => {
    const db = careDb(COUNTS)
    const old = (itemId: string, name: string, unitAmount: number, count: number) => ({ ruleId: null, name, method: 'priced' as const, unitAmount, percent: 5, count, sales: null, itemId, group: '충격파' })
    const october = db.lines.find((l) => l.id === 'o-lee')!
    october.incentives = [old('s2', '2000타', 40_000, 7), old('gone', '4000타', 90_000, 12), ...october.incentives]
    const past = structuredClone(october.incentives)
    renderPay({ db, part: 'incentive' })
    await table('충격파 건수 표')
    await press('◀ 10월')
    await waitFor(() => expect(textIs(`10${DIFFERS}`)).toBeTruthy())
    await press(OPEN)
    await blurWith(box(card('도수치료'), '체험 가격'), '35000')
    await waitFor(() => expect(db.care[1]!.items[1]!.price).toBe(35_000))
    expect(db.lines.find((l) => l.id === 'o-lee')!.incentives).toEqual(past)
    expect(db.lines.find((l) => l.id === 'n-lee')!.incentives[4]).toMatchObject({ itemId: 'mt', unitAmount: 35_000 })
    await waitFor(() => expect(button('‹ 이달 실적으로')!.disabled).toBe(false))
    await press('‹ 이달 실적으로')
    expect(textIs(`10${DIFFERS}`)).toBeTruthy()
    expect(box(await table('충격파 건수 표'), '이도윤 충격파 4000타 건수').value).toBe('12')
  })

  it('AC-13805.6: 건수 저장이 늦는 사이 가격을 고치면 항목 저장이 기다려, 적은 건수와 새 가격이 둘 다 저장된다', async () => {
    const db = careDb(COUNTS)
    const { wait, free } = gate()
    db.waits = new Map([['savePayLine', wait]])
    const { callsOf } = renderPay({ db, part: 'incentive' })
    const shock = await table('충격파 건수 표')
    await blurWith(box(shock, '이도윤 충격파 2000타 건수'), '25') // 보내는 중
    await blurWith(box(shock, '이도윤 충격파 3000타 건수'), '32') // 밀린 값
    await press(OPEN)
    await blurWith(box(card('충격파'), '2000타 가격'), '60000')
    expect(callsOf('savePayLine')).toHaveLength(1)
    expect(callsOf('saveCare')).toHaveLength(0)
    await act(async () => free())
    await waitFor(() => expect(callsOf('savePayLine')).toHaveLength(2))
    await act(async () => {})
    expect(callsOf('saveCare')).toHaveLength(1)
    const saved = db.lines.find((l) => l.id === 'n-lee')!.incentives
    expect(saved.slice(0, 2).map((e) => [e.unitAmount, e.count])).toEqual([[60_000, 25], [70_000, 32]])
    expect(db.care[0]!.items[0]!.price).toBe(60_000)
  })

  it('AC-13805.6: 규칙 저장도 항목 저장이 끝난 뒤에 한다', async () => {
    const db = careDb(COUNTS)
    const { wait, free } = gate()
    db.waits = new Map([['saveCare', wait]])
    const { callsOf } = await openEditor(db)
    await blurWith(box(card('충격파'), '2000타 가격'), '60000')
    await press('인센티브', menu())
    await press('인센티브 규칙 고치기')
    await press('빼기', screen.getByRole('group', { name: '김하늘 인센티브 규칙' }))
    expect(callsOf('saveRules')).toHaveLength(0)
    await act(async () => free())
    await waitFor(() => expect(callsOf('saveRules')).toHaveLength(1))
    expect(callsOf('saveCare')).toHaveLength(1)
  })

  it('AC-13803.2: 저장이 한 번 실패한 뒤 다른 칸을 고쳐 저장하면 그 줄도 마지막 표를 따라간다', async () => {
    const db = careDb(COUNTS)
    db.failing.add('saveCare')
    await openEditor(db)
    await blurWith(box(card('충격파'), '2000타 가격'), '60000')
    await screen.findByText('오류 번호 E-STAFF-SAVE-FAILED')
    // 표는 들어갔는데 줄을 고치다 끊긴 때: 이도윤 줄만 새 값이 됐다
    const half = db.lines.find((l) => l.id === 'n-lee')!
    half.incentives = half.incentives.map((e) => (e.itemId === 's2' ? { ...e, unitAmount: 60_000 } : e))
    db.failing.delete('saveCare')
    await blurWith(box(card('충격파'), '3000타 가격'), '75000')
    await waitFor(() => expect(db.care[0]!.items.map((item) => item.price)).toEqual([60_000, 75_000, 0]))
    for (const id of ['n-lee', 'n-park']) expect(db.lines.find((l) => l.id === id)!.incentives.slice(0, 2).map((e) => e.unitAmount)).toEqual([60_000, 75_000])
  })

  it('AC-13805.6: 건수 줄 저장과 다른 달 읽기는 항목 저장이 끝난 뒤에 한다(앞 표로 덮이지 않게)', async () => {
    const db = careDb(COUNTS)
    const { wait, free } = gate()
    db.waits = new Map([['saveCare', wait]])
    const { callsOf } = await openEditor(db)
    await blurWith(box(card('충격파'), '2000타 가격'), '60000')
    await press('인센티브', menu())
    await blurWith(box(await table('충격파 건수 표'), '이도윤 충격파 2000타 건수'), '25')
    await press('◀ 10월')
    expect(callsOf('savePayLine')).toHaveLength(0)
    expect(callsOf('listCare')).toHaveLength(1)
    await act(async () => free())
    await waitFor(() => expect(callsOf('savePayLine')).toHaveLength(1))
    await waitFor(() => expect(callsOf('listCare')).toHaveLength(2))
    await waitFor(() => expect(db.lines.find((l) => l.id === 'n-lee')!.incentives[0]).toMatchObject({ unitAmount: 60_000, count: 25 }))
  })
})
