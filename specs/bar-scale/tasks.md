# 작업: 막대 길이 기준 맞추기

Phase 1 — TASK-1 ∥ TASK-2 ∥ TASK-3 ∥ TASK-4 (파일이 겹치지 않음)

## TASK-1: 원장님별 탭 비율 막대 0~100%
- REQ: REQ-5701 (AC-5701.1, AC-5701.2)
- Files: src/components/stats/sections/DoctorRxSection.tsx, src/components/stats/sections/DoctorRxSection.test.tsx
- Tests: src/components/stats/sections/DoctorRxSection.test.tsx
- TDD: required

## TASK-2: 나머지 줄도 끝값에
- REQ: REQ-5702 (AC-5702.1, AC-5702.2, AC-5702.3, AC-5702.4)
- Files: src/lib/analytics/patientMix.ts, src/lib/analytics/patientMix.test.ts, src/components/stats/sections/PatientMixSection.test.tsx, src/components/stats/sections/PatientValueSection.tsx, src/components/stats/sections/PatientValueSection.test.tsx, src/components/stats/revenueView.ts, src/components/stats/revenueView.test.ts, src/components/charts/RankedBars.tsx, src/components/charts/RankedBars.test.tsx, docs/UI_GUIDE.md
- Tests: src/lib/analytics/patientMix.test.ts, src/components/stats/sections/PatientMixSection.test.tsx, src/components/stats/sections/PatientValueSection.test.tsx, src/components/stats/revenueView.test.ts, src/components/charts/RankedBars.test.tsx
- TDD: required

## TASK-3: 의사랑·의원 비교·입지 분석 막대
- REQ: REQ-5701 (AC-5701.3, AC-5701.4, AC-5701.5), REQ-5702 (AC-5702.5)
- Files: src/components/stats/uisarang/UisAgeSection.tsx, src/components/stats/uisarang/UisAgeSection.test.tsx, src/components/admin/compare/statsInput.ts, src/components/admin/compare/statsInput.test.ts, src/components/location/detail/people/PeopleSection.tsx, src/components/location/detail/people/people.test.tsx
- Tests: src/components/stats/uisarang/UisAgeSection.test.tsx, src/components/admin/compare/statsInput.test.ts, src/components/location/detail/people/people.test.tsx
- TDD: required

## TASK-4: 0 칸 막대 없음 · 주사치료 현황 쌓은 막대·막대 그래프
- REQ: REQ-5703 (AC-5703.1, AC-5703.2, AC-5703.3)
- Files: src/components/charts/StackedBarChart.tsx, src/components/charts/StackedBarChart.test.tsx, src/components/stats/report/injWeekText.ts, src/components/stats/report/injWeekText.test.ts, src/components/stats/report/InjWeekPaper.tsx, src/components/stats/report/InjWeekPaper.test.tsx
- Tests: src/components/charts/StackedBarChart.test.tsx, src/components/stats/report/injWeekText.test.ts, src/components/stats/report/InjWeekPaper.test.tsx
- TDD: required
