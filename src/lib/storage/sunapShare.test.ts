import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SunapFixedDay, SunapShareCell } from '@/types/sunap'
import { SunapStorageError } from './sunap'
import { listSunapShare, saveSunapCells, saveSunapFixed } from './sunapShare'

// 수납일지 함께 보기 저장 함수 (spec sunap-share REQ-1103, design.md 6절). 실제 Supabase에 붙지 않는다.
// 차트번호·금액·비고·날짜·시각은 모두 지어낸 것이다

const DAY = '2026-12-03'
const SECRET = 'secret detail'
const EDIT_COLUMNS = 'chart,field,value,updated_at'
const FIXED_COLUMNS = 'late,fixed,updated_at'
const EDIT_CONFLICT = 'hospital_id,work_date,chart,field'
const FIXED_CONFLICT = 'hospital_id,work_date'
const ASC = { ascending: true }
const PHONE_NOTE = '010-0000-0000'
const RRN_NOTE = '900101-1234567'

// 칸마다 다른 값이다(뒤바뀌면 잡힌다). 여덟 칸 모두와 지운 칸(null)이 있다
const CELLS: SunapShareCell[] = [
  { chart: 'C1001', field: 'cash', value: 12000 },
  { chart: 'C1001', field: 'card', value: 0 },
  { chart: 'C1001', field: 'block', value: true },
  { chart: 'C1001', field: 'note', value: '다음 주 다시' },
  { chart: 'C1002', field: 'transfer', value: 99_999_999 },
  { chart: 'C1002', field: 'unpaid', value: null },
  { chart: 'C1002', field: 'pt', value: false },
  { chart: 'C1002', field: 'rsv', value: 'k1a2b3c' },
  { chart: 'C1003', field: 'rsv', value: 'none' },
  { chart: 'C1003', field: 'note', value: null },
]
// 같은 때를 다른 꼴로 적어도 시각으로 견준다: 18:30+09:00 = 09:30Z가 09:48Z보다 이르다
const T_EARLY = '2026-12-03T09:40:00.5+00:00'
const T_KST = '2026-12-03T18:30:00+09:00'
const T_LATEST = '2026-12-03T09:48:12.123456+00:00'
const LATEST_ISO = '2026-12-03T09:48:12.123Z'
const rowOf = (cell: SunapShareCell, updatedAt = T_EARLY) => ({ ...cell, updated_at: updatedAt })
const EDIT_ROWS = CELLS.map((cell, i) => rowOf(cell, i === 3 ? T_LATEST : i === 5 ? T_KST : T_EARLY))
const FIXED: SunapFixedDay = { late: true, fixed: { C1001: 'inj', C1002: 'unknown', C1003: 'none', C1004: 'k9z8y7x' } }
const FIXED_ROW = { late: true, fixed: FIXED.fixed, updated_at: T_LATEST }

type Reply = { data: unknown; error: unknown; status: number }
const OK: Reply = { data: null, error: null, status: 200 }
const okWith = (data: unknown): Reply => ({ ...OK, data })

// postgrest-js가 돌려주는 실패 응답과 같은 모양
function failure(status: number, message = SECRET): Reply {
  return { data: null, error: { message, details: SECRET, hint: SECRET, code: SECRET }, status }
}

type Call = [string, ...unknown[]]
const METHODS = ['select', 'eq', 'gte', 'lte', 'in', 'order', 'range', 'limit', 'insert', 'update', 'upsert', 'delete', 'maybeSingle', 'single']
// 표마다 답(여러 개면 부를 때마다 하나씩, 마지막 것은 되풀이). 답 하나만 주면 모든 표가 그 답이다
type Replies = Reply | { [table: string]: Reply | Reply[] }
const isReply = (x: Replies): x is Reply => 'status' in x && 'error' in x

// 받은 부름을 차례로 적는 가짜 클라이언트. from마다 새 빌더를 주고, 기다리면 그 표의 다음 답이 온다
function fakeClient(replies: Replies = OK) {
  const calls: Call[] = []
  const queues = new Map<string, Reply[]>()
  function replyFor(table: string): Reply {
    if (isReply(replies)) return replies
    const answer = replies[table] ?? OK
    if (!Array.isArray(answer)) return answer
    const queue = queues.get(table) ?? [...answer]
    queues.set(table, queue)
    return (queue.length > 1 ? queue.shift() : queue[0]) ?? OK
  }
  const client = {
    from(table: string) {
      calls.push(['from', table])
      const reply = replyFor(table)
      const builder: Record<string, unknown> = {}
      for (const name of METHODS) {
        builder[name] = (...args: unknown[]) => {
          calls.push([name, ...args])
          return builder
        }
      }
      builder.then = (resolve: (value: Reply) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(reply).then(resolve, reject)
      return builder
    },
  } as unknown as Pick<SupabaseClient, 'from'>
  return { client, calls }
}

const throwingClient = {
  from() {
    throw new Error(SECRET)
  },
} as unknown as Pick<SupabaseClient, 'from'>

// 진짜 postgrest-js에 가짜 fetch만 넣는다. 가짜 클라이언트가 실제 요청 모양과 어긋나지 않는지 본다
function realClient(fakeFetch: typeof fetch) {
  return createClient('http://localhost:54321', 'fake-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fakeFetch },
  })
}

