import { describe, expect, it } from 'vitest'
import type { SamPair } from '@/types/sam'
import { isOkPair, missingNeeds, safeReason } from './pairs'

const pair = (code: string, dx: string[], mode: SamPair['mode']): SamPair => ({ code, dx, mode })

describe('깎인 까닭', () => {
  it('AC-13003.5 심사 낱말이나 짧은 사유 기호만 남기고 이름 · 번호 · 날짜가 든 까닭은 비운다', () => {
    for (const ok of ['의학적 타당성 불인정', 'A 산정착오', 'C 요양급여기준 범위 초과', '횟수 초과(3회)', 'A', 'F02']) expect(safeReason(ok, '가상환자01'), ok).toBe(ok)
    for (const bad of ['홍길동(B)', '홍길동A', '홍 길동', '12345', '900101', '2026-11-03', '26.11.3 조정', '00123 조정', '문의 요망']) expect(safeReason(bad), bad).toBe('')
    expect(safeReason('가상환자01 물리치료 횟수 초과', '가상환자01')).toBe('')
  })
})

describe('병원이 더한 짝', () => {
  it('AC-13002.4 같은 처방에 여러 번 더한 짝은 상병을 합쳐 보고, 배제 상병은 세지 않는다', () => {
    const pairs = [pair('T6154', ['S93'], 'need'), pair('T6154', ['M76'], 'need')]
    expect(missingNeeds(pairs, ['T6154030'], [{ code: 'M766', pos: '부' }])).toEqual([])
    expect(missingNeeds(pairs, ['T6154030'], [{ code: 'M766', pos: '배제' }])).toEqual([{ code: 'T6154', dx: ['S93', 'M76'] }])
  })

  it('AC-13006.4 괜찮음 짝은 그 처방과 그 상병에만 듣는다', () => {
    const pairs = [pair('669502030', ['M17'], 'ok')]
    expect(isOkPair(pairs, '669502030', [{ code: 'M1716', pos: '주' }])).toBe(true)
    expect(isOkPair(pairs, '669502030', [{ code: 'M545', pos: '주' }])).toBe(false)
    expect(isOkPair(pairs, '698500220', [{ code: 'M1716', pos: '주' }])).toBe(false)
  })
})
