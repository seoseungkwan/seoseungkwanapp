import { describe, expect, it } from 'vitest'
import { RSV_NAMES, RSV_ROWS, type ClosingDay } from '@/types/closing'
import { bitCells } from './bitCells'
import { buildBitList } from './bitList'
import { bitAll, rowsNamed, rowsOf, sampleDay, zeroDay } from './erp.test.data'
import { emptyBitSettings } from './settings'
import { AGES, CARE, whereText } from './uis.test.data'

// 비트 목록 모양(specs/erp-tab REQ-11405, design.md 5절). 줄 차례는 ERP 화면 차례

const D1 = '2026-11-01'
const D2 = '2026-11-02'
const D3 = '2026-11-03'
const rowOf = (...args: Parameters<typeof rowsNamed>) => {
  const found = rowsNamed(...args)
  expect(found).toHaveLength(1)
  return found[0]
}

describe('AC-11405.4 buildBitList — 줄과 열', () => {
  const s = bitAll({ etcNames: { etc1: '크라이오', etc2: '핫팩', etc3: '', etc4: '' } })
  const days = [sampleDay(D2), sampleDay(D3)]
  const list = buildBitList(days, s)

  it('AC-11405.4: 줄 131개, 머리는 업무일지 1(진료 · 치료현황 → 외래 수입 → 입원수입 → 환자현황) → 업무일지 2(예약 → 건수 → 연령별 → 운영 지표 → 매출)', () => {
    expect([list.source, list.rowCount, list.directCount, rowsOf(list).length]).toEqual(['bit', 131, 0, 131])
    expect(list.lines.flatMap((l) => (l.kind === 'row' ? [] : [l]))).toEqual([
      { kind: 'journal', text: '업무일지 1' },
      { kind: 'section', text: '진료 · 치료현황' },
      { kind: 'section', text: '외래 수입' },
      { kind: 'section', text: '입원수입' },
      { kind: 'section', text: '환자현황' },
      { kind: 'journal', text: '업무일지 2' },
      { kind: 'section', text: '예약' },
      { kind: 'section', text: '치료별 신환/90일초진/재진 건수' },
      { kind: 'section', text: '연령별 신환/90일초진/재진' },
      { kind: 'section', text: '운영 지표' },
      { kind: 'section', text: '치료별 매출', sub: '금액(원)' },
    ])
  })

  it('AC-11405.4: 줄 이름 · 열 이름 · 짧은 묶음 이름과 차례', () => {
    const one = (section: string, names: string[]) => names.map((n) => `${section}|${n}`)
    const table = (section: string, names: string[], cols: string[]) => names.flatMap((n) => cols.map((c) => `${section}|${n} ${c}`))
    const three = ['신환', '90일초진', '재진']
    expect(rowsOf(list).map((r) => `${r.section}|${r.name}${r.col === null ? '' : ` ${r.col}`}`)).toEqual([
      ...one('치료현황', CARE),
      ...one('외래 수입', ['외래 총매출', '청구액(-)', '미수입금(+)', '미수발생(-)', '비급여', '감액', '장애인기금(-)', '진료수납액', '카드수납액(-)', '현금수납액(-)', '계좌이체액(-)', '현불/환불(-)']),
      ...one('입원수입', ['청구', '비급여', '본인부담금', '수납액']),
      ...one('환자현황', ['신환', '90일초진', '재진', '물리치료내원', '진찰료 산정안함', '합계']),
      ...table('예약', RSV_ROWS.map((r) => RSV_NAMES[r]), ['총갯수', '내원', '변경', '취소']),
      '예약|실예약환자수',
      ...table('치료별 건수', ['씨암(주사)', 'SONO(주사)', '관절조영', '도수', '충격파', '크라이오', '핫팩', '기타3', '기타4'], three),
      ...table('연령별', AGES, three),
      ...one('운영 지표', ['도수 총금액', '충격파 총금액', 'ESWT Standard', 'ESWT Radial', '주사1회환자', '신환주사환자', '신환주사건수']),
      ...one('치료별 매출', ['씨암', 'SONO', '관절조영', '도수', '충격파', '물리치료', '크라이오', '핫팩', '기타3', '기타4']),
    ])
  })

  it('AC-11405.4: 열은 날짜이고, 칸마다 그날 칸 계획의 값 · 까닭과 ERP 칸 자리 그대로다. 줄 열쇠는 서로 다르다', () => {
    const other = sampleDay(D3)
    other.money.cash = 55
    other.money.transfer = null
    const two = buildBitList([days[0], other], s)
    const plans = [days[0], other].map((day) => bitCells(day, s))
    const at = new Map(plans[0].map((cell, i) => [whereText(cell.where), i]))
    for (const row of rowsOf(two)) {
      const i = at.get(whereText(row.where!))!
      expect(row.cells).toEqual(plans.map((plan) => (plan[i].value !== null ? { value: plan[i].value } : { why: plan[i].why })))
    }
    expect(rowOf(two, '외래 수입', '현금수납액(-)').cells).toEqual([{ value: '1208300' }, { value: '55' }])
    expect(two.days.map((d) => [d.date, d.files])).toEqual([[D2, null], [D3, null]])
    expect(new Set(rowsOf(two).map((r) => r.key)).size).toBe(131)
  })

  it('AC-11405.4: 모든 날이 같은 까닭이면 줄 꼬리표(rowWhy), 어떤 날만이면 칸 까닭이다', () => {
    const none = sampleDay(D2)
    none.money.receivableIn = null
    none.money.discount = null
    const other = sampleDay(D3)
    other.money.discount = null
    const got = buildBitList([none, other], s)
    expect(rowOf(got, '치료별 매출', '기타3')).toMatchObject({ rowWhy: 'unpicked', cells: [{ why: 'unpicked' }, { why: 'unpicked' }] })
    expect(rowOf(got, '외래 수입', '감액').rowWhy).toBe('unknown')
    expect(rowOf(got, '외래 수입', '미수입금(+)')).toMatchObject({ rowWhy: null, cells: [{ why: 'unknown' }, { value: '35000' }] })
    expect(got.whys).toEqual(['unpicked', 'unknown'])
    expect(buildBitList([sampleDay()], bitAll()).whys).toEqual([])
  })

  it('AC-11405.4: 기타 이름이 고정 줄 이름과 같아도 줄마다 제 값이고 열쇠가 겹치지 않는다', () => {
    const clash = buildBitList([sampleDay()], bitAll({ etcNames: { etc1: '도수', etc2: '핫팩', etc3: '핫팩', etc4: '' } }))
    expect(rowsNamed(clash, '치료별 매출', '도수').map((r) => r.cells)).toEqual([[{ value: '4001234' }], [{ value: '7001234' }]])
    expect(rowsNamed(clash, '치료별 매출', '핫팩')).toHaveLength(2)
    expect(new Set(rowsOf(clash).map((r) => r.key)).size).toBe(131)
  })

  it('AC-11405.4: 날이 없으면 열 없는 131줄', () => {
    const empty = buildBitList([], emptyBitSettings())
    expect([empty.days, empty.whys, empty.warnings, empty.notes]).toEqual([[], [], [], []])
    expect(rowsOf(empty)).toHaveLength(131)
    for (const row of rowsOf(empty)) expect([row.cells, row.rowWhy]).toEqual([[], null])
  })
})

