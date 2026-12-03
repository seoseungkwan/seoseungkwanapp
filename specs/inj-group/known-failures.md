# 이 PC(윈도우)에서 원래 나는 실패 — inj-group 마지막 검사

2026-12-03 밤, HEAD 5dfb2120(TASK-1~4 합침). `npx vitest run src/components/stats src/components/autoUpload src/lib/autoUpload src/lib/storage src/lib/errors.test.ts src/lib/supabase src/lib/payload` + supabase rls 다섯 + guardrails: 파일 150개 중 2개, 시험 10,830개 중 2개 실패.

- `src/components/stats/sections/PeriodSummary.test.tsx` · `src/lib/payload/uisarang.test.ts` — PC가 바쁠 때 시간 초과. 따로 다시 돌리면 118개 모두 통과

그 밖: `npx tsc --noEmit` 통과, 바꾼 파일 eslint 깨끗, `npm run build` 통과, 독립 검토 PASS.
