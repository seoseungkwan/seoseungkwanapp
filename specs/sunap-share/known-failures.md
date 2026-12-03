# sunap-share 전체 검사 때 실패한 시험 — 이 기능과 상관없음 (2026-12-03)

전체 `npx vitest run --no-file-parallelism`(TASK-1~6 합친 뒤 275efbbc): 4개 실패, 50,590개 통과. revisit-gcal(`specs/revisit-gcal/known-failures.md`)·login-numbers 때와 같은 넷이고, 모두 이 기능이 고치지 않은 파일이다.

| 시험 | 까닭 |
|---|---|
| `e2e/lib/envFile.test.ts` AC-005.2 둘 (권한 600) | 윈도우에는 유닉스 파일 권한이 없음 — 이 PC에서 늘 실패 |
| `e2e/lib/session.test.ts` (파일 전체) | e2e 환경 값 없음 |
| `src/components/landing/rules.test.ts` AC-212.4 · AC-420.3 | 윈도우 `\` 경로 |

그 밖:
- `tsc` · `build` 통과. 첫 `lint`는 파일 하나를 열지 못한 윈도우 오류(UNKNOWN open)로 멈췄고, 다시 돌리니 통과(경고만).
- 독립 검토 FIX 2건 → 고침 13c550df(다른 날 받음을 Worker 메모리에 두고 그날 열 때 적용 · 서버 값이 이 PC 값과 같으면 unsent에서 뺌 · 배경 받기가 보내기와 겹치면 버리고 한 번 다시 읽음). 고친 뒤 관련 시험 22파일 1,670개·tsc·lint·build 통과, AC 46개 모두 GREEN.
- 남은 한계(코드 주석): 고친 뒤 1초 안에 화면을 떠나고, 그 PC가 그날을 다시 열기 전에 다른 PC가 같은 칸을 고치면 이 PC의 옛 값이 다시 나간다(화면을 떠나면 도우미 통로가 Worker와 함께 닫혀 받음을 PC에 적을 수 없음).
- 배포 뒤 앞 판으로 되돌리면: 옛 코드는 PC 저장의 `unsent` 열쇠를 몰라, `unsent`가 남은 날은 장부가 E-STORE-BROKEN으로 안 열린다(되돌리기 전에 알 것).
- 화면 사진(진짜 SunapScreen, 합성 자료): 1440·1024, 넘침 0 · 오류 0, 시안과 같음. 하네스 `~/.claude/state/handoff/sunap-share-harness`.
