// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BitCatalogCall } from '@/components/erp/settings/useBitCatalog'
import { INJECTION_DEFAULTS, INJECTIONS_MAX } from '@/lib/patients/injections'
import type { HelperGate } from '@/types/erp'
import type { InjectionItem, InjectionsPlan } from '@/types/patients'
import { InjectionPanel, type InjectionPanelHandle } from './InjectionPanel'
import type { InjectionSettingsHook } from './useInjectionSettings'

// 정기 주사 정하기 칸(specs/plan-count REQ-14908, 승인 시안 docs/mockups/plan-count ?s=inj · ?s=find). 코드 · 약 이름은 지어낸 값이거나 기본값이다

const [CARTILAGE, VITAMIN] = INJECTION_DEFAULTS as [InjectionItem, InjectionItem]
const SAVE_ERROR = 'E-PATIENTS-SETTINGS-SAVE'
const SAVED = '저장했어요'
const ASK = '저장하지 않은 바뀜을 버릴까요?'

afterEach(cleanup)

type Fake = (cmd: string, args: unknown) => Promise<unknown>
const bit: Fake = async (cmd) =>
  cmd === 'closing.codes' ? { codes: [{ code: 'FAKE20', name: '가짜플러스주 20mg', visits: 412 }], kinds: [] } : { codes: [{ code: 'FAKE20', name: '가짜플러스주 20mg' }] }

function setup({ plan = { ok: true, items: [CARTILAGE, VITAMIN] }, answer = 'ok', gate = 'ready' }: { plan?: InjectionsPlan | null; answer?: Awaited<ReturnType<InjectionSettingsHook['save']>>; gate?: HelperGate } = {}) {
  const t = {
    save: vi.fn<InjectionSettingsHook['save']>(async () => answer),
    reload: vi.fn(),
    call: vi.fn(bit),
    onSaved: vi.fn<(items: InjectionItem[]) => void>(),
    onClose: vi.fn(),
    ref: createRef<InjectionPanelHandle>(),
  }
  const view = (now: InjectionsPlan | null) => (
    <InjectionPanel ref={t.ref} settings={{ plan: now, save: t.save, reload: t.reload }} call={t.call as unknown as BitCatalogCall} gate={gate} onSaved={t.onSaved} onClose={t.onClose} />
  )
  const { rerender } = render(view(plan))
  return { ...t, update: (now: InjectionsPlan | null) => rerender(view(now)) }
}

const items = () => screen.getAllByRole('listitem')
const inItem = (i: number) => within(items()[i]!)
const press = (name: string, root: Pick<typeof screen, 'getByRole'> = screen) => fireEvent.click(root.getByRole('button', { name }))
const fill = (i: number, name: string, value: string) => fireEvent.change(inItem(i).getByRole('textbox', { name }), { target: { value } })
const valueOf = (i: number, name: string) => inItem(i).getByRole<HTMLInputElement>('textbox', { name }).value
const mean = (i: number) => items()[i]!.querySelector('[data-mean]')?.textContent
const pressSave = async () => act(async () => press('저장'))
function addWord(i: number, word: string) {
  press('이름 넣기', inItem(i))
  const box = inItem(i).getByRole('textbox', { name: '차트에 적는 이름' })
  fireEvent.change(box, { target: { value: word } })
  fireEvent.keyDown(box, { key: 'Enter' })
}

