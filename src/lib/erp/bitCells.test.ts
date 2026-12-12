import { describe, expect, it } from 'vitest'
import type { ClosingDay, OverlapChoice } from '@/types/closing'
import type { BitErpSettings, PlannedCell } from '@/types/erp'
import { bitCells, ETC_CLASH_ROWS, overlapAsks } from './bitCells'
import { bitAll, ETC_NAMES, G, sampleDay } from './erp.test.data'
import { emptyBitSettings } from './settings'
import { WHERE_131, whereText } from './uis.test.data'

// 비트 칸 계획(specs/erp-tab REQ-11405, design.md 5절). 자리 글자는 ERP 화면 글자라 지금 확장(extension-erp cells.ts)과 한 글자도 다르지 않아야 한다

const COUNT = '2|치료별 신환/90일초진/재진 건수'
const AGE = '2|연령별 신환/90일초진/재진'
const SALES = '2|치료별 매출'
/** 칸 자리 글자 → 값, 빈 칸은 까닭 */
const sheet = (cells: PlannedCell[]): Record<string, string> => Object.fromEntries(cells.map((c) => [whereText(c.where), c.value ?? String(c.why)]))
const plan = (day: ClosingDay, s: BitErpSettings) => sheet(bitCells(day, s))
const pick = (all: Record<string, string>, prefix: string) => Object.fromEntries(Object.entries(all).filter(([key]) => key.startsWith(prefix)))
const three = (card: string, row: string, values: string[]) => ['신환', '90일초진', '재진'].map((col, i) => [`${card}|${row}|${col}`, values[i]])

