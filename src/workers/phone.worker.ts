import { createPhoneJobs, type PhoneJob, type PhoneJobReply } from './phone/jobs'

// 폰 청구메모 Web Worker 입구(specs/phone-memo design.md 5-3) [환자 자료 구역]. 네트워크 · console · 저장소 없음. 하는 일은 phone/jobs.ts.
// PC 글을 풀어 모양 검사한 값만 화면에 주고, 폰 글 · 승인은 잠가 준다. 잠긴 글 · 열쇠 손잡이(CryptoKey)는 화면이 그대로 건넨다

// tsconfig lib가 dom이라 Worker 전역 타입이 없다. 쓰는 두 가지만 적는다
type WorkerScope = {
  onmessage: ((event: MessageEvent<PhoneJob>) => void) | null
  postMessage(message: PhoneJobReply): void
}

const scope = self as unknown as WorkerScope
const jobs = createPhoneJobs()

// 답마다 부탁 번호(ask)가 있어 차례를 지키지 않아도 된다. jobs는 던지지 않는다(오류도 번호 답)
scope.onmessage = ({ data }) => {
  void jobs(data).then((reply) => scope.postMessage(reply))
}
