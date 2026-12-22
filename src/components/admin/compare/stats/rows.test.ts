import { describe, expect, it } from 'vitest'
import { BOARD_TABS, itemById, itemsOf } from '@/components/stats/board/registry'
import type { BoardCtx, BoardTabId, ItemId } from '@/types/statsBoard'
import { CARD_SPECS } from './cells'
import { sortHospitals } from './math'
import type { AnySpan, Span } from './period'
import { WHY_LONG } from './reasons'
import { buildRows, dayEnd, headsOf, lateEnd, modelOf, noneOf, openModels, whysOf } from './rows'
import { CARD_CTX, cardOf, compareTab, sharedUis, testClinic, TEST_TODAY, type FakeClinic } from './testParts'
import type { Cell, CompareHospital, HospitalState, TableRow, Why } from './types'

// 표 줄 만들기(spec compare-all TASK-13). 지어낸 네 의원(비트 여러 분 · 한 분 · 의사랑 · 12월 8일까지만 저장)으로 표 줄 전체와 머리 칸을 본다.
// 칸마다의 값은 cells 시험이, 셈 셋은 math 시험이 본다 — 여기서는 까닭 차례 · 흐림 · 가운데값 · 칩이 줄에서 맞물리는지를 본다

const SLOW = 300_000
const LAST: Span = { kind: 'month', month: '2026-11' }
const OLD: Span = { kind: 'month', month: '2025-10' }
const Q30: Span = { kind: 'q30d' }
const TABS = BOARD_TABS.map((tab) => tab.id)
const USED = CARD_SPECS.filter((spec) => spec.shape !== 'skip') // c92 말고 여든여덟 장

type Ready = Extract<HospitalState, { kind: 'ready' }>
type Place = { hospital: CompareHospital; state: HospitalState }

const made = new WeakMap<FakeClinic, Map<string, Ready>>()
/** 그 의원이 그 탭에 읽은 자료(같은 의원 · 탭 · 기간은 한 번만 만든다) */
function stateOf(clinic: FakeClinic, tab: BoardTabId, span: AnySpan): Ready {
  const states = made.get(clinic) ?? new Map<string, Ready>()
  made.set(clinic, states)
  const key = `${tab}|${JSON.stringify(span)}`
  const state = states.get(key) ?? compareTab(clinic, tab, span)
  states.set(key, state)
  return state
}
const placeOf = (clinic: FakeClinic, tab: BoardTabId, span: Span): Place => ({ hospital: clinic.hospital, state: stateOf(clinic, tab, span) })
const rowsFor = (tab: BoardTabId, span: Span, list: readonly Place[]) => buildRows({ tab, list, span, today: TEST_TODAY })
const headsFor = (tab: BoardTabId, span: Span, list: readonly Place[]) => headsOf({ rows: rowsFor(tab, span, list), list, span, today: TEST_TODAY })
const rowNamed = (rows: readonly TableRow[], id: ItemId) => rows.find((row) => row.spec.id === id)!
const cellsIn = (rows: readonly TableRow[], id: ItemId) => rowNamed(rows, id).cells.map((one) => one.cell)

/** 의원 하나의 여든여덟 칸(일곱 탭) */
function cellsOf(clinic: FakeClinic, span: Span): Map<ItemId, Cell> {
  return new Map(TABS.flatMap((tab) => rowsFor(tab, span, [placeOf(clinic, tab, span)]).flatMap((row) => (row.spec.shape === 'skip' ? [] : [[row.spec.id, row.cells[0]!.cell] as const]))))
}
const isShown = (cell: Cell | undefined) => cell?.kind === 'num' || cell?.kind === 'text'
const whyIn = (cell: Cell | undefined): Why | null => (cell?.kind === 'none' ? cell.why : null)
const idsWith = (cells: ReadonlyMap<ItemId, Cell>, pick: (cell: Cell) => boolean) => [...cells].filter(([, cell]) => pick(cell)).map(([id]) => id)

const many = testClinic('many')
const single = testClinic('single')
const uis = testClinic('uis')
const late = testClinic('late')
/** 날 숫자 · 매출은 있고 저장본이 없는 비트 의원 */
const bare: FakeClinic = { ...many, hospital: { id: 'h-bare', name: '지어낸 마루의원', own: false, region: '부산' }, snapshots: [] }
/** 아무것도 저장하지 않은 비트 의원 */
const blank: FakeClinic = { ...bare, hospital: { ...bare.hospital, id: 'h-blank' }, days: [], sales: [], dayCodes: [], monthCodes: [], appts: [], sunapDays: [] }
/** 지난달 달 저장본만 없는 의원(달 조각은 10월이 끝) */
const oldMonths: FakeClinic = { ...many, hospital: { ...many.hospital, id: 'h-old-months', own: false }, snapshots: many.snapshots.filter((row) => row.key !== 'm11') }

