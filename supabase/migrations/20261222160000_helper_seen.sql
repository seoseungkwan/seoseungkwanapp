-- 병원별 도우미 현황: 의원 비트 PC에 깔린 도우미의 판과 마지막으로 연결된 때 (specs/helper-status REQ-18401, ADR-101)
--
-- 무엇: 관리자 › 가입 승인 › '승인' 표의 '도우미' 칸이 읽는 자료.
--   ① 표 helper_seen: 병원마다 한 줄(판 번호 · 때). 비트 PC가 여러 대면 가장 최근에 연결된 PC 것으로 덮는다. 지난 기록은 쌓지 않는다.
--      바로 읽기 · 쓰기 없음(함수로만)
--   ② note_helper_seen(판, 비트 표시): 로그인한 승인된 원장 · 데스크만(관리자 · 보는 중 · 숨긴 병원 거절). 그 병원에 묶인 비트 표시와 다르면
--      적지 않는다 — 다른 의원 비트 PC에서 로그인해도 남의 판이 적히지 않게(key_claim_upload의 묶기와 같은 규칙)
--   ③ key_helper_seen(열쇠, 판): 로그인 없이 비트 올리기 열쇠로. 병원은 열쇠에서만 정하고 돌려주는 것이 없다.
--      로그인 안 한 PC에 여는 것은 2026-12-22 사용자가 이 함수만 따로 여쭌 물음에 "열어"로 허락했다
--   ④ admin_helper_seen_list(): 관리자만, 승인된 병원의 줄
-- 새 읽기 함수를 따로 둔 까닭: admin_auto_upload_list의 답 모양을 바꾸면 사이트를 올리기 전까지 옛 화면이 멈춘다.
-- 바꾸지 않는 것: 있는 표 · 함수 · 정책 · 권한은 하나도 건드리지 않는다. 자료를 지우지 않는다. 다시 돌려도 같다.
-- 먼저 있어야 할 것: 20261222130000_quiet_upload.sql(upload_key_hospital · upload_key_my_hospital). 이 파일을 넣고 나서 사이트를 올린다.

-- ① 표. 판 모양은 웹(src/lib/bridge/protocol.ts VERSION)과 같다
create table if not exists public.helper_seen (
  hospital_id uuid primary key references public.hospitals (id) on delete cascade,
  version text not null check (version ~ '^\d{1,9}\.\d{1,9}\.\d{1,9}$'),
  seen_at timestamptz not null default now()
);
alter table public.helper_seen enable row level security;
revoke all on table public.helper_seen from public, anon, authenticated;

-- ② 로그인한 원장 · 데스크
create or replace function public.note_helper_seen(p_version text, p_bit_mark text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.upload_key_my_hospital();
begin
  if v_hospital is null then
    raise exception 'helper note not allowed' using errcode = '42501';
  end if;
  if (p_version ~ '^\d{1,9}\.\d{1,9}\.\d{1,9}$') is not true or p_bit_mark !~ '^[0-9a-f]{64}$' then
    raise exception 'bad helper note' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.auto_upload_status s
     where s.hospital_id = v_hospital and s.bit_mark is not null and s.bit_mark is distinct from p_bit_mark
  ) then
    return false;
  end if;
  insert into public.helper_seen (hospital_id, version) values (v_hospital, p_version)
  on conflict (hospital_id) do update set version = excluded.version, seen_at = now();
  return true;
end;
$$;

-- ③ 로그인 없는 열쇠 길
create or replace function public.key_helper_seen(p_key text, p_version text)
returns void language plpgsql security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.upload_key_hospital(p_key, 'bit');
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if (p_version ~ '^\d{1,9}\.\d{1,9}\.\d{1,9}$') is not true then
    raise exception 'bad helper note' using errcode = '22023';
  end if;
  insert into public.helper_seen (hospital_id, version) values (v_hospital, p_version)
  on conflict (hospital_id) do update set version = excluded.version, seen_at = now();
end;
$$;

-- ④ 관리자 읽기
create or replace function public.admin_helper_seen_list()
returns table (hospital_id uuid, version text, seen_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  return query
    select h.id, s.version, s.seen_at
      from public.helper_seen s
      join public.hospitals h on h.id = s.hospital_id and h.status = 'approved'
     order by h.id;
end;
$$;

-- 권한: 다 거두고, 열쇠 길만 anon에도(병원은 열쇠에서만 정해진다)
revoke all on function public.note_helper_seen(text, text) from public, anon, authenticated;
revoke all on function public.key_helper_seen(text, text) from public, anon, authenticated;
revoke all on function public.admin_helper_seen_list() from public, anon, authenticated;
grant execute on function public.note_helper_seen(text, text) to authenticated;
grant execute on function public.key_helper_seen(text, text) to anon, authenticated;
grant execute on function public.admin_helper_seen_list() to authenticated;
