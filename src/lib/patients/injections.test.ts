import { describe, expect, it } from 'vitest'
import type { InjectionItem } from '@/types/patients'
import { CHART_WORDS_DEFAULT, checkInjections, INJECTION_DEFAULTS, injectionsPayload, newInjection, readInjections, rulesOf, wordsOf } from './injections'
import { RECALL_DEFAULTS } from './recall'

// 병원마다 정하는 정기 주사(specs/plan-count REQ-14901). 약 이름 · 코드는 지어낸 값이거나 처음 값이다

const conj = (over: Partial<InjectionItem> = {}): InjectionItem => ({
  id: 'inj-1',
  enabled: true,
  label: '콘쥬란',
  codes: [{ code: 'CJ10', name: '콘쥬란주' }],
  words: ['콘쥬란'],
  times: 5,
  gapDays: 7,
  months: 6,
  ...over,
})
const saved = (items: unknown) => ({ v: 1, items })

describe('AC-14901.1 처음 값', () => {
  it('AC-14901.1 저장한 줄이 없으면 연골주사 · 비타민D이고 규칙은 지금 쓰는 것과 똑같다', () => {
    const items = readInjections(null)!
    expect(items).toEqual(INJECTION_DEFAULTS)
    expect(items.map((item) => [item.label, item.codes, item.words, item.times, item.gapDays, item.months])).toEqual([
      ['연골주사', [{ code: 'A49', name: '아라간주' }], ['아라간', '아르간'], 3, 7, 6],
      ['비타민D', [{ code: 'A32', name: '비타민디주' }], ['비타민D', '비타민디'], 1, 7, 3],
    ])
    expect(rulesOf(items)).toEqual(RECALL_DEFAULTS)
  })
})

describe('AC-14901.2 저장된 값 읽기', () => {
  it('AC-14901.2 저장한 그대로 읽는다(빈 목록도)', () => {
    expect(readInjections(injectionsPayload([conj()]))).toEqual([conj()])
    expect(readInjections(saved([]))).toEqual([])
    expect(readInjections(JSON.parse(JSON.stringify(injectionsPayload(INJECTION_DEFAULTS))))).toEqual(INJECTION_DEFAULTS)
  })

  it.each([
    ['판 번호', { v: 2, items: [] }],
    ['줄이 아님', []],
    ['목록 없음', { v: 1 }],
    ['주사 11개', saved(Array.from({ length: 11 }, (_, i) => conj({ id: `inj-${i}`, label: `주사${i}`, codes: [{ code: `C${i}`, name: '' }] })))],
    ['겹친 id', saved([conj(), conj({ label: '다른 주사', codes: [{ code: 'X1', name: '' }] })])],
    ['id에 막대', saved([conj({ id: 'a|b' })])],
    ['이름 없음', saved([conj({ label: ' ' })])],
    ['긴 이름', saved([conj({ label: '가'.repeat(21) })])],
    ['코드 모양', saved([conj({ codes: [{ code: 'a 1', name: '' }] })])],
    ['코드 없음', saved([conj({ codes: [] })])],
    ['한 글자 낱말', saved([conj({ words: ['콘'] })])],
    ['낱말이 글자가 아님', saved([conj({ words: [3] as unknown as string[] })])],
    ['횟수 0', saved([conj({ times: 0 })])],
    ['간격 61', saved([conj({ gapDays: 61 })])],
    ['달 25', saved([conj({ months: 25 })])],
    ['반 달', saved([conj({ months: 1.5 })])],
    ['켜기 값', saved([conj({ enabled: 'yes' as unknown as boolean })])],
  ])('AC-14901.2 모양이 틀리면 기본값으로 바꾸지 않는다: %s', (_why, value) => {
    expect(readInjections(value)).toBeNull()
  })
})

