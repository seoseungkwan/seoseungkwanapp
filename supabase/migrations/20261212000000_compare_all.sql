-- 의원 비교에 통계 전부: 관리자 읽기 함수 둘 admin_snapshot_rows(저장본 조각) · admin_compare_rows(날 숫자와 작은 표 열둘)와
-- 그 안에서만 쓰는 자르기 도우미 compare_board_cut
-- (spec compare-all REQ-12501~12504, design.md §4. 관리자 비교 읽기의 처음 결정은 ADR-046·ADR-047)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(앱은 실행하지 않는다).
-- 먼저 20261028000000_auth.sql(hospitals·admins)·20261103000000_rx_picks.sql(stats_rx_picks)·20261117010000_calendar.sql(calendar_appts)·
-- 20261121000000_staff.sql(staff_*)·20261121100000_inventory.sql(inventory_items)·20261124000000_admin_view.sql(admin_rows)·
-- 20261126000000_google_link.sql(calendar_appts.g_moved)·20261204000000_stats_snapshots.sql(stats_snapshots)·
-- 20261206000000_stats_board.sql(board 칸·stats_ad_costs·stats_doctor_goals·stats_group_goals)이 들어가 있어야 한다(그 앞 모든 migration도).
-- 표·칸·정책·트리거·색인과 다른 함수(my_hospital_id()·admin_rows·admin_uis_rows·admin_calendar_rows 등)는 만들지도 바꾸지도 않는다.
-- 두 번 붙여 넣어도 그대로다(함수 셋을 같은 글로 바꿔 쓰고, 권한은 거두고 다시 준다. 저장된 줄은 하나도 건드리지 않는다).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다(없으면 의원 비교의 새 표 자리만 '준비 중'이 되고 다른 화면은
-- 그대로다. 이 파일만 먼저 붙인 동안에도 옛 사이트는 새 함수를 부르지 않아 그대로 돈다).
--
-- 무엇을 왜(compare-all): 관리자가 여러 의원의 통계 카드를 나란히 보려면 의원마다 저장본(stats_snapshots)이 필요한데, 저장본 한 줄은
-- 1MB까지라 의원 수만큼 통째로 옮기면 느리고, 비교에 쓰지 않는 원장님별·치료별·시행자별 나눔까지 나간다. 그래서 탭 하나씩, 안 쓰는
-- 나눔 칸을 비워 조각으로 준다. 비운 칸도 이름은 남겨 앱의 저장본 검사(lib/payload — 칸 이름·종류를 꼭 맞게 봄)를 그대로 지난다.
--   · admin_snapshot_rows(의원들, 기간 열쇠, 조각 이름 하나): 열쇠 q7d·q30d·q90d·q12m·ytd·m01~m12는 bit·rx·board:탭 일곱·board:names(원장님
--     이름 잇기), all은 wide, months(m01~m12 board 줄)는 board:retention·rx·people·ops의 달 조각. split·report는 어떤 이름으로도 주지 않는다.
--   · admin_compare_rows(종류, 의원들, 첫날, 끝날): 날 숫자 둘(800일까지 가벼운 줄·400일까지 묶음 든 줄), 처방 코드 합, 예약 건수,
--     고른 처방·광고비·목표·재고 단가·근무표. 줄 차례가 줄 하나를 꼭 집어 1,000줄씩 나눠 읽어도 겹치거나 빠지지 않는다.
-- 환자 이름·차트번호·전화·메모, 직원 이름·직군·휴가 종류, 예약 시행자 이름은 함수 밖으로 나가지 않는다(답 칸에 없다). 직원은 줄을 잇는
-- 번호만, 예약은 건수만 준다. 저장본의 시행자 나눔(people.staff)은 언제나 빈 목록이다.
--
-- 권한: 두 읽기 함수는 정의자 함수(security definer, search_path 빔)이고 기본 권한을 public·anon·authenticated 모두에서 거둔 뒤
-- authenticated에만 실행을 준다(PUBLIC·anon 못 부름). 관리자(admins 줄)가 아니면 42501(인자 검사보다 먼저). 의원 0곳 또는 30곳 넘음·
-- 날짜 null·뒤바뀜·한도 넘음·정해 두지 않은 열쇠나 조각 이름이면 22023. 승인된 의원 줄만 준다. 보기 상태(요청 머리 x-ssk-view)와 상관없다
-- (admin_rows와 같은 관문). compare_board_cut은 거두기만 해서 아무도 바로 부르지 못한다. 읽기만 하고 아무 표에도 쓰지 않는다

