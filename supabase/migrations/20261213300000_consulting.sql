-- 컨설팅 탭(관리자만): 컨설팅 기록 표 아홉 · 비공개 파일 바구니 consulting-files · 관리자 읽기 함수 다섯
-- (spec consulting REQ-13202·REQ-13203, design.md §2·§3, ADR-083)
--
-- 실행: 운영자가 이 파일 전체를 한 번 실행한다(앱은 실행하지 않는다).
-- 먼저 20261028000000_auth.sql(hospitals·admins)·20261117010000_calendar.sql·20261121000000_staff.sql·20261124000000_admin_view.sql(admin_rows)·
-- 20261127000000_uisarang_upload.sql(clinic_profiles.emr)·20261203100000_stats_inj_weeks.sql·20261204000000_stats_snapshots.sql·
-- 20261204100000_stats_inj_weeks_grp.sql·20261206000000_stats_board.sql·20261212000000_compare_all.sql이 들어가 있어야 한다(그 앞 모든 migration도).
-- 이미 있는 표·칸·정책·함수(my_hospital_id()·admin_rows 등)는 만들지도 바꾸지도 않는다. 새 이름만 더한다.
-- 두 번 붙여 넣어도 그대로다(표·색인은 없을 때만, 정책은 지우고 다시, 함수·트리거는 바꿔 쓰고, 권한은 거두고 다시 준다. 저장된 줄은 그대로).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 컨설팅 탭만 읽기 실패 글을 보이고 다른 화면은 그대로다).
--
-- 무엇을 왜: 컨설팅 부장(관리자)이 여러 의원의 경영 숫자를 한 화면에서 보고, 방문·미팅·개선 과제·시뮬레이션·보고서를 남긴다.
--   · 표 아홉은 관리자끼리 쓰는 공책이다. 병원 원장·데스크는 읽지도 쓰지도 못한다(정책 = admins 줄이 있는 사람만).
--   · 읽기 함수 다섯은 이미 서버에 있는 집계 숫자만 의원마다 한 줄로 묶어 준다. 환자 이름·차트번호·전화·메모, 직원 이름·연락처,
--     예약 시행자 이름은 답에 없다(원장님 이름만 통계 저장본과 같이 있다).
-- 권한: 표마다 RLS를 켜고 기본 권한을 모두 거둔 뒤 authenticated에 필요한 것만 준다. 함수는 정의자 함수(search_path 빔)이고
--   관리자가 아니면 42501(인자 검사보다 먼저), 의원 0곳·30곳 넘음·날짜 틀림·모르는 기간이면 22023, 승인된 의원 줄만 준다

-- ── ① 표 ────────────────────────────────────────────────────────────────────

-- 의원마다 한 줄: 서버 다른 곳에 없는 운영 정보(담당자·개원일·상권·진료실과 베드 수). 빈 칸 = 모름
create table if not exists public.consulting_clinics (
  hospital_id uuid primary key references public.hospitals (id) on delete cascade,
  manager text check (char_length(manager) between 1 and 30),
  opened_on date check (opened_on between date '1960-01-01' and date '2100-12-31'),
  district text check (char_length(district) between 1 and 40),
  doctors smallint check (doctors between 0 and 50),
  beds smallint check (beds between 0 and 300),
  rooms smallint check (rooms between 0 and 100),
  memo text check (char_length(memo) <= 1000),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- 달마다 비용(원). 그 달부터 다음 줄이 나올 때까지 이어진다. null = 모름(0과 다르다). 직원 급여는 직원 탭 값이 있으면 그것을 쓰고 없을 때만 이 칸
create table if not exists public.consulting_costs (
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  rent bigint check (rent between 0 and 10000000000),
  mgmt bigint check (mgmt between 0 and 10000000000),
  interest bigint check (interest between 0 and 10000000000),
  lease bigint check (lease between 0 and 10000000000),
  material bigint check (material between 0 and 10000000000),
  outsourcing bigint check (outsourcing between 0 and 10000000000),
  other bigint check (other between 0 and 10000000000),
  doctor_pay bigint check (doctor_pay between 0 and 10000000000),
  staff_pay bigint check (staff_pay between 0 and 10000000000),
  note text check (char_length(note) <= 200),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (hospital_id, month)
);

-- 방문·미팅·전화 한 건. state = 미팅 모드에서 보던 고르기(기간·원장님·치료·비교)와 확인 질문 답(집계 숫자와 글만)
create table if not exists public.consulting_visits (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  kind text not null check (kind in ('visit', 'meeting', 'call', 'online')),
  status text not null default 'done' check (status in ('planned', 'done', 'canceled')),
  day date not null check (day between date '2020-01-01' and date '2100-12-31'),
  next_day date check (next_day between date '2020-01-01' and date '2100-12-31'),
  title text not null check (char_length(title) between 1 and 80),
  attendee text check (char_length(attendee) <= 60),
  summary text check (char_length(summary) <= 4000),
  requests text check (char_length(requests) <= 2000),
  state jsonb check (jsonb_typeof(state) = 'object' and octet_length(state::text) <= 65536),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, hospital_id)
);
create index if not exists consulting_visits_day on public.consulting_visits (hospital_id, day desc);

