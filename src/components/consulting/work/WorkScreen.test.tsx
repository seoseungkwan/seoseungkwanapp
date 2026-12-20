// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import { makeCost } from '@/lib/consulting/fixtures'
import { ConsultStoreError } from '@/lib/storage/consulting'
import { nestedBoxes } from '@/testing/boxes'
import type { ConsultNotes, ConsultTask, TaskDraft } from '@/types/consulting'
import { ConsultingProvider, useConsulting, type Handoff } from '../provider'
import type { ConsultingStore } from '../store'
import { makeTask, makeVisit } from '../testStore'
import { A, TODAY, workBook } from './testBook'
import { WorkScreen } from './WorkScreen'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

// 업무관리 화면(spec consulting REQ-13217): 달력 · 과제(표 · 칸반) · 타임라인 · 방문 전 한 장 · 의원 정보와 비용
const open = async (notes: Partial<ConsultNotes> = {}, over: Partial<ConsultingStore> = {}) => {
  const book = workBook(notes, over)
  const view = render(<ConsultingProvider today={TODAY} store={book.store}><WorkScreen today={TODAY} /></ConsultingProvider>)
  await screen.findByRole('group', { name: '보기' })
  return { ...book, ...view }
}
const button = (name: string | RegExp, root: HTMLElement = document.body) => within(root).getByRole('button', { name })
const see = (name: string) => fireEvent.click(button(name, screen.getByRole('group', { name: '보기' })))
const one = () => fireEvent.click(button('의원 하나', screen.getByRole('group', { name: '볼 의원' })))
const day = (text: string) => fireEvent.click(button(new RegExp(`^${text}`)))
const rowOf = (title: string) => button(title).closest('tr')!
afterEach(cleanup)

it('AC-17209.1 업무관리의 보기 다섯 개는 작은 탭이고 고른 보기만 강조한다', async () => {
  await open()
  see('과제')
  const group = screen.getByRole('group', { name: '보기' })
  const tabs = within(group).getAllByRole('button')
  expect(tabs.map((tab) => tab.textContent)).toEqual(['달력', '과제', '타임라인', '방문 전 한 장', '의원 정보와 비용'])
  const pill = ds.tabs.pill
  expect([...group.classList]).toEqual(expect.arrayContaining(pill.row.split(' ')))
  for (const tab of tabs) {
    const active = tab.textContent === '과제'
    const item = pill.item.split(' ').filter((c) => !c.startsWith('max-md:'))
    expect([...tab.classList]).toEqual(expect.arrayContaining(active ? item.filter((c) => c !== 'text-ink-2') : item))
    for (const c of pill.on.split(' ')) expect(tab.classList.contains(c), c).toBe(active)
  }
})

