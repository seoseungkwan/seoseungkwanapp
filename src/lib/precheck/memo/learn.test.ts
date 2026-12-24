import { describe, expect, it } from 'vitest'
import {
  FIXED_FALLBACK,
  LEARN_KINDS_MAX,
  LEARN_MAX,
  LEARN_WAIT_MAX,
  SITE_FALLBACK,
  applyLearned,
  diffLines,
  fillTemplate,
  literalSlots,
  matchPattern,
  neutralPhrases,
  overLearnLimit,
  personalHit,
  slotWords,
  styleChange,
  toPattern,
  toSlot,
  whenCount,
  type LearnContext,
  type LearnRule,
  type LearnWait,
  type LearnWhen,
  type LineFact,
  type Phrases,
} from './index'
import { autoLearn, autoLines, counterWaits, fromHits, holeCount, keptLearned, learnLines, lineSlots, openSlots, personalTest, pinnedSlots, resting, revertedLearned, sameWhen, waitKey, type AutoLearnInput } from './learn'

// 청구 메모 학습 순수 함수(specs/claim-learn design.md 2~5절). 학습은 엔진 글 위에 덧씌운다. 시험 글·코드·차트는 지어낸 값이다

const P = (tpl: Record<string, unknown> = {}): Phrases => {
  const value = neutralPhrases()
  value.TPL = { ...value.TPL, ...tpl }
  return value
}
const W = (tpl: Record<string, unknown> = {}) => slotWords(P(tpl))

const rule = (patch: Partial<LearnRule> = {}): LearnRule => ({
  id: 'l00000001',
  name: 'LA358 · 허리',
  kind: 'replace',
  from: '',
  to: '',
  after: '',
  when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] },
  on: true,
  left: 3,
  made: '2026-11-28',
  ...patch,
})

const ctx = (patch: Partial<LearnContext> = {}): LearnContext => ({
  codes: new Set(['LA358', 'KK090']),
  regions: new Set(['lumbar']),
  chartText: 'LBP\nMBB L3,4 Lt C-arm',
  doctors: ['D01'],
  words: W(),
  ...patch,
})

const MBB = '◈Lt L3,4 MBB 시행 (C-arm guide 하에)'
const MBB_FROM = '{좌우} {레벨} MBB 시행 (C-arm guide 하에)'
const IA = '◈IA injection of - Rt knee'
const IA_FROM = 'IA injection of - {좌우} {부위}'

describe('AC-9301.4 바뀌는 칸 글자 목록(slotWords)', () => {
  it('AC-9301.4: 좌우 글자는 Rt·Lt·both·우측·좌측·양측·Right·Left·Both와 병원 좌우 표기이고, 줄 앞 표시를 함께 준다', () => {
    const words = W()
    for (const word of ['Rt', 'Lt', 'both', 'Both', '우측', '좌측', '양측', 'Right', 'Left']) expect(words.side, word).toContain(word)
    expect(words.side).not.toContain('RT')
    expect(W({ sideStyle: 'upper' }).side).toEqual(expect.arrayContaining(['RT', 'LT', 'BOTH']))
    expect(W({ sideStyle: 'dot' }).side).toEqual(expect.arrayContaining(['Rt.', 'Lt.']))
    expect(W({ sideStyle: 'koShort' }).side).toEqual(expect.arrayContaining(['우', '좌', '양']))
    expect(words.mark).toBe('◈')
    expect(W({ mark: '▶' }).mark).toBe('▶')
  })

  it('AC-9301.4: 부위 글자는 병원 부위 영어 표기(없으면 기본)·영어 부위 이름·한글 부위 이름이고, 한 글자 표기(L·C)는 넣지 않는다', () => {
    const words = W()
    for (const word of ['knee', 'shoulder', 'upper extremity', 'rib', 'neck', 'arm', '슬관절', '요추부', '견관절']) expect(words.site, word).toContain(word)
    expect(words.site).not.toContain('L')
    expect(words.site).not.toContain('C')
    expect(W({ siteNames: { ...SITE_FALLBACK, knee: 'Knee joint' } }).site).toContain('Knee joint')
  })
})

describe('AC-9302.1 줄 틀(toPattern·matchPattern·fillTemplate)', () => {
  it('AC-9302.1: 엔진 줄의 좌우·레벨·부위 글자를 {좌우}·{레벨}·{부위}로 바꾸고 줄 앞 표시를 뗀다', () => {
    const words = W()
    expect(toPattern(MBB, words)).toBe(MBB_FROM)
    expect(toPattern(IA, words)).toBe(IA_FROM)
    expect(toPattern('◈우측 슬관절 IA', words)).toBe('{좌우} {부위} IA')
    expect(toPattern('◈MBB L4, L5, S1 both', words)).toBe('MBB {레벨} {좌우}')
    expect(toPattern('◈MBB L4-5-S1 both', words)).toBe('MBB {레벨} {좌우}')
    expect(toPattern('Lt MBB 4,5 시행함.', words)).toBe('{좌우} MBB {레벨} 시행함.')
    expect(toPattern('  ◈MBB   L4,5   Rt  ', words)).toBe('MBB {레벨} {좌우}')
  })

  it('AC-9302.1: 레벨·부위가 아닌 글자(C-arm·1.5cc·K-L grade 3·단어 안의 글자)는 그대로 둔다', () => {
    const words = W()
    expect(toPattern('C-arm guide 하에 1.5cc', words)).toBe('C-arm guide 하에 1.5cc')
    expect(toPattern('K-L grade 3', words)).toBe('K-L grade 3')
    expect(toPattern('Ltx kneecap PDRN2', words)).toBe('Ltx kneecap PDRN2')
  })

  it('AC-9302.1: 줄 전체가 틀과 맞으면 잡은 값을 준다(앞뒤·사이 빈칸·줄 앞 표시는 보지 않는다)', () => {
    const words = W()
    expect(matchPattern(MBB_FROM, MBB, words)).toEqual({ 좌우: 'Lt', 레벨: 'L3,4' })
    expect(matchPattern(MBB_FROM, '  ◈ Rt   L4,5,S1 MBB 시행 (C-arm guide 하에) ', words)).toEqual({ 좌우: 'Rt', 레벨: 'L4,5,S1' })
    expect(matchPattern(IA_FROM, '◈IA injection of - both shoulder', words)).toEqual({ 좌우: 'both', 부위: 'shoulder' })
  })

  it('AC-9302.1: 줄 일부만 맞거나 칸 자리에 그 종류 글자가 없으면 맞지 않는다(틀 글자는 정규식 글자가 아니다)', () => {
    const words = W()
    expect(matchPattern(MBB_FROM, `${MBB} 추가`, words)).toBeNull()
    expect(matchPattern(MBB_FROM, '◈Xt L3,4 MBB 시행 (C-arm guide 하에)', words)).toBeNull()
    expect(matchPattern(MBB_FROM, '◈Lt L3,4 MBB 시행 xC-arm guide 하에)', words)).toBeNull()
    expect(matchPattern('a.b {좌우}', 'axb Rt', words)).toBeNull()
    expect(matchPattern('MBB {레벨}', 'MBB 3', words)).toBeNull()
  })

  it('AC-9302.1: 한 줄에 같은 칸이 두 번이면 첫 값을 쓴다', () => {
    expect(matchPattern('{좌우} knee, {좌우} ankle', 'Rt knee, Lt ankle', W())).toEqual({ 좌우: 'Rt' })
  })

  it('AC-9302.1: 문장 틀의 칸을 잡은 값으로 채우고, 없는 칸은 [좌우 확인]·[레벨 확인]·[부위 확인]이다', () => {
    expect(fillTemplate('{좌우} {레벨} MBB 시행함', { 좌우: 'Lt', 레벨: 'L3,4' })).toBe('Lt L3,4 MBB 시행함')
    expect(fillTemplate('{좌우} {부위} {레벨}', {})).toBe('[좌우 확인] [부위 확인] [레벨 확인]')
    expect(fillTemplate('{부위} {약제}', { 부위: 'knee' })).toBe('knee {약제}')
  })
})

describe("AC-9301.4 학습 문장의 '글자 그대로'(literalSlots·toSlot)", () => {
  it('AC-9301.4: {} 없이 쓴 좌우·레벨·부위 글자를 나온 차례로 한 번씩 알린다', () => {
    const words = W()
    expect(literalSlots('Lt L3,4 MBB 시행 knee', words)).toEqual([
      { word: 'Lt', slot: '좌우' },
      { word: 'L3,4', slot: '레벨' },
      { word: 'knee', slot: '부위' },
    ])
    expect(literalSlots('Rt knee, Rt ankle', words)).toEqual([
      { word: 'Rt', slot: '좌우' },
      { word: 'knee', slot: '부위' },
      { word: 'ankle', slot: '부위' },
    ])
  })

  it('AC-9301.4: 바뀌는 칸·C-arm·숫자 하나는 알리지 않는다', () => {
    expect(literalSlots('{좌우} {레벨} MBB 시행 (C-arm guide 하에) 1회', W())).toEqual([])
  })

  it('AC-9301.4: 레벨은 척추 글자(C·T·L·S)가 붙은 것만 알린다 — 전화번호·날짜 같은 숫자 묶음은 [{레벨}로 바꾸기] 권유가 없다', () => {
    const words = W()
    expect(literalSlots('Rt L4,5 MBB 시행 010-1234-5678', words)).toEqual([
      { word: 'Rt', slot: '좌우' },
      { word: 'L4,5', slot: '레벨' },
    ])
    expect(literalSlots('MBB 4,5 시행 2026-11-28', words)).toEqual([])
  })

  it('AC-9301.4: [{좌우}로 바꾸기]는 그 글자를 모두 바뀌는 칸으로 바꾸고, 그 뒤에는 그 글자를 알리지 않는다', () => {
    const words = W()
    const to = toSlot('Lt L3,4 MBB, Lt facet', { word: 'Lt', slot: '좌우' }, words)
    expect(to).toBe('{좌우} L3,4 MBB, {좌우} facet')
    expect(literalSlots(to, words)).toEqual([{ word: 'L3,4', slot: '레벨' }])
    expect(toSlot(to, { word: 'L3,4', slot: '레벨' }, words)).toBe('{좌우} {레벨} MBB, {좌우} facet')
  })
})