describe('AC-12513.1 탭마다 줄 차례 · 개수', () => {
  it.each(BOARD_TABS.map((tab, i) => [tab.name, tab.id, [8, 16, 15, 14, 9, 15, 12][i]!] as const))('AC-12513.1: %s 탭은 통계 탭과 같은 카드 · 차례다', (_name, tab, count) => {
    const rows = rowsFor(tab, LAST, [])
    expect(rows).toHaveLength(count)
    const ids = itemsOf(tab).map((item) => item.id)
    // 끝 묶음(c101 · c92)은 요약 탭 맨 끝
    const tail: ItemId[] = tab === 'summary' ? ['c101', 'c92'] : []
    expect(rows.map((row) => row.item.id)).toEqual([...ids.filter((id) => !tail.includes(id)), ...tail])
    for (const row of rows) expect([row.spec.id, row.item]).toEqual([row.item.id, itemsOf(tab).find((item) => item.id === row.item.id)])
  })

  it('AC-12513.1: 줄 작은 글의 달은 오늘 · 고른 기간에서 온다', () => {
    expect(rowNamed(rowsFor('summary', LAST, []), 'c85').note).toBe('11월 매출 목표 가운데')
    expect(rowNamed(rowsFor('summary', Q30, []), 'c85').note).toBe('이번 달 매출 목표 가운데')
    expect(rowNamed(rowsFor('retention', Q30, []), 'c36').note).toBe('11월에 끊긴 환자')
  })

  it('AC-12513.1: 칸은 준 의원 차례이고 읽는 중 · 못 읽음은 그대로다. 가운데값 · 표시는 온 의원으로만 셈한다', () => {
    const wait: Place = { hospital: { id: 'w', name: '지어낸 기다림의원', own: false, region: '부산' }, state: { kind: 'wait' } }
    const failed: Place = { hospital: { id: 'f', name: '지어낸 못읽음의원', own: false, region: '부산' }, state: { kind: 'failed' } }
    const list = [wait, placeOf(many, 'revenue', LAST), failed, placeOf(single, 'revenue', LAST)]
    for (const row of rowsFor('revenue', LAST, list)) {
      expect(row.cells.map((one) => one.hospitalId)).toEqual(['w', 'h-many', 'f', 'h-single'])
      expect([row.cells[0]!.cell, row.cells[2]!.cell]).toEqual([{ kind: 'wait' }, { kind: 'failed' }])
      expect([row.cells[0]!.end, row.cells[2]!.end]).toEqual([null, null])
    }
    expect(rowNamed(rowsFor('revenue', LAST, list), 'c5').mid).toBe(rowNamed(rowsFor('revenue', LAST, [list[1]!, list[3]!]), 'c5').mid)
  }, SLOW)
})

describe('AC-12510.2 저장본이 없는 비트 의원', () => {
  it.each([['한 달', LAST], ['최근 30일', Q30]] as const)('AC-12510.2: %s — 저장본이 필요한 카드만 저장 안 됨이고 나머지는 숫자 · 글이 나온다', (_name, span) => {
    const cells = cellsOf(bare, span)
    const needs = USED.filter((spec) => spec.snap || spec.months === true).map((spec) => spec.id)
    expect(idsWith(cells, (cell) => whyIn(cell) === '저장 안 됨')).toEqual(needs)
    expect(idsWith(cells, (cell) => !isShown(cell) && cell.kind !== 'open')).toEqual(needs)
    expect(idsWith(cells, (cell) => cell.kind === 'open')).toEqual(['c43'])
  }, SLOW)

  it('AC-12510.2: 그 기간 매출 줄이 하나도 없으면 매출로 세는 카드는 0이 아니라 저장 안 됨이다(목표 c85 포함)', () => {
    const noSales: FakeClinic = { ...many, sales: many.sales.filter((row) => row.date < '2026-11-01') }
    const revenue = rowsFor('revenue', LAST, [placeOf(noSales, 'revenue', LAST)])
    for (const id of ['c1', 'c5', 'c15', 'c2', 'c3', 'c4', 'c8', 'c10', 'c11', 'c17', 'c16'] as const) expect([id, whyIn(cellsIn(revenue, id)[0])]).toEqual([id, '저장 안 됨'])
    expect(isShown(cellsIn(revenue, 'c9')[0])).toBe(true) // 코드 매출 열두 달은 있다
    for (const span of [LAST, Q30]) {
      const summary = rowsFor('summary', span, [placeOf(noSales, 'summary', span)])
      expect(whyIn(cellsIn(summary, 'c85')[0])).toBe('저장 안 됨')
      for (const id of ['c72', 'c89', 'c101', 'c87', 'c88'] as const) expect([id, isShown(cellsIn(summary, id)[0])]).toEqual([id, true])
    }
  }, SLOW)

  it('AC-12510.2: 달 첫날의 이번 달 목표(c85)는 끝난 날이 없어 통계 탭처럼 0.0%이고, 매출을 저장한 적 없는 의원은 저장 안 됨이다', () => {
    const today = '2026-11-01'
    const list = [many, { ...many, sales: [] }].map((clinic) => ({ hospital: clinic.hospital, state: compareTab(clinic, 'summary', Q30, today) }))
    const [saved, none] = cellsIn(buildRows({ tab: 'summary', list, span: Q30, today }), 'c85')
    expect(saved).toMatchObject({ kind: 'num', text: '0.0%' })
    expect(whyIn(none)).toBe('저장 안 됨')
  }, SLOW)

  it('AC-12510.2: 최근 30일의 신환 재방문(c28 · c29)은 앞 30일의 신환을 세므로 그 날 줄이 있으면 나온다', () => {
    const stopped: FakeClinic = { ...bare, days: many.days.filter((row) => row.day < '2026-11-12') }
    const retention = rowsFor('retention', Q30, [placeOf(stopped, 'retention', Q30)])
    expect([cellsIn(retention, 'c28')[0], cellsIn(retention, 'c29')[0]].map(isShown)).toEqual([true, true])
    expect(whyIn(cellsIn(rowsFor('patients', Q30, [placeOf(stopped, 'patients', Q30)]), 'c18')[0])).toBe('저장 안 됨')
    const month = rowsFor('retention', LAST, [placeOf({ ...stopped, days: many.days.filter((row) => row.day < '2026-11-01') }, 'retention', LAST)])
    expect(whyIn(cellsIn(month, 'c28')[0])).toBe('저장 안 됨')
  }, SLOW)

  it('AC-12510.2: 예약 · 마감한 수납일지만 없으면 그 까닭이고, 다른 날 줄도 없으면 저장 안 됨이다', () => {
    const noExtras: FakeClinic = { ...many, appts: [], sunapDays: [] }
    const ops = rowsFor('ops', LAST, [placeOf(noExtras, 'ops', LAST), placeOf(blank, 'ops', LAST)])
    for (const id of ['c93', 'c94'] as const) expect([id, ...cellsIn(ops, id).map(whyIn)]).toEqual([id, '예약 없음', '저장 안 됨'])
    const patients = rowsFor('patients', LAST, [placeOf(noExtras, 'patients', LAST), placeOf(blank, 'patients', LAST)])
    expect(cellsIn(patients, 'c23').map(whyIn)).toEqual(['수납일지 없음', '저장 안 됨'])
  }, SLOW)

  it('AC-12510.2: 아무것도 저장하지 않은 의원은 오늘 기준 광고비(c27) 말고 모두 저장 안 됨이다', () => {
    expect(idsWith(cellsOf(blank, LAST), (cell) => whyIn(cell) !== '저장 안 됨')).toEqual(['c27'])
  }, SLOW)

  it('AC-12510.2: 빈칸에는 짧은 까닭과 긴 글이 함께 있다', () => {
    const cells = cellsOf(bare, LAST)
    expect(cells.get('c13')).toEqual({ kind: 'none', why: '저장 안 됨', long: WHY_LONG['저장 안 됨'] })
  }, SLOW)
})