-- ① 자르기 도우미: board 몸의 totals에서 고른 탭만 남기고(나머지 탭은 null) 안 쓰는 칸을 빈 모양으로 덮는다(design.md §4-3 표).
--   p_part = 탭 이름 또는 'names'(summary·people의 docs만), p_month = 달 조각. 칸이 비거나 없는 몸은 그대로 지나간다(앱이 저장하는 모양이 아닌 몸은 오류가 나고 그 의원만 못 읽음이 된다).
--   jsonb_set의 마지막 false = 없는 칸을 만들지 않는다(앞 기간이 null이면 null 그대로, 옛 줄에 없는 머문 시간 칸도 그대로 없음)
create or replace function public.compare_board_cut(p_totals jsonb, p_part text, p_month boolean)
returns jsonb language plpgsql immutable set search_path = ''
as $$
declare
  v_out jsonb := jsonb_build_object('v', p_totals -> 'v', 'summary', null, 'revenue', null, 'patients', null, 'retention', null,
                                    'rx', null, 'people', null, 'ops', null);
  v_month boolean := p_month is true;
  v_none constant jsonb := '{}';
  v_tab text;
  v_body jsonb;
  v_follow jsonb;
  v_blank record;
begin
  foreach v_tab in array array['summary', 'revenue', 'patients', 'retention', 'rx', 'people', 'ops'] loop
    continue when (p_part = v_tab or (p_part = 'names' and v_tab in ('summary', 'people'))) is not true;
    v_body := p_totals -> v_tab;
    continue when jsonb_typeof(v_body) is distinct from 'object'; -- 세지 못한 탭은 null 그대로

    -- 다음 달 또 온 비율(retention follow)은 달마다 전체(all)만 남긴다. 몸에서 가장 큰 칸이라 먼저 줄인다(아래가 남은 글만 옮기게)
    if v_tab = 'retention' and jsonb_typeof(v_body -> 'follow') = 'object' then
      select coalesce(jsonb_object_agg(f.key, case when jsonb_typeof(f.value) = 'object'
                                                   then jsonb_build_object('all', f.value -> 'all', 'byRx', v_none, 'byDoc', v_none, 'byDocRx', v_none)
                                                   else f.value end), v_none)
        into v_follow from jsonb_each(v_body -> 'follow') f;
      v_body := jsonb_set(v_body, '{follow}', v_follow, false);
    end if;

    for v_blank in
      select b.path, b.blank
        from (values
          -- 기간 조각: 원장님별·치료별·시행자별 나눔만 비운다(예약 지킴 keep.cur의 byDoc·byGrp은 카드가 써서 남긴다)
          ('summary', '{docs}'::text[], '[]'::jsonb),
          ('revenue', '{byDocRx}', '{}'),
          ('revenue', '{byRx}', '{}'),
          ('revenue', '{byDoc}', '{}'),
          ('patients', '{byDocRx}', '{}'),
          ('patients', '{byRx}', '{}'),
          ('patients', '{byDoc}', '{}'),
          ('patients', '{doc,byDoc}', '{}'),
          ('retention', '{fresh,cur,byDocRx}', '{}'),
          ('retention', '{fresh,cur,byRx}', '{}'),
          ('retention', '{fresh,cur,byDoc}', '{}'),
          ('retention', '{fresh,prev,byDocRx}', '{}'),
          ('retention', '{fresh,prev,byRx}', '{}'),
          ('retention', '{fresh,prev,byDoc}', '{}'),
          ('retention', '{again,cur,byDoc}', '{}'),
          ('retention', '{again,prev,byDoc}', '{}'),
          ('retention', '{gaps,byDoc}', '{}'),
          ('retention', '{dropoff,byDoc}', '{}'),
          ('retention', '{fates,cur,byRx}', '{}'),
          ('retention', '{fates,prev,byRx}', '{}'),
          ('retention', '{lost,byDoc}', '{}'),
          ('retention', '{keep,prev,byDoc}', '{}'),
          ('retention', '{keep,prev,byGrp}', '{}'),
          ('rx', '{byDoc}', '{}'),
          ('people', '{rx}', '{}'),
          ('people', '{hours,rx}', '{}'),
          ('people', '{once,rx}', '{}'),
          ('people', '{staff}', '[]'),
          ('ops', '{arrivals,byDocRx}', '{}'),
          ('ops', '{arrivals,byRx}', '{}'),
          ('ops', '{arrivals,byDoc}', '{}'),
          ('ops', '{prevArrivals,byDocRx}', '{}'),
          ('ops', '{prevArrivals,byRx}', '{}'),
          ('ops', '{prevArrivals,byDoc}', '{}'),
          -- 이름 조각: 원장님 표(docs)만
          ('names:summary', '{peer}', '{"visits":null,"newPatients":null,"revenuePerVisit":null,"revisit30":null,"onceRate":null,"perDay":null}'),
          ('names:summary', '{week}', 'null'),
          ('names:people', '{rx}', '{}'),
          ('names:people', '{long}', 'null'),
          ('names:people', '{hours}', '{"docs":[],"rx":{}}'),
          ('names:people', '{once}', '{"all":[],"rx":{}}'),
          ('names:people', '{inj}', '[]'),
          ('names:people', '{staff}', '[]'),
          -- 달 조각: 달마다 흐름 카드가 쓰는 칸만(retention follow·flow·cohort / rx all.plain·cohort / people docs·once.all·inj / ops appts)
          ('month:retention', '{fresh}', '{"cur":{"all":{"n":0,"d7":0,"d14":0,"d30":0,"later":0},"byRx":{},"byDoc":{},"byDocRx":{}},"prev":null}'),
          ('month:retention', '{again}', '{"cur":{"all":{},"byDoc":{}},"prev":null}'),
          ('month:retention', '{gaps}', '{"all":{},"byDoc":{}}'),
          ('month:retention', '{dropoff}', '{"all":[],"byDoc":{}}'),
          ('month:retention', '{fates}', '{"cur":{"all":[],"byRx":{}},"prev":null}'),
          ('month:retention', '{lost}', '{"all":{},"byDoc":{}}'),
          ('month:retention', '{keep}', '{"cur":{"all":{"n":0,"kept":0},"byDoc":{},"byGrp":{}},"prev":null}'),
          ('month:retention', '{comeBack}', '{"cur":{"n7":0,"k7":0,"n14":0,"k14":0,"n30":0,"k30":0},"prev":null}'),
          ('month:rx', '{byDoc}', '{}'),
          ('month:rx', '{all,lines}', '{}'),
          ('month:rx', '{all,together}', '{"base":{},"pairs":{}}'),
          ('month:rx', '{all,flow}', '{"base":{},"pairs":{}}'),
          ('month:rx', '{all,dx}', 'null'),
          ('month:people', '{rx}', '{}'),
          ('month:people', '{long}', 'null'),
          ('month:people', '{hours}', '{"docs":[],"rx":{}}'),
          ('month:people', '{once,rx}', '{}'),
          ('month:people', '{staff}', '[]'),
          ('month:ops', '{arrivals}', 'null'),
          ('month:ops', '{prevArrivals}', 'null'),
          ('month:ops', '{prevAppts}', 'null')
        ) as b (scope, path, blank)
       where b.scope = case when p_part = 'names' then 'names:' when v_month then 'month:' else '' end || v_tab
    loop
      v_body := jsonb_set(v_body, v_blank.path, v_blank.blank, false);
    end loop;

    if v_tab = 'ops' and v_month then
      v_body := v_body - '{stays,prevStays}'::text[];
    end if;
    v_out := v_out || jsonb_build_object(v_tab, v_body);
  end loop;
  return v_out;
