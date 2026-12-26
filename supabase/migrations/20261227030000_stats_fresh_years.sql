-- 신환 1년 저장본: 표 stats_fresh_years(병원마다 한 줄 — 신환이 처음 온 뒤 1년 동안의 매출 · 온 날과 매출이 어느 분에게서 나왔는지 센 합계)
-- (spec fresh-year REQ-21903, design.md '3. DB', ADR-115)
--
-- 먼저 20261028000000_auth.sql(hospitals · my_hospital_id()) · 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다.
-- 두 번 넣어도 그대로다(표는 없을 때만 만들고, 정책 · 트리거는 지우고 다시 만들고, 권한은 거두고 다시 준다).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 [신환 1년]이 읽기 오류 카드다. 다른 화면은 그대로다).
--
-- 무엇을 왜: 비트 PC에서 한 번 센 숫자를 비트 없는 PC · 폰 · 원장님 방 · 관리자 보는 화면에서도 보려고 합계만 저장한다.
-- 몸 body = 판 v 1 · 센 스물네 달 from · to · 처방 묶음 이름 names · 처음 온 달마다 months · 1년 매출 크기마다 분 수 bands ·
-- 처음 온 날 받은 묶음마다 first · 달마다 어느 분에게서 shares · 매출이 많은 위 몇 % top. 환자 번호 · 차트번호 · 이름 · 날짜마다의 줄은 없고,
-- 신환이 20명 안 되는 묶음과 5명 안 되는 위 몇 %는 앱이 싣지 않는다.
-- DB는 몸이 객체 · v 1 · 글자 131,072바이트까지만 막는다. 안 모양 검사는 앱 lib/analytics/freshYear/check.ts 한 곳이다.
--
-- 권한: stats_courses(ADR-114)와 같다. RLS를 켜고 기본 권한을 모두 거둔 뒤, 로그인한 사용자에게 읽기와 몸 칸(body) 넣기 · 고치기만 준다.
-- 지우기 권한 · 정책은 없다. hospital_id · updated_at은 칸 권한이 없어 DB가 정한다(내 병원 · 지금). 정책은 승인된 의원 원장의 내 병원 줄만
-- (데스크 · 승인 대기 · 거절은 my_hospital_id()가 null이라 0줄, 넣기 42501), 관리자가 다른 의원을 보는 중이면 그 의원 줄을 읽기만 한다.
-- 로그인 안 한 사용자는 아무것도 못 한다

create table if not exists public.stats_fresh_years (
  hospital_id uuid primary key default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  body jsonb not null,
  updated_at timestamptz not null default now(),
  constraint stats_fresh_years_body_check check ((
    jsonb_typeof(body) = 'object'
    and body -> 'v' = '1'::jsonb
    and octet_length(body::text) <= 131072
  ) is true)
);

alter table public.stats_fresh_years enable row level security;
revoke all on table public.stats_fresh_years from public, anon, authenticated;
grant select on table public.stats_fresh_years to authenticated;
grant insert (body), update (body) on table public.stats_fresh_years to authenticated;

drop policy if exists "내 병원 신환 1년 읽기" on public.stats_fresh_years;
create policy "내 병원 신환 1년 읽기" on public.stats_fresh_years for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 신환 1년 넣기" on public.stats_fresh_years;
create policy "내 병원 신환 1년 넣기" on public.stats_fresh_years for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 신환 1년 고치기" on public.stats_fresh_years;
create policy "내 병원 신환 1년 고치기" on public.stats_fresh_years for update to authenticated
  using (hospital_id = (select public.my_hospital_id()))
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "관리자 보는 의원 읽기" on public.stats_fresh_years;
create policy "관리자 보는 의원 읽기" on public.stats_fresh_years for select to authenticated
  using (hospital_id = (select public.admin_view_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_fresh_years;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_fresh_years as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

-- 고친 시각은 늘 서버 시각이다
create or replace function public.stats_fresh_years_touch() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.stats_fresh_years_touch() from public, anon, authenticated;
drop trigger if exists stats_fresh_years_touch on public.stats_fresh_years;
create trigger stats_fresh_years_touch before update on public.stats_fresh_years
  for each row execute function public.stats_fresh_years_touch();
