-- 리비짓 넣기 DB: revisit_settings 칸 더하기 · 꼬리표 표 revisit_tags · 넣기 기록 표 revisit_runs ·
-- 함수 다섯 revisit_plan·revisit_link·revisit_test·revisit_claim·revisit_report (spec revisit-sync REQ-9716, ADR-057)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(앱·CLI는 실행하지 않는다).
-- 먼저 20261201100000_revisit_settings.sql(spec patients-excel)과 그 앞 모든 migration(my_hospital_id()·touch_updated_at()·
-- my_desk_hospital_id()·admin_view_hospital_id())이 들어가 있어야 한다. 그 표·함수는 다시 만들지 않는다.
-- 20261201100000_revisit_settings.sql을 다시 붙이면 그 파일이 권한을 거두므로 이 파일도 다시 붙인다.
-- 두 번 붙여 넣어도 그대로다(칸·표·찾아보기는 없을 때만 만들고, 제약·정책·트리거·함수는 지우고 다시 만들고, 권한은 거두고 다시 준다.
-- 꼬리표 채우기는 tags_seeded가 거짓인 줄만).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다(없으면 설정 탭 '리비짓 넣기'는 오류 카드이고 저절로 넣기는 계획을 못 읽어 쉰다.
-- '리비짓 사용' 체크 상자와 환자 탭 엑셀은 이 파일 없이도 그대로다).
--
-- 무엇을 왜(ADR-057): 비트 PC 도우미가 환자 줄을 그 의원 리비짓으로 바로 보낸다. 이 DB에는 환자 정보가 없다 — 설정(켜기·시각),
-- 꼬리표 규칙(이름·조건 숫자), 넣기 기록(숫자·날짜·오류 번호), 넣는 PC 표시(pc_tag, 무작위 16자리), 리비짓 병원 번호뿐.
-- 리비짓 열쇠(Client ID·Secret)는 여기 없다(그 PC 도우미 DPAPI에만).
-- 권한: 새 칸 가운데 원장이 고치는 넷(auto_on·first_open_on·evening_on·evening_at)만 authenticated 넣기·고치기 권한을 더한다
-- (patients-excel 정책 그대로 내 병원 줄만). 나머지 칸은 함수만 쓴다. revisit_tags는 원장 내 병원 읽기·넣기·고치기·지우기,
-- revisit_runs는 원장 읽기만(쓰기는 함수만). 데스크는 설정 탭을 못 열지만 비트 PC 저절로 넣기가 데스크 계정으로도 돌아야 하므로
-- revisit_plan·revisit_test·revisit_claim·revisit_report는 원장(my_hospital_id())·데스크(my_desk_hospital_id()) 둘 다 부른다
-- (ADR-049처럼 병원은 함수 안에서만 정하고 데스크는 숫자·규칙만 본다). revisit_link와 manual·p_manual은 원장만.
-- 보는 중(admin_view_hospital_id())이면 모두 막힌다(revisit_plan은 null). 날짜는 한국 날짜((now() at time zone 'Asia/Seoul')::date)

-- ① revisit_settings 칸 (원장 넷 + 함수만 쓰는 칸)
alter table public.revisit_settings
  add column if not exists auto_on boolean not null default true,
  add column if not exists first_open_on boolean not null default true,
  add column if not exists evening_on boolean not null default true,
  add column if not exists evening_at text not null default '19:30',
  add column if not exists tags_seeded boolean not null default false,
  add column if not exists pc_tag text,
  add column if not exists revisit_hospital integer,
  add column if not exists linked_at timestamptz,
  add column if not exists tested_at timestamptz,
  add column if not exists stop_error text,
  add column if not exists stop_at timestamptz,
  add column if not exists through_day date,
  add column if not exists first_from date,
  add column if not exists first_to date,
  add column if not exists first_state text not null default 'none',
  add column if not exists first_paused_on date,
  add column if not exists first_finished_at timestamptz;