describe('AC-12510.3 의사랑 의원', () => {
  const UIS: ItemId[] = ['c72', 'c85', 'c89', 'c101', 'c87', 'c88', 'c1', 'c5', 'c15', 'c2', 'c3', 'c8', 'c10', 'c17', 'c18', 'c19', 'c27', 'c69', 'c77', 'c71', 'c93', 'c94']
  it.each([['한 달', LAST], ['최근 30일', Q30]] as const)('AC-12510.3: %s — 숫자나 글이 나오는 카드는 꼭 스물둘이고 나머지는 의사랑이다(c11 · c42 · c43 · c45도)', (_name, span) => {
    const cells = cellsOf(uis, span)
    expect(idsWith(cells, isShown).sort()).toEqual([...UIS].sort())
    expect(idsWith(cells, (cell) => whyIn(cell) === '의사랑')).toEqual(USED.filter((spec) => !UIS.includes(spec.id)).map((spec) => spec.id))
  }, SLOW)
})

describe('AC-18119.6 저장본을 올린 의사랑 의원', () => {
  /** 의사랑에 칸이 없어 늘 까닭 글인 것(기준표의 더 필요한 것 9 · 안 되는 것 가운데 c11) */
  const NEVER: readonly ItemId[] = ['c11', 'c25', 'c70', 'c74', 'c75', 'c76', 'c57', 'c48', 'c49', 'c102']

  it('AC-18119.6: 셀 수 있는 카드는 숫자 · 글이고, 못 세는 카드는 그 카드의 까닭 글을 단 의사랑 칸이다. 칩은 의사랑 그대로다', () => {
    const shared = sharedUis()
    const cells = cellsOf(shared, LAST)
    for (const id of ['c13', 'c79', 'c56', 'c20', 'c39'] as const) expect([id, isShown(cells.get(id))]).toEqual([id, true])
    for (const id of NEVER) expect([id, cells.get(id)]).toEqual([id, { kind: 'none', why: '의사랑', long: expect.stringMatching(/^의사랑 엑셀로는 셀 수 없어요\. .+/) }])
    expect(cells.get('c48')).toMatchObject({ long: '의사랑 엑셀로는 셀 수 없어요. 상병(아픈 곳)이 의사랑 엑셀에 없어요.' })
    expect(headsFor('ops', LAST, [placeOf(shared, 'ops', LAST)])).toEqual([{ hospitalId: 'h-shared', chip: '의사랑', until: null, title: '11월 30일까지 저장된 숫자' }])
  }, SLOW)

  it('AC-18119.6: 자료가 모자란 카드는 0이 아니라 얼마나 더 있어야 하는지 알리고, MediAi(noneOf)도 같은 글이다', () => {
    const lacking = sharedUis({ rsvGap: 3, f90Gap: 40, pay: false, payNote: '12월 1일 치가 없어요.' })
    const cells = cellsOf(lacking, LAST)
    const long = (id: ItemId) => {
      const cell = cells.get(id)
      return cell?.kind === 'none' && cell.why === '의사랑' ? cell.long : null
    }
    expect(long('c97')).toContain('3일')
    expect(long('c20')).toContain('40일')
    expect(long('c13')).toBe('환자별 수납 엑셀을 넣으면 보여요. 12월 1일 치가 없어요.')
    for (const id of ['c97', 'c20', 'c13', 'c48'] as const) expect(noneOf(id, stateOf(lacking, itemById(id)!.tab, LAST), { span: LAST, today: TEST_TODAY }), id).toBe(long(id))
    expect(noneOf('c79', stateOf(lacking, 'patients', LAST), { span: LAST, today: TEST_TODAY })).toBeNull()
  }, SLOW)

  it('AC-18119.6: 카드 설명은 의사랑 예약으로 센 의원만 의사랑 예약환자통계 글이고, 비트 의원과 섞이면 비트 글 뒤에 붙는다', () => {
    const booked = sharedUis({ rsvGap: 0 })
    const howIn = (id: ItemId, clinics: readonly FakeClinic[]) => {
      const { tab } = itemById(id)!
      return rowNamed(rowsFor(tab, LAST, clinics.map((clinic) => placeOf(clinic, tab, LAST))), id).how
    }
    for (const id of ['c39', 'c93', 'c97'] as const) {
      const bit = itemById(id)!.how
      expect([id, howIn(id, [many]), howIn(id, [uis]), howIn(id, [sharedUis()])]).toEqual([id, undefined, undefined, undefined])
      const own = howIn(id, [booked])!
      expect(own).toContain('의사랑 예약환자통계')
      expect(own).not.toContain('예약 탭')
      const both = howIn(id, [many, booked])!
      expect(both.startsWith(`${bit} 의사랑 의원은 `)).toBe(true)
      expect(both).toContain('의사랑 예약환자통계')
    }
    expect(howIn('c19', [many, booked])).toBeUndefined()
  }, SLOW)

  it('AC-18119.6: 비트 접수 · 총진료비를 기준으로 적힌 카드(c1 · c18 · c20)도 의사랑 의원이 있으면 의사랑 표 이름이 붙고, 비트 의원뿐이면 비트 글 그대로다', () => {
    const booked = sharedUis({ rsvGap: 0 })
    for (const id of ['c1', 'c18', 'c20'] as const) {
      const { tab, how } = itemById(id)!
      const howIn = (clinics: readonly FakeClinic[]) => rowNamed(rowsFor(tab, LAST, clinics.map((clinic) => placeOf(clinic, tab, LAST))), id).how
      expect(howIn([many]), id).toBeUndefined()
      expect(howIn([many, booked])!.startsWith(`${how} 의사랑 의원은 `), id).toBe(true)
      expect(howIn([booked]), id).toContain('의사랑')
      expect(howIn([booked]), id).not.toContain('비트')
    }
  }, SLOW)
})

