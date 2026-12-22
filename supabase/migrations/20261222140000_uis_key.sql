-- 의사랑 병원: 웹앱을 안 열어도 · 로그인이 풀려도 합계 올리기 — 열쇠 길 함수 둘 (specs/uis-helper REQ-18118, design.md 8-1절, ADR-100)
--
-- 무엇: 그 PC의 의사랑 도우미가 맡아 둔 '올리기만 되는 열쇠'(upload_keys, 종류 uis)로 로그인 없이 그 병원의 합계만 저장한다.
--   ① uis_key_hospital(열쇠): 열쇠 → 의사랑 병원(안쪽 함수, 바로 부를 수 없다)
--   ② uis_key_settings(열쇠): 불러오기와 올리기에 쓰는 설정(처방 묶음 · 수납 · 고른 처방 · 원장님 줄 · 머문 시간 코드 · 재고 처방 코드)과 병원 짝 값
--   ③ uis_key_save(열쇠, 묶음, 줄들): 묶음 다섯만 — days(날 숫자) · cover(덮은 기간) · revenue(매출 하루) · periods(처방 · 나이대) · snapshots(빠른 기간 저장본)
-- 돌려주는 것에 금액 · 인원 · 환자 · 통계 몸은 없다. 병원을 받는 인자가 없다. 표의 제약 · 트리거(다 된 줄 지키기 · 새 저장본 지키기)는 로그인 길과 같다.
-- 시간 한도 8초는 로그인한 사람과 같게 적은 것이다(로그인 없는 요청의 기본은 3초, PostgREST가 함수에 적힌 값을 쓴다)
-- 바꾸지 않는 것: 있는 표 · 함수 · 정책 · 권한은 건드리지 않는다. 다시 돌려도 같다.
-- 먼저 있어야 할 것: 20261222120000_uis_helper.sql(uis_clinic) · 20261222130000_quiet_upload.sql(upload_keys · upload_key_hospital).

-- ① 열쇠 → 의사랑 병원. 아니면 null
create or replace function public.uis_key_hospital(p_key text)
returns uuid language sql stable security definer set search_path = ''
as $$
  select h.id from public.hospitals h where h.id = public.upload_key_hospital(p_key, 'uis') and public.uis_clinic(h.id)
$$;
revoke all on function public.uis_key_hospital(text) from public, anon, authenticated;

-- ② 설정. pair = 도우미와 웹이 쓰는 병원 짝 값(SHA-256 'uis-pair|병원 번호', src/lib/bridge/uisDoor.ts uisPairOf와 같은 셈)
create or replace function public.uis_key_settings(p_key text)
returns jsonb language plpgsql security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.uis_key_hospital(p_key);
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  update public.upload_keys k set last_used_at = now()
   where k.hospital_id = v_hospital and k.kind = 'uis' and k.key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  return jsonb_build_object(
    'pair', encode(sha256(convert_to('uis-pair|' || v_hospital::text, 'UTF8')), 'hex'),
    'rx_groups', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'codes', g.codes, 'out_codes', g.out_codes, 'cond', g.cond, 'sort_order', g.sort_order) order by g.sort_order, g.id), '[]')
                    from public.stats_rx_groups g where g.hospital_id = v_hospital),
    'sunap', (select jsonb_build_object('block_group', s.block_group, 'pt_group', s.pt_group) from public.sunap_settings s where s.hospital_id = v_hospital),
    'picks', (select coalesce(jsonb_agg(jsonb_build_object('code', r.code, 'name', r.name) order by r.pick_order), '[]') from public.stats_rx_picks r where r.hospital_id = v_hospital),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'name', l.name, 'codes', l.codes) order by l.line_order), '[]') from public.stats_doctor_lines l where l.hospital_id = v_hospital),
    'stay', (select coalesce(jsonb_agg(jsonb_build_object('kind', c.kind, 'code', c.code) order by c.created_at, c.code), '[]') from public.stats_stay_codes c where c.hospital_id = v_hospital),
    'stock_codes', (select coalesce(jsonb_agg(i.bit_code order by i.bit_code), '[]') from public.inventory_items i where i.hospital_id = v_hospital and i.bit_code is not null)
  );
end;
$$;
revoke all on function public.uis_key_settings(text) from public, anon, authenticated;
grant execute on function public.uis_key_settings(text) to anon, authenticated;

