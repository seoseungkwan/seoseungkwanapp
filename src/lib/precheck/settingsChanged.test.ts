import { describe, expect, it } from 'vitest'
import type { RuleUpdate } from '@/types/precheck'
import { learningChanged, settingsChanged, type SettingsBundle } from './settingsChanged'

// 점검에 쓴 설정 묶음과 다시 읽은 묶음 견주기 (precheck REQ-012 AC-012.7, design.md 6-5). 청구 화면(TASK-13)의 "설정이 바뀌었어요" 띠가 쓴다.
// 규칙과 문자 문구 줄은 집합으로 본다(순서만 다르면 같다). 상병 연결표는 순서까지 본다(추천 상병이 앞줄부터 고른다).
// 병원 문구는 칸 이름 순서만 보지 않고, 안의 배열은 순서까지 본다(줄 순서 설정 계획, docs/precheck/clinic-memo-plan.md)
// 병원 문구 자료는 원본 claim_hospital_settings.js validate를 통과하는 모양이다

const bundle = (): SettingsBundle => ({
  rules: { schema: 1, off: ['LA-01', 'LA-02'], on: ['MM-01', 'PT-02'], grade: [['LA-01', '알림'], ['PT-02', '참고']] },
  phrases: {
    TPL: {
      main: '{부위} {시술} 시행함',
      splitEach: true,
      reasonPriority: 'twoSite',
      fixedPhrases: [
        { token: '가이드말', text: 'C-arm guide 하에', on: true },
        { token: '끝맺음말', text: '시행함', on: true },
      ],
    },
    CODEMAP: { MM410: { n: '수압팽창술', k: 'proc', rg: 'shoulder' } },
    CODEMAP_DEL: ['HA280', 'MM152'],
  },
  dxLinks: [
    ['MM410', 'M751', '회전근개', 0, 's'],
    ['HA280', 'M170', '무릎관절증', 1, 't'],
  ],
  templates: [
    { kind: 'injection', name: '주사 안내', body: '안녕하세요', sort_order: 0 },
    { kind: 'followup', name: 'F/U 안내', body: '좀 어떠세요', sort_order: 1 },
  ],
})

