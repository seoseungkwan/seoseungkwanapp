import { describe, expect, it } from 'vitest'
import type { PlannedCell, UisDay, UisErpSettings } from '@/types/erp'
import type { UisKind } from '@/types/uisarang'
import { AGE_CARD, AGE_NEW, AGE_REST, AGES, allPicked, CARE, COUNT_CARD, COUNTS, dayOf, nonePicked, RSV_24, WHERE_131, whereText } from './uis.test.data'
import { uisCells, uisPeople, uisWarnings } from './uisCells'

// 하루치 + 의사랑 설정 → 131칸과 확인할 것(specs/erp-tab design.md 5절). 기대값은 의사랑판 시험(extension-erp uisCells.test.ts · C# UisDayRead.test.cs)을 옮긴 것

/** 칸 → 값 글자, 비운 칸은 그 까닭 */
const sheet = (cells: readonly PlannedCell[]): Record<string, string | null> => Object.fromEntries(cells.map((c) => [whereText(c.where), c.why ?? c.value]))
const all = (day: UisDay, s: UisErpSettings = allPicked()) => sheet(uisCells(day, s))
const keysOf = (cells: Record<string, string | null>, why: string) => Object.keys(cells).filter((k) => cells[k] === why)
const without = (...kinds: UisKind[]) => dayOf(Object.fromEntries(kinds.map((k) => [k, null])))

