-- 주사치료 현황 저장본: 표 stats_inj_weeks(병원·달마다 기본 주사 묶음으로 센 '주차별 주사치료 현황' 한 장)·채움 차례 트리거
-- stats_inj_weeks_keep_fuller·데스크 함수 둘 desk_inj_week_marks·desk_upsert_inj_weeks (spec inj-save REQ-8201, design.md '1. DB', ADR-059)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(사용자가 OK한 뒤에만. 앱·CLI는 실행하지 않는다).
-- 먼저 20261028000000_auth.sql(hospitals)·20261118100000_desk_accounts.sql(my_desk_hospital_id())·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다(그 앞 모든 migration도).
-- my_hospital_id()는 C1 글자 그대로 다시 만든다(다른 공용 함수는 만들지도 바꾸지도 않는다).
-- 두 번 붙여 넣어도 그대로다(표는 없을 때만 만들고, 함수는 같은 글로 바꿔 쓰고, 트리거·정책은 지우고 다시 만들고,
-- 권한은 거두고 다시 준다. 이미 있던 줄과 저장 시각은 그대로다).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다(없으면 통계 탭 비트 불러오기의 저장은 조용히 실패하고, 저절로 올리기는
-- 저장 표시를 못 읽어 주사치료 현황 할 일만 빠지며, 비트 없는 [보고] 탭의 저장본 카드는 읽기 오류 카드다. 다른 기능은 그대로다).
--
-- 무엇을 왜(ADR-059, 사용자 2026-12-03 "다른병원꺼도 보고싶어"): [보고] 탭 '주차별 주사치료 현황'은 그 탭에서 비트를 불러온 뒤에만 보여
-- 관리자 '보는 의원'과 그 병원의 비트 없는 PC에서는 볼 수 없다. 통계 탭 비트 불러오기와 저절로 올리기(원장 길·데스크 길)가
-- 달마다 한 장을 저장하고, 비트 없는 탭은 저장본을 읽어 그린다.
-- 한 줄 = 병원 + 달(YYYY-MM): 묶음 열쇠 grp(groupKey 해시 t + 16진 16자), 그 달 안 불러온 끝 날 loaded_to,
-- 몸 page(장 = 원장님 이름·주마다 건수·금액·신환 행방·주사한 날 진료비 합계 + 판 번호 v 1 + 묶음 이름 group), 저장 시각 updated_at.
-- 환자 자료는 들어가지 않는다(환자 번호·차트번호·환자 이름 칸이 없고, 몸은 원장님 이름과 합계 숫자뿐이다).
-- DB는 몸이 객체·v 1·달과 끝 날이 줄과 같음·글자 65,536바이트까지만 막는다. 안 모양 검사는 앱 lib/payload/validate.ts
-- validateInjWeekSave 한 곳이다.
-- 채움 차례 = (loaded_to, 앞 달 장 있음, 진료비 줄 있음), 앞 것부터 견주고 참 > 거짓. 같은 묶음이면 차례가 더 작은 줄은 옛 줄을
-- 덮지 못한다(트리거가 옛 줄을 그대로 둔다 — 저장 시각도 그대로). 그 밖에는 새 줄로 바꾸고 저장 시각 = 지금(서버 시각)이다.
-- 트리거는 데스크 정의자 함수의 쓰기에도 걸린다.
--
-- 권한: RLS를 켜고 기본 권한을 public·anon·authenticated 모두에서 거둔 뒤, 로그인한 사용자(authenticated)에게 읽기와
-- 네 칸(month·grp·loaded_to·page) 넣기·고치기만 준다(PostgREST upsert onConflict 'hospital_id,month'). 지우기 권한·정책은 없다.
-- hospital_id·updated_at은 칸 권한이 없어 DB가 정한다(내 병원 · 지금). 정책은 승인된 의원 원장의 내 병원 줄만(데스크·승인 대기·
-- 거절·병원 없음은 my_hospital_id()가 null이라 0줄, 넣기 42501), 그리고 admin_view.sql ⑤와 같은 보는 중 정책 둘(보기 ○: 보는 중이면
-- 그 의원 줄만 읽고 넣기·upsert는 42501, 고치기는 0줄). 로그인 안 한 사용자(anon)는 아무것도 못 한다.
-- 데스크(ADR-049 꼴, 20261124020000_desk_upload.sql과 같은 검사 차례): 표를 바로 읽지 못하고 정의자 함수 둘로만 —
-- desk_inj_week_marks(기간 첫 달~끝 달 줄마다 month·grp·loaded_to만, 몸·금액 없음)·desk_upsert_inj_weeks(데스크 병원 줄 넣기·고치기).
-- 병원은 함수 안에서 my_desk_hospital_id()로만 정한다(병원 id 인자 없음). 원장·데스크 아님·승인 전 병원 데스크·보는 중이면 42501
-- (인자 검사보다 먼저), 틀린 인자(null·뒤바뀐 기간·3,700일 넘음·배열 아님)는 22023. 두 함수는 authenticated만 실행하고 PUBLIC·anon은 못 한다.
-- 트리거 함수는 누구에게도 실행 권한이 없다(트리거로만 돈다)

