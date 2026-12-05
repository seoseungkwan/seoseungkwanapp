import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { DoctorGoal } from '@/types/statsBoard'
import {
  BoardTableError,
  loadAdCosts,
  loadDoctorGoals,
  loadGroupGoals,
  readPeerMedians,
  saveAdCost,
  saveDoctorGoal,
  saveGroupGoal,
  type PeerKey,
} from './boardTables'

// 통계 새 표 셋(광고비 · 원장님별 달 목표 · 묶음별 주 목표) 읽기·저장·지우기와 비슷한 병원 가운데값 읽기
// (spec stats-board REQ-10020 AC-10020.1·AC-10020.2 · REQ-10010 AC-10010.6, design.md §6, TASK-18).
// 시험은 실제 Supabase에 붙지 않는다. 숫자·원장님 이름·묶음 열쇠는 지어낸 값이다. 보내는 값은 정해 둔 칸뿐이고 hospital_id는 DB가 정한다

const SECRET = 'relation "public.stats_ad_costs" does not exist'
const MONTH = '2026-11'
const GRP = 't0123456789abcdef'
const GOAL: DoctorGoal = { month: MONTH, doctor: '원장 A', visits: 1200, newPatients: 60, revenue: 45_000_000 }

type Answer = { data?: unknown; error?: unknown; status?: number } | 'reject' | 'throw'

/** 부른 표·메서드·보낸 값·옵션을 차례로 적는다 */
function fakeSb(answer: Answer = {}) {
  const calls: unknown[][] = []
  const reply = () =>
    answer === 'reject' || answer === 'throw'
      ? Promise.reject(new Error(SECRET))
      : Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null, status: answer.status ?? 200 })
  const query = {
    eq(...args: unknown[]) {
      calls.push(['eq', ...args])
      return query
    },
    order(...args: unknown[]) {
      calls.push(['order', ...args])
      return query
    },
    then(ok: (value: unknown) => unknown, no: (reason: unknown) => unknown) {
      return reply().then(ok, no)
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
        delete(...args: unknown[]) {
          calls.push(['delete', ...args])
          return query
        },
      }
    },
    rpc(...args: unknown[]) {
      calls.push(['rpc', ...args])
      if (answer === 'throw') throw new Error(SECRET)
      return query
    },
  }
  return { sb: sb as unknown as SupabaseClient, calls }
}

/** 진짜 supabase-js가 보내는 요청을 그대로 잡는다. 인터넷으로 나가지 않는다 */
function realClient(status = 201, body: unknown = null) {
  const requests: { url: URL; method: string; body: string; prefer: string | null }[] = []
  const sb = createClient('https://fake-project.supabase.test', 'fake-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: async (input, init) => {
        requests.push({ url: new URL(String(input)), method: init?.method ?? 'GET', body: String(init?.body ?? ''), prefer: new Headers(init?.headers).get('Prefer') })
        return new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
      },
    },
  })
  return { sb, requests }
}

async function caught(work: Promise<unknown>): Promise<unknown> {
  return work.then(
    () => 'no error',
    (e: unknown) => e,
  )
}

/** 번호만 싣고 받은 오류 글·값은 옮기지 않았다 */
function expectBoardError(error: unknown, code: 'E-STATS-READ-FAILED' | 'E-STATS-SAVE-FAILED') {
  expect(error).toBeInstanceOf(BoardTableError)
  expect((error as BoardTableError).code).toBe(code)
  expect((error as Error).cause).toBeUndefined()
  expect(String((error as Error).message)).not.toContain('relation')
}

const FAILURES: [string, Answer][] = [
  ['표가 아직 없음(SQL 전, PGRST205)', { error: { code: 'PGRST205', message: SECRET }, status: 404 }],
  ['권한 없음(데스크 · 보는 중 쓰기)', { error: { code: '42501', message: SECRET }, status: 403 }],
  ['검사 제약에 걸림', { error: { code: '23514', message: SECRET }, status: 400 }],
  ['서버 오류', { error: { code: '500', message: SECRET }, status: 500 }],
  ['연결 끊김', 'reject'],
  ['클라이언트가 그 자리에서 던짐', 'throw'],
]

