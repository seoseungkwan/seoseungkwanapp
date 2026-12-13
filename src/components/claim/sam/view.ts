import { SAM_CODE, SAM_DX } from '@/lib/storage/samSettings'
import type { Grade } from '@/types/precheck'
import type { SamGroup, SamHit, SamKind, SamPair, SamResult } from '@/types/sam'
import { GRADES, topGrade } from '../rows/grade'

// SAM점검 화면의 셈(specs/sam-check REQ-13005). 화면 메모리에서만 거르고 센다

export type SamFilter = { kind: SamKind | null; name: string }
export const ALL: SamFilter = { kind: null, name: '' }

/** 고른 보험 · 이름만 남긴 묶음. 수 · 금액 · 등급 · 차례를 남은 명세서로 다시 정한다 */
export function shownGroups(result: SamResult, { kind, name }: SamFilter): SamGroup[] {
  const query = name.trim()
  const rank = (grade: Grade) => GRADES.indexOf(grade)
  return result.groups
    .flatMap((group) => {
      const hits = group.hits.filter((hit) => {
        const claim = result.claims[hit.claim]
        return (!kind || claim.kind === kind) && claim.name.includes(query)
      })
      const grade = GRADES.find((item) => hits.some((hit) => hit.grade === item))
      return grade ? [{ ...group, hits, grade, amt: hits.reduce((sum, hit) => sum + hit.amt, 0) }] : []
    })
    .sort((a, b) => rank(a.grade) - rank(b.grade) || b.amt - a.amt)
}

/** 위 숫자 넷. 명세서는 가장 높은 등급으로 한 번만, 한 처방 줄이 여러 까닭에 걸려도 금액은 한 번만 센다. 명세서 수는 이름으로 거르지 않는다(안 걸린 명세서의 이름은 화면에 없다) */
export function summaryOf(result: SamResult, filter: SamFilter) {
  const hits = shownGroups(result, filter).flatMap((group) => group.hits)
  const byClaim = new Map<string, SamHit[]>()
  for (const hit of hits) byClaim.set(hit.claim, [...(byClaim.get(hit.claim) ?? []), hit])
  const having = (grade: Grade) => [...byClaim.values()].filter((list) => topGrade(list) === grade).length
  const stuck = (claim: string, list: SamHit[]) => result.claims[claim].items.filter((item) => list.some((hit) => hit.codes.includes(item.code))).reduce((sum, item) => sum + item.amt, 0)
  return {
    claims: result.kinds.filter((item) => !filter.kind || item.kind === filter.kind).reduce((sum, item) => sum + item.claims, 0),
    check: having('확인필요'),
    note: having('알림'),
    amt: [...byClaim].reduce((sum, [claim, list]) => sum + stuck(claim, list), 0),
  }
}

/** 사람이 적은 글 → 짝. 점 · 빈칸 · 작은 글자는 고쳐 주고, 모양이 틀린 칸의 이름을 돌려준다 */
export function readPair(code: string, dx: string, mode: SamPair['mode']): SamPair | 'code' | 'dx' {
  const item = code.trim().toUpperCase()
  if (!SAM_CODE.test(item)) return 'code'
  const list = [...new Set(dx.toUpperCase().replaceAll('.', '').split(/[\s,·]+/).filter(Boolean))]
  return list.length && list.every((one) => SAM_DX.test(one)) ? { code: item, dx: list, mode } : 'dx'
}
