# 작업 분할: 리비짓 넣기 · 꼬리표 (revisit-sync)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`, `- 차례:`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다(TASK-8만 명령 표·판이 도우미·웹·확장에 함께 걸려 있어 한 TASK로 묶었다 — 하나만 바꾸면 세 쪽 시험이 깨진다).
>
> **할 순서**: 먼저 할 일 → Phase 1(TASK-1 문서 · TASK-2 웹 순수 계산 · TASK-3 도우미 Core 리비짓 · TASK-4 도우미 lastvisit, 파일이 겹치지 않아 지금 바로 동시에) → **patients-excel 코드가 이 갈래(feat-revisit-sync)에 합쳐진 뒤** Phase 2(TASK-5 DB · TASK-6 오류 번호 · TASK-7 꼬리표 판정 · TASK-8 명령 표·판, 동시에) → Phase 3(TASK-9 도우미 창·잇기 · TASK-10 저장 층 · TASK-11 Worker · TASK-12 넣기 차례, 동시에) → Phase 4(TASK-13 저절로 넣기 · TASK-14 꼬리표 화면 · TASK-15 넣기 화면, 동시에) → Phase 5(TASK-16 설정 칸 잇기 · TASK-17 판 뒤따라 고치기) → Phase 6(전체 검사·검토 한 번).
> 시험 자료(이름·전화·주민번호·차트번호·날짜·열쇠·병원 번호)는 모두 지어낸 값이다. 실제 비트·리비짓에 붙지 않는다(가짜 통로·가짜 HTTP). 화면은 PC 모양만 만든다(휴대폰 전용 모양 없음).

## 먼저 할 일 (코드 작업 아님)
1. 시안 `docs/mockups/revisit-sync/index.html`은 2026-12-01 승인됐다(8e3002a0). 설정 칸 이름 `리비짓`과 설명 끝 문장(AC-9701.1)은 시안 notes의 '제안'이고 사용자가 이 명세로 정했다(design.md 9절)
2. 사용자가 `/sdd approve revisit-sync`를 입력한다
3. Phase 2를 시작하기 전에 patients-excel 코드(표 `revisit_settings` migration · `RevisitSetting.tsx` · 오류 번호 · `Icon`의 `plus`·`external`)가 이 갈래에 합쳐져 있어야 한다(`git merge feat-patients-excel`). Phase 1은 기다리지 않는다
4. SQL `supabase/migrations/20261201200000_revisit_sync.sql`은 사용자가 Supabase SQL Editor에 직접 붙인다(patients-excel SQL 다음, 배포 전, design.md 11절). 일꾼은 SQL을 실행하지 않는다
5. 도우미 0.16.0 · 확장 0.6.0 설치 파일 만들기와 비트 PC 설치는 배포 때(`ssk-clinic-pc-files`). 리비짓 열쇠는 사용자가 비트 PC 도우미 창에 직접 넣는다(일꾼·Claude는 열쇠를 보지 않는다)

## TASK-1: ADR-057 · CLAUDE.md 예외 줄
- REQ: REQ-9718
- AC: AC-9718.1, AC-9718.2
- Files: docs/ADR.md, CLAUDE.md, src/googleLinkDocs.test.ts, src/revisitDocs.test.ts
- Tests: src/revisitDocs.test.ts, src/googleLinkDocs.test.ts
- TDD: required — 새 시험: ADR-057 제목·맥락·결정·대안·결과가 design.md 7절 글 그대로·맨 끝·번호 하나, CLAUDE.md `- 예외 (ADR-057)` 줄이 ADR-053 줄 바로 다음·핵심 낱말(api.re-visit.kr · 앞 7자리 · DPAPI · Worker · 숫자)·`ADR-052`/`ADR-053` 글자 없음, 지금 예외 줄은 그대로. `googleLinkDocs.test.ts`는 예외 머리 목록 끝에 `'- 예외 (ADR-057)'`만 더한다(`src/b2b-merge.test.ts`의 ADR 차례 시험이 그대로 지나야 한다)
- 차례: Phase 1

