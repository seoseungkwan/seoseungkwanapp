import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DayPayload } from '@/types/payload'
import { saveBitDays } from './saveBitDays'

// 대시보드가 비트에서 읽은 날 줄을 서버에 저장 (spec dash-save REQ-13702, design.md 4절).
// 진짜 저장소 함수(readStatsMarks · saveDashDays)를 그대로 쓰고 Supabase 클라이언트만 가짜로 둔다 — 실제로 나가는 것을 본다.
// 실제 Supabase에는 붙지 않고 숫자 · 번호는 모두 지어낸 값이다
type Reply = { data: unknown; error: unknown }
type Sent = { to: string; args: unknown }

const server = vi.hoisted(() => ({
  sent: [] as { to: string; args: unknown }[],
  save: { data: true, error: null } as { data: unknown; error: unknown } | Error,
  days: [] as { day: string; partial: boolean }[],
  readError: null as unknown,
  noClient: false,
}))

vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => {
    if (server.noClient) throw new Error('설정 없음')
    return {
      rpc: async (name: string, args: unknown): Promise<Reply> => {
        server.sent.push({ to: `rpc ${name}`, args })
        if (server.save instanceof Error) throw server.save
        return server.save
      },
      from: (table: string) => {
        const asked: Record<string, unknown> = {}
        const write = (way: string) => async (args: unknown): Promise<Reply> => {
          server.sent.push({ to: `${way} ${table}`, args })
          return { data: null, error: null }
        }
        const query = {
          select: (columns: string) => Object.assign(asked, { columns }) && query,
          gte: (_: string, from: string) => Object.assign(asked, { from }) && query,
          lte: (_: string, to: string) => Object.assign(asked, { to }) && query,
          order: () => query,
          range: async (): Promise<Reply> => {
            server.sent.push({ to: `read ${table}`, args: asked })
            return { data: table === 'stats_days' ? server.days.map((row) => ({ ...row, sunap: null, onceTo: null, pickKey: null })) : [], error: server.readError }
          },
          upsert: write('upsert'),
          insert: write('insert'),
          update: write('update'),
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
type Call = { p_bit_mark: string | null; p_rows: { day: string; partial: boolean; payload: DayPayload }[] }
const calls = () => sentTo('rpc save_dash_days').map(({ args }) => args as Call)
const savedRows = () => calls().flatMap((call) => call.p_rows)
const run = (over: Partial<Parameters<typeof saveBitDays>[0]> = {}) => saveBitDays({ today: TODAY, days: READ, institutionCode: CODE, ...over })

beforeEach(() => {
  server.sent = []
  server.save = { data: true, error: null }
  server.days = []
  server.readError = null
  server.noClient = false
})

describe('saveBitDays', () => {
  it('AC-13702.1: 통계 날 줄이 없는 날과 끝나지 않은 줄인 날만 지난달 1일부터 오늘까지 보내고, 오늘은 끝나지 않은 줄 그대로다', async () => {
    server.days = [
      { day: '2026-11-01', partial: false },
      { day: '2026-12-09', partial: false },
      { day: '2026-12-10', partial: true }, // 그날 낮에 [이 기간 불러오기]로 저장한 채 남은 줄
    ]
    await run()
    expect(sentTo('read stats_days').map(({ args }) => args)).toEqual([expect.objectContaining({ from: '2026-11-01', to: TODAY })])
    expect(calls().map((call) => call.p_bit_mark)).toEqual([MARK])
    expect(savedRows().map((row) => [row.day, row.partial])).toEqual([
      ['2026-12-10', false],
      ['2026-12-11', false],
      ['2026-12-12', false],
      [TODAY, true],
    ])
    expect(savedRows().at(-1)!.payload).toEqual(day(TODAY))
  })

  it('AC-18702.3: 오늘 매출을 주면 오늘 줄에만 합계를 싣고, 나가는 곳은 그대로다(통계 매출 표에 쓰지 않는다)', async () => {
    const sales = { total: 7_290_000, pay: 4_060_000, non: 3_230_000 }
    await expect(run({ sales })).resolves.toBe(true)
    const withSales = savedRows().filter((row) => 'sales' in row)
    expect(withSales).toEqual([{ day: TODAY, partial: true, payload: day(TODAY), sales }])
    expect(savedRows().length).toBeGreaterThan(1)
    expect(new Set(server.sent.map(({ to }) => to))).toEqual(new Set(['read stats_days', 'read stats_months', 'rpc save_dash_days']))
  })

  it('AC-13702.1: 해가 바뀌어도 지난달 1일부터다', async () => {
    await run({ today: '2027-01-02', days: [day('2026-11-30'), day('2026-12-01'), day('2027-01-02')] })
    expect(savedRows().map((row) => row.day)).toEqual(['2026-12-01', '2027-01-02'])
  })

  it('AC-13702.1: 요양기관번호가 없는 비트는 표시 없음(null)으로 보낸다', async () => {
    await run({ institutionCode: null })
    expect(calls().map((call) => [call.p_bit_mark, call.p_rows.length])).toEqual([[null, 6]])
  })

  it('AC-13702.2: 끝난 통계 날 줄이 있는 날은 오늘이어도 보내지 않고, 보낼 날이 없으면 저장을 부르지 않는다', async () => {
    server.days = READ.map((row) => ({ day: row.day, partial: false }))
    await run()
    expect(calls()).toEqual([])
  })

  it('AC-13702.2: 통계 표와 올림 상태에는 쓰지 않는다 — 나가는 것은 표시 읽기 둘과 save_dash_days뿐이다', async () => {
    await run()
    expect(new Set(server.sent.map(({ to }) => to))).toEqual(new Set(['read stats_days', 'read stats_months', 'rpc save_dash_days']))
  })

  it.each<[string, () => void]>([
    ['클라이언트를 못 만듦', () => void (server.noClient = true)],
    ['저장된 날 읽기 실패', () => void (server.readError = { code: '57014' })],
  ])('AC-13702.4: %s — 던지지 않고 아무것도 보내지 않는다', async (_, breakIt) => {
    breakIt()
    await expect(run()).resolves.toBe(false)
    expect(calls()).toEqual([])
  })

  it.each<[string, () => void]>([
    ['이 병원 비트가 아님(거짓)', () => void (server.save = { data: false, error: null })],
    ['끊김', () => void (server.save = new Error('network'))],
    ['오류 답(함수 없음)', () => void (server.save = { data: null, error: { code: 'PGRST202' } })],
  ])('AC-13702.4: 저장이 %s — 던지지 않고 한 번만 보낸다', async (_, breakIt) => {
    breakIt()
    await expect(run()).resolves.toBe(false)
    expect(calls()).toHaveLength(1)
  })

  it('AC-18205.8: 다 저장했거나 저장할 것이 없으면 참으로 답한다(조용한 쪽이 끝을 알릴지 본다)', async () => {
    await expect(run()).resolves.toBe(true)
    server.sent = []
    server.days = READ.map((row) => ({ day: row.day, partial: false }))
    await expect(run()).resolves.toBe(true)
    expect(calls()).toEqual([])
  })

  it('AC-18205.4: 클라이언트를 주면(조용한 쪽의 열쇠) 데스크 표시 읽기와 저장이 모두 그 클라이언트로만 간다', async () => {
    server.noClient = true // 로그인 세션 클라이언트를 만들면 실패한다
    const sent: string[] = []
    const rows = [{ day: '2026-12-11', partial: false, has_sunap: true }]
    const client = {
      from: () => {
        throw new Error('표를 바로 읽지 않는다')
      },
      rpc: (name: string, args: unknown) => {
        sent.push(name)
        if (name === 'save_dash_days') server.sent.push({ to: `rpc ${name}`, args })
        const reply = { data: name === 'save_dash_days' ? true : name === 'desk_stats_day_marks' ? rows : [], error: null }
        const query = { order: () => query, range: async () => reply, then: (ok: (value: unknown) => unknown) => Promise.resolve(reply).then(ok) }
        return query
      },
    }
    await run({ client: client as never })
    expect(sent).toEqual(['desk_stats_day_marks', 'desk_stats_month_marks', 'save_dash_days'])
    expect(savedRows().map((row) => row.day)).not.toContain('2026-12-11')
    expect(savedRows().map((row) => row.day)).toContain(TODAY)
  })

  it('AC-13702.5: 저장이 나가도 요양기관번호 글자는 없고, 날 줄은 정해 둔 칸뿐이다', async () => {
    await run()
    expect(savedRows()).toHaveLength(6)
    const keys = new Set(savedRows().flatMap((row) => [...Object.keys(row), ...Object.keys(row.payload)]))
    expect([...keys].sort()).toEqual(['day', 'groups', 'partial', 'payload', 'quality', 'revisit', 'rx', 'schemaVersion', 'totals'])
    const out = JSON.stringify(server.sent)
    expect(out).toContain(MARK)
    expect(out.split(MARK).join('')).not.toContain(CODE)
  })

  it('AC-13702.5: 정해 둔 칸 밖(차트번호 · 이름)이 든 줄이 있으면 그 줄도 다른 줄도 보내지 않는다', async () => {
    await run({ days: [day('2026-12-12'), { ...day(TODAY), chart: '000123', name: '가상환자01' } as unknown as DayPayload] })
    expect(calls()).toEqual([])
    for (const never of ['000123', '가상환자01']) expect(JSON.stringify(server.sent)).not.toContain(never)
  })
})
