// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readBlocks, ReadError, type ReadProblem } from '@/lib/mediai/read'
import { closeLeft, dropDoc, listDocs, listLeft, listNotes, MediaiError, putDoc, saveNote, writeAnswer } from '@/lib/storage/mediai'
import type { DocRow, LeftRow, NoteRow } from '@/types/mediai'
import { BookView } from './BookView'

// 메뉴얼 관리 화면(specs/mediai REQ-13006, design.md 7절 BookView, 시안 docs/mockups/mediai/index.html ?s=book).
// 저장 함수(lib/storage/mediai)는 흉내다. 파일 읽기는 진짜 lib/mediai/read를 쓰고 늦거나 실패할 때만 바꿔 낀다.
// 메뉴얼 · 병원 · 질문은 모두 지어낸 것이다

vi.mock('@/lib/storage/mediai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/mediai')>()),
  listDocs: vi.fn(),
  listLeft: vi.fn(),
  listNotes: vi.fn(),
  putDoc: vi.fn(),
  dropDoc: vi.fn(),
  writeAnswer: vi.fn(),
  closeLeft: vi.fn(),
  saveNote: vi.fn(),
}))
vi.mock('@/lib/mediai/read', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/mediai/read')>()
  return { ...real, readBlocks: vi.fn(real.readBlocks) }
})

const DESK: DocRow = { id: 'd1', name: '데스크 업무 메뉴얼.hwp', kind: 'file', count: 42, ready: 42, createdAt: '2026-12-11T16:00:00Z' }
const RULES: DocRow = { id: 'd2', name: '직원 규정.pdf', kind: 'file', count: 25, ready: 9, createdAt: '2026-12-12T03:00:00Z' }
const NOTE: DocRow = { id: 'd3', name: '직접 적은 답', kind: 'note', count: 2, ready: 2, createdAt: '2026-12-10T03:00:00Z' }
const MRI: LeftRow = { id: 'q1', text: 'MRI 예약은 어떻게 잡아요?', hospitals: ['가나 정형외과', '다라 의원'], times: 4, lastAt: '2026-12-12T02:00:00Z' }
const PARK: LeftRow = { id: 'q2', text: '주차 시간이 넘으면 얼마를 받아요?', hospitals: [], times: 1, lastAt: '2026-12-10T02:00:00Z' }
const N1: NoteRow = { id: 'n1', title: '택배는 어디에 두나요?', body: '1층 안내 데스크 뒤 선반에 둔다.' }
const N2: NoteRow = { id: 'n2', title: '정수기가 고장 났어요', body: '총무에게 알린다.' }

const SAVE_FAILED = '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.'
const READ_FAILED = '불러오지 못했어요.'
const READING = '읽는 중이에요'

const docs = vi.mocked(listDocs)
const left = vi.mocked(listLeft)
const reader = vi.mocked(readBlocks)

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  return { promise, resolve, reject }
}

const textFile = (name: string, text: string) => new File([text], name, { type: 'text/plain' })
const MANUAL = '1. 수납과 환불\n현금 환불은 5만 원까지 데스크에서 한다.\n2. 진료 시간\n평일은 오전 9시부터다.'

const button = (name: string | RegExp) => screen.getByRole('button', { name })
const press = (name: string | RegExp) => fireEvent.click(button(name))
const dialog = () => screen.getByRole('dialog')
const inDialog = (name: string | RegExp) => within(dialog()).getByRole('button', { name })
const rowOf = (text: string) => screen.getByText(text).closest('tr')!
const cells = (row: HTMLElement) => Array.from(row.querySelectorAll('td')).map((td) => td.textContent)
const heads = (table: HTMLElement) => within(table).getAllByRole('columnheader').map((th) => th.textContent)
const picker = () => document.querySelector<HTMLInputElement>('input[type="file"]')!
const choose = (file: File) => fireEvent.change(picker(), { target: { files: [file] } })
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } })

async function open() {
  render(<BookView />)
  await screen.findByText(DESK.name)
  await screen.findByText(MRI.text)
}
/** [메뉴얼 넣기]를 누르고 파일을 고른다 */
function put(file: File) {
  button('메뉴얼 넣기').focus()
  press('메뉴얼 넣기')
  choose(file)
}

