-- 의사랑 병원의 도우미 현황: 로그인하지 않은 의사랑 PC도 판을 적기 (specs/uis-helper-status REQ-20504, ADR-101을 넓힘)
--
-- 무엇: uis_key_helper_seen(열쇠, 판) 함수 하나. 의사랑 도우미가 창 없는 브라우저로 도는 조용한 불러오기(/uis-pull)가 그 PC의 올리기 열쇠(종류 uis)로 부른다.
--   병원은 열쇠에서만 정해지고(uis_key_hospital: 끊기지 않은 열쇠 · 승인됨 · 숨기지 않음 · 지금 의사랑을 씀) 병원을 받는 인자도 돌려주는 것도 없다.
--   늦게 처리된 옛 부름은 새 판을 덮지 않는다(note_uis_helper_seen과 같은 규칙)
-- 로그인 안 한 PC에 여는 것은 2026-12-25 사용자가 이 함수만 따로 여쭌 물음에 "ㅇㅇ"로 허락했다. key_helper_seen(비트)과 같은 모양이다.
-- 바꾸지 않는 것: 있는 표 · 함수 · 정책 · 권한은 하나도 건드리지 않는다. 자료를 지우지 않는다. 다시 돌려도 같다.
-- 먼저 있어야 할 것: 20261222140000_uis_key.sql(uis_key_hospital) · 20261225110000_uis_helper_seen.sql(uis_helper_seen). 이 파일을 넣고 나서 사이트를 올린다.

create or replace function public.uis_key_helper_seen(p_key text, p_version text)
returns void language plpgsql security definer set search_path = '' set statement_timeout = '8s'
as $$
declare
  v_hospital uuid := public.uis_key_hospital(p_key);
begin
  if v_hospital is null then
    raise exception 'upload key not allowed' using errcode = '42501';
  end if;
  if (p_version ~ '^\d{1,9}\.\d{1,9}\.\d{1,9}$') is not true then
    raise exception 'bad helper note' using errcode = '22023';
  end if;
  insert into public.uis_helper_seen (hospital_id, version) values (v_hospital, p_version)
  on conflict (hospital_id) do update set version = excluded.version, seen_at = excluded.seen_at
    where uis_helper_seen.seen_at <= excluded.seen_at;
end;
$$;

-- 권한: 다 거두고 이 함수만 anon에도(병원은 열쇠에서만 정해진다)
revoke all on function public.uis_key_helper_seen(text, text) from public, anon, authenticated;
grant execute on function public.uis_key_helper_seen(text, text) to anon, authenticated;
