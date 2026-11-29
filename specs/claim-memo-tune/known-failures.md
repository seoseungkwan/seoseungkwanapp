# claim-memo-tune 끝 검사에서 이 PC 탓으로 본 실패 (2026-11-29, e1678505)

전체 `vitest run --no-file-parallelism`: 47,485개 중 4개 실패(파일 3). 모두 이 기능과 상관없고 claim-learn 끝 검사(specs/claim-learn/known-failures.md)와 같은 이 PC 탓이다.

| 시험 파일 | 수 | 까닭 |
|---|---|---|
| `src/components/landing/rules.test.ts` | 2 | 윈도우 `\` 경로(알려진 것, 기준 판에서도 실패) |
| `e2e/lib/envFile.test.ts`·`e2e/lib/session.test.ts` | 2 + 파일 1 | e2e 권한(알려진 것) |

그 밖: tsc 0 · lint 오류 0(경고 18은 원래) · `npm run build` 통과. 도우미(helper/)는 바뀐 것이 없어 dotnet 시험은 돌리지 않았다.

## 고친 것까지 합친 판(08603c61) 다시 돌림

47,490개 중 9개 실패(파일 4): 위 4개 + `helper/tests/sheet-core.dotnet.test.ts` 5개. 도우미는 바뀐 것이 없고, 그 파일만 혼자 다시 돌리면 6/6 통과(다른 시험과 dotnet을 함께 돌려 생긴 것, 알려진 것). tsc 0 · lint 오류 0(경고 18) · build 통과.

## 11-29 오후 — 켜고 끄는 칸·바로 고치기·복사하면 다음 사람까지 합친 판

- 2eec5f0d 전체(`--no-file-parallelism`): 47,637개 중 6개 실패(파일 4) = 위 landing 2 · e2e 2 + 파일 1 + `src/components/ui/classes.test.ts` 2(새 실패: MemoDetail React key `text-${at}`를 클래스 글자로 잡음 → 8e3484d4에서 `piece${at}`로 고침).
- 8e3484d4 `src/components`·`src/lib`·`src/workers`·guardrails: 38,863개 중 4개 실패 = landing 2 + `src/lib/analytics/aggregate.test.ts` '10만 줄 1초' 2(PC가 바쁠 때, 알려진 것). classes.test 통과. tsc 0 · lint 오류 0 · build 통과.

## 11-29 저녁 — 빈칸 [빼기](TASK-15)까지 합친 판 19943408

- tsc·lint·build 모두 0. vitest(src/components·lib·workers·guardrails) 38,885 중 10 실패, 모두 이 PC 탓.
- 랜딩 rules.test 2(`\` 경로)·aggregate.test 3(10만 줄 1초 — 영상·설명서 일꾼이 같이 돌아 PC가 바쁨): 원래 이 PC에서만 나는 것.
- SheetSettings 2·RxPickerSection 1·runAnalysis 1·StatsScreen 1: 5초 넘김(같은 까닭). 이 기능은 그 파일들을 건드리지 않았고(592715b3과 차이 없음), 혼자 다시 돌리니 4파일 352개 모두 통과.

## 11-29 밤 — 부위로 알아볼 차트 말(TASK-16·17)까지 합친 판

- tsc·lint·build 모두 0. vitest(src/components·lib·workers·guardrails) 39,016 중 5 실패, 모두 이 PC 탓.
- 랜딩 rules.test 2(윈도우 경로)·aggregate.test 2(10만 줄 1초, PC 바쁨): 원래 이 PC에서만 나는 것.
- PatientsEntry 1(시간 넘김): 이 기능은 그 파일을 건드리지 않았고(5657b050과 차이 없음) 혼자 다시 돌리니 69개 모두 통과.
