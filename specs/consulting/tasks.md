# 작업 분할: 컨설팅 탭

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 같은 Phase의 TASK는 파일이 겹치지 않아 함께 돌린다.

## TASK-1: 표·바구니·읽기 함수와 권한 시험
- Phase: 1
- AC: AC-13202.1, AC-13202.2, AC-13202.3, AC-13202.4, AC-13202.5, AC-13203.1, AC-13203.2, AC-13203.3, AC-13203.4, AC-13203.5
- REQ: REQ-13202, REQ-13203
- Files: supabase/migrations/20261213300000_consulting.sql, supabase/consulting.rls.test.ts
- Tests: supabase/consulting.rls.test.ts
- TDD: required

## TASK-2: 타입·읽기·저장 모듈·오류 번호
- Phase: 1
- AC: AC-13204.1, AC-13204.2, AC-13204.3, AC-13204.4, AC-13204.5
- REQ: REQ-13204
- Files: src/types/consulting.ts, src/types/errors.ts, src/lib/errors.ts, src/lib/errors.test.ts, src/lib/storage/consulting.ts, src/lib/storage/consulting.test.ts, src/lib/storage/consultingNotes.ts, src/lib/storage/consultingNotes.test.ts, src/lib/storage/consultingFiles.ts, src/lib/storage/consultingFiles.test.ts
- Tests: src/lib/errors.test.ts, src/lib/storage/consulting.test.ts, src/lib/storage/consultingNotes.test.ts, src/lib/storage/consultingFiles.test.ts
- TDD: required

## TASK-3: 탭·문지기·주소 아홉·왼쪽 메뉴
- Phase: 1
- AC: AC-13201.1, AC-13201.2, AC-13201.3, AC-13201.4
- REQ: REQ-13201
- Files: src/lib/auth/gate.ts, src/lib/auth/gate.test.ts, src/middleware.test.ts, src/components/shell/*, src/lib/supabase/viewKey.ts, src/lib/supabase/viewKey.test.ts, src/app/(app)/consulting/**, src/app/(app)/tabFrame.test.tsx, src/app/notFound.test.tsx, src/app/titles.test.tsx, src/components/consulting/ConsultingNav.tsx, src/components/consulting/ConsultingNav.test.tsx, src/components/consulting/ConsultingFrame.tsx, src/components/consulting/*/*Screen.tsx, src/components/ui/classes.test.ts
- Tests: src/lib/auth/gate.test.ts, src/components/shell/shell.test.tsx, src/lib/supabase/viewKey.test.ts, src/app/(app)/consulting/page.test.tsx, src/app/(app)/tabFrame.test.tsx, src/app/titles.test.tsx, src/app/notFound.test.tsx, src/components/consulting/ConsultingNav.test.tsx
- TDD: required

## TASK-4: 기간·지표·매출 나눠 보기
- Phase: 2
- AC: AC-13205.1, AC-13205.2, AC-13205.3, AC-13205.4, AC-13206.1, AC-13206.2, AC-13206.3, AC-13206.4
- REQ: REQ-13205, REQ-13206
- Files: src/lib/consulting/period.ts, src/lib/consulting/period.test.ts, src/lib/consulting/metrics.ts, src/lib/consulting/metrics.test.ts, src/lib/consulting/decompose.ts, src/lib/consulting/decompose.test.ts, src/lib/consulting/fixtures.ts, src/lib/consulting/source.test.ts
- Tests: src/lib/consulting/period.test.ts, src/lib/consulting/metrics.test.ts, src/lib/consulting/decompose.test.ts, src/lib/consulting/source.test.ts
- TDD: required

## TASK-5: 이상 신호·상태·예상
- Phase: 3
- AC: AC-13207.1, AC-13207.2, AC-13207.3, AC-13207.4, AC-13207.5, AC-13207.6, AC-13208.1, AC-13208.2, AC-13208.3, AC-13208.4
- REQ: REQ-13207, REQ-13208
- Files: src/lib/consulting/signals.ts, src/lib/consulting/signals.test.ts, src/lib/consulting/forecast.ts, src/lib/consulting/forecast.test.ts
- Tests: src/lib/consulting/signals.test.ts, src/lib/consulting/forecast.test.ts
- TDD: required

