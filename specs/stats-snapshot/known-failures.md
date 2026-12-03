# 알려진 실패 (stats-snapshot + rx-month-once 합친 갈래, 2026-12-03 밤)

전체 검사(합친 갈래 feat-stats-snapshot, 6cab69c7 기준): tsc 0 · lint 0 오류(경고 18, 모두 이 두 기능이 안 건드린 파일) · build 통과 · vitest 51,568 중 4 실패(파일 3).

이 PC(윈도우)에서 원래 나는 실패 — 이 기능과 상관없음:
- `src/components/landing/rules.test.ts` AC-212.4·AC-420.3 — 윈도우 `\` 경로
- `e2e/lib/envFile.test.ts` AC-005.2 둘 — 윈도우 파일 권한(600)
- `e2e/lib/session.test.ts` — e2e 묶음(시험 0개로 실패)

PC가 바쁠 때만 나는 시간 초과(따로 돌리면 통과):
- `src/lib/payload/uisarang.test.ts` AC-8808.2(5초 넘음) — 따로 74 통과
- `src/lib/analytics/aggregate.test.ts` "10만 줄 1초" 셋 — 한가할 때 TASK-1 GREEN 기록

`sdd status`가 '시험 없음'으로 적는 두 줄은 글 읽기 탓이다(독립 검토 확인):
- AC-8808.2: AC-4202.3 글 안에 든 앞 기능 번호(uisarang·jsonbText 시험이 본다)
- AC-4205.1: requirements.md '시안과 다른 곳' 줄에 적혀 REQ-4206 칸으로 읽힘(ReportSection.test.tsx가 본다)
