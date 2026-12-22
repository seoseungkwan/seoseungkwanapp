-- 웹앱을 안 열어도 · 로그인이 풀려도 비트 숫자 올리기: 올리기 열쇠와 열쇠 길 함수 (specs/quiet-upload REQ-18201 · REQ-18202, ADR-100)
--
-- 무엇: PC 도우미가 맡아 둔 '숫자 올리기만 되는 열쇠'로, 로그인 없이 그 병원의 집계만 저장한다.
--   ① 표 upload_keys: 병원 · 종류(bit · uis) · 열쇠의 SHA-256만. 원문은 어디에도 두지 않는다. 바로 읽기 · 쓰기 없음(함수로만)
--   ② upload_key_hospital(열쇠, 종류): 열쇠 → 병원. 바로 부를 수 없고 다른 정의자 함수가 첫 줄에서 쓴다. 의사랑 올리기도 이것을 쓴다
--   ③ issue_upload_key · upload_key_alive · revoke_upload_keys: 로그인한 승인된 원장 · 데스크만(관리자 · 보는 중 거절)
--      claim_upload_key: 로그인 없이 첫 열쇠(REQ-18207). 그 비트 안에만 있는 지난 날 숫자가 저장된 매출 날 줄과 맞을 때만. 답은 참거짓뿐이고
--      표 upload_key_claims에 비트 표시마다 하루 물은 수만 적는다
--   ④ key_*: 데스크 올리기 함수(desk_*) 열다섯과 save_dash_days의 본문 그대로 + 병원만 열쇠에서. 병원을 받는 인자가 없다
--      시간 한도 8초는 로그인한 사람과 같게 적은 것이다(로그인 없는 요청의 기본은 3초, PostgREST가 함수에 적힌 값을 쓴다)
--      본문이 어긋나면 supabase/quietUpload.rls.test.ts(AC-18202.3)가 떨어진다 — desk_*를 고치면 key_*도 함께 고친다
-- 읽을 수 있는 것: 날짜 · 달 · 묶음 열쇠 · 서명 · 참거짓과 설정(key_upload_settings). 금액 · 인원 · 환자 · 통계 몸은 없다.
-- 바꾸지 않는 것: 있는 표 · 함수 · 정책 · 권한은 하나도 건드리지 않는다. 자료를 지우지 않는다. 다시 돌려도 같다.
-- 먼저 있어야 할 것: 20261221140000_inv_bit_out.sql까지.

-- ① 표
create table if not exists public.upload_keys (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  kind text not null check (kind in ('bit', 'uis')),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  cut_by_hand boolean not null default false
);
create index if not exists upload_keys_hospital on public.upload_keys (hospital_id, kind) where revoked_at is null;
alter table public.upload_keys enable row level security;
revoke all on table public.upload_keys from public, anon, authenticated;

-- ② 열쇠 → 병원. 승인된 · 숨기지 않은 병원의 끊기지 않은 그 종류 열쇠만. 아니면 null
create or replace function public.upload_key_hospital(p_key text, p_kind text)
returns uuid language sql stable security definer set search_path = ''
as $$
  select h.id
    from public.upload_keys k
    join public.hospitals h on h.id = k.hospital_id and h.status = 'approved'
   where k.key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex')
     and k.kind = p_kind
     and k.revoked_at is null
     and not exists (select 1 from public.hidden_hospitals x where x.hospital_id = h.id)
$$;

-- 열쇠를 다룰 수 있는 병원: 승인된 내 병원(원장) → 데스크 병원. 관리자 계정 · 보는 중 · 숨긴 병원은 null
create or replace function public.upload_key_my_hospital()
returns uuid language sql stable security definer set search_path = ''
as $$
  select h.id
    from public.hospitals h
   where h.id = coalesce(public.my_hospital_id(), public.my_desk_hospital_id())
     and h.status = 'approved'
     and public.admin_view_hospital_id() is null
     and not exists (select 1 from public.admins a where a.user_id = (select auth.uid()))
     and not exists (select 1 from public.hidden_hospitals x where x.hospital_id = h.id)
$$;

