-- 수납일지 고친 칸 함께 보기 서버 표: 고친 칸 하나마다 한 줄(sunap_edits)·처음 마감 때 굳힌 그날 한 줄(sunap_fixed),
-- 트리거 함수 둘(sunap_share_touch — 고친 시각, sunap_share_prune — 90일 지우기) (spec sunap-share REQ-1101, design.md 3절, ADR-061)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(앱·CLI는 실행하지 않는다).
-- 먼저 20261028000000_auth.sql(hospitals)·20261116000000_sunap.sql·20261118100000_desk_accounts.sql(my_desk_hospital_id()·my_clinic_hospital_id())·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다(지금 모든 migration 뒤에 붙인다).
-- my_hospital_id()·my_desk_hospital_id()·my_clinic_hospital_id()·admin_view_hospital_id()는 여기서 다시 만들지 않는다(글자·권한 그대로).
-- 두 번 붙여 넣어도 그대로다(표는 없을 때만 만들고, 함수·트리거는 바꿔 쓰고, 권한은 거두고 다시 주고, 정책은 지우고 다시 만든다. 이미 있던 줄은 그대로).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다(표가 없으면 수납일지 [저장]·저절로 저장이 '서버에 저장 못 함'이 되고
-- [마감하기]도 고정값 저장에서 막힌다). 이 파일만 먼저 붙인 동안에도 옛 사이트는 그대로 돈다(옛 사이트는 새 표를 읽지 않는다).
--
-- 무엇을 왜(ADR-061): 수납일지 장부에서 직원이 고친 칸(금액 넷·Block·물리치료·직접 고른 다음 예약·비고)과 처음 마감 때 굳힌
-- 예약 종류·늦은 마감을 차트번호와 함께 서버에 둬, 그 의원의 다른 비트 PC가 자기 비트에서 읽은 줄에 합쳐 본다.
-- 환자 이름·전화·주민번호·접수 시각·내원 구분·처방코드·비트 금액·예약 메모는 두지 않는다(칸이 없다). 비고가 개인정보 모양이면 앱이 보내지 않는다.
-- 되돌린 칸은 값 없는 줄(value null)로 남겨 다른 PC에서도 지워지게 한다. 같은 칸은 서버에 나중에 닿은 값이 이긴다(칸마다 한 줄).
-- 마감·마감 풀기 상태는 sunap_days가 기준이다(이 표들에 마감 칸은 없다). sunap_fixed는 마감을 풀어도 남는다.
-- 장부는 오늘−62일까지만 열므로, 한국 오늘−90일보다 이른 날의 줄은 넣을 때 DB가 지운다(넣은 사람 병원 줄만).
--
-- 권한: 로그인 안 한 사용자(anon)는 아무것도 못 한다. 두 표 모두 public·anon·authenticated 권한을 다 거둔 뒤 읽기와 칸 단위 넣기·고치기만 준다
-- (지우기 없음). hospital_id·updated_at은 칸 권한이 없어 DB가 정한다. 원장 = my_hospital_id(), 데스크 = my_desk_hospital_id().
-- 관리자 다른 의원 보기(ADR-046)는 restrictive 하나로 막는다(보는 중이면 0줄·쓰기 거부, 예약 줄 calendar_appts·gcal_*와 같다).
-- 승인 대기·거절 병원과 병원 없는 사용자는 아무 줄도 못 보고 못 넣는다

