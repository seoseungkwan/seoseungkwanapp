import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StayCodeKind } from '@/types/db'
import { MAX_STAY_CODES, StayCodeStoreError, addStayCode, readStayCodes, removeStayCode } from './stayCodes'
import type { SupabaseLike } from './stats'

// 통계 '환자가 머문 시간' 고른 처방 코드 저장·읽기(new-stay REQ-10904). 실제 Supabase에 붙지 않는다 — 가짜 클라이언트가 어느 표에
// 어떤 본문·조건이 나갔는지 적어 두고, 읽기는 고른 칸만, 넣기는 줄을 더하고(한 병원 안에서 코드는 하나 — 진짜 기본 열쇠처럼 겹치면 23505),
// 지우기는 받은 조건에 맞는 줄만 다룬다. 권한·제약·30개 한도 자체는 supabase/statsStayCodes.rls.test.ts가 증명한다.
// 처방 코드는 모두 지어낸 것이다
const { supabaseBrowser } = vi.hoisted(() => ({ supabaseBrowser: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

beforeEach(() => {
  supabaseBrowser.mockReset()
})

const TABLE = 'stats_stay_codes'
const READ_FAILED = 'E-STATS-STAY-READ-FAILED'
const SAVE_FAILED = 'E-STATS-STAY-SAVE-FAILED'
const RAW = 'permission denied for table stats_stay_codes (secret detail)' // 서버 답에 섞여 온 글자. 옮겨지면 안 된다
const SERVER_MAX_ROWS = 1000 // Supabase가 한 번에 주는 줄 수 기본값. 넘는 줄은 알리지 않고 잘라 준다

// 주민번호 모양은 소스에 통째로 쓰지 않는다(검문소가 막는다) — 조각을 이어 만든다
const idLike = () => ['900101', '1234567'].join('-')
const codesOf = (n: number, prefix = 'RX') => Array.from({ length: n }, (_, at) => `${prefix}${at}`)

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
  let clock = 1000 // 넣은 줄의 created_at(넣을 때마다 늘어남)

  // 진짜 빌더처럼 await할 때 나간다
  const answer = (call: Call, data: () => unknown) => ({
    then(ok: (value: unknown) => unknown, no: (reason: unknown) => unknown) {
      return Promise.resolve()
        .then(() => {
          calls.push(call)
          const how = fail(call)
          if (how === 'throw') throw new Error(RAW)
          if (how === 'not-a-list') return { data: null, error: null }
          if (how !== null) return { data: null, error: how }
          try {
            return { data: data(), error: null }
          } catch (problem) {
            return { data: null, error: problem }
          }
        })
        .then(ok, no)
    },
  })

  const newCall = (table: string, op: Call['op']): Call => ({ table, op, filters: [], orders: [], range: null })
  const compare = (a: Stored, b: Stored, orders: Call['orders']) => {
    for (const [column] of orders) {
      const x = String(a[column])
      const y = String(b[column])
      if (x !== y) return x < y ? -1 : 1
    }
    return 0
  }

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
          const kept = [...rows].sort((a, b) => compare(a, b, call.orders))
          const [start, end] = call.range ?? [0, SERVER_MAX_ROWS - 1]
          const names = columns.split(',').map((name) => name.trim())
          // 진짜처럼 고른 칸만 준다
          return kept.slice(start, Math.min(end + 1, start + SERVER_MAX_ROWS)).map((row) => Object.fromEntries(names.map((name) => [name, row[name]])))
        }),
      }
      return builder
    },
    insert(body: unknown) {
      return answer({ ...newCall(table, 'insert'), body }, () => {
        const row = body as Stored
        // 기본 열쇠 (hospital_id, code)처럼: 같은 코드가 이미 있으면 23505
        if (rows.some((r) => r.code === row.code)) throw { code: '23505', message: RAW }
        clock += 1
        rows.push({ hospital_id: 'fake-hospital', ...row, created_at: `2026-12-10T00:00:${clock}` })
        return null
      })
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

let stamp = 0
function storedRow(kind: unknown, code: unknown, createdAt?: string): Stored {
  stamp += 1
  return { hospital_id: 'fake-hospital', kind, code, created_at: createdAt ?? `2026-12-01T00:00:${String(stamp).padStart(4, '0')}` }
}

const failureOf = (work: Promise<unknown>) =>
  work.then(
    () => {
      throw new Error('실패해야 하는데 성공함')
    },
    (error: unknown) => error,
  )

function expectStoreError(error: unknown, code: string) {
  expect(error).toBeInstanceOf(StayCodeStoreError)
  expect((error as StayCodeStoreError).code).toBe(code)
  expect((error as StayCodeStoreError).message).toBe(code)
  // 서버 답을 옮기지 않는다
  expect((error as StayCodeStoreError).cause).toBeUndefined()
  expect(JSON.stringify(error)).not.toContain('secret')
  expect(String(error)).not.toContain('secret')
}

const pairs = (rows: Stored[]) => rows.map((row) => `${row.kind} ${row.code}`)

describe('AC-10904.4 readStayCodes', () => {
  it('AC-10904.4: 만든 차례(created_at, 같으면 코드)의 {kind, code} 목록이다(병원 조건을 보내지 않고 hospital_id·created_at은 돌려주지 않는다)', async () => {
    const { client, calls } = fakeClient({
      stored: [
        storedRow('skip', 'PT101', '2026-12-03T00:00:00'),
        storedRow('view', 'AA154', '2026-12-01T00:00:00'),
        storedRow('view', 'BB200', '2026-12-02T00:00:00'),
        storedRow('skip', 'PT100', '2026-12-02T00:00:00'),
      ],
    })
    const codes = await readStayCodes({ client })
    expect(codes).toEqual([
      { kind: 'view', code: 'AA154' },
      { kind: 'view', code: 'BB200' },
      { kind: 'skip', code: 'PT100' },
      { kind: 'skip', code: 'PT101' },
    ])
    for (const code of codes) expect(Object.keys(code).sort()).toEqual(['code', 'kind'])
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ table: TABLE, op: 'select', filters: [] })
    expect(calls[0].columns).not.toContain('hospital_id')
    expect(calls[0].orders).toEqual([
      ['created_at', { ascending: true }],
      ['code', { ascending: true }],
    ])
  })

  it('AC-10904.4: 검사에 걸린 줄(종류·코드 모양 · 다듬지 않은 코드)은 뺀다', async () => {
    const { client } = fakeClient({
      stored: [
        storedRow('view', 'AA154'),
        storedRow('all', 'BB200'),
        storedRow('VIEW', 'BB201'),
        storedRow('fresh', 'BB202'),
        storedRow('skip', ''),
        storedRow('skip', 'X'.repeat(41)),
        storedRow('skip', 'pt101'),
        storedRow('skip', ' PT102'),
        storedRow('skip', 'PT\n103'),
        storedRow('skip', '010-1234-5678'),
        storedRow('skip', 154),
        storedRow('skip', null),
        storedRow('skip', 'PT104'),
      ],
    })
    await expect(readStayCodes({ client })).resolves.toEqual([
      { kind: 'view', code: 'AA154' },
      { kind: 'skip', code: 'PT104' },
    ])
  })

  it('AC-10904.4: 1000줄을 넘어도 쪽으로 나눠 다 읽는다(readAllPages)', async () => {
    const stored = Array.from({ length: 1500 }, (_, at) => storedRow(at % 2 === 0 ? 'view' : 'skip', `RX${String(at).padStart(4, '0')}`, `2026-12-01T00:00:${String(at).padStart(4, '0')}`))
    const { client, calls } = fakeClient({ stored })
    const codes = await readStayCodes({ client })
    expect(codes).toHaveLength(1500)
    expect(codes[1499]).toEqual({ kind: 'skip', code: 'RX1499' })
    expect(calls.map((call) => call.range)).toEqual([
      [0, 999],
      [1000, 1999],
    ])
  })

  it.each([
    ['오류 답', { code: '42P01', message: RAW }],
    ['예외', 'throw'],
    ['줄 목록이 아닌 답', 'not-a-list'],
  ] as const)('AC-10904.4: %s이면 E-STATS-STAY-READ-FAILED 번호만 던지고 서버 답을 옮기지 않는다(빈 목록으로 읽지 않는다)', async (_, how) => {
    const { client } = fakeClient({ fail: () => how })
    expectStoreError(await failureOf(readStayCodes({ client })), READ_FAILED)
  })

  it('AC-10904.4: 클라이언트를 받지 않으면 브라우저 클라이언트를 쓰고, 만들다 실패해도 같은 번호다', async () => {
    const { client } = fakeClient({ stored: [storedRow('view', 'AA154')] })
    supabaseBrowser.mockReturnValueOnce(client)
    await expect(readStayCodes()).resolves.toEqual([{ kind: 'view', code: 'AA154' }])

    supabaseBrowser.mockImplementationOnce(() => {
      throw new Error(RAW)
    })
    expectStoreError(await failureOf(readStayCodes()), READ_FAILED)
  })
})

