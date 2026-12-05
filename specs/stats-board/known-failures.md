# stats-board — 이 PC(윈도우)에서만 나는 실패

검사 시점: 2026-12-05 18:40~18:55, 커밋 46f1fa86 (운영 판 db4c1dc8 공지사항을 합친 뒤).

## 전체 검사 결과
| 검사 | 결과 |
|---|---|
| `tsc --noEmit` | 0 |
| `npm run lint` | 0 |
| `npm run build` | 0 (`public/board-viewer.js` 만들어짐) |
| `npx vitest run` | 1,146 파일 중 8 실패, 54,942 시험 중 11 실패 |

## 기준에서도 실패 (이 PC 탓)
기준 커밋 98450b89에서도 같은 시험이 실패한다.

| 파일 | 수 | 까닭 |
|---|---|---|
| `e2e/lib/envFile.test.ts` | 2 | 윈도우에 파일 권한 600이 없음 |
| `e2e/lib/session.test.ts` | 1 | 위와 같음 |
| `src/components/landing/rules.test.ts` | 2 | `\` 경로 |

## 전체를 한꺼번에 돌릴 때만 실패 (따로 돌리면 통과)

| 파일 | 수 | 전체 검사 때 | 따로 돌림 |
|---|---|---|---|
| `src/lib/analytics/aggregate.test.ts` | 3 | "10만 줄 1초" (PC 바쁨) | 알려진 실패 |
| `src/components/ui/classes.test.ts` | 1 | 5초 넘음 | 통과 (481/481, boundary와 함께) |
| `src/lib/ai/boundary.test.ts` | 2 | 5초 넘음 | 위와 같음 |
| `helper/tests/input-wiring.dotnet.test.ts` | 1 | `precheck-dotnet.lock` EPERM (dotnet 동시 실행) | — |
| `src/components/autoUpload/AutoUpload.test.tsx` | 1 | 날짜 바뀜 시간 재기 (AC-2501.4) | 세 번 모두 50/50 통과 |
| `src/components/stats/report/InjWeekSection.test.tsx` | 1 | AC-8402.2 (PC 바쁨, 12-05 쉬운 말 묶음 일꾼 보고) | 통과 |

`AutoUpload.test.tsx`는 PC가 바쁠 때 따로 돌려도 한 번 다른 시험(AC-2501.8)이 실패했다.
