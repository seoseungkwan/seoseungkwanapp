-- 청구 안 보는 규칙: 표 sam_check_settings에 칸 hidden_rules 하나 (spec claim-easy REQ-15301)
--
-- 먼저 20261213200000_sam_check.sql(표 sam_check_settings와 그 정책 · 트리거)이 들어가 있어야 한다.
-- 두 번 실행해도 그대로다(칸은 없을 때만 더하고, 제약은 지우고 다시 만든다). 이미 있던 줄의 짝 · 깎인 처방은 바뀌지 않는다.
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다. 옛 사이트는 이 칸을 읽지도 쓰지도 않는다.
--
-- 무엇을 왜: 의원이 점검 결과 화면에서 감춘 규칙 번호 목록(["IJ-05", "상병:xr-knee"]). 환자 값은 없다
-- (앱 lib/storage/claimRuleHide.ts가 규칙 번호 모양만 보낸다). DB는 종류 · 크기만 본다.
-- 권한: 표의 행 정책(승인된 의원 원장의 내 병원 줄만, 관리자 보는 중 쓰기 없음)을 그대로 쓰고, 이 칸의 넣기 · 고치기만 더 준다

alter table public.sam_check_settings add column if not exists hidden_rules jsonb not null default '[]';
alter table public.sam_check_settings drop constraint if exists sam_check_settings_hidden_ok;
alter table public.sam_check_settings add constraint sam_check_settings_hidden_ok check (
  (jsonb_typeof(hidden_rules) = 'array' and octet_length(hidden_rules::text) <= 40000) is true);
grant insert (hidden_rules), update (hidden_rules) on table public.sam_check_settings to authenticated;
