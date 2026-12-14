import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TabAccessError, readDemoTabs, saveDemoTabs } from './tabAccess'

// 설정 '체험판에 보이는 탭' 칸의 브라우저 → Supabase 읽기 · 저장 (specs/demo AC-14009.3 · AC-14009.4). 실제 Supabase에 붙지 않는다.
// 권한 자체는 supabase/demoTabs.rls.test.ts가 증명한다
const { from, select, rpc } = vi.hoisted(() => {
  const select = vi.fn()
  return { select, from: vi.fn((name: string) => ({ name, select })), rpc: vi.fn() }
})
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ from, rpc }) }))

const RAW = 'permission denied for function set_demo_tabs (secret detail)'

beforeEach(() => {
  from.mockClear()
  select.mockReset().mockResolvedValue({ data: [], error: null })
  rpc.mockReset().mockResolvedValue({ data: null, error: null })
})

async function caught(run: () => Promise<unknown>) {
  const error = await run().catch((thrown: unknown) => thrown)
  expect(error).toBeInstanceOf(TabAccessError)
  expect(String(error)).not.toContain('secret detail')
}

describe('AC-14009.3 readDemoTabs', () => {
  it('AC-14009.3: demo_tabs의 path, shown을 한 번 읽는다', async () => {
    select.mockResolvedValue({ data: [{ path: '/stats', shown: false }], error: null })
    expect(await readDemoTabs()).toEqual([{ path: '/stats', shown: false }])
    expect(from).toHaveBeenCalledExactlyOnceWith('demo_tabs')
    expect(select).toHaveBeenCalledExactlyOnceWith('path, shown')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('AC-14009.3: 오류 · 틀린 모양 · 던짐은 TabAccessError다(원래 글 없음)', async () => {
    select.mockResolvedValue({ data: null, error: { message: RAW } })
    await caught(readDemoTabs)
    select.mockResolvedValue({ data: [{ path: '/stats' }], error: null })
    await caught(readDemoTabs)
    select.mockRejectedValue(new Error(RAW))
    await caught(readDemoTabs)
  })
})

describe('AC-14009.4 saveDemoTabs', () => {
  it('AC-14009.4: 함수 set_demo_tabs를 한 번 부른다. 관리자만 보는 탭 함수는 부르지 않는다', async () => {
    await saveDemoTabs(['/stats', '/library'], ['/cashbook'])
    expect(rpc).toHaveBeenCalledExactlyOnceWith('set_demo_tabs', { p_shown: ['/stats', '/library'], p_hidden: ['/cashbook'] })
    expect(from).not.toHaveBeenCalled()
  })

  it('AC-14009.4: 실패하면 저절로 다시 부르지 않고 TabAccessError다', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: RAW } })
    await caught(() => saveDemoTabs([], []))
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})
