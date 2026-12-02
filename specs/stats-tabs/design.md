# 설계: 통계 탭 나눠 보기 (stats-tabs)

> 시안 `docs/mockups/stats-tabs/index.html`(2판) · `notes.md`. 화면 글은 requirements.md에 적은 그대로다.
> 저장 모양 · Worker · 도우미 · 확장 · SQL은 바뀌지 않는다. 바뀌는 것은 통계 화면 틀(`StatsScreen`) · 카드 묶음(`StatsSections`) · 칸 부품 몇 개의 빈 글/단추뿐이다.

## 개요
- 지금 통계 화면은 카드 여덟을 한 줄로 길게 그리고 바로가기 띠(`StatsToc`)가 그 자리로 굴러 간다. 이것을 **탭 아홉**(원장님별 새로)으로 바꾼다. 카드는 지금처럼 모두 그려 두고 고른 탭의 패널만 보인다(`hidden`). 그래서 열어 둔 [자세히]·처방 줄 같은 칸 안 상태는 탭을 오가도 남고, 기간을 바꿔도 지금처럼 남는다.
- 맨 위 불러오기 띠 + 기간 줄 둘을 **기간 카드 하나**(`PeriodCard`)로 합치고 띠 왼쪽 자료 글은 **상태 한 줄**(`StatusLine`)로 옮긴다.
- 비트 전용 칸의 한 줄 안내는 **빈 자리 상자**(`BitEmpty`)가 되고, 상자 단추는 기간 카드 [이 기간 불러오기]와 같은 일을 한다(문맥 `BitLoadContext`로 받는다).
- 규칙(탭 목록 · 점 · 요약에서 갈 탭 · 원장님별 탭 상태 · 상태 한 줄 글)은 순수 모듈 `tabs/statsTabs.ts` 한 곳에 두어 단위 시험한다. 부품은 계산된 값만 그린다.

## 구성 요소 / 인터페이스

### 1. 순수 규칙 `src/components/stats/tabs/statsTabs.ts` (TASK-1)
React·저장소·네트워크 없음. 타입만 기존 모듈에서 가져온다.
```ts
import type { Alert } from '@/lib/analytics/alerts'
import type { BridgeState } from '@/types/bridge'
import type { DateRange } from '@/types/dates'
import type { BitSectionsShown } from '../sections/PatientMixSection'
import type { SavedLatest } from '../useStatsData'
import type { StatsRange } from '../view'

export type StatsTabId = 'summary' | 'patients' | 'revenue' | 'sunap' | 'calendar' | 'rx' | 'ops' | 'doctors' | 'report'
export type StatsTab = { id: StatsTabId; name: string; bitDot: boolean } // bitDot = 점 후보(환자·처방·진료 운영·원장님별)
export const STATS_TABS: readonly StatsTab[]            // AC-9101.1 차례
export const CARD_IDS: Record<StatsTabId, string>        // 탭 첫 카드 id: 지금 TOC id + 'stats-doctors'
export const goText = (id: StatsTabId) => `${이름} 탭에서 보기`

export function needsLoad(bit: BitSectionsShown): boolean           // null 또는 { kind: 'none' }
export function showDots(bit: BitSectionsShown, loadable: boolean): boolean // AC-9108.1·9108.4

export type TabJump = { tab: StatsTabId; inner?: string }            // inner = 카드 안 탭 이름
export const SUMMARY_JUMPS: { patients: TabJump; total: TabJump; perVisit: TabJump } // AC-9107.1·9107.2
export function alertJump(alert: Pick<Alert, 'kind' | 'name'>): TabJump              // AC-9107.3

export type DoctorsTab = { kind: 'waiting' } | { kind: 'note'; note: BitNote } | { kind: 'single' } | { kind: 'ready' }
export function doctorsTab(bit: BitSectionsShown): DoctorsTab        // bitState + doctors.kind (AC-9103.5·9103.6)

// 상태 한 줄 (REQ-9106)
export type StatusTone = 'ok' | 'part' | 'none'
export type StatusItem = { tone: StatusTone; name: string; main: string; rest: string }
export type Cover = { kind: 'all' } | { kind: 'part'; days: number; covered: number } | { kind: 'none' } | { kind: 'empty' }
export function coverOf(range: StatsRange, covered: readonly DateRange[], lastDay: string, saved: boolean): Cover
export function savedItem(a: { cover: Cover; latest: SavedLatest; justSaved: boolean; unsaved: boolean; notSaved: boolean; canLoad: boolean }): StatusItem
export function bitItem(a: { bit: BitSectionsShown; loading: boolean; bridge: BridgeState; loadedAt: string | null }): StatusItem
export function stampOf(at: string): string // "11월 13일 18:42"(한국 시간) — 지금 StatsScreen.stampOf를 옮김
```
- `BitNote`는 이 모듈의 `{ title: string; text: string; load: boolean }`이다(TASK-1이 TASK-6을 기다리지 않게). `doctorsTab`은 지금 `bitState`의 note(`{title,text}`)에 `load = needsLoad(bit)`를 붙인다(글은 `bitState`가 정해서 TASK-6이 글을 바꾸면 따라온다).
- 날 수 셈은 `lib/analytics/dates.ts`(`eachDay`·`compareYmd`)만 쓴다.

