import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import type { CodeRow, PaidRow, PersonRow, RxlogRow, UisMergedSnapshot, UisOwner } from '@/types/uisMerge'
import { settleMergeBatch } from '../merge/batch'
import { emptyUisStore } from '../merge/store'
import { derivePatientDays, peopleOf, toStatsRows } from '../merge/toStatsRows'
import { paidMoney, uisRevenueRow } from '../money'
import { bookSheets, type Row } from '../testBooks'
import { isHapbon, readHapbon, type HapbonFile } from './read'
import { writeHapbon } from './write'

// 의사랑 합본 다시 읽기(specs/uis-merge design.md §7, TASK-9). 손으로 만든 창 메모리 snapshot → 합본 → 읽기 → 같은 번 정리 → 빈 창 메모리.
// 덮개 넷(원본 한 달 날 없는 덩어리 · 합본에서 온 하루 덩어리 · 날 칸 있는 덩어리 · 덩어리 밖 12월 처방 기록)을 섞어 왕복해도 StatsRowsData가 같은지 본다

const LOOSE = (drop: number): UisOwner => ({ source: 'loose', drop, made: null })
const HAPBON = (drop: number, made: string): UisOwner => ({ source: 'hapbon', drop, made })
const NOV = { from: '2026-11-01', to: '2026-11-30' }
const MADE = '2026-12-01 09:30'
const TODAY = '2026-12-10'

function rx(chart: string, day: string, code: string, more: Partial<RxlogRow> = {}): RxlogRow {
  return { chart, day, code, name: null, doctor: null, first: null, room: null, patient: null, ...more }
}
function pay(chart: string, day: string, total: number, more: Partial<PaidRow> = {}): PaidRow {
  return { chart, day, insurance: null, total, covered: null, insurer: null, copay: null, noncovered: null, paid: null, cash: null, card: null, cashReceipt: null, ...more }
}
function person(chart: string, more: Partial<PersonRow> = {}): PersonRow {
  return { chart, day: null, birth: null, sex: null, area: null, insurance: null, room: null, isNew: false, ...more }
}
function byDay<T extends { day: string }>(rows: readonly T[], empty: readonly string[] = []): Record<string, T[]> {
  const days: Record<string, T[]> = Object.fromEntries(empty.map((d) => [d, [] as T[]]))
  for (const row of rows) (days[row.day] ??= []).push(row)
  return days
}

const CODES: CodeRow[] = [
  { code: 'IN03', claimCode: 'KK010', name: '관절강내주사', type: '주사', price: 15_000, payKind: '급' },
  { code: 'PT01', claimCode: null, name: '물리치료 표층열', type: null, price: null, payKind: null },
  { code: 'XX9', claimCode: 'ZZ999', name: '', type: '기타', price: 0, payKind: '비급' },
]

const TOP = uisRevenueRow(
  '2026-11-02',
  { total: 117_900, covered: 30_000, insurer: 21_000, copay: 9_000, noncovered: 70_000, paid: 96_900, cash: 66_900, card: 30_000 },
  3,
)
const SPLIT_UNKNOWN = uisRevenueRow('2026-11-03', { total: 50_000, covered: 20_000, insurer: 15_000, copay: 9_000, noncovered: 0, paid: 50_000, cash: 20_000, card: 30_000 }, 4)
const UNKNOWN = uisRevenueRow('2026-11-06', { total: 10_000, covered: null, insurer: null, copay: null, noncovered: null, paid: 9_000, cash: 5_000, card: 5_000 }, 2)

