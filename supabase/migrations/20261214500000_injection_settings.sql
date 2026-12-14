-- 정기 주사 설정: 표 injection_settings(정기 주사 정하기) (spec plan-count REQ-14903)
--
-- 먼저 20261028000000_auth.sql(hospitals)·20261118100000_desk_accounts.sql(my_desk_hospital_id())·20261030000000_precheck_settings.sql(my_hospital_id()·touch_updated_at())·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다. 그 함수들은 여기서 다시 만들지 않는다.
-- 두 번 붙여 넣어도 그대로다(표는 없을 때만 만들고, 제약·정책·트리거는 지우고 다시 만들고, 권한은 거두고 다시 준다. 이미 있던 줄은 그대로).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 환자 탭이 설정을 못 읽어 정기 주사 문자 명단이 오류로 멈춘다).
--
-- 무엇을 왜: 병원마다 한 줄. items = {v:1, items:[주사 이름 · 비트 처방코드 · 차트에 적는 이름 · 맞는 횟수 · 간격 · 다시 맞는 달]}.
-- 약과 코드가 병원마다 달라 병원이 정한다. 줄이 없으면 앱의 기본값(연골주사 A49 · 비타민D A32)이다. 환자 정보는 없다.
-- items에는 기본값을 두지 않는다: 빈 줄이 '주사를 다 지운 병원'으로 읽히면 안 된다.
-- 권한: RLS를 켜고 기본 권한을 모두 거둔 뒤 authenticated에 읽기와 items 넣기·고치기만 준다.
-- hospital_id·updated_at은 칸 권한이 없어 기본값(내 병원 · 지금)으로만 채워진다. 지우기 권한·정책은 없다.
-- 정책은 승인된 의원 원장의 내 병원 줄만(승인 대기·거절은 my_hospital_id()가 null이라 0줄), 데스크는 자기 병원 줄 읽기만(비트 PC의 리비짓 저절로
-- 넣기가 데스크 계정으로도 돈다: 못 읽는 줄을 '정한 것 없음'으로 읽으면 다른 병원 코드로 꼬리표를 붙인다), 그리고 관리자가 다른 의원을 보는 중에는
-- 보는 의원 줄도 안 보이고 쓰기가 모두 막히는 restrictive 정책 하나(revisit_settings와 같은 '보기 ×' 표).
-- check는 NULL을 통과시키므로 묶음 전체를 is true로 감싼다. 안 모양 검사는 앱 lib/patients/injections.ts 한 곳이다

create table if not exists public.injection_settings (
  hospital_id uuid primary key default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  items jsonb not null,
  updated_at timestamptz not null default now());
alter table public.injection_settings drop constraint if exists injection_settings_items_ok;
alter table public.injection_settings add constraint injection_settings_items_ok check (
  (jsonb_typeof(items) = 'object' and items ->> 'v' = '1' and jsonb_typeof(items -> 'items') = 'array' and octet_length(items::text) <= 65536) is true);
drop trigger if exists injection_settings_touch on public.injection_settings;
create trigger injection_settings_touch before update on public.injection_settings
  for each row execute function public.touch_updated_at();

alter table public.injection_settings enable row level security;
revoke all on table public.injection_settings from public, anon, authenticated;
grant select on table public.injection_settings to authenticated;
grant insert (items), update (items) on table public.injection_settings to authenticated;

drop policy if exists "내 병원 정기 주사 설정 읽기" on public.injection_settings;
create policy "내 병원 정기 주사 설정 읽기" on public.injection_settings for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "데스크 정기 주사 설정 읽기" on public.injection_settings;
create policy "데스크 정기 주사 설정 읽기" on public.injection_settings for select to authenticated
  using (hospital_id = (select public.my_desk_hospital_id()));
drop policy if exists "내 병원 정기 주사 설정 넣기" on public.injection_settings;
create policy "내 병원 정기 주사 설정 넣기" on public.injection_settings for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 정기 주사 설정 고치기" on public.injection_settings;
create policy "내 병원 정기 주사 설정 고치기" on public.injection_settings for update to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
-- 보는 중 정책(admin_view.sql ⑤의 '보기 ×' 표와 같은 글자 · 이 표만). permissive 읽기는 더하지 않는다
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.injection_settings;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.injection_settings as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);
