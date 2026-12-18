import { describe, expect, it } from 'vitest'
import type { LearnAutoMessage, PrecheckFromScreen, PrecheckToScreen } from '@/types/precheck'
import { allowedTokens, defaultPhrases, diffPhrases, LEARN_WAIT_MAX, migratePhrases, ourClinicPhrases, validatePhrases, type LearnRule, type MemoRules, type Phrases } from './index'

// 병원 문구 검사·기본값·차이. 원본 칸이 원본과 같은지는 golden.test.ts가 본다. 원본에 없는 약 칸(procedureDrugs)을 여기서 본다(design.md 19-3)

const withDrugs = (procedureDrugs: unknown) => ({ ...defaultPhrases(), procedureDrugs })
const noDrugs = () => {
  const value: Partial<Phrases> = defaultPhrases()
  delete value.procedureDrugs
  return value
}

describe('AC-014.8 메모를 만들 수 없는 설정', () => {
  it.each([
    ['null', null],
    ['빈 {}', {}],
    ['배열', []],
    ['글자', 'x'],
    ['약 칸 없음', noDrugs()],
    ['TPL 없음', { CODEMAP: {}, CODEMAP_DEL: [], procedureDrugs: {} }],
  ])('AC-014.8: %s는 검사를 지나지 못한다', (_name, value) => {
    expect(validatePhrases(value).ok).toBe(false)
  })

  it('AC-014.8: 틀린 문구 칸은 검사를 지나지 못하고 어느 칸인지 알린다', () => {
    const value = defaultPhrases()
    value.TPL.main = '{없는말}'
    const result = validatePhrases(value)
    expect(result).toEqual({ ok: false, errors: [{ path: 'TPL.main', message: '지원하지 않는 항목 {없는말}입니다. 이 항목의 삽입 버튼을 사용해 주세요.' }] })
  })

  it('AC-014.8: 지원하지 않는 좌우 규칙 버전은 칸 이름과 함께 거절한다', () => {
    const value = defaultPhrases()
    ;(value.TPL as Record<string, unknown>).sideRuleVersion = 3
    expect(validatePhrases(value)).toEqual({ ok: false, errors: [{ path: '설정', message: '지원하지 않는 좌우 규칙 버전입니다.' }] })
  })
})

describe('AC-014.3 원본 칸 가운데 옮기지 않은 기능(골든 knownDiffs)', () => {
  it('AC-014.3: 과거 코드 검토 칸(__codeHistory)은 그 기능을 못 불렀을 때의 원본처럼 거절한다', () => {
    const value = defaultPhrases()
    value.TPL.__codeHistory = { entries: [] }
    expect(validatePhrases(value)).toEqual({ ok: false, errors: [{ path: 'TPL.__codeHistory', message: '과거 코드 검토 기능을 불러오지 못했습니다.' }] })
  })
})

describe('AC-014.3 sideRuleVersion', () => {
  it('AC-014.3: 옛 설정은 2로 바꿔 지나고, 바꾼 값을 돌려준다', () => {
    const value = defaultPhrases()
    value.TPL.sideRuleVersion = 1
    value.TPL.sideByCode = { LA346: 'omit', LA347: 'keep' }
    value.TPL.procedureTypes = { LA346: 'level' }
    const result = validatePhrases(value)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.TPL.sideRuleVersion).toBe(2)
      expect(result.value.TPL.sideByCode).toEqual({ LA346: 'omit' })
      expect(result.value.TPL.procedureTypes).toEqual({})
      expect(result.value.procedureDrugs).toEqual({})
    }
    expect(value.TPL.sideRuleVersion).toBe(1) // 받은 값은 고치지 않는다
    expect((migratePhrases(value) as { TPL: { sideRuleVersion: number } }).TPL.sideRuleVersion).toBe(2)
  })
})

describe('AC-014.9 약 칸 검사(원본에 없는 칸이라 따로 본다)', () => {
  it.each([
    ['넣기와 자리', { KK090: { 트리암: { use: 'include', place: 'afterProc' } } }],
    ['넣기 자리 셋', { KK090: { a: { use: 'include', place: 'afterProc' }, b: { use: 'include', place: 'afterEnding' }, c: { use: 'include', place: 'ownLine' } } }],
    ['표기', { KK090: { 트리암: { use: 'include', place: 'afterProc', label: 'triam' } } }],
    ['빼기', { KK090: { 트리암: { use: 'exclude' } } }],
    ['빈 시술', { KK090: {} }],
    ['빈 칸', {}],
  ])('AC-014.9: 받는 값: %s', (_name, drugs) => {
    expect(validatePhrases(withDrugs(drugs)).ok).toBe(true)
  })

  it.each([
    ['배열', [], 'procedureDrugs'],
    ['글자', 'x', 'procedureDrugs'],
    ['시술이 배열', { KK090: [] }, 'procedureDrugs.KK090'],
    ['약이 글자', { KK090: { 트리암: 'include' } }, 'procedureDrugs.KK090.트리암'],
    ['모르는 use', { KK090: { 트리암: { use: 'maybe' } } }, 'procedureDrugs.KK090.트리암.use'],
    ['넣기에 자리 없음', { KK090: { 트리암: { use: 'include' } } }, 'procedureDrugs.KK090.트리암.place'],
    ['모르는 자리', { KK090: { 트리암: { use: 'include', place: 'x' } } }, 'procedureDrugs.KK090.트리암.place'],
    ['빼기에 자리', { KK090: { 트리암: { use: 'exclude', place: 'afterProc' } } }, 'procedureDrugs.KK090.트리암.place'],
    ['표기가 글자가 아님', { KK090: { 트리암: { use: 'include', place: 'afterProc', label: 1 } } }, 'procedureDrugs.KK090.트리암.label'],
    ['표기가 너무 김', { KK090: { 트리암: { use: 'include', place: 'afterProc', label: 'x'.repeat(121) } } }, 'procedureDrugs.KK090.트리암.label'],
    ['표기에 틀 글자', { KK090: { 트리암: { use: 'include', place: 'afterProc', label: '{시술}' } } }, 'procedureDrugs.KK090.트리암.label'],
    ['모르는 칸', { KK090: { 트리암: { use: 'exclude', extra: 1 } } }, 'procedureDrugs.KK090.트리암'],
    ['틀린 시술 코드', { ' KK090': {} }, 'procedureDrugs. KK090'],
    ['소문자 시술 코드', { kk090: {} }, 'procedureDrugs.kk090'],
    ['빈 약 이름', { KK090: { ' ': { use: 'exclude' } } }, 'procedureDrugs.KK090. '],
  ])('AC-014.9: 거절하는 값: %s', (_name, drugs, path) => {
    const result = validatePhrases(withDrugs(drugs))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.map((e) => e.path)).toContain(path)
  })

  it('AC-014.9: 위험한 칸 이름을 거절한다', () => {
    const drugs = JSON.parse('{"KK090":{"__proto__":{"use":"exclude"}}}')
    expect(validatePhrases(withDrugs(drugs)).ok).toBe(false)
  })

  it('AC-014.9: 받은 값의 약 칸은 그대로 돌려준다', () => {
    const drugs = { KK090: { 트리암: { use: 'include', place: 'afterProc', label: 'triam' } } }
    const result = validatePhrases(withDrugs(drugs))
    expect(result.ok && result.value.procedureDrugs).toEqual(drugs)
  })
})

describe('AC-014.3 diffPhrases', () => {
  it('AC-014.3: 같으면 빈 목록이다', () => {
    expect(diffPhrases(ourClinicPhrases(), ourClinicPhrases())).toEqual([])
  })
  it('AC-014.3: 문구 칸 차이는 원본 이름표로 보인다', () => {
    const after = ourClinicPhrases()
    after.TPL.mark = '※'
    expect(diffPhrases(ourClinicPhrases(), after)).toEqual([{ path: 'TPL.mark', label: '줄머리 기호', before: '◈', after: '※' }])
  })
})

describe('AC-014.3 설정 크기', () => {
  it('AC-014.3: 우리 병원 값은 DB 칸 한도(262144바이트) 안이다', () => {
    expect(Buffer.byteLength(JSON.stringify(ourClinicPhrases()), 'utf-8')).toBeLessThan(262144)
  })
})

// ── memo-settings TASK-1: memoRules 검사·비교 이름표·칸별 {항목} ─────────────────────

const withRules = (memoRules: unknown) => ({ ...ourClinicPhrases(), memoRules }) as Phrases

