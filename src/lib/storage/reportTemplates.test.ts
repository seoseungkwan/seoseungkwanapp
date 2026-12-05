import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { SavedTemplate } from '@/types/statsBoard'
import { readReportTemplates, ReportTemplateStoreError, saveReportTemplate } from './reportTemplates'

// 보고 틀 저장·읽기(spec stats-board REQ-10021 AC-10021.4, design.md §6 stats_report_templates, TASK-9). 시험은 실제 Supabase에 붙지 않는다.
// 보내는 값은 틀 id와 항목 id 목록뿐이고 hospital_id · updated_at은 DB가 정한다. 실패는 번호만 던진다

const SECRET = 'relation "public.stats_report_templates" does not exist'
const TABLE = 'stats_report_templates'
const MONTHLY: SavedTemplate = { tpl: 'monthly', items: ['c1', 'c18', 'c53a', 'cRX'] }

type Answer = { data?: unknown; error?: unknown } | 'reject' | 'throw'

/** 부른 표·메서드·보낸 값·옵션을 차례로 적는다 */
function fakeSb(answer: Answer = {}) {
  const calls: unknown[][] = []
  const query = {
    then(ok: (value: unknown) => unknown, no: (reason: unknown) => unknown) {
      const reply =
        answer === 'reject' || answer === 'throw'
          ? Promise.reject(new Error(SECRET))
          : Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null, status: 200 })
      return reply.then(ok, no)
    },
  }
  const sb = {
    from(table: string) {
      calls.push(['from', table])
      if (answer === 'throw') throw new Error(SECRET)
      return {
        select(...args: unknown[]) {
          calls.push(['select', ...args])
          return query
        },
        upsert(...args: unknown[]) {
          calls.push(['upsert', ...args])
          return query
        },
      }
    },
  }
  return { client: sb as unknown as SupabaseClient, calls }
}

/** 진짜 supabase-js가 보내는 요청을 그대로 잡는다. 인터넷으로 나가지 않는다 */
function realClient(status = 201, body: unknown = null) {
  const requests: { url: URL; method: string; body: string; prefer: string | null }[] = []
  const client = createClient('https://fake-project.supabase.test', 'fake-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: async (input, init) => {
        requests.push({ url: new URL(String(input)), method: init?.method ?? 'GET', body: String(init?.body ?? ''), prefer: new Headers(init?.headers).get('Prefer') })
        return new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
      },
    },
  })
  return { client, requests }
}

async function caught(work: Promise<unknown>): Promise<unknown> {
  return work.then(
    () => 'no error',
    (e: unknown) => e,
  )
}

/** 번호만 싣고 받은 오류 글·값은 옮기지 않았다 */
function expectStoreError(error: unknown, code: 'E-STATS-READ-FAILED' | 'E-STATS-SAVE-FAILED') {
  expect(error).toBeInstanceOf(ReportTemplateStoreError)
  expect((error as ReportTemplateStoreError).code).toBe(code)
  expect((error as Error).message).toBe(code)
  expect((error as Error).message).not.toContain(SECRET)
  expect((error as Error).cause).toBeUndefined()
}

// ── 읽기 ──────────

describe('AC-10021.4 readReportTemplates: 저장된 틀 읽기', () => {
  it('AC-10021.4: stats_report_templates에서 tpl · items 두 칸만 읽어 틀마다 항목 목록을 돌려준다', async () => {
    const { client, calls } = fakeSb({ data: [{ tpl: 'monthly', items: ['c1', 'c18'] }, { tpl: 'weekly', items: [] }] })
    await expect(readReportTemplates({ client })).resolves.toEqual([
      { tpl: 'monthly', items: ['c1', 'c18'] },
      { tpl: 'weekly', items: [] },
    ])
    expect(calls).toEqual([
      ['from', TABLE],
      ['select', 'tpl, items'],
    ])
  })

  it('AC-10021.4: 줄이 없으면(null 포함) 빈 목록이다', async () => {
    await expect(readReportTemplates({ client: fakeSb({ data: [] }).client })).resolves.toEqual([])
    await expect(readReportTemplates({ client: fakeSb({ data: null }).client })).resolves.toEqual([])
  })

  it('AC-10021.4: 모양이 틀린 줄(없는 틀 · 목록 아님 · 항목 id 모양 아님 · 100개 넘음)은 버린다', async () => {
    const tooMany = Array.from({ length: 101 }, (_, i) => `c${i + 1}`)
    const { client } = fakeSb({
      data: [
        { tpl: 'yearly', items: ['c1'] },
        { tpl: 'weekly', items: 'c1' },
        { tpl: 'marketing', items: ['c1', '12345678'] },
        { tpl: 'sentence', items: tooMany },
        { tpl: 'injweek', items: [1] },
        null,
        { tpl: 'monthly', items: ['c53d', 'cRX'] },
      ],
    })
    await expect(readReportTemplates({ client })).resolves.toEqual([{ tpl: 'monthly', items: ['c53d', 'cRX'] }])
  })

  it('AC-10021.4: 서버 오류 · 목록이 아닌 답 · 클라이언트가 던짐은 E-STATS-READ-FAILED이고 받은 글은 옮기지 않는다', async () => {
    expectStoreError(await caught(readReportTemplates({ client: fakeSb({ error: { message: SECRET } }).client })), 'E-STATS-READ-FAILED')
    expectStoreError(await caught(readReportTemplates({ client: fakeSb({ data: { tpl: 'monthly' } }).client })), 'E-STATS-READ-FAILED')
    expectStoreError(await caught(readReportTemplates({ client: fakeSb('reject').client })), 'E-STATS-READ-FAILED')
    expectStoreError(await caught(readReportTemplates({ client: fakeSb('throw').client })), 'E-STATS-READ-FAILED')
  })

  it('AC-10021.4: 진짜 클라이언트 읽기는 GET /rest/v1/stats_report_templates?select=tpl,items 하나다', async () => {
    const { client, requests } = realClient(200, [{ tpl: 'monthly', items: ['c1'] }])
    await expect(readReportTemplates({ client })).resolves.toEqual([{ tpl: 'monthly', items: ['c1'] }])
    expect(requests).toHaveLength(1)
    expect(requests[0]!.method).toBe('GET')
    expect(requests[0]!.url.pathname).toBe(`/rest/v1/${TABLE}`)
    expect([...requests[0]!.url.searchParams.entries()]).toEqual([['select', 'tpl,items']])
  })
})

