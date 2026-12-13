// @vitest-environment jsdom
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConsultStoreError } from '@/lib/storage/consulting'
import type { ConsultFile, ConsultNotes, Visit, VisitDraft } from '@/types/consulting'
import { ConsultingProvider } from '../provider'
import type { ConsultingStore } from '../store'
import { makeTask, makeVisit } from '../testStore'
import { TODAY, workBook } from './testBook'
import { WorkScreen } from './WorkScreen'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

// 방문 창 · 과제 창(spec consulting REQ-13217): 저장 값 · 실패하면 글이 남음 · 두 번 눌러도 한 번 · 파일 · 지우기 확인
const open = async (notes: Partial<ConsultNotes> = {}, over: Partial<ConsultingStore> = {}) => {
  const book = workBook(notes, over)
  render(<ConsultingProvider today={TODAY} store={book.store}><WorkScreen today={TODAY} /></ConsultingProvider>)
  await screen.findByRole('group', { name: '보기' })
  return book
}
const button = (name: string | RegExp, root: HTMLElement = document.body) => within(root).getByRole('button', { name })
const type = (root: HTMLElement, label: string | RegExp, value: string) => fireEvent.change(within(root).getByLabelText(label), { target: { value } })
const dialogOf = (name: string | RegExp) => screen.getByRole('dialog', { name })
const choose = (root: HTMLElement, ...files: File[]) => fireEvent.change(root.querySelector('input[type=file]')!, { target: { files } })
const photo = new File(['x'], '접수대.jpg', { type: 'image/jpeg' })
const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

beforeEach(() => {
  URL.revokeObjectURL = vi.fn()
})
afterEach(cleanup)

