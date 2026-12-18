# 작업 분할: MediAi 탭 (mediai)

> TASK마다 Files/Tests에 적힌 경로만 고친다. 같은 Phase의 TASK끼리는 파일이 겹치지 않아 병렬이다. 중간 검토 없이 마지막에 전체 검사 → 독립 검토 한 번.
> 시험 자료(메뉴얼 · 질문 · 병원 이름 · 메일)는 모두 지어낸 것이다. 시험 이름에 AC 번호를 넣는다. 폰 전용 모양(`sm:` `md:` `lg:` 같은 폭 접두사)을 쓰지 않는다.
>
> | Phase | TASK | 하는 일 |
> |---|---|---|
> | 0 | TASK-0 | 모양 파일 하나(모두가 씀) |
> | 1 | TASK-1 | DB와 저장 함수 |
> | 1 | TASK-2 | 메뉴얼 파일 읽기와 꼭지 나누기 |
> | 1 | TASK-3 | 찾기 · 답 · 검사 · 엔진과 정확도 시험 |
> | 2 | TASK-4 | 탭 자리와 막기 |
> | 2 | TASK-5 | 물어보기 화면과 메뉴얼 관리 화면 |
> | 2 | TASK-6 | 보안 머리(CSP) · 켜기 파일 |
> | 2 | TASK-7 | AI 컴퓨터 창(`computer.html` 승인 글이 notes.md에 적힌 뒤에만) |

## TASK-0: 모양 파일
- Phase: 0
- AC: AC-13001.2
- REQ: REQ-13001
- Files: src/types/mediai.ts
- Tests: 없음
- TDD: exempt — 타입만 있고 도는 코드가 없다. 쓰는 쪽(TASK-1~6)의 타입 검사와 시험이 본다.

## TASK-1: DB와 저장 함수
- Phase: 1
- AC: AC-13001.1, AC-13001.2, AC-13001.3, AC-13001.4, AC-13001.5, AC-13001.6, AC-13001.7, AC-13001.8, AC-13001.9, AC-13001.10
- REQ: REQ-13001
- Files: supabase/migrations/20261213100000_mediai.sql, supabase/mediai.rls.test.ts, src/lib/storage/mediai.ts, src/lib/storage/mediai.test.ts, src/lib/errors.ts, src/lib/errors.test.ts, src/types/errors.ts, src/googleLinkDocs.test.ts, src/revisitDocs.test.ts, src/sunapShareDocs.test.ts, docs/ARCHITECTURE.md
- Tests: supabase/mediai.rls.test.ts, src/lib/storage/mediai.test.ts, src/lib/errors.test.ts, src/googleLinkDocs.test.ts, src/revisitDocs.test.ts, src/sunapShareDocs.test.ts
- TDD: required — design.md 2 · 6절. 문서 시험 셋(googleLinkDocs · revisitDocs · sunapShareDocs)은 CLAUDE.md 예외 줄 목록을 고정해 지금 이미 실패한다: 목록 끝에 ADR-079를 더한다. `errors.test.ts`는 번호 목록 전체를 고정하고 오류 글에 '병원'과 '니다.'를 막는다. `schedule.rls.test.ts`와 같은 방법(PGlite, 앞 모든 migration → 이 파일 두 번). 사람: 관리자 · 원장 둘(다른 병원) · 데스크 · 대기 · 거절 · 병원 없음 · anon. 다 쓴 뒤 `node ~/.claude/tools/ssk-sql/run-sql.mjs plan <파일>`이 '실행해도 되는 SQL'이라고 하는지 본다(run은 하지 않는다).

