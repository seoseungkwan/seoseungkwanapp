import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { todayInKorea } from '@/lib/analytics/dates'
import { neutralPhrases, validatePhrases } from '@/lib/precheck/memo'
import { blockKey, valueHash } from '@/lib/precheck/memo/autoFields'
import type { LearnRule, Phrases } from '@/lib/precheck/memo/types'
import type { Ask, BuildResult, Change, LastEval, MemoWarn, TuneResult } from '@/types/memoAuto'
import {
  MemoAutoError,
  answerMemoAsk,
  applyPendingNow,
  checkMemoAuto,
  markMemoAutoSeen,
  noteHandSave,
  readFirstEntered,
  readMemoAuto,
  readMemoAutoList,
  resetMemoAuto,
  revertMemoAuto,
  saveFirstBuild,
  saveTune,
  setMemoAutoOn,
} from './memoAuto'

// 메모 설정 저절로 맞추기 저장소(specs/memo-auto design.md 8절, REQ-10708). 시험은 실제 Supabase에 붙지 않는다 — 가짜 DB가 표 셋(병원 문구 ·
// claim_memo_auto · 날짜별 건수)을 들고 updated_at CAS · 23505 · 0줄을 흉내 낸다. 권한 · RLS는 supabase/memoAuto.rls.test.ts가 진짜 Postgres로 본다.
// 틀 글 · 코드 · 수는 지어낸 값이다

type Rec = Record<string, unknown>
type Filter = [string, string, unknown]
type Sent = { table: string; op: string; columns?: string; returning?: string; body?: unknown; filters: Filter[]; order?: [string, unknown]; limit?: number }
type Forced = { error: { code?: string; message: string } } | 'throw' | void
type Db = { settings: Rec | null; auto: Rec | null; days: Rec[] }

const SECRET = 'relation "public.claim_memo_auto" does not exist'
const HID = '11111111-2222-4333-8444-555555555555'
const VIEW = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const AT0 = '2026-12-01T00:00:00+00:00'
const PT0 = '2026-11-30T00:00:00+00:00'
const TODAY = todayInKorea()
const PHONE = ['010', '1234', '5678'].join('-')
const COLUMNS = 'hospital_id, auto_on, origin, changes, blocked, pending, asks, last_eval, months, updated_at'

const AUTO_DEFAULTS: Rec = { auto_on: true, origin: {}, changes: [], blocked: [], pending: [], asks: [], last_eval: null, months: {} }

/** 가짜 DB. hook은 부름마다 먼저 불려 DB를 고치거나(다른 PC 흉내) 답을 정할 수 있다 */
function fakeDb(init: Partial<Db> = {}, hook?: (call: Sent, db: Db) => Forced, rpcAnswer?: (fn: string, args: unknown) => Forced) {
  const db: Db = { settings: init.settings ? structuredClone(init.settings) : null, auto: init.auto ? structuredClone(init.auto) : null, days: init.days ?? [] }
  const sent: Sent[] = []
  const rpcs: { fn: string; args: unknown }[] = []
  let tick = 0
  const stamp = () => `2026-12-10T00:00:${String(++tick).padStart(2, '0')}+00:00`
  const pick = (row: Rec, columns: string) => Object.fromEntries(columns.split(',').map((c) => c.trim()).map((c) => [c, row[c]]))

  const exec = (call: Sent, single: boolean): Promise<{ data: unknown; error: unknown }> => {
    sent.push(call)
    const forced = hook?.(call, db)
    if (forced === 'throw') return Promise.reject(new Error(SECRET))
    if (forced) return Promise.resolve({ data: null, error: forced.error })
    let data: unknown = null
    if (call.table === 'claim_day_counts') {
      const rows = db.days
        .filter((row) => call.filters.every(([op, column, value]) => (op === 'gt' ? (row[column] as number) > (value as number) : row[column] === value)))
        .sort((a, b) => String(a.visit_date).localeCompare(String(b.visit_date)) * (call.order?.[1] === false ? -1 : 1))
        .slice(0, call.limit ?? Infinity)
        .map((row) => pick(row, call.columns ?? ''))
      data = single ? (rows[0] ?? null) : rows
      return Promise.resolve({ data, error: null })
    }
    const key = call.table === 'claim_hospital_settings' ? 'settings' : 'auto'
    const row = db[key]
    if (call.op === 'select') {
      const one = row ? pick(row, call.columns ?? '') : null
      data = single ? one : one ? [one] : []
    } else if (call.op === 'update') {
      const hit = !!row && call.filters.every(([, column, value]) => row[column] === value)
      if (hit && row) Object.assign(row, structuredClone(call.body as Rec), { updated_at: stamp() })
      data = call.returning ? (hit && row ? [pick(row, call.returning)] : []) : null
    } else if (call.op === 'insert') {
      if (row) return Promise.resolve({ data: null, error: { code: '23505', message: SECRET } })
      const made: Rec = { hospital_id: HID, ...(key === 'auto' ? AUTO_DEFAULTS : { dx_links: [] }), ...structuredClone(call.body as Rec), updated_at: stamp() }
      db[key] = made
      data = call.returning ? [pick(made, call.returning)] : null
    }
    return Promise.resolve({ data: structuredClone(data), error: null })
  }

  const sb = {
    from: (table: string) => {
      const call: Sent = { table, op: '', filters: [] }
      const builder = {
        select(columns: string) {
          if (call.op) call.returning = columns
          else {
            call.op = 'select'
            call.columns = columns
          }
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
        eq(column: string, value: unknown) {
          call.filters.push(['eq', column, value])
          return builder
        },
        gt(column: string, value: unknown) {
          call.filters.push(['gt', column, value])
          return builder
        },
        order(column: string, how: { ascending: boolean }) {
          call.order = [column, how.ascending]
          return builder
        },
        limit(n: number) {
          call.limit = n
          return builder
        },
        maybeSingle: () => exec(call, true),
        then: (ok: (value: unknown) => unknown, no: (reason: unknown) => unknown) => exec(call, false).then(ok, no),
      }
      return builder
    },
    rpc: (fn: string, args?: unknown) => {
      rpcs.push({ fn, args })
      const forced = rpcAnswer?.(fn, args)
      if (forced === 'throw') return Promise.reject(new Error(SECRET))
      if (forced) return Promise.resolve({ data: null, error: forced.error })
      return Promise.resolve({ data: null, error: null })
    },
  }
  return { sb: sb as unknown as SupabaseClient, db, sent, rpcs }
}

const writesOf = (sent: Sent[]) => sent.filter((call) => call.op === 'update' || call.op === 'insert')
const viewing = () => vi.stubGlobal('document', { cookie: `ssk_view=${VIEW}` })
afterEach(() => vi.unstubAllGlobals())

async function failure(work: Promise<unknown>) {
  try {
    await work
  } catch (error) {
    return error
  }
  throw new Error('던지지 않았다')
}

function expectAutoFailed(error: unknown) {
  expect(error).toBeInstanceOf(MemoAutoError)
  expect((error as MemoAutoError).code).toBe('E-MEMO-AUTO-FAILED')
  expect((error as MemoAutoError).message).toBe('E-MEMO-AUTO-FAILED')
  expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain('does not exist')
}

// ── 지어낸 값 ─────────────

const BASE = neutralPhrases()
const MAIN = BASE.TPL.main
const NEW_MAIN = `${MAIN} 시행함`
const MADE: Phrases = { ...BASE, TPL: { ...BASE.TPL, main: NEW_MAIN } }
const MAIN_EDIT = { path: '/TPL/main', before: MAIN, after: NEW_MAIN }

const change = (patch: Partial<Change> = {}): Change => ({
  id: 'c0000000a',
  at: '2026-12-01',
  who: 'auto',
  kind: 'line',
  label: '처방 문구',
  what: 'KK090 관절강내주사',
  before: '{좌우} knee IA',
  after: '{좌우} knee IA 시행',
  ex: '예: Rt knee IA 시행',
  n: 6,
  of: 8,
  p: 4,
  edits: [{ path: '/TPL/byProc/IA', before: '{좌우} knee IA', after: '{좌우} knee IA 시행' }],
  group: 'first',
  ...patch,
})
const ask = (patch: Partial<Ask> = {}): Ask => ({
  id: 'q0000000a',
  at: '2026-12-01',
  kind: 'split',
  key: 'split:/TPL/sideStyle',
  label: '글 모양',
  what: '좌우 표기',
  a: { text: 'Rt knee', n: 12, edits: [{ path: '/TPL/sideStyle', before: 'ko', after: 'en' }] },
  b: { text: '우측 무릎', n: 9, edits: [{ path: '/TPL/sideStyle', before: 'en', after: 'ko' }] },
  of: 21,
  ...patch,
})
const WARN: MemoWarn = { ruleId: 'HY-11', title: 'K-L 4등급 기록·무릎 X선 근거', target: '연골주사', need: 'K-L 등급', code: 'KK090', n: 40, k: 3 }
const EVAL: LastEval = { at: '2026-12-01', from: '2026-11-01', to: '2026-11-30', visits: 236, same: 63, first: null, warns: [WARN] }
const dbRow = (patch: Rec = {}): Rec => ({
  hospital_id: HID,
  auto_on: true,
  origin: { '/TPL/byProc/IA': { who: 'auto', v: '0123abcd' }, '/TPL/main': { who: 'hand' } },
  changes: [change()],
  blocked: ['learn:0123abcd', '/TPL/main#89abcdef'],
  pending: [],
  asks: [ask()],
  last_eval: EVAL,
  months: { '2026-11': { v: 236, e: 173 } },
  updated_at: AT0,
  ...patch,
})
const settingsRow = (phrases: Phrases = BASE, updatedAt = PT0): Rec => ({ hospital_id: HID, phrases, dx_links: [], updated_at: updatedAt })

const learnRule = (): LearnRule => ({
  id: 'l0000000a',
  name: 'LA358 · 허리',
  kind: 'replace',
  from: 'MBB {레벨} {좌우}',
  to: 'MBB {레벨} {좌우} 시행함',
  after: '',
  when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] },
  on: true,
  left: 3,
  made: '2026-11-01',
})

