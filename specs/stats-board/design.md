# 설계: 통계 탭 관점별 정리 + 체크 보고서 + HTML·PDF + 새 항목

## 개요
- 카드 95개를 **항목 목록 하나**(registry)로 정하고, 통계 탭 · 보고 탭 · 받는 HTML이 모두 그 목록을 읽는다.
- 카드 하나 = (1) **모으기**(collect: 화면이 가진 여러 자료 → 그 탭의 합계 조각 slice, 합계만) → (2) **모델**(model: slice + 거르기 → 카드 모델 CardModel, 순수) → (3) **그리기**(BoardCard + Viz, 공용 React). 받는 HTML은 기간마다 slice만 담고, 같은 모델·그리기 코드를 묶은 보기 꾸러미(viewer bundle)로 그 자리에서 그린다 → 앱 화면과 파일이 같은 모양.
- 새로 세는 합계(웹+서버 28개 + 도우미 새 판 4개)는 **비트 PC Worker**가 환자 줄로 세고(`src/lib/analytics/board/<탭>.ts`, 환자 자료 구역), 저절로 올리기가 저장본 새 칸 `board`에 합계만 저장한다. 비트 PC가 아닌 곳은 그 저장본을 읽어 같은 slice를 만든다.
- 일을 나눠 맡기 쉽게 탭마다 파일 다섯 벌(셈 · 검사 · 모으기 · 모델 · 특수 부품)을 따로 둔다. Phase 1이 빈 자리 파일과 묶음 파일(index)을 만들고, Phase 2 탭 일꾼은 자기 탭 파일만 채운다.

## 파일 지도
```
src/types/statsBoard.ts                         공용 타입(아래 §1) — TASK-1
src/components/stats/board/
  registry.ts                                   항목 95 · 탭 · 묶음 · 틀 6 · 위 4칸 — TASK-1(90 · 95 지움은 TASK-22)
  collect/index.ts                              BoardSources · BoardData · collectAll — TASK-1
  collect/<탭>.ts                               탭 slice 타입 + collect<탭>() — 탭 TASK
  models/index.ts                               모델 묶음 MODELS — TASK-1
  models/<탭>.ts                                탭 모델 ModelMap — 탭 TASK
  custom/index.tsx                              특수 부품 묶음 CUSTOM — TASK-1
  custom/<탭>.tsx                               탭 특수 부품(편집·고르기 등) — 탭 TASK
  fixtures/<탭>.ts                              탭 시험 자료(지어낸 값) — 탭 TASK
  BoardCard.tsx · Delta.tsx · format.ts · viz/*  카드 틀 · 증감 · 그림 — TASK-6
  StatsBoard.tsx · BoardToc.tsx · GroupBlock.tsx · PeriodLine.tsx · RxBanner.tsx · pack.ts · fold.ts — TASK-8
  report/ReportTab.tsx · Checklist.tsx · Preview.tsx · templates.ts — TASK-9
  report/print.ts                               PDF(인쇄) — TASK-10 (TASK-1이 빈 자리)
  export/download.ts · html.ts · css.ts · viewer.tsx · ReportView.tsx · anim.ts — TASK-20 (download.ts는 TASK-1이 빈 자리)
  useBoardSources.ts                            화면 훅 → BoardSources — TASK-21
src/lib/analytics/board/index.ts · input.ts     BoardComputeInput · BoardTotals · computeBoard — TASK-1
src/lib/analytics/board/<탭>.ts                 탭 합계 셈(Worker 안) — 탭 TASK
src/lib/analytics/board/bodyParts.ts            상병 → 부위 표 — TASK-15(진료·처방)
src/lib/analytics/board/docKey.ts               원장님 열쇠 'd:' + 접수 원장님 코드(모든 탭 공용) — TASK-22
src/lib/payload/board/index.ts · <탭>.ts         board 몸 검사 — TASK-1 / 탭 TASK
src/workers/stats/board.ts                      Worker 일 'board' — TASK-7
src/lib/storage/boardTables.ts                  새 표 넷 · peer 함수 읽기·쓰기 — TASK-18
supabase/migrations/20261206000000_stats_board.sql — TASK-2
scripts/build-board-viewer.mjs → public/board-viewer.js(빌드 때 만듦, 커밋 안 함) — TASK-20
```
`<탭>` = summary · revenue · patients · retention · rx · people · ops (일곱).

