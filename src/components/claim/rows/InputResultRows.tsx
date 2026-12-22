import { ds } from '@/components/ui/classes'
import type { ExtraResult, InputResultLine } from '@/types/precheck'
import { dayLabel } from '../dateList'

// 입력 결과 줄(AC-018.4). 자료에 없는 진료는 이름 대신 날짜(모르면 달)다: 자리 채움 값은 여기 오지 않는다(AC-018.16). 줄은 props로만 받는다

const when = (line: InputResultLine) => (line.date ? dayLabel(line.date) : `${Number(line.month.slice(5))}월`)

/** 특정내역 · 상병 한 줄(specs/dx-input AC-18509.3): 넣음(비트 경고가 떴으면 그 말) · 이미 있음, 아니면 도우미가 준 까닭 */
function extraText({ kind, code, state, reason }: ExtraResult): string {
  const what = `${kind === 'note' ? '특정내역' : '상병'} ${code}`
  if (state === 'done') return `${what} 넣음${reason ? `: ${reason}` : ''}`
  if (state === 'already') return `${what} 이미 있음`
  return `${what} ${state === 'skip' ? '넣지 않음' : '확인 필요'}${reason ? `: ${reason}` : ''}`
}
const EXTRA_TONE: Record<ExtraResult['state'], string> = { done: 'text-ink', already: 'text-ink-2', skip: 'text-ink-2', check: 'text-negative' }

export function InputResultRows({ lines }: { lines: readonly InputResultLine[] }) {
  return (
    <ul className="flex list-none flex-col">
      {lines.map((line) => (
        <li key={line.key} className="flex flex-col gap-1 border-t border-line py-2">
          <span className="flex flex-wrap items-center gap-2">
            <span className="whitespace-nowrap text-small text-ink-2">{when(line)}</span>
            {line.name && <span className="whitespace-nowrap text-small font-semibold text-ink">{line.name}</span>}
            {line.previousMemo !== undefined && <span className={ds.chip.warning}>바꿈 (기존 메모 덮어씀)</span>}
            {line.retry && <span className={ds.chip.neutral}>다시 할 수 있음</span>}
          </span>
          {line.reason && <span className="text-small text-ink-2">{line.reason}</span>}
          {line.extras && line.extras.length > 0 && (
            <ul aria-label="특정내역 · 상병" className="flex list-none flex-wrap gap-x-4 gap-y-0.5 text-small">
              {line.extras.map((extra) => (
                <li key={`${extra.kind} ${extra.code}`} className={EXTRA_TONE[extra.state]}>
                  {extraText(extra)}
                </li>
              ))}
            </ul>
          )}
          {line.previousMemo !== undefined && (
            <div className="grid gap-2 md:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-0.5 rounded-control border border-line bg-canvas px-2 py-1.5 text-caption text-ink-2">
                <i className="font-medium not-italic text-muted">이전 메모 (기록에 남아 있어요)</i>
                <span className="whitespace-pre-wrap break-words">{line.previousMemo}</span>
              </div>
              <div className="flex min-w-0 flex-col gap-0.5 rounded-control border border-line bg-canvas px-2 py-1.5 text-caption text-ink-2">
                <i className="font-medium not-italic text-muted">넣은 메모</i>
                <span className="whitespace-pre-wrap break-words">{line.memo}</span>
              </div>
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
