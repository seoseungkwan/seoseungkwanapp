# 작업 분할: 청구메모 처방별 필요 상병

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 시험 자료는 모두 지어낸 값이다

## TASK-1: 규칙 저장 모양과 점검
- REQ: REQ-15201, REQ-15202, REQ-15203, REQ-15204
- AC: AC-15201.1, AC-15201.2, AC-15202.1, AC-15202.2, AC-15202.3, AC-15202.4, AC-15202.5, AC-15202.6, AC-15203.1, AC-15203.3, AC-15204.1
- Files: src/types/sam.ts, src/types/precheck.ts, src/lib/precheck/ownDx.ts, src/lib/precheck/ownDx.test.ts, src/lib/precheck/needFindings.ts, src/lib/precheck/settingsChanged.ts, src/workers/precheck/jobs.ts, src/lib/storage/samSettings.ts, src/lib/storage/samSettings.test.ts
- Tests: src/lib/precheck/ownDx.test.ts, src/lib/storage/samSettings.test.ts
- TDD: required

## TASK-2: 청구 화면의 목록 · 경고 줄 단추
- REQ: REQ-15201, REQ-15203, REQ-15204
- AC: AC-15201.2, AC-15203.1, AC-15203.2, AC-15204.2, AC-15204.3
- Files: src/components/claim/ClaimScreen.tsx, src/components/claim/ClaimScreen.test.tsx, src/components/claim/OwnDxPanel.tsx, src/components/claim/ResultStep.tsx, src/components/claim/rows/OwnDxForm.tsx, src/components/claim/rows/FindingRows.tsx, src/components/claim/rows/VisitDetail.tsx
- Tests: src/components/claim/ClaimScreen.test.tsx
- TDD: required
- 할 일: 목업 승인 대신 사용자 결정(requirements.md 배경)
