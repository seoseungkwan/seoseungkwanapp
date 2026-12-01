import { createClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RevisitPlan, RevisitRun, RevisitTagDraft } from '@/types/revisit'
import {
  REVISIT_COUNT_KEYS,
  RevisitStorageError,
  addRevisitTag,
  claimRevisitRun,
  deleteRevisitTag,
  linkRevisit,
  listRevisitRuns,
  loadRevisitPlan,
  noteRevisitTest,
  reportRevisitRun,
  saveRevisitSchedule,
  updateRevisitTag,
} from './revisitSync'

// 리비짓 넣기 저장 층(spec revisit-sync design.md 3-5, TASK-10). 실제 Supabase에 붙지 않는다.
// 어느 rpc·표에 어떤 인자·몸통이 나가는지와 답을 바꾼 모양만 본다. 권한·숫자 더하기는 supabase/revisitSync.rls.test.ts가 증명한다.
// 값(꼬리표 id·pc 표시·병원 번호·날짜)은 모두 지어낸 것이다

type Call = {
  rpc?: string
  args?: unknown
  table?: string
  op?: string
  body?: unknown
  options?: unknown
  columns?: string
  eq?: [string, unknown][]
  order?: [string, unknown]
  limit?: number
}
type Reply = { data?: unknown; error?: unknown; status?: number }

const { state, supabaseBrowser } = vi.hoisted(() => {
  const state: { client: unknown; throws: boolean } = { client: null, throws: false }
  const supabaseBrowser = vi.fn(() => {
    if (state.throws) throw new Error('env missing (secret detail)')
    return state.client
  })
  return { state, supabaseBrowser }
})
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

/** 가짜 클라이언트: rpc · from(select·order·limit·upsert·insert·update·delete·eq)만 있다. 부른 차례대로 calls에 남긴다 */
function fakeSb(reply: Reply | Error = { data: null, error: null, status: 200 }) {
  const calls: Call[] = []
  const settle = (call: Call) => {
    calls.push(call)
    return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply)
  }
  state.client = {
    rpc(fn: string, args?: unknown) {
      return { then: (ok: (v: Reply) => unknown, bad: (e: unknown) => unknown) => settle({ rpc: fn, args }).then(ok, bad) }
    },
    from(table: string) {
      const call: Call = { table }
      const builder = {
        select(columns: string) {
          if (call.op === undefined) call.op = 'select'
          call.columns = columns
          return builder
        },
        order(column: string, options: unknown) {
          call.order = [column, options]
          return builder
        },
        limit(n: number) {
          call.limit = n
          return builder
        },
        upsert(body: unknown, options: unknown) {
          call.op = 'upsert'
          call.body = body
          call.options = options
          return builder
        },
        insert(body: unknown) {
          call.op = 'insert'
          call.body = body
          return builder
        },
        update(body: unknown) {
          call.op = 'update'
          call.body = body
          return builder
        },
        delete() {
          call.op = 'delete'
          return builder
        },
        eq(column: string, value: unknown) {
          call.eq = [...(call.eq ?? []), [column, value]]
          return builder
        },
        then(ok: (v: Reply) => unknown, bad: (e: unknown) => unknown) {
          return settle(call).then(ok, bad)
        },
      }
      return builder
    },
  }
  return calls
}

// 진짜 postgrest-js에 가짜 fetch만 넣는다. 가짜 클라이언트가 실제 요청 모양과 어긋나지 않는지 본다
function realSb(respond: () => Response | Promise<Response>) {
  const fakeFetch = vi.fn<typeof fetch>(async () => respond())
  state.client = createClient('http://localhost:54321', 'fake-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fakeFetch },
  })
  return fakeFetch
}
function requestOf(fakeFetch: ReturnType<typeof realSb>, i = 0) {
  const [input, init] = fakeFetch.mock.calls[i] ?? []
  return { url: new URL(String(input)), init, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) }
}

const SECRET = 'secret detail'
const dbError = (code: string) => ({ message: `${SECRET} 홍길동`, details: SECRET, hint: SECRET, code })

beforeEach(() => {
  state.client = null
  state.throws = false
  supabaseBrowser.mockClear()
})

/** 실패하면 RevisitStorageError(번호·까닭만)이고 DB가 준 원래 글은 메시지에 없다 */
async function caught(run: () => Promise<unknown>, code: 'E-REVISIT-READ' | 'E-REVISIT-SAVE', reason = 'failed') {
  const thrown = await run().then(
    () => undefined,
    (e: unknown) => e,
  )
  expect(thrown).toBeInstanceOf(RevisitStorageError)
  const error = thrown as RevisitStorageError
  expect(error.code).toBe(code)
  expect(error.reason).toBe(reason)
  expect(String(error)).not.toContain(SECRET)
  expect(error.message).not.toContain(SECRET)
  return error
}

const ID_FU = '11111111-1111-4111-8111-111111111111'
const ID_RECALL = '22222222-2222-4222-8222-222222222222'
const ID_LAPSED = '33333333-3333-4333-8333-333333333333'
const ID_RX = '44444444-4444-4444-8444-444444444444'
const RUN_ID = '55555555-5555-4555-8555-555555555555'
const PC = '0123456789abcdef'

const TAG_FU = { id: ID_FU, name: 'F/U', enabled: true, kind: 'fu', params: { split: 'all', days: 30, cond: false }, sort: 0 }
const TAG_RECALL = { id: ID_RECALL, name: '정기주사', enabled: false, kind: 'recall', params: { rule: 'cartilage', days: 45, past: true }, sort: 1 }
const TAG_LAPSED = { id: ID_LAPSED, name: '장기미방문', enabled: true, kind: 'lapsed', params: { months: 6 }, sort: 2 }
const TAG_RX = { id: ID_RX, name: '도수', enabled: true, kind: 'rx', params: { group: 'g-1' }, sort: 3 }

