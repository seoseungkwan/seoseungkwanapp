-- 주사치료 현황 저장 묶음 병원마다 고르기 DB: auto_upload_plans에 칸 inj_group(관리자가 고른 처방 묶음 id)과
-- 정의자 함수 둘 auto_upload_inj_group()·set_auto_upload_inj_group(uuid, uuid) (spec inj-group REQ-8301, design.md '1. DB')
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(앱·CLI는 실행하지 않는다). 사용자 OK 뒤에.
-- 먼저: 20261105000100_stats_rx_groups.sql · 20261118100000_desk_accounts.sql · 20261124000000_admin_view.sql ·
-- 20261124010000_admin_sync.sql이 들어가 있어야 한다 — 이 파일은 그 파일들의 stats_rx_groups·auto_upload_plans 표와
-- my_hospital_id()·my_desk_hospital_id()·admin_view_hospital_id()·admins 표를 부르기만 한다(다시 만들지 않는다).
-- 두 번 붙여 넣어도 그대로다(칸은 없을 때만 더하고, 함수는 바꿔 쓰고, 권한은 거두고 다시 준다. 이미 있던 계획 줄·고른 묶음은 그대로).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다. 안 붙인 동안 새 사이트는 고른 묶음 읽기가 실패해 주사치료 현황 저장만
-- 건너뛰고(통계 탭 저장 없음 · 저절로 올리기 inj-week 할 일 없음, 다른 일은 그대로 — 기본 규칙 장으로 덮지 않음), 관리자 고르기는
-- 오류 줄을 보인다. 이 파일만 먼저 붙인 동안에도 옛 사이트는 그대로 돈다(아무도 이 칸·함수를 부르지 않는다).
--
-- 무엇을 왜: 다른 병원 저장본이 기본 규칙(이름에 '주사'가 든 첫 묶음)으로 세어지는데 그 병원은 다른 묶음이 더 많다
-- (사용자 2026-12-03 "저장할 묶음을 병원마다 고를 수 있게"). 관리자가 보는 의원 카드에서 그 병원 처방 묶음 하나를 고르면
-- 그 묶음 id를 그 병원 계획 줄(auto_upload_plans — 관리자가 병원마다 정하는 저절로 올리기 설정, months와 같은 자리)에 둔다.
-- id로 두어 그 병원이 묶음 처방·이름을 고쳐도 고른 것이 남고, 그 묶음 줄을 지우면(save_stats_rx_groups가 뺌) 바깥 키가 null로
-- 돌린다(null = 기본 규칙). 읽기는 보는 의원 → 승인된 원장의 내 병원 → 승인된 의원 데스크의 병원 차례로 한 병원의 id 하나만 준다.
-- 고르기는 관리자(admins에 자기 줄)만 — 보는 중 정의자 쓰기를 DB가 막지 않는 것은 ADR-046 트레이드오프 그대로이고,
-- 관리자 확인이 먼저라 의원·데스크는 못 쓴다.
-- 지금 함수(my_auto_upload_plan·desk_upload_plan·admin_auto_upload_list·set_auto_upload_months)와 다른 표·정책·표 권한·RLS는
-- 하나도 바꾸지 않는다(칸 하나와 함수 둘을 더하기만). 환자 자료는 들어가지 않는다(서버에는 묶음 id 하나뿐).
--
-- 권한: auto_upload_plans는 지금처럼 표 권한·정책이 없다(정의자 함수로만). 두 함수는 로그인한 사용자(authenticated)만 실행하고
-- PUBLIC·anon은 못 한다. 고르기는 관리자가 아니면 42501(인자 검사보다 먼저), 병원이 null·승인되지 않음이거나
-- 묶음이 그 병원 것이 아니거나 처방이 비었으면 22023.

-- ① 칸: 고른 묶음 id(없으면 null = 기본 규칙). 그 묶음 줄을 지우면 null
alter table public.auto_upload_plans
  add column if not exists inj_group uuid references public.stats_rx_groups (id) on delete set null;

-- ② 읽기: 읽을 병원(보는 의원 → 내 병원(원장) → 데스크 병원)의 고른 묶음 id. 줄·값·읽을 병원이 없으면 null
create or replace function public.auto_upload_inj_group()
returns uuid language sql stable security definer set search_path = ''
as $$
  select p.inj_group from public.auto_upload_plans p
   where p.hospital_id = coalesce(public.admin_view_hospital_id(), public.my_hospital_id(), public.my_desk_hospital_id())
$$;

-- ③ 고르기(관리자만): 승인된 병원의 처방이 든 그 병원 묶음, 또는 null(고른 묶음 없음). 줄이 없으면 months 기본 2로 새 줄,
-- 있으면 inj_group·updated_at만 바꾼다(months·상태 줄은 그대로)
create or replace function public.set_auto_upload_inj_group(p_hospital_id uuid, p_group_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  if p_hospital_id is null
     or not exists (select 1 from public.hospitals h where h.id = p_hospital_id and h.status = 'approved')
     or (p_group_id is not null and not exists (
           select 1 from public.stats_rx_groups g
            where g.id = p_group_id and g.hospital_id = p_hospital_id and cardinality(g.codes) > 0)) then
    raise exception 'inj group not allowed' using errcode = '22023';
  end if;
  insert into public.auto_upload_plans (hospital_id, inj_group) values (p_hospital_id, p_group_id)
  on conflict (hospital_id) do update set inj_group = excluded.inj_group, updated_at = now();
end;
$$;

-- 권한: Postgres는 새 함수를 PUBLIC에, Supabase는 anon·authenticated에도 연다. 다 거두고 authenticated에만 실행을 준다
revoke all on function public.auto_upload_inj_group() from public, anon, authenticated;
revoke all on function public.set_auto_upload_inj_group(uuid, uuid) from public, anon, authenticated;
grant execute on function public.auto_upload_inj_group() to authenticated;
grant execute on function public.set_auto_upload_inj_group(uuid, uuid) to authenticated;