describe('AC-012.7 settingsChanged', () => {
  it('AC-012.7: 같은 내용이면 false', () => {
    expect(settingsChanged(bundle(), bundle())).toBe(false)
  })

  it('AC-012.7: 비어 있는 묶음끼리도 false(병원 문구 null)', () => {
    const empty: SettingsBundle = { rules: { schema: 1, off: [], on: [], grade: [] }, phrases: null, dxLinks: [], templates: [] }
    expect(settingsChanged(empty, { ...empty, rules: { schema: 1, off: [], on: [], grade: [] } })).toBe(false)
  })

  it.each<[string, (b: SettingsBundle) => void]>([
    ['끈 규칙', (b) => b.rules.off.reverse()],
    ['켠 규칙', (b) => b.rules.on.reverse()],
    ['등급', (b) => b.rules.grade.reverse()],
    ['문자 문구 줄', (b) => b.templates.reverse()],
  ])('AC-012.7: 순서만 다른 것은 같다: %s', (_name, change) => {
    const b = bundle()
    change(b)
    expect(settingsChanged(bundle(), b)).toBe(false)
  })

  it('AC-012.7: 병원 문구의 칸 이름 순서만 다른 것은 같다(깊은 칸까지)', () => {
    const b = bundle()
    b.phrases = {
      CODEMAP_DEL: ['HA280', 'MM152'],
      CODEMAP: { MM410: { rg: 'shoulder', k: 'proc', n: '수압팽창술' } },
      TPL: {
        fixedPhrases: [
          { on: true, text: 'C-arm guide 하에', token: '가이드말' },
          { on: true, text: '시행함', token: '끝맺음말' },
        ],
        reasonPriority: 'twoSite',
        splitEach: true,
        main: '{부위} {시술} 시행함',
      },
    }
    expect(settingsChanged(bundle(), b)).toBe(false)
  })

  it.each<[string, (b: SettingsBundle) => void]>([
    ['규칙을 하나 더 끔', (b) => b.rules.off.push('LA-03')],
    ['규칙을 다시 켬', (b) => b.rules.off.pop()],
    ['켠 규칙이 늘어남', (b) => b.rules.on.push('LA-03')],
    ['등급을 바꿈', (b) => (b.rules.grade[0] = ['LA-01', '참고'])],
    ['등급 고른 것을 지움', (b) => b.rules.grade.pop()],
    ['병원 문구 값을 바꿈', (b) => (b.phrases = { ...(b.phrases as object), CODEMAP_DEL: ['MM410'] })],
    ['병원 문구가 없어짐', (b) => (b.phrases = null)],
    ['병원 문구 안 배열의 순서가 바뀜', (b) => (b.phrases = { ...(b.phrases as object), CODEMAP_DEL: ['MM152', 'HA280'] })],
    ['상병 연결표 순서만 바뀜(추천 상병이 앞줄부터 고른다)', (b) => b.dxLinks.reverse()],
    ['상병 연결표 줄이 늘어남', (b) => b.dxLinks.push(['MM410', 'M752', '충돌증후군', 0, 's'])],
    ['상병 연결표 값을 바꿈', (b) => (b.dxLinks[0] = ['MM410', 'M751', '회전근개', 1, 's'])],
    ['문자 문구 내용을 바꿈', (b) => (b.templates[0] = { ...b.templates[0]!, body: '다른 말' })],
    ['문자 문구 이름을 바꿈', (b) => (b.templates[0] = { ...b.templates[0]!, name: '다른 이름' })],
    ['문자 문구 종류를 바꿈', (b) => (b.templates[0] = { ...b.templates[0]!, kind: 'followup' })],
    ['문자 문구 순서 값을 바꿈', (b) => (b.templates[0] = { ...b.templates[0]!, sort_order: 5 })],
    ['문자 문구를 지움', (b) => b.templates.pop()],
  ])('AC-012.7: 하나라도 다르면 true: %s', (_name, change) => {
    const b = bundle()
    change(b)
    expect(settingsChanged(bundle(), b)).toBe(true)
    expect(settingsChanged(b, bundle())).toBe(true)
  })

  it('AC-012.7: 받은 묶음을 고치지 않는다', () => {
    const a = bundle()
    const b = bundle()
    b.rules.off.reverse()
    const copy = structuredClone({ a, b })
    settingsChanged(a, b)
    expect({ a, b }).toEqual(copy)
  })
})

