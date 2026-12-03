# 이 PC(윈도우)에서 원래 나는 실패 — gcal-nostaff 마지막 전체 검사

2026-12-03, HEAD 0eeeebb4, `npx vitest run --no-file-parallelism` (3207초): 파일 999개 중 3개 실패, 시험 49,901개 중 4개 실패.
모두 이 기능이 건드리지 않은 파일이고 stats-tabs·revisit-day known-failures.md와 같은 줄이다(새 실패 없음).

- `src/components/landing/rules.test.ts` AC-212.4 · AC-420.3 — 윈도우 `\` 경로
- `e2e/lib/envFile.test.ts` AC-005.2 ×2 — 윈도우 파일 권한(600/644)
- `e2e/lib/session.test.ts` (시험 0개, 파일 실패) — 한국어 경로

그 밖: `npx tsc --noEmit` 통과, `npm run lint` 오류 0(경고 18은 바꾼 파일 밖), `npm run build` 통과, 독립 검토 PASS.
`sdd status`의 'REQ-9503 | AC-9501.4 | 없음' 줄은 requirements.md 범위 밖 줄이 AC 번호를 글로 적어서 생긴 헛줄이다(진짜 AC-9501.4는 gsync.test.ts GREEN).
