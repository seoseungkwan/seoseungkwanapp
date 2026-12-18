# 설계: 비트 연결 '다른 창' 잘못 뜸 고치기

## 개요
- `src/lib/bridge/client.ts`의 `connectBridge` 안에서만 고친다(환자 자료 구역, 울타리 그대로: 새 네트워크 · 저장소 · console 없음, 관은 지금의 `extensionLink` · `directLink`를 다시 부를 뿐이다)
- 화면(useBridge · 각 탭 훅)은 고치지 않는다. 다시 붙는 동안 상태가 connecting이라 화면은 지금의 '연결 중'을 그린다

## 구성 요소 / 인터페이스
1. `src/lib/bridge/busyRetry.ts`: `export const BUSY_RETRY_MS: readonly number[] = [300, 700, 1000, 1000, 2000, 2000, 2000, 3000]` — 숫자만 둔 파일이다. `client.ts`는 lib/bridge 밖에서 import할 수 없어서(울타리 그대로), 화면 시험이 다시 붙기 시간을 넘길 때 이 파일만 가져간다
2. `connectBridge` 안 상태 셋: `reopen`(처음 붙인 길을 다시 붙이는 함수, 확장 · 바로 잇기), `retries`(쓴 차례 수), `retryTimer`
3. `onMessage`의 `msg.id === ''` + E-BRIDGE-BUSY:
   - `current === 'connecting'`이고 `retries < BUSY_RETRY_MS.length`이면 `onBusy()`: 지금 관을 이쪽에서 닫고(link = null, 닫은 관의 늦은 알림은 attach의 live()가 버린다) `BUSY_RETRY_MS[retries++]` 뒤 `reopen()` → 기다리던 hello마다 같은 id 봉투를 새 관에 보낸다
   - 아니면 지금처럼 `finishAll('busy', BUSY)`
4. `request`: hello는 관이 있거나 `retryTimer`가 있으면 받는다. 관이 없으면(기다리는 중) 보내지 않고 기다린다(다시 붙을 때 보낸다)
5. `close()`: `retryTimer`가 있으면 거두고 `finishAll('disconnected', DISCONNECTED)`. 관이 있으면 지금과 같다
6. `reopen` 실패: 확장 `runtime.connect`가 던지면 `finishAll('busy', BUSY)`. 바로 잇기는 `directLink`가 열리지 못하면 지금 규칙대로 no-helper

## 결정과 트레이드오프
- 다시 붙기는 '붙자마자(connecting) 받은 바쁨'에만 한다. 붙은 뒤에는 바쁨이 오지 않는다(도우미 · 확장은 손잡기 때만 보냄)
- 12초: 이 PC 재현에서 명령 도중 닫은 자리는 0.1초 만에 풀렸고, 의원 PC의 긴 읽기(달 단위 통계 · 청구 읽기)도 몇 초다. 진짜 다른 창이면 12초 뒤에 지금 카드가 뜬다(그만큼 늦게 뜸 — 받아들임)
- 뒤에서 도는 일 넷(저절로 올리기 · 구글 시트 · 카톡 · 리비짓)은 다시 붙지 않는다(REQ-16102). `connectBridge` 옵션 `retryBusy?: boolean`(기본 참)을 `openHelper` → `connectScreenBridge` → `connectBridge`로 넘기고, 넷은 `retryBusy: false`로 연다. 까닭: 구글 시트 · 카톡 · 리비짓은 화면이 통로를 달라 해도 hello 답을 기다린 뒤에야 놓아서, 다시 붙는 12초 동안 화면을 막는다(진짜 다른 창이면 카드가 24초 뒤). 뒤 일은 다음 차례에 어차피 다시 한다. 화면(설정 · 청구 · 대시보드 · 환자 · SAM · 실사 등)은 기본값대로 다시 붙는다
- 그래도 화면 쪽 통로를 쉬던 화면이 깰 때 · 저절로 올리기가 화면에 넘길 때 `close()`하면 5번이 기다림을 거둔다
- 다른 방법: (가) 앞 웹소켓의 close가 끝날 때까지 다음 연결을 미루기 — 확장 길은 볼 수 없고 쉬던 연결의 틈은 남는다. (나) 도우미가 끊긴 연결을 더 빨리 알아채기 — 도우미 새 판이 필요하고 웹 쪽 틈은 남는다. 그래서 웹에서 다시 붙기로 한다
- 기존 시험(확장 · 창구가 바쁨을 주면 곧바로 busy)은 '차례를 다 쓴 뒤 busy'로 고친다(AC-16101.3). 바쁨을 받는 화면 시험(SetupScreen · useBridge · BitDashboard · readBitDays · PatientsEntry)도 차례를 다 쓴 뒤의 카드 · 상태를 본다

## 시험 방식
- `client.busy.test.ts`(새 파일): 가짜 Port · 가짜 웹소켓 + `vi.useFakeTimers()`로 AC-16101.1~5, AC-16102.1
- `lib/helperLink/connect.test.ts`: openHelper가 retryBusy를 넘긴다(AC-16102.2). `lib/helperLink/backgroundLanes.test.ts`(새 파일): 뒤 일 네 파일의 openHelper 부름 글자에 `retryBusy: false`가 있다(AC-16102.3)
- 실제 도우미 재현(이 PC, 읽기만 hello · bit.check): 고치기 전 '명령 도중 닫고 바로 붙기'는 3번 모두 바쁨, 자리는 약 0.1초 뒤 풀림(scratchpad busyrepro)
