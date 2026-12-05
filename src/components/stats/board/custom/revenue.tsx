import { percentOf } from '@/components/charts/format'
import { ds } from '@/components/ui/classes'
import type { CostData, CostRow } from '../models/revenue'
import type { CustomMap, CustomProps } from './index'

// 매출 탭 특수 부품(spec stats-board design.md §1 Viz 'custom', TASK-12).
// c16:cost — 16 치료마다 재료비 표: 치료 · 매출 · 재료비 · 매출 중 재료비 %(막대 + 글, 머리 글은 모델 fallback.head). 막대 폭은 가장 큰 비율이 100%다.
// 처방을 고르면 그 묶음 줄은 파랗게(data-picked), 나머지 줄은 흐리게(data-dim)(AC-10005.4). 자료 모양이 틀리면 fallback 표를 그대로 그린다

const isRow = (value: unknown): value is CostRow => {
  if (typeof value !== 'object' || value === null) return false
  const row = value as Record<string, unknown>
  return (
    typeof row.key === 'string' &&
    typeof row.name === 'string' &&
    typeof row.amount === 'string' &&
    typeof row.cost === 'string' &&
    typeof row.rate === 'number' &&
    Number.isFinite(row.rate)
  )
}

function costData(value: unknown): CostData | null {
  if (typeof value !== 'object' || value === null) return null
  const { rows, picked } = value as Record<string, unknown>
  if (!Array.isArray(rows) || !rows.every(isRow)) return null
  return { rows, picked: typeof picked === 'string' ? picked : null }
}

const PICKED = 'bg-accent-soft'
const DIM = 'opacity-50'

function CostTable({ data, fallback, ctx }: CustomProps) {
  const parsed = costData(data)
  const picked = parsed?.picked ?? (ctx.rx.kind === 'group' ? ctx.rx.key : null)
  const rows = parsed?.rows ?? null
  const max = rows === null ? 0 : Math.max(0, ...rows.map((row) => row.rate))
  const keys = fallback.rowKeys ?? []
  const anyPicked = picked !== null && (rows ?? []).some((row) => row.key === picked)
  // 줄 겉모양: 고른 묶음 줄이 표에 있을 때만 그 줄은 파랗게, 나머지는 흐리게
  const rowState = (key: string | undefined) => {
    if (!anyPicked) return { className: ds.table.row }
    return key === picked ? { 'data-picked': 'true', className: `${ds.table.row} ${PICKED}` } : { 'data-dim': 'true', className: `${ds.table.row} ${DIM}` }
  }
  return (
    <div className={ds.table.wrap}>
      <table className={ds.table.table}>
        <thead>
          <tr>
            {fallback.head.map((head, i) => (
              // 숫자 칸(매출 · 재료 원가 · 원가율)은 머리도 오른쪽 맞춤 — 숫자 위에 머리가 선다
              <th key={head} scope="col" className={i === 0 ? ds.table.th : ds.table.th.replace('text-left', 'text-right')}>
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows === null
            ? fallback.rows.map((cells, i) => (
                <tr key={keys[i] ?? i} {...rowState(keys[i])}>
                  {cells.map((cell, j) => (
                    <td key={j} className={j === 0 ? ds.table.td : ds.table.tdNum}>
                      {cell ?? ''}
                    </td>
                  ))}
                </tr>
              ))
            : rows.map((row) => (
                <tr key={row.key} {...rowState(row.key)}>
                  <td className={ds.table.td}>{row.name}</td>
                  <td className={ds.table.tdNum}>{row.amount}</td>
                  <td className={ds.table.tdNum}>{row.cost}</td>
                  <td className={ds.table.tdNum}>
                    <span className="mr-2 inline-block h-1.5 w-16 overflow-clip rounded-control bg-canvas align-middle" aria-hidden="true">
                      <span data-bar="" className="block h-full bg-accent" style={{ width: `${percentOf(row.rate, max)}%` }} />
                    </span>
                    {`${row.rate.toFixed(1)}%`}
                  </td>
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  )
}

export const CUSTOM: CustomMap = { 'c16:cost': CostTable }
