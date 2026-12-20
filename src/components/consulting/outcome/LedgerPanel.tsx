'use client'

import { useState } from 'react'
import { yearMonth } from '@/components/stats/sections/parts'
import { ds } from '@/components/ui/classes'
import { wonShort } from '@/lib/consulting/metrics'
import type { Ledger, LedgerMonth } from '@/lib/consulting/outcome'
import type { ConsultTask, Saving } from '@/types/consulting'
import { Empty, Panel, SubTitle } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'
import { useMore } from './bits'

// 달마다 쌓인 금액(AC-13218.4). 실제 절감(사람이 적은 금액)과 추정 효과(셈)는 모양과 글자로 가르고, 더한 값은 어디에도 만들지 않는다

const SHOWN_MONTHS = 12

type Props = {
  ledger: Ledger
  savings: readonly Saving[]
  tasks: readonly ConsultTask[]
  /** 전체를 볼 때만 의원 이름 칸 */
  nameOf: ((id: string) => string) | null
  /** 작년 숫자를 아직 읽는 중 */
  busy: boolean
  onAdd: (() => void) | null
  onEdit: (saving: Saving) => void
}

export function LedgerPanel({ ledger, savings, tasks, nameOf, busy, onAdd, onEdit }: Props) {
  const [open, setOpen] = useState(false)
  const { months, notes } = ledger
  const rows = [...savings].sort((a, b) => (a.month < b.month ? 1 : a.month > b.month ? -1 : 0))
  const { shown, more } = useMore(rows, 12)
  return (
    <Panel
      title="달마다 쌓인 금액"
      desc="실제 절감은 사람이 확인해 적은 금액, 추정 효과는 시행 전후로 어림한 금액이에요"
      action={
        onAdd ? (
          <button type="button" onClick={onAdd} className={ds.button.secondarySmall}>
            절감액 적기
          </button>
        ) : null
      }
    >
      {months.length === 0 ? (
        <Empty title="아직 쌓인 금액이 없어요" text="과제마다 달마다 아낀 금액을 적거나, 기준 지표와 시행일이 있는 과제의 시행 전후가 모이면 여기에 쌓여요." />
      ) : (
        <>
          <Chart months={months.slice(-SHOWN_MONTHS)} />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" aria-expanded={open} onClick={() => setOpen((now) => !now)} className={ds.button.ghostSmall}>
              {open ? '달마다 숫자 접기' : '달마다 숫자 보기'}
            </button>
            {months.length > SHOWN_MONTHS ? <span className="text-small text-st-muted">그림은 최근 {SHOWN_MONTHS}달이에요</span> : null}
            {busy ? (
              <span aria-busy="true" className="text-small text-st-muted">
                작년 숫자를 이어서 읽는 중이에요. 다 읽으면 추정이 조금 달라질 수 있어요
              </span>
            ) : null}
          </div>
          {open ? (
            <ScreenTable
              caption="달마다 쌓인 실제 절감과 추정 효과"
              head={['달', { name: '그 달 실제 절감', num: true }, { name: '실제 절감 누적', num: true }, { name: '그 달 추정 효과', num: true }, { name: '추정 효과 누적', num: true }]}
              rows={[...months].reverse().map((m) => ({ key: m.month, cells: [yearMonth(m.month), wonShort(m.actual), wonShort(m.actualSum), wonShort(m.estimate), wonShort(m.estimateSum)] }))}
            />
          ) : null}
        </>
      )}
      <div className="mt-3 grid gap-1 text-small text-st-muted">
        {notes.map((note) => (
          <p key={note}>{note}.</p>
        ))}
      </div>
      {rows.length > 0 ? (
        <div className="mt-4 border-t border-st-line pt-4">
          <SubTitle>적어 둔 절감액</SubTitle>
          <div className="mt-2">
            <ScreenTable
              caption="적어 둔 절감액"
              head={['달', ...(nameOf ? ['의원'] : []), '과제', { name: '실제 절감', num: true }, '메모', { name: '고치기', hidden: true }]}
              rows={shown.map((s) => ({
                key: `${s.taskId}|${s.month}`,
                cells: [
                  yearMonth(s.month),
                  ...(nameOf ? [nameOf(s.clinicId)] : []),
                  tasks.find((t) => t.id === s.taskId)?.title ?? '–',
                  wonShort(s.amount),
                  s.note ?? '',
                  <span key="edit" className="flex justify-end">
                    <button type="button" onClick={() => onEdit(s)} className={ds.button.ghostSmall}>
                      고치기
                    </button>
                  </span>,
                ],
              }))}
            />
            {more}
          </div>
        </div>
      ) : null}
    </Panel>
  )
}