## 1. 공용 타입 (`src/types/statsBoard.ts`, TASK-1이 이 모양 그대로)
```ts
export type BoardTabId = 'summary' | 'revenue' | 'patients' | 'retention' | 'rx' | 'people' | 'ops'
export type BoardViewId = BoardTabId | 'report'
export type ItemId = string                      // 'c1'~'c101' · 'c53a'~'c53d' · 'cRX'
export type ItemSize = 'S' | 'M' | 'L'
export type ItemStatus = 'a' | 'b저장' | 'b비트' | 'b' | 'c'
export type ItemSource = 'saved' | 'web' | 'server' | 'helper'   // 자료 출처 네 가지(notes 이름은 SOURCE_NAME)
export type PeriodKind = 'view' | 'year' | 'm12' | 'nextMonth' | 'week' | 'goalMonth' | 'lastMonthNew' | 'm6' | 'w5' | 'y3'
export type BoardItem = {
  id: ItemId; cat: string; tab: BoardTabId; group: string; title: string; size: ItemSize
  status: ItemStatus; source: ItemSource; rx: boolean; doc: boolean; bit: boolean
  period: PeriodKind; how: string; lowerIsBetter: boolean
}
export type BoardGroup = { id: string; tab: BoardTabId; name: string }
export type TemplateId = 'monthly' | 'weekly' | 'marketing' | 'sentence' | 'monthreport' | 'injweek'
export type BoardTemplate = { id: TemplateId; name: string; per: 'this' | 'last'; items: readonly ItemId[] }
export type SummaryCell = { name: string; item: ItemId; pick: string }   // 위 4칸: 어느 카드 모델의 어느 값
export type RxPick = { kind: 'all' } | { kind: 'group'; key: string } | { kind: 'code'; code: string }
export type BoardCtx = { doc: string | null; rx: RxPick; cmp: 'prev' | 'yoy' }
export type NumUnit = '건' | '명' | '원' | '만원' | '%' | '분' | '일' | '회' | '시간' | ''
export type Num = { value: number; unit: NumUnit; digits: 0 | 1 }
export type Delta = { abs: number; pct: number | null; unit: NumUnit; rate: boolean; better: 'up' | 'down' } | null
export type TableModel = { head: string[]; rows: (string | number | null)[][]; lefts: number[]; rowKeys?: string[]; children?: Record<string, (string | number | null)[][]> }
export type Viz =
  | { kind: 'spark'; values: (number | null)[]; partialLast: boolean }
  | { kind: 'bars'; labels: string[]; values: (number | null)[]; unit: NumUnit; partialLast: boolean; color?: string }
  | { kind: 'hbars'; rows: { label: string; value: number; text: string; max?: number }[] }
  | { kind: 'lines'; labels: string[]; series: { name: string; values: (number | null)[] }[]; unit: NumUnit }
  | { kind: 'stack'; labels: string[]; series: { name: string; values: number[] }[] }
  | { kind: 'donut'; parts: { name: string; value: number }[] }
  | { kind: 'heat'; rows: string[]; cols: string[]; cells: (number | null)[][]; unit: NumUnit }
  | { kind: 'table'; table: TableModel; sortable: boolean; expandable: boolean; clickRows: boolean }
  | { kind: 'progress'; rows: { label: string; value: number; goal: number; unit: NumUnit }[] }
  | { kind: 'waterfall'; steps: { label: string; value: number }[] }
  | { kind: 'stat4'; cells: { label: string; num: Num; delta: Delta }[] }
  | { kind: 'list'; rows: { dir: 'up' | 'down'; text: string; pct: number }[]; foot: string }
  | { kind: 'tabs'; tabs: { name: string; viz: Viz }[] }                 // 카드 안 탭(21 전체|신환 등)
  | { kind: 'custom'; key: string; data: unknown; fallback: TableModel } // 탭 특수 부품. 받는 HTML은 fallback 표
export type BoardNote = { title: string; text: string }
export type CardModel =
  | { kind: 'ok'; num: Num | null; phrase: string | null; delta: Delta; viz: Viz | null; alt: Viz | null; compare: string | null; table: TableModel; tags: string[] }
  | { kind: 'dim'; why: 'rx' | 'doc' }          // 거르기를 따를 수 없음 → 흐리게 + 꼬리표
  | { kind: 'empty'; note: BoardNote }           // 자료 없음 · 옛 도우미 · 의사랑
export type BoardPeriodKey = 'q7d' | 'q30d' | 'q90d' | 'q12m' | 'this' | 'last' | 'ytd' | `m${string}` | 'custom'
export type BoardPeriod = {
  key: BoardPeriodKey; name: string; range: { from: string; to: string }
  prev: { from: string; to: string } | null; prevName: string; yoy: { from: string; to: string } | null
  partial: boolean; savedAt: string | null; today: string
}
```
- `ModelFn = (data: BoardData, ctx: BoardCtx) => CardModel`, `ModelMap = Partial<Record<ItemId, ModelFn>>` (collect/index.ts에 둔다 — BoardData가 거기 있어서).
- 모델이 거르기를 못 따르면 `{ kind: 'dim' }`. 거르기가 'all'이면 dim을 내지 않는다.
- 위 4칸은 `SummaryCell.pick`(그 카드 모델 `num`이면 'num', stat4 칸이면 칸 이름)으로 모델 값을 다시 쓴다(숫자가 두 군데서 다르게 나오지 않게).

## 2. 모으기 (`collect/index.ts`, TASK-1)
```ts
export type BoardSources = {
  period: BoardPeriod
  totals: BoardTotals | null               // 이 기기 Worker 'board' 답 또는 저장본 board 줄(고른 열쇠)
  months: Partial<Record<string, BoardTotals>> // 'YYYY-MM' → 저장본 m 열쇠 board(12달 그림용), 이 기기면 비어도 됨
  bit: SnapshotBitBody | null              // 지금 비트 칸(섹션 답 ready 또는 저장본 bit)
  split: RxSplit | null; doctorRx: DoctorRxView | null; lines: DoctorLines | null
  wide: SnapshotWideBody | null; report: SavedReport | null
  days: SavedDays | null                   // 날마다 저장된 내원·신환·매출(지금 useWideDays · stats 저장소)
  revenue: RevenueInput | null             // 지금 revenueView 입력
  calendar: StatsCalendarShown | null; goals: StatsGoalsShown | null; sunap: StatsSunapShown | null
  rxGroups: readonly RxGroup[]; doctors: readonly { code: string; name: string }[]
  clinic: { name: string; emr: 'bit' | 'uisarang' | 'other'; hours: ClinicHours | null }
  staff: StaffMonth[] | null; schedule: WorkSchedule | null; inventory: InventoryCost[] | null
  server: { adCosts: AdCost[]; doctorGoals: DoctorGoal[]; groupGoals: GroupGoal[]; peers: PeerMedian[] | null }
  helper: { version: string | null; board: boolean }   // board = 0.18.0 이상
}
export type BoardSlices = { summary: SummarySlice; revenue: RevenueSlice; patients: PatientsSlice; retention: RetentionSlice; rx: RxSlice; people: PeopleSlice; ops: OpsSlice }
export type BoardData = { period: BoardPeriod; clinic: { name: string; doctors: { code: string; name: string }[]; groups: { key: string; name: string; codes: string[] }[] }; slices: BoardSlices; notes: { helperOld: boolean; uisarang: boolean } }
export function collectAll(src: BoardSources): BoardData   // 탭 collect 일곱을 부름
```
- 지금 없는 타입 이름(SavedDays · ClinicHours · StaffMonth · WorkSchedule · InventoryCost)은 TASK-1이 지금 훅·저장소가 주는 타입을 그대로 가리키게 맞춘다(새 모양을 만들지 않음). 새 표 타입(AdCost 등)은 TASK-1이 이 문서 §6 칸 그대로 `src/types/statsBoard.ts`에 둔다.
- **slice는 합계만**: 숫자 · 묶음/코드/원장님/시행자 이름·코드 · 'YYYY-MM' 또는 'M/D' 글. 차트번호 · 환자 이름 · 생년월일 · 주소 · 환자별 날짜 줄은 넣지 않는다(받는 HTML이 그대로 담으므로). 탭 TASK 시험이 slice JSON을 훑는다.
- slice 안 원장님·처방 나눔: 처방별 ○ 항목 값은 `byRx: { [groupKey | 'code:' + 코드]: V }`, 원장님별 ○ 값은 `byDoc: { ['d:' + 접수 원장님 코드]: V }`(모든 탭 같은 꼴, `src/lib/analytics/board/docKey.ts` 한 함수 — 숫자만 5자리 넘는 코드도 저장본 검사에 걸리지 않게), 둘 다 ○면 `byDocRx`. 모델이 ctx로 고른다(ctx.doc = 코드 → `docKey`). 원장님 목표는 이름 열쇠(§6), 원장님·치료사 탭의 원장님 표 줄은 지금 doctorStats처럼 이름 줄이다.

