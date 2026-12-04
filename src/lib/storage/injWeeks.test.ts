import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, addMonths, compareYmd, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { jsonbBytes } from '@/lib/payload/jsonbText'
import type { InjCell, InjCohort, InjCohortCell, InjWeekMonth, InjWeekSaveBody, InjWeekSaveRow, InjWeekSpan } from '@/types/injWeek'
import { readInjWeekMarks, readInjWeeks, saveInjWeeks } from './injWeeks'
import { StorageError } from './stats'

// 주사치료 현황 저장본 저장·읽기(spec inj-save REQ-8202 AC-8202.2~8202.4). 실제 Supabase에 붙지 않는다 — 가짜 클라이언트가
// 어느 표·함수에 어떤 줄·인자가 나갔는지 적어 두고, 읽기는 받은 조건대로 걸러 돌려준다. 권한·제약·트리거는 supabase/statsInjWeeks.rls.test.ts가 증명한다.
// 원장님 이름·숫자·묶음 이름·시각은 모두 지어낸 값이다
const { supabaseBrowser } = vi.hoisted(() => ({ supabaseBrowser: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

beforeEach(() => {
  supabaseBrowser.mockReset()
})

const TABLE = 'stats_inj_weeks'
const RAW = 'permission denied for table stats_inj_weeks (secret detail)' // 서버 답에 섞여 온 글자. 옮겨지면 안 된다
const SERVER_MAX_ROWS = 1000 // Supabase가 한 번에 주는 줄 수 기본값. 넘는 줄은 알리지 않고 잘라 준다
const KEY = 't0123456789abcdef'
const SAVED_AT = '2026-12-03T10:15:00.123456+00:00'

// ── 가짜 장 ──
const cell = (n: number): InjCell => ({ days: n, fresh: 2 * n, freshInj: n, again: 3 * n, againInj: n, amount: 10_000 * n })

function spansOf(month: string, to: string): InjWeekSpan[] {
  const { from, to: last } = monthRange(month)
  const spans: InjWeekSpan[] = []
  for (let start = from; compareYmd(start, last) <= 0; ) {
    let end = start
    while (weekdayOf(end) !== 6 && compareYmd(end, last) < 0) end = addDays(end, 1)
    spans.push({ from: start, to: end, loaded: compareYmd(start, to) <= 0 })
    start = addDays(end, 1)
  }
  return spans
}

function fakeMonth(month: string, to = monthRange(month).to, names = ['가원장']): InjWeekMonth {
  const weeks = spansOf(month, to)
  const loaded = weeks.filter((week) => week.loaded).length
  const doctors = names.map((name) => ({ name, weeks: weeks.map((week) => (week.loaded ? cell(1) : null)), total: cell(loaded) }))
  return { month, from: `${month}-01`, to, last: monthRange(month).to, weeks, doctors, total: cell(loaded) }
}

function body(month: string, to = monthRange(month).to): InjWeekSaveBody {
  return {
    v: 1,
    group: '신경주사',
    month: fakeMonth(month, to),
    previous: fakeMonth(addMonths(month, -1)),
    fates: [{ name: '가원장', cohort: 2, same: 1, other: 0, none: 1, waiting: 1 }],
    fees: [{ name: '가원장', inj: { n: 2, amount: 50_000 }, plain: { n: 1, amount: 20_000 } }],
  }
}

const row = (month: string, to = monthRange(month).to, page: InjWeekSaveBody = body(month, to)): InjWeekSaveRow => ({ month, grp: KEY, loaded_to: to, page })

// 표가 받지 않는 크기(64KB 넘음)지만 검사는 넘는 몸: 원장님 100줄 · 이름 100자
function bigBody(month: string): InjWeekSaveBody {
  const names = Array.from({ length: 100 }, (_, i) => `${'가'.repeat(97)}${String(i).padStart(3, '0')}`)
  return { v: 1, group: '신경주사', month: fakeMonth(month, monthRange(month).to, names), previous: fakeMonth(addMonths(month, -1), undefined, names), fates: [], fees: null }
}

// ── 가짜 Supabase ──
type Stored = Record<string, unknown>
type Call =
  | { op: 'upsert'; table: string; rows: Stored[]; options: unknown }
  | { op: 'select'; table: string; columns: string; filters: ['gte' | 'lte', string, string][]; orders: [string, unknown][]; range: [number, number] | null }
  | { op: 'rpc'; fn: string; args: Record<string, unknown> }
type Answer = 'error' | 'throw' | 'not-a-list' | null
type Setup = { stored?: Stored[]; deskMarks?: unknown; fail?: (call: Call) => Answer }

function fakeClient({ stored = [], deskMarks = [], fail = () => null }: Setup = {}) {
  const calls: Call[] = []

  // 진짜 빌더처럼 await할 때 나간다
  const answer = (call: Call, data: () => unknown) => ({
    then(ok: (value: unknown) => unknown, no: (reason: unknown) => unknown) {
      return Promise.resolve()
        .then(() => {
          calls.push(call)
          const how = fail(call)
          if (how === 'throw') throw new Error(RAW)
          if (how === 'error') return { data: null, error: { message: RAW } }
          if (how === 'not-a-list') return { data: null, error: null }
          return { data: data(), error: null }
        })
        .then(ok, no)
    },
  })

  const compare = (a: unknown, b: unknown) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0)

  const read = (table: string, columns: string) => {
    const call: Extract<Call, { op: 'select' }> = { op: 'select', table, columns, filters: [], orders: [], range: null }
    const rows = () => {
      const kept = stored.filter((one) => call.filters.every(([op, column, value]) => (op === 'gte' ? compare(one[column], value) >= 0 : compare(one[column], value) <= 0)))
      for (const [column] of [...call.orders].reverse()) kept.sort((a, b) => compare(a[column], b[column]))
      const [start, end] = call.range ?? [0, SERVER_MAX_ROWS - 1]
      const names = columns.split(',').map((name) => name.trim())
      // 진짜처럼 고른 칸만 준다
      return kept.slice(start, Math.min(end + 1, start + SERVER_MAX_ROWS)).map((one) => Object.fromEntries(names.map((name) => [name, one[name]])))
    }
    const builder = {
      gte(column: string, value: string) {
        call.filters.push(['gte', column, value])
        return builder
      },
      lte(column: string, value: string) {
        call.filters.push(['lte', column, value])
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
      ...answer(call, rows),
    }
    return builder
  }

  const from = (table: string) => ({
    upsert: (rows: Stored[], options?: unknown) => answer({ op: 'upsert', table, rows, options }, () => null),
    select: (columns: string) => read(table, columns),
  })
  const rpc = (fn: string, args: Record<string, unknown>) => answer({ op: 'rpc', fn, args }, () => (fn === 'desk_inj_week_marks' ? deskMarks : null))

  return { client: { from, rpc } as never, calls }
}

async function caught(work: Promise<unknown>): Promise<StorageError> {
  try {
    await work
  } catch (error) {
    expect(error).toBeInstanceOf(StorageError)
    const failure = error as StorageError
    expect(failure.message).not.toContain(RAW)
    expect(String(failure)).not.toContain('secret')
    expect(failure.cause).toBeUndefined()
    return failure
  }
  throw new Error('던지지 않았어요')
}

// 원장 길·데스크 길(desk: true)
const PATHS = [
  ['원장', false],
  ['데스크', true],
] as const

describe('AC-8202.2 saveInjWeeks: 검사를 넘은 줄만 한 번에 보낸다', () => {
  it('AC-8202.2 · AC-1906.2: 원장 길은 stats_inj_weeks에 hospital_id,month,grp로 upsert하고 칸은 month·grp·loaded_to·page 넷뿐이다', async () => {
    const { client, calls } = fakeClient()
    const rows = [row('2026-11', '2026-11-20'), row('2026-10')]
    await expect(saveInjWeeks(rows, { client })).resolves.toEqual({ saved: 2 })
    expect(calls).toEqual([{ op: 'upsert', table: TABLE, rows, options: { onConflict: 'hospital_id,month,grp' } }])
    const sent = calls[0] as Extract<Call, { op: 'upsert' }>
    for (const one of sent.rows) expect(Object.keys(one).sort()).toEqual(['grp', 'loaded_to', 'month', 'page'])
    expect(sent.rows[0]!.page).not.toBe(rows[0]!.page) // 검사한 새 몸을 보낸다
  })

  it('AC-8202.2: 데스크 길(desk: true)은 표에 쓰지 않고 desk_upsert_inj_weeks에 p_rows로 보낸다', async () => {
    const { client, calls } = fakeClient()
    const rows = [row('2026-11', '2026-11-20'), row('2026-10')]
    await expect(saveInjWeeks(rows, { client, desk: true })).resolves.toEqual({ saved: 2 })
    expect(calls).toEqual([{ op: 'rpc', fn: 'desk_upsert_inj_weeks', args: { p_rows: rows } }])
  })

  it.each(PATHS)('AC-8202.2(%s): 검사에 걸린 줄·달이나 끝 날이 몸과 다른 줄·64KB 넘는 줄·열쇠 모양이 틀린 줄은 조용히 빼고 나머지만 보낸다', async (_, desk) => {
    const big = bigBody('2026-08')
    expect(jsonbBytes(big)).toBeGreaterThan(65_536)
    const good = row('2026-11', '2026-11-20')
    const rows: InjWeekSaveRow[] = [
      { ...row('2026-10'), page: { ...body('2026-10'), v: 2 as never } }, // 검사에 걸림
      { ...row('2026-11', '2026-11-20'), month: '2026-10' }, // 줄 달 ≠ 몸 달
      { ...row('2026-11', '2026-11-20'), loaded_to: '2026-11-19' }, // 줄 끝 날 ≠ 몸 끝 날
      { month: '2026-08', grp: KEY, loaded_to: '2026-08-31', page: big }, // 표 크기 넘음
      { ...row('2026-09'), grp: 'g-inj' }, // 묶음 열쇠 모양이 아님
      good,
    ]
    const { client, calls } = fakeClient()
    await expect(saveInjWeeks(rows, { client, desk })).resolves.toEqual({ saved: 1 })
    expect(calls).toHaveLength(1)
    const sent = calls[0]!.op === 'rpc' ? calls[0]!.args.p_rows : calls[0]!.op === 'upsert' ? calls[0]!.rows : null
    expect(sent).toEqual([good])
  })

  it.each(PATHS)('AC-8202.2(%s): 남은 줄이 없으면 요청 없이 { saved: 0 }', async (_, desk) => {
    supabaseBrowser.mockImplementation(() => fakeClient().client)
    await expect(saveInjWeeks([], { desk })).resolves.toEqual({ saved: 0 })
    await expect(saveInjWeeks([{ ...row('2026-11'), grp: 'bad' }], { desk })).resolves.toEqual({ saved: 0 })
    expect(supabaseBrowser).not.toHaveBeenCalled()
  })

  it('AC-8202.2: client를 주지 않으면 supabaseBrowser()로 보낸다', async () => {
    const fake = fakeClient()
    supabaseBrowser.mockReturnValue(fake.client)
    await expect(saveInjWeeks([row('2026-10')])).resolves.toEqual({ saved: 1 })
    expect(fake.calls).toHaveLength(1)
  })

  it.each([
    ['원장 · 오류 답', false, 'error'],
    ['원장 · 던짐', false, 'throw'],
    ['데스크 · 오류 답', true, 'error'],
    ['데스크 · 던짐', true, 'throw'],
  ] as const)('AC-8202.2(%s): 실패는 StorageError(E-STATS-SAVE-FAILED) 하나이고 서버 글을 옮기지 않는다', async (_, desk, how) => {
    const { client } = fakeClient({ fail: () => how })
    const failure = await caught(saveInjWeeks([row('2026-10')], { client, desk }))
    expect(failure.code).toBe('E-STATS-SAVE-FAILED')
  })

  it('AC-8202.2: 클라이언트를 만들지 못해도 StorageError(E-STATS-SAVE-FAILED)다', async () => {
    supabaseBrowser.mockImplementation(() => {
      throw new Error(RAW)
    })
    const failure = await caught(saveInjWeeks([row('2026-10')]))
    expect(failure.code).toBe('E-STATS-SAVE-FAILED')
  })
})

describe('AC-8202.3 readInjWeeks: 저장본을 달 차례로 읽어 검사한 줄만 준다', () => {
  const stored = (month: string, to = monthRange(month).to, page: unknown = body(month, to), at = SAVED_AT): Stored => ({
    hospital_id: 'fake-hospital',
    month,
    grp: KEY,
    loaded_to: to,
    page,
    updated_at: at,
  })

  it('AC-8202.3: month·grp·loaded_to·page·updated_at을 달 차례로 읽어 InjWeekSaved로 준다(장에는 v·group이 없다)', async () => {
    const { client, calls } = fakeClient({ stored: [stored('2026-11', '2026-11-20', undefined, '2026-12-03T01:02:03+00:00'), stored('2026-09'), stored('2026-10')] })
    const saved = await readInjWeeks({ client })
    expect(saved.map((one) => one.month)).toEqual(['2026-09', '2026-10', '2026-11'])
    const full = body('2026-11', '2026-11-20')
    const page = { month: full.month, previous: full.previous, fates: full.fates, fees: full.fees }
    expect(saved[2]).toEqual({ month: '2026-11', grp: KEY, group: '신경주사', savedAt: '2026-12-03T01:02:03+00:00', page })
    expect(Object.keys(saved[2]!.page).sort()).toEqual(['fates', 'fees', 'month', 'previous'])
    const read = calls[0] as Extract<Call, { op: 'select' }>
    expect(read.table).toBe(TABLE)
    expect(read.columns).toBe('month, grp, loaded_to, page, updated_at')
    expect(read.orders[0]![0]).toBe('month')
  })

  it('AC-8202.3: 검사에 걸린 몸·달이나 끝 날이 줄과 맞지 않는 줄·시각이 글자가 아닌 줄은 뺀다', async () => {
    const { client } = fakeClient({
      stored: [
        stored('2026-06', '2026-06-30', { ...body('2026-06'), v: 2 }),
        stored('2026-07', '2026-07-31', body('2026-08')), // 줄 달 ≠ 몸 달
        stored('2026-08', '2026-08-30', body('2026-08')), // 줄 끝 날 ≠ 몸 끝 날
        stored('2026-09', '2026-09-30', body('2026-09'), null as never),
        stored('2026-10'),
      ],
    })
    const saved = await readInjWeeks({ client })
    expect(saved.map((one) => one.month)).toEqual(['2026-10'])
  })

  it('AC-8202.3: 1,000줄이 넘으면 쪽으로 나눠 다 읽는다', async () => {
    const months = Array.from({ length: SERVER_MAX_ROWS + 1 }, (_, i) => addMonths('1930-01', i))
    const light = (month: string): InjWeekSaveBody => ({ v: 1, group: '주사', month: fakeMonth(month, undefined, []), previous: null, fates: [], fees: null })
    const { client, calls } = fakeClient({ stored: months.map((month) => stored(month, monthRange(month).to, light(month))) })
    const saved = await readInjWeeks({ client })
    expect(saved).toHaveLength(SERVER_MAX_ROWS + 1)
    expect(calls.length).toBeGreaterThanOrEqual(2)
  })

  it('AC-8202.3: client를 주지 않으면 supabaseBrowser()로 읽는다', async () => {
    const fake = fakeClient({ stored: [stored('2026-10')] })
    supabaseBrowser.mockReturnValue(fake.client)
    await expect(readInjWeeks()).resolves.toHaveLength(1)
  })

  it.each(['error', 'throw', 'not-a-list'] as const)('AC-8202.3(%s): 실패는 StorageError(E-STATS-READ-FAILED)이고 서버 글을 옮기지 않는다', async (how) => {
    const { client } = fakeClient({ stored: [stored('2026-10')], fail: () => how })
    const failure = await caught(readInjWeeks({ client }))
    expect(failure.code).toBe('E-STATS-READ-FAILED')
  })
})

describe('AC-8302.4 readInjWeeks: 저장본마다 그 줄의 묶음 열쇠 grp를 싣는다', () => {
  const stored = (month: string, grp: unknown): Stored => ({ hospital_id: 'fake-hospital', month, grp, loaded_to: monthRange(month).to, page: body(month), updated_at: SAVED_AT })

  it('AC-8302.4: InjWeekSaved마다 그 줄의 grp가 그대로 있다(줄마다 다를 수 있다)', async () => {
    const other = 't00000000000000ff'
    const { client } = fakeClient({ stored: [stored('2026-09', KEY), stored('2026-10', other)] })
    const saved = await readInjWeeks({ client })
    expect(saved.map((one) => [one.month, one.grp])).toEqual([
      ['2026-09', KEY],
      ['2026-10', other],
    ])
    expect(Object.keys(saved[0]!).sort()).toEqual(['group', 'grp', 'month', 'page', 'savedAt'])
  })

  it.each([
    ['없음', undefined],
    ['null', null],
    ['숫자', 12],
    ['t 없음', '0123456789abcdef0'],
    ['15자', 't0123456789abcde'],
    ['17자', 't0123456789abcdef0'],
    ['큰 글자', 't0123456789ABCDEF'],
    ['16진 아님', 't0123456789abcdeg'],
  ])('AC-8302.4(%s): grp가 없거나 모양(t + 16진 16자)이 아니면 그 줄만 뺀다', async (_name, grp) => {
    const { client } = fakeClient({ stored: [stored('2026-09', grp), stored('2026-10', KEY)] })
    const saved = await readInjWeeks({ client })
    expect(saved.map((one) => one.month)).toEqual(['2026-10'])
  })
})

describe('AC-1906.2 묶음마다 한 줄: 같은 달 여러 묶음을 저장하고 읽는다', () => {
  const OTHER = 't00000000000000ff'
  const LAST = 'tffffffffffffff00'
  const stored = (month: string, grp: string, page: unknown = body(month)): Stored => ({
    hospital_id: 'fake-hospital',
    month,
    grp,
    loaded_to: monthRange(month).to,
    page,
    updated_at: SAVED_AT,
  })

  it.each(PATHS)('AC-1906.2(%s): 같은 달·다른 묶음 줄을 한 번에 함께 보낸다(데스크 길·검사·64KB 한도는 그대로)', async (_, desk) => {
    const { client, calls } = fakeClient()
    const rows = [row('2026-11'), { ...row('2026-11'), grp: OTHER }, { ...row('2026-10'), grp: OTHER }]
    await expect(saveInjWeeks(rows, { client, desk })).resolves.toEqual({ saved: 3 })
    expect(calls).toHaveLength(1)
    const sent = calls[0]!.op === 'rpc' ? calls[0]!.args.p_rows : calls[0]!.op === 'upsert' ? calls[0]!.rows : null
    expect(sent).toEqual(rows)
    if (desk) expect(calls[0]).toMatchObject({ op: 'rpc', fn: 'desk_upsert_inj_weeks' })
    else expect(calls[0]).toMatchObject({ op: 'upsert', table: TABLE, options: { onConflict: 'hospital_id,month,grp' } })
  })

  it('AC-1906.2: readInjWeeks는 모든 묶음의 줄을 달 차례, 같은 달은 grp 차례로 읽는다(month 다음 grp로 정렬해 묻는다)', async () => {
    const { client, calls } = fakeClient({
      stored: [stored('2026-11', LAST), stored('2026-10', OTHER), stored('2026-11', KEY), stored('2026-10', LAST), stored('2026-11', OTHER), stored('2026-10', KEY)],
    })
    const saved = await readInjWeeks({ client })
    // grp 글자 차례: OTHER(t000…) < KEY(t012…) < LAST(tfff…)
    expect(saved.map((one) => [one.month, one.grp])).toEqual([
      ['2026-10', OTHER],
      ['2026-10', KEY],
      ['2026-10', LAST],
      ['2026-11', OTHER],
      ['2026-11', KEY],
      ['2026-11', LAST],
    ])
    const read = calls[0] as Extract<Call, { op: 'select' }>
    expect(read.orders).toEqual([
      ['month', { ascending: true }],
      ['grp', { ascending: true }],
    ])
  })

  it('AC-1906.2: 같은 달 줄이 여럿이어도 1,000줄이 넘으면 쪽마다 같은 차례로 나눠 빠짐·겹침 없이 다 읽는다', async () => {
    const months = Array.from({ length: 501 }, (_, i) => addMonths('1950-01', i))
    const light = (month: string): InjWeekSaveBody => ({ v: 1, group: '치료', month: fakeMonth(month, undefined, []), previous: null, fates: [], fees: null })
    // 같은 달 두 묶음. grp 차례와 거꾸로 넣어 둔다(grp로 정렬하지 않으면 쪽 경계에서 흔들린다)
    const rows = months.flatMap((month) => [stored(month, KEY, light(month)), stored(month, OTHER, light(month))])
    const { client, calls } = fakeClient({ stored: rows })
    const saved = await readInjWeeks({ client })
    expect(saved).toHaveLength(months.length * 2)
    expect(calls.length).toBeGreaterThanOrEqual(2)
    for (const call of calls) expect((call as Extract<Call, { op: 'select' }>).orders.map(([column]) => column)).toEqual(['month', 'grp'])
    expect(new Set(saved.map((one) => `${one.month}|${one.grp}`)).size).toBe(months.length * 2)
    expect(saved.slice(0, 4).map((one) => [one.month, one.grp])).toEqual([
      ['1950-01', OTHER],
      ['1950-01', KEY],
      ['1950-02', OTHER],
      ['1950-02', KEY],
    ])
  })

  it('AC-1906.2: readInjWeekMarks 원장 길도 달 다음 grp 차례로 읽어 같은 달 여러 묶음 표시를 다 준다', async () => {
    const { client, calls } = fakeClient({
      stored: [
        { month: '2026-11', grp: KEY, loaded_to: '2026-11-18' },
        { month: '2026-10', grp: KEY, loaded_to: '2026-10-31' },
        { month: '2026-11', grp: OTHER, loaded_to: '2026-11-20' },
        { month: '2026-10', grp: OTHER, loaded_to: '2026-10-31' },
      ],
    })
    await expect(readInjWeekMarks('2026-10-01', '2026-11-30', { client })).resolves.toEqual([
      { month: '2026-10', grp: OTHER, loadedTo: '2026-10-31' },
      { month: '2026-10', grp: KEY, loadedTo: '2026-10-31' },
      { month: '2026-11', grp: OTHER, loadedTo: '2026-11-20' },
      { month: '2026-11', grp: KEY, loadedTo: '2026-11-18' },
    ])
    const read = calls[0] as Extract<Call, { op: 'select' }>
    expect(read.orders).toEqual([
      ['month', { ascending: true }],
      ['grp', { ascending: true }],
    ])
  })
})

describe('AC-2572.3 신환 따라가기(cohort): 보내는 줄은 검사한 몸 그대로, 읽은 장에는 몸에 있을 때만', () => {
  // 가원장 신환 1명이 3번 와서(첫날 포함) 묶음을 2번 받음 · 첫날과 마지막 내원 날 사이 9일. 병원 전체 = 줄 합
  const CELL: InjCohortCell = { fresh: 1, back: 1, visits: 3, grpVisits: 2, grpFresh: 1, grpFirst: 1, span: 9 }
  const ZERO: InjCohortCell = { fresh: 0, back: 0, visits: 0, grpVisits: 0, grpFresh: 0, grpFirst: 0, span: 0 }
  const cohortOf = (page: InjWeekSaveBody, rows = [{ name: '가원장', cell: CELL }]): InjCohort => ({
    to: page.month.to,
    last: monthRange(addMonths(page.month.month, 1)).to, // 다음 달 말일(treat-cohort AC-2572.2)
    doctors: rows,
    total: rows.length === 0 ? ZERO : CELL,
  })
  const withCohort = (page: InjWeekSaveBody): InjWeekSaveBody => ({ ...page, cohort: cohortOf(page) })
  const cohortRow = (month: string, to = monthRange(month).to): InjWeekSaveRow => row(month, to, withCohort(body(month, to)))
  const stored = (month: string, page: unknown, to = monthRange(month).to): Stored => ({ hospital_id: 'fake-hospital', month, grp: KEY, loaded_to: to, page, updated_at: SAVED_AT })
  const sentOf = (call: Call | undefined) => (call?.op === 'rpc' ? call.args.p_rows : call?.op === 'upsert' ? call.rows : null) as InjWeekSaveRow[] | null

  it.each(PATHS)('AC-2572.3(%s): cohort가 있는 줄은 검사한 몸 그대로(cohort 포함) 보내고 없는 줄은 cohort 없이 보낸다', async (_, desk) => {
    const { client, calls } = fakeClient()
    const rows = [cohortRow('2026-11', '2026-11-20'), row('2026-10')]
    await expect(saveInjWeeks(rows, { client, desk })).resolves.toEqual({ saved: 2 })
    expect(calls).toHaveLength(1)
    // 원장 길 onConflict · 데스크 길 함수 이름은 그대로
    if (desk) expect(calls[0]).toMatchObject({ op: 'rpc', fn: 'desk_upsert_inj_weeks' })
    else expect(calls[0]).toMatchObject({ op: 'upsert', table: TABLE, options: { onConflict: 'hospital_id,month,grp' } })
    const sent = sentOf(calls[0])!
    expect(sent).toEqual(rows)
    expect(sent[0]!.page.cohort).toEqual(cohortOf(rows[0]!.page))
    expect(sent[0]!.page.cohort).not.toBe(rows[0]!.page.cohort) // 검사한 새 몸
    expect(sent[1]!.page).not.toHaveProperty('cohort')
    for (const one of sent) expect(Object.keys(one).sort()).toEqual(['grp', 'loaded_to', 'month', 'page'])
  })

  it.each(PATHS)('AC-2572.3(%s): cohort가 틀린 줄(검사에 걸림)은 조용히 빼고 나머지만 보낸다', async (_, desk) => {
    const good = cohortRow('2026-10')
    const page = withCohort(body('2026-11', '2026-11-20'))
    const bad = row('2026-11', '2026-11-20', { ...page, cohort: { ...page.cohort!, to: '2026-11-30' } })
    const { client, calls } = fakeClient()
    await expect(saveInjWeeks([bad, good], { client, desk })).resolves.toEqual({ saved: 1 })
    expect(sentOf(calls[0])).toEqual([good])
  })

  it.each(PATHS)('AC-2572.3(%s): 64KB 한도는 cohort까지 잰다 — cohort 없이는 들어가도 cohort를 더해 넘으면 뺀다', async (_, desk) => {
    const names = Array.from({ length: 30 }, (_, i) => `${'가'.repeat(97)}${String(i).padStart(3, '0')}`)
    const month = '2026-09'
    const plain: InjWeekSaveBody = { v: 1, group: '신경주사', month: fakeMonth(month, undefined, names), previous: fakeMonth('2026-08', undefined, names), fates: [], fees: null }
    const heavy: InjWeekSaveBody = { ...plain, cohort: cohortOf(plain, names.map((name) => ({ name, cell: ZERO }))) }
    expect(jsonbBytes(plain)).toBeLessThanOrEqual(65_536)
    expect(jsonbBytes(heavy)).toBeGreaterThan(65_536)
    const { client, calls } = fakeClient()
    await expect(saveInjWeeks([row(month, undefined, heavy)], { client, desk })).resolves.toEqual({ saved: 0 })
    expect(calls).toEqual([])
    await expect(saveInjWeeks([row(month, undefined, plain)], { client, desk })).resolves.toEqual({ saved: 1 })
  })

  it('AC-2572.3: 읽은 저장본 장(InjWeekSaved.page)에는 몸에 cohort가 있을 때만 cohort가 있다', async () => {
    const withIt = withCohort(body('2026-11', '2026-11-20'))
    const { client } = fakeClient({ stored: [stored('2026-10', body('2026-10')), stored('2026-11', withIt, '2026-11-20')] })
    const saved = await readInjWeeks({ client })
    expect(saved.map((one) => one.month)).toEqual(['2026-10', '2026-11'])
    expect(saved[0]!.page).not.toHaveProperty('cohort')
    expect(Object.keys(saved[0]!.page).sort()).toEqual(['fates', 'fees', 'month', 'previous'])
    expect(saved[1]!.page.cohort).toEqual(withIt.cohort)
    expect(Object.keys(saved[1]!.page).sort()).toEqual(['cohort', 'fates', 'fees', 'month', 'previous'])
    expect(saved[1]).toEqual({
      month: '2026-11',
      grp: KEY,
      group: '신경주사',
      savedAt: SAVED_AT,
      page: { month: withIt.month, previous: withIt.previous, fates: withIt.fates, fees: withIt.fees, cohort: withIt.cohort },
    })
  })

  it('AC-2572.3: cohort가 틀린 줄은 읽어도 뺀다', async () => {
    const page = withCohort(body('2026-11', '2026-11-20'))
    const bad = { ...page, cohort: { ...page.cohort!, total: ZERO } } // 병원 전체 ≠ 줄 합
    const { client } = fakeClient({ stored: [stored('2026-10', withCohort(body('2026-10'))), stored('2026-11', bad, '2026-11-20')] })
    const saved = await readInjWeeks({ client })
    expect(saved.map((one) => one.month)).toEqual(['2026-10'])
    expect(saved[0]!.page.cohort).toEqual(cohortOf(body('2026-10')))
  })
})

describe('AC-8202.4 readInjWeekMarks: 기간 달마다 { month, grp, loadedTo }만 준다', () => {
  const mark = (month: string, loaded_to: string, grp = KEY): Stored => ({ month, grp, loaded_to })

  it('AC-8202.4: 원장 길은 표에서 month, grp, loaded_to만 그 기간 달로 읽는다', async () => {
    const { client, calls } = fakeClient({
      stored: [
        { ...mark('2026-08', '2026-08-31'), page: body('2026-08') },
        { ...mark('2026-11', '2026-11-20'), page: body('2026-11', '2026-11-20') },
        { ...mark('2026-09', '2026-09-30', 't00000000000000ff'), page: body('2026-09') },
        { ...mark('2026-12', '2026-12-02'), page: null },
      ],
    })
    await expect(readInjWeekMarks('2026-09-15', '2026-11-20', { client })).resolves.toEqual([
      { month: '2026-09', grp: 't00000000000000ff', loadedTo: '2026-09-30' },
      { month: '2026-11', grp: KEY, loadedTo: '2026-11-20' },
    ])
    expect(calls).toHaveLength(1)
    const read = calls[0] as Extract<Call, { op: 'select' }>
    expect(read.table).toBe(TABLE)
    expect(read.columns).toBe('month, grp, loaded_to')
    expect(read.filters).toEqual([
      ['gte', 'month', '2026-09'],
      ['lte', 'month', '2026-11'],
    ])
  })

  it('AC-8202.4: 데스크 길은 표를 읽지 않고 desk_inj_week_marks(p_from, p_to)로 읽는다', async () => {
    const { client, calls } = fakeClient({ deskMarks: [mark('2026-10', '2026-10-31'), mark('2026-11', '2026-11-20')] })
    await expect(readInjWeekMarks('2026-09-01', '2026-11-20', { client, desk: true })).resolves.toEqual([
      { month: '2026-10', grp: KEY, loadedTo: '2026-10-31' },
      { month: '2026-11', grp: KEY, loadedTo: '2026-11-20' },
    ])
    expect(calls).toEqual([{ op: 'rpc', fn: 'desk_inj_week_marks', args: { p_from: '2026-09-01', p_to: '2026-11-20' } }])
  })

  it('AC-8202.4: client를 주지 않으면 supabaseBrowser()로 읽고, 줄이 없으면 빈 목록이다', async () => {
    supabaseBrowser.mockReturnValue(fakeClient().client)
    await expect(readInjWeekMarks('2026-09-01', '2026-11-20')).resolves.toEqual([])
    await expect(readInjWeekMarks('2026-09-01', '2026-11-20', { desk: true })).resolves.toEqual([])
  })

  const badRows: [string, unknown][] = [
    ['달 모양이 아님', mark('2026-13', '2026-12-01')],
    ['달이 숫자', { ...mark('2026-11', '2026-11-20'), month: 202611 }],
    ['묶음 열쇠 모양이 아님', mark('2026-11', '2026-11-20', 'g-inj')],
    ['묶음 열쇠가 대문자', mark('2026-11', '2026-11-20', 'T0123456789ABCDEF')],
    ['끝 날이 없는 날', mark('2026-11', '2026-11-31')],
    ['끝 날이 다른 달', mark('2026-11', '2026-12-01')],
    ['끝 날이 null', { ...mark('2026-11', '2026-11-20'), loaded_to: null }],
    ['줄이 null', null],
  ]

  // 표 줄은 null일 수 없다(null 줄은 데스크 길에서 본다)
  it.each(badRows.filter(([, bad]) => bad !== null))('AC-8202.4(원장): %s인 줄이 하나라도 있으면 StorageError(E-STATS-READ-FAILED)', async (_, bad) => {
    const { client } = fakeClient({ stored: [mark('2026-10', '2026-10-31'), bad as Stored] })
    // 가짜 표가 기간으로 거르므로 끝을 넓게 잡아 틀린 줄도 답에 들게 한다
    const failure = await caught(readInjWeekMarks('2026-09-01', '9999-12-31', { client }))
    expect(failure.code).toBe('E-STATS-READ-FAILED')
  })

  it.each(badRows)('AC-8202.4(데스크): %s인 줄이 하나라도 있으면 StorageError(E-STATS-READ-FAILED)', async (_, bad) => {
    const { client } = fakeClient({ deskMarks: [mark('2026-10', '2026-10-31'), bad] })
    const failure = await caught(readInjWeekMarks('2026-09-01', '2026-12-31', { client, desk: true }))
    expect(failure.code).toBe('E-STATS-READ-FAILED')
  })

  it.each(PATHS)('AC-8202.4(%s): 답이 목록이 아니면 StorageError(E-STATS-READ-FAILED)', async (_, desk) => {
    const { client } = fakeClient({ deskMarks: { month: '2026-10' }, fail: (call) => (call.op === 'select' ? 'not-a-list' : null) })
    const failure = await caught(readInjWeekMarks('2026-09-01', '2026-12-31', { client, desk }))
    expect(failure.code).toBe('E-STATS-READ-FAILED')
  })

  it.each([
    ['원장 · 오류 답', false, 'error'],
    ['원장 · 던짐', false, 'throw'],
    ['데스크 · 오류 답', true, 'error'],
    ['데스크 · 던짐', true, 'throw'],
  ] as const)('AC-8202.4(%s): 실패는 StorageError(E-STATS-READ-FAILED)이고 서버 글을 옮기지 않는다', async (_, desk, how) => {
    const { client } = fakeClient({ fail: () => how })
    const failure = await caught(readInjWeekMarks('2026-09-01', '2026-11-20', { client, desk }))
    expect(failure.code).toBe('E-STATS-READ-FAILED')
  })
})
