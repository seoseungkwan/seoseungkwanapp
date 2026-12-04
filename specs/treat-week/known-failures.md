# 알려진 실패 (treat-week + rx-once-doctor 합친 갈래 feat-stats-1204, 2026-12-04)

전체 검사(feat-stats-1204, 두 기능 합친 뒤): tsc 0 · lint 0 오류(경고 18, 이 두 기능이 안 건드린 파일) · build 통과 · vitest 52,004 중 5 실패(파일 4).

- `src/components/ui/classes.test.ts` AC-204.6 — 새 실패였음: `OnceDoctorsSection.tsx`·`RxMonthOnceSection.tsx`의 `mt-2.5`(간격 단계 밖). rx-once-doctor TASK-7(54b439ca)로 고침, 고친 뒤 통과 확인.

이 PC(윈도우)에서 원래 나는 실패 — 12-03 stats-snapshot known-failures와 같음, 이 기능과 상관없음:
- `src/components/landing/rules.test.ts` AC-212.4·AC-420.3 — 윈도우 `\` 경로
- `e2e/lib/envFile.test.ts` AC-005.2 둘 — 윈도우 파일 권한(600)
- `e2e/lib/session.test.ts` — e2e 묶음(시험 0개로 실패)

최종 검토 FIX 1(저장본 길 처방 묶음 읽기 실패 → '묶음 없음' 상자)은 treat-week TASK-11(7dfc1463)로 고침.