## TASK-2: 메뉴얼 파일 읽기와 꼭지 나누기
- Phase: 1
- AC: AC-13002.1, AC-13002.2, AC-13002.3, AC-13002.4
- REQ: REQ-13002
- Files: src/lib/mediai/read/index.ts, src/lib/mediai/read/types.ts, src/lib/mediai/read/xml.ts, src/lib/mediai/read/docx.ts, src/lib/mediai/read/hwpx.ts, src/lib/mediai/read/hwp.ts, src/lib/mediai/read/xlsx.ts, src/lib/mediai/read/pdf.ts, src/lib/mediai/read/txt.ts, src/lib/mediai/read/table.ts, src/lib/mediai/read/read.test.ts, src/lib/mediai/read/hwp.test.ts, src/lib/mediai/read/pdf.test.ts, src/lib/mediai/read/samples.test.data.ts, src/lib/mediai/read/worker.ts, src/lib/mediai/read/client.ts, src/lib/mediai/read/client.test.ts, src/lib/mediai/split.ts, src/lib/mediai/split.test.ts
- Tests: src/lib/mediai/read/read.test.ts, src/lib/mediai/read/hwp.test.ts, src/lib/mediai/read/pdf.test.ts, src/lib/mediai/read/client.test.ts, src/lib/mediai/split.test.ts
- TDD: required — design.md 4절. 시험 파일은 코드로 만든다(zip은 fflate, hwp는 CFB로 직접 짠 레코드, pdf는 짧은 글자 PDF와, 글자표가 파일 밖에 있는 `UniKS-UCS2-H` 글꼴 PDF 둘: 모두 그 글꼴인 것과 한 쪽만 그 글꼴이고 다른 쪽은 잘 읽히는 것). 저장소에 실제 문서를 넣지 않는다. 이 PC에 한글 · 워드가 있으면 그것으로 만든 지어낸 문서를 저장소 밖에서 한 번 더 읽어 본다.

## TASK-3: 찾기 · 답 · 검사 · 엔진과 정확도 시험
- Phase: 1
- AC: AC-13003.1, AC-13003.2, AC-13003.3, AC-13003.4, AC-13003.5, AC-13003.6, AC-13004.2, AC-13004.3, AC-13004.4, AC-13004.7
- REQ: REQ-13003, REQ-13004
- Files: src/lib/mediai/text.ts, src/lib/mediai/text.test.ts, src/lib/mediai/vec.ts, src/lib/mediai/vec.test.ts, src/lib/mediai/rank.ts, src/lib/mediai/rank.test.ts, src/lib/mediai/prompt.ts, src/lib/mediai/prompt.test.ts, src/lib/mediai/check.ts, src/lib/mediai/check.test.ts, src/lib/mediai/ollama.ts, src/lib/mediai/ollama.test.ts, src/lib/mediai/engine.ts, src/lib/mediai/engine.test.ts, src/lib/mediai/source.test.ts, scripts/mediai-accuracy.ts, specs/mediai/accuracy.md
- Tests: src/lib/mediai/text.test.ts, src/lib/mediai/vec.test.ts, src/lib/mediai/rank.test.ts, src/lib/mediai/prompt.test.ts, src/lib/mediai/check.test.ts, src/lib/mediai/ollama.test.ts, src/lib/mediai/engine.test.ts, src/lib/mediai/source.test.ts
- TDD: required — design.md 5절. 단위 시험은 가짜 Ollama로, 정확도는 이 PC의 진짜 Ollama로. 글자 맞추기만 믿지 말고 답 40개를 하나씩 읽어 판정하고, 틀린 것 · 걸린 시간까지 숫자 그대로 `accuracy.md`에 적는다. 질문에 맞춰 지시 글을 짜 맞추지 않게, 절반은 다듬는 데 쓰고 나머지 절반은 마지막에 한 번만 돌린다.

## TASK-4: 탭 자리와 막기
- Phase: 2
- AC: AC-13007.1, AC-13007.2, AC-13007.3, AC-13007.4
- REQ: REQ-13007
- Files: src/components/shell/menu.ts, src/components/shell/TabBar.tsx, src/components/shell/viewPaths.ts, src/components/shell/mediaiTab.test.tsx, src/components/shell/erpTab.test.tsx, src/components/shell/scheduleTab.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/hiddenTabs.test.tsx, src/components/shell/viewShell.test.tsx, src/components/shell/viewPaths.test.ts, src/components/shell/tabAccess.test.ts, src/components/shell/DeskGate.test.tsx, src/app/(app)/tabFrame.test.tsx, src/app/(app)/layout.test.tsx, src/components/settings/TabAccessSettings.test.tsx, src/app/(app)/settings/page.test.tsx
- Tests: src/components/shell/mediaiTab.test.tsx, src/components/shell/erpTab.test.tsx, src/components/shell/scheduleTab.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/hiddenTabs.test.tsx, src/components/shell/viewShell.test.tsx, src/components/shell/viewPaths.test.ts, src/components/shell/tabAccess.test.ts, src/components/shell/DeskGate.test.tsx, src/app/(app)/tabFrame.test.tsx, src/app/(app)/layout.test.tsx, src/components/settings/TabAccessSettings.test.tsx, src/app/(app)/settings/page.test.tsx
- TDD: required — design.md 8절. `erpTab.test.tsx`를 본보기로 `mediaiTab.test.tsx`를 먼저 쓴다.

