-- 휴가 고치기를 한 번에 (spec leave-keep REQ-20201, design.md 1절)
-- 무엇: 함수 하나만 더한다. 표 · 칸 · 정책 · 표 권한은 그대로다.
--   replace_staff_leaves(p_group, p_rows) = 그 휴가 묶음의 옛 줄을 지우고 새 줄을 같은 묶음 번호로 넣은 뒤 새 줄을 돌려준다.
--   넣기가 하나라도 안 되면(그날 휴가가 이미 있음 · 칸 규칙) 지우기까지 되돌아가 원래 휴가와 예약 달력 휴무 줄이 그대로 남는다
-- 실행: 운영자가 Supabase SQL로 이 파일 전체를 한 번 실행한다. 두 번 실행해도 그대로다.
-- 차례: 20261121000000_staff.sql · 20261124000000_admin_view.sql 뒤. 이 파일을 먼저 넣고 그다음 사이트에 올린다.
-- 권한: 부른 사람 권한 그대로다(표 권한 + RLS가 승인된 내 병원 줄만, 다른 의원을 보는 중이면 쓰기를 막는다). 병원 번호는 받지 않고 표 기본값이 정한다.
create or replace function public.replace_staff_leaves(p_group uuid, p_rows jsonb)
returns setof public.staff_leaves
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- 빈 목록을 받으면 지우기만 하게 되므로 먼저 막는다
  if p_group is null or jsonb_typeof(p_rows) is distinct from 'array' or p_rows = '[]'::jsonb then
    raise exception 'bad leave rows' using errcode = '22023';
  end if;

  -- 두 PC가 같은 묶음을 같은 순간에 고치면 뒤에 온 쪽이 기다렸다가 앞이 넣은 줄까지 지운다(없으면 두 결과가 함께 남을 수 있다)
  perform pg_advisory_xact_lock(hashtextextended('staff_leaves:' || p_group::text, 0));

  delete from public.staff_leaves l where l.group_id = p_group;

  return query
    insert into public.staff_leaves (group_id, staff_id, day, kind, part, paid, memo)
    select p_group, r.staff_id, r.day, r.kind, r.part, r.paid, r.memo
      from jsonb_to_recordset(p_rows) as r (staff_id uuid, day date, kind text, part text, paid boolean, memo text)
    returning *;
end
$$;

-- 함수는 기본으로 public이 부를 수 있고, Supabase는 anon에도 준다. 다 거두고 authenticated에만 준다
revoke all on function public.replace_staff_leaves(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.replace_staff_leaves(uuid, jsonb) to authenticated;
