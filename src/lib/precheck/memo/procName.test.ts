import { describe, expect, it } from 'vitest'
import type { Visit } from '@/types/precheck'
import { createMemoEngine, neutralPhrases, validatePhrases } from './index'
import type { Phrases } from './types'

// {시술}은 이름만 · 척추 레벨 범위(specs/memo-code-text REQ-16403 · REQ-16404). 가짜 진료만 쓴다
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
const central = (tpl: string) => (p: Phrases) => {
  p.TPL.mainCentral = tpl
}
const count = (all: string, part: string) => all.split(part).length - 1

describe('REQ-16403: {시술}은 이름만, 좌우 · 레벨은 제 칸으로', () => {
  it('AC-16403.1: 좌우 · 레벨 칸이 함께 있으면 {시술}에 시술 이름만 넣는다', () => {
    expect(memo('LBP\nMBB L 3,4,5 both', 'LA358 3', central('{C-arm} {시술} {좌우} {레벨} {시행함}'))).toBe('C-arm guide 하에 MBB both 3,4,5 시행함')
    expect(memo('LBP\nRt L4,5 MBB 시행', 'LA358 2', central('{시술} {영문방향} {레벨} 시행함'))).toBe('MBB Rt 4,5 시행함')
  })

  it('AC-16403.1: 빈칸 없이 붙인 틀도 레벨 · 좌우를 두 번 내지 않는다', () => {
    const out = memo('LBP\nMBB L 3,4,5 both', 'LA358 3', central('{C-arm}{시술}{좌우}{레벨}{시행함}'))
    expect(count(out, '3,4,5')).toBe(1)
    expect(count(out, 'both')).toBe(1)
    expect(count(out, 'MBB')).toBe(1)
  })

  it('AC-16403.2: {시술}만 있는 틀은 지금처럼 차트 줄 글 그대로다', () => {
    expect(memo('LBP\nMBB L 3,4,5 both', 'LA358 3', central('C-arm 가이드하에 {시술} 시행함'))).toBe('C-arm 가이드하에 MBB L 3,4,5 both 시행함')
  })

  it('AC-16403.2: 차트 줄에서 시술 이름을 못 찾으면 줄 글 그대로다', () => {
    const out = memo('LBP\nMBB L 3,4,5 both', 'LA358 3', (p) => {
      p.TPL.mainCentral = '{시술} {레벨} 시행함'
      p.TPL.rename = 'MBB > 내측지차단술'
    })
    expect(out).toContain('내측지차단술')
  })
})

describe('REQ-16403: 빼면 안 되는 것은 남긴다', () => {
  it('AC-16403.1: 줄마다 좌우가 다르면 그 줄 차트의 좌우를 좌우 칸에 그대로 옮긴다', () => {
    const out = memo('shoulder pain\nRt SSNB\nLt ANB', 'LA247 1\nLA346 1', (p) => {
      p.TPL.mainPeripheral = '{시술} {좌우} 시행'
      p.TPL.sideMode = 'chart'
    })
    expect(out).toBe('SSNB Rt 시행\nANB Lt 시행')
  })

  it('AC-16403.1: 좌우 쓰지 않음으로 정한 코드는 좌우를 칸으로 옮기지 않는다', () => {
    const out = memo('shoulder pain\nRt shoulder SSNB', 'LA247 1', (p) => {
      p.TPL.mainPeripheral = '{한글방향} {시술} 시행'
      p.TPL.sideByCode = { LA247: 'omit' }
    })
    expect(out).toBe('shoulder SSNB 시행')
  })

  it('AC-16403.1: 한 줄에 시술이 둘이면 좌우 · 레벨을 빼지 않는다', () => {
    expect(memo('LBP\nMBB L4,5 both, SNRB L5 Rt', 'LA358 2\nLA354 1', central('{C-arm} {시술} {좌우} {레벨} {시행함}'))).toContain('MBB L4,5 both, SNRB L5 Rt')
  })

  it('AC-16403.1: 용량 · 날짜 숫자(1.5cc · 5 days)는 레벨로 빼지 않는다', () => {
    expect(memo('LBP\nMBB 1.5cc L4,5 Rt', 'LA358 2', central('{시술} {영문방향} {레벨} 시행'))).toBe('MBB 1.5cc Rt 4,5 시행')
    expect(memo('LBP\nMBB pain 5 days', 'LA358 1', central('{시술} / {레벨}'))).toBe('MBB pain 5 days / 5')
  })
})

describe('REQ-16404: 척추 레벨은 그 부위에 있는 숫자만', () => {
  const level = (chart: string) => memo(`LBP\n${chart}`, 'LA358 1', central('레벨 {레벨}'))
  it('AC-16404.1: 부위 글자 뒤 숫자가 그 부위 범위 밖이면 건너뛰고 다음 묶음을 본다', () => {
    expect(level('MBB L 9 L4,5 Rt')).toBe('레벨 4,5')
    expect(level('MBB S 7')).toBe('레벨 [레벨 확인]')
  })
  it('AC-16404.1: 범위 안 숫자는 레벨이다(C8 신경근 · T12 · S1)', () => {
    expect(level('MBB C 7,8 Rt')).toBe('레벨 7,8')
    expect(level('MBB T11,12 Rt')).toBe('레벨 11,12')
    expect(level('MBB L5, S1 Rt')).toBe('레벨 5,S1')
  })
})