// 경로마다 답 몸통을 정해 둔 가짜 fetch
function fetchByPath(bodies: Record<string, unknown>, status = 200) {
  return vi.fn<typeof fetch>(async (input) => {
    const body = bodies[new URL(String(input)).pathname]
    return new Response(body === undefined ? null : JSON.stringify(body), { status })
  })
}

function requestsOf(fakeFetch: ReturnType<typeof fetchByPath>) {
  return fakeFetch.mock.calls.map(([input, init]) => ({
    url: new URL(String(input)),
    method: init?.method ?? 'GET',
    headers: new Headers(init?.headers),
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  }))
}

async function caught(run: () => Promise<unknown>): Promise<SunapStorageError> {
  const thrown: unknown = await run().then(
    () => {
      throw new Error('오류가 나야 한다')
    },
    (error: unknown) => error,
  )
  expect(thrown).toBeInstanceOf(SunapStorageError)
  return thrown as SunapStorageError
}

// 오류에는 종류만: Supabase 글도 보낸 값(차트번호·비고)도 없다
const SENT = ['C7777', '보낸 비고 글']
function expectNoSecret(error: SunapStorageError) {
  for (const text of [SECRET, ...SENT]) {
    expect(error.message).not.toContain(text)
    expect(String(error)).not.toContain(text)
    expect(error.stack ?? '').not.toContain(text)
    expect(JSON.stringify(error)).not.toContain(text)
  }
  expect(error.cause).toBeUndefined()
}

const sentNothing = (calls: Call[]) => expect(calls).toEqual([])

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// ── listSunapShare ──────────────────────────────────────────

const editCalls = (first: number) => [
  ['from', 'sunap_edits'],
  ['select', EDIT_COLUMNS],
  ['eq', 'work_date', DAY],
  ['order', 'chart', ASC],
  ['order', 'field', ASC],
  ['range', first, first + 999],
]
const FIXED_CALLS = [['from', 'sunap_fixed'], ['select', FIXED_COLUMNS], ['eq', 'work_date', DAY], ['maybeSingle']]

