'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { useReadOnly } from '@/components/shell/viewing'
import { rxCatalog, rxPeriodCounts } from '@/components/stats/rxPickView'
import { TreatmentGroupEditor } from '@/components/stats/sections/TreatmentGroupEditor'
import { groupLabel } from '@/components/stats/treatmentEdit'
import { groupCond, groupOut } from '@/components/stats/treatmentView'
import { isSavableLine, useRxCatalog } from '@/components/stats/useRxCatalog'
import type { StatsRxGroupsView } from '@/components/stats/useStatsRxGroups'
import type { RxLine, StatsInput } from '@/components/stats/view'
import { ds } from '@/components/ui/classes'
import type { StatsRxGroup } from '@/types/rxGroups'

// 진료·처방 탭 처방 묶음 카드(spec stats-board REQ-10045 · AC-10045.1~.5, design.md §29, 시안 docs/mockups/board-group-edit gxCardHTML ?s=rx|edit|saved|empty).
// 통계 화면이 진료·처방 탭 첫 묶음 앞(StatsBoard lead.rx)에 둔다(의사랑 의원은 두지 않음). 보는 화면: 제목 줄(제목 · [묶음 고치기]) → 저장 글 → 묶음 이름 줄
// (읽는 중 글 · 읽기 실패 오류 카드) → 작은 안내 줄. 고치기: 제목 `처방 묶음 · 묶음 고치기` + 지금 고치기 화면(TreatmentGroupEditor, 고치지 않고 그대로 부름).
// 옛 처방별 추세 칸(TreatmentTrendSection)의 고치기 부분만 옮겼다(연 때의 묶음 · 이번에 [저장]을 누름 · 찾기 목록 · 건수 · 초점). 표 · 다시 불러오기 안내는
// 처방별 카드가 대신한다. 저장 글은 savedNote 대신 고정 글이다(보드 카드 숫자는 불러올 때의 묶음으로 센 것이라 다시 불러와야 바뀜).
// 종이 [묶음 고치기]에서 올 때(AC-10045.5): 탭을 바꿀 때마다 새로 그려지므로 통계 화면의 한 번 쓰는 표시(focusOnMount)를 받아 처음 그린 뒤 제목에 초점 · 스크롤하고 onFocused로 알린다.
// 묶음 · 고치는 내용은 React 상태와 서버 표(묶음 훅)에만 있다

const TITLE = '처방 묶음'
const EDIT_TITLE = '처방 묶음 · 묶음 고치기'
const EMPTY = '아직 만든 묶음이 없어요.'
const READING = '묶음을 읽는 중이에요'
const SUB = '묶음은 처방별 카드 · 처방 고르기 · 주차별 치료 현황에 같이 쓰여요.'
const SAVED = '저장했어요. 바뀐 묶음 숫자는 [이 기간 불러오기]를 다시 누르면 나와요.'

// 카드 겉(시안 .card): 보드 카드(BoardCard)와 같은 흰 카드 · 14px 모서리 · 카드 그림자 · 안쪽 16px 20px
const CARD = 'rounded-st bg-surface px-5 py-4 shadow-st-card'
// 제목 줄(시안 .ch · .gx .ch): 28px 높이, 줄바꿈 없이 제목 | 빈칸 | 단추
const HEAD = 'flex min-h-7 items-center gap-1.5'
// GroupBlock의 SCROLL_MARGIN과 같은 값(그 파일 안 상수라 옮겨 적음): 앱 머리 묶음 117 + 작은 탭 줄 54 + 여백 24 = 195px 아래로 멈춘다. 다른 의원 보는 중 띠가 있으면 그만큼 더(240px)
const SCROLL_MARGIN = 'scroll-mt-48.75 not-print:max-lg:scroll-mt-55 not-print:max-md:scroll-mt-26 group-has-[[data-view-band]]/app:scroll-mt-60'
// 제목(BoardCard h3와 같은 글자): 코드로 옮긴 초점이라 고리는 그리지 않는다
const HEADING = `mr-0.5 text-st-15 leading-5.5 font-semibold break-keep text-st-ink ${SCROLL_MARGIN} focus:outline-none`
// 저장 글(시안 .gx-ok) · 묶음 이름 줄(.gx-names / .none) · 작은 안내 줄(.gx-sub)
const SAVED_LINE = 'mt-1.5 text-small font-medium text-positive'
const NAMES = 'mt-1.5 text-st-15 leading-6 font-semibold text-st-ink'
const NAMES_NONE = 'mt-1.5 text-st-15 leading-6 font-medium text-st-ink-2'
const SUB_LINE = 'mt-0.5 text-caption leading-4.5 text-st-muted'

const NO_LINES: readonly RxLine[] = []
const NO_DAYS: StatsInput['days'] = []
// 고치기 찾기 목록에 더하는 묶음 처방 줄(이름은 찾기 목록 줄이 채운다): 넣는 처방 · 빼는 처방 · 조건 처방(옛 칸 그대로, group-exclude AC-3712.2)
const groupCodeLines = (group: StatsRxGroup): RxLine[] =>
  [...group.codes, ...groupOut(group), ...groupCond(group).flatMap((item) => item.unless)].map((code) => ({ code, name: '' }))

