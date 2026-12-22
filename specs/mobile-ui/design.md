# 설계: 폰 화면 맞춤 (1차)

## 1. 원칙
- Tailwind `max-md:` 변형만 **더한다**. 768px 이상에서 보이는 클래스는 지우거나 바꾸지 않는다. `sm:`는 쓰지 않는다(docs/UI_GUIDE.md 191~197줄, 기준 768 · 1024).
- 폰 판별 자바스크립트는 쓰지 않는다(그림 첫 장과 하이드레이션이 어긋나지 않게).
- 공용 `ds`(components/ui/classes.ts)는 이번에 바꾸지 않는다. 여러 화면이 함께 바뀌어 시험 · 화면이 한꺼번에 흔들린다. 고칠 곳에서 `max-md:`를 덧붙인다.
- 시험이 클래스 원문을 세는 곳(코덱스가 짚음)을 깨지 않는다:
  - `shell/viewShell.test.tsx`(AppShell의 `max-md:` 개수) → 앱 틀(AppShell)은 건드리지 않는다.
  - `dashboard/mockbLayout.test.tsx`(숫자 격자 원문) → 6칸 격자 원문은 그대로 두고 `max-md:` 클래스를 뒤에 더한다. 원문 비교가 '같음'이면 그 시험의 기대값에 더한 클래스를 넣는다(PC 부분은 같음).
  - `shell/tabSteady.test.tsx`(넓은 화면 뿌리 원문) → 건드리지 않는다.
- 전체 문서 `overflow-x: hidden`처럼 한꺼번에 숨기는 고침은 하지 않는다(globals.css 730줄에 이미 `overflow-x: clip`). 넓히는 요소를 찾아 그 요소에서 고친다.

## 2. 대시보드 (TASK-1)
- `dashboard/summary/DailySection.tsx` `METRIC_ROW`: `max-md:grid-cols-2 max-md:gap-2.5`를 더한다. DOM 차례 그대로라 2열 3줄이 된다.
- 숫자 카드: 이름 줄은 `max-md:whitespace-nowrap max-md:truncate`(또는 같은 효과), 숫자는 `max-md:text-heading`급으로 한 단계 작게, 안쪽 여백은 `max-md:px-4 max-md:py-4`. 작은 그래프(MetricCard)는 폰에서 숫자 아래 자기 자리.
- `DAILY_HEAD` 안 기준일 묶음 `justify-end` → `max-md:justify-start max-md:w-full`.
- `dashboard/live/ReadStatus.tsx` 209 · 210 · 223줄 묶음: `max-md:items-stretch`/`max-md:items-start`, `max-md:justify-start`, 단추 `max-md:w-full`(이미 있는 것은 그대로).
- `dashboard/live/DataBoard.tsx`(아래 묶음 격자) · `DashboardSkeleton.tsx` · 필요하면 `summary/FlowSection.tsx`: 폰 한 열 · 숫자 뼈대 2열.

## 3. 통계 (TASK-2)
- `stats/board/PeriodHead.tsx`: 기간 글 묶음 `items-end text-right` → `max-md:items-start max-md:text-left`, 머리 줄은 `max-md:flex-col max-md:items-stretch`, 단추 `max-md:w-full`.
- `stats/board/SummaryRow.tsx` `COLS`: 칸 수와 상관없이 `max-md:grid-cols-2`.
- `stats/board/GroupBlock.tsx`: 묶음 격자 `max-md:grid-cols-1`.

## 4. 환자 · 넓어지는 원인 (TASK-3)
- `patients/PlanSegment.tsx`: 묶음(`ds.seg.track`)에 `max-md:max-w-full max-md:overflow-x-auto`(얇은 스크롤바 규칙은 기존 탭 띠와 같게).
- `patients/RecallKakao.tsx` 87줄 `grid-cols-[minmax(0,1fr)_300px_300px]` → `max-md:grid-cols-1`.
- 문서 686px 원인: 모바일 흉내(Playwright `isMobile: true`, 412 × 915)에서 그 일곱 화면의 `innerWidth`가 686이었다. 하네스(ssk-screen-check)나 로컬 빌드로 같은 흉내를 걸어 원인 요소를 찾고 여기에 적는다. 운영에서 본 후보: 탭 띠 안쪽(`flex w-max min-w-full`, 728px — 띠 스크롤 칸 안이라 원인이 아닐 수 있음), 화면 전체 고정 칸(`fixed inset-0 z-[60]`), 불러오기 줄(LoadBar `fixed inset-x-0`). 고친 뒤 같은 흉내에서 일곱 화면 모두 412인지 재고, 결과를 tasks.md TASK-3 아래에 적는다.

## 5. 확인
- 각 TASK: 고친 파일의 시험(클래스에 `max-md:` 값이 있고 PC 클래스가 그대로인지) + 관련 기존 시험.
- 다 합친 뒤: 하네스나 로컬 빌드에서 412 · 768 · 1440 너비 사진(대시보드 · 통계 · 환자). 768 · 1440은 고치기 전과 같아야 한다.
