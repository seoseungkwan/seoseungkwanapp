import type { BoardItem } from '@/types/statsBoard'
import type { BoardData } from './collect'
import { fillPeerHow } from './models/summary'
import { uisHow } from './registry'

// 카드 [?] 글이 목록 글(item.how)과 다를 때(통계 탭 · 보고 · 받는 HTML이 함께 쓴다): 92는 견준 병원 수, 의사랑 병원은 의사랑 셈 방법(specs/uis-helper AC-18119.6)

/** 바꿀 것이 없으면 undefined(목록 글 그대로) */
export function howOf(item: BoardItem, data: BoardData): string | undefined {
  return item.id === 'c92' ? fillPeerHow(item.how, data) : uisHow(item, data.notes.uisCaps)?.whole
}