describe('AC-3006.1 memoRules 검사', () => {
  it('AC-3006.1: memoRules가 없어도 지난다', () => {
    expect(validatePhrases(ourClinicPhrases()).ok).toBe(true)
  })

  it.each([
    ['빈 칸', {}],
    ['참거짓 셋', { singleOwnerDrug: false, iaSide: true, kneeSetIaWithDrug: true }],
    ['줄 순서', { order: { KK090: 1, LA358: 999, 'LA-1': 5 } }],
    ['빈 줄 순서', { order: {} }],
  ])('AC-3006.1: 받는 값: %s', (_name, rules) => {
    const result = validatePhrases(withRules(rules))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.memoRules).toEqual(rules)
  })

  it.each([
    ['배열', [], 'memoRules'],
    ['글자', 'x', 'memoRules'],
    ['null', null, 'memoRules'],
    ['모르는 칸', { extra: true }, 'memoRules'],
    ['singleOwnerDrug가 글자', { singleOwnerDrug: 'yes' }, 'memoRules.singleOwnerDrug'],
    ['iaSide가 숫자', { iaSide: 1 }, 'memoRules.iaSide'],
    ['kneeSetIaWithDrug가 null', { kneeSetIaWithDrug: null }, 'memoRules.kneeSetIaWithDrug'],
    ['줄 순서가 배열', { order: [] }, 'memoRules.order'],
    ['줄 순서 0', { order: { KK090: 0 } }, 'memoRules.order.KK090'],
    ['줄 순서 1000', { order: { KK090: 1000 } }, 'memoRules.order.KK090'],
    ['줄 순서 소수', { order: { KK090: 1.5 } }, 'memoRules.order.KK090'],
    ['줄 순서가 글자', { order: { KK090: '1' } }, 'memoRules.order.KK090'],
    ['소문자 코드', { order: { kk090: 1 } }, 'memoRules.order.kk090'],
    ['틀린 코드', { order: { ' KK090': 1 } }, 'memoRules.order. KK090'],
  ])('AC-3006.1: 거절하는 값: %s', (_name, rules, path) => {
    const result = validatePhrases(withRules(rules))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.map((e) => e.path)).toContain(path)
  })

  it('AC-3006.1: 위험한 코드 이름을 거절한다', () => {
    expect(validatePhrases(withRules(JSON.parse('{"order":{"__proto__":1}}'))).ok).toBe(false)
  })

  it('AC-3006.1: memoRules가 있어도 원본 칸 검사 결과는 그대로다', () => {
    const value = withRules({ iaSide: true, order: { KK090: 1 } })
    value.TPL.main = '{없는말}'
    expect(validatePhrases(value)).toEqual({ ok: false, errors: [{ path: 'TPL.main', message: '지원하지 않는 항목 {없는말}입니다. 이 항목의 삽입 버튼을 사용해 주세요.' }] })
  })
})

describe('AC-3006.2 diffPhrases의 memoRules 이름표', () => {
  it.each([
    ['iaSide', { iaSide: true }, 'IA·건초내주사 줄에 좌우 넣기', '끔', '켬'],
    ['kneeSetIaWithDrug', { kneeSetIaWithDrug: true }, '무릎 세트 날 약이 있으면 IA 줄 쓰기', '끔', '켬'],
    ['singleOwnerDrug', { singleOwnerDrug: false }, '시술 2개 이상인 날 넣기 시술이 하나면 약 넣기', '켬', '끔'],
  ])('AC-3006.2: %s 켜기·끄기는 쉬운 이름표와 켬·끔으로 보인다(칸이 없으면 처음 값)', (key, rules, label, before, after) => {
    expect(diffPhrases(ourClinicPhrases(), withRules(rules))).toEqual([{ path: `memoRules.${key}`, label, before, after }])
  })

  it('AC-3006.2: 줄 순서는 코드마다 "코드 · 줄 순서"로 보인다', () => {
    const before = withRules({ order: { LA358: 2 } })
    const after = withRules({ order: { KK090: 1, LA358: 3 } })
    expect(diffPhrases(before, after)).toEqual([
      { path: 'memoRules.order.KK090', label: 'KK090 · 줄 순서', before: '(없음)', after: '1' },
      { path: 'memoRules.order.LA358', label: 'LA358 · 줄 순서', before: '2', after: '3' },
    ])
    expect(diffPhrases(withRules({ order: { KK090: 1 } }), ourClinicPhrases())).toEqual([{ path: 'memoRules.order.KK090', label: 'KK090 · 줄 순서', before: '1', after: '(없음)' }])
  })
})

describe('AC-3008.1 allowedTokens: 칸마다 쓸 수 있는 {항목}은 검사와 같다', () => {
  const TEMPLATE_PATHS = ['TPL.main', 'TPL.mainCentral', 'TPL.mainPeripheral', 'TPL.cpb', 'TPL.snb', 'TPL.icnb', 'TPL.ara', 'TPL.klg', 'TPL.iaAra', 'TPL.iaEtc', 'TPL.ts', 'TPL.itv', 'TPL.ia2', 'TPL.sentence', 'TPL.byProc.SSNB', 'TPL.byRegion.knee', 'CODEMAP.KK090.memo', 'CODEMAP.KK090.cartilageMemo']
  const UNIVERSE = ['좌우', '한글방향', '영문방향', '레벨', '부위', '시술', '약제', 'KLG', '검사', '기간', '진단', '영상', '회차', 'KL1', 'KL2', '투여량', '코드', '처방명', '표기', '골절', '시술목록', 'C-arm', 'Sono', '시행함', '없는말']
  /** 칸 하나에 글을 넣은 설정 */
  function put(path: string, text: string): Phrases {
    const value = ourClinicPhrases()
    const [group, ...rest] = path.split('.')
    if (group === 'TPL' && rest.length === 2) (value.TPL as Record<string, Record<string, string>>)[rest[0]] = { [rest[1]]: text }
    else if (group === 'TPL') (value.TPL as Record<string, string>)[rest[0]] = text
    else (value.CODEMAP[rest[0]] as Record<string, unknown>)[rest[1]] = text
    return value
  }

  it.each(TEMPLATE_PATHS)('AC-3008.1: %s: 단추 항목은 모두 검사를 지나고, 단추에 없는 항목은 그 칸 오류다', (path) => {
    const allowed = allowedTokens(path, ourClinicPhrases())
    expect(allowed.length).toBeGreaterThan(10)
    expect(validatePhrases(put(path, allowed.map((t) => `{${t}}`).join(' '))).ok).toBe(true)
    for (const token of UNIVERSE.filter((t) => !allowed.includes(t))) {
      const result = validatePhrases(put(path, `{${token}}`))
      expect(result.ok, token).toBe(false)
      if (!result.ok) expect(result.errors.map((e) => e.path)).toContain(path)
    }
  })

  it('AC-3008.1: 칸마다 더 쓰는 항목이 다르다', () => {
    const our = ourClinicPhrases()
    expect(allowedTokens('TPL.ara', our)).toContain('회차')
    // 시술 문구에도 {회차}가 있다(memo-code-text AC-16408.1)
    expect(allowedTokens('TPL.main', our)).toContain('회차')
    expect(allowedTokens('TPL.iaEtc', our)).toEqual(expect.arrayContaining(['투여량', '코드', '처방명']))
    expect(allowedTokens('CODEMAP.KK090.memo', our)).toEqual(expect.arrayContaining(['투여량', '코드', '표기', '골절']))
    expect(allowedTokens('TPL.sentence', our)).toContain('시술목록')
    expect(allowedTokens('TPL.rename', our)).toEqual([])
  })

  it('AC-3008.1: 병원이 만든 고정 멘트가 단추에 들어가고, 더하거나 이름을 바꾸면 바로 바뀐다', () => {
    const our = ourClinicPhrases()
    expect(allowedTokens('TPL.main', our)).toEqual(expect.arrayContaining(['C-arm', 'Sono', '시행함']))
    our.TPL.fixedPhrases = [
      { token: '초음파', text: '초음파 유도하', on: true },
      { token: '끈멘트', text: 'x', on: false },
    ]
    expect(allowedTokens('TPL.main', our)).toEqual(expect.arrayContaining(['초음파', '끈멘트']))
    expect(allowedTokens('TPL.main', our)).not.toContain('C-arm')
    our.TPL.fixedPhrases[0].token = '유도'
    expect(allowedTokens('TPL.byRegion.knee', our)).toContain('유도')
    expect(allowedTokens('TPL.byRegion.knee', our)).not.toContain('초음파')
  })
})

// ── clinic-profile TASK-5: 차트 줄임말(chartWords) 검사·비교 이름표(design.md 14절) ─────────────

