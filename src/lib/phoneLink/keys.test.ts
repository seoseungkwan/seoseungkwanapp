import { afterEach, describe, expect, it, vi } from 'vitest'
import { fromB64, isPublicKey, makeEcdh, openSealed, pairCode, pcCommit, publicOf, seal, signApproval, verifyApproval } from '@/lib/phoneMemo/crypto'
import { PhoneLinkError } from './errors'
import { createPhoneKeys, indexedDbBox, type KeyBox } from './keys'
import { checkPair, checkReveal, endPair, joinPhone, REVEAL_MS, startPc, type PairServer, type PhoneJoin } from './pair'
import type { LinkRow } from './server'

// 시험 값은 모두 지어낸 것이다(design.md 2-2와 같은 짝 id · 열쇠 · 한 번 값)
const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const OLD_LINK = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const PC_KEY = 'BBucq/11jWcdzfH7NgjJvNRYU/oVDnJZdsGc8z8m2ot2Bt89gKX1Xg225rW1b6W42ncUgoqJX0hkXDaRsfiLe60='
const PHONE_KEY = 'BCAbS4Xn4LEntEdornC0ZYOI9BpzzVuTGyY/WV3yLAh1XqA1VEYKsb1+VbJL6mQoVB0TPQMF/0vQLhcejdxHcRk='
const SIGN_KEY = 'BGq3xxVuhrvOcp6uSwI7BUX+yGOEbgLbwwkgLPMNVSfMRxgbEZiAsV004bCnwecw8r746IGHq8Fvna6q6I1YIaI='
const PC_NONCE = 'AAECAwQFBgcICQoLDA0ODw=='
const COMMIT = 'MeOKbG1aSgVx0nFDX6v4NshGh6BArYpAbDurCF4rtI0='
const NONCE = /^[A-Za-z0-9+/]{22}==$/
const NOW = Date.parse('2026-12-23T01:00:00.000Z')

/** IndexedDB처럼 넣고 꺼낼 때 structured clone을 하는 메모리 상자 */
function memoryBox() {
  const map = new Map<string, unknown>()
  const box: KeyBox = {
    async all() {
      return [...map.values()].map((row) => structuredClone(row))
    },
    async get(role) {
      return map.has(role) ? structuredClone(map.get(role)) : undefined
    },
    async put(record) {
      map.set(record.role, structuredClone(record))
    },
    async del(role) {
      map.delete(role)
    },
  }
  return { box, map }
}
/** 체험판처럼 저장소가 던지는 상자 */
const refused = () => Promise.reject(new TypeError('체험판에서는 바깥으로 나가지 않아요: indexedDB'))
const brokenBox: KeyBox = { get: refused, all: refused, put: refused, del: refused }

const codeOf = (run: Promise<unknown>) => run.then(() => 'ok', (error: unknown) => (error instanceof PhoneLinkError ? error.code : 'other'))
/** 꺼내 보려 하면 거절되나(꺼낼 수 없는 열쇠) */
const exportRefused = (key: CryptoKey, format: 'pkcs8' | 'raw') => crypto.subtle.exportKey(format, key).then(() => false, () => true)
/** 기록 안의 글자 값을 모두 모은다(CryptoKey는 글자가 아니다) */
const textsOf = (value: unknown): string[] => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(textsOf) : [])

afterEach(() => vi.unstubAllGlobals())

