-- 특정내역을 넣을 처방코드: 표 sam_check_settings에 칸 note_codes 하나 (spec dx-input REQ-18501)
--
-- 먼저 20261213200000_sam_check.sql(표 sam_check_settings와 그 정책 · 트리거)이 들어가 있어야 한다.
-- 두 번 실행해도 그대로다(칸은 없을 때만 더하고, 제약은 지우고 다시 만든다). 이미 있던 줄의 다른 칸은 바뀌지 않는다.
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다. 옛 사이트는 이 칸을 읽지도 쓰지도 않는다.
--
-- 무엇을 왜: 의원이 정한 처방코드와 이름 목록([{"code": "도수", "name": "도수치료"}]). 환자 값 · 특정내역 글은 없다
-- (앱 lib/storage/claimNoteCodes.ts가 코드와 이름 모양만 보낸다). DB는 종류 · 크기만 본다.
-- 권한: 표의 행 정책(승인된 의원 원장의 내 병원 줄만, 관리자 보는 중 쓰기 없음)을 그대로 쓰고, 이 칸의 넣기 · 고치기만 더 준다

alter table public.sam_check_settings add column if not exists note_codes jsonb not null default '[]';
alter table public.sam_check_settings drop constraint if exists sam_check_settings_note_codes_ok;
alter table public.sam_check_settings add constraint sam_check_settings_note_codes_ok check (
  (jsonb_typeof(note_codes) = 'array' and octet_length(note_codes::text) <= 40000) is true);
grant insert (note_codes), update (note_codes) on table public.sam_check_settings to authenticated;