### 2. 탭 줄 `src/components/stats/tabs/StatsTabBar.tsx` (TASK-2)
```tsx
export type TabItem = { id: string; name: string; dot: boolean }
export const tabDomId = (id: string) => `stats-tab-${id}`
export const panelDomId = (id: string) => `stats-panel-${id}`
export function StatsTabBar(props: { tabs: readonly TabItem[]; current: string; onSelect(id: string): void }): JSX.Element
export function StatsTabPanel(props: { id: string; current: string; children: ReactNode }): JSX.Element
```
- `StatsTabBar` = 높이 0 자리표(원래 위끝) + `nav`(이름 `통계 나눠 보기`, 모양은 지금 `StatsToc` NAV 클래스 그대로) + `role="tablist"`. 탭은 `button role="tab"`, 로빙 tabindex, ← → Home End(돌기), 점 있는 탭은 `title`·숨은 글, 점이 하나라도 있으면 오른쪽 풀이.
- 고를 때(누름·키) `onSelect` 뒤 AC-9101.6: `y = 자리표.top + scrollY + parseFloat(getComputedStyle(nav).marginTop) − parseFloat(getComputedStyle(nav).top)`, `scrollY > y`면 `scrollTo({ top: y })`. 자리표는 `nav` 위 여백(`mt-5` = 20px, 좁은 화면 `mt-4`) 바깥 위에 있어서 여백을 더한다(시안 `anchor + 20 − 102`).
- 순수 모듈을 import하지 않는다(타입은 `TabItem` 구조로 맞음).
- `sections/parts.tsx`: `StatsCard` 제목 h2에 `tabIndex={-1}` + `focus:outline-none`(AC-9102.4). `TOC_SCROLL`은 탭 줄 높이가 띠와 같아(위아래 8 + 36 + 선 1) 그대로다.

### 3. 상태 한 줄 `src/components/stats/tabs/StatusLine.tsx` (TASK-3)
```tsx
type Item = { tone: 'ok' | 'part' | 'none'; name: string; main: string; rest: string }
export function StatusLine(props: { items: readonly Item[]; fileNote?: string | null }): JSX.Element | null
```
- 그림 셋(`Icon` 또는 안쪽 SVG) + `<b>{name}</b>{main}<span class="muted">{rest}</span>`. 칸은 `flex-wrap`(넓으면 한 줄). items가 비면 null.

### 4. 빈 자리 `src/components/stats/sections/BitEmpty.tsx` (TASK-4)
```tsx
export type BitLoad = { onLoad(): void; busy: boolean; loading: boolean } | null
export const BitLoadContext: React.Context<BitLoad>     // 기본 null = 단추 없음
export function BitEmpty(props: { title: string; text: string; load?: boolean; compact?: boolean }): JSX.Element
```
- 단추는 `load && context !== null`일 때만. `busy`면 `aria-disabled`·누름 무시, `loading`이면 글 `불러오는 중`.
- 섹션 폴더 규칙(저장소·네트워크 없음) 그대로. `Icon name="monitor"`.

