import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  LEDGER_EDITED_FIELDS,
  SHARE_CELLS_MAX,
  SHARE_CHART_MAX,
  SHARE_FIELDS,
  type RsvKind,
  type SunapEdit,
  type SunapEditField,
  type SunapFixedDay,
  type SunapLocalDay,
  type SunapShareCell,
  type SunapShareValue,
} from '@/types/sunap'
import { ackShared, isShareChart, mergeShared, outboxCells, shareValue, withUnsent, type BitValues, type ShareServer } from './share'

// 수납일지 함께 보기 규칙(spec sunap-share REQ-1102). 차트번호·금액·비고·날짜는 모두 지어낸 값이다

// 이 PC 장부의 비트 값(고친 칸 없는 값). 21004는 장부에 있고 30001은 없다(늦게 온 환자)
const BIT: BitValues = new Map([
  ['10231', { cash: 0, card: 15000, transfer: 0, unpaid: 0, block: true, pt: true }],
  ['10877', { cash: 4700, card: 0, transfer: 0, unpaid: 0, block: false, pt: true }],
  ['21004', { cash: 0, card: 23400, transfer: 0, unpaid: 0, block: true, pt: false }],
])
const AT = '2026-12-03T09:30:00.000Z'
const PHONE_NOTE = '010-0000-0000 전화 요망'
const ID_NOTE = '900101-1234567'

const cell = (chart: string, field: SunapEditField, value: SunapShareValue): SunapShareCell => ({ chart, field, value })
const server = (cells: SunapShareCell[], more: Partial<ShareServer> = {}): ShareServer =>
  frozen({ cells, closedAt: null, fixed: null, ...more })

// 받은 값을 바꾸면 바로 TypeError가 나게 얼린다(모듈은 strict mode)
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) frozen(inner)
    Object.freeze(value)
  }
  return value
}

describe('AC-1102.1·AC-1102.2 함께 보기 모양(types/sunap.ts)', () => {
  it('AC-1102.1: SHARE_FIELDS는 고친 칸 이름 여덟(SunapEdit 열쇠와 같음, 장부 고친 칸 이름을 모두 담음)이다', () => {
    expect(SHARE_FIELDS).toEqual(['cash', 'card', 'transfer', 'unpaid', 'block', 'pt', 'rsv', 'note'])
    expectTypeOf<SunapEditField>().toEqualTypeOf<keyof SunapEdit>()
    expect(LEDGER_EDITED_FIELDS.filter((field) => !(SHARE_FIELDS as readonly string[]).includes(field))).toEqual([])
  })

  it('AC-1102.2: 차트번호 20자·칸 3,000개 한도와 PC 저장 unsent·고정값·칸 모양', () => {
    expect(SHARE_CHART_MAX).toBe(20)
    expect(SHARE_CELLS_MAX).toBe(3000)
    expectTypeOf<SunapLocalDay['unsent']>().toEqualTypeOf<{ [chart: string]: SunapEditField[] } | undefined>()
    expectTypeOf<SunapShareValue>().toEqualTypeOf<number | boolean | string | null>()
    expectTypeOf<SunapShareCell>().toEqualTypeOf<{ chart: string; field: SunapEditField; value: SunapShareValue }>()
    expectTypeOf<SunapFixedDay>().toEqualTypeOf<{ late: boolean; fixed: { [chart: string]: RsvKind } }>()
  })
})