alter table public.revisit_settings drop constraint if exists revisit_settings_sync_ok;
alter table public.revisit_settings add constraint revisit_settings_sync_ok check ((
  evening_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  and (pc_tag is null or pc_tag ~ '^[0-9a-f]{16}$')
  and (revisit_hospital is null or revisit_hospital > 0)
  and (stop_error is null or stop_error in ('E-REVISIT-KEY', 'E-REVISIT-IP', 'E-REVISIT-HOSPITAL'))
  and first_state in ('none', 'running', 'done')
  and ((first_from is null and first_to is null) or (first_from is not null and first_to is not null and first_from <= first_to))
) is true);
grant insert (auto_on, first_open_on, evening_on, evening_at), update (auto_on, first_open_on, evening_on, evening_at)
  on table public.revisit_settings to authenticated;

-- ② 꼬리표 표 (환자 정보 아님: 이름·조건)
create table if not exists public.revisit_tags (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  name text not null,
  enabled boolean not null default true,
  kind text not null,
  params jsonb not null default '{}'::jsonb,
  sort smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
alter table public.revisit_tags drop constraint if exists revisit_tags_ok;
alter table public.revisit_tags add constraint revisit_tags_ok check ((
  char_length(name) between 1 and 20 and name !~ '[[:space:]]'
  and kind in ('fu', 'recall', 'lapsed', 'rx')
  and jsonb_typeof(params) = 'object' and octet_length(params::text) <= 512
  and sort between 0 and 99
) is true);
create unique index if not exists revisit_tags_name on public.revisit_tags (hospital_id, lower(name));
drop trigger if exists revisit_tags_touch on public.revisit_tags;
create trigger revisit_tags_touch before update on public.revisit_tags
  for each row execute function public.touch_updated_at();

-- 10개 한도: 같은 병원 넣기를 한 줄로 세운 뒤 센다(동시에 넣어도 11번째는 23514)
create or replace function public.revisit_tags_limit()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('revisit_tags:' || new.hospital_id::text));
  if (select count(*) from public.revisit_tags t where t.hospital_id = new.hospital_id) >= 10 then
    raise exception 'revisit tags limit' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.revisit_tags_limit() from public, anon, authenticated;
drop trigger if exists revisit_tags_limit on public.revisit_tags;
create trigger revisit_tags_limit before insert on public.revisit_tags
  for each row execute function public.revisit_tags_limit();

alter table public.revisit_tags enable row level security;
revoke all on table public.revisit_tags from public, anon, authenticated;
grant select, delete on table public.revisit_tags to authenticated;
grant insert (name, enabled, kind, params, sort), update (name, enabled, kind, params, sort)
  on table public.revisit_tags to authenticated;
drop policy if exists "내 병원 리비짓 꼬리표 읽기" on public.revisit_tags;
create policy "내 병원 리비짓 꼬리표 읽기" on public.revisit_tags for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 리비짓 꼬리표 넣기" on public.revisit_tags;
create policy "내 병원 리비짓 꼬리표 넣기" on public.revisit_tags for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 리비짓 꼬리표 고치기" on public.revisit_tags;
create policy "내 병원 리비짓 꼬리표 고치기" on public.revisit_tags for update to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 리비짓 꼬리표 지우기" on public.revisit_tags;
create policy "내 병원 리비짓 꼬리표 지우기" on public.revisit_tags for delete to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.revisit_tags;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.revisit_tags as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

-- 처음 꼬리표 셋: '리비짓 사용'이 처음 참이 될 때 한 번(tags_seeded). 지우고 다시 켜도 다시 넣지 않는다
create or replace function public.revisit_seed_tags()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- 앱의 upsert(insert … on conflict do update)는 줄이 이미 있어도 넣기 전 트리거를 먼저 부른다(제안 줄은 tags_seeded 거짓).
  -- 그 줄이 있으면 여기서 넣지 않고 고치기 트리거(update of enabled)에 맡긴다 — 지운 처음 꼬리표가 되살아나지 않게
  if tg_op = 'INSERT' and exists (select 1 from public.revisit_settings s where s.hospital_id = new.hospital_id) then
    return new;
  end if;
  if new.enabled and not new.tags_seeded then
    insert into public.revisit_tags (hospital_id, name, kind, params, sort) values
      (new.hospital_id, 'F/U', 'fu', '{"split": "all", "days": 30, "cond": false}'::jsonb, 0),
      (new.hospital_id, '정기주사', 'recall', '{"rule": "all", "days": 30, "past": false}'::jsonb, 1),
      (new.hospital_id, '장기미방문', 'lapsed', '{"months": 6}'::jsonb, 2)
    on conflict (hospital_id, (lower(name))) do nothing;
    new.tags_seeded := true;
  end if;
  return new;
