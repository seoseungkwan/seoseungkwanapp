-- 카톡알림(시험판) 서버 표: 병원 설정 한 줄(kakao_settings)·문구(kakao_templates)·보낼 줄이자 보낸 기록(kakao_msgs),
-- 예약 줄(calendar_appts)에 붙는 트리거 셋(kakao_appts_ins·kakao_appts_upd·kakao_appts_del), 화면이 부르는 함수 아홉
-- (kakao_start·kakao_tick·kakao_skip·kakao_after_save·kakao_add_one·kakao_resume·kakao_link·kakao_claim·kakao_report)
-- (spec kakao-alimtalk REQ-11301·11306·11307·11309~11312·11317, 권한·보안 REQ-11319, design.md 3-2, ADR-075)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(앱·CLI는 실행하지 않는다).
-- 먼저 20261028000000_auth.sql(hospitals·my_hospital_id())·20261117010000_calendar.sql(calendar_appts)·20261118100000_desk_accounts.sql
-- (my_desk_hospital_id()·my_clinic_hospital_id())·20261124000000_admin_view.sql(admin_view_hospital_id())·20261126000000_google_link.sql(g_gone)이
-- 들어가 있어야 한다(지금 모든 migration 뒤에 붙인다). 그 표·함수·트리거는 여기서 다시 만들지 않는다(글자·권한 그대로).
-- 두 번 붙여 넣어도 그대로다(표·찾아보기는 없을 때만 만들고, 함수·트리거는 바꿔 쓰고, 권한은 거두고 다시 주고, 정책은 지우고 다시 만든다.
-- 이미 있던 줄은 그대로).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다(없으면 카톡알림 화면만 못 읽고 예약 탭·환자 탭은 카톡 칸 없이 그대로다).
-- 이 파일만 먼저 붙인 동안에도 옛 사이트는 그대로 돈다(아무 의원도 안 켠 상태라 트리거가 설정 줄만 찾아보고 끝난다).
--
-- 되돌리기: 예약 저장에 조금이라도 이상이 있으면 아래 세 줄만 SQL Editor에서 실행한다. 예약 탭은 이 파일을 붙이기 전과 똑같아지고,
-- 카톡 표·기록은 남는다(다시 켜려면 이 파일을 다시 붙인다. 그 사이 바뀐 예약은 카톡알림 화면이 1시간 안에 다시 맞춘다).
--   drop trigger if exists kakao_appts_ins on public.calendar_appts;
--   drop trigger if exists kakao_appts_upd on public.calendar_appts;
--   drop trigger if exists kakao_appts_del on public.calendar_appts;
-- 한 의원만 멈추려면: update public.kakao_settings set enabled = false where hospital_id = '그 병원 id';
--
-- 무엇을 왜(ADR-075): 예약 전날·당일 안내를 저절로 보내려고, 예약 줄이 어느 길로 바뀌든(웹·구글 맞추기·다른 PC) DB가 보낼 줄을 맞춘다.
-- 시험판이라 환자에게 나가는 길이 없다: 방식은 '기록만'(rec)과 '내 번호로만'(me — 비트 PC 도우미가 자기에게 저장된 시험 번호로만) 둘뿐이다.
-- 두는 것: 예약에서 온 이름·차트번호(ADR-030 범위)·오실 날·종류·문구·상태. 두지 않는 것: 전화번호·생일·솔라피 열쇠·원장님이 쓴 말(칸이 없다).
-- 환자 탭에서 만든 줄(one)과 시험 줄(test)은 이름도 두지 않는다(제약). 두 번 안 가는 것은 고유 열쇠(병원, 사람, 오실 날, 단계)가 막는다.
-- 날짜·시각은 모두 한국(Asia/Seoul)이다. 1년 지난 줄은 kakao_tick이 지운다.
--
-- 예약 저장을 막지 않게: (1) 트리거 몸통은 무엇이 실패해도(시간 넘김·잠금 기다림까지) 삼키고 실패한 때(plan_failed_at)만 적는다. 다음 kakao_tick이
-- 앞 14일을 다시 맞춘다. (2) 트리거는 잠금을 2초까지만 기다린다. (3) 예약 탭 표는 읽기만 하고 고치거나 잠그지 않는다. (4) 문장마다 한 번 돈다
-- (500줄을 한 번에 넣어도 한 번). (5) 안 켠 의원·지난 날·구글 칸만 바뀐 저장은 아무 일도 안 한다.
-- 잠금 차례: 카톡 줄을 쓰는 모든 길이 자기 병원 kakao_settings 줄 하나를 먼저 잠근 뒤 kakao_msgs를 쓴다. 차례가 하나라 서로 엇갈려 멈추지 않고,
-- 앞 일이 끝난 뒤의 예약을 읽으므로 취소한 예약이 옛 모습으로 되살아나지 않는다. 예약 줄을 먼저 잠근 저장도 카톡 쪽이 예약을 잠그지 않아 엇갈리지 않는다.
--
-- 권한: 로그인 안 한 사용자(anon)는 아무것도 못 한다. 표 셋은 public·anon·authenticated 권한을 다 거둔 뒤 읽기만 주고, 원장만 설정 여섯 칸 고치기와
-- 문구 넣기·고치기 칸을 쓴다. kakao_msgs는 함수로만 쓴다. 원장 = my_hospital_id(), 데스크 = my_desk_hospital_id()(읽기와 함수).
-- 관리자 다른 의원 보기(ADR-046)는 restrictive 하나와 함수 안 확인으로 막는다(보는 중이면 0줄·42501, 예약 줄과 같은 '보기 ×').
-- 안쪽 함수·트리거 함수는 아무도 바로 부르지 못한다

-- ① 표 셋 ─────────────────────────────────────────────────────────────────────

-- 병원마다 한 줄(원장이 카톡알림을 처음 열 때 kakao_start가 만든다). 줄이 없는 의원에서는 아무 일도 안 한다.
-- mode는 이 둘뿐이다(환자에게 보내는 방식은 다음 명세에서 연다)
create table if not exists public.kakao_settings (
  hospital_id uuid primary key references public.hospitals (id) on delete cascade,
  enabled boolean not null default true, -- 끄기는 운영자만
  mode text not null default 'rec' check (mode in ('rec', 'me')),
  pre_at time not null default '20:00' check (pre_at between time '06:00' and time '22:00'), -- 전날 안내 시각
  day_at time not null default '08:00' check (day_at between time '06:00' and time '22:00'), -- 당일 안내 시각
  confirm_default boolean not null default true,
  day_limit integer not null default 300 check (day_limit between 1 and 1000),
  -- {종류 id: {pre: 문구 id | null, day: 문구 id | null}}. null = 보내지 않음, 칸이 없으면 처음 문구
  kind_map jsonb not null default '{}'::jsonb check (jsonb_typeof(kind_map) = 'object' and octet_length(kind_map::text) <= 8192),
  pc_tag text check (pc_tag ~ '^[0-9a-f]{16}$'), -- 보내는 PC 표시(무작위 16자리)
  seen_at timestamptz, -- 보내는 PC의 마지막 소식
  paused_day date, -- 하루 한도로 멈춘 날
  resumed_day date, -- 사람이 '이어서 보내기'를 누른 날(그날은 한도 없음)
  plan_failed_at timestamptz, -- 예약에서 맞추기가 실패한 때(비면 괜찮음)
  replanned_at timestamptz, -- 마지막으로 앞 14일을 다시 맞춘 때
  created_at timestamptz not null default now()
);

