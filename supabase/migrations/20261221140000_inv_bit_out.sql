-- 재고에 비트 처방으로 나간 양: sales_day_codes.qty(그날 그 코드 총투여량) · sales_days.day_qty(그날 총투여량까지 저장했는지) 칸과 그 제약 · 칸 권한,
-- 두 저장 함수가 그 칸도 저장, 데스크 저장 표시 함수 desk_sales_qty_marks, 재고 읽기 함수 inventory_bit_use · inventory_bit_days
-- (specs/inv-bit-out REQ-17702 · REQ-17703, design.md 4절)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(앱·CLI는 실행하지 않는다).
-- 차례: 먼저 20261114000000_sales_day_codes.sql · 20261115000000_sales_day_rough.sql · 20261121100000_inventory.sql ·
-- 20261124000000_admin_view.sql · 20261124020000_desk_upload.sql이 들어가 있어야 한다(표 · 칸 · read_hospital_id() · my_desk_hospital_id()).
-- 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다. 안 붙이고 올리면 저장 함수가 qty를 모르는 채로 버려 총투여량이 남지 않고,
-- 통계 · 재고의 day_qty 읽기가 실패한다(매출 숫자 저장은 그대로).
-- 두 번 붙여 넣어도 그대로다: 칸은 없을 때만 더하고, 제약은 있으면 지우고 다시 걸고, 함수는 바꿔 쓴다. 이미 있던 줄 · 값은 그대로다
-- (이미 있던 코드 줄은 qty가 비고, 이미 있던 날 줄은 day_qty가 거짓 → 도우미 0.28.0이 붙으면 한 번 다시 읽어 채운다).
--
-- 무엇을 왜: 도우미 0.28.0이 날마다 처방 코드별 총투여량(비트 처방의 1회 투여량 × 횟수 × 일수 합)을 준다. 재고 탭이 이어진 물품마다
-- 비트 처방으로 나간 양을 세려고 날 단위 코드 줄에 함께 둔다. 칸은 숫자 하나 · 참거짓 하나뿐이고 환자 칸(이름 · 차트번호 · 주민번호)은 없다.
-- 두 저장 함수는 20261115000000_sales_day_rough.sql(save_revenue_range) · 20261124020000_desk_upload.sql(desk_save_revenue_range)의
-- 지금 글을 그대로 옮기고 ① 코드 줄 넣기에 qty ② 날 줄 넣기 · 고치기에 day_qty(모든 코드 줄에 qty 열쇠가 있으면 참)만 더했다.
--
-- 권한: 로그인 안 한 사용자(anon)와 PUBLIC은 새 함수 다섯을 부르지 못한다. 승인된 병원 사용자(authenticated)는 지금처럼 자기 병원 줄만
-- 넣고(qty 칸 넣기 · day_qty 칸 넣기 · 고치기를 더함) 읽는다. 표 권한 · RLS 정책은 바꾸지 않는다.
-- desk_sales_qty_marks는 desk_sales_marks와 같은 문지기(데스크 병원만 · 보는 중 막음 · 3,700일 한도)의 정의자 함수로 날짜와 참거짓만 준다.
-- inventory_bit_use · inventory_bit_days는 부른 사람 권한(security invoker)이라 RLS가 그대로 지키고, 읽을 병원은 read_hospital_id()
-- (원장은 내 병원, 관리자가 보는 중이면 보는 의원 — 읽기만). 400일 넘는 기간 · 빈 기간 · 거꾸로인 기간은 22023.
-- 모든 함수는 search_path를 비우고 이름은 모두 public.으로 쓴다

-- ① 칸: 총투여량(소수 됨, 모르면 null)과 그날 총투여량까지 저장했는지
alter table public.sales_day_codes add column if not exists qty numeric;
alter table public.sales_day_codes drop constraint if exists sales_day_codes_qty_check;
alter table public.sales_day_codes add constraint sales_day_codes_qty_check check (qty is null or (qty >= 0 and qty <= 1000000000));
alter table public.sales_days add column if not exists day_qty boolean not null default false;

-- ② 칸 권한: 새 칸만 더한다(다른 권한은 그대로). 코드 줄은 고치기가 없다(다시 저장할 때 지우고 넣는다)
grant insert (qty) on table public.sales_day_codes to authenticated;
grant insert (day_qty), update (day_qty) on table public.sales_days to authenticated;

