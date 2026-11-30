import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import type { FollowupRow, LapsedRow, RecallRow, ReservationRow } from '@/types/patients'
import {
  buildListExcel,
  buildRevisitExcel,
  followupSheet,
  lapsedSheet,
  listExcelName,
  recallSheet,
  reservationSheet,
  revisitExcelName,
} from './excel'

// 환자 탭 엑셀 파일(spec patients-excel REQ-9602·REQ-9606). 이름·전화·차트번호·날짜는 모두 지어낸 값이다.
// 파일은 다시 읽어(XLSX.read) 칸 종류·서식을 본다: 글자 칸은 t 's' · 서식 '@', 숫자 칸만 t 'n'

const fuRow = (over: Partial<FollowupRow>): FollowupRow => ({
  key: 'f|1001|1042|2026-12-02',
  chart: '1042',
  name: '김하늘',
  phone: '010-0000-1101',
  lastVisit: '2026-11-17',
  next: '2026-12-02',
  nextLabel: '2주 뒤',
  plan: '예정',
  visitKind: '주사',
  site: '무릎',
  tx: '',
  evidence: '2주 뒤 주사 예정',
  contacted: true,
  ...over,
})
const rcRow = (over: Partial<RecallRow>): RecallRow => ({
  key: 'r|cartilage|412|2026-12-10',
  ruleId: 'cartilage',
  label: '연골주사',
  months: 6,
  chart: '412',
  name: '문지호',
  phone: '010-0000-3301',
  last: '2026-06-10',
  due: '2026-12-10',
  status: '9일 남음',
  evidence: '아라간 3회째',
  contacted: false,
  ...over,
})
const rsRow = (over: Partial<ReservationRow>): ReservationRow => ({ key: 's|0076|202612020900', time: '오전 9:00', name: '이도윤', phone: '010-0000-1103', sent: true, ...over })
const lpRow = (over: Partial<LapsedRow>): LapsedRow => ({
  key: 'l|2201|20260512',
  name: '한지우',
  phone: '010-0000-2201',
  last: '2026-05-12',
  daysAgo: 203,
  visits: 12,
  reserved: false,
  contacted: false,
  groups: ['무릎 주사', '물리치료'],
  rxNames: [],
  ...over,
})

function readBack(bytes: ArrayBuffer) {
  const book = XLSX.read(bytes, { type: 'array', cellNF: true, cellFormula: true })
  const sheet = (name: string) => book.Sheets[name]
  const rows = (name: string) => XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name], { header: 1, raw: true, defval: '' })
  return { book, sheet, rows }
}

describe('AC-9602.2 F/U 명단 파일', () => {
  it('AC-9602.2: 칸 · 연락함 ○ · 날짜 YYYY-MM-DD · 구분 주사/F/U · 번호 없으면 전화 빈칸', () => {
    const sheet = followupSheet([fuRow({}), fuRow({ key: 'f|1002|2213|2026-12-03', chart: '2213', name: '박서준', phone: '', next: '2026-12-03', visitKind: 'F/U', contacted: false, evidence: '1주 후 F/U' })])
    expect(sheet).toEqual([
      ['연락함', '이름', '차트번호', '전화', '마지막 진료', '다음 날짜', '구분', '근거 문구'],
      ['○', '김하늘', '1042', '010-0000-1101', '2026-11-17', '2026-12-02', '주사', '2주 뒤 주사 예정'],
      ['', '박서준', '2213', '', '2026-11-17', '2026-12-03', 'F/U', '1주 후 F/U'],
    ])
  })

  it('AC-9602.2: 시트 이름 F-U 명단 · 파일 이름 F-U명단_{시작}_{끝}.xlsx', () => {
    const { book } = readBack(buildListExcel('followup', followupSheet([fuRow({})])))
    expect(book.SheetNames).toEqual(['F-U 명단'])
    expect(listExcelName('followup', { from: '2026-12-02', to: '2026-12-31' })).toBe('F-U명단_2026-12-02_2026-12-31.xlsx')
  })
})

