import { describe, expect, it } from 'vitest'
import type { DxLine, DxPickRow, RxLine } from '@/types/precheck'
import { cleanDxCode, cleanNote, dropNoteCode, dxKey, isExtraKey, KEPT_BLANK, MAX_NOTE_CODES, NOTE_TOKENS, noteCodeProblem, noteHoles, noteKey, noteSize, noteState, pendingExtra, putNoteCode, readNoteCodes, visitExtra, type ExtraSource } from './extras'
import { inputTargets, type TargetContext } from './inputTargets'
import { shapeClaimMonth } from './shape'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { InputSelection, TargetVisit } from '@/types/precheck'

// 청구메모와 함께 넣을 특정내역 · 상병 고르기(specs/dx-input, 순수 계산). 사람 · 글은 모두 지어낸 값이다

const rx = (code: string): RxLine => ({ code, name: `가상 ${code}`, qty: 1, benefit: true, pay: '급여' })
const dx = (c: string, m: DxLine['m']): DxLine => ({ c, n: '가상 상병', m, s: '', d: '', t: '' })
const pick = (code: string, n = 0, more?: true): DxPickRow => ({ code, name: `이름 ${code}`, n, ...(more ? { more } : {}) })
const source = (over: Partial<ExtraSource> = {}): ExtraSource => ({
  visit: { key: 'v1', rx: [rx('도수'), rx('LA247')], dx: [] },
  medicaid: false,
  codes: [{ code: '도수', name: '도수치료' }],
  picks: [],
  drafts: new Map(),
  done: new Map(),
  inBit: undefined,
  dxName: () => '',
  ...over,
})

describe('AC-18501.2 특정내역 넣을 처방코드', () => {
  it('AC-18501.2: 한글 · 작은 글자 · _ . - 를 받고, 빈칸 · 11자 · 다른 글자는 받지 않는다', () => {
    for (const code of ['도수', 'eb422', 'EB422', 'A_1', 'a.b', 'a-b', '가'.repeat(10)]) expect(noteCodeProblem([], { code, name: '' }), code).toBeNull()
    for (const code of ['', ' ', '도 수', '가'.repeat(11), 'a/b', 'ㄱㄴ', 'a\nb', '(A)']) expect(noteCodeProblem([], { code, name: '' }), code).toBe('shape')
  })

  it('AC-18501.2: 대소문자만 다른 같은 코드 · 31자 이름 · 100개 넘음은 까닭을 준다', () => {
    const now = [{ code: 'eb422', name: '' }]
    expect(noteCodeProblem(now, { code: 'EB422', name: '' })).toBe('same')
    expect(noteCodeProblem(now, { code: 'EB422', name: '' }, 'eb422')).toBeNull() // 고치는 그 줄
    expect(noteCodeProblem(now, { code: '도수', name: '가'.repeat(30) })).toBeNull()
    expect(noteCodeProblem(now, { code: '도수', name: '가'.repeat(31) })).toBe('name')
    const full = Array.from({ length: MAX_NOTE_CODES }, (_, i) => ({ code: `C${i}`, name: '' }))
    expect(noteCodeProblem(full, { code: '도수', name: '' })).toBe('many')
    expect(noteCodeProblem(full, { code: '도수', name: '' }, 'C3')).toBeNull()
  })

  it('AC-18501.2: 더하기는 뒤에, 고치기는 제자리에, 지우기는 대소문자를 가리지 않는다', () => {
    const now = [{ code: 'eb422', name: '' }, { code: '도수', name: '도수치료' }]
    expect(putNoteCode(now, { code: 'A1', name: '가' })).toEqual([...now, { code: 'A1', name: '가' }])
    expect(putNoteCode(now, { code: 'EB423', name: '새' }, 'eb422')).toEqual([{ code: 'EB423', name: '새' }, now[1]])
    expect(dropNoteCode(now, 'EB422')).toEqual([now[1]])
  })

  it('AC-18501.2: 읽은 값은 모양이 맞는 것만 겹치지 않게 100개까지 남긴다', () => {
    expect(readNoteCodes([{ code: ' 도수 ', name: ' 도수치료 ' }, { code: '도수', name: '둘째' }, { code: 'a b' }, { code: 3 }, null, 'x', { code: 'eb422' }])).toEqual([
      { code: '도수', name: '도수치료' },
      { code: 'eb422', name: '' },
    ])
    expect(readNoteCodes({ a: 1 })).toEqual([])
    expect(readNoteCodes(Array.from({ length: 130 }, (_, i) => ({ code: `C${i}`, name: '' })))).toHaveLength(MAX_NOTE_CODES)
  })
})

