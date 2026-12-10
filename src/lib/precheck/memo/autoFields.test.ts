import { describe, expect, it } from 'vitest'
import type { Change, OriginMark } from '@/types/memoAuto'
import { blockKey, autoLearnId, canon, fieldPath, fnv1a, lastTouch, learnPath, ownerOf, sameValue, setAt, siteWordPath, touchedCodes, valueAt, valueHash } from './autoFields'
import { neutralPhrases } from './phrases'
import type { LearnRule, Phrases } from './types'

// 칸 경로 · 칸 주인 · 해시 · 닿는 코드(specs/memo-auto design.md 2-1절). 시험 글 · 코드는 지어낸 값이다

const rule = (patch: Partial<LearnRule> = {}): LearnRule => ({
  id: 'l00000001',
  name: 'LA358 · 허리',
  kind: 'replace',
  from: '{좌우} {레벨} MBB 시행',
  to: 'MBB {레벨} {좌우}',
  after: '',
  when: { codes: ['LA358'], regions: [], chartWords: [], withCodes: [], doctors: [] },
  on: true,
  left: 0,
  made: '2026-11-01',
  ...patch,
})

const base = (): Phrases => {
  const p = neutralPhrases()
  p.TPL.byProc = { 'A/B~C': '{좌우} 특수 시행', MBB: '{좌우} {레벨} MBB 시행' }
  p.TPL.siteWords = [{ codes: ['kk090', 'KK091'], word: '무릎', site: 'knee' }]
  p.learned = [rule()]
  return p
}

