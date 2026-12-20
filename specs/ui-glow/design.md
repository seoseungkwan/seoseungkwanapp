# 설계: 빛결 나이트 — 앱 전체 어두운 새 모양

## 개요
- 색은 `globals.css` 토큰 값만 바꿔서 바꾼다. 앱 화면 9천 곳 남짓의 토큰 class(`text-ink` · `bg-surface` …)는 이름을 그대로 두고 값만 어두운 값이 된다. 그래서 고칠 곳은 (1) 토큰 · 규칙 · 문서, (2) 어두운 데서 뜻이 뒤집히는 몇 class(`bg-ink` · 채운 바탕 위 `text-surface`), (3) 새 모양(머리말 · Q 띠 · 탭 밑줄 · 불러오기 줄 · 로그인), (4) 밝은 울타리 표시(`data-paper`)다
- 기존 양식 · 종이 · 인쇄 · 바깥 화면을 본뜬 칸은 `data-paper` 울타리가 밝은 토큰 값을 다시 적어 지금 모양 그대로 보인다. 인쇄 때는 `:root`가 밝은 값으로 돌아간다
- 장식(그라데이션 · 흐림 · 빛)과 새 움직임은 class로 달지 않는다. 화면은 `data-*` 표시만 달고, 모양은 `globals.css`의 정한 선택자 몇 개에만 있다. 그래서 규칙 시험은 "class에는 장식 없음"을 그대로 지키고, globals.css에서 정한 선택자 목록만 핀으로 박는다
- 새 움직임은 모두 `@media (prefers-reduced-motion: no-preference)` 안에만 있다. 움직임 줄이기면 시작하지 않는다(지금 전역 끄기 규칙도 그대로)
- 시안과 다른 곳: 시안의 예시 숫자 · 예시 카드 · 시안에만 있는 움직임(타자 · 추적광 · 예약 낙하 · 완료 빛 · 카드 확대 · 강조 낱말 반짝임 `glint:after`)은 만들지 않는다. 강조 낱말은 글자색(`text-accent`)뿐이다(`?p=1`에서 시안도 그라데이션 글자를 끈다). 입력란 바탕은 시안 `#1C1C21`이 아니라 `--surface`(조정 결정), 단추 바탕만 `--raised`(`#1C1C21`)

## 구성 요소 / 인터페이스

### 1. 토큰(`src/app/globals.css`, TASK-1)
- layer 밖 블록 셋: `:root`(어두운 값) · `[data-paper]`(밝은 값) · `@media print { :root }`(밝은 값). 셋째 · 둘째는 이름 · 값이 같고 '토큰 표'의 밝은 값 칸과 같다
- `:root`에 `color-scheme: dark`, `[data-paper]` · 인쇄 `:root`에 `color-scheme: light`
- `body` 바탕 `var(--canvas)`. 인쇄 때 `body` 바탕 `var(--surface)`
- `@layer base`에 `[data-paper] { color: var(--ink); background-color: var(--surface) }` 한 줄(layer 안이라 그 요소의 Tailwind class가 이긴다. 오늘 종이는 모두 흰 `main` 위에 있으므로 투명한 종이도 지금처럼 흰 바탕을 받는다)
- `@theme inline`에 더하는 이름(값은 모두 `var(토큰)`): `--color-raised` · `--color-accent-rim` · `--color-action` · `--color-action-hover` · `--color-on-action` · `--color-positive-edge` · `--color-negative-edge` · `--color-warning-edge` · `--color-q-bg` · `--color-q-edge` · `--color-q-ink` · `--color-q-mark` · `--color-q-link` · `--color-cal-<색>-soft` 열둘 · `--shadow-glow: var(--elev-glow)`. 옛 별칭 `--radius-card`는 `var(--r-card)`를 가리키게 바꾼다
- Tailwind 이름을 만들지 않는 토큰: `--canvas-veil` · `--glow` · `--tail` · `--q-bg-2`(장식 선택자 안에서만 쓴다)

#### 토큰 표
- 밝은 값 칸에 값이 있는 이름이 `[data-paper]` · 인쇄 블록의 이름 모음이다. '같음'은 두 블록에 적지 않는다(값이 같다)
- 밝은 값은 이 명세 전 `:root` 값 그대로다. 새 토큰의 밝은 값은 종이 안에서 쓰일 때 지금 모양이 나오는 값이다

| 토큰 | 어두운 값(`:root`) | 밝은 값(`[data-paper]` · 인쇄) |
|---|---|---|
| `--canvas` | `#0A0B0E` | `#F7F8FA` |
| `--surface` | `#141417` | `#FFFFFF` |
| `--raised`(새) | `#1C1C21` | `#FFFFFF` |
| `--canvas-veil`(새) | `color-mix(in srgb, var(--canvas) 92%, transparent)` | `color-mix(in srgb, var(--canvas) 92%, transparent)` |
| `--line` | `#2C2C34` | `#E5E7EB` |
| `--line-strong` | `#3C3C46` | `#D1D5DB` |
| `--faint` | `#6E6E7A`(꾸밈 전용, 글자 금지 그대로) | `#9CA3AF` |
| `--muted` | `#ACACB9` | `#6B7280` |
| `--ink-2` | `#D3D3DB` | `#374151` |
| `--ink` | `#F8F8FB` | `#111827` |
| `--accent` | `#5B9BFF` | `#2563EB` |
| `--accent-strong` | `#93BDFF`(올림 색, 더 밝음) | `#1D4ED8` |
| `--accent-soft` | `#1C2330` | `#EAF1FE` |
| `--accent-rim`(새) | `#2F4467` | `#2563EB` |
| `--action`(새) | `#2B70E6` | `#2563EB` |
| `--action-hover`(새) | `#2765D0` | `#1D4ED8` |
| `--on-action`(새) | `#FFFFFF` | 같음 |
| `--glow`(새) | `color-mix(in srgb, var(--accent) 17%, transparent)` | `transparent` |
| `--elev-glow`(새) | `0 0 20px var(--glow)` | `none` |
| `--tail`(새) | `#8B9CFF` | `#2563EB` |
| `--positive` / `-soft` / `-edge`(새) | `#90EDAC` / `#143124` / `#244439` | `#15803D` / `#ECF7EF` / `#CFE8D7` |
| `--negative` / `-soft` / `-edge`(새) | `#FF9FB0` / `#3B1E27` / `#502D37` | `#C2410C` / `#FDF0EA` / `#F6D3C2` |
| `--warning` / `-soft` / `-edge`(새) | `#FFD477` / `#382A17` / `#524024` | `#B45309` / `#FDF4E3` / `#F3DDB3` |
| `--chart-1`~`-5` | `#1C2A42` · `#24406E` · `#2F5FAE` · `#5B9BFF` · `#93BDFF`(어두움 → 밝음, 1이 가장 약함 그대로) | `#DBE7FD` · `#B4CDFA` · `#8DB0F4` · `#2563EB` · `#1D4ED8` |
| `--chart-prev` | `#8A8A96` | `#9CA3AF` |
| `--cat-1`~`-5` | `#5B9BFF` · `#52E5C4` · `#FFAC58` · `#BB96FF` · `#ACACB9` | `#2563EB` · `#0F766E` · `#B45309` · `#6D28D9` · `#6B7280` |
| `--r-control` · `--r-float` · `--r-card`(새) | `7px` · `12px` · `11px` | `4px` · `8px` · `4px` |
| `--elev-float` | `0 0 0 1px #3C3C46, 0 14px 40px rgb(0 0 0 / 0.55)` | `0 1px 2px rgb(17 24 39 / 0.06), 0 6px 16px rgb(17 24 39 / 0.1)` |
| `--q-bg` · `--q-bg-2` · `--q-edge`(새) | `#1A1629` · `#201B33` · `#393052` | `#F5F3FF` · `#F5F3FF` · `#DDD6FE` |
| `--q-ink` · `--q-mark` · `--q-link`(새) | `#E3DFF0` · `#BA97FF` · `#C4AAFF` | `#374151` · `#6D28D9` · `#6D28D9` |
| `--st-canvas` | `#0A0B0E` | `#F4F6F9` |
| `--st-ink` · `--st-ink-2` · `--st-muted` | `#F8F8FB` · `#D3D3DB` · `#ACACB9` | `#172B4D` · `#3B4A63` · `#5B6B82` |
| `--st-line` · `--st-line-2` | `#2C2C34` · `#3C3C46` | `#E5EAF1` · `#CBD3DF` |
| `--st-f90` · `--st-ret` · `--st-ref` · `--st-ref-2` · `--st-warn-ink` | `#52E5C4` · `#809BFF` · `#FFAC58` · `#5A4424` · `#FFD477` | `#0D9488` · `#6B89BF` · `#B7791F` · `#E9C98F` · `#975A16` |
| `--st-h0`~`--st-h5` | `#1A1A20` · `#1C2A42` · `#24406E` · `#2F5FAE` · `#5B9BFF` · `#93BDFF` | `#F1F4F8` · `#DCE8FC` · `#B5CEF8` · `#7FA9F1` · `#3F7BE6` · `#1D4ED8` |
| `--st-up` · `--st-up-soft` | `#FF9FB0` · `#3B1E27` | `#C81E1E` · `#FDECEC` |
| `--st-doc-1`~`-12` | `#5B9BFF` · `#52E5C4` · `#FF8465` · `#FF6FA8` · `#E879FF` · `#C5EF5D` · `#BB96FF` · `#FFAC58` · `#61CCFF` · `#F4DFAA` · `#FF8BD6` · `#90EDAC` | 지금 열둘 그대로 |
| `--st-card-shadow` | `0 0 0 1px var(--st-line)` | `0 1px 2px rgb(23 43 77 / 0.04)` |
| `--cal-<11색>` · `--cal-default` | 같음(구글 색) | 같음 |
| `--cal-<색>-on` 열둘 | 모두 `var(--ink)` | 지금 값(`var(--ink)` 또는 `#FFFFFF`) 그대로 |
| `--cal-<색>-soft` 열둘(새) | `color-mix(in srgb, var(--cal-<색>) 24%, var(--surface))` | 같은 식(울타리 안 `--surface`로 다시 셈) |
| `--leave-annual` · `-half` · `-family` · `-sick` · `-maternity` · `-unpaid` | `#5B9BFF` · `#52E5C4` · `#BB96FF` · `#FF8BD6` · `#90EDAC` · `#ACACB9` | 지금 값 그대로 |
| `--leave-<종류>-soft` 여섯 | 지금 식 그대로(`13%`, `var(--surface)`) | 같은 식(다시 셈) |
| `--staff-dot` · `--map-other` · `--map-other-ring` | `#FF8465` · `#BB96FF` · `#9D7BEF` | `#EA580C` · `#A78BFA` · `#7C3AED` |
| `--talk-*` · `--xl-*` | 지금 값 그대로(카톡 말풍선 · 업무일지 양식은 울타리 안에서만 쓴다) | 같음 |

