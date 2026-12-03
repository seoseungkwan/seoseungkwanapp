# 작업 분할: 구글 예약 명단 → 리비짓 엑셀 · 주민등록번호 930710-1 (revisit-gcal)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`, `- 차례:`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 같은 Phase의 TASK는 파일을 함께 쓰지 않는다.
>
> **할 순서**: Phase 1(TASK-1 계산·모양) → Phase 2(TASK-2 Worker · TASK-3 리비짓 칸 · TASK-4 구글 받기 훅·통로, 동시에) → Phase 3(TASK-5 도구 붙이기) → Phase 4(전체 검사·검토 한 번).
> Phase 1이 끝나면 주민등록번호(`930710-1`)·전화번호 빈칸 막기 때문에 RevisitPanel·FollowupTool·RecallTool·PatientsScreen 시험의 옛 기대(빈 주민등록번호·빈 전화로 받기)와 `tsc`(RevisitTool `'gcal'`·새 메시지)가 깨지는 것은 예상된 것이다(Phase 2 TASK-3·TASK-2가 고친다).
> 시험 자료(이름·전화·차트번호·날짜·예약)는 모두 지어낸 값이다. 실제 환자 파일·비트 자료·리비짓 양식 원본을 열지 않는다. 화면은 PC 모양만 만든다. SQL·도우미·확장 변경 없음.

## TASK-1: 계산과 모양 — 한 분 한 줄 · 전화번호 찾기 · 930710-1 (순수 함수, 환자 자료 구역)
- REQ: REQ-9003, REQ-9004, REQ-9006, REQ-9007
- AC: AC-9003.1, AC-9003.2, AC-9003.3, AC-9003.4, AC-9004.1, AC-9004.2, AC-9004.3, AC-9004.4, AC-9006.1, AC-9006.3, AC-9007.1, AC-9005.3, AC-9005.8
- Files: src/lib/patients/revisitGcal.ts, src/lib/patients/revisitGcal.test.ts, src/lib/patients/revisit.ts, src/lib/patients/revisit.test.ts, src/lib/patients/followup.ts, src/lib/patients/followup.test.ts, src/types/patients.ts
- Tests: src/lib/patients/revisitGcal.test.ts, src/lib/patients/revisit.test.ts, src/lib/patients/followup.test.ts
- TDD: required — revisitGcal: 취소 빼기·`cancelled` 수, 묶기(같은 차트·차트 앞뒤 빈칸·차트 없음 같은 이름·차트도 이름도 없음 = 예약마다 한 줄·같은 차트 다른 이름은 첫 예약 이름), 가장 이른 시간 `HH:MM`(0:05 → `00:05`)·같은 시작은 id 차례, 진료항목(시작 차례·겹침 없음·빈 이름 뺌·`, `), 구글 예약 글(`{HH:MM} {종류} {N}분 ({표시})`·이름에 같은 `N분`이면 길이 없음·다른 `N분`이면 있음·이름 끝 `(표시)`면 표시 없음·표시 null·` · `), 줄 차례(시간 → 이름 → 열쇠), 줄 열쇠 `g|YYYYMMDD|차트`·`g|YYYYMMDD|#id`(이름 없음), 전화번호(①~④ 차례·앞 자료에 휴대폰이 없고 뒤 자료에 있으면 뒤 휴대폰·휴대폰이 없으면 처음 번호·앞자리 0 같은 차트·정기 주사 늦은 날 먼저·차트 없음·못 찾음 ''), fu(예정·next = 그날만, 조건부·다른 날 아님, 앞자리 0, F/U 보기 null), revisit·marksLoaded(marks null), `readGcalAppts`(2,000줄 됨·2,001줄 null·id 0자/65자·start −1/1440·len 1441·name 101자·chart 21자·staffMark 11자·cancelled 글자·배열 아님). revisit: 모든 줄 주민등록번호 `930710-1`(명단·날짜 미정·줄 더하기)·`initial`도 같은 값(파란 칸 아님), `revisitProblems`에 전화번호 빈칸·줄표/빈칸뿐(환자명·예약시간 그대로), `gcalRevisitRow` 7칸(처음 넣는 값 예약시간·진료항목을 쓰지 않음, 담당자만)·`fu`·`missed`, `revisitExcelName('gcal', day)` = `리비짓_예약_{day}.xlsx`·날짜 아님 `리비짓_예약.xlsx`, revisit.ts·revisitGcal.ts가 `xlsx`·`fflate`·`./revisitExcel`을 불러오지 않음. followup: `chartKeys` export(몸 그대로, 앞자리 0 시험 하나). types는 design.md 3-2의 모양만
- 차례: Phase 1