describe('달력', () => {
  const notes = {
    visits: [
      makeVisit({ day: '2026-12-03', nextDay: '2026-12-17', title: '첫 방문' }),
      makeVisit({ id: 'v2', clinicId: 'b', status: 'planned', day: '2026-12-17', title: '12월 미팅', kind: 'meeting' }),
      makeVisit({ id: 'v3', clinicId: 'b', day: '2027-01-12', title: '새해 방문', status: 'planned' }),
    ],
    tasks: [makeTask({ title: '안내판 바꾸기', due: '2026-12-10', owner: '김 부장' })],
  }
  it('AC-13217.4: 모든 의원의 방문 · 다음 방문 · 과제 기한이 의원 이름과 함께 한 달력에 나오고, 날을 누르면 그날 줄이 나온다', async () => {
    await open(notes)
    expect(screen.getByRole('heading', { name: '2026년 12월' })).toBeTruthy()
    const grid = screen.getByRole('group', { name: '2026년 12월 달력' })
    expect(within(grid).getByTitle('방문 · 가나정형외과 · 첫 방문')).toBeTruthy()
    expect(within(grid).getByTitle('예정 · 다라통증의학과 · 12월 미팅')).toBeTruthy()
    expect(within(grid).getByTitle('늦음 · 가나정형외과 · 안내판 바꾸기')).toBeTruthy()
    expect(within(grid).getByTitle(/^다음 · 가나정형외과/)).toBeTruthy()
    day('12월 17일')
    const list = screen.getByRole('region', { name: /12월 17일/ })
    expect(within(list).getByText('12월 미팅')).toBeTruthy()
    expect(within(list).getByText(/12월 3일 방문 때 정한 다음 방문/)).toBeTruthy()
    fireEvent.click(button('다음 달'))
    expect(screen.getByRole('heading', { name: '2027년 1월' })).toBeTruthy()
    expect(screen.getByTitle('예정 · 다라통증의학과 · 새해 방문')).toBeTruthy()
    fireEvent.click(button('이번 달'))
    expect(screen.getByRole('heading', { name: '2026년 12월' })).toBeTruthy()
  })
  it('AC-13217.4: 다음 방문 예정이 그날 잡은 방문으로 채워졌으면 한 줄만 나온다', async () => {
    await open({ visits: [makeVisit({ day: '2026-12-03', nextDay: '2026-12-17' }), makeVisit({ id: 'v2', status: 'planned', day: '2026-12-17', title: '잡은 방문' })] })
    const grid = screen.getByRole('group', { name: /달력/ })
    expect(within(grid).queryByTitle(/^다음/)).toBeNull()
    expect(within(grid).getByTitle(/잡은 방문/)).toBeTruthy()
  })
  it('AC-13217.4: 의원 하나로 바꾸면 그 의원 것만 나온다', async () => {
    await open(notes)
    one()
    expect(screen.queryByTitle(/다라통증의학과/)).toBeNull()
    expect(screen.getAllByTitle(/가나정형외과/).length).toBeGreaterThan(0)
  })
  it('AC-13217.1: 날을 고르고 [이 날로 방문 적기]를 누르면 그 날이 든 방문 창이 열리고, 저장하면 달력에 나온다', async () => {
    const { saveVisit } = await open()
    one()
    day('12월 18일')
    fireEvent.click(button('이 날로 방문 적기'))
    const dialog = screen.getByRole('dialog', { name: '방문 적기' })
    expect(within(dialog).getByLabelText<HTMLInputElement>('날').value).toBe('2026-12-18')
    expect(within(dialog).getByLabelText<HTMLSelectElement>('상태').value).toBe('planned')
    fireEvent.change(within(dialog).getByLabelText(/^제목/), { target: { value: '연말 점검' } })
    fireEvent.click(button('저장', dialog))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(saveVisit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ clinicId: 'a', day: '2026-12-18', status: 'planned', title: '연말 점검' }))
    expect(screen.getByTitle('예정 · 가나정형외과 · 연말 점검')).toBeTruthy()
  })
  it('AC-13217.4: 달력의 줄을 누르면 그 기록이 열린다', async () => {
    await open(notes)
    fireEvent.click(screen.getByTitle('늦음 · 가나정형외과 · 안내판 바꾸기'))
    expect(within(screen.getByRole('dialog', { name: '과제' })).getByLabelText<HTMLInputElement>(/^제목/).value).toBe('안내판 바꾸기')
  })
})

