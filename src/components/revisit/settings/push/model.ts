import type { RunOutcome, RunProgress } from '@/components/revisit/run/runRevisit'
import { windowFor } from '@/lib/revisit/schedule'
import { sentOf } from '@/lib/revisit/text'
import type { RevisitCounts, RevisitPlan, RevisitRun, RevisitStatus } from '@/types/revisit'

// 넣기 화면 고르기(spec revisit-sync design.md 3-8 · 9절, TASK-15). 서버 계획 · 기록과 이 PC 답(숫자 · 참거짓 · 짧은 글자)만 받아
// 어느 화면인지, 넣는 PC가 이 PC인지, 마지막 넣기, 처음 1년 상자, [지금 넣기] 켜짐 · 옆 글, 끝 줄을 고른다. 환자 값은 없다(AC-9719.2)

/** 이 PC 도우미(hello · revisit.status). checking = 아직 묻는 중, none = 확장 · 도우미 없음 · 물을 수 없음 · 보는 중 */
export type PcInfo =
  | { state: 'checking' }
  | { state: 'none' }
  | { state: 'old'; helper: boolean; extension: boolean; helperVersion: string | null; extensionVersion: string | null }
  | { state: 'ready'; status: RevisitStatus }
export type OldPc = Extract<PcInfo, { state: 'old' }>

/** nokey = 서버에 넣는 PC 없음(AC-9703.1) · old = 넣는 PC 없음 + 이 PC 옛 판(AC-9704.4) · linked = 넣는 PC 있음 */
export type Layout = 'nokey' | 'old' | 'linked'
/** 넣는 PC가 이 PC인가(AC-9704.1 · AC-9704.7) */
export type Side = 'this' | 'other'

/** 이 화면이 돌리는 넣기([지금 넣기] · 처음 1년). progress는 넣기 차례가 준 숫자 */
export type LocalRun = { kind: 'manual' | 'first'; startedAt: string; progress: RunProgress | null; stopping: boolean }

/** [지금 넣기] 아래 끝 줄 */
export type RunLine = { kind: 'done'; at: string; counts: RevisitCounts } | { kind: 'fail'; code: string } | { kind: 'busy' }

/** 처음 1년 상자 숫자(서버 기록) */
export type FirstNumbers = { planned: number; sent: number; batchesDone: number; batchesTotal: number; startedAt: string; counts: RevisitCounts }
type FirstBox = { from: string; to: string; numbers: FirstNumbers | null; reading: boolean; stopping: boolean }
/**
 * 처음 1년 상자 · 끝 줄. running = 실제로 넣는 중(이 화면 넣기 · 3분 안에 소식이 온 끝나지 않은 기록) · paused = 멈춘 날 있음 ·
 * failed = 돌지 않고 마지막 처음 1년 기록이 오류로 끝남(code) · waiting = 돌지 않고 한 번도 시작하지 못함(또는 소식이 끊긴 기록)
 */
export type FirstView =
  | { state: 'done'; finishedAt: string | null; counts: RevisitCounts | null }
  | ({ state: 'running' | 'paused' | 'waiting' } & FirstBox)
  | ({ state: 'failed'; code: string } & FirstBox)

/** 끝나지 않은 기록의 소식이 이보다 오래면 넣는 중이 아니다(서버 잡기와 같은 3분) */
export const LIVE_BEAT_MS = 3 * 60_000

export function layoutOf(plan: RevisitPlan | null, pc: PcInfo): Layout {
  if (plan !== null && plan.pcTag !== null) return 'linked'
  return pc.state === 'old' ? 'old' : 'nokey'
}

/** 이 PC revisit.status의 pcTag = 서버 pc_tag면 이 PC. 아직 묻는 중이거나 넣는 PC가 없으면 null */
export function sideOf(plan: RevisitPlan | null, pc: PcInfo): Side | null {
  if (plan === null || plan.pcTag === null || pc.state === 'checking') return null
  return pc.state === 'ready' && pc.status.hasKey && pc.status.pcTag === plan.pcTag ? 'this' : 'other'
}

const finishedOk = (r: RevisitRun) => r.finishedAt !== null && r.error === null

/** 마지막 넣기(AC-9705.1): 새것부터 보아 끝났고 오류가 없는 첫 기록 */
export function lastOkRun(runs: readonly RevisitRun[]): RevisitRun | null {
  return runs.find(finishedOk) ?? null
}

/** 마지막 넣기 뒤(더 새로) 오류로 끝난 넣기가 있나(AC-9705.1 칩 '그 뒤로 못 넣음') */
export function failedAfter(runs: readonly RevisitRun[]): boolean {
  const at = runs.findIndex(finishedOk)
  return at > 0 && runs.slice(0, at).some((r) => r.finishedAt !== null && r.error !== null)
}

/** 꼬리표 id별 붙은 분 수(AC-9708.1): 마지막 끝난 넣기(오류 없음)의 것. 없으면 null */
export function tagCountsOf(runs: readonly RevisitRun[]): Record<string, number> | null {
  return lastOkRun(runs)?.tagCounts ?? null
}

