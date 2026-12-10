import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { BoardCtx, BoardPeriod, CardModel } from '@/types/statsBoard'
import type { UisCaps } from '@/types/uisMerge'
import { blankSources, collectAll, type BoardData, type BoardSources } from '../collect'
import { BOARD_ITEMS, itemById } from '../registry'
import { cardModel, MODELS } from './index'

// 의사랑 합친 자료 덮개(specs/uis-merge design.md §5-2, REQ-11110). 합친 자료(notes.uisCaps)가 있으면 카드 모델 앞에서 덮개 표를 본다:
// 의사랑 엑셀에 없는 칸은 '셀 수 없어요'(회색), 예약은 '다음 단계', 환자별 수납 · 처방량이 모자라면 노란 글 상자. 그 밖 카드는 모델 그대로.
// 시안 카드 표 C(docs/mockups/uis-merge/index.html)의 id · 상태 · 모자란 파일을 그대로 옮겨 registry 항목과 견준다(시안은 고치지 않음)

const PERIOD: BoardPeriod = {
  key: 'm2026-11',
  name: '11월 한 달',
  range: { from: '2026-11-01', to: '2026-11-30' },
  prev: { from: '2026-10-01', to: '2026-10-31' },
  prevName: '10월',
  yoy: null,
  partial: false,
  savedAt: null,
  today: '2026-12-10',
}
const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const FULL: UisCaps = {
  time: false,
  dx: false,
  dose: false,
  stay: false,
  receivable: false,
  nextRsv: false,
  pay: true,
  rxAmount: true,
  payNote: '11월 한 달 일일수입통계 아래쪽 표가 없어요.',
  rxMonths: [],
}

// 시안 C 표(registry.ts BOARD_ITEMS 차례): [id, 상태, 모자란 파일]. 상태 same 지금도 보임 · new 새로 보임 · more 더 채워짐 · na:<까닭> 셀 수 없음 · later:<까닭> 다음 단계
type Need = 'pay' | 'rxamt'
const C: readonly (readonly [string, string, Need?])[] = [
  // 요약
  ['c72', 'more'], ['c85', 'same'], ['c91', 'new'], ['c89', 'same'], ['c101', 'same'], ['c87', 'more'], ['c88', 'same'], ['c92', 'new', 'pay'],
  // 매출
  ['c1', 'same'], ['c5', 'same'], ['c15', 'same'], ['c2', 'same'], ['c3', 'same'], ['c4', 'new', 'rxamt'], ['c9', 'new', 'rxamt'], ['c14', 'new', 'pay'],
  ['c7', 'new', 'pay'], ['c8', 'same'], ['c74', 'na:time'], ['c13', 'new', 'pay'], ['c10', 'same'], ['c11', 'na:recv'], ['c17', 'same'], ['c16', 'new', 'rxamt'],
  // 환자
  ['c18', 'same'], ['c20', 'new'], ['c6', 'new', 'pay'], ['c23', 'later:rsv'], ['c25', 'na:time'], ['c27', 'same'], ['c19', 'more'], ['c22', 'new'],
  ['c21', 'new'], ['c79', 'new'], ['c80', 'new', 'pay'], ['c83', 'new'], ['c81', 'new', 'pay'], ['c82', 'new', 'pay'], ['c84', 'new', 'pay'],
  // 재방문·끊김
  ['c28', 'new'], ['c29', 'new'], ['c41', 'new'], ['c30', 'new'], ['c31', 'new'], ['c32', 'new'], ['c33', 'new'], ['c34', 'new'], ['c35', 'new'], ['c38', 'new'],
  ['c36', 'new'], ['c37', 'new'], ['c39', 'new'], ['c40', 'new'],
  // 진료·처방
  ['cRX', 'new', 'rxamt'], ['c42', 'new'], ['c45', 'new'], ['c46', 'new'], ['c43', 'new'], ['c44', 'new'], ['c47', 'new'], ['c48', 'na:dx'], ['c49', 'na:dx'],
  // 원장님
  ['c24', 'new'], ['c56', 'new', 'pay'], ['c58', 'new'], ['c59', 'new', 'pay'], ['c50', 'new', 'pay'], ['c51', 'new'], ['c52', 'new'], ['c60', 'new', 'pay'],
  ['c53a', 'new'], ['c53b', 'new'], ['c53c', 'new'], ['c53d', 'na:dose'], ['c55', 'new'], ['c54', 'new'], ['c57', 'na:time'],
  // 운영·예약
  ['c70', 'na:time'], ['c102', 'na:stay'], ['c69', 'same'], ['c75', 'na:time'], ['c76', 'na:time'], ['c77', 'same'], ['c71', 'same'],
  ['c97', 'new'], ['c98', 'new', 'pay'], ['c93', 'same'], ['c94', 'same'], ['c96', 'new'],
]
// 시안 T 글(notes.md §12 '카드')
const NA = '의사랑 엑셀로는 셀 수 없어요'
const WHY: Record<string, string> = {
  time: '접수 시각이 의사랑 엑셀에 없어요.',
  stay: '접수·수납 시각이 의사랑 엑셀에 없어요.',
  dx: '상병(아픈 곳)이 의사랑 엑셀에 없어요.',
  dose: "환자마다 투여량이 의사랑 엑셀에 없어요. 처방량 합은 환자 탭 맨 위 '묶음별 처방량'에서 봐요.",
  recv: '미수금으로 받은 돈이 의사랑 엑셀에 따로 없어요.',
}
const LATER = { title: '다음 단계에서 보여요', text: '다음 예약은 의사랑 예약 현황 엑셀을 넣는 다음 단계에서 셀 수 있어요.' }
const PAY_TITLE = '환자별 수납 엑셀을 넣으면 보여요'
const RX_TITLE = '처방량 엑셀을 넣으면 보여요'