- 섞은 값(`color-mix(… var(--…))`)은 선언한 요소에서 셈해 물려주므로, 울타리 블록은 섞은 토큰도 모두 다시 적는다(그래야 울타리 안에서 밝은 `--surface`로 다시 셈한다)
- `#main:has([data-st-canvas])` · 통계 화면 휴대폰 값 `:root`(`--st-r` 등)는 그대로다
- `--cal-default`를 인라인으로 덮는 화면 뿌리는 `data-cal-root`를 달고, globals.css `[data-cal-root]` 블록이 `--cal-default-soft`만 다시 셈한다(§3)

#### 대비 짝(AC-17105.2 · AC-17105.3, 어두운 값 셈)
| 글자 | 바탕 | 가장 낮은 대비 |
|---|---|---|
| `--on-action` | `--action` · `--action-hover` | 4.60 |
| `--accent-strong` · `--accent` | `--accent-soft` | 5.69 |
| `--positive` · `--negative` · `--warning` | 각 `-soft` | 7.74 |
| `--cal-<색>-on`(= `--ink`) | `--cal-<색>-soft` | 10.03(바나나) |
| `--muted` | `--cal-<색>-soft` | 4.74(바나나) |
| `--leave-<종류>` | `--leave-<종류>-soft` | 5.2 안팎 |
| `--q-ink` · `--q-mark` · `--q-link` | `--q-bg` · `--q-bg-2` | 7.08 |
| `--st-muted` | `--st-h0`(열지도 0칸 `HEAT_TONE[0]`) | 7.72 |
| `--st-ink` | `--st-h1`~`--st-h3` | 5.88 |
| `--st-warn-ink` · `--st-ink` | `--st-ref-2` | 6.53 |
| `--surface` | 밝은 채움 목록(`BRIGHT_FILLS`)의 색 하나하나 | 6.63(`--accent` · `--chart-4` · `--st-h4` · `--st-doc-1`) |
- 4.5 미만이라 짝이 아닌 것(글자를 올리지 않음): 진한 구글 색 `--cal-<색>` 위 어떤 글자(흑연 · 블루베리 · 포도 · 토마토 · 바질은 `--surface` 글자로 2.6~3.7), `--action` 위 `--surface` 글자(약 4.0), 어두운 바탕 위 진한 구글 색 글자(흑연 2.74)

### 2. 밝은 울타리 목록(`src/components/ui/paperRoots.ts`, TASK-2)
- `PAPER_ROOTS: readonly { file: string; root: string }[]` — 저장소 기준 파일 경로와 그 파일 안 뿌리 JSX(태그 이름 + `aria-label` 또는 감싸는 부품 이름). 그 요소에 `data-paper=""`를 단다
- `PAPER_PARTS: readonly string[]` — 스스로는 `data-paper`가 없지만 늘 울타리 안에서만 그려지는 파일(시험이 import 관계로 확인: 이 파일을 부르는 파일이 모두 `PAPER_ROOTS`나 `PAPER_PARTS`에 있다). 뒤집힘 훑기(Phase 3 · 4)는 이 목록을 `classTextsOf`의 `skipFiles`로 넘겨 이 파일들과 `data-paper` 요소 아래 JSX만 건너뛴다. `darkRules.ts`(TASK-1)는 이 파일을 import하지 않는다(Phase 1 두 TASK가 서로 기대지 않게)
- 울타리 뿌리가 상자를 새로 만드는 곳은 `contents`를 쓰지 않는다 — 상자 밖 글이 어두운 바탕 위 짙은 글자가 되기 때문. 새 감싸개는 `flex flex-col gap-3 rounded-card p-4`(울타리 흰 바탕은 `@layer base`가 칠함). 업무일지만 `p-4` 없이 `flex flex-col gap-3 rounded-card` — 양식 종이(`sheet.module.css` `.paper`)가 스스로 24px 흰 여백을 두고 바깥 폭 737px(옛 AC-010.1) · 인쇄 폭을 그대로 써야 해서다(예전 판 대조에서 찾음, TASK-15)