describe('AC-1102.1 withUnsent: 고친 칸 → 아직 안 보낸 칸', () => {
  it('AC-1102.1: 새로 생긴 칸·값이 바뀐 칸·지운 칸이 unsent[차트]에 칸 차례로 더해진다', () => {
    const before = frozen<SunapLocalDay>({ edits: { '10231': { cash: 5000, note: '다음 주 수요일' } } })
    const after = frozen<SunapLocalDay>({ edits: { '10231': { cash: 6000, card: 12000 } } })
    expect(withUnsent(before, after, '10231')).toEqual({
      edits: { '10231': { cash: 6000, card: 12000 } },
      unsent: { '10231': ['cash', 'card', 'note'] },
    })
  })

  it('AC-1102.1: 차트의 고친 칸이 모두 없어져도(되돌리기) 지운 칸이 unsent에 든다', () => {
    const before = frozen<SunapLocalDay>({ edits: { '10231': { block: false, rsv: 'inj' } }, late: false })
    const after = frozen<SunapLocalDay>({ late: false })
    expect(withUnsent(before, after, '10231')).toEqual({ late: false, unsent: { '10231': ['block', 'rsv'] } })
  })

  it('AC-1102.1: 0원·거짓 값도 값이다(없던 칸에 0·false가 생기면 바뀐 칸)', () => {
    const before = frozen<SunapLocalDay>({})
    const after = frozen<SunapLocalDay>({ edits: { '10231': { card: 0, pt: false } } })
    expect(withUnsent(before, after, '10231').unsent).toEqual({ '10231': ['card', 'pt'] })
  })

  it('AC-1102.1: 이미 unsent에 있는 칸은 겹치지 않고 칸 차례(cash·card·transfer·unpaid·block·pt·rsv·note)로 선다', () => {
    const before = frozen<SunapLocalDay>({ edits: { '10231': { note: '가' } }, unsent: { '10231': ['pt', 'note'] } })
    const after = frozen<SunapLocalDay>({
      edits: { '10231': { note: '나', unpaid: 1000, transfer: 3000 } },
      unsent: { '10231': ['pt', 'note'] },
    })
    expect(withUnsent(before, after, '10231').unsent).toEqual({ '10231': ['transfer', 'unpaid', 'pt', 'note'] })
  })

  it('AC-1102.1: 바뀐 칸이 없으면 받은 뒤 값 그대로이고, 다른 차트의 unsent는 그대로다', () => {
    const before = frozen<SunapLocalDay>({ edits: { '10231': { cash: 5000 }, '10877': { pt: false } }, unsent: { '10877': ['pt'] } })
    const same = frozen<SunapLocalDay>({ edits: { '10231': { cash: 5000 }, '10877': { pt: false } }, unsent: { '10877': ['pt'] } })
    expect(withUnsent(before, same, '10231')).toBe(same)
    const changed = frozen<SunapLocalDay>({ edits: { '10231': { cash: 6000 }, '10877': { pt: false } }, unsent: { '10877': ['pt'] } })
    expect(withUnsent(before, changed, '10231')).toEqual({ ...changed, unsent: { '10877': ['pt'], '10231': ['cash'] } })
  })

  it('AC-1102.1: 고른 차트만 본다(다른 차트에서 바뀐 칸은 더하지 않는다)', () => {
    const before = frozen<SunapLocalDay>({ edits: { '10877': { pt: false } } })
    const after = frozen<SunapLocalDay>({ edits: { '10231': { cash: 5000 } } })
    expect(withUnsent(before, after, '21004')).toBe(after)
    expect(withUnsent(before, after, '10231').unsent).toEqual({ '10231': ['cash'] })
  })
})

