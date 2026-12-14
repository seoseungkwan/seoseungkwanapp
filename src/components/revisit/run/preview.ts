import type { InjectionItem } from '@/types/patients'
import type { RevisitRxGroup, RevisitTagDraft } from '@/types/revisit'
import { helloGate, loadRevisitWorker, workerTalk, type RevisitLane, type WorkerTalk } from './runRevisit'

// 꼬리표 편집기 '지금 이 조건에 맞는 분 n명'(spec revisit-sync AC-9708.6, design.md 3-6 preview.ts, TASK-12).
// 처음 count 때 한 번만 통로 · revisit Worker를 열어 넣기와 같은 차례로 싣고(store.load → plan → 조각 → lastvisit, 넣기 없음)
// 규칙마다 Worker에 count 하나를 묻는다. 화면이 받는 것은 숫자 하나뿐이다(AC-9719.2).
// 도우미 · 확장이 없거나 옛 판이거나 싣기 · 세기가 실패하면 null(화면은 '저장하면 다음 넣기 때 리비짓에 붙여요'만, 9절).
// 싣기가 한 번 실패하면 다시 싣지 않는다(편집기를 다시 열면 새로 연다). 던지지 않는다

export type PreviewDeps = {
  /** 통로 차례를 잡은 뒤의 통로 · Worker(runRevisit과 같은 것) */
  openLane(): RevisitLane
  /** 처방 묶음(마지막 진료 조건) */
  rxGroups(): Promise<RevisitRxGroup[]>
  /** 병원이 정한 정기 주사. 못 읽으면 던진다(수를 세지 않는다) */
  injections(): Promise<InjectionItem[]>
  /** 오늘(한국 날짜 'YYYY-MM-DD') */
  today(): string
}
export type RevisitPreview = {
  /** 이 조건에 맞는 분 수. 못 세면 null */
  count(rule: RevisitTagDraft): Promise<number | null>
  /** Worker · 통로를 닫는다. 기다리던 count는 null */
  close(): void
}

type Ready = { today: string; groups: RevisitRxGroup[] }

const isCount = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 1_000_000

export function openRevisitPreview(deps: PreviewDeps): RevisitPreview {
  let closed = false
  let lane: RevisitLane | null = null
  let talk: WorkerTalk | null = null
  let ready: Promise<Ready | null> | null = null
  let line: Promise<unknown> = Promise.resolve()

  const shut = () => {
    const was = lane
    talk?.dispose()
    talk = null
    lane = null
    if (was === null) return
    try {
      was.bridge.close()
    } catch {
      // 닫기 실패는 무시한다
    }
    try {
      was.worker.terminate()
    } catch {
      // 닫기 실패는 무시한다
    }
  }

  async function prepare(): Promise<Ready | null> {
    try {
      const opened = deps.openLane()
      lane = opened
      const said = workerTalk(opened.worker)
      talk = said
      if (helloGate(await opened.bridge.hello()) !== null || closed) return null
      const today = deps.today()
      const injections = await deps.injections()
      if (closed || (await loadRevisitWorker(opened.bridge, said, today, injections, () => closed)) !== 'ok') return null
      const groups = await deps.rxGroups()
      return closed ? null : { today, groups }
    } catch {
      return null
    }
  }

  async function countOne(rule: RevisitTagDraft): Promise<number | null> {
    if (closed) return null
    ready ??= prepare().then((r) => {
      // 못 싣었으면 통로를 바로 놓는다
      if (r === null) shut()
      return r
    })
    const r = await ready
    const said = talk
    if (r === null || closed || said === null) return null
    try {
      const reply = await said.ask({ type: 'count', today: r.today, rule, groups: r.groups }, 'count')
      return reply.ok && isCount(reply.n) ? reply.n : null
    } catch {
      return null
    }
  }

  return {
    // 답에 id가 없어 하나씩 묻는다
    count(rule) {
      const job = line.then(() => countOne(rule))
      line = job.catch(() => undefined)
      return job.catch(() => null)
    },
    close() {
      if (closed) return
      closed = true
      shut()
    },
  }
}