-- 여러 브랜치가 같이 쓰는 함수(cross-branch C1, 글자 그대로)
create or replace function public.my_hospital_id() returns uuid language sql stable security definer set search_path = ''
  as $$ select h.id from public.hospitals h where h.owner_id = (select auth.uid()) and h.status = 'approved' $$;
revoke execute on function public.my_hospital_id() from public, anon;
grant execute on function public.my_hospital_id() to authenticated;

-- ① 표: 병원·달마다 저장본 한 장. 환자 칸 없음. 검사는 is true로 감싼다(check는 NULL을 통과시키므로)
create table if not exists public.stats_inj_weeks (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  grp text not null check (grp ~ '^t[0-9a-f]{16}$'),
  loaded_to date not null,
  page jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (hospital_id, month),
  constraint stats_inj_weeks_loaded_to_check check (to_char(loaded_to, 'YYYY-MM') = month),
  constraint stats_inj_weeks_page_check check ((
    jsonb_typeof(page) = 'object'
    and page -> 'v' = '1'::jsonb
    and page #> '{month,month}' = to_jsonb(month)
    and page #>> '{month,to}' = to_char(loaded_to, 'YYYY-MM-DD')
    and octet_length(page::text) <= 65536
  ) is true)
);

-- ② 권한: Supabase는 새 표에 anon·authenticated 모든 권한을 기본으로 준다. 먼저 다 거두고 필요한 것만 준다
alter table public.stats_inj_weeks enable row level security;
revoke all on table public.stats_inj_weeks from public, anon, authenticated;
grant select on table public.stats_inj_weeks to authenticated;
grant insert (month, grp, loaded_to, page), update (month, grp, loaded_to, page) on table public.stats_inj_weeks to authenticated;

-- ③ 정책. (select …): 문장마다 한 번 계산한다. 승인되지 않은 병원은 null이라 아무 줄도 맞지 않는다. 지우기 정책 없음
drop policy if exists "내 병원 주사 저장본 읽기" on public.stats_inj_weeks;
create policy "내 병원 주사 저장본 읽기" on public.stats_inj_weeks for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 주사 저장본 넣기" on public.stats_inj_weeks;
create policy "내 병원 주사 저장본 넣기" on public.stats_inj_weeks for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 주사 저장본 고치기" on public.stats_inj_weeks;
create policy "내 병원 주사 저장본 고치기" on public.stats_inj_weeks for update to authenticated
  using (hospital_id = (select public.my_hospital_id()))
  with check (hospital_id = (select public.my_hospital_id()));
