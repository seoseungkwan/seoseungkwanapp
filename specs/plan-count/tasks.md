# 작업 분할: 환자 탭 예정 인원 · 정기 주사 정하기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 시험 자료는 모두 지어낸 값이다. 실제 환자 파일·비트 자료를 시험에 넣지 않는다.
> Phase 1: TASK-1 → Phase 2(함께): TASK-2 · TASK-3 · TASK-4 → Phase 3: TASK-5 · TASK-6

## TASK-1: 함께 쓰는 모양과 정기 주사 값
- REQ: REQ-14901
- AC: AC-14901.1, AC-14901.2, AC-14901.3, AC-14901.4
- Files: src/types/patients.ts, src/lib/patients/injections.ts, src/lib/patients/injections.test.ts
- Tests: src/lib/patients/injections.test.ts
- TDD: required
- 할 일: design.md 1 · 5. 메시지와 화면이 주고받는 모양을 여기서 정한다. `wordsOf`도 여기(낱말 정규식은 2와 같은 규칙)

## TASK-2: 낱말 · 이어 읽기 · 세기 · Worker
- REQ: REQ-14902, REQ-14904, REQ-14905, REQ-14906
- AC: AC-14902.1, AC-14902.2, AC-14902.3, AC-14902.4, AC-14904.1, AC-14904.2, AC-14904.3, AC-14905.1, AC-14905.2, AC-14905.4, AC-14906.1, AC-14906.2, AC-14906.3, AC-14906.4, AC-14906.5, AC-14906.6
- Files: src/types/patients.ts, src/lib/patients/injections.ts, src/lib/patients/injections.test.ts, src/lib/patients/followup.ts, src/lib/patients/followupWords.test.ts, src/lib/patients/nextOrder.ts, src/lib/patients/nextOrder.test.ts, src/lib/patients/nextOrderWords.test.ts, src/lib/patients/recall.ts, src/lib/patients/recall.test.ts, src/lib/patients/recallAsked.test.ts, src/lib/patients/expect.ts, src/lib/patients/expect.test.ts, src/workers/patients/**
- Tests: src/lib/patients/nextOrderWords.test.ts, src/lib/patients/recallAsked.test.ts, src/lib/patients/expect.test.ts, src/workers/patients/planCount.test.ts
- TDD: required
- 할 일: design.md 2 · 3 · 4 · 5. 원본 견줌(golden) 시험은 고치지 않는다

## TASK-3: 저장과 정기 주사 정하기 칸
- REQ: REQ-14903, REQ-14908
- AC: AC-14903.1, AC-14903.2, AC-14903.3, AC-14903.4, AC-14903.5, AC-14908.1, AC-14908.2, AC-14908.3, AC-14908.4
- Files: supabase/migrations/20261214500000_injection_settings.sql, supabase/injectionSettings.rls.test.ts, supabase/*.test.ts, src/lib/storage/injectionSettings.ts, src/lib/storage/injectionSettings.test.ts, src/components/patients/useInjectionSettings.ts, src/components/patients/useInjectionSettings.test.ts, src/components/patients/InjectionPanel.tsx, src/components/patients/InjectionPanel.test.tsx, src/components/patients/InjectionCodeFinder.tsx, src/components/patients/InjectionCodeFinder.test.tsx, src/lib/errors.ts, src/lib/errors.test.ts, src/lib/demo/packs/people/**, docs/ADR.md
- Tests: supabase/injectionSettings.rls.test.ts, src/lib/storage/injectionSettings.test.ts, src/components/patients/useInjectionSettings.test.ts, src/components/patients/InjectionPanel.test.tsx
- TDD: required
- 할 일: design.md 6 · 7. 시안 `?s=inj` · `?s=find`의 글자 그대로

## TASK-4: 예정 인원 화면
- REQ: REQ-14907
- AC: AC-14907.2, AC-14907.3, AC-14907.4, AC-14907.5, AC-14907.6
- Files: src/components/patients/PlanCountTool.tsx, src/components/patients/PlanCountTool.test.tsx, src/components/patients/PlanCalendar.tsx, src/components/patients/PlanPairs.tsx, src/components/patients/PlanPicker.tsx, src/components/patients/planCount.ts, src/components/patients/planCount.test.ts, src/lib/analytics/holidays.ts, src/lib/analytics/holidays.test.ts
- Tests: src/components/patients/planCount.test.ts, src/components/patients/PlanCountTool.test.tsx
- TDD: required
- 할 일: design.md 7. 시안 `?s=day` · `week` · `month`의 글자와 모양 그대로

## TASK-5: 리비짓 저절로 넣기도 같은 주사로
- REQ: REQ-14904
- AC: AC-14904.4
- Files: src/types/revisit.ts, src/workers/revisit/**, src/components/revisit/**, src/lib/revisit/**
- Tests: src/workers/revisit/handler.test.ts, src/components/revisit/run/runRevisit.test.ts
- TDD: required
- 할 일: Worker `plan`에 정한 주사를 싣는다. 못 읽으면 그 번 넣기를 멈춘다

## TASK-6: 환자 탭에 잇기
- REQ: REQ-14905, REQ-14907, REQ-14909
- AC: AC-14905.3, AC-14907.1, AC-14909.1, AC-14909.2
- Files: src/components/patients/**, src/components/common/Icon.tsx, src/components/common/Icon.test.tsx, src/components/demo/**, src/lib/demo/**, src/app/**, docs/ADR.md, docs/**, src/types/patients.ts, src/workers/patients/**
- Tests: src/components/patients/usePatientsWorker.test.ts, src/components/patients/PatientsScreen.test.tsx
- TDD: required
- 할 일: `usePatientsWorker`(past · expect · injections) · `PatientsScreen` · `PatientsEntry` · `tools.ts` · `FollowupTool`(기간 정해 열기 · 뒤 읽기 줄) · 도구 설명 글의 주사 이름