end;
$$;
revoke all on function public.revisit_seed_tags() from public, anon, authenticated;
drop trigger if exists revisit_settings_seed_tags on public.revisit_settings;
create trigger revisit_settings_seed_tags before insert or update of enabled on public.revisit_settings
  for each row execute function public.revisit_seed_tags();
-- 이미 켜진 병원(이 파일 전에 켬)도 한 번 채운다
update public.revisit_settings set enabled = enabled where enabled and not tags_seeded;

-- ③ 넣기 기록 표 (숫자만)
create table if not exists public.revisit_runs (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  kind text not null,
  day_from date,
  day_to date,
  pc_tag text not null,
  started_at timestamptz not null default now(),
  beat_at timestamptz not null default now(),
  finished_at timestamptz,
  stopped boolean not null default false,
  error text,
  planned integer,
  planned_visit integer,
  planned_tag_only integer,
  batches_total integer,
  batches_done integer not null default 0,
  picked integer not null default 0,
  created integer not null default 0,
  updated integer not null default 0,
  same integer not null default 0,
  no_phone integer not null default 0,
  rejected integer not null default 0,
  duplicate integer not null default 0,
  tag_only integer not null default 0,
  tag_counts jsonb not null default '{}'::jsonb);
alter table public.revisit_runs drop constraint if exists revisit_runs_ok;
alter table public.revisit_runs add constraint revisit_runs_ok check ((
  kind in ('first', 'open', 'evening', 'manual')
  and pc_tag ~ '^[0-9a-f]{16}$'
  and ((day_from is null and day_to is null) or (day_from is not null and day_to is not null and day_from <= day_to))
  and (error is null or error ~ '^E-[A-Z0-9-]{1,40}$')
  and least(batches_done, picked, created, updated, same, no_phone, rejected, duplicate, tag_only) >= 0
  and greatest(batches_done, picked, created, updated, same, no_phone, rejected, duplicate, tag_only) <= 1000000
  and coalesce(least(planned, planned_visit, planned_tag_only, batches_total), 0) >= 0
  and coalesce(greatest(planned, planned_visit, planned_tag_only, batches_total), 0) <= 1000000
  and jsonb_typeof(tag_counts) = 'object' and octet_length(tag_counts::text) <= 2048
) is true);
create index if not exists revisit_runs_recent on public.revisit_runs (hospital_id, started_at desc);
alter table public.revisit_runs enable row level security;
revoke all on table public.revisit_runs from public, anon, authenticated;
grant select on table public.revisit_runs to authenticated;
drop policy if exists "내 병원 리비짓 기록 읽기" on public.revisit_runs;
create policy "내 병원 리비짓 기록 읽기" on public.revisit_runs for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.revisit_runs;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.revisit_runs as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

-- ④ 함수 다섯

-- 계획: 그 병원 설정 칸·꼬리표 규칙 JSON 하나(원장·데스크). 없거나 보는 중이면 null
create or replace function public.revisit_plan()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'enabled', s.enabled, 'autoOn', s.auto_on, 'firstOpenOn', s.first_open_on, 'eveningOn', s.evening_on,
    'eveningAt', s.evening_at, 'pcTag', s.pc_tag, 'revisitHospital', s.revisit_hospital, 'testedAt', s.tested_at,
    'stopError', s.stop_error, 'stopAt', s.stop_at, 'throughDay', s.through_day,
    'firstFrom', s.first_from, 'firstTo', s.first_to, 'firstState', s.first_state,
    'firstPausedOn', s.first_paused_on, 'firstFinishedAt', s.first_finished_at,
    'today', (now() at time zone 'Asia/Seoul')::date,
    'tags', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'enabled', t.enabled,
                        'kind', t.kind, 'params', t.params, 'sort', t.sort) order by t.sort, t.created_at, t.id)
                      from public.revisit_tags t where t.hospital_id = s.hospital_id), '[]'::jsonb))
    from public.revisit_settings s
   where s.hospital_id = coalesce(public.my_hospital_id(), public.my_desk_hospital_id())
     and public.admin_view_hospital_id() is null