describe('AC-1102.2 outboxCells·isShareChart·shareValue: 서버로 보낼 칸', () => {
  it('AC-1102.2: unsent의 칸마다 {chart, field, value}(지금 값, 없으면 null)를 차트 차례·칸 차례로 돌려준다', () => {
    const local = frozen<SunapLocalDay>({
      edits: { '10231': { cash: 6000, card: 12000, note: '다음 주 수요일' }, '10877': { rsv: 'inj' } },
      unsent: { '10231': ['card', 'note'], '10877': ['pt', 'rsv'] },
    })
    expect(outboxCells(local, false)).toEqual({
      cells: [cell('10231', 'card', 12000), cell('10231', 'note', '다음 주 수요일'), cell('10877', 'pt', null), cell('10877', 'rsv', 'inj')],
      held: 0,
    })
  })

  it('AC-1102.2: unsent가 없으면 빈 목록이다', () => {
    expect(outboxCells(frozen({ edits: { '10231': { cash: 6000 } } }), false)).toEqual({ cells: [], held: 0 })
    expect(outboxCells(frozen({}), false)).toEqual({ cells: [], held: 0 })
    expect(outboxCells(frozen({}), true)).toEqual({ cells: [], held: 0 })
  })

  it('AC-1102.2: all이면 값이 있는 모든 고친 칸(0원·거짓 포함) + unsent의 지운 칸이다', () => {
    const local = frozen<SunapLocalDay>({
      edits: { '10231': { note: '가', block: false, cash: 6000 }, '21004': { transfer: 0 } },
      unsent: { '10231': ['card'], '10877': ['pt'] },
    })
    expect(outboxCells(local, true)).toEqual({
      cells: [
        cell('10231', 'cash', 6000),
        cell('10231', 'card', null),
        cell('10231', 'block', false),
        cell('10231', 'note', '가'),
        cell('10877', 'pt', null),
        cell('21004', 'transfer', 0),
      ],
      held: 0,
    })
  })

  it('AC-1102.2: 차트 차례는 열쇠가 나온 차례(unsent 먼저, 그다음 edits)이고 칸 차례는 SHARE_FIELDS다', () => {
    const local = frozen<SunapLocalDay>({
      edits: { 'B-2': { note: '가', rsv: 'none', pt: true, unpaid: 100 }, 'A-1': { cash: 1 } },
      unsent: { 'C-3': ['note'], 'B-2': ['note', 'unpaid'] },
    })
    expect(outboxCells(local, false).cells).toEqual([cell('C-3', 'note', null), cell('B-2', 'unpaid', 100), cell('B-2', 'note', '가')])
    expect(outboxCells(local, true).cells).toEqual([
      cell('C-3', 'note', null),
      cell('B-2', 'unpaid', 100),
      cell('B-2', 'pt', true),
      cell('B-2', 'rsv', 'none'),
      cell('B-2', 'note', '가'),
      cell('A-1', 'cash', 1),
    ])
  })

  it('AC-1102.2: 비고가 개인정보 모양(010-0000-0000·900101-1234567)이면 value는 null이고 그 수가 held다', () => {
    const local = frozen<SunapLocalDay>({
      edits: { '10231': { note: PHONE_NOTE }, '10877': { cash: 3000, note: ID_NOTE }, '21004': { note: '수요일 오전' } },
      unsent: { '10231': ['note'], '10877': ['cash', 'note'], '21004': ['note'] },
    })
    const expected = {
      cells: [cell('10231', 'note', null), cell('10877', 'cash', 3000), cell('10877', 'note', null), cell('21004', 'note', '수요일 오전')],
      held: 2,
    }
    expect(outboxCells(local, false)).toEqual(expected)
    expect(outboxCells(local, true)).toEqual(expected)
  })

  it('AC-1102.2: 차트번호가 1~20자가 아니면(빈 글·21자) 그 칸은 싣지 않는다', () => {
    const long = '1'.repeat(21)
    const max = '2'.repeat(20)
    const local = frozen<SunapLocalDay>({
      edits: { [long]: { cash: 1000 }, [max]: { cash: 2000 }, '': { note: '가' } },
      unsent: { [long]: ['cash'], [max]: ['cash'], '': ['note'] },
    })
    expect(outboxCells(local, false)).toEqual({ cells: [cell(max, 'cash', 2000)], held: 0 })
    expect(outboxCells(local, true)).toEqual({ cells: [cell(max, 'cash', 2000)], held: 0 })
  })

  it('AC-1102.2: isShareChart = 1~20자(DB 제약처럼 제어 문자는 아님)', () => {
    expect(isShareChart('1')).toBe(true)
    expect(isShareChart('10231')).toBe(true)
    expect(isShareChart('9'.repeat(SHARE_CHART_MAX))).toBe(true)
    expect(isShareChart('__proto__')).toBe(true)
    expect(isShareChart('')).toBe(false)
    expect(isShareChart('9'.repeat(SHARE_CHART_MAX + 1))).toBe(false)
    expect(isShareChart('102\n31')).toBe(false)
    expect(isShareChart('10231\u0000')).toBe(false)
    expect(isShareChart('\u007f')).toBe(false)
  })

  it('AC-1102.2: shareValue — 개인정보 모양 비고만 null·held, 나머지는 값 그대로(없으면 null)', () => {
    expect(shareValue('note', PHONE_NOTE)).toEqual({ value: null, held: true })
    expect(shareValue('note', ID_NOTE)).toEqual({ value: null, held: true })
    expect(shareValue('note', '다음 주 수요일')).toEqual({ value: '다음 주 수요일', held: false })
    expect(shareValue('note', undefined)).toEqual({ value: null, held: false })
    expect(shareValue('note', null)).toEqual({ value: null, held: false })
    expect(shareValue('cash', 0)).toEqual({ value: 0, held: false })
    expect(shareValue('cash', undefined)).toEqual({ value: null, held: false })
    expect(shareValue('block', false)).toEqual({ value: false, held: false })
    expect(shareValue('rsv', 'k1a2b3c')).toEqual({ value: 'k1a2b3c', held: false })
  })
})

