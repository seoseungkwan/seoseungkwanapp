-- 수입지출 탭: 표 다섯 cashbook_lines(직접 적은 줄) · cashbook_fixed(달마다 나가는 돈) · cashbook_skips(장부에서 뺀 줄) ·
-- cashbook_recipes(치료에 들어가는 재료) · cashbook_settings(재료비 비율 목표) (spec cashbook REQ-13502, design.md 3절, ADR-084)
--
-- 먼저 20261028000000_auth.sql(hospitals) · 20261030000000_precheck_settings.sql(my_hospital_id() · touch_updated_at()) ·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다. 그 함수들은 여기서 다시 만들지 않는다.
-- 두 번 실행해도 그대로다(표 · 색인은 없을 때만 만들고, 제약 · 정책 · 트리거는 지우고 다시 만들고, 권한은 거두고 다시 준다. 이미 있던 줄은 그대로).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 수입지출 탭만 오류 카드다). 옛 사이트는 이 표들을 쓰지 않는다.
--
-- 무엇을 왜: 매출 · 급여 · 입고 · 수납일지 지출은 저마다의 탭 표에서 읽기만 하고(베끼지 않는다), 여기에는 새로 적는 것만 둔다.
--   lines = 날짜 · 들어온 돈/나간 돈 · 항목 · 내용 · 금액(원). fixed = 이름 · 나가는 날(31 = 말일) · 메모 · 끝 달(null = 계속) · 금액 단계 steps [{from, amount}].
--   skips = 그 달 장부에서 뺀 줄의 열쇠(예: 'inv:<입고 id>'). recipes = 통계 치료 묶음 id마다 재료 uses [{src, itemId | name · price, qty}]. settings = 목표 %.
--   환자 정보와 직원 이름은 없다(앱이 전화 · 주민번호 · 메일 모양 글을 보내지 않는다). jsonb 안 모양은 앱 lib/storage/cashbook.ts가 보고 DB는 배열 · 개수 · 크기만 본다.
--   group_id에는 바깥 키를 걸지 않는다(통계에서 묶음을 지워도 화면에 안 나올 뿐이고, 되살리면 다시 보인다).
-- 권한: 승인된 의원 원장의 내 병원 줄만(데스크 · 승인 대기 · 거절은 my_hospital_id()가 null이라 0줄). 관리자가 다른 의원을 보는 중에는
-- 그 의원 줄도 안 보이고 쓰기가 모두 막힌다(restrictive 정책 하나씩, admin_view.sql의 '보기 ×' 표와 같은 글자).
-- hospital_id · id · 시각은 칸 권한이 없어 기본값과 트리거로만 채워진다. 앱의 덮어쓰기(upsert)는 보낸 칸을 모두 고치기 목록에 두므로
-- recipes는 group_id에도 고치기 권한을 준다(바꿔도 내 병원 줄 안이다). 뺀 줄은 넣기와 지우기만이고, recipes · settings는 지우기가 없다

-- ── 직접 적은 줄 ────────────────────────────────────────────────────────────