const withWords = (chartWords: unknown) => ({ ...ourClinicPhrases(), chartWords }) as Phrases

describe('AC-6612.1 AC-6612.2 chartWords 검사', () => {
  it.each([
    ['줄 하나', [{ term: '무주', target: 'IA' }]],
    ['빈 표', []],
    ['100줄', Array.from({ length: 100 }, (_, i) => ({ term: `말${i}`, target: 'IA' }))],
    ['40자', [{ term: '가'.repeat(40), target: 'x'.repeat(40) }]],
    ['한 글자', [{ term: '무', target: 'A' }]],
    ['가운데 빈칸', [{ term: '무 주', target: 'IA injection' }]],
  ])('AC-6612.1: 받는 값: %s', (_name, rows) => {
    const result = validatePhrases(withWords(rows))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.chartWords).toEqual(rows)
  })

  it('AC-6612.1: 칸이 없어도 지난다(없으면 빈 표)', () => {
    const result = validatePhrases(ourClinicPhrases())
    expect(result.ok).toBe(true)
    if (result.ok) expect(Object.hasOwn(result.value, 'chartWords')).toBe(false)
  })

  it.each([
    ['배열이 아님', { term: '무주', target: 'IA' }, 'chartWords'],
    ['글자', 'x', 'chartWords'],
    ['null', null, 'chartWords'],
    ['101줄', Array.from({ length: 101 }, (_, i) => ({ term: `말${i}`, target: 'IA' })), 'chartWords'],
    ['줄이 글자', ['무주 = IA'], 'chartWords.0'],
    ['모르는 칸', [{ term: '무주', target: 'IA', extra: 1 }], 'chartWords.0'],
    ['적으면 칸 없음', [{ target: 'IA' }], 'chartWords.0.term'],
    ['읽어요 칸이 숫자', [{ term: '무주', target: 1 }], 'chartWords.0.target'],
    ['빈 적으면', [{ term: '', target: 'IA' }], 'chartWords.0.term'],
    ['빈 읽어요', [{ term: '무주', target: '' }], 'chartWords.0.target'],
    ['앞 빈칸', [{ term: ' 무주', target: 'IA' }], 'chartWords.0.term'],
    ['뒤 빈칸', [{ term: '무주', target: 'IA ' }], 'chartWords.0.target'],
    ['41자', [{ term: '가'.repeat(41), target: 'IA' }], 'chartWords.0.term'],
    ['줄바꿈', [{ term: '무\n주', target: 'IA' }], 'chartWords.0.term'],
    ['같은 적으면(대소문자만 다름)', [{ term: 'ia', target: 'IA' }, { term: 'IA', target: 'SSNB' }], 'chartWords.1.term'],
  ])('AC-6612.1: 거절하는 값: %s', (_name, rows, path) => {
    const result = validatePhrases(withWords(rows))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.map((e) => e.path)).toContain(path)
  })

  it('AC-6612.1: 위험한 칸 이름을 거절한다', () => {
    expect(validatePhrases(withWords(JSON.parse('[{"term":"무주","target":"IA","__proto__":{}}]'))).ok).toBe(false)
  })

  it('AC-6612.1: chartWords가 있어도 원본 칸 검사 결과는 그대로다', () => {
    const value = withWords([{ term: '무주', target: 'IA' }])
    value.TPL.main = '{없는말}'
    expect(validatePhrases(value)).toEqual({ ok: false, errors: [{ path: 'TPL.main', message: '지원하지 않는 항목 {없는말}입니다. 이 항목의 삽입 버튼을 사용해 주세요.' }] })
  })

  it("AC-6612.1: diffPhrases는 '차트 줄임말' 한 줄로 '적으면 = 읽어요'를 보인다(없음과 빈 표는 같다)", () => {
    expect(diffPhrases(ourClinicPhrases(), withWords([{ term: '무주', target: 'IA' }, { term: '내측', target: 'MBB' }]))).toEqual([
      { path: 'chartWords', label: '차트 줄임말', before: '(없음)', after: '무주 = IA, 내측 = MBB' },
    ])
    expect(diffPhrases(withWords([{ term: '무주', target: 'IA' }]), withWords([]))).toEqual([{ path: 'chartWords', label: '차트 줄임말', before: '무주 = IA', after: '(없음)' }])
    expect(diffPhrases(ourClinicPhrases(), withWords([]))).toEqual([])
  })
})

// ── claim-learn TASK-3: 건초내주사로 알아볼 차트 말(TPL.tsWords) 검사·비교 이름표(design.md 2·9절) ─────────────

const withTsWords = (tsWords: unknown) => {
  const value = ourClinicPhrases()
  ;(value.TPL as Record<string, unknown>).tsWords = tsWords
  return value
}

describe('AC-9308.4 TPL.tsWords 검사', () => {
  it.each([
    ['처음 말 + TSI', '건초, tendon sheath, trigger finger, 방아쇠, quervain, tenosyn, TS, STI, TSI'],
    ['빈 글', ''],
    ['500자', 'a'.repeat(500)],
  ])('AC-9308.4: 받는 값: %s', (_name, words) => {
    const result = validatePhrases(withTsWords(words))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.TPL.tsWords).toBe(words)
  })

  it('AC-9308.4: 칸이 없어도 지난다(없으면 지금 말)', () => {
    const result = validatePhrases(ourClinicPhrases())
    expect(result.ok).toBe(true)
    if (result.ok) expect(Object.hasOwn(result.value.TPL, 'tsWords')).toBe(false)
  })

  it.each([
    ['501자', 'a'.repeat(501)],
    ['숫자', 1],
    ['배열', ['TS']],
    ['제어 문자', 'TS\u0001'],
  ])('AC-9308.4: 거절하는 값: %s', (_name, words) => {
    expect(validatePhrases(withTsWords(words))).toEqual({ ok: false, errors: [{ path: 'TPL.tsWords', message: '건초내주사로 알아볼 차트 말은 쉼표로 나눠 500자까지 적어 주세요.' }] })
  })

  it('AC-9308.4: tsWords가 있어도 원본 칸 검사 결과는 그대로다', () => {
    const value = withTsWords('TS, TSI')
    value.TPL.main = '{없는말}'
    expect(validatePhrases(value)).toEqual({ ok: false, errors: [{ path: 'TPL.main', message: '지원하지 않는 항목 {없는말}입니다. 이 항목의 삽입 버튼을 사용해 주세요.' }] })
  })

  it("AC-9308.4: diffPhrases는 '건초내주사로 알아볼 차트 말' 이름표로 보인다", () => {
    expect(diffPhrases(ourClinicPhrases(), withTsWords('TS, TSI'))).toEqual([{ path: 'TPL.tsWords', label: '건초내주사로 알아볼 차트 말', before: '(없음)', after: 'TS, TSI' }])
  })
})

// ── claim-learn TASK-1: 학습(learned)·처음 학습 종류(learnKinds) 검사(specs/claim-learn design.md 2절) ─────────────

const learnRow = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'l0a1b2c3d',
  name: 'LA358 · 허리',
  kind: 'replace',
  from: '{좌우} {레벨} MBB 시행 (C-arm guide 하에)',
  to: '{좌우} {레벨} MBB 시행함',
  after: '',
  when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] },
  on: true,
  left: 3,
  made: '2026-11-28',
  ...patch,
})
const learnWhen = (patch: Record<string, unknown>) => ({ codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [], ...patch })
const withoutKey = (row: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(row).filter(([name]) => name !== key))
const withLearned = (learned: unknown, extra: Record<string, unknown> = {}) => ({ ...ourClinicPhrases(), learned, ...extra }) as Phrases
const learnIds = (n: number) => Array.from({ length: n }, (_, i) => learnRow({ id: `l${i.toString(16).padStart(8, '0')}` }))

