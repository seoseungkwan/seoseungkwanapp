import { describe, expect, it } from 'vitest'
import type { Visit } from '@/types/precheck'
import { createMemoEngine, diffPhrases, neutralPhrases, validatePhrases } from './index'
import type { Phrases } from './types'

// 말초 시술 코드 · 같은 틀 한 문장(specs/memo-periph). 가짜 진료만 쓴다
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
  p.TPL.mainPeripheral = 'sono 가이드하에 {시술} 시행함'
  p.TPL.mainCentral = 'C-arm 가이드하에 {시술} 시행함'
  change(p)
  const checked = validatePhrases(p)
  if (!checked.ok) throw new Error(JSON.stringify(checked.errors))
  return createMemoEngine(checked.value, {}).fullText(visit(chart, rx, checked.value))
}
const SHOULDER = 'Lt shoulder pain\nLt shoulder SSNB 시행\nSNB 시행'
const SHOULDER_RX = 'LA247 1\nLA272 1'

describe('REQ-16301 말초 시술 코드 목록', () => {
  it('AC-16301.1: 목록이 없으면 Central이 아닌 시술은 모두 Peripheral 문구다', () => {
    expect(memo(SHOULDER, SHOULDER_RX, () => {})).toBe('◈sono 가이드하에 Lt shoulder SSNB 시행함\n◈sono 가이드하에 SNB 시행함')
    expect(memo(SHOULDER, SHOULDER_RX, (p) => (p.TPL.mainPeripheralCodes = ' '))).toBe('◈sono 가이드하에 Lt shoulder SSNB 시행함\n◈sono 가이드하에 SNB 시행함')
  })

  it('AC-16301.2: 목록에 든 코드만 Peripheral, 나머지는 기본 문구, Central이 이긴다', () => {
    const out = memo(SHOULDER, SHOULDER_RX, (p) => {
      p.TPL.mainPeripheralCodes = 'LA247'
      p.TPL.main = '{시술}'
    })
    expect(out).toBe('◈sono 가이드하에 Lt shoulder SSNB 시행함\n◈SNB')
    const central = memo('LBP\nMBB L4,5 both 시행', 'LA358 2', (p) => (p.TPL.mainPeripheralCodes = 'LA358, LA247'))
    expect(central).toBe('◈C-arm 가이드하에 MBB L4,5 both 시행함')
  })
})

describe('REQ-16302 같은 틀 시술은 한 문장으로', () => {
  it('AC-16302.1: 꺼져 있으면 시술마다 문장이다', () => {
    expect(memo(SHOULDER, SHOULDER_RX, (p) => (p.TPL.joinSameFrame = false))).toBe('◈sono 가이드하에 Lt shoulder SSNB 시행함\n◈sono 가이드하에 SNB 시행함')
  })

  it('AC-16302.2: 켜면 이어진 같은 틀 줄을 한 문장으로, 틀이 다르면 묶지 않는다', () => {
    expect(memo(SHOULDER, SHOULDER_RX, (p) => (p.TPL.joinSameFrame = true))).toBe('◈sono 가이드하에 Lt shoulder SSNB, SNB 시행함')
    const mixed = memo('LBP\nMBB L4,5 both 시행\nSNB 시행', 'LA358 2\nLA272 1', (p) => (p.TPL.joinSameFrame = true))
    expect(mixed.split('\n')[0]).toBe('◈C-arm 가이드하에 MBB L4,5 both 시행함')
    expect(mixed).not.toContain('MBB L4,5 both, ')
  })

  it('AC-16302.2: 틀이 {시술}뿐이면 켜도 묶지 않는다(줄마다 그대로)', () => {
    expect(
      memo(SHOULDER, SHOULDER_RX, (p) => {
        p.TPL.joinSameFrame = true
        p.TPL.mainPeripheral = '{시술}'
      }),
    ).toBe('◈Lt shoulder SSNB\n◈SNB')
  })

  it('AC-16302.2: 고정 멘트 단추로 만든 틀({Sono} {시술} {시행함})도 켜면 묶는다', () => {
    const on = (p: Phrases) => {
      p.TPL.joinSameFrame = true
      p.TPL.mainPeripheral = '{Sono} {시술} {시행함}'
    }
    expect(memo(SHOULDER, SHOULDER_RX, on).split('\n')).toHaveLength(1)
    expect(memo(SHOULDER, SHOULDER_RX, on)).toContain('SSNB, SNB')
  })

  it('AC-16302.2 AC-16405.1: 시술마다 값이 다른 칸({영문방향} 등)이 든 틀은 줄마다 그린 뒤 앞뒤 같은 말로 묶는다', () => {
    const frame = (p: Phrases) => (p.TPL.mainPeripheral = '{영문방향} sono 가이드하에 {시술} 시행함')
    const off = memo(SHOULDER, 'LA247 1\nLA272 2', frame)
    const on = memo(SHOULDER, 'LA247 1\nLA272 2', (p) => {
      frame(p)
      p.TPL.joinSameFrame = true
    })
    expect(off.split('\n')).toHaveLength(2)
    expect(on).toBe('◈Lt sono 가이드하에 shoulder SSNB, both sono 가이드하에 SNB 시행함')
  })

  it('AC-16302.3: 참거짓만 받고 바뀜 목록 이름은 같은 틀 시술 한 문장으로', () => {
    const bad = neutralPhrases() as unknown as { TPL: Record<string, unknown> }
    bad.TPL.joinSameFrame = '예'
    const checked = validatePhrases(bad)
    expect(checked.ok).toBe(false)
    if (!checked.ok) expect(checked.errors.map((e) => e.path)).toContain('TPL.joinSameFrame')
    const on = neutralPhrases()
    on.TPL.joinSameFrame = true
    const row = diffPhrases(neutralPhrases(), on).find((r) => r.path === 'TPL.joinSameFrame')
    expect(row).toMatchObject({ label: '같은 틀 시술 한 문장으로', before: '끔', after: '켬' })
  })
})