describe('AC-9302.1 AC-9302.2 덧씌우기(applyLearned)', () => {
  const text = [IA, MBB, '◈두 부위 시술 사유.'].join('\n')

  it('AC-9302.1: 줄 바꿈 학습은 틀과 맞는 줄을 학습 문장으로 바꾸고 칸은 그 줄 값으로 채운다(줄 앞 표시는 다시 붙인다)', () => {
    const r = rule({ from: MBB_FROM, to: '{좌우} {레벨} MBB 시행함 (C-arm guided)' })
    expect(applyLearned(text, [r], ctx(), undefined)).toEqual({
      text: [IA, '◈Lt L3,4 MBB 시행함 (C-arm guided)', '◈두 부위 시술 사유.'].join('\n'),
      used: ['l00000001'],
    })
  })

  it('AC-9302.1: 줄 틀에 없는 칸이 학습 문장에 있으면 그 자리는 [부위 확인]이고, 학습 문장 앞 표시는 겹치지 않는다', () => {
    const r = rule({ from: MBB_FROM, to: '◈{부위} {좌우} MBB' })
    expect(applyLearned(MBB, [r], ctx(), undefined).text).toBe('◈[부위 확인] Lt MBB')
  })

  it('AC-9302.2: 줄 더함 학습은 앞 줄 틀과 맞는 첫 줄 바로 뒤에 더하고, 칸은 그 앞 줄 값으로 채운다', () => {
    const r = rule({ kind: 'add', after: IA_FROM, to: '{좌우} {부위} 초음파 유도 하 시행' })
    expect(applyLearned(text, [r], ctx(), undefined)).toEqual({
      text: [IA, 'Rt knee 초음파 유도 하 시행', MBB, '◈두 부위 시술 사유.'].join('\n'),
      used: ['l00000001'],
    })
  })

  it('AC-9302.2: 앞 줄 틀과 맞는 줄이 없거나 앞 줄 틀이 비면 메모 끝에 더한다', () => {
    const none = rule({ kind: 'add', after: 'SSNB {좌우}', to: 'Sono guide 하에 시행' })
    expect(applyLearned(text, [none], ctx(), undefined).text).toBe(`${text}\nSono guide 하에 시행`)
    const empty = rule({ kind: 'add', after: '', to: 'Sono guide 하에 시행' })
    expect(applyLearned(text, [empty], ctx(), undefined).text).toBe(`${text}\nSono guide 하에 시행`)
  })

  it('AC-9302.2: 같은 글 줄이 이미 있으면 더하지 않는다', () => {
    const r = rule({ kind: 'add', after: IA_FROM, to: 'Lt L3,4 MBB 시행 (C-arm guide 하에)' })
    expect(applyLearned(text, [r], ctx(), undefined)).toEqual({ text, used: [] })
  })

  it('AC-9302.2: 줄 뺌 학습은 틀과 맞는 줄을 뺀다', () => {
    const r = rule({ kind: 'remove', from: IA_FROM })
    expect(applyLearned(text, [r], ctx(), undefined)).toEqual({ text: [MBB, '◈두 부위 시술 사유.'].join('\n'), used: ['l00000001'] })
  })

  it('AC-9302.2: 뺀 줄 뒤에 더하는 학습은 그 자리에 들어간다', () => {
    const gone = rule({ id: 'l00000001', kind: 'remove', from: IA_FROM })
    const add = rule({ id: 'l00000002', kind: 'add', after: IA_FROM, to: 'knee IA 대신 Sono guide 하에 시행' })
    expect(applyLearned(text, [gone, add], ctx(), undefined)).toEqual({
      text: ['knee IA 대신 Sono guide 하에 시행', MBB, '◈두 부위 시술 사유.'].join('\n'),
      used: ['l00000001', 'l00000002'],
    })
  })

  describe('REQ-18701 줄을 뺀 자리의 빈 줄(memo-blank-line)', () => {
    const drop = (line: string, n = 1) => rule({ id: `l0000000${n}`, kind: 'remove', from: line })
    const memo = (lines: string[], rules: LearnRule[]) => applyLearned(lines.join('\n'), rules, ctx(), undefined).text.split('\n')

    it('AC-18701.1: 맨 위 줄을 빼면 빈 줄 없이 남은 첫 줄로 시작한다', () => {
      expect(memo(['◈가', '', '◈나', '', '사유'], [drop('가')])).toEqual(['◈나', '', '사유'])
      expect(memo(['◈가', '◈나', '', '◈다'], [drop('가'), drop('나', 2)])).toEqual(['◈다'])
      expect(memo(['◈가', '', '◈나', '', '사유'], [drop('가'), drop('나', 2)])).toEqual(['사유'])
    })

    it('AC-18701.2: 앞뒤에 빈 줄이 있는 가운데 줄을 빼면 빈 줄은 하나만 남는다', () => {
      expect(memo(['◈가', '', '◈나', '', '사유'], [drop('나')])).toEqual(['◈가', '', '사유'])
      expect(memo(['◈가', '', '◈나', '◈다', '', '사유'], [drop('나'), drop('다', 2)])).toEqual(['◈가', '', '사유'])
    })

    it('AC-18701.1·AC-18701.2: 뺀 줄 앞에 이미 쌓인 빈 줄도 맨 앞이면 없애고 가운데면 하나만 남긴다', () => {
      expect(memo(['', '◈가', '', '◈나'], [drop('가')])).toEqual(['◈나'])
      expect(memo(['◈가', '', '', '◈나', '', '사유'], [drop('나')])).toEqual(['◈가', '', '사유'])
    })

    it('AC-18701.2: 한쪽에만 빈 줄이 있으면 그 빈 줄은 그대로다', () => {
      expect(memo(['◈가', '◈나', '', '사유'], [drop('나')])).toEqual(['◈가', '', '사유'])
      expect(memo(['◈가', '', '◈나', '◈다'], [drop('나')])).toEqual(['◈가', '', '◈다'])
    })

    it('AC-18701.3: 맨 아래 줄을 빼면 남은 마지막 줄로 끝나고, 다 빼면 빈 글이다', () => {
      expect(memo(['◈가', '', '◈나', '', '사유'], [drop('사유')])).toEqual(['◈가', '', '◈나'])
      expect(memo(['◈가', '', '사유'], [drop('가'), drop('사유', 2)])).toEqual([''])
    })

    it('AC-18701.3: 끝에 더하는 학습이 있으면 앞 빈 줄 하나를 두고 온다', () => {
      const add = rule({ id: 'l00000009', kind: 'add', after: '', to: '새 줄' })
      expect(memo(['◈가', '', '사유'], [drop('사유'), add])).toEqual(['◈가', '', '새 줄'])
      expect(memo(['◈가', '', '사유'], [drop('가'), drop('사유', 2), add])).toEqual(['새 줄'])
      expect(memo(['◈가', '◈나'], [drop('나'), add])).toEqual(['◈가', '새 줄'])
    })

    it('AC-18701.4: 뺀 줄이 없거나 그 자리에 더한 줄이 들어가면 빈 줄은 그대로다', () => {
      const odd = ['', '◈가', '', '', '◈나', '']
      expect(memo(odd, [rule({ from: '가', to: '다' })])).toEqual(['', '◈다', '', '', '◈나', ''])
      const add = rule({ id: 'l00000009', kind: 'add', after: '나', to: '새 줄' })
      expect(memo(['◈가', '', '◈나', '', '사유'], [drop('나'), add])).toEqual(['◈가', '', '새 줄', '', '사유'])
      // 뺀 줄과 닿지 않은 빈 줄은 다듬지 않는다
      expect(memo(['◈가', '◈나', '◈다', '', '', '사유'], [drop('가')])).toEqual(['◈나', '◈다', '', '', '사유'])
    })

    it('AC-18701.5: 줄 출처를 이은 글이 메모 글과 같다', () => {
      const result = applyLearned(['◈가', '', '◈나', '', '사유'].join('\n'), [drop('나')], ctx(), undefined, 'origins')
      expect(result.origins.map((origin) => origin.line).join('\n')).toBe(result.text)
      expect(result.origins.map((origin) => origin.engine)).toEqual(['◈가', '', '사유'])
    })
  })

  it('AC-9302.1: 학습이 없거나 맞는 줄이 없으면 글은 한 글자도 같다', () => {
    expect(applyLearned(text, [], ctx(), undefined)).toEqual({ text, used: [] })
    expect(applyLearned(text, [rule({ from: 'SSNB {좌우}', to: 'x' })], ctx(), undefined)).toEqual({ text, used: [] })
  })

  it('AC-9302.1: 같은 학습이 여러 줄에 쓰여도 used에는 한 번이다', () => {
    const r = rule({ from: MBB_FROM, to: '{좌우} {레벨} MBB' })
    expect(applyLearned(`${MBB}\n◈Rt L4,5 MBB 시행 (C-arm guide 하에)`, [r], ctx(), undefined)).toEqual({
      text: '◈Lt L3,4 MBB\n◈Rt L4,5 MBB',
      used: ['l00000001'],
    })
  })

  it('AC-9302.1: 한 줄 모드(oneLine)는 글 전체를 한 줄로 보고 줄 바꿈 학습만 쓴다', () => {
    const one = '◈IA injection of - Rt knee, Lt L3,4 MBB'
    const swap = rule({ id: 'l00000001', from: 'IA injection of - {좌우} {부위}, {좌우} {레벨} MBB', to: '{좌우} {부위} IA, {레벨} MBB' })
    const add = rule({ id: 'l00000002', kind: 'add', to: '더한 줄' })
    const gone = rule({ id: 'l00000003', kind: 'remove', from: 'IA injection of - {좌우} {부위}, {좌우} {레벨} MBB' })
    expect(applyLearned(one, [swap, add], ctx(), 'oneLine')).toEqual({ text: '◈Rt knee IA, L3,4 MBB', used: ['l00000001'] })
    expect(applyLearned(one, [gone, add], ctx(), 'oneLine')).toEqual({ text: one, used: [] })
  })
})

describe('AC-9302.3 학습 조건', () => {
  const swap = (when: Partial<LearnRule['when']>) => rule({ from: MBB_FROM, to: 'X', when: { codes: [], regions: [], chartWords: [], withCodes: [], doctors: [], ...when } })
  const used = (when: Partial<LearnRule['when']>, c: Partial<LearnContext> = {}) => applyLearned(MBB, [swap(when)], ctx(c), undefined).used.length === 1

  it('AC-9302.3: 처방 코드는 고른 코드가 모두 그 진료 처방에 있을 때만(대소문자 무시)', () => {
    expect(used({ codes: ['LA358'] })).toBe(true)
    expect(used({ codes: ['LA358', 'KK090'] })).toBe(true)
    expect(used({ codes: ['LA358', 'MM410'] })).toBe(false)
    expect(used({ codes: ['LA358'] }, { codes: new Set(['la358']) })).toBe(true)
  })

  it('AC-9302.3: 부위는 고른 부위가 모두 그 진료 부위에 있을 때만', () => {
    expect(used({ regions: ['lumbar'] })).toBe(true)
    expect(used({ regions: ['lumbar', 'knee'] })).toBe(false)
  })

  it('AC-9302.3: 차트에 쓴 말은 그 진료 차트 글에 있을 때만(대소문자·띄어쓰기 무시, 여럿이면 모두)', () => {
    expect(used({ chartWords: ['c-arm'] })).toBe(true)
    expect(used({ chartWords: ['mbb  l3,4'] })).toBe(true)
    expect(used({ chartWords: ['MBBL3'] })).toBe(true)
    expect(used({ chartWords: ['C-arm', '초음파'] })).toBe(false)
  })

  it('AC-9302.3: 함께 한 다른 시술은 고른 코드가 모두 그 진료 처방에 있을 때만', () => {
    expect(used({ codes: ['LA358'], withCodes: ['KK090'] })).toBe(true)
    expect(used({ codes: ['LA358'], withCodes: ['KK090', 'MM410'] })).toBe(false)
  })

  it('AC-9302.3: 진료한 원장님은 고른 코드가 그 진료 진료의에 있을 때만이고, 진료의를 모르면 맞지 않는다', () => {
    expect(used({ doctors: ['D01'] })).toBe(true)
    expect(used({ doctors: ['D02'] })).toBe(false)
    expect(used({ doctors: ['D01'] }, { doctors: [] })).toBe(false)
  })

  it('AC-9302.3: 켠 조건이 모두 맞아야 하고, 켠 조건이 하나도 없는 학습은 쓰지 않는다', () => {
    expect(used({ codes: ['LA358'], regions: ['lumbar'], chartWords: ['C-arm'], withCodes: ['KK090'], doctors: ['D01'] })).toBe(true)
    expect(used({ codes: ['LA358'], regions: ['lumbar'], chartWords: ['C-arm'], withCodes: ['KK090'], doctors: ['D02'] })).toBe(false)
    expect(used({})).toBe(false)
  })

  it('AC-9302.3: 켠 조건 수는 칩마다 하나, 원장님은 몇 명을 골라도 하나다', () => {
    expect(whenCount({ codes: ['LA358', 'KK090'], regions: ['lumbar'], chartWords: ['C-arm'], withCodes: ['MM410'], doctors: ['D01', 'D02'] })).toBe(6)
    expect(whenCount({ codes: [], regions: [], chartWords: [], withCodes: [], doctors: [] })).toBe(0)
  })
})

describe('AC-9302.4 맞는 학습이 여럿일 때', () => {
  const base = { from: MBB_FROM }
  const two = { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] }
  const three = { ...two, chartWords: ['C-arm'] }

  it('AC-9302.4: 켠 조건 수가 많은 학습 하나만 쓴다', () => {
    const a = rule({ ...base, id: 'l0000000a', to: 'A', when: three, made: '2026-11-01' })
    const b = rule({ ...base, id: 'l0000000b', to: 'B', when: two, made: '2026-11-20' })
    expect(applyLearned(MBB, [a, b], ctx(), undefined)).toEqual({ text: '◈A', used: ['l0000000a'] })
    expect(applyLearned(MBB, [b, a], ctx(), undefined)).toEqual({ text: '◈A', used: ['l0000000a'] })
  })

  it('AC-9302.4: 조건 수가 같으면 나중에 만든 학습, 만든 날도 같으면 목록 뒤의 학습을 쓴다', () => {
    const a = rule({ ...base, id: 'l0000000a', to: 'A', when: two, made: '2026-11-20' })
    const b = rule({ ...base, id: 'l0000000b', to: 'B', when: two, made: '2026-11-01' })
    expect(applyLearned(MBB, [a, b], ctx(), undefined).text).toBe('◈A')
    expect(applyLearned(MBB, [b, a], ctx(), undefined).text).toBe('◈A')
    const c = rule({ ...base, id: 'l0000000c', to: 'C', when: two, made: '2026-11-20' })
    expect(applyLearned(MBB, [a, c], ctx(), undefined).text).toBe('◈C')
    expect(applyLearned(MBB, [c, a], ctx(), undefined).text).toBe('◈A')
  })

  it('AC-9302.4: 줄 바꿈과 줄 뺌도 같은 차례로 하나만 고른다', () => {
    const swap = rule({ ...base, id: 'l0000000a', to: 'A', when: two })
    const gone = rule({ ...base, id: 'l0000000b', kind: 'remove', to: '', when: three })
    expect(applyLearned(MBB, [swap, gone], ctx(), undefined)).toEqual({ text: '', used: ['l0000000b'] })
  })

  it('AC-9302.4: 꺼 둔 학습은 조건이 더 많아도 쓰지 않는다', () => {
    const off = rule({ ...base, id: 'l0000000a', to: 'A', when: three, on: false })
    const on = rule({ ...base, id: 'l0000000b', to: 'B', when: two })
    expect(applyLearned(MBB, [off, on], ctx(), undefined)).toEqual({ text: '◈B', used: ['l0000000b'] })
    expect(applyLearned(MBB, [off], ctx(), undefined)).toEqual({ text: MBB, used: [] })
  })
})

describe('AC-9301.2 줄 차이(diffLines)', () => {
  it('AC-9301.2: 같으면(앞뒤 빈칸·빈 줄 무시) 차이가 없다', () => {
    expect(diffLines('A\nB', ' A \n\n  B ')).toEqual([])
  })

  it('AC-9301.2: 바꾼 줄·더한 줄·뺀 줄과 바로 앞의 엔진 줄', () => {
    expect(diffLines('A\nB\nC', 'A\nB2\nC')).toEqual([{ kind: 'replace', old: 'B', new: 'B2', before: 'A' }])
    expect(diffLines('A\nB', 'A\nX\nB')).toEqual([{ kind: 'add', old: '', new: 'X', before: 'A' }])
    expect(diffLines('A\nB', 'X\nA\nB')).toEqual([{ kind: 'add', old: '', new: 'X', before: '' }])
    expect(diffLines('A\nB\nC', 'A\nC')).toEqual([{ kind: 'remove', old: 'B', new: '', before: 'A' }])
  })

  it('AC-9301.2: 붙어 있는 뺌과 더함은 하나씩 짝지어 바꿈이고, 남는 더함은 그 무리의 마지막 엔진 줄 뒤다', () => {
    expect(diffLines('A\nB\nC', 'A\nB2\nX\nC')).toEqual([
      { kind: 'replace', old: 'B', new: 'B2', before: 'A' },
      { kind: 'add', old: '', new: 'X', before: 'B' },
    ])
    expect(diffLines('A\nB\nC\nD', 'A\nZ\nD')).toEqual([
      { kind: 'replace', old: 'B', new: 'Z', before: 'A' },
      { kind: 'remove', old: 'C', new: '', before: 'B' },
    ])
  })
})