describe('AC-9301.5 AC-9316.2 learned 검사', () => {
  it.each([
    ['줄 바꿈', [learnRow()]],
    ['줄 더함(앞 줄 틀 있음)', [learnRow({ kind: 'add', from: '', to: 'Sono guide 하에 시행', after: 'IA injection of - {좌우} {부위}' })]],
    ['줄 더함(앞 줄 틀 없음)', [learnRow({ kind: 'add', from: '', to: 'Sono guide 하에 시행', after: '' })]],
    ['줄 뺌', [learnRow({ kind: 'remove', to: '' })]],
    ['조건 다섯 모두', [learnRow({ when: learnWhen({ chartWords: ['C-arm', '가'.repeat(20)], withCodes: ['KK090'], doctors: ['D01'] }) })]],
    ['차트 말만', [learnRow({ when: learnWhen({ codes: [], regions: [], chartWords: ['C-arm'] }) })]],
    ['꺼짐·남은 확인 0', [learnRow({ on: false, left: 0 })]],
    ['300자 문장·40자 이름', [learnRow({ from: 'x'.repeat(300), to: 'y'.repeat(300), name: '이'.repeat(40) })]],
    ['빈 목록', []],
    ['300개', learnIds(300)],
  ])('AC-9301.5: 받는 값: %s', (_name, rows) => {
    const result = validatePhrases(withLearned(rows))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.learned).toEqual(rows)
  })

  it('AC-9301.5: 칸이 없어도 지난다', () => {
    const result = validatePhrases(ourClinicPhrases())
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(Object.hasOwn(result.value, 'learned')).toBe(false)
      expect(Object.hasOwn(result.value, 'learnKinds')).toBe(false)
    }
  })

  it.each([
    ['배열이 아님', {}, 'learned'],
    ['null', null, 'learned'],
    ['301개', learnIds(301), 'learned'],
    ['줄이 글자', ['x'], 'learned.0'],
    ['칸이 빠짐', [withoutKey(learnRow(), 'made')], 'learned.0'],
    ['번호 모양(대문자)', [learnRow({ id: 'l0A1B2C3D' })], 'learned.0.id'],
    ['번호 모양(7자)', [learnRow({ id: 'l0a1b2c3' })], 'learned.0.id'],
    ['번호 모양(머리 글자)', [learnRow({ id: 'x0a1b2c3d' })], 'learned.0.id'],
    ['번호 겹침', [learnRow(), learnRow({ name: '다른 이름' })], 'learned.1.id'],
    ['빈 이름', [learnRow({ name: '' })], 'learned.0.name'],
    ['빈칸 이름', [learnRow({ name: '   ' })], 'learned.0.name'],
    ['41자 이름', [learnRow({ name: '이'.repeat(41) })], 'learned.0.name'],
    ['모르는 할 일', [learnRow({ kind: 'move' })], 'learned.0.kind'],
    ['줄 바꿈인데 틀 없음', [learnRow({ from: '' })], 'learned.0.from'],
    ['줄 바꿈인데 문장 없음', [learnRow({ to: '' })], 'learned.0.to'],
    ['줄 바꿈인데 앞 줄 틀', [learnRow({ after: 'x' })], 'learned.0.after'],
    ['줄 뺌인데 문장 있음', [learnRow({ kind: 'remove' })], 'learned.0.to'],
    ['줄 더함인데 틀 있음', [learnRow({ kind: 'add', after: '' })], 'learned.0.from'],
    ['줄 더함 앞 줄 301자', [learnRow({ kind: 'add', from: '', after: 'x'.repeat(301) })], 'learned.0.after'],
    ['301자 틀', [learnRow({ from: 'x'.repeat(301) })], 'learned.0.from'],
    ['줄바꿈 든 문장', [learnRow({ to: 'a\nb' })], 'learned.0.to'],
    ['제어 문자', [learnRow({ to: 'a\u0001b' })], 'learned.0.to'],
    ['남은 확인 4', [learnRow({ left: 4 })], 'learned.0.left'],
    ['남은 확인 -1', [learnRow({ left: -1 })], 'learned.0.left'],
    ['남은 확인 1.5', [learnRow({ left: 1.5 })], 'learned.0.left'],
    ['남은 확인 글자', [learnRow({ left: '1' })], 'learned.0.left'],
    ['켜짐이 글자', [learnRow({ on: 'yes' })], 'learned.0.on'],
    ['없는 달', [learnRow({ made: '2026-13-01' })], 'learned.0.made'],
    ['없는 날', [learnRow({ made: '2026-02-30' })], 'learned.0.made'],
    ['날짜 모양', [learnRow({ made: '2026/11/28' })], 'learned.0.made'],
    ['조건이 배열', [learnRow({ when: [] })], 'learned.0.when'],
    ['조건 칸 빠짐', [learnRow({ when: { codes: ['LA358'], regions: [], chartWords: [], withCodes: [] } })], 'learned.0.when'],
    ['조건 모르는 칸', [learnRow({ when: learnWhen({ dx: ['M545'] }) })], 'learned.0.when'],
    ['켠 조건 없음', [learnRow({ when: learnWhen({ codes: [], regions: [] }) })], 'learned.0.when'],
    ['소문자 처방 코드', [learnRow({ when: learnWhen({ codes: ['la358'] }) })], 'learned.0.when.codes'],
    ['코드가 배열 아님', [learnRow({ when: learnWhen({ codes: 'LA358' }) })], 'learned.0.when.codes'],
    ['모르는 부위', [learnRow({ when: learnWhen({ regions: ['back'] }) })], 'learned.0.when.regions'],
    ['차트 말 6개', [learnRow({ when: learnWhen({ chartWords: ['a', 'b', 'c', 'd', 'e', 'f'] }) })], 'learned.0.when.chartWords'],
    ['빈 차트 말', [learnRow({ when: learnWhen({ chartWords: [''] }) })], 'learned.0.when.chartWords'],
    ['21자 차트 말', [learnRow({ when: learnWhen({ chartWords: ['가'.repeat(21)] }) })], 'learned.0.when.chartWords'],
    ['다른 시술 코드 모양', [learnRow({ when: learnWhen({ withCodes: ['KK 090#'] }) })], 'learned.0.when.withCodes'], // claim-code-chars: !는 받는 기호가 되어 #로
    ['원장님 코드가 숫자', [learnRow({ when: learnWhen({ doctors: [1] }) })], 'learned.0.when.doctors'],
  ])('AC-9301.5: 거절하는 값: %s', (_name, rows, path) => {
    const result = validatePhrases(withLearned(rows))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.map((e) => e.path)).toContain(path)
  })

  it.each([
    ['차트 원문', { chart: 'LBP 3일 전부터' }],
    ['환자 이름', { patient: '홍길동' }],
    ['차트번호', { chartNo: '12345' }],
    ['진료 날짜', { date: '2026-11-28' }],
  ])('AC-9316.2: 학습 모양 밖의 칸(%s)이 있으면 거절한다', (_name, extra) => {
    const result = validatePhrases(withLearned([learnRow(extra)]))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.map((e) => e.path)).toContain('learned.0')
  })

  it('AC-9316.2: 위험한 칸 이름을 거절한다', () => {
    const row: unknown = JSON.parse(JSON.stringify(learnRow()).replace('{"id"', '{"__proto__":{},"id"'))
    expect(validatePhrases(withLearned([row])).ok).toBe(false)
  })

  it('AC-9301.5: learned가 있어도 원본 칸 검사 결과는 그대로다', () => {
    const value = withLearned([learnRow()])
    value.TPL.main = '{없는말}'
    expect(validatePhrases(value)).toEqual({ ok: false, errors: [{ path: 'TPL.main', message: '지원하지 않는 항목 {없는말}입니다. 이 항목의 삽입 버튼을 사용해 주세요.' }] })
  })
})

describe('AC-9304.3 learnKinds 검사', () => {
  it.each([
    ['종류 하나', ['LA358|lumbar']],
    ['빈 목록', []],
    ['2000개·120자', [...Array.from({ length: 1999 }, (_, i) => `K${i}|knee`), 'x'.repeat(120)]],
  ])('AC-9304.3: 받는 값: %s', (_name, kinds) => {
    const result = validatePhrases(withLearned([], { learnKinds: kinds }))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.learnKinds).toEqual(kinds)
  })

  it.each([
    ['배열이 아님', 'LA358|lumbar', 'learnKinds'],
    ['2001개', Array.from({ length: 2001 }, (_, i) => `K${i}|knee`), 'learnKinds'],
    ['121자', ['x'.repeat(121)], 'learnKinds.0'],
    ['빈 열쇠', [''], 'learnKinds.0'],
    ['숫자', [1], 'learnKinds.0'],
    ['줄바꿈', ['LA358\n|lumbar'], 'learnKinds.0'],
  ])('AC-9304.3: 거절하는 값: %s', (_name, kinds, path) => {
    const result = validatePhrases(withLearned([], { learnKinds: kinds }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.map((e) => e.path)).toContain(path)
  })
})

// ── claim-memo-tune TASK-1: 후보(learnWait)·학습 새 칸(used·miss·off·when.line)·TPL.levelTight 검사(specs/claim-memo-tune design.md 2절) ─────────────