// ── 읽기 ─────────────

describe('AC-10708.1 readMemoAuto · checkMemoAuto: 한 줄을 두 겹으로 본다', () => {
  it('AC-10708.1: 한 줄을 읽어 앱 모양(on · lastEval · updatedAt)으로 바꾼다', async () => {
    const { sb, sent } = fakeDb({ auto: dbRow() })
    expect(await readMemoAuto(sb)).toEqual({
      on: true,
      origin: dbRow().origin,
      changes: [change()],
      blocked: dbRow().blocked,
      pending: [],
      asks: [ask()],
      lastEval: EVAL,
      months: { '2026-11': { v: 236, e: 173 } },
      updatedAt: AT0,
    })
    expect(sent).toEqual([{ table: 'claim_memo_auto', op: 'select', columns: COLUMNS, filters: [] }])
  })

  it('AC-10708.1: 줄이 없으면 null', async () => {
    expect(await readMemoAuto(fakeDb().sb)).toBeNull()
  })

  it.each([
    ['DB가 오류로 답함', { error: { message: SECRET } }],
    ['네트워크 실패', 'throw'],
  ] as [string, Forced][])('AC-10708.1: 읽기 실패(%s)는 E-MEMO-AUTO-FAILED로 던지고 원래 오류 글을 싣지 않는다', async (_name, forced) => {
    expectAutoFailed(await failure(readMemoAuto(fakeDb({ auto: dbRow() }, () => forced).sb)))
  })

  const many = <T,>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i))
  const hex = (i: number) => i.toString(16).padStart(8, '0')
  it('AC-10708.1: 정해 둔 열쇠 밖의 칸이 있으면 checkMemoAuto는 null(hospital_id 칸은 보지 않는다)', () => {
    expect(checkMemoAuto(dbRow({ extra: 1 }))).toBeNull()
    expect(checkMemoAuto(dbRow())).not.toBeNull()
    const noId = dbRow()
    delete noId.hospital_id
    expect(checkMemoAuto(noId)).not.toBeNull()
  })

  it.each([
    ['auto_on이 참거짓 아님', { auto_on: 'yes' }],
    ['칸 주인 auto에 v 없음', { origin: { '/TPL/main': { who: 'auto' } } }],
    ['칸 주인 v가 16진 8자 아님', { origin: { '/TPL/main': { who: 'auto', v: 'xyz' } } }],
    ['칸 주인 경로 모양', { origin: { TPL: { who: 'hand' } } }],
    ['칸 주인 2,001칸', { origin: Object.fromEntries(many(2001, (i) => [`/TPL/byProc/K${i}`, { who: 'hand' }] as const)) }],
    ['바뀜 모르는 열쇠', { changes: [{ ...change(), name: '몰래' }] }],
    ['바뀜 날짜 모양', { changes: [change({ at: '2026-13-01' })] }],
    ['바뀜 되돌린 날 모양', { changes: [change({ undone: '12/05' })] }],
    ['수가 음수', { changes: [change({ n: -1 })] }],
    ['수가 정수 아님', { changes: [change({ of: 1.5 })] }],
    ['바뀜 종류 모름', { changes: [change({ kind: 'other' as Change['kind'] })] }],
    ['사람 길 모름', { changes: [change({ who: 'hand', via: 'sms' as Change['via'] })] }],
    ['바뀜 201개', { changes: many(201, (i) => change({ id: `c${hex(i)}` })) }],
    ['막은 열쇠 모양', { blocked: ['TPL/main#xyz'] }],
    ['막은 열쇠 501개', { blocked: many(501, (i) => `learn:${hex(i)}`) }],
    ['다음에 넣을 것 51개', { pending: many(51, (i) => change({ id: `c${hex(i)}` })) }],
    ['물음 31개', { asks: many(31, (i) => ask({ id: `q${hex(i)}`, key: `split:/TPL/k${i}` })) }],
    ['보이는 글 301자', { changes: [change({ before: 'a'.repeat(301) })] }],
    ['보이는 글 전화 모양', { changes: [change({ what: `문의 ${PHONE}` })] }],
    ['보기 글 주민번호 모양', { changes: [change({ ex: '예: 900101-1234567' })] }],
    ['물음 글 메일 모양', { asks: [ask({ a: { text: 'a@b.co', n: 1, edits: [] } })] }],
    ['경고 글 전화 모양', { last_eval: { ...EVAL, warns: [{ ...WARN, title: PHONE }] } }],
    ['칸 고침 값 4,000바이트 넘음', { changes: [change({ edits: [{ path: '/TPL/main', before: MAIN, after: 'x'.repeat(4001) }] })] }],
    ['big 칸 모양', { changes: [change({ edits: [{ path: '/TPL/main', big: 'yes' as unknown as true }] })] }],
    ['칸 고침 모르는 열쇠', { changes: [change({ edits: [{ path: '/TPL/main', value: 1 } as unknown as Change['edits'][number]] })] }],
    ['마지막으로 잰 것 모양', { last_eval: { at: '2026-12-01' } }],
    ['처음 만든 기록 모양', { last_eval: { ...EVAL, first: { at: '2026-12-01' } } }],
    ['달 열쇠 모양', { months: { '2026-1': { v: 1, e: 0 } } }],
    ['달 14개', { months: Object.fromEntries(many(14, (i) => [`${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`, { v: 1, e: 0 }] as const)) }],
    ['바이트 합 900,000 넘음', { changes: many(200, (i) => change({ id: `c${hex(i)}`, edits: [{ path: '/TPL/main', before: 'x'.repeat(3990), after: 'y'.repeat(3990) }] })) }],
    ['updated_at 없음', { updated_at: null }],
  ] as [string, Rec][])('AC-10708.1: %s이면 checkMemoAuto는 null, readMemoAuto는 broken', async (_name, patch) => {
    expect(checkMemoAuto(dbRow(patch))).toBeNull()
    expect(await readMemoAuto(fakeDb({ auto: dbRow(patch) }).sb)).toBe('broken')
  })

  it('AC-10708.1: 칸 고침 값은 자유 JSON이라 1,000자 틀 · 학습 줄 객체 · 바코드 · 전화 모양 값도 지난다(값 하나 4,000바이트까지)', () => {
    const edits = [
      { path: '/TPL/main', before: MAIN, after: '가'.repeat(1000) },
      { path: '/learned/@l0000000a', after: learnRule() },
      { path: '/CODEMAP/X1234/standardCode', after: '8806123456789' },
      { path: '/TPL/byProc/IA', before: `문의 ${PHONE}`, after: { anything: ['goes', 1, null] } },
      { path: '/TPL/byProc/MBB', big: true as const },
    ]
    const state = checkMemoAuto(dbRow({ changes: [change({ edits, fixed: true })], last_eval: null }))
    expect(state?.changes[0].edits).toEqual(edits)
    expect(state?.lastEval).toBeNull()
  })

  it('AC-10708.1: 지난 줄은 받은 객체와 다른 새 객체다', () => {
    const row = dbRow()
    const state = checkMemoAuto(row)
    expect(state).not.toBeNull()
    ;(state?.changes[0].edits as unknown[]).push('x')
    expect((row.changes as Change[])[0].edits).toHaveLength(1)
  })
})

