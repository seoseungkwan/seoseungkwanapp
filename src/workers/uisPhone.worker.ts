import { uisPhoneJobs, type UisPhoneJob, type UisPhoneReply } from './uisPhone/jobs'

// 의사랑 이어 주는 쪽의 Web Worker 입구(specs/phone-erp-uis design.md 5절) [환자 자료 구역]. 네트워크 · console · 저장소 없음. 하는 일은 uisPhone/jobs.ts.
// 폰 글을 풀고 PC 글을 잠그기만 한다. 잠긴 글 · 열쇠 손잡이(CryptoKey)는 화면이 그대로 건넨다

// tsconfig lib가 dom이라 Worker 전역 타입이 없다. 쓰는 두 가지만 적는다
type WorkerScope = {
  onmessage: ((event: MessageEvent<UisPhoneJob>) => void) | null
  postMessage(message: UisPhoneReply): void
}

const scope = self as unknown as WorkerScope

// 답마다 부탁 번호(ask)가 있어 차례를 지키지 않아도 된다. 던지지 않는다(오류도 번호 답)
scope.onmessage = ({ data }) => {
  void uisPhoneJobs(data).then((reply) => scope.postMessage(reply))
}