const ACTUAL = 'bg-accent'
const ESTIMATE = 'border-2 border-dashed border-accent bg-surface'

/** 월별 누적: 달마다 채운 막대(실제)와 점선 막대(추정) 둘. 같은 눈금이지만 쌓아 올리지 않는다(더한 값처럼 보이지 않게) */
function Chart({ months }: { months: readonly LedgerMonth[] }) {
  const values = months.flatMap((m) => [m.actualSum, m.estimateSum])
  const [top, low] = [Math.max(0, ...values), Math.min(0, ...values)]
  const span = top - low || 1
  const zero = (top / span) * 100 // 0 줄이 위에서 몇 %
  const last = months[months.length - 1]
  const bar = (value: number) => ({ height: `${(Math.abs(value) / span) * 100}%`, ...(value >= 0 ? { bottom: `${100 - zero}%` } : { top: `${zero}%` }) })
  return (
    <figure>
      <figcaption className="mb-4 flex flex-wrap gap-x-6 gap-y-1 text-small text-st-ink-2">
        <span className="inline-flex items-center gap-2">
          <i aria-hidden="true" className={`h-3 w-5 ${ACTUAL}`} />
          채운 막대 · 실제 절감 누적 <b className="font-semibold text-st-ink tabular-nums">{wonShort(last.actualSum)}</b>
        </span>
        <span className="inline-flex items-center gap-2">
          <i aria-hidden="true" className={`h-3 w-5 ${ESTIMATE}`} />
          점선 막대 · 추정 효과 누적 <b className="font-semibold text-st-ink tabular-nums">{wonShort(last.estimateSum)}</b>
        </span>
      </figcaption>
      <div role="img" aria-label={`${yearMonth(months[0].month)}부터 ${yearMonth(last.month)}까지 월별 누적 그림. 숫자는 달마다 숫자 보기에 있어요`} className="flex gap-3">
        <div className="relative h-40 w-24 shrink-0 text-right text-caption text-st-muted tabular-nums">
          {top > 0 ? <span className="absolute top-0 right-0 -translate-y-1/2">{wonShort(top)}</span> : null}
          <span className="absolute right-0 -translate-y-1/2" style={{ top: `${zero}%` }}>
            0
          </span>
          {low < 0 ? <span className="absolute right-0 bottom-0 translate-y-1/2">{wonShort(low)}</span> : null}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative flex h-40">
            {top > 0 ? <span className="absolute inset-x-0 top-0 h-px bg-st-line" /> : null}
            {months.map((m) => (
              <div key={m.month} title={`${yearMonth(m.month)} · 실제 절감 누적 ${wonShort(m.actualSum)} · 추정 효과 누적 ${wonShort(m.estimateSum)}`} className="relative flex min-w-0 flex-1 justify-center gap-1 hover:bg-st-canvas">
                <span className="relative h-full w-5">
                  <span data-testid="bar-actual" className={`absolute inset-x-0 ${ACTUAL}`} style={bar(m.actualSum)} />
                </span>
                <span className="relative h-full w-5">
                  <span data-testid="bar-estimate" className={`absolute inset-x-0 ${m.estimateSum === 0 ? '' : ESTIMATE}`} style={bar(m.estimateSum)} />
                </span>
              </div>
            ))}
            <span className="absolute inset-x-0 h-px bg-line-strong" style={{ top: `${zero}%` }} />
          </div>
          <div className="mt-2 flex text-caption text-st-muted">
            {months.map((m, i) => (
              <span key={m.month} className="min-w-0 flex-1 text-center">
                {i === 0 || m.month.endsWith('-01') ? yearMonth(m.month) : `${Number(m.month.slice(5))}월`}
              </span>
            ))}
          </div>
        </div>
      </div>
    </figure>
  )
}
