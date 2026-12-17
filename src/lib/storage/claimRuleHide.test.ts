import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import dxNeeds from '@/lib/precheck/sam/dxNeeds.json'
import { EXAMS } from '@/lib/precheck/sam/exams'
import { SITE_PAIRS } from '@/lib/precheck/sam/sites'
import { cleanHiddenRules, MAX_HIDDEN, readHiddenRules, saveHiddenRules } from './claimRuleHide'

// 안 보는 규칙 읽기 · 저장(specs/claim-easy REQ-15301). 실제 DB에 붙지 않는다

type Reply = { data: unknown; error: { code?: string } | null }
function fake(replies: (Reply | Error)[]) {
  const calls: { op: string; body?: unknown; eq?: unknown[] }[] = []
  const from = (table: string) => {
    const call: (typeof calls)[number] = { op: `select ${table}` }
    const finish = () => {
      calls.push(call)
      const reply = replies.shift()
      return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply ?? { data: null, error: null })
    }
    const builder = {
      select: () => builder,
      insert: (body: unknown) => Object.assign(call, { op: 'insert', body }) && builder,
      update: (body: unknown) => Object.assign(call, { op: 'update', body }) && builder,
      eq: (...args: unknown[]) => Object.assign(call, { eq: args }) && builder,
      maybeSingle: finish,
    }
    return builder
  }
  return { sb: { from } as unknown as SupabaseClient, calls }
}
const row = (hidden: unknown, at = 't1') => ({ data: { hidden_rules: hidden, updated_at: at }, error: null })
const add = (id: string) => (now: readonly string[]) => [...now, id]

describe('안 보는 규칙 저장', () => {
  it('AC-15301.2: 규칙 번호 모양만 겹치지 않게 300개까지 남긴다', () => {
    expect(cleanHiddenRules(['IJ-05', 'IJ-05', '상병:xr-knee', '상병:IJ-17', '직접:KK090', '직접:가상처방!1', '추천:상병'])).toEqual([
      'IJ-05', '상병:xr-knee', '상병:IJ-17', '직접:KK090', '직접:가상처방!1', '추천:상병',
    ])
    expect(cleanHiddenRules(['홍길동', '900101-1234567', '상병:홍길동', '직접:a b', '직접:', '추천:다른', '', 3, null])).toEqual([])
    expect(cleanHiddenRules({ a: 1 })).toEqual([])
    expect(cleanHiddenRules(Array.from({ length: 400 }, (_, i) => `상병:x${i}`))).toHaveLength(MAX_HIDDEN)
  })

  it('AC-15301.2: 앱이 만드는 표 줄 번호는 모두 받는다', () => {
    const ids = [...dxNeeds.drugs.map(({ key }) => key), ...EXAMS.map(({ id }) => id), ...SITE_PAIRS.map(({ id }) => id)].map((id) => `상병:${id}`)
    for (const id of ids) expect(cleanHiddenRules([id]), id).toEqual([id])
  })

  it('AC-15301.1: 줄이 없으면 빈 목록이고, 저장하면 그 칸만 넣는다', async () => {
    const { sb, calls } = fake([{ data: null, error: null }, { data: null, error: null }, row(['IJ-05'])])
    expect(await readHiddenRules(sb)).toEqual([])
    expect(await saveHiddenRules(sb, add('IJ-05'))).toEqual(['IJ-05'])
    expect(calls[2]).toEqual({ op: 'insert', body: { hidden_rules: ['IJ-05'] } })
  })

  it('AC-15301.2: 그사이 다른 창이 바꿨으면 다시 읽어 바뀐 것 위에 더한다', async () => {
    const { sb, calls } = fake([row(['IJ-05']), { data: null, error: null }, row(['IJ-05', 'PT-01'], 't2'), row([])])
    expect(await saveHiddenRules(sb, add('DR-14'))).toEqual(['IJ-05', 'PT-01', 'DR-14'])
    expect(calls[1]).toEqual({ op: 'update', body: { hidden_rules: ['IJ-05', 'DR-14'] }, eq: ['updated_at', 't1'] })
    expect(calls[3]).toEqual({ op: 'update', body: { hidden_rules: ['IJ-05', 'PT-01', 'DR-14'] }, eq: ['updated_at', 't2'] })
  })

  it('AC-15301.4: 읽지 못하거나 쓰지 못하거나 세 번 어긋나면 던진다', async () => {
    const error = { data: null, error: { code: '42501' } }
    await expect(readHiddenRules(fake([error]).sb)).rejects.toThrow()
    await expect(saveHiddenRules(fake([row([]), error]).sb, add('IJ-05'))).rejects.toThrow()
    await expect(saveHiddenRules(fake([new Error('끊김')]).sb, add('IJ-05'))).rejects.toThrow()
    const none = { data: null, error: null }
    await expect(saveHiddenRules(fake([row([]), none, row([]), none, row([]), none]).sb, add('IJ-05'))).rejects.toThrow()
  })
})
