# 작업 분할: 빛결 나이트 — 앱 전체 어두운 새 모양

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 시험 자료는 모두 지어낸 값이다.
>
> **할 순서**: Phase 1 → Phase 2 → Phase 3 → Phase 4. 같은 Phase의 TASK는 **병렬**이다(수정 파일이 겹치지 않고 앞 Phase의 결과만 쓴다). TASK마다 일꾼 하나이고, `맡음`이 클로드 일꾼인지 코덱스인지 적는다.
>
> | Phase | TASK | 하는 일 | 맡음 |
> |---|---|---|---|
> | 1 밑바탕 | TASK-1 | 토큰 · 밝은 울타리 CSS · 인쇄 · 장식 선택자 · 움직임 · ds(+ 갈음 모양) · 규칙 시험 · ADR-093 · UI_GUIDE · CLAUDE.md 한 줄 | 클로드 |
> | | TASK-2 | 밝은 울타리 표시(`data-paper`) 달기 + 목록 | 코덱스 |
> | 2 틀 · 조각 | TASK-3 | 앱 틀(위쪽 띠 · 탭 밑줄 · 더보기 · 불러오기 줄 · 병원 로고) | 클로드 |
> | | TASK-4 | 공통 조각(머리말 · Q 띠 · 세는 숫자) | 코덱스 |
> | | TASK-5 | 통계 · 차트 어두운 고침 + 보드 받은 파일 밝게 | 클로드 |
> | | TASK-6 | 예약 · 일정 · 휴가 색(옅은 칸 + 색 테두리) · 그 폴더 인라인 색 | 코덱스 |
> | | TASK-7 | 랜딩 깨지는 곳 | 클로드 |
> | 3 화면 | TASK-8 | 대시보드 머리말 · Q 띠 · 등장 | 클로드 |
> | | TASK-9 | 통계 머리말 | 코덱스 |
> | | TASK-10 | 예약 · 내 일정 · 구글 캘린더 머리말 | 클로드 |
> | | TASK-11 | 청구 머리말 | 코덱스 |
> | | TASK-12 | 로그인 화면 | 코덱스 |
> | | TASK-13 | 다른 탭 묶음 1 머리말 · 뒤집힘 고침 | 클로드 |
> | | TASK-14 | 다른 탭 묶음 2 머리말 · 뒤집힘 고침 | 코덱스 |
> | 4 마무리 | TASK-15 | 앱 전체 뒤집힘 · 인라인 색 시험 · 1440 사진 훑기(체험판 + 시험 틀) · 남은 고침 | 클로드 |
>
> - **운영 SQL은 없다.** 서버 · DB · 도우미 · 확장은 바뀌지 않는다. 환자 자료 구역과 환자 줄 화면 폴더(`eslint.config.mjs` 울타리 목록 그대로 — 겹친 `**/rows/**` 포함)는 class와 `data-*` 표시만 바꾸고 import · 네트워크 · 저장소 · console은 더하지 않는다
> - 기댐: Phase 2 · 3의 모든 TASK는 TASK-1(토큰 · 장식 선택자 · `ds.tone` · `darkRules.ts`)을 쓴다. Phase 3 뒤집힘 시험은 TASK-2의 `PAPER_ROOTS` · `PAPER_PARTS`를 쓴다. TASK-8~14의 머리말은 TASK-4(`PageHeadline` · `Accent` · `QBand` · `CountUp`)를 쓴다. TASK-10은 TASK-6의 새 `CAL_TONES` 위에서 머리말만 바꾼다
> - Phase 차례 지킴: 어떤 시험도 뒤 Phase의 고침에 기대지 않는다. Phase 2 · 3의 뒤집힘 · 인라인 색 시험은 그 TASK의 폴더만 보고, 앱 전체 시험(AC-17118.2 전체 · AC-17118.3)은 TASK-15에만 있다
> - 파일이 겹치는 곳: 같은 Phase 안에서는 없다. TASK-1의 `src/components/**/*.test.ts(x)`는 이 명세 전 class 글을 박은 옛 시험(`ds` 값 · 토큰 값)만 고치고, TASK-2는 시험 파일을 고치지 않고 새 시험을 `src/app/`에 둔다. Phase가 다르면 같은 파일을 다시 고칠 수 있다(예: `CalendarToolbar.tsx`는 TASK-6 색 점 → TASK-10 머리말, `SunapScreen.tsx`는 TASK-2 울타리 → TASK-13 뒤집힘)
> - 조정 대화와 다른 곳: 로그인 화면은 TASK-4의 `QBand`를 쓰므로 Phase 2가 아니라 Phase 3(TASK-12)이다. 앱 아무 파일이나 고칠 수 있는 마지막 훑기는 Phase 4에 혼자 둔다
> - 검사(TASK가 아님, 메인 세션): Phase 끝마다 그 Phase의 시험 파일과 `npx vitest run src/guardrails.test.ts` · `npm run lint` · `NODE_OPTIONS=--max-old-space-size=8000 npx tsc --noEmit`. 앱 전체를 건드리는 큰 고침이라 Phase 2 끝과 Phase 4 끝에 **전체 시험**을 돌린다. `src/app/theme.test.ts` AC-202.3은 이 명세 전부터 이 PC에서 알고 있는 실패(`patients/NextDays.tsx` 인라인 섞은 색)이고 TASK-13이 고친다(Phase 2 끝 전체 시험에서는 알고 있는 실패로 둔다)
> - Phase 4 끝: 체험판(`/demo`)으로 열리는 모든 탭 · 로그인 · 랜딩, 시험 틀로 관리자 · 입지 분석 · 컨설팅을 1440 폭으로 찍어 보고, 움직임 줄이기 켬 · 끔 둘 다 본다. 폰 사진은 찍지 않는다
> - 승인 시안: `docs/mockups/ui-glow/b/index.html` `?p=1`. 시안과 다른 곳은 `design.md` '개요'의 '시안과 다른 곳'을 따른다. 실제 환자 파일 · `.claude/uploads`를 열지 않는다

