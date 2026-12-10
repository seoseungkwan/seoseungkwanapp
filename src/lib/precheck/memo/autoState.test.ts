import { describe, expect, it } from 'vitest'
import { AUTO_LIMITS, type Ask, type Change, type MemoAutoState } from '@/types/memoAuto'
import { blockKey, ownerOf, valueAt, valueHash } from './autoFields'
import { answerAsk, applyPending, emptyState, firstDone, noteHand, revertChange, stateBytes, tidyState } from './autoState'
import { neutralPhrases, validatePhrases } from './phrases'
import type { LearnRule, Phrases } from './types'

// state 고치기(specs/memo-auto design.md 2-2절). 받은 설정 · state는 고치지 않는다. 틀 글 · 코드는 지어낸 값이다

const TODAY = '2026-12-10'
const MBB = '/TPL/byProc/MBB'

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

const change = (id: string, edits: Change['edits'], patch: Partial<Change> = {}): Change => ({
  id,
  at: '2026-12-09',
  who: 'auto',
  kind: 'line',
  label: '처방 문구',
  what: 'LA358 MBB',
  before: '',
  after: '',
  edits,
  ...patch,
})

const state = (patch: Partial<MemoAutoState> = {}): MemoAutoState => ({ ...emptyState(), ...patch })
const withMbb = (value = 'MBB {레벨} {좌우}'): Phrases => {
  const p = neutralPhrases()
  p.TPL.byProc = { MBB: value }
  return p
}
const frozen = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

describe('AC-10703.1 다음에 넣을 것 넣기', () => {
  const p1 = change('p1', [{ path: MBB, after: 'MBB {레벨} {좌우}' }])
  const p2 = change('p2', [{ path: '/TPL/main', before: '다른 값', after: '{시술} 시행함' }], { kind: 'shape', label: '글 모양' })
  const p3 = change('p3', [{ path: '/TPL/byProc/TS', after: 'TS {부위}' }])

  it('AC-10703.1: 차례대로 넣다가 before가 다른 바뀜을 만나면 거기서 멈추고, 그 뒤 바뀜은 넣지 않으며 pending은 비운다', () => {
    const phrases = neutralPhrases()
    const s = state({ pending: [p1, p2, p3] })
    const copies = [frozen(phrases), frozen(s)]
    const got = applyPending(phrases, s, TODAY)
    expect([phrases, s]).toEqual(copies)
    expect(valueAt(got.phrases, MBB)).toBe('MBB {레벨} {좌우}')
    expect(valueAt(got.phrases, '/TPL/main')).toBe('{시술}')
    expect(valueAt(got.phrases, '/TPL/byProc/TS')).toBeUndefined()
    expect(got.applied.map((c) => c.id)).toEqual(['p1'])
    expect(got.skipped).toBe(2)
    expect(got.state.pending).toEqual([])
    expect(got.state.origin[MBB]).toEqual({ who: 'auto', v: valueHash('MBB {레벨} {좌우}') })
    expect(got.state.changes[0]).toEqual({ ...p1, at: TODAY, who: 'auto' })
    expect(ownerOf(got.phrases, got.state.origin, MBB)).toBe('auto')
    expect(validatePhrases(got.phrases).ok).toBe(true)
  })

  it("AC-10703.1: 바꾸는 칸이 'hand'이면 그 바뀜을 넣지 않고 멈춘다(바뀜의 칸 하나라도)", () => {
    const both = change('both', [
      { path: MBB, after: 'MBB {레벨} {좌우}' },
      { path: '/TPL/iaEtc', before: neutralPhrases().TPL.iaEtc, after: 'IA {부위}' },
    ])
    const got = applyPending(neutralPhrases(), state({ pending: [both, p3], origin: { '/TPL/iaEtc': { who: 'hand' } } }), TODAY)
    expect(got.applied).toEqual([])
    expect(got.skipped).toBe(2)
    expect(got.phrases).toEqual(neutralPhrases())
    expect(got.state.pending).toEqual([])
    expect(got.state.changes).toEqual([])
  })

  it('AC-10703.1: 막은 열쇠에 있는 고침이면 넣지 않고 멈춘다', () => {
    const got = applyPending(neutralPhrases(), state({ pending: [p1, p3], blocked: [blockKey(p1.edits[0])] }), TODAY)
    expect(got.applied).toEqual([])
    expect(got.phrases).toEqual(neutralPhrases())
  })

  it('AC-10703.1: 셋을 다 맞으면 여러 바뀜을 차례대로 넣고 바뀜 기록 맨 앞에 더한다', () => {
    const old = change('old', [{ path: '/TPL/byProc/X', after: 'X' }], { at: '2026-11-01' })
    const got = applyPending(neutralPhrases(), state({ pending: [p1, p3], changes: [old] }), TODAY)
    expect(got.applied.map((c) => c.id)).toEqual(['p1', 'p3'])
    expect(got.skipped).toBe(0)
    expect(got.state.changes.map((c) => c.id)).toEqual(['p3', 'p1', 'old'])
    expect(got.state.changes.slice(0, 2).every((c) => c.at === TODAY && c.who === 'auto')).toBe(true)
  })
})