describe('AC-10708.1 readFirstEntered: 넣기를 시작한 날', () => {
  it('AC-10708.1: claim_day_counts에서 entered > 0인 가장 이른 visit_date', async () => {
    const days = [
      { visit_date: '2026-03-05', entered: 0 },
      { visit_date: '2026-03-07', entered: 2 },
      { visit_date: '2026-03-06', entered: 1 },
    ]
    const { sb, sent } = fakeDb({ days })
    expect(await readFirstEntered(sb)).toBe('2026-03-06')
    expect(sent).toEqual([{ table: 'claim_day_counts', op: 'select', columns: 'visit_date', filters: [['gt', 'entered', 0]], order: ['visit_date', true], limit: 1 }])
  })

  it('AC-10708.1: 넣은 날이 없으면 null, 읽기 실패는 E-MEMO-AUTO-FAILED', async () => {
    expect(await readFirstEntered(fakeDb({ days: [{ visit_date: '2026-03-05', entered: 0 }] }).sb)).toBeNull()
    expectAutoFailed(await failure(readFirstEntered(fakeDb({}, () => 'throw').sb)))
  })
})

// ── 쓰기 거르기 ─────────────

describe('AC-10708.8 쓰기 거르기는 읽기 검사와 같은 범위', () => {
  it('AC-10708.8: 사람 적기가 남긴 (가) 1,000자 틀 (나) 학습 줄 객체 (다) 바코드 든 CODEMAP 줄은 쓰기 거르기와 읽기 검사를 지나 줄이 깨지지 않는다', async () => {
    const after: Phrases = {
      ...BASE,
      TPL: { ...BASE.TPL, main: '가'.repeat(1000) },
      CODEMAP: { ...BASE.CODEMAP, X1234: { n: '가짜약', k: 'drug', rg: null, standardCode: '8806123456789' } },
      learned: [learnRule()],
    }
    const { sb, db } = fakeDb()
    await noteHandSave(sb, BASE, after, 'settings')
    const state = await readMemoAuto(sb)
    expect(state).not.toBe('broken')
    if (state === null || state === 'broken') throw new Error('줄이 없다')
    for (const path of ['/TPL/main', '/learned/@l0000000a', '/CODEMAP/X1234/standardCode']) expect(state.origin[path]).toEqual({ who: 'hand' })
    const paths = state.changes.flatMap((row) => row.edits.map((edit) => edit.path))
    expect(paths).toEqual(expect.arrayContaining(['/TPL/main', '/learned/@l0000000a', '/CODEMAP/X1234/standardCode']))
    const main = state.changes.find((row) => row.edits[0].path === '/TPL/main')
    expect(main?.edits[0].after).toBe('가'.repeat(1000))
    expect(main?.after).toBe('가'.repeat(300))
    expect(state.changes.find((row) => row.edits[0].path === '/CODEMAP/X1234/standardCode')?.edits[0].after).toBe('8806123456789')
    expect(checkMemoAuto(db.auto)).not.toBeNull()
  })

  it('AC-10708.8: (라) 보이는 글에 전화 모양이 든 바뀜은 빠지고 칸 주인만 남는다', async () => {
    const { sb, db } = fakeDb()
    await noteHandSave(sb, BASE, { ...BASE, TPL: { ...BASE.TPL, main: `문의 ${PHONE} {시술}` } }, 'settings')
    expect(db.auto).not.toBeNull()
    expect(JSON.stringify(db.auto)).not.toContain(PHONE)
    expect(db.auto?.changes).toEqual([])
    expect(db.auto?.origin).toEqual({ '/TPL/main': { who: 'hand' } })
    expect(checkMemoAuto(db.auto)).not.toBeNull()
  })

  it('AC-10708.8: 칸 고침 값이 4,000바이트를 넘으면 { path, big: true }와 fixed로 둔다', async () => {
    const { sb, db } = fakeDb()
    await noteHandSave(sb, BASE, { ...BASE, TPL: { ...BASE.TPL, main: 'x'.repeat(5000) } }, 'settings')
    const rows = db.auto?.changes as Change[]
    expect(rows).toHaveLength(1)
    expect(rows[0].edits).toEqual([{ path: '/TPL/main', big: true }])
    expect(rows[0].fixed).toBe(true)
    expect(checkMemoAuto(db.auto)).not.toBeNull()
  })

  it('AC-10708.8: 다듬기 저장도 같은 거르기 — 개인정보 모양 물음 · 경고는 빠지고 큰 물음 값은 big', async () => {
    const result: TuneResult = {
      pending: [change({ id: 'c0000000b', what: `전화 ${PHONE}` }), change({ id: 'c0000000c', edits: [{ path: '/TPL/main', before: MAIN, after: 'z'.repeat(4500) }] })],
      asks: [ask({ id: 'q0000000b', key: 'split:/TPL/a', what: 'x@y.kr' }), ask({ id: 'q0000000c', key: 'split:/TPL/b', b: { text: '큰 값', n: 2, edits: [{ path: '/TPL/main', after: 'w'.repeat(4500) }] } })],
      eval: { at: TODAY, from: '2026-11-01', to: '2026-11-30', visits: 10, same: 5 },
      months: {},
      warns: [WARN, { ...WARN, ruleId: 'LA-21', need: PHONE }],
    }
    const { sb, db } = fakeDb()
    expect(await saveTune(sb, result)).not.toBe('failed')
    expect(JSON.stringify(db.auto)).not.toContain(PHONE)
    expect(JSON.stringify(db.auto)).not.toContain('x@y.kr')
    expect((db.auto?.pending as Change[]).map((row) => [row.id, row.edits, row.fixed])).toEqual([['c0000000c', [{ path: '/TPL/main', big: true }], true]])
    expect((db.auto?.asks as Ask[]).map((row) => [row.id, row.b.edits])).toEqual([['q0000000c', [{ path: '/TPL/main', big: true }]]])
    expect((db.auto?.last_eval as LastEval).warns).toEqual([WARN])
    expect(checkMemoAuto(db.auto)).not.toBeNull()
  })
})

