import { describe, expect, it } from 'vitest'
import { blankSources, collectAll, type BoardSources } from '@/components/stats/board/collect'
import { boardTotalsOf, RX_BOARD_GROUPS, RX_KEYS, RX_PERIOD, RX_PERIOD_LAST, RX_PERIOD_THIS, RX_TOTALS, rxDays, rxMonths, rxSetOf, rxSources } from '@/components/stats/board/fixtures/rx'
import { cellNumber } from '@/components/stats/board/format'
import { cardModel } from '@/components/stats/board/models'
import { c43Total, type C43Data } from '@/components/stats/board/models/rx'
import { itemById, itemsOf } from '@/components/stats/board/registry'
import type { RxTotals } from '@/lib/analytics/board/rx'
import type { DayPayload } from '@/types/payload'
import type { BoardCtx, ItemId } from '@/types/statsBoard'
import { FMT } from '../fmt'
import { noteWords } from '../period'
import { whyOf } from '../reasons'
import type { CellOut, RxPickRow } from '../types'
import { SPECS } from './rx'

// 진료·처방 탭 칸 값 아홉(spec compare-all design.md §7). 자료는 stats/board/fixtures/rx.ts(모두 지어낸 값, 오늘 2026-12-05)
const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const PICKS: RxPickRow[] = [
  { code: 'ds060', name: '도수치료 60분' },
  { code: 'QQ999', name: '안 쓴 처방' },
  { code: 'PT01', name: '물리치료 기본' },
]
const specOf = (id: ItemId) => SPECS.find((one) => one.id === id)!
const inputOf = (id: ItemId, src: BoardSources, picks: readonly RxPickRow[] = PICKS) => {
  const data = collectAll(src)
  const item = itemById(id)!
  return { item, data, model: cardModel(item, data, CTX), src, picks }
}
const okOf = (id: ItemId, src: BoardSources = rxSources()) => {
  const { model } = inputOf(id, src)
  if (model.kind !== 'ok') throw new Error(`${id} 모델이 ok가 아니다`)
  return model
}
const cell = (id: ItemId, src: BoardSources = rxSources(), picks?: readonly RxPickRow[]): CellOut => specOf(id).cell(inputOf(id, src, picks))
const textOf = (id: ItemId, src?: BoardSources) => {
  const out = cell(id, src)
  if (out?.kind !== 'text') throw new Error(`${id} 글 칸이 아니다`)
  return out
}
/** 화면에 나올 까닭(저장본 · 날 줄이 있다고 치고). 펼쳐 보기 줄이 될 칸이면 null */
const why = (id: ItemId, src: BoardSources, picks?: readonly RxPickRow[]) =>
  whyOf({ spec: specOf(id), saved: 'ready', hasDays: true, out: cell(id, src, picks), model: inputOf(id, src, picks).model })?.why ?? null
const withAll = (over: Partial<RxTotals['all']>) => rxSources({ totals: boardTotalsOf({ ...RX_TOTALS, all: { ...RX_TOTALS.all, ...over } }) })

describe('AC-12509.5 진료·처방 카드 정의', () => {
  it('AC-12509.5: 아홉 장이 통계 탭 차례대로 있고 꼴 · 방향 · 작은 글 · 되는 곳이 §7 표와 같다', () => {
    const words = noteWords({ kind: 'month', month: '2026-11' }, '2026-12-12')
    expect(SPECS.map((one) => one.id)).toEqual(itemsOf('rx').map((one) => one.id))
    expect(SPECS.map((one) => [one.id, one.shape, one.dir, one.note(words), one.snap, one.months ?? false, one.old, one.uis])).toEqual([
      ['cRX', 'open', 0, '처방마다 환자 · 매출 · 다시 옴', true, false, 'no', false],
      ['c42', 'text', 0, '앞 달보다 가장 늘어난 치료', false, false, 'month', false],
      ['c45', 'text', 0, '가장 많이 한 치료', false, false, 'month', false],
      ['c46', 'num', -1, '11월 내원 가운데', false, true, 'today', false],
      ['c43', 'open', 0, '의원마다 골라 둔 처방 코드 건수', false, false, 'month', false],
      ['c44', 'text', 0, '같은 날 가장 자주 함께 받는 치료', true, false, 'no', false],
      ['c47', 'text', 0, '가장 많은 바꿈(첫날 → 다음 번)', true, false, 'no', false],
      ['c48', 'text', 0, '가장 많은 부위', true, false, 'no', false],
      ['c49', 'text', 0, '다른 부위보다 많이 받는 치료', true, false, 'no', false],
    ])
    for (const one of SPECS) {
      expect(one.fmt !== undefined, one.id).toBe(one.shape === 'num')
      expect(one.view !== undefined, one.id).toBe(one.id === 'c43')
    }
    expect(specOf('c42').note(noteWords({ kind: 'q30d' }, '2026-12-12'))).toBe('지난 30일보다 가장 늘어난 치료')
  })
})

