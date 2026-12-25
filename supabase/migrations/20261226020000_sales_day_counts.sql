-- 날마다 처방 건수를 하루 한 줄로 읽기 (spec stats-deep-daily REQ-21302, design.md 1절)
-- 무엇: 읽기 함수 하나만 더한다. 표 · 칸 · 정책 · 표 권한은 그대로다. 저장된 자료를 바꾸지 않는다.
--   sales_day_counts(p_from, p_to) = 그 범위의 날마다 {처방 코드: 건수} 한 줄(날 차례). 줄이 없는 날은 나오지 않는다.
-- 왜: 25달이면 sales_day_codes가 6만 줄이 넘어 화면이 1,000줄씩 60번 읽어야 한다. 하루 한 줄이면 두 번이면 된다.
-- 실행: 운영자가 Supabase SQL로 이 파일 전체를 한 번 실행한다. 두 번 실행해도 그대로다.
-- 차례: 20261114000000_sales_day_codes.sql · 20261124000000_admin_view.sql 뒤. 이 파일을 먼저 넣고 그다음 사이트에 올린다.
-- 권한: 부른 사람 권한 그대로다(표 권한 + RLS). 병원은 받지 않고 sales_code_totals와 같이 read_hospital_id()가 정한다
--   (내 병원, 관리자가 다른 의원을 보는 중이면 그 의원). 환자 칸은 표에 없다.
create or replace function public.sales_day_counts(p_from date, p_to date)
  returns table (day date, counts jsonb) language sql stable security invoker set search_path = ''
as $$
  select d.day, jsonb_object_agg(d.code, d.count)
  from public.sales_day_codes d where d.hospital_id = (select public.read_hospital_id()) and d.day between p_from and p_to
  group by d.day order by d.day
$$;

-- 함수는 기본으로 public이 부를 수 있고, Supabase는 anon에도 준다. 다 거두고 authenticated에만 준다
revoke all on function public.sales_day_counts(date, date) from public, anon, authenticated;
grant execute on function public.sales_day_counts(date, date) to authenticated;