| 파일 | 뿌리 | 무엇 |
|---|---|---|
| `src/components/claim/audit/ReportDialog.tsx` | 인쇄 면 | 실사 대비 보고서 |
| `src/components/forms/Poster.tsx` · `PreviewPanel.tsx`(미리보기 A4 칸) · `FormsScreen.tsx` · `GuideWorkspace.tsx`(`data-print-copy` 사본) | 종이 칸 | 서식(`GuidePoster.tsx` · `guidePictures.tsx`는 PAPER_PARTS — 환자 안내문 SVG는 옛 AC-4504.1이 승인 시안과 속성까지 같기를 요구해 표시를 달지 않고, 늘 `GuideWorkspace` · `PreviewPanel` 울타리 안에서 그려진다) |
| `src/components/inventory/CountSheet.tsx` | 종이 | 재고 세기 |
| `src/components/location/report/OnePageReport.tsx` · `location/map/KakaoMap.tsx` | 종이 · 지도 칸 | 입지 첫 장 · 카카오 지도(지도 그림이 밝다) |
| `src/components/notices/week/WeekScreen.tsx` | 인쇄되는 부분만(쪽 머리 · 작은 탭 · 주 옮기기 줄 밖) | 고시 주간 인쇄 면 |
| `src/components/staff/pay/PaySlip.tsx` · `SlipPart.tsx` | 명세서 | 급여 명세서 |
| `src/components/stats/report/InjWeekPaper.tsx` · `InjWeekSection.tsx`(인쇄 면) · `MonthlyReport.tsx` · `stats/sections/ReportSection.tsx` · `stats/board/report/Preview.tsx` | 종이 | 통계 종이 · 보고 카드 · 보드 보고서 미리보기 |
| `src/components/consulting/report/ReportPaper.tsx` · `consulting/work/BriefView.tsx`(인쇄 면) | 종이 | 컨설팅 보고서 |
| `src/components/consulting/meeting/Slide.tsx` | `section[data-board-card]` | 경영 미팅 발표 장 전부(핵심 숫자 · 원장님별 · 치료별 · 왜 · 문제 · 제안 · 정한 일이 모두 이 부품을 씀) |
| `src/components/consulting/meeting/slides.tsx` | 표지 `section[aria-label="표지"]` | 발표 표지 |
| `src/components/worklog/WorklogScreen.tsx` | 새 감싸개(양식 칸 `sheetArea` + `BitSheetNotes` + `CashFloatBox`) | 업무일지 양식 묶음 — 날짜 줄 · 비트 안내 줄(`WorklogToolbar` · `BitNotice`)은 어두운 앱 모양 |
| `src/components/sunap/SunapScreen.tsx` | 새 감싸개(그날 장부 묶음: `SunapCards` · `LedgerRows` · `DoctorTable` · 미수 입금 · 지출 · 서버 실패 칸) | 수납일지 장부 — 위 띠 · 안내 줄은 어두운 앱 모양 |
| `src/components/sunap/RemoteView.tsx` | 새 감싸개(준비된 합계 카드 + `SpendList`) | 다른 PC 수납일지 합계 · 지출 — 잠금 줄 · 실패 알림은 어두운 앱 모양 |
| `src/components/erp/list/ErpTable.tsx` | 표 | ERP 마감일지 표 |
| `src/components/kakao/TalkBubble.tsx` | 말풍선 | 카톡 화면을 본뜸(`--talk-*` 위 `--ink` 글자) |
| `src/components/shell/HospitalBrand.tsx` | 로고 판 `span` | 위쪽 띠의 올린 병원 로고(TASK-3이 이 줄을 더함) |
| `src/components/gcalSettings/colors/ColorPalette.tsx` | 구글 미리 보기 칩 `span[data-chip]`(`GoogleChip`) | 구글 캘린더 화면을 본뜸 — 구글 색으로 꽉 채우고 흰 글자, 바나나만 검정(예전 판 그대로, 마지막 검토에서 더함) |
| `src/components/settings/ClinicProfileCard.tsx` | 로고 미리보기 칸 `div`(`h-20 w-48`) | 올린 로고를 예전 밝은 바탕(`bg-canvas`) 그대로 — 투명한 짙은 로고가 어두운 바탕에 묻히지 않게(마지막 검토에서 더함) |

- `PAPER_PARTS`(열, 부르는 파일을 코드로 확인함): `forms/GuidePoster.tsx`(← `GuideWorkspace`) · `sunap/rows/LedgerRows.tsx`(← `SunapScreen`) · `sunap/rows/PaidRows.tsx`(← `SunapScreen`) · `sunap/SunapCards.tsx`(← `SunapScreen` · `RemoteView` · `SpendPanel`) · `sunap/SpendPanel.tsx`(← `SunapScreen`) · `worklog/CashFloatBox.tsx`(← `WorklogScreen`) · `forms/guidePictures.tsx`(← `GuidePoster`) · 장부 위 작은 판 `sunap/rows/Pop.tsx`(← `LedgerRows` · `RsvPicker` · `SortMenu`) · `sunap/rows/RsvPicker.tsx`(← `LedgerRows`) · `sunap/rows/SortMenu.tsx`(← `LedgerRows`) — 셋은 TASK-15에서 더함: 장부 울타리 안에서만 열려 가림막이 밝은 값이 되므로 옛 class(`bg-ink/20`) 그대로 둔다
- 넣지 않는 것: `worklog/WorklogSheet.tsx`(`worklog/BitNotice.tsx`가 `BitMark`를 울타리 밖에서 씀) · `sunap/DoctorTable.tsx`(`stats/sections/SunapSection.tsx`가 통계 화면에서 그림). 두 파일에는 뒤집히는 class가 없어 훑기 대상으로 두어도 고칠 것이 없다
- 환자 줄 화면(`sunap/rows/**`)은 고치지 않는다: 뿌리를 그 위 `SunapScreen`에 둔다
- 통계 보드 받은 파일: 목록이 아니라 `stats/board/export/html.ts`의 `buildHtml`이 `<html data-paper>`로 쓴다(TASK-5). 울타리 시험은 `<`가 든 마크업 글 안의 `data-paper`를 찾고, 이 파일을 그 유일한 예외로 이름을 적는다(속성 이름만 든 글은 대상 아님)
- 구글 시트 틀(`gsheet/view/SheetView.tsx` iframe) · 구글 캘린더 화면은 바깥 화면이라 손대지 않는다

### 3. 장식 선택자(`globals.css`, TASK-1, ADR-093 허용 여섯)
| 선택자 | 하는 일 | 값 |
|---|---|---|
| `[data-loadbar]` | 불러오기 줄 | `background: linear-gradient(90deg, var(--accent), var(--tail))` · `box-shadow: var(--elev-glow)` |
| `[data-qband]` | Q 띠 바탕 | `background: linear-gradient(98deg, var(--q-bg-2), var(--q-bg) 70%)` · `border: 1px solid var(--q-edge)` · `border-radius: var(--r-card)` |
| `[data-login-glow]` | 로그인 바탕 빛 | `radial-gradient(… var(--glow) …, transparent)` 둘, 움직임 `ui-breathe`(no-preference 안) |
| `[data-drift]` | 로그인 입자(작은 점 몇 개) | 바탕 `var(--accent)` · 투명도 낮음, 움직임 `ui-drift`(no-preference 안) |
| `[data-app-header]` | 위쪽 띠 | 자신은 `position: sticky` 그대로 + `isolation: isolate`. `::before`(`content: ''; position: absolute; inset: 0; z-index: -1`)가 `background-color: var(--canvas-veil)` · `backdrop-filter: blur(16px)` |
| `shadow-glow`(=`--elev-glow`) | 초점 · 기본 단추 올림 · 탭 밑줄 빛 | `[data-tab-runner] { box-shadow: var(--elev-glow) }` |
- 흐림을 `::before`에 두는 까닭: `backdrop-filter`를 가진 요소는 그 안 `fixed` 요소의 기준이 된다. 띠 묶음 자신에는 흐림이 없으므로 `TabBar` 안 불러오기 줄(`fixed top-0`)은 지금처럼 창 기준이다(서버 부품 `AppShell`을 바꾸거나 portal을 쓰지 않는다)
- 머리말 강조 낱말은 장식이 아니라 글자색 `text-accent`다(그라데이션 글자 · `background-clip: text` 금지 그대로)
- 예약 색 뿌리: `[data-cal-root] { --cal-default-soft: color-mix(in srgb, var(--cal-default) 24%, var(--surface)) }` — 장식이 아니라 토큰 블록(병원 기본 색을 인라인 `--cal-default`로 덮는 화면에서 옅은 색을 다시 셈)