/** 여러 주인 · 여러 모양을 섞은 창 메모리 */
function richSnapshot(): UisMergedSnapshot {
  return {
    days: {
      rxlog: byDay(
        [
          rx('880077', '2026-11-02', 'PT01', { name: '표층열', doctor: '원장 A', first: true, patient: '홍길동', room: '1진료실' }),
          rx('880077', '2026-11-02', 'IN03', { doctor: '원장 A', first: true, patient: '홍길동' }),
          rx('000881', '2026-11-02', 'MT30', { name: '도수치료 30분', doctor: '원장 B', first: false, patient: '김가짜' }),
          rx('880077', '2026-11-03', 'PT01', { first: false, patient: '홍길동' }), // 진료의 없음 → 환자 목록 진료실
          rx('000881', '2026-11-03', 'MT30', { name: '도수 30', doctor: '원장 B', first: true, patient: '김가짜' }), // 90일초진 · 이름 둘
          rx('880079', '2026-11-03', 'ES1', { doctor: '원장 B', patient: '이가명' }),
          rx('880079', '2026-11-03', 'ZZ1', { doctor: '원장 A', patient: '이가명' }), // 진료의 둘 → 글자 차례 첫째
          rx('880079', '2026-11-11', 'ES1', { doctor: '원장 B' }),
          rx('880077', '2026-12-05', 'PT01', { patient: '홍길동' }), // 환자 목록 덩어리 밖 날: 보험 · 진료실은 날 없는 줄에서
        ],
        ['2026-12-01'],
      ),
      paid: byDay(
        [
          pay('880077', '2026-11-02', 30_000, { insurance: '건강보험', covered: 30_000, insurer: 21_000, copay: 9_000, noncovered: 0, paid: 9_000, cash: 9_000, card: 0 }),
          pay('000881', '2026-11-02', 82_900, { insurance: '건강보험', noncovered: 70_000, paid: 82_900, cash: 52_900, card: 30_000, cashReceipt: 5_000 }),
          pay('880078', '2026-11-02', 5_000, { insurance: '의료급여', cash: 5_000 }), // 수납만 온 내원
          pay('880077', '2026-11-03', 10_000, { cash: 10_000 }), // 보험구분 없음 → 환자 목록
          pay('880077', '2026-11-03', 2_000, { card: 2_000, cashReceipt: 0 }), // 한 환자 하루 두 줄
          pay('880078', '2026-11-04', 7_000), // 진료의 · 보험 모두 환자 목록
        ],
        ['2026-11-05'],
      ),
      daysum: { '2026-11-02': [{ day: '2026-11-02', patients: 3, newPatients: 2 }], '2026-11-04': [] },
      paysum: { '2026-11-02': [TOP], '2026-11-03': [SPLIT_UNKNOWN], '2026-11-06': [UNKNOWN] },
    },
    dayppl: [
      {
        span: NOV,
        owner: LOOSE(0),
        rows: [
          person('880077', { birth: '1990-01-01', sex: 'M', area: '서울특별시 강남구 역삼동', insurance: '건강보험', room: '원장 A', isNew: true }),
          person('000881', { birth: '1985-05-05', sex: 'F', insurance: '건강보험', room: '원장 B' }),
          person('880078', { area: '부산광역시 해운대구 우동', insurance: '자동차보험', room: '원장 A', isNew: true }),
          person('880079', { birth: '2001-03-04', sex: 'F', insurance: '산재', room: '원장 B', isNew: true }),
          person('880090', { birth: '1970-07-07', sex: 'M', isNew: true }), // 이 달 내원 없음
        ],
      },
      {
        span: { from: '2026-11-03', to: '2026-11-03' },
        owner: HAPBON(1, '2026-11-20 10:00'),
        rows: [
          person('880079', { day: '2026-11-03', area: '서울특별시 서초구 서초동', insurance: '건강보험', room: '2진료실' }),
          person('880095', { day: '2026-11-03', birth: '1999-09-09', sex: 'M', isNew: true }), // 환자 목록에만 있는 내원
        ],
      },
      {
        span: { from: '2026-11-10', to: '2026-11-12' },
        owner: LOOSE(2),
        rows: [
          person('880079', { day: '2026-11-11', insurance: '의료급여', room: '원장 B' }),
          person('880096', { day: '2026-11-12', area: '경기도 성남시 분당구 정자동', isNew: true }),
        ],
      },
    ],
    rxqty: [
      {
        ...NOV,
        owner: LOOSE(0),
        payload: {
          v: 1,
          rows: [
            { code: 'ES1', name: '체외충격파', qty: 2, amount: 100_000 },
            { code: 'PT01', name: '물리치료 표층열', qty: 2.5, amount: 7_500 },
          ],
          total: 107_500,
        },
      },
      { from: '2026-11-02', to: '2026-11-02', owner: HAPBON(1, '2026-11-20 10:00'), payload: { v: 1, rows: [{ code: 'ES1', name: '체외충격파', qty: 1, amount: 50_000 }], total: null } },
      { from: '2026-11-09', to: '2026-11-15', owner: LOOSE(2), payload: { v: 1, rows: [], total: null } },
    ],
    codes: CODES,
  }
}

