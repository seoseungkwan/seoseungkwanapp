// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { errorInfo } from '@/lib/errors'
import { PcPhoneButton, PcPhoneCard } from './PcPhoneCard'
import type { RelayView } from './usePhoneRelay'

// PC 청구 탭 '폰으로 넣기' 카드(시안 PC ①~④, specs/phone-memo design.md 4-4 · '시안에 없는 글자').
// 날짜 · 수 · 폰 이름만 그린다(환자 글자 없음). 값은 지어낸 것이다

afterEach(cleanup)

const NOW = Date.parse('2026-12-23T01:00:00Z')
const ON: RelayView = { k: 'on', label: 'Android 폰', pairedAt: '2026-12-22T23:30:00.000Z', seen: '2026-12-23T00:59:30.000Z', run: null, code: null }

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
    await userEvent.click(screen.getByRole('button', { name: '연결 끊기' }))
    expect(onDisconnect).toHaveBeenCalledTimes(1)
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
    draw({ ...ON, seen: '2026-12-23T00:54:10.000Z' })
    expect(screen.getByText('마지막 연락').nextElementSibling?.textContent).toBe('5분 전')
    cleanup()
    draw({ ...ON, seen: null })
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
    expect(screen.queryByRole('button', { name: '연결 끊기' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '멈추기' }))
    expect(onStop).toHaveBeenCalledTimes(1)
  })

  it('AC-19111.1 멈추는 중이면 [멈추기] 자리에 "멈추는 중…"(눌리지 않음)', async () => {
    const { onStop } = draw({ ...ON, run: { day: '2026-12-22', done: 5, total: 14, stopping: true } })
    const button = screen.getByRole('button', { name: '멈추는 중…' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    await userEvent.click(button)
    expect(onStop).not.toHaveBeenCalled()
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
