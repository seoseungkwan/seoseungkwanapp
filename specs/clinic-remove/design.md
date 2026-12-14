# 설계: 가입 승인 목록 — 의원 숨기기 · 삭제(강제 탈퇴)

## 개요
- 서버 경로 · service role 키를 더하지 않는다(ADR-004). DB 정의자 함수 셋과 파일 바구니 정책 둘로 하고, 화면은 지금 가입 승인 표에 단추만 더한다.
- 병원 자료 표는 모두 `hospitals(id) on delete cascade`, 의원 줄은 `auth.users(id) on delete cascade`다. 그래서 로그인 계정 하나를 지우면 다 따라 지워진다. 앞 migration을 모두 돌린 PGlite에서 자료를 채우고 지워 증명한다.

## 1. SQL (TASK-1, `supabase/migrations/20261214200000_clinic_remove.sql`)
- 표 `hidden_hospitals(hospital_id pk → hospitals cascade, hidden_at)` · `deleted_hospitals(hospital_id pk, deleted_by → auth.users set null, deleted_at)`. RLS 켬, 권한 모두 거둠(함수로만).
- `admin_hidden_hospitals() returns table(hospital_id uuid)` — 관리자만(아니면 42501).
- `set_hospital_hidden(p_hospital_id uuid, p_hidden boolean)` — 관리자만. 없는 의원 · 내 의원 · 주 관리자 의원 · null은 22023.
- `admin_delete_hospital(p_hospital_id uuid, p_name text)` — 부른 사람의 `admins` 줄을 잠그며 `is_owner`를 본다(아니면 42501). 의원 줄을 잠그고, 없음 · 내 의원 · 이름 다름은 22023. `deleted_hospitals`에 적고 `auth.users`에서 원장을 지운다. 지운 뒤 의원 줄이 남아 있으면 오류로 모두 되돌린다. 의원 줄이 없고 `deleted_hospitals`에 있으면(이미 지움) 오류 없이 끝난다. 자료가 많은 의원도 지우게 이 함수만 문장 시간 제한을 60초로 둔다(로그인 사용자 기본 8초).
- `deleted_hospital_file(p_name text) returns boolean` — 주 관리자이고, 길의 첫 폴더가 `deleted_hospitals`에 있고 `hospitals`에는 없을 때만 참. '없는 의원 폴더'가 아니라 '이 함수로 지운 의원 폴더'만 연다.
- `storage.objects` 정책 둘(읽기 · 지우기, `to authenticated`): `bucket_id in (다섯) and public.deleted_hospital_file(name)`.
- 함수 실행 권한은 public · anon · authenticated에게서 거둔 뒤 authenticated에만 준다. `create … if not exists` · `create or replace` · `drop policy if exists`라 두 번 실행해도 된다.

## 2. 부르는 층 (TASK-2, `src/lib/auth/adminRemove.ts`)
- `listHidden(): Promise<ReadonlySet<string>>` · `setHidden(id, hidden)` · `deleteHospital(id, name)` — rpc 한 번씩, 저절로 다시 부르지 않는다. 실패 · 모양 틀림은 `AdminError`.
- `removeHospitalFiles(id): Promise<boolean>` — 의원 번호가 uuid 모양일 때만. 바구니 다섯마다 `{id}` 아래를 안쪽 폴더까지(깊이 4) 1,000개씩 읽어 100개씩 지우고, 다시 읽어 비었는지 본다(바구니마다 20바퀴까지). 하나라도 실패면 거짓. 던지지 않는다.

## 3. 화면 (TASK-2, `AdminApplications.tsx` · `DeleteClinicDialog.tsx` · `applications.ts`)
- 숨긴 목록은 다른 넷과 같이 한 번 읽고, 못 읽으면 빈 목록.
- 동작 칸 단추 차례: 지금 단추들 → [숨기기] → [삭제]. 숨긴 줄은 [다시 보이기] → [삭제]만. 내 의원 · 주 관리자 의원은 둘 다 없음.
- [삭제]는 `marks`에 '내 줄이면서 주 관리자 줄'이 있을 때만 그린다. 진짜 막는 것은 DB 함수다.
- 동작 칸 폭: 승인 탭 224 → 352px(표 최소 폭 1776 → 1904px), 대기 · 거절 탭 150 → 280px(표 최소 폭 960px — 더 좁은 화면에서는 표만 옆으로 밀린다).
- 숨긴 줄은 동작 칸을 뺀 칸마다 `opacity-60`(단추가 막힌 것처럼 보이지 않게). 숨길 때 지금 탭에 숨긴 줄이 하나도 없었으면 접어 둔다. 표 아래 작은 보조 단추로 열고 접는다.
- 삭제가 되면 보기 열쇠가 있을 때만 `stopAdminView()` → `dropViewKey()` → `router.refresh()`(가입 승인 화면의 글 · 카드는 그대로 남는다).
- 삭제 창은 확인 창 모양 그대로 + 이름 칸. Tab은 이름 칸 · [취소] · [삭제](눌릴 때만) 사이만 돈다. 처음 초점은 이름 칸.

## 4. 문서 (TASK-3)
- `docs/ADR.md` ADR-085, `CLAUDE.md` 예외 한 줄, `docs/UI_GUIDE.md` 관리자 한 줄.

## 결정과 트레이드오프
- service role 키 대신 정의자 함수: 브라우저 + RLS 짜임을 지킨다. 대신 파일은 DB가 못 지워(Storage API만 됨) 화면이 이어서 지운다. 중간에 창을 닫으면 파일이 남을 수 있지만 주 관리자만 열 수 있다.
- 이름을 적게 함: 줄을 잘못 누르는 일을 막는다. DB 함수도 이름을 다시 견준다.

## 위험 / 미해결 질문
- Supabase의 날마다 사본에는 사본 보관 기간(7일) 동안 남는다.