### 5. 기간 카드 `src/components/stats/PeriodCard.tsx` · `src/components/stats/LoadControls.tsx` (TASK-5)
```tsx
// PeriodCard.tsx
export function PeriodCard(props: {
  choice: StatsChoice; onChoose(choice: StatsChoice): void
  range: StatsRange; lastDay: string; todayDone: boolean
  load?: ReactNode   // 둘째 줄 오른쪽(LoadControls). 없으면 없음(보는 중·의사랑)
  hints?: ReactNode  // 셋째 줄(LoadHints). 없으면 없음
  onFiles?(files: File[]): void // 카드 전체 끌어다 놓기. 없으면 받지 않음
}): JSX.Element
// 지금 StatsScreen의 PERIODS 빠른 단추 · RangeText · rangeSuffix · compareText를 이 파일로 옮긴다(글 그대로)

// LoadControls.tsx
type LoadProps = {
  state: BridgeState; helloError: string | null; today: string; range: StatsRange
  job: StatsJob | null; closeToday: boolean; onCloseToday(on: boolean): void
  onLoad(span: LoadSpan): void; onFiles(files: File[]): void; onRetry(): void
}
export function LoadControls(props: LoadProps): JSX.Element  // ready: 체크 · [이 기간 불러오기] · [더 불러오기 ▾] / 아니면 연결 안내 + [더 불러오기 ▾](파일만)
export function LoadHints(props: { today: string; range: StatsRange; closeToday: boolean }): JSX.Element // loadHint('view') + 오늘 진료 끝 글
export function WorkingLine(props: { job: StatsJob | null; progress: string | null }): JSX.Element | null
```
- 연결 안내(`Message` · `ConnectionStopped` · NO_BIT_LINE 새 글)는 `LoadControls.tsx`에 새로 둔다. 지금 `SourcePicker.tsx`는 Phase 3까지 그대로 두어 화면이 깨지지 않게 하고, TASK-12가 `SourcePicker` 부품·옛 글을 지우고 파일 읽기(`readFiles` · `fileCovered` · 타입)만 남긴다.
- `closeToday`는 화면 상태로 올린다(빈 자리 단추도 같은 값을 쓰려고).
- 판: `div`(`id` = `aria-controls`), 밖 `mousedown`·Esc로 닫힘, Esc면 단추로 초점. 열었는지는 부품 상태에만.
- 파일 칸: `<input type="file" multiple hidden accept=".xlsx,.xls,.csv">`(지금 `SourcePicker`와 같은 모양) 하나를 `LoadControls`가 판 **밖**에 늘 그린다. 판이 닫혀 있어도 DOM에 있고(연결 상태와 상관없이, `LoadControls`가 그려지는 동안 늘 하나), 판 안 [파일 고르기]는 그 input의 `click()`만 부른다. 그래서 E2E의 `page.locator('input[type="file"]').setInputFiles(…)`는 판을 열지 않고 그대로 된다. 통계 화면에 `input[type="file"]`는 이것 하나다(의사랑·보는 중은 `LoadControls`가 없다).
- `PeriodPicker`에 `caption?: boolean`(기본 true). false면 이름 `기간 골라 보기` 글과 그 바깥 `role="group"`을 그리지 않는다(통계만 false, 대시보드 그대로).

### 6. 칸 부품 바뀜 (Phase 2)
| 파일 | 바뀜 | TASK |
|---|---|---|
| `sections/PatientMixSection.tsx` | `bitState` note에 `load`(NOT_HERE·NOT_LOADED만 true), NOT_LOADED 설명 새 글, `BitNoteSection` = `Section` + `BitEmpty`. `export type BitNote` | 6 |
| `sections/DoctorsSection.tsx` | 제목 `원장님별 환자·매출` | 6 |
| `sections/DoctorRxSection.tsx` | `onEditGroups?(): void` 주면 [묶음 고치기]가 그것을 부르는 글자 단추(안 주면 지금 링크). FOOT 새 글 | 6 |
| `sections/RxSection.tsx` | `RxTab.dot?: boolean`(점 + 숨은 글), `export const InnerPickContext = createContext<{ name: string; seq: number } \| null>(null)` — seq가 바뀌면 이름이 같은 탭을 고른다 | 7 |
| `sections/RxSplitSection.tsx` · `DropoffSection.tsx` | 안 불러옴·이 기간 없음(Dropoff는 옛 도우미도) → `BitEmpty`, NOT_LOADED_HOW 새 글. 글은 지금처럼 파일마다 자기 상수로 둔다(`bitState` 글을 빌려 쓰지 않아 TASK-6과 같은 때 일해도 시험이 흔들리지 않음) | 7 |
| `sections/RxPickOnce.tsx` | MISSING 새 글 | 7 |
| `sections/PatientValueSection.tsx` | `null` → NOT_HERE 상자, `none` → NOT_LOADED 상자 | 8 |
| `sections/RevenueSection.tsx` · `revenueView.ts` | OLD_HELPER_REST · TREAT_NONE 새 글 | 8 |
| `sections/SunapSection.tsx` | Block 전환 note → `BitEmpty compact`, 세 칸 아래 원장님 표 없앰, `onDoctors?(): void` 주면(의사랑 아님) 안내 줄 + 글자 단추. `export function SunapDoctors({ groups, bit }): JSX.Element \| null`(AC-9103.3·9103.4) | 9 |
| `components/sunap/DoctorTable.tsx` | `title?: string`(기본 `원장님별`) | 9 |
| `sections/SummaryCell.tsx` | `go?: { text: string; onGo(): void }` → 칸 전체 덮는 `button`(이름 `{label} {value}{unit}, {text}`) + `›`/올림 글 | 10 |
| `sections/PeriodSummary.tsx` · `RevenueSummary.tsx` | `onJump?(jump: TabJump): void` → 칸 `go`. HELPER_REST 새 글 | 10 |
| `sections/AlertsSection.tsx` | 늘 칸(읽는 중 제목만 · `null` → 새 한 줄 + 풀이), `onJump?` 주면 줄이 단추(`alertJump`) | 10 |
| `sections/HolidaySection.tsx` | 읽는 중 제목만 · `null` → 새 한 줄 | 11 |
| `sections/ReportSection.tsx` | 보고 문장 BIT_ONLY 안내 → `BitEmpty`(금액 글, 의사랑은 지금 `UisNote`), `pastView?: boolean`(기본 false) 참이면 그 상자 설명이 AC-9104.2 (마) 글이고 `load={false}`(단추 없음), `MonthlyReportSection` 달 없음 → 새 한 줄 | 11 |