## Phase 1 — 밑바탕 (TASK 둘 병렬)

## TASK-1: 토큰 · 밝은 울타리 CSS · 장식 · 움직임 · ds · 규칙 문서
- Step: Phase 1 · 병렬
- 맡음: 클로드
- REQ: REQ-17101, REQ-17102, REQ-17103, REQ-17104, REQ-17105, REQ-17106, REQ-17118, REQ-17119
- AC: AC-17101.1, AC-17101.2, AC-17101.3, AC-17101.4, AC-17102.1, AC-17102.2, AC-17102.3, AC-17103.1, AC-17103.2, AC-17103.3, AC-17103.4, AC-17103.5, AC-17103.6, AC-17104.1, AC-17104.2, AC-17104.3, AC-17104.4, AC-17105.1, AC-17105.2, AC-17105.3, AC-17105.4, AC-17105.5, AC-17106.1, AC-17106.2, AC-17106.3, AC-17106.4, AC-17106.5, AC-17106.6, AC-17118.1, AC-17119.1
- Files: src/app/globals.css, src/components/ui/classes.ts, src/components/ui/darkRules.ts, src/components/ui/darkRules.test.ts, src/components/calendar/DetailPanel.tsx, src/app/theme.test.ts, src/app/globals.test.ts, src/app/contrast.test.ts, src/app/motionCss.test.ts, src/app/adrUiGlow.test.ts, src/app/boardPrint.test.ts, src/b2b-merge.test.ts, src/components/ui/classes.test.ts, src/components/charts/rules.test.ts, src/components/landing/rules.test.ts, src/components/**/*.test.ts, src/components/**/*.test.tsx, docs/ADR.md, docs/UI_GUIDE.md, CLAUDE.md
- Tests: src/app/theme.test.ts, src/app/globals.test.ts, src/app/contrast.test.ts, src/app/motionCss.test.ts, src/app/adrUiGlow.test.ts, src/b2b-merge.test.ts, src/components/ui/darkRules.test.ts, src/components/ui/classes.test.ts, src/components/charts/rules.test.ts
- TDD: required
- 할 일: `design.md` §1 · §3 · §4 · §5 · §6. 토큰 표를 시험 안 표로 박고 RED를 본 뒤 `:root` · `[data-paper]` · 인쇄 · `[data-cal-root]` 블록을 쓴다. 옛 값 핀은 밝은 값 칸 견주기로 옮기고(지우지 않음) 옛 AC 이름 옆에 `AC-171xx`를 붙인다. `ds.button.dangerSolid` · `ds.tone` 여섯을 더하고, `calendar/DetailPanel.tsx`의 `DELETE_NOW` 한 줄만 `ds.button.dangerSolid`로 바꾼다(AC-17106.6 시험이 앱의 `ds.….replace` 앞 글을 지금 ds 값과 견줌). `classTextsOf(source, file, skipFiles = [])`는 `paperRoots.ts`(TASK-2)를 import하지 않고, 시험은 지어낸 건너뛸 목록을 넘긴다(Phase 1 두 TASK가 서로 기대지 않음). `BRIGHT_FILLS`에 진한 구글 색 · `bg-action`을 넣지 않고 대비 시험이 목록을 import해 색마다 셈한다. `charts/rules.test.ts`는 `path` · `polyline`의 `data-draw` 표시만 더 허용한다(움직임 class · 타이머 금지 그대로). `src/components/**` 옛 시험은 `ds` · 토큰 값을 글자로 박은 줄만 새 값으로 바꾼다(보이는 글 · 동작 단언은 그대로, AC-17119.1). ADR-093을 `docs/ADR.md` 끝에, UI_GUIDE는 원칙 1 · '하지 마라'(제목 반쪽 색칠 · 숫자 순환 포함) · 토큰 · 대비 · 앱 틀 · 움직임 절에 ADR-093 줄을 더한다(옛 줄은 "ADR-093이 이긴다"로 남김). 프로젝트 `CLAUDE.md`는 기술 스택의 스타일링 줄 하나만 AC-17103.6 글로 바꾸고, 그 줄을 박은 `src/b2b-merge.test.ts`(precheck AC-034.5)를 새 글로 맞춘다

