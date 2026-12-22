import { beforeEach, describe, expect, it, vi } from 'vitest'
import { keyClient } from './keyClient'

// 열쇠로만 말하는 저장소 (specs/quiet-upload REQ-18205 AC-18205.4, design.md 4절). 실제 Supabase에 붙지 않는다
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
const SETTINGS = {
  rx_groups: [{ id: 'g1' }, { id: 'g2' }],
  sunap: { block_group: 'g1', pt_group: null },
  inj_group: '10000000-0000-4000-8000-0000000000a1',
  picks: [{ code: 'A', name: '가상' }],
  lines: [],
  stay: [{ kind: 'view', code: 'B' }],
  has_appts: true,
  today_fresh: false,
  today_new: false,
}
const settings = (reply: unknown) => rpc.mockImplementation((name: string) => (name === 'key_upload_settings' ? Promise.resolve(reply) : `답:${name}`))

beforeEach(() => {
  createClient.mockClear()
  rpc.mockReset()
  settings({ data: SETTINGS, error: null })
})

describe('keyClient', () => {
  it('AC-18205.4: 세션을 읽지도 저장하지도 않는 클라이언트로 말한다', () => {
    keyClient(KEY)
    expect(createClient.mock.calls).toEqual([['https://fake.example', 'anon-fake', { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }]])
  })

  it('AC-18205.4: 데스크 함수와 대시보드 날 줄 저장은 열쇠 함수로 바꿔 열쇠를 본문에 싣고, 그 밖의 함수는 보내지 않고 거절한다', async () => {
    const client = keyClient(KEY)
    expect(client.rpc('desk_claim_upload', { p_tab: 't', p_bit_mark: null })).toBe('답:key_claim_upload')
    expect(client.rpc('desk_upload_plan')).toBe('답:key_upload_plan')
    expect(client.rpc('save_dash_days', { p_rows: [] })).toBe('답:key_save_dash_days')
    expect(rpc.mock.calls).toEqual([
      ['key_claim_upload', { p_tab: 't', p_bit_mark: null, p_key: KEY }],
      ['key_upload_plan', { p_key: KEY }],
      ['key_save_dash_days', { p_rows: [], p_key: KEY }],
    ])
    rpc.mockClear()
    for (const name of ['issue_upload_key', 'my_auto_upload_plan', 'admin_hospitals', 'save_revenue_range']) expect((await client.rpc(name)).error).toBeTruthy()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('AC-18402.4: 도우미 판 적기(key_helper_seen)는 이름 그대로 열쇠를 실어 보낸다. 로그인한 쪽 함수는 보내지 않는다', async () => {
    const client = keyClient(KEY)
    expect(client.rpc('key_helper_seen', { p_version: '0.30.0' })).toBe('답:key_helper_seen')
    expect(rpc.mock.calls).toEqual([['key_helper_seen', { p_version: '0.30.0', p_key: KEY }]])
    expect((await client.rpc('note_helper_seen', { p_version: '0.30.0', p_bit_mark: null })).error).toBeTruthy()
    expect((await client.rpc('key_upload_plan')).error).toBeTruthy()
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('AC-18205.4: 설정 표 다섯과 고른 묶음은 설정 묶음 한 번 읽기에서 답하고, 다른 표는 보내지 않고 거절한다', async () => {
    const client = keyClient(KEY)
    expect((await client.from('stats_rx_groups').select('id').order('sort_order')).data).toEqual(SETTINGS.rx_groups)
    expect((await client.from('stats_rx_groups').select('id').range(1, 1000)).data).toEqual([{ id: 'g2' }])
    expect((await client.from('sunap_settings').select('x').maybeSingle()).data).toEqual(SETTINGS.sunap)
    expect((await client.from('stats_rx_picks').select('x').order('o').range(0, 999)).data).toEqual(SETTINGS.picks)
    expect((await client.from('stats_doctor_lines').select('x').order('o').range(0, 999)).data).toEqual([])
    expect((await client.from('stats_stay_codes').select('x').order('o').range(0, 999)).data).toEqual(SETTINGS.stay)
    expect(await client.rpc('auto_upload_inj_group')).toEqual({ data: SETTINGS.inj_group, error: null })
    expect(await client.flags()).toEqual({ hasAppts: true, todayFresh: false, todayNew: false })
    expect(rpc.mock.calls).toEqual([['key_upload_settings', { p_key: KEY }]])
    for (const table of ['calendar_appts', 'stats_days', 'hospitals']) expect((await client.from(table).select('*')).error).toBeTruthy()
    expect(client.from('stats_rx_groups')).not.toHaveProperty('insert')
  })

  it('AC-18205.4: 설정 줄이 없는 병원은 빈 설정이고, 설정을 못 읽거나 모양이 틀리면 그 읽기가 실패한다', async () => {
    settings({ data: { ...SETTINGS, sunap: null, inj_group: null, has_appts: false, today_fresh: true, today_new: true }, error: null })
    const empty = keyClient(KEY)
    expect((await empty.from('sunap_settings').select('x').maybeSingle()).data).toBeNull()
    expect(await empty.rpc('auto_upload_inj_group')).toEqual({ data: null, error: null })
    expect(await empty.flags()).toEqual({ hasAppts: false, todayFresh: true, todayNew: true })
    for (const reply of [{ data: null, error: { code: '42501' } }, { data: [], error: null }, { data: { ...SETTINGS, has_appts: 'yes' }, error: null }]) {
      settings(reply)
      const client = keyClient(KEY)
      expect((await client.from('stats_rx_groups').select('id').order('x')).error).toBeTruthy()
      expect((await client.rpc('auto_upload_inj_group')).error).toBeTruthy()
      await expect(client.flags()).rejects.toThrow()
    }
  })
})
