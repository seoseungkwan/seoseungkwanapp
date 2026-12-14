// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearDemoCookie, demoCookie } from '@/lib/demo/mode'
import { DemoGate } from './DemoGate'
import { useDemo } from './useDemo'

// 체험 문(specs/demo REQ-14003, design.md 2절 DemoGate). 통로를 다 바꿔 끼운 뒤에만 화면을 그리고, 체험이 아닌 문서에는 얹지 않는다.
// 바꿔 끼우기 자체는 lib/demo/install.test.ts가 본다 — 여기서는 언제 부르고 무엇을 기다리는지만 본다

const { installDemo, installed } = vi.hoisted(() => ({ installDemo: vi.fn<(today: string) => Promise<void>>(), installed: { value: false } }))
vi.mock('@/lib/demo/install', () => ({ installDemo }))
vi.mock('@/lib/demo/mode', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/demo/mode')>()), isDemoInstalled: () => installed.value }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signOut: vi.fn() } }) }))

const reload = vi.fn()
const drawn = vi.fn()
function Screen() {
  drawn()
  return <h1>{useDemo() ? '체험 화면' : '진짜 화면'}</h1>
}
const gate = (
  <DemoGate today="2026-12-14">
    <Screen />
  </DemoGate>
)
const WAITING = '화면을 여는 중이에요'
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))))

let root: Root | null = null
/** 처음 HTML부터 체험인 문서: 서버가 그린 글을 놓고 이어 붙인다 */
async function openDocument(html = renderToString(gate)) {
  const box = document.createElement('div')
  box.innerHTML = html
  document.body.append(box)
  const errors = vi.fn()
  await act(async () => {
    root = hydrateRoot(box, gate, { onRecoverableError: errors })
  })
  return { box, errors }
}

