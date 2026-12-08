// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MemoBook, MemoBookGroup, MemoBookMemo } from '@/types/memoBook'
import { BookTab, type BookState } from './BookTab'

// 설정 › 병원 문구 › [지난 메모](memo-book REQ-10504, design.md 6-3, 시안 docs/mockups/memo-book). 그 의원이 비트에 써 온 청구 메모를 처방 묶음마다 보인다.
// 서버 · Worker를 부르지 않는다(읽기는 HospitalPhrases). 코드 · 이름 · 메모 글 · 숫자 · 의원 이름은 모두 지어낸 것이다

afterEach(cleanup)

const VIEWING_NAME = '가짜튼튼의원'
const memo = (t: string, v: number, p: number): MemoBookMemo => ({ t, v, p })
const group = (codes: [string, string][], v: number, p: number, memos: MemoBookMemo[], once = { k: 0, v: 0 }, extra = 0): MemoBookGroup => ({ codes: codes.map(([c, n]) => ({ c, n })), v, p, memos, once, extra })

const HTML_MEMO = '<b>굵게</b> & <script>x</script>'
/** 많이 쓴 차례(Worker가 정한 차례): KK062 묶음 → MM042 → LA358 → 빈 열쇠 묶음 */
const KNEE = group(
  [
    ['KK062', '관절강내 주사(가짜)'],
    ['HA001', '히알루론산(가짜)'],
  ],
  1233,
  71,
  [
    memo('Rt knee 히알루론산 1차', 31, 31),
    memo('Rt knee 히알루론산 2차', 29, 29),
    memo('Lt knee 히알루론산 1차', 27, 27),
    memo('Rt knee 히알루론산 3차', 25, 25),
    memo('Lt knee 히알루론산 2차', 24, 24),
    memo('Both knee 히알루론산 1차', 9, 9),
    memo('Both knee 히알루론산 2차', 8, 8),
  ],
  { k: 2, v: 2 },
  4,
)
const MANUAL = group([['MM042', '도수치료(가짜)']], 96, 22, [memo('도수치료 30분', 61, 18), memo(HTML_MEMO, 30, 9)], { k: 1, v: 5 })
const LUMBAR = group(
  [
    ['LA358', '요추 내측지 차단(가짜)'],
    ['MM101', ''],
  ],
  41,
  38,
  [memo('◈Rt MBB L4,5', 12, 12), memo('◈Rt MBB L5,S1\n투시하 시행', 4, 3)],
)
const NO_CODE = group([], 12, 11, [memo('진료의뢰서 발급', 6, 6)], { k: 3, v: 6 })
const BOOK: MemoBook = { v: 1, from: '2025-12-08', to: '2026-12-07', focusFrom: '2026-11-01', focusTo: '2026-11-30', memoVisits: 3412, groups: [KNEE, MANUAL, LUMBAR, NO_CODE], extraGroups: 0 }
/** 17:42 한국 시각 */
const UPLOADED = '2026-12-08T08:42:00.000Z'

const ready = (book: MemoBook = BOOK, updatedAt = UPLOADED): BookState => ({ kind: 'ready', book, updatedAt })
function show(state: BookState, viewingName: string | null = VIEWING_NAME) {
  const onRetry = vi.fn()
  const onOpenCode = vi.fn()
  render(<BookTab state={state} viewingName={viewingName} onRetry={onRetry} onOpenCode={onOpenCode} />)
  return { onRetry, onOpenCode }
}
/** 글자 전체가 text인 요소가 root 안에 있는가(<b>로 나뉜 글도 한 덩어리로 본다) */
const hasText = (text: string, root: HTMLElement = document.body) => within(root).queryAllByText((_, element) => element?.textContent === text).length > 0
const cards = () => screen.queryAllByRole('region').map((card) => card.getAttribute('aria-label'))
const card = (name: string) => screen.getByRole('region', { name })
/** 묶음 표의 몸 줄 글: [메모 글, 진료, 환자] */
const bodyRows = (root: HTMLElement) =>
  within(within(root).getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))