describe('AC-9303.1 모양 고침 알아보기(styleChange)', () => {
  it('AC-9303.1: 좌우 표기만 다르면 sideStyle 고침이다', () => {
    const p = P()
    const change = styleChange('◈Lt L3,4 MBB 시행', '◈좌측 L3,4 MBB 시행', p)
    expect(change).toEqual({ field: 'sideStyle', label: '좌우 표기', from: 'Lt', to: '좌측', patch: { TPL: { ...p.TPL, sideStyle: 'ko' } } })
    expect(styleChange('◈MBB L4,5 both', '◈MBB L4,5 BOTH', p)).toMatchObject({ field: 'sideStyle', from: 'both', to: 'BOTH', patch: { TPL: { sideStyle: 'upper' } } })
    expect(styleChange('우측 knee IA', 'Rt knee IA', P({ sideStyle: 'ko' }))).toMatchObject({ field: 'sideStyle', from: '우측', to: 'Rt', patch: { TPL: { sideStyle: 'Rt' } } })
  })

  it('AC-9303.1: 부위 영어 표기 하나만 다르면 siteNames 고침이다(없던 칸은 기본 표기에서 그 칸만 바꾼다)', () => {
    const p = P()
    expect(styleChange(IA, '◈IA injection of - Rt knee joint', p)).toEqual({
      field: 'siteNames',
      label: '부위 표기',
      from: 'knee',
      to: 'knee joint',
      at: 'knee',
      patch: { TPL: { ...p.TPL, siteNames: { ...SITE_FALLBACK, knee: 'knee joint' } } },
    })
  })

  it('AC-9303.1: 고정 문구 글 하나만 다르면 fixedPhrases 고침이다', () => {
    const p = P()
    expect(styleChange(MBB, '◈Lt L3,4 MBB 시행 (C-arm guided)', p)).toEqual({
      field: 'fixedPhrases',
      label: '고정 문구',
      from: 'C-arm guide 하에',
      to: 'C-arm guided',
      at: 'C-arm',
      patch: { TPL: { ...p.TPL, fixedPhrases: FIXED_FALLBACK.map((row) => (row.token === 'C-arm' ? { ...row, text: 'C-arm guided' } : { ...row })) } },
    })
  })

  it('AC-9303.1: 레벨 사이 글자만 다르면 levelSep 고침이다', () => {
    const p = P()
    expect(styleChange('◈MBB L4,5,S1 both', '◈MBB L4-5-S1 both', p)).toEqual({ field: 'levelSep', label: '레벨 사이 글자', from: 'L4,5,S1', to: 'L4-5-S1', patch: { TPL: { ...p.TPL, levelSep: 'dash' } } })
    expect(styleChange('◈MBB L4,5,S1 both', '◈MBB L4, L5, S1 both', p)).toMatchObject({ field: 'levelSep', to: 'L4, L5, S1', patch: { TPL: { levelSep: 'repeat' } } })
    expect(styleChange('◈MBB L4-5 both', '◈MBB L4,5 both', P({ levelSep: 'dash' }))).toMatchObject({ field: 'levelSep', patch: { TPL: { levelSep: 'comma' } } })
  })

  it('AC-20301.6: 부위 표기는 부위 이름, 고정 문구는 버튼 이름이 at에 실리고 좌우 표기 · 레벨 고침에는 at이 없다', () => {
    const p = P({ siteNames: { ...SITE_FALLBACK, knee: '슬관절' }, fixedPhrases: [{ token: '투시', text: 'C-arm guide 하에', on: true }] })
    expect(styleChange('◈가상주사 Rt 슬관절', '◈가상주사 Rt 무릎관절', p)?.at).toBe('knee')
    expect(styleChange(MBB, MBB.replace('C-arm guide 하에', 'C-arm 유도하에'), p)?.at).toBe('투시')
    for (const [old, next] of [['◈Lt L3,4 MBB 시행', '◈좌측 L3,4 MBB 시행'], ['◈MBB L4,5,S1 both', '◈MBB L4-5-S1 both'], ['◈MBB L 4,5 both', '◈MBB L4,5 both']]) {
      const change = styleChange(old, next, p)
      expect(change).not.toBeNull()
      expect(change).not.toHaveProperty('at')
    }
  })

  it('AC-9303.1: 둘 이상이 다르거나 알아보는 고침이 아니면 묻지 않는다(null)', () => {
    const p = P()
    expect(styleChange('Lt L3,4 MBB', '좌측 L3-4 MBB', p)).toBeNull()
    expect(styleChange('Lt knee IA', 'Left knee IA', p)).toBeNull()
    expect(styleChange('MBB 시행', 'MBB 시행 후 경과 관찰', p)).toBeNull()
    expect(styleChange(MBB, ` ${MBB} `, p)).toBeNull()
    expect(styleChange('우측 knee IA', '좌측 knee IA', P({ sideStyle: 'ko' }))).toBeNull()
  })

  it('AC-9303.1: 받은 설정을 고치지 않는다', () => {
    const p = P()
    const copy = structuredClone(p)
    styleChange(MBB, '◈좌측 L3,4 MBB 시행 (C-arm guide 하에)', p)
    styleChange(MBB, '◈Lt L3,4 MBB 시행 (C-arm guided)', p)
    expect(p).toEqual(copy)
  })
})

describe('AC-9301.5 개인정보 거르기(personalHit)', () => {
  it.each([
    ['휴대전화', '연락 010-1234-5678'],
    ['붙여 쓴 휴대전화', '01012345678'],
    ['지역 번호', '02-123-4567'],
    ['주민번호', '900101-1234567'],
    ['붙여 쓴 주민번호', '9001011234567'],
    ['메일', 'a.b@clinic.kr'],
  ])('AC-9301.5: %s 모양이면 참', (_name, text) => {
    expect(personalHit(text, [])).toBe(true)
  })

  it('AC-9301.5: 그 진료의 환자 이름·차트번호(2자 이상)가 들어 있으면 참이다(대소문자·띄어쓰기 무시)', () => {
    expect(personalHit('홍길동 님 MBB', ['홍길동', '12345'])).toBe(true)
    expect(personalHit('차트 12345 MBB', ['홍길동', '12345'])).toBe(true)
    expect(personalHit('홍 길동 MBB', ['홍길동'])).toBe(true)
    expect(personalHit('김 MBB', ['김'])).toBe(false)
    expect(personalHit('MBB', ['', ' '])).toBe(false)
  })

  it('AC-9301.5: 메모 줄·차트 말은 거짓', () => {
    for (const text of [MBB, MBB_FROM, 'K-L grade 3', 'L4,5,S1', 'C-arm', 'PDRN 2cc 1.5']) expect(personalHit(text, ['홍길동', '12345']), text).toBe(false)
  })
})

describe('AC-10501.3 개인정보 검사 한 번 다듬기(personalTest, specs/memo-book design.md 1-2)', () => {
  const TEXTS = [
    '연락 010-1234-5678',
    '01012345678',
    '02-123-4567',
    '900101-1234567',
    'a.b@clinic.kr',
    '홍길동 님 MBB',
    '홍 길동 MBB',
    'HONG gil MBB',
    '차트 12345 MBB',
    '김 MBB',
    MBB,
    MBB_FROM,
    'K-L grade 3',
    'PDRN 2cc 1.5',
    '',
  ]
  const LISTS: string[][] = [[], ['홍길동', '12345'], ['hong GIL'], ['김', '', ' '], ['홍 길 동']]

  it('AC-10501.3: 돌려준 함수는 personalHit과 같은 판정이다(전화·주민번호·메일 모양, 2자 이상 금지어 · 띄어쓰기·대소문자 무시)', () => {
    for (const forbidden of LISTS) {
      const isPersonal = personalTest(forbidden)
      for (const text of TEXTS) expect(isPersonal(text), `${text} / ${forbidden.join(',')}`).toBe(personalHit(text, forbidden))
    }
    expect(personalTest(['홍길동'])('홍 길동 님')).toBe(true)
    expect(personalTest(['hong GIL'])('Hong gil 님')).toBe(true)
    expect(personalTest(['김'])('김 MBB')).toBe(false)
    expect(personalTest([])('a.b@clinic.kr')).toBe(true)
  })

  it('AC-10501.3: 금지어는 만들 때 한 번만 다듬고 돌려준 함수는 여러 번 써도 같은 답이다', () => {
    let reads = 0
    const forbidden = new Proxy(['홍길동'], {
      get(target, prop, receiver) {
        if (prop === '0') reads += 1
        return Reflect.get(target, prop, receiver) as unknown
      },
    })
    const isPersonal = personalTest(forbidden)
    const answers = ['홍길동 MBB', 'MBB', '홍길동 MBB', '010-1234-5678', 'MBB'].map(isPersonal)
    expect(answers).toEqual([true, false, true, true, false])
    expect(reads).toBe(1)
  })
})

describe('AC-9304.3 학습 한도(overLearnLimit)', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => rule({ id: `l${i.toString(16).padStart(8, '0')}` }))

  it(`AC-9304.3: 학습 ${300}개까지는 되고 더 많으면 막는다`, () => {
    expect(LEARN_MAX).toBe(300)
    expect(overLearnLimit({ ...P(), learned: many(300) })).toBe(false)
    expect(overLearnLimit({ ...P(), learned: many(301) })).toBe(true)
    expect(overLearnLimit(P())).toBe(false)
  })

  it('AC-9304.3: 처음 학습 종류는 2000개까지, 설정 글자는 200만 자까지다', () => {
    expect(LEARN_KINDS_MAX).toBe(2000)
    expect(overLearnLimit({ ...P(), learnKinds: Array.from({ length: 2000 }, (_, i) => `K${i}|lumbar`) })).toBe(false)
    expect(overLearnLimit({ ...P(), learnKinds: Array.from({ length: 2001 }, (_, i) => `K${i}|lumbar`) })).toBe(true)
    expect(overLearnLimit({ ...P(), learned: [rule({ to: 'x'.repeat(2_000_000) })] })).toBe(true)
  })

  it(`AC-9403.5: 후보는 ${100}개까지 되고 더 많으면 한도를 넘는다`, () => {
    const waits = (n: number): LearnWait[] =>
      Array.from({ length: n }, (_, i) => ({ id: `w${i.toString(16).padStart(8, '0')}`, name: 'LA358 · 허리', kind: 'replace', from: MBB_FROM, to: 'X', after: '', when: rule().when, made: '2026-11-28' }))
    expect(LEARN_WAIT_MAX).toBe(100)
    expect(overLearnLimit({ ...P(), learnWait: waits(100) })).toBe(false)
    expect(overLearnLimit({ ...P(), learnWait: waits(101) })).toBe(true)
  })
})

// ── claim-memo-tune: 학습 안전장치(specs/claim-memo-tune design.md 4절) ─────────────

const VISIT_WHEN: LearnWhen = { codes: ['LA358', 'KK090'], regions: ['lumbar', 'knee'], chartWords: [], withCodes: [], doctors: [] }
const LINE_WHEN = (codes: string[], regions: string[]): LearnWhen => ({ codes, regions, chartWords: [], withCodes: [], doctors: [], line: true })
const fact = (line: string, codes: string[], regions: string[]): LineFact => ({ line, codes, regions })
const TS = '◈Rt shoulder 건초내주사 시행'
const ARA = '◈우측 슬관절 강내 연골주사 2회차'
const MBB_DONE = '◈Lt L3,4 MBB 완료'
/** MBB 줄을 'MBB 완료'로 바꾸는 학습('시행함'은 고정 문구라 피한다) */
const swapRule = (patch: Partial<LearnRule> = {}) => rule({ from: MBB_FROM, to: '{좌우} {레벨} MBB 완료', ...patch })

type Run = { rules?: LearnRule[]; facts?: LineFact[]; drugs?: string[]; when?: LearnWhen; phrases?: Phrases }
/** 엔진 글에 학습을 덧씌워 보이던 글을 만들고, 고친 글과의 저절로 학습 재료를 만든다(Worker learnInput과 같은 칸) */
const inputOf = (engine: string, edited: string, o: Run = {}): AutoLearnInput => {
  const phrases = o.phrases ?? P()
  const words = slotWords(phrases)
  const rules = o.rules ?? []
  const shown = applyLearned(engine, rules, ctx({ words, facts: o.facts }), undefined, 'origins')
  return {
    shown: shown.text,
    origins: shown.origins,
    edited,
    when: o.when ?? VISIT_WHEN,
    slotsOf: (line) => lineSlots(line, words),
    words,
    phrases,
    rules,
    forbidden: ['가상환자01', '900001'],
    facts: o.facts ?? [],
    drugs: o.drugs ?? [],
    used: shown.used,
  }
}
const auto = (engine: string, edited: string, o: Run = {}) => autoLearn(inputOf(engine, edited, o))
const skips = (engine: string, edited: string, o: Run = {}) => learnLines(inputOf(engine, edited, o)).map((line) => line.skip)

