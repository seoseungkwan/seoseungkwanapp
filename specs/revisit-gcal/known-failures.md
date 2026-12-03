# revisit-gcal 전체 검사 때 실패한 시험 — 이 기능과 상관없음 (2026-12-03)

전체 `npx vitest run --no-file-parallelism`(TASK-1~5 합친 뒤 a3db7b70): 4개 실패, 50,101개 통과. 기준 커밋 f02e3449를 올린 login-numbers 2판(d8799548) 때와 같은 넷이다(`specs/login-numbers/known-failures.md`). 모두 이 기능이 고치지 않은 파일이다.

| 시험 | 까닭 |
|---|---|
| `e2e/lib/envFile.test.ts` AC-005.2 둘 (권한 600) | 윈도우에는 유닉스 파일 권한이 없음 — 이 PC에서 늘 실패 |
| `e2e/lib/session.test.ts` (파일 전체) | e2e 환경 값 없음 |
| `src/components/landing/rules.test.ts` AC-212.4 · AC-420.3 | 윈도우 `\` 경로 |

그 밖: `tsc` · `lint`(경고만) · `build` 통과. 독립 검토 PASS(고칠 것 없음, 참고 셋). 하네스 화면 사진 18장(넘침 0 · 오류 0), 받은 `리비짓_예약_2026-12-04.xlsx` 다시 읽기 확인(주민등록번호 930710-1, 합친 줄 `도수, 충격파`).