describe('AC-19103.1 열쇠는 꺼낼 수 없는 WebCrypto 열쇠로 그 브라우저에만 둔다', () => {
  it('AC-19103.1 · AC-19102.5: PC 열쇠는 꺼낼 수 없는 ECDH 비밀 열쇠이고 한 번 값(무작위 16바이트 base64 24자)도 함께 만든다. 밖으로 줄 수 있는 글자는 공개 열쇠 · 한 번 값뿐이다', async () => {
    const { box, map } = memoryBox()
    const keys = createPhoneKeys(box)
    const draft = await keys.makePc()
    expect(isPublicKey(draft.pcKey)).toBe(true)
    expect(draft.pcNonce).toMatch(NONCE)
    expect(fromB64(draft.pcNonce)).toHaveLength(16)
    expect((await keys.makePc()).pcNonce).not.toBe(draft.pcNonce)
    expect(draft.ecdh.type).toBe('private')
    expect(draft.ecdh.extractable).toBe(false)
    expect(await exportRefused(draft.ecdh, 'pkcs8')).toBe(true)

    const wait = await keys.waitPc(draft, LINK)
    expect(wait).toMatchObject({ role: 'pc', stage: 'wait', link: LINK, pcKey: draft.pcKey, pcNonce: draft.pcNonce })
    const stored = map.get('pc') as Record<string, unknown>
    expect(stored.ecdh).toBeInstanceOf(CryptoKey)
    expect((stored.ecdh as CryptoKey).extractable).toBe(false)
    // 저장된 기록의 글자는 짝 id · 공개 열쇠 · 한 번 값뿐이다(비밀 열쇠는 글자로 꺼내지지 않는다). 한 번 값은 비밀 열쇠와 같은 곳(IndexedDB)에 둔다
    expect(textsOf(stored).sort()).toEqual(['pc', LINK, draft.pcKey, draft.pcNonce, 'wait'].sort())
    expect(JSON.stringify(stored)).not.toMatch(/"d"|pkcs8|jwk/)

    const loaded = await keys.load('pc', LINK)
    expect(loaded?.stage).toBe('wait')
    expect(loaded).toMatchObject({ pcKey: draft.pcKey, pcNonce: draft.pcNonce })
    expect(loaded?.ecdh).toBeInstanceOf(CryptoKey)
  })

  it('AC-19103.1: 폰 열쇠(ECDH · ECDSA 서명)도 꺼낼 수 없고, 짝이 되면 두 쪽이 각자 같은 잠금 열쇠(꺼낼 수 없음)를 만들어 둔다', async () => {
    const pcSide = memoryBox()
    const phoneSide = memoryBox()
    const pc = createPhoneKeys(pcSide.box)
    const phone = createPhoneKeys(phoneSide.box)

    const wait = await pc.waitPc(await pc.makePc(), LINK)
    const { draft, dropped } = await phone.makePhone()
    expect(dropped).toBeNull()
    expect(isPublicKey(draft.phoneKey) && isPublicKey(draft.signKey)).toBe(true)
    expect(draft.phoneKey).not.toBe(draft.signKey)
    for (const key of [draft.ecdh, draft.sign]) {
      expect(key.type).toBe('private')
      expect(key.extractable).toBe(false)
      expect(await exportRefused(key, 'pkcs8')).toBe(true)
    }

    const pcOn = await pc.finishPc(wait, { phoneKey: draft.phoneKey, signKey: draft.signKey, label: '내 폰', pairedAt: '2026-12-23T01:00:00.000Z' })
    const phoneOn = await phone.finishPhone(draft, LINK, wait.pcKey)
    expect(pcOn).toMatchObject({ role: 'pc', stage: 'on', link: LINK, label: '내 폰', phoneKey: draft.phoneKey, signKey: draft.signKey })
    expect(phoneOn).toMatchObject({ role: 'phone', stage: 'on', link: LINK, pcKey: wait.pcKey })

    const pcKeys = await pc.load('pc', LINK)
    const phoneKeys = await phone.load('phone')
    if (pcKeys?.stage !== 'on' || !phoneKeys) throw new Error('짝이 저장되지 않았다')
    for (const key of [pcKeys.key, phoneKeys.key]) {
      expect(key.type).toBe('secret')
      expect(key.algorithm.name).toBe('AES-GCM')
      expect(key.extractable).toBe(false)
      expect(await exportRefused(key, 'raw')).toBe(true)
    }
    // PC가 잠근 글을 폰이 푼다 · 폰 서명은 폰 서명 공개 열쇠로 확인된다
    const sealed = await seal(pcKeys.key, LINK, 'pc', { k: 'state', period: null, institution: '12345678', ready: true })
    expect(await openSealed(phoneKeys.key, LINK, 'pc', sealed)).toEqual({ k: 'state', period: null, institution: '12345678', ready: true })
    const approval = { link: LINK, institution: '12345678', at: '1766400000000', nonce: 'AAECAwQFBgcICQoLDA0ODw==', all: [`${'a'.repeat(64)}:${'b'.repeat(64)}`] }
    expect(await verifyApproval(phoneKeys.signKey, approval, await signApproval(phoneKeys.sign, approval))).toBe(true)
    // 저장된 글자는 짝 id · 공개 열쇠 · 이름 · 때뿐이다(짝이 된 뒤에는 한 번 값을 두지 않는다)
    expect(textsOf(pcSide.map.get('pc')).every((text) => [LINK, wait.pcKey, draft.phoneKey, draft.signKey, '내 폰', '2026-12-23T01:00:00.000Z', 'pc', 'on'].includes(text))).toBe(true)
    expect(pcSide.map.get('pc')).not.toHaveProperty('pcNonce')
    expect(textsOf(phoneSide.map.get('phone')).every((text) => [LINK, wait.pcKey, draft.phoneKey, draft.signKey, 'phone', 'on'].includes(text))).toBe(true)
  })

  it('AC-19103.1: 꺼낼 수 있는 열쇠 · 글자 열쇠 · 다른 모양의 기록은 없는 것으로 본다', async () => {
    const { box, map } = memoryBox()
    const keys = createPhoneKeys(box)
    const loose = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
    const pcKey = await publicOf(loose.publicKey)
    const pcNonce = PC_NONCE
    map.set('pc', { role: 'pc', stage: 'wait', link: LINK, ecdh: loose.privateKey, pcKey, pcNonce })
    expect(await keys.load('pc', LINK)).toBeNull()
    map.set('pc', { role: 'pc', stage: 'wait', link: LINK, ecdh: 'secret', pcKey, pcNonce })
    expect(await keys.load('pc', LINK)).toBeNull()
    map.set('pc', { role: 'pc', stage: 'wait', link: LINK.toUpperCase(), ecdh: (await makeEcdh()).privateKey, pcKey, pcNonce })
    expect(await keys.load('pc', LINK)).toBeNull()
    map.set('phone', { role: 'pc', stage: 'wait', link: LINK, ecdh: (await makeEcdh()).privateKey, pcKey, pcNonce })
    expect(await keys.load('phone')).toBeNull()
    map.delete('phone') // 진짜 상자는 줄 이름이 role이라 이런 줄이 생기지 않는다
    // 기다리는 PC 짝에 한 번 값이 없거나 모양이 틀리면 없는 것이다
    const ecdh = (await makeEcdh()).privateKey
    for (const bad of [undefined, '', PC_NONCE.slice(1), `${PC_NONCE.slice(0, 22)}A=`, COMMIT, 16]) {
      map.set('pc', { role: 'pc', stage: 'wait', link: LINK, ecdh, pcKey, pcNonce: bad })
      expect(await keys.load('pc', LINK), String(bad)).toBeNull()
    }
    map.set('pc', { role: 'pc', stage: 'wait', link: LINK, ecdh, pcKey, pcNonce })
    expect(await keys.load('pc', LINK)).toMatchObject({ stage: 'wait', pcNonce })
  })

  it('AC-19103.1: 저장소를 못 쓰면(체험판 · IndexedDB 없음) 읽기는 없음이고 저장은 E-PHONE-LINK로 거절된다', async () => {
    const broken = createPhoneKeys(brokenBox)
    expect(await broken.load('pc', LINK)).toBeNull()
    expect(await broken.load('phone')).toBeNull()
    const draft = await broken.makePc()
    expect(await codeOf(broken.waitPc(draft, LINK))).toBe('E-PHONE-LINK')
    expect(await codeOf(broken.drop('pc', LINK))).toBe('E-PHONE-LINK')
    // 폰은 앞 짝을 읽지 못해도(없음) 새 열쇠는 만들고, 저장할 때 거절된다
    const made = await broken.makePhone()
    expect(made.dropped).toBeNull()
    expect(await codeOf(broken.finishPhone(made.draft, LINK, draft.pcKey))).toBe('E-PHONE-LINK')

    // 진짜 IndexedDB 상자: 이 시험 환경(node)에는 IndexedDB가 없다
    const none = createPhoneKeys(indexedDbBox())
    expect(await none.load('phone')).toBeNull()
    expect(await codeOf(none.waitPc(draft, LINK))).toBe('E-PHONE-LINK')
    // 체험판은 indexedDB.open이 던진다(lib/demo/install.ts)
    vi.stubGlobal('indexedDB', {
      open: () => {
        throw new TypeError('체험판에서는 바깥으로 나가지 않아요: indexedDB')
      },
    })
    const demo = createPhoneKeys(indexedDbBox())
    expect(await demo.load('pc', LINK)).toBeNull()
    expect(await codeOf(demo.waitPc(draft, LINK))).toBe('E-PHONE-LINK')
  })

  it('AC-19103.1: 짝 id가 uuid 모양이 아니거나 상대 공개 열쇠가 틀리면 저장하지 않는다', async () => {
    const { box, map } = memoryBox()
    const keys = createPhoneKeys(box)
    const draft = await keys.makePc()
    expect(await codeOf(keys.waitPc(draft, 'not-a-link'))).toBe('E-PHONE-LINK')
    expect(await codeOf(keys.waitPc({ ...draft, pcNonce: 'short' }, LINK))).toBe('E-PHONE-LINK')
    expect(map.has('pc')).toBe(false)
    const wait = await keys.waitPc(draft, LINK)
    expect(await codeOf(keys.finishPc(wait, { phoneKey: 'BAD', signKey: draft.pcKey, label: '내 폰' }))).toBe('E-PHONE-BAD')
    expect((map.get('pc') as { stage: string }).stage).toBe('wait')
  })
})