describe('REQ-9404 학습하지 않는 고침(learnLines·autoLearn)', () => {
  it.each([
    ['좌우', TS, '◈Lt shoulder 건초내주사 시행'],
    ['레벨', '◈MBB L4,5 Rt', '◈MBB L5,S1 Rt'],
    ['부위', IA, '◈IA injection of - Rt ankle'],
  ])('AC-9404.1: %s만 고친 줄은 줄 틀이 같아 값만 고친 것이라 후보·학습·물음이 없고 값만 고침으로 센다', (_name, engine, edited) => {
    const result = auto(engine, edited)
    expect(result.seen).toEqual([])
    expect(result.style).toEqual([])
    expect(result.valueOnly).toBe(1)
    expect(skips(engine, edited)).toEqual(['value'])
  })

  it('AC-9404.1: 부위 글자를 다른 부위로 바꾼 것은 부위 표기 고침으로 묻지 않는다', () => {
    expect(styleChange(IA, '◈IA injection of - Rt ankle', P())).toBeNull()
    expect(styleChange(IA, '◈IA injection of - Rt 슬관절', P())).toMatchObject({ field: 'siteNames', from: 'knee', to: '슬관절' })
  })

  it('AC-9404.2: 빈칸 수만 다른 고침은 후보·학습·물음·값만 고침 어느 것도 없다', () => {
    const edited = '◈우측  슬관절 강내 연골주사   2회차'
    expect(auto(ARA, edited)).toMatchObject({ seen: [], misses: [], style: [], personal: 0, valueOnly: 0, lines: [] })
    expect(skips(ARA, edited)).toEqual(['space'])
  })

  it('AC-9404.3: 엔진 줄에 같은 칸 값이 둘 이상(Rt knee, Lt shoulder)이면 그 줄을 고쳐도 후보·학습이 없다', () => {
    const engine = '◈IA injection of - Rt knee, Lt shoulder'
    const edited = '◈IA injection 시행 - Rt knee, Lt shoulder'
    expect(auto(engine, edited)).toMatchObject({ seen: [], valueOnly: 1 })
    expect(skips(engine, edited)).toEqual(['many'])
    // 값이 하나인 줄을 똑같이 고치면 후보다
    expect(auto(IA, '◈IA injection 시행 - Rt knee').seen).toHaveLength(1)
  })

  it('AC-9404.4: 그 진료 약 이름을 옛 줄에 없이 넣은 줄(바꿈·더함)은 후보·학습이 아니다', () => {
    const drugs = ['dexa', '트리암']
    expect(auto(IA, '◈IA injection of - Rt knee(dexa)', { drugs })).toMatchObject({ seen: [], valueOnly: 1 })
    expect(skips(IA, '◈IA injection of - Rt knee(dexa)', { drugs })).toEqual(['drug'])
    expect(skips(`${IA}\n${MBB}`, `${IA}\n◈약: 트리암\n${MBB}`, { drugs })).toEqual(['drug'])
    // 약 이름이 아닌 글을 넣으면 후보다
    expect(auto(IA, '◈IA injection 시행 - Rt knee', { drugs }).seen).toHaveLength(1)
  })

  it('AC-9404.4: 옛 메모의 [약 확인: 이름]·[코드 확인: 이름] 줄을 지우거나 바꾸면 빈칸 표시로 보아 후보·학습이 아니다', () => {
    expect(skips(`${IA}\n[약 확인: dexa]`, IA)).toEqual(['hole'])
    expect(skips(`${IA}\n[코드 확인: KK999]`, `${IA}\n◈KK999 시행`)).toEqual(['hole'])
    const result = auto(`${IA}\n[약 확인: dexa]`, '◈IA injection of - Rt knee(dexa)', { drugs: ['dexa'] })
    expect(result.seen).toEqual([])
    expect(skips(`${IA}\n[약 확인: dexa]`, '◈IA injection of - Rt knee(dexa)', { drugs: ['dexa'] })).toEqual(['drug', 'hole'])
  })

  it('AC-9404.5: 학습이 쓴 줄을 엔진 줄 그대로 되돌리면 후보·학습이 없고 그 학습의 잇달아 고침이 는다', () => {
    const r = swapRule()
    const result = auto(MBB, MBB, { rules: [r] })
    expect(result).toMatchObject({ seen: [], misses: [r.id], valueOnly: 0 })
    expect(learnLines(inputOf(MBB, MBB, { rules: [r] }))).toEqual([expect.objectContaining({ old: MBB_DONE, new: MBB, skip: 'revert', miss: r.id, update: null })])
  })

  it('AC-9404.7: 값만·두 값·약 넣은 줄 수를 valueOnly로 세고, 빈칸 수만 다른 줄은 세지 않는다', () => {
    const engine = [TS, '◈IA injection of - Rt knee, Lt shoulder', '◈IA injection of - Rt ankle', ARA].join('\n')
    const edited = ['◈Lt shoulder 건초내주사 시행', '◈IA injection 시행 - Rt knee, Lt shoulder', '◈IA injection of - Rt ankle(dexa)', '◈우측 슬관절  강내 연골주사 2회차'].join('\n')
    expect(skips(engine, edited, { drugs: ['dexa'] })).toEqual(['value', 'many', 'drug', 'space'])
    expect(auto(engine, edited, { drugs: ['dexa'] })).toMatchObject({ seen: [], valueOnly: 3 })
  })
})

describe('REQ-9405 학습 조건은 그 줄의 처방 코드 + 부위', () => {
  const FACTS = [fact(MBB, ['LA358'], ['lumbar']), fact(IA, ['KK090'], ['knee'])]

  it('AC-9405.1: 후보 조건은 바탕 엔진 줄의 줄 정보(처방 코드 + 부위)뿐이고 when.line이 있으며 이름은 LA358 · 허리다', () => {
    const result = auto(`${MBB}\n${IA}`, `${MBB_DONE}\n${IA}`, { facts: FACTS })
    expect(result.seen).toEqual([{ name: 'LA358 · 허리', kind: 'replace', from: MBB_FROM, to: '{좌우} {레벨} MBB 완료', after: '', when: LINE_WHEN(['LA358'], ['lumbar']), on: true, left: 3 }])
  })

  it('AC-9405.1: 더한 줄의 조건은 앞 줄(바탕 엔진 줄)의 줄 정보다', () => {
    const result = auto(`${IA}\n${MBB}`, `${IA}\n◈Sono guide 하에 시행\n${MBB}`, { facts: [fact(IA, ['KK090'], ['knee']), fact(MBB, ['LA358'], ['lumbar'])] })
    expect(result.seen).toEqual([{ name: 'KK090 · 무릎', kind: 'add', from: '', to: '◈Sono guide 하에 시행', after: IA_FROM, when: LINE_WHEN(['KK090'], ['knee']), on: true, left: 3 }])
  })

  it('AC-9405.1·AC-9405.3: 줄 정보가 없거나(문장·한 줄 모드) 그 줄 정보에 처방 코드·부위가 없으면 지금처럼 진료 전체 조건이다', () => {
    for (const facts of [[], [fact(MBB, [], []), fact(IA, ['KK090'], ['knee'])]]) {
      const [seen] = auto(`${MBB}\n${IA}`, `${MBB_DONE}\n${IA}`, { facts }).seen
      expect(seen.when).toEqual(VISIT_WHEN)
      expect(seen.name).toBe('LA358, KK090 · 허리, 무릎')
    }
  })

  it('AC-9405.2: when.line 학습은 그 줄의 줄 정보가 조건을 모두 가질 때만 그 줄에 쓴다', () => {
    const neck = '◈Rt C5,6 MBB 시행 (C-arm guide 하에)'
    const r = swapRule({ when: LINE_WHEN(['LA358'], ['lumbar']) })
    const text = `${MBB}\n${neck}`
    const facts = [fact(MBB, ['LA358'], ['lumbar']), fact(neck, ['LA358'], ['cervical'])]
    expect(applyLearned(text, [r], ctx({ facts }), undefined)).toEqual({ text: `${MBB_DONE}\n${neck}`, used: [r.id] })
    // 그 줄의 처방 코드가 조건을 갖지 않으면 진료에 그 코드가 있어도 쓰지 않는다
    expect(applyLearned(MBB, [r], ctx({ facts: [fact(MBB, ['KK090'], ['lumbar'])] }), undefined)).toEqual({ text: MBB, used: [] })
    // 줄 정보가 없으면 진료 전체로 본다
    expect(applyLearned(text, [r], ctx({ facts: [] }), undefined).text).toBe(`${MBB_DONE}\n◈Rt C5,6 MBB 완료`)
  })

  it('AC-9405.2: when.line 줄 더함 학습은 앞 줄 틀과 맞는 줄의 줄 정보로 본다', () => {
    const add = rule({ kind: 'add', after: IA_FROM, to: '◈Sono guide 하에 시행', when: LINE_WHEN(['KK090'], ['knee']) })
    const text = `${IA}\n${MBB}`
    expect(applyLearned(text, [add], ctx({ regions: new Set(['lumbar', 'knee']), facts: [fact(IA, ['KK090'], ['knee']), fact(MBB, ['LA358'], ['lumbar'])] }), undefined).text).toBe(`${IA}\n◈Sono guide 하에 시행\n${MBB}`)
    expect(applyLearned(text, [add], ctx({ regions: new Set(['lumbar', 'knee']), facts: [fact(IA, ['LA358'], ['knee']), fact(MBB, ['KK090'], ['lumbar'])] }), undefined)).toEqual({ text, used: [] })
  })

  it('AC-9405.2: 두 조건은 그 줄에서 보기(line)까지 같아야 같은 조건이다', () => {
    const when = rule().when
    expect(sameWhen(when, { ...when })).toBe(true)
    expect(sameWhen(LINE_WHEN(['LA358'], ['lumbar']), LINE_WHEN(['la358'], ['lumbar']))).toBe(true)
    expect(sameWhen(when, { ...when, line: true })).toBe(false)
  })

  it('AC-9405.4: when.line이 없는 옛 학습은 줄 정보가 있어도 지금처럼 진료 전체로 본다', () => {
    const neck = '◈Rt C5,6 MBB 시행 (C-arm guide 하에)'
    const r = swapRule()
    expect(applyLearned(neck, [r], ctx({ facts: [fact(neck, ['LA358'], ['cervical'])] }), undefined)).toEqual({ text: '◈Rt C5,6 MBB 완료', used: [r.id] })
  })
})

describe('REQ-9406 잇달아 고침·90일 쉼', () => {
  it('AC-9406.1: 학습이 쓴 줄을 값만이 아니게 고치거나 지우면 그 학습이 misses에 들고, 그 줄은 다른 줄처럼 후보가 된다', () => {
    const r = swapRule()
    const engine = `${MBB}\n${IA}`
    const edited = auto(engine, `${MBB_DONE} (경과 관찰)\n${IA}`, { rules: [r] })
    expect(edited.misses).toEqual([r.id])
    expect(edited.seen).toEqual([expect.objectContaining({ kind: 'replace', from: MBB_FROM, to: '{좌우} {레벨} MBB 완료 (경과 관찰)' })])
    expect(learnLines(inputOf(engine, `${MBB_DONE} (경과 관찰)\n${IA}`, { rules: [r] }))).toEqual([expect.objectContaining({ skip: null, miss: r.id, update: null })])
    const gone = auto(engine, IA, { rules: [r] })
    expect(gone.misses).toEqual([r.id])
    expect(gone.seen).toEqual([expect.objectContaining({ kind: 'remove', from: MBB_FROM })])
  })

  it('AC-9406.1: 학습이 쓴 줄의 값만 고치면 misses에 들지 않는다', () => {
    const r = swapRule()
    expect(auto(`${MBB}\n${IA}`, `◈Rt L3,4 MBB 완료\n${IA}`, { rules: [r] })).toMatchObject({ seen: [], misses: [], valueOnly: 1 })
  })

  it('AC-9406.1: 줄 뺌 학습이 뺀 줄을 다시 써 넣으면 그 학습이 misses에 든다', () => {
    const gone = rule({ id: 'l00000003', kind: 'remove', from: IA_FROM })
    const input = inputOf(`${IA}\n${MBB}`, `${IA}\n${MBB}`, { rules: [gone] })
    expect(input.shown).toBe(MBB)
    expect(autoLearn(input).misses).toEqual([gone.id])
    // 쓰이지 않은 줄 뺌 학습은 세지 않는다
    expect(autoLearn({ ...input, used: [] }).misses).toEqual([])
  })

  it('AC-9406.1: 줄 더함 학습이 더한 줄을 고치거나 지우면 그 학습이 misses에 들고, 한 학습은 한 번만 든다', () => {
    const add = rule({ id: 'l00000002', kind: 'add', after: IA_FROM, to: '{좌우} {부위} 초음파 유도 하 시행' })
    const engine = `${IA}\n${MBB}`
    const changed = auto(engine, `${IA}\nRt knee 초음파 유도 하 시행함\n${MBB}`, { rules: [add] })
    expect(changed.misses).toEqual([add.id])
    expect(changed.seen).toEqual([expect.objectContaining({ kind: 'add', after: IA_FROM, to: '{좌우} {부위} 초음파 유도 하 시행함' })])
    expect(auto(engine, engine, { rules: [add] })).toMatchObject({ seen: [], misses: [add.id] })
    const r = swapRule()
    const two = `${MBB}\n◈Rt L4,5 MBB 시행 (C-arm guide 하에)`
    expect(auto(two, `${MBB_DONE} 1\n◈Rt L4,5 MBB 완료 2`, { rules: [r] }).misses).toEqual([r.id])
  })

  it('AC-9406.4: 마지막 쓴 날(없으면 만든 날)이 오늘보다 90일 넘게 전이면 쉬는 학습이다', () => {
    expect(resting(rule({ made: '2026-08-30' }), '2026-11-29')).toBe(true)
    expect(resting(rule({ made: '2026-08-31' }), '2026-11-29')).toBe(false)
    expect(resting(rule({ made: '2026-01-01', used: '2026-11-01' }), '2026-11-29')).toBe(false)
    expect(resting(rule({ made: '2026-11-01', used: '2026-08-01' }), '2026-11-29')).toBe(true)
  })

  it('AC-9406.4: 쉬는 학습은 메모에 쓰지 않는다(today가 없으면 쉼을 보지 않는다)', () => {
    const old = swapRule({ made: '2026-08-01' })
    expect(applyLearned(MBB, [old], ctx({ today: '2026-11-29' }), undefined)).toEqual({ text: MBB, used: [] })
    expect(applyLearned(MBB, [old], ctx(), undefined)).toEqual({ text: MBB_DONE, used: [old.id] })
    expect(applyLearned(MBB, [{ ...old, used: '2026-11-20' }], ctx({ today: '2026-11-29' }), undefined).used).toEqual([old.id])
  })
})

describe('REQ-9407 끝낼 때 지킨 학습(keptLearned)', () => {
  it('AC-9407.2: 학습이 쓴 줄은 그대로 두고 다른 줄만 고치면 misses가 없고, 끝낸 글에서 그 학습은 지킨 학습이다', () => {
    const r = swapRule()
    const edited = `${MBB_DONE}\n◈IA injection of - Rt knee 시행`
    expect(auto(`${MBB}\n${IA}`, edited, { rules: [r] }).misses).toEqual([])
    expect(keptLearned({ used: [r.id], rules: [r], text: edited, words: W() })).toEqual([r.id])
  })

  it('AC-9407.2: 값만 고친 학습 줄도 지킴이고, 바꾸거나 지운 줄은 지킴이 아니다. 줄 뺌은 그 줄이 없을 때 지킴이고 번호는 한 번씩이다', () => {
    const r = swapRule()
    const gone = rule({ id: 'l00000003', kind: 'remove', from: IA_FROM })
    const kept = (text: string, used = [r.id]) => keptLearned({ used, rules: [r, gone], text, words: W() })
    expect(kept('◈Rt L3,4 MBB 완료')).toEqual([r.id])
    expect(kept(`${MBB_DONE} (경과 관찰)`)).toEqual([])
    expect(kept(IA)).toEqual([])
    expect(kept(MBB_DONE, [gone.id, r.id, gone.id, 'l0000ffff'])).toEqual([gone.id, r.id])
    expect(kept(`${MBB_DONE}\n${IA}`, [gone.id])).toEqual([])
  })
})

