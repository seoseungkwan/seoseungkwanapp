# 설계: 다른 주로 옮긴 예약 고치기

## 개요
- `src/components/calendar/CalendarScreen.tsx` 안에서만 고친다(환자 줄을 그리는 `calendar/rows`는 건드리지 않음, 새 네트워크 · 저장소 · console 없음)
- 고치는 예약을 찾는 곳 두 자리가 같은 규칙을 쓰게 한다:
  1. `saveAdd`의 `before`(저장 쓰기에 `googlePatch(saveLink, before, fields)`를 싣는 기준)
  2. `editedAppt`(판의 `allowNoStaff` 판단)

## 구성 요소 / 인터페이스
- 함수 하나: `editTarget(layer, appts, seen)` — 판이 고치기(`kind 'add'` + `editId`)이면 `appts.find(id 같음) ?? (seen?.id === editId ? seen : null) ?? (layer.appt?.id === editId ? layer.appt : null)`, 아니면 null. 파일 안 함수로 두고 내보내지 않는다
- `seen`(ref): 고치기 판이 열린 동안 보는 목록에서 그 예약을 찾을 때마다 effect가 마지막 모습을 적는다(목록에서 빠지면 그대로 둠, 판이 닫히거나 다른 예약이면 비움). 저장(이벤트 처리)에서만 읽는다(AC-17301.4)
- `saveAdd`: `const before = editTarget(layer, appts, seen.current)`
- `editedAppt`: `editTarget(editing, appts, null)` — 그리기에서는 ref를 읽지 않는다. 시행자 칸이 판을 연 사이 바뀌는 일은 드물어 연 때 모습으로 충분하다
- `layer.appt`는 그대로 연 때 모습으로 둔다(카톡 안내 `KakaoBox`가 '고치기 전'으로 쓴다)

## 결정과 트레이드오프
- 마지막으로 본 모습을 연 때 모습보다 먼저 쓴다(AC-17301.4, 코덱스 검토): 판을 연 사이 다른 PC가 짝을 이어 놓았는데 연 때 모습(짝 없음)을 쓰면 `googlePatch`가 새 일정 id를 만들어 짝을 덮어 구글에 같은 예약이 둘 생긴다. 다른 주로 옮긴 뒤 생긴 짝은 볼 수 없다(그 주 목록만 읽음 — 아주 드물어 받아들임)
- 목록 것을 먼저 쓴다(AC-17301.3): 판을 연 뒤 맞춤 엔진이 그 줄을 다시 읽어 `g_wait` · `g_event_id` 등이 바뀌었을 수 있다. 목록에 없을 때만 연 때 모습을 쓴다. 연 때 모습의 `g_wait`가 낡았어도 `googlePatch`는 그 값과 'move'를 합칠 뿐이고(`merge`), 보내기는 DB 줄을 다시 읽어 보내므로 구글 쪽이 틀어지지 않는다
- 다른 방법: (가) 날짜를 바꿔도 기간을 옮기지 않기 — 시간 표의 새 예약 자리 · 겹침 경고가 그날 예약을 봐야 해서(AC-5905.2) 안 된다. (나) 판을 열 때 예약을 따로 다시 읽기 — 읽기가 늘고 연 때 모습으로 충분하다
- `layer.appt`는 카톡 안내(kakao-alimtalk TASK-13)가 이미 판에 담아 둔 값이라 새 상태를 더하지 않는다

## 시험 방식
- `CalendarScreen.test.tsx`에 시험 셋(AC-17301.1~3): 오늘 11/17 주에 있는 예약을 [고치기]로 열고 날짜를 11/24(다음 주) 또는 11/19(같은 주)로 바꿔 저장
  - .1: 구글과 이은 병원, 구글 짝 있는 예약 → `updateAppt` 셋째 값에 `gWait: 'move'` · `gMoved: true`, `sendAppt`가 불림
  - .2: 시행자 없는 예약 → 판에 '없음'이 눌려 있음(aria-pressed), 저장하면 `staffId` · `staffName` · `staffMark` null
  - .4: 짝 없는 a1의 판을 연 뒤 rev를 바꾸고 visibilitychange로 다시 읽게 해 a1에 짝이 생긴 뒤 다음 주로 옮겨 저장 → `gWait` 'move' · `gMoved` 참, `gEventId` 칸 없음
  - .3: 짝 없는 a1의 판을 연 뒤 .4처럼 다시 읽어 a1에 짝이 생긴 뒤 같은 주 다른 날(11/19)로 옮김 → 목록(짝 있음) 모습을 써서 `gWait` 'move' · `gMoved` 참, `gEventId` 칸 없음, 구글에 보냄. 연 때 모습을 먼저 쓰면 새 일정 id가 실려 실패한다(독립 검토)
