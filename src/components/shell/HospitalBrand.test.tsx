// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bitmapToPngUrl, readLogoBitmap } from '@/lib/forms/png'
import { loadLogo } from '@/lib/storage/clinicProfile'
import { CLINIC_LOGO_CHANGED } from '@/types/clinicProfile'
import { AppShell } from './AppShell'
import { HospitalBrand } from './HospitalBrand'

// 앱 왼쪽 위 이름 자리에 병원 로고 (spec header-logo REQ-12601, 시안 docs/mockups/header-logo).
// 로고 읽기(loadLogo)와 canvas가 드는 두 함수(readLogoBitmap · bitmapToPngUrl)는 가짜, 여백 자르기(fitLogo)는 진짜다. 이름 · 그림은 지어낸 값이다

vi.setConfig({ testTimeout: 60_000 })

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signOut: vi.fn() } }) }))
vi.mock('@/lib/storage/clinicProfile', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/clinicProfile')>()), loadLogo: vi.fn() }))
vi.mock('@/lib/forms/png', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/forms/png')>()), readLogoBitmap: vi.fn(), bitmapToPngUrl: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard', useRouter: () => ({ replace: vi.fn() }) }))

const NAME = '가나 정형외과의원'
const RAW = 'data:image/png;base64,UkFX'
const CUT = 'data:image/png;base64,Q1VU'

// 흰 바탕 margin점 안에 검은 네모 width × height
function picture(width: number, height: number, margin = 0) {
  const w = width + margin * 2
  const h = height + margin * 2
  const data = new Uint8ClampedArray(w * h * 4).fill(255)
  for (let y = margin; y < margin + height; y++) for (let x = margin; x < margin + width; x++) data.set([0, 0, 0, 255], (y * w + x) * 4)
  return { data, width: w, height: h }
}

const brand = (logo = true) => (
  <HospitalBrand name={NAME} logo={logo}>
    <svg data-testid="mark" />
  </HospitalBrand>
)
const picked = () => document.querySelector('img')
// 지금 모습: 기본 그림 + 이름 글자, 로고 그림 없음
const expectName = () => {
  expect(screen.getByTestId('mark')).toBeTruthy()
  expect(screen.getByText(NAME)).toBeTruthy()
  expect(picked()).toBeNull()
}
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))))

beforeEach(() => {
  vi.mocked(loadLogo).mockReset().mockResolvedValue(RAW)
  vi.mocked(readLogoBitmap).mockReset().mockResolvedValue(picture(100, 20))
  vi.mocked(bitmapToPngUrl).mockReset().mockReturnValue(CUT)
})
afterEach(cleanup)

describe('AC-12601.1 긴 로고', () => {
  it('AC-12601.1: 로고를 읽으면 다듬은 로고 그림 하나만 보인다 — 대체 글은 병원 이름, 높이 32px · 너비 240px 안에서 비율 그대로', async () => {
    render(brand())
    const img = await screen.findByRole('img', { name: NAME })
    expect(img.getAttribute('src')).toBe(CUT)
    expect(img.className.split(' ')).toEqual(expect.arrayContaining(['h-auto', 'w-auto', 'max-h-8', 'max-w-60']))
    expect(screen.queryByTestId('mark')).toBeNull()
    expect(screen.queryByText(NAME)).toBeNull()
    expect(readLogoBitmap).toHaveBeenCalledExactlyOnceWith(RAW)
  })

  it('AC-12601.1: 긴지는 여백을 뺀 그림으로 본다(여백까지 넣으면 네모난 로고) — 너비가 높이의 2.5배면 긴 로고다', async () => {
    vi.mocked(readLogoBitmap).mockResolvedValue(picture(50, 20, 40))
    render(brand())
    expect(await screen.findByRole('img', { name: NAME })).toBeTruthy()
    expect(bitmapToPngUrl).toHaveBeenCalledWith(expect.objectContaining({ width: 50, height: 20 }))
  })

  it('AC-12601.1: 다듬은 그림을 못 만들면 올린 로고를 그대로 보인다', async () => {
    vi.mocked(bitmapToPngUrl).mockReturnValue(null)
    render(brand())
    expect((await screen.findByRole('img', { name: NAME })).getAttribute('src')).toBe(RAW)
  })

  it('AC-12601.1: 앱 틀 위쪽 띠 왼쪽이 로고가 된다', async () => {
    render(
      <AppShell hospitalName={NAME} email="a@example.com" isAdmin={false}>
        <p>본문</p>
      </AppShell>,
    )
    const img = await screen.findByRole('img', { name: NAME })
    expect(screen.getByRole('banner').contains(img)).toBe(true)
    expect(screen.getByRole('banner').textContent).not.toContain(NAME)
  })
})