-- ③ 발급: 해시만 받는다. 비트는 그 병원에 묶인 비트 표시와 같을 때만(아직 묶이지 않았으면 된다). 20개를 넘으면 오래 안 쓴 것부터 끊는다
create or replace function public.issue_upload_key(p_kind text, p_key_hash text, p_bit_mark text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.upload_key_my_hospital();
  v_id uuid;
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if (p_kind in ('bit', 'uis') and p_key_hash ~ '^[0-9a-f]{64}$') is not true then
    raise exception 'bad upload key' using errcode = '22023';
  end if;
  if p_kind = 'bit' and exists (
    select 1 from public.auto_upload_status s
     where s.hospital_id = v_hospital and s.bit_mark is not null and s.bit_mark is distinct from p_bit_mark
  ) then
    return false;
  end if;
  -- 같은 병원의 발급은 한 줄로 세운다(한도를 함께 넘지 않게)
  perform 1 from public.hospitals h where h.id = v_hospital for update;
  insert into public.upload_keys (hospital_id, kind, key_hash, created_by)
  values (v_hospital, p_kind, p_key_hash, (select auth.uid()))
  returning id into v_id;
  update public.upload_keys k set revoked_at = now()
   where k.id in (
     select o.id from public.upload_keys o
      where o.hospital_id = v_hospital and o.kind = p_kind and o.revoked_at is null and o.id <> v_id
      order by coalesce(o.last_used_at, o.created_at) desc, o.id
      offset 19
   );
  return true;
end;
$$;

create or replace function public.upload_key_alive(p_kind text, p_key_hash text)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.upload_key_my_hospital();
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  return exists (
    select 1 from public.upload_keys k
     where k.hospital_id = v_hospital and k.kind = p_kind and k.key_hash = p_key_hash and k.revoked_at is null
  );
end;
$$;

-- 내 병원 그 종류 열쇠를 모두 끊고 끊은 수를 준다(부르는 화면은 아직 없다). 사람이 끊은 병원은 claim_upload_key로 다시 받지 못한다
create or replace function public.revoke_upload_keys(p_kind text)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.upload_key_my_hospital();
  v_count integer;
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  update public.upload_keys k set revoked_at = now(), cut_by_hand = true
   where k.hospital_id = v_hospital and k.kind = p_kind and k.revoked_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 로그인 없이 첫 열쇠. 요양기관번호는 공개된 번호라 표시(그 SHA-256)만으로는 주지 않는다: 하루 내원 수(5명 이상인 날만)가 같고 매출 합계나 신환 수가
-- 같은 날이 8일 이상이고 견준 날의 70% 이상일 때만. 사람이 비트 열쇠를 끊은 적이 있으면 주지 않는다(열쇠를 들었던 쪽은 숫자를 알거나 고쳤을 수 있다). 까닭 · 숫자 · 병원은 답하지 않는다. 같은 표시로 하루 20번까지(던지면 센 것이 되돌려지므로 거짓을 준다)
create table if not exists public.upload_key_claims (
  bit_mark text primary key check (bit_mark ~ '^[0-9a-f]{64}$'),
  day date not null,
  tries integer not null check (tries >= 1)
);
alter table public.upload_key_claims enable row level security;
revoke all on table public.upload_key_claims from public, anon, authenticated;

create or replace function public.claim_upload_key(p_bit_mark text, p_key_hash text, p_days jsonb)
returns boolean language plpgsql security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_tries integer;
  v_hospital uuid;
  v_id uuid;
begin
  if (p_bit_mark ~ '^[0-9a-f]{64}$' and p_key_hash ~ '^[0-9a-f]{64}$' and jsonb_typeof(p_days) = 'array') is not true
     or jsonb_array_length(p_days) not between 1 and 31 then
    raise exception 'bad upload key claim' using errcode = '22023';
  end if;
  -- 날은 견줄 수 있는 옛날(어제부터 400일 전까지)의 진짜 날짜이고 겹치지 않는다. 숫자는 0 이상 정수나 null
  if exists (
    select 1 from jsonb_array_elements(p_days) as d(v)
     where jsonb_typeof(d.v) <> 'object'
        or not exists (select 1 from generate_series(1, 400) as g(n) where to_char(v_today - g.n, 'YYYY-MM-DD') = d.v ->> 'day')
        or exists (
          select 1 from unnest(array['visits', 'new_patients', 'total']) as c(name)
           where jsonb_typeof(d.v -> c.name) is distinct from 'null'
             and (jsonb_typeof(d.v -> c.name) = 'number' and d.v ->> c.name ~ '^[0-9]{1,15}$') is not true
        )
  ) or (select count(distinct d.v ->> 'day') from jsonb_array_elements(p_days) as d(v)) <> jsonb_array_length(p_days) then
    raise exception 'bad upload key claim' using errcode = '22023';
  end if;

  -- 모르는 표시는 세지도 적지도 않는다(아무 표시나 보내 표를 불리지 못하게)
  if not exists (select 1 from public.auto_upload_status s where s.bit_mark = p_bit_mark) then
    return false;
  end if;
  insert into public.upload_key_claims as c (bit_mark, day, tries) values (p_bit_mark, v_today, 1)
  on conflict (bit_mark) do update
     set tries = case when c.day = v_today then least(c.tries + 1, 1000) else 1 end, day = v_today
  returning c.tries into v_tries;
  if v_tries > 20 then
    return false;
  end if;

  select h.id into v_hospital
    from public.auto_upload_status s
    join public.hospitals h on h.id = s.hospital_id and h.status = 'approved'
   cross join lateral (
     select count(*) as seen,
            count(*) filter (where r.visits = x.visits and (r.total = x.total or r.new_patients = x.new_patients)) as same
       from jsonb_array_elements(p_days) as d(v)
      cross join lateral (select (d.v ->> 'day')::date as day, (d.v ->> 'visits')::bigint as visits, (d.v ->> 'new_patients')::bigint as new_patients, (d.v ->> 'total')::bigint as total) x
       join public.sales_days r on r.hospital_id = s.hospital_id and r.day = x.day
      where greatest(r.visits, x.visits) >= 5
   ) m
   where s.bit_mark = p_bit_mark
     and not exists (select 1 from public.hidden_hospitals z where z.hospital_id = h.id)
     and not exists (select 1 from public.upload_keys u where u.hospital_id = h.id and u.kind = 'bit' and u.cut_by_hand)
     and m.same >= 8 and m.same * 10 >= m.seen * 7
   order by s.last_ok_at desc nulls last, h.id
   limit 1;
  if v_hospital is null then
    return false;
  end if;

  -- 발급(issue_upload_key)과 같은 줄 세우기 · 한도
  perform 1 from public.hospitals h where h.id = v_hospital for update;
  insert into public.upload_keys (hospital_id, kind, key_hash) values (v_hospital, 'bit', p_key_hash)
  on conflict (key_hash) do nothing
  returning id into v_id;
  if v_id is null then
    return exists (select 1 from public.upload_keys k where k.key_hash = p_key_hash and k.hospital_id = v_hospital and k.kind = 'bit' and k.revoked_at is null);
  end if;
  update public.upload_keys k set revoked_at = now()
   where k.id in (
     select o.id from public.upload_keys o
      where o.hospital_id = v_hospital and o.kind = 'bit' and o.revoked_at is null and o.id <> v_id
      order by coalesce(o.last_used_at, o.created_at) desc, o.id
      offset 19
   );
  return true;
end;
$$;

-- ④ 열쇠 길. 계획(desk_upload_plan과 같은 두 칸)과 설정
create or replace function public.key_upload_plan(p_key text)
returns table (months smallint, through_day date) language plpgsql stable security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  return query
    select coalesce(p.months, 2::smallint), s.through_day
      from public.hospitals h
      left join public.auto_upload_plans p on p.hospital_id = h.id
      left join public.auto_upload_status s on s.hospital_id = h.id
     where h.id = v_hospital;
end;
$$;

-- 올리기에 꼭 필요한 설정만(만든 줄 이름에는 원장님 이름이 들 수 있다). 마지막 셋은 참거짓뿐: 예약 탭을 쓰나(최근 60일이나 앞날의 줄), 오늘 줄이 60분 안에 저장됐나, 8분 안에 저장됐나
create or replace function public.key_upload_settings(p_key text)
returns jsonb language plpgsql stable security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'rx_groups', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'codes', g.codes, 'out_codes', g.out_codes, 'cond', g.cond, 'sort_order', g.sort_order) order by g.sort_order, g.id), '[]')
                    from public.stats_rx_groups g where g.hospital_id = v_hospital),
    'sunap', (select jsonb_build_object('block_group', s.block_group, 'pt_group', s.pt_group) from public.sunap_settings s where s.hospital_id = v_hospital),
    'inj_group', (select p.inj_group from public.auto_upload_plans p where p.hospital_id = v_hospital),
    'picks', (select coalesce(jsonb_agg(jsonb_build_object('code', r.code, 'name', r.name) order by r.pick_order), '[]') from public.stats_rx_picks r where r.hospital_id = v_hospital),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'name', l.name, 'codes', l.codes) order by l.line_order), '[]') from public.stats_doctor_lines l where l.hospital_id = v_hospital),
    'stay', (select coalesce(jsonb_agg(jsonb_build_object('kind', c.kind, 'code', c.code) order by c.created_at, c.code), '[]') from public.stats_stay_codes c where c.hospital_id = v_hospital),
    'has_appts', exists (select 1 from public.calendar_appts a where a.hospital_id = v_hospital and a.day >= (now() at time zone 'Asia/Seoul')::date - 60),
    'today_fresh', exists (select 1 from public.dash_days d where d.hospital_id = v_hospital and d.day = (now() at time zone 'Asia/Seoul')::date and d.updated_at > now() - interval '60 minutes'),
    'today_new', exists (select 1 from public.dash_days d where d.hospital_id = v_hospital and d.day = (now() at time zone 'Asia/Seoul')::date and d.updated_at > now() - interval '8 minutes')
  );
