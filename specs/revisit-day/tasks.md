# 작업 분할: 리비짓 엑셀을 리비짓 양식(날짜 지정) 그대로 (revisit-day)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`, `- 차례:`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
>
> **할 순서**: Phase 1(TASK-1 계산·파일) → Phase 2(TASK-2 Worker · TASK-3 화면, 동시에) → Phase 3(전체 검사·검토 한 번).
> Phase 1이 끝나면 Phase 2 파일(RevisitPanel·RevisitTable·RevisitUndecided·useRevisitSettings·usePatientsWorker.test·handler)에서 `tsc` 오류가 나는 것은 예상된 것이다(Phase 2가 고친다).
> 시험 자료(이름·전화·차트번호·날짜)는 모두 지어낸 값이다. 실제 환자 파일·비트 자료·리비짓 양식 원본 파일을 열지 않는다. 화면은 PC 모양만 만든다. SQL·도우미·확장 변경 없음.

## TASK-1: 7칸 줄 계산과 리비짓 양식 파일 (순수 함수, 환자 자료 구역)
- REQ: REQ-8601, REQ-8602, REQ-8603, REQ-8604
- AC: AC-8601.1, AC-8601.2, AC-8601.3, AC-8601.4, AC-8601.5, AC-8602.2, AC-8603.2, AC-8603.4, AC-8604.2, AC-8604.3
- Files: src/lib/patients/revisit.ts, src/lib/patients/revisit.test.ts, src/lib/patients/revisitExcel.ts, src/lib/patients/revisitExcel.test.ts, src/lib/patients/excel.ts, src/lib/patients/excel.test.ts, src/types/patients.ts
- Tests: src/lib/patients/revisit.test.ts, src/lib/patients/revisitExcel.test.ts, src/lib/patients/excel.test.ts
- TDD: required — revisit: 내일 하루(월말·연말), 그날 줄만(F/U 예정만·조건부 뺌, 정기 주사 예정일), 이름 차례, 안 넣은 분만·뺀 수(그날 줄 + 날짜 미정), 날짜 미정 줄, 7칸 채우기(주사·F/U·정기 주사 빈칸이면 종류 이름, 전화 숫자만, 주민번호 빈칸), 빈 줄, 날짜 미정 넣은 줄, 칸 문제(환자명·예약시간), 처음 넣는 값 읽기(옛 status·memo 버림, 틀린 칸만 기본)·검사(length·time·url·private), 파일 이름 둘(날짜 아님), revisit.ts가 `xlsx`·`fflate`·`./revisitExcel`을 불러오지 않음(지금 xlsx 시험을 넓힘). revisitExcel: `XLSX.read`로 다시 읽어 시트 이름·머리 7칸·예시 줄(E2 0.625 h:mm)·환자 줄 값·글자 칸 `@`(앞자리 0·`=`로 시작하는 글)·예약시간 시간 칸·빈칸 값 없음·H3·H4 안내 글, `unzipSync`로 styles.xml(`Malgun Gothic`·F7CAAC·AAAAAA·cellXfs 일곱·cellStyleXfs·cellStyles)·sheet1.xml(cols 너비 여덟·showGridLines 0·ht 16.5·mergeCell H4:H13·N이 많을 때 줄 수)·XML 글자 바꿈·제어 글자 빼기, 틀린 줄 던짐. excel.ts는 옛 리비짓 부분과 그 시험만 없앤다. types는 design.md 2-3만
- 차례: Phase 1

