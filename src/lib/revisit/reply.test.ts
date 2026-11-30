import { describe, expect, it } from 'vitest'
import { readLink, readPing, readPushReply, readStatus } from './reply'

// 도우미 리비짓 명령 답 읽기(spec revisit-sync AC-9715.3, design.md 3-2 reply.ts).
// 정한 칸만 있는 숫자 · 참거짓 · 짧은 글자만 받는다. 모르는 칸 · 64자 넘는 글자 · 꼴 틀림 → null(부르는 쪽이 E-BRIDGE-BAD-REPLY).
// 이름 · 차트번호 · 열쇠 같은 값이 답에 섞여 브라우저로 오지 않게 한다. 값은 모두 지어낸 값이다.

const TAG = '0123456789abcdef'
const AT = '2026-12-01T08:46:00+09:00'

const status = (over: Record<string, unknown> = {}) => ({ v: 1, hasKey: true, hospital: 123, pcTag: TAG, testedAt: AT, ...over })
const ping = (over: Record<string, unknown> = {}) => ({ v: 1, ok: true, hospital: 123, testedAt: AT, ...over })
const linked = (over: Record<string, unknown> = {}) => ({ v: 1, saved: true, hospital: 123, pcTag: TAG, testedAt: AT, ...over })
const dry = (over: Record<string, unknown> = {}) => ({ v: 1, dry: true, picked: 6214, visit: 6000, tagOnly: 214, batches: 13, ...over })
const pushed = (over: Record<string, unknown> = {}) => ({
  v: 1,
  dry: false,
  picked: 52,
  visit: 37,
  tagOnly: 15,
  sent: 51,
  created: 7,
  updated: 44,
  same: 0,
  noPhone: 1,
  rejected: 0,
  duplicate: 0,
  left: 0,
  more: false,
  ...over,
})

const NOT_OBJECTS = [null, undefined, 'ok', 1, true, [], [status()]]

/** 칸 하나를 뺀 묶음 */
const without = (x: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== key))

describe('AC-9715.3 revisit.status 답', () => {
  it('AC-9715.3 열쇠가 있는 답과 없는 답(false · null)을 받는다', () => {
    expect(readStatus(status())).toEqual(status())
    const none = { v: 1, hasKey: false, hospital: null, pcTag: null, testedAt: null }
    expect(readStatus(none)).toEqual(none)
  })

  it('AC-9715.3 받은 묶음을 그대로 넘기지 않고 정한 칸으로 새로 만든다', () => {
    const data = status()
    const read = readStatus(data)
    expect(read).not.toBe(data)
    expect(Object.keys(read ?? {})).toEqual(['v', 'hasKey', 'hospital', 'pcTag', 'testedAt'])
  })

  it('AC-9715.3 모르는 칸이 섞이거나 칸이 빠지면 null이다', () => {
    expect(readStatus(status({ name: '홍길동' }))).toBeNull()
    expect(readStatus(status({ clientId: 'hospital-123-abc' }))).toBeNull()
    expect(readStatus(without(status(), 'testedAt'))).toBeNull()
  })

  it('AC-9715.3 판(v)이 1이 아니거나 묶음이 아니면 null이다', () => {
    expect(readStatus(status({ v: 2 }))).toBeNull()
    expect(readStatus(status({ v: '1' }))).toBeNull()
    for (const x of NOT_OBJECTS) expect(readStatus(x)).toBeNull()
  })

  it('AC-9715.3 참거짓 칸은 참거짓만이다', () => {
    expect(readStatus(status({ hasKey: 'true' }))).toBeNull()
    expect(readStatus(status({ hasKey: 1 }))).toBeNull()
  })

  it('AC-9715.3 병원 번호는 1 ~ 2,147,483,647 정수다', () => {
    expect(readStatus(status({ hospital: 1 }))?.hospital).toBe(1)
    expect(readStatus(status({ hospital: 2_147_483_647 }))?.hospital).toBe(2_147_483_647)
    for (const hospital of [0, -1, 2_147_483_648, 1.5, '123', Number.NaN]) expect(readStatus(status({ hospital }))).toBeNull()
  })

  it('AC-9715.3 pcTag는 소문자 16진수 16자다', () => {
    for (const pcTag of ['0123456789ABCDEF', '0123456789abcde', '0123456789abcdef0', 'g123456789abcdef', 123]) {
      expect(readStatus(status({ pcTag }))).toBeNull()
    }
  })

  it('AC-9715.3 testedAt은 30자 이하 ISO 시각이다(64자 넘는 글자 · 날짜 아님 · 없는 날 → null)', () => {
    expect(readStatus(status({ testedAt: '2026-12-01T08:46:00Z' }))?.testedAt).toBe('2026-12-01T08:46:00Z')
    expect(readStatus(status({ testedAt: '2026-11-30T23:46:00.123Z' }))?.testedAt).toBe('2026-11-30T23:46:00.123Z')
    for (const testedAt of [
      '2026-12-01T08:46:00.1234567+09:00', // 33자
      'x'.repeat(65),
      `${AT}${' '.repeat(40)}`,
      '어제 08:46',
      '2026-12-01',
      '2026-12-01 08:46:00+09',
      '2026-02-30T08:46:00+09:00',
      '2026-12-01T25:46:00+09:00',
      1_764_545_160_000,
    ]) {
      expect(readStatus(status({ testedAt }))).toBeNull()
    }
  })
})