-- 보는 중 정책 둘(admin_view.sql ⑤의 '보기 ○' 표와 같은 글자 · 이 표만)
drop policy if exists "관리자 보는 의원 읽기" on public.stats_inj_weeks;
create policy "관리자 보는 의원 읽기" on public.stats_inj_weeks for select to authenticated
  using (hospital_id = (select public.admin_view_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_inj_weeks;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.stats_inj_weeks as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

-- ④ 채움 차례 트리거(AC-8201.4): 같은 묶음에서 새 줄의 (끝 날, 앞 달 장 있음, 진료비 줄 있음)이 옛 줄보다 작으면 옛 줄을 그대로 둔다
-- (저장 시각도 그대로). 그 밖에는 새 줄이고 저장 시각 = 지금. 열쇠가 없거나 json null이면 '없음'(거짓)이다
create or replace function public.stats_inj_weeks_keep_fuller() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.grp = old.grp and
     (new.loaded_to, coalesce(jsonb_typeof(new.page -> 'previous') = 'object', false), coalesce(jsonb_typeof(new.page -> 'fees') = 'array', false))
   < (old.loaded_to, coalesce(jsonb_typeof(old.page -> 'previous') = 'object', false), coalesce(jsonb_typeof(old.page -> 'fees') = 'array', false)) then
    return old;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
-- Postgres는 새 함수를 PUBLIC에, Supabase는 anon·authenticated에도 연다. 트리거는 이 권한 없이 돈다 — 다 거둔다
revoke all on function public.stats_inj_weeks_keep_fuller() from public, anon, authenticated;
drop trigger if exists stats_inj_weeks_keep_fuller on public.stats_inj_weeks;
create trigger stats_inj_weeks_keep_fuller before update on public.stats_inj_weeks
  for each row execute function public.stats_inj_weeks_keep_fuller();

-- ⑤ 데스크 함수 둘(ADR-049 꼴, desk_upload.sql의 desk_stats_month_marks·desk_upsert_stats_months와 같은 검사 차례)

-- 저장 표시: 데스크 병원의 기간 첫 달~끝 달 줄마다 달·묶음 열쇠·끝 날만(몸·금액 없음). 기간은 시작 ≤ 끝, 3,700일 이하. 달 차례
create or replace function public.desk_inj_week_marks(p_from date, p_to date)
returns table (month text, grp text, loaded_to date)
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
    select w.month, w.grp, w.loaded_to
      from public.stats_inj_weeks w
     where w.hospital_id = v_hospital and w.month between to_char(p_from, 'YYYY-MM') and to_char(p_to, 'YYYY-MM')
     order by w.month;
end;
$$;

-- 저장본 넣기·고치기: 줄마다 month·grp·loaded_to·page를 데스크 병원 줄로(바꾸는 칸 = 원장 PostgREST upsert가 보내는 칸).
-- 줄의 hospital_id·updated_at 열쇠는 쓰지 않는다. 표 제약과 채움 차례 트리거는 그대로 걸린다. 한 줄이라도 틀리면 아무것도 안 바뀐다
create or replace function public.desk_upsert_inj_weeks(p_rows jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_desk_hospital_id();
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'desk upload not allowed' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'bad rows' using errcode = '22023';
  end if;
  insert into public.stats_inj_weeks (hospital_id, month, grp, loaded_to, page)
    select v_hospital, r.month, r.grp, r.loaded_to, r.page
      from jsonb_to_recordset(p_rows) as r(month text, grp text, loaded_to date, page jsonb)
  on conflict (hospital_id, month) do update set
    month = excluded.month, grp = excluded.grp, loaded_to = excluded.loaded_to, page = excluded.page;
end;
$$;

-- 권한: Postgres는 새 함수를 PUBLIC에, Supabase는 anon·authenticated에도 연다. 다 거두고 authenticated에만 실행을 준다
revoke all on function public.desk_inj_week_marks(date, date) from public, anon, authenticated;
revoke all on function public.desk_upsert_inj_weeks(jsonb) from public, anon, authenticated;
grant execute on function public.desk_inj_week_marks(date, date) to authenticated;
grant execute on function public.desk_upsert_inj_weeks(jsonb) to authenticated;
