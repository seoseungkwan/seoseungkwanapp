// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RootLayout from './layout'

// 뿌리 레이아웃의 막 들어옴 덮개 (motion-smooth REQ-17401 AC-17401.2, design.md §1).
// 뿌리 레이아웃은 next/font/local을 부른다 → 빌드 밖에서는 같은 모양의 빈 글꼴로 바꾼다(titles.test와 같다)
vi.mock('next/font/local', () => ({ default: () => ({ className: '', variable: '--font-pretendard' }) }))

const markup = () => renderToStaticMarkup(<RootLayout><main>앱</main></RootLayout>)
const doc = () => new DOMParser().parseFromString(markup(), 'text/html')
/** <head>의 글(script) 하나를 이 창에서 돌린다 — 브라우저가 HTML을 읽다가 돌리는 것과 같다 */
function runHeadScript() {
  const scripts = doc().head.querySelectorAll('script')
  expect(scripts).toHaveLength(1)
  new Function(scripts[0]!.textContent ?? '')()
}
const arriving = () => document.documentElement.hasAttribute('data-arriving')

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
  document.documentElement.removeAttribute('data-arriving')
  history.replaceState(null, '', '/dashboard')
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  sessionStorage.clear()
  document.documentElement.removeAttribute('data-arriving')
})

describe('AC-17401.2 막 들어옴 덮개', () => {
  it('AC-17401.2: <head>에 글(script) 하나가 있고 바깥 파일을 부르지 않는다(src 없음)', () => {
    const scripts = doc().head.querySelectorAll('script')
    expect(scripts).toHaveLength(1)
    expect(scripts[0]!.hasAttribute('src')).toBe(false)
    expect(scripts[0]!.textContent).toContain('nmedi-enter')
  })

  it('AC-17401.2: <body> 맨 앞에 덮개(data-arrival, aria-hidden) 하나가 있고 그 뒤에 화면이 온다', () => {
    const body = doc().body
    expect(body.querySelectorAll('[data-arrival]')).toHaveLength(1)
    const cover = body.firstElementChild!
    expect(cover.hasAttribute('data-arrival')).toBe(true)
    expect(cover.getAttribute('aria-hidden')).toBe('true')
    expect(cover.textContent).toBe('')
    expect(cover.nextElementSibling?.tagName).toBe('MAIN')
  })

  it('AC-17401.2: 표시(nmedi-enter = 1)가 있고 앱 주소면 <html>에 data-arriving을 달고, 표시는 지우지 않으며, 2초 뒤 스스로 뗀다', () => {
    sessionStorage.setItem('nmedi-enter', '1')
    runHeadScript()
    expect(arriving()).toBe(true)
    expect(sessionStorage.getItem('nmedi-enter')).toBe('1')
    vi.advanceTimersByTime(1999)
    expect(arriving()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(arriving()).toBe(false)
  })

  it.each(['/', '/login', '/pending', '/signup', '/signup/next', '/pending/'])('AC-17401.2: 앱 틀이 없는 화면(%s)은 덮지 않고 남은 표시를 지운다(구글 로그인 실패로 돌아온 뒤 첫 화면이 덮이지 않게)', (path) => {
    history.replaceState(null, '', path)
    sessionStorage.setItem('nmedi-enter', '1')
    runHeadScript()
    expect(arriving()).toBe(false)
    expect(sessionStorage.getItem('nmedi-enter')).toBeNull()
    vi.advanceTimersByTime(2000)
    expect(arriving()).toBe(false)
  })

  it('AC-17401.2: 로그인 실패로 남은 표시를 로그인 화면이 지운 뒤에는 첫 화면도 덮지 않는다', () => {
    sessionStorage.setItem('nmedi-enter', '1')
    history.replaceState(null, '', '/login?error=1')
    runHeadScript()
    history.replaceState(null, '', '/')
    runHeadScript()
    expect(arriving()).toBe(false)
  })

  it.each(['/stats', '/loginx', '/dashboard/', '/demo/dashboard'])('AC-17401.2: 앱 주소(%s)는 덮는다', (path) => {
    history.replaceState(null, '', path)
    sessionStorage.setItem('nmedi-enter', '1')
    runHeadScript()
    expect(arriving()).toBe(true)
  })

  it('AC-17401.2: 표시가 없거나 1이 아니면 덮지 않는다(새로 고침 · 다른 화면에서 옴)', () => {
    runHeadScript()
    expect(arriving()).toBe(false)
    sessionStorage.setItem('nmedi-enter', '0')
    runHeadScript()
    expect(arriving()).toBe(false)
  })

  it('AC-17401.2: 저장소를 못 쓰는 창이면 아무것도 하지 않고 오류도 내지 않는다', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('막힘')
    })
    expect(() => runHeadScript()).not.toThrow()
    expect(arriving()).toBe(false)
  })
})