// 고시로 바뀐 규칙 판(specs/rule-auto REQ-7804 AC-7804.4, design 6절). 판은 (changeId, from)으로만 견준다: 되돌리기·다시 적용·새 판이 이 모음을 바꾼다.
// 칸이 없는 묶음(옛 사본·판을 읽기 전)은 빈 목록으로 본다
describe('AC-7804.4 settingsChanged — 바뀐 규칙 판', () => {
  const update = (changeId: string, from: string, patch: Partial<RuleUpdate> = {}): RuleUpdate => ({
    changeId,
    ruleId: 'IJ-13',
    from,
    baseVersion: '2026-10-19',
    rule: { id: 'IJ-13', title: '가짜 판', effective_from: from },
    ...patch,
  })
  const withUpdates = (list?: RuleUpdate[]): SettingsBundle => (list === undefined ? bundle() : { ...bundle(), ruleUpdates: list })
  const both = (a: SettingsBundle, b: SettingsBundle) => [settingsChanged(a, b), settingsChanged(b, a)]

  it('AC-7804.4: (changeId, from) 모음이 같으면 차례만 달라도 false', () => {
    const list = [update('c1', '2026-12-01'), update('c2', '2026-11-15'), update('c3', '2027-01-01')]
    expect(both(withUpdates(list), withUpdates([...list].reverse()))).toEqual([false, false])
    expect(both(withUpdates(list), withUpdates(structuredClone(list)))).toEqual([false, false])
  })

  it('AC-7804.4: 한쪽에 칸이 없으면 빈 목록으로 본다', () => {
    expect(both(withUpdates(), withUpdates([]))).toEqual([false, false])
    expect(both(withUpdates(), withUpdates())).toEqual([false, false])
    expect(both(withUpdates(), withUpdates([update('c1', '2026-12-01')]))).toEqual([true, true])
  })

  it.each<[string, RuleUpdate[]]>([
    ['판이 하나 빠짐(되돌리기)', [update('c1', '2026-12-01')]],
    ['판이 하나 더 있음(다시 적용·새 판)', [update('c1', '2026-12-01'), update('c2', '2026-11-15'), update('c3', '2027-01-01')]],
    ['같은 changeId의 날짜가 다름', [update('c1', '2026-12-02'), update('c2', '2026-11-15')]],
    ['같은 날짜의 changeId가 다름', [update('c1', '2026-12-01'), update('c9', '2026-11-15')]],
  ])('AC-7804.4: (changeId, from) 모음이 다르면 true: %s', (_name, list) => {
    const used = withUpdates([update('c1', '2026-12-01'), update('c2', '2026-11-15')])
    expect(both(used, withUpdates(list))).toEqual([true, true])
  })

  it('AC-7804.4: changeId·from 밖의 칸(규칙 번호·규칙표 판·규칙 내용)은 견주지 않는다', () => {
    const used = withUpdates([update('c1', '2026-12-01')])
    const other = withUpdates([update('c1', '2026-12-01', { ruleId: 'LA-18', baseVersion: '2026-11-01', rule: { title: '다른 글' } })])
    expect(both(used, other)).toEqual([false, false])
  })

  it('AC-7804.4: 그 밖 비교는 그대로다(판이 같아도 다른 칸이 다르면 true)', () => {
    const list = [update('c1', '2026-12-01')]
    const a = withUpdates(list)
    const b = withUpdates(structuredClone(list))
    b.rules.off.push('LA-03')
    expect(both(a, b)).toEqual([true, true])
    const c = withUpdates([...list].reverse())
    c.rules.off.reverse()
    expect(both(a, c)).toEqual([false, false])
  })

  it('AC-7804.4: 받은 묶음의 판 목록을 고치지 않는다(정렬은 사본으로)', () => {
    const a = withUpdates([update('c2', '2026-12-01'), update('c1', '2026-11-15')])
    const b = withUpdates([update('c1', '2026-11-15'), update('c2', '2026-12-01')])
    const copy = structuredClone({ a, b })
    settingsChanged(a, b)
    expect({ a, b }).toEqual(copy)
  })
})

