# 알고 있는 실패 (2026-12-23 전체 시험, 이 기능 탓 아님)

- 전체 시험 ①(나란히, `--maxWorkers=6`): 1,747파일 중 5파일 실패.
  - 5개는 시간 초과(5초)였다. 저장소 전체를 훑는 시험이고, 다른 창들의 시험 · 빌드로 PC 메모리가 거의 0이었다.
    - 차례로 다시 돌리니 모두 통과했다: `e2e/lib/session.test.ts` · `src/guardrails.test.ts` · `src/workers/precheck/tables.test.ts` · `src/components/install/noGithub.test.ts`(혼자 돌림).
  - 나머지 1개 `src/lib/demo/route.test.ts` AC-14001.3은 이 갈래가 고쳤다(05f4bd29, android-app).
- 전체 시험 ②(차례로): `helper/tests/erp-auto-fstat.dotnet.test.ts`가 실패했다.
  - C# 시험 `AC_17022_2_pick_row` 하나가 떨어져서, 그 감싸개 안의 18개가 함께 실패로 나왔다.
    - 원인: `FstatDriver.test.cs:295`에서 `Assert.NotNull` 실패.
  - 혼자 다시 돌려도 실패했다: `dotnet test --filter AC_17022_2_pick_row` → Failed 1, 30초.
  - 이 갈래는 `src/`와 `specs/` 밖을 바꾸지 않았다. 운영 판 8aaac23d와 비교한 `git diff`가 `helper/` 아래에서 비어 있다. 그래서 운영 판에도 있는 실패다.
  - 의사랑 가짜 창을 화면 자동으로 누르는 시험이다. 고치는 일은 erp-auto 쪽에서 따로 한다.