end;
$$;

-- desk_claim_upload (20261124020000_desk_upload.sql)
create or replace function public.key_claim_upload(p_key text, p_tab uuid, p_bit_mark text)
returns boolean language plpgsql security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
  v_mark text;
  v_ok boolean;
begin
  update public.upload_keys k set last_used_at = now() where k.key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  if v_hospital is null or p_tab is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if p_bit_mark is not null and p_bit_mark !~ '^[0-9a-f]{64}$' then
    raise exception 'bad bit mark' using errcode = '22023';
  end if;
  select s.bit_mark into v_mark from public.auto_upload_status s where s.hospital_id = v_hospital;
  -- 묶인 표시가 있는데 표시 없이(null) 부르면 잡지 않는다(아무것도 적지 않음, AC-8021.4)
  if v_mark is not null and p_bit_mark is null then
    return false;
  end if;
  -- 묶인 표시와 다르면 잡지 않고 오류 번호만 적는다(표시·잡음은 그대로)
  if v_mark is not null and v_mark <> p_bit_mark then
    update public.auto_upload_status
       set error_code = 'E-AUTO-OTHER-BIT', error_at = now(), updated_at = now()
     where hospital_id = v_hospital;
    return false;
  end if;
  -- 한 줄 upsert: 잡음이 없거나 끝났거나 내 탭이면 잡는다(같은 줄을 두 곳이 함께 잡지 못한다). 처음 표시를 묶는다.
  -- 표시 검사도 이 줄에 한 번 더 건다(위 읽기와 이 사이에 다른 곳이 표시를 묶어도 null·다른 표시로는 잡지 못한다)
  insert into public.auto_upload_status as s (hospital_id, lease_by, lease_until, bit_mark)
  values (v_hospital, p_tab, now() + interval '7 minutes', p_bit_mark)
  on conflict (hospital_id) do update
     set lease_by = excluded.lease_by,
         lease_until = excluded.lease_until,
         bit_mark = coalesce(s.bit_mark, excluded.bit_mark),
         updated_at = now()
   where (s.lease_until is null or s.lease_until < now() or s.lease_by = p_tab)
     and (s.bit_mark is null or s.bit_mark = excluded.bit_mark)
  returning true into v_ok;
  return coalesce(v_ok, false);