describe('listSunapShare', () => {
  it('AC-1103.1: sunap_edits(chart,field,value,updated_at)·sunap_fixed(late,fixed,updated_at)를 그날로 읽어 { cells, fixed, savedAt }을 준다', async () => {
    const { client, calls } = fakeClient({ sunap_edits: okWith(EDIT_ROWS), sunap_fixed: okWith(FIXED_ROW) })
    await expect(listSunapShare(client, DAY)).resolves.toEqual({ cells: CELLS, fixed: FIXED, savedAt: LATEST_ISO })
    expect(calls).toEqual([...editCalls(0), ...FIXED_CALLS])
    expect(EDIT_COLUMNS).not.toContain('hospital_id')
    expect(FIXED_COLUMNS).not.toContain('hospital_id')
  })

  it('AC-1103.1: 칸은 { chart, field, value } 셋만 옮긴다(읽은 줄의 다른 열쇠·updated_at 없음)', async () => {
    const extra = { ...rowOf(CELLS[0] as SunapShareCell), hospital_id: 'x', name: '홍길동' }
    const { client } = fakeClient({ sunap_edits: okWith([extra]), sunap_fixed: okWith(null) })
    const read = await listSunapShare(client, DAY)
    expect(read.cells).toEqual([CELLS[0]])
    expect(Object.keys(read.cells[0] ?? {})).toEqual(['chart', 'field', 'value'])
  })

  it('AC-1103.1: 여덟 칸 모두 지운 칸(null)을 받는다', async () => {
    const fields = ['cash', 'card', 'transfer', 'unpaid', 'block', 'pt', 'rsv', 'note'] as const
    const nulls = fields.map((field) => ({ chart: 'C2001', field, value: null }))
    const { client } = fakeClient({ sunap_edits: okWith(nulls.map((cell) => rowOf(cell))), sunap_fixed: okWith(null) })
    await expect(listSunapShare(client, DAY)).resolves.toMatchObject({ cells: nulls })
  })

  it.each<[string, unknown]>([
    ['줄 null', null],
    ['줄 글자', 'x'],
    ['줄 배열', ['C1', 'cash', 1]],
    ['칸 이름 밖', { chart: 'C1', field: 'name', value: '홍길동' }],
    ['칸 이름 없음', { chart: 'C1', value: 1 }],
    ['금액 −1', { chart: 'C1', field: 'cash', value: -1 }],
    ['금액 1.5', { chart: 'C1', field: 'card', value: 1.5 }],
    ['금액 100000000', { chart: 'C1', field: 'transfer', value: 100_000_000 }],
    ['금액 글자', { chart: 'C1', field: 'unpaid', value: '1000' }],
    ['Block 글자', { chart: 'C1', field: 'block', value: 'true' }],
    ['물리치료 숫자', { chart: 'C1', field: 'pt', value: 1 }],
    ['예약 unknown', { chart: 'C1', field: 'rsv', value: 'unknown' }],
    ['예약 kabc', { chart: 'C1', field: 'rsv', value: 'kabc' }],
    ['예약 숫자', { chart: 'C1', field: 'rsv', value: 7 }],
    ['비고 빈 글', { chart: 'C1', field: 'note', value: '' }],
    ['비고 101자', { chart: 'C1', field: 'note', value: '가'.repeat(101) }],
    ['비고 숫자', { chart: 'C1', field: 'note', value: 5 }],
    ['값 없음(undefined)', { chart: 'C1', field: 'cash' }],
    ['차트 빈 글', { chart: '', field: 'cash', value: 1 }],
    ['차트 21자', { chart: '1'.repeat(21), field: 'cash', value: 1 }],
    ['차트 제어 문자', { chart: 'C1\n', field: 'cash', value: 1 }],
    ['차트 숫자', { chart: 1001, field: 'cash', value: 1 }],
  ])('AC-1103.1: 모양이 틀린 칸 줄(%s)은 빼고 나머지를 준다', async (_name, bad) => {
    const good = rowOf(CELLS[0] as SunapShareCell)
    const { client } = fakeClient({ sunap_edits: okWith([bad, good]), sunap_fixed: okWith(null) })
    await expect(listSunapShare(client, DAY)).resolves.toMatchObject({ cells: [CELLS[0]] })
  })

  it('AC-1103.1: 차트 20자·비고 100자·금액 0과 99,999,999는 받는다', async () => {
    const edge: SunapShareCell[] = [
      { chart: '9'.repeat(20), field: 'cash', value: 0 },
      { chart: 'C1', field: 'card', value: 99_999_999 },
      { chart: 'C1', field: 'note', value: '가'.repeat(100) },
    ]
    const { client } = fakeClient({ sunap_edits: okWith(edge.map((cell) => rowOf(cell))), sunap_fixed: okWith(null) })
    await expect(listSunapShare(client, DAY)).resolves.toMatchObject({ cells: edge })
  })

  it('AC-1103.1: 같은 (차트, 칸) 줄이 두 번 오면 앞 것 하나만 준다(합치기가 거절되지 않게)', async () => {
    const first = rowOf({ chart: 'C1', field: 'cash', value: 1 })
    const again = rowOf({ chart: 'C1', field: 'cash', value: 2 })
    const { client } = fakeClient({ sunap_edits: okWith([first, again]), sunap_fixed: okWith(null) })
    await expect(listSunapShare(client, DAY)).resolves.toMatchObject({ cells: [{ chart: 'C1', field: 'cash', value: 1 }] })
  })

  it('AC-1103.1: 고정값 줄이 없으면 fixed는 null이다', async () => {
    const { client } = fakeClient({ sunap_edits: okWith([]), sunap_fixed: okWith(null) })
    await expect(listSunapShare(client, DAY)).resolves.toEqual({ cells: [], fixed: null, savedAt: null })
  })

  it.each<[string, Record<string, unknown>]>([
    ['late 글자', { late: 'true' }],
    ['late null', { late: null }],
    ['late 없음', { late: undefined }],
    ['fixed 배열', { fixed: ['inj'] }],
    ['fixed null', { fixed: null }],
    ['fixed 글자', { fixed: '{}' }],
  ])('AC-1103.1: 고정값 줄 모양이 틀리면(%s) fixed는 null이다', async (_name, patch) => {
    const { client } = fakeClient({ sunap_edits: okWith([]), sunap_fixed: okWith({ ...FIXED_ROW, ...patch }) })
    await expect(listSunapShare(client, DAY)).resolves.toMatchObject({ fixed: null })
  })

  it('AC-1103.1: 고정값 줄이 줄이 아니면(글자) fixed는 null이다', async () => {
    const { client } = fakeClient({ sunap_edits: okWith([]), sunap_fixed: okWith('x') })
    await expect(listSunapShare(client, DAY)).resolves.toMatchObject({ fixed: null })
  })

  it('AC-1103.1: 고정값은 종류 모양이 아닌 항목(과 1~20자가 아닌 차트번호)만 빼고 나머지를 준다. 빈 표도 받는다', async () => {
    const fixed = { ...FIXED.fixed, C2: 'unknown2', C3: 'kabc', C4: 1, C5: null, '': 'inj', ['1'.repeat(21)]: 'inj' }
    const { client } = fakeClient({ sunap_edits: okWith([]), sunap_fixed: okWith({ late: false, fixed }) })
    await expect(listSunapShare(client, DAY)).resolves.toMatchObject({ fixed: { late: false, fixed: FIXED.fixed } })
    const empty = fakeClient({ sunap_edits: okWith([]), sunap_fixed: okWith({ late: false, fixed: {} }) })
    await expect(listSunapShare(empty.client, DAY)).resolves.toMatchObject({ fixed: { late: false, fixed: {} } })
  })

  it('AC-1103.1: savedAt은 받은 칸 줄 updated_at 중 가장 늦은 때(시각으로 견줌, ISO)이고 칸이 없으면 null이다', async () => {
    const { client } = fakeClient({ sunap_edits: okWith(EDIT_ROWS), sunap_fixed: okWith(null) })
    await expect(listSunapShare(client, DAY)).resolves.toMatchObject({ savedAt: LATEST_ISO })
    // 고정값 줄의 updated_at은 세지 않는다
    const onlyFixed = fakeClient({ sunap_edits: okWith([]), sunap_fixed: okWith(FIXED_ROW) })
    await expect(listSunapShare(onlyFixed.client, DAY)).resolves.toMatchObject({ savedAt: null })
  })

  it('AC-1103.1: 뺀 칸 줄과 읽을 수 없는 updated_at은 savedAt에 세지 않는다', async () => {
    const bad = { chart: 'C1', field: 'name', value: 1, updated_at: '2026-12-03T23:00:00+00:00' }
    const unreadable = { ...rowOf({ chart: 'C2', field: 'cash', value: 1 }), updated_at: 'later' }
    const { client } = fakeClient({ sunap_edits: okWith([bad, unreadable, rowOf(CELLS[0] as SunapShareCell)]), sunap_fixed: okWith(null) })
    const read = await listSunapShare(client, DAY)
    expect(read.cells).toHaveLength(2)
    expect(read.savedAt).toBe('2026-12-03T09:40:00.500Z')
    const none = fakeClient({ sunap_edits: okWith([unreadable]), sunap_fixed: okWith(null) })
    await expect(listSunapShare(none.client, DAY)).resolves.toMatchObject({ savedAt: null })
  })

  it.each<[string, unknown]>([
    ['null', null],
    ['객체', { chart: 'C1' }],
    ['글자', 'x'],
  ])('AC-1103.1: 칸 답이 목록이 아니면(%s) 빈 목록으로 보이지 않고 failed다', async (_name, data) => {
    const { client } = fakeClient({ sunap_edits: okWith(data), sunap_fixed: okWith(null) })
    expect((await caught(() => listSunapShare(client, DAY))).kind).toBe('failed')
  })

  it('AC-1103.1: 칸 줄은 1,000줄씩 끝까지 읽는다(짧은 쪽이 오면 멈춤)', async () => {
    const page = (from: number, n: number) =>
      Array.from({ length: n }, (_, i) => rowOf({ chart: `C${String(from + i).padStart(5, '0')}`, field: 'cash', value: from + i }))
    const { client, calls } = fakeClient({ sunap_edits: [okWith(page(0, 1000)), okWith(page(1000, 3))], sunap_fixed: okWith(null) })
    const read = await listSunapShare(client, DAY)
    expect(read.cells).toHaveLength(1003)
    expect(read.cells[1002]).toEqual({ chart: 'C01002', field: 'cash', value: 1002 })
    expect(calls.filter((call) => call[0] === 'range')).toEqual([
      ['range', 0, 999],
      ['range', 1000, 1999],
    ])
  })

  it('AC-1103.1: 칸 줄이 3,000줄을 넘으면 반쪽 목록 대신 failed다(3,000줄은 받는다)', async () => {
    const page = (from: number, n: number) =>
      Array.from({ length: n }, (_, i) => rowOf({ chart: `C${from + i}`, field: 'cash', value: 1 }))
    const full = [okWith(page(0, 1000)), okWith(page(1000, 1000)), okWith(page(2000, 1000))]
    const exact = fakeClient({ sunap_edits: [...full, okWith([])], sunap_fixed: okWith(null) })
    expect((await listSunapShare(exact.client, DAY)).cells).toHaveLength(3000)
    expect(exact.calls.filter((call) => call[0] === 'range')).toHaveLength(4)
    const over = fakeClient({ sunap_edits: [...full, okWith(page(3000, 1))], sunap_fixed: okWith(null) })
    expect((await caught(() => listSunapShare(over.client, DAY))).kind).toBe('failed')
  })

  it('AC-1103.1: 칸 읽기나 고정값 읽기 하나라도 실패하면 failed다', async () => {
    const editsFail = fakeClient({ sunap_edits: failure(500), sunap_fixed: okWith(FIXED_ROW) })
    expect((await caught(() => listSunapShare(editsFail.client, DAY))).kind).toBe('failed')
    const fixedFail = fakeClient({ sunap_edits: okWith(EDIT_ROWS), sunap_fixed: failure(500) })
    expect((await caught(() => listSunapShare(fixedFail.client, DAY))).kind).toBe('failed')
    const secondPage = fakeClient({
      sunap_edits: [okWith(Array.from({ length: 1000 }, (_, i) => rowOf({ chart: `C${i}`, field: 'pt', value: true }))), failure(500)],
      sunap_fixed: okWith(null),
    })
    expect((await caught(() => listSunapShare(secondPage.client, DAY))).kind).toBe('failed')
  })

  it.each(['2026-13-01', '2026-12-03T00:00', '', '20261203'])('AC-1103.4: 날짜 %j가 날짜 모양이 아니면 보내지 않고 failed다', async (ymd) => {
    const { client, calls } = fakeClient()
    expect((await caught(() => listSunapShare(client, ymd))).kind).toBe('failed')
    sentNothing(calls)
  })

  it('AC-1103.1: 진짜 클라이언트로도 두 표를 그날로만 묻고 읽은 줄을 돌려준다', async () => {
    const fakeFetch = fetchByPath({ '/rest/v1/sunap_edits': EDIT_ROWS, '/rest/v1/sunap_fixed': [FIXED_ROW] })
    await expect(listSunapShare(realClient(fakeFetch), DAY)).resolves.toEqual({ cells: CELLS, fixed: FIXED, savedAt: LATEST_ISO })
    const [edits, fixed] = requestsOf(fakeFetch)
    expect(edits?.url.pathname).toBe('/rest/v1/sunap_edits')
    expect(edits?.method).toBe('GET')
    expect(edits?.url.searchParams.get('select')).toBe(EDIT_COLUMNS)
    expect(edits?.url.searchParams.get('work_date')).toBe(`eq.${DAY}`)
    expect(edits?.url.searchParams.get('order')).toBe('chart.asc,field.asc')
    expect(edits?.url.searchParams.get('offset')).toBe('0')
    expect(edits?.url.searchParams.get('limit')).toBe('1000')
    expect(fixed?.url.pathname).toBe('/rest/v1/sunap_fixed')
    expect(fixed?.method).toBe('GET')
    expect([...(fixed?.url.searchParams.keys() ?? [])]).toEqual(['select', 'work_date'])
    expect(fixed?.url.searchParams.get('select')).toBe(FIXED_COLUMNS)
    expect(fixed?.url.searchParams.get('work_date')).toBe(`eq.${DAY}`)
    expect(fakeFetch).toHaveBeenCalledTimes(2)
  })

  it('AC-1103.1: 진짜 클라이언트에서 고정값 줄이 없으면(빈 목록) fixed는 null이다', async () => {
    const fakeFetch = fetchByPath({ '/rest/v1/sunap_edits': [], '/rest/v1/sunap_fixed': [] })
    await expect(listSunapShare(realClient(fakeFetch), DAY)).resolves.toEqual({ cells: [], fixed: null, savedAt: null })
  })
})