describe('AC-12509.5 진료·처방 칸 값', () => {
  it('AC-12509.5: cRX와 c43은 펼쳐 보기다(까닭이 없음)', () => {
    for (const id of ['cRX', 'c43'] as ItemId[]) {
      expect(cell(id), id).toBeNull()
      expect(why(id, rxSources()), id).toBeNull()
    }
    expect(why('cRX', rxSources({ rxGroups: [] }))).toBe('묶음 없음')
    expect(why('cRX', blankSources(RX_PERIOD))).toBe('저장 안 됨')
  })

  it('AC-12509.5: c42는 앞 기간보다 가장 많이 늘어난 묶음과 변화다', () => {
    // 12월 1–4일: 체외충격파가 앞 기간 1건에서 2건으로
    const december = rxSources({ period: RX_PERIOD_THIS })
    expect(textOf('c42', december)).toEqual({ kind: 'text', big: '체외충격파', small: '+100.0%' })
    expect(okOf('c42', december).phrase).toMatch(/^체외충격파가 .+ 가장 많이 늘었어요 \(건수 ▲ 100\.0%\)$/)
  })

  it('AC-12509.5: c42는 늘어난 것이 없으면 셀 것 없음, 묶음이 없으면 묶음 없음, 날 줄이 없으면 저장 안 됨이다', () => {
    // 최근 30일: 물리치료 −0.2%, 나머지는 그대로
    expect(why('c42', rxSources())).toBe('셀 것 없음')
    expect(why('c42', rxSources({ rxGroups: [] }))).toBe('묶음 없음')
    expect(why('c42', rxSources({ days: null }))).toBe('저장 안 됨')
  })

  it('AC-17701.5: 42 표에 작년 같은 달보다 칸이 붙어도(두 비교 조건) 가장 늘어난 묶음은 {비교}보다 칸으로 고른다', () => {
    // 11월 보기 · 작년 11월 날 줄이 있음. 작년 11월은 물리치료를, 10월은 주사를 하루 1건으로 낮춘다 → 작년 칸은 물리치료가, 10월보다 칸은 주사가 가장 많이 는다
    const lower = (i: number) => (row: DayPayload): DayPayload => ({
      ...row,
      rx: row.rx.filter((line) => !RX_BOARD_GROUPS[i]!.codes.includes(line.code)),
      groups: row.groups.map((g) => (g.id === RX_KEYS[i] ? { ...g, patients: 1, newPatients: 0, returning: 1 } : g)),
    })
    const year = RX_PERIOD_LAST.yoy!
    const days = [...rxDays(year.from, year.to).map(lower(0)), ...rxDays().map((row) => (row.day.startsWith('2026-10') ? lower(2)(row) : row))]
    const src = rxSources({ period: RX_PERIOD_LAST, days })
    const table = okOf('c42', src).table
    expect(table.head.slice(-2)).toEqual(['10월보다', '작년 같은 달보다'])
    const pctOf = (name: string, head: string) => cellNumber(String(table.rows.find((row) => row[0] === name)?.[table.head.indexOf(head)] ?? '').replace(/^▲ /, ''))
    expect(pctOf('물리치료', '작년 같은 달보다')).toBeGreaterThan(pctOf('주사', '작년 같은 달보다') ?? 0)
    expect(textOf('c42', src)).toEqual({ kind: 'text', big: '주사', small: FMT.pctSigned(pctOf('주사', '10월보다')!) })
    expect(pctOf('주사', '10월보다')).toBeGreaterThan(0)
  })

  it('AC-17701.5: 작년과 견주는 보기(비교 칸 하나가 작년 같은 달보다)도 그 칸으로 고른다', () => {
    const src = rxSources({ period: { ...RX_PERIOD, prevName: '작년 같은 때' } })
    const table = okOf('c42', src).table
    expect(table.head.filter((name) => name.endsWith('보다'))).toEqual(['작년 같은 때보다'])
    expect(why('c42', src)).toBe('셀 것 없음')
  })

  it('AC-12509.5: c45는 건수가 가장 많은 묶음과 건수다', () => {
    const { groups } = collectAll(rxSources()).slices.rx.saved!
    const most = Math.max(...Object.values(groups).map((line) => line?.count ?? 0))
    expect(textOf('c45')).toEqual({ kind: 'text', big: '물리치료', small: `${most}건` })
    expect(okOf('c45').phrase).toBe(`물리치료 ${most}건이 가장 많아요`)
    expect(why('c45', rxSources({ rxGroups: [] }))).toBe('묶음 없음')
  })

  it('AC-12509.5: c44는 함께 받은 비율이 가장 높은 짝이다(100번 중 n번, 버림)', () => {
    const out = textOf('c44')
    const [a, b] = out.big.split(' + ')
    const [, pct] = /가운데 (\d+)\.\d%는/.exec(okOf('c44').phrase!)!
    expect(okOf('c44').phrase).toMatch(new RegExp(`^${a}[을를] 받은 날 가운데 .+는 ${b}도 함께 받아요$`))
    expect(out.small).toBe(`100번 중 ${pct}번`)
    expect(why('c44', rxSources({ rxGroups: [] }))).toBe('묶음 없음')
    expect(why('c44', withAll({ together: { base: {}, pairs: {} } }))).toBe('셀 것 없음')
  })

  it('AC-12509.5: c47은 첫날 → 다음 번 바꿈 가운데 몫이 가장 큰 것이다', () => {
    const out = textOf('c47')
    expect(out).toEqual({ kind: 'text', big: '주사 → 도수치료', small: '신환의 15.0%' })
    expect(okOf('c47').phrase).toContain('15.0%')
    expect(why('c47', rxSources({ rxGroups: [] }))).toBe('묶음 없음')
    expect(why('c47', withAll({ flow: { base: {}, pairs: {} } }))).toBe('셀 것 없음')
  })

  it('AC-12509.5: c48은 환자가 가장 많은 부위(기타 뺌)와 몫이다', () => {
    const out = textOf('c48')
    // 허리 412명 ÷ 모두 1,399명
    expect(out.small).toBe('환자의 29.4%')
    expect(okOf('c48').phrase).toBe(`${out.big} 환자가 가장 많아요 (전체 환자의 29.4%)`)
    expect(why('c48', withAll({ dx: null }))).toBe('도우미 옛 판')
  })

  it('AC-12509.5: c49는 다른 부위보다 많이 받는 부위 · 치료와 100번 중 몇 번이다', () => {
    const out = textOf('c49')
    const [part, group] = out.big.split(' · ')
    const [, pct] = /내원의 (\d+)\.\d%/.exec(okOf('c49').phrase!)!
    expect(okOf('c49').phrase).toMatch(new RegExp(`^${part} 환자는 다른 부위보다 ${group}[을를] 더 많이 받아요`))
    expect(out.small).toBe(`100번 중 ${pct}번`)
    expect(why('c49', rxSources({ rxGroups: [] }))).toBe('묶음 없음')
    expect(why('c49', withAll({ dx: null }))).toBe('도우미 옛 판')
  })

  it('AC-12509.5: 저장본이 없으면 저장본 · 달 조각 카드 여섯은 저장 안 됨이고 날 숫자 카드는 그대로다', () => {
    const src = rxSources({ totals: null, months: {} })
    for (const id of ['cRX', 'c44', 'c47', 'c48', 'c49', 'c46'] as ItemId[]) expect(why(id, src), id).toBe('저장 안 됨')
    expect(cell('c42', src)).toEqual(cell('c42'))
    expect(cell('c45', src)).toEqual(cell('c45'))
  })
})

