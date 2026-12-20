# 작업 분할: 시안 B 그대로 — 배치 · 움직임 · 장식

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 시험 자료는 모두 지어낸 값이다.
>
> **할 순서**: Phase 1 → Phase 2 → Phase 3. 같은 Phase의 TASK는 **병렬**이다(수정 파일이 겹치지 않고 앞 Phase의 결과만 쓴다).
>
> | Phase | TASK | 하는 일 | 맡음 |
> |---|---|---|---|
> | 1 바탕 | TASK-1 | 토큰 · 움직임 40 · 장식 선택자 · ds 모양 · 공용 조각(Toast · PointerGlow · MetricCard · PageHeadline) · ADR-094 | 클로드 |
> | 2 화면 | TASK-2 | 앱 틀(머리 띠 · 탭 줄 · 로고 · 창 · 화면 바뀜 · 첫 진입) | 클로드 |
> | | TASK-3 | 로그인 + 들어가는 장면 | 코덱스 |
> | | TASK-4 | 대시보드 배치 | 클로드 |
> | | TASK-5 | 통계 · 그래프 | 클로드 |
> | | TASK-6 | 예약 · 내 일정 · 구글 캘린더 | 클로드 |
> | | TASK-7 | 청구 | 클로드 |
> | | TASK-8 | 다른 탭 묶음 1 | 클로드 |
> | | TASK-9 | 다른 탭 묶음 2 | 코덱스 |
> | 3 마무리 | TASK-10 | 기능 그대로 훑기(단추 목록 견주기) · 앱 전체 시험 · 남은 고침 | 클로드(메인) |
>
> - **운영 SQL은 없다.** 서버 · DB · 도우미 · 확장은 바뀌지 않는다
> - 기댐: Phase 2의 모든 TASK는 TASK-1의 토큰 · `data-*` 표시 · ds 이름 · 공용 조각을 쓴다. Phase 2 TASK는 `globals.css` · `classes.ts` · `src/components/ui/**`를 열지 않는다(TASK-2의 `paperRoots.ts` 하나만 예외). 모양이 모자라면 그 폴더 안에서 ds 이름과 토큰 class로 짓는다
> - 겹침: 같은 Phase 안에서 Files가 겹치지 않는다. `src/components/settings/ClinicProfileCard.tsx`(+시험)는 TASK-2만 고치고 TASK-9는 열지 않는다
> - 시험 기록 도구(tdd-run)는 vitest 거르개로 돌아 `**` 글롭을 펼치지 않는다. 그래서 Tests 끝에 폴더 이름을 함께 적는다(그 폴더 시험이 실제로 돈다)
> - 검사(메인 세션): Phase 1 끝에 그 TASK 시험 · guardrails · lint · tsc. Phase 2 합친 뒤와 TASK-10 끝에 **전체 시험**(큰 고침)
> - 시안: `docs/mockups/ui-glow/b/index.html` `?p=1`. 값은 `specs/ui-mockb/notes/gap.md`. 실제 환자 파일 · `.claude/uploads`를 열지 않는다

## Phase 1 — 바탕

## TASK-1: 토큰 · 움직임 · 장식 · ds 모양 · 공용 조각
- Step: Phase 1
- 맡음: 클로드
- REQ: REQ-17201
- AC: AC-17201.1, AC-17201.2, AC-17201.3, AC-17201.4, AC-17201.5, AC-17201.6, AC-17201.7, AC-17201.8, AC-17201.9
- Files: src/app/globals.css, src/components/ui/**, src/app/globals.test.ts, src/app/motionCss.test.ts, src/app/adrUiGlow.test.ts, src/app/uiGlowSweep.test.ts, src/app/theme.test.ts, src/app/contrast.test.ts, src/app/mockbBase.test.ts, src/b2b-merge.test.ts, src/components/**/*.test.ts, src/components/**/*.test.tsx, src/app/**/*.test.ts, src/app/**/*.test.tsx, docs/ADR.md, docs/UI_GUIDE.md
- Tests: src/app/mockbBase.test.ts, src/app/globals.test.ts, src/app/motionCss.test.ts, src/app/adrUiGlow.test.ts, src/app/uiGlowSweep.test.ts, src/components/ui/**/*.test.ts, src/components/ui/**/*.test.tsx, src/components/ui
- TDD: required
- 할 일: `design.md` §1 · §2 · §3 · §4(로고 판 빼고). 새 시험 `mockbBase.test.ts`에 §1 토큰 표 · §2 키프레임 40 · 장식 선택자 목록 · 인라인 CSS 변수 이름을 표로 박고 RED를 본 뒤 쓴다. 키프레임 수 시험은 52. `uiGlowSweep.test.ts` 인라인 색 검사는 §2의 CSS 변수 이름(값은 숫자 · 길이 · 시간)을 받아들인다. ds 값을 바꿔 깨지는 옛 시험은 글만 고친다(뜻 그대로). ADR-094를 적고 ui-glow ADR-093 '시안과 다른 곳' 줄에 "ADR-094로 바뀜"을 단다