## 3. 새 합계 셈 (`src/lib/analytics/board/*`, 환자 자료 구역)
```ts
// input.ts (TASK-1)
export type BoardComputeInput = {
  range: DateRange; prev: DateRange | null; today: string
  rows: StatsRowsData                    // helperData가 받은 답(v3~v7). v7 열쇠는 extra 아래 optional
  groups: readonly RxGroupDef[]; codeNames: Record<string, string>
  appts: readonly BoardAppt[]            // 예약 탭 예약: { chart, day, staff, kind, state: 'came'|'noshow'|'cancel'|'change', made } (화면이 넘김, Worker 안에서만)
}
// index.ts (TASK-1)
export type BoardTotals = { v: 1; summary: SummaryTotals | null; revenue: RevenueTotals | null; patients: PatientsTotals | null; retention: RetentionTotals | null; rx: RxTotals | null; people: PeopleTotals | null; ops: OpsTotals | null }
export function computeBoard(input: BoardComputeInput): BoardTotals   // 탭마다 compute<탭>(input) → 던지면 그 탭 null
```
- 탭 합계 타입(`SummaryTotals` 등)과 `compute<탭>`은 `board/<탭>.ts`에 둔다. Phase 1 빈 자리는 `export type XTotals = Record<string, never>` · `computeX = () => null`.
- 저장본 m 열쇠마다 그 달 합계가 따로 있으므로, 12달 그림(35 · 36 · 46 · 77, 9는 매출 탭 저장 `revenue.monthCodes`)은 Worker가 12달을 한 번에 세지 않고 모델이 `months`를 읽는다. 이 기기 보기에서 months가 비면 그 그림만 `저장본이 쌓이면 보여요`가 아니라 지금 BitEmpty 글을 따른다.

## 4. 저장본 넓히기 (TASK-7)
- `src/types/snapshot.ts`: `SnapshotKey`에 `'ytd'`, `SnapshotPart`에 `'board'`, `SnapshotBoardBody = { v: 1; totals: BoardTotals }`.
- `src/lib/payload/validate.ts` `validateSnapshotRow`: board는 `validateBoardTotals`(payload/board/index.ts)를 부르고 크기 1,048,576바이트까지. 어느 문자열이든 숫자만 5자리 이상이면 거절.
- `src/components/stats/snapshot/forSave.ts`: `boardRow({ job, asOf, sig, totals })`. `spans.ts` `snapshotJobs(today, 'month')`에 ytd(1/1~지난달 말일, prev = 작년 같은 범위) 더함 — 1월이면 ytd 없음.
- `src/components/autoUpload/runUpload.ts`: 열쇠마다 섹션 답 다음 Worker `board` 일을 부르고 `boardRow`를 같이 저장. 예약(appts)은 `src/lib/storage/calendar.ts`의 지금 읽기 함수로 그 기간만 읽어 Worker에 넘긴다(서버로 다시 보내지 않음).
- `src/components/stats/snapshot/compose.ts`: board 줄 → `SnapshotReady.board`, m 열쇠 board 줄 → `months`.
- `src/workers/stats/board.ts` · `jobs.ts` · `stats.worker.ts` · `statsClient.ts` · `useStatsWorker.ts`: 일 이름 `'board'`, 입력 = 이미 받은 rows(그 기간) + groups + appts, 답 = BoardTotals.
- 저장 횟수: 열쇠마다 줄 하나 더(지금 bit · split · rx에 board). 시간 늘어남은 위험 2.
- 고른 기간 '올해 누적'(BoardPeriodKey `ytd`)은 저장본 `ytd` 열쇠로 읽는다. 지금 기간 → 열쇠 함수(`snapshot/spans.ts keyOfChoice` · `lib/snapshot/keys.ts`)가 ytd를 모르므로 TASK-21이 잇는다(1월이면 ytd 없음).

