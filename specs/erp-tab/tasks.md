# 작업 분할: ERP 마감 탭 (erp-tab)

> 형식: `## TASK-n: 제목` 아래 `- Phase:`, `- AC:`, `- REQ:`, `- Files:`(수정 범위, glob 됨), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests에 적힌 경로만 고친다. TASK마다 일꾼 하나(각자 git worktree). **같은 Phase의 TASK끼리는 파일이 겹치지 않는다.** 한 번에 일꾼 2 ~ 3명. 다음 Phase는 앞 Phase를 합친 뒤 시작한다.
> 중간 검토 없이 TASK마다 자기 시험만 돌리고, 마지막에 전체 검사 → 독립 검토 한 번.
> 화면 글 · 자리 · 모양은 시안(`docs/mockups/erp-tab/index.html`)과 design.md 그대로. **폰 전용 모양은 만들지 않는다**(새 화면에 `sm:` · `md:` · `max-md:` 같은 폭 접두사를 쓰지 않는다). 시험 자료는 모두 지어낸 값. 시험 이름에 AC 번호를 넣는다.
> 옮겨 쓰는 코드는 갈래에서 `git show <갈래>:<경로>`로 읽는다(합치지 않음). 옮긴 시험은 이름의 옛 AC 번호를 이 명세 번호로 바꾼다.
>
> | Phase | TASK | 하는 일 |
> |---|---|---|
> | 1 | TASK-1 | 함께 쓰는 모양: 도우미 답 · 설정 · 목록 · 쪽지 검사 |
> | 2 | TASK-2 | 도우미 명령 셋 + 웹 통로 |
> | 2 | TASK-3 | 표 `erp_settings` · 저장 함수 · 오류 글 |
> | 2 | TASK-4 | 순수 함수: 설정 · 비트 칸 · 목록 · 엑셀 · 쪽지 만들기 |
> | 2 | TASK-5 | 탭 자리와 막기 |
> | 2 | TASK-6 | ERP 화면에서 도는 채우기 프로그램(`erp-fill`) |
> | 2 | TASK-7 | 의사랑: 엑셀 읽기 Worker + 칸 · 목록 |
> | 3 | TASK-8 | 목록 화면(표 · 복사 · 비트 · 의사랑) |
> | 3 | TASK-9 | 코드 설정 화면 |
> | 3 | TASK-10 | 웹 [ERP에 채우기] 창 |
> | 3 | TASK-11 | 도우미가 ERP 창을 열고 채우기 프로그램을 넣기 |
> | 4 | TASK-12 | 묶어 잇기: 화면 · 페이지 · 글 고치기 · 문서 |
> | 5 | TASK-13 | 독립 검토 뒤 고침: 넣지 못한 칸 알리기 · 가려진 창 빠르기 · 사이트 만들기 메모리 |
> | 6 | TASK-14 | '관리자만 보는 탭' 목록에 ERP 마감 넣기(처음엔 관리자만) |
>
> - 사용자 단계: design.md 12절. 배포 · SQL · 판 내기는 사용자가 말할 때만
> - 마무리(TASK-12 뒤): ssk-finish-check — 도우미가 바뀐 큰 일이라 전체 시험을 한다 → 화면 사진(1440 · 1024, 시안 상태 전부) → 독립 검토 한 번

## TASK-1: 함께 쓰는 모양 — 도우미 답 · 설정 · 목록 · 쪽지 검사
- Phase: 1
- AC: AC-11415.2
- REQ: REQ-11415
- Files: src/types/closing.ts, src/types/erp.ts, src/lib/erp/fillJob.ts, src/lib/erp/fillJob.test.ts, src/lib/erp/fillJob.cases.test.json
- Tests: src/lib/erp/fillJob.test.ts
- TDD: required
- 메모: design.md 2-1 · 3 · 4 · 5 · 5-1의 모양을 그대로 적는다. `fillJob.ts`는 import가 없다(소스 글자로 본다). 맞는 쪽지 · 틀린 쪽지 보기 파일 `fillJob.cases.test.json`은 TASK-11의 C# 시험도 읽는다.