create table if not exists public.cashbook_lines (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  day date not null,
  kind text not null,
  item text not null,
  memo text not null default '',
  amount bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create index if not exists cashbook_lines_day on public.cashbook_lines (hospital_id, day);
alter table public.cashbook_lines drop constraint if exists cashbook_lines_ok;
alter table public.cashbook_lines add constraint cashbook_lines_ok check ((
  day between date '2000-01-01' and date '2100-12-31'
  and kind in ('in', 'out')
  and item = btrim(item) and char_length(item) between 1 and 30 and item !~ '[[:cntrl:]]'
  and memo = btrim(memo) and char_length(memo) <= 50 and memo !~ '[[:cntrl:]]'
  and amount between 1 and 10000000000) is true);
drop trigger if exists cashbook_lines_touch on public.cashbook_lines;
create trigger cashbook_lines_touch before update on public.cashbook_lines
  for each row execute function public.touch_updated_at();

alter table public.cashbook_lines enable row level security;
revoke all on table public.cashbook_lines from public, anon, authenticated;
grant select, delete on table public.cashbook_lines to authenticated;
grant insert (day, kind, item, memo, amount), update (day, kind, item, memo, amount) on table public.cashbook_lines to authenticated;

drop policy if exists "내 병원 수입지출 줄 읽기" on public.cashbook_lines;
create policy "내 병원 수입지출 줄 읽기" on public.cashbook_lines for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 수입지출 줄 넣기" on public.cashbook_lines;
create policy "내 병원 수입지출 줄 넣기" on public.cashbook_lines for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 수입지출 줄 고치기" on public.cashbook_lines;
create policy "내 병원 수입지출 줄 고치기" on public.cashbook_lines for update to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 수입지출 줄 지우기" on public.cashbook_lines;
create policy "내 병원 수입지출 줄 지우기" on public.cashbook_lines for delete to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.cashbook_lines;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.cashbook_lines as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

-- ── 달마다 나가는 돈 ────────────────────────────────────────────────────────

create table if not exists public.cashbook_fixed (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  name text not null,
  pay_day smallint not null,
  memo text not null default '',
  until_month text,
  steps jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create index if not exists cashbook_fixed_hospital on public.cashbook_fixed (hospital_id);
-- case: 배열이 아닐 때 jsonb_array_length를 부르지 않게(부르면 제약 위반이 아니라 다른 오류가 난다)
alter table public.cashbook_fixed drop constraint if exists cashbook_fixed_ok;
alter table public.cashbook_fixed add constraint cashbook_fixed_ok check ((
  name = btrim(name) and char_length(name) between 1 and 30 and name !~ '[[:cntrl:]]'
  and pay_day between 1 and 31
  and memo = btrim(memo) and char_length(memo) <= 50 and memo !~ '[[:cntrl:]]'
  and (until_month is null or until_month ~ '^\d{4}-(0[1-9]|1[0-2])$')
  and case when jsonb_typeof(steps) = 'array' then jsonb_array_length(steps) between 1 and 120 else false end
  and octet_length(steps::text) <= 8192) is true);
drop trigger if exists cashbook_fixed_touch on public.cashbook_fixed;
create trigger cashbook_fixed_touch before update on public.cashbook_fixed
  for each row execute function public.touch_updated_at();

alter table public.cashbook_fixed enable row level security;
revoke all on table public.cashbook_fixed from public, anon, authenticated;
grant select, delete on table public.cashbook_fixed to authenticated;
grant insert (name, pay_day, memo, until_month, steps), update (name, pay_day, memo, until_month, steps) on table public.cashbook_fixed to authenticated;

drop policy if exists "내 병원 달마다 나가는 돈 읽기" on public.cashbook_fixed;
create policy "내 병원 달마다 나가는 돈 읽기" on public.cashbook_fixed for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 달마다 나가는 돈 넣기" on public.cashbook_fixed;
create policy "내 병원 달마다 나가는 돈 넣기" on public.cashbook_fixed for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 달마다 나가는 돈 고치기" on public.cashbook_fixed;
create policy "내 병원 달마다 나가는 돈 고치기" on public.cashbook_fixed for update to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 달마다 나가는 돈 지우기" on public.cashbook_fixed;
create policy "내 병원 달마다 나가는 돈 지우기" on public.cashbook_fixed for delete to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.cashbook_fixed;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.cashbook_fixed as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

-- ── 장부에서 뺀 줄 ──────────────────────────────────────────────────────────

create table if not exists public.cashbook_skips (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  month text not null,
  key text not null,
  created_at timestamptz not null default now(),
  primary key (hospital_id, month, key));
alter table public.cashbook_skips drop constraint if exists cashbook_skips_ok;
alter table public.cashbook_skips add constraint cashbook_skips_ok check ((
  month ~ '^\d{4}-(0[1-9]|1[0-2])$'
  and key = btrim(key) and char_length(key) between 1 and 80 and key !~ '[[:cntrl:]]') is true);

alter table public.cashbook_skips enable row level security;
revoke all on table public.cashbook_skips from public, anon, authenticated;
grant select, delete on table public.cashbook_skips to authenticated;
grant insert (month, key) on table public.cashbook_skips to authenticated;

drop policy if exists "내 병원 뺀 줄 읽기" on public.cashbook_skips;
create policy "내 병원 뺀 줄 읽기" on public.cashbook_skips for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 뺀 줄 넣기" on public.cashbook_skips;
create policy "내 병원 뺀 줄 넣기" on public.cashbook_skips for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 뺀 줄 지우기" on public.cashbook_skips;
create policy "내 병원 뺀 줄 지우기" on public.cashbook_skips for delete to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.cashbook_skips;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.cashbook_skips as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

-- ── 치료에 들어가는 재료 ────────────────────────────────────────────────────

create table if not exists public.cashbook_recipes (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  group_id uuid not null,
  uses jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (hospital_id, group_id));
alter table public.cashbook_recipes drop constraint if exists cashbook_recipes_ok;
alter table public.cashbook_recipes add constraint cashbook_recipes_ok check ((
  case when jsonb_typeof(uses) = 'array' then jsonb_array_length(uses) <= 50 else false end
  and octet_length(uses::text) <= 16384) is true);
drop trigger if exists cashbook_recipes_touch on public.cashbook_recipes;
create trigger cashbook_recipes_touch before update on public.cashbook_recipes
  for each row execute function public.touch_updated_at();

alter table public.cashbook_recipes enable row level security;
revoke all on table public.cashbook_recipes from public, anon, authenticated;
grant select on table public.cashbook_recipes to authenticated;
grant insert (group_id, uses), update (group_id, uses) on table public.cashbook_recipes to authenticated;

drop policy if exists "내 병원 치료 재료 읽기" on public.cashbook_recipes;
create policy "내 병원 치료 재료 읽기" on public.cashbook_recipes for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 치료 재료 넣기" on public.cashbook_recipes;
create policy "내 병원 치료 재료 넣기" on public.cashbook_recipes for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 치료 재료 고치기" on public.cashbook_recipes;
create policy "내 병원 치료 재료 고치기" on public.cashbook_recipes for update to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.cashbook_recipes;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.cashbook_recipes as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

-- ── 목표 ────────────────────────────────────────────────────────────────────

create table if not exists public.cashbook_settings (
  hospital_id uuid primary key default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  goal smallint not null default 30,
  updated_at timestamptz not null default now());
alter table public.cashbook_settings drop constraint if exists cashbook_settings_ok;
alter table public.cashbook_settings add constraint cashbook_settings_ok check ((goal between 1 and 99) is true);
drop trigger if exists cashbook_settings_touch on public.cashbook_settings;
create trigger cashbook_settings_touch before update on public.cashbook_settings
  for each row execute function public.touch_updated_at();

alter table public.cashbook_settings enable row level security;
revoke all on table public.cashbook_settings from public, anon, authenticated;
grant select on table public.cashbook_settings to authenticated;
grant insert (goal), update (goal) on table public.cashbook_settings to authenticated;

drop policy if exists "내 병원 수입지출 목표 읽기" on public.cashbook_settings;
create policy "내 병원 수입지출 목표 읽기" on public.cashbook_settings for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 수입지출 목표 넣기" on public.cashbook_settings;
create policy "내 병원 수입지출 목표 넣기" on public.cashbook_settings for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 수입지출 목표 고치기" on public.cashbook_settings;
create policy "내 병원 수입지출 목표 고치기" on public.cashbook_settings for update to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.cashbook_settings;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.cashbook_settings as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);