// 청구 메모 학습(specs/claim-learn AC-9302.7, design.md 6절): 학습의 남은 확인(learned[].left)과 처음 학습 종류(learnKinds)는 견주지 않는다.
// 확인 수가 줄거나 처음 학습 종류가 늘 때마다 '설정 바뀜' 띠가 뜨지 않게. 학습 문장·조건·켜짐이 바뀌면 지금처럼 띠가 뜬다
describe('AC-9302.7 settingsChanged — 학습', () => {
  const learned = (patch: Record<string, unknown> = {}) => ({
    id: 'l0a1b2c3d',
    name: 'LA358 · 허리',
    kind: 'replace',
    from: '{좌우} {레벨} MBB',
    to: '{좌우} {레벨} MBB 시행함',
    after: '',
    when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] },
    on: true,
    left: 3,
    made: '2026-11-28',
    ...patch,
  })
  const withLearn = (rows: unknown[], kinds?: string[]): SettingsBundle => {
    const b = bundle()
    b.phrases = { ...(b.phrases as object), learned: rows, ...(kinds === undefined ? {} : { learnKinds: kinds }) }
    return b
  }
  const both = (a: SettingsBundle, b: SettingsBundle) => [settingsChanged(a, b), settingsChanged(b, a)]

  it('AC-9302.7: 남은 확인만 다르면 false', () => {
    expect(both(withLearn([learned({ left: 3 })]), withLearn([learned({ left: 2 })]))).toEqual([false, false])
    expect(both(withLearn([learned({ left: 1 }), learned({ id: 'l00000002', left: 3 })]), withLearn([learned({ left: 0 }), learned({ id: 'l00000002', left: 2 })]))).toEqual([false, false])
  })

  it('AC-9302.7: 처음 학습 종류만 다르거나 칸이 없으면 false', () => {
    expect(both(withLearn([learned()], ['LA358|lumbar']), withLearn([learned()], ['LA358|lumbar', 'KK062|wrist']))).toEqual([false, false])
    expect(both(withLearn([learned()]), withLearn([learned()], ['LA358|lumbar']))).toEqual([false, false])
  })

  // claim-memo-tune AC-9409.1이 바꾼 기대(claim-learn AC-9302.7 몫): 학습 문장·조건·켜짐이 바뀌거나 학습이 늘고 빠져도 '설정 바뀜' 띠를 띄우지 않는다
  it.each<[string, Record<string, unknown>]>([
    ['학습 문장', { to: '{좌우} {레벨} MBB 시행' }],
    ['줄 틀', { from: '{좌우} MBB' }],
    ['조건', { when: { codes: ['LA358'], regions: [], chartWords: ['C-arm'], withCodes: [], doctors: [] } }],
    ['켜짐', { on: false }],
    ['이름', { name: '허리 MBB' }],
  ])('AC-9409.1: 학습의 %s이(가) 바뀌어도 false(학습만 바뀐 것)', (_name, patch) => {
    expect(both(withLearn([learned()]), withLearn([learned(patch)]))).toEqual([false, false])
  })

  it('AC-9409.1: 학습이 늘거나 빠져도 false(학습만 바뀐 것)', () => {
    expect(both(withLearn([learned()]), withLearn([learned(), learned({ id: 'l00000002' })]))).toEqual([false, false])
    expect(both(withLearn([learned()]), withLearn([]))).toEqual([false, false])
  })

  it('AC-9302.7: 받은 묶음을 고치지 않는다', () => {
    const a = withLearn([learned({ left: 3 })], ['LA358|lumbar'])
    const b = withLearn([learned({ left: 1 })])
    const copy = structuredClone({ a, b })
    settingsChanged(a, b)
    expect({ a, b }).toEqual(copy)
  })
})