beforeEach(() => {
  docs.mockResolvedValue([DESK, RULES, NOTE])
  left.mockResolvedValue([MRI, PARK])
  vi.mocked(listNotes).mockResolvedValue([N1, N2])
  for (const save of [putDoc, dropDoc, writeAnswer, closeLeft, saveNote]) vi.mocked(save).mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('AC-13006.1: 두 표', () => {
  it('AC-13006.1: 넣은 메뉴얼 표 — 이름 · 꼭지 · 넣은 날(한국 날짜) · 상태와 줄마다 [새 파일로 바꾸기] [빼기]', async () => {
    await open()
    expect(screen.getByRole('heading', { level: 2, name: '넣은 메뉴얼' })).toBeTruthy()
    expect(screen.getByText('넣으면 모든 병원이 함께 써요. 한글, 워드, PDF, 엑셀 파일을 넣을 수 있어요.')).toBeTruthy()
    const table = screen.getByRole('table', { name: '넣은 메뉴얼' })
    expect(heads(table)).toEqual(['이름', '꼭지', '넣은 날', '상태'])
    expect(cells(rowOf(DESK.name))).toEqual([DESK.name, '42', '12월 12일', '답할 수 있어요', '새 파일로 바꾸기빼기'])
    expect(cells(rowOf(RULES.name))).toEqual([RULES.name, '25', '12월 12일', READING, '새 파일로 바꾸기빼기'])
  })

  it('AC-13006.1: 직접 적은 답 줄은 [고치기]만 있다', async () => {
    await open()
    expect(cells(rowOf('직접 적은 답'))).toEqual(['직접 적은 답', '2', '12월 10일', '답할 수 있어요', '고치기'])
  })

  it('AC-13006.1: 답을 못 찾은 질문 표 — 질문 · 물어본 병원(병원 없는 사람의 것은 빈칸) · 횟수 · 마지막으로 물은 날 · [답 적기]', async () => {
    await open()
    expect(screen.getByRole('heading', { level: 2, name: '답을 못 찾은 질문' })).toBeTruthy()
    expect(screen.getByText('여기에 답을 적으면 다음부터 모든 병원에서 AI가 답해요.')).toBeTruthy()
    const table = screen.getByRole('table', { name: '답을 못 찾은 질문' })
    expect(heads(table)).toEqual(['질문', '물어본 병원', '횟수', '마지막으로 물은 날'])
    expect(cells(rowOf(MRI.text))).toEqual([MRI.text, '가나 정형외과, 다라 의원', '4', '12월 12일', '답 적기'])
    expect(cells(rowOf(PARK.text))).toEqual([PARK.text, '', '1', '12월 10일', '답 적기'])
  })

  it('AC-13006.1: 빈 표의 글', async () => {
    docs.mockResolvedValue([])
    left.mockResolvedValue([])
    render(<BookView />)
    expect(await screen.findByText('아직 넣은 메뉴얼이 없어요.')).toBeTruthy()
    expect(await screen.findByText('남긴 질문이 없어요.')).toBeTruthy()
    expect(button('메뉴얼 넣기')).toBeTruthy()
  })

  it('AC-13006.1: 읽는 중인 메뉴얼이 있으면 20초마다 표를 다시 읽어 상태가 바뀌고, 모두 되면 그만 읽는다', async () => {
    vi.useFakeTimers()
    render(<BookView />)
    await act(async () => {})
    expect(cells(rowOf(RULES.name))[3]).toBe(READING)
    docs.mockRejectedValueOnce(new MediaiError('E-MEDIAI-READ')) // 한 번 못 읽어도 표는 그대로 두고 또 읽는다
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    expect(cells(rowOf(RULES.name))[3]).toBe(READING)
    docs.mockResolvedValue([DESK, { ...RULES, ready: 25 }])
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    expect(cells(rowOf(RULES.name))[3]).toBe('답할 수 있어요')
    const times = docs.mock.calls.length
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(docs).toHaveBeenCalledTimes(times)
  })
})

describe('AC-13006.2: 메뉴얼 넣기', () => {
  it('AC-13006.2: 파일을 고르면 꼭지 제목과 첫 줄을 먼저 보이고, [넣기]를 눌러야 저장한다', async () => {
    await open()
    put(textFile('접수 안내.txt', MANUAL))
    expect(dialog().getAttribute('aria-modal')).toBe('true')
    expect(within(dialog()).getByRole('heading', { level: 2, name: '메뉴얼 넣기' })).toBeTruthy()
    expect(within(dialog()).getByText('접수 안내.txt')).toBeTruthy()
    expect(await within(dialog()).findByText('꼭지 2개를 찾았어요. 넣기 전에 잘 나뉘었는지 봐 주세요.')).toBeTruthy()
    const items = within(dialog()).getAllByRole('listitem')
    expect(items.map((li) => Array.from(li.children).map((el) => el.textContent))).toEqual([
      ['1. 수납과 환불', '현금 환불은 5만 원까지 데스크에서 한다.'],
      ['2. 진료 시간', '평일은 오전 9시부터다.'],
    ])
    expect(putDoc).not.toHaveBeenCalled()
    docs.mockClear()
    fireEvent.click(inDialog('넣기'))
    expect(inDialog('넣는 중이에요').getAttribute('aria-busy')).toBe('true')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(vi.mocked(putDoc).mock.calls).toEqual([
      [
        '접수 안내.txt',
        [
          { title: '1. 수납과 환불', body: '현금 환불은 5만 원까지 데스크에서 한다.' },
          { title: '2. 진료 시간', body: '평일은 오전 9시부터다.' },
        ],
        null,
      ],
    ])
    expect(docs).toHaveBeenCalledTimes(1)
  })

  it('AC-13006.2: 첫 제목 앞 글의 제목은 파일 이름에서 끝 꼬리를 뺀 것이다', async () => {
    await open()
    put(textFile('접수 안내.txt', '먼저 인사한다.\n1. 진료 시간\n평일은 오전 9시부터다.'))
    await within(dialog()).findByText(/꼭지 2개를/)
    expect(within(dialog()).getAllByRole('listitem')[0]!.children[0]!.textContent).toBe('접수 안내')
  })

  it('AC-13006.2: 읽는 동안 읽는 중이에요를 보이고 [넣기]가 없으며, [취소]로 닫을 수 있다', async () => {
    const slow = deferred<never>()
    reader.mockReturnValueOnce(slow.promise)
    await open()
    put(textFile('느린 파일.txt', MANUAL))
    expect(within(dialog()).getByRole('status').textContent).toBe(READING)
    expect(within(dialog()).queryByRole('button', { name: '넣기' })).toBeNull()
    fireEvent.click(inDialog('취소'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(button('메뉴얼 넣기'))
  })

  it('AC-13006.2: 닫은 뒤 다른 파일을 고르면 앞 파일의 늦은 결과는 버린다', async () => {
    const slow = deferred<Awaited<ReturnType<typeof readBlocks>>>()
    reader.mockReturnValueOnce(slow.promise)
    await open()
    put(textFile('느린 파일.txt', MANUAL))
    await waitFor(() => expect(reader).toHaveBeenCalledTimes(1))
    fireEvent.click(inDialog('취소'))
    put(textFile('접수 안내.txt', MANUAL))
    await within(dialog()).findByText(/꼭지 2개를/)
    await act(async () => slow.resolve([{ kind: 'para', text: '느린 파일의 글' }]))
    expect(within(dialog()).queryByText(/느린/)).toBeNull()
    expect(within(dialog()).getAllByRole('listitem')).toHaveLength(2)
  })

  it.each<[ReadProblem, string]>([
    ['kind', '이 파일은 읽을 수 없어요. 한글, 워드, PDF, 엑셀, 글 파일을 넣어 주세요.'],
    ['locked', '파일에 암호가 걸려 있어요. 암호를 풀어 저장한 뒤 넣어 주세요.'],
    ['picture', '사진으로 된 PDF라 글자가 없어요. 한글이나 워드 파일로 넣어 주세요.'],
    ['font', '이 PDF는 글자를 읽을 수 없어요. 한글이나 워드 파일로 넣어 주세요.'],
    ['empty', '파일에 글자가 없어요.'],
    ['big', '파일이 너무 커요. 20MB까지 넣을 수 있어요.'],
    ['long', '내용이 너무 많아요. 파일을 나눠 넣어 주세요.'],
  ])('AC-13006.2: 읽지 못한 까닭 %s — 글을 보이고 [넣기]가 없다', async (problem, text) => {
    reader.mockRejectedValueOnce(new ReadError(problem))
    await open()
    put(textFile('안내.txt', MANUAL))
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(text)
    expect(within(dialog()).queryByRole('button', { name: '넣기' })).toBeNull()
    expect(inDialog('취소')).toBeTruthy()
  })

  it('AC-13006.2: 20MB를 넘는 파일은 열어 보지 않고 멈춘다', async () => {
    const big = textFile('큰 파일.txt', MANUAL)
    Object.defineProperty(big, 'size', { value: 20 * 1024 * 1024 + 1 })
    await open()
    put(big)
    expect((await within(dialog()).findByRole('alert')).textContent).toBe('파일이 너무 커요. 20MB까지 넣을 수 있어요.')
    expect(reader).not.toHaveBeenCalled()
  })

  it('AC-13006.6: 읽는 부품을 못 받으면(인터넷 끊김) 불러오지 못했어요를 보이고, [다시 불러오기]가 같은 파일을 다시 읽는다', async () => {
    reader.mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
    await open()
    put(textFile('접수 안내.txt', MANUAL))
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(READ_FAILED)
    expect(within(dialog()).queryByText(SAVE_FAILED)).toBeNull()
    fireEvent.click(inDialog('다시 불러오기'))
    expect(await within(dialog()).findByText(/꼭지 2개를/)).toBeTruthy()
    expect(within(dialog()).getByText('접수 안내.txt')).toBeTruthy()
  })

  it('AC-13006.6: 저장이 실패하면 고른 파일과 꼭지 목록이 남은 채 빨간 글이 보이고 다시 누를 수 있다', async () => {
    vi.mocked(putDoc).mockRejectedValueOnce(new MediaiError('E-MEDIAI-SAVE'))
    await open()
    put(textFile('접수 안내.txt', MANUAL))
    fireEvent.click(await within(dialog()).findByRole('button', { name: '넣기' }))
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(SAVE_FAILED)
    expect(within(dialog()).getAllByRole('listitem')).toHaveLength(2)
    fireEvent.click(inDialog('넣기'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(putDoc).toHaveBeenCalledTimes(2)
  })

  it('AC-13006.2: 넣는 중에는 두 번 넣지 않고 Esc · [취소] · 바깥 누름으로 닫히지 않는다', async () => {
    const saving = deferred<void>()
    vi.mocked(putDoc).mockReturnValueOnce(saving.promise)
    await open()
    put(textFile('접수 안내.txt', MANUAL))
    fireEvent.click(await within(dialog()).findByRole('button', { name: '넣기' }))
    fireEvent.click(inDialog('넣는 중이에요'))
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(inDialog('취소'))
    fireEvent.click(document.querySelector('[data-scrim]')!)
    expect(dialog()).toBeTruthy()
    expect(putDoc).toHaveBeenCalledTimes(1)
    await act(async () => saving.resolve())
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('AC-13006.3: 새 파일로 바꾸기 · 빼기', () => {
  it('AC-13006.3: [새 파일로 바꾸기]는 같은 창에서 그 메뉴얼을 갈아 끼우고 표를 다시 읽는다', async () => {
    await open()
    press(`${RULES.name} 새 파일로 바꾸기`)
    choose(textFile('직원 규정 새것.txt', MANUAL))
    expect(within(dialog()).getByRole('heading', { level: 2, name: '새 파일로 바꾸기' })).toBeTruthy()
    const put = await within(dialog()).findByRole('button', { name: '넣기' })
    docs.mockResolvedValue([DESK, NOTE, { ...RULES, id: 'd9', name: '직원 규정 새것.txt' }])
    fireEvent.click(put)
    expect(await screen.findByText('직원 규정 새것.txt')).toBeTruthy()
    await waitFor(() => expect(screen.queryByText(RULES.name)).toBeNull())
    expect(vi.mocked(putDoc).mock.calls[0]![2]).toBe(RULES.id)
  })

  it('AC-13006.3: 바꾸기를 누르고 파일을 고르지 않은 뒤 [메뉴얼 넣기]로 넣으면 새 메뉴얼이다', async () => {
    await open()
    press(`${RULES.name} 새 파일로 바꾸기`)
    put(textFile('접수 안내.txt', MANUAL))
    fireEvent.click(await within(dialog()).findByRole('button', { name: '넣기' }))
    await waitFor(() => expect(putDoc).toHaveBeenCalled())
    expect(vi.mocked(putDoc).mock.calls[0]![2]).toBeNull()
  })

  it('AC-13006.3: [빼기]는 한 번 물은 뒤 빼고 표를 다시 읽으며, 초점은 표 제목으로 간다', async () => {
    await open()
    button(`${DESK.name} 빼기`).focus()
    press(`${DESK.name} 빼기`)
    const box = screen.getByRole('alertdialog')
    expect(within(box).getByRole('heading', { level: 2 }).textContent).toBe(`'${DESK.name}'을(를) 뺄까요?`)
    expect(within(box).getByText('빼면 모든 병원에서 이 메뉴얼로 답하지 않아요.')).toBeTruthy()
    expect(document.activeElement).toBe(within(box).getByRole('button', { name: '취소' }))
    expect(dropDoc).not.toHaveBeenCalled()
    docs.mockResolvedValue([RULES, NOTE])
    fireEvent.click(within(box).getByRole('button', { name: '빼기' }))
    await waitFor(() => expect(screen.queryByText(DESK.name)).toBeNull())
    expect(dropDoc).toHaveBeenCalledWith(DESK.id)
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: '넣은 메뉴얼' })))
  })

  it('AC-13006.3: [취소] · Esc는 빼지 않고 누른 단추로 돌아간다', async () => {
    await open()
    const opener = button(`${DESK.name} 빼기`)
    for (const close of [() => fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '취소' })), () => fireEvent.keyDown(document, { key: 'Escape' })]) {
      opener.focus()
      fireEvent.click(opener)
      close()
      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(document.activeElement).toBe(opener)
    }
    expect(dropDoc).not.toHaveBeenCalled()
  })

  it('AC-13006.6: 빼기가 실패하면 창이 남고 빨간 글이 보인다', async () => {
    vi.mocked(dropDoc).mockRejectedValueOnce(new MediaiError('E-MEDIAI-SAVE'))
    await open()
    press(`${DESK.name} 빼기`)
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '빼기' }))
    expect((await screen.findByRole('alert')).textContent).toBe(SAVE_FAILED)
    expect(screen.getByRole('alertdialog')).toBeTruthy()
  })
})

