# 이 PC에서 원래 나는 실패 (revisit-day · stats-view-load · stats-save-batch 합친 판)

확인: 2026-12-02, 합친 판 dec967b1(운영 aed98efe 포함), `npx vitest run --no-file-parallelism`.
결과: 시험 파일 4개 실패(993개 중) · 시험 6개 실패(49,628개 중).
tsc·lint·build는 모두 통과했다.

모든 실패가 바탕 769f5d83(세 갈래가 갈라져 나온 곳)에서도 똑같이 난다. 세 기능이 만든 실패는 없다.

| 시험 | 실패 까닭 |
|---|---|
| `e2e/lib/envFile.test.ts` AC-005.2 둘 | 윈도우는 파일 권한 600·644가 없다 |
| `e2e/lib/session.test.ts` (파일 전체) | 한국어 폴더 이름이 `URL.pathname`에서 `%EC…`로 바뀌어 `src`를 못 찾는다(`C:\C:\…`) |
| `src/components/landing/rules.test.ts` AC-212.4 · AC-420.3 | `\` 경로 |
| `src/components/autoUpload/AutoUpload.test.tsx` AC-8021.1 · AC-8024.7 | 바탕 769f5d83에서도 실패한다. 이 세 기능과 상관없다 |