describe('AC-18502 특정내역 글', () => {
  it('AC-18502.4: 350자나 700바이트(한글 2바이트)를 넘으면 넘은 것이다', () => {
    expect(noteSize('가'.repeat(350))).toEqual({ chars: 350, bytes: 700, over: false })
    expect(noteSize('가'.repeat(351)).over).toBe(true)
    expect(noteSize('a'.repeat(350)).over).toBe(false)
    expect(noteSize('a'.repeat(351)).over).toBe(true)
    expect(noteSize('가a\n')).toEqual({ chars: 4, bytes: 5, over: false })
  })

  it('AC-18502.4: 줄바꿈은 비트에 들어가는 윈도우 줄바꿈(2자)으로 센다. 도우미와 다르게 세면 한 사람 때문에 묶음 전체가 거절된다', () => {
    const lines = Array.from({ length: 9 }, () => 'a'.repeat(38)).join('\n') // 342자 + 줄바꿈 8개
    expect(noteSize(lines)).toEqual({ chars: 358, bytes: 358, over: true })
    expect(noteSize(lines.replaceAll('\n', '\r\n'))).toEqual(noteSize(lines))
    expect(noteSize('가'.repeat(348) + '\n').over).toBe(false)
    expect(noteSize('가'.repeat(349) + '\n').over).toBe(true)
  })

  it('AC-18502.2: 글은 윈도우 줄바꿈 · 제어 글자 · 앞뒤 빈칸을 다듬는다', () => {
    expect(cleanNote('  첫 줄\r\n둘째\t줄\u0007\u0000 \n')).toBe('첫 줄\n둘째\t줄')
  })

  it('AC-18502.3: 비트에 있는 글과 견준다', () => {
    expect(noteState('', undefined)).toBe('none')
    expect(noteState('', '있던 글')).toBe('same')
    expect(noteState('있던 글', ' 있던 글\r\n')).toBe('same')
    expect(noteState('새 글', '있던 글')).toBe('other')
    expect(noteState('새 글', undefined)).toBe('none')
  })

  it('AC-18502.1: 그날 처방에 정한 코드가 있을 때만 그 코드마다 칸이 하나씩 나온다(대소문자 안 가림)', () => {
    const codes = [{ code: '도수', name: '도수치료' }, { code: 'la247', name: '' }, { code: 'ZZ1', name: '' }]
    expect(visitExtra(source({ codes })).notes).toEqual([
      { code: '도수', name: '도수치료', text: '' },
      { code: 'la247', name: '가상 LA247', text: '' },
    ])
    expect(visitExtra(source({ codes: [{ code: 'ZZ1', name: '' }] }))).toEqual({ medicaid: false, notes: [], picks: [] })
  })

  it('AC-18502.2: 적은 글과 고른 상병의 열쇠는 빈칸으로 시작해 내원번호와 겹치지 않고 코드는 대소문자를 가리지 않는다', () => {
    expect(noteKey('v1', 'eb422')).toBe(' note:v1|EB422')
    expect(dxKey('v1')).toBe(' dx:v1')
    expect([noteKey('v1', 'a'), dxKey('v1')].every(isExtraKey)).toBe(true)
    expect(['v1', 'note:v1', ' appendedFrom:v1'].some(isExtraKey)).toBe(false)
  })
})