describe('AC-9602.3 예약 문자 명단 파일', () => {
  it('AC-9602.3: 칸 · 보냄 ○ · 예약 시각 표 글 그대로 · 차트번호는 줄 열쇠로 찾음 · 없으면 빈칸', () => {
    const charts: Record<string, string> = { 's|0076|202612020900': '0076' }
    const sheet = reservationSheet(
      [rsRow({}), rsRow({ key: 's||202612021430', time: '오후 2:30', name: '', phone: '', sent: false })],
      (key) => charts[key] ?? '',
    )
    expect(sheet).toEqual([
      ['보냄', '예약 시각', '이름', '차트번호', '전화'],
      ['○', '오전 9:00', '이도윤', '0076', '010-0000-1103'],
      ['', '오후 2:30', '', '', ''],
    ])
  })

  it('AC-9602.3: 시트 이름 예약 문자 명단 · 파일 이름 예약문자명단_{고른 날}.xlsx', () => {
    const { book } = readBack(buildListExcel('reservations', reservationSheet([rsRow({})], () => '0076')))
    expect(book.SheetNames).toEqual(['예약 문자 명단'])
    expect(listExcelName('reservations', '2026-12-02')).toBe('예약문자명단_2026-12-02.xlsx')
  })
})

describe('AC-9602.4 정기 주사 문자 명단 파일', () => {
  it('AC-9602.4: 칸 · 종류 표 글 그대로(연골주사 6개월마다) · 날짜 · 상태 표 글 그대로', () => {
    const sheet = recallSheet([rcRow({}), rcRow({ key: 'r|vitd|3305|2026-12-07', ruleId: 'vitd', label: '비타민D 주사', months: 3, chart: '3305', name: '배수아', phone: '', last: '2026-09-07', due: '2026-12-07', status: '6일 남음', evidence: '비타민D 근육주사', contacted: true })])
    expect(sheet).toEqual([
      ['연락함', '종류', '이름', '차트번호', '전화', '마지막 주사', '다음 예정일', '상태', '근거 문구'],
      ['', '연골주사 6개월마다', '문지호', '412', '010-0000-3301', '2026-06-10', '2026-12-10', '9일 남음', '아라간 3회째'],
      ['○', '비타민D 주사 3개월마다', '배수아', '3305', '', '2026-09-07', '2026-12-07', '6일 남음', '비타민D 근육주사'],
    ])
  })

  it('AC-9602.4: 시트 이름 정기 주사 문자 명단 · 파일 이름 정기주사명단_{시작}_{끝}.xlsx', () => {
    const { book } = readBack(buildListExcel('recall', recallSheet([rcRow({})])))
    expect(book.SheetNames).toEqual(['정기 주사 문자 명단'])
    expect(listExcelName('recall', { from: '2026-12-01', to: '2027-01-31' })).toBe('정기주사명단_2026-12-01_2027-01-31.xlsx')
  })
})

describe('AC-9602.5 장기 미방문 명단 파일', () => {
  it('AC-9602.5: 칸 · 안 오신 날·내원 횟수는 숫자 · 마지막 진료는 묶음 이름(없으면 처방 이름) · 비고 예약 있음', () => {
    const charts: Record<string, string> = { 'l|2201|20260512': '2201', 'l|0058|20260430': '0058' }
    const sheet = lapsedSheet(
      [lpRow({}), lpRow({ key: 'l|0058|20260430', name: '오세훈', phone: '', last: '2026-04-30', daysAgo: 215, visits: 3, reserved: true, contacted: true, groups: [], rxNames: ['충격파', '물리치료'] })],
      (key) => charts[key] ?? '',
    )
    expect(sheet).toEqual([
      ['연락함', '이름', '차트번호', '전화', '마지막 내원', '안 오신 날', '마지막 진료', '내원 횟수', '비고'],
      ['', '한지우', '2201', '010-0000-2201', '2026-05-12', 203, '무릎 주사 · 물리치료', 12, ''],
      ['○', '오세훈', '0058', '', '2026-04-30', 215, '충격파 · 물리치료', 3, '예약 있음'],
    ])
  })

  it('AC-9602.5: 시트 이름 장기 미방문 명단 · 파일 이름 장기미방문명단_{시작}_{끝}.xlsx', () => {
    const { book } = readBack(buildListExcel('lapsed', lapsedSheet([lpRow({})], () => '2201')))
    expect(book.SheetNames).toEqual(['장기 미방문 명단'])
    expect(listExcelName('lapsed', { from: '2025-12-02', to: '2026-06-01' })).toBe('장기미방문명단_2025-12-02_2026-06-01.xlsx')
  })
})

