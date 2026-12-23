import type { TickAsk, TickSay } from './tickClient'

// 시계 Worker 입구(specs/phone-memo AC-19112.2) [환자 자료 구역]. 맡긴 간격마다 {type: 'tick'}만 보낸다.
// 자료를 받지도 보내지도 않는다(네트워크 · console · 저장소 없음). 가려진 탭에서도 화면 시계보다 덜 늦어진다.
// tickClient.ts는 이 파일을 Worker로 여는 쪽이라 모양(type)만 가져온다(값을 가져오면 Worker 안에 Worker 묶음이 또 생긴다)

// tsconfig lib가 dom이라 Worker 전역 타입이 없다. 쓰는 두 가지만 적는다
type WorkerScope = {
  onmessage: ((event: MessageEvent<TickAsk>) => void) | null
  postMessage(message: TickSay): void
}

// tickClient.ts tickMs와 같은 범위: 0.25초 ~ 10분, 숫자가 아니면 4초
const intervalOf = (ms: number) => (Number.isFinite(ms) ? Math.min(Math.max(Math.round(ms), 250), 600_000) : 4000)

const scope = self as unknown as WorkerScope
let timer: ReturnType<typeof setInterval> | null = null

scope.onmessage = ({ data }) => {
  if (timer !== null) clearInterval(timer)
  timer = null
  if (data?.type === 'start') timer = setInterval(() => scope.postMessage({ type: 'tick' }), intervalOf(data.ms))
}
