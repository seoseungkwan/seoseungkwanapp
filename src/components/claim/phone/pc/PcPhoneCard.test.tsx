// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { errorInfo } from '@/lib/errors'
import { PcPhoneButton, PcPhoneCard } from './PcPhoneCard'
import type { RelayView } from './usePhoneRelay'

// PC 청구 탭 '폰으로 넣기' 카드(시안 PC ①~④, specs/phone-memo design.md 4-4 · '시안에 없는 글자').
// 날짜 · 수 · 폰 이름만 그린다(환자 글자 없음). 값은 지어낸 것이다

afterEach(cleanup)

const NOW = Date.parse('2026-12-23T01:00:00Z')
const PHONE = { link: 'phone', label: 'Android 폰', pairedAt: '2026-12-22T23:30:00.000Z', seen: '2026-12-23T00:59:30.000Z' as string | null }
const TABLET = { link: 'tablet', label: 'Android 태블릿', pairedAt: '2026-12-23T00:40:00.000Z', seen: '2026-12-23T00:54:10.000Z' as string | null }
const ON: Extract<RelayView, { k: 'on' }> = { k: 'on', devices: [PHONE], adding: false, run: null, code: null }

function draw(view: RelayView, now = NOW) {
  const on = { onConnect: vi.fn(), onCancel: vi.fn(), onDisconnect: vi.fn(), onStop: vi.fn() }
  const out = render(<PcPhoneCard view={view} now={now} {...on} />)
  return { ...out, ...on }
}

