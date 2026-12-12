import { describe, expect, it } from 'vitest'
import { RSV_NAMES, RSV_ROWS } from '@/types/closing'
import type { ErpList, ErpRow } from '@/types/erp'
import { AGES, allPicked, CARE, dayOf, nonePicked, whereText } from './uis.test.data'
import { uisCells } from './uisCells'
import { buildUisList } from './uisList'

// 의사랑 목록(specs/erp-tab design.md 5절). 줄 차례는 의사랑판 시트 차례(extension-erp uisSheet.ts UIS_SHEET_FIELDS), 직접 입력 18줄을 끼운다

const D7 = '2026-12-07'
const D8 = '2026-12-08'
const D9 = '2026-12-09'
const rowsOf = (list: ErpList) => list.lines.filter((l): l is ErpRow => l.kind === 'row')
const rowOf = (list: ErpList, section: string, name: string, col: string | null = null) => {
  const found = rowsOf(list).filter((r) => r.section === section && r.name === name && r.col === col)
  expect(found, `${section} ${name} ${col}`).toHaveLength(1)
  return found[0]
}
const THREE = ['신환', '90일초진', '재진']

describe('AC-11407.2 buildUisList — 149줄과 열', () => {
  const days = [dayOf({}, D7), dayOf({ rsvPatients: null }, D9)]
  const list = buildUisList(days, allPicked())

  it('AC-11407.2: 줄은 131칸 + 직접 입력 18줄 = 149줄, 머리는 업무일지 둘 · 구역 열둘', () => {
    const rows = rowsOf(list)
    expect(list.source).toBe('uisarang')
    expect(rows).toHaveLength(149)
    expect([list.rowCount, list.directCount]).toEqual([131, 18])
    expect(rows.filter((r) => r.where !== null)).toHaveLength(131)
    expect(new Set(rows.map((r) => r.key)).size).toBe(149)
    expect(list.lines.flatMap((l) => (l.kind === 'row' ? [] : [l]))).toEqual([
      { kind: 'journal', text: '업무일지 1' },
      { kind: 'section', text: '진료 · 치료현황' },
      { kind: 'section', text: '외래 수입' },
      { kind: 'section', text: '입원수입' },
      { kind: 'section', text: '지출' },
      { kind: 'section', text: '환자현황' },
      { kind: 'section', text: '신환경로' },
      { kind: 'journal', text: '업무일지 2' },
      { kind: 'section', text: '예약' },
      { kind: 'section', text: '치료별 신환/90일초진/재진 건수' },
      { kind: 'section', text: '상담-전환률' },
      { kind: 'section', text: '연령별 신환/90일초진/재진' },
      { kind: 'section', text: '운영 지표' },
      { kind: 'section', text: '치료별 매출', sub: '금액(원)' },
    ])
  })

  it('AC-11407.2: 줄 이름과 차례는 의사랑판 시트 그대로(직접 입력 줄 포함), 짧은 묶음 이름을 단다', () => {
    const one = (section: string, names: string[]) => names.map((n) => `${section}|${n}`)
    const table = (section: string, names: string[], cols: string[]) => names.flatMap((n) => cols.map((c) => `${section}|${n} ${c}`))
    expect(rowsOf(list).map((r) => `${r.section}|${r.name}${r.col === null ? '' : ` ${r.col}`}`)).toEqual([
      ...one('치료현황', CARE),
      ...one('외래 수입', ['외래 총매출', '청구액(-)', '미수입금(+)', '미수발생(-)', '비급여', '감액', 'MOU 감액', '장애인기금(-)', '진료수납액', '카드수납액(-)', '현금수납액(-)', '계좌이체액(-)', '현불/환불(-)']),
      ...one('입원수입', ['청구', '비급여', '본인부담금', '수납액']),
      ...one('지출', ['현금', '카드', 'FREE']),
      ...one('환자현황', ['신환', '90일초진', '재진', '물리치료내원', '진찰료 산정안함', '합계']),
      ...one('신환경로', ['지인소개', '간판', '인터넷', '홍보물', '기타']),
      ...table('예약', RSV_ROWS.map((r) => RSV_NAMES[r]), ['총갯수', '내원', '변경', '취소']),
      '예약|실예약환자수',
      ...table('치료별 건수', ['씨암(주사)', 'SONO(주사)', '관절조영', '도수', '충격파', '크라이오', '테이핑', '기타3', '기타4'], THREE),
      ...table('상담-전환률', ['도수치료', '체외충격파', '기타'], ['상담건수', '예약건수', '실행건수']),
      ...table('연령별', AGES, THREE),
      ...one('운영 지표', ['도수 총금액', '충격파 총금액', 'ESWT Standard', 'ESWT Radial', '주사1회환자', '신환주사환자', '신환주사건수']),
      ...one('치료별 매출', ['씨암', 'SONO', '관절조영', '도수', '충격파', '물리치료', '크라이오', '테이핑', '기타3', '기타4']),
    ])
  })

  it('AC-11407.2: 칸마다 날짜 차례로 uisCells의 값 · 까닭이고, ERP 칸 자리(where)도 그대로다', () => {
    const plans = days.map((day) => uisCells(day, allPicked()))
    const rows = rowsOf(list).filter((r) => r.where !== null)
    const at = new Map(plans[0].map((c, i) => [whereText(c.where), i]))
    expect(new Set(rows.map((r) => whereText(r.where!)))).toEqual(new Set(at.keys()))
    for (const row of rows) {
      const i = at.get(whereText(row.where!))!
      expect(row.cells).toEqual(plans.map((plan) => (plan[i].why === undefined ? { value: plan[i].value } : { why: plan[i].why })))
    }
    expect(rowOf(list, '예약', '실예약환자수').cells).toEqual([{ value: '41' }, { why: 'missing' }])
  })

  it('AC-11407.2: 열은 엑셀이 있는 날 · 엑셀 수(6 가운데) · 확인할 것이 있는 날 표시', () => {
    expect(list.days).toEqual([
      { date: D7, zero: false, warn: false, files: 6 },
      { date: D9, zero: false, warn: true, files: 5 },
    ])
  })

  it('AC-11407.2: 내원 합계가 0인 날만 진료 0건(모르는 날은 아님)', () => {
    const zeroDay = dayOf({ visits: { people: 0, fresh: 0 }, visitPatients: null }, D8)
    const unknown = dayOf({ visits: null, visitPatients: null }, D9)
    expect(buildUisList([dayOf({}, D7), zeroDay, unknown], allPicked()).days.map((d) => d.zero)).toEqual([false, true, false])
  })

  it('AC-11407.2: 모든 날이 같은 까닭으로 빈 줄에만 rowWhy, 직접 입력 18줄은 where가 null이고 direct', () => {
    expect(rowOf(list, '외래 수입', '감액').rowWhy).toBe('none')
    expect(rowOf(list, '치료별 매출', '기타3').rowWhy).toBe('unpicked')
    expect(rowOf(list, '예약', '실예약환자수').rowWhy).toBeNull()
    expect(rowOf(list, '치료현황', '씨암').rowWhy).toBeNull()
    const direct = rowsOf(list).filter((r) => r.rowWhy === 'direct')
    expect(direct).toHaveLength(18)
    for (const row of direct) {
      expect(row.where).toBeNull()
      expect(row.cells).toEqual([{ why: 'direct' }, { why: 'direct' }])
    }
    expect(direct[0].name).toBe('MOU 감액')
  })

  it('AC-11407.2: 목록에 나온 까닭(차례: 코드 안 고름 · 못 읽음 · 의사랑에 없음 · 직접 입력)', () => {
    expect(list.whys).toEqual(['unpicked', 'missing', 'none', 'direct'])
    const named = allPicked({ etcNames: { etc1: '가', etc2: '나', etc3: '다', etc4: '라' } })
    expect(buildUisList([dayOf()], named).whys).toEqual(['none', 'direct'])
  })

  it('AC-11407.2: 기타 이름이 다른 줄 이름과 같아도 줄마다 제 값이고 열쇠가 겹치지 않는다', () => {
    const s = allPicked({ etcNames: { etc1: '도수', etc2: '충격파', etc3: '기타1', etc4: '' } })
    const rows = rowsOf(buildUisList([dayOf()], s))
    expect(rows).toHaveLength(149)
    expect(new Set(rows.map((r) => r.key)).size).toBe(149)
    expect(rows.filter((r) => r.section === '치료별 매출').map((r) => [r.name, r.cells[0]])).toEqual([
      ['씨암', { value: '360000' }],
      ['SONO', { value: '270000' }],
      ['관절조영', { value: '150000' }],
      ['도수', { value: '1200000' }],
      ['충격파', { value: '640000' }],
      ['물리치료', { value: '410000' }],
      ['도수', { value: '90000' }],
      ['충격파', { value: '30000' }],
      ['기타1', { value: '20000' }],
      ['기타4', { why: 'unpicked' }],
    ])
  })

  it('AC-11407.2: 날이 없으면 열 없는 149줄', () => {
    const empty = buildUisList([], nonePicked())
    expect(empty.days).toEqual([])
    expect(rowsOf(empty)).toHaveLength(149)
    for (const row of rowsOf(empty)) expect([row.cells, row.rowWhy]).toEqual([[], null])
    expect([empty.whys, empty.warnings]).toEqual([[], []])
  })
})

