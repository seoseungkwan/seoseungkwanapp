import { describe, expect, it } from 'vitest'
import type { RxLine, Visit } from '@/types/precheck'
import { fullText, ourClinicPhrases, prepareVisit, type Phrases } from './index'

// IA·건초내주사 줄 좌우가 사라지는 고장(claim-memo-tune REQ-9401, design.md 3-1). 차트 글·수량은 지어낸 값이다

const NO_TABLES = {}
const rx = (code: string, qty: number | null = 1): RxLine => ({ code, name: code, qty, benefit: true, pay: '급여' })
const visit = (lines: string[], rows: RxLine[]): Visit => ({ key: 't1', chart: '900001', date: '2026-11-20', month: '2026-11', name: '가상환자01', lines, hints: lines.map(() => null), rx: rows, dx: [], memosInBit: [] })
const memo = (lines: string[], rows: RxLine[], p: Phrases) => fullText(prepareVisit(visit(lines, rows), p, NO_TABLES), p, NO_TABLES)
/** 운영 같은 틀: TPL.iaEtc·TPL.ts에 {영문방향}, IA·건초내주사 줄 좌우 켬(iaSide) */
const marked = (side = true, iaEtc = 'IA inject of joint- {영문방향} {부위}{약제}', ts = '{영문방향} {부위}  건초내주사 시행{약제}') => {
  const p = ourClinicPhrases()
  p.TPL.iaEtc = iaEtc
  p.TPL.ts = ts
  if (side) p.memoRules = { ...p.memoRules, iaSide: true }
  return p
}
const sideOn = () => {
  const p = ourClinicPhrases()
  p.memoRules = { ...p.memoRules, iaSide: true }
  return p
}

describe('REQ-9401 방향 칸 틀에서 IA·건초내주사 줄 좌우', () => {
  it("AC-9401.1: iaEtc 'IA inject of joint- {영문방향} {부위}{약제}', iaSide 켬, KK090 수량 1, 차트 'Rt shoulder IA'면 좌우가 한 번 들어간다", () => {
    expect(memo(['Rt shoulder IA'], [rx('KK090')], marked())).toBe('◈IA inject of joint- Rt shoulder')
  })

  it("AC-9401.2: ts '{영문방향} {부위}  건초내주사 시행{약제}', iaSide 켬, KK062 수량 1, 차트 'Rt 3rd finger TS', dexa 넣기면 손가락 앞에 좌우가 한 번이다", () => {
    expect(memo(['Rt 3rd finger TS'], [rx('KK062'), rx('A19')], marked())).toBe('◈Rt 3rd finger 건초내주사 시행(dexa)')
  })

  it("AC-9401.3: KK090 수량 2(both는 둘), 차트 'both knee IA', 조영제 넣기면 방향 자리에 both 한 번이다", () => {
    expect(memo(['both knee IA'], [rx('KK090', 2), rx('A41')], marked())).toBe('◈IA inject of joint- both knee(조영제)')
  })

  it("AC-9401.4: 틀 '{한글방향} {부위} 건초내주사 시행{약제}', iaSide 켬, 차트 'Lt wrist TS'면 부위 안 Lt는 빠지고 방향 자리에 좌측 한 번이다", () => {
    expect(memo(['Lt wrist TS'], [rx('KK062')], marked(true, undefined, '{한글방향} {부위} 건초내주사 시행{약제}'))).toBe('◈좌측 wrist 건초내주사 시행')
  })

  it("AC-9401.4: iaEtc '{한글방향}' 틀도 차트 'Rt knee IA'면 우측 한 번이다", () => {
    expect(memo(['Rt knee IA'], [rx('KK090')], marked(true, 'IA inject of joint- {한글방향} {부위}{약제}'))).toBe('◈IA inject of joint- 우측 knee')
  })

  it("AC-9401.5: KK090 수량 2, 차트 'Rt knee IA'·'Lt shoulder IA'면 방향 자리는 비고 부위 안 좌우가 남는다(빈칸이 둘 이어지지 않는다)", () => {
    expect(memo(['Rt knee IA', 'Lt shoulder IA'], [rx('KK090', 2)], marked())).toBe('◈IA inject of joint- Rt knee, Lt shoulder')
  })

  it('AC-9401.5: 건초내주사 줄도 부위 좌우가 둘이면 방향 자리는 비고 부위 안 좌우가 남는다', () => {
    expect(memo(['Rt wrist TS', 'Lt knee TS'], [rx('KK062', 2)], marked())).toBe('◈Rt wrist, Lt knee 건초내주사 시행')
  })

  it('AC-9401.6: iaSide 끔이면 방향 칸 틀이어도 지금 글 그대로다', () => {
    const off = marked(false)
    expect(memo(['Rt shoulder IA'], [rx('KK090')], off)).toBe('◈IA inject of joint- shoulder')
    expect(memo(['Rt 3rd finger TS'], [rx('KK062'), rx('A19')], off)).toBe('◈3rd finger 건초내주사 시행(dexa)')
    expect(memo(['both knee IA'], [rx('KK090', 2), rx('A41')], off)).toBe('◈IA inject of joint- both knee(조영제)')
    expect(memo(['Rt knee IA', 'Lt shoulder IA'], [rx('KK090', 2)], off)).toBe('◈IA inject of joint- knee, shoulder')
  })

  it('AC-9401.6: 방향 칸이 없는 틀(기본 문구)은 iaSide 켬이어도 지금 글 그대로다', () => {
    const p = sideOn()
    expect(memo(['Rt shoulder IA'], [rx('KK090')], p)).toBe('◈IA injection of - Rt shoulder')
    expect(memo(['Rt 3rd finger TS'], [rx('KK062'), rx('A19')], p)).toBe('◈Rt 3rd finger 건초내주사 시행(dexa)')
    expect(memo(['both knee IA'], [rx('KK090', 2), rx('A41')], p)).toBe('◈IA injection of - Both knee(조영제)')
    expect(memo(['Rt knee IA', 'Lt shoulder IA'], [rx('KK090', 2)], p)).toBe('◈IA injection of - Rt knee, Lt shoulder')
    expect(memo(['Rt shoulder IA'], [rx('KK090')], ourClinicPhrases())).toBe('◈IA injection of - shoulder')
  })

  it('AC-9401.6: 부위에 좌우가 없는 줄(빈칸 포함)은 방향 칸 틀이어도 지금 글 그대로다', () => {
    const p = marked()
    expect(memo(['knee IA'], [rx('KK090')], p)).toBe('◈IA inject of joint- knee')
    expect(memo(['Rt knee pain', 'Rt shoulder pain'], [rx('KK090')], p)).toBe('◈IA inject of joint- [부위 확인]')
  })
})