const BAD_MONTHS: [string, unknown][] = [
  ['13월', '2026-13'],
  ['한 자리 달', '2026-1'],
  ['날짜', '2026-11-01'],
  ['빈 글자', ''],
  ['수', 202611],
  ['null', null],
]

// ── 광고비 ──────────

describe('AC-10020.1 loadAdCosts: 달마다 광고비 읽기', () => {
  it('AC-10020.1: stats_ad_costs에서 달 · 금액 칸만 달 차례로 읽는다', async () => {
    const { sb, calls } = fakeSb({ data: [{ month: '2026-10', amount: 2_500_000 }, { month: MONTH, amount: 0 }] })
    await expect(loadAdCosts(sb)).resolves.toEqual([
      { month: '2026-10', amount: 2_500_000 },
      { month: MONTH, amount: 0 },
    ])
    expect(calls).toEqual([
      ['from', 'stats_ad_costs'],
      ['select', 'month, amount'],
      ['order', 'month', { ascending: true }],
    ])
  })

  it.each<[string, unknown]>([
    ['빈 목록', []],
    ['null', null],
  ])('AC-10020.1: 줄이 없으면(%s) 빈 목록이다', async (_name, data) => {
    await expect(loadAdCosts(fakeSb({ data }).sb)).resolves.toEqual([])
  })

  it.each(FAILURES)('AC-10020.1: %s면 읽기 실패(E-STATS-READ-FAILED)로 던지고 원래 오류 글을 싣지 않는다', async (_name, answer) => {
    expectBoardError(await caught(loadAdCosts(fakeSb(answer).sb)), 'E-STATS-READ-FAILED')
  })

  it.each<[string, unknown]>([
    ['음수', [{ month: MONTH, amount: -1 }]],
    ['소수', [{ month: MONTH, amount: 1.5 }]],
    ['글자 금액', [{ month: MONTH, amount: '1000' }]],
    ['범위 밖', [{ month: MONTH, amount: 100_000_000_001 }]],
    ['null 금액', [{ month: MONTH, amount: null }]],
    ['달 모양 아님', [{ month: '2026-13', amount: 1 }]],
    ['줄 목록이 아님', 'oops'],
  ])('AC-10020.1: 받은 줄 모양이 틀리면(%s) 읽기 실패로 던진다', async (_name, data) => {
    expectBoardError(await caught(loadAdCosts(fakeSb({ data }).sb)), 'E-STATS-READ-FAILED')
  })

  it('AC-10020.1: 진짜 클라이언트는 GET /rest/v1/stats_ad_costs?select=month,amount&order=month.asc 하나를 보낸다', async () => {
    const { sb, requests } = realClient(200, [{ month: MONTH, amount: 3_000_000 }])
    await expect(loadAdCosts(sb)).resolves.toEqual([{ month: MONTH, amount: 3_000_000 }])
    expect(requests).toHaveLength(1)
    expect(requests[0]!.method).toBe('GET')
    expect(requests[0]!.url.pathname).toBe('/rest/v1/stats_ad_costs')
    expect(requests[0]!.url.searchParams.get('select')).toBe('month,amount')
    expect(requests[0]!.url.searchParams.get('order')).toBe('month.asc')
  })
})

