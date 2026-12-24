-- 늘 연결(폰 이어 주는 쪽)의 병원 확인: 이 비트 PC에 등록한 병원이 로그인한 계정의 병원인가 (specs/phone-always AC-19702.4 · AC-19702.9, ADR-109)
--
-- 왜: 지금까지 note_helper_seen의 답을 빌려 썼는데, 그 함수는 도우미 현황을 적는 것이라 관리자 계정을 거절한다. 관리자이면서 자기 병원이 있는
--     원장은 폰 짝 함수들(phone_link_open 등)은 쓸 수 있는데 늘 연결만 E-PHONE-LINK로 막혔다(2026-12-24).
-- 무엇: 읽기만 하는 함수 하나. 병원은 폰 짝 함수들과 똑같이 my_hospital_id()로만 고르고(승인된 내 병원, 데스크는 아님) 다른 의원을 보는 중 ·
--     숨긴 병원은 거절한다. 그 병원에 묶인 비트 표시와 다르면 거짓이다. 아무것도 적지 않는다.
-- 바꾸지 않는 것: 있는 표 · 함수 · 정책 · 권한은 하나도 건드리지 않는다. 자료를 지우지 않는다. 다시 돌려도 같다. 환자 자료는 들어가지 않는다.
-- 먼저 있어야 할 것: 20261223100000_phone_memo.sql까지. 이 파일을 넣고 나서 사이트를 올린다.

create or replace function public.phone_host_mine(p_bit_mark text)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
begin
  if v_hospital is null
     or public.admin_view_hospital_id() is not null
     or exists (select 1 from public.hidden_hospitals x where x.hospital_id = v_hospital) then
    raise exception 'phone host not allowed' using errcode = '42501';
  end if;
  if p_bit_mark !~ '^[0-9a-f]{64}$' then
    raise exception 'bad bit mark' using errcode = '22023';
  end if;
  return not exists (
    select 1 from public.auto_upload_status s
     where s.hospital_id = v_hospital and s.bit_mark is not null and s.bit_mark is distinct from p_bit_mark
  );
end;
$$;

revoke all on function public.phone_host_mine(text) from public, anon, authenticated;
grant execute on function public.phone_host_mine(text) to authenticated;