describe('AC-14901.3 저장 앞의 검사', () => {
  it('AC-14901.3 맞으면 앞뒤 빈칸을 빼고 코드는 큰 글자로, 같은 코드 · 낱말은 하나로 만든다', () => {
    const checked = checkInjections([conj({ label: ' 콘쥬란 ', codes: [{ code: ' cj10 ', name: ' 콘쥬란주 ' }, { code: 'CJ10', name: '' }], words: [' 콘쥬란', '콘쥬란', 'Conjuran', 'conjuran'] })])
    expect(checked).toEqual({ ok: true, items: [conj({ words: ['콘쥬란', 'Conjuran'] })] })
  })

  it('AC-14901.3 빈 목록도 저장할 수 있다', () => {
    expect(checkInjections([])).toEqual({ ok: true, items: [] })
  })

  it.each<[string, InjectionItem[], { at: string; text: string }]>([
    ['이름 없음', [conj({ label: ' ' })], { at: 'inj-1', text: '주사 이름을 적어 주세요.' }],
    ['긴 이름', [conj({ label: '가'.repeat(21) })], { at: 'inj-1', text: '주사 이름은 20자까지예요.' }],
    ['이름 겹침', [conj(), conj({ id: 'inj-2', codes: [{ code: 'X1', name: '' }] })], { at: 'inj-2', text: '"콘쥬란" 이름이 둘이에요. 하나를 바꿔 주세요.' }],
    ['코드 없음', [conj({ codes: [] })], { at: 'inj-1', text: '"콘쥬란"에 비트 처방코드를 하나 넣어 주세요.' }],
    ['코드 모양', [conj({ codes: [{ code: '콘쥬란', name: '' }] })], { at: 'inj-1', text: '"콘쥬란"은 비트 처방코드가 아니에요. 영어와 숫자로 된 코드를 넣어 주세요.' }],
    ['코드 겹침', [conj(), conj({ id: 'inj-2', label: '다른 주사', codes: [{ code: 'cj10', name: '' }] })], { at: 'inj-2', text: 'CJ10 코드는 "콘쥬란"에 이미 있어요.' }],
    ['짧은 차트 이름', [conj({ words: ['콘'] })], { at: 'inj-1', text: '차트에 적는 이름은 두 글자부터 20자까지예요.' }],
    ['횟수', [conj({ times: 11 })], { at: 'inj-1', text: '맞는 횟수는 1번부터 10번까지예요.' }],
    ['횟수 빈칸', [conj({ times: Number.NaN })], { at: 'inj-1', text: '맞는 횟수는 1번부터 10번까지예요.' }],
    ['간격', [conj({ gapDays: 0 })], { at: 'inj-1', text: '간격은 1일부터 60일까지예요.' }],
    ['달', [conj({ months: 0 })], { at: 'inj-1', text: '다시 맞는 때는 1달부터 24달까지예요.' }],
    ['주사 수', Array.from({ length: 11 }, (_, i) => conj({ id: `inj-${i}`, label: `주사${i}`, codes: [{ code: `C${i}`, name: '' }] })), { at: 'inj-10', text: '주사는 10개까지 정할 수 있어요.' }],
  ])('AC-14901.3 %s', (_why, items, wrong) => {
    expect(checkInjections(items)).toEqual({ ok: false, ...wrong })
  })

  it('AC-14901.3 한 번 맞는 주사는 간격을 보지 않는다(화면에 칸이 없다)', () => {
    expect(checkInjections([conj({ times: 1, gapDays: 0 })])).toEqual({ ok: true, items: [conj({ times: 1, gapDays: 7 })] })
  })

  it('AC-14901.3 새로 더한 주사는 빈칸이고 번호가 겹치지 않는다', () => {
    const items = [conj(), conj({ id: 'inj-3' })]
    expect(newInjection(items)).toEqual({ id: 'inj-4', enabled: true, label: '', codes: [], words: [], times: 1, gapDays: 7, months: 3 })
    expect(newInjection([]).id).toBe('inj-1')
  })
})

describe('AC-14901.4 명단 규칙', () => {
  it('AC-14901.4 여러 번 맞으면 마지막 회차부터, 한 번이면 맞을 때마다다. 끈 것도 코드는 모은다', () => {
    expect(rulesOf([conj(), conj({ id: 'inj-2', label: '영양주사', codes: [{ code: 'N1', name: '' }, { code: 'N2', name: '' }], times: 1, months: 2, enabled: false })])).toEqual([
      { id: 'inj-1', enabled: true, label: '콘쥬란', codes: ['CJ10'], round: '5차', months: 6 },
      { id: 'inj-2', enabled: false, label: '영양주사', codes: ['N1', 'N2'], round: '', months: 2 },
    ])
  })
})

describe('AC-14902.2 AC-14902.3 차트 낱말', () => {
  const inject = (items: InjectionItem[], line: string) => wordsOf(items).inject?.test(line) ?? false

  it.each([
    ['2주뒤 콘쥬란', true],
    ['콘 쥬란 2차', true],
    ['콘쥬란 검사', false],
    ['콘쥬란 수치 확인', false],
    ['콘쥬란 검사 후 콘쥬란', true],
    ['무릎 통증', false],
  ])('AC-14902.2 %s → %s', (line, want) => {
    expect(inject([conj()], line)).toBe(want)
  })

  it('AC-14902.2 영어 낱말은 다른 영어에 붙으면 아니고, 특수 글자는 글자 그대로다', () => {
    expect(inject([conj({ words: ['HA'] })], '2주뒤 ha inj')).toBe(true)
    expect(inject([conj({ words: ['HA'] })], 'HAV 2주뒤')).toBe(false)
    expect(inject([conj({ words: ['비타민D'] })], '비타민D3 2주뒤')).toBe(true)
    expect(inject([conj({ words: ['a.b'] })], 'axb')).toBe(false)
  })

  it('AC-14902.3 회차는 2번 넘게 맞는 켠 주사만이고, 낱말이 없거나 끈 주사는 쓰지 않는다', () => {
    const words = wordsOf([conj(), conj({ id: 'inj-2', times: 1, words: ['비타민D'] }), conj({ id: 'inj-3', words: ['꺼짐'], enabled: false }), conj({ id: 'inj-4', words: [] })])
    expect(words.rounds.map(({ times, gapDays }) => [times, gapDays])).toEqual([[5, 7]])
    expect(words.inject!.test('비타민D 주세요')).toBe(true)
    expect(words.inject!.test('꺼짐')).toBe(false)
    expect(wordsOf([])).toEqual({ inject: null, names: [], rounds: [] })
  })

  it('AC-14902.1 정한 것이 없을 때의 낱말은 아라간 3번 7일마다뿐이다', () => {
    expect(CHART_WORDS_DEFAULT.inject).toBeNull()
    expect(CHART_WORDS_DEFAULT.rounds).toEqual([{ re: /아라간|아르간|artrogen/i, times: 3, gapDays: 7 }])
  })
})