describe('AC-11407.1 uisCells — 여섯 엑셀이 다 있고 코드도 다 고른 날', () => {
  const cells = uisCells(dayOf(), allPicked())
  const got = sheet(cells)

  it('AC-11407.1: 131칸이고 자리 · 차례가 비트 칸 계획(planCells)과 같다', () => {
    expect(cells).toHaveLength(131)
    expect(cells.map((c) => whereText(c.where))).toEqual(WHERE_131)
    expect(new Set(WHERE_131).size).toBe(131)
  })

  it('AC-11407.1: 의사랑에 없는 칸(none)은 75칸 — 업무일지 1은 11칸, 업무일지 2는 64칸', () => {
    const none = cells.filter((c) => c.why === 'none')
    expect(none).toHaveLength(75)
    expect(none.filter((c) => c.where.j === 1)).toHaveLength(11)
    expect(none.filter((c) => c.where.j === 2)).toHaveLength(64)
    for (const c of none) expect(c.value).toBeNull()
  })

  it('AC-11407.1: 업무일지 1 — 재진 = 재진수 − 물리치료내원, 산정안함 = 합계 − (초진 + 재진)', () => {
    expect(Object.fromEntries(Object.entries(got).filter(([k]) => k.startsWith('1|')))).toEqual({
      '1|환자현황|신환': '7',
      '1|환자현황|90일초진': 'none',
      '1|환자현황|재진': '57',
      '1|환자현황|물리치료내원': '31',
      '1|환자현황|진찰료 산정안함': '0',
      '1|환자현황|합계': '97',
      '1|진료 · 치료현황|씨암': '12',
      '1|진료 · 치료현황|SONO': '9',
      '1|진료 · 치료현황|도수상담': '4',
      '1|진료 · 치료현황|도수치료': '15',
      '1|진료 · 치료현황|충격파(체충)': '8',
      '1|진료 · 치료현황|관절조영술': '3',
      '1|진료 · 치료현황|리푸스': '2',
      '1|진료 · 치료현황|손발톱케어': '1',
      '1|진료 · 치료현황|CT': '0',
      '1|진료 · 치료현황|수술': '0',
      '1|외래 수입|외래 총매출': '5182300',
      '1|외래 수입|청구액(-)': '3034600',
      '1|외래 수입|미수입금(+)': 'none',
      '1|외래 수입|미수발생(-)': 'none',
      '1|외래 수입|비급여': '1206000',
      '1|외래 수입|감액': 'none',
      '1|외래 수입|장애인기금(-)': 'none',
      '1|외래 수입|진료수납액': '1741100',
      '1|외래 수입|카드수납액(-)': '1388600',
      '1|외래 수입|현금수납액(-)': '352500',
      '1|외래 수입|계좌이체액(-)': 'none',
      '1|외래 수입|현불/환불(-)': 'none',
      '1|입원수입|청구': 'none',
      '1|입원수입|비급여': 'none',
      '1|입원수입|본인부담금': 'none',
      '1|입원수입|수납액': 'none',
    })
  })

  it('AC-11407.1: 예약 24칸과 치료별 건수 27칸은 none, 실예약환자수는 서로 다른 사람 수', () => {
    for (const k of RSV_24) expect(got[k], k).toBe('none')
    expect(got['2|예약|실예약환자수|총갯수']).toBe('41')
    const counts = Object.entries(got).filter(([k]) => k.startsWith(`2|${COUNT_CARD}|`))
    expect(counts).toHaveLength(27)
    expect(counts.every(([, v]) => v === 'none')).toBe(true)
  })

  it('AC-11407.1: 연령별은 신환 = 신규 · 재진 = 그 밖, 90일초진은 none', () => {
    AGES.forEach((row, i) => {
      expect(got[`2|${AGE_CARD}|${row}|신환`]).toBe(String(AGE_NEW[i]))
      expect(got[`2|${AGE_CARD}|${row}|90일초진`]).toBe('none')
      expect(got[`2|${AGE_CARD}|${row}|재진`]).toBe(String(AGE_REST[i]))
    })
  })

  it('AC-11407.1: 낱칸 — 도수 · 충격파 총금액은 매출, ESWT는 건수, 주사 셋은 none', () => {
    expect(['도수 총금액', '충격파 총금액', 'ESWT Standard', 'ESWT Radial', '주사1회환자', '신환주사환자', '신환주사건수'].map((f) => got[`2|${f}`])).toEqual([
      '1200000', '640000', '5', '3', 'none', 'none', 'none',
    ])
  })

  it('AC-11407.1: 치료별 매출은 고른 코드 총액 합, 기타 줄 이름은 설정 이름', () => {
    expect(['씨암', 'SONO', '관절조영', '도수', '충격파', '물리치료', '크라이오', '테이핑'].map((r) => got[`2|치료별 매출|${r}|금액(원)`])).toEqual([
      '360000', '270000', '150000', '1200000', '640000', '410000', '90000', '30000',
    ])
  })

  it('AC-11407.1: 코드를 골랐는데 이름이 빈 기타 줄은 기타N 자리의 unpicked다(비트와 같음 — ERP에 그 줄이 없다)', () => {
    expect(cells.filter((c) => c.why === 'unpicked')).toEqual([
      { where: { j: 2, card: '치료별 매출', row: '기타3', col: '금액(원)' }, value: null, why: 'unpicked' },
      { where: { j: 2, card: '치료별 매출', row: '기타4', col: '금액(원)' }, value: null, why: 'unpicked' },
    ])
  })

  it('AC-11407.1: 값 칸은 쉼표 없는 정수 글자이고 까닭 열쇠가 없다', () => {
    const values = cells.filter((c) => c.why === undefined)
    expect(values).toHaveLength(131 - 75 - 2)
    for (const c of values) {
      expect(c.value).toMatch(/^\d+$/)
      expect(Object.keys(c)).toEqual(['where', 'value'])
    }
  })
})