// ── 도움 ─────────────────────────────────────────────────

function hapbonOf(snapshot: UisMergedSnapshot, made = MADE): Uint8Array {
  return new Uint8Array(writeHapbon(snapshot, { made, today: TODAY }).bytes)
}

function readOk(bytes: Uint8Array, today = TODAY): Extract<HapbonFile, { status: 'read' }>['read'] {
  const file = readHapbon(bytes, today)
  if (file.status !== 'read') throw new Error(`${file.code} ${file.row ?? ''}`)
  return file.read
}

/** 쓰기 → 읽기 → 같은 번 정리 → 빈 창 메모리 */
function roundTrip(snapshot: UisMergedSnapshot): UisMergedSnapshot {
  const read = readOk(hapbonOf(snapshot))
  return emptyUisStore().add(settleMergeBatch([{ status: 'read', read }]).drop).snapshot()
}

/** 장 이름 → 줄(빈 줄 포함) */
function sheetsOf(bytes: Uint8Array): Map<string, Row[]> {
  const book = XLSX.read(bytes, { type: 'array' })
  return new Map(
    book.SheetNames.map((name) => [name, XLSX.utils.sheet_to_json<Row>(book.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true })]),
  )
}

/** 합본의 장을 고쳐 다시 xlsx로(장 차례 그대로) */
function edited(bytes: Uint8Array, change: (sheets: Map<string, Row[]>) => void): Uint8Array {
  const sheets = sheetsOf(bytes)
  change(sheets)
  return bookSheets([...sheets])
}

const refused = (file: HapbonFile) => (file.status === 'refused' ? { code: file.code, row: file.row } : file.status)

/** (차트, 날)마다 수납 칸 합(현금영수증 포함) */
function paidSums(snapshot: UisMergedSnapshot): Record<string, unknown> {
  const groups = new Map<string, PaidRow[]>()
  for (const rows of Object.values(snapshot.days.paid)) for (const row of rows) groups.set(`${row.chart}|${row.day}`, [...(groups.get(`${row.chart}|${row.day}`) ?? []), row])
  return Object.fromEntries(
    [...groups].map(([key, rows]) => {
      const receipts = rows.map((row) => row.cashReceipt).filter((n): n is number => n !== null)
      return [key, { ...paidMoney(rows), cashReceipt: receipts.length === 0 ? null : receipts.reduce((a, b) => a + b, 0) }]
    }),
  )
}

// ── 시험 ────────────────────────────────────────────────

