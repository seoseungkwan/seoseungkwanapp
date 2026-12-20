import { useState } from 'react'
import type { ListGroup, Show } from '../rows/MemoList'
import { watchDone, type DoneWatch } from './memoSplit'

/**
 * 완료가 "된" 줄(ui-mockb AC-17207.4)을 목록 밖(메모 칸)에서 가린다. 환자 줄 울타리(rows)는 class · data-* · CSS 변수만 그리므로 기억은 여기 둔다.
 * groups는 지금 화면에 보이는 목록 묶음이다(목록이 없으면 빈 배열). 보이는 줄의 (묶음 · 사람 · 완료) 모양이나 보기가 바뀐 그림에서만 앞 그림과 견주고,
 * 그 결과를 그 그림에서 바로 쓴다(React의 '앞 그림 정보 담기': 그리는 중에 상태를 바꾸면 그 그림을 곧바로 다시 그린다).
 * 효과(effect) 뒤에 견주면 보기를 바꾼 첫 그림에 앞 표시가 남아, 다시 그려진 완료 줄이 한 번 번쩍인다. 타이머 · 저장소 없음
 */
export function useJustDone(groups: readonly ListGroup[], show: Show): ReadonlySet<string> {
  const shape = JSON.stringify([show, groups.map((group) => [group.id, group.rows.map((row) => [row.key, row.done])])])
  const [seen, setSeen] = useState<{ shape: string; watch: DoneWatch }>(() => ({ shape, watch: watchDone(null, groups, show) }))
  if (seen.shape === shape) return seen.watch.fresh
  const watch = watchDone(seen.watch, groups, show)
  setSeen({ shape, watch })
  return watch.fresh
}