describe('AC-18503 넣을 상병', () => {
  it('AC-18503.2: 적는 코드는 영문 한 자 + 숫자 · 영문 2~7자만 받고 점은 뺀다', () => {
    expect(cleanDxCode(' m54.56 ')).toBe('M5456')
    expect(cleanDxCode('S83')).toBe('S83')
    expect(cleanDxCode('S8350AB1')).toBe('S8350AB1')
    for (const code of ['', 'M5', '5456', 'M54560000', 'M54-56', '요통', 'M5456,S83']) expect(cleanDxCode(code), code).toBeNull()
  })

  it('AC-18503.1: 추천은 겹치지 않게 많이 쓴 차례로, 모두 꺼진 채 나온다', () => {
    const made = visitExtra(source({ picks: [pick('S8350', 1), pick('M5456', 4), pick('S83.50', 3)] }))
    expect(made.picks).toEqual([
      { code: 'M5456', name: '이름 M5456', n: 4, on: false },
      { code: 'S8350', name: '이름 S8350', n: 3, on: false },
    ])
  })

  it('AC-18503.4: 이미 주 · 부상병으로 있는 코드는 보이지 않고, 배제상병으로만 있으면 보인다', () => {
    const visit = { key: 'v1', rx: [], dx: [dx('M54.56', true), dx('S8350', false), dx('M170', 'x')] }
    expect(visitExtra(source({ visit, picks: [pick('M5456'), pick('S8350'), pick('M170')] })).picks.map((row) => row.code)).toEqual(['M170'])
  })

  it('AC-18503.2: 세부 코드가 더 있는 추천은 켜지지 않고, 적어 더한 세부 코드는 이름과 함께 켜진 채 나온다', () => {
    const made = visitExtra(source({ picks: [pick('M54', 2, true)], drafts: new Map([[dxKey('v1'), 'M54,M5456']]), dxName: (code) => (code === 'M5456' ? '가상 요통' : '') }))
    expect(made.picks).toEqual([
      { code: 'M54', name: '이름 M54', n: 2, more: true, on: false },
      { code: 'M5456', name: '가상 요통', n: 0, on: true },
    ])
    expect(pendingExtra(made)).toEqual({ notes: [], dx: ['M5456'] })
  })

  it('AC-18503.1: 고른 상병은 추천이 사라져도 보인다(보이지 않는 것을 보내지 않는다)', () => {
    expect(visitExtra(source({ drafts: new Map([[dxKey('v1'), 'M5456']]) })).picks).toEqual([{ code: 'M5456', name: '', n: 0, on: true }])
  })

  it('AC-18503.3: 상병은 8개까지만 보낸다', () => {
    const codes = Array.from({ length: 10 }, (_, i) => `M545${i}`)
    expect(pendingExtra(visitExtra(source({ drafts: new Map([[dxKey('v1'), codes.join(',')]]) })))?.dx).toEqual(codes.slice(0, 8))
  })
})

describe('AC-18505.1 넣을 것만 싣는다', () => {
  const drafts = new Map([[noteKey('v1', '도수'), '가상 글']])
  it('AC-18505.1: 적은 글을 코드와 함께 싣고, 빈 글 · 없는 처방의 글은 싣지 않는다', () => {
    expect(pendingExtra(visitExtra(source({ drafts })))).toEqual({ notes: [{ code: '도수', text: '가상 글' }], dx: [] })
    expect(pendingExtra(visitExtra(source({ drafts: new Map([[noteKey('v1', '도수'), '  ']]) })))).toBeNull()
    expect(pendingExtra(visitExtra(source({ drafts, visit: { key: 'v1', rx: [rx('LA247')], dx: [] } })))).toBeNull()
  })

  it('AC-18505.1: 이미 넣은 글 · 비트에 있는 같은 글 · 길이를 넘은 글은 뺀다. 비트에 다른 글이 있으면 보낸다', () => {
    expect(pendingExtra(visitExtra(source({ drafts, done: new Map([[noteKey('v1', '도수'), '가상 글']]) })))).toBeNull()
    expect(pendingExtra(visitExtra(source({ drafts, done: new Map([[noteKey('v1', '도수'), '앞 글']]) })))?.notes).toHaveLength(1)
    expect(pendingExtra(visitExtra(source({ drafts, inBit: new Map([['도수', '가상 글']]) })))).toBeNull()
    // 비트에 다른 글이 있어도 넣는다(2026-12-22 사용자 "비트에 다른글 있어도 넣게해"). 앞서 넣은 글을 비트에서 고쳤으면 되돌리지 않는다
    const changed = new Map([['도수', '비트의 다른 글']])
    expect(pendingExtra(visitExtra(source({ drafts, inBit: changed })))?.notes).toEqual([{ code: '도수', text: '가상 글' }])
    expect(pendingExtra(visitExtra(source({ drafts, done: new Map([[noteKey('v1', '도수'), '가상 글']]), inBit: changed })))).toBeNull()
    expect(pendingExtra(visitExtra(source({ drafts: new Map([[noteKey('v1', '도수'), '가'.repeat(351)]]) })))).toBeNull()
  })

  it('AC-18505.1: 이미 넣은 상병은 켜진 채 보이지만 다시 보내지 않는다', () => {
    const made = visitExtra(source({ picks: [pick('M5456')], drafts: new Map([[dxKey('v1'), 'M5456,S8350']]), done: new Map([[dxKey('v1'), 'M5456']]) }))
    expect(made.picks[0]).toEqual({ code: 'M5456', name: '이름 M5456', n: 0, on: true, sent: true })
    expect(pendingExtra(made)?.dx).toEqual(['S8350'])
  })

  it('AC-18504.1: 의료급여면 특정내역 칸은 똑같이 있고 보내며, 상병 칸은 비고 앞서 고른 상병도 보내지 않는다', () => {
    const made = visitExtra(source({ medicaid: true, picks: [pick('M5456')], drafts: new Map([...drafts, [dxKey('v1'), 'M5456']]) }))
    expect(made).toEqual({ medicaid: true, notes: visitExtra(source({ drafts })).notes, picks: [] })
    expect(made.notes.length).toBeGreaterThan(0)
    expect(pendingExtra(made)).toEqual({ notes: [{ code: '도수', text: '가상 글' }], dx: [] })
  })
})

