import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SnapshotKey } from '@/types/snapshot'
import { COMPARE_ROW_KINDS, CompareRowsError, SNAPSHOT_PART_NAMES, readCompareRows, readSnapshotPart, type CompareRowKind, type SnapshotPartName } from './compareRows'
import { savedOf } from './snapshots'

// 의원 비교 '통계 나란히 보기' 새 읽기 함수 둘(spec compare-all REQ-12505, design.md §4). 실제 Supabase에 붙지 않는다.
// rpc에 나가는 인자 · range 쪽 · 횟수와 받은 줄을 바꾼 모양만 본다. 칸 · 한도 · 권한은 supabase/compareAll.rls.test.ts가 증명한다. 숫자는 지어낸 값이다
const { rpc, range, supabaseBrowser } = vi.hoisted(() => {
  const range = vi.fn()
  const rpc = vi.fn(() => ({ range }))
  return { rpc, range, supabaseBrowser: vi.fn(() => ({ rpc })) }
})
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

const RAW = 'permission denied for function admin_snapshot_rows (secret detail)'
const H1 = '11111111-1111-4111-8111-111111111111'
const H2 = '22222222-2222-4222-8222-222222222222'
const page = (data: unknown) => ({ data, error: null, status: 200 })
const failure = (code: string | undefined) => ({ data: null, error: { code, message: RAW, details: RAW }, status: 400 })
const dbRows = (start: number, count: number, hospital = H1) => Array.from({ length: count }, (_, i) => ({ hospital_id: hospital, row: { day: '2026-11-01', n: start + i } }))

const SPAN = { from: '2026-11-12', to: '2026-12-11', prevFrom: '2026-10-13', prevTo: '2026-11-11' }
const ALL_SPAN = { from: '2026-06-01', to: '2026-12-11', prevFrom: null, prevTo: null }
const AT = '2026-12-12T00:10:00.123456+00:00'
const board = (over: Record<string, unknown> = {}) => ({
  period_key: 'q30d', part: 'board', as_of: '2026-12-11', span: { ...SPAN }, sig: 's0123456789abcdef', updated_at: AT,
  body: { v: 1, totals: { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null } },
  ...over,
})
// 12월 9일에 저장하고 멈춘 의원: 끝 날도 센 기간도 그때 것이다
const LATE = board({ as_of: '2026-12-08', span: { from: '2026-11-09', to: '2026-12-08', prevFrom: '2026-10-10', prevTo: '2026-11-08' } })
const wide = (over: Record<string, unknown> = {}) => ({
  period_key: 'all', part: 'wide', as_of: '2026-12-11', span: { ...ALL_SPAN }, sig: 's0123456789abcdef', updated_at: AT, body: { v: 1, dropoff: null, values: null }, ...over,
})
const of = (row: unknown, hospital = H1) => ({ hospital_id: hospital, row })
const caught = async (work: Promise<unknown>): Promise<CompareRowsError> => {
  try {
    await work
  } catch (error) {
    expect(error).toBeInstanceOf(CompareRowsError)
    return error as CompareRowsError
  }
  throw new Error('실패해야 하는데 답이 왔다')
}

beforeEach(() => {
  range.mockReset()
  range.mockResolvedValue(page([]))
  rpc.mockClear()
  supabaseBrowser.mockReset()
  supabaseBrowser.mockImplementation(() => ({ rpc }))
})

