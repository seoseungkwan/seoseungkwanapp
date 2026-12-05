// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RxBanner, rxName, rxNotice, rxPickOfRow, sameRx } from './RxBanner'

// 처방 띠(spec stats-board AC-10005.2, 시안 notes.md '처방별 한눈에' 파란 띠 · '알림').
// 처방별 한눈에 표 줄 열쇠는 `group:<묶음 열쇠>` · `code:<코드>`(TASK-15가 낸다)이고, 이름은 묶음 이름 · 코드 그대로다

const GROUPS = [
  { key: 'tPT', name: '물리치료', codes: ['PT101'] },
  { key: 'tDS', name: '도수치료', codes: ['DS030', 'DS060'] },
]

afterEach(cleanup)

describe('AC-10005.2 처방 띠 · 알림 글', () => {
  it('AC-10005.2: 띠는 `처방 {이름}로 보는 중이에요 · 처방으로 나눌 수 있는 카드만 바뀌어요 [처방 전체로]`다', () => {
    const onClear = vi.fn()
    render(<RxBanner name="도수치료" onClear={onClear} />)
    const band = screen.getByRole('status')
    expect(band.textContent).toBe('처방 도수치료로 보는 중이에요 · 처방으로 나눌 수 있는 카드만 바뀌어요처방 전체로')
    fireEvent.click(screen.getByRole('button', { name: '처방 전체로' }))
    expect(onClear).toHaveBeenCalledTimes(1)
  })

  it('AC-10005.2: 받침이 있는 이름(ㄹ 빼고)은 `으로`다', () => {
    render(<RxBanner name="DS060" onClear={() => {}} />)
    expect(screen.getByRole('status').textContent).toContain('처방 DS060으로 보는 중이에요')
  })

  it('AC-10005.2: 알림은 `처방 {이름}로 봐요 · 처방으로 나눌 수 있는 카드가 모두 바뀌었어요`다', () => {
    expect(rxNotice('도수치료')).toBe('처방 도수치료로 봐요 · 처방으로 나눌 수 있는 카드가 모두 바뀌었어요')
    expect(rxNotice('DS060')).toBe('처방 DS060으로 봐요 · 처방으로 나눌 수 있는 카드가 모두 바뀌었어요')
  })

  it('AC-10005.2: 표 줄 열쇠 group:/code:를 처방 고르기로 바꾸고, 그 밖은 null이다', () => {
    expect(rxPickOfRow('group:tDS')).toEqual({ kind: 'group', key: 'tDS' })
    expect(rxPickOfRow('code:DS060')).toEqual({ kind: 'code', code: 'DS060' })
    expect(rxPickOfRow('group:')).toBeNull()
    expect(rxPickOfRow('tDS')).toBeNull()
  })

  it('AC-10005.2: 이름은 묶음이면 묶음 이름(모르면 열쇠), 코드면 코드다 · 같은 고르기인지 견준다', () => {
    expect(rxName({ kind: 'group', key: 'tDS' }, GROUPS)).toBe('도수치료')
    expect(rxName({ kind: 'group', key: 'tXX' }, GROUPS)).toBe('tXX')
    expect(rxName({ kind: 'code', code: 'DS060' }, GROUPS)).toBe('DS060')
    expect(rxName({ kind: 'all' }, GROUPS)).toBe('처방 전체')
    expect(sameRx({ kind: 'group', key: 'tDS' }, { kind: 'group', key: 'tDS' })).toBe(true)
    expect(sameRx({ kind: 'group', key: 'tDS' }, { kind: 'code', code: 'tDS' })).toBe(false)
    expect(sameRx({ kind: 'all' }, { kind: 'all' })).toBe(true)
  })
})