describe('AC-18504.2 자료 모양', () => {
  const RAW = JSON.parse(readFileSync(fileURLToPath(new URL('../../../fixtures/precheck/fake/claim-month-memo.json', import.meta.url)), 'utf-8')) as Record<string, unknown>
  it('AC-18504.2: 새 칸이 없으면 칸이 없고, 하나라도 배열이 아니면 둘 다 없는 것으로 본다', () => {
    for (const extra of [{}, { medicaid: ['m04'] }, { lineNotes: [] }, { medicaid: 'm04', lineNotes: [] }]) {
      const month = shapeClaimMonth({ ...RAW, ...extra })
      expect('medicaid' in month || 'lineNotes' in month).toBe(false)
    }
  })

  it('AC-18504.1: 보험 목록에 읽을 수 없는 내원번호가 하나라도 있으면 보호환자를 모르므로 둘 다 없는 것으로 본다', () => {
    for (const bad of [3, '', ' ', null]) {
      const month = shapeClaimMonth({ ...RAW, medicaid: ['m04', bad], lineNotes: [] })
      expect('medicaid' in month || 'lineNotes' in month).toBe(false)
    }
  })

  it('AC-18504.2: 틀린 줄은 버리고 코드는 대소문자를 가리지 않게 모은다', () => {
    const month = shapeClaimMonth({ ...RAW, medicaid: [' m04 '], lineNotes: [['m05', 'eb422', '첫 글\r\n둘째 '], ['m05', 'EB422', '첫 글\n둘째'], ['m05', '', 'x'], ['m06', '도수', '  '], ['m06'], 7] })
    expect([...month.medicaid!]).toEqual(['m04'])
    expect([...month.lineNotes!].map(([key, notes]) => [key, [...notes]])).toEqual([['m05', [['EB422', '첫 글\n둘째']]]])
  })
})