describe('과제 표', () => {
  const tasks = [
    makeTask({ title: '안내판 바꾸기', due: '2026-12-10', category: 'desk' }),
    makeTask({ id: 't2', clinicId: 'b', title: '야간 진료 검토', due: '2026-12-30', category: 'hours', status: 'doing' }),
    makeTask({ id: 't3', title: '블로그 정리', category: 'marketing', status: 'done', doneOn: '2026-12-01' }),
  ]
  it('AC-13217.2: 상태를 끝냄으로 바꾸면 끝낸 날이 오늘로, 되돌리면 빈칸으로 함께 저장된다', async () => {
    const { saveTask } = await open({ tasks })
    see('과제')
    fireEvent.change(screen.getByLabelText('안내판 바꾸기 상태'), { target: { value: 'done' } })
    await waitFor(() => expect(saveTask).toHaveBeenCalledTimes(1))
    expect(saveTask.mock.calls[0][0]).toMatchObject({ id: 't1', status: 'done', doneOn: TODAY, title: '안내판 바꾸기', due: '2026-12-10' })
    expect(saveTask.mock.calls[0][0]).not.toHaveProperty('createdAt')
    fireEvent.change(screen.getByLabelText('상태로 거르기'), { target: { value: 'done' } })
    fireEvent.change(await screen.findByLabelText('블로그 정리 상태'), { target: { value: 'doing' } })
    await waitFor(() => expect(saveTask).toHaveBeenCalledTimes(2))
    expect(saveTask.mock.calls[1][0]).toMatchObject({ id: 't3', status: 'doing', doneOn: null })
  })
  it('AC-13217.2: 중요도 · 담당 · 기한도 표에서 바꾼다. 담당과 기한은 칸을 떠날 때 저장하고, 이어서 바꾼 것이 앞의 것을 되돌리지 않는다', async () => {
    const { saveTask } = await open({ tasks })
    see('과제')
    fireEvent.change(screen.getByLabelText('안내판 바꾸기 중요도'), { target: { value: 'high' } })
    const owner = screen.getByLabelText('안내판 바꾸기 담당')
    fireEvent.change(owner, { target: { value: '이 과장' } })
    expect(saveTask).toHaveBeenCalledTimes(1)
    fireEvent.blur(owner)
    const due = screen.getByLabelText('안내판 바꾸기 기한')
    fireEvent.change(due, { target: { value: '2026-12-20' } })
    fireEvent.blur(due)
    await waitFor(() => expect(saveTask.mock.calls.at(-1)?.[0]).toMatchObject({ priority: 'high', owner: '이 과장', due: '2026-12-20' }))
    const calls = saveTask.mock.calls.length
    fireEvent.blur(screen.getByLabelText('안내판 바꾸기 기한'))
    expect(saveTask).toHaveBeenCalledTimes(calls)
  })
  it('AC-13217.2: 의원 · 상태 · 분류 · 늦은 것만으로 거른다. 처음에는 안 끝난 것만 나온다', async () => {
    await open({ tasks })
    see('과제')
    const titles = () => ['안내판 바꾸기', '야간 진료 검토', '블로그 정리'].filter((name) => screen.queryByRole('button', { name }))
    expect(titles()).toEqual(['안내판 바꾸기', '야간 진료 검토'])
    expect(within(rowOf('안내판 바꾸기')).getByText('늦음')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('늦은 것만'))
    expect(titles()).toEqual(['안내판 바꾸기'])
    fireEvent.click(screen.getByLabelText('늦은 것만'))
    fireEvent.change(screen.getByLabelText('분류로 거르기'), { target: { value: 'hours' } })
    expect(titles()).toEqual(['야간 진료 검토'])
    fireEvent.change(screen.getByLabelText('분류로 거르기'), { target: { value: 'all' } })
    fireEvent.change(screen.getByLabelText('상태로 거르기'), { target: { value: 'all' } })
    expect(titles()).toHaveLength(3)
    one()
    expect(titles()).toEqual(['안내판 바꾸기', '블로그 정리'])
  })
  it('AC-13217.2: 저장이 실패하면 바꾼 글이 그대로 남고 번호가 나오며, [다시 저장]이 된다', async () => {
    let fail = true
    const saveTask = vi.fn(async (draft: TaskDraft): Promise<ConsultTask> => {
      if (fail) throw new ConsultStoreError('E-CONSULT-SAVE')
      return makeTask({ ...draft, id: draft.id })
    })
    await open({ tasks }, { saveTask })
    see('과제')
    const owner = () => screen.getByLabelText<HTMLInputElement>('안내판 바꾸기 담당')
    fireEvent.change(owner(), { target: { value: '이 과장' } })
    fireEvent.blur(owner())
    await screen.findByText(/E-CONSULT-SAVE/)
    expect(owner().value).toBe('이 과장')
    fail = false
    fireEvent.click(button('다시 저장'))
    await waitFor(() => expect(screen.queryByText(/E-CONSULT-SAVE/)).toBeNull())
    expect(saveTask.mock.calls.at(-1)?.[0]).toMatchObject({ owner: '이 과장' })
  })
})