## TASK-2: 밝은 울타리 표시 달기
- Step: Phase 1 · 병렬
- 맡음: 코덱스
- REQ: REQ-17102
- AC: AC-17102.4, AC-17102.5, AC-17102.7
- Files: src/components/ui/paperRoots.ts, src/app/paperFence.test.tsx, src/components/claim/audit/ReportDialog.tsx, src/components/forms/Poster.tsx, src/components/forms/GuidePoster.tsx, src/components/forms/PreviewPanel.tsx, src/components/forms/FormsScreen.tsx, src/components/forms/GuideWorkspace.tsx, src/components/inventory/CountSheet.tsx, src/components/location/report/OnePageReport.tsx, src/components/location/map/KakaoMap.tsx, src/components/notices/week/WeekScreen.tsx, src/components/staff/pay/PaySlip.tsx, src/components/staff/pay/SlipPart.tsx, src/components/stats/report/InjWeekPaper.tsx, src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/MonthlyReport.tsx, src/components/stats/sections/ReportSection.tsx, src/components/stats/board/report/Preview.tsx, src/components/consulting/report/ReportPaper.tsx, src/components/consulting/work/BriefView.tsx, src/components/consulting/meeting/Slide.tsx, src/components/consulting/meeting/slides.tsx, src/components/worklog/WorklogScreen.tsx, src/components/sunap/SunapScreen.tsx, src/components/sunap/RemoteView.tsx, src/components/erp/list/ErpTable.tsx, src/components/kakao/TalkBubble.tsx
- Tests: src/app/paperFence.test.tsx
- TDD: required
- 할 일: `design.md` §2. 표에 적은 뿌리에 `data-paper=""`를 단다. 업무일지 · 수납일지 · 다른 PC 수납일지는 새 감싸개(`flex flex-col gap-3 rounded-card p-4`, `contents` 금지)로 묶음 통째를 감싸고, 날짜 줄 · 안내 줄 · 잠금 줄 · 실패 알림은 밖에 둔다. 환자 줄 폴더(`sunap/rows/**`)는 고치지 않는다. 시험은 TypeScript AST로(시험 파일 `*.test.*`은 보지 않음 — TASK-1의 지어낸 소스가 걸리지 않게) (1) `PAPER_ROOTS`의 파일마다 그 뿌리 JSX에 `data-paper`가 있음, (2) `data-paper` JSX가 있는 앱 파일은 모두 목록에 있음, (3) `<`가 든 마크업 글 안의 `data-paper`는 `stats/board/export/html.ts` 하나(이름 적은 예외, 속성 이름만 든 `darkRules.ts`의 글은 대상 아님), (4) `PAPER_PARTS` 여섯(`design.md` §2, `WorklogSheet` · `DoctorTable`은 울타리 밖에서도 쓰여 넣지 않음)의 파일을 부르는 파일이 모두 `PAPER_ROOTS` · `PAPER_PARTS`에 있음을 본다. 그리기 시험은 업무일지 양식 묶음(시재 칸 포함) · 수납일지 그날 장부 묶음 · 다른 PC 합계 · 지출 · ERP 마감일지 표 · 월간 보고서 종이 · 발표 장 · 카톡 말풍선을 지어낸 값으로 그려 안쪽 표 · 칸이 뿌리 아래에 있음을 본다. 글 · 동작은 바꾸지 않는다

## Phase 2 — 틀 · 조각 (TASK 다섯 병렬)

