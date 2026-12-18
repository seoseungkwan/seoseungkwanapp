# 요구사항: 비트 연결 '다른 창' 잘못 뜸 고치기

- 기능 ID: bridge-busy
- 만든 날: 2026-12-18
- 근거: 사용자가 설정 › 비트 PC 연결 화면 사진(“비트 연결을 다른 창에서 쓰고 있어요”, E-BRIDGE-BUSY)과 함께 "이거 왜자꾸그러냐" · "쉽게말해"
- 바탕: `specs/precheck` AC-004.3(확장이 E-BRIDGE-BUSY를 주면 busy) · `specs/helper-direct` AC-10801.5(창구는 연결 하나만) · `specs/admin-view` AC-8021.8(통로 차례)

## 배경 / 목표
- 도우미(창구 · 확장)는 웹 연결을 한 번에 하나만 받고, 하던 명령을 마쳐야 앞 연결 자리를 놓는다
- 웹앱은 화면을 옮기거나 저절로 올리기 · 카톡 · 리비짓 같은 뒤 일이 화면에 통로를 넘길 때 앞 연결을 닫자마자 새로 붙는다. 그 짧은 틈(이 PC 재현: 쉬던 연결 3번 중 1번, 명령 도중이면 3번 모두, 명령이 끝나는 데 0.1초 — 의원 PC의 긴 읽기는 몇 초)에 받은 E-BRIDGE-BUSY를 웹이 그대로 '다른 창'으로 보고 카드를 띄운 채 멈춘다. 다른 창이 없어도 뜬다
- 붙자마자 받은 E-BRIDGE-BUSY는 잠깐 쉬고 다시 붙어 본다. 정해 둔 동안 계속 바쁠 때만 지금처럼 '다른 창' 상태다

## 하지 않는 것
- 화면 모양 · 글은 바꾸지 않는다(다시 붙는 동안은 지금의 '연결 중' 그대로)
- 도우미 · 확장은 고치지 않는다(새 판 없음). DB · SQL 없음
- 붙은 뒤(ready) 오는 것 · 다른 오류는 그대로다

## 요구사항

### REQ-16101: 붙자마자 받은 '다른 창'은 다시 붙어 본다
- AC-16101.1: Given 연결 중(connecting)인 통로, When 확장이나 창구가 E-BRIDGE-BUSY(id 빈 글자)를 주면, Then 상태는 connecting 그대로이고 기다리던 hello는 끝내지 않는다. 그 관을 이쪽에서 닫고 `BUSY_RETRY_MS`(300 · 700 · 1000 · 1000 · 2000 · 2000 · 2000 · 3000ms, 모두 12초)의 차례만큼 쉰 뒤 같은 길(확장이면 EXTENSION_ID, 바로 잇기면 HELPER_URL)로 새 관을 붙이고 기다리던 hello를 같은 번호로 다시 보낸다
- AC-16101.2: Given 다시 붙은 관, When hello 답이 오면, Then 지금과 같이 판을 맞춰 ready(또는 판 상태)가 되고 hello는 그 값으로 끝난다
- AC-16101.3: Given 다시 붙기를 차례를 다 쓰도록 계속 E-BRIDGE-BUSY, When 마지막에도 바쁘면, Then 지금과 같이 상태 busy, 기다리던 hello는 `{state: 'busy'}`, 그 뒤 명령은 E-BRIDGE-BUSY다
- AC-16101.4: Given 다시 붙기를 기다리는 중, When `close()`를 부르면, Then 기다림을 거두어 새 관을 붙이지 않고, 기다리던 hello는 E-BRIDGE-DISCONNECTED로 끝나며 상태는 disconnected다. 기다리는 중에 부른 hello는 새 관이 붙으면 함께 보낸다
- AC-16101.5: Given 다시 붙인 관이 열리지 못함(도우미 없음) · 확장 연결이 던짐, When 그렇게 되면, Then 지금 규칙 그대로 끝난다(바로 잇기는 no-helper, 확장 연결이 던지면 busy로 끝낸다)

### REQ-16102: 뒤에서 도는 일은 다시 붙지 않고 지금처럼 바로 물러난다
- 까닭(독립 검토): 구글 시트 · 카톡 · 리비짓 뒤 일은 화면이 통로를 달라 해도 hello 답을 기다린 뒤에야 놓는다. 그 hello가 12초 다시 붙기에 걸리면 화면이 그만큼 더 기다리고, 진짜 다른 창이면 카드가 24초 뒤에 뜬다. 뒤 일은 어차피 다음 차례(30~60초)에 다시 하므로 다시 붙을 까닭이 없다
- AC-16102.1: Given `connectBridge`에 `retryBusy: false`, When 붙자마자 E-BRIDGE-BUSY가 오면, Then 다시 붙지 않고 지금처럼 곧바로 busy다(hello는 `{state: 'busy'}`). 주지 않으면 REQ-16101대로 다시 붙는다
- AC-16102.2: Given `openHelper`(뒤 일의 통로)에 `retryBusy: false`, When 통로를 열면, Then 그 값이 `connectBridge`까지 간다
- AC-16102.3: Given 뒤에서 도는 일 넷(저절로 올리기 `AutoUpload.tsx` · 구글 시트 `GoogleSheetAuto.tsx` · 카톡 `kakao/auto/askLane.ts` · 리비짓 `RevisitAuto.tsx`), When 통로를 열면, Then 모두 `retryBusy: false`로 연다
