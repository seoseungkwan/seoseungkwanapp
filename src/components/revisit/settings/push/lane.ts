import { enterScreen, leaveScreen } from '@/components/claim/bitLane'
import type { RevisitLane, RevisitLaneBridge, RevisitWorkerHandle } from '@/components/revisit/run/runRevisit'
import { connectScreenBridge } from '@/lib/bridge/workerSink'
import type { ChromeRuntimeLike } from '@/types/bridge'

// 넣기 화면의 통로 차례 · 통로 · Worker(spec revisit-sync design.md 3-6 · 3-8, TASK-15).
// 확장은 웹 연결을 하나만 받는다 → 화면은 bitLane.enterScreen으로 차례를 잡고(뒤에서 도는 넣기가 쥐고 있으면 묶음 사이에서 비킬 때까지 기다림)
// 다 하면 leaveScreen으로 놓는다. 화면이 받는 것은 hello · 숫자 답뿐이고 보내기(send)는 Worker만 한다(AC-9719.2)

/** 화면 통로 차례 하나. ready가 풀리면 통로를 열어도 된다. release는 여러 번 불러도 한 번만 놓는다 */
export type ScreenTurn = { ready: Promise<void>; release(): void }

export function takeScreenTurn(): ScreenTurn {
  let free: () => void = () => undefined
  const ready = new Promise<void>((resolve) => {
    free = resolve
  })
  const onFree = () => free()
  if (enterScreen(onFree)) free()
  let released = false
  return {
    ready,
    release() {
      if (released) return
      released = true
      leaveScreen(onFree)
    },
  }
}

function runtime(): ChromeRuntimeLike | undefined {
  return (globalThis as { chrome?: { runtime?: ChromeRuntimeLike } }).chrome?.runtime
}

/** 숫자 명령만 부르는 통로(Worker 없음): hello · revisit.status · revisit.link · revisit.ping */
export function openScreenBridge(): RevisitLaneBridge {
  return connectScreenBridge({ runtime: runtime() })
}

/** 넣기 · 미리 세기 통로: 새 revisit Worker + 그 Worker를 붙인 통로. 화면 통로라 비키는 때는 화면이 떠났을 때(gone)뿐이다 */
export function openRunLane(gone: () => boolean): RevisitLane {
  const worker = new Worker(new URL('@/workers/revisit.worker.ts', import.meta.url), { type: 'module' }) as unknown as RevisitWorkerHandle
  const bridge = connectScreenBridge({ runtime: runtime(), worker })
  return { bridge, worker, yielding: gone }
}