const MOCKUP = readFileSync(resolve(process.cwd(), 'docs/mockups/uis-merge/index.html'), 'utf8')

function uisData(caps: UisCaps | null, over: Partial<BoardSources> = {}): BoardData {
  return collectAll({ ...blankSources(PERIOD), clinic: { name: '샘플정형외과의원', emr: 'uisarang', hours: null }, uis: caps === null ? null : { caps }, ...over })
}
const item = (id: string) => {
  const found = itemById(id)
  if (found === undefined) throw new Error(id)
  return found
}
const empty = (title: string, text: string, need = false): CardModel => ({ kind: 'empty', note: need ? { tone: 'need', title, text } : { title, text } })
const ids = (pick: (row: (typeof C)[number]) => boolean) => C.filter(pick).map(([id]) => id)

describe('AC-11110.5 시안 카드 표 C와 registry 항목', () => {
  it('AC-11110.5: 시안 C 표 89개 id는 registry BOARD_ITEMS id와 같은 차례로 같다', () => {
    expect(C).toHaveLength(89)
    expect(C.map(([id]) => id)).toEqual(BOARD_ITEMS.map((one) => one.id))
  })

  it('AC-11110.5: 다 덮였을 때 89개 가운데 77개는 모델이 그리고 11개는 셀 수 없음 · 1개는 다음 단계다', () => {
    const data = uisData(FULL)
    const models = BOARD_ITEMS.map((one) => [one.id, cardModel(one, data, ALL)] as const)
    const na = models.filter(([, got]) => got.kind === 'empty' && got.note.title === NA).map(([id]) => id)
    const later = models.filter(([, got]) => got.kind === 'empty' && got.note.title === LATER.title).map(([id]) => id)
    expect(na).toEqual(ids(([, state]) => state.startsWith('na:')))
    expect(na).toHaveLength(11)
    expect(later).toEqual(['c23'])
    const drawn = BOARD_ITEMS.filter((one) => !na.includes(one.id) && !later.includes(one.id))
    expect(drawn).toHaveLength(77)
    expect(drawn.map((one) => one.id)).toEqual(ids(([, state]) => !state.startsWith('na:') && !state.startsWith('later:')))
    // 77개는 덮개 없이 그 카드 모델 답 그대로다(노란 글 상자도 없음)
    for (const one of drawn) expect(cardModel(one, data, ALL), one.id).toEqual(MODELS[one.id]!(data, ALL))
  })
})

describe('AC-11110.1 · AC-11110.2 셀 수 없는 11개 · 다음 단계 1개', () => {
  it('AC-11110.1: c74 c25 c57 c70 c75 c76 · c102 · c48 c49 · c53d · c11은 셀 수 없어요 + 시안 까닭 글(노란 상자 아님)', () => {
    const data = uisData(FULL)
    for (const [id, state] of C.filter(([, s]) => s.startsWith('na:'))) {
      expect(cardModel(item(id), data, ALL), id).toEqual(empty(NA, WHY[state.slice(3)]!))
    }
    expect(ids(([, s]) => s === 'na:time')).toEqual(['c74', 'c25', 'c57', 'c70', 'c75', 'c76'])
    expect(ids(([, s]) => s === 'na:stay')).toEqual(['c102'])
    expect(ids(([, s]) => s === 'na:dx')).toEqual(['c48', 'c49'])
    expect(ids(([, s]) => s === 'na:dose')).toEqual(['c53d'])
    expect(ids(([, s]) => s === 'na:recv')).toEqual(['c11'])
  })

  it('AC-11110.2: c23은 다음 단계에서 보여요 + 예약 현황 글', () => {
    expect(cardModel(item('c23'), uisData(FULL), ALL)).toEqual(empty(LATER.title, LATER.text))
  })

  it('AC-11110.1 · AC-11110.2: 덮개는 환자별 수납 · 처방량이 없어도 같은 글이다(늘)', () => {
    const data = uisData({ ...FULL, pay: false, rxAmount: false, rxMonths: ['11월'] })
    expect(cardModel(item('c74'), data, ALL)).toEqual(empty(NA, WHY.time!))
    expect(cardModel(item('c23'), data, ALL)).toEqual(empty(LATER.title, LATER.text))
  })

  it('AC-11110.1 · AC-11110.2 · AC-11110.8: 글은 시안 글자 그대로다(카드 아래 글 둘 포함 — 그 글은 models/revenue · patients 시험이 카드에서 본다)', () => {
    const below = ['계좌이체는 의사랑에서 현금에 들어 있어요.', "90일초진은 의사랑 '초진' 가운데 신환이 아닌 접수로 셌어요."]
    for (const text of [NA, ...Object.values(WHY), LATER.title, LATER.text, PAY_TITLE, RX_TITLE, ...below]) expect(MOCKUP, text).toContain(text)
  })
})