// ── 깨진 줄 다시 쓰기 ─────────────

describe('AC-10708.9 resetMemoAuto: 깨진 줄을 빈 바른 모양으로', () => {
  const RESET = { at: TODAY, who: 'auto', kind: 'reset', label: '기록', what: '기록을 새로 시작함', before: '', after: '', edits: [], fixed: true, seen: true }

  it('AC-10708.9: auto_on · 검사를 지나는 last_eval · months는 그대로, 나머지는 비우고 reset 시스템 줄 하나를 남겨 CAS로 쓴다', async () => {
    const broken = dbRow({ auto_on: false, changes: [{ bad: 1 }], origin: { nope: 1 } })
    const { sb, sent, db } = fakeDb({ auto: broken })
    expect(await readMemoAuto(sb)).toBe('broken')
    const state = await resetMemoAuto(sb, TODAY)
    expect(state).toEqual({
      on: false,
      origin: {},
      changes: [{ id: expect.stringMatching(/^c[0-9a-f]{8}$/), ...RESET }],
      blocked: [],
      pending: [],
      asks: [],
      lastEval: EVAL,
      months: { '2026-11': { v: 236, e: 173 } },
      updatedAt: db.auto?.updated_at,
    })
    const [write] = writesOf(sent)
    expect(write).toMatchObject({ table: 'claim_memo_auto', op: 'update', filters: [['eq', 'hospital_id', HID], ['eq', 'updated_at', AT0]] })
    expect(Object.keys(write.body as object).sort()).toEqual(['asks', 'auto_on', 'blocked', 'changes', 'last_eval', 'months', 'origin', 'pending'])
    expect(await readMemoAuto(sb)).toEqual(state)
  })

  it('AC-10708.9: 깨진 last_eval · months는 비우고 참거짓이 아닌 auto_on은 켬', async () => {
    const { sb } = fakeDb({ auto: dbRow({ auto_on: 'x', last_eval: { at: 'bad' }, months: { bad: 1 } }) })
    const state = await resetMemoAuto(sb, TODAY)
    expect([state.on, state.lastEval, state.months]).toEqual([true, null, {}])
  })

  it('AC-10708.9: 관리자가 보는 중이면 다시 쓰지 않고 E-MEMO-AUTO-FAILED', async () => {
    viewing()
    const { sb, sent, rpcs } = fakeDb({ auto: dbRow({ changes: [{ bad: 1 }] }) })
    expectAutoFailed(await failure(resetMemoAuto(sb, TODAY)))
    expect(writesOf(sent)).toEqual([])
    expect(rpcs).toEqual([])
  })

  it('AC-10708.9: 쓰기가 두 번 다 0줄이면 E-MEMO-AUTO-FAILED', async () => {
    const { sb } = fakeDb({ auto: dbRow({ changes: [{ bad: 1 }] }) }, (call, db) => {
      if (call.op === 'update' && db.auto) db.auto.updated_at = `${String(db.auto.updated_at)}+`
    })
    expectAutoFailed(await failure(resetMemoAuto(sb, TODAY)))
  })
})

// ── 처음 만든 것 · 넣기 · 다듬기 저장 ─────────────