describe('의사랑 합본 알아보기 · 읽기', () => {
  it('AC-11114.1: 합본 정보 장이 있는 xlsx만 합본이다(CSV · 다른 엑셀 · 깨진 바이트는 아님)', () => {
    expect(isHapbon(hapbonOf(richSnapshot()))).toBe(true)
    expect(isHapbon(bookSheets([['처방', [['사용자코드', '청구코드', '명칭'], ['PT01', 'MM010', '표층열']]]]))).toBe(false)
    expect(isHapbon(new TextEncoder().encode('차트번호,내원일\n880077,2026-11-02\n'))).toBe(false)
    expect(isHapbon(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]))).toBe(false)
    const otherMark = edited(hapbonOf(richSnapshot()), (sheets) => {
      ;(sheets.get('합본 정보') as Row[])[0] = ['다른 합본']
    })
    expect(isHapbon(otherMark)).toBe(true)
  })

  it('AC-11114.1: 만든 때 · 합친 범위 · 종류별 덮은 날은 합본 정보에서 읽는다', () => {
    const read = readOk(hapbonOf(richSnapshot()))
    expect(read.kind).toBe('hapbon')
    expect(read.made).toBe(MADE)
    expect(read.covered).toEqual({ from: '2026-11-01', to: '2026-12-05' })
    expect(read.parts.covered).toEqual({
      rxlog: [
        { from: '2026-11-02', to: '2026-11-03' },
        { from: '2026-11-11', to: '2026-11-11' },
        { from: '2026-12-01', to: '2026-12-01' },
        { from: '2026-12-05', to: '2026-12-05' },
      ],
      paid: [{ from: '2026-11-02', to: '2026-11-05' }],
      daysum: [
        { from: '2026-11-02', to: '2026-11-02' },
        { from: '2026-11-04', to: '2026-11-04' },
      ],
      paysum: [
        { from: '2026-11-02', to: '2026-11-03' },
        { from: '2026-11-06', to: '2026-11-06' },
      ],
    })
    expect(read.parts.dayppl.map((chunk) => chunk.span)).toEqual([NOV, { from: '2026-11-03', to: '2026-11-03' }, { from: '2026-11-10', to: '2026-11-12' }])
    expect(read.parts.rxqty.map(({ from, to }) => ({ from, to }))).toEqual([NOV, { from: '2026-11-02', to: '2026-11-02' }, { from: '2026-11-09', to: '2026-11-15' }])
    expect(read.parts.codes).toEqual(CODES)
  })

  it('AC-11114.1: 첫 장은 허용 칸(처방코드 · 처방명칭 · 차트번호 · 처방일자 · 주치의 · 초재진구분)만 읽고 성명 · 주소 · 빈 칸들은 읽지 않는다', () => {
    const junk = ['수상한이름', '900101-1234567', '010-9999-8888', 'junk@example.com', '12345', '제주특별자치도 제주시 연동 1-1']
    const bytes = edited(hapbonOf(richSnapshot()), (sheets) => {
      const rows = sheets.get('환자별 소모 통계') as Row[]
      for (let i = 4; i < rows.length; i++) {
        const row = [...rows[i]]
        row[4] = junk[0] // 성명
        row[12] = junk[1] // 주민번호
        row[13] = junk[2] // 전화번호
        row[17] = junk[3] // 이메일
        row[18] = junk[4] // 우편번호
        row[19] = junk[5] // 주소
        row[22] = 'M17.0' // 주상병
        rows[i] = row
      }
    })
    const read = readOk(bytes)
    const text = JSON.stringify(read)
    for (const bad of [...junk, 'M17.0', '홍길동', '김가짜']) expect(text.includes(bad), bad).toBe(false)
    expect(read.parts.rxlog.every((row) => row.patient === null && row.room === null)).toBe(true)
    expect(read.parts.rxlog.find((row) => row.chart === '880077' && row.day === '2026-11-02' && row.code === 'PT01')).toEqual(
      rx('880077', '2026-11-02', 'PT01', { name: '물리치료 표층열', doctor: '원장 A', first: true }),
    )
    expect(read.parts.rxlog.find((row) => row.chart === '000881' && row.day === '2026-11-03')).toMatchObject({ first: true, name: '도수 30' })
    expect(read.parts.rxlog.find((row) => row.chart === '880077' && row.day === '2026-11-03')).toMatchObject({ first: false, doctor: '원장 A' })
  })
})