-- ③ 저장. 한 번에 1~200줄. 한 줄이라도 틀리면 아무것도 안 바뀐다
create or replace function public.uis_key_save(p_key text, p_part text, p_rows jsonb)
returns void language plpgsql security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.uis_key_hospital(p_key);
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  -- jsonb_typeof(null)은 null이라 따로 본다
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'bad rows' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 200 then
    raise exception 'bad rows' using errcode = '22023';
  end if;

  if p_part = 'days' then
    insert into public.stats_days (hospital_id, day, partial, source, payload)
      select v_hospital, r.day, r.partial, 'uisarang', r.payload
        from jsonb_to_recordset(p_rows) as r(day date, partial boolean, payload jsonb)
    on conflict (hospital_id, day) do update set
      day = excluded.day, partial = excluded.partial, source = excluded.source, payload = excluded.payload;

  elsif p_part = 'cover' then
    if exists (select 1 from jsonb_to_recordset(p_rows) as r(from_day date, to_day date)
                where (r.from_day <= r.to_day and r.to_day - r.from_day + 1 <= 800) is not true) then
      raise exception 'bad range' using errcode = '22023';
    end if;
    insert into public.stats_coverage (hospital_id, from_day, to_day, source)
      select v_hospital, r.from_day, r.to_day, 'uisarang' from jsonb_to_recordset(p_rows) as r(from_day date, to_day date);

  elsif p_part = 'revenue' then
    -- save_revenue_range(처방 줄 없음)와 같은 일. 의사랑은 날 단위 처방 줄이 없다
    if exists (select 1 from jsonb_to_recordset(p_rows) as r(day date) where r.day is null) then
      raise exception 'bad days' using errcode = '22023';
    end if;
    insert into public.sales_days (hospital_id, day, visits, new_patients, return_visits, total, insurer, noncovered, copay, other_total,
                                   cash, card, transfer, receivable_in, unconfirmed, split_unconfirmed, day_codes, rough_total, day_qty)
      select v_hospital, r.day, r.visits, r.new_patients, r.return_visits, r.total, r.insurer, r.noncovered, r.copay, r.other_total,
             r.cash, r.card, r.transfer, r.receivable_in, r.unconfirmed, r.split_unconfirmed, false, r.rough_total, false
      from jsonb_to_recordset(p_rows) as r(day date, visits integer, new_patients integer, return_visits integer, total bigint,
        insurer bigint, noncovered bigint, copay bigint, other_total bigint, cash bigint, card bigint, transfer bigint,
        receivable_in bigint, unconfirmed boolean, split_unconfirmed boolean, rough_total bigint)
    on conflict (hospital_id, day) do update set
      visits = excluded.visits, new_patients = excluded.new_patients, return_visits = excluded.return_visits,
      total = excluded.total, insurer = excluded.insurer, noncovered = excluded.noncovered, copay = excluded.copay,
      other_total = excluded.other_total, cash = excluded.cash, card = excluded.card, transfer = excluded.transfer,
      receivable_in = excluded.receivable_in, unconfirmed = excluded.unconfirmed, split_unconfirmed = excluded.split_unconfirmed,
      day_codes = excluded.day_codes, rough_total = excluded.rough_total, day_qty = excluded.day_qty;
    delete from public.sales_day_codes d
     where d.hospital_id = v_hospital and d.day in (select r.day from jsonb_to_recordset(p_rows) as r(day date));

  elsif p_part = 'periods' then
    insert into public.uis_periods (hospital_id, kind, from_day, to_day, payload)
      select v_hospital, r.kind, r.from_day, r.to_day, r.payload
        from jsonb_to_recordset(p_rows) as r(kind text, from_day date, to_day date, payload jsonb)
    on conflict (hospital_id, kind, from_day, to_day) do update set payload = excluded.payload;

  elsif p_part = 'snapshots' then
    insert into public.stats_snapshots (hospital_id, period_key, part, as_of, span, sig, body)
      select v_hospital, r.period_key, r.part, r.as_of, r.span, r.sig, r.body
        from jsonb_to_recordset(p_rows) as r(period_key text, part text, as_of date, span jsonb, sig text, body jsonb)
    on conflict (hospital_id, period_key, part) do update set
      as_of = excluded.as_of, span = excluded.span, sig = excluded.sig, body = excluded.body;

  else
    raise exception 'bad part' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.uis_key_save(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.uis_key_save(text, text, jsonb) to anon, authenticated;
