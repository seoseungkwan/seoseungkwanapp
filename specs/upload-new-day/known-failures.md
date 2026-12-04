# 알려진 실패 (upload-new-day, 2026-12-04)

전체 검사(feat-upload-new-day 0cac7d63, 파일 동시 실행): tsc 0 · lint 0 오류(경고 18, 이 기능이 안 건드린 파일) · build 통과 · vitest 52,508 중 16 실패(파일 14).

PC가 바빠 난 시간 초과 — 실패한 11파일을 `--no-file-parallelism`으로 다시 돌려(582d0a55) 1,004개 모두 통과:
- AutoUpload.test.tsx(전체 검사 도중 이 파일을 고침 — 고친 뒤 따로 45 통과 두 번), LogoMark, SheetSettings, revenue/parts, PeriodSummary, ui/classes, ai/boundary, analytics/aggregate("10만 줄 1초"), forms/rules, payload/uisarang, helper input-replace.dotnet

이 PC(윈도우)에서 원래 나는 실패 — 이 기능과 상관없음(treat-week·stats-snapshot known-failures와 같음):
- `src/components/landing/rules.test.ts` AC-212.4·AC-420.3 — 윈도우 `\` 경로
- `e2e/lib/envFile.test.ts` AC-005.2 둘 — 윈도우 파일 권한(600)
- `e2e/lib/session.test.ts` — e2e 묶음(시험 0개로 실패)

`sdd status`가 AC-2502.1·AC-2502.2를 REQ-2501 밑 '시험 없음'으로 적는 것은 글 읽기 탓이다: AC-2501.8 글 안에 그 번호를 적어서다. 시험은 `runUpload.test.ts`(AC-2502.1·2502.3)·`plan.test.ts`·`plan.snapshot.test.ts`(AC-2502.2)에 있다(최종 독립 검토 확인).

최종 독립 검토 FIX 둘(새 날짜에 again을 지우지 않음 · '날짜가 바뀌면 다시 3번' 시험 없음)은 582d0a55로 고침. 참고로 남긴 것: 통로 비킴 뒤 다시 시작은 하루 3번 셈에 들지 않는다(design.md '위험'의 "3번 한도가 비트 읽기를 묶는다"는 조금 넓게 말함).
