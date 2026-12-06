-- 일정 탭 서버 표: 일정 한 줄 = 한 번짜리 일정 또는 반복 묶음 하나(schedule_events), 부른 사람 권한 함수 schedule_change('이 일정만'·
-- '앞으로 모두'를 한 번에), 트리거 함수 schedule_events_cap(한 의원 5,000줄) (spec schedule REQ-10101, design.md 2절, ADR-069)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(앱·CLI는 실행하지 않는다).
-- 먼저 20261028000000_auth.sql(hospitals·my_hospital_id())·20261030000000_precheck_settings.sql(touch_updated_at())·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다(지금 모든 migration 뒤에 붙인다).
-- my_hospital_id()·admin_view_hospital_id()·touch_updated_at()은 여기서 다시 만들지 않는다(글자·권한 그대로).
-- 두 번 붙여 넣어도 그대로다(표·색인은 없을 때만 만들고, 함수·트리거는 바꿔 쓰고, 권한은 거두고 다시 주고, 정책은 지우고 다시 만든다.
-- 이미 있던 줄은 그대로).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다(표가 없으면 일정 탭이 '일정을 불러오지 못했어요'를 보인다).
-- 이 파일만 먼저 붙인 동안에도 옛 사이트는 그대로 돈다(옛 사이트는 새 표를 읽지 않는다).
--
-- 무엇을 왜(ADR-069): 원장 계정(= 의원 하나)의 팀장 업무 일정을 적는다. 환자 칸은 없고, 제목·메모가 전화·주민번호·메일 모양이면
-- 앱이 보내지 않는다. 반복은 줄 하나(repeat 매주·매달 + 끝 repeat_until(null = 끝없음) + 뺀 날 skip_days)로 담고 화면이 기간마다 펼친다.
-- 매달 29~31일은 그날이 없는 달에 그달 마지막 날이다(시작 날 + n달, PostgreSQL이 달 끝으로 맞춘다 — 화면 펼치기와 같은 규칙).
-- '이 일정만' = 그날을 뺀 날에 더하고(고치기면 한 번짜리 새 줄도), '앞으로 모두' = 첫 회차면 줄 전체를 고치거나 지우고, 아니면 끝을
-- 그 전날로 당기고(고치기면 그날부터 새 묶음) — schedule_change 한 번(한 문장)이라 반쯤 저장되지 않는다.
-- 한 의원 일정 줄은 5,000개까지(반복 묶음 하나 = 한 줄), 반복 하나의 뺀 날은 500개까지다(54000).
--
-- 권한: 로그인 안 한 사용자(anon)는 아무것도 못 한다. 표는 RLS를 켜고 public·anon·authenticated 권한을 다 거둔 뒤 authenticated에
-- 읽기·지우기와 칸 단위 넣기·고치기만 준다. id·hospital_id·created_at·updated_at은 칸 권한이 없어 DB가 정하고, repeat_until·skip_days는
-- 고치기 권한만 있다(새 줄은 늘 끝없음·뺀 날 없음, schedule_change가 부른 사람 권한으로 쓴다). 정책은 승인된 원장의 내 병원
-- (my_hospital_id()) 하나와 관리자 다른 의원 보기를 막는 restrictive 하나뿐이다(보는 중이면 0줄·쓰기 거부, 예약 줄과 같은 '보기 ×').
-- 데스크·승인 대기·거절·병원 없는 사용자는 my_hospital_id()가 null이라 아무 줄도 못 보고 못 넣는다(데스크 정책 없음).
-- schedule_change는 authenticated만 실행하고, schedule_events_cap은 트리거만 부른다(누구에게도 실행 권한 없음)

create table if not exists public.schedule_events (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 50 and title = btrim(title) and title !~ '[[:cntrl:]]'),
  start_day date not null,
  end_day date not null,
  all_day boolean not null default true,
  start_min smallint, -- 0시부터 분(하루 종일이면 null)
  end_min smallint,
  repeat text not null default 'none' check (repeat in ('none', 'week', 'month')),
  repeat_until date, -- 반복 끝(null = 끝없음)
  skip_days date[] not null default '{}', -- 뺀 회차 시작 날
  color text not null default 'peacock' check (color in ('peacock', 'sage', 'banana', 'tomato', 'grape', 'graphite')),
  memo text not null default '' check (char_length(memo) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 여러 날은 31일까지
  constraint schedule_events_days check (end_day >= start_day and end_day - start_day <= 30),
  -- 하루 종일이면 시각 없음, 시간 일정은 하루 안 5분 단위 00:00~24:00 · 끝 > 시작(시각이 비면 null이 아니라 거짓이 되게 먼저 본다)
  constraint schedule_events_time check (
    (all_day and start_min is null and end_min is null)
    or (not all_day and start_min is not null and end_min is not null and start_day = end_day
        and start_min between 0 and 1435 and end_min between 5 and 1440
        and start_min % 5 = 0 and end_min % 5 = 0 and end_min > start_min)
  ),
  constraint schedule_events_until check (repeat_until is null or (repeat <> 'none' and repeat_until >= start_day)),
  constraint schedule_events_skips check (
    cardinality(skip_days) <= 500 and array_position(skip_days, null) is null and (repeat <> 'none' or cardinality(skip_days) = 0)
  )
);
-- 화면이 기간으로 읽는다(start_day ≤ 기간 끝)
create index if not exists schedule_events_hospital_start on public.schedule_events (hospital_id, start_day);