describe('AC-9602.6 글자 칸과 @ 서식 · 파일 이름에는 날짜만', () => {
  it('AC-9602.6: 앞자리 0이 남고 =·+로 시작하는 글도 수식이 아니다(다시 읽어 확인)', () => {
    const rows = [
      lpRow({ key: 'l|0076|20260512', name: '=HYPERLINK("x")', phone: '+82-10-0000-2201' }),
    ]
    const { sheet, rows: read } = readBack(buildListExcel('lapsed', lapsedSheet(rows, () => '0076')))
    const ws = sheet('장기 미방문 명단')
    expect(read('장기 미방문 명단')[1]).toEqual(['', '=HYPERLINK("x")', '0076', '+82-10-0000-2201', '2026-05-12', 203, '무릎 주사 · 물리치료', 12, ''])
    for (const ref of ['B2', 'C2', 'D2', 'E2', 'G2']) {
      expect(ws[ref].t, ref).toBe('s')
      expect(ws[ref].z, ref).toBe('@')
      expect(ws[ref].f, ref).toBeUndefined()
    }
    expect(ws.F2.t).toBe('n')
    expect(ws.H2.t).toBe('n')
    expect(ws.C2.v).toBe('0076')
  })

  it('AC-9602.6: 네 파일 모두 전화·차트번호 칸은 글자 칸 · @ 서식', () => {
    const cases = [
      { tool: 'followup' as const, sheet: followupSheet([fuRow({ chart: '0042', phone: '010-0000-1101' })]), name: 'F-U 명단', cells: ['C2', 'D2'] },
      { tool: 'recall' as const, sheet: recallSheet([rcRow({ chart: '0412' })]), name: '정기 주사 문자 명단', cells: ['D2', 'E2'] },
      { tool: 'reservations' as const, sheet: reservationSheet([rsRow({})], () => '0076'), name: '예약 문자 명단', cells: ['D2', 'E2'] },
      { tool: 'lapsed' as const, sheet: lapsedSheet([lpRow({})], () => '0058'), name: '장기 미방문 명단', cells: ['C2', 'D2'] },
    ]
    for (const c of cases) {
      const ws = readBack(buildListExcel(c.tool, c.sheet)).sheet(c.name)
      for (const ref of c.cells) {
        expect(ws[ref].t, `${c.name} ${ref}`).toBe('s')
        expect(ws[ref].z, `${c.name} ${ref}`).toBe('@')
        expect(String(ws[ref].v).startsWith('0'), `${c.name} ${ref}`).toBe(true)
      }
    }
  })

  it('AC-9602.6: 머리 줄과 줄 수가 그대로다', () => {
    const sheet = followupSheet([fuRow({}), fuRow({ name: '박서준' }), fuRow({ name: '이도윤' })])
    const { rows } = readBack(buildListExcel('followup', sheet))
    expect(rows('F-U 명단')).toEqual(sheet)
  })

  it('AC-9602.6: 파일 이름에 날짜가 아닌 글은 넣지 않는다', () => {
    expect(listExcelName('followup', { from: '김하늘', to: '2026-12-31' })).toBe('F-U명단_2026-12-31.xlsx')
    expect(listExcelName('reservations', '010-0000-1101')).toBe('예약문자명단.xlsx')
    expect(listExcelName('lapsed', { from: '', to: '' })).toBe('장기미방문명단.xlsx')
  })
})

const HEAD = ['진료상태', '이름', '전화번호', '주민등록번호', '차트번호', '예약일자', '예약시간', '진료항목', '담당자', '메모']

