# 작업 분할: phone-erp

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`, `- Tests:`, `- TDD: required|exempt`. 도우미 판 내기 · 배포는 이 명세 밖이다.

# Phase 1

## TASK-1: 글 모양 · 서명 · 폰 Worker · 오류 번호 · 결정 기록
- REQ: REQ-19402 (AC-19402.4 · .6), REQ-19403 (AC-19403.2), REQ-19406 (AC-19406.3 · .4)
- Files: src/types/phoneMemo.ts, src/types/errors.ts, src/lib/phoneMemo/**, src/workers/phone/**, src/workers/phoneClient.ts, src/workers/phoneClient.test.ts, src/lib/errors.ts, src/lib/errors.test.ts, docs/ADR.md, docs/ARCHITECTURE.md, docs/mockups/phone-erp/**, CLAUDE.md
- Tests: src/lib/phoneMemo/messages.test.ts, src/lib/phoneMemo/crypto.test.ts, src/workers/phone/jobs.test.ts
- TDD: required

# Phase 2

## TASK-2: 도우미 0.33.0 — 승인 확인 · 저절로 채우기 · 진행 · 멈추기
- REQ: REQ-19403 (AC-19403.4 · .5), REQ-19404, REQ-19406 (AC-19406.2 · .3)
- Files: helper/**, erp-fill/**, scripts/buildErpFill.test.ts, scripts/build-erp-fill.mjs, src/lib/bridge/**, src/types/bridge.ts, src/lib/demo/**, extension/src/**
- Tests: helper/tests/phone-erp.dotnet.test.ts, erp-fill/src/phone.test.ts, src/lib/bridge/protocol.test.ts, src/lib/bridge/handshake.test.ts
- TDD: required

## TASK-3: 폰 화면
- REQ: REQ-19401, REQ-19402, REQ-19403 (AC-19403.1), REQ-19405 (AC-19405.1~.6)
- Files: src/components/erp/phone/**, src/components/erp/ErpScreen.tsx, src/components/erp/ErpScreen.test.tsx, src/components/erp/source.test.ts, src/components/claim/phone/mobile/**
- Tests: src/components/erp/phone/numbers.test.ts, src/components/erp/phone/erpSession.test.ts, src/components/erp/phone/PhoneErp.test.tsx, src/components/erp/ErpScreen.test.tsx
- TDD: required

# Phase 3

## TASK-4: PC 청구 탭이 받아 시키기
- REQ: REQ-19402 (AC-19402.4 · .5), REQ-19403 (AC-19403.3 · .6), REQ-19405 (AC-19405.2 · .7), REQ-19406 (AC-19406.1)
- Files: src/components/claim/**, src/components/erp/phone/**, src/workers/precheck/**, src/types/precheck.ts, src/guardrails.test.ts, eslint.config.mjs, src/googleLinkDocs.test.ts, src/revisitDocs.test.ts, src/sunapShareDocs.test.ts
- Tests: src/components/claim/phone/pc/erpRelay.test.ts, src/components/claim/phone/pc/usePhoneRelay.test.ts, src/components/claim/phone/pc/PcPhoneCard.test.tsx, src/workers/precheck/phone.test.ts
- TDD: required