-- 문제점·요청·개선 과제 한 건. metric·base·started_on이 있으면 성과 화면이 시행 전후를 저절로 견준다
create table if not exists public.consulting_tasks (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  visit_id uuid,
  kind text not null default 'task' check (kind in ('problem', 'request', 'task')),
  category text not null check (category in ('revenue', 'fresh', 'revisit', 'booking', 'desk', 'hours', 'labor', 'stock', 'wait', 'equipment', 'marketing', 'other')),
  title text not null check (char_length(title) between 1 and 80),
  detail text check (char_length(detail) <= 2000),
  owner text check (char_length(owner) <= 30),
  priority text not null default 'mid' check (priority in ('high', 'mid', 'low')),
  due date check (due between date '2020-01-01' and date '2100-12-31'),
  status text not null default 'open' check (status in ('open', 'doing', 'hold', 'done', 'dropped')),
  done_on date check (done_on between date '2020-01-01' and date '2100-12-31'),
  metric text check (char_length(metric) between 1 and 40),
  target numeric check (target between -1000000000000 and 1000000000000),
  started_on date check (started_on between date '2020-01-01' and date '2100-12-31'),
  verdict text check (verdict in ('success', 'partial', 'fail', 'unclear')),
  verdict_note text check (char_length(verdict_note) <= 1000),
  shared boolean not null default false, -- 다른 의원에 이름 없이 보여 줄 사례
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (visit_id, hospital_id) references public.consulting_visits (id, hospital_id) on delete set null (visit_id),
  unique (id, hospital_id),
  check ((status = 'done') = (done_on is not null))
);
create index if not exists consulting_tasks_open on public.consulting_tasks (hospital_id, status, due);

-- 과제 기록(쌓이기만 한다): 만듦·상태·기한·담당 바뀜은 트리거가, 메모는 사람이 적는다. 고치기·지우기 권한 없음
create table if not exists public.consulting_logs (
  id bigint generated always as identity primary key,
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  task_id uuid not null,
  kind text not null check (kind in ('created', 'status', 'due', 'owner', 'note')),
  before text check (char_length(before) <= 60),
  after text check (char_length(after) <= 60),
  note text check (char_length(note) between 1 and 1000),
  at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  foreign key (task_id, hospital_id) references public.consulting_tasks (id, hospital_id) on delete cascade,
  check ((kind = 'note') = (note is not null))
);
create index if not exists consulting_logs_task on public.consulting_logs (task_id, at);

-- 과제마다 달마다 실제로 아낀 비용(사람이 확인해 적은 금액, 원). 추정 효과는 저장하지 않고 화면이 셈한다
create table if not exists public.consulting_savings (
  task_id uuid not null,
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  amount bigint not null check (amount between -10000000000 and 10000000000),
  note text check (char_length(note) <= 200),
  updated_at timestamptz not null default now(),
  primary key (task_id, month),
  foreign key (task_id, hospital_id) references public.consulting_tasks (id, hospital_id) on delete cascade
);

