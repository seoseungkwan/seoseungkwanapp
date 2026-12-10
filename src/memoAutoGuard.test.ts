import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { neutralPhrases } from '@/lib/precheck/memo'
import { saveFirstBuild, saveTune } from '@/lib/storage/memoAuto'
import type { PrecheckFromScreen, PrecheckToScreen } from '@/types/precheck'
import { createPrecheckJobs } from '@/workers/precheck/jobs'
import { loadTables } from '@/workers/precheck/tables'

// 메모 설정 저절로 맞추기 요청 몸통(specs/memo-auto design.md 14절, AC-10715.1 · AC-10715.3). src/memoBookGuard.test.ts 틀:
// 진짜 Worker 일(createPrecheckJobs, 가짜 도우미 답) → memoAutoBuild · memoAutoTune 답 → saveFirstBuild · saveTune → 진짜 supabase-js(가짜 fetch)가 만든 요청을 본다.
// 이름 · 차트번호 · 내원번호 · 진료 날짜 · 차트 글 · 비트 메모는 모두 지어낸 것이다. 가짜 진료 날짜는 오늘 · 기간 두 끝과 겹치지 않게 골랐다

const BASE = readFileSync(fileURLToPath(new URL('../fixtures/precheck/fake/claim-month-memo.json', import.meta.url)), 'utf-8')
const TODAY = '2026-12-10'
const PERIOD = { from: '2026-11-01', to: '2026-11-30' }
const HISTORY_RANGE = { from: '2025-12-01', to: '2026-11-30' }
/** 날짜 든 줄(비트 메모 몇 개에 붙어 있다): 틀 글로 서버에 가면 안 된다 */
const DATED_LINE = '12/05 재진 Rt knee IA 시행'
/** 증거 진료 값(L3,4 · Lt)으로 채운 줄: 틀 글({레벨} · {좌우})로만 가야 한다. 보기 글은 정해 둔 보기 값(L4,5 · Rt)이다 */
const FILLED = 'MBB L3,4 Lt 시행함'

type Patient = { n: number; chart: string; name: string; keys: string[]; dates: string[]; chartWord: string; memoWord: string }
const PATIENTS: Patient[] = Array.from({ length: 6 }, (_, k) => ({
  n: k + 1,
  chart: `66100${k + 1}`,
  name: `가상지킴${k + 1}`,
  keys: [0, 1, 2].map((j) => `gv-${k + 1}-${j}`),
  dates: [0, 1, 2].map((j) => `2026-11-${String(2 + k + j * 9).padStart(2, '0')}`),
  // 한 환자만 쓴 차트 말 · 비트 메모 말: 2명 이상이 아니라 틀 글이 될 수 없다
  chartWord: `차트낱말${k + 1}호`,
  memoWord: `메모낱말${k + 1}호`,
}))
/** 지난 1년 다른 환자 30명의 같은 모양 메모(처음 만들기는 메모 30개 이상부터) */
const FILLER = Array.from({ length: 30 }, (_, k) => ({ v: `gh-${k}`, p: `6620${String(k).padStart(2, '0')}`, d: `2026-0${1 + (k % 9)}-1${k % 9}`, c: ['LA358'], m: '◈MBB L4,5 Rt 시행함 (C-arm)' }))