describe('의사랑 합본 받지 않음', () => {
  const good = hapbonOf(richSnapshot())

  it('AC-11114.2: 판이 1이 아니면 E-UIS-HAP-VERSION(장 · 칸이 달라도 판을 먼저 본다)', () => {
    const v2 = edited(good, (sheets) => {
      ;(sheets.get('합본 정보') as Row[])[1] = ['판', 2]
      sheets.delete('환자')
    })
    expect(readHapbon(v2, TODAY)).toEqual({ status: 'refused', code: 'E-UIS-HAP-VERSION', kind: 'hapbon', span: null })
    const text = edited(good, (sheets) => {
      ;(sheets.get('합본 정보') as Row[])[1] = ['판', '1.1']
    })
    expect(refused(readHapbon(text, TODAY))).toEqual({ code: 'E-UIS-HAP-VERSION', row: undefined })
  })

  it('AC-11114.2: 장이 빠지면 E-UIS-HAP-SHEET', () => {
    for (const name of ['환자별 소모 통계', '내원', '환자', '처방 목록', '날 합계', '처방량']) {
      const missing = edited(good, (sheets) => {
        sheets.delete(name)
      })
      expect(refused(readHapbon(missing, TODAY)), name).toEqual({ code: 'E-UIS-HAP-SHEET', row: undefined })
    }
  })

  it('AC-11114.2: 머리 칸 이름 · 차례가 다르거나 합본 정보 A1이 다르면 E-UIS-HAP-SHEET', () => {
    const renamed = edited(good, (sheets) => {
      const rows = sheets.get('내원') as Row[]
      rows[0] = rows[0].map((cell) => (cell === '보험구분' ? '보험' : cell))
    })
    const swapped = edited(good, (sheets) => {
      const rows = sheets.get('처방량') as Row[]
      const [a, b, ...rest] = rows[0]
      rows[0] = [b, a, ...rest]
    })
    const bitHead = edited(good, (sheets) => {
      const rows = sheets.get('환자별 소모 통계') as Row[]
      rows[3] = rows[3].map((cell) => (cell === '성명' ? '수진자명' : cell))
    })
    const extra = edited(good, (sheets) => {
      const rows = sheets.get('환자') as Row[]
      rows[0] = [...rows[0], '전화번호']
    })
    const mark = edited(good, (sheets) => {
      ;(sheets.get('합본 정보') as Row[])[0] = ['의사랑 합본 사본']
    })
    for (const bytes of [renamed, swapped, bitHead, extra, mark]) expect(refused(readHapbon(bytes, TODAY))).toEqual({ code: 'E-UIS-HAP-SHEET', row: undefined })
  })

  it('AC-11114.2: 칸 값을 못 읽는 줄은 E-UIS-ROW(그 장 빈 줄을 뺀 줄 번호)', () => {
    const badDay = edited(good, (sheets) => {
      const rows = sheets.get('환자별 소모 통계') as Row[]
      rows[4] = rows[4].map((cell, c) => (c === 11 ? '내원 날' : cell))
    })
    expect(refused(readHapbon(badDay, TODAY))).toEqual({ code: 'E-UIS-ROW', row: 4 }) // 제목 · 기간 · 머리 다음
    const badMoney = edited(good, (sheets) => {
      const rows = sheets.get('내원') as Row[]
      rows[2] = rows[2].map((cell, c) => (c === 6 ? '많음' : cell))
    })
    expect(refused(readHapbon(badMoney, TODAY))).toEqual({ code: 'E-UIS-ROW', row: 3 })
    const noChart = edited(good, (sheets) => {
      const rows = sheets.get('환자별 소모 통계') as Row[]
      rows[5] = rows[5].map((cell, c) => (c === 3 ? null : cell))
    })
    expect(refused(readHapbon(noChart, TODAY))).toEqual({ code: 'E-UIS-ROW', row: 5 })
    const badSex = edited(good, (sheets) => {
      const rows = sheets.get('환자') as Row[]
      rows[1] = rows[1].map((cell, c) => (c === 2 ? '남' : cell))
    })
    expect(refused(readHapbon(badSex, TODAY))).toEqual({ code: 'E-UIS-ROW', row: 2 })
    const badUnit = edited(good, (sheets) => {
      const rows = sheets.get('합본 정보') as Row[]
      rows[6] = ['처방 기록', '2026-11-31', '2026-11-03']
    })
    expect(refused(readHapbon(badUnit, TODAY))).toEqual({ code: 'E-UIS-ROW', row: 6 }) // 빈 줄(5줄)을 뺀 차례
    const badMade = edited(good, (sheets) => {
      ;(sheets.get('합본 정보') as Row[])[3] = ['만든 때', '어제']
    })
    expect(refused(readHapbon(badMade, TODAY))).toEqual({ code: 'E-UIS-ROW', row: 4 })
  })

  it('AC-11114.2: 오늘 뒤 날을 덮은 합본은 E-UIS-FUTURE(그 범위)', () => {
    expect(readHapbon(good, '2026-12-04')).toEqual({ status: 'refused', code: 'E-UIS-FUTURE', kind: 'hapbon', span: { from: '2026-11-01', to: '2026-12-05' } })
  })
})