describe('AC-10020.1 saveAdCost: 그 달 광고비 저장 · 지우기', () => {
  it('AC-10020.1: 금액이 있으면 그 달 줄 하나를 upsert하고 칸은 month · amount뿐이다(hospital_id 없음)', async () => {
    const { sb, calls } = fakeSb({ status: 201 })
    await expect(saveAdCost(sb, MONTH, 3_000_000)).resolves.toBeUndefined()
    expect(calls).toEqual([
      ['from', 'stats_ad_costs'],
      ['upsert', { month: MONTH, amount: 3_000_000 }, { onConflict: 'hospital_id,month' }],
    ])
  })

  it('AC-10020.1: 빈 칸(null)이면 그 달 줄을 지운다', async () => {
    const { sb, calls } = fakeSb({ status: 204 })
    await expect(saveAdCost(sb, MONTH, null)).resolves.toBeUndefined()
    expect(calls).toEqual([['from', 'stats_ad_costs'], ['delete'], ['eq', 'month', MONTH]])
  })

  it.each<[string, number]>([
    ['0', 0],
    ['위 끝', 100_000_000_000],
  ])('AC-10020.1: 경계 값(%s)은 보낸다', async (_name, amount) => {
    const { sb, calls } = fakeSb({ status: 201 })
    await saveAdCost(sb, MONTH, amount)
    expect(calls[1]![0]).toBe('upsert')
  })

  it.each<[string, unknown]>([
    ['음수', -1],
    ['소수', 0.5],
    ['범위 밖', 100_000_000_001],
    ['NaN', Number.NaN],
    ['글자', '1000'],
    ['undefined', undefined],
  ])('AC-10020.1: 모양이 틀린 금액(%s)은 보내지 않고 저장 실패(E-STATS-SAVE-FAILED)로 던진다', async (_name, amount) => {
    const { sb, calls } = fakeSb({ status: 201 })
    expectBoardError(await caught(saveAdCost(sb, MONTH, amount as number)), 'E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])
  })

  it.each(BAD_MONTHS)('AC-10020.1: 달이 YYYY-MM이 아니면(%s) 보내지 않고 저장 실패로 던진다', async (_name, month) => {
    const { sb, calls } = fakeSb({ status: 201 })
    expectBoardError(await caught(saveAdCost(sb, month as string, 1000)), 'E-STATS-SAVE-FAILED')
    expectBoardError(await caught(saveAdCost(sb, month as string, null)), 'E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])
  })

  it.each(FAILURES)('AC-10020.2: upsert가 %s면 저장 실패(E-STATS-SAVE-FAILED)로 던진다', async (_name, answer) => {
    expectBoardError(await caught(saveAdCost(fakeSb(answer).sb, MONTH, 1000)), 'E-STATS-SAVE-FAILED')
  })

  it.each(FAILURES)('AC-10020.2: 지우기가 %s면 저장 실패로 던진다', async (_name, answer) => {
    expectBoardError(await caught(saveAdCost(fakeSb(answer).sb, MONTH, null)), 'E-STATS-SAVE-FAILED')
  })

  it('AC-10020.1: 진짜 클라이언트 upsert는 POST /rest/v1/stats_ad_costs?on_conflict=hospital_id,month + merge-duplicates이고 몸은 두 칸뿐이다', async () => {
    const { sb, requests } = realClient(201)
    await saveAdCost(sb, MONTH, 3_000_000)
    expect(requests).toHaveLength(1)
    expect(requests[0]!.method).toBe('POST')
    expect(requests[0]!.url.pathname).toBe('/rest/v1/stats_ad_costs')
    expect(requests[0]!.url.searchParams.get('on_conflict')).toBe('hospital_id,month')
    expect(requests[0]!.prefer).toContain('resolution=merge-duplicates')
    expect(JSON.parse(requests[0]!.body)).toEqual({ month: MONTH, amount: 3_000_000 })
  })

  it('AC-10020.1: 진짜 클라이언트 지우기는 DELETE /rest/v1/stats_ad_costs?month=eq.2026-11 하나다', async () => {
    const { sb, requests } = realClient(204)
    await saveAdCost(sb, MONTH, null)
    expect(requests).toHaveLength(1)
    expect(requests[0]!.method).toBe('DELETE')
    expect(requests[0]!.url.pathname).toBe('/rest/v1/stats_ad_costs')
    expect([...requests[0]!.url.searchParams.entries()]).toEqual([['month', `eq.${MONTH}`]])
  })
})

// ── 원장님별 달 목표 ──────────

describe('AC-10020.1 loadDoctorGoals: 원장님별 달 목표 읽기', () => {
  it('AC-10020.1: stats_doctor_goals에서 달 · 원장님 · 세 숫자 칸만 달 · 원장님 차례로 읽어 DoctorGoal로 바꾼다(new_patients → newPatients)', async () => {
    const { sb, calls } = fakeSb({
      data: [
        { month: MONTH, doctor: '원장 A', visits: 1200, new_patients: 60, revenue: 45_000_000 },
        { month: MONTH, doctor: '원장 B', visits: null, new_patients: 30, revenue: null },
      ],
    })
    await expect(loadDoctorGoals(sb)).resolves.toEqual([GOAL, { month: MONTH, doctor: '원장 B', visits: null, newPatients: 30, revenue: null }])
    expect(calls).toEqual([
      ['from', 'stats_doctor_goals'],
      ['select', 'month, doctor, visits, new_patients, revenue'],
      ['order', 'month', { ascending: true }],
      ['order', 'doctor', { ascending: true }],
    ])
  })

  it.each<[string, unknown]>([
    ['빈 목록', []],
    ['null', null],
  ])('AC-10020.1: 줄이 없으면(%s) 빈 목록이다', async (_name, data) => {
    await expect(loadDoctorGoals(fakeSb({ data }).sb)).resolves.toEqual([])
  })

  it.each(FAILURES)('AC-10020.1: %s면 읽기 실패(E-STATS-READ-FAILED)로 던진다', async (_name, answer) => {
    expectBoardError(await caught(loadDoctorGoals(fakeSb(answer).sb)), 'E-STATS-READ-FAILED')
  })

  const ROW = { month: MONTH, doctor: '원장 A', visits: 1, new_patients: 1, revenue: 1 }
  it.each<[string, unknown]>([
    ['내원 음수', { ...ROW, visits: -1 }],
    ['신환 글자', { ...ROW, new_patients: '60' }],
    ['매출 범위 밖', { ...ROW, revenue: 100_000_000_001 }],
    ['빈 원장님', { ...ROW, doctor: '' }],
    ['21자 원장님', { ...ROW, doctor: '가'.repeat(21) }],
    ['원장님이 글자가 아님', { ...ROW, doctor: 7 }],
    ['달 모양 아님', { ...ROW, month: '2026-1' }],
  ])('AC-10020.1: 받은 줄 모양이 틀리면(%s) 읽기 실패로 던진다', async (_name, row) => {
    expectBoardError(await caught(loadDoctorGoals(fakeSb({ data: [row] }).sb)), 'E-STATS-READ-FAILED')
  })
})

describe('AC-10020.1 saveDoctorGoal: 그 달 그 원장님 목표 저장 · 지우기', () => {
  it('AC-10020.1: 그 달 그 원장님 줄 하나를 upsert하고 칸은 month · doctor · visits · new_patients · revenue뿐이다', async () => {
    const { sb, calls } = fakeSb({ status: 201 })
    await expect(saveDoctorGoal(sb, GOAL)).resolves.toBeUndefined()
    expect(calls).toEqual([
      ['from', 'stats_doctor_goals'],
      ['upsert', { month: MONTH, doctor: '원장 A', visits: 1200, new_patients: 60, revenue: 45_000_000 }, { onConflict: 'hospital_id,month,doctor' }],
    ])
  })

  it('AC-10020.1: 비운 칸은 null로 보낸다', async () => {
    const { sb, calls } = fakeSb({ status: 201 })
    await saveDoctorGoal(sb, { ...GOAL, visits: null, revenue: null })
    expect(calls[1]![1]).toEqual({ month: MONTH, doctor: '원장 A', visits: null, new_patients: 60, revenue: null })
  })

  it('AC-10020.1: 세 값이 모두 빈 칸이면 그 달 그 원장님 줄을 지운다', async () => {
    const { sb, calls } = fakeSb({ status: 204 })
    await saveDoctorGoal(sb, { ...GOAL, visits: null, newPatients: null, revenue: null })
    expect(calls).toEqual([['from', 'stats_doctor_goals'], ['delete'], ['eq', 'month', MONTH], ['eq', 'doctor', '원장 A']])
  })

  it('AC-10020.1: 받은 목표에 다른 열쇠가 섞여 있어도 정해 둔 다섯 칸만 보낸다', async () => {
    const { sb, calls } = fakeSb({ status: 201 })
    await saveDoctorGoal(sb, { ...GOAL, hospital_id: 'someone-else', chart: '12345' } as unknown as DoctorGoal)
    expect(calls[1]![1]).toEqual({ month: MONTH, doctor: '원장 A', visits: 1200, new_patients: 60, revenue: 45_000_000 })
  })

  it.each<[string, Partial<Record<keyof DoctorGoal, unknown>>]>([
    ['내원 음수', { visits: -1 }],
    ['내원 범위 밖', { visits: 1_000_001 }],
    ['신환 소수', { newPatients: 1.5 }],
    ['매출 범위 밖', { revenue: 100_000_000_001 }],
    ['매출 글자', { revenue: '100' }],
    ['undefined', { visits: undefined }],
    ['빈 원장님', { doctor: '' }],
    ['21자 원장님', { doctor: '가'.repeat(21) }],
    ['제어 글자 원장님', { doctor: '원장\nA' }],
    ['원장님이 글자가 아님', { doctor: null }],
    ['달 모양 아님', { month: '2026-13' }],
  ])('AC-10020.1: 모양이 틀린 값(%s)은 보내지 않고 저장 실패로 던진다', async (_name, bad) => {
    const { sb, calls } = fakeSb({ status: 201 })
    expectBoardError(await caught(saveDoctorGoal(sb, { ...GOAL, ...bad } as DoctorGoal)), 'E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])
  })

  it('AC-10020.1: 원장님 이름은 20자까지 보낸다(경계)', async () => {
    const { sb, calls } = fakeSb({ status: 201 })
    await saveDoctorGoal(sb, { ...GOAL, doctor: '가'.repeat(20) })
    expect(calls[1]![0]).toBe('upsert')
  })

  it.each(FAILURES)('AC-10020.2: upsert가 %s면 저장 실패(E-STATS-SAVE-FAILED)로 던진다', async (_name, answer) => {
    expectBoardError(await caught(saveDoctorGoal(fakeSb(answer).sb, GOAL)), 'E-STATS-SAVE-FAILED')
  })

  it('AC-10020.1: 진짜 클라이언트 upsert는 on_conflict=hospital_id,month,doctor이고 몸은 다섯 칸뿐이다', async () => {
    const { sb, requests } = realClient(201)
    await saveDoctorGoal(sb, GOAL)
    expect(requests).toHaveLength(1)
    expect(requests[0]!.method).toBe('POST')
    expect(requests[0]!.url.pathname).toBe('/rest/v1/stats_doctor_goals')
    expect(requests[0]!.url.searchParams.get('on_conflict')).toBe('hospital_id,month,doctor')
    expect(JSON.parse(requests[0]!.body)).toEqual({ month: MONTH, doctor: '원장 A', visits: 1200, new_patients: 60, revenue: 45_000_000 })
  })

  it('AC-10020.1: 진짜 클라이언트 지우기는 DELETE ?month=eq.…&doctor=eq.… 하나다', async () => {
    const { sb, requests } = realClient(204)
    await saveDoctorGoal(sb, { ...GOAL, visits: null, newPatients: null, revenue: null })
    expect(requests).toHaveLength(1)
    expect(requests[0]!.method).toBe('DELETE')
    expect([...requests[0]!.url.searchParams.entries()]).toEqual([
      ['month', `eq.${MONTH}`],
      ['doctor', 'eq.원장 A'],
    ])
  })
})

// ── 묶음별 주 목표 ──────────

describe('AC-10020.1 loadGroupGoals: 묶음별 주 목표 읽기', () => {
  it('AC-10020.1: stats_group_goals에서 묶음 열쇠 · 주 목표 칸만 읽는다', async () => {
    const { sb, calls } = fakeSb({ data: [{ grp: GRP, weekly: 120 }] })
    await expect(loadGroupGoals(sb)).resolves.toEqual([{ grp: GRP, weekly: 120 }])
    expect(calls).toEqual([
      ['from', 'stats_group_goals'],
      ['select', 'grp, weekly'],
      ['order', 'grp', { ascending: true }],
    ])
  })

  it('AC-10020.1: 줄이 없으면 빈 목록이다', async () => {
    await expect(loadGroupGoals(fakeSb({ data: null }).sb)).resolves.toEqual([])
  })

  it.each(FAILURES)('AC-10020.1: %s면 읽기 실패(E-STATS-READ-FAILED)로 던진다', async (_name, answer) => {
    expectBoardError(await caught(loadGroupGoals(fakeSb(answer).sb)), 'E-STATS-READ-FAILED')
  })

  it.each<[string, unknown]>([
    ['음수', { grp: GRP, weekly: -1 }],
    ['범위 밖', { grp: GRP, weekly: 100_001 }],
    ['null 목표', { grp: GRP, weekly: null }],
    ['빈 묶음', { grp: '', weekly: 1 }],
    ['41자 묶음', { grp: 'a'.repeat(41), weekly: 1 }],
  ])('AC-10020.1: 받은 줄 모양이 틀리면(%s) 읽기 실패로 던진다', async (_name, row) => {
    expectBoardError(await caught(loadGroupGoals(fakeSb({ data: [row] }).sb)), 'E-STATS-READ-FAILED')
  })
})

describe('AC-10020.1 saveGroupGoal: 그 묶음 주 목표 저장 · 지우기', () => {
  it('AC-10020.1: 목표가 있으면 그 묶음 줄 하나를 upsert하고 칸은 grp · weekly뿐이다', async () => {
    const { sb, calls } = fakeSb({ status: 201 })
    await expect(saveGroupGoal(sb, GRP, 120)).resolves.toBeUndefined()
    expect(calls).toEqual([
      ['from', 'stats_group_goals'],
      ['upsert', { grp: GRP, weekly: 120 }, { onConflict: 'hospital_id,grp' }],
    ])
  })

  it('AC-10020.1: 빈 칸(null)이면 그 묶음 줄을 지운다', async () => {
    const { sb, calls } = fakeSb({ status: 204 })
    await saveGroupGoal(sb, GRP, null)
    expect(calls).toEqual([['from', 'stats_group_goals'], ['delete'], ['eq', 'grp', GRP]])
  })

  it.each<[string, unknown, unknown]>([
    ['음수', GRP, -1],
    ['범위 밖', GRP, 100_001],
    ['소수', GRP, 1.5],
    ['글자', GRP, '120'],
    ['빈 묶음', '', 1],
    ['41자 묶음', 'a'.repeat(41), 1],
    ['제어 글자 묶음', 't01\t23', 1],
    ['묶음이 글자가 아님', 17, 1],
  ])('AC-10020.1: 모양이 틀린 값(%s)은 보내지 않고 저장 실패로 던진다', async (_name, grp, weekly) => {
    const { sb, calls } = fakeSb({ status: 201 })
    expectBoardError(await caught(saveGroupGoal(sb, grp as string, weekly as number)), 'E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])
  })

  it.each(FAILURES)('AC-10020.2: upsert가 %s면 저장 실패(E-STATS-SAVE-FAILED)로 던진다', async (_name, answer) => {
    expectBoardError(await caught(saveGroupGoal(fakeSb(answer).sb, GRP, 120)), 'E-STATS-SAVE-FAILED')
  })

  it('AC-10020.1: 진짜 클라이언트 upsert는 on_conflict=hospital_id,grp이고 몸은 두 칸뿐이다', async () => {
    const { sb, requests } = realClient(201)
    await saveGroupGoal(sb, GRP, 0)
    expect(requests).toHaveLength(1)
    expect(requests[0]!.url.pathname).toBe('/rest/v1/stats_group_goals')
    expect(requests[0]!.url.searchParams.get('on_conflict')).toBe('hospital_id,grp')
    expect(JSON.parse(requests[0]!.body)).toEqual({ grp: GRP, weekly: 0 })
  })
})

// ── 비슷한 병원 가운데값 ──────────

describe('AC-10010.6 readPeerMedians: 비슷한 병원 가운데값 읽기(rpc stats_peer_medians)', () => {
  it('AC-10010.6: rpc stats_peer_medians를 열쇠 하나(p_key)로 부르고 지표 · 가운데값 · 병원 수를 받는다', async () => {
    const data = [
      { metric: 'visits', median: 2100, n: 7 },
      { metric: 'revisit30', median: 41.5, n: 5 },
    ]
    const { sb, calls } = fakeSb({ data })
    await expect(readPeerMedians(sb, 'q30d')).resolves.toEqual(data)
    expect(calls).toEqual([['rpc', 'stats_peer_medians', { p_key: 'q30d' }]])
  })

  it.each<PeerKey>(['q7d', 'q30d', 'q90d', 'q12m', 'm01', 'm12', 'ytd'])('AC-10010.6: board 줄이 있는 열쇠(%s)는 보낸다', async (key) => {
    const { sb, calls } = fakeSb({ data: [] })
    await readPeerMedians(sb, key)
    expect(calls).toEqual([['rpc', 'stats_peer_medians', { p_key: key }]])
  })

  it.each<[string, unknown]>([
    ['빈 목록(5곳 미만)', []],
    ['null', null],
  ])('AC-10010.6: 0줄이면(%s) 빈 목록이다', async (_name, data) => {
    await expect(readPeerMedians(fakeSb({ data }).sb, 'q30d')).resolves.toEqual([])
  })

  it('AC-10010.6: 받은 줄에 다른 열쇠가 섞여 있어도 지표 · 가운데값 · 병원 수 세 칸만 돌려준다', async () => {
    const { sb } = fakeSb({ data: [{ metric: 'perDay', median: 88, n: 9, hospital_id: 'x', name: '어느 의원' }] })
    await expect(readPeerMedians(sb, 'q30d')).resolves.toEqual([{ metric: 'perDay', median: 88, n: 9 }])
  })

  it('AC-10010.6: 병원 수가 5곳보다 적은 지표 줄은 버린다(DB가 이미 빼지만 한 번 더)', async () => {
    const { sb } = fakeSb({
      data: [
        { metric: 'visits', median: 2100, n: 4 },
        { metric: 'onceRate', median: 22.1, n: 5 },
      ],
    })
    await expect(readPeerMedians(sb, 'q30d')).resolves.toEqual([{ metric: 'onceRate', median: 22.1, n: 5 }])
  })

  it.each<[string, unknown]>([
    ['all', 'all'],
    ['custom', 'custom'],
    ['m13', 'm13'],
    ['빈 글자', ''],
    ['null', null],
  ])('AC-10010.6: 모르는 열쇠(%s)면 보내지 않고 읽기 실패로 던진다', async (_name, key) => {
    const { sb, calls } = fakeSb({ data: [] })
    expectBoardError(await caught(readPeerMedians(sb, key as PeerKey)), 'E-STATS-READ-FAILED')
    expect(calls).toEqual([])
  })

  it.each(FAILURES)('AC-10010.6: %s면 읽기 실패(E-STATS-READ-FAILED)로 던진다', async (_name, answer) => {
    expectBoardError(await caught(readPeerMedians(fakeSb(answer).sb, 'q30d')), 'E-STATS-READ-FAILED')
  })

  it.each<[string, unknown]>([
    ['모르는 지표', [{ metric: 'chart', median: 1, n: 5 }]],
    ['가운데값이 글자', [{ metric: 'visits', median: '2100', n: 5 }]],
    ['가운데값이 무한', [{ metric: 'visits', median: Number.POSITIVE_INFINITY, n: 5 }]],
    ['병원 수 소수', [{ metric: 'visits', median: 1, n: 5.5 }]],
    ['병원 수 없음', [{ metric: 'visits', median: 1 }]],
    ['줄 목록이 아님', { metric: 'visits', median: 1, n: 5 }],
  ])('AC-10010.6: 받은 줄 모양이 틀리면(%s) 읽기 실패로 던진다', async (_name, data) => {
    expectBoardError(await caught(readPeerMedians(fakeSb({ data }).sb, 'q30d')), 'E-STATS-READ-FAILED')
  })

  it('AC-10010.6: 진짜 클라이언트는 POST /rest/v1/rpc/stats_peer_medians 하나이고 몸은 { p_key }뿐이다', async () => {
    const { sb, requests } = realClient(200, [{ metric: 'newPatients', median: 95, n: 6 }])
    await expect(readPeerMedians(sb, 'm11')).resolves.toEqual([{ metric: 'newPatients', median: 95, n: 6 }])
    expect(requests).toHaveLength(1)
    expect(requests[0]!.method).toBe('POST')
    expect(requests[0]!.url.pathname).toBe('/rest/v1/rpc/stats_peer_medians')
    expect(JSON.parse(requests[0]!.body)).toEqual({ p_key: 'm11' })
  })
})