end;
$$;

-- desk_report_upload (20261124020000_desk_upload.sql)
create or replace function public.key_report_upload(p_key text, p_tab uuid, p_through date, p_filled_from date, p_error text, p_done boolean)
returns void language plpgsql security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
  v_done boolean := coalesce(p_done, false);
begin
  if v_hospital is null or p_tab is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if p_through > (now() at time zone 'Asia/Seoul')::date - 1
     or (p_filled_from is not null
         and (extract(day from p_filled_from) <> 1 or p_through is null or p_filled_from > p_through))
     or (p_error is not null and p_error !~ '^E-[A-Z0-9-]{1,40}$') then
    raise exception 'bad upload report' using errcode = '22023';
  end if;
  update public.auto_upload_status
     set through_day = p_through,
         filled_from = p_filled_from,
         last_ok_at = case when p_error is null then now() else last_ok_at end,
         error_code = p_error,
         error_at = case when p_error is null then null else now() end,
         lease_by = case when v_done then null else lease_by end,
         lease_until = case when v_done then null else now() + interval '7 minutes' end,
         updated_at = now()
   where hospital_id = v_hospital
     and lease_by = p_tab;
end;
$$;

-- desk_sales_marks (20261124020000_desk_upload.sql)
create or replace function public.key_sales_marks(p_key text, p_from date, p_to date)
returns table (day date, day_codes boolean, unconfirmed boolean, has_rough boolean)
language plpgsql stable security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from + 1 > 3700 then
    raise exception 'bad range' using errcode = '22023';
  end if;
  return query
    select s.day, s.day_codes, s.unconfirmed, s.rough_total is not null
      from public.sales_days s
     where s.hospital_id = v_hospital and s.day between p_from and p_to
     order by s.day;
