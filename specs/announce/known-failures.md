# 알려진 실패 (announce, 2026-12-05)

전체 검사(feat-announce b7a3fe1d, `--no-file-parallelism`): tsc 0 · lint 0 오류(경고 18, 이 기능이 안 건드린 줄 — shell.test.tsx 53줄 `_props`도 기준에 있던 줄이 내려온 것) · build 통과(`/announce` 생김) · vitest 53,695 중 4 실패(파일 3), 53,691 통과. 도우미·확장 코드는 안 바뀜(`git diff --stat 98450b89 -- helper helper-erp extension` 비어 있음)이라 dotnet 시험은 안 돌림.

이 PC(윈도우)에서 원래 나는 실패 — 기준 98450b89에서 같은 3파일을 따로 돌려도 똑같이 4개 실패(파일 3), 이 기능과 상관없음(이 기능은 세 파일·`src/components/landing`·`e2e/lib`를 고치지 않음):
- `src/components/landing/rules.test.ts` AC-212.4·AC-420.3 — 윈도우 `\` 경로
- `e2e/lib/envFile.test.ts` AC-005.2 둘 — 윈도우 파일 권한(600)
- `e2e/lib/session.test.ts` — e2e 묶음(시험 0개, 경로가 `C:\C:\…`로 겹쳐 ENOENT)

`sdd status announce`: AC 52개 모두 시험과 이어져 있고 최근 결과 GREEN.
