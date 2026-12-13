-- SAM점검 병원 설정: 표 sam_check_settings(처방-상병 짝 pairs · 지난 통보서에서 깎인 처방 cuts) (spec sam-check REQ-13004, ADR-081)
--
-- 먼저 20261028000000_auth.sql(hospitals) · 20261030000000_precheck_settings.sql(my_hospital_id() · touch_updated_at()) ·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다. 그 함수들은 여기서 다시 만들지 않는다.
-- 두 번 실행해도 그대로다(표는 없을 때만 만들고, 제약 · 정책 · 트리거는 지우고 다시 만들고, 권한은 거두고 다시 준다. 이미 있던 줄은 그대로).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 SAM점검이 병원 짝 없이 점검하고 저장할 때 오류를 보인다). 옛 사이트는 이 표를 쓰지 않는다.
--
-- 무엇을 왜: 병원마다 한 줄. pairs = 병원이 더한 처방-상병 짝 [{code, dx[], mode}], cuts = 통보서에서 모은 [{code, reason, dx3, n, amt, day}].
-- 환자 이름 · 번호 · 진료일 · 차트 글은 없다(앱 lib/storage/samSettings.ts가 정해진 칸만 보내고 개인정보 모양 까닭을 비운다). DB는 종류 · 크기만 본다.
-- 권한: 승인된 의원 원장의 내 병원 줄만 읽고 넣고 고친다(데스크 · 승인 대기 · 거절은 my_hospital_id()가 null). 지우기 없음.
-- hospital_id · updated_at은 칸 권한이 없어 기본값과 트리거로만 채워진다. 관리자 보는 중에는 읽기도 쓰기도 없다(restrictive 정책 하나)

create table if not exists public.sam_check_settings (
  hospital_id uuid primary key default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  pairs jsonb not null default '[]',
  cuts jsonb not null default '[]',
  updated_at timestamptz not null default now());
alter table public.sam_check_settings drop constraint if exists sam_check_settings_ok;
alter table public.sam_check_settings add constraint sam_check_settings_ok check (
  (jsonb_typeof(pairs) = 'array' and jsonb_typeof(cuts) = 'array' and octet_length(pairs::text) + octet_length(cuts::text) <= 400000) is true);
drop trigger if exists sam_check_settings_touch on public.sam_check_settings;
create trigger sam_check_settings_touch before update on public.sam_check_settings
  for each row execute function public.touch_updated_at();

alter table public.sam_check_settings enable row level security;
revoke all on table public.sam_check_settings from public, anon, authenticated;
grant select on table public.sam_check_settings to authenticated;
grant insert (pairs, cuts), update (pairs, cuts) on table public.sam_check_settings to authenticated;

drop policy if exists "내 병원 SAM점검 설정 읽기" on public.sam_check_settings;
create policy "내 병원 SAM점검 설정 읽기" on public.sam_check_settings for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 SAM점검 설정 넣기" on public.sam_check_settings;
create policy "내 병원 SAM점검 설정 넣기" on public.sam_check_settings for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 SAM점검 설정 고치기" on public.sam_check_settings;
create policy "내 병원 SAM점검 설정 고치기" on public.sam_check_settings for update to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.sam_check_settings;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.sam_check_settings as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);