## TASK-5: 물어보기 화면과 메뉴얼 관리 화면
- Phase: 2
- AC: AC-13005.1, AC-13005.2, AC-13005.3, AC-13005.4, AC-13005.5, AC-13005.6, AC-13005.7, AC-13006.1, AC-13006.2, AC-13006.3, AC-13006.4, AC-13006.5, AC-13006.6, AC-13006.7
- REQ: REQ-13005, REQ-13006
- Files: src/components/mediai/MediaiScreen.tsx, src/components/mediai/AskView.tsx, src/components/mediai/useAsk.ts, src/components/mediai/Paper.tsx, src/components/mediai/BookView.tsx, src/components/mediai/PutDialog.tsx, src/components/mediai/SmallDialogs.tsx, src/components/mediai/texts.ts, src/components/mediai/MediaiScreen.test.tsx, src/components/mediai/AskView.test.tsx, src/components/mediai/BookView.test.tsx, src/components/mediai/source.test.ts, src/app/(app)/mediai/page.tsx, src/app/(app)/mediai/page.test.tsx, src/app/titles.test.tsx, src/app/notFound.test.tsx
- Tests: src/components/mediai/MediaiScreen.test.tsx, src/components/mediai/AskView.test.tsx, src/components/mediai/BookView.test.tsx, src/components/mediai/source.test.ts, src/app/(app)/mediai/page.test.tsx, src/app/titles.test.tsx, src/app/notFound.test.tsx
- TDD: required — design.md 7절, requirements '화면 글자'. 시안을 열어 `?s=ask|none|off|book`과 견준다. 저장 함수와 시계는 가짜로 한다. `source.test.ts`는 `components/mediai/computer/`를 빼고 본다(다른 TASK의 폴더).

## TASK-6: 보안 머리(CSP)와 켜기 파일
- Phase: 2
- AC: AC-13004.5, AC-13004.6
- REQ: REQ-13004
- Files: src/lib/csp.ts, src/lib/csp.test.ts, next.config.ts, src/mediai-headers.test.ts, src/location-headers.test.ts, tools/mediai-pc/AI컴퓨터-켜기.cmd, tools/mediai-pc/start.ps1, tools/mediai-pc/README.md, src/mediai-pc.test.ts
- Tests: src/lib/csp.test.ts, src/mediai-headers.test.ts, src/location-headers.test.ts, src/mediai-pc.test.ts
- TDD: required — design.md 7 · 9절. `location-headers.test.ts`는 `next.config.ts` 머리 주소 차례를 고정한다. 켜기 파일은 시험에서 글자와 바이트(CRLF · BOM)로 보고 파워셸 5.1 문법 검사만 한다(실행하지 않음). 이 PC에서 실제로 켜는 것은 합친 뒤 총괄이 한다.

## TASK-7: AI 컴퓨터 창
- Phase: 2
- AC: AC-13004.1, AC-13004.4, AC-13004.7, AC-13004.8, AC-13004.9
- REQ: REQ-13004
- Files: src/components/mediai/computer/ComputerWindow.tsx, src/components/mediai/computer/ComputerWindow.test.tsx, src/app/(mediai)/mediai/computer/page.tsx, src/app/(mediai)/mediai/computer/page.test.tsx
- Tests: src/components/mediai/computer/ComputerWindow.test.tsx, src/app/(mediai)/mediai/computer/page.test.tsx
- TDD: required — design.md 7절. `docs/mockups/mediai/notes.md`에 `computer.html` 승인 글이 있어야 시작한다. 시안 `?s=start|on|off|login|moved`와 견준다. `ComputerWindow.test.tsx`가 `components/mediai/computer/`와 `app/(mediai)/`의 소스를 훑어 console · 브라우저 저장소를 쓰지 않는지도 본다.

