-- 통계 탭 관점별 정리(stats-board): 저장본 표 stats_snapshots 넓히기(기간 열쇠 ytd · 칸 board · board 몸 1,048,576바이트),
-- 새 표 넷 stats_report_templates(보고 틀 이름·항목 차례) · stats_ad_costs(달·광고비) · stats_doctor_goals(달·원장님 코드·내원·신환·매출 목표)
-- · stats_group_goals(묶음 열쇠·주 목표 건수), 정의자 함수 stats_peer_medians(비슷한 병원 가운데값)
-- (spec stats-board REQ-10008 AC-10008.1~5, design.md §6. 비슷한 병원 가운데값은 ADR-068)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(사용자가 OK한 뒤에만. 앱·CLI는 실행하지 않는다).
-- 먼저 20261028000000_auth.sql(hospitals)·20261030000000_precheck_settings.sql(touch_updated_at())·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())·20261204000000_stats_snapshots.sql(stats_snapshots)이
-- 들어가 있어야 한다(그 앞 모든 migration도). my_hospital_id()는 C1 글자 그대로 다시 만든다(다른 공용 함수는 만들지도 바꾸지도 않는다).
-- 두 번 붙여 넣어도 그대로다(표는 없을 때만 만들고, 제약·정책·트리거는 같은 이름을 지우고 다시 만들고, 함수는 같은 글로 바꿔 쓰고,
-- 권한은 거두고 다시 준다. 이미 있던 저장본 줄과 새 표 줄·저장 시각은 그대로다).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다(웹 배포보다 먼저. 없으면 새 웹의 저절로 올리기가 board · ytd 줄을 저장하지 못해
-- 그 열쇠 저장만 실패하고, 설정 '통계 목표·광고비' 칸 · 보고 탭 [틀로 저장] · 비슷한 병원 카드가 읽기·저장 오류를 보인다. 다른 화면은 그대로다).
-- 이 파일만 먼저 붙인 동안에도 옛 사이트는 그대로 돈다(옛 열쇠·칸 줄은 그대로 들어가고, 새 표·함수는 옛 사이트가 부르지 않는다).
--
-- 무엇을 왜(stats-board, 사용자 2026-12-05 명세 승인): 통계 탭을 관점별 카드 100개로 다시 짜면서 비트 PC Worker가 센 새 합계를
-- 저장본 새 칸 board로 저장하고(비트 PC가 아닌 곳·관리자 보는 의원이 같은 카드를 그리게), 올해 누적 열쇠 ytd(1/1~지난달 말일)를 더한다.
-- 짝 검사(all ↔ wide·report)는 그대로라 board는 q7d·q30d·q90d·q12m·m01~m12·ytd 열쇠에만, ytd는 bit·split·rx·board 칸에만 들어간다.
-- 칸 검사·몸 크기 검사는 이름으로 지우고 다시 만든다(옛 줄은 새 검사에도 맞아 그대로다). 데스크 함수 둘(desk_snapshot_marks·
-- desk_upsert_snapshots)과 새것 유지 트리거는 바꾸지 않는다 — 데스크 길도 board · ytd 줄을 같이 저장한다.
-- 새 표 넷은 설정·보고 탭에서 원장이 적는 값이다: 보고 틀(틀 id 6개 · 항목 id 목록 0~100개, 보낸 차례 그대로 · 고칠 때마다 updated_at = 지금),
-- 달마다 광고비(0~1,000억 원), 원장님별 달 목표(stats_goals와 같은 범위 · 셋 다 빈 줄은 두지 않음 — 앱이 지운다), 묶음별 주 목표(0~100,000건).
-- stats_peer_medians(p_key)는 부르는 병원(관리자 보는 중이면 보는 의원, 아니면 내 병원)을 빼고 같은 열쇠 board 줄이 있는 다른 승인 병원의
-- body → totals → summary → peer 숫자 칸(visits · newPatients · revenuePerVisit · revisit30 · onceRate · perDay)마다 가운데값
-- (percentile_disc(0.5) — 실제 있는 값, 짝수면 아래 가운데)과 병원 수를 준다. 그 지표가 숫자인 병원이 5곳 미만이면 그 지표 줄은 없다
-- (그래서 5곳 미만이면 0줄). 열쇠가 null이거나 board 줄이 없는 열쇠도 0줄이다. 병원 이름·id는 답에 없다.
-- 환자 자료는 들어가지 않는다(저장본 board 몸은 합계 숫자·묶음/코드/원장님 이름뿐 — 안 모양 검사는 앱 lib/payload/validate.ts 한 곳,
-- 새 표 칸은 틀 id·항목 id·달·원장님 코드·묶음 열쇠·숫자뿐이고 차트번호·이름·날짜 줄 칸이 없다).
--
-- 권한: 새 표 넷은 RLS를 켜고 기본 권한을 public·anon·authenticated 모두에서 거둔 뒤, 로그인한 사용자(authenticated)에게 읽기·지우기와
-- 값 칸(hospital_id·updated_at 빼고) 넣기·고치기만 준다(PostgREST upsert onConflict 'hospital_id,…열쇠'). hospital_id·updated_at은
-- 칸 권한이 없어 DB가 정한다(내 병원 · 지금). 정책은 표마다 승인된 의원 원장의 내 병원 줄만 읽기·넣기·고치기·지우기 하나
-- (데스크·승인 대기·거절·병원 없음은 my_hospital_id()가 null이라 0줄, 넣기 42501), 그리고 admin_view.sql ⑤와 같은 보는 중 정책 둘
-- (보기 ○: 보는 중이면 그 의원 줄만 읽고 넣기 42501, 고치기·지우기 0줄). 로그인 안 한 사용자(anon)는 아무것도 못 한다.
-- stats_snapshots의 표·칸 권한·정책은 그대로다. stats_peer_medians는 authenticated만 실행하고 PUBLIC·anon은 못 한다.
-- 원장·관리자 보는 중이 아니면(데스크·승인 대기·거절·병원 없음) 42501이다