-- 방문·과제에 붙인 파일 한 줄(파일 자체는 바구니 consulting-files, 이름 = id)
create table if not exists public.consulting_files (
  id uuid primary key,
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  task_id uuid,
  visit_id uuid,
  name text not null check (char_length(name) between 1 and 200),
  mime text not null check (char_length(mime) <= 120),
  size bigint not null check (size between 1 and 20971520),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (task_id, hospital_id) references public.consulting_tasks (id, hospital_id) on delete set null (task_id),
  foreign key (visit_id, hospital_id) references public.consulting_visits (id, hospital_id) on delete set null (visit_id)
);
create index if not exists consulting_files_hospital on public.consulting_files (hospital_id, created_at desc);

-- 시뮬레이션 저장본: body = 넣은 가정, result = 그때 나온 숫자(나중에 실제 숫자가 바뀌어도 그대로)
create table if not exists public.consulting_scenarios (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  body jsonb not null check (jsonb_typeof(body) = 'object' and octet_length(body::text) <= 32768),
  result jsonb not null check (jsonb_typeof(result) = 'object' and octet_length(result::text) <= 32768),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists consulting_scenarios_hospital on public.consulting_scenarios (hospital_id, created_at desc);

-- 보고서 저장본: audience internal = 부장용, owner = 원장님용. body = 글과 근거 숫자(그때 그대로)
create table if not exists public.consulting_reports (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  audience text not null check (audience in ('internal', 'owner')),
  title text not null check (char_length(title) between 1 and 80),
  ai boolean not null default false,
  body jsonb not null check (jsonb_typeof(body) = 'object' and octet_length(body::text) <= 131072),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists consulting_reports_hospital on public.consulting_reports (hospital_id, month desc, created_at desc);

-- ── ② 권한과 정책 ───────────────────────────────────────────────────────────
-- Supabase는 새 표에 anon·authenticated 모든 권한을 기본으로 준다. 먼저 다 거두고 필요한 것만 준다. 정책은 모두 admins 줄이 있는 사람만

alter table public.consulting_clinics enable row level security;
alter table public.consulting_costs enable row level security;
alter table public.consulting_visits enable row level security;
alter table public.consulting_tasks enable row level security;
alter table public.consulting_logs enable row level security;
alter table public.consulting_savings enable row level security;
alter table public.consulting_files enable row level security;
alter table public.consulting_scenarios enable row level security;
alter table public.consulting_reports enable row level security;

revoke all on table public.consulting_clinics, public.consulting_costs, public.consulting_visits, public.consulting_tasks, public.consulting_logs,
  public.consulting_savings, public.consulting_files, public.consulting_scenarios, public.consulting_reports from public, anon, authenticated;
-- 기록 번호 순서표도 닫는다(identity 칸은 순서표 권한이 없어도 넣어진다)
revoke all on sequence public.consulting_logs_id_seq from public, anon, authenticated;

-- 만든 사람·시각 칸은 주지 않는다(기본값으로만 들어간다)
grant select, delete on table public.consulting_clinics, public.consulting_costs, public.consulting_visits, public.consulting_tasks,
  public.consulting_savings, public.consulting_files, public.consulting_scenarios, public.consulting_reports to authenticated;
grant select on table public.consulting_logs to authenticated;
grant insert (hospital_id, manager, opened_on, district, doctors, beds, rooms, memo),
  update (hospital_id, manager, opened_on, district, doctors, beds, rooms, memo) on table public.consulting_clinics to authenticated;
grant insert (hospital_id, month, rent, mgmt, interest, lease, material, outsourcing, other, doctor_pay, staff_pay, note),
  update (hospital_id, month, rent, mgmt, interest, lease, material, outsourcing, other, doctor_pay, staff_pay, note) on table public.consulting_costs to authenticated;
grant insert (id, hospital_id, kind, status, day, next_day, title, attendee, summary, requests, state),
  update (kind, status, day, next_day, title, attendee, summary, requests, state) on table public.consulting_visits to authenticated;
grant insert (id, hospital_id, visit_id, kind, category, title, detail, owner, priority, due, status, done_on, metric, target, started_on, verdict, verdict_note, shared),
  update (visit_id, kind, category, title, detail, owner, priority, due, status, done_on, metric, target, started_on, verdict, verdict_note, shared) on table public.consulting_tasks to authenticated;
grant insert (hospital_id, task_id, kind, note) on table public.consulting_logs to authenticated;
grant insert (task_id, hospital_id, month, amount, note), update (task_id, hospital_id, month, amount, note) on table public.consulting_savings to authenticated;
grant insert (id, hospital_id, task_id, visit_id, name, mime, size) on table public.consulting_files to authenticated;
grant insert (id, hospital_id, name, body, result), update (name, body, result) on table public.consulting_scenarios to authenticated;
grant insert (id, hospital_id, month, audience, title, ai, body) on table public.consulting_reports to authenticated;

drop policy if exists "컨설팅 의원 정보(관리자)" on public.consulting_clinics;
create policy "컨설팅 의원 정보(관리자)" on public.consulting_clinics for all to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
drop policy if exists "컨설팅 비용(관리자)" on public.consulting_costs;
create policy "컨설팅 비용(관리자)" on public.consulting_costs for all to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
drop policy if exists "컨설팅 방문(관리자)" on public.consulting_visits;
create policy "컨설팅 방문(관리자)" on public.consulting_visits for all to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
drop policy if exists "컨설팅 과제(관리자)" on public.consulting_tasks;
create policy "컨설팅 과제(관리자)" on public.consulting_tasks for all to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
-- 기록은 읽기와 메모 넣기만(바뀜 기록은 트리거가 넣는다)
drop policy if exists "컨설팅 기록 읽기(관리자)" on public.consulting_logs;
create policy "컨설팅 기록 읽기(관리자)" on public.consulting_logs for select to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
drop policy if exists "컨설팅 기록 메모(관리자)" on public.consulting_logs;
create policy "컨설팅 기록 메모(관리자)" on public.consulting_logs for insert to authenticated
  with check (kind = 'note' and exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
drop policy if exists "컨설팅 절감(관리자)" on public.consulting_savings;
create policy "컨설팅 절감(관리자)" on public.consulting_savings for all to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
drop policy if exists "컨설팅 파일 줄(관리자)" on public.consulting_files;
create policy "컨설팅 파일 줄(관리자)" on public.consulting_files for all to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
drop policy if exists "컨설팅 시뮬레이션(관리자)" on public.consulting_scenarios;
create policy "컨설팅 시뮬레이션(관리자)" on public.consulting_scenarios for all to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
drop policy if exists "컨설팅 보고서(관리자)" on public.consulting_reports;
create policy "컨설팅 보고서(관리자)" on public.consulting_reports for all to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));

-- ── ③ 트리거: 고친 시각 · 과제 바뀜 기록 ────────────────────────────────────

-- 고친 시각을 찍고, 고친 사람 칸이 있는 표(의원 정보 · 비용)는 마지막에 고친 사람으로 바꾼다.
-- 계정이 지워져 그 칸이 비는 것(on delete set null)은 그대로 둔다
create or replace function public.consulting_touch() returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_table_name in ('consulting_clinics', 'consulting_costs') then
    if new.updated_by is not distinct from old.updated_by then
      new.updated_by := (select auth.uid());
    end if;
  end if;
  return new;
end;
$$;

-- 정의자: 기록 표에는 사람에게 메모 말고 넣을 권한이 없다
create or replace function public.consulting_task_log() returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.consulting_logs (hospital_id, task_id, kind, after) values (new.hospital_id, new.id, 'created', new.status);
    return null;
  end if;
  if new.status is distinct from old.status then
    insert into public.consulting_logs (hospital_id, task_id, kind, before, after) values (new.hospital_id, new.id, 'status', old.status, new.status);
  end if;
  if new.due is distinct from old.due then
    insert into public.consulting_logs (hospital_id, task_id, kind, before, after) values (new.hospital_id, new.id, 'due', old.due::text, new.due::text);
  end if;
  if new.owner is distinct from old.owner then
    insert into public.consulting_logs (hospital_id, task_id, kind, before, after) values (new.hospital_id, new.id, 'owner', old.owner, new.owner);
  end if;
  return null;
end;
$$;

create or replace trigger consulting_clinics_touch before update on public.consulting_clinics for each row execute function public.consulting_touch();
create or replace trigger consulting_costs_touch before update on public.consulting_costs for each row execute function public.consulting_touch();
create or replace trigger consulting_visits_touch before update on public.consulting_visits for each row execute function public.consulting_touch();
create or replace trigger consulting_tasks_touch before update on public.consulting_tasks for each row execute function public.consulting_touch();
create or replace trigger consulting_savings_touch before update on public.consulting_savings for each row execute function public.consulting_touch();
create or replace trigger consulting_scenarios_touch before update on public.consulting_scenarios for each row execute function public.consulting_touch();
create or replace trigger consulting_tasks_log after insert or update on public.consulting_tasks for each row execute function public.consulting_task_log();

-- ── ④ 파일 바구니: 공개 아님 · 한 파일 20MB · 이름은 소문자 uuid 하나 · 관리자만 ─────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('consulting-files', 'consulting-files', false, 20971520, null)
  on conflict (id) do update set public = false, file_size_limit = 20971520, allowed_mime_types = null;

drop policy if exists "컨설팅 파일 읽기(관리자)" on storage.objects;
create policy "컨설팅 파일 읽기(관리자)" on storage.objects for select to authenticated
  using (bucket_id = 'consulting-files' and exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
drop policy if exists "컨설팅 파일 올리기(관리자)" on storage.objects;
create policy "컨설팅 파일 올리기(관리자)" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'consulting-files'
    and exists (select 1 from public.admins a where a.user_id = (select auth.uid()))
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  );
drop policy if exists "컨설팅 파일 지우기(관리자)" on storage.objects;
create policy "컨설팅 파일 지우기(관리자)" on storage.objects for delete to authenticated
  using (bucket_id = 'consulting-files' and exists (select 1 from public.admins a where a.user_id = (select auth.uid())));

-- ── ⑤ 읽기 함수 ─────────────────────────────────────────────────────────────

-- 함께 쓰는 관문: 관리자인지 · 의원 1~30곳인지 보고 승인된 의원 번호만 돌려준다(거두기만 해서 아무도 바로 부르지 못한다)
create or replace function public.consulting_ids(p_hospital_ids uuid[])
returns uuid[] language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  if coalesce(cardinality(array_remove(p_hospital_ids, null)), 0) not between 1 and 30 then -- 빈 번호(null)는 세지 않는다
    raise exception 'rows not allowed' using errcode = '22023';
  end if;
  select coalesce(array_agg(h.id), '{}') into v_ids from public.hospitals h where h.id = any (p_hospital_ids) and h.status = 'approved';
  return v_ids;
end;
$$;

-- (가) 날 숫자: 의원마다 한 줄, 표마다 날 배열(칸 차례는 design.md §3-1). 800일까지.
--   sales: [날, 내원, 신환, 재진, 총진료비, 공단, 비급여, 본인부담, 기타, 확인 필요, 나눔 확인 필요, 참고 금액]
--   stats: [날, 덜 참, 내원, 신환, 재진, 모름, 90일초진, 무리, 7일, 14일, 30일]
--   sunap: [날, 내원, 신환, 90일초진, 재진, 블락, 물리치료, 신환 다음 예약, 90일초진 다음 예약, 신환 블락, 90일초진 블락, 재진 블락, 미수 건수, 미수 금액]
--   appts: [날, 종류 id, 종류 이름, 건수, 옴, 안 옴, 취소, 변경]  (옴·안 옴 = 사람이 정한 것, 없으면 저절로 정한 것)
--   covers: [첫날, 끝 날] 불러온 기간(휴진과 안 불러온 날을 가름)
create or replace function public.consulting_series(p_hospital_ids uuid[], p_from date, p_to date)
returns table (hospital_id uuid, "row" jsonb) language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := public.consulting_ids(p_hospital_ids);
begin
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from >= 800 then
    raise exception 'rows not allowed' using errcode = '22023';
  end if;
  return query
    select h.id, jsonb_build_object(
      'sales', coalesce((select jsonb_agg(jsonb_build_array(s.day, s.visits, s.new_patients, s.return_visits, s.total, s.insurer, s.noncovered, s.copay,
                                                            s.other_total, s.unconfirmed, s.split_unconfirmed, s.rough_total) order by s.day)
                           from public.sales_days s where s.hospital_id = h.id and s.day between p_from and p_to), '[]'::jsonb),
      -- 큰 payload는 줄마다 한 번만 푼다(칸마다 꺼내면 열 번 푼다)
      'stats', coalesce((select jsonb_agg(jsonb_build_array(d.day, d.partial, x.totals -> 'patients', x.totals -> 'newPatients', x.totals -> 'returning',
                                                            x.totals -> 'unknown', x.totals -> 'first90', x.revisit -> 'cohort', x.revisit -> 'within7',
                                                            x.revisit -> 'within14', x.revisit -> 'within30') order by d.day)
                           from public.stats_days d cross join lateral jsonb_to_record(d.payload) as x (totals jsonb, revisit jsonb)
                          where d.hospital_id = h.id and d.day between p_from and p_to), '[]'::jsonb),
      'sunap', coalesce((select jsonb_agg(jsonb_build_array(u.work_date, u.visits, u.first_n, u.d90_n, u.ret_n, u.block_n, u.pt_n, u.rsv_first, u.rsv_d90,
                                                            u.first_block, u.d90_block, u.ret_block, u.unpaid_n, u.unpaid_won) order by u.work_date)
                           from public.sunap_days u where u.hospital_id = h.id and u.work_date between p_from and p_to), '[]'::jsonb),
      'appts', coalesce((select jsonb_agg(jsonb_build_array(a.day, a.kind_id, a.kind_name, a.n, a.came, a.noshow, a.canceled, a.moved) order by a.day, a.kind_id, a.kind_name)
                           from (select c.day, c.kind_id, c.kind_name, count(*) as n,
                                        count(*) filter (where c.status = 'came' or (c.status = 'auto' and c.auto = 'came')) as came,
                                        count(*) filter (where c.status = 'noshow' or (c.status = 'auto' and c.auto = 'noshow')) as noshow,
                                        count(*) filter (where c.status = 'cancel') as canceled,
                                        count(*) filter (where c.orig_day is not null or c.g_moved) as moved
                                   from public.calendar_appts c where c.hospital_id = h.id and c.day between p_from and p_to
                                  group by c.day, c.kind_id, c.kind_name) a), '[]'::jsonb),
      'covers', coalesce((select jsonb_agg(jsonb_build_array(v.from_day, v.to_day) order by v.from_day, v.to_day)
                            from public.stats_coverage v where v.hospital_id = h.id and v.from_day <= p_to and v.to_day >= p_from), '[]'::jsonb))
      from public.hospitals h where h.id = any (v_ids) order by h.id;
end;
$$;

-- (나) 의원 정보 묶음: 병원 정보 · 직원(이름 없음) · 급여 · 회사 부담금 · 묶음 · 목표 · 광고비 · 근무표 · 원장님 휴무 · 저장본 날짜. 달은 p_from의 달부터 p_to의 달까지(날은 800일까지)
create or replace function public.consulting_facts(p_hospital_ids uuid[], p_from date, p_to date)
returns table (hospital_id uuid, "row" jsonb) language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := public.consulting_ids(p_hospital_ids);
  v_from text := to_char(p_from, 'YYYY-MM');
  v_to text := to_char(p_to, 'YYYY-MM');
begin
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from >= 800 then
    raise exception 'rows not allowed' using errcode = '22023';
  end if;
  return query
    select h.id, jsonb_build_object(
      'joined_on', (h.created_at at time zone 'Asia/Seoul')::date,
      'emr', coalesce(p.emr, h.emr), -- 병원 정보를 아직 저장하지 않았으면 가입할 때 고른 것
      'hours', p.hours, 'closed_dates', p.closed_dates,
      -- 병원 정보의 원장님(이름은 통계 저장본에도 있는 이름). 다른 직원 이름은 주지 않는다
      'doctors', coalesce((select jsonb_agg(jsonb_build_object('id', t.one -> 'id', 'name', t.one -> 'name') order by t.at)
                             from jsonb_array_elements(case when jsonb_typeof(p.staff) = 'array' then p.staff else '[]'::jsonb end) with ordinality as t (one, at)
                            where t.one ->> 'role' = 'doctor'), '[]'::jsonb),
      'members', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'job', s.job, 'employment', s.employment, 'weekly_hours', s.weekly_hours,
                                                               'hired_on', s.hired_on, 'left_on', s.left_on) order by s.id)
                             from public.staff_members s where s.hospital_id = h.id), '[]'::jsonb),
      'pay', coalesce((select jsonb_agg(jsonb_build_object('month', l.month, 'staff_id', l.staff_id, 'amounts', l.amounts, 'incentives', l.incentives,
                                                           'adjust', l.adjust) order by l.month, l.id)
                         from public.staff_pay_lines l where l.hospital_id = h.id and l.month between v_from and v_to), '[]'::jsonb),
      'pay_items', (select g.pay_items from public.staff_settings g where g.hospital_id = h.id),
      'employer', coalesce((select jsonb_agg(jsonb_build_array(m.month, m.employer_cost) order by m.month)
                              from public.staff_pay_months m where m.hospital_id = h.id and m.month between v_from and v_to and m.employer_cost is not null), '[]'::jsonb),
      'plans', coalesce((select jsonb_agg(jsonb_build_object('staff_id', w.staff_id, 'from_day', w.from_day, 'week', w.week, 'sat_rotation', w.sat_rotation)
                                          order by w.staff_id, w.from_day)
                           from public.staff_week_plans w where w.hospital_id = h.id), '[]'::jsonb),
      'groups', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'codes', r.codes, 'out_codes', r.out_codes, 'cond', r.cond,
                                                              'sort_order', r.sort_order) order by r.sort_order, r.id)
                            from public.stats_rx_groups r where r.hospital_id = h.id), '[]'::jsonb),
      'sunap', (select jsonb_build_object('block_group', u.block_group, 'pt_group', u.pt_group) from public.sunap_settings u where u.hospital_id = h.id),
      'goals', coalesce((select jsonb_agg(jsonb_build_object('month', o.month, 'visits', o.visits, 'new_patients', o.new_patients, 'revenue', o.revenue) order by o.month)
                           from public.stats_goals o where o.hospital_id = h.id and o.month between v_from and v_to), '[]'::jsonb),
      'ads', coalesce((select jsonb_agg(jsonb_build_object('month', c.month, 'amount', c.amount) order by c.month)
                         from public.stats_ad_costs c where c.hospital_id = h.id and c.month between v_from and v_to), '[]'::jsonb),
      -- 원장님 휴무(예약 종일 줄 가운데 병원 정보 원장님 것만). 다른 직원의 쉬는 날은 주지 않는다
      'offs', coalesce((select jsonb_agg(jsonb_build_array(x.day, x.staff_id, x.part) order by x.day, x.staff_id, x.part)
                          from public.calendar_allday x
                         where x.hospital_id = h.id and x.type = 'off' and x.day between p_from and p_to
                           and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p.staff) = 'array' then p.staff else '[]'::jsonb end) e
                                        where e ->> 'role' = 'doctor' and e ->> 'id' = x.staff_id)), '[]'::jsonb),
      'saves', coalesce((select jsonb_agg(jsonb_build_array(b.period_key, b.as_of) order by b.period_key)
                           from public.stats_snapshots b where b.hospital_id = h.id and b.part = 'board'), '[]'::jsonb))
      from public.hospitals h
      left join public.clinic_profiles p on p.hospital_id = h.id
     where h.id = any (v_ids) order by h.id;
