import type { ReactNode } from 'react'
import { ds } from '@/components/ui/classes'

// 컨설팅 표(spec consulting AC-13209.4). 넓으면 이 표 칸만 옆으로 밀리고 페이지는 밀리지 않는다. 숫자 칸은 오른쪽 맞춤.
// 카드(안쪽 24px) 안에서 쓰므로 표의 첫 칸 · 끝 칸 여백을 카드 여백에 맞춘다

export type Head = string | { name: string; num?: boolean; /** 화면 읽기에만 쓰는 이름(단추 칸) */ hidden?: boolean }
export type Row = { key: string; cells: readonly ReactNode[]; onPick?: () => void; picked?: boolean }

const TH = 'h-10 border-b border-st-line px-3 font-medium whitespace-nowrap text-st-muted first:pl-0 last:pr-0'
const TD = 'h-11 border-b border-st-line px-3 text-st-ink first:pl-0 last:pr-0'

export function DataTable({ caption, head, rows, empty, wrapText = false }: { caption: string; head: readonly Head[]; rows: readonly Row[]; empty?: ReactNode; /** 글 칸 줄바꿈 허용 */ wrapText?: boolean }) {
  const heads = head.map((h) => (typeof h === 'string' ? { name: h, num: false, hidden: false } : { num: false, hidden: false, ...h }))
  return (
    <div className={ds.table.wrap}>
      <table className={ds.table.table}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {heads.map((h) => (
              <th key={h.name} scope="col" className={`${TH} ${h.num ? 'text-right' : 'text-left'}`}>
                {h.hidden ? <span className="sr-only">{h.name}</span> : h.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} aria-selected={row.picked} onClick={row.onPick} className={`last:*:border-b-0 ${row.picked ? 'bg-accent-soft' : 'hover:bg-st-canvas'} ${row.onPick ? 'cursor-pointer' : ''}`}>
              {row.cells.map((cell, i) => (
                <td key={heads[i]?.name ?? i} className={`${TD} ${heads[i]?.num ? 'text-right whitespace-nowrap tabular-nums' : wrapText ? 'py-2' : 'whitespace-nowrap'}`}>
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