describe('AC-12510.4 옛 달', () => {
  it('AC-12510.4: 비트 의원은 날 숫자로 되는 서른하나와 오늘 기준 여섯만 숫자 · 글이고 나머지 쉰하나는 옛 달이다', () => {
    const withGoal: FakeClinic = { ...many, goals: [...many.goals, { month: '2025-10', visits: 90, newPatients: 25, revenue: 8_000_000 }] } // 그 달 목표를 적어 둔 의원(c85)
    const cells = cellsOf(withGoal, OLD)
    const others = USED.filter((spec) => spec.old === 'no').map((spec) => spec.id)
    expect(others).toHaveLength(51)
    expect(idsWith(cells, (cell) => whyIn(cell) === '옛 달')).toEqual(others)
    expect(idsWith(cells, (cell) => isShown(cell) || cell.kind === 'open').sort()).toEqual(USED.filter((spec) => spec.old !== 'no').map((spec) => spec.id).sort())
  }, SLOW)

  it('AC-12510.4: 의사랑 의원도 옛 달에 안 되는 카드(c94)는 옛 달이고, 의사랑에서 안 되는 카드는 의사랑이다', () => {
    const cells = cellsOf(uis, OLD)
    expect(idsWith(cells, (cell) => whyIn(cell) === '옛 달')).toEqual(['c94'])
    expect(idsWith(cells, (cell) => whyIn(cell) === '의사랑')).toEqual(USED.filter((spec) => !spec.uis).map((spec) => spec.id))
  }, SLOW)
})

