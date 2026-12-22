-- 특정내역 문구: sam_check_settings.note_codes 크기 한도를 40,000 → 160,000바이트로 넓힌다 (spec dx-input REQ-18511)
--
-- 먼저 20261222180000_claim_note_codes.sql(칸 note_codes)이 들어가 있어야 한다. 두 번 실행해도 그대로다. 저장된 값은 바뀌지 않는다.
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다. 옛 사이트는 문구 칸(tpl)을 읽지 않는다.
--
-- 무엇을 왜: 처방마다 의원이 정한 문구 틀(tpl, 350자까지)이 함께 든다: {"code": "도수", "name": "도수치료", "tpl": "{한글부위} 통증으로 …"}.
-- 100개 × 350자(한글 3바이트)면 40,000바이트를 넘는다. 환자 값은 없다(틀 글만. 환자마다 만든 글은 그 PC 도우미에만 있다).
-- 권한 · 행 정책은 바꾸지 않는다

alter table public.sam_check_settings drop constraint if exists sam_check_settings_note_codes_ok;
alter table public.sam_check_settings add constraint sam_check_settings_note_codes_ok check (
  (jsonb_typeof(note_codes) = 'array' and octet_length(note_codes::text) <= 160000) is true);
