// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { neutralPhrases } from '@/lib/precheck/memo'
import { MEMO_FILE_KIND } from './file'

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  write: vi.fn(),
  admin: vi.fn(),
  profile: vi.fn(),
  save: vi.fn(),
  viewing: vi.fn((): { hospitalId: string; name: string } | null => null),
}))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/claimSettings', () => ({ readHospitalSettings: mocks.read, writeHospitalSettings: mocks.write, adminSavePhrases: mocks.admin }))
vi.mock('@/lib/storage/clinicProfile', () => ({ loadClinicProfile: mocks.profile }))
vi.mock('@/components/patients/saveFile', () => ({ saveFile: mocks.save }))
vi.mock('@/components/shell/viewing', () => ({ useViewing: mocks.viewing }))
import { MemoFileBar } from './MemoFileBar'

const NOW = () => ({ ...neutralPhrases(), learned: [] as unknown[] }) as unknown as Record<string, unknown>
const changed = () => {
  const p = neutralPhrases() as unknown as { TPL: Record<string, unknown> }
  p.TPL.sideStyle = 'ko'
  return p
}

function pick(text: string, name = '가나정형외과-청구메모설정-20261218-1730.json') {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement
  fireEvent.change(input, { target: { files: [new File([text], name, { type: 'application/json' })] } })
}

beforeEach(() => {
  mocks.read.mockReset().mockResolvedValue({ phrases: NOW(), dxLinks: [{ code: 'X' }] })
  mocks.write.mockReset().mockResolvedValue(undefined)
  mocks.admin.mockReset().mockResolvedValue(undefined)
  mocks.profile.mockReset().mockResolvedValue({ displayName: '가나정형외과' })
  mocks.save.mockReset()
  mocks.viewing.mockReset().mockReturnValue(null)
})
afterEach(cleanup)