-- 한 의원 5,000줄: 부른 사람 권한이라 RLS 안의 자기 의원 줄만 센다(보는 중이면 0이라 지나가고 RLS가 42501).
-- 병원이 없으면(데스크·대기·거절·병원 없음) 세지 않는다(RLS·not null이 막는다)
create or replace function public.schedule_events_cap() returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.hospital_id is not null
     and (select count(*) from public.schedule_events s where s.hospital_id = new.hospital_id) >= 5000 then
    raise exception 'schedule_events: too many events' using errcode = '54000';
  end if;
  return new;
end
$$;

-- 반복 묶음 하나의 한 회차(p_day)를 '이 일정만'(one) 또는 '앞으로 모두'(future)로 고치거나(p_event = 새 값 칸 아홉) 지운다(p_event null).
-- 부른 사람 권한이라 RLS·칸 권한이 그대로 걸리고, 한 번 부르기가 한 문장이라 오류면 앞에서 한 빼기·끊기도 모두 되돌려진다.
-- 돌려줌: 새 줄을 넣었으면 새 줄 id, 아니면 그 줄 id. 오류 글에 입력값을 담지 않는다
create or replace function public.schedule_change(p_id uuid, p_day date, p_scope text, p_event jsonb default null)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  r public.schedule_events;
  v_months integer;
  v_new uuid;
  e_title text;
  e_start date;
  e_end date;
  e_all boolean;
  e_start_min smallint;
  e_end_min smallint;
  e_repeat text;
  e_color text;
  e_memo text;
