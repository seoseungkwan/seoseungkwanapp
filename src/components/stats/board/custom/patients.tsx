import { useState } from 'react'
import type { MixLite } from '@/lib/analytics/board/patients'
import type { TableModel } from '@/types/statsBoard'
import type { CustomMap, CustomProps } from './index'

// 환자 탭 특수 부품(spec stats-board REQ-10012 · design.md §1 Viz 'custom'). 카드 모델(models/patients.ts)이 data를 주고,
// 모양이 다르면 fallback 표를 그린다(받는 HTML도 그 표다).
// - 'c21' 연령·보험·동네: 카드 안 [전체 | 신환] + 세 목록(사람 몫, 소수 첫째 버림)
// - 'c84' 단골 등급: 등급마다 사람 수 비율 · 매출 비율 짝 막대

type MixPair = { all: MixLite; new: MixLite }
type TierRow = { label: string; people: number; peopleShare: number; amountShare: number | null }

const comma = (n: number) => n.toLocaleString('en-US')
const rate = (part: number, whole: number): number | null => (whole === 0 ? null : Math.floor((part * 1000) / whole) / 10)
// 몫 글: 버린 값(소수 첫째)을 늘 한 자리로 — '50.0%' · '14.5%'(한 목록에 '50%'와 '14.5%'가 섞이지 않게)
const pct = (value: number | null) => (value === null ? '–' : `${value.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`)
const width = (value: number | null) => ({ width: `${Math.min(Math.max(value ?? 0, 0), 100)}%` })

const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const isRows = (x: unknown): x is [string, number][] => Array.isArray(x) && x.every((row) => Array.isArray(row) && row.length === 2 && typeof row[0] === 'string' && isNumber(row[1]))
const isMix = (x: unknown): x is MixLite => {
  if (typeof x !== 'object' || x === null) return false
  const mix = x as Record<string, unknown>
  return isNumber(mix.people) && isRows(mix.age) && isRows(mix.insurance) && isRows(mix.town)
}
const isMixPair = (x: unknown): x is MixPair => typeof x === 'object' && x !== null && isMix((x as MixPair).all) && isMix((x as MixPair).new)
const isTiers = (x: unknown): x is { rows: TierRow[] } => {
  const rows = typeof x === 'object' && x !== null ? (x as { rows?: unknown }).rows : undefined
  return (
    Array.isArray(rows) &&
    rows.every((row: Partial<TierRow> | null) => row !== null && typeof row === 'object' && typeof row.label === 'string' && isNumber(row.people) && isNumber(row.peopleShare) && (row.amountShare === null || isNumber(row.amountShare)))
  )
}

/** 모양이 다른 자료면 카드 모델의 받은 표 그대로 */
function FallbackTable({ table }: { table: TableModel }) {
  return (
    <table className="w-full text-small">
      <thead>
        <tr>
          {table.head.map((head, i) => (
            <th key={i} scope="col" className="border-b border-line px-2 py-1.5 text-left font-semibold text-ink-2">
              {head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((row, r) => (
          <tr key={r}>
            {row.map((cell, c) => (
              <td key={c} className="border-b border-line px-2 py-1.5 text-ink">
                {cell === null ? '–' : typeof cell === 'number' ? comma(cell) : cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const MIX_PARTS: [keyof Omit<MixLite, 'people'>, string][] = [
  ['age', '연령대'],
  ['insurance', '보험'],
  ['town', '동네'],
]

function Ranked({ name, rows, total }: { name: string; rows: readonly [string, number][]; total: number }) {
  return (
    <section className="min-w-0">
      <h4 className="mb-2 text-small font-semibold text-ink">{name}</h4>
      {rows.length === 0 ? (
        <p className="text-small text-muted">없어요</p>
      ) : (
        <ul aria-label={name} className="flex flex-col gap-1.5">
          {rows.map(([label, people]) => {
            const share = rate(people, total)
            return (
              <li key={label} className="grid grid-cols-[minmax(0,5fr)_minmax(0,4fr)_auto] items-center gap-2 text-small">
                <span className="truncate text-ink-2">{label}</span>
                <span aria-hidden="true" className="block h-2 rounded-control bg-canvas">
                  <span className="block h-2 rounded-control bg-accent" style={width(share)} />
                </span>
                <span className="text-right text-ink tabular-nums">{pct(share)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

const WHO: { key: keyof MixPair; name: string }[] = [
  { key: 'all', name: '전체' },
  { key: 'new', name: '신환' },
]

/** 21 연령·보험·동네: [전체 | 신환]을 고르면 세 목록이 그 무리로 바뀐다 */
export function MixPart({ data, fallback }: CustomProps) {
  const [who, setWho] = useState<keyof MixPair>('all')
  if (!isMixPair(data)) return <FallbackTable table={fallback} />
  const mix = data[who]
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div role="group" aria-label="환자 무리" className="inline-flex gap-1">
          {WHO.map(({ key, name }) => (
            <button
              key={key}
              type="button"
              aria-pressed={who === key}
              onClick={() => setWho(key)}
              className={`h-8 cursor-pointer rounded-control border px-3 text-small font-medium ${who === key ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line bg-surface text-ink-2'}`}
            >
              {name}
            </button>
          ))}
        </div>
        <p className="text-small text-muted">{`${who === 'all' ? '환자' : '신환'} ${comma(mix.people)}명`}</p>
      </div>
      <div className="grid grid-cols-3 gap-4">
        {MIX_PARTS.map(([part, name]) => (
          <Ranked key={part} name={name} rows={mix[part]} total={mix.people} />
        ))}
      </div>
    </div>
  )
}

function Bar({ value, tone }: { value: number | null; tone: string }) {
  return (
    <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <span aria-hidden="true" className="block h-2 rounded-control bg-canvas">
        <span className={`block h-2 rounded-control ${tone}`} style={width(value)} />
      </span>
      <span className="text-right text-ink tabular-nums">{pct(value)}</span>
    </span>
  )
}

/** 84 단골 등급: 등급마다 사람 수 비율(회색)과 매출 비율(강조색) 막대 둘 */
export function TierPart({ data, fallback }: CustomProps) {
  if (!isTiers(data)) return <FallbackTable table={fallback} />
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-4 text-caption text-muted">
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="size-2 rounded-control bg-line-strong" />
          사람 수 비율
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="size-2 rounded-control bg-accent" />
          매출 비율
        </span>
      </div>
      <ul className="flex flex-col gap-3">
        {data.rows.map((row) => (
          <li
            key={row.label}
            aria-label={`${row.label}: 사람 ${pct(row.peopleShare)} · 매출 ${pct(row.amountShare)}`}
            className="grid grid-cols-[minmax(0,1fr)_minmax(0,4fr)] items-center gap-3 text-small"
          >
            <span className="text-ink-2">{row.label}</span>
            <span className="flex flex-col gap-1">
              <Bar value={row.peopleShare} tone="bg-line-strong" />
              <Bar value={row.amountShare} tone="bg-accent" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export const CUSTOM: CustomMap = { c21: MixPart, c84: TierPart }
