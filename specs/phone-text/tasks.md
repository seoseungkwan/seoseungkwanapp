# 작업 분할: 폰 · 태블릿에서 깨지는 글자 고치기, 보고서 하나로

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 컨설팅 화면 접기 · 표 · 달력
- Step: Phase 1
- REQ: REQ-21701, REQ-21702
- AC: AC-21701.1, AC-21701.2, AC-21701.3, AC-21701.4, AC-21701.5, AC-21702.1, AC-21702.2, AC-21702.3
- Files: src/components/consulting/**, src/components/preview/FormattedMetricCard.tsx, docs/UI_GUIDE.md
- Tests: src/components/consulting/phone.test.tsx
- TDD: required

## TASK-2: 보고서 하나로
- Step: Phase 2
- REQ: REQ-21703
- AC: AC-21703.1, AC-21703.2, AC-21703.3, AC-21703.4
- Files: src/components/consulting/report/**, src/lib/consulting/report.ts, src/lib/consulting/timeline.ts, specs/consulting/**, docs/**
- Tests: src/components/consulting/report/ReportScreen.test.tsx, src/lib/consulting/report.test.ts
- TDD: required

## TASK-3: 다른 탭 칸 접기 · 넘치는 글
- Step: Phase 3
- REQ: REQ-21704
- AC: AC-21704.1, AC-21704.2, AC-21704.3, AC-21704.4, AC-21704.5, AC-21704.6, AC-21704.7, AC-21704.8, AC-21704.9, AC-21704.10, AC-21704.11, AC-21704.12, AC-21704.13, AC-21704.14
- Files: src/components/**, src/app/phoneText.test.tsx, src/app/globals.css, docs/UI_GUIDE.md
- Tests: src/app/phoneText.test.tsx, src/components/stats/board/viz/chartWidth.test.tsx, src/components/mediai/AskView.test.tsx
- TDD: required