describe('AC-13006.4 · AC-13006.7: 답 적기', () => {
  const title = () => within(dialog()).getByRole('textbox', { name: '제목' }) as HTMLInputElement
  const answer = () => within(dialog()).getByRole('textbox', { name: '답' }) as HTMLTextAreaElement

  it('AC-13006.4: 답을 적어 저장하면 그 줄이 사라지고 두 표를 다시 읽는다', async () => {
    await open()
    press(`${MRI.text} 답 적기`)
    expect(within(dialog()).getByRole('heading', { level: 2, name: '답 적기' })).toBeTruthy()
    expect(within(dialog()).getByText('제목은 모든 병원에 보여요. 사람 이름이 있으면 지워 주세요.')).toBeTruthy()
    expect((inDialog('저장') as HTMLButtonElement).disabled).toBe(true) // 답이 빈 동안
    type(title(), 'MRI 예약')
    type(answer(), '영상의학과에 전화해 빈 시간을 묻는다.')
    left.mockResolvedValue([PARK])
    docs.mockResolvedValue([DESK, RULES, { ...NOTE, count: 3 }])
    fireEvent.click(inDialog('저장'))
    await waitFor(() => expect(screen.queryByText(MRI.text)).toBeNull())
    expect(writeAnswer).toHaveBeenCalledWith(MRI.id, 'MRI 예약', '영상의학과에 전화해 빈 시간을 묻는다.')
    await waitFor(() => expect(cells(rowOf('직접 적은 답'))[1]).toBe('3'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('AC-13006.7: 제목 칸에 질문이 120자까지(글자를 반으로 자르지 않고) 들어 있고 질문은 온 글로 보인다', async () => {
    const long = `${'가'.repeat(119)}😀나머지 글`
    left.mockResolvedValue([{ ...MRI, text: long }])
    render(<BookView />)
    fireEvent.click(await screen.findByRole('button', { name: `${long} 답 적기` }))
    expect(title().value).toBe(`${'가'.repeat(119)}😀`)
    expect(within(dialog()).getByText(long)).toBeTruthy()
    expect(document.activeElement).toBe(title())
  })

  it('AC-13006.7: [답 없이 치우기]를 누르면 답 없이 그 줄이 사라진다', async () => {
    await open()
    press(`${PARK.text} 답 적기`)
    left.mockResolvedValue([MRI])
    fireEvent.click(inDialog('답 없이 치우기'))
    await waitFor(() => expect(screen.queryByText(PARK.text)).toBeNull())
    expect(closeLeft).toHaveBeenCalledWith(PARK.id)
    expect(writeAnswer).not.toHaveBeenCalled()
  })

  it.each([
    ['저장', writeAnswer],
    ['답 없이 치우기', closeLeft],
  ])('AC-13006.6: [%s]가 실패하면 적은 글이 남은 채 빨간 글이 보인다', async (name, save) => {
    vi.mocked(save).mockRejectedValueOnce(new MediaiError('E-MEDIAI-SAVE'))
    await open()
    press(`${MRI.text} 답 적기`)
    type(title(), 'MRI 예약')
    type(answer(), '영상의학과에 전화한다.')
    fireEvent.click(inDialog(name))
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(SAVE_FAILED)
    expect([title().value, answer().value]).toEqual(['MRI 예약', '영상의학과에 전화한다.'])
    expect((inDialog('저장') as HTMLButtonElement).disabled).toBe(false)
  })

  it('AC-13006.6: 적은 글이 있으면 바깥을 눌러도 닫히지 않는다(Esc와 [취소]는 닫는다)', async () => {
    await open()
    press(`${MRI.text} 답 적기`)
    type(answer(), '영상의학과에 전화한다.')
    fireEvent.click(document.querySelector('[data-scrim]')!)
    expect(answer().value).toBe('영상의학과에 전화한다.')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('AC-13006.5: 직접 적은 답 고치기', () => {
  const box = (name: string) => within(dialog()).getByRole('textbox', { name }) as HTMLTextAreaElement
  const saveOf = (name: string) => inDialog(`${name} 저장`)

  async function openNotes() {
    await open()
    button('직접 적은 답 고치기').focus()
    press('직접 적은 답 고치기')
    await within(dialog()).findByRole('textbox', { name: N1.title })
  }

  it('AC-13006.5: 질문마다 글 칸과 [저장]이 있고, 고쳐 저장하면 새로 받은 답으로 이어 고칠 수 있다(꼭지 id가 바뀜)', async () => {
    await openNotes()
    expect(within(dialog()).getByRole('heading', { level: 2, name: '직접 적은 답' })).toBeTruthy()
    expect(within(dialog()).getByText('글을 모두 지우고 저장하면 그 답을 빼요.')).toBeTruthy()
    expect([box(N1.title).value, box(N2.title).value]).toEqual([N1.body, N2.body])
    type(box(N2.title), '총무에게 알리고 생수를 꺼낸다.') // 저장하지 않은 다른 칸
    type(box(N1.title), '2층 창고에 둔다.')
    vi.mocked(listNotes).mockResolvedValue([{ ...N1, id: 'n1-새것', body: '2층 창고에 둔다.' }, N2])
    docs.mockClear()
    saveOf(N1.title).focus()
    fireEvent.click(saveOf(N1.title))
    await waitFor(() => expect(saveOf(N1.title).getAttribute('aria-disabled')).toBe('true'))
    expect(vi.mocked(saveNote).mock.calls).toEqual([[N1.id, '2층 창고에 둔다.']])
    expect(document.activeElement).toBe(saveOf(N1.title))
    expect(box(N2.title).value).toBe('총무에게 알리고 생수를 꺼낸다.')
    expect(docs).toHaveBeenCalledTimes(1)
    type(box(N1.title), '3층 창고에 둔다.')
    fireEvent.click(saveOf(N1.title))
    await waitFor(() => expect(saveNote).toHaveBeenLastCalledWith('n1-새것', '3층 창고에 둔다.'))
  })

  it('AC-13006.5: 바뀐 것이 없으면 [저장]이 눌리지 않는다', async () => {
    await openNotes()
    expect(saveOf(N1.title).getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(saveOf(N1.title))
    expect(saveNote).not.toHaveBeenCalled()
  })

  it('AC-13006.5: 글을 모두 지우고 저장하면 그 답이 빠지고 초점은 창 안에 남으며, 마지막 답이 빠지면 창이 닫힌다', async () => {
    await openNotes()
    type(box(N2.title), '  ')
    vi.mocked(listNotes).mockResolvedValue([N1])
    saveOf(N2.title).focus()
    fireEvent.click(saveOf(N2.title))
    await waitFor(() => expect(within(dialog()).queryByRole('textbox', { name: N2.title })).toBeNull())
    expect(saveNote).toHaveBeenCalledWith(N2.id, '')
    await waitFor(() => expect(dialog().contains(document.activeElement)).toBe(true))
    type(box(N1.title), '')
    vi.mocked(listNotes).mockResolvedValue([])
    docs.mockResolvedValue([DESK, RULES])
    fireEvent.click(saveOf(N1.title))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(screen.queryByText('직접 적은 답')).toBeNull())
  })

  it('AC-13006.6: 저장이 실패하면 그 답 아래에 빨간 글이 보이고 적은 글이 남는다', async () => {
    vi.mocked(saveNote).mockRejectedValueOnce(new MediaiError('E-MEDIAI-SAVE'))
    await openNotes()
    type(box(N1.title), '2층 창고에 둔다.')
    fireEvent.click(saveOf(N1.title))
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(SAVE_FAILED)
    expect(box(N1.title).value).toBe('2층 창고에 둔다.')
  })

  it('AC-13006.6: 답을 못 불러오면 글과 [다시 불러오기]가 보이고 누르면 다시 받는다', async () => {
    vi.mocked(listNotes).mockRejectedValueOnce(new MediaiError('E-MEDIAI-READ'))
    await open()
    press('직접 적은 답 고치기')
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(READ_FAILED)
    fireEvent.click(inDialog('다시 불러오기'))
    expect(await within(dialog()).findByRole('textbox', { name: N1.title })).toBeTruthy()
  })

  it('AC-13006.5: [닫기]로 닫으면 [고치기] 단추로 돌아간다', async () => {
    await openNotes()
    fireEvent.click(inDialog('닫기'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(button('직접 적은 답 고치기'))
  })
})

describe('AC-13006.6: 목록 읽기 실패', () => {
  it('AC-13006.6: 두 표는 따로 읽어, 못 읽은 표만 글과 [다시 불러오기]가 보인다', async () => {
    docs.mockRejectedValueOnce(new MediaiError('E-MEDIAI-READ'))
    render(<BookView />)
    expect((await screen.findByRole('alert')).textContent).toBe(READ_FAILED)
    expect(await screen.findByText(MRI.text)).toBeTruthy()
    press('다시 불러오기')
    expect(await screen.findByText(DESK.name)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('AC-13006.2: 자판으로 쓰기', () => {
  it('AC-13006.2: 창이 열리면 초점이 창 안으로 가고 Tab은 창 안에서만 돈다', async () => {
    await open()
    press(`${MRI.text} 답 적기`)
    const items = within(dialog())
      .getAllByRole('button')
      .filter((b) => !(b as HTMLButtonElement).disabled)
    const last = items[items.length - 1]!
    const first = within(dialog()).getByRole('textbox', { name: '제목' })
    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
  })

  it('AC-13006.2: 파일 창은 열릴 때 창 자체가 초점을 받는다', async () => {
    await open()
    put(textFile('접수 안내.txt', MANUAL))
    expect(document.activeElement).toBe(dialog())
    await within(dialog()).findByText(/꼭지 2개를/)
  })
})
