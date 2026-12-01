import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { RunProgress } from '@/components/revisit/run/runRevisit'
import { doneTail, failLine, REVISIT_TEXT, runningLine } from '@/lib/revisit/text'
import { ActButton, Waiting } from './bits'
import type { RunLine } from './model'

// [지금 넣기] · 넣는 중 줄 · 끝 줄(spec revisit-sync AC-9705.3 · AC-9705.4 · 9절, 시안 runActs()).
// 리비짓 환자 목록 링크는 환자 값 없는 주소 하나(9절)다

export const REVISIT_HOME = 'https://re-visit.kr'

function Line({ line }: { line: RunLine }) {
  if (line.kind === 'done') {
    return (
      <p className="text-small text-ink-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-positive">
          <Icon name="check" />
          {REVISIT_TEXT.done}
        </span>
        {doneTail(line.at, line.counts)}
      </p>
    )
  }
  if (line.kind === 'fail') return <p className="text-small font-medium text-negative">{failLine(line.code)}</p>
  return <p className="text-small text-ink-2">{REVISIT_TEXT.busy}</p>
}

/** running = 이 화면이 [지금 넣기]로 넣는 중(progress는 넣기 차례가 준 숫자, 미리 세기 전이면 null) */
export function RunActions(props: { can: boolean; hint: string; running: { progress: RunProgress | null } | null; line: RunLine | null; onRun: () => void }) {
  const { running, line } = props
  const counted = running?.progress?.phase === 'push' ? running.progress : null
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <ActButton on={props.can && running === null} onPress={props.onRun} className={ds.button.primary} icon="upload" label="지금 넣기" />
        <span className="text-caption text-muted">{props.hint}</span>
        <span aria-hidden="true" className="flex-1" />
        <a href={REVISIT_HOME} target="_blank" rel="noopener noreferrer" className={ds.textButton}>
          <Icon name="external" size={14} />
          리비짓 환자 목록 열기
        </a>
      </div>
      <div role="status">
        {running ? (
          <p>
            <Waiting>{runningLine(counted)}</Waiting>
          </p>
        ) : (
          line && <Line line={line} />
        )}
      </div>
    </div>
  )
}