-- 여러 브랜치가 같이 쓰는 함수(cross-branch C1, 글자 그대로)
create or replace function public.my_hospital_id() returns uuid language sql stable security definer set search_path = ''
  as $$ select h.id from public.hospitals h where h.owner_id = (select auth.uid()) and h.status = 'approved' $$;
revoke execute on function public.my_hospital_id() from public, anon;
grant execute on function public.my_hospital_id() to authenticated;

-- ① 저장본 넓히기: 열쇠에 ytd, 칸에 board, 몸 크기에 board 1,048,576. 짝 검사(stats_snapshots_pair_check)는 그대로
alter table public.stats_snapshots drop constraint if exists stats_snapshots_period_key_check;
alter table public.stats_snapshots add constraint stats_snapshots_period_key_check
  check (period_key ~ '^(q7d|q30d|q90d|q12m|m(0[1-9]|1[0-2])|ytd|all)$');
alter table public.stats_snapshots drop constraint if exists stats_snapshots_part_check;
alter table public.stats_snapshots add constraint stats_snapshots_part_check
  check (part in ('bit', 'split', 'rx', 'wide', 'report', 'board'));
alter table public.stats_snapshots drop constraint if exists stats_snapshots_body_check;
alter table public.stats_snapshots add constraint stats_snapshots_body_check check ((
  jsonb_typeof(body) = 'object'
  and body -> 'v' = '1'::jsonb
  and octet_length(body::text) <= case part when 'bit' then 131072 when 'split' then 262144 when 'rx' then 1048576
                                            when 'board' then 1048576 when 'wide' then 65536 else 32768 end
) is true);

-- ② 새 표 넷. 칸 검사는 표 밖에서 이름으로 지우고 다시 만든다(두 번 붙여도 같은 글)

-- 보고 틀: 병원·틀마다 한 줄. 항목은 1차원 목록이고 모든 항목이 항목 id 모양(배열 글자 '{c1,c53a,cRX}'로 본다 —
-- 쉼표·빈칸·따옴표·null·두 겹 배열·빈 글자는 이 모양이 될 수 없다), 0~100개
create table if not exists public.stats_report_templates (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  tpl text not null,
  items text[] not null,
  updated_at timestamptz not null default now(),
  primary key (hospital_id, tpl)
);
alter table public.stats_report_templates drop constraint if exists stats_report_templates_tpl_check;
alter table public.stats_report_templates add constraint stats_report_templates_tpl_check
  check (tpl in ('monthly', 'weekly', 'marketing', 'sentence', 'monthreport', 'injweek'));