### 7. 화면 잇기 (Phase 3, TASK-12)
`StatsScreen.tsx`
- 상태 더함: `tab: StatsTabId`(처음 `'summary'`, 기억 안 함) · `closeToday`(LoadControls에서 올림) · `loadedAt: string | null`(keep 조각이 올 때 `clockOf(new Date())`) · `innerPick: { name; seq } | null` · `focusSeq`(요약 링크 뒤 제목 초점).
- `loadable = state === 'ready' && !useReadOnly() && !uis`. `BitLoadContext` 값 = loadable ? `{ onLoad: () => loadFromBit(closeToday, 'view'), busy: job !== null, loading: job === 'bit' }` : null.
- `jump(j)`: `setTab(j.tab)`, `j.inner`면 `setInnerPick({ name: j.inner, seq: +1 })`, 그린 뒤(effect) `#{CARD_IDS[tab]}` 제목 h2 `focus({ preventScroll: true })` + 카드 `scrollIntoView({ block: 'start' })`.
- 그리는 차례(AC-9105.10): `PeriodCard`(load = `<WriteOnly>` 안 `LoadControls`·`LoadHints`, 의사랑·보는 중 없음) → 의사랑 올리기 칸 → `WorkingLine` → `LoadRunBox` → `RevenueFailBox` → 오류 카드들 → `IncompleteCard` → `StatusLine`(items = `savedItem` + 비트 의원·보는 중 아님이면 `bitItem`) → 첫 안내 → `StatsTabBar`(`showSections || waiting`일 때만. tabs = `STATS_TABS` + 주지 않은 카드 빼기, dot = `t.bitDot && showDots(bit, loadable)`) → `{waiting && <StatsWaiting tab={tab} range={range} lastDay={lastDay} />}` → `<div hidden={!showSections}><StatsSections … /></div>`.
- 지우는 것: `SourcePicker` 부품 쓰기 · `SourceSummary`·`sourceLine`·`coverClause` · 빠른 단추·`RangeText`(→ PeriodCard) · `StatsToc` 쓰기.