end;
$$;

-- ② 저장본 조각 하나: 의원·열쇠마다 한 줄. row = period_key·part·as_of·span·sig·body·updated_at(앱이 저장본 줄을 읽는 칸과 같다).
--   bit·rx·wide는 저장된 몸 그대로, board는 ①로 자른 몸이다
create or replace function public.admin_snapshot_rows(p_hospital_ids uuid[], p_key text, p_part text)
returns table (hospital_id uuid, "row" jsonb) language plpgsql stable security definer set search_path = ''
as $$
declare
  v_months constant text[] := array['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12'];
  v_ids uuid[];
  v_keys text[];
  v_cut text; -- board 조각이면 탭 이름 또는 names, 아니면 null
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  -- null이 섞여도 '맞음'이 아니면 모두 막는다(is not true)
  if coalesce(cardinality(p_hospital_ids), 0) not between 1 and 30
     or (case
           when p_key = 'all' then p_part = 'wide'
           when p_key = 'months' then p_part in ('board:retention', 'board:rx', 'board:people', 'board:ops')
           when p_key = any (array['q7d', 'q30d', 'q90d', 'q12m', 'ytd'] || v_months)
             then p_part in ('bit', 'rx', 'board:summary', 'board:revenue', 'board:patients', 'board:retention', 'board:rx', 'board:people',
                             'board:ops', 'board:names')
         end) is not true then
    raise exception 'rows not allowed' using errcode = '22023';
  end if;
  select coalesce(array_agg(h.id), '{}') into v_ids
    from public.hospitals h where h.id = any (p_hospital_ids) and h.status = 'approved';
  v_keys := case when p_key = 'months' then v_months else array[p_key] end;
  v_cut := substring(p_part from '^board:(.+)$');

  return query
    select s.hospital_id, jsonb_build_object(
             'period_key', s.period_key, 'part', s.part, 'as_of', s.as_of, 'span', s.span, 'sig', s.sig,
             'body', case when v_cut is null then s.body
                          else jsonb_build_object('v', s.body -> 'v',
                                                  'totals', public.compare_board_cut(s.body -> 'totals', v_cut, p_key = 'months')) end,
             'updated_at', s.updated_at)
      from public.stats_snapshots s
     where s.hospital_id = any (v_ids) and s.period_key = any (v_keys)
       and s.part = case when v_cut is null then p_part else 'board' end
     order by s.hospital_id, s.period_key;
