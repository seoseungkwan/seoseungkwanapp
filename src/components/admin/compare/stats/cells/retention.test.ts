import { describe, expect, it } from 'vitest'
import type { BoardData, BoardSlices } from '@/components/stats/board/collect'
import type { RetentionSlice } from '@/components/stats/board/collect/retention'
import { OCT_PERIOD, Q12, Q30, TODAY, retentionBoard, retentionSources } from '@/components/stats/board/fixtures/retention'
import { cardModel } from '@/components/stats/board/models'
import { itemById } from '@/components/stats/board/registry'
import type { BoardCtx, ItemId } from '@/types/statsBoard'
import { noteWords } from '../period'
import { whyOf } from '../reasons'
import type { CardSpec, CellInput } from '../types'
import { RETENTION_SPECS } from './retention'

// 의원 비교 재방문·끊김 14장(spec compare-all design.md §7 '재방문·끊김 14'). 자료는 통계 탭 시험의 지어낸 환자 열두 명이고,
// 기대 값은 그 환자들의 날짜를 손으로 센 것이다(fixtures/retention.ts 머리 글)
const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const WORDS = noteWords({ kind: 'month', month: '2026-10' }, TODAY)
const SRC = retentionSources(OCT_PERIOD)
const OCT = retentionBoard(OCT_PERIOD)

const specOf = (id: ItemId): CardSpec => RETENTION_SPECS.find((one) => one.id === id)!
function inputOf(id: ItemId, data: BoardData): CellInput {
  const item = itemById(id)!
  return { item, data, model: cardModel(item, data, CTX), src: SRC, picks: [] }
}
const cellOf = (id: ItemId, data: BoardData) => specOf(id).cell(inputOf(id, data))
const whyIn = (id: ItemId, data: BoardData) => whyOf({ spec: specOf(id), saved: 'ready', hasDays: true, out: cellOf(id, data), model: inputOf(id, data).model })
const textOf = (id: ItemId, data: BoardData) => {
  const out = cellOf(id, data)
  return out?.kind === 'num' ? specOf(id).fmt!(out.value) : null
}
const withSlice = (data: BoardData, over: Partial<RetentionSlice>): BoardData => ({ ...data, slices: { ...data.slices, retention: { ...data.slices.retention, ...over } } })
/** 그 달들의 달 숫자가 없는 자료 */
const without = (data: BoardData, ...months: string[]) =>
  withSlice(data, { months: Object.fromEntries(Object.entries(data.slices.retention.months).filter(([month]) => !months.includes(month))) })
const noGroups = (data: BoardData): BoardData => ({ ...data, clinic: { ...data.clinic, groups: [] } })

describe('AC-12509.4 재방문·끊김 14장의 꼴 · 방향 · 작은 글', () => {
  it('AC-12509.4: 번호 · 꼴 · 방향 · 작은 글 · 저장본 · 달 · 옛 달이 §7 표와 같고 차례도 같다(의사랑은 모두 안 됨)', () => {
    expect(RETENTION_SPECS.map((one) => [one.id, one.shape, one.dir, one.note(WORDS), one.snap, one.months === true, one.old])).toEqual([
      ['c28', 'num', 1, '30일 안에 다시 온 신환', false, false, 'month'],
      ['c29', 'num', 1, '다시 온 신환 가운데 7일 안', false, false, 'month'],
      ['c41', 'text', 0, '다음에 받기까지 보통', true, false, 'no'],
      ['c30', 'text', 0, '30일 안에 가장 많이 또 받는 치료', true, false, 'no'],
      ['c31', 'text', 0, '3번 넘게 받은 신환', true, false, 'no'],
      ['c32', 'num', -1, '10월 신환 가운데', false, true, 'today'],
      ['c33', 'num', 1, '다음 달 말까지 다시 온 신환', false, true, 'today'],
      ['c34', 'num', 0, '같은 원장님께 다시 온 신환', true, false, 'no'],
      ['c35', 'num', 1, '최근 90일 안에 온 환자', false, true, 'today'],
      ['c38', 'text', 0, '끊기기 전에 가장 많이 받은 치료', true, false, 'no'],
      ['c36', 'num', -1, '11월에 끊긴 환자', false, true, 'today'],
      ['c37', 'num', 1, '10월 신환 가운데 다음 달에도 온', true, false, 'no'],
      ['c39', 'num', 1, '예약 날 앞뒤 3일 안에 옴', true, false, 'no'],
      ['c40', 'num', 1, '14일 안에 다시 온 환자', true, false, 'no'],
    ])
    for (const one of RETENTION_SPECS) {
      expect(one.fmt !== undefined, one.id).toBe(one.shape === 'num')
      expect(one.uis, one.id).toBe(false)
      expect(one.single, one.id).toBe(one.id === 'c34' ? 'blank' : undefined)
    }
  })
})