describe('AC-11407.1 uisCells — 코드를 고르지 않은 칸', () => {
  it('AC-11407.1: 하나도 안 고르면 unpicked 25칸, 나머지 값은 그대로이고 재진은 재진수 그대로', () => {
    const got = all(dayOf(), nonePicked())
    expect(keysOf(got, 'unpicked')).toEqual([
      '1|환자현황|물리치료내원',
      ...CARE.map((r) => `1|진료 · 치료현황|${r}`),
      ...['도수 총금액', '충격파 총금액', 'ESWT Standard', 'ESWT Radial'].map((f) => `2|${f}`),
      ...['씨암', 'SONO', '관절조영', '도수', '충격파', '물리치료', '크라이오', '테이핑', '기타3', '기타4'].map((r) => `2|치료별 매출|${r}|금액(원)`),
    ])
    expect(got['1|환자현황|재진']).toBe('88')
    expect(Object.values(got).filter((v) => /^\d+$/.test(v ?? ''))).toHaveLength(131 - 75 - 25)
  })

  it('AC-11407.1: 건수 코드와 매출 코드는 따로 — 건수만 고르면 매출은 unpicked, 매출만 고르면 건수는 unpicked', () => {
    const got = all(dayOf(), { ...nonePicked(), counts: { manual: ['MANUAL1'] }, sales: { eswt: ['ESWT9'] } })
    expect(got['1|진료 · 치료현황|도수치료']).toBe('15')
    expect(got['2|치료별 매출|도수|금액(원)']).toBe('unpicked')
    expect(got['2|도수 총금액']).toBe('unpicked')
    expect(got['1|진료 · 치료현황|충격파(체충)']).toBe('unpicked')
    expect(got['2|치료별 매출|충격파|금액(원)']).toBe('640000')
    expect(got['2|충격파 총금액']).toBe('640000')
  })

  it('AC-11407.1: 여러 코드는 더하고, 소문자 · 빈칸 꼴이 달라도 같은 코드, 같은 코드를 두 번 골라도 한 번, 그날 없는 코드는 0', () => {
    const counts = { ct: ['NOPE1'], carm: [' carm1 ', 'CARM1', 'sono1', 'NOPE2'], sono: ['CARM1'] }
    const got = all(dayOf(), { ...nonePicked(), counts, sales: { arthro: ['NOPE3'] } })
    expect(got['1|진료 · 치료현황|CT']).toBe('0')
    expect(got['1|진료 · 치료현황|씨암']).toBe(String(COUNTS.carm + COUNTS.sono))
    expect(got['1|진료 · 치료현황|SONO']).toBe(String(COUNTS.carm))
    expect(got['2|치료별 매출|관절조영|금액(원)']).toBe('0')
  })
})

describe('AC-11407.1 uisCells — 엑셀이 없어 비운 칸(missing)', () => {
  it('AC-11407.1: 기간별처방통계가 없으면 고른 건수 · 매출 칸과 재진, 물리치료내원을 안 골랐으면 재진은 값', () => {
    const named = allPicked({ etcNames: { etc1: '가', etc2: '나', etc3: '다', etc4: '라' } })
    const got = all(without('rx'), named)
    expect(keysOf(got, 'missing')).toHaveLength(1 + 1 + 10 + 4 + 10)
    expect(got['1|환자현황|재진']).toBe('missing')
    const none = all(without('rx'), nonePicked())
    expect(none['1|환자현황|재진']).toBe('88')
    expect(none['1|진료 · 치료현황|씨암']).toBe('unpicked')
    expect(keysOf(none, 'missing')).toEqual([])
  })

  it('AC-11407.1: 일일수입통계가 없으면 재진 · 산정안함 · 외래 수입 여섯', () => {
    expect(keysOf(all(without('income')), 'missing')).toEqual([
      '1|환자현황|재진',
      '1|환자현황|진찰료 산정안함',
      ...['외래 총매출', '청구액(-)', '비급여', '진료수납액', '카드수납액(-)', '현금수납액(-)'].map((r) => `1|외래 수입|${r}`),
    ])
  })

  it('AC-11407.1: 내원 위쪽 표만 없으면 아래쪽 표 값, 둘 다 없으면 신환 · 산정안함 · 합계 · 연령별 20칸', () => {
    const upper = all(dayOf({ visits: null, visitPatients: { rows: 98, fresh: 6 } }))
    expect([upper['1|환자현황|신환'], upper['1|환자현황|합계'], upper['1|환자현황|진찰료 산정안함']]).toEqual(['6', '98', '1'])
    const both = all(without('visits', 'visitPatients'))
    expect(keysOf(both, 'missing')).toHaveLength(3 + 20)
    expect(both['1|환자현황|합계']).toBe('missing')
  })

  it('AC-11407.1: 아래쪽 내원 표만 없으면 연령별 20칸, 예약 아래쪽 표가 없으면 실예약환자수만, 예약 위쪽 표는 없어도 그대로', () => {
    const lower = all(without('visitPatients'))
    expect(keysOf(lower, 'missing')).toHaveLength(20)
    expect(lower['1|환자현황|합계']).toBe('97')
    expect(keysOf(all(without('rsvPatients')), 'missing')).toEqual(['2|예약|실예약환자수|총갯수'])
    expect(all(without('rsv'))).toEqual(all(dayOf()))
  })
})

