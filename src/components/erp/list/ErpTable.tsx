'use client'

import { memo, useLayoutEffect, useRef, useState } from 'react'
import { ds } from '@/components/ui/classes'
import { dayHead, isSunday, WHY_TEXT } from '@/lib/erp/text'
import type { ErpDay, ErpList, ErpRow } from '@/types/erp'
import type { Copied, NowCell } from './useCopyCell'

// 목록 표(specs/erp-tab REQ-11412, 시안 .tbl): 줄 = ERP 칸(ERP 화면 차례), 열 = 날짜. 표 상자 안에서만 옆 · 아래로 밀리고
// 항목 칸은 왼쪽에, 날짜 줄은 위에 붙는다. 숫자 칸만 단추다. 긴 기간은 칸이 몇만 개라 줄을 memo로 감싸 누른 줄만 다시 그린다

/** 하루에 넣는 의사랑 엑셀 수 */
export const FILES_PER_DAY = 6

const CELL = 'border-b border-line whitespace-nowrap'
// 항목 칸: 왼쪽에 붙는다(320px). 바탕은 줄마다 하나씩 준다
const LABEL = `${CELL} sticky left-0 z-2 w-80 min-w-80 max-w-80 border-r border-r-line-strong pr-3 text-left`
const VALUE =
  'block h-7.5 w-full cursor-pointer rounded-control px-2 text-right tabular-nums hover:bg-accent-soft hover:text-accent-strong focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const VALUE_TONE = {
  now: 'bg-accent-soft font-semibold text-accent-strong ring-2 ring-accent ring-inset',
  done: 'bg-positive-soft text-positive',
  zero: 'text-muted',
  plain: 'text-ink',
} as const

/** 날짜 밑 작은 줄. 빠진 엑셀 때문에만 확인할 것이 있으면 'n/6'이 그 말을 대신한다 */
function dayNote({ zero, warn, files }: ErpDay): { text: string; warn: boolean } | null {
  const short = files !== null && files < FILES_PER_DAY
  const marks = [
    ...(zero ? ['진료 0건'] : []),
    ...(files !== null && (short || !zero) ? [`엑셀 ${files}/${FILES_PER_DAY}`] : []),
    ...(warn && !short ? ['확인할 것'] : []),
  ]
  return marks.length === 0 ? null : { text: marks.join(' · '), warn: warn || short }
}

function DayHead({ day, source }: { day: ErpDay; source: ErpList['source'] }) {
  const [md, weekday] = dayHead(day.date).split(' ')
  const note = dayNote(day)
  return (
    <th
      scope="col"
      className="sticky top-0 z-3 h-12.5 border-b border-line-strong bg-canvas px-3 text-right font-semibold whitespace-nowrap text-ink"
      title={day.zero ? `${day.date}에는 ${source === 'bit' ? '비트' : '의사랑'} 진료가 한 건도 없어요.` : undefined}
    >
      {md} <span className={`font-normal ${isSunday(day.date) ? 'text-negative' : 'text-muted'}`}>{weekday}</span>
      {note !== null && <span className={`block text-caption ${note.warn ? 'font-semibold text-warning' : 'font-medium text-muted'}`}>{note.text}</span>}
    </th>
  )
}

type CopyHandler = (row: ErpRow, date: string, value: string) => void
type RowProps = {
  row: ErpRow
  days: readonly ErpDay[]
  /** 이름이 바뀌는 첫 줄(열이 있는 표): 위에 진한 선 */
  first: boolean
  copied: Copied[string] | undefined
  /** 지금 누른 칸의 날(이 줄이 아니면 null) */
  now: string | null
  onCopy: CopyHandler
}