/** 가짜 11월 도우미 claim.month 글자: 환자 6명이 9일 간격으로 허리 MBB를 세 번, 비트 메모는 같은 모양에 날짜 든 줄 · 한 사람 말이 섞였다 */
function monthText(): string {
  const raw = JSON.parse(BASE)
  const visits = PATIENTS.flatMap((p) => p.keys.map((key, j) => ({ key, p, j, date: p.dates[j] })))
  const ymd = (date: string) => date.replaceAll('-', '')
  raw.period = PERIOD
  raw.historyRange = HISTORY_RANGE
  raw.s83 = visits.flatMap(({ key, p, date }) => [`LBP ${p.chartWord}`, 'MBB L3,4 Lt'].map((line) => ({ 내원번호: key, 차트번호: p.chart, 환자명: p.name, 증상: line, 기록날짜: ymd(date) })))
  raw.s83d = []
  raw.s47 = visits.map(({ p, date }) => ({ 처방코드: 'LA358', 처방명칭: 'LA358', 차트번호: p.chart, 처방일자: ymd(date), 급여구분: '급여', 수량: '1' }))
  raw.history = [
    ...visits.map(({ key, p, j, date }) => ({
      v: key,
      p: p.chart,
      d: date,
      c: ['LA358'],
      m: ['◈MBB L3,4 Lt 시행함 (C-arm)', ...(p.n % 2 === 1 && j === 1 ? [DATED_LINE] : []), ...(j === 0 ? [`◈${p.memoWord} 확인함`] : [])].join('\n'),
    })),
    ...FILLER,
  ]
  raw.counts = { s83: raw.s83.length, s83d: 0, s47: raw.s47.length, history: raw.history.length }
  return JSON.stringify(raw)
}

type BuildAnswer = Extract<PrecheckToScreen, { type: 'memoAutoBuild' }>
type TuneAnswer = Extract<PrecheckToScreen, { type: 'memoAutoTune' }>

/** 진짜 Worker 일로 불러오기 → 처음 만들기 → 점검 → 다듬기 */
async function answersFromWorker() {
  const posts: PrecheckToScreen[] = []
  const jobs = createPrecheckJobs({ post: (message) => posts.push(message), loadTables, toPort: () => {}, today: () => TODAY })
  const text = monthText()
  await jobs.fromScreen({ type: 'loadStart', load: 1 } satisfies PrecheckFromScreen)
  await jobs.fromPort({ type: 'chunk', id: 'month', seq: 0, data: text })
  await jobs.fromPort({ type: 'end', id: 'month', count: 1, bytes: Buffer.byteLength(text, 'utf8'), sha256: createHash('sha256').update(text, 'utf8').digest('hex') })
  await jobs.fromScreen({ type: 'month', id: 'month', load: 1 } satisfies PrecheckFromScreen)
  await jobs.fromScreen({ type: 'memoAutoOn', on: true } satisfies PrecheckFromScreen)
  await jobs.fromScreen({ type: 'memoAutoBuild', ask: 1, load: 1, phrases: null, state: null, since: null, today: TODAY } satisfies PrecheckFromScreen)
  const settings = { rules: { schema: 1 as const, off: [], on: [], grade: [] }, phrases: neutralPhrases(), dxLinks: [] }
  await jobs.fromScreen({ type: 'check', check: 1, load: 1, visible: PERIOD, settings } satisfies PrecheckFromScreen)
  await jobs.fromScreen({ type: 'memoAutoTune', ask: 2, load: 1, phrases: null, state: null, on: true, today: TODAY } satisfies PrecheckFromScreen)
  const build = posts.find((m): m is BuildAnswer => m.type === 'memoAutoBuild')
  const tune = posts.find((m): m is TuneAnswer => m.type === 'memoAutoTune')
  if (!build?.ok || build.result.kind !== 'made') throw new Error('처음 만들기 답이 made가 아니다')
  if (!tune?.ok) throw new Error('다듬기 답이 없다')
  return { build: build.result, tune: tune.result, posts, month: jobs.month()! }
}

/** 진짜 supabase-js + 가짜 fetch: 서버에 줄이 없다고 답하고 쓰기는 받는다(쓴 줄의 번호 · 시각만 돌려준다). 나간 요청을 모두 적는다 */
function fakeServer() {
  const requests: { url: string; method: string; body: string }[] = []
  const sb = createClient('https://fake-project.supabase.test', 'fake-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: async (input, init) => {
        const method = init?.method ?? 'GET'
        requests.push({ url: String(input), method, body: String(init?.body ?? '') })
        const json = { 'Content-Type': 'application/json' }
        if (method === 'GET') return new Response('[]', { status: 200, headers: json })
        return new Response(JSON.stringify([{ hospital_id: 'fake-hospital', updated_at: '2026-12-10T01:02:03.000Z' }]), { status: 201, headers: json })
      },
    },
  })
  return { sb, requests }
}

