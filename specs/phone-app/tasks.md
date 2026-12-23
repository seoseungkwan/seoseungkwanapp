# 작업 분할: 폰 앱답게

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 아래 메뉴 · 전체 메뉴 · 폰 자리
- Step: Phase 1
- REQ: REQ-19301, REQ-19302
- AC: AC-19301.1, AC-19301.2, AC-19301.3, AC-19301.4, AC-19301.5, AC-19301.6, AC-19301.7, AC-19302.1, AC-19302.2, AC-19302.3, AC-19302.4
- Files: src/components/shell/**, src/app/globals.css, src/app/*.test.ts, src/components/ui/Toast.tsx, src/components/ui/*.test.tsx, src/components/calendar/CalendarScreen.tsx, src/components/gcalSettings/frame/notice.tsx, src/components/erp/settings/SettingsPanel.tsx, src/components/gsheet/settings/SheetSettings.tsx, src/components/inventory/CountTool.tsx, src/components/inventory/ExcelImport.tsx, src/components/inventory/ReceiptConfirm.tsx, src/components/dashboard/briefing/StickyConnect.tsx, src/components/mediai/*.test.ts, src/components/mediai/*.test.tsx, src/components/mediai/MediaiScreen.tsx
- Tests: src/components/shell/phoneBar.test.tsx, src/components/shell/phoneSlots.test.ts
- TDD: required

## TASK-2: 앱 틀 창은 아래에서
- Step: Phase 2
- REQ: REQ-19303
- AC: AC-19303.1
- Files: src/components/shell/**, src/components/ui/classes.test.ts
- Tests: src/components/shell/phoneSheet.test.tsx
- TDD: required

## TASK-3: 뒤로 가기는 열린 창부터
- Step: Phase 2
- REQ: REQ-19304
- AC: AC-19304.1, AC-19304.2, AC-19304.3, AC-19304.4, AC-19304.5, AC-19304.6
- Files: src/components/shell/**, src/components/announce/WriteDialog.tsx, src/components/staff/pay/AdjustPanel.tsx, src/components/staff/pay/ItemsEditor.tsx
- Tests: src/components/shell/backCloses.test.tsx
- TDD: required

## TASK-4: 깨진 곳
- Step: Phase 2
- REQ: REQ-19305
- AC: AC-19305.1, AC-19305.2, AC-19305.3, AC-19305.4
- Files: src/components/contacts/**, src/components/shell/headerSize.ts, src/components/shell/headerSize.test.ts, src/components/stats/**, src/components/admin/compare/stats/**, src/components/staff/schedule/**, src/components/staff/roster/**
- Tests: src/components/shell/phoneFixes.test.tsx
- TDD: required

## TASK-5: 폰 대시보드 머리 · 숫자 · 챙길 것 · 처방 묶음
- Step: Phase 3
- REQ: REQ-19306, REQ-19307, REQ-19308
- AC: AC-19306.1, AC-19306.2, AC-19306.3, AC-19306.4, AC-19307.1, AC-19307.2, AC-19308.1
- Files: src/components/dashboard/**, src/components/shell/usePhone.ts
- Tests: src/components/dashboard/phone/phoneBoard.test.tsx, src/components/dashboard/phone/todo.test.tsx
- TDD: required

## TASK-6: 접어 둔 것 · 뼈대
- Step: Phase 4
- REQ: REQ-19309
- AC: AC-19309.1, AC-19309.2, AC-19309.3, AC-19309.4
- Files: src/components/dashboard/**
- Tests: src/components/dashboard/phone/fold.test.tsx
- TDD: required

## TASK-7: 내 일정
- Step: Phase 5
- REQ: REQ-19310
- AC: AC-19310.1, AC-19310.2, AC-19310.3, AC-19310.4, AC-19310.5
- Files: src/components/schedule/**
- Tests: src/components/schedule/phone/phoneMonth.test.tsx
- TDD: required

## TASK-8: 주소록
- Step: Phase 5
- REQ: REQ-19311
- AC: AC-19311.1, AC-19311.2, AC-19311.3, AC-19311.4, AC-19311.5
- Files: src/components/contacts/**
- Tests: src/components/contacts/phone/phoneContacts.test.tsx
- TDD: required

## TASK-9: 폰에서 쓸 수 없는 안내
- Step: Phase 6
- REQ: REQ-19312
- AC: AC-19312.1, AC-19312.2, AC-19312.3, AC-19312.4
- Files: src/components/shell/handheld.ts, src/components/patients/PatientsEntry.tsx, src/components/patients/CountsOnly.tsx, src/components/patients/UisPatients.tsx
- Tests: src/components/patients/handheld.test.tsx
- TDD: required

## TASK-10: 설정 카드 폭
- Step: Phase 6
- REQ: REQ-19313
- AC: AC-19313.1, AC-19313.2
- Files: src/components/revisit/settings/push/WhenCard.tsx
- Tests: src/components/revisit/settings/push/whenWidth.test.tsx
- TDD: required