describe('AC-12506.2 모델의 큰 숫자를 그대로 쓰는 카드', () => {
  it('AC-12506.2: c28 · c32 · c35 · c36 · c39 · c40의 값은 통계 탭 모델 숫자와 같다(세 기간)', () => {
    for (const period of [OCT_PERIOD, Q30, Q12]) {
      const data = retentionBoard(period)
      for (const id of ['c28', 'c32', 'c35', 'c36', 'c39', 'c40'] as const) {
        const { model } = inputOf(id, data)
        if (model.kind !== 'ok' || model.num === null) expect(cellOf(id, data), `${period.key} ${id}`).toBeNull()
        else expect(cellOf(id, data), `${period.key} ${id}`).toMatchObject({ kind: 'num', value: model.num.value })
      }
    }
  })
})

describe('AC-12509.4 재방문·끊김 14장의 값', () => {
  const counted = withSlice(OCT, { revisit: { cur: { n: 10, d7: 3, d14: 4, d30: 6, later: 2 }, prev: null, yoy: null } })

  it('AC-12509.4: c28은 30일 안에 다시 온 비율, c29는 다시 온 신환 가운데 7일 안 비율이다', () => {
    expect(textOf('c28', counted)).toBe('60.0%')
    expect(cellOf('c29', counted)).toEqual({ kind: 'num', value: 37.5 })
    // 옛 날 숫자라 30일 넘어 다시 온 수를 모르면 30일 안에 온 사람만으로 나눈다(모델 문장과 같은 셈)
    const noLater = withSlice(OCT, { revisit: { cur: { n: 10, d7: 3, d14: 4, d30: 6, later: null }, prev: null, yoy: null } })
    expect(cellOf('c29', noLater)).toEqual({ kind: 'num', value: 50 })
    const nobody = withSlice(OCT, { revisit: { cur: { n: 10, d7: 0, d14: 0, d30: 0, later: 0 }, prev: null, yoy: null } })
    expect(cellOf('c29', nobody)).toBeNull()
    expect(whyIn('c29', nobody)?.why).toBe('셀 것 없음')
  })

  it('AC-12509.4: c41은 간격 건수가 가장 많은 묶음과 보통 걸린 날, c30은 30일 안에 또 받은 비율이 가장 높은 묶음이다', () => {
    expect(cellOf('c41', OCT)).toEqual({ kind: 'text', big: '도수치료', small: '9.0일' })
    expect(cellOf('c30', OCT)).toEqual({ kind: 'text', big: '주사', small: '100.0%가 또 받음' })
  })

  it('AC-12509.4: c31은 신환이 가장 많은 묶음과 3번 넘게 받은 비율이다', () => {
    expect(cellOf('c31', OCT)).toEqual({ kind: 'text', big: '도수치료', small: '신환의 40.0%' })
  })

  it('AC-12509.4: 합계는 있는데 처방 묶음이 없으면 c41 · c30 · c31은 묶음 없음이고, 합계가 없으면 저장 안 됨이다', () => {
    for (const id of ['c41', 'c30', 'c31'] as const) {
      expect(whyIn(id, noGroups(OCT))?.why, id).toBe('묶음 없음')
      const empty = noGroups(retentionBoard(OCT_PERIOD, { empty: true }))
      expect(cellOf(id, empty), id).toBeNull()
      expect(whyIn(id, empty)?.why, id).toBe('저장 안 됨')
    }
  })

  it('AC-12509.4: c32는 10월 신환 다섯 가운데 하나, c33은 지난달 신환 둘 가운데 다시 온 하나다', () => {
    expect(cellOf('c32', OCT)).toEqual({ kind: 'num', value: 20 })
    expect(cellOf('c33', OCT)).toEqual({ kind: 'num', value: 50 })
    expect(textOf('c33', OCT)).toBe('50.0%')
  })

  it('AC-12509.4: c34는 다시 온 신환 가운데 같은 원장님께 온 비율이다(안 온 · 기다리는 신환은 뺌)', () => {
    expect(cellOf('c34', OCT)).toEqual({ kind: 'num', value: 200 / 3 })
    expect(textOf('c34', OCT)).toBe('66.6%')
    // 최근 30일은 30일이 지난 무리(앞 30일)로 센다: A 다른 분 · E 같은 분(D · F는 30일 안에 안 옴)
    expect(cellOf('c34', retentionBoard(Q30))).toEqual({ kind: 'num', value: 50 })
    const totals = OCT.slices.retention.totals!
    const row = { name: '원장 A', cohort: 2, same: 0, other: 0, none: 2, waiting: 0 }
    const nobody = withSlice(OCT, { totals: { ...totals, fates: { cur: { all: [row], byRx: {} }, prev: null } } })
    expect(cellOf('c34', nobody)).toBeNull()
    expect(whyIn('c34', nobody)?.why).toBe('셀 것 없음')
  })

  it('AC-12509.4: c35는 다니는 환자 열 명, c36은 11월에 끊긴 환자 수다', () => {
    expect(cellOf('c35', OCT)).toEqual({ kind: 'num', value: 10 })
    expect(textOf('c35', OCT)).toBe('10명')
    const months = OCT.slices.retention.months
    const nov = months['2026-11']!
    const lost = withSlice(OCT, { months: { ...months, '2026-11': { ...nov, flow: { ...nov.flow!, lost: 1234 } } } })
    expect(cellOf('c36', lost)).toEqual({ kind: 'num', value: 1234 })
    expect(textOf('c36', lost)).toBe('1,234명')
  })

  it('AC-12509.4: c38은 마지막 치료 첫 줄과 비율이고, 끊긴 환자가 0명이면 90일 뒤 셈이다', () => {
    expect(cellOf('c38', retentionBoard(Q12))).toEqual({ kind: 'text', big: '도수치료', small: '끊긴 환자의 50.0%' })
    expect(cellOf('c38', OCT)).toBeNull()
    expect(whyIn('c38', OCT)?.why).toBe('90일 뒤 셈')
  })

  it('AC-12509.4: c37은 첫 내원 달 신환 다섯 가운데 다음 달에도 온 둘이다', () => {
    expect(cellOf('c37', OCT)).toEqual({ kind: 'num', value: 40 })
    expect(textOf('c37', OCT)).toBe('40.0%')
  })

  it('AC-12509.4: 보는 기간에 다음 달이 지난 달이 없으면(최근 30일) c37은 줄 작은 글의 달(지지난달)을 달 숫자에서 쓴다', () => {
    const q30 = retentionBoard(Q30)
    const { model } = inputOf('c37', q30)
    expect(model.kind === 'ok' && model.phrase).toBeNull()
    expect(cellOf('c37', q30)).toEqual({ kind: 'num', value: 40 })
    expect(cellOf('c37', without(q30, '2026-10'))).toBeNull()
    expect(whyIn('c37', without(q30, '2026-10'))?.why).toBe('셀 것 없음')
  })

  it('AC-12509.4: c39는 예약 넷 가운데 지킨 둘, c40은 안 온 예약 둘 가운데 14일 안에 온 하나다', () => {
    expect(textOf('c39', OCT)).toBe('50.0%')
    expect(textOf('c40', OCT)).toBe('50.0%')
    const totals = OCT.slices.retention.totals!
    const none = withSlice(OCT, {
      totals: { ...totals, keep: { cur: { all: { n: 0, kept: 0 }, byDoc: {}, byGrp: {} }, prev: null }, comeBack: { cur: { n7: 0, k7: 0, n14: 0, k14: 0, n30: 0, k30: 0 }, prev: null } },
    })
    expect([whyIn('c39', none)?.why, whyIn('c40', none)?.why]).toEqual(['예약 없음', '예약 없음'])
  })
})