describe('AC-10708.2 saveFirstBuild', () => {
  const made = (): BuildResult => ({
    kind: 'made',
    phrases: MADE,
    changes: [change({ id: 'c0000000f', at: TODAY, edits: [MAIN_EDIT] })],
    origin: { '/TPL/main': { who: 'auto', v: valueHash(NEW_MAIN) } },
    memos: 120,
    visits: 50,
    before: 10,
    after: 30,
  })

  it('AC-10708.2: 병원 문구 updated_at이 읽은 때와 같을 때만 phrases를 쓰고, 그다음 바뀜 기록 · 칸 주인 · last_eval.first를 쓴다', async () => {
    expect(validatePhrases(MADE).ok).toBe(true)
    const { sb, sent, db } = fakeDb({ settings: settingsRow() })
    const saved = await saveFirstBuild(sb, { readAt: PT0, result: made(), state: null, today: TODAY })
    expect(saved).not.toBe('failed')
    expect(saved).not.toBe('changed')
    expect(sent.map(({ table, op }) => `${table} ${op}`)).toEqual([
      'claim_hospital_settings select',
      'claim_hospital_settings update',
      'claim_memo_auto select',
      'claim_memo_auto insert',
    ])
    expect(sent[0].columns).toBe('hospital_id, phrases, updated_at')
    expect(sent[1]).toMatchObject({ body: { phrases: MADE }, filters: [['eq', 'hospital_id', HID], ['eq', 'updated_at', PT0]] })
    expect(Object.keys(sent[1].body as object)).toEqual(['phrases'])
    expect(db.settings?.phrases).toEqual(MADE)
    expect(db.auto?.changes).toEqual(made().kind === 'made' ? (made() as Extract<BuildResult, { kind: 'made' }>).changes : [])
    expect(db.auto?.origin).toEqual({ '/TPL/main': { who: 'auto', v: valueHash(NEW_MAIN) } })
    expect(db.auto?.last_eval).toEqual({ at: TODAY, from: TODAY, to: TODAY, visits: 0, same: 0, first: { at: TODAY, memos: 120, made: 1, visits: 50, before: 10, after: 30 }, warns: [] })
    if (typeof saved === 'string') throw new Error('저장 안 됨')
    expect(saved.phrases).toEqual(MADE)
    expect(saved.state.changes).toHaveLength(1)
  })

  it('AC-10708.2: 있던 줄 위에 쓰면 지난 기록은 남기고 few를 지운다', async () => {
    const { sb, db } = fakeDb({ settings: settingsRow(), auto: dbRow({ last_eval: { ...EVAL, few: 12 } }) })
    expect(typeof (await saveFirstBuild(sb, { readAt: PT0, result: made(), state: null, today: TODAY }))).toBe('object')
    expect((db.auto?.changes as Change[]).map((row) => row.id)).toEqual(['c0000000f', 'c0000000a'])
    expect(db.auto?.origin).toEqual({ ...(dbRow().origin as Rec), '/TPL/main': { who: 'auto', v: valueHash(NEW_MAIN) } })
    expect(db.auto?.last_eval).toEqual({ ...EVAL, first: { at: TODAY, memos: 120, made: 1, visits: 50, before: 10, after: 30 } })
  })

  it('AC-10708.2: 병원 문구 줄이 없고 읽은 때도 없으면(null) 새 줄로 넣는다', async () => {
    const { sb, sent } = fakeDb()
    expect(typeof (await saveFirstBuild(sb, { readAt: null, result: made(), state: null, today: TODAY }))).toBe('object')
    expect(sent[1]).toMatchObject({ table: 'claim_hospital_settings', op: 'insert', body: { phrases: MADE } })
  })

  it("AC-10708.2: updated_at이 읽은 때와 다르면 아무것도 쓰지 않고 'changed'", async () => {
    const { sb, sent } = fakeDb({ settings: settingsRow(BASE, '2026-12-05T00:00:00+00:00') })
    expect(await saveFirstBuild(sb, { readAt: PT0, result: made(), state: null, today: TODAY })).toBe('changed')
    expect(writesOf(sent)).toEqual([])
  })

  it("AC-10708.2: 읽은 뒤 다른 PC가 먼저 고쳐 CAS가 0줄이면 'changed'(기록 줄도 쓰지 않음)", async () => {
    const { sb, sent } = fakeDb({ settings: settingsRow() }, (call, db) => {
      if (call.op === 'update' && call.table === 'claim_hospital_settings' && db.settings) db.settings.updated_at = 'other'
    })
    expect(await saveFirstBuild(sb, { readAt: PT0, result: made(), state: null, today: TODAY })).toBe('changed')
    expect(sent.filter((call) => call.table === 'claim_memo_auto')).toEqual([])
  })

  it("AC-10708.2: 설정이 병원 문구 검사를 못 지나면 쓰지 않고 'failed', 기록 줄 쓰기 실패도 'failed'", async () => {
    const bad = { ...(made() as Extract<BuildResult, { kind: 'made' }>), phrases: { TPL: 'bad' } as unknown as Phrases }
    const one = fakeDb({ settings: settingsRow() })
    expect(await saveFirstBuild(one.sb, { readAt: PT0, result: bad, state: null, today: TODAY })).toBe('failed')
    expect(writesOf(one.sent)).toEqual([])
    const two = fakeDb({ settings: settingsRow() }, (call) => (call.table === 'claim_memo_auto' && call.op === 'insert' ? { error: { code: '42501', message: SECRET } } : undefined))
    expect(await saveFirstBuild(two.sb, { readAt: PT0, result: made(), state: null, today: TODAY })).toBe('failed')
  })

  it('AC-10708.2: few면 병원 문구는 읽지도 쓰지도 않고 last_eval.few만(first 그대로)', async () => {
    const first = { at: '2026-11-01', memos: 40, made: 3, visits: 20, before: 5, after: 9 }
    const { sb, sent, db } = fakeDb({ auto: dbRow({ last_eval: { ...EVAL, first } }) })
    expect(typeof (await saveFirstBuild(sb, { readAt: PT0, result: { kind: 'few', memos: 12 }, state: null, today: TODAY }))).toBe('object')
    expect(sent.filter((call) => call.table === 'claim_hospital_settings')).toEqual([])
    expect(db.auto?.last_eval).toEqual({ ...EVAL, first, few: 12 })
    expect(db.auto?.changes).toEqual(dbRow().changes)
  })

  it('AC-10708.2: few인데 last_eval이 없으면 숫자 0 · 기간 두 끝 오늘로 새로 만든다', async () => {
    const { sb, db } = fakeDb()
    await saveFirstBuild(sb, { readAt: null, result: { kind: 'few', memos: 7 }, state: null, today: TODAY })
    expect(db.auto?.last_eval).toEqual({ at: TODAY, from: TODAY, to: TODAY, visits: 0, same: 0, first: null, few: 7, warns: [] })
  })

  it('AC-10708.2: none이면 first(made 0)만 고치고 few를 지운다', async () => {
    const { sb, sent, db } = fakeDb({ auto: dbRow({ last_eval: { ...EVAL, few: 12 } }) })
    await saveFirstBuild(sb, { readAt: PT0, result: { kind: 'none', memos: 80, visits: 40, before: 12 }, state: null, today: TODAY })
    expect(sent.filter((call) => call.table === 'claim_hospital_settings')).toEqual([])
    expect(db.auto?.last_eval).toEqual({ ...EVAL, first: { at: TODAY, memos: 80, made: 0, visits: 40, before: 12, after: 12 } })
  })
})

describe('AC-10708.3 applyPendingNow', () => {
  const pend = () => change({ id: 'c0000000d', at: '2026-12-02', group: undefined, edits: [MAIN_EDIT] })
  const autoWith = (patch: Rec = {}) => dbRow({ origin: {}, changes: [], blocked: [], asks: [], pending: [pend()], ...patch })

  it('AC-10708.3: 다시 읽어 applyPending → updated_at이 같을 때만 phrases를 쓰고, 줄(바뀜 기록 · 칸 주인 · 빈 pending)을 쓴다', async () => {
    const { sb, sent, db } = fakeDb({ settings: settingsRow(), auto: autoWith() })
    const result = await applyPendingNow(sb, TODAY)
    if (result === 'failed') throw new Error('실패')
    expect(result.phrases).toEqual(MADE)
    expect(result.applied).toEqual([{ ...pend(), at: TODAY, who: 'auto' }])
    expect(sent.map(({ table, op }) => `${table} ${op}`)).toEqual(['claim_hospital_settings select', 'claim_memo_auto select', 'claim_hospital_settings update', 'claim_memo_auto update'])
    expect(sent[2].filters).toEqual([['eq', 'hospital_id', HID], ['eq', 'updated_at', PT0]])
    expect(sent[3].filters).toEqual([['eq', 'hospital_id', HID], ['eq', 'updated_at', AT0]])
    expect(db.settings?.phrases).toEqual(MADE)
    expect(db.auto?.pending).toEqual([])
    expect(db.auto?.changes).toEqual([{ ...pend(), at: TODAY, who: 'auto' }])
    expect(db.auto?.origin).toEqual({ '/TPL/main': { who: 'auto', v: valueHash(NEW_MAIN) } })
  })

  it('AC-10708.3: 병원 문구 updated_at이 그 사이 바뀌면 한 번만 다시 읽어 다시 한다', async () => {
    let first = true
    const { sb, sent, db } = fakeDb({ settings: settingsRow(), auto: autoWith() }, (call, data) => {
      if (first && call.op === 'update' && call.table === 'claim_hospital_settings' && data.settings) {
        first = false
        data.settings.updated_at = '2026-12-09T00:00:00+00:00'
      }
    })
    expect(await applyPendingNow(sb, TODAY)).not.toBe('failed')
    expect(sent.map(({ table, op }) => `${table} ${op}`)).toEqual([
      'claim_hospital_settings select',
      'claim_memo_auto select',
      'claim_hospital_settings update',
      'claim_hospital_settings select',
      'claim_memo_auto select',
      'claim_hospital_settings update',
      'claim_memo_auto update',
    ])
    expect(db.settings?.phrases).toEqual(MADE)
  })

  it("AC-10708.3: 두 번 다 바뀌었으면 'failed'이고 병원 문구 · pending 그대로", async () => {
    const { sb, db } = fakeDb({ settings: settingsRow(), auto: autoWith() }, (call, data) => {
      if (call.op === 'update' && call.table === 'claim_hospital_settings' && data.settings) data.settings.updated_at = `${String(data.settings.updated_at)}+`
    })
    expect(await applyPendingNow(sb, TODAY)).toBe('failed')
    expect(db.settings?.phrases).toEqual(BASE)
    expect(db.auto?.pending).toEqual([pend()])
  })

  it('AC-10708.3: 넣을 수 없는 바뀜(막은 열쇠)만이면 병원 문구는 쓰지 않고 pending만 비운다', async () => {
    const { sb, sent, db } = fakeDb({ settings: settingsRow(), auto: autoWith({ blocked: [blockKey(MAIN_EDIT)] }) })
    expect(await applyPendingNow(sb, TODAY)).toEqual({ phrases: BASE, applied: [] })
    expect(writesOf(sent).map(({ table }) => table)).toEqual(['claim_memo_auto'])
    expect(db.auto?.pending).toEqual([])
  })

  it("AC-10708.3: pending이 없으면 쓰지 않는다 · 읽기 실패는 'failed'", async () => {
    const { sb, sent } = fakeDb({ settings: settingsRow(), auto: autoWith({ pending: [] }) })
    expect(await applyPendingNow(sb, TODAY)).toEqual({ phrases: BASE, applied: [] })
    expect(writesOf(sent)).toEqual([])
    expect(await applyPendingNow(fakeDb({}, () => 'throw').sb, TODAY)).toBe('failed')
  })
})

