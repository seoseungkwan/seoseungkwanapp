// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DemoContext } from '@/components/demo/useDemo'

// 체험판의 수납일지 첫 칸(specs/demo AC-14005.4). 실제 화면의 모습은 SunapTab.test.tsx가 본다
vi.mock('@/components/sunap/SunapScreen', () => ({ SunapScreen: () => <p>웹앱 수납일지 화면</p> }))
vi.mock('@/components/gsheet/view/SheetView', () => ({ SheetView: () => <p>구글 시트 화면</p> }))
vi.mock('@/components/claim/useBridge', () => ({
  useBridge: () => ({ state: 'no-helper', hello: null, helloError: null, call: vi.fn(), stream: vi.fn(), onProgress: vi.fn(), close: vi.fn(), retry: vi.fn() }),
}))
vi.mock('@/lib/storage/gsheet', () => ({
  loadGsheetSettings: async () => ({ settings: {}, secretTag: null }),
  listGsheetMonths: async () => [],
  listGsheetRuns: async () => [],
}))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/components/clinic/useClinicProfile', () => ({ useClinicProfile: () => ({ state: 'ready', name: '예시의원' }) }))

import { SunapTab } from './SunapTab'

afterEach(cleanup)
const picked = () => screen.getByRole('tab', { selected: true })

describe('수납일지 첫 칸', () => {
  it('AC-14005.4: 체험판이면 [웹앱 수납일지]로 열리고 [구글 시트]로 옮길 수 있다', async () => {
    render(
      <DemoContext.Provider value>
        <SunapTab initialToday="2026-12-14" />
      </DemoContext.Provider>,
    )
    expect(picked().textContent).toBe('웹앱 수납일지')
    expect(screen.getByText('웹앱 수납일지 화면')).toBeTruthy()
    await userEvent.click(screen.getByRole('tab', { name: '구글 시트' }))
    expect(await screen.findByText('구글 시트 화면')).toBeTruthy()
  })

  it('AC-14005.4: 실제 화면은 지금처럼 [구글 시트]로 열린다', async () => {
    render(<SunapTab initialToday="2026-12-14" />)
    expect(picked().textContent).toBe('구글 시트')
    expect(await screen.findByText('구글 시트 화면')).toBeTruthy()
  })
})