describe('REQ-9408 띠 줄 보기(autoLearn lines)', () => {
  it('AC-9408.1: 후보로 적은 줄마다 그 진료 글 그대로 바꿈·더함·뺌을 주고, 학습하지 않은 줄은 없다', () => {
    const engine = [TS, MBB, IA, '◈SNB', '◈PDNB'].join('\n')
    const edited = ['◈Lt shoulder 건초내주사 시행', MBB_DONE, IA, '◈Sono guide 하에 시행', '◈SNB'].join('\n')
    const result = auto(engine, edited)
    expect(result.lines).toEqual([
      { kind: 'replace', old: MBB, new: MBB_DONE },
      { kind: 'add', old: '', new: '◈Sono guide 하에 시행' },
      { kind: 'remove', old: '◈PDNB', new: '' },
    ])
    expect(result.seen.map((item) => item.kind)).toEqual(['replace', 'add', 'remove'])
    expect(result.valueOnly).toBe(1)
  })
})

describe('AC-9402.3 AC-9402.4 레벨 글자 띄어쓰기(styleChange levelTight)', () => {
  it('AC-9402.3: 칸 끔에서 척추 글자 뒤 빈칸만 뺀 고침은 레벨 글자 띄어쓰기 고침(켬)이다', () => {
    const p = P()
    expect(styleChange('◈MBB L 4,5,6 Rt', '◈MBB L4,5,6 Rt', p)).toEqual({ field: 'levelTight', label: '레벨 글자 띄어쓰기', from: 'L 4,5,6', to: 'L4,5,6', patch: { TPL: { ...p.TPL, levelTight: true } } })
    expect(styleChange('◈MBB C 5,6 Lt', '◈MBB C5,6 Lt', p)).toMatchObject({ field: 'levelTight', from: 'C 5,6', to: 'C5,6' })
  })

  it('AC-9402.3: 칸 켬에서 척추 글자 뒤에 빈칸을 넣은 고침은 끔을 묻는다', () => {
    const p = P({ levelTight: true })
    expect(styleChange('◈MBB L4,5,6 Rt', '◈MBB L 4,5,6 Rt', p)).toEqual({ field: 'levelTight', label: '레벨 글자 띄어쓰기', from: 'L4,5,6', to: 'L 4,5,6', patch: { TPL: { ...p.TPL, levelTight: false } } })
    expect(styleChange('◈MBB L 4,5,6 Rt', '◈MBB L4,5,6 Rt', p)).toBeNull()
  })

  it('AC-9402.3: 그 고침은 후보·학습을 만들지 않고 style 물음으로 든다', () => {
    const result = auto('◈MBB L 4,5,6 Rt', '◈MBB L4,5,6 Rt')
    expect(result).toMatchObject({ seen: [], valueOnly: 0 })
    expect(result.style).toEqual([expect.objectContaining({ field: 'levelTight', from: 'L 4,5,6', to: 'L4,5,6' })])
  })

  it('AC-9402.4: 그 빈칸 말고 다른 글자도 다르면 묻지 않는다', () => {
    const p = P()
    expect(styleChange('◈MBB L 4,5,6 Rt', '◈MBB L4,5,6 Lt', p)).toBeNull()
    expect(styleChange('◈MBB L 4,5,6 Rt', '◈MBB L4,5,6 Rt 시행', p)).toBeNull()
    expect(auto('◈MBB L 4,5,6 Rt', '◈MBB L 4,5,6 Rt 시행')).toMatchObject({ style: [], seen: [expect.objectContaining({ kind: 'replace', from: 'MBB {레벨} {좌우}' })] })
    // 붙여 쓴 레벨은 칸이 되지 못해 글자로 남는다: 문장째 배우면 다른 레벨 환자에게 L4,5,6이 나온다(memo-learn-value AC-19001.1)
    expect(auto('◈MBB L 4,5,6 Rt', '◈MBB L4,5,6 Rt 시행')).toMatchObject({ style: [], seen: [], valueOnly: 1 })
  })
})

describe('claim-memo-tune TASK-5 autoLearn 옛 칸 정리·빈칸 수·후보 열쇠(waitKey)', () => {
  it('AC-9403.1: autoLearn 결과는 새 칸(seen·misses·style·personal·valueOnly·lines)뿐이고 옛 add·update 칸이 없다', () => {
    expect(Object.keys(auto(IA, '◈IA injection 시행 - Rt knee')).sort()).toEqual(['lines', 'misses', 'personal', 'seen', 'style', 'valueOnly'])
  })

  it('AC-9413.1: [약 확인: 이름]도 빈칸으로 센다([… 확인]과 함께, 글 차례). [코드 확인: 이름]은 빈칸이 아니다', () => {
    expect(holeCount(`${IA}\n[약 확인: dexa]`)).toBe(1)
    expect(holeCount('◈ICNB [좌우 확인] 3 level\n◈IA injection of - [부위 확인]\n[약 확인: 트리암]')).toBe(3)
    expect(holeCount(`${IA}\n[코드 확인: KK999]`)).toBe(0)
    expect(holeCount(IA)).toBe(0)
  })

  it('AC-9403.3: 같은 고침 열쇠는 할 일·줄 틀·앞 줄 틀·조건(차례·겹침·코드 대소문자 무시)·그 줄에서 봄·새 문장이 같을 때만 같다', () => {
    const base = { kind: 'replace' as const, from: MBB_FROM, after: '', to: '{좌우} {레벨} MBB 완료', when: { ...VISIT_WHEN } }
    const same = waitKey({ ...base, when: { ...VISIT_WHEN, codes: ['kk090', 'LA358', 'LA358'], regions: ['knee', 'lumbar'] } })
    expect(same).toBe(waitKey(base))
    expect(waitKey({ ...base, when: { ...VISIT_WHEN, line: true } })).not.toBe(waitKey(base))
    expect(waitKey({ ...base, to: '{좌우} {레벨} MBB 끝' })).not.toBe(waitKey(base))
    expect(waitKey({ ...base, kind: 'add' })).not.toBe(waitKey(base))
    expect(waitKey({ ...base, when: { ...VISIT_WHEN, doctors: ['D01'] } })).not.toBe(waitKey(base))
  })
})

// ── claim-memo-tune 11절: 반대 증거·되돌림(specs/claim-memo-tune design.md 11-2) ─────────────

const MBB2 = '◈MBB L4,5 Rt'
const MBB2_FROM = 'MBB {레벨} {좌우}'
const ANY_WHEN = (codes: string[], regions: string[] = []): LearnWhen => ({ codes, regions, chartWords: [], withCodes: [], doctors: [] })
/** 줄 바꿈 후보 W(줄 틀 MBB {레벨} {좌우}, 조건 LA358 · 허리, 그 줄에서 봄) */
const wait = (patch: Partial<LearnWait> = {}): LearnWait => ({
  id: 'w00000001',
  name: 'LA358 · 허리',
  kind: 'replace',
  from: MBB2_FROM,
  to: '{레벨} MBB {좌우} 시행',
  after: '',
  when: LINE_WHEN(['LA358'], ['lumbar']),
  made: '2026-11-20',
  ...patch,
})
const MBB2_FACTS = [fact(MBB2, ['LA358'], ['lumbar']), fact(IA, ['KK090'], ['knee'])]
const counter = (waits: LearnWait[], engine: string, text: string, c: Partial<LearnContext> = {}, lineJoin?: string) => counterWaits({ waits, engine, text, ctx: ctx(c), lineJoin })
/** 엔진 글에 학습을 덧씌워 보이던 글의 출처·쓰인 학습을 만들고, 고친 글이 되돌린 학습을 셈한다 */
const reverted = (engine: string, rules: LearnRule[], edited: string, o: { c?: Partial<LearnContext>; lineJoin?: string; used?: string[]; list?: LearnRule[] } = {}) => {
  const context = ctx(o.c)
  const shown = applyLearned(engine, rules, context, o.lineJoin, 'origins')
  return revertedLearned({ engine, origins: shown.origins, used: o.used ?? shown.used, rules: o.list ?? rules, edited, ctx: context, lineJoin: o.lineJoin })
}

describe('REQ-9416 반대 증거(fromHits·counterWaits)', () => {
  it('AC-9416.1: 줄 바꿈 후보의 줄 틀·조건과 맞는 엔진 줄이 끝낸 글에 그대로 있으면 그 후보 번호를 준다(줄마다 앞뒤 빈칸은 보지 않는다)', () => {
    const engine = `${MBB2}\n${IA}`
    expect(counter([wait()], engine, engine, { facts: MBB2_FACTS })).toEqual(['w00000001'])
    expect(counter([wait()], engine, `  ${MBB2}  \n${IA}`, { facts: MBB2_FACTS })).toEqual(['w00000001'])
    expect(counter([wait()], ` ${MBB2} \n${IA}`, `${MBB2}\n${IA}`, { facts: [fact(` ${MBB2} `, ['LA358'], ['lumbar']), fact(IA, ['KK090'], ['knee'])] })).toEqual(['w00000001'])
  })

  it('AC-9416.1: fromHits는 후보마다 잡은 엔진 줄(앞뒤 빈칸 뺀 글)을 주고, 한 줄을 여러 후보가 잡으면 모두에 세며, 잡은 줄이 없는 후보는 없다', () => {
    const other = wait({ id: 'w00000002', to: '{레벨} MBB {좌우} 완료', when: ANY_WHEN(['LA358']) })
    const none = wait({ id: 'w00000003', from: 'SSNB {좌우}' })
    const engine = `  ${MBB2} \n${IA}\n◈MBB L5,S1 Lt`
    const facts = [fact(MBB2, ['LA358'], ['lumbar']), fact(IA, ['KK090'], ['knee']), fact('◈MBB L5,S1 Lt', ['LA358'], ['lumbar'])]
    expect(fromHits(engine, [wait(), none, other], ctx({ facts }), undefined)).toEqual(
      new Map([
        ['w00000001', [MBB2, '◈MBB L5,S1 Lt']],
        ['w00000002', [MBB2, '◈MBB L5,S1 Lt']],
      ]),
    )
  })

  it('AC-9416.1: 줄 뺌 후보도 그 엔진 줄이 끝낸 글에 남으면 번호를 주고, 번호는 후보 목록 차례로 한 번씩이다', () => {
    const gone = wait({ id: 'w00000002', kind: 'remove', from: 'PDNB', to: '', when: ANY_WHEN(['LA358']) })
    const engine = `${MBB2}\n◈PDNB\n◈MBB L5,S1 Lt`
    const facts = [fact(MBB2, ['LA358'], ['lumbar']), fact('◈PDNB', ['LA358'], ['lumbar']), fact('◈MBB L5,S1 Lt', ['LA358'], ['lumbar'])]
    expect(counter([gone, wait()], engine, engine, { facts })).toEqual(['w00000002', 'w00000001'])
    expect(counter([wait(), gone], engine, engine, { facts })).toEqual(['w00000001', 'w00000002'])
    // 그 줄을 빼고 끝내면 뺌 후보는 반대 증거가 아니다
    expect(counter([gone, wait()], engine, `${MBB2}\n◈MBB L5,S1 Lt`, { facts })).toEqual(['w00000001'])
  })

  it('AC-9416.2: 끝낸 글의 그 줄이 엔진 줄과 다르면(고쳤거나 학습이 덧씌움) 지우지 않는다', () => {
    const engine = `${MBB2}\n${IA}`
    expect(counter([wait()], engine, `◈L4,5 MBB Rt 시행\n${IA}`, { facts: MBB2_FACTS })).toEqual([])
    expect(counter([wait()], engine, `◈MBB L4,5 Lt\n${IA}`, { facts: MBB2_FACTS })).toEqual([])
    expect(counter([wait()], engine, IA, { facts: MBB2_FACTS })).toEqual([])
    // 줄 틀과 맞는 엔진 줄이 없으면 끝낸 글에 그 모양 줄이 있어도 지우지 않는다
    expect(counter([wait()], IA, `${IA}\n${MBB2}`, { facts: [fact(IA, ['KK090'], ['knee'])] })).toEqual([])
  })

  it('AC-9416.2: 후보 조건이 그 진료·그 줄에 맞지 않으면 지우지 않는다(when.line은 그 줄의 줄 정보로, 줄 정보가 없으면 진료 전체로 본다)', () => {
    const engine = `${MBB2}\n${IA}`
    expect(counter([wait({ when: ANY_WHEN(['KK999']) })], engine, engine)).toEqual([])
    expect(counter([wait({ when: ANY_WHEN(['LA358'], ['knee']) })], engine, engine)).toEqual([])
    // 그 줄의 줄 정보가 조건과 다르면 진료에 그 코드·부위가 있어도 지우지 않는다
    expect(counter([wait()], engine, engine, { facts: [fact(MBB2, ['LA358'], ['cervical']), fact(IA, ['KK090'], ['knee'])] })).toEqual([])
    expect(counter([wait()], engine, engine, { facts: [fact(MBB2, ['KK090'], ['lumbar']), fact(IA, ['KK090'], ['knee'])] })).toEqual([])
    expect(counter([wait()], engine, engine, { facts: [] })).toEqual(['w00000001'])
    expect(counter([wait({ when: ANY_WHEN(['LA358']) })], engine, engine, { facts: [fact(MBB2, ['KK090'], ['cervical']), fact(IA, ['KK090'], ['knee'])] })).toEqual(['w00000001'])
    // 켠 조건이 없는 후보는 보지 않는다
    expect(counter([wait({ when: ANY_WHEN([]) })], engine, engine)).toEqual([])
  })

  it('AC-9416.2: 줄 더함 후보와 줄 틀이 빈 후보는 보지 않는다', () => {
    const engine = `${MBB2}\n${IA}`
    const adds = [
      wait({ id: 'w00000002', kind: 'add', from: '', after: MBB2_FROM, to: '◈Sono guide 하에 시행', when: ANY_WHEN(['LA358']) }),
      wait({ id: 'w00000003', kind: 'add', from: MBB2_FROM, after: '', to: '◈Sono guide 하에 시행', when: ANY_WHEN(['LA358']) }),
      wait({ id: 'w00000004', from: '', when: ANY_WHEN(['LA358']) }),
    ]
    expect(counter(adds, engine, engine)).toEqual([])
    expect(fromHits(engine, adds, ctx(), undefined)).toEqual(new Map())
  })

  it('AC-9416.2: 한 줄 모드(oneLine)는 글 전체가 한 줄이라 글 안의 한 토막은 엔진 줄이 아니다', () => {
    const engine = `${MBB2}\n${IA}`
    expect(counter([wait()], engine, engine, {}, undefined)).toEqual(['w00000001'])
    expect(counter([wait()], engine, engine, {}, 'oneLine')).toEqual([])
    expect(counter([wait()], `${MBB2}, IA injection of - Rt knee`, `${MBB2}, IA injection of - Rt knee`, {}, 'oneLine')).toEqual([])
    // 글 전체가 그 줄 틀과 맞으면 한 줄 모드에서도 반대 증거다
    expect(counter([wait()], MBB2, MBB2, {}, 'oneLine')).toEqual(['w00000001'])
  })

  it('AC-9416.1: 받은 값(후보·줄 정보)을 고치지 않는다', () => {
    const waits = [wait(), wait({ id: 'w00000002', kind: 'remove', from: 'PDNB', to: '', when: ANY_WHEN(['LA358']) })]
    const facts = [fact(MBB2, ['LA358'], ['lumbar']), fact('◈PDNB', ['LA358'], ['lumbar'])]
    const before = JSON.stringify({ waits, facts })
    counter(waits, `${MBB2}\n◈PDNB`, `${MBB2}\n◈PDNB`, { facts })
    expect(JSON.stringify({ waits, facts })).toBe(before)
  })
})

