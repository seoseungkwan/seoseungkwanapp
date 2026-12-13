import type { SamReply, SamRequest } from '@/types/sam'
import { createSamJobs } from './samJobs'
import { createSamPort } from './samPort'

// SAM점검 Web Worker 입구(specs/sam-check) [환자 자료 구역]. 네트워크 · console · 저장소 없음. 하는 일은 samJobs.ts.
// 도우미가 준 청구 파일 조각은 {type: 'bridge-port'}로 받은 통로 전용 포트로만 온다(lib/bridge/workerSink). 통로를 열 때마다 새 포트가 온다

// tsconfig lib가 dom이라 Worker 전역 타입이 없다. 쓰는 두 가지만 적는다
type WorkerScope = {
  onmessage: ((event: MessageEvent<SamRequest | { type: 'bridge-port' }>) => void) | null
  postMessage(message: SamReply): void
}

const scope = self as unknown as WorkerScope
const port = createSamPort()
const jobs = createSamJobs(undefined, port.take)

// 앞일이 끝난 뒤 다음 일을 한다: 점검하는 동안 온 통보서가 옛 명세서를 보지 않게
let last: Promise<unknown> = Promise.resolve()
scope.onmessage = ({ data, ports }) => {
  if ('type' in data) {
    if (ports[0]) ports[0].onmessage = (event: MessageEvent) => port.onPort(event.data)
    return
  }
  last = last.then(async () => scope.postMessage(await jobs(data)))
}
