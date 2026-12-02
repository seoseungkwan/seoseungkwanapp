# room-rx 전체 검사 때 실패한 시험 — 이 기능과 상관없음 (2026-12-02)

전체 `npx vitest run --no-file-parallelism`(HEAD daa78c8c): 992 파일 · 49,518 시험 중 6개 실패. 모두 이 기능이 고치지 않은 파일이다.

| 시험 | 까닭 | 확인 |
|---|---|---|
| `e2e/lib/envFile.test.ts` AC-005.2 둘 (권한 600) | 윈도우에는 유닉스 파일 권한이 없음 — 이 PC에서 늘 실패 | ssk-finish-check 알려진 실패(e2e 권한) |
| `e2e/lib/session.test.ts` (파일 전체) | e2e 환경 값 없음 | 같음 |
| `src/components/landing/rules.test.ts` AC-212.4 · AC-420.3 | 윈도우 `\` 경로 | ssk-finish-check 알려진 실패(landing rules) |
| `src/components/autoUpload/AutoUpload.test.tsx` AC-8021.1 · AC-8024.7 | 기준 커밋 60aa2772에서도 같은 둘이 실패(2026-12-02 따로 돌려 봄). 저장 부르기 3번을 기대하는데 2번 — 오늘 날짜에 따라 달라지는 것으로 보임 | 기준 worktree에서 같은 결과 |

그 밖: `tsc`·`lint`·`build` 통과, 도우미 C# 시험 net10.0·net48 모두 2,785 통과.