### 4. 움직임(`globals.css`, TASK-1)
| 이름 | 선택자 | 값 |
|---|---|---|
| `ui-rise` | `[data-rise]` | 590ms `cubic-bezier(.19,.8,.22,1)` backwards, `opacity 0 · translateY(32px) scale(.984)`에서. `data-rise="0"`~`"5"` = 0~300ms 늦게 |
| `ui-draw` | `[data-draw]` | 680ms 한 번, `animation-fill-mode: backwards`. keyframes `from { stroke-dasharray: 1; stroke-dashoffset: 1 } to { stroke-dasharray: 1; stroke-dashoffset: 0 }` — 대시 값은 keyframes 안에만 있어 끝나면 선이 원래(실선)로 돌아간다 |
| `ui-reveal` | `[data-reveal] > *` | 670ms, `translateY(115%)`에서, 둘째 줄 +180ms(로그인 머리말) |
| `ui-drift` | `[data-drift]` | 6~12s 천천히 떠다님(로그인만) |
| `ui-breathe` | `[data-login-glow]` | 8s 커졌다 작아짐(로그인만) |
| `ui-leave` | `[data-login-root][data-leaving]` | 380ms `ease-in` `forwards`, `opacity 0 · translateX(-38px)`로(로그인 나가기). `data-leaving`이 빠지면 움직임도 빠져 곧바로 원래 자리 |
| (전환) | `[data-tab-runner]` | `transition: transform 250ms, width 250ms`. `[data-tab-runner][data-still] { transition: none }` |
- 모두 `@media (prefers-reduced-motion: no-preference)` 안. 지금 모션 줄이기 전역 규칙은 그대로
- 불러오기 줄 차오름은 지금 LoadBar class(700ms · 감속) 그대로

### 5. 공통 모양 `ds`(`src/components/ui/classes.ts`, TASK-1)
- `focusRing`: 지금 + `focus-visible:shadow-glow`
- 기본 단추 톤: `border-transparent bg-action text-on-action not-disabled:not-aria-disabled:hover:bg-action-hover not-disabled:not-aria-disabled:hover:shadow-glow`
- 새 `button.dangerSolid`: `primary`와 같은 크기 · 글자 · 누름 · 기다림, 톤만 `border-transparent bg-negative text-surface not-disabled:not-aria-disabled:hover:shadow-glow`(밝은 채움 위 `--surface` 글자 9.49). 예약 확인 [지우기](`calendar/DetailPanel.tsx`의 `DELETE_NOW`)가 `ds.button.primary.replace(…)` 대신 이것을 쓴다(TASK-1이 그 한 줄을 고침 — 바꾼 기본 단추에는 `replace` 앞 글이 없어 그대로 두면 소리 없이 파랑 단추가 된다)
- 보조 · 구글 · 보조 큰 톤: `border-line-strong bg-raised text-ink not-disabled:not-aria-disabled:hover:border-accent-rim`. 위험 톤: 같은 모양에 `text-negative`. 바깥선 톤: `border-accent bg-raised text-accent hover:bg-accent-soft`. 글자만 톤: `hover:bg-raised`
- `panel`: `rounded-card`. `table.row` · `segment.off` 올림: `hover:bg-raised`. `chip` 다섯 · `segment.on` · `layer`는 글 그대로(값만 어두움)
- `ui` 세 키는 글 그대로(`rounded-card`가 새 `--r-card`를 가리킴)
- `ds.<키>.replace(앞, 뒤)` 지킴(AC-17106.6): 시험이 앱 소스의 `ds.….replace('앞', …)` 부르기를 AST로 모아, 지금 ds 값에 `앞`이 있는지 본다(지금 15곳 남짓: 표 머리 오른쪽 맞춤 · 작은 글자 단추 · 입력 높이 빼기 · 보조 작은 단추 빨간 글자 등)

#### 어두운 갈음 표(`ds.tone`, AC-17106.5 · AC-17118.4)
| 종류 | 옛 class(앱 화면) | 새 키 | 새 모양 |
|---|---|---|---|
| 가림막(확인 창 · 판 뒤) | `bg-ink/36` | `ds.tone.scrim` | `bg-canvas/72` |
| 옅은 가림막 | `bg-ink/20` · `bg-ink/18` | `ds.tone.scrimSoft` | `bg-canvas/56` |
| 떠 있는 작은 칸(알림 · 팁 · 짧은 알림) | `bg-ink … text-surface shadow-float` | `ds.tone.toast` | `border border-line-strong bg-raised text-ink shadow-float` |
| 켜짐(눌린 고르기 단추) | `border-ink bg-ink text-surface` | `ds.tone.on` | `border-accent-rim bg-accent-soft font-semibold text-accent-strong` |
| 글자 표지(번호 · 글자 동그라미) | `bg-ink text-surface` | `ds.tone.badge` | `border border-line-strong bg-raised text-ink` |
| 표시 선(목표 선 · 기준 선) | `bg-ink` | `ds.tone.mark` | `bg-ink-2` |
- 울타리 안(`data-paper` 아래 · `PAPER_PARTS`)의 `bg-ink`는 밝은 값이라 그대로 둔다(예: 수납일지 장부의 켜짐 단추 · 카카오 지도 네모)
- 모양은 지금 크기 · 자리 · `fixed` · `z-*` · 모서리를 그대로 두고 색 class만 갈음한다

### 6. 뒤집힘 규칙(`src/components/ui/darkRules.ts`, TASK-1)
- `darkBreaks(classText: string): string[]` — class 글 하나를 받아 걸린 까닭 목록을 돌려준다
- `classTextsOf(source: string, file: string, skipFiles: readonly string[] = []): string[]` — TSX 소스의 class 글(문자열 · 템플릿 글)을 TypeScript AST로 모은다(classes.test의 방식). `data-paper` 속성을 가진 JSX 요소의 아래 JSX에서 나온 글은 빼고, `file`이 `skipFiles`에 있으면 빈 목록이다. 그 밖(같은 파일의 다른 JSX · 상수)은 모두 본다. TASK-1 시험은 지어낸 목록을 넘기고, Phase 3 · 4 훑기 시험은 `PAPER_PARTS`를 넘긴다
- 걸리는 것
  - (a) `bg-ink`와 `bg-ink/<n>`(앞말 포함). 정규식은 `bg-ink` 뒤가 끝 · 빈칸 · `/`일 때만 — `bg-ink-2`는 아님
  - (b) 밝은 채움 없이 쓴 `text-surface`
  - (c) 밝은 채움과 함께 쓴 `text-ink` · `text-ink-2` · `text-st-ink`
  - (d) 글자 class(`text-<색 토큰>`)와 함께 쓴 진한 `bg-cal-<색>`(`-soft`는 아님). 글자 없는 색 점은 통과
- 밝은 채움 목록 `BRIGHT_FILLS`(앞말 `checked:` · `aria-*:` · `hover:` 포함, 모두 `--surface` 글자 6.63 이상): `bg-accent` · `bg-accent-strong` · `bg-positive` · `bg-negative` · `bg-warning` · `bg-chart-4` · `bg-chart-5` · `bg-cat-1`~`5` · `bg-st-h4` · `bg-st-h5` · `bg-st-f90` · `bg-st-ret` · `bg-st-ref` · `bg-st-up` · `bg-st-doc-1`~`12` · `bg-leave-<종류>` · `bg-staff-dot`. `bg-action` · `bg-action-hover`(글자는 `text-on-action`만) · `bg-cal-<색>`은 목록에 없다
- 통과: `fill-surface` · `stroke-surface` · `border-surface`(오려 낸 모양) · `ds.checkboxMark` 글
- 대비 시험(AC-17105.3)이 `BRIGHT_FILLS`를 가져다 색마다 `--surface`와 셈한다(목록과 시험이 따로 놀지 않게)