-- 고친 칸 하나마다 한 줄. value null = 지운 칸(되돌림도 다른 PC에 퍼지게 줄을 남긴다)
create table if not exists public.sunap_edits (
  hospital_id uuid not null default public.my_clinic_hospital_id() references public.hospitals (id) on delete cascade,
  work_date date not null,
  chart text not null check (char_length(chart) between 1 and 20 and chart !~ '[[:cntrl:]]'),
  field text not null check (field in ('cash', 'card', 'transfer', 'unpaid', 'block', 'pt', 'rsv', 'note')),
  value jsonb check (
    value is null
    or (field in ('cash', 'card', 'transfer', 'unpaid') and jsonb_typeof(value) = 'number' and (value #>> '{}') ~ '^[0-9]{1,8}$')
    or (field in ('block', 'pt') and jsonb_typeof(value) = 'boolean')
    or (field = 'rsv' and jsonb_typeof(value) = 'string' and (value #>> '{}') ~ '^(none|inj|visit|etc|k[a-z0-9]{6})$')
    or (field = 'note' and jsonb_typeof(value) = 'string' and char_length(value #>> '{}') between 1 and 100)
  ),
  updated_at timestamptz not null default now(),
  primary key (hospital_id, work_date, chart, field)
);
-- 하루 한 줄: 처음 마감 때 굳힌 예약 종류(차트번호 → none·unknown·종류 id)와 늦은 마감. 마감을 풀어도 남는다
create table if not exists public.sunap_fixed (
  hospital_id uuid not null default public.my_clinic_hospital_id() references public.hospitals (id) on delete cascade,
  work_date date not null,
  late boolean not null default false,
  fixed jsonb not null default '{}'::jsonb check (jsonb_typeof(fixed) = 'object' and octet_length(fixed::text) <= 60000),
  updated_at timestamptz not null default now(),
  primary key (hospital_id, work_date)
);

-- 고친 시각: 고칠 때마다(upsert가 겹친 줄을 고칠 때도) DB 지금 시각. 넣을 때는 기본값 now()
create or replace function public.sunap_share_touch() returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

-- 90일 지우기: calendar_appts_prune·gcal_fixes_prune과 같은 모양(지울 줄이 있을 때만 지우는 문장). 사용자에게 두 표 지우기 권한이 없어
-- 함수 주인 권한으로 지운다. 지우는 줄은 넣은 사람의 병원(my_clinic_hospital_id()) 것뿐이고, 병원이 없으면(운영자 등) 아무것도 안 한다
create or replace function public.sunap_share_prune() returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_clinic_hospital_id();
  v_cutoff date := ((now() at time zone 'Asia/Seoul')::date - 90);
begin
  if v_hospital is null then
    return null;
  end if;
  if exists (select 1 from public.sunap_edits e where e.hospital_id = v_hospital and e.work_date < v_cutoff) then
    delete from public.sunap_edits e where e.hospital_id = v_hospital and e.work_date < v_cutoff;
  end if;
  if exists (select 1 from public.sunap_fixed f where f.hospital_id = v_hospital and f.work_date < v_cutoff) then
    delete from public.sunap_fixed f where f.hospital_id = v_hospital and f.work_date < v_cutoff;
  end if;
  return null;
end
$$;

-- 트리거만 부른다(누구도 바로 부르지 못하게)
revoke all on function public.sunap_share_touch() from public, anon, authenticated;
revoke all on function public.sunap_share_prune() from public, anon, authenticated;

create or replace trigger sunap_edits_touch before update on public.sunap_edits
  for each row execute function public.sunap_share_touch();
create or replace trigger sunap_fixed_touch before update on public.sunap_fixed
  for each row execute function public.sunap_share_touch();
create or replace trigger sunap_edits_prune after insert on public.sunap_edits
  for each statement execute function public.sunap_share_prune();
create or replace trigger sunap_fixed_prune after insert on public.sunap_fixed
  for each statement execute function public.sunap_share_prune();

alter table public.sunap_edits enable row level security;
alter table public.sunap_fixed enable row level security;

-- Supabase는 새 표에 anon·authenticated 모든 권한을 기본으로 준다. 먼저 다 거두고 필요한 것만 준다
revoke all on table public.sunap_edits from public, anon, authenticated;
revoke all on table public.sunap_fixed from public, anon, authenticated;

-- 고친 칸: 읽기, 넣기·고치기는 네 칸(지우기 없음). upsert(onConflict hospital_id,work_date,chart,field)가 보낸 칸을 모두 SET에 쓴다
grant select on table public.sunap_edits to authenticated;
grant insert (work_date, chart, field, value), update (work_date, chart, field, value) on table public.sunap_edits to authenticated;

-- 고정값: 읽기, 넣기·고치기는 세 칸(지우기 없음). upsert(onConflict hospital_id,work_date)가 보낸 칸을 모두 SET에 쓴다
grant select on table public.sunap_fixed to authenticated;
grant insert (work_date, late, fixed), update (work_date, late, fixed) on table public.sunap_fixed to authenticated;

-- (select …): 줄마다가 아니라 문장마다 한 번 계산한다(Supabase 권장). 승인 안 된 병원·데스크 아님은 null이라 아무 줄과도 같지 않다
drop policy if exists "승인된 내 병원 수납 고친 칸만" on public.sunap_edits;
create policy "승인된 내 병원 수납 고친 칸만" on public.sunap_edits
  for all to authenticated
  using (hospital_id = (select public.my_hospital_id()))
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "데스크 수납 고친 칸" on public.sunap_edits;
create policy "데스크 수납 고친 칸" on public.sunap_edits
  for all to authenticated
  using (hospital_id = (select public.my_desk_hospital_id()))
  with check (hospital_id = (select public.my_desk_hospital_id()));

drop policy if exists "승인된 내 병원 수납 고정값만" on public.sunap_fixed;
create policy "승인된 내 병원 수납 고정값만" on public.sunap_fixed
  for all to authenticated
  using (hospital_id = (select public.my_hospital_id()))
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "데스크 수납 고정값" on public.sunap_fixed;
create policy "데스크 수납 고정값" on public.sunap_fixed
  for all to authenticated
  using (hospital_id = (select public.my_desk_hospital_id()))
  with check (hospital_id = (select public.my_desk_hospital_id()));

-- 관리자 다른 의원 보기: 보는 중이면 그 의원 줄만 남기고(원장·데스크 정책과 겹치지 않아 0줄) 쓰기를 모두 막는다(admin_view.sql 글 그대로).
-- '관리자 보는 의원 읽기'는 더하지 않는다(예약 줄 calendar_appts·gcal_*와 같다)
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.sunap_edits;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.sunap_edits
  as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.sunap_fixed;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.sunap_fixed
  as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);
