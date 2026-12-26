import type { ReactNode } from 'react'
import { ds } from '@/components/ui/classes'

// 컨설팅 표(spec consulting AC-13209.4). 넓으면 이 표 칸만 옆으로 밀리고 페이지는 밀리지 않는다. 숫자 칸은 오른쪽 맞춤.
// 카드(안쪽 24px) 안에서 쓰므로 표의 첫 칸 · 끝 칸 여백을 카드 여백에 맞춘다

export type Sorting = { on: 'up' | 'down' | null; onSort: () => void }
export type Head = string | { name: string; num?: boolean; /** 화면 읽기에만 쓰는 이름(단추 칸) */ hidden?: boolean; /** 머리를 눌러 차례 바꾸기 */ sort?: Sorting }
export type Row = { key: string; cells: readonly ReactNode[]; onPick?: () => void; picked?: boolean }

const TH = 'h-10 border-b border-st-line px-3 font-medium whitespace-nowrap text-st-muted first:pl-0 last:pr-0'
const SORT_BUTTON = `inline-flex cursor-pointer items-center gap-1 rounded-control font-medium hover:text-st-ink ${ds.focusRing}`
const SORT_NAME = { up: 'ascending', down: 'descending' } as const
const TD = 'h-11 border-b border-st-line px-3 text-st-ink first:pl-0 last:pr-0'

type Props = { caption: string; head: readonly Head[]; rows: readonly Row[]; empty?: ReactNode; /** 글 칸 줄바꿈 허용 */ wrapText?: boolean }

// 발표 자료 안의 표는 원래 머리와 여백으로 둔다.
export function ScreenTable(props: Props) {
  return <DataTable {...props} screen />
}

export function DataTable({ caption, head, rows, empty, wrapText = false, screen }: Props & { screen?: boolean }) {
  const header = screen ? ds.table.th.replace(' text-left', '') : TH
  // 시안 칸(ds.table.td)은 늘 한 줄(whitespace-nowrap)이라 뺀다 — 한 줄로 둘지는 아래 칸마다 정한다(숫자 칸 · 줄바꿈 없는 글 칸은 한 줄, wrapText 글 칸은 줄바꿈)
  const bodyCell = screen ? ds.table.td.split(' ').filter((name) => name !== 'whitespace-nowrap').join(' ') : TD
  const heads = head.map((h) => (typeof h === 'string' ? { name: h, num: false, hidden: false, sort: undefined } : { num: false, hidden: false, sort: undefined, ...h }))
  return (
    <div className={`relative ${ds.table.wrap}`}>
      <table className={ds.table.table}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {heads.map((h, i) => (
              <th key={`${i}-${h.name}`} scope="col" aria-sort={h.sort ? (h.sort.on ? SORT_NAME[h.sort.on] : 'none') : undefined} className={`${header} ${h.num ? 'text-right' : 'text-left'}`}>
                {h.hidden ? (
                  <span className="sr-only">{h.name}</span>
                ) : h.sort ? (
                  <button type="button" onClick={h.sort.onSort} className={`${SORT_BUTTON} ${h.sort.on ? 'text-st-ink' : ''}`}>
                    {h.name}
                    <span aria-hidden="true" className={h.sort.on ? '' : 'invisible'}>
                      {h.sort.on === 'up' ? '▲' : '▼'}
                    </span>
                  </button>
                ) : (
                  h.name
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} aria-selected={row.picked} onClick={row.onPick} className={`last:*:border-b-0 ${row.picked ? 'bg-accent-soft' : 'hover:bg-st-canvas'} ${row.onPick ? 'cursor-pointer' : ''}`}>
              {row.cells.map((cell, i) => (
                <td key={i} className={`${bodyCell} ${heads[i]?.num ? 'text-right whitespace-nowrap tabular-nums' : wrapText ? 'py-2 not-print:max-lg:min-w-36' : 'whitespace-nowrap'}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
          {rows.length === 0 && empty ? (
            <tr>
              <td colSpan={heads.length} className="h-12 text-st-muted">
                {empty}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  )
}