describe('AC-10504.2 [지난 메모] 머리 — 설명 · 기간 줄 · 찾기 · 차례', () => {
  it('AC-10504.2: 보는 중 설명 글 · 기간 줄 네 조각(숫자는 천 단위 쉼표, 올라온 때는 한국 시각 M월 D일 HH:mm)', () => {
    show(ready())
    expect(screen.getByText(`${VIEWING_NAME}이 비트에 써 온 청구 메모예요. 이름·차트번호·날짜는 없고, 환자 2명 이상에게 쓴 글만 보여요.`)).toBeTruthy()
    expect(screen.queryByText(/^우리 의원이 비트에/)).toBeNull()
    expect(hasText('진료 기간 2025-12-08 ~ 2026-12-07')).toBe(true)
    expect(hasText('메모 있는 진료 3,412번 · 처방 묶음 4개')).toBe(true)
    expect(hasText('2026-11-01 ~ 2026-11-30에 온 환자')).toBe(true)
    expect(screen.getByText('12월 8일 17:42에 올라옴').className).toContain('text-muted')
    expect(screen.queryByText(/묶음만 보여요/)).toBeNull()
  })

  it("AC-10504.2: 의원 이름 끝 글자 받침에 따라 '이' · '가'를 붙인다(받침 없는 이름은 '가')", () => {
    show(ready(), '가짜정형외과')
    expect(screen.getByText('가짜정형외과가 비트에 써 온 청구 메모예요. 이름·차트번호·날짜는 없고, 환자 2명 이상에게 쓴 글만 보여요.')).toBeTruthy()
    expect(screen.queryByText(/가짜정형외과이 /)).toBeNull()
  })

  it('AC-10504.2: 자기 의원이면 우리 의원 설명 글이다', () => {
    show(ready(), null)
    expect(screen.getByText('우리 의원이 비트에 써 온 청구 메모예요. 이름·차트번호·날짜는 없고, 환자 2명 이상에게 쓴 글만 보여요.')).toBeTruthy()
    expect(screen.queryByText(new RegExp(VIEWING_NAME))).toBeNull()
  })

  it('AC-10504.2: 올라온 때 시 · 분은 두 자리다(09:05)', () => {
    show(ready(BOOK, '2026-03-01T00:05:00.000Z'))
    expect(screen.getByText('3월 1일 09:05에 올라옴')).toBeTruthy()
  })

  it("AC-10504.2: extraGroups가 있으면 '많이 쓴 120묶음만 보여요 · 나머지 {extraGroups}묶음'", () => {
    show(ready({ ...BOOK, extraGroups: 5 }))
    expect(screen.getByText('많이 쓴 120묶음만 보여요 · 나머지 5묶음')).toBeTruthy()
  })

  it("AC-10504.2: 찾기 칸('코드나 메모 글로 찾기')과 차례 단추 둘('많이 쓴 차례' 눌림 · '코드 차례')", () => {
    show(ready())
    const box = screen.getByRole('textbox', { name: '코드나 메모 글로 찾기' })
    expect(box.getAttribute('placeholder')).toBe('코드나 메모 글로 찾기')
    const sort = screen.getByRole('group', { name: '차례' })
    expect(within(sort).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['많이 쓴 차례', 'true'],
      ['코드 차례', 'false'],
    ])
  })

  it("AC-10504.2: 읽는 중에는 '지난 메모를 읽는 중이에요…'", () => {
    show({ kind: 'loading' })
    expect(screen.getByText('지난 메모를 읽는 중이에요…')).toBeTruthy()
    expect(screen.queryByRole('region')).toBeNull()
  })
})