describe('AC-11110.3 · AC-11110.4 모자란 파일은 노란 글 상자', () => {
  it('AC-11110.3: 환자별 수납이 셀 날을 다 덮지 않으면 14개(시안 need pay)는 노란 글 상자 + caps.payNote', () => {
    const caps = { ...FULL, pay: false }
    const data = uisData(caps)
    const pay = ids(([, , need]) => need === 'pay')
    expect(pay).toEqual(['c92', 'c14', 'c7', 'c13', 'c6', 'c80', 'c81', 'c82', 'c84', 'c56', 'c59', 'c50', 'c60', 'c98'])
    for (const id of pay) expect(cardModel(item(id), data, ALL), id).toEqual(empty(PAY_TITLE, '11월 한 달 일일수입통계 아래쪽 표가 없어요.', true))
    // 처방량은 있으니 처방 금액 카드는 모델 그대로
    for (const id of ids(([, , need]) => need === 'rxamt')) expect(cardModel(item(id), data, ALL), id).toEqual(MODELS[id]!(data, ALL))
  })

  it('AC-11110.4: 처방량이 보는 범위를 다 덮지 못하면 c4 c9 c16 cRX는 노란 글 상자 + 빈 달을 ·로', () => {
    const data = uisData({ ...FULL, rxAmount: false, rxMonths: ['10월', '11월'] })
    const rx = ids(([, , need]) => need === 'rxamt')
    expect(rx).toEqual(['c4', 'c9', 'c16', 'cRX'])
    for (const id of rx) expect(cardModel(item(id), data, ALL), id).toEqual(empty(RX_TITLE, '처방마다 금액은 기간별처방통계에만 있어요. 10월·11월 치가 없어요.', true))
    // 환자별 수납은 있으니 돈 카드는 모델 그대로
    for (const id of ids(([, , need]) => need === 'pay')) expect(cardModel(item(id), data, ALL), id).toEqual(MODELS[id]!(data, ALL))
    // 시안 글과 같은 꼴(한 달이면 `11월 치가 없어요.`)
    const one = cardModel(item('c4'), uisData({ ...FULL, rxAmount: false, rxMonths: ['11월'] }), ALL)
    expect(one.kind === 'empty' && MOCKUP.includes(one.note.text)).toBe(true)
  })

  it('AC-11110.3 · AC-11110.4: 덮개는 거르기(흐리게)보다 먼저다', () => {
    const data = uisData({ ...FULL, pay: false })
    const group: BoardCtx = { ...ALL, rx: { kind: 'group', key: 'tx' } }
    expect(item('c14').rx).toBe(false)
    expect(cardModel(item('c14'), data, group)).toEqual(empty(PAY_TITLE, FULL.payNote, true))
    expect(item('c11').doc).toBe(false)
    expect(cardModel(item('c11'), data, { ...ALL, doc: '01' })).toEqual(empty(NA, WHY.recv!))
  })
})

describe('AC-11110.7 합친 자료가 없으면 지금 의사랑 글 그대로', () => {
  it('AC-11110.7: notes.uisCaps가 없으면 덮개를 보지 않고 모델이 지금 의사랑 글을 낸다', () => {
    const data = uisData(null)
    expect(data.notes.uisarang).toBe(true)
    expect(cardModel(item('c14'), data, ALL)).toEqual({ kind: 'empty', note: { title: '', text: '의사랑 의원은 셀 수 없어요' } })
    for (const one of BOARD_ITEMS) {
      const got = cardModel(one, data, ALL)
      if (got.kind !== 'empty') continue
      expect([NA, LATER.title, PAY_TITLE, RX_TITLE], one.id).not.toContain(got.note.title)
      expect(got.note.tone, one.id).toBeUndefined()
    }
  })
})