const ValueRow = memo(function ValueRow({ row, days, first, copied, now, onCopy }: RowProps) {
  const top = first ? ' border-t border-t-line-strong' : ''
  const why = row.rowWhy === null ? null : WHY_TEXT[row.rowWhy]
  return (
    <tr className="group">
      <th scope="row" className={`${LABEL} h-8 bg-surface pl-6 font-normal group-hover:bg-canvas${top}`}>
        <span className="flex items-center justify-between gap-2">
          <span className={`truncate ${why === null ? 'text-ink' : 'text-ink-2'}`}>
            {row.name}
            {row.col !== null && <span className="text-muted"> {row.col}</span>}
          </span>
          {why !== null && (
            <span className={`${ds.chip[why.tone]} cursor-help`} title={why.help}>
              {why.tag}
            </span>
          )}
        </span>
      </th>
      {row.cells.map((cell, i) => {
        const { date, zero } = days[i]
        if ('why' in cell) {
          const { cell: text, tone, help } = WHY_TEXT[cell.why]
          return (
            <td key={date} className={`${CELL} min-w-21 bg-canvas px-3 text-right${top}`}>
              {why === null && (
                <span className={`cursor-help text-caption ${tone === 'warning' ? 'font-medium text-warning' : 'text-muted'}`} title={help}>
                  {text}
                </span>
              )}
            </td>
          )
        }
        const marked = copied?.[date] === cell.value
        const tone = marked ? (now === date ? 'now' : 'done') : zero ? 'zero' : 'plain'
        return (
          <td key={date} className={`${CELL} min-w-21 bg-surface px-0.5 py-px group-hover:bg-canvas${top}`}>
            <button type="button" title="누르면 복사돼요" className={`${VALUE} ${VALUE_TONE[tone]}`} onClick={() => onCopy(row, date, cell.value)}>
              {tone === 'done' && (
                <>
                  <span aria-hidden="true" className="mr-1 text-caption">
                    ✓
                  </span>
                  <span className="sr-only">복사함 </span>
                </>
              )}
              {cell.value}
            </button>
          </td>
        )
      })}
    </tr>
  )
})

/** 묶음 머리 줄. 이름은 왼쪽에 붙어 옆으로 밀어도 남는다 */
function HeadRow({ text, sub, big, span }: { text: string; sub?: string; big: boolean; span: number }) {
  const tone = big ? 'bg-line' : 'bg-canvas'
  return (
    <tr>
      <th scope="colgroup" className={`${LABEL} pl-3 font-semibold ${tone} ${big ? 'h-8.5 text-body text-ink' : 'h-7.5 text-ink-2'}`}>
        {text}
        {sub !== undefined && <span className="ml-1.5 font-normal text-muted">{sub}</span>}
      </th>
      <td colSpan={span} className={`${CELL} ${tone}`} />
    </tr>
  )
}

export function ErpTable({ list, copied, now, onCopy }: { list: ErpList; copied: Copied; now: NowCell; onCopy: CopyHandler }) {
  const box = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(false)
  useLayoutEffect(() => {
    const look = () => {
      const el = box.current
      if (el !== null) setWide(el.scrollWidth > el.clientWidth + 1)
    }
    look()
    window.addEventListener('resize', look)
    return () => window.removeEventListener('resize', look)
  }, [list])

  return (
    // 상자가 화면 너비를 넘지 않게 여기는 grid로 감싸지 않는다(grid 안의 w-fit은 표 너비만큼 벌어진다)
    <div className="min-w-0">
      {wide && <p className="mb-2 text-caption text-muted">표를 옆으로 밀면 다른 날짜가 보여요. 항목 칸은 왼쪽에 그대로 있어요.</p>}
      <div ref={box} className="max-h-[calc(100vh-230px)] min-h-80 w-fit max-w-full overflow-auto rounded-control border border-line-strong bg-surface">
        <table data-paper="" className="border-separate border-spacing-0 text-small">
          <thead>
            <tr>
              <th scope="col" className="sticky top-0 left-0 z-4 h-12.5 border-r border-b border-line-strong bg-canvas pr-3 pl-6 text-left font-medium text-muted">
                항목
              </th>
              {list.days.map((day) => (
                <DayHead key={day.date} day={day} source={list.source} />
              ))}
            </tr>
          </thead>
          <tbody>
            {list.lines.map((line, i) => {
              if (line.kind !== 'row') {
                const journal = line.kind === 'journal'
                return <HeadRow key={`${line.kind}|${line.text}`} text={line.text} sub={journal ? undefined : line.sub} big={journal} span={list.days.length} />
              }
              const before = list.lines[i - 1]
              return (
                <ValueRow
                  key={line.key}
                  row={line}
                  days={list.days}
                  first={line.col !== null && before?.kind === 'row' && before.name !== line.name}
                  copied={copied[line.key]}
                  now={now?.key === line.key ? now.date : null}
                  onCopy={onCopy}
                />
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
