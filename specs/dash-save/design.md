# 설계: 대시보드가 비트를 읽으면 오늘 것까지 서버에 저장

## 1. DB 함수 (`supabase/migrations/20261214110000_is_my_bit.sql`)
- `public.is_my_bit(p_bit_mark text) returns boolean` — `language sql stable security definer set search_path = ''`.
  `select exists (select 1 from public.auto_upload_status s where s.hospital_id = public.my_hospital_id() and public.admin_view_hospital_id() is null and s.bit_mark is not distinct from p_bit_mark)`.
- `my_hospital_id()`는 승인된 원장만 병원 id를 준다(데스크 · 대기 · 거절은 null → 거짓).
- `revoke all … from public, anon, authenticated` 뒤 `grant execute … to authenticated`. `create or replace`라 두 번 돌려도 같다.
- 표를 직접 읽게 열지 않는다(`auto_upload_status`는 지금처럼 정의자 함수로만).

## 2. 비트 표시 (`src/lib/autoUpload/bitMark.ts`)
- `runUpload.ts` 안의 `bitMarkOf(subtle, code)`를 이 파일로 옮겨 두 곳이 같이 쓴다. 번호가 없거나 빈 글자면 null이 되게 `bitMarkFor(subtle, code | null | undefined): Promise<string | null>`로 감싼다(runUpload의 지금 규칙 그대로).

## 3. 저장 (`src/components/dashboard/live/saveBitDays.ts`)
- `saveBitDays({ today, days, institutionCode })` → `Promise<void>`(던지지 않는다).
  1. 비트 표시를 만들고 `isMyBit(mark)`(`lib/storage/autoUpload.ts`에 더함, rpc 한 번). 거짓이면 끝.
  2. `readStatsMarks(지난달 1일, 오늘)`로 저장된 날 표시를 새로 읽는다(화면이 처음 읽은 것은 몇 분 앞 것일 수 있다).
  3. 채울 날 가운데 표시가 없거나 `partial`인 날만 골라 `saveStats({ months: [], days, covered: null, source: 'bit' })`. 고른 날이 없으면 부르지 않는다.
- 읽기는 오늘 앞 100일이라 지난달 1일 앞으로 늘 31일 이상 더 읽은 값이다(저절로 올리기 · 통계 탭의 이웃 여유 31일과 같다 — 같은 처방 재방문 · 시작 셈이 그 앞 30일을 본다).
- DB 트리거 `stats_keep_complete`가 끝난 줄을 끝나지 않은 줄로 덮는 것을 한 번 더 막는다.

## 4. 부르는 곳
- `readBitDays`에 `onDays?(days, institutionCode | null)`을 더한다: 읽기가 일 숫자로 끝날 때 한 번 부른다. 돌려주는 답의 모양은 그대로다(AC-601.9 시험 그대로).
- `BitDashboard`는 묶음을 읽었을 때(`groups`가 null이 아님)만 `onDays`로 `saveBitDays`를 부르고 기다리지 않는다. 묶음을 못 읽은 채 저장하면 묶음 숫자가 빈 날 줄이 남는다.

## 5. 보는 중 처음 날 (`BitDashboard.tsx`)
- `lastBusyDay(status.days, today) ?? 어제`. 나머지 규칙(직접 고른 날 · 의사랑 · 보는 중 아님)은 그대로다.

## 결정과 트레이드오프
- 덮은 기간(`stats_coverage`)을 넣지 않는다: 넣으면 저절로 올리기가 그 날들을 다 된 것으로 보고 건너뛰어 달 줄 · 수납 합계 · 1회 신환 숫자가 비게 된다.
- 끝난 줄은 건드리지 않는다: 저절로 올리기가 넣은 줄에는 대시보드 읽기가 세지 않는 칸(수납 합계 · 1회 신환)이 있다.
- `claim_auto_upload`를 쓰지 않는다: 올리기 자리를 7분 잡고 다른 병원이면 오류 번호를 적는다. 대시보드는 묻기만 하면 된다.
- 묶인 표시가 아직 없는 병원(저절로 올리기가 한 번도 안 돈 병원)은 저장하지 않는다. 저절로 올리기가 처음 잡을 때 묶인다.
- 지난달 1일까지만: 채울 기간 기본값(2달) 안이라, 저절로 올리기가 다시 채우지 않는 반쪽 달이 생기지 않는다.

## 위험 / 미해결 질문
- 오늘 숫자는 그 의원이 대시보드를 마지막으로 연 때까지다 → 머리 줄의 '마지막으로 저장된 시각'이 그 시각을 말한다.
- 통계 탭의 매출 · 세 칸 등은 지금처럼 저절로 올리기가 끝나야 채워진다.