// 학습만 바뀐 것(specs/claim-memo-tune REQ-9409, design.md 5-4): 학습·후보·처음 학습 종류(learned·learnWait·learnKinds)는 settingsChanged가 통째로 보지 않고
// learningChanged가 따로 견준다. 청구 화면은 settingsChanged 거짓·learningChanged 참이면 띠 없이 Worker에 새 학습 목록을 넘긴다
describe('AC-9409.1·AC-9409.2 학습만 바뀐 것', () => {
  const learned = (patch: Record<string, unknown> = {}) => ({
    id: 'l0a1b2c3d',
    name: 'LA358 · 허리',
    kind: 'replace',
    from: 'MBB {레벨} {좌우}',
    to: 'MBB {레벨} {좌우} 시행함',
    after: '',
    when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [], line: true },
    on: true,
    left: 3,
    made: '2026-11-28',
    ...patch,
  })
  const wait = (patch: Record<string, unknown> = {}) => {
    const { name, kind, from, to, after, when } = learned()
    return { id: 'w0a1b2c3d', name, kind, from, to, after, when, made: '2026-11-29', ...patch }
  }
  const withLearning = (learning: { learned?: unknown[]; learnWait?: unknown[]; learnKinds?: string[] }): SettingsBundle => {
    const b = bundle()
    b.phrases = { ...(b.phrases as object), ...learning }
    return b
  }
  const both = (fn: (a: SettingsBundle, b: SettingsBundle) => boolean, a: SettingsBundle, b: SettingsBundle) => [fn(a, b), fn(b, a)]

  it.each<[string, { learned?: unknown[]; learnWait?: unknown[]; learnKinds?: string[] }]>([
    ['학습 문장', { learned: [learned({ to: 'MBB {레벨} 시행' })] }],
    ['학습 조건', { learned: [learned({ when: { codes: ['LA358'], regions: [], chartWords: [], withCodes: [], doctors: [] } })] }],
    ['학습 켜짐·꺼진 까닭', { learned: [learned({ on: false, off: 'edited' })] }],
    ['남은 확인·마지막 쓴 날·잇달아 고침', { learned: [learned({ left: 1, used: '2026-11-29', miss: 1 })] }],
    ['학습이 늘어남', { learned: [learned(), learned({ id: 'l00000002', from: 'SNB' })] }],
    ['후보가 생김', { learned: [learned()], learnWait: [wait()] }],
    ['처음 학습 종류', { learned: [learned()], learnKinds: ['LA358|lumbar'] }],
  ])('AC-9409.1: %s만 바뀌면 settingsChanged는 false, learningChanged는 true', (_name, learning) => {
    const used = withLearning({ learned: [learned()] })
    const fresh = withLearning(learning)
    expect(both(settingsChanged, used, fresh)).toEqual([false, false])
    expect(both(learningChanged, used, fresh)).toEqual([true, true])
  })

  it('AC-9409.1: 학습·후보·처음 학습 종류가 같으면(칸 이름 차례만 다르거나 없는 칸과 빈 목록) learningChanged는 false', () => {
    const a = withLearning({ learned: [learned()], learnWait: [wait()] })
    const reordered = withLearning({ learnWait: [Object.fromEntries(Object.entries(wait()).reverse())], learned: [Object.fromEntries(Object.entries(learned()).reverse())] })
    expect(both(learningChanged, a, reordered)).toEqual([false, false])
    expect(both(learningChanged, bundle(), withLearning({ learned: [], learnWait: [], learnKinds: [] }))).toEqual([false, false])
    expect(learningChanged(bundle(), bundle())).toBe(false)
  })

  it('AC-9409.1: 다른 칸만 바뀌면 learningChanged는 false다(그것은 settingsChanged가 본다)', () => {
    const a = withLearning({ learned: [learned()] })
    const b = withLearning({ learned: [learned()] })
    b.phrases = { ...(b.phrases as object), CODEMAP_DEL: ['MM410'] }
    expect(both(learningChanged, a, b)).toEqual([false, false])
    expect(both(settingsChanged, a, b)).toEqual([true, true])
  })

  it.each<[string, (b: SettingsBundle) => void]>([
    ['병원 문구', (b) => (b.phrases = { ...(b.phrases as object), TPL: { main: '다른 문구' } })],
    ['시술별 약', (b) => (b.phrases = { ...(b.phrases as object), procedureDrugs: { KK090: { dexa: { use: 'exclude' } } } })],
    ['규칙', (b) => b.rules.off.push('LA-03')],
    ['상병 연결표', (b) => b.dxLinks.pop()],
  ])('AC-9409.2: 학습과 함께 %s도 바뀌면 지금처럼 settingsChanged는 true', (_name, change) => {
    const used = withLearning({ learned: [learned()] })
    const fresh = withLearning({ learned: [learned({ to: 'MBB {레벨} 시행' })], learnWait: [wait()] })
    change(fresh)
    expect(both(settingsChanged, used, fresh)).toEqual([true, true])
  })

  it('AC-9409.1: 병원 문구가 없으면 학습도 빈 목록으로 본다. 받은 묶음을 고치지 않는다', () => {
    const empty: SettingsBundle = { ...bundle(), phrases: null }
    expect(learningChanged(empty, bundle())).toBe(false)
    expect(both(learningChanged, empty, withLearning({ learned: [learned()] }))).toEqual([true, true])
    const a = withLearning({ learned: [learned()], learnWait: [wait()], learnKinds: ['LA358|lumbar'] })
    const b = withLearning({ learned: [learned({ left: 1 })] })
    const copy = structuredClone({ a, b })
    learningChanged(a, b)
    settingsChanged(a, b)
    expect({ a, b }).toEqual(copy)
  })
})