### 7. 앱 틀(`src/components/shell/*`, TASK-3)
- `AppShell`(서버 부품 그대로): 뿌리 · `MAIN_CLASS`의 `bg-surface` → `bg-canvas`. 위쪽 띠 감싸개(지금 sticky div)에 `data-app-header`, 띠 안 `bg-surface` 빼기(바탕은 §3 `::before`)
- `TabBar`: 탭 `text-muted`, 지금 탭 `text-accent font-semibold`, 옛 `after:` 밑줄 class를 빼고 nav의 **맨 끝 자식**으로 `span[data-tab-runner][aria-hidden]`(`pointer-events-none absolute bottom-0 left-0 h-0.5 bg-accent`) 하나(탭 링크끼리의 `nextElementSibling`을 보는 시험 · 키보드 차례가 그대로). 자리 = 옛 밑줄 자리(누른 탭 → 지금 탭 → 더보기 안 탭이면 [더보기] 단추), 없으면 `hidden`. `useLayoutEffect`에서 그 요소의 `offsetLeft` · `offsetWidth`를 재어 인라인 `transform: translateX(…px)` · `width: …px`로 둔다. 처음 잴 때 · `ResizeObserver`로 다시 잴 때는 `data-still`을 붙였다가 다음 프레임에 뗀다
- `LoadBar`: 그리는 자리는 지금처럼 `TabBar` 안(누름 상태가 거기 있음). class는 `fixed inset-x-0 top-0 z-50 h-0.75 origin-left`, `data-loadbar`, `bg-accent` 빼기(바탕은 장식 선택자). 700ms · `ease-out` · `scale-x-80` · `starting:scale-x-0`은 그대로
- `MoreMenu`: 판 `ds.layer`, 지금 항목 `border border-accent-rim bg-accent-soft text-accent`
- `HospitalBrand`: 올린 로고 `img`를 `span[data-paper]`(`inline-flex rounded-control px-1.5 py-1`) 안에 둔다 — 로고 흰 바탕을 지우는 `fitLogo`는 그대로이고, 판이 울타리 흰 바탕이라 짙은 로고도 보인다. `img` class(`max-h-8 max-w-60` 등) · 이름 글 · 로고 없을 때 이름 글자는 그대로

### 8. 공통 조각(`src/components/ui/`, TASK-4)
- `PageHeadline.tsx`: `{ eyebrow?: ReactNode; children: ReactNode; size?: 'hero' | 'page'; aside?: ReactNode; className?: string }`. 뿌리 `div[data-rise="0"] flex flex-wrap items-end justify-between gap-x-6 gap-y-3`, aside `div.flex min-w-0 flex-wrap items-center gap-3` — 폭이 모자라면 aside가 아랫줄로, 그 안 단추도 줄을 바꾼다(예전 머리 줄의 `flex-wrap`; 몸통 `overflow-x: clip`에 잘려 안 보이는 일이 없게, 마지막 검토에서 고침). eyebrow `p.flex items-center gap-2.5 text-body font-semibold text-accent before:h-0.5 before:w-5.5 before:bg-current`. h1 hero `text-display font-semibold text-ink`, page `text-display-m font-semibold text-ink`. eyebrow가 글이고 머리말 글(children이 글일 때)과 같으면 그리지 않는다
- `Accent`: 같은 파일, `span.text-accent whitespace-nowrap tabular-nums`
- `QBand.tsx`: `{ question: string; children: ReactNode; chip?: ReactNode; action?: ReactNode; icon?: ReactNode; role?: 'status' }`. 뿌리 `div[data-qband] flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-4`(좁으면 줄을 바꿈 — 예전 점검 알림 띠처럼, 마지막 검토에서 고침), "Q" `span[aria-hidden] text-title font-semibold text-q-mark`, 질문 `strong.text-subtitle text-ink`, 본문 `div.min-w-64 flex-1 text-body text-q-ink`(줄 여럿 가능, 256px보다 좁아지면 제 줄로 내려감), 동작 `ml-auto text-q-link`
- `CountUp.tsx`: `useCountUp(value: number, duration = 700): number`(requestAnimationFrame · 감속, 움직임 줄이기면 곧바로 `value`) · `CountUp({ value, format = formatCount })` = `<span aria-hidden>{format(shown)}</span><span className="sr-only">{format(value)}</span>`. `formatCount`는 `components/charts/format.ts`의 천 단위 쉼표
- 시험 자리를 위해 `matchMedia`가 없는 곳(시험 환경)에서는 움직임 줄이기로 본다

### 9. 화면에 달기(Phase 3)
- 대시보드(TASK-8): `ReadStatus.tsx` `StatusHeader`의 `h1 "대시보드"`를 `PageHeadline` hero로. 머리말 글은 그날 첫 숫자 칸 값으로 만들고(오늘이면 "오늘", 지난 날이면 "M월 D일"), 칩 · 시각 · 단추는 aside. `RuleAlert.tsx`의 사람이 봐야 함 띠를 `QBand`로. `DailySection` · `FlowSection` 등 큰 칸에 `data-rise`
- 통계(TASK-9): `StatsScreen.tsx`의 `h1 "통계"`를 `PageHeadline` hero로. 기간 이름은 기간 고르기에 보이는 글. N은 새 순수 함수 `periodVisits(input: StatsInput): number | null`(`stats/view.ts`) — `cellsIn(slotsOf(input, input.range.current))`의 `patients` 합, 칸이 없으면 `null`. partial 칸(끝나지 않은 오늘)도 넣는다(신환 · 재진 요약 칸과 같은 셈, 평균 칸은 partial을 뺀 평균이라 다름). `null`이면 옛 "통계"
- 예약 · 내 일정 · 구글 캘린더 설정(TASK-10): `CalendarToolbar.tsx`의 `[head, rest]`를 머리말로(`rest`를 `Accent`), 도구는 aside. `ScheduleToolbar.tsx` · `GcalFrame.tsx`
- 청구(TASK-11): 머리말 자리는 지금 `h1 "청구"`가 있는 `setup/ClaimEntry.tsx`(연결 묶음 위)이고, 단계는 그 아래 `ClaimScreen`이 안다. 그래서 `ClaimScreen`에 `onWorking`과 같은 모양의 새 알림 `onHeadline(h: ClaimHeadline | null)`을 더해 단계 이름(메모 확인이면 `MemoPanel`이 `onHeadline`으로 올려 준 `memoHeadline` 결과)을 올려 주고, `ClaimEntry`가 `PageHeadline` hero(eyebrow "청구")로 그린다. 올라온 것이 없으면(결정 중 · 연결 확인 중 · 건수만 보기 · 화면 전) 옛 글 "청구"이고 eyebrow는 같은 글이라 그리지 않는다. 메모 확인 머리말은 `memoHeadline(view: MemoScreenView | null): MemoHeadline`(순수 함수, `components/claim/memo/headline.ts`), `MemoHeadline = { kind: 'left'; count: number } | { kind: 'done' } | { kind: 'plain' }`
  - 셈은 `MemoPanel` 안(메모 보기를 든 곳)에서 하고, 위로는 `MemoHeadline` 값(`kind` + 숫자)만 올린다. 메모 보기(환자 이름 · 차트번호 · 메모 글)는 `MemoPanel` 밖으로 올리지 않는다(지금처럼 환자 줄 화면과 이 탭 메모리에만)
  - `needs = (r) => r.hasMemo && !isBlankMemo(r.text)`(`isBlankMemo`는 `lib/precheck/memoCompare.ts`, 입력 대상 셈 `inputTargets.ts`의 `hasText`와 같은 규칙)
  - `view === null` → plain("메모 확인")
  - `count = view.table.filter((r) => needs(r) && !r.done).length`, `count ≥ 1` → left("확인할 메모가 N건 남았어요.")
  - `view.targets.problem === null` · `view.table.some(needs)` · `count === 0` · `view.targets.left`에 `mark` · `manual` · `diff` · `unread` · `held` 묶음 줄 0 → done("모든 메모를 확인했어요.")
  - 그 밖 → plain
  - [비트에 입력 (N명)] 단추 숫자(`batchCount`)는 그대로이고 머리말 숫자와 따로다
  - 다른 청구 화면(실사 대비 · SAM점검 · 설정 · 이 PC에서 열 수 없음 · 건수만 보기)은 page이고 글 그대로
- 로그인(TASK-12): `LoginCard` · `AuthFrame` · `LoginAside` · `app/login/page.tsx`. 뿌리 `data-login-root`, 바탕 빛 · 입자는 `AuthFrame` 큰 화면 쪽에만. 체험 단추: 쿠키를 쓴 뒤 `data-leaving` → 400ms 타이머 → `window.location.assign('/dashboard')`(움직임 줄이기면 타이머 없이). 지금 `pageshow` 풀기(`LoginCard.tsx`의 `release`)에서 `persisted`면 `data-leaving`도 빼고 타이머를 지우고 체험 단추의 한 번 막기를 푼다