describe('AC-14908.1: 칸 모양과 닫기', () => {
  it('AC-14908.1: 시안의 제목 · 설명 · 주사마다 줄 · 저장 줄이 정한 값으로 보인다', () => {
    setup()
    const panel = within(screen.getByRole('region', { name: '정기 주사 정하기' }))
    expect(panel.getByText('약과 코드는 병원마다 달라요. 우리 병원에서 쓰는 것으로 바꾸면 그 코드로 환자를 찾아요.')).toBeTruthy()
    expect(panel.getByText('저장하면 이 병원 컴퓨터 모두에 적용돼요. 코드를 바꾸면 지난 기록을 한 번 다시 읽어요.')).toBeTruthy()
    expect(items()).toHaveLength(2)
    expect(valueOf(0, '주사 이름')).toBe('연골주사')
    expect(inItem(0).getByRole<HTMLInputElement>('checkbox', { name: '연골주사 쓰기' }).checked).toBe(true)
    for (const line of ['비트 처방코드', '차트에 적는 이름', '맞는 횟수', '다시 맞는 때']) expect(inItem(0).getByText(line)).toBeTruthy()
    expect(inItem(0).getByRole('button', { name: '아라간주 빼기' }).parentElement!.textContent).toBe('A49아라간주')
    expect([valueOf(0, '횟수'), valueOf(0, '간격'), valueOf(0, '달 수')]).toEqual(['3', '7', '6'])
    // 한 번 맞는 주사에는 간격 칸이 없다
    expect(inItem(1).queryByRole('textbox', { name: '간격' })).toBeNull()
    expect(mean(0)).toBe('차트에 "아라간 1차"라고 적으면 7일 뒤 2차를 F/U 명단에 넣어요. 3차까지 맞은 분은 6달 뒤 이 명단에 나와요.')
    expect(mean(1)).toBe('A32를 맞은 분은 3달 뒤 이 명단에 나와요.')
  })

  it('AC-14908.1: 고친 것이 없으면 [닫기]로 바로 닫힌다. 여는 단추가 닫을 때(ref)도 같다', () => {
    const t = setup()
    press('닫기')
    act(() => t.ref.current!.close())
    expect(t.onClose).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('AC-14908.1: 고치다 닫으면 한 번 묻고, 취소하면 적은 것이 남고, 버리면 닫힌다', () => {
    const t = setup()
    fill(0, '달 수', '9')
    act(() => t.ref.current!.close())
    const dialog = within(screen.getByRole('dialog', { name: ASK }))
    press('취소', dialog)
    expect(t.onClose).not.toHaveBeenCalled()
    expect(valueOf(0, '달 수')).toBe('9')
    press('닫기')
    press('버리기', within(screen.getByRole('dialog', { name: ASK })))
    expect(t.onClose).toHaveBeenCalledTimes(1)
    expect(t.save).not.toHaveBeenCalled()
  })

  it('AC-14903.4 · AC-14908.1: 못 읽은 설정이면 기본값 칸이 아니라 오류가 보이고, 다시 불러오면 칸이 열린다', () => {
    const t = setup({ plan: { ok: false, code: 'E-PATIENTS-SETTINGS-READ' } })
    expect(screen.getByText('정기 주사 설정을 불러오지 못했어요')).toBeTruthy()
    expect(screen.getByText('오류 번호 E-PATIENTS-SETTINGS-READ')).toBeTruthy()
    expect(screen.queryByRole('listitem')).toBeNull()
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
    press('다시 불러오기')
    expect(t.reload).toHaveBeenCalledTimes(1)
    t.update(null)
    expect(screen.queryByText('정기 주사 설정을 불러오지 못했어요')).toBeNull()
    expect(screen.queryByRole('listitem')).toBeNull()
    act(() => t.ref.current!.close())
    expect(t.onClose).toHaveBeenCalledTimes(1)
    t.update({ ok: true, items: [VITAMIN] })
    expect(valueOf(0, '주사 이름')).toBe('비타민D')
  })
})

describe('AC-14908.2: 고치기', () => {
  it('AC-14908.2: 이름 · 횟수 · 간격 · 달 · 차트 이름을 고치면 설명이 함께 바뀌고 아무 데도 저장되지 않는다', () => {
    const t = setup()
    press('아라간 빼기', inItem(0))
    press('아르간 빼기', inItem(0))
    // 차트 이름이 없으면 F/U에는 넣지 못한다
    expect(mean(0)).toBe('3차까지 맞은 분은 6달 뒤 이 명단에 나와요.')
    addWord(0, ' 가짜원 ')
    fill(0, '횟수', '5')
    fill(0, '간격', '10일')
    fill(0, '달 수', '12')
    expect(mean(0)).toBe('차트에 "가짜원 1차"라고 적으면 10일 뒤 2차를 F/U 명단에 넣어요. 5차까지 맞은 분은 12달 뒤 이 명단에 나와요.')
    fill(0, '횟수', '1')
    expect(mean(0)).toBe('A49를 맞은 분은 12달 뒤 이 명단에 나와요.')
    fill(0, '달 수', '')
    expect(mean(0)).toBe('A49를 맞은 분은 –달 뒤 이 명단에 나와요.')
    expect(t.save).not.toHaveBeenCalled()
    expect(t.onSaved).not.toHaveBeenCalled()
  })

  it('AC-14908.2: 끄면 나온다는 설명을 거둔다(끈 주사는 명단에 안 나온다)', () => {
    setup()
    fireEvent.click(inItem(1).getByRole('checkbox'))
    expect(mean(1)).toBeUndefined()
    fireEvent.click(inItem(1).getByRole('checkbox'))
    expect(mean(1)).toContain('A32를 맞은 분')
  })

  it('AC-14908.2: 더하면 빈 주사가 끝에 생기고 이름 칸에 초점이 간다. 지우면 사라지고 초점은 더하기 단추다', () => {
    setup()
    press('다른 주사 더하기')
    expect(items()).toHaveLength(3)
    expect(document.activeElement).toBe(inItem(2).getByRole('textbox', { name: '주사 이름' }))
    fill(2, '주사 이름', '가짜주사')
    press('연골주사 지우기', inItem(0))
    expect(items()).toHaveLength(2)
    expect([valueOf(0, '주사 이름'), valueOf(1, '주사 이름')]).toEqual(['비타민D', '가짜주사'])
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '다른 주사 더하기' }))
  })

  it('AC-14908.2: 코드 찾기를 연 채 지우고 새로 더해도 새 주사에는 찾기가 열려 있지 않다', () => {
    setup({ plan: { ok: true, items: [] } })
    press('다른 주사 더하기')
    press('코드 넣기', inItem(0))
    press('주사 지우기', inItem(0))
    press('다른 주사 더하기')
    expect(inItem(0).getByRole('button', { name: '코드 넣기' })).toBeTruthy()
    expect(document.activeElement).toBe(inItem(0).getByRole('textbox', { name: '주사 이름' }))
  })

  it('AC-14908.2: 주사가 한도만큼이면 더할 수 없다', () => {
    const full = Array.from({ length: INJECTIONS_MAX }, (_, i) => ({ ...VITAMIN, id: `x-${i}` }))
    setup({ plan: { ok: true, items: full } })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '다른 주사 더하기' }).disabled).toBe(true)
  })

  it('AC-14908.2: 차트 이름은 Enter나 칸을 떠날 때 들어가고, Esc · 빈 글자 · 같은 이름은 들어가지 않는다. 한글을 맞추는 중의 Enter는 두고 본다', () => {
    setup()
    const box = () => inItem(1).getByRole('textbox', { name: '차트에 적는 이름' })
    const open = (value: string) => {
      press('이름 넣기', inItem(1))
      expect(document.activeElement).toBe(box())
      fireEvent.change(box(), { target: { value } })
    }
    open('가짜디')
    fireEvent.keyDown(box(), { key: 'Enter', isComposing: true })
    expect(inItem(1).queryByRole('button', { name: '가짜디 빼기' })).toBeNull()
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(inItem(1).getByRole('button', { name: '가짜디 빼기' })).toBeTruthy()
    expect(document.activeElement).toBe(inItem(1).getByRole('button', { name: '이름 넣기' }))
    open('떠남')
    fireEvent.blur(box())
    expect(inItem(1).getByRole('button', { name: '떠남 빼기' })).toBeTruthy()
    open('버림')
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(inItem(1).queryByRole('button', { name: '버림 빼기' })).toBeNull()
    open('비타민d')
    fireEvent.keyDown(box(), { key: 'Enter' })
    open('  ')
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(inItem(1).getAllByRole('button', { name: / 빼기$/ }).map((button) => button.getAttribute('aria-label'))).toEqual(['비타민디주 빼기', '비타민D 빼기', '비타민디 빼기', '가짜디 빼기', '떠남 빼기'])
  })
})