## TASK-3: 앱 틀 — 위쪽 띠 · 탭 밑줄 · 더보기 · 불러오기 줄 · 병원 로고
- Step: Phase 2 · 병렬
- 맡음: 클로드
- REQ: REQ-17107, REQ-17119
- AC: AC-17107.1, AC-17107.2, AC-17107.3, AC-17107.4, AC-17107.5, AC-17107.6, AC-17119.2
- Files: src/components/shell/AppShell.tsx, src/components/shell/TabBar.tsx, src/components/shell/MoreMenu.tsx, src/components/shell/LoadBar.tsx, src/components/shell/HospitalBrand.tsx, src/components/ui/paperRoots.ts, src/components/shell/HospitalBrand.test.tsx, src/components/shell/glowShell.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/viewShell.test.tsx, src/components/shell/tabSteady.test.tsx, src/components/shell/tabTidy.test.tsx, src/app/(app)/tabFrame.test.tsx
- Tests: src/components/shell/glowShell.test.tsx, src/components/shell/HospitalBrand.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/viewShell.test.tsx, src/components/shell/tabSteady.test.tsx, src/components/shell/tabTidy.test.tsx, src/components/shell/noTabLost.test.tsx, src/components/shell/erpTab.test.tsx, src/components/shell/mediaiTab.test.tsx, src/app/(app)/tabFrame.test.tsx, src/app/paperFence.test.tsx
- TDD: required
- 할 일: `design.md` §3 위쪽 띠 · §7. 흐림은 globals.css의 `::before`라 `AppShell`(서버 부품)은 class와 `data-app-header`만 바뀌고, 불러오기 줄은 지금처럼 `TabBar` 안에서 `fixed top-0`으로 그린다(portal · context 없음). 탭 밑줄 span은 nav의 맨 끝 자식이라 탭 링크끼리의 `nextElementSibling` 시험(`erpTab` · `mediaiTab`)이 그대로 통과한다. 밑줄 자리 재기는 가짜 `offsetLeft` · `offsetWidth`로, `/admin`처럼 자리가 없으면 숨음을 시험한다. 병원 로고는 `data-paper` 밝은 판 안(짙은 로고 · 가로로 긴 로고 · 로고 없음 셋을 시험)이고, 그 판을 `PAPER_ROOTS`에 한 줄 더해 울타리 시험(`paperFence.test`)이 그대로 통과한다. `main` class 핀(`tabFrame.test` · `viewShell.test`의 ui-90 AC-404.1)은 `bg-canvas`로 고친다. 탭 차례 · 묶음 · 1280 폭 시험(tab-tidy · tab-steady · noTabLost)은 class 글 줄만 고치고 뜻은 그대로 통과한다

## TASK-4: 공통 조각 — 머리말 · Q 띠 · 세는 숫자
- Step: Phase 2 · 병렬
- 맡음: 코덱스
- REQ: REQ-17108
- AC: AC-17108.1, AC-17108.2, AC-17108.3, AC-17108.4, AC-17108.5
- Files: src/components/ui/PageHeadline.tsx, src/components/ui/QBand.tsx, src/components/ui/CountUp.tsx, src/components/ui/PageHeadline.test.tsx, src/components/ui/QBand.test.tsx, src/components/ui/CountUp.test.tsx
- Tests: src/components/ui/PageHeadline.test.tsx, src/components/ui/QBand.test.tsx, src/components/ui/CountUp.test.tsx
- TDD: required
- 할 일: `design.md` §8. 세는 숫자는 가짜 `requestAnimationFrame` · 가짜 시계 · `matchMedia` 바꿔 끼우기로 시험한다(줄이기 켬 = 처음부터 마지막 값, 끔 = 700ms 안에 마지막 값, 기본 글은 `formatCount` 쉼표). 새 부품도 앱 화면 규칙(AC-204.6 · AC-313.2)과 뒤집힘 규칙(AC-17118.1)을 지킨다

