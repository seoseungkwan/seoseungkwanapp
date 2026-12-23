import { describe, expect, it } from 'vitest'
import {
  approvalText,
  contentHash,
  deriveKey,
  erpApprovalText,
  formatCode,
  fromB64,
  isPublicKey,
  itemId,
  makeEcdh,
  makeSigner,
  openSealed,
  pairCode,
  pairOf,
  pcCommit,
  publicOf,
  seal,
  signApproval,
  signErpApproval,
  toB64,
  verifyApproval,
  verifyErpApproval,
  type HashItem,
} from './crypto'

// design.md 2-2 · 2-4 · 2-5 시험 값(지어낸 값)
const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const PC_KEY = 'BBucq/11jWcdzfH7NgjJvNRYU/oVDnJZdsGc8z8m2ot2Bt89gKX1Xg225rW1b6W42ncUgoqJX0hkXDaRsfiLe60='
const PHONE_KEY = 'BCAbS4Xn4LEntEdornC0ZYOI9BpzzVuTGyY/WV3yLAh1XqA1VEYKsb1+VbJL6mQoVB0TPQMF/0vQLhcejdxHcRk='
const SIGN_KEY = 'BGq3xxVuhrvOcp6uSwI7BUX+yGOEbgLbwwkgLPMNVSfMRxgbEZiAsV004bCnwecw8r746IGHq8Fvna6q6I1YIaI='
const PC_NONCE = 'AAECAwQFBgcICQoLDA0ODw=='
const COMMIT = 'MeOKbG1aSgVx0nFDX6v4NshGh6BArYpAbDurCF4rtI0='
const ITEM_A: HashItem = { visitKey: '12345|2026-12-22|1', only: false, memo: 'Lt L4,5 MBB 시행함\n요통 지속', notes: [{ code: 'MM421', text: 'Rt shoulder' }], dx: ['M7531', 'M5456'] }
const ITEM_B: HashItem = { visitKey: '67890|2026-12-22|2', only: true, memo: '', notes: [], dx: ['M5456'] }
const PAIR_A = 'c94cf6648825448323b8aa7cd59c91837143f8b3e90a3612c65ab6f9634b4eda:0f529cc1c78dccfc2b756f7fb1e562603686589b2dbe18e59fd0b3c26e8ec945'
const PAIR_B = '0b4cc7599ae42eaeff0458052ec658c1a6dbb0efa2444aecea189a38f7b4c0b6:5d89a0d884a68db6f6af60319aa0b68983296c13eebc74721bc5d884f7de49d2'
const APPROVAL = { link: LINK, institution: '12345678', at: '1766400000000', nonce: 'AAECAwQFBgcICQoLDA0ODw==', all: [PAIR_B, PAIR_A] }
const SIG = 'kmnpqoCP903W9juZWVNrypasCUw5b7Z5x1nEsvW5YSSemT4lH615eMHEQm/Z2g66Lfy0Vl8c3Xkn9kt3cY0cHg=='

const hex = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')

describe('AC-19102.1 짝 숫자', () => {
  it('AC-19102.1 시험 값(design.md 2-2, ssk-phone-pair/2 · PC 한 번 값)의 짝 숫자는 888517이고 "888 517"로 보인다', async () => {
    expect(await pairCode(LINK, PC_KEY, PHONE_KEY, SIGN_KEY, PC_NONCE)).toBe('888517')
    expect(formatCode('888517')).toBe('888 517')
    expect(formatCode('012345')).toBe('012 345')
  })

  it('AC-19102.1 옛 판(ssk-phone-pair/1 · 한 번 값 없음)의 474582와 다르다', async () => {
    const old = await hex(['ssk-phone-pair/1', LINK, PC_KEY, PHONE_KEY, SIGN_KEY].join('\n'))
    expect(String(Number.parseInt(old.slice(0, 8), 16) % 1_000_000).padStart(6, '0')).toBe('474582')
    expect(await pairCode(LINK, PC_KEY, PHONE_KEY, SIGN_KEY, PC_NONCE)).not.toBe('474582')
  })

  it('AC-19102.1 열쇠 · 짝 id · PC 한 번 값이 하나라도 다르면 다른 숫자다', async () => {
    const other = await publicOf((await makeEcdh()).publicKey)
    const base = await pairCode(LINK, PC_KEY, PHONE_KEY, SIGN_KEY, PC_NONCE)
    expect(await pairCode(LINK, other, PHONE_KEY, SIGN_KEY, PC_NONCE)).not.toBe(base)
    expect(await pairCode(LINK, PC_KEY, other, SIGN_KEY, PC_NONCE)).not.toBe(base)
    expect(await pairCode(LINK, PC_KEY, PHONE_KEY, other, PC_NONCE)).not.toBe(base)
    expect(await pairCode('6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e6', PC_KEY, PHONE_KEY, SIGN_KEY, PC_NONCE)).not.toBe(base)
    expect(await pairCode(LINK, PC_KEY, PHONE_KEY, SIGN_KEY, 'AAECAwQFBgcICQoLDA0ODg==')).not.toBe(base)
    expect(await pairCode(LINK, PC_KEY, PHONE_KEY, SIGN_KEY, PC_NONCE)).toMatch(/^\d{6}$/)
  })
})