const waitRow = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'w0a1b2c3d',
  name: 'LA358 · 허리',
  kind: 'replace',
  from: 'MBB {레벨} {좌우}',
  to: 'MBB {레벨} {좌우} 시행함',
  after: '',
  when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [], line: true },
  made: '2026-11-29',
  ...patch,
})
const waitIds = (n: number) => Array.from({ length: n }, (_, i) => waitRow({ id: `w${i.toString(16).padStart(8, '0')}` }))
const withWait = (learnWait: unknown) => ({ ...ourClinicPhrases(), learnWait }) as Phrases
const withLevelTight = (levelTight: unknown) => {
  const value = ourClinicPhrases()
  ;(value.TPL as Record<string, unknown>).levelTight = levelTight
  return value
}

describe('AC-9414.4 새 칸이 없는 옛 병원 문구', () => {
  it('AC-9414.4: 후보·학습 새 칸·levelTight가 없는 옛 모양은 지금처럼 지나고 칸을 더하지 않는다', () => {
    const rows = [learnRow(), learnRow({ id: 'l0000000f', kind: 'remove', to: '' })]
    const result = validatePhrases(withLearned(rows, { learnKinds: ['LA358|lumbar'] }))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.learned).toEqual(rows)
    expect(Object.hasOwn(result.value, 'learnWait')).toBe(false)
    expect(Object.hasOwn(result.value.TPL, 'levelTight')).toBe(false)
    for (const rule of result.value.learned ?? []) {
      for (const key of ['used', 'miss', 'off']) expect(Object.hasOwn(rule, key)).toBe(false)
      expect(Object.hasOwn(rule.when, 'line')).toBe(false)
    }
  })

  it('AC-9414.4: 우리 병원 기본값·기본 문구도 그대로 지난다', () => {
    expect(validatePhrases(ourClinicPhrases()).ok).toBe(true)
    expect(validatePhrases(defaultPhrases()).ok).toBe(true)
  })
})

describe('AC-9414.4 학습 새 칸(used·miss·off·when.line) 검사', () => {
  it.each([
    ['마지막 쓴 날', [learnRow({ used: '2026-11-29' })]],
    ['잇달아 고침 1', [learnRow({ miss: 1 })]],
    ['잇달아 고침으로 꺼짐', [learnRow({ on: false, off: 'edited' })]],
    ['그 줄에서 본다', [learnRow({ when: learnWhen({ line: true }) })]],
    ['새 칸 모두', [learnRow({ used: '2026-11-29', miss: 1, when: learnWhen({ line: true }) }), learnRow({ id: 'l0000000f', on: false, off: 'edited', left: 0 })]],
  ])('AC-9414.4: 받는 값: %s', (_name, rows) => {
    const result = validatePhrases(withLearned(rows))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.learned).toEqual(rows)
  })

  it.each([
    ['마지막 쓴 날 모양', [learnRow({ used: '2026/11/29' })], 'learned.0.used'],
    ['없는 마지막 쓴 날', [learnRow({ used: '2026-02-30' })], 'learned.0.used'],
    ['마지막 쓴 날이 숫자', [learnRow({ used: 20261129 })], 'learned.0.used'],
    ['잇달아 고침 0', [learnRow({ miss: 0 })], 'learned.0.miss'],
    ['잇달아 고침 2', [learnRow({ miss: 2 })], 'learned.0.miss'],
    ['잇달아 고침 글자', [learnRow({ miss: '1' })], 'learned.0.miss'],
    ['꺼진 까닭이 쉼', [learnRow({ on: false, off: 'resting' })], 'learned.0.off'],
    ['꺼진 까닭이 참', [learnRow({ on: false, off: true })], 'learned.0.off'],
    ['그 줄에서 본다가 거짓', [learnRow({ when: learnWhen({ line: false }) })], 'learned.0.when.line'],
    ['그 줄에서 본다가 글자', [learnRow({ when: learnWhen({ line: 'yes' }) })], 'learned.0.when.line'],
    ['그 줄에서 본다만 있고 켠 조건 없음', [learnRow({ when: learnWhen({ codes: [], regions: [], line: true }) })], 'learned.0.when'],
  ])('AC-9414.4: 거절하는 값: %s', (_name, rows, path) => {
    const result = validatePhrases(withLearned(rows))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.map((e) => e.path)).toContain(path)
  })

  it('AC-9414.4: 학습 모양 밖의 칸은 새 칸이 있어도 거절한다', () => {
    const result = validatePhrases(withLearned([learnRow({ used: '2026-11-29', chart: 'LBP' })]))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.map((e) => e.path)).toContain('learned.0')
  })
})

describe('AC-9403.5 후보(learnWait) 검사', () => {
  it('AC-9403.5: 후보는 100개까지다(LEARN_WAIT_MAX)', () => {
    expect(LEARN_WAIT_MAX).toBe(100)
  })

  it.each([
    ['줄 바꿈', [waitRow()]],
    ['줄 더함(앞 줄 틀 있음)', [waitRow({ kind: 'add', from: '', to: 'Sono guide 하에 시행', after: 'IA inject of joint- {좌우} {부위}' })]],
    ['줄 더함(앞 줄 틀 없음)', [waitRow({ kind: 'add', from: '', to: 'Sono guide 하에 시행', after: '' })]],
    ['줄 뺌', [waitRow({ kind: 'remove', to: '' })]],
    ['진료 전체 조건(line 없음)', [waitRow({ when: learnWhen({}) })]],
    ['300자 문장·40자 이름', [waitRow({ from: 'x'.repeat(300), to: 'y'.repeat(300), name: '이'.repeat(40) })]],
    ['빈 목록', []],
    ['100개', waitIds(100)],
  ])('AC-9403.5: 받는 값: %s', (_name, rows) => {
    const result = validatePhrases(withWait(rows))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.learnWait).toEqual(rows)
  })

  it('AC-9403.5: 학습과 후보가 함께 있어도 지난다', () => {
    const value = withWait([waitRow()])
    value.learned = [learnRow() as never]
    const result = validatePhrases(value)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.learnWait).toEqual([waitRow()])
      expect(result.value.learned).toEqual([learnRow()])
    }
  })

  it.each([
    ['배열이 아님', {}, 'learnWait'],
    ['null', null, 'learnWait'],
    ['101개', waitIds(101), 'learnWait'],
    ['줄이 글자', ['x'], 'learnWait.0'],
    ['칸이 빠짐', [withoutKey(waitRow(), 'made')], 'learnWait.0'],
    ['학습 칸(켜짐)', [waitRow({ on: true })], 'learnWait.0'],
    ['학습 칸(남은 확인)', [waitRow({ left: 3 })], 'learnWait.0'],
    ['학습 칸(마지막 쓴 날)', [waitRow({ used: '2026-11-29' })], 'learnWait.0'],
    ['번호 모양(학습 머리 글자)', [waitRow({ id: 'l0a1b2c3d' })], 'learnWait.0.id'],
    ['번호 모양(대문자)', [waitRow({ id: 'w0A1B2C3D' })], 'learnWait.0.id'],
    ['번호 모양(7자)', [waitRow({ id: 'w0a1b2c3' })], 'learnWait.0.id'],
    ['번호 겹침', [waitRow(), waitRow({ name: '다른 이름' })], 'learnWait.1.id'],
    ['빈 이름', [waitRow({ name: '' })], 'learnWait.0.name'],
    ['41자 이름', [waitRow({ name: '이'.repeat(41) })], 'learnWait.0.name'],
    ['모르는 할 일', [waitRow({ kind: 'move' })], 'learnWait.0.kind'],
    ['줄 바꿈인데 틀 없음', [waitRow({ from: '' })], 'learnWait.0.from'],
    ['줄 바꿈인데 앞 줄 틀', [waitRow({ after: 'x' })], 'learnWait.0.after'],
    ['줄 뺌인데 문장 있음', [waitRow({ kind: 'remove' })], 'learnWait.0.to'],
    ['줄 더함인데 틀 있음', [waitRow({ kind: 'add', after: '' })], 'learnWait.0.from'],
    ['301자 문장', [waitRow({ to: 'y'.repeat(301) })], 'learnWait.0.to'],
    ['줄바꿈 든 문장', [waitRow({ to: 'a\nb' })], 'learnWait.0.to'],
    ['없는 처음 본 날', [waitRow({ made: '2026-02-30' })], 'learnWait.0.made'],
    ['처음 본 날 모양', [waitRow({ made: '2026/11/29' })], 'learnWait.0.made'],
    ['조건 칸 빠짐', [waitRow({ when: { codes: ['LA358'], regions: [], chartWords: [], withCodes: [] } })], 'learnWait.0.when'],
    ['켠 조건 없음', [waitRow({ when: learnWhen({ codes: [], regions: [], line: true }) })], 'learnWait.0.when'],
    ['소문자 처방 코드', [waitRow({ when: learnWhen({ codes: ['la358'] }) })], 'learnWait.0.when.codes'],
    ['그 줄에서 본다가 거짓', [waitRow({ when: learnWhen({ line: false }) })], 'learnWait.0.when.line'],
  ])('AC-9403.5: 거절하는 값: %s', (_name, rows, path) => {
    const result = validatePhrases(withWait(rows))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.map((e) => e.path)).toContain(path)
  })

  it.each([
    ['차트 원문', { chart: 'LBP 3일 전부터' }],
    ['환자 이름', { patient: '홍길동' }],
    ['차트번호', { chartNo: '12345' }],
    ['내원번호', { visitKey: '2026-11-20|12345|1' }],
    ['진료 날짜', { date: '2026-11-20' }],
    ['메모 글', { memo: '◈MBB L4,5,6 Rt' }],
  ])('AC-9403.5: 후보 모양 밖의 칸(%s)이 있으면 거절한다', (_name, extra) => {
    const result = validatePhrases(withWait([waitRow(extra)]))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.map((e) => e.path)).toContain('learnWait.0')
  })

  it('AC-9403.5: 위험한 칸 이름을 거절한다', () => {
    const row: unknown = JSON.parse(JSON.stringify(waitRow()).replace('{"id"', '{"__proto__":{},"id"'))
    expect(validatePhrases(withWait([row])).ok).toBe(false)
  })

  it('AC-9403.5: learnWait가 있어도 원본 칸 검사 결과는 그대로다', () => {
    const value = withWait([waitRow()])
    value.TPL.main = '{없는말}'
    expect(validatePhrases(value)).toEqual({ ok: false, errors: [{ path: 'TPL.main', message: '지원하지 않는 항목 {없는말}입니다. 이 항목의 삽입 버튼을 사용해 주세요.' }] })
  })
})