## TASK-2: 웹 순수 계산 `lib/revisit` · 모양 `types/revisit.ts` (환자 자료 아님)
- REQ: REQ-9705, REQ-9706, REQ-9707, REQ-9708, REQ-9710, REQ-9715
- AC: AC-9705.1, AC-9705.2, AC-9705.4, AC-9705.5, AC-9705.6, AC-9706.1, AC-9706.2, AC-9707.1, AC-9707.3, AC-9708.2, AC-9708.4, AC-9708.5, AC-9710.2, AC-9715.3
- Files: src/types/revisit.ts, src/lib/revisit/tags.ts, src/lib/revisit/tags.test.ts, src/lib/revisit/schedule.ts, src/lib/revisit/schedule.test.ts, src/lib/revisit/reply.ts, src/lib/revisit/reply.test.ts, src/lib/revisit/text.ts, src/lib/revisit/text.test.ts
- Tests: src/lib/revisit/tags.test.ts, src/lib/revisit/schedule.test.ts, src/lib/revisit/reply.test.ts, src/lib/revisit/text.test.ts
- TDD: required — tags: 막는 글 넷(차례·코드 포인트 길이·대소문자 같은 이름·자기 줄 빼기), 처음 셋·새 꼬리표 처음 값, readRule(모르는 kind·params 범위 밖 → null), condText 넷(시안 글 그대로 · 지운 묶음), nextSort. schedule: dueKind 차례·켜짐·저녁 시각·멈춘 날·오늘 성공 있음, windowFor 넷(through 없음·어제까지 됨·빈 기간 null·400일 자르기·처음 1년 T−1년+1~T·윤년 2월 29일·연말). reply: 넷 읽기(정한 칸만·모르는 칸·숫자 범위·pcTag 꼴·64자 넘는 글자 → null). text: 날짜·온 날·어떻게·실패 까닭 표·끝 줄 까닭 넷·넣는 중 줄·처음 1년 줄·남은 시간·카드 요약·천 단위 쉼표. 모양은 design.md 3-1 그대로
- 차례: Phase 1