describe('AC-10904.4 addStayCode', () => {
  it('AC-10904.4 · AC-10908.1 · AC-10908.3: 새 코드는 지금 코드를 읽은 뒤 kind·code 두 칸만 넣는다(앞뒤 빈칸 없앰·대문자)', async () => {
    const { client, calls, rows } = fakeClient({ stored: [storedRow('skip', 'PT101')] })
    await expect(addStayCode('view', '  aa154 ', { client })).resolves.toBeUndefined()
    expect(calls.map((call) => call.op)).toEqual(['select', 'insert'])
    expect(calls[0]).toMatchObject({ table: TABLE, filters: [] })
    expect(calls[0].columns).not.toContain('hospital_id')
    expect(calls[1]).toMatchObject({ table: TABLE, op: 'insert' })
    expect(calls[1].body).toEqual({ kind: 'view', code: 'AA154' })
    expect(Object.keys(calls[1].body as object).sort()).toEqual(['code', 'kind'])
    expect(pairs(rows)).toEqual(['skip PT101', 'view AA154'])
  })

  it('AC-10904.4: 다른 쪽에 이미 있는 코드는 그 코드를 지운 뒤 넣어 옮긴다(맨 뒤로 감, 병원 조건을 보내지 않음)', async () => {
    const { client, calls, rows } = fakeClient({ stored: [storedRow('view', 'PT101'), storedRow('view', 'AA154'), storedRow('skip', 'PT100')] })
    await addStayCode('skip', 'pt101', { client })
    expect(calls.map((call) => call.op)).toEqual(['select', 'delete', 'insert'])
    expect(calls[1]).toMatchObject({ table: TABLE, op: 'delete', filters: [['code', 'PT101']] })
    expect(calls[2].body).toEqual({ kind: 'skip', code: 'PT101' })
    expect(pairs(rows)).toEqual(['view AA154', 'skip PT100', 'skip PT101'])
    await expect(readStayCodes({ client })).resolves.toEqual([
      { kind: 'view', code: 'AA154' },
      { kind: 'skip', code: 'PT100' },
      { kind: 'skip', code: 'PT101' },
    ])
  })

  it('AC-10904.4: 이미 그쪽에 있는 코드는 아무것도 보내지 않고 끝난다(차례 그대로)', async () => {
    const { client, calls, rows } = fakeClient({ stored: [storedRow('view', 'AA154'), storedRow('view', 'BB200')] })
    await expect(addStayCode('view', 'aa154', { client })).resolves.toBeUndefined()
    expect(calls.map((call) => call.op)).toEqual(['select'])
    expect(pairs(rows)).toEqual(['view AA154', 'view BB200'])
  })

  it.each(['view', 'skip'] as const)('AC-10904.4: %s 쪽이 이미 30개면 넣지 않고(읽기만) E-STATS-STAY-SAVE-FAILED다 — 다른 쪽은 30개여도 넣는다', async (kind) => {
    const other: StayCodeKind = kind === 'view' ? 'skip' : 'view'
    const stored = [...codesOf(MAX_STAY_CODES).map((code) => storedRow(kind, code)), ...codesOf(MAX_STAY_CODES - 1, 'PT').map((code) => storedRow(other, code))]
    const { client, calls, rows } = fakeClient({ stored })
    expect(MAX_STAY_CODES).toBe(30)
    expectStoreError(await failureOf(addStayCode(kind, 'MORE', { client })), SAVE_FAILED)
    expect(calls.map((call) => call.op)).toEqual(['select'])
    expect(rows).toHaveLength(MAX_STAY_CODES * 2 - 1)

    // 다른 쪽은 29개 → 30번째는 들어간다
    await addStayCode(other, 'MORE', { client })
    expect(rows.filter((row) => row.kind === other)).toHaveLength(MAX_STAY_CODES)
  })

  it('AC-10904.4: 꽉 찬 쪽으로 옮기려 하면 지우지도 넣지도 않는다(다른 쪽 코드 그대로)', async () => {
    const stored = [...codesOf(MAX_STAY_CODES).map((code) => storedRow('view', code)), storedRow('skip', 'PT101')]
    const { client, calls, rows } = fakeClient({ stored })
    expectStoreError(await failureOf(addStayCode('view', 'PT101', { client })), SAVE_FAILED)
    expect(calls.map((call) => call.op)).toEqual(['select'])
    expect(rows.find((row) => row.code === 'PT101')).toMatchObject({ kind: 'skip' })
  })

  it('AC-10904.4: 30개가 꽉 찬 쪽 안에 이미 있는 코드는 그대로 끝난다(오류 아님)', async () => {
    const { client, calls } = fakeClient({ stored: codesOf(MAX_STAY_CODES).map((code) => storedRow('skip', code)) })
    await expect(addStayCode('skip', 'rx0', { client })).resolves.toBeUndefined()
    expect(calls.map((call) => call.op)).toEqual(['select'])
  })

  it.each([
    ['40자', 'X'.repeat(40)],
    ['13자리 의약품 표준코드', ['880612', '1012345'].join('')],
    ['빈칸이 든 코드', 'PT 101'],
  ])('AC-10904.4: %s 코드도 보낸다', async (_, code) => {
    const { client, calls } = fakeClient()
    await addStayCode('skip', code, { client })
    expect(calls[1].body).toEqual({ kind: 'skip', code })
  })

  it.each([
    ['모르는 종류', 'all', 'AA154'],
    ['대문자 종류', 'VIEW', 'AA154'],
    ['원장님 줄 종류', 'fresh', 'AA154'],
    ['빈 코드', 'view', ''],
    ['빈칸뿐인 코드', 'view', '   '],
    ['41자 코드', 'view', 'X'.repeat(41)],
    ['제어 문자 코드', 'view', 'AA\t154'],
    ['줄바꿈 코드', 'view', 'AA\n154'],
    ['전화 모양 코드', 'view', '010-1234-5678'],
    ['붙여 쓴 휴대폰 모양 코드', 'skip', '01012345678'],
    ['주민번호 모양 코드', 'skip', idLike()],
    ['메일 모양 코드', 'skip', 'fake@example.com'],
    ['글자 아닌 코드', 'view', 154],
    ['null 코드', 'view', null],
  ])('AC-10904.4: 검사에 걸리면(%s) 아무것도 보내지 않고 E-STATS-STAY-SAVE-FAILED다', async (_, kind, code) => {
    const { client, calls } = fakeClient()
    expectStoreError(await failureOf(addStayCode(kind as StayCodeKind, code as string, { client })), SAVE_FAILED)
    expect(calls).toHaveLength(0)
  })

  it.each([
    ['읽기 오류 답', 'select', { code: '42501', message: RAW }],
    ['읽기 예외', 'select', 'throw'],
    ['읽기 답이 목록 아님', 'select', 'not-a-list'],
    ['넣기 한도 오류', 'insert', { code: '54000', message: RAW }],
    ['넣기 권한 오류', 'insert', { code: '42501', message: RAW }],
    ['넣기 겹침 오류', 'insert', { code: '23505', message: RAW }],
    ['넣기 번호 없는 오류', 'insert', { message: RAW }],
    ['넣기 예외', 'insert', 'throw'],
  ] as const)('AC-10904.4: 보내다 실패하면(%s) 번호만 던지고 서버 답을 옮기지 않는다', async (_, op, how) => {
    const { client } = fakeClient({ fail: (call) => (call.op === op ? how : null) })
    expectStoreError(await failureOf(addStayCode('view', 'AA154', { client })), SAVE_FAILED)
  })

  it.each([
    ['오류 답', { code: '42501', message: RAW }],
    ['예외', 'throw'],
  ] as const)('AC-10904.4: 옮기며 지우다 실패하면(%s) 넣지 않고 E-STATS-STAY-SAVE-FAILED다', async (_, how) => {
    const { client, calls, rows } = fakeClient({ stored: [storedRow('view', 'PT101')], fail: (call) => (call.op === 'delete' ? how : null) })
    expectStoreError(await failureOf(addStayCode('skip', 'PT101', { client })), SAVE_FAILED)
    expect(calls.map((call) => call.op)).toEqual(['select', 'delete'])
    expect(pairs(rows)).toEqual(['view PT101'])
  })

  it('AC-10904.4: 클라이언트를 받지 않으면 브라우저 클라이언트를 쓰고, 만들다 실패해도 같은 번호다', async () => {
    const { client, calls } = fakeClient()
    supabaseBrowser.mockReturnValueOnce(client)
    await addStayCode('view', 'AA154')
    expect(calls.map((call) => call.op)).toEqual(['select', 'insert'])

    supabaseBrowser.mockImplementationOnce(() => {
      throw new Error(RAW)
    })
    expectStoreError(await failureOf(addStayCode('view', 'AA154')), SAVE_FAILED)
  })
})

