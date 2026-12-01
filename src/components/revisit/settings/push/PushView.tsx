import { ErrorCard } from '@/components/common/ErrorCard'
import { isErrorCode } from '@/lib/errors'
import { REVISIT_TEXT } from '@/lib/revisit/text'
import type { RevisitSyncApi } from '../useRevisitSync'
import { Waiting } from './bits'
import { ErrorBox, OldBox } from './ErrorBox'
import { FirstBlock } from './FirstBlock'
import { KeySteps, LINK_WAIT } from './KeySteps'
import { firstViewOf, lastOkRun, layoutOf, nowState, sideOf } from './model'
import { PrivacyNote } from './PrivacyNote'
import { RunActions } from './RunActions'
import { RunRecords } from './RunRecords'
import { LastRun, RunTiles } from './RunTiles'
import { NoKeyBand, OldBand, StatusBand } from './StatusBand'
import { WhenCard } from './WhenCard'

// '넣기' 화면(spec revisit-sync design.md 3-8 PushView, 시안 nokeyView() · pushView()). 차례:
// - 열쇠 아직: 띠 → 알림 줄 → 차례 넷(AC-9703.1 · AC-9703.5)
// - 옛 판(넣는 PC 없음): 띠 → 노란 상자 → '아직 넣지 않았어요.' → [지금 넣기](막힘) → 카드(접힘)(AC-9704.4)
// - 넣는 PC 있음: 띠 → 멈춤 상자 → 마지막 넣기 줄 · 네 칸(처음 1년 끝난 뒤) → 처음 1년 → [지금 넣기] → 최근 기록 → 카드 → 알림 줄(멈춤 오류가 없을 때)
// 넣는 PC가 아니거나 보는 중이거나 다른 일을 하는 중이면 단추는 aria-disabled다(AC-9704.7 · AC-9701.3)

export function PushView({ sync }: { sync: RevisitSyncApi }) {
  const { plan, runs, pc, readOnly, busy, local } = sync
  const layout = layoutOf(plan, pc)
  const side = sideOf(plan, pc)
  const actionsOn = side === 'this' && !readOnly && busy === null
  const run = nowState({ layout, side, readOnly, busy: busy !== null, plan })
  const notice = sync.actionError === null ? null : <ErrorCard code={isErrorCode(sync.actionError) ? sync.actionError : 'E-BRIDGE-REJECTED'} />

  if (layout === 'nokey') {
    return (
      <>
        <NoKeyBand />
        <PrivacyNote />
        <KeySteps canLink={pc.state === 'ready' && !readOnly && busy === null} waiting={busy === 'link'} onLink={sync.link} notice={notice} />
      </>
    )
  }

  if (layout === 'old' && pc.state === 'old') {
    return (
      <>
        <OldBand helperVersion={pc.helperVersion} />
        <OldBox pc={pc} />
        <p className="text-small text-ink-2">{REVISIT_TEXT.notYet}</p>
        <RunActions can={run.can} hint={run.hint} running={null} line={null} onRun={sync.runNow} />
        {plan && <WhenCard plan={plan} open={false} readOnly={readOnly} onSave={sync.saveSchedule} />}
      </>
    )
  }

  if (plan === null) return null
  const first = firstViewOf(plan, runs, local, sync.now)
  const firstDone = first.state === 'done'
  // 띠 끝 ' · 처음 1년 넣는 중'과 [멈추기]는 처음 1년이 실제로 돌 때만(9절)
  const firstRunning = first.state === 'running'
  const last = lastOkRun(runs)
  // [멈추기]: 이 화면이 넣는 처음 1년이면 언제든(멈추는 중 말고), 뒤에서 도는 처음 1년이면 다른 일이 없을 때
  const canStop = side === 'this' && !readOnly && (local?.kind === 'first' ? !local.stopping : busy === null && firstRunning)
  return (
    <>
      <StatusBand plan={plan} side={side} firstRunning={firstRunning} actionsOn={actionsOn} onPing={sync.ping} onLink={sync.link} />
      {busy === 'link' && (
        <p>
          <Waiting>{LINK_WAIT}</Waiting>
        </p>
      )}
      {notice}
      <ErrorBox plan={plan} actionsOn={actionsOn} onPing={sync.ping} onLink={sync.link} />
      {firstDone && <LastRun runs={runs} />}
      {firstDone && last && <RunTiles counts={last.counts} />}
      <FirstBlock view={first} now={sync.now} canStop={canStop} canResume={actionsOn} onStop={sync.stopFirst} onResume={sync.resumeFirst} />
      <RunActions
        can={run.can}
        hint={run.hint}
        running={local?.kind === 'manual' ? { progress: local.progress } : null}
        line={sync.line}
        onRun={sync.runNow}
      />
      {runs.length > 0 && <RunRecords runs={runs} today={plan.today} />}
      <WhenCard plan={plan} open={firstDone && plan.stopError === null} readOnly={readOnly} onSave={sync.saveSchedule} />
      {plan.stopError === null && <PrivacyNote />}
    </>
  )
}
