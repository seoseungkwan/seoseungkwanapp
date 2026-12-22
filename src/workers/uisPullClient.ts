import type { UisPullAsk, UisPullMessage } from '@/types/uisPull'

// 불러오기 Worker 부르기(specs/uis-helper TASK-6) [환자 자료 구역]. 화면은 이 입구만 쓴다.
// 쓰는 법: 통로의 attach(client.worker())로 포트를 준 뒤 index() · start(ask) · stop(). 온 말은 날짜 · 숫자 · 번호 · 처방 이름뿐이다(AC-18109.5)

export type UisPullWorkerLike = {
  postMessage: (message: unknown, transfer?: Transferable[]) => void
  terminate: () => void
  onmessage: ((event: MessageEvent<UisPullMessage>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  onmessageerror: ((event: MessageEvent) => void) | null
}

export type UisPullClient = {
  /** Worker(없으면 만든다). 새로 만든 Worker에는 포트를 다시 줘야 한다 */
  worker(): UisPullWorkerLike
  /** 불러오기 시작. 끝은 onMessage의 {type:'end'} */
  start(ask: UisPullAsk): void
  /** 멈추기. 받은 데까지 저장한 뒤 end 'stopped'가 온다 */
  stop(): void
  /** 이 PC에 가진 날 목록 묻기 → {type:'index'} */
  index(): void
  close(): void
}

const makeWorker = (): UisPullWorkerLike => new Worker(new URL('./uispull/uispull.worker.ts', import.meta.url), { type: 'module' }) as unknown as UisPullWorkerLike

/** onLost = Worker가 죽었다(받던 달은 저장 못 했을 수 있다). 죽은 Worker의 통로를 떼라고 넘긴다. 다음 worker()가 새로 만든다 */
export function createUisPullClient({ onMessage, onLost, make = makeWorker }: { onMessage: (message: UisPullMessage) => void; onLost: (dead: UisPullWorkerLike) => void; make?: () => UisPullWorkerLike }): UisPullClient {
  let current: UisPullWorkerLike | null = null
  let closed = false

  function drop() {
    if (current === null) return
    const old = current
    current = null
    old.onmessage = old.onerror = old.onmessageerror = null
    old.terminate()
  }
  function lost() {
    if (current === null) return
    const dead = current
    drop()
    onLost(dead)
  }
  function worker(): UisPullWorkerLike {
    if (closed) throw new Error('닫힌 불러오기 입구')
    if (current !== null) return current
    current = make()
    current.onmessage = ({ data }) => onMessage(data)
    current.onerror = (event) => {
      event.preventDefault() // 예외 글이 콘솔로 가지 않게
      lost()
    }
    current.onmessageerror = lost
    return current
  }

  return {
    worker,
    start: (ask) => worker().postMessage(ask),
    stop: () => current?.postMessage({ type: 'stop' }),
    index: () => worker().postMessage({ type: 'index' }),
    close() {
      closed = true
      drop()
    },
  }
}
