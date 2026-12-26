import { describe, expect, it } from 'vitest'
import { addMonths } from '@/lib/analytics/dates'
import { passed, STEPS } from '@/lib/analytics/freshYear/span'
import type { YearBody } from '@/types/freshYear'
import { readFreshYear, saveFreshYear } from './freshYears'

// 신환 1년 저장본 읽고 쓰기(spec fresh-year AC-21903.6). 숫자는 지어낸 값이다

const months = Array.from({ length: 24 }, (_, i) => addMonths('2024-12', i))
const BODY: YearBody = {
  v: 1,
  from: '2024-12',
  to: '2026-11',
  names: { inj: '주사' },
  months: months.map((month, i) => {
    const n = i === 0 ? 24 : 0
    const steps = (value: number) => STEPS.map((step) => (passed(month, step, '2026-11') ? value * n : null))
    return { month, n, sums: steps(50_000), days: steps(1), once: passed(month, 365, '2026-11') ? n : null }
  }),
  bands: [0, 24, 0, 0, 0, 0],
  first: [{ id: 'inj', n: 24, sum: 1_200_000, days: 24, once: 24 }],
  shares: months.slice(12).map((month) => ({ month, people: [0, 1, 2], sums: [0, 10, 20] })),
  top: { people: 3, sum: 360, tops: [] },
}
const AT = '2026-12-26T14:00:00+00:00'
const HOSPITAL = '11111111-1111-4111-8111-111111111111'

function fake(reply: { data?: unknown; error?: unknown } | Error) {
  const calls: unknown[][] = []
  const end = async () => {
    if (reply instanceof Error) throw reply
    return { data: null, error: null, ...reply }
  }
  const chain = {
    select: (...args: unknown[]) => (calls.push(['select', ...args]), chain),
    upsert: (...args: unknown[]) => (calls.push(['upsert', ...args]), chain),
    abortSignal: (signal: AbortSignal) => (calls.push(['abortSignal', signal instanceof AbortSignal]), chain),
    maybeSingle: end,
    single: end,
  }
  return { calls, client: { from: (table: string) => (calls.push(['from', table]), chain) } as never }
}

describe('읽기', () => {
  it('AC-21903.6: 한 줄을 읽어 검사한 몸 · 저장한 때 · 어느 의원 것인지 준다. 없으면 null', async () => {
    const { client, calls } = fake({ data: { hospital_id: HOSPITAL, body: BODY, updated_at: AT } })
    expect(await readFreshYear({ client })).toEqual({ body: BODY, savedAt: AT, hospitalId: HOSPITAL })
    expect(calls).toEqual([['from', 'stats_fresh_years'], ['select', 'hospital_id, body, updated_at']])
    expect(await readFreshYear({ client: fake({ data: null }).client })).toBeNull()
  })
  it('AC-21903.6: 모양이 틀린 몸 · 서버 오류는 읽기 실패다(내용은 옮기지 않는다)', async () => {
    for (const reply of [{ data: { hospital_id: HOSPITAL, body: { ...BODY, chart: '1' }, updated_at: AT } }, { data: { hospital_id: HOSPITAL, body: BODY, updated_at: null } }, { data: { body: BODY, updated_at: AT } }, { error: { message: '비밀' } }, new Error('비밀')]) {
      const failed = await readFreshYear({ client: fake(reply).client }).catch((error: unknown) => error)
      expect(failed).toMatchObject({ code: 'E-STATS-READ-FAILED' })
      expect(String(failed)).not.toContain('비밀')
    }
  })
})

describe('쓰기', () => {
  it('AC-21903.4, AC-21903.6: 몸만 보내고(의원 · 시각은 서버가 정함) 저장한 때를 돌려준다. 답을 끝없이 기다리지 않는다', async () => {
    const { client, calls } = fake({ data: { hospital_id: HOSPITAL, updated_at: AT } })
    expect(await saveFreshYear(BODY, { client })).toEqual({ body: BODY, savedAt: AT, hospitalId: HOSPITAL })
    expect(calls).toEqual([['from', 'stats_fresh_years'], ['upsert', { body: BODY }, { onConflict: 'hospital_id' }], ['select', 'hospital_id, updated_at'], ['abortSignal', true]])
  })
  it('AC-21903.6: 다른 열쇠가 섞인 몸은 보내지 않는다. 실패는 E-COURSE-SAVE-FAILED', async () => {
    const { client, calls } = fake({ data: { updated_at: AT } })
    await expect(saveFreshYear({ ...BODY, chart: '1' } as never, { client })).rejects.toMatchObject({ code: 'E-COURSE-SAVE-FAILED' })
    expect(calls).toEqual([])
    await expect(saveFreshYear(BODY, { client: fake({ error: { message: '비밀' } }).client })).rejects.toMatchObject({ code: 'E-COURSE-SAVE-FAILED' })
  })
})