describe('AC-12505.1 readSnapshotPart(): 저장본 조각 하나', () => {
  it("AC-12505.1: rpc('admin_snapshot_rows', { p_hospital_ids: [의원 하나], p_key, p_part })로 부른다", async () => {
    await readSnapshotPart(H1, 'q30d', 'board:revenue')
    expect(rpc).toHaveBeenCalledExactlyOnceWith('admin_snapshot_rows', { p_hospital_ids: [H1], p_key: 'q30d', p_part: 'board:revenue' })
    expect(range).toHaveBeenCalledExactlyOnceWith(0, 999)
  })

  it('AC-12505.1: 조각 이름은 design.md §4-1의 열하나다', () => {
    expect([...SNAPSHOT_PART_NAMES]).toEqual([
      'bit', 'rx', 'wide', 'board:summary', 'board:revenue', 'board:patients', 'board:retention', 'board:rx', 'board:people', 'board:ops', 'board:names',
    ])
  })

  it('AC-12505.1: 검사를 지난 줄을 저장본 줄(SavedSnapshotRow)로 바꾼다 — 통계 탭이 읽은 줄과 같은 모양', async () => {
    range.mockResolvedValueOnce(page([of(board())]))
    const rows = await readSnapshotPart(H1, 'q30d', 'board:summary')
    expect(rows).toEqual(savedOf(board()))
    expect(rows).toEqual([{ key: 'q30d', part: 'board', asOf: '2026-12-11', span: SPAN, sig: 's0123456789abcdef', updatedAt: AT, body: board().body }])
  })

  it('AC-12505.1: 다른 의원 줄과 모양이 틀린 줄은 버린다', async () => {
    range.mockResolvedValueOnce(
      page([
        of(board(), H2),
        of(board({ sig: 'bad' })),
        of(board({ as_of: '2026-13-01' })),
        of(board({ updated_at: null })),
        of(board({ body: { v: 1, totals: { v: 1, summary: null } } })),
        of(null),
        of([board()]),
        null,
        'x',
        { row: board() },
        of(LATE),
      ]),
    )
    const rows = await readSnapshotPart(H1, 'q30d', 'board:summary')
    expect(rows.map((row) => [row.asOf, row.span.to])).toEqual([['2026-12-08', '2026-12-08']])
  })

  it('AC-12505.1: 부른 열쇠 · 조각이 아닌 줄도 버린다(다른 기간 숫자가 섞이지 않게)', async () => {
    range.mockResolvedValueOnce(page([of(board({ period_key: 'q90d' })), of(wide()), of(board())]))
    expect((await readSnapshotPart(H1, 'q30d', 'board:ops')).map((row) => [row.key, row.part])).toEqual([['q30d', 'board']])
  })

  it('AC-12505.1: 달 조각(months)은 m01~m12 board 줄 여럿을 받는다', async () => {
    const month = (key: string, value: string, last: string) => board({ period_key: key, as_of: last, span: { from: `${value}-01`, to: last, prevFrom: '2026-01-01', prevTo: '2026-01-31' } })
    range.mockResolvedValueOnce(page([of(month('m10', '2026-10', '2026-10-31')), of(month('m11', '2026-11', '2026-11-30')), of(board())]))
    const rows = await readSnapshotPart(H1, 'months', 'board:retention')
    expect(rpc).toHaveBeenCalledExactlyOnceWith('admin_snapshot_rows', { p_hospital_ids: [H1], p_key: 'months', p_part: 'board:retention' })
    expect(rows.map((row) => row.key)).toEqual(['m10', 'm11'])
  })

  it('AC-12505.1: wide는 열쇠 all의 줄이다', async () => {
    range.mockResolvedValueOnce(page([of(wide())]))
    expect((await readSnapshotPart(H1, 'all', 'wide')).map((row) => [row.key, row.part])).toEqual([['all', 'wide']])
  })

  it('AC-12505.1: 저장본이 없는 의원은 빈 목록이다', async () => {
    await expect(readSnapshotPart(H1, 'ytd', 'bit')).resolves.toEqual([])
  })

  it('AC-12505.1: 표에 없는 열쇠 · 조각 짝은 부르지 않고 실패한다', async () => {
    const wrong: [SnapshotKey | 'months', SnapshotPartName][] = [
      ['q30d', 'wide'], ['all', 'bit'], ['all', 'board:rx'], ['months', 'bit'], ['months', 'board:summary'], ['months', 'board:names'], ['months', 'wide'],
      ['q1d' as SnapshotKey, 'bit'], ['q30d', 'split' as SnapshotPartName], ['q30d', 'report' as SnapshotPartName], ['all', 'report' as SnapshotPartName],
    ]
    for (const [key, part] of wrong) expect((await caught(readSnapshotPart(H1, key, part))).missing, `${key} ${part}`).toBe(false)
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('AC-12505.3 readCompareRows(): 줄 종류 열둘을 1,000줄씩 다 읽기', () => {
  const KINDS = [
    'day_lite', 'day_groups', 'rx_codes', 'rx_picks', 'appt_days', 'ad_costs', 'group_goals', 'doctor_goals', 'material_costs', 'work_plans', 'work_changes', 'work_leaves',
  ] as const satisfies readonly CompareRowKind[]

  it('AC-12505.3: 종류는 design.md §4-2 표의 열둘이다', () => {
    expect([...COMPARE_ROW_KINDS]).toEqual([...KINDS])
  })

  it.each(KINDS)("AC-12505.3: 종류 '%s'는 rpc('admin_compare_rows', { p_kind, p_hospital_ids, p_from, p_to })로 부르고 줄 안쪽만 준다", async (kind) => {
    range.mockResolvedValueOnce(page(dbRows(7, 2)))
    await expect(readCompareRows(kind, H1, '2026-11-01', '2026-11-30')).resolves.toEqual([{ day: '2026-11-01', n: 7 }, { day: '2026-11-01', n: 8 }])
    expect(rpc).toHaveBeenCalledExactlyOnceWith('admin_compare_rows', { p_kind: kind, p_hospital_ids: [H1], p_from: '2026-11-01', p_to: '2026-11-30' })
  })

  it('AC-12505.3: 1,000줄이 꽉 차면 다음 쪽을 이어 읽고 짧은 쪽에서 멈춘다(차례 그대로)', async () => {
    range.mockResolvedValueOnce(page(dbRows(0, 1000))).mockResolvedValueOnce(page(dbRows(1000, 1000))).mockResolvedValueOnce(page(dbRows(2000, 3)))
    const rows = (await readCompareRows('appt_days', H1, '2026-01-01', '2026-12-12')) as { n: number }[]
    expect(rows.map((row) => row.n)).toEqual(Array.from({ length: 2003 }, (_, i) => i))
    expect(range.mock.calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })

  it('AC-12505.3: 꼭 1,000줄이면 빈 쪽을 한 번 더 보고 멈추고, 999줄이면 한 번만 부른다', async () => {
    range.mockResolvedValueOnce(page(dbRows(0, 1000))).mockResolvedValueOnce(page([]))
    expect(await readCompareRows('rx_codes', H1, '2026-11-01', '2026-11-30')).toHaveLength(1000)
    expect(range).toHaveBeenCalledTimes(2)
    range.mockClear()
    range.mockResolvedValueOnce(page(dbRows(0, 999)))
    expect(await readCompareRows('rx_codes', H1, '2026-11-01', '2026-11-30')).toHaveLength(999)
    expect(range).toHaveBeenCalledTimes(1)
  })

  it('AC-12505.3: 쪽은 버린 줄까지 센 받은 줄 수로 넘긴다(저장본 조각도)', async () => {
    range.mockResolvedValueOnce(page([...dbRows(0, 999, H2), ...dbRows(0, 1)])).mockResolvedValueOnce(page(dbRows(1, 1)))
    await expect(readCompareRows('day_lite', H1, '2026-11-01', '2026-11-30')).resolves.toEqual([{ day: '2026-11-01', n: 0 }, { day: '2026-11-01', n: 1 }])
    expect(range.mock.calls).toEqual([[0, 999], [1000, 1999]])
    range.mockReset()
    range.mockResolvedValueOnce(page(Array.from({ length: 1000 }, () => of(board({ sig: 'bad' }))))).mockResolvedValueOnce(page([of(board())]))
    expect(await readSnapshotPart(H1, 'q30d', 'board:rx')).toHaveLength(1)
    expect(range.mock.calls).toEqual([[0, 999], [1000, 1999]])
  })

  it('AC-12505.3: 둘째 쪽이 실패하면 반쪽 목록을 주지 않고 실패한다. 저절로 다시 부르지 않는다', async () => {
    range.mockResolvedValueOnce(page(dbRows(0, 1000))).mockResolvedValueOnce(failure('57014'))
    expect((await caught(readCompareRows('day_lite', H1, '2025-01-01', '2026-12-11'))).missing).toBe(false)
    expect(range).toHaveBeenCalledTimes(2)
  })

  it('AC-12505.3: 줄 모양이 틀리면 반쪽 대신 실패하고, 모르는 종류는 부르지 않는다', async () => {
    for (const bad of [null, 'x', { hospital_id: H1 }, { hospital_id: '', row: {} }, { hospital_id: H1, row: [] }]) {
      range.mockResolvedValueOnce(page([...dbRows(0, 1), bad]))
      await caught(readCompareRows('ad_costs', H1, '2026-11-01', '2026-11-30'))
    }
    rpc.mockClear()
    await caught(readCompareRows('stats_days' as CompareRowKind, H1, '2026-11-01', '2026-11-30'))
    expect(rpc).not.toHaveBeenCalled()
  })

  it('AC-12505.3: deps.client가 있으면 그 클라이언트로 부르고 브라우저 클라이언트를 만들지 않는다', async () => {
    const ownRange = vi.fn().mockResolvedValue(page(dbRows(0, 1)))
    const client = { rpc: vi.fn(() => ({ range: ownRange })) } as unknown as SupabaseClient
    expect(await readCompareRows('rx_picks', H1, '2026-11-01', '2026-11-30', { client })).toHaveLength(1)
    await readSnapshotPart(H1, 'q7d', 'bit', { client })
    expect(client.rpc).toHaveBeenCalledTimes(2)
    expect(supabaseBrowser).not.toHaveBeenCalled()
  })
})

describe('AC-12505.2 실패를 나눈다: 함수 없음(missing)과 그 밖', () => {
  const both: [string, () => Promise<unknown>][] = [
    ['admin_compare_rows', () => readCompareRows('day_lite', H1, '2026-11-01', '2026-11-30')],
    ['admin_snapshot_rows', () => readSnapshotPart(H1, 'q30d', 'bit')],
  ]

  it.each(both)('AC-12505.2: %s가 서버에 없으면(404 PGRST202 · 42883) missing이 참이다', async (_, read) => {
    for (const code of ['PGRST202', '42883']) {
      range.mockResolvedValueOnce({ ...failure(code), status: 404 })
      expect((await caught(read())).missing, code).toBe(true)
    }
  })

  it.each(both)('AC-12505.2: %s의 다른 실패(권한 없음 · 인자 틀림 · 시간 넘김 · 번호 없음)는 missing이 거짓이다', async (_, read) => {
    for (const code of ['42501', '22023', '57014', 'PGRST301', undefined]) {
      range.mockResolvedValueOnce(failure(code))
      expect((await caught(read())).missing, String(code)).toBe(false)
    }
    range.mockResolvedValueOnce({ data: null, error: { code: 42883, message: RAW } }) // 번호가 글자가 아니면 함수 없음으로 보지 않는다
    expect((await caught(read())).missing).toBe(false)
  })

  it.each(both)('AC-12505.2: %s의 인터넷 끊김 · 목록 아닌 답 · 클라이언트를 못 만든 것도 missing이 거짓이다', async (_, read) => {
    range.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect((await caught(read())).missing).toBe(false)
    for (const data of [null, undefined, { rows: [] }, 'x']) {
      range.mockResolvedValueOnce(page(data))
      expect((await caught(read())).missing).toBe(false)
    }
    supabaseBrowser.mockImplementation(() => {
      throw new Error(RAW)
    })
    expect((await caught(read())).missing).toBe(false)
  })

  it.each(both)('AC-12505.2: %s의 실패 글에 서버 답 글을 옮기지 않고, 한 번만 부른다', async (_, read) => {
    range.mockResolvedValueOnce(failure('42501'))
    const error = await caught(read())
    expect(error.message).toBe('의원 비교 숫자를 읽지 못했어요')
    expect(`${error.message} ${error.name}`).not.toContain('secret')
    expect(range).toHaveBeenCalledTimes(1)
  })
})

describe('AC-12505.1 snapshots.ts', () => {
  it('AC-12505.1: 저장본 줄 검사는 snapshots.ts의 savedOf 하나를 같이 쓴다(따로 만든 검사 없음)', () => {
    const source = readFileSync(fileURLToPath(new URL('./compareRows.ts', import.meta.url)), 'utf8')
    expect(source).toMatch(/import \{ savedOf \} from '\.\/snapshots'/)
    expect(source).not.toContain('validateSnapshotRow')
    expect(source).not.toMatch(/console\.|localStorage|sessionStorage/)
  })
})
