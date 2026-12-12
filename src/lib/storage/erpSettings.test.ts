import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import type { BitErpSettings, UisErpSettings } from '@/types/erp'
import { ErpStorageError, loadErpSettings, saveBitErpSettings, saveUisErpSettings } from './erpSettings'

// ERP 마감 코드 설정 읽기·저장 (specs/erp-tab design.md 3절, AC-11403.5).
// 실제 Supabase에 붙지 않는다. 어떤 표·칸·몸통으로 불렀는지만 기록한다. 코드·이름은 모두 지어낸 것이다

type Call = { table: string; op: string; columns?: string; body?: unknown; options?: unknown; single?: boolean }
type Reply = { data?: unknown; error?: unknown; status?: number }

// revisitSettings.test.ts와 같은 가짜: select·upsert·maybeSingle만 있다(거르기 eq 등을 부르면 터진다)
function fakeSb(reply: Reply | Error = { data: null, error: null, status: 200 }) {
  const calls: Call[] = []
  const sb = {
    from(table: string) {
      const call: Call = { table, op: '' }
      const builder = {
        select(columns: string) {
          call.op = 'select'
          call.columns = columns
          return builder
        },
        upsert(body: unknown, options: unknown) {
          call.op = 'upsert'
          call.body = body
          call.options = options
          return builder
        },
        maybeSingle() {
          call.single = true
          return builder
        },
        then(resolve: (value: Reply) => unknown, reject: (reason: unknown) => unknown) {
          calls.push(call)
          return (reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply)).then(resolve, reject)
        },
      }
      return builder
    },
  }
  return { sb: sb as unknown as SupabaseClient, calls }
}

const SECRET = 'secret detail'
const RAW = `relation "public.erp_settings" does not exist (${SECRET})`

const throwingSb = {
  from() {
    throw new Error(RAW)
  },
} as unknown as SupabaseClient

// 진짜 postgrest-js에 가짜 fetch만 넣는다. 가짜 클라이언트가 실제 요청 모양과 어긋나지 않는지 본다
function realClient(fakeFetch: typeof fetch) {
  return createClient('http://localhost:54321', 'fake-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fakeFetch },
  })
}

// 실패하면 정해 둔 오류 번호이고, DB가 준 원래 글은 메시지에 없고 cause에만 있다
async function expectCode(run: Promise<unknown>, code: string) {
  const caught = await run.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  expect(caught).toBeInstanceOf(ErpStorageError)
  const error = caught as ErpStorageError
  expect(error.code).toBe(code)
  expect(error.message).toBe(code)
  expect(String(error)).not.toContain(SECRET)
  expect(error.cause).toBeDefined()
}

const BIT: BitErpSettings = {
  v: 1,
  picks: { carm: ['FAKE1'], manual: ['FAKE2', 'FAKE 3'] },
  etcNames: { etc1: '가짜줄', etc2: '', etc3: '', etc4: '' },
  reservations: { injection: ['3'] },
  amounts: { carm: { prefixes: ['FK'], codes: ['FAKE1'] }, sono: { prefixes: [], codes: [] } },
  excludes: { manual: [{ code: 'FAKE2', with: ['FAKE9'], all: false }] },
  overlap: 'both',
}
const UIS: UisErpSettings = {
  v: 1,
  counts: { carm: ['GAJJA1'] },
  sales: { etc1: ['GAJJA2'] },
  etcNames: { etc1: '가짜줄', etc2: '', etc3: '', etc4: '' },
}

