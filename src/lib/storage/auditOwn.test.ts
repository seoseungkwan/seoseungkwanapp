import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { EMPTY_OWN, NEW_ITEM } from '@/lib/audit/own'
import type { AuditOwn, OwnItem } from '@/types/auditOwn'
import { AuditOwnError, readAuditOwn, saveAuditOwn } from './auditOwn'

type Reply = { data: unknown; error: { code?: string; message?: string } | null }
/** 부른 차례대로 답을 준다 */
function fake(replies: (Reply | Error)[]) {
  const calls: { table: string; op: string; body?: unknown; eq?: unknown[] }[] = []
  const from = (table: string) => {
    const call: (typeof calls)[number] = { table, op: 'select' }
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
const AT = '2026-12-18T03:00:00+00:00'
const made = (id: string): OwnItem => ({ ...NEW_ITEM, id, codes: [{ code: 'MM131', name: '가상 처방' }], name: `이름 ${id}` })
const row = (items: unknown[] = [made('own-a1')], updated_at = AT) => ({ data: { items, cases: [], updated_at }, error: null })
const add = (now: AuditOwn): AuditOwn => ({ ...now, items: [...now.items, made('own-b1')] })

describe('더한 항목 읽기 · 저장', () => {
  it('AC-15606.1: 줄이 없으면 빈 값, 있으면 저장한 값을 읽는다. 표는 audit_own이다', async () => {
    expect(await readAuditOwn(fake([{ data: null, error: null }]).sb)).toEqual(EMPTY_OWN)
    const { sb, calls } = fake([row()])
    expect(await readAuditOwn(sb)).toEqual({ items: [made('own-a1')], cases: [] })
    expect(calls).toEqual([{ table: 'audit_own', op: 'select' }])
  })

  it('AC-15606.2: 보내는 것은 정해진 칸뿐이다', async () => {
    const { sb, calls } = fake([{ data: null, error: null }, row()])
    await saveAuditOwn(sb, () => ({ items: [{ ...made('own-a1'), rows: [{ chart: '900001' }] } as OwnItem], cases: [] }))
    expect(calls[1]).toEqual({ table: 'audit_own', op: 'insert', body: { items: [made('own-a1')], cases: [] } })
  })

  it('AC-15606.3: 다른 컴퓨터가 먼저 바꿨으면 다시 읽어 합친 뒤 저장한다', async () => {
    const { sb, calls } = fake([row(), { data: null, error: null }, row([made('own-a1'), made('own-z1')], '2026-12-18T04:00:00+00:00'), row()])
    expect((await saveAuditOwn(sb, add)).items.map(({ id }) => id)).toEqual(['own-a1', 'own-z1', 'own-b1'])
    expect(calls.map(({ op }) => op)).toEqual(['select', 'update', 'select', 'update'])
    expect(calls[1].eq).toEqual(['updated_at', AT])
  })

  it('AC-15606.3: 못 읽거나 못 저장하면 E-AUDIT-OWN이고 까닭의 글은 담지 않는다', async () => {
    for (const reply of [{ data: null, error: { code: '42501', message: '비밀 글' } }, new Error('비밀 글')]) {
      const error = await readAuditOwn(fake([reply]).sb).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(AuditOwnError)
      expect(error).toMatchObject({ code: 'E-AUDIT-OWN', message: 'E-AUDIT-OWN' })
    }
    await expect(saveAuditOwn(fake([row(), { data: null, error: { code: '23514' } }]).sb, add)).rejects.toMatchObject({ code: 'E-AUDIT-OWN' })
  })
})