describe('AC-12510.10 늦은 저장본은 흐리게', () => {
  const END = '12월 8일까지 저장된 숫자'
  it('AC-12510.10: 고른 기간 저장본으로 세는 숫자 · 글 칸만 흐리고 값은 그대로다. 칸 title은 그 저장본의 끝 날이다', () => {
    const cells = cellsOf(late, Q30)
    const snaps = new Set(USED.filter((spec) => spec.snap).map((spec) => spec.id))
    const shown = [...cells].flatMap(([id, cell]) => (cell.kind === 'num' || cell.kind === 'text' ? [{ id, cell }] : []))
    expect(shown.filter(({ id }) => snaps.has(id)).length).toBeGreaterThan(30)
    for (const { id, cell } of shown) {
      expect([id, cell.late]).toEqual([id, snaps.has(id)])
      if (cell.late) expect([id, cell.title?.endsWith(END)]).toEqual([id, true])
      else expect([id, cell.title ?? '']).not.toEqual([id, expect.stringContaining('까지 저장된 숫자')])
    }
    expect(cells.get('c13')).toMatchObject({ kind: 'num', late: true, title: END })
    expect(cells.get('c55')).toMatchObject({ late: true, title: expect.stringMatching(/ · 12월 8일까지 저장된 숫자$/) }) // 카드가 낸 title(묶음 이름) 뒤에 잇는다
    // 저장본 끝 날만 바꿔도(늦지 않게) 값은 같다
    const state = stateOf(late, 'revenue', Q30)
    const onTime = rowsFor('revenue', Q30, [{ hospital: late.hospital, state: { ...state, savedEnd: '2026-12-11' } }])
    expect(cellsIn(onTime, 'c13')[0]).toEqual({ ...cells.get('c13'), late: false, title: null })
  }, SLOW)

  it('AC-12510.10: 달 조각만 쓰는 다섯 장은 달 조각이 늦었을 때만 흐리다', () => {
    const cells = cellsOf(oldMonths, Q30)
    const faded = [...cells].filter(([, cell]) => (cell.kind === 'num' || cell.kind === 'text') && cell.late).map(([id]) => id)
    expect(faded.length).toBeGreaterThan(0)
    expect(faded.filter((id) => !['c32', 'c33', 'c35', 'c36', 'c46'].includes(id))).toEqual([])
    expect(cells.get('c46')).toMatchObject({ kind: 'num', late: true, title: '10월 31일까지 저장된 숫자' })
    expect(cellsOf(many, Q30).get('c46')).toMatchObject({ kind: 'num', late: false, title: null })
  }, SLOW)

  it('AC-12510.10: 어제까지 저장한 의원은 흐린 칸이 없다', () => {
    const shown = [...cellsOf(many, Q30).values()].flatMap((cell) => (cell.kind === 'num' || cell.kind === 'text' ? [cell.late] : []))
    expect(shown.length).toBeGreaterThan(70)
    expect(shown).not.toContain(true)
  }, SLOW)
})

describe('AC-12512.3 · AC-12512.5 가운데값 · 높음/낮음', () => {
  /** 많이 낸 10명 중 1명이 낸 몫(c13)을 원하는 %로 만든 의원. end = 저장본 끝 날 */
  const share = (id: string, pct: number, end = '2026-12-11'): Place => {
    const state = stateOf(many, 'revenue', Q30)
    const { slices } = state.data
    const bit = { ...slices.revenue.bit!, spread: { ...slices.revenue.bit!.spread!, top: [pct, 100 - pct, 0, 0], total: 100 } }
    return { hospital: { id, name: `지어낸 ${id}의원`, own: false, region: '부산' }, state: { ...state, savedEnd: end, data: { ...state.data, slices: { ...slices, revenue: { ...slices.revenue, bit } as typeof slices.revenue } } } }
  }
  const c13Of = (list: readonly Place[]) => rowNamed(rowsFor('revenue', Q30, list), 'c13')

  it('AC-12512.5: 흐린 칸이 가장 커도 가운데값은 나머지 넷으로, 높음은 나머지 넷 가운데 가장 큰 곳에 붙는다', () => {
    const none = placeOf(bare, 'revenue', Q30)
    const list = [share('나', 40), share('라', 90, '2026-12-08'), none, share('가', 10), share('다', 30), share('마', 20)]
    const row = c13Of(list)
    expect(row.cells.map(({ cell }) => (cell.kind === 'num' ? [cell.text, cell.late] : cell.kind))).toEqual([['40.0%', false], ['90.0%', true], 'none', ['10.0%', false], ['30.0%', false], ['20.0%', false]])
    expect(row.mid).toBe('25.0%')
    expect(row.cells.map((one) => one.end)).toEqual(['high', null, null, 'low', null, null])
    // 줄 세우기: 흐린 의원은 숫자 있는 의원 뒤 · 빈칸 의원 앞
    const places = list.map(({ hospital }, i) => ({ hospital, cell: row.cells[i]!.cell }))
    expect(sortHospitals(places, 'desc').map((one) => one.hospital.id)).toEqual(['나', '다', '마', '가', '라', 'h-bare'])
    expect(sortHospitals(places, 'asc').map((one) => one.hospital.id)).toEqual(['가', '마', '다', '나', '라', 'h-bare'])
  }, SLOW)

  it('AC-12512.5: 흐리지 않은 숫자가 하나뿐이면 가운데값 · 표시가 없다', () => {
    const row = c13Of([share('가', 10), share('나', 90, '2026-12-08')])
    expect([row.mid, ...row.cells.map((one) => one.end)]).toEqual([null, null, null])
  }, SLOW)

  it('AC-12512.5: 높음 · 낮음의 색은 카드의 좋은 방향을 따른다', () => {
    const rows = rowsFor('revenue', LAST, [placeOf(many, 'revenue', LAST), placeOf(single, 'revenue', LAST)])
    const tones = (id: ItemId) => Object.fromEntries(rowNamed(rows, id).cells.map((one) => [one.end, one.tone]))
    expect(tones('c5')).toEqual({ high: 'good', low: 'bad' }) // 높을수록 좋음
    expect(tones('c17')).toEqual({ high: 'bad', low: 'good' }) // 낮을수록 좋음
    expect(tones('c3')).toEqual({ high: 'flat', low: 'flat' })
  }, SLOW)

  it('AC-12512.3: 글 · 펼쳐 보기 · 끝 묶음(c101 · c92) 줄은 가운데값 · 표시가 없고, 가운데값은 칸과 같은 글 꼴이다', () => {
    for (const tab of TABS) {
      for (const row of rowsFor(tab, Q30, [placeOf(many, tab, Q30), placeOf(single, tab, Q30), placeOf(uis, tab, Q30)])) {
        const { spec } = row
        if (spec.shape === 'num' && spec.tail !== true) {
          const values = row.cells.flatMap(({ cell }) => (cell.kind === 'num' && !cell.late ? [cell.value] : [])).sort((a, b) => a - b)
          if (values.length === 3) expect([spec.id, row.mid]).toEqual([spec.id, spec.fmt!(values[1]!)])
          if (values.length < 2) expect([spec.id, row.mid]).toEqual([spec.id, null])
        } else {
          expect([spec.id, row.mid, ...row.cells.map((one) => one.end)]).toEqual([spec.id, null, ...row.cells.map(() => null)])
          expect(row.cells.every((one) => one.tone === 'flat')).toBe(true)
        }
      }
    }
    const summary = rowsFor('summary', Q30, [placeOf(many, 'summary', Q30), placeOf(single, 'summary', Q30)])
    expect(cellsIn(summary, 'c101').map((cell) => cell.kind)).toEqual(['num', 'num'])
    expect(rowNamed(summary, 'c92').cells).toEqual([])
  }, SLOW)
})

