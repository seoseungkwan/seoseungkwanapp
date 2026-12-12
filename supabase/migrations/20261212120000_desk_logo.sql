-- 데스크도 자기 병원 로고를 읽는다 (spec header-logo REQ-12602, ADR-033 덧붙임).
-- 앱 왼쪽 위에 병원 로고를 보이려고 비공개 바구니 clinic-logos의 읽기 정책 하나를 더한다. 앞 migration: 20261119000000_clinic_profile.sql.
-- 데스크가 아니면 my_desk_hospital_id()가 null이라 아무 파일과도 같지 않다. 올리기 · 고치기 · 지우기는 지금처럼 원장만이다.
-- 두 번 실행해도 된다(정책을 지우고 다시 만든다). 표 · 칸 · 함수 · 다른 정책 · 저장된 파일은 건드리지 않는다
drop policy if exists "데스크 병원 로고 읽기" on storage.objects;
create policy "데스크 병원 로고 읽기" on storage.objects
  for select to authenticated
  using (bucket_id = 'clinic-logos' and (storage.foldername(name))[1] = (select public.my_desk_hospital_id())::text);