describe('AC-11407.3 buildUisList — 확인할 것과 참고 글', () => {
  it('AC-11407.3: 확인할 것은 날짜 차례로 날짜와 글', () => {
    const list = buildUisList([dayOf({}, D7), dayOf({ income: { cash: 350_000 } }, D8), dayOf({ rsvPatients: null }, D9)], allPicked())
    expect(list.warnings).toEqual([
      { date: D8, text: '진료수납액(1,741,100원)이 현금 + 카드(1,738,600원)와 달라요.' },
      { date: D9, text: '예약환자통계 아래쪽 표가 없어 실예약환자수를 비워 두었어요.' },
    ])
    expect(list.days.map((d) => d.warn)).toEqual([false, true, true])
  })

  it('AC-11407.3: 소수 총투여량 묶음은 건수를 비우고 글로 알린다', () => {
    const list = buildUisList([dayOf({ rx: { rows: [{ code: 'SONO1', name: null, qty: 1.5, amount: 0 }], sum: 0 } })], allPicked())
    expect(rowOf(list, '치료현황', 'SONO').cells).toEqual([{ why: 'missing' }])
    expect(list.warnings).toEqual([{ date: D7, text: 'SONO 건수: 고른 코드의 총투여량에 소수가 있어요.' }])
  })

  it('AC-11407.3: 참고 글 — 총투여량은 환자 수가 아님, 예약환자통계 합계(위쪽 표, 없으면 아래쪽 표, 둘 다 없는 날은 뺌)', () => {
    const FIRST = '진료 · 치료현황 · ESWT · 물리치료내원 줄은 고른 코드의 총투여량(처방량)을 더한 값이에요. 비트처럼 환자 수가 아니에요.'
    const days = [
      dayOf({}, D7),
      dayOf({ rsv: { visited: null }, rsvPatients: { rows: 1_040, visited: 35 } }, D8),
      dayOf({ rsv: null, rsvPatients: null }, D9),
    ]
    expect(buildUisList(days, allPicked()).notes).toEqual([
      FIRST,
      '예약은 의사랑에 종류가 없어 비워 두었어요. 예약환자통계 합계: 12/7 45건(내원 38) · 12/8 1,040건(내원 35)',
    ])
    expect(buildUisList([days[2]], allPicked()).notes).toEqual([FIRST, '예약은 의사랑에 종류가 없어 비워 두었어요.'])
  })
})
