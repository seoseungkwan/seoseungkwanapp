# 이 PC(윈도우)에서 원래 나는 실패 — inj-week 마지막 전체 검사

2026-12-03, `npx vitest run --no-file-parallelism`(TASK-1~4·6·7을 합친 99fbb639): 파일 1,005개 중 3개 실패, 시험 50,213개 중 4개 실패.
모두 이 기능이 건드리지 않은 파일이고 gcal-nostaff·stats-tabs known-failures.md와 같은 줄이다(새 실패 없음).

- `src/components/landing/rules.test.ts` AC-212.4 · AC-420.3 — 윈도우 `\` 경로
- `e2e/lib/envFile.test.ts` AC-005.2 ×2 — 윈도우 파일 권한(600/644)
- `e2e/lib/session.test.ts` (시험 0개, 파일 실패) — 한국어 경로

그 뒤 TASK-5(화면)와 최종 검토 손질(32d831ba)을 합친 HEAD에서: 바뀐 시험 파일 셋 + 울타리·토큰·글꼴·classes·월간 보고서·보고 칸·계산·Worker 시험 13개 파일 1,816개 통과,
`npx tsc --noEmit` 통과, `npm run lint` 오류 0(경고 18은 바꾼 파일 밖), `npm run build` 통과.
인쇄: 확인 도구로 실제 PDF(print 매체, `@page inj-week`)를 만들어 한 달 2쪽 · 원장님 한 분 2쪽 · 덜 불러온 달 2쪽 · 최근 3달 6쪽, 모두 A4 가로(842×595pt).