beforeEach(() => {
  installed.value = false
  installDemo.mockReset()
  installDemo.mockImplementation(async () => {
    installed.value = true
  })
  reload.mockReset()
  drawn.mockReset()
  vi.stubGlobal('location', { origin: 'https://example.test', href: 'https://example.test/stats', reload, assign: vi.fn() })
  vi.spyOn(document, 'cookie', 'get').mockReturnValue('ssk_demo=1')
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  cleanup()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('AC-14003.5: 통로를 모두 바꿔 끼운 뒤에야 화면을 그린다', () => {
  it('AC-14003.5: 서버가 그린 글에는 앱의 화면 여는 중 모양뿐이고 화면 부품이 없다', () => {
    const html = renderToString(gate)
    expect(html).toContain(WAITING)
    expect(html).not.toContain('화면</h1>')
    expect(drawn).not.toHaveBeenCalled()
    expect(installDemo).not.toHaveBeenCalled()
  })

  it('AC-14003.5: 바꿔 끼우는 동안은 화면 여는 중이고, 끝나면 화면이 나온다(useDemo 참)', async () => {
    let done = () => {}
    installDemo.mockImplementation(() => new Promise((resolve) => (done = () => resolve())))
    await openDocument()
    await waitFor(() => expect(installDemo).toHaveBeenCalledWith('2026-12-14'))
    expect(screen.getByRole('status').textContent).toBe(WAITING)
    expect(drawn).not.toHaveBeenCalled()
    await act(async () => done())
    expect(await screen.findByText('체험 화면')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
    await settle()
    expect(reload).not.toHaveBeenCalled()
    expect(installDemo).toHaveBeenCalledTimes(1)
  })

  it('AC-14003.5: 바꿔 끼우기에 실패하면 화면 부품을 한 번도 그리지 않고 지금의 오류 카드와 [다시 시도]를 보인다', async () => {
    installDemo.mockRejectedValue(new Error('chrome을 바꾸지 못했어요'))
    await openDocument()
    const card = await screen.findByRole('alert')
    expect(card.textContent).toContain('화면을 열지 못했어요')
    expect(card.textContent).toContain('오류 번호 E-PAGE-FAILED')
    expect(document.body.textContent).not.toContain('chrome')
    expect(drawn).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

describe('AC-14003.8: 쓰던 진짜 창에는 체험을 얹지 않는다', () => {
  it('AC-14003.8: 화면 안 이동으로 왔으면(서버가 그린 글이 없음) 바꿔 끼우지 않고 페이지를 한 번 새로 연다', async () => {
    render(gate)
    await settle()
    expect(reload).toHaveBeenCalledTimes(1)
    expect(installDemo).not.toHaveBeenCalled()
    expect(drawn).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toBe(WAITING)
  })

  it('AC-14003.8: 서버 글과 어긋나 처음부터 다시 그려도(번역 프로그램이 글을 바꿈 등) 체험 문서로 본다 — 새로 열기가 되풀이되지 않는다', async () => {
    const { errors } = await openDocument(renderToString(gate).replace(WAITING, '<b>Opening</b>'))
    expect(errors, '어긋남이 실제로 났다').toHaveBeenCalled()
    expect(await screen.findByText('체험 화면')).toBeTruthy()
    expect(reload).not.toHaveBeenCalled()
  })

  it('AC-14003.8: 이미 바꿔 끼운 문서에서 문이 다시 놓이면(오류 화면 뒤 뒤로 가기) 새로 열지 않는다', async () => {
    installed.value = true
    render(gate)
    expect(await screen.findByText('체험 화면')).toBeTruthy()
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('AC-14003.7: 체험 쿠키가 없어진 창으로 돌아오면 새로 연다', () => {
  const cookies = (text: string) => vi.spyOn(document, 'cookie', 'get').mockReturnValue(text)
  const look = (state: 'visible' | 'hidden') => vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  const COMING_BACK: Array<[string, () => void]> = [
    ['focus', () => window.dispatchEvent(new Event('focus'))],
    ['visibilitychange', () => document.dispatchEvent(new Event('visibilitychange'))],
    ['pageshow', () => window.dispatchEvent(new Event('pageshow'))],
  ]
  const openDemo = async () => {
    await openDocument()
    await screen.findByText('체험 화면')
  }

  it.each(COMING_BACK)('AC-14003.7: %s — 쿠키가 있으면 그대로, 없으면 새로 연다', async (_name, comeBack) => {
    look('visible')
    await openDemo()
    comeBack()
    expect(reload).not.toHaveBeenCalled()
    cookies('ssk_view=x; other=1')
    comeBack()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('AC-14001.5: 로그아웃해 나간 직후 [뒤로]를 눌러 이 창이 되살아나면 바로 새로 연다', async () => {
    look('visible')
    await openDemo()
    cookies('')
    window.dispatchEvent(new Event('beforeunload'))
    window.dispatchEvent(new Event('focus'))
    expect(reload).not.toHaveBeenCalled() // 나가는 중에는 끼어들지 않는다
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('AC-14003.7: 창을 떠날 때(안 보임)는 새로 열지 않는다', async () => {
    await openDemo()
    cookies('')
    look('hidden')
    for (const [, event] of COMING_BACK) event()
    expect(reload).not.toHaveBeenCalled()
  })

  it('AC-14001.5: [로그아웃]이 쿠키를 지우고 /login으로 나가는 중이면 끼어들지 않는다. 나가기가 멈췄으면 다시 본다', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 })
    look('visible')
    await openDemo()
    cookies('')
    window.dispatchEvent(new Event('beforeunload'))
    for (const [, event] of COMING_BACK) event()
    expect(reload).not.toHaveBeenCalled()
    vi.setSystemTime(1_000_000 + 10_000)
    window.dispatchEvent(new Event('focus'))
    expect(reload).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('AC-14003.7: 문이 사라지면 더 보지 않는다', async () => {
    look('visible')
    await openDemo()
    await act(async () => root?.unmount())
    root = null
    cookies('')
    for (const [, event] of COMING_BACK) event()
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('AC-14003.6: 체험이 아닌 사람은 체험 파일을 받지 않는다', () => {
  const SRC = join(process.cwd(), 'src')
  // 앱 코드 파일마다 가져오는 곳(정적 · import()). 파일이 많아 한 번만 읽는다
  let imports: Array<readonly [file: string, from: string]> = []
  beforeAll(() => {
    imports = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .map((name) => name.replaceAll('\\', '/'))
      .filter((name) => /\.tsx?$/.test(name) && !/\.test\.|\.test\.data\./.test(name))
      .flatMap((name) => [...readFileSync(join(SRC, name), 'utf8').matchAll(/(?:from |import\()'([^']+)'/g)].map(([, from = '']) => [name, from] as const))
  }, 60_000)

  it("AC-14003.6 · AC-14001.3: 체험 자료 · 응답기(lib/demo)를 밖에서 가져오는 자리는 이름표(mode) · 길(route)과 체험 틀의 탭 목록(tabs.server)뿐이고, 설치는 DemoGate의 import() 하나다", () => {
    const used = imports.filter(([name, from]) => !name.startsWith('lib/demo/') && from.includes('lib/demo/'))
    expect(used.length).toBeGreaterThan(3)
    const heavy = used.filter(([, from]) => from !== '@/lib/demo/mode' && from !== '@/lib/demo/route')
    expect([...heavy].sort()).toEqual([
      ['app/(demo)/demo/layout.tsx', '@/lib/demo/tabs.server'],
      ['components/demo/DemoGate.tsx', '@/lib/demo/install'],
    ])
    const source = readFileSync(join(SRC, 'components/demo/DemoGate.tsx'), 'utf8')
    expect(source).toContain("import('@/lib/demo/install')")
    expect(source).not.toMatch(/from '@\/lib\/demo\/install'/)
  })

  it('AC-14003.6: 체험 문 · 체험 화면 표를 가져오는 자리는 체험 나무(app/(demo))뿐이다 — 진짜 화면은 useDemo만 쓴다', () => {
    const used = imports.filter(([name, from]) => !name.startsWith('components/demo/') && !name.startsWith('app/(demo)/') && from.includes('components/demo/'))
    for (const [name, from] of used) expect(from, name).toBe('@/components/demo/useDemo')
  })

  it('AC-14003.6: 쿠키 글 두 개는 이름표가 준 그대로다(문이 보는 쿠키 = 로그인 화면이 두는 쿠키)', () => {
    expect(demoCookie()).toContain('ssk_demo=1')
    expect(clearDemoCookie()).toContain('ssk_demo=;')
  })
})