describe('AC-14908.3: 코드 찾기', () => {
  it('AC-14908.3: 찾아 누르면 코드가 들어가고 찾기가 닫힌다. 1년 횟수는 첫 답 뒤에 한 번만 받는다(먼저 부르면 30초쯤 찾기가 막힌다)', async () => {
    const t = setup()
    press('코드 넣기', inItem(1))
    expect(inItem(1).queryByRole('button', { name: '코드 넣기' })).toBeNull()
    expect(t.call).not.toHaveBeenCalled()
    fireEvent.change(inItem(1).getByRole('textbox', { name: '코드나 약 이름으로 찾기' }), { target: { value: '가짜' } })
    const row = await inItem(1).findByRole('button', { name: /지난 1년 412번/ }, { timeout: 3000 })
    expect(t.call.mock.calls.map(([cmd]) => cmd)).toEqual(['closing.findCodes', 'closing.codes'])
    fireEvent.click(row)
    expect(inItem(1).getByRole('button', { name: '가짜플러스주 20mg 빼기' }).parentElement!.textContent).toBe('FAKE20가짜플러스주 20mg')
    expect(mean(1)).toBe('A32 · FAKE20을 맞은 분은 3달 뒤 이 명단에 나와요.')
    expect(document.activeElement).toBe(inItem(1).getByRole('button', { name: '코드 넣기' }))
    press('비타민디주 빼기', inItem(1))
    expect(mean(1)).toBe('FAKE20을 맞은 분은 3달 뒤 이 명단에 나와요.')
    expect(t.save).not.toHaveBeenCalled()
  })

  it('AC-14908.3: 찾기는 한 번에 하나만 열린다', () => {
    setup()
    press('코드 넣기', inItem(0))
    press('코드 넣기', inItem(1))
    expect(screen.getAllByRole('textbox', { name: '코드나 약 이름으로 찾기' })).toHaveLength(1)
    expect(inItem(0).getByRole('button', { name: '코드 넣기' })).toBeTruthy()
  })

  it('AC-14908.3: 옛 도우미처럼 비트에 못 물으면 적은 코드를 그대로 넣는다', () => {
    const t = setup({ gate: 'old' })
    press('코드 넣기', inItem(1))
    fireEvent.change(inItem(1).getByRole('textbox', { name: '코드나 약 이름으로 찾기' }), { target: { value: 'fake7' } })
    press('그대로 넣기', inItem(1))
    expect(inItem(1).getByRole('button', { name: 'FAKE7 빼기' })).toBeTruthy()
    expect(t.call).not.toHaveBeenCalled()
  })
})

