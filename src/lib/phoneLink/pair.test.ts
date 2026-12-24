import { describe, expect, it } from 'vitest'
import { makeEcdh, publicOf } from '@/lib/phoneMemo/crypto'
import { PhoneLinkError } from './errors'
import { createPhoneKeys, type KeyBox } from './keys'
import { checkPair, endPair, joinPhone, type PairServer } from './pair'
import type { LinkRow, LinkState } from './server'

// 폰 한 대로 여러 병원(specs/phone-erp-uis REQ-20008, design.md 6-1). 짝 하나의 시험은 keys.test.ts에 있다.
// 시험 값은 모두 지어낸 것이다

const BIT = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const UIS = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const NEXT = '1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e'
const COMMIT = 'MeOKbG1aSgVx0nFDX6v4NshGh6BArYpAbDurCF4rtI0='

function memoryBox() {
  const map = new Map<string, unknown>()
  const box: KeyBox = {
    all: async () => [...map.values()].map((row) => structuredClone(row)),
    get: async (slot) => structuredClone(map.get(slot)),
    put: async (row) => void map.set(row.role, structuredClone(row)),
    del: async (slot) => void map.delete(slot),
  }
  return { box, map }
}

/** 서버 흉내: 로그인한 병원의 짝 줄만 보인다(RLS). 남의 줄은 없는 것과 같다 */
function clinics(owners: Record<string, string>) {
  const states = new Map<string, LinkState>(Object.keys(owners).map((link) => [link, 'on']))
  const offs: string[] = []
  let me = ''
  let waiting: string | null = null
  const mine = (link: string) => owners[link] === me
  const server: PairServer = {
    open: async () => NEXT,
    findWaiting: async () => (waiting === null ? null : { id: waiting, pcCommit: COMMIT }),
    join: async () => true,
    readLink: async (link) =>
      mine(link) && states.has(link)
        ? ({ state: states.get(link)!, pcKey: null, pcNonce: null, phoneKey: null, signKey: null, label: null, pairedAt: null, pcSeen: null, phoneSeen: null } satisfies LinkRow)
        : null,
    off: async (link) => {
      if (!mine(link)) return false
      offs.push(link)
      states.set(link, 'off')
      return true
    },
  }
  return { server, states, offs, login: (name: string) => void (me = name), wait: (link: string | null) => void (waiting = link) }
}

/** 비트 병원 · 의사랑 병원과 차례로 짝지은 폰 */
async function phone() {
  const { box, map } = memoryBox()
  const keys = createPhoneKeys(box)
  const at = clinics({ [BIT]: '비트 병원', [UIS]: '의사랑 병원', [NEXT]: '비트 병원' })
  const deps = { keys, server: at.server }
  const pcKey = await publicOf((await makeEcdh()).publicKey)
  async function pair(clinic: string, link: string) {
    at.login(clinic)
    at.wait(link)
    const { draft } = await joinPhone(deps, '내 폰')
    return keys.finishPhone(draft, link, pcKey)
  }
  await pair('비트 병원', BIT)
  const links = async () => (await keys.phones()).map(({ link }) => link).sort()
  return { keys, map, at, deps, pair, links }
}