// ── saveSunapCells ──────────────────────────────────────────

const ROW_KEYS = ['work_date', 'chart', 'field', 'value']
const bodyOf = (cells: readonly SunapShareCell[]) => cells.map(({ chart, field, value }) => ({ work_date: DAY, chart, field, value }))

describe('saveSunapCells', () => {
  it('AC-1103.2: sunap_edits에 줄마다 { work_date, chart, field, value }를 onConflict hospital_id,work_date,chart,field로 한 번 upsert하고 updated_at을 돌려받는다', async () => {
    const reply = okWith([{ updated_at: T_EARLY }, { updated_at: T_LATEST }, { updated_at: T_KST }])
    const { client, calls } = fakeClient(reply)
    await expect(saveSunapCells(client, DAY, CELLS)).resolves.toEqual({ savedAt: LATEST_ISO, blocked: 0 })
    expect(calls).toEqual([
      ['from', 'sunap_edits'],
      ['upsert', bodyOf(CELLS), { onConflict: EDIT_CONFLICT }],
      ['select', 'updated_at'],
    ])
    const rows = calls[1]?.[1] as Record<string, unknown>[]
    for (const row of rows) {
      expect(Object.keys(row)).toEqual(ROW_KEYS)
      expect(row).not.toHaveProperty('hospital_id')
      expect(row).not.toHaveProperty('updated_at')
    }
  })

  it('AC-1103.2: 받은 칸에 다른 열쇠(이름·hospital_id·updated_at·시각)가 있어도 정해 둔 넷만 새로 만들어 보낸다', async () => {
    const dirty = { chart: 'C1001', field: 'cash', value: 12000, name: '홍길동', hospital_id: 'x', updated_at: T_EARLY, time: '09:30', codes: ['MM001'] }
    const { client, calls } = fakeClient(okWith([{ updated_at: T_EARLY }]))
    await saveSunapCells(client, DAY, [dirty as unknown as SunapShareCell])
    const rows = calls[1]?.[1] as Record<string, unknown>[]
    expect(rows).toEqual([{ work_date: DAY, chart: 'C1001', field: 'cash', value: 12000 }])
    expect(Object.keys(rows[0] ?? {})).toEqual(ROW_KEYS)
    expect(JSON.stringify(rows)).not.toContain('홍길동')
  })

  it('AC-1103.2: 빈 목록이면 보내지 않고 savedAt null·blocked 0이다', async () => {
    const { client, calls } = fakeClient()
    await expect(saveSunapCells(client, DAY, [])).resolves.toEqual({ savedAt: null, blocked: 0 })
    sentNothing(calls)
  })

  it('AC-1103.2: 개인정보 모양 비고(010-0000-0000·900101-1234567)는 value null로 바꿔 보내고 그 수가 blocked다', async () => {
    const cells: SunapShareCell[] = [
      { chart: 'C1', field: 'note', value: PHONE_NOTE },
      { chart: 'C1', field: 'cash', value: 5000 },
      { chart: 'C2', field: 'note', value: RRN_NOTE },
      { chart: 'C3', field: 'note', value: '다음 주 다시' },
    ]
    const { client, calls } = fakeClient(okWith([{ updated_at: T_EARLY }]))
    await expect(saveSunapCells(client, DAY, cells)).resolves.toEqual({ savedAt: '2026-12-03T09:40:00.500Z', blocked: 2 })
    expect(calls[1]?.[1]).toEqual([
      { work_date: DAY, chart: 'C1', field: 'note', value: null },
      { work_date: DAY, chart: 'C1', field: 'cash', value: 5000 },
      { work_date: DAY, chart: 'C2', field: 'note', value: null },
      { work_date: DAY, chart: 'C3', field: 'note', value: '다음 주 다시' },
    ])
    expect(JSON.stringify(calls)).not.toContain(PHONE_NOTE)
    expect(JSON.stringify(calls)).not.toContain(RRN_NOTE)
  })

  it.each<[string, unknown]>([
    ['칸 null', null],
    ['칸 글자', 'C1'],
    ['칸 이름 밖', { chart: 'C1', field: 'name', value: '홍길동' }],
    ['금액 −1', { chart: 'C1', field: 'cash', value: -1 }],
    ['금액 1.5', { chart: 'C1', field: 'card', value: 1.5 }],
    ['금액 100000000', { chart: 'C1', field: 'transfer', value: 100_000_000 }],
    ['금액 글자', { chart: 'C1', field: 'unpaid', value: '1000' }],
    ['금액 NaN', { chart: 'C1', field: 'cash', value: Number.NaN }],
    ['Block 글자', { chart: 'C1', field: 'block', value: 'true' }],
    ['물리치료 숫자', { chart: 'C1', field: 'pt', value: 0 }],
    ['예약 unknown', { chart: 'C1', field: 'rsv', value: 'unknown' }],
    ['예약 kabc', { chart: 'C1', field: 'rsv', value: 'kabc' }],
    ['비고 빈 글', { chart: 'C1', field: 'note', value: '' }],
    ['비고 101자', { chart: 'C1', field: 'note', value: '가'.repeat(101) }],
    ['값 없음(undefined)', { chart: 'C1', field: 'cash' }],
    ['차트 빈 글', { chart: '', field: 'cash', value: 1 }],
    ['차트 21자', { chart: '1'.repeat(21), field: 'cash', value: 1 }],
    ['차트 제어 문자', { chart: 'C\u0007', field: 'cash', value: 1 }],
  ])('AC-1103.2: 틀린 칸(%s)이 하나라도 있으면 보내지 않고 failed다', async (_name, bad) => {
    const { client, calls } = fakeClient()
    expect((await caught(() => saveSunapCells(client, DAY, [CELLS[0] as SunapShareCell, bad as SunapShareCell]))).kind).toBe('failed')
    sentNothing(calls)
  })

  it('AC-1103.2: 같은 (차트, 칸)이 두 번이면 보내지 않고 failed다(같은 차트 다른 칸은 된다)', async () => {
    const { client, calls } = fakeClient()
    const twice: SunapShareCell[] = [
      { chart: 'C1', field: 'cash', value: 1 },
      { chart: 'C1', field: 'cash', value: 2 },
    ]
    expect((await caught(() => saveSunapCells(client, DAY, twice))).kind).toBe('failed')
    sentNothing(calls)
    const other = fakeClient(okWith([]))
    await expect(saveSunapCells(other.client, DAY, [twice[0] as SunapShareCell, { chart: 'C1', field: 'card', value: 2 }])).resolves.toEqual({
      savedAt: null,
      blocked: 0,
    })
    expect(other.calls).toHaveLength(3)
  })

  it('AC-1103.2: 3,001칸이면 보내지 않고 failed다(3,000칸은 한 번에 보낸다)', async () => {
    const many = (n: number): SunapShareCell[] => Array.from({ length: n }, (_, i) => ({ chart: `C${i}`, field: 'cash', value: i }))
    const over = fakeClient()
    expect((await caught(() => saveSunapCells(over.client, DAY, many(3001)))).kind).toBe('failed')
    sentNothing(over.calls)
    const exact = fakeClient(okWith([{ updated_at: T_EARLY }]))
    await saveSunapCells(exact.client, DAY, many(3000))
    expect(exact.calls.filter((call) => call[0] === 'upsert')).toHaveLength(1)
    expect((exact.calls[1]?.[1] as unknown[]).length).toBe(3000)
  })

  it('AC-1103.2: 목록이 아니면 보내지 않고 failed다', async () => {
    const { client, calls } = fakeClient()
    expect((await caught(() => saveSunapCells(client, DAY, null as unknown as SunapShareCell[]))).kind).toBe('failed')
    sentNothing(calls)
  })

  it('AC-1103.2: 돌아온 답이 목록이 아니면 failed이고, 읽을 수 있는 updated_at이 없으면 savedAt null이다', async () => {
    expect((await caught(() => saveSunapCells(fakeClient(okWith(null)).client, DAY, CELLS))).kind).toBe('failed')
    const unreadable = fakeClient(okWith([{ updated_at: 'later' }, {}, null]))
    await expect(saveSunapCells(unreadable.client, DAY, CELLS)).resolves.toEqual({ savedAt: null, blocked: 0 })
  })

  it.each(['2026-02-30', 'today', ''])('AC-1103.4: 날짜 %j가 날짜 모양이 아니면 보내지 않고 failed다', async (ymd) => {
    const { client, calls } = fakeClient()
    expect((await caught(() => saveSunapCells(client, ymd, CELLS))).kind).toBe('failed')
    sentNothing(calls)
  })

  it('AC-1103.2: 진짜 클라이언트로도 POST 한 번, 칸마다 덮어쓰기, 정해 둔 넷만 보내고 updated_at만 돌려받는다', async () => {
    const fakeFetch = fetchByPath({ '/rest/v1/sunap_edits': [{ updated_at: T_LATEST }] }, 201)
    await expect(saveSunapCells(realClient(fakeFetch), DAY, CELLS)).resolves.toEqual({ savedAt: LATEST_ISO, blocked: 0 })
    const [request] = requestsOf(fakeFetch)
    expect(fakeFetch).toHaveBeenCalledTimes(1)
    expect(request?.url.pathname).toBe('/rest/v1/sunap_edits')
    expect(request?.method).toBe('POST')
    expect(request?.url.searchParams.get('on_conflict')).toBe(EDIT_CONFLICT)
    expect(request?.url.searchParams.get('select')).toBe('updated_at')
    expect(request?.url.searchParams.get('columns')).toBe('"work_date","chart","field","value"')
    expect(request?.headers.get('Prefer')).toContain('resolution=merge-duplicates')
    expect(request?.headers.get('Prefer')).toContain('return=representation')
    expect(request?.body).toEqual(bodyOf(CELLS))
  })
})