describe('AC-19103.2 · AC-19103.3 열쇠 지우기', () => {
  it('AC-19103.2: 지우면(drop) 다음에 볼 때 그 짝 열쇠가 없다', async () => {
    const { box, map } = memoryBox()
    const keys = createPhoneKeys(box)
    await keys.waitPc(await keys.makePc(), LINK)
    await keys.drop('pc', LINK)
    expect(map.has('pc')).toBe(false)
    expect(await keys.load('pc', LINK)).toBeNull()
  })

  it('AC-19103.3: 폰에서 짝을 새로 지으면 앞 짝 열쇠를 지우고 그 짝 id를 알려 준다(폰 하나에 PC 하나)', async () => {
    const { box, map } = memoryBox()
    const keys = createPhoneKeys(box)
    const first = await keys.makePhone()
    const pc = (await makeEcdh()).publicKey
    await keys.finishPhone(first.draft, OLD_LINK, await publicOf(pc))
    expect(map.has('phone')).toBe(true)
    const second = await keys.makePhone()
    expect(second.dropped).toBe(OLD_LINK)
    expect(map.has('phone')).toBe(false)
    expect(second.draft.phoneKey).not.toBe(first.draft.phoneKey)
  })
})

/** 서버 말 가짜: 부른 것을 적는다 */
function fakeServer(over: Partial<PairServer> = {}) {
  const calls: { name: string; args: unknown[] }[] = []
  const note =
    <A extends unknown[], R>(name: string, run: (...args: A) => Promise<R>) =>
    (...args: A) => {
      calls.push({ name, args })
      return run(...args)
    }
  const base: PairServer = {
    open: async () => LINK,
    findWaiting: async () => null,
    join: async () => true,
    readLink: async () => null,
    off: async () => true,
  }
  const parts = { ...base, ...over }
  const server: PairServer = {
    open: note('open', parts.open),
    findWaiting: note('findWaiting', parts.findWaiting),
    join: note('join', parts.join),
    readLink: note('readLink', parts.readLink),
    off: note('off', parts.off),
  }
  return { server, calls }
}
const row = (state: LinkRow['state'], pcKey: string | null = null, pcNonce: string | null = null): LinkRow => ({ state, pcKey, pcNonce, phoneKey: null, signKey: null, label: null, pairedAt: null, pcSeen: null, phoneSeen: null })
/** 서버로 간 인자가 공개 열쇠 · PC 잠금 값 · 짝 id · 폰 이름뿐인가 */
const onlyPublic = (calls: { args: unknown[] }[], label = '내 폰') =>
  calls.flatMap((call) => call.args).every((arg) => typeof arg === 'string' && (isPublicKey(arg) || /^[A-Za-z0-9+/]{43}=$/.test(arg) || UUID.test(arg) || arg === label))

