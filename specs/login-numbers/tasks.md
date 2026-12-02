# 작업 분할: 로그인 오른쪽 '숫자로 보는 우리 의원' 슬라이드쇼 + 자동 로그아웃 없앰

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.

## TASK-1: 예시 자료와 계산
- Phase: 1
- AC: AC-9803.2
- REQ: REQ-9803
- Files: src/components/auth/numbers/data.ts, src/components/auth/numbers/data.test.ts
- Tests: src/components/auth/numbers/data.test.ts
- TDD: required

## TASK-2: ln-* 움직임 CSS
- Phase: 1
- AC: AC-9805.3
- REQ: REQ-9805
- Files: src/app/globals.css, src/app/globals.test.ts
- Tests: src/app/globals.test.ts
- TDD: required

## TASK-3: 여섯 장과 슬라이드쇼 부품
- Phase: 2
- AC: AC-9802.1, AC-9802.2, AC-9802.3, AC-9803.1, AC-9803.3, AC-9804.1, AC-9804.2, AC-9804.3, AC-9804.4, AC-9804.5, AC-9805.1, AC-9805.2
- REQ: REQ-9802, REQ-9803, REQ-9804, REQ-9805
- Files: src/components/auth/numbers/Slides.tsx, src/components/auth/numbers/NumbersShow.tsx, src/components/auth/numbers/NumbersShow.test.tsx
- Tests: src/components/auth/numbers/NumbersShow.test.tsx
- TDD: required

## TASK-4: 로그인 오른쪽에 붙이기
- Phase: 3
- AC: AC-9801.1
- REQ: REQ-9801
- Files: src/components/auth/LoginAside.tsx, src/components/auth/LoginCard.test.tsx
- Tests: src/components/auth/LoginCard.test.tsx
- TDD: required

## TASK-5: 자동 로그아웃 없앰
- Phase: 1
- AC: AC-9806.1, AC-9806.2, AC-9806.3, AC-9806.4
- REQ: REQ-9806
- Files: src/app/(app)/layout.tsx, src/app/(app)/layout.test.tsx, src/app/notFound.test.tsx, src/components/shell/IdleLogout.tsx, src/components/shell/IdleLogout.test.tsx, src/lib/auth/idle.ts, src/lib/auth/idle.test.ts, src/lib/auth/noIdleLogout.test.ts, src/components/ui/classes.test.ts, src/components/worklog/worklogSession.ts, src/components/gsheet/view/frameReload.ts, src/components/shell/KstClock.tsx, docs/ADR.md, docs/ARCHITECTURE.md, docs/UI_GUIDE.md, plan.md
- Tests: src/app/(app)/layout.test.tsx, src/lib/auth/noIdleLogout.test.ts, src/components/ui/classes.test.ts
- TDD: required

## TASK-6: 랜딩 개인정보 약속 글 고침
- Phase: 4
- AC: AC-9807.1, AC-9807.2
- REQ: REQ-9807
- Files: src/components/landing/PrivacySection.tsx, src/components/landing/bottom.test.tsx, src/app/page.test.tsx
- Tests: src/components/landing/bottom.test.tsx, src/app/page.test.tsx
- TDD: required

## TASK-7: UI_GUIDE에 로그인 숫자 슬라이드쇼 적기
- Phase: 4
- AC: AC-9801.2
- REQ: REQ-9801
- Files: docs/UI_GUIDE.md, src/components/auth/numbers/guide.test.ts
- Tests: src/components/auth/numbers/guide.test.ts
- TDD: exempt (문서만 고침 — 글은 검토 지적 뒤 먼저 고쳤고, 시험은 그 글을 지킨다)

## TASK-8: 2판 — 더 빠르게, 큰 화면에서 크게
- Phase: 5
- AC: AC-9801.2, AC-9801.3, AC-9802.2, AC-9804.1, AC-9804.2, AC-9804.5, AC-9805.1, AC-9805.3, AC-9805.4
- REQ: REQ-9801, REQ-9802, REQ-9804, REQ-9805
- Files: src/components/auth/numbers/NumbersShow.tsx, src/components/auth/numbers/data.ts, src/components/auth/numbers/data.test.ts, src/components/auth/numbers/NumbersShow.test.tsx, src/app/globals.css, src/app/globals.test.ts, src/components/auth/AuthFrame.tsx, src/components/auth/AuthFrame.test.tsx, docs/UI_GUIDE.md, src/components/auth/numbers/guide.test.ts
- Tests: src/components/auth/numbers/data.test.ts, src/components/auth/numbers/NumbersShow.test.tsx, src/app/globals.test.ts, src/components/auth/AuthFrame.test.tsx, src/components/auth/numbers/guide.test.ts
- TDD: required — 시간 값을 박은 시험(6.5초·1.1초·0.65초, ln-* transition 값)은 2판 값으로 고친다. 진행 칸 시험(AC-9802.2·AC-9804.1 채움·AC-9804.2·AC-9804.5 칸 누름)은 '진행 칸 없음'과 [앞 장]·[다음 장]으로 고친다. NumbersShow.tsx는 진행 칸 줄과 채움(fills) 코드만 뺀다. Slides.tsx는 고치지 않는다(시간은 data.ts 상수, 지연은 CSS)
