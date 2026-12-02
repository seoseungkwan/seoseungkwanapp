-- 통계 '원장님별 진료' 만든 줄: 표 stats_doctor_lines(병원이 처방 코드로 만든 신환 재방문 줄 · 총투여량 줄) (spec room-rx REQ-9904, design.md '저장')
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(앱·CLI는 실행하지 않는다).
-- 먼저 20261028000000_auth.sql(hospitals)·20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다.
-- my_hospital_id()는 C1 글자 그대로 다시 만든다(다른 공용 함수는 만들지도 바꾸지도 않는다).
-- 두 번 붙여 넣어도 그대로다(표는 없을 때만 만들고, 함수는 같은 글로 바꿔 쓰고, 권한은 거두고 다시 주고, 정책은 지우고 다시 만든다.
-- 이미 있던 줄은 그대로이고 line_order도 이어서 센다).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다(없으면 통계 '원장님별 진료' 칸의 줄 만들기 상자가 읽기 오류 한 줄을 보이고
-- 만든 줄 없이 센다. 다른 칸은 그대로다).
--
-- 무엇을 왜: 원장이 처방 코드를 묶거나 하나씩 골라 만든 줄을 휴대폰·컴퓨터에서 같이 보려고 계정에 둔다.
-- 종류 kind = 'fresh'(신환 재방문 줄) 또는 'dose'(총투여량 줄), 이름 name, 처방 코드 목록 codes뿐이고 환자 칸은 없다.
-- 셈은 브라우저 Web Worker가 한다(서버로는 줄 이름과 코드만 온다). 고치기는 없다(빼고 다시 더한다 — 다시 더한 줄은 맨 뒤로 간다).
--
-- 권한: RLS를 켜고 기본 권한을 public·anon·authenticated 모두에서 거둔 뒤, 로그인한 사용자(authenticated)에게 읽기·지우기와
-- 세 칸(kind·name·codes) 넣기만 준다. hospital_id·id·line_order·created_at은 칸 권한이 없어 DB가 정한다(내 병원 · 새 uuid · 넣은 차례 · 지금).
-- 순서표 권한도 거둔다(identity 칸은 순서표 권한 없이 넣어진다). 정책은 승인된 의원 원장의 내 병원 줄만(데스크·승인 대기·거절·병원 없음은
-- my_hospital_id()가 null이라 0줄, 넣기 42501), 그리고 admin_view.sql과 같은 보는 중 정책 둘(보기 ○: 보는 중이면 그 의원 줄만 읽고
-- 넣기·지우기는 모두 막힘). 로그인 안 한 사용자(anon)는 아무것도 못 한다.
-- 제약: 이름 1~40자·제어 문자 없음, 코드 1~30개·빈 글자·null·제어 문자 없음, 쉼표로 이은 길이 3,100자까지.
-- 코드마다 100자·연락처 모양 거부·대문자로 한 번은 앱 검사(lib/payload/validate.ts validateDoctorLine) 한 곳이다

-- 여러 브랜치가 같이 쓰는 함수(cross-branch C1, 글자 그대로)
create or replace function public.my_hospital_id() returns uuid language sql stable security definer set search_path = ''
  as $$ select h.id from public.hospitals h where h.owner_id = (select auth.uid()) and h.status = 'approved' $$;
revoke execute on function public.my_hospital_id() from public, anon;
grant execute on function public.my_hospital_id() to authenticated;

-- ① 표: 만든 줄. 환자 칸 없음
create table if not exists public.stats_doctor_lines (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('fresh', 'dose')),
  name text not null check (char_length(name) between 1 and 40 and name !~ '[[:cntrl:]]'),
  codes text[] not null check (cardinality(codes) between 1 and 30 and array_position(codes, null) is null
    and not ('' = any (codes)) and array_to_string(codes, '') !~ '[[:cntrl:]]' and char_length(array_to_string(codes, ',')) <= 3100),
  line_order bigint generated always as identity,
  created_at timestamptz not null default now());

-- ② 권한: Supabase는 새 표·순서표에 anon·authenticated 모든 권한을 기본으로 준다. 먼저 다 거두고 필요한 것만 준다
alter table public.stats_doctor_lines enable row level security;
revoke all on table public.stats_doctor_lines from public, anon, authenticated;
grant select, delete on table public.stats_doctor_lines to authenticated;
grant insert (kind, name, codes) on table public.stats_doctor_lines to authenticated;
-- 고치기 권한 없음. 넣기는 순서표 권한이 없어도 된다(identity 칸은 순서표 권한을 보지 않는다)
revoke all on sequence public.stats_doctor_lines_line_order_seq from public, anon, authenticated;

-- ③ 정책. (select …): 문장마다 한 번 계산한다. 승인되지 않은 병원은 null이라 아무 줄도 맞지 않는다
drop policy if exists "내 병원 만든 줄 읽기" on public.stats_doctor_lines;
create policy "내 병원 만든 줄 읽기" on public.stats_doctor_lines for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 만든 줄 넣기" on public.stats_doctor_lines;
create policy "내 병원 만든 줄 넣기" on public.stats_doctor_lines for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 만든 줄 지우기" on public.stats_doctor_lines;
create policy "내 병원 만든 줄 지우기" on public.stats_doctor_lines for delete to authenticated
  using (hospital_id = (select public.my_hospital_id()));
-- 보는 중 정책 둘(admin_view.sql ⑤의 '보기 ○' 표와 같은 글자 · 이 표만)
drop policy if exists "관리자 보는 의원 읽기" on public.stats_doctor_lines;
create policy "관리자 보는 의원 읽기" on public.stats_doctor_lines for select to authenticated
  using (hospital_id = (select public.admin_view_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_doctor_lines;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_doctor_lines as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);
