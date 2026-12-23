/**
 * 폰 입력 묶음 재료(specs/phone-memo design.md 4-2 · 4-3). 순수 함수만: 묶음 · 목록을 만드는 것은 jobs.ts다.
 * 폰이 본 내용(c)과 PC가 보낼 줄은 같은 해시로 견준다(lib/phoneMemo/crypto pairOf, 도우미 ItemHash와 같다).
 */
import { pairOf, type HashItem } from '@/lib/phoneMemo/crypto'
import type { InputSelection } from '@/types/precheck'

/** 폰에서 본 뒤 PC에서 바뀐 사람의 결과 까닭(design.md 10절) */
export const PHONE_CHANGED = '폰에서 본 뒤 PC에서 바뀌어 넣지 않았어요'

/** 그날 하루 고르기: 지금 [비트에 입력]의 날짜 고르기와 같다 */
export const daySelection = (day: string): InputSelection => ({ mode: 'date', from: day, to: day, typed: '', chip: '', kind: 'day', day, rangeFrom: day, rangeTo: day })

type SendItem = { visitKey: string; memo?: string; replaces?: string; appends?: string; notes?: readonly { code: string; text: string; ifEmpty?: true }[]; dx?: readonly string[]; extraOnly?: true }

/** 폰 묶음에는 바꾸기 · 붙이기를 싣지 않는다(AC-19109.3): 비트에 다른 메모가 있으면 도우미가 건너뛴다 */
export function plainItem<T extends SendItem>(item: T): T {
  const copy = { ...item }
  delete copy.replaces
  delete copy.appends
  return copy
}

/** 해시에 드는 것 */
export const hashItem = (item: SendItem): HashItem => ({ visitKey: item.visitKey, only: item.extraOnly === true, memo: item.extraOnly ? '' : (item.memo ?? ''), notes: item.notes ?? [], dx: item.dx ?? [] })

/** "id:c" */
export const pairOfItem = (item: SendItem) => pairOf(hashItem(item))
