import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { ds } from '@/components/ui/classes'
import { dayHead } from '@/lib/erp/text'
import { leftText } from './period'

const TITLE = '비트에서 읽는 중이에요'

/** 세는 중 상자(specs/erp-tab AC-11410.3, 시안 bit-loading). done = 다 센 날 수, dates = 세는 날(하나 이상) */
export function Working({ dates, done, onCancel }: { dates: readonly string[]; done: number; onCancel(): void }) {
  const total = dates.length
  return (
    <div className="grid max-w-140 gap-2 rounded-control border border-line px-5 py-4">
      <p className="flex items-center gap-2 text-body font-semibold text-ink">
        <ReadSpin />
        <span role="status">{TITLE}</span>
        <span className="ml-auto text-lead tabular-nums">{`${done}/${total}일`}</span>
      </p>
      <div role="progressbar" aria-label={TITLE} aria-valuemin={0} aria-valuenow={done} aria-valuemax={total} className="h-2 rounded-control bg-line">
        <div className="h-full rounded-control bg-accent" style={{ width: `${Math.round((done / total) * 100)}%` }} />
      </div>
      <p className="text-small text-ink-2">{`${dayHead(dates[Math.min(done, total - 1)])} 세는 중 · 남은 시간 약 ${leftText(total - done)}`}</p>
      <div>
        <button type="button" className={ds.button.secondarySmall} onClick={onCancel}>
          그만두기
        </button>
      </div>
    </div>
  )
}
