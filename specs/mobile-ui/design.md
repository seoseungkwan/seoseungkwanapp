# 설계: 폰 화면 맞춤 (1차)

## 1. 원칙
- Tailwind `max-md:` 변형만 **더한다**. 768px 이상에서 보이는 클래스는 지우거나 바꾸지 않는다. `sm:`는 쓰지 않는다(docs/UI_GUIDE.md 191~197줄, 기준 768 · 1024). 예외는 4절 탭 띠 칸의 `relative` 하나(모든 너비, 보이는 모양은 같음).
- 폰 판별 자바스크립트는 쓰지 않는다(그림 첫 장과 하이드레이션이 어긋나지 않게).
- 공용 `ds`(components/ui/classes.ts)와 여러 화면이 함께 쓰는 `PageHeadline.tsx` · `MetricCard.tsx`의 기본 모양은 바꾸지 않는다. 고칠 곳에서 `max-md:`를 덧붙이거나, 그 화면만 쓰는 선택 속성으로 넣는다.
- 시험이 클래스 원문을 보는 곳을 깨지 않는다:
  - `shell/viewShell.test.tsx`(AppShell의 `max-md:` 개수) → 앱 틀(AppShell)은 건드리지 않는다.
  - `shell/tabSteady.test.tsx:73-75`(탭 띠 바깥 줄 · 안쪽 줄 원문) → 그 두 줄은 건드리지 않고 그 사이 스크롤 칸에만 넣는다.
  - `shell/shell.test.tsx:1164-1178`(MoreMenu 판에 `max-md:` 금지) → MoreMenu는 건드리지 않는다.
  - `dashboard/mockbLayout.test.tsx:294,370`은 포함 검사라 클래스를 더해도 깨지지 않는다.
  - 원문과 같은지 보는 시험(고칠 것): `BitDashboard.test.tsx:732,744`, `DashboardAnalysis.test.tsx:360,370,1120`, `PeriodLine.test.tsx:153`(`toBe(ds.button.primary)`) — PC 부분은 그대로이고 더한 `max-md:`만 기대값에 넣는다.
- 전체 문서 `overflow-x: hidden`처럼 한꺼번에 숨기는 고침은 하지 않는다(globals.css 730줄에 이미 `overflow-x: clip`). 넓히는 요소를 찾아 그 요소에서 고친다.

## 2. 대시보드 (TASK-1)
- `dashboard/summary/DailySection.tsx` `METRIC_ROW`: `max-md:grid-cols-2 max-md:gap-2.5`를 더한다. DOM 차례 그대로라 2열 3줄이 된다.
- 숫자 카드: `MetricCard.tsx`는 컨설팅 · 주소록 · 재고 · 직원도 함께 쓰므로 DailySection만 켜는 선택 속성(예: `compact`)으로 넣는다. 켜면 이름 줄은 `max-md:block max-md:truncate`(`ds.metric.label`이 `flex`라 `block`이 있어야 말줄임이 된다), 숫자는 `max-md:` 한 단계 작은 글자, 안쪽 여백은 `max-md:px-4 max-md:py-4`. 작은 그래프는 폰에서 숫자와 겹치지 않는 자리.
- `DAILY_HEAD` 안 기준일 묶음(110줄) `justify-end` → `max-md:justify-start max-md:w-full`.
- `dashboard/live/ReadStatus.tsx`: 바깥 머리 줄(239줄 className)을 `mt-4 max-md:flex-col max-md:items-stretch`로, 209줄 묶음에 `max-md:self-stretch max-md:items-start`, 210줄 `max-md:justify-start`, 223줄 단추 묶음은 이미 있는 `max-md:grid max-md:w-full`을 그대로 둔다.
- `dashboard/live/DataBoard.tsx` 61줄 두 칸 줄(폰에서 문서를 512px로 넓힘) · `DashboardSkeleton.tsx` · 필요하면 `summary/FlowSection.tsx`: 폰 한 열 · 숫자 뼈대 2열.