type Props = {
  groups: StatsRxGroupsView // 묶음 훅 값(통계 화면이 한 번 부른다)
  input: StatsInput | null // 불러온 기간(건수 · 찾기 목록 날). 없으면 건수 없이 고친다
  today: string
  revision: number // 저장에 성공하거나 [다시 읽기]를 누를 때마다 는다. 찾기 목록이 넓은 범위를 다시 읽는 때를 안다
  /** 처음 그린 뒤 제목에 초점 · 그 자리로 스크롤(보고 탭 종이 [묶음 고치기]에서 옴, AC-10045.5) */
  focusOnMount?: boolean
  /** focusOnMount로 초점을 옮긴 뒤 한 번 부른다(통계 화면이 한 번 쓰는 표시를 끈다) */
  onFocused?: () => void
}

export function GroupEditCard({ groups, input, today, revision, focusOnMount = false, onFocused }: Props) {
  const catalog = useRxCatalog(today, revision)
  const readOnly = useReadOnly()
  const headingId = useId()
  // 고치기를 연 때의 묶음(null = 보는 화면). 고치기 화면의 처음 초안이다
  const [editing, setEditing] = useState<readonly StatsRxGroup[] | null>(null)
  // 이번 고치기에서 [저장]을 눌렀다: 그 뒤의 저장 실패만 오류 카드로 보인다
  const [triedSave, setTriedSave] = useState(false)
  const [saved, setSaved] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const editRef = useRef<HTMLButtonElement>(null)
  const focusNext = useRef<'heading' | 'edit' | null>(null) // 다음 그림 뒤 초점을 줄 곳

  useEffect(() => {
    const target = focusNext.current
    if (target === null) return
    focusNext.current = null
    ;(target === 'heading' ? headingRef : editRef).current?.focus()
  })

  // 종이에서 옴(AC-10045.5): 처음 그린 뒤 제목에 초점 + 붙는 줄 아래 그 자리로. 고치기는 열지 않는다
  // 초점은 화면을 옮기지 않게 두고 scrollIntoView만 옮겨 화면이 한 번만 움직인다(AC-10045.7)
  useEffect(() => {
    if (!focusOnMount) return
    const heading = headingRef.current
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView?.({ block: 'start' })
    onFocused?.()
  }, [focusOnMount, onFocused])

  // 찾기 목록: 넓은 범위 + 불러온 기간의 날 + 이미 묶음에 든 처방. 고치는 동안만 센다
  const dayLines = useMemo(
    () => (editing ? rxCatalog([...catalog.days, ...(input?.days ?? NO_DAYS)], [], isSavableLine) : NO_LINES),
    [editing, catalog.days, input],
  )
  const lines = useMemo(() => (editing ? rxCatalog([], [...dayLines, ...editing.flatMap(groupCodeLines)], isSavableLine) : NO_LINES), [editing, dayLines])
  const counts = useMemo(() => (editing && input !== null ? rxPeriodCounts(input) : null), [editing, input])

  const heading = (
    <h3 id={headingId} ref={headingRef} tabIndex={-1} className={HEADING}>
      {editing ? EDIT_TITLE : TITLE}
    </h3>
  )

  if (editing) {
    const close = () => {
      focusNext.current = 'edit'
      setEditing(null)
    }
    const save = async (after: StatsRxGroup[]) => {
      setTriedSave(true)
      const ok = await groups.save(after)
      if (ok) {
        setSaved(true)
        close()
      }
      return ok
    }
    return (
      <section aria-labelledby={headingId} className={CARD}>
        <div className={HEAD}>{heading}</div>
        <TreatmentGroupEditor
          groups={editing}
          lines={lines}
          counts={counts}
          periodName={input?.range.name ?? ''}
          catalogState={catalog.state}
          onOpenCatalog={catalog.open}
          onRetryCatalog={catalog.retry}
          saving={groups.saving}
          saveFailed={triedSave && groups.saveFailed}
          onSave={save}
          onCancel={close}
        />
      </section>
    )
  }

  const ready = groups.state === 'ready'
  const openEditor = () => {
    if (!ready) return
    focusNext.current = 'heading'
    setSaved(false)
    setTriedSave(false)
    setEditing(groups.groups)
  }

  return (
    <section aria-labelledby={headingId} className={CARD}>
      <div className={HEAD}>
        {heading}
        {readOnly ? null : (
          <button type="button" ref={editRef} aria-disabled={!ready || undefined} onClick={openEditor} className={`${ds.button.secondarySmall} ml-auto shrink-0`}>
            묶음 고치기
          </button>
        )}
      </div>
      {saved && (
        <p role="status" className={SAVED_LINE}>
          {SAVED}
        </p>
      )}
      {groups.state === 'reading' && (
        <p role="status" className="mt-1.5 flex items-center gap-1.5 text-small text-st-muted">
          <Icon name="clock" size={14} className="shrink-0" />
          {READING}
        </p>
      )}
      {groups.state === 'read-failed' && (
        <div className="mt-2">
          <ErrorCard code="E-STATS-GROUP-READ-FAILED" />
          <div className="mt-2">
            <button type="button" onClick={groups.reread} className={ds.button.secondarySmall}>
              다시 읽기
            </button>
          </div>
        </div>
      )}
      {ready &&
        (groups.groups.length > 0 ? (
          <p className={NAMES}>{groups.groups.map(groupLabel).join(' · ')}</p>
        ) : (
          <p className={NAMES_NONE}>{EMPTY}</p>
        ))}
      <p className={SUB_LINE}>{SUB}</p>
    </section>
  )
}
