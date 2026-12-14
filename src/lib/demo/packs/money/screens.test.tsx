// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://n-medi.vercel.app/sunap" }
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { DemoContext } from '@/components/demo/useDemo'
import { ErpScreen } from '@/components/erp/ErpScreen'
import { SunapTab } from '@/components/gsheet/SunapTab'
import { WorklogScreen } from '@/components/worklog/WorklogScreen'
import { openDemoPage, TEST_TODAY } from '../../helper/kit.test.data'
import { makeWorld, sumVisits } from '../../world'
import { pack } from '.'
import { peers } from './peers.test.data'

// 맡은 탭 셋의 진짜 화면을 체험 통로 위에 띄운다(specs/demo TASK-7). 장부는 진짜 Worker가 원본 답을 읽어 만든다
const w = makeWorld(TEST_TODAY)
const won = (n: number) => n.toLocaleString('ko-KR')
// 장부 줄이 많아 jsdom에서는 한 번 찾는 데도 오래 걸린다(일꾼 여럿이 같은 PC를 쓴다)
configure({ asyncUtilTimeout: 20_000 })

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TEST_TODAY}T15:05:00+09:00`) })
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  Element.prototype.scrollIntoView ??= () => {}
  await openDemoPage({ world: w, packs: [pack, peers] })
})
afterEach(cleanup)

const show = (node: ReactElement) => render(<DemoContext.Provider value>{node}</DemoContext.Provider>)
const button = (name: string | RegExp, within_: HTMLElement = document.body) => within(within_).getByRole('button', { name })
const click = (node: HTMLElement) => fireEvent.click(node)
const type = (node: HTMLElement, value: string) => fireEvent.change(node, { target: { value } })
/** 오류 카드 · 빈 안내가 없다 */
const noTrouble = () => expect(document.body.textContent).not.toMatch(/불러오지 못|읽지 못|찾지 못|저장하지 못|연결이 끊|\bE-[A-Z]+-|도우미를 새 판/)

describe('수납일지', () => {
  const chip = () => screen.getByTestId('sunap-state').textContent
  /** 장부가 다 뜰 때까지 */
  const opened = () => screen.findByText(/비트에서 \d\d:\d\d 불러옴/)
  const rowOf = (chart: string) => screen.getByText(chart).closest('tr')!
  const open = async () => {
    const view = show(<SunapTab initialToday={TEST_TODAY} />)
    await opened()
    return view
  }

  it('AC-14005.4 · AC-14006.3: [웹앱 수납일지]로 열리고 오늘 장부의 사람 수와 수납 합이 세계와 같다', async () => {
    await open()
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('웹앱 수납일지')
    expect(chip()).toBe('마감 전')
    const visits = w.visitsOn(TEST_TODAY)
    const sum = sumVisits(visits)
    for (const v of visits) expect(screen.getByText(v.chart)).toBeTruthy()
    const text = document.body.textContent!
    for (const amount of [sum.cash, sum.card, sum.transfer]) expect(text).toContain(won(amount))
    for (const { name } of w.doctors) expect(text).toContain(name)
    expect(text).not.toContain('묶음을 골라 주세요')
    expect(within(screen.getByRole('region', { name: '지출 목록' })).getAllByLabelText('지출 내용').length).toBeGreaterThan(1)
    click(button(`신환 ${sum.new}`)) // 줄 거르기
    for (const v of visits) expect(screen.queryByText(v.chart) !== null).toBe(v.kind === 'new')
    noTrouble()
  }, 60_000)

  it('AC-14004.1 · AC-14005.1: 금액 · Block · 다음 예약 · 비고를 고치고 지출을 더하면 다시 열어도 남는다', async () => {
    const view = await open()
    const { chart } = w.visitsOn(TEST_TODAY)[0]!
    const pick = (name: RegExp) => within(rowOf(chart)).getByRole('button', { name })

    click(pick(/ 현금$/))
    type(screen.getByRole('textbox', { name: '현금' }), '12,300원')
    click(button('저장', screen.getByRole('dialog')))
    await waitFor(() => expect(pick(/ 현금$/).textContent).toBe('12,300'))

    const block = () => within(rowOf(chart)).getByRole('checkbox', { name: / Block$/ })
    const before = block().getAttribute('aria-checked')
    click(block())
    await waitFor(() => expect(block().getAttribute('aria-checked')).not.toBe(before))

    click(pick(/ 다음 예약$/))
    click(screen.getByRole('radio', { name: /^도수치료/ }))
    click(button('고르기', screen.getByRole('dialog')))
    await waitFor(() => expect(pick(/ 다음 예약$/).textContent).toContain('도수치료'))

    click(pick(/ 비고$/))
    type(screen.getByRole('textbox', { name: '비고' }), '서류 두 장 드림')
    click(button('저장', screen.getByRole('dialog')))
    await waitFor(() => expect(pick(/ 비고$/).textContent).toContain('서류 두 장 드림'))

    click(button('+ 지출 줄 더하기'))
    const memo = screen.getAllByLabelText('지출 내용').at(-1)!
    const amount = screen.getAllByLabelText('지출 금액').at(-1)!
    type(memo, '화분 물받이')
    type(amount, '4500')
    amount.focus()
    amount.blur() // 초점이 줄 밖으로 나가면 저장한다
    await waitFor(() => expect((screen.getAllByLabelText('지출 금액').at(-1) as HTMLInputElement).value).toBe('4,500'))
    await screen.findByText(/고친 칸 저장됨/)
    view.unmount()

    await open()
    await waitFor(() => expect(pick(/ 현금$/).textContent).toBe('12,300'))
    expect(block().getAttribute('aria-checked')).not.toBe(before)
    expect(pick(/ 다음 예약$/).textContent).toContain('도수치료')
    expect(pick(/ 비고$/).textContent).toContain('서류 두 장 드림')
    const memos = () => screen.getAllByLabelText('지출 내용').map((node) => (node as HTMLInputElement).value)
    expect(memos().at(-1)).toBe('화분 물받이')
    click(button('지우기', screen.getAllByLabelText('지출 내용').at(-1)!.closest('tr')!))
    await waitFor(() => expect(memos()).not.toContain('화분 물받이'))
    noTrouble()
  }, 60_000)

  it('AC-14004.1: 마감하면 다시 열어도 마감이고, 풀면 다시 고칠 수 있다. 지난 날은 이미 마감돼 있다', async () => {
    const view = await open()
    click(button('마감하기'))
    await waitFor(() => expect(chip()).toMatch(/^마감됨 · /))
    view.unmount()
    await open()
    await waitFor(() => expect(chip()).toMatch(/^마감됨 · /))
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
    click(button('마감 풀기'))
    await waitFor(() => expect(chip()).toBe('마감 전'))
    expect(button('마감하기')).toBeTruthy()

    const goBack = async (title: string) => {
      await waitFor(() => expect((button('전날') as HTMLButtonElement).disabled).toBe(false))
      click(button('전날'))
      await screen.findByText(title)
    }
    await goBack('12월 13일 (일)')
    await goBack('12월 12일 (토)')
    await waitFor(() => expect(chip()).toMatch(/^마감됨 · 13:\d\d$/)) // 토요일은 1시까지 본다
    await opened()
    for (const v of w.visitsOn('2026-12-12')) expect(screen.getByText(v.chart)).toBeTruthy()
    noTrouble()
  }, 60_000)

  it('AC-14004.1: 설정에서 예약 종류 이름을 바꾸면 다시 열어도 그 이름이다', async () => {
    const view = await open()
    click(button('설정'))
    const name = screen.getByRole('textbox', { name: '3번째 종류 이름' })
    expect((name as HTMLInputElement).value).toBe('도수치료')
    type(name, '도수·운동')
    click(button('저장', screen.getByRole('dialog')))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    view.unmount()
    await open()
    expect(document.body.textContent).toContain('도수·운동')
    noTrouble()
  }, 60_000)

  it('AC-14005.4: [구글 시트]는 아직 잇지 않은 안내이고, 설정을 열고 닫아도 오류가 없다', async () => {
    await open()
    click(screen.getByRole('tab', { name: '구글 시트' }))
    expect(await screen.findByText('수납일지 시트를 아직 연결하지 않았어요')).toBeTruthy()
    expect(document.querySelector('iframe')).toBeNull()
    noTrouble()
    click(button('설정 열기'))
    expect(await screen.findByRole('table', { name: '진료실 (1~10)' })).toBeTruthy()
    for (const { name } of w.doctors) expect(document.body.textContent).toContain(`진료실 ${name}`)
    noTrouble()
  }, 60_000)
})

describe('업무일지', () => {
  const cell = (name: string) => screen.getByLabelText(name) as HTMLInputElement
  const ready = () => screen.findByText(/비트 숫자를 \d\d:\d\d에 불러왔어요/)

  it('AC-14006.3 · AC-14005.1: 오늘 숫자를 비트에서 채우고 업무사항이 적혀 있다', async () => {
    show(<WorklogScreen initialToday={TEST_TODAY} />)
    await ready()
    const sum = sumVisits(w.visitsOn(TEST_TODAY))
    await waitFor(() => expect(cell('총진료비').value).toBe(`${won(sum.total)}원`))
    expect(cell('신환').value).toContain(String(sum.new))
    expect(cell('현금수납').value).toBe(`${won(sum.cash)}원`)
    expect(cell('카드수납').value).toBe(`${won(sum.card)}원`)
    expect(cell('업무사항').value.length).toBeGreaterThan(20)
    noTrouble()
  }, 60_000)

  it('AC-14004.1: 업무사항과 시재 장수를 적으면 저절로 저장되고 다시 열어도 남는다. 지난 날도 채워져 있다', async () => {
    const view = show(<WorklogScreen initialToday={TEST_TODAY} />)
    await ready()
    await waitFor(() => expect(cell('업무사항').value).not.toBe(''))
    fireEvent.focus(cell('업무사항'))
    type(cell('업무사항'), '오후에 소독기 점검했어요')
    fireEvent.blur(cell('업무사항'))
    type(screen.getByLabelText('5만원권 장수'), '3')
    await waitFor(() => expect(document.body.textContent).toMatch(/저장했어요 · /))
    view.unmount()

    show(<WorklogScreen initialToday={TEST_TODAY} />)
    await waitFor(() => expect(cell('업무사항').value).toBe('오후에 소독기 점검했어요'))
    expect((screen.getByLabelText('5만원권 장수') as HTMLInputElement).value).toBe('3')
    click(button('전날'))
    click(button('전날'))
    const sum = sumVisits(w.visitsOn('2026-12-12'))
    await waitFor(() => expect(cell('카드수납').value).toBe(`${won(sum.card)}원`))
    expect(cell('업무사항').value.length).toBeGreaterThan(20)
    expect(document.body.textContent).not.toContain('비트와 달라요')
    noTrouble()
  }, 60_000)
})

describe('ERP 마감', () => {
  const ready = async () => {
    show(<ErpScreen />)
    const make = await screen.findByRole('button', { name: '목록 만들기' })
    await waitFor(() => expect((make as HTMLButtonElement).disabled).toBe(false))
    await act(async () => {}) // 단추가 켜진 바로 그 순간에는 화면이 '준비됨'을 아직 적기 전이라 누른 것이 버려진다(useBitList latest)
    return make
  }

  it('AC-14005.1 · AC-14005.3 · AC-14006.3: 목록을 만들고 [ERP 열기]까지 가도 창을 열지 않고, 열리지 않는다고 알린다', async () => {
    const opened = vi.spyOn(window, 'open')
    click(await ready())
    const fill = await screen.findByRole('button', { name: 'ERP에 채우기' })
    const sum = sumVisits(w.visitsOn(TEST_TODAY))
    const numbers = document.body.textContent!.replaceAll(',', '')
    for (const n of [sum.total, sum.claim, sum.cash, sum.card]) expect(numbers).toContain(String(n))
    noTrouble()
    click(fill)
    click(await screen.findByRole('button', { name: 'ERP 열기' }))
    expect(await screen.findByText('체험판이라 ERP 창은 열리지 않아요')).toBeTruthy()
    expect(opened).not.toHaveBeenCalled()
    noTrouble()
  }, 60_000)

  it('AC-14004.1: 코드 설정이 이름과 함께 채워져 있고, 고쳐 저장하면 다시 열어도 남는다', async () => {
    await ready()
    click(button('코드 설정'))
    await waitFor(() => expect(document.body.textContent).toContain('도수치료'))
    noTrouble()
    const label = () => screen.getByDisplayValue('신경차단술') as HTMLInputElement
    type(label(), '차단술')
    fireEvent.blur(screen.getByDisplayValue('차단술'))
    click(button('저장'))
    await waitFor(() => expect(document.body.textContent).toContain('저장했어요'))
    cleanup()
    await ready()
    click(button('코드 설정'))
    expect(await screen.findByDisplayValue('차단술')).toBeTruthy()
    noTrouble()
  }, 60_000)
})