describe('MemoFileBar', () => {
  it('AC-16203.2: 바뀌는 칸이 있는 파일이면 확인 창에 파일 · 병원 · 바뀌는 칸 표 · 안내 · 단추 셋', async () => {
    render(<MemoFileBar onSaved={vi.fn()} />)
    pick(JSON.stringify({ kind: MEMO_FILE_KIND, version: 1, hospital: '가나정형외과', savedAt: '2026-12-18T08:30:00.000Z', phrases: changed() }))
    const dialog = await screen.findByRole('dialog', { name: '메모 설정 파일 확인' })
    const box = within(dialog)
    expect(box.getByText('가나정형외과-청구메모설정-20261218-1730.json')).toBeTruthy()
    expect(box.getByText('파일에 적힌 병원')).toBeTruthy()
    expect(box.getByText('저장할 병원')).toBeTruthy()
    expect(box.getByRole('columnheader', { name: '바뀌는 칸' })).toBeTruthy()
    expect(box.getAllByRole('row').length).toBeGreaterThan(1)
    expect(box.getByText(/학습 목록\(학습한 메모 고침\)은 파일에 상관없이 지금 것을 그대로 둬요/)).toBeTruthy()
    expect(box.getByText(/되돌리려면 저장하기 전에 \[지금 설정 받기\]로/)).toBeTruthy()
    expect(box.getByRole('button', { name: '지금 설정 받기' })).toBeTruthy()
    expect(box.getByRole('button', { name: '취소' })).toBeTruthy()
    expect(box.getByRole('button', { name: '저장하고 메모 다시 만들기' })).toBeTruthy()
    fireEvent.click(box.getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mocks.write).not.toHaveBeenCalled()
  })

  it('AC-16203.3: 쓸 수 없는 파일이면 까닭 목록과 [닫기] [다른 파일 고르기], 저장 안 함', async () => {
    render(<MemoFileBar onSaved={vi.fn()} />)
    pick('{깨짐', '나쁜.json')
    const dialog = await screen.findByRole('dialog', { name: '이 파일은 쓸 수 없어요' })
    expect(within(dialog).getByText('파일을 읽지 못했어요. JSON 파일인지 확인해 주세요.')).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: '닫기' })).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: '다른 파일 고르기' })).toBeTruthy()
    expect(mocks.write).not.toHaveBeenCalled()
  })

  it('AC-16203.4: 지금과 같은 파일이면 바뀌는 칸이 없어요와 [닫기]만', async () => {
    render(<MemoFileBar onSaved={vi.fn()} />)
    pick(JSON.stringify(neutralPhrases()))
    const dialog = await screen.findByRole('dialog', { name: '바뀌는 칸이 없어요' })
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['닫기'])
  })

  it('AC-16203.5: 저장하면 다시 읽은 설정과 합쳐(학습 쪽 유지) before와 함께 저장하고 띠 · onSaved', async () => {
    const onSaved = vi.fn()
    const latest = { ...NOW(), learnKinds: ['abc'] }
    render(<MemoFileBar onSaved={onSaved} />)
    pick(JSON.stringify(changed()))
    const dialog = await screen.findByRole('dialog', { name: '메모 설정 파일 확인' })
    mocks.read.mockResolvedValue({ phrases: latest, dxLinks: [{ code: 'X' }] })
    fireEvent.click(within(dialog).getByRole('button', { name: '저장하고 메모 다시 만들기' }))
    await waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(1))
    const [, value, note] = mocks.write.mock.calls[0]
    expect(value.phrases.TPL.sideStyle).toBe('ko')
    expect(value.phrases.learnKinds).toEqual(['abc'])
    expect(value.dxLinks).toEqual([{ code: 'X' }])
    expect(note.before.learnKinds).toEqual(['abc'])
    expect(await screen.findByText('메모 설정을 바꿨어요')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('AC-16203.5: 관리자 보는 중이면 그 의원으로(adminSavePhrases) 저장한다', async () => {
    mocks.viewing.mockReturnValue({ hospitalId: 'h1', name: '다라의원' })
    render(<MemoFileBar onSaved={vi.fn()} />)
    pick(JSON.stringify(changed()))
    const dialog = await screen.findByRole('dialog', { name: '메모 설정 파일 확인' })
    expect(within(dialog).getByText(/다라의원/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: '저장하고 메모 다시 만들기' }))
    await waitFor(() => expect(mocks.admin).toHaveBeenCalledTimes(1))
    expect(mocks.write).not.toHaveBeenCalled()
    expect(mocks.admin.mock.calls[0][1].TPL.sideStyle).toBe('ko')
    expect(mocks.admin.mock.calls[0][2].before).toBeDefined()
  })

  it('AC-16203.6: 저장 실패면 창 안에 설정 오류, 띠 없음', async () => {
    mocks.write.mockRejectedValue(new Error('x'))
    const onSaved = vi.fn()
    render(<MemoFileBar onSaved={onSaved} />)
    pick(JSON.stringify(changed()))
    const dialog = await screen.findByRole('dialog', { name: '메모 설정 파일 확인' })
    fireEvent.click(within(dialog).getByRole('button', { name: '저장하고 메모 다시 만들기' }))
    expect(await within(dialog).findByText(/E-SETTINGS-FAILED/)).toBeTruthy()
    expect(screen.queryByText('메모 설정을 바꿨어요')).toBeNull()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-16203.6: 저장된 줄이 망가졌으면 미리 보기 없이 설정 오류, 다음 파일이 읽히면 오류가 걷힌다', async () => {
    mocks.read.mockResolvedValue({ phrases: { TPL: 3 }, dxLinks: [] })
    render(<MemoFileBar onSaved={vi.fn()} />)
    pick(JSON.stringify(changed()))
    expect(await screen.findByText(/E-SETTINGS-FAILED/)).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    mocks.read.mockResolvedValue({ phrases: NOW(), dxLinks: [] })
    pick(JSON.stringify(changed()))
    await screen.findByRole('dialog', { name: '메모 설정 파일 확인' })
    expect(screen.queryByText(/E-SETTINGS-FAILED/)).toBeNull()
  })

  it('AC-16202.1: [지금 설정 받기]는 지금 설정을 감싼 파일로 받는다', async () => {
    render(<MemoFileBar onSaved={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '지금 설정 받기' }))
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1))
    const [bytes, name] = mocks.save.mock.calls[0]
    expect(name).toMatch(/^가나정형외과-청구메모설정-\d{8}-\d{4}\.json$/)
    expect(JSON.parse(new TextDecoder().decode(bytes))).toMatchObject({ kind: MEMO_FILE_KIND, hospital: '가나정형외과' })
  })
})

describe('ui-mockb AC-17207.5 메모 설정 파일 줄', () => {
  it('AC-17207.5: "메모 설정 파일" 글 옆 [⬆ 파일 올리기](보조 단추) · [⬇ 지금 설정 받기](글 링크)이고 그림은 꾸밈이다', () => {
    render(<MemoFileBar onSaved={vi.fn()} />)
    const up = screen.getByRole('button', { name: '파일 올리기' })
    const down = screen.getByRole('button', { name: '지금 설정 받기' })
    expect(up.className).toBe(ds.button.secondary)
    expect(down.className).toBe(ds.link)
    expect(up.querySelector('svg')?.outerHTML).toBe(renderToStaticMarkup(<Icon name="upload" size={15} />))
    expect(down.querySelector('svg')?.outerHTML).toBe(renderToStaticMarkup(<Icon name="download" size={15} />))
    expect(up.textContent).toBe('파일 올리기')
    expect(down.textContent).toBe('지금 설정 받기')
    expect(screen.getByText('메모 설정 파일').compareDocumentPosition(up) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})