## TASK-3: 도우미 Core — 리비짓 넣기 논리 (netstandard2.0)
- REQ: REQ-9711, REQ-9712, REQ-9713, REQ-9719
- AC: AC-9711.1, AC-9711.2, AC-9711.3, AC-9711.4, AC-9711.5, AC-9711.6, AC-9711.7, AC-9711.8, AC-9712.1, AC-9712.2, AC-9712.3, AC-9712.4, AC-9712.5, AC-9713.2, AC-9713.3, AC-9713.4, AC-9713.5, AC-9719.3
- Files: helper/src/Precheck.Core/Revisit/**, helper/tests/Precheck.Core.Tests/Revisit/**, helper/tests/revisit-core.dotnet.test.ts
- Tests: helper/tests/revisit-core.dotnet.test.ts, helper/tests/Precheck.Core.Tests/Revisit/**
- TDD: required — 명령 표는 시험 안에서 design.md 3-9 글로 `CommandTable.Parse`(embedded `commands.json`은 TASK-8이 고침). payload 검사(tags 꼴·기간·first), 후보(V ∪ T ∪ X · 같은 d·t 보냄 뺌 · 차례), dry 숫자, 칸 만들기(주민번호 `YYMMDD-G******`·휴대폰 꼴 둘·성별 칸/주민번호 7번째·생일·내원 시각 +09:00·보험 맞춤 표·tagNames 있음/`[]`/없음·주소 칸 없음), 휴대폰 없음·안 받음 세기와 '못 보냄' 다시 세지 않기, 500명·512,000바이트 나누기, 리비짓 숫자 셈(same·rejected), 보낸 기록 쓰기·failed·시간 넘음이면 안 씀·병원 바뀌면 비움, 가짜 transport로 토큰 머리·재사용 14분·401 한 번 새로·jobs 머리·idempotency 글자 꼴(묶음마다 새로·다시 하기 때 같음)·상태 간격·Retry-After(120 상한)·3번·번호 표, `api.re-visit.kr` 밖 주소 막힘, 열쇠 저장(머리·entropy·pcTag 그대로/새로)·status 답 칸·ping 200/404/403, `RevisitSql` 글자에 `LEFT(` + `PbsResNum, 7)` 꼴만 · 주소·집 전화·메모 칸 없음, 기록 줄에 이름·전화·주민번호·차트번호·열쇠·토큰 없음. C# 시험 이름에 AC ID, 감싸개 FILTER `Precheck.Core.Tests.Revisit`
- 차례: Phase 1

## TASK-4: 도우미 `contact.targets` kind `lastvisit`
- REQ: REQ-9714
- AC: AC-9714.1, AC-9714.2
- Files: helper/src/Precheck.Core/Contact/LastVisitTargets.cs, helper/src/Precheck.Core/Contact/ContactCommands.cs, helper/src/Precheck.Core/Contact/ListSql.cs, helper/tests/Precheck.Core.Tests/Contact/Read/LastVisitTargets.test.cs, helper/tests/lastvisit-read.dotnet.test.ts
- Tests: helper/tests/lastvisit-read.dotnet.test.ts, helper/tests/Precheck.Core.Tests/Contact/Read/LastVisitTargets.test.cs
- TDD: required — `LapsedTargets`와 같은 차례(기간 검사 → HospitalGate → SQL 하나 → 환자마다 한 줄 → 조각). SQL `ListSql.LastVisitSql`은 `LapsedSql`에서 `Days>=2`를 빼고 오늘 접수까지 넣은 꼴(`@until` = 내일 0시), 이름·전화·주민번호 칸 없음(글자 검사), 처방 20개·차례, 기간 틀림 → E-HELPER-BAD-MESSAGE(비트 안 건드림), 300,000줄 넘음 → E-BIT-READ-FAILED, 허용 목록(`ListSql.IsAllowed`) 안. 분기 시험은 `CommandTable.Parse`로 kind에 `lastvisit`을 더한 표를 쓴다(embedded 표는 TASK-8). 지금 contact 시험은 그대로 지나야 한다
- 차례: Phase 1

## TASK-5: DB — revisit_settings 칸 · revisit_tags · revisit_runs · 함수 다섯 (migration + RLS 시험)
- REQ: REQ-9716, REQ-9706, REQ-9708, REQ-9710
- AC: AC-9716.1, AC-9716.2, AC-9716.3, AC-9716.4, AC-9716.5, AC-9716.6, AC-9716.7, AC-9716.8, AC-9716.9, AC-9706.3, AC-9706.4, AC-9706.5, AC-9708.2, AC-9710.4, AC-9710.5
- Files: supabase/migrations/20261201200000_revisit_sync.sql, supabase/revisitSync.rls.test.ts
- Tests: supabase/revisitSync.rls.test.ts
- TDD: required — `supabase/uisarangUpload.rls.test.ts`와 같은 방법(PGlite, 앞 migration 모두(patients-excel 표 포함) → 이 파일 → 한 번 더). 머리 주석·LF, 새 칸 기본값·검사(시각·pc_tag·멈춤 셋·first 둘), 원장 네 칸만 고침(나머지 칸 42501), 꼬리표 RLS(원장 넷·다른 병원·데스크·대기·거절·병원 없음 0줄·anon·보는 중), 10개 한도·동시 넣기, 같은 이름(대소문자), 처음 셋 넣기(넣기·고치기로 켬 · migration 때 이미 켬 · 다시 켜도 안 넣음), runs 원장 읽기만·직접 쓰기 막힘, revisit_plan(원장·데스크 같음·보는 중 null·다른 병원 없음), link(원장만·병원 번호 바뀌면 처음으로·enabled 아님 42501), test(넣는 PC만·멈춤 셋만 멈춤·되면 지움), claim(design.md 6절 경우 모두: 살아 있는 넣기·끊긴 first 되살리기·멈춘 날·오류 30분·open 하루 한 번·실패 3번·30분·저녁 시각·manual 원장만·기간 검사 22023·first 기간 다름 22023·400일 지운다), report(더하기·미리 세기·끝나면 through_day `least(to, 오늘−1)`·first done·stopped면 멈춘 날·멈춤 오류·다른 병원 줄은 그대로·끝난 줄 그대로·숫자 검사 22023), 함수 권한(PUBLIC·anon 없음·definer·search_path ''), 두 번 돌려도 같음, 이 기능 밖은 안 바뀜. SQL 글은 design.md 6절
- 차례: Phase 2 (patients-excel 코드 합친 뒤)

## TASK-6: 오류 번호 열하나
- REQ: REQ-9717
- AC: AC-9717.1
- Files: src/types/errors.ts, src/lib/errors.ts, src/lib/errors.test.ts
- Tests: src/lib/errors.test.ts
- TDD: required — design.md 3-11 글 그대로, 번호 모양·'병원' 낱말 없음·`니다.` 없음(지금 전체 번호 시험에 더한다). patients-excel이 더한 번호는 그대로
- 차례: Phase 2 (patients-excel 코드 합친 뒤)

## TASK-7: 꼬리표 판정 (환자 자료 구역 `lib/patients`)
- REQ: REQ-9709
- AC: AC-9709.1, AC-9709.2, AC-9709.3, AC-9709.4, AC-9709.5, AC-9709.6
- Files: src/lib/patients/revisitTags.ts, src/lib/patients/revisitTags.test.ts
- Tests: src/lib/patients/revisitTags.test.ts
- TDD: required — readLastVisits(꼴·기간 밖·틀린 줄 → throw), F/U(예정만·조건부 켜면 포함·구분 셋·N일 경계 T와 T+N−1·같은 차트 여러 줄), 정기 주사(규칙 둘·전체·지난 예정), 장기 미방문(k 넷·`monthsBack` 경계 날·24달 넘음 빠짐·days 1이면 안 붙음·오늘 온 분 안 붙음), 마지막 진료(코드 대소문자·지운 묶음 → 아무도·한 번 온 분도), 꺼진 규칙·모르는 규칙, tagNames 차례(sort)·번호 오름차순·꼬리표 없는 차트 없음·counts, countRule(새 규칙 하나), 50,000차트 넘음 throw. 모양은 `types/revisit.ts`(TASK-2)·`types/patients.ts`의 줄 모양 그대로
- 차례: Phase 2 (TASK-2 뒤)

## TASK-8: 명령 표 · 판 0.16.0 / 0.6.0 · 웹 통로 모양
- REQ: REQ-9715
- AC: AC-9715.1, AC-9715.2, AC-9715.3
- Files: src/lib/bridge/commands.json, src/types/bridge.ts, src/lib/bridge/protocol.ts, src/lib/bridge/protocol.test.ts, src/lib/bridge/versions.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/client.test.ts, extension/manifest.json, extension/src/manifest.test.ts, extension/src/relay.test.ts, extension/src/background.test.ts, helper/Directory.Build.props, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts, helper/tests/protocol.dotnet.test.ts, helper/tests/Precheck.Core.Tests/Protocol/CommandTable.test.cs, helper/tests/Precheck.Core.Tests/Protocol/Dispatcher.test.cs
- Tests: src/lib/bridge/protocol.test.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/client.test.ts, extension/src/manifest.test.ts, extension/src/relay.test.ts, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts, helper/tests/protocol.dotnet.test.ts
- TDD: required — commands.json에 design.md 3-9 글 그대로(넷 + kind `lastvisit`), 웹 표 시험(SMALL에 셋·SEND에 `revisit.push`·patient 값·confirm은 `sheet.link`·`revisit.link`·payload 칸 이름), checkResult가 `lib/revisit/reply`로 셋을 보고 틀리면 E-BRIDGE-BAD-REPLY, `revisit.push`가 조각 답·진행 답은 `bit.input`만(그대로), 판 글자(도우미 0.16.0 = LATEST_HELPER = REVISIT_HELPER, 확장 0.6.0 = REVISIT_EXTENSION, MIN 그대로)를 맞추는 시험의 '최신' 글자만 바꾼다, C# 명령 표 시험(이름 목록·보내기 명령 셋·환자 자료 명령 result 막기 목록에 `revisit.push` 요청 더함)
- 차례: Phase 2 (TASK-2 뒤)

## TASK-9: 도우미 윈도우 · 잇기 (열쇠 창 · HTTP · 등록 · SQL 허용)
- REQ: REQ-9713, REQ-9712, REQ-9711
- AC: AC-9713.1, AC-9713.3, AC-9713.5, AC-9712.5, AC-9711.4
- Files: helper/src/Precheck.Windows/RevisitKeyWindow.cs, helper/src/Precheck.Windows/RevisitHttpTransport.cs, helper/src/Precheck.Helper/Commands/RevisitHelperServices.cs, helper/src/Precheck.Helper/Program.cs, helper/src/Precheck.Core/Bit/Sql.cs, helper/tests/Precheck.Windows.Tests/Revisit/**, helper/tests/Precheck.Core.Tests/Bit/**, helper/tests/revisit-helper.dotnet.test.ts
- Tests: helper/tests/revisit-helper.dotnet.test.ts, helper/tests/Precheck.Windows.Tests/Revisit/**
- TDD: required — `sheet-commands.dotnet.test.ts`·`SheetWindows.test.cs`와 같은 방법: 창이 `IRevisitKeyWindow`를 따르고 STA·맨 위·600·맑은 고딕·기본 단추 [취소]·10분·[보기]/[숨기기]·글은 Core의 글 상수(AC-9713.1 그대로)·시험 전 [저장] 막힘·칸 바꾸면 다시 막힘, HTTP는 HttpWebRequest TLS 1.2·넘김 안 따라감·60초·`RevisitUrls.IsAllowed` 밖 주소 안 보냄(로컬 가짜 서버), 저장 폴더·DpapiProtector·entropy 둘, Program.cs에 `RevisitCommands.Register` 한 줄·모든 `revisit.*` 처리기 붙음, `Bit/Sql.cs` 사슬에 `Revisit.RevisitSql`(허용 목록 밖 SQL은 그대로 막힘, 비트 SQL 찾아보기 시험이 있으면 새 문장도 맞춤), 기록 줄은 이름·번호뿐
- 차례: Phase 3 (TASK-3·TASK-8 뒤)

## TASK-10: 저장 층 `lib/storage/revisitSync.ts`
- REQ: REQ-9716, REQ-9707, REQ-9708, REQ-9719
- AC: AC-9716.5, AC-9707.3, AC-9708.6, AC-9708.7, AC-9719.1
- Files: src/lib/storage/revisitSync.ts, src/lib/storage/revisitSync.test.ts
- Tests: src/lib/storage/revisitSync.test.ts
- TDD: required — design.md 3-5 함수마다: rpc 이름·인자 이름(`p_*`), 계획 JSON 읽기(readRule로 틀린 꼬리표 빼기·null), 일정 네 칸 upsert(onConflict hospital_id, 몸통 네 칸만), 기록 10줄 옮기기(칸 이름 바꿈), 꼬리표 넣기·고치기·지우기(몸통 칸만·이름 앞뒤 빈칸 뺌), 23514 → 10개 까닭·23505 → 같은 이름 까닭·그 밖 E-REVISIT-SAVE, 읽기 실패 E-REVISIT-READ, 모든 몸통에 hospital_id·updated_at·환자 값 없음, counts 열쇠 목록 그대로
- 차례: Phase 3 (TASK-2·TASK-5·TASK-6 뒤)

## TASK-11: revisit Worker (환자 자료 구역 `workers/revisit`)
- REQ: REQ-9709, REQ-9711, REQ-9719
- AC: AC-9709.1, AC-9709.6, AC-9711.2, AC-9711.3, AC-9719.2
- Files: src/workers/revisit.worker.ts, src/workers/revisit/handler.ts, src/workers/revisit/handler.test.ts
- Tests: src/workers/revisit/handler.test.ts
- TDD: required — 가짜 포트로 메시지 차례(stored 읽기 실패여도 계속·plan 범위·piece·lastvisit·tags counts만 답·count·push payload 글자 모양(v·run·from/to 없을 때 칸 없음·dry·tagNames·tags)·sent id 조각 모아 readPushReply·틀린 답 E-BRIDGE-BAD-REPLY·포트 실패 번호 그대로), 화면 답에 차트번호·이름·꼬리표 표가 없음, store.save를 보내지 않음, 환자 탭 Worker 파일을 고치지 않고 함수만 가져다 씀. 입구는 `patients.worker.ts`와 같은 모양
- 차례: Phase 3 (TASK-7·TASK-8 뒤)

## TASK-12: 넣기 차례 `runRevisit` · 미리 세기 `preview`
- REQ: REQ-9706, REQ-9710, REQ-9705, REQ-9708, REQ-9719
- AC: AC-9706.1, AC-9706.3, AC-9706.4, AC-9710.3, AC-9710.4, AC-9705.4, AC-9708.6, AC-9719.2
- Files: src/components/revisit/run/runRevisit.ts, src/components/revisit/run/runRevisit.test.ts, src/components/revisit/run/preview.ts, src/components/revisit/run/preview.test.ts
- Tests: src/components/revisit/run/runRevisit.test.ts, src/components/revisit/run/preview.test.ts
- TDD: required — deps 흉내로: 꺼짐·옛 판(hello)·열쇠 없음·다른 PC면 통로·잡기 없이 끝(기록 없음), 잡기 null이면 busy, Worker 싣기 차례(store.load → plan → 조각 → lastvisit(24달 전 다음 날 ~ 오늘) → tags), 조각 실패면 E-REVISIT-TAGS 끝 보고, dry → 미리 세기 보고(planned·plannedVisit·plannedTagOnly·batchesLeft), 묶음마다 더하기 보고·마지막에 tagCounts, more 거짓에서 끝 보고, 도우미 오류 번호 그대로 끝 보고, stopRequested면 묶음 뒤 stopped 보고, yielding이면 보고 없이 닫음, onProgress 숫자만, 끝에 Worker·통로 닫음, 던지지 않음. preview: 한 번만 싣고 규칙마다 count, 실패면 null. 모양은 `types/revisit.ts` 그대로(저장 층·Worker는 deps로 받음 — TASK-10·11을 기다리지 않음)
- 차례: Phase 3 (TASK-2·TASK-6·TASK-8 뒤)

## TASK-13: 저절로 넣기 `RevisitAuto` · 앱 틀
- REQ: REQ-9710
- AC: AC-9710.1, AC-9710.3, AC-9710.5, AC-9710.6
- Files: src/components/revisit/auto/RevisitAuto.tsx, src/components/revisit/auto/RevisitAuto.test.tsx, src/components/revisit/auto/revisitAuto.test.ts, src/components/shell/AppShell.tsx, src/components/shell/shell.test.tsx
- Tests: src/components/revisit/auto/revisitAuto.test.ts, src/components/revisit/auto/RevisitAuto.test.tsx, src/components/shell/shell.test.tsx
- TDD: required — `sheetAuto.ts`·`AutoUpload` 본보기: 15초 뒤·30초마다, 보는 중 쉼, 계획 꺼짐·넣는 PC 없음·저절로 꺼짐·멈춤 오류·할 일 없음이면 통로 안 건드림, enterBackground 못 잡으면 다음 차례, 넣는 PC 아님·옛 판이면 10분 다시 묻지 않음, locks ifAvailable, runRevisit 부르기(manual 거짓), 멈추면 새 일 없음·닫음, 화면에 아무것도 그리지 않음, 던지지 않음. AppShell은 `GcalSync` 옆에 `<RevisitAuto />` 한 줄(지금 셋은 그대로)
- 차례: Phase 4 (TASK-10·TASK-11·TASK-12 뒤)

## TASK-14: 꼬리표 화면 (목록 · 편집기 · 지우기 확인)
- REQ: REQ-9708, REQ-9702
- AC: AC-9708.1, AC-9708.3, AC-9708.4, AC-9708.5, AC-9708.6, AC-9708.7, AC-9708.8, AC-9702.3
- Files: src/components/revisit/settings/tags/RevisitTags.tsx, src/components/revisit/settings/tags/RevisitTags.test.tsx, src/components/revisit/settings/tags/TagEditor.tsx, src/components/revisit/settings/tags/TagEditor.test.tsx
- Tests: src/components/revisit/settings/tags/RevisitTags.test.tsx, src/components/revisit/settings/tags/TagEditor.test.tsx
- TDD: required — 시안 `?s=tags`·`?s=tags-err` 글 그대로(머리·수·다 찼어요·설명·표 머리·스위치 이름·꺼짐·조건 글·고치기/지우기·고치는 중·새로 더하는 중·편집기 제목·세는 글·막는 글 넷·조건 넷과 세부·저장 줄 둘·더하기 옆 글 둘·지우기 확인 줄·표 아래 글), 스위치 바로 저장·실패 되돌림, 저장·지우기 저장 층 부르기·실패 줄(9절), countFor 세는 중·n명·못 셈, 보는 중 읽기만, 처방 묶음 없음. props는 design.md 3-8
- 차례: Phase 4 (TASK-10·TASK-12 뒤)

## TASK-15: 넣기 화면 (띠 · 열쇠 차례 · 오류 상자 · 네 칸 · 처음 1년 · [지금 넣기] · 기록 · 카드)
- REQ: REQ-9702, REQ-9703, REQ-9704, REQ-9705, REQ-9706, REQ-9707, REQ-9719
- AC: AC-9702.1, AC-9702.2, AC-9703.1, AC-9703.2, AC-9703.3, AC-9703.4, AC-9703.5, AC-9704.1, AC-9704.2, AC-9704.3, AC-9704.4, AC-9704.5, AC-9704.6, AC-9704.7, AC-9705.1, AC-9705.2, AC-9705.3, AC-9705.4, AC-9705.5, AC-9705.6, AC-9706.2, AC-9706.3, AC-9706.5, AC-9707.1, AC-9707.2, AC-9707.3, AC-9719.2
- Files: src/components/revisit/settings/RevisitSync.tsx, src/components/revisit/settings/RevisitSync.test.tsx, src/components/revisit/settings/useRevisitSync.ts, src/components/revisit/settings/useRevisitSync.test.ts, src/components/revisit/settings/push/**, src/components/common/Icon.tsx, src/components/common/Icon.test.tsx
- Tests: src/components/revisit/settings/RevisitSync.test.tsx, src/components/revisit/settings/useRevisitSync.test.ts, src/components/revisit/settings/push/**, src/components/common/Icon.test.tsx
- TDD: required — 시안 `?s=nokey|helper|first|on|err-key|err-ip|err-helper` 글·자리 그대로(9절 기본값 포함), 안 메뉴 두 단추·`tags` prop 자리, 열쇠 넣기 → revisit.link 기다림 → saved면 revisit_link·처음 1년 시작/취소면 그대로, 도우미 없음·옛 판(hello 판 글자, revisit.* 안 부름), 연결 시험 → revisit_test, 넣는 PC 이 PC/다른 PC, 멈춤 셋 상자, 네 칸 숫자·쉼표, [지금 넣기] 켜짐 넷·넣는 중 줄·끝 줄·잡기 null 글, 처음 1년 상자(진행 막대 aria·남은 시간·멈추기·멈춤·이어 넣기·끝 줄), 기록 표(실패 줄 합친 칸·멈춤·처음 1년 줄), 카드(접힘 머리 요약·네 값 저장·시각 검사·취소·저장 실패 줄), 30초 다시 읽기, 보는 중 읽기만, 화면 상태·저장소에 환자 값 없음. Icon에 `key`·`box`(시안 SVG 그대로) 더하고 이름 목록 시험만 고친다
- 차례: Phase 4 (TASK-10·TASK-12 뒤)

## TASK-16: 설정 탭 '리비짓' 칸 잇기 (patients-excel `RevisitSetting` 고치기)
- REQ: REQ-9701, REQ-9702
- AC: AC-9701.1, AC-9701.2, AC-9701.3, AC-9702.3
- Files: src/components/settings/RevisitSetting.tsx, src/components/settings/RevisitSetting.test.tsx, src/app/(app)/settings/page.test.tsx, src/components/settings/viewMode.test.tsx
- Tests: src/components/settings/RevisitSetting.test.tsx, src/app/(app)/settings/page.test.tsx, src/components/settings/viewMode.test.tsx
- TDD: required — 제목 `리비짓`·설명 끝 문장(patients-excel AC-9603.3 기대 글만 이 글로 바꿈, 저장·오류·보는 중 시험은 그대로), 꺼짐 흐린 상자 다섯 줄, 켜짐이면 `<RevisitSync tags={(ctx) => <RevisitTags {...ctx} />} />`·흐린 상자 없음, 보는 중 읽기만이 안까지 감. 지금 설정 화면 시험은 새 부품 흉내만 더한다
- 차례: Phase 5 (TASK-14·TASK-15 뒤)

## TASK-17: 도우미 판 0.16.0 · 명령 25개 뒤따라 고치기 (다른 기능 C# 시험)
- REQ: REQ-9715
- AC: AC-9715.2
- Files: helper/tests/Precheck.Core.Tests/Calendar/CalendarTargets.test.cs, helper/tests/Precheck.Core.Tests/Revenue/RevenueCommands.test.cs, helper/tests/Precheck.Core.Tests/Sheet/SheetCommands.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsExtra.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsReport.test.cs, helper/tests/Precheck.Core.Tests/Sunap/SunapTargets.test.cs
- Tests: helper/tests/Precheck.Core.Tests/Calendar/CalendarTargets.test.cs, helper/tests/Precheck.Core.Tests/Revenue/RevenueCommands.test.cs, helper/tests/Precheck.Core.Tests/Sheet/SheetCommands.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsExtra.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsReport.test.cs, helper/tests/Precheck.Core.Tests/Sunap/SunapTargets.test.cs
- TDD: exempt — 동작 코드 없이 시험 기대 값만 고친다. TASK-8이 판을 0.16.0으로 올리고 명령을 25개(revisit 넷)·`contact.targets` kind에 `lastvisit`을 더해, 다른 기능 시험이 못 박은 판 글자 `"0.15.0"`·명령 수 21·명령 목록이 어긋났다. 그 기대 값만 새 값으로 바꾸고 다른 단언은 그대로 둔다. `dotnet test helper/tests/Precheck.Core.Tests -f net10.0` 실패 0
- 차례: Phase 5 (TASK-8 뒤, TASK-16과 함께)

## TASK-18: 마지막 검토 고침 (처음 1년 오류 멈춤 상자 · 다른 탭 [멈추기] · 미리 세기 통로 닫기 · 카드 저장 중 막기 · 줄 끝 LF)
- REQ: REQ-9706, REQ-9707, REQ-9702
- AC: AC-9706.2, AC-9706.3, AC-9707.2, AC-9702.3
- Files: src/components/revisit/run/runRevisit.ts, src/components/revisit/run/runRevisit.test.ts, src/components/revisit/settings/RevisitSync.tsx, src/components/revisit/settings/RevisitSync.test.tsx, src/components/revisit/settings/useRevisitSync.ts, src/components/revisit/settings/useRevisitSync.test.ts, src/components/revisit/settings/push/**, src/components/settings/RevisitSetting.tsx, src/components/settings/RevisitSetting.test.tsx, src/components/shell/shell.test.tsx, src/lib/revisit/tags.ts, src/lib/revisit/reply.test.ts, src/components/revisit/auto/revisitAuto.test.ts
- Tests: src/components/revisit/run/runRevisit.test.ts, src/components/revisit/settings/RevisitSync.test.tsx, src/components/revisit/settings/useRevisitSync.test.ts, src/components/revisit/settings/push/**, src/components/settings/RevisitSetting.test.tsx
- TDD: required — design.md 3-6 묶음 사이 계획 다시 읽기(처음 1년 `firstPausedOn === today`·꺼짐·멈춤 오류면 지금 묶음 뒤 stopped 끝, 다시 읽기 실패는 이어 감), 9절 처음 1년 오류 멈춤·기다림 상자 글·[이어 넣기](manual)·띠 끝과 [멈추기]는 실제로 돌 때만, 3-8 ctx `onEditorClose`가 미리 세기 통로를 닫음·`RevisitSetting`이 넘김, 9절 카드 저장 중 aria-disabled. 줄 끝: `shell.test.tsx`·`tags.ts`·`reply.test.ts`·`revisitAuto.test.ts`를 LF로(내용은 그대로)
- 차례: Phase 5 뒤 (마지막 검토 FIX)

## TASK-19: 차트번호 앞 빈칸 고침 · 도우미 0.16.1
- REQ: REQ-9711, REQ-9715
- AC: AC-9711.9, AC-9715.2
- Files: helper/src/Precheck.Core/Revisit/RevisitSql.cs, helper/tests/Precheck.Core.Tests/Revisit/RevisitPrivacy.test.cs, helper/tests/Precheck.Core.Tests/Bit/RevisitHelper.test.cs, helper/Directory.Build.props, src/lib/bridge/versions.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/protocol.test.ts, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts, helper/tests/Precheck.Core.Tests/Calendar/CalendarTargets.test.cs, helper/tests/Precheck.Core.Tests/Revenue/RevenueCommands.test.cs, helper/tests/Precheck.Core.Tests/Sheet/SheetCommands.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsExtra.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsReport.test.cs, helper/tests/Precheck.Core.Tests/Sunap/SunapTargets.test.cs
- Tests: helper/tests/Precheck.Core.Tests/Revisit/RevisitPrivacy.test.cs, src/lib/bridge/handshake.test.ts, src/lib/bridge/protocol.test.ts, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts
- TDD: required — `RevisitSql.ChartsSql`의 차트 칸 견주기가 `LTRIM(RTRIM(b.PbsChtNum)) IN (`이고 그냥 `b.PbsChtNum IN (`은 없다(SQL 글자 시험, 허용 목록·매개변수 100칸 그대로). 판 0.16.1: `Directory.Build.props`·`LATEST_HELPER`는 0.16.1, `REVISIT_HELPER`는 0.16.0 그대로(≤ LATEST), 확장 0.6.0 그대로 — 판 글자를 박아 둔 다른 기능 시험은 글자만 0.16.1로
- 차례: TASK-18 뒤 (2026-12-01 첫 진짜 넣기에서 찾음). 고친 뒤 '못 보냄' 6,657명은 다음 날 처음 넣기 때 저절로 다시 읽힌다(AC-9711.1 하루 한 번 다시 읽기)

## Phase 6: 전체 검사·검토 (코드 작업 아님)
- `npx tsc --noEmit` · `npm run lint`(환자 자료 구역 울타리) · `npm test`(`src/guardrails.test.ts`·도우미 dotnet 감싸개 포함) · `npm run build`
- 독립 검토는 맨 끝에 한 번(사용자 지시). 특히 주민번호 앞 7자리 SQL·기록 줄·서버 몸통에 환자 값이 없는지
- 화면 사진은 PC 폭(1440px)만 찍어 시안 열 상태와 견준다(`ssk-screen-check`). 배포는 design.md 11절 차례, 첫 진짜 넣기 뒤 10절 1·2를 본다