$$;

-- 열쇠 저장 뒤(원장만): 넣는 PC·리비짓 병원 번호. 병원 번호가 바뀌면 처음 1년을 처음부터
create or replace function public.revisit_link(p_pc text, p_hospital integer)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
  v_found boolean;
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'revisit link not allowed' using errcode = '42501';
  end if;
  if p_pc is null or p_pc !~ '^[0-9a-f]{16}$' or p_hospital is null or p_hospital <= 0 then
    raise exception 'bad revisit link' using errcode = '22023';
  end if;
  update public.revisit_settings s
     set pc_tag = p_pc, linked_at = now(), tested_at = now(), stop_error = null, stop_at = null,
         first_state = case when s.revisit_hospital is distinct from p_hospital then 'none' else s.first_state end,
         first_from = case when s.revisit_hospital is distinct from p_hospital then null else s.first_from end,
         first_to = case when s.revisit_hospital is distinct from p_hospital then null else s.first_to end,
         first_paused_on = case when s.revisit_hospital is distinct from p_hospital then null else s.first_paused_on end,
         first_finished_at = case when s.revisit_hospital is distinct from p_hospital then null else s.first_finished_at end,
         through_day = case when s.revisit_hospital is distinct from p_hospital then null else s.through_day end,
         revisit_hospital = p_hospital
   where s.hospital_id = v_hospital and s.enabled
  returning true into v_found;
  if not coalesce(v_found, false) then
    raise exception 'revisit not enabled' using errcode = '42501';
  end if;
end;
$$;

