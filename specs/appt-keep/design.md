# 설계: 예약을 고쳐도 다른 PC가 옮긴 시간이 되돌아가지 않기

## 1. `src/components/calendar/AddPanel.tsx`
- `changedFields(opened: CalAppt, fields: AddFields): Partial<AddFields>` — 판을 연 때의 예약과 저장할 칸을 견줘 바뀐 묶음만 새 객체로 돌려준다. `draftOf` 바로 아래에 둔다(판이 쥔 칸으로 옮기는 것과 되돌려 견주는 것이 짝이다)
- 묶음: `day · start` / `len` / `name · chart` / `staffId · staffName · staffMark` / `kindId · kindName` / `memo`. 묶음 안 하나라도 다르면 묶음 모두, 같으면 하나도 넣지 않는다
- 견줄 때 연 때 예약의 이름 · 메모는 판의 [저장]처럼 앞뒤 빈칸을 뺀다. 판의 [저장](`onSave`)은 그대로 모든 칸을 넘긴다

## 2. `src/components/calendar/CalendarScreen.tsx` `saveAdd`
- 고치기면 `patch = changedFields(layer.appt, fields)`를 `updateAppt`에 보내고, `googlePatch(saveLink, before, patch)`도 같은 `patch`로 셈한다. `before`는 지금처럼 다시 읽은 목록 모습이 먼저다(gcal-move-week) → 다른 PC가 옮긴 것을 '내가 옮김'으로 보지 않는다
- 다른 분으로 바뀐 예약(AC-20401.6): `samePerson(opened, before)`가 거짓이고 고친 것(`patch` 또는 카톡 고른 것)이 있으면 `patch = fields`(지금처럼 모두). `samePerson`은 `AddPanel.tsx`에 `changedFields` 옆에 둔다
- `patch`가 비면 `updateAppt`를 부르지 않는다. 목록도 고치지 않는다(그사이 지워진 예약을 화면에 되살리지 않게). 판 닫기 · 알림 글 · 카톡 저장(`kakao.save(editId, …)`) · 다시 읽기는 지금과 같다
- 저장 뒤 화면은 DB가 준 줄로 그린다(지금과 같음) → 다른 PC가 옮긴 자리가 바로 보인다

## 3. 하지 않는 것
- `lib/storage/calendar.ts updateAppt`는 이미 받은 칸만 보낸다. DB의 트리거(처음 자리 · 구글 보낼 때 · 카톡 줄)는 바뀐 칸만 본다 → 고칠 것 없음
- 판을 연 뒤 다른 PC가 고친 값으로 판의 칸을 바꿔 그리지 않는다(적던 것이 바뀌면 헷갈린다)
- 화면 · 글 · SQL · 도우미 · 새 외부 의존성 없음
