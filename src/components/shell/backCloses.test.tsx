// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BackCloses } from './BackCloses'

// 뒤로 가기는 열린 창부터 (specs/phone-app REQ-19304, design.md 4절). 크롬의 CloseWatcher를 가짜로 두고, 안드로이드 뒤로 가기 = 살아 있는 지킴이에게 close.
// 살아 있는 지킴이가 없을 때의 뒤로 가기는 브라우저가 앞 화면으로 간다(left)

class FakeWatcher {
  static live: FakeWatcher[] = []
  onclose: (() => void) | null = null
  constructor() {
    FakeWatcher.live.push(this)
  }
  destroy() {
    FakeWatcher.live = FakeWatcher.live.filter((one) => one !== this)
  }
}
let left = 0
/** 안드로이드 뒤로 가기 한 번 */
const back = async () => {
  const top = FakeWatcher.live[FakeWatcher.live.length - 1]
  if (top === undefined) left += 1
  else {
    top.destroy()
    top.onclose?.()
  }
  await settle()
}
const settle = () => vi.waitFor(() => new Promise((done) => setTimeout(done, 40)))
let coarse = true

beforeEach(() => {
  FakeWatcher.live = []
  left = 0
  coarse = true
  vi.stubGlobal('CloseWatcher', FakeWatcher)
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' && coarse, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** 앱의 창처럼 문서에서 Esc를 듣는 창. busy면 닫지 않는다 */
function Dialog({ name, busy = false, onClose, children }: { name: string; busy?: boolean; onClose: () => void; children?: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || busy || e.defaultPrevented) return
      e.preventDefault()
      onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })
  return (
    <div role="dialog" aria-label={name}>
      {children}
    </div>
  )
}
function App({ busy = false }: { busy?: boolean }) {
  const [open, setOpen] = useState<string[]>([])
  return (
    <>
      <BackCloses />
      <button type="button" onClick={() => setOpen(['아래'])}>
        열기
      </button>
      <button type="button" onClick={() => setOpen(['아래', '위'])}>
        둘 열기
      </button>
      {open.includes('아래') && !open.includes('위') && <Dialog name="아래" busy={busy} onClose={() => setOpen([])} />}
      {open.includes('위') && (
        <>
          <div role="dialog" aria-label="아래" />
          <Dialog name="위" onClose={() => setOpen(['아래'])} />
        </>
      )}
    </>
  )
}
const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}

describe('REQ-19304 뒤로 가기는 열린 창부터', () => {
  it('AC-19304.1 · AC-19304.4: 창이 열려 있으면 창만 닫히고, 없으면 앞 화면으로 간다', async () => {
    render(<App />)
    await settle()
    expect(FakeWatcher.live).toHaveLength(0)
    await press('열기')
    await back()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(left).toBe(0)
    await back()
    expect(left).toBe(1)
  })

  it('AC-19304.2: 겹친 창은 위 창부터 하나씩 닫힌다', async () => {
    render(<App />)
    await press('둘 열기')
    await back()
    expect(screen.getAllByRole('dialog').map((el) => el.getAttribute('aria-label'))).toEqual(['아래'])
    await back()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(left).toBe(0)
  })

  it('AC-19304.3: 저장 중이라 닫을 수 없는 창은 몇 번 눌러도 닫히지도 화면이 넘어가지도 않는다', async () => {
    render(<App busy />)
    await press('열기')
    for (let i = 0; i < 4; i += 1) await back()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(left).toBe(0)
  })

  it('AC-19304.1: 창을 스스로 닫으면(닫기 단추) 지킴이도 거둔다 — 다음 뒤로 가기는 앞 화면이다', async () => {
    render(<App />)
    await press('열기')
    expect(FakeWatcher.live).toHaveLength(1)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    await settle()
    expect(FakeWatcher.live).toHaveLength(0)
    await back()
    expect(left).toBe(1)
  })

  it('AC-19304.5: 마우스를 쓰는 기기이거나 이 기능이 없는 브라우저면 아무것도 하지 않는다', async () => {
    coarse = false
    const view = render(<App />)
    await press('열기')
    expect(FakeWatcher.live).toHaveLength(0)
    view.unmount()
    coarse = true
    vi.stubGlobal('CloseWatcher', undefined)
    render(<App />)
    await press('열기')
    expect(FakeWatcher.live).toHaveLength(0)
  })

  it('AC-19304.6: 창에 뒤로 가기 단추(data-back-close)가 있으면 Esc 대신 그 단추를 누르고, 막힌 단추는 누르지 않는다', async () => {
    const onClick = vi.fn()
    const onKey = vi.fn()
    document.addEventListener('keydown', onKey)
    const box = (disabled: boolean) => (
      <>
        <BackCloses />
        <div role="dialog" aria-label="쓰기">
          <button type="button" data-back-close="" disabled={disabled} onClick={onClick}>
            취소
          </button>
        </div>
      </>
    )
    const view = render(box(true))
    await settle()
    await back()
    expect(onClick).not.toHaveBeenCalled()
    view.rerender(box(false))
    await back()
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(onKey).not.toHaveBeenCalled()
    expect(left).toBe(0)
    document.removeEventListener('keydown', onKey)
  })

  it('AC-19304.6: 뒤로 가기 단추를 누르기 전에 적던 칸이 초점을 잃는다 — 초점을 잃을 때 저장하는 칸(급여 조정 금액)의 값이 남는다', async () => {
    const order: string[] = []
    render(
      <>
        <BackCloses />
        <div role="dialog" aria-label="급여 더하고 빼기">
          <input aria-label="조정 금액" onBlur={() => order.push('저장')} />
          <button type="button" data-back-close="" onClick={() => order.push('닫기')}>
            닫기
          </button>
        </div>
      </>,
    )
    await settle()
    screen.getByLabelText('조정 금액').focus()
    await back()
    expect(order).toEqual(['저장', '닫기'])
  })

  it('AC-19304.6: 앱의 모든 창은 Esc나 뒤로 가기 단추로 닫힌다(뒤로 가기에 갇히는 창이 없다)', () => {
    const dir = join(process.cwd(), 'src/components')
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx$/.test(f) && !/\.test\.tsx$/.test(f))
    const stuck = files.filter((file) => {
      const source = readFileSync(join(dir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
      // 선택자 글('[role="dialog"]')은 창이 아니다. 창 이름을 값으로 넘기는 것(role={kind})도 본다. <Pop>은 Esc를 스스로 듣는 수납일지 작은 창 틀이다
      const dialog = /(?<!\[)role="(?:alert)?dialog"/.test(source) || (/role=\{/.test(source) && /'(?:alert)?dialog'/.test(source))
      return dialog && !/'Escape'|useEscape|data-back-close|<Pop /.test(source)
    })
    expect(stuck.map((file) => file.split(sep).join('/'))).toEqual([])
  }, 60_000)

  it('AC-19304.3 · AC-19304.6: 공지 쓰기 창의 [취소]는 올리는 중이 아닐 때만 뒤로 가기 단추다(올리기를 멈추지 않는다)', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/announce/WriteDialog.tsx'), 'utf8')
    expect(source).toContain("data-back-close={uploading ? undefined : ''}")
  })

  it('AC-19304.1: 앱 틀에 한 번 있다', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/shell/AppShell.tsx'), 'utf8')
    expect(source.match(/<BackCloses \/>/g)).toHaveLength(1)
  })
})
