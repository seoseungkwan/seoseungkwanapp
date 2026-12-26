'use client'

import { useMemo, useState } from 'react'
import { comparePeriod, type Span } from '@/components/admin/compare/stats/period'
import { rxKeyOf } from '@/components/stats/board/GroupBlock'
import { itemById } from '@/components/stats/board/registry'
import { pack, type PackKind } from '@/components/stats/board/pack'
import { makeRenderCard } from '@/components/stats/board/renderCard'
import { addDays, addMonths, monthOf } from '@/lib/analytics/dates'
import { rangeText } from '@/lib/consulting/period'
import type { Clinic } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import type { BoardCtx, BoardItem, BoardTabId, ItemId, RxPick } from '@/types/statsBoard'
import { Loading, Retry } from './parts/LoadState'
import { useConsulting } from './provider'
import { MONTHLY_CARDS, useClinicBoard } from './useClinicBoard'

// 다른 의원의 통계 카드 몇 장(spec consulting REQ-13209 AC-13209.5, design.md §16). 통계 탭과 같은 카드(makeRenderCard)와 같은 줄 짓기(pack)다.
// 카드는 통계 저장본이 있는 기간(달 · 최근 7 · 30 · 90일 · 12달 · 올해)으로만 그린다 → 다른 기간이면 spanFor가 끝날이 든 달로 바꾼다

const KINDS = ['q7d', 'q30d', 'q90d', 'q12m', 'ytd'] as const
export function spanFor(range: DateRange, today: string): { span: Span; exact: boolean } {
  const same = (span: Span) => {
    const is = comparePeriod(span, today).range
    return is.from === range.from && is.to === range.to
  }
  for (const kind of KINDS) if (same({ kind })) return { span: { kind }, exact: true }
  const month: Span = { kind: 'month', month: monthOf(range.to) }
  const { from, to } = comparePeriod(month, today).range
  // 이번 달은 저장본이 어제까지든 오늘까지든 같은 달 저장본이다
  if (from === range.from && (to === range.to || monthOf(today) === month.month)) return { span: month, exact: true }
  // 열 달 넘는 긴 기간이 이번 달이나 지난달에 끝나면 '최근 12달' 저장본이 가장 가깝다
  const long = addDays(range.from, 300) <= range.to && addMonths(monthOf(today), -1) <= monthOf(range.to)
  if (long) return { span: { kind: 'q12m' }, exact: false }
  return { span: month, exact: false }
}

const ROW_COLS: Readonly<Record<PackKind, string>> = {
  s3: 'grid-cols-3 not-print:max-lg:grid-cols-2 not-print:max-md:grid-cols-1',
  s4: 'grid-cols-4 not-print:max-lg:grid-cols-2 not-print:max-md:grid-cols-1',
  m2: 'grid-cols-2 not-print:max-md:grid-cols-1',
  full: 'grid-cols-1',
}

type Props = {
  clinic: Clinic | { id: string; name: string; own: boolean; region: string }
  tab: BoardTabId
  ids: readonly ItemId[]
  /** 주지 않으면 고른 기간(spanFor) */
  span?: Span
  /** 원장님 한 분(통계 저장본의 원장님 코드) */
  doc?: string | null
  /** 치료 묶음 하나로 거르기. 거를 수 없는 카드는 통계 탭처럼 흐리게 그린다 */
  rx?: RxPick
}

const ALL_RX: RxPick = { kind: 'all' }

export function BoardCards({ clinic, tab, ids, span, doc = null, rx = ALL_RX }: Props) {
  const { today, period } = useConsulting()
  const [toast, setToast] = useState<string | null>(null)
  const picked = useMemo(() => (span ? { span, exact: true } : spanFor(period.range, today)), [span, period.range, today])
  const clinics = useMemo(() => [clinic as Clinic], [clinic])
  const stats = useClinicBoard(clinics, tab, picked.span)
  const state = stats.byId[clinic.id]
  const data = state?.kind === 'ready' ? state.data : null
  const source = state?.kind === 'ready' ? state.saved : null
  const renderCard = useMemo(() => (data === null ? null : makeRenderCard({ data, items: [], readOnly: true, onToast: setToast })), [data])
  const ctx = useMemo((): BoardCtx => ({ doc, rx, cmp: period.compare.kind === 'yoy' ? 'yoy' : 'prev' }), [doc, rx, period.compare.kind])

  const all = ids.map(itemById).filter((item): item is BoardItem => item !== undefined)
  const items = doc === null ? all : all.filter((item) => !MONTHLY_CARDS.includes(item.id))
  if (state?.kind === 'failed') return <Retry onRetry={stats.retry} />
  if (stats.status === 'missing') return <p className="text-small text-st-ink-2">통계 카드를 읽는 서버 함수가 아직 없어 카드를 그리지 못해요.</p>
  if (data === null || renderCard === null) return <Loading text="통계 카드를 불러오는 중이에요" />
  const notes = [
    picked.exact ? null : `통계 카드는 저장된 기간으로만 그려요. 고른 기간 대신 ${rangeText(comparePeriod(picked.span, today).range)} 숫자예요.`,
    items.length < all.length ? '달마다 흐름을 쓰는 카드는 원장님 한 분으로는 볼 수 없어 숨겼어요.' : null,
    source === 'uisarang' ? '의사랑을 쓰는 의원이라 엑셀로 올린 숫자만 있어요. 일부 카드는 비어 있어요.' : null,
    source === 'none' ? '이 기간 통계가 아직 저장되지 않았어요. 그 의원에서 통계 탭을 한 번 열면 저장돼요. 그때까지 일부 카드는 비어 있어요.' : null,
    source === 'old' ? '열두 달보다 오래된 달은 통계를 저장해 두지 않아 일부 카드가 비어 있어요.' : null,
  ].filter((note) => note !== null)
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {notes.map((note) => (
        <p key={note} className="text-small text-st-muted">
          {note}
        </p>
      ))}
      {pack(items).map((row) => (
        <div key={row.items.map((item) => item.id).join()} className={`grid gap-4 ${ROW_COLS[row.kind]}`}>
          {row.items.map((item) => (
            <div key={`${item.id}|${doc ?? ''}|${ctx.cmp}|${rxKeyOf(rx)}`} className="grid min-w-0">
              {renderCard(item, ctx, 'stats')}
            </div>
          ))}
        </div>
      ))}
      <p role="status" className={toast === null ? 'sr-only' : 'text-small text-st-ink-2'}>
        {toast}
      </p>
    </div>
  )
}
