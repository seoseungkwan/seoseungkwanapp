# login-numbers 2판 전체 검사 때 실패한 시험 — 이 기능과 상관없음 (2026-12-02)

전체 `npx vitest run --no-file-parallelism`(2판 TASK-8 뒤): 6개 실패, 49,554개 통과 — first-learn-bit·room-rx 때와 같은 여섯(`specs/first-learn-bit/known-failures.md`). 모두 이 기능이 고치지 않은 파일이다.

| 시험 | 까닭 |
|---|---|
| `e2e/lib/envFile.test.ts` AC-005.2 둘 (권한 600) | 윈도우에는 유닉스 파일 권한이 없음 — 이 PC에서 늘 실패 |
| `e2e/lib/session.test.ts` (파일 전체) | e2e 환경 값 없음 |
| `src/components/landing/rules.test.ts` AC-212.4 · AC-420.3 | 윈도우 `\` 경로 |
| `src/components/autoUpload/AutoUpload.test.tsx` AC-8021.1 · AC-8024.7 | 기준 커밋 60aa2772에서도 같은 둘이 실패(오늘 날짜에 따라 달라짐) |

그 밖: `tsc`·`lint`(경고만)·`build` 통과.