describe('AC-1102.3 mergeShared: 서버 칸 합치기', () => {
  it('AC-1102.3: (가) unsent에 있는 칸은 서버 값으로 바꾸지 않는다', () => {
    const local = frozen<SunapLocalDay>({
      edits: { '10231': { cash: 5000, note: '다음 주 수요일' }, '10877': { pt: false, rsv: 'visit' } },
      unsent: { '10877': ['pt'] },
    })
    const got = mergeShared(
      local,
      server([cell('10877', 'pt', true), cell('10231', 'cash', 5000), cell('10231', 'note', '다음 주 수요일'), cell('10877', 'rsv', 'visit')]),
      BIT,
    )
    expect(got).toEqual({ local, changed: false, taken: 0, needFixed: false })
    expect(got.local).toBe(local)
  })

  it('AC-1102.3: (가) unsent에 있는 지운 칸도 서버 값이 되살리지 않는다', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { cash: 5000 } }, unsent: { '10231': ['note'] } })
    const got = mergeShared(local, server([cell('10231', 'cash', 5000), cell('10231', 'note', '옛 비고')]), BIT)
    expect(got.local).toBe(local)
    expect(got.changed).toBe(false)
  })

  it('AC-1102.3: (가) unsent에 있어도 서버 값이 이 PC가 보낼 값(shareValue)과 같으면 받은 칸으로 치고 unsent에서 뺀다 — 그 뒤 다른 PC의 나중 값을 막지 않는다', () => {
    const local = frozen<SunapLocalDay>({
      edits: { '10231': { cash: 5000, note: PHONE_NOTE }, '10877': { pt: false } },
      unsent: { '10231': ['cash', 'card', 'note'], '10877': ['pt'] },
    })
    const got = mergeShared(
      local,
      server([cell('10231', 'cash', 5000), cell('10231', 'card', null), cell('10231', 'note', null), cell('10877', 'pt', true)]),
      BIT,
    )
    // 같은 값(지운 칸 = null · 개인정보 모양 비고 = null 포함)은 이미 받은 칸, 다른 값(pt)은 아직 안 보낸 칸이라 지킨다
    expect(got).toEqual({
      local: { edits: { '10231': { cash: 5000, note: PHONE_NOTE }, '10877': { pt: false } }, unsent: { '10877': ['pt'] } },
      changed: true,
      taken: 0,
      needFixed: false,
    })
    // 다음 받기: 다른 PC가 나중에 7000으로 고쳤으면 그 값을 받는다(이 PC 옛 값으로 덮지 않음)
    const later = mergeShared(got.local, server([cell('10231', 'cash', 7000), cell('10231', 'note', null), cell('10877', 'pt', true)]), BIT)
    expect(later.local).toEqual({ edits: { '10231': { cash: 7000, note: PHONE_NOTE }, '10877': { pt: false } }, unsent: { '10877': ['pt'] } })
    expect(later.taken).toBe(1)
  })

  it('AC-1102.3: (가) unsent 칸이 모두 서버 값과 같으면 unsent 열쇠를 뺀다', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { cash: 5000 } }, unsent: { '10231': ['cash'] }, late: false })
    const got = mergeShared(local, server([cell('10231', 'cash', 5000)]), BIT)
    expect(got).toEqual({ local: { edits: { '10231': { cash: 5000 } }, late: false }, changed: true, taken: 0, needFixed: false })
  })

  it('AC-1102.3: (다) 서버 값이 null이면 이 PC 칸을 지운다. 차트 칸이 모두 없어지면 차트 열쇠, 고친 차트가 없으면 edits를 뺀다', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { cash: 5000 }, '10877': { pt: false } }, late: false })
    const got = mergeShared(local, server([cell('10231', 'cash', null), cell('10877', 'pt', null)]), BIT)
    expect(got).toEqual({ local: { late: false }, changed: true, taken: 0, needFixed: false })
  })

  it('AC-1102.3: (다) 이 PC에 없는 칸의 null 줄은 아무것도 바꾸지 않는다', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { cash: 5000 } } })
    const got = mergeShared(local, server([cell('10231', 'cash', 5000), cell('10231', 'note', null), cell('21004', 'block', null)]), BIT)
    expect(got.local).toBe(local)
    expect(got.changed).toBe(false)
  })

  it('AC-1102.3: (라) 서버 값이면 이 PC 칸을 그 값으로 한다. taken = 장부 차트에서 새로 생기거나 바뀐 칸 수', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { cash: 5000 } } })
    const got = mergeShared(
      local,
      server([cell('10231', 'cash', 6000), cell('10231', 'rsv', 'inj'), cell('21004', 'note', '오후 다시'), cell('10877', 'block', true)]),
      BIT,
    )
    expect(got).toEqual({
      local: { edits: { '10231': { cash: 6000, rsv: 'inj' }, '10877': { block: true }, '21004': { note: '오후 다시' } } },
      changed: true,
      taken: 4,
      needFixed: false,
    })
  })

  it('AC-1102.3: taken은 같은 값·지운 칸을 세지 않는다', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { cash: 5000, card: 1000 } } })
    const got = mergeShared(local, server([cell('10231', 'cash', 5000), cell('10231', 'card', null)]), BIT)
    expect(got).toEqual({ local: { edits: { '10231': { cash: 5000 } } }, changed: true, taken: 0, needFixed: false })
  })

  it('AC-1102.3: (나) 서버 비고가 null이어도 이 PC 비고가 개인정보 모양이면 그대로 두고, 서버에 다른 비고가 있으면 덮는다', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { note: PHONE_NOTE }, '10877': { note: ID_NOTE } } })
    const got = mergeShared(local, server([cell('10231', 'note', null), cell('10877', 'note', '오후 다시')]), BIT)
    expect(got).toEqual({
      local: { edits: { '10231': { note: PHONE_NOTE }, '10877': { note: '오후 다시' } } },
      changed: true,
      taken: 1,
      needFixed: false,
    })
    // 개인정보 모양이 아닌 비고는 서버 null이면 지운다
    const plain = mergeShared(frozen<SunapLocalDay>({ edits: { '10231': { note: '수요일 오전' } } }), server([cell('10231', 'note', null)]), BIT)
    expect(plain.local).toEqual({})
  })

  it('AC-1102.3: 장부 차트의 금액·Block·물리치료가 그 PC 비트 값과 같아지면 지운다(applyEdit와 같은 규칙)', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { card: 12000, block: false }, '10877': { cash: 3000 } } })
    const got = mergeShared(
      local,
      server([cell('10231', 'card', 15000), cell('10231', 'block', true), cell('10877', 'cash', 4700), cell('21004', 'pt', false)]),
      BIT,
    )
    expect(got).toEqual({ local: {}, changed: true, taken: 0, needFixed: false })
  })

  it('AC-1102.3: 이 PC 장부에 없는 차트의 서버 칸도 PC 저장에 두고 taken에는 세지 않는다', () => {
    const local = frozen<SunapLocalDay>({})
    const got = mergeShared(local, server([cell('30001', 'cash', 0), cell('30001', 'note', '늦게 온 분')]), BIT)
    expect(got).toEqual({ local: { edits: { '30001': { cash: 0, note: '늦게 온 분' } } }, changed: true, taken: 0, needFixed: false })
  })

  it('AC-1102.3: constructor·__proto__ 같은 차트번호도 자기 칸으로 다룬다', () => {
    const got = mergeShared(frozen<SunapLocalDay>({}), server([cell('__proto__', 'cash', 100), cell('constructor', 'note', '가')]), new Map())
    const edits = got.local.edits!
    expect(Object.getPrototypeOf(edits)).toBe(Object.prototype)
    expect(Object.hasOwn(edits, '__proto__')).toBe(true)
    expect(Object.getOwnPropertyDescriptor(edits, '__proto__')?.value).toEqual({ cash: 100 })
    expect(Object.getOwnPropertyDescriptor(edits, 'constructor')?.value).toEqual({ note: '가' })
  })

  it('AC-1102.3: 받은 값(PC 값·서버 칸)을 바꾸지 않는다', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { cash: 5000, card: 1000 } }, unsent: { '10231': ['card'] } })
    const before = structuredClone(local)
    const cells = frozen([cell('10231', 'cash', null), cell('10877', 'note', '가')])
    const got = mergeShared(local, server(cells), BIT)
    expect(local).toEqual(before)
    expect(got.local).not.toBe(local)
  })
})