describe('AC-12509.5 c43 펼친 표는 그 의원이 골라 둔 처방만이다', () => {
  const viewOf = (picks: readonly RxPickRow[]) => specOf('c43').view!(inputOf('c43', rxSources(), picks))

  it('AC-12509.5 · AC-17702.1: 고른 차례대로, 코드 대소문자를 가리지 않고, 그 기간에 없는 처방은 0건이고 그 뒤 칸(신환율 · 재진율 · 비교)은 비어 있다', () => {
    const view = viewOf(PICKS)
    if (view.kind !== 'ok' || view.viz?.kind !== 'custom') throw new Error('표가 아니다')
    const all = (okOf('c43').viz as unknown as { data: C43Data }).data
    const cellsOf = (code: string) => all.rows.find((row) => row.code === code)!.cells
    expect(view.table.rows).toEqual([cellsOf('DS060'), ['QQ999', '안 쓴 처방', '0건', '0명', '0건', null, null, null], cellsOf('PT01')])
    expect(view.table.head).toEqual(all.head)
    // 받는 HTML 길(fallback 표)로 그려도, 부품 자료를 읽어도 고른 것만 있다
    expect(view.viz.fallback).toEqual(view.table)
    expect((view.viz.data as C43Data).rows.map((row) => row.code)).toEqual(['DS060', 'QQ999', 'PT01'])
  })

  it('AC-17604.3 · AC-17702.1: 작년 같은 달보다 칸이 있는 아홉 칸 표면 그 기간에 없는 처방의 0건 줄도 아홉 칸이다', () => {
    const year = RX_PERIOD_LAST.yoy!
    const src = rxSources({ period: RX_PERIOD_LAST, days: [...rxDays(year.from, year.to), ...rxDays()] })
    const view = specOf('c43').view!(inputOf('c43', src, PICKS))
    if (view.kind !== 'ok' || view.viz?.kind !== 'custom') throw new Error('표가 아니다')
    expect(view.table.head.at(-1)).toBe('작년 같은 달보다')
    expect(view.table.rows.every((row) => row.length === 9)).toBe(true)
    expect(view.table.rows[1]).toEqual(['QQ999', '안 쓴 처방', '0건', '0명', '0건', null, null, null, null])
    expect((view.viz.data as C43Data).rows[1]).toMatchObject({ code: 'QQ999', count: 0, newCount: 0, returningCount: 0, base: null, yoy: null })
  })

  it('AC-12509.5: 고른 처방이 없으면 셀 것 없음, 날 줄이 없으면 저장 안 됨이다', () => {
    expect(why('c43', rxSources(), [])).toBe('셀 것 없음')
    expect(why('c43', rxSources({ days: null }), [])).toBe('저장 안 됨')
    const { model } = inputOf('c43', rxSources({ days: null }))
    expect(specOf('c43').view!(inputOf('c43', rxSources({ days: null })))).toEqual(model)
  })
})

