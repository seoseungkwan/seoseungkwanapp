// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SamClaimView, SamGroup } from '@/types/sam'
import { SamClaims } from './SamClaims'

const claims: Record<string, SamClaimView> = Object.fromEntries(
  Array.from({ length: 130 }, (_, i) => {
    const key = `h${i + 1}`
    const item = { qty: 1, full: false }
    return [
      key,
      {
        key,
        no: `0000${i + 1}`,
        kind: '건강보험',
        name: `가상환자${i + 1}`,
        date: '2026-12-07',
        dx: [{ code: 'M170', pos: '주', name: '무릎관절증' }, { code: 'S820', pos: '배제', name: '' }],
        items: [
          { ...item, code: 'MM085', name: '재활저출력레이저', amt: 5000, out: false },
          { ...item, code: '653500010', name: '', amt: 0, out: true },
        ],
        memos: ['JT014 가상 특정내역'],
      } satisfies SamClaimView,
    ]
  }),
)
const group: SamGroup = {
  id: 'PH-07',
  title: '가상 규칙',
  grade: '확인필요',
  message: '이렇게 고쳐요',
  basis: [{ doc: '고시', number: '제2026-1호', effective: '2026-01-01', url: 'https://example.com/a' }],
  amt: 5000 * 130,
  hits: Object.keys(claims).map((claim) => ({ claim, detail: '겹친 줄', codes: ['MM085'], amt: 5000, grade: '확인필요' })),
}
afterEach(cleanup)

describe('SAM점검 명세서 표', () => {
  it('AC-13005.3: 고치는 법 · 근거 · 명세서 표를 보이고, 누르면 상병 · 처방 · 특정내역이 펼쳐지고 걸린 줄에 표시가 있다', async () => {
    const user = userEvent.setup()
    render(<SamClaims group={group} claims={claims} done={new Set()} onDone={vi.fn()} />)
    expect(screen.getByText('이렇게 고쳐요')).toBeTruthy()
    expect(screen.getByText(/제2026-1호/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '가상환자1 명세서 펼치기' }))
    const detail = within(screen.getByRole('region', { name: '가상환자1 명세서' }))
    expect(detail.getByText('JT014 가상 특정내역')).toBeTruthy()
    expect(detail.getByText('M170')).toBeTruthy()
    const line = detail.getByText('MM085').closest('tr')!
    expect(within(line).getByText('걸린 줄')).toBeTruthy()
    expect(within(detail.getByText('653500010').closest('tr')!).getByText('원외처방')).toBeTruthy()
  })

  it('AC-13005.3: 처음에는 100줄만 그리고 [더 보기]로 나머지를 그린다', async () => {
    const user = userEvent.setup()
    render(<SamClaims group={group} claims={claims} done={new Set()} onDone={vi.fn()} />)
    expect(screen.getAllByRole('button', { name: /명세서 펼치기$/ })).toHaveLength(100)
    await user.click(screen.getByRole('button', { name: '30건 더 보기' }))
    expect(screen.getAllByRole('button', { name: /명세서 펼치기$/ })).toHaveLength(130)
  })

  it('AC-13005.4: [확인함]은 그 줄만 알리고, 확인한 줄은 흐려지고 다시 누르면 되돌린다', async () => {
    const user = userEvent.setup()
    const onDone = vi.fn()
    render(<SamClaims group={group} claims={claims} done={new Set(['PH-07|h1'])} onDone={onDone} />)
    const first = screen.getByRole('button', { name: '가상환자1 명세서 펼치기' }).closest('tr')!
    expect(first.className).toContain('opacity-60')
    await user.click(within(first).getByRole('button', { name: '되돌리기' }))
    expect(onDone).toHaveBeenCalledExactlyOnceWith('PH-07|h1')
    expect(screen.getByText(/129건 남음/)).toBeTruthy()
  })

  it('AC-13006.5: 상병 때문에 걸린 묶음은 있어야 할 상병을 코드와 이름으로 보이고, 실제로 있는 상병일 때만 넣으라고 알린다', () => {
    const need = { id: 'drug:x', name: '가상 약', kind: '위장약', use: '위궤양', from: '허가사항' as const, basis: [], dx: [{ code: 'K25', name: '위궤양' }], also: [{ code: 'K28', name: '위공장궤양' }], tip: '위염만 있으면 허가 밖이에요' }
    const { rerender } = render(<SamClaims group={{ ...group, need }} claims={claims} done={new Set()} onDone={vi.fn()} />)
    expect(screen.getByRole('heading', { name: /있어야 할 상병/ })).toBeTruthy()
    expect(screen.getByText('K25')).toBeTruthy()
    expect(screen.getByText(/실제로 있는 상병일 때만/)).toBeTruthy()
    expect(screen.getByText('위염만 있으면 허가 밖이에요')).toBeTruthy()
    expect(within(screen.getByText('이 밖에 맞는 상병 1가지').closest('details')!).getByText('K28')).toBeTruthy()
    rerender(<SamClaims group={group} claims={claims} done={new Set()} onDone={vi.fn()} />)
    expect(screen.queryByRole('heading', { name: /있어야 할 상병/ })).toBeNull()
  })
})