describe('과제 표에서 실패했을 때', () => {
  it('AC-13217.2: [되돌리기]를 누르면 저장된 값으로 돌아간다', async () => {
    await open({ tasks: [makeTask({ title: '안내판 바꾸기', owner: '김 부장' })] }, { saveTask: () => Promise.reject(new ConsultStoreError('E-CONSULT-SAVE')) })
    see('과제')
    fireEvent.change(screen.getByLabelText('안내판 바꾸기 상태'), { target: { value: 'hold' } })
    await screen.findByText(/E-CONSULT-SAVE/)
    expect(screen.getByLabelText<HTMLSelectElement>('안내판 바꾸기 상태').value).toBe('hold')
    // 다른 보기에 다녀와도 저장 못 한 값과 안내가 남는다
    see('달력')
    see('과제')
    expect(screen.getByLabelText<HTMLSelectElement>('안내판 바꾸기 상태').value).toBe('hold')
    fireEvent.click(button('되돌리기'))
    expect(screen.getByLabelText<HTMLSelectElement>('안내판 바꾸기 상태').value).toBe('open')
    expect(screen.queryByText(/E-CONSULT-SAVE/)).toBeNull()
  })
})

describe('과제 칸반', () => {
  const tasks = [makeTask({ title: '안내판 바꾸기' }), makeTask({ id: 't2', clinicId: 'b', title: '야간 진료 검토', status: 'doing' })]
  const board = () => fireEvent.click(button('칸반', screen.getByRole('group', { name: '과제 모양' })))
  const column = (name: string) => screen.getByRole('region', { name: new RegExp(`^${name}`) })
  it('AC-13217.2: 상태 칸 다섯에 나뉘어 나오고, 카드의 고르기로 상태를 바꾼다(키보드)', async () => {
    const { saveTask } = await open({ tasks })
    see('과제')
    board()
    for (const name of ['할 일', '하는 중', '미뤄 둠', '끝냄', '그만둠']) expect(column(name)).toBeTruthy()
    expect(button('안내판 바꾸기', column('할 일'))).toBeTruthy()
    fireEvent.change(within(column('할 일')).getByLabelText('안내판 바꾸기 상태'), { target: { value: 'done' } })
    await waitFor(() => expect(saveTask).toHaveBeenCalledWith(expect.objectContaining({ id: 't1', status: 'done', doneOn: TODAY })))
    expect(button('안내판 바꾸기', column('끝냄'))).toBeTruthy()
    expect(document.activeElement).toBe(within(column('끝냄')).getByLabelText('안내판 바꾸기 상태')) // 옮긴 카드에 초점이 남는다
  })
  it('AC-13217.2: 카드를 끌어 다른 칸에 놓으면 상태가 바뀌고, 같은 칸에 놓으면 저장하지 않는다', async () => {
    const { saveTask } = await open({ tasks })
    see('과제')
    board()
    const dataTransfer = { setData: vi.fn(), effectAllowed: '', dropEffect: '' }
    const drag = (to: string) => {
      fireEvent.dragStart(button('안내판 바꾸기').closest('li')!, { dataTransfer })
      fireEvent.dragOver(column(to), { dataTransfer })
      fireEvent.drop(column(to), { dataTransfer })
    }
    drag('할 일')
    expect(saveTask).not.toHaveBeenCalled()
    drag('미뤄 둠')
    await waitFor(() => expect(saveTask).toHaveBeenCalledWith(expect.objectContaining({ id: 't1', status: 'hold', doneOn: null })))
  })
})