end;
$$;

-- desk_sales_qty_marks (20261221140000_inv_bit_out.sql)
create or replace function public.key_sales_qty_marks(p_key text, p_from date, p_to date)
returns table (day date, day_qty boolean)
language plpgsql stable security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from + 1 > 3700 then
    raise exception 'bad range' using errcode = '22023';
  end if;
  return query
    select s.day, s.day_qty
      from public.sales_days s
     where s.hospital_id = v_hospital and s.day between p_from and p_to
     order by s.day;
end;
$$;

-- desk_stats_day_marks (20261204020000_rx_month_once_desk.sql)
create or replace function public.key_stats_day_marks(p_key text, p_from date, p_to date)
returns table (day date, partial boolean, has_sunap boolean, month_once_to text, pick_key text)
language plpgsql stable security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from + 1 > 3700 then
    raise exception 'bad range' using errcode = '22023';
  end if;
  return query
    select d.day, d.partial, d.payload ? 'sunap', d.payload ->> 'monthOnceTo', d.payload -> 'pickOnce' ->> 'key'
      from public.stats_days d
     where d.hospital_id = v_hospital and d.day between p_from and p_to
     order by d.day;
end;
$$;

-- desk_stats_month_marks (20261124020000_desk_upload.sql)
create or replace function public.key_stats_month_marks(p_key text, p_from date, p_to date)
returns table (month date, partial boolean, dropoff_as_of date)
language plpgsql stable security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from + 1 > 3700 then
    raise exception 'bad range' using errcode = '22023';
  end if;
  return query
    select (m.month || '-01')::date, m.partial, (m.payload -> 'dropoff' ->> 'asOf')::date
      from public.stats_months m
     where m.hospital_id = v_hospital and m.month between to_char(p_from, 'YYYY-MM') and to_char(p_to, 'YYYY-MM')
     order by m.month;
end;
$$;

-- desk_stats_coverage (20261124020000_desk_upload.sql)
create or replace function public.key_stats_coverage(p_key text, p_from date, p_to date)
returns table (from_day date, to_day date)
language plpgsql stable security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from + 1 > 3700 then
    raise exception 'bad range' using errcode = '22023';
  end if;
  return query
    select c.from_day, c.to_day
      from public.stats_coverage c
     where c.hospital_id = v_hospital and c.from_day <= p_to and c.to_day >= p_from
     order by c.from_day, c.to_day;
end;
$$;

-- desk_inj_week_marks (20261204100000_stats_inj_weeks_grp.sql)
create or replace function public.key_inj_week_marks(p_key text, p_from date, p_to date)
returns table (month text, grp text, loaded_to date)
language plpgsql stable security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from + 1 > 3700 then
    raise exception 'bad range' using errcode = '22023';
  end if;
  return query
    select w.month, w.grp, w.loaded_to
      from public.stats_inj_weeks w
     where w.hospital_id = v_hospital and w.month between to_char(p_from, 'YYYY-MM') and to_char(p_to, 'YYYY-MM')
     order by w.month, w.grp;