describe('AC-10701.1 칸 경로 · 값 읽고 쓰기 · 견주기 · 해시', () => {
  it('AC-10701.1: 칸 경로는 JSON Pointer이고 열쇠 안 ~는 ~0, /는 ~1로 적는다', () => {
    expect(fieldPath('TPL', 'byProc', 'A/B~C')).toBe('/TPL/byProc/A~1B~0C')
    expect(valueAt(base(), '/TPL/byProc/A~1B~0C')).toBe('{좌우} 특수 시행')
    expect(valueAt(base(), '/CODEMAP/LA358/n')).toBe('MBB')
  })

  it('AC-10701.1: 학습 줄은 /learned/@번호, 차트 말 줄은 /TPL/siteWords/@{대문자 코드를 +로}|{낱말}로 한 줄을 가리킨다', () => {
    expect(learnPath('l00000001')).toBe('/learned/@l00000001')
    expect(valueAt(base(), '/learned/@l00000001')).toEqual(rule())
    expect(siteWordPath({ codes: ['kk090', 'KK091'], word: '무릎' })).toBe('/TPL/siteWords/@KK090+KK091|무릎')
    expect(valueAt(base(), '/TPL/siteWords/@KK090+KK091|무릎')).toEqual({ codes: ['kk090', 'KK091'], word: '무릎', site: 'knee' })
    expect(valueAt(base(), '/learned/@l00000001/to')).toBe('MBB {레벨} {좌우}')
  })

  it('AC-10701.1: 없는 칸을 읽으면 없음(undefined)이다', () => {
    expect(valueAt(base(), '/TPL/byProc/없음')).toBeUndefined()
    expect(valueAt(base(), '/learned/@l99999999')).toBeUndefined()
    expect(valueAt(base(), '/CODEMAP/ZZ999/memo')).toBeUndefined()
    expect(valueAt(base(), '/TPL/main/더')).toBeUndefined()
  })

  it('AC-10701.1: setAt은 받은 설정을 고치지 않고 새 값을 준다', () => {
    const before = base()
    const copy = JSON.parse(JSON.stringify(before))
    const next = setAt(before, '/TPL/byProc/MBB', 'MBB {레벨} {좌우}')
    expect(before).toEqual(copy)
    expect(valueAt(next, '/TPL/byProc/MBB')).toBe('MBB {레벨} {좌우}')
    expect(next).not.toBe(before)
  })

  it('AC-10701.1: 없음을 쓰면 그 칸을 지우고, 목록이면 그 줄을 뺀다', () => {
    const a = setAt(base(), '/TPL/byProc/MBB', undefined)
    expect(Object.hasOwn(a.TPL.byProc!, 'MBB')).toBe(false)
    const b = setAt(base(), '/learned/@l00000001', undefined)
    expect(b.learned).toEqual([])
    const c = setAt(base(), '/TPL/siteWords/@KK090+KK091|무릎', undefined)
    expect(c.TPL.siteWords).toEqual([])
  })

  it('AC-10701.1: 목록에 없는 줄을 쓰면 끝에 더하고, 있는 줄은 그 자리에서 바꾼다', () => {
    const added = setAt(base(), '/learned/@l00000002', rule({ id: 'l00000002', to: 'MBB {좌우}' }))
    expect(added.learned!.map((row) => row.id)).toEqual(['l00000001', 'l00000002'])
    const replaced = setAt(added, '/learned/@l00000001', rule({ to: '새 문장' }))
    expect(replaced.learned!.map((row) => row.to)).toEqual(['새 문장', 'MBB {좌우}'])
    const p = neutralPhrases()
    delete p.learned
    expect(setAt(p, '/learned/@l00000003', rule({ id: 'l00000003' })).learned).toEqual([rule({ id: 'l00000003' })])
  })

  it('AC-10701.1: CODEMAP 줄이 없는 코드의 칸은 쓰지 않는다(저절로 만들기는 CODEMAP 줄을 새로 만들지 않는다)', () => {
    const p = base()
    expect(setAt(p, '/CODEMAP/ZZ999/memo', '새 틀')).toEqual(p)
    expect(valueAt(setAt(p, '/CODEMAP/KK090/memo', '{좌우} IA'), '/CODEMAP/KK090/memo')).toBe('{좌우} IA')
  })

  it('AC-10701.1: canon은 열쇠를 정렬한 JSON이고 sameValue는 그것으로 견준다(DB가 열쇠 차례를 바꿔도 같은 값)', () => {
    expect(canon({ b: 1, a: { d: [2, { y: 1, x: 2 }], c: 'x' } })).toBe('{"a":{"c":"x","d":[2,{"x":2,"y":1}]},"b":1}')
    expect(sameValue({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 })).toBe(true)
    expect(sameValue({ a: 1, b: [1, 2] }, { a: 1, b: [2, 1] })).toBe(false)
    expect(sameValue(undefined, undefined)).toBe(true)
    expect(sameValue(undefined, null)).toBe(false)
    expect(sameValue('', undefined)).toBe(false)
  })

  it('AC-10701.1: valueHash는 canon 글의 FNV-1a 32비트 소문자 16진수 8자다', () => {
    expect(fnv1a('')).toBe('811c9dc5')
    expect(fnv1a('a')).toBe('e40c292c')
    expect(fnv1a('foobar')).toBe('bf9cf968')
    const value = { z: '좌우', a: [1, 2] }
    expect(valueHash(value)).toBe(fnv1a(canon(value)))
    expect(valueHash({ a: [1, 2], z: '좌우' })).toBe(valueHash(value))
    expect(valueHash('x')).toMatch(/^[0-9a-f]{8}$/)
  })

  it('AC-10701.1: 학습 줄은 셈 칸(used · miss · off · left)을 뺀 값으로 견주고 해시한다', () => {
    const path = '/learned/@l00000001'
    const ticked = rule({ used: '2026-12-01', miss: 1, left: 2, off: 'edited' })
    expect(sameValue(rule(), ticked, path)).toBe(true)
    expect(valueHash(rule(), path)).toBe(valueHash(ticked, path))
    expect(sameValue(rule(), rule({ to: '다른 문장' }), path)).toBe(false)
    // 학습 줄 경로가 아니면 셈 칸도 본다
    expect(sameValue(rule(), ticked)).toBe(false)
  })
})

