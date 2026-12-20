// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LoginPage from '@/app/login/page'
import { ds } from '@/components/ui/classes'
import { errorInfo } from '@/lib/errors'
import { isBorderBox, nestedBoxes } from '@/testing/boxes'
import { AuthFrame } from './AuthFrame'
import { LoginAside } from './LoginAside'
import { LoginCard } from './LoginCard'

// 실제 Supabase에 붙지 않는다. 로그인 요청이 어떤 값으로 나가는지만 본다
const { signInWithOAuth } = vi.hoisted(() => ({ signInWithOAuth: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signInWithOAuth } }) }))

const KAKAO =
  'Mozilla/5.0 (Linux; Android 13; SM-S918N Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36;KAKAOTALK 2410420'
const GOOGLE = { name: '구글로 시작하기' }
const GOOGLE_AGAIN = { name: '다시 구글로 시작하기' }
const IN_APP_TITLE = '크롬·엣지에서 열어 주세요'
// 문구는 ui-90 시안 docs/mockups/ui-90/entry/screens.mjs loginForm·loginPC 글자 그대로(AC-419.2)
const PRIVACY = '환자 개인정보는 병원 PC 밖으로 나가지 않아요'
const PRIVACY_MORE = '환자 파일은 이 브라우저 안에서만 읽고, 서버에는 집계 숫자만 저장해요.'
const LEAD = '구글 계정으로 로그인해요. 처음이면 가입 신청으로 이어져요.'
const NOTE = '처음 가입하면 관리자가 승인한 뒤부터 쓸 수 있어요.'
const INTRO = '로그인하면 청구 사전점검과 우리 의원의 오늘 숫자를 한곳에서 이어서 봐요.'
const GOING = '구글로 넘어가는 중…'
// 체험판 단추(specs/demo AC-14001.1, 승인 시안 docs/mockups/demo/login-1440.png)
const DEMO = '로그인 없이 체험해 보기'
const DEMO_NOTE = '지어낸 자료로 모든 화면을 눌러 볼 수 있어요. 설치도 필요 없어요.'
const CHIPS = ['환자 통계', 'AI 리포트', '급여·인센티브', '일일마감·보고']
// 시안 parts.mjs의 방패 아이콘(Icon shield) 첫 path
const SHIELD_D = 'M8 1.75 3 3.6v3.9c0 3 2.1 5.5 5 6.75 2.9-1.25 5-3.75 5-6.75V3.6L8 1.75z'

const googleButton = (name = GOOGLE) => screen.getByRole<HTMLButtonElement>('button', name)
const loginSection = () => screen.getByRole('region', { name: '로그인' })
// a가 문서에서 b보다 앞에 있다
const isBefore = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

const tokens = (classes: string) => classes.split(/\s+/).filter(Boolean)
const classesOf = (el: Element) => tokens(el.getAttribute('class') ?? '')
// 요소가 그 묶음(ds.*)의 클래스를 모두 가진다
const hasAll = (el: Element, classes: string) => expect(classesOf(el)).toEqual(expect.arrayContaining(tokens(classes)))
const expectClasses = (el: Element | null | undefined, ...wanted: string[]) =>
  expect(el ? classesOf(el) : []).toEqual(expect.arrayContaining(wanted))
