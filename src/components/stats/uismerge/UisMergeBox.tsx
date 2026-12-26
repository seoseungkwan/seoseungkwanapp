'use client'

import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { ds } from '@/components/ui/classes'
import type { UisRowStatus } from '@/lib/analytics/uisCaps'
import type { ErrorCode } from '@/types/errors'
import type { FileKey } from '@/types/uisMerge'
import { FileTable } from './FileTable'
import { HapbonBox, HapbonDone, type UisHapbonView } from './HapbonBox'
import { MergeResult } from './MergeResult'
import type { UisMergeResult } from './rows'
import {
  UM_DROP,
  UM_DROPPING,
  UM_ERP,
  UM_FOLDED,
  UM_HELP,
  UM_HELP_CLOSE,
  UM_HELP_OPEN,
  UM_PICK,
  UM_PRIVACY,
  UM_TITLE,
  umAllHave,
  umReading,
} from './texts'

// 통계 탭 '의사랑 엑셀 올리기' 칸(spec uis-merge REQ-11101 · REQ-11102 · REQ-11113, design.md §6-2, 시안 openBox() · foldedBox()).
// 펼친 모양 = 제목 → 안내 → 넣을 파일 표 → ERP 줄 → [끌어 놓기 칸 | 합본 상자] → 받은 줄 → 읽는 중 줄 → 결과 → 아직 없는 파일 → 메모리 줄 → 개인정보 줄.
// 접힌 모양 = 머리 줄(제목 · 접힌 글 · [파일 고르기] · [넣을 파일 보기]) → 확인 줄 → ERP 줄 → (펼치면 안내 · 표 · 개인정보) → 합본 상자 한 줄 → 받은 줄 → 읽는 중 줄 → 결과 → 메모리 줄.
// props만 받는 부품이다: 상태 · Worker · 저장 · 클립보드 · 알림은 부르는 쪽(TASK-16 useUisMerge · StatsScreen)이 준다. 접을지(look)도 부르는 쪽이 정한다(state === 'ok').
// 칸 전체에 놓을 수 있고, 읽는 동안은 [파일 고르기] · 놓기 · 합본 받기가 막힌다. 뽑는 법 · [넣을 파일 보기] 펼침은 화면 안에만 둔다(저장 안 함).
// 처방 기록 뽑는 법은 이 창에 합친 자료가 하나도 없을 때만 처음에 펼쳐 둔다. PC 화면만(폰 폭 클래스 없음)

/** 칸이 받는 합치기 상태와 할 일(TASK-16 useUisMerge가 만듦). 파일 이름은 result 안 화면 상태에만 있다 */
export type UisMergeView = {
  /** 이 창에 합친 자료가 있다 — 합본 받기 눌림 · 처음 뽑는 법 접힘 */
  merged: boolean
  /** 읽고 합치는 중 · 저장 중 · 합본 받는 중: [파일 고르기] · 놓기 · 합본 받기 · [다시 저장] 막힘 */
  busy: boolean
  /** 읽고 합치는 파일 수(읽는 중일 때만) */
  reading: number | null
  /** 처방 목록 사용자코드(처방 목록 차례, [처방 코드 복사]) */
  codes: readonly string[]
  /** 방금 넣은 번의 결과 */
  result: UisMergeResult | null
  /** 번 전체 오류(E-UIS-TOO-MANY · E-UIS-MERGE-BIG · E-ANALYZE-TIMEOUT · E-ANALYZE-FAILED) */
  error: ErrorCode | null
  hapbon: UisHapbonView
  take: (files: File[]) => void
  retrySave: () => void
  getHapbon: () => void
}

export type UisMergeBoxProps = {
  look: 'open' | 'folded'
  /** 보는 기간 이름(표 제목 · 셋째 머리 · 확인 줄의 {기간}) */
  periodName: string
  /** 넣을 파일 표 상태(uisCapsOf(...).rows) */
  rows: Record<FileKey, UisRowStatus>
  merge: UisMergeView
  /** 처방 코드 글(`,`로 이음)을 클립보드에 쓴다. 실패면 거절하거나 던진다 */
  onCopy: (text: string) => Promise<void>
  /** 짧은 알림(통계 탭 say) */
  onNotice: (text: string) => void
}

const ACCEPT = '.xls,.xlsx,.csv'
// 통계 탭 흰 상자 + st 선(시안 .ubox)
const BOX = 'grid min-w-0 gap-3 rounded-st-sm border border-st-line bg-surface px-5 py-4'

function ErpLine() {
  return (
    <p className="flex items-start gap-2 rounded-control bg-warning-soft px-3 py-2 text-small font-medium text-warning">
      <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
      <span>{UM_ERP}</span>
    </p>
  )
}

function PrivacyLine() {
  return (
    <p className="flex items-center gap-1.5 text-caption text-muted">
      <Icon name="lock" size={12} className="shrink-0" />
      {UM_PRIVACY}
    </p>
  )
}