// ── saveSunapFixed ──────────────────────────────────────────

describe('saveSunapFixed', () => {
  it('AC-1103.3: sunap_fixed에 { work_date, late, fixed }만 onConflict hospital_id,work_date로 한 번 upsert한다', async () => {
    const { client, calls } = fakeClient()
    await expect(saveSunapFixed(client, DAY, FIXED)).resolves.toBeUndefined()
    expect(calls).toEqual([
      ['from', 'sunap_fixed'],
      ['upsert', { work_date: DAY, late: true, fixed: FIXED.fixed }, { onConflict: FIXED_CONFLICT }],
    ])
    const row = calls[1]?.[1] as Record<string, unknown>
    expect(Object.keys(row)).toEqual(['work_date', 'late', 'fixed'])
  })

  it('AC-1103.3: 빈 고정값 표({})도 보낸다', async () => {
    const { client, calls } = fakeClient()
    await saveSunapFixed(client, DAY, { late: false, fixed: {} })
    expect(calls[1]?.[1]).toEqual({ work_date: DAY, late: false, fixed: {} })
  })

  it('AC-1103.3: 받은 값에 다른 열쇠가 있어도 정해 둔 셋만 새로 만들어 보낸다', async () => {
    const { client, calls } = fakeClient()
    const dirty = { ...FIXED, name: '홍길동', hospital_id: 'x', updated_at: T_EARLY }
    await saveSunapFixed(client, DAY, dirty as SunapFixedDay)
    const row = calls[1]?.[1] as Record<string, unknown>
    expect(Object.keys(row)).toEqual(['work_date', 'late', 'fixed'])
    expect(JSON.stringify(row)).not.toContain('홍길동')
  })

  it.each<[string, unknown]>([
    ['값 null', null],
    ['late 글자', { late: 'true', fixed: {} }],
    ['late 없음', { fixed: {} }],
    ['fixed 배열', { late: false, fixed: ['inj'] }],
    ['fixed null', { late: false, fixed: null }],
    ['fixed 글자', { late: false, fixed: '{}' }],
    ['항목 unknown2', { late: false, fixed: { C1: 'inj', C2: 'unknown2' } }],
    ['항목 kabc', { late: false, fixed: { C1: 'kabc' } }],
    ['항목 숫자', { late: false, fixed: { C1: 1 } }],
    ['항목 null', { late: false, fixed: { C1: null } }],
    ['차트 빈 글', { late: false, fixed: { '': 'inj' } }],
    ['차트 21자', { late: false, fixed: { ['1'.repeat(21)]: 'inj' } }],
  ])('AC-1103.3: %s이면 보내지 않고 failed다', async (_name, bad) => {
    const { client, calls } = fakeClient()
    expect((await caught(() => saveSunapFixed(client, DAY, bad as SunapFixedDay))).kind).toBe('failed')
    sentNothing(calls)
  })

  it.each(['2026-12-32', 'x'])('AC-1103.4: 날짜 %j가 날짜 모양이 아니면 보내지 않고 failed다', async (ymd) => {
    const { client, calls } = fakeClient()
    expect((await caught(() => saveSunapFixed(client, ymd, FIXED))).kind).toBe('failed')
    sentNothing(calls)
  })

  it('AC-1103.3: 진짜 클라이언트로도 POST 한 번, 그날 줄 덮어쓰기, 정해 둔 셋만 보낸다', async () => {
    const fakeFetch = fetchByPath({}, 201)
    await saveSunapFixed(realClient(fakeFetch), DAY, FIXED)
    const [request] = requestsOf(fakeFetch)
    expect(fakeFetch).toHaveBeenCalledTimes(1)
    expect(request?.url.pathname).toBe('/rest/v1/sunap_fixed')
    expect(request?.method).toBe('POST')
    expect(request?.url.searchParams.get('on_conflict')).toBe(FIXED_CONFLICT)
    expect(request?.headers.get('Prefer')).toContain('resolution=merge-duplicates')
    expect(request?.body).toEqual({ work_date: DAY, late: true, fixed: FIXED.fixed })
  })
})

