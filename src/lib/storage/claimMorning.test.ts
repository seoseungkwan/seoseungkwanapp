import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { readMorningOn, saveMorningOn } from './claimMorning'

// 저절로 점검 켜고 끄기 읽기 · 저장(specs/claim-morning REQ-20706). 실제 DB에 붙지 않는다

type Reply = { data: unknown; error: { code?: string } | null }
function fake(replies: Reply[]) {
  const calls: { op: string; body?: unknown; eq?: unknown[] }[] = []
  const from = (table: string) => {
    const call: (typeof calls)[number] = { op: `select ${table}` }
    const builder = {
      select: () => builder,
      insert: (body: unknown) => Object.assign(call, { op: 'insert', body }) && builder,
      update: (body: unknown) => Object.assign(call, { op: 'update', body }) && builder,
      eq: (...args: unknown[]) => Object.assign(call, { eq: args }) && builder,
      maybeSingle: () => {
        calls.push(call)
        return Promise.resolve(replies.shift() ?? { data: null, error: null })
      },
    }
    return builder
  }
  return { sb: { from } as unknown as SupabaseClient, calls }
}
const row = (on: unknown, at = 't1'): Reply => ({ data: { morning_check: on, updated_at: at }, error: null })
const none: Reply = { data: null, error: null }

describe('저절로 점검 켜고 끄기', () => {
  it('AC-20706.1: 줄이 없으면 켜짐이고, 저장된 대로 읽는다', async () => {
    expect(await readMorningOn(fake([none]).sb)).toBe(true)
    expect(await readMorningOn(fake([row(true)]).sb)).toBe(true)
    expect(await readMorningOn(fake([row(false)]).sb)).toBe(false)
  })
  it('AC-20706.3: 읽지 못하거나 모양이 틀리면 던진다(저절로 하지 않는다)', async () => {
    await expect(readMorningOn(fake([{ data: null, error: { code: '42703' } }]).sb)).rejects.toThrow()
    await expect(readMorningOn(fake([row('x')]).sb)).rejects.toThrow()
  })
  it('AC-20706.2: 줄이 있으면 그 칸만 고치고, 없으면 그 칸만 넣는다', async () => {
    const old = fake([row(true), row(false, 't2')])
    await saveMorningOn(old.sb, false)
    expect(old.calls[1]).toEqual({ op: 'update', body: { morning_check: false }, eq: ['updated_at', 't1'] })
    const fresh = fake([none, row(false)])
    await saveMorningOn(fresh.sb, false)
    expect(fresh.calls[1]).toEqual({ op: 'insert', body: { morning_check: false } })
  })
  it('AC-20706.2: 그사이 다른 창이 바꿨으면 다시 읽어 저장하고, 세 번 어긋나거나 막히면 던진다', async () => {
    const moved = fake([row(true), none, row(true, 't2'), row(false, 't3')])
    await saveMorningOn(moved.sb, false)
    expect(moved.calls[3].eq).toEqual(['updated_at', 't2'])
    const raced = fake([none, { data: null, error: { code: '23505' } }, row(true), row(false)])
    await expect(saveMorningOn(raced.sb, false)).resolves.toBeUndefined()
    await expect(saveMorningOn(fake([row(true), { data: null, error: { code: '42501' } }]).sb, false)).rejects.toThrow()
    await expect(saveMorningOn(fake([row(true), none, row(true), none, row(true), none]).sb, false)).rejects.toThrow()
  })
})
