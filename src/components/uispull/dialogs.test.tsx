// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BooksDialog } from './BooksDialog'
import { PullButton } from './PullButton'
import { ReachDialog } from './ReachDialog'

// 올린 엑셀 보기 · 어디까지 보이나요 · 단추(spec uis-helper AC-18111.4 · AC-18112.1 · AC-18113.3)

const textOf = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ')
afterEach(cleanup)

describe('AC-18111.4 올린 엑셀 보기', () => {
  const books = [
    { month: '2026-12', span: { from: '2026-12-01', to: '2026-12-17' } },
    { month: '2026-11', span: { from: '2026-11-03', to: '2026-11-30' } },
    { month: '2026-10', span: null },
  ]
  it('AC-18111.4 담는 것 · 빼는 것 · 달마다 받기', async () => {
    const onGet = vi.fn().mockResolvedValue(undefined)
    render(<BooksDialog load={() => Promise.resolve(books)} onGet={onGet} onClose={vi.fn()} />)
    const dialog = await screen.findByRole('dialog', { name: '서버에 올린 엑셀' })
    expect(textOf(dialog)).toContain('의사랑 원본은 올리지 않아요. 이 PC에서 새 엑셀을 만들어 그것만 올려요.')
    for (const text of ['날짜별 환자 수 · 신환 · 재진', '날짜별 매출 · 진료비', '처방별 건수 · 금액', '원장님별 합계', '나이대 · 성별 · 동네별 인원', '환자 이름', '차트번호', '주민번호 · 생일', '전화번호 · 주소', '환자 한 명씩 적힌 줄', '볼 수 있는 사람: 이 병원 사용자 · 관리자']) {
      expect(textOf(dialog)).toContain(text)
    }
    expect(await within(dialog).findByText('2026년 12월')).toBeTruthy()
    expect(within(dialog).getAllByRole('listitem').slice(-3).map(textOf)).toEqual(['2026년 12월12월 1일 ~ 12월 17일받기', '2026년 11월11월 3일 ~ 11월 30일받기', '2026년 10월받기'])
    expect(textOf(dialog)).not.toContain('KB')
    fireEvent.click(within(dialog).getByRole('button', { name: '2026년 11월 받기' }))
    expect(onGet).toHaveBeenCalledExactlyOnceWith('2026-11')
  })

  it('AC-18111.4 올린 것이 없으면 그렇게 알리고, 못 읽으면 번호를 보인다', async () => {
    const { unmount } = render(<BooksDialog load={() => Promise.resolve([])} onGet={vi.fn()} onClose={vi.fn()} />)
    expect(await screen.findByText('아직 올린 엑셀이 없어요.')).toBeTruthy()
    unmount()
    render(<BooksDialog load={() => Promise.reject(new Error('x'))} onGet={vi.fn()} onClose={vi.fn()} />)
    expect(textOf(await screen.findByRole('alert'))).toContain('E-UIS-BOOK')
  })
})

describe('AC-18112.5 어디까지 보이나요', () => {
  it('AC-18112.5 네 묶음과 실제로 센 카드 수', () => {
    render(<ReachDialog cards={{ all: 89, filled: 80, need: 9 }} onClose={vi.fn()} />)
    const dialog = screen.getByRole('dialog', { name: '어디까지 보이나요?' })
    for (const text of ['새 엑셀을 서버에 올려요 · 어느 PC에서나', '통계 카드 80개', '서버에 안 올려요 · 이 PC에서만 바로', '예약 문자 명단', '의사랑 표를 더 확인해야 해요', '이 버튼으로는 안 돼요', '청구메모 자동 입력 · 청구 점검']) {
      expect(textOf(dialog)).toContain(text)
    }
  })
})

describe('AC-18112.1 단추', () => {
  it('AC-18112.1 누르면 부르고, 도는 중이면 글이 바뀌고 막힌다', () => {
    const onPress = vi.fn()
    const { rerender } = render(<PullButton running={false} locked={false} onPress={onPress} />)
    fireEvent.click(screen.getByRole('button', { name: '자료 불러오기' }))
    expect(onPress).toHaveBeenCalledOnce()
    rerender(<PullButton running locked={false} onPress={onPress} />)
    expect(screen.getByRole('button', { name: '불러오는 중' })).toHaveProperty('disabled', true)
  })
  it('AC-18113.3 도우미가 없으면 잠긴다', () => {
    render(<PullButton running={false} locked onPress={vi.fn()} />)
    expect(screen.getByRole('button', { name: '자료 불러오기' })).toHaveProperty('disabled', true)
  })
})