## 5. 도우미 0.18.0 · 답 v7 (TASK-5)
- `StatsSql.cs` 새 문장(Visits 글 뒤 SELECT, 모두 매개변수 SELECT 하나):
  - `SexRowsSql`: `SELECT p.PatientId,b.PbsSexTyp FROM Patients p LEFT JOIN dbo.PbsInf b ON b.PbsChtNum=p.PatientId` → 'M'/'F' 밖은 null(CalendarTargets.Sex 규칙).
  - `DxRowsSql`: `dbo.OicInf`를 접수 번호로 이어 `[PatientId, VisitDay, UPPER(RTRIM(OicElcCod)) 점 뺌, OicIcdPri='1'이면 1]`(지금 Bit/Sql.cs 상병 추세 문장과 같은 칸).
  - `NonPaysSql`: pays와 같은 수납 줄(FinanceRowStart… NativeRows) 머리를 `OrpNonAmt`로 바꿔 환자·날 합.
- `StatsRows.cs` `StatsExtraResult`에 `Sexes` · `Dx` · `NonPays`. `StatsPayload.cs` `Version = 7`, doses 뒤 이 차례로 쓴다.
- `src/workers/stats/helperData.ts`: `V7_KEYS = ['sexes','dx','nonPays']`, v7이면 v6 열쇠 + V7_KEYS 정확히. 칸 검사(차트번호는 진료 줄에 있는 것, 금액은 원 단위 정수). `StatsRowsExtra`에 optional 세 칸. 대기 시각(73)은 사용자 12-05 "대기시간빼자"로 뺐다 — `waits` · `waitSkips` 열쇠 · `WaitSql` · `StatsWaits` 없음.
- `src/lib/bridge/versions.ts`: `LATEST_HELPER = '0.18.0'`, `BOARD_HELPER = '0.18.0'`(이보다 낮으면 새 열쇠 카드는 '도우미를 업데이트하면 보여요', 다른 것은 막지 않음).
- 12 · 68은 사용자 12-05 "DB보는건 그냥빼"로 뺐다 — `unpaid` · `therapists` 열쇠 · bitCheck 탭 파일 없음.

## 6. 새 SQL (`supabase/migrations/20261206000000_stats_board.sql`, TASK-2)
- `stats_snapshots`: period_key 검사 `^(q7d|q30d|q90d|q12m|m(0[1-9]|1[0-2])|ytd|all)$`, part `('bit','split','rx','wide','report','board')`, 짝 검사 그대로, 몸 크기 case에 board 1,048,576. 제약은 이름으로 지우고 다시 만든다(두 번 실행 그대로).
- `stats_report_templates(hospital_id default my_hospital_id(), tpl text check (tpl in 6개), items text[] not null check (cardinality ≤ 100 and 모든 항목 모양), updated_at default now(), pk (hospital_id, tpl))`.
- `stats_ad_costs(hospital_id, month text 'YYYY-MM', amount bigint 0~100,000,000,000, pk (hospital_id, month))`.
- `stats_doctor_goals(hospital_id, month, doctor text 1~20자 = 원장님 이름(저장본 원장님 이름, TASK-18 설정 칸 열쇠), visits int, new_patients int, revenue bigint — stats_goals와 같은 범위, pk (hospital_id, month, doctor))`.
- `stats_group_goals(hospital_id, grp text 1~40자, weekly int 0~100,000, pk (hospital_id, grp))`.
- 네 표 모두: RLS 켬 → public·anon·authenticated 모두 revoke → authenticated에 select · insert/update(hospital_id·updated_at 빼고 칸만) · delete. 정책 = `my_hospital_id()` 내 병원 + 관리자 보는 중 읽기 + 보는 중 쓰기 막는 restrictive 정책(stats_snapshots와 같은 글자).
- `stats_peer_medians(p_key text) returns table(metric text, median numeric, n int)` security definer, search_path ''. 부르는 병원 = 보는 중이면 `admin_view_hospital_id()` 아니면 `my_hospital_id()`(null이면 42501). 다른 승인 병원의 같은 열쇠 board 줄 `body->'totals'->'summary'->'peer'`의 숫자 칸(visits · newPatients · revenuePerVisit · revisit30 · onceRate · perDay)마다 `percentile_disc(0.5)`와 n. n < 5면 0줄. 실행은 authenticated만.
- 붙이는 법: 운영자가 Supabase SQL Editor에 이 파일 전체를 붙여 한 번(사용자 OK 뒤). 웹 배포보다 먼저.

## 7. 부위 표 (`bodyParts.ts`, TASK-15) — 주상병 KCD 앞글자(점 뺌)
| 부위 | 코드 앞 |
|---|---|
| 목 | M50 · M542 · M531 · S13 · S12 |
| 어깨 | M75 · M1901 · M2551 · S43 · S42 |
| 팔꿈치 | M770 · M771 · M702 · M2552 · S53 |
| 손목·손 | G560 · M653 · M654 · M18 · M700 · S63 · S62 · S61 |
| 허리 | M51 · M543 · M544 · M545 · M480 · M431 · M533 · S33 · S32 |
| 엉덩이 | M16 · M2555 · M706 · M707 · S73 · S72 |
| 무릎 | M17 · M22 · M23 · M705 · M765 · M2556 · S83 · S82 |
| 발목·발 | M722 · M766 · M773 · M201 · M2557 · S93 · S92 |
| 기타 | 위 표에 없는 모든 주상병 |
- 긴 앞글자가 먼저 맞는다. 표 밖 주상병은 '기타'로 센다(부위 합 = 전체). 카드 차례는 위 표 차례(목→발, 기타 끝). 주상병 기준은 사용자 12-05 "주상병으로하자". 도우미는 내원마다 상병 코드를 그대로 주고(PC 메모리 안) 부위 묶기는 웹이 하므로, 표를 고칠 때는 웹만 바꾼다. 48 '기타' 줄 펼치기: 기타 코드별 환자 수 많은 차례 10개, 5명 미만은 `그 밖 N개 코드 · N명` 한 줄.

