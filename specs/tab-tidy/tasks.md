# 작업 분할: 탭 줄 정리

> 시험 자료는 모두 지어낸 값이다. 실제 환자 파일 · 비트 자료를 시험에 넣지 않는다.
> 기존 셸 · 화면 시험의 차례 · 이름 기대는 약하게 하지 않고 새 차례 · 이름으로 고친다.
> TASK-1 다음에 TASK-2를 한다(같은 셸 파일을 본다). TASK-1만으로는 공지사항으로 가는 셸 링크가 없으므로 TASK-1만 합쳐 올리지 않는다(둘을 함께 올린다).

## TASK-1: 탭 띠 묶음 · 공지 자리 · 더보기 판 · 내 일정 이름
- REQ: REQ-16901, REQ-16902, REQ-16903, REQ-16904
- AC: AC-16901.1, AC-16901.2, AC-16901.3, AC-16901.4, AC-16901.5, AC-16902.1, AC-16902.2, AC-16902.3, AC-16903.1, AC-16904.1, AC-16904.2, AC-16904.3
- Files: src/components/shell/**, src/app/(app)/layout.test.tsx, src/app/(app)/tabFrame.test.tsx, src/app/(app)/notReadyPages.test.tsx, src/app/(app)/dashboard/page.test.tsx, src/app/(app)/staff/layout.test.tsx, src/app/(app)/staff/staff.integration.test.tsx, src/app/(demo)/demo/layout.test.tsx, src/components/settings/TabAccessSettings.test.tsx, src/components/settings/DemoTabsSettings.test.tsx, src/components/common/notReadyFeatures.test.ts, src/components/dashboard/**/*.test.ts, src/components/dashboard/**/*.test.tsx, src/components/preview/sample.test.ts, e2e/demo.spec.ts
- Tests: src/components/shell/tabTidy.test.tsx, src/components/shell/NoticeSumBadge.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/hiddenTabs.test.tsx, src/components/shell/viewShell.test.tsx, src/components/shell/demoHidden.test.tsx, src/components/shell/scheduleTab.test.tsx, src/components/shell/mediaiTab.test.tsx, src/components/shell/erpTab.test.tsx, src/components/shell/cashbookTab.test.tsx, src/components/shell/demoTabs.test.ts, src/components/shell/tabAccess.test.ts
- TDD: required

## TASK-2: 공지 안 메뉴 · /schedule 제목 · 빠지는 것 없음
- REQ: REQ-16902, REQ-16903, REQ-16905
- AC: AC-16902.4, AC-16902.5, AC-16903.2, AC-16905.1
- Files: src/components/shell/NoticeSwitch.tsx, src/components/shell/NoticeSwitch.test.tsx, src/components/notices/**, src/components/announce/**, src/app/(app)/schedule/page.tsx, src/app/(app)/schedule/page.test.tsx, src/app/(app)/announce/page.test.tsx, src/app/titles.test.tsx, src/components/demo/paths.ts, src/components/demo/**/*.test.ts, src/components/demo/**/*.test.tsx, src/app/(demo)/demo/layout.test.tsx, src/lib/demo/packs/office/screens.test.tsx, e2e/demo.spec.ts, src/components/shell/noTabLost.test.tsx, docs/mockups/tab-tidy/**
- Tests: src/components/shell/NoticeSwitch.test.tsx, src/components/shell/noTabLost.test.tsx, src/components/notices/list/NoticesScreen.test.tsx, src/components/notices/week/WeekScreen.test.tsx, src/components/announce/AnnounceScreen.test.tsx, src/app/(app)/schedule/page.test.tsx, src/app/titles.test.tsx
- TDD: required
