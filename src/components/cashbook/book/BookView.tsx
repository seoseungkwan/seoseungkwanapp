'use client'

import { useEffect, useState } from 'react'
import { ds } from '@/components/ui/classes'
import { monthOf } from '@/lib/analytics/dates'
import { bookRows, filterRows, rowsByDay, type BookFilter } from '@/lib/cashbook/book'
import { monthShort, won } from '@/lib/cashbook/format'
import { monthSum } from '@/lib/cashbook/month'
import type { BookRow, Cashbook, CashData, CashLine, CashLineInput, CashSay } from '@/types/cashbook'
import { AskDelete } from '../parts/AskDelete'
import { Segment } from '../parts/Segment'
import { AddLine } from './AddLine'
import { BookTable } from './BookTable'
import { LineDialog } from './LineDialog'
import { DELETED } from './useSend'

// 장부 화면(specs/cashbook REQ-13509, design.md §6, 시안 docs/mockups/cashbook의 book()): 넣는 줄 → 거르기와 달 합계 → 날마다 표.
// 줄과 합계는 lib/cashbook이 셈한다. 저장은 book이 하고 되면 data가 바뀌어 다시 그려진다

const FIRST_DAYS = 7 // 처음에 보이는 최근 날 수
const FRESH_MS = 2500 // 방금 넣은 줄이 옅은 색인 동안
const FILTERS: readonly { value: BookFilter; name: string }[] = [
  { value: 'all', name: '모두' },
  { value: 'in', name: '들어온 돈' },
  { value: 'out', name: '나간 돈' },
  { value: 'mine', name: '직접 적은 것' },
]

/** 방금 넣은 줄. 저장은 새 줄의 번호를 알려 주지 않으므로 넣기 전에 없던, 같은 내용의 줄을 찾는다 */
type Fresh = { line: CashLineInput; before: ReadonlySet<string> }
const findFresh = ({ line, before }: Fresh, lines: readonly CashLine[]) =>
  lines.find((l) => !before.has(l.id) && l.day === line.day && l.kind === line.kind && l.item === line.item && l.memo === line.memo && l.amount === line.amount)?.id

type BookViewProps = { data: CashData; month: string; today: string; book: Cashbook; onMonth(month: string): void; say: CashSay }

export function BookView({ data, month, today, book, onMonth, say }: BookViewProps) {
  const [filter, setFilter] = useState<BookFilter>('all')
  const [all, setAll] = useState(false)
  const [fresh, setFresh] = useState<Fresh | null>(null)
  const [open, setOpen] = useState<{ act: 'edit' | 'delete'; row: BookRow; line: CashLine } | null>(null)

  const [shown, setShown] = useState(month)
  if (shown !== month) {
    setShown(month)
    setAll(false)
  }
  useEffect(() => {
    if (fresh === null) return
    const timer = setTimeout(() => setFresh(null), FRESH_MS)
    return () => clearTimeout(timer)
  }, [fresh])

  const days = rowsByDay(filterRows(bookRows(data, month), filter))
  const more = days.slice(FIRST_DAYS)
  const freshId = fresh === null ? undefined : findFresh(fresh, data.lines)
  if (!all && freshId !== undefined && more.some((d) => d.rows.some((row) => row.lineId === freshId))) setAll(true) // 넣은 줄이 안 보이는 날이면 펼친다

  const { income, out } = monthSum(data, month, today)
  /** 적은 날의 장부로. 다음 달부터는 아직 못 연다 */
  const goTo = (day: string) => {
    const target = monthOf(day)
    if (target !== month && target <= monthOf(today)) onMonth(target)
  }
  const edit = (act: 'edit' | 'delete') => (row: BookRow) => {
    const line = data.lines.find((l) => l.id === row.lineId)
    if (line) setOpen({ act, row, line })
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <AddLine
        data={data}
        month={month}
        today={today}
        book={book}
        say={say}
        onAdded={(line, before) => {
          setFilter('all')
          setFresh({ line, before })
          goTo(line.day)
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <Segment
          label="볼 줄"
          options={FILTERS}
          value={filter}
          onChange={(next) => {
            setFilter(next)
            setAll(false)
          }}
        />
        <p className="text-body text-ink">
          {monthShort(month)} 들어온 돈 <b className="font-semibold">{income === null ? '–' : `${won(income)}원`}</b> · 나간 돈 <b className="font-semibold">{won(out)}원</b>
        </p>
      </div>
      <BookTable label={`${monthShort(month)} 장부`} days={all ? days : days.slice(0, FIRST_DAYS)} freshId={freshId} onSkip={book.toggleSkip} onEdit={edit('edit')} onDelete={edit('delete')} say={say} />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <p className="text-small text-muted">같은 돈이 두 번 들어왔으면 한쪽을 [빼기]로 빼요. 원래 탭의 기록은 그대로 남아요.</p>
        {!all && more.length > 0 ? (
          <button type="button" onClick={() => setAll(true)} className={ds.button.secondarySmall}>
            {monthShort(month)} 앞부분 더 보기
          </button>
        ) : null}
      </div>
      {open?.act === 'edit' ? <LineDialog line={open.line} today={today} fixed={data.fixed} book={book} say={say} onClose={() => setOpen(null)} onSaved={goTo} /> : null}
      {open?.act === 'delete' ? (
        <AskDelete
          title="이 줄을 지울까요?"
          text={`${open.row.item} · ${open.row.text} · ${won(open.row.amount)}원`}
          onClose={() => setOpen(null)}
          onDelete={async () => {
            const result = await book.deleteLine(open.line.id)
            if (result === 'ok') say(DELETED)
            return result
          }}
        />
      ) : null}
    </div>
  )
}