## TASK-2: Worker — gcal-list 답 · 다시 보내기 · 하루 파일 · v|g| 표시
- REQ: REQ-9004, REQ-9007
- AC: AC-9004.1, AC-9004.3, AC-9004.4, AC-9007.1, AC-9007.2, AC-9007.3, AC-9007.4, AC-9007.5
- Files: src/workers/patients/handler.ts, src/workers/patients/handler.test.ts, src/workers/patients/jobs.ts, src/workers/patients/jobs.test.ts
- Tests: src/workers/patients/handler.test.ts, src/workers/patients/jobs.test.ts
- TDD: required — gcal-list: 답 모양(ask·day·rows·cancelled·marksLoaded), F/U 전화표(build 뒤)·예약 명단·장기 미방문·정기 주사 기록으로 번호(앞 자료 없을 때 뒤), fu(F/U 보기 모양 예정 줄), `v|g|` 표시 → revisit, 저장 못 읽음 → marksLoaded 거짓, ask 정수 아님 → 답 없음, day·appts 틀림 → `E-BRIDGE-REJECTED`, 만들다 던짐 → `E-BRIDGE-BAD-REPLY`, build·저장 줄을 기다리지 않음. 다시 보내기: views를 보낼 때(표시 저장 settle·stored·build)와 list-view를 보낼 때 같은 ask로 새 값, 새 gcal-list가 오면 앞 것 버림, gcal-list 전에는 보내지 않음. revisit-mark: `v|g|` 이 Worker가 만든 열쇠만(날짜 바꾼 뒤 앞 날 열쇠도), 모르는 `v|g|`·섞임 → 모두 `E-BRIDGE-REJECTED`, 켜기·끄기. revisit-excel: tool `gcal` → 답 tool `revisit-gcal`·`리비짓_예약_{day}.xlsx`·count·Sheet1 양식, 틀림 → `E-PATIENTS-EXCEL`, F/U·정기 주사 그대로. pruneMarks: `v|g|` 오늘−31일 하루 앞 지움·그날 남김·날짜 모양 아님 남김·오늘 모름 남김, `v|f|`·`v|r|`·`s|`·`l|` 규칙 그대로
- 차례: Phase 2