describe('AC-19102.5 PC 잠금 값(먼저 잠그기)', () => {
  it('AC-19102.5 PC 열쇠 · 한 번 값의 잠금 값은 design.md 2-2 시험 값(44자 base64)이다', async () => {
    const commit = await pcCommit(PC_KEY, PC_NONCE)
    expect(commit).toBe(COMMIT)
    expect(commit).toMatch(/^[A-Za-z0-9+/]{43}=$/)
    expect(fromB64(commit)).toEqual(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ssk-phone-commit/1\n${PC_KEY}\n${PC_NONCE}`))))
  })

  it('AC-19102.5 열쇠나 한 번 값이 하나라도 다르면 다른 잠금 값이다', async () => {
    const other = await publicOf((await makeEcdh()).publicKey)
    expect(await pcCommit(other, PC_NONCE)).not.toBe(COMMIT)
    expect(await pcCommit(PC_KEY, 'AAECAwQFBgcICQoLDA0ODg==')).not.toBe(COMMIT)
    expect(await pcCommit(PHONE_KEY, PC_NONCE)).not.toBe(COMMIT)
  })
})

describe('AC-19102.2 글 잠그기', () => {
  async function pair(link = LINK) {
    const pc = await makeEcdh()
    const phone = await makeEcdh()
    return {
      pcKey: await deriveKey(pc.privateKey, await publicOf(phone.publicKey), link),
      phoneKey: await deriveKey(phone.privateKey, await publicOf(pc.publicKey), link),
    }
  }

  it('AC-19102.2 한쪽이 잠근 글을 상대가 풀면 원래 글이 나온다', async () => {
    const { pcKey, phoneKey } = await pair()
    const sealed = await seal(pcKey, LINK, 'pc', { k: 'list', day: '2026-12-22', memo: '요통 지속' })
    expect(sealed.iv).toMatch(/^[A-Za-z0-9+/]{16}$/)
    expect(sealed.body).not.toContain('요통')
    expect(await openSealed(phoneKey, LINK, 'pc', sealed)).toEqual({ k: 'list', day: '2026-12-22', memo: '요통 지속' })
  })

  it('AC-19102.2 다른 짝 · 다른 쪽 이름 · 고친 글이면 풀리지 않는다', async () => {
    const { pcKey, phoneKey } = await pair()
    const sealed = await seal(phoneKey, LINK, 'phone', { k: 'stop' })
    const other = await pair()
    expect(await openSealed(other.pcKey, LINK, 'phone', sealed)).toBeNull()
    expect(await openSealed(pcKey, LINK, 'pc', sealed)).toBeNull()
    expect(await openSealed(pcKey, '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e6', 'phone', sealed)).toBeNull()
    const bytes = fromB64(sealed.body)!
    bytes[0] ^= 1
    expect(await openSealed(pcKey, LINK, 'phone', { iv: sealed.iv, body: toB64(bytes) })).toBeNull()
    expect(await openSealed(pcKey, LINK, 'phone', { iv: '!!', body: sealed.body })).toBeNull()
    expect(await openSealed(pcKey, LINK, 'phone', sealed)).toEqual({ k: 'stop' })
  })

  it('AC-19102.2 짝 id가 다르면 같은 열쇠 쌍이어도 잠금 열쇠가 다르다', async () => {
    const pc = await makeEcdh()
    const phone = await makeEcdh()
    const a = await deriveKey(pc.privateKey, await publicOf(phone.publicKey), LINK)
    const b = await deriveKey(phone.privateKey, await publicOf(pc.publicKey), '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e6')
    expect(await openSealed(b, LINK, 'pc', await seal(a, LINK, 'pc', { k: 'stop' }))).toBeNull()
  })

  it('AC-19103.1 비밀 열쇠와 잠금 열쇠는 꺼낼 수 없고 공개 열쇠는 88자 base64다', async () => {
    const ecdh = await makeEcdh()
    const signer = await makeSigner()
    expect(ecdh.privateKey.extractable).toBe(false)
    expect(signer.privateKey.extractable).toBe(false)
    const pub = await publicOf(ecdh.publicKey)
    expect(isPublicKey(pub)).toBe(true)
    expect(isPublicKey(await publicOf(signer.publicKey))).toBe(true)
    const key = await deriveKey(ecdh.privateKey, pub, LINK)
    expect(key.extractable).toBe(false)
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow()
  })

  it('AC-19103.1 공개 열쇠 모양이 아니면 거절한다', async () => {
    expect(isPublicKey(PC_KEY)).toBe(true)
    expect(isPublicKey(PC_KEY.slice(1))).toBe(false)
    expect(isPublicKey('C' + PC_KEY.slice(1))).toBe(false)
    const ecdh = await makeEcdh()
    await expect(deriveKey(ecdh.privateKey, 'BAAA', LINK)).rejects.toThrow()
  })
})

describe('AC-19102.3 내용 해시', () => {
  it('AC-19102.3 사람 id는 내원 열쇠의 SHA-256이다', async () => {
    expect(await itemId(ITEM_A.visitKey)).toBe(await hex(ITEM_A.visitKey))
    expect(await itemId(ITEM_A.visitKey)).toBe(PAIR_A.slice(0, 64))
  })

  it('AC-19102.3 시험 값 두 줄이 도우미와 같은 짝 글을 낸다', async () => {
    expect(await pairOf(ITEM_A)).toBe(PAIR_A)
    expect(await pairOf(ITEM_B)).toBe(PAIR_B)
  })

  it('AC-19109.3 바꾸기 · 붙이기 글이 있으면 그 글까지 해시에 들고(도우미와 같은 시험 값), 없으면 옛 값 그대로다', async () => {
    const c = PAIR_A.split(':')[1]
    expect(await contentHash({ ...ITEM_A, replaces: undefined, appends: undefined })).toBe(c)
    expect(await contentHash({ ...ITEM_A, replaces: '어깨 충격파' })).toBe('ed4398e4dd8ec41cc2373a90c8c0a4803d77bb88b6401b11c78c9fab146ecc62')
    expect(await contentHash({ ...ITEM_A, appends: '어깨 충격파' })).toBe('d36afecd3c3a70b969b4f190f92acf14154669893800e0d47ff35f4fef8236ea')
    expect(await contentHash({ ...ITEM_A, replaces: '어깨 충격파 ' })).not.toBe(await contentHash({ ...ITEM_A, replaces: '어깨 충격파' }))
  })

  it('AC-19102.3 특정내역 · 상병 차례는 해시를 바꾸지 않고, 글 · 비었을 때만 · 상병이 바뀌면 바뀐다', async () => {
    const c = await contentHash(ITEM_A)
    expect(await contentHash({ ...ITEM_A, dx: ['M5456', 'M7531'] })).toBe(c)
    expect(await contentHash({ ...ITEM_A, notes: [{ code: 'MM421', text: 'Rt shoulder', ifEmpty: true }] })).not.toBe(c)
    expect(await contentHash({ ...ITEM_A, memo: ITEM_A.memo + ' ' })).not.toBe(c)
    expect(await contentHash({ ...ITEM_A, dx: ['M7531'] })).not.toBe(c)
    expect(await contentHash({ ...ITEM_A, only: true })).not.toBe(c)
    const two = { ...ITEM_A, notes: [{ code: 'MM421', text: 'a' }, { code: 'MM042', text: 'b' }] }
    expect(await contentHash({ ...two, notes: [...two.notes].reverse() })).toBe(await contentHash(two))
  })
})

describe('AC-19102.4 승인 서명', () => {
  it('AC-19102.4 승인 글은 줄 차례와 상관없이 같고 끝은 목록 해시다', async () => {
    const text = await approvalText(APPROVAL)
    expect(text).toBe(await approvalText({ ...APPROVAL, all: [PAIR_A, PAIR_B] }))
    expect(text.split('\n')).toEqual(['ssk-phone-input/1', LINK, '12345678', '1766400000000', 'AAECAwQFBgcICQoLDA0ODw==', '49d1b987b4f11503855c01be78fc0fb859e9e0afe505c15f5bb66127f9a9951a'])
  })

  it('AC-19102.4 시험 서명이 서명 공개 열쇠로 맞고, 한 자라도 다르면 틀리다', async () => {
    expect(await verifyApproval(SIGN_KEY, APPROVAL, SIG)).toBe(true)
    expect(await verifyApproval(SIGN_KEY, { ...APPROVAL, institution: '12345679' }, SIG)).toBe(false)
    expect(await verifyApproval(SIGN_KEY, { ...APPROVAL, link: '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e6' }, SIG)).toBe(false)
    expect(await verifyApproval(SIGN_KEY, { ...APPROVAL, at: '1766400000001' }, SIG)).toBe(false)
    expect(await verifyApproval(SIGN_KEY, { ...APPROVAL, all: [PAIR_A] }, SIG)).toBe(false)
    expect(await verifyApproval(PC_KEY, APPROVAL, SIG)).toBe(false)
  })

  it('AC-19102.4 폰이 서명한 것은 88자 P1363 서명이고 그 열쇠로 맞는다', async () => {
    const signer = await makeSigner()
    const sig = await signApproval(signer.privateKey, APPROVAL)
    expect(sig).toMatch(/^[A-Za-z0-9+/]{86}==$/)
    expect(fromB64(sig)!.length).toBe(64)
    expect(await verifyApproval(await publicOf(signer.publicKey), APPROVAL, sig)).toBe(true)
  })
})

// specs/phone-erp design.md 3절 시험 값(지어낸 값). 도우미 C# 시험도 같은 값을 본다
const ERP_JOB = '{"v":1,"id":"perp-vec-1","hospital":"샘플정형외과의원","source":"bit","madeAt":1766399990000,"cells":[{"j":1,"box":"환자현황","row":"신환"},{"j":2,"field":"예약 부도"}],"days":[{"date":"2025-12-22","zero":false,"values":["12",null]}]}'
const ERP = { link: LINK, institution: '12345678', at: '1766400000000', nonce: 'AAECAwQFBgcICQoLDA0ODw==', job: ERP_JOB }
const ERP_PUB = 'BPvN42Q1N1Oq9TpfDFfiFqbPTud9rZ9YjvOwNNl7aKyezF+eyp6vkByCZk8xuBNOHzmslYejSsJt+uAxtJcyA1E='
const ERP_SIG = 'SBc9PQxlvwOnEs1Yqy7sssQLPHvdAVhGrJ8p4j3eguFFJIEK13OvrNSdzumzsIWoigLNDGLADgc4kS0ylvrAgQ=='

describe('AC-19403.2 ERP 채우기 승인 서명', () => {
  it('AC-19403.2 서명 글은 머리 · 짝 id · 기관기호 · 때 · 한 번 값 · 쪽지 글 SHA-256이다', async () => {
    expect((await erpApprovalText(ERP)).split('\n')).toEqual(['ssk-phone-erp/1', LINK, '12345678', '1766400000000', 'AAECAwQFBgcICQoLDA0ODw==', 'dc641ff0d8957a346f87824dd3ecea28da09962da4caa8764c0057840dcd3505'])
  })

  it('AC-19403.2 시험 서명이 맞고 쪽지 글이 한 자라도 다르거나 짝 · 기관기호 · 때가 다르면 틀리다', async () => {
    expect(await verifyErpApproval(ERP_PUB, ERP, ERP_SIG)).toBe(true)
    expect(await verifyErpApproval(ERP_PUB, { ...ERP, job: ERP_JOB.replace('"12"', '"13"') }, ERP_SIG)).toBe(false)
    expect(await verifyErpApproval(ERP_PUB, { ...ERP, job: `${ERP_JOB} ` }, ERP_SIG)).toBe(false)
    expect(await verifyErpApproval(ERP_PUB, { ...ERP, link: LINK.replace('6f1c', '6f1d') }, ERP_SIG)).toBe(false)
    expect(await verifyErpApproval(ERP_PUB, { ...ERP, institution: '12345679' }, ERP_SIG)).toBe(false)
    expect(await verifyErpApproval(ERP_PUB, { ...ERP, at: '1766400000001' }, ERP_SIG)).toBe(false)
    expect(await verifyErpApproval(SIGN_KEY, ERP, ERP_SIG)).toBe(false)
  })

  it('AC-19403.2 청구메모 승인 서명과 서로 바꿔 쓸 수 없다', async () => {
    const signer = await makeSigner()
    const pub = await publicOf(signer.publicKey)
    const erp = await signErpApproval(signer.privateKey, ERP)
    expect(erp).toMatch(/^[A-Za-z0-9+/]{86}==$/)
    expect(await verifyErpApproval(pub, ERP, erp)).toBe(true)
    // 같은 글을 목록으로 서명해도 머리가 달라 틀리다
    const memo = await signApproval(signer.privateKey, { link: LINK, institution: ERP.institution, at: ERP.at, nonce: ERP.nonce, all: [ERP_JOB] })
    expect(await verifyErpApproval(pub, ERP, memo)).toBe(false)
    expect(await verifyApproval(pub, { link: LINK, institution: ERP.institution, at: ERP.at, nonce: ERP.nonce, all: [ERP_JOB] }, erp)).toBe(false)
  })
})

describe('base64', () => {
  it('AC-19102.2 표준 base64만 읽는다', () => {
    expect(toB64(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]))).toBe('AAECAwQFBgcICQoLDA0ODw==')
    expect([...fromB64('AAECAwQFBgcICQoLDA0ODw==')!]).toHaveLength(16)
    expect(fromB64('A-_B')).toBeNull()
    expect(fromB64('AAE')).toBeNull()
  })
})
