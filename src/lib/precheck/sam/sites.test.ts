import { describe, expect, it } from 'vitest'
import type { SamDx } from '@/types/sam'
import { siteMiss, SITE_PAIRS } from './sites'

const dx = (...codes: string[]): SamDx[] => codes.map((code, i) => ({ code, pos: i ? '부' : '주' }))
/** '맞음' · '알림'(다른 부위뿐) · '참고'(부위를 모르는 상병이 섞임) */
const look = (code: string, ...codes: string[]) => {
  const miss = siteMiss(code, dx(...codes))
  return miss ? (miss.sure ? '알림' : '참고') : '맞음'
}

describe('부위가 이름에 있는 처방의 부위 맞춤', () => {
  it('AC-13002.3 단하지 부목: 발목 · 발 · 종아리 상병이면 괜찮고, 다른 부위뿐이면 걸린다', () => {
    for (const ok of ['S934', 'S8260', 'S9230', 'M766', 'M722', 'M2557', 'M1007', 'M6266']) expect(look('T6154', ok), ok).toBe('맞음')
    for (const bad of ['S5250', 'M5456', 'M750', 'M170', 'S626', 'J00']) expect(look('T6154030', bad), bad).toBe('알림')
    expect(siteMiss('T6154030', dx('M750'))!.pair.site).toContain('단하지')
  })

  it('AC-13002.3 부위 상병이 부상병에 하나만 있어도 괜찮다. 배제 상병은 세지 않는다', () => {
    expect(look('T6154', 'M5456', 'S934')).toBe('맞음')
    expect(siteMiss('T6154', [{ code: 'M5456', pos: '주' }, { code: 'S934', pos: '배제' }])).not.toBeNull()
  })

  it("AC-13002.3 부위를 알 수 없는 근골격 상병이 섞이면 '참고'로 낮춘다", () => {
    for (const unknown of ['M2559', 'M255', 'M1990', 'M6260', 'T140', 'L0311', 'G629', 'Q660']) expect(look('T6154', unknown), unknown).toBe('참고')
    expect(look('T6154', 'M750', 'M1990')).toBe('참고')
  })

  it('AC-13002.3 팔 · 손가락 · 긴 다리도 부위로 본다', () => {
    for (const [code, ok, bad] of [
      ['T6155', 'S626', 'S934'],
      ['T6155', 'M653', 'M750'],
      ['T6152', 'S525', 'S824'],
      ['T6152', 'M771', 'M170'],
      ['T6151', 'S424', 'S934'],
      ['T6153', 'S835', 'S626'],
      ['T6153', 'M170', 'M5422'],
    ])
      expect([look(code, ok), look(code, bad)], `${code} ${ok} ${bad}`).toEqual(['맞음', '알림'])
  })

  it('AC-13006.2 엑스레이 · 견인: 찍은 부위의 상병이 있어야 한다(장수 · 산정코드와 상관없음)', () => {
    for (const [code, ok, bad] of [
      ['G4104', 'M542', 'M5456'],
      ['G4102', 'M4782', 'M750'],
      ['G4302', 'M546', 'M170'],
      ['G4504', 'M5126', 'M542'],
      ['G4902007', 'M4180', 'M170'],
      ['G5101', 'M160', 'M542'],
      ['G3304', 'M751', 'M542'],
      ['G6204', 'M771', 'M750'],
      ['G6404', 'S525', 'M771'],
      ['G7204', 'M1716', 'M5456'],
      ['G7403', 'S934', 'M170'],
      ['G7504600', 'M722', 'M170'],
      ['G8202', 'S925', 'S626'],
      ['MM051', 'M501', 'M5456'],
      ['MM052', 'M4806', 'M542'],
    ])
      expect([look(code, ok), look(code, bad)], `${code} ${ok} ${bad}`).toEqual(['맞음', '알림'])
  })

  it('AC-13006.2 팔다리 관절 병은 부위 번호가 없어도 척추 처방의 상병이 아니다', () => {
    expect(look('G4302', 'M1990')).toBe('알림')
    expect(look('G4302', 'M6260')).toBe('참고')
    expect(look('G7204', 'M1990')).toBe('참고')
  })

  it('AC-13006.2 척추 병은 부위 번호가 없어도 팔다리 처방의 상병이 아니다', () => {
    expect(look('T6154', 'M545', 'M4189')).toBe('알림')
    expect(look('G4504', 'M4189')).toBe('참고')
    expect(look('G4504', 'M4180')).toBe('맞음')
  })

  it('AC-13002.3 부위 표에 없는 처방이나 상병이 없는 명세서는 보지 않는다', () => {
    expect(look('KK090', 'J00')).toBe('맞음')
    expect(siteMiss('T6154', [])).toBeNull()
    expect(SITE_PAIRS.flatMap((pair) => pair.codes)).toEqual(expect.arrayContaining(['T6151', 'T6152', 'T6153', 'T6154', 'T6155', 'T6060', 'T6061']))
  })

  it('AC-13006.2 보여 줄 상병 예는 모두 그 짝에 맞는 상병이다', () => {
    for (const pair of SITE_PAIRS) for (const code of pair.dx) expect(look(pair.codes[0], code), `${pair.id} ${code}`).not.toBe('알림')
  })
})
