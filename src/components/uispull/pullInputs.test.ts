import { beforeEach, describe, expect, it, vi } from 'vitest'
import { INJECTION_DEFAULTS, injectionsPayload } from '@/lib/patients/injections'
import { readOnly } from '@/lib/storage/keyClient'
import { uisKeyClient } from '@/lib/storage/uisKeyClient'
import { readPullCodes } from './pullInputs'

// 불러오기에서 읽을 처방 코드 목록(spec uis-helper AC-18108.6). 진짜 저장소 코드에 가짜 표(로그인 길)와 가짜 열쇠 답(조용한 길)만 넣는다. 코드 · 이름은 지어낸 값이다

type Rows = Record<string, unknown>[]
const fake = vi.hoisted(() => ({ tables: {} as Record<string, unknown>, settings: null as unknown, browser: 0, stock: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => {
    fake.browser += 1
    return { from: (table: string) => readOnly(() => Promise.resolve((table in fake.tables ? fake.tables[table] : []) as Rows | null)) }
  },
}))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: fake.stock }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc: async () => ({ data: fake.settings, error: null }) }) }))
vi.mock('@/lib/supabase/env', () => ({ supabaseEnv: () => ({ url: 'https://fake.example', anonKey: 'anon-fake' }) }))

const GROUP = { id: '10000000-0000-4000-8000-0000000000a1', name: '가짜 주사', codes: ['a1'], out_codes: [], cond: [], sort_order: 0 }
const SHOTS = [
  { ...INJECTION_DEFAULTS[0]!, codes: [{ code: 'KA10', name: '가짜 연골' }, { code: 'A1', name: '' }] },
  { ...INJECTION_DEFAULTS[1]!, enabled: false, codes: [{ code: 'VD20', name: '가짜 비타민' }] },
]
const KEYED = { pair: 'c'.repeat(64), rx_groups: [GROUP], sunap: null, picks: [], lines: [], stay: [], stock_codes: ['D4'], injection_codes: null as string[] | null }
const quietCodes = async () => {
  const client = uisKeyClient('e'.repeat(64))
  return readPullCodes({ client, stockCodes: (await client.settings()).stockCodes })
}

beforeEach(() => {
  fake.tables = { stats_rx_groups: [GROUP] }
  fake.settings = KEYED
  fake.browser = 0
  fake.stock.mockReset().mockResolvedValue({ items: [{ bitCode: 'D4' }, { bitCode: null }] })
})

describe('AC-18108.6 앱이 쓰는 처방 코드', () => {
  it('AC-18108.6: 로그인 길은 정기 주사 설정의 코드도 넣는다(꺼 둔 주사도, 겹치면 한 번만)', async () => {
    fake.tables.injection_settings = [{ items: injectionsPayload(SHOTS) }]
    expect((await readPullCodes()).sort()).toEqual(['A1', 'D4', 'KA10', 'VD20'])
  })

  it('AC-18108.6: 정기 주사 설정을 저장한 적이 없으면 환자 탭과 같은 기본 주사의 코드다', async () => {
    expect((await readPullCodes()).sort()).toEqual(['A1', 'A32', 'A49', 'D4'])
  })

  it('AC-18108.6: 정기 주사 설정을 못 읽으면 모자란 목록으로 받지 않고 던진다', async () => {
    for (const broken of [null, [{ items: { v: 9 } }]]) {
      fake.tables.injection_settings = broken
      await expect(readPullCodes()).rejects.toThrow()
    }
  })

  it('AC-18108.6 · AC-18118.2: 조용한 길(열쇠)도 같다: 저장한 코드 · 저장한 적 없으면 기본 주사 · 다 지웠으면 없음. 로그인은 쓰지 않는다', async () => {
    expect((await quietCodes()).sort()).toEqual(['A1', 'A32', 'A49', 'D4'])
    fake.settings = { ...KEYED, injection_codes: ['KA10', 'VD20'] }
    expect((await quietCodes()).sort()).toEqual(['A1', 'D4', 'KA10', 'VD20'])
    fake.settings = { ...KEYED, injection_codes: [] }
    expect((await quietCodes()).sort()).toEqual(['A1', 'D4'])
    expect([fake.browser, fake.stock.mock.calls.length]).toEqual([0, 0])
  })
})