describe('AC-10715.1 · AC-10715.3 저절로 맞추기 요청에는 이름 · 차트번호 · 진료 날짜 · 날짜 든 줄 · 증거 값으로 채운 줄이 없다', { timeout: 120_000 }, () => {
  it('AC-10715.1: 진짜 Worker 일 → memoAutoBuild · memoAutoTune → saveFirstBuild · saveTune → 진짜 supabase-js 몸통에 금지 글이 없고 틀 글은 실린다', async () => {
    const { build, tune, posts, month } = await answersFromWorker()
    // 시험이 헛돌지 않게: Worker가 진짜 환자 글자 · 날짜 든 줄을 들고 있었고, 가짜 진료 날짜는 오늘 · 기간 두 끝과 겹치지 않는다
    expect(month.visits.some((visit) => visit.name === PATIENTS[0].name)).toBe(true)
    expect(month.visits.some((visit) => visit.memosInBit.some((memo) => memo.includes(DATED_LINE)))).toBe(true)
    const allowedDays = [TODAY, PERIOD.from, PERIOD.to, HISTORY_RANGE.from, HISTORY_RANGE.to]
    for (const day of [...PATIENTS.flatMap((p) => p.dates), ...FILLER.map((row) => row.d)]) expect(allowedDays).not.toContain(day)
    expect(build.changes.length).toBeGreaterThanOrEqual(1)
    expect(tune.pending.length).toBeGreaterThanOrEqual(1)

    const { sb, requests } = fakeServer()
    const first = await saveFirstBuild(sb, { readAt: null, result: build, state: null, today: TODAY })
    expect(first).not.toBe('failed')
    expect(first).not.toBe('changed')
    const tuned = await saveTune(sb, tune)
    expect(tuned).not.toBe('failed')

    const writes = requests.filter((request) => request.method !== 'GET')
    expect(writes.some((request) => request.url.includes('claim_hospital_settings'))).toBe(true)
    expect(writes.filter((request) => request.url.includes('claim_memo_auto')).length).toBeGreaterThanOrEqual(2)
    const everything = requests.map((request) => `${request.url} ${request.body}`).join('\n')
    // 틀 글은 실린다(헛돌지 않게)
    expect(everything).toContain('MBB L{레벨} {좌우} 시행함 (C-arm)')

    // 화면으로 간 두 답도 함께 본다(AC-10715.3)
    const answers = JSON.stringify(posts.filter((m) => m.type === 'memoAutoBuild' || m.type === 'memoAutoTune'))
    for (const text of [everything, answers]) {
      for (const visit of month.visits) {
        expect(text).not.toContain(visit.name)
        expect(text).not.toContain(visit.chart)
        expect(text).not.toContain(visit.key)
        expect(text).not.toContain(visit.date)
        expect(text).not.toContain(visit.date.replaceAll('-', ''))
        for (const line of visit.lines) expect(text).not.toContain(line)
      }
      for (const p of PATIENTS) {
        expect(text).not.toContain(p.chartWord)
        expect(text).not.toContain(p.memoWord)
      }
      for (const row of FILLER) {
        expect(text).not.toContain(row.v)
        expect(text).not.toContain(row.p)
        expect(text).not.toContain(row.d)
      }
      expect(text).not.toContain('12/05')
      expect(text).not.toContain('재진 Rt knee')
      expect(text).not.toContain(FILLED)
      expect(text).not.toContain('L3,4')
      expect(text).not.toContain('가상지킴')
      // 날짜는 오늘 · 잰 기간 두 끝만(달 'YYYY-MM'은 날짜가 아니다)
      const days = new Set(text.match(/\d{4}-\d{2}-\d{2}/g))
      expect([...days].filter((day) => ![TODAY, PERIOD.from, PERIOD.to].includes(day))).toEqual([])
    }
  })
})