describe('AC-9402.5 TPL.levelTight 검사·바뀐 것 보기 이름표', () => {
  it.each([
    ['켬', true],
    ['끔', false],
  ])('AC-9402.5: 받는 값: %s', (_name, on) => {
    const result = validatePhrases(withLevelTight(on))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.TPL.levelTight).toBe(on)
  })

  it.each([
    ['글자', 'true'],
    ['숫자', 1],
    ['null', null],
  ])('AC-9402.5: 거절하는 값: %s', (_name, on) => {
    expect(validatePhrases(withLevelTight(on))).toEqual({ ok: false, errors: [{ path: 'TPL.levelTight', message: '켜기·끄기 값을 확인해 주세요.' }] })
  })

  it('AC-9402.5: levelTight가 있어도 원본 칸 검사 결과는 그대로다', () => {
    const value = withLevelTight(true)
    value.TPL.main = '{없는말}'
    expect(validatePhrases(value)).toEqual({ ok: false, errors: [{ path: 'TPL.main', message: '지원하지 않는 항목 {없는말}입니다. 이 항목의 삽입 버튼을 사용해 주세요.' }] })
  })

  it('AC-9402.5: tsWords와 levelTight가 함께 있어도 둘 다 돌려준다', () => {
    const value = withLevelTight(true)
    ;(value.TPL as Record<string, unknown>).tsWords = 'TS, TSI'
    const result = validatePhrases(value)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.TPL.levelTight).toBe(true)
      expect(result.value.TPL.tsWords).toBe('TS, TSI')
    }
  })

  it("AC-9402.5: diffPhrases는 '레벨 글자 붙여 쓰기' 이름표로 보인다", () => {
    expect(diffPhrases(ourClinicPhrases(), withLevelTight(true))).toEqual([{ path: 'TPL.levelTight', label: '레벨 글자 붙여 쓰기', before: '(없음)', after: 'true' }])
  })
})

// ── claim-memo-tune TASK-8: 저절로 학습 칸(memoRules.autoLearn)·되돌림 까닭(off: 'reverted')·새 메시지 칸(specs/claim-memo-tune design.md 11-1·11-4절) ─────────────

describe('AC-9415.1 memoRules.autoLearn 검사', () => {
  it.each([
    ['켬', true],
    ['끔', false],
  ])('AC-9415.1: 받는 값: %s', (_name, on) => {
    const rules: MemoRules = { autoLearn: on }
    const result = validatePhrases(withRules(rules))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.memoRules).toEqual({ autoLearn: on })
  })

  it('AC-9415.1: 다른 메모 규칙과 함께 있어도 모두 돌려준다', () => {
    const rules: MemoRules = { iaSide: true, autoLearn: false, order: { KK090: 1 } }
    const result = validatePhrases(withRules(rules))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.memoRules).toEqual(rules)
  })

  it.each([
    ['글자', 'false'],
    ['숫자', 0],
    ['null', null],
    ['배열', [true]],
  ])("AC-9415.1: 참거짓이 아니면 그 칸에 '켜기·끄기 값을 확인해 주세요.'로 거절한다: %s", (_name, on) => {
    expect(validatePhrases(withRules({ autoLearn: on }))).toEqual({ ok: false, errors: [{ path: 'memoRules.autoLearn', message: '켜기·끄기 값을 확인해 주세요.' }] })
  })

  it('AC-9415.1: autoLearn이 있어도 원본 칸 검사 결과는 그대로다', () => {
    const value = withRules({ autoLearn: false })
    value.TPL.main = '{없는말}'
    expect(validatePhrases(value)).toEqual({ ok: false, errors: [{ path: 'TPL.main', message: '지원하지 않는 항목 {없는말}입니다. 이 항목의 삽입 버튼을 사용해 주세요.' }] })
  })
})

describe('AC-9415.2 diffPhrases의 저절로 학습 이름표', () => {
  it.each([
    ['칸 없음 → 끔', {}, { autoLearn: false }, '켬', '끔'],
    ['켬 → 끔', { autoLearn: true }, { autoLearn: false }, '켬', '끔'],
    ['끔 → 다시 켬', { autoLearn: false }, { autoLearn: true }, '끔', '켬'],
    ['끔 → 칸 없음', { autoLearn: false }, {}, '끔', '켬'],
  ])("AC-9415.2: '저절로 학습' 줄이 켬·끔으로 보인다: %s", (_name, before, after, shownBefore, shownAfter) => {
    expect(diffPhrases(withRules(before), withRules(after))).toEqual([{ path: 'memoRules.autoLearn', label: '저절로 학습', before: shownBefore, after: shownAfter }])
  })

  it('AC-9415.2: 메모 규칙이 없던 병원이 끄면 그 줄 하나만 나온다', () => {
    expect(diffPhrases(ourClinicPhrases(), withRules({ autoLearn: false }))).toEqual([{ path: 'memoRules.autoLearn', label: '저절로 학습', before: '켬', after: '끔' }])
  })

  it('AC-9415.2: 칸 없음과 켬(true)은 같아 줄이 없다', () => {
    expect(diffPhrases(ourClinicPhrases(), withRules({ autoLearn: true }))).toEqual([])
    expect(diffPhrases(withRules({ autoLearn: true }), withRules({}))).toEqual([])
  })
})

describe('AC-9416.6 학습 꺼진 까닭 reverted 검사', () => {
  const reverted: LearnRule['off'] = 'reverted'

  it.each([
    ['원래 글로 되돌려 꺼짐', [learnRow({ on: false, off: reverted })]],
    ['두 까닭이 함께', [learnRow({ on: false, off: 'edited' }), learnRow({ id: 'l0000000f', on: false, off: reverted, left: 0, used: '2026-11-29' })]],
  ])('AC-9416.6: 받는 값: %s', (_name, rows) => {
    const result = validatePhrases(withLearned(rows))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.learned).toEqual(rows)
  })

  it.each([
    ['쉼', 'resting'],
    ['대문자', 'Reverted'],
    ['빈 글', ''],
    ['null', null],
    ['배열', ['reverted']],
  ])("AC-9416.6: 'edited'·'reverted' 밖의 꺼진 까닭은 지금처럼 거절한다: %s", (_name, off) => {
    const result = validatePhrases(withLearned([learnRow({ on: false, off })]))
    expect(result).toEqual({ ok: false, errors: [{ path: 'learned.0.off', message: '꺼진 까닭을 확인해 주세요.' }] })
  })

  it('AC-9416.6: 후보에는 꺼진 까닭 칸이 없다(되돌림이어도 거절)', () => {
    const result = validatePhrases(withWait([waitRow({ off: reverted })]))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.map((e) => e.path)).toContain('learnWait.0')
  })
})

