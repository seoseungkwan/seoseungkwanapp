'use client'

import { useState, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import type { RevisitRxGroup, RevisitTagDraft, RevisitTagRule } from '@/types/revisit'
import { tagCountsOf } from './push/model'
import { PushView } from './push/PushView'
import { useRevisitSync } from './useRevisitSync'

// 설정 탭 '리비짓' 칸 안의 '리비짓 넣기'(spec revisit-sync REQ-9702~9707, design.md 3-8, TASK-15).
// 머리(작은 제목 · 설명) + 안 메뉴(넣기 · 꼬리표 N). 넣기 = PushView, 꼬리표 = tags 자리(TASK-14 화면을 TASK-16이 넣는다).
// 고른 쪽은 이 화면에만 남는다(새로 들어오면 넣기, AC-9702.3). 꼬리표 편집기가 닫히거나(onEditorClose) 넣기로 돌아오면 미리 세기를 닫는다
// (통로를 놓음 — 쥔 채 두면 저녁 저절로 넣기 · 다른 탭의 도우미 부르기가 바쁨이 된다)

/** 꼬리표 화면이 받는 것(design.md 3-8 RevisitTags props) */
export type RevisitTagsContext = {
  rules: RevisitTagRule[]
  groups: RevisitRxGroup[]
  /** 꼬리표 id별 붙은 분 수(마지막 끝난 넣기). 아직 없으면 null */
  counts: Record<string, number> | null
  readOnly: boolean
  /** 꼬리표를 저장 · 지운 뒤 — 계획을 다시 읽는다 */
  onSaved: () => void
  /** 편집기 '지금 이 조건에 맞는 분 n명'. 못 세면 null */
  countFor: (rule: RevisitTagDraft) => Promise<number | null>
  /** 편집기가 닫혔다 — 미리 세기 통로를 닫는다(다음 편집기는 countFor가 새로 연다) */
  onEditorClose: () => void
}

export type RevisitSyncProps = { tags?: ReactNode | ((ctx: RevisitTagsContext) => ReactNode) }

type View = 'push' | 'tags'

export function RevisitSync({ tags }: RevisitSyncProps) {
  const sync = useRevisitSync()
  const [view, setView] = useState<View>('push')
  const count = sync.plan?.tags.length ?? 0

  const pick = (next: View) => {
    if (next === 'push') sync.closePreview()
    setView(next)
  }
  const menu = (value: View, label: string) => (
    <button type="button" aria-pressed={view === value} className={`${ds.segment.button} ${view === value ? ds.segment.on : ds.segment.off}`} onClick={() => pick(value)}>
      {label}
    </button>
  )

  let body: ReactNode
  if (sync.load === 'loading') {
    body = <div data-testid="revisit-loading" aria-busy="true" className="h-9" />
  } else if (sync.load === 'failed') {
    body = (
      <div className="grid justify-items-start gap-2">
        <ErrorCard code="E-REVISIT-READ" />
        <button type="button" className={ds.button.secondarySmall} onClick={() => void sync.reload()}>
          다시 불러오기
        </button>
      </div>
    )
  } else if (view === 'push') {
    body = <PushView sync={sync} />
  } else if (typeof tags === 'function') {
    body = tags({
      rules: sync.plan?.tags ?? [],
      groups: sync.groups,
      counts: tagCountsOf(sync.runs),
      readOnly: sync.readOnly,
      onSaved: () => void sync.reload(),
      countFor: sync.countFor,
      onEditorClose: sync.closePreview,
    })
  } else {
    body = tags ?? null
  }

  return (
    <div className="grid min-w-0 gap-3.5 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 className="text-body font-semibold text-ink">리비짓 넣기</h3>
          <p className="text-small text-muted">비트 PC 도우미가 그날 온 분을 이 병원 리비짓 환자 목록에 넣고, 조건에 맞는 분께 꼬리표를 붙여요.</p>
        </div>
        <div role="group" aria-label="리비짓 넣기 안 메뉴" className={ds.segment.group}>
          {menu('push', '넣기')}
          {menu('tags', `꼬리표 ${count}`)}
        </div>
      </div>
      {body}
    </div>
  )
}
