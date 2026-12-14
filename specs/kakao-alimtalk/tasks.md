# 작업 분할: 카톡알림 (kakao-alimtalk)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`, `- 차례:`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다(TASK-6만 명령 표·판이 도우미·웹 시험에 함께 걸려 한 TASK다).
>
> **할 순서**: Phase 1(TASK-1~5, 나란히) → Phase 2(TASK-6·7·8, 나란히) → Phase 3(TASK-9·10, 나란히) → Phase 4(TASK-11~15, 나란히) → 도우미 릴리스 뒤 Phase 5(TASK-16) → 3차(TASK-20·21·24 나란히 → 22 → 23) → TASK-25. 같은 Phase 안에서는 파일이 겹치지 않는다.
> 시험 자료는 모두 지어낸 값, 진짜 비트·솔라피에 붙지 않는다. 화면은 PC 모양만. 일꾼은 SQL을 실행하지 않고(사용자가 붙임) 열쇠를 보지 않는다. 전체 시험은 다 합친 뒤 한 번.

## TASK-1: ADR-075 · CLAUDE.md 예외 줄
- REQ: REQ-11320
- AC: AC-11320.3
- Files: docs/ADR.md, CLAUDE.md, src/kakaoDocs.test.ts, src/googleLinkDocs.test.ts, src/revisitDocs.test.ts, src/sunapShareDocs.test.ts, src/memoBookDocs.test.ts, src/memoAutoDocs.test.ts
- Tests: src/kakaoDocs.test.ts, src/googleLinkDocs.test.ts, src/revisitDocs.test.ts, src/sunapShareDocs.test.ts, src/memoBookDocs.test.ts, src/memoAutoDocs.test.ts
- TDD: required — design.md 8절 글 그대로, ADR 맨 끝, 예외 줄은 ADR-071 줄 바로 다음. 옛 문서 시험은 예외 머리 목록·'맨 끝' 글만 늘린다
- 차례: Phase 1

## TASK-2: DB — 표 셋 · 트리거 · 함수 (migration + RLS 시험)
- REQ: REQ-11301, REQ-11306, REQ-11307, REQ-11309, REQ-11310, REQ-11311, REQ-11312, REQ-11317, REQ-11319
- AC: AC-11301.4, AC-11306.2, AC-11307.1, AC-11307.3, AC-11309.1, AC-11309.2, AC-11309.3, AC-11309.4, AC-11309.5, AC-11310.1, AC-11310.2, AC-11310.3, AC-11310.4, AC-11310.5, AC-11310.6, AC-11311.1, AC-11311.2, AC-11311.3, AC-11312.1, AC-11312.2, AC-11317.3, AC-11319.1, AC-11319.2, AC-11319.3, AC-11319.4
- Files: supabase/migrations/20261212100000_kakao_alimtalk.sql, supabase/kakao.rls.test.ts, supabase/kakaoAppts.rls.test.ts
- Tests: supabase/kakao.rls.test.ts, supabase/kakaoAppts.rls.test.ts
- TDD: required — design.md 3-2. `kakao.rls`: 권한·정책·보는 중·RPC 거부·설정 검사·claim/report(두 번 차지 null, 10분 → unsure, 10건)·settle(rec·한도·이어서·held·late)·1년. `kakaoAppts.rls`: 트리거 — 넣기·시각·이름·차트 채우기(열쇠만 바뀜)·취소·왔음(auto)·g_gone·지우기·날 옮기기·되살림·skip 유지·여러 예약 합치기·종류 쉼표·보내지 않음 종류·지난 시각·안 켠 의원 0줄·실패해도 예약 저장(안쪽 함수를 일부러 깨서)·`calendar_appts`·`calendar_rev` 그대로·구글 칸만 바뀌면 안 돎·500줄 한 문장 넣기
- 차례: Phase 1

