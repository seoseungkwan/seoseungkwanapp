# 이 PC(윈도우)에서 원래 나는 실패 — inj-save 마지막 검사

2026-12-03 저녁. 넓은 검사(`npx vitest run src/components src/lib src/app src/guardrails.test.ts supabase/statsInjWeeks.rls.test.ts src/comments.test.ts`)를 TASK-1·2·3·5를 합친 뒤 돌리는 동안 TASK-4를 합쳤다(그 사이 파일이 바뀜). 파일 886개 중 8개 실패, 시험 42,006개 중 15개 실패.

- `src/components/landing/rules.test.ts` AC-212.4 · AC-420.3 — 윈도우 `\` 경로(원래 나는 실패)
- `src/lib/analytics/aggregate.test.ts` '10만 줄 1초' 셋 — PC가 바쁠 때(빌드·다른 일꾼과 동시)
- `theme.test.ts` · `LogoMark.test.tsx` · `PeriodSummary.test.tsx` · `viewMode.test.tsx` · `ai/boundary.test.ts` · `payload/uisarang.test.ts` — 검사 도중 TASK-4 합치기·바쁜 PC로 난 실패. 합친 뒤 따로 다시 돌리면 `comments.test.ts`까지 7개 파일 243개 모두 통과

합친 뒤(0d4cd029): `npx tsc --noEmit` 통과, 바꾼 파일 eslint 깨끗, 통계 화면·저장본·보고 시험 10개 파일 522개 통과, 저절로 올리기 165개 통과, 독립 검토 PASS(TASK-1·2·3·5), TASK-4는 직접 검토.
