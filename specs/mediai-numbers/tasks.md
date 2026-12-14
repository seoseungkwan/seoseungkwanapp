# 작업 분할: MediAi에서 병원 숫자 묻기 (mediai-numbers)

> TASK마다 Files/Tests에 적힌 경로만 고친다. 시험 자료(병원 이름 · 숫자)는 모두 지어낸 것이다. 시험 이름에 AC 번호를 넣는다.

## TASK-1: 질문 읽기와 답 글
- Phase: 1
- AC: AC-13401.1, AC-13401.2, AC-13401.3, AC-13401.4, AC-13401.5, AC-13401.6, AC-13401.7, AC-13403.1, AC-13403.2, AC-13403.3, AC-13403.4
- REQ: REQ-13401, REQ-13403
- Files: src/lib/mediai/numbers/types.ts, src/lib/mediai/numbers/read.ts, src/lib/mediai/numbers/read.test.ts, src/lib/mediai/numbers/days.ts, src/lib/mediai/numbers/days.test.ts, src/lib/mediai/numbers/tell.ts, src/lib/mediai/numbers/tell.test.ts
- Tests: src/lib/mediai/numbers/read.test.ts, src/lib/mediai/numbers/days.test.ts, src/lib/mediai/numbers/tell.test.ts
- TDD: required

## TASK-2: 숫자 읽기
- Phase: 2
- AC: AC-13402.1, AC-13402.2
- REQ: REQ-13402
- Files: src/lib/storage/mediaiNumbers.ts, src/lib/storage/mediaiNumbers.test.ts
- Tests: src/lib/storage/mediaiNumbers.test.ts
- TDD: required

## TASK-3: 화면에 잇기와 문서
- Phase: 3
- AC: AC-13404.1, AC-13404.2, AC-13404.3, AC-13404.4
- REQ: REQ-13404
- Files: src/components/mediai/useAsk.ts, src/components/mediai/AskView.tsx, src/components/mediai/AskView.test.tsx, src/components/mediai/MediaiScreen.tsx, src/components/mediai/MediaiScreen.test.tsx, src/components/mediai/texts.ts, src/components/mediai/source.test.ts, src/app/(app)/mediai/page.tsx, src/app/(app)/mediai/page.test.tsx, docs/ADR.md, docs/ARCHITECTURE.md
- Tests: src/components/mediai/AskView.test.tsx, src/components/mediai/MediaiScreen.test.tsx, src/app/(app)/mediai/page.test.tsx
- TDD: required

## TASK-5: 모든 병원을 한 번에 · 오타 고쳐 읽기
- Phase: 4
- AC: AC-13401.5, AC-13401.9, AC-13401.10, AC-13403.5, AC-13403.6, AC-13403.7
- REQ: REQ-13401, REQ-13403
- Files: src/lib/mediai/numbers/typos.ts, src/lib/mediai/numbers/typos.test.ts, src/lib/mediai/numbers/types.ts, src/lib/mediai/numbers/read.ts, src/lib/mediai/numbers/read.test.ts, src/lib/mediai/numbers/tell.ts, src/lib/mediai/numbers/tell.test.ts
- Tests: src/lib/mediai/numbers/typos.test.ts, src/lib/mediai/numbers/read.test.ts, src/lib/mediai/numbers/tell.test.ts
- TDD: required

## TASK-4: 100문항 시험 뒤 고침
- Phase: 4
- AC: AC-13401.2, AC-13401.4, AC-13401.5, AC-13401.6, AC-13401.8, AC-13402.2, AC-13404.3
- REQ: REQ-13401, REQ-13402, REQ-13404
- Files: src/lib/mediai/numbers/read.ts, src/lib/mediai/numbers/read.test.ts, src/lib/mediai/numbers/days.ts, src/lib/mediai/numbers/days.test.ts, src/lib/storage/mediaiNumbers.ts, src/lib/storage/mediaiNumbers.test.ts, src/lib/errors.ts, src/lib/errors.test.ts, src/types/errors.ts, src/components/mediai/texts.ts, src/components/mediai/AskView.test.tsx
- Tests: src/lib/mediai/numbers/read.test.ts, src/lib/mediai/numbers/days.test.ts, src/lib/storage/mediaiNumbers.test.ts, src/lib/errors.test.ts, src/components/mediai/AskView.test.tsx
- TDD: required