describe('AC-19104 · AC-19115.2 짝짓기 카드', () => {
  it('AC-19115.2 none(옛 도우미 · 확인 중)이면 아무것도 그리지 않는다', () => {
    const { container } = draw({ k: 'none' })
    expect(container.textContent).toBe('')
  })

  it('AC-19104.2 짝이 없으면 시안 PC ① 글자와 [폰 연결하기]', async () => {
    const { onConnect } = draw({ k: 'off', code: null })
    expect(screen.getByRole('heading', { name: '폰으로 넣기' })).toBeTruthy()
    expect(screen.getByText('이 탭을 열어 두면 폰에서 메모를 보고 이 PC의 비트에 넣을 수 있어요. 처음 한 번 폰과 짝을 지어 주세요.')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '폰 연결하기' }))
    expect(onConnect).toHaveBeenCalledTimes(1)
  })

  it('AC-19104.2 앞 짝짓기가 오류로 끝났으면 그 번호의 오류 카드도 보인다', () => {
    draw({ k: 'off', code: 'E-PHONE-LINK' })
    expect(screen.getByRole('alert').textContent).toContain(errorInfo('E-PHONE-LINK').what)
    expect(screen.getByRole('button', { name: '폰 연결하기' })).toBeTruthy()
  })

  it('AC-19104.3 기다리는 짝이면 시안 PC ② 글자와 [취소]', async () => {
    const { onCancel } = draw({ k: 'wait' })
    expect(screen.getByText('폰에서 앱 › 청구 › [이 폰 연결]을 누르세요. 숫자가 나오면 아래 창에서 확인해요.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '폰 연결하기' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '취소' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})

describe('AC-19112 연결된 카드', () => {
  it('AC-19112.1 연결됨: 폰 "{이름} · {M}월 {D}일 연결"(한국 날짜), 마지막 연락 "방금", 안내 줄, [연결 끊기]', async () => {
    const { onDisconnect, container } = draw(ON)
    expect(screen.getByText('연결됨')).toBeTruthy()
    // 짝지은 때 2026-12-22T23:30Z는 한국 12월 23일 아침이다
    expect(screen.getByText('Android 폰 · 12월 23일 연결')).toBeTruthy()
    expect(screen.getByText('마지막 연락').nextElementSibling?.textContent).toBe('방금')
    expect(screen.getByText('이 탭을 닫거나 PC가 잠들면 폰에서 넣을 수 없어요. 다른 일은 다른 탭에서 해 주세요.')).toBeTruthy()
    expect(container.textContent).not.toContain('넣는 중')
    await userEvent.click(screen.getByRole('button', { name: 'Android 폰 연결 끊기' }))
    expect(onDisconnect.mock.calls).toEqual([['phone']])
  })

  it('AC-19118.2 기기마다 이름 · 마지막 연락 · [연결 끊기]가 있고, 아래에 [폰 · 태블릿 더 연결하기]가 있다', async () => {
    const { onDisconnect, onConnect } = draw({ ...ON, devices: [PHONE, TABLET] })
    expect(screen.getAllByText('연결됨')).toHaveLength(1)
    const list = screen.getAllByRole('listitem')
    expect(list).toHaveLength(2)
    expect(within(list[0]).getByText('Android 폰 · 12월 23일 연결')).toBeTruthy()
    expect(within(list[0]).getByText('마지막 연락').nextElementSibling?.textContent).toBe('방금')
    expect(within(list[1]).getByText('Android 태블릿 · 12월 23일 연결')).toBeTruthy()
    expect(within(list[1]).getByText('마지막 연락').nextElementSibling?.textContent).toBe('5분 전')
    await userEvent.click(screen.getByRole('button', { name: 'Android 태블릿 연결 끊기' }))
    expect(onDisconnect.mock.calls).toEqual([['tablet']])
    await userEvent.click(screen.getByRole('button', { name: '폰 · 태블릿 더 연결하기' }))
    expect(onConnect).toHaveBeenCalledTimes(1)
  })

  it('AC-19118.2 더 잇기를 기다리는 동안 이어진 기기는 그대로 보이고 안내 글과 [취소]가 나온다. 실패하면 오류 카드와 단추다', async () => {
    const { onCancel } = draw({ ...ON, adding: true })
    expect(screen.getByText('Android 폰 · 12월 23일 연결')).toBeTruthy()
    expect(screen.getByText('폰에서 앱 › 청구 › [이 폰 연결]을 누르세요. 숫자가 나오면 아래 창에서 확인해요.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '폰 · 태블릿 더 연결하기' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '취소' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    cleanup()
    draw({ ...ON, code: 'E-PHONE-NOT-PAIRED' })
    expect(screen.getByRole('alert').textContent).toContain('E-PHONE-NOT-PAIRED')
    expect(screen.getByRole('button', { name: '폰 · 태블릿 더 연결하기' })).toBeTruthy()
  })

  it('AC-19118.2 넣는 중에는 기기 줄 · 더 연결하기가 없고 [멈추기]만 있다', () => {
    draw({ ...ON, devices: [PHONE, TABLET], adding: true, run: { day: '2026-12-22', done: 1, total: 3, stopping: false } })
    expect(screen.queryByRole('listitem')).toBeNull()
    expect(screen.getAllByRole('button').map((one) => one.textContent)).toEqual(['멈추기'])
  })

  it('AC-19107.1 폰으로 보내지 못했으면(몇 번 다시 해 봐도) 연결됨 · 넣는 중 카드에 그 번호의 오류 카드를 보이고, 없으면 오류 카드가 없다', () => {
    draw({ ...ON, code: 'E-PHONE-LINK' })
    expect(screen.getByText('연결됨')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain(errorInfo('E-PHONE-LINK').what)
    expect(screen.getByRole('alert').textContent).toContain('오류 번호 E-PHONE-LINK')
    cleanup()
    draw({ ...ON, code: 'E-PHONE-LINK', run: { day: '2026-12-22', done: 1, total: 3, stopping: false } })
    expect(screen.getByRole('alert').textContent).toContain('오류 번호 E-PHONE-LINK')
    cleanup()
    draw(ON)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-19112.1 마지막 연락이 1분을 넘으면 "{n}분 전", 모르면 "방금"', () => {
    draw({ ...ON, devices: [{ ...PHONE, seen: '2026-12-23T00:54:10.000Z' }] })
    expect(screen.getByText('마지막 연락').nextElementSibling?.textContent).toBe('5분 전')
    cleanup()
    draw({ ...ON, devices: [{ ...PHONE, seen: null }] })
    expect(screen.getByText('마지막 연락').nextElementSibling?.textContent).toBe('방금')
  })
})

describe('AC-19109.5 · AC-19111.1 폰에서 넣는 중', () => {
  const RUN: RelayView = { ...ON, run: { day: '2026-12-22', done: 5, total: 14, stopping: false } }

  it('AC-19109.5 넣는 중: 알약 "넣는 중", "폰에서 누른 {M}월 {D}일 메모 {n}명을 넣고 있어요.", [멈추기]', async () => {
    const { onStop } = draw(RUN)
    expect(screen.getByText('넣는 중')).toBeTruthy()
    expect(screen.queryByText('연결됨')).toBeNull()
    expect(screen.getByText('폰에서 누른 12월 22일 메모 14명을 넣고 있어요.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /연결 끊기/ })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '멈추기' }))
    expect(onStop).toHaveBeenCalledTimes(1)
  })

  it('AC-19109.5 AC-19120.5 기간으로 부른 것을 넣는 중이면 그 기간을 보인다', () => {
    draw({ ...ON, run: { day: '2026-12-14', to: '2026-12-19', done: 5, total: 14, stopping: false } })
    expect(screen.getByText('폰에서 누른 12월 14일 ~ 19일 메모 14명을 넣고 있어요.')).toBeTruthy()
  })

  it('AC-19111.1 멈추는 중이면 [멈추기] 자리에 "멈추는 중…"(눌리지 않음)', async () => {
    const { onStop } = draw({ ...ON, run: { day: '2026-12-22', done: 5, total: 14, stopping: true } })
    const button = screen.getByRole('button', { name: '멈추는 중…' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    await userEvent.click(button)
    expect(onStop).not.toHaveBeenCalled()
  })
})

describe('AC-19405.7 폰이 시킨 ERP 마감일지', () => {
  it('AC-19405.7 채우는 중이면 "폰에서 누른 {M}월 {D}일 ERP 마감일지를 채우고 있어요."가 있고 이어진 기기도 그대로 보인다. 여러 날이면 처음 ~ 끝', () => {
    draw({ ...ON, erp: { from: '2026-12-23', to: '2026-12-23' } })
    expect(screen.getByText('폰에서 누른 12월 23일 ERP 마감일지를 채우고 있어요.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Android 폰 연결 끊기' })).toBeTruthy()
    cleanup()
    draw({ ...ON, erp: { from: '2026-12-18', to: '2026-12-22' } })
    expect(screen.getByText('폰에서 누른 12월 18일 ~ 12월 22일 ERP 마감일지를 채우고 있어요.')).toBeTruthy()
    cleanup()
    draw(ON)
    expect(screen.queryByText(/ERP 마감일지/)).toBeNull()
  })
})

describe('결과 · 메모 칸의 작은 단추 "폰"(design.md 4-4 · 시안과 다른 점 1)', () => {
  it('AC-19112.1 연결됨이면 "폰" + 알약 연결됨, 넣는 중이면 알약 넣는 중, 짝이 없으면 알약 없이 "폰", none이면 없다', async () => {
    const onOpen = vi.fn()
    const { rerender, container } = render(<PcPhoneButton view={ON} onOpen={onOpen} />)
    const button = screen.getByRole('button')
    expect(button.textContent).toBe('폰연결됨')
    await userEvent.click(button)
    expect(onOpen).toHaveBeenCalledTimes(1)
    rerender(<PcPhoneButton view={{ ...ON, run: { day: '2026-12-22', done: 1, total: 3, stopping: false } }} onOpen={onOpen} />)
    expect(screen.getByRole('button').textContent).toBe('폰넣는 중')
    rerender(<PcPhoneButton view={{ k: 'off', code: null }} onOpen={onOpen} />)
    expect(screen.getByRole('button').textContent).toBe('폰')
    rerender(<PcPhoneButton view={{ k: 'none' }} onOpen={onOpen} />)
    expect(container.textContent).toBe('')
  })
})
