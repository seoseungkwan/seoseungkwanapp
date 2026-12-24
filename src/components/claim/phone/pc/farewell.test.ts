import { describe, expect, it, vi } from 'vitest'
import type { LinkRow } from '@/lib/phoneLink/server'
import { endOldPairs, FAREWELL_MS } from './farewell'

// 늘 연결을 켠 뒤 이 브라우저에 남은 청구 탭 짝 정리(specs/phone-always AC-19704.5 · AC-19706.2). 서버 · 열쇠는 가짜다

const row = (over: Partial<LinkRow> = {}): LinkRow => ({ state: 'on', pcSeen: null, phoneSeen: '2026-12-24T00:00:00.000Z', pcKey: null, pcNonce: null, phoneKey: null, signKey: null, label: '폰', pairedAt: null, ...over })

function setup(rows: Record<string, LinkRow | null | 'fail'>) {
  let time = 0
  const left = new Set(Object.keys(rows))
  const ended: string[] = []
  const keys = {
    pcs: vi.fn(async () => [...left].map((link) => ({ link }))),
    load: vi.fn(async (_role: string, link: string) => (left.has(link) ? { role: 'pc', link } : null)),
    drop: vi.fn(async (_role: string, link: string) => void left.delete(link)),
  }
  const server = {
    readLink: vi.fn(async (link: string) => {
      const now = rows[link]
      if (now === 'fail') throw new Error('E-PHONE-LINK')
      return now
    }),
    off: vi.fn(async (link: string) => {
      ended.push(link)
      return true
    }),
  }
  /** 쉴 때마다 할 일(몇 번째 쉼인지) */
  let onWait: (n: number) => void = () => {}
  let waits = 0
  let live = true
  const run = () =>
    endOldPairs({
      keys: keys as never,
      server: server as never,
      alive: () => live,
      wait: async (ms) => {
        time += ms
        onWait(++waits)
      },
      now: () => time,
    })
  return { rows, left, ended, keys, server, run, time: () => time, waits: () => waits, eachWait: (fn: (n: number) => void) => void (onWait = fn), leave: () => void (live = false) }
}

describe('AC-19704.5 · AC-19706.2 남은 짝 정리', () => {
  it('AC-19706.2: 폰이 마지막 글(bye)을 읽고 스스로 끊으면 이 브라우저 열쇠만 지운다', async () => {
    const h = setup({ a: row() })
    h.eachWait((n) => {
      if (n === 2) h.rows.a = row({ state: 'off' })
    })
    await h.run()
    expect([...h.left]).toEqual([])
    expect(h.ended).toEqual([])
  })

  it('AC-19704.5: 옛 폰 화면은 스스로 끊지 않는다: 연락이 온 뒤 조금 있다가 끊는다', async () => {
    const h = setup({ a: row() })
    h.eachWait((n) => {
      if (n === 1) h.rows.a = row({ phoneSeen: '2026-12-24T00:00:05.000Z' })
    })
    await h.run()
    expect(h.ended).toEqual(['a'])
    expect([...h.left]).toEqual([])
    expect(h.time()).toBeLessThan(60_000)
  })

  it('AC-19704.5: 닫아 둔 폰은 10분까지 기다렸다 끊는다(그동안 열면 시안 ⑥을 본다)', async () => {
    const h = setup({ a: row(), b: row({ state: 'off' }) })
    await h.run()
    expect(h.ended).toEqual(['a'])
    expect([...h.left]).toEqual([])
    expect(h.time()).toBeGreaterThanOrEqual(FAREWELL_MS)
  })

  it('기다리던 짝(아직 잇지 않음)은 바로 끊는다', async () => {
    const h = setup({ a: row({ state: 'wait' }) })
    await h.run()
    expect(h.ended).toEqual(['a'])
    expect(h.waits()).toBe(0)
  })

  it('서버를 못 읽으면 다음에 다시 보고, 줄이 안 보이면(관리자 보는 중) 그대로 둔다. 화면을 떠나면 멈춘다', async () => {
    const h = setup({ a: 'fail', b: null })
    h.eachWait((n) => {
      if (n === 3) h.leave()
    })
    await h.run()
    expect(h.waits()).toBe(3)
    expect([...h.left]).toEqual(['a', 'b'])
    expect(h.ended).toEqual([])
  })
})
