import { describe, expect, it } from 'vitest'
import { fakeSam, type FakeClaim } from '../../../../fixtures/precheck/make-fake-sam'
import { parseSam } from './parse'

const claim: FakeClaim = {
  name: '가상환자01',
  date: '20261207',
  dx: [['S934', '1'], ['M2557', '2'], ['M170', '3']],
  items: [
    { code: 'AA254', price: 13120, hang: '01' },
    { code: 'T6154030', price: 25870, qty: 0.5, cnt: 2, hang: '08' },
    { code: '645903001', price: 1520, hang: '04' },
    { code: 'MM070', price: 4210, hang: 'U' },
  ],
  out: [{ code: '620500010', qty: 1, cnt: 3, days: 5 }],
  memos: ['우측 발목 부목 고정'],
}

describe('청구 파일 읽기', () => {
  it.each([['H010', '건강보험'], ['H011', '의료급여'], ['C010', '자동차보험']] as const)('AC-13001.1 %s: 종류 · 기관기호 · 명세서 속을 읽는다', (form, kind) => {
    const file = parseSam(fakeSam([claim], form))!
    expect(file).toMatchObject({ kind, institution: '99999999' })
    expect(file.claims).toHaveLength(1)
    expect(file.claims[0]).toMatchObject({
      no: '00001',
      kind,
      name: '가상환자01',
      date: '2026-12-07',
      dx: [{ code: 'S934', pos: '주' }, { code: 'M2557', pos: '부' }, { code: 'M170', pos: '배제' }],
      memos: ['MX999 우측 발목 부목 고정'],
    })
    expect(file.claims[0].items).toEqual([
      { code: 'AA254', qty: 1, amt: 13120, full: false, out: false },
      { code: 'T6154030', qty: 1, amt: 25870, full: false, out: false },
      { code: '645903001', qty: 1, amt: 1520, full: false, out: false },
      { code: 'MM070', qty: 1, amt: 4210, full: true, out: false },
      { code: '620500010', qty: 3, amt: 0, full: false, out: true },
    ])
  })

  it('AC-13001.2 U항 줄은 full이다', () => {
    const file = parseSam(fakeSam([claim]))!
    expect(file.claims[0].items.filter((item) => item.full).map((item) => item.code)).toEqual(['MM070'])
  })

  it('AC-13001.2 원외처방 줄은 본인부담 글자가 U · V · W면 full이다', () => {
    const out = (['', 'B', 'U', 'V', 'W'] as const).map((pay, i) => ({ code: `66950203${i}`, pay }))
    const file = parseSam(fakeSam([{ ...claim, items: [], out }]))!
    expect(file.claims[0].items.map((item) => item.full)).toEqual([false, false, true, true, true])
  })

  it('AC-13001.6 머리줄에 적힌 명세서 수를 읽는다(자동차보험도)', () => {
    for (const form of ['H010', 'H011', 'C010'] as const) {
      expect(parseSam(fakeSam([claim, claim], form))).toMatchObject({ said: 2 })
      expect(parseSam(fakeSam([claim], form, { said: 1550 }))).toMatchObject({ said: 1550 })
    }
  })

  it('AC-13001.3 청구 파일이 아니면 null이다', () => {
    for (const bytes of [new Uint8Array(), new TextEncoder().encode('이름,금액\r\n가,1\r\n'), new Uint8Array([0x50, 0x4b, 3, 4]), new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), fakeSam([])]) expect(parseSam(bytes)).toBeNull()
  })

  it('AC-13001.1 줄바꿈이 LF나 CR뿐이어도 읽는다', () => {
    for (const newline of ['\n', '\r']) expect(parseSam(fakeSam([claim], 'H010', { newline }))!.claims).toHaveLength(1)
  })

  it('AC-13001.4 이름이 같아도 주민번호가 다르면 다른 사람이고, 주민번호는 이름에 섞이지 않는다', () => {
    const two = [{ ...claim, rrn: '9001011000001' }, { ...claim, rrn: '8505052000002' }, { ...claim, rrn: '9001011000001', date: '20261209' }]
    for (const form of ['H010', 'C010'] as const) {
      const [a, b, c] = parseSam(fakeSam(two, form))!.claims
      expect(a.who).not.toBe(b.who)
      expect(a.who).toBe(c.who)
      expect([a.name, b.name]).toEqual(['가상환자01', '가상환자01'])
    }
  })
})
