# 작업 분할: phone-memo

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 같은 Phase는 파일이 겹치지 않아 나란히 한다. SQL 실행 · 도우미 판 내기 · 배포는 이 명세 밖이다.
> Phase 3(화면)은 폰 고치기 화면(④-2) 시안 승인 뒤에 한다.

# Phase 1

## TASK-1: 짝 · 글 표와 함수 (SQL)
- REQ: REQ-19101
- Files: supabase/migrations/20261223100000_phone_memo.sql, supabase/phoneMemo.rls.test.ts
- Tests: supabase/phoneMemo.rls.test.ts
- TDD: required

## TASK-2: 잠금 · 서명 · 해시 · 글 모양 · 목록 (순수) + 울타리
- REQ: REQ-19102 (웹 쪽), REQ-19107 (AC-19107.6 · 목록 모양), REQ-19109 (AC-19109.3의 mergeEnds), REQ-19114 (AC-19114.1)
- Files: src/lib/phoneMemo/**, src/types/phoneMemo.ts, eslint.config.mjs, src/guardrails.test.ts
- Tests: src/lib/phoneMemo/crypto.test.ts, src/lib/phoneMemo/messages.test.ts, src/lib/phoneMemo/list.test.ts, src/lib/phoneMemo/merge.test.ts, src/guardrails.test.ts
- TDD: required

## TASK-3: 도우미 짝 명령 · 폰 묶음 검사 · 창 (판 0.32.0)
- REQ: REQ-19102 (도우미 쪽), REQ-19105, REQ-19110, REQ-19111 (AC-19111.3), REQ-19115
- Files: helper/Directory.Build.props, helper/src/Precheck.Core/Phone/**, helper/src/Precheck.Core/Input/**, helper/src/Precheck.Core/Protocol/**, helper/src/Precheck.Core/Bit/**, helper/src/Precheck.Windows/PhonePairWindow.cs, helper/src/Precheck.Windows/ProgressWindow.cs, helper/src/Precheck.Windows/UChartAutomation.cs, helper/src/Precheck.Helper/**, helper/tests/**, helper/README.md, src/lib/bridge/commands.json, src/lib/bridge/protocol.ts, src/lib/bridge/protocol.test.ts, src/lib/bridge/versions.ts, src/lib/bridge/handshake.test.ts, src/types/bridge.ts, src/lib/demo/**
- Tests: helper/tests/phone-core.dotnet.test.ts, src/lib/bridge/protocol.test.ts, src/lib/bridge/handshake.test.ts
- TDD: required

# Phase 2

## TASK-4: PC Worker — 풀기 · 목록 · 고치기 · 폰 묶음 · 멈추기
- REQ: REQ-19107 (AC-19107.1 · .6), REQ-19108 (AC-19108.2), REQ-19109 (AC-19109.3 · .4 · .6 · .7), REQ-19111 (AC-19111.1), REQ-19112 (AC-19112.5)
- Files: src/workers/precheck/**, src/workers/precheck.worker.ts, src/types/precheck.ts, src/components/claim/claimLoad.ts, src/components/claim/claimLoad.test.ts, src/lib/errors.ts, src/types/errors.ts, src/lib/errors.test.ts
- Tests: src/workers/precheck/phone.test.ts, src/components/claim/claimLoad.test.ts
- TDD: required

## TASK-5: 폰 Worker · 열쇠 보관 · 서버 말 · 시계
- REQ: REQ-19103, REQ-19104 (AC-19104.4의 열쇠 넣기), REQ-19109 (AC-19109.2), REQ-19112 (AC-19112.2), REQ-19114 (AC-19114.3 · .4)
- Files: src/workers/phone.worker.ts, src/workers/phone/**, src/workers/phoneClient.ts, src/workers/tick.worker.ts, src/workers/tickClient.ts, src/lib/phoneLink/**
- Tests: src/workers/phone/jobs.test.ts, src/lib/phoneLink/keys.test.ts, src/lib/phoneLink/server.test.ts, src/lib/phoneLink/poll.test.ts
- TDD: required

# Phase 3 (폰 고치기 시안 승인 뒤)

## TASK-6: PC 카드 · 짝짓기 · 이어 주기
- REQ: REQ-19104 (AC-19104.2 · .3 · .5 · .6 · .7), REQ-19107 (AC-19107.1), REQ-19109 (AC-19109.5 PC 쪽), REQ-19111 (AC-19111.1 PC 단추), REQ-19112, REQ-19115 (AC-19115.2)
- Files: src/components/claim/phone/pc/**, src/components/claim/ClaimScreen.tsx, src/components/claim/ClaimScreen.test.tsx, src/components/claim/DateStep.tsx, src/components/claim/DateStep.test.tsx, src/components/claim/ClaimNav.tsx, src/components/claim/flow.ts, src/components/claim/setup/ClaimEntry.tsx, src/components/claim/setup/ClaimEntry.test.tsx, src/components/claim/memo/MemoPanel.tsx
- Tests: src/components/claim/phone/pc/PcPhoneCard.test.tsx, src/components/claim/phone/pc/usePhoneRelay.test.ts
- TDD: required

## TASK-7: 폰 청구 화면 (시안 ①~⑧ · ④-2)
- REQ: REQ-19104 (AC-19104.1 · .4 · .7), REQ-19106, REQ-19107 (AC-19107.2~.5), REQ-19108, REQ-19109 (AC-19109.1 · .2 · .5 · .6), REQ-19111 (AC-19111.2), REQ-19113, REQ-19114 (AC-19114.2)
- Files: src/components/claim/phone/mobile/**, src/components/claim/rows/Phone*.tsx, src/components/claim/rows/ExtraBoxes.tsx, src/components/claim/setup/ClaimEntry.tsx, src/components/claim/setup/ClaimEntry.test.tsx
- Tests: src/components/claim/phone/mobile/PhoneMemo.test.tsx, src/components/claim/rows/PhoneRows.test.tsx, src/components/claim/setup/ClaimEntry.test.tsx
- TDD: required

# Phase 4

## TASK-8: 문서
- REQ: REQ-19101 (결정 기록)
- Files: docs/ADR.md, docs/ARCHITECTURE.md, CLAUDE.md
- Tests: src/guardrails.test.ts
- TDD: exempt

## TASK-9: 다른 기능 시험의 판 · 명령 수 맞추기
- REQ: REQ-19115 (AC-19115.1)
- Files: src/lib/bridge/client.test.ts, extension/src/relay.test.ts, src/lib/bridge/uploadKey.test.ts, helper/tests/input-period.dotnet.test.ts, public/helper-update/latest.json, src/revisitDocs.test.ts, src/sunapShareDocs.test.ts, src/googleLinkDocs.test.ts, src/lib/demo/walk.test.data.ts
- Tests: src/lib/bridge/client.test.ts, extension/src/relay.test.ts, src/lib/bridge/uploadKey.test.ts, src/revisitDocs.test.ts, src/sunapShareDocs.test.ts, src/googleLinkDocs.test.ts, src/lib/demo/walk.test.ts
- TDD: exempt

## TASK-10: 짝 숫자 먼저 잠그기 · 다른 병원 등록 뒤 옛 짝 무효 (검토 고침 R4 · H3)
- REQ: REQ-19101, REQ-19102, REQ-19104, REQ-19105
- Files: supabase/migrations/20261223100000_phone_memo.sql, supabase/phoneMemo.rls.test.ts, src/lib/phoneMemo/crypto.ts, src/lib/phoneMemo/crypto.test.ts, src/lib/phoneLink/**, src/workers/phone/**, src/workers/phone.worker.ts, src/workers/phoneClient.ts, src/components/claim/phone/pc/**, src/components/claim/phone/mobile/**, src/lib/bridge/commands.json, src/lib/bridge/protocol.ts, src/lib/bridge/protocol.test.ts, src/types/bridge.ts, helper/src/Precheck.Core/Phone/**, helper/src/Precheck.Core/Protocol/**, helper/src/Precheck.Helper/**, helper/tests/**
- Tests: supabase/phoneMemo.rls.test.ts, src/lib/phoneMemo/crypto.test.ts, src/lib/phoneLink/server.test.ts, src/lib/phoneLink/keys.test.ts, src/components/claim/phone/pc/usePhoneRelay.test.ts, src/components/claim/phone/mobile/PhoneMemo.test.tsx, src/lib/bridge/protocol.test.ts, helper/tests/phone-core.dotnet.test.ts
- TDD: required
- 완료: AC-19101.1 · AC-19101.5 · AC-19101.11 · AC-19102.1 · AC-19102.5 · AC-19104.4 · AC-19104.5 · AC-19105.1 · AC-19105.5 시험 통과(웹 · 도우미 같은 시험 값)

# Phase 5 (2차: 이름 · 증상 · 상병 · 처방내역 · 비트 메모 바꾸기 · 자동 승인)

## TASK-11: 글 모양 · 내용 해시 · 목록 (순수)
- REQ: REQ-19107 (AC-19107.2 · .7), REQ-19109 (AC-19109.3 해시), REQ-19116 (AC-19116.6의 auto)
- Files: src/lib/phoneMemo/**, src/types/phoneMemo.ts
- Tests: src/lib/phoneMemo/crypto.test.ts, src/lib/phoneMemo/messages.test.ts, src/lib/phoneMemo/list.test.ts
- TDD: required

## TASK-12: 도우미 — 폰 묶음의 바꾸기 · 붙이기 (판 0.32.1)
- REQ: REQ-19105 (AC-19105.3 idle), REQ-19110 (AC-19110.3 · .4), REQ-19115
- Files: helper/Directory.Build.props, helper/src/Precheck.Core/Phone/**, helper/src/Precheck.Core/Input/**, helper/src/Precheck.Windows/**, helper/src/Precheck.Helper/**, helper/tests/**, src/types/bridge.ts, src/lib/bridge/protocol.ts, src/lib/bridge/versions.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/protocol.test.ts, src/lib/bridge/uploadKey.test.ts, src/lib/bridge/client.test.ts, extension/src/relay.test.ts, public/helper-update/latest.json
- Tests: helper/tests/phone-core.dotnet.test.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/protocol.test.ts
- TDD: required

## TASK-13: PC Worker · 이어 주기 — 바꾸기 싣기 · 이름 · 새로 읽기
- REQ: REQ-19107 (AC-19107.2 · .7), REQ-19109 (AC-19109.3 · .6), REQ-19116 (AC-19116.6)
- Files: src/lib/errors.ts, src/lib/errors.test.ts, src/workers/precheck/**, src/types/precheck.ts, src/components/claim/phone/pc/**, src/components/claim/ClaimScreen.tsx, src/components/claim/ClaimScreen.test.tsx, src/components/claim/claimLoad.ts, src/components/claim/claimLoad.test.ts
- Tests: src/workers/precheck/phone.test.ts, src/components/claim/phone/pc/usePhoneRelay.test.ts
- TDD: required

## TASK-14: 폰 화면 — 다 보이기 · 바꾸기 표시 · 자동 승인
- REQ: REQ-19107 (AC-19107.2 · .7 · .8), REQ-19108 (AC-19108.1), REQ-19109 (AC-19109.1 · .5 · .6), REQ-19116
- Files: src/components/claim/phone/mobile/**, src/components/claim/rows/Phone*.tsx, src/components/claim/rows/ExtraBoxes.tsx, src/lib/phoneLink/**, src/workers/phone/**, src/workers/phoneClient.ts, src/components/claim/setup/ClaimEntry.test.tsx
- Tests: src/components/claim/phone/mobile/PhoneMemo.test.tsx, src/components/claim/rows/PhoneRows.test.tsx, src/lib/phoneLink/keys.test.ts
- TDD: required

# Phase 6 (3차: 태블릿 두 칸)

## TASK-15: 태블릿 두 칸 목록
- REQ: REQ-19117
- Files: src/components/claim/phone/mobile/**, src/components/claim/rows/Phone*.tsx, src/components/claim/rows/ExtraBoxes.tsx, src/components/claim/setup/ClaimEntry.tsx, src/components/claim/setup/ClaimEntry.test.tsx, src/lib/errors.ts, src/lib/errors.test.ts, src/types/errors.ts
- Tests: src/components/claim/phone/mobile/PhoneMemo.test.tsx, src/components/claim/rows/PhoneRows.test.tsx, src/components/claim/setup/ClaimEntry.test.tsx, src/lib/errors.test.ts
- TDD: required

# Phase 7 (4차: 폰 · 태블릿 함께)

## TASK-16: 한 PC에 기기 여러 대
- REQ: REQ-19118
- Files: src/lib/phoneLink/**, src/components/claim/phone/**, src/components/claim/ClaimScreen.tsx, src/components/claim/ClaimScreen.test.tsx, src/components/claim/claimLoad.ts, src/components/claim/claimLoad.test.ts, src/types/precheck.ts, src/workers/precheck/**, docs/mockups/phone-memo/**
- Tests: src/lib/phoneLink/keys.test.ts, src/components/claim/phone/pc/usePhoneRelay.test.ts, src/components/claim/phone/pc/PcPhoneCard.test.tsx, src/workers/precheck/phone.test.ts, src/components/claim/claimLoad.test.ts, src/components/claim/phone/mobile/PhoneMemo.test.tsx, src/components/claim/ClaimScreen.test.tsx
- TDD: required

# Phase 8 (5차: 기다림 줄이기)

## TASK-17: 연락하는 동안 자주 묻기
- REQ: REQ-19119
- Files: src/lib/phoneLink/**, src/components/claim/phone/**, src/components/erp/phone/**
- Tests: src/lib/phoneLink/poll.test.ts, src/components/claim/phone/pc/usePhoneRelay.test.ts, src/components/claim/phone/mobile/PhoneMemo.test.tsx, src/components/erp/phone/erpSession.test.ts
- TDD: required

# Phase 9 (6차: 날짜별 · 처방코드별)

## TASK-18: 기간으로 부르기와 처방코드로 거르기
- REQ: REQ-19120, REQ-19121
- Files: src/types/phoneMemo.ts, src/types/precheck.ts, src/lib/phoneMemo/**, src/lib/errors.ts, src/lib/errors.test.ts, src/workers/precheck/**, src/workers/phone/**, src/workers/phoneClient.ts, src/components/claim/phone/**, src/components/claim/rows/Phone*.tsx, src/components/claim/ClaimScreen.tsx, src/components/claim/ClaimScreen.test.tsx, src/components/claim/claimLoad.ts, src/components/claim/claimLoad.test.ts, docs/mockups/phone-memo/**
- Tests: src/lib/phoneMemo/messages.test.ts, src/lib/phoneMemo/list.test.ts, src/lib/phoneMemo/codes.test.ts, src/workers/precheck/phone.test.ts, src/components/claim/phone/pc/usePhoneRelay.test.ts, src/components/claim/phone/mobile/PhoneMemo.test.tsx, src/components/claim/rows/PhoneRows.test.tsx, src/lib/errors.test.ts
- TDD: required

# Phase 10 (7차: 키보드)

## TASK-19: 키보드로 환자 옮기기
- REQ: REQ-19122
- Files: src/components/claim/phone/mobile/**, src/components/claim/rows/Phone*.tsx, src/components/claim/memo/useSplitKeys.ts
- Tests: src/components/claim/phone/mobile/PhoneMemo.test.tsx
- TDD: required

# Phase 11 (8차: 넓은 태블릿은 컴퓨터처럼)

## TASK-20: 컴퓨터 같은 태블릿 화면
- REQ: REQ-19117, REQ-19123
- Files: src/components/claim/phone/mobile/**, src/components/claim/rows/Phone*.tsx, src/components/claim/rows/MemoDetail.tsx, src/components/claim/setup/ClaimEntry.tsx, src/components/claim/setup/ClaimEntry.test.tsx, docs/mockups/phone-memo/**
- Tests: src/components/claim/phone/mobile/PhoneMemo.test.tsx, src/components/claim/setup/ClaimEntry.test.tsx, src/components/claim/rows/MemoDetail.test.tsx
- TDD: required