describe('AC-10701.2 칸 주인', () => {
  it("AC-10701.2: origin이 hand이면 기본값과 같아도 'hand'다", () => {
    const p = neutralPhrases()
    expect(ownerOf(p, { '/TPL/main': { who: 'hand' } }, '/TPL/main')).toBe('hand')
  })

  it("AC-10701.2: 지금 값이 기본 문구의 그 칸과 같으면 'blank'(origin이 auto여도)", () => {
    const p = neutralPhrases()
    expect(ownerOf(p, {}, '/TPL/main')).toBe('blank')
    expect(ownerOf(p, {}, '/TPL/byProc/MBB')).toBe('blank')
    expect(ownerOf(p, { '/TPL/main': { who: 'auto', v: 'deadbeef' } }, '/TPL/main')).toBe('blank')
    expect(ownerOf(p, {}, '/learned/@l00000009')).toBe('blank')
  })

  it("AC-10701.2: 기본값과 다르고 origin이 auto이며 v가 지금 값의 해시이면 'auto', 해시가 다르면 'hand'", () => {
    const p = setAt(neutralPhrases(), '/TPL/byProc/MBB', 'MBB {레벨} {좌우}')
    const mark: OriginMark = { who: 'auto', v: valueHash('MBB {레벨} {좌우}') }
    expect(ownerOf(p, { '/TPL/byProc/MBB': mark }, '/TPL/byProc/MBB')).toBe('auto')
    expect(ownerOf(p, { '/TPL/byProc/MBB': { who: 'auto', v: valueHash('옛 값') } }, '/TPL/byProc/MBB')).toBe('hand')
  })

  it("AC-10701.2: origin이 빈 병원(이미 손본 병원)은 기본값과 다른 칸과 이미 있는 학습 줄이 모두 'hand'다", () => {
    const p = base()
    expect(ownerOf(p, {}, '/TPL/byProc/MBB')).toBe('hand')
    expect(ownerOf(p, {}, '/learned/@l00000001')).toBe('hand')
    expect(ownerOf(p, {}, '/TPL/siteWords/@KK090+KK091|무릎')).toBe('hand')
    expect(ownerOf(p, {}, '/TPL/iaEtc')).toBe('blank')
  })

  it("AC-10701.2: 학습 줄의 auto 표시는 셈 칸이 바뀌어도 'auto'로 남는다", () => {
    const p = base()
    const mark: OriginMark = { who: 'auto', v: valueHash(rule(), '/learned/@l00000001') }
    p.learned = [rule({ used: '2026-12-09', left: 1 })]
    expect(ownerOf(p, { '/learned/@l00000001': mark }, '/learned/@l00000001')).toBe('auto')
  })
})

describe('AC-10701.4 닿는 코드 · 마지막 바뀐 날', () => {
  const p = (): Phrases => {
    const value = base()
    value.CODEMAP.KK062 = { ...value.CODEMAP.KK062, templateKey: 'TS' }
    value.learned = [rule(), rule({ id: 'l00000002', when: { codes: [], regions: ['knee'], chartWords: [], withCodes: [], doctors: [] } })]
    return value
  }

  it('AC-10701.4: CODEMAP · procedureDrugs · sideByCode · procedureTypes 칸은 그 코드(대문자)에 닿는다', () => {
    expect(touchedCodes('/CODEMAP/kk090/memo', p())).toEqual(['KK090'])
    expect(touchedCodes('/CODEMAP/KK090/cartilageMemo', p())).toEqual(['KK090'])
    expect(touchedCodes('/procedureDrugs/la358/하이알', p())).toEqual(['LA358'])
    expect(touchedCodes('/TPL/sideByCode/la358', p())).toEqual(['LA358'])
    expect(touchedCodes('/TPL/procedureTypes/LA358', p())).toEqual(['LA358'])
  })

  it('AC-10701.4: byProc 열쇠는 CODEMAP에서 templateKey 또는 이름 n이 그 열쇠인 코드들, 없으면 모든 코드', () => {
    expect(touchedCodes('/TPL/byProc/MBB', p())).toEqual(['LA358'])
    expect(touchedCodes('/TPL/byProc/TS', p())).toEqual(['KK062'])
    expect(touchedCodes('/TPL/byProc/없는열쇠', p())).toBe('all')
  })

  it('AC-10701.4: 학습 줄은 when.codes(비면 모든 코드), 차트 말 줄은 그 줄 codes, 그 밖 칸은 모든 코드', () => {
    expect(touchedCodes('/learned/@l00000001', p())).toEqual(['LA358'])
    expect(touchedCodes('/learned/@l00000002', p())).toBe('all')
    expect(touchedCodes('/TPL/siteWords/@KK090+KK091|무릎', p())).toEqual(['KK090', 'KK091'])
    expect(touchedCodes('/TPL/main', p())).toBe('all')
    expect(touchedCodes('/TPL/iaEtc', p())).toBe('all')
    expect(touchedCodes('/TPL/sideStyle', p())).toBe('all')
  })

  const change = (at: string, paths: string[], patch: Partial<Change> = {}): Change => ({
    id: `c${at}${paths.join()}`,
    at,
    who: 'auto',
    kind: 'line',
    label: '처방 문구',
    what: '시험',
    before: '',
    after: '',
    edits: paths.map((path) => ({ path, before: 'a', after: 'b' })),
    ...patch,
  })

  it('AC-10701.4: lastTouch는 그 코드들 가운데 하나에라도 닿는 바뀜의 at과 undone 가운데 가장 늦은 날, 없으면 null', () => {
    const changes = [
      change('2026-11-20', ['/CODEMAP/KK090/memo']),
      change('2026-11-10', ['/TPL/byProc/MBB'], { undone: '2026-11-25' }),
      change('2026-11-28', ['/CODEMAP/KK062/memo']),
    ]
    expect(lastTouch(changes, ['kk090'], p())).toBe('2026-11-20')
    expect(lastTouch(changes, ['LA358'], p())).toBe('2026-11-25')
    expect(lastTouch(changes, ['KK090', 'KK062'], p())).toBe('2026-11-28')
    expect(lastTouch(changes, ['LA247'], p())).toBeNull()
    expect(lastTouch([], ['KK090'], p())).toBeNull()
  })

  it('AC-10701.4: 함께 쓰는 칸(/TPL/main 등)의 바뀜은 모든 코드에 닿고, 사람 바뀜(who hand)도 본다', () => {
    const changes = [change('2026-11-05', ['/TPL/main'], { who: 'hand', via: 'settings' }), change('2026-11-01', ['/CODEMAP/KK090/memo'])]
    expect(lastTouch(changes, ['LA247'], p())).toBe('2026-11-05')
    expect(lastTouch(changes, [], p())).toBe('2026-11-05')
  })

  it('AC-10701.4: 지워진 학습 줄의 바뀜은 그 고침 값의 when.codes로 닿는 코드를 본다', () => {
    const value = p()
    value.learned = []
    const gone = change('2026-11-12', [], { edits: [{ path: '/learned/@l00000007', after: rule({ id: 'l00000007', when: { codes: ['LA247'], regions: [], chartWords: [], withCodes: [], doctors: [] } }) }], undone: '2026-11-14' })
    expect(lastTouch([gone], ['LA247'], value)).toBe('2026-11-14')
    expect(lastTouch([gone], ['KK090'], value)).toBeNull()
  })
})