// 저절로 학습 켜기·끄기(specs/claim-memo-tune REQ-9415 AC-9415.3, design.md 11-5): memoRules.autoLearn은 학습 쪽 칸이다.
// settingsChanged는 보지 않고(뺀 뒤 memoRules가 비면 memoRules가 없는 것과 같다) learningChanged가 켬·끔(칸 없음 = true)으로 견준다
describe('AC-9415.3 저절로 학습 켜기·끄기만 바뀐 것', () => {
  const withRules = (memoRules?: Record<string, unknown>): SettingsBundle => {
    const b = bundle()
    b.phrases = { ...(b.phrases as object), ...(memoRules === undefined ? {} : { memoRules }) }
    return b
  }
  const both = (fn: (a: SettingsBundle, b: SettingsBundle) => boolean, a: SettingsBundle, b: SettingsBundle) => [fn(a, b), fn(b, a)]

  it.each<[string, Record<string, unknown> | undefined, Record<string, unknown>]>([
    ['칸 없음(memoRules 없음) → 끔', undefined, { autoLearn: false }],
    ['켬 → 끔', { autoLearn: true }, { autoLearn: false }],
    ['다른 칸과 함께 칸 없음 → 끔', { iaSide: true, order: { LA358: 2 } }, { iaSide: true, order: { LA358: 2 }, autoLearn: false }],
  ])('AC-9415.3: %s만 바뀌면 settingsChanged는 false(띠 없음), learningChanged는 true', (_name, used, fresh) => {
    expect(both(settingsChanged, withRules(used), withRules(fresh))).toEqual([false, false])
    expect(both(learningChanged, withRules(used), withRules(fresh))).toEqual([true, true])
  })

  it.each<[string, Record<string, unknown> | undefined, Record<string, unknown> | undefined]>([
    ['memoRules 없음 ↔ 켬', undefined, { autoLearn: true }],
    ['칸 없음 ↔ 켬(다른 칸 그대로)', { iaSide: true }, { iaSide: true, autoLearn: true }],
    ['끔 ↔ 끔', { autoLearn: false }, { autoLearn: false }],
  ])('AC-9415.3: 칸 없음과 true는 같은 것으로 본다: %s면 둘 다 false', (_name, a, b) => {
    expect(both(settingsChanged, withRules(a), withRules(b))).toEqual([false, false])
    expect(both(learningChanged, withRules(a), withRules(b))).toEqual([false, false])
    expect(both(learningChanged, { ...bundle(), phrases: null }, withRules({ autoLearn: true }))).toEqual([false, false])
  })

  it.each<[string, Record<string, unknown> | undefined, Record<string, unknown> | undefined]>([
    ['끔과 함께 다른 칸이 생김', { autoLearn: false }, { autoLearn: false, iaSide: true }],
    ['다른 칸 값이 바뀜(켬·끔도 바뀜)', { iaSide: true }, { iaSide: false, autoLearn: false }],
    ['다른 칸이 사라짐', { iaSide: true, autoLearn: false }, { autoLearn: false }],
  ])('AC-9415.3: memoRules의 다른 칸이 바뀌면 지금처럼 settingsChanged는 true: %s', (_name, a, b) => {
    expect(both(settingsChanged, withRules(a), withRules(b))).toEqual([true, true])
  })

  it('AC-9415.3: 받은 묶음(memoRules)을 고치지 않는다', () => {
    const a = withRules({ autoLearn: false, iaSide: true })
    const b = withRules({ autoLearn: false })
    const copy = structuredClone({ a, b })
    settingsChanged(a, b)
    learningChanged(a, b)
    expect({ a, b }).toEqual(copy)
  })
})
