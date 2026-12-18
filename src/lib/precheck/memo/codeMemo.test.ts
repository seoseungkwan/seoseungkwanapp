import { describe, expect, it } from 'vitest'
import type { Visit } from '@/types/precheck'
import { createMemoEngine, neutralPhrases, validatePhrases } from './index'
import type { Phrases } from './types'

// 시술 코드의 코드별 메모 문구(specs/memo-code-text). 가짜 진료만 쓴다
function visit(chart: string, rx: string, phrases: Phrases): Visit {
  const lines = chart.split('\n').map((line) => line.trim()).filter(Boolean)
  return {
    key: 'try',
    chart: '1',
    date: '2026-01-05',
    month: '2026-01',
    name: '가짜 진료',
    lines,
    hints: lines.map(() => null),
    rx: rx.split('\n').map((line) => {
      const [code, qty] = line.trim().split(/\s+/)
      return { code, name: Object.hasOwn(phrases.CODEMAP, code) ? phrases.CODEMAP[code].n : code, qty: Number(qty) || 1, benefit: true, pay: '급여' }
    }),
    dx: [],
    memosInBit: [],
  } as Visit
}
function memo(chart: string, rx: string, change: (p: Phrases) => void): string {
  const p = neutralPhrases()
  p.TPL.mark = '* '
  p.TPL.mainCentral = 'C-arm 가이드하에 {시술} 시행함'
  p.CODEMAP.LA354 = { ...p.CODEMAP.LA354, n: 'SNRB' }
  change(p)
  const checked = validatePhrases(p)
  if (!checked.ok) throw new Error(JSON.stringify(checked.errors))
  return createMemoEngine(checked.value, {}).fullText(visit(chart, rx, checked.value))
}
const LUMBAR = 'LBP c Rad pain\nL-SNRB both 3, S1'
const OWN = '요추부 압통과 하지 방사통으로 C-arm guide하 {시술} 시행함'
const withOwn = (p: Phrases) => {
  p.CODEMAP.LA354 = { ...p.CODEMAP.LA354, memo: OWN }
}

