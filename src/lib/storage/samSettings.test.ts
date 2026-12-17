import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { SamCut, SamSettings } from '@/types/sam'
import { mergeCuts, readSamSettings, SamSettingsError, saveSamSettings } from './samSettings'

type Reply = { data: unknown; error: { code?: string; message?: string } | null }
/** 부른 차례대로 답을 준다. 무엇을 어떤 몸통으로 불렀는지 적는다 */
function fake(replies: (Reply | Error)[]) {
  const calls: { op: string; body?: unknown; eq?: unknown[] }[] = []
  const from = () => {
    const call: (typeof calls)[number] = { op: 'select' }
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
const AT = '2026-12-13T03:00:00+00:00'
const PAIR = { code: 'T6154', dx: ['S93'], mode: 'need' as const }
const CUT: SamCut = { code: 'MM085', reason: '기준 초과', dx3: 'M17', n: 2, amt: 10000, day: '2026-12-13' }
const row = (over: object = {}) => ({ data: { pairs: [PAIR], cuts: [CUT], updated_at: AT, ...over }, error: null })
const add = (settings: SamSettings): SamSettings => ({ ...settings, pairs: [...settings.pairs, { code: 'KK090', dx: ['M17'], mode: 'ok' }] })

describe('SAM점검 설정 읽기 · 저장', () => {
  it('AC-13004.3: 줄이 없으면 빈 설정, 모양이 틀린 줄은 버린다', async () => {
    expect(await readSamSettings(fake([{ data: null, error: null }]).sb)).toEqual({ pairs: [], cuts: [] })
    const bad = row({ pairs: [PAIR, { code: 'x y', dx: ['S93'], mode: 'need' }, { code: 'T6154', dx: [], mode: 'need' }, { code: 'T6154', dx: ['S93'], mode: 'zz' }, null], cuts: [CUT, { ...CUT, code: 1 }, { ...CUT, dx3: '가상' }] })
    expect(await readSamSettings(fake([bad]).sb)).toEqual({ pairs: [PAIR], cuts: [CUT] })
  })

  it('AC-13004.3: 읽기 · 저장 실패는 번호만 있는 오류다(DB 글은 옮기지 않는다)', async () => {
    for (const reply of [{ data: null, error: { message: 'secret' } }, new Error('secret')]) {
      const error = await readSamSettings(fake([reply]).sb).catch((reason: unknown) => reason)
      expect(error).toBeInstanceOf(SamSettingsError)
      expect((error as SamSettingsError).message).toBe('E-SAM-SETTINGS')
    }
    await expect(saveSamSettings(fake([row(), { data: null, error: { message: 'secret' } }]).sb, add)).rejects.toBeInstanceOf(SamSettingsError)
  })

  it('AC-13004.1: 처음에는 넣고, 다음에는 읽은 때와 같을 때만 고친다. 병원 번호는 보내지 않는다', async () => {
    const firstTime = fake([{ data: null, error: null }, row()])
    await saveSamSettings(firstTime.sb, add)
    expect(firstTime.calls.map((call) => call.op)).toEqual(['select', 'insert'])
    const later = fake([row(), row()])
    const saved = await saveSamSettings(later.sb, add)
    expect(later.calls[1]).toEqual({ op: 'update', eq: ['updated_at', AT], body: { pairs: [PAIR, { code: 'KK090', dx: ['M17'], mode: 'ok' }], cuts: [CUT] } })
    expect(saved.pairs).toHaveLength(2)
  })

  it('AC-13004.3: 다른 창에서 먼저 바뀌었으면 다시 읽어 합친 뒤 저장한다', async () => {
    const other = { code: 'MM301', dx: ['M50'], mode: 'need' as const }
    const sb = fake([row(), { data: null, error: null }, row({ pairs: [PAIR, other], updated_at: '2026-12-13T04:00:00+00:00' }), row()])
    const saved = await saveSamSettings(sb.sb, add)
    expect(sb.calls.map((call) => call.op)).toEqual(['select', 'update', 'select', 'update'])
    expect(saved.pairs.map((pair) => pair.code)).toEqual(['T6154', 'MM301', 'KK090'])
    const insertRace = fake([{ data: null, error: null }, { data: null, error: { code: '23505' } }, row(), row()])
    expect((await saveSamSettings(insertRace.sb, add)).pairs).toHaveLength(2)
  })

  it('AC-15201.1: 처방별 필요 상병의 등급은 짝에 남고, 틀린 등급 · 다른 칸은 뺀다. 비트 처방 코드와 상병 앞 글자 하나도 받는다', async () => {
    const pairs = [
      { code: 'MM410', dx: ['M751'], mode: 'need', grade: '추천' },
      { code: 'KR006', dx: ['M'], mode: 'need', grade: '높음', name: '가상환자01' },
      { code: '가상처방1', dx: ['K21'], mode: 'need', grade: '알림' },
    ]
    expect((await readSamSettings(fake([row({ pairs })]).sb)).pairs).toEqual([
      { code: 'MM410', dx: ['M751'], mode: 'need', grade: '추천' },
      { code: 'KR006', dx: ['M'], mode: 'need' },
      { code: '가상처방1', dx: ['K21'], mode: 'need', grade: '알림' },
    ])
    const sb = fake([row({ pairs: [] }), row()])
    await saveSamSettings(sb.sb, (settings) => ({ ...settings, pairs: [{ code: 'MM410', dx: ['M751'], mode: 'need', grade: '참고' }] }))
    expect(sb.calls[1].body).toEqual({ pairs: [{ code: 'MM410', dx: ['M751'], mode: 'need', grade: '참고' }], cuts: [CUT] })
  })

  it('AC-15303.2: 기본 기준에 더한 짝의 표시(plus)는 ok 짝에만 남는다', async () => {
    const pairs = [
      { code: 'MM410', dx: ['M751'], mode: 'ok', plus: true },
      { code: 'KK090', dx: ['M17'], mode: 'ok', plus: 'yes' },
      { code: 'KR006', dx: ['M54'], mode: 'need', plus: true },
    ]
    expect((await readSamSettings(fake([row({ pairs })]).sb)).pairs).toEqual([
      { code: 'MM410', dx: ['M751'], mode: 'ok', plus: true },
      { code: 'KK090', dx: ['M17'], mode: 'ok' },
      { code: 'KR006', dx: ['M54'], mode: 'need' },
    ])
  })

  it('AC-13003.5: 저장 몸통에는 정해진 칸만 있고 개인정보 모양 까닭은 비운다', async () => {
    const sb = fake([row({ cuts: [] }), row()])
    const dirty = { ...CUT, reason: '010-0000-1234', name: '가상환자01', no: '00001' }
    await saveSamSettings(sb.sb, (settings) => ({ ...settings, cuts: [dirty] }))
    expect(sb.calls[1].body).toEqual({ pairs: [PAIR], cuts: [{ ...CUT, reason: '' }] })
  })

  it('AC-13003.5: 같은 처방 · 까닭 · 상병을 다시 넣으면 새 것으로 바꾸고(두 번 세지 않음) 800개까지만 둔다', () => {
    expect(mergeCuts([CUT, { ...CUT, code: 'AA254' }], [{ ...CUT, n: 5, amt: 50000 }])).toEqual([{ ...CUT, n: 5, amt: 50000 }, { ...CUT, code: 'AA254' }])
    const many = Array.from({ length: 900 }, (_, i) => ({ ...CUT, reason: `기준 ${i}`, amt: i }))
    const merged = mergeCuts(many, [])
    expect(merged).toHaveLength(800)
    expect(merged[0].amt).toBe(899)
  })
})