// ── 저장 ──────────

describe('AC-10021.4 saveReportTemplate: 틀 저장', () => {
  it('AC-10021.4: 틀 하나를 upsert하고 칸은 tpl · items뿐이다(hospital_id · updated_at 없음, 항목은 보낸 차례 그대로)', async () => {
    const { client, calls } = fakeSb()
    await saveReportTemplate(MONTHLY, { client })
    expect(calls).toEqual([
      ['from', TABLE],
      ['upsert', { tpl: 'monthly', items: ['c1', 'c18', 'c53a', 'cRX'] }, { onConflict: 'hospital_id,tpl' }],
    ])
  })

  it('AC-10021.4: 빈 목록도 저장한다(틀에서 모두 뺀 고름)', async () => {
    const { client, calls } = fakeSb()
    await saveReportTemplate({ tpl: 'weekly', items: [] }, { client })
    expect(calls[1]).toEqual(['upsert', { tpl: 'weekly', items: [] }, { onConflict: 'hospital_id,tpl' }])
  })

  it('AC-10021.4: 모양이 틀리면(없는 틀 · 항목 id 모양 아님 · 100개 넘음 · 겹침) 보내지 않고 E-STATS-SAVE-FAILED', async () => {
    const tooMany = Array.from({ length: 101 }, (_, i) => `c${i + 1}`)
    const bad: unknown[] = [
      { tpl: 'yearly', items: ['c1'] },
      { tpl: 'monthly', items: ['c1', '홍길동'] },
      { tpl: 'monthly', items: ['c1', '1234567'] },
      { tpl: 'monthly', items: tooMany },
      { tpl: 'monthly', items: ['c1', 'c1'] },
      { tpl: 'monthly', items: 'c1' },
    ]
    for (const one of bad) {
      const { client, calls } = fakeSb()
      expectStoreError(await caught(saveReportTemplate(one as SavedTemplate, { client })), 'E-STATS-SAVE-FAILED')
      expect(calls).toEqual([])
    }
  })

  it('AC-10021.4: 서버 오류 · 클라이언트가 던짐은 E-STATS-SAVE-FAILED이고 받은 글은 옮기지 않는다', async () => {
    expectStoreError(await caught(saveReportTemplate(MONTHLY, { client: fakeSb({ error: { message: SECRET } }).client })), 'E-STATS-SAVE-FAILED')
    expectStoreError(await caught(saveReportTemplate(MONTHLY, { client: fakeSb('reject').client })), 'E-STATS-SAVE-FAILED')
    expectStoreError(await caught(saveReportTemplate(MONTHLY, { client: fakeSb('throw').client })), 'E-STATS-SAVE-FAILED')
  })

  it('AC-10021.4: 진짜 클라이언트 저장은 POST ?on_conflict=hospital_id,tpl (merge-duplicates) 하나이고 몸은 tpl · items뿐이다', async () => {
    const { client, requests } = realClient(201)
    await saveReportTemplate(MONTHLY, { client })
    expect(requests).toHaveLength(1)
    const [request] = requests
    expect(request!.method).toBe('POST')
    expect(request!.url.pathname).toBe(`/rest/v1/${TABLE}`)
    expect(request!.url.searchParams.get('on_conflict')).toBe('hospital_id,tpl')
    expect(request!.prefer).toContain('resolution=merge-duplicates')
    expect(JSON.parse(request!.body)).toEqual({ tpl: 'monthly', items: ['c1', 'c18', 'c53a', 'cRX'] })
  })
})
