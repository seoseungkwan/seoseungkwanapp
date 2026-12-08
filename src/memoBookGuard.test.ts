import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { ourClinicPhrases } from '@/lib/precheck/memo'
import { saveMemoBook } from '@/lib/storage/memoBook'
import type { PrecheckFromScreen, PrecheckToScreen } from '@/types/precheck'
import { createPrecheckJobs } from '@/workers/precheck/jobs'
import { loadTables } from '@/workers/precheck/tables'

// 지난 메모 올리기 요청 몸통(specs/memo-book design.md 8절, AC-10502.3). src/guardrails.test.ts AC-9316.2 틀:
// 진짜 Worker 일(createPrecheckJobs, 가짜 도우미 답) → memoBook 메시지 → saveMemoBook → 진짜 supabase-js(가짜 fetch)가 만든 요청을 본다.
// 이름 · 차트번호 · 내원번호 · 진료 날짜 · 메모 글은 모두 지어낸 것이다. 가짜 진료 날짜는 장의 기간 네 값과 겹치지 않게 골랐다

const MONTH = readFileSync(fileURLToPath(new URL('../fixtures/precheck/fake/claim-month-memo.json', import.meta.url)), 'utf-8')
const SETTINGS = { rules: { schema: 1 as const, off: [], on: [], grade: [] }, phrases: ourClinicPhrases(), dxLinks: [] }

type HistoryRow = { v: string; p: string; d: string; c: string[]; m: string }
/** 2명 이상 보이는 글 */
const PLAIN = '가상 도수치료 30분 시행함'
/** 글 안 연도 든 날짜: {날짜}로 바뀌어 실린다 */
const IN_TEXT_DATE = '2026-03-15'
const DATED = `${IN_TEXT_DATE} 가상 MRI 결과 설명함`
/** 불러온 기간 환자 이름(가상환자07)이 든 2명 글 · 6자 이상 차트번호(900011)가 든 2명 글 · 한 명 글: 몸통에 없어야 한다 */
const NAMED = '가상환자07 보호자와 함께 옴'
const CHARTED = '타원 의뢰 차트 900011 확인'
const ONCE = '한 사람에게만 쓴 가상 메모 글'
const ROWS: HistoryRow[] = [
  { v: 'hv-30101', p: '900002', d: '2026-04-13', c: ['LA358'], m: PLAIN },
  { v: 'hv-30102', p: '900003', d: '2026-05-14', c: ['LA358'], m: PLAIN },
  { v: 'hv-30103', p: '900004', d: '2026-06-15', c: ['LA358'], m: PLAIN },
  { v: 'hv-30104', p: '900005', d: '2026-03-16', c: ['LA357'], m: DATED },
  { v: 'hv-30105', p: '900006', d: '2026-03-17', c: ['LA357'], m: DATED },
  { v: 'hv-30106', p: '900008', d: '2026-02-18', c: ['LA358'], m: NAMED },
  { v: 'hv-30107', p: '900009', d: '2026-02-19', c: ['LA358'], m: NAMED },
  { v: 'hv-30108', p: '900010', d: '2026-01-20', c: ['LA358'], m: CHARTED },
  { v: 'hv-30109', p: '900012', d: '2026-01-21', c: ['LA358'], m: CHARTED },
  { v: 'hv-30110', p: '900013', d: '2025-12-22', c: ['LA358'], m: ONCE },
]

/** 가짜 한 달 자료에 메모 든 이력 줄을 더한 도우미 claim.month 글자 */
function monthText(): string {
  const raw = JSON.parse(MONTH) as { history: unknown[]; counts: { history: number } }
  raw.history.push(...ROWS)
  raw.counts.history = raw.history.length
  return JSON.stringify(raw)
}

