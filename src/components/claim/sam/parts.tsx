import { useId, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'

// '처방별 상병' 칸들이 함께 쓰는 판과 표

export const longCell = 'border-b border-line px-3 py-2 text-ink-2'

export function Section({ title, note, side, children }: { title: string; note: ReactNode; side?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={ds.panel}>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 px-5 pt-4 pb-3">
        <div>
          <h2 id={id} className={ds.panelTitle}>
            {title}
          </h2>
          <p className="mt-1 text-small text-muted">{note}</p>
        </div>
        {side}
      </div>
      {children}
    </section>
  )
}

export function Table({ heads, empty, children }: { heads: readonly string[]; empty: string; children: ReactNode[] }) {
  return (
    <div className={`${ds.table.wrap} border-t border-line`}>
      <table className={ds.table.table}>
        <thead>
          <tr>
            {heads.map((head, index) => (
              <th key={index} className={ds.table.th}>
                {head || <span className="sr-only">고치기</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {children.length > 0 ? (
            children
          ) : (
            <tr>
              <td colSpan={heads.length} className={ds.table.emptyRow}>
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
