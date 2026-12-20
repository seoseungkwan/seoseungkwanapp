// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider } from '@/components/shell/viewing'
import type { StatsRxGroupsView } from '@/components/stats/useStatsRxGroups'
import { statsRange, type StatsInput } from '@/components/stats/view'
import { ds } from '@/components/ui/classes'
import { readDays } from '@/lib/storage/stats'
import type { DayPayload } from '@/types/payload'
import type { StatsRxGroup } from '@/types/rxGroups'
import { GroupEditCard } from './GroupEditCard'

// 진료·처방 탭 처방 묶음 카드 (spec stats-board TASK-53, REQ-10045 AC-10045.1~.5, design.md §29, 시안 docs/mockups/board-group-edit ?s=rx|edit|saved|empty).
// 묶음 값(StatsRxGroupsView)은 이 파일이 만든 가짜다(훅을 부르지 않는다). 찾기 목록은 진짜 useRxCatalog이고 넓은 읽기(readDays)만 가짜다.
// 고치기 화면 안(TreatmentGroupEditor)의 글 · 줄은 그 부품 시험 몫이고, 여기서는 카드가 넘기는 입력 · 열고 닫기 · 초점 · 저장 글만 본다.
// 묶음 · 처방 이름 · 코드 · 숫자는 모두 이 파일에서 지어낸 값이다

vi.mock('@/lib/storage/stats', () => ({
  readDays: vi.fn(),
  readCoverage: vi.fn(),
  readMonths: vi.fn(),
  saveStats: vi.fn(),
}))

const TODAY = '2026-11-13'
const NOW = '2026-11-02' // 최근 30일 안
const TITLE = '처방 묶음'
const EDIT_TITLE = '처방 묶음 · 묶음 고치기'
const SUB = '묶음은 처방별 카드 · 처방 고르기 · 주차별 치료 현황에 같이 쓰여요.'
const EMPTY = '아직 만든 묶음이 없어요.'
const READING = '묶음을 읽는 중이에요'
const SAVED = '저장했어요. 바뀐 묶음 숫자는 [이 기간 불러오기]를 다시 누르면 나와요.'
const SAVE_FAILED = '처방별 추세 묶음을 저장하지 못했어요'
// GroupBlock의 SCROLL_MARGIN과 같은 class(붙는 머리 묶음 117 · 작은 탭 줄 54 · 여백 24 = 195px 아래로 가리지 않게, 보는 중 띠가 있으면 + 45 = 240px — ui-mockb AC-17202.1)
const SCROLL_MARGIN = 'scroll-mt-48.75 group-has-[[data-view-band]]/app:scroll-mt-60'

const group = (name: string, codes: string[], sortOrder: number, id: string | null = `g${sortOrder}`): StatsRxGroup => ({ id, name, codes, sortOrder })
const SHOCK = group('충격파', ['ESWT1', 'ESWT7'], 0)
const MANUAL = group('도수치료', ['도수'], 1)
const CARM = group('C-arm', ['CARM1'], 2) // CARM1은 어느 날 처방 줄에도 없다
const GROUPS = [SHOCK, MANUAL, CARM]

type Rx = DayPayload['rx'][number]
const rx = (code: string, name: string, patients: number): Rx => ({ code, name, type: '', patients, newPatients: 0, returning: patients })
function day(ymd: string, rxLines: Rx[] = []): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients: 10, newPatients: 2, returning: 8, unknown: 0 },
    rx: rxLines,
    groups: [],
    revisit: { cohort: 0, within7: null, within14: null, within30: null, after30: null },
  }
}
const RX_NOW = [rx('ESWT1', '체외충격파 1단계', 80), rx('ESWT7', '체외충격파 7단계', 40), rx('도수', '도수치료 20분', 40), rx('AA154', '재진 진찰료', 200)]
const INPUT: StatsInput = { days: [day(NOW, RX_NOW)], covered: [{ from: '2024-12-01', to: '2026-11-12' }], range: statsRange(TODAY, '30d') }

function viewOf(over: Partial<StatsRxGroupsView> = {}): StatsRxGroupsView {
  return {
    state: 'ready',
    groups: GROUPS,
    suggested: false,
    saving: false,
    saveFailed: false,
    reread: vi.fn(),
    save: vi.fn(async () => true),
    forLoad: vi.fn(async () => []),
    ...over,
  }
}

type CardProps = Parameters<typeof GroupEditCard>[0]
const drawCard = (over: Partial<CardProps> = {}, wrap: (node: ReactNode) => ReactNode = (node) => node) =>
  render(<>{wrap(<GroupEditCard groups={viewOf()} input={INPUT} today={TODAY} revision={0} {...over} />)}</>)

