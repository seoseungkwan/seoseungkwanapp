import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { deriveKey, makeEcdh, publicOf, seal } from '@/lib/phoneMemo/crypto'
import { PhoneLinkError } from './errors'
import { createPhoneServer, MAX_BODY } from './server'

// 시험 값은 모두 지어낸 것이다. 실제 Supabase에 붙지 않는다
const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const PC_KEY = 'BBucq/11jWcdzfH7NgjJvNRYU/oVDnJZdsGc8z8m2ot2Bt89gKX1Xg225rW1b6W42ncUgoqJX0hkXDaRsfiLe60='
const PHONE_KEY = 'BCAbS4Xn4LEntEdornC0ZYOI9BpzzVuTGyY/WV3yLAh1XqA1VEYKsb1+VbJL6mQoVB0TPQMF/0vQLhcejdxHcRk='
const SIGN_KEY = 'BGq3xxVuhrvOcp6uSwI7BUX+yGOEbgLbwwkgLPMNVSfMRxgbEZiAsV004bCnwecw8r746IGHq8Fvna6q6I1YIaI='
const PC_NONCE = 'AAECAwQFBgcICQoLDA0ODw=='
const COMMIT = 'MeOKbG1aSgVx0nFDX6v4NshGh6BArYpAbDurCF4rtI0='
const IV = 'AAECAwQFBgcICQoL'
const BODY = 'c2VhbGVkIGJvZHkgYmFzZTY0'
const NOW = Date.parse('2026-12-23T01:00:00.000Z')

type Reply = { data: unknown; error: unknown }
type Rpc = { name: string; args: Record<string, unknown> }
type Read = { table: string; steps: [string, unknown[]][] }

/** 가짜 Supabase: rpc · from(...) 고리를 적고 정해 둔 답을 준다 */
function fakeSb(answer: (name: string, args: Record<string, unknown>) => Reply | Promise<Reply> = () => ({ data: null, error: null }), rows: Reply = { data: [], error: null }) {
  const calls: Rpc[] = []
  const reads: Read[] = []
  const sb = {
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args })
      return answer(name, args)
    }),
    from(table: string) {
      const read: Read = { table, steps: [] }
      reads.push(read)
      const chain: object = new Proxy(
        {},
        {
          get(_, prop) {
            if (prop === 'then') return (done: (value: Reply) => unknown, fail: (error: unknown) => unknown) => Promise.resolve(rows).then(done, fail)
            return (...args: unknown[]) => {
              read.steps.push([String(prop), args])
              return chain
            }
          },
        },
      )
      return chain
    },
  }
  return { sb: sb as unknown as SupabaseClient, calls, reads }
}
const serverOf = (fake: ReturnType<typeof fakeSb>) => createPhoneServer(() => fake.sb, () => NOW)
const codeOf = (run: Promise<unknown>) => run.then(() => 'ok', (error: unknown) => (error instanceof PhoneLinkError ? error.code : 'other'))
const ok = (data: unknown): Reply => ({ data, error: null })

