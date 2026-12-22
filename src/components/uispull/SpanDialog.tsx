'use client'

import { useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { Dialog } from '@/components/consulting/parts/Dialog'
import { ds } from '@/components/ui/classes'
import { spanText } from '@/lib/erp/uisRuns'
import type { DateRange } from '@/types/dates'
import type { UisIndexBlob } from '@/types/uisPull'
import { Caution } from './parts'
import { firstSpan, LONG_DAYS, OLDEST_DAY, quickSpans, spanProblem } from './pick'
import type { PullHook } from './PullContext'

// 어느 기간을 불러올까요?(spec uis-helper AC-18112.2 · .3, 승인 시안 askSpan)

export type SpanDialogProps = {
  today: string
  /** 통계가 지금 보는 기간. 대시보드면 null */
  view: DateRange | null
  index: UisIndexBlob | null
  count: PullHook['count']
  onStart(span: DateRange, again: boolean): void
  onClose(): void
}

export function SpanDialog({ today, view, index, count, onStart, onClose }: SpanDialogProps) {
  const [span, setSpan] = useState(() => firstSpan({ today, view, index }))
  const [again, setAgain] = useState(false)
  const problem = spanProblem(span, today)
  const days = problem === null ? count(span, again) : { all: 0, old: 0, fresh: 0 }
  const show = problem === null && days.all > 0 && days.fresh === 0
  const day = (name: string, key: 'from' | 'to') => (
    <label className={ds.field}>
      <span className={ds.label}>{name}</span>
      <input type="date" min={OLDEST_DAY} max={today} value={span[key]} onChange={(event) => setSpan({ ...span, [key]: event.target.value })} className={ds.input.replace('w-full', 'w-44')} />
    </label>
  )

  return (
    <Dialog
      title="어느 기간을 불러올까요?"
      onClose={onClose}
      footer={
        <button type="button" className={ds.button.primary} disabled={problem !== null || days.all === 0} onClick={() => onStart(span, again)}>
          {!show && <Icon name="reload" className="shrink-0" />}
          {show ? '이 기간 보기' : '불러오기 시작'}
        </button>
      }
    >
      <div className="flex flex-wrap gap-1.5">
        {quickSpans({ today, view, index }).map(([name, quick]) => (
          <button
            key={name}
            type="button"
            aria-pressed={quick.from === span.from && quick.to === span.to}
            onClick={() => setSpan({ from: quick.from, to: quick.to })}
            className={`${ds.button.compact} aria-pressed:border-accent aria-pressed:text-accent`}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="flex items-end gap-2">
        {day('시작 날짜', 'from')}
        <span className="pb-2.5 text-small text-ink-2">~</span>
        {day('끝 날짜', 'to')}
      </div>
      {problem !== null ? (
        <p role="alert" className="text-body font-medium text-negative">
          {problem}
        </p>
      ) : days.all === 0 ? (
        <p className={ds.insight}>진료한 날이 없는 기간이에요.</p>
      ) : (
        <div className={ds.insight}>
          <p className="font-semibold">{spanText(span, today)}</p>
          <p>
            {[`진료한 날 ${days.all}일`, days.old > 0 && `이미 불러온 날 ${days.old}일은 빼고`, days.fresh > 0 ? `새로 받을 날 ${days.fresh}일` : '새로 받을 날이 없어요. 바로 볼 수 있어요.']
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      )}
      {days.fresh > LONG_DAYS && <Caution icon="clock">기간이 길어서 오래 걸려요. 진료가 끝난 뒤에 눌러 주세요. 중간에 멈춰도 다음에 이어서 받을 수 있어요.</Caution>}
      {index !== null && Object.keys(index.months).length > 0 && (
        <label className="flex cursor-pointer items-center gap-2 text-body text-ink">
          <input type="checkbox" checked={again} onChange={(event) => setAgain(event.target.checked)} className={`m-0 size-4 cursor-pointer accent-accent ${ds.focusRing}`} />
          이미 불러온 날도 다시 받기
          <span className="text-small text-ink-2">의사랑 숫자를 고쳤을 때만</span>
        </label>
      )}
      <p className={ds.help}>불러오는 동안에는 이 PC를 쓸 수 없어요. 매출 표는 의사랑에서 하루씩만 받을 수 있어서 기간이 길수록 오래 걸려요.</p>
    </Dialog>
  )
}