describe('AC-19104.4 폰이 기다리는 PC 짝에 열쇠를 넣는다', () => {
  it('AC-19104.4: [이 폰 연결]은 그 병원의 기다리는 짝에 공개 열쇠 둘과 폰 이름만 넣고, 그 짝의 PC 잠금 값을 들고 있는다(PC가 열쇠를 드러내기 전이라 아직 숫자가 없다)', async () => {
    const { server, calls } = fakeServer({ findWaiting: async () => ({ id: LINK, pcCommit: COMMIT }) })
    const { box, map } = memoryBox()
    const joined = await joinPhone({ keys: createPhoneKeys(box), server }, '내 폰')
    expect(joined.link).toBe(LINK)
    expect(joined.pcCommit).toBe(COMMIT)
    expect(joined).not.toHaveProperty('code')
    expect(joined).not.toHaveProperty('pcKey')
    expect(calls.map((call) => call.name)).toEqual(['findWaiting', 'join'])
    expect(calls[1].args).toEqual([LINK, joined.draft.phoneKey, joined.draft.signKey, '내 폰'])
    expect(onlyPublic(calls)).toBe(true)
    // PC가 [연결]하기 전에는 이 폰에 아무것도 저장하지 않는다
    expect(map.has('phone')).toBe(false)
  })

  it('AC-19104.4: 기다리는 PC가 없거나 넣기가 거절되면(10분 지남 · 다른 병원) E-PHONE-NO-PC다', async () => {
    const keys = createPhoneKeys(memoryBox().box)
    expect(await codeOf(joinPhone({ keys, server: fakeServer().server }, '내 폰'))).toBe('E-PHONE-NO-PC')
    const late = fakeServer({ findWaiting: async () => ({ id: LINK, pcCommit: COMMIT }), join: async () => false })
    expect(await codeOf(joinPhone({ keys, server: late.server }, '내 폰'))).toBe('E-PHONE-NO-PC')
    const down = fakeServer({
      findWaiting: async () => {
        throw new PhoneLinkError()
      },
    })
    expect(await codeOf(joinPhone({ keys, server: down.server }, '내 폰'))).toBe('E-PHONE-LINK')
  })

  it('AC-19103.3: 앞 짝이 있던 폰은 그 열쇠를 지우고 서버의 앞 짝도 끊는다(off)', async () => {
    const { box, map } = memoryBox()
    const keys = createPhoneKeys(box)
    const first = await keys.makePhone()
    await keys.finishPhone(first.draft, OLD_LINK, await publicOf((await makeEcdh()).publicKey))
    const { server, calls } = fakeServer({ findWaiting: async () => ({ id: LINK, pcCommit: COMMIT }) })
    await joinPhone({ keys, server }, '내 폰')
    expect(calls[0]).toEqual({ name: 'off', args: [OLD_LINK] })
    expect(map.has('phone')).toBe(false)
  })

  it('AC-19103.1 · AC-19101.5: PC [폰 연결하기]는 PC 잠금 값(공개 열쇠 · 한 번 값의 SHA-256)만 보내고 열쇠 · 한 번 값은 보내지 않으며, 받은 짝 id로 기다리는 열쇠를 둔다', async () => {
    const { box } = memoryBox()
    const keys = createPhoneKeys(box)
    const { server, calls } = fakeServer()
    const wait = await startPc({ keys, server })
    expect(calls).toEqual([{ name: 'open', args: [await pcCommit(wait.pcKey, wait.pcNonce)] }])
    expect(JSON.stringify(calls)).not.toContain(wait.pcKey)
    expect(JSON.stringify(calls)).not.toContain(wait.pcNonce)
    expect(onlyPublic(calls)).toBe(true)
    expect(await keys.load('pc', LINK)).toMatchObject({ stage: 'wait', link: LINK, pcKey: wait.pcKey, pcNonce: wait.pcNonce })
  })
})

