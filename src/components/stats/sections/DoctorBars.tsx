'use client'

import type { ReactNode } from 'react'
import { formatCount } from '@/components/charts/format'

// 원장님별 진료 칸의 그림 조각과 숫자 모양 (spec room-rx AC-9905.3·AC-9905.4·AC-9905.11, design.md '화면', 시안 docs/mockups/room-rx 7판 .grow·.b·.heat).
// 막대 줄 = 줄 이름(덧글) | 눌린 원장님마다 한 줄(이름 · 막대 · 값 글) | 차이. 색 칸 표 = h5 줄 이름 + 원장님 × 요일(달) 표.
// 숫자는 받은 정수로만 센다(⌊a × 1000 ÷ b⌋ 같은 정수 셈). 시험이 고르는 data-* 이름은 화면에 보이지 않는다

// 원장님 색: 보기의 원장님 차례(진료 건 많은 차례) % 5 → cat-1 ~ cat-5
export const CAT_FILL = ['bg-cat-1', 'bg-cat-2', 'bg-cat-3', 'bg-cat-4', 'bg-cat-5'] as const
export const catOf = (doctor: number) => CAT_FILL[doctor % CAT_FILL.length]!

// 색 칸 단계(시간대별 접수 HEAT_TONE과 같은 한 벌): 0 = 값 없음·0, 1~5 = 표 안 0 아닌 값의 가장 작은 ~ 가장 큰
export const HEAT_TONE = [
  'bg-st-h0 font-medium text-st-muted',
  'bg-st-h1 font-semibold text-st-ink',
  'bg-st-h2 font-semibold text-st-ink',
  'bg-st-h3 font-semibold text-st-ink',
  'bg-st-h4 font-semibold text-surface',
  'bg-st-h5 font-semibold text-surface',
] as const

// ── 숫자 모양(AC-9905.11) ──
export type Ratio = { a: number; b: number }
// 비율의 천분율 정수 ⌊a × 1000 ÷ b⌋. b = 0이면 null(글은 '–')
export const permille = ({ a, b }: Ratio): number | null => (b > 0 ? Math.floor((Math.max(0, a) * 1000) / b) : null)
// 0 이상 정수 n → 'n/10을 소수 한 자리'(331 → '33.1')
export const tenths = (n: number) => `${Math.floor(n / 10)}.${n % 10}`
export const rateText = (p: number | null) => (p === null ? '–' : `${tenths(p)}%`)
// 차이 = 가장 큰 − 가장 작은 천분율(= 두 비율 글자의 차). 값이 둘 미만이면 null('–')
export function spread(values: readonly (number | null)[]): number | null {
  const shown = values.filter((v): v is number => v !== null)
  return shown.length < 2 ? null : Math.max(...shown) - Math.min(...shown)
}
// 평균 ⌊sum × 10 ÷ n⌋ ÷ 10 + 단위. n = 0이면 '–'
export const averageText = (sum: number, n: number, unit: string) => (n > 0 ? `${tenths(Math.floor((sum * 10) / n))}${unit}` : '–')
// 총투여량: 소수 셋째 자리까지(끝 0 뺌) · 천 단위 쉼표. 양 자료가 없으면 '–'
export const qtyText = (q: number | null) => (q === null ? '–' : q.toLocaleString('ko-KR', { maximumFractionDigits: 3 }))
// 1건당 ⌊q × 100 ÷ n⌋ ÷ 100(부동소수 셈이 99.999…로 내려가지 않게 아주 작은 값을 더한다). n = 0이면 '–'
export const perOneText = (q: number | null, n: number) => (q === null || n <= 0 ? '–' : qtyText(Math.floor((q * 100) / n + 1e-9) / 100))
export const countText = (n: number, unit = '건') => `${formatCount(n)}${unit}`

// 색 칸 단계: 표 안 0 아닌 값의 가장 작은 ~ 가장 큰을 다섯으로. 모두 같으면 3, 값 없음·0은 0
export function heatLevels(values: readonly (number | null)[]): (value: number | null) => number {
  const shown = values.filter((v): v is number => v !== null && v > 0)
  const low = Math.min(...shown)
  const high = Math.max(...shown)
  return (value) => {
    if (value === null || value <= 0) return 0
    if (high === low) return 3
    return 1 + Math.min(4, Math.floor(((value - low) / (high - low)) * 5))
  }
}

// ── 막대 줄 ──
export type Bar = {
  who: string
  tone: string // CAT_FILL 하나
  width: number // 0 ~ 100(%)
  value: ReactNode // 값 글(첫 값은 <b>)
  faint?: boolean // 분모 10 미만
}

const GRID_LINE = 'grid grid-cols-[160px_minmax(0,1fr)_96px] items-center gap-x-4 gap-y-1 border-b border-st-line py-2'
const GRID_CODE = 'grid grid-cols-[138px_minmax(0,1fr)_96px] items-center gap-x-4 gap-y-1 border-b border-dashed border-st-line py-2 last:border-b-0'
const BAR = 'grid grid-cols-[64px_minmax(0,1fr)_132px] items-center gap-x-2'
const DIFF = 'whitespace-nowrap text-right text-small text-st-ink-2'