describe('방문 창', () => {
  const start = () => {
    fireEvent.click(button('방문 적기'))
    return dialogOf('방문 적기')
  }
  it('AC-13217.1: 종류 · 날 · 다음 방문 예정 · 만난 분 · 내용 · 요청 사항이 그대로 저장된다', async () => {
    const { saveVisit } = await open()
    const dialog = start()
    type(dialog, /^의원/, 'b')
    type(dialog, '종류', 'meeting')
    type(dialog, '날', '2026-12-11')
    type(dialog, /^다음 방문 예정/, '2026-12-28')
    type(dialog, /^만난 분/, '원장님, 실장님')
    type(dialog, /^내용/, '11월 숫자를 함께 봤어요')
    type(dialog, /^요청 사항/, '안내판 바꾸기')
    fireEvent.click(button('저장', dialog))
    await gone()
    expect(saveVisit).toHaveBeenCalledExactlyOnceWith({
      clinicId: 'b', kind: 'meeting', status: 'done', day: '2026-12-11', nextDay: '2026-12-28', title: '미팅', attendee: '원장님, 실장님', summary: '11월 숫자를 함께 봤어요', requests: '안내판 바꾸기', state: null,
    })
  })
  it('AC-13217.1: 의원을 안 골랐거나 날이 맞지 않으면 저장하지 않고 그 칸에 말한다', async () => {
    const { saveVisit } = await open()
    const dialog = start()
    fireEvent.click(button('저장', dialog))
    expect(within(dialog).getByText('의원을 골라 주세요')).toBeTruthy()
    type(dialog, /^의원/, 'a')
    type(dialog, /^다음 방문 예정/, '2026-12-01')
    fireEvent.click(button('저장', dialog))
    expect(within(dialog).getByText(/방문한 날보다 뒤/)).toBeTruthy()
    type(dialog, /^다음 방문 예정/, '')
    type(dialog, '날', '2026-12-21')
    expect(within(dialog).getByLabelText<HTMLSelectElement>('상태').value).toBe('planned')
    type(dialog, '상태', 'done')
    fireEvent.click(button('저장', dialog))
    expect(within(dialog).getByText(/아직 오지 않은 날/)).toBeTruthy()
    expect(saveVisit).not.toHaveBeenCalled()
  })
  it('AC-13217.1: 저장이 실패하면 적은 글이 그대로 남고 번호가 나온다. 저장하는 동안 두 번 눌러도 한 번만 부른다', async () => {
    let fail: (e: Error) => void = () => undefined
    const saveVisit = vi.fn(() => new Promise<Visit>((_, reject) => { fail = reject }))
    await open({}, { saveVisit })
    const dialog = start()
    type(dialog, /^의원/, 'a')
    type(dialog, /^내용/, '남아야 하는 글')
    fireEvent.click(button('저장', dialog))
    fireEvent.click(button('저장', dialog))
    expect(saveVisit).toHaveBeenCalledTimes(1)
    expect(button('저장', dialog).getAttribute('aria-busy')).toBe('true')
    await act(async () => fail(new ConsultStoreError('E-CONSULT-SAVE')))
    expect(within(dialog).getByText(/E-CONSULT-SAVE/)).toBeTruthy()
    expect(within(dialog).getByLabelText<HTMLTextAreaElement>(/^내용/).value).toBe('남아야 하는 글')
  })
  it('AC-13217.1: 전화번호 모양을 적으면 그 칸에 말하고 저장하지 않는다', async () => {
    const { saveVisit } = await open()
    const dialog = start()
    type(dialog, /^의원/, 'a')
    type(dialog, /^만난 분/, '010-1234-5678')
    expect(within(dialog).getByText(/개인정보는 적지 않아요/)).toBeTruthy()
    fireEvent.click(button('저장', dialog))
    await act(async () => undefined)
    expect(saveVisit).not.toHaveBeenCalled()
  })
  it('AC-13217.5: 저장 전에 고른 파일은 저장한 뒤 그 방문에 붙는다. 올리기가 실패해도 다시 누르면 같은 방문에 붙는다', async () => {
    let fail = true
    const uploadFile = vi.fn(async (input: { clinicId: string; taskId: string | null; visitId: string | null; file: File }): Promise<ConsultFile> => {
      if (fail) throw new ConsultStoreError('E-CONSULT-FILE')
      return { id: 'f1', clinicId: input.clinicId, taskId: input.taskId, visitId: input.visitId, name: input.file.name, mime: input.file.type, size: 1, createdAt: `${TODAY}T01:00:00Z` }
    })
    const { saveVisit } = await open({}, { uploadFile })
    const dialog = start()
    type(dialog, /^의원/, 'a')
    choose(dialog, photo)
    expect(within(dialog).getByText('접수대.jpg')).toBeTruthy()
    expect(uploadFile).not.toHaveBeenCalled()
    fireEvent.click(button('저장', dialog))
    await screen.findByText(/E-CONSULT-FILE/)
    fail = false
    fireEvent.click(button('저장', screen.getByRole('dialog')))
    await gone()
    expect(saveVisit.mock.calls.map(([draft]: [VisitDraft]) => draft.id)).toEqual([undefined, 'new-v1'])
    expect(uploadFile).toHaveBeenLastCalledWith({ clinicId: 'a', taskId: null, visitId: 'new-v1', file: photo })
  })

  const visits = [makeVisit({ title: '첫 방문', requests: '- 안내판 바꾸기\n- 야간 진료 검토' })]
  const reopen = () => {
    fireEvent.click(screen.getByTitle(/첫 방문/))
    return dialogOf('방문 기록')
  }
  const file: ConsultFile = { id: 'f1', clinicId: 'a', taskId: null, visitId: 'v1', name: '접수대.jpg', mime: 'image/jpeg', size: 2048, createdAt: '2026-12-02T01:00:00Z' }
  it('AC-13217.5: 저장된 방문에서는 고르자마자 올라가고, 사진 보기 · 받기가 된다. 본 사진 주소는 거둔다', async () => {
    const { uploadFile, downloadFile, openImage } = await open({ visits, files: [file, { ...file, id: 'f2', name: '메모.pdf', mime: 'application/pdf' }] })
    const dialog = reopen()
    choose(dialog, new File(['y'], '대기실.png', { type: 'image/png' }))
    await waitFor(() => expect(uploadFile).toHaveBeenCalledWith(expect.objectContaining({ clinicId: 'a', visitId: 'v1', taskId: null })))
    expect(within(dialog).queryByRole('button', { name: '메모.pdf 보기' })).toBeNull()
    fireEvent.click(button('접수대.jpg 보기', dialog))
    expect((await within(dialog).findByRole('img', { name: '접수대.jpg' })).getAttribute('src')).toBe('blob:picture')
    expect(openImage).toHaveBeenCalledTimes(1)
    fireEvent.click(button('접수대.jpg 접기', dialog))
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:picture')
    fireEvent.click(button('접수대.jpg 보기', dialog))
    await within(dialog).findByRole('img', { name: '접수대.jpg' })
    fireEvent.click(button('메모.pdf 받기', dialog))
    await waitFor(() => expect(downloadFile).toHaveBeenCalledWith(expect.objectContaining({ id: 'f2' })))
    fireEvent.click(button('닫기', dialog))
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2)
  })
  it('AC-13217.5: 올리는 중에 [저장]을 눌러도 같은 파일을 두 번 올리지 않고, 20MB가 넘는 파일은 올리지 않고 말한다', async () => {
    let finish: () => void = () => undefined
    const uploadFile = vi.fn(({ clinicId, taskId, visitId, file: { name, type: mime } }: { clinicId: string; taskId: string | null; visitId: string | null; file: File }) => new Promise<ConsultFile>((done) => {
      finish = () => done({ id: 'f9', clinicId, taskId, visitId, name, mime, size: 1, createdAt: `${TODAY}T01:00:00Z` })
    }))
    await open({ visits }, { uploadFile })
    const dialog = reopen()
    const big = new File(['z'], '동영상.mp4', { type: 'video/mp4' })
    Object.defineProperty(big, 'size', { value: 21 * 1024 * 1024 })
    choose(dialog, photo, big)
    expect(within(dialog).getByText(/동영상\.mp4.*20MB/)).toBeTruthy()
    fireEvent.click(button('저장', dialog))
    await act(async () => undefined)
    await act(async () => finish())
    await gone()
    expect(uploadFile).toHaveBeenCalledTimes(1)
  })
  it('AC-13217.5: 파일 지우기는 확인 창에서 묻고, Esc는 확인 창만 닫는다', async () => {
    const { deleteFile } = await open({ visits, files: [file] })
    const dialog = reopen()
    fireEvent.click(button('접수대.jpg 지우기', dialog))
    expect(dialogOf(/파일을 지울까요/)).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: /파일을 지울까요/ })).toBeNull()
    expect(dialogOf('방문 기록')).toBeTruthy()
    fireEvent.click(button('접수대.jpg 지우기', dialog))
    fireEvent.click(button('지우기', dialogOf(/파일을 지울까요/)))
    await waitFor(() => expect(within(dialog).queryByText('접수대.jpg')).toBeNull())
    expect(deleteFile).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'f1' }))
  })
  it('AC-13217.1: 요청 사항 한 줄을 바로 과제로 만든다. 만든 줄은 다시 만들지 않는다', async () => {
    const { saveTask } = await open({ visits, tasks: [makeTask({ visitId: 'v1', title: '안내판 바꾸기', status: 'doing' })] })
    const dialog = reopen()
    expect(within(dialog).queryByRole('button', { name: '안내판 바꾸기 과제로 만들기' })).toBeNull()
    fireEvent.click(button('야간 진료 검토 과제로 만들기', dialog))
    await waitFor(() => expect(saveTask).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ clinicId: 'a', visitId: 'v1', kind: 'request', title: '야간 진료 검토', status: 'open' })))
    await waitFor(() => expect(within(dialog).queryByRole('button', { name: '야간 진료 검토 과제로 만들기' })).toBeNull())
    expect(dialogOf('방문 기록')).toBeTruthy()
  })
  it('AC-13217.1: 지우기는 확인 창에서 한 번 더 묻고, 실패하면 번호가 나오고 창이 남는다', async () => {
    let fail = true
    const deleteVisit = vi.fn(async () => { if (fail) throw new ConsultStoreError('E-CONSULT-DELETE') })
    await open({ visits }, { deleteVisit })
    const dialog = reopen()
    fireEvent.click(button('방문 지우기', dialog))
    fireEvent.click(button('그대로 두기', dialogOf(/방문을 지울까요/)))
    expect(deleteVisit).not.toHaveBeenCalled()
    fireEvent.click(button('방문 지우기', dialog))
    fireEvent.click(button('지우기', dialogOf(/방문을 지울까요/)))
    await screen.findByText(/E-CONSULT-DELETE/)
    fail = false
    fireEvent.click(button('지우기', dialogOf(/방문을 지울까요/)))
    await gone()
    expect(deleteVisit).toHaveBeenLastCalledWith('v1')
  })
})