describe('AC-9715.3 revisit.ping 답', () => {
  it('AC-9715.3 {v, ok:true, hospital, testedAt}만 받는다', () => {
    expect(readPing(ping())).toEqual(ping())
    expect(Object.keys(readPing(ping()) ?? {})).toEqual(['v', 'ok', 'hospital', 'testedAt'])
  })

  it('AC-9715.3 ok가 참이 아니거나 병원 번호 · 시각이 없거나 칸이 더 있으면 null이다', () => {
    expect(readPing(ping({ ok: false }))).toBeNull()
    expect(readPing(ping({ hospital: null }))).toBeNull()
    expect(readPing(ping({ testedAt: null }))).toBeNull()
    expect(readPing(ping({ token: 'eyJhbGciOi' }))).toBeNull()
    for (const x of NOT_OBJECTS) expect(readPing(x)).toBeNull()
  })
})

describe('AC-9715.3 revisit.link 답', () => {
  it('AC-9715.3 저장한 답 {v, saved:true, hospital, pcTag, testedAt}을 받는다', () => {
    expect(readLink(linked())).toEqual(linked())
    expect(Object.keys(readLink(linked()) ?? {})).toEqual(['v', 'saved', 'hospital', 'pcTag', 'testedAt'])
  })

  it('AC-9715.3 취소 답은 {v, saved:false}뿐이다', () => {
    expect(readLink({ v: 1, saved: false })).toEqual({ v: 1, saved: false })
    expect(readLink({ v: 1, saved: false, hospital: 123 })).toBeNull()
  })

  it('AC-9715.3 저장한 답에 칸이 빠지거나 null · 꼴 틀림 · 모르는 칸이면 null이다', () => {
    expect(readLink(linked({ pcTag: null }))).toBeNull()
    expect(readLink(linked({ hospital: 0 }))).toBeNull()
    expect(readLink(linked({ testedAt: 'now' }))).toBeNull()
    expect(readLink(linked({ secret: 'abc' }))).toBeNull()
    expect(readLink(without(linked(), 'pcTag'))).toBeNull()
    expect(readLink({ v: 1, saved: 'yes' })).toBeNull()
    expect(readLink({ v: 1 })).toBeNull()
    for (const x of NOT_OBJECTS) expect(readLink(x)).toBeNull()
  })
})

describe('AC-9715.3 revisit.push 답(미리 세기 · 묶음)', () => {
  it('AC-9715.3 미리 세기 답 {v, dry:true, picked, visit, tagOnly, batches}를 받는다', () => {
    expect(readPushReply(dry())).toEqual(dry())
    expect(Object.keys(readPushReply(dry()) ?? {})).toEqual(['v', 'dry', 'picked', 'visit', 'tagOnly', 'batches'])
  })

  it('AC-9715.3 묶음 답(숫자 열둘 + more)을 받는다', () => {
    expect(readPushReply(pushed())).toEqual(pushed())
    expect(readPushReply(pushed({ left: 5714, more: true }))).toEqual(pushed({ left: 5714, more: true }))
    expect(Object.keys(readPushReply(pushed()) ?? {})).toEqual([
      'v',
      'dry',
      'picked',
      'visit',
      'tagOnly',
      'sent',
      'created',
      'updated',
      'same',
      'noPhone',
      'rejected',
      'duplicate',
      'left',
      'more',
    ])
  })

  it('AC-9715.3 숫자는 0 ~ 1,000,000 정수다', () => {
    expect(readPushReply(pushed({ picked: 1_000_000 }))).not.toBeNull()
    for (const n of [-1, 1_000_001, 1.5, '7', null, Number.POSITIVE_INFINITY]) {
      expect(readPushReply(pushed({ created: n }))).toBeNull()
      expect(readPushReply(dry({ batches: n }))).toBeNull()
    }
  })

  it('AC-9715.3 미리 세기 답과 묶음 답의 칸이 섞이면 null이다', () => {
    expect(readPushReply(dry({ sent: 0 }))).toBeNull()
    expect(readPushReply(pushed({ batches: 1 }))).toBeNull()
    expect(readPushReply(without(pushed(), 'more'))).toBeNull()
  })

  it('AC-9715.3 dry · more는 참거짓만, 모르는 칸(차트번호 · 이름)은 null이다', () => {
    expect(readPushReply(dry({ dry: 'true' }))).toBeNull()
    expect(readPushReply(pushed({ more: 'no' }))).toBeNull()
    expect(readPushReply(pushed({ chart: '12345' }))).toBeNull()
    expect(readPushReply(pushed({ names: ['홍길동'] }))).toBeNull()
    expect(readPushReply({ ...pushed(), v: 2 })).toBeNull()
    for (const x of NOT_OBJECTS) expect(readPushReply(x)).toBeNull()
  })

  it('AC-9715.3 JSON으로 온 __proto__ 칸도 모르는 칸이다', () => {
    expect(readPushReply(JSON.parse('{"v":1,"dry":true,"picked":1,"visit":1,"tagOnly":0,"batches":1,"__proto__":{"x":1}}'))).toBeNull()
  })
})
