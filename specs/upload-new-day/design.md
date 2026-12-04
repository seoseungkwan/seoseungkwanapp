# 설계: 켜 둔 탭에서 날이 바뀌면 저절로 다시 올리기

## 흐름
```
AutoUpload effect (보는 중이면 지금처럼 아무것도 안 함)
  later() ── 15초 ── whenVisible ── start()  ← 지금 그대로
  start(): (running·떠남이면 그만)
     기다리던 시작 길 모두 지움: clearTimeout(timer) · removeEventListener(onVisible) · stopWaiting()   (AC-2501.2·2501.3)
     today = todayInKorea() (한 번만 셈) · today ≠ ranDay 면 retries = 0 · ranDay = today · cut = false · running = true
     startUpload(signal, today, again && today === 직전 ranDay) → end   (같은 날 이어 하기 run만 참 — 날짜가 바뀐 뒤 시작하면 거짓, AC-2501.8·2502.2)
       running = false
       'lane-busy' → stopWaiting = waitBackground(later)          (지금 그대로, AC-2501.5)
       그 밖 → cut = (end === 'more' || document.visibilityState !== 'visible')   (5분 한도로 남음 · 숨어서 끊김, AC-2501.8)
  날짜 확인(새): dayTimer = setTimeout(checkDay, DAY_CHECK_MS = 5분) 사슬 — later()가 지우는 timer와 다른 변수
     ├ running 이면 넘어감(AC-2501.4)
     ├ ranDay === null 이면 넘어감(아직 첫 올리기 전 — 보일 때 도는 길이 이미 기다림, AC-2501.7)
     ├ todayInKorea() ≠ ranDay → again = false · later() (15초 → 보이는 중이면 start, 아니면 보일 때, AC-2501.1·2501.3)
     ├ 같은 날 · cut · retries < CUT_RETRIES(3) → cut = false · retries += 1 · again = true · later()   (AC-2501.8)
     └ 그 밖 넘어감(같은 날, AC-2501.2)
  떠날 때: 날짜 확인 시계도 지운다(AC-2501.6)

runUpload(deps.again)                                           (REQ-2502)
  readAll → uploadPlan({ …, again })  ─ again 참이면 inj-week·snap 일을 그날 처음 열기가 아니어도 넣음(표시가 아직인 것만, 맨 끝)
  일 차례 … 5분 한도로 break(끊김 아님) → 끝 'more' · 그 밖 지금 그대로('ended'·'lane-busy')
```