## TASK-6: 공용 틀 — 자료 기억·의원 자료·부품
- Phase: 4
- AC: AC-13209.1, AC-13209.2, AC-13209.3, AC-13209.4, AC-13209.5, AC-13217.6
- REQ: REQ-13209, REQ-13217
- Files: src/components/consulting/provider.tsx, src/components/consulting/provider.test.tsx, src/components/consulting/useClinicBoard.ts, src/components/consulting/useClinicBoard.test.tsx, src/components/consulting/BoardCards.tsx, src/components/consulting/BoardCards.test.tsx, src/components/consulting/parts/*, src/components/consulting/ConsultingFrame.tsx, src/components/consulting/ConsultingFrame.test.tsx, src/components/consulting/ConsultingNav.tsx, src/components/consulting/ConsultingNav.test.tsx, src/app/(app)/consulting/layout.tsx, src/components/ui/classes.test.ts
- Tests: src/components/consulting/provider.test.tsx, src/components/consulting/useClinicBoard.test.tsx, src/components/consulting/BoardCards.test.tsx, src/components/consulting/ConsultingFrame.test.tsx, src/components/consulting/parts/parts.test.tsx
- TDD: required

## TASK-7: 종합상황실
- Phase: 5
- AC: AC-13210.1, AC-13210.2, AC-13210.3, AC-13210.4, AC-13210.5, AC-13210.6
- REQ: REQ-13210
- Files: src/components/consulting/situation/*, src/lib/consulting/situation.ts, src/lib/consulting/situation.test.ts
- Tests: src/lib/consulting/situation.test.ts, src/components/consulting/situation/SituationScreen.test.tsx
- TDD: required

## TASK-8: 병원 정밀분석과 더 깊은 분석(배치·휴무·성장 단계·막히는 곳)
- Phase: 5
- AC: AC-13211.1, AC-13211.2, AC-13211.3, AC-13211.4, AC-13211.5, AC-13211.6, AC-13221.1, AC-13221.2, AC-13221.3, AC-13221.5
- REQ: REQ-13211, REQ-13221
- Files: src/components/consulting/analysis/*, src/lib/consulting/staffing.ts, src/lib/consulting/staffing.test.ts, src/lib/consulting/absence.ts, src/lib/consulting/absence.test.ts, src/lib/consulting/stage.ts, src/lib/consulting/stage.test.ts
- Tests: src/components/consulting/analysis/AnalysisScreen.test.tsx, src/lib/consulting/staffing.test.ts, src/lib/consulting/absence.test.ts, src/lib/consulting/stage.test.ts
- TDD: required

## TASK-9: 업무관리(달력·타임라인·과제·파일·의원 정보와 비용·방문 전 한 장)
- Phase: 5
- AC: AC-13217.1, AC-13217.2, AC-13217.3, AC-13217.4, AC-13217.5, AC-13217.7, AC-13217.8
- REQ: REQ-13217
- Files: src/components/consulting/work/*, src/lib/consulting/brief.ts, src/lib/consulting/brief.test.ts, src/lib/consulting/timeline.ts, src/lib/consulting/timeline.test.ts
- Tests: src/components/consulting/work/WorkScreen.test.tsx, src/components/consulting/work/forms.test.tsx, src/lib/consulting/brief.test.ts, src/lib/consulting/timeline.test.ts
- TDD: required

## TASK-10: 환자 진료 과정
- Phase: 6
- AC: AC-13212.1, AC-13212.2, AC-13212.3, AC-13212.4, AC-13212.5, AC-13212.6
- REQ: REQ-13212
- Files: src/components/consulting/journey/*, src/lib/consulting/journey.ts, src/lib/consulting/journey.test.ts
- Tests: src/lib/consulting/journey.test.ts, src/components/consulting/journey/JourneyScreen.test.tsx
- TDD: required

## TASK-11: 경영 시뮬레이터
- Phase: 6
- AC: AC-13215.1, AC-13215.2, AC-13215.3, AC-13215.4, AC-13215.5, AC-13215.6, AC-13215.7
- REQ: REQ-13215
- Files: src/components/consulting/simulator/*, src/lib/consulting/simulate.ts, src/lib/consulting/simulate.test.ts, src/lib/consulting/levers.ts
- Tests: src/lib/consulting/simulate.test.ts, src/components/consulting/simulator/SimulatorScreen.test.tsx
- TDD: required

## TASK-12: 의원 벤치마킹과 개선 로드맵
- Phase: 6
- AC: AC-13216.1, AC-13216.2, AC-13216.3, AC-13216.4, AC-13216.5, AC-13221.4
- REQ: REQ-13216, REQ-13221
- Files: src/components/consulting/benchmark/*, src/lib/consulting/benchmark.ts, src/lib/consulting/benchmark.test.ts, src/lib/consulting/roadmap.ts, src/lib/consulting/roadmap.test.ts
- Tests: src/lib/consulting/benchmark.test.ts, src/lib/consulting/roadmap.test.ts, src/components/consulting/benchmark/BenchmarkScreen.test.tsx
- TDD: required

## TASK-13: 원장님 미팅 모드와 같은 조건 비교
- Phase: 7
- AC: AC-13213.1, AC-13213.2, AC-13213.3, AC-13213.4, AC-13213.5, AC-13213.6, AC-13214.1, AC-13214.2, AC-13214.3, AC-13214.4
- REQ: REQ-13213, REQ-13214
- Files: src/components/consulting/meeting/*, src/lib/consulting/standardize.ts, src/lib/consulting/standardize.test.ts, src/lib/consulting/meeting.ts, src/lib/consulting/meeting.test.ts
- Tests: src/lib/consulting/standardize.test.ts, src/lib/consulting/meeting.test.ts, src/components/consulting/meeting/MeetingScreen.test.tsx
- TDD: required

## TASK-14: 성과관리
- Phase: 7
- AC: AC-13218.1, AC-13218.2, AC-13218.3, AC-13218.4, AC-13218.5
- REQ: REQ-13218
- Files: src/components/consulting/outcome/*, src/lib/consulting/outcome.ts, src/lib/consulting/outcome.test.ts
- Tests: src/lib/consulting/outcome.test.ts, src/components/consulting/outcome/OutcomeScreen.test.tsx
- TDD: required

## TASK-15: 보고서(규칙으로 만들기·고치기·저장·인쇄)
- Phase: 8
- AC: AC-13219.1, AC-13219.2, AC-13219.3, AC-13219.4, AC-13219.5
- REQ: REQ-13219
- Files: src/components/consulting/report/*, src/lib/consulting/report.ts, src/lib/consulting/report.test.ts
- Tests: src/lib/consulting/report.test.ts, src/components/consulting/report/ReportScreen.test.tsx
- TDD: required

## TASK-16: AI 글 경로
- Phase: 9
- AC: AC-13220.1, AC-13220.2, AC-13220.3, AC-13220.4, AC-13220.5
- REQ: REQ-13220
- Files: src/app/api/ai/consulting/*, src/lib/ai/consulting/*, src/lib/ai/boundary.test.ts, src/components/consulting/report/*
- Tests: src/app/api/ai/consulting/route.test.ts, src/app/api/ai/consulting/generate.test.ts, src/lib/ai/consulting/consulting.test.ts, src/components/consulting/report/aiClient.test.ts
- TDD: required

## TASK-17: 문서·모양 목록·마지막 손질
- Phase: 10
- AC: AC-13222.1
- REQ: REQ-13222
- Files: docs/ADR.md, docs/ARCHITECTURE.md, docs/UI_GUIDE.md, docs/PRD.md, CLAUDE.md, plan.md, src/consulting.docs.test.ts, src/components/consulting/**, src/lib/consulting/**, src/lib/storage/consulting*.ts, src/components/ui/classes.test.ts, src/app/(app)/consulting/**, src/app/boardPrint.test.ts, src/app/globals.css
- Tests: src/consulting.docs.test.ts, src/components/ui/classes.test.ts
- TDD: required