describe('타임라인', () => {
  const notes: Partial<ConsultNotes> = {
    visits: [makeVisit({ title: '첫 방문', summary: '접수대를 함께 봤어요', requests: '안내판 바꾸기' }), makeVisit({ id: 'v2', clinicId: 'b', title: '다른 의원' })],
    tasks: [makeTask({ title: '안내판 바꾸기' })],
    logs: [{ id: 1, clinicId: 'a', taskId: 't1', kind: 'status', before: 'open', after: 'doing', note: null, at: '2026-12-05T01:00:00Z' }],
    files: [{ id: 'f1', clinicId: 'a', taskId: null, visitId: 'v1', name: '접수대.jpg', mime: 'image/jpeg', size: 2048, createdAt: '2026-12-02T01:00:00Z' }],
    reports: [{ id: 'r1', clinicId: 'a', month: '2026-11', audience: 'owner', title: '11월 보고서', ai: false, createdAt: '2026-12-08T01:00:00Z' }],
  }
  it('AC-13217.3: 고른 의원의 방문 · 과제 바뀜 · 파일 · 보고서가 최근 먼저 나오고, 지난 방문을 누르면 그 기록이 열린다', async () => {
    await open(notes)
    see('타임라인')
    const text = screen.getByRole('list', { name: '가나정형외과 타임라인' }).textContent!
    const order = ['11월 보고서', '상태: 할 일 → 하는 중', '접수대.jpg', '첫 방문'].map((t) => text.indexOf(t))
    expect(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1]))).toBe(true)
    expect(text).toContain('접수대를 함께 봤어요')
    expect(text).not.toContain('다른 의원')
    fireEvent.click(button('첫 방문'))
    expect(within(screen.getByRole('dialog', { name: '방문 기록' })).getByLabelText<HTMLTextAreaElement>(/^내용/).value).toBe('접수대를 함께 봤어요')
  })
  it('AC-13217.3: 쌓인 것이 없으면 무엇을 하면 되는지 말한다', async () => {
    await open()
    see('타임라인')
    expect(screen.getByText(/아직 쌓인 기록이 없어요/)).toBeTruthy()
  })
})

describe('방문 전 한 장', () => {
  it('AC-13217.7: 의원을 고르면 지난 방문 뒤 달라진 숫자 · 과제 · 지난 요청 · 여쭤볼 것이 저절로 나오고 인쇄가 된다', async () => {
    const print = vi.fn()
    vi.stubGlobal('print', print)
    await open({
      visits: [makeVisit({ day: '2026-11-12', requests: '안내판 바꾸기\n야간 진료 검토' }), makeVisit({ id: 'v2', day: '2026-12-15', status: 'planned' })],
      tasks: [makeTask({ title: '신환 경로 적기', due: '2026-12-10' }), makeTask({ id: 't2', visitId: 'v1', title: '안내판 바꾸기', status: 'doing' })],
    })
    see('방문 전 한 장')
    expect(screen.getByText(/11월 12일 방문 뒤 30일과 그 앞 30일/)).toBeTruthy()
    expect(screen.getByText(/다음 방문 12월 15일/)).toBeTruthy()
    expect(screen.getByText('하루 평균 매출')).toBeTruthy()
    expect(screen.getByText('야간 진료 검토')).toBeTruthy()
    expect(screen.getByText(/12월 10일까지 하기로 한 ‘신환 경로 적기’/)).toBeTruthy()
    fireEvent.click(button('인쇄'))
    expect(print).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })
  it('AC-13217.7: 방문한 적이 없으면 그렇다고 말하고, 다른 의원을 고르면 바로 그 의원 것이 나온다', async () => {
    await open({ visits: [makeVisit({ day: '2026-11-12' })] })
    see('방문 전 한 장')
    fireEvent.click(button(/^가나정형외과/))
    fireEvent.click(screen.getByRole('option', { name: /다라통증의학과/ }))
    expect(screen.getByText(/아직 다녀온 기록이 없어요/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: /다라통증의학과/ })).toBeTruthy()
  })
})

