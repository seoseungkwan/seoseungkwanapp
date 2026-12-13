import type { ClaimMonth, RxByDay, RxLine, Visit } from '@/types/precheck'
import type { SamClaim, SamFile } from '@/types/sam'

// 읽은 청구 파일들 → 점검 엔진(rules/engine.ts)이 받는 자료(REQ-13001) [환자 자료 구역].
// 명세서 하나가 진료 하나다. 차트번호가 없어 사람마다 나온 차례 번호를 쓰고, 이름 · 주민번호는 싣지 않는다.
// 같이 올린 앞선 달 명세서가 간격 · 횟수 규칙의 지난 기록이 된다(rxByDay)

const sameClaim = (claim: SamClaim) =>
  [claim.kind, claim.who, claim.date, ...claim.items.map((item) => `${item.code}:${item.qty}:${item.amt}`).sort()].join('|')

export type SamMonth = { month: ClaimMonth; claims: SamClaim[]; repeated: number }

/** nameOf: 처방 코드 → 이름(모르면 빈 글). claims[i]가 month.visits[i]의 명세서다 */
export function toClaimMonth(files: readonly SamFile[], nameOf: (code: string) => string = () => ''): SamMonth {
  const seen = new Set<string>()
  const claims: SamClaim[] = []
  let repeated = 0
  for (const claim of files.flatMap((file) => file.claims)) {
    const id = sameClaim(claim)
    if (seen.has(id)) repeated++
    else {
      seen.add(id)
      claims.push(claim)
    }
  }
  // 사람 번호는 날짜 차례가 아니라 파일에 나온 차례로 준다
  const people = new Map<string, string>()
  for (const claim of claims) if (!people.has(claim.who)) people.set(claim.who, String(people.size + 1))
  claims.sort((a, b) => a.date.localeCompare(b.date) || Number(people.get(a.who)) - Number(people.get(b.who)))

  const rxByDay: RxByDay = new Map()
  const rxDayOrder: RxLine[][] = []
  const codes = new Set<string>()
  const visits = claims.map((claim, index): Visit => {
    const chart = people.get(claim.who)!
    const rx = claim.items.map((item): RxLine => {
      codes.add(item.code)
      return { code: item.code, name: nameOf(item.code), qty: item.qty, benefit: !item.full, pay: item.full ? '전액 본인부담' : '급여' }
    })
    let days = rxByDay.get(chart)
    if (!days) rxByDay.set(chart, (days = new Map()))
    const day = days.get(claim.date)
    if (day) day.push(...rx)
    else {
      const list = [...rx]
      days.set(claim.date, list)
      rxDayOrder.push(list)
    }
    return {
      key: String(index),
      chart,
      date: claim.date,
      month: claim.date.slice(0, 7),
      name: '',
      lines: claim.memos,
      hints: claim.memos.map(() => null),
      rx,
      dx: claim.dx.map((dx) => ({ c: dx.code, n: '', m: dx.pos === '주' ? true : dx.pos === '배제' ? ('x' as const) : false, s: '', d: '', t: '' })),
      memosInBit: [],
    }
  })
  const period = { from: claims[0]?.date ?? '', to: claims.at(-1)?.date ?? '' }
  const month: ClaimMonth = {
    period,
    visits,
    history: new Map(),
    historyRange: period,
    rxByDay,
    rxDayOrder,
    dxTrend: { ...period, visits: 0, codes: new Map(), suggestions: [] },
    // 목록을 주면 엔진이 한 의원의 기본 사전 대신 이 목록만 본다(run.ts cm). 코드가 곧 보험코드다
    catalog: { codes: [...codes].map((code) => ({ code, name: nameOf(code), kind: /^\d{9}$/.test(code) ? 'drug' : 'procedure', active: true, standardCode: code })), la: [] },
    hasDx: claims.some((claim) => claim.dx.length > 0),
  }
  return { month, claims, repeated }
}