describe('AC-10703.2 · AC-10703.7 되돌리기', () => {
  const edit = { path: MBB, after: 'MBB {레벨} {좌우}' }
  const s = () => state({ changes: [change('c1', [edit])], origin: { [MBB]: { who: 'auto', v: valueHash('MBB {레벨} {좌우}') } } })

  it('AC-10703.2: 칸이 after와 같으면 before로 되돌리고(없음이면 지움) undone · 막은 열쇠를 적고 칸 주인을 지운다', () => {
    const phrases = withMbb()
    const st = s()
    const copies = [frozen(phrases), frozen(st)]
    const got = revertChange(phrases, st, 'c1', TODAY)
    if (typeof got === 'string') throw new Error(got)
    expect([phrases, st]).toEqual(copies)
    expect(Object.hasOwn(got.phrases.TPL.byProc!, 'MBB')).toBe(false)
    expect(got.state.changes[0].undone).toBe(TODAY)
    expect(got.state.blocked).toEqual([blockKey(edit)])
    expect(Object.hasOwn(got.state.origin, MBB)).toBe(false)
    expect(validatePhrases(got.phrases).ok).toBe(true)
  })

  it("AC-10703.2: 칸 하나라도 after와 다르면(그 뒤 사람이 고침) 아무것도 바꾸지 않고 'changed'", () => {
    expect(revertChange(withMbb('사람이 고친 값'), s(), 'c1', TODAY)).toBe('changed')
    const two = state({ changes: [change('c2', [edit, { path: '/TPL/byProc/TS', after: 'TS' }])] })
    expect(revertChange(withMbb(), two, 'c2', TODAY)).toBe('changed')
  })

  it("AC-10703.2: 이미 되돌린 바뀜은 'done'", () => {
    expect(revertChange(neutralPhrases(), state({ changes: [change('c1', [edit], { undone: '2026-12-01' })] }), 'c1', TODAY)).toBe('done')
  })

  it("AC-10703.7: fixed 바뀜은 아무것도 바꾸지 않고 'fixed'", () => {
    const big = state({ changes: [change('c1', [{ path: MBB, big: true }], { who: 'hand', via: 'settings', fixed: true })] })
    expect(revertChange(withMbb(), big, 'c1', TODAY)).toBe('fixed')
  })

  it('AC-10703.2: 처음 만든 묶음의 줄은 before가 기본값이라 기본 문구로 돌아간다', () => {
    const neutral = neutralPhrases()
    const first = change('f1', [{ path: '/TPL/main', before: neutral.TPL.main, after: '{시술} 시행함' }], { group: 'first', kind: 'shape', label: '글 모양' })
    const phrases = neutralPhrases()
    phrases.TPL.main = '{시술} 시행함'
    const got = revertChange(phrases, state({ changes: [first], origin: { '/TPL/main': { who: 'auto', v: valueHash('{시술} 시행함') } } }), 'f1', TODAY)
    if (typeof got === 'string') throw new Error(got)
    expect(got.phrases).toEqual(neutral)
    expect(ownerOf(got.phrases, got.state.origin, '/TPL/main')).toBe('blank')
  })

  it('AC-10703.2: 넣은 학습 줄을 되돌리면 줄을 빼고 learn: 열쇠로 막는다(셈 칸이 바뀌었어도 같은 줄로 본다)', () => {
    const path = '/learned/@l00000001'
    const phrases = neutralPhrases()
    phrases.learned = [rule({ used: '2026-12-08', left: 2 })]
    const got = revertChange(phrases, state({ changes: [change('c1', [{ path, after: rule() }], { kind: 'doctor', label: '원장님마다' })] }), 'c1', TODAY)
    if (typeof got === 'string') throw new Error(got)
    expect(got.phrases.learned).toEqual([])
    expect(got.state.blocked[0]).toMatch(/^learn:[0-9a-f]{8}$/)
  })
})