describe('AC-10708.4 saveTune', () => {
  const first = { at: '2026-11-01', memos: 40, made: 3, visits: 20, before: 5, after: 9 }
  const askOpen = ask({ id: 'q00000001', key: 'split:/TPL/k1' })
  const askDone = ask({ id: 'q00000002', key: 'split:/TPL/k2', answer: 'a', answered: TODAY })
  const blockedEdit = { path: '/TPL/k3', before: 'a', after: 'b' }
  const row = () =>
    dbRow({
      asks: [askOpen, askDone],
      blocked: [blockKey(blockedEdit)],
      pending: [change({ id: 'c00000001' })],
      last_eval: { ...EVAL, first, few: 3 },
      months: { '2026-10': { v: 1, e: 1 }, '2026-11': { v: 2, e: 2 } },
    })
  const fresh = ask({ id: 'q00000004', key: 'split:/TPL/k4' })
  const result = (): TuneResult => ({
    pending: [change({ id: 'c00000009', group: undefined })],
    asks: [
      ask({ id: 'q00000011', key: 'split:/TPL/k1', a: { ...askOpen.a, n: 30 }, b: { ...askOpen.b, n: 20 }, of: 50 }),
      ask({ id: 'q00000012', key: 'split:/TPL/k2' }),
      ask({ id: 'q00000013', key: 'split:/TPL/k3', b: { text: '막힘', n: 4, edits: [blockedEdit] } }),
      fresh,
    ],
    eval: { at: TODAY, from: '2026-11-05', to: '2026-12-04', visits: 300, same: 100 },
    months: { '2026-11': { v: 9, e: 3 }, '2026-12': { v: 4, e: 1 } },
    warns: [WARN],
  })

  it('AC-10708.4: 다시 읽어 pending 바꿈 · asks 합침 · last_eval 숫자만 바꿈(first · few 그대로) · months는 결과의 달만 덮고 phrases는 쓰지 않는다', async () => {
    const { sb, sent, db } = fakeDb({ auto: row() })
    const saved = await saveTune(sb, result())
    expect(saved).not.toBe('failed')
    expect(sent.filter((call) => call.table !== 'claim_memo_auto')).toEqual([])
    expect(sent.map(({ op }) => op)).toEqual(['select', 'update'])
    expect(db.auto?.pending).toEqual([change({ id: 'c00000009', group: undefined })])
    expect(db.auto?.asks).toEqual([{ ...askOpen, a: { ...askOpen.a, n: 30 }, b: { ...askOpen.b, n: 20 }, of: 50 }, fresh, askDone])
    expect(db.auto?.last_eval).toEqual({ at: TODAY, from: '2026-11-05', to: '2026-12-04', visits: 300, same: 100, first, few: 3, warns: [WARN] })
    expect(db.auto?.months).toEqual({ '2026-10': { v: 1, e: 1 }, '2026-11': { v: 9, e: 3 }, '2026-12': { v: 4, e: 1 } })
    expect(db.auto?.changes).toEqual(dbRow().changes)
  })

  it("AC-10708.4: 줄이 없으면 새 줄로 넣고(first null), 쓰기 실패는 'failed'", async () => {
    const { sb, sent, db } = fakeDb()
    await saveTune(sb, { ...result(), asks: [] })
    expect(sent.map(({ op }) => op)).toEqual(['select', 'insert'])
    expect(db.auto?.last_eval).toEqual({ at: TODAY, from: '2026-11-05', to: '2026-12-04', visits: 300, same: 100, first: null, warns: [WARN] })
    expect(await saveTune(fakeDb({ auto: row() }, (call) => (call.op === 'update' ? 'throw' : undefined)).sb, result())).toBe('failed')
  })
})

// ── 화면 단추 ─────────────

