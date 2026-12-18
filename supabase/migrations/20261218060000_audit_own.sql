-- 실사 대비에 원장이 직접 더한 볼 것 · 실사 사례: 표 audit_own(items · cases) (spec audit-own REQ-15606, ADR-091)
--
-- 먼저 20261028000000_auth.sql(hospitals) · 20261030000000_precheck_settings.sql(my_hospital_id() · touch_updated_at()) ·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다. 그 함수들은 여기서 다시 만들지 않는다.
-- 두 번 실행해도 그대로다(표는 없을 때만 만들고, 제약 · 정책 · 트리거는 지우고 다시 만들고, 권한은 거두고 다시 준다. 이미 있던 줄은 그대로).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 더한 항목 칸이 오류를 보인다). 옛 사이트는 이 표를 쓰지 않는다.
--
-- 무엇을 왜: 병원마다 한 줄. items = 조건(처방 · 상병 코드와 이름, 찾을 말, 횟수) · 이름 · 메모의 목록, cases = 적어 둔 실사 사례의 목록.
-- 걸린 환자 · 차트번호 · 건수는 없다(앱 lib/audit/own.ts의 cleanOwn이 정해진 칸만 남기고 개인정보 모양 글을 비운다). DB는 종류 · 크기만 본다.
-- 권한: 승인된 의원 원장의 내 병원 줄만 읽고 넣고 고친다(데스크 · 승인 대기 · 거절은 my_hospital_id()가 null). 지우기 없음.
-- hospital_id · updated_at은 칸 권한이 없어 기본값과 트리거로만 채워진다. 관리자 보는 중에는 읽기도 쓰기도 없다(restrictive 정책 하나)

create table if not exists public.audit_own (
  hospital_id uuid primary key default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  items jsonb not null default '[]',
  cases jsonb not null default '[]',
  updated_at timestamptz not null default now());
alter table public.audit_own drop constraint if exists audit_own_ok;
alter table public.audit_own add constraint audit_own_ok check (
  (jsonb_typeof(items) = 'array' and jsonb_typeof(cases) = 'array' and octet_length(items::text) + octet_length(cases::text) <= 400000) is true);
drop trigger if exists audit_own_touch on public.audit_own;
create trigger audit_own_touch before update on public.audit_own
  for each row execute function public.touch_updated_at();

alter table public.audit_own enable row level security;
revoke all on table public.audit_own from public, anon, authenticated;
grant select on table public.audit_own to authenticated;
grant insert (items, cases), update (items, cases) on table public.audit_own to authenticated;

drop policy if exists "내 병원 실사 더한 것 읽기" on public.audit_own;
create policy "내 병원 실사 더한 것 읽기" on public.audit_own for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 실사 더한 것 넣기" on public.audit_own;
create policy "내 병원 실사 더한 것 넣기" on public.audit_own for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 실사 더한 것 고치기" on public.audit_own;
create policy "내 병원 실사 더한 것 고치기" on public.audit_own for update to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.audit_own;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.audit_own as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);
