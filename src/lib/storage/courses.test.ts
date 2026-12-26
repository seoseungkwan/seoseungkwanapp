import { describe, expect, it } from 'vitest'
import type { CourseBody } from '@/types/course'
import { readCourse, saveCourse } from './courses'

// 우리 의원 경험 저장본 읽고 쓰기(spec dx-course AC-21803.6). 숫자는 지어낸 값이다

const BODY: CourseBody = {
  v: 1,
  span: { from: '2025-10-01', to: '2026-09-30' },
  names: { inj: '주사' },
  dx: [{ code: 'M75', n: 30, visits: [10, 20], weeks: [10, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], gap: 7, rx: [{ id: 'inj', people: 12, days: 1 }] }],
}
const AT = '2026-12-26T14:00:00+00:00'

function fake(reply: { data?: unknown; error?: unknown } | Error) {
  const calls: unknown[][] = []
  const end = async () => {
    if (reply instanceof Error) throw reply
    return { data: null, error: null, ...reply }
  }
  const chain = {
    select: (...args: unknown[]) => (calls.push(['select', ...args]), chain),
    upsert: (...args: unknown[]) => (calls.push(['upsert', ...args]), chain),
    maybeSingle: end,
    single: end,
  }
  return { calls, client: { from: (table: string) => (calls.push(['from', table]), chain) } as never }
}

describe('읽기', () => {
  it('AC-21803.6: 한 줄을 읽어 검사한 몸과 저장한 때를 준다. 없으면 null', async () => {
    const { client, calls } = fake({ data: { body: BODY, updated_at: AT } })
    expect(await readCourse({ client })).toEqual({ body: BODY, savedAt: AT })
    expect(calls).toEqual([['from', 'stats_courses'], ['select', 'body, updated_at']])
    expect(await readCourse({ client: fake({ data: null }).client })).toBeNull()
  })
  it('AC-21803.6: 모양이 틀린 몸 · 서버 오류는 읽기 실패다(내용은 옮기지 않는다)', async () => {
    for (const reply of [{ data: { body: { ...BODY, chart: '1' }, updated_at: AT } }, { data: { body: BODY, updated_at: null } }, { error: { message: '비밀' } }, new Error('비밀')]) {
      const failed = await readCourse({ client: fake(reply).client }).catch((error: unknown) => error)
      expect(failed).toMatchObject({ code: 'E-STATS-READ-FAILED' })
      expect(String(failed)).not.toContain('비밀')
    }
  })
})

describe('쓰기', () => {
  it('AC-21803.6: 몸만 보내고(의원 · 시각은 서버가 정함) 저장한 때를 돌려준다', async () => {
    const { client, calls } = fake({ data: { updated_at: AT } })
    expect(await saveCourse(BODY, { client })).toEqual({ body: BODY, savedAt: AT })
    expect(calls).toEqual([['from', 'stats_courses'], ['upsert', { body: BODY }, { onConflict: 'hospital_id' }], ['select', 'updated_at']])
  })
  it('AC-21803.6: 다른 열쇠가 섞인 몸은 보내지 않는다. 실패는 E-COURSE-SAVE-FAILED', async () => {
    const { client, calls } = fake({ data: { updated_at: AT } })
    await expect(saveCourse({ ...BODY, chart: '1' } as never, { client })).rejects.toMatchObject({ code: 'E-COURSE-SAVE-FAILED' })
    expect(calls).toEqual([])
    await expect(saveCourse(BODY, { client: fake({ error: { message: '비밀' } }).client })).rejects.toMatchObject({ code: 'E-COURSE-SAVE-FAILED' })
  })
})