// 값 글의 첫 값(굵게)
// 굵은 첫 값: 줄 높이는 값 글(text-caption 16px)과 같게, 흐린 줄(data-faint 안)에서는 흐리게(시안 .b.faint .v b)
export const Lead = ({ children }: { children: ReactNode }) => <b className="text-small/4 font-semibold text-st-ink in-data-faint:text-st-muted">{children}</b>

// 줄 이름 + 작은 덧글
export function LineName({ label, sub, code = false }: { label: string; sub?: string | null; code?: boolean }) {
  return (
    <span className={`min-w-0 wrap-anywhere text-small text-st-ink ${code ? 'font-medium' : 'font-semibold'}`}>
      <span data-label="">{label}</span>
      {sub && (
        <small data-sub="" className="block text-caption font-normal text-st-muted">
          {sub}
        </small>
      )}
    </span>
  )
}

function Bars({ bars }: { bars: readonly Bar[] }) {
  return (
    <div data-bars="" className="grid min-w-0 gap-1">
      {bars.map((bar, i) => (
        <div key={i} data-bar="" data-faint={bar.faint ? '' : undefined} className={BAR}>
          <span data-who="" className={`overflow-clip text-ellipsis whitespace-nowrap text-caption ${bar.faint ? 'text-st-muted' : 'text-st-ink-2'}`}>
            {bar.who}
          </span>
          <span aria-hidden="true" className="block h-2.5 overflow-clip rounded-control bg-canvas">
            <span data-fill="" className={`block h-full rounded-control ${bar.tone} ${bar.faint ? 'opacity-40' : ''}`} style={{ width: `${bar.width}%` }} />
          </span>
          <span data-value="" className={`whitespace-nowrap text-caption ${bar.faint ? 'text-st-muted' : 'text-st-ink-2'}`}>
            {bar.value}
          </span>
        </div>
      ))}
    </div>
  )
}

// 막대 줄 하나. head = 줄 이름(LineName이나 펼치기 단추), diff = 천분율 차이(null = '–', 'none' = 차이 칸을 비운다), children = 펼친 코드 줄
export function BarRow({
  kind = 'line',
  head,
  bars,
  diff,
  children,
}: {
  kind?: 'line' | 'code'
  head: ReactNode
  bars: readonly Bar[]
  diff: number | null | 'none'
  children?: ReactNode
}) {
  return (
    <div data-line={kind} className={kind === 'line' ? GRID_LINE : GRID_CODE}>
      {head}
      <Bars bars={bars} />
      <span data-diff="" className={DIFF}>
        {diff === 'none' ? null : diff === null ? (
          '–'
        ) : (
          <>
            차이 <b className="font-semibold text-st-ink">{tenths(diff)}%p</b>
          </>
        )}
      </span>
      {children}
    </div>
  )
}

// 막대 줄 묶음(위 선 하나)
export const BarList = ({ children }: { children: ReactNode }) => <div className="mt-2 border-t border-st-line">{children}</div>

// 펼친 코드 줄 자리: 들여 쓰고 왼쪽 2px 선
export const CodeList = ({ children }: { children: ReactNode }) => <div className="col-span-full mt-1 ml-5 border-l-2 border-st-line pl-3">{children}</div>

// ── 색 칸 표 ──
export type HeatCell = { main: string; sub: string; level: number }
export type HeatRow = { who: string; cells: readonly HeatCell[] }

export function HeatTable({ label, sub, columns, rows }: { label: string; sub?: string | null; columns: readonly string[]; rows: readonly HeatRow[] }) {
  return (
    <div data-heat="" className="mt-3">
      <h5 className="mb-1 text-small font-semibold text-st-ink">
        <span data-label="">{label}</span>
        {sub && (
          <small data-sub="" className="ml-1.5 text-caption font-normal text-st-muted">
            {sub}
          </small>
        )}
      </h5>
      <div className="overflow-x-auto">
        <table className="min-w-full border-separate border-spacing-0.75">
          <thead>
            <tr>
              <th />
              {columns.map((column) => (
                <th key={column} scope="col" className="px-1.5 py-1 text-center text-caption font-medium whitespace-nowrap text-st-muted">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                <th scope="row" className="w-21 text-left text-small font-normal whitespace-nowrap text-st-ink-2">
                  {row.who}
                </th>
                {row.cells.map((cell, j) => (
                  <td key={j} className={`h-8.5 min-w-16 rounded-control px-1.5 text-center text-small whitespace-nowrap ${HEAT_TONE[cell.level] ?? HEAT_TONE[0]}`}>
                    {cell.main}
                    <small className="block text-caption font-normal">{cell.sub}</small>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
