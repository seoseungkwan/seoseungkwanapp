-- 저절로 점검 켜고 끄기: 표 sam_check_settings에 칸 morning_check 하나 (spec claim-morning REQ-20706)
--
-- 먼저 20261213200000_sam_check.sql(표 sam_check_settings와 그 정책 · 트리거)이 들어가 있어야 한다.
-- 두 번 실행해도 그대로다(칸은 없을 때만 더한다). 이미 있던 줄은 켜짐(true)이 된다.
-- 관문: 이 파일을 먼저 넣고 그다음 사이트에 올린다. 옛 사이트는 이 칸을 읽지도 쓰지도 않는다.
--
-- 무엇을 왜: 아침에 어제 점검을 저절로 할지. 의원마다 하나이고 그 의원 모든 컴퓨터가 같이 본다. 환자 값은 없다.
-- 권한: 표의 행 정책(승인된 의원 원장의 내 병원 줄만, 관리자 보는 중 쓰기 없음)을 그대로 쓰고, 이 칸의 넣기 · 고치기만 더 준다

alter table public.sam_check_settings add column if not exists morning_check boolean not null default true;
grant insert (morning_check), update (morning_check) on table public.sam_check_settings to authenticated;
