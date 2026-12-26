import { useMemo, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { BoardCtx, BoardItem, BoardPeriod, GroupPicks, ItemId } from '@/types/statsBoard'
import { dayText, PREVIEW_CTX, previewSections, rangeText } from './templates'

// 보고 탭 오른쪽 미리 보기(spec stats-board AC-10021.3, 시안 docs/mockups/stats-board/index.html previewHTML · pcard).
// 머리 = {병원 이름} / {틀 이름}(바뀌었으면 · 바뀜) / {범위}(집계 중) · 비교 {비교 범위} · {M/D (요일)} 만듦 · {n}개 항목.
// 고른 카드만 통계 탭 차례로, 고른 것이 있는 묶음만 '{탭} · {묶음}' 제목, 작은·중간 카드 둘씩 · 큰 카드 한 줄(templates.ts previewSections).
// 카드 그리기는 부모가 준다(renderCard(item, ctx, 'preview') — 보고 기간 자료로 그린 BoardCard). 카드마다 오른쪽 위 [×] 보고에서 빼기.
// 저장소 · 네트워크 import 없음. 인쇄(TASK-10 print.ts · globals.css)가 찾는 표시: 뿌리 data-board-preview(이것만 인쇄) · 카드마다 data-board-card(쪽 사이에서
// 안 잘림) · 묶음 제목 data-board-group-title(쪽 끝에 혼자 남지 않음). [×]는 단추라 인쇄에서 빠진다. 두 칸 줄은 화면 폭 접두사 없이 grid-cols-2
// (인쇄 폭 약 700px에서도 둘). 시안 클래스 이름(paper · paper-h · pgrp · pgrp-h · pempty)도 붙여 둔다.
// 원장님 체크 칸(REQ-10044 AC-10044.6 · AC-10044.9, 시안 docs/mockups/board-doctor-check?s=report): 통계 화면이 준 뺀 목록(skip)을 카드 ctx에 싣고
// (빈 목록이면 PREVIEW_CTX 그대로), 꼬리표(skipTag)는 머리 아래 줄 바로 뒤에 둔다(시안 .dctag — 체크 줄 꼬리표와 같은 모양). 인쇄도 이 미리 보기 그대로다.
// 원장님 탭 묶음 고르기(REQ-10053 AC-10053.14, design.md §33): 통계 화면이 준 고른 묶음(picks)도 skip과 같은 길로 카드 ctx에 싣는다(칸이 없으면 싣지 않음)

export type PreviewCard = (item: BoardItem, ctx: BoardCtx, mode: 'preview') => ReactNode

export type PreviewProps = {
  clinicName: string
  templateName: string
  changed: boolean // 틀과 고른 것이 다름
  period: BoardPeriod // 보고 기간(이번 달 · 지난달 · 직접)
  items: readonly ItemId[] // 고른 항목
  renderCard: PreviewCard
  onRemove: (id: ItemId) => void
  /** 원장님 체크 칸에서 뺀 원장님 이름(없음 = 빈 목록) */
  skip?: readonly string[]
  /** 꼬리표 '{뺀 이름들} 빼고 보기'(없으면 null) */
  skipTag?: string | null
  /** 원장님 탭 묶음 고르기에서 고른 묶음(카드 id → 이름, 없음 = 빈 객체) */
  picks?: GroupPicks
}

// 꼬리표(시안 .dctag): 머리 아래 줄 글 바로 뒤 옅은 파랑 알약(DoctorCheckRow 꼬리표와 같은 모양)
const TAG = 'ml-3 inline-flex h-6 items-center whitespace-nowrap rounded-full bg-accent-soft px-3 align-middle text-caption font-semibold text-accent-strong'
const NO_SKIP: readonly string[] = []
const NO_PICKS: GroupPicks = {}
const REMOVE = `absolute top-4 right-3 inline-grid h-7 w-7 cursor-pointer place-items-center rounded-st-sm text-st-muted hover:bg-st-canvas hover:text-st-ink ${ds.focusRing}`

/** 머리 아래 줄: 범위 · 비교 · 만든 날 · 항목 수 */
function metaLine(period: BoardPeriod, count: number): string {
  const parts = [`${rangeText(period.range)}${period.partial ? ' (아직 세는 중)' : ''}`]
  if (period.prev !== null) parts.push(`비교 ${rangeText(period.prev)}`)
  parts.push(`${dayText(period.today)} 만듦`, `${count}개 항목`)
  return parts.join(' · ')
}

export function Preview({ clinicName, templateName, changed, period, items, renderCard, onRemove, skip = NO_SKIP, skipTag = null, picks = NO_PICKS }: PreviewProps) {
  const sections = previewSections(items)
  const ctx = useMemo<BoardCtx>(() => {
    const picked = Object.keys(picks).length > 0
    if (skip.length === 0 && !picked) return PREVIEW_CTX
    return { ...PREVIEW_CTX, ...(skip.length === 0 ? {} : { skip }), ...(picked ? { picks } : {}) }
  }, [skip, picks])
  const count = sections.reduce((sum, section) => sum + section.rows.flat().length, 0)
  return (
    <section aria-label="보고 미리 보기" data-board-preview="" className="paper min-w-0 rounded-st bg-st-canvas p-5">
      <header className="paper-h rounded-st bg-surface px-5 py-4 shadow-st-card">
        <p className="text-small font-semibold text-st-muted">{clinicName}</p>
        <h2 className="mt-0.5 text-title font-semibold text-st-ink">
          {templateName}
          {changed && <em className="ml-2 text-small font-semibold not-italic text-warning">· 바뀜</em>}
        </h2>
        <p className="mt-1 text-small text-st-ink-2">
          {metaLine(period, count)}
          {skipTag === null ? null : <span className={TAG}>{skipTag}</span>}
        </p>
      </header>
      {sections.length === 0 ? (
        <div className="pempty mt-4 rounded-st border border-dashed border-st-line-2 px-6 py-12 text-center text-body text-st-muted">왼쪽에서 보고에 넣을 항목을 골라 주세요</div>
      ) : (
        sections.map((section) => (
          <section key={section.group.id} className="pgrp mt-5">
            <h3 data-board-group-title="" className="pgrp-h mb-3 text-body font-semibold text-st-ink">
              <span className="font-medium text-st-muted">{section.tabName} ·</span> {section.group.name}
            </h3>
            <div className="grid gap-4">
              {section.rows.map((row) => (
                <div key={row[0]!.id} data-cols={row.length} className={row.length === 2 ? 'grid grid-cols-2 gap-4 not-print:max-lg:grid-cols-1' : 'grid grid-cols-1 gap-4'}>
                  {row.map((item) => (
                    <div key={item.id} data-board-card="" className="relative min-w-0">
                      {renderCard(item, ctx, 'preview')}
                      <button type="button" className={REMOVE} title="보고에서 빼기" aria-label="보고에서 빼기" onClick={() => onRemove(item.id)}>
                        <Icon name="x" size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </section>
        ))
      )}
    </section>
  )
}