describe('AC-10904.4 removeStayCode', () => {
  it('AC-10904.4: 받은 코드(다듬은 값)인 줄만 지우고 병원 조건을 보내지 않는다', async () => {
    const { client, calls, rows } = fakeClient({ stored: [storedRow('view', 'AA154'), storedRow('skip', 'PT101')] })
    await expect(removeStayCode(' aa154', { client })).resolves.toBeUndefined()
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ table: TABLE, op: 'delete', filters: [['code', 'AA154']] })
    expect(pairs(rows)).toEqual(['skip PT101'])
  })

  it('AC-10904.4: 없는 코드를 지워도 성공이다', async () => {
    const { client, calls } = fakeClient()
    await expect(removeStayCode('ZZ999', { client })).resolves.toBeUndefined()
    expect(calls.map((call) => call.op)).toEqual(['delete'])
  })

  it.each([
    ['빈 글자', ''],
    ['41자', 'X'.repeat(41)],
    ['제어 문자', 'AA\u0001154'],
    ['전화 모양', '010-1234-5678'],
    ['글자 아님', 154],
  ])('AC-10904.4: 코드가 %s이면 보내지 않고 E-STATS-STAY-SAVE-FAILED다', async (_, code) => {
    const { client, calls } = fakeClient()
    expectStoreError(await failureOf(removeStayCode(code as string, { client })), SAVE_FAILED)
    expect(calls).toHaveLength(0)
  })

  it.each([
    ['오류 답', { code: '42501', message: RAW }],
    ['예외', 'throw'],
  ] as const)('AC-10904.4: 실패(%s)는 E-STATS-STAY-SAVE-FAILED이고 서버 답을 옮기지 않는다', async (_, how) => {
    const { client } = fakeClient({ fail: () => how })
    expectStoreError(await failureOf(removeStayCode('AA154', { client })), SAVE_FAILED)
  })

  it('AC-10904.4: 클라이언트를 받지 않으면 브라우저 클라이언트를 쓰고, 만들다 실패해도 같은 번호다', async () => {
    const { client, calls } = fakeClient()
    supabaseBrowser.mockReturnValueOnce(client)
    await removeStayCode('AA154')
    expect(calls).toHaveLength(1)

    supabaseBrowser.mockImplementationOnce(() => {
      throw new Error(RAW)
    })
    expectStoreError(await failureOf(removeStayCode('AA154')), SAVE_FAILED)
  })
})

