import { afterEach, describe, expect, it } from 'vitest'
import { fakeLoopback, LOOPBACK_NAMES } from './fakeHelper.test.data'
import { canAskLoopback, queryLoopback } from './loopback'

// 크롬 '이 기기의 다른 앱과 서비스 접근'(로컬 네트워크 접근) 허용 상태 알아 오기 (spec helper-direct design.md 5.1, AC-10804.5·AC-10804.6).
// navigator.permissions.query만 부른다 — 묻는 창(request)을 띄우지 않는다. 크롬 판마다 이름이 달라 'loopback-network' → 'local-network-access' 차례로 묻는다

let restore = () => {}
afterEach(() => {
  restore()
  restore = () => {}
})

describe('queryLoopback (AC-10804.5·AC-10804.6)', () => {
  it.each(['granted', 'prompt', 'denied'] as const)("AC-10804.5: 'loopback-network'가 %s면 그 값이고 다음 이름은 묻지 않는다", async (state) => {
    const fake = fakeLoopback(state)
    restore = fake.restore
    await expect(queryLoopback()).resolves.toBe(state)
    expect(fake.query.mock.calls).toEqual([[{ name: 'loopback-network' }]])
    expect(fake.request).not.toHaveBeenCalled()
  })

  it.each(['granted', 'prompt', 'denied'] as const)("AC-10804.5: 'loopback-network'를 모르는 크롬은 'local-network-access'로 묻는다(%s)", async (state) => {
    const fake = fakeLoopback('unsupported', state)
    restore = fake.restore
    await expect(queryLoopback()).resolves.toBe(state)
    expect(fake.query.mock.calls.map(([d]) => d.name)).toEqual([...LOOPBACK_NAMES])
    expect(fake.request).not.toHaveBeenCalled()
  })

  it('AC-10804.5: 두 이름을 모두 모르면(옛 크롬) unknown이다 — 묻는 창 없이 열 수 있다', async () => {
    const fake = fakeLoopback('unsupported')
    restore = fake.restore
    await expect(queryLoopback()).resolves.toBe('unknown')
    expect(fake.query).toHaveBeenCalledTimes(2)
    expect(fake.request).not.toHaveBeenCalled()
  })

  it('AC-10804.5: 답의 state가 정해 둔 셋이 아니면 다음 이름을 보고, 끝내 모르면 unknown이다', async () => {
    const query = async (d: { name: string }) => ({ state: d.name === 'loopback-network' ? 'weird' : 'granted' })
    Object.defineProperty(globalThis.navigator, 'permissions', { configurable: true, value: { query } })
    restore = () => void Reflect.deleteProperty(globalThis.navigator, 'permissions')
    await expect(queryLoopback()).resolves.toBe('granted')
    Object.defineProperty(globalThis.navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: 'weird' }) } })
    await expect(queryLoopback()).resolves.toBe('unknown')
  })

  it('AC-10804.5: query가 그 자리에서 던져도(약속이 아님) 다음 이름으로 넘어간다', async () => {
    const query = (d: { name: string }) => {
      if (d.name === 'loopback-network') throw new TypeError('가짜: 모르는 이름')
      return Promise.resolve({ state: 'denied' })
    }
    Object.defineProperty(globalThis.navigator, 'permissions', { configurable: true, value: { query } })
    restore = () => void Reflect.deleteProperty(globalThis.navigator, 'permissions')
    await expect(queryLoopback()).resolves.toBe('denied')
  })

  it('AC-10804.5: Permissions API가 아예 없는 브라우저는 null이다(허용을 알 길이 없어 바로 잇기를 하지 않는다)', async () => {
    expect(canAskLoopback()).toBe(false)
    await expect(queryLoopback()).resolves.toBeNull()
  })

  it('AC-10804.5: Permissions API가 있으면 canAskLoopback은 참이다', () => {
    const fake = fakeLoopback('prompt')
    restore = fake.restore
    expect(canAskLoopback()).toBe(true)
    expect(fake.query).not.toHaveBeenCalled()
  })
})