// 테두리·바탕 클래스(border·border-t·bg-* …, 화면 폭 접두사 포함)
const frameClasses = (el: Element) => classesOf(el).filter((c) => /^(?:[\w-]+:)?(?:border(?:-|$)|bg-)/.test(c))
const ARBITRARY_COLOR = /\[#|rgba?\(|hsla?\(|color-mix\(/
const noArbitraryColor = () => {
  for (const el of document.querySelectorAll('[class]')) expect(el.getAttribute('class') ?? '').not.toMatch(ARBITRARY_COLOR)
}

beforeEach(() => {
  signInWithOAuth.mockReset()
  signInWithOAuth.mockResolvedValue({ data: { provider: 'google', url: 'https://accounts.google.com/x' }, error: null })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('LoginCard: 목업 로그인(Main.dc.html)', () => {
  it('AC-003.1·AC-419.2: 로그인 카드 — 제목 "로그인" · 설명 · [구글로 시작하기] · 개인정보 안내, 카드 밖 아래에 승인 안내', () => {
    render(<LoginCard failed={false} />)
    const section = loginSection()
    const title = within(section).getByRole('heading', { level: 1 })
    const lead = within(section).getByText(LEAD)
    const button = within(section).getByRole('button', GOOGLE)
    const privacy = within(section).getByText(PRIVACY)
    const privacyMore = within(section).getByText(PRIVACY_MORE)
    const note = within(section).getByText(NOTE)
    const order = [title, lead, button, privacy, privacyMore, note]
    for (let i = 1; i < order.length; i++) expect(isBefore(order[i - 1], order[i])).toBe(true)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText(IN_APP_TITLE)).toBeNull()
  })

  it('AC-003.1: 구글 단추의 이름은 글자뿐(구글 로고는 읽지 않는다)', () => {
    render(<LoginCard failed={false} />)
    const button = googleButton()
    expect(button.getAttribute('type')).toBe('button')
    expect(button.querySelector('svg')?.closest('[aria-hidden="true"]')).not.toBeNull()
  })

  it('AC-214.1·AC-419.2: 상자(카드) 없이 이 순서 — h1 "로그인" → 설명 → [구글로 시작하기] → 안내 줄(방패·두 문장) → 승인 안내, 모두 <section aria-label="로그인"> 하나 안(테두리·바탕 없음)', () => {
    const { container } = render(<LoginCard failed={false} />)
    const section = loginSection()
    expect(section.tagName).toBe('SECTION')
    expect(container.querySelectorAll('section')).toHaveLength(1)
    expect(frameClasses(section)).toEqual([])
    const title = within(section).getByRole('heading', { level: 1 })
    expect(section.getAttribute('aria-label')).toBe('로그인') // login-report: 제목 글이 폭마다 달라 구역 이름은 따로 준다
    expect(container.querySelectorAll('h1, h2, h3')).toHaveLength(1)
    const lead = within(section).getByText(LEAD)
    expect(lead.tagName).toBe('P')
    const button = within(section).getByRole('button', GOOGLE)
    const shield = section.querySelector(`path[d="${SHIELD_D}"]`)?.closest('svg') as Element
    expect(shield).not.toBeNull()
    const order = [title, lead, button, shield, within(section).getByText(PRIVACY), within(section).getByText(PRIVACY_MORE), within(section).getByText(NOTE)]
    for (let i = 1; i < order.length; i++) expect(isBefore(order[i - 1], order[i]), String(i)).toBe(true)
    // 카드 상자가 없다: 그린 폼 안에 네 변 테두리 상자가 하나도 없다
    expect([container, ...container.querySelectorAll('*')].filter(isBorderBox).map((el) => el.outerHTML.slice(0, 80))).toEqual([])
  })

  it('AC-214.1: "SIGN IN"·기능 칩 4개·두 줄 소개 제목·옛 소개 문장이 없다, 임의 색 없음', () => {
    render(<LoginCard failed={false} />)
    expect(screen.queryByText('SIGN IN')).toBeNull()
    for (const chip of CHIPS) expect(screen.queryByText(chip), chip).toBeNull()
    expect(document.body.textContent).not.toContain('통증 의원 관리자를 위한')
    expect(document.body.textContent).not.toContain(INTRO)
    expect(document.querySelector('br')).toBeNull()
    noArbitraryColor()
  })

  it('AC-214.1·AC-419.2: 글자 — h1은 heading-m → heading(768px 이상) 600 ink, 설명은 ink-2(위 8px), 승인 안내는 small(13px) muted(위 16px)', () => {
    render(<LoginCard failed={false} />)
    expectClasses(screen.getByRole('heading', { level: 1 }), 'text-heading-m', 'md:text-heading', 'font-semibold', 'text-ink')
    expectClasses(screen.getByText(LEAD), 'text-ink-2', 'mt-2')
    expectClasses(screen.getByText(NOTE), 'text-small', 'text-muted', 'mt-4')
    expect(classesOf(screen.getByText(NOTE))).not.toContain('text-caption')
  })

  it.each([
    ['처음', false, GOOGLE],
    ['다시 시작(failed)', true, GOOGLE_AGAIN],
  ] as const)('AC-214.1: %s — 구글 단추는 ds.button.googleLarge 전체 폭(위 24px)이고 안에 GoogleMark 18(aria-hidden, 흰 사각형 없이) + 글자', (_name, failed, name) => {
    render(<LoginCard failed={failed} />)
    const button = googleButton(name)
    hasAll(button, ds.button.googleLarge)
    expectClasses(button, 'w-full', 'mt-6')
    const [mark, label] = Array.from(button.children)
    // 구글 G는 단추 바로 안(감싸는 흰 사각형 없음)
    expect(mark?.tagName.toLowerCase()).toBe('svg')
    expect(mark?.getAttribute('viewBox')).toBe('0 0 48 48')
    expect(mark?.getAttribute('width')).toBe('18')
    expect(mark?.getAttribute('height')).toBe('18')
    expect(mark?.getAttribute('aria-hidden')).toBe('true')
    expect(label?.textContent).toBe(name.name)
    expect(button.children).toHaveLength(2)
    expect(button.querySelector('.bg-surface')).toBeNull()
  })

  it('AC-214.1·AC-419.2: 안내 줄 — 위 24px·위 1px line, 방패 16px(muted) + "환자 개인정보…"(small 600) + "환자 파일은…"(small muted)', () => {
    render(<LoginCard failed={false} />)
    const privacy = screen.getByText(PRIVACY)
    expectClasses(privacy, 'text-small', 'font-semibold')
    expectClasses(screen.getByText(PRIVACY_MORE), 'text-small', 'text-muted')
    const row = privacy.closest('.border-t') as HTMLElement
    expect(row).not.toBeNull()
    expectClasses(row, 'mt-6', 'border-t', 'border-line', 'pt-6')
    const shield = row.querySelector('svg') as Element
    expect(shield.querySelector(`path[d="${SHIELD_D}"]`)).not.toBeNull()
    expect(shield.getAttribute('width')).toBe('16')
    expect(shield.getAttribute('aria-hidden')).toBe('true')
    expectClasses(shield, 'text-muted')
    expect(row.contains(screen.getByText(PRIVACY_MORE))).toBe(true)
  })
})

// 상자 겹침(AC-204.7): 세 상태 모두 상자 안에 상자가 없다
describe('AC-204.7: 로그인 폼 — 상자 안 상자 없음', () => {
  it('AC-204.7: 일반 상태', () => {
    const { container } = render(<LoginCard failed={false} />)
    expect(screen.getByRole('button', GOOGLE)).toBeTruthy()
    expect(nestedBoxes(container)).toEqual([])
  })

  it('AC-204.7: 앱 안 브라우저 상태(안내 상자 + 읽기 전용 주소 칸)', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(KAKAO)
    const { container } = render(<LoginCard failed={false} />)
    expect(screen.getByText(IN_APP_TITLE)).toBeTruthy()
    expect(nestedBoxes(container)).toEqual([])
  })

  it('AC-204.7: failed 상태(오류 카드 + [다시 구글로 시작하기])', () => {
    const { container } = render(<LoginCard failed />)
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(nestedBoxes(container)).toEqual([])
  })
})

// PC 왼쪽 (login-report REQ-13101). jsdom은 CSS를 풀지 않는다 → 폭마다 보이는 글은 lg:hidden(좁은 화면만)·max-lg:hidden(PC만)으로 가른다
describe('AC-13101: PC 왼쪽 글과 단추 (login-report)', () => {
  const PC_LEAD = '환자 수와 재방문 흐름을 원장님께 한 장으로 보고하세요. 확인한 청구메모는 차트에 바로 입력할 수 있어요.'
  const PC_NOTE = '처음 가입하면 관리자 승인 후 이용할 수 있어요.'
  // 그 폭에서 보이는 글 차례(숨은 묶음은 뺀다)
  const shown = (hiddenClass: string) => {
    const copy = loginSection().cloneNode(true) as HTMLElement
    for (const el of copy.querySelectorAll('*')) if (classesOf(el).includes(hiddenClass)) el.remove()
    return [...copy.querySelectorAll('h1, p, button')].map((el) => el.textContent?.trim())
  }

  it('AC-13101.1·AC-17116.1: PC — 제목 두 줄 → 설명 → [구글로 시작하기] → 승인 안내(단추 바로 아래) → 체험 단추 · 안내(demo AC-14001.1) → 개인정보 안내 두 줄', () => {
    render(<LoginCard failed={false} />)
    expect(shown('lg:hidden')).toEqual(['오늘의 마감과 내일의 예약까지.', PC_LEAD, '구글로 시작하기', PC_NOTE, DEMO, DEMO_NOTE, PRIVACY, PRIVACY_MORE])
    // 둘째 줄은 Accent 안의 글자까지 합쳐서 본다.
    const lines = [...loginSection().querySelectorAll('h1 [data-reveal]')]
    expect(lines.map((line) => line.textContent)).toEqual(['오늘의 마감과', '내일의 예약까지.'])
    for (const line of lines) expectClasses(line, 'block', 'overflow-clip')
  })

  it('AC-13101.4: 1024px 미만 — 제목·설명·단추·개인정보 안내·승인 안내가 지금 글·차례 그대로다(구글 단추 뒤에 체험 단추 · 안내만 더함, demo AC-14001.1)', () => {
    render(<LoginCard failed={false} />)
    expect(shown('max-lg:hidden')).toEqual(['로그인', LEAD, '구글로 시작하기', DEMO, DEMO_NOTE, PRIVACY, PRIVACY_MORE, NOTE])
  })

  it('AC-13101.1·AC-13101.5: PC에서도 오류 카드는 설명과 단추 사이다', () => {
    render(<LoginCard failed />)
    const alert = screen.getByRole('alert')
    const lead = [...loginSection().querySelectorAll('p')].find((p) => p.textContent === PC_LEAD)!
    expect(isBefore(lead, alert)).toBe(true)
    expect(isBefore(alert, googleButton(GOOGLE_AGAIN))).toBe(true)
    expect(isBefore(googleButton(GOOGLE_AGAIN), screen.getByText(PC_NOTE))).toBe(true)
  })

  it('AC-13101.2: PC 단추는 accent 바탕·흰 글자·48px·16px이고 구글 G는 흰 칸 안, 제목은 display 600이다. 앞말 없는(좁은 화면) 모양은 googleLarge 그대로다', () => {
    render(<LoginCard failed={false} />)
    const button = googleButton()
    hasAll(button, ds.button.googleLarge)
    expectClasses(button, 'lg:h-12', 'lg:bg-accent', 'lg:text-surface', 'lg:text-lead', 'lg:border-transparent')
    expectClasses(button.querySelector('svg'), 'lg:bg-surface', 'lg:rounded-control', 'lg:size-7', 'lg:p-1')
    expectClasses(screen.getByRole('heading', { level: 1 }), 'lg:text-display', 'font-semibold', 'text-ink')
  })
})

it('AC-17116.2: 개인정보 Q 띠에 질문과 방패가 있고 본문은 기존 두 줄뿐이다', () => {
  render(<LoginCard failed={false} />)
  const bands = loginSection().querySelectorAll('[data-qband]')
  expect(bands).toHaveLength(1)
  const band = bands[0]
  expect(band.querySelector('strong')?.textContent).toBe('환자 정보는 안전한가요?')
  expect(band.querySelector('svg path[d="' + SHIELD_D + '"]')).not.toBeNull()
  const body = band.querySelector('.text-q-ink')
  expect([...band.querySelectorAll('.text-q-ink p')].map((line) => line.textContent)).toEqual([PRIVACY, PRIVACY_MORE])
  expect(body?.textContent).toBe(PRIVACY + PRIVACY_MORE)
  expect(band.textContent).toBe('Q환자 정보는 안전한가요?' + PRIVACY + PRIVACY_MORE)
})

describe('LoginCard: 구글 로그인 시작', () => {
  it('AC-003.1: 누르면 signInWithOAuth({ provider: google, redirectTo: <현재 origin>/auth/callback })', async () => {
    // 기본(localhost)이 아닌 origin → 주소를 박아 두었다면 틀린다
    vi.stubGlobal('location', { origin: 'https://example.test', href: 'https://example.test/login' })
    const user = userEvent.setup()
    render(<LoginCard failed={false} />)
    await user.click(googleButton())
    expect(signInWithOAuth).toHaveBeenCalledTimes(1)
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: 'https://example.test/auth/callback' },
    })
  })

  it('AC-003.1·AC-419.2: 구글로 넘어가는 동안 단추는 기다림(aria-busy, "구글로 넘어가는 중…")이고 다시 눌러도 두 번 보내지 않는다', async () => {
    signInWithOAuth.mockReturnValue(new Promise(() => {})) // 구글로 넘어가면 이 페이지는 끝난다
    const user = userEvent.setup()
    render(<LoginCard failed={false} />)
    const button = googleButton()
    await user.click(button)
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect(googleButton({ name: GOING })).toBe(button)
    expect(screen.queryByRole('button', GOOGLE)).toBeNull()
    // 막힘(disabled)이 아니다 — 기다림 모양(60%·progress)은 ds가 aria-busy로 준다
    expect(button.disabled).toBe(false)
    await user.click(button)
    await user.dblClick(button)
    expect(signInWithOAuth).toHaveBeenCalledTimes(1)
  })

  it('AC-419.2: 다시 그리기 전에 같은 틱에 두 번 눌러도 한 번만 부른다', () => {
    signInWithOAuth.mockReturnValue(new Promise(() => {}))
    render(<LoginCard failed={false} />)
    const button = googleButton()
    act(() => {
      button.click()
      button.click()
    })
    expect(signInWithOAuth).toHaveBeenCalledTimes(1)
  })

  it('AC-419.2: 기다리는 동안에도 모양은 ds.button.googleLarge 그대로이고 구글 G가 남는다(글자만 바뀐다)', async () => {
    signInWithOAuth.mockReturnValue(new Promise(() => {}))
    const user = userEvent.setup()
    render(<LoginCard failed />)
    await user.click(googleButton(GOOGLE_AGAIN))
    const button = googleButton({ name: GOING })
    hasAll(button, ds.button.googleLarge)
    expect(tokens(ds.button.googleLarge)).toEqual(expect.arrayContaining(['aria-busy:opacity-60', 'aria-busy:cursor-progress']))
    const [mark, label] = Array.from(button.children)
    expect(mark?.getAttribute('viewBox')).toBe('0 0 48 48')
    expect(label?.textContent).toBe(GOING)
  })

  it('AC-003.1·AC-419.2: 구글 화면에서 [뒤로]로 돌아오면(뒤로 가기 캐시, pageshow persisted) 기다림을 풀고 다시 누를 수 있다', async () => {
    signInWithOAuth.mockReturnValue(new Promise(() => {}))
    const user = userEvent.setup()
    render(<LoginCard failed={false} />)
    await user.click(googleButton())
    expect(googleButton({ name: GOING }).getAttribute('aria-busy')).toBe('true')
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })
    expect(googleButton().disabled).toBe(false)
    expect(googleButton().getAttribute('aria-busy')).toBeNull()
    await user.click(googleButton())
    expect(signInWithOAuth).toHaveBeenCalledTimes(2)
  })

  it('AC-003.1: 화면이 사라지면 pageshow 듣기를 멈춘다', () => {
    const remove = vi.spyOn(window, 'removeEventListener')
    const { unmount } = render(<LoginCard failed={false} />)
    unmount()
    expect(remove.mock.calls.some(([type]) => type === 'pageshow')).toBe(true)
  })

  it.each([
    [
      '오류를 돌려주면',
      () =>
        signInWithOAuth.mockResolvedValue({
          data: { provider: 'google', url: null },
          error: new Error('provider is not enabled'),
        }),
    ],
    ['던지면', () => signInWithOAuth.mockRejectedValue(new Error('NEXT_PUBLIC_SUPABASE_URL이 비었어요'))],
  ])('AC-003.5: signInWithOAuth가 %s 같은 카드에 E-AUTH-START, 단추는 [다시 구글로 시작하기]로 다시 풀린다', async (_name, fail) => {
    fail()
    const user = userEvent.setup()
    render(<LoginCard failed={false} />)
    await user.click(googleButton())
    const alert = await screen.findByRole('alert')
    const info = errorInfo('E-AUTH-START')
    expect(within(alert).getByText(info.what)).toBeTruthy()
    expect(within(alert).getByText(info.fix)).toBeTruthy()
    expect(within(alert).getByText('오류 번호 E-AUTH-START')).toBeTruthy()
    expect(googleButton(GOOGLE_AGAIN).disabled).toBe(false)
    expect(googleButton(GOOGLE_AGAIN).getAttribute('aria-busy')).toBeNull()
    // 오류 내용은 화면에 없다
    expect(document.body.textContent).not.toMatch(/provider is not enabled|SUPABASE/)
  })

  it('AC-003.5·AC-419.2: 오류 카드는 로그인 카드 안, 설명과 구글 단추 사이(목업 로그인 실패)', async () => {
    signInWithOAuth.mockResolvedValue({ data: { provider: 'google', url: null }, error: new Error('x') })
    const user = userEvent.setup()
    render(<LoginCard failed={false} />)
    await user.click(googleButton())
    const alert = await screen.findByRole('alert')
    const section = loginSection()
    expect(section.contains(alert)).toBe(true)
    const lead = within(section).getByText(LEAD)
    expect(isBefore(lead, alert)).toBe(true)
    expect(isBefore(alert, googleButton(GOOGLE_AGAIN))).toBe(true)
  })

  it('AC-003.5: 다시 누르면 앞서 보인 E-AUTH-START 카드를 지운다(구글로 넘어가는 동안·뒤로 가기로 돌아와도 남지 않게)', async () => {
    signInWithOAuth.mockResolvedValueOnce({ data: { provider: 'google', url: null }, error: new Error('x') })
    signInWithOAuth.mockReturnValueOnce(new Promise(() => {})) // 두 번째는 오류 없이 구글로 넘어간다
    const user = userEvent.setup()
    render(<LoginCard failed={false} />)
    await user.click(googleButton())
    expect(await screen.findByText('오류 번호 E-AUTH-START')).toBeTruthy()
    await user.click(googleButton(GOOGLE_AGAIN))
    expect(signInWithOAuth).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(googleButton().disabled).toBe(false)
  })

  it('AC-003.5: failed면 E-AUTH-CALLBACK 카드와 [다시 구글로 시작하기]', () => {
    render(<LoginCard failed />)
    const alert = screen.getByRole('alert')
    expect(within(alert).getByText('오류 번호 E-AUTH-CALLBACK')).toBeTruthy()
    expect(googleButton(GOOGLE_AGAIN).disabled).toBe(false)
    expect(screen.queryByRole('button', GOOGLE)).toBeNull()
  })

  it('AC-003.5: 콜백 실패 뒤 다시 시작도 실패하면 카드는 하나, 번호는 E-AUTH-START', async () => {
    signInWithOAuth.mockResolvedValue({ data: { provider: 'google', url: null }, error: new Error('x') })
    const user = userEvent.setup()
    render(<LoginCard failed />)
    await user.click(googleButton(GOOGLE_AGAIN))
    expect(await screen.findByText('오류 번호 E-AUTH-START')).toBeTruthy()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.queryByText('오류 번호 E-AUTH-CALLBACK')).toBeNull()
  })
})