describe('AC-9414.4 저절로 학습 칸·되돌림 까닭이 없는 옛 병원 문구', () => {
  it('AC-9414.4: memoRules·꺼진 까닭이 옛 모양이면 지금처럼 지나고 autoLearn 칸을 더하지 않는다', () => {
    const value = withLearned([learnRow({ on: false, off: 'edited' })])
    value.memoRules = { iaSide: true }
    const result = validatePhrases(value)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.memoRules).toEqual({ iaSide: true })
    expect(result.value.learned).toEqual([learnRow({ on: false, off: 'edited' })])
  })

  it('AC-9414.4: 메모 규칙이 없는 우리 병원 기본값·기본 문구에 autoLearn 칸이 생기지 않는다', () => {
    for (const phrases of [ourClinicPhrases(), defaultPhrases()]) {
      const result = validatePhrases(phrases)
      expect(result.ok).toBe(true)
      if (result.ok) expect(Object.hasOwn(result.value.memoRules ?? {}, 'autoLearn')).toBe(false)
    }
  })
})

describe('AC-9415.1 AC-9416.6 Worker 메시지 새 칸(design.md 11-4, 있어도 되고 없어도 됨)', () => {
  it('AC-9415.1: learnRules는 autoLearn이 있어도 없어도 되는 모양이다', () => {
    const withFlag = { type: 'learnRules', learned: [], learnWait: [], autoLearn: false } satisfies PrecheckFromScreen
    const without = { type: 'learnRules', learned: [], learnWait: [] } satisfies PrecheckFromScreen
    expect(withFlag.autoLearn).toBe(false)
    expect(Object.hasOwn(without, 'autoLearn')).toBe(false)
  })

  it('AC-9416.6: learnAuto는 reverted·autoOff를, learnUsed는 dropWaits를 실을 수 있고 옛 모양도 그대로다', () => {
    const auto = { type: 'learnAuto', visitKey: 'v', style: [], personal: 0, reverted: ['l0a1b2c3d'], autoOff: true } satisfies LearnAutoMessage
    const oldAuto = { type: 'learnAuto', visitKey: 'v', style: [], personal: 0 } satisfies LearnAutoMessage
    const used = { type: 'learnUsed', ids: [], dropWaits: ['w0a1b2c3d'] } satisfies PrecheckToScreen
    const oldUsed = { type: 'learnUsed', ids: ['l0a1b2c3d'] } satisfies PrecheckToScreen
    expect(auto.reverted).toEqual(['l0a1b2c3d'])
    expect(auto.autoOff).toBe(true)
    expect(used.dropWaits).toEqual(['w0a1b2c3d'])
    for (const message of [oldAuto, oldUsed]) for (const key of ['reverted', 'autoOff', 'dropWaits']) expect(Object.hasOwn(message, key)).toBe(false)
  })
})

// ── claim-memo-tune TASK-16: 부위로 알아볼 차트 말(TPL.siteWords)·건초내주사 부위마다 한 줄(TPL.tsEach) 검사·바뀐 것 보기 이름표(specs/claim-memo-tune design.md 14-3) ─────────────

const withTpl = (patch: Record<string, unknown>) => {
  const value = ourClinicPhrases()
  Object.assign(value.TPL as Record<string, unknown>, patch)
  return value
}
const siteRow = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({ codes: ['KK062'], word: 'FNB', site: 'knee', ...patch })
const siteRows = (n: number) => Array.from({ length: n }, (_, i) => siteRow({ word: `W${i}` }))
const rejects = (siteWords: unknown, path: string, message: string) => expect(validatePhrases(withTpl({ siteWords }))).toEqual({ ok: false, errors: [{ path, message }] })
const FORM = '부위로 알아볼 차트 말 형식을 확인해 주세요.'
const WORD_LONG = '차트 말은 앞뒤 빈칸 없이 한 줄로 30자까지 적어 주세요.'
const TEXT_BAD = '메모에 쓸 글은 앞뒤 빈칸 없이 한 줄로 30자까지 적고 { }는 쓰지 마세요.'

describe('AC-9420.11 TPL.siteWords 검사', () => {
  it.each([
    ['줄 하나', [siteRow()]],
    ['코드 둘·글 있음', [siteRow(), siteRow({ codes: ['KK062', 'KK090'], word: 'SNB', text: '무릎' })]],
    ['소문자 코드', [siteRow({ codes: ['kk062'] })]],
    ['한글 말·글', [siteRow({ word: '오금', site: 'knee', text: 'knee SNB' })]],
    ['30자 말·글', [siteRow({ word: 'a'.repeat(30), text: 'b'.repeat(30) })]],
    ['같은 말·다른 코드', [siteRow(), siteRow({ codes: ['KK090'] })]],
    ['같은 코드·다른 말', [siteRow(), siteRow({ word: 'SNB' })]],
    ['빈 목록', []],
    ['100줄', siteRows(100)],
    ['열두 부위', ['shoulder', 'cervical', 'lumbar', 'knee', 'ankle', 'elbow', 'wrist', 'hand', 'hip', 'chest', 'foot', 'upper'].map((site, i) => siteRow({ site, word: `W${i}` }))],
  ])('AC-9420.11: 받는 값(돌려주는 값에 그대로): %s', (_name, siteWords) => {
    const result = validatePhrases(withTpl({ siteWords }))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.TPL.siteWords).toEqual(siteWords)
  })

  it('AC-9420.11: siteWords·tsEach가 없으면 지금처럼 지나고 칸을 더하지 않는다', () => {
    const result = validatePhrases(ourClinicPhrases())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(Object.hasOwn(result.value.TPL, 'siteWords')).toBe(false)
    expect(Object.hasOwn(result.value.TPL, 'tsEach')).toBe(false)
  })

  it.each([
    ['빈 목록', []],
    ['칸 없음', undefined],
    ['목록 아님', 'KK062'],
  ])('AC-9420.11: codes가 %s이면 TPL.siteWords.0.codes 처방코드를 적어 주세요', (_name, codes) => {
    const row = codes === undefined ? { word: 'FNB', site: 'knee' } : siteRow({ codes })
    rejects([row], 'TPL.siteWords.0.codes', '처방코드를 적어 주세요.')
  })

  it.each([
    ['뒤 빈칸', ['KK062 ']],
    ['앞 빈칸', [' KK062']],
    ['빈 코드', ['KK062', '']],
    ['숫자', [62]],
    ['모르는 글자', ['KK@62']],
    ['41자', ['K'.repeat(41)]],
  ])('AC-9420.11: codes가 %s이면 TPL.siteWords.0.codes 처방코드 형식을 확인해 주세요(한 번)', (_name, codes) => {
    rejects([siteRow({ codes })], 'TPL.siteWords.0.codes', '처방코드 형식을 확인해 주세요.')
  })

  it.each([
    ['빈 글', ''],
    ['칸 없음', undefined],
    ['숫자', 1],
  ])('AC-9420.11: word가 %s이면 TPL.siteWords.0.word 차트 말을 적어 주세요', (_name, word) => {
    const row = word === undefined ? { codes: ['KK062'], site: 'knee' } : siteRow({ word })
    rejects([row], 'TPL.siteWords.0.word', '차트 말을 적어 주세요.')
  })

  it.each([
    ['앞 빈칸', ' FNB'],
    ['뒤 빈칸', 'FNB '],
    ['31자', 'a'.repeat(31)],
    ['줄바꿈', 'F\nB'],
    ['탭', 'F\tB'],
    ['제어 글자', 'F\u0001B'],
  ])('AC-9420.11: word가 %s이면 TPL.siteWords.0.word 30자 글', (_name, word) => {
    rejects([siteRow({ word })], 'TPL.siteWords.0.word', WORD_LONG)
  })

  it.each([
    ['12 부위 밖', 'leg'],
    ['빈 값', ''],
    ['칸 없음', undefined],
    ['대문자', 'KNEE'],
  ])('AC-9420.11: site가 %s이면 TPL.siteWords.0.site 부위를 골라 주세요', (_name, site) => {
    const row = site === undefined ? { codes: ['KK062'], word: 'FNB' } : siteRow({ site })
    rejects([row], 'TPL.siteWords.0.site', '부위를 골라 주세요.')
  })

  it.each([
    ['{ } 든 글', '{부위} 무릎'],
    ['} 하나', '무릎}'],
    ['빈 글', ''],
    ['앞 빈칸', ' 무릎'],
    ['31자', 'a'.repeat(31)],
    ['줄바꿈', '무\n릎'],
    ['제어 글자', '무\u0001릎'],
    ['null', null],
  ])('AC-9420.11: text가 %s이면 TPL.siteWords.0.text 글', (_name, text) => {
    rejects([siteRow({ text })], 'TPL.siteWords.0.text', TEXT_BAD)
  })

  it("AC-9420.11: 같은 처방코드(대소문자 무시)에 같은 차트 말(대소문자 무시)이 앞 줄에 있으면 뒤 줄 .word를 거절한다('KK062 · FNB' 다음 'KK062, KK090 · fnb')", () => {
    rejects([siteRow(), siteRow({ codes: ['KK062', 'KK090'], word: 'fnb' })], 'TPL.siteWords.1.word', '같은 처방코드에 같은 차트 말이 이미 있어요: KK062 · fnb')
    rejects([siteRow({ codes: ['kk090'] }), siteRow({ codes: ['KK062', 'KK090'], site: 'ankle' })], 'TPL.siteWords.1.word', '같은 처방코드에 같은 차트 말이 이미 있어요: KK090 · FNB')
    rejects([siteRow(), siteRow({ word: 'SNB' }), siteRow({ word: 'Snb' })], 'TPL.siteWords.2.word', '같은 처방코드에 같은 차트 말이 이미 있어요: KK062 · Snb')
  })

  it('AC-9420.11: 101줄이면 TPL.siteWords 100줄 글이고 줄은 보지 않는다', () => {
    rejects([...siteRows(100), siteRow({ site: 'leg' })], 'TPL.siteWords', '부위로 알아볼 차트 말은 100줄까지 적어 주세요.')
  })

  it.each([
    ['글', 'FNB'],
    ['객체', { codes: ['KK062'] }],
    ['null', null],
    ['숫자', 1],
  ])('AC-9420.11: 목록이 아니면(%s) TPL.siteWords 형식 글', (_name, siteWords) => {
    rejects(siteWords, 'TPL.siteWords', FORM)
  })

  it.each([
    ['글', 'FNB'],
    ['null', null],
    ['목록', [siteRow()]],
    ['모르는 칸 side', siteRow({ side: 'Rt' })],
  ])('AC-9420.11: 줄이 객체가 아니거나 모르는 칸이 있으면(%s) TPL.siteWords.0 형식 글이고 그 줄은 더 보지 않는다', (_name, row) => {
    rejects([row], 'TPL.siteWords.0', FORM)
  })

  it('AC-9420.11: 한 줄에 틀린 칸이 여럿이면 칸마다 오류를 돌려준다', () => {
    expect(validatePhrases(withTpl({ siteWords: [siteRow(), { codes: [], word: '', site: 'leg', text: '' }] }))).toEqual({
      ok: false,
      errors: [
        { path: 'TPL.siteWords.1.codes', message: '처방코드를 적어 주세요.' },
        { path: 'TPL.siteWords.1.word', message: '차트 말을 적어 주세요.' },
        { path: 'TPL.siteWords.1.site', message: '부위를 골라 주세요.' },
        { path: 'TPL.siteWords.1.text', message: TEXT_BAD },
      ],
    })
  })
})