-- 문구. 칸({환자명} 등)이 맞는지는 앱이 본다
create table if not exists public.kakao_templates (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  id text not null check (id ~ '^[a-z0-9]{1,20}$'),
  name text not null check (char_length(name) between 1 and 20 and btrim(name) <> ''),
  body text not null check (char_length(body) between 1 and 1000),
  solapi_id text check (char_length(solapi_id) <= 60),
  builtin boolean not null default false,
  sort integer not null default 0 check (sort between 0 and 999),
  primary key (hospital_id, id)
);

-- 보낼 줄이자 보낸 기록. person = 'c:' + 차트번호, 없으면 'n:' + 이름, 시험 줄은 't:' + id 앞 12자.
-- 상태: wait 대기 · going 보내는 중 · rec 기록만 · sent 보냄 · arrived 도착 · fail 실패 · unsure 확인 못 함 · late 늦음 · held 한도로 멈춤 · cancel 취소함 · skip 보내지 않음
create table if not exists public.kakao_msgs (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  person text not null check (person ~ '^[cnt]:' and char_length(person) between 3 and 30),
  chart text check (chart ~ '^[0-9]{1,10}$'),
  name text check (char_length(name) <= 20),
  day date not null, -- 오실 날
  stage text not null check (stage in ('ok', 'pre', 'day', 'one', 'test')),
  start_min smallint,
  kinds text check (char_length(kinds) <= 100),
  template text not null check (template ~ '^[a-z0-9]{1,20}$'),
  appt_id uuid, -- 그 사람 그날 가장 이른 예약(외래 열쇠 없음 — 예약이 지워져도 기록은 남는다)
  due_at timestamptz not null, -- 보낼 때
  due_day date generated always as ((due_at at time zone 'Asia/Seoul')::date) stored, -- 보낼 때의 한국 날짜
  state text not null default 'wait'
    check (state in ('wait', 'going', 'rec', 'sent', 'arrived', 'fail', 'unsure', 'late', 'held', 'cancel', 'skip')),
  why text check (why in ('cancel', 'came', 'noshow', 'gone', 'moved', 'kind', 'appt', 'me-cap')),
  mode text check (mode in ('rec', 'me')), -- 처리될 때의 방식
  msg_type text check (msg_type in ('SMS', 'LMS')),
  code text check (code ~ '^E-[A-Z0-9-]{1,40}$'),
  claimed_at timestamptz, -- 보내는 PC가 차지한 때
  done_at timestamptz, -- 지금 상태로 끝난 때(기록만은 보낼 때, 대기면 비움)
  created_at timestamptz not null default now(),
  constraint kakao_msgs_one unique (hospital_id, person, day, stage), -- 두 번 안 감
  constraint kakao_msgs_no_name check (name is null or stage not in ('one', 'test'))
);
create index if not exists kakao_msgs_due on public.kakao_msgs (hospital_id, due_at) where state in ('wait', 'going');
create index if not exists kakao_msgs_log on public.kakao_msgs (hospital_id, due_day desc);

-- ② 안쪽 함수 ──────────────────────────────────────────────────────────────────

-- 사람 열쇠: 차트번호가 있으면 앞자리 0을 뗀 차트번호(0123과 123은 한 분), 없으면 이름
create or replace function public.kakao_person(p_chart text, p_name text)
returns text language sql immutable security definer set search_path = ''
as $$
  select case when btrim(coalesce(p_chart, '')) <> '' then 'c:' || coalesce(nullif(ltrim(btrim(p_chart), '0'), ''), '0') else 'n:' || btrim(p_name) end
$$;

-- 부른 사람의 병원: 원장(p_owner 거짓이면 데스크도). 병원이 없거나 다른 의원을 보는 중이면 42501
create or replace function public.kakao_who(p_owner boolean)
returns uuid language plpgsql stable security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
begin
  if v_hospital is null and not p_owner then
    v_hospital := public.my_desk_hospital_id();
  end if;
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'kakao: not allowed' using errcode = '42501';
  end if;
  return v_hospital;
end
$$;

-- 그 병원 설정 줄을 잠그고 준다(카톡 줄을 쓰기 전에 늘 먼저). 안 켰으면 42501
create or replace function public.kakao_lock(p_hospital uuid)
returns public.kakao_settings language plpgsql security definer set search_path = ''
as $$
declare
  s public.kakao_settings;
begin
  select * into s from public.kakao_settings k where k.hospital_id = p_hospital for update;
  if not found or not s.enabled then
    raise exception 'kakao: not enabled' using errcode = '42501';
  end if;
  return s;
end
$$;