## TASK-3: 웹 순수 계산 `lib/kakao` · 모양 · 오류 번호 열
- REQ: REQ-11302, REQ-11304, REQ-11305, REQ-11315, REQ-11320
- AC: AC-11302.1, AC-11302.2, AC-11304.2, AC-11304.3, AC-11305.1, AC-11305.3, AC-11305.4, AC-11315.4, AC-11320.2
- Files: src/types/kakao.ts, src/lib/kakao/**, src/types/errors.ts, src/lib/errors.ts, src/lib/errors.test.ts
- Tests: src/lib/kakao/template.test.ts, src/lib/kakao/when.test.ts, src/lib/kakao/view.test.ts, src/lib/kakao/reply.test.ts, src/lib/errors.test.ts
- TDD: required — design.md 3-1·4절·7절. 문구 다섯은 시안 `index.html`의 TM 글과 견준다. reply: 여섯 답의 정확한 칸, 전체 번호 꼴이 섞이면 거절
- 차례: Phase 1

## TASK-4: 도우미 Core — 열쇠 · 솔라피 · 시험 문자 · 가린 번호
- REQ: REQ-11312, REQ-11313, REQ-11314, REQ-11315, REQ-11320
- AC: AC-11312.3, AC-11312.4, AC-11313.1, AC-11313.2, AC-11313.3, AC-11313.4, AC-11313.5, AC-11314.1, AC-11314.2, AC-11314.3, AC-11315.2, AC-11320.4
- Files: helper/src/Precheck.Core/Kakao/**, helper/tests/Precheck.Core.Tests/Kakao/**, helper/tests/kakao-core.dotnet.test.ts
- Tests: helper/tests/kakao-core.dotnet.test.ts, helper/tests/Precheck.Core.Tests/Kakao/**
- TDD: required — design.md 3-5·3-6. ask 검사(모르는 칸·`to` 칸·do 여섯), HMAC 알려진 값, 경로 셋 밖 거절, SMS/LMS 90바이트 경계, 먼저 적고 보내기(POST 실패해도 같은 번호 AGAIN), 10건, 이름 가리기, 가린 꼴·종류, SQL 100칸·읽기만·앞 빈칸 차트, 신환 번호 90일, 답·예외에 열쇠·전체 번호 없음, 소스에 `kakaoOptions`·`scheduledDate` 없음. 거절 번호 표는 솔라피 공식 문서 '상태 코드'를 읽어 정하고 출처를 주석에 적는다
- 차례: Phase 1

## TASK-5: 환자 줄 울타리 `components/kakao/rows`
- REQ: REQ-11320
- AC: AC-11320.1, AC-11320.4
- Files: eslint.config.mjs, src/guardrails.test.ts
- Tests: src/guardrails.test.ts
- TDD: required — `components/calendar/rows`와 같은 규칙, `components/kakao/**`는 patients 화면 폴더와 같은 규칙. 지금 울타리 시험은 그대로. 웹·SQL 소스에 `kakaoOptions`·`scheduledDate`·mode `'live'` 저장이 없는지도 여기서 본다
- 차례: Phase 1

## TASK-6: 통로 — kind `kakao` · `ask` · 도우미 0.21.0
- REQ: REQ-11315
- AC: AC-11315.1, AC-11315.2, AC-11315.3
- Files: src/lib/bridge/commands.json, src/lib/bridge/versions.ts, src/lib/bridge/protocol.test.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/client.test.ts, src/types/bridge.ts, src/components/autoUpload/runUpload.snapshot.test.ts, extension/src/**/*.test.ts, helper/Directory.Build.props, helper/src/Precheck.Core/Contact/ContactCommands.cs, helper/src/Precheck.Core/Bit/Sql.cs, helper/tests/Precheck.Core.Tests/Bit/**, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts, helper/tests/protocol.dotnet.test.ts, helper/tests/stats-rows.dotnet.test.ts, helper/tests/Precheck.Core.Tests/Protocol/**, helper/tests/Precheck.Core.Tests/Contact/**, helper/tests/Precheck.Core.Tests/Calendar/CalendarTargets.test.cs, helper/tests/Precheck.Core.Tests/Revenue/RevenueCommands.test.cs, helper/tests/Precheck.Core.Tests/Sheet/SheetCommands.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsExtra.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsReport.test.cs, helper/tests/Precheck.Core.Tests/Sunap/SunapTargets.test.cs, src/components/patients/useBitList.test.ts
- Tests: src/lib/bridge/protocol.test.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/client.test.ts, src/components/autoUpload/runUpload.snapshot.test.ts, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts, helper/tests/protocol.dotnet.test.ts, helper/tests/stats-rows.dotnet.test.ts, src/components/patients/useBitList.test.ts
- TDD: required — `KAKAO_HELPER`, `RegisterTargets(…, KakaoServices? kakao = null)`(null이면 `E-HELPER-BAD-MESSAGE`), 다른 kind의 `ask` 거절, 확장 manifest 0.6.0·명령 이름 목록 그대로. `Bit/Sql.cs`의 `IsAllowed`·`ParametersOf`에 `Kakao.KakaoSql`을 잇는다(안 이으면 실제 PC에서 `people`이 막힌다). 판 글자 `0.20.1`이 박힌 시험을 모두 0.21.0으로(`public/helper-update/latest.json`은 릴리스 때)
- 차례: Phase 2 (TASK-4 뒤)

## TASK-7: 저장 층 `lib/storage/kakao.ts`
- REQ: REQ-11302, REQ-11304, REQ-11307, REQ-11317, REQ-11319
- AC: AC-11302.5, AC-11304.1, AC-11307.3, AC-11317.3, AC-11319.3
- Files: src/lib/storage/kakao.ts, src/lib/storage/kakao.test.ts
- Tests: src/lib/storage/kakao.test.ts
- TDD: required — design.md 3-3. 답 모양 검사, 보내는 요청에 정해 둔 칸만(전화·이름 칸 없음), 1,000줄 나눠 읽기, 오류 두 갈래
- 차례: Phase 2 (TASK-2·3 뒤)

## TASK-8: Worker — `workers/kakao` · 예약 Worker의 `kakao` 답
- REQ: REQ-11302, REQ-11315, REQ-11316
- AC: AC-11302.6, AC-11315.4, AC-11316.2
- Files: src/workers/kakao.worker.ts, src/workers/kakao/**, src/workers/calendar/handler.ts, src/workers/calendar/messages.ts, src/workers/calendar/read.ts, src/workers/calendar/handler.test.ts
- Tests: src/workers/kakao/handler.test.ts, src/workers/calendar/handler.test.ts
- TDD: required — 조각 모으기 → `readKakaoReply` → 화면 메시지, 틀린 답은 번호만. 예약 Worker의 지금 일(calfind·calday)은 그대로
- 차례: Phase 2 (TASK-3 뒤)

## TASK-9: 도우미 윈도 — 솔라피 전송 · 열쇠 창 · 잇기
- REQ: REQ-11308, REQ-11313
- AC: AC-11308.1, AC-11308.4, AC-11313.1, AC-11313.2
- Files: helper/src/Precheck.Windows/SolapiHttpTransport.cs, helper/src/Precheck.Windows/KakaoKeyWindow.cs, helper/src/Precheck.Helper/Commands/KakaoHelperServices.cs, helper/src/Precheck.Helper/Program.cs, helper/tests/Precheck.Windows.Tests/**, helper/tests/kakao-helper.dotnet.test.ts, helper/tests/contact-read.dotnet.test.ts
- Tests: helper/tests/kakao-helper.dotnet.test.ts, helper/tests/contact-read.dotnet.test.ts
- TDD: required — Revisit 것과 같은 방법(가짜 서버 127.0.0.1, 소스 글자 검사): 주소 막기·넘겨주기 안 따라감·30초, 창 글·[시험] 전 [저장] 막힘·비밀 칸 가림·한 번에 하나, 네이티브·창구 두 방식 모두 `kakao` 이어짐. `contact-read` 시험은 `Program.cs` 이음 줄의 기대 글자만 새 인자에 맞춘다(다른 검사는 그대로)
- 차례: Phase 3 (TASK-6 뒤)

## TASK-10: 탭 · 주소 · 화면 틀
- REQ: REQ-11301, REQ-11303
- AC: AC-11301.1, AC-11301.2, AC-11301.3, AC-11301.4, AC-11303.1
- Files: src/components/shell/menu.ts, src/components/shell/TabBar.tsx, src/components/shell/viewPaths.ts, src/components/shell/*.test.ts, src/components/shell/*.test.tsx, src/app/(app)/kakao/**, src/app/(app)/layout.test.tsx, src/app/(app)/tabFrame.test.tsx, src/app/(app)/notReadyPages.test.tsx, src/app/(app)/settings/page.test.tsx, src/app/titles.test.tsx, src/app/notFound.test.tsx, src/components/settings/TabAccessSettings.test.tsx, src/components/common/notReadyFeatures.test.ts, src/components/preview/sample.ts, src/components/preview/sample.test.ts, src/components/preview/DashboardPreview.test.tsx, src/components/kakao/KakaoScreen.tsx, src/components/kakao/KakaoScreen.test.tsx, src/components/kakao/TalkBubble.tsx, src/components/kakao/TalkBubble.test.tsx, src/components/kakao/useKakao.ts, src/components/kakao/useKakao.test.ts, src/components/kakao/useKakaoHelper.ts, src/components/kakao/useKakaoHelper.test.ts, src/components/kakao/panes/*.tsx
- Tests: src/components/kakao/KakaoScreen.test.tsx, src/components/kakao/TalkBubble.test.tsx, src/components/kakao/useKakao.test.ts, src/components/kakao/useKakaoHelper.test.ts, src/app/(app)/kakao/page.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/tabAccess.test.ts, src/components/shell/viewPaths.test.ts, src/components/shell/DeskGate.test.tsx, src/app/(app)/layout.test.tsx, src/app/(app)/tabFrame.test.tsx, src/app/titles.test.tsx, src/components/settings/TabAccessSettings.test.tsx, src/components/preview/sample.test.ts
- TDD: required — `MENU`의 주요 메뉴 아홉째(예약 다음), `DESK_PATHS`·`VIEW_HIDDEN_TABS`에 `/kakao`. 안 탭 네 판(`panes/*`)은 빈 틀만 만들어 Phase 4가 채운다. 탭 차례·개수를 박은 시험을 모두 고친다
- 차례: Phase 3 (TASK-7·8 뒤)

## TASK-11: 화면 — 보낼 카톡 · 보낸 기록
- REQ: REQ-11302, REQ-11303, REQ-11304
- AC: AC-11302.1, AC-11302.2, AC-11302.3, AC-11302.4, AC-11302.5, AC-11302.6, AC-11303.2, AC-11303.3, AC-11304.1, AC-11304.2, AC-11304.3, AC-11304.4
- Files: src/components/kakao/panes/WaitPane.tsx, src/components/kakao/panes/WaitPane.test.tsx, src/components/kakao/panes/LogPane.tsx, src/components/kakao/panes/LogPane.test.tsx, src/components/kakao/rows/**
- Tests: src/components/kakao/panes/WaitPane.test.tsx, src/components/kakao/panes/LogPane.test.tsx, src/components/kakao/rows/WaitRows.test.tsx, src/components/kakao/rows/LogRows.test.tsx
- TDD: required — 시안 `?s=wait|pcoff|limit|log` 글 그대로, 비트 PC 아님, [번호 넣기] 칸, 빈 화면
- 차례: Phase 4

## TASK-12: 화면 — 문구 · 설정
- REQ: REQ-11305, REQ-11306, REQ-11307, REQ-11308
- AC: AC-11305.1, AC-11305.2, AC-11305.3, AC-11306.1, AC-11307.1, AC-11307.2, AC-11307.3, AC-11307.4, AC-11308.1, AC-11308.2, AC-11308.3, AC-11308.4
- Files: src/components/kakao/panes/TemplatePane.tsx, src/components/kakao/panes/TemplatePane.test.tsx, src/components/kakao/panes/SettingsPane.tsx, src/components/kakao/panes/SettingsPane.test.tsx, src/components/kakao/panes/settings/**
- Tests: src/components/kakao/panes/TemplatePane.test.tsx, src/components/kakao/panes/SettingsPane.test.tsx, src/components/kakao/panes/settings/SolapiCard.test.tsx
- TDD: required — 시안 `?s=tmpl|set` 글 그대로(design.md 9절 1·2·8·10만 다름), 잠긴 칸이 저장을 부르지 않음, 시험 번호는 읽기 칸
- 차례: Phase 4

## TASK-13: 예약 더하기 판 '카톡 안내'
- REQ: REQ-11316
- AC: AC-11316.1, AC-11316.2, AC-11316.3, AC-11316.4
- Files: src/components/calendar/KakaoBox.tsx, src/components/calendar/KakaoBox.test.tsx, src/components/calendar/AddPanel.tsx, src/components/calendar/AddPanel.test.tsx, src/components/calendar/CalendarScreen.tsx, src/components/calendar/CalendarScreen.test.tsx, src/components/calendar/useCalendarWorker.ts, src/components/calendar/useCalendarWorker.test.ts
- Tests: src/components/calendar/KakaoBox.test.tsx, src/components/calendar/AddPanel.test.tsx, src/components/calendar/CalendarScreen.test.tsx, src/components/calendar/useCalendarWorker.test.ts
- TDD: required — 안 켠 의원은 판이 지금과 글자까지 같음, 저장 차례(예약 → after_save → keep), 실패 글, 신환 번호가 서버 요청에 없음
- 차례: Phase 4

## TASK-14: 환자 탭 [카톡 보내기]
- REQ: REQ-11317, REQ-11318
- AC: AC-11317.1, AC-11317.2, AC-11317.3, AC-11317.4, AC-11318.1
- Files: src/lib/patients/kakaoPick.ts, src/lib/patients/kakaoPick.test.ts, src/components/patients/KakaoPanel.tsx, src/components/patients/KakaoPanel.test.tsx, src/components/patients/rows/KakaoPickRows.tsx, src/components/patients/rows/KakaoPickRows.test.tsx, src/components/patients/ExcelButton.tsx, src/components/patients/ExcelButton.test.tsx, src/components/patients/FollowupTool.tsx, src/components/patients/FollowupTool.test.tsx, src/components/patients/RecallTool.tsx, src/components/patients/RecallTool.test.tsx, src/components/patients/LapsedTool.tsx, src/components/patients/LapsedTool.test.tsx, src/components/patients/PatientsScreen.tsx, src/components/patients/PatientsScreen.test.tsx
- Tests: src/lib/patients/kakaoPick.test.ts, src/components/patients/KakaoPanel.test.tsx, src/components/patients/rows/KakaoPickRows.test.tsx, src/components/patients/FollowupTool.test.tsx, src/components/patients/RecallTool.test.tsx, src/components/patients/LapsedTool.test.tsx, src/components/patients/PatientsScreen.test.tsx
- TDD: required — 시안 `?s=fu|recall|lapsed` 글 그대로, 까닭 셋, 서버로 가는 칸은 차트번호·문구 id뿐, 안 켠 의원은 단추 없음, 두 번 눌러도 한 번
- 차례: Phase 4

## TASK-15: 앱 틀 부품 `KakaoAuto`
- REQ: REQ-11311, REQ-11312
- AC: AC-11311.1, AC-11311.3, AC-11312.1, AC-11312.2, AC-11312.3, AC-11312.5
- Files: src/components/kakao/auto/**, src/components/shell/AppShell.tsx, src/components/shell/shell.test.tsx
- Tests: src/components/kakao/auto/kakaoAuto.test.ts, src/components/kakao/auto/AutoMount.test.tsx, src/components/shell/shell.test.tsx
- TDD: required — design.md 3-4. 가짜 시계·가짜 통로 차례(쉬는 화면이 비킴), 'rec'은 통로를 안 엶, 보내는 중 끊김은 보고만 하고 다시 안 보냄, 설정 없는 의원은 30분에 한 번만 읽음, 아무것도 안 그림·안 던짐. 파일 이름은 대소문자만 다른 둘을 만들지 않는다(윈도)
- 차례: Phase 4

## TASK-16: 도우미 새 판 알림 파일 (릴리스 뒤)
- REQ: REQ-11315
- AC: AC-11315.3
- Files: public/helper-update/latest.json
- Tests: src/lib/helperUpdate/latestFile.test.ts
- TDD: exempt — 코드가 아니라 릴리스가 서명해 준 파일(`precheck-helper-latest.json`)을 옮기기만 한다. TASK-6부터 이 TASK까지는 `latestFile.test.ts`의 '판이 LATEST_HELPER와 같다'가 실패하는 것이 맞다(배포 전에 초록)
- 차례: Phase 5 (사용자가 배포하라고 한 뒤, 도우미 0.21.0 릴리스 다음)

## TASK-17: 마무리 검토 뒤 고침 (앞자리 0 차트번호 · 말풍선 색)
- REQ: REQ-11302, REQ-11310, REQ-11316
- AC: AC-11302.4, AC-11310.4, AC-11316.4
- Files: src/components/calendar/KakaoBox.tsx, src/components/calendar/CalendarScreen.test.tsx, src/components/kakao/TalkBubble.tsx, src/components/kakao/TalkBubble.test.tsx, src/app/globals.css, src/app/theme.test.ts, docs/UI_GUIDE.md
- Tests: src/components/calendar/CalendarScreen.test.tsx, src/components/kakao/TalkBubble.test.tsx, src/app/theme.test.ts
- TDD: required — 예약 판의 사람 열쇠도 DB `kakao_person`처럼 앞자리 0을 뗀다(눌러 둔 보내지 않기가 풀리지 않게). 말풍선 색은 승인된 시안의 카카오 색 셋을 전용 토큰 `talk-*`로 두고 `TalkBubble`만 쓴다
- 차례: 마무리 검토 뒤, TASK-16 앞

## TASK-18: 환자 탭 '보냄' 글 바로잡기 (시험판은 안 나감)
- REQ: REQ-11317
- AC: AC-11317.2, AC-11317.3, AC-11317.5
- Files: src/lib/patients/kakaoPick.ts, src/lib/patients/kakaoPick.test.ts, src/components/patients/KakaoPanel.tsx, src/components/patients/KakaoPanel.test.tsx, src/components/patients/rows/KakaoPickRows.tsx, src/components/patients/rows/KakaoPickRows.test.tsx, src/components/patients/RecallTool.test.tsx
- Tests: src/lib/patients/kakaoPick.test.ts, src/components/patients/KakaoPanel.test.tsx, src/components/patients/rows/KakaoPickRows.test.tsx, src/components/patients/RecallTool.test.tsx
- TDD: required — 지난 줄은 `시험 · 환자에게 안 나감`, 앞으로의 줄은 `시험 대기`, 칩은 노랑(초록 아님), 단추 위에 환자에게 안 나간다는 글이 두 방식 모두에 있다. 어디에도 `에 보냄` · `저절로 나가`가 없다
- 차례: 2026-12-12 운영 뒤 사용자 물음으로 고침

## TASK-19: 보낼 카톡 날짜 고르기 (오실 날)
- REQ: REQ-11302
- AC: AC-11302.1, AC-11302.2, AC-11302.7, AC-11302.8
- Files: src/lib/kakao/view.ts, src/lib/kakao/view.test.ts, src/lib/storage/kakao.ts, src/lib/storage/kakao.test.ts, src/components/kakao/useKakao.ts, src/components/kakao/useKakao.test.ts, src/components/kakao/KakaoScreen.tsx, src/components/kakao/KakaoScreen.test.tsx, src/components/kakao/panes/WaitPane.tsx, src/components/kakao/panes/WaitPane.test.tsx, src/components/kakao/panes/DayPick.tsx, src/components/kakao/panes/DayPick.test.tsx
- Tests: src/lib/kakao/view.test.ts, src/lib/storage/kakao.test.ts, src/components/kakao/useKakao.test.ts, src/components/kakao/KakaoScreen.test.tsx, src/components/kakao/panes/WaitPane.test.tsx, src/components/kakao/panes/DayPick.test.tsx
- TDD: required — 시안 `?s=wait|waitday|waitnone` 글 그대로, 처음 날이 저절로 넘어감, 먼 날 읽기 · 실패 · 늦은 답, 지난 날은 고를 수 없음
- 차례: TASK-18 뒤

## TASK-20: 3차 DB · 저장 층 · 셈 ('지난 예정일 안내' 문구 · 지난 예정일 줄 만들기)
- REQ: REQ-11301, REQ-11302, REQ-11305, REQ-11319, REQ-11321
- AC: AC-11301.4, AC-11302.9, AC-11305.1, AC-11319.2, AC-11321.5, AC-11321.6
- Files: src/types/kakao.ts, supabase/migrations/20261212120000_kakao_late.sql, supabase/kakaoLate.rls.test.ts, supabase/kakao.rls.test.ts, src/lib/storage/kakao.ts, src/lib/storage/kakao.test.ts, src/lib/kakao/template.ts, src/lib/kakao/template.test.ts, src/lib/kakao/when.ts, src/lib/kakao/when.test.ts, src/lib/kakao/view.ts, src/lib/kakao/view.test.ts, src/components/kakao/panes/settings/model.ts, src/components/kakao/panes/TemplatePane.test.tsx, src/components/kakao/panes/SettingsPane.test.tsx
- Tests: supabase/kakaoLate.rls.test.ts, src/lib/storage/kakao.test.ts, src/lib/kakao/template.test.ts, src/lib/kakao/when.test.ts, src/lib/kakao/view.test.ts, src/components/kakao/panes/TemplatePane.test.tsx
- TDD: required — design.md 3-7. 앞 migration 모두 → 이 파일 → 한 번 더. 이미 켠 의원의 고친 문구가 그대로, 문구 20개인 의원에서도 파일이 실패하지 않음, 지난 예정일 줄이 보낼 날 표에 보임
- 차례: 3차 Phase 1

## TASK-21: 3차 Worker — 정기 주사 여러 줄 한 번에 표시 · 표시한 날
- REQ: REQ-11321
- AC: AC-11321.3
- Files: src/types/patients.ts, src/workers/patients/handler.ts, src/workers/patients/handler.test.ts, src/workers/patients/jobs.ts, src/workers/patients/jobs.test.ts, src/components/patients/usePatientsWorker.ts
- Tests: src/workers/patients/handler.test.ts, src/workers/patients/jobs.test.ts
- TDD: required — r| 열쇠만, 하나라도 모르면 모두 거절, 저장 한 번, 끄기도 같은 길, contactedOn은 저장된 날
- 차례: 3차 Phase 1

## TASK-22: 3차 화면 — 미리 보기에서 [문구 고치기]
- REQ: REQ-11322, REQ-11317
- AC: AC-11322.1, AC-11322.2, AC-11322.3, AC-11317.1, AC-11317.4
- Files: src/components/kakao/TalkPreview.tsx, src/components/kakao/TalkPreview.test.tsx, src/components/kakao/BodyEditor.tsx, src/components/kakao/TalkBubble.tsx, src/components/kakao/TalkBubble.test.tsx, src/components/kakao/panes/TemplatePane.tsx, src/components/kakao/panes/TemplatePane.test.tsx, src/components/kakao/panes/WaitPane.tsx, src/components/kakao/panes/WaitPane.test.tsx, src/components/kakao/KakaoScreen.tsx, src/components/kakao/KakaoScreen.test.tsx, src/components/patients/KakaoPanel.tsx, src/components/patients/KakaoPanel.test.tsx, src/components/patients/rows/KakaoPickRows.tsx, src/components/patients/rows/KakaoPickRows.test.tsx, src/components/patients/FollowupTool.test.tsx, src/lib/storage/kakao.ts, src/lib/storage/kakao.test.ts
- Tests: src/components/kakao/TalkPreview.test.tsx, src/components/kakao/panes/WaitPane.test.tsx, src/components/kakao/panes/TemplatePane.test.tsx, src/components/patients/KakaoPanel.test.tsx
- TDD: required — 시안 `?s=pickedit` 글 그대로, 데스크에는 없음, 다른 문구로 바뀌면 닫힘
- 차례: 3차 Phase 1 뒤

## TASK-23: 3차 화면 — 정기 주사 명단에서 골라 보내기 · [완료]
- REQ: REQ-11321, REQ-11317
- AC: AC-11321.1, AC-11321.2, AC-11321.3, AC-11321.4, AC-11321.5, AC-11317.1
- Files: src/lib/patients/recallSend.ts, src/lib/patients/recallSend.test.ts, src/lib/patients/kakaoPick.ts, src/lib/patients/kakaoPick.test.ts, src/components/patients/RecallTool.tsx, src/components/patients/RecallTool.test.tsx, src/components/patients/RecallKakao.tsx, src/components/patients/RecallKakao.test.tsx, src/components/patients/KakaoPanel.tsx, src/components/patients/KakaoPanel.test.tsx, src/components/patients/ExcelButton.tsx, src/components/patients/ExcelButton.test.tsx, src/components/patients/PatientsScreen.test.tsx, src/components/patients/rows/RecallRows.tsx, src/components/patients/rows/RecallRows.test.tsx, src/components/patients/rows/KakaoPickRows.tsx, src/components/patients/rows/KakaoPickRows.test.tsx, e2e/patients-privacy.spec.ts
- Tests: src/lib/patients/recallSend.test.ts, src/lib/patients/kakaoPick.test.ts, src/components/patients/RecallTool.test.tsx, src/components/patients/RecallKakao.test.tsx, src/components/patients/rows/RecallRows.test.tsx
- TDD: required — 시안 `?s=pick|pickon|picksend|pickdone` 글 그대로, 체크만으로는 저장 안 됨, 보내기는 보냄을 적지 않음, 서버 요청에 이름 · 전화 · 근거 문구 없음
- 차례: TASK-20 · 21 · 22 뒤

## TASK-24: 3차 화면 — 카톡알림을 환자 탭 안으로 (통로 하나)
- REQ: REQ-11301
- AC: AC-11301.1, AC-11301.2, AC-11301.3, AC-11301.5
- Files: src/components/shell/**, src/app/(app)/kakao/**, src/app/(app)/patients/**, src/app/(app)/layout.test.tsx, src/app/(app)/tabFrame.test.tsx, src/app/titles.test.tsx, src/app/notFound.test.tsx, src/components/kakao/KakaoScreen.tsx, src/components/kakao/KakaoScreen.test.tsx, src/components/kakao/KakaoTool.tsx, src/components/kakao/KakaoTool.test.tsx, src/components/kakao/KakaoGate.tsx, src/components/kakao/KakaoGate.test.tsx, src/components/kakao/useKakaoHelper.ts, src/components/kakao/useKakaoHelper.test.ts, src/components/patients/PatientsEntry.tsx, src/components/patients/PatientsEntry.test.tsx, src/components/patients/PatientsScreen.tsx, src/components/patients/PatientsScreen.test.tsx, src/components/patients/ToolRow.tsx, src/components/patients/ToolRow.test.tsx, src/components/patients/tools.ts, src/components/patients/tools.test.ts, src/components/patients/KakaoPanel.tsx, src/components/patients/KakaoPanel.test.tsx, src/components/patients/ExcelButton.tsx, src/components/common/Icon.tsx, src/components/common/Icon.test.tsx, src/workers/patients/handler.ts, src/workers/patients/handler.test.ts, src/types/patients.ts, src/components/settings/TabAccessSettings.test.tsx
- Tests: src/components/shell/shell.test.tsx, src/components/shell/hiddenTabs.test.tsx, src/components/shell/scheduleTab.test.tsx, src/components/shell/erpTab.test.tsx, src/components/kakao/KakaoTool.test.tsx, src/components/kakao/KakaoGate.test.tsx, src/components/kakao/useKakaoHelper.test.ts, src/components/patients/PatientsEntry.test.tsx, src/components/patients/tools.test.ts, src/workers/patients/handler.test.ts
- TDD: required — design.md 3-7. 환자 탭에서 통로를 하나만 여는 것(useBridge 한 번), 비트 PC가 아니어도 열림, 명단을 다시 읽지 않음, 데스크 · 환자 탭이 숨은 원장은 맨 위 탭 그대로, 카톡알림이 숨은 원장은 도구 줄에도 없음
- 차례: 3차 Phase 1 (일꾼 폴더에서 나란히)

## TASK-25: 카톡알림 숨김은 환자를 따라감 (설정 '관리자만 보는 탭'에서 줄을 뺌)
- REQ: REQ-11301
- AC: AC-11301.1
- Files: src/components/shell/menu.ts, src/components/shell/TabBar.tsx, src/components/shell/shell.test.tsx, src/components/patients/tools.ts, src/components/shell/role.tsx, src/components/shell/AppShell.tsx, src/components/shell/tabAccess.test.ts, src/components/shell/hiddenTabs.test.tsx, src/components/settings/TabAccessSettings.tsx, src/components/settings/TabAccessSettings.test.tsx, src/components/kakao/KakaoGate.tsx, src/components/kakao/KakaoGate.test.tsx, src/components/kakao/KakaoScreen.tsx, src/components/patients/PatientsEntry.tsx, src/components/patients/PatientsEntry.test.tsx, src/app/(app)/kakao/page.tsx, src/app/(app)/layout.test.tsx
- Tests: src/components/shell/tabAccess.test.ts, src/components/shell/hiddenTabs.test.tsx, src/components/settings/TabAccessSettings.test.tsx, src/components/kakao/KakaoGate.test.tsx, src/components/patients/PatientsEntry.test.tsx
- TDD: required — 환자가 숨으면 늘 같이 숨음, 저장은 환자와 같은 값, 새로 저장하기 전에는 아무에게도 더 열리지 않음. TASK-24의 '환자 탭만 숨은 원장은 맨 위 탭' 길은 이제 없어 걷어 낸다
- 차례: TASK-24 뒤

## TASK-26: 4차 바탕 — SQL · 모양 · 저장 층 · 순수 셈 · 오류 번호
- REQ: REQ-11327, REQ-11324, REQ-11325, REQ-11326
- AC: AC-11327.1, AC-11327.2, AC-11327.3, AC-11324.6, AC-11325.1, AC-11325.5, AC-11326.2, AC-11326.3
- Files: supabase/migrations/20261213110000_kakao_talk.sql, supabase/kakaoTalk.rls.test.ts, supabase/kakao.rls.test.ts, supabase/kakaoLate.rls.test.ts, src/types/kakao.ts, src/types/errors.ts, src/lib/errors.ts, src/lib/errors.test.ts, src/lib/kakao/talk.ts, src/lib/kakao/talk.test.ts, src/lib/kakao/reply.ts, src/lib/kakao/reply.test.ts, src/lib/kakao/template.ts, src/lib/kakao/template.test.ts, src/lib/kakao/view.ts, src/lib/kakao/view.test.ts, src/lib/storage/kakao.ts, src/lib/storage/kakao.test.ts, src/workers/kakao/**, src/components/kakao/panes/settings/model.ts, src/components/kakao/panes/SettingsPane.test.tsx, src/components/kakao/useKakao.test.ts
- Tests: supabase/kakaoTalk.rls.test.ts, src/lib/kakao/talk.test.ts, src/lib/kakao/reply.test.ts, src/lib/storage/kakao.test.ts, src/lib/kakao/view.test.ts
- TDD: required — 두 번 실행, 권한(원장 · 데스크 · 다른 병원 · 보는 중 · anon), 이어지지 않은 문구의 시험 차지 거절, 빈칸 짝 · 글 바꾸기, 답 모양 검사
- 차례: 4차 Phase 1

## TASK-27: 4차 도우미 0.23.0 — 채널 · 문구 읽기 · 시험 알림톡 · 카톡만 보내는 열쇠
- REQ: REQ-11325, REQ-11323, REQ-11313, REQ-11320
- AC: AC-11325.1, AC-11325.2, AC-11325.3, AC-11325.4, AC-11325.5, AC-11325.6, AC-11323.2, AC-11313.3, AC-11320.4
- Files: helper/Directory.Build.props, helper/src/Precheck.Core/Kakao/**, helper/src/Precheck.Windows/KakaoKeyWindow.cs, helper/src/Precheck.Windows/SolapiHttpTransport.cs, helper/src/Precheck.Helper/Commands/KakaoHelperServices.cs, helper/tests/Precheck.Core.Tests/Kakao/**, helper/tests/Precheck.Core.Tests/Bit/**, helper/tests/Precheck.Windows.Tests/**, helper/tests/kakao-core.dotnet.test.ts, helper/tests/kakao-helper.dotnet.test.ts, helper/tests/build.test.ts, src/lib/bridge/versions.ts, src/lib/bridge/protocol.test.ts, src/lib/bridge/handshake.test.ts
- Tests: helper/tests/kakao-core.dotnet.test.ts, helper/tests/kakao-helper.dotnet.test.ts, src/lib/bridge/protocol.test.ts
- TDD: required — 받는 번호 칸이 오면 거절, 보낸 몸통의 `to`가 늘 시험 번호, 주소 다섯 밖 거절, 문자와 같은 하루 10건, 옛 열쇠 파일 읽기, 보내는 번호 빈 열쇠로 문자는 거절
- 차례: 4차 Phase 1 (TASK-26과 나란히)

## TASK-28: 4차 화면 — 솔라피 연결 세 줄 · 시험 카톡 · 저절로 나가기
- REQ: REQ-11323, REQ-11326
- AC: AC-11323.1, AC-11323.2, AC-11323.3, AC-11323.4, AC-11323.5, AC-11326.1, AC-11326.2, AC-11326.3, AC-11326.4
- Files: src/components/kakao/panes/SettingsPane.tsx, src/components/kakao/panes/SettingsPane.test.tsx, src/components/kakao/panes/settings/**, src/components/kakao/auto/**, src/components/kakao/useKakaoHelper.ts, src/components/kakao/useKakaoHelper.test.ts, src/components/kakao/useSolapi.ts, src/components/kakao/useSolapi.test.ts, src/components/kakao/KakaoScreen.tsx, src/components/kakao/KakaoScreen.test.tsx, src/components/kakao/rows/LogRows.tsx, src/components/kakao/rows/LogRows.test.tsx, src/components/kakao/panes/LogPane.tsx, src/components/kakao/panes/LogPane.test.tsx, src/components/kakao/KakaoTool.test.tsx, src/components/calendar/CalendarScreen.test.tsx, src/components/calendar/KakaoBox.test.tsx, src/components/patients/FollowupTool.test.tsx, src/components/patients/PatientsEntry.test.tsx, src/components/patients/PatientsScreen.test.tsx, src/components/patients/RecallKakao.test.tsx, src/components/patients/RecallTool.test.tsx, src/lib/kakao/talk.ts, src/lib/kakao/talk.test.ts
- Tests: src/components/kakao/panes/SettingsPane.test.tsx, src/components/kakao/panes/settings/SolapiCard.test.tsx, src/components/kakao/auto/kakaoAuto.test.ts, src/components/kakao/useSolapi.test.ts
- TDD: required — 시안 `?s=ka0|ka` 글 그대로, 채널 하나면 저절로 · 여럿이면 고르기, 낮은 도우미 안내, 잠긴 칸은 저장을 부르지 않음
- 차례: 4차 Phase 2

## TASK-29: 4차 화면 — 문구 탭에서 솔라피 문구 고르기 · 미리 보기 제목
- REQ: REQ-11324
- AC: AC-11324.1, AC-11324.2, AC-11324.3, AC-11324.4, AC-11324.5, AC-11324.6
- Files: src/components/kakao/panes/TemplatePane.tsx, src/components/kakao/panes/TemplatePane.test.tsx, src/components/kakao/panes/template/**, src/components/kakao/TalkBubble.tsx, src/components/kakao/TalkBubble.test.tsx, src/components/kakao/TalkPreview.tsx, src/components/kakao/TalkPreview.test.tsx, src/components/kakao/panes/WaitPane.tsx, src/components/kakao/panes/WaitPane.test.tsx, src/components/patients/KakaoPanel.tsx, src/components/patients/KakaoPanel.test.tsx
- Tests: src/components/kakao/panes/TemplatePane.test.tsx, src/components/kakao/TalkPreview.test.tsx
- TDD: required — 시안 `?s=kat|katno` 글 그대로, 안 통과한 문구는 못 고름, 짝이 덜 맞으면 저장 안 함, 이은 문구에 [문구 고치기] 없음
- 차례: 4차 Phase 2 (TASK-28과 나란히, KakaoScreen은 TASK-28이 고친다)

## TASK-30: 4차 문서 · 도우미 새 판 알림 파일
- REQ: REQ-11320, REQ-11325
- AC: AC-11320.3, AC-11325.6
- Files: docs/ADR.md, CLAUDE.md, src/kakaoDocs.test.ts, public/helper-update/latest.json, specs/kakao-alimtalk/**
- Tests: src/kakaoDocs.test.ts
- TDD: skip — 문서 글과 릴리스 뒤 알림 파일(글 대조는 kakaoDocs.test.ts)
- 차례: 문서는 Phase 1, latest.json은 도우미 0.23.0 릴리스 뒤

## TASK-31: 5차 — 더한 문구 지우기 · 같은 이름 솔라피 문구 가르기
- REQ: REQ-11328, REQ-11324
- AC: AC-11328.1, AC-11328.2, AC-11328.3, AC-11328.4, AC-11324.1
- Files: supabase/migrations/20261215100000_kakao_template_delete.sql, supabase/kakaoTemplateDelete.rls.test.ts, src/lib/storage/kakao.ts, src/lib/storage/kakao.test.ts, src/lib/kakao/talk.ts, src/lib/kakao/talk.test.ts, src/components/kakao/useKakao.ts, src/components/kakao/useKakao.test.ts, src/components/kakao/KakaoScreen.tsx, src/components/kakao/KakaoScreen.test.tsx, src/components/kakao/panes/TemplatePane.tsx, src/components/kakao/panes/TemplatePane.test.tsx, src/components/kakao/panes/template/**, src/components/kakao/panes/settings/KindWords.tsx, src/lib/demo/packs/people/**
- Tests: supabase/kakaoTemplateDelete.rls.test.ts, src/lib/storage/kakao.test.ts, src/lib/kakao/talk.test.ts, src/components/kakao/panes/TemplatePane.test.tsx, src/components/kakao/useKakao.test.ts
- TDD: required — 기본 문구 · 쓰는 문구 · 데스크 · 다른 병원 · 보는 중 · anon은 못 지움, 두 번 실행, 기록 그대로, 확인 창을 거쳐야 지움, 이름이 같을 때만 글 첫 줄을 붙임
- 차례: 5차(하나)
