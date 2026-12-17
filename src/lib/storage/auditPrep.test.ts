import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { EMPTY_PREP } from '@/lib/audit/prep'
import type { AuditPrep } from '@/types/auditPrep'
import { AuditPrepError, readAuditPrep, saveAuditPrep } from './auditPrep'

type Reply = { data: unknown; error: { code?: string; message?: string } | null }
/** 부른 차례대로 답을 준다. 무엇을 어떤 몸통으로 불렀는지 적는다 */
function fake(replies: (Reply | Error)[]) {
  const calls: { op: string; body?: unknown; eq?: unknown[] }[] = []
  const from = () => {
    const call: (typeof calls)[number] = { op: 'select' }
    const builder = {
      select: () => builder,
      insert: (body: unknown) => Object.assign(call, { op: 'insert', body }) && builder,
      update: (body: unknown) => Object.assign(call, { op: 'update', body }) && builder,
      eq: (...args: unknown[]) => Object.assign(call, { eq: args }) && builder,
      maybeSingle: () => {
        calls.push(call)
        const reply = replies.shift()
        return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply ?? { data: null, error: null })
      },
    }
    return builder
  }
  return { sb: { from } as unknown as SupabaseClient, calls }
}
const AT = '2026-12-17T03:00:00+00:00'
const CHART = { ok: true, place: '서류함 2번', day: '2026-12-17' }
const STAFF = { ok: true, place: '', day: '2026-12-17' }
const row = (docs: object = { chart: CHART }, updated_at = AT) => ({ data: { docs, notice: {}, updated_at }, error: null })
const addStaff = (now: AuditPrep): AuditPrep => ({ ...now, docs: { ...now.docs, staff: STAFF } })

describe('서류 · 할 일 읽기 · 저장', () => {
  it('AC-15306.2: 줄이 없으면 빈 값, 있으면 저장한 값을 읽는다', async () => {
    expect(await readAuditPrep(fake([{ data: null, error: null }]).sb)).toEqual(EMPTY_PREP)
    expect(await readAuditPrep(fake([row()]).sb)).toEqual({ ...EMPTY_PREP, docs: { chart: CHART } })
  })

  it('AC-15306.2: 처음에는 넣고 다음에는 읽은 때와 같을 때만 고치며, 저장된 값을 돌려준다', async () => {
    const firstTime = fake([{ data: null, error: null }, row()])
    await saveAuditPrep(firstTime.sb, addStaff)
    expect(firstTime.calls.map((call) => call.op)).toEqual(['select', 'insert'])
    const later = fake([row(), row()])
    expect((await saveAuditPrep(later.sb, addStaff)).docs).toEqual({ chart: CHART, staff: STAFF })
    expect(later.calls[1]).toEqual({ op: 'update', eq: ['updated_at', AT], body: { docs: { chart: CHART, staff: STAFF }, notice: EMPTY_PREP.notice } })
  })

  it('AC-15306.2: 다른 컴퓨터가 먼저 바꿨으면 다시 읽어 합친 뒤 저장하고, 세 번 모두 어긋나면 알린다', async () => {
    const other = { ok: false, place: '총무과', day: '2026-12-16' }
    const moved = fake([row(), { data: null, error: null }, row({ chart: CHART, receipt: other }, '2026-12-17T04:00:00+00:00'), row()])
    expect((await saveAuditPrep(moved.sb, addStaff)).docs).toEqual({ chart: CHART, receipt: other, staff: STAFF })
    expect(moved.calls.map((call) => call.op)).toEqual(['select', 'update', 'select', 'update'])
    const race = fake([{ data: null, error: null }, { data: null, error: { code: '23505' } }, row(), row()])
    expect((await saveAuditPrep(race.sb, addStaff)).docs).toEqual({ chart: CHART, staff: STAFF })
    const never = fake([row(), { data: null, error: null }, row(), { data: null, error: null }, row(), { data: null, error: null }])
    await expect(saveAuditPrep(never.sb, addStaff)).rejects.toBeInstanceOf(AuditPrepError)
    expect(never.calls).toHaveLength(6)
  })

  it('AC-15306.2: 읽기 · 저장 실패는 번호만 있는 오류다(DB 글은 옮기지 않는다)', async () => {
    for (const reply of [{ data: null, error: { message: 'secret' } }, new Error('secret')]) {
      const error = await readAuditPrep(fake([reply]).sb).catch((reason: unknown) => reason)
      expect(error).toBeInstanceOf(AuditPrepError)
      expect((error as AuditPrepError).message).toBe('E-AUDIT-PREP')
      await expect(saveAuditPrep(fake([row(), reply]).sb, addStaff)).rejects.toBeInstanceOf(AuditPrepError)
    }
  })

  it('AC-15309.3: 보내는 몸통에는 정해진 번호와 칸만 있고 개인정보 모양 글은 빠진다', async () => {
    const sb = fake([row({}), row()])
    const dirty = { docs: { chart: { ...CHART, place: '010-0000-1234', name: '가상환자01' }, rows: [1] }, notice: { ...EMPTY_PREP.notice, rule: 'IJ-08', count: 14 }, marks: [] }
    await saveAuditPrep(sb.sb, () => dirty as unknown as AuditPrep)
    expect(sb.calls[1].body).toEqual({ docs: { chart: { ...CHART, place: '' } }, notice: EMPTY_PREP.notice })
  })
})