`sections/StatsSections.tsx`
- props 더함: `tab: StatsTabId` · `onJump(j: TabJump): void` · `loadable: boolean`(이 기기에서 불러올 수 있음, StatsScreen의 `loadable` 그대로). 카드들을 `StatsTabPanel`로 탭마다 감싼다(차례·내용 AC-9102.1). 카드 id는 `CARD_IDS`(지금 `TOC_LINKS` id와 같음 + `stats-doctors`).
- 요약: `AlertsSection`을 늘(넓은 하루를 주면) 첫 카드로, `onJump` 넘김. `alertsShown`·`SectionAnchor`/`NoAnchor` 갈래는 없앤다.
- 진료 운영: `DoctorsSection`·`DoctorRxSection`을 빼고 옆 글 `언제 붐비는지`. 의사랑 줄은 두 칸.
- 원장님별 카드: `doctorsTab(bitShown)` → note면 `BitEmpty`, waiting이면 비움, single이면 한 줄, ready면 `DoctorsSection` → `SunapDoctors` → `DoctorRxSection(onEditGroups = () => onJump({ tab: 'rx', inner: '묶음별 추세' }))`. 의사랑이면 `UisNoteSection title="원장님별"`(옆 글 없음).
- 예약·전환: `SunapSection onDoctors={() => onJump({ tab: 'doctors' })}`.
- 처방 탭 점: `RxSection` 탭 `처방별 신환·재진`·`몇 번까지 받나`에 `dot = showDots(bit, loadable)`(loadable은 props로 받음).
- 보고: `ReportSection pastView={loadable && planLoad(today, input.range, 'view').past}`(AC-9104.2 (마), `today = todayOf(input.range)`).
- 기다리는 자리를 탭마다로 바꾼다:
  ```tsx
  export function StatsWaiting({ tab, range, lastDay }: { tab: StatsTabId; range: StatsRange; lastDay: string }): JSX.Element
  ```
  탭마다 AC-9101.8 카드(제목 · 옆 글 · `WaitingLine`)만 `STACK`으로 그린다. 카드에 id·`role="tabpanel"`이 없다. 병원 정보·`uis`를 받지 않는다(보고 카드는 `reportTitle()` 기본 호칭, 옆 글은 비트 의원 글).
- `SourcePicker.tsx`는 파일 읽기만 남기고, `StatsToc.tsx`는 그대로 둔다(관리자 비교 시험이 `TOC_LINKS`를 쓴다. 통계 화면은 더 쓰지 않음).

## 데이터 흐름
```
StatsScreen ─ useStatsData(choice) ─▶ input · covered · latest · saved ─▶ coverOf/savedItem ─┐
            ─ useStatsWorker ─▶ state · load/sections ─▶ bit(BitSectionsShown) ─▶ bitItem ──┼▶ StatusLine
            ─ closeToday · job ─▶ BitLoadContext ─▶ BitEmpty(칸마다)                          │
            ─ tab · innerPick ─▶ StatsTabBar(showDots) · StatsSections(tab, onJump) ◀────────┘
                                   └▶ StatsTabPanel × 9 ▶ 카드 ▶ 칸 (요약 칸·알림 줄 onJump → StatsScreen.jump)
```
- 비트 불러오기·나눠 읽기·매출 읽기·저장은 지금 `loadFromBit(closeToday, span)` 그대로다. 바뀐 것은 부르는 곳(기간 카드 단추 · 판 항목 · 빈 자리 단추)뿐이다.

## 결정과 트레이드오프
- **모든 카드를 그려 두고 `hidden`**: 지금도 모든 카드를 그리므로 계산량은 같다. 탭을 오가도 칸 안 상태가 남는다. 숨은 패널의 그래프는 크기를 못 잴 수 있어 처음 보일 때 다시 잰다(지금 `[자세히]` 펼침과 같은 길).
- **문맥 둘(BitLoadContext · InnerPickContext)**: 빈 자리 단추·카드 안 탭 고르기를 칸 파일마다 props로 내리지 않으려고. 기본값 null이면 지금과 같다(관리자 비교 화면 등 다른 곳에 영향 없음).
- **요약 링크 · [묶음 고치기] · 예약·전환 안내는 props 콜백**: 그 칸만 쓰고 시험에서 주고 안 주고로 둘 다 본다.
- **원장님 한 분 판정은 `DoctorsSection`의 `single` 하나로**: `doctorStats`가 보는 진료의(접수 줄 전부 + 매출 줄)가 `doctorRx`(p ≥ 0 접수 줄)·`doctorBreakdown`(셈한 내원)의 상위집합이라, 이것이 한 분이면 나머지도 반드시 한 분이다.
- **원장님별 예약·전환 표는 깨끗이 옮김**: 필요한 값(`bit`의 `sunapDoctors`, `sunap.groups`)이 모두 `StatsSections`에 있다.
- **`SourcePicker`는 Phase 3에서 정리**: Phase 1·2 동안 화면이 깨지지 않게 새 부품(`LoadControls`)을 따로 만들고 옛것은 잇는 TASK가 지운다.
- **`StatsToc`는 남김**: 관리자 비교 시험(`CompareStats.test.tsx` AC-8016.4)이 `TOC_LINKS`를 카드 목록으로 쓴다. 원장님별을 그 목록에 넣으면 비교 화면이 바뀌므로 새 목록(`STATS_TABS`)을 따로 둔다.
- **탭 줄 파일 이름 `StatsTabBar.tsx`**: 처음 이름 `StatsTabs.tsx`는 같은 폴더의 `statsTabs.ts`와 대소문자만 달라, 대소문자를 가리지 않는 윈도우에서 `./StatsTabs`가 `statsTabs.ts`로 풀려 시험이 깨졌다(2026-12-02 Phase 1 합친 뒤). 그래서 탭 줄 파일과 그 시험의 이름만 바꾼다. 내보내는 이름(`StatsTabBar` · `StatsTabPanel` …)은 그대로다.
- **출처 이름 표 `SOURCE_NAME`은 `tabs/statsTabs.ts`로 옮김**: 상태 한 줄 글(`savedItem`)이 쓰므로 순수 규칙 모듈에 둔다. 이 표의 자리를 글자로 읽는 옛 시험 `src/lib/storage/stats.test.ts`(uisarang-upload AC-8808.7)는 뜻(`uisarang: '의사랑 엑셀'`) 그대로 읽는 파일만 `statsTabs.ts`로 바꾼다(TASK-12, 2026-12-02 마지막 전체 시험에서 찾음).
- **작업 세 단계**: 빈 자리 부품을 쓰는 칸이 여럿이라 한 단계로 나누면 파일이 겹치거나 부품이 없는 채로 일해야 한다. 1단계 = 서로 모르는 새 부품·순수 규칙, 2단계 = 칸 파일(서로 겹치지 않음), 3단계 = 화면 잇기.

