// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BOARD_TEMPLATES } from '@/components/stats/board/registry'
import type { BoardCtx, BoardItem, BoardPeriod, SavedTemplate } from '@/types/statsBoard'
import { ReportTab, useReport, type ReportStore } from './ReportTab'

// 보고 탭(spec stats-board REQ-10021 AC-10021.1~6, 시안 index.html?s=report, TASK-9).
// useReport = 고른 항목 · 틀 · 보고 기간(이 창 상태) + 저장된 틀 읽기·저장. 통계 탭 '보고에 넣기'도 같은 상태를 바꾼다(AC-10021.5).
// ReportTab = 위 줄 · 왼쪽 체크 목록 · 오른쪽 미리 보기. 보고 기간 BoardPeriod와 카드 그리기는 부모가 준다(부모가 그 달 자료로 그린다).
// [PDF로 받기] · [HTML로 받기]는 print.ts · download.ts를 부른다(지금은 빈 자리라 여기서는 가짜). 이름·숫자는 지어낸 값이다. 2026-12-05는 토요일이다

const hoisted = vi.hoisted(() => ({
  printReport: vi.fn<(args: { fileName: string; count: number }) => string | null>(() => null),
  downloadHtml: vi.fn<(args: unknown) => Promise<string | null>>(async () => null),
}))
vi.mock('./print', () => ({ printReport: hoisted.printReport }))
vi.mock('../export/download', () => ({ downloadHtml: hoisted.downloadHtml }))

afterEach(cleanup)
beforeEach(() => {
  hoisted.printReport.mockReset().mockReturnValue(null)
  hoisted.downloadHtml.mockReset().mockResolvedValue(null)
})

const CLINIC = '샘플정형외과의원'
const MONTHLY = BOARD_TEMPLATES.find((tpl) => tpl.id === 'monthly')!
const LAST: BoardPeriod = {
  key: 'last',
  name: '지난달',
  range: { from: '2026-11-01', to: '2026-11-30' },
  prev: { from: '2026-10-01', to: '2026-10-31' },
  prevName: '10월',
  yoy: null,
  partial: false,
  savedAt: '2026-12-05T08:55:00+09:00',
  today: '2026-12-05',
}
const THIS: BoardPeriod = { ...LAST, key: 'this', name: '이번 달', range: { from: '2026-12-01', to: '2026-12-04' }, prev: { from: '2026-11-01', to: '2026-11-04' }, prevName: '11월', partial: true }

function fakeStore(saved: SavedTemplate[] = [], over: Partial<ReportStore> = {}) {
  return {
    read: vi.fn(async () => saved),
    save: vi.fn<(template: SavedTemplate) => Promise<void>>(async () => {}),
    ...over,
  }
}

type HarnessProps = { store: ReportStore; customOk?: boolean; readOnly?: boolean }

/** 부모 흉내: 보고 기간을 BoardPeriod로 바꾸고 그 기간 자료로 카드를 그린다. 통계 탭 '보고에 넣기'는 report.toggle */
function Harness({ store, customOk = true, readOnly = false }: HarnessProps) {
  const report = useReport(store)
  const { per, custom } = report.state
  const period: BoardPeriod =
    per === 'this' ? THIS : per === 'custom' && custom !== null ? { ...LAST, key: 'custom', name: '직접', range: custom, prev: null } : LAST
  const renderCard = (item: BoardItem, ctx: BoardCtx, mode: 'preview') => (
    <article data-card={item.id} data-mode={mode} data-period={period.key} data-ctx={JSON.stringify(ctx)}>
      {item.title}
    </article>
  )
  return (
    <>
      <span data-testid="tab-count">{`보고 ${report.state.items.length}`}</span>
      <button type="button" onClick={() => report.toggle('c42')}>
        통계 탭 묶음별 추세 보고에 넣기
      </button>
      <ReportTab report={report} clinicName={CLINIC} period={period} renderCard={renderCard} customOk={customOk} readOnly={readOnly} />
    </>
  )
}

async function draw(props: Partial<HarnessProps> = {}) {
  const store = props.store ?? fakeStore()
  render(<Harness store={store} {...props} />)
  await waitFor(() => expect(store.read).toHaveBeenCalled())
  await act(async () => {})
  return store
}

