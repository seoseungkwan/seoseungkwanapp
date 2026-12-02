# 이 PC에서 원래 나는 실패 (stats-tabs)

## 확인
- 날짜: 2026-12-02
- 판: f6e5eaad
- 명령: `npx vitest run --no-file-parallelism`
- 결과: 시험 49,871개 가운데 7개 실패
- tsc·lint·build는 모두 통과했다.

## 새로 생긴 실패 (고침)
- `src/lib/storage/stats.test.ts`의 AC-8808.7 하나.
- 까닭: 출처 이름 표 `SOURCE_NAME`이 `tabs/statsTabs.ts`로 옮겨졌다.
- 고친 곳: 19b5e107. 시험이 읽는 파일만 바꿨다(design 결정).
- 고친 뒤 확인: 그 뒤에 바뀐 파일과 그 시험을 돌렸고, 399개 모두 통과했다.

## 원래 나는 실패 (나머지 6개)
나머지 6개는 바탕 판에서도 똑같이 실패한다. 바탕 판은 `feat-revisit-day`의 dec967b1과 aa11a167이다.
- 목록과 까닭: `specs/revisit-day/known-failures.md`
- 해당 시험:
  - `envFile` AC-005.2 둘
  - `session.test` (한국어 경로)
  - landing `rules.test` 둘
  - `AutoUpload` AC-8021.1과 AC-8024.7
