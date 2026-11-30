# 작업 분할: 환자 탭 엑셀로 받기 · 리비짓 캘린더용 엑셀

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`, `- 차례:`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
>
> **할 순서**: 먼저 할 일 → Phase 1(TASK-1 DB · TASK-2 계산·모양 · TASK-3 저장 층·오류 번호, 파일이 겹치지 않아 동시에) → Phase 2(TASK-4 Worker · TASK-5 리비짓 칸 화면 · TASK-6 설정 칸, 동시에) → Phase 3(TASK-7 네 도구에 잇기) → Phase 4(전체 검사·검토 한 번).
> 시험 자료(이름·전화·차트번호·날짜)는 모두 지어낸 값이다. 실제 환자 파일·비트 자료를 열지 않는다. 화면은 PC 모양만 만든다(휴대폰 전용 모양 없음).

## 먼저 할 일 (코드 작업 아님)
1. 시안 `docs/mockups/patients-excel/index.html`은 2026-12-01 승인됐다(시안 2). 설정 탭 '리비짓 캘린더' 칸(AC-9603.3·9603.4)은 시안에 없다 → 시안에 그 칸 상태를 하나 더해 승인받거나, 사용자가 이 명세 글(design.md 8절)을 그 칸의 승인으로 본다고 말해야 TASK-6 화면 코드를 시작한다
2. 사용자가 `/sdd approve patients-excel`을 입력한다
3. SQL `supabase/migrations/20261201100000_revisit_settings.sql`은 사용자가 Supabase SQL Editor에 직접 붙인다(배포 전, design.md 10절). 일꾼은 SQL을 실행하지 않는다

## TASK-1: DB 표 revisit_settings (migration + RLS 시험)
- REQ: REQ-9603
- AC: AC-9603.5, AC-9603.6
- Files: supabase/migrations/20261201100000_revisit_settings.sql, supabase/revisitSettings.rls.test.ts
- Tests: supabase/revisitSettings.rls.test.ts
- TDD: required — `supabase/uisarangUpload.rls.test.ts`와 같은 방법(PGlite, 지금 모든 migration → 이 파일 → 한 번 더): 머리 주석(무엇·실행·먼저·두 번·관문·명세 번호)·LF, 칸·기본값(enabled 거짓·defaults `{"v":1}`)·열쇠·병원 지우면 같이 지움, RLS 켜짐·anon/PUBLIC 권한 없음·authenticated 읽기와 두 칸 넣기·고치기만(hospital_id·updated_at 42501, 지우기 42501), defaults 제약(객체·v=1·4,096바이트·NULL 막힘, is true), 원장 내 병원 줄 넣기·읽기·고치기(PostgREST upsert 흉내 — enabled만 / defaults만 보내도 다른 칸이 그대로), 다른 병원·데스크·대기·거절·병원 없음 0줄, 관리자 보는 중 안 보임·쓰기 막힘, 트리거, 두 번 돌려도 같음, 이 표 밖은 안 바뀜. 설계 SQL 글은 design.md 6절
- 차례: Phase 1

## TASK-2: 리비짓 줄·엑셀 파일 계산과 모양 (순수 함수, 환자 자료 구역)
- REQ: REQ-9602, REQ-9604, REQ-9605, REQ-9606, REQ-9607, REQ-9608
- AC: AC-9602.2, AC-9602.3, AC-9602.4, AC-9602.5, AC-9602.6, AC-9604.3, AC-9604.4, AC-9604.5, AC-9605.2, AC-9605.3, AC-9605.4, AC-9605.6, AC-9605.7, AC-9606.1, AC-9606.2, AC-9607.2, AC-9607.3, AC-9608.2
- Files: src/lib/patients/revisit.ts, src/lib/patients/revisit.test.ts, src/lib/patients/excel.ts, src/lib/patients/excel.test.ts, src/types/patients.ts
- Tests: src/lib/patients/revisit.test.ts, src/lib/patients/excel.test.ts
- TDD: required — revisit: 넣을 날짜 T+1~T+30(월말·연말), F/U 예정만·조건부 뺌·기간 안·예약일자→이름 차례, 정기 주사 기간 안, 안 넣은 분만·뺀 수, 날짜 미정 거르기, 10칸 채우기(주사→주사·F/U→진료·정기 주사 빈칸이면 종류 이름), 전화 숫자만, 주민번호 빈칸, 빈 줄·날짜 미정 줄, 처음 넣는 값 읽기(틀린 칸만 기본)·검사(길이·시각·주소 re-visit.kr·https 붙임·개인정보 모양), 휴대폰 판단, 일요일·휴진일·휴진 요일(병원 정보 없음 → 일요일만), 다음 진료일(60일), 칸 문제(이름·날짜·시각), `v|` 열쇠. excel: 네 시트 칸·값(○·YYYY-MM-DD·종류 글·묶음 이름·숫자 칸)·시트 이름·파일 이름, 글자 칸과 `@` 서식(앞자리 0, `=`로 시작하는 글이 수식 아님 — `XLSX.read`로 다시 읽어 확인), Receptions 시트·머리 10칸 차례·빈 값 칸 없음·전화 줄표 뺌. `types/patients.ts`는 design.md 3-2(줄 `revisit?`, Revisit 모양, 메시지, RevisitRequest/RevisitReply)만 더한다
- 차례: Phase 1

## TASK-3: 리비짓 설정 저장 층과 오류 번호
- REQ: REQ-9601, REQ-9603, REQ-9607, REQ-9608
- AC: AC-9601.4, AC-9603.7, AC-9607.3, AC-9608.1
- Files: src/lib/storage/revisitSettings.ts, src/lib/storage/revisitSettings.test.ts, src/types/errors.ts, src/lib/errors.ts, src/lib/errors.test.ts
- Tests: src/lib/storage/revisitSettings.test.ts, src/lib/errors.test.ts
- TDD: required — 줄 없음 → 꺼짐·defaults null, 줄 있음 그대로 옮김, 읽기 실패 `E-PATIENTS-SETTINGS-READ`, enabled만 upsert(onConflict hospital_id, 몸통에 enabled만), defaults만 upsert(`{v:1, …}`), 저장 실패 `E-PATIENTS-SETTINGS-SAVE`, 몸통에 hospital_id·updated_at 없음. 오류 번호 셋(design.md 3-4 글, '병원' 낱말 없음)을 번호 목록 시험에 더한다
- 차례: Phase 1

## TASK-4: Worker — 엑셀 메시지와 리비짓 표시
- REQ: REQ-9601, REQ-9602, REQ-9606, REQ-9608
- AC: AC-9601.3, AC-9601.4, AC-9602.1, AC-9602.3, AC-9602.5, AC-9606.1, AC-9606.2, AC-9606.3, AC-9606.4, AC-9606.5, AC-9606.8, AC-9608.2, AC-9608.3, AC-9608.4
- Files: src/workers/patients/jobs.ts, src/workers/patients/jobs.test.ts, src/workers/patients/handler.ts, src/workers/patients/handler.test.ts
- Tests: src/workers/patients/jobs.test.ts, src/workers/patients/handler.test.ts
- TDD: required — excel 넷(고르기로 만든 줄 = filtered 줄, 차례·장기 미방문 전부, 예약·장기 미방문 차트번호를 읽은 명단에서, 보기 모양·명단 없음 → E-PATIENTS-EXCEL, ask·tool 그대로 답), revisit-excel(줄 수·10칸·100자 검사, 답 바이트), revisit-mark(`v|`만·안쪽 열쇠가 F/U 줄·날짜 미정·정기 주사 줄일 때만·하나라도 틀리면 모두 거절·저장 못 불러옴 → 그 번호·켜기/끄기·저장 한 번·열쇠마다 marked·저장 뒤 views 다시 보냄), build/withMarks의 `revisit`(줄·날짜 미정), pruneMarks `v|` 규칙(보기 모양 없음 → 그대로), contact_counts·`f|`·`r|`·`s|`·`l|`·mark-many 그대로, store.save 몸통 모양 그대로. 줄 모양을 통째로 견주는 지금 기대값에는 `revisit: false`만 더한다(AC-9608.4)
- 차례: Phase 2 (TASK-2 뒤)

## TASK-5: 리비짓 캘린더용 칸 화면 (F/U·정기 주사가 같이 쓰는 부품)
- REQ: REQ-9604, REQ-9605, REQ-9606, REQ-9607, REQ-9608
- AC: AC-9604.1, AC-9604.2, AC-9604.3, AC-9604.4, AC-9604.6, AC-9604.7, AC-9604.8, AC-9604.9, AC-9605.1, AC-9605.2, AC-9605.3, AC-9605.4, AC-9605.5, AC-9605.6, AC-9605.7, AC-9606.3, AC-9606.5, AC-9606.6, AC-9606.7, AC-9607.1, AC-9607.3, AC-9607.4, AC-9607.5, AC-9608.1, AC-9608.2, AC-9608.4
- Files: src/components/patients/RevisitPanel.tsx, src/components/patients/RevisitPanel.test.tsx, src/components/patients/rows/RevisitTable.tsx, src/components/patients/rows/RevisitTable.test.tsx, src/components/patients/rows/RevisitUndecided.tsx, src/components/patients/rows/RevisitUndecided.test.tsx, src/components/patients/useRevisitSettings.ts, src/components/patients/useRevisitSettings.test.ts, src/components/patients/saveFile.ts, src/components/patients/saveFile.test.ts, src/components/common/Icon.tsx, src/components/common/Icon.test.tsx
- Tests: src/components/patients/RevisitPanel.test.tsx, src/components/patients/rows/RevisitTable.test.tsx, src/components/patients/rows/RevisitUndecided.test.tsx, src/components/patients/useRevisitSettings.test.ts, src/components/patients/saveFile.test.ts, src/components/common/Icon.test.tsx
- TDD: required — 시안 글 그대로(제목·설명·넣을 날짜·바꾸기·안 넣은 분만·뺀 수·머리 칸·자리 글·이름표·알림 줄·표 아래·차례 셋·빈 상자·처음 넣는 값 여덟 칸·저장 줄), 칸 고치기·파란 칸·되돌리면 보통, 줄 더하기·×, 노란 칸·[다음 진료일로], 빨간 칸·휴대폰 아님, 칸 문제면 받기 막힘, 날짜 미정 [넣기]·빼면 돌아옴, 받기 → revisit-excel → saveFile → revisit-mark(명단 줄만) → 고침 지움, 다시 받기(표시 안 함)·표시 지우기(끄기), 표시 실패 줄, 표시 못 불러옴 줄, 처음 넣는 값 저장·거절 까닭·저장 실패 줄·고치지 않은 칸만 따라감, [리비짓 열기] 링크·빈 주소 막힘, 서버·브라우저 저장소로 줄이 가지 않음(supabase 흉내에 이름·전화·차트번호 없음). `post`·`listen`은 types/patients의 RevisitRequest·RevisitReply로 받는다(usePatientsWorker를 기다리지 않음). Icon 그림 셋(`download`·`plus`·`external`, 시안 SVG 그대로)을 더하고 이름 목록 시험만 고친다
- 차례: Phase 2 (TASK-2·TASK-3 뒤)

## TASK-6: 설정 탭 '리비짓 캘린더' 칸
- REQ: REQ-9603, REQ-9608
- AC: AC-9603.3, AC-9603.4, AC-9608.4
- Files: src/components/settings/RevisitSetting.tsx, src/components/settings/RevisitSetting.test.tsx, src/components/settings/SettingsPage.tsx, src/app/(app)/settings/page.test.tsx, src/components/settings/viewMode.test.tsx
- Tests: src/components/settings/RevisitSetting.test.tsx, src/app/(app)/settings/page.test.tsx, src/components/settings/viewMode.test.tsx
- TDD: required — 자리(현금 시재 다음·데스크 계정 앞), 줄 없음 = 꺼짐, 바꾸면 enabled만 저장·저장 중 막힘·`저장했어요`·실패면 되돌림+오류 카드, 읽기 실패 카드+[다시 불러오기], 보는 중 읽기만. 지금 설정 화면 시험은 새 칸 읽기 흉내만 더한다
- 차례: Phase 2 (TASK-3 뒤, 먼저 할 일 1이 끝난 뒤)

## TASK-7: 네 도구에 잇기 — [엑셀로 받기] · [리비짓 캘린더용 엑셀] · 칩
- REQ: REQ-9601, REQ-9603, REQ-9604, REQ-9606, REQ-9608
- AC: AC-9601.1, AC-9601.2, AC-9601.3, AC-9601.4, AC-9603.1, AC-9603.2, AC-9604.1, AC-9606.5, AC-9608.1, AC-9608.2, AC-9608.4
- Files: src/components/patients/ExcelButton.tsx, src/components/patients/ExcelButton.test.tsx, src/components/patients/FollowupTool.tsx, src/components/patients/FollowupTool.test.tsx, src/components/patients/RecallTool.tsx, src/components/patients/RecallTool.test.tsx, src/components/patients/ReservationTool.tsx, src/components/patients/ReservationTool.test.tsx, src/components/patients/LapsedTool.tsx, src/components/patients/LapsedTool.test.tsx, src/components/patients/PatientsScreen.tsx, src/components/patients/PatientsScreen.test.tsx, src/components/patients/usePatientsWorker.ts, src/components/patients/usePatientsWorker.test.ts, src/components/patients/rows/FollowupRows.tsx, src/components/patients/rows/FollowupRows.test.tsx, src/components/patients/rows/RecallRows.tsx, src/components/patients/rows/RecallRows.test.tsx
- Tests: src/components/patients/ExcelButton.test.tsx, src/components/patients/FollowupTool.test.tsx, src/components/patients/RecallTool.test.tsx, src/components/patients/ReservationTool.test.tsx, src/components/patients/LapsedTool.test.tsx, src/components/patients/PatientsScreen.test.tsx, src/components/patients/usePatientsWorker.test.ts, src/components/patients/rows/FollowupRows.test.tsx, src/components/patients/rows/RecallRows.test.tsx
- TDD: required — 단추 자리·묶음(시안 차례), 줄 없음·답 기다림이면 막힘, 누르면 그 도구 고르기를 실은 excel·같은 ask 답만·saveFile·알림 줄 두 가지, 리비짓 사용 꺼짐/읽는 중/실패면 [리비짓 캘린더용 엑셀] 없음·켜짐이면 있음과 aria-expanded·펼침 자리(단추 줄 아래·표 위), PatientsScreen이 설정·휴진 정보(병원 정보 ready·saved일 때만)를 넘김, usePatientsWorker가 excel 답을 듣는 쪽에 넘김, F/U·정기 주사 PC 표 이름 옆 `리비짓에 넣음` 칩(휴대폰 줄 그대로). 지금 도구 시험의 기대값은 그대로다
- 차례: Phase 3 (TASK-4·TASK-5 뒤)

## TASK-8: 새 칸 자리 때문에 바뀌는 지금 시험 · 저장 오류 글 (2026-12-01 더함)
- REQ: REQ-9603, REQ-9607
- AC: AC-9603.3, AC-9603.4, AC-9607.3
- Files: src/components/settings/DeskAccounts.test.tsx, src/components/settings/TabAccessSettings.test.tsx, src/components/settings/InstallFilesCard.test.tsx, src/lib/errors.ts, src/lib/errors.test.ts
- Tests: src/components/settings/DeskAccounts.test.tsx, src/components/settings/TabAccessSettings.test.tsx, src/components/settings/InstallFilesCard.test.tsx, src/lib/errors.test.ts
- TDD: required — 설정 화면 칸 차례를 못 박은 지금 시험 셋(현금 시재 바로 다음 데스크 계정)은 AC-9603.3대로 `<CashFloatSetting />` → `<RevisitSetting />` → `<DeskAccounts />` 차례를 보게 고친다(InstallFilesCard 시험은 RevisitSetting 흉내 한 줄·칸 목록에 '리비짓 칸'). 시험 이름·다른 기대값은 그대로. `E-PATIENTS-SETTINGS-SAVE` 고치는 법 글을 design.md 3-4 새 글로 바꾸고, 그 글에 '고친 값은 그대로' 말이 없음을 시험한다
- 차례: Phase 3 뒤 (TASK-6·TASK-7 뒤)

## Phase 4: 전체 검사·검토 (코드 작업 아님)
- `npx tsc --noEmit` · `npm run lint`(울타리) · `npm test`(`src/guardrails.test.ts` 포함) · `npm run build`
- 독립 검토는 맨 끝에 한 번(사용자 지시)
- 화면 사진은 PC 폭만 찍어 시안과 견준다(F/U·정기 주사 펼침 칸·받은 뒤·네 도구 단추·설정 칸). 배포 뒤 우리 의원에서 리비짓 양식 파일을 한 번 올려 본다(design.md 9절)
