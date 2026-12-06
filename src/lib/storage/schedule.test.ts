import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blankDraft } from '@/lib/schedule/draft'
import { ev, eventById, rowOf } from '@/lib/schedule/schedule.test.data'
import type { Draft, ScheduleEvent } from '@/types/schedule'
import { addSchedule, changeSchedule, deleteSchedule, listSchedule, ScheduleStorageError, updateSchedule } from './schedule'

// 일정 탭 서버 저장 함수 (spec schedule REQ-10105, design.md 5절). 실제 Supabase에 붙지 않는다.
// 일정 제목·메모·id는 모두 지어낸 것이다. 번호·메일 모양 글도 지어낸 것이다

const TABLE = 'schedule_events'
const COLUMNS = 'id,title,start_day,end_day,all_day,start_min,end_min,repeat,repeat_until,skip_days,color,memo'
const FIELD_KEYS = ['title', 'start_day', 'end_day', 'all_day', 'start_min', 'end_min', 'repeat', 'color', 'memo']
const ASC = { ascending: true }
const SECRET = 'secret detail' // Supabase 오류 원문
const SECRET_TITLE = '보건소 서류 내기' // 입력값: 오류에 들면 안 된다
const SECRET_MEMO = '개설 신고 바뀐 내용, 도장 챙기기'
const ID = '00000000-0000-4000-8000-000000000001'
const NEW_ID = '00000000-0000-4000-8000-000000000002'

const DRAFT: Draft = { ...blankDraft('2026-12-10', 900), title: SECRET_TITLE, endMin: 930, color: 'banana', memo: SECRET_MEMO }
const BODY = {
  title: SECRET_TITLE,
  start_day: '2026-12-10',
  end_day: '2026-12-10',
  all_day: false,
  start_min: 900,
  end_min: 930,
  repeat: 'none',
  color: 'banana',
  memo: SECRET_MEMO,
}
const SAVED: ScheduleEvent = ev(ID, SECRET_TITLE, '2026-12-10', null, '15:00', '15:30', 'none', 'banana', SECRET_MEMO)

type Reply = { data: unknown; error: unknown; status: number }
const OK: Reply = { data: null, error: null, status: 200 }
const okWith = (data: unknown): Reply => ({ ...OK, data })
// postgrest-js가 돌려주는 실패 응답과 같은 모양
const failure = (status: number, code = SECRET): Reply => ({ data: null, error: { message: SECRET, details: SECRET, hint: SECRET, code }, status })

type Step = [string, ...unknown[]]
type Query = { table: string; steps: Step[] }
const METHODS = ['select', 'eq', 'lte', 'gte', 'or', 'order', 'range', 'insert', 'update', 'delete', 'single', 'maybeSingle']

/** 받은 부름을 묻기(from·rpc)마다 적는 가짜 클라이언트. 기다릴 때마다 정해 둔 답을 차례로 하나씩 준다(마지막 답은 되풀이) */
function fakeClient(replies: Reply[] = [OK]) {
  const queries: Query[] = []
  const queue = [...replies]
  const next = () => (queue.length > 1 ? queue.shift() : queue[0]) ?? OK
  const query = (table: string, first: Step[]) => {
    const record: Query = { table, steps: first }
    queries.push(record)
    const builder: Record<string, unknown> = {}
    for (const name of METHODS) {
      builder[name] = (...args: unknown[]) => {
        record.steps.push([name, ...args])
        return builder
      }
    }
    builder.then = (resolve: (value: Reply) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(next()).then(resolve, reject)
    return builder
  }
  const client = {
    from: (table: string) => query(table, []),
    rpc: (fn: string, args?: unknown) => query(`rpc:${fn}`, [['rpc', fn, args]]),
  } as unknown as Pick<SupabaseClient, 'from' | 'rpc'>
  return { client, queries }
}

const throwingClient = {
  from() {
    throw new Error(SECRET)
  },
  rpc() {
    throw new Error(SECRET)
  },
} as unknown as Pick<SupabaseClient, 'from' | 'rpc'>

// 진짜 postgrest-js에 가짜 fetch만 넣는다. 가짜 클라이언트가 실제 요청 모양과 어긋나지 않는지 본다
function realClient(fakeFetch: typeof fetch) {
  return createClient('http://localhost:54321', 'fake-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fakeFetch },
  })
}
const respond = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status: body === null ? 204 : status })
function requestAt(fakeFetch: ReturnType<typeof vi.fn<typeof fetch>>, index = 0) {
  const [input, init] = fakeFetch.mock.calls[index] ?? []
  return { url: new URL(String(input)), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined }
}