## 8. 화면 (TASK-6 · 8 · 9 · 21)
- `BoardCard({ item, model, mode: 'stats' | 'preview' | 'report', ctx, onCtx, onMenu })`: 제목 줄 단추는 절대 위치(`.acts`), 제목 줄 오른쪽 여백 = 단추 수 × 28px. 작은 카드 처방 고르기는 깔때기 단추.
- `Viz` 그림 높이: 작은 카드 48px, 중간 220px 안, 큰 카드는 그림마다. 집계 중 값은 빗금(SVG pattern) + 흐리게. 표 보기 머리 줄 고정, 첫 칸 왼쪽 맞춤(`lefts`).
- `Delta`: 하나만 남긴다. 옛 `stats/sections/parts.tsx DeltaText`와 `charts/DeltaText.tsx`는 TASK-21에서 쓰는 곳이 없으면 지운다.
- `StatsBoard({ view, onView, data: BoardData, items, renderCard, … })`: 탭 · 붙는 탭 줄 · 차례(1024px `lg` 기준, '시안과 다르게 정한 것' 16) · 묶음 · 접기(`fold.ts`: localStorage 'stats-board-fold' try/catch) · 위 4칸 · 처방 띠. 카드 그리기는 `renderCard(item, ctx)`로 받는다(카드 틀과 따로 만들 수 있게).
- 보고 탭: 고른 목록은 화면 상태(`useState`), 틀 저장만 `stats_report_templates`. 보고 탭 수 = 고른 수.
- 내 병원 저장본 보기(REQ-10006)의 빈 칸 · 상태 글은 `snapshot/viewTexts.ts`에서 고른다: 관리자 보는 중이면 지금 글('그 병원 비트 PC가 웹앱을 처음 여는 날 저장돼요'), 내 병원이면 '의원 비트 PC가 웹앱을 처음 여는 날 저장돼요' 꼴(TASK-21).
- 의사랑 의원 · 관리자 보는 중 · 비트 PC/아님 갈래는 BoardSources(clinic.emr · helper · totals 출처)로 모델이 정하고, 쓰기 단추는 `readOnly`면 그리지 않는다.

## 9. 받는 HTML (TASK-20)
- 보기 꾸러미: `scripts/build-board-viewer.mjs`가 esbuild(데브 의존성으로 고정 판)로 `src/components/stats/board/export/viewer.tsx`(React + models + BoardCard + Viz + ReportView)를 IIFE 하나로 묶어 `public/board-viewer.js`로 쓴다. `package.json` `prebuild`·`predev`가 부른다. 꾸러미에는 supabase · fetch · XMLHttpRequest · WebSocket · storage를 쓰는 모듈이 들어가지 않는다(시험이 글자를 훑음). 그래서 Supabase를 부르는 특수 부품(43 처방 골라 보기 `useRxPicks` · 85 목표 적기 · 요약 탭 custom 등 `custom/*`가 supabase · storage를 import하는 것)은 꾸러미의 CUSTOM에 넣지 않고 report 모드처럼 fallback 표로 그린다.
- 받기(`download.ts`): (1) 저장본 줄을 모든 열쇠로 읽고(이 기기에서 불러온 기간이 있으면 그것도) 기간마다 BoardSources → `collectAll` → BoardData[] (2) `fetch('/board-viewer.js')`(같은 출처) 글 (3) `css.ts`가 지금 문서의 같은 출처 스타일 규칙 글을 모음 + 움직임 CSS(`anim.ts`) (4) `html.ts`가 `<!doctype html>` 한 장에 `<style>` · `<script type="application/json" id="board-data">`(`</`는 `<\/`로) · `<script>`꾸러미를 넣음 (5) Blob으로 받기, 이름은 REQ-10022.1.
- 크기: 기간 최대 15개 × slice. 시험 자료(원장님 3 · 묶음 8 · 코드 40)로 5MB 이하를 시험한다.
- 움직임 클래스: `.gb`(막대 scaleY) · `.gw`(가로 scaleX) · `.gl`(선 stroke-dashoffset, pathLength 1) · `.gf`(나타남) · `.cnt`(숫자 오름, IntersectionObserver). `body.anim`일 때만, `prefers-reduced-motion`과 인쇄는 이 클래스만 끈다.

## 10. PDF (TASK-10)
- `printReport({ fileName, count })`: `document.title` 바꿈 → `body.classList.add('board-print')` → `window.print()` → 되돌림 → 알림.
- 인쇄 규칙은 `src/app/globals.css` `@layer utilities` 안 `body.board-print` 아래에 둔다(지금 시험이 `@media print` 글을 막음): 이름 있는 쪽 `@page board { size: A4 portrait; margin: 12mm }` · 카드 `break-inside: avoid` · 묶음 제목 `break-after: avoid` · 체크 목록 · 단추 숨김 · 넓은 표 `font-size: 9pt`. 미리 보기 표시는 `data-board-preview` · `data-board-card` · `data-board-group-title` · `data-board-noprint`(TASK-9 · 10).
- 지금 월간 보고서(`report/MonthlyReport.tsx`)의 인쇄 규칙은 `body:not(.board-print)`일 때만 걸리게 해 두 인쇄가 겹치지 않는다(TASK-21).

