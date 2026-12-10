'use client'

import { Fragment, useId } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { UisRowStatus, UisRowTone } from '@/lib/analytics/uisCaps'
import type { FileKey } from '@/types/uisMerge'
import { GuideRow } from './GuideRow'
import { statusView } from './rows'
import {
  UM_COL_FILE,
  UM_COL_WHERE,
  UM_FILES,
  UM_GUIDE_CLOSE,
  UM_GUIDE_OPEN,
  UM_HAP,
  UM_HAP_STATUS,
  UM_LATER,
  UM_LATER_CAP,
  UM_LATER_STATUS,
  UM_LATER_TAG,
  umListCap,
} from './texts'

// 넣을 파일 표(spec uis-merge AC-11101.1~4 · 6 · 7 · 9, design.md §6-1 · §6-2, 시안 fileTable() · .ftab).
// 캡션 `넣을 파일 · {기간}에 있는지` · 머리 셋(scope=col) + 빈 넷째 칸. 첫 몸통 = 합본 줄 + 파일 일곱 줄(줄 머리 scope=row),
// 줄마다 [뽑는 법](aria-expanded · aria-controls → 바로 아래 펼친 줄). 둘째 몸통 = '다음 단계에 쓸 파일' 줄 + 다음 단계 셋(단추 없음).
// 칸 너비는 시안 colgroup 30% · 34% · 24% · 12%, 넓이가 모자라면 표 칸만 옆으로 밀린다. 펼침 상태는 칸(UisMergeBox)이 들고 있다

type Props = {
  periodName: string
  rows: Record<FileKey, UisRowStatus>
  open: ReadonlySet<FileKey> // 뽑는 법이 펼쳐진 줄
  onToggle: (key: FileKey) => void
  codes: readonly string[]
  onCopy: (text: string) => Promise<void>
  onNotice: (text: string) => void
}

// 시안 .ftab th · td(첫 칸 왼쪽 여백 없음)
const TH = 'h-8 whitespace-nowrap border-b border-line px-2.5 text-left font-medium text-muted first:pl-0'
const CELL = 'border-b border-line px-2.5 py-2 align-top first:pl-0'
const NAME = `${CELL} text-left font-normal text-ink`
const SUB = 'block text-caption text-muted'
// 상태 점(시안 .stx i): ok 초록 · part 노랑 · none 회색
const DOT: Record<UisRowTone, string> = { ok: 'bg-positive', part: 'bg-warning', none: 'bg-faint' }

function Status({ status }: { status: UisRowStatus }) {
  const { tone, text } = statusView(status)
  return (
    <span className="inline-flex items-center gap-1.5">
      <i aria-hidden="true" className={`inline-block size-2 shrink-0 rounded-full ${DOT[tone]}`} />
      <span className="text-ink-2">{text}</span>
    </span>
  )
}

function Tag({ text }: { text: string }) {
  return (
    <>
      {' '}
      <span className={ds.chip.neutral}>{text}</span>
    </>
  )
}

export function FileTable({ periodName, rows, open, onToggle, codes, onCopy, onNotice }: Props) {
  const baseId = useId()
  const guideId = (key: FileKey) => `${baseId}-guide-${key}`

  return (
    <div className="min-w-0 overflow-x-auto">
      <table className="w-full border-collapse text-small">
        <caption className="pb-1.5 text-left text-caption font-semibold text-muted">{umListCap(periodName)}</caption>
        <colgroup>
          <col className="w-[30%]" />
          <col className="w-[34%]" />
          <col className="w-[24%]" />
          <col className="w-[12%]" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className={TH}>
              {UM_COL_FILE}
            </th>
            <th scope="col" className={TH}>
              {UM_COL_WHERE}
            </th>
            <th scope="col" className={TH}>
              {periodName}
            </th>
            <td aria-hidden="true" className="border-b border-line" />
          </tr>
        </thead>
        <tbody>
          <tr className="bg-accent-soft/40">
            <th scope="row" className={NAME}>
              <b className="font-semibold">{UM_HAP.name}</b> <span className={SUB}>{UM_HAP.uis}</span>
            </th>
            <td className={`${CELL} text-ink-2`}>{UM_HAP.where}</td>
            <td className={`${CELL} whitespace-nowrap`}>
              <span className="text-muted">{UM_HAP_STATUS}</span>
            </td>
            <td className={CELL} />
          </tr>
          {UM_FILES.map((file) => {
            const opened = open.has(file.key)
            return (
              <Fragment key={file.key}>
                <tr>
                  <th scope="row" className={NAME}>
                    <b className="font-semibold">{file.name}</b>
                    {file.tag !== null && <Tag text={file.tag} />} <span className={SUB}>{file.uis}</span>
                  </th>
                  <td className={`${CELL} text-ink-2`}>{file.where}</td>
                  <td className={`${CELL} whitespace-nowrap`}>
                    <Status status={rows[file.key]} />
                  </td>
                  <td className={`${CELL} whitespace-nowrap text-right`}>
                    <button
                      type="button"
                      className={`${ds.textButton} text-small`}
                      aria-expanded={opened}
                      aria-controls={guideId(file.key)}
                      onClick={() => onToggle(file.key)}
                    >
                      {opened ? UM_GUIDE_CLOSE : UM_GUIDE_OPEN}
                      <Icon name="chev" size={14} className={`shrink-0 transition-transform ${opened ? 'rotate-180' : ''}`} />
                    </button>
                  </td>
                </tr>
                {opened && <GuideRow id={guideId(file.key)} file={file} codes={codes} onCopy={onCopy} onNotice={onNotice} />}
              </Fragment>
            )
          })}
        </tbody>
        <tbody>
          <tr>
            <td colSpan={4} className="pt-3.5 pb-1.5 text-caption font-semibold text-muted">
              {UM_LATER_CAP}
            </td>
          </tr>
          {UM_LATER.map((later) => (
            <tr key={later.name} className="bg-canvas/60">
              <th scope="row" className={`${CELL} text-left font-normal text-muted`}>
                <b className="font-semibold text-ink-2">{later.name}</b>
                <Tag text={UM_LATER_TAG} /> <span className={SUB}>{later.use}</span>
              </th>
              <td className={`${CELL} text-muted`}>{later.where}</td>
              <td className={`${CELL} whitespace-nowrap text-muted`}>{UM_LATER_STATUS}</td>
              <td className={CELL} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
