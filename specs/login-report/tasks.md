# 작업 분할: 로그인 PC 화면 — 원장님 보고 예시

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.

## TASK-1: 예시 자료에서 문장과 보고서 글 만들기
- Phase: 1
- AC: AC-13103.3, AC-13104.3
- REQ: REQ-13103, REQ-13104
- Files: src/components/auth/numbers/data.ts, src/components/auth/numbers/data.test.ts
- Tests: src/components/auth/numbers/data.test.ts
- TDD: required

## TASK-2: 통계 장과 보고 예시, 탭, 기능 카드
- Phase: 2
- AC: AC-13102.1, AC-13102.2, AC-13102.3, AC-13102.4, AC-13102.5, AC-13103.1, AC-13103.2, AC-13103.4, AC-13104.1, AC-13104.2, AC-13104.4, AC-13105.1, AC-13105.2
- REQ: REQ-13102, REQ-13103, REQ-13104, REQ-13105
- Files: src/components/auth/numbers/Slides.tsx, src/components/auth/numbers/NumbersShow.tsx, src/components/auth/numbers/NumbersShow.test.tsx, src/components/auth/numbers/DirectorReport.tsx, src/components/auth/numbers/DirectorReport.test.tsx, src/components/auth/LoginPreview.tsx, src/components/auth/LoginPreview.test.tsx, src/components/auth/FeatureCards.tsx, src/components/auth/LoginAside.tsx, src/components/auth/LoginAside.test.tsx
- Tests: src/components/auth/numbers/NumbersShow.test.tsx, src/components/auth/numbers/DirectorReport.test.tsx, src/components/auth/LoginPreview.test.tsx, src/components/auth/LoginAside.test.tsx
- TDD: required

## TASK-3: PC 왼쪽과 틀
- Phase: 2
- AC: AC-13101.1, AC-13101.2, AC-13101.3, AC-13101.4, AC-13101.5, AC-13101.6, AC-13105.3
- REQ: REQ-13101, REQ-13105
- Files: src/components/auth/LoginCard.tsx, src/components/auth/LoginCard.test.tsx, src/components/auth/AuthFrame.tsx, src/components/auth/AuthFrame.test.tsx, src/components/common/GoogleMark.tsx, src/app/login/page.tsx, src/app/login/page.test.tsx, src/app/globals.css, src/app/globals.test.ts, src/components/ui/classes.test.ts
- Tests: src/components/auth/LoginCard.test.tsx, src/components/auth/AuthFrame.test.tsx, src/app/login/page.test.tsx, src/app/globals.test.ts, src/components/ui/classes.test.ts
- TDD: required

## TASK-4: UI_GUIDE 고치기
- Phase: 3
- AC: AC-13106.1
- REQ: REQ-13106
- Files: docs/UI_GUIDE.md, src/components/auth/numbers/guide.test.ts
- Tests: src/components/auth/numbers/guide.test.ts
- TDD: required
