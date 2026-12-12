import { compareYmd } from '@/lib/analytics/dates'
import { addQty } from '@/lib/parsers/uisarang/erp/rxCode'
import type { ErpUisRead, UisDay } from '@/types/erp'

// 의사랑 엑셀에서 읽은 하루 합계들 → 날마다 묶음 · [엑셀 더 넣기] · 설정 화면 코드 목록(specs/erp-tab design.md 5절). 순수 함수, 합계 숫자만 다룬다

const keyOf = (read: ErpUisRead) => `${read.kind}|${read.date}`

/** 읽은 것 → 엑셀이 있는 날(날짜 차례). 같은 날 같은 종류가 둘이면 뒤엣것 */
export function uisDays(reads: readonly ErpUisRead[]): UisDay[] {
  const days = new Map<string, UisDay>()
  for (const read of reads) {
    const day = days.get(read.date) ?? { date: read.date, reads: {} }
    days.set(read.date, { date: read.date, reads: { ...day.reads, [read.kind]: read } })
  }
  return [...days.values()].sort((a, b) => compareYmd(a.date, b.date))
}

/** [엑셀 더 넣기]: 같은 날 같은 종류는 새것으로 바꾸고 나머지는 남긴다 */
export function mergeReads(old: readonly ErpUisRead[], next: readonly ErpUisRead[]): ErpUisRead[] {
  const fresh = new Set(next.map(keyOf))
  return [...old.filter((read) => !fresh.has(keyOf(read))), ...next]
}

export type UisCodeRow = { code: string; name: string | null; qty: number; amount: number }

/** 설정 화면 코드 목록 줄 수 한도 */
export const UIS_CODES_LIMIT = 2_000

/** 넣은 기간별처방통계의 코드마다 이름(처음 나온 것) · 총투여량 합 · 총액 합. 총액 큰 차례(같으면 코드 글자 차례) */
export function uisCodes(reads: readonly ErpUisRead[]): UisCodeRow[] {
  const byCode = new Map<string, UisCodeRow>()
  for (const read of reads) {
    if (read.kind !== 'rx') continue
    for (const { code, name, qty, amount } of read.rows) {
      const before = byCode.get(code)
      byCode.set(code, before === undefined ? { code, name, qty, amount } : { code, name: before.name ?? name, qty: addQty(before.qty, qty), amount: before.amount + amount })
    }
  }
  return [...byCode.values()].sort((a, b) => b.amount - a.amount || (a.code < b.code ? -1 : 1)).slice(0, UIS_CODES_LIMIT)
}
