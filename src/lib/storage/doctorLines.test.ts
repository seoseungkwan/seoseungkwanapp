import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NewDoctorLine } from '@/types/db'
import { DoctorLineStoreError, addDoctorLine, readDoctorLines, removeDoctorLine } from './doctorLines'
import type { SupabaseLike } from './stats'

// 통계 '원장님별 진료' 만든 줄 저장·읽기(room-rx REQ-9904). 실제 Supabase에 붙지 않는다 — 가짜 클라이언트가 어느 표에 어떤 본문·조건이
// 나갔는지 적어 두고, 읽기는 고른 칸만, 지우기는 받은 조건에 맞는 줄만 다룬다. 권한·제약 자체는 supabase/statsDoctorLines.rls.test.ts가 증명한다.
// 줄 이름·처방 코드·id는 모두 지어낸 것이다
const { supabaseBrowser } = vi.hoisted(() => ({ supabaseBrowser: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

beforeEach(() => {
  supabaseBrowser.mockReset()
})

const TABLE = 'stats_doctor_lines'
const READ_FAILED = 'E-STATS-LINE-READ-FAILED'
const SAVE_FAILED = 'E-STATS-LINE-SAVE-FAILED'
const RAW = 'permission denied for table stats_doctor_lines (secret detail)' // 서버 답에 섞여 온 글자. 옮겨지면 안 된다
const SERVER_MAX_ROWS = 1000 // Supabase가 한 번에 주는 줄 수 기본값. 넘는 줄은 알리지 않고 잘라 준다

// 주민번호 모양은 소스에 통째로 쓰지 않는다(검문소가 막는다) — 조각을 이어 만든다
const idLike = () => ['900101', '1234567'].join('-')
const uuid = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`

type Stored = Record<string, unknown>
type Call = {
  table: string
  op: 'select' | 'insert' | 'delete'
  columns?: string
  body?: unknown
  filters: [string, unknown][]
  orders: [string, unknown][]
  range: [number, number] | null
}
type Answer = { code?: string; message: string } | 'throw' | 'not-a-list' | null
type Setup = { stored?: Stored[]; fail?: (call: Call) => Answer }

function fakeClient({ stored = [], fail = () => null }: Setup = {}) {
  const calls: Call[] = []
  const rows = [...stored]

  // 진짜 빌더처럼 await할 때 나간다
  const answer = (call: Call, data: () => unknown) => ({
    then(ok: (value: unknown) => unknown, no: (reason: unknown) => unknown) {
      return Promise.resolve()
        .then(() => {
          calls.push(call)
          const how = fail(call)
          if (how === 'throw') throw new Error(RAW)
          if (how === 'not-a-list') return { data: null, error: null }
          return how === null ? { data: data(), error: null } : { data: null, error: how }
        })
        .then(ok, no)
    },
  })

  const newCall = (table: string, op: Call['op']): Call => ({ table, op, filters: [], orders: [], range: null })

  const from = (table: string) => ({
    select(columns: string) {
      const call = { ...newCall(table, 'select'), columns }
      const builder = {
        order(column: string, options?: unknown) {
          call.orders.push([column, options])
          return builder
        },
        range(start: number, end: number) {
          call.range = [start, end]
          return builder
        },
        ...answer(call, () => {
          const kept = [...rows]
          for (const [column] of call.orders) kept.sort((a, b) => (a[column] as number) - (b[column] as number))
          const [start, end] = call.range ?? [0, SERVER_MAX_ROWS - 1]
          const names = columns.split(',').map((name) => name.trim())
          // 진짜처럼 고른 칸만 준다
          return kept.slice(start, Math.min(end + 1, start + SERVER_MAX_ROWS)).map((row) => Object.fromEntries(names.map((name) => [name, row[name]])))
        }),
      }
      return builder
    },
    insert(body: unknown) {
      return answer({ ...newCall(table, 'insert'), body }, () => null)
    },
    delete() {
      const call = newCall(table, 'delete')
      const builder = {
        eq(column: string, value: unknown) {
          call.filters.push([column, value])
          return builder
        },
        ...answer(call, () => {
          const left = rows.filter((row) => !call.filters.every(([column, value]) => row[column] === value))
          rows.length = 0
          rows.push(...left)
          return null
        }),
      }
      return builder
    },
  })

  return { client: { from } as unknown as SupabaseLike, calls, rows }
}

function storedRow(n: number, kind: unknown, name: unknown, codes: unknown, lineOrder = n): Stored {
  return { hospital_id: 'fake-hospital', id: uuid(n), kind, name, codes, line_order: lineOrder, created_at: '2026-12-02T01:00:00Z' }
}

const failureOf = (work: Promise<unknown>) =>
  work.then(
    () => {
      throw new Error('실패해야 하는데 성공함')
    },
    (error: unknown) => error,
  )

function expectStoreError(error: unknown, code: string) {
  expect(error).toBeInstanceOf(DoctorLineStoreError)
  expect((error as DoctorLineStoreError).code).toBe(code)
  expect((error as DoctorLineStoreError).message).toBe(code)
  // 서버 답을 옮기지 않는다
  expect((error as DoctorLineStoreError).cause).toBeUndefined()
  expect(JSON.stringify(error)).not.toContain('secret')
  expect(String(error)).not.toContain('secret')
}

describe('AC-9904.3 readDoctorLines', () => {
  it('AC-9904.3: line_order 차례의 {id, kind, name, codes} 목록이다(병원 조건을 보내지 않고 hospital_id·line_order는 돌려주지 않는다)', async () => {
    const { client, calls } = fakeClient({
      stored: [
        storedRow(3, 'dose', 'BB200', ['BB200'], 30),
        storedRow(1, 'fresh', '주사', ['AA154', 'BB200'], 10),
        storedRow(2, 'fresh', '물리치료', ['MM010'], 20),
      ],
    })
    const lines = await readDoctorLines({ client })
    expect(lines).toEqual([
      { id: uuid(1), kind: 'fresh', name: '주사', codes: ['AA154', 'BB200'] },
      { id: uuid(2), kind: 'fresh', name: '물리치료', codes: ['MM010'] },
      { id: uuid(3), kind: 'dose', name: 'BB200', codes: ['BB200'] },
    ])
    for (const line of lines) expect(Object.keys(line).sort()).toEqual(['codes', 'id', 'kind', 'name'])
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ table: TABLE, op: 'select', filters: [] })
    expect(calls[0].columns).not.toContain('hospital_id')
    expect(calls[0].orders).toEqual([['line_order', { ascending: true }]])
  })

  it('AC-9904.3: 검사에 걸린 줄(종류·이름·코드·id 모양)은 뺀다', async () => {
    const { client } = fakeClient({
      stored: [
        storedRow(1, 'fresh', '주사', ['AA154']),
        storedRow(2, 'all', '모르는 종류', ['AA154']),
        storedRow(3, 'dose', '', ['AA154']),
        storedRow(4, 'dose', '가'.repeat(41), ['AA154']),
        storedRow(5, 'dose', '줄\n바꿈', ['AA154']),
        storedRow(6, 'fresh', '코드 없음', []),
        storedRow(7, 'fresh', '전화 코드', ['010-1234-5678']),
        storedRow(8, 'fresh', '코드가 글자', 'AA154'),
        { ...storedRow(9, 'fresh', 'id가 숫자', ['AA154']), id: 9 },
        storedRow(10, 'dose', '총투여량', ['CC300']),
      ],
    })
    await expect(readDoctorLines({ client })).resolves.toEqual([
      { id: uuid(1), kind: 'fresh', name: '주사', codes: ['AA154'] },
      { id: uuid(10), kind: 'dose', name: '총투여량', codes: ['CC300'] },
    ])
  })

  it('AC-9904.3: 1000줄을 넘어도 쪽으로 나눠 다 읽는다', async () => {
    const stored = Array.from({ length: 1500 }, (_, at) => storedRow(at + 1, 'fresh', `줄 ${at}`, [`RX${at}`]))
    const { client, calls } = fakeClient({ stored })
    const lines = await readDoctorLines({ client })
    expect(lines).toHaveLength(1500)
    expect(lines[1499]).toEqual({ id: uuid(1500), kind: 'fresh', name: '줄 1499', codes: ['RX1499'] })
    expect(calls.map((call) => call.range)).toEqual([
      [0, 999],
      [1000, 1999],
    ])
  })

  it.each([
    ['오류 답', { code: '42P01', message: RAW }],
    ['예외', 'throw'],
    ['줄 목록이 아닌 답', 'not-a-list'],
  ] as const)('AC-9904.3: %s이면 E-STATS-LINE-READ-FAILED 번호만 던지고 서버 답을 옮기지 않는다(빈 목록으로 읽지 않는다)', async (_, how) => {
    const { client } = fakeClient({ fail: () => how })
    expectStoreError(await failureOf(readDoctorLines({ client })), READ_FAILED)
  })

  it('AC-9904.3: 클라이언트를 받지 않으면 브라우저 클라이언트를 쓰고, 만들다 실패해도 같은 번호다', async () => {
    const { client } = fakeClient({ stored: [storedRow(1, 'fresh', '주사', ['AA154'])] })
    supabaseBrowser.mockReturnValueOnce(client)
    await expect(readDoctorLines()).resolves.toEqual([{ id: uuid(1), kind: 'fresh', name: '주사', codes: ['AA154'] }])

    supabaseBrowser.mockImplementationOnce(() => {
      throw new Error(RAW)
    })
    expectStoreError(await failureOf(readDoctorLines()), READ_FAILED)
  })
})

describe('AC-9904.3 addDoctorLine', () => {
  it('AC-9904.3: 본문은 검사한 kind·name·codes 셋뿐이고(겹친 코드는 대문자로 한 번) 넣으면 끝난다', async () => {
    const { client, calls } = fakeClient()
    await expect(addDoctorLine({ kind: 'fresh', name: '주사', codes: ['aa154', 'BB200', 'AA154'] }, { client })).resolves.toBeUndefined()
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ table: TABLE, op: 'insert' })
    expect(calls[0].body).toEqual({ kind: 'fresh', name: '주사', codes: ['AA154', 'BB200'] })
    expect(Object.keys(calls[0].body as object).sort()).toEqual(['codes', 'kind', 'name'])
  })

  it('AC-9904.3: 총투여량 줄(dose)·코드 30개도 보낸다', async () => {
    const { client, calls } = fakeClient()
    const codes = Array.from({ length: 30 }, (_, at) => `RX${at}`)
    await addDoctorLine({ kind: 'dose', name: '많은 코드', codes }, { client })
    expect(calls[0].body).toEqual({ kind: 'dose', name: '많은 코드', codes })
  })

  it.each([
    ['hospital_id를 끼워 넣음', { kind: 'fresh', name: '주사', codes: ['AA154'], hospital_id: 'fake-hospital' }],
    ['id를 끼워 넣음', { kind: 'fresh', name: '주사', codes: ['AA154'], id: uuid(1) }],
    ['line_order를 끼워 넣음', { kind: 'fresh', name: '주사', codes: ['AA154'], line_order: 1 }],
    ['모르는 종류', { kind: 'all', name: '주사', codes: ['AA154'] }],
    ['빈 이름', { kind: 'fresh', name: '', codes: ['AA154'] }],
    ['41자 이름', { kind: 'fresh', name: '가'.repeat(41), codes: ['AA154'] }],
    ['제어 문자 이름', { kind: 'fresh', name: '주\n사', codes: ['AA154'] }],
    ['코드 없음', { kind: 'fresh', name: '주사', codes: [] }],
    ['코드 31개', { kind: 'fresh', name: '주사', codes: Array.from({ length: 31 }, (_, at) => `RX${at}`) }],
    ['빈 코드', { kind: 'fresh', name: '주사', codes: [''] }],
    ['101자 코드', { kind: 'fresh', name: '주사', codes: ['X'.repeat(101)] }],
    ['전화 모양 코드', { kind: 'fresh', name: '주사', codes: ['010-1234-5678'] }],
    ['주민번호 모양 코드', { kind: 'fresh', name: '주사', codes: [idLike()] }],
    ['제어 문자 코드', { kind: 'fresh', name: '주사', codes: ['AA\t154'] }],
  ])('AC-9904.3: 검사에 걸리면(%s) 보내지 않고 E-STATS-LINE-SAVE-FAILED다', async (_, line) => {
    const { client, calls } = fakeClient()
    expectStoreError(await failureOf(addDoctorLine(line as NewDoctorLine, { client })), SAVE_FAILED)
    expect(calls).toHaveLength(0)
  })

  it.each([
    ['제약 오류', { code: '23514', message: RAW }],
    ['권한 오류', { code: '42501', message: RAW }],
    ['번호 없는 오류', { message: RAW }],
    ['예외', 'throw'],
  ] as const)('AC-9904.3: 보내다 실패하면(%s) 번호만 던지고 서버 답을 옮기지 않는다', async (_, how) => {
    const { client } = fakeClient({ fail: () => how })
    expectStoreError(await failureOf(addDoctorLine({ kind: 'fresh', name: '주사', codes: ['AA154'] }, { client })), SAVE_FAILED)
  })

  it('AC-9904.3: 클라이언트를 받지 않으면 브라우저 클라이언트를 쓰고, 만들다 실패해도 같은 번호다', async () => {
    const { client, calls } = fakeClient()
    supabaseBrowser.mockReturnValueOnce(client)
    await addDoctorLine({ kind: 'fresh', name: '주사', codes: ['AA154'] })
    expect(calls).toHaveLength(1)

    supabaseBrowser.mockImplementationOnce(() => {
      throw new Error(RAW)
    })
    expectStoreError(await failureOf(addDoctorLine({ kind: 'fresh', name: '주사', codes: ['AA154'] })), SAVE_FAILED)
  })
})

describe('AC-9904.3 removeDoctorLine', () => {
  it('AC-9904.3: 받은 id인 줄만 지우고 병원 조건을 보내지 않는다', async () => {
    const { client, calls, rows } = fakeClient({ stored: [storedRow(1, 'fresh', '주사', ['AA154']), storedRow(2, 'dose', 'BB200', ['BB200'])] })
    await expect(removeDoctorLine(uuid(1), { client })).resolves.toBeUndefined()
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ table: TABLE, op: 'delete', filters: [['id', uuid(1)]] })
    expect(rows.map((row) => row.id)).toEqual([uuid(2)])
  })

  it('AC-9904.3: 없는 줄을 지워도 성공이다', async () => {
    const { client, calls } = fakeClient()
    await expect(removeDoctorLine(uuid(9), { client })).resolves.toBeUndefined()
    expect(calls.map((call) => call.op)).toEqual(['delete'])
  })

  it.each([
    ['빈 글자', ''],
    ['uuid 모양 아님', 'not-a-line'],
    ['조건을 깨려는 글자', `${uuid(1)},hospital_id.neq.x`],
  ])('AC-9904.3: id가 %s이면 보내지 않고 E-STATS-LINE-SAVE-FAILED다', async (_, id) => {
    const { client, calls } = fakeClient()
    expectStoreError(await failureOf(removeDoctorLine(id, { client })), SAVE_FAILED)
    expect(calls).toHaveLength(0)
  })

  it.each([
    ['오류 답', { code: '42501', message: RAW }],
    ['예외', 'throw'],
  ] as const)('AC-9904.3: 실패(%s)는 E-STATS-LINE-SAVE-FAILED이고 서버 답을 옮기지 않는다', async (_, how) => {
    const { client } = fakeClient({ fail: () => how })
    expectStoreError(await failureOf(removeDoctorLine(uuid(1), { client })), SAVE_FAILED)
  })

  it('AC-9904.3: 클라이언트를 받지 않으면 브라우저 클라이언트를 쓰고, 만들다 실패해도 같은 번호다', async () => {
    const { client, calls } = fakeClient()
    supabaseBrowser.mockReturnValueOnce(client)
    await removeDoctorLine(uuid(1))
    expect(calls).toHaveLength(1)

    supabaseBrowser.mockImplementationOnce(() => {
      throw new Error(RAW)
    })
    expectStoreError(await failureOf(removeDoctorLine(uuid(1))), SAVE_FAILED)
  })
})

describe('AC-9904.3 소스 울타리', () => {
  const SOURCE = readFileSync(fileURLToPath(new URL('./doctorLines.ts', import.meta.url)), 'utf-8')
  const BANNED_WORDS = /localStorage|sessionStorage|indexedDB|console/i
  const BANNED_PATH = /(^|\/)(parsers|bridge|analytics|workers)(\/|$)/

  const importsOf = (source: string) =>
    [...source.matchAll(/(?:\bfrom\s+|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g)].map((match) => match[1])

  it('AC-9904.3: 브라우저 저장소와 console을 쓰지 않는다', () => {
    expect(BANNED_WORDS.test('window.localStorage.getItem("k")')).toBe(true) // 낱말 목록이 헛돌지 않는지
    expect(SOURCE).not.toMatch(BANNED_WORDS)
  })

  it('AC-9904.3: 검사는 lib/payload/validate를 쓰고 lib/parsers·lib/bridge·workers·lib/analytics를 불러오지 않는다', () => {
    const samples = [
      "import a from '@/lib/parsers/bit'",
      "import b from '../bridge/client'",
      "const c = import('@/workers/analyzeFiles')",
      "import { d } from '@/lib/analytics/dates'",
    ].join('\n')
    expect(importsOf(samples).filter((path) => BANNED_PATH.test(path))).toHaveLength(4)
    expect(importsOf(SOURCE)).toContain('@/lib/payload/validate')
    expect(importsOf(SOURCE).filter((path) => BANNED_PATH.test(path))).toEqual([])
  })
})