describe('AC-12601.2 길지 않은 로고', () => {
  it.each([
    ['네모', 20, 20],
    ['2.5배에 조금 못 미침', 49, 20],
  ])('AC-12601.2: %s 로고는 옆에 병원 이름 글자가 함께 보이고 그림은 읽히지 않는다(대체 글 빈칸)', async (_title, width, height) => {
    vi.mocked(readLogoBitmap).mockResolvedValue(picture(width, height))
    render(brand())
    await waitFor(() => expect(picked()).not.toBeNull())
    expect(picked()!.getAttribute('alt')).toBe('')
    // 로고는 로고 판(ui-mockb AC-17202.2 LogoPlate) 안이고, 이름 글자는 그 판 바로 다음이다
    expect(picked()!.parentElement!.nextElementSibling!.textContent).toBe(NAME)
    expect(screen.getByText(NAME).className).toBe('min-w-20 truncate text-subtitle font-semibold text-ink max-md:text-body')
    expect(screen.queryByTestId('mark')).toBeNull()
    // 자리가 좁으면 이름이 줄고 로고는 그대로다
    expect(picked()!.className.split(' ')).toContain('shrink-0')
  })
})

describe('AC-12601.3 로고가 없거나 못 읽음', () => {
  it('AC-12601.3: 서버가 그린 첫 모습과 읽는 중에는 지금처럼 기본 그림과 이름이다', async () => {
    vi.mocked(loadLogo).mockReturnValue(new Promise(() => {}))
    expect(renderToStaticMarkup(brand())).toBe(`<svg data-testid="mark"></svg><span class="min-w-20 truncate text-subtitle font-semibold text-ink max-md:text-body">${NAME}</span>`)
    render(brand())
    await settle()
    expectName()
  })

  it.each([
    ['로고 없음 · 받기 실패(null)', () => vi.mocked(loadLogo).mockResolvedValue(null)],
    ['읽기가 던짐', () => vi.mocked(loadLogo).mockRejectedValue(new Error('E'))],
    ['그림을 못 풂', () => vi.mocked(readLogoBitmap).mockResolvedValue(null)],
    ['모두 흰색이라 남는 점이 없음', () => vi.mocked(readLogoBitmap).mockResolvedValue({ data: new Uint8ClampedArray(60 * 20 * 4).fill(255), width: 60, height: 20 })],
    ['그림 풀기가 던짐', () => vi.mocked(readLogoBitmap).mockRejectedValue(new Error('E'))],
  ])('AC-12601.3: %s이면 기본 그림과 이름 그대로이고 오류 글이 없다', async (_title, arrange) => {
    arrange()
    render(brand())
    await settle()
    expectName()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.body.textContent).toBe(NAME)
  })
})

// 빛결 나이트(ui-glow REQ-17107 AC-17107.6)는 로고를 밝은 울타리 판(data-paper) 안에 두었다. 시안 B(ui-mockb REQ-17202 AC-17202.2 · AC-17202.3, design.md §4)는
// 흰 종이 판을 없애고, 어두운 로고(logoTone dark)만 어두운 작은 판(LogoPlate DARK_PLATE: bg-raised · 1px line · 모서리 control · 안쪽 6px 4px) 위에 둔다.
// 아래 시험의 검은 로고는 어두운 로고다. 판 자리(띠 안 · 로고 하나 · 줄어듦 · 이름 글자)는 그대로 본다
describe('AC-17107.6 · AC-17202.2 로고는 판 안', () => {
  const plate = () => picked()!.parentElement as HTMLElement
  const PLATE = ['inline-flex', 'rounded-control', 'border', 'border-line', 'bg-raised', 'px-1.5', 'py-1']

  it('AC-17107.6·AC-17202.2: 흰 바탕을 지운 짙은 로고(투명 바탕 위 검정)는 흰 종이 판(data-paper) 없이 어두운 작은 판(rounded-control px-1.5 py-1 · bg-raised · 1px line) 안에 있고, 앱 틀 위쪽 띠 안이다', async () => {
    // 투명 바탕(알파 0) 위 검은 네모 — 흰 바탕을 지운 로고
    const data = new Uint8ClampedArray(120 * 20 * 4)
    for (let y = 0; y < 20; y++) for (let x = 10; x < 110; x++) data.set([17, 24, 39, 255], (y * 120 + x) * 4)
    vi.mocked(readLogoBitmap).mockResolvedValue({ data, width: 120, height: 20 })
    render(
      <AppShell hospitalName={NAME} email="a@example.com" isAdmin={false}>
        <p>본문</p>
      </AppShell>,
    )
    const img = await screen.findByRole('img', { name: NAME })
    expect(plate().tagName).toBe('SPAN')
    expect(plate().getAttribute('data-logo-plate')).toBe('dark')
    expect(plate().hasAttribute('data-paper')).toBe(false)
    expect(plate().className.split(' ')).toEqual(expect.arrayContaining(PLATE))
    expect(plate().children).toHaveLength(1)
    expect(screen.getByRole('banner').contains(plate())).toBe(true)
    // 앱 틀 위쪽 띠에는 밝은 울타리가 없고, 로고 판은 하나뿐이다
    expect(screen.getByRole('banner').querySelectorAll('[data-paper]')).toHaveLength(0)
    expect(screen.getByRole('banner').querySelectorAll('[data-logo-plate]')).toHaveLength(1)
    expect(img.className.split(' ')).toEqual(expect.arrayContaining(['h-auto', 'w-auto', 'max-h-8', 'max-w-60', 'min-w-0']))
  })

  it('AC-17107.6·AC-17202.2: 가로로 긴 로고는 판 안 로고 하나만 보이고(이름 글자 없음, 대체 글은 병원 이름) 판이 띠에서 줄어들 수 있다', async () => {
    render(brand())
    const img = await screen.findByRole('img', { name: NAME })
    expect(img.parentElement).toBe(plate())
    expect(plate().getAttribute('data-logo-plate')).toBe('dark')
    expect(plate().hasAttribute('data-paper')).toBe(false)
    expect(plate().className.split(' ')).toEqual(expect.arrayContaining([...PLATE, 'min-w-0']))
    expect(plate().nextElementSibling).toBeNull()
    expect(screen.queryByText(NAME)).toBeNull()
  })

  it('AC-17107.6·AC-17202.2: 길지 않은 로고는 판이 줄지 않고(shrink-0) 그 옆에 지금처럼 이름 글자가 있다', async () => {
    vi.mocked(readLogoBitmap).mockResolvedValue(picture(20, 20))
    render(brand())
    await waitFor(() => expect(picked()).not.toBeNull())
    expect(plate().getAttribute('data-logo-plate')).toBe('dark')
    expect(plate().hasAttribute('data-paper')).toBe(false)
    expect(plate().className.split(' ')).toEqual(expect.arrayContaining([...PLATE, 'shrink-0']))
    expect(plate().nextElementSibling!.className).toBe('min-w-20 truncate text-subtitle font-semibold text-ink max-md:text-body')
  })

  it('AC-17107.6·AC-17202.2: 로고가 없거나 다 지워진 로고면 판이 없고 지금처럼 기본 그림과 이름 글자다', async () => {
    for (const arrange of [
      () => vi.mocked(loadLogo).mockResolvedValue(null),
      () => vi.mocked(readLogoBitmap).mockResolvedValue({ data: new Uint8ClampedArray(60 * 20 * 4).fill(255), width: 60, height: 20 }),
    ]) {
      arrange()
      const { container } = render(brand())
      await settle()
      expectName()
      expect(container.querySelector('[data-paper]')).toBeNull()
      expect(container.querySelector('[data-logo-plate]')).toBeNull()
      cleanup()
    }
  })
})