describe('AC-12510.6 · AC-12510.9 의원 머리 칸', () => {
  const named = (id: string, state: HospitalState, own = false): Place => ({ hospital: { id, name: `지어낸 ${id}의원`, own, region: '부산' }, state })
  /** 머문 시간 자료가 없는 답(도우미 0.20.0 앞) */
  const oldHelper = (): Ready => {
    const state = stateOf(many, 'ops', Q30)
    const { slices } = state.data
    return { ...state, data: { ...state.data, slices: { ...slices, ops: { ...slices.ops, stay: { now: null, prev: null, known: false } } } } }
  }

  it('AC-12510.6: 상태 칩은 하나만, 차례는 내 의원 → 못 읽음 → 저장 안 됨 → 의사랑 → 도우미 옛 판이다', () => {
    const list = [
      named('내것', { kind: 'failed' }, true),
      named('내옛판', oldHelper(), true),
      named('못', { kind: 'failed' }),
      named('기다림', { kind: 'wait' }),
      named('없음', { ...oldHelper(), saved: 'none', savedEnd: null }),
      named('의사랑', stateOf(uis, 'ops', Q30)),
      named('옛판', oldHelper()),
      named('보통', stateOf(many, 'ops', Q30)),
    ]
    expect(cellsIn(rowsFor('ops', Q30, list), 'c102').map(whyIn)).toEqual([null, '도우미 옛 판', null, null, '저장 안 됨', '의사랑', '도우미 옛 판', null])
    expect(headsFor('ops', Q30, list).map(({ hospitalId, chip }) => [hospitalId, chip])).toEqual([
      ['내것', '내 의원'], ['내옛판', '내 의원'], ['못', '못 읽음'], ['기다림', null], ['없음', '저장 안 됨'], ['의사랑', '의사랑'], ['옛판', '도우미 옛 판'], ['보통', null],
    ])
    // 지금 탭 칸만 본다
    expect(headsOf({ rows: rowsFor('summary', Q30, []), list: [named('옛판', oldHelper())], span: Q30, today: TEST_TODAY })[0]!.chip).toBeNull()
  }, SLOW)

  it('AC-12510.9: 늦은 저장본은 날짜 칩과 title, 어제까지 저장했으면 title만, 저장본이 없으면 둘 다 없다', () => {
    const list = [placeOf(late, 'revenue', Q30), placeOf(many, 'revenue', Q30), placeOf(bare, 'revenue', Q30), placeOf(uis, 'revenue', Q30), named('기다림', { kind: 'wait' })]
    expect(headsFor('revenue', Q30, list).map(({ until, title }) => [until, title])).toEqual([
      ['12/8까지', '12월 8일까지 저장된 숫자'], [null, '12월 11일까지 저장된 숫자'], [null, null], [null, null], [null, null],
    ])
  }, SLOW)

  it('AC-12510.9: 날짜 칩은 상태 칩과 함께 붙는다', () => {
    expect(headsFor('revenue', Q30, [named('내것', stateOf(late, 'revenue', Q30), true)])).toEqual([{ hospitalId: '내것', chip: '내 의원', until: '12/8까지', title: '12월 8일까지 저장된 숫자' }])
  }, SLOW)

  it('AC-12510.9: 기간 저장본은 늦지 않고 지금 탭의 달 조각 칸만 흐리면 칩의 날은 달 조각의 끝 날이다', () => {
    const untilOn = (tab: BoardTabId) => headsFor(tab, Q30, [placeOf(oldMonths, tab, Q30)])[0]!.until
    expect([untilOn('rx'), untilOn('ops'), untilOn('revenue')]).toEqual(['10/31까지', null, null])
  }, SLOW)
})