end;
$$;

-- ③ 날 숫자와 작은 표: 종류마다 정해 둔 칸만 jsonb로(열쇠 = 그 표의 칸 이름). 부를 때마다 의원 1~30곳, 기간은 day_lite만 800일까지,
--   나머지는 400일까지(끝 − 시작 ≤ 399. 날을 보지 않는 종류도 같은 검사). 차례는 그 표의 고유 열쇠이거나 묶은 칸 모두다
create or replace function public.admin_compare_rows(p_kind text, p_hospital_ids uuid[], p_from date, p_to date)
returns table (hospital_id uuid, "row" jsonb) language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[];
  v_from_month text;
  v_to_month text;
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  if p_kind is null or p_hospital_ids is null or p_from is null or p_to is null
     or coalesce(cardinality(p_hospital_ids), 0) not between 1 and 30
     or p_from > p_to or p_to - p_from >= (case when p_kind = 'day_lite' then 800 else 400 end) then
    raise exception 'rows not allowed' using errcode = '22023';
  end if;
  select coalesce(array_agg(h.id), '{}') into v_ids
    from public.hospitals h where h.id = any (p_hospital_ids) and h.status = 'approved';
  -- 달 줄('YYYY-MM')은 기간의 첫 달~끝 달
  v_from_month := to_char(p_from, 'YYYY-MM');
  v_to_month := to_char(p_to, 'YYYY-MM');

  if p_kind in ('day_lite', 'day_groups') then
    -- 날 줄에서 처방 줄을 비우고(원장님 이름이 든 onceDoctors도 함께 빠진다) 비교가 안 쓰는 칸 넷을 뺀다. 묶음 줄은 day_groups만
    return query
      select d.hospital_id, jsonb_build_object(
               'day', d.day, 'partial', d.partial, 'source', d.source, 'updated_at', d.updated_at,
               'payload', (d.payload - '{again,sunap,monthOnceTo,pickOnce}'::text[])
                          || case when p_kind = 'day_lite' then '{"rx":[],"groups":[]}'::jsonb else '{"rx":[]}'::jsonb end)
        from public.stats_days d where d.hospital_id = any (v_ids) and d.day between p_from and p_to
       order by d.hospital_id, d.day;
  elsif p_kind = 'rx_codes' then
    -- 날마다 처방 줄을 코드(대소문자를 합침)로 더한다. 코드 글자·이름·종류는 가장 새 날 것(같은 날에 둘이면 뒤의 것 — 앱의 셈과 같다).
    -- 모양이 틀린 줄은 뺀다(한 의원의 틀린 줄 하나가 다른 의원 답까지 오류로 만들지 않게)
    return query
      select x.hospital_id, jsonb_build_object(
               'code', (array_agg(x.line ->> 'code' order by x.day desc, x.at desc))[1],
               'name', (array_agg(x.line ->> 'name' order by x.day desc, x.at desc))[1],
               'type', (array_agg(x.line ->> 'type' order by x.day desc, x.at desc))[1],
               'patients', sum((x.line ->> 'patients')::numeric),
               'new_patients', sum((x.line ->> 'newPatients')::numeric),
               'returning', sum((x.line ->> 'returning')::numeric))
        from (select d.hospital_id, d.day, r.line, r.at
                from public.stats_days d
               cross join lateral jsonb_array_elements(
                       case when jsonb_typeof(d.payload -> 'rx') = 'array' then d.payload -> 'rx' else '[]'::jsonb end)
                     with ordinality as r (line, at)
               where d.hospital_id = any (v_ids) and d.day between p_from and p_to
                 and jsonb_typeof(r.line -> 'code') = 'string' and jsonb_typeof(r.line -> 'patients') = 'number'
                 and jsonb_typeof(r.line -> 'newPatients') = 'number' and jsonb_typeof(r.line -> 'returning') = 'number') x
       group by x.hospital_id, upper(x.line ->> 'code')
       order by x.hospital_id, upper(x.line ->> 'code');
  elsif p_kind = 'rx_picks' then
    return query
      select p.hospital_id, jsonb_build_object('code', p.code, 'name', p.name)
        from public.stats_rx_picks p where p.hospital_id = any (v_ids)
       order by p.hospital_id, p.pick_order, p.code;
  elsif p_kind = 'appt_days' then
    -- 예약은 건수만(이름·차트번호·메모·시행자 없음). moved = 날짜를 바꾼 예약: 처음 자리가 있거나 구글에서 변경 색이 됨(둘 다여도 한 번 —
    -- 통계 탭이 '변경'을 세는 lib/calendar/counts.ts isMoved와 같은 판단)
    return query
      select a.hospital_id, jsonb_build_object('day', a.day, 'kind_id', a.kind_id, 'kind_name', a.kind_name, 'status', a.status,
                                               'auto', a.auto, 'moved', a.orig_day is not null or a.g_moved, 'n', count(*))
        from public.calendar_appts a where a.hospital_id = any (v_ids) and a.day between p_from and p_to
       group by a.hospital_id, a.day, a.kind_id, a.kind_name, a.status, a.auto, a.orig_day is not null or a.g_moved
       order by a.hospital_id, a.day, a.kind_id, a.kind_name, a.status, a.auto, a.orig_day is not null or a.g_moved;
  elsif p_kind = 'ad_costs' then
    return query
      select c.hospital_id, jsonb_build_object('month', c.month, 'amount', c.amount)
        from public.stats_ad_costs c where c.hospital_id = any (v_ids) and c.month between v_from_month and v_to_month
       order by c.hospital_id, c.month;
  elsif p_kind = 'group_goals' then
    return query
      select g.hospital_id, jsonb_build_object('grp', g.grp, 'weekly', g.weekly)
        from public.stats_group_goals g where g.hospital_id = any (v_ids)
       order by g.hospital_id, g.grp;
  elsif p_kind = 'doctor_goals' then
    return query
      select g.hospital_id, jsonb_build_object('month', g.month, 'doctor', g.doctor, 'visits', g.visits,
                                               'new_patients', g.new_patients, 'revenue', g.revenue)
        from public.stats_doctor_goals g where g.hospital_id = any (v_ids) and g.month between v_from_month and v_to_month
       order by g.hospital_id, g.month, g.doctor;
  elsif p_kind = 'material_costs' then
    -- 재료비 셈에 드는 물품만(숨기지 않음·단가 있음·비트 코드 있음). 물품 이름·거래처는 주지 않는다
    return query
      select i.hospital_id, jsonb_build_object('bit_code', i.bit_code, 'unit_price', i.unit_price)
        from public.inventory_items i
       where i.hospital_id = any (v_ids) and not i.hidden and i.unit_price is not null and i.bit_code is not null
       order by i.hospital_id, upper(i.bit_code);
  elsif p_kind = 'work_plans' then
    -- 근무표 셋은 줄을 잇는 직원 번호와 날·시각만(이름·직군·메모 없음)
    return query
      select w.hospital_id, jsonb_build_object('staff_id', w.staff_id, 'from_day', w.from_day, 'week', w.week,
                                               'sat_rotation', w.sat_rotation)
        from public.staff_week_plans w where w.hospital_id = any (v_ids)
       order by w.hospital_id, w.staff_id, w.from_day;
  elsif p_kind = 'work_changes' then
    return query
      select c.hospital_id, jsonb_build_object('staff_id', c.staff_id, 'day', c.day, 'start_min', c.start_min, 'end_min', c.end_min,
                                               'lunch_from', c.lunch_from, 'lunch_to', c.lunch_to)
        from public.staff_day_changes c where c.hospital_id = any (v_ids) and c.day between p_from and p_to
       order by c.hospital_id, c.staff_id, c.day;
  elsif p_kind = 'work_leaves' then
    -- 하루를 다 쉰 날만(반차는 나온 날이다). 휴가 종류·유급인지·메모는 주지 않는다
    return query
      select l.hospital_id, jsonb_build_object('staff_id', l.staff_id, 'day', l.day)
        from public.staff_leaves l where l.hospital_id = any (v_ids) and l.day between p_from and p_to and l.kind <> 'half'
       order by l.hospital_id, l.staff_id, l.day;
  else
    raise exception 'unknown kind' using errcode = '22023';
  end if;
end;
$$;

-- 권한: Postgres는 새 함수를 PUBLIC에, Supabase는 anon·authenticated에도 연다. 다 거두고 읽기 함수 둘만 authenticated에 준다
-- (함수 안에서 관리자인지 다시 본다). compare_board_cut은 거두기만(정의자 함수 안에서만 쓴다)
revoke all on function public.compare_board_cut(jsonb, text, boolean) from public, anon, authenticated;
revoke all on function public.admin_snapshot_rows(uuid[], text, text) from public, anon, authenticated;
revoke all on function public.admin_compare_rows(text, uuid[], date, date) from public, anon, authenticated;
grant execute on function public.admin_snapshot_rows(uuid[], text, text) to authenticated;
grant execute on function public.admin_compare_rows(text, uuid[], date, date) to authenticated;
