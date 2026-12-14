import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DayPayload } from '@/types/payload'
import { saveBitDays } from './saveBitDays'

// 대시보드가 비트에서 읽은 날 줄을 서버에 저장 (spec dash-save REQ-13702, design.md 3절).
// 진짜 저장소 함수(isMyBit · readStatsMarks · saveStats)를 그대로 쓰고 Supabase 클라이언트만 가짜로 둔다 — 실제로 나가는 것을 본다.
// 실제 Supabase에는 붙지 않고 숫자 · 번호는 모두 지어낸 값이다
type Reply = { data: unknown; error: unknown }
type Sent = { to: string; args: unknown }

const server = vi.hoisted(() => ({
  sent: [] as { to: string; args: unknown }[],
  same: { data: true, error: null } as { data: unknown; error: unknown } | Error,
  days: [] as { day: string; partial: boolean }[],
  readError: null as unknown,
  saveError: null as unknown,
  noClient: false,
}))

vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => {
    if (server.noClient) throw new Error('설정 없음')
    return {
      rpc: async (name: string, args: unknown): Promise<Reply> => {
        server.sent.push({ to: `rpc ${name}`, args })
        if (server.same instanceof Error) throw server.same
        return server.same
      },
      from: (table: string) => {
        const asked: Record<string, unknown> = {}
        const query = {
          select: (columns: string) => Object.assign(asked, { columns }) && query,
          gte: (_: string, from: string) => Object.assign(asked, { from }) && query,
          lte: (_: string, to: string) => Object.assign(asked, { to }) && query,
          order: () => query,
          range: async (): Promise<Reply> => {
            server.sent.push({ to: `read ${table}`, args: asked })
            return { data: table === 'stats_days' ? server.days.map((row) => ({ ...row, sunap: null, onceTo: null, pickKey: null })) : [], error: server.readError }
          },
          upsert: async (rows: unknown, options: unknown): Promise<Reply> => {
            server.sent.push({ to: `save ${table}`, args: { rows, options } })
            return { data: null, error: server.saveError }
          },
          insert: async (rows: unknown): Promise<Reply> => {
            server.sent.push({ to: `save ${table}`, args: rows })
            return { data: null, error: null }
          },
        }
        return query
      },
    }
  },
}))

const TODAY = '2026-12-14'
const CODE = '12345678'
const MARK = createHash('sha256').update(CODE).digest('hex')

