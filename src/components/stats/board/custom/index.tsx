import type { ReactNode } from 'react'
import type { BoardCtx, ItemId, TableModel } from '@/types/statsBoard'
import { CUSTOM as ops } from './ops'
import { CUSTOM as patients } from './patients'
import { CUSTOM as people } from './people'
import { CUSTOM as retention } from './retention'
import { CUSTOM as revenue } from './revenue'
import { CUSTOM as rx } from './rx'
import { CUSTOM as summary } from './summary'

// 특수 부품 묶음(spec stats-board design.md §1 Viz 'custom'): 카드 모델이 { kind: 'custom', key, data, fallback }를 내면
// 카드 틀(TASK-6)이 CUSTOM[key]를 그리고, 없거나 받는 HTML이면 fallback 표를 그린다.
// 열쇠는 탭끼리 겹치지 않게 항목 id로 시작한다(예 'c85' · 'c43:pick'). 이 묶음 파일은 TASK-1만 고친다 — 부품은 custom/<탭>.tsx에

/** 부품이 받는 것. readOnly = 관리자 보는 중 · 보고 미리 보기처럼 쓰기 단추를 그리지 않을 때 */
export type CustomProps = {
  data: unknown
  fallback: TableModel
  ctx: BoardCtx
  mode: 'stats' | 'preview' | 'report'
  readOnly: boolean
  /** 통계 탭 카드만: 부품 안 줄이 가리키는 카드로 간다(그 카드 탭 고르기 · 묶음 펴기 · 그 카드로, AC-10027.5). 없으면 누르는 것이 없다 */
  onJump?: (item: ItemId) => void
  /** 통계 탭 카드만: 카드 틀 알림(102 코드 넣기 알림, new-stay AC-10905.5). 없으면 알림이 없다 */
  onToast?: (text: string) => void
}
export type CustomPart = (props: CustomProps) => ReactNode
export type CustomMap = Readonly<Record<string, CustomPart>>

export const CUSTOM: CustomMap = { ...summary, ...revenue, ...patients, ...retention, ...rx, ...people, ...ops }