describe('AC-19104.4 폰은 PC가 드러낸 열쇠가 잠금 값과 맞을 때만 숫자를 낸다', () => {
  /** design.md 2-2 시험 값으로 넣은 짝(폰 열쇠 글자만 시험 값으로 바꿈) */
  async function joinedOf(keys = createPhoneKeys(memoryBox().box)): Promise<PhoneJoin> {
    const { draft } = await keys.makePhone()
    return { link: LINK, pcCommit: COMMIT, draft: { ...draft, phoneKey: PHONE_KEY, signKey: SIGN_KEY } }
  }
  function spyKeys() {
    const keys = createPhoneKeys(memoryBox().box)
    const drop = vi.fn(keys.drop)
    return { keys: { ...keys, drop: drop as unknown as typeof keys.drop }, drop }
  }

  it('AC-19104.4: PC가 아직 드러내지 않았으면(60초 안) 기다린다. 서버를 끊지 않는다', async () => {
    const { keys, drop } = spyKeys()
    const joined = await joinedOf()
    for (const line of [row('meet'), null]) {
      const { server, calls } = fakeServer({ readLink: async () => line })
      expect(await checkReveal({ keys, server }, joined, NOW, NOW + REVEAL_MS - 1)).toEqual({ k: 'wait' })
      expect(calls).toEqual([{ name: 'readLink', args: [LINK] }])
    }
    expect(drop).not.toHaveBeenCalled()
  })

  it('AC-19104.4: 드러낸 PC 열쇠 · 한 번 값의 잠금 값이 넣을 때 본 값과 같으면 그 열쇠로 짝 숫자(design.md 2-2: 888517)를 낸다', async () => {
    const { keys, drop } = spyKeys()
    const joined = await joinedOf()
    for (const state of ['meet', 'on'] as const) {
      const { server, calls } = fakeServer({ readLink: async () => row(state, PC_KEY, PC_NONCE) })
      expect(await checkReveal({ keys, server }, joined, NOW, NOW + 1000)).toEqual({ k: 'code', pcKey: PC_KEY, code: '888517' })
      expect(calls.map((call) => call.name)).toEqual(['readLink'])
    }
    expect(await pairCode(LINK, PC_KEY, PHONE_KEY, SIGN_KEY, PC_NONCE)).toBe('888517')
    expect(drop).not.toHaveBeenCalled()
  })

  it('AC-19104.4: 드러낸 열쇠 · 한 번 값이 잠금 값과 다르면(가운데 서버가 바꿈) 짝을 off로 하고 폰 열쇠를 지우고 E-PHONE-BAD다', async () => {
    const wrong: [string, string][] = [
      [PHONE_KEY, PC_NONCE],
      [PC_KEY, 'AAECAwQFBgcICQoLDA0ODg=='],
    ]
    for (const [pcKey, pcNonce] of wrong) {
      const { keys, drop } = spyKeys()
      const { server, calls } = fakeServer({ readLink: async () => row('meet', pcKey, pcNonce) })
      expect(await codeOf(checkReveal({ keys, server }, await joinedOf(), NOW, NOW + 1000))).toBe('E-PHONE-BAD')
      expect(calls).toEqual([
        { name: 'readLink', args: [LINK] },
        { name: 'off', args: [LINK] },
      ])
      expect(drop).toHaveBeenCalledWith('phone')
    }
    // 서버 끊기가 실패해도 E-PHONE-BAD로 끝나고 열쇠는 지운다
    const { keys, drop } = spyKeys()
    const down = fakeServer({
      readLink: async () => row('meet', PHONE_KEY, PC_NONCE),
      off: async () => {
        throw new PhoneLinkError()
      },
    })
    expect(await codeOf(checkReveal({ keys, server: down.server }, await joinedOf(), NOW, NOW + 1000))).toBe('E-PHONE-BAD')
    expect(drop).toHaveBeenCalledWith('phone')
  })

  it('AC-19104.4: 60초 안에 PC가 드러내지 않으면 짝을 off로 하고 폰 열쇠를 지우고 E-PHONE-NO-PC다. 그새 서버를 못 읽어도 같다', async () => {
    for (const read of [async () => row('meet'), async () => null, async (): Promise<LinkRow | null> => { throw new PhoneLinkError() }]) {
      const { keys, drop } = spyKeys()
      const { server, calls } = fakeServer({ readLink: read })
      expect(await codeOf(checkReveal({ keys, server }, await joinedOf(), NOW, NOW + REVEAL_MS))).toBe('E-PHONE-NO-PC')
      expect(calls.map((call) => call.name)).toEqual(['readLink', 'off'])
      expect(calls[1].args).toEqual([LINK])
      expect(drop).toHaveBeenCalledWith('phone')
    }
    expect(REVEAL_MS).toBe(60_000)
  })

  it('AC-19104.4: 60초 안에 서버를 못 읽으면 E-PHONE-LINK로 알리고 끊지 않는다. 짝이 off면 그대로 알린다', async () => {
    const { keys, drop } = spyKeys()
    const down = fakeServer({
      readLink: async () => {
        throw new PhoneLinkError()
      },
    })
    expect(await codeOf(checkReveal({ keys, server: down.server }, await joinedOf(), NOW, NOW + 1000))).toBe('E-PHONE-LINK')
    expect(down.calls.map((call) => call.name)).toEqual(['readLink'])
    const off = fakeServer({ readLink: async () => row('off') })
    expect(await checkReveal({ keys, server: off.server }, await joinedOf(), NOW, NOW + REVEAL_MS)).toEqual({ k: 'off' })
    expect(off.calls.map((call) => call.name)).toEqual(['readLink'])
    expect(drop).not.toHaveBeenCalled()
  })
})

