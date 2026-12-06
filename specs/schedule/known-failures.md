# 알려진 실패 (schedule, 2026-12-06)

전체 검사(feat-schedule 5c3afa1a, `--no-file-parallelism`): tsc 0 · lint 0 오류(경고 18, 모두 기준 51383a31에 있던 줄 — shell.test.tsx 53줄 `_props`도 이 기능이 고친 곳이 아님) · build 통과(`/schedule` 생김) · vitest 55,761 중 5 실패(파일 4), 55,756 통과. 도우미·확장 코드는 안 바뀜(`git diff --stat 51383a31 HEAD -- helper helper-erp extension` 비어 있음)이라 dotnet 시험·확장 빌드는 안 돌림.

이 PC(윈도우)에서 원래 나는 실패 — 기준 51383a31에서 같은 3파일을 따로 돌려도 똑같이 4개 실패(파일 3), 이 기능과 상관없음(이 기능은 세 파일·`src/components/landing`·`e2e/lib`를 고치지 않음):
- `src/components/landing/rules.test.ts` AC-212.4·AC-420.3 — 윈도우 `\` 경로
- `e2e/lib/envFile.test.ts` AC-005.2 둘 — 윈도우 파일 권한(600)
- `e2e/lib/session.test.ts` — e2e 묶음(시험 0개, 경로가 `C:\C:\…`로 겹쳐 ENOENT)

바쁜 PC 탓 한 번 실패 — 다시 돌리면 통과:
- `src/components/autoUpload/AutoUpload.test.tsx` AC-2501.8 "숨어서 끊긴 뒤 같은 날 다시 해 보는 것은 3번까지이고, 날짜가 바뀌면 다시 돈다" — `expect(todays().has('2026-12-04')).toBe(true)`가 false. 전체 검사 때 다른 창의 전체 시험(statsboard)이 같이 돌고 있었음. HEAD에서 이 파일만 다시 돌리면 55개 모두 통과, 기준 51383a31에서도 통과. 이 기능은 `src/components/autoUpload`를 고치지 않음.

`sdd status schedule`: AC 66개 모두 시험과 이어져 있고 최근 결과 GREEN.