## Phase 2 — 화면 (TASK 여덟 병렬, 한 번에 일꾼 셋 + 코덱스 하나)

## TASK-2: 앱 틀 — 머리 띠 · 탭 줄 · 로고 · 창 · 화면 바뀜
- Step: Phase 2 · 병렬
- 맡음: 클로드
- REQ: REQ-17202
- AC: AC-17202.1, AC-17202.2, AC-17202.3, AC-17202.4, AC-17202.5, AC-17202.6, AC-17202.7, AC-17202.8, AC-17202.9
- Files: src/components/shell/**, src/components/common/**, src/app/(app)/layout.tsx, src/app/(app)/loading.tsx, src/app/(demo)/**/layout.tsx, src/components/settings/ClinicProfileCard.tsx, src/components/settings/ClinicProfileCard.test.tsx, src/components/ui/paperRoots.ts, src/app/paperFence.test.tsx, src/lib/forms/logoTone.ts, src/lib/forms/logoTone.test.ts
- Tests: src/components/shell/**/*.test.tsx, src/components/shell/**/*.test.ts, src/lib/forms/logoTone.test.ts, src/app/paperFence.test.tsx, src/components/settings/ClinicProfileCard.test.tsx, src/components/shell
- TDD: required
- 할 일: `design.md` §4 로고 판 · `notes/gap.md` 1-2 · 1-3 · 1-4 · §2의 16 · 17 · 24~28 · 34. `PointerGlow`를 앱 틀에 한 번 둔다. 첫 진입은 `nmedi-enter`를 읽고 지운 뒤 `data-enter`를 한 번 단다. 탭 줄이 1440에서 한 줄에 들어가는지 시험 틀로 재고, 안 들어가면 좌우 여백만 줄인다

## TASK-3: 로그인 + 들어가는 장면
- Step: Phase 2 · 병렬
- 맡음: 코덱스
- REQ: REQ-17203
- AC: AC-17203.1, AC-17203.2, AC-17203.3, AC-17203.4, AC-17203.5
- Files: src/components/auth/**, src/app/login/**
- Tests: src/components/auth/**/*.test.tsx, src/components/auth/**/*.test.ts, src/components/auth
- TDD: required
- 할 일: `design.md` §5 로그인 · `notes/gap.md` 3-1. 시안 `login()` · `enter()` 함수를 읽고 같은 차례 · 시간으로. 먼지 72개 자리는 정해진 수열(무작위 없음 — 서버와 브라우저 그림이 같게). 구글 로그인 흐름 · 체험 이동 주소 · 오류 글은 바꾸지 않는다

## TASK-4: 대시보드 배치
- Step: Phase 2 · 병렬
- 맡음: 클로드
- REQ: REQ-17204
- AC: AC-17204.1, AC-17204.2, AC-17204.3, AC-17204.4, AC-17204.5
- Files: src/components/dashboard/**
- Tests: src/components/dashboard/**/*.test.tsx, src/components/dashboard/**/*.test.ts, src/components/dashboard
- TDD: required
- 할 일: `design.md` §5 대시보드 · `notes/gap.md` 3-2. 차트 부품(`components/charts`)은 부르기만 한다. 알림 띠는 공용 `Toast`

## TASK-5: 통계 · 그래프
- Step: Phase 2 · 병렬
- 맡음: 클로드
- REQ: REQ-17205
- AC: AC-17205.1, AC-17205.2, AC-17205.3, AC-17205.4, AC-17205.5
- Files: src/components/stats/**, src/components/charts/**
- Tests: src/components/stats/**/*.test.tsx, src/components/stats/**/*.test.ts, src/components/charts/**/*.test.tsx, src/components/charts/**/*.test.ts, src/components/stats, src/components/charts
- TDD: required
- 할 일: `design.md` §5 통계 · `notes/gap.md` 3-3 · 1-10. 받은 HTML 파일(`stats/board/export`)은 앱 CSS를 그대로 담으므로 새 모양이 저절로 따라간다 — 받은 파일 시험이 깨지지 않는지 본다

## TASK-6: 예약 · 내 일정 · 구글 캘린더
- Step: Phase 2 · 병렬
- 맡음: 클로드
- REQ: REQ-17206
- AC: AC-17206.1, AC-17206.2, AC-17206.3, AC-17206.4, AC-17206.5
- Files: src/components/calendar/**, src/components/schedule/**, src/components/gcalSettings/**, src/components/gcal/**
- Tests: src/components/calendar/**/*.test.tsx, src/components/calendar/**/*.test.ts, src/components/schedule/**/*.test.tsx, src/components/gcalSettings/**/*.test.tsx, src/components/gcal/**/*.test.tsx, src/components/calendar, src/components/schedule, src/components/gcalSettings, src/components/gcal
- TDD: required
- 할 일: `design.md` §5 예약 · `notes/gap.md` 3-4. `calendar/rows/**`는 환자 줄 울타리 — class · `data-*` · CSS 변수만