/** 진짜 Worker 일로 불러오기 → 점검 → memoBook 메시지 */
async function bookFromWorker() {
  const posts: PrecheckToScreen[] = []
  const jobs = createPrecheckJobs({ post: (message) => posts.push(message), loadTables, toPort: () => {} })
  const text = monthText()
  await jobs.fromScreen({ type: 'loadStart', load: 1 } satisfies PrecheckFromScreen)
  await jobs.fromPort({ type: 'chunk', id: 'month', seq: 0, data: text })
  await jobs.fromPort({ type: 'end', id: 'month', count: 1, bytes: Buffer.byteLength(text, 'utf8'), sha256: createHash('sha256').update(text, 'utf8').digest('hex') })
  await jobs.fromScreen({ type: 'month', id: 'month', load: 1 } satisfies PrecheckFromScreen)
  await jobs.fromScreen({ type: 'check', check: 1, load: 1, visible: { from: '2026-10-01', to: '2026-10-31' }, settings: SETTINGS } satisfies PrecheckFromScreen)
  const message = posts.find((m) => m.type === 'memoBook') as Extract<PrecheckToScreen, { type: 'memoBook' }> | undefined
  if (!message) throw new Error('memoBook 메시지가 없다')
  return { message, month: jobs.month()! }
}

/** 진짜 supabase-js + 가짜 fetch: 서버에 장이 없다고 답하고 쓰기는 받는다. 나간 요청을 모두 적는다 */
function fakeServer() {
  const requests: { url: string; method: string; body: string }[] = []
  const sb = createClient('https://fake-project.supabase.test', 'fake-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: async (input, init) => {
        const method = init?.method ?? 'GET'
        requests.push({ url: String(input), method, body: String(init?.body ?? '') })
        if (method === 'GET') return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })
        return new Response(null, { status: 201 })
      },
    },
  })
  return { sb, requests }
}

describe('AC-10502.3 지난 메모 올리기 요청에는 이름 · 차트번호 · 진료 날짜 · 내원번호 · 한 명 글이 없다', { timeout: 60_000 }, () => {
  it('AC-10502.3: 진짜 Worker 일 → memoBook → saveMemoBook → 진짜 supabase-js 몸통에 금지 글이 없고 보이는 글이 1개 이상 실린다', async () => {
    const { message, month } = await bookFromWorker()
    const { book } = message
    // 가짜 진료 날짜(이력 · 불러온 진료)는 장의 기간 네 값과 겹치지 않는다(겹치면 날짜가 없다는 단언이 헛돈다)
    const periodDays = [book.from, book.to, book.focusFrom, book.focusTo]
    const visitDays = [...ROWS.map((row) => row.d), ...month.visits.map((visit) => visit.date), IN_TEXT_DATE]
    for (const day of visitDays) expect(periodDays).not.toContain(day)
    // 시험이 헛돌지 않게: Worker가 진짜 환자 글자를 들고 있었다
    expect(month.visits.length).toBeGreaterThan(0)
    expect(month.visits.some((visit) => visit.name === '가상환자07')).toBe(true)

    const { sb, requests } = fakeServer()
    await saveMemoBook(sb, book)

    const writes = requests.filter((request) => request.method !== 'GET')
    expect(writes).toHaveLength(1)
    const body = JSON.parse(writes[0].body) as { book: { groups: { memos: { t: string }[] }[] } }
    expect(Object.keys(body).sort()).toEqual(['book', 'memo_visits', 'period_from', 'period_to'])
    const shown = body.book.groups.flatMap((group) => group.memos.map((memo) => memo.t))
    expect(shown.length).toBeGreaterThanOrEqual(1)
    expect(shown).toEqual(expect.arrayContaining([PLAIN, '{날짜} 가상 MRI 결과 설명함']))

    const everything = requests.map((request) => `${request.url} ${request.body}`).join('\n')
    for (const visit of month.visits) {
      expect(everything).not.toContain(visit.name)
      expect(everything).not.toContain(visit.chart)
      expect(everything).not.toContain(visit.key)
      expect(everything).not.toContain(visit.date)
      expect(everything).not.toContain(visit.date.replaceAll('-', ''))
    }
    for (const row of ROWS) {
      expect(everything).not.toContain(row.v)
      expect(everything).not.toContain(row.p)
      expect(everything).not.toContain(row.d)
      expect(everything).not.toContain(row.d.replaceAll('-', ''))
    }
    expect(everything).not.toContain(IN_TEXT_DATE)
    expect(everything).not.toContain(NAMED)
    expect(everything).not.toContain('보호자와 함께')
    expect(everything).not.toContain(CHARTED)
    expect(everything).not.toContain('타원 의뢰')
    expect(everything).not.toContain(ONCE)
    expect(everything).not.toContain('가상환자')
  })
})