describe('의사랑 합본 왕복', () => {
  const snapshot = richSnapshot()
  const back = roundTrip(snapshot)

  it('AC-11114.3: 합본 하나만 다시 넣은 창의 StatsRowsData가 합본을 만든 창과 같다', () => {
    const before = toStatsRows(snapshot)
    expect(before).not.toBeNull()
    expect(toStatsRows(back)).toEqual(before)
  })

  it('AC-11114.3: (차트, 날) 값(보험 · 진료의 · 신환 · 90일초진 · first)과 사람 값 · newMark가 같다', () => {
    expect(derivePatientDays(back)).toEqual(derivePatientDays(snapshot))
    const [was, now] = [peopleOf(snapshot), peopleOf(back)]
    const none = { birth: null, sex: null, area: null }
    for (const { chart } of derivePatientDays(snapshot)) expect(now.persons.get(chart) ?? none, chart).toEqual(was.persons.get(chart) ?? none)
    expect([...now.newMark].sort()).toEqual([...was.newMark].sort())
    expect([...now.first].sort()).toEqual([...was.first].sort())
  })

  it('AC-11114.3: 덮은 날 · 날 합계 · 매출 합계 · 수납 합 · 처방량 · 처방 목록이 같다', () => {
    for (const kind of ['rxlog', 'paid', 'daysum', 'paysum'] as const) {
      expect(Object.keys(back.days[kind]).sort(), kind).toEqual(Object.keys(snapshot.days[kind]).sort())
    }
    expect(back.days.daysum).toEqual(snapshot.days.daysum)
    expect(back.days.paysum).toEqual(snapshot.days.paysum)
    expect(paidSums(back)).toEqual(paidSums(snapshot))
    expect(back.dayppl.map((chunk) => chunk.span)).toEqual(snapshot.dayppl.map((chunk) => chunk.span))
    const rx = (s: UisMergedSnapshot) => s.rxqty.map(({ from, to, payload }) => ({ from, to, payload }))
    expect(rx(back)).toEqual(rx(snapshot))
    expect(back.codes).toEqual(snapshot.codes)
  })

  it('AC-11114.3: 합본만 넣은 창에서 다시 받은 합본도 같은 StatsRowsData이고, 그 첫 장 성명 칸은 비어 있다', () => {
    const twice = roundTrip(back)
    expect(toStatsRows(twice)).toEqual(toStatsRows(snapshot))
    const rows = sheetsOf(hapbonOf(back)).get('환자별 소모 통계') as Row[]
    expect(rows.length).toBeGreaterThan(5)
    for (const row of rows.slice(4)) expect(row[4] ?? null).toBeNull()
  })
})
