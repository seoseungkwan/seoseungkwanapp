import { beforeAll, describe, expect, it } from 'vitest'
import { approvalText, deriveKey, makeEcdh, makeSigner, openSealed, publicOf, seal, sha256Hex, verifyApproval, verifyErpApproval } from '@/lib/phoneMemo/crypto'
import { readPhoneAsk } from '@/lib/phoneMemo/messages'
import type { PcSay, PhoneSealed } from '@/types/phoneMemo'
import { createPhoneJobs, type PhoneJobReply } from './jobs'

// design.md 2-4 · 2-5 시험 값(지어낸 값)
const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const ID_A = 'c94cf6648825448323b8aa7cd59c91837143f8b3e90a3612c65ab6f9634b4eda'
const C_A = '0f529cc1c78dccfc2b756f7fb1e562603686589b2dbe18e59fd0b3c26e8ec945'
const ID_B = '0b4cc7599ae42eaeff0458052ec658c1a6dbb0efa2444aecea189a38f7b4c0b6'
const C_B = '5d89a0d884a68db6f6af60319aa0b68983296c13eebc74721bc5d884f7de49d2'
const AT = 1766400000000
const NONCE = 'AAECAwQFBgcICQoLDA0ODw=='

let pcKey: CryptoKey // PC 브라우저가 가진 잠금 열쇠
let phoneKey: CryptoKey // 폰 브라우저가 가진 잠금 열쇠(같은 값)
let otherKey: CryptoKey // 다른 짝
let sign: CryptoKeyPair
let signKey: string

beforeAll(async () => {
  const pc = await makeEcdh()
  const phone = await makeEcdh()
  const other = await makeEcdh()
  pcKey = await deriveKey(pc.privateKey, await publicOf(phone.publicKey), LINK)
  phoneKey = await deriveKey(phone.privateKey, await publicOf(pc.publicKey), LINK)
  otherKey = await deriveKey(other.privateKey, await publicOf(pc.publicKey), LINK)
  sign = await makeSigner()
  signKey = await publicOf(sign.publicKey)
})

const jobs = createPhoneJobs({ now: () => AT, random: (size) => Uint8Array.from({ length: size }, (_, i) => i) })
const STATE: PcSay = { k: 'state', period: { from: '2026-12-01', to: '2026-12-23' }, institution: '12345678', ready: true }
const LIST: PcSay = {
  k: 'list',
  day: '2026-12-22',
  items: [{ id: ID_A, c: C_A, name: '김민수', date: '2026-12-22', rx: [{ name: '체외충격파', qty: 1, benefit: false }], dx: [{ c: 'M5456', n: '요통, 요추부', m: true }], memo: 'Lt L4,5 MBB 시행함', only: false, on: true, warns: [], today: false, manual: false, chart: [{ kind: 'subj', text: '요통 지속' }] }],
  counts: { go: 1, check: 0, done: 0 },
}
const sealedOf = (reply: PhoneJobReply): PhoneSealed => {
  if (!reply.ok || !('sealed' in reply)) throw new Error(`잠그지 못했다: ${JSON.stringify(reply)}`)
  return reply.sealed
}
/** 오류 답은 번호만 싣는다 */
const expectCodeOnly = (reply: PhoneJobReply, ask: number, code: string) => {
  expect(reply).toEqual({ ask, ok: false, code })
  expect(Object.keys(reply).sort()).toEqual(['ask', 'code', 'ok'])
}

