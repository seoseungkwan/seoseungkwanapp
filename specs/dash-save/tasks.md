# 작업 분할: 대시보드가 비트를 읽으면 오늘 것까지 서버에 저장

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 차례: TASK-1 → TASK-2 → TASK-3 → TASK-4 (SQL 먼저 넣고 배포. 도우미 · 확장 없음).
> 첫 판의 `20261214110000_is_my_bit.sql` · `isMyBit.rls.test.ts` · `isMyBit()`는 운영에 넣기 전에 지우고 TASK-1의 표와 함수로 바꾼다.

Phase 1 — TASK-1
Phase 2 — TASK-2
Phase 3 — TASK-3
Phase 4 — TASK-4

## TASK-1: 대시보드 날 줄 표와 저장 함수
- REQ: REQ-13701
- AC: AC-13701.1, AC-13701.2, AC-13701.3, AC-13701.4, AC-13701.5
- Files: supabase/migrations/20261214110000_dash_days.sql, supabase/dashDays.rls.test.ts
- Tests: supabase/dashDays.rls.test.ts
- TDD: required

## TASK-2: 비트를 읽은 대시보드가 날 줄을 저장
- REQ: REQ-13702
- AC: AC-13702.1, AC-13702.2, AC-13702.3, AC-13702.4, AC-13702.5
- Files: src/lib/autoUpload/bitMark.ts, src/lib/autoUpload/bitMark.test.ts, src/components/autoUpload/runUpload.ts, src/lib/storage/autoUpload.ts, src/lib/storage/autoUpload.test.ts, src/lib/storage/dashDays.ts, src/lib/storage/dashDays.test.ts, src/components/dashboard/live/saveBitDays.ts, src/components/dashboard/live/saveBitDays.test.ts, src/components/dashboard/live/readBitDays.ts, src/components/dashboard/live/readBitDays.test.ts, src/components/dashboard/live/BitDashboard.tsx, src/components/dashboard/live/BitDashboard.test.tsx
- Tests: src/lib/autoUpload/bitMark.test.ts, src/components/dashboard/live/saveBitDays.test.ts, src/components/dashboard/live/readBitDays.test.ts, src/components/dashboard/live/BitDashboard.test.tsx
- TDD: required

## TASK-3: 보는 중 대시보드는 오늘 숫자가 있으면 오늘로 열기
- REQ: REQ-13703
- AC: AC-13703.1, AC-13703.2
- Files: src/components/dashboard/live/BitDashboard.tsx, src/components/dashboard/live/BitDashboard.test.tsx, src/components/dashboard/viewMode.test.tsx
- Tests: src/components/dashboard/live/BitDashboard.test.tsx, src/components/dashboard/viewMode.test.tsx
- TDD: required

## TASK-4: 저장 숫자에 대시보드 날 줄을 함께 읽기
- REQ: REQ-13704
- AC: AC-13704.1, AC-13704.2, AC-13704.3
- Files: src/lib/storage/dashDays.ts, src/lib/storage/dashDays.test.ts, src/components/dashboard/summary/LiveDashboard.tsx, src/components/dashboard/summary/LiveDashboard.test.tsx, docs/ARCHITECTURE.md
- Tests: src/lib/storage/dashDays.test.ts, src/components/dashboard/summary/LiveDashboard.test.tsx
- TDD: required