describe('REQ-16401 시술 코드의 코드별 메모 문구', () => {
  it('AC-16401.1: 문구가 없거나 비었으면 지금처럼 시술 문구를 쓴다', () => {
    expect(memo(LUMBAR, 'LA354 4', () => {})).toBe('* C-arm 가이드하에 L-SNRB both 3, S1 시행함')
    expect(memo(LUMBAR, 'LA354 4', (p) => (p.CODEMAP.LA354 = { ...p.CODEMAP.LA354, memo: '' }))).toBe('* C-arm 가이드하에 L-SNRB both 3, S1 시행함')
  })

  it('AC-16401.1: {시술}이 없는 문구는 지금처럼 시술 줄과 따로 한 줄이다', () => {
    expect(memo(LUMBAR, 'LA354 4', (p) => (p.CODEMAP.LA354 = { ...p.CODEMAP.LA354, memo: '{표기} {투여량}회 시행' }))).toBe('* C-arm 가이드하에 L-SNRB both 3, S1 시행함\n* SNRB 4회 시행')
  })

  it('AC-16401.1: 이름 바꾸기로 시술 줄에서 메모 이름이 사라지면 문구는 지금처럼 따로 한 줄이다', () => {
    const out = memo(LUMBAR, 'LA354 4', (p) => {
      withOwn(p)
      p.TPL.rename = 'SNRB > 신경근차단술'
    })
    expect(out).toContain('신경근차단술')
    expect(out).toContain('요추부 압통과 하지 방사통으로')
  })

  it('AC-16401.2: 문구의 {표기} · {투여량}도 채운다', () => {
    expect(memo(LUMBAR, 'LA354 4', (p) => (p.CODEMAP.LA354 = { ...p.CODEMAP.LA354, memo: '{표기} {투여량}회: {시술} 시행함' }))).toBe('* SNRB 4회: L-SNRB both 3, S1 시행함')
  })

  it('AC-16401.2: 차트 시술 줄은 그 코드 문구를 틀로 쓰고 따로 줄을 더 내지 않는다', () => {
    expect(memo(LUMBAR, 'LA354 4', withOwn)).toBe('* 요추부 압통과 하지 방사통으로 C-arm guide하 L-SNRB both 3, S1 시행함')
  })

  it('AC-16401.2: 시술 이름별 문구 · 부위별 문구보다 코드 문구가 먼저다', () => {
    expect(
      memo(LUMBAR, 'LA354 4', (p) => {
        withOwn(p)
        p.TPL.byProc = { SNRB: '이름별 {시술} 시행' }
      }),
    ).toBe('* 요추부 압통과 하지 방사통으로 C-arm guide하 L-SNRB both 3, S1 시행함')
  })

  it('AC-16401.3: 차트에 그 시술 줄이 없으면 문구로 한 줄을 내고 {시술}은 메모 이름이다', () => {
    expect(memo('LBP c Rad pain', 'LA354 4', withOwn)).toBe('* 요추부 압통과 하지 방사통으로 C-arm guide하 SNRB 시행함')
  })

  it('AC-16401.2: 같은 문구를 넣은 두 코드를 한 문장으로 묶으면 따로 줄을 또 내지 않는다', () => {
    const out = memo('Lt shoulder pain\nLt shoulder SSNB 시행\nSNB 시행', 'LA247 1\nLA272 1', (p) => {
      p.TPL.joinSameFrame = true
      p.CODEMAP.LA247 = { ...p.CODEMAP.LA247, memo: 'sono {시술} 시행' }
      p.CODEMAP.LA272 = { ...p.CODEMAP.LA272, memo: 'sono {시술} 시행' }
    })
    expect(out).toBe('* sono Lt shoulder SSNB, SNB 시행')
  })

  it('AC-16401.3: 처방만 있는 줄도 {표기} · {투여량}을 채운다', () => {
    expect(memo('LBP c Rad pain', 'LA354 4', (p) => (p.CODEMAP.LA354 = { ...p.CODEMAP.LA354, memo: '{표기} {투여량}회: {시술} 시행함' }))).toBe('* SNRB 4회: SNRB 시행함')
  })

  it('AC-16401.4: 처방하지 않은 코드의 문구는 쓰지 않는다', () => {
    expect(
      memo(LUMBAR, 'LA354 4', (p) => {
        p.CODEMAP.LA999 = { n: 'SNRB', k: 'proc', rg: null, memo: '쓰면 안 되는 {시술} 문구' }
      }),
    ).toBe('* C-arm 가이드하에 L-SNRB both 3, S1 시행함')
  })
})

describe('REQ-16402 레벨 시술의 레벨을 빠뜨리지 않음', () => {
  const plain = (chart: string, rx: string, change: (p: Phrases) => void = () => {}) =>
    memo(chart, rx, (p) => {
      p.TPL.mainCentral = '{시술}'
      change(p)
    })

  it('AC-16402.1: 레벨 · 좌우를 이름 앞에 적어도 남는다', () => {
    expect(plain('LBP\nRt L5 SNRB 시행', 'LA354 1')).toContain('L5')
    expect(plain('LBP\nRt L5 SNRB 시행', 'LA354 1')).toContain('Rt')
    expect(plain('LBP\nRt L4-5 SNRB', 'LA354 1')).toContain('L4')
  })


  it('AC-16402.2: 처방하지 않은 레벨 시술 줄은 쓰지 않는다', () => {
    expect(plain('LBP\nRt L5 SNRB 시행\nMBB L4,5 both', 'LA358 2')).not.toContain('L5')
    expect(plain('LBP\nMBB L4,5 SNRB', 'LA354 1')).not.toContain('L4')
    expect(plain('LBP\nL-MBB L4,5 SNRB', 'LA354 1')).not.toContain('L4')
  })
})