#### 머리말 바꾸는 화면(AC-17117.1)
- 묶음 1(TASK-13): 환자 `PatientsEntry` · 재고 `InventoryScreen` · 주소록 `ContactsHeader` · `ImportPreview` · 서식 `FormsScreen` · 자료실 `LibraryScreen` · 고시·공지 `NoticesScreen` · `WeekScreen` · 공지사항 `AnnounceScreen`
- 관리자 화면 셋(가입 승인 `AdminApplications.tsx` · 의원 비교 `admin/compare/ComparePage.tsx` · `admin/compare/stats/Picks.tsx`)은 지금 h1 위에 아이콘(`userCheck`) + "관리자" 줄이 있다. 그 줄을 `PageHeadline`의 eyebrow로 넣고(아이콘 · 글 그대로, 옛 `p` 줄은 빠짐) 탭 이름 eyebrow는 더하지 않는다
- 묶음 2(TASK-14): 설정 `SettingsPage` · `FirstRunScreen` · 가입 승인 `AdminApplications` · 의원 비교 `ComparePage` · `compare/stats/Picks` · AI 리포트 `AiReportScreen` · MediAi `MediaiScreen` · 입지 분석 `LocationScreen` · `StartHead` · 컨설팅 `ConsultingFrame` · 수입지출 `CashbookScreen` · ERP 마감 `ErpScreen` · 직원 `app/(app)/staff/layout.tsx` · 체험 직원 `demo/screens.tsx`
- 바꾸지 않음: `MediAi` 컴퓨터 창(`ComputerWindow`, 관리자 기계 창) · 찾는 화면 없음 · 준비 중 · 데스크 막힘 화면(탭 머리말이 아님) · 글 제목(`Article` · `NoticeDetail` · `ReportPaper`) · h1이 없거나 `sr-only`인 화면(업무일지 · 수납일지 · 시트 수납일지 · 카톡알림 · 리비짓)

#### 인라인 색(AC-17110.4 · AC-17118.3)
- 규칙: 소스에 적은 색 글자는 `var(--토큰)`뿐. 구글 · 병원 · 사용자가 준 색 값(서식 글씨 색 `forms/ColorChips.tsx`의 사용자 색 · 병원 로고 색 · 구글 캘린더 색 `gcalSettings/connect/Connect.tsx`)은 자료로 지나간다 — 시험은 소스 글자(문자열 · 템플릿의 고정 부분)만 본다
- TASK-6이 고치는 곳: `calendar/CalendarToolbar.tsx`(색 점 둘) · `calendar/DetailPanel.tsx` · `schedule/items.tsx`(둘) · `schedule/EventDetail.tsx`(둘) · `gcalSettings/colors/ColorPalette.tsx` · `gcalSettings/import/rows/ImportRows.tsx` · `settings/ClinicProfileCard.tsx` · `staff/leave/LeaveEditor.tsx`(구글 휴가 칩) · `staff/leave/GcalOffResult.tsx`(휴가 칩) · `staff/leave/LeaveCalendar.tsx`(진한 구글 색 글자 → 글자 `text-ink` + 색 점)
- 휴가 칩 새 모양: class `border-l-3` + 인라인 `{ background: var(--cal-<색>-soft), color: var(--cal-<색>-on), borderLeftColor: var(--cal-<색>) }`(기본 색이면 `--cal-default-*`, 그래서 `data-cal-root` 아래). 진한 바탕 + `-on` 짝은 쓰지 않는다
- `data-cal-root`를 다는 뿌리 넷: `calendar/CalendarScreen.tsx` · `gcalSettings/GcalSettingsScreen.tsx` · `gcalSettings/colors/StaffKinds.tsx` · `staff/leave/GcalOffResult.tsx`(인라인 `--cal-default`를 둔 요소 그대로)
- TASK-13이 고치는 곳: `patients/NextDays.tsx`(인라인 `color-mix(… var(--accent) p% …)` → 단계 class `bg-accent/10` · `/15` · `/20` · `/30` 넷 중 하나, 새 토큰 없음). 앱 전체 인라인 색 시험은 TASK-15가 켜고 그 밖에 나온 곳을 고친다

### 10. 새 글(이 글 밖의 화면 글은 바꾸지 않는다)
- 가운뎃점 묶음 "　·　"은 전각 빈칸(U+3000) · 가운뎃점(U+00B7) · 전각 빈칸이다(시안 그대로)
- 숫자는 `formatCount`(천 단위 쉼표)로 쓴다

| 화면 | 자리 | 글 |
|---|---|---|
| 대시보드 | eyebrow | "대시보드" |
| 대시보드 | 머리말 | "오늘 환자는 {N}명이에요." · "{M}월 {D}일 환자는 {N}명이에요." |
| 대시보드 | 점검 규칙 띠 | 질문 "어떤 점검 규칙이 바뀌었나요?" · 칩 "직접 확인 필요"(옛 굵은 글 "점검 규칙 확인 필요"는 빠짐) |
| 통계 | eyebrow · 머리말 | "통계　·　{기간 이름}" · "내원은 총 {N}건이에요."(셀 수 없으면 옛 "통계") |
| 예약 | eyebrow | "예약　·　{일 · 주 · 월} 보기" |
| 내 일정 | eyebrow | "내 일정　·　{일 · 주 · 월} 보기" |
| 청구 | eyebrow · 머리말 | "청구" · 단계 이름("날짜 고르기" · "점검 결과" · "비트에 입력" · "입력 결과") |
| 청구 | 메모 확인 머리말 | "확인할 메모가 {N}건 남았어요." · "모든 메모를 확인했어요." · 그 밖 "메모 확인" |
| 로그인 | eyebrow | "의원 운영 한눈에 보기" |
| 로그인 | 개인정보 띠 | 질문 "환자 정보는 안전한가요?"만 새 글. 본문은 옛 두 줄 글자 그대로("환자 개인정보는 병원 PC 밖으로 나가지 않아요" · "환자 파일은 이 브라우저 안에서만 읽고, 서버에는 집계 숫자만 저장해요.") |
| 다른 탭 | eyebrow | 그 탭 이름(`menu.ts` 이름, 머리말과 같으면 없음) |

## 데이터 흐름
- 서버 · DB · 도우미 · 확장 · 환자 자료 구역은 바뀌지 않는다(운영 SQL 없음). 머리말 숫자는 화면이 이미 든 자료로 셈한다(통계 `periodVisits` · 청구 `memoHeadline`은 화면 안 순수 함수, 새 읽기 없음)
- 로그인 → 대시보드는 지금처럼 쪽 전체 새로 열기다: 체험은 나가기 움직임(400ms) 뒤 `window.location.assign('/dashboard')`, 대시보드는 등장 움직임을 처음부터 튼다. 구글 로그인은 기다리지 않는다(OAuth 이동이 먼저)
- 로그인 개인정보 글은 지금 글 그대로다. 예약 탭의 이름 · 차트번호 예외(ADR-030) 같은 저장 범위를 설명하는 새 말은 이 명세에서 더하지 않는다

