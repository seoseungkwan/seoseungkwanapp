-- 관리자 예약 다시 예약·빈자리 읽기 함수 admin_calendar_rows('calendar_slots')
-- (spec stats-snapshot REQ-4206 AC-4206.1·AC-4206.2, design.md '1-2', ADR-061 — ADR-046·ADR-047 바뀜)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(사용자가 OK한 뒤에만. 앱·CLI는 실행하지 않는다).
-- 먼저 20261028000000_auth.sql(hospitals·admins)·20261117010000_calendar.sql(calendar_appts)·20261124000000_admin_view.sql(admin_rows)·
-- 20261126000000_google_link.sql(시행자 없는 예약)이 들어가 있어야 한다(그 앞 모든 migration도). 같은 기능의 20261204000000_stats_snapshots.sql
-- 다음에 붙여 넣는다(서로 기대지 않지만 안내 차례를 하나로). 표·정책·다른 함수(my_hospital_id()·admin_rows·admin_uis_rows 등)는
-- 만들지도 바꾸지도 않는다.
-- 두 번 붙여 넣어도 그대로다(함수 하나를 같은 글로 바꿔 쓰고, 권한은 거두고 다시 준다. 예약 줄은 건드리지 않는다).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다(없으면 보는 의원 통계 '예약' 칸은 지금처럼 예약 수 표만 보이고
-- 다시 예약은 '—', 예약 빈자리 칸은 없다 — 함수 없음(PGRST202·42883)을 앱이 알아본다). 다른 화면은 그대로다.
--
-- 무엇을 왜(ADR-061, 사용자 2026-12-03 밤 "그냥 지금 내가 우리병원통계 볼때 보이는거 다 보이게해줘"): 관리자가 다른 의원을 보는 중이면
-- 예약 줄(calendar_appts)은 RLS로 보이지 않아, 통계 '예약' 칸의 다시 예약(14일 안에 같은 시행자 예약을 또 잡은 비율)과
-- 예약 빈자리(최근 8주 요일 × 시 찬 정도)를 그리지 못했다. 다시 예약은 차트번호로 같은 환자를 알아봐야 하는데 차트번호는
-- 관리자에게 주지 않는다(ADR-046). 그래서 calendar_counts처럼 예약 한 건마다 이름 없는 한 줄을 주고, 다시 예약 표시는 DB 안에서 센다.
-- 환자 이름·차트번호·메모·전화는 함수 밖으로 나가지 않는다(답 칸에 없다). 답 row 칸 = day·staff_id·staff_name·kind_id·kind_name·status·auto·
-- start_min·len_min·charted·rebook. charted = 차트번호가 null도 빈 글도 아님. rebook = charted이고 같은 병원·같은 시행자(둘 다 없음 포함)·
-- 같은 차트번호의 취소 아닌 다른 예약이 그날 + 1 ~ + 14일 안이고 p_to 이하에 있음 — 앱 lib/calendar/rebook.ts의 셈과 같은 규칙이다
-- (대상 고르기 '왔음'·오늘 − 14일까지는 앱이 한다). 줄 차례 = (병원, 날, id). 새 색인은 만들지 않는다(calendar_appts (hospital_id, day) 색인을 쓴다).
--
-- 권한: admin_calendar_rows는 정의자 함수(security definer, search_path 빔)이고 기본 권한을 public·anon·authenticated 모두에서 거둔 뒤
-- authenticated에만 실행을 준다(PUBLIC·anon 못 부름). 관리자(admins 줄)가 아니면 42501(인자 검사보다 먼저). 종류가 'calendar_slots'가
-- 아니거나 날짜 null·뒤바뀜·400일 이상(끝 − 시작 ≥ 400)·병원 0곳 또는 30곳 넘음이면 22023. 승인된 의원 줄만 준다.
-- 보기 상태(요청 머리 x-ssk-view)와 상관없다(admin_rows·admin_uis_rows와 같은 관문). 읽기만 하고 아무 표에도 쓰지 않는다

create or replace function public.admin_calendar_rows(p_kind text, p_hospital_ids uuid[], p_from date, p_to date)
returns table (hospital_id uuid, "row" jsonb) language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  if p_kind is distinct from 'calendar_slots' or p_hospital_ids is null or p_from is null or p_to is null
     or coalesce(cardinality(p_hospital_ids), 0) not between 1 and 30
     or p_from > p_to or p_to - p_from >= 400 then
    raise exception 'rows not allowed' using errcode = '22023';
  end if;
  select coalesce(array_agg(h.id), '{}') into v_ids
    from public.hospitals h where h.id = any (p_hospital_ids) and h.status = 'approved';
  return query
    select a.hospital_id, jsonb_build_object(
             'day', a.day, 'staff_id', a.staff_id, 'staff_name', a.staff_name, 'kind_id', a.kind_id, 'kind_name', a.kind_name,
             'status', a.status, 'auto', a.auto, 'start_min', a.start_min, 'len_min', a.len_min,
             'charted', coalesce(a.chart, '') <> '',
             'rebook', coalesce(a.chart, '') <> '' and exists (
               select 1 from public.calendar_appts b
                where b.hospital_id = a.hospital_id and b.staff_id is not distinct from a.staff_id and b.chart = a.chart
                  and b.status <> 'cancel' and b.day between a.day + 1 and least(a.day + 14, p_to)))
      from public.calendar_appts a
     where a.hospital_id = any (v_ids) and a.day between p_from and p_to
     order by a.hospital_id, a.day, a.id;
end;
$$;

revoke all on function public.admin_calendar_rows(text, uuid[], date, date) from public, anon, authenticated;
grant execute on function public.admin_calendar_rows(text, uuid[], date, date) to authenticated;