const bar = () => screen.getByRole('toolbar', { name: '보고 틀과 기간' })
const tplSelect = () => screen.getByRole('combobox', { name: '보고 틀' }) as HTMLSelectElement
const perButton = (name: string) => within(screen.getByRole('group', { name: '보고 기간' })).getByRole('button', { name })
const list = () => screen.getByRole('complementary', { name: '보고에 넣을 항목' })
const paper = () => screen.getByRole('region', { name: '보고 미리 보기' })
const shown = () => [...paper().querySelectorAll<HTMLElement>('[data-card]')].map((el) => el.dataset.card)
const countText = () => within(list()).getByText((_, el) => el?.tagName === 'SPAN' && / \/ 97 고름$/.test(el.textContent ?? '')).textContent
const itemBox = (name: string) => within(list()).getByRole('checkbox', { name }) as HTMLInputElement
const notice = () => screen.findByRole('status')

describe('AC-10021.1 ReportTab: 위 줄 · 두 칸', () => {
  it('AC-10021.1: 위 줄은 보고 틀 [틀 ▾] · [이번 달 | 지난달 | 직접] · 기간 글 · [틀로 저장] · [HTML로 받기] · [PDF로 받기]다', async () => {
    await draw()
    expect(tplSelect().value).toBe('monthly')
    expect([...tplSelect().options].map((option) => option.textContent)).toEqual(BOARD_TEMPLATES.map((tpl) => tpl.name))
    expect(['이번 달', '지난달', '직접'].map((name) => perButton(name).getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false'])
    expect(within(bar()).getByText('11/1–11/30')).toBeTruthy()
    const buttons = within(bar()).getAllByRole('button').map((b) => b.textContent)
    expect(buttons).toEqual(['이번 달', '지난달', '직접', '틀로 저장', 'HTML로 받기', 'PDF로 받기'])
    expect(within(bar()).queryByText('· 바뀜')).toBeNull()
  })

  it('AC-10021.1: 아래는 왼쪽 320px 붙는 체크 목록과 오른쪽 미리 보기다', async () => {
    await draw()
    const layout = list().parentElement!
    expect(layout).toBe(paper().parentElement)
    expect(layout.className).toContain('grid-cols-[320px_minmax(0,1fr)]')
    expect(list().className).toContain('sticky')
  })

  it('AC-10021.1: 처음 틀은 월말 원장님 보고 15개 · 지난달이고, 미리 보기도 그 15개다', async () => {
    await draw()
    expect(countText()).toBe('15 / 97 고름')
    expect(shown()).toHaveLength(15)
    expect(new Set(shown())).toEqual(new Set(MONTHLY.items))
    expect(screen.getByTestId('tab-count').textContent).toBe('보고 15')
    expect(paper().querySelector('[data-card]')!.getAttribute('data-period')).toBe('last')
  })

  it('AC-10021.1: 틀을 바꾸면 그 틀 항목과 기본 기간이 된다(주간 회의 9개 · 이번 달)', async () => {
    await draw()
    fireEvent.change(tplSelect(), { target: { value: 'weekly' } })
    expect(tplSelect().value).toBe('weekly')
    expect(countText()).toBe('9 / 97 고름')
    expect(perButton('이번 달').getAttribute('aria-pressed')).toBe('true')
    expect(within(bar()).getByText('12/1–12/4')).toBeTruthy()
    expect(within(bar()).getByText('(집계 중)')).toBeTruthy()
    expect(paper().querySelector('h2')!.textContent).toBe('주간 회의')
  })

  it('AC-10021.1: 관리자 보는 중(readOnly)이면 [틀로 저장]이 없다', async () => {
    await draw({ readOnly: true })
    expect(within(bar()).queryByRole('button', { name: '틀로 저장' })).toBeNull()
    expect(within(bar()).getByRole('button', { name: 'PDF로 받기' })).toBeTruthy()
  })
})

describe('AC-10021.2·AC-10021.3 ReportTab: 고르면 미리 보기가 바뀐다', () => {
  it('AC-10021.2·AC-10021.3: 체크 목록에서 빼면 미리 보기 · 수에서 빠지고, 카드 [×]로 빼도 체크가 풀린다', async () => {
    await draw()
    fireEvent.click(itemBox('총매출·하루 평균'))
    expect(itemBox('총매출·하루 평균').checked).toBe(false)
    expect(shown()).not.toContain('c1')
    expect(countText()).toBe('14 / 97 고름')
    const c5 = paper().querySelector('[data-card="c5"]')!.parentElement!
    fireEvent.click(within(c5).getByRole('button', { name: '보고에서 빼기' }))
    expect(itemBox('건당 진료비').checked).toBe(false)
    expect(shown()).not.toContain('c5')
    expect(screen.getByTestId('tab-count').textContent).toBe('보고 13')
  })

  it('AC-10021.3: [모두 빼기] 뒤 미리 보기는 왼쪽에서 보고에 넣을 항목을 골라 주세요다', async () => {
    await draw()
    fireEvent.click(within(list()).getByRole('button', { name: '모두 빼기' }))
    expect(within(paper()).getByText('왼쪽에서 보고에 넣을 항목을 골라 주세요')).toBeTruthy()
  })
})

describe('AC-10021.4 ReportTab: 바뀜 · 틀로 저장', () => {
  it('AC-10021.4: 틀과 다르게 고르면 · 바뀜이 위 줄과 미리 보기 제목에 뜬다', async () => {
    await draw()
    fireEvent.click(itemBox('진료 1시간당 매출'))
    expect(within(bar()).getByText('· 바뀜')).toBeTruthy()
    expect(paper().querySelector('h2')!.textContent).toBe('월말 원장님 보고· 바뀜')
    fireEvent.click(itemBox('진료 1시간당 매출'))
    expect(within(bar()).queryByText('· 바뀜')).toBeNull()
  })

  it('AC-10021.4: [틀로 저장]은 그 틀 항목을 통계 탭 차례로 저장하고 알림을 띄우며 · 바뀜이 없어진다(서버로는 이때만 간다)', async () => {
    const store = await draw()
    fireEvent.click(itemBox('12달 예약·취소·안 옴'))
    fireEvent.click(itemBox('묶음별 추세'))
    expect(store.save).not.toHaveBeenCalled()
    fireEvent.click(within(bar()).getByRole('button', { name: '틀로 저장' }))
    expect((await notice()).textContent).toBe("'월말 원장님 보고' 틀에 저장했어요 · 다음에 열어도 이대로 골라져 있어요")
    expect(store.save).toHaveBeenCalledTimes(1)
    expect(store.save).toHaveBeenCalledWith({
      tpl: 'monthly',
      items: ['c85', 'c87', 'c1', 'c5', 'c2', 'c3', 'c4', 'c7', 'c18', 'c19', 'c28', 'c31', 'c35', 'c42', 'c50'],
    })
    expect(within(bar()).queryByText('· 바뀜')).toBeNull()
  })

  it('AC-10021.4: 저장된 틀은 다음에 열 때 기본 항목 대신 쓰이고 · 바뀜이 없다', async () => {
    await draw({ store: fakeStore([{ tpl: 'monthly', items: ['c42', 'c1'] }, { tpl: 'weekly', items: ['c18'] }]) })
    await waitFor(() => expect(countText()).toBe('2 / 97 고름'))
    expect(shown()).toEqual(['c1', 'c42'])
    expect(within(bar()).queryByText('· 바뀜')).toBeNull()
    fireEvent.change(tplSelect(), { target: { value: 'weekly' } })
    expect(shown()).toEqual(['c18'])
  })

  it('AC-10021.4: 저장된 틀을 읽기 전에 고르기 시작했으면 읽은 뒤에도 고른 것을 덮지 않는다', async () => {
    let answer: (rows: SavedTemplate[]) => void = () => {}
    const store = fakeStore([], { read: vi.fn(() => new Promise<SavedTemplate[]>((ok) => (answer = ok))) })
    render(<Harness store={store} />)
    fireEvent.click(itemBox('묶음별 추세'))
    await act(async () => answer([{ tpl: 'monthly', items: ['c1'] }]))
    expect(countText()).toBe('16 / 97 고름')
    // 저장된 틀과 견주므로 바뀜이다
    expect(within(bar()).getByText('· 바뀜')).toBeTruthy()
  })

  it('AC-10021.4: 저장이 실패하면 E-STATS-SAVE-FAILED 문구가 뜨고 고른 것 · 바뀜은 그대로다', async () => {
    const store = await draw({ store: fakeStore([], { save: vi.fn(async () => Promise.reject(new Error('E-STATS-SAVE-FAILED'))) }) })
    fireEvent.click(itemBox('묶음별 추세'))
    fireEvent.click(within(bar()).getByRole('button', { name: '틀로 저장' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('통계 숫자를 저장하지 못했어요 · 인터넷 연결을 확인하고 [다시 저장]을 눌러 주세요 · 오류 번호 E-STATS-SAVE-FAILED')
    expect(store.save).toHaveBeenCalledTimes(1)
    expect(itemBox('묶음별 추세').checked).toBe(true)
    expect(within(bar()).getByText('· 바뀜')).toBeTruthy()
  })

  it('AC-10021.4: 저장된 틀을 읽지 못하면 E-STATS-READ-FAILED 문구 · [다시 읽기]가 뜨고 기본 틀로 고른다', async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error('E-STATS-READ-FAILED')).mockResolvedValue([{ tpl: 'monthly', items: ['c1'] }])
    await draw({ store: fakeStore([], { read }) })
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('오류 번호 E-STATS-READ-FAILED')
    expect(countText()).toBe('15 / 97 고름')
    fireEvent.click(within(bar()).getByRole('button', { name: '다시 읽기' }))
    await waitFor(() => expect(countText()).toBe('1 / 97 고름'))
    expect(read).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('AC-10021.5 ReportTab: 통계 탭 보고에 넣기', () => {
  it('AC-10021.5: 통계 탭 카드 […] → 보고에 넣기 뒤 보고 탭을 열면 그 카드가 골라져 있고 서버로는 아무것도 가지 않는다', async () => {
    const store = fakeStore()
    function Screen() {
      const report = useReport(store)
      const inReport = report.state.items.includes('c42')
      return (
        <>
          <button type="button" onClick={() => report.toggle('c42')}>
            {inReport ? '보고에서 빼기' : '보고에 넣기'}
          </button>
          <ReportTab report={report} clinicName={CLINIC} period={LAST} renderCard={(item) => <article data-card={item.id} />} customOk readOnly={false} />
        </>
      )
    }
    render(<Screen />)
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: '보고에 넣기' }))
    expect(itemBox('묶음별 추세').checked).toBe(true)
    expect(shown()).toContain('c42')
    expect(countText()).toBe('16 / 97 고름')
    fireEvent.click(screen.getAllByRole('button', { name: '보고에서 빼기' })[0]!)
    expect(itemBox('묶음별 추세').checked).toBe(false)
    expect(store.save).not.toHaveBeenCalled()
  })

  it('AC-10021.5: 부모가 쥔 고른 수(보고 탭 수)도 같이 바뀐다', async () => {
    await draw()
    fireEvent.click(screen.getByRole('button', { name: '통계 탭 묶음별 추세 보고에 넣기' }))
    expect(screen.getByTestId('tab-count').textContent).toBe('보고 16')
    expect(itemBox('묶음별 추세').checked).toBe(true)
  })
})

describe('AC-10021.6 ReportTab: 보고 기간', () => {
  it('AC-10021.6: [이번 달]을 고르면 부모가 준 이번 달 기간 · 자료로 미리 보기를 다시 그린다', async () => {
    await draw()
    fireEvent.click(perButton('이번 달'))
    expect(perButton('이번 달').getAttribute('aria-pressed')).toBe('true')
    expect(within(paper()).getByText('12/1–12/4 (집계 중) · 비교 11/1–11/4 · 12/5 (토) 만듦 · 15개 항목')).toBeTruthy()
    const cards = [...paper().querySelectorAll<HTMLElement>('[data-card]')]
    expect(cards.every((el) => el.dataset.period === 'this' && el.dataset.mode === 'preview')).toBe(true)
    expect(JSON.parse(cards[0]!.dataset.ctx!)).toEqual({ doc: null, rx: { kind: 'all' }, cmp: 'prev' })
    fireEvent.click(perButton('지난달'))
    expect(paper().querySelector('[data-card]')!.getAttribute('data-period')).toBe('last')
  })

  it('AC-10021.6: 비트 PC가 아니면 [직접]은 눌리지 않고 직접 기간은 비트 PC에서만 볼 수 있어요가 뜬다', async () => {
    await draw({ customOk: false })
    expect(perButton('직접').getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(perButton('직접'))
    expect((await notice()).textContent).toBe('직접 기간은 비트 PC에서만 볼 수 있어요')
    expect(perButton('지난달').getAttribute('aria-pressed')).toBe('true')
    expect(within(bar()).queryByLabelText('시작')).toBeNull()
  })

  it('AC-10021.6: 비트 PC면 [직접]은 지금 기간으로 시작하는 날짜 두 칸이고, 고친 기간으로 미리 보기를 그린다', async () => {
    await draw()
    fireEvent.click(perButton('직접'))
    expect(perButton('직접').getAttribute('aria-pressed')).toBe('true')
    const from = within(bar()).getByLabelText('시작') as HTMLInputElement
    const to = within(bar()).getByLabelText('끝') as HTMLInputElement
    expect([from.value, to.value]).toEqual(['2026-11-01', '2026-11-30'])
    expect(to.max).toBe('2026-12-04')
    expect(from.min).toBe('2020-01-01')
    fireEvent.change(from, { target: { value: '2026-11-10' } })
    expect(within(paper()).getByText('11/10–11/30 · 12/5 (토) 만듦 · 15개 항목')).toBeTruthy()
    // 시작이 끝보다 뒤면 끝을 시작에 맞춘다
    fireEvent.change(from, { target: { value: '2026-12-02' } })
    expect([from.value, to.value]).toEqual(['2026-12-02', '2026-12-02'])
    // 빈 칸 · 끝난 날 뒤는 받지 않는다
    fireEvent.change(to, { target: { value: '' } })
    fireEvent.change(to, { target: { value: '2026-12-05' } })
    expect(to.value).toBe('2026-12-02')
  })
})

describe('AC-10021.1 ReportTab: [PDF로 받기] · [HTML로 받기]', () => {
  it('AC-10021.1·AC-10023.1: [PDF로 받기]는 printReport({ 파일 이름(확장자 없이), 고른 수 })를 부르고 돌려준 글을 알림으로 띄운다', async () => {
    hoisted.printReport.mockReturnValue('인쇄 창 알림')
    await draw()
    fireEvent.click(within(bar()).getByRole('button', { name: 'PDF로 받기' }))
    expect(hoisted.printReport).toHaveBeenCalledWith({ fileName: '샘플정형외과의원_월말원장님보고_2026-11', count: 15 })
    expect((await notice()).textContent).toBe('인쇄 창 알림')
  })

  it('AC-10021.1·AC-10022.1: [HTML로 받기]는 downloadHtml({ 파일 이름.html, 지금 고른 틀, 보고 기간 })을 부르고 돌려준 글을 알림으로 띄운다', async () => {
    hoisted.downloadHtml.mockResolvedValue('샘플정형외과의원_월말원장님보고_2026-11.html 파일을 받았어요')
    await draw()
    fireEvent.click(itemBox('묶음별 추세'))
    fireEvent.click(within(bar()).getByRole('button', { name: 'HTML로 받기' }))
    expect((await notice()).textContent).toBe('샘플정형외과의원_월말원장님보고_2026-11.html 파일을 받았어요')
    expect(hoisted.downloadHtml).toHaveBeenCalledTimes(1)
    const [args] = hoisted.downloadHtml.mock.calls[0]! as [{ fileName: string; template: unknown; period: BoardPeriod }]
    expect(args.fileName).toBe('샘플정형외과의원_월말원장님보고_2026-11.html')
    expect(args.template).toEqual({ id: 'monthly', name: '월말 원장님 보고', per: 'last', items: ['c85', 'c87', 'c1', 'c5', 'c2', 'c3', 'c4', 'c7', 'c18', 'c19', 'c28', 'c31', 'c35', 'c42', 'c50', 'c93'] })
    expect(args.period).toEqual(LAST)
  })

  it('AC-10021.6: 직접 기간이면 파일 이름 기간은 {YYYY-MM-DD}~{YYYY-MM-DD}다', async () => {
    await draw()
    fireEvent.click(perButton('직접'))
    fireEvent.change(within(bar()).getByLabelText('시작'), { target: { value: '2026-11-10' } })
    fireEvent.click(within(bar()).getByRole('button', { name: 'PDF로 받기' }))
    expect(hoisted.printReport).toHaveBeenCalledWith({ fileName: '샘플정형외과의원_월말원장님보고_2026-11-10~2026-11-30', count: 15 })
  })

  it('AC-10021.1: 빈 자리(null)면 알림을 띄우지 않고, 받기가 던져도 화면은 그대로다', async () => {
    hoisted.downloadHtml.mockRejectedValue(new Error('boom'))
    await draw()
    fireEvent.click(within(bar()).getByRole('button', { name: 'PDF로 받기' }))
    fireEvent.click(within(bar()).getByRole('button', { name: 'HTML로 받기' }))
    await act(async () => {})
    expect(screen.queryByRole('status')).toBeNull()
    expect(within(bar()).getByRole('button', { name: 'HTML로 받기' }).getAttribute('aria-busy')).not.toBe('true')
  })
})
