-- 대시보드 날 줄: 비트 PC 대시보드가 비트에서 읽은 날 숫자를 두는 표와 저장 함수 (spec dash-save REQ-13701, design.md 1절)
--
-- 실행: 20261124010000_admin_sync.sql(올림 상태 표 auto_upload_status) 뒤에 한 번. 두 번 돌려도 저장된 줄이 그대로다.
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 대시보드가 날 줄을 저장하지 못할 뿐, 화면은 지금 그대로다).
-- 안 건드리는 것: 지금 있는 표 · 칸 · 권한 · 정책 · 저장된 줄 · 함수.
--
-- 무엇을 왜: 저절로 올리기는 어제까지만, 그것도 웹앱이 몇 분 열려 있어야 올린다. 그래서 다른 의원 대시보드에는 보이는 오늘 숫자가 관리자 화면에는
-- 없었다. 대시보드가 읽은 날 줄을 여기 두면 대시보드(보는 중 포함)가 함께 읽는다. 통계 날 줄 표(stats_days)에 섞지 않는다 — 통계 · 컨설팅 ·
-- 의원 비교는 그 표에 줄이 있으면 매출 · 수납 합계까지 다 올라온 날로 셈하기 때문이다.
-- 환자 이름 · 차트번호는 없다. 통계 날 줄과 같은 집계 숫자(몸통 검사도 같은 식)뿐이다.
--
-- 되돌리기: 사이트를 먼저 되돌린다. 표와 함수는 남아도 해가 없다(다른 화면이 읽지 않는다).

create table if not exists public.dash_days (
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  day date not null,
  partial boolean not null,
  payload jsonb not null check ((
    jsonb_typeof(payload) = 'object'
    and payload -> 'schemaVersion' = '2'::jsonb
    and payload -> 'day' = to_jsonb(day::text)
    and payload -> 'partial' = to_jsonb(partial)
    and octet_length(payload::text) <= 65536
  ) is true),
  updated_at timestamptz not null default now(),
  primary key (hospital_id, day)
);

alter table public.dash_days enable row level security;
revoke all on table public.dash_days from public, anon, authenticated;
grant select on table public.dash_days to authenticated;

-- 원장은 내 병원, 다른 의원을 보는 중인 관리자는 그 의원 줄만(stats_days 읽기와 같다). 쓰기 정책은 없다
drop policy if exists "대시보드 날 줄 읽기" on public.dash_days;
create policy "대시보드 날 줄 읽기" on public.dash_days
  for select to authenticated
  using (hospital_id = (select public.read_hospital_id()));

-- 저장은 이 함수로만. 참 = 저장함, 거짓 = 이 병원 비트가 아님(또는 원장이 아님 · 보는 중 · 저절로 올리기가 아직 비트를 묶지 않음)이라 아무것도 안 함
create or replace function public.save_dash_days(p_bit_mark text, p_rows jsonb)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
  v_today date := (now() at time zone 'Asia/Seoul')::date;
begin
  -- my_hospital_id()는 승인된 원장에게만 병원을 준다(데스크 · 승인 전 · 거절은 null)
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    return false;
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

revoke all on function public.save_dash_days(text, jsonb) from public, anon, authenticated;
grant execute on function public.save_dash_days(text, jsonb) to authenticated;
