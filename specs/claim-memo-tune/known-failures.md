# claim-memo-tune 끝 검사에서 이 PC 탓으로 본 실패 (2026-11-29, e1678505)

전체 `vitest run --no-file-parallelism`: 47,485개 중 4개 실패(파일 3). 모두 이 기능과 상관없고 claim-learn 끝 검사(specs/claim-learn/known-failures.md)와 같은 이 PC 탓이다.

| 시험 파일 | 수 | 까닭 |
|---|---|---|
| `src/components/landing/rules.test.ts` | 2 | 윈도우 `\` 경로(알려진 것, 기준 판에서도 실패) |
| `e2e/lib/envFile.test.ts`·`e2e/lib/session.test.ts` | 2 + 파일 1 | e2e 권한(알려진 것) |

그 밖: tsc 0 · lint 오류 0(경고 18은 원래) · `npm run build` 통과. 도우미(helper/)는 바뀐 것이 없어 dotnet 시험은 돌리지 않았다.