describe('AC-10703.3 막은 열쇠 · 저절로 만든 학습 번호(design.md 2-1절)', () => {
  it('AC-10703.3: 학습 줄은 학습 글 칸(kind · from · to · after · when)만의 valueHash에 머리 learn:, 번호 · 셈 칸이 달라도 같다', () => {
    const a = blockKey({ path: '/learned/@l00000001', after: rule() })
    const b = blockKey({ path: '/learned/@l0000abcd', after: rule({ id: 'l0000abcd', used: '2026-12-01', left: 3, on: false, made: '2026-12-02', name: '다른 이름' }) })
    expect(a).toMatch(/^learn:[0-9a-f]{8}$/)
    expect(b).toBe(a)
    expect(blockKey({ path: '/learned/@l00000001', after: rule({ to: '다른 문장' }) })).not.toBe(a)
  })

  it('AC-10703.3: 그 밖 칸은 {경로}#{valueHash(after)}다', () => {
    expect(blockKey({ path: '/TPL/byProc/MBB', before: 'x', after: 'MBB {레벨}' })).toBe(`/TPL/byProc/MBB#${valueHash('MBB {레벨}')}`)
    expect(blockKey({ path: '/TPL/byProc/MBB', before: 'x' })).toBe(`/TPL/byProc/MBB#${valueHash(undefined)}`)
  })

  it('autoLearnId: l + valueHash({kind, from, when}), 같은 번호의 다른 글 학습이 있으면 다시 해시한다', () => {
    const draft = { kind: rule().kind, from: rule().from, to: 'MBB {좌우}', after: '', when: rule().when }
    const id = autoLearnId(draft, [])
    expect(id).toMatch(/^l[0-9a-f]{8}$/)
    expect(autoLearnId(draft, [rule({ id, to: 'MBB {좌우}' })])).toBe(id)
    const again = autoLearnId(draft, [rule({ id, to: '다른 글' })])
    expect(again).toBe(`l${valueHash(`${id}+`)}`)
  })
})