describe('AC-19103.2 서버가 off이거나 [연결 끊기]면 열쇠를 지운다', () => {
  it('AC-19103.2: 다음에 볼 때 서버 상태가 off면 이 브라우저의 그 짝 열쇠를 지운다. 잠깐 서버를 못 읽으면 지우지 않는다', async () => {
    const { box, map } = memoryBox()
    const keys = createPhoneKeys(box)
    await keys.waitPc(await keys.makePc(), LINK)
    const down = fakeServer({
      readLink: async () => {
        throw new PhoneLinkError()
      },
    })
    expect(await codeOf(checkPair({ keys, server: down.server }, 'pc', LINK))).toBe('E-PHONE-LINK')
    expect(map.has('pc')).toBe(true)
    const meet = await checkPair({ keys, server: fakeServer({ readLink: async () => row('meet') }).server }, 'pc', LINK)
    expect(meet?.row?.state).toBe('meet')
    expect(meet?.record.link).toBe(LINK)
    const off = fakeServer({ readLink: async () => row('off') })
    expect(await checkPair({ keys, server: off.server }, 'pc', LINK)).toBeNull()
    expect(off.calls).toEqual([{ name: 'readLink', args: [LINK] }])
    expect(map.has('pc')).toBe(false)
    expect(await checkPair({ keys, server: off.server }, 'pc', LINK)).toBeNull()
  })

  it('AC-19103.2: [연결 끊기]는 서버 짝을 off로 하고 열쇠를 지운다. 서버가 실패해도 이 브라우저 열쇠는 지운다', async () => {
    const { box, map } = memoryBox()
    const keys = createPhoneKeys(box)
    const made = await keys.makePhone()
    await keys.finishPhone(made.draft, LINK, await publicOf((await makeEcdh()).publicKey))
    const { server, calls } = fakeServer()
    await endPair({ keys, server }, 'phone')
    expect(calls).toEqual([{ name: 'off', args: [LINK] }])
    expect(map.has('phone')).toBe(false)

    await keys.finishPhone(made.draft, LINK, await publicOf((await makeEcdh()).publicKey))
    const down = fakeServer({
      off: async () => {
        throw new PhoneLinkError()
      },
    })
    expect(await codeOf(endPair({ keys, server: down.server }, 'phone'))).toBe('E-PHONE-LINK')
    expect(map.has('phone')).toBe(false)
    // 열쇠가 없으면 서버를 부르지 않는다
    const none = fakeServer()
    await endPair({ keys, server: none.server }, 'phone')
    expect(none.calls).toEqual([])
  })
})

