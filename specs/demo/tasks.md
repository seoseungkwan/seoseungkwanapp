# 작업 분할: 로그인 없이 써 보는 체험판

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다.
> Files의 `*path*`는 `[...path]` 폴더를 가리킨다(범위를 보는 도구가 `[`를 묶음 기호로 읽어서, specs/ui-90과 같은 표기).

Phase 0 — TASK-0
Phase 1 — TASK-1 · TASK-3 · TASK-4 (TASK-0이 함께 쓰는 네 파일을 먼저 커밋)
Phase 2 — TASK-2 · TASK-5 · TASK-6 · TASK-7 · TASK-8 · TASK-9 · TASK-11(수입지출, 운영에 새로 생긴 탭)
Phase 3 — TASK-10
Phase 4 — TASK-12 · TASK-13 → TASK-14 (체험판에 보이는 탭 고르기, 2026-12-14 사용자 추가 요청) → TASK-15 (검토에서 나온 고침)

## TASK-0: 함께 쓰는 약속 파일
- REQ: REQ-14001, REQ-14002
- AC: AC-14001.2, AC-14002.1
- Files: src/lib/demo/mode.ts, src/lib/demo/types.ts, src/lib/demo/world/index.ts, src/components/demo/useDemo.ts
- Tests: src/lib/demo/mode.test.ts, src/components/demo/useDemo.test.tsx
- TDD: required

## TASK-1: 들어가기 · 나가기 · 보안 머리
- REQ: REQ-14001, REQ-14003
- AC: AC-14001.1, AC-14001.2, AC-14001.3, AC-14001.4, AC-14001.5, AC-14001.6, AC-14003.1
- Files: src/lib/demo/route.ts, src/middleware.ts, src/app/auth/callback/route.ts, next.config.ts, src/lib/csp.ts, src/components/auth/LoginCard.tsx, src/components/auth/SignOutButton.tsx
- Tests: src/lib/demo/route.test.ts, src/location-headers.test.ts, src/sunap-headers.test.ts, src/mediai-headers.test.ts, src/middleware.test.ts, src/app/auth/callback/route.test.ts, src/lib/csp.test.ts, src/demo-headers.test.ts, src/components/auth/LoginCard.test.tsx, src/components/auth/SignOutButton.test.tsx
- TDD: required