describe('AC-11407.1 uisCells — 엑셀은 있는데 못 읽은 칸도 missing(못 읽음)', () => {
  it('AC-11407.1: 값이 null인 칸. 위쪽 표가 있으면 아래쪽 표로 바꾸지 않는다', () => {
    const got = all(dayOf({ income: { insurer: null }, visits: { fresh: null } }))
    expect(keysOf(got, 'missing')).toEqual(['1|환자현황|신환', '1|외래 수입|청구액(-)'])
  })

  it('AC-11407.1: 음수는 ERP 칸에 넣지 않는다(수입 · 건수 합 · 매출 합 · 재진 · 산정안함)', () => {
    const got = all(dayOf({ income: { total: -5_000, card: -400 } }))
    expect(keysOf(got, 'missing')).toEqual(['1|외래 수입|외래 총매출', '1|외래 수입|카드수납액(-)'])
    const rows = [{ code: 'CARM1', name: null, qty: -2, amount: 0 }, { code: 'CARM9', name: null, qty: 0, amount: -500 }]
    const rx = all(dayOf({ rx: { rows } }))
    expect([rx['1|진료 · 치료현황|씨암'], rx['2|치료별 매출|씨암|금액(원)'], rx['1|진료 · 치료현황|SONO']]).toEqual(['missing', 'missing', '0'])
    const less = all(dayOf({ income: { again: 30 }, visits: { people: 20 } }))
    expect([less['1|환자현황|재진'], less['1|환자현황|진찰료 산정안함'], less['1|환자현황|물리치료내원']]).toEqual(['missing', 'missing', '31'])
  })

  it('AC-11407.3: 총투여량 합에 소수가 있는 묶음의 건수는 비우고(물리치료내원이면 재진도), 합이 정수면 값', () => {
    const rows = [
      { code: 'CARM1', name: null, qty: 0.1, amount: 0 },
      { code: 'X2', name: null, qty: 0.2, amount: 0 },
      { code: 'X3', name: null, qty: 0.7, amount: 0 },
      { code: 'PTVISIT1', name: null, qty: 0.5, amount: 0 },
    ]
    const day = dayOf({ rx: { rows } })
    const half = all(day)
    expect([half['1|진료 · 치료현황|씨암'], half['1|환자현황|물리치료내원'], half['1|환자현황|재진']]).toEqual(['missing', 'missing', 'missing'])
    const whole = all(day, { ...nonePicked(), counts: { carm: ['CARM1', 'X2', 'X3'] } })
    expect(whole['1|진료 · 치료현황|씨암']).toBe('1')
  })

  it('AC-11407.1: 처방통계에서 못 찾은 칸 — 코드면 모두, 총투여량이면 건수만, 총액이면 매출만', () => {
    const care = '1|진료 · 치료현황|씨암'
    const sale = '2|치료별 매출|씨암|금액(원)'
    const got = (column: string) => {
      const cells = all(dayOf({ rx: { columns: [column] } }))
      return [cells[care], cells['1|환자현황|물리치료내원'], cells[sale]]
    }
    expect(got('코드')).toEqual(['missing', 'missing', 'missing'])
    expect(got('총투여량')).toEqual(['missing', 'missing', '360000'])
    expect(got('총액')).toEqual(['12', '31', 'missing'])
  })

  it('AC-11407.1: 환자별 표에서 못 찾은 칸은 0이 아니라 못 읽음 — 주민등록번호면 연령별, 차트번호면 사람 수도', () => {
    const noRrn = all(dayOf({ visits: null, visitPatients: { columns: ['주민등록번호'], noAge: 97 } }))
    expect(keysOf(noRrn, 'missing')).toHaveLength(20)
    expect(noRrn['1|환자현황|합계']).toBe('97')
    const noNew = all(dayOf({ visits: null, visitPatients: { columns: ['신규환자'], fresh: 0 } }))
    expect(keysOf(noNew, 'missing')).toHaveLength(21)
    const noChart = all(dayOf({ visits: null, visitPatients: { columns: ['차트번호'], rows: 0, fresh: 0 }, rsvPatients: { columns: ['차트번호'], rows: 0, people: 0 } }))
    expect(keysOf(noChart, 'missing')).toHaveLength(3 + 20 + 1)
  })
})