describe('AC-19112.5 폰 Worker: PC 글 풀기', () => {
  it('AC-19112.5: PC가 잠근 글(pc 쪽)을 풀고 모양 검사를 지난 값만 화면에 준다', async () => {
    for (const say of [STATE, LIST, { k: 'run', order: [ID_A], done: 0, total: 1 }, { k: 'error', code: 'E-PHONE-BUSY', about: 'list' }] as PcSay[]) {
      const sealed = await seal(pcKey, LINK, 'pc', say)
      expect(await jobs({ type: 'open', ask: 3, key: phoneKey, link: LINK, iv: sealed.iv, body: sealed.body })).toEqual({ ask: 3, ok: true, say })
    }
  })

  it('AC-19114.4: 다른 짝 · 다른 쪽 · 고친 글 · 모양이 틀린 글이면 E-PHONE-BAD만 주고 글은 싣지 않는다', async () => {
    const sealed = await seal(pcKey, LINK, 'pc', LIST)
    const tampered = { ...sealed, body: (sealed.body[0] === 'A' ? 'B' : 'A') + sealed.body.slice(1) }
    const fromPhone = await seal(phoneKey, LINK, 'phone', LIST)
    const odd = await seal(pcKey, LINK, 'pc', { k: 'list', day: '2026-12-22', items: [{ name: '김○수', memo: '시행함' }], counts: { go: 1, check: 0, done: 0 } })
    const cases = [
      { key: otherKey, link: LINK, ...sealed },
      { key: phoneKey, link: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', ...sealed },
      { key: phoneKey, link: LINK, ...tampered },
      { key: phoneKey, link: LINK, ...fromPhone },
      { key: phoneKey, link: LINK, ...odd },
      { key: phoneKey, link: LINK, iv: '김○수', body: '시행함' },
      { key: 'not a key' as unknown as CryptoKey, link: LINK, ...sealed },
    ]
    for (const [i, c] of cases.entries()) {
      const reply = await jobs({ type: 'open', ask: i, ...c })
      expectCodeOnly(reply, i, 'E-PHONE-BAD')
      expect(JSON.stringify(reply)).not.toMatch(/김○수|시행함|요통/)
    }
  })
})

describe('AC-19108.2 폰 Worker: 폰 글 잠그기', () => {
  it('AC-19108.2: 폰 글은 모양 검사를 지난 값만 phone 쪽으로 잠근다. PC가 phone 쪽으로 풀면 그 글이다', async () => {
    const asks = [{ k: 'ask', q: 'state' }, { k: 'list', day: '2026-12-22' }, { k: 'edit', day: '2026-12-22', id: ID_A, memo: 'Lt L4,5 MBB 시행함', picks: [{ code: 'M5456', on: false }] }, { k: 'stop' }]
    for (const msg of asks) {
      const sealed = sealedOf(await jobs({ type: 'seal', ask: 1, key: phoneKey, link: LINK, msg }))
      expect(sealed.iv).toMatch(/^[A-Za-z0-9+/]{16}$/)
      expect(readPhoneAsk(await openSealed(pcKey, LINK, 'phone', sealed))).toEqual(msg)
      expect(await openSealed(pcKey, LINK, 'pc', sealed)).toBeNull()
    }
  })

  it('AC-19114.4: 모양이 틀린 폰 글은 잠그지 않고 E-PHONE-BAD만 준다', async () => {
    const bads = [null, { k: 'list', day: '12월 22일' }, { k: 'list', day: '2026-12-22', name: '김○수' }, { k: 'edit', day: '2026-12-22', id: 'x', memo: '시행함' }, { k: 'input', day: '2026-12-22' }]
    for (const msg of bads) {
      const reply = await jobs({ type: 'seal', ask: 9, key: phoneKey, link: LINK, msg })
      expectCodeOnly(reply, 9, 'E-PHONE-BAD')
      expect(JSON.stringify(reply)).not.toMatch(/김○수|시행함/)
    }
    expectCodeOnly(await jobs({ type: 'seal', ask: 2, key: phoneKey, link: 'LINK', msg: { k: 'stop' } }), 2, 'E-PHONE-BAD')
  })
})

describe('AC-19109.2 폰 Worker: 승인 서명', () => {
  it('AC-19109.2: 켠 사람 (id, 내용 해시) 목록 · 기관기호 · 짝 id · 때 · 한 번 쓰는 값을 서명하고 input 글로 잠근다', async () => {
    const reply = await jobs({ type: 'approve', ask: 5, key: phoneKey, sign: sign.privateKey, link: LINK, institution: '12345678', day: '2026-12-22', items: [{ id: ID_A, c: C_A }, { id: ID_B, c: C_B }] })
    expect(reply.ask).toBe(5)
    // PC가 하듯 phone 쪽으로 풀면 정확히 그 input 글이다(목록은 서수 순)
    const input = readPhoneAsk(await openSealed(pcKey, LINK, 'phone', sealedOf(reply)))
    if (input?.k !== 'input') throw new Error('input 글이 아니다')
    expect(input).toEqual({ k: 'input', day: '2026-12-22', at: String(AT), nonce: NONCE, sig: input.sig, all: [`${ID_B}:${C_B}`, `${ID_A}:${C_A}`] })
    const approval = { link: LINK, institution: '12345678', at: input.at, nonce: input.nonce, all: input.all }
    // design.md 2-5 서명 글과 같다(끝 줄은 목록 해시)
    expect((await approvalText(approval)).split('\n')).toEqual(['ssk-phone-input/1', LINK, '12345678', String(AT), NONCE, '49d1b987b4f11503855c01be78fc0fb859e9e0afe505c15f5bb66127f9a9951a'])
    expect(await sha256Hex(input.all.join('\n'))).toBe('49d1b987b4f11503855c01be78fc0fb859e9e0afe505c15f5bb66127f9a9951a')
    expect(await verifyApproval(signKey, approval, input.sig)).toBe(true)
    // 기관기호 · 짝 id · 목록이 하나라도 다르면 틀리다
    expect(await verifyApproval(signKey, { ...approval, institution: '12345679' }, input.sig)).toBe(false)
    expect(await verifyApproval(signKey, { ...approval, link: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d' }, input.sig)).toBe(false)
    expect(await verifyApproval(signKey, { ...approval, all: [`${ID_A}:${C_A}`] }, input.sig)).toBe(false)
  })

  it('AC-19120.5: 기간 목록의 승인에는 그 기간(to)이 함께 실린다. 틀린 기간이면 글을 내지 않는다', async () => {
    const ask = { type: 'approve' as const, ask: 6, key: phoneKey, sign: sign.privateKey, link: LINK, institution: '12345678', day: '2026-12-14', items: [{ id: ID_A, c: C_A }] }
    const input = readPhoneAsk(await openSealed(pcKey, LINK, 'phone', sealedOf(await jobs({ ...ask, to: '2026-12-19' }))))
    expect(input).toMatchObject({ k: 'input', day: '2026-12-14', to: '2026-12-19', all: [`${ID_A}:${C_A}`] })
    expectCodeOnly(await jobs({ ...ask, to: '2026-12-13' }), 6, 'E-PHONE-BAD')
  })

  it('AC-19109.2: 때는 그 기기 시계의 밀리초, 한 번 쓰는 값은 무작위 16바이트라 누를 때마다 다르다', async () => {
    const real = createPhoneJobs()
    const ask = { type: 'approve' as const, ask: 1, key: phoneKey, sign: sign.privateKey, link: LINK, institution: '12345678', day: '2026-12-22', items: [{ id: ID_A, c: C_A }] }
    const before = Date.now()
    const one = readPhoneAsk(await openSealed(pcKey, LINK, 'phone', sealedOf(await real(ask))))
    const two = readPhoneAsk(await openSealed(pcKey, LINK, 'phone', sealedOf(await real(ask))))
    if (one?.k !== 'input' || two?.k !== 'input') throw new Error('input 글이 아니다')
    expect(Number(one.at)).toBeGreaterThanOrEqual(before)
    expect(Number(one.at)).toBeLessThanOrEqual(Date.now())
    expect(one.nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/)
    expect(one.nonce).not.toBe(two.nonce)
  })

  it('AC-19114.4: 켠 사람이 없거나 500명을 넘거나 · 모양이 틀리거나 · 같은 사람이 두 번이거나 · 기관기호 · 날짜 · 열쇠가 틀리면 E-PHONE-BAD만 준다', async () => {
    const base = { type: 'approve' as const, ask: 7, key: phoneKey, sign: sign.privateKey, link: LINK, institution: '12345678', day: '2026-12-22', items: [{ id: ID_A, c: C_A }] }
    const many = Array.from({ length: 501 }, (_, i) => ({ id: i.toString(16).padStart(64, '0'), c: C_A }))
    const bads = [
      { ...base, items: [] },
      { ...base, items: many },
      { ...base, items: [{ id: ID_A, c: 'x' }] },
      { ...base, items: [{ id: ID_A, c: C_A, name: '김○수' }] },
      { ...base, items: [{ id: ID_A, c: C_A }, { id: ID_A, c: C_B }] },
      { ...base, institution: '' },
      { ...base, institution: '1234\n5678' },
      { ...base, day: '12월 22일' },
      { ...base, link: 'LINK' },
      { ...base, sign: phoneKey },
    ]
    for (const bad of bads) {
      const reply = await jobs(bad)
      expectCodeOnly(reply, 7, 'E-PHONE-BAD')
      expect(JSON.stringify(reply)).not.toMatch(/김○수/)
    }
    // 500명까지는 된다
    const fine = await jobs({ ...base, items: many.slice(0, 500) })
    expect(fine.ok).toBe(true)
  })

  it('AC-19114.4: 모르는 일 · 모양이 아닌 부탁도 번호만 준다', async () => {
    expectCodeOnly(await jobs({ type: 'nope', ask: 4 } as never), 4, 'E-PHONE-BAD')
    expectCodeOnly(await jobs(null as never), 0, 'E-PHONE-BAD')
  })
})

// 폰으로 ERP 마감일지 채우기(specs/phone-erp design.md 3절)
const ERP_JOB = '{"v":1,"id":"perp-vec-1","hospital":"샘플정형외과의원","source":"bit","madeAt":1766399990000,"cells":[{"j":1,"box":"환자현황","row":"신환"},{"j":2,"field":"예약 부도"}],"days":[{"date":"2025-12-22","zero":false,"values":["12",null]}]}'

describe('AC-19403.2 폰 Worker: ERP 채우기 승인', () => {
  const base = { type: 'erpApprove' as const, ask: 6, link: LINK, institution: '12345678', job: ERP_JOB }

  it('AC-19403.2 본 쪽지 글의 해시에 서명해 erpFill 글로 잠근다. 쪽지 글은 다시 보내지 않는다', async () => {
    const reply = await jobs({ ...base, key: phoneKey, sign: sign.privateKey })
    expect(reply.ask).toBe(6)
    const fill = readPhoneAsk(await openSealed(pcKey, LINK, 'phone', sealedOf(reply)))
    if (fill?.k !== 'erpFill') throw new Error('erpFill 글이 아니다')
    expect(fill).toEqual({ k: 'erpFill', h: await sha256Hex(ERP_JOB), at: String(AT), nonce: NONCE, sig: fill.sig })
    expect(await verifyErpApproval(signKey, { link: LINK, institution: '12345678', at: fill.at, nonce: fill.nonce, job: ERP_JOB }, fill.sig)).toBe(true)
    expect(JSON.stringify(fill)).not.toContain('샘플정형외과의원')
  })

  it('AC-20005.2 의사랑 병원의 쪽지에도 같은 방법으로 서명한다(specs/phone-erp-uis design.md 4절)', async () => {
    const job = ERP_JOB.replace('"bit"', '"uisarang"')
    const institution = 'a'.repeat(20)
    const fill = readPhoneAsk(await openSealed(pcKey, LINK, 'phone', sealedOf(await jobs({ ...base, institution, job, key: phoneKey, sign: sign.privateKey }))))
    if (fill?.k !== 'erpFill') throw new Error('erpFill 글이 아니다')
    expect(fill.h).toBe(await sha256Hex(job))
    expect(await verifyErpApproval(signKey, { link: LINK, institution, at: fill.at, nonce: fill.nonce, job }, fill.sig)).toBe(true)
  })

  it('AC-19403.2 쪽지가 아니거나 · 모르는 종류의 쪽지거나 · 기관기호 · 열쇠가 틀리면 E-PHONE-BAD만 준다', async () => {
    const good = { ...base, key: phoneKey, sign: sign.privateKey }
    const bads = [
      { ...good, job: '{' },
      { ...good, job: ERP_JOB.replace('"bit"', '"excel"') },
      { ...good, job: ERP_JOB.replace('"12"', '"12명"') },
      { ...good, institution: '1234\n5678' },
      { ...good, link: 'LINK' },
      { ...good, sign: phoneKey },
    ]
    for (const bad of bads) {
      const reply = await jobs(bad)
      expectCodeOnly(reply, 6, 'E-PHONE-BAD')
      expect(JSON.stringify(reply)).not.toContain('샘플정형외과의원')
    }
  })
})