## TASK-2: 체험용 화면 나무
- REQ: REQ-14002, REQ-14003
- AC: AC-14002.1, AC-14002.2, AC-14003.5, AC-14003.6, AC-14003.7, AC-14003.8
- Files: src/app/(demo)/demo/layout.tsx, src/app/(demo)/demo/*path*/page.tsx, src/app/(demo)/demo/not-found.tsx, src/components/demo/**, docs/ADR.md, docs/ARCHITECTURE.md, docs/UI_GUIDE.md
- Tests: src/components/demo/screens.test.tsx, src/components/demo/DemoGate.test.tsx, src/app/(demo)/demo/layout.test.tsx, src/app/notFound.test.tsx
- TDD: required

## TASK-3: 통로 바꿔 끼우기 · 저장 응답기 · 비트 뼈대
- REQ: REQ-14003, REQ-14004, REQ-14005
- AC: AC-14003.2, AC-14003.3, AC-14003.4, AC-14003.7, AC-14003.9, AC-14004.1, AC-14004.2, AC-14004.3, AC-14005.1, AC-14005.2
- Files: src/lib/demo/install.ts, src/lib/demo/store.ts, src/lib/demo/rest.ts, src/lib/demo/restQuery.ts, src/lib/demo/files.ts, src/lib/demo/ai.ts, src/lib/demo/helper/**, src/lib/demo/packs/index.ts, src/lib/demo/packs/stats/index.ts, src/lib/demo/packs/claim/index.ts, src/lib/demo/packs/money/index.ts, src/lib/demo/packs/people/index.ts, src/lib/demo/packs/office/index.ts, src/lib/supabase/browser.ts
- Tests: src/lib/demo/install.test.ts, src/lib/demo/store.test.ts, src/lib/demo/rest.test.ts, src/lib/demo/restQuery.test.ts, src/lib/demo/files.test.ts, src/lib/demo/ai.test.ts, src/lib/demo/helper/runtime.test.ts, src/lib/supabase/browser.test.ts
- TDD: required

## TASK-4: 한 줄기 자료(지어낸 의원 24달)
- REQ: REQ-14006
- AC: AC-14006.1, AC-14006.2, AC-14006.3
- Files: src/lib/demo/world/**
- Tests: src/lib/demo/world/world.test.ts, src/lib/demo/world/private.test.ts
- TDD: required

## TASK-5: 통계 · 대시보드 · AI 리포트 묶음
- REQ: REQ-14005, REQ-14006, REQ-14007
- AC: AC-14005.1, AC-14006.3, AC-14007.1
- Files: src/lib/demo/packs/stats/**
- Tests: src/lib/demo/packs/stats/stats.test.ts, src/lib/demo/packs/stats/screens.test.tsx
- TDD: required

## TASK-6: 청구 · SAM점검 묶음과 [비트에 입력] 막기
- REQ: REQ-14005
- AC: AC-14005.1, AC-14005.2
- Files: src/lib/demo/packs/claim/**, src/components/claim/**
- Tests: src/lib/demo/packs/claim/claim.test.ts, src/components/claim/demoInput.test.tsx
- TDD: required
- 비고: `src/components/claim/**`은 [비트에 입력] 단추가 있는 파일 하나만 고친다.

## TASK-7: 수납일지 · 업무일지 · ERP 마감 묶음
- REQ: REQ-14004, REQ-14005, REQ-14006
- AC: AC-14004.1, AC-14005.1, AC-14005.3, AC-14005.4, AC-14006.3
- Files: src/lib/demo/packs/money/**, src/components/gsheet/SunapTab.tsx
- Tests: src/components/gsheet/SunapTab.demo.test.tsx, src/lib/demo/packs/money/money.test.ts, src/lib/demo/packs/money/screens.test.tsx
- TDD: required

## TASK-8: 예약 · 일정 · 환자 · 카톡알림 · 리비짓 묶음
- REQ: REQ-14004, REQ-14005
- AC: AC-14004.1, AC-14005.1, AC-14005.3, AC-14005.4
- Files: src/lib/demo/packs/people/**
- Tests: src/lib/demo/packs/people/people.test.ts, src/lib/demo/packs/people/screens.test.tsx
- TDD: required

## TASK-9: 직원 · 재고 · 주소록 · 자료실 · 공지 · 고시 · 서식 · MediAi · 설정 묶음
- REQ: REQ-14004, REQ-14007
- AC: AC-14004.1, AC-14007.1, AC-14007.2
- Files: src/lib/demo/packs/office/**
- Tests: src/lib/demo/packs/office/office.test.ts, src/lib/demo/packs/office/screens.test.tsx
- TDD: required

## TASK-11: 수입지출 묶음
- REQ: REQ-14004, REQ-14006
- AC: AC-14004.1, AC-14006.3
- Files: src/lib/demo/packs/cashbook/**, src/lib/demo/packs/index.ts
- Tests: src/lib/demo/packs/cashbook/cashbook.test.ts, src/lib/demo/packs/cashbook/screens.test.tsx, src/lib/demo/store.test.ts
- TDD: required
- 비고: 만드는 사이 운영에 더해진 탭(`/cashbook`, specs/cashbook). 매출 · 수납은 세계에서, 급여 · 입고는 TASK-9 표에서 읽는다.

## TASK-10: 진짜 브라우저로 모든 탭 확인
- REQ: REQ-14003, REQ-14005, REQ-14008
- AC: AC-14003.2, AC-14003.3, AC-14003.7, AC-14003.8, AC-14005.3, AC-14008.1
- Files: e2e/demo.spec.ts, src/lib/demo/**, src/components/demo/**, src/app/(demo)/demo/loading.tsx, src/components/erp/fill/**, src/components/common/adminContact.test.ts, src/components/dashboard/summary/LiveDashboard.test.tsx
- Tests: e2e/demo.spec.ts, src/lib/demo/walk.test.ts, src/lib/demo/rest.test.ts, src/components/erp/fill/FillDialog.test.tsx, src/lib/demo/route.test.ts, src/components/demo/DemoGate.test.tsx, src/lib/demo/packs/stats/stats.test.ts
- TDD: required

## TASK-12: 체험판에 보이는 탭 표와 저장 함수
- REQ: REQ-14009
- AC: AC-14009.1, AC-14009.2
- Files: supabase/migrations/20261214230000_demo_tabs.sql
- Tests: supabase/demoTabs.rls.test.ts
- TDD: required

## TASK-13: 탭 목록 셈과 설정 칸
- REQ: REQ-14009
- AC: AC-14009.1, AC-14009.3, AC-14009.4, AC-14009.5
- Files: src/components/shell/demoTabs.ts, src/lib/storage/tabAccess.ts, src/components/settings/TabAccessSettings.tsx, src/components/settings/SettingsPage.tsx
- Tests: src/components/shell/demoTabs.test.ts, src/lib/storage/demoTabs.test.ts, src/components/settings/DemoTabsSettings.test.tsx, src/components/settings/TabAccessSettings.test.tsx, src/components/settings/viewMode.test.tsx, src/app/(app)/settings/page.test.tsx, src/lib/demo/walk.test.ts, src/lib/demo/walk.test.data.ts
- TDD: required

## TASK-14: 체험판이 고른 탭만 보이기
- REQ: REQ-14001, REQ-14002, REQ-14009
- AC: AC-14001.3, AC-14002.2, AC-14009.5, AC-14009.6
- Files: src/lib/demo/tabs.server.ts, src/components/dashboard/live/BitDashboard.tsx, src/components/dashboard/briefing/DashboardHome.tsx, src/components/dashboard/briefing/FeatureIndex.tsx, src/app/(demo)/demo/layout.tsx, src/components/shell/TabBar.tsx, src/components/shell/MoreMenu.tsx, src/components/shell/TabGate.tsx, CLAUDE.md, docs/ADR.md, docs/ARCHITECTURE.md, docs/UI_GUIDE.md, plan.md, e2e/demo.spec.ts
- Tests: src/lib/demo/tabs.server.test.ts, src/components/shell/demoHidden.test.tsx, src/components/dashboard/briefing/FeatureIndex.test.tsx, src/components/demo/DemoGate.test.tsx, src/app/(demo)/demo/layout.test.tsx
- TDD: required

## TASK-15: 검토에서 나온 고침 — 통계를 꺼도 체험판 MediAi는 숫자를 답한다
- REQ: REQ-14009
- AC: AC-14009.1, AC-14009.5
- Files: src/components/mediai/useAsk.ts, docs/ARCHITECTURE.md
- Tests: src/components/mediai/AskView.test.tsx, src/components/shell/demoTabs.test.ts, src/googleLinkDocs.test.ts, src/revisitDocs.test.ts, src/sunapShareDocs.test.ts
- TDD: required
