import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { NoteCode } from '@/types/precheck'
import { readClaimNoteCodes, saveClaimNoteCodes } from './claimNoteCodes'

// 특정내역 넣을 처방코드 읽기 · 저장(specs/dx-input REQ-18501). 실제 DB에 붙지 않는다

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
const row = (codes: unknown, at = 't1') => ({ data: { note_codes: codes, updated_at: at }, error: null })
const code = (text: string, name = ''): NoteCode => ({ code: text, name })
const add = (text: string) => (now: readonly NoteCode[]) => [...now, code(text)]

describe('특정내역 넣을 처방코드 저장', () => {
  it('AC-18501.3: 줄이 없으면 빈 목록이고, 저장하면 그 칸만 넣는다', async () => {
    const { sb, calls } = fake([{ data: null, error: null }, { data: null, error: null }, row([code('도수')])])
    expect(await readClaimNoteCodes(sb)).toEqual([])
    expect(await saveClaimNoteCodes(sb, add('도수'))).toEqual([code('도수')])
    expect(calls[0].op).toBe('select sam_check_settings')
    expect(calls[2]).toEqual({ op: 'insert', body: { note_codes: [code('도수')] } })
  })

  it('AC-18501.3: 그사이 다른 창이 바꿨으면 다시 읽어 바뀐 것 위에 더한다', async () => {
    const { sb, calls } = fake([row([code('도수')]), { data: null, error: null }, row([code('도수'), code('eb422')], 't2'), row([])])
    expect(await saveClaimNoteCodes(sb, add('A1'))).toEqual([code('도수'), code('eb422'), code('A1')])
    expect(calls[1]).toEqual({ op: 'update', body: { note_codes: [code('도수'), code('A1')] }, eq: ['updated_at', 't1'] })
    expect(calls[3]).toEqual({ op: 'update', body: { note_codes: [code('도수'), code('eb422'), code('A1')] }, eq: ['updated_at', 't2'] })
  })

  it('AC-18501.2: 코드와 이름만 보내고 틀린 코드는 버린다', async () => {
    const { sb, calls } = fake([row([{ code: '도수', name: '도수치료', chart: '900001' }]), row([])])
    await saveClaimNoteCodes(sb, (now) => [...now, code('a b'), code('eb422', '가'.repeat(40)), code('도수', '둘째')])
    expect(calls[1].body).toEqual({ note_codes: [code('도수', '도수치료'), code('eb422', '가'.repeat(30))] })
  })

  it('AC-18501.3: 이름에 전화 · 주민번호 모양이 있으면 이름을 비우고 보낸다', async () => {
    const { sb, calls } = fake([row([]), row([])])
    await saveClaimNoteCodes(sb, () => [code('도수', '010-1234-5678'), code('A1', '900101-1234567')])
    expect(calls[1].body).toEqual({ note_codes: [code('도수'), code('A1')] })
  })

  it('AC-18511.2: 문구 틀도 함께 보내고, 전화 모양이나 모르는 자동 채움이 든 문구는 보내지 않는다', async () => {
    const { sb, calls } = fake([row([{ ...code('도수', '도수치료'), tpl: '{한글부위} 통증' }]), row([])])
    await saveClaimNoteCodes(sb, (now) => [...now, { ...code('A1'), tpl: '문의 010-1234-5678' }, { ...code('A2'), tpl: '{환자명}' }])
    expect(calls[1].body).toEqual({ note_codes: [{ ...code('도수', '도수치료'), tpl: '{한글부위} 통증' }, code('A1'), code('A2')] })
  })

  it('AC-18501.3: 읽지 못하거나 쓰지 못하거나 세 번 어긋나면 던진다', async () => {
    const error = { data: null, error: { code: '42501' } }
    await expect(readClaimNoteCodes(fake([error]).sb)).rejects.toThrow()
    await expect(saveClaimNoteCodes(fake([row([]), error]).sb, add('도수'))).rejects.toThrow()
    await expect(saveClaimNoteCodes(fake([new Error('끊김')]).sb, add('도수'))).rejects.toThrow()
    const none = { data: null, error: null }
    await expect(saveClaimNoteCodes(fake([row([]), none, row([]), none, row([]), none]).sb, add('도수'))).rejects.toThrow()
  })
})
