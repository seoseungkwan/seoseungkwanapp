import type { DateRange } from '@/types/dates'
import type { RevenueCodeTotal, RevenueDayCodeRow, RevenueDayRow, SavedRevenueDay } from '@/types/revenue'
import type { RxGroup } from '@/types/rxGroups'
import { madeYears } from '../fixture'

// 처방 보기 시험 · 화면 사진 자료(specs/stats-deep-rx). 모두 지어낸 처방 · 이름 · 숫자다

type Made = { code: string; name: string; /** 내원 100건당 건수 */ per: number; price: number; from?: string; to?: string; /** 이 날부터 값 */ raise?: { day: string; price: number }; /** 이 날부터 100건당 건수 */ turn?: { day: string; per: number } }

const MADE: readonly Made[] = [
  { code: 'AA157', name: '재진 진찰료', per: 88, price: 12_120, raise: { day: '2026-01-01', price: 12_610 } },
  { code: 'AA154', name: '초진 진찰료', per: 9, price: 16_970, raise: { day: '2026-01-01', price: 17_610 } },
  { code: 'MT030', name: '도수치료 30분', per: 14, price: 70_000, turn: { day: '2026-08-03', per: 9 } },
  { code: 'MT060', name: '도수치료 60분', per: 3, price: 130_000, turn: { day: '2026-08-03', per: 5 } },
  { code: 'ESWT1', name: '체외충격파', per: 11, price: 60_000, raise: { day: '2026-10-01', price: 66_000 } },
  { code: 'CARM1', name: 'C-arm 주사', per: 7, price: 84_300 },
  { code: 'SONO1', name: '초음파 검사', per: 6, price: 55_000 },
  { code: 'LA222', name: '관절강 주사', per: 13, price: 9_870 },
  { code: 'MM010', name: '표층열 치료', per: 52, price: 1_040 },
  { code: 'MM015', name: '심층열 치료', per: 47, price: 1_390 },
  { code: 'MM070', name: '간섭파 치료', per: 44, price: 4_210 },
  { code: 'MM051', name: '견인 치료', per: 8, price: 8_210 },
  { code: 'G4101', name: '무릎 사진', per: 5, price: 9_640 },
  { code: 'G2101', name: '어깨 사진', per: 4, price: 8_820 },
  { code: 'CRYO', name: '냉동치료', per: 6, price: 20_000 },
  { code: 'HA500', name: '영양 주사', per: 2, price: 50_000 },
  { code: 'TAPE1', name: '테이핑', per: 4, price: 10_000 },
  { code: 'FREE0', name: '안내지', per: 3, price: 0 },
  { code: 'NEWA1', name: '새 주사 가', per: 3, price: 90_000, from: '2026-09-07' },
  { code: 'NEWB2', name: '새 검사 나', per: 1, price: 30_000, from: '2026-11-02' },
  { code: 'OLDC3', name: '옛 치료 다', per: 4, price: 25_000, to: '2026-07-20' },
  { code: '_REST', name: '', per: 1, price: 7_330 },
]

export const RX_NAMES: ReadonlyMap<string, string> = new Map(MADE.filter(({ name }) => name !== '').map(({ code, name }) => [code, name]))
export const RX_GROUPS: readonly RxGroup[] = [
  { id: 'g2', name: '충격파', codes: ['eswt1'], sortOrder: 1 },
  { id: 'g1', name: '도수치료', codes: ['MT030', 'mt060'], sortOrder: 0 },
  // 도수 60분은 앞 묶음에 이미 있다 → 여기서는 세지 않는다
  { id: 'g3', name: '주사', codes: ['CARM1', 'LA222', 'MT060', 'NEWA1'], sortOrder: 2 },
]

/** 날마다 처방 줄. 건수는 내원 수를 따라 정해지고(나머지는 다음 날로 넘김) 월요일에는 견인 치료 코드를 소문자로 적는다 */
export function madeDayCodes(rows: readonly RevenueDayRow[]): RevenueDayCodeRow[] {
  const left = new Map<string, number>()
  return rows.flatMap(({ date, visits }) => {
    if (!visits) return []
    const list = MADE.flatMap(({ code, per, price, from, to, raise, turn }): RevenueDayCodeRow[] => {
      if ((from !== undefined && date < from) || (to !== undefined && date > to)) return []
      const want = (left.get(code) ?? 0) + visits * (turn !== undefined && date >= turn.day ? turn.per : per)
      const count = Math.floor(want / 100)
      left.set(code, want % 100)
      const won = raise !== undefined && date >= raise.day ? raise.price : price
      const monday = new Date(`${date}T00:00:00Z`).getUTCDay() === 1
      return count === 0 ? [] : [[date, code === 'MM051' && monday ? 'mm051' : code, count, count * won + (code === 'LA222' ? count % 7 : 0), count]]
    })
    return list.sort((a, b) => (a[1] < b[1] ? -1 : 1))
  })
}

/** sales_code_totals가 하는 합(코드 차례) */
export function madeTotals(codes: readonly RevenueDayCodeRow[], { from, to }: DateRange): RevenueCodeTotal[] {
  const totals = new Map<string, RevenueCodeTotal>()
  for (const [day, code, count, amount] of codes) {
    if (day < from || day > to) continue
    const was = totals.get(code) ?? { code, count: 0, amount: 0, missing: false }
    totals.set(code, { code, count: was.count + count, amount: was.amount + (amount ?? 0), missing: was.missing || amount === null })
  }
  return [...totals.values()].sort((a, b) => (a.code < b.code ? -1 : 1))
}

export const madeSaved = (rows: readonly RevenueDayRow[] = madeYears(), blank: readonly string[] = []): SavedRevenueDay[] =>
  rows.map((row) => ({ ...row, dayCodes: !blank.includes(row.date), dayQty: true }))
