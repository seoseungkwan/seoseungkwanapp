# 작업 분할: 수입지출 탭

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 같은 Phase의 TASK는 파일이 겹치지 않아 함께 돌린다.

## TASK-1: 타입과 한도 숫자
- Phase: 1
- REQ: REQ-13503
- Files: src/types/cashbook.ts, docs/ADR.md
- TDD: exempt (타입과 상수만, 움직임 없음. 쓰는 TASK의 시험이 증명한다)

## TASK-2: 표 · 권한 · 저장 모듈
- Phase: 2
- AC: AC-13502.1, AC-13502.2, AC-13502.3, AC-13502.4, AC-13502.5, AC-13503.1, AC-13503.2, AC-13503.3, AC-13503.4, AC-13503.5
- REQ: REQ-13502, REQ-13503
- Files: supabase/migrations/20261214100000_cashbook.sql, supabase/cashbook.rls.test.ts, src/lib/storage/cashbook.ts, src/lib/storage/cashbook.test.ts, src/types/errors.ts, src/lib/errors.ts, src/lib/errors.test.ts
- Tests: supabase/cashbook.rls.test.ts, src/lib/storage/cashbook.test.ts
- TDD: required

## TASK-3: 셈과 엑셀
- Phase: 2
- AC: AC-13504.1, AC-13504.2, AC-13504.3, AC-13504.4, AC-13504.5, AC-13505.1, AC-13505.2, AC-13505.3, AC-13505.4, AC-13506.1, AC-13506.2, AC-13506.3, AC-13506.4, AC-13506.5, AC-13506.6, AC-13507.1, AC-13507.2, AC-13507.3, AC-13507.4, AC-13507.5, AC-13512.1
- REQ: REQ-13504, REQ-13505, REQ-13506, REQ-13507, REQ-13512
- Files: src/lib/cashbook/*
- Tests: src/lib/cashbook/fixed.test.ts, src/lib/cashbook/book.test.ts, src/lib/cashbook/month.test.ts, src/lib/cashbook/care.test.ts, src/lib/cashbook/format.test.ts, src/lib/cashbook/excel.test.ts, src/lib/cashbook/source.test.ts
- TDD: required

## TASK-4: 탭 자리와 막기 · 공용 부품
- Phase: 2
- AC: AC-13501.1, AC-13501.2, AC-13501.3, AC-13501.4, AC-13510.3
- REQ: REQ-13501, REQ-13510
- Files: src/components/shell/*, src/app/(app)/cashbook/*, src/app/(app)/layout.test.tsx, src/app/(app)/tabFrame.test.tsx, src/app/(app)/settings/page.test.tsx, src/app/notFound.test.tsx, src/app/titles.test.tsx, src/components/settings/TabAccessSettings.test.tsx, src/components/settings/TabAccessSettings.tsx, src/components/cashbook/CashbookScreen.tsx, src/components/cashbook/parts/*
- Tests: src/components/cashbook/parts/parts.test.tsx, src/components/shell/cashbookTab.test.tsx, src/components/shell/viewPaths.test.ts, src/components/shell/tabAccess.test.ts
- TDD: required

## TASK-5: 화면 틀 · 자료 훅 · 한눈에 · 처음 열기
- Phase: 3
- AC: AC-13508.1, AC-13508.2, AC-13508.3, AC-13508.4, AC-13508.5, AC-13508.6
- REQ: REQ-13508
- Files: src/components/cashbook/CashbookScreen.tsx, src/components/cashbook/CashbookScreen.test.tsx, src/components/cashbook/useCashbook.ts, src/components/cashbook/useCashbook.test.tsx, src/components/cashbook/home/*
- Tests: src/components/cashbook/CashbookScreen.test.tsx, src/components/cashbook/useCashbook.test.tsx, src/components/cashbook/home/HomeView.test.tsx
- TDD: required

## TASK-6: 장부 · 달마다 나가는 돈 화면
- Phase: 3
- AC: AC-13509.1, AC-13509.2, AC-13509.3, AC-13509.4, AC-13509.5, AC-13510.1, AC-13510.2, AC-13510.3
- REQ: REQ-13509, REQ-13510
- Files: src/components/cashbook/book/*, src/components/cashbook/fixed/*
- Tests: src/components/cashbook/book/BookView.test.tsx, src/components/cashbook/fixed/FixedView.test.tsx
- TDD: required

## TASK-7: 치료별 재료비 화면과 재료 적는 창
- Phase: 3
- AC: AC-13511.1, AC-13511.2, AC-13511.3, AC-13511.4
- REQ: REQ-13511
- Files: src/components/cashbook/care/*
- Tests: src/components/cashbook/care/CareView.test.tsx
- TDD: required

## TASK-8: 잇기와 마무리 고침
- Phase: 4
- AC: AC-13506.7, AC-13508.1, AC-13509.1, AC-13510.2, AC-13511.1, AC-13512.1
- REQ: REQ-13506, REQ-13508, REQ-13509, REQ-13510, REQ-13511, REQ-13512
- Files: src/components/cashbook/**, src/lib/cashbook/*, src/lib/storage/cashbook.ts, src/lib/storage/cashbook.test.ts, src/types/cashbook.ts, supabase/migrations/20261214100000_cashbook.sql, supabase/cashbook.rls.test.ts, src/components/shell/*, src/components/ui/classes.test.ts
- Tests: src/components/cashbook/CashbookScreen.test.tsx, src/lib/cashbook/month.test.ts, src/components/cashbook/home/HomeView.test.tsx, src/components/cashbook/fixed/FixedView.test.tsx, src/components/cashbook/book/BookView.test.tsx
- TDD: required

## TASK-9: 치료 줄 표와 저장
- Phase: 5
- AC: AC-13513.1, AC-13513.5
- REQ: REQ-13513
- Files: src/types/cashbook.ts, supabase/migrations/20261214120000_cashbook_cares.sql, supabase/cashbookCares.rls.test.ts, src/lib/storage/cashbook.ts, src/lib/storage/cashbook.test.ts, src/lib/cashbook/fixture.ts, src/lib/cashbook/*.test.ts, src/components/cashbook/**, docs/ADR.md, docs/mockups/cashbook/*
- Tests: supabase/cashbookCares.rls.test.ts, src/lib/storage/cashbook.test.ts
- TDD: required

## TASK-10: 치료 목록과 셈
- Phase: 5
- AC: AC-13513.2, AC-13513.3, AC-13513.4
- REQ: REQ-13513
- Files: src/lib/cashbook/*
- Tests: src/lib/cashbook/care.test.ts, src/lib/cashbook/excel.test.ts
- TDD: required

## TASK-11: 치료 추가 · 고치기 · 지우기 화면
- Phase: 5
- AC: AC-13513.6, AC-13513.7, AC-13513.8
- REQ: REQ-13513
- Files: src/components/cashbook/**, src/lib/cashbook/*
- Tests: src/components/cashbook/care/CareView.test.tsx, src/components/cashbook/useCashbook.test.tsx, src/components/cashbook/home/HomeView.test.tsx
- TDD: required