describe('AC-10703.4 사람이 정한 칸 적기', () => {
  const before = (): Phrases => {
    const p = neutralPhrases()
    p.learned = [rule({ id: 'l0000000a', used: '2026-11-01' })]
    p.learnWait = []
    p.learnKinds = []
    return p
  }

  it("AC-10703.4: 값이 달라진 칸마다 origin을 'hand'로, 바뀜 기록 맨 앞에 칸마다 한 줄씩 적는다", () => {
    const a = before()
    const b = before()
    b.TPL.byProc = { MBB: 'MBB {레벨} {좌우}' }
    b.CODEMAP.KK090 = { ...b.CODEMAP.KK090, standardCode: '8806543210123' }
    b.learned = [...b.learned!, rule()]
    const old = change('old', [{ path: '/TPL/byProc/X', after: 'X' }], { at: '2026-11-01' })
    const s = state({ changes: [old], origin: { [MBB]: { who: 'auto', v: 'deadbeef' } } })
    const copies = [frozen(a), frozen(b), frozen(s)]
    const got = noteHand(a, b, s, 'settings', TODAY)
    expect([a, b, s]).toEqual(copies)
    expect(got.origin).toEqual({ [MBB]: { who: 'hand' }, '/CODEMAP/KK090/standardCode': { who: 'hand' }, '/learned/@l00000001': { who: 'hand' } })
    expect(got.changes).toHaveLength(4)
    expect(got.changes.at(-1)!.id).toBe('old')
    const byPath = (path: string) => got.changes.find((c) => c.edits[0]?.path === path)!
    expect(byPath(MBB)).toMatchObject({ at: TODAY, who: 'hand', via: 'settings', kind: 'line', label: '처방 문구', what: 'LA358 MBB', before: '', after: 'MBB {레벨} {좌우}', edits: [{ path: MBB, after: 'MBB {레벨} {좌우}' }] })
    expect(byPath('/CODEMAP/KK090/standardCode')).toMatchObject({ kind: 'line', label: '처방 문구', what: 'KK090 IA', before: '', after: '', edits: [{ path: '/CODEMAP/KK090/standardCode', after: '8806543210123' }] })
    expect(byPath('/learned/@l00000001')).toMatchObject({ kind: 'line', label: '처방 문구', what: 'LA358 MBB', before: '', after: '{좌우} {레벨} MBB 시행 → MBB {레벨} {좌우}' })
    expect(byPath(MBB).id).toMatch(/^c[0-9a-f]{8}$/)
    expect(new Set(got.changes.map((c) => c.id)).size).toBe(4)
  })

  it('AC-10703.4: 그 밖 TPL 칸은 글 모양 · 칸 이름(fieldPlace, 없으면 경로 끝)이고, 틀 글 칸이 아니면 보이는 글이 빈 글이다', () => {
    const b = before()
    b.TPL.iaEtc = 'IA {부위} 시행'
    b.TPL.sideStyle = 'en'
    const got = noteHand(before(), b, emptyState(), 'admin', TODAY)
    const ia = got.changes.find((c) => c.edits[0].path === '/TPL/iaEtc')!
    expect(ia).toMatchObject({ who: 'hand', via: 'admin', kind: 'shape', label: '글 모양', what: '일반 IA', before: neutralPhrases().TPL.iaEtc, after: 'IA {부위} 시행' })
    const side = got.changes.find((c) => c.edits[0].path === '/TPL/sideStyle')!
    expect(side).toMatchObject({ kind: 'shape', label: '글 모양', what: 'sideStyle', before: '', after: '' })
  })

  it('AC-10703.4: 차트 말 줄은 차트 말 · 차트에 ‘{낱말}’이다', () => {
    const b = before()
    b.TPL.siteWords = [{ codes: ['KK062'], word: 'TS', site: 'wrist' }]
    const got = noteHand(before(), b, emptyState(), 'settings', TODAY)
    expect(got.origin).toEqual({ '/TPL/siteWords/@KK062|TS': { who: 'hand' } })
    expect(got.changes[0]).toMatchObject({ kind: 'word', label: '차트 말', what: '차트에 ‘TS’', before: '', after: '' })
  })

  it('AC-10703.4: 셈 칸만 바뀐 것(학습 used · miss · off · left, learnWait, learnKinds)은 적지 않는다', () => {
    const b = before()
    b.learned = [rule({ id: 'l0000000a', used: '2026-12-09', miss: 1, left: 3 })]
    b.learnKinds = ['KK090|knee']
    b.learnWait = [{ id: 'w00000001', name: '후보', kind: 'replace', from: 'a', to: 'b', after: '', when: rule().when, made: '2026-12-01' }]
    const s = state({ changes: [change('old', [{ path: '/TPL/byProc/X', after: 'X' }])] })
    expect(noteHand(before(), b, s, 'learn', TODAY)).toEqual(s)
  })

  it('AC-10703.4: 한 번에 20줄까지 적고 넘친 칸은 origin만 적는다', () => {
    const b = before()
    b.TPL.byProc = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`K${String(i).padStart(2, '0')}`, `틀 ${i}`]))
    const got = noteHand(before(), b, emptyState(), 'settings', TODAY)
    expect(AUTO_LIMITS.handPerSave).toBe(20)
    expect(got.changes).toHaveLength(20)
    expect(Object.keys(got.origin)).toHaveLength(25)
    expect(Object.values(got.origin).every((mark) => mark.who === 'hand')).toBe(true)
  })

  it('AC-10703.4: 칸 값 하나(canon 글)가 4,000바이트를 넘으면 값 없이 { path, big: true }이고 그 바뀜은 fixed다', () => {
    const b = before()
    const long = '가'.repeat(1500)
    b.TPL.byProc = { BIG: long }
    const got = noteHand(before(), b, emptyState(), 'settings', TODAY)
    expect(got.changes[0].edits).toEqual([{ path: '/TPL/byProc/BIG', big: true }])
    expect(got.changes[0].fixed).toBe(true)
    expect(got.changes[0].after).toBe(long.slice(0, 300))
    expect(got.origin['/TPL/byProc/BIG']).toEqual({ who: 'hand' })
  })

  it('AC-10703.4: 고치기 전 설정이 없으면(null) 기본 문구와 견준다', () => {
    const b = neutralPhrases()
    b.TPL.byProc = { MBB: 'MBB {레벨}' }
    const got = noteHand(null, b, emptyState(), 'first-run', TODAY)
    expect(Object.keys(got.origin)).toEqual([MBB])
    expect(got.changes[0]).toMatchObject({ via: 'first-run', edits: [{ path: MBB, after: 'MBB {레벨}' }] })
  })
})

