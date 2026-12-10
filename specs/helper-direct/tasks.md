# 작업 분할: 확장 없이 도우미와 바로 잇기 · 도우미 스스로 새 판

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 같은 Phase의 TASK는 파일이 겹치지 않아 일꾼 여럿이 나란히 한다. 앞 Phase를 합친 뒤 다음 Phase를 시작한다.
> 도우미 시험은 이 PC(윈도)에서 `dotnet test`(vitest 감싸개 `helper/tests/*.dotnet.test.ts`)로 돌린다.

# Phase 1

## TASK-1: 명령 표에 바로 잇기 주소·옛 주소
- REQ: REQ-10805 (AC-10805.3), REQ-10801 (AC-10801.2의 origin 목록)
- Files: src/lib/bridge/commands.json, src/lib/bridge/helperUrl.ts, src/lib/bridge/helperUrl.test.ts, helper/src/Precheck.Core/Protocol/CommandTable.cs, helper/tests/Precheck.Core.Tests/Protocol/**, helper/tests/protocol.dotnet.test.ts, extension/src/manifest.test.ts
- Tests: src/lib/bridge/helperUrl.test.ts, helper/tests/protocol.dotnet.test.ts
- TDD: required

# Phase 2

## TASK-2: 도우미 창구 틀 (손잡기·프레임·세션·hello)
- REQ: REQ-10801 (AC-10801.2·.3·.5·.6·.7)
- Files: helper/src/Precheck.Core/Direct/**, helper/src/Precheck.Core/Protocol/Hello.cs, helper/tests/Precheck.Core.Tests/Direct/**, helper/tests/direct-core.dotnet.test.ts
- Tests: helper/tests/direct-core.dotnet.test.ts
- TDD: required

## TASK-3: 새 판 알림 파일·판 비교·서명·zip 검사
- REQ: REQ-10808 (AC-10808.2·.3), REQ-10809
- Files: helper/src/Precheck.Core/Update/UpdateManifest.cs, helper/src/Precheck.Core/Update/SemVer.cs, helper/src/Precheck.Core/Update/PackageCheck.cs, helper/src/Precheck.Core/Update/UpdateState.cs, helper/src/Precheck.Core/Update/UpdateHosts.cs, helper/tests/Precheck.Core.Tests/Update/**, helper/tests/update-core.dotnet.test.ts
- Tests: helper/tests/update-core.dotnet.test.ts
- TDD: required

## TASK-4: 웹 통로 바로 잇기 · 울타리 · 판 확인
- REQ: REQ-10804 (AC-10804.1~.6의 통로 쪽), REQ-10805 (AC-10805.1·.2), REQ-10806
- Files: src/lib/bridge/client.ts, src/lib/bridge/client.test.ts, src/lib/bridge/protocol.ts, src/lib/bridge/protocol.test.ts, src/lib/bridge/handshake.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/versions.ts, src/lib/bridge/workerSink.ts, src/lib/bridge/workerSink.test.ts, src/types/bridge.ts, eslint.config.mjs, src/guardrails.test.ts, src/components/gsheet/SunapTab.tsx, src/components/patients/PatientsEntry.tsx, src/components/stats/LoadControls.tsx, src/components/gsheet/auto/sheetAuto.ts, src/components/revisit/run/runRevisit.ts, src/components/worklog/useBitFill.ts, src/components/claim/useBridge.ts, src/components/claim/setup/steps.ts
- Tests: src/lib/bridge/client.test.ts, src/lib/bridge/protocol.test.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/workerSink.test.ts, src/guardrails.test.ts
- TDD: required
- 메모: 화면 파일은 새 상태 두 개(`asking`·`not-allowed`)를 갈래에 넣는 줄만 고친다(`asking`은 연결 중, `not-allowed`는 도우미 없음과 같게). 글·모양은 TASK-7이 한다.

## TASK-5: CSP · middleware 공개 경로
- REQ: REQ-10805 (AC-10805.4), REQ-10811 (AC-10811.3)
- Files: src/lib/csp.ts, src/lib/csp.test.ts, src/middleware.ts, src/middleware.test.ts, src/sunap-headers.test.ts, src/location-headers.test.ts, src/lib/forms/backgroundDocs.test.ts
- Tests: src/lib/csp.test.ts, src/middleware.test.ts
- TDD: required

# Phase 3

## TASK-6: 도우미 창구 모드 (늘 켜짐·같은 사용자·비트 입력 이어 가기·크롬 창)
- REQ: REQ-10801 (AC-10801.1·.4·.5), REQ-10802 (AC-10802.2·.3), REQ-10803
- Files: helper/src/Precheck.Helper/Program.cs, helper/src/Precheck.Helper/Serve/**, helper/src/Precheck.Windows/Serve/**, helper/src/Precheck.Helper/Commands/InputCommands.cs, helper/src/Precheck.Core/Input/HostSignal.cs, helper/src/Precheck.Windows/LoopbackPeer.cs, helper/src/Precheck.Windows/AutoStart.cs, helper/src/Precheck.Windows/BrowserWindow.cs, helper/tests/Precheck.Windows.Tests/Serve/**, helper/tests/Precheck.Core.Tests/Input/HostSignal*, helper/tests/direct-helper.dotnet.test.ts
- Tests: helper/tests/direct-helper.dotnet.test.ts
- TDD: required

## TASK-7: 웹 화면 — 허용 상태 · 연결 화면 · 뒤에서 도는 화면
- REQ: REQ-10804 (AC-10804.5·.6), REQ-10807
- Files: src/lib/helperLink/**, src/components/claim/setup/**, src/components/claim/bitLane.ts, src/components/claim/bitLane.test.ts, src/components/claim/useBridge.ts, src/components/claim/useBridge.test.ts, src/components/autoUpload/AutoUpload.tsx, src/components/autoUpload/AutoUpload.test.tsx, src/components/dashboard/live/readBitDays.ts, src/components/dashboard/live/readBitDays.test.ts, src/components/gsheet/auto/GoogleSheetAuto.tsx, src/components/gsheet/auto/GoogleSheetAuto.test.tsx, src/components/revisit/auto/RevisitAuto.tsx, src/components/revisit/auto/RevisitAuto.test.tsx, src/components/revisit/settings/push/lane.ts, src/components/revisit/settings/push/lane.test.ts
- Tests: src/lib/helperLink/loopback.test.ts, src/lib/helperLink/connect.test.ts, src/components/claim/setup/SetupScreen.test.tsx, src/components/claim/setup/steps.test.ts
- TDD: required
- 메모: 시안 승인 뒤에만. 화면 글은 시안 글 그대로.

## TASK-8: 설치 스크립트 · 판 내기 서명 · 공개 열쇠
- REQ: REQ-10802 (AC-10802.1·.4), REQ-10811 (AC-10811.1·.2·.4)
- Files: helper/install/**, .github/workflows/helper.yml, helper/src/Precheck.Core/Update/UpdateKey.cs, helper/tests/build.test.ts, helper/tests/install.test.ts, src/lib/helperUpdate/latestFile.test.ts
- Tests: helper/tests/build.test.ts, helper/tests/install.test.ts, src/lib/helperUpdate/latestFile.test.ts
- TDD: required
- 메모: 열쇠 쌍을 만들어 비밀 열쇠는 `gh secret set HELPER_SIGN_KEY`로만 넣고 지운다. `LATEST_HELPER`·`Directory.Build.props` 판 올리기와 `public/helper-update/latest.json`은 판 낼 때(사용자가 "판 만들어"라고 할 때) 한다. latestFile 시험은 `LATEST_HELPER ≥ AUTO_HELPER`일 때만 파일을 요구한다.

# Phase 4

## TASK-9: 도우미 새 판 받기·바꾸기·되돌리기
- REQ: REQ-10808 (AC-10808.1·.4), REQ-10810
- Files: helper/src/Precheck.Windows/Update/**, helper/src/Precheck.Helper/Serve/UpdateLoop.cs, helper/src/Precheck.Helper/Serve/ServeHost.cs, helper/src/Precheck.Helper/Program.cs, helper/tests/Precheck.Windows.Tests/Update/**, helper/tests/update-helper.dotnet.test.ts
- Tests: helper/tests/update-helper.dotnet.test.ts
- TDD: required

## TASK-10: 기록 (ADR-072 · CLAUDE.md · ARCHITECTURE)
- REQ: REQ-10812
- Files: docs/ADR.md, CLAUDE.md, docs/ARCHITECTURE.md, src/googleLinkDocs.test.ts
- Tests: 없음(글만)
- TDD: exempt — 문서만 고친다

## TASK-11: 확장만 보던 남은 자리 (대시보드 비트 읽기·청구 통로·연결 안내 글)
- REQ: REQ-10813
- Files: src/components/dashboard/live/BitDashboard.tsx, src/components/dashboard/live/BitDashboard.test.tsx, src/components/claim/claimLoad.ts, src/components/claim/claimLoad.test.ts, src/components/claim/setup/**, src/components/dashboard/briefing/ConnectSteps.tsx, src/components/dashboard/briefing/ConnectSteps.test.tsx, src/components/sunap/RemoteView.tsx, src/components/sunap/RemoteView.test.tsx
- Tests: src/components/dashboard/live/BitDashboard.test.tsx, src/components/claim/claimLoad.test.ts, src/components/dashboard/briefing/ConnectSteps.test.tsx, src/components/sunap/RemoteView.test.tsx, src/components/claim/setup/ClaimEntry.test.tsx, src/components/claim/setup/SetupAlert.test.tsx
- TDD: required

## TASK-12: 끊긴 연결의 명령은 멈추고 자리를 놓기 (bit.input만 이어 가기)
- REQ: REQ-10801, REQ-10803
- Files: helper/src/Precheck.Core/Protocol/ReplySink.cs, helper/src/Precheck.Core/Protocol/Dispatcher.cs, helper/src/Precheck.Core/Direct/**, helper/src/Precheck.Core/Input/InputCommands.cs, helper/tests/Precheck.Core.Tests/Direct/**, helper/tests/Precheck.Core.Tests/Input/HostSignal*, helper/tests/Precheck.Windows.Tests/Serve/**
- Tests: helper/tests/direct-core.dotnet.test.ts, helper/tests/direct-helper.dotnet.test.ts
- TDD: required

# Phase 5 (TASK 아님 — 이 PC 실제 확인)
- 도우미 갈래 빌드 zip 설치 → 크롬 허용 창 → 연결 화면 다섯 단계 → 비트 읽기 → 시험용 알림 파일(로컬)로 새 판 바꾸기·되돌리기 → 확장 있는 크롬 프로필에서 확장 길 그대로인지.
- 마무리 검사는 ssk-finish-check(도우미 새 판이라 전체 시험 포함), 독립 검토는 마지막에 한 번.