describe('AC-12510.7 표 아래 까닭', () => {
  it('AC-12510.7: 나온 까닭만 한 번씩, 까닭 차례대로다', () => {
    const cell = (why: Why): TableRow['cells'][number] => ({ hospitalId: 'a', cell: { kind: 'none', why, long: WHY_LONG[why] }, end: null, tone: 'flat' })
    const rows = rowsFor('summary', LAST, [])
    const filled = rows.map((row, i): TableRow => ({ ...row, cells: [cell('셀 것 없음'), cell('목표 없음'), cell('의사랑'), cell('저장 안 됨')].slice(i % 3) }))
    expect(whysOf(filled)).toEqual(['저장 안 됨', '의사랑', '목표 없음', '셀 것 없음'])
    expect(whysOf(rows)).toEqual([])
  })

  it('AC-12510.7: 건너뛰는 줄(c92)과 빈칸이 안 보이는 펼쳐 보기 줄의 까닭은 적지 않는다', () => {
    const noPicks: FakeClinic = { ...many, picks: [] }
    const list = [placeOf(noPicks, 'rx', Q30)]
    expect(cellsIn(rowsFor('rx', Q30, list), 'c43').map(whyIn)).toEqual(['셀 것 없음'])
    expect(whysOf(rowsFor('rx', Q30, list))).toEqual([])
    expect(whysOf(rowsFor('rx', Q30, [...list, placeOf(uis, 'rx', Q30)]))).toEqual(['의사랑'])
    expect(whysOf(rowsFor('summary', Q30, [placeOf(many, 'summary', Q30)]))).toEqual([])
  }, SLOW)
})

describe('AC-12514.1 펼친 카드의 모델', () => {
  it('AC-12514.1: 다 읽은 의원마다 통계 탭 카드 모델을 주고, 표 칸이 바꿔 센 카드(원장님 한 분 · 고른 처방)는 바꾼 모델을 준다', () => {
    const wait: Place = { hospital: { id: 'w', name: '지어낸 기다림의원', own: false, region: '부산' }, state: { kind: 'wait' } }
    const people = openModels({ id: 'c56', list: [placeOf(many, 'people', Q30), wait, placeOf(single, 'people', Q30)] })
    expect(Object.keys(people)).toEqual(['h-many', 'h-single'])
    expect(people['h-many']).toEqual(cardOf('c56', stateOf(many, 'people', Q30).data))
    expect(people['h-single']).toMatchObject({ kind: 'ok' })
    expect(people['h-single']).not.toEqual(cardOf('c56', stateOf(single, 'people', Q30).data))
    const rx = openModels({ id: 'c43', list: [placeOf(many, 'rx', Q30)] })['h-many']
    if (rx?.kind !== 'ok') throw new Error('빈 카드')
    expect(rx.table.rows).toHaveLength(many.picks.length)
  }, SLOW)
})

