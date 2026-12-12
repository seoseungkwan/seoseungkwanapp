import type { KakaoDo, KakaoReply } from '@/types/kakao'

// 카톡알림 Worker 메시지 약속(spec kakao-alimtalk design.md 3-4 · 3-5, AC-11315.4) [환자 자료 구역].
// 카톡알림 화면 · 앱 틀 부품은 kakao.worker와, 예약 탭은 통로가 하나라 예약 Worker(workers/calendar)와 이 같은 모양으로 주고받는다.
// 통로 포트는 기존 connectScreenBridge가 {type: 'bridge-port'}로 넘긴다.
//
// 차례(화면): bridge.stream('contact.targets', {kind: 'kakao', from: 오늘, to: 오늘, ask})를 열고, 끝나면(또는 거절되면) 그 결과를 kakao에 실어 보낸다.
// 조각은 통로 포트로 Worker에 바로 가고, 화면이 쥐는 것은 {id}·오류 번호뿐이다. 물은 것(ask — 차트번호 · 신환 번호 · 보낼 글)은 Worker에 싣지 않는다

/** 화면이 연 스트림 하나의 결과: 끝났으면 {id}(StreamResult.id), 거절됐으면 {code}(BridgeError.code) */
export type KakaoStreamRef = { id: string } | { code: string }

/** 화면 → Worker. do = 물은 일(ask.do와 같게), ticket = 화면이 붙인 표 번호(정수, 물을 때마다 새로) */
export type KakaoScreenMessage = { type: 'kakao'; ticket: number; do: KakaoDo; targets: KakaoStreamRef }

/**
 * Worker → 화면. 물음마다 같은 ticket으로 답이 꼭 하나다(차트 100개씩 나눠 묻기 · 보낸 결과가 있어 늦은 답도 버리지 않는다. 차례는 바뀔 수 있다).
 * reply = 검사를 지난 답(솔라피 거절 · 한도는 reply.code), ok가 false면 통로 · 도우미 · 틀린 답의 오류 번호만이다
 */
export type KakaoWorkerMessage =
  | { type: 'kakao'; ticket: number; ok: true; reply: KakaoReply }
  | { type: 'kakao'; ticket: number; ok: false; code: string }