describe('AC-10708.5 revertMemoAuto · answerMemoAsk · setMemoAutoOn · markMemoAutoSeen', () => {
  const applied = () => change({ id: 'c0000000e', at: '2026-12-03', edits: [MAIN_EDIT] })
  const state = (patch: Rec = {}) => dbRow({ changes: [applied(), change()], origin: { '/TPL/main': { who: 'auto', v: valueHash(NEW_MAIN) } }, blocked: [], ...patch })

  it('AC-10708.5: 되돌리기 — 병원 문구 · 줄을 다시 읽어 revertChange로 고친 뒤 phrases(CAS)와 줄을 바로 쓴다', async () => {
    const { sb, sent, db } = fakeDb({ settings: settingsRow(MADE), auto: state() })
    const result = await revertMemoAuto(sb, 'c0000000e')
    if (typeof result === 'string') throw new Error(result)
    expect(result.phrases).toEqual(BASE)
    expect(db.settings?.phrases).toEqual(BASE)
    expect(sent.map(({ table, op }) => `${table} ${op}`)).toEqual(['claim_hospital_settings select', 'claim_memo_auto select', 'claim_hospital_settings update', 'claim_memo_auto update'])
    const rows = db.auto?.changes as Change[]
    expect(rows[0]).toEqual({ ...applied(), undone: todayInKorea() })
    expect(db.auto?.blocked).toEqual([blockKey(MAIN_EDIT)])
    expect(db.auto?.origin).toEqual({})
    expect(result.state.changes[0].undone).toBe(todayInKorea())
  })

  it("AC-10708.5: 'changed' · 'done' · 'fixed'는 아무것도 쓰지 않는다", async () => {
    const changed = fakeDb({ settings: settingsRow({ ...BASE, TPL: { ...BASE.TPL, main: '사람이 또 고침 {시술}' } }), auto: state() })
    expect(await revertMemoAuto(changed.sb, 'c0000000e')).toBe('changed')
    expect(writesOf(changed.sent)).toEqual([])
    const done = fakeDb({ settings: settingsRow(MADE), auto: state({ changes: [{ ...applied(), undone: '2026-12-04' }] }) })
    expect(await revertMemoAuto(done.sb, 'c0000000e')).toBe('done')
    expect(writesOf(done.sent)).toEqual([])
    const fixed = fakeDb({ settings: settingsRow(MADE), auto: state({ changes: [{ ...applied(), fixed: true }] }) })
    expect(await revertMemoAuto(fixed.sb, 'c0000000e')).toBe('fixed')
    expect(writesOf(fixed.sent)).toEqual([])
  })

  it("AC-10708.5: 관리자가 보는 중이면 같은 계산 뒤 rpc('admin_save_memo_auto', { p_phrases, p_auto }) 한 번으로 쓴다(표에 바로 쓰지 않음)", async () => {
    viewing()
    const { sb, sent, rpcs } = fakeDb({ settings: settingsRow(MADE), auto: state() })
    const result = await revertMemoAuto(sb, 'c0000000e')
    expect(typeof result).toBe('object')
    expect(writesOf(sent)).toEqual([])
    expect(rpcs).toHaveLength(1)
    const [{ fn, args }] = rpcs
    expect(fn).toBe('admin_save_memo_auto')
    const { p_phrases, p_auto } = args as { p_phrases: Phrases; p_auto: Rec }
    expect(p_phrases).toEqual(BASE)
    expect(Object.keys(p_auto).sort()).toEqual(['blocked', 'changes', 'origin'])
    expect(p_auto.blocked).toEqual([blockKey(MAIN_EDIT)])
    expect((p_auto.changes as Change[])[0].undone).toBe(todayInKorea())
  })

  const choice = () =>
    ask({ id: 'q0000000f', key: 'split:/TPL/main', a: { text: '시행함', n: 6, edits: [MAIN_EDIT] }, b: { text: '시행', n: 3, edits: [{ path: '/TPL/main', before: MAIN, after: `${MAIN} 시행` }] } })

  it('AC-10708.5: 물음 답 — answerAsk로 고친 뒤 phrases와 줄(물음 · 막은 열쇠 · 칸 주인 · 사람 바뀜)을 쓴다', async () => {
    const { sb, db } = fakeDb({ settings: settingsRow(), auto: dbRow({ asks: [choice()], blocked: [], origin: {} }) })
    const result = await answerMemoAsk(sb, 'q0000000f', 'a')
    if (typeof result === 'string') throw new Error(result)
    expect(db.settings?.phrases).toEqual(MADE)
    expect((db.auto?.asks as Ask[])[0]).toMatchObject({ answer: 'a', answered: todayInKorea() })
    expect(db.auto?.origin).toEqual({ '/TPL/main': { who: 'hand' } })
    expect(db.auto?.blocked).toEqual([blockKey({ path: '/TPL/main', before: MAIN, after: `${MAIN} 시행` })])
    expect((db.auto?.changes as Change[])[0]).toMatchObject({ who: 'hand', via: 'ask' })
    expect(await answerMemoAsk(sb, 'q0000000f', 'b')).toBe('done')
  })

  it('AC-10708.5: 보는 중 물음 답은 p_auto 열쇠가 origin · changes · blocked · asks', async () => {
    viewing()
    const { sb, sent, rpcs } = fakeDb({ settings: settingsRow(), auto: dbRow({ asks: [choice()], blocked: [], origin: {} }) })
    await answerMemoAsk(sb, 'q0000000f', 'b')
    expect(writesOf(sent)).toEqual([])
    const { p_phrases, p_auto } = rpcs[0].args as { p_phrases: Phrases; p_auto: Rec }
    expect(p_phrases.TPL.main).toBe(`${MAIN} 시행`)
    expect(Object.keys(p_auto).sort()).toEqual(['asks', 'blocked', 'changes', 'origin'])
  })

  it('AC-10708.5: 끄기는 pending을 비우고, 켜기는 pending 그대로 · 줄이 없으면 새 줄', async () => {
    const off = fakeDb({ settings: settingsRow(), auto: dbRow({ pending: [change({ id: 'c00000077' })] }) })
    const result = await setMemoAutoOn(off.sb, false)
    if (typeof result === 'string') throw new Error(result)
    expect([off.db.auto?.auto_on, off.db.auto?.pending]).toEqual([false, []])
    expect(result.state.on).toBe(false)
    expect(result.phrases).toEqual(BASE)
    expect(off.sent.filter((call) => call.table === 'claim_hospital_settings' && call.op !== 'select')).toEqual([])
    const on = fakeDb({ auto: dbRow({ auto_on: false, pending: [change({ id: 'c00000077' })] }) })
    await setMemoAutoOn(on.sb, true)
    expect([on.db.auto?.auto_on, (on.db.auto?.pending as Change[]).length]).toEqual([true, 1])
    const none = fakeDb()
    await setMemoAutoOn(none.sb, false)
    expect(none.sent.map(({ table, op }) => `${table} ${op}`)).toContain('claim_memo_auto insert')
    expect(none.db.auto?.auto_on).toBe(false)
  })

  it('AC-10708.5: 보는 중 끄기는 rpc 하나(p_phrases null · p_auto { auto_on: false, pending: [] })', async () => {
    viewing()
    const { sb, sent, rpcs } = fakeDb({ auto: dbRow({ pending: [change({ id: 'c00000077' })] }) })
    await setMemoAutoOn(sb, false)
    expect(writesOf(sent)).toEqual([])
    expect(rpcs).toEqual([{ fn: 'admin_save_memo_auto', args: { p_phrases: null, p_auto: { auto_on: false, pending: [] } } }])
  })

  it('AC-10708.5: 본 것 적기는 그 바뀜에 seen, 보는 중이면 아무것도 하지 않는다', async () => {
    const own = fakeDb({ auto: dbRow({ changes: [change(), change({ id: 'c0000000b' })] }) })
    await markMemoAutoSeen(own.sb, ['c0000000a'])
    expect((own.db.auto?.changes as Change[]).map((row) => row.seen)).toEqual([true, undefined])
    viewing()
    const view = fakeDb({ auto: dbRow() })
    await markMemoAutoSeen(view.sb, ['c0000000a'])
    expect(view.sent.filter((call) => call.op !== 'select')).toEqual([])
    expect(view.rpcs).toEqual([])
  })

  it('AC-10708.5: 줄 CAS가 0줄이면 다시 읽어 같은 고침을 그 위에 한 번 더(그 사이 다른 PC 바뀜은 남는다), 또 0줄이면 E-MEMO-AUTO-FAILED', async () => {
    let once = true
    const other = change({ id: 'c000000aa', at: '2026-12-04' })
    const ok = fakeDb({ auto: dbRow({ changes: [change(), change({ id: 'c0000000b' })] }) }, (call, db) => {
      if (once && call.op === 'update' && db.auto) {
        once = false
        db.auto.changes = [other, ...(db.auto.changes as Change[])]
        db.auto.updated_at = '2026-12-09T00:00:00+00:00'
      }
    })
    await markMemoAutoSeen(ok.sb, ['c0000000b'])
    expect(ok.sent.map(({ op }) => op)).toEqual(['select', 'select', 'update', 'select', 'update'])
    expect((ok.db.auto?.changes as Change[]).map((row) => [row.id, row.seen])).toEqual([
      ['c000000aa', undefined],
      ['c0000000a', undefined],
      ['c0000000b', true],
    ])
    const bad = fakeDb({ auto: dbRow({ changes: [change(), change({ id: 'c0000000b' })] }) }, (call, db) => {
      if (call.op === 'update' && db.auto) db.auto.updated_at = `${String(db.auto.updated_at)}+`
    })
    expectAutoFailed(await failure(markMemoAutoSeen(bad.sb, ['c0000000b'])))
  })

  it('AC-10708.5: 줄이 없어 넣다가 23505면 다시 읽어 한 번 더', async () => {
    let once = true
    const { sb, sent, db } = fakeDb({}, (call, data) => {
      if (once && call.op === 'insert') {
        once = false
        data.auto = dbRow({ pending: [change({ id: 'c00000077' })] })
      }
    })
    await setMemoAutoOn(sb, false)
    expect(sent.map(({ table, op }) => `${table} ${op}`).filter((line) => line.startsWith('claim_memo_auto'))).toEqual([
      'claim_memo_auto select',
      'claim_memo_auto insert',
      'claim_memo_auto select',
      'claim_memo_auto update',
    ])
    expect([db.auto?.auto_on, db.auto?.pending, (db.auto?.changes as Change[]).length]).toEqual([false, [], 1])
  })

  it.each([
    ['읽기 오류', (call: Sent) => (call.op === 'select' ? ({ error: { message: SECRET } } as Forced) : undefined)],
    ['네트워크 실패', () => 'throw' as Forced],
    ['쓰기 오류', (call: Sent) => (call.op === 'update' ? ({ error: { code: '42501', message: SECRET } } as Forced) : undefined)],
  ])('AC-10708.5: %s는 MemoAutoError(E-MEMO-AUTO-FAILED)', async (_name, hook) => {
    expectAutoFailed(await failure(revertMemoAuto(fakeDb({ settings: settingsRow(MADE), auto: state() }, hook).sb, 'c0000000e')))
    expectAutoFailed(await failure(setMemoAutoOn(fakeDb({ settings: settingsRow(), auto: state() }, hook).sb, false)))
  })

  it('AC-10708.5: 보는 중 rpc 실패 · 깨진 줄도 MemoAutoError', async () => {
    viewing()
    const failing = fakeDb({ settings: settingsRow(MADE), auto: state() }, undefined, () => ({ error: { code: '42501', message: SECRET } }))
    expectAutoFailed(await failure(revertMemoAuto(failing.sb, 'c0000000e')))
    vi.unstubAllGlobals()
    expectAutoFailed(await failure(answerMemoAsk(fakeDb({ settings: settingsRow(), auto: dbRow({ changes: [{ bad: 1 }] }) }).sb, 'q0000000a', 'a')))
  })
})

