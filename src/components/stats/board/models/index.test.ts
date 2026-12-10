import { describe, expect, it, vi } from 'vitest'
import type { BoardCtx, CardModel } from '@/types/statsBoard'
import type { UisCaps } from '@/types/uisMerge'
import type { BoardData, ModelMap } from '../collect'
import { BOARD_ITEMS, itemById } from '../registry'
import { MODELS, NOT_READY, cardModel } from './index'

// 모델 묶음(stats-board design.md §1): 탭 모델 일곱을 합치고, 모델이 없는 항목은 '준비 중'이다.
// 거르기를 따를 수 없는 항목(처방별 ○ 아님 · 원장님별 ○ 아님)은 모델을 부르지 않고 흐리게(dim) 한다.
// 탭 모델은 Phase 2 탭 TASK가 채우므로 여기서는 가짜 두 개만 넣고, 진짜 탭 파일은 '제 탭 항목만 가진다'만 본다
const OK: CardModel = { kind: 'ok', num: { value: 3, unit: '건', digits: 0 }, phrase: null, delta: null, viz: null, alt: null, compare: null, table: { head: [], rows: [], lefts: [] }, tags: [] }
const model = vi.hoisted(() => ({ calls: 0 }))
vi.mock('./summary', () => ({
  MODELS: {
    c88: () => {
      model.calls += 1
      return { kind: 'ok', num: { value: 3, unit: '건', digits: 0 }, phrase: null, delta: null, viz: null, alt: null, compare: null, table: { head: [], rows: [], lefts: [] }, tags: [] }
    },
  },
}))
vi.mock('./revenue', () => ({ MODELS: { c3: () => ({ kind: 'empty', note: { title: '자료 없음', text: '도우미를 업데이트하면 보여요' } }) } }))
vi.mock('./patients', () => ({ MODELS: {} }))
vi.mock('./retention', () => ({ MODELS: {} }))
vi.mock('./rx', () => ({ MODELS: {} }))
vi.mock('./people', () => ({ MODELS: {} }))
vi.mock('./ops', () => ({ MODELS: {} }))

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const DATA = {} as BoardData
const item = (id: string) => {
  const found = itemById(id)
  if (found === undefined) throw new Error(id)
  return found
}

describe('AC-10001.1 모델 묶음: 항목(BOARD_ITEMS) 모두 카드 모델 하나를 받는다', () => {
  it('AC-10001.1: 모델이 없는 항목은 준비 중 빈 자리이고 있는 항목은 그 모델 답이다', () => {
    expect(NOT_READY).toEqual({ kind: 'empty', note: { title: '', text: '준비 중' } })
    expect(cardModel(item('c88'), DATA, ALL)).toEqual(OK)
    expect(cardModel(item('c3'), DATA, ALL)).toEqual({ kind: 'empty', note: { title: '자료 없음', text: '도우미를 업데이트하면 보여요' } })
    for (const one of BOARD_ITEMS) {
      const got = cardModel(one, DATA, ALL)
      if (MODELS[one.id] === undefined) expect(got, one.id).toEqual(NOT_READY)
      else expect(got.kind, one.id).not.toBe('dim')
    }
    expect(Object.keys(MODELS).sort()).toEqual(['c3', 'c88'])
  })

  it('AC-10001.1: 처방 거르기가 켜지면 처방별 ○가 아닌 항목은 모델을 부르지 않고 흐리게(rx), ○ 항목은 모델을 부른다', () => {
    const ctx: BoardCtx = { ...ALL, rx: { kind: 'group', key: 't0123456789abcdef' } }
    expect(item('c3').rx).toBe(false)
    expect(cardModel(item('c3'), DATA, ctx)).toEqual({ kind: 'dim', why: 'rx' })
    const before = model.calls
    expect(item('c88').rx).toBe(true)
    expect(cardModel(item('c88'), DATA, ctx)).toEqual(OK)
    expect(model.calls).toBe(before + 1)
    expect(cardModel(item('c101'), DATA, { ...ALL, rx: { kind: 'code', code: 'DS060' } })).toEqual({ kind: 'dim', why: 'rx' })
  })

  it('AC-10001.1: 원장님 거르기가 켜지면 원장님별 ○가 아닌 항목은 흐리게(doc), 둘 다 켜지면 처방 쪽을 먼저 말한다', () => {
    const ctx: BoardCtx = { ...ALL, doc: '01' }
    expect(item('c101').doc).toBe(false)
    expect(cardModel(item('c101'), DATA, ctx)).toEqual({ kind: 'dim', why: 'doc' })
    expect(cardModel(item('c88'), DATA, ctx)).toEqual(OK)
    expect(cardModel(item('c101'), DATA, { ...ctx, rx: { kind: 'group', key: 'tx' } })).toEqual({ kind: 'dim', why: 'rx' })
    // 거르기가 다 꺼져 있으면 흐리게 하지 않는다
    expect(BOARD_ITEMS.map((one) => cardModel(one, DATA, ALL).kind)).not.toContain('dim')
  })
})