describe('AC-10504.3 묶음 카드', () => {
  it("AC-10504.3: 머리에 코드 · 이름(코드 사이 '+')과 '메모 있는 진료 {v}번 · 환자 {p}명', 코드가 있으면 [이 코드 문구 고치기]", () => {
    show(ready())
    const knee = card('KK062 + HA001')
    for (const text of ['KK062', '관절강내 주사(가짜)', '+', 'HA001', '히알루론산(가짜)']) expect(within(knee).getByText(text), text).toBeTruthy()
    expect(hasText('메모 있는 진료 1,233번 · 환자 71명', knee)).toBe(true)
    expect(within(knee).getByRole('button', { name: '이 코드 문구 고치기' })).toBeTruthy()
    // 처방 목록 이름이 빈 코드는 코드만
    expect(within(card('LA358 + MM101')).getByText('MM101')).toBeTruthy()
  })

  it("AC-10504.3: 열쇠가 빈 묶음 머리는 '늘 함께 나온 처방이 없는 메모'이고 [이 코드 문구 고치기]가 없다", () => {
    show(ready())
    const none = card('늘 함께 나온 처방이 없는 메모')
    expect(within(none).getByText('늘 함께 나온 처방이 없는 메모')).toBeTruthy()
    expect(hasText('메모 있는 진료 12번 · 환자 11명', none)).toBe(true)
    expect(within(none).queryByRole('button', { name: '이 코드 문구 고치기' })).toBeNull()
  })

  it("AC-10504.3: 표는 '메모 글' · '진료' · '환자' 칸이고 메모 글은 줄바꿈 그대로 글자로만(HTML 아님) 그린다", () => {
    show(ready())
    const lumbar = card('LA358 + MM101')
    expect(within(lumbar).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['메모 글', '진료', '환자'])
    expect(bodyRows(lumbar)).toEqual([
      ['◈Rt MBB L4,5', '12', '12'],
      ['◈Rt MBB L5,S1\n투시하 시행', '4', '3'],
    ])
    const multi = within(lumbar).getAllByRole('cell')[3]
    expect(multi.querySelector('.whitespace-pre-wrap')?.textContent).toBe('◈Rt MBB L5,S1\n투시하 시행')
    const manual = card('MM042')
    const html = within(manual).getAllByRole('cell')[3]
    expect(html.textContent).toBe(HTML_MEMO)
    expect(html.querySelector('b, script')).toBeNull()
    expect(document.querySelector('script')).toBeNull()
  })

  it('AC-10504.3: 보이는 글이 6개 넘으면 6개 뒤 [{남은 수}개 더 보기], 누르면 모두 보인다', async () => {
    const user = userEvent.setup()
    show(ready())
    const knee = card('KK062 + HA001')
    expect(bodyRows(knee).map((row) => row[0])).toEqual(KNEE.memos.slice(0, 6).map((m) => m.t))
    await user.click(within(knee).getByRole('button', { name: '1개 더 보기' }))
    expect(bodyRows(knee).map((row) => row[0])).toEqual(KNEE.memos.map((m) => m.t))
    expect(within(knee).queryByRole('button', { name: /개 더 보기$/ })).toBeNull()
    expect(within(card('MM042')).queryByRole('button', { name: /개 더 보기$/ })).toBeNull()
  })

  it("AC-10504.3: extra가 있으면 '많이 쓴 글만 보여요 · 나머지 {extra}개', 한 명 글이 있으면 '한 명에게만 쓴 메모 {k}개 · 진료 {v}번 (글은 보이지 않아요)'", () => {
    show(ready())
    const knee = card('KK062 + HA001')
    expect(within(knee).getByText('많이 쓴 글만 보여요 · 나머지 4개')).toBeTruthy()
    expect(within(knee).getByText('한 명에게만 쓴 메모 2개 · 진료 2번 (글은 보이지 않아요)')).toBeTruthy()
    expect(within(card('늘 함께 나온 처방이 없는 메모')).getByText('한 명에게만 쓴 메모 3개 · 진료 6번 (글은 보이지 않아요)')).toBeTruthy()
    const lumbar = card('LA358 + MM101')
    expect(within(lumbar).queryByText(/한 명에게만 쓴 메모/)).toBeNull()
    expect(within(lumbar).queryByText(/많이 쓴 글만 보여요/)).toBeNull()
  })
})