describe('REQ-20008 폰 한 대로 여러 병원', () => {
  it('AC-20008.1: 다른 병원 계정에서 짝을 지어도 앞 병원의 짝은 서버와 폰에 그대로 남는다', async () => {
    const p = await phone()
    p.at.login('의사랑 병원')
    expect((await checkPair(p.deps, 'phone'))?.row ?? null).toBeNull()
    await p.pair('의사랑 병원', UIS)
    expect(await p.links()).toEqual([BIT, UIS].sort())
    expect(p.at.offs).toEqual([])
  })

  it('AC-20008.2: 계정을 바꾸면 다시 짝짓지 않고 그 병원의 짝을 준다', async () => {
    const p = await phone()
    await p.pair('의사랑 병원', UIS)
    for (const [clinic, link] of [['비트 병원', BIT], ['의사랑 병원', UIS], ['비트 병원', BIT]] as const) {
      p.at.login(clinic)
      expect(await checkPair(p.deps, 'phone')).toMatchObject({ record: { link }, row: { state: 'on' } })
    }
    p.at.login('다른 병원')
    expect((await checkPair(p.deps, 'phone'))?.row ?? null).toBeNull()
    expect(await p.links()).toEqual([BIT, UIS].sort())
  })

  it('AC-20008.3: 같은 병원에서 짝을 새로 지으면 그 병원의 앞 짝만 끊고 지운다', async () => {
    const p = await phone()
    await p.pair('의사랑 병원', UIS)
    await p.pair('비트 병원', NEXT)
    expect(p.at.offs).toEqual([BIT])
    expect(await p.links()).toEqual([UIS, NEXT].sort())
    expect(await checkPair(p.deps, 'phone')).toMatchObject({ record: { link: NEXT } })
  })

  it('AC-20008.3: [연결 끊기]와 PC에서 끊음은 그 병원의 짝만 지운다', async () => {
    const p = await phone()
    await p.pair('의사랑 병원', UIS)
    p.at.states.set(BIT, 'off')
    p.at.login('비트 병원')
    expect(await checkPair(p.deps, 'phone')).toBeNull()
    expect(await p.links()).toEqual([UIS])
    await p.pair('비트 병원', NEXT)
    p.at.login('의사랑 병원')
    await endPair(p.deps, 'phone', UIS)
    expect(p.at.offs).toEqual([UIS])
    expect(await p.links()).toEqual([NEXT])
  })

  it('AC-20008.3: 서버를 못 읽으면 어느 병원 것인지 모르므로 아무 짝도 지우지 않는다', async () => {
    const p = await phone()
    await p.pair('의사랑 병원', UIS)
    const down = { ...p.at.server, readLink: async () => Promise.reject(new PhoneLinkError()) }
    await expect(joinPhone({ keys: p.keys, server: down }, '내 폰')).rejects.toMatchObject({ code: 'E-PHONE-LINK' })
    await expect(checkPair({ keys: p.keys, server: down }, 'phone')).rejects.toMatchObject({ code: 'E-PHONE-LINK' })
    expect(await p.links()).toEqual([BIT, UIS].sort())
  })

  it('AC-20008.3: 짝을 보다 뒤에서 서버를 못 읽어도 앞에서 본 이 병원의 짝을 지우지 않는다', async () => {
    const p = await phone()
    await p.pair('의사랑 병원', UIS)
    p.at.login('비트 병원')
    let reads = 0
    const flaky = { ...p.at.server, readLink: async (link: string) => (++reads === 1 ? p.at.server.readLink(link) : Promise.reject(new PhoneLinkError())) }
    await expect(joinPhone({ keys: p.keys, server: flaky }, '내 폰')).rejects.toMatchObject({ code: 'E-PHONE-LINK' })
    expect(await p.links()).toEqual([BIT, UIS].sort())
    expect(p.at.offs).toEqual([])
  })

  it('AC-20008.4: 이 판 앞에 지은 짝(phone 한 줄)은 그 자리에서 그대로 쓰고, 자동 승인은 짝마다 따로 남는다', async () => {
    const p = await phone()
    expect([...p.map.keys()]).toEqual(['phone'])
    await p.pair('의사랑 병원', UIS)
    expect([...p.map.keys()].sort()).toEqual(['phone', `phone:${UIS}`])
    expect(await p.keys.setAuto(UIS, 7)).toBe(true)
    expect(await p.keys.load('phone', UIS)).toMatchObject({ role: 'phone', link: UIS, auto: 7 })
    expect(await p.keys.load('phone', BIT)).not.toHaveProperty('auto')
    expect([...p.map.keys()].sort()).toEqual(['phone', `phone:${UIS}`])
  })
})
