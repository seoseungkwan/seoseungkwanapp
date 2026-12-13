'use client'

import { useMemo } from 'react'
import type { Span } from '@/components/admin/compare/stats/period'
import { useCompareStats, type CompareReads, type CompareStats } from '@/components/admin/compare/stats/useCompareStats'
import type { Clinic } from '@/types/consulting'
import type { BoardTabId, ItemId } from '@/types/statsBoard'
import { useConsulting } from './provider'

// 다른 의원의 통계 카드 자료(spec consulting REQ-13209 AC-13209.5, design.md §16). 의원 비교의 읽기(useCompareStats)를 그대로 쓰되
// 기간 저장본만 consulting_board(원장님별 · 치료별 나눔까지 자르지 않은 한 줄)로 바꿔 끼운다 → 통계 탭과 같은 카드 모델 89개가 그려진다.
// 자르지 않은 줄은 여러 조각(board:summary · names …) 자리에 같은 것을 준다: 합치는 쪽이 null 아닌 탭을 모으므로 결과가 같다.
// 열두 달 흐름 조각은 지금 함수 그대로라 달마다 원장님 나눔은 없다 → 원장님 한 분을 고르면 MONTHLY_CARDS 셋은 숨긴다

/** 원장님 한 분으로는 그릴 수 없는 카드: 달마다 내원 · 올해 매출 합계 · 진찰과 약만 받은 비율의 앞 달 견주기 */
export const MONTHLY_CARDS: readonly ItemId[] = ['c88', 'c89', 'c46']

export function useClinicBoard(clinics: readonly Clinic[], tab: BoardTabId, span: Span): CompareStats {
  const { today, store, memory } = useConsulting()
  // 한 화면에 카드 묶음이 여럿이어도, 화면을 오가도 같은 읽기는 한 번만(실패한 읽기는 잊어 다시 부를 수 있다)
  const reads = useMemo((): CompareReads => {
    const once = <T,>(name: string, ask: () => Promise<T>): Promise<T> => {
      const known = memory.get(name) as Promise<T> | undefined
      if (known) return known
      const answer = ask()
      memory.set(name, answer)
      answer.catch(() => memory.delete(name))
      return answer
    }
    return {
      admin: ((kind, ids, from, to) => once(`admin|${kind}|${ids.join()}|${from}|${to}`, () => store.cards.admin(kind, ids, from, to))) as CompareReads['admin'],
      compare: ((kind, id, from, to) => once(`compare|${kind}|${id}|${from}|${to}`, () => store.cards.compare(kind, id, from, to))) as CompareReads['compare'],
      snapshot: (id, key, part) =>
        key !== 'months' && part.startsWith('board:') ? once(`board|${id}|${key}`, () => store.board(id, key)) : once(`part|${id}|${key}|${part}`, () => store.cards.snapshot(id, key, part)),
    }
  }, [store, memory])
  return useCompareStats({ hospitals: clinics, tab, span, today }, reads)
}