describe('AC-11407.2 uisPeople — 그날 내원 합계(진료 0건 판단)', () => {
  it('AC-11407.2: 위쪽 표 인원수, 없으면 아래쪽 표 줄 수, 모르면 null', () => {
    expect(uisPeople(dayOf())).toBe(97)
    expect(uisPeople(dayOf({ visits: null, visitPatients: { rows: 0 } }))).toBe(0)
    expect(uisPeople(dayOf({ visits: { people: null } }))).toBeNull()
    expect(uisPeople(dayOf({ visits: null, visitPatients: { rows: 0, columns: ['차트번호'] } }))).toBeNull()
    expect(uisPeople(without('visits', 'visitPatients'))).toBeNull()
  })
})

describe('AC-11407.3 uisWarnings — 확인할 것', () => {
  const warn = (over: Parameters<typeof dayOf>[0], s = allPicked()) => uisWarnings(dayOf(over), s)

  it('AC-11407.3: 다 맞고 다 읽은 날은 없음', () => {
    expect(warn({})).toEqual([])
    expect(warn({}, nonePicked())).toEqual([])
  })

  it('AC-11407.3: 합계가 서로 맞지 않으면 짝마다 한 줄(의사랑판 글 · 차례 그대로)', () => {
    expect(
      warn({
        income: { total: 100, covered: 60, noncovered: 30, received: 50, cash: 20, card: 20, first: 2, again: 33, heads: 36 },
        rx: { sum: 3_190_000 },
        visits: { people: 97, fresh: 7 },
        visitPatients: { rows: 95, fresh: 6 },
        rsv: { total: 45, visited: 38 },
        rsvPatients: { rows: 44, visited: 37 },
      }),
    ).toEqual([
      '총진료비(100원)가 급여총액 + 비급여(90원)와 달라요.',
      '진료수납액(50원)이 현금 + 카드(40원)와 달라요.',
      '인원계(36명)가 초진 + 재진(35명)과 달라요.',
      '기간별처방통계 코드 줄 총액 합(3,180,000원)이 합계 줄(3,190,000원)과 달라요.',
      '내원일별환자현황 아래쪽 표 환자 수(95명)가 인원수(97명)와 달라요. 연령별 표가 2명 모자랄 수 있어요.',
      '내원일별환자현황 아래쪽 표 신규(6명)가 위쪽 표 신규환자(7명)와 달라요.',
      '예약환자통계 아래쪽 표 예약(44건)이 위쪽 표 예약건수(45건)와 달라요.',
      '예약환자통계 아래쪽 표 방문(37건)이 위쪽 표 이행건수(38건)와 달라요.',
    ])
    expect(warn({ visitPatients: { rows: 99 } })).toEqual([
      '내원일별환자현황 아래쪽 표 환자 수(99명)가 인원수(97명)와 달라요. 연령별 표가 2명 많을 수 있어요.',
    ])
  })

  it('AC-11407.3: 한쪽이 null이거나 음수가 든 짝은 견주지 않는다', () => {
    expect(warn({ income: { covered: null, card: null, heads: null }, rx: { sum: null }, visits: { people: null, fresh: null }, rsv: { total: null, visited: null } }).filter((t) => t.includes('달라요'))).toEqual([])
    expect(warn({ income: { total: -5_000, received: -300 }, rx: { sum: -440 } }).filter((t) => t.includes('달라요'))).toEqual([])
    expect(warn({ rx: { columns: ['총액'], sum: 1 } }, nonePicked())).toEqual([])
  })

  it('AC-11407.3: 나이를 못 센 환자', () => {
    expect(warn({ visitPatients: { noAge: 2 } })).toEqual(['주민번호로 나이를 셀 수 없는 환자 2명은 연령별 표에 넣지 않았어요.'])
  })

  it('AC-11407.3: 소수 총투여량 · 0보다 작은 재진 · 산정안함은 까닭을 알린다', () => {
    const rows = [
      { code: 'SONO1', name: null, qty: 0.5, amount: 0 },
      { code: 'PTVISIT1', name: null, qty: 1.5, amount: 0 },
    ]
    expect(warn({ rx: { rows, sum: 0 } })).toEqual(['SONO 건수: 고른 코드의 총투여량에 소수가 있어요.', '물리치료내원 건수: 고른 코드의 총투여량에 소수가 있어요.'])
    expect(warn({ income: { first: 9, again: 30, heads: 39 }, visits: { people: 20 }, visitPatients: { rows: 20 } })).toEqual([
      '재진: 재진수에서 물리치료내원을 빼니 0보다 작아요.',
      '진찰료 산정안함: 환자 합계가 초진수 + 재진수보다 작아요.',
    ])
  })

  it('AC-11407.3: 못 찾은 칸은 그 보고서에 기댄 칸이 비었을 때만 알린다(맞춰 보기에만 쓰는 칸은 말하지 않음)', () => {
    expect(warn({ income: { insurer: null, columns: ['청구액'] }, rx: { columns: ['총투여량', '총액'] } })).toEqual([
      "일일수입통계에 '청구액' 칸이 없어요.",
      "기간별처방통계에 '총투여량' · '총액' 칸이 없어요.",
    ])
    expect(warn({ income: { heads: null, columns: ['인원계'] }, visits: { fresh: null, columns: ['신규환자'] } })).toEqual(["내원일별환자현황 위쪽 표에 '신규환자' 칸이 없어요."])
    expect(warn({ visitPatients: { columns: ['주민등록번호'], noAge: 97 } })).toEqual(["내원일별환자현황 아래쪽 표에 '주민등록번호' 칸이 없어요."])
  })

  it('AC-11407.3: 빠진 엑셀은 비운 칸과 함께 알린다(없어도 되는 위쪽 표 둘은 말하지 않음)', () => {
    expect(warn({ rsvPatients: null })).toEqual(['예약환자통계 아래쪽 표가 없어 실예약환자수를 비워 두었어요.'])
    expect(warn({ income: null })).toEqual(['일일수입통계가 없어 재진 · 진찰료 산정안함 · 외래 수입을 비워 두었어요.'])
    expect(warn({ rx: null })).toEqual(['기간별처방통계가 없어 재진 · 물리치료내원 · 치료현황 · 운영 지표 · 치료별 매출을 비워 두었어요.'])
    expect(warn({ visitPatients: null })).toEqual(['내원일별환자현황 아래쪽 표가 없어 연령별 표를 비워 두었어요.'])
    expect(warn({ visits: null, rsv: null })).toEqual([])
    expect(warn({ rx: null }, nonePicked())).toEqual([])
  })

  it('AC-11407.3: 빠진 엑셀 → 못 읽은 칸 → 맞지 않는 합계 차례', () => {
    expect(warn({ rsvPatients: null, income: { insurer: null, columns: ['청구액'], cash: 350_000 } })).toEqual([
      '예약환자통계 아래쪽 표가 없어 실예약환자수를 비워 두었어요.',
      "일일수입통계에 '청구액' 칸이 없어요.",
      '진료수납액(1,741,100원)이 현금 + 카드(1,738,600원)와 달라요.',
    ])
  })
})