describe('LoginCard: 앱 안 브라우저(카카오톡·네이버·인스타그램 등)', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(KAKAO)
  })

  it('AC-003.2: 구글 단추 대신 "크롬·엣지에서 열어 주세요" 안내와 [주소 복사], 나머지 카드는 그대로', () => {
    render(<LoginCard failed={false} />)
    expect(screen.queryByRole('button', GOOGLE)).toBeNull()
    expect(screen.queryByRole('button', GOOGLE_AGAIN)).toBeNull()
    const section = loginSection()
    expect(within(section).getByText(IN_APP_TITLE)).toBeTruthy()
    expect(within(section).getByRole('button', { name: '주소 복사' })).toBeTruthy()
    expect(within(section).getByText(PRIVACY)).toBeTruthy()
    // 안내는 설명 뒤, 개인정보 안내 앞(구글 단추 자리)
    expect(isBefore(within(section).getByText(IN_APP_TITLE), within(section).getByText(PRIVACY))).toBe(true)
  })

  it('AC-003.2: [주소 복사]는 <현재 origin>/login을 복사하고 "복사했어요."를 보인다(로그인은 시작하지 않는다)', async () => {
    const user = userEvent.setup() // 가짜 클립보드를 단다
    render(<LoginCard failed={false} />)
    await user.click(screen.getByRole('button', { name: '주소 복사' }))
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/login`)
    expect(await screen.findByText('복사했어요.')).toBeTruthy()
    expect(signInWithOAuth).not.toHaveBeenCalled()
  })

  it('AC-003.2: 복사가 막히면 주소를 직접 복사하라고 알린다(주소는 늘 보인다)', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
    render(<LoginCard failed={false} />)
    expect(screen.getByText(`${window.location.origin}/login`)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '주소 복사' }))
    expect(await screen.findByText('복사하지 못했어요. 위 주소를 길게 눌러 복사해 주세요.')).toBeTruthy()
    expect(screen.queryByText('복사했어요.')).toBeNull()
    expect(document.body.textContent).not.toContain('denied')
  })

  it('AC-214.2: 앱 안 안내 상자는 canvas 바탕·4px이고 테두리가 없다 — 안의 읽기 전용 주소 칸(ds.readonly, 전체 선택)이 테두리를 가진다 + [주소 복사] 보조 단추', () => {
    render(<LoginCard failed={false} />)
    const address = screen.getByText(`${window.location.origin}/login`)
    hasAll(address, ds.readonly)
    expect(classesOf(address)).toContain('select-all')
    expect(classesOf(address)).toContain('border')
    hasAll(screen.getByRole('button', { name: '주소 복사' }), ds.button.secondary)
    const box = address.parentElement as HTMLElement
    expectClasses(box, 'bg-canvas', 'rounded-control')
    expect(frameClasses(box)).toEqual(['bg-canvas'])
    expect(box.contains(screen.getByText(IN_APP_TITLE))).toBe(true)
    expect(box.contains(screen.getByRole('button', { name: '주소 복사' }))).toBe(true)
    noArbitraryColor()
  })

  it('AC-003.2: 설명 문장 속 "크롬·엣지"는 한 덩이로 줄을 바꾼다(줄 첫머리가 "·"로 시작하지 않게)', () => {
    render(<LoginCard failed={false} />)
    const sentence = screen.getByText((_, el) =>
      el?.tagName === 'P' && el.textContent === '구글은 앱 안에서 여는 로그인을 막아요. 주소를 복사해 크롬·엣지 주소창에 붙여 넣어 주세요.',
    )
    const names = within(sentence).getByText('크롬·엣지')
    expect(names.tagName).toBe('SPAN')
    expect(classesOf(names)).toContain('whitespace-nowrap')
  })

  it('AC-003.2: 앱 안 브라우저에서도 /login?error=1 카드는 보인다', () => {
    render(<LoginCard failed />)
    expect(within(screen.getByRole('alert')).getByText('오류 번호 E-AUTH-CALLBACK')).toBeTruthy()
    expect(screen.getByText(IN_APP_TITLE)).toBeTruthy()
  })
})

describe('AC-419.2·AC-419.6: 로그인 문구는 시안 글자 그대로', () => {
  it('AC-419.2: 로그인 폼의 글은 1024px 미만 글(ui-90)과 PC 글(login-report)뿐이다', () => {
    render(<LoginCard failed={false} />)
    const section = loginSection()
    expect([...section.querySelectorAll('p')].filter((p) => !classesOf(p).includes('max-lg:hidden')).map((p) => p.textContent)).toEqual([LEAD, DEMO_NOTE, PRIVACY, PRIVACY_MORE, NOTE])
    expect([...section.querySelectorAll('p')].filter((p) => classesOf(p).includes('max-lg:hidden'))).toHaveLength(2)
    expect(googleButton().textContent).toBe('구글로 시작하기')
  })

  it.each([
    ['일반', false, undefined],
    ['콜백 실패', true, undefined],
    ['앱 안 브라우저', false, KAKAO],
  ] as const)('AC-419.6: %s — 로그인 폼·옆 칸에 "병원 이름"·"니다." 글자가 없다(보고 예시 문서만 예외, login-report)', (_name, failed, agent) => {
    if (agent !== undefined) vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent)
    const { container } = render(
      <>
        <LoginCard failed={failed} />
        <LoginAside />
      </>,
    )
    container.querySelector('article')?.remove()
    const text = container.textContent ?? ''
    expect(text).toContain(PRIVACY)
    expect(text).not.toContain('병원 이름')
    expect(text).not.toContain('니다.')
  })

  it('AC-419.6: 시작이 실패한 뒤(E-AUTH-START 카드)에도 "니다."가 없다', async () => {
    signInWithOAuth.mockResolvedValue({ data: { provider: 'google', url: null }, error: new Error('x') })
    const user = userEvent.setup()
    const { container } = render(<LoginCard failed={false} />)
    await user.click(googleButton())
    await screen.findByRole('alert')
    expect(container.textContent).not.toContain('니다.')
  })
})

describe('LoginCard: 서버에서 그릴 때', () => {
  it('AC-003.2: 브라우저를 모르므로 구글 단추도 앱 안 안내도 그리지 않는다(화면에서 다시 그릴 때 어긋나지 않게)', () => {
    const html = renderToStaticMarkup(<LoginCard failed={false} />)
    expect(html).not.toContain('구글로 시작하기')
    expect(html).not.toContain(IN_APP_TITLE)
    expect(html).toContain(PRIVACY)
  })

  it('AC-003.5: failed면 오류 카드는 서버에서도 그린다(브라우저와 상관없음)', () => {
    const html = renderToStaticMarkup(<LoginCard failed />)
    expect(html).toContain('오류 번호 E-AUTH-CALLBACK')
  })
})

// 로그인 없이 체험해 보기 (specs/demo REQ-14001, design.md 1절)
describe('AC-14001.1·AC-14001.2 LoginCard: 체험 단추', () => {
  const demoButton = () => screen.getByRole<HTMLButtonElement>('button', { name: DEMO })
  const SET = 'ssk_demo=1; Path=/; SameSite=Lax; Secure'
  const CLEAR = 'ssk_demo=; Path=/; SameSite=Lax; Secure; Max-Age=0'
  // 쿠키 쓰기 · 이동 · 구글 시작을 일어난 차례대로 적는다
  let steps: string[] = []

  beforeEach(() => {
    steps = []
    Object.defineProperty(document, 'cookie', { configurable: true, get: () => '', set: (text: string) => void steps.push(text) })
    vi.stubGlobal('location', {
      origin: 'https://example.test',
      href: 'https://example.test/login',
      assign: (to: string) => void steps.push(`assign ${to}`),
    })
    signInWithOAuth.mockImplementation(async () => {
      steps.push('google')
      return { data: { provider: 'google', url: 'https://accounts.google.com/x' }, error: null }
    })
  })
  afterEach(() => {
    delete (document as unknown as Record<string, unknown>).cookie
  })

  it('AC-14001.1: 구글 단추 → 승인 안내 → 흰 단추 [로그인 없이 체험해 보기] → 안내 한 줄 → 개인정보 안내 차례다(승인 시안)', () => {
    render(<LoginCard failed={false} />)
    const order = [googleButton(), screen.getByText('처음 가입하면 관리자 승인 후 이용할 수 있어요.'), demoButton(), screen.getByText(DEMO_NOTE), screen.getByText(PRIVACY)]
    for (let i = 1; i < order.length; i++) expect(isBefore(order[i - 1]!, order[i]!), String(i)).toBe(true)
    expect(loginSection().contains(demoButton())).toBe(true)
  })

  it('AC-14001.1·AC-17106.1: 단추 모양은 보조 큰 단추(올린 바탕 · 테두리)이고 높이 · 너비 · 글자 크기가 구글 단추와 같다', () => {
    render(<LoginCard failed={false} />)
    const button = demoButton()
    expect(button.getAttribute('type')).toBe('button')
    hasAll(button, ds.button.secondaryLarge)
    expectClasses(button, 'w-full', 'bg-field', 'border-line-strong')
    // 크기 낱말(높이 · 너비 · 글자)이 앞말까지 똑같다
    const size = (el: Element) => classesOf(el).filter((token) => /^(?:[\w-]+:)?(?:h-|w-|px-|text-(?:body|lead|small)$)/.test(token)).sort()
    expect(size(button)).toEqual(size(googleButton()))
    expect(classesOf(button).filter((token) => token.includes('bg-accent'))).toEqual([])
    expectClasses(screen.getByText(DEMO_NOTE), 'text-small', 'text-muted', 'mt-3')
    noArbitraryColor()
  })

  it.each([
    ['콜백 실패', true, undefined],
    ['앱 안 브라우저(카카오톡)', false, KAKAO],
  ] as const)('AC-14001.1: %s에서도 단추와 안내가 보인다', (_name, failed, agent) => {
    if (agent !== undefined) vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent)
    const { container } = render(<LoginCard failed={failed} />)
    expect(demoButton().disabled).toBe(false)
    expect(screen.getByText(DEMO_NOTE)).toBeTruthy()
    expect(nestedBoxes(container)).toEqual([])
  })

  it('AC-14001.1: 서버에서 그린 HTML에도 있다(브라우저를 알기 전에도 자리가 밀리지 않는다)', () => {
    const html = renderToStaticMarkup(<LoginCard failed={false} />)
    expect(html).toContain(DEMO)
    expect(html).toContain(DEMO_NOTE)
  })

  it('AC-14001.2: 누르면 체험 쿠키(만료 없음)를 두고 /dashboard를 새로 연다, 구글 로그인은 시작하지 않는다', async () => {
    const user = userEvent.setup()
    render(<LoginCard failed={false} />)
    expect(steps).toEqual([]) // 그리기만 해서는 쿠키를 쓰지 않는다
    await user.click(demoButton())
    expect(steps).toEqual([SET, 'assign /dashboard'])
    expect(signInWithOAuth).not.toHaveBeenCalled()
  })

  it('AC-14001.2: 앱 안 브라우저에서도 똑같이 시작한다', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(KAKAO)
    const user = userEvent.setup()
    render(<LoginCard failed={false} />)
    await user.click(demoButton())
    expect(steps).toEqual([SET, 'assign /dashboard'])
  })

  it('AC-14001.4: [구글로 시작하기]는 로그인을 시작하기 전에 체험 쿠키를 지운다(다른 창에서 시작한 체험이 로그인 실패 화면을 가로채지 않게)', async () => {
    const user = userEvent.setup()
    render(<LoginCard failed={false} />)
    await user.click(googleButton())
    expect(steps).toEqual([CLEAR, 'google'])
  })

  describe('시안 B 로그인에서 들어가는 장면', () => {
    const veil = '[data-veil][data-on]'
    const key = 'nmedi-enter'
    const sceneOn = () => !!document.querySelector(`[data-leaving], ${veil}`)
    const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
    const oauth = { provider: 'google', options: { redirectTo: 'https://example.test/auth/callback' } }

    async function openPage(preference: 'reduce' | 'no-preference' = 'no-preference') {
      vi.useFakeTimers()
      vi.stubGlobal('matchMedia', (media: string) => ({
        media,
        matches: media.replace(/\s/g, '') === `(prefers-reduced-motion:${preference})`,
      }))
      render(await LoginPage({ searchParams: Promise.resolve({}) }))
      expect(sceneOn()).toBe(false)
      expect(sessionStorage.getItem(key)).toBeNull()
    }

    afterEach(() => {
      sessionStorage.removeItem(key)
      vi.useRealTimers()
    })

    function expectScene() {
      const selectors = [
        '[data-leaving]', '[data-leaving] [data-dissolve]', '[data-leaving] [data-lift]',
        veil, `${veil} [data-expand]`, `${veil} [data-ray]`, `${veil} [data-mark]`,
      ]
      expect.soft(selectors.filter((selector) => !document.querySelector(selector)), '빠진 진입 표시').toEqual([])
    }

    it.each([DEMO, '체험판 둘러보기'])('AC-17203.4 [%s] 장면을 시작하고 진입 표시를 적은 뒤 470ms에 /dashboard로 한 번 이동한다', async (label) => {
      await openPage()
      const assign = vi.spyOn(window.location, 'assign')
      const write = vi.spyOn(Storage.prototype, 'setItem')
      const trigger = label === DEMO ? demoButton() : within(screen.getByRole('list', { name: '함께 쓰는 기능' })).getByRole('button', { name: /^체험판 둘러보기/ })
      fireEvent.click(trigger)
      expectScene()
      tick(469)
      expect.soft(assign, '469ms까지 대기').not.toHaveBeenCalled()
      tick(1)
      expect(steps).toEqual([SET, 'assign /dashboard'])
      expect(sessionStorage.getItem(key), key).toBe('1')
      expect(write).toHaveBeenCalledWith(key, '1')
      expect(write).toHaveBeenCalledBefore(assign)
      expect(signInWithOAuth).not.toHaveBeenCalled()
    })

    it('AC-17401.1: 덮인 채 남는 가림막은 뒤로 가기 캐시로 돌아오면(pageshow persisted) 그 이벤트 안에서 바로 걷히고 진입 표시도 지운다', async () => {
      await openPage()
      fireEvent.click(googleButton())
      tick(470)
      expect(document.querySelector(veil)).not.toBeNull()
      expect(sessionStorage.getItem(key)).toBe('1')
      // act 밖에서 보낸다: 다음 그리기를 기다리지 않고 이벤트가 끝날 때 이미 걷혀 있어야 한다
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
      expect(document.querySelector(veil)).toBeNull()
      expect(document.querySelector('[data-leaving]')).toBeNull()
      expect(sessionStorage.getItem(key)).toBeNull()
      expect(googleButton().getAttribute('aria-busy')).not.toBe('true')
    })

    it('AC-17203.4 구글도 같은 장면과 진입 표시 뒤 체험 쿠키를 지운 상태로 기존 로그인 흐름을 부른다', async () => {
      await openPage()
      const write = vi.spyOn(Storage.prototype, 'setItem')
      fireEvent.click(googleButton())
      expectScene()
      tick(470)
      expect(steps).toEqual([CLEAR, 'google'])
      expect(signInWithOAuth).toHaveBeenCalledExactlyOnceWith(oauth)
      expect(googleButton({ name: GOING }).getAttribute('aria-busy')).toBe('true')
      expect(sessionStorage.getItem(key), key).toBe('1')
      expect(write).toHaveBeenCalledWith(key, '1')
      expect(write).toHaveBeenCalledBefore(signInWithOAuth)
    })

    it.each([DEMO, GOOGLE.name])('AC-17203.5 움직임 줄이기에서 [%s]는 장면이나 저장 표시 없이 즉시 한 번만 시작한다', async (name) => {
      await openPage('reduce')
      const write = vi.spyOn(Storage.prototype, 'setItem')
      fireEvent.click(screen.getByRole('button', { name }))
      const expected = name === DEMO ? [SET, 'assign /dashboard'] : [CLEAR, 'google']
      expect(steps).toEqual(expected)
      if (name === DEMO) expect(signInWithOAuth).not.toHaveBeenCalled()
      else expect(signInWithOAuth).toHaveBeenCalledExactlyOnceWith(oauth)
      expect.soft(sceneOn(), '누른 직후의 진입 표시').toBe(false)
      tick(800)
      expect(steps).toEqual(expected)
      expect(write).not.toHaveBeenCalledWith(key, '1')
      expect(sessionStorage.getItem(key)).toBeNull()
      expect(sceneOn(), '800ms 뒤의 진입 표시').toBe(false)
    })
  })

  describe('로그인 화면에서 나가기와 뒤로 가기', () => {
    // 실제 두 칸 틀을 쓴다. 슬라이드쇼 시계는 나가기 시간과 무관하므로 옆 칸은 글로 채운다.
    function openLogin(preference: 'reduce' | 'no-preference' = 'no-preference') {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      vi.stubGlobal('matchMedia', (media: string) => ({
        media,
        matches: media.replace(/\s/g, '') === '(prefers-reduced-motion:' + preference + ')',
      }))
      render(<AuthFrame aside="미리보기"><LoginCard failed={false} /></AuthFrame>)
    }

    afterEach(() => { vi.useRealTimers() })

    const leaving = () => document.querySelector('[data-login-root]')?.hasAttribute('data-leaving')
    const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
    const pageShow = (persisted: boolean) => act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted }))
    })

    it('AC-17116.4: 체험 쿠키를 바로 쓰고 나가는 표시를 붙여 399ms까지 기다린 뒤 400ms에 이동한다', () => {
      openLogin()
      fireEvent.click(demoButton())
      expect(steps).toEqual([SET])
      expect(leaving()).toBe(true)
      tick(399)
      expect(steps).toEqual([SET])
      expect(leaving()).toBe(true)
      tick(1)
      expect(steps).toEqual([SET, 'assign /dashboard'])
      expect(signInWithOAuth).not.toHaveBeenCalled()
    })

    it('AC-17116.4: 움직임 줄이기면 시계를 밀기 전에 체험 쿠키를 쓰고 바로 한 번만 이동한다', () => {
      openLogin('reduce')
      fireEvent.click(demoButton())
      expect(steps).toEqual([SET, 'assign /dashboard'])
      tick(800)
      expect(steps).toEqual([SET, 'assign /dashboard'])
    })

    it('AC-17116.4: 같은 순간과 기다리는 도중에 체험을 거듭 눌러도 처음 누른 때부터 400ms에 한 번만 이동한다', () => {
      openLogin()
      const button = demoButton()
      act(() => {
        button.click()
        button.click()
      })
      tick(200)
      fireEvent.click(button)
      expect(steps).toEqual([SET])
      tick(200)
      expect(steps).toEqual([SET, 'assign /dashboard'])
      tick(400)
      expect(steps).toEqual([SET, 'assign /dashboard'])
    })

    it('AC-17116.5: 구글은 체험 쿠키를 지우고 즉시 시작하며 성공하면 나가는 표시와 기다림을 유지한다', async () => {
      openLogin()
      fireEvent.click(googleButton())
      expect(steps).toEqual([CLEAR, 'google'])
      expect.soft(leaving()).toBe(true)
      await act(async () => { await signInWithOAuth.mock.results[0].value })
      tick(400)
      expect(steps).toEqual([CLEAR, 'google'])
      expect(googleButton({ name: GOING }).getAttribute('aria-busy')).toBe('true')
      expect(leaving()).toBe(true)
    })

    it.each(['오류 반환', '예외'])('AC-17116.5: 구글 시작 실패(%s) 때 나가는 표시를 빼고 기존 오류 카드와 다시 시작을 보인다', async (failure) => {
      openLogin()
      const oauth = Promise.withResolvers<{ error: Error }>()
      signInWithOAuth.mockReturnValueOnce(oauth.promise)
      fireEvent.click(googleButton())
      expect(signInWithOAuth).toHaveBeenCalledTimes(1)
      expect.soft(leaving()).toBe(true)
      await act(async () => {
        const error = new Error('가짜 로그인 오류 원문')
        if (failure === '오류 반환') oauth.resolve({ error })
        else oauth.reject(error)
      })
      const alert = within(screen.getByRole('alert'))
      const info = errorInfo('E-AUTH-START')
      expect(alert.getByText(info.what)).toBeTruthy()
      expect(alert.getByText(info.fix)).toBeTruthy()
      expect(alert.getByText('오류 번호 E-AUTH-START')).toBeTruthy()
      expect(loginSection().textContent).not.toContain('가짜 로그인 오류 원문')
      expect(googleButton(GOOGLE_AGAIN).disabled).toBe(false)
      expect(googleButton(GOOGLE_AGAIN).getAttribute('aria-busy')).toBeNull()
      expect(leaving()).toBe(false)
    })

    it('AC-17116.5 구글 이동을 멈춰 같은 문서에 남으면 기다림이 끝나고 다시 시작할 수 있다', async () => {
      openLogin()
      fireEvent.click(googleButton())
      await act(async () => { await signInWithOAuth.mock.results[0].value })
      tick(5_000)
      expect(leaving()).toBe(false)
      expect(googleButton().getAttribute('aria-busy')).toBeNull()
      fireEvent.click(googleButton())
      expect(steps).toEqual([CLEAR, 'google', CLEAR, 'google'])
      expect(leaving()).toBe(true)
    })

    it('AC-17116.4 체험 이동을 멈춰 같은 문서에 남으면 다시 시작할 수 있다', () => {
      openLogin()
      fireEvent.click(demoButton())
      tick(5_000)
      expect(steps).toEqual([SET, 'assign /dashboard'])
      expect(leaving()).toBe(false)
      fireEvent.click(demoButton())
      tick(400)
      expect(steps).toEqual([SET, 'assign /dashboard', SET, 'assign /dashboard'])
    })

    it.each(['reduce', 'no-preference'] as const)('AC-17116.4 체험 이동에서 예외가 나면 바로 다시 누를 수 있다 (%s)', (preference) => {
      openLogin(preference)
      vi.spyOn(window.location, 'assign').mockImplementationOnce(() => { throw new Error('이동 실패') })
      fireEvent.click(demoButton())
      tick(400)
      expect(leaving()).toBe(false)
      fireEvent.click(demoButton())
      tick(400)
      expect(steps).toEqual([SET, SET, 'assign /dashboard'])
    })

    it.each(['구글', '체험'])('AC-17116.4·AC-17116.5 %s 쿠키 쓰기가 막혀도 화면이 남고 다시 누를 수 있다', (kind) => {
      openLogin()
      vi.spyOn(document, 'cookie', 'set').mockImplementationOnce(() => { throw new Error('쿠키 쓰기 실패') })
      const button = kind === '구글' ? googleButton() : demoButton()
      fireEvent.click(button)
      expect(leaving()).toBe(false)
      expect(button.getAttribute('aria-busy')).toBeNull()
      expect(steps).toEqual([])
      fireEvent.click(button)
      tick(400)
      expect(steps).toEqual(kind === '구글' ? [CLEAR, 'google'] : [SET, 'assign /dashboard'])
    })

    it('AC-17116.6: 체험 이동 전에 뒤로 돌아오면 나가는 표시와 예약한 이동을 지우고 다시 누를 수 있다', () => {
      openLogin()
      fireEvent.click(demoButton())
      tick(200)
      expect.soft(leaving()).toBe(true)
      pageShow(true)
      expect.soft(leaving()).toBe(false)
      expect(vi.getTimerCount()).toBe(0)
      tick(400)
      expect(steps).toEqual([SET])
      expect(demoButton().disabled).toBe(false)
      fireEvent.click(demoButton())
      expect(leaving()).toBe(true)
      tick(399)
      expect(steps).toEqual([SET, SET])
      tick(1)
      expect(steps).toEqual([SET, SET, 'assign /dashboard'])
    })

    it('AC-17116.6: 체험 이동 뒤 캐시에서 돌아오면 같은 화면에서 체험을 한 번 더 시작할 수 있다', () => {
      openLogin()
      fireEvent.click(demoButton())
      tick(400)
      expect(steps).toEqual([SET, 'assign /dashboard'])
      pageShow(true)
      expect.soft(leaving()).toBe(false)
      expect(demoButton().disabled).toBe(false)
      fireEvent.click(demoButton())
      expect.soft(leaving()).toBe(true)
      tick(400)
      expect(steps).toEqual([SET, 'assign /dashboard', SET, 'assign /dashboard'])
    })

    it('AC-17116.6: 일반 pageshow는 체험 이동을 취소하거나 중복 누름을 풀지 않는다', () => {
      openLogin()
      fireEvent.click(demoButton())
      tick(200)
      pageShow(false)
      expect.soft(leaving()).toBe(true)
      fireEvent.click(demoButton())
      tick(200)
      expect(steps).toEqual([SET, 'assign /dashboard'])
    })

    it('AC-17116.6: 구글에서 뒤로 돌아오면 나가는 표시와 기다림을 풀고 구글을 다시 시작할 수 있다', () => {
      openLogin()
      fireEvent.click(googleButton())
      expect.soft(leaving()).toBe(true)
      pageShow(false)
      expect(googleButton({ name: GOING }).getAttribute('aria-busy')).toBe('true')
      pageShow(true)
      expect.soft(leaving()).toBe(false)
      expect(googleButton().getAttribute('aria-busy')).toBeNull()
      expect(googleButton().disabled).toBe(false)
      fireEvent.click(googleButton())
      expect(signInWithOAuth).toHaveBeenCalledTimes(2)
      expect(leaving()).toBe(true)
    })
  })
})