describe('AC-11405.5 진료 0건인 날', () => {
  it('AC-11405.5: 환자 합계가 0인 날은 열을 남기고 zero, 값은 그대로 보인다', () => {
    const list = buildBitList([zeroDay(D1), sampleDay(D2)], bitAll())
    expect(list.days).toEqual([
      { date: D1, zero: true, warn: false, files: null },
      { date: D2, zero: false, warn: false, files: null },
    ])
    expect(rowOf(list, '환자현황', '합계').cells).toEqual([{ value: '0' }, { value: '84' }])
  })
})

describe('AC-11405.6 확인할 것과 같이 받은 진료', () => {
  const overlapped = (date: string, visits: number, shared: number): ClosingDay => ({ ...sampleDay(date), overlap: { visits, carm: 400_000, sono: 300_000, shared } })

  it('AC-11405.6: 경고는 날짜 차례 글이 되고 그 날 머리에 표시가 붙는다', () => {
    const refund = sampleDay(D2)
    refund.money.refund = 33_000
    refund.warnings.unpaidVisits = 1
    const inpatient = sampleDay(D3)
    inpatient.inpatientVisits = 2
    const list = buildBitList([zeroDay(D1), refund, inpatient], bitAll())
    expect(list.warnings).toEqual([
      { date: D2, text: '수납이 끝나지 않은 진료 1건이 있어요.' },
      { date: D2, text: '환불 33,000원이 있어요. 금액을 확인해 주세요.' },
      { date: D3, text: '입원 접수가 있어 입원수입 칸은 채우지 않았어요.' },
    ])
    expect(list.days.map((d) => d.warn)).toEqual([false, true, true])
  })

  it.each([
    ['both', '둘 다에'],
    ['carm', '씨암에만'],
    ['sono', 'SONO에만'],
  ] as const)('AC-11405.6: 같이 받은 진료가 있으면 고르기(%s)대로 넣었다는 한 줄을 둔다', (overlap, into) => {
    const list = buildBitList([overlapped(D2, 1_020, 5_000), sampleDay(D3), overlapped('2026-11-04', 3, 100)], bitAll({ overlap }))
    expect(list.notes).toEqual([`씨암 · SONO를 같이 받은 진료 1,023건은 코드 설정대로 ${into} 넣었어요.`])
  })

  it('AC-11405.6: 금액이 겹치지 않아 빼지 않은 진료는 "씨암에만"으로 세지 않는다', () => {
    const days = [overlapped(D2, 5, 0), overlapped(D3, 2, 700)]
    expect(buildBitList(days, bitAll({ overlap: 'carm' })).notes).toEqual(['씨암 · SONO를 같이 받은 진료 2건은 코드 설정대로 씨암에만 넣었어요.'])
    expect(buildBitList(days, bitAll()).notes).toEqual(['씨암 · SONO를 같이 받은 진료 7건은 코드 설정대로 둘 다에 넣었어요.'])
    expect(buildBitList([days[0]], bitAll({ overlap: 'carm' })).notes).toEqual(['씨암 · SONO를 같이 받은 진료 5건은 금액이 겹치지 않아 둘 다에 넣었어요.'])
  })

  it('AC-11405.6: 같이 받은 진료가 없으면 그 줄이 없다', () => {
    expect(buildBitList([sampleDay(), { ...sampleDay(D3), overlap: { visits: 0, carm: 0, sono: 0, shared: 0 } }], bitAll()).notes).toEqual([])
  })
})