describe('AC-10703.5 물음 답', () => {
  const split = (patch: Partial<Ask> = {}): Ask => ({
    id: 'a1',
    at: '2026-12-01',
    kind: 'split',
    key: `split:${MBB}`,
    label: '처방 문구',
    what: 'LA358 MBB',
    a: { text: 'Rt L4,5', n: 12, edits: [{ path: MBB, before: 'MBB {레벨} {좌우}', after: 'MBB {좌우} {레벨}' }] },
    b: { text: 'L4,5 Rt', n: 9, edits: [{ path: MBB, before: 'MBB {좌우} {레벨}', after: 'MBB {레벨} {좌우}' }] },
    of: 25,
    ...patch,
  })

  it("AC-10703.5: 고른 쪽 고침을 넣고 그 칸을 'hand'로, 고르지 않은 쪽은 막고, 물음에 답을 적고, 바뀐 칸이 있으면 hand · ask 바뀜을 더한다", () => {
    const phrases = withMbb('MBB {좌우} {레벨}')
    const s = state({ asks: [split()], origin: { [MBB]: { who: 'auto', v: valueHash('MBB {좌우} {레벨}') } } })
    const copies = [frozen(phrases), frozen(s)]
    const got = answerAsk(phrases, s, 'a1', 'b', TODAY)
    if (typeof got === 'string') throw new Error(got)
    expect([phrases, s]).toEqual(copies)
    expect(valueAt(got.phrases, MBB)).toBe('MBB {레벨} {좌우}')
    expect(got.state.origin[MBB]).toEqual({ who: 'hand' })
    expect(got.state.blocked).toEqual([blockKey(split().a.edits[0])])
    expect(got.state.asks[0]).toMatchObject({ answer: 'b', answered: TODAY })
    expect(got.state.changes[0]).toMatchObject({ at: TODAY, who: 'hand', via: 'ask', kind: 'line', what: 'LA358 MBB', edits: [{ path: MBB, before: 'MBB {좌우} {레벨}', after: 'MBB {레벨} {좌우}' }] })
    expect(validatePhrases(got.phrases).ok).toBe(true)
  })

  it('AC-10703.5: 이미 고른 값이면 칸은 그대로 두고(바뀜 기록 없음) hand로 적고 다른 쪽을 막는다', () => {
    const got = answerAsk(withMbb('MBB {좌우} {레벨}'), state({ asks: [split()] }), 'a1', 'a', TODAY)
    if (typeof got === 'string') throw new Error(got)
    expect(valueAt(got.phrases, MBB)).toBe('MBB {좌우} {레벨}')
    expect(got.state.origin[MBB]).toEqual({ who: 'hand' })
    expect(got.state.blocked).toEqual([blockKey(split().b.edits[0])])
    expect(got.state.changes).toEqual([])
  })

  it("AC-10703.5: hand 물음의 'a'(그대로)는 칸을 바꾸지 않고 b 고침만 막는다", () => {
    const hand = split({ kind: 'hand', key: `hand:${MBB}`, a: { text: 'MBB L4,5 Rt', n: 1, edits: [] }, b: { text: 'MBB Rt L4,5', n: 6, edits: [{ path: MBB, before: 'MBB {레벨} {좌우}', after: 'MBB {좌우} {레벨}' }] }, of: 7 })
    const got = answerAsk(withMbb(), state({ asks: [hand], origin: { [MBB]: { who: 'hand' } } }), 'a1', 'a', TODAY)
    if (typeof got === 'string') throw new Error(got)
    expect(got.phrases).toEqual(withMbb())
    expect(got.state.blocked).toEqual([blockKey(hand.b.edits[0])])
    expect(got.state.changes).toEqual([])
    expect(got.state.asks[0]).toMatchObject({ answer: 'a', answered: TODAY })
  })

  it("AC-10703.5: 이미 답한 물음은 'done'", () => {
    expect(answerAsk(withMbb(), state({ asks: [split({ answer: 'a', answered: '2026-12-05' })] }), 'a1', 'b', TODAY)).toBe('done')
  })
})