describe('AC-1102.4 mergeShared: 서버에 없는 칸·마감·고정값', () => {
  it('AC-1102.4: 이 PC에 값이 있는데 서버에 그 칸 줄이 아예 없으면 unsent에 더한다(겹침 없이 칸 차례로)', () => {
    const local = frozen<SunapLocalDay>({
      edits: { '10231': { cash: 5000, note: '다음 주 수요일' }, '10877': { pt: false, rsv: 'inj' } },
      unsent: { '10877': ['rsv'] },
    })
    const got = mergeShared(local, server([cell('10231', 'cash', 5000)]), BIT)
    expect(got).toEqual({
      local: { ...local, unsent: { '10877': ['pt', 'rsv'], '10231': ['note'] } },
      changed: true,
      taken: 0,
      needFixed: false,
    })
  })

  it('AC-1102.4: 서버에 null 줄이 있으면(개인정보 모양 비고를 지켰을 때) unsent에 더하지 않는다', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { note: PHONE_NOTE } } })
    const got = mergeShared(local, server([cell('10231', 'note', null)]), BIT)
    expect(got).toEqual({ local, changed: false, taken: 0, needFixed: false })
  })

  it('AC-1102.4: 서버에서 받은 값과 서버에 없던 이 PC 칸이 함께 있으면 받은 칸은 unsent에 넣지 않는다', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { cash: 5000 } } })
    const got = mergeShared(local, server([cell('10231', 'note', '가')]), BIT)
    expect(got.local).toEqual({ edits: { '10231': { cash: 5000, note: '가' } }, unsent: { '10231': ['cash'] } })
    expect(got.taken).toBe(1)
  })

  it('AC-1102.4: 서버 closedAt이 있으면 이 PC closedAt을 그 값으로 한다', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { cash: 5000 } } })
    const got = mergeShared(local, server([cell('10231', 'cash', 5000)], { closedAt: AT }), BIT)
    expect(got).toEqual({ local: { edits: { '10231': { cash: 5000 } }, closedAt: AT }, changed: true, taken: 0, needFixed: false })
    const other = mergeShared(frozen<SunapLocalDay>({ closedAt: '2026-12-03T08:00:00.000Z' }), server([], { closedAt: AT }), BIT)
    expect(other.local).toEqual({ closedAt: AT })
  })

  it('AC-1102.4: 서버 closedAt이 null이면 이 PC closedAt을 지우고 fixed·late는 남는다', () => {
    const local = frozen<SunapLocalDay>({ closedAt: AT, late: true, fixed: { '10231': 'inj' } })
    const got = mergeShared(local, server([], { closedAt: null, fixed: { late: true, fixed: { '10231': 'inj' } } }), BIT)
    expect(got).toEqual({ local: { late: true, fixed: { '10231': 'inj' } }, changed: true, taken: 0, needFixed: false })
  })

  it('AC-1102.4: 서버 fixed가 있으면 이 PC fixed·late를 서버 값으로 한다', () => {
    const local = frozen<SunapLocalDay>({ fixed: { '10231': 'unknown' }, late: false })
    const fixed = frozen<SunapFixedDay>({ late: true, fixed: { '10231': 'inj', '10877': 'none' } })
    const got = mergeShared(local, server([], { fixed }), BIT)
    expect(got).toEqual({ local: { fixed: { '10231': 'inj', '10877': 'none' }, late: true }, changed: true, taken: 0, needFixed: false })
    const fresh = mergeShared(frozen<SunapLocalDay>({}), server([], { fixed }), BIT)
    expect(fresh.local).toEqual({ fixed: { '10231': 'inj', '10877': 'none' }, late: true })
    // 항목이 하나 빠져도 서버 값 그대로
    const fewer = mergeShared(frozen<SunapLocalDay>({ fixed: { '10231': 'inj', '10877': 'none', '21004': 'etc' }, late: true }), server([], { fixed }), BIT)
    expect(fewer.local).toEqual({ fixed: { '10231': 'inj', '10877': 'none' }, late: true })
    expect(fewer.changed).toBe(true)
  })

  it('AC-1102.4: 서버 fixed가 없고 이 PC에 fixed가 있으면 needFixed가 참이고 PC 값은 그대로다', () => {
    const local = frozen<SunapLocalDay>({ fixed: { '10231': 'inj' }, late: true })
    expect(mergeShared(local, server([]), BIT)).toEqual({ local, changed: false, taken: 0, needFixed: true })
    expect(mergeShared(frozen<SunapLocalDay>({ late: false }), server([]), BIT).needFixed).toBe(false)
  })

  it('AC-1102.4: 값이 하나도 안 바뀌면 같은 값을 돌려주고 changed는 거짓이다', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { cash: 5000 } }, closedAt: AT, late: true, fixed: { '10231': 'inj' } })
    const got = mergeShared(local, server([cell('10231', 'cash', 5000)], { closedAt: AT, fixed: { late: true, fixed: { '10231': 'inj' } } }), BIT)
    expect(got).toEqual({ local, changed: false, taken: 0, needFixed: false })
    expect(got.local).toBe(local)
    const empty = frozen<SunapLocalDay>({})
    expect(mergeShared(empty, server([]), BIT).local).toBe(empty)
  })
})