describe('REQ-9416 되돌림(revertedLearned)', () => {
  it('AC-9416.3: 줄 바꿈 학습이 쓴 줄을 엔진 줄로 되돌리면(엔진 줄 있음·학습 줄 없음) 그 학습 번호를 준다(앞뒤 빈칸은 보지 않는다)', () => {
    const r = swapRule()
    const engine = `${MBB}\n${IA}`
    expect(reverted(engine, [r], engine)).toEqual([r.id])
    expect(reverted(engine, [r], `  ${MBB} \n${IA}`)).toEqual([r.id])
  })

  it('AC-9416.3: 학습 줄을 다르게 고치거나 지우거나 값만 고치거나, 학습 줄이 남아 있으면 되돌림이 아니다', () => {
    const r = swapRule()
    const engine = `${MBB}\n${IA}`
    expect(reverted(engine, [r], `${MBB_DONE}\n${IA}`)).toEqual([])
    expect(reverted(engine, [r], `${MBB_DONE} (경과 관찰)\n${IA}`)).toEqual([])
    expect(reverted(engine, [r], IA)).toEqual([])
    expect(reverted(engine, [r], `◈Rt L3,4 MBB 완료\n${IA}`)).toEqual([])
    expect(reverted(engine, [r], `${MBB}\n${MBB_DONE}\n${IA}`)).toEqual([])
  })

  it('AC-9416.3: 줄 뺌 학습이 뺀 엔진 줄이 다시 있으면 되돌림이고, 쓰이지 않은 줄 뺌 학습은 보지 않는다', () => {
    const gone = rule({ id: 'l00000003', kind: 'remove', from: IA_FROM })
    const engine = `${IA}\n${MBB}`
    expect(reverted(engine, [gone], engine)).toEqual([gone.id])
    expect(reverted(engine, [gone], `${MBB}\n  ${IA} `)).toEqual([gone.id])
    expect(reverted(engine, [gone], MBB)).toEqual([])
    expect(reverted(engine, [gone], `◈IA injection 시행 - Rt knee\n${MBB}`)).toEqual([])
    expect(reverted(engine, [gone], engine, { used: [] })).toEqual([])
  })

  it('AC-9416.3: 줄 더함 학습이 더한 줄이 없으면 되돌림이다', () => {
    const add = rule({ id: 'l00000002', kind: 'add', after: IA_FROM, to: '{좌우} {부위} 초음파 유도 하 시행' })
    const engine = `${IA}\n${MBB}`
    expect(reverted(engine, [add], engine)).toEqual([add.id])
    expect(reverted(engine, [add], `${IA}\nRt knee 초음파 유도 하 시행함\n${MBB}`)).toEqual([add.id])
    expect(reverted(engine, [add], `${IA}\n  Rt knee 초음파 유도 하 시행 \n${MBB}`)).toEqual([])
  })

  it('AC-9416.3: 번호는 쓰인 차례로 한 번씩이고 목록에 없는 학습은 뺀다', () => {
    const r = swapRule()
    const gone = rule({ id: 'l00000003', kind: 'remove', from: IA_FROM })
    const engine = `${IA}\n${MBB}\n◈Rt L4,5 MBB 시행 (C-arm guide 하에)`
    expect(applyLearned(engine, [r, gone], ctx(), undefined).used).toEqual([gone.id, r.id])
    expect(reverted(engine, [r, gone], engine)).toEqual([gone.id, r.id])
    expect(reverted(engine, [r, gone], engine, { list: [r] })).toEqual([r.id])
  })

  it('AC-9416.3: 받은 값(출처·쓰인 학습·학습 목록)을 고치지 않는다', () => {
    const rules = [swapRule(), rule({ id: 'l00000003', kind: 'remove', from: IA_FROM }), rule({ id: 'l00000002', kind: 'add', after: IA_FROM, to: '{좌우} {부위} 초음파 유도 하 시행' })]
    const engine = `${IA}\n${MBB}`
    const context = ctx()
    const shown = applyLearned(engine, rules, context, undefined, 'origins')
    const before = JSON.stringify({ shown, rules })
    revertedLearned({ engine, origins: shown.origins, used: shown.used, rules, edited: engine, ctx: context, lineJoin: undefined })
    expect(JSON.stringify({ shown, rules })).toBe(before)
  })
})

describe('AC-10719.2 저절로 맞추기만 빈칸 표시 줄을 배운다', () => {
  const HOLED = '◈Lt T-MBB 4-5-6 시행 (p), PDNB [레벨 확인] 시행함'
  const holed = (engine: string, edited: string) => learnLines({ ...inputOf(engine, edited), holes: true }).map((line) => line.skip)
  it('AC-10719.2: holes면 새 줄에 빈칸 표시가 없고 숫자가 모두 옛 줄에 있을 때 줄 후보다', () => {
    expect(holed(HOLED, 'Lt T-MBB 4-5-6 , PDNB 시행함')).toEqual([null])
  })
  it('AC-10719.2: 배운 틀(to)에 칸이 되지 못한 숫자 · 좌우가 글자로 남으면(레벨을 4/5/6처럼 다르게 씀 · 빈 좌우를 채움) 건너뛴다', () => {
    expect(holed(HOLED, 'Lt T-MBB 4/5/6 , PDNB 시행함')).toEqual(['hole'])
    expect(holed('◈[좌우 확인] SSNB', 'Rt SSNB')).toEqual(['hole'])
  })
  it('AC-10719.2: holes여도 새 줄에 옛 줄에 없는 숫자(채운 값)가 있거나 빈칸 표시가 남으면 건너뛴다', () => {
    expect(holed(HOLED, 'Lt T-MBB 4/5/6 , PDNB L5 시행함')).toEqual(['hole'])
    expect(holed(HOLED, 'Lt T-MBB 4/5/6 , PDNB [레벨 확인]')).toEqual(['hole'])
    expect(holed('◈우측 슬관절 강내 연골주사 [회차 확인]', '◈우측 슬관절 강내 연골주사 2회차')).toEqual(['hole'])
  })
  it('AC-10719.2: 사람이 고친 글(holes 없음)은 그대로 건너뛴다', () => {
    expect(skips(HOLED, 'Lt T-MBB 4/5/6 , PDNB 시행함')).toEqual(['hole'])
  })
})

// ── memo-style-private: 모양 고침도 개인정보 검사를 먼저(REQ-18001) ─────────────

describe('AC-18001.1 모양 고침의 바뀐 글이 개인정보면 학습 · 모양 고침에 넣지 않는다', () => {
  it.each([
    ['고정 문구에 전화', MBB, '◈Lt L3,4 MBB 시행 (C-arm guide 하에 연락 010-1234-5678)'],
    ['고정 문구에 메일', MBB, '◈Lt L3,4 MBB 시행 (C-arm guide 하에 a.b@clinic.kr)'],
    ['고정 문구에 그 진료 환자 이름', MBB, '◈Lt L3,4 MBB 시행 (C-arm guide 하에 가상환자01)'],
    ['부위 표기에 그 진료 차트번호', IA, '◈IA injection of - Rt knee 900001'],
  ])('AC-18001.1: %s — 줄은 personal, style 없음, autoLearn은 style에 넣지 않고 personal로 센다', (_name, engine, edited) => {
    const lines = learnLines(inputOf(engine, edited))
    expect(lines).toEqual([expect.objectContaining({ skip: 'personal', style: null })])
    const result = auto(engine, edited)
    expect(result.style).toEqual([])
    expect(result.personal).toBe(1)
  })

  it('AC-18001.1: 개인정보가 아닌 모양 고침은 지금 그대로 style이다', () => {
    expect(learnLines(inputOf(MBB, '◈Lt L3,4 MBB 시행 (C-arm guided)'))).toEqual([expect.objectContaining({ skip: 'style', style: expect.objectContaining({ field: 'fixedPhrases', to: 'C-arm guided' }) })])
    expect(auto(IA, '◈IA injection of - Rt knee joint').style).toEqual([expect.objectContaining({ field: 'siteNames', to: 'knee joint' })])
  })
})

// ── memo-style-line: 모양 고침 줄도 학습할 줄 틀 · 문장을 갖는다(REQ-18601) ─────────────