describe('AC-14908.4: 저장', () => {
  it('AC-14908.4: 틀린 값이면 저장하지 않고 그 주사에 고칠 글이 보이며 초점이 간다. 고치면 글이 사라진다', async () => {
    const t = setup()
    fill(1, '달 수', '30')
    await pressSave()
    expect(t.save).not.toHaveBeenCalled()
    expect(inItem(1).getByRole('alert').textContent).toBe('다시 맞는 때는 1달부터 24달까지예요.')
    expect(items()[1]!.contains(document.activeElement)).toBe(true)
    fill(1, '달 수', '4')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-14908.4: 맞으면 다듬은 값으로 저장하고 onSaved로 알린다. 그 뒤로는 고친 것이 없는 칸이다', async () => {
    const t = setup()
    fill(0, '주사 이름', ' 무릎주사 ')
    fill(0, '간격', '14')
    await pressSave()
    const saved = [{ ...CARTILAGE, label: '무릎주사', gapDays: 14 }, VITAMIN]
    expect(t.save.mock.calls).toEqual([[saved]])
    expect(t.onSaved.mock.calls).toEqual([[saved]])
    expect(screen.getByText(SAVED)).toBeTruthy()
    t.update({ ok: true, items: saved })
    expect(valueOf(0, '주사 이름')).toBe('무릎주사')
    press('닫기')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(t.onClose).toHaveBeenCalledTimes(1)
  })

  it('AC-14908.4: 저장한 뒤 또 고치면 저장했다는 글이 사라진다', async () => {
    setup()
    await pressSave()
    expect(screen.getByText(SAVED)).toBeTruthy()
    fill(0, '달 수', '8')
    expect(screen.queryByText(SAVED)).toBeNull()
  })

  it('AC-14908.4: 저장에 실패하면 적은 것이 남고 오류 글과 번호가 보인다', async () => {
    const t = setup({ answer: SAVE_ERROR })
    fill(0, '달 수', '9')
    await pressSave()
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('정기 주사 설정을 저장하지 못했어요')
    expect(alert.textContent).toContain('인터넷 연결을 확인하고 다시 해 주세요.')
    expect(alert.textContent).toContain(`오류 번호 ${SAVE_ERROR}`)
    expect(valueOf(0, '달 수')).toBe('9')
    expect(t.onSaved).not.toHaveBeenCalled()
    press('닫기')
    expect(screen.getByRole('dialog', { name: ASK })).toBeTruthy()
  })

  it('AC-14908.4: 저장하는 동안 두 번 눌러도 한 번만 보내고 칸이 막히며, 닫아도 저장은 끝까지 간다', async () => {
    const t = setup()
    let done: (answer: 'ok') => void = () => undefined
    t.save.mockImplementation(() => new Promise((resolve) => void (done = resolve)))
    fill(0, '달 수', '9')
    press('저장')
    press('저장')
    expect(t.save).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '저장' }).getAttribute('aria-busy')).toBe('true')
    expect(items()[0]!.closest('fieldset')!.disabled).toBe(true)
    press('닫기')
    expect(t.onClose).toHaveBeenCalledTimes(1)
    await act(async () => done('ok'))
    expect(t.onSaved).toHaveBeenCalledTimes(1)
  })

  it('AC-14908.4: 주사를 모두 지우고도 저장할 수 있다', async () => {
    const t = setup()
    press('연골주사 지우기', inItem(0))
    press('비타민D 지우기', inItem(0))
    expect(screen.queryByRole('listitem')).toBeNull()
    await pressSave()
    await waitFor(() => expect(t.save.mock.calls).toEqual([[[]]]))
  })
})