describe('AC-19112.2 PC가 마지막으로 처리한 폰 글 번호(탭을 다시 열어도 옛 글을 다시 처리하지 않게)', () => {
  async function pcOn() {
    const { box, map } = memoryBox()
    const keys = createPhoneKeys(box, () => Date.parse('2026-12-23T01:00:00.000Z'))
    const wait = await keys.waitPc(await keys.makePc(), LINK)
    const phone = await keys.makePhone()
    await keys.finishPc(wait, { phoneKey: phone.draft.phoneKey, signKey: phone.draft.signKey, label: '내 폰' })
    return { keys, map }
  }

  it('AC-19112.2: 짝 기록에 처리한 글 번호를 남기고 다시 읽어도 그 번호다. 더 작은 번호 · 다른 짝 번호로는 줄지 않는다', async () => {
    const { keys, map } = await pcOn()
    expect((await keys.load('pc', LINK))?.stage).toBe('on')
    expect((await keys.load('pc', LINK)) as { read?: number }).not.toHaveProperty('read')
    expect(await keys.markRead(LINK, 105)).toBe(true)
    expect(((await keys.load('pc', LINK)) as { read?: number }).read).toBe(105)
    expect(await keys.markRead(LINK, 101)).toBe(true)
    expect(((await keys.load('pc', LINK)) as { read?: number }).read).toBe(105)
    expect(await keys.markRead(OLD_LINK, 900)).toBe(false)
    expect(((await keys.load('pc', LINK)) as { read?: number }).read).toBe(105)
    // 글 번호는 숫자뿐이다(글자 값은 그대로 짝 id · 공개 열쇠 · 이름 · 때)
    expect(textsOf(map.get('pc')).includes('105')).toBe(false)
  })

  it('AC-19112.2: 기다리는 짝 · 짝 없음에는 남기지 않고, 번호 모양이 틀린 기록은 번호 없이 읽는다. 저장이 안 되면 E-PHONE-LINK', async () => {
    const empty = createPhoneKeys(memoryBox().box)
    expect(await empty.markRead(LINK, 3)).toBe(false)
    const waiting = memoryBox()
    const wait = createPhoneKeys(waiting.box)
    await wait.waitPc(await wait.makePc(), LINK)
    expect(await wait.markRead(LINK, 3)).toBe(false)
    expect(waiting.map.get('pc')).not.toHaveProperty('read')

    const { keys, map } = await pcOn()
    map.set('pc', { ...(map.get('pc') as object), read: -1 })
    expect((await keys.load('pc', LINK))?.stage).toBe('on')
    expect((await keys.load('pc', LINK)) as { read?: number }).not.toHaveProperty('read')
    map.set('pc', { ...(map.get('pc') as object), read: '7' })
    expect((await keys.load('pc', LINK)) as { read?: number }).not.toHaveProperty('read')

    const stored = map.get('pc')
    const broken = createPhoneKeys({ get: async () => structuredClone(stored), all: async () => [structuredClone(stored)], put: refused, del: refused })
    expect(await codeOf(broken.markRead(LINK, 9))).toBe('E-PHONE-LINK')
  })
})

describe('REQ-19116 자동 승인을 폰 짝 기록에 남긴다', () => {
  async function phoneOn() {
    const { box, map } = memoryBox()
    const keys = createPhoneKeys(box)
    const pc = await keys.makePc()
    const { draft } = await keys.makePhone()
    await keys.finishPhone(draft, LINK, pc.pcKey)
    return { keys, map, pc }
  }

  it('AC-19116.1: 새 짝은 꺼짐이고, 켜면 그때의 글 번호가 그 짝 기록에 남고 끄면 없어진다. 다른 짝이면 남기지 않는다', async () => {
    const { keys, map } = await phoneOn()
    expect(await keys.load('phone')).not.toHaveProperty('auto')
    expect(await keys.setAuto(OLD_LINK, 7)).toBe(false)
    expect(map.get('phone')).not.toHaveProperty('auto')
    const before = await keys.load('phone')
    expect(await keys.setAuto(LINK, 7)).toBe(true)
    expect(await keys.load('phone')).toEqual({ ...before, auto: 7 })
    expect(await keys.setAuto(LINK, null)).toBe(true)
    expect(map.get('phone')).not.toHaveProperty('auto')
    expect(await keys.load('phone')).toEqual(before)
  })

  it('AC-19116.1: 짝을 끊거나 새로 지으면 자동 승인도 지워진다', async () => {
    const { keys, pc } = await phoneOn()
    await keys.setAuto(LINK, 7)
    await keys.finishPhone((await keys.makePhone()).draft, LINK, pc.pcKey)
    expect(await keys.load('phone')).not.toHaveProperty('auto')
    await keys.setAuto(LINK, 7)
    await keys.drop('phone')
    expect(await keys.load('phone')).toBeNull()
    expect(await keys.setAuto(LINK, 7)).toBe(false)
    expect(await keys.load('phone')).toBeNull()
  })

  it('AC-19116.1: 글 번호가 아닌 값이 적힌 기록은 꺼짐으로 읽는다. 저장이 안 되면 E-PHONE-LINK', async () => {
    const { keys, map } = await phoneOn()
    for (const auto of ['7', true, 0, -1, 1.5, null]) {
      map.set('phone', { ...(map.get('phone') as object), auto })
      expect(await keys.load('phone')).not.toBeNull()
      expect(await keys.load('phone')).not.toHaveProperty('auto')
    }
    const stored = map.get('phone')
    const broken = createPhoneKeys({ get: async () => structuredClone(stored), all: async () => [structuredClone(stored)], put: refused, del: refused })
    expect(await codeOf(broken.setAuto(LINK, 7))).toBe('E-PHONE-LINK')
  })
})