-- ③ 원장 저장: 20261115000000_sales_day_rough.sql 글 그대로 + day_qty · qty
create or replace function public.save_revenue_range(p_from date, p_to date, p_days jsonb, p_day_codes jsonb)
  returns void language plpgsql security invoker set search_path = ''
as $$
begin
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

  -- day_qty: 코드 줄을 줬고 그 모든 줄에 qty 열쇠가 있으면 참(빈 목록 = 처방 없는 기간도 참, 옛 도우미 null이나 칸 넷 줄이 섞이면 거짓)
  insert into public.sales_days (day, visits, new_patients, return_visits, total, insurer, noncovered, copay, other_total,
                                 cash, card, transfer, receivable_in, unconfirmed, split_unconfirmed, day_codes, rough_total, day_qty)
    select r.day, r.visits, r.new_patients, r.return_visits, r.total, r.insurer, r.noncovered, r.copay, r.other_total,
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
  delete from public.sales_day_codes d where d.hospital_id = (select public.my_hospital_id()) and d.day between p_from and p_to;

  if p_day_codes is not null then
    -- qty 열쇠가 없는 줄(칸 넷)은 null. 음수 · 10억 넘음은 sales_day_codes_qty_check가 막는다(23514, 아무것도 안 바뀜)
    insert into public.sales_day_codes (day, code, count, amount, qty)
      select c.day, c.code, c.count, c.amount, c.qty
      from jsonb_to_recordset(p_day_codes) as c(day date, code text, count integer, amount bigint, qty numeric);
  end if;
end $$;
revoke all on function public.save_revenue_range(date, date, jsonb, jsonb) from public, anon;
grant execute on function public.save_revenue_range(date, date, jsonb, jsonb) to authenticated;

-- ④ 데스크 저장: 20261124020000_desk_upload.sql 글 그대로 + day_qty · qty
create or replace function public.desk_save_revenue_range(p_from date, p_to date, p_days jsonb, p_day_codes jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_desk_hospital_id();
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'desk upload not allowed' using errcode = '42501';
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
revoke all on function public.desk_save_revenue_range(date, date, jsonb, jsonb) from public, anon;
grant execute on function public.desk_save_revenue_range(date, date, jsonb, jsonb) to authenticated;

-- ⑤ 데스크 저장 표시: desk_sales_marks와 같은 문지기 · 기간 한도. 날마다 날짜와 day_qty만, 날 차례
create or replace function public.desk_sales_qty_marks(p_from date, p_to date)
returns table (day date, day_qty boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_desk_hospital_id();
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'desk upload not allowed' using errcode = '42501';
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
revoke all on function public.desk_sales_qty_marks(date, date) from public, anon;
grant execute on function public.desk_sales_qty_marks(date, date) to authenticated;

-- ⑥ 재고 읽기: 읽을 병원의 이어진 물품 코드(대소문자 · 앞뒤 빈칸 상관없이, 숨긴 물품 포함)의 날마다 총투여량. 총투여량을 모르는 줄은 뺀다
create or replace function public.inventory_bit_use(p_from date, p_to date)
returns table (day date, code text, qty numeric)
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from + 1 > 400 then
    raise exception 'bad range' using errcode = '22023';
  end if;
  return query
    select d.day, d.code, d.qty
      from public.sales_day_codes d
     where d.hospital_id = (select public.read_hospital_id())
       and d.day between p_from and p_to
       and d.qty is not null
       and exists (select 1 from public.inventory_items i
                    where i.hospital_id = d.hospital_id and i.bit_code is not null
                      and upper(btrim(i.bit_code)) = upper(btrim(d.code)))
     order by d.day, d.code;
end;
$$;
revoke all on function public.inventory_bit_use(date, date) from public, anon;
grant execute on function public.inventory_bit_use(date, date) to authenticated;

-- ⑦ 재고 읽기: 읽을 병원에서 총투여량까지 올라온 날(day_qty 참), 날 차례
create or replace function public.inventory_bit_days(p_from date, p_to date)
returns table (day date)
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from + 1 > 400 then
    raise exception 'bad range' using errcode = '22023';
  end if;
  return query
    select s.day
      from public.sales_days s
     where s.hospital_id = (select public.read_hospital_id())
       and s.day between p_from and p_to
       and s.day_qty
     order by s.day;
end;
$$;
revoke all on function public.inventory_bit_days(date, date) from public, anon;
grant execute on function public.inventory_bit_days(date, date) to authenticated;
