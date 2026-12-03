-- 1회 신환 환자 데스크 DB: 고른 처방 표 stats_rx_picks에 데스크 읽기 정책 "데스크 고른 처방 읽기" 하나,
-- 통계 날 표시 함수 desk_stats_day_marks에 칸 둘(month_once_to·pick_key) (spec rx-month-once REQ-4305, design.md '6. 데스크 SQL')
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(앱·CLI는 실행하지 않는다).
-- 먼저: 20261103000000_rx_picks.sql(stats_rx_picks 표)·20261118100000_desk_accounts.sql(my_desk_hospital_id())·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())·20261124020000_desk_upload.sql(desk_stats_day_marks)과 그 앞 모든 migration이
-- 들어가 있어야 한다. 이 파일은 그것들을 쓰기만 한다(표·my_desk_hospital_id()·admin_view_hospital_id()를 다시 만들지 않는다).
-- 두 번 붙여 넣어도 그대로다(정책은 지우고 다시 만들고, 함수는 지우고 다시 만들고, 권한은 거두고 다시 준다. 표·줄은 건드리지 않는다).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다. 거꾸로여도 깨지지는 않는다 — 이 파일 전 데스크는 고른 처방을 0줄로 읽어
-- 합쳐 본 숫자를 싣지 않고, 날 표시에 새 칸이 없어(모름) 지난 달 다시 세기를 건너뛴다. 이 파일만 먼저 붙인 동안에도 옛 사이트는
-- 그대로 돈다(옛 사이트는 날 표시의 앞 세 칸만 읽는다).
--
-- 무엇을 왜(사용자 2026-12-03 '1회 신환 환자'): 비트 PC가 데스크 계정으로 저절로 올리기를 돌려도 날 줄에 고른 처방 합친 숫자
-- (payload pickOnce)를 싣고, 지난 달 날 줄이 그 달 말일까지 센 굳은 숫자인지(payload monthOnceTo)·지금 고르기로 센 것인지
-- (payload pickOnce.key)를 보고 다시 셀 달을 고르려고.
-- ① 데스크는 자기 병원(my_desk_hospital_id()) 고른 처방을 읽기만 한다(처방 코드·이름뿐 — "데스크 통계 묶음 읽기"와 같은 꼴).
--    넣기·지우기 정책은 그대로 원장(my_hospital_id())만이라 데스크는 넣기 42501·지우기 0줄이고, 다른 병원 줄은 0줄이다.
--    원장 정책과 관리자 보는 의원 정책('관리자 보는 의원 읽기'·'보는 중에는 그 의원만 · 쓰기 없음')은 바뀌지 않는다.
-- ② desk_stats_day_marks(p_from, p_to)가 칸 둘을 더 준다: month_once_to = payload ->> 'monthOnceTo'(셈 끝 날 글자),
--    pick_key = payload -> 'pickOnce' ->> 'key'(고른 처방 열쇠 글자), 없으면 null. 저장 값 모양이 틀려도 함수가 깨지지 않게
--    글자(text)로 주고 모양 검사는 화면 쪽이 한다. 돌려주는 칸이 바뀌어 create or replace만으로는 못 바꾸므로 지우고 다시 만든다.
--    앞 세 칸 값·지키기(데스크 아님·보는 중 42501, 틀린 기간·3,700일 넘음 22023)·날 차례는 20261124020000_desk_upload.sql 그대로다.
-- 지금 표·칸·제약·색인·트리거·표 권한·다른 정책·다른 함수는 하나도 바꾸지 않는다. 환자 자료는 들어가지 않는다(셈 끝 날·열쇠 글자뿐).
--
-- 권한: 정책은 authenticated에만. 함수는 로그인한 사용자(authenticated)만 실행하고 PUBLIC·anon은 못 한다(다시 만든 함수는 Postgres가
-- PUBLIC에, Supabase가 anon·authenticated에도 연다 — 다 거두고 authenticated에만 실행을 준다)

-- ① 데스크 고른 처방 읽기. (select …): 줄마다가 아니라 문장마다 한 번 계산한다. 데스크가 아니면 null이라 아무 줄과도 같지 않다
drop policy if exists "데스크 고른 처방 읽기" on public.stats_rx_picks;
create policy "데스크 고른 처방 읽기" on public.stats_rx_picks
  for select to authenticated
  using (hospital_id = (select public.my_desk_hospital_id()));

-- ② 통계 날 표시: 덜 된 줄인지 · 수납 합계 열쇠가 있는지 · 셈 끝 날 글자 · 고른 처방 열쇠 글자. 날 차례
drop function if exists public.desk_stats_day_marks(date, date);
create or replace function public.desk_stats_day_marks(p_from date, p_to date)
returns table (day date, partial boolean, has_sunap boolean, month_once_to text, pick_key text)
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
    select d.day, d.partial, d.payload ? 'sunap', d.payload ->> 'monthOnceTo', d.payload -> 'pickOnce' ->> 'key'
      from public.stats_days d
     where d.hospital_id = v_hospital and d.day between p_from and p_to
     order by d.day;
end;
$$;

-- 권한: Postgres는 새 함수를 PUBLIC에, Supabase는 anon·authenticated에도 연다. 다 거두고 authenticated에만 실행을 준다
revoke all on function public.desk_stats_day_marks(date, date) from public, anon, authenticated;
grant execute on function public.desk_stats_day_marks(date, date) to authenticated;