// ── 사람이 정한 칸 적기 ─────────────

describe('AC-10708.6 noteHandSave', () => {
  const after = (): Phrases => ({ ...BASE, TPL: { ...BASE.TPL, main: NEW_MAIN } })

  it('AC-10708.6: 자기 의원은 줄을 다시 읽어 noteHand(칸 주인 hand · via 바뀜)를 CAS로 쓴다', async () => {
    const { sb, sent, db } = fakeDb({ auto: dbRow() })
    await noteHandSave(sb, BASE, after(), 'learn')
    expect(sent.map(({ op }) => op)).toEqual(['select', 'update'])
    expect(sent[1].filters).toEqual([['eq', 'hospital_id', HID], ['eq', 'updated_at', AT0]])
    expect((db.auto?.origin as Rec)['/TPL/main']).toEqual({ who: 'hand' })
    expect((db.auto?.changes as Change[])[0]).toMatchObject({ who: 'hand', via: 'learn', edits: [MAIN_EDIT] })
  })

  it('AC-10708.6: 바뀐 칸이 없으면 쓰지 않는다', async () => {
    const { sb, sent } = fakeDb({ auto: dbRow() })
    await noteHandSave(sb, BASE, structuredClone(BASE), 'settings')
    expect(writesOf(sent)).toEqual([])
  })

  it.each([
    ['읽기 실패', () => 'throw' as Forced],
    ['쓰기 오류', (call: Sent) => (call.op === 'update' ? ({ error: { message: SECRET } } as Forced) : undefined)],
  ])('AC-10708.6: %s는 삼킨다(던지지 않음)', async (_name, hook) => {
    await expect(noteHandSave(fakeDb({ auto: dbRow() }, hook).sb, BASE, after(), 'settings')).resolves.toBeUndefined()
  })

  it('AC-10708.6: 깨진 줄이면 쓰지 않고 삼킨다', async () => {
    const { sb, sent } = fakeDb({ auto: dbRow({ changes: [{ bad: 1 }] }) })
    await expect(noteHandSave(sb, BASE, after(), 'settings')).resolves.toBeUndefined()
    expect(writesOf(sent)).toEqual([])
  })

  it("AC-10708.6: 관리자가 보는 중이면 admin_save_memo_auto(null, { origin, changes })로 적는다", async () => {
    viewing()
    const { sb, sent, rpcs } = fakeDb({ auto: dbRow() })
    await noteHandSave(sb, BASE, after(), 'admin')
    expect(writesOf(sent)).toEqual([])
    expect(rpcs).toHaveLength(1)
    const { p_phrases, p_auto } = rpcs[0].args as { p_phrases: unknown; p_auto: Rec }
    expect(p_phrases).toBeNull()
    expect(Object.keys(p_auto).sort()).toEqual(['changes', 'origin'])
    expect((p_auto.changes as Change[])[0]).toMatchObject({ who: 'hand', via: 'admin' })
  })
})

// ── 관리자 목록 ─────────────

describe('AC-10708.7 readMemoAutoList', () => {
  const MONTH = todayInKorea().slice(0, 7)
  const listRow = (patch: Rec = {}): Rec => ({
    hospital_id: HID,
    auto_on: true,
    last_eval: EVAL,
    months: { [MONTH]: { v: 120, e: 40 }, '2020-01': { v: 1, e: 1 } },
    auto_month: 3,
    undone_month: 1,
    asks_open: 2,
    ...patch,
  })

  it("AC-10708.7: rpc('admin_memo_auto_list') 답을 병원 id → { on, lastEval, month, autoMonth, undoneMonth, asksOpen }으로 바꾼다(이번 달은 한국 날짜)", async () => {
    const other = '22222222-3333-4444-8555-666666666666'
    const rows = [listRow(), listRow({ hospital_id: other, auto_on: false, last_eval: null, months: {}, auto_month: 0, undone_month: 0, asks_open: 0 })]
    const { sb, rpcs, sent } = fakeDb({}, undefined)
    ;(sb as unknown as { rpc: (fn: string) => Promise<unknown> }).rpc = (fn: string) => {
      rpcs.push({ fn, args: undefined })
      return Promise.resolve({ data: rows, error: null })
    }
    const list = await readMemoAutoList(sb)
    expect(rpcs).toEqual([{ fn: 'admin_memo_auto_list', args: undefined }])
    expect(sent).toEqual([])
    expect([...list.entries()]).toEqual([
      [HID, { on: true, lastEval: EVAL, month: { v: 120, e: 40 }, autoMonth: 3, undoneMonth: 1, asksOpen: 2 }],
      [other, { on: false, lastEval: null, month: null, autoMonth: 0, undoneMonth: 0, asksOpen: 0 }],
    ])
  })

  it.each([
    ['병원 id 없음', { hospital_id: null }],
    ['auto_on 모양', { auto_on: 'yes' }],
    ['last_eval 모양', { last_eval: { at: 'x' } }],
    ['months 모양', { months: { bad: 1 } }],
    ['수 음수', { auto_month: -1 }],
    ['모르는 열쇠', { name: '병원 이름' }],
  ] as [string, Rec][])('AC-10708.7: 모양이 틀린 줄(%s)은 버린다', async (_name, patch) => {
    const { sb } = fakeDb()
    ;(sb as unknown as { rpc: () => Promise<unknown> }).rpc = () => Promise.resolve({ data: [listRow(patch)], error: null })
    expect((await readMemoAutoList(sb)).size).toBe(0)
  })

  it.each([
    ['DB가 오류로 답함(42501)', { error: { code: '42501', message: SECRET } }],
    ['네트워크 실패', 'throw'],
  ] as [string, Forced][])('AC-10708.7: 오류(%s)는 던진다', async (_name, forced) => {
    expectAutoFailed(await failure(readMemoAutoList(fakeDb({}, undefined, () => forced).sb)))
  })
})