describe('AC-18505.2 · AC-18505.3 메모 없이 넣을 사람 고르기', () => {
  const DAY = { from: '2026-10-12', to: '2026-10-12' }
  const SELECT: InputSelection = { mode: 'date', from: DAY.from, to: DAY.to, typed: '', chip: '', kind: 'range', day: DAY.from, rangeFrom: DAY.from, rangeTo: DAY.to }
  const visit = (key: string, over: Partial<TargetVisit> = {}): TargetVisit => ({ key, date: DAY.from, text: '메모', hasMemo: true, unfinished: false, compare: '비트에 없음', chart: `9${key}`, name: '가상', rx: [], rxNames: [], warned: false, chartLines: [], rxRows: [], ...over })
  const context = (over: Partial<TargetContext> = {}): TargetContext => ({ visible: DAY, done: new Set(), held: new Map(), foundByPc: new Set(), codeInfo: () => null, ...over })
  const both = { notes: true, dx: true }

  it('AC-18505.2: 완료 · 메모 없음 · 다른 메모 · 확인 표시 · 못 읽음 · 지난번 건너뜀인 사람도 넣을 것이 있으면 든다', () => {
    const rows = [visit('done'), visit('nomemo', { hasMemo: false, text: '' }), visit('diff', { compare: '다름', declined: true }), visit('mark', { unfinished: true }), visit('unread', { compare: '조회 못함' }), visit('held'), visit('batch'), visit('plain')]
    const made = inputTargets(rows, SELECT, context({ done: new Set(['done']), held: new Map([['held', '메모']]), extras: (key) => (key === 'plain' ? null : both) }))
    expect(made.batch.map((row) => row.key)).toEqual(['batch', 'plain'])
    expect(made.extras).toEqual({ notes: 7, dx: 7, only: ['done', 'nomemo', 'diff', 'mark', 'unread', 'held'] })
  })

  it('AC-18505.2: 같은 날 내원이 여럿이거나 도우미가 그렇다고 한 사람은 들지 않는다', () => {
    const rows = [visit('a', { chart: '1' }), visit('b', { chart: '1' }), visit('c')]
    const made = inputTargets(rows, SELECT, context({ done: new Set(['a', 'c']), foundByPc: new Set(['c']), extras: () => both }))
    expect(made.extras).toEqual({ notes: 0, dx: 0, only: [] })
  })

  it('AC-18505.3: 메모 넣을 사람이 없어도 이 사람이 있으면 안내로 막지 않고, 없으면 지금 안내 그대로다', () => {
    const rows = [visit('a')]
    const none = inputTargets(rows, SELECT, context({ done: new Set(['a']) }))
    expect(none.problem).toContain('입력할 환자가 없습니다')
    expect(none).not.toHaveProperty('extras')
    expect(inputTargets(rows, SELECT, context({ done: new Set(['a']), extras: () => null })).problem).toBe(none.problem)
    const only = inputTargets(rows, SELECT, context({ done: new Set(['a']), extras: () => ({ notes: true, dx: false }) }))
    expect(only.problem).toBeNull()
    expect(only.extras).toEqual({ notes: 1, dx: 0, only: ['a'] })
  })

  it('AC-18505.3: 메모 넣을 사람과 합쳐 500명까지만 들고, 메모 넣을 사람은 줄지 않는다', () => {
    const rows = [...Array.from({ length: 498 }, (_, i) => visit(`m${i}`)), ...Array.from({ length: 5 }, (_, i) => visit(`x${i}`, { hasMemo: false, text: '' }))]
    const made = inputTargets(rows, SELECT, context({ extras: (key) => (key.startsWith('x') ? { notes: true, dx: false } : null) }))
    expect(made.batch).toHaveLength(498)
    expect(made.extras).toEqual({ notes: 2, dx: 0, only: ['x0', 'x1'] })
  })
})

