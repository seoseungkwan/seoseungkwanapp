import { describe, expect, it } from 'vitest'
import type { RxLine, Visit } from '@/types/precheck'
import { fullText, ourClinicPhrases, prepareVisit, type Phrases } from './index'

// MBB 레벨 — 척추 글자를 숫자에 붙여 쓰기(claim-memo-tune REQ-9402, design.md 3-2). 차트 글은 지어낸 값이다

const NO_TABLES = {}
const rx = (code: string, qty: number | null = 1): RxLine => ({ code, name: code, qty, benefit: true, pay: '급여' })
const visit = (lines: string[], rows: RxLine[]): Visit => ({ key: 't1', chart: '900001', date: '2026-11-20', month: '2026-11', name: '가상환자01', lines, hints: lines.map(() => null), rx: rows, dx: [], memosInBit: [] })
const memo = (lines: string[], rows: RxLine[], p: Phrases) => fullText(prepareVisit(visit(lines, rows), p, NO_TABLES), p, NO_TABLES)
const tight = (on: boolean | undefined, levelSep?: string) => {
  const p = ourClinicPhrases()
  if (on !== undefined) p.TPL.levelTight = on
  if (levelSep) p.TPL.levelSep = levelSep
  return p
}

describe('REQ-9402 레벨 글자 붙여 쓰기', () => {
  it("AC-9402.1: TPL.levelTight 켬이면 엔진 줄 'MBB L 4,5,6 Rt'가 'MBB L4,5,6 Rt'다(쉼표는 그대로)", () => {
    expect(memo(['L-spine pain', 'MBB L 4,5,6 Rt'], [rx('LA358')], tight(false))).toBe('◈MBB L 4,5,6 Rt')
    expect(memo(['L-spine pain', 'MBB L 4,5,6 Rt'], [rx('LA358')], tight(true))).toBe('◈MBB L4,5,6 Rt')
  })

  it("AC-9402.1: 'MBB C 5,6'은 'MBB C5,6'이고 S 레벨이 섞여도 첫 척추 글자만 붙는다", () => {
    expect(memo(['neck pain', 'MBB C 5,6 Rt'], [rx('LA358')], tight(true))).toBe('◈MBB C5,6 Rt')
    expect(memo(['L-spine pain', 'MBB L 5,S1 Lt'], [rx('LA358')], tight(true))).toBe('◈MBB L5,S1 Lt')
  })

  it('AC-9402.1: 이미 붙은 글자는 그대로이고 레벨 사이 글자 설정(dash)과 함께 써도 사이 글자는 그대로다', () => {
    expect(memo(['MBB L4,5,6 Rt'], [rx('LA358')], tight(true))).toBe('◈MBB L4,5,6 Rt')
    expect(memo(['L-spine pain', 'MBB L 4,5,6 Rt'], [rx('LA358')], tight(true, 'dash'))).toBe('◈MBB L4-5-6 Rt')
  })

  it('AC-9402.1: 레벨 시술 이름이 없는 줄은 바꾸지 않는다', () => {
    const out = memo(['L-spine pain', 'MBB L 4,5 Rt', 'Rt knee IA'], [rx('LA358'), rx('KK090')], tight(true))
    // 넷째 줄부터는 2부위 사유 문장이다
    expect(out.split('\n').slice(0, 3)).toEqual(['◈MBB L4,5 Rt', '', '◈IA injection of - knee'])
  })

  it('AC-9402.2: 칸이 없거나 끔이면 지금과 한 글자도 같다', () => {
    for (const p of [tight(undefined), tight(false)]) {
      expect(memo(['L-spine pain', 'MBB L 4,5,6 Rt'], [rx('LA358')], p)).toBe('◈MBB L 4,5,6 Rt')
      expect(memo(['neck pain', 'MBB C 5,6 Rt'], [rx('LA358')], p)).toBe('◈MBB C 5,6 Rt')
    }
  })
})
