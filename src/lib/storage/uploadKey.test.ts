import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { claimUploadKey, hashUploadKey, issueUploadKey, newUploadKey, uploadKeyAlive } from './uploadKey'

// 올리기 열쇠 만들기 · 해시 · 발급 (specs/quiet-upload REQ-18204). 실제 Supabase에 붙지 않는다. 권한은 supabase/quietUpload.rls.test.ts가 증명한다
const HASH = 'c'.repeat(64)
const MARK = 'd'.repeat(64)
const clientOf = (reply: { data: unknown; error: unknown } | Error) => ({ rpc: vi.fn(() => (reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply))) }) as never

describe('올리기 열쇠', () => {
  it('AC-18204.1: 열쇠는 무작위 32바이트의 16진수 64자이고, 서버로 가는 것은 그 SHA-256이다', async () => {
    const keys = new Set(Array.from({ length: 20 }, () => newUploadKey()))
    expect(keys.size).toBe(20)
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{64}$/)
    const [key] = [...keys]
    expect(await hashUploadKey(key!)).toBe(createHash('sha256').update(key!).digest('hex'))
  })

  it('AC-18204.1: 발급과 살아 있나는 종류 · 해시 · 비트 표시만 보낸다', async () => {
    const issue = clientOf({ data: true, error: null })
    expect(await issueUploadKey('bit', HASH, MARK, { client: issue })).toBe(true)
    expect((issue as { rpc: ReturnType<typeof vi.fn> }).rpc.mock.calls).toEqual([['issue_upload_key', { p_kind: 'bit', p_key_hash: HASH, p_bit_mark: MARK }]])
    const alive = clientOf({ data: false, error: null })
    expect(await uploadKeyAlive('bit', HASH, { client: alive })).toBe(false)
    expect((alive as { rpc: ReturnType<typeof vi.fn> }).rpc.mock.calls).toEqual([['upload_key_alive', { p_kind: 'bit', p_key_hash: HASH }]])
  })

  it('AC-18204.2: 거절 · 끊김 · 이상한 답은 모두 던진다(발급된 것으로 보지 않는다). 서버 글은 옮기지 않는다', async () => {
    for (const reply of [{ data: null, error: { code: '42501', message: 'secret detail' } }, { data: 'true', error: null }, new Error('secret detail')]) {
      await expect(issueUploadKey('bit', HASH, null, { client: clientOf(reply) })).rejects.toThrow(/^(?!.*secret)/)
      await expect(uploadKeyAlive('bit', HASH, { client: clientOf(reply) })).rejects.toThrow(/^(?!.*secret)/)
    }
  })

  it('AC-18207.1: 첫 열쇠는 비트 표시 · 해시 · 날 줄만 로그인 세션 없이 보내고, 참거짓 말고는 던진다', async () => {
    const days = [{ day: '2026-12-21', visits: 50, new_patients: 4, total: 1000 }]
    const client = clientOf({ data: true, error: null })
    expect(await claimUploadKey(MARK, HASH, days, { client })).toBe(true)
    expect((client as { rpc: ReturnType<typeof vi.fn> }).rpc.mock.calls).toEqual([['claim_upload_key', { p_bit_mark: MARK, p_key_hash: HASH, p_days: days }]])
    for (const reply of [{ data: null, error: { code: '22023' } }, { data: null, error: null }, new Error('secret detail')])
      await expect(claimUploadKey(MARK, HASH, days, { client: clientOf(reply) })).rejects.toThrow(/^(?!.*secret)/)
  })
})