end;
$$;

-- desk_snapshot_marks (20261204000000_stats_snapshots.sql)
create or replace function public.key_snapshot_marks(p_key text)
returns table (period_key text, part text, as_of date, sig text, span jsonb, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  return query
    select s.period_key, s.part, s.as_of, s.sig, s.span, s.updated_at
      from public.stats_snapshots s
     where s.hospital_id = v_hospital
     order by s.period_key, s.part;
end;
$$;

-- desk_save_revenue_range (20261221140000_inv_bit_out.sql)
create or replace function public.key_save_revenue_range(p_key text, p_from date, p_to date, p_days jsonb, p_day_codes jsonb)
returns void language plpgsql security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from + 1 > 31 then raise exception 'bad range'; end if;
  -- jsonb_typeof(null)은 null이라 따로 본다
  if p_days is null or jsonb_typeof(p_days) <> 'array' or jsonb_array_length(p_days) <> p_to - p_from + 1 then
    raise exception 'bad days';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_days) as r(day date) where r.day is null or r.day < p_from or r.day > p_to) then
    raise exception 'bad days';
  end if;
  if p_day_codes is not null then
    if jsonb_typeof(p_day_codes) <> 'array' or jsonb_array_length(p_day_codes) > 9300 then raise exception 'bad day codes'; end if;
    if exists (select 1 from jsonb_to_recordset(p_day_codes) as c(day date) where c.day is null or c.day < p_from or c.day > p_to) then
      raise exception 'bad day codes';
    end if;
  end if;

  -- day_qty: 원장 저장과 같은 규칙
  insert into public.sales_days (hospital_id, day, visits, new_patients, return_visits, total, insurer, noncovered, copay, other_total,
                                 cash, card, transfer, receivable_in, unconfirmed, split_unconfirmed, day_codes, rough_total, day_qty)
    select v_hospital, r.day, r.visits, r.new_patients, r.return_visits, r.total, r.insurer, r.noncovered, r.copay, r.other_total,
           r.cash, r.card, r.transfer, r.receivable_in, r.unconfirmed, r.split_unconfirmed, p_day_codes is not null, r.rough_total,
           (p_day_codes is not null and not exists (select 1 from jsonb_array_elements(p_day_codes) e where not (e ? 'qty')))
    from jsonb_to_recordset(p_days) as r(day date, visits integer, new_patients integer, return_visits integer, total bigint,
      insurer bigint, noncovered bigint, copay bigint, other_total bigint, cash bigint, card bigint, transfer bigint,
      receivable_in bigint, unconfirmed boolean, split_unconfirmed boolean, rough_total bigint)
  on conflict (hospital_id, day) do update set
    visits = excluded.visits, new_patients = excluded.new_patients, return_visits = excluded.return_visits,
    total = excluded.total, insurer = excluded.insurer, noncovered = excluded.noncovered, copay = excluded.copay,
    other_total = excluded.other_total, cash = excluded.cash, card = excluded.card, transfer = excluded.transfer,
    receivable_in = excluded.receivable_in, unconfirmed = excluded.unconfirmed, split_unconfirmed = excluded.split_unconfirmed,
    day_codes = excluded.day_codes, rough_total = excluded.rough_total, day_qty = excluded.day_qty;

  -- 옛 도우미(코드 줄 null)여도 지운다: day_codes 거짓과 '날 단위 줄 없음'이 늘 같게
  delete from public.sales_day_codes d where d.hospital_id = v_hospital and d.day between p_from and p_to;

  if p_day_codes is not null then
    insert into public.sales_day_codes (hospital_id, day, code, count, amount, qty)
      select v_hospital, c.day, c.code, c.count, c.amount, c.qty
      from jsonb_to_recordset(p_day_codes) as c(day date, code text, count integer, amount bigint, qty numeric);
  end if;
end;
$$;

