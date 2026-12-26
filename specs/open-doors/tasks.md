# 작업 분할: 가입 안 한 사람에게 새는 문 막기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 모든 표 · 함수 · 바구니를 훑는 시험과 AI 리포트 틈
- Step: Phase 1
- REQ: REQ-22001, REQ-22002, REQ-22003
- AC: AC-22001.1, AC-22001.2, AC-22001.3, AC-22001.4, AC-22002.1, AC-22002.2, AC-22003.1
- Files: supabase/migrations/20261227060000_open_doors.sql, supabase/aiReport.rls.test.ts, docs/ADR.md, docs/ARCHITECTURE.md
- Tests: supabase/doors.rls.test.ts
- TDD: required

## TASK-2: 사이트 주소 · 머리글 · 뼈대 판
- Step: Phase 1
- REQ: REQ-22004
- AC: AC-22004.1, AC-22004.2, AC-22004.3, AC-22004.4
- Files: next.config.ts, package.json, package-lock.json, src/*-headers.test.ts, docs/ADR.md
- Tests: src/app/doors.test.ts
- TDD: required