end;
$$;

-- (다) 의원 하나의 통계 저장본(원장님별 · 치료별 나눔까지). 시행자(직원) 나눔 people.staff는 언제나 빈 목록이다.
--   row 칸은 admin_snapshot_rows와 같다(앱의 같은 검사를 지난다)
create or replace function public.consulting_board(p_hospital_id uuid, p_key text)
returns table (hospital_id uuid, "row" jsonb) language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := public.consulting_ids(array[p_hospital_id]);
begin
  if p_key is null or p_key !~ '^(q7d|q30d|q90d|q12m|ytd|m(0[1-9]|1[0-2]))$' then
    raise exception 'rows not allowed' using errcode = '22023';
  end if;
  return query
    select s.hospital_id, jsonb_build_object(
             'period_key', s.period_key, 'part', s.part, 'as_of', s.as_of, 'span', s.span, 'sig', s.sig,
             'body', case when jsonb_typeof(s.body #> '{totals,people}') = 'object' then jsonb_set(s.body, '{totals,people,staff}', '[]'::jsonb, false) else s.body end,
             'updated_at', s.updated_at)
      from public.stats_snapshots s where s.hospital_id = any (v_ids) and s.period_key = p_key and s.part = 'board';
end;
$$;

-- (라) 열두 달 저장본에서 흐름에 쓰는 칸만: 원장님별 실적 · 신환 재방문 · 예약 지킴 · 치료 줄 · 환자 흐름.
--   의원마다 한 줄(저장본이 없으면 months가 빈 목록), 달마다 한 칸
create or replace function public.consulting_months(p_hospital_ids uuid[])
returns table (hospital_id uuid, "row" jsonb) language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := public.consulting_ids(p_hospital_ids);
begin
  return query
    select h.id, jsonb_build_object('months', coalesce((
      select jsonb_agg(jsonb_build_object(
               'period_key', s.period_key, 'as_of', s.as_of, 'span', s.span,
               'docs', x.totals #> '{people,docs}',
               'doc_keys', x.totals #> '{summary,docs}',
               'fresh', jsonb_build_object('all', x.totals #> '{retention,fresh,cur,all}', 'byDoc', x.totals #> '{retention,fresh,cur,byDoc}'),
               'keep', x.totals #> '{retention,keep,cur,all}',
               'flow', x.totals #> '{retention,flow}',
               'lines', x.totals #> '{rx,all,lines}',
               'mix', x.totals #> '{revenue,all,mix}') order by s.period_key)
        from public.stats_snapshots s cross join lateral jsonb_to_record(s.body) as x (totals jsonb) -- 큰 body도 한 번만 푼다
       where s.hospital_id = h.id and s.part = 'board' and s.period_key ~ '^m(0[1-9]|1[0-2])$'), '[]'::jsonb))
      from public.hospitals h where h.id = any (v_ids) order by h.id;
end;
$$;

-- (마) 의원 하나의 주차별 주사 저장본(첫날 블락 신환 · 다시 받은 수 · 간격). 그 의원의 가장 새 달까지 13달, 새 달부터.
--   묶음(grp)마다 한 줄씩이라 한 달에 여러 줄일 수 있다
create or replace function public.consulting_inj(p_hospital_id uuid)
returns table (hospital_id uuid, "row" jsonb) language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := public.consulting_ids(array[p_hospital_id]);
begin
  return query
    select w.hospital_id, jsonb_build_object('month', w.month, 'grp', w.grp, 'loaded_to', w.loaded_to, 'page', w.page)
      from public.stats_inj_weeks w
     where w.hospital_id = any (v_ids)
       and w.month >= (select to_char(to_date(max(m.month), 'YYYY-MM') - interval '12 months', 'YYYY-MM') from public.stats_inj_weeks m where m.hospital_id = any (v_ids))
     order by w.month desc, w.grp;
end;
$$;

-- 권한: Postgres는 새 함수를 PUBLIC에, Supabase는 anon·authenticated에도 연다. 다 거두고 읽기 함수 다섯만 authenticated에 준다
-- (함수 안에서 관리자인지 다시 본다). 관문 함수와 트리거 함수는 거두기만 한다
revoke all on function public.consulting_ids(uuid[]) from public, anon, authenticated;
revoke all on function public.consulting_touch() from public, anon, authenticated;
revoke all on function public.consulting_task_log() from public, anon, authenticated;
revoke all on function public.consulting_series(uuid[], date, date) from public, anon, authenticated;
revoke all on function public.consulting_facts(uuid[], date, date) from public, anon, authenticated;
revoke all on function public.consulting_board(uuid, text) from public, anon, authenticated;
revoke all on function public.consulting_months(uuid[]) from public, anon, authenticated;
revoke all on function public.consulting_inj(uuid) from public, anon, authenticated;
grant execute on function public.consulting_series(uuid[], date, date) to authenticated;
grant execute on function public.consulting_facts(uuid[], date, date) to authenticated;
grant execute on function public.consulting_board(uuid, text) to authenticated;
grant execute on function public.consulting_months(uuid[]) to authenticated;
grant execute on function public.consulting_inj(uuid) to authenticated;
