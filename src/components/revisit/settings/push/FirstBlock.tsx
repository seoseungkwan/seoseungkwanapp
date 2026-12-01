import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { atWeekText, comma, failLine, firstBatchLine, firstCounts, firstDoneTail, firstLead, firstProgress, REVISIT_TEXT } from '@/lib/revisit/text'
import { ActButton, Rich, Waiting } from './bits'
import type { FirstView } from './model'

// 처음 1년 상자 · 끝 줄(spec revisit-sync AC-9706.2 · AC-9706.3 · AC-9706.5 · 9절, 시안 firstBlock()).
// 숫자는 서버 기록(30초마다 · 묶음마다 다시 읽음)이라 다른 PC에서도 같은 상자다. 넣는 중만 [멈추기], 나머지(멈춤 · 오류 멈춤 · 기다림)는 [이어 넣기]

/** 처음 1년이 한 번도 시작하지 못했고 지금 돌지 않음(9절) */
const FIRST_WAITING = '처음 1년 넣기 기다림'
const WAITING_NOTE = '잠시 뒤 저절로 시작해요. 바로 하려면 [이어 넣기]를 눌러 주세요.'
/** 마지막 처음 1년이 오류로 끝났고 지금 돌지 않음(9절). 까닭은 9절 실패 까닭 표 */
const failedNote = (code: string) => `${failLine(code)}. [이어 넣기]를 누르거나 30분 뒤 저절로 이어 넣어요.`
const NOTE = 'text-caption text-muted'

export function FirstBlock(props: { view: FirstView; now: Date; canStop: boolean; canResume: boolean; onStop: () => void; onResume: () => void }) {
  const { view } = props
  if (view.state === 'done') {
    return (
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-positive">
          <Icon name="check" />
          {REVISIT_TEXT.firstDone}
        </span>
        <span>
          {view.finishedAt && <b className="font-semibold text-ink">{atWeekText(view.finishedAt)}</b>}
          {view.counts && firstDoneTail(view.counts)}
        </span>
      </p>
    )
  }
  const running = view.state === 'running'
  const n = view.numbers
  const title = running ? REVISIT_TEXT.firstRunning : view.state === 'waiting' ? FIRST_WAITING : REVISIT_TEXT.firstPaused
  const percent = n && n.planned > 0 ? Math.min(100, (n.sent / n.planned) * 100) : 0
  return (
    <div className="grid gap-2.5 rounded-float border border-line bg-canvas p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h4 className="text-body font-semibold text-ink">{title}</h4>
        {n && (
          <span className="text-small text-muted">
            <Rich parts={firstLead(view.from, view.to, n.planned)} />
          </span>
        )}
      </div>
      {n ? (
        <>
          <div
            role="progressbar"
            aria-label="처음 1년 넣기"
            aria-valuemin={0}
            aria-valuemax={n.planned}
            aria-valuenow={n.sent}
            className="h-2.5 overflow-clip rounded-full border border-line bg-surface"
          >
            <div className="h-full bg-accent" style={{ width: `${percent}%` }} />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-small">
            <b className="font-semibold text-ink">{firstProgress(n.sent, n.planned)}</b>
            <span className="text-caption text-muted">
              {running ? firstBatchLine(n.batchesDone, n.batchesTotal, n.startedAt, props.now) : `묶음 ${comma(n.batchesDone)} / ${comma(n.batchesTotal)}`}
            </span>
            <span aria-hidden="true" className="text-caption text-muted">
              ·
            </span>
            <span className="text-ink-2">{firstCounts(n.counts)}</span>
          </div>
        </>
      ) : (
        view.reading && (
          <p>
            <Waiting>{REVISIT_TEXT.reading}</Waiting>
          </p>
        )
      )}
      {view.state === 'failed' ? (
        <p className="text-small font-medium text-negative">{failedNote(view.code)}</p>
      ) : (
        <p className={NOTE}>{running ? REVISIT_TEXT.firstNote : view.state === 'waiting' ? WAITING_NOTE : REVISIT_TEXT.firstPausedNote}</p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {running ? (
          <ActButton on={props.canStop && !view.stopping} onPress={props.onStop} className={ds.button.secondarySmall} label="멈추기" />
        ) : (
          <ActButton on={props.canResume} onPress={props.onResume} className={ds.button.primarySmall} label="이어 넣기" />
        )}
      </div>
    </div>
  )
}
