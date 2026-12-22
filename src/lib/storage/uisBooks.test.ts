import { describe, expect, it, vi } from 'vitest'
import { downloadUisBook, listUisBooks, saveUisBook } from './uisBooks'
import { UisStorageError } from './uisSpans'

// 합계 엑셀 바구니(uis-helper AC-18111.3). 파일을 열지 않고 지어낸 바이트와 가짜 Storage만 쓴다.
const ID = '10000000-0000-4000-8000-0000000000b1'
const MONTH = '2026-01'
const PATH = `${ID}/${MONTH}.xlsx`
const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const BYTES = new Uint8Array([1, 2, 3]).buffer
const RAW = 'storage error (secret detail)'

function fakeClient() {
  const upload = vi.fn().mockResolvedValue({ data: { path: PATH }, error: null })
  const list = vi.fn().mockResolvedValue({ data: [], error: null })
  const download = vi.fn().mockResolvedValue({ data: new Blob([BYTES], { type: MIME }), error: null })
  const from = vi.fn(() => ({ upload, list, download }))
  return { client: { storage: { from } } as never, from, upload, list, download }
}

async function expectBookError(work: Promise<unknown>) {
  await expect(work).rejects.toBeInstanceOf(UisStorageError)
  await expect(work).rejects.toMatchObject({ code: 'E-UIS-BOOK', message: 'E-UIS-BOOK' })
  await expect(work).rejects.not.toHaveProperty('cause')
}

describe('AC-18111.3 uis-books', () => {
  it('AC-18111.3 같은 달은 같은 병원 폴더의 YYYY-MM.xlsx에 xlsx MIME으로 덮어쓴다', async () => {
    const { client, from, upload } = fakeClient()
    const next = new Uint8Array([4, 5]).buffer
    await expect(saveUisBook(client, ID, MONTH, BYTES)).resolves.toBeUndefined()
    await saveUisBook(client, ID, MONTH, next)
    expect(from.mock.calls).toEqual([['uis-books'], ['uis-books']])
    const options = expect.objectContaining({ contentType: MIME, upsert: true })
    expect(upload.mock.calls).toEqual([[PATH, BYTES, options], [PATH, next, options]])
  })

  it('AC-18111.3 병원 폴더에서 달 파일만 골라 최근 달부터 덮어쓴 때와 바이트 수를 준다', async () => {
    const { client, from, list, download } = fakeClient()
    const early = '2026-11-01T03:00:00Z'
    const late = '2026-12-01T03:00:00Z'
    const file = (name: string, updated_at = early, size = 10) => ({
      id: 'file-' + name, name, updated_at, created_at: '2025-12-01T00:00:00Z', metadata: { size },
    })
    list.mockResolvedValue({
      data: [
        file('2025-12.xlsx', late, 27),
        ...['2026-1.xlsx', '2026-00.xlsx', '2026-13.xlsx', '2026-02.xls', '2026-03Xxlsx', '2026-04.xlsx.bak', 'a2026-05.xlsx', 'sub/2026-06.xlsx'].map((name) => file(name)),
        file('2026-11.xlsx', early, 81),
        file('2026-01.xlsx', late, 42),
      ],
      error: null,
    })
    await expect(listUisBooks(client, ID)).resolves.toEqual([
      { month: '2026-11', savedAt: early, size: 81 },
      { month: '2026-01', savedAt: late, size: 42 },
      { month: '2025-12', savedAt: late, size: 27 },
    ])
    expect(from.mock.calls).toEqual([['uis-books']])
    expect(list.mock.calls.map(([folder]) => folder)).toEqual([ID])
    expect(download).not.toHaveBeenCalled()
  })

  it('AC-18111.3 내려받기는 올린 것과 같은 경로의 Blob을 준다', async () => {
    const { client, from, download } = fakeClient()
    const book = await downloadUisBook(client, ID, MONTH)
    expect(from.mock.calls).toEqual([['uis-books']])
    expect(download.mock.calls).toEqual([[PATH]])
    expect(book).toBeInstanceOf(Blob)
    expect(await book.arrayBuffer()).toEqual(BYTES)
  })

  it.each(['', 'abc', ID.slice(1), ID.replace('1', 'z'), ID.replaceAll('-', ''), `${ID}/..`, `${ID} `])(
    'AC-18111.3 병원 번호가 UUID 모양이 아니면(%j) 저장 · 목록 · 내려받기 모두 바구니를 부르기 전에 거절한다',
    async (bad) => {
      const { client, from } = fakeClient()
      await expectBookError(saveUisBook(client, bad, MONTH, BYTES))
      await expectBookError(listUisBooks(client, bad))
      await expectBookError(downloadUisBook(client, bad, MONTH))
      expect(from).not.toHaveBeenCalled()
    },
  )

  it.each(['', '26-01', '2026-1', '2026-00', '2026-13', '2026-01.xlsx', '../2026-01', '2026-01/extra', '2026-01 '])(
    'AC-18111.3 달이 YYYY-MM이 아니면(%j) 저장 · 내려받기 모두 바구니를 부르기 전에 거절한다',
    async (bad) => {
      const { client, from } = fakeClient()
      await expectBookError(saveUisBook(client, ID, bad, BYTES))
      await expectBookError(downloadUisBook(client, ID, bad))
      expect(from).not.toHaveBeenCalled()
    },
  )

  it.each(['error', 'throw'] as const)('AC-18111.3 저장 · 목록 · 내려받기 실패(%s)는 서버 글 없이 E-UIS-BOOK', async (how) => {
    const { client, upload, list, download } = fakeClient()
    for (const action of [upload, list, download]) {
      if (how === 'throw') action.mockRejectedValue(new Error(RAW))
      else action.mockResolvedValue({ data: null, error: { message: RAW } })
    }
    await expectBookError(saveUisBook(client, ID, MONTH, BYTES))
    await expectBookError(listUisBooks(client, ID))
    await expectBookError(downloadUisBook(client, ID, MONTH))
  })

  it('AC-18111.3 파일이 없으면 목록은 비고, 내려받기에 Blob이 없으면 E-UIS-BOOK', async () => {
    const { client, download } = fakeClient()
    await expect(listUisBooks(client, ID)).resolves.toEqual([])
    download.mockResolvedValue({ data: null, error: null })
    await expectBookError(downloadUisBook(client, ID, MONTH))
  })
})
