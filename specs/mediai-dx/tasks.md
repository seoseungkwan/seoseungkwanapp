# 작업 분할: MediAi에서 처방별 상병 묻기 (mediai-dx)

> TASK마다 Files/Tests에 적힌 경로만 고친다. 시험 이름에 AC 번호를 넣는다. TASK-1은 mediai-stats와 파일이 겹치지 않아 나란히 만들고, TASK-2는 mediai-stats TASK-6(같은 `useAsk.ts` · `texts.ts`)이 끝난 뒤에 한다.

## TASK-1: 질문 읽기 · 고르기 · 글
- Phase: 1
- AC: AC-13601.1, AC-13601.2, AC-13601.3, AC-13601.4, AC-13601.5, AC-13602.1, AC-13602.2, AC-13602.3, AC-13602.4, AC-13602.5, AC-13602.6, AC-13603.1, AC-13603.2, AC-13603.3, AC-13603.4
- REQ: REQ-13601, REQ-13602, REQ-13603
- Files: src/components/mediai/dx/read.ts, src/components/mediai/dx/read.test.ts, src/components/mediai/dx/tell.ts, src/components/mediai/dx/tell.test.ts
- Tests: src/components/mediai/dx/read.test.ts, src/components/mediai/dx/tell.test.ts
- TDD: required

## TASK-2: 화면에 잇기와 문서
- Phase: 2
- AC: AC-13604.1, AC-13604.2, AC-13604.3, AC-13604.4
- REQ: REQ-13604
- Files: src/components/mediai/dx/read.ts, src/components/mediai/dx/read.test.ts, src/components/mediai/dx/tell.ts, src/components/mediai/dx/tell.test.ts, src/components/mediai/dx/answer.ts, src/components/mediai/dx/answer.test.ts, src/components/mediai/useAsk.ts, src/components/mediai/texts.ts, src/components/mediai/AskView.test.tsx, src/components/mediai/source.test.ts, CLAUDE.md, docs/ADR.md
- Tests: src/components/mediai/dx/read.test.ts, src/components/mediai/dx/tell.test.ts, src/components/mediai/dx/answer.test.ts, src/components/mediai/AskView.test.tsx, src/components/mediai/source.test.ts
- TDD: required
