import type { DxPickRow, DxTrend } from '@/types/precheck'

// 넣을 상병 추천(specs/claim-dx-suggest REQ-16101) [환자 자료 구역, 순수 계산].
// 상병이 없어 걸린 경고마다 '무엇을 넣으면 되나'를 보인다: 있어야 할 상병에 드는 우리 의원 기록(12개월 상병 추세)을 많이 쓴 차례로, 그 뒤 기록에 없는 있어야 할 상병.
// 보여 주기만 한다. 상병을 넣는 것은 사람이다

export const MAX_RECORD = 5
export const MAX_PICKS = 8

const clean = (code: string) => code.toUpperCase().replace(/[.\s*†]/g, '')

/**
 * rx = 걸린 줄의 비트 처방 코드, need = 있어야 할 상병 앞자리, trend = 우리 의원 기록(없으면 null), nameOf = 표의 상병 이름(모르면 빈 글),
 * hasMore = 더 긴 세부 코드가 있나(약 상병표 이름표).
 * 기록은 처방들의 주 · 부 수를 합치고 배제 수는 세지 않는다(AC-16101.2)
 */
export function suggestDx(rx: readonly string[], need: readonly string[], trend: DxTrend | null, nameOf: (code: string) => string, hasMore: (code: string) => boolean = () => false): DxPickRow[] {
  const prefixes = [...new Set(need.map(clean).filter(Boolean))]
  const used = new Map<string, { n: number; name: string }>()
  for (const code of new Set(rx.map((item) => item.toUpperCase()))) {
    for (const item of trend?.codes.get(code)?.d ?? []) {
      const dx = clean(item.c)
      if (!prefixes.some((prefix) => dx.startsWith(prefix))) continue
      const known = used.get(dx) ?? { n: 0, name: '' }
      known.n += item.m + item.s
      if (!known.name && item.nm) known.name = item.nm
      used.set(dx, known)
    }
  }
  const record = [...used]
    .filter(([, value]) => value.n > 0)
    .sort(([a, x], [b, y]) => y.n - x.n || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, MAX_RECORD)
    .map(([code, value]): DxPickRow => ({ code, name: value.name || nameOf(code), n: value.n }))
  const rest = prefixes.filter((prefix) => !record.some((row) => row.code.startsWith(prefix))).map((code): DxPickRow => ({ code, name: nameOf(code), n: 0 }))
  // 세부 코드가 있는 코드는 그렇게 알린다(AC-16101.3)
  return [...record, ...rest].slice(0, MAX_PICKS).map((row) => (hasMore(row.code) ? { ...row, more: true as const } : row))
}
