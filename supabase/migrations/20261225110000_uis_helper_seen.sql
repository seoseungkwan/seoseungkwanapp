-- 의사랑 병원의 도우미 현황: 의사랑 PC에 깔린 의사랑 도우미의 판과 마지막으로 연결된 때 (specs/uis-helper-status REQ-20501, ADR-101을 넓힘)
--
-- 무엇: 관리자 › 가입 승인 › '승인' 표의 '도우미' 칸이 의사랑 의원 줄에서 읽는 자료.
--   ① 표 uis_helper_seen: 병원마다 한 줄(판 번호 · 때). PC가 여러 대면 가장 최근에 이어진 PC 것으로 덮는다. 지난 기록은 쌓지 않는다.
--      바로 읽기 · 쓰기 없음(함수로만)
--   ② note_uis_helper_seen(판, 이어진 병원): 로그인한 승인된 의사랑 병원의 원장만. 병원은 my_hospital_id()로만 정해지고 돌려주는 것이 없다.
--      둘째 값은 견주기만 한다: 같은 브라우저의 다른 탭에서 다른 의원으로 로그인하면 이 탭의 로그인도 바뀌므로, 도우미와 짝지은 병원과 다르면 거절.
--      이 PC가 그 병원 것인지는 도우미의 병원 짝(uis.pair)이 이미 본 뒤에만 웹이 부른다. 다른 의원을 보는 중 · 숨긴 병원은 거절.
--      관리자를 겸한 원장도 적는다(phone_host_mine과 같은 규칙). 늦게 처리된 옛 부름은 새 판을 덮지 않는다
--   ③ admin_clinic_helpers(): 관리자만. 승인된 병원마다 지금 쓰는 프로그램(병원 정보, 없으면 가입 때 값 — uis_clinic과 같은 규칙)과
--      의사랑 병원이면 적힌 판 · 때. 가입 신청 목록의 hospitals.emr은 가입 때 값이라 병원 정보에서 바꾼 병원을 가르지 못한다
-- 표를 helper_seen과 따로 둔 까닭: 있던 표의 열쇠와 admin_helper_seen_list의 답 모양을 바꾸면 사이트를 올리기 전까지 옛 화면이 멈춘다.
-- 바꾸지 않는 것: 있는 표 · 함수 · 정책 · 권한은 하나도 건드리지 않는다. 로그인 안 한 사람에게 여는 함수가 없다. 자료를 지우지 않는다. 다시 돌려도 같다.
-- 먼저 있어야 할 것: 20261222120000_uis_helper.sql(uis_clinic). 이 파일을 넣고 나서 사이트를 올린다.

-- ① 표. 판 모양은 웹(src/lib/bridge/protocol.ts VERSION)과 같다
create table if not exists public.uis_helper_seen (
  hospital_id uuid primary key references public.hospitals (id) on delete cascade,
  version text not null check (version ~ '^\d{1,9}\.\d{1,9}\.\d{1,9}$'),
  seen_at timestamptz not null default now()
);
alter table public.uis_helper_seen enable row level security;
revoke all on table public.uis_helper_seen from public, anon, authenticated;

-- ② 로그인한 의사랑 원장
create or replace function public.note_uis_helper_seen(p_version text, p_hospital_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
begin
  if v_hospital is null
     or p_hospital_id is distinct from v_hospital
     or public.admin_view_hospital_id() is not null
     or not public.uis_clinic(v_hospital)
     or exists (select 1 from public.hidden_hospitals x where x.hospital_id = v_hospital) then
    raise exception 'helper note not allowed' using errcode = '42501';
  end if;
  if (p_version ~ '^\d{1,9}\.\d{1,9}\.\d{1,9}$') is not true then
    raise exception 'bad helper note' using errcode = '22023';
  end if;
  insert into public.uis_helper_seen (hospital_id, version) values (v_hospital, p_version)
  on conflict (hospital_id) do update set version = excluded.version, seen_at = excluded.seen_at
    where uis_helper_seen.seen_at <= excluded.seen_at;
end;
$$;

-- ③ 관리자 읽기
create or replace function public.admin_clinic_helpers()
returns table (hospital_id uuid, emr text, version text, seen_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  return query
    select h.id, coalesce(p.emr, h.emr)::text, s.version, s.seen_at
      from public.hospitals h
      left join public.clinic_profiles p on p.hospital_id = h.id
      left join public.uis_helper_seen s on s.hospital_id = h.id and coalesce(p.emr, h.emr) = 'uisarang'
     where h.status = 'approved'
     order by h.id;
end;
$$;

-- 권한: 다 거두고 로그인한 사람에게만(누구인지는 함수가 본다)
revoke all on function public.note_uis_helper_seen(text, uuid) from public, anon, authenticated;
revoke all on function public.admin_clinic_helpers() from public, anon, authenticated;
grant execute on function public.note_uis_helper_seen(text, uuid) to authenticated;
grant execute on function public.admin_clinic_helpers() to authenticated;
