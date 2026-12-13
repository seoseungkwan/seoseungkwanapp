import type { SamReply, SamRequest } from '@/types/sam'
import { createSamJobs } from './samJobs'

// SAM점검 Web Worker 입구(specs/sam-check) [환자 자료 구역]. 네트워크 · console · 저장소 없음. 하는 일은 samJobs.ts

// tsconfig lib가 dom이라 Worker 전역 타입이 없다. 쓰는 두 가지만 적는다
type WorkerScope = {
  onmessage: ((event: MessageEvent<SamRequest>) => void) | null
  postMessage(message: SamReply): void
}

const scope = self as unknown as WorkerScope
const jobs = createSamJobs()

// 앞일이 끝난 뒤 다음 일을 한다: 점검하는 동안 온 통보서가 옛 명세서를 보지 않게
let last: Promise<unknown> = Promise.resolve()
scope.onmessage = (event) => {
  last = last.then(async () => scope.postMessage(await jobs(event.data)))
}