describe('AC-11110.1 · AC-11110.3 합친 의사랑 자료 덮개(notes.uisCaps)는 모델 · 흐리게보다 먼저', () => {
  const CAPS: UisCaps = {
    time: false,
    dx: false,
    dose: false,
    stay: false,
    receivable: false,
    nextRsv: false,
    pay: false,
    rxAmount: true,
    payNote: '최근 30일 일일수입통계 아래쪽 표가 없어요.',
    rxMonths: [],
  }
  const UIS = { notes: { helperOld: false, uisarang: false, uisCaps: CAPS } } as BoardData

  it('AC-11110.1: 덮개 표에 있는 카드는 모델을 부르지 않고 덮개 글이다', () => {
    const models = MODELS as ModelMap
    const spy = vi.fn(() => OK)
    models.c74 = spy
    try {
      expect(cardModel(item('c74'), UIS, ALL)).toEqual({ kind: 'empty', note: { title: '의사랑 엑셀로는 셀 수 없어요', text: '접수 시각이 의사랑 엑셀에 없어요.' } })
      expect(spy).not.toHaveBeenCalled()
      // 덮개가 없으면 그 모델을 그대로 부른다
      expect(cardModel(item('c74'), DATA, ALL)).toEqual(OK)
      expect(spy).toHaveBeenCalledTimes(1)
    } finally {
      delete models.c74
    }
  })

  it('AC-11110.3: 덮개는 거르기 흐리게(dim)보다 먼저 본다 — 덮지 않는 카드는 지금 규칙 그대로', () => {
    expect(cardModel(item('c14'), UIS, { ...ALL, rx: { kind: 'group', key: 'tx' } })).toEqual({
      kind: 'empty',
      note: { tone: 'need', title: '환자별 수납 엑셀을 넣으면 보여요', text: '최근 30일 일일수입통계 아래쪽 표가 없어요.' },
    })
    expect(cardModel(item('c3'), UIS, { ...ALL, rx: { kind: 'group', key: 'tx' } })).toEqual({ kind: 'dim', why: 'rx' })
    const before = model.calls
    expect(cardModel(item('c88'), UIS, ALL)).toEqual(OK)
    expect(model.calls).toBe(before + 1)
  })
})

describe('AC-10001.1 탭 모델 파일은 제 탭 항목만 가진다(Phase 2 탭 TASK가 서로 겹치지 않게)', () => {
  const TAB_FILES = ['summary', 'revenue', 'patients', 'retention', 'rx', 'people', 'ops'] as const

  it.each(TAB_FILES)('AC-10001.1: models/%s.ts의 열쇠는 그 탭 항목이다', async (tab) => {
    const real = await vi.importActual<{ MODELS: ModelMap }>(`./${tab}`)
    for (const id of Object.keys(real.MODELS)) expect(itemById(id)?.tab, `${tab} ${id}`).toBe(tab)
  })
})
