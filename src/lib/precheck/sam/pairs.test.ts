import { describe, expect, it } from 'vitest'
import type { SamClaim, SamDx } from '@/types/sam'
import { siteMiss, SITE_PAIRS } from './pairs'

const dx = (...codes: string[]): SamDx[] => codes.map((code, i) => ({ code, pos: i ? '부' : '주' }))
const miss = (code: string, ...codes: string[]) => siteMiss(code, dx(...codes) as SamClaim['dx'])

describe('부목 · 석고붕대 부위 맞춤', () => {
  it('AC-13002.3 단하지 부목: 발목 · 발 · 종아리 상병이면 괜찮고, 다른 부위뿐이면 걸린다', () => {
    for (const ok of ['S934', 'S8260', 'S9230', 'M766', 'M722', 'M2557', 'M1007']) expect(miss('T6154', ok), ok).toBeNull()
    for (const bad of ['S5250', 'M5456', 'M750', 'M170', 'S626', 'J00']) expect(miss('T6154030', bad)?.site, bad).toContain('단하지')
  })

  it('AC-13002.3 부위 상병이 부상병에 하나만 있어도 괜찮다. 배제 상병은 세지 않는다', () => {
    expect(miss('T6154', 'M5456', 'S934')).toBeNull()
    expect(siteMiss('T6154', [{ code: 'M5456', pos: '주' }, { code: 'S934', pos: '배제' }])).not.toBeNull()
  })

  it('AC-13002.3 부위를 알 수 없는 근골격 상병이면 걸리지 않는다', () => {
    for (const unknown of ['M2559', 'M6266', 'M255', 'M1000', 'T140', 'L0311', 'G629', 'Q660']) expect(miss('T6154', unknown), unknown).toBeNull()
  })

  it('AC-13002.3 팔 · 손가락 · 긴 다리도 부위로 본다', () => {
    expect(miss('T6155', 'S626')).toBeNull()
    expect(miss('T6155', 'M653')).toBeNull()
    expect(miss('T6155', 'S934')).not.toBeNull()
    expect(miss('T6152', 'S525')).toBeNull()
    expect(miss('T6152', 'M771')).toBeNull()
    expect(miss('T6152', 'S824')).not.toBeNull()
    expect(miss('T6151', 'S424')).toBeNull()
    expect(miss('T6153', 'S835')).toBeNull()
    expect(miss('T6153', 'M170')).toBeNull()
    expect(miss('T6153', 'S626')).not.toBeNull()
  })

  it('AC-13002.3 부위 표에 없는 처방이나 상병이 없는 명세서는 보지 않는다', () => {
    expect(miss('KK090', 'J00')).toBeNull()
    expect(siteMiss('T6154', [])).toBeNull()
    expect(SITE_PAIRS.flatMap((pair) => pair.codes)).toEqual(expect.arrayContaining(['T6151', 'T6152', 'T6153', 'T6154', 'T6155', 'T6060', 'T6061']))
  })
})