describe('AC-19118.1 한 PC 브라우저에 기기 여러 대의 짝을 함께 둔다', () => {
  async function pairOn(keys: ReturnType<typeof createPhoneKeys>, link: string, label: string) {
    const wait = await keys.waitPc(await keys.makePc(), link)
    const [ecdh, sign] = await Promise.all([makeEcdh(), makeEcdh()])
    return keys.finishPc(wait, { phoneKey: await publicOf(ecdh.publicKey), signKey: await publicOf(sign.publicKey), label })
  }

  it('AC-19118.1: 기기를 더 이어도 앞 짝의 열쇠 · 처리한 글 번호가 그대로고, 기다리는 짝도 앞 짝을 지우지 않는다', async () => {
    const { box } = memoryBox()
    const keys = createPhoneKeys(box)
    const phone = await pairOn(keys, LINK, 'Android 폰')
    await keys.markRead(LINK, 105)
    await keys.waitPc(await keys.makePc(), OLD_LINK)
    expect(await keys.load('pc', LINK)).toMatchObject({ stage: 'on', link: LINK, phoneKey: phone.phoneKey, read: 105 })
    expect(await keys.load('pc', OLD_LINK)).toMatchObject({ stage: 'wait', link: OLD_LINK })
    await pairOn(keys, OLD_LINK, 'Android 태블릿')
    const all = await keys.pcs()
    expect(all.map((one) => `${one.link} ${one.stage}`).sort()).toEqual([`${LINK} on`, `${OLD_LINK} on`].sort())
    expect(all.every((one) => one.role === 'pc')).toBe(true)
    await keys.markRead(OLD_LINK, 7)
    expect(await keys.load('pc', LINK)).toMatchObject({ read: 105 })
    expect(await keys.load('pc', OLD_LINK)).toMatchObject({ read: 7, label: 'Android 태블릿' })
  })

  it('AC-19118.1: 하나를 끊거나 서버가 하나를 끝내도 다른 짝 열쇠는 남는다', async () => {
    const { box, map } = memoryBox()
    const keys = createPhoneKeys(box)
    await pairOn(keys, LINK, 'Android 폰')
    await pairOn(keys, OLD_LINK, 'Android 태블릿')
    const { server, calls } = fakeServer()
    await endPair({ keys, server }, 'pc', LINK)
    expect(calls).toEqual([{ name: 'off', args: [LINK] }])
    expect((await keys.pcs()).map((one) => one.link)).toEqual([OLD_LINK])
    // 빈 자리에 새로 이은 것도 남은 짝을 덮지 않는다
    await pairOn(keys, LINK, '새 폰')
    expect(await checkPair({ keys, server: fakeServer({ readLink: async () => row('off') }).server }, 'pc', OLD_LINK)).toBeNull()
    expect((await keys.pcs()).map((one) => one.link)).toEqual([LINK])
    expect(map.size).toBe(1)
  })

  it('AC-19118.1: 이 판 전에 지은 짝(pc 한 줄)을 그대로 읽고 그 자리에 번호를 남긴다. 모양이 틀린 줄이 있어도 다른 짝은 읽는다', async () => {
    const { box, map } = memoryBox()
    const keys = createPhoneKeys(box)
    await pairOn(keys, LINK, 'Android 폰')
    expect([...map.keys()]).toEqual(['pc'])
    await pairOn(keys, OLD_LINK, 'Android 태블릿')
    expect([...map.keys()]).toEqual(['pc', `pc:${OLD_LINK}`])
    await keys.markRead(LINK, 12)
    expect(map.get('pc')).toMatchObject({ link: LINK, read: 12 })
    map.set('pc', { role: 'pc', stage: 'on', link: LINK })
    expect((await keys.pcs()).map((one) => one.link)).toEqual([OLD_LINK])
    expect(await createPhoneKeys(brokenBox).pcs()).toEqual([])
  })
})