// revisit_plan()이 주는 JSON 꼴(jsonb_build_object — 시각은 timestamptz 글자, 날짜는 'YYYY-MM-DD')
const PLAN_ROW = {
  enabled: true,
  autoOn: true,
  firstOpenOn: true,
  eveningOn: false,
  eveningAt: '19:30',
  pcTag: PC,
  revisitHospital: 4321,
  testedAt: '2026-12-01T08:47:00.123456+00:00',
  stopError: null,
  stopAt: null,
  throughDay: '2026-11-30',
  firstFrom: '2025-12-02',
  firstTo: '2026-12-01',
  firstState: 'done',
  firstPausedOn: null,
  firstFinishedAt: '2026-12-01T09:10:00+00:00',
  today: '2026-12-01',
  tags: [TAG_FU, TAG_RECALL, TAG_LAPSED, TAG_RX],
}
const PLAN: RevisitPlan = PLAN_ROW as RevisitPlan

describe('loadRevisitPlan(): rpc revisit_plan → RevisitPlan | null', () => {
  it('AC-9716.5: revisit_plan을 인자 없이 한 번만 부르고 표는 읽지 않는다 — 설정 칸과 꼬리표 규칙을 그대로 옮긴다', async () => {
    const calls = fakeSb({ data: PLAN_ROW, error: null, status: 200 })
    await expect(loadRevisitPlan()).resolves.toEqual(PLAN)
    expect(calls).toEqual([{ rpc: 'revisit_plan', args: undefined }])
  })

  it('AC-9716.5: 답이 null이면(보는 중·승인 전·병원 없음·줄 없음) null', async () => {
    fakeSb({ data: null, error: null, status: 200 })
    await expect(loadRevisitPlan()).resolves.toBeNull()
  })

  it('AC-9716.5: 멈춤 오류·처음 1년 넣는 중·넣는 PC 없음 꼴도 그대로 옮긴다', async () => {
    const row = {
      ...PLAN_ROW,
      pcTag: null,
      revisitHospital: null,
      testedAt: null,
      stopError: 'E-REVISIT-IP',
      stopAt: '2026-12-01T10:00:00+00:00',
      throughDay: null,
      firstState: 'running',
      firstPausedOn: '2026-12-01',
      firstFinishedAt: null,
      tags: [],
    }
    fakeSb({ data: row, error: null, status: 200 })
    await expect(loadRevisitPlan()).resolves.toEqual(row)
  })

  it('AC-9716.5: 틀린 꼬리표 줄은 readRule로 빼고 나머지는 서버 차례 그대로 둔다', async () => {
    const tags = [
      TAG_FU,
      { ...TAG_RECALL, kind: 'xx' },
      { ...TAG_LAPSED, params: { months: 2 } },
      { ...TAG_RX, id: 'not-a-uuid' },
      { ...TAG_FU, id: ID_RECALL, name: '재진', params: { split: 'all', days: 91, cond: false } },
      'x',
      TAG_LAPSED,
    ]
    fakeSb({ data: { ...PLAN_ROW, tags }, error: null, status: 200 })
    const plan = await loadRevisitPlan()
    expect(plan?.tags).toEqual([TAG_FU, TAG_LAPSED])
  })

  it('AC-9716.5·AC-9719.1: 돌려주는 값에는 정한 칸만 있다(답에 다른 칸이 섞여도 — 꼬리표 줄 안쪽까지)', async () => {
    const row = {
      ...PLAN_ROW,
      hospital_id: 'h-1',
      tags_seeded: true,
      tags: [{ ...TAG_FU, hospital_id: 'h-1', params: { ...TAG_FU.params, extra: 1 } }],
    }
    fakeSb({ data: row, error: null, status: 200 })
    const plan = await loadRevisitPlan()
    expect(Object.keys(plan ?? {}).sort()).toEqual(Object.keys(PLAN_ROW).sort())
    expect(plan?.tags).toEqual([TAG_FU])
  })

  it.each([
    ['목록', [PLAN_ROW]],
    ['글자', 'x'],
    ['enabled 글자', { ...PLAN_ROW, enabled: 'true' }],
    ['autoOn 없음', { ...PLAN_ROW, autoOn: undefined }],
    ['저녁 시각 꼴', { ...PLAN_ROW, eveningAt: '7:30' }],
    ['저녁 시각 24:00', { ...PLAN_ROW, eveningAt: '24:00' }],
    ['pcTag 대문자', { ...PLAN_ROW, pcTag: '0123456789ABCDEF' }],
    ['병원 번호 0', { ...PLAN_ROW, revisitHospital: 0 }],
    ['병원 번호 글자', { ...PLAN_ROW, revisitHospital: '4321' }],
    ['시험 시각 꼴', { ...PLAN_ROW, testedAt: 'yesterday' }],
    ['모르는 멈춤 오류', { ...PLAN_ROW, stopError: 'E-REVISIT-NET' }],
    ['날짜 꼴', { ...PLAN_ROW, throughDay: '2026/11/30' }],
    ['처음 1년 상태', { ...PLAN_ROW, firstState: 'paused' }],
    ['오늘 없음', { ...PLAN_ROW, today: null }],
    ['꼬리표 목록 아님', { ...PLAN_ROW, tags: null }],
  ])('AC-9716.5: 계획 꼴이 틀리면(%s) 꺼짐으로 보이지 않고 E-REVISIT-READ', async (_label, data) => {
    fakeSb({ data, error: null, status: 200 })
    await caught(() => loadRevisitPlan(), 'E-REVISIT-READ')
  })

  it('AC-9716.5: 오류 답·네트워크 터짐·클라이언트 만들기 실패면 E-REVISIT-READ이고 DB 글을 싣지 않는다', async () => {
    fakeSb({ data: null, error: dbError('42501'), status: 401 })
    await caught(() => loadRevisitPlan(), 'E-REVISIT-READ')
    fakeSb(new Error(SECRET))
    await caught(() => loadRevisitPlan(), 'E-REVISIT-READ')
    state.throws = true
    await caught(() => loadRevisitPlan(), 'E-REVISIT-READ')
  })

  it('AC-9716.5: 진짜 클라이언트로도 POST /rpc/revisit_plan 한 번, 몸통은 빈 객체이고 null이면 null', async () => {
    const fakeFetch = realSb(() => new Response('null', { status: 200, headers: { 'Content-Type': 'application/json' } }))
    await expect(loadRevisitPlan()).resolves.toBeNull()
    expect(fakeFetch).toHaveBeenCalledTimes(1)
    const { url, init, body } = requestOf(fakeFetch)
    expect(url.pathname).toBe('/rest/v1/rpc/revisit_plan')
    expect([...url.searchParams.keys()]).toEqual([])
    expect(init?.method).toBe('POST')
    expect(body).toEqual({})
  })

  it('AC-9716.5: 진짜 클라이언트로 받은 계획 JSON을 옮긴다', async () => {
    realSb(() => new Response(JSON.stringify(PLAN_ROW), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    await expect(loadRevisitPlan()).resolves.toEqual(PLAN)
  })
})

describe('saveRevisitSchedule(): revisit_settings 네 칸 upsert', () => {
  const SCHEDULE = { autoOn: false, firstOpenOn: true, eveningOn: false, eveningAt: '20:15' }

  it('AC-9707.3: revisit_settings에 auto_on·first_open_on·evening_on·evening_at 넷만 onConflict hospital_id로 한 번 upsert한다', async () => {
    const calls = fakeSb()
    await expect(saveRevisitSchedule(SCHEDULE)).resolves.toBeUndefined()
    expect(calls).toEqual([
      {
        table: 'revisit_settings',
        op: 'upsert',
        body: { auto_on: false, first_open_on: true, evening_on: false, evening_at: '20:15' },
        options: { onConflict: 'hospital_id' },
      },
    ])
  })

  it('AC-9707.3·AC-9719.1: 몸통에 hospital_id·updated_at·enabled·defaults가 없다(넘어온 값에 다른 칸이 섞여도)', async () => {
    const calls = fakeSb()
    const given = { ...SCHEDULE, hospital_id: 'h-1', enabled: true, updated_at: 'x', pcTag: PC } as typeof SCHEDULE
    await saveRevisitSchedule(given)
    expect(Object.keys(calls[0]?.body as object).sort()).toEqual(['auto_on', 'evening_at', 'evening_on', 'first_open_on'])
  })

  it.each([
    ['시각 24:00', { ...SCHEDULE, eveningAt: '24:00' }],
    ['시각 한 자리', { ...SCHEDULE, eveningAt: '7:30' }],
    ['시각 빈칸', { ...SCHEDULE, eveningAt: '19:30 ' }],
    ['켜기 글자', { ...SCHEDULE, autoOn: 'true' }],
  ])('AC-9707.3: 값이 틀리면(%s) 보내지 않고 E-REVISIT-SAVE', async (_label, value) => {
    const calls = fakeSb()
    await caught(() => saveRevisitSchedule(value as typeof SCHEDULE), 'E-REVISIT-SAVE')
    expect(calls).toEqual([])
  })

  it('AC-9707.3: 저장 오류 답·네트워크 터짐·클라이언트 만들기 실패면 E-REVISIT-SAVE이고 DB 글을 싣지 않는다', async () => {
    fakeSb({ data: null, error: dbError('42501'), status: 403 })
    await caught(() => saveRevisitSchedule(SCHEDULE), 'E-REVISIT-SAVE')
    fakeSb(new Error(SECRET))
    await caught(() => saveRevisitSchedule(SCHEDULE), 'E-REVISIT-SAVE')
    state.throws = true
    await caught(() => saveRevisitSchedule(SCHEDULE), 'E-REVISIT-SAVE')
  })

  it('AC-9707.3: 진짜 클라이언트로도 POST 한 번, 같은 줄 덮어쓰기, 네 칸만 보낸다', async () => {
    const fakeFetch = realSb(() => new Response(null, { status: 201 }))
    await saveRevisitSchedule(SCHEDULE)
    expect(fakeFetch).toHaveBeenCalledTimes(1)
    const { url, init, body } = requestOf(fakeFetch)
    expect(url.pathname).toBe('/rest/v1/revisit_settings')
    expect(url.searchParams.get('on_conflict')).toBe('hospital_id')
    expect(url.searchParams.has('hospital_id')).toBe(false)
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('Prefer')).toContain('resolution=merge-duplicates')
    expect(body).toEqual({ auto_on: false, first_open_on: true, evening_on: false, evening_at: '20:15' })
  })
})

// revisit_runs 한 줄(PostgREST select 꼴 — 칸 이름은 DB 그대로)
const RUN_ROW = {
  id: RUN_ID,
  kind: 'first',
  day_from: '2025-12-02',
  day_to: '2026-12-01',
  started_at: '2026-12-01T08:47:00.123456+00:00',
  beat_at: '2026-12-01T08:52:10.5+00:00',
  finished_at: null,
  stopped: false,
  error: null,
  planned: 3456,
  planned_visit: 3000,
  planned_tag_only: 456,
  batches_total: 7,
  batches_done: 2,
  picked: 1000,
  created: 700,
  updated: 250,
  same: 20,
  no_phone: 18,
  rejected: 2,
  duplicate: 10,
  tag_only: 40,
  tag_counts: { [ID_FU]: 120, [ID_LAPSED]: 33 },
}
const RUN: RevisitRun = {
  id: RUN_ID,
  kind: 'first',
  from: '2025-12-02',
  to: '2026-12-01',
  startedAt: '2026-12-01T08:47:00.123456+00:00',
  beatAt: '2026-12-01T08:52:10.5+00:00',
  finishedAt: null,
  stopped: false,
  error: null,
  planned: 3456,
  plannedVisit: 3000,
  plannedTagOnly: 456,
  batchesTotal: 7,
  batchesDone: 2,
  counts: { picked: 1000, created: 700, updated: 250, same: 20, noPhone: 18, rejected: 2, duplicate: 10, tagOnly: 40 },
  tagCounts: { [ID_FU]: 120, [ID_LAPSED]: 33 },
}
const RUN_COLUMNS =
  'id, kind, day_from, day_to, started_at, beat_at, finished_at, stopped, error, planned, planned_visit, planned_tag_only, batches_total, batches_done, picked, created, updated, same, no_phone, rejected, duplicate, tag_only, tag_counts'

describe('listRevisitRuns(): revisit_runs 최근 줄', () => {
  it('AC-9719.1: revisit_runs에서 숫자·날짜·오류 칸만 골라 started_at 내림차순 10줄을 읽고 병원으로 거르지 않는다', async () => {
    const calls = fakeSb({ data: [], error: null, status: 200 })
    await expect(listRevisitRuns()).resolves.toEqual([])
    expect(calls).toEqual([
      { table: 'revisit_runs', op: 'select', columns: RUN_COLUMNS, order: ['started_at', { ascending: false }], limit: 10 },
    ])
  })

  it('AC-9719.1: 몇 줄 읽을지 넘기면 그대로 쓴다', async () => {
    const calls = fakeSb({ data: [], error: null, status: 200 })
    await listRevisitRuns(3)
    expect(calls[0]?.limit).toBe(3)
  })

  it('AC-9719.1: DB 칸 이름을 화면 모양(RevisitRun)으로 바꾼다 — 끝난 줄·실패 줄·멈춘 줄', async () => {
    const done = { ...RUN_ROW, id: ID_RECALL, kind: 'evening', day_from: '2026-11-30', day_to: '2026-11-30', finished_at: '2026-12-01T10:31:00+00:00', planned: null, planned_visit: null, planned_tag_only: null, batches_total: null, tag_counts: {} }
    const failed = { ...done, id: ID_LAPSED, kind: 'manual', day_from: null, day_to: null, error: 'E-REVISIT-KEY', stopped: true }
    fakeSb({ data: [RUN_ROW, done, failed], error: null, status: 200 })
    await expect(listRevisitRuns()).resolves.toEqual([
      RUN,
      { ...RUN, id: ID_RECALL, kind: 'evening', from: '2026-11-30', to: '2026-11-30', finishedAt: '2026-12-01T10:31:00+00:00', planned: null, plannedVisit: null, plannedTagOnly: null, batchesTotal: null, tagCounts: {} },
      { ...RUN, id: ID_LAPSED, kind: 'manual', from: null, to: null, finishedAt: '2026-12-01T10:31:00+00:00', error: 'E-REVISIT-KEY', stopped: true, planned: null, plannedVisit: null, plannedTagOnly: null, batchesTotal: null, tagCounts: {} },
    ])
  })

  it('AC-9719.1: 돌려주는 줄에는 정한 칸만 있다(hospital_id·pc_tag가 섞여 와도)', async () => {
    fakeSb({ data: [{ ...RUN_ROW, hospital_id: 'h-1', pc_tag: PC }], error: null, status: 200 })
    const [run] = await listRevisitRuns()
    expect(Object.keys(run ?? {}).sort()).toEqual(Object.keys(RUN).sort())
    expect(Object.keys(run?.counts ?? {}).sort()).toEqual(Object.keys(RUN.counts).sort())
  })

  it.each([
    ['모르는 종류', { kind: 'nightly' }],
    ['id 꼴', { id: 'run-1' }],
    ['음수', { picked: -1 }],
    ['소수', { created: 1.5 }],
    ['너무 큼', { same: 1_000_001 }],
    ['오류 번호 꼴', { error: 'boom' }],
    ['날짜 꼴', { day_from: '2025/12/02' }],
    ['시작 시각 없음', { started_at: null }],
    ['멈춤 글자', { stopped: 'false' }],
    ['꼬리표 수 목록', { tag_counts: [1, 2] }],
  ])('AC-9719.1: 꼴이 틀린 줄(%s)은 빼고 나머지는 둔다', async (_label, patch) => {
    fakeSb({ data: [{ ...RUN_ROW, ...patch }, { ...RUN_ROW, id: ID_FU }], error: null, status: 200 })
    await expect(listRevisitRuns()).resolves.toEqual([{ ...RUN, id: ID_FU }])
  })

  it('AC-9719.1: 꼬리표 수에서 id 꼴이 아니거나 숫자가 아닌 칸은 뺀다', async () => {
    fakeSb({ data: [{ ...RUN_ROW, tag_counts: { [ID_FU]: 3, 'F/U': 4, [ID_RX]: '5', [ID_LAPSED]: -1 } }], error: null, status: 200 })
    const [run] = await listRevisitRuns()
    expect(run?.tagCounts).toEqual({ [ID_FU]: 3 })
  })

  it('AC-9719.1: 답이 목록이 아니거나 오류·터짐이면 빈 목록이 아니라 E-REVISIT-READ', async () => {
    fakeSb({ data: null, error: null, status: 200 })
    await caught(() => listRevisitRuns(), 'E-REVISIT-READ')
    fakeSb({ data: null, error: dbError('42501'), status: 401 })
    await caught(() => listRevisitRuns(), 'E-REVISIT-READ')
    fakeSb(new Error(SECRET))
    await caught(() => listRevisitRuns(), 'E-REVISIT-READ')
  })

  it('AC-9719.1: 진짜 클라이언트로도 GET 한 번 — 칸 목록·내림차순·10줄, 병원 거르기 없음', async () => {
    const fakeFetch = realSb(() => new Response(JSON.stringify([RUN_ROW]), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    await expect(listRevisitRuns()).resolves.toEqual([RUN])
    const { url, init } = requestOf(fakeFetch)
    expect(url.pathname).toBe('/rest/v1/revisit_runs')
    expect(url.searchParams.get('select')).toBe(RUN_COLUMNS.replaceAll(' ', ''))
    expect(url.searchParams.get('order')).toBe('started_at.desc')
    expect(url.searchParams.get('limit')).toBe('10')
    expect(url.searchParams.has('hospital_id')).toBe(false)
    expect(init?.method ?? 'GET').toBe('GET')
  })
})

const DRAFT: RevisitTagDraft & { sort: number } = {
  id: null,
  name: '재진',
  enabled: true,
  kind: 'fu',
  params: { split: '주사', days: 14, cond: true },
  sort: 4,
}

describe('addRevisitTag(): revisit_tags 넣기', () => {
  it('AC-9708.6: revisit_tags에 name·enabled·kind·params·sort 다섯 칸만 한 번 넣는다', async () => {
    const calls = fakeSb({ data: null, error: null, status: 201 })
    await expect(addRevisitTag(DRAFT)).resolves.toBeUndefined()
    expect(calls).toEqual([
      { table: 'revisit_tags', op: 'insert', body: { name: '재진', enabled: true, kind: 'fu', params: { split: '주사', days: 14, cond: true }, sort: 4 } },
    ])
  })

  it('AC-9708.6: 이름 앞뒤 빈칸을 빼고 보낸다', async () => {
    const calls = fakeSb({ data: null, error: null, status: 201 })
    await addRevisitTag({ ...DRAFT, name: '  재진\t' })
    expect((calls[0]?.body as { name: string }).name).toBe('재진')
  })

  it.each([
    ['정기 주사', { kind: 'recall', params: { rule: 'vitamin-d', days: 180, past: false } }, { rule: 'vitamin-d', days: 180, past: false }],
    ['장기 미방문', { kind: 'lapsed', params: { months: 12 } }, { months: 12 }],
    ['마지막 진료', { kind: 'rx', params: { group: 'g-2' } }, { group: 'g-2' }],
    ['params에 다른 칸', { kind: 'lapsed', params: { months: 3, chart: '12345' } }, { months: 3 }],
  ])('AC-9708.6·AC-9719.1: 조건(%s)의 params는 정한 칸만 골라 새로 만든다', async (_label, patch, params) => {
    const calls = fakeSb({ data: null, error: null, status: 201 })
    await addRevisitTag({ ...DRAFT, ...patch } as RevisitTagDraft & { sort: number })
    expect((calls[0]?.body as { params: unknown }).params).toEqual(params)
  })

  it('AC-9708.6·AC-9719.1: 몸통에 id·hospital_id·updated_at이 없다(넘어온 값에 섞여도)', async () => {
    const calls = fakeSb({ data: null, error: null, status: 201 })
    await addRevisitTag({ ...DRAFT, id: ID_FU, hospital_id: 'h-1', updated_at: 'x' } as RevisitTagDraft & { sort: number })
    expect(Object.keys(calls[0]?.body as object).sort()).toEqual(['enabled', 'kind', 'name', 'params', 'sort'])
  })

  it('AC-9708.6: 10개를 넘으면(23514) 까닭 limit, 같은 이름(23505)이면 까닭 same — 번호는 E-REVISIT-SAVE', async () => {
    fakeSb({ data: null, error: dbError('23514'), status: 400 })
    await caught(() => addRevisitTag(DRAFT), 'E-REVISIT-SAVE', 'limit')
    fakeSb({ data: null, error: dbError('23505'), status: 409 })
    await caught(() => addRevisitTag(DRAFT), 'E-REVISIT-SAVE', 'same')
  })

  it('AC-9708.6: 그 밖 오류·터짐·클라이언트 만들기 실패면 까닭 failed', async () => {
    fakeSb({ data: null, error: dbError('42501'), status: 403 })
    await caught(() => addRevisitTag(DRAFT), 'E-REVISIT-SAVE')
    fakeSb(new Error(SECRET))
    await caught(() => addRevisitTag(DRAFT), 'E-REVISIT-SAVE')
    state.throws = true
    await caught(() => addRevisitTag(DRAFT), 'E-REVISIT-SAVE')
  })

  it.each([
    ['빈 이름', { name: '   ' }],
    ['안쪽 빈칸', { name: '장기 미방문' }],
    ['21자', { name: '가'.repeat(21) }],
    ['날 수 범위 밖', { params: { split: 'all', days: 91, cond: false } }],
    ['모르는 조건', { kind: 'xx' }],
    ['순서 100', { sort: 100 }],
    ['켜기 글자', { enabled: 'yes' }],
  ])('AC-9708.6: 꼬리표가 틀리면(%s) 보내지 않고 까닭 failed — DB 검사(23514)가 10개 까닭으로 읽히지 않게', async (_label, patch) => {
    const calls = fakeSb({ data: null, error: null, status: 201 })
    await caught(() => addRevisitTag({ ...DRAFT, ...patch } as RevisitTagDraft & { sort: number }), 'E-REVISIT-SAVE')
    expect(calls).toEqual([])
  })

  it('AC-9708.6: 진짜 클라이언트로도 POST /revisit_tags 한 번, 다섯 칸만 보낸다', async () => {
    const fakeFetch = realSb(() => new Response(null, { status: 201 }))
    await addRevisitTag({ ...DRAFT, name: ' 재진 ' })
    const { url, init, body } = requestOf(fakeFetch)
    expect(url.pathname).toBe('/rest/v1/revisit_tags')
    expect(url.searchParams.has('hospital_id')).toBe(false)
    expect(init?.method).toBe('POST')
    expect(body).toEqual({ name: '재진', enabled: true, kind: 'fu', params: { split: '주사', days: 14, cond: true }, sort: 4 })
  })

  it.each([
    ['23514', 400, 'limit'],
    ['23505', 409, 'same'],
    ['42501', 403, 'failed'],
  ])('AC-9708.6: 진짜 클라이언트에서 %s 답이면 까닭 %s', async (code, status, reason) => {
    realSb(() => new Response(JSON.stringify(dbError(code)), { status, headers: { 'Content-Type': 'application/json' } }))
    await caught(() => addRevisitTag(DRAFT), 'E-REVISIT-SAVE', reason)
  })
})

describe('updateRevisitTag(): revisit_tags 고치기', () => {
  it('AC-9708.6: 그 id 줄만 고치고 몸통은 넘긴 칸(name·enabled·kind·params)만 — 이름 앞뒤 빈칸 뺌', async () => {
    const calls = fakeSb({ data: null, error: null, status: 204 })
    await expect(
      updateRevisitTag(ID_FU, { id: ID_FU, name: ' 정기주사2 ', enabled: true, kind: 'recall', params: { rule: 'all', days: 60, past: true } }),
    ).resolves.toBeUndefined()
    expect(calls).toEqual([
      {
        table: 'revisit_tags',
        op: 'update',
        body: { name: '정기주사2', enabled: true, kind: 'recall', params: { rule: 'all', days: 60, past: true } },
        eq: [['id', ID_FU]],
      },
    ])
  })

  it('AC-9708.7: 스위치는 enabled만 보낸다', async () => {
    const calls = fakeSb({ data: null, error: null, status: 204 })
    await updateRevisitTag(ID_RECALL, { enabled: false })
    expect(calls).toEqual([{ table: 'revisit_tags', op: 'update', body: { enabled: false }, eq: [['id', ID_RECALL]] }])
  })

  it('AC-9708.6·AC-9719.1: 몸통에 id·sort·hospital_id·updated_at이 없다(넘어온 값에 섞여도)', async () => {
    const calls = fakeSb({ data: null, error: null, status: 204 })
    await updateRevisitTag(ID_FU, { id: ID_FU, name: 'F/U', sort: 3, hospital_id: 'h-1', updated_at: 'x' } as Partial<RevisitTagDraft>)
    expect(calls[0]?.body).toEqual({ name: 'F/U' })
  })

  it('AC-9708.6: 같은 이름으로 고치면(23505) 까닭 same, 그 밖(23514 포함)은 failed', async () => {
    fakeSb({ data: null, error: dbError('23505'), status: 409 })
    await caught(() => updateRevisitTag(ID_FU, { name: '정기주사' }), 'E-REVISIT-SAVE', 'same')
    fakeSb({ data: null, error: dbError('23514'), status: 400 })
    await caught(() => updateRevisitTag(ID_FU, { name: '정기주사' }), 'E-REVISIT-SAVE', 'failed')
    fakeSb(new Error(SECRET))
    await caught(() => updateRevisitTag(ID_FU, { enabled: true }), 'E-REVISIT-SAVE')
  })

  it.each([
    ['id 꼴', 'tag-1', { enabled: true }],
    ['빈 이름', ID_FU, { name: ' ' }],
    ['안쪽 빈칸', ID_FU, { name: 'F U' }],
    ['조건만 바꿈', ID_FU, { kind: 'lapsed' }],
    ['params만 바꿈', ID_FU, { params: { months: 3 } }],
    ['조건과 맞지 않는 params', ID_FU, { kind: 'lapsed', params: { months: 2 } }],
    ['켜기 글자', ID_FU, { enabled: 'no' }],
  ])('AC-9708.6: 틀리면(%s) 보내지 않고 E-REVISIT-SAVE', async (_label, id, patch) => {
    const calls = fakeSb({ data: null, error: null, status: 204 })
    await caught(() => updateRevisitTag(id, patch as Partial<RevisitTagDraft>), 'E-REVISIT-SAVE')
    expect(calls).toEqual([])
  })

  it('AC-9708.7: 진짜 클라이언트로도 PATCH /revisit_tags?id=eq.… 한 번, enabled만 보낸다', async () => {
    const fakeFetch = realSb(() => new Response(null, { status: 204 }))
    await updateRevisitTag(ID_FU, { enabled: false })
    const { url, init, body } = requestOf(fakeFetch)
    expect(url.pathname).toBe('/rest/v1/revisit_tags')
    expect([...url.searchParams.entries()]).toEqual([['id', `eq.${ID_FU}`]])
    expect(init?.method).toBe('PATCH')
    expect(body).toEqual({ enabled: false })
  })
})

describe('deleteRevisitTag(): revisit_tags 지우기', () => {
  it('AC-9708.7: 그 id 줄만 지운다(몸통 없음)', async () => {
    const calls = fakeSb({ data: null, error: null, status: 204 })
    await expect(deleteRevisitTag(ID_LAPSED)).resolves.toBeUndefined()
    expect(calls).toEqual([{ table: 'revisit_tags', op: 'delete', eq: [['id', ID_LAPSED]] }])
  })

  it('AC-9708.7: id 꼴이 아니면 보내지 않고, 오류·터짐이면 E-REVISIT-SAVE', async () => {
    const calls = fakeSb({ data: null, error: null, status: 204 })
    await caught(() => deleteRevisitTag('*'), 'E-REVISIT-SAVE')
    expect(calls).toEqual([])
    fakeSb({ data: null, error: dbError('42501'), status: 403 })
    await caught(() => deleteRevisitTag(ID_LAPSED), 'E-REVISIT-SAVE')
    fakeSb(new Error(SECRET))
    await caught(() => deleteRevisitTag(ID_LAPSED), 'E-REVISIT-SAVE')
  })

  it('AC-9708.7: 진짜 클라이언트로도 DELETE /revisit_tags?id=eq.… 한 번', async () => {
    const fakeFetch = realSb(() => new Response(null, { status: 204 }))
    await deleteRevisitTag(ID_LAPSED)
    const { url, init, body } = requestOf(fakeFetch)
    expect(url.pathname).toBe('/rest/v1/revisit_tags')
    expect([...url.searchParams.entries()]).toEqual([['id', `eq.${ID_LAPSED}`]])
    expect(init?.method).toBe('DELETE')
    expect(body).toBeUndefined()
  })
})

describe('linkRevisit() · noteRevisitTest(): rpc revisit_link · revisit_test', () => {
  it('AC-9719.1: revisit_link({ p_pc, p_hospital })를 한 번만 부른다', async () => {
    const calls = fakeSb({ data: null, error: null, status: 204 })
    await expect(linkRevisit(PC, 4321)).resolves.toBeUndefined()
    expect(calls).toEqual([{ rpc: 'revisit_link', args: { p_pc: PC, p_hospital: 4321 } }])
  })

  it.each([
    ['pc 표시 대문자', '0123456789ABCDEF', 4321],
    ['pc 표시 짧음', '0123', 4321],
    ['병원 번호 0', PC, 0],
    ['병원 번호 소수', PC, 1.5],
    ['병원 번호 int 넘음', PC, 2_147_483_648],
  ])('AC-9719.1: 값이 틀리면(%s) 부르지 않고 E-REVISIT-SAVE', async (_label, pc, hospital) => {
    const calls = fakeSb()
    await caught(() => linkRevisit(pc, hospital), 'E-REVISIT-SAVE')
    expect(calls).toEqual([])
  })

  it('AC-9719.1: revisit_link 거절(42501 데스크·꺼짐)·터짐이면 E-REVISIT-SAVE', async () => {
    fakeSb({ data: null, error: dbError('42501'), status: 403 })
    await caught(() => linkRevisit(PC, 4321), 'E-REVISIT-SAVE')
    fakeSb(new Error(SECRET))
    await caught(() => linkRevisit(PC, 4321), 'E-REVISIT-SAVE')
  })

  it('AC-9719.1: revisit_test({ p_pc, p_error })를 한 번만 부른다 — 되면 null, 아니면 번호만', async () => {
    const calls = fakeSb({ data: null, error: null, status: 204 })
    await noteRevisitTest(PC, null)
    await noteRevisitTest(PC, 'E-REVISIT-IP')
    expect(calls).toEqual([
      { rpc: 'revisit_test', args: { p_pc: PC, p_error: null } },
      { rpc: 'revisit_test', args: { p_pc: PC, p_error: 'E-REVISIT-IP' } },
    ])
  })

  it.each([
    ['pc 표시 꼴', 'abc', null],
    ['번호 꼴 아님', PC, '리비짓이 막았어요'],
    ['번호 소문자', PC, 'e-revisit-ip'],
  ])('AC-9719.1: revisit_test 값이 틀리면(%s) 부르지 않고 E-REVISIT-SAVE', async (_label, pc, error) => {
    const calls = fakeSb()
    await caught(() => noteRevisitTest(pc, error), 'E-REVISIT-SAVE')
    expect(calls).toEqual([])
  })

  it('AC-9719.1: 진짜 클라이언트로도 POST /rpc/revisit_link 한 번, 몸통은 두 인자뿐', async () => {
    const fakeFetch = realSb(() => new Response(null, { status: 204 }))
    await linkRevisit(PC, 4321)
    const { url, init, body } = requestOf(fakeFetch)
    expect(url.pathname).toBe('/rest/v1/rpc/revisit_link')
    expect(init?.method).toBe('POST')
    expect(body).toEqual({ p_pc: PC, p_hospital: 4321 })
  })
})

describe('claimRevisitRun(): rpc revisit_claim → 기록 줄 id | null', () => {
  const CLAIM = { kind: 'first' as const, from: '2025-12-02', to: '2026-12-01', pcTag: PC, manual: false }

  it('AC-9719.1: revisit_claim({ p_kind, p_from, p_to, p_pc, p_manual })을 한 번만 부르고 잡은 줄 id를 준다', async () => {
    const calls = fakeSb({ data: RUN_ID, error: null, status: 200 })
    await expect(claimRevisitRun(CLAIM)).resolves.toBe(RUN_ID)
    expect(calls).toEqual([
      { rpc: 'revisit_claim', args: { p_kind: 'first', p_from: '2025-12-02', p_to: '2026-12-01', p_pc: PC, p_manual: false } },
    ])
  })

  it('AC-9719.1: 기간이 없으면 p_from·p_to null을 보내고, 잡지 못하면(다른 넣기가 돎·할 일 없음) null', async () => {
    const calls = fakeSb({ data: null, error: null, status: 200 })
    await expect(claimRevisitRun({ kind: 'manual', from: null, to: null, pcTag: PC, manual: true })).resolves.toBeNull()
    expect(calls).toEqual([{ rpc: 'revisit_claim', args: { p_kind: 'manual', p_from: null, p_to: null, p_pc: PC, p_manual: true } }])
  })

  it.each([
    ['모르는 종류', { kind: 'nightly' }],
    ['날짜 꼴', { from: '2025/12/02' }],
    ['한쪽만 null', { from: null }],
    ['pc 표시 꼴', { pcTag: 'PC-1' }],
    ['manual 글자', { manual: 'true' }],
  ])('AC-9719.1: 값이 틀리면(%s) 부르지 않고 E-REVISIT-SAVE', async (_label, patch) => {
    const calls = fakeSb()
    await caught(() => claimRevisitRun({ ...CLAIM, ...patch } as typeof CLAIM), 'E-REVISIT-SAVE')
    expect(calls).toEqual([])
  })

  it.each([['id 꼴 아님', 'run-1'], ['숫자', 7], ['참', true]])('AC-9719.1: 답이 %s이면 E-REVISIT-SAVE', async (_label, data) => {
    fakeSb({ data, error: null, status: 200 })
    await caught(() => claimRevisitRun(CLAIM), 'E-REVISIT-SAVE')
  })

  it('AC-9719.1: 거절(데스크 manual 42501 · 기간 22023)·터짐이면 E-REVISIT-SAVE', async () => {
    fakeSb({ data: null, error: dbError('42501'), status: 403 })
    await caught(() => claimRevisitRun({ ...CLAIM, kind: 'manual', manual: true }), 'E-REVISIT-SAVE')
    fakeSb({ data: null, error: dbError('22023'), status: 400 })
    await caught(() => claimRevisitRun(CLAIM), 'E-REVISIT-SAVE')
    fakeSb(new Error(SECRET))
    await caught(() => claimRevisitRun(CLAIM), 'E-REVISIT-SAVE')
  })

  it('AC-9719.1: 진짜 클라이언트로도 POST /rpc/revisit_claim 한 번, 다섯 인자뿐이고 id 답을 준다', async () => {
    const fakeFetch = realSb(() => new Response(JSON.stringify(RUN_ID), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    await expect(claimRevisitRun(CLAIM)).resolves.toBe(RUN_ID)
    const { url, body } = requestOf(fakeFetch)
    expect(url.pathname).toBe('/rest/v1/rpc/revisit_claim')
    expect(body).toEqual({ p_kind: 'first', p_from: '2025-12-02', p_to: '2026-12-01', p_pc: PC, p_manual: false })
  })
})

describe('reportRevisitRun(): rpc revisit_report', () => {
  const ALL_COUNTS = {
    picked: 500,
    created: 300,
    updated: 150,
    same: 20,
    noPhone: 25,
    rejected: 5,
    duplicate: 3,
    tagOnly: 40,
    batches: 1,
    planned: 3456,
    plannedVisit: 3000,
    plannedTagOnly: 456,
    batchesLeft: 6,
  }

  it('AC-9719.1: counts 열쇠는 더하기 아홉 + 미리 세기 넷, 이 목록 그대로다', () => {
    expect([...REVISIT_COUNT_KEYS]).toEqual([
      'picked',
      'created',
      'updated',
      'same',
      'noPhone',
      'rejected',
      'duplicate',
      'tagOnly',
      'batches',
      'planned',
      'plannedVisit',
      'plannedTagOnly',
      'batchesLeft',
    ])
  })

  it('AC-9719.1: revisit_report({ p_run, p_done, p_stopped, p_error, p_counts, p_tag_counts })를 한 번만 부른다 — 꼬리표 수가 없으면 null', async () => {
    const calls = fakeSb({ data: null, error: null, status: 204 })
    await expect(reportRevisitRun({ run: RUN_ID, done: false, stopped: false, error: null, counts: ALL_COUNTS })).resolves.toBeUndefined()
    expect(calls).toEqual([
      { rpc: 'revisit_report', args: { p_run: RUN_ID, p_done: false, p_stopped: false, p_error: null, p_counts: ALL_COUNTS, p_tag_counts: null } },
    ])
  })

  it('AC-9719.1: 끝 보고 — 오류 번호·멈춤·꼬리표 id별 수를 그대로 보내고, 빈 counts도 된다', async () => {
    const calls = fakeSb({ data: null, error: null, status: 204 })
    await reportRevisitRun({ run: RUN_ID, done: true, stopped: true, error: 'E-REVISIT-NET', counts: {}, tagCounts: { [ID_FU]: 12, [ID_RX]: 0 } })
    expect(calls[0]?.args).toEqual({
      p_run: RUN_ID,
      p_done: true,
      p_stopped: true,
      p_error: 'E-REVISIT-NET',
      p_counts: {},
      p_tag_counts: { [ID_FU]: 12, [ID_RX]: 0 },
    })
  })

  it('AC-9719.1: counts·tagCounts는 넘긴 객체를 그대로 보내지 않고 정한 열쇠를 골라 새로 만든다', async () => {
    const calls = fakeSb({ data: null, error: null, status: 204 })
    const counts = { picked: 1, created: 1 }
    await reportRevisitRun({ run: RUN_ID, done: false, stopped: false, error: null, counts })
    const args = calls[0]?.args as { p_counts: unknown }
    expect(args.p_counts).toEqual(counts)
    expect(args.p_counts).not.toBe(counts)
  })

  it.each([
    ['모르는 열쇠', { counts: { picked: 1, name: '홍길동' } }],
    ['차트 열쇠', { counts: { chart: 12345 } }],
    ['음수', { counts: { picked: -1 } }],
    ['소수', { counts: { created: 0.5 } }],
    ['너무 큼', { counts: { planned: 1_000_001 } }],
    ['글자 숫자', { counts: { same: '3' } }],
    ['꼬리표 수 열쇠가 이름', { tagCounts: { 'F/U': 3 } }],
    ['꼬리표 수 음수', { tagCounts: { [ID_FU]: -1 } }],
    ['run id 꼴', { run: 'run-1' }],
    ['오류 번호 꼴', { error: '리비짓 오류' }],
    ['done 글자', { done: 'true' }],
  ])('AC-9719.1: 값이 틀리면(%s) 부르지 않고 E-REVISIT-SAVE', async (_label, patch) => {
    const calls = fakeSb()
    const report = { run: RUN_ID, done: false, stopped: false, error: null, counts: {}, ...patch }
    await caught(() => reportRevisitRun(report as Parameters<typeof reportRevisitRun>[0]), 'E-REVISIT-SAVE')
    expect(calls).toEqual([])
  })

  it('AC-9719.1: 거절(22023)·터짐이면 E-REVISIT-SAVE', async () => {
    fakeSb({ data: null, error: dbError('22023'), status: 400 })
    await caught(() => reportRevisitRun({ run: RUN_ID, done: true, stopped: false, error: null, counts: {} }), 'E-REVISIT-SAVE')
    fakeSb(new Error(SECRET))
    await caught(() => reportRevisitRun({ run: RUN_ID, done: true, stopped: false, error: null, counts: {} }), 'E-REVISIT-SAVE')
  })

  it('AC-9719.1: 진짜 클라이언트로도 POST /rpc/revisit_report 한 번, 여섯 인자뿐', async () => {
    const fakeFetch = realSb(() => new Response(null, { status: 204 }))
    await reportRevisitRun({ run: RUN_ID, done: false, stopped: false, error: null, counts: { picked: 2, batches: 1 }, tagCounts: { [ID_FU]: 1 } })
    const { url, body } = requestOf(fakeFetch)
    expect(url.pathname).toBe('/rest/v1/rpc/revisit_report')
    expect(body).toEqual({
      p_run: RUN_ID,
      p_done: false,
      p_stopped: false,
      p_error: null,
      p_counts: { picked: 2, batches: 1 },
      p_tag_counts: { [ID_FU]: 1 },
    })
  })
})

describe('AC-9719.1 서버로 가는 몸통 전체', () => {
  it('AC-9719.1: 설정·꼬리표·잡기·보고 몸통 어디에도 hospital_id·updated_at·환자 값 칸이 없다', async () => {
    const calls = fakeSb({ data: null, error: null, status: 200 })
    await saveRevisitSchedule({ autoOn: true, firstOpenOn: true, eveningOn: true, eveningAt: '19:30' })
    await addRevisitTag(DRAFT)
    await updateRevisitTag(ID_FU, { name: 'F/U', enabled: true, kind: 'fu', params: { split: 'all', days: 30, cond: false } })
    await deleteRevisitTag(ID_FU)
    await linkRevisit(PC, 4321)
    await noteRevisitTest(PC, null)
    await claimRevisitRun({ kind: 'evening', from: '2026-12-01', to: '2026-12-01', pcTag: PC, manual: false })
    await reportRevisitRun({ run: RUN_ID, done: true, stopped: false, error: null, counts: { picked: 3 }, tagCounts: { [ID_FU]: 3 } })
    expect(calls).toHaveLength(8)
    const sent = JSON.stringify(calls.map((c) => c.body ?? c.args ?? null))
    for (const word of ['hospital_id', 'updated_at', 'chart', 'phone', 'rrn', 'birth', 'name":"홍']) expect(sent).not.toContain(word)
  })
})