-- 연결 시험 결과(원장·데스크, 넣는 PC일 때만): 되면 tested_at·멈춤 지움, 멈춤 셋이면 멈춤
create or replace function public.revisit_test(p_pc text, p_error text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := coalesce(public.my_hospital_id(), public.my_desk_hospital_id());
  v_stop boolean := p_error in ('E-REVISIT-KEY', 'E-REVISIT-IP', 'E-REVISIT-HOSPITAL');
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'revisit test not allowed' using errcode = '42501';
  end if;
  if p_pc is null or p_pc !~ '^[0-9a-f]{16}$' or (p_error is not null and p_error !~ '^E-[A-Z0-9-]{1,40}$') then
    raise exception 'bad revisit test' using errcode = '22023';
  end if;
  update public.revisit_settings s
     set tested_at = case when p_error is null then now() else s.tested_at end,
         stop_error = case when p_error is null then null when v_stop then p_error else s.stop_error end,
         stop_at = case when p_error is null then null when v_stop then now() else s.stop_at end
   where s.hospital_id = v_hospital and s.enabled and s.pc_tag = p_pc;
end;
$$;

-- 잡기(원장·데스크): 맞으면 기록 줄 id, 아니면 null. manual·p_manual은 원장만
create or replace function public.revisit_claim(p_kind text, p_from date, p_to date, p_pc text, p_manual boolean)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := public.my_hospital_id();
  v_hospital uuid := coalesce(public.my_hospital_id(), public.my_desk_hospital_id());
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_now text := to_char(now() at time zone 'Asia/Seoul', 'HH24:MI');
  v_manual boolean := coalesce(p_manual, false);
  s public.revisit_settings%rowtype;
  v_id uuid;
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'revisit claim not allowed' using errcode = '42501';
  end if;
  if (p_kind = 'manual' or v_manual) and v_owner is null then
    raise exception 'revisit manual is owner only' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('first', 'open', 'evening', 'manual') or p_pc is null or p_pc !~ '^[0-9a-f]{16}$'
     or (p_from is null) <> (p_to is null) or p_from > p_to or p_to > v_today or p_to - p_from > 400
     or (p_kind = 'first' and (p_from is null or p_to - p_from > 366)) then
    raise exception 'bad revisit claim' using errcode = '22023';
  end if;
  -- 한 병원 잡기를 한 줄로 세운다
  select * into s from public.revisit_settings where hospital_id = v_hospital for update;
  if not found or not s.enabled or s.pc_tag is distinct from p_pc or s.stop_error is not null then
    return null;
  end if;
  if exists (select 1 from public.revisit_runs r where r.hospital_id = v_hospital
              and r.finished_at is null and r.beat_at > now() - interval '3 minutes') then
    return null;
  end if;
  -- 소식이 끊긴 넣기: first는 아래에서 되살리고, 나머지는 멈춤으로 닫는다
  update public.revisit_runs r set finished_at = r.beat_at, stopped = true
   where r.hospital_id = v_hospital and r.finished_at is null and r.kind <> 'first';

  if p_kind = 'first' then
    if s.first_state = 'done' then return null; end if;
    if s.first_state = 'running' and (s.first_from <> p_from or s.first_to <> p_to) then
      raise exception 'bad revisit first range' using errcode = '22023';
    end if;
    if s.first_paused_on = v_today and not v_manual then return null; end if;
    -- 오류로 끝난 처음 1년은 30분 뒤에 다시(원장이 누르면 바로)
    if not v_manual and exists (select 1 from public.revisit_runs r where r.hospital_id = v_hospital and r.kind = 'first'
                                 and r.error is not null and r.finished_at > now() - interval '30 minutes') then
      return null;
    end if;
    update public.revisit_runs r set beat_at = now(), pc_tag = p_pc, finished_at = null, stopped = false
     where r.id = (select r2.id from public.revisit_runs r2
                    where r2.hospital_id = v_hospital and r2.kind = 'first' and r2.error is null
                      and (r2.finished_at is null or r2.stopped) and r2.day_from = p_from and r2.day_to = p_to
                    order by r2.started_at desc limit 1)
    returning r.id into v_id;
    if v_id is null then
      insert into public.revisit_runs (hospital_id, kind, day_from, day_to, pc_tag)
      values (v_hospital, 'first', p_from, p_to, p_pc) returning id into v_id;
    end if;
    update public.revisit_settings
       set first_state = 'running', first_from = p_from, first_to = p_to, first_paused_on = null
     where hospital_id = v_hospital;
    return v_id;
  end if;

  if s.first_state <> 'done' then return null; end if;
  if p_kind = 'open' and not (s.auto_on and s.first_open_on) then return null; end if;
  if p_kind = 'evening' and not (s.auto_on and s.evening_on and v_now >= s.evening_at) then return null; end if;
  if p_kind in ('open', 'evening') then
    if exists (select 1 from public.revisit_runs r where r.hospital_id = v_hospital and r.kind = p_kind
                and (r.started_at at time zone 'Asia/Seoul')::date = v_today
                and r.finished_at is not null and r.error is null and not r.stopped) then
      return null;
    end if;
    if (select count(*) from public.revisit_runs r where r.hospital_id = v_hospital and r.kind = p_kind
         and (r.started_at at time zone 'Asia/Seoul')::date = v_today
         and r.finished_at is not null and (r.error is not null or r.stopped)) >= 3
       or exists (select 1 from public.revisit_runs r where r.hospital_id = v_hospital and r.kind = p_kind
                   and r.finished_at > now() - interval '30 minutes' and (r.error is not null or r.stopped)) then
      return null;
    end if;
  end if;
  insert into public.revisit_runs (hospital_id, kind, day_from, day_to, pc_tag)
  values (v_hospital, p_kind, p_from, p_to, p_pc) returning id into v_id;
  delete from public.revisit_runs r where r.hospital_id = v_hospital and r.started_at < now() - interval '400 days';
  return v_id;
end;
$$;

-- 보고(원장·데스크): 그 병원의 끝나지 않은 그 줄만. 숫자는 더하고(planned·batchesLeft는 미리 세기), 끝나면 설정을 고친다
create or replace function public.revisit_report(p_run uuid, p_done boolean, p_stopped boolean, p_error text,
                                                 p_counts jsonb, p_tag_counts jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := coalesce(public.my_hospital_id(), public.my_desk_hospital_id());
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_done boolean := coalesce(p_done, false);
  v_stopped boolean := coalesce(p_stopped, false);
  v_keys text[] := array['picked', 'created', 'updated', 'same', 'noPhone', 'rejected', 'duplicate', 'tagOnly',
                         'batches', 'planned', 'plannedVisit', 'plannedTagOnly', 'batchesLeft'];
  r public.revisit_runs%rowtype;
  c jsonb := coalesce(p_counts, '{}'::jsonb);
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null or p_run is null then
    raise exception 'revisit report not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(c) <> 'object' or octet_length(c::text) > 1024
     or exists (select 1 from jsonb_each(c) e
                 where not (e.key = any (v_keys)) or jsonb_typeof(e.value) <> 'number'
                    or (e.value)::numeric < 0 or (e.value)::numeric > 1000000 or (e.value)::numeric <> trunc((e.value)::numeric))
     or (p_tag_counts is not null and (jsonb_typeof(p_tag_counts) <> 'object' or octet_length(p_tag_counts::text) > 2048
         or exists (select 1 from jsonb_each(p_tag_counts) e
                     where e.key !~ '^[0-9a-f-]{36}$' or jsonb_typeof(e.value) <> 'number'
                        or (e.value)::numeric < 0 or (e.value)::numeric > 1000000)))
     or (p_error is not null and p_error !~ '^E-[A-Z0-9-]{1,40}$') then
    raise exception 'bad revisit report' using errcode = '22023';
  end if;
  select * into r from public.revisit_runs where id = p_run and hospital_id = v_hospital and finished_at is null for update;
  if not found then return; end if;
  update public.revisit_runs
     set picked = picked + coalesce((c ->> 'picked')::int, 0),
         created = created + coalesce((c ->> 'created')::int, 0),
         updated = updated + coalesce((c ->> 'updated')::int, 0),
         same = same + coalesce((c ->> 'same')::int, 0),
         no_phone = no_phone + coalesce((c ->> 'noPhone')::int, 0),
         rejected = rejected + coalesce((c ->> 'rejected')::int, 0),
         duplicate = duplicate + coalesce((c ->> 'duplicate')::int, 0),
         tag_only = tag_only + coalesce((c ->> 'tagOnly')::int, 0),
         batches_done = batches_done + coalesce((c ->> 'batches')::int, 0),
         planned = case when c ? 'planned' then r.picked + (c ->> 'planned')::int else planned end,
         planned_visit = case when c ? 'plannedVisit' then (c ->> 'plannedVisit')::int else planned_visit end,
         planned_tag_only = case when c ? 'plannedTagOnly' then (c ->> 'plannedTagOnly')::int else planned_tag_only end,
         batches_total = case when c ? 'batchesLeft' then r.batches_done + (c ->> 'batchesLeft')::int else batches_total end,
         tag_counts = coalesce(p_tag_counts, tag_counts),
         error = p_error,
         stopped = v_stopped,
         beat_at = now(),
         finished_at = case when v_done then now() else null end
   where id = p_run;
  if not v_done then return; end if;
  if p_error is null and not v_stopped then
    if r.kind = 'first' then
      update public.revisit_settings
         set first_state = 'done', first_finished_at = now(), first_paused_on = null,
             through_day = greatest(through_day, least(r.day_to, v_today - 1))
       where hospital_id = v_hospital;
    elsif r.day_to is not null then
      update public.revisit_settings set through_day = greatest(through_day, least(r.day_to, v_today - 1))
       where hospital_id = v_hospital;
    end if;
  elsif v_stopped and r.kind = 'first' and p_error is null then
    update public.revisit_settings set first_paused_on = v_today where hospital_id = v_hospital;
  end if;
  if p_error in ('E-REVISIT-KEY', 'E-REVISIT-IP', 'E-REVISIT-HOSPITAL') then
    update public.revisit_settings set stop_error = p_error, stop_at = now() where hospital_id = v_hospital;
  end if;
end;
$$;

revoke all on function public.revisit_plan() from public, anon, authenticated;
revoke all on function public.revisit_link(text, integer) from public, anon, authenticated;
revoke all on function public.revisit_test(text, text) from public, anon, authenticated;
revoke all on function public.revisit_claim(text, date, date, text, boolean) from public, anon, authenticated;
revoke all on function public.revisit_report(uuid, boolean, boolean, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.revisit_plan() to authenticated;
grant execute on function public.revisit_link(text, integer) to authenticated;
grant execute on function public.revisit_test(text, text) to authenticated;
grant execute on function public.revisit_claim(text, date, date, text, boolean) to authenticated;
grant execute on function public.revisit_report(uuid, boolean, boolean, text, jsonb, jsonb) to authenticated;
