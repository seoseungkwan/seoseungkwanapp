'use client'

import type { ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { LACK_TAG, TABLE_WRAP, TH_NUM } from '../parts'

// 하루 치료량 · 치료받은 분 · 재방문 표가 함께 쓰는 표(spec stats-deep-daily): 첫 칸은 줄 이름(옆으로 밀려도 남음), 나머지는 숫자.
// 최고 · 최저는 색과 읽어 주는 글을 함께 쓴다

export type NumberCell = { text: ReactNode; mark?: 'high' | 'low' | null }
export type NumberColumn = { key: string; name: string; notes?: readonly { text: string; warn?: boolean }[] }
export type NumberRow = { key: string; name: string; /** 견줄 바탕인 내원 줄 */ base?: boolean; /** 이름 옆 꼬리표 */ tag?: string; cells: readonly NumberCell[] }

const NOTE = 'mt-0.5 block text-caption font-normal whitespace-nowrap'
const MARK = {
  high: { text: '최고', look: 'relative font-semibold text-accent-strong' },
  low: { text: '최저', look: 'relative font-semibold text-st-warn-ink' },
} as const

function Value({ text, mark }: NumberCell) {
  if (!mark) return text
  return (
    <span className={MARK[mark].look}>
      {text}
      <span className="sr-only">{MARK[mark].text}</span>
    </span>
  )
}

/** first = 첫 칸 머리 */
export function NumberTable({ first = '치료', columns, rows }: { first?: string; columns: readonly NumberColumn[]; rows: readonly NumberRow[] }) {
  return (
    <div className={TABLE_WRAP}>
      <table className={ds.table.table}>
        <thead>
          <tr>
            <th scope="col" className={`${ds.table.th} sticky left-0 z-1`}>
              {first}
            </th>
            {columns.map(({ key, name, notes = [] }) => (
              <th key={key} scope="col" className={`${TH_NUM} py-1.5`}>
                {name}
                {notes.map(({ text, warn }) => (
                  <span key={text} className={`${NOTE} ${warn ? 'text-st-warn-ink' : 'text-st-muted'}`}>
                    {text}
                  </span>
                ))}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, name, base = false, tag, cells }) => (
            <tr key={key} className={ds.table.row}>
              <th scope="row" className={`${ds.table.td} sticky left-0 z-1 bg-surface text-left ${base ? 'font-normal' : 'font-semibold'}`}>
                <span title={name} className={`block max-w-60 truncate ${base ? 'text-st-ink-2' : ''}`}>
                  {name}
                  {tag !== undefined && <span className={LACK_TAG}>{tag}</span>}
                </span>
              </th>
              {cells.map((cell, i) => (
                <td key={columns[i]!.key} className={ds.table.tdNum}>
                  <Value {...cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** 표 아래: 열다섯 넘는 치료가 몇 가지 더 있는지 */
export const moreText = (more: readonly unknown[]) => (more.length === 0 ? '' : ` 그 밖 ${more.length}가지는 [표 복사]에 들어 있어요.`)