describe('AC-10504.4 묶음 10개 · 찾기 · 코드 차례', () => {
  const many = (n: number): MemoBook => ({
    ...BOOK,
    groups: Array.from({ length: n }, (_, i) => group([[`MM${100 + i}`, `가짜 처방 ${i}`]], 100 - i, 2, [memo(`가짜 메모 ${i}`, 3, 2)])),
  })

  it('AC-10504.4: 묶음이 10개 넘으면 처음에는 10개 뒤 [처방 묶음 {남은 수}개 더 보기], 누르면 모두 보인다', async () => {
    const user = userEvent.setup()
    show(ready(many(12)))
    expect(cards()).toEqual(Array.from({ length: 10 }, (_, i) => `MM${100 + i}`))
    await user.click(screen.getByRole('button', { name: '처방 묶음 2개 더 보기' }))
    expect(cards()).toHaveLength(12)
    expect(screen.queryByRole('button', { name: /처방 묶음 \d+개 더 보기/ })).toBeNull()
  })

  it('AC-10504.4: 10개 이하면 [처방 묶음 … 더 보기]가 없다', () => {
    show(ready(many(10)))
    expect(cards()).toHaveLength(10)
    expect(screen.queryByRole('button', { name: /처방 묶음 \d+개 더 보기/ })).toBeNull()
  })

  it('AC-10504.4: 찾기 글은 코드 · 이름 · 메모 글에서 대소문자 없이 찾아 그 글이 든 묶음만 보인다', async () => {
    const user = userEvent.setup()
    show(ready())
    const box = screen.getByRole('textbox', { name: '코드나 메모 글로 찾기' })
    const cases: [string, string[]][] = [
      ['kk062', ['KK062 + HA001']],
      ['히알루론산(가짜', ['KK062 + HA001']],
      ['mbb', ['LA358 + MM101']],
      ['의뢰서', ['늘 함께 나온 처방이 없는 메모']],
      ['MM', ['MM042', 'LA358 + MM101']],
      ['없는글', []],
      ['  ', ['KK062 + HA001', 'MM042', 'LA358 + MM101', '늘 함께 나온 처방이 없는 메모']],
    ]
    for (const [query, expected] of cases) {
      await user.clear(box)
      if (query) await user.type(box, query)
      expect(cards(), query).toEqual(expected)
    }
  })

  it("AC-10504.4: '코드 차례'는 첫 코드 차례이고 빈 열쇠 묶음은 맨 뒤, '많이 쓴 차례'로 돌아오면 처음 차례다", async () => {
    const user = userEvent.setup()
    show(ready())
    expect(cards()).toEqual(['KK062 + HA001', 'MM042', 'LA358 + MM101', '늘 함께 나온 처방이 없는 메모'])
    await user.click(screen.getByRole('button', { name: '코드 차례' }))
    expect(cards()).toEqual(['KK062 + HA001', 'LA358 + MM101', 'MM042', '늘 함께 나온 처방이 없는 메모'])
    expect(screen.getByRole('button', { name: '코드 차례' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '많이 쓴 차례' }).getAttribute('aria-pressed')).toBe('false')
    await user.click(screen.getByRole('button', { name: '많이 쓴 차례' }))
    expect(cards()).toEqual(['KK062 + HA001', 'MM042', 'LA358 + MM101', '늘 함께 나온 처방이 없는 메모'])
  })
})

describe('AC-10504.5 [이 코드 문구 고치기]', () => {
  it('AC-10504.5: 누르면 그 묶음의 첫 코드로 onOpenCode를 부른다', async () => {
    const user = userEvent.setup()
    const { onOpenCode } = show(ready())
    await user.click(within(card('LA358 + MM101')).getByRole('button', { name: '이 코드 문구 고치기' }))
    expect(onOpenCode).toHaveBeenCalledExactlyOnceWith('LA358')
  })
})

describe('AC-10504.6 장이 없음 · 읽기 실패', () => {
  it("AC-10504.6: 장이 없으면 '아직 올라온 메모가 없어요.'와 보는 중 안내 글", () => {
    show({ kind: 'none' })
    expect(screen.getByText('아직 올라온 메모가 없어요.')).toBeTruthy()
    expect(screen.getByText('이 의원 PC에서 청구 탭 [자료 불러오기]를 하면 지난 12개월 메모가 올라와요.')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('region')).toBeNull()
  })

  it("AC-10504.6: 자기 의원이면 '청구 탭에서 [자료 불러오기]를 하면 지난 12개월 메모가 올라와요.'", () => {
    show({ kind: 'none' }, null)
    expect(screen.getByText('아직 올라온 메모가 없어요.')).toBeTruthy()
    expect(screen.getByText('청구 탭에서 [자료 불러오기]를 하면 지난 12개월 메모가 올라와요.')).toBeTruthy()
    expect(screen.queryByText(/이 의원 PC에서/)).toBeNull()
  })

  it('AC-10504.6: 읽기 실패면 E-MEMO-BOOK-FAILED 오류 카드와 [다시 불러오기], 누르면 onRetry', async () => {
    const user = userEvent.setup()
    const { onRetry } = show({ kind: 'failed' })
    const alert = screen.getByRole('alert')
    expect(within(alert).getByText('지난 메모를 불러오지 못했어요')).toBeTruthy()
    expect(within(alert).getByText('오류 번호 E-MEMO-BOOK-FAILED')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })
})