-- desk_upsert_stats_months (20261124020000_desk_upload.sql)
create or replace function public.key_upsert_stats_months(p_key text, p_rows jsonb)
returns void language plpgsql security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'bad rows' using errcode = '22023';
  end if;
  insert into public.stats_months (hospital_id, month, partial, source, payload, sections)
    select v_hospital, r.month, r.partial, 'bit', r.payload, r.sections
      from jsonb_to_recordset(p_rows) as r(month text, partial boolean, payload jsonb, sections jsonb)
  on conflict (hospital_id, month) do update set
    month = excluded.month, partial = excluded.partial, source = excluded.source, payload = excluded.payload,
    sections = excluded.sections;
end;
$$;

-- desk_upsert_stats_days (20261124020000_desk_upload.sql)
create or replace function public.key_upsert_stats_days(p_key text, p_rows jsonb)
returns void language plpgsql security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'bad rows' using errcode = '22023';
  end if;
  insert into public.stats_days (hospital_id, day, partial, source, payload)
    select v_hospital, r.day, r.partial, 'bit', r.payload
      from jsonb_to_recordset(p_rows) as r(day date, partial boolean, payload jsonb)
  on conflict (hospital_id, day) do update set
    day = excluded.day, partial = excluded.partial, source = excluded.source, payload = excluded.payload;
end;
$$;

-- desk_add_stats_coverage (20261124020000_desk_upload.sql)
create or replace function public.key_add_stats_coverage(p_key text, p_from date, p_to date)
returns void language plpgsql security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from + 1 > 800 then
    raise exception 'bad range' using errcode = '22023';
  end if;
  insert into public.stats_coverage (hospital_id, from_day, to_day, source) values (v_hospital, p_from, p_to, 'bit');
end;
$$;

-- desk_upsert_inj_weeks (20261204100000_stats_inj_weeks_grp.sql)
create or replace function public.key_upsert_inj_weeks(p_key text, p_rows jsonb)
returns void language plpgsql security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'bad rows' using errcode = '22023';
  end if;
  insert into public.stats_inj_weeks (hospital_id, month, grp, loaded_to, page)
    select v_hospital, r.month, r.grp, r.loaded_to, r.page
      from jsonb_to_recordset(p_rows) as r(month text, grp text, loaded_to date, page jsonb)
  on conflict (hospital_id, month, grp) do update set
    loaded_to = excluded.loaded_to, page = excluded.page;
end;
$$;

-- desk_upsert_snapshots (20261204000000_stats_snapshots.sql)
create or replace function public.key_upsert_snapshots(p_key text, p_rows jsonb)
returns void language plpgsql security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'bad rows' using errcode = '22023';
  end if;
  insert into public.stats_snapshots (hospital_id, period_key, part, as_of, span, sig, body)
    select v_hospital, r.period_key, r.part, r.as_of, r.span, r.sig, r.body
      from jsonb_to_recordset(p_rows) as r(period_key text, part text, as_of date, span jsonb, sig text, body jsonb)
  on conflict (hospital_id, period_key, part) do update set
    period_key = excluded.period_key, part = excluded.part, as_of = excluded.as_of,
    span = excluded.span, sig = excluded.sig, body = excluded.body;
end;
$$;

-- save_dash_days (20261214110000_dash_days.sql)
create or replace function public.key_save_dash_days(p_key text, p_bit_mark text, p_rows jsonb)
returns boolean language plpgsql security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
  v_today date := (now() at time zone 'Asia/Seoul')::date;
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  -- 다른 병원 PC에서 로그인했을 때 숫자가 섞이지 않게, 저절로 올리기가 이 병원에 묶은 비트 표시와 견준다(묶기 · 자리 잡기 · 오류 적기는 하지 않는다)
  if not exists (select 1 from public.auto_upload_status s where s.hospital_id = v_hospital and s.bit_mark is not distinct from p_bit_mark) then
    return false;
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 100 then
    raise exception 'bad rows' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_rows) as r(day date)
     where r.day is null or r.day > v_today or r.day < v_today - 100
  ) then
    raise exception 'bad day' using errcode = '22023';
  end if;
  insert into public.dash_days as d (hospital_id, day, partial, payload)
    select v_hospital, r.day, r.partial, r.payload
      from jsonb_to_recordset(p_rows) as r(day date, partial boolean, payload jsonb)
  on conflict (hospital_id, day) do update set
    partial = excluded.partial, payload = excluded.payload, updated_at = now()
    where d.partial or not excluded.partial; -- 끝난 줄을 끝나지 않은 줄로 바꾸지 않는다
  return true;
