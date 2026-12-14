# 설계: 대시보드가 비트를 읽으면 오늘 것까지 서버에 저장

## 1. DB (`supabase/migrations/20261214110000_dash_days.sql`)
- 표 `public.dash_days(hospital_id, day, partial, payload, updated_at)`, 열쇠 `(hospital_id, day)`. `payload` 검사는 `stats_days`와 같은 식(판 2 · 날 · partial 같음 · 64KB까지).
- RLS 켬, 기본 권한 모두 회수 뒤 `authenticated`에 select만. 정책 하나: `hospital_id = read_hospital_id()`(원장은 내 병원, 보는 중인 관리자는 보는 의원 — `stats_days` 읽기와 같다).
- 쓰기는 정의자 함수 `public.save_dash_days(p_bit_mark text, p_rows jsonb) returns boolean` 하나다.
  - 병원 = `my_hospital_id()`, `admin_view_hospital_id()`가 null, `auto_upload_status`의 `bit_mark is not distinct from p_bit_mark` — 아니면 false(쓰기 없음).
  - 목록 100개까지, 날은 오늘(한국) − 100 ~ 오늘. 몸통 검사는 표 제약이 한다.
  - `on conflict` 때 끝난 줄을 끝나지 않은 줄로 바꾸지 않는다.
  - `revoke all … from public, anon, authenticated` 뒤 `grant execute … to authenticated`.

## 2. 비트 표시 (`src/lib/autoUpload/bitMark.ts`)
- `runUpload.ts` 안의 `bitMarkOf(subtle, code)`를 이 파일로 옮겨 두 곳이 같이 쓴다. 번호가 없거나 빈 글자면 null(`bitMarkFor`).

## 3. 저장소 (`src/lib/storage/dashDays.ts`)
- `saveDashDays(bitMark, days)`: 모두 `validateDayPayload`로 검사한 뒤(하나라도 걸리면 보내지 않음) 20줄씩 `save_dash_days`. 거짓이 오면 거기서 멈춘다. 대시보드가 쓰지 않는 선택 칸 `again`(같은 처방 재방문)은 빼고 보낸다(통계 저장도 줄이 크면 이 칸부터 뺀다).
- `withDashDays(range, saved, read = readDashDays)`: `saved`(readDays 약속)와 나란히 `dash_days`를 읽어 AC-13704.1 규칙으로 합친다. 답 모양은 readDays와 같다. `saved`가 오면 2초까지만 더 기다리고, `saved`가 null(실패 · 한도)이면 기다리지 않고 null이다.

## 4. 저장 (`src/components/dashboard/live/saveBitDays.ts`)
- `saveBitDays({ today, days, institutionCode })` → `Promise<void>`(던지지 않는다): 저장 직전에 `readStatsMarks(지난달 1일, 오늘)`로 통계 날 줄 표시를 읽어, 없거나 `partial`인 날만 `saveDashDays`.
- 읽기는 오늘 앞 100일이라 지난달 1일 앞으로 늘 31일 이상 더 읽은 값이다(저절로 올리기 · 통계 탭의 이웃 여유 31일과 같다).

## 5. 부르는 곳
- `readBitDays`에 `onDays?(days, institutionCode | null)`을 더한다: 읽기가 일 숫자로 끝날 때 한 번 부른다. 돌려주는 답의 모양은 그대로다(AC-601.9 시험 그대로).
- `BitDashboard`는 묶음을 읽었을 때(`groups`가 null이 아님)만 `onDays`로 `saveBitDays`를 부르고 기다리지 않는다.
- `LiveDashboard`의 저장 숫자 읽기 둘(처음 · 새로고침, 옛 기간)이 `withDashDays(range, withinLimit(() => readDays(range)))`가 된다. 10초 한도는 지금처럼 readDays에만 건다(대시보드 날 줄을 기다리느라 한도에 걸리지 않게). 실패 · 한도(null)면 대시보드 날 줄이 있어도 지금처럼 실패다.

## 6. 보는 중 처음 날 (`BitDashboard.tsx`)
- `lastBusyDay(status.days, today) ?? 어제`. 나머지 규칙(직접 고른 날 · 의사랑 · 보는 중 아님)은 그대로다.

## 결정과 트레이드오프
- `stats_days`에 섞지 않고 새 표: 그 표를 읽는 열 곳 넘는 화면이 '줄이 있으면 다 올라온 날'로 셈한다. 읽는 쪽마다 거르는 길은 하나만 빠뜨려도 조용히 틀린 숫자가 되고, 저절로 올리기의 할 일 셈 · 경합까지 살펴야 한다. 새 표는 대시보드 한 곳만 읽는다.
- 병원 확인과 쓰기를 함수 하나에: 묻고 나서 쓰는 사이가 없고, 표에 쓰기 권한을 열지 않아도 된다.
- `claim_auto_upload`를 쓰지 않는다: 올리기 자리를 7분 잡고 다른 병원이면 오류 번호를 적는다.
- 묶인 표시가 아직 없는 병원(저절로 올리기가 한 번도 안 돈 병원)은 저장하지 않는다. 저절로 올리기가 처음 잡을 때 묶인다.
- 둘 다 끝나지 않은 줄이면 환자 수가 많은 쪽: 하루 안에서 환자 수는 늘기만 하므로(취소 빼고) 늦게 읽은 쪽이다. 줄마다 저장 시각을 읽는 칸을 readDays에 더하지 않으려고.

## 위험 / 미해결 질문
- 오늘 숫자는 그 의원이 대시보드를 마지막으로 연 때까지다 → 머리 줄의 '마지막으로 저장된 시각'이 그 시각을 말한다.
- 통계 탭 · 컨설팅 · 의원 비교는 지금처럼 저절로 올리기가 끝나야 채워진다.