## TASK-5: 통계 · 차트 어두운 고침
- Step: Phase 2 · 병렬
- 맡음: 클로드
- REQ: REQ-17109, REQ-17102
- AC: AC-17109.1, AC-17109.2, AC-17109.3, AC-17102.6
- Files: src/components/charts/RateLineChart.tsx, src/components/charts/Sparkline.tsx, src/components/charts/*.tsx, src/components/charts/drawLine.test.tsx, src/components/stats/sections/DoctorBars.tsx, src/components/stats/sections/DoctorBars.test.tsx, src/components/stats/board/viz/Charts.tsx, src/components/stats/board/viz/*.test.tsx, src/components/stats/board/export/html.ts, src/components/stats/board/export/html.test.ts
- Tests: src/components/charts/drawLine.test.tsx, src/components/charts/rules.test.ts, src/components/stats/sections/DoctorBars.test.tsx, src/components/stats/sections/TreatmentDetail.test.tsx, src/components/stats/board/export/html.test.ts
- TDD: required
- 할 일: 실선 주 선(`path` 또는 지금 `polyline` 그대로)에만 `pathLength="1"` · `data-draw`(움직임은 globals.css). 덜 끝난 구간 점선(`strokeDasharray` · `data-partial`)과 범례 점선에는 달지 않음을 시험한다. `polyline` 좌표 단언(`TreatmentDetail.test`)은 그대로 통과한다. `HEAT_TONE` · `CAT_FILL` 짝을 '대비 짝' 표 · 밝은 채움 목록과 견주는 시험(밝은 바탕 위만 `text-surface`). 차트 · 보드 viz 폴더 뒤집힘 규칙 0건(말풍선은 `ds.tone.toast`). `buildHtml`이 `<html data-paper>`를 쓴다(받은 파일 밝게)

## TASK-6: 예약 · 일정 · 휴가 색과 그 폴더 인라인 색
- Step: Phase 2 · 병렬
- 맡음: 코덱스
- REQ: REQ-17110
- AC: AC-17110.1, AC-17110.2, AC-17110.3, AC-17110.4, AC-17110.5
- Files: src/components/calendar/**, src/components/schedule/**, src/components/gcalSettings/**, src/lib/schedule/text.ts, src/lib/schedule/text.test.ts, src/components/staff/leave/**, src/components/staff/labels.ts, src/components/settings/ClinicProfileCard.tsx, src/components/forms/ColorChips.tsx
- Tests: src/components/calendar/colors.test.ts, src/components/calendar/calTint.test.tsx, src/lib/schedule/text.test.ts, src/components/gcalSettings/colors/ColorPalette.test.tsx, src/components/staff/leave/LeaveEditor.test.tsx, src/components/forms/ColorChips.test.tsx
- TDD: required
- 할 일: `design.md` §9 '인라인 색'. `CAL_TONES`에 `edge` · `dot`을 더하고 글자 있는 칸은 옅은 바탕 + 왼쪽 3px 색 테두리, 글자 없는 색 점은 `dot`. `colorVars`에 `borderLeftColor`. 휴가 칩(`LeaveEditor` · `GcalOffResult`)은 옅은 바탕 + `-on` 글자 + 색 테두리, `LeaveCalendar`의 진한 구글 색 글자는 `text-ink` + 색 점. 병원 기본 색 뿌리 넷에 `data-cal-root`(기본이 아닌 병원 색으로 `--cal-default-soft` 셈을 시험). 인라인 색 시험은 이 TASK의 폴더만 보고, 소스 글자는 `var`만 · 구글 · 병원 · 사용자 색 값은 지나감(`ColorChips.test`의 사용자 RGB 그대로 통과) · 진한 바탕 + `-on` 짝 없음을 본다. 휴가 글자 · 바탕 짝은 토큰 값만 바뀌므로 class는 그대로 두고 시험으로 확인한다. `DetailPanel`의 [지우기]는 TASK-1이 이미 `ds.button.dangerSolid`로 바꿨다. 예약 칸 폴더(`calendar/rows`) · 구글 설정 줄 폴더(`gcalSettings/**/rows`) 울타리 그대로

## TASK-7: 랜딩 깨지는 곳
- Step: Phase 2 · 병렬
- 맡음: 클로드
- REQ: REQ-17111
- AC: AC-17111.1, AC-17111.2
- Files: src/components/landing/*.module.css, src/components/landing/rules.test.ts, src/components/landing/top.test.tsx, src/components/landing/middle.test.tsx, src/components/landing/bottom.test.tsx
- Tests: src/components/landing/rules.test.ts, src/components/landing/top.test.tsx, src/components/landing/middle.test.tsx, src/components/landing/bottom.test.tsx
- TDD: required
- 할 일: 기본 단추를 `--action` 셋으로, `var(--ink)` 바탕 + `var(--surface)` 글자 짝(base.module.css 단추)을 `var(--raised)` 바탕 + `var(--ink)` 글자 + `var(--line-strong)` 선으로. 그 밖은 토큰 값만 바뀐 그대로 둔다. 랜딩 TSX는 고치지 않는다(클라이언트 코드 없음 그대로)

## Phase 3 — 화면 (TASK 일곱 병렬)

## TASK-8: 대시보드 머리말 · Q 띠 · 등장
- Step: Phase 3 · 병렬
- 맡음: 클로드
- REQ: REQ-17112, REQ-17118
- AC: AC-17112.1, AC-17112.2, AC-17112.3, AC-17112.4, AC-17112.5, AC-17118.2, AC-17118.4
- Files: src/components/dashboard/**, src/app/(app)/dashboard/page.test.tsx
- Tests: src/components/dashboard/uiGlow.test.tsx, src/components/dashboard/notices/RuleAlert.test.tsx, src/components/dashboard/live/BitDashboard.test.tsx, src/components/dashboard/summary/LiveDashboard.test.tsx, src/app/(app)/dashboard/page.test.tsx
- TDD: required
- 할 일: `design.md` §9 대시보드 · §10 새 글. 머리말 숫자는 그날 첫 숫자 칸과 같은 값을 쓴다(새 셈 없음). `dashboard/page.test`의 tab-frame AC-307.6 · dashboard-ux AC-2705.1 단언은 "h1은 숫자 머리말 하나 · eyebrow '대시보드' · 원장님 보고 문장 글은 h1이 아님"으로 고친다(design '바뀌는 옛 기준'). 대시보드 폴더 뒤집힘 규칙 0건(`bg-ink` 자리는 `ds.tone`)

## TASK-9: 통계 머리말
- Step: Phase 3 · 병렬
- 맡음: 코덱스
- REQ: REQ-17113, REQ-17118
- AC: AC-17113.1, AC-17113.2, AC-17113.3, AC-17113.4, AC-17118.2, AC-17118.4
- Files: src/components/stats/**, e2e/stats-board.spec.ts
- Tests: src/components/stats/uiGlow.test.tsx, src/components/stats/headline.test.ts, src/components/stats/view.test.ts, src/components/stats/StatsScreen.test.tsx
- TDD: required
- 할 일: `design.md` §9 통계. `stats/view.ts`에 순수 함수 `periodVisits(input)`를 더하고(기간 칸 전부의 `patients` 합, partial 포함, 칸 없으면 `null`) 시험은 날이 둘 이상인 기간에서 평균 칸 값과 다르고 날 칸 합과 같음을 본다. `StatsScreen`의 `h1 "통계"`를 `PageHeadline` hero로, `null`이면 옛 "통계"(eyebrow 없음). `e2e/stats-board.spec.ts`의 "통계" 제목 찾기(stats-board AC-10025.1)는 "h1이 '통계' 또는 '내원은 총 N건이에요.'"로 고친다(e2e는 메인 세션이 돌림). 통계 폴더 뒤집힘 규칙 0건(울타리 파일 빼고). 카드 차례 · 기간 줄 · 불러오기 줄 시험은 뜻 그대로

## TASK-10: 예약 · 내 일정 · 구글 캘린더 머리말
- Step: Phase 3 · 병렬
- 맡음: 클로드
- REQ: REQ-17114, REQ-17118
- AC: AC-17114.1, AC-17114.2, AC-17114.3, AC-17118.2, AC-17118.4
- Files: src/components/calendar/**, src/components/schedule/**, src/components/gcalSettings/**, src/components/gcal/**
- Tests: src/components/calendar/uiGlow.test.tsx, src/components/calendar/CalendarToolbar.test.tsx, src/components/schedule/ScheduleToolbar.test.tsx, src/components/gcalSettings/GcalSettingsScreen.test.tsx
- TDD: required
- 할 일: `CalendarToolbar`의 `[head, rest]` 그대로 머리말(`rest`가 `Accent`), [이전] · [다음] · [오늘] · 보기 고르기 · 도구는 aside. `ScheduleToolbar` · `GcalFrame`은 page. 네 폴더 뒤집힘 규칙 0건(알림 칸 · 켜짐 단추는 `ds.tone`)

## TASK-11: 청구 머리말
- Step: Phase 3 · 병렬
- 맡음: 코덱스
- REQ: REQ-17115, REQ-17118
- AC: AC-17115.1, AC-17115.2, AC-17115.3, AC-17115.4, AC-17115.5, AC-17115.6, AC-17118.2, AC-17118.4
- Files: src/components/claim/**, src/app/(app)/claim/page.test.tsx
- Tests: src/components/claim/uiGlow.test.tsx, src/components/claim/memo/headline.test.ts, src/components/claim/memo/MemoPanel.test.tsx, src/components/claim/ClaimScreen.test.tsx, src/app/(app)/claim/page.test.tsx
- TDD: required
- 할 일: `design.md` §9 청구 · §10 새 글. 흐름 단계마다 머리말 글. 메모 확인은 순수 함수 `memoHeadline(view)`(`claim/memo/headline.ts`, N = 메모가 필요한 줄(`hasMemo && !isBlankMemo(text)`) 가운데 완료 안 된 줄 수, "모두 확인"은 메모가 필요한 줄이 1개 이상이고 다섯 조건이 다 맞을 때만, 그 밖 "메모 확인")이고 시험은 경우마다 하나(준비 중 · N건 · 메모 없는 진료는 N에 안 듦 · 모두 확인 · 메모 없는 진료만 남음(`hasMemo` 거짓 · 빈 글) → 모두 확인 · problem · 메모가 필요한 줄 0 · 남은 묶음 `mark` · `manual` · `diff` · `unread` · `held`). 셈은 `MemoPanel` 안에서 하고 `onHeadline`으로는 결과(`kind` + 숫자)만 올린다 — 메모 보기는 올리지 않는다(AC-17115.6, `MemoPanel.test`가 알림 값의 열쇠를 봄). [비트에 입력 (N명)] 단추 숫자는 그대로다. 머리말은 `ClaimEntry`가 그리고 단계는 `ClaimScreen`의 새 `onHeadline` 알림으로 받는다(`design.md` §9). 실사 대비 · SAM점검 · 설정 · 열 수 없음 화면은 page이고 글 그대로. `claim/page.test`는 결정 중 · 연결 확인 중 · 건수만 보기의 h1 "청구" 단언을 그대로 두고, 열 수 없음 h1의 class 핀만 `PageHeadline` page로, 청구 화면이 열린 뒤의 h1 단언만 단계 이름으로 고친다. 청구 폴더 뒤집힘 규칙 0건(실사 보고서 종이 빼고, 가림막은 `ds.tone.scrim`). 환자 줄 폴더(`claim/rows`)는 class만 바꾸고 울타리 그대로

## TASK-12: 로그인 화면
- Step: Phase 3 · 병렬
- 맡음: 코덱스
- REQ: REQ-17116, REQ-17118
- AC: AC-17116.1, AC-17116.2, AC-17116.3, AC-17116.4, AC-17116.5, AC-17116.6, AC-17116.7, AC-17118.2, AC-17118.4
- Files: src/app/login/**, src/components/auth/**
- Tests: src/components/auth/uiGlow.test.tsx, src/components/auth/LoginCard.test.tsx, src/components/auth/AuthFrame.test.tsx, src/components/auth/LoginAside.test.tsx, src/app/login/page.test.tsx
- TDD: required
- 할 일: `design.md` §9 로그인 · §10 새 글. 개인정보 띠는 질문만 새 글이고 본문은 옛 두 줄 글자 그대로(시험이 두 줄을 글자 그대로 찾음, 저장에 관한 새 말 없음). 나가기는 가짜 시계로 시험한다(체험: 쿠키 바로 → 400ms 뒤 이동 · 줄이기면 바로 · 두 번 눌러도 한 번, 구글: 기다림 없이 시작 · 실패면 `data-leaving` 빠짐, `pageshow`(`persisted`)가 오면 `data-leaving` 빠짐 · 타이머 지움 · 체험 단추 다시 누를 수 있음). 숫자 슬라이드쇼(ln-*) 규칙 시험은 그대로 통과(슬라이드쇼 팁은 `ds.tone.toast`). 로그인 콜백 주소 · 열린 리디렉트 막기는 바꾸지 않는다. auth 폴더 뒤집힘 규칙 0건

## TASK-13: 다른 탭 묶음 1 — 머리말 · 뒤집힘 고침
- Step: Phase 3 · 병렬
- 맡음: 클로드
- REQ: REQ-17117, REQ-17118
- AC: AC-17117.1, AC-17117.2, AC-17118.2, AC-17118.4
- Files: src/components/patients/**, src/components/inventory/**, src/components/contacts/**, src/components/forms/**, src/components/library/**, src/components/notices/**, src/components/announce/**, src/components/sunap/**, src/components/worklog/**, src/components/gsheet/**, src/components/revisit/**, src/components/kakao/**, src/components/uisarang/**, src/components/autoUpload/**
- Tests: src/components/patients/uiGlow.test.tsx, src/app/theme.test.ts
- TDD: required
- 할 일: `design.md` §9 '머리말 바꾸는 화면' 묶음 1. 머리 글은 그대로, eyebrow는 탭 이름(같으면 없음). h1이 없는 업무일지 · 수납일지 · 시트 수납일지 · 카톡알림 · 리비짓은 머리말을 만들지 않는다. 열네 폴더 뒤집힘 규칙 0건(`data-paper` 아래 · `PAPER_PARTS` 빼고, 가림막 · 알림 칸 · 켜짐 · 글자 표지 · 표시 선은 `ds.tone`). `patients/NextDays.tsx` 인라인 섞은 색을 단계 class로 옮겨 옛 AC-202.3도 통과시킨다(`theme.test.ts`는 돌리기만, 고치지 않음). 환자 줄 폴더(`patients/rows` · `sunap/rows`)는 class만 바꾸고 울타리 그대로

## TASK-14: 다른 탭 묶음 2 — 머리말 · 뒤집힘 고침
- Step: Phase 3 · 병렬
- 맡음: 코덱스
- REQ: REQ-17117, REQ-17118
- AC: AC-17117.1, AC-17117.2, AC-17118.2, AC-17118.4
- Files: src/components/settings/**, src/components/admin/**, src/components/ai-report/**, src/components/mediai/**, src/components/location/**, src/components/consulting/**, src/components/cashbook/**, src/components/erp/**, src/components/staff/**, src/components/demo/**, src/components/common/**, src/components/revenue/**, src/components/install/**, src/components/clinic/**, src/components/preview/**, src/app/(app)/staff/layout.tsx, src/app/(app)/staff/layout.test.tsx, src/app/(app)/admin/page.test.tsx, src/app/(app)/admin/compare/page.test.tsx
- Tests: src/components/settings/uiGlow.test.tsx, src/app/(app)/staff/layout.test.tsx, src/app/(app)/admin/page.test.tsx, src/app/(app)/admin/compare/page.test.tsx, src/components/admin/AdminApplications.test.tsx, src/components/admin/compare/ComparePage.test.tsx, src/components/admin/compare/stats/Picks.test.tsx
- TDD: required
- 할 일: `design.md` §9 '머리말 바꾸는 화면' 묶음 2. 머리 글은 그대로, eyebrow는 탭 이름(같으면 없음). 관리자 화면 셋(`AdminApplications` · `ComparePage` · `compare/stats/Picks`)은 h1 위 아이콘 + "관리자" 줄을 eyebrow로 옮기고(아이콘 · 글 그대로) 탭 이름 eyebrow는 더하지 않는다 — `admin/page.test` · `admin/compare/page.test` · 세 부품 시험은 글 · 아이콘 단언을 그대로 두고 class 핀만 고친다. 직원 탭 `app/(app)/staff/layout.tsx`의 `h1 "직원"`도 `PageHeadline`(page)로 바꾸고 `layout.test`는 글 그대로 · class 핀만 고친다. 열다섯 폴더 뒤집힘 규칙 0건(`data-paper` 아래 · `PAPER_PARTS` 빼고, `bg-ink` 자리는 `ds.tone`). 카카오 지도 칸 안 · 급여 명세서 · 컨설팅 종이 · 발표 장은 울타리 안이라 그대로

## Phase 4 — 마무리 (혼자)

## TASK-15: 앱 전체 뒤집힘 · 인라인 색 시험 · 1440 사진 훑기
- Step: Phase 4
- 맡음: 클로드
- REQ: REQ-17118, REQ-17119
- AC: AC-17118.2, AC-17118.3, AC-17118.4, AC-17119.1, AC-17119.2, AC-17119.3
- Files: src/app/uiGlowSweep.test.ts, src/test/shots/*.tsx, e2e/uiGlowShots.spec.ts, src/components/**, src/app/**
- Tests: src/app/uiGlowSweep.test.ts, src/guardrails.test.ts
- TDD: required
- 할 일: 앱 전체(울타리 밖, `classTextsOf`에 `PAPER_PARTS`를 `skipFiles`로 넘김) 뒤집힘 규칙 0건 · 인라인 색 규칙(소스 글자 `var`만, 구글 · 병원 · 사용자 색 지나감) 시험을 먼저 쓴다. 체험판으로 열리는 모든 탭 · 로그인 · 랜딩을 1440 폭으로 찍고(움직임 줄이기 켬 · 끔), 체험판이 막는 관리자 · 입지 분석 · 컨설팅은 `design.md` '결정과 트레이드오프'의 시험 틀(`src/test/shots/*.tsx` 지어낸 자료 + `e2e/uiGlowShots.spec.ts` `page.setContent`)로 찍는다 — 앱 길에 시험 쪽 · 로그인 우회를 더하지 않고 CSP · 체험판 막는 목록을 바꾸지 않는다. 남은 것(색 위 글자 · 떠 있는 작은 칸 · 밝은 덩이 · 안 보이는 선)을 고친다. 고침마다 그 폴더 시험이 뜻 그대로 통과해야 한다. 마지막에 `npm run lint` · `src/guardrails.test.ts`(환자 자료 구역 울타리) · 전체 시험을 돌린다(AC-17119.1 · AC-17119.3)
