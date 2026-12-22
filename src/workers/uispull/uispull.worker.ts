import type { UisPullMessage } from '@/types/uisPull'
import type { DoorPort } from './door'
import { createPullHost, type UisPullRequest } from './host'

// 의사랑 자료 불러오기 Worker 껍데기(specs/uis-helper TASK-6) [환자 자료 구역]. 몸은 host.ts

type WorkerScope = {
  onmessage: ((event: MessageEvent<UisPullRequest | { type: 'uis-port' }>) => void) | null
  postMessage: (message: UisPullMessage) => void
}
const scope = globalThis as unknown as WorkerScope
const host = createPullHost((message) => scope.postMessage(message))

scope.onmessage = ({ data, ports }) => {
  if (data.type === 'uis-port') {
    if (ports[0] !== undefined) host.port(ports[0] as unknown as DoorPort)
  } else void host.request(data)
}