describe('AC-12506.2 · AC-12509.7 c46 달마다 진찰 · 약만 받은 비율', () => {
  it('AC-12506.2: 마지막 다 찬 달(지난달)의 모델 큰 숫자 그대로다', () => {
    // 11월: 내원 2,100건 가운데 330건
    expect(cell('c46')).toEqual({ kind: 'num', value: 15.7 })
    expect(okOf('c46').num).toMatchObject({ value: 15.7, unit: '%' })
    expect(specOf('c46').fmt!(15.7)).toBe('15.7%')
  })

  it('AC-12509.7: 지난달 저장본이 없어 앞 달 값이면 작은 글에 그 달을 적는다', () => {
    const months = rxMonths()
    delete months['2026-11']
    delete months['2026-10']
    const out = cell('c46', rxSources({ months }))
    expect(out).toMatchObject({ kind: 'num', small: '9월' })
    expect(okOf('c46', rxSources({ months })).compare).toMatch(/^9월 내원/)
  })

  it('AC-12509.7: 다 찬 달이 하나도 없으면 고른 기간 값을 지난달 값처럼 적지 않는다', () => {
    const december = { '2026-12': boardTotalsOf({ cohort: null, all: rxSetOf(1), byDoc: {} }) }
    for (const months of [{}, december]) expect(why('c46', rxSources({ months }))).toBe('저장 안 됨')
  })
})

// stats-restore TASK-14: 의원 비교 43 펼친 표도 통계 탭 부품과 같은 고르기(비교 기간에만 있던 처방 · 많은 차례 밖 처방)
describe('AC-17702.2 · AC-17702.6 c43 펼친 표는 통계 탭 부품과 같은 숫자다', () => {
  /** 지어낸 처방 줄만 든 날 줄(건수 = 재진) */
  const lineDay = (day: string, lines: readonly [string, number][]): DayPayload => ({
    ...rxDays(day, day)[0]!,
    rx: lines.map(([code, count]) => ({ code, name: `지어낸 ${code}`, patients: count, newPatients: 0, returning: count, type: '' })),
  })
  const viewOf = (days: DayPayload[], picks: readonly RxPickRow[]) => {
    const view = specOf('c43').view!(inputOf('c43', rxSources({ period: RX_PERIOD_LAST, days }), picks))
    if (view.kind !== 'ok' || view.viz?.kind !== 'custom') throw new Error('표가 아니다')
    return { view, data: view.viz.data as C43Data }
  }

  it('AC-17702.2: 비교 기간에만 있던 처방은 0건 줄이지만 비교 밑수를 실어 합계 줄 증감이 비교 기간 건수까지 더한 값이다', () => {
    const picks = [
      { code: 'QA100', name: '가' },
      { code: 'QB200', name: '나' },
    ]
    const { view, data } = viewOf([lineDay('2026-10-10', [['QA100', 5], ['QB200', 15]]), lineDay('2026-11-10', [['QA100', 10]])], picks)
    expect(view.table.rows[1]).toEqual(['QB200', '나', '0건', '0명', '0건', null, null, null])
    expect(data.rows[1]).toMatchObject({ code: 'QB200', count: 0, base: 15 })
    expect(c43Total(data.head, data.rows)?.at(-1)).toBe('▼ −50.0%')
  })

  it('AC-17702.6: 많은 차례 201번째 처방도 실제 건수다', () => {
    const codes = Array.from({ length: 201 }, (_, i): [string, number] => [`QZ${String(i).padStart(3, '0')}`, 201 - i])
    const { view } = viewOf([lineDay('2026-11-10', codes)], [{ code: 'qz200', name: '고른 이름' }])
    expect(view.table.rows[0]!.slice(0, 5)).toEqual(['QZ200', '지어낸 QZ200', '1건', '0명', '1건'])
  })
})
