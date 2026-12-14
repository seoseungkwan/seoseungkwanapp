import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEMO_TAB_MENU } from '@/components/shell/demoTabs'
import { DemoTabsReadError, readHiddenDemoTabs } from './tabs.server'

// 체험 틀이 그리기 전(서버) 체험판에 보이는 탭 읽기 (specs/demo AC-14001.3 · AC-14009.5 · AC-14009.6). 실제 Supabase에 붙지 않는다
const { createClient, from, select, rpc } = vi.hoisted(() => {
  const select = vi.fn()
  const from = vi.fn((name: string) => ({ name, select }))
  const rpc = vi.fn()
  return { select, from, rpc, createClient: vi.fn(() => ({ from, rpc })) }
})
vi.mock('@supabase/supabase-js', () => ({ createClient }))
vi.mock('@/lib/supabase/env', () => ({ supabaseEnv: () => ({ url: 'https://fake-project.supabase.test', anonKey: 'fake-anon-key' }) }))

const RAW = 'relation "demo_tabs" does not exist (secret detail)'
const rows = (off: readonly string[] = []) => DEMO_TAB_MENU.map(({ path }) => ({ path, shown: !off.includes(path) }))

beforeEach(() => {
  createClient.mockClear()
  from.mockClear()
  rpc.mockClear()
  select.mockReset().mockResolvedValue({ data: rows(), error: null })
})

describe('AC-14009.5 readHiddenDemoTabs', () => {
  it('AC-14009.5: demo_tabs의 path, shown을 한 번 읽어 꺼 둔 탭을 돌려준다', async () => {
    expect(await readHiddenDemoTabs()).toEqual([])
    select.mockResolvedValue({ data: rows(['/patients', '/library']), error: null })
    expect(await readHiddenDemoTabs()).toEqual(['/patients', '/library', '/kakao'])
    expect(from.mock.calls).toEqual([['demo_tabs'], ['demo_tabs']])
    expect(select.mock.calls).toEqual([['path, shown'], ['path, shown']])
    expect(rpc).not.toHaveBeenCalled()
  })

  it('AC-14001.3: 로그인 정보 없이 읽는다 — 공개 열쇠로 만든 클라이언트이고 세션을 담지도 찾지도 않는다', async () => {
    await readHiddenDemoTabs()
    expect(createClient).toHaveBeenCalledExactlyOnceWith('https://fake-project.supabase.test', 'fake-anon-key', {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    const source = readFileSync(join(process.cwd(), 'src/lib/demo/tabs.server.ts'), 'utf8')
    expect(source.split('\n')[0]).toBe("import 'server-only'")
    expect([...source.matchAll(/from '([^']+)'/g)].map(([, path]) => path).sort()).toEqual(['@/components/shell/demoTabs', '@/components/shell/menu', '@/lib/supabase/env', '@supabase/supabase-js'])
    expect(source).not.toMatch(/\.(insert|update|upsert|delete|rpc|auth)\b\s*[.(]|console\./)
  })
})

describe('AC-14009.6 못 읽으면 모두 보이는 것으로 넘기지 않는다', () => {
  it.each<[string, () => void]>([
    ['답이 오류', () => select.mockResolvedValue({ data: null, error: { message: RAW } })],
    ['부르기가 던짐', () => select.mockRejectedValue(new Error(RAW))],
    ['답이 null', () => select.mockResolvedValue({ data: null, error: null })],
    ['모양 틀림', () => select.mockResolvedValue({ data: [{ path: '/stats', shown: 'yes' }], error: null })],
  ])('AC-14009.6: %s이면 DemoTabsReadError를 던진다(원래 글 없음)', async (_, arrange) => {
    arrange()
    const error = await readHiddenDemoTabs().catch((thrown: unknown) => thrown)
    expect(error).toBeInstanceOf(DemoTabsReadError)
    expect(String(error)).not.toContain('secret detail')
  })
})