describe('AC-10703.6 한도로 자르기', () => {
  const day = (i: number) => {
    const d = new Date(Date.UTC(2025, 0, 1 + i))
    return d.toISOString().slice(0, 10)
  }

  it('AC-10703.6: changes 새것부터 200 · blocked 500 · pending 50 · months 최근 13달', () => {
    const changes = Array.from({ length: 250 }, (_, i) => change(`c${i}`, [], { at: day(i) })).reverse().sort(() => 0)
    const shuffled = [...changes.slice(100), ...changes.slice(0, 100)]
    const months = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [day(i * 31).slice(0, 7), { v: i, e: 0 }]))
    const got = tidyState(
      state({
        changes: shuffled,
        blocked: Array.from({ length: 600 }, (_, i) => `/TPL/x#${String(i).padStart(8, '0')}`),
        pending: Array.from({ length: 60 }, (_, i) => change(`p${i}`, [])),
        months,
      }),
      TODAY,
    )
    expect(got.changes).toHaveLength(200)
    expect(got.changes.map((c) => c.at)).toEqual(Array.from({ length: 200 }, (_, i) => day(249 - i)))
    expect(got.blocked).toEqual(Array.from({ length: 500 }, (_, i) => `/TPL/x#${String(i).padStart(8, '0')}`))
    expect(got.pending.map((c) => c.id)).toEqual(Array.from({ length: 50 }, (_, i) => `p${i}`))
    const keys = Object.keys(months).sort().reverse()
    expect(Object.keys(got.months).sort().reverse()).toEqual(keys.slice(0, 13))
  })

  it('AC-10703.6: asks는 답 안 한 것 먼저 30개, 답한 것은 30일 지나면 버린다', () => {
    const ask = (id: string, answered?: string): Ask => ({
      id,
      at: '2026-11-01',
      kind: 'split',
      key: `split:/x/${id}`,
      label: '처방 문구',
      what: id,
      a: { text: 'a', n: 2, edits: [] },
      b: { text: 'b', n: 1, edits: [] },
      of: 3,
      ...(answered ? { answer: 'a' as const, answered } : {}),
    })
    const asks = [
      ...Array.from({ length: 5 }, (_, i) => ask(`old${i}`, '2026-11-09')),
      ...Array.from({ length: 10 }, (_, i) => ask(`new${i}`, '2026-11-30')),
      ...Array.from({ length: 25 }, (_, i) => ask(`open${i}`)),
    ]
    const got = tidyState(state({ asks }), TODAY)
    expect(got.asks.map((a) => a.id)).toEqual([...Array.from({ length: 25 }, (_, i) => `open${i}`), ...Array.from({ length: 5 }, (_, i) => `new${i}`)])
    const few = tidyState(state({ asks: [ask('keep', '2026-11-10'), ask('drop', '2026-11-09')] }), TODAY)
    expect(few.asks.map((a) => a.id)).toEqual(['keep'])
  })

  it("AC-10703.6: origin은 2,000칸까지, 넘치면 'auto' 칸부터 버린다", () => {
    const origin: MemoAutoState['origin'] = {}
    for (let i = 0; i < 30; i++) origin[`/TPL/byProc/A${i}`] = { who: 'auto', v: '00000000' }
    for (let i = 0; i < 1990; i++) origin[`/TPL/byProc/H${i}`] = { who: 'hand' }
    const got = tidyState(state({ origin }), TODAY)
    expect(Object.keys(got.origin)).toHaveLength(2000)
    expect(Object.values(got.origin).filter((mark) => mark.who === 'hand')).toHaveLength(1990)
    expect(Object.keys(got.origin).filter((key) => key.includes('/A'))).toEqual(Array.from({ length: 10 }, (_, i) => `/TPL/byProc/A${i + 20}`))
    const hands: MemoAutoState['origin'] = {}
    for (let i = 0; i < 2010; i++) hands[`/TPL/byProc/H${i}`] = { who: 'hand' }
    expect(Object.keys(tidyState(state({ origin: hands }), TODAY).origin)).toHaveLength(2000)
  })

  it('AC-10703.6: stateBytes는 일곱 칸 JSON 글의 UTF-8 바이트 합이다', () => {
    const s = state({ changes: [change('c1', [{ path: MBB, after: '한글 틀' }])], origin: { [MBB]: { who: 'hand' } }, blocked: ['learn:00000000'], lastEval: { at: TODAY, from: TODAY, to: TODAY, visits: 1, same: 1, first: null, warns: [] }, months: { '2026-12': { v: 1, e: 0 } } })
    const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length
    expect(stateBytes(s)).toBe(bytes(s.origin) + bytes(s.changes) + bytes(s.blocked) + bytes(s.pending) + bytes(s.asks) + bytes(s.lastEval) + bytes(s.months))
    expect(stateBytes(emptyState())).toBe(2 + 2 + 2 + 2 + 2 + 4 + 2)
  })

  it('AC-10703.6: 900,000바이트가 넘으면 오래된 바뀜부터 버린다(칸 주인 · 막은 열쇠는 그대로)', () => {
    const changes = Array.from({ length: 200 }, (_, i) => change(`c${i}`, [{ path: MBB, after: 'a'.repeat(5000) }], { at: day(200 - i) }))
    const origin = { [MBB]: { who: 'auto' as const, v: '00000000' } }
    const got = tidyState(state({ changes, origin, blocked: ['learn:00000000'] }), TODAY)
    expect(stateBytes(got)).toBeLessThanOrEqual(AUTO_LIMITS.bytes)
    expect(got.changes.length).toBeLessThan(200)
    expect(got.changes.map((c) => c.id)).toEqual(changes.slice(0, got.changes.length).map((c) => c.id))
    expect(got.origin).toEqual(origin)
    expect(got.blocked).toEqual(['learn:00000000'])
  })

  it("AC-10703.6: 바뀜을 다 버려도 넘치면 'auto' 칸 주인, 그다음 오래된 막은 열쇠를 버린다", () => {
    const origin: MemoAutoState['origin'] = {}
    for (let i = 0; i < 1000; i++) origin[`/TPL/byProc/H${i}`] = { who: 'hand' }
    for (let i = 0; i < 1000; i++) origin[`/TPL/byProc/${'긴'.repeat(300)}${i}`] = { who: 'auto', v: '00000000' }
    const got = tidyState(state({ origin }), TODAY)
    expect(stateBytes(got)).toBeLessThanOrEqual(AUTO_LIMITS.bytes)
    expect(Object.values(got.origin).filter((mark) => mark.who === 'hand')).toHaveLength(1000)
    expect(Object.values(got.origin).filter((mark) => mark.who === 'auto').length).toBeLessThan(1000)

    const blocked = Array.from({ length: 500 }, (_, i) => `/TPL/byProc/${'b'.repeat(2000)}#${String(i).padStart(8, '0')}`)
    const cut = tidyState(state({ blocked }), TODAY)
    expect(stateBytes(cut)).toBeLessThanOrEqual(AUTO_LIMITS.bytes)
    expect(cut.blocked).toEqual(blocked.slice(0, cut.blocked.length))
    expect(cut.blocked.length).toBeLessThan(500)
  })
})

