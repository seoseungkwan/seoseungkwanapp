// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBridge } from '@/components/claim/useBridge'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { OFF_PULL, PullContext } from '@/components/uispull/PullContext'
import { OFF_LINK } from '@/components/uispull/UisDoorContext'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import { readContactCount } from '@/lib/storage/contactCounts'
import type { BridgeState } from '@/types/bridge'
import { CountsOnly } from './CountsOnly'
import { PatientsEntry } from './PatientsEntry'
import type { PatientsTool } from './tools'

// 폰 · 태블릿에서 여는 환자 탭(specs/phone-app REQ-19312). 도우미는 윈도우에만 깔려, 이 기기에서는 PC 연결 안내가 막다른 길이다.
// 폰 크롬은 도우미 허용을 '막힘'(not-allowed)이나 '묻기 전'(통로는 no-helper)으로 답한다. 통로 · Worker · 서버는 가짜다

vi.mock('@/components/claim/useBridge', () => ({ useBridge: vi.fn() }))
vi.mock('@/components/clinic/useClinicProfile', () => ({ useClinicProfile: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock('@/components/kakao/KakaoTool', () => ({ KakaoTool: () => <p>카톡알림</p>, KakaoToolOpening: () => null }))
vi.mock('@/lib/storage/contactCounts', () => ({ readContactCount: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({ from: () => ({ select: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
}))

const PHONE_TITLE = '폰 · 태블릿에서는 남은 건수만 볼 수 있어요'
const PC_TITLE = '이 PC에서는 남은 건수만 볼 수 있어요'
const CONNECT_TITLE = '비트 PC 연결이 먼저예요'

class FakeWorker {
  postMessage() {}
  terminate() {}
  addEventListener() {}
  removeEventListener() {}
}

const DEVICES = {
  '안드로이드 폰': ['Linux armv81', 5],
  '안드로이드 태블릿': ['Linux x86_64', 10],
  아이폰: ['iPhone', 5],
  '아이패드(맥으로 답함)': ['MacIntel', 5],
  '윈도우 PC': ['Win32', 0],
  '손가락 화면이 달린 윈도우 PC': ['Win32', 10],
  맥: ['MacIntel', 0],
} as const
type Device = keyof typeof DEVICES

function on(device: Device) {
  const [platform, points] = DEVICES[device]
  Object.defineProperty(navigator, 'platform', { value: platform, configurable: true })
  Object.defineProperty(navigator, 'maxTouchPoints', { value: points, configurable: true })
}

function withState(state: BridgeState, helloError: string | null = null) {
  vi.mocked(useBridge).mockReturnValue({
    state,
    hello: null,
    helloError,
    helperUpdateAvailable: false,
    call: vi.fn(),
    stream: vi.fn(),
    onProgress: vi.fn(),
    retry: vi.fn(),
  } as unknown as ReturnType<typeof useBridge>)
}

const clinicIs = (emr: 'bit' | 'uisarang', state: 'loading' | 'ready' | 'failed' = 'ready') =>
  vi.mocked(useClinicProfile).mockReturnValue({ state, profile: { ...defaultProfile(), emr }, name: '가나의원', reload: vi.fn() } as unknown as ReturnType<typeof useClinicProfile>)

const title = (name: string) => screen.queryByRole('heading', { level: 2, name })

beforeEach(() => {
  clinicIs('bit')
  vi.mocked(readContactCount).mockReset()
  vi.mocked(readContactCount).mockResolvedValue({ followup_left: 5, injection_left: 2, updated_at: '2026-11-03T23:42:00+00:00' })
  vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'platform')
  Reflect.deleteProperty(navigator, 'maxTouchPoints')
})

describe('비트 병원 (AC-19312.1 · AC-19312.2 · AC-19312.4)', () => {
  it.each<[Device, BridgeState]>([
    ['안드로이드 폰', 'not-allowed'],
    ['안드로이드 폰', 'no-helper'],
    ['안드로이드 폰', 'disconnected'],
    ['안드로이드 폰', 'update-helper'],
    ['안드로이드 폰', 'update-extension'],
    ['안드로이드 태블릿', 'not-allowed'],
    ['아이폰', 'no-helper'],
    ['아이패드(맥으로 답함)', 'no-helper'],
  ])('AC-19312.1: %s에서 %s로 끝나면 PC 연결 안내 대신 남은 건수가 보인다', async (device, state) => {
    on(device)
    withState(state)
    render(<PatientsEntry tool="followup" />)
    expect(await screen.findByText('5')).toBeTruthy()
    expect(title(PHONE_TITLE)).toBeTruthy()
    expect(title(CONNECT_TITLE)).toBeNull()
    expect(screen.queryByRole('link', { name: '비트 PC 연결' })).toBeNull()
  })

  it('AC-19312.1: 연결 중에 오류 번호로 끝나도 건수다', async () => {
    on('안드로이드 폰')
    withState('connecting', 'E-BRIDGE-BAD-REPLY')
    render(<PatientsEntry tool="recall" />)
    expect(await screen.findByText('5')).toBeTruthy()
    expect(title(CONNECT_TITLE)).toBeNull()
  })

  it.each(['있음', '없음', '실패'] as const)("AC-19312.2: 건수 %s — 폰에서는 '이 PC'라는 말이 없고 문자 문구 링크는 그대로다", async (kind) => {
    on('안드로이드 폰')
    if (kind === '없음') vi.mocked(readContactCount).mockResolvedValue(null)
    if (kind === '실패') vi.mocked(readContactCount).mockRejectedValue(new Error('읽기 실패'))
    const { container } = render(<CountsOnly />)
    await waitFor(() => expect(screen.queryByText('남은 건수를 불러오는 중이에요')).toBeNull())
    expect(title(PHONE_TITLE)).toBeTruthy()
    expect(container.textContent).not.toContain('이 PC')
    expect(screen.getByRole('link', { name: '문자 문구 열기' })).toBeTruthy()
  })

  it('AC-19312.2: 서버는 기기를 몰라 PC 글로 그리고, 폰에 붙은 뒤 어긋남 없이 폰 글로 바뀐다', async () => {
    on('안드로이드 폰')
    const box = document.body.appendChild(document.createElement('div'))
    box.innerHTML = renderToString(<CountsOnly />)
    expect(box.textContent).toContain(PC_TITLE)
    const mismatch = vi.fn()
    let root: Root | undefined
    await act(async () => {
      root = hydrateRoot(box, <CountsOnly />, { onRecoverableError: mismatch })
    })
    expect(box.textContent).toContain(PHONE_TITLE)
    expect(box.textContent).not.toContain('이 PC')
    expect(mismatch).not.toHaveBeenCalled()
    act(() => root?.unmount())
    box.remove()
  })

  it('AC-19312.1: 병원 정보를 읽는 동안에는 건수를 읽지 않고 기다린다 — 의사랑 병원에 비트 건수나 "자료 없음"이 먼저 비치지 않게', async () => {
    on('안드로이드 폰')
    withState('not-allowed')
    clinicIs('bit', 'loading')
    const { rerender } = render(<PatientsEntry tool="followup" />)
    expect(screen.getByText('비트 PC 연결을 확인하는 중이에요')).toBeTruthy()
    expect(title(CONNECT_TITLE)).toBeNull()
    expect(readContactCount).not.toHaveBeenCalled()
    clinicIs('uisarang')
    rerender(<PatientsEntry tool="followup" />)
    expect(await screen.findByText(/의사랑 PC에서만 보여요/)).toBeTruthy()
    expect(readContactCount).not.toHaveBeenCalled()
  })

  it('AC-19312.1: 병원 정보를 못 읽었으면 기다리지 않고 건수를 보인다', async () => {
    on('안드로이드 폰')
    withState('not-allowed')
    clinicIs('bit', 'failed')
    render(<PatientsEntry tool="followup" />)
    expect(await screen.findByText('5')).toBeTruthy()
    expect(title(PHONE_TITLE)).toBeTruthy()
  })

  it.each<PatientsTool>(['messages', 'kakao'])('AC-19312.1: 폰에서 %s 도구는 지금 그대로다 — 건수로 바뀌지 않는다', (tool) => {
    on('안드로이드 폰')
    withState('not-allowed')
    render(<PatientsEntry tool={tool} />)
    expect(title(PHONE_TITLE)).toBeNull()
    expect(title(CONNECT_TITLE)).toBeNull()
    expect(readContactCount).not.toHaveBeenCalled()
  })

  it('AC-19312.4: 컴퓨터는 병원 정보를 기다리지 않고 지금처럼 바로 연결 안내다', () => {
    on('윈도우 PC')
    withState('no-helper')
    clinicIs('bit', 'loading')
    render(<PatientsEntry tool="followup" />)
    expect(title(CONNECT_TITLE)).toBeTruthy()
  })

  it.each<Device>(['윈도우 PC', '손가락 화면이 달린 윈도우 PC', '맥'])('AC-19312.4: %s는 지금 그대로 — 도우미가 없으면 연결 안내, 확장이 없으면 이 PC 글', async (device) => {
    on(device)
    for (const state of ['no-helper', 'not-allowed', 'update-helper', 'disconnected'] as const) {
      withState(state)
      render(<PatientsEntry tool="followup" />)
      expect(title(CONNECT_TITLE)).toBeTruthy()
      expect(screen.getByRole('link', { name: '비트 PC 연결' }).getAttribute('href')).toBe('/claim/setup')
      cleanup()
    }
    withState('no-extension')
    render(<PatientsEntry tool="followup" />)
    expect(await screen.findByText('5')).toBeTruthy()
    expect(title(PC_TITLE)).toBeTruthy()
  })
})

describe('의사랑 병원 (AC-19312.3 · AC-19312.4)', () => {
  const show = () =>
    render(
      <PullContext.Provider value={{ ...OFF_PULL, on: true, link: { ...OFF_LINK, state: 'no-helper', canAsk: true } }}>
        <PatientsEntry tool="followup" />
      </PullContext.Provider>,
    )

  it('AC-19312.3: 폰에는 도우미를 깔라는 말과 [의사랑 도우미와 잇기]가 없다', async () => {
    clinicIs('uisarang')
    on('안드로이드 폰')
    const { container } = show()
    expect(await screen.findByText(/의사랑 PC에서만 보여요/)).toBeTruthy()
    expect(container.textContent).toContain('서버에는 없어요.')
    expect(container.textContent).not.toContain('이 PC')
    expect(screen.queryByRole('button', { name: '의사랑 도우미와 잇기' })).toBeNull()
  })

  it('AC-19312.4: 윈도우 PC에는 둘 다 지금 그대로 있다', async () => {
    clinicIs('uisarang')
    on('윈도우 PC')
    const { container } = show()
    expect(await screen.findByText(/의사랑 PC에서만 보여요/)).toBeTruthy()
    expect(container.textContent).toContain('이 PC가 의사랑 PC라면 대시보드에서 의사랑 도우미를 한 번만 깔아 주세요.')
    expect(screen.getByRole('button', { name: '의사랑 도우미와 잇기' })).toBeTruthy()
  })
})