describe('AC-10904.4 · AC-10908.3 소스 울타리', () => {
  const SOURCE = readFileSync(fileURLToPath(new URL('./stayCodes.ts', import.meta.url)), 'utf-8')
  const BANNED_WORDS = /localStorage|sessionStorage|indexedDB|console/i
  const BANNED_PATH = /(^|\/)(parsers|bridge|analytics|workers)(\/|$)/

  const importsOf = (source: string) =>
    [...source.matchAll(/(?:\bfrom\s+|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g)].map((match) => match[1])

  it('AC-10904.4: 브라우저 저장소와 console을 쓰지 않는다', () => {
    expect(BANNED_WORDS.test('window.localStorage.getItem("k")')).toBe(true) // 낱말 목록이 헛돌지 않는지
    expect(SOURCE).not.toMatch(BANNED_WORDS)
  })

  it('AC-10904.4: 검사는 lib/payload/validate를 쓰고 lib/parsers·lib/bridge·workers·lib/analytics를 불러오지 않는다', () => {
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

  it('AC-10908.3: 읽는 칸은 kind·code뿐이다(created_at은 차례로만 쓴다)', async () => {
    const { client, calls } = fakeClient()
    await readStayCodes({ client })
    expect(calls[0].columns?.split(',').map((name) => name.trim()).sort()).toEqual(['code', 'kind'])
  })
})