begin
  -- (1) 인자
  if p_scope is null or p_scope not in ('one', 'future') or p_day is null
     or (p_event is not null and jsonb_typeof(p_event) <> 'object') then
    raise exception 'schedule_change: bad argument' using errcode = '22023';
  end if;

  -- (2) 그 줄(남의 의원 줄·보는 중이면 RLS로 안 보여 없음)
  select * into r from public.schedule_events s where s.id = p_id for update;
  if not found then
    raise exception 'schedule_change: no event' using errcode = 'P0002';
  end if;

  -- (3) 반복 묶음의 회차인가: 시작 날 이후 · 끝 이하 · 뺀 날 아님 · 매주 7일마다 / 매달 시작 날 + n달(달 끝으로 맞춤)
  if r.repeat = 'none' or p_day < r.start_day or (r.repeat_until is not null and p_day > r.repeat_until)
     or p_day = any (r.skip_days) then
    raise exception 'schedule_change: not an occurrence' using errcode = '22023';
  end if;
  if r.repeat = 'week' and (p_day - r.start_day) % 7 <> 0 then
    raise exception 'schedule_change: not an occurrence' using errcode = '22023';
  end if;
  if r.repeat = 'month' then
    v_months := (extract(year from p_day)::integer * 12 + extract(month from p_day)::integer)
              - (extract(year from r.start_day)::integer * 12 + extract(month from r.start_day)::integer);
    if (r.start_day + make_interval(months => v_months))::date <> p_day then
      raise exception 'schedule_change: not an occurrence' using errcode = '22023';
    end if;
  end if;

  -- (4) 새 값 칸(형이 틀리면 그 형 오류, 표 제약에 어긋나면 넣거나 고칠 때 그 제약 오류). memo만 없으면 빈 글
  if p_event is not null then
    e_title := p_event ->> 'title';
    e_start := (p_event ->> 'start_day')::date;
    e_end := (p_event ->> 'end_day')::date;
    e_all := (p_event ->> 'all_day')::boolean;
    e_start_min := (p_event ->> 'start_min')::smallint;
    e_end_min := (p_event ->> 'end_min')::smallint;
    e_repeat := p_event ->> 'repeat';
    e_color := p_event ->> 'color';
    e_memo := coalesce(p_event ->> 'memo', '');
  end if;

  -- (5) 이 일정만: 그날을 뺀 날에 더하고(날짜 차례), 새 값이면 한 번짜리 새 줄
  if p_scope = 'one' then
    if cardinality(r.skip_days) >= 500 then
      raise exception 'schedule_change: too many skipped days' using errcode = '54000';
    end if;
    update public.schedule_events s
       set skip_days = array(select d from unnest(r.skip_days || p_day) as d order by d)
     where s.id = r.id;
    if p_event is null then
      return r.id;
    end if;
    insert into public.schedule_events (title, start_day, end_day, all_day, start_min, end_min, repeat, color, memo)
    values (e_title, e_start, e_end, e_all, e_start_min, e_end_min, 'none', e_color, e_memo)
    returning id into v_new;
    return v_new;
  end if;

  -- (6) 앞으로 모두 · 첫 회차: 줄 전체를 지우거나 고친다. 뺀 날은 시작 날·반복이 그대로일 때만, 끝은 반복이 있고 새 시작 날 이후일 때만 남는다
  if p_day = r.start_day then
    if p_event is null then
      delete from public.schedule_events s where s.id = r.id;
      return r.id;
    end if;
    update public.schedule_events s
       set title = e_title, start_day = e_start, end_day = e_end, all_day = e_all, start_min = e_start_min, end_min = e_end_min,
           repeat = e_repeat, color = e_color, memo = e_memo,
           skip_days = case when e_start = r.start_day and e_repeat = r.repeat then r.skip_days else '{}'::date[] end,
           repeat_until = case when e_repeat <> 'none' and r.repeat_until >= e_start then r.repeat_until end
     where s.id = r.id;
    return r.id;
  end if;

  -- (7) 앞으로 모두 · 뒤 회차: 앞 묶음을 그 전날까지 끊고(그날 이후 뺀 날은 지움), 새 값이면 그날부터 새 묶음(끝없음·뺀 날 없음)
  update public.schedule_events s
     set repeat_until = p_day - 1,
         skip_days = array(select d from unnest(r.skip_days) as d where d < p_day order by d)
   where s.id = r.id;
  if p_event is null then
    return r.id;
  end if;
  insert into public.schedule_events (title, start_day, end_day, all_day, start_min, end_min, repeat, color, memo)
  values (e_title, e_start, e_end, e_all, e_start_min, e_end_min, e_repeat, e_color, e_memo)
  returning id into v_new;
  return v_new;
end
$$;

-- schedule_events_cap은 트리거만 부른다(누구도 바로 부르지 못하게). schedule_change는 로그인한 사용자만
revoke all on function public.schedule_events_cap() from public, anon, authenticated;
revoke all on function public.schedule_change(uuid, date, text, jsonb) from public, anon, authenticated;
grant execute on function public.schedule_change(uuid, date, text, jsonb) to authenticated;

-- 고칠 때마다 updated_at = 지금(지금 있는 공용 함수 touch_updated_at()을 부른다 — 함수는 바꾸지 않는다) · 넣을 때 5,000줄 한도
create or replace trigger schedule_events_touch before update on public.schedule_events
  for each row execute function public.touch_updated_at();
create or replace trigger schedule_events_cap before insert on public.schedule_events
  for each row execute function public.schedule_events_cap();

alter table public.schedule_events enable row level security;

-- Supabase는 새 표에 anon·authenticated 모든 권한을 기본으로 준다. 먼저 다 거두고 필요한 것만 준다
revoke all on table public.schedule_events from public, anon, authenticated;
grant select, delete on table public.schedule_events to authenticated;
grant insert (title, start_day, end_day, all_day, start_min, end_min, repeat, color, memo) on table public.schedule_events to authenticated;
grant update (title, start_day, end_day, all_day, start_min, end_min, repeat, repeat_until, skip_days, color, memo)
  on table public.schedule_events to authenticated;

-- (select …): 줄마다가 아니라 문장마다 한 번 계산한다(Supabase 권장). 데스크·승인 안 된 병원·병원 없음은 null이라 아무 줄과도 같지 않다
drop policy if exists "내 병원 일정" on public.schedule_events;
create policy "내 병원 일정" on public.schedule_events
  for all to authenticated
  using (hospital_id = (select public.my_hospital_id()))
  with check (hospital_id = (select public.my_hospital_id()));

-- 관리자 다른 의원 보기: 보는 중이면 그 의원 줄만 남기고(내 병원 정책과 겹치지 않아 0줄) 쓰기를 모두 막는다(admin_view.sql 글 그대로).
-- '관리자 보는 의원 읽기'는 더하지 않는다(예약 줄 calendar_appts·수납 함께 보기와 같은 '보기 ×')
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.schedule_events;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.schedule_events
  as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);
