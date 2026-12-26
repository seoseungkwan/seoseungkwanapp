# 작업 분할: 의원 보고서 한꺼번에 받기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 쪽 짜기 · PDF 파일 · 이름(순수 함수)
- Step: Phase 1
- REQ: REQ-21602, REQ-21603
- AC: AC-21602.1, AC-21603.2, AC-21603.3
- Files: src/lib/consulting/reportPages.ts, src/lib/consulting/reportFile.ts
- Tests: src/lib/consulting/reportPages.test.ts, src/lib/consulting/reportFile.test.ts
- TDD: required

## TASK-2: 창과 그리기
- Step: Phase 2
- REQ: REQ-21601, REQ-21602, REQ-21603, REQ-21604
- AC: AC-21601.1, AC-21601.2, AC-21601.3, AC-21602.1, AC-21602.2, AC-21602.3, AC-21602.4, AC-21603.1, AC-21604.1, AC-21604.2
- Files: src/components/consulting/report/**, src/components/consulting/provider.tsx, src/lib/storage/consulting.ts, docs/PRD.md, docs/ARCHITECTURE.md
- Tests: src/components/consulting/report/AllReports.test.tsx, src/components/consulting/report/ReportScreen.test.tsx, src/lib/storage/consulting.test.ts
- TDD: required