## 결정과 트레이드오프
- 토큰 이름은 그대로, 값만 바꾼다: 9천 곳 남짓을 고치지 않아 기능 · 글이 그대로 남는다. 대신 이름과 실제 색이 어긋나는 곳(`text-surface` = 이제 검정에 가까움)이 생겨 뒤집힘 규칙(§6)과 마지막 사진 훑기로 막는다
- 밝은 울타리는 토큰을 다시 적는 방식이라 울타리 안 class를 하나도 고치지 않는다. 블록이 셋(`:root` · `[data-paper]` · 인쇄)이 되어 ADR-019 '한 곳'을 이기고, 셋의 이름 모음 · 값을 시험이 묶는다
- 울타리 뿌리는 양식 묶음 통째(업무일지 양식 + 시재 칸, 수납일지 그날 장부 묶음, 발표 장 부품)에 둔다: 부품 하나하나에 달면 빠진 칸이 생기기 쉽고, 환자 줄 화면 폴더(`sunap/rows`)를 고치지 않아도 된다
- 장식 · 움직임은 globals.css의 정한 선택자에만: Tailwind class 규칙(AC-204.6 · AC-313.2)은 거의 그대로 둘 수 있고, 무엇이 움직이는지 한 파일에서 다 보인다
- 흐림은 위쪽 띠의 `::before`에: 불러오기 줄을 옮기지 않아도 되고(서버 부품 `AppShell`에 상태를 넣지 않음) `fixed` 기준이 그대로다
- 입력란은 `--surface`(조정 결정), 시안의 단추 바탕 `#1C1C21`만 `--raised`로 받았다. 옛 `hover:bg-canvas`(앱 곳곳)는 어두운 데서 더 어두워지는 올림이 되지만 읽기에는 문제가 없어 그대로 둔다(ds 안만 `bg-raised`)
- 다른 탭 eyebrow는 탭 이름이고, 머리말 글이 탭 이름과 같으면(재고 · 재고 같은 겹침) 그리지 않는다
- 청구 머리말은 시안대로 단계 이름이다(흐름 단계 줄과 같은 낱말이 크게 한 번 더 보인다). 메모 확인의 "모두 확인"은 정말 남은 것이 없을 때만 말한다(헛된 안심 금지)
- 통계 N은 기간 내원 합이다(평균 칸 값을 '총'이라 부르지 않음)
- 로그인 화면은 `QBand`(TASK-4)를 써서 Phase 3에 둔다(조정 대화의 Phase 2 자리에서 옮김 — 같은 Phase 안에서 서로 기대지 않게)
- 앱 전체 인라인 색 금지와 앱 전체 뒤집힘 훑기는 Phase 4(TASK-15)에만 둔다. Phase 2 · 3 시험은 그 TASK가 고친 폴더만 본다(뒤 Phase의 고침에 기대는 시험이 앞 Phase에 없게)
- 체험판이 열지 않는 화면(관리자 · 입지 분석 · 컨설팅)은 사진 훑기를 따로 만든 시험 틀에서 한다: `src/test/shots/*.tsx`가 지어낸 자료로 그 화면 부품을 `react-dom/server`로 그려 HTML을 만들고(`test-results/` 아래, 커밋 안 함), `e2e/uiGlowShots.spec.ts`가 그 HTML과 빌드한 CSS를 `page.setContent`로 열어 1440 폭으로 찍는다. 앱 길(`src/app`)에 시험 쪽을 더하지 않고, 로그인 우회를 만들지 않고, CSP · 체험판 막는 목록을 바꾸지 않는다
- 밝은 판(고르기 단추)은 만들지 않는다: 시안 승인에서 밝은 판은 버렸다("흰색은 잘못보낸거야")

## 시험
- `src/app/theme.test.ts`(고침): AC-17101.1~.4 · AC-17102.1~.3 · AC-17103.1~.2 — 토큰 표를 시험 안 표로 박고(어두운 · 밝은 두 칸), 세 블록의 이름 모음 · 값을 견준다. 옛 값 핀(COLOR_TOKENS · ST · CAL · TOKENS)은 밝은 값 칸 견주기로 옮긴다. `[data-cal-root]` 블록은 `--cal-default-soft` 하나뿐
- `src/app/contrast.test.ts`(새): AC-17105.1~.5 — globals.css 값을 읽어(`color-mix(in srgb …)` 셈 포함) WCAG 대비를 셈한다. `BRIGHT_FILLS`를 import해 색마다 셈한다
- `src/app/globals.test.ts`(고침): AC-17104.1~.3 — keyframes 열둘, 새 움직임은 no-preference 안, `stroke-dasharray`는 `ui-draw` keyframes 안에만
- `src/app/motionCss.test.ts`(새): AC-17104.4 — 실제 Tailwind + globals.css를 PostCSS로 돌려 줄이기 미디어에서 새 선택자 움직임이 없음
- `src/components/ui/classes.test.ts`(고침): AC-17103.3 · AC-17106.1~.6
- `src/components/ui/darkRules.test.ts`(새): AC-17118.1 — (a)~(d) 걸림 · `bg-ink-2` 통과 · `data-paper` 아래 JSX만 건너뜀(같은 파일의 바깥 JSX는 잡음) · `skipFiles`에 넘긴 지어낸 파일 건너뜀(`paperRoots.ts`를 import하지 않음)
- `src/app/adrUiGlow.test.ts`(새): AC-17103.4~.5 — 문서 글을 읽어 확인. `src/b2b-merge.test.ts`(고침): AC-17103.6(precheck AC-034.5의 CLAUDE.md 줄 핀)
- `src/app/paperFence.test.tsx`(새, TASK-2): AC-17102.4 · .5 · .7 — AST로 뿌리 `data-paper` 확인, `PAPER_PARTS` import 관계 확인, 묶음을 그려 안쪽 표 · 칸이 뿌리 아래에 있음, `<`가 든 마크업 글 안 `data-paper`는 `html.ts` 하나, 시험 파일은 빼고 봄
- `src/components/stats/board/export/html.test.ts`(고침, TASK-5): AC-17102.6
- `src/components/shell/glowShell.test.tsx`(새, TASK-3): AC-17107.1~.6 (+ 옛 `shell.test.tsx` · `viewShell.test.tsx` · `tabSteady.test.tsx` · `tabTidy.test.tsx` · `HospitalBrand` 시험 · `app/(app)/tabFrame.test.tsx` 고침)
- `src/components/ui/PageHeadline.test.tsx` · `QBand.test.tsx` · `CountUp.test.tsx`(새, TASK-4): AC-17108.1~.5 — 가짜 rAF · `matchMedia`
- `src/components/charts/drawLine.test.tsx`(새, TASK-5) · `src/components/stats/sections/DoctorBars.test.tsx`(고침): AC-17109.1~.3 — 점선 · `data-partial` 선 · 굵기 고정 선(`non-scaling-stroke`)에 `data-draw` 없음, `polyline` 좌표 그대로
- `src/components/calendar/colors.test.ts` · `src/lib/schedule/text.test.ts`(고침) · `src/components/calendar/calTint.test.tsx`(새, TASK-6): AC-17110.1~.5 — 기본이 아닌 병원 색으로 `data-cal-root` 셈 확인, 휴가 칩 진한 바탕 + `-on` 짝 없음
- `src/components/landing/rules.test.ts`(고침, TASK-7): AC-17111.1~.2
- `src/components/stats/headline.test.ts`(새, TASK-9): AC-17113.2 — 날이 둘 이상인 기간에서 `periodVisits`가 평균 칸 값과 다르고 날 칸 합과 같음, partial 칸 포함, 칸 없음 `null`
- `src/components/claim/memo/headline.test.ts`(새, TASK-11): AC-17115.2~.4 — 경우마다 하나(준비 중 · N건 · 메모 없는 진료는 N에 안 듦 · 모두 확인 · 메모 없는 진료만 남음 → 모두 확인 · problem · 메모가 필요한 줄 0 · 남은 묶음 다섯). `MemoPanel.test.tsx`(고침): AC-17115.6 — `onHeadline` 값의 열쇠가 `kind` · `count`뿐
- Phase 3 묶음마다 `uiGlow.test.tsx`(새): 그 화면 머리말 AC와 그 폴더의 AC-17118.2(`classTextsOf`에 `PAPER_PARTS`를 `skipFiles`로 넘김)
- `src/app/uiGlowSweep.test.ts`(새, TASK-15): AC-17118.2(앱 전체) · AC-17118.3 · AC-17119.2 · AC-17119.3. AC-17119.1은 전체 시험(`verify`)으로 증명한다
- 시험 자료는 모두 지어낸 값이다. 화면 사진은 1440 폭만 찍는다 — 체험판(로그인 · Supabase · 비트 없음)이 여는 화면은 체험판으로, 체험판이 막는 관리자 · 입지 분석 · 컨설팅은 시험 틀(`e2e/uiGlowShots.spec.ts` + `src/test/shots/*.tsx`, 지어낸 자료)로