## 11. 합친 뒤 맞추기 (TASK-22)
- **90 · 95 지움**: registry 항목 · 주간 회의 틀(8개) · 모델(`models/summary.ts` c90 · `models/ops.ts` c95)과 이 둘만 쓰던 셈 · 검사 칸 · 시험 자료를 지운다. 운영·예약 위 4칸 둘째는 `{ name: '예약 안 옴률 ({month})', item: 'c93', pick: '안 옴률' }` — c93 모델이 stat4 `alt`(칸: 예약 · 취소율 · 변경율 · 안 옴률, 마지막 다 찬 달)를 낸다.
- **registry 고침**: 27 `lowerIsBetter`(flags 'l'), [?] 글 6 · 22 · 53a · 55는 notes.md 글.
- **원장님 열쇠**: `docKey(code) = 'd:' + code`를 `docKey.ts`로 옮기고(재방문·이탈 탭이 지금 export) 모든 탭 셈 · 검사 · 모델이 쓴다. 숫자만 5자리 넘는 코드를 빼던 갈래(요약 · 운영·예약)는 빼지 않는다.
- **금지 열쇠**: 환자 탭 tiers `rows` 등 jobs 검사에 걸리는 합계 칸 이름을 바꾼다(검사 · 모델 · 특수 부품 · 시험 자료 같이). `visits`는 AC-10026.2대로.
- **모으기 튼튼히**: `collectAll`은 탭 collect를 하나씩 감싸 던지면 그 탭 slice를 빈 값으로 두고, `collectPatients`는 `bit.mix`가 없으면 mix 칸만 null로 둔다. 원장님·치료사 시험 자료는 빠진 칸을 채운다.
- **1회 신환 한 정의**: 요약 탭 1회 신환(`peer.onceRate` 포함)을 32와 같은 셈(첫 내원 뒤 다음 달 말까지 다시 안 옴)으로 맞춘다.

