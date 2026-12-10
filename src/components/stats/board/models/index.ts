import type { BoardCtx, BoardItem, CardModel } from '@/types/statsBoard'
import type { BoardData, ModelMap } from '../collect'
import { MODELS as ops } from './ops'
import { MODELS as patients } from './patients'
import { MODELS as people } from './people'
import { MODELS as retention } from './retention'
import { MODELS as revenue } from './revenue'
import { MODELS as rx } from './rx'
import { MODELS as summary } from './summary'
import { uisCover } from './uisCaps'

// 카드 모델 묶음(spec stats-board design.md §1). 탭 모델 일곱(models/<탭>.ts — 제 탭 항목만)을 합친다.
// 통계 탭 · 보고 미리 보기 · 받는 HTML이 모두 cardModel로 카드 모델을 얻는다. 이 묶음 파일은 TASK-1만 고친다
// (예외: specs/uis-merge TASK-12가 합친 의사랑 자료 덮개 한 자리를 더함 — design.md §5-2)

export const MODELS: ModelMap = { ...summary, ...revenue, ...patients, ...retention, ...rx, ...people, ...ops }

/** 모델이 아직 없는 항목(Phase 2 뒤 0개여야 한다 — TASK-21이 시험) */
export const NOT_READY: CardModel = { kind: 'empty', note: { title: '', text: '준비 중' } }

/**
 * 항목 하나의 카드 모델. 합친 의사랑 자료(notes.uisCaps)가 있고 덮개 표(models/uisCaps.ts)가 이 카드를 덮으면 그 글이 먼저다(거르기보다도).
 * 거르기가 켜졌는데 그 거르기로 나눌 수 없는 항목(처방별 ○ 아님 · 원장님별 ○ 아님)은 모델을 부르지 않고
 * 흐리게(dim) 한다 — 둘 다 걸리면 처방 쪽. 거르기가 꺼져 있으면 dim을 내지 않는다. 모델이 없으면 준비 중
 */
export function cardModel(item: BoardItem, data: BoardData, ctx: BoardCtx): CardModel {
  const caps = data.notes?.uisCaps ?? null
  if (caps !== null) {
    const note = uisCover(item.id, caps)
    if (note !== null) return { kind: 'empty', note }
  }
  if (ctx.rx.kind !== 'all' && !item.rx) return { kind: 'dim', why: 'rx' }
  if (ctx.doc !== null && !item.doc) return { kind: 'dim', why: 'doc' }
  const model = MODELS[item.id]
  return model === undefined ? NOT_READY : model(data, ctx)
}