describe('AC-1102.5 ackShared: 서버가 받은 칸 빼기', () => {
  it('AC-1102.5: 지금 값이 보낸 값과 같은 칸만 unsent에서 빼고, 보내는 사이 다시 고친 칸은 남는다', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { cash: 6000, note: '가' } }, unsent: { '10231': ['cash', 'note'] } })
    expect(ackShared(local, [cell('10231', 'cash', 5000), cell('10231', 'note', '가')])).toEqual({
      edits: { '10231': { cash: 6000, note: '가' } },
      unsent: { '10231': ['cash'] },
    })
  })

  it('AC-1102.5: 개인정보 모양 비고는 null을 보낸 것과 같고 지운 칸도 null과 같다. 빈 차트 열쇠·빈 unsent는 뺀다', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { note: ID_NOTE } }, unsent: { '10231': ['note'], '10877': ['cash'] } })
    expect(ackShared(local, [cell('10231', 'note', null), cell('10877', 'cash', null)])).toEqual({ edits: { '10231': { note: ID_NOTE } } })
  })

  it('AC-1102.5: 남아 있던 빈 차트 열쇠도 뺀다', () => {
    const local = frozen<SunapLocalDay>({ unsent: { '10231': [], '10877': ['pt'] }, late: false })
    expect(ackShared(local, [cell('10877', 'pt', null)])).toEqual({ late: false })
  })

  it('AC-1102.5: unsent에 없는 칸·차트는 보지 않고, 바뀌지 않으면 같은 값을 돌려준다', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { cash: 6000 } }, unsent: { '10231': ['cash'] } })
    expect(ackShared(local, [cell('10877', 'cash', 6000), cell('10231', 'card', null)])).toBe(local)
    expect(ackShared(local, [])).toBe(local)
    const none = frozen<SunapLocalDay>({ edits: { '10231': { cash: 6000 } } })
    expect(ackShared(none, [cell('10231', 'cash', 6000)])).toBe(none)
  })

  it('AC-1102.5: 받은 값을 바꾸지 않는다', () => {
    const local = frozen<SunapLocalDay>({ edits: { '10231': { cash: 6000 } }, unsent: { '10231': ['cash'] } })
    const before = structuredClone(local)
    expect(ackShared(local, frozen([cell('10231', 'cash', 6000)]))).toEqual({ edits: { '10231': { cash: 6000 } } })
    expect(local).toEqual(before)
  })
})
