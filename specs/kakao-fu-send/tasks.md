# 작업 분할: kakao-fu-send

> Phase 1(TASK-1 · 2 나란히) → Phase 2(TASK-3 → 4). 검토는 마지막 한 번.

## TASK-1: DB
- REQ: REQ-15001, REQ-15002
- AC: AC-15001.1, AC-15001.3, AC-15002.1, AC-15002.2, AC-15002.3, AC-15002.4, AC-15002.5, AC-15002.6
- Files: supabase/migrations/20261215150000_kakao_send.sql, supabase/kakaoSend.rls.test.ts, supabase/kakao*.rls.test.ts
- Tests: supabase/kakaoSend.rls.test.ts
- TDD: required

## TASK-2: 도우미 0.25.0
- REQ: REQ-15003
- AC: AC-15003.1, AC-15003.2, AC-15003.3, AC-15003.4, AC-15003.6, AC-15003.7
- Files: helper/**, src/lib/bridge/versions.ts, src/lib/bridge/*.test.ts
- Tests: helper/tests/kakao-core.dotnet.test.ts, helper/tests/kakao-helper.dotnet.test.ts, helper/tests/Precheck.Core.Tests/Kakao/**
- TDD: required

## TASK-3: 웹 모양 · 저장 · 계산 · 설정 · 기록 · 문서
- REQ: REQ-15001, REQ-15003, REQ-15006
- AC: AC-15001.2, AC-15003.5, AC-15006.1, AC-15006.2
- Files: src/types/**, src/lib/kakao/**, src/lib/storage/kakao*.ts, src/lib/errors*.ts, src/lib/bridge/**, src/lib/patients/**, src/workers/**, src/components/kakao/**, src/components/calendar/**, src/guardrails.test.ts, src/*Docs.test.ts, docs/ADR.md, CLAUDE.md, specs/kakao-alimtalk/**
- Tests: src/lib/kakao/view.test.ts, src/lib/kakao/reply.test.ts, src/lib/storage/kakao.test.ts, src/components/kakao/panes/settings/*.test.tsx, src/guardrails.test.ts, src/kakaoDocs.test.ts
- TDD: required

## TASK-4: 명단 넷의 보내기 칸
- REQ: REQ-15004, REQ-15005
- AC: AC-15004.1, AC-15004.2, AC-15004.3, AC-15004.4, AC-15004.5, AC-15004.6, AC-15005.1, AC-15005.2, AC-15005.3, AC-15005.4
- Files: src/components/patients/**, src/lib/patients/**, src/components/kakao/**, src/types/**, src/lib/demo/**
- Tests: src/lib/patients/kakaoSend.test.ts, src/components/patients/KakaoSendPanel.test.tsx, src/components/patients/*.test.tsx
- TDD: required
