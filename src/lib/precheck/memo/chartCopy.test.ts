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

  it('AC-10720.1: 시술 줄이 둘이면 한 줄 모드는 한 문장(AC-10721.2 다), 줄 모드는 줄바꿈으로 차트 차례대로 잇는다', () => {
    const two: Row = { key: 't', lines: ['무릎 통증', 'Rt PDNB L5 시행함', 'Rt FNB, SNB 시행함'], rx: [rx('LA357'), rx('LA274'), rx('LA272')] }
    expect(render(base('{차트시술}'), [two]).get('t')).toBe('Rt PDNB L5, Rt FNB, SNB 시행함')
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

describe('AC-10721 옮길 때 이유 글 · 끝 표시 떼기, 시술 칸 없으면 처방 이름 줄', () => {
  const MBB = 'C-arm guide하 Both MBB L4-5-S1, PDNB 시행함'
  const spine = [rx('LA357'), rx('LA358')]

  it('AC-10721.2: 시술 시작 앞의 이유 글(…으로)과 끝의 (t) 표시를 뗀다', () => {
    const row: Row = { key: 'a', lines: ['허리통증', '요추부 압통과 하지 방사통으로 C-arm guide하 Both MBB L4-5-S1, PDNB 시행함 (t)'], rx: spine }
    expect(render(base('{차트시술}'), [row]).get('a')).toBe(MBB)
  })

  it('AC-10721.1: 시술 줄이 없으면 처방 시술 이름이 든 줄(영상 줄)을 옮기고 앞 글을 뗀다', () => {
    const row: Row = { key: 'b', lines: ['허리부터 우측다리로', 'x-ray) both knee OA kl grade2/2* 요추부 압통과 하지 방사통으로 C-arm guide하 Both MBB L4-5-S1, PDNB 시행함(t)', '3일후 2차 주사 치료'], rx: spine }
    expect(render(base('{차트시술}'), [row]).get('b')).toBe(MBB)
  })

  it('AC-10721.2: 이유 글이 없는 줄은 그대로다', () => {
    expect(render(base('{차트시술}'), [elbow]).get('e')).toBe(ELBOW)
    const knee: Row = { key: 'k', lines: ['무릎 통증', 'Rt PDNB L5 FNB,SNB, 관절강내 주사 시행함'], rx: [rx('LA357'), rx('LA274'), rx('LA272'), rx('KK090')] }
    expect(render(base('{차트시술}'), [knee]).get('k')).toBe('Rt PDNB L5 FNB,SNB, 관절강내 주사 시행함')
  })
  it('AC-10721.2: 줄 끝의 (LE:P) · #3 같은 표시를 남지 않을 때까지 뗀다', () => {
    const row: Row = { key: 'l', lines: ['좌측 팔꿈치 통증', 'Lt RNB, ANB, CPB, 신경간내 주사 시행 (LE:P) #3'], rx: [rx('LA251'), rx('LA346')] }
    expect(render(base('{차트시술}'), [row]).get('l')).toBe('Lt RNB, ANB, CPB, 신경간내 주사 시행')
    const both: Row = { key: 'b2', lines: ['양측 팔꿈치 통증', 'BOTH  MNB, UNB, PIN, supf. RNB , CPB 시행함 #2'], rx: [rx('LA251')] }
    expect(render(base('{차트시술}'), [both]).get('b2')).toBe('BOTH  MNB, UNB, PIN, supf. RNB , CPB 시행함')
  })

  it('AC-10721.5: 처방에 없는 시술(IA) 줄은 옮기지 않고 처방 시술 이름이 든 줄만 옮기며 끝의 #.편측을 뗀다', () => {
    const row: Row = { key: 's', lines: ['sono) Rt. shoulder', 'IA(Tt) subscap(t)', 'IA(t) subscap (pdrn)', 'IA(t) subscap pdrn', '어깨 주사', 'Rt  PDNB C6,7 SSNB, ANB , 신경간내 주사 시행함 #.편측', '일주일 후 f.u'], rx: [rx('LA357'), rx('LA346')] }
    expect(render(base('{차트시술}'), [row]).get('s')).toBe('Rt  PDNB C6,7 SSNB, ANB , 신경간내 주사 시행함')
  })

  it('AC-10721.4: 연골주사 날은 차트 줄을 옮기지 않고 엔진 줄로 한 문장(연골주사 먼저 · 차트의 시행함, 확인 표시는 뒤)', () => {
    const row: Row = { key: 'c', lines: ['무릎 통증', 'x-ray) both knee OA kl grade 2/2', '연골주사 BOTH knee IA injection 비엠히알주 2차 관절강내 주사 시행함', 'BOTH FNB, SNB 시행함'], rx: [rx('KK090'), rx('BMHA', '비엠히알주'), rx('LA274'), rx('LA272')] }
    const out = render(base('{차트시술}'), [row]).get('c') ?? ''
    expect(out).not.toContain('관절강내 주사')
    expect(out).toMatch(/^[^,\n]*연골주사 2회차, /)
    expect(out).toBe('양측 슬관절 강내 연골주사 2회차, FNB, SNB 시행함 [코드 확인: 비엠히알주]')
  })
  it('AC-10721.4: 연골주사 약 문구에 K-L 줄이 있으면 문장 다음 줄에 둔다(콘쥬란)', () => {
    let p = setAt(base('{차트시술}'), '/CODEMAP/CONJ', { n: '콘쥬란', k: 'drug', rg: null, cartilage: true, cartilageMemo: '{좌우} 슬관절 콘쥬란 {회차}회차\nK-L Grade (II/II)' })
    for (const proc of ['KK090', 'LA272', 'LA274']) p = setAt(p, `/procedureDrugs/${proc}/콘쥬란`, { use: 'exclude' })
    const row: Row = { key: 'k', lines: ['무릎 통증', 'Rt knee IA injection 콘쥬란 3차 관절강내 주사 시행함', 'Rt FNB, SNB 시행함'], rx: [rx('KK090'), rx('CONJ', '콘쥬란(CONJURAN)'), rx('LA274'), rx('LA272')] }
    expect(render(p, [row]).get('k')).toMatch(/^\S+ 슬관절 콘쥬란 3회차, FNB, SNB 시행함\nK-L Grade \(II\/II\)$/)
  })
  it('AC-10721.2: 시행 문장 두 줄은 이유 글을 떼고 한 문장으로 잇는다(적기 줄은 뺀다)', () => {
    const row: Row = { key: 'j', lines: ['괜찮아지고 있다', 'ESWT 는 효과가 좋다', '요추부 압통과 하지 방사통으로 C-arm guide하 LT MBB L4-5-S1, PDNB 시행함(t)', '환측 굴곡/신전근 부위 근막통 동반되어 신경간내주사 시행함', '3일후 3차 주사 치료'], rx: spine }
    expect(render(base('{차트시술}'), [row]).get('j')).toBe('C-arm guide하 LT MBB L4-5-S1, PDNB, 신경간내주사 시행함')
  })

  it('AC-10721.2: 앞 글 끝의 좌우 말은 남긴다', () => {
    const row: Row = { key: 'z', lines: ['어깨 통증', '어깨 통증으로 좌측 PDNB C6,7 시행함'], rx: [rx('LA357')] }
    expect(render(base('{차트시술}'), [row]).get('z')).toBe('좌측 PDNB C6,7 시행함')
  })

  it('AC-10721.1: 시행 문장 없이 적기만 한 날은 옮기지 않고 틀이 빈 글일 때처럼 그린다', () => {
    const row: Row = { key: 'm', lines: ['back pain', 'r/o 흉추통', 'MBB, bilateral T4/5/6', 'T-PDNB, bilateral', '다음주'], rx: spine }
    expect(render(base('{차트시술}'), [row]).get('m')).toBe(render(base(''), [row]).get('m'))
  })
  it('AC-10721.2: 약 이름 · 2차 같은 한글은 이유 글이 아니라 떼지 않는다', () => {
    const row: Row = { key: 'h', lines: ['연골주사', 'Rt knee IA injection 비엠히알주 2차 관절강내 주사 시행함', 'Rt FNB, SNB 시행함'], rx: [rx('KK090'), rx('LA272'), rx('LA274')] }
    // 하이튼튼처럼 KK090 이름이 '관절강내 주사'면 시술 시작 자리가 '관절강내'다
    const named = setAt(base('{차트시술}'), '/CODEMAP/KK090/n', '관절강내 주사')
    expect(render(named, [row]).get('h')).toBe('Rt knee IA injection 비엠히알주 2차 관절강내 주사, Rt FNB, SNB 시행함')
  })
})

describe('AC-10721.8 · AC-10721.9 끝맺음 · 처방에 있으면 이름 넣기', () => {
  const shoulderRow: Row = { key: 'h', lines: ['어깨 통증', '어깨 통증으로 좌측 PDNB C6,7 시행'], rx: [rx('LA357')] }
  it('AC-10721.8: 틀 끝맺음이 있으면 차트 끝 시행을 떼고 틀 끝맺음을 쓴다', () => {
    expect(render(base('{차트시술} 시행함'), [shoulderRow]).get('h')).toBe('좌측 PDNB C6,7 시행함')
  })
  it('AC-10721.8: 틀이 {차트시술}뿐이면 차트 끝맺음 그대로', () => {
    expect(render(base('{차트시술}'), [shoulderRow]).get('h')).toBe('좌측 PDNB C6,7 시행')
  })
  const mbb: Row = { key: 'm', lines: ['허리 통증', 'C-arm guide하 LT MBB L4-5-S1 시행함'], rx: [rx('LA358'), rx('LA357')] }
  it('AC-10721.9: add 참인 처방 시술 이름이 옮긴 글에 없으면 맨 끝(끝맺음 앞)에 덧붙인다', () => {
    expect(render(setAt(base('{차트시술}'), '/CODEMAP/LA357/add', true), [mbb]).get('m')).toBe('C-arm guide하 LT MBB L4-5-S1, PDNB 시행함')
    expect(render(setAt(base('{차트시술} 시행함'), '/CODEMAP/LA357/add', true), [mbb]).get('m')).toBe('C-arm guide하 LT MBB L4-5-S1, PDNB 시행함')
  })
  it('AC-10721.9: add 칸이 없으면 덧붙이지 않는다', () => {
    expect(render(base('{차트시술}'), [mbb]).get('m')).toBe('C-arm guide하 LT MBB L4-5-S1 시행함')
  })
})
