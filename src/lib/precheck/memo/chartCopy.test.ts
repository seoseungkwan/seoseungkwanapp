import { describe, expect, it } from 'vitest'
import type { ClaimMonth, History, RxLine, Visit } from '@/types/precheck'
import { cartilageRound } from '@/workers/precheck/holeChoices'
import { setAt } from './autoFields'
import { allowedTokens, createMemoEngine, neutralPhrases, validatePhrases } from './index'
import type { Phrases } from './types'

// 차트 시술 줄 그대로(memo-auto REQ-10720, design.md 4-6) · 히알루로니다제는 연골주사가 아님. 지어낸 진료만 쓴다

const rx = (code: string, name = code, benefit = true): RxLine => ({ code, name, qty: 1, benefit, pay: benefit ? '급여' : '비급여' })
const ENZYME = rx('BMH', '비엠히루니다제주(히알루로니다제)', false)

type Row = { key: string; lines: string[]; rx: RxLine[] }

function monthOf(list: Row[]): ClaimMonth {
  const visits: Visit[] = list.map((row, i) => ({ key: row.key, chart: `C${i}`, date: '2026-09-01', month: '2026-09', name: `가상${i}`, lines: row.lines, hints: row.lines.map(() => null), rx: row.rx, dx: [], memosInBit: [] }))
  const rxByDay: ClaimMonth['rxByDay'] = new Map()
  const history: History = new Map()
  for (const v of visits) rxByDay.set(v.chart, new Map([[v.date, v.rx]]))
  return { period: { from: '2026-09-01', to: '2026-09-30' }, visits, history, historyRange: { from: '2025-10-01', to: '2026-09-30' }, rxByDay, rxDayOrder: [], hasDx: false } as unknown as ClaimMonth
}

/** 그 설정으로 그린 진료마다 메모 */
function render(phrases: Phrases, list: Row[]): Map<string, string> {
  const engine = createMemoEngine(phrases, {})
  return new Map(engine.analyzeMonth(monthOf(list)).map((v) => [v.key, engine.fullText(v)]))
}

/** 사유 문장 없이 한 줄 · 기호 없음 · 대문자 좌우 — 그 위에 틀을 얹는다 */
const base = (sentence: string, join: 'oneLine' | 'lines' = 'oneLine'): Phrases => {
  let p = neutralPhrases()
  for (const [key, value] of [['ia2', ''], ['itv', ''], ['mark', ''], ['lineJoin', join], ['sideStyle', 'upper'], ['sentence', sentence]] as const) p = setAt(p, `/TPL/${key}`, value)
  return p
}

const ELBOW = 'Lt MNB, UNB, PIN, supf. RNB , ANB , CPB 관절강내주사 시행함'
const elbow: Row = { key: 'e', lines: ['왼쪽 어깨, 팔꿈치', ELBOW], rx: [rx('KK090'), rx('LA251'), rx('LA346'), rx('LA347')] }

describe('AC-10720.1 한 줄 문장 틀의 {차트시술}', () => {
  it('AC-10720.1: 시술 줄 원래 글을 띄어쓰기까지 그대로 옮기고 좌우 모양(대문자)을 입히지 않는다', () => {
    expect(render(base('{차트시술}'), [elbow]).get('e')).toBe(ELBOW)
  })

  it('AC-10720.1: 시술 줄이 둘이면 한 줄 모드는 빈칸, 줄 모드는 줄바꿈으로 차트 차례대로 잇는다', () => {
    const two: Row = { key: 't', lines: ['무릎 통증', 'Rt PDNB L5 시행함', 'Rt FNB, SNB 시행함'], rx: [rx('LA357'), rx('LA274'), rx('LA272')] }
    expect(render(base('{차트시술}'), [two]).get('t')).toBe('Rt PDNB L5 시행함 Rt FNB, SNB 시행함')
    expect(render(base('{차트시술}', 'lines'), [two]).get('t')).toBe('Rt PDNB L5 시행함\nRt FNB, SNB 시행함')
  })

  it('AC-10720.1: 틀의 다른 글은 그대로 두고 그 자리에 시술 줄을 넣는다', () => {
    expect(render(base('{차트시술} #'), [elbow]).get('e')).toBe(`${ELBOW} #`)
  })

  it('AC-10720.1: 시술 줄이 없는 진료는 한 줄 문장 틀이 빈 글일 때와 똑같이 그린다', () => {
    const none: Row = { key: 'n', lines: ['허리 통증'], rx: [rx('LA357')] }
    expect(render(base('{차트시술}'), [none]).get('n')).toBe(render(base(''), [none]).get('n'))
  })

  it('AC-10720.1: 사유 문장은 지금처럼 뒤에 붙는다', () => {
    const p = setAt(base('{차트시술}'), '/TPL/ia2', '2부위 사유 글')
    const out = render(p, [elbow]).get('e') ?? ''
    expect(out.startsWith(ELBOW)).toBe(true)
    if (out !== ELBOW) expect(out).toBe(`${ELBOW} 2부위 사유 글`)
  })

  it('AC-10720.1: {차트시술}은 한 줄 문장 틀 칸에서만 쓸 수 있다', () => {
    const p = neutralPhrases()
    expect(allowedTokens('TPL.sentence', p)).toContain('차트시술')
    expect(allowedTokens('TPL.main', p)).not.toContain('차트시술')
    expect(validatePhrases(setAt(p, '/TPL/sentence', '{차트시술}')).ok).toBe(true)
    expect(validatePhrases(setAt(p, '/TPL/main', '{차트시술}')).ok).toBe(false)
  })
})

describe('AC-10720.4 히알루로니다제는 연골주사 약이 아니다', () => {
  it('AC-10720.4: 효소 히알루로니다제가 든 관절강내 주사 진료에 연골주사 · [회차 확인]이 생기지 않는다', () => {
    const out = render(neutralPhrases(), [{ ...elbow, rx: [...elbow.rx, ENZYME] }]).get('e') ?? ''
    expect(out).not.toContain('연골주사')
    expect(out).not.toContain('[회차 확인]')
  })

  it('AC-10720.4: 히알루론산 약은 지금처럼 연골주사 약이다', () => {
    const out = render(neutralPhrases(), [{ key: 'h', lines: ['Rt knee pain', 'Rt knee IA 시행함'], rx: [rx('KK090'), rx('HYA', '히알루론산나트륨주', false)] }]).get('h') ?? ''
    expect(out).toContain('연골주사')
  })

  it('AC-10720.4: 빈칸 고르기도 히알루로니다제 줄을 연골주사 회차로 읽지 않는다', () => {
    expect(cartilageRound('히알루로니다제 2회차')).toBeNull()
    expect(cartilageRound('hyaluronidase 2회차')).toBeNull()
    expect(cartilageRound('히알루론산 2회차')).toBe(2)
  })
})