## 바뀌는 옛 기준
| 옛 기준 | 옛 내용 → 새 내용 | 새 기준 |
|---|---|---|
| UI_GUIDE 원칙 1 | 밝은 화면만, 다크 모드는 만들지 않는다 → 앱은 어두운 화면 하나, 기존 양식 · 종이 · 인쇄는 밝은 울타리 안 지금 모양 | AC-17101.1, AC-17102.1, AC-17103.5 |
| UI_GUIDE '하지 마라' 표(그라데이션 · 그림자 · 흐림 · 움직임) | 모두 금지 → 정한 장식 여섯 · 정한 움직임 이름만 허용(ADR-093) | AC-17103.1, AC-17104.1 |
| UI_GUIDE '하지 마라' "제목 반쪽만 색칠" | 금지 → 머리말 강조 낱말 하나를 강조색 글자로(`Accent`, 강조색은 그대로 하나) | AC-17108.2, AC-17103.5 |
| UI_GUIDE '하지 마라' "숫자 순환" | 금지 → 머리말 숫자 하나만 0에서 마지막 값까지 한 번 세기(`CountUp`, 700ms, 줄이기면 없음, 읽기 프로그램은 마지막 값만) | AC-17108.4, AC-17108.5 |
| ADR-019 · 프로젝트 `CLAUDE.md` 스타일링 줄 · precheck AC-034.5(그 줄 핀) | 토큰은 `:root` 한 곳 → `:root`(어두운) + `[data-paper]` · 인쇄 `:root`(밝은) 세 블록, 이름 모음은 시험이 묶음 | AC-17102.1, AC-17102.2, AC-17103.6 |
| b2b-redesign AC-202.1 | layer 밖 `:root`는 하나(+ 통계 휴대폰 값) → 그에 더해 인쇄 `:root` 하나와 `[data-paper]` · `[data-cal-root]` 블록 | AC-17102.1, AC-17102.2, AC-17101.4 |
| b2b-redesign AC-202.2 · first90 AC-4416.1 | 색 이름은 지금 토큰 전부 → 새 토큰 이름 더함, `--radius-card`는 `--r-card`를 가리킴 | AC-17101.2 |
| b2b-redesign AC-202.3 | 색 글자는 토큰 블록에만 → 토큰 블록이 넷(`:root` · `[data-paper]` · 인쇄 · `[data-cal-root]`) | AC-17103.1, AC-17118.3 |
| b2b-redesign AC-202.4 | 그라데이션 · 흐림 없음, 그림자는 `--elev-float`(+ 통계 카드)뿐, body 바탕 `surface` → 정한 장식 선택자 안에만, 그림자 토큰에 `--elev-glow`, body 바탕 `canvas` | AC-17101.3, AC-17103.1, AC-17103.2 |
| b2b-redesign AC-204.1 | 기본 단추 `bg-accent text-surface hover:bg-accent-strong`, 보조 `bg-surface hover:bg-canvas` → `bg-action text-on-action hover:bg-action-hover hover:shadow-glow`, 보조 `bg-raised hover:border-accent-rim`, 새 `dangerSolid` | AC-17106.1 |
| b2b-redesign AC-204.5 · AC-204.6 | 그림자는 떠 있는 층에만, 모서리 control · float → 초점 · 기본 단추 올림에 `shadow-glow`, 모서리에 `rounded-card` | AC-17103.3, AC-17106.2, AC-17106.3 |
| b2b-redesign AC-221.1 | 옛 별칭 `--radius-card`는 control → 새 `--r-card`(11px) | AC-17106.4 |
| b2b-redesign AC-205.8 | 차트 폴더에 움직임 없음 → 실선 주 선(`path` · `polyline`)의 `data-draw` 표시 하나만 허용(움직임 자체는 globals.css) | AC-17109.1, AC-17109.3 |
| b2b-redesign AC-212.1 · ui-90 AC-420.x(랜딩) | 랜딩이 쓰는 토큰 목록 → `--action` · `--action-hover` · `--on-action` · `--raised` 더함 | AC-17111.2 |
| ui-90 AC-404.1(`tabFrame.test` · `viewShell.test`의 `main` class 핀) | 앱 뿌리 · `main`은 `bg-surface`, `bg-canvas` 없음 → `bg-canvas`, 카드 · 패널이 `bg-surface` | AC-17107.1 |
| ui-90 AC-405.3 | 불러오기 줄은 탭 줄 맨 아래 2px `accent` → 창 맨 위 3px 그라데이션(`data-loadbar`), 차오름 · 사라짐은 그대로 | AC-17107.4 |
| tab-frame AC-313.2 · auth-live AC-004.3 · bit-dashboard AC-601.17 · first90 AC-4417.1 · login-numbers AC-9805.3 | 움직이는 것은 비트 읽는 표시 · 통계 화면 · 로그인 숫자 슬라이드쇼뿐 → 그에 더해 `ui-*` 여섯과 탭 밑줄 전환(모두 줄이기면 꺼짐) | AC-17104.1, AC-17104.2 |
| first90 AC-4411.1 · AC-4416.1(값) · stats-board AC-10048.1 | 통계 화면 st-* · 원장님 색 열둘은 시안 밝은 값 → 어두운 값(밝은 값은 울타리 안) | AC-17101.1 |
| google-link AC-8503.1 | 예약 글자색 `-on`은 검정 · 흰, 옅은 바탕 `cal-*-soft` 없음 → `-on`은 모두 `var(--ink)`, `cal-*-soft` 열둘 더함, 칸은 옅은 바탕 + 색 테두리 | AC-17101.4, AC-17110.1, AC-17110.2 |
| google-link(직원 · 지도 토큰 '옛 예약 색 값 그대로') · 휴가 칩 | `--leave-*` · `--staff-dot` · `--map-other*`는 옛 값, 구글 휴가 칩은 진한 색 바탕 → 어두운 값(밝은 값은 울타리 안), 휴가 칩은 옅은 바탕 + 색 테두리 | AC-17101.1, AC-17110.2 |
| google-link 인라인 색(`forms/ColorChips` 시험의 사용자 색 RGB) | 인라인 색 규칙 없음 → 소스 글자는 `var`만, 사용자 · 구글 · 병원 색 값은 지나감(그 시험은 그대로 통과) | AC-17110.4, AC-17118.3 |
| dashboard notices(점검 규칙 노랑 띠) | 굵은 글 "점검 규칙 확인 필요" + 본문 + [글 보기] → Q 띠 질문 · 칩 "직접 확인 필요" · 같은 본문 · [글 보기] | AC-17112.4 |
| tab-frame AC-307.6 · dashboard-ux AC-2705.1(`dashboard/page.test`의 "h1은 '대시보드' 하나" · "h1에 '환자' 없음") | h1 = "대시보드" → h1 = 숫자 머리말 "오늘 환자는 N명이에요.", "대시보드"는 eyebrow. 원장님 보고 문장이 h1이 아님은 그대로(보고 문장 글로 확인) | AC-17112.1 |
| 통계 · 청구 `h1` 글(stats-board AC-10025.1 e2e "통계" 제목 · 청구 `page.test`의 h1 "청구") | "통계" · "청구" → 숫자 머리말 · 단계 이름(숫자가 없으면 옛 "통계", 건수만 보기 · 열 수 없음 화면은 옛 글) | AC-17113.1, AC-17113.3, AC-17115.1, AC-17115.5 |
| auth-live AC-006.5 · ui-90 AC-413.1(열 수 없음 h1 class) | `text-heading-m md:text-heading` → `PageHeadline` page(`text-display-m`), 글은 그대로 | AC-17115.5 |
| 로그인 개인정보 칸 | 굵은 줄 + 설명 줄 → Q 띠 질문(새) + 옛 두 줄 그대로 | AC-17116.2 |