## TASK-3: 리비짓 칸 — 구글 예약 갈래 · 세 칸 공통 글 · 표 칩
- REQ: REQ-9005, REQ-9006
- AC: AC-9005.1, AC-9005.2, AC-9005.3, AC-9005.4, AC-9005.5, AC-9005.6, AC-9005.7, AC-9005.8, AC-9005.9, AC-9006.1, AC-9006.2, AC-9006.3, AC-9006.4
- Files: src/components/patients/RevisitPanel.tsx, src/components/patients/RevisitPanel.test.tsx, src/components/patients/rows/RevisitTable.tsx, src/components/patients/rows/RevisitTable.test.tsx, src/components/patients/FollowupTool.test.tsx, src/components/patients/RecallTool.test.tsx, src/components/patients/PatientsScreen.test.tsx
- Tests: src/components/patients/RevisitPanel.test.tsx, src/components/patients/rows/RevisitTable.test.tsx, src/components/patients/FollowupTool.test.tsx, src/components/patients/RecallTool.test.tsx, src/components/patients/PatientsScreen.test.tsx
- TDD: required — gcal 갈래: 늘 펼침·[닫기] 없음·설명 글, 넣을 날짜 줄(취소 수 자리·이미 넣은 수·받기 단추 오른쪽 끝), 7칸(930710-1·가장 이른 시간·진료항목·담당자만 처음 넣는 값), 노트 머리 `구글 예약 (파일에 안 들어감)`·고칠 수 없음, 차트번호 자리 글 `신환`(F/U·정기 주사는 없음), `번호 못 찾음`(번호 넣으면 휴대폰 검사로)·찾은 줄·더한 줄의 빈 전화는 `휴대폰 아님`, `F/U에도 있음` 노란 칩(고쳐도 남음), 알림 줄 차례(휴대폰 아님 · 번호 못 찾음 · F/U 설명 · 직접 고친 칸)·셋 다 없으면 없음, 처음 넣는 값 안내 끝 글(gcal만), 받기 메시지 `tool:'gcal'`·답 `revisit-gcal`·내려받기·`v|g|` 표시(더한 줄 빼고)·차례 글 1 파일 이름, 읽는 중(view 없음·날짜 다름)·실패 상자 [다시 불러오기]·넣을 날짜 줄은 남음, `onDayChange`. 세 칸 공통: 주민등록번호 `930710-1`·자리 글 없음(RevisitTable 자리 글 `[null,null,null,null,'시간 미정',null,'비움']`), 차례 글 3, 확인 글·전화 빈칸 막기. F/U·정기 주사 그대로(AC-9006.4). FollowupTool·RecallTool·PatientsScreen 시험은 주민등록번호 기대를 `930710-1`로, 빈 전화 줄('내일번호없음' 등)은 막히는 것으로 고친다(받기 시험은 번호를 넣은 합성 줄로). 글은 requirements 그대로
- 차례: Phase 2

## TASK-4: 구글 받기 훅 · Worker 통로
- REQ: REQ-9002, REQ-9007
- AC: AC-9002.1, AC-9002.2, AC-9002.3, AC-9002.4, AC-9002.5, AC-9002.6, AC-9002.7, AC-9007.6
- Files: src/components/patients/useGcalDay.ts, src/components/patients/useGcalDay.test.ts, src/components/patients/usePatientsWorker.ts, src/components/patients/usePatientsWorker.test.ts
- Tests: src/components/patients/useGcalDay.test.ts, src/components/patients/usePatientsWorker.test.ts
- TDD: required — useGcalDay(`@/lib/gcal/loop`·`@/lib/gcal/status`·`@/lib/storage/calendar`·`@/lib/supabase/browser` 흉내): 이은 병원 처음 = syncNow 한 번 뒤 그날 listAppts(차례), 받기 성공 `pulledAt` = at, 실패 = lastOkAt·번호(code null → `E-GCAL-REACH`)이고 그래도 읽음, 잇지 않음 = syncNow 안 부름·읽기만, 연 뒤 linked가 참이 되면 한 번 받고 다시 읽음(두 번째부터는 안 함), day 바꿈 = 읽기만, retry = 받고 읽기, 읽기 던짐 = failed(오류 글 없음), 늦은 답 버림(day 두 번 바꿈·retry 겹침), 8칸만(memo·gTitle·staffName·auto 없음)·cancelled = status cancel, `listAllDay` 부르지 않음, `pulledText`(`2026-12-02T05:05:00Z` → `12월 2일 (수) 14:05에 구글에서 받았어요`, 자정 `00:`). usePatientsWorker: `gcal-list` post 통과·`gcal-view` 듣는 쪽에 그대로·views·counts 그대로
- 차례: Phase 2

