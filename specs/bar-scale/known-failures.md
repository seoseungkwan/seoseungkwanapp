# 이 PC(윈도우)에서 원래 나는 실패 — bar-scale 마지막 검사

2026-12-03 저녁, HEAD 77f7ed28(inj-week 오름 빨강 + bar-scale TASK-1~4 합침), `npx vitest run src/components src/lib src/app src/guardrails.test.ts`(빌드와 동시에 돌림): 파일 882개 중 3개 실패, 시험 41,685개 중 6개 실패.

- `src/components/landing/rules.test.ts` AC-212.4 · AC-420.3 — 윈도우 `\` 경로(원래 나는 실패, inj-week·gcal-nostaff known-failures와 같음)
- `src/lib/analytics/aggregate.test.ts` '10만 줄 1초' 셋 — PC가 바쁠 때(빌드·다른 일꾼과 동시)
- `src/components/stats/sections/PeriodSummary.test.tsx` '상자 안 상자' 하나 — 5.5초로 시간 초과(PC가 바쁠 때)

뒤 두 파일을 따로 다시 돌리면 231개 모두 통과(새 실패 없음). 그 밖: `npx tsc --noEmit` 통과, `npm run lint` 오류 0(경고 18은 바꾼 파일 밖), `npm run build` 통과, 독립 검토 PASS.
