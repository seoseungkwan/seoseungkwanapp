// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setupSteps, type SetupInput } from '@/components/claim/setup/steps'
import { fakeLoopback } from '@/lib/helperLink/fakeHelper.test.data'
import { ConnectSteps } from './ConnectSteps'

// 대시보드 연결 안내의 단계 이름 (spec helper-direct AC-10813.3). 확장이 없으면 비트 PC 연결 화면의 바로 잇기 다섯 단계 이름이고,
// 확장이 있으면 지금 그대로다. 브리핑은 components/claim을 불러오지 않으므로(DashboardHome.test AC-306.8) 이름은 시험이 setupSteps()의 title과 견준다.
// 길은 연결 화면과 같은 판정(확장 있음 또는 허용을 물을 길 없음 → 확장 길)이다. 허용은 가짜 navigator.permissions이고 묻는 창을 띄우지 않는다

const input = (link: SetupInput['link']): SetupInput => ({ link, state: 'connecting', hello: null, helloError: null, check: null, checkError: null, checking: false })
const titles = (link: SetupInput['link']) => setupSteps(input(link)).map((step) => step.title)
const DIRECT = ['크롬에서 허용', '도우미 설치', '연결', '비트 자료 읽기', '요양기관기호 확인']
const EXTENSION = ['크롬 확장 프로그램 설치', '도우미 설치', '연결', '비트 자료 읽기', '요양기관기호 확인']

/** 두 벌(768px 이상 목록 · 768px 미만 접는 칸)의 단계 이름 */
const lists = (root: ParentNode) =>
  Array.from(root.querySelectorAll('ol')).map((list) => Array.from(list.querySelectorAll(':scope > li')).map((row) => row.children[1]!.textContent))
const summary = (root: ParentNode) => root.querySelector('summary')!.textContent

let restore = () => {}
afterEach(() => {
  cleanup()
  restore()
  restore = () => {}
  vi.unstubAllGlobals()
})

describe('AC-10813.3 대시보드 연결 안내 단계 이름', () => {
  it('AC-10813.3: 확장이 없으면 바로 잇기 다섯 단계(크롬에서 허용 · 도우미 설치 · 연결 · 비트 자료 읽기 · 요양기관기호 확인)다 — 연결 화면 이름과 같고 허용을 묻지 않는다', () => {
    vi.stubGlobal('chrome', undefined)
    const fake = fakeLoopback('prompt')
    restore = fake.restore
    expect(titles('direct')).toEqual(DIRECT)
    const { container } = render(<ConnectSteps />)
    expect(lists(container)).toEqual([DIRECT, DIRECT])
    expect(summary(container)).toBe(`연결 순서 5단계처음은 ${DIRECT[0]}`)
    expect(fake.query).not.toHaveBeenCalled()
    expect(fake.request).not.toHaveBeenCalled()
  })

  it('AC-10813.3: 확장이 있으면 지금 그대로(크롬 확장 프로그램 설치부터) — 연결 화면 확장 길 이름과 같다', () => {
    vi.stubGlobal('chrome', { runtime: { connect: vi.fn() } })
    const fake = fakeLoopback('granted')
    restore = fake.restore
    expect(titles('extension')).toEqual(EXTENSION)
    const { container } = render(<ConnectSteps />)
    expect(lists(container)).toEqual([EXTENSION, EXTENSION])
    expect(summary(container)).toBe(`연결 순서 5단계처음은 ${EXTENSION[0]}`)
  })

  it('AC-10813.3: 서버 그림은 지금 그대로(확장 길 이름)이다 — 붙은 뒤에 확장이 없으면 바로 잇기 이름으로 바뀐다', () => {
    vi.stubGlobal('chrome', undefined)
    restore = fakeLoopback('granted').restore
    const html = renderToStaticMarkup(<ConnectSteps />)
    expect(html).toContain('크롬 확장 프로그램 설치')
    expect(html).not.toContain('크롬에서 허용')
  })
})