## TASK-5: 도구 붙이기 — 도구 줄 · 입구 설정 · 구글 예약 명단 자리
- REQ: REQ-9001, REQ-9002, REQ-9004, REQ-9005, REQ-9007
- AC: AC-9001.1, AC-9001.2, AC-9001.3, AC-9001.4, AC-9001.5, AC-9002.1, AC-9002.2, AC-9002.3, AC-9002.4, AC-9004.5, AC-9005.9, AC-9007.7
- Files: src/components/patients/tools.ts, src/components/patients/tools.test.ts, src/components/patients/PatientsEntry.tsx, src/components/patients/PatientsEntry.test.tsx, src/components/patients/PatientsScreen.tsx, src/components/patients/PatientsScreen.test.tsx, src/components/patients/GcalTool.tsx, src/components/patients/GcalTool.test.tsx, src/components/patients/useBitList.ts, src/components/patients/useBitList.test.ts
- Tests: src/components/patients/tools.test.ts, src/components/patients/PatientsEntry.test.tsx, src/components/patients/PatientsScreen.test.tsx, src/components/patients/GcalTool.test.tsx, src/components/patients/useBitList.test.ts
- TDD: required — tools: 여섯 도구 차례·gcal 아이콘 cal·`?tool=gcal`. PatientsEntry: 리비짓 켜짐 → 도구 줄 여섯(예약 문자 명단 뒤), 꺼짐·읽는 중·못 읽음 → 다섯, `?tool=gcal` + 꺼짐 → F/U가 aria-current·F/U 몸통, 켜짐 → gcal, revisit_settings 읽기 한 번(도구를 오가도), 연결 확인 중 머리 gcal. PatientsScreen: `revisitSettings` prop(시험 harness가 훅으로 넘김 — 지금 한 번 읽기 시험 그대로), gcal 처음 열기 전에는 받기·읽기·gcal-list 없음, F/U 읽는 중 → gcal 머리 + F/U 읽는 중 줄, F/U 오류 → gcal 머리 오류 카드, 다 읽으면 GcalTool 자리·다른 도구로 갔다 와도 넣을 날짜·고친 값 남음, 받기·고치기·받기·표시 동안 Supabase 쓰기 없음·브라우저 저장소 빔. GcalTool(useGcalDay 흉내): 머리 오른쪽 글 셋(받음·실패 마지막 때·잇지 않음)·[다시 받기] busy, 받기 실패 줄 글·번호, 장기 미방문 settled 전에는 gcal-list 없음·settled(ready·failed·old-helper) 뒤 한 번, 그 뒤 장기 미방문 다시 읽기는 기다리지 않음, day 바꿈 → 새 ask, 마지막 ask 답만, 예약 읽기 실패·Worker 거절 → 실패 상자 → [다시 불러오기] = retry. useBitList: 도구 gcal → 장기 미방문 한 번 읽기(contact.targets lapsed)·그 뒤 장기 미방문 도구를 열어도 다시 읽지 않음·도우미 낮으면 old-helper·예약 명단은 읽지 않음
- 차례: Phase 3

## TASK-6: 2판 — 장기 미방문을 기다리지 않기 · 번호 찾는 중 줄
- REQ: REQ-9004, REQ-9005
- AC: AC-9004.5, AC-9005.9, AC-9005.10
- Files: src/components/patients/GcalTool.tsx, src/components/patients/GcalTool.test.tsx, src/components/patients/PatientsScreen.tsx, src/components/patients/PatientsScreen.test.tsx
- Tests: src/components/patients/GcalTool.test.tsx, src/components/patients/PatientsScreen.test.tsx
- TDD: required — 장기 미방문이 안 끝나도 예약 줄을 읽으면 gcal-list를 보냄·표가 나옴, 장기 미방문 안 끝남이면 머리 아래 번호 찾는 중 줄(role=status, 받기 실패 줄 뒤), 끝나면(다 읽음·실패·도우미 낮음) 없음, 같은 ask 다시 받은 답으로 번호가 채워지고 고친 칸은 그대로, 이 줄이 있어도 받기 단추는 막히지 않음, 읽는 중·실패 몸통일 때는 줄 없음
- 차례: Phase 5(운영에서 나온 고침, 2026-12-03)

## Phase 4: 전체 검사·검토 한 번 (코드 작업 아님)
- `npx tsc --noEmit -p .` · `npm run lint` · `npm run build` · `npx vitest run --no-file-parallelism`(기준 커밋 f02e3449와 견줌) · 독립 검토 한 번 · 하네스로 PC 너비 화면 사진(합성 자료: 구글 예약 명단 줄 있음·번호 못 찾음·F/U에도 있음·읽는 중, F/U 칸 930710-1) · 합성 자료로 만든 `리비짓_예약_{날짜}.xlsx`를 엑셀 모양으로 확인(주민등록번호 칸 930710-1, 합친 줄 `도수, 충격파`)