describe('AC-19101 · AC-19104.4 짝 함수 부르기', () => {
  it('AC-19101.5: open은 PC 잠금 값(44자) 하나만 보내고 새 짝 id를 받는다. PC 공개 열쇠는 보내지 않고, 모양이 틀리면 부르지 않는다', async () => {
    const fake = fakeSb(() => ok(LINK))
    const server = serverOf(fake)
    expect(await server.open(COMMIT)).toBe(LINK)
    expect(fake.calls).toEqual([{ name: 'phone_link_open', args: { p_commit: COMMIT } }])
    for (const bad of ['not a commit', PC_KEY, PC_NONCE, COMMIT.slice(1), `${COMMIT.slice(0, 43)}A`]) expect(await codeOf(server.open(bad)), bad).toBe('E-PHONE-LINK')
    expect(fake.calls).toHaveLength(1)
    expect(await codeOf(serverOf(fakeSb(() => ok('nope'))).open(COMMIT))).toBe('E-PHONE-LINK')
  })

  it('AC-19101.11: reveal은 짝 id · PC 공개 열쇠 · PC 한 번 값만 보내고 참거짓을 받는다. 모양이 틀리면 부르지 않는다', async () => {
    const fake = fakeSb(() => ok(true))
    const server = serverOf(fake)
    expect(await server.reveal(LINK, PC_KEY, PC_NONCE)).toBe(true)
    expect(fake.calls).toEqual([{ name: 'phone_link_reveal', args: { p_id: LINK, p_pc_key: PC_KEY, p_pc_nonce: PC_NONCE } }])
    expect(await serverOf(fakeSb(() => ok(false))).reveal(LINK, PC_KEY, PC_NONCE)).toBe(false)
    expect(await codeOf(server.reveal('LINK', PC_KEY, PC_NONCE))).toBe('E-PHONE-LINK')
    expect(await codeOf(server.reveal(LINK, 'x', PC_NONCE))).toBe('E-PHONE-LINK')
    for (const bad of ['', PC_NONCE.slice(1), `${PC_NONCE.slice(0, 22)}A=`, COMMIT]) expect(await codeOf(server.reveal(LINK, PC_KEY, bad)), bad).toBe('E-PHONE-LINK')
    expect(fake.calls).toHaveLength(1)
    expect(await codeOf(serverOf(fakeSb(() => ok('yes'))).reveal(LINK, PC_KEY, PC_NONCE))).toBe('E-PHONE-LINK')
  })

  it('AC-19104.4: findWaiting은 그 병원 wait 줄 가운데 10분 안 가장 새 것 하나의 id · PC 잠금 값만 읽는다(PC 열쇠는 아직 없다)', async () => {
    const fake = fakeSb(undefined, ok([{ id: LINK, pc_commit: COMMIT }]))
    expect(await serverOf(fake).findWaiting()).toEqual({ id: LINK, pcCommit: COMMIT })
    expect(fake.reads).toEqual([
      {
        table: 'phone_links',
        steps: [
          ['select', ['id, pc_commit']],
          ['eq', ['state', 'wait']],
          ['gt', ['created_at', '2026-12-23T00:50:00.000Z']],
          ['order', ['created_at', { ascending: false }]],
          ['limit', [1]],
        ],
      },
    ])
    expect(fake.calls).toEqual([])
    expect(await serverOf(fakeSb(undefined, ok([]))).findWaiting()).toBeNull()
    expect(await codeOf(serverOf(fakeSb(undefined, ok([{ id: LINK, pc_commit: 'x' }]))).findWaiting())).toBe('E-PHONE-LINK')
    expect(await codeOf(serverOf(fakeSb(undefined, ok([{ id: LINK, pc_commit: PC_KEY }]))).findWaiting())).toBe('E-PHONE-LINK')
    expect(await codeOf(serverOf(fakeSb(undefined, ok([{ id: LINK }]))).findWaiting())).toBe('E-PHONE-LINK')
    expect(await codeOf(serverOf(fakeSb(undefined, { data: null, error: { message: 'boom' } })).findWaiting())).toBe('E-PHONE-LINK')
  })

  it('AC-19104.4: join은 짝 id · 폰 열쇠 · 서명 열쇠 · 폰 이름(20자까지)만 보내고 참거짓을 받는다', async () => {
    const fake = fakeSb(() => ok(true))
    const server = serverOf(fake)
    expect(await server.join(LINK, PHONE_KEY, SIGN_KEY, '내 폰')).toBe(true)
    expect(fake.calls).toEqual([{ name: 'phone_link_join', args: { p_id: LINK, p_phone_key: PHONE_KEY, p_sign_key: SIGN_KEY, p_label: '내 폰' } }])
    expect(await serverOf(fakeSb(() => ok(false))).join(LINK, PHONE_KEY, SIGN_KEY, '내 폰')).toBe(false)
    for (const label of ['', '가'.repeat(21), '줄\n바꿈']) expect(await codeOf(server.join(LINK, PHONE_KEY, SIGN_KEY, label))).toBe('E-PHONE-LINK')
    expect(await codeOf(server.join('LINK', PHONE_KEY, SIGN_KEY, '내 폰'))).toBe('E-PHONE-LINK')
    expect(fake.calls).toHaveLength(1)
    expect(await codeOf(serverOf(fakeSb(() => ok('yes'))).join(LINK, PHONE_KEY, SIGN_KEY, '내 폰'))).toBe('E-PHONE-LINK')
  })

  it('AC-19101.7 · AC-19101.8: on · off는 짝 id만 보내고 참거짓을 받는다', async () => {
    const fake = fakeSb(() => ok(true))
    const server = serverOf(fake)
    expect(await server.on(LINK)).toBe(true)
    expect(await server.off(LINK)).toBe(true)
    expect(fake.calls).toEqual([
      { name: 'phone_link_on', args: { p_id: LINK } },
      { name: 'phone_link_off', args: { p_id: LINK } },
    ])
    expect(await serverOf(fakeSb(() => ok(false))).on(LINK)).toBe(false)
    expect(await codeOf(serverOf(fakeSb(() => ok(null))).off(LINK))).toBe('E-PHONE-LINK')
  })

  it('AC-19112.1 · AC-19104.4: readLink는 그 짝 줄의 상태 · 공개 열쇠 · PC 한 번 값 · 이름 · 때만 읽는다', async () => {
    const line = { state: 'on', pc_key: PC_KEY, pc_nonce: PC_NONCE, phone_key: PHONE_KEY, sign_key: SIGN_KEY, phone_label: '내 폰', paired_at: '2026-12-23T00:55:00+00:00', pc_seen: '2026-12-23T00:59:00+00:00', phone_seen: null }
    const fake = fakeSb(undefined, ok(line))
    expect(await serverOf(fake).readLink(LINK)).toEqual({
      state: 'on',
      pcKey: PC_KEY,
      pcNonce: PC_NONCE,
      phoneKey: PHONE_KEY,
      signKey: SIGN_KEY,
      label: '내 폰',
      pairedAt: '2026-12-23T00:55:00+00:00',
      pcSeen: '2026-12-23T00:59:00+00:00',
      phoneSeen: null,
    })
    expect(fake.reads[0].steps).toEqual([
      ['select', ['state, pc_key, pc_nonce, phone_key, sign_key, phone_label, paired_at, pc_seen, phone_seen']],
      ['eq', ['id', LINK]],
      ['maybeSingle', []],
    ])
    const wait = { state: 'wait', pc_key: null, pc_nonce: null, phone_key: null, sign_key: null, phone_label: null, paired_at: null, pc_seen: null, phone_seen: null }
    expect(await serverOf(fakeSb(undefined, ok(wait))).readLink(LINK)).toMatchObject({ state: 'wait', pcKey: null, pcNonce: null, phoneKey: null })
    expect(await serverOf(fakeSb(undefined, ok(null))).readLink(LINK)).toBeNull()
    const bads = [
      { ...line, state: 'gone' },
      { ...line, phone_key: 'x' },
      { ...line, pc_key: 'x' },
      { ...line, pc_nonce: 'x' },
      { ...line, pc_nonce: COMMIT },
      { ...line, pc_seen: 'yesterday' },
      { ...line, phone_label: 5 },
    ]
    for (const bad of bads) {
      expect(await codeOf(serverOf(fakeSb(undefined, ok(bad))).readLink(LINK))).toBe('E-PHONE-LINK')
    }
    expect(await codeOf(serverOf(fakeSb()).readLink('x'))).toBe('E-PHONE-LINK')
  })
})