describe('AC-11405.1 bitCells — 131칸의 차례 · 자리 · 값', () => {
  const cells = bitCells(sampleDay(), bitAll())
  const all = sheet(cells)

  it('AC-11405.1: 업무일지 1 32칸 + 업무일지 2 99칸 = 131칸, 같은 자리가 없고 모두 값이 있다', () => {
    expect(cells).toHaveLength(131)
    expect(cells.filter((c) => c.where.j === 1)).toHaveLength(32)
    expect(new Set(cells.map((c) => whereText(c.where))).size).toBe(131)
    for (const cell of cells) {
      expect(cell.why, whereText(cell.where)).toBeUndefined()
      expect(cell.value, whereText(cell.where)).toMatch(/^-?\d+$/)
    }
  })

  it('AC-11405.1: 칸 차례와 자리 글자는 ERP 화면 글자 그대로(의사랑 칸 계획과 같은 차례)', () => {
    const names = { etc1: '크라이오', etc2: '테이핑', etc3: '', etc4: '' }
    expect(bitCells(sampleDay(), bitAll({ etcNames: names })).map((c) => whereText(c.where))).toEqual(WHERE_131)
    expect(bitCells(sampleDay(), { ...emptyBitSettings(), etcNames: names }).map((c) => whereText(c.where))).toEqual(WHERE_131)
  })

  it('AC-11405.1: 업무일지 1 — 환자현황 · 진료 · 치료현황 · 외래 수입 · 입원수입(입원 접수가 없으면 0)', () => {
    expect(pick(all, '1|')).toEqual({
      '1|환자현황|신환': '7',
      '1|환자현황|90일초진': '10',
      '1|환자현황|재진': '52',
      '1|환자현황|물리치료내원': '11',
      '1|환자현황|진찰료 산정안함': '4',
      '1|환자현황|합계': '84',
      '1|진료 · 치료현황|씨암': G.patients(0),
      '1|진료 · 치료현황|SONO': G.patients(1),
      '1|진료 · 치료현황|도수상담': G.patients(10),
      '1|진료 · 치료현황|도수치료': G.patients(3),
      '1|진료 · 치료현황|충격파(체충)': G.patients(4),
      '1|진료 · 치료현황|관절조영술': G.patients(2),
      '1|진료 · 치료현황|리푸스': G.patients(11),
      '1|진료 · 치료현황|손발톱케어': G.patients(12),
      '1|진료 · 치료현황|CT': G.patients(13),
      '1|진료 · 치료현황|수술': G.patients(14),
      '1|외래 수입|외래 총매출': '11668530',
      '1|외래 수입|청구액(-)': '6120400',
      '1|외래 수입|미수입금(+)': '35000',
      '1|외래 수입|미수발생(-)': '12000',
      '1|외래 수입|비급여': '2410300',
      '1|외래 수입|감액': '8000',
      '1|외래 수입|장애인기금(-)': '1500',
      '1|외래 수입|진료수납액': '5571630',
      '1|외래 수입|카드수납액(-)': '4012330',
      '1|외래 수입|현금수납액(-)': '1208300',
      '1|외래 수입|계좌이체액(-)': '351000',
      '1|외래 수입|현불/환불(-)': '0',
      '1|입원수입|청구': '0',
      '1|입원수입|비급여': '0',
      '1|입원수입|본인부담금': '0',
      '1|입원수입|수납액': '0',
    })
  })

  it('AC-11405.1: 예약 = 줄마다 고른 메모 번호들의 합(그날 없는 메모는 0), 실예약환자수는 늘 채운다', () => {
    const four = (row: string, values: number[]) => ['총갯수', '내원', '변경', '취소'].map((col, i) => [`2|예약|${row}|${col}`, String(values[i])])
    expect(pick(all, '2|예약|')).toEqual(
      Object.fromEntries([
        ...four('주사', [51, 52, 53, 54]),
        ...four('경과', [61, 62, 63, 64]),
        ...four('도수', [21 + 31 + 41, 22 + 32 + 42, 23 + 33 + 43, 24 + 34 + 44]),
        ...four('충격파', [11, 12, 13, 14]),
        ...four('진료예약', [0, 0, 0, 0]),
        ...four('기타(수액,드레싱등)', [0, 0, 0, 0]),
        ['2|예약|실예약환자수|총갯수', '77'],
      ]),
    )
    const spaced = sampleDay()
    spaced.reservations.kinds.push({ kind: ' 30 ', total: 1_000, visited: 0, changed: 0, canceled: 0 })
    const twice = plan(spaced, bitAll({ reservations: { manual: [' 14', '14', '20 '], etc: ['30'] } }))
    expect([twice['2|예약|도수|총갯수'], twice['2|예약|기타(수액,드레싱등)|총갯수']]).toEqual(['52', '1000'])
  })

  it('AC-11405.1: 치료별 건수 · 연령별 · 운영 지표 · 치료별 매출', () => {
    const rows: [string, number][] = [
      ['씨암(주사)', 0],
      ['SONO(주사)', 1],
      ['관절조영', 2],
      ['도수', 3],
      ['충격파', 4],
      [ETC_NAMES.etc1, 6],
      [ETC_NAMES.etc2, 7],
      [ETC_NAMES.etc3, 8],
      [ETC_NAMES.etc4, 9],
    ]
    expect(pick(all, COUNT)).toEqual(Object.fromEntries(rows.flatMap(([row, i]) => three(COUNT, row, [G.fresh(i), G.first90(i), G.again(i)]))))
    const ages = ['10대미만', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80대', '90대']
    expect(pick(all, AGE)).toEqual(Object.fromEntries(ages.flatMap((row, k) => three(AGE, row, [500 + k, 600 + k, 700 + k].map(String)))))
    expect(Object.fromEntries(Object.entries(all).filter(([key]) => key.split('|').length === 2))).toEqual({
      '2|도수 총금액': G.total(3),
      '2|충격파 총금액': G.total(4),
      '2|ESWT Standard': G.patients(15),
      '2|ESWT Radial': G.patients(16),
      '2|주사1회환자': '9',
      '2|신환주사환자': '3',
      '2|신환주사건수': '4',
    })
    const sales: [string, number][] = [['씨암', 0], ['SONO', 1], ['관절조영', 2], ['도수', 3], ['충격파', 4], ['물리치료', 5], ...rows.slice(5)]
    expect(pick(all, SALES)).toEqual(Object.fromEntries(sales.map(([row, i]) => [`${SALES}|${row}|금액(원)`, G.total(i)])))
  })

  it('AC-11405.1: 값은 쉼표 없는 정수 글자 — 원 미만은 버리고 -0은 0, 쪽지에 못 넣는 큰 수(16자리)와 수가 아닌 값은 비운다', () => {
    const day = sampleDay()
    Object.assign(day.money, { total: 1234.9, cash: -0, card: -33_000.5, transfer: 1e15, received: Number.NaN })
    const got = plan(day, bitAll())
    expect(['외래 총매출', '현금수납액(-)', '카드수납액(-)', '계좌이체액(-)', '진료수납액'].map((row) => got[`1|외래 수입|${row}`])).toEqual([
      '1234',
      '0',
      '-33000',
      'unknown',
      'unknown',
    ])
  })
})

describe('AC-11405.2 bitCells — 빈 칸 까닭', () => {
  it('AC-11405.2: 아무것도 고르지 않으면 치료 · 예약 줄 79칸이 unpicked, 나머지 52칸은 값', () => {
    const cells = bitCells(sampleDay(), emptyBitSettings())
    const unpicked = cells.filter((c) => c.why === 'unpicked')
    // 물리치료내원 1 · 진료 · 치료현황 10 · 예약 24 · 치료별 건수 27 · 운영 지표 7 · 치료별 매출 10 = 79
    expect(unpicked).toHaveLength(79)
    expect(cells.filter((c) => c.value !== null)).toHaveLength(52)
    for (const cell of unpicked) expect(cell.value).toBeNull()
  })

  it('AC-11405.2: 고르지 않은 묶음 · 예약 줄은 unpicked, 비트가 모르는 값(null) · 답에 없는 묶음은 unknown', () => {
    const day = sampleDay()
    day.money.refund = null
    day.patients.ptVisit = null
    day.injection = { firstTime: null, newPatients: 3, newLines: 4 }
    day.inpatientVisits = 2
    day.groups = day.groups.filter((g) => g.key !== 'sono')
    day.ages = day.ages.filter((a) => a.band !== '90')
    const s = bitAll()
    delete s.picks.lipus
    delete s.reservations.injection
    const got = plan(day, s)
    expect(Object.fromEntries(Object.entries(got).filter(([, v]) => !/^-?\d+$/.test(v)))).toEqual({
      '1|환자현황|물리치료내원': 'unknown',
      '1|진료 · 치료현황|SONO': 'unknown',
      '1|진료 · 치료현황|리푸스': 'unpicked',
      '1|외래 수입|현불/환불(-)': 'unknown',
      ...Object.fromEntries(['청구', '비급여', '본인부담금', '수납액'].map((row) => [`1|입원수입|${row}`, 'unknown'])),
      ...Object.fromEntries(['총갯수', '내원', '변경', '취소'].map((col) => [`2|예약|주사|${col}`, 'unpicked'])),
      ...Object.fromEntries(three(COUNT, 'SONO(주사)', ['unknown', 'unknown', 'unknown'])),
      ...Object.fromEntries(three(AGE, '90대', ['unknown', 'unknown', 'unknown'])),
      '2|주사1회환자': 'unknown',
      [`${SALES}|SONO|금액(원)`]: 'unknown',
    })
    delete s.picks.ptVisit
    expect(plan(day, s)['1|환자현황|물리치료내원']).toBe('unpicked')
    day.injection = null
    expect(['주사1회환자', '신환주사환자', '신환주사건수'].map((f) => plan(day, s)[`2|${f}`])).toEqual(['unknown', 'unknown', 'unknown'])
  })

  it('AC-11405.2: 기타 줄 이름은 설정의 이름, 비면 기타1~4다. 이름이 비면 코드를 골랐어도 넣을 줄이 없어 unpicked다', () => {
    const s = bitAll({ etcNames: { etc1: '  크라이오 ', etc2: '', etc3: '수액', etc4: ' ' } })
    delete s.picks.etc3
    const got = plan(sampleDay(), s)
    expect(Object.keys(pick(got, SALES)).slice(6)).toEqual(['크라이오', '기타2', '수액', '기타4'].map((row) => `${SALES}|${row}|금액(원)`))
    expect(['크라이오', '기타2', '수액', '기타4'].map((row) => got[`${SALES}|${row}|금액(원)`])).toEqual([G.total(6), 'unpicked', 'unpicked', 'unpicked'])
    expect([got[`${COUNT}|크라이오|90일초진`], got[`${COUNT}|기타2|신환`]]).toEqual([G.first90(6), 'unpicked'])
  })

  it('AC-11405.2: 기타 이름과 겹치면 안 되는 고정 줄 이름은 치료별 건수 · 치료별 매출의 고정 줄 전부다', () => {
    expect([...ETC_CLASH_ROWS]).toEqual(['씨암(주사)', 'SONO(주사)', '관절조영', '도수', '충격파', '씨암', 'SONO', '물리치료'])
    const etc: string[] = Object.values(ETC_NAMES)
    const rows = bitCells(sampleDay(), bitAll()).flatMap(({ where }) => ('card' in where && /^치료별/.test(where.card) ? [where.row] : []))
    expect([...new Set(rows)].filter((row) => !etc.includes(row)).sort()).toEqual([...ETC_CLASH_ROWS].sort())
  })
})

describe('AC-11405.3 씨암 · SONO를 같이 받은 진료', () => {
  const withOverlap = (overlap: ClosingDay['overlap']): ClosingDay => ({ ...sampleDay(), overlap })
  const DOUBLED = { visits: 9, carm: 400_000, sono: 300_000, shared: 120_000 }
  const sales = (overlap: ClosingDay['overlap'], choice: OverlapChoice) => {
    const got = plan(withOverlap(overlap), bitAll({ overlap: choice }))
    return [got[`${SALES}|씨암|금액(원)`], got[`${SALES}|SONO|금액(원)`]]
  }

  it('AC-11405.3: 두 번 세는 날은 고르기대로 — 둘 다면 그대로, 씨암에만이면 SONO에서, SONO에만이면 씨암에서 뺀다', () => {
    expect(sales(DOUBLED, 'both')).toEqual(['1001234', '2001234'])
    expect(sales(DOUBLED, 'carm')).toEqual(['1001234', '1701234'])
    expect(sales(DOUBLED, 'sono')).toEqual(['601234', '2001234'])
  })

  it('AC-11405.3: 두 번 세지 않는 날(겹친 금액 0 · 같이 받은 진료 없음)은 무엇을 골랐든 둘 다 넣은 값이다', () => {
    for (const overlap of [null, { ...DOUBLED, shared: 0 }, { visits: 0, carm: 0, sono: 0, shared: 0 }]) {
      for (const choice of ['carm', 'sono', 'both'] as const) expect(sales(overlap, choice)).toEqual(['1001234', '2001234'])
    }
    expect([overlapAsks(DOUBLED), overlapAsks({ ...DOUBLED, shared: 0 }), overlapAsks({ ...DOUBLED, visits: 0 }), overlapAsks(null)]).toEqual([true, false, false, false])
  })

  it('AC-11405.3: 고르기는 치료별 매출 두 칸만 바꾼다(건수 · 다른 매출 · 운영 지표는 그대로)', () => {
    const base = plan(withOverlap(DOUBLED), bitAll())
    for (const [choice, row] of [['carm', 'SONO'], ['sono', '씨암']] as const) {
      const got = plan(withOverlap(DOUBLED), bitAll({ overlap: choice }))
      expect(Object.keys(base).filter((key) => base[key] !== got[key])).toEqual([`${SALES}|${row}|금액(원)`])
    }
  })
})
