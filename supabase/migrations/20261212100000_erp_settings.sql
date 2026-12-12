-- ERP 마감 코드 설정: 표 erp_settings(비트 설정 bit · 의사랑 설정 uis) (spec erp-tab REQ-11403, design.md 3절)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(앱·CLI는 실행하지 않는다).
-- 먼저 20261028000000_auth.sql(hospitals)·20261030000000_precheck_settings.sql(my_hospital_id()·touch_updated_at())·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다. 그 함수들은 여기서 다시 만들지 않는다.
-- 두 번 붙여 넣어도 그대로다(표는 없을 때만 만들고, 제약·정책·트리거는 지우고 다시 만들고, 권한은 거두고 다시 준다. 이미 있던 줄은 그대로).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다(없으면 ERP 마감 탭이 설정을 못 읽어 오류 카드이고 [목록 만들기]·[저장]이 막힌다.
-- 다른 탭은 이 표를 쓰지 않아 그대로다).
--
-- 무엇을 왜: 병원마다 한 줄. bit = 비트 병원의 코드 설정, uis = 의사랑 병원의 코드 설정(ERP 마감일지 줄마다 셀 처방 코드 · 기타 줄 이름 ·
-- 예약 메모 번호 · 매출 규칙). 칸이 비어 있으면(null) 아직 저장한 적이 없는 것이라 화면이 '처음 한 번' 띠를 보인다. 환자 정보는 없다.
-- 권한: RLS를 켜고 기본 권한을 모두 거둔 뒤 authenticated에 읽기와 두 칸(bit·uis) 넣기·고치기만 준다.
-- hospital_id·updated_at은 칸 권한이 없어 기본값(내 병원 · 지금)과 트리거로만 채워진다. 지우기 권한·정책은 없다.
-- 정책은 승인된 의원 원장의 내 병원 줄만(데스크·승인 대기·거절은 my_hospital_id()가 null이라 0줄), 그리고 관리자 보는 중에는
-- 보는 의원 줄도 안 보이고 쓰기가 모두 막히는 restrictive 정책 하나(admin_view.sql의 '보기 ×' 표와 같은 글자).
-- check는 NULL을 통과시키므로 빈 칸이 아니면 묶음 전체를 is true로 감싼다. 안 모양 검사는 앱 lib/erp/settings.ts 한 곳이다

create table if not exists public.erp_settings (
  hospital_id uuid primary key default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  bit jsonb,
  uis jsonb,
  updated_at timestamptz not null default now());
alter table public.erp_settings drop constraint if exists erp_settings_bit_ok;
alter table public.erp_settings add constraint erp_settings_bit_ok check (
  bit is null or (jsonb_typeof(bit) = 'object' and bit ->> 'v' = '1' and octet_length(bit::text) <= 65536) is true);
alter table public.erp_settings drop constraint if exists erp_settings_uis_ok;
alter table public.erp_settings add constraint erp_settings_uis_ok check (
  uis is null or (jsonb_typeof(uis) = 'object' and uis ->> 'v' = '1' and octet_length(uis::text) <= 65536) is true);
drop trigger if exists erp_settings_touch on public.erp_settings;
create trigger erp_settings_touch before update on public.erp_settings
  for each row execute function public.touch_updated_at();

alter table public.erp_settings enable row level security;
revoke all on table public.erp_settings from public, anon, authenticated;
grant select on table public.erp_settings to authenticated;
grant insert (bit, uis), update (bit, uis) on table public.erp_settings to authenticated;

drop policy if exists "내 병원 ERP 설정 읽기" on public.erp_settings;
create policy "내 병원 ERP 설정 읽기" on public.erp_settings for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 ERP 설정 넣기" on public.erp_settings;
create policy "내 병원 ERP 설정 넣기" on public.erp_settings for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 ERP 설정 고치기" on public.erp_settings;
create policy "내 병원 ERP 설정 고치기" on public.erp_settings for update to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
-- 보는 중 정책(admin_view.sql ⑤의 '보기 ×' 표와 같은 글자 · 이 표만). permissive 읽기는 더하지 않는다
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.erp_settings;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.erp_settings as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);