## TASK-2: 도우미 명령 셋 + 웹 통로
- Phase: 2
- AC: AC-11401.1, AC-11401.2, AC-11401.3, AC-11401.4, AC-11401.5, AC-11401.6, AC-11402.1, AC-11402.2, AC-11402.3, AC-11402.4
- REQ: REQ-11401, REQ-11402
- Files: helper/src/Precheck.Core/Closing/**, helper/src/Precheck.Core/Bit/Sql.cs, helper/src/Precheck.Core/Protocol/**, helper/src/Precheck.Helper/Program.cs, helper/tests/Precheck.Core.Tests/Closing/**, helper/tests/Precheck.Core.Tests/Protocol/**, helper/tests/Precheck.Core.Tests/Bit/**, helper/tests/*.test.ts, src/lib/bridge/commands.json, src/lib/bridge/protocol.ts, src/lib/bridge/closingResult.ts, src/lib/bridge/versions.ts, src/lib/bridge/*.test.ts, src/types/bridge.ts, src/lib/helperLink/connect.ts, src/lib/helperLink/connect.test.ts, src/components/claim/useBridge.ts, src/components/claim/useBridge.test.ts, extension/src/*.test.ts
- Tests: helper/tests/closing.dotnet.test.ts, helper/tests/protocol.dotnet.test.ts, helper/tests/bit-sql-index.dotnet.test.ts, src/lib/bridge/closingCall.test.ts, src/lib/bridge/protocol.test.ts, src/lib/bridge/client.test.ts, src/lib/bridge/handshake.test.ts, src/lib/helperLink/connect.test.ts, src/components/claim/useBridge.test.ts, extension/src/relay.test.ts
- TDD: required
- 메모: design.md 2절. 셈과 SQL 글자는 바꾸지 않는다(원본과 diff로 확인해 보고에 적는다). `erp.open`은 명령 표 · 통로 · 답 검사까지만(처리기는 TASK-11). `helper/Directory.Build.props` · `LATEST_HELPER` · `extension/manifest.json`은 올리지 않는다. dotnet 시험은 `PATH="$HOME/.dotnet:$PATH"`, 다른 일꾼과 동시에 돌리지 않는다.

## TASK-3: 표 `erp_settings` · 저장 함수 · 오류 글
- Phase: 2
- AC: AC-11403.1, AC-11403.2, AC-11403.3, AC-11403.4, AC-11403.5, AC-11403.6
- REQ: REQ-11403
- Files: supabase/migrations/20261212110000_erp_settings.sql, supabase/erpSettings.rls.test.ts, src/lib/storage/erpSettings.ts, src/lib/storage/erpSettings.test.ts, src/lib/errors.ts, src/lib/errors.test.ts, src/types/errors.ts
- Tests: supabase/erpSettings.rls.test.ts, src/lib/storage/erpSettings.test.ts, src/lib/errors.test.ts
- TDD: required
- 메모: 본은 `20261201100000_revisit_settings.sql` · 그 RLS 시험 · `revisitSettings.ts`. design.md 3절 표 · 8절 오류 글. 파일은 LF.

## TASK-4: 순수 함수 — 설정 · 비트 칸 · 목록 · 엑셀 · 쪽지 만들기
- Phase: 2
- AC: AC-11404.1, AC-11404.2, AC-11404.3, AC-11404.4, AC-11405.1, AC-11405.2, AC-11405.3, AC-11405.4, AC-11405.5, AC-11405.6, AC-11408.1, AC-11415.1
- REQ: REQ-11404, REQ-11405, REQ-11408, REQ-11415
- Files: src/lib/erp/settings.ts, src/lib/erp/settings.test.ts, src/lib/erp/bitCells.ts, src/lib/erp/bitCells.test.ts, src/lib/erp/bitWarnings.ts, src/lib/erp/bitWarnings.test.ts, src/lib/erp/bitList.ts, src/lib/erp/bitList.test.ts, src/lib/erp/excel.ts, src/lib/erp/excel.test.ts, src/lib/erp/text.ts, src/lib/erp/text.test.ts, src/lib/erp/job.ts, src/lib/erp/job.test.ts, src/lib/erp/erp.test.data.ts
- Tests: src/lib/erp/settings.test.ts, src/lib/erp/bitCells.test.ts, src/lib/erp/bitWarnings.test.ts, src/lib/erp/bitList.test.ts, src/lib/erp/excel.test.ts, src/lib/erp/text.test.ts, src/lib/erp/job.test.ts
- TDD: required
- 메모: design.md 3 · 5절. 본 `feat-erp-pick`의 `extension-erp/src/{cells,settings,panel}.ts` · `extension-erp-list/src/{rows,listTypes}.ts`와 그 시험. 의사랑 설정 검사(`readUisSettings` · `uisProblems`)도 여기서 한다. `text.ts`의 까닭 글 다섯은 TASK-7도 쓰므로 이름은 design.md 5절 그대로(`WHY_TEXT`).

## TASK-5: 탭 자리와 막기
- Phase: 2
- AC: AC-11409.1, AC-11409.2, AC-11409.3
- REQ: REQ-11409
- Files: src/components/shell/menu.ts, src/components/shell/TabBar.tsx, src/components/shell/viewPaths.ts, src/components/shell/erpTab.test.tsx, src/components/shell/*.test.tsx, src/components/shell/*.test.ts, src/app/(app)/tabFrame.test.tsx, src/app/(app)/layout.test.tsx
- Tests: src/components/shell/erpTab.test.tsx, src/components/shell/scheduleTab.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/hiddenTabs.test.tsx, src/components/shell/viewShell.test.tsx, src/components/shell/viewPaths.test.ts, src/components/shell/tabAccess.test.ts, src/components/shell/DeskGate.test.tsx, src/app/(app)/tabFrame.test.tsx, src/app/(app)/layout.test.tsx
- TDD: required
- 메모: design.md 7절 '탭'. 본은 일정 탭(`scheduleTab.test.tsx`, specs/schedule TASK-3).

## TASK-6: ERP 화면에서 도는 채우기 프로그램 (`erp-fill`)
- Phase: 2
- AC: AC-11417.1, AC-11417.2, AC-11417.3, AC-11417.4, AC-11417.5, AC-11417.6, AC-11417.7, AC-11417.8, AC-11417.9, AC-11418.1, AC-11419.1, AC-11419.2
- REQ: REQ-11417, REQ-11418, REQ-11419
- Files: erp-fill/**, scripts/build-erp-fill.mjs, scripts/buildErpFill.test.ts, helper/src/Precheck.Core/Erp/erp-fill.js, package.json, tsconfig.json, vitest.config.ts, eslint.config.mjs, src/guardrails.test.ts
- Tests: erp-fill/src/fill.test.ts, erp-fill/src/erpday.test.ts, erp-fill/src/range.test.ts, erp-fill/src/rangeView.test.ts, erp-fill/src/main.test.ts, scripts/buildErpFill.test.ts, src/guardrails.test.ts
- TDD: required
- 메모: design.md 5-1 · 6-3 · 6-4 · 9절. 본 `feat-erp-pick:extension-erp/src/{fill,erpday,range,rangeTypes,rangeView,josa,main}.ts` · `__tests__/erpPage.ts`와 그 시험. `src/lib/erp/fillJob.ts`는 고치지 않고 불러 쓴다. 실제 ERP 사이트에 붙지 않는다(가짜 화면만).

## TASK-7: 의사랑 — 엑셀 읽기 Worker + 칸 · 목록
- Phase: 2
- AC: AC-11406.1, AC-11406.2, AC-11406.3, AC-11406.4, AC-11406.5, AC-11406.6, AC-11406.7, AC-11407.1, AC-11407.2, AC-11407.3, AC-11407.4
- REQ: REQ-11406, REQ-11407
- Files: src/lib/parsers/uisarang/erp/**, src/workers/readErpUis.ts, src/workers/readErpUis.test.ts, src/workers/erpUis.worker.ts, src/workers/runErpUis.ts, src/workers/runErpUis.test.ts, src/lib/erp/uisDay.ts, src/lib/erp/uisDay.test.ts, src/lib/erp/uisCells.ts, src/lib/erp/uisCells.test.ts, src/lib/erp/uisList.ts, src/lib/erp/uisList.test.ts, src/lib/erp/uisText.ts, src/lib/erp/uis.test.data.ts
- Tests: src/lib/parsers/uisarang/erp/read.test.ts, src/lib/parsers/uisarang/erp/rsvDate.test.ts, src/lib/parsers/uisarang/erp/settle.test.ts, src/workers/readErpUis.test.ts, src/workers/runErpUis.test.ts, src/lib/erp/uisDay.test.ts, src/lib/erp/uisCells.test.ts, src/lib/erp/uisList.test.ts
- TDD: required
- 메모: design.md 4 · 5절. 본 `feat-erp-uisarang:helper-erp/src/Erp.Core/Uisarang/*.cs` · `specs/erp-uisarang/design.md` 5 · 6 · 7-1절 · `extension-erp/src/{uisCells,uisSheet,uisText}.ts`. 지금 의사랑 파일은 불러만 쓴다. 까닭 글은 값이 아니라 `ErpWhy`만 만들므로 TASK-4의 `text.ts`를 부르지 않는다. 확인할 것 글 · 참고 글은 `uisText.ts`에 둔다.

## TASK-8: 목록 화면 — 표 · 복사 · 비트 · 의사랑
- Phase: 3
- AC: AC-11402.2, AC-11408.1, AC-11410.1, AC-11410.2, AC-11410.3, AC-11410.4, AC-11410.5, AC-11410.6, AC-11411.1, AC-11411.2, AC-11412.1, AC-11412.2, AC-11414.4
- REQ: REQ-11402, REQ-11408, REQ-11410, REQ-11411, REQ-11412, REQ-11414
- Files: src/components/erp/list/**, src/components/erp/bit/**, src/components/erp/uis/**
- Tests: src/components/erp/list/ListView.test.tsx, src/components/erp/list/ErpTable.test.tsx, src/components/erp/bit/useBitList.test.tsx, src/components/erp/bit/BitListPanel.test.tsx, src/components/erp/bit/period.test.ts, src/components/erp/uis/UisListPanel.test.tsx
- TDD: required
- 메모: design.md 7절. [ERP에 채우기]는 `onFill`만 부른다(창은 TASK-10). 시안 `?s=bit-empty` · `bit-loading` · `bit-ready` · `bit-no-helper` · `uis-empty` · `uis-ready` · `error`와 견준다.

## TASK-9: 코드 설정 화면
- Phase: 3
- AC: AC-11413.1, AC-11413.2, AC-11413.3, AC-11413.5
- REQ: REQ-11413
- Files: src/components/erp/settings/**
- Tests: src/components/erp/settings/SettingsPanel.test.tsx, src/components/erp/settings/CodeLine.test.tsx, src/components/erp/settings/Advanced.test.tsx, src/components/erp/settings/useBitCatalog.test.tsx
- TDD: required
- 메모: design.md 3 · 7 · 10절. 저장은 `onSave(settings)`, 바뀜은 `onDirty(boolean)`로 넘긴다. 시안 `?s=settings` · `&emr=uis`와 견준다.

## TASK-10: 웹 [ERP에 채우기] 창
- Phase: 3
- AC: AC-11414.1, AC-11414.2, AC-11414.3, AC-11414.5
- REQ: REQ-11414
- Files: src/components/erp/fill/**, src/components/erp/gate.ts, src/components/erp/gate.test.ts
- Tests: src/components/erp/fill/FillDialog.test.tsx, src/components/erp/gate.test.ts
- TDD: required
- 메모: design.md 7 · 8 · 10절. 통로는 `call`과 관문 값을 받아 쓴다(여는 것은 TASK-12). 시안 `?s=fill-web&v=ok` · `&v=opened` · `&v=nohelper`와 견준다. TASK-8은 `gate.ts`를 부르지 않고 `types/erp.ts`의 `HelperGate` 값을 props로 받는다.

## TASK-11: 도우미가 ERP 창을 열고 채우기 프로그램을 넣기
- Phase: 3
- AC: AC-11415.3, AC-11416.1, AC-11416.2, AC-11416.3, AC-11416.4, AC-11416.5, AC-11416.6, AC-11416.7, AC-11416.8, AC-11418.2
- REQ: REQ-11415, REQ-11416, REQ-11418
- Files: helper/install/uninstall.ps1, helper/install/README.md, helper/src/Precheck.Core/Erp/*.cs, helper/src/Precheck.Core/Precheck.Core.csproj, helper/src/Precheck.Core/Protocol/Errors.cs, helper/src/Precheck.Windows/Erp/**, helper/src/Precheck.Helper/Program.cs, helper/src/Precheck.Helper/Serve/UpdateLoop.cs, helper/src/Precheck.Helper/Commands/ErpHelperServices.cs, helper/tests/Precheck.Core.Tests/Erp/**, helper/tests/Precheck.Core.Tests/Precheck.Core.Tests.csproj, helper/tests/Precheck.Windows.Tests/**, helper/tests/*.test.ts, scripts/erp-window-try.ps1
- Tests: helper/tests/erp-window.dotnet.test.ts, helper/tests/build.test.ts, helper/tests/install.test.ts
- TDD: required
- 메모: design.md 6-1 · 6-2 · 9절. 먼저 돌려 본 본(PowerShell)은 저장소 밖 `~/.claude/state/handoff/erp-window-probe.ps1`. 진짜 크롬 확인은 `scripts/erp-window-try.ps1`(가짜 ERP 화면 파일만, 실제 ERP 주소에 붙지 않음)로 손으로 한 번 돌려 보고 결과를 보고에 적는다. dotnet 시험은 `PATH="$HOME/.dotnet:$PATH"`, 다른 일꾼과 동시에 돌리지 않는다.

## TASK-12: 묶어 잇기 — 화면 · 페이지 · 글 고치기 · 문서
- Phase: 4
- AC: AC-11410.4, AC-11410.6, AC-11411.3, AC-11413.4, AC-11419.3, AC-11420.1, AC-11420.2, AC-11420.3, AC-11420.4
- REQ: REQ-11410, REQ-11411, REQ-11413, REQ-11419, REQ-11420
- Files: src/components/erp/ErpScreen.tsx, src/components/erp/HelperGate.tsx, src/components/erp/useErpSettings.ts, src/components/erp/*.test.ts, src/components/erp/*.test.tsx, src/app/(app)/erp/page.tsx, src/app/(app)/erp/page.test.tsx, src/app/titles.test.tsx, src/app/notFound.test.tsx, src/components/uisarang/texts.ts, src/components/uisarang/UisUpload.test.tsx, src/components/stats/uismerge/UisMergeBox.test.tsx, src/components/stats/uismerge/texts.test.ts, CLAUDE.md, docs/ARCHITECTURE.md, docs/mockups/erp-tab/notes.md
- Tests: src/components/erp/ErpScreen.test.tsx, src/components/erp/useErpSettings.test.tsx, src/components/erp/source.test.ts, src/app/(app)/erp/page.test.tsx, src/app/titles.test.tsx, src/app/notFound.test.tsx, src/components/uisarang/UisUpload.test.tsx, src/components/stats/uismerge/UisMergeBox.test.tsx, src/components/stats/uismerge/texts.test.ts
- TDD: required
- 메모: design.md 7 · 9절. `source.test.ts`는 `components/erp` · `lib/erp`에 폭 접두사 · fetch · 브라우저 저장소가 없고 서버로 가는 저장이 `erp_settings`뿐임을 소스 글자로 본다. CLAUDE.md는 예외 줄에 ERP 채우기(ADR-076) 한 줄만 더한다.

## TASK-13: 독립 검토 뒤 고침 — 넣지 못한 칸 알리기 · 가려진 창 빠르기 · 사이트 만들기 메모리
- Phase: 5
- AC: AC-11416.9, AC-11417.10, AC-11417.11, AC-11420.5
- REQ: REQ-11416, REQ-11417, REQ-11420
- Files: erp-fill/**, helper/src/Precheck.Core/Erp/erp-fill.js, helper/src/Precheck.Windows/Erp/BrowserProcess.cs, helper/tests/Precheck.Windows.Tests/Erp/BrowserFinder.test.cs, next.config.ts, tsconfig.build.json, src/vercel-config.test.ts, docs/mockups/erp-tab/notes.md
- Tests: erp-fill/src/range.test.ts, erp-fill/src/rangeView.test.ts, erp-fill/src/main.test.ts, scripts/buildErpFill.test.ts, src/vercel-config.test.ts, helper/tests/erp-window.dotnet.test.ts
- TDD: required
- 메모: design.md 6-2 · 6-4절. `erp-fill` 소스를 고치면 `npm run erp-fill:build`로 다시 묶는다. notes.md에는 복사 실패 글이 시안과 다른 것도 한 줄 적는다.

## TASK-14: '관리자만 보는 탭' 목록에 ERP 마감 넣기
- Phase: 6
- AC: AC-11409.1, AC-11409.2, AC-11409.4
- REQ: REQ-11409
- Files: src/components/shell/menu.ts, src/components/shell/TabBar.tsx, src/components/settings/TabAccessSettings.tsx, src/app/(app)/erp/page.tsx, docs/mockups/erp-tab/notes.md
- Tests: src/components/shell/erpTab.test.tsx, src/components/shell/tabAccess.test.ts, src/components/shell/scheduleTab.test.tsx, src/components/shell/hiddenTabs.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/viewPaths.test.ts, src/components/shell/TabGate.test.tsx, src/components/settings/TabAccessSettings.test.tsx, src/app/(app)/layout.test.tsx, src/app/(app)/tabFrame.test.tsx, src/app/(app)/settings/page.test.tsx
- TDD: required
- 메모: design.md '탭' 절. 동작을 바꾸는 코드는 `TAB_ACCESS_MENU` 하나이고 나머지는 머리 주석 맞추기다. SQL · 도우미 · 새 화면 글 없음. 개수가 13으로 박힌 시험은 14로 고친다. 경로 13개를 글자로 박은 시험(`hiddenTabs` · `erpTab` · `scheduleTab` · `layout`)은 저절로 실패하지 않아도 목록에 `/erp`를 넣고 '모두 숨김'의 기대값에서 ERP 마감을 뺀다. 데스크 앱 틀 + 숨김 `/erp` + 주소 `/erp`(AC-11409.2) 시험을 더한다. `erp/page.tsx`는 머리 주석만, 시안 `notes.md`는 '관리자만 보는 탭' 줄만 고친다.

## TASK-15: '읽지 않을 처방'을 코드 줄 바로 밑에 늘 보이기
- Phase: 7
- AC: AC-11404.1, AC-11404.2, AC-11413.1, AC-11413.3, AC-11413.5, AC-11413.6, AC-11413.7
- REQ: REQ-11404, REQ-11413
- Files: src/components/erp/settings/*.ts, src/components/erp/settings/*.tsx, src/lib/erp/settings.ts, docs/mockups/erp-tab/notes.md
- Tests: src/components/erp/settings/Rules.test.tsx, src/components/erp/settings/SettingsPanel.test.tsx, src/lib/erp/settings.test.ts
- TDD: required
- 메모: design.md 10절 4번. `Advanced.tsx`를 `Rules.tsx`로 바꾼다(매출 줄 · 읽지 않을 처방 줄 부품 둘). 저장 모양 · DB · 도우미(`closing.day` exclude)는 그대로다 — 셈은 이미 되고 화면에서 숨어 있던 것만 꺼낸다. 앞글자에 드는 코드 규칙만 `readBitSettings` · `toGroups`가 더 받는다.
