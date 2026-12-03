import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SnapshotKey, SnapshotRow, SnapshotSpan } from '@/types/snapshot'
import { readSnapshotMarks, readSnapshots, saveSnapshots, SnapshotStoreError } from './snapshots'

// 통계 통째 저장본 저장·읽기(spec stats-snapshot AC-4202.9). 실제 Supabase에 붙지 않는다 — 가짜 클라이언트가 어느 표·함수에
// 어떤 줄·인자가 나갔는지 적어 두고, 읽기는 받은 조건대로 걸러 돌려준다. 권한·제약·트리거는 supabase/statsSnapshots.rls.test.ts가 증명한다.
// 숫자·시각은 모두 지어낸 값이다
const { supabaseBrowser } = vi.hoisted(() => ({ supabaseBrowser: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

beforeEach(() => {
  supabaseBrowser.mockReset()
})

const TABLE = 'stats_snapshots'
const RAW = 'permission denied for table stats_snapshots (secret detail)' // 서버 답에 섞여 온 글자. 옮겨지면 안 된다
const SERVER_MAX_ROWS = 1000
const SIG = 's0123456789abcdef'
const SAVED_AT = '2026-12-02T23:52:00.123456+00:00'
const SPAN: SnapshotSpan = { from: '2026-11-03', to: '2026-12-02', prevFrom: '2026-10-04', prevTo: '2026-11-02' }
const ALL_SPAN: SnapshotSpan = { from: '2026-06-01', to: '2026-12-02', prevFrom: null, prevTo: null }

const splitRow = (key: SnapshotKey = 'q30d'): SnapshotRow => ({ key, part: 'split', asOf: '2026-12-02', span: { ...SPAN }, sig: SIG, body: { v: 1, split: null } })
const wideRow = (): SnapshotRow => ({ key: 'all', part: 'wide', asOf: '2026-12-02', span: { ...ALL_SPAN }, sig: SIG, body: { v: 1, dropoff: null, values: null } })
const badRow = (): SnapshotRow => ({ ...splitRow(), sig: 'bad' })

// 표 줄 모양(snake_case)
const stored = (row: SnapshotRow, updatedAt = SAVED_AT) => ({
  period_key: row.key,
  part: row.part,
  as_of: row.asOf,
  span: row.span,
  sig: row.sig,
  body: row.body,
  updated_at: updatedAt,
})
const sent = (row: SnapshotRow) => ({ period_key: row.key, part: row.part, as_of: row.asOf, span: row.span, sig: row.sig, body: row.body })

// ── 가짜 Supabase ──
type Stored = Record<string, unknown>
type Call =
  | { op: 'upsert'; table: string; rows: Stored[]; options: unknown }
  | { op: 'select'; table: string; columns: string; ins: [string, unknown[]][]; orders: [string, unknown][]; range: [number, number] | null }
  | { op: 'rpc'; fn: string; args: unknown }
type Answer = 'error' | 'throw' | 'not-a-list' | null
type Setup = { rows?: Stored[]; deskMarks?: unknown; fail?: (call: Call) => Answer }

function fakeClient({ rows = [], deskMarks = [], fail = () => null }: Setup = {}) {
  const calls: Call[] = []
  const answer = (call: Call, data: () => unknown) => ({
    then(ok: (value: unknown) => unknown, no: (reason: unknown) => unknown) {
      return Promise.resolve()
        .then(() => {
          calls.push(call)
          const how = fail(call)
          if (how === 'throw') throw new Error(RAW)
          if (how === 'error') return { data: null, error: { message: RAW } }
          if (how === 'not-a-list') return { data: { rows: [] }, error: null }
          return { data: data(), error: null }
        })
        .then(ok, no)
    },
  })
  const read = (table: string, columns: string) => {
    const call: Extract<Call, { op: 'select' }> = { op: 'select', table, columns, ins: [], orders: [], range: null }
    const data = () => {
      const kept = rows.filter((one) => call.ins.every(([column, values]) => values.includes(one[column])))
      const [start, end] = call.range ?? [0, SERVER_MAX_ROWS - 1]
      const names = columns.split(',').map((name) => name.trim())
      return kept.slice(start, Math.min(end + 1, start + SERVER_MAX_ROWS)).map((one) => Object.fromEntries(names.map((name) => [name, one[name]])))
    }
    const builder = {
      in(column: string, values: unknown[]) {
        call.ins.push([column, values])
        return builder
      },
      order(column: string, options?: unknown) {
        call.orders.push([column, options])
        return builder
      },
      range(start: number, end: number) {
        call.range = [start, end]
        return builder
      },
      ...answer(call, data),
    }
    return builder
  }
  const from = (table: string) => ({
    upsert: (sentRows: Stored[], options?: unknown) => answer({ op: 'upsert', table, rows: sentRows, options }, () => null),
    select: (columns: string) => read(table, columns),
  })
  const rpc = (fn: string, args?: unknown) => answer({ op: 'rpc', fn, args }, () => (fn === 'desk_snapshot_marks' ? deskMarks : null))
  return { client: { from, rpc } as never, calls }
}

async function caught(work: Promise<unknown>): Promise<SnapshotStoreError> {
  try {
    await work
  } catch (error) {
    expect(error).toBeInstanceOf(SnapshotStoreError)
    const failure = error as SnapshotStoreError
    expect(failure.message).not.toContain(RAW)
    expect(String(failure)).not.toContain('secret')
    expect(failure.cause).toBeUndefined()
    return failure
  }
  throw new Error('던지지 않았어요')
}

describe('AC-4202.9 saveSnapshots', () => {
  it('AC-4202.9 원장은 stats_snapshots에 hospital_id,period_key,part로 upsert하고 칸은 여섯뿐이다', async () => {
    const { client, calls } = fakeClient()
    const rows = [splitRow(), wideRow()]
    await expect(saveSnapshots(rows, undefined, { client })).resolves.toEqual({ saved: 2 })
    expect(calls).toEqual([{ op: 'upsert', table: TABLE, rows: rows.map(sent), options: { onConflict: 'hospital_id,period_key,part' } }])
    const upsert = calls[0] as Extract<Call, { op: 'upsert' }>
    for (const one of upsert.rows) expect(Object.keys(one).sort()).toEqual(['as_of', 'body', 'part', 'period_key', 'sig', 'span'])
    expect(upsert.rows[0]!.body).not.toBe(rows[0]!.body) // 검사한 새 몸을 보낸다
  })

  it('AC-4202.9 데스크(desk: true)는 표에 쓰지 않고 desk_upsert_snapshots에 p_rows로 한 번에 보낸다', async () => {
    const { client, calls } = fakeClient()
    const rows = [splitRow(), wideRow()]
    await expect(saveSnapshots(rows, { desk: true }, { client })).resolves.toEqual({ saved: 2 })
    expect(calls).toEqual([{ op: 'rpc', fn: 'desk_upsert_snapshots', args: { p_rows: rows.map(sent) } }])
  })

  it.each([false, true])('AC-4202.9 줄 하나라도 검사에 걸리면 보내지 않고 E-STATS-SAVE-FAILED(desk %s)', async (desk) => {
    const { client, calls } = fakeClient()
    const failure = await caught(saveSnapshots([splitRow(), badRow()], { desk }, { client }))
    expect(failure.code).toBe('E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])
  })

  it.each(['error', 'throw'] as const)('AC-4202.9 서버 실패(%s)는 E-STATS-SAVE-FAILED이고 서버 글은 옮기지 않는다', async (how) => {
    const { client } = fakeClient({ fail: () => how })
    expect((await caught(saveSnapshots([splitRow()], undefined, { client }))).code).toBe('E-STATS-SAVE-FAILED')
    expect((await caught(saveSnapshots([splitRow()], { desk: true }, { client }))).code).toBe('E-STATS-SAVE-FAILED')
  })

  it('AC-4202.9 줄이 없으면 요청 없이 { saved: 0 }', async () => {
    await expect(saveSnapshots([])).resolves.toEqual({ saved: 0 })
    expect(supabaseBrowser).not.toHaveBeenCalled()
  })

  it('AC-4202.9 client를 주지 않으면 supabaseBrowser()로 보낸다', async () => {
    const fake = fakeClient()
    supabaseBrowser.mockImplementation(() => fake.client)
    await saveSnapshots([splitRow()])
    expect(fake.calls).toHaveLength(1)
  })
})

describe('AC-4202.9 readSnapshots', () => {
  it('AC-4202.9 그 열쇠들의 줄을 골라 검사를 지난 줄만 updatedAt과 함께 준다', async () => {
    const { client, calls } = fakeClient({ rows: [stored(splitRow()), stored(splitRow('q7d')), stored(wideRow()), stored(badRow()), { ...stored(splitRow()), updated_at: null }] })
    await expect(readSnapshots(['q30d', 'all'], { client })).resolves.toEqual([
      { ...splitRow(), updatedAt: SAVED_AT },
      { ...wideRow(), updatedAt: SAVED_AT },
    ])
    expect(calls).toHaveLength(1)
    const select = calls[0] as Extract<Call, { op: 'select' }>
    expect(select.table).toBe(TABLE)
    expect(select.columns.split(',').map((name) => name.trim())).toEqual(['period_key', 'part', 'as_of', 'span', 'sig', 'body', 'updated_at'])
    expect(select.ins).toEqual([['period_key', ['q30d', 'all']]])
    expect(select.range).toEqual([0, SERVER_MAX_ROWS - 1])
  })

  it('AC-4202.9 1,000줄씩 끝까지 읽는다', async () => {
    const many = Array.from({ length: 1500 }, () => stored(splitRow()))
    const { client, calls } = fakeClient({ rows: many })
    await expect(readSnapshots(['q30d'], { client })).resolves.toHaveLength(1500)
    expect(calls.map((call) => (call.op === 'select' ? call.range : null))).toEqual([
      [0, 999],
      [1000, 1999],
    ])
  })

  it('AC-4202.9 열쇠가 없으면 요청 없이 []', async () => {
    await expect(readSnapshots([])).resolves.toEqual([])
    expect(supabaseBrowser).not.toHaveBeenCalled()
  })

  it.each(['error', 'throw', 'not-a-list'] as const)('AC-4202.9 읽기 실패(%s)는 E-STATS-READ-FAILED', async (how) => {
    const { client } = fakeClient({ rows: [stored(splitRow())], fail: () => how })
    expect((await caught(readSnapshots(['q30d'], { client }))).code).toBe('E-STATS-READ-FAILED')
  })

  it('AC-4202.9 모르는 열쇠를 물으면 보내지 않고 E-STATS-READ-FAILED', async () => {
    const { client, calls } = fakeClient()
    expect((await caught(readSnapshots(['q30d', 'm13' as SnapshotKey], { client }))).code).toBe('E-STATS-READ-FAILED')
    expect(calls).toEqual([])
  })
})

describe('AC-4202.9 readSnapshotMarks', () => {
  const mark = (row: SnapshotRow) => ({ key: row.key, part: row.part, asOf: row.asOf, sig: row.sig, span: row.span, updatedAt: SAVED_AT })
  const markRow = (row: SnapshotRow) => {
    const rest: Partial<ReturnType<typeof stored>> = stored(row)
    delete rest.body
    return rest
  }

  it('AC-4202.9 원장은 표에서 몸 없는 칸(period_key·part·as_of·sig·span·updated_at)만 읽어 표시로 준다', async () => {
    const { client, calls } = fakeClient({ rows: [stored(splitRow()), stored(wideRow())] })
    await expect(readSnapshotMarks(undefined, { client })).resolves.toEqual([mark(splitRow()), mark(wideRow())])
    const select = calls[0] as Extract<Call, { op: 'select' }>
    expect(select.table).toBe(TABLE)
    expect(select.columns.split(',').map((name) => name.trim())).toEqual(['period_key', 'part', 'as_of', 'sig', 'span', 'updated_at'])
    expect(select.columns).not.toContain('body')
  })

  it('AC-4202.9 데스크는 desk_snapshot_marks로 표시를 읽는다(표는 읽지 않음)', async () => {
    const { client, calls } = fakeClient({ deskMarks: [markRow(splitRow()), markRow(wideRow())] })
    await expect(readSnapshotMarks({ desk: true }, { client })).resolves.toEqual([mark(splitRow()), mark(wideRow())])
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ op: 'rpc', fn: 'desk_snapshot_marks' })
  })

  it('AC-4202.9 모양이 틀린 표시는 뺀다(없는 것으로 보아 다시 저장하게)', async () => {
    const { client } = fakeClient({ deskMarks: [markRow(splitRow()), { ...markRow(wideRow()), sig: 'x' }, { ...markRow(splitRow('q7d')), part: 'wide' }, null] })
    await expect(readSnapshotMarks({ desk: true }, { client })).resolves.toEqual([mark(splitRow())])
  })

  it.each([false, true])('AC-4202.9 읽기 실패는 E-STATS-READ-FAILED(desk %s)', async (desk) => {
    for (const how of ['error', 'throw', 'not-a-list'] as const) {
      const { client } = fakeClient({ fail: () => how })
      expect((await caught(readSnapshotMarks({ desk }, { client }))).code).toBe('E-STATS-READ-FAILED')
    }
  })
})
