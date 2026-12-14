-- 이 PC 비트가 이 병원 것인지 묻는 함수 하나 (spec dash-save REQ-13701, design.md 1절)
--
-- 실행: 20261124010000_admin_sync.sql(올림 상태 표 auto_upload_status) 뒤에 한 번. 두 번 돌려도 그대로다(create or replace).
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다(없으면 대시보드가 날 줄을 저장하지 않을 뿐, 화면은 지금 그대로다).
-- 안 건드리는 것: 표 · 칸 · 권한 · 정책 · 저장된 줄 · 다른 함수.
--
-- 무엇을 왜: 대시보드가 비트에서 읽은 날 숫자를 서버에 저장하기 전에, 그 비트가 이 병원에 묶인 비트인지 먼저 묻는다(다른 병원 PC에서 로그인했을 때
-- 숫자가 섞이지 않게). claim_auto_upload는 같은 것을 보지만 올리기 자리를 7분 잡고 오류 번호를 적으므로 묻기만 하는 함수를 따로 둔다.
-- 답은 참 · 거짓뿐이다. 묶인 표시 글자는 돌려주지 않는다. 올림 상태 줄이 없는 병원(저절로 올리기가 한 번도 안 돎)은 거짓이다.
--
-- 되돌리기: 사이트를 먼저 되돌린 뒤 drop function public.is_my_bit(text);

create or replace function public.is_my_bit(p_bit_mark text)
returns boolean language sql stable security definer set search_path = ''
as $$
  -- my_hospital_id()는 승인된 원장에게만 병원을 준다(데스크 · 승인 전 · 거절은 null). 다른 의원을 보는 중이면 늘 거짓
  select exists (
    select 1
      from public.auto_upload_status s
     where s.hospital_id = public.my_hospital_id()
       and public.admin_view_hospital_id() is null
       and s.bit_mark is not distinct from p_bit_mark
  )
$$;

revoke all on function public.is_my_bit(text) from public, anon, authenticated;
grant execute on function public.is_my_bit(text) to authenticated;