describe('AC-19101.9 · AC-19101.10 잠긴 글 넣기 · 묻기', () => {
  it('AC-19101.9: send는 짝 id · 쪽 · IV · 잠긴 글만 보내고 줄 번호를 받는다. 모양이 틀리면 부르지 않는다', async () => {
    const fake = fakeSb(() => ok(41))
    const server = serverOf(fake)
    expect(await server.send(LINK, 'pc', { iv: IV, body: BODY })).toBe(41)
    expect(fake.calls).toEqual([{ name: 'phone_msg_send', args: { p_link: LINK, p_side: 'pc', p_iv: IV, p_body: BODY } }])
    expect(await codeOf(server.send(LINK, 'pc', { iv: 'short', body: BODY }))).toBe('E-PHONE-LINK')
    expect(await codeOf(server.send(LINK, 'pc', { iv: IV, body: '김○수 메모' }))).toBe('E-PHONE-LINK')
    expect(await codeOf(server.send(LINK, 'both' as 'pc', { iv: IV, body: BODY }))).toBe('E-PHONE-LINK')
    expect(await codeOf(server.send(LINK, 'pc', { iv: IV, body: 'A'.repeat(MAX_BODY + 4) }))).toBe('E-PHONE-TOO-BIG')
    expect(fake.calls).toHaveLength(1)
    expect(await serverOf(fakeSb(() => ok('42'))).send(LINK, 'phone', { iv: IV, body: BODY })).toBe(42)
    expect(await codeOf(serverOf(fakeSb(() => ok('x'))).send(LINK, 'phone', { iv: IV, body: BODY }))).toBe('E-PHONE-LINK')
  })

  it('AC-19101.10: poll은 짝 id · 쪽 · 번호만 보내고 상태 · 상대 마지막 연락 · 글(번호 · IV · 잠긴 글)만 꺼낸다', async () => {
    const reply = { state: 'on', other_seen: '2026-12-23T00:59:30.123+00:00', msgs: [{ id: 7, iv: IV, body: BODY, extra: 'x' }, { id: 9, iv: IV, body: BODY }], more: 1 }
    const fake = fakeSb(() => ok(reply))
    expect(await serverOf(fake).poll(LINK, 'phone', 6)).toEqual({
      state: 'on',
      otherSeen: '2026-12-23T00:59:30.123+00:00',
      msgs: [
        { id: 7, iv: IV, body: BODY },
        { id: 9, iv: IV, body: BODY },
      ],
    })
    expect(fake.calls).toEqual([{ name: 'phone_poll', args: { p_link: LINK, p_side: 'phone', p_after: 6 } }])
    expect(await serverOf(fakeSb(() => ok({ state: 'off', other_seen: null, msgs: [] }))).poll(LINK, 'pc', 0)).toEqual({ state: 'off', otherSeen: null, msgs: [] })
  })

  it('AC-19101.10: poll 답의 모양이 하나라도 틀리면 E-PHONE-LINK다(지어내지 않는다)', async () => {
    const good = { state: 'on', other_seen: null, msgs: [{ id: 7, iv: IV, body: BODY }] }
    const bads = [
      null,
      [],
      { ...good, state: 'gone' },
      { ...good, other_seen: 'soon' },
      { ...good, msgs: 'none' },
      { state: 'on', other_seen: null },
      { ...good, msgs: [{ id: '7', iv: IV, body: BODY }] },
      { ...good, msgs: [{ id: 0, iv: IV, body: BODY }] },
      { ...good, msgs: [{ id: 7, iv: 'AAAA', body: BODY }] },
      { ...good, msgs: [{ id: 7, iv: IV, body: '평문 글' }] },
      { ...good, msgs: Array.from({ length: 51 }, (_, i) => ({ id: i + 1, iv: IV, body: BODY })) },
    ]
    for (const bad of bads) expect(await codeOf(serverOf(fakeSb(() => ok(bad))).poll(LINK, 'pc', 0))).toBe('E-PHONE-LINK')
    const fake = fakeSb(() => ok(good))
    for (const after of [-1, 1.5, Number.NaN]) expect(await codeOf(serverOf(fake).poll(LINK, 'pc', after))).toBe('E-PHONE-LINK')
    expect(fake.calls).toEqual([])
  })
})