## 결정
- `ranDay`는 start()가 **실제로 시작한** 한국 날짜다. 'lane-busy'로 비켜 기다리는 동안에도 그 날짜로 남아, 날짜 확인이 같은 날 다시 부르지 않는다. 화면이 떠나면 지금처럼 `waitBackground(later)`가 다시 돌린다(AC-2501.5). 어제부터 기다리던 'lane-busy'가 있으면 새 날짜의 start가 다시 'lane-busy'가 되며 지금 코드대로 옛 기다림을 지우고(`stopWaiting()`) 새로 기다린다.
- 시작 때 기다리던 길을 모두 지운다(명세 검토 FIX): 숨은 탭에서 날짜 확인이 여러 번 `later()`를 걸면 15초 시계와 보이기 기다림이 함께 남고, 어제부터의 통로 풀림 기다림(`waitBackground`)도 남을 수 있다. 하나가 시작하면 나머지는 같은 날 두 번째 run을 부를 뿐이라 지운다. 'lane-busy'로 끝나면 지금처럼 새로 기다린다.
- 날짜는 `start()`에서 한 번만 세어 `startUpload(signal, today)` → `runUpload({ today })`로 넘긴다(검토 참고: 지금은 `pickAccess`를 기다린 뒤 세어, 자정 근처에 `ranDay`와 run의 날짜가 다를 수 있다).
- 숨어서 끊김(AC-2501.8): `runUpload`는 탭이 숨으면 하던 일을 끊고 `'ended'`를 낸다(저장한 일은 남음). 윈도우 크롬은 다른 창이 다 덮어도 숨은 것으로 보아 비트 PC에서 흔하다. 끝날 때 탭이 숨어 있으면 끊긴 것으로 보고 같은 날 다시 해 본다. 끝나는 순간 우연히 숨은 경우도 같이 세지만, 다시 해도 계획이 빈 목록이면 서버 읽기뿐이다. 비트를 자꾸 읽지 않게 하루 3번까지(`CUT_RETRIES = 3`). 숨어서 끊긴 뒤 마지막 알림(`report`)이 돌아오기 전에 다시 보이면 끊긴 것으로 세지 못해 그날 다시 하지 않는다(드묾 — 다음 날짜에 이어서 한다, 받아들임). 끝난 뒤 `.then`은 지금처럼 떠났으면(`controller.signal.aborted`) 아무것도 하지 않는다.
- 같은 날 이어 하기(REQ-2502, 사용자 결정): 지금 치료 현황·통째 저장은 그날 처음 열기에만 맨 끝에 하고 5분 한도에 먼저 빠져 다음 날로 밀린다. 이 게이트는 쪽을 열 때마다 무거운 읽기를 되풀이하지 않으려는 것이라 쪽 열기 길에는 그대로 두고, 남은 일이 있어 같은 날 다시 하는 run(하루 3번까지)에만 `again`으로 연다. 표시(`due`)가 이미 오늘 것이면 넣지 않으므로 다 된 일을 다시 하지 않는다. 끝 값 'more'는 `!halted && now − startedAt ≥ RUN_MS`(끊김 아님)일 때다 — 한도를 막 넘겨 마지막 일까지 끝낸 경우도 'more'지만 다시 해도 계획이 빈 목록이면 서버 읽기뿐이다. 오류로 멈춘 run은 'ended'(같은 오류를 되풀이하지 않음)지만 한도를 넘긴 뒤라면 'more'로 셀 수 있다 — 3번 한도가 묶는다.
- `again`은 마지막으로 건 다시 하기 길의 값으로 남는다: 같은 날 이어 하기 run이 비트 화면에 비켜('lane-busy') 통로 풀림 뒤 다시 시작해도 참 그대로, 날짜가 바뀌어 건 run은 거짓.
- `setInterval`이 아니라 `setTimeout` 사슬: 시험이 가짜로 바꾸는 시계(`setTimeout`·`clearTimeout`)와 같고 떠날 때 지우기가 하나다. 숨은 탭은 브라우저가 시계를 1분 단위로 늦출 수 있지만 5분 확인에는 상관없다. PC가 잠들었다 깨면 다음 확인(5분 안)에 본다.
- 새 날짜의 일 목록은 `runUpload`가 지금처럼 그날(`today`) 계획(`through_day`·표시)으로 정한다. 같은 브라우저 다른 탭·다른 PC와의 겹침은 지금 잠금(`navigator.locks`)·잡기(`claimUpload`) 그대로다(두 탭이 다 켜져 있으면 하나만 일하고 다른 하나는 빈 목록·서버 읽기만).
- admin-view AC-8021.1의 "연 뒤 15초 … 한 번"은 같은 날 안의 규칙으로 남는다(숨어서 끊긴 경우만 AC-2501.8로 더). 그 명세(승인된 admin-view)는 고치지 않고 이 명세가 날짜가 바뀌는 경우만 더한다. `AutoUpload.tsx` 머리 주석의 "다 끝난 뒤('ended')에는 다시 돌지 않는다"를 "같은 날에는"으로 고친다.

## 인터페이스
- `export const DAY_CHECK_MS = 5 * 60_000` · `export const CUT_RETRIES = 3` (`AutoUpload.tsx`)
- `startUpload(signal, today, again)` — 안쪽 함수, 날짜·이어 하기를 받는다
- `RunEnd = 'lane-busy' | 'ended' | 'more'` · `RunDeps.again?: boolean` (`runUpload.ts`) · `PlanInput.again?: boolean` (`plan.ts`)
- `AutoUpload(): null` — 모양 그대로.

## 위험
- 통째 저장 일 하나는 마지막 열쇠(q7d·q12m) 표시만 보므로 도중에 5분 한도로 끊기면 다음 run은 그 일의 첫 열쇠부터 다시 한다. 한 일이 5분을 넘게 걸리는 의원이면 같은 날 이어 하기(3번)를 다 써도 못 끝낼 수 있다 — 다음 날 첫 열기에 다시(지금과 같음). 3번 한도가 비트 읽기를 묶는다.
- 자정 근처에 돌던 일이 끝나면 곧 새 날짜로 또 돈다: 의도한 것(어제 숫자를 마저 올림). 겹침은 `running`·잠금·잡기가 막는다.
- 시험은 `Date`도 가짜로 바꿔(`vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })` + `vi.setSystemTime`) 한국 자정을 넘긴다.