describe('AC-12601.4 다른 의원 보는 중', () => {
  it('AC-12601.4: 앱 틀이 보는 중이면 로고를 읽지 않고 기본 그림과 보는 의원 이름이다', async () => {
    render(
      <AppShell hospitalName={NAME} email="a@example.com" isAdmin viewing={{ hospitalId: '22222222-2222-4222-8222-222222222222', name: '다라 정형외과의원' }}>
        <p>본문</p>
      </AppShell>,
    )
    await settle()
    expect(loadLogo).not.toHaveBeenCalled()
    expect(picked()).toBeNull()
    expect(screen.getByRole('banner').textContent).toContain('다라 정형외과의원')
  })

  it('AC-12601.4: 로고가 보이다가 보는 중이 되면 이름으로 돌아가고, 알림이 와도 읽지 않는다', async () => {
    const { rerender } = render(brand())
    await screen.findByRole('img', { name: NAME })
    rerender(brand(false))
    expectName()
    act(() => void window.dispatchEvent(new Event(CLINIC_LOGO_CHANGED)))
    await settle()
    expect(loadLogo).toHaveBeenCalledTimes(1)
  })
})

describe('AC-12601.5 로고가 바뀌면', () => {
  it('AC-12601.5: 알림이 오면 다시 읽어 새 로고로, 뺐으면 기본 그림과 이름으로 바뀐다. 다시 읽는 동안은 앞 로고가 남는다', async () => {
    render(brand())
    await screen.findByRole('img', { name: NAME })
    vi.mocked(bitmapToPngUrl).mockReturnValue(`${CUT}2`)
    act(() => void window.dispatchEvent(new Event(CLINIC_LOGO_CHANGED)))
    expect(picked()!.getAttribute('src')).toBe(CUT)
    await waitFor(() => expect(picked()!.getAttribute('src')).toBe(`${CUT}2`))
    vi.mocked(loadLogo).mockResolvedValue(null)
    act(() => void window.dispatchEvent(new Event(CLINIC_LOGO_CHANGED)))
    await waitFor(expectName)
  })

  it('AC-12601.5: 늦게 온 앞 읽기는 버린다', async () => {
    let late: (url: string | null) => void = () => {}
    vi.mocked(loadLogo).mockReturnValueOnce(new Promise((done) => (late = done)))
    render(brand())
    vi.mocked(loadLogo).mockResolvedValue(null)
    act(() => void window.dispatchEvent(new Event(CLINIC_LOGO_CHANGED)))
    await settle()
    late(RAW)
    await settle()
    expectName()
  })
})