describe('REQ-18601 모양 고침 [이 학습만]의 줄 틀과 문장', () => {
  const RT_IA = '◈IA injection of - Rt knee'
  const LT_IA = '◈IA injection of - Lt knee'
  const styled = (engine: string, edited: string, o: Run = {}) => {
    const [line, ...rest] = learnLines(inputOf(engine, edited, o))
    expect(rest).toEqual([])
    expect(line.skip).toBe('style')
    expect(line.style).not.toBeNull()
    return line
  }
  /** 그 줄을 학습으로 두고 다음 진료 엔진 글에 덧씌운다 */
  const next = (line: { from: string; to: string }, engine: string) => {
    const when: LearnWhen = { codes: ['LA358'], regions: [], chartWords: [], withCodes: [], doctors: [] }
    return applyLearned(engine, [rule({ from: line.from, to: line.to, when })], ctx(), undefined).text
  }

  it('AC-18601.1: 고정 문구만 고친 줄은 style 그대로이고 줄 틀 · 문장이 찬다(좌우 · 레벨은 칸, 줄 앞 표시는 뺌)', () => {
    const line = styled(MBB, '◈Lt L3,4 MBB 시행 (C-arm guided)')
    expect(line).toMatchObject({ kind: 'replace', from: MBB_FROM, to: '{좌우} {레벨} MBB 시행 (C-arm guided)', after: '', update: null })
    expect(next(line, '◈Rt L4,5 MBB 시행 (C-arm guide 하에)')).toBe('◈Rt L4,5 MBB 시행 (C-arm guided)')
  })

  it.each([
    ['좌우 표기', LT_IA, '◈IA injection of - 좌측 knee', 'IA injection of - Lt {부위}', 'IA injection of - 좌측 {부위}'],
    ['부위 표기', RT_IA, '◈IA injection of - Rt 무릎관절', 'IA injection of - {좌우} knee', 'IA injection of - {좌우} 무릎관절'],
    ['레벨 사이 글자', MBB, '◈Lt L3-4 MBB 시행 (C-arm guide 하에)', '{좌우} L3,4 MBB 시행 (C-arm guide 하에)', '{좌우} L3-4 MBB 시행 (C-arm guide 하에)'],
    ['레벨 글자 띄어쓰기', '◈MBB L 4,5,6 Rt', '◈MBB L4,5,6 Rt', 'MBB L 4,5,6 {좌우}', 'MBB L4,5,6 {좌우}'],
  ])('AC-18601.2: %s — 바뀐 칸은 줄 틀 · 문장 둘 다 글자 그대로, 나머지는 칸이다', (_name, engine, edited, from, to) => {
    expect(styled(engine, edited)).toMatchObject({ from, to })
  })

  it('AC-18601.2: 한 줄에 같은 칸 값이 둘이면(좌우 둘 · 부위 둘) 고정 문구 고침이어도 그 칸은 글자 그대로다', () => {
    const line = styled('◈Rt knee, Lt ankle 시행 (C-arm guide 하에)', '◈Rt knee, Lt ankle 시행 (C-arm guided)')
    expect(line).toMatchObject({ from: 'Rt knee, Lt ankle 시행 (C-arm guide 하에)', to: 'Rt knee, Lt ankle 시행 (C-arm guided)' })
    expect(next(line, '◈Lt knee, Rt ankle 시행 (C-arm guide 하에)')).toBe('◈Lt knee, Rt ankle 시행 (C-arm guide 하에)')
  })

  it('AC-18601.2: 한 줄에 같은 값이 두 번이면 글자 그대로다. 다음 진료의 둘째 좌우 · 레벨 · 부위를 첫 값으로 덮지 않는다', () => {
    const line = styled('◈Lt MBB L3, Lt PDNB L3 (C-arm guide 하에)', '◈Lt MBB L3, Lt PDNB L3 (C-arm guided)')
    expect(line).toMatchObject({ from: 'Lt MBB L3, Lt PDNB L3 (C-arm guide 하에)', to: 'Lt MBB L3, Lt PDNB L3 (C-arm guided)' })
    const other = '◈Lt MBB L3, Rt PDNB L4 (C-arm guide 하에)'
    expect(next(line, other)).toBe(other)
  })

  it.each([
    ['좌우 표기에 점', LT_IA, '◈IA injection of - Lt. knee', '◈IA injection of - Rt knee'],
    ['부위 표기에 덧붙임', RT_IA, '◈IA injection of - Rt knee joint', '◈IA injection of - Rt shoulder'],
  ])('AC-18601.2·AC-18601.3: %s — 옛 글자가 새 글자에 들어 있어도 바꾼 칸은 묶어 다른 값에 쓰지 않는다', (_name, engine, edited, other) => {
    const line = styled(engine, edited)
    expect(next(line, engine)).toBe(edited)
    expect(next(line, other)).toBe(other)
  })

  it('AC-18601.3: 왼쪽 진료에서 배운 좌측은 오른쪽 진료에 쓰지 않는다. 같은 왼쪽이면 다른 부위에도 쓴다', () => {
    const line = styled(LT_IA, '◈IA injection of - 좌측 knee')
    expect(next(line, RT_IA)).toBe(RT_IA)
    expect(next(line, LT_IA)).toBe('◈IA injection of - 좌측 knee')
    expect(next(line, '◈IA injection of - Lt shoulder')).toBe('◈IA injection of - 좌측 shoulder')
  })

  it('AC-18601.3: 레벨 사이 글자도 같은 레벨인 진료에만 쓴다', () => {
    const line = styled(MBB, '◈Lt L3-4 MBB 시행 (C-arm guide 하에)')
    expect(next(line, '◈Lt L4,5 MBB 시행 (C-arm guide 하에)')).toBe('◈Lt L4,5 MBB 시행 (C-arm guide 하에)')
    expect(next(line, '◈Rt L3,4 MBB 시행 (C-arm guide 하에)')).toBe('◈Rt L3-4 MBB 시행 (C-arm guide 하에)')
  })

  it('AC-18601.1: 학습이 바꾼 줄의 모양을 고치면 줄 틀은 바탕 엔진 줄이다', () => {
    const line = styled(LT_IA, '◈좌측 knee 가상 관절주사', { rules: [rule({ from: IA_FROM, to: '{좌우} {부위} 가상 관절주사' })] })
    expect(line).toMatchObject({ old: '◈Lt knee 가상 관절주사', from: 'IA injection of - Lt {부위}', to: '좌측 {부위} 가상 관절주사' })
  })

  it('AC-18601.4: 학습이 더한 줄 · 개인정보가 든 줄 · 300자 넘는 줄은 줄 틀 · 문장이 비고 style은 그대로다', () => {
    const added = { rules: [rule({ kind: 'add', after: IA_FROM, to: '{좌우} 가상 추가 시행' })] }
    expect(styled(LT_IA, `${LT_IA}\n좌측 가상 추가 시행`, added)).toMatchObject({ from: '', to: '', after: '' })
    expect(styled('◈가상환자01 Lt knee', '◈가상환자01 좌측 knee')).toMatchObject({ from: '', to: '' })
    const long = '가'.repeat(300)
    expect(styled(`◈Lt knee ${long}`, `◈좌측 knee ${long}`)).toMatchObject({ from: '', to: '' })
  })

  it('AC-18601.4: 부위 표기에 같은 부위의 다른 이름을 덧붙인 줄은 엔진 줄에 없던 칸 글자가 있어 줄 틀 · 문장이 비었다(style은 그대로)', () => {
    expect(styled(RT_IA, '◈IA injection of - Rt knee(슬관절)')).toMatchObject({ from: '', to: '', style: { field: 'siteNames', to: 'knee(슬관절)' } })
  })

  it('AC-18601.5: autoLearn은 지금처럼 물음(style)만 싣고 후보에 넣지 않는다', () => {
    const result = auto(LT_IA, '◈IA injection of - 좌측 knee')
    expect(result.style).toEqual([expect.objectContaining({ field: 'sideStyle', from: 'Lt', to: '좌측' })])
    expect(result.seen).toEqual([])
    expect(result.lines).toEqual([])
    expect(result.valueOnly).toBe(0)
  })

  it('AC-18602.1: openSlots는 문장에 넣은 칸만큼 줄 틀의 그 칸 글자를 칸으로 바꾼다', () => {
    expect(openSlots('IA - Lt {부위}', '좌측 {부위}', W())).toBe('IA - Lt {부위}')
    expect(openSlots('IA - Lt {부위}', '{좌우} {부위}', W())).toBe('IA - {좌우} {부위}')
    expect(openSlots('Lt L3,4 MBB', '{레벨} MBB', W())).toBe('Lt {레벨} MBB')
    // 줄 틀에 그 칸 글자가 둘이면 열지 않는다: 첫 값이 둘째 자리에 들어간다
    expect(openSlots('Lt knee, Lt ankle', '{좌우} knee', W())).toBe('Lt knee, Lt ankle')
  })

  it('AC-18602.2: pinnedSlots는 줄 틀에 글자 그대로 남은 칸이다', () => {
    expect(pinnedSlots('IA - Lt {부위}', W())).toEqual(['좌우'])
    expect(pinnedSlots('Lt L3,4 knee, ankle', W())).toEqual(['좌우', '레벨', '부위'])
    expect(pinnedSlots(IA_FROM, W())).toEqual([])
  })
})

describe('REQ-18901 그 환자 값이 새로 든 고침은 모양 고침이 아니다(styleChange)', () => {
  const KNEE = '◈IA injection of - knee'

  it.each(['Lt knee', 'LT knee', 'lt. knee', '좌측 knee', '왼쪽 knee', 'knee (Rt)', 'right knee', 'Both knee', 'bilateral knee', 'R knee', 'knee L', '좌 knee', '양 knee', '양쪽 knee', 'r knee', 'l knee', 'R-knee', 'L-knee', 'knee-R', '좌무릎', '우무릎', '양무릎', '좌슬관절', '우슬관절', '양슬관절', '무릎(좌)', 'B/L knee', 'bilat knee'])(
    'AC-18901.1: 부위 표기에 좌우를 넣은 고침(%s)은 null이다',
    (word) => {
      expect(styleChange(KNEE, `◈IA injection of - ${word}`, P())).toBeNull()
    },
  )

  it('AC-18901.1: L-spine · L spine · L/S의 L과 허리 표기의 한 글자 L은 좌우가 아니다', () => {
    for (const word of ['L-spine', 'L spine', 'L/S spine', 'LS-spine', 'L']) expect(styleChange('◈가상주사 lumbar 시행', `◈가상주사 ${word} 시행`, P({ siteNames: { ...SITE_FALLBACK, lumbar: 'lumbar' } }))).toMatchObject({ field: 'siteNames', from: 'lumbar', to: word })
  })

  it.each([
    ['cervical', 'cervical C5,6'],
    ['cervical', 'cervical c5-6'],
    ['lumbar', 'lumbar 4,5'],
    ['lumbar', 'lumbar S1'],
    ['knee', 'knee, ankle'],
    ['knee', 'knee & 발목'],
    ['ankle', 'ankle foot'],
    ['lumbar', 'L4.5'],
    ['lumbar', 'lumbar L4L5'],
    ['cervical', 'neck 5번'],
    ['chest', '5th rib'],
    ['hand', '3rd finger'],
    ['hand', '엄지'],
    ['hand', '2지'],
    ['knee', 'knee 수부'],
  ])('AC-18901.2: 부위 표기(%s)에 레벨 · 다른 부위를 넣은 고침(%s)은 null이다', (key, word) => {
    const names = { ...SITE_FALLBACK, [key]: key }
    expect(styleChange(`◈가상주사 ${key} 시행`, `◈가상주사 ${word} 시행`, P({ siteNames: names }))).toBeNull()
  })

  it('AC-18901.2: 바로 뒤에 회 · 주가 붙은 숫자, 좌골 · r/o는 그 환자 값이 아니다', () => {
    for (const word of ['knee 2-3회', 'knee 4 주']) expect(styleChange('◈가상주사 knee', `◈가상주사 ${word}`, P())).toMatchObject({ field: 'siteNames', to: word })
    for (const word of ['좌골', 'r/o hip']) expect(styleChange('◈가상주사 hip', `◈가상주사 ${word}`, P())).toMatchObject({ field: 'siteNames', to: word })
  })

  it.each(['(Rt C-arm)', '(C-arm, 좌측)', '(C-arm L5)', '(C-arm L4,5)', '(C-arm knee)', '(C-arm 어깨)', '(C-arm/L5)', '(C-arm L4L5)', '(C-arm B/L)', '(C-arm 수부에)', '(C-arm 상지에)', '(C-arm 엄지)', '(C arm knee)'])('AC-18901.3: 고정 문구에 좌우 · 레벨 · 부위를 넣은 고침(%s)은 null이다', (word) => {
    expect(styleChange(MBB, MBB.replace('(C-arm guide 하에)', word), P())).toBeNull()
  })

  it('AC-18901.4: 그 환자 값이 새로 들지 않은 모양 고침은 지금 그대로다', () => {
    expect(styleChange(IA, '◈IA injection of - Rt knee joint', P())).toMatchObject({ field: 'siteNames', from: 'knee', to: 'knee joint' })
    expect(styleChange(IA, '◈IA injection of - Rt 슬관절', P())).toMatchObject({ field: 'siteNames', to: '슬관절' })
    expect(styleChange(IA, '◈IA injection of - Rt 무릎', P())).toMatchObject({ field: 'siteNames', to: '무릎' })
    expect(styleChange(MBB, MBB.replace('(C-arm guide 하에)', '(under C-arm)'), P())).toMatchObject({ field: 'fixedPhrases', from: 'C-arm guide 하에', to: 'under C-arm' })
    for (const word of ['C arm guide 하에', 'C.arm guide 하에', 'C- arm 유도하에', 'Carm guide 하에', '정형외과 C-arm 하에', '아래 항목이 맞음']) expect(styleChange(MBB, MBB.replace('C-arm guide 하에', word), P())).toMatchObject({ field: 'fixedPhrases', from: 'C-arm guide 하에', to: word })
    // 고정 문구의 한 글자 L · 양은 좌우가 아니다
    expect(styleChange(MBB, MBB.replace('(C-arm guide 하에)', '(N/S 1 L 양 조절)'), P())).toMatchObject({ field: 'fixedPhrases' })
    expect(styleChange(IA, '◈IA injection of - 우측 knee', P())).toMatchObject({ field: 'sideStyle' })
    expect(styleChange('◈MBB L4,5,S1 both', '◈MBB L4-5-S1 both', P())).toMatchObject({ field: 'levelSep' })
  })

  it('AC-18901.4: 옛 글에 이미 있던 좌우 · 부위는 새 값이 아니다(잘못 든 좌우를 다듬거나 빼는 것도 된다)', () => {
    const wrong = P({ siteNames: { ...SITE_FALLBACK, knee: 'Lt knee' } })
    expect(styleChange('◈IA injection of - Lt knee', '◈IA injection of - Lt knee joint', wrong)).toMatchObject({ field: 'siteNames', to: 'Lt knee joint' })
    expect(styleChange('◈IA injection of - Lt knee', '◈IA injection of - 좌측 knee joint', wrong)).toMatchObject({ field: 'siteNames', to: '좌측 knee joint' })
  })
})

describe('REQ-18902 그런 줄은 이 환자 값만 고침으로 센다(learnLines · autoLearn)', () => {
  it.each([
    ['부위 표기에 좌우', '◈IA injection of - knee', '◈IA injection of - Lt knee'],
    ['부위 표기에 다른 부위', IA, '◈IA injection of - Rt knee, ankle'],
    ['고정 문구에 좌우', MBB, '◈Lt L3,4 MBB 시행 (Rt C-arm)'],
    ['부위 표기에 다른 부위 이름', IA, '◈IA injection of - Rt knee shoulder'],
    ['고정 문구에 빗금 뒤 레벨', MBB, '◈Lt L3,4 MBB 시행 (C-arm/L5)'],
    ['부위 표기에 붙여 쓴 좌우', '◈IA injection of - knee', '◈IA injection of - 좌무릎'],
  ])('AC-18902.1: %s를 넣은 줄은 물음 · 후보가 없고 값만 고침이다', (_name, engine, edited) => {
    expect(learnLines(inputOf(engine, edited))).toEqual([expect.objectContaining({ skip: 'value', style: null, from: '', to: '' })])
    expect(auto(engine, edited)).toMatchObject({ seen: [], style: [], lines: [], valueOnly: 1 })
  })

  it('AC-18902.2: 바뀐 글이 개인정보면 좌우 · 숫자가 함께 있어도 개인정보로 센다', () => {
    for (const edited of ['◈IA injection of - Rt knee 010-1234-5678', '◈IA injection of - Rt knee Lt 가상환자01']) {
      expect(skips(IA, edited)).toEqual(['personal'])
      expect(auto(IA, edited)).toMatchObject({ seen: [], style: [], personal: 1, valueOnly: 0 })
    }
  })

  it('AC-18902.2: 학습이 쓴 줄을 엔진 줄로 되돌린 것은 되돌림이고, 약 이름을 함께 넣은 것은 약 넣음이다', () => {
    const engine = '◈IA injection of - Lt knee'
    const drop = rule({ id: 'l00000009', from: 'IA injection of - {좌우} {부위}', to: 'IA injection of - {부위}', when: { codes: ['KK090'], regions: [], chartWords: [], withCodes: [], doctors: [] } })
    const back = inputOf(engine, engine, { rules: [drop], when: { codes: ['KK090'], regions: [], chartWords: [], withCodes: [], doctors: [] } })
    expect(back.shown).toBe('◈IA injection of - knee')
    expect(learnLines(back)).toEqual([expect.objectContaining({ skip: 'revert', miss: 'l00000009' })])
    expect(skips('◈IA injection of - knee', '◈IA injection of - Lt knee 가상덱사', { drugs: ['가상덱사'] })).toEqual(['drug'])
    // 학습이 쓴 줄에 좌우와 약 이름을 함께 넣어도 그 학습 탓으로 세지 않는다
    const when = { codes: ['KK090'], regions: [], chartWords: [], withCodes: [], doctors: [] }
    expect(learnLines(inputOf(engine, '◈IA injection of - Rt knee 가상덱사', { rules: [drop], when, drugs: ['가상덱사'] }))).toEqual([expect.objectContaining({ skip: 'drug', miss: null })])
  })
})

// ── memo-learn-value: 한 환자의 좌우 · 레벨 · 부위를 문장째 배우지 않기(specs/memo-learn-value) ─────────────

