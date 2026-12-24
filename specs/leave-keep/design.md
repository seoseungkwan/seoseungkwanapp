# 설계: 휴가 고치기가 실패해도 원래 휴가 남기기

## 1. DB 함수 하나(`supabase/migrations/20261224200000_leave_keep.sql`)
- `replace_staff_leaves(p_group uuid, p_rows jsonb) returns setof public.staff_leaves`, plpgsql, security invoker, `search_path = ''`
- 인자 검사(22023) → 묶음마다 거래 잠금(`pg_advisory_xact_lock`, 검토 뒤 더함: 잠그지 않으면 뒤 PC의 지우기가 앞 PC의 새 줄을 못 본다) → `delete … where group_id = p_group` → `insert … select from jsonb_to_recordset(p_rows) returning *`. 함수 하나 = 거래 하나라 넣기가 실패하면 지우기도 되돌아간다
- 부른 사람 권한이라 지금 표 권한(지우기 · 일곱 칸 넣기)과 RLS(승인된 내 병원만, 다른 의원 보는 중 쓰기 없음)가 그대로 지킨다. 병원 번호는 받지 않는다(표 기본값 `my_hospital_id()`)
- 지우기 문장이 끝날 때 휴무 줄이 함께 지워지고(외래 키), 넣기 문장이 끝날 때 `staff_leave_link`가 새 휴무 줄을 넣는다 — 지금 두 요청과 같은 차례
- 표 · 칸 · 정책 · 표 권한은 바꾸지 않는다. SQL을 먼저 넣고 사이트를 올린다(옛 사이트는 지금 길 그대로 돈다)

## 2. 저장 층(`src/lib/storage/staff.ts`)
- `StaffClient`에 `rpc`를 더한다. `replaceLeaveGroup`은 `cleanLeaves` 뒤 `rpc('replace_staff_leaves', { p_group, p_rows })` 하나. 답 읽기는 넣기와 같은 `toLeave`

## 3. 체험판(`src/lib/demo/packs/office/staff.ts`)
- `rpc.replace_staff_leaves`: 바꾸기 전에 겹치는 날(다른 묶음 · 새 줄끼리)을 먼저 보고 23505, 그다음 지우고 넣는다

## 4. 화면
- `LeaveEditor`는 그대로다(실패하면 휴가를 다시 읽는 것도 그대로 — 이제는 다른 PC가 넣은 휴가를 보이려는 것). 사실과 달라진 주석만 고친다