## TASK-2: Worker — 7칸 줄과 하루 파일
- REQ: REQ-8605
- AC: AC-8605.1, AC-8605.2
- Files: src/workers/patients/jobs.ts, src/workers/patients/jobs.test.ts, src/workers/patients/handler.ts, src/workers/patients/handler.test.ts
- Tests: src/workers/patients/jobs.test.ts, src/workers/patients/handler.test.ts
- TDD: required — readRevisitRows 7칸만(10칸·6칸·글 아닌 칸·101자·0줄·1,001줄 null), revisit-excel `day`로 파일 이름 `리비짓_FU_{day}.xlsx`·`리비짓_정기주사_{day}.xlsx`·count, 받은 바이트가 Sheet1 양식(머리·예시 줄), `day`가 날짜 아님·틀린 줄·예약시간 틀림(만들기가 던짐) → `E-PATIENTS-EXCEL`
- 차례: Phase 2

## TASK-3: 화면 — 넣을 날짜 하루 · 7칸 표 · 처음 넣는 값 여섯
- REQ: REQ-8602, REQ-8603, REQ-8604
- AC: AC-8602.1, AC-8602.3, AC-8602.4, AC-8603.1, AC-8603.3, AC-8603.4, AC-8603.5, AC-8603.6, AC-8603.7, AC-8604.1, AC-8604.2, AC-8604.3
- Files: src/components/patients/RevisitPanel.tsx, src/components/patients/RevisitPanel.test.tsx, src/components/patients/rows/RevisitTable.tsx, src/components/patients/rows/RevisitTable.test.tsx, src/components/patients/rows/RevisitUndecided.tsx, src/components/patients/rows/RevisitUndecided.test.tsx, src/components/patients/useRevisitSettings.ts, src/components/patients/useRevisitSettings.test.ts, src/components/patients/FollowupTool.test.tsx, src/components/patients/RecallTool.test.tsx, src/components/patients/PatientsScreen.test.tsx, src/components/patients/usePatientsWorker.test.ts
- Tests: src/components/patients/RevisitPanel.test.tsx, src/components/patients/rows/RevisitTable.test.tsx, src/components/patients/rows/RevisitUndecided.test.tsx, src/components/patients/useRevisitSettings.test.ts, src/components/patients/FollowupTool.test.tsx, src/components/patients/RecallTool.test.tsx, src/components/patients/PatientsScreen.test.tsx, src/components/patients/usePatientsWorker.test.ts
- TDD: required — 세 도구 화면 시험(FollowupTool·RecallTool·PatientsScreen)의 옛 리비짓 기대(기간 줄 수·메모 칸·`today`·옛 노란 줄 글)는 새 모양(넣을 날짜 하루·7칸·`day`·새 노란 줄)으로 고치고 합성 날짜를 넣을 날짜에 맞춘다, usePatientsWorker.test의 revisit-excel 메시지는 `day`·7칸으로. 처음 날짜 내일·[바꾸기] 날짜 칸·고친 날로 줄 다시 만듦·날짜 바꾸면 고침·더한 줄·뺀 줄·넣은 줄 지움(방금 받은 파일은 남음), 쉬는 날 노란 줄(일요일·휴진일, 아니면 없음), 표 머리 7칸·자리 글·진료상태/예약일자/메모 없음·[다음 진료일로] 없음, 설명 글 둘, 받기 막는 칸 글, 차례 글 셋(파일 이름·날짜 굵게), 날짜 미정 날짜 칸 없음·설명 날짜·[넣기] → 표 끝, 받기 메시지 `day`·7칸, 처음 넣는 값 여섯 칸·안내 글·거절 글, 저장이 여섯 칸만 보냄. 글은 requirements 그대로
- 차례: Phase 2

## Phase 3: 전체 검사·검토 한 번 (코드 작업 아님)
- `npx tsc --noEmit -p .` · `npm run lint` · `npm run build` · `npx vitest run --no-file-parallelism`(기준 커밋 769f5d83과 견줌) · 독립 검토 한 번 · 하네스로 화면 사진(합성 자료)과 받은 파일을 엑셀 모양으로 확인 · 합성 자료로 만든 파일을 이 PC의 엑셀로 열어 고침(복구) 창이 뜨지 않는지 본다(엑셀이 없으면 그렇다고 적는다)