/** 처음 1년 상자 · 끝 줄(AC-9706.2 · AC-9706.3 · AC-9706.5 · 9절). now = 기록을 읽은 때(소식이 3분 안에 왔는지 견준다) */
export function firstViewOf(plan: RevisitPlan, runs: readonly RevisitRun[], local: LocalRun | null, now: Date): FirstView {
  if (plan.firstState === 'done') {
    const record = runs.find((r) => r.kind === 'first' && finishedOk(r) && !r.stopped)
    return { state: 'done', finishedAt: plan.firstFinishedAt, counts: record?.counts ?? null }
  }
  const window = plan.firstFrom !== null && plan.firstTo !== null ? { from: plan.firstFrom, to: plan.firstTo } : windowFor('first', plan, plan.today)
  const from = window?.from ?? plan.today
  const to = window?.to ?? plan.today
  // 이번 기간의 처음 1년 기록(오류로 끝난 줄은 쓰지 않음 — 다음 잡기가 새 줄)
  const record = runs.find((r) => r.kind === 'first' && r.error === null && r.from === from && r.to === to)
  const numbers: FirstNumbers | null =
    record && record.planned !== null && record.batchesTotal !== null
      ? {
          planned: record.planned,
          sent: sentOf(record.counts),
          batchesDone: record.batchesDone,
          batchesTotal: record.batchesTotal,
          startedAt: record.startedAt,
          counts: record.counts,
        }
      : null
  const mine = local?.kind === 'first' ? local : null
  const box: FirstBox = { from, to, numbers, reading: mine !== null && numbers === null, stopping: mine?.stopping ?? false }
  if (mine !== null) return { state: 'running', ...box }
  if (plan.firstPausedOn !== null) return { state: 'paused', ...box }
  // 다른 탭 · 다른 PC가 넣는 중: 끝나지 않았고 3분 안에 소식이 온 처음 1년 기록
  const live = runs.some((r) => r.kind === 'first' && r.finishedAt === null && now.getTime() - Date.parse(r.beatAt) < LIVE_BEAT_MS)
  if (live) return { state: 'running', ...box }
  // 지금 돌지 않는다(9절): 마지막 처음 1년 기록이 오류로 끝났으면 오류 멈춤, 아니면 기다림(저절로 · [이어 넣기])
  const last = runs.find((r) => r.kind === 'first')
  if (last !== undefined && last.finishedAt !== null && last.error !== null) return { state: 'failed', code: last.error, ...box }
  return { state: 'waiting', ...box }
}

const NOW_HINT = {
  ok: '오늘 지금까지 온 분 + 꼬리표가 바뀐 분을 바로 넣어요',
  old: '도우미를 업데이트하고 열쇠를 넣으면 쓸 수 있어요',
  stopped: '오류를 고치면 쓸 수 있어요',
  first: '처음 1년 넣기가 끝나면 쓸 수 있어요',
  other: '넣는 PC에서 누를 수 있어요',
} as const

/** [지금 넣기] 켜짐 · 옆 글(AC-9705.3 · 9절). 보는 중이거나 다른 일을 하는 중이면 글은 두고 막는다 */
export function nowState(a: { layout: Layout; side: Side | null; readOnly: boolean; busy: boolean; plan: RevisitPlan | null }): { can: boolean; hint: string } {
  if (a.layout === 'old') return { can: false, hint: NOW_HINT.old }
  if (a.plan === null || a.layout === 'nokey') return { can: false, hint: NOW_HINT.other }
  if (a.plan.stopError !== null) return { can: false, hint: NOW_HINT.stopped }
  if (a.plan.firstState !== 'done') return { can: false, hint: NOW_HINT.first }
  if (a.side !== 'this') return { can: false, hint: NOW_HINT.other }
  return { can: !a.readOnly && !a.busy, hint: NOW_HINT.ok }
}

/** 넣기 끝 → 끝 줄(AC-9705.4 · 9절). 처음 1년이 끝나거나 멈추면 줄이 없다(상자 · 끝 줄이 보인다) */
export function outcomeLine(o: RunOutcome, kind: LocalRun['kind'], at: string): RunLine | null {
  switch (o.state) {
    case 'done':
      if (o.error !== null) return { kind: 'fail', code: o.error }
      return o.stopped || kind === 'first' ? null : { kind: 'done', at, counts: o.counts }
    case 'error':
    case 'halted':
      return { kind: 'fail', code: o.code }
    case 'nokey':
      return { kind: 'fail', code: 'E-REVISIT-NOKEY' }
    case 'old':
      return { kind: 'fail', code: o.helper ? 'E-HELPER-OLD' : 'E-EXT-OLD' }
    case 'no-helper':
      return { kind: 'fail', code: 'E-HELPER-MISSING' }
    case 'busy':
    case 'lane-busy':
      return { kind: 'busy' }
    default:
      return null
  }
}
