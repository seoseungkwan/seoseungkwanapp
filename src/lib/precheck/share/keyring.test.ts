import { expect, it } from 'vitest'
import type { ShareHead } from '@/types/claimShare'
import { createKeyring, type KeyAsk } from './keyring'

// 병원 열쇠를 여는 차례(specs/claim-share design.md 5절 shareKey). 청구 Worker와 환자 Worker가 같이 쓴다(specs/account-share design.md 2절). 줄은 지어낸 값이다

const MONTH = '2026-10'
const memos = (count = 30) => ({ version: 1, truncated: false, rows: [0, 1, 2, 3].flatMap((week) => Array.from({ length: count }, (_, n) => ({ v: `V${week}-${n}`, p: `P${n}`, d: `${MONTH}-${String(week * 7 + 1 + (n % 7)).padStart(2, '0')}`, m: '가짜 글' }))) })
const ask = (over: Partial<KeyAsk>): KeyAsk => ({ head: null, target: MONTH, id: null, month: null, ...over })

it('AC-20902.1: 처음이면 달을 달라 하고, 새 머리를 만들며, 같은 비트를 읽은 다른 쪽은 그 머리를 연다. 비트가 다르면 못 연다', async () => {
  const changes: string[] = []
  const a = createKeyring({ read: async () => memos(), changed: () => changes.push('a') })
  expect(await a.answer(ask({}))).toEqual({ ok: false, need: MONTH })
  const made = await a.answer(ask({ id: 'x', month: MONTH }))
  const head = made.start as ShareHead
  expect(Object.keys(head.wraps)).toEqual(['2026-10/1', '2026-10/2', '2026-10/3', '2026-10/4'])
  expect(await a.answer(ask({ head }))).toEqual({ ok: true, kid: head.kid })
  expect(a.key()?.kid).toBe(head.kid)
  expect(changes).toEqual(['a'])

  const b = createKeyring({ read: async () => memos(), changed: () => {} })
  expect(await b.answer(ask({ head }))).toEqual({ ok: false, need: MONTH })
  expect(await b.answer(ask({ head, id: 'x', month: MONTH }))).toEqual({ ok: true, kid: head.kid })
  expect(await b.key()!.itemOf('f|1')).toBe(await a.key()!.itemOf('f|1'))

  const other = createKeyring({ read: async () => memos(31), changed: () => {} })
  expect(await other.answer(ask({ head, id: 'x', month: MONTH }))).toEqual({ ok: false, why: 'key' })
  expect(other.key()).toBeNull()
  expect(await createKeyring({ read: async () => memos(10), changed: () => {} }).answer(ask({ id: 'x', month: MONTH }))).toEqual({ ok: false, why: 'few' })
  expect(await createKeyring({ read: async () => null, changed: () => {} }).answer(ask({ id: 'x', month: MONTH }))).toEqual({ ok: false, why: 'bad' })
})