-- 그 날들의 산 예약(도착 전·취소 아님·구글에서 안 지워짐)
create or replace function public.kakao_alive(p_hospital uuid, p_days date[])
returns table (person text, day date, id uuid, chart text, name text, start_min smallint, kind_id text, kind_name text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select public.kakao_person(a.chart, a.name), a.day, a.id, a.chart, a.name, a.start_min, a.kind_id, a.kind_name, a.created_at
    from public.calendar_appts a
   where a.hospital_id = p_hospital and a.day = any (p_days)
     and a.status = 'auto' and a.auto is null and not a.g_gone
$$;

-- (사람, 날) 짝마다 있어야 할 단계 셋(ok·pre·day): 이른 예약의 시작·이름·id, 종류 이름(이른 차례, 쉼표), 문구(이른 예약부터 '보내지 않음'이 아닌 첫 값,
-- 모두 '보내지 않음'이면 null), 보낼 때. 산 예약이 없는 짝은 나오지 않는다
create or replace function public.kakao_plan(p_hospital uuid, p_persons text[], p_days date[])
returns table (person text, day date, stage text, chart text, name text, start_min smallint, kinds text, appt_id uuid, template text, due_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  with pair as (
    select distinct u.person, u.day from unnest(p_persons, p_days) as u (person, day)
  ), appt as (
    select v.*,
           row_number() over (partition by v.person, v.day order by v.start_min, v.created_at, v.id) as n,
           row_number() over (partition by v.person, v.day, v.kind_name order by v.start_min, v.created_at, v.id) as kind_n
      from public.kakao_alive(p_hospital, p_days) v
      join pair p on p.person = v.person and p.day = v.day
  ), worded as (
    select a.*, t.stage, s.pre_at, s.day_at,
           case when jsonb_typeof(m.pick) = 'null' then null
                when jsonb_typeof(m.pick) = 'string' and (m.pick #>> '{}') ~ '^[a-z0-9]{1,20}$' then m.pick #>> '{}'
                else t.stage -- 정한 것이 없거나 모양이 틀리면 처음 문구(id가 단계 이름과 같다)
           end as word
      from appt a
      join public.kakao_settings s on s.hospital_id = p_hospital
     cross join (values ('ok'), ('pre'), ('day')) as t (stage)
     cross join lateral (select s.kind_map -> a.kind_id -> t.stage as pick) m
  )
  select w.person, w.day, w.stage,
         min(w.chart) filter (where w.n = 1),
         min(w.name) filter (where w.n = 1),
         min(w.start_min),
         left(string_agg(w.kind_name, ', ' order by w.n) filter (where w.kind_n = 1), 100),
         (array_agg(w.id order by w.n))[1],
         (array_agg(w.word order by w.n) filter (where w.word is not null))[1],
         case w.stage
           when 'pre' then ((w.day - 1) + w.pre_at) at time zone 'Asia/Seoul'
           when 'day' then (w.day + w.day_at) at time zone 'Asia/Seoul'
           else now()
         end
    from worded w
   group by w.person, w.day, w.stage, w.pre_at, w.day_at
$$;

-- 맞추기: (사람, 날) 짝마다 보낼 줄을 산 예약에 맞춘다. 같은 짝을 몇 번 불러도 결과가 같다
create or replace function public.kakao_replan(p_hospital uuid, p_persons text[], p_days date[])
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  s public.kakao_settings;
  v_persons text[];
  v_days date[];
begin
  select * into s from public.kakao_settings k where k.hospital_id = p_hospital for update;
  if not found or not s.enabled then
    return;
  end if;
  select array_agg(x.person), array_agg(x.day) into v_persons, v_days
    from (select distinct u.person, u.day from unnest(p_persons, p_days) as u (person, day) where u.person is not null and u.day >= v_today) x;
  if v_days is null then
    return;
  end if;

  -- 산 예약이 있는데 줄이 없는 단계: 시각 전일 때만 만든다
  insert into public.kakao_msgs (hospital_id, person, chart, name, day, stage, start_min, kinds, template, appt_id, due_at)
  select p_hospital, p.person, p.chart, p.name, p.day, p.stage, p.start_min, p.kinds, p.template, p.appt_id, p.due_at
    from public.kakao_plan(p_hospital, v_persons, v_days) p
   where p.stage <> 'ok' and p.template is not null and p.due_at > now()
   order by p.person, p.day, p.stage
  on conflict on constraint kakao_msgs_one do nothing;

  -- 대기 줄은 시작·종류·문구·이름·예약 번호만 새로(보낼 때는 그대로), 문구가 없어진 단계는 취소(kind), 취소했던 줄은 시각 전이면 다시 대기.
  -- 사람이 '보내지 않기' 한 줄과 끝난 줄은 건드리지 않는다
  update public.kakao_msgs m
     set state = case when p.template is null then 'cancel' else 'wait' end,
         why = case when p.template is null then 'kind' end,
         done_at = case when p.template is null then now() end,
         template = coalesce(p.template, m.template),
         chart = p.chart, name = p.name, start_min = p.start_min, kinds = p.kinds, appt_id = p.appt_id
    from public.kakao_plan(p_hospital, v_persons, v_days) p
   where m.hospital_id = p_hospital and m.person = p.person and m.day = p.day and m.stage = p.stage
     and (m.state = 'wait' or (m.state = 'cancel' and m.due_at > now() and p.template is not null))
     and (m.state, m.template, m.chart, m.name, m.start_min, m.kinds, m.appt_id)
         is distinct from ('wait'::text, p.template, p.chart, p.name, p.start_min, p.kinds, p.appt_id);

  -- 환자 탭에서 만든 줄(one)은 같은 분·같은 날 예약이 생기면 취소(예약 안내로 간다)
  update public.kakao_msgs m
     set state = 'cancel', why = 'appt', done_at = now()
    from unnest(v_persons, v_days) as x (person, day)
   where m.hospital_id = p_hospital and m.person = x.person and m.day = x.day and m.stage = 'one' and m.state = 'wait'
     and exists (select 1 from public.kakao_alive(p_hospital, v_days) v where v.person = m.person and v.day = m.day);

  -- 산 예약이 하나도 안 남은 짝: 대기 줄 취소. 까닭은 그날 남은 예약 가운데 마지막으로 고친 것, 그날 예약 줄이 없으면 그 예약이 다른 날에 있을 때 moved(옮김), 지워졌으면 cancel
  update public.kakao_msgs m
     set state = 'cancel', done_at = now(),
         why = coalesce((select case when a.status <> 'auto' then a.status when a.auto is not null then a.auto else 'gone' end
                           from public.calendar_appts a
                          where a.hospital_id = p_hospital and a.day = m.day and public.kakao_person(a.chart, a.name) = m.person
                          order by a.updated_at desc, a.id
                          limit 1),
                        case when exists (select 1 from public.calendar_appts a where a.id = m.appt_id and a.hospital_id = p_hospital) then 'moved' else 'cancel' end)
    from unnest(v_persons, v_days) as x (person, day)
   where m.hospital_id = p_hospital and m.person = x.person and m.day = x.day and m.stage in ('ok', 'pre', 'day') and m.state = 'wait'
     and not exists (select 1 from public.kakao_alive(p_hospital, v_days) v where v.person = m.person and v.day = m.day);
end
$$;

-- 사람 열쇠 바꾸기: 같은 예약·같은 날에 사람 열쇠만 바뀐 줄(신환에게 차트번호가 생김 등)은 새로 만들지 않고 이어 쓴다(상태가 이어진다).
-- 옛 열쇠로 산 예약이 그날 더 있거나 새 열쇠의 그 단계 줄이 이미 있으면 그대로 두고 맞추기에 맡긴다
create or replace function public.kakao_rekey(p_hospital uuid, p_appts uuid[], p_olds text[])
returns void language plpgsql security definer set search_path = ''
as $$
declare
  s public.kakao_settings;
begin
  select * into s from public.kakao_settings k where k.hospital_id = p_hospital for update;
  if not found or not s.enabled then
    return;
  end if;
  update public.kakao_msgs t
     set person = w.person, chart = w.chart, name = w.name
    from (
      select distinct on (public.kakao_person(a.chart, a.name), a.day, m.stage)
             m.id, public.kakao_person(a.chart, a.name) as person, a.chart, a.name
        from unnest(p_appts, p_olds) as x (appt, old_person)
        join public.calendar_appts a on a.id = x.appt and a.hospital_id = p_hospital
        join public.kakao_msgs m on m.hospital_id = p_hospital and m.person = x.old_person and m.day = a.day and m.stage in ('ok', 'pre', 'day')
       where public.kakao_person(a.chart, a.name) <> x.old_person
         and not exists (select 1 from public.kakao_alive(p_hospital, array[a.day]) v where v.person = x.old_person)
         and not exists (select 1 from public.kakao_msgs n
                          where n.hospital_id = p_hospital and n.person = public.kakao_person(a.chart, a.name) and n.day = a.day and n.stage = m.stage)
       order by public.kakao_person(a.chart, a.name), a.day, m.stage, a.start_min, m.id
    ) w
   where t.id = w.id;
end
$$;

-- 오늘부터 p_to까지(null이면 끝없이) 예약과 대기 줄을 모두 다시 맞춘다. 실패하면(시간 넘김도) 던지지 않고 실패한 때만 적는다(화면은 열린다)
create or replace function public.kakao_replan_days(p_hospital uuid, p_to date)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_persons text[];
  v_days date[];
begin
  perform public.kakao_lock(p_hospital);
  begin
    select array_agg(x.person), array_agg(x.day) into v_persons, v_days
      from (
        select public.kakao_person(a.chart, a.name) as person, a.day
          from public.calendar_appts a
         where a.hospital_id = p_hospital and a.day >= v_today and (p_to is null or a.day <= p_to)
        union
        select m.person, m.day
          from public.kakao_msgs m
         where m.hospital_id = p_hospital and m.state = 'wait' and m.day >= v_today and (p_to is null or m.day <= p_to)
      ) x;
    perform public.kakao_replan(p_hospital, v_persons, v_days);
    update public.kakao_settings k set plan_failed_at = null, replanned_at = now() where k.hospital_id = p_hospital;
  exception when query_canceled or others then
    update public.kakao_settings k set plan_failed_at = now() where k.hospital_id = p_hospital;
  end;
end
$$;

-- 시각이 된 줄 처리(아무것도 밖으로 보내지 않는다): 1년 지난 줄 지우기 → 차지하고 10분 지난 줄 unsure → 시각이 된 날마다 이른 차례로.
-- 한도는 '보낼 때의 한국 날짜'마다 센다(끝난 줄 + 보내는 중). 취소·보내지 않음·늦음·멈춤은 세지 않는다
create or replace function public.kakao_settle(p_hospital uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  s public.kakao_settings;
  v_day date;
  v_sent integer; -- 오늘 차지한 시험 문자(결과와 상관없이)
  v_left integer; -- 그날 한도까지 남은 수(null = 한도 없음)
  v_took integer;
begin
  select * into s from public.kakao_settings k where k.hospital_id = p_hospital for update;
  if not found or not s.enabled then
    return;
  end if;
  delete from public.kakao_msgs m where m.hospital_id = p_hospital and m.due_day < (v_today - interval '1 year')::date;
  -- 보냈는지 모르는 줄은 다시 보내지 않는다
  update public.kakao_msgs m set state = 'unsure', done_at = now()
   where m.hospital_id = p_hospital and m.state = 'going' and m.claimed_at < now() - interval '10 minutes';
  select count(*) into v_sent from public.kakao_msgs m
   where m.hospital_id = p_hospital and m.due_day >= v_today - 1 and m.mode = 'me'
     and m.claimed_at >= v_today::timestamp at time zone 'Asia/Seoul';

  for v_day in
    select distinct m.due_day from public.kakao_msgs m
     where m.hospital_id = p_hospital and m.state = 'wait' and m.due_at <= now() order by 1
  loop
    if s.resumed_day = v_day then
      v_left := null;
    elsif s.paused_day = v_day then
      v_left := 0;
    else
      select greatest(s.day_limit - count(*), 0) into v_left from public.kakao_msgs m
       where m.hospital_id = p_hospital and m.due_day = v_day and m.state in ('going', 'rec', 'sent', 'arrived', 'fail', 'unsure');
    end if;

    -- 멈춘 날이 아니면: 'me'는 2시간 넘게 지난 줄을 보내지 않고, 'rec'이거나 시험 문자 10건을 다 쓴 날은 남은 한도만큼 기록만 남긴다
    if s.paused_day is distinct from v_day or s.resumed_day = v_day then
      if s.mode = 'me' then
        update public.kakao_msgs m set state = 'late', done_at = now()
         where m.hospital_id = p_hospital and m.state = 'wait' and m.due_day = v_day and m.due_at < now() - interval '2 hours';
      end if;
      if s.mode = 'rec' or v_sent >= 10 then
        update public.kakao_msgs m
           set state = 'rec', mode = s.mode, why = case when s.mode = 'me' then 'me-cap' end, done_at = m.due_at
         where m.id in (select w.id from public.kakao_msgs w
                         where w.hospital_id = p_hospital and w.state = 'wait' and w.due_day = v_day and w.due_at <= now()
                         order by w.due_at, w.person, w.stage
                         limit v_left);
        get diagnostics v_took = row_count;
        v_left := v_left - v_took;
      end if;
    end if;

    -- 한도가 다 찼는데 시각이 된 줄이 남음: 지난 날이면 보내지 않고 끝(held), 오늘이면 멈추고 대기로 둔다
    if v_left = 0 then
      if v_day < v_today then
        update public.kakao_msgs m set state = 'held', done_at = now()
         where m.hospital_id = p_hospital and m.state = 'wait' and m.due_day = v_day;
      elsif exists (select 1 from public.kakao_msgs m
                     where m.hospital_id = p_hospital and m.state = 'wait' and m.due_day = v_day and m.due_at <= now()) then
        update public.kakao_settings k set paused_day = v_today where k.hospital_id = p_hospital and k.paused_day is distinct from v_today;
      end if;
    end if;
  end loop;
end
$$;

-- 문구는 병원마다 20개까지(같은 병원 넣기를 한 줄로 세운 뒤 센다). 이미 있는 id면 세지 않는다(겹침 처리가 이어받는다)
create or replace function public.kakao_templates_cap()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('kakao_templates:' || new.hospital_id::text));
  if not exists (select 1 from public.kakao_templates t where t.hospital_id = new.hospital_id and t.id = new.id)
     and (select count(*) from public.kakao_templates t where t.hospital_id = new.hospital_id) >= 20 then
    raise exception 'kakao: too many templates' using errcode = '23514';
  end if;
  return new;
end
$$;

-- ③ 예약 줄 트리거 함수 ──────────────────────────────────────────────────────────

-- 문장 하나에 한 번: 바뀐 (병원, 사람, 날)만 모아 병원마다 맞춘다. 무엇이 실패해도 예약 저장은 된다 — when others가 안 잡는 시간 넘김(query_canceled)과
-- assert까지 잡고, 실패한 때를 적는 것도 실패하면 그냥 넘어간다. 잡으면 안쪽에서 한 일과 잠금은 모두 되돌려진다
create or replace function public.kakao_appts_sync()
returns trigger language plpgsql security definer set search_path = '' set lock_timeout = '2s'
as $$
declare
  v_today date;
  v_hospitals uuid[];
  v_persons text[];
  v_days date[];
  v_appts uuid[]; -- 사람 열쇠만 바뀐 예약과 그 옛 열쇠
  v_olds text[];
  v_hospital uuid;
  v_p text[];
  v_d date[];
begin
  begin
    v_today := (now() at time zone 'Asia/Seoul')::date;
    if tg_op = 'INSERT' then
      if not exists (select 1 from new_rows n join public.kakao_settings s on s.hospital_id = n.hospital_id and s.enabled) then
        return null;
      end if;
      select array_agg(x.hospital_id), array_agg(x.person), array_agg(x.day) into v_hospitals, v_persons, v_days
        from (select distinct n.hospital_id, public.kakao_person(n.chart, n.name) as person, n.day from new_rows n where n.day >= v_today) x;
    elsif tg_op = 'DELETE' then
      if not exists (select 1 from old_rows o join public.kakao_settings s on s.hospital_id = o.hospital_id and s.enabled) then
        return null;
      end if;
      select array_agg(x.hospital_id), array_agg(x.person), array_agg(x.day) into v_hospitals, v_persons, v_days
        from (select distinct o.hospital_id, public.kakao_person(o.chart, o.name) as person, o.day from old_rows o where o.day >= v_today) x;
    else
      if not exists (select 1 from new_rows n join public.kakao_settings s on s.hospital_id = n.hospital_id and s.enabled) then
        return null;
      end if;
      -- 카톡에 쓰는 칸이 바뀐 줄만(구글 칸·메모·길이·시행자만 바뀌면 아무 일도 안 한다)
      with changed as materialized (
        select n.id, o.hospital_id as old_hospital, n.hospital_id as new_hospital, o.day as old_day, n.day as new_day,
               public.kakao_person(o.chart, o.name) as old_person, public.kakao_person(n.chart, n.name) as new_person,
               (o.chart is null or o.name = n.name) as same_one -- 차트번호가 있던 예약을 다른 분으로 바꾼 것은 이어 주지 않는다
          from old_rows o
          join new_rows n on n.id = o.id
         where (o.day >= v_today or n.day >= v_today)
           and (o.day, o.start_min, o.name, o.chart, o.kind_id, o.kind_name, o.status, o.auto, o.g_gone)
               is distinct from (n.day, n.start_min, n.name, n.chart, n.kind_id, n.kind_name, n.status, n.auto, n.g_gone)
      ), pair as (
        select c.old_hospital as hospital_id, c.old_person as person, c.old_day as day from changed c where c.old_day >= v_today
        union
        select c.new_hospital, c.new_person, c.new_day from changed c where c.new_day >= v_today
      ), renamed as (
        select c.id, c.old_person from changed c
         where c.old_day = c.new_day and c.new_day >= v_today and c.old_person <> c.new_person and c.same_one
      )
      select (select array_agg(p.hospital_id order by p.hospital_id, p.person, p.day) from pair p),
             (select array_agg(p.person order by p.hospital_id, p.person, p.day) from pair p),
             (select array_agg(p.day order by p.hospital_id, p.person, p.day) from pair p),
             (select array_agg(r.id order by r.id) from renamed r),
             (select array_agg(r.old_person order by r.id) from renamed r)
        into v_hospitals, v_persons, v_days, v_appts, v_olds;
    end if;
    if v_hospitals is null then
      return null;
    end if;

    for v_hospital in
      select distinct x.hospital_id from unnest(v_hospitals) as x (hospital_id)
        join public.kakao_settings s on s.hospital_id = x.hospital_id and s.enabled
    loop
      begin
        if v_appts is not null then
          perform public.kakao_rekey(v_hospital, v_appts, v_olds);
        end if;
        select array_agg(x.person order by x.person, x.day), array_agg(x.day order by x.person, x.day) into v_p, v_d
          from unnest(v_hospitals, v_persons, v_days) as x (hospital_id, person, day) where x.hospital_id = v_hospital;
        perform public.kakao_replan(v_hospital, v_p, v_d);
      exception when query_canceled or assert_failure or others then
        begin
          update public.kakao_settings k set plan_failed_at = now() where k.hospital_id = v_hospital;
        exception when query_canceled or assert_failure or others then
          null;
        end;
      end;
    end loop;
  exception when query_canceled or assert_failure or others then
    -- 모으다가 실패: 저장한 사람의 병원에 적는다
    begin
      update public.kakao_settings k set plan_failed_at = now() where k.hospital_id = public.my_clinic_hospital_id() and k.enabled;
    exception when query_canceled or assert_failure or others then
      null;
    end;
  end;
  return null;
end
$$;

-- ④ 화면이 부르는 함수 아홉 ────────────────────────────────────────────────────────
-- 병원은 늘 함수가 정한다(kakao_who). 틀린 값 22023, 안 켠 의원 42501(start·tick·claim은 빼고)

-- 처음 열기(원장): 설정 줄·문구 다섯(있으면 그대로) + 오늘부터의 예약으로 보낼 줄. 설정 줄을 준다
create or replace function public.kakao_start()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.kakao_who(true);
begin
  insert into public.kakao_settings (hospital_id) values (v_hospital) on conflict do nothing;
  -- 글은 승인된 시안(docs/mockups/kakao-alimtalk/index.html) 그대로
  insert into public.kakao_templates (hospital_id, id, name, body, builtin, sort) values
    (v_hospital, 'ok', '예약 확정 안내', E'안녕하세요 {환자명}님, {병원명}입니다.\n\n아래와 같이 예약되었습니다.\n\n▶ 예약 일시: {예약일시}\n▶ 진료 항목: {진료항목}\n\n변경이나 취소는 {병원전화}로 전화 주세요.', true, 0),
    (v_hospital, 'pre', '예약 전날 안내', E'안녕하세요 {환자명}님, {병원명}입니다.\n\n내일은 내원 예정일입니다.\n\n▶ 예약 일시: {예약일시}\n▶ 진료 항목: {진료항목}\n\n변경이나 취소는 {병원전화}로 전화 주세요.', true, 1),
    (v_hospital, 'day', '예약 당일 안내', E'안녕하세요 {환자명}님, {병원명}입니다.\n\n오늘은 내원 예정일입니다.\n\n▶ 예약 일시: {예약일시}\n▶ 진료 항목: {진료항목}\n\n조심히 오세요.', true, 2),
    (v_hospital, 'inj', '주사 예정일 안내', E'안녕하세요 {환자명}님, {병원명}입니다.\n\n주사 치료 예정일을 알려 드립니다.\n\n▶ 예정일: {예약일시}\n\n시간을 정하시려면 {병원전화}로 전화 주세요.', true, 3),
    (v_hospital, 'fu', '진료 예정일 안내', E'안녕하세요 {환자명}님, {병원명}입니다.\n\n진료 예정일을 알려 드립니다.\n\n▶ 예정일: {예약일시}\n\n시간을 정하시려면 {병원전화}로 전화 주세요.', true, 4)
  on conflict do nothing;
  if exists (select 1 from public.kakao_settings k where k.hospital_id = v_hospital and k.enabled) then
    perform public.kakao_replan_days(v_hospital, null);
  end if;
  return (select to_jsonb(k) from public.kakao_settings k where k.hospital_id = v_hospital);
end
$$;

-- 화면을 열 때와 5분마다(원장·데스크): 보내는 PC면 마지막 소식, 실패했거나 1시간 넘었으면 앞 14일 다시 맞추기, 시각이 된 줄 처리.
-- 설정 줄을 준다(안 연 의원이면 null)
create or replace function public.kakao_tick(p_pc text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.kakao_who(false);
  s public.kakao_settings;
begin
  if p_pc !~ '^[0-9a-f]{16}$' then
    raise exception 'kakao: bad pc' using errcode = '22023';
  end if;
  select * into s from public.kakao_settings k where k.hospital_id = v_hospital for update;
  if not found then
    return null;
  end if;
  if s.enabled then
    if p_pc = s.pc_tag then
      update public.kakao_settings k set seen_at = now() where k.hospital_id = v_hospital;
    end if;
    if s.plan_failed_at is not null or s.replanned_at is null or s.replanned_at < now() - interval '1 hour' then
      perform public.kakao_replan_days(v_hospital, (now() at time zone 'Asia/Seoul')::date + 14);
    end if;
    perform public.kakao_settle(v_hospital);
  end if;
  return (select to_jsonb(k) from public.kakao_settings k where k.hospital_id = v_hospital);
end
$$;

-- 보내지 않기 · 되돌리기(원장·데스크). 되돌리기는 보낼 시각 전만. 그 줄의 지금 상태를 준다(내 병원 줄이 아니면 null)
create or replace function public.kakao_skip(p_id uuid, p_skip boolean)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.kakao_who(false);
  m public.kakao_msgs;
begin
  if p_id is null or p_skip is null then
    raise exception 'kakao: bad skip' using errcode = '22023';
  end if;
  perform public.kakao_lock(v_hospital);
  select * into m from public.kakao_msgs x where x.id = p_id and x.hospital_id = v_hospital;
  if not found then
    return null;
  end if;
  if p_skip and m.state = 'wait' then
    update public.kakao_msgs x set state = 'skip', done_at = now() where x.id = p_id;
  elsif not p_skip and m.state = 'skip' and m.due_at > now() then
    update public.kakao_msgs x set state = 'wait', done_at = null where x.id = p_id;
    -- 그사이 예약이 바뀌었거나 취소됐을 수 있다
    perform public.kakao_replan(v_hospital, array[m.person], array[m.day]);
  end if;
  return (select x.state from public.kakao_msgs x where x.id = p_id);
end
$$;

-- 예약을 저장한 뒤(원장·데스크): 확정 안내 줄(지금 시각, 이미 있으면 그대로)과 전날·당일 '보내지 않기'. p_skip에 든 단계는 보내지 않고, 안 든 단계는 다시 대기
create or replace function public.kakao_after_save(p_appt uuid, p_confirm boolean, p_skip text[])
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.kakao_who(false);
  v_person text;
  v_day date;
begin
  if p_appt is null or p_confirm is null or p_skip is null or not (p_skip <@ array['pre', 'day']) then
    raise exception 'kakao: bad save' using errcode = '22023';
  end if;
  perform public.kakao_lock(v_hospital);
  select public.kakao_person(a.chart, a.name), a.day into v_person, v_day
    from public.calendar_appts a where a.id = p_appt and a.hospital_id = v_hospital;
  if not found then
    raise exception 'kakao: no appointment' using errcode = '22023';
  end if;
  if v_day >= (now() at time zone 'Asia/Seoul')::date then
    -- 트리거가 실패했어도 여기서 맞는다
    perform public.kakao_replan(v_hospital, array[v_person], array[v_day]);
    update public.kakao_msgs m set state = 'skip', done_at = now()
     where m.hospital_id = v_hospital and m.person = v_person and m.day = v_day
       and m.stage in ('pre', 'day') and m.stage = any (p_skip) and m.state = 'wait';
    update public.kakao_msgs m set state = 'wait', done_at = null
     where m.hospital_id = v_hospital and m.person = v_person and m.day = v_day
       and m.stage in ('pre', 'day') and m.stage <> all (p_skip) and m.state = 'skip' and m.due_at > now();
    if found then
      perform public.kakao_replan(v_hospital, array[v_person], array[v_day]);
    end if;
    if p_confirm then
      insert into public.kakao_msgs (hospital_id, person, chart, name, day, stage, start_min, kinds, template, appt_id, due_at)
      select v_hospital, p.person, p.chart, p.name, p.day, p.stage, p.start_min, p.kinds, p.template, p.appt_id, p.due_at
        from public.kakao_plan(v_hospital, array[v_person], array[v_day]) p
       where p.stage = 'ok' and p.template is not null
      on conflict on constraint kakao_msgs_one do nothing;
    end if;
  end if;
  perform public.kakao_settle(v_hospital);
end
$$;

-- 환자 탭에서 보낼 줄 만들기(원장·데스크): 차트번호·문구 id만 받는다. 그날 산 예약이 있는 분과 이미 만든 분(취소·보내지 않기는 빼고)은 만들지 않는다.
-- {made 만든 수, appt 예약이 있어 뺀 수, again 이미 있어 뺀 수(같은 번호 두 번 포함)}를 준다
create or replace function public.kakao_add_one(p_day date, p_when text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.kakao_who(false);
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  s public.kakao_settings;
  v_due timestamptz;
  v_total integer;
  v_appt integer;
  v_made integer;
begin
  s := public.kakao_lock(v_hospital);
  if p_day is null or p_day < v_today or p_day > v_today + 366 or p_when is null or p_when not in ('pre', 'day', 'now')
     or p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'kakao: bad request' using errcode = '22023';
  end if;
  v_total := jsonb_array_length(p_items);
  v_due := case p_when when 'pre' then ((p_day - 1) + s.pre_at) at time zone 'Asia/Seoul'
                       when 'day' then (p_day + s.day_at) at time zone 'Asia/Seoul'
                       else now() end;
  if v_total not between 1 and 200 or (p_when <> 'now' and v_due <= now())
     or exists (select 1 from jsonb_array_elements(p_items) as e (item) where jsonb_typeof(e.item) <> 'object') then
    raise exception 'kakao: bad request' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as e (item)
     where e.item - 'chart' - 'template' <> '{}'::jsonb
        or jsonb_typeof(e.item -> 'chart') is distinct from 'string' or (e.item ->> 'chart') !~ '^[0-9]{1,10}$'
        or not exists (select 1 from public.kakao_templates t where t.hospital_id = v_hospital and t.id = e.item ->> 'template')
  ) then
    raise exception 'kakao: bad item' using errcode = '22023';
  end if;

  with item as (
    select distinct on (public.kakao_person(e.item ->> 'chart', ''))
           public.kakao_person(e.item ->> 'chart', '') as person, e.item ->> 'chart' as chart, e.item ->> 'template' as template
      from jsonb_array_elements(p_items) with ordinality as e (item, n)
     order by public.kakao_person(e.item ->> 'chart', ''), e.n
  ), busy as (
    select distinct i.person from item i join public.kakao_alive(v_hospital, array[p_day]) v on v.person = i.person
  ), made as (
    insert into public.kakao_msgs as m (hospital_id, person, chart, day, stage, template, due_at)
    select v_hospital, i.person, i.chart, p_day, 'one', i.template, v_due
      from item i where i.person not in (select b.person from busy b)
     order by i.person
    on conflict on constraint kakao_msgs_one do update
       set state = 'wait', why = null, done_at = null, template = excluded.template, due_at = excluded.due_at
     where m.state in ('cancel', 'skip')
    returning 1
  )
  select (select count(*) from busy), (select count(*) from made) into v_appt, v_made;
  perform public.kakao_settle(v_hospital);
  return jsonb_build_object('made', v_made, 'appt', v_appt, 'again', v_total - v_made - v_appt);
end
$$;

-- 하루 한도로 멈춘 것을 확인하고 이어서 하기(원장·데스크): 오늘 멈췄을 때만, 오늘만 한도 없이. 설정 줄을 준다
create or replace function public.kakao_resume()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.kakao_who(false);
  v_today date := (now() at time zone 'Asia/Seoul')::date;
begin
  perform public.kakao_lock(v_hospital);
  update public.kakao_settings k set resumed_day = v_today, paused_day = null where k.hospital_id = v_hospital and k.paused_day = v_today;
  perform public.kakao_settle(v_hospital);
  return (select to_jsonb(k) from public.kakao_settings k where k.hospital_id = v_hospital);
end
$$;

-- 이 PC를 보내는 PC로(원장, 도우미에 열쇠를 넣은 뒤). 다른 PC에서 넣으면 그 PC로 옮겨진다. 설정 줄을 준다
create or replace function public.kakao_link(p_pc text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.kakao_who(true);
begin
  perform public.kakao_lock(v_hospital);
  if p_pc is null or p_pc !~ '^[0-9a-f]{16}$' then
    raise exception 'kakao: bad pc' using errcode = '22023';
  end if;
  update public.kakao_settings k set pc_tag = p_pc, seen_at = now() where k.hospital_id = v_hospital;
  return (select to_jsonb(k) from public.kakao_settings k where k.hospital_id = v_hospital);
end
$$;

-- 한 줄 차지하기(보내는 PC, 방식 'me'일 때만): 시각이 된 가장 이른 줄을 going으로 바꾸고 그 줄 + 문구 글(body)을 준다. 줄 것이 없거나 멈췄으면 null.
-- p_test(원장)면 시험 줄(이름·차트번호 없음, 전날 안내 문구)을 만들어 바로 차지한다. 하루 10건까지(차지한 수로 센다)
create or replace function public.kakao_claim(p_pc text, p_test boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.kakao_who(coalesce(p_test, false));
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  s public.kakao_settings;
  v_id uuid;
begin
  if p_pc is null or p_pc !~ '^[0-9a-f]{16}$' then
    raise exception 'kakao: bad pc' using errcode = '22023';
  end if;
  select * into s from public.kakao_settings k where k.hospital_id = v_hospital for update;
  if not found or not s.enabled or s.mode <> 'me' or s.pc_tag is distinct from p_pc then
    return null;
  end if;
  -- 늦은 줄·한도·10건을 먼저 처리하고 멈췄는지 다시 본다
  perform public.kakao_settle(v_hospital);
  if exists (select 1 from public.kakao_settings k where k.hospital_id = v_hospital and k.paused_day = v_today)
     or (select count(*) from public.kakao_msgs m
          where m.hospital_id = v_hospital and m.due_day >= v_today - 1 and m.mode = 'me'
            and m.claimed_at >= v_today::timestamp at time zone 'Asia/Seoul') >= 10 then
    return null;
  end if;
  if coalesce(p_test, false) then
    v_id := gen_random_uuid();
    insert into public.kakao_msgs (id, hospital_id, person, day, stage, template, due_at, state, mode, claimed_at)
    values (v_id, v_hospital, 't:' || left(replace(v_id::text, '-', ''), 12), v_today, 'test', 'pre', now(), 'going', 'me', now());
  else
    select m.id into v_id
      from public.kakao_msgs m
      join public.kakao_templates t on t.hospital_id = m.hospital_id and t.id = m.template
     where m.hospital_id = v_hospital and m.state = 'wait' and m.due_at <= now()
     order by m.due_at, m.person, m.stage
     limit 1
       for update of m skip locked;
    if not found then
      return null;
    end if;
    update public.kakao_msgs m set state = 'going', mode = 'me', claimed_at = now() where m.id = v_id;
  end if;
  return (select to_jsonb(m) - 'hospital_id' || jsonb_build_object('body', t.body)
            from public.kakao_msgs m
            join public.kakao_templates t on t.hospital_id = m.hospital_id and t.id = m.template
           where m.id = v_id);
end
$$;

-- 결과 적기(보내는 PC): 보내는 중·확인 못 함 줄만. 오류 번호가 있으면 fail, 도착했으면 arrived, 아니면 sent. 적었으면 참.
-- 보내는 중 끊김(E-KAKAO-NET)은 갔을 수도 있어 fail이 아니라 unsure(번호는 남긴다, 다시 보내지 않는다)
create or replace function public.kakao_report(p_id uuid, p_pc text, p_arrived boolean, p_type text, p_code text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.kakao_who(false);
  s public.kakao_settings;
begin
  s := public.kakao_lock(v_hospital);
  if p_id is null or p_pc is null or p_pc !~ '^[0-9a-f]{16}$' or p_arrived is null
     or p_type not in ('SMS', 'LMS') or p_code !~ '^E-[A-Z0-9-]{1,40}$' then
    raise exception 'kakao: bad report' using errcode = '22023';
  end if;
  if s.pc_tag is distinct from p_pc then
    return false;
  end if;
  update public.kakao_msgs m
     set state = case when p_code = 'E-KAKAO-NET' and not p_arrived and p_type is null then 'unsure'
                      when p_code is not null then 'fail' when p_arrived then 'arrived' else 'sent' end,
         msg_type = p_type, code = p_code, done_at = now()
   where m.id = p_id and m.hospital_id = v_hospital and m.state in ('going', 'unsure');
  return found;
end
$$;

-- ⑤ 권한·정책 ─────────────────────────────────────────────────────────────────

-- 함수는 기본으로 public이 부를 수 있고, Supabase는 anon·authenticated에도 준다. 다 거두고 화면이 부르는 아홉만 준다
revoke all on function public.kakao_person(text, text) from public, anon, authenticated;
revoke all on function public.kakao_who(boolean) from public, anon, authenticated;
revoke all on function public.kakao_lock(uuid) from public, anon, authenticated;
revoke all on function public.kakao_alive(uuid, date[]) from public, anon, authenticated;
revoke all on function public.kakao_plan(uuid, text[], date[]) from public, anon, authenticated;
revoke all on function public.kakao_replan(uuid, text[], date[]) from public, anon, authenticated;
revoke all on function public.kakao_rekey(uuid, uuid[], text[]) from public, anon, authenticated;
revoke all on function public.kakao_replan_days(uuid, date) from public, anon, authenticated;
revoke all on function public.kakao_settle(uuid) from public, anon, authenticated;
revoke all on function public.kakao_templates_cap() from public, anon, authenticated;
revoke all on function public.kakao_appts_sync() from public, anon, authenticated;
revoke all on function public.kakao_start() from public, anon, authenticated;
revoke all on function public.kakao_tick(text) from public, anon, authenticated;
revoke all on function public.kakao_skip(uuid, boolean) from public, anon, authenticated;
revoke all on function public.kakao_after_save(uuid, boolean, text[]) from public, anon, authenticated;
revoke all on function public.kakao_add_one(date, text, jsonb) from public, anon, authenticated;
revoke all on function public.kakao_resume() from public, anon, authenticated;
revoke all on function public.kakao_link(text) from public, anon, authenticated;
revoke all on function public.kakao_claim(text, boolean) from public, anon, authenticated;
revoke all on function public.kakao_report(uuid, text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.kakao_start() to authenticated;
grant execute on function public.kakao_tick(text) to authenticated;
grant execute on function public.kakao_skip(uuid, boolean) to authenticated;
grant execute on function public.kakao_after_save(uuid, boolean, text[]) to authenticated;
grant execute on function public.kakao_add_one(date, text, jsonb) to authenticated;
grant execute on function public.kakao_resume() to authenticated;
grant execute on function public.kakao_link(text) to authenticated;
grant execute on function public.kakao_claim(text, boolean) to authenticated;
grant execute on function public.kakao_report(uuid, text, boolean, text, text) to authenticated;

create or replace trigger kakao_templates_cap before insert on public.kakao_templates
  for each row execute function public.kakao_templates_cap();

alter table public.kakao_settings enable row level security;
alter table public.kakao_templates enable row level security;
alter table public.kakao_msgs enable row level security;

-- Supabase는 새 표에 anon·authenticated 모든 권한을 기본으로 준다. 먼저 다 거두고 필요한 것만 준다
revoke all on table public.kakao_settings from public, anon, authenticated;
revoke all on table public.kakao_templates from public, anon, authenticated;
revoke all on table public.kakao_msgs from public, anon, authenticated;
grant select on table public.kakao_settings to authenticated;
grant update (mode, pre_at, day_at, confirm_default, day_limit, kind_map) on table public.kakao_settings to authenticated;
-- 문구: 고치기 권한에 id가 없다(넣기와 고치기를 따로 부른다 — 겹치면 고치는 upsert는 안 된다). 지우기 없음
grant select on table public.kakao_templates to authenticated;
grant insert (id, name, body, solapi_id, sort), update (name, body, solapi_id, sort) on table public.kakao_templates to authenticated;
grant select on table public.kakao_msgs to authenticated;

-- (select …): 줄마다가 아니라 문장마다 한 번 계산한다(Supabase 권장). 승인 안 된 병원·데스크 아님은 null이라 아무 줄과도 같지 않다
drop policy if exists "내 병원 카톡 설정 읽기" on public.kakao_settings;
create policy "내 병원 카톡 설정 읽기" on public.kakao_settings
  for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "데스크 카톡 설정 읽기" on public.kakao_settings;
create policy "데스크 카톡 설정 읽기" on public.kakao_settings
  for select to authenticated
  using (hospital_id = (select public.my_desk_hospital_id()));
drop policy if exists "내 병원 카톡 설정 고치기" on public.kakao_settings;
create policy "내 병원 카톡 설정 고치기" on public.kakao_settings
  for update to authenticated
  using (hospital_id = (select public.my_hospital_id()))
  with check (hospital_id = (select public.my_hospital_id()));

drop policy if exists "내 병원 카톡 문구 읽기" on public.kakao_templates;
create policy "내 병원 카톡 문구 읽기" on public.kakao_templates
  for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "데스크 카톡 문구 읽기" on public.kakao_templates;
create policy "데스크 카톡 문구 읽기" on public.kakao_templates
  for select to authenticated
  using (hospital_id = (select public.my_desk_hospital_id()));
drop policy if exists "내 병원 카톡 문구 넣기" on public.kakao_templates;
create policy "내 병원 카톡 문구 넣기" on public.kakao_templates
  for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 카톡 문구 고치기" on public.kakao_templates;
create policy "내 병원 카톡 문구 고치기" on public.kakao_templates
  for update to authenticated
  using (hospital_id = (select public.my_hospital_id()))
  with check (hospital_id = (select public.my_hospital_id()));

drop policy if exists "내 병원 카톡 줄 읽기" on public.kakao_msgs;
create policy "내 병원 카톡 줄 읽기" on public.kakao_msgs
  for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "데스크 카톡 줄 읽기" on public.kakao_msgs;
create policy "데스크 카톡 줄 읽기" on public.kakao_msgs
  for select to authenticated
  using (hospital_id = (select public.my_desk_hospital_id()));

-- 관리자 다른 의원 보기: 보는 중이면 그 의원 줄만 남기고(원장·데스크 정책과 겹치지 않아 0줄) 쓰기를 모두 막는다(admin_view.sql 글 그대로).
-- '관리자 보는 의원 읽기'는 더하지 않는다(예약 줄 calendar_appts와 같은 '보기 ×')
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.kakao_settings;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.kakao_settings
  as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.kakao_templates;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.kakao_templates
  as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.kakao_msgs;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.kakao_msgs
  as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

-- ⑥ 예약 줄에 트리거 달기 ────────────────────────────────────────────────────────
-- 맨 끝에 둔다(다는 동안 예약 저장이 기다리는 시간이 가장 짧다). 전이 표를 쓰는 트리거는 일마다 하나씩이어야 해서 셋이다.
-- 이름이 calendar_로 시작하는 지금 트리거들 뒤(글자 차례)에 돈다
create or replace trigger kakao_appts_ins after insert on public.calendar_appts
  referencing new table as new_rows
  for each statement execute function public.kakao_appts_sync();
create or replace trigger kakao_appts_upd after update on public.calendar_appts
  referencing old table as old_rows new table as new_rows
  for each statement execute function public.kakao_appts_sync();
create or replace trigger kakao_appts_del after delete on public.calendar_appts
  referencing old table as old_rows
  for each statement execute function public.kakao_appts_sync();
