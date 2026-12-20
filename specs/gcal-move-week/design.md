# 설계: 다른 주로 옮긴 예약 고치기

## 개요
- `src/components/calendar/CalendarScreen.tsx` 안에서만 고친다(환자 줄을 그리는 `calendar/rows`는 건드리지 않음, 새 네트워크 · 저장소 · console 없음)
- 고치는 예약을 찾는 곳 두 자리가 같은 규칙을 쓰게 한다:
  1. `saveAdd`의 `before`(저장 쓰기에 `googlePatch(saveLink, before, fields)`를 싣는 기준)
  2. `editedAppt`(판의 `allowNoStaff` 판단)

## 구성 요소 / 인터페이스
- 함수 하나: `editTarget(layer, appts)` — 판이 고치기(`kind 'add'` + `editId`)이면 `appts.find(id 같음) ?? (layer.appt?.id === editId ? layer.appt : null)`, 아니면 null. 파일 안 함수로 두고 내보내지 않는다
- `saveAdd`: `const before = editTarget(layer, appts)`
- `editedAppt`: `editTarget(editing, appts)`

## 결정과 트레이드오프
- 목록 것을 먼저 쓴다(AC-17301.3): 판을 연 뒤 맞춤 엔진이 그 줄을 다시 읽어 `g_wait` · `g_event_id` 등이 바뀌었을 수 있다. 목록에 없을 때만 연 때 모습을 쓴다. 연 때 모습의 `g_wait`가 낡았어도 `googlePatch`는 그 값과 'move'를 합칠 뿐이고(`merge`), 보내기는 DB 줄을 다시 읽어 보내므로 구글 쪽이 틀어지지 않는다
- 다른 방법: (가) 날짜를 바꿔도 기간을 옮기지 않기 — 시간 표의 새 예약 자리 · 겹침 경고가 그날 예약을 봐야 해서(AC-5905.2) 안 된다. (나) 판을 열 때 예약을 따로 다시 읽기 — 읽기가 늘고 연 때 모습으로 충분하다
- `layer.appt`는 카톡 안내(kakao-alimtalk TASK-13)가 이미 판에 담아 둔 값이라 새 상태를 더하지 않는다

## 시험 방식
- `CalendarScreen.test.tsx`에 시험 셋(AC-17301.1~3): 오늘 11/17 주에 있는 예약을 [고치기]로 열고 날짜를 11/24(다음 주) 또는 11/19(같은 주)로 바꿔 저장
  - .1: 구글과 이은 병원, 구글 짝 있는 예약 → `updateAppt` 셋째 값에 `gWait: 'move'` · `gMoved: true`, `sendAppt`가 불림
  - .2: 시행자 없는 예약 → 판에 '없음'이 눌려 있음(aria-pressed), 저장하면 `staffId` · `staffName` · `staffMark` null
  - .3: 같은 주 다른 날(11/19)로 옮김 → .1과 같은 쓰기 · 보내기(지금 동작 그대로). '목록 것을 먼저'는 판을 연 뒤 다시 읽기를 시험에서 일으키기 어려워(5초 다시 읽기) 코드 차례로만 지킨다