describe('AC-18511 특정내역 문구', () => {
  const TPL = '{한글부위} 통증으로 {처방명} 시행함.'
  const MADE = '경추부 통증으로 도수치료 시행함.'
  const withTpl = (over: Partial<ExtraSource> = {}) => source({ codes: [{ code: '도수', name: '도수치료', tpl: TPL }], made: () => MADE, ...over })
  const note = (over: Partial<ExtraSource> = {}) => visitExtra(withTpl(over)).notes[0]
  const KEY = noteKey('v1', '도수')

  it('AC-18511.2: 350자 · 700바이트를 넘거나 모르는 자동 채움 · 개인정보 모양이 있으면 까닭을 준다', () => {
    const problem = (tpl: string) => noteCodeProblem([], { code: '도수', name: '', tpl })
    expect(problem(TPL)).toBeNull()
    expect(problem(NOTE_TOKENS.map((token) => `{${token}}`).join(' '))).toBeNull()
    expect(problem('가'.repeat(350))).toBeNull()
    expect(problem('가'.repeat(351))).toBe('tplLong')
    for (const tpl of ['{환자명} 통증', '{ 부위 }', '{부위', '부위}', '{}']) expect(problem(tpl), tpl).toBe('tplToken')
    for (const tpl of ['문의 010-1234-5678', '900101-1234567 확인']) expect(problem(tpl), tpl).toBe('private')
  })

  it('AC-18511.2: 읽은 문구는 다듬고, 쓸 수 없는 문구만 버린 채 코드와 이름은 남긴다', () => {
    expect(readNoteCodes([{ code: '도수', name: '도수치료', tpl: `  ${TPL}\r\n` }, { code: 'A1', name: '', tpl: '{환자명}' }, { code: 'A2', name: '', tpl: '   ' }, { code: 'A3', name: '', tpl: 3 }])).toEqual([
      { code: '도수', name: '도수치료', tpl: TPL },
      { code: 'A1', name: '' },
      { code: 'A2', name: '' },
      { code: 'A3', name: '' },
    ])
  })

  it('AC-18511.4: 고치지 않았으면 만든 글이 칸에 있고, 고쳤으면 고친 글이 있다. 문구가 없는 처방은 지금 그대로다', () => {
    expect(note()).toEqual({ code: '도수', name: '도수치료', text: MADE, made: MADE, auto: true })
    expect(note({ drafts: new Map([[KEY, '고친 글']]) })).toEqual({ code: '도수', name: '도수치료', text: '고친 글', made: MADE })
    expect(visitExtra(source({ made: () => MADE })).notes[0]).toEqual({ code: '도수', name: '도수치료', text: '' })
  })

  it('AC-18511.4: 비트에 다른 글이 있으면 저절로 채우지 않고, 만든 글과 같은 글이면 들어 있는 것이다', () => {
    const inBit = (text: string) => new Map([['도수', text]])
    expect(note({ inBit: inBit('목 통증') })).toEqual({ code: '도수', name: '도수치료', text: '', inBit: '목 통증', made: MADE })
    expect(note({ inBit: inBit(MADE) })).toMatchObject({ text: MADE, auto: true })
    expect(note({ inBit: inBit(' ') })).toMatchObject({ text: MADE, auto: true })
    expect(note({ inBit: inBit('목 통증'), drafts: new Map([[KEY, MADE]]) })).toMatchObject({ text: MADE, inBit: '목 통증' })
  })

  it('AC-18511.4 AC-18511.5: 일부러 비운 칸은 빈칸으로 보이고 보내지 않는다', () => {
    const extra = visitExtra(withTpl({ drafts: new Map([[KEY, KEPT_BLANK]]) }))
    expect(extra.notes[0]).toEqual({ code: '도수', name: '도수치료', text: '', made: MADE })
    expect(pendingExtra(extra)).toBeNull()
  })

  it('AC-18511.5: 만든 글도 쓴 글처럼 보내고, 보호환자도 같다. 넣은 뒤에는 다시 보내지 않는다', () => {
    for (const medicaid of [false, true]) expect(pendingExtra(visitExtra(withTpl({ medicaid })))).toEqual({ notes: [{ code: '도수', text: MADE, ifEmpty: true }], dx: [] })
    expect(pendingExtra(visitExtra(withTpl({ done: new Map([[KEY, MADE]]) })))).toBeNull()
    expect(pendingExtra(visitExtra(withTpl({ inBit: new Map([['도수', MADE]]) })))).toBeNull()
    expect(pendingExtra(visitExtra(withTpl({ inBit: new Map([['도수', '목 통증']]) })))).toBeNull()
    expect(pendingExtra(visitExtra(withTpl({ inBit: new Map([['도수', '목 통증']]), drafts: new Map([[KEY, MADE]]) })))).toEqual({ notes: [{ code: '도수', text: MADE }], dx: [] })
  })

  it('AC-18511.5: 채우지 못한 칸이 남은 글은 만든 글이든 쓴 글이든 보내지 않는다', () => {
    expect(noteHoles('[부위 확인] 통증, [좌우 확인] {회차} 시행. [부위 확인]')).toEqual(['[부위 확인]', '[좌우 확인]', '{회차}'])
    expect(noteHoles('골절 여부 확인 위해 [1] 시행함')).toEqual([])
    expect(pendingExtra(visitExtra(withTpl({ made: () => '[부위 확인] 통증' })))).toBeNull()
    expect(pendingExtra(visitExtra(withTpl({ drafts: new Map([[KEY, '[부위 확인] 통증 호전']]) })))).toBeNull()
  })
})