describe('AC-11403.5 loadErpSettings', () => {
  it('AC-11403.5: erp_settings에서 bit·uis 두 칸만 한 줄로 읽고 병원으로 거르지 않는다', async () => {
    const { sb, calls } = fakeSb()
    await loadErpSettings(sb)
    expect(calls).toEqual([{ table: 'erp_settings', op: 'select', columns: 'bit, uis', single: true }])
  })

  it('AC-11403.5: 줄이 없으면 두 칸 모두 null이다(저장한 적 없음)', async () => {
    const { sb } = fakeSb({ data: null, error: null, status: 200 })
    await expect(loadErpSettings(sb)).resolves.toEqual({ bit: null, uis: null })
  })

  it.each([
    ['비트만 저장함', { bit: BIT, uis: null }],
    ['의사랑만 저장함', { bit: null, uis: UIS }],
    ['둘 다 저장함', { bit: BIT, uis: UIS }],
    // 모양 검사는 lib/erp/settings(readBitSettings·readUisSettings) 몫이라 틀린 안쪽도 그대로 옮긴다
    ['안쪽 모양이 틀림', { bit: { v: 1, picks: 5 }, uis: { v: 1, extra: ['x'] } }],
  ])('AC-11403.5: 줄이 있으면 그대로 옮긴다(%s)', async (_name, row) => {
    const { sb } = fakeSb({ data: row, error: null, status: 200 })
    await expect(loadErpSettings(sb)).resolves.toEqual(row)
  })

  it('AC-11403.5: 돌려주는 값에는 bit·uis 두 칸만 있고, 빠진 칸은 null이다(읽은 줄에 다른 칸이 섞여도)', async () => {
    const row = { bit: BIT, hospital_id: 'h-1', updated_at: '2026-12-01T00:00:00+00:00' }
    const { sb } = fakeSb({ data: row, error: null, status: 200 })
    await expect(loadErpSettings(sb)).resolves.toStrictEqual({ bit: BIT, uis: null })
  })

  it('AC-11403.5: 읽기 오류 답이면 빈 설정이 아니라 E-ERP-SETTINGS-READ이고 DB 글은 cause에만 있다', async () => {
    const dbError = { message: RAW, details: SECRET }
    const { sb } = fakeSb({ data: null, error: dbError, status: 400 })
    await expectCode(loadErpSettings(sb), 'E-ERP-SETTINGS-READ')
    await expect(loadErpSettings(sb)).rejects.toMatchObject({ cause: dbError })
  })

  it('AC-11403.5: 네트워크로 터져도, 클라이언트가 바로 던져도 E-ERP-SETTINGS-READ다', async () => {
    await expectCode(loadErpSettings(fakeSb(new Error(RAW)).sb), 'E-ERP-SETTINGS-READ')
    await expectCode(loadErpSettings(throwingSb), 'E-ERP-SETTINGS-READ')
  })

  it('AC-11403.5: 진짜 클라이언트로도 GET 한 번, bit·uis만 묻고 거르기가 없으며, 줄이 없으면 둘 다 null이다', async () => {
    const fakeFetch = vi.fn<typeof fetch>(async () => new Response('[]', { status: 200 }))
    await expect(loadErpSettings(realClient(fakeFetch))).resolves.toEqual({ bit: null, uis: null })
    expect(fakeFetch).toHaveBeenCalledTimes(1)
    const [input, init] = fakeFetch.mock.calls[0] ?? []
    const url = new URL(String(input))
    expect(url.pathname).toBe('/rest/v1/erp_settings')
    expect([...url.searchParams.keys()]).toEqual(['select'])
    expect(url.searchParams.get('select')).toBe('bit,uis')
    expect(init?.method ?? 'GET').toBe('GET')
  })

  it('AC-11403.5: 진짜 클라이언트로 읽은 줄을 그대로 돌려주고, 권한 오류(42501)면 E-ERP-SETTINGS-READ다', async () => {
    const ok = vi.fn<typeof fetch>(async () => new Response(JSON.stringify([{ bit: BIT, uis: UIS }]), { status: 200 }))
    await expect(loadErpSettings(realClient(ok))).resolves.toEqual({ bit: BIT, uis: UIS })
    const body = JSON.stringify({ message: SECRET, details: SECRET, hint: SECRET, code: '42501' })
    const denied = vi.fn<typeof fetch>(async () => new Response(body, { status: 401 }))
    await expectCode(loadErpSettings(realClient(denied)), 'E-ERP-SETTINGS-READ')
  })
})

