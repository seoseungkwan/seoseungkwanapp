-- 치료 현황 저장본을 묶음마다: 표 stats_inj_weeks의 기본 열쇠 (hospital_id, month) → (hospital_id, month, grp)와
-- 데스크 함수 둘 desk_inj_week_marks(달 차례 · 같은 달은 grp 차례)·desk_upsert_inj_weeks(같은 (달, grp)만 고침)
-- (spec treat-week REQ-1902, design.md '1. DB', ADR-064)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(사용자가 OK한 뒤에만. 앱·CLI는 실행하지 않는다).
-- 먼저 20261203100000_stats_inj_weeks.sql(표 stats_inj_weeks·데스크 함수 둘)과 그 앞 모든 migration이 들어가 있어야 한다.
-- 두 번 붙여 넣어도 그대로다(열쇠는 지금 열쇠 칸이 (hospital_id, month, grp)와 다를 때만 바꾸고, 함수는 같은 글로 바꿔 쓰고,
-- 권한은 거두고 다시 준다. 이미 있던 줄과 저장 시각은 그대로다 — 옛 열쇠에서 한 줄이던 (병원, 달)은 새 열쇠에서도 한 줄이다).
-- 관문: 이 파일과 사이트 올리기를 붙여서 한다(붙여 넣은 직후 바로 올린다). 그 사이에는 옛 사이트의 onConflict 'hospital_id,month'
-- 또는 새 사이트의 'hospital_id,month,grp'가 맞는 열쇠가 없어 42P10으로 조용히 실패해 저장만 하루 늦고, 읽기·다른 기능은 그대로다.
--
-- 무엇을 왜(ADR-064, 사용자 2026-12-04 "내가 원하는 치료를 그렇게 볼수있게하자"): [보고] 탭 '주차별 치료 현황' 저장본은 지금
-- 병원·달마다 저장 묶음 하나뿐이라 관리자 '보는 의원'·그 병원 비트 없는 PC는 그 묶음만 본다. 저절로 올리기가 처방이 든 묶음마다
-- 최근 3달을 저장하도록 한 줄 = 병원 + 달 + 묶음 열쇠 grp(groupKey 해시 t + 16진 16자)로 바꾼다. 같은 병원·같은 달에 묶음마다 한 줄이다.
-- 환자 자료는 들어가지 않는다(칸은 그대로다 — 환자 번호·차트번호·환자 이름 칸이 없고, 몸은 원장님 이름과 합계 숫자뿐이다).
--
-- 그대로 두는 것: 칸·칸 검사(달 모양·grp 모양·끝 날이 그 달·몸 객체·v 1·달과 끝 날 같음·글자 65,536바이트까지)·정책 다섯·
-- 채움 차례 트리거 stats_inj_weeks_keep_fuller(같은 묶음 조건 new.grp = old.grp는 이제 늘 참이다)·my_hospital_id()·다른 표와 함수.
-- 권한: RLS를 켜고 표 기본 권한을 public·anon·authenticated 모두에서 거둔 뒤, authenticated에게 읽기와 네 칸(month·grp·loaded_to·page)
-- 넣기·고치기만 다시 준다(PostgREST upsert onConflict 'hospital_id,month,grp'). 지우기 권한·정책은 없다.
-- 데스크 함수 둘의 검사 차례는 그대로다: 원장·데스크 아님·승인 전 병원 데스크·보는 중이면 42501(인자 검사보다 먼저), 틀린 인자는 22023,
-- 한 줄이라도 틀리면 아무것도 안 바뀐다. 두 함수는 authenticated만 실행하고 PUBLIC·anon은 못 한다.

-- ① 열쇠: (hospital_id, month) → (hospital_id, month, grp). 이미 그 모양이면 그대로(두 번 붙여도 다시 만들지 않음).
-- 옛 열쇠의 줄은 (병원, 달)마다 하나라 새 열쇠에서도 겹치지 않는다
do $$
begin
  if (select array_agg(a.attname::text order by k.ord)
        from pg_constraint c
        cross join lateral unnest(c.conkey) with ordinality as k(attnum, ord)
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
       where c.conrelid = 'public.stats_inj_weeks'::regclass and c.contype = 'p')
     is distinct from array['hospital_id', 'month', 'grp'] then
    alter table public.stats_inj_weeks drop constraint if exists stats_inj_weeks_pkey;
    alter table public.stats_inj_weeks add constraint stats_inj_weeks_pkey primary key (hospital_id, month, grp);
  end if;
end;
$$;

-- ② 권한 다시 확인(20261203100000_stats_inj_weeks.sql ②와 같은 글): RLS 켬 · 다 거둠 · 읽기와 네 칸 넣기·고치기만
alter table public.stats_inj_weeks enable row level security;
revoke all on table public.stats_inj_weeks from public, anon, authenticated;
grant select on table public.stats_inj_weeks to authenticated;
grant insert (month, grp, loaded_to, page), update (month, grp, loaded_to, page) on table public.stats_inj_weeks to authenticated;

-- ③ 데스크 저장 표시: 데스크 병원의 기간 첫 달~끝 달 줄마다 달·묶음 열쇠·끝 날만(몸·금액 없음). 기간은 시작 ≤ 끝, 3,700일 이하.
-- 달 차례, 같은 달은 grp 차례(검사·답 모양은 지금 그대로)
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
     order by w.month, w.grp;
end;
$$;

-- ④ 데스크 저장본 넣기·고치기: 줄마다 month·grp·loaded_to·page를 데스크 병원 줄로. 같은 (달, grp)만 고친다(다른 grp 줄은 그대로).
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
  on conflict (hospital_id, month, grp) do update set
    loaded_to = excluded.loaded_to, page = excluded.page;
end;
$$;

-- 권한: 다 거두고 authenticated에만 실행을 준다(PUBLIC·anon 없음)
revoke all on function public.desk_inj_week_marks(date, date) from public, anon, authenticated;
revoke all on function public.desk_upsert_inj_weeks(jsonb) from public, anon, authenticated;
grant execute on function public.desk_inj_week_marks(date, date) to authenticated;
grant execute on function public.desk_upsert_inj_weeks(jsonb) to authenticated;
