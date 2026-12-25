import { beforeEach, describe, expect, it, vi } from 'vitest'
import { uisKeyClient } from './uisKeyClient'

// 의사랑 열쇠로만 말하는 저장소 (specs/uis-helper AC-18118.2 · AC-18118.8). 실제 Supabase에 붙지 않는다
const { createClient, rpc } = vi.hoisted(() => {
  const rpc = vi.fn()
  return { rpc, createClient: vi.fn(() => ({ rpc })) }
})
vi.mock('@supabase/supabase-js', () => ({ createClient }))
vi.mock('@/lib/supabase/env', () => ({ supabaseEnv: () => ({ url: 'https://fake.example', anonKey: 'anon-fake' }) }))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => {
    throw new Error('로그인 세션을 쓰면 안 된다')
  },
}))

const KEY = 'e'.repeat(64)
const PAIR = 'c'.repeat(64)
const SETTINGS = { pair: PAIR, rx_groups: [{ id: 'g1' }], sunap: null, picks: [{ code: 'A', name: '가상' }], lines: [], stay: [], stock_codes: ['D4', 'E5'], injection_codes: ['A49'] }
const reply = (data: unknown, error: unknown = null) => rpc.mockImplementation(() => Promise.resolve({ data, error }))

beforeEach(() => {
  createClient.mockClear()
  rpc.mockReset()
  reply(SETTINGS)
})

describe('uisKeyClient', () => {
  it('AC-18118.2: 세션 없는 클라이언트로 말하고, 설정은 한 번만 읽어 짝 값 · 재고 코드 · 정기 주사 코드 · 설정 표에 답한다', async () => {
    const client = uisKeyClient(KEY)
    expect(createClient.mock.calls).toEqual([['https://fake.example', 'anon-fake', { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }]])
    expect(await client.settings()).toEqual({ pair: PAIR, stockCodes: ['D4', 'E5'], injectionCodes: ['A49'] })
    expect((await client.from('stats_rx_groups').select('id').order('sort_order')).data).toEqual(SETTINGS.rx_groups)
    expect((await client.from('sunap_settings').select('x').maybeSingle()).data).toBeNull()
    expect((await client.from('stats_rx_picks').select('x').order('o').range(0, 999)).data).toEqual(SETTINGS.picks)
    expect(rpc.mock.calls).toEqual([['uis_key_settings', { p_key: KEY }]])
  })

  it('AC-18118.8: 저장은 묶음 다섯만 열쇠 함수로 보낸다. 열쇠는 본문에만', async () => {
    const client = uisKeyClient(KEY)
    reply(null)
    const row = { day: '2026-12-21' }
    for (const table of ['stats_days', 'uis_periods', 'stats_snapshots']) expect((await client.from(table).upsert([row], { onConflict: 'x' })).error).toBeNull()
    expect((await client.from('stats_coverage').insert({ from_day: 'a', to_day: 'b' })).error).toBeNull()
    expect((await client.rpc('save_revenue_range', { p_from: 'a', p_to: 'a', p_days: [row], p_day_codes: null })).error).toBeNull()
    expect(rpc.mock.calls).toEqual([
      ['uis_key_save', { p_key: KEY, p_part: 'days', p_rows: [row] }],
      ['uis_key_save', { p_key: KEY, p_part: 'periods', p_rows: [row] }],
      ['uis_key_save', { p_key: KEY, p_part: 'snapshots', p_rows: [row] }],
      ['uis_key_save', { p_key: KEY, p_part: 'cover', p_rows: [{ from_day: 'a', to_day: 'b' }] }],
      ['uis_key_save', { p_key: KEY, p_part: 'revenue', p_rows: [row] }],
    ])
  })

  it('AC-18118.8: 그 밖의 표 · 함수 · 처방 줄 든 매출은 보내지 않고 거절한다', async () => {
    const client = uisKeyClient(KEY)
    for (const table of ['uis_spans', 'hospitals', 'calendar_appts', 'stats_days']) expect((await client.from(table).select('*')).error).toBeTruthy()
    for (const table of ['uis_spans', 'stats_rx_groups', 'stats_months']) expect((client.from(table) as unknown as Record<string, unknown>).upsert).toBeUndefined()
    for (const name of ['save_uis_spans', 'issue_upload_key', 'admin_rows']) expect((await client.rpc(name, {})).error).toBeTruthy()
    expect((await client.rpc('save_revenue_range', { p_days: [{}], p_day_codes: [{}] })).error).toBeTruthy()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('AC-20504.4: 도우미 판 적기는 열쇠와 판 번호만 실어 보낸다. 로그인한 쪽 함수는 보내지 않고 거절한다', async () => {
    const client = uisKeyClient(KEY)
    reply(null)
    expect((await client.rpc('uis_key_helper_seen', { p_version: '1.2.0', p_hospital_id: 'x' })).error).toBeNull()
    expect(rpc.mock.calls).toEqual([['uis_key_helper_seen', { p_key: KEY, p_version: '1.2.0' }]])
    for (const name of ['note_uis_helper_seen', 'key_helper_seen']) expect((await client.rpc(name, { p_version: '1.2.0' })).error).toBeTruthy()
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('AC-18108.6: 정기 주사 설정을 저장한 적이 없으면(null) 빈 목록이 아니라 null로 알린다', async () => {
    reply({ ...SETTINGS, injection_codes: null })
    expect(await uisKeyClient(KEY).settings()).toMatchObject({ injectionCodes: null })
  })

  it('AC-18118.2: 거절되거나 모양이 틀리면 던지고, 설정 읽기도 실패다', async () => {
    for (const [data, error] of [[null, { code: '42501' }], [[], null], [{ ...SETTINGS, pair: 'x' }, null], [{ ...SETTINGS, stock_codes: [1] }, null], [{ ...SETTINGS, injection_codes: [1] }, null], [{ ...SETTINGS, injection_codes: undefined }, null]] as const) {
      reply(data, error)
      const client = uisKeyClient(KEY)
      await expect(client.settings()).rejects.toThrow()
      expect((await client.from('stats_rx_groups').select('id').order('x')).error).toBeTruthy()
    }
  })
})