// MediAi 통계 묻기(spec mediai-stats TASK-3)가 같은 판정을 쓴다 — 표 칸과 다른 까닭 · 다른 숫자가 나오면 안 된다
describe('AC-13504.3 MediAi가 함께 쓰는 판정', () => {
  const when = (span: AnySpan) => ({ span, today: TEST_TODAY })
  const FIRST: readonly Why[] = ['저장 안 됨', '의사랑', '옛 달']

  it('AC-13504.3: noneOf는 표 칸이 저장 안 됨 · 의사랑 · 옛 달일 때만 그 긴 글이고 나머지는 null이다', () => {
    for (const clinic of [many, single, uis, late, bare, blank]) {
      for (const span of [LAST, Q30, OLD]) {
        const cells = cellsOf(clinic, span)
        for (const { id } of USED) {
          const cell = cells.get(id)!
          const { tab } = rowNamed(TABS.flatMap((one) => rowsFor(one, span, [])), id).item
          const none = noneOf(id, stateOf(clinic, tab, span), when(span))
          // 카드 모델이 스스로 '저장 안 됨' 글을 낸 칸은 표에서만 그렇게 묶인다(MediAi는 모델 글을 쓴다)
          if (none !== null) expect([clinic.hospital.id, id, cell]).toEqual([clinic.hospital.id, id, { kind: 'none', why: expect.any(String), long: none }])
          else if (cell.kind === 'none' && FIRST.slice(1).includes(cell.why)) expect([clinic.hospital.id, id, cell.why]).toEqual([clinic.hospital.id, id, 'noneOf가 놓침'])
          if (none !== null) expect(FIRST.map((why) => WHY_LONG[why])).toContain(none)
        }
      }
    }
  }, SLOW)

  it('AC-13504.3: 직접 적은 날짜도 판정한다 — 날 줄이 있으면 null, 저장본이 있어야 하는 카드는 저장 안 됨', () => {
    const days: AnySpan = { kind: 'range', from: '2026-12-01', to: '2026-12-11' }
    expect(noneOf('c18', stateOf(many, 'patients', days), when(days))).toBeNull()
    expect(noneOf('c79', stateOf(many, 'patients', days), when(days))).toBe(WHY_LONG['저장 안 됨'])
    expect(noneOf('c18', stateOf(blank, 'patients', days), when(days))).toBe(WHY_LONG['저장 안 됨'])
  }, SLOW)

  it('AC-13504.3: lateEnd는 흐린 칸과 같은 끝 날이고, dayEnd는 날 줄이 기간보다 먼저 끝난 날이다(쉬는 날뿐이면 null)', () => {
    const spec = (id: ItemId) => CARD_SPECS.find((one) => one.id === id)!
    expect(lateEnd(spec('c13'), stateOf(late, 'revenue', Q30), when(Q30))).toBe('2026-12-08')
    expect(lateEnd(spec('c13'), stateOf(many, 'revenue', Q30), when(Q30))).toBeNull()
    expect(lateEnd(spec('c18'), stateOf(late, 'patients', Q30), when(Q30))).toBeNull()
    expect(lateEnd(spec('c46'), stateOf(oldMonths, 'rx', Q30), when(Q30))).toBe('2026-10-31')
    expect(dayEnd(spec('c18'), stateOf(late, 'patients', Q30))).toBe('2026-12-08')
    expect(dayEnd(spec('c1'), stateOf(late, 'revenue', Q30))).toBe('2026-12-08')
    expect(dayEnd(spec('c18'), stateOf(many, 'patients', Q30))).toBeNull()
    expect(dayEnd(spec('c18'), stateOf(late, 'patients', LAST))).toBeNull()
    expect(dayEnd(spec('c13'), stateOf(late, 'revenue', Q30))).toBeNull() // 저장본으로 세는 카드는 lateEnd가 본다
    const sunday: AnySpan = { kind: 'range', from: '2026-11-25', to: '2026-11-29' }
    expect(dayEnd(spec('c18'), stateOf(late, 'patients', sunday))).toBeNull()
  }, SLOW)

  it('AC-13504.1: modelOf는 펼친 카드의 모델 그대로이고, 거르기를 주면 통계 탭이 그 거르기로 그리는 모델이다', () => {
    for (const tab of TABS) {
      for (const { id } of itemsOf(tab)) {
        const open = openModels({ id, list: [placeOf(many, tab, LAST)] })['h-many']
        expect([id, modelOf(id, stateOf(many, tab, LAST))]).toEqual([id, open])
      }
    }
    const state = stateOf(many, 'patients', LAST)
    const ctx: BoardCtx = { ...CARD_CTX, doc: 'DA' }
    expect(modelOf('c18', state, ctx)).not.toEqual(modelOf('c18', state))
    expect(modelOf('c18', state, ctx)).toMatchObject({ kind: 'ok' })
    expect(modelOf('c102', stateOf(many, 'ops', LAST), ctx)).toEqual({ kind: 'dim', why: 'doc' })
    // 원장님이 한 분인 의원의 바꾼 모델은 전체로 다시 센 것이라, 거르면 쓰지 않는다(전체 숫자가 처방 하나의 숫자로 보이지 않게)
    const one = stateOf(single, 'people', LAST)
    const { key } = one.data.clinic.groups[0]!
    expect(modelOf('c24', one)).toMatchObject({ kind: 'ok', num: { unit: '명' } })
    expect(modelOf('c24', one, { ...CARD_CTX, rx: { kind: 'group', key } })).toMatchObject({ num: null, phrase: '원장님 한 분' })
    expect(modelOf('c56', one, ctx)).toEqual({ kind: 'dim', why: 'doc' })
  }, SLOW)

  it('AC-13504.1: 처방 골라 보기(c43)를 처방으로 거르면 골라 둔 처방이 아니라 물은 처방의 줄이다(그 기간에 없으면 0건)', () => {
    const state = stateOf(many, 'rx', LAST)
    const rows = (rx: BoardCtx['rx']) => {
      const model = modelOf('c43', state, { ...CARD_CTX, rx })
      return model.kind === 'ok' ? model.table.rows.map((row) => row.slice(0, 3)) : []
    }
    expect(rows({ kind: 'all' }).map((row) => row[0])).toEqual(['INJ10', 'EW300'])
    expect(rows({ kind: 'code', code: 'mt200' })).toEqual([['MT200', '도수치료 30분', expect.stringMatching(/^[1-9]\d*건$/)]])
    expect(rows({ kind: 'code', code: 'NONE1' })).toEqual([['NONE1', 'NONE1', '0건']])
    const { key } = state.data.clinic.groups.find((group) => group.name === '주사')!
    expect(rows({ kind: 'group', key }).map((row) => row[0])).toEqual(['INJ10', 'INJ20'])
  }, SLOW)
})