## 12. 검토 고침 (TASK-23)
- **배포**: `.vercelignore`의 `scripts/` 바로 아래에 `!scripts/build-board-viewer.mjs`. Vercel 빌드의 `prebuild`가 이 스크립트로 `public/board-viewer.js`를 만든다. 배포 뒤 `/board-viewer.js` 200을 본다.
- **HTML 받기 연결**: `StatsScreen`이 `useEffect`로 `setExportSource(async () => ({ periods, codeNames }))`를 걸고 정리 때 `setExportSource(null)`. periods = 저장본 q30d · m01~m12 · ytd(+직접 보고 기간)마다 `useBoardSources`와 같은 길로 만든 BoardSources.
- **비트 PC 저장본 돌아가기**: `snapOn`과 별개로 m01~m12 board 줄 읽기(`readSnapshots`의 12달 board 요청)를 비트 PC에서도 켠다. `useBoardSources`는 Worker 답이 null이면 그 기간 저장본 합계(`snap.key.board`)를 totals로 쓰고 출처를 저장본으로 둔다. ReportPane도 같은 돌아가기.
- **onJump**: `CardHooks.onJump`를 `renderCard` → `BoardCard` → `CustomProps.onJump`로 넘기고 `custom/summary.tsx` Alerts 줄 누르기가 부른다.
- **원장님 이름**: `useBoardSources`의 원장님 목록은 비트 칸 `doctors`(코드 → 이름)를 먼저, 없으면 저장본 원장님 표 이름, 없으면 `docLabel`.
- **기간 줄 불러오기**: `PeriodLine`의 `canLoad`(비트 PC · 도우미 준비) · `loading` · `onLoad`를 `StatsScreen`의 지금 `loadFromBit(closeToday, 'view')` 길에 잇고, `planLoad`의 'view'는 고른 board 기간(+비교 기간)을 덮는다. 지금 불러오기 줄은 남긴다.
- **옛 칸 지우기**: `StatsToc.tsx` · `sections/StatsSections.tsx` · `PeriodCard.tsx`(앱 코드 부름 0)와 그 시험. 그것을 거쳐 그리던 시험은 칸 부품을 바로 그린다.
- **ReportPane 예약**: board 요청에 `toBoardAppts(listAppts(그 기간 + 비교 기간))`.
- **자동 올리기**: 예약 읽기 실패면 `appts: []`로 board를 센다.
- **도우미 주석**: `StatsRows.cs` Diagnoses 주석을 지금 DxRowsSql(SQL에서 `UPPER(RTRIM())`, C#에서 점 빼기 · 합치기)과 맞춘다(SQL은 그대로).
- **화면 규칙**: `custom/revenue.tsx` `overflow-clip`, `BoardToc.tsx` `lg:`.

## 13. 보고 다른 달 (TASK-24)
- **상태**: `templates.ts` `ReportPer`에 `'month'`를 더하고 `ReportState`에 `month: string | null`('YYYY-MM', per = 'month'일 때)을 둔다. 틀 고르기(`chooseTemplate`)는 지금처럼 틀의 per(this · last)로 돌리고 `month: null`로 둔다.
- **고르기 칸**: `ReportTab`이 받는 새 칸 `savedMonths: readonly string[]`(StatsScreen의 `snapMonths` 열쇠, board가 있는 달)로 옵션을 만든다. 달 목록 = `addMonths(monthOf(today), -2)`부터 -11까지 10달. 없는 달은 `disabled` + ` · 저장 안 됨`. 모양은 지금 `ds` 고르기(`select`)이고, 고른 동안은 지금 SEG_ON과 같은 색(accent)으로 눌린 모양.
- **기간**: `StatsScreen` `ReportPane`의 `pickKey`가 per = 'month'이면 `m{YYYY-MM}` 열쇠를 만들어 `PeriodPick { key: 'm…' }`로 넘긴다. `boardPeriod` · `statsChoiceOf`는 이미 m 열쇠를 안다(그 달 일별). `savedMonth = months[month]`, 매출은 `useStatsRevenue(range)` 그대로.
- **받기**: 파일 이름은 `filePeriod(false, period.range)` = 그 달. HTML은 지금처럼 `downloadHtml({ period })`.
- 시안: `docs/mockups/stats-board/index.html?s=report&per=2026-10`.

## 14. 매출 증감 원인 그림 (TASK-25)
- `viz/Charts.tsx`의 `WaterfallChart`를 가로 막대(가운데 줄 기준)로 바꾼다. Viz 모양(`{ kind: 'waterfall', steps }`)과 카드 7 모델은 그대로라 표로 보기 · 받는 HTML · 미리 보기가 같이 바뀐다.
- 줄 = steps[1 … n−2] + 합계(그 합). 이름 칸 84px · 숫자 칸 104px · 줄 34px, 막대 높이 16px · 모서리 3px. 색은 지금 `text-positive` · `text-negative`.
- 숫자 글은 `format.ts` `fmtMan`(만 원 값)과 `fmtNumber`(만 원 아래)로 만든다.
- 막대는 `gw` 클래스 + 그 rect에 `transform-box: fill-box` · `transform-origin`(오른쪽 막대 0% 50%, 왼쪽 막대 100% 50%)을 둔다(받은 HTML 움직임 CSS는 그대로).
- 시안: `docs/mockups/stats-board/index.html?s=revenue&wf=down`.

## 15. 카드 안 나눠 보기 칸 (TASK-25)
- `types/statsBoard.ts` Viz `tabs`의 칸에 `note?: string`을 더한다(다른 카드는 안 씀 — 지금 그대로).
- `viz/Viz.tsx` `Tabs`: 한 덩어리 칸(`TAB_GROUP` inline-flex · border-l) 대신 `flex flex-wrap gap-2` 안에 칸마다 `rounded-control border` 단추, `whitespace-nowrap`. 고른 칸 = `ds.segment.on` 색 + accent 테두리. 고른 칸의 `note`는 그림 아래 `mt-3 text-small text-st-muted`.
- `models/retention.ts` c31: 칸이 여럿이면 칸마다 note를 만들고, 머리 글은 `atLeast[drop−1] − atLeast[drop]` 몫이 가장 큰 묶음으로, compare는 비운다.
- 시안: `docs/mockups/stats-board/tabs-wrap.html`.

## 16. 마우스 대면 숫자 · 뜻 (TASK-26)
- 브라우저 기본 글 상자를 쓴다(SVG `<title>` 자식 · HTML `title` 칸). 스크립트 · 새 상자 부품 없이 앱 화면 · 받은 HTML(같은 React 부품)에서 같이 뜬다. 뜨는 데 0.5초쯤 걸리고 모양은 브라우저가 정한다(시안 상자는 흉내).
- 새 파일 `src/components/stats/board/glossary.ts`: `GLOSSARY`(낱말 → 뜻, AC-10031.2 글 그대로) · `termTip(text, local?)`(뒤 ` (…)` 뺀 글이 local 또는 목록에 있으면 `{낱말}: {뜻}`, 없으면 null). 순수 모듈.
- `viz/Charts.tsx`: 막대 · 쌓은 막대 · 폭포(가로 막대) · 도넛 조각에 `<title>`, 여러 줄 선 · spark는 x마다 투명 세로 rect(`fill="transparent"`, 포인터 받음)에 `<title>`. 범례 이름은 `termTip`. 카드 7 줄 이름은 local 뜻(AC-10031.3).
- `viz/Blocks.tsx`: 가로 막대 · 순위 줄 · 색칸 · 네 칸 이름에 `title`. `viz/Table.tsx`: 표 머리 칸에 `termTip`.
- 밑줄: `underline decoration-dotted underline-offset-2 cursor-help`(화면 규칙 시험이 허용하는 클래스로).
- 시안: `docs/mockups/stats-board/hover-tips.html`.

## 17. 치료사 묶음 빼기 (TASK-27)
- `registry.ts`: 탭 `people` 이름 `원장님`, 묶음 d3 · 카드 c61~c67 지움, `SUMMARY_CELLS.people` = c50 doc1~doc4, 주간 회의 틀에서 c61 · c64 뺌.
- `SummaryRow.tsx`: 칸 pick이 `docN`이고 그 병원 원장님 목록(`data.clinic.doctors`)이 N보다 적으면 그 칸을 빼고 남은 칸 수로 줄을 나눈다(원장님 탭만 해당).
- 시행자 카드 모델(`models/people.ts` c61~c67) · 그리기(`custom/people.tsx` 시행자 부분) · 모으기(`collect/people.ts` 시행자 칸, 다른 카드가 안 쓰면) · 견본(`fixtures/people.ts`) · 그 시험을 지운다. 95를 박아 둔 시험 · 화면 글(체크 목록 `/ 95` 등)은 `BOARD_ITEMS.length`(88)를 따른다.
- 시안: `docs/mockups/stats-board/index.html?s=people`.

## 18. 매출 증감 원인 쉬운 이름 (TASK-26)
- `src/types/statsBoard.ts` 폭포 단계에 `sub?: string`을 더한다.
- `models/revenue.ts` c7: 세 줄 `label` · `sub`를 AC-10033.1 · .2로, 끝 단계(이번 기간) `sub` = 합계 줄 작은 글(`{앞 이름} {formatManWon(R0)} → {이번 이름} {formatManWon(R1)}`), `phrase` = AC-10033.3, `compare` = null(앞 해와 견줌이면 `NO_YOY` 그대로). 한 번 평균 = `Math.floor(R0 / V0)`.
- `viz/Charts.tsx` `WaterfallChart`: 이름 칸 150px · 줄 46px, 이름 아래 `sub`(11px, muted), 합계 줄 작은 글은 끝 단계 `sub`. 아래 글 `◀ 매출 줄임` · `매출 늘림 ▶`. S 크기는 이름 · 작은 글 없이 막대만(AC-10029.4 그대로).
- 마우스 뜻(AC-10031.3)은 줄 이름에 붙인다.
- 시안: `docs/mockups/stats-board/index.html?s=revenue&wf=down`(카드 7).

## 데이터 흐름
1. **비트 PC 보기**: [이 기간 불러오기] → 지금 Worker 섹션 답 + 새 일 'board'(같은 rows) → BoardSources(totals = 이 기기 답) → collectAll → 모델 → 카드.
2. **비트 PC 저절로 올리기**: 열쇠마다 섹션 답 → keyRows(bit · split · rx) + boardRow → `stats_snapshots`(원장 길 upsert · 데스크 길 정의자 함수). 환자 줄은 Worker 밖으로 나가지 않는다.
3. **다른 PC · 관리자 보기**: `useSavedSnapshot`(REQ-10006으로 켜짐) → 고른 열쇠 + all + m 열쇠 12개 줄 → composeSnapshot → BoardSources(totals = 저장본) → 같은 길.
4. **보고 미리 보기**: 보고 기간의 BoardData로 고른 카드만 `BoardCard mode='preview'`.
5. **HTML**: §9. **PDF**: §10.

## 결정과 트레이드오프
- **모으기·모델·그리기 셋으로 나눔**: 받는 HTML이 앱과 같은 코드로 그리려면 그리기 입력이 합계 slice여야 한다. 대신 지금 칸 코드를 그대로 쓰지 못하고 카드마다 모델로 옮기는 일이 든다(지금 셈 함수는 그대로 불러 씀).
- **받는 HTML에 React 꾸러미를 넣음**: 같은 모양을 두 번 만들지 않으려고. 파일이 시안(167KB)보다 커진다(꾸러미 약 250KB + 자료). 5MB 상한.
- **PDF는 인쇄 창**: PDF 라이브러리 + 한글 글꼴을 넣으면 수 MB이고 그림 모양이 달라진다. 지금 월간 보고서 [인쇄]와 같은 길이 가장 깨끗하다(시안과 다른 것 1).
- **탭마다 파일 다섯 벌 + Phase 1 빈 자리**: 한 Phase 안 일꾼들이 같은 파일을 만지지 않게. 묶음 파일(index)은 TASK-1만 만든다.
- **원장님 매출을 접수 원장님으로**: 도우미를 고치지 않고 pays(환자·날 총액)를 접수 원장님에게 붙인다. 같은 날 원장님이 둘이면 room-rx 규칙(가장 작은 코드)으로 한 분에게만.
- **새 오류 번호 없음**: 저장·읽기 실패는 지금 E-STATS-SAVE-FAILED · E-STATS-READ-FAILED(공용 `types/errors.ts`를 여럿이 고치지 않게).
- **ADR 두 개 더함(TASK-21)**: ADR-065 통계 카드 모양 하나와 받는 HTML(합계만, 보기 꾸러미) · ADR-066 비슷한 병원 가운데값(5곳 이상 · 이름 없음). 번호는 합칠 때 다른 갈래와 겹치면 다음 수로.

## 위험 / 미해결 질문
1. **작업 크기**: 카드 95개를 모델로 옮기는 일이 크다. 탭 TASK 일곱이 함께 돌고, 지금 셈 함수는 다시 만들지 않고 부른다. 탭 TASK가 출처 자료(급여 · 재고 단가 · 근무표 등)를 찾지 못하면 그 카드는 빈 자리로 두고 보고하며 명세 고침으로 처리한다(지어내지 않음).
2. **저절로 올리기 시간**: 열쇠마다 board 셈 + 저장 한 줄. 데이터가 큰 병원에서 저장 시간 초과(5분 한도·이어 하기)가 늘 수 있다 → TASK-7이 지금 속도 시험에 board를 더해 1.3배 안을 확인.
3. **비트 DB 무거운 SQL**: 새 문장(성별 · 상병 · 비급여)은 속도 시험(REQ-10018.5)으로 지금 답의 1.5배 안을 확인한다. 글자 처리(상병 점 빼기 등)는 C#에서(비트 DB 메모리 701 두 번).
4. **12 · 68 비트 칸**: 사용자 12-05 "DB보는건 그냥빼"로 뺐다(나중 후보, 다시 꺼내면 비트 칸 확인부터).
5. **부위 표·F/U 정의(39)·인센티브(66)**: 시안 글과 달라 사용자 확인이 필요하다(요구사항 '시안과 다르게 정한 것').
6. **비슷한 병원 평균**: 다른 의원 숫자로 만든 가운데값을 원장에게 보인다(이름·id 없음, 5곳 이상). 새 예외라 ADR-066으로 적는다.
7. **받는 HTML 크기·브라우저**: 원장님 · 코드가 많으면 커진다 → 5MB 넘으면 코드 나눔을 상위 30코드로 줄이고 알림 `코드가 많아 상위 30개만 담았어요`(TASK-20).
8. **옛 웹 + 새 도우미**: 옛 웹은 v7 답을 거절한다 → 배포 차례를 지킨다(아래).
9. **도우미 판 번호 겹침**: 다른 갈래(feat-helper-0141 등)가 판을 올리면 0.18.0이 겹칠 수 있다 → 릴리스 직전 GitHub 릴리스 목록으로 확인하고 다음 수로 바꾼다(그때 명세 고침).

## 배포 차례 (코드 작업 아님, 끝난 뒤)
1. **SQL**: `20261206000000_stats_board.sql`을 사용자가 Supabase SQL Editor에 붙임(ssk-supabase-sql). 웹보다 먼저 — 없으면 board 저장·새 표 읽기가 실패한다(다른 화면은 그대로).
2. **도우미 판 만들기**: 사용자 "판 만들어" → 0.18.0 릴리스·zip(ssk-clinic-pc-files). 이때는 만들기만, 아직 의원 PC에 깔지 않는다.
3. **웹 배포**: 사용자 "배포해"(ssk-deploy). 새 웹은 v6 · v7 둘 다 받는다.
4. **의원 PC에 0.18.0 설치**: 웹 배포 뒤(또는 같은 날 배포 다음). 옛 웹은 v7 답을 거절하므로 이 차례를 바꾸지 않는다.
5. 설치 뒤 비트 PC에서 통계 탭을 한 번 열어 저절로 올리기가 board · ytd 줄을 저장하는지 관리자 화면에서 확인한다.
