import { describe, expect, it } from 'vitest'
import type { DxTrend, TrendDiagnosis } from '@/types/precheck'
import { suggestDx } from './suggest'

// 넣을 상병 추천(specs/claim-dx-suggest). 자료는 모두 지어낸 값이다

const d = (c: string, nm: string, m: number, s = 0, x = 0): TrendDiagnosis => ({ c, nm, m, s, x, l: null })
const trend = (codes: Record<string, TrendDiagnosis[]>): DxTrend => ({
  from: '2025-11-01',
  to: '2026-11-01',
  visits: 0,
  codes: new Map(Object.entries(codes).map(([code, list]) => [code, { n: list.reduce((sum, item) => sum + item.m + item.s + item.x, 0), d: list }])),
  suggestions: [],
})
const NAMES: Record<string, string> = { K21: '위-식도역류병', K30: '기능성 소화불량', K219: '표의 이름', M17: '무릎관절증', M171: '표의 무릎' }
const nameOf = (code: string) => NAMES[code] ?? ''

describe('suggestDx 넣을 상병 추천', () => {
  it('AC-16101.1: 있어야 할 상병에 드는 우리 의원 기록을 많이 쓴 차례로 5개, 그 뒤 아직 없는 있어야 할 상병(수 0), 모두 8개까지', () => {
    const t = trend({
      AA21: [d('K219', '식도염 없는 역류', 10, 20), d('K210', '식도염 있는 역류', 1, 2), d('M545', '요통', 50), d('K30', '기능성 소화불량', 3)],
    })
    expect(suggestDx(['AA21'], ['K21', 'K30', 'K29'], t, nameOf)).toEqual([
      { code: 'K219', name: '식도염 없는 역류', n: 30 },
      { code: 'K210', name: '식도염 있는 역류', n: 3 },
      { code: 'K30', name: '기능성 소화불량', n: 3 },
      { code: 'K29', name: '', n: 0 },
    ])
    // 기록이 없는 처방은 있어야 할 상병만이다
    expect(suggestDx(['ZZ1'], ['K21', 'K30'], t, nameOf)).toEqual([
      { code: 'K21', name: '위-식도역류병', n: 0 },
      { code: 'K30', name: '기능성 소화불량', n: 0 },
    ])
    expect(suggestDx(['AA21'], ['K21'], null, nameOf)).toEqual([{ code: 'K21', name: '위-식도역류병', n: 0 }])
    // 기록은 5개까지(같은 수는 코드 차례), 모두 8개까지
    const many = trend({ M1: ['M170', 'M171', 'M172', 'M173', 'M174', 'M175', 'M179'].map((code, i) => d(code, `무릎 ${i}`, i === 6 ? 9 : 5)) })
    const need = ['M17', 'S80', 'S83', 'S89', 'S82', 'M22', 'M23', 'M24']
    const out = suggestDx(['M1'], need, many, nameOf)
    expect(out.map((row) => row.code)).toEqual(['M179', 'M170', 'M171', 'M172', 'M173', 'S80', 'S83', 'S89'])
    expect(out).toHaveLength(8)
  })

  it('AC-16101.3: 세부 코드가 있는 코드(hasMore)는 more가 붙는다', () => {
    const t = trend({ A1: [d('M171', '무릎', 4)] })
    const hasMore = (code: string) => code === 'M17' || code === 'K29'
    expect(suggestDx(['A1'], ['M17', 'K29', 'K30'], t, nameOf, hasMore)).toEqual([
      { code: 'M171', name: '무릎', n: 4 },
      { code: 'K29', name: '', n: 0, more: true },
      { code: 'K30', name: '기능성 소화불량', n: 0 },
    ])
  })

  it('AC-16101.2: 처방 여럿의 주 · 부 수를 합치고 배제 수는 세지 않으며, 이름은 기록 → 표 → 빈 글이다', () => {
    const t = trend({
      C1: [d('K219', '', 2, 1, 40), d('K211', '배제만', 0, 0, 9)],
      c2: [],
      C2: [d('K219', '두 번째 이름', 4), d('M171', '', 0, 7)],
    })
    expect(suggestDx(['c1', 'C2', 'C1'], ['K21', 'M17'], t, nameOf)).toEqual([
      { code: 'K219', name: '두 번째 이름', n: 7 },
      { code: 'M171', name: '표의 무릎', n: 7 },
    ])
    // 기록 코드는 점 · 소문자도 같은 코드로 본다
    expect(suggestDx(['C9'], ['k21'], trend({ C9: [d('k21.9', '역류', 2)] }), nameOf)).toEqual([{ code: 'K219', name: '역류', n: 2 }])
  })
})