describe('의원 정보와 비용', () => {
  const info = { id: 'a', manager: '김 실장', openedOn: '2020-03-02', district: '역 앞', doctors: 2, beds: null, rooms: 0, memo: null }
  it('AC-13217.8: 적은 정보가 저장되고, 빈 칸은 모름(null), 0은 0으로 남는다', async () => {
    const { saveInfo } = await open({ infos: [info] })
    see('의원 정보와 비용')
    expect(screen.getByLabelText<HTMLInputElement>('담당자').value).toBe('김 실장')
    fireEvent.change(screen.getByLabelText('베드'), { target: { value: '12' } })
    fireEvent.change(screen.getByLabelText('원장님 수'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('상권'), { target: { value: ' ' } })
    fireEvent.click(button('의원 정보 저장'))
    await waitFor(() => expect(saveInfo).toHaveBeenCalledExactlyOnceWith({ ...info, beds: 12, doctors: null, district: null }))
    expect(await screen.findByText('저장했어요')).toBeTruthy()
  })
  it('AC-13217.8: 달마다 비용을 적고 고치고 지운다. 앞 줄을 이어받고 빈 칸은 모름이다', async () => {
    const { saveCost, deleteCost } = await open({ costs: [{ ...makeCost('2026-10', { rent: 12_000_000, mgmt: 0 }), id: 'a' }] })
    see('의원 정보와 비용')
    const table = screen.getByRole('table', { name: '달마다 비용' })
    expect(within(table).getByText('12,000,000')).toBeTruthy()
    expect(within(table).getByText('0')).toBeTruthy()
    expect(within(table).getAllByText('모름').length).toBeGreaterThan(0)
    fireEvent.click(button('비용 적기'))
    const dialog = screen.getByRole('dialog', { name: '비용 적기' })
    expect(within(dialog).getByLabelText<HTMLInputElement>('시작하는 달').value).toBe('2026-12')
    expect(within(dialog).getByLabelText<HTMLInputElement>('월세').value).toBe('12,000,000')
    fireEvent.change(within(dialog).getByLabelText('월세'), { target: { value: '13000000' } })
    fireEvent.change(within(dialog).getByLabelText('재료비'), { target: { value: '5000000' } })
    fireEvent.click(button('저장', dialog))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(saveCost).toHaveBeenCalledExactlyOnceWith({ ...makeCost('2026-12', { rent: 13_000_000, mgmt: 0, material: 5_000_000 }), id: 'a' })
    fireEvent.click(button('2026년 10월 비용 지우기'))
    const ask = screen.getByRole('dialog', { name: /비용을 지울까요/ })
    expect(deleteCost).not.toHaveBeenCalled()
    fireEvent.click(button('지우기', ask))
    await waitFor(() => expect(deleteCost).toHaveBeenCalledExactlyOnceWith('a', '2026-10'))
  })
  it('AC-13217.8: 처음 적는 비용은 다 찬 지난달부터로 열려 지난달 셈에 바로 들어간다', async () => {
    await open()
    see('의원 정보와 비용')
    fireEvent.click(button('비용 적기'))
    expect(within(screen.getByRole('dialog', { name: '비용 적기' })).getByLabelText<HTMLInputElement>('시작하는 달').value).toBe('2026-11')
  })
  it('AC-13217.8: 비용이 다음 줄까지 이어진다는 것과, 직원 탭 급여가 있으면 인건비가 거기서 잡힌다는 것을 알린다', async () => {
    await open()
    see('의원 정보와 비용')
    expect(screen.getByText(/다음 줄이 나올 때까지/)).toBeTruthy()
    expect(screen.getByText(/직원 탭에 급여가 있으면/)).toBeTruthy()
  })
  it('AC-13217.8: 기록을 못 읽었으면 빈 칸 대신 다시 불러오기가 나온다(덮어쓰지 않게)', async () => {
    const book = workBook({}, { notes: () => Promise.reject(new Error('x')) })
    render(<ConsultingProvider today={TODAY} store={book.store}><WorkScreen today={TODAY} /></ConsultingProvider>)
    await screen.findByText(/E-CONSULT-READ/)
    expect(screen.queryByLabelText('담당자')).toBeNull()
    expect(screen.queryByRole('button', { name: '방문 적기' })).toBeNull()
  })
})

describe('다른 화면에서 넘어옴', () => {
  const arrive = async (hand: Handoff, notes: Partial<ConsultNotes> = {}) => {
    const book = workBook(notes)
    function Giver() {
      const { give, handoff } = useConsulting()
      return <button type="button" onClick={() => give(hand)}>{`넘기기 ${handoff === null ? '빔' : '있음'}`}</button>
    }
    render(<ConsultingProvider today={TODAY} store={book.store}><Giver /><WorkScreen today={TODAY} /></ConsultingProvider>)
    fireEvent.click(await screen.findByRole('button', { name: '넘기기 빔' }))
    return book
  }
  it('AC-13217.2: 과제를 받으면 그 과제 창이 열리고 한 번만 쓴다', async () => {
    await arrive({ task: 't1' }, { tasks: [makeTask({ title: '안내판 바꾸기' })] })
    const dialog = await screen.findByRole('dialog', { name: '과제' })
    expect(within(dialog).getByLabelText<HTMLInputElement>(/^제목/).value).toBe('안내판 바꾸기')
    expect(screen.getByText('넘기기 빔')).toBeTruthy()
    fireEvent.click(button('닫기', dialog))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('AC-13217.1: 방문을 받으면 그 방문 창이 열린다', async () => {
    await arrive({ visit: 'v1' }, { visits: [makeVisit({ title: '첫 방문' })] })
    expect(within(await screen.findByRole('dialog', { name: '방문 기록' })).getByLabelText<HTMLInputElement>(/^제목/).value).toBe('첫 방문')
  })
  it('AC-13217.2: 새 과제의 첫 값을 받으면 그 값이 든 과제 창이 열린다', async () => {
    const { saveTask } = await arrive({ draft: { clinicId: 'b', title: '신환 경로 적기', category: 'fresh', metric: 'freshPerDay', priority: 'high' } })
    fireEvent.click(button('저장', await screen.findByRole('dialog', { name: '과제 적기' })))
    await waitFor(() => expect(saveTask).toHaveBeenCalledWith(expect.objectContaining({ clinicId: 'b', title: '신환 경로 적기', category: 'fresh', metric: 'freshPerDay', priority: 'high', status: 'open', doneOn: null })))
  })
  it('AC-13217.2: 지워진 과제를 받으면 창 대신 말로 알린다', async () => {
    await arrive({ task: 'gone' })
    expect(await screen.findByText(/찾지 못했어요/)).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('모양과 글', () => {
  it('AC-13217.4: 주 단추는 하나, 상자 안 상자 없음, 쉬운 말(병원 · 영어 약자 · 딱딱한 말끝 없음)', async () => {
    const { container } = await open({ visits: [makeVisit({ day: '2026-11-12' })], tasks: [makeTask({ due: '2026-12-10' })], costs: [{ ...makeCost('2026-10'), id: A.id }] })
    for (const name of ['달력', '과제', '타임라인', '방문 전 한 장', '의원 정보와 비용']) {
      see(name)
      expect(nestedBoxes(container), name).toEqual([])
      expect([...container.querySelectorAll('button')].filter((b) => b.className.split(' ').includes('bg-action')).map((b) => b.textContent), name).toEqual(['방문 적기'])
      expect(container.textContent, name).not.toMatch(/병원|F\/U|니다[.\s]/)
      expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
    }
  })
})