## TASK-7: 청구
- Step: Phase 2 · 병렬
- 맡음: 클로드
- REQ: REQ-17207
- AC: AC-17207.1, AC-17207.2, AC-17207.3, AC-17207.4, AC-17207.5
- Files: src/components/claim/**
- Tests: src/components/claim/**/*.test.tsx, src/components/claim/**/*.test.ts, src/components/claim
- TDD: required
- 할 일: `design.md` §5 청구 · `notes/gap.md` 3-5. `claim/rows/**`는 환자 줄 울타리. 완료로 바뀐 줄의 움직임은 표시를 다는 것만(CSS가 돌림)

## TASK-8: 다른 탭 묶음 1
- Step: Phase 2 · 병렬
- 맡음: 클로드
- REQ: REQ-17208
- AC: AC-17208.1, AC-17208.2
- Files: src/components/patients/**, src/components/kakao/**, src/components/sunap/**, src/components/cashbook/**, src/components/erp/**, src/components/worklog/**, src/components/mediai/**, src/components/announce/**, src/components/notices/**, src/components/revisit/**, src/components/gsheet/**, src/components/uisarang/**, src/components/revenue/**, src/app/mockbTabs1.test.ts
- Tests: src/components/patients/**/*.test.tsx, src/components/kakao/**/*.test.tsx, src/components/sunap/**/*.test.tsx, src/components/cashbook/**/*.test.tsx, src/components/erp/**/*.test.tsx, src/components/worklog/**/*.test.tsx, src/components/mediai/**/*.test.tsx, src/components/announce/**/*.test.tsx, src/components/notices/**/*.test.tsx, src/components/revisit/**/*.test.tsx, src/components/gsheet/**/*.test.tsx, src/components/uisarang/**/*.test.tsx, src/components/revenue/**/*.test.tsx, src/app/mockbTabs1.test.ts, src/components/patients, src/components/kakao, src/components/sunap, src/components/cashbook, src/components/erp, src/components/worklog, src/components/mediai, src/components/announce, src/components/notices, src/components/revisit, src/components/gsheet, src/components/uisarang, src/components/revenue
- TDD: required
- 할 일: `design.md` §6 · `notes/gap.md` §4 표. 새 시험 `src/app/mockbTabs1.test.ts`가 이 폴더들 소스에 화면마다 만든 알림 띠 상자가 없음(AC-17208.2)을 본다. 업무일지 · 수납일지 양식 · 카톡 말풍선 등 밝은 울타리는 그대로

## TASK-9: 다른 탭 묶음 2
- Step: Phase 2 · 병렬
- 맡음: 코덱스
- REQ: REQ-17209
- AC: AC-17209.1, AC-17209.2
- Files: src/components/inventory/**, src/components/contacts/**, src/components/forms/**, src/components/library/**, src/components/staff/**, src/components/settings/**, src/components/ai-report/**, src/components/consulting/**, src/components/location/**, src/components/admin/**, src/components/clinic/**, src/components/install/**, src/components/autoUpload/**, src/components/preview/**, src/app/mockbTabs2.test.ts
- Tests: src/components/inventory/**/*.test.tsx, src/components/contacts/**/*.test.tsx, src/components/library/**/*.test.tsx, src/components/staff/**/*.test.tsx, src/components/ai-report/**/*.test.tsx, src/components/consulting/**/*.test.tsx, src/components/admin/**/*.test.tsx, src/app/mockbTabs2.test.ts, src/components/inventory, src/components/contacts, src/components/library, src/components/staff, src/components/ai-report, src/components/consulting, src/components/admin
- TDD: required
- 할 일: `design.md` §6. `settings/ClinicProfileCard.tsx`는 열지 않는다(TASK-2). 서식 포스터 · 급여 명세 · 입지 보고서 · 컨설팅 보고서 등 밝은 울타리는 그대로

## Phase 3 — 마무리

## TASK-10: 기능 그대로 훑기 · 앱 전체 시험 · 남은 고침
- Step: Phase 3
- 맡음: 클로드(메인)
- REQ: REQ-17210
- AC: AC-17210.1, AC-17210.2
- Files: src/app/mockbControls.test.ts, docs/mockups/ui-mockb/**, src/components/**, src/app/**, src/lib/forms/logoTone.ts
- Tests: src/app/mockbControls.test.ts, src/app/uiGlowSweep.test.ts, src/app/paperFence.test.tsx, src/guardrails.test.ts
- TDD: required
- 할 일: 바꾸기 전 커밋(89267b5e)과 뒤 커밋으로 체험판 1440 사진 훑기를 돌려 단추 · 링크 글 목록을 `docs/mockups/ui-mockb/controls-before.json` · `controls-after.json`(지어낸 체험 자료의 글만 — 사람 이름 · 차트번호 모양 글은 빼고)으로 남기고, `mockbControls.test.ts`가 뒤가 앞을 모두 품는지(§7 표 말고) 본다. 빠진 것이 있으면 그 자리를 넣어 고친다
