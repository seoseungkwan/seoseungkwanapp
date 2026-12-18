import { describe, expect, it } from 'vitest'
import type { Visit } from '@/types/precheck'
import { createMemoEngine, neutralPhrases, validatePhrases } from './index'
import type { Phrases } from './types'

// 좌우 · 레벨 칸이 있는 틀도 한 문장으로(specs/memo-code-text REQ-16405). 가짜 진료만 쓴다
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
  p.TPL.mark = ''
  p.CODEMAP.LA354 = { ...p.CODEMAP.LA354, n: 'SNRB' }
  change(p)
  const checked = validatePhrases(p)
  if (!checked.ok) throw new Error(JSON.stringify(checked.errors))
  return createMemoEngine(checked.value, {}).fullText(visit(chart, rx, checked.value))
}
const FRAME = '요추부 압통과 하지 방사통으로 C-arm guide하에 {부위}-{시술} {영문방향} {레벨} 시행함'
const CHART = 'LBP c Rad pain\nMBB L 3,4,5 both\nSNRB Rt L5'
const RX = 'LA358 3\nLA354 1'
const frame = (join: boolean) => (p: Phrases) => {
  p.TPL.mainCentral = FRAME
  if (join) p.TPL.joinSameFrame = true
}

describe('REQ-16405: 좌우 · 레벨 칸이 있는 틀도 한 문장으로', () => {
  it('AC-16405.1: 켜면 줄마다 그린 뒤 앞뒤 같은 말은 한 번만 쓴다', () => {
    expect(memo(CHART, RX, frame(true))).toBe('요추부 압통과 하지 방사통으로 C-arm guide하에 L-MBB both 3,4,5, L-SNRB Rt 5 시행함')
  })

  it('AC-16405.1: 문구의 앞뒤 고정 글만 한 번 쓰고, 칸에서 온 같은 글(부위 L)은 줄마다 남긴다', () => {
    const out = memo('LBP\nMBB L 3,4,5 both\nSNRB L5 Rt', RX, (p) => {
      p.TPL.byRegion = { lumbar: '요추 협착 방사통으로 인해 c-arm 가이드하에 {부위} {시술} {레벨} {영문방향} 시행함' }
      p.TPL.joinSameFrame = true
    })
    expect(out).toBe('요추 협착 방사통으로 인해 c-arm 가이드하에 L MBB 3,4,5 both, L SNRB 5 Rt 시행함')
  })

  it('AC-16405.1: 앞뒤에 같은 낱말이 없으면 묶지 않는다', () => {
    const out = memo(CHART, RX, (p) => {
      p.TPL.mainCentral = '{영문방향} {시술}'
      p.TPL.joinSameFrame = true
    })
    expect(out.split('\n')).toHaveLength(2)
  })

  it('AC-16405.1: 줄마다 다른 칸이 없는 틀({시술}뿐)은 그린 뒤 묶지 않는다', () => {
    const out = memo('shoulder pain\nRt SSNB\nRt ANB', 'LA247 1\nLA346 1', (p) => {
      p.TPL.mainPeripheral = '{시술}'
      p.TPL.sideMode = 'chart'
      p.TPL.joinSameFrame = true
    })
    expect(out).toBe('SSNB Rt\nANB Rt')
  })

  it('AC-16405.2: 끄면 지금처럼 줄마다 나온다', () => {
    expect(memo(CHART, RX, frame(false))).toBe('요추부 압통과 하지 방사통으로 C-arm guide하에 L-MBB both 3,4,5 시행함\n요추부 압통과 하지 방사통으로 C-arm guide하에 L-SNRB Rt 5 시행함')
  })
})
