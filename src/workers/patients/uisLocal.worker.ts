import type { DoorPort } from '../uispull/door'
import { createUisLocal } from './uisLocal'
import type { UisLocalReply, UisLocalRequest } from './uisMessages'

// 이 PC의 의사랑 자료 Worker 껍데기(specs/uis-helper TASK-11) [환자 자료 구역]. 몸은 uisLocal.ts

type WorkerScope = {
  onmessage: ((event: MessageEvent<UisLocalRequest | { type: 'uis-port' }>) => void) | null
  postMessage: (message: UisLocalReply) => void
}
const scope = globalThis as unknown as WorkerScope
const local = createUisLocal({ post: (message) => scope.postMessage(message) })

scope.onmessage = ({ data, ports }) => {
  if (data.type === 'uis-port') {
    if (ports[0] !== undefined) local.port(ports[0] as unknown as DoorPort)
  } else local.receive(data)
}