describe('AC-12509.7 작은 글의 달과 다른 달 값', () => {
  it('AC-12509.7: 달 숫자가 늦은 의원은 c32 · c35 · c36 칸에 그 달을 적고, 같은 달이면 적지 않는다', () => {
    expect(cellOf('c32', without(OCT, '2026-11'))).toEqual({ kind: 'num', value: 20 })
    expect(cellOf('c32', without(OCT, '2026-10', '2026-11'))).toMatchObject({ small: '9월' })
    expect(cellOf('c35', without(OCT, '2026-11'))).toMatchObject({ small: '10월' })
    expect(cellOf('c36', without(OCT, '2026-11'))).toMatchObject({ small: '10월' })
    expect(cellOf('c36', OCT)).not.toHaveProperty('small')
  })

  it('AC-12509.7: c37은 모델이 고른 달이 지지난달이 아니면 그 달을 적는다', () => {
    expect(cellOf('c37', retentionBoard(Q12))).toEqual({ kind: 'num', value: 40 })
    expect(cellOf('c37', without(retentionBoard(Q12), '2026-10'))).toEqual({ kind: 'num', value: 100, small: '9월' })
  })

  it('AC-12509.7: c33은 늘 지난달 신환이라 지난달 숫자가 없으면 값이 없다(저장 안 됨)', () => {
    expect(cellOf('c33', without(OCT, '2026-11'))).toBeNull()
    expect(whyIn('c33', without(OCT, '2026-11'))?.why).toBe('저장 안 됨')
  })
})

describe('AC-12511.2 원장님이 한 분인 의원', () => {
  it('AC-12511.2: c34는 빈칸이고 까닭은 원장님 한 분이다', () => {
    const single: BoardData = { ...OCT, slices: { ...OCT.slices, people: { single: true } } as unknown as BoardSlices }
    expect(cellOf('c34', single)).toBeNull()
    expect(whyIn('c34', single)?.why).toBe('원장님 한 분')
  })
})