describe('AC-10718.5 · AC-10719.3 firstDone', () => {
  const first = { at: '2026-12-10', memos: 980, made: 0, visits: 0, before: 0, after: 0 }
  const evalOf = (f: typeof first | null) => ({ at: '2026-12-10', from: '2026-09-30', to: '2026-10-31', visits: 0, same: 0, first: f, warns: [] })
  const done = (f: typeof first | null, today = '2026-12-10') => firstDone({ ...emptyState(), lastEval: evalOf(f) }, today)
  it('AC-10718.5: 처음 만든 기록이 없거나 visits 0이면 거짓, visits와 같음이 있으면 참', () => {
    expect(firstDone(emptyState(), '2026-12-10')).toBe(false)
    expect(done(null)).toBe(false)
    expect(done(first)).toBe(false)
    expect(done({ ...first, made: 3, visits: 12, after: 4 })).toBe(true)
  })
  it('AC-10719.3: visits가 있어도 같음(after)이 0이면 거짓 — 다만 아무것도 못 만들었고(made 0) 오늘 만든 기록이면 참(하루 한 번)', () => {
    expect(done({ ...first, made: 1, visits: 12, after: 0 })).toBe(false)
    expect(done({ ...first, made: 0, visits: 12, after: 0 })).toBe(true)
    expect(done({ ...first, made: 0, visits: 12, after: 0 }, '2026-12-11')).toBe(false)
  })
})