describe('과제 창', () => {
  const seeTasks = () => fireEvent.click(button('과제', screen.getByRole('group', { name: '보기' })))
  it('AC-13217.2: 종류 · 분류 · 담당 · 중요도 · 기한 · 기준 지표 · 목표 · 시행일 · 사례 표시가 그대로 저장된다', async () => {
    const { saveTask } = await open()
    fireEvent.click(button('과제 적기'))
    const dialog = dialogOf('과제 적기')
    fireEvent.click(button('저장', dialog))
    expect(within(dialog).getByText('제목을 적어 주세요')).toBeTruthy()
    type(dialog, /^의원/, 'b')
    type(dialog, '종류', 'problem')
    type(dialog, '분류', 'revisit')
    type(dialog, /^제목/, '다시 볼 날 안내하기')
    type(dialog, /^내용/, '접수대에서 안내해요')
    type(dialog, /^담당/, '이 과장')
    type(dialog, '중요도', 'high')
    type(dialog, /^기한/, '2026-12-31')
    type(dialog, /^기준 지표/, 'revisit30')
    type(dialog, /^목표/, '45.5')
    type(dialog, /^시행일/, '2026-12-14')
    fireEvent.click(within(dialog).getByLabelText(/이름 없이 사례로/))
    fireEvent.click(button('저장', dialog))
    await gone()
    expect(saveTask).toHaveBeenCalledExactlyOnceWith({
      clinicId: 'b', visitId: null, kind: 'problem', category: 'revisit', title: '다시 볼 날 안내하기', detail: '접수대에서 안내해요', owner: '이 과장', priority: 'high', due: '2026-12-31', status: 'open', doneOn: null,
      metric: 'revisit30', target: 45.5, startedOn: '2026-12-14', verdict: null, verdictNote: null, shared: true,
    })
  })
  it('AC-13217.2: 창에서 끝냄으로 바꾸면 끝낸 날이 오늘로 들어가고, 성과에서 정한 결과는 그대로 남는다', async () => {
    const { saveTask } = await open({ tasks: [makeTask({ title: '안내판 바꾸기', verdict: 'partial', verdictNote: '절반쯤' })] })
    seeTasks()
    fireEvent.click(button('안내판 바꾸기'))
    const dialog = dialogOf('과제')
    type(dialog, '상태', 'done')
    expect(within(dialog).getByLabelText<HTMLInputElement>(/^끝낸 날/).value).toBe(TODAY)
    fireEvent.click(button('저장', dialog))
    await gone()
    expect(saveTask.mock.calls[0][0]).toMatchObject({ id: 't1', status: 'done', doneOn: TODAY, verdict: 'partial', verdictNote: '절반쯤' })
  })
  it('AC-13217.2: 바뀜 기록이 최근 먼저 나오고 메모를 더할 수 있다. 실패하면 적은 메모가 남는다', async () => {
    let fail = true
    const note = vi.fn(async (input: { clinicId: string; taskId: string; note: string }) => {
      if (fail) throw new ConsultStoreError('E-CONSULT-SAVE')
      return { id: 9, ...input, kind: 'note' as const, before: null, after: null, at: `${TODAY}T01:00:00Z` }
    })
    const logs: ConsultNotes['logs'] = [
      { id: 1, clinicId: 'a', taskId: 't1', kind: 'created', before: null, after: 'open', note: null, at: '2026-12-01T01:00:00Z' },
      { id: 2, clinicId: 'a', taskId: 't1', kind: 'due', before: null, after: '2026-12-20', note: null, at: '2026-12-02T01:00:00Z' },
    ]
    await open({ tasks: [makeTask({ title: '안내판 바꾸기' })], logs }, { addTaskNote: note })
    seeTasks()
    fireEvent.click(button('안내판 바꾸기'))
    const dialog = dialogOf('과제')
    const text = within(dialog).getByRole('list', { name: '바뀜 기록' }).textContent!
    expect(text.indexOf('기한: 없음 → 12월 20일')).toBeGreaterThanOrEqual(0)
    expect(text.indexOf('기한: 없음 → 12월 20일')).toBeLessThan(text.indexOf('과제를 적었어요'))
    type(dialog, /^메모 더하기/, '업체에 연락했어요')
    fireEvent.click(button('메모 남기기', dialog))
    await within(dialog).findByText(/E-CONSULT-SAVE/)
    expect(within(dialog).getByLabelText<HTMLTextAreaElement>(/^메모 더하기/).value).toBe('업체에 연락했어요')
    fail = false
    fireEvent.click(button('메모 남기기', dialog))
    await waitFor(() => expect(within(dialog).getByLabelText<HTMLTextAreaElement>(/^메모 더하기/).value).toBe(''))
    expect(note).toHaveBeenLastCalledWith({ clinicId: 'a', taskId: 't1', note: '업체에 연락했어요' })
  })
  it('AC-13217.5: 과제에도 파일이 붙는다', async () => {
    const { uploadFile } = await open({ tasks: [makeTask({ title: '안내판 바꾸기' })] })
    seeTasks()
    fireEvent.click(button('안내판 바꾸기'))
    choose(dialogOf('과제'), photo)
    await waitFor(() => expect(uploadFile).toHaveBeenCalledExactlyOnceWith({ clinicId: 'a', taskId: 't1', visitId: null, file: photo }))
    expect(await within(dialogOf('과제')).findByText('접수대.jpg')).toBeTruthy()
  })
  it('AC-13217.2: 과제 지우기는 함께 사라지는 것을 알리고 확인을 받는다', async () => {
    const { deleteTask } = await open({ tasks: [makeTask({ title: '안내판 바꾸기' })] })
    seeTasks()
    fireEvent.click(button('안내판 바꾸기'))
    fireEvent.click(button('과제 지우기', dialogOf('과제')))
    const ask = dialogOf(/과제를 지울까요/)
    expect(ask.textContent).toContain('바뀜 기록')
    fireEvent.click(button('지우기', ask))
    await gone()
    expect(deleteTask).toHaveBeenCalledExactlyOnceWith('t1')
  })
})