## 3. 통계 (TASK-2)
- 머리 줄은 `PeriodHead.tsx`(Fragment라 머리 줄 요소가 없음)가 아니라 `PageHeadline.tsx:25`이고, 오른쪽 칸(`:43 flex-col items-end`)은 내용 폭만큼만 넓다. `PageHeadline.tsx`는 35개 화면이 함께 쓰므로 바꾸지 않는다.
  - `stats/StatsScreen.tsx` 1062줄 근처 `PageHeadline`에 `className="max-md:flex-col max-md:items-stretch"`를 준다(PageHeadline이 className을 받는지 확인하고, 받지 않으면 받는 자리가 있는지 보고 tasks.md에 적는다).
  - `stats/board/PeriodHead.tsx`: 기간 글 묶음 `max-md:self-stretch max-md:items-start max-md:text-left`, 단추 `max-md:self-stretch max-md:w-full`.
- `stats/board/SummaryRow.tsx` `COLS`(274줄 4칸 격자가 폰에서 문서를 428px로 넓힘): 2칸 이상이면 `max-md:grid-cols-2`, 1칸은 한 열 그대로.
- `stats/board/GroupBlock.tsx`: 묶음 격자 `max-md:grid-cols-1`.

## 4. 환자 · 넓어지는 원인 (TASK-3)
- `patients/PlanSegment.tsx`: 묶음(`ds.seg.track`)에 `max-md:max-w-full max-md:overflow-x-auto`(얇은 스크롤바 규칙은 기존 탭 띠와 같게).
- `patients/RecallKakao.tsx` 87줄 `grid-cols-[minmax(0,1fr)_300px_300px]` → `max-md:grid-cols-1`.
- 문서 686px 원인(명세 검토가 운영 체험판 412 × 915 isMobile로 확인): 탭 뱃지(`NoticeSumBadge.tsx:24` · `NoticeBadge.tsx:61` · `AnnounceBadge.tsx:32` · `TabBar.tsx:106`) 안의 화면 읽기용 글 `sr-only`(`position:absolute`)가, 자리 기준이 없는 탭 띠 스크롤 칸(`TabBar.tsx:386`, `min-w-0 flex-1 overflow-x-auto`)을 건너 nav(`:383 relative`)를 기준으로 잡혀 띠 밖으로 샌다. 뱃지가 뜬 4~6초 뒤 모든 탭이 686이 된다. `fixed inset-0 z-[60]`(`app/layout.tsx:40`)과 LoadBar는 넓어진 화면을 따라 늘어난 결과일 뿐이다.
  - 고침: `TabBar.tsx:386` 스크롤 칸에 `relative` 하나(모든 너비 — 768 이상 태블릿도 탭이 넘치면 같은 일이 생김: 800px의 89% = 712 < 탭 줄 728). 밑줄(`:440`)은 띠 밖에 있고 `revealInStrip`은 `getBoundingClientRect`로 재므로(`:173-218`) 보이는 모양 · 움직임은 같다.
  - 바깥 줄(`:385`) · 안쪽 줄(`:389`)은 tabSteady 시험이 원문을 보므로 건드리지 않는다.

## 5. 확인
- 각 TASK: 고친 파일의 시험(클래스에 `max-md:` 값이 있고 PC 클래스가 그대로인지) + 관련 기존 시험.
- 다 합친 뒤(AC-18705.3): 운영 체험판과 같은 흉내(412 × 915 isMobile, 쿠키 `ssk_demo=1`)를 로컬 빌드에 걸어 모든 탭을 열고 6초 기다린 뒤 `innerWidth`가 412인지 잰다. 412 · 1440 너비 사진(대시보드 · 통계 · 환자)도 찍는다. 1440은 고치기 전과 같아야 한다.