alter table public.stats_report_templates drop constraint if exists stats_report_templates_items_check;
alter table public.stats_report_templates add constraint stats_report_templates_items_check
  check (cardinality(items) <= 100 and items::text ~ '^[{](c([0-9]{1,3}[a-d]?|RX)(,c([0-9]{1,3}[a-d]?|RX))*)?[}]$');
-- 고칠 때마다 updated_at = 지금(지금 있는 공용 함수 touch_updated_at()을 부른다 — 함수는 바꾸지 않는다)
drop trigger if exists stats_report_templates_touch on public.stats_report_templates;
create trigger stats_report_templates_touch before update on public.stats_report_templates
  for each row execute function public.touch_updated_at();

-- 달마다 광고비(원)
create table if not exists public.stats_ad_costs (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  month text not null,
  amount bigint not null,
  primary key (hospital_id, month)
);
alter table public.stats_ad_costs drop constraint if exists stats_ad_costs_month_check;
alter table public.stats_ad_costs add constraint stats_ad_costs_month_check check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
alter table public.stats_ad_costs drop constraint if exists stats_ad_costs_amount_check;
alter table public.stats_ad_costs add constraint stats_ad_costs_amount_check check (amount between 0 and 100000000000);

-- 원장님별 달 목표(stats_goals와 같은 범위: 내원·신환 0~1,000,000 · 매출 0~1,000억, null = 그 지표 목표 없음, 셋 다 빈 줄은 없음)
create table if not exists public.stats_doctor_goals (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  month text not null,
  doctor text not null,
  visits integer,
  new_patients integer,
  revenue bigint,
  primary key (hospital_id, month, doctor)
);
alter table public.stats_doctor_goals drop constraint if exists stats_doctor_goals_month_check;
alter table public.stats_doctor_goals add constraint stats_doctor_goals_month_check check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
alter table public.stats_doctor_goals drop constraint if exists stats_doctor_goals_doctor_check;
alter table public.stats_doctor_goals add constraint stats_doctor_goals_doctor_check
  check (char_length(doctor) between 1 and 20 and doctor !~ '[[:cntrl:]]');
alter table public.stats_doctor_goals drop constraint if exists stats_doctor_goals_visits_check;
alter table public.stats_doctor_goals add constraint stats_doctor_goals_visits_check check (visits between 0 and 1000000);
alter table public.stats_doctor_goals drop constraint if exists stats_doctor_goals_new_patients_check;
alter table public.stats_doctor_goals add constraint stats_doctor_goals_new_patients_check check (new_patients between 0 and 1000000);
alter table public.stats_doctor_goals drop constraint if exists stats_doctor_goals_revenue_check;
alter table public.stats_doctor_goals add constraint stats_doctor_goals_revenue_check check (revenue between 0 and 100000000000);
alter table public.stats_doctor_goals drop constraint if exists stats_doctor_goals_goal_check;
alter table public.stats_doctor_goals add constraint stats_doctor_goals_goal_check
  check (visits is not null or new_patients is not null or revenue is not null);

-- 묶음별 주 목표(월–토 치료 건수)
create table if not exists public.stats_group_goals (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  grp text not null,
  weekly integer not null,
  primary key (hospital_id, grp)
);
alter table public.stats_group_goals drop constraint if exists stats_group_goals_grp_check;
alter table public.stats_group_goals add constraint stats_group_goals_grp_check
  check (char_length(grp) between 1 and 40 and grp !~ '[[:cntrl:]]');
alter table public.stats_group_goals drop constraint if exists stats_group_goals_weekly_check;
alter table public.stats_group_goals add constraint stats_group_goals_weekly_check check (weekly between 0 and 100000);

-- ③ 권한: Supabase는 새 표에 anon·authenticated 모든 권한을 기본으로 준다. 먼저 다 거두고 필요한 것만 준다
alter table public.stats_report_templates enable row level security;
revoke all on table public.stats_report_templates from public, anon, authenticated;
grant select, delete on table public.stats_report_templates to authenticated;
grant insert (tpl, items), update (tpl, items) on table public.stats_report_templates to authenticated;

alter table public.stats_ad_costs enable row level security;
revoke all on table public.stats_ad_costs from public, anon, authenticated;
grant select, delete on table public.stats_ad_costs to authenticated;
grant insert (month, amount), update (month, amount) on table public.stats_ad_costs to authenticated;

alter table public.stats_doctor_goals enable row level security;
revoke all on table public.stats_doctor_goals from public, anon, authenticated;
grant select, delete on table public.stats_doctor_goals to authenticated;
grant insert (month, doctor, visits, new_patients, revenue), update (month, doctor, visits, new_patients, revenue) on table public.stats_doctor_goals to authenticated;

