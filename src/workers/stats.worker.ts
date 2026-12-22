import type { StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import { createStatsHost } from './stats/jobs'
import type { DoorPort } from './uispull/door'

// Web Worker 안. 일은 stats/jobs.ts가 하고 여기서는 포트와 잇기만 한다. 환자 자료 구역: 네트워크·console 없음

// tsconfig lib가 dom이라 Worker 전역 타입이 없다. 쓰는 두 가지만 적는다
type WorkerScope = {
  onmessage: ((event: MessageEvent<StatsWorkerRequest>) => void) | null
  postMessage(message: StatsWorkerMessage, transfer?: Transferable[]): void
}

const scope = self as unknown as WorkerScope
// transfer는 합본 바이트를 옮길 때만 있다. 그 밖 답은 지금처럼 메시지 하나로 보낸다
const host = createStatsHost((message, transfer) => (transfer === undefined ? scope.postMessage(message) : scope.postMessage(message, transfer)))

scope.onmessage = (event) => {
  const message = event.data
  if (message.type === 'bridge-port') {
    // 통로 조각은 이 포트로만 온다(lib/bridge/workerSink.ts)
    const [port] = event.ports
    port.onmessage = (portEvent) => host.fromBridge(portEvent.data)
  } else if (message.type === 'uis-port') {
    // 의사랑 도우미 통로의 포트(lib/bridge/uisClient)
    host.uisPort(event.ports[0] as unknown as DoorPort)
  } else if (message.type === 'load') {
    void host.load(message)
  } else if (message.type === 'split') {
    host.split(message)
  } else if (message.type === 'sections') {
    host.sections(message)
  } else if (message.type === 'inj-week') {
    host.injWeek(message)
  } else if (message.type === 'board') {
    host.board(message)
  } else if (message.type === 'uis-merge') {
    host.uisMerge(message)
  } else if (message.type === 'uis-settle') {
    host.uisSettle(message)
  } else if (message.type === 'uis-hapbon') {
    host.uisHapbon(message)
  } else if (message.type === 'uis-store') {
    void host.uisLoad(message)
  }
}
