import { describe, expect, it, vi } from 'vitest'
import type { KeyClient } from '@/lib/storage/keyClient'
import { keyAccess } from './keyAccess'

// 조용한 쪽의 올리기 길 (specs/quiet-upload REQ-18205). 데스크 저장 코드를 열쇠 클라이언트로 돌린다. 실제 Supabase에 붙지 않는다
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => {
    throw new Error('로그인 세션을 쓰면 안 된다')
  },
}))

const TAB = '30000000-0000-4000-8000-000000000001'
const GROUP = '10000000-0000-4000-8000-0000000000a1'
const TABLES: Record<string, unknown[]> = {
  stats_rx_groups: [{ id: GROUP, name: '주사', codes: ['A1'], out_codes: null, cond: null, sort_order: 0 }],
  sunap_settings: [{ block_group: GROUP, pt_group: GROUP }],
  stats_rx_picks: [{ code: 'B2', name: '가상 처방' }],
  stats_doctor_lines: [],
  stats_stay_codes: [],
}
function clientOf(hasAppts: boolean, over: Record<string, unknown> = {}) {
  const calls: [string, unknown][] = []
  const builder = (reply: { data: unknown; error: unknown }) => {
    const query = {
      select: () => query,
      order: () => query,
      range: () => Promise.resolve(reply),
      maybeSingle: () => Promise.resolve({ ...reply, data: (reply.data as unknown[])[0] ?? null }),
      then: (ok: (value: unknown) => unknown, bad: (reason: unknown) => unknown) => Promise.resolve(reply).then(ok, bad),
    }
    return query
  }
  const client = {
    rpc: (name: string, args?: unknown) => {
      calls.push([name, args])
      return builder({ data: name in over ? over[name] : name === 'auto_upload_inj_group' ? null : [], error: null })
    },
    from: (table: string) => builder(table in TABLES ? { data: TABLES[table], error: null } : { data: null, error: { code: '42501' } }),
    flags: () => Promise.resolve({ hasAppts, todayFresh: false }),
  }
  return { client: client as unknown as KeyClient, calls }
}

describe('keyAccess', () => {
  it('AC-18205.4: 계획 · 잡기 · 표시 · 저장 · 알리기가 모두 준 클라이언트로만 간다(로그인 세션 없음)', async () => {
    const { client, calls } = clientOf(false, { desk_upload_plan: [{ months: 2, through_day: '2026-12-01' }], desk_claim_upload: true })
    const { access } = await keyAccess(client)
    expect(await access.readPlan()).toEqual({ months: 2, throughDay: '2026-12-01' })
    expect(await access.claim(TAB, null)).toBe(true)
    await access.report(TAB, { through: null, filledFrom: null, error: null, done: true })
    expect(await access.readSalesMarks('2026-12-01', '2026-12-02')).toEqual([])
    expect(await access.readCoverage({ from: '2026-12-01', to: '2026-12-02' })).toEqual([])
    expect(await access.readStatsMarks('2026-12-01', '2026-12-02')).toEqual({ days: [], months: [] })
    expect(await access.readInjMarks('2026-12-01', '2026-12-02')).toEqual([])
    expect(await access.readSnapshotMarks!()).toEqual([])
    expect(await access.readDoctorLines!()).toEqual([])
    expect(await access.readStayCodes!()).toEqual([])
    expect(await access.readAppts!('2026-12-01', '2026-12-02')).toEqual([])
    await access.saveStats({ months: [], days: [], covered: { from: '2026-12-01', to: '2026-12-02' }, source: 'bit' } as never)
    await access.saveRevenue({ from: '2026-12-01', to: '2026-12-01' }, { days: [], dayCodes: null } as never)
    const names = calls.map(([name]) => name)
    for (const name of ['desk_upload_plan', 'desk_claim_upload', 'desk_report_upload', 'desk_sales_marks', 'desk_sales_qty_marks', 'desk_stats_coverage', 'desk_stats_day_marks', 'desk_stats_month_marks', 'desk_inj_week_marks', 'desk_snapshot_marks', 'desk_add_stats_coverage', 'desk_save_revenue_range']) expect(names).toContain(name)
  })

  it('AC-18205.2: 설정에서 처방 묶음 · Block과 물리치료 · 저장 묶음 · 고른 처방을 지금 저절로 올리기와 같은 규칙으로 만든다', async () => {
    const { readGroups } = await keyAccess(clientOf(false).client)
    const groups = await readGroups()
    expect(groups.rx.map((group) => group.codes)).toEqual([['A1']])
    expect(groups.sunap).not.toBeNull()
    expect(groups.inj?.name).toBe('주사')
    expect(groups.picks?.codes).toEqual(['B2'])
  })

  it('AC-18205.6: 예약 탭을 쓰는 병원이면 통째 저장 칸이 없어 그 일을 로그인한 PC에 남긴다', async () => {
    const { access } = await keyAccess(clientOf(true).client)
    expect([access.readSnapshotMarks, access.readDoctorLines, access.saveSnapshots]).toEqual([undefined, undefined, undefined])
    expect(access.saveStats).toBeTypeOf('function')
  })
})