describe('REQ-19001 그 환자 값이 글자로 남는 고침은 저절로 배우지 않는다(autoLearn)', () => {
  const BARE = '◈MBB 시행'
  const SPINE: LearnWhen = { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] }
  const NO_SITE: LearnWhen = { ...SPINE, regions: [] }
  const blocked = (engine: string, edited: string, o: Run = {}) => {
    const result = auto(engine, edited, { when: SPINE, ...o })
    expect(result, edited).toMatchObject({ seen: [], lines: [], valueOnly: 1, personal: 0 })
  }
  const learned = (engine: string, edited: string, o: Run = {}) => {
    const result = auto(engine, edited, { when: SPINE, ...o })
    expect(result.valueOnly, edited).toBe(0)
    expect(result.seen, edited).toHaveLength(1)
    return result.seen[0]
  }

  it.each(['Lt', 'LT', 'rt', 'both', 'Right', 'bilateral', 'B/L', '우측', '좌측', '양측', '양쪽', '오른쪽', '왼쪽'])('AC-19001.1: 좌우 %s가 글자로 남으면 후보가 아니다', (side) => {
    blocked(BARE, `◈${side} MBB 시행함`)
  })

  it.each(['R-knee', 'L knee', '좌무릎', '우 어깨'])('AC-19001.1: 부위에 붙여 쓴 좌우 %s는 조건에 그 부위가 있어도 후보가 아니다', (site) => {
    blocked('◈물리치료 시행', `◈${site} 물리치료 시행함`, { when: { ...SPINE, regions: ['knee', 'shoulder'] } })
  })

  it.each<[string, string, string, string]>([
    ['◈Rt knee IA 시행', '◈R knee IA 완료', '◈Lt knee IA 시행', 'knee'],
    ['◈Rt knee IA 시행', '◈R) knee IA 시행', '◈Lt knee IA 시행', 'knee'],
    ['◈Rt knee IA 시행', '◈(R) knee IA 시행', '◈Lt knee IA 시행', 'knee'],
    ['◈Rt knee IA 시행', '◈knee(R) IA 시행', '◈Lt knee IA 시행', 'knee'],
    ['◈Rt knee IA 시행', '◈knee R IA 시행', '◈Lt knee IA 시행', 'knee'],
    ['◈IA injection of - Rt knee', '◈IA injection of - R. knee 완료', '◈IA injection of - Lt knee', 'knee'],
    ['◈knee IA 시행', '◈L knee IA 시행함 (초음파)', '◈knee IA 시행', 'knee'],
    ['◈우측 슬관절 IA 시행', '◈우 슬관절 IA 시행 (초음파)', '◈좌측 슬관절 IA 시행', 'knee'],
    ['◈R-knee IA 시행', '◈L-knee IA 완료', '◈R-knee IA 시행', 'knee'],
    ['◈Rt shoulder IA 시행', '◈RtShoulder IA 완료', '◈Lt shoulder IA 시행', 'shoulder'],
  ])('AC-19001.1: 엔진 줄에 부위가 있어 칸이 되어도 한 글자 좌우를 본다 — %s → %s', (engine, edited, other, region) => {
    const when = { ...SPINE, codes: ['KK090'], regions: [region] }
    blocked(engine, edited, { when })
    const rules = auto(engine, edited, { when }).seen.map((row, i): LearnRule => ({ ...row, id: `l0000000${i}`, made: '2026-12-23' }))
    expect(applyLearned(other, rules, ctx({ codes: new Set(['KK090']), regions: new Set([region]) }), undefined).text).toBe(other)
  })

  it.each(['MBB L4,5 R 시행', 'MBB 시행 (우)', 'MBB 시행 (L)', 'L MBB 시행', 'R) MBB 시행', '좌하지 방사통으로 MBB 시행', '양손 저림으로 MBB 시행'])('AC-19001.1: 홀로 선 R · L, 괄호 속 좌우, 좌하지 · 양손 — %s', (body) => {
    blocked(BARE, `◈${body}`)
  })

  it.each(['L4,5', 'L5', 'c5-6', 'L4.5', 'L4L5', '4,5,6', 'C5/6', '4,5번', '4,5 차단', '4-5 분절', '4,5 주사', '4,5 주입', '4,5 부위'])('AC-19001.1: 레벨 %s가 글자로 남으면 후보가 아니다', (level) => {
    blocked(BARE, `◈MBB ${level} 시행함`)
  })

  it('AC-19001.1: 시술 준말에 붙여 쓴 레벨(MBBL4,5)도 본다', () => {
    blocked(BARE, '◈MBBL4,5 시행')
    blocked('◈SNRB 시행', '◈SNRBC6 시행함')
  })

  it('AC-19001.1: 좌우 표기를 바꾸며 다른 글도 고친 줄은 배우지 않는다(다른 쪽 환자의 좌우가 뒤집히지 않게)', () => {
    blocked('◈Lt knee IA 시행', '◈좌측 knee IA 시행 (초음파)', { when: { ...SPINE, codes: ['KK090'], regions: ['knee'] } })
    blocked(MBB, '◈Lt L4-5 MBB 완료')
  })

  it('AC-19001.1: 재현 — 한 환자에게 써 넣은 Lt L4,5가 같은 처방의 다른 환자 메모에 나오지 않는다', () => {
    const { seen } = auto(BARE, '◈Lt L4,5 MBB 시행', { when: SPINE })
    const rules = seen.map((row, i): LearnRule => ({ ...row, id: `l0000000${i}`, made: '2026-12-23' }))
    expect(applyLearned(BARE, rules, ctx(), undefined).text).toBe(BARE)
  })

  it.each(['knee', 'Knee', 'knee에', '슬관절', '무릎', '무릎에', '어깨', '손가락', '3rd finger', 'index finger', '2지', 'thumb', '엄지', '5th rib'])('AC-19001.2: 조건에 없는 부위 · 번호 %s가 글자로 남으면 후보가 아니다', (site) => {
    blocked('◈물리치료 시행', `◈${site} 물리치료 시행함`)
    blocked('◈물리치료 시행', `◈${site} 물리치료 시행함`, { when: NO_SITE })
  })

  it('AC-19001.2: 조건에 있는 부위 글자는 그 부위 환자에게만 쓰이므로 지금처럼 후보다. 좌우 · 레벨이 함께 남으면 아니다', () => {
    expect(learned(BARE, '◈lumbar MBB 시행함')).toMatchObject({ from: 'MBB 시행', to: 'lumbar MBB 시행함' })
    expect(learned(BARE, '◈허리 MBB 시행함').to).toBe('허리 MBB 시행함')
    blocked(BARE, '◈lumbar MBB 시행함', { when: NO_SITE })
    blocked(BARE, '◈Lt lumbar MBB 시행함')
    blocked(BARE, '◈lumbar L4,5 MBB 시행함')
  })

  it('AC-19001.2: 조건은 그 줄의 줄 정보를 먼저 본다(진료에 허리가 있어도 무릎 줄에 허리를 쓰면 후보가 아니다)', () => {
    const engine = '◈MBB 시행\n◈ESWT 시행'
    const facts = [fact('◈MBB 시행', ['LA358'], ['lumbar']), fact('◈ESWT 시행', ['MZ1'], ['knee'])]
    blocked(engine, '◈MBB 시행\n◈lumbar ESWT 시행함', { when: VISIT_WHEN, facts })
    expect(learned(engine, '◈MBB 시행\n◈knee ESWT 시행함', { when: VISIT_WHEN, facts }).when).toEqual(LINE_WHEN(['MZ1'], ['knee']))
  })

  it('AC-19001.3: 더한 줄에 앞 줄에 없던 그 환자 값이 있으면 후보가 아니고, 앞 줄과 같은 값은 칸이 되어 후보다', () => {
    blocked(BARE, `${BARE}\n◈Lt knee ICT 시행`)
    blocked(MBB, `${MBB}\n◈Rt 신경차단 관찰`)
    expect(learned(MBB, `${MBB}\n◈Lt 신경차단 관찰`)).toMatchObject({ kind: 'add', after: MBB_FROM, to: '◈{좌우} 신경차단 관찰' })
    expect(learned(BARE, `${BARE}\n◈경과 관찰`)).toMatchObject({ kind: 'add', to: '◈경과 관찰' })
  })

  it('AC-19001.3: 앞 줄에 같은 손가락 번호가 있어도 더한 줄은 후보가 아니다(앞 줄을 못 찾은 진료에도 끝에 더하므로)', () => {
    const engine = '◈3rd finger 건초내주사 시행'
    const when = { ...SPINE, codes: ['KK062'], regions: ['hand'] }
    blocked(engine, `${engine}\n◈3rd finger 처치`, { when })
  })

  it.each([
    'C-arm 보며 MBB 시행',
    'C arm 보며 MBB 시행',
    'MBB 시행 (N/S 1 L)',
    'MBB 시행, 2-3회 예정',
    'MBB 시행, 10-15분 안정',
    'MBB 시행, 2~3 주 뒤 경과 관찰',
    'MBB 시행 (정형외과 3번 항목)',
    'MBB 시행, 좌상 치료',
    'MBB 시행 후 양호',
    '우선 MBB 시행',
    'MBB 시행 후 투약 중지 · 복약지도',
    'MBB 시행 후 2,000타 추가',
    'MBB 시행, 1,500 shot',
    'MBB 시행 1~2개 부위',
    'MBB 시행 후 1~2곳 추가 처치',
    'MBB 시행, 2-3회씩 반복',
    'MBB 시행, 2-3 weeks 후 f/u',
    'lidocaine 1/2 amp로 MBB 시행',
    '부어오른 곳에 MBB 시행',
    'MBB 시행 (r/o 협착)',
    'L-spine MBB 시행',
    'K-L grade 확인 후 MBB 시행',
    '우발적 통증으로 MBB 시행',
    'SSNB 시행',
    'CPB 시행함',
  ])('AC-19001.4: 그 환자 값이 아닌 글은 지금처럼 후보다 — %s', (body) => {
    expect(learned(BARE, `◈${body}`, { when: NO_SITE })).toMatchObject({ kind: 'replace', from: 'MBB 시행', to: body })
  })

  it('AC-19001.4: 엔진 줄의 값이 모두 칸이 된 고침 · 줄 틀에 이미 있던 글자 · 줄을 뺀 고침은 지금과 같다', () => {
    expect(learned(MBB, '◈Lt L3,4 MBB 완료')).toMatchObject({ from: MBB_FROM, to: '{좌우} {레벨} MBB 완료' })
    expect(learned('◈무릎에 ESWT 시행', '◈무릎에 ESWT 완료', { when: NO_SITE })).toMatchObject({ from: '무릎에 ESWT 시행', to: '무릎에 ESWT 완료' })
    expect(learned('◈3rd finger TS 시행', '◈3rd finger TS 완료', { when: NO_SITE }).to).toBe('3rd finger TS 완료')
    expect(learned(`${MBB}\n◈경과 관찰`, MBB)).toMatchObject({ kind: 'remove', from: '경과 관찰' })
  })

  it('AC-19001.5: 학습 창 재료(learnLines)는 지금과 같다(사람이 일부러 가르치는 길은 막지 않는다)', () => {
    expect(learnLines(inputOf(BARE, '◈Lt L4,5 MBB 시행', { when: SPINE }))).toEqual([expect.objectContaining({ skip: null, from: 'MBB 시행', to: 'Lt L4,5 MBB 시행' })])
    expect(learnLines(inputOf(BARE, `${BARE}\n◈Lt knee ICT 시행`, { when: SPINE }))).toEqual([expect.objectContaining({ skip: null, to: '◈Lt knee ICT 시행' })])
    expect(autoLines(inputOf(BARE, '◈Lt L4,5 MBB 시행', { when: SPINE }))).toEqual([expect.objectContaining({ skip: 'value', to: 'Lt L4,5 MBB 시행', own: ['좌우', '레벨'] })])
  })

  it('AC-19001.6: keepValues(묶음 학습 · 예시로 만들기)면 지금처럼 그 줄도 낸다', () => {
    expect(autoLearn({ ...inputOf(BARE, '◈Lt L4,5 MBB 시행', { when: SPINE }), keepValues: true })).toMatchObject({ seen: [expect.objectContaining({ to: 'Lt L4,5 MBB 시행' })], valueOnly: 0 })
  })
})

describe('AC-19002.3 학습이 쓴 줄에 그 환자 값만 더한 고침은 잇달아 고침이 아니다', () => {
  const done = rule({ id: 'l00000007', from: 'MBB 시행', to: 'MBB 완료' })

  it('AC-19002.3: 값만 더했으면 misses에 없고, 값 말고 다른 글도 바꿨으면 지금처럼 센다', () => {
    const run = (edited: string) => auto('◈MBB 시행', edited, { rules: [done] })
    expect(inputOf('◈MBB 시행', '', { rules: [done] }).shown).toBe('◈MBB 완료')
    expect(run('◈Lt L4,5 MBB 완료')).toMatchObject({ seen: [], misses: [], valueOnly: 1 })
    expect(run('◈Lt L4,5 MBB 끝냄')).toMatchObject({ seen: [], misses: ['l00000007'], valueOnly: 1 })
    expect(run('◈MBB 끝냄')).toMatchObject({ seen: [expect.objectContaining({ to: 'MBB 끝냄' })], misses: ['l00000007'], valueOnly: 0 })
  })

  it.each(['LT L4,5 MBB 완료', 'bilateral MBB 완료', '오른쪽 MBB 완료', '양쪽 MBB 완료', 'B/L MBB 완료', 'R) MBB 완료', 'MBB L4.5 완료', 'MBB L4L5 완료', '3rd finger MBB 완료', '어깨 MBB 완료', 'MBB 완료 (L4,5)'])(
    'AC-19002.3: 어느 표기로 값을 더해도 세지 않는다 — %s',
    (body) => {
      expect(auto('◈MBB 시행', `◈${body}`, { rules: [done] })).toMatchObject({ seen: [], misses: [], valueOnly: 1 })
    },
  )

  it('AC-19002.3: 값을 더하며 횟수를 바꾼 것은 센다', () => {
    const counted = { ...done, to: 'MBB 완료 2-3회' }
    expect(auto('◈MBB 시행', '◈Lt MBB 완료 4-5회', { rules: [counted] })).toMatchObject({ seen: [], misses: ['l00000007'], valueOnly: 1 })
  })
})
