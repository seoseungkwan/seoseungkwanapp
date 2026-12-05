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
    // 둘째 읽기는 12달 그림용 m 열쇠 board 줄이다(spec stats-board AC-10007.4, 아래 시험)
    expect(calls).toHaveLength(2)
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
    const picked = calls.filter((call) => call.op === 'select' && call.ins.length === 1)
    expect(picked.map((call) => (call.op === 'select' ? call.range : null))).toEqual([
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

// ── 통계 카드 board 칸 · ytd 열쇠(spec stats-board AC-10007.1·AC-10007.4·AC-10007.5) ──
// board 줄 · ytd 열쇠는 지금 칸과 같은 길로 저장한다(원장 = 표 upsert, 데스크 = desk_upsert_snapshots — 같은 여섯 칸).
// 읽기는 고른 열쇠의 줄과 함께 12달 그림용 m01~m12의 board 줄만(몸이 큰 bit·split·rx는 안 읽음) 따로 읽는다
const M_KEYS = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12']
const NO_TABS = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
const YTD_SPAN: SnapshotSpan = { from: '2026-01-01', to: '2026-11-30', prevFrom: '2025-01-01', prevTo: '2025-11-30' }
const monthSpan = (key: string): SnapshotSpan => {
  const mm = key.slice(1)
  return { from: `2026-${mm}-01`, to: `2026-${mm}-28`, prevFrom: '2025-12-01', prevTo: '2025-12-28' }
}
const boardRow = (key: SnapshotKey = 'q30d', span: SnapshotSpan = { ...SPAN }, asOf = '2026-12-02'): SnapshotRow => ({ key, part: 'board', asOf, span, sig: SIG, body: { v: 1, totals: { ...NO_TABS } } }) as SnapshotRow
const ytdRow = (part: 'bit' | 'split' | 'board'): SnapshotRow =>
  part === 'board' ? boardRow('ytd', { ...YTD_SPAN }, '2026-11-30') : ({ ...splitRow(), key: 'ytd', span: { ...YTD_SPAN }, asOf: '2026-11-30', body: { v: 1, split: null } } as SnapshotRow)
const monthBoard = (key: string) => boardRow(key as SnapshotKey, monthSpan(key), monthSpan(key).to)
const monthSplit = (key: string): SnapshotRow => ({ ...splitRow(key as SnapshotKey), span: monthSpan(key), asOf: monthSpan(key).to })

describe('AC-10007.5 saveSnapshots — board · ytd', () => {
  it.each([false, true])('AC-10007.1·AC-10007.5: board 줄 · ytd 열쇠 줄도 같은 여섯 칸으로 보낸다(desk %s)', async (desk) => {
    const { client, calls } = fakeClient()
    const rows = [boardRow(), ytdRow('split'), ytdRow('board')]
    await expect(saveSnapshots(rows, { desk }, { client })).resolves.toEqual({ saved: 3 })
    expect(calls).toEqual([
      desk
        ? { op: 'rpc', fn: 'desk_upsert_snapshots', args: { p_rows: rows.map(sent) } }
        : { op: 'upsert', table: TABLE, rows: rows.map(sent), options: { onConflict: 'hospital_id,period_key,part' } },
    ])
  })

  it.each([false, true])('AC-10007.2·AC-10007.5: 검사에 걸리는 board 줄(차트번호 모양 글)이 섞이면 보내지 않는다(desk %s)', async (desk) => {
    const { client, calls } = fakeClient()
    const chartLike = ['3', '00006'].join('')
    const leaky = { ...boardRow(), body: { v: 1, totals: { ...NO_TABS, summary: { top: chartLike } } } } as unknown as SnapshotRow
    expect((await caught(saveSnapshots([boardRow(), leaky], { desk }, { client }))).code).toBe('E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])
  })
})

describe('AC-10007.4 readSnapshots — 12달 board 줄', () => {
  it('AC-10007.4: 고른 열쇠 줄과 함께 m01~m12의 board 줄만 읽는다(같은 m 열쇠의 다른 칸은 안 읽음)', async () => {
    const rows = [stored(splitRow()), stored(boardRow()), stored(wideRow()), ...M_KEYS.map((key) => stored(monthBoard(key))), stored(monthSplit('m11'))]
    const { client, calls } = fakeClient({ rows })
    const read = await readSnapshots(['q30d', 'all'], { client })
    expect(read).toEqual([
      { ...splitRow(), updatedAt: SAVED_AT },
      { ...boardRow(), updatedAt: SAVED_AT },
      { ...wideRow(), updatedAt: SAVED_AT },
      ...M_KEYS.map((key) => ({ ...monthBoard(key), updatedAt: SAVED_AT })),
    ])
    const selects = calls.filter((call): call is Extract<Call, { op: 'select' }> => call.op === 'select')
    expect(selects.map((call) => call.ins)).toEqual([
      [['period_key', ['q30d', 'all']]],
      [
        ['period_key', M_KEYS],
        ['part', ['board']],
      ],
    ])
    for (const call of selects) expect(call.columns.split(',').map((name) => name.trim())).toEqual(['period_key', 'part', 'as_of', 'span', 'sig', 'body', 'updated_at'])
  })

  it('AC-10007.4: 고른 열쇠가 m 열쇠면 그 열쇠는 첫 읽기(모든 칸)에만 있고 board 줄이 두 번 오지 않는다', async () => {
    const rows = [stored(monthSplit('m11')), stored(monthBoard('m11')), stored(monthBoard('m10'))]
    const { client, calls } = fakeClient({ rows })
    const read = await readSnapshots(['m11', 'all'], { client })
    expect(read.map((row) => `${row.key}/${row.part}`)).toEqual(['m11/split', 'm11/board', 'm10/board'])
    const second = calls.filter((call) => call.op === 'select')[1] as Extract<Call, { op: 'select' }>
    expect(second.ins[0]).toEqual(['period_key', M_KEYS.filter((key) => key !== 'm11')])
  })

  it('AC-10007.1: ytd 열쇠를 물을 수 있다(모르는 열쇠가 아니다)', async () => {
    const { client } = fakeClient({ rows: [stored(ytdRow('split')), stored(ytdRow('board'))] })
    await expect(readSnapshots(['ytd', 'all'], { client })).resolves.toEqual([
      { ...ytdRow('split'), updatedAt: SAVED_AT },
      { ...ytdRow('board'), updatedAt: SAVED_AT },
    ])
  })

  it.each(['error', 'throw', 'not-a-list'] as const)('AC-10007.4: 12달 board 읽기만 실패(%s)해도 E-STATS-READ-FAILED', async (how) => {
    const { client } = fakeClient({ rows: [stored(splitRow())], fail: (call) => (call.op === 'select' && call.ins.length === 2 ? how : null) })
    expect((await caught(readSnapshots(['q30d'], { client }))).code).toBe('E-STATS-READ-FAILED')
  })
})

describe('AC-10007.5 readSnapshotMarks — board · ytd', () => {
  const markRow = (row: SnapshotRow) => {
    const rest: Partial<ReturnType<typeof stored>> = stored(row)
    delete rest.body
    return rest
  }
  const mark = (row: SnapshotRow) => ({ key: row.key, part: row.part, asOf: row.asOf, sig: row.sig, span: row.span, updatedAt: SAVED_AT })

  it.each([false, true])('AC-10007.5: q·m·ytd 열쇠의 board 표시와 ytd 열쇠 표시를 받는다(desk %s)', async (desk) => {
    const marks = [boardRow(), ytdRow('split'), ytdRow('board'), monthBoard('m11')]
    const { client } = desk ? fakeClient({ deskMarks: marks.map(markRow) }) : fakeClient({ rows: marks.map((row) => stored(row)) })
    await expect(readSnapshotMarks({ desk }, { client })).resolves.toEqual(marks.map(mark))
  })

  it('AC-10007.5: all 열쇠의 board 표시 · 견줄 기간 없는 ytd 표시는 뺀다', async () => {
    const allBoard = { ...markRow(wideRow()), part: 'board' }
    const ytdNoPrev = markRow({ ...ytdRow('split'), span: { ...YTD_SPAN, prevFrom: null, prevTo: null } })
    const { client } = fakeClient({ deskMarks: [allBoard, ytdNoPrev, markRow(boardRow())] })
    await expect(readSnapshotMarks({ desk: true }, { client })).resolves.toEqual([mark(boardRow())])
  })
})