// ── 공통 실패 (AC-1103.4) ───────────────────────────────────
// 세 함수 모두: 오프라인이면 보내지 않고 offline, 응답 없음(status 0)은 offline, 그 밖은 failed. 오류에는 종류만 있다(Supabase 글·보낸 값 없음)

type Run = (client: Pick<SupabaseClient, 'from'>) => Promise<unknown>
const SENT_CELLS: SunapShareCell[] = [
  { chart: 'C7777', field: 'note', value: '보낸 비고 글' },
  { chart: 'C7777', field: 'cash', value: 4321 },
]
const ALL: [string, Run][] = [
  ['listSunapShare', (c) => listSunapShare(c, DAY)],
  ['saveSunapCells', (c) => saveSunapCells(c, DAY, SENT_CELLS)],
  ['saveSunapFixed', (c) => saveSunapFixed(c, DAY, { late: false, fixed: { C7777: 'inj' } })],
]

describe.each(ALL)('%s 실패', (_name, run) => {
  it('AC-1103.4: 브라우저가 오프라인이면 부르지 않고 offline이다', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const { client, calls } = fakeClient()
    expect((await caught(() => run(client))).kind).toBe('offline')
    sentNothing(calls)
  })

  it('AC-1103.4: 응답 status가 0이면 offline이고 오류에는 종류만 있다', async () => {
    const error = await caught(() => run(fakeClient(failure(0)).client))
    expect(error.kind).toBe('offline')
    expectNoSecret(error)
  })

  it.each([400, 401, 403, 404, 409, 500])('AC-1103.4: 응답 status가 %i이면 failed이고 오류에는 종류만 있다', async (status) => {
    const error = await caught(() => run(fakeClient(failure(status)).client))
    expect(error.kind).toBe('failed')
    expectNoSecret(error)
  })

  it('AC-1103.4: 클라이언트가 던져도 failed이고 원문이 없다', async () => {
    const error = await caught(() => run(throwingClient))
    expect(error.kind).toBe('failed')
    expectNoSecret(error)
  })

  it('AC-1103.4: 진짜 클라이언트에서 연결이 끊기면 offline이고 원문이 없다', async () => {
    // 읽기는 라이브러리가 끊긴 연결을 몇 번 더 해 본다. 기다리지 않게 시계만 가짜로 돌린다
    vi.useFakeTimers()
    const fakeFetch = vi.fn<typeof fetch>(async () => {
      throw new TypeError(SECRET)
    })
    const pending = caught(() => run(realClient(fakeFetch)))
    await vi.runAllTimersAsync()
    const error = await pending
    expect(error.kind).toBe('offline')
    expectNoSecret(error)
  })

  it('AC-1103.4: 진짜 클라이언트에서 DB가 거부하면(23514·42501) failed이고 원문이 없다', async () => {
    for (const code of ['23514', '42501']) {
      const body = JSON.stringify({ message: SECRET, details: SECRET, hint: SECRET, code })
      const fakeFetch = vi.fn<typeof fetch>(async () => new Response(body, { status: code === '42501' ? 403 : 400 }))
      const error = await caught(() => run(realClient(fakeFetch)))
      expect(error.kind).toBe('failed')
      expectNoSecret(error)
    }
  })
})