## 6. 검토 뒤 고침 (TASK-5, 2026-12-23 독립 검토 · 코덱스 검토)
- 대시보드 읽기 단추(AC-18702.1): `ReadStatus.tsx` 단추 묶음은 폰에서 `grid`가 되는데 `justify-end`가 남아 칸이 내용 폭으로 오른쪽에 붙었다 → `max-md:justify-stretch`. 오른쪽 칸 `max-w-150`은 폰에서 `max-md:max-w-none`.
- 통계 의사랑 [자료 불러오기](AC-18703.1): PeriodHead 밖에서 받은 단추라 PeriodHead 클래스가 닿지 않는다 → `StatsScreen.tsx` PageHeadline className에 `max-md:[&>:last-child]:items-stretch`(오른쪽 세로 칸의 아이들을 꽉 찬 폭으로). PageHeadline · PullButton은 바꾸지 않는다.
- 통계 [보고] 안쪽(AC-18703.5): `report/ReportTab.tsx` 격자에 `max-md:grid-cols-1`, 체크 목록 aside에 `max-md:static max-md:max-h-none`(한 열에서 붙어 따라오면 미리 보기를 가린다).
- 환자 고르기 묶음(AC-18704.1): 묶음을 담은 격자의 저절로 정해지는 칸은 안 줄어드는 단추 폭만큼 늘어난다 → `PlanCountTool.tsx` 고르기 격자와 `FollowupTool.tsx` FILTER_BAR · FIELD(폰에서 grid)에 `max-md:grid-cols-[minmax(0,1fr)]`.
- 카톡 패널(AC-18704.4): `KakaoPanel.tsx` · `KakaoSendPanel.tsx`의 `grid-cols-[minmax(0,1fr)_300px]`에 `max-md:grid-cols-1`, 문구 목록 `w-100`에 `max-md:w-[min(25rem,calc(100vw-3rem))]`.
- `SummaryRow.tsx`의 하는 일 없는 `max-md:grid-cols-2`(2칸 줄)는 뺀다.

## 7. 운영 판을 합친 뒤 (TASK-6)
- 다른 창(dash-money)이 숫자 카드 아래에 매출 · 처방 묶음 줄(`live/MoneySection.tsx`)을 더했고 `METRIC_ROW`를 함께 쓴다. 합치면서 METRIC_ROW의 폰 2열은 그 줄에도 걸린다.
- '처방 묶음 없음' 빈 칸의 `col-span-5`(매출 있음) · `col-span-6`(없음)은 폰 2열에서 숨은 칸을 만들어 문서를 넓힌다 → 각각 `max-md:col-span-1` · `max-md:col-span-2`.
- 그 줄의 MetricCard(매출 · 묶음 숫자)에 `compact`를 넘겨 위 줄과 같은 폰 모양으로 한다.

## 8. 재 보니 넓던 탭 (TASK-7)
- 2026-12-23 운영 체험판(06d8c908)을 412 × 915 isMobile로 재니 21개 탭은 412, 재고 1,004 · 수입지출 819 · 청구 422였다.
- 재고 · 수입지출: 탭 뱃지와 같은 원인. 옆으로 밀리는 칸 안의 `sr-only`(absolute) 글이 칸 밖 조상을 기준으로 놓여 문서를 넓힌다 → 그 칸에 `relative`(이미 `relative ${ds.table.wrap}`로 쓰는 곳 — 수입지출 장부 · 재고 입고 — 과 같은 꼴).
  - 재고 `ItemsTool.tsx` 물품 표 감싸개, 수입지출 `HomeView.tsx` SCROLL · `StartView.tsx` · `parts/Kpis.tsx`.
  - 공용 `ds.table.wrap`(86곳)은 이번에 바꾸지 않는다. 다음 차례(청구 · 업무일지 · 예약)에서 재 보고 정한다.
- 청구: `DateStep.tsx` CLOSE_BAR가 줄을 안 바꿔 '오늘도 들어 있어요' 글 + 단추(줄 안 바꿈)가 10px 넘친다 → `max-md:flex-wrap`.