end;
$$;

-- 권한: 다 거두고, 열쇠 길은 anon에도(병원은 열쇠에서만 정해진다), 발급 셋은 authenticated에만. 안쪽 둘은 아무에게도 주지 않는다
revoke all on function public.upload_key_hospital(text, text) from public, anon, authenticated;
revoke all on function public.upload_key_my_hospital() from public, anon, authenticated;
revoke all on function public.issue_upload_key(text, text, text) from public, anon, authenticated;
revoke all on function public.upload_key_alive(text, text) from public, anon, authenticated;
revoke all on function public.revoke_upload_keys(text) from public, anon, authenticated;
revoke all on function public.claim_upload_key(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.claim_upload_key(text, text, jsonb) to anon, authenticated;
grant execute on function public.issue_upload_key(text, text, text) to authenticated;
grant execute on function public.upload_key_alive(text, text) to authenticated;
grant execute on function public.revoke_upload_keys(text) to authenticated;
revoke all on function public.key_upload_plan(text) from public, anon, authenticated;
revoke all on function public.key_upload_settings(text) from public, anon, authenticated;
revoke all on function public.key_claim_upload(text, uuid, text) from public, anon, authenticated;
revoke all on function public.key_report_upload(text, uuid, date, date, text, boolean) from public, anon, authenticated;
revoke all on function public.key_sales_marks(text, date, date) from public, anon, authenticated;
revoke all on function public.key_sales_qty_marks(text, date, date) from public, anon, authenticated;
revoke all on function public.key_stats_day_marks(text, date, date) from public, anon, authenticated;
revoke all on function public.key_stats_month_marks(text, date, date) from public, anon, authenticated;
revoke all on function public.key_stats_coverage(text, date, date) from public, anon, authenticated;
revoke all on function public.key_inj_week_marks(text, date, date) from public, anon, authenticated;
revoke all on function public.key_snapshot_marks(text) from public, anon, authenticated;
revoke all on function public.key_save_revenue_range(text, date, date, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.key_upsert_stats_months(text, jsonb) from public, anon, authenticated;
revoke all on function public.key_upsert_stats_days(text, jsonb) from public, anon, authenticated;
revoke all on function public.key_add_stats_coverage(text, date, date) from public, anon, authenticated;
revoke all on function public.key_upsert_inj_weeks(text, jsonb) from public, anon, authenticated;
revoke all on function public.key_upsert_snapshots(text, jsonb) from public, anon, authenticated;
revoke all on function public.key_save_dash_days(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.key_upload_plan(text) to anon, authenticated;
grant execute on function public.key_upload_settings(text) to anon, authenticated;
grant execute on function public.key_claim_upload(text, uuid, text) to anon, authenticated;
grant execute on function public.key_report_upload(text, uuid, date, date, text, boolean) to anon, authenticated;
grant execute on function public.key_sales_marks(text, date, date) to anon, authenticated;
grant execute on function public.key_sales_qty_marks(text, date, date) to anon, authenticated;
grant execute on function public.key_stats_day_marks(text, date, date) to anon, authenticated;
grant execute on function public.key_stats_month_marks(text, date, date) to anon, authenticated;
grant execute on function public.key_stats_coverage(text, date, date) to anon, authenticated;
grant execute on function public.key_inj_week_marks(text, date, date) to anon, authenticated;
grant execute on function public.key_snapshot_marks(text) to anon, authenticated;
grant execute on function public.key_save_revenue_range(text, date, date, jsonb, jsonb) to anon, authenticated;
grant execute on function public.key_upsert_stats_months(text, jsonb) to anon, authenticated;
grant execute on function public.key_upsert_stats_days(text, jsonb) to anon, authenticated;
grant execute on function public.key_add_stats_coverage(text, date, date) to anon, authenticated;
grant execute on function public.key_upsert_inj_weeks(text, jsonb) to anon, authenticated;
grant execute on function public.key_upsert_snapshots(text, jsonb) to anon, authenticated;
grant execute on function public.key_save_dash_days(text, text, jsonb) to anon, authenticated;