## TASK-8: 질문 글 덜 남기기와 되묻는 갈래(DB)
- Phase: 3
- AC: AC-13001.6, AC-13001.7, AC-13001.11
- REQ: REQ-13001
- Files: supabase/migrations/20261213170000_mediai_less.sql, supabase/mediai.rls.test.ts, src/lib/storage/mediai.ts, src/lib/storage/mediai.test.ts, src/types/mediai.ts, docs/ADR.md, docs/ARCHITECTURE.md, CLAUDE.md
- Tests: supabase/mediai.rls.test.ts, src/lib/storage/mediai.test.ts
- TDD: required — design.md 2-1절.

## TASK-9: 표를 나눠도 표 이름 · 단위 남기기
- Phase: 3
- AC: AC-13002.5
- REQ: REQ-13002
- Files: src/lib/mediai/split.ts, src/lib/mediai/split.test.ts, src/lib/mediai/read/table.ts, src/lib/mediai/read/read.test.ts
- Tests: src/lib/mediai/split.test.ts
- TDD: required — design.md 4절.

## TASK-10: 가격은 같은 줄에서만 · 짝말 검사
- Phase: 3
- AC: AC-13003.7, AC-13003.8, AC-13003.9, AC-13003.10
- REQ: REQ-13003
- Files: src/lib/mediai/item.ts, src/lib/mediai/item.test.ts, src/lib/mediai/units.ts, src/lib/mediai/price.ts, src/lib/mediai/price.test.ts, src/lib/mediai/choose.ts, src/lib/mediai/choose.test.ts, src/lib/mediai/rank.ts, src/lib/mediai/rank.test.ts, src/lib/mediai/engine.ts, src/lib/mediai/engine.test.ts, src/lib/mediai/check.ts, src/lib/mediai/check.test.ts, src/lib/mediai/prompt.ts, src/lib/mediai/prompt.test.ts, src/lib/mediai/ollama.ts, src/lib/mediai/ollama.test.ts, src/lib/mediai/source.test.ts, specs/mediai/accuracy.md, specs/mediai/similar.md, src/lib/mediai/read/table.ts, src/lib/mediai/read/read.test.ts
- Tests: src/lib/mediai/item.test.ts, src/lib/mediai/price.test.ts, src/lib/mediai/choose.test.ts, src/lib/mediai/rank.test.ts, src/lib/mediai/engine.test.ts, src/lib/mediai/prompt.test.ts, src/lib/mediai/ollama.test.ts, src/lib/mediai/check.test.ts, src/lib/mediai/source.test.ts, src/lib/mediai/read/read.test.ts
- TDD: required — design.md 5절. 닮은 항목 시험은 코드를 짜지 않은 쪽이 문제와 잣대를 먼저 만들고 매긴다.

## TASK-11: 되묻는 글 · 찾은 곳에 메뉴얼 이름
- Phase: 3
- AC: AC-13005.5, AC-13005.8
- REQ: REQ-13005
- Files: src/components/mediai/AskView.tsx, src/components/mediai/AskView.test.tsx, src/components/mediai/useAsk.ts, src/components/mediai/texts.ts, src/components/mediai/Paper.tsx
- Tests: src/components/mediai/AskView.test.tsx
- TDD: required — design.md 7절, requirements '화면 글자'.

## TASK-12: PC 교체에 맞춘 로컬 모델 설정과 실행 검증
- Phase: 3
- AC: AC-13003.11, AC-13004.10
- REQ: REQ-13003, REQ-13004
- Files: src/lib/mediai/config.ts, src/lib/mediai/ollama.ts, src/components/mediai/computer/ComputerWindow.tsx, tools/mediai-pc/start.ps1, tools/mediai-pc/README.md, scripts/mediai-accuracy.ts, scripts/mediai-accuracy-options.ts
- Tests: src/lib/mediai/config.test.ts, src/lib/mediai/ollama.test.ts, src/components/mediai/computer/ComputerWindow.test.tsx, src/mediai-pc.test.ts, src/mediai-pc-settings.test.ts, scripts/mediai-accuracy-options.test.ts
- TDD: required — design.md 11절. 기존 가격 · 근거 · 저장소 금지 검사를 함께 통과해야 한다. 실제 새 PC 모델의 정확도 · 속도 측정은 실행 환경이 있을 때 별도 기록한다.