const sentNothing = (queries: Query[]) => expect(queries).toEqual([])
const many = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i))

async function caught(run: () => Promise<unknown>): Promise<ScheduleStorageError> {
  const thrown: unknown = await run().then(
    () => {
      throw new Error('오류가 나야 한다')
    },
    (error: unknown) => error,
  )
  expect(thrown).toBeInstanceOf(ScheduleStorageError)
  return thrown as ScheduleStorageError
}

/** 오류에는 종류만: Supabase 문구도 입력값(제목·메모)도 없다 */
function expectNoSecret(error: ScheduleStorageError) {
  for (const secret of [SECRET, SECRET_TITLE, SECRET_MEMO]) {
    expect(error.message).not.toContain(secret)
    expect(String(error)).not.toContain(secret)
    expect(error.stack ?? '').not.toContain(secret)
    expect(JSON.stringify(error)).not.toContain(secret)
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

// ── AC-10105.1 읽기 ─────────────────────────────────────────

describe('AC-10105.1 listSchedule', () => {
  it('AC-10105.1: 정해 둔 칸만 start_day ≤ to 그리고 (end_day ≥ from 또는 반복 있음)으로 시작 날·id 차례로 읽는다', async () => {
    const { client, queries } = fakeClient([okWith([rowOf(eventById('e1')), rowOf(eventById('e5'))])])
    expect(await listSchedule(client, '2026-11-30', '2027-01-03')).toEqual([eventById('e1'), eventById('e5')])
    expect(queries).toEqual([
      {
        table: TABLE,
        steps: [
          ['select', COLUMNS],
          ['lte', 'start_day', '2027-01-03'],
          ['or', 'end_day.gte.2026-11-30,repeat.neq.none'],
          ['order', 'start_day', ASC],
          ['order', 'id', ASC],
          ['range', 0, 999],
        ],
      },
    ])
  })

  it('AC-10105.1: 반복 끝·뺀 날도 읽어 ScheduleEvent로 옮긴다', async () => {
    const event: ScheduleEvent = { ...eventById('e1'), repeatUntil: '2027-06-28', skipDays: ['2026-12-07', '2026-12-21'] }
    const { client } = fakeClient([okWith([rowOf(event)])])
    expect(await listSchedule(client, '2026-12-01', '2026-12-31')).toEqual([event])
  })

  it('AC-10105.1: 1,000줄씩 나눠 끝까지 읽는다', async () => {
    const rows = many(1003, (i) => rowOf(ev(`id-${String(i).padStart(4, '0')}`, `일정 ${i}`, '2026-12-10', null, '09:00', '09:30', 'none', 'sage', '')))
    const { client, queries } = fakeClient([okWith(rows.slice(0, 1000)), okWith(rows.slice(1000))])
    const found = await listSchedule(client, '2026-12-01', '2026-12-31')
    expect(found).toHaveLength(1003)
    expect(found[1002].id).toBe('id-1002')
    expect(queries.map((q) => q.steps.find((s) => s[0] === 'range'))).toEqual([
      ['range', 0, 999],
      ['range', 1000, 1999],
    ])
  })

  it('AC-10105.1: 모양이 틀린 줄(색·반복·날짜·시각 등)은 버린다', async () => {
    const good = rowOf(eventById('e2'))
    const bad = [
      null,
      'row',
      { ...good, id: '' },
      { ...good, title: '' },
      { ...good, title: 3 },
      { ...good, memo: null },
      { ...good, color: 'blue' },
      { ...good, repeat: 'x' },
      { ...good, start_day: '2026-02-30' },
      { ...good, end_day: '2026-11-30' },
      { ...good, all_day: 'yes' },
      { ...good, start_min: null },
      { ...good, end_min: 1445 },
      { ...good, start_min: 662 },
      { ...good, end_min: 660 },
      { ...good, start_min: '660' },
      { ...good, end_day: '2026-12-02' },
      { ...good, repeat_until: 'someday' },
      { ...good, skip_days: null },
      { ...good, skip_days: ['2026-13-01'] },
      { ...rowOf(eventById('e23')), start_min: 540, end_min: 600 },
      { ...rowOf(eventById('e24')), end_day: '2027-01-28' },
    ]
    const { client } = fakeClient([okWith([...bad, good])])
    expect(await listSchedule(client, '2026-12-01', '2026-12-31')).toEqual([eventById('e2')])
  })

  it('AC-10105.1: 기간이 틀리면 보내지 않고 failed', async () => {
    for (const [from, to] of [
      ['2026-12-10', '2026-12-01'],
      ['x', '2026-12-01'],
      ['2026-12-01', '2026-02-30'],
    ]) {
      const { client, queries } = fakeClient()
      expect((await caught(() => listSchedule(client, from, to))).kind).toBe('failed')
      sentNothing(queries)
    }
  })

  it('AC-10105.1: 답이 목록이 아니면 failed', async () => {
    const { client } = fakeClient([okWith({ rows: [] })])
    expect((await caught(() => listSchedule(client, '2026-12-01', '2026-12-31'))).kind).toBe('failed')
  })

  it('AC-10105.1: 진짜 클라이언트 요청 주소 — 칸·거르기·차례', async () => {
    const fakeFetch = vi.fn<typeof fetch>(async () => respond([rowOf(eventById('e3'))]))
    expect(await listSchedule(realClient(fakeFetch), '2026-11-30', '2027-01-03')).toEqual([eventById('e3')])
    const { url, method } = requestAt(fakeFetch)
    expect(method).toBe('GET')
    expect(url.pathname).toBe(`/rest/v1/${TABLE}`)
    expect(url.searchParams.get('select')).toBe(COLUMNS)
    expect(url.searchParams.get('start_day')).toBe('lte.2027-01-03')
    expect(url.searchParams.get('or')).toBe('(end_day.gte.2026-11-30,repeat.neq.none)')
    expect(url.searchParams.get('order')).toBe('start_day.asc,id.asc')
    expect(url.searchParams.get('offset')).toBe('0')
    expect(url.searchParams.get('limit')).toBe('1000')
  })
})

// ── AC-10105.2 넣기·고치기 ──────────────────────────────────

describe('AC-10105.2 addSchedule·updateSchedule', () => {
  it('AC-10105.2: 넣기 몸통은 열쇠 아홉뿐이고 저장된 줄을 돌려준다', async () => {
    const { client, queries } = fakeClient([okWith(rowOf(SAVED))])
    expect(await addSchedule(client, DRAFT)).toEqual(SAVED)
    expect(queries).toEqual([{ table: TABLE, steps: [['insert', BODY], ['select', COLUMNS], ['single']] }])
    const body = queries[0].steps[0][1] as Record<string, unknown>
    expect(Object.keys(body)).toEqual(FIELD_KEYS)
    for (const key of ['id', 'hospital_id', 'repeat_until', 'skip_days', 'created_at', 'updated_at']) expect(body).not.toHaveProperty(key)
  })

  it('AC-10105.2: 고치기 몸통도 열쇠 아홉뿐이고 그 id 한 줄을 고쳐 돌려준다', async () => {
    const { client, queries } = fakeClient([okWith([rowOf(SAVED)])])
    expect(await updateSchedule(client, ID, DRAFT)).toEqual(SAVED)
    expect(queries).toEqual([{ table: TABLE, steps: [['update', BODY], ['eq', 'id', ID], ['select', COLUMNS]] }])
    expect(Object.keys(queries[0].steps[0][1] as object)).toEqual(FIELD_KEYS)
  })

  it('AC-10105.2: 하루 종일·여러 날은 시각 null, 끝 날 그대로 보낸다', async () => {
    const bar: Draft = { ...blankDraft('2026-12-07', 540, true), title: ' 서류 받기 ', endDay: '2026-12-09', color: 'banana', memo: ' ' }
    const row = rowOf(ev(ID, '서류 받기', '2026-12-07', '2026-12-09', null, null, 'none', 'banana', ''))
    const { client, queries } = fakeClient([okWith(row)])
    await addSchedule(client, bar)
    expect(queries[0].steps[0]).toEqual([
      'insert',
      { title: '서류 받기', start_day: '2026-12-07', end_day: '2026-12-09', all_day: true, start_min: null, end_min: null, repeat: 'none', color: 'banana', memo: '' },
    ])
  })

  it('AC-10105.2: 고친 줄이 0줄이면 failed', async () => {
    const { client } = fakeClient([okWith([])])
    expect((await caught(() => updateSchedule(client, ID, DRAFT))).kind).toBe('failed')
  })

  it('AC-10105.2: 답 줄 모양이 틀리면 failed', async () => {
    expect((await caught(() => addSchedule(fakeClient([okWith({ ...rowOf(SAVED), color: 'blue' })]).client, DRAFT))).kind).toBe('failed')
    expect((await caught(() => updateSchedule(fakeClient([okWith([{ ...rowOf(SAVED), repeat: 'x' }])]).client, ID, DRAFT))).kind).toBe('failed')
  })

  it('AC-10105.2: id가 비거나 칸이 틀리면(빈 제목·51자·시각 순서) 보내지 않고 failed', async () => {
    const cases: Array<() => Promise<unknown>> = []
    const { client, queries } = fakeClient()
    cases.push(() => updateSchedule(client, '', DRAFT))
    cases.push(() => addSchedule(client, { ...DRAFT, title: '   ' }))
    cases.push(() => addSchedule(client, { ...DRAFT, title: '가'.repeat(51) }))
    cases.push(() => addSchedule(client, { ...DRAFT, memo: '가'.repeat(501) }))
    cases.push(() => addSchedule(client, { ...DRAFT, startMin: 930, endMin: 900 }))
    cases.push(() => updateSchedule(client, ID, { ...DRAFT, startMin: 902 }))
    cases.push(() => addSchedule(client, { ...DRAFT, allDay: true, endDay: '2027-01-10' }))
    for (const run of cases) expect((await caught(run)).kind).toBe('failed')
    sentNothing(queries)
  })

  it('AC-10105.2: 50자 제목·500자 메모·31일 일정은 보낸다', async () => {
    const { client, queries } = fakeClient([okWith(rowOf(SAVED))])
    await addSchedule(client, { ...DRAFT, title: '가'.repeat(50), memo: '나'.repeat(500) })
    await addSchedule(client, { ...DRAFT, allDay: true, endDay: '2027-01-09' })
    expect(queries).toHaveLength(2)
  })

  it('AC-10105.2: 진짜 클라이언트 — 넣기는 POST 몸통 열쇠 아홉, 고치기는 PATCH id=eq', async () => {
    const insertFetch = vi.fn<typeof fetch>(async () => respond(rowOf(SAVED), 201))
    expect(await addSchedule(realClient(insertFetch), DRAFT)).toEqual(SAVED)
    const inserted = requestAt(insertFetch)
    expect(inserted.method).toBe('POST')
    expect(inserted.url.pathname).toBe(`/rest/v1/${TABLE}`)
    expect(inserted.body).toEqual(BODY)

    const updateFetch = vi.fn<typeof fetch>(async () => respond([rowOf(SAVED)]))
    expect(await updateSchedule(realClient(updateFetch), ID, DRAFT)).toEqual(SAVED)
    const updated = requestAt(updateFetch)
    expect(updated.method).toBe('PATCH')
    expect(updated.url.searchParams.get('id')).toBe(`eq.${ID}`)
    expect(updated.body).toEqual(BODY)
  })
})

// ── AC-10105.3 바꾸기·지우기 ────────────────────────────────

describe('AC-10105.3 changeSchedule·deleteSchedule', () => {
  it('AC-10105.3: rpc schedule_change에 { p_id, p_day, p_scope, p_event(열쇠 아홉) }만 보내고 받은 id를 돌려준다', async () => {
    const { client, queries } = fakeClient([okWith(NEW_ID)])
    expect(await changeSchedule(client, ID, '2026-12-14', 'one', DRAFT)).toBe(NEW_ID)
    expect(queries).toEqual([
      { table: 'rpc:schedule_change', steps: [['rpc', 'schedule_change', { p_id: ID, p_day: '2026-12-14', p_scope: 'one', p_event: BODY }]] },
    ])
    expect(Object.keys((queries[0].steps[0][2] as { p_event: object }).p_event)).toEqual(FIELD_KEYS)
  })

  it('AC-10105.3: 새 값이 없으면 p_event는 null이다', async () => {
    const { client, queries } = fakeClient([okWith(ID)])
    expect(await changeSchedule(client, ID, '2026-12-14', 'future', null)).toBe(ID)
    expect(queries[0].steps).toEqual([['rpc', 'schedule_change', { p_id: ID, p_day: '2026-12-14', p_scope: 'future', p_event: null }]])
  })

  it('AC-10105.3: id·날·범위가 틀리면 보내지 않고 failed', async () => {
    const { client, queries } = fakeClient()
    for (const run of [
      () => changeSchedule(client, '', '2026-12-14', 'one', null),
      () => changeSchedule(client, ID, '2026-12-32', 'one', null),
      () => changeSchedule(client, ID, '2026-12-14', 'all' as 'one', null),
      () => changeSchedule(client, ID, '2026-12-14', 'one', { ...DRAFT, title: '' }),
    ])
      expect((await caught(run)).kind).toBe('failed')
    sentNothing(queries)
  })

  it('AC-10105.3: 답이 id 글이 아니면 failed', async () => {
    for (const data of [null, '', 3, { id: NEW_ID }]) {
      const { client } = fakeClient([okWith(data)])
      expect((await caught(() => changeSchedule(client, ID, '2026-12-14', 'one', null))).kind).toBe('failed')
    }
  })

  it('AC-10105.3: 지우기는 그 id 한 줄만 보낸다', async () => {
    const { client, queries } = fakeClient()
    await deleteSchedule(client, ID)
    expect(queries).toEqual([{ table: TABLE, steps: [['delete'], ['eq', 'id', ID]] }])
  })

  it('AC-10105.3: 지울 id가 비면 보내지 않고 failed', async () => {
    const { client, queries } = fakeClient()
    expect((await caught(() => deleteSchedule(client, ''))).kind).toBe('failed')
    sentNothing(queries)
  })

  it('AC-10105.3: 진짜 클라이언트 — rpc는 POST /rpc/schedule_change, 지우기는 DELETE id=eq', async () => {
    const rpcFetch = vi.fn<typeof fetch>(async () => respond(NEW_ID))
    expect(await changeSchedule(realClient(rpcFetch), ID, '2026-12-14', 'future', DRAFT)).toBe(NEW_ID)
    const rpc = requestAt(rpcFetch)
    expect(rpc.method).toBe('POST')
    expect(rpc.url.pathname).toBe('/rest/v1/rpc/schedule_change')
    expect(rpc.body).toEqual({ p_id: ID, p_day: '2026-12-14', p_scope: 'future', p_event: BODY })

    const deleteFetch = vi.fn<typeof fetch>(async () => respond(null))
    await deleteSchedule(realClient(deleteFetch), ID)
    const deleted = requestAt(deleteFetch)
    expect(deleted.method).toBe('DELETE')
    expect(deleted.url.pathname).toBe(`/rest/v1/${TABLE}`)
    expect(deleted.url.searchParams.get('id')).toBe(`eq.${ID}`)
  })
})

// ── AC-10105.4 개인정보 모양 ────────────────────────────────

describe('AC-10105.4 개인정보 모양은 보내지 않는다', () => {
  const phoneTitle: Draft = { ...DRAFT, title: '거래처 010-0000-0000' }
  const mailMemo: Draft = { ...DRAFT, memo: '견적은 fake@example.com 으로' }
  const idMemo: Draft = { ...DRAFT, memo: '900101-1000000' }

  it('AC-10105.4: 넣기·고치기·바꾸기는 네트워크 없이 blocked', async () => {
    const { client, queries } = fakeClient()
    for (const draft of [phoneTitle, mailMemo, idMemo]) {
      expect(await addSchedule(client, draft)).toBe('blocked')
      expect(await updateSchedule(client, ID, draft)).toBe('blocked')
      expect(await changeSchedule(client, ID, '2026-12-14', 'one', draft)).toBe('blocked')
    }
    sentNothing(queries)
  })

  it('AC-10105.4: 꺼진 인터넷보다 blocked가 먼저다', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const { client, queries } = fakeClient()
    expect(await addSchedule(client, phoneTitle)).toBe('blocked')
    sentNothing(queries)
  })
})

// ── AC-10105.5 실패 종류 ────────────────────────────────────

describe.each([
  ['listSchedule', (client: Pick<SupabaseClient, 'from' | 'rpc'>) => listSchedule(client, '2026-12-01', '2026-12-31')],
  ['addSchedule', (client: Pick<SupabaseClient, 'from' | 'rpc'>) => addSchedule(client, DRAFT)],
  ['updateSchedule', (client: Pick<SupabaseClient, 'from' | 'rpc'>) => updateSchedule(client, ID, DRAFT)],
  ['changeSchedule', (client: Pick<SupabaseClient, 'from' | 'rpc'>) => changeSchedule(client, ID, '2026-12-14', 'one', DRAFT)],
  ['deleteSchedule', (client: Pick<SupabaseClient, 'from' | 'rpc'>) => deleteSchedule(client, ID)],
])('AC-10105.5 %s 실패', (_name, run) => {
  it('AC-10105.5: navigator.onLine이 거짓이면 보내지 않고 offline', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const { client, queries } = fakeClient()
    const error = await caught(() => run(client))
    expect(error.kind).toBe('offline')
    expectNoSecret(error)
    sentNothing(queries)
  })

  it('AC-10105.5: 응답 status가 0이면 offline', async () => {
    const error = await caught(() => run(fakeClient([failure(0)]).client))
    expect(error.kind).toBe('offline')
    expectNoSecret(error)
  })

  it.each([400, 500])('AC-10105.5: 코드 54000(status %i)이면 full', async (status) => {
    const error = await caught(() => run(fakeClient([failure(status, '54000')]).client))
    expect(error.kind).toBe('full')
    expectNoSecret(error)
  })

  it.each([
    [400, '23514'],
    [403, '42501'],
    [404, 'P0002'],
    [400, '22023'],
    [409, '23505'],
    [500, SECRET],
  ])('AC-10105.5: status %i 코드 %s는 failed', async (status, code) => {
    const error = await caught(() => run(fakeClient([failure(status, code)]).client))
    expect(error.kind).toBe('failed')
    expectNoSecret(error)
  })

  it('AC-10105.5: 클라이언트가 던져도 failed이고 원문이 없다', async () => {
    const error = await caught(() => run(throwingClient))
    expect(error.kind).toBe('failed')
    expectNoSecret(error)
  })

  it('AC-10105.5: 진짜 클라이언트에서 연결이 끊기면 offline', async () => {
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

  it('AC-10105.5: 진짜 클라이언트에서 한도(54000)면 full, 제약(23514)이면 failed', async () => {
    const full = await caught(() => run(realClient(vi.fn<typeof fetch>(async () => respond({ message: SECRET, details: SECRET, hint: SECRET, code: '54000' }, 400)))))
    expect(full.kind).toBe('full')
    expectNoSecret(full)
    const check = await caught(() => run(realClient(vi.fn<typeof fetch>(async () => respond({ message: SECRET, details: SECRET, hint: SECRET, code: '23514' }, 400)))))
    expect(check.kind).toBe('failed')
    expectNoSecret(check)
  })
})

describe('AC-10105.5 ScheduleStorageError·소스', () => {
  it('AC-10105.5: 이름은 ScheduleStorageError, 글은 schedule storage {종류}만 담는다', () => {
    for (const kind of ['offline', 'failed', 'full'] as const) {
      const error = new ScheduleStorageError(kind)
      expect(error).toBeInstanceOf(Error)
      expect(error.name).toBe('ScheduleStorageError')
      expect(error.kind).toBe(kind)
      expect(error.message).toBe(`schedule storage ${kind}`)
    }
  })

  it('AC-10105.5: 이 파일은 console·브라우저 저장소를 쓰지 않는다', () => {
    const code = readFileSync(join(process.cwd(), 'src/lib/storage/schedule.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/g, '$1')
    expect(code).not.toMatch(/\bconsole\b/)
    expect(code).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/)
  })
})