describe('AC-9606.1 리비짓 양식 파일', () => {
  it('AC-9606.1: 시트 Receptions 하나 · 첫 줄 10칸 차례 그대로 · 줄마다 10칸', () => {
    const bytes = buildRevisitExcel([
      ['예약 예정', '김하늘', '01000001101', '', '1042', '2026-12-02', '09:40', '주사', '김원장', '카톡'],
      ['예약 예정', '박서준', '01000001102', '900101-1******', '2213', '2026-12-03', '', '진료', '', ''],
    ])
    const { book, rows } = readBack(bytes)
    expect(book.SheetNames).toEqual(['Receptions'])
    expect(rows('Receptions')).toEqual([
      HEAD,
      ['예약 예정', '김하늘', '01000001101', '', '1042', '2026-12-02', '09:40', '주사', '김원장', '카톡'],
      ['예약 예정', '박서준', '01000001102', '900101-1******', '2213', '2026-12-03', '', '진료', '', ''],
    ])
  })

  it('AC-9606.1: 파일 이름 리비짓캘린더_FU_{오늘}.xlsx · 리비짓캘린더_정기주사_{오늘}.xlsx', () => {
    expect(revisitExcelName('followup', '2026-12-01')).toBe('리비짓캘린더_FU_2026-12-01.xlsx')
    expect(revisitExcelName('recall', '2026-12-01')).toBe('리비짓캘린더_정기주사_2026-12-01.xlsx')
    expect(revisitExcelName('recall', '김하늘')).toBe('리비짓캘린더_정기주사.xlsx')
  })

  it('AC-9606.1: 줄이 10칸 글이 아니면 만들지 않는다', () => {
    expect(() => buildRevisitExcel([['예약 예정', '김하늘']])).toThrow()
    expect(() => buildRevisitExcel([[1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as unknown as string[]])).toThrow()
  })
})

describe('AC-9606.2 리비짓 파일 칸: 앞뒤 빈칸 뺌 · 전화 줄표 뺌 · 모두 글자 칸 @ · 빈 값은 칸 없음', () => {
  const bytes = buildRevisitExcel([[' 예약 예정 ', ' 김하늘', '010-0000 1101', '', '0042', '2026-12-02', '', '=1+1', '', '+메모']])
  const { sheet } = readBack(bytes)
  const ws = sheet('Receptions')

  it('AC-9606.2: 값은 앞뒤 빈칸을 빼고 전화번호는 줄표·빈칸을 뺀 글', () => {
    expect(ws.A2.v).toBe('예약 예정')
    expect(ws.B2.v).toBe('김하늘')
    expect(ws.C2.v).toBe('01000001101')
  })

  it('AC-9606.2: 모든 값은 글자 칸 · 서식 @ · 앞자리 0 · 날짜는 글 · =로 시작해도 수식 아님', () => {
    for (const ref of ['A1', 'J1', 'A2', 'B2', 'C2', 'E2', 'F2', 'H2', 'J2']) {
      expect(ws[ref].t, ref).toBe('s')
      expect(ws[ref].z, ref).toBe('@')
      expect(ws[ref].f, ref).toBeUndefined()
    }
    expect(ws.C2.v).toBe('01000001101')
    expect(ws.E2.v).toBe('0042')
    expect(ws.F2.v).toBe('2026-12-02')
    expect(ws.H2.v).toBe('=1+1')
    expect(ws.J2.v).toBe('+메모')
  })

  it('AC-9606.2: 빈 값(빈칸만 있는 값 포함)은 칸을 두지 않는다 — 예약시간 빈칸 = 시간 미정', () => {
    expect(ws.D2).toBeUndefined()
    expect(ws.G2).toBeUndefined()
    expect(ws.I2).toBeUndefined()
    const blank = readBack(buildRevisitExcel([['예약 예정', '가', '01000000001', '   ', '1', '2026-12-02', ' ', '진료', '', '']])).sheet('Receptions')
    expect(blank.D2).toBeUndefined()
    expect(blank.G2).toBeUndefined()
    expect(blank['!ref']).toBe('A1:J2')
  })

  it('AC-9606.2: 예약시간은 14:30 글', () => {
    const timed = readBack(buildRevisitExcel([['예약 예정', '가', '01000000001', '', '1', '2026-12-02', '14:30', '진료', '', '']])).sheet('Receptions')
    expect(timed.G2).toMatchObject({ t: 's', v: '14:30', z: '@' })
  })
})
