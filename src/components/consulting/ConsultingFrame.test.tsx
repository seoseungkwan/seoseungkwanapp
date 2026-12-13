// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { makeSeries } from '@/lib/consulting/fixtures'
import type { Clinic } from '@/types/consulting'
import { ConsultingFrame } from './ConsultingFrame'
import { ClinicPicker } from './parts/pickers'
import { useConsulting } from './provider'
import { fakeStore, makeTask, NO_NOTES } from './testStore'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

// 틀이 자료 · 고른 의원 · 고른 기간을 쥔다(spec consulting REQ-13209 AC-13209.1)

const { pathname } = vi.hoisted(() => ({ pathname: vi.fn(() => '/consulting') }))
vi.mock('next/navigation', () => ({ usePathname: pathname }))

const TODAY = '2026-12-13'
const CLINICS: Clinic[] = [
  { id: 'a', name: '가나정형외과', own: true, region: '부산' },
  { id: 'b', name: '다라통증의학과', own: false, region: '경남' },
]
const task = makeTask({ status: 'doing', due: '2026-12-01' })
const store = () =>
  fakeStore({ clinics: CLINICS, today: TODAY, series: (id, from) => makeSeries({ id, from, to: addDays(TODAY, -1), day: () => ({ visits: 100, fresh: 10, revenue: 5_000_000 }) }), notes: { ...NO_NOTES, tasks: [task] } })
const Page = () => <p data-testid="picked">{useConsulting().picked?.name}</p>

afterEach(cleanup)

describe('컨설팅 틀(ConsultingFrame)', () => {
  it('AC-13209.1: 의원을 고르고 다른 메뉴로 가도 고른 의원이 남는다', async () => {
    const one = store()
    const ui = () => (
      <ConsultingFrame today={TODAY} store={one}>
        <ClinicPicker />
        <Page />
      </ConsultingFrame>
    )
    const { rerender } = render(ui())
    fireEvent.click(await screen.findByRole('button', { name: /가나정형외과/ }))
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: /다라통증의학과/ }))
    pathname.mockReturnValue('/consulting/analysis')
    rerender(ui())
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('병원 정밀분석')
    expect(screen.getByTestId('picked').textContent).toBe('다라통증의학과')
  })
  it('AC-13209.1: 기한이 지난 과제 수가 왼쪽 메뉴에 나온다', async () => {
    render(<ConsultingFrame today={TODAY} store={store()}><p>본문</p></ConsultingFrame>)
    await waitFor(() => expect(screen.getByRole('link', { name: /업무관리/ }).textContent).toContain('1건'))
  })
})
