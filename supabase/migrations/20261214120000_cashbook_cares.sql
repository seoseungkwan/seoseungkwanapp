-- 수입지출 탭: 표 하나 cashbook_cares(치료별 재료비에서 추가 · 고침 · 지운 치료) (spec cashbook REQ-13513, design.md 10절, ADR-084)
--
-- 먼저 20261028000000_auth.sql(hospitals) · 20261030000000_precheck_settings.sql(my_hospital_id() · touch_updated_at()) ·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다.
-- 그 함수들은 여기서 다시 만들지 않는다.
-- 두 번 실행해도 그대로다(표는 없을 때만 만들고, 제약 · 정책 · 트리거는 지우고 다시 만들고, 권한은 거두고 다시 준다. 이미 있던 줄은 그대로).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 수입지출 탭만 오류 카드다). 옛 사이트는 이 표를 쓰지 않는다.
--
-- 무엇을 왜: 치료별 재료비의 치료 목록은 통계의 치료 묶음(stats_rx_groups)을 따라간다. 여기에는 다르게 한 것만 둔다(통계 · 대시보드 묶음은 안 바뀐다).
--   id = 통계 묶음 id면 그 묶음을 덮는 줄, 아니면 여기서 추가한 치료(앱이 지은 id). 재료(cashbook_recipes.group_id)도 같은 id를 쓴다.
--   name · codes가 null이면 통계 묶음 그대로, pay(1건 받는 돈, 원)가 null이면 처방 금액대로, hidden = 표에서 지움(다시 넣을 수 있게 줄은 남긴다).
--   통계 묶음 id에 바깥 키를 걸지 않는다(통계에서 묶음을 지워도 화면에 안 나올 뿐이다). 환자 정보는 없다(앱이 전화 · 주민번호 · 메일 모양 이름을 보내지 않는다).
-- 권한: cashbook_recipes와 같다 — 승인된 의원 원장의 내 병원 줄만 읽기 · 넣기 · 고치기(지우기 없음), 보는 중인 관리자에게는 안 보이고 못 쓴다.
-- hospital_id · 시각은 칸 권한이 없어 기본값과 트리거로만 채워진다. 앱의 덮어쓰기(upsert)는 보낸 칸을 모두 고치기 목록에 두므로 id에도 고치기 권한을 준다

create table if not exists public.cashbook_cares (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  id uuid not null,
  name text,
  codes text[],
  pay integer,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (hospital_id, id));
-- 처방 코드: 1,000개까지, 하나에 1~100자, 빈 칸(null) · 제어 문자 없음(통계 묶음의 stats_rx_group_codes_ok와 같은 규칙).
-- null이 섞이면 '' <> all(...)이 null이 되어 끝의 is true에서 걸린다. 줄바꿈으로 이어 100자 넘는 코드를 찾으므로 줄바꿈(제어 문자)은 따로 본다
alter table public.cashbook_cares drop constraint if exists cashbook_cares_ok;
alter table public.cashbook_cares add constraint cashbook_cares_ok check ((
  (name is null or (name = btrim(name) and char_length(name) between 1 and 30 and name !~ '[[:cntrl:]]'))
  and (codes is null or (cardinality(codes) <= 1000 and '' <> all (codes)
    and array_to_string(codes, '') !~ '[[:cntrl:]]' and array_to_string(codes, E'\n') !~ '[^\n]{101}'))
  and (pay is null or pay between 1 and 100000000)) is true);
drop trigger if exists cashbook_cares_touch on public.cashbook_cares;
create trigger cashbook_cares_touch before update on public.cashbook_cares
  for each row execute function public.touch_updated_at();

alter table public.cashbook_cares enable row level security;
revoke all on table public.cashbook_cares from public, anon, authenticated;
grant select on table public.cashbook_cares to authenticated;
grant insert (id, name, codes, pay, hidden), update (id, name, codes, pay, hidden) on table public.cashbook_cares to authenticated;

drop policy if exists "내 병원 치료 줄 읽기" on public.cashbook_cares;
create policy "내 병원 치료 줄 읽기" on public.cashbook_cares for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 치료 줄 넣기" on public.cashbook_cares;
create policy "내 병원 치료 줄 넣기" on public.cashbook_cares for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 치료 줄 고치기" on public.cashbook_cares;
create policy "내 병원 치료 줄 고치기" on public.cashbook_cares for update to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.cashbook_cares;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.cashbook_cares as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);
