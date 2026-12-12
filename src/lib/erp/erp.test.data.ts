import { GROUP_KEYS, type AgeBand, type ClosingDay, type EtcKey } from '@/types/closing'
import type { BitErpSettings, ErpList, ErpRow } from '@/types/erp'
import { emptyBitSettings } from './settings'

// 시험 전용 비트 하루 답과 설정(specs/erp-tab TASK-4). 숫자 · 코드 · 이름은 모두 지어낸 값이다(환자 정보 없음).
// 칸마다 다른 숫자가 나오게 만든 꼴은 옮겨 온 확장 시험(extension-erp __tests__/erpPage.ts)과 같다

export const D = '2026-11-09'
const BANDS: AgeBand[] = ['0', '10', '20', '30', '40', '50', '60', '70', '80', '90']

/** 묶음 i번째(GROUP_KEYS 차례): new 100+i · first90 200+i · return 300+i · patients 400+i · total (i+1)백만 + 1,234 */
export const G = {
  fresh: (i: number) => String(100 + i),
  first90: (i: number) => String(200 + i),
  again: (i: number) => String(300 + i),
  patients: (i: number) => String(400 + i),
  total: (i: number) => String((i + 1) * 1_000_000 + 1_234),
}

/** 경고가 하나도 없는 하루 */
export function sampleDay(date = D): ClosingDay {
  return {
    date,
    patients: { new: 7, first90: 10, return: 52, ptVisit: 11, noExamFee: 4, total: 84 },
    groups: GROUP_KEYS.map((key, i) => ({
      key,
      new: 100 + i,
      first90: 200 + i,
      return: 300 + i,
      patients: 400 + i,
      total: (i + 1) * 1_000_000 + 1_234,
      unpaidVisits: 0,
    })),
    ages: BANDS.map((band, k) => ({ band, new: 500 + k, first90: 600 + k, return: 700 + k })),
    money: {
      total: 11_668_530,
      insurer: 6_120_400,
      receivableIn: 35_000,
      unpaidNew: 12_000,
      noncovered: 2_410_300,
      discount: 8_000,
      disabledFund: 1_500,
      received: 5_571_630,
      card: 4_012_330,
      cash: 1_208_300,
      transfer: 351_000,
      refund: 0,
    },
    inpatientVisits: 0,
    reservations: {
      kinds: [
        { kind: '1', total: 11, visited: 12, changed: 13, canceled: 14 },
        { kind: '3', total: 51, visited: 52, changed: 53, canceled: 54 },
        { kind: '7', total: 61, visited: 62, changed: 63, canceled: 64 },
        { kind: '14', total: 21, visited: 22, changed: 23, canceled: 24 },
        { kind: '20', total: 31, visited: 32, changed: 33, canceled: 34 },
        { kind: '22', total: 41, visited: 42, changed: 43, canceled: 44 },
      ],
      patients: 77,
    },
    injection: { firstTime: 9, newPatients: 3, newLines: 4 },
    overlap: null,
    warnings: { moneyUnconfirmed: false, splitUnconfirmed: false, unpaidVisits: 0, unknownAge: 0, noHistory: false },
  }
}

/** 진료가 한 건도 없는 하루(숫자 칸이 모두 0) */
export function zeroDay(date: string): ClosingDay {
  const day = sampleDay(date)
  return {
    ...day,
    patients: { new: 0, first90: 0, return: 0, ptVisit: 0, noExamFee: 0, total: 0 },
    groups: day.groups.map((g) => ({ ...g, new: 0, first90: 0, return: 0, patients: 0, total: 0 })),
    ages: day.ages.map((a) => ({ ...a, new: 0, first90: 0, return: 0 })),
    money: Object.fromEntries(Object.keys(day.money).map((key) => [key, 0])) as ClosingDay['money'],
    reservations: { kinds: [], patients: 0 },
    injection: { firstTime: 0, newPatients: 0, newLines: 0 },
  }
}

export const ETC_NAMES: Record<EtcKey, string> = { etc1: '크라이오', etc2: '핫팩', etc3: '수액', etc4: '테이핑' }

/** 묶음 19개와 예약 6줄을 모두 고른 설정(9번 · 5번 메모는 그날 예약이 없음) */
export function bitAll(over: Partial<BitErpSettings> = {}): BitErpSettings {
  return {
    ...emptyBitSettings(),
    picks: Object.fromEntries(GROUP_KEYS.map((key) => [key, [`C-${key}`]])),
    etcNames: { ...ETC_NAMES },
    reservations: { injection: ['3'], followup: ['7'], manual: ['14', '20', '22'], eswt: ['1'], clinic: ['9'], etc: ['5'] },
    ...over,
  }
}

export const rowsOf = (list: ErpList): ErpRow[] => list.lines.filter((line): line is ErpRow => line.kind === 'row')

/** 짧은 묶음 이름 · 줄 이름(· 열)이 맞는 줄들 */
export const rowsNamed = (list: ErpList, section: string, name: string, col: string | null = null): ErpRow[] =>
  rowsOf(list).filter((row) => row.section === section && row.name === name && row.col === col)