const day = (ymd: string, patients = 20): DayPayload => {
  const partial = ymd === TODAY
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial,
    totals: { patients, newPatients: 3, returning: patients - 3, unknown: 0 },
    rx: [],
    groups: [],
    revisit: partial
      ? { cohort: 3, within7: null, within14: null, within30: null, after30: null }
      : { cohort: 3, within7: 0, within14: 0, within30: null, after30: null },
  }
}
const READ = ['2026-09-05', '2026-10-31', '2026-11-01', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', TODAY].map((ymd) => day(ymd))

const sentTo = (to: string): Sent[] => server.sent.filter((one) => one.to === to)
type SavedRow = { day: string; partial: boolean; source: string; payload: DayPayload }
const savedRows = () => sentTo('save stats_days').flatMap(({ args }) => (args as { rows: SavedRow[] }).rows)
const run = (over: Partial<Parameters<typeof saveBitDays>[0]> = {}) => saveBitDays({ today: TODAY, days: READ, institutionCode: CODE, ...over })

beforeEach(() => {
  server.sent = []
  server.same = { data: true, error: null }
  server.days = []
  server.readError = null
  server.saveError = null
  server.noClient = false
})

describe('saveBitDays', () => {
  it('AC-13702.1: 서버에 줄이 없는 날과 끝나지 않은 줄인 날만 지난달 1일부터 오늘까지 저장하고, 오늘은 끝나지 않은 줄 그대로다', async () => {
    server.days = [
      { day: '2026-11-01', partial: false },
      { day: '2026-12-09', partial: false },
      { day: '2026-12-10', partial: true }, // 그날 낮에 저장한 채 남은 줄
    ]
    await run()
    expect(sentTo('read stats_days').map(({ args }) => args)).toEqual([expect.objectContaining({ from: '2026-11-01', to: TODAY })])
    expect(savedRows().map((row) => [row.day, row.partial, row.source])).toEqual([
      ['2026-12-10', false, 'bit'],
      ['2026-12-11', false, 'bit'],
      ['2026-12-12', false, 'bit'],
      [TODAY, true, 'bit'],
    ])
    expect(savedRows().at(-1)!.payload).toEqual(day(TODAY))
  })

  it('AC-13702.1: 해가 바뀌어도 지난달 1일부터다', async () => {
    await run({ today: '2027-01-02', days: [day('2026-11-30'), day('2026-12-01'), day('2027-01-02')] })
    expect(savedRows().map((row) => row.day)).toEqual(['2026-12-01', '2027-01-02'])
  })

  it('AC-13702.1: 저장해 둔 오늘의 끝나지 않은 줄은 새로 읽은 숫자로 바꾼다', async () => {
    server.days = READ.map((row) => ({ day: row.day, partial: row.day === TODAY }))
    await run({ days: [...READ.slice(0, -1), day(TODAY, 33)] })
    expect(savedRows().map((row) => [row.day, row.payload.totals.patients])).toEqual([[TODAY, 33]])
  })

  it('AC-13702.2: 끝난 줄이 있는 날은 오늘이어도 보내지 않고, 보낼 날이 없으면 저장을 부르지 않는다', async () => {
    server.days = READ.map((row) => ({ day: row.day, partial: false }))
    await run()
    expect(server.sent.filter(({ to }) => to.startsWith('save'))).toEqual([])
  })

  it('AC-13702.2: 달 줄 · 덮은 기간 · 올림 상태는 보내지 않는다', async () => {
    await run()
    expect(new Set(server.sent.map(({ to }) => to))).toEqual(new Set(['rpc is_my_bit', 'read stats_days', 'read stats_months', 'save stats_days']))
  })

  it('AC-13702.3: 이 병원 비트가 아니면 저장된 것도 읽지 않고 아무것도 저장하지 않는다', async () => {
    server.same = { data: false, error: null }
    await run()
    expect(server.sent).toEqual([{ to: 'rpc is_my_bit', args: { p_bit_mark: MARK } }])
  })

  it('AC-13702.3: 요양기관번호가 없는 비트는 표시 없음(null)으로 묻는다', async () => {
    await run({ institutionCode: null })
    expect(sentTo('rpc is_my_bit')).toEqual([{ to: 'rpc is_my_bit', args: { p_bit_mark: null } }])
    expect(savedRows()).not.toEqual([])
  })

  it.each<[string, () => void]>([
    ['클라이언트를 못 만듦', () => void (server.noClient = true)],
    ['묻기가 끊김', () => void (server.same = new Error('network'))],
    ['묻기 오류 답(함수 없음)', () => void (server.same = { data: null, error: { code: 'PGRST202' } })],
    ['답이 참 · 거짓이 아님', () => void (server.same = { data: 'true', error: null })],
    ['저장된 날 읽기 실패', () => void (server.readError = { code: '57014' })],
  ])('AC-13702.4: %s — 던지지 않고 저장하지 않으며 다시 부르지 않는다', async (_, breakIt) => {
    breakIt()
    await expect(run()).resolves.toBeUndefined()
    expect(server.sent.filter(({ to }) => to.startsWith('save'))).toEqual([])
    expect(sentTo('rpc is_my_bit').length).toBeLessThanOrEqual(1)
  })

  it('AC-13702.4: 저장이 실패해도 던지지 않고 한 번만 보낸다', async () => {
    server.saveError = { code: '57014' }
    await expect(run()).resolves.toBeUndefined()
    expect(sentTo('save stats_days')).toHaveLength(1)
  })

  it('AC-13702.5: 나가는 요청 어디에도 요양기관번호 글자가 없고, 날 줄은 정해 둔 칸뿐이다', async () => {
    await run({ days: [{ ...day(TODAY), chart: '000123', name: '가상환자01' } as unknown as DayPayload] })
    const out = JSON.stringify(server.sent)
    expect(out).toContain(MARK)
    for (const never of [CODE, '000123', '가상환자01']) expect(out.split(MARK).join('')).not.toContain(never)
  })
})