## 기본값 (명세 검토에서 정함)
1. **알림 줄 단추 이름의 `{알림 글}`** = `alert.text` 그대로(줄에 보이는 이름 + 뒷글). 기간 글 `alert.range`는 넣지 않는다. 시안의 `신환 이번 주 38명, 환자 탭에서 보기`는 줄인 예시였고, 실제 이름은 `신환 · 이번 주 38명, 지난 4주 평균 30명보다 27% 많아요, 환자 탭에서 보기` 모양이다(AC-9107.3).
2. **지난 기간을 볼 때 보고 문장 상자**: 지난 기간 계획으로 불러오면 보고 문장 숫자를 바꾸지 않으므로(stats-view-load AC-8902.2) 단추를 두면 눌러도 상자가 그대로 남는다. 그래서 그때(이 기기에서 불러올 수 있고 `planLoad(today, range, 'view').past`)는 단추 없이 설명만 바꾼다(AC-9104.2 (마)). 다른 불러오기(최근 기간으로 따로 읽기)는 만들지 않는다. 다른 빈 자리 상자는 지난 기간에도 단추가 있다(그 칸 숫자는 지난 기간 계획으로도 채워진다).
3. **기다리는 자리**: 고른 탭의 카드만, 그 탭이 다 그려졌을 때의 카드 제목으로 그린다(AC-9101.8). 요약은 넷(평소와 다른 것 · 환자 요약 · 매출 요약 · 이번 달 목표)을 늘 그린다(받은 카드가 없을 수 있는 시험 화면도 기다리는 동안은 넷).
4. **파일 칸**: 숨은 `input[type="file"]`은 판이 닫혀도 DOM에 있다(§5).
5. **탭 줄 붙는 자리 식**: `nav` 위 여백을 더한다(§2, 시안 `anchor + 20 − 102`).
- 시안에 없는 새 화면 글은 AC-9104.2 (마) 한 줄 `지난 기간을 볼 때는 불러와도 보고 문장이 바뀌지 않아요. 최근 기간을 골라 불러오면 보여요.`뿐이다.

## 위험 / 미해결 질문
- `StatsScreen.test.tsx`(3,400줄대)·`viewMode.test.tsx`·`UisStats.test.tsx`·`uisarang/placement.test.tsx`의 띠·[불러오기 설정]·[비트에서 불러오기] 시험을 새 모양으로 옮겨야 한다(TASK-12). 뜻은 지키고 찾는 이름만 바꾼다.
- 숨은 패널 안 차트가 크기 0으로 처음 그려질 수 있다 → 패널이 보일 때 그리는지 시험으로 확인(TASK-12).
- 상태 한 줄의 날 수는 덮은 기간(`covered`)을 보는 기간 끝(마지막 끝난 날)까지 센다. 파일 자료로 일부만 덮인 달도 일부로 보인다(뜻이 맞음).
- notes.md '물어볼 것' 1~4(칸 이름 · 예약·전환 안내 줄 · 월간 보고서 안 두 칸 · 이유 글 말투)는 기본값대로 간다. 사용자가 나중에 바꾸라면 글만 고친다.