function WorkLine({ reading }: { reading: number | null }) {
  if (reading === null) return null
  return (
    <p role="status" className="flex items-center gap-2 rounded-control bg-canvas px-4 py-3 text-body text-ink-2">
      <ReadSpin />
      {umReading(reading)}
    </p>
  )
}

export function UisMergeBox({ look, periodName, rows, merge, onCopy, onNotice }: UisMergeBoxProps) {
  const [dragging, setDragging] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [guides, setGuides] = useState<ReadonlySet<FileKey>>(() => new Set<FileKey>(merge.merged ? [] : ['rxlog']))
  const helpId = useId()
  // 파일 고르기 창은 누를 때 만든다(칸 안에 파일 칸을 두지 않음). 고르는 동안 읽기가 시작됐으면 받지 않는다
  const picker = useRef<HTMLInputElement | null>(null)
  const latest = useRef(merge)
  useEffect(() => {
    latest.current = merge
  })

  const openPicker = () => {
    if (merge.busy) return
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.accept = ACCEPT
    input.addEventListener(
      'change',
      () => {
        if (picker.current === input) picker.current = null
        const chosen = [...(input.files ?? [])]
        if (chosen.length === 0 || latest.current.busy) return
        latest.current.take(chosen)
      },
      { once: true },
    )
    picker.current = input
    input.click()
  }
  const onDragOver = (event: DragEvent<HTMLElement>) => {
    event.preventDefault() // 브라우저가 파일을 열지 않게
    if (!merge.busy) setDragging(true)
  }
  const onDragLeave = (event: DragEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
  }
  const onDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    setDragging(false)
    if (merge.busy) return
    const dropped = [...(event.dataTransfer?.files ?? [])]
    if (dropped.length > 0) merge.take(dropped)
  }
  const toggleGuide = (key: FileKey) =>
    setGuides((shown) => {
      const next = new Set(shown)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const pickButton = (tone: string) => (
    <button type="button" className={tone} disabled={merge.busy} onClick={openPicker}>
      <Icon name="upload" size={16} className="shrink-0" />
      {UM_PICK}
    </button>
  )
  const table = (
    <FileTable periodName={periodName} rows={rows} open={guides} onToggle={toggleGuide} codes={merge.codes} onCopy={onCopy} onNotice={onNotice} />
  )
  const hapbon = (line: boolean) => <HapbonBox merged={merge.merged} busy={merge.busy} line={line} onGet={merge.getHapbon} />
  const after: ReactNode = (
    <>
      <HapbonDone hapbon={merge.hapbon} />
      <WorkLine reading={merge.reading} />
      <MergeResult result={merge.result} error={merge.error} showMissing={look === 'open'} busy={merge.busy} retrySave={merge.retrySave} />
    </>
  )

  return (
    <section aria-label={UM_TITLE} className={BOX} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      {look === 'open' ? (
        <>
          <h2 className="text-lead font-semibold text-ink">{UM_TITLE}</h2>
          <p className="max-w-[90ch] text-body text-ink-2">{UM_HELP}</p>
          {table}
          <ErpLine />
          <div className="grid grid-cols-[minmax(0,1fr)_340px] not-print:max-lg:grid-cols-1 items-stretch gap-4">
            <div
              className={`flex min-h-24 flex-wrap items-center justify-center gap-x-4 gap-y-3 rounded-control border-[1.5px] border-dashed p-4 ${
                dragging ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line-strong bg-surface text-ink-2'
              }`}
            >
              <Icon name="doc" size={28} className="shrink-0" />
              <p className="text-body">{dragging ? UM_DROPPING : UM_DROP}</p>
              {pickButton(ds.button.primary)}
            </div>
            {hapbon(false)}
          </div>
          {after}
          <PrivacyLine />
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h2 className="whitespace-nowrap text-lead font-semibold text-ink">{UM_TITLE}</h2>
            <p className="min-w-0 flex-1 text-small text-ink-2">{dragging ? UM_DROPPING : UM_FOLDED}</p>
            {pickButton(ds.button.secondarySmall)}
            <button
              type="button"
              className={`${ds.textButton} text-small`}
              aria-expanded={helpOpen}
              aria-controls={helpId}
              onClick={() => setHelpOpen((open) => !open)}
            >
              {helpOpen ? UM_HELP_CLOSE : UM_HELP_OPEN}
              <Icon name="chev" size={14} className={`shrink-0 transition ${helpOpen ? 'rotate-180' : ''}`} />
            </button>
          </div>
          <p className="flex items-center gap-1.5 text-body font-medium text-positive">
            <Icon name="check" size={16} className="shrink-0" />
            <span>{umAllHave(periodName)}</span>
          </p>
          <ErpLine />
          {helpOpen && (
            <div id={helpId} className="grid min-w-0 gap-3">
              <p className="max-w-[90ch] text-body text-ink-2">{UM_HELP}</p>
              {table}
              <PrivacyLine />
            </div>
          )}
          {hapbon(true)}
          {after}
        </>
      )}
    </section>
  )
}