describe('AC-9420.11 TPL.tsEach 검사', () => {
  it.each([
    ['켬', true],
    ['끔', false],
  ])('AC-9420.11: 받는 값: %s', (_name, tsEach) => {
    const result = validatePhrases(withTpl({ tsEach }))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.TPL.tsEach).toBe(tsEach)
  })

  it.each([
    ['글자', 'true'],
    ['숫자', 1],
    ['null', null],
  ])('AC-9420.11: 거절하는 값: %s', (_name, tsEach) => {
    expect(validatePhrases(withTpl({ tsEach }))).toEqual({ ok: false, errors: [{ path: 'TPL.tsEach', message: '켜기·끄기 값을 확인해 주세요.' }] })
  })
})

describe('AC-9420.11 원본 칸 검사·다른 새 칸과 함께', () => {
  it('AC-9420.11: 맞는 siteWords·tsEach가 있어도 원본 칸 검사 결과는 그대로다', () => {
    const value = withTpl({ siteWords: [siteRow()], tsEach: true })
    value.TPL.main = '{없는말}'
    expect(validatePhrases(value)).toEqual({ ok: false, errors: [{ path: 'TPL.main', message: '지원하지 않는 항목 {없는말}입니다. 이 항목의 삽입 버튼을 사용해 주세요.' }] })
  })

  it('AC-9420.11: 틀린 siteWords·tsEach는 다른 원본 칸 오류와 함께 돌려준다', () => {
    const value = withTpl({ siteWords: [siteRow({ site: 'leg' })], tsEach: 'yes' })
    value.TPL.main = '{없는말}'
    expect(validatePhrases(value)).toEqual({
      ok: false,
      errors: [
        { path: 'TPL.main', message: '지원하지 않는 항목 {없는말}입니다. 이 항목의 삽입 버튼을 사용해 주세요.' },
        { path: 'TPL.siteWords.0.site', message: '부위를 골라 주세요.' },
        { path: 'TPL.tsEach', message: '켜기·끄기 값을 확인해 주세요.' },
      ],
    })
  })

  it('AC-9420.11: tsWords·levelTight·siteWords·tsEach가 함께 있어도 모두 돌려준다', () => {
    const rows = [siteRow({ text: '무릎' })]
    const result = validatePhrases(withTpl({ tsWords: 'TS, TSI', levelTight: true, siteWords: rows, tsEach: true }))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.TPL.tsWords).toBe('TS, TSI')
    expect(result.value.TPL.levelTight).toBe(true)
    expect(result.value.TPL.siteWords).toEqual(rows)
    expect(result.value.TPL.tsEach).toBe(true)
  })

  it("AC-9420.11: diffPhrases는 '부위로 알아볼 차트 말'·'건초내주사 부위마다 한 줄' 이름표로 보인다", () => {
    const rows = [siteRow()]
    expect(diffPhrases(ourClinicPhrases(), withTpl({ siteWords: rows }))).toEqual([{ path: 'TPL.siteWords', label: '부위로 알아볼 차트 말', before: '(없음)', after: JSON.stringify(rows) }])
    expect(diffPhrases(ourClinicPhrases(), withTpl({ tsEach: true }))).toEqual([{ path: 'TPL.tsEach', label: '건초내주사 부위마다 한 줄', before: '(없음)', after: 'true' }])
  })
})

describe('AC-10203.1·AC-10203.2 코드 칸의 느낌표(다른 의원 비트 처방 코드 !아클펜)', () => {
  const withBang = () => {
    const value = defaultPhrases()
    const [, item] = Object.entries(value.CODEMAP)[0]
    value.CODEMAP['!아클펜'] = { ...item }
    value.CODEMAP_DEL = ['!에페신SR75']
    value.TPL.sideByCode = { '!아클펜': 'omit' }
    return value
  }

  it('AC-10203.1: 처방코드별 문구 열쇠·지운 코드·코드별 좌우 칸에 !로 시작하는 코드를 받는다', () => {
    const result = validatePhrases(withBang())
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(Object.keys(result.value.CODEMAP)).toContain('!아클펜')
      expect(result.value.CODEMAP_DEL).toEqual(['!에페신SR75'])
      expect(result.value.TPL.sideByCode).toEqual({ '!아클펜': 'omit' })
    }
  })

  it('AC-10203.1: # 든 코드는 지금처럼 거절하고, 오류 글에 받는 기호(!)를 적는다', () => {
    const value = withBang()
    value.CODEMAP['LA#1'] = { ...value.CODEMAP['!아클펜'] }
    expect(validatePhrases(value)).toEqual({ ok: false, errors: [{ path: 'CODEMAP.LA#1', message: '코드는 문자·숫자·공백·!._+-*(),/ 40자 이내로 입력하고 앞뒤 공백과 대소문자만 다른 중복은 제외하세요.' }] })
  })

  it('AC-10203.2: 옛 코드별 좌우 설정(sideRuleVersion 1)의 !아클펜 열쇠를 옮긴다(던지지 않음), # 든 열쇠는 지금처럼 던진다', () => {
    const value = defaultPhrases()
    value.TPL.sideRuleVersion = 1
    value.TPL.sideByCode = { '!아클펜': 'omit', '!라베건': 'keep' }
    const migrated = migratePhrases(value) as { TPL: { sideByCode: Record<string, string> } }
    expect(migrated.TPL.sideByCode).toEqual({ '!아클펜': 'omit' })
    value.TPL.sideByCode = { 'LA#1': 'omit' }
    expect(() => migratePhrases(value)).toThrow('이전 코드별 좌우 설정을 확인해 주세요.')
  })
})
