-- 대시보드 날 줄에 오늘 매출 합계를 더한다 (spec dash-money REQ-18701, design.md 1절)
--
-- 실행: 20261222130000_quiet_upload.sql(key_save_dash_days) 뒤에 한 번. 두 번 돌려도 같고 저장된 줄은 그대로다.
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다. 이 파일만 들어간 동안 옛 사이트는 지금 그대로 돈다(sales 없는 줄을 보낸다).
-- 안 건드리는 것: 다른 표 · 칸 · 정책 · 권한 · 저장된 줄. 두 함수는 이름 · 받는 것 · 돌려주는 것 · 권한이 그대로이고 넣는 줄에 두 칸만 더한다.
--
-- 무엇을 왜: 통계 매출(sales_days)은 어제까지다. 덜 끝난 오늘을 그 표에 섞으면 통계 · 컨설팅 · 의원 비교가 다 올라온 날로 센다.
-- 그래서 비트 PC가 오늘 줄과 함께 읽은 합계 세 숫자(총액 · 급여 · 비급여, 원)만 여기 둔다. 환자 · 처방 · 결제 방법은 없다.
--
-- 되돌리기: 사이트를 먼저 되돌린다. 두 칸은 남아도 해가 없다(다른 화면이 읽지 않는다).

alter table public.dash_days add column if not exists sales jsonb;
alter table public.dash_days add column if not exists sales_at timestamptz;

-- 세 칸만, 총액은 정수(환불이 많은 날은 음수일 수 있음), 급여 · 비급여는 정수 또는 null(나눔을 모르는 날)
alter table public.dash_days drop constraint if exists dash_days_sales_check;
alter table public.dash_days add constraint dash_days_sales_check check (sales is null or (
  case when jsonb_typeof(sales) = 'object' then
    sales ?& array['total', 'pay', 'non']
    and sales - array['total', 'pay', 'non'] = '{}'::jsonb
    and case when jsonb_typeof(sales -> 'total') = 'number' then (sales ->> 'total')::numeric % 1 = 0 and abs((sales ->> 'total')::numeric) <= 1000000000000 else false end
    and case jsonb_typeof(sales -> 'pay') when 'null' then true when 'number' then (sales ->> 'pay')::numeric % 1 = 0 and abs((sales ->> 'pay')::numeric) <= 1000000000000 else false end
    and case jsonb_typeof(sales -> 'non') when 'null' then true when 'number' then (sales ->> 'non')::numeric % 1 = 0 and abs((sales ->> 'non')::numeric) <= 1000000000000 else false end
  else false end
) is true);

-- save_dash_days (20261214110000_dash_days.sql)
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
    select 1 from jsonb_to_recordset(p_rows) as r(day date, sales jsonb)
     where r.day is null or r.day > v_today or r.day < v_today - 100
        or (r.sales is not null and r.day <> v_today) -- 매출은 오늘 줄에만 싣는다. 지난 날은 통계 매출(sales_days)이 맡는다
  ) then
    raise exception 'bad day' using errcode = '22023';
  end if;
  insert into public.dash_days as d (hospital_id, day, partial, payload, sales, sales_at)
    select v_hospital, r.day, r.partial, r.payload, r.sales, case when r.sales is not null then now() end
      from jsonb_to_recordset(p_rows) as r(day date, partial boolean, payload jsonb, sales jsonb)
  on conflict (hospital_id, day) do update set
    partial = excluded.partial, payload = excluded.payload, updated_at = now(),
    sales = coalesce(excluded.sales, d.sales), sales_at = coalesce(excluded.sales_at, d.sales_at) -- 매출을 못 읽은 때 · 옛 화면이 앞 값을 지우지 않게
    where d.partial or not excluded.partial; -- 끝난 줄을 끝나지 않은 줄로 바꾸지 않는다
  return true;
end;
$$;

-- key_save_dash_days (20261222130000_quiet_upload.sql). 병원을 정하는 앞줄 말고 위 본문과 글자까지 같다(quiet-upload AC-18202.3)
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
    select 1 from jsonb_to_recordset(p_rows) as r(day date, sales jsonb)
     where r.day is null or r.day > v_today or r.day < v_today - 100
        or (r.sales is not null and r.day <> v_today) -- 매출은 오늘 줄에만 싣는다. 지난 날은 통계 매출(sales_days)이 맡는다
  ) then
    raise exception 'bad day' using errcode = '22023';
  end if;
  insert into public.dash_days as d (hospital_id, day, partial, payload, sales, sales_at)
    select v_hospital, r.day, r.partial, r.payload, r.sales, case when r.sales is not null then now() end
      from jsonb_to_recordset(p_rows) as r(day date, partial boolean, payload jsonb, sales jsonb)
  on conflict (hospital_id, day) do update set
    partial = excluded.partial, payload = excluded.payload, updated_at = now(),
    sales = coalesce(excluded.sales, d.sales), sales_at = coalesce(excluded.sales_at, d.sales_at) -- 매출을 못 읽은 때 · 옛 화면이 앞 값을 지우지 않게
    where d.partial or not excluded.partial; -- 끝난 줄을 끝나지 않은 줄로 바꾸지 않는다
  return true;
end;
$$;

-- 권한은 지금과 같다(사용자가 허락한 key_save_dash_days의 로그인 없는 길 포함). 새로 여는 함수는 없다
revoke all on function public.save_dash_days(text, jsonb) from public, anon, authenticated;
grant execute on function public.save_dash_days(text, jsonb) to authenticated;
revoke all on function public.key_save_dash_days(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.key_save_dash_days(text, text, jsonb) to anon, authenticated;