describe('AC-19114.3 · AC-19114.4 서버로 가는 것 · 오류', () => {
  it('AC-19114.4: 서버 오류 · 끊김은 번호(E-PHONE-LINK)만이고 서버가 준 글은 싣지 않는다', async () => {
    const server = serverOf(fakeSb(() => ({ data: null, error: { code: '42501', message: 'phone link not allowed 김○수', details: 'secret' } })))
    const error = await server.on(LINK).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(PhoneLinkError)
    expect((error as PhoneLinkError).code).toBe('E-PHONE-LINK')
    expect((error as PhoneLinkError).message).toBe('E-PHONE-LINK')
    expect((error as PhoneLinkError).cause).toBeUndefined()
    expect(JSON.stringify(error) + String(error)).not.toMatch(/김○수|secret|allowed/)
    const thrown = serverOf(
      fakeSb(() => {
        throw new Error('network down 12345')
      }),
    )
    const lost = await thrown.poll(LINK, 'pc', 0).catch((e: unknown) => e)
    expect((lost as PhoneLinkError).code).toBe('E-PHONE-LINK')
    expect(String(lost)).not.toMatch(/network|12345/)
    expect((lost as PhoneLinkError).cause).toBeUndefined()
  })

  it('AC-19114.3: 서버로 가는 rpc 인자는 정해 둔 칸(공개 열쇠 · PC 잠금 값 · PC 한 번 값 · 짝 id · 쪽 · base64 IV · base64 잠긴 글 · 폰 이름 · 번호)뿐이고 이름 · 메모 · 차트번호 · 날짜 글자가 없다', async () => {
    // 지어낸 환자 줄을 진짜로 잠가 보낸다
    const pc = await makeEcdh()
    const phone = await makeEcdh()
    const key = await deriveKey(pc.privateKey, await publicOf(phone.publicKey), LINK)
    const said = {
      k: 'list',
      day: '2026-12-22',
      items: [{ id: 'a'.repeat(64), c: 'b'.repeat(64), name: '김○수', date: '2026-12-22', rx: '도수치료 · 체외충격파', memo: 'Lt L4,5 MBB 시행함\n요통 지속', visitKey: '12345|2026-12-22|1' }],
    }
    const sealed = await seal(key, LINK, 'pc', said)
    const fake = fakeSb((name) => {
      if (name === 'phone_link_open') return ok(LINK)
      if (name === 'phone_msg_send') return ok(1)
      if (name === 'phone_poll') return ok({ state: 'on', other_seen: null, msgs: [] })
      return ok(true)
    })
    const server = serverOf(fake)
    await server.open(COMMIT)
    await server.join(LINK, PHONE_KEY, SIGN_KEY, '내 폰')
    await server.reveal(LINK, PC_KEY, PC_NONCE)
    await server.on(LINK)
    await server.send(LINK, 'pc', sealed)
    await server.poll(LINK, 'phone', 1)
    await server.off(LINK)
    expect(fake.calls.map((call) => call.name)).toEqual(['phone_link_open', 'phone_link_join', 'phone_link_reveal', 'phone_link_on', 'phone_msg_send', 'phone_poll', 'phone_link_off'])

    const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
    const KEY = /^B[A-Za-z0-9+/]{86}=$/
    const SHAPES: Record<string, (value: unknown) => boolean> = {
      p_commit: (v) => typeof v === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(v),
      p_pc_nonce: (v) => typeof v === 'string' && /^[A-Za-z0-9+/]{22}==$/.test(v),
      p_pc_key: (v) => typeof v === 'string' && KEY.test(v),
      p_phone_key: (v) => typeof v === 'string' && KEY.test(v),
      p_sign_key: (v) => typeof v === 'string' && KEY.test(v),
      p_label: (v) => v === '내 폰',
      p_id: (v) => typeof v === 'string' && UUID.test(v),
      p_link: (v) => typeof v === 'string' && UUID.test(v),
      p_side: (v) => v === 'pc' || v === 'phone',
      p_iv: (v) => typeof v === 'string' && /^[A-Za-z0-9+/]{16}$/.test(v),
      p_body: (v) => typeof v === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(v),
      p_after: (v) => Number.isSafeInteger(v),
    }
    for (const { args } of fake.calls) {
      for (const [name, value] of Object.entries(args)) {
        expect(Object.keys(SHAPES)).toContain(name)
        expect(SHAPES[name](value)).toBe(true)
      }
    }
    const sent = JSON.stringify(fake.calls.map((call) => call.args))
    // base64에 우연히 나올 수 없는 글자(한글 · 따옴표 · '-' · '|')가 든 조각으로 본다
    for (const plain of ['김○수', '시행함', '요통', '도수치료', '2026-12-22', '12345|', '"list"', '"memo"', '"name"']) expect(sent).not.toContain(plain)
  })
})