// 두 저장 함수는 칸 이름만 다르다
const SAVES = [
  { name: 'saveBitErpSettings', column: 'bit', other: 'uis', settings: BIT, save: (sb: SupabaseClient) => saveBitErpSettings(sb, BIT) },
  { name: 'saveUisErpSettings', column: 'uis', other: 'bit', settings: UIS, save: (sb: SupabaseClient) => saveUisErpSettings(sb, UIS) },
]

describe.each(SAVES)('AC-11403.5 $name', ({ column, other, settings, save }) => {
  it(`AC-11403.5: erp_settings에 ${column} 칸만 onConflict hospital_id로 한 번 upsert한다(${other}·hospital_id·updated_at은 보내지 않음)`, async () => {
    const { sb, calls } = fakeSb()
    await expect(save(sb)).resolves.toBeUndefined()
    expect(calls).toEqual([{ table: 'erp_settings', op: 'upsert', body: { [column]: settings }, options: { onConflict: 'hospital_id' } }])
    expect(Object.keys(calls[0]?.body as object)).toEqual([column])
  })

  it(`AC-11403.5: 진짜 클라이언트로도 POST 한 번, 같은 줄 덮어쓰기, ${column}만 보낸다`, async () => {
    const fakeFetch = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }))
    await save(realClient(fakeFetch))
    expect(fakeFetch).toHaveBeenCalledTimes(1)
    const [input, init] = fakeFetch.mock.calls[0] ?? []
    const url = new URL(String(input))
    expect(url.pathname).toBe('/rest/v1/erp_settings')
    expect(url.searchParams.get('on_conflict')).toBe('hospital_id')
    expect(url.searchParams.has('hospital_id')).toBe(false)
    // 줄이 있을 때 이 칸만 바뀌게 postgrest가 칸 목록을 몸통에서 고른다(columns 글자를 따로 보내지 않음)
    expect(url.searchParams.has('columns')).toBe(false)
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('Prefer')).toContain('resolution=merge-duplicates')
    expect(JSON.parse(String(init?.body))).toEqual({ [column]: settings })
  })

  it('AC-11403.5: 저장 오류 답이면 E-ERP-SETTINGS-SAVE이고 DB 글은 cause에만 있다', async () => {
    const dbError = { message: RAW, details: SECRET }
    const { sb } = fakeSb({ data: null, error: dbError, status: 403 })
    await expectCode(save(sb), 'E-ERP-SETTINGS-SAVE')
    await expect(save(sb)).rejects.toMatchObject({ cause: dbError })
  })

  it('AC-11403.5: 네트워크로 터져도, 클라이언트가 바로 던져도 E-ERP-SETTINGS-SAVE다', async () => {
    await expectCode(save(fakeSb(new Error(RAW)).sb), 'E-ERP-SETTINGS-SAVE')
    await expectCode(save(throwingSb), 'E-ERP-SETTINGS-SAVE')
  })

  it('AC-11403.5: 진짜 클라이언트에서 DB 제약(65,536바이트 등)이 거부하거나 연결이 끊기면 E-ERP-SETTINGS-SAVE이고 원문이 없다', async () => {
    const body = JSON.stringify({ message: SECRET, details: SECRET, hint: SECRET, code: '23514' })
    const refused = vi.fn<typeof fetch>(async () => new Response(body, { status: 400 }))
    await expectCode(save(realClient(refused)), 'E-ERP-SETTINGS-SAVE')
    const cut = vi.fn<typeof fetch>(async () => {
      throw new TypeError(SECRET)
    })
    await expectCode(save(realClient(cut)), 'E-ERP-SETTINGS-SAVE')
  })
})