alter table public.stats_group_goals enable row level security;
revoke all on table public.stats_group_goals from public, anon, authenticated;
grant select, delete on table public.stats_group_goals to authenticated;
grant insert (grp, weekly), update (grp, weekly) on table public.stats_group_goals to authenticated;

-- ④ 정책. (select …): 문장마다 한 번 계산한다. 승인되지 않은 병원은 null이라 아무 줄도 맞지 않는다.
-- 표마다 내 병원 정책 하나(읽기·넣기·고치기·지우기)와 보는 중 정책 둘(admin_view.sql ⑤의 '보기 ○' 표와 같은 글자)
drop policy if exists "내 병원 보고 틀만" on public.stats_report_templates;
create policy "내 병원 보고 틀만" on public.stats_report_templates for all to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "관리자 보는 의원 읽기" on public.stats_report_templates;
create policy "관리자 보는 의원 읽기" on public.stats_report_templates for select to authenticated
  using (hospital_id = (select public.admin_view_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_report_templates;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_report_templates as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

drop policy if exists "내 병원 광고비만" on public.stats_ad_costs;
create policy "내 병원 광고비만" on public.stats_ad_costs for all to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "관리자 보는 의원 읽기" on public.stats_ad_costs;
create policy "관리자 보는 의원 읽기" on public.stats_ad_costs for select to authenticated
  using (hospital_id = (select public.admin_view_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_ad_costs;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_ad_costs as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

drop policy if exists "내 병원 원장님 목표만" on public.stats_doctor_goals;
create policy "내 병원 원장님 목표만" on public.stats_doctor_goals for all to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "관리자 보는 의원 읽기" on public.stats_doctor_goals;
create policy "관리자 보는 의원 읽기" on public.stats_doctor_goals for select to authenticated
  using (hospital_id = (select public.admin_view_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_doctor_goals;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_doctor_goals as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

drop policy if exists "내 병원 묶음 주 목표만" on public.stats_group_goals;
create policy "내 병원 묶음 주 목표만" on public.stats_group_goals for all to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "관리자 보는 의원 읽기" on public.stats_group_goals;
create policy "관리자 보는 의원 읽기" on public.stats_group_goals for select to authenticated
  using (hospital_id = (select public.admin_view_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_group_goals;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_group_goals as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

-- ⑤ 비슷한 병원 가운데값. 부르는 병원 = 보는 의원(관리자 보는 중) 아니면 내 병원, 없으면 42501(인자보다 먼저).
-- 정의자라 다른 병원 board 줄을 읽지만 답은 지표 이름 · 가운데값 · 병원 수뿐이다(병원 이름·id 없음, 지표마다 5곳 이상만)
create or replace function public.stats_peer_medians(p_key text)
returns table (metric text, median numeric, n integer)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_hospital uuid := coalesce(public.admin_view_hospital_id(), public.my_hospital_id());
begin
  if v_hospital is null then
    raise exception 'peer medians not allowed' using errcode = '42501';
  end if;
  return query
    with peers as (
      select s.body -> 'totals' -> 'summary' -> 'peer' as peer
        from public.stats_snapshots s
        join public.hospitals h on h.id = s.hospital_id and h.status = 'approved'
       where s.period_key = p_key and s.part = 'board' and s.hospital_id <> v_hospital
    ), vals as (
      select m.name, m.ord, case when jsonb_typeof(p.peer -> m.name) = 'number' then (p.peer ->> m.name)::numeric end as value
        from unnest(array['visits', 'newPatients', 'revenuePerVisit', 'revisit30', 'onceRate', 'perDay']) with ordinality as m(name, ord)
        join peers p on jsonb_typeof(p.peer -> m.name) = 'number'
    )
    select v.name, percentile_disc(0.5) within group (order by v.value), count(*)::integer
      from vals v
     group by v.name, v.ord
    having count(*) >= 5
     order by v.ord;
end;
$$;

-- 권한: Postgres는 새 함수를 PUBLIC에, Supabase는 anon·authenticated에도 연다. 다 거두고 authenticated에만 실행을 준다
revoke all on function public.stats_peer_medians(text) from public, anon, authenticated;
grant execute on function public.stats_peer_medians(text) to authenticated;