// 묶음 훅처럼 저장을 흉내 낸다: 성공하면 돌려받은 줄이 묶음이 된다. 실패하면 saveFailed
let saves: StatsRxGroup[][]
function Live({ ok = true }: { ok?: boolean }) {
  const [groups, setGroups] = useState<readonly StatsRxGroup[]>(GROUPS)
  const [saveFailed, setSaveFailed] = useState(false)
  const save = async (after: readonly StatsRxGroup[]) => {
    saves.push(after.map((g) => ({ ...g, codes: [...g.codes] })))
    setSaveFailed(!ok)
    if (ok) setGroups(after.map((g, i) => ({ ...g, id: g.id ?? `saved${i}` })))
    return ok
  }
  return <GroupEditCard groups={viewOf({ groups, saveFailed, save })} input={INPUT} today={TODAY} revision={0} />
}

type Read = Awaited<ReturnType<typeof readDays>>
const read = (rows: DayPayload[] = []): Read => ({ rows, dropped: 0, latest: null, fromFile: false })

const heading = () => screen.getByRole('heading', { level: 3 })
const card = () => heading().closest('section')!
const editButton = () => screen.getByRole('button', { name: '묶음 고치기' })
const queryEdit = () => screen.queryByRole('button', { name: '묶음 고치기' })
const nameFields = () => screen.queryAllByRole('textbox', { name: '묶음 이름' }) as HTMLInputElement[]
const groupAt = (index: number) => nameFields()[index]!.closest('li')!
const classOf = (element: Element) => (element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const hasAll = (element: Element, classes: string) => expect(classOf(element)).toEqual(expect.arrayContaining(classes.split(/\s+/).filter(Boolean)))

beforeEach(() => {
  saves = []
  vi.mocked(readDays).mockReset().mockResolvedValue(read())
})

afterEach(() => {
  cleanup()
  delete (Element.prototype as Partial<Element>).scrollIntoView
})

describe('AC-10045.1 카드 모양', () => {
  it('AC-10045.1: 제목 h3 `처방 묶음`, 첫 줄은 묶음 이름(groupLabel)을 받은 차례대로 ` · `로 이은 글, 둘째 줄 안내, 제목 줄 오른쪽 [묶음 고치기]', () => {
    const blank = group('   ', [], 1, null) // 이름이 빈 묶음은 groupLabel 글(이름 없는 묶음)
    drawCard({ groups: viewOf({ groups: [MANUAL, blank, SHOCK, CARM] }) })
    expect(heading().textContent).toBe(TITLE)
    expect(screen.getByRole('region', { name: TITLE })).toBe(card())
    const names = screen.getByText('도수치료 · 이름 없는 묶음 · 충격파 · C-arm')
    expect(card().contains(names)).toBe(true)
    const sub = screen.getByText(SUB)
    expect(names.compareDocumentPosition(sub) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // 제목 줄 = 제목 + [묶음 고치기]
    expect(heading().parentElement!.contains(editButton())).toBe(true)
    expect(editButton().getAttribute('aria-disabled')).toBeNull()
  })

  it('AC-10045.1: 카드 겉은 보드 카드 토큰이고 [묶음 고치기]는 보조 작은 단추(ds.button.secondarySmall)다', () => {
    drawCard()
    hasAll(card(), 'rounded-st bg-surface shadow-st-card')
    hasAll(editButton(), ds.button.secondarySmall)
  })

  it('AC-10045.1: 저장된 줄이 없어 훅이 만든 제안 묶음(id 없음)도 이름 줄에 나온다', () => {
    drawCard({ groups: viewOf({ suggested: true, groups: [group('주사', ['INJ1'], 0, null), group('물리치료', ['PT1'], 1, null)] }) })
    expect(screen.getByText('주사 · 물리치료')).toBeTruthy()
  })

  it('AC-10045.1: 묶음을 읽었고 0개면 `아직 만든 묶음이 없어요.`이고 둘째 줄 · [묶음 고치기]는 그대로다', () => {
    drawCard({ groups: viewOf({ groups: [] }) })
    expect(screen.getByText(EMPTY)).toBeTruthy()
    expect(screen.getByText(SUB)).toBeTruthy()
    expect(editButton().getAttribute('aria-disabled')).toBeNull()
  })

  it('AC-10045.1: 다른 의원을 보는 중(useReadOnly)이면 [묶음 고치기]가 없다(이름 줄 · 둘째 줄은 그대로)', () => {
    drawCard({}, (node) => <ViewingProvider viewing={{ hospitalId: '00000000-0000-4000-8000-0000000000d2', name: '가짜다라정형외과의원' }}>{node}</ViewingProvider>)
    expect(heading().textContent).toBe(TITLE)
    expect(queryEdit()).toBeNull()
    expect(screen.getByText('충격파 · 도수치료 · C-arm')).toBeTruthy()
    expect(screen.getByText(SUB)).toBeTruthy()
  })
})

describe('AC-10045.2 읽는 중 · 읽기 실패', () => {
  it('AC-10045.2: 읽는 중이면 첫 줄 대신 `묶음을 읽는 중이에요`(role=status)이고 둘째 줄은 그대로, [묶음 고치기]는 aria-disabled이고 눌러도 열리지 않는다', async () => {
    const user = userEvent.setup()
    drawCard({ groups: viewOf({ state: 'reading', groups: [] }) })
    const status = screen.getByText(READING)
    expect(status.closest('[role="status"]')).not.toBeNull()
    expect(screen.queryByText(EMPTY)).toBeNull()
    expect(screen.getByText(SUB)).toBeTruthy()
    expect(editButton().getAttribute('aria-disabled')).toBe('true')
    await user.click(editButton())
    expect(heading().textContent).toBe(TITLE)
    expect(nameFields()).toHaveLength(0)
  })

  it('AC-10045.2: 읽기 실패면 E-STATS-GROUP-READ-FAILED 오류 카드 + [다시 읽기](groups.reread)이고, [묶음 고치기]는 aria-disabled이고 눌러도 열리지 않는다', async () => {
    const user = userEvent.setup()
    const view = viewOf({ state: 'read-failed', groups: [] })
    drawCard({ groups: view })
    expect(card().textContent).toContain('오류 번호 E-STATS-GROUP-READ-FAILED')
    expect(screen.queryByText(EMPTY)).toBeNull()
    expect(screen.getByText(SUB)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(view.reread).toHaveBeenCalledTimes(1)
    expect(editButton().getAttribute('aria-disabled')).toBe('true')
    await user.click(editButton())
    expect(heading().textContent).toBe(TITLE)
    expect(nameFields()).toHaveLength(0)
  })
})

describe('AC-10045.3 묶음 고치기 열기', () => {
  it('AC-10045.3: 제목이 `처방 묶음 · 묶음 고치기`가 되고 [묶음 고치기]는 숨으며, 고치기 화면이 연 때의 묶음으로 열리고 초점이 제목(tabIndex -1)으로 간다', async () => {
    const user = userEvent.setup()
    drawCard()
    await user.click(editButton())
    expect(heading().textContent).toBe(EDIT_TITLE)
    expect(screen.getByRole('region', { name: EDIT_TITLE })).toBe(card())
    expect(queryEdit()).toBeNull()
    expect(nameFields().map((field) => field.value)).toEqual(['충격파', '도수치료', 'C-arm'])
    expect(document.activeElement).toBe(heading())
    expect(heading().tabIndex).toBe(-1)
  })

  it('AC-10045.3: 불러온 기간(input)이 있으면 처방 줄에 그 기간 이름과 건수(rxPeriodCounts), 이름은 찾기 목록(불러온 날 + 묶음에 든 코드)에서 온다', async () => {
    const user = userEvent.setup()
    drawCard()
    await user.click(editButton())
    expect(within(groupAt(0)).getByText('체외충격파 1단계')).toBeTruthy()
    expect(within(groupAt(0)).getByText('최근 30일 80건')).toBeTruthy()
    expect(within(groupAt(2)).getByText('CARM1')).toBeTruthy()
  })

  it('AC-10045.3: 불러온 기간이 없으면(input null) 건수 없이 연다(counts null · 기간 이름 빈 글)', async () => {
    const user = userEvent.setup()
    drawCard({ input: null })
    await user.click(editButton())
    expect(nameFields().map((field) => field.value)).toEqual(['충격파', '도수치료', 'C-arm'])
    // 건수 글자 줄(`{기간 이름} {n}건`)이 없다 — 기간 이름이 빈 글이어도 ` 80건` 꼴로 보이지 않는다
    expect(screen.queryAllByText(/^\s*\d+건$/)).toHaveLength(0)
    expect(card().textContent).not.toMatch(/최근 30일 \d+건/)
    expect(within(groupAt(2)).getByText('CARM1')).toBeTruthy()
  })

  it('AC-10045.3: 찾기 목록은 useRxCatalog(today, revision)다 — 처음 목록을 열 때 today의 넓은 범위를 한 번 읽어 그 처방이 목록에 든다', async () => {
    const user = userEvent.setup()
    const wide = statsRange(TODAY, '12m')
    vi.mocked(readDays).mockResolvedValue(read([day('2025-06-02', [rx('WIDE1', '넓은 범위 처방', 3)])]))
    drawCard({ input: null })
    await user.click(editButton())
    expect(readDays).not.toHaveBeenCalled()
    await user.click(within(groupAt(0)).getByRole('button', { name: '+ 처방 넣기' }))
    expect(readDays).toHaveBeenCalledTimes(1)
    expect(readDays).toHaveBeenCalledWith({ from: wide.previous.from, to: wide.current.to })
    const found = await waitFor(() => {
      const box = screen.getByRole('list', { name: '찾은 처방' })
      within(box).getByText('넓은 범위 처방')
      return box
    })
    expect(within(found).getByText('CARM1')).toBeTruthy() // 어느 날에도 없고 C-arm 묶음에만 있다
  })

  it('AC-10045.3: [그만두기]는 닫고 [묶음 고치기]에 초점을 둔다. 저장을 부르지 않는다', async () => {
    const user = userEvent.setup()
    const view = viewOf()
    drawCard({ groups: view })
    await user.click(editButton())
    fireEvent.change(nameFields()[0]!, { target: { value: '바꾼 이름' } })
    await user.click(screen.getByRole('button', { name: '그만두기' }))
    expect(heading().textContent).toBe(TITLE)
    await waitFor(() => expect(document.activeElement).toBe(editButton()))
    expect(view.save).not.toHaveBeenCalled()
    expect(screen.getByText('충격파 · 도수치료 · C-arm')).toBeTruthy()
    expect(screen.queryByText(SAVED)).toBeNull()
  })

  it('AC-10045.3: 저장 실패(saveFailed)는 이번 고치기에서 [저장]을 누른 뒤에만 보인다', async () => {
    const user = userEvent.setup()
    drawCard({ groups: viewOf({ saveFailed: true }) })
    await user.click(editButton())
    expect(screen.queryByText(SAVE_FAILED)).toBeNull()
  })
})

describe('AC-10045.4 저장', () => {
  it('AC-10045.4: [저장]이 성공하면 닫고, 제목 줄 바로 아래 초록 상태 글(고정 글, role=status)을 두고 [묶음 고치기]에 초점을 둔다', async () => {
    const user = userEvent.setup()
    render(<Live />)
    await user.click(editButton())
    fireEvent.change(nameFields()[0]!, { target: { value: '체외충격파' } })
    await user.click(screen.getByRole('button', { name: '저장' }))
    const note = await screen.findByRole('status')
    expect(note.textContent).toBe(SAVED)
    hasAll(note, 'text-positive')
    expect(heading().textContent).toBe(TITLE)
    expect(heading().parentElement!.nextElementSibling).toBe(note)
    await waitFor(() => expect(document.activeElement).toBe(editButton()))
    expect(saves).toEqual([
      [
        { id: 'g0', name: '체외충격파', codes: ['ESWT1', 'ESWT7'], sortOrder: 0 },
        { id: 'g1', name: '도수치료', codes: ['도수'], sortOrder: 1 },
        { id: 'g2', name: 'C-arm', codes: ['CARM1'], sortOrder: 2 },
      ],
    ])
    // 이름 줄은 저장된 묶음으로
    expect(screen.getByText('체외충격파 · 도수치료 · C-arm')).toBeTruthy()
  })

  it('AC-10045.4: 저장 글은 처방을 바꿔 저장해도 같은 고정 글이다(savedNote를 쓰지 않음)', async () => {
    const user = userEvent.setup()
    render(<Live />)
    await user.click(editButton())
    const eswt7 = within(groupAt(0)).getByText('체외충격파 7단계').closest('li')!
    await user.click(within(eswt7).getByRole('button', { name: '지우기' }))
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect((await screen.findByRole('status')).textContent).toBe(SAVED)
    expect(saves[0]![0]!.codes).toEqual(['ESWT1'])
  })

  it('AC-10045.4: 고치기를 다시 열면 저장 글을 지우고, 그만두어도 다시 나오지 않는다', async () => {
    const user = userEvent.setup()
    render(<Live />)
    await user.click(editButton())
    await user.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByText(SAVED)
    await user.click(editButton())
    expect(screen.queryByText(SAVED)).toBeNull()
    await user.click(screen.getByRole('button', { name: '그만두기' }))
    expect(heading().textContent).toBe(TITLE)
    expect(screen.queryByText(SAVED)).toBeNull()
  })

  it('AC-10045.4: [저장]이 실패하면 열린 채 고치기 화면의 저장 실패 오류 카드가 보이고 저장 글은 없다', async () => {
    const user = userEvent.setup()
    render(<Live ok={false} />)
    await user.click(editButton())
    fireEvent.change(nameFields()[0]!, { target: { value: '체외충격파' } })
    await user.click(screen.getByRole('button', { name: '저장' }))
    const failed = await screen.findByText(SAVE_FAILED)
    expect(failed.closest('[role="alert"]')!.textContent).toContain('오류 번호 E-STATS-GROUP-SAVE-FAILED')
    expect(heading().textContent).toBe(EDIT_TITLE)
    expect(nameFields()[0]!.value).toBe('체외충격파')
    expect(screen.queryByText(SAVED)).toBeNull()
    expect(saves).toHaveLength(1)
  })
})

describe('AC-10045.5 처음 그릴 때 초점(종이에서 옴)', () => {
  const stubScroll = () => {
    const calls: { el: Element; arg: unknown }[] = []
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      value: function (this: Element, arg?: unknown) {
        calls.push({ el: this, arg })
      },
      configurable: true,
      writable: true,
    })
    return calls
  }

  it('AC-10045.5: focusOnMount면 처음 그린 뒤 제목(tabIndex -1)에 초점 + scrollIntoView({ block: start }) 뒤 onFocused를 한 번 부른다. 고치기는 열지 않는다', () => {
    const calls = stubScroll()
    const onFocused = vi.fn()
    drawCard({ focusOnMount: true, onFocused })
    expect(document.activeElement).toBe(heading())
    expect(heading().tabIndex).toBe(-1)
    expect(calls).toEqual([{ el: heading(), arg: { block: 'start' } }])
    expect(onFocused).toHaveBeenCalledTimes(1)
    expect(heading().textContent).toBe(TITLE)
    expect(nameFields()).toHaveLength(0)
  })

  it('AC-10045.5·AC-17202.1: 제목은 GroupBlock과 같은 스크롤 여백 class이고 코드로 옮긴 초점이라 고리를 그리지 않는다', () => {
    drawCard()
    hasAll(heading(), `${SCROLL_MARGIN} focus:outline-none`)
    expect(heading().tabIndex).toBe(-1)
  })

  it('AC-10045.5: focusOnMount가 없으면 초점 · 스크롤을 옮기지 않고 onFocused도 부르지 않는다', () => {
    const calls = stubScroll()
    const onFocused = vi.fn()
    drawCard({ onFocused })
    expect(document.activeElement).not.toBe(heading())
    expect(calls).toEqual([])
    expect(onFocused).not.toHaveBeenCalled()
  })

  it('AC-10045.7: 화면은 한 번만 옮긴다 — 제목 focus({ preventScroll: true }) 뒤 scrollIntoView({ block: start })', () => {
    const order: string[] = []
    const calls = stubScroll()
    const realFocus = HTMLElement.prototype.focus
    const focus = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
      order.push('focus')
      realFocus.call(this, options)
    })
    const scroll = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element, arg?: boolean | ScrollIntoViewOptions) {
      order.push('scroll')
      scroll.call(this, arg)
    }
    try {
      drawCard({ focusOnMount: true, onFocused: vi.fn() })
      const headingFocus = focus.mock.contexts.indexOf(heading())
      expect(headingFocus).toBeGreaterThanOrEqual(0)
      expect(focus.mock.calls[headingFocus]).toEqual([{ preventScroll: true }])
      expect(document.activeElement).toBe(heading())
      expect(calls).toEqual([{ el: heading(), arg: { block: 'start' } }])
      expect(order).toEqual(['focus', 'scroll'])
    } finally {
      focus.mockRestore()
    }
  })

  it('AC-10045.5: scrollIntoView가 없는 곳에서도 제목에 초점을 두고 onFocused를 부른다', () => {
    expect('scrollIntoView' in Element.prototype).toBe(false)
    const onFocused = vi.fn()
    drawCard({ focusOnMount: true, onFocused })
    expect(document.activeElement).toBe(heading())
    expect(onFocused).toHaveBeenCalledTimes(1)
  })
})

describe('AC-10045.1 · AC-1213.1 카드 파일 소스', () => {
  it('AC-10045.1·AC-1213.1: GroupEditCard.tsx는 브라우저 저장소 · document.cookie · console · lib/bridge/client · fetch( 를 쓰지 않는다', () => {
    const text = readFileSync(join(process.cwd(), 'src/components/stats/board/GroupEditCard.tsx'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, '$1')
    for (const word of ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie', 'console', 'lib/bridge/client', 'fetch(']) {
      expect(text, word).not.toContain(word)
    }
  })
})
