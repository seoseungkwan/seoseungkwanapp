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
- 브라우저 기본 글 상자를 쓴다(SVG `<title>` 자식 · HTML `title` 칸). 스크립트 · 새 상자 부품 없이 앱 화면 · 받은 HTML(같은 React 부품)에서 같이 뜬다. 뜨는 데 0.5초쯤 걸리고 모양은 브라우저가 정한다(시안 `hover-tips.html`의 상자 · 글은 흉내, 글은 AC-10031.1이 이긴다).
- 새 파일 `src/components/stats/board/glossary.ts`: `GLOSSARY`(낱말 → 뜻, AC-10031.2 글 그대로) · `termTip(text)`(뒤 ` (…)` 뺀 글이 목록에 있으면 `{낱말}: {뜻}`, 없으면 null). 순수 모듈.
- `viz/Charts.tsx`: bars · stack · donut 조각에 `<title>`, lines는 x마다 투명 세로 rect에 `<title>`. 범례 이름은 `termTip`. `viz/Blocks.tsx`: heat 칸 · progress 줄에 `<title>`/`title`, hbars 줄 · stat4 칸 이름에 `title`. `viz/Table.tsx`: 표 머리 칸에 `termTip`.
- 밑줄: `underline decoration-dotted underline-offset-2 cursor-help`(classes 규칙 시험이 허용하는 클래스).
- 모델 · 타입(`statsBoard.ts`)은 고치지 않는다(그림 자료에 있는 값만 쓴다).

## 17. 치료사 묶음 빼기 (TASK-27 · TASK-30)
- `registry.ts`(TASK-30): 묶음 d3 · 카드 c61~c67 지움, `SUMMARY_CELLS.people` = c50 doc1~doc4, 주간 회의 틀에서 c61 · c64 뺌.
- `SummaryRow.tsx`(TASK-30): 칸 pick이 `docN`이고 그 병원 원장님 목록(`data.doctors`)이 N보다 적으면 그 칸을 빼고 남은 칸 수로 줄을 나눈다(원장님 탭만 해당).
- TASK-27: 시행자 카드 모델(`models/people.ts` c61~c67) · 그리기(`custom/people.tsx` 시행자 부분) · 모으기(`collect/people.ts` 시행자 칸, 다른 카드가 안 쓰면) · 견본(`fixtures/people.ts`) · 그 시험을 지운다. `MODELS`(models/index.ts)에서도 뺀다. Worker 시행자 합계 · 몸 검사는 둔다(AC-10032.4).
- 95를 박아 둔 시험 · 화면 글(체크 목록 `/ 95` 등)은 `BOARD_ITEMS.length`(88)를 따른다.

## 18. 매출이 왜 늘고 줄었나 (TASK-32)
- `models/revenue.ts` c7: `viz` = `{ kind: 'sentences', rows }`(AC-10033.1), `phrase` = AC-10033.2, `compare` = null(앞 해와 견줌이면 `NO_YOY` 그대로), `table` = AC-10033.3, `alt` = null. 숫자 글은 `formatManWon` · `formatCount`, 셈은 `causesOf` 그대로.
- 가로 막대 부품(`WaterfallChart`)은 지우지 않는다(다른 곳이 안 써도 남김).

## 19. 쉬운 말 표 (TASK-27 · TASK-30 · TASK-31~36)
읽는 사람은 처음 이 화면을 보는 원장님 · 접수 직원이다. 피할 말: 코호트 · F/U · 부하 · 전환(율) · 몫 · 구성 · 추세 · 분포 · 지표 · 건당 · 시행자 · 이탈 · 퍼널 · %p · 중앙값 · 가운데값 · 누적 · 비중. 그대로 쓰는 말: 신환 · 재진 · 90일초진 · 도수치료 · 체외충격파 · 주사 · 비급여 · 급여 · 예약 · 내원 · 원장님 · 처방. 머리 글은 숫자 + 그 뜻(좋아짐 · 나빠짐)을 한 문장으로, 비율은 되도록 `10명 중 3명`처럼, 숫자에는 단위 · 기간. 도움말은 두 문장 안(무엇을 아나 · 어떻게 셌나).
- 같은 낱말은 탭이 달라도 같은 글로 쓴다: `한 번 평균 진료비`(옛 건당 진료비) · `한 번만 온 신환`(옛 1회 신환) · `30일 안에 다시 온 신환`(옛 30일 재방문율) · `비율` · `{무엇} 중 %`(옛 몫).
- '근거' 칸은 지금 글이 있는 자리다(줄 번호는 12-05 HEAD 기준, 조금 달라질 수 있음). registry.ts 자리(제목 · 도움말 · 묶음 · 위 칸 · 탭)는 TASK-30, 원장님 탭 모델 · 그리기 자리는 TASK-27, 그 밖은 그 탭 TASK가 바꾼다. 근거가 `viz/Table.tsx`인 줄은 TASK-26, `BoardCard.tsx` · `format.ts`인 줄은 TASK-28이 바꾼다(`format.ts` 변화 글은 AC-10034.6 · §22가 표보다 이긴다). 근거가 어느 TASK Files에도 없는 파일(`lib/analytics` 등)의 글은 이번에 바꾸지 않는다.
- 카드 7은 §18 · REQ-10033이, 그림을 바꾸는 카드는 §20이 이 표보다 이긴다(표의 옛 그림 범례 · 줄 이름 줄은 새 그림에 그 자리가 있을 때만 쓴다).
- 표의 '바꿀 글'이 새 숫자 · 새 셈을 요구하면(모델에 그 값이 없으면) 그 줄은 지금 글을 두고 보고에 적는다.
- '집계 중 → 아직 세는 중'(공통 꼬리표) 줄: 모델은 꼬리표 열쇠 `집계 중`을 그대로 붙이고, `BoardCard.tsx`가 그 열쇠(또는 `아직 세는 중`)를 보면 화면 글 `아직 세는 중`으로 그린다(TASK-28). 보고 · 받는 HTML도 같은 부품이다.

### §19-A 요약 · 매출

| 카드 | 자리 | 지금 글 | 바꿀 글 | 근거 |
|---|---|---|---|---|
| 7 매출 증감 원인 나누기 | 제목 | 매출 증감 원인 나누기 | 매출이 왜 늘고 줄었나요? | board/registry.ts:124 |
| 7 매출 증감 원인 나누기 | 도움말 | 앞 기간에서 이번 기간까지 달라진 매출을 환자 수 · 건당 진료비 · 치료 구성 세 가지로 나눠요. | 앞 기간보다 매출이 왜 늘거나 줄었는지 보여요. 내원 건수가 달라진 만큼과 한 번에 낸 돈이 달라진 만큼으로 나눠 셈해요. | board/registry.ts:124 |
| 요약 탭 묶음 s2 | 제목 | 추세·점검 | 흐름·비교·자료 확인 | board/registry.ts:41 · AC-10001.2 · AC-10001.4 |
| 매출 탭 묶음 r2 | 제목 | 구성 | 매출 나눠 보기 | board/registry.ts:43 · AC-10001.2 · AC-10001.4 |
| 매출 탭 묶음 r3 | 제목 | 원인·효율 | 왜 달라졌나·언제 많나 | board/registry.ts:44 · AC-10001.2 · AC-10001.4 |
| 매출 탭 묶음 r4 | 제목 | 비용·수금 | 비용·받은 돈 | board/registry.ts:45 · AC-10001.2 · AC-10001.4 |
| 요약 탭 위 칸 넷째 | 칸 이름 | 건당 진료비 | 한 번 평균 진료비 | board/registry.ts:249 · AC-10001.7 · AC-10031.2 |
| 매출 탭 위 칸 둘째 | 칸 이름 | 하루 평균 | 하루 평균 매출 | board/registry.ts:253 · AC-10001.7 |
| 매출 탭 위 칸 셋째 | 칸 이름 | 건당 진료비 | 한 번 평균 진료비 | board/registry.ts:254 · AC-10001.7 |
| 매출 탭 위 칸 넷째 | 칸 이름 | 비급여 몫 | 매출 중 비급여 | board/registry.ts:255 · AC-10001.7 |
| 공통 (85 · 91 · 88 · 2 · 9) | 안내 글 | 집계 중 | 아직 세는 중 | board/models/summary.ts:136 · 157 · 304, board/models/revenue.ts:273 · 447 · AC-10003.4 |
| 공통 (이 탭은 3 · 10 · 17의 변화) | 머리 글 | `▲ {n}%p` · 같으면 `– 0%p` | `▲ {앞 값}%에서` · 같으면 `– 그대로` | board/format.ts:74 · 76 · AC-10004.3 |
| 매출 탭 빈 자리 | 안내 글 | 진료 줄은 서버에 저장하지 않아서, 비트 PC에서 불러온 화면에서만 볼 수 있어요. | 환자 한 명 한 명의 진료 기록은 인터넷에 올리지 않아서, 비트가 깔린 PC에서 불러온 화면에서만 볼 수 있어요. | board/models/revenue.ts:27 · AC-10004.6 |
| 매출 탭 빈 자리 | 안내 글 | 자료 없음 | 이 기간에 셀 자료가 없어요 | board/models/revenue.ts:26 · AC-10004.6 |
| 72 평소와 다른 것 | 도움말 | 이번 주(12/1–12/4)를 지난 4주의 같은 요일 평균과 견줘요. 20% 넘게 달라진 것만 보여요. | 이번 주에 평소보다 눈에 띄게 많거나 적은 것을 알려 줘요. 이번 주 날마다 숫자를 지난 4주 같은 요일 평균과 견줘 15% 이상 다른 것과, 안 온 예약이 늘어난 예약 종류를 보여요. | board/registry.ts:106 · src/lib/analytics/alerts.ts:23 · AC-10001.6 |
| 85 목표·월말 예상 | 제목 | 목표·월말 예상 | 목표를 얼마나 채웠나요? | board/registry.ts:107 · AC-10001.2 |
| 85 목표·월말 예상 | 도움말 | 목표는 설정에서 달마다 적어요. 월말 예상은 지난 8주 같은 요일 평균에 남은 진료일(공휴일·휴진 빼고)을 곱해 더해요. 7일이 지나야 보여요. 지난 달을 고르면 그 달 목표를 얼마나 채웠는지 보여요. | 이번 달 목표를 얼마나 채웠고, 이 속도면 월말에 얼마가 될지 보여요(지난 달을 고르면 그 달 결과). 목표는 설정에서 적고, 월말 예상은 지난 8주 같은 요일 평균으로 남은 진료일(공휴일·휴진 빼고)을 채워 셈하며 7일이 지나야 보여요. | board/registry.ts:107 · AC-10001.6 |
| 85 목표·월말 예상 | 꼬리 글 | `월말 예상은 {M}/8부터` | `월말 예상은 {M}/8부터 보여요 (7일은 지나야 믿을 만해요)` | board/models/summary.ts:133 · AC-10009.4 |
| 85 목표·월말 예상 | 표 머리 | 지표 · 실적 · 목표 · 채움 | 항목 · 그 달 결과 · 목표 · 목표의 몇 % | board/models/summary.ts:109 · '시안과 다르게 정한 것' 15 |
| 85 목표·월말 예상 | 표 머리 | 지표 · 지금까지 · 목표 · 채움 · 월말 예상 | 항목 · 지금까지 · 목표 · 목표의 몇 % · 이 속도면 월말 | board/models/summary.ts:121 · '시안과 다르게 정한 것' 15 |
| 85 목표·월말 예상 | 칸 이름 | `{지금까지} / 목표 {목표} · {n}%` | `{지금까지} / 목표 {목표} · 목표의 {n}%` | board/custom/summary.tsx:179 |
| 85 목표·월말 예상 | 안내 글 | 이번 달 목표를 적어 두면 달성률을 보여 줘요 | 이번 달 목표를 적어 두면 얼마나 채웠는지 보여 줘요 | board/custom/summary.tsx:90 |
| 85 목표·월말 예상 | 안내 글 | `0~{상한} 사이의 정수로 적어 주세요` | `0~{상한} 사이 숫자로, 소수점 없이 적어 주세요` | board/custom/summary.tsx:104 |
| 91 묶음·주 단위 목표 | 제목 | 묶음·주 단위 목표 | 치료별 이번 주 목표 | board/registry.ts:108 · AC-10001.2 |
| 91 묶음·주 단위 목표 | 도움말 | 설정에서 묶음마다 주 목표를 적으면 이번 주(월–토) 채운 만큼 보여요. | 도수치료·주사 같은 치료마다 이번 주(월–토) 목표를 얼마나 채웠는지 보여요. 월요일부터 어제까지 처방 건수를 설정에 적은 주 목표와 견주고, 목표를 적은 치료만 보여요. | board/registry.ts:108 · AC-10001.6 · AC-10010.2 |
| 91 묶음·주 단위 목표 | 안내 글 | 설정에서 묶음마다 주 목표를 적으면 이번 주(월–토) 채운 만큼 보여요. | 설정에서 치료마다 주 목표를 적으면 이번 주(월–토) 얼마나 채웠는지 보여요. | board/models/summary.ts:32 · AC-10010.2 |
| 91 묶음·주 단위 목표 | 머리 글 | `묶음 {n}개 가운데 {m}개가 주 목표를 채웠어요` | `치료 {n}가지 가운데 {m}가지가 이번 주 목표를 채웠어요` | board/models/summary.ts:153 |
| 91 묶음·주 단위 목표 | 표 머리 | 묶음 · 이번 주 · 목표 · 채움 | 치료 · 이번 주 · 주 목표 · 목표의 몇 % | board/models/summary.ts:149 |
| 89 올해 누적 매출 | 제목 | 올해 누적 매출 | 올해 매출 합계 | board/registry.ts:109 · AC-10001.2 |
| 89 올해 누적 매출 | 도움말 | 1/1부터 어제까지 매출을 작년 같은 날짜까지와 견줘요. | 올해 들어 번 매출이 작년 이맘때보다 많은지 보여요. 1월 1일부터 어제까지 매출을 더해 작년 같은 날짜까지 더한 것과 견줘요. | board/registry.ts:109 · AC-10001.6 · AC-10010.3 |
| 89 올해 누적 매출 | 표 머리 | 달 · 누적 매출 | 달 · 1월부터 그 달까지 매출 | board/models/summary.ts:180 · 191 |
| 89 올해 누적 매출 | 꼬리 글 | `{원장님} · {해}년 달마다 저장된 숫자로 셈` | `{원장님} · {해}년 달마다 저장된 매출을 더했어요` | board/models/summary.ts:178 |
| 101 자료 점검 | 제목 | 자료 점검 | 빠진 자료 있나요? | board/registry.ts:110 · AC-10001.2 |
| 101 자료 점검 | 머리 글 | `{n}일` (큰 숫자만) | `{n}일은 내원·매출이 다 저장됐어요` | board/models/summary.ts:211 · AC-10010.5 |
| 101 자료 점검 | 줄 이름 | 내원만 있음 / 매출만 있음 | 매출 숫자 빠짐 / 내원 숫자 빠짐 | board/models/summary.ts:199 · board/custom/summary.tsx:321 |
| 87 달라진 것 | 제목 | 달라진 것 | 크게 달라진 숫자 | board/registry.ts:111 · AC-10001.2 |
| 87 달라진 것 | 도움말 | 보는 기간을 비교 기간과 견줘 가장 크게 달라진 숫자 5개를 모아요. 최근 30일 기본 화면에서는 모두 10% 넘게 달라진 것들이에요. | 지난번과 견줘 가장 많이 늘거나 준 숫자를 5개까지 보여요. 내원·신환·매출과 치료마다 건수를 비교 기간과 견줘, 바뀐 %가 큰 차례로 골라요. | board/registry.ts:111 · board/models/summary.ts:254–257 · AC-10001.6 |
| 87 달라진 것 | 머리 글 | `크게 달라진 것 {n}개` | `가장 크게 달라진 것: {첫 줄 이름} {첫 줄 변화}` | board/models/summary.ts:276 |
| 88 내원 흐름 12달 | 제목 | 내원 흐름 12달 | 달마다 내원 건수 | board/registry.ts:112 · AC-10001.2 |
| 88 내원 흐름 12달 | 도움말 | 달마다 접수 건수예요(한 사람이 두 번 오면 2건). 이번 달은 아직 집계 중이라 빗금으로 보여요. | 최근 12달 동안 내원이 늘었는지 줄었는지 보여요. 접수 한 번을 1건으로 세고(한 사람이 두 번 오면 2건), 이번 달은 아직 끝나지 않아 빗금으로 보여요. | board/registry.ts:112 · AC-10001.6 |
| 88 내원 흐름 12달 | 머리 글 | `{지난달} {n}건 · {이번 달}은 집계 중` | `{지난달} 내원 {n}건 · {이번 달}은 아직 세는 중` | board/models/summary.ts:297 |
| 92 비슷한 병원 평균과 견주기 | 제목 | 비슷한 병원 평균과 견주기 | 다른 정형외과와 견주면? | board/registry.ts:113 · AC-10001.2 |
| 92 비슷한 병원 평균과 견주기 | 도움말 | `이 웹앱을 쓰는 정형외과 {n}곳의 가운데값이에요. 다른 병원 이름은 보이지 않아요.` | `우리 병원 숫자가 이 웹앱을 쓰는 다른 정형외과와 견줘 어떤지 보여요. 정형외과 {n}곳의 숫자를 차례로 줄 세워 한가운데 병원 값을 '보통 병원'으로 쓰고, 다른 병원 이름은 보이지 않아요.` | board/registry.ts:113 · board/models/summary.ts:361–364 · AC-10010.6 · '시안과 다르게 정한 것' 9 |
| 92 비슷한 병원 평균과 견주기 | 머리 글 | `{k}가지 모두 가운데값보다 좋아요` / `{k}가지 가운데 {g}가지가 가운데값보다 좋아요` | `{k}가지 모두 보통 병원보다 좋아요` / `{k}가지 가운데 {g}가지가 보통 병원보다 좋아요` | board/models/summary.ts:353 |
| 92 비슷한 병원 평균과 견주기 | 꼬리 글 | `정형외과 {n}곳 가운데값 · 다른 병원 이름은 보이지 않아요` | `보통 병원 = 정형외과 {n}곳을 줄 세운 한가운데 병원 · 다른 병원 이름은 보이지 않아요` | board/models/summary.ts:354 |
| 92 비슷한 병원 평균과 견주기 | 표 머리 | 항목 · 우리 병원 · 가운데값 · 차이 | 항목 · 우리 병원 · 보통 병원 · 보통 병원보다 | board/models/summary.ts:351 |
| 92 비슷한 병원 평균과 견주기 | 칸 이름 | `{+/−}{n}%p` (비율 줄 차이) | `더 높아요` / `더 낮아요` (같으면 `같아요`) | board/models/summary.ts:327 · AC-10004.3 |
| 92 비슷한 병원 평균과 견주기 | 칸 이름 | `{+/−}{n}{단위}` (건 · 명 · 원 줄 차이) | `{n}{단위} 많아요` / `{n}{단위} 적어요` | board/models/summary.ts:330 |
| 92 비슷한 병원 평균과 견주기 | 줄 이름 | 30일 재방문율 | 30일 안에 다시 온 신환 비율 | board/models/summary.ts:315 |
| 92 비슷한 병원 평균과 견주기 | 줄 이름 | 1회 신환 | 한 번만 온 신환 비율 | board/models/summary.ts:316 |
| 92 비슷한 병원 평균과 견주기 | 줄 이름 | 건당 진료비 | 한 번 평균 진료비 | board/models/summary.ts:314 |
| 1 총매출·하루 평균 | 도움말 | 비트 수납 금액(공단부담 포함 총진료비)을 더해요. 하루 평균은 진료한 날로 나눠요. | 이 기간에 번 돈 전체와 진료한 날 하루 평균이에요. 비트 총진료비(공단이 내는 돈 포함)를 더하고, 하루 평균은 진료한 날 수로 나눠요. | board/registry.ts:116 · AC-10001.6 |
| 5 건당 진료비 | 제목 | 건당 진료비 | 한 번 올 때 평균 진료비 | board/registry.ts:117 · AC-10001.2 |
| 5 건당 진료비 | 도움말 | 총매출을 내원 건수로 나눠요. | 환자가 한 번 올 때 평균 얼마를 냈는지 보여요. 총매출을 내원 건수로 나눠요. | board/registry.ts:117 · AC-10001.6 |
| 5 건당 진료비 | 줄 이름 | 건당 진료비 | 한 번 평균 진료비 | board/models/revenue.ts:191 · 207 |
| 5 건당 진료비 | 줄 이름 | 접수 | 내원 | board/models/revenue.ts:192 · 208 |
| 15 진료 1시간당 매출 | 도움말 | 총매출을 병원 정보에 적은 진료시간(점심 빼고)으로 나눠요. | 문 연 시간 1시간에 평균 얼마를 벌었는지 보여요. 총매출을 병원 정보에 적은 진료시간(점심 빼고)으로 나눠요. | board/registry.ts:118 · AC-10001.6 |
| 2 매출 추이 | 제목 | 매출 추이 | 매출 흐름 | board/registry.ts:119 · AC-10001.2 |
| 2 매출 추이 | 도움말 | 진료한 날마다 매출이에요. 일요일·휴진일은 빼요. | 매출이 언제 많고 적었는지 보여요. 진료한 날마다(기간이 길면 주·달마다) 매출을 더하고, 일요일·휴진일은 빼요. | board/registry.ts:119 · board/models/revenue.ts:36 · 265 · AC-10001.6 |
| 3 급여·비급여·기타 | 도움말 | 공단부담·본인부담(급여), 비급여, 기타로 나눠요. | 매출 가운데 보험 되는 돈(급여)과 안 되는 돈(비급여)이 얼마씩인지 보여요. 공단부담과 본인부담을 더한 급여, 비급여, 그 밖(기타)으로 나눠요. | board/registry.ts:120 · AC-10001.6 |
| 3 급여·비급여·기타 | 머리 글 | `비급여 {n}%` | `매출의 {n}%가 비급여예요` | board/models/revenue.ts:319 · 361 |
| 3 급여·비급여·기타 | 꼬리 글 | `{비교 이름} 비급여 {n}%` | `{비교 이름}엔 비급여 {n}%였어요` | board/models/revenue.ts:334 |
| 3 급여·비급여·기타 | 꼬리 글 | `비급여 {a} ÷ 매출 {b}` (원장님 고름) | `매출 {b} 가운데 비급여 {a}` | board/models/revenue.ts:369 |
| 3 급여·비급여·기타 | 표 머리 | 나눔 · 매출 · 몫 | 구분 · 매출 · 매출 중 % | board/models/revenue.ts:336 · 371 |
| 3 급여·비급여·기타 | 줄 이름 | 공단부담 / 본인부담 | 급여 중 공단부담 / 급여 중 본인부담 | board/models/revenue.ts:339 · 340 |
| 4 치료별 매출 | 도움말 | 처방 묶음마다 처방 금액을 더해요. 한 내원에 여러 묶음이 있으면 각 묶음에 나눠 더해요. | 어떤 치료에서 매출이 많이 나왔는지 보여요. 치료(처방 묶음)마다 처방 금액을 더하고, 한 번 와서 여러 치료를 받았으면 치료마다 제 금액을 따로 더해요. | board/registry.ts:121 · AC-10001.6 |
| 4 치료별 매출 | 머리 글 | `가장 많은 묶음 {이름} · {n}%` | `가장 많은 치료는 {이름} · 매출의 {n}%` | board/models/revenue.ts:403 |
| 4 치료별 매출 | 머리 글 | `{묶음} {금액} · {n}%` | `{묶음} {금액} · 매출의 {n}%` | board/models/revenue.ts:400 |
| 4 치료별 매출 | 머리 글 | `처방 {코드} {금액} · {묶음} 묶음` | `처방 {코드} {금액} · {묶음}에 들어 있어요` | board/models/revenue.ts:396–397 |
| 4 치료별 매출 | 표 머리 | 처방 묶음 · 매출 · 몫 · 처방 | 치료 · 매출 · 매출 중 % · 처방 건수 | board/models/revenue.ts:410 |
| 4 치료별 매출 | 칸 이름 | `{n}번` | `{n}건` | board/models/revenue.ts:411 · 말 규칙 |
| 9 처방 단가 추이 | 제목 | 처방 단가 추이 | 처방 한 건 값 흐름 | board/registry.ts:122 · AC-10001.2 |
| 9 처방 단가 추이 | 도움말 | 처방 코드마다 1건 평균 금액이에요. 값을 올리거나 할인한 효과가 보여요. | 값을 올리거나 깎아 준 게 처방 한 건 값에 어떻게 나타났는지 보여요. 처방 코드마다 달마다 금액을 건수로 나누고, 금액이 큰 코드 3개까지 그려요. | board/registry.ts:122 · board/models/revenue.ts:35 · AC-10011.4 |
| 9 처방 단가 추이 | 머리 글 | `{코드 이름} 1건 평균 ▲/▼ {n}%` | `{코드 이름} 한 건 값이 첫 달보다 {n}% 올랐어요/내렸어요` | board/models/revenue.ts:439 |
| 14 1회 진료비 구간 | 제목 | 1회 진료비 구간 | 한 번에 낸 진료비별 내원 | board/registry.ts:123 · AC-10001.2 |
| 14 1회 진료비 구간 | 도움말 | 내원 한 번에 낸 진료비로 건수를 나눠요. | 한 번 올 때 적게 낸 내원과 많이 낸 내원이 얼마나 되는지 보여요. 내원마다 낸 진료비를 1만 원 미만부터 10만 원 넘게까지 네 칸으로 나눠 건수를 세요. | board/registry.ts:123 · AC-10001.6 |
| 14 1회 진료비 구간 | 머리 글 | `3만 원 아래 {n}%` | `내원의 {n}%는 3만 원 아래로 냈어요` | board/models/revenue.ts:462 |
| 14 1회 진료비 구간 | 꼬리 글 | `매출 몫: {칸} {n}% · …` | `매출에서 차지한 %: {칸} {n}% · …` | board/models/revenue.ts:464 |
| 14 1회 진료비 구간 | 칸 이름 | 1만 미만 · 1~3만 · 3~10만 · 10만 넘게 | 1만 원 미만 · 1만~3만 원 · 3만~10만 원 · 10만 원 넘게 | board/models/revenue.ts:33 · AC-10011.5 |
| 14 1회 진료비 구간 | 표 머리 | 구간 · 내원 · 매출 · 매출 몫 | 한 번에 낸 진료비 · 내원 · 매출 · 매출 중 % | board/models/revenue.ts:466 |
| 8 요일별 매출·건당 | 제목 | 요일별 매출·건당 | 무슨 요일에 매출이 많나요? | board/registry.ts:125 · AC-10001.2 |
| 8 요일별 매출·건당 | 도움말 | 요일마다 매출을 더해요. 건당 진료비는 그 요일 매출 ÷ 내원이에요. | 어느 요일에 매출이 많고, 어느 요일에 한 번 평균 진료비가 낮은지 보여요. 요일마다 매출을 더하고, 그 매출을 그 요일 내원 건수로 나눠 한 번 평균을 셈해요. | board/registry.ts:125 · AC-10001.6 |
| 8 요일별 매출·건당 | 꼬리 글 | `건당 진료비는 {요일}요일이 가장 낮아요 ({금액})` | `한 번 평균 진료비는 {요일}요일이 가장 낮아요 ({금액})` | board/models/revenue.ts:568 |
| 8 요일별 매출·건당 | 표 머리 | 요일 · 매출 · 내원 · 건당 진료비 | 요일 · 매출 · 내원 · 한 번 평균 진료비 | board/models/revenue.ts:570 |
| 74 시간대별 매출 | 도움말 | 접수 시각으로 시간대를 나눠 매출을 더해요. | 하루 중 몇 시에 온 환자가 매출을 많이 냈는지 보여요. 환자가 그날 처음 접수한 시각의 '시'마다 그날 진료비를 더해요. | board/registry.ts:126 · AC-10001.6 · AC-10011.3 |
| 74 시간대별 매출 | 머리 글 | `{시}시대가 가장 높아요 · {금액}` | `{시}시에 접수한 환자 매출이 가장 많아요 · {금액}` | board/models/revenue.ts:592 |
| 74 시간대별 매출 | 칸 이름 | `{시}` (막대 아래 숫자만) | `{시}시` | board/models/revenue.ts:593 |
| 74 시간대별 매출 | 표 머리 | 시 · 매출 | 접수한 시각 · 매출 | board/models/revenue.ts:595 |
| 13 매출 쏠림 | 제목 | 매출 쏠림 | 매출이 몇몇 환자에게 몰렸나요? | board/registry.ts:127 · AC-10001.2 |
| 13 매출 쏠림 | 도움말 | 환자를 낸 진료비 순으로 줄 세워 위에서부터 몫을 더해요. | 매출이 적은 수의 환자에게 몰려 있는지 보여요. 이 기간 진료비를 많이 낸 차례로 환자를 줄 세워, 위에서 10%·20%·50% 환자가 낸 돈이 매출의 몇 %인지 셈해요. | board/registry.ts:127 · AC-10001.6 · AC-10011.5 |
| 13 매출 쏠림 | 머리 글 | `상위 10% 환자가 매출의 {n}%` | `진료비를 많이 낸 환자 10명 중 1명이 매출의 {n}%를 냈어요` | board/models/revenue.ts:614 |
| 13 매출 쏠림 | 꼬리 글 | `환자 {p}명 기준 · 상위 10% = {k}명` | `이 기간 환자 {p}명 · 10명 중 1명 = {k}명` | board/models/revenue.ts:616 |
| 13 매출 쏠림 | 줄 이름 | 상위 10% · 상위 20% · 상위 50% · 전체 | 많이 낸 10명 중 1명 · 많이 낸 10명 중 2명 · 많이 낸 절반 · 모든 환자 | board/models/revenue.ts:34 · 611 |
| 13 매출 쏠림 | 표 머리 | 환자 · 매출 몫 | 환자 · 낸 돈이 매출의 몇 % | board/models/revenue.ts:617 |
| 10 결제 수단 비율 | 제목 | 결제 수단 비율 | 카드·계좌이체·현금 얼마씩? | board/registry.ts:128 · AC-10001.2 |
| 10 결제 수단 비율 | 도움말 | 수납한 돈을 카드·계좌·현금으로 나눠요. | 받은 돈이 카드·계좌이체·현금으로 각각 얼마인지 보여요. 수납한 금액을 낸 방법마다 더해요. | board/registry.ts:128 · AC-10001.6 |
| 10 결제 수단 비율 | 머리 글 | `카드 {n}%` | `받은 돈의 {n}%가 카드예요` | board/models/revenue.ts:642 |
| 10 결제 수단 비율 | 꼬리 글 | `{비교 이름} 카드 {n}%` | `{비교 이름}엔 카드 {n}%였어요` | board/models/revenue.ts:645 |
| 10 결제 수단 비율 | 범례 | 계좌 | 계좌이체 | board/models/revenue.ts:637 |
| 10 결제 수단 비율 | 표 머리 | 수단 · 금액 · 몫 | 내는 방법 · 금액 · 받은 돈 중 % | board/models/revenue.ts:646 |
| 11 미수금 받은 돈 | 제목 | 미수금 받은 돈 | 밀린 진료비(미수금) 받은 돈 | board/registry.ts:129 · AC-10001.2 |
| 11 미수금 받은 돈 | 도움말 | 보는 기간에 받은 지난 미수금이에요. | 전에 덜 받았던 진료비(미수금)를 이 기간에 얼마나 받았는지 보여요. 보는 기간에 미수금으로 들어온 돈을 더해요. | board/registry.ts:129 · AC-10001.6 |
| 17 매출 대비 인건비율 | 제목 | 매출 대비 인건비율 | 매출 가운데 직원 급여는 몇 %? | board/registry.ts:130 · AC-10001.2 |
| 17 매출 대비 인건비율 | 도움말 | 직원 탭 급여 합 ÷ 총매출이에요. | 번 돈 가운데 직원 급여로 나간 돈이 얼마나 되는지 보여요(줄면 좋아요). 직원 탭에 적은 끝난 달 급여를 모두 더해 그 달 총매출로 나눠요. | board/registry.ts:130 · AC-10001.6 · AC-10011.6 |
| 17 매출 대비 인건비율 | 머리 글 | (큰 숫자 `{n}%`만) | `매출의 {n}%가 직원 급여로 나갔어요` | board/models/revenue.ts:674 |
| 17 매출 대비 인건비율 | 꼬리 글 | `급여 {a} ÷ 매출 {b} ({달})` | `{달} 매출 {b} 가운데 급여 {a}` | board/models/revenue.ts:676 |
| 17 매출 대비 인건비율 | 표 머리 | 달 · 급여 · 매출 · 인건비율 | 달 · 급여 · 매출 · 매출 중 급여 % | board/models/revenue.ts:677 |
| 16 치료별 재료 원가율 | 제목 | 치료별 재료 원가율 | 치료마다 재료비는 매출의 몇 %? | board/registry.ts:131 · AC-10001.2 |
| 16 치료별 재료 원가율 | 도움말 | 재고 탭에 적은 단가 × 쓴 양을 그 묶음 매출로 나눠요. 단가를 적은 묶음만 보여요. | 치료마다 번 돈 가운데 재료비로 나간 게 얼마나 되는지 보여요(줄면 좋아요). 재고 탭에 적은 물품 값에 처방 건수를 곱해 재료비를 셈하고 그 치료 매출로 나누며, 물품 값을 적은 치료만 보여요. | board/registry.ts:131 · AC-10001.6 · AC-10011.6 |
| 16 치료별 재료 원가율 | 머리 글 | `{이름} 원가율 {n}%가 가장 높아요` | `재료비 비율이 가장 큰 치료: {이름} (매출의 {n}%)` | board/models/revenue.ts:703 |
| 16 치료별 재료 원가율 | 머리 글 | `{이름} 원가율 {n}%` (처방 고름) | `{이름} 재료비는 매출의 {n}%` | board/models/revenue.ts:706 |
| 16 치료별 재료 원가율 | 머리 글 | `{묶음} 묶음은 단가를 적은 물품이 없어요` | `{묶음}: 재고 탭에 값을 적은 물품이 없어요` | board/models/revenue.ts:705 |
| 16 치료별 재료 원가율 | 꼬리 글 | `재고 탭에 단가를 적은 {n}개 묶음만 셈` | `재고 탭에 물품 값을 적은 치료 {n}가지만 셌어요` | board/models/revenue.ts:717 |
| 16 치료별 재료 원가율 | 표 머리 | 처방 묶음 · 매출 · 재료 원가 · 원가율 | 치료 · 매출 · 재료비 · 매출 중 재료비 % | board/models/revenue.ts:708 |

### §19-B 환자 · 재방문

| 카드 | 자리 | 지금 글 | 바꿀 글 | 근거 |
|---|---|---|---|---|
| (탭) retention 재방문·이탈 | 제목 | 재방문·이탈 | 재방문·끊김 | registry.ts:24 · requirements.md:14 '이미 정한 것' 1 · AC-10002.1 · notes.md:399 |
| (묶음) p1 신환 유입 | 제목 | 신환 유입 | 신환·내원 | registry.ts:46 · AC-10001.2 · AC-10001.4 · notes.md:181 |
| (묶음) p2 환자층 | 제목 | 환자층 | 어떤 환자가 오나 | registry.ts:47 · AC-10001.2 · AC-10001.4 · notes.md:189 |
| (묶음) t2 치료 완주 | 제목 | 치료 완주 | 끝까지 다니나 | registry.ts:51 · AC-10001.2 · AC-10001.4 · notes.md:205 |
| (묶음) t3 이탈·흐름 | 제목 | 이탈·흐름 | 다니는 환자·끊긴 환자 | registry.ts:52 · AC-10001.2 · AC-10001.4 · notes.md:207 |
| (묶음) t4 약속 지킴 | 제목 | 약속 지킴 | 예약 지킴 | registry.ts:53 · AC-10001.2 · AC-10001.4 · notes.md:213 |
| (위 칸) 환자 탭 | 칸 이름 | 환자 | 다녀간 환자 | registry.ts:259 · AC-10001.7 · notes.md:406 |
| (위 칸) 재방문·이탈 탭 | 칸 이름 | 30일 재방문율 | 30일 안에 다시 온 신환 | registry.ts:264 · AC-10001.7 · notes.md:407 |
| (위 칸) 재방문·이탈 탭 | 칸 이름 | 1회 신환 | 한 번만 온 신환 | registry.ts:267 · AC-10001.7 · notes.md:407 |
| 공통(c23 · c28 · c30 · c32 · c33 · c39 · c40의 변화) | 머리 글 | ▲ {abs}%p (같으면 – 0%p) | ▲ {앞 값}%에서 올랐어요 / ▼ {앞 값}%에서 내렸어요 / – 그대로예요 | format.ts:74 · format.ts:76 · AC-10004.3 · requirements.md:54 말 규칙 |
| 공통(비트 PC가 아닌 곳의 빈 카드) | 안내 글 | 진료 줄은 서버에 저장하지 않아서, 비트 PC에서 불러온 화면에서만 볼 수 있어요. | 환자 한 명 한 명의 진료 기록은 병원 밖에 두지 않아서, 비트가 깔린 PC에서 불러와야 볼 수 있어요. | patients.ts:37 · retention.ts:23 · AC-10004.6(BitEmpty 상자 글 — 다른 탭과 같이 바꿈) |
| c18 신환 수 | 도움말 | 비트 신환 표시가 있는 첫 내원을 세요(사람 수). | 이 기간에 처음 온 환자가 몇 명인지 봐요. 비트 접수에 신환으로 표시된 사람을 한 사람에 한 번씩 셌어요. | registry.ts:134 · AC-10001.6 · notes.md:307 |
| c20 90일초진 | 도움말 | 90일 넘게 안 오다가 다시 온 환자예요(사람 수). | 예전에 왔다가 오랜만에 다시 찾아온 환자가 몇 명인지 봐요. 90일 넘게 안 오다가 다시 와서 비트에 초진으로 접수된 사람을 한 번씩 셌어요. | registry.ts:135 · AC-10001.6 · notes.md:308 |
| c20 90일초진 | 안내 글 | 예전 도우미(0.6.0)는 90일초진을 따로 세지 못해요. 지금은 재진에 들어 있어요. | 도우미 프로그램이 옛날 판이라 90일초진을 따로 세지 못해요. 지금은 재진 숫자에 들어 있어요. | patients.ts:41 |
| c6 신환 1명당 매출 | 도움말 | 보는 기간 신환이 그 기간 안에 낸 진료비를 신환 수로 나눠요. | 신환 한 사람이 평균 얼마를 내고 갔는지 봐요. 이 기간 신환들이 이 기간 안에 낸 진료비를 모두 더해 신환 수로 나눴어요. | registry.ts:136 · AC-10001.6 · requirements.md:43('시안과 다르게' 15) · notes.md:309 |
| c6 신환 1명당 매출 | 꼬리 글 | 신환 {value.n}명 · 내원 평균 {value.times}회 | 신환 {value.n}명 · 한 사람이 평균 {value.times}번 왔어요 | patients.ts:216 |
| c6 신환 1명당 매출 | 줄 이름 | 내원 평균 | 한 사람 평균 내원 | patients.ts:222 |
| c6 신환 1명당 매출 | 줄 이름 | {M}월 1명당 | {M}월 신환 1명당 매출 | patients.ts:223 |
| c23 신환 예약률 | 제목 | 신환 예약률 | 다음 예약 잡고 간 신환 | registry.ts:137 · AC-10001.2 · notes.md:184 (보고 틀 목록 notes.md:423도) |
| c23 신환 예약률 | 도움말 | 신환 가운데 다음 예약을 잡고 간 몫이에요. 수납일지를 마감한 날만 세요. | 신환이 돌아가기 전에 다음 예약을 잡았는지 봐요. 수납일지를 마감한 날의 신환만 세어, 다음 예약을 잡은 사람이 몇 %인지 셌어요. | registry.ts:137 · AC-10001.6 · notes.md:310 |
| c23 신환 예약률 | 꼬리 글 | 수납일지 마감한 {rsv.days}일 기준 · 늦은 마감 {rsv.late}일 | 수납일지를 마감한 {rsv.days}일만 셌어요 · 그날 넘겨 마감한 날 {rsv.late}일 | patients.ts:246 |
| c23 신환 예약률 | 줄 이름 | 늦은 마감 | 그날 넘겨 마감한 날 | patients.ts:253 |
| c25 신환 요일·시간대 | 제목 | 신환 요일·시간대 | 신환이 많이 오는 요일·시간 | registry.ts:138 · AC-10001.2 · notes.md:185 (보고 틀 목록 notes.md:423도) |
| c25 신환 요일·시간대 | 도움말 | 신환 첫 접수 시각을 요일 × 시로 나눠 세요(사람 수). | 신환이 주로 무슨 요일 몇 시에 오는지 봐요. 신환마다 처음 접수한 시각을 요일과 시간에 맞춰 사람 수로 셌어요. | registry.ts:138 · AC-10001.6 · notes.md:311 |
| c27 광고비 대비 신환 | 제목 | 광고비 대비 신환 | 신환 1명당 광고비 | registry.ts:139 · AC-10001.2 · notes.md:186 (보고 틀 목록 notes.md:423도) |
| c27 광고비 대비 신환 | 도움말 | 설정에 달마다 적은 광고비 ÷ 그 달 신환이에요. | 신환 한 명이 오는 데 광고비가 얼마 들었는지 달마다 봐요. 설정에 달마다 적은 광고비를 그 달 신환 수로 나눴어요. | registry.ts:139 · AC-10001.6 · notes.md:312 |
| c27 광고비 대비 신환 | 꼬리 글 | 광고비 {manText(amount)} ÷ 신환 {newPatients}명 | 광고비 {manText(amount)}을 신환 {newPatients}명으로 나눴어요 | patients.ts:313 |
| c27 광고비 대비 신환 | 표 머리 | 1명당 광고비 | 신환 1명당 광고비 | patients.ts:295 |
| c19 일별 내원 구성 | 제목 | 일별 내원 구성 | 신환·90일초진·재진 내원 | registry.ts:140 · AC-10001.2 · notes.md:187 (보고 틀 목록 notes.md:421·425도) |
| c19 일별 내원 구성 | 도움말 | 진료한 날마다 신환 · 90일초진 · 재진 내원 건수예요. | 내원이 신환·90일초진·재진으로 몇 건씩인지 봐요. 진료한 날마다(기간이 길면 주나 달마다) 내원 건수를 셌어요. | registry.ts:140 · AC-10001.6 · notes.md:313 |
| c19 일별 내원 구성 | 머리 글 | 내원 {now.visits}건 = 신환 {fresh} · 90일초진 {f90} · 재진 {back} | 내원 {now.visits}건 가운데 신환 {fresh}건 · 90일초진 {f90}건 · 재진 {back}건 | patients.ts:177 |
| c19 일별 내원 구성 | 머리 글 | 내원 {now.visits}건 = 신환 {fresh} · 재진 {back} (90일초진 포함) | 내원 {now.visits}건 가운데 신환 {fresh}건 · 재진 {back}건 (90일초진은 재진에 넣음) | patients.ts:178 |
| c18 · c20 · c19 | 꼬리 글 | 작년 같은 때와는 거르기 칸을 견줄 수 없어요 | 원장님·처방을 골라 볼 때는 작년 같은 때와 견줄 수 없어요 | patients.ts:132 |
| c22 처방별 신환·재진 | 도움말 | 처방 코드마다 받은 환자(사람 수)를 신환과 재진(90일초진 포함)으로 나눠요. | 어떤 처방을 신환이 많이 받고 어떤 처방을 재진이 많이 받는지 봐요. 처방 코드마다 받은 사람을 신환과 재진(90일초진 포함)으로 나눠 셌어요. | registry.ts:141 · AC-10001.6 · requirements.md:43('시안과 다르게' 15) · notes.md:314 |
| c22 처방별 신환·재진 | 표 머리 | 신환 몫 | 받은 사람 중 신환 | patients.ts:338 |
| c22 처방별 신환·재진 | 안내 글 | 이 기간에 처방 줄이 없어요 | 이 기간에 받은 처방이 없어요 | patients.ts:341 |
| c21 연령·보험·동네 | 도움말 | 보는 기간에 온 환자(사람 수)를 연령대 · 보험 · 동네로 나눠요. 5명 넘는 묶음만 보여요. | 어떤 나이·보험·동네 환자가 많이 오는지 봐요. 이 기간에 온 사람을 한 번씩 세어 나눴고, 5명 이상인 항목만 보여요. | registry.ts:142 · AC-10001.6 · AC-10012.5 · requirements.md:41('화면 글은 5명 넘는 그대로' — 함께 고쳐야 함) · notes.md:315 |
| c21 연령·보험·동네 | 머리 글 | {top}{이/가} 가장 많아요 ({pct}) | {top} 환자가 가장 많아요 (온 환자의 {pct}) | patients.ts:380 |
| c21 연령·보험·동네 | 꼬리 글 | 환자 {all.people}명 · 5명 넘는 묶음만 보여요 | 환자 {all.people}명 · 5명 이상인 항목만 보여요 | patients.ts:382 |
| c21 연령·보험·동네 | 표 머리 | 묶음 · 이름 · 사람 · 몫 | 나눈 기준 · 항목 · 사람 수 · 비율 | patients.ts:357 |
| c21 연령·보험·동네 | 안내 글 | 이 거르기로는 환자층을 나눠 셀 수 없어요 | 이렇게 골라 보면 나이·보험·동네로 나눠 셀 수 없어요 | patients.ts:372 |
| c79 성별 | 도움말 | 보는 기간에 온 환자(사람 수)를 성별로 나눠요. | 여성·남성 환자가 얼마나 오는지, 신환은 어떤지 봐요. 이 기간에 온 사람을 한 번씩 세어 성별로 나눴어요. | registry.ts:143 · AC-10001.6 · notes.md:316 |
| c79 성별 | 머리 글 | 여성 {pct(f)} · 신환은 여성 {pct(nf)} (신환 0명이면 앞만) | 온 환자의 {pct(f)}가 여성 · 신환은 {pct(nf)}가 여성 (신환 0명이면 앞만) | patients.ts:408 |
| c79 성별 | 표 머리 | 무리 | 누구 | patients.ts:411 |
| c79 성별 | 범례 | 모름 (표 머리 · 쌓은 막대 이름) | 성별 모름 | patients.ts:405 · patients.ts:411 |
| c80 연령·동네별 재방문율·1명당 매출 | 도움말 | 묶음마다 30일 재방문율과 1명당 매출을 견줘요. 5명 넘는 묶음만 보여요. | 어느 나이·동네 환자가 30일 안에 잘 다시 오고 진료비를 많이 내는지 봐요. 항목마다 30일 안에 다시 온 비율과 한 사람 평균 진료비를 셌고, 5명 이상인 항목만 보여요. | registry.ts:144 · AC-10001.6 · AC-10012.5 · requirements.md:41 · notes.md:317 |
| c80 연령·동네별 재방문율·1명당 매출 | 머리 글 | {best.label} 재방문율이 가장 높아요 ({pct}) | {best.label} 환자가 30일 안에 가장 잘 다시 와요 ({pct}) | patients.ts:443 |
| c80 연령·동네별 재방문율·1명당 매출 | 꼬리 글 | {from}–{to}에 온 환자가 30일 안에 다시 온 몫 | {from}–{to}에 온 환자 가운데 30일 안에 다시 온 비율이에요 | patients.ts:451 |
| c80 연령·동네별 재방문율·1명당 매출 | 꼬리 글 | 불러온 범위가 짧아 30일 재방문율은 셀 수 없어요 | 불러온 기간이 짧아 30일 안에 다시 왔는지 셀 수 없어요 | patients.ts:451 |
| c80 연령·동네별 재방문율·1명당 매출 | 표 머리 | 30일 재방문율 (칸 표) · 묶음 · 이름 · 30일 재방문율 · 1명당 매출 (전체 표) | 30일 안 다시 온 비율 · 나눈 기준 · 항목 · 30일 안 다시 온 비율 · 1명당 매출 | patients.ts:435 · patients.ts:453 |
| c80 연령·동네별 재방문율·1명당 매출 | 안내 글 | 5명 넘는 연령대 · 동네가 없어요 | 5명 이상인 나이대·동네가 없어요 | patients.ts:429 |
| c83 연령대별 많이 받는 치료 | 도움말 | 연령대마다 내원 가운데 그 묶음을 받은 몫이에요. | 나이대마다 어떤 치료를 많이 받는지 봐요. 나이대마다 내원 가운데 그 처방 묶음을 받은 내원이 몇 %인지 셌어요. | registry.ts:145 · AC-10001.6 · notes.md:318 |
| c83 연령대별 많이 받는 치료 | 안내 글 | 5명 넘는 연령대가 없어요 | 5명 이상인 나이대가 없어요 | patients.ts:469 |
| c81 보험 종류별 매출·건당 | 제목 | 보험 종류별 매출·건당 | 보험 종류별 매출·한 번 평균 진료비 | registry.ts:146 · AC-10001.2 · notes.md:193 |
| c81 보험 종류별 매출·건당 | 도움말 | 접수 보험 종류로 내원과 매출을 나눠요. | 보험 종류마다 매출과 한 번 평균 진료비가 얼마인지 봐요. 접수할 때 고른 보험 종류로 내원 건수와 진료비를 나눠 더했어요. | registry.ts:146 · AC-10001.6 · notes.md:319 |
| c81 보험 종류별 매출·건당 | 머리 글 | 자보 건당 {auto}원 · 건보의 {times}배 | 자보는 한 번에 {auto}원 · 건강보험의 {times}배 | patients.ts:522 |
| c81 보험 종류별 매출·건당 | 표 머리 | 보험 · 내원 · 매출 · 건당 · 몫 | 보험 · 내원 · 매출 · 한 번 평균 진료비 · 매출 비율 | patients.ts:520 |
| c82 자보 따로 보기 | 도움말 | 자동차보험 환자만 모아 봐요. | 자동차보험 환자가 몇 명 오고 매출을 얼마나 내는지 봐요. 접수 보험이 자동차보험인 내원만 모아 사람 수·내원 건수·진료비를 셌어요. | registry.ts:147 · AC-10001.6 · notes.md:320 |
| c82 자보 따로 보기 | 칸 이름 | 매출 몫 (네 칸 · 표 줄) | 전체 매출 중 자보 | patients.ts:541 · patients.ts:552 |
| c84 단골 등급 | 제목 | 단골 등급 | 자주 오는 환자가 내는 매출 | registry.ts:148 · AC-10001.2 · notes.md:195 (보고 틀 목록 notes.md:423도) |
| c84 단골 등급 | 도움말 | 최근 12달 내원 횟수로 환자를 나눠 사람 몫과 매출 몫을 견줘요. | 자주 오는 환자가 적은 수로도 매출을 얼마나 내는지 봐요. 최근 12달에 온 횟수로 환자를 나누고, 사람 수 비율과 매출 비율을 나란히 놓았어요. | registry.ts:148 · AC-10001.6 · notes.md:321 |
| c84 단골 등급 | 머리 글 | 1년에 21번 넘게 온 환자 {p}가 매출의 {a} (매출 없으면 앞만) | 1년에 21번 넘게 온 환자는 전체의 {p}인데 매출의 {a}를 내요 (매출 없으면 `1년에 21번 넘게 온 환자는 전체의 {p}`) | patients.ts:586 |
| c84 단골 등급 | 범례 | 사람 몫 · 매출 몫 | 사람 수 비율 · 매출 비율 | custom/patients.tsx:152 · custom/patients.tsx:156 |
| c84 단골 등급 | 표 머리 | 등급 · 사람 · 사람 몫 · 매출 몫 | 1년에 온 횟수 · 사람 수 · 사람 수 비율 · 매출 비율 | patients.ts:580 |
| c28 신환 재방문율 7·14·30일 | 제목 | 신환 재방문율 7·14·30일 | 신환이 다시 오나요? (7·14·30일 안) | registry.ts:151 · AC-10001.2 · notes.md:201 (보고 틀 목록 notes.md:421–425도) |
| c28 신환 재방문율 7·14·30일 | 도움말 | 30일이 지난 같은 신환 무리로 7·14·30일 안에 다시 온 몫을 세요. 그래서 30일이 늘 14일보다 커요. | 처음 온 환자가 일주일·2주·한 달 안에 다시 오는지 봐요. 첫 내원 뒤 30일이 지난 신환만 모아 같은 사람들로 셌기 때문에 30일 숫자가 늘 14일보다 크거나 같아요. | registry.ts:151 · AC-10001.6 · AC-10013.1 · notes.md:325 |
| c28 신환 재방문율 7·14·30일 | 머리 글 | 30일이 지난 신환 {cur.n}명 중 {cur.d30}명이 30일 안에 다시 왔어요 | 첫 내원 뒤 30일이 지난 신환 {cur.n}명 중 {cur.d30}명이 30일 안에 다시 왔어요 | retention.ts:167 |
| c28 신환 재방문율 7·14·30일 | 꼬리 글 | 같은 신환 무리로 셈: 30일이 지난 신환 {cur.n}명 | 7·14·30일 모두 같은 신환 {cur.n}명(첫 내원 뒤 30일 지남)으로 셌어요 | retention.ts:170 |
| c28 신환 재방문율 7·14·30일 | 표 머리 | 기간 · 다시 온 신환 · 몫 | 며칠 안에 · 다시 온 신환 · 다시 온 비율 | retention.ts:172 |
| c28 · c30 · c34 (빈 카드) | 안내 글 | 30일이 지난 신환이 없어요 | 첫 내원 뒤 30일이 지난 신환이 아직 없어요 | retention.ts:27 |
| c29 첫 재방문까지 날수 | 제목 | 첫 재방문까지 날수 | 신환이 며칠 만에 다시 오나 | registry.ts:152 · AC-10001.2 · notes.md:202 |
| c29 첫 재방문까지 날수 | 도움말 | 다시 온 신환이 첫 내원 뒤 며칠 만에 왔는지 나눠요. | 다시 온 신환이 첫 진료 뒤 며칠 만에 왔는지 봐요. 첫 내원 뒤 30일이 지난 신환을 다시 올 때까지 걸린 날수로 나눠 셌어요. | registry.ts:152 · AC-10001.6 · notes.md:326 |
| c29 첫 재방문까지 날수 | 머리 글 | 30일이 지난 신환이 아직 다시 오지 않았어요 | 첫 내원 뒤 30일이 지난 신환이 아직 아무도 다시 오지 않았어요 | retention.ts:200 |
| c29 첫 재방문까지 날수 | 꼬리 글 | 30일이 지난 신환 {c.n}명 | 첫 내원 뒤 30일이 지난 신환 {c.n}명 | retention.ts:202 |
| c29 첫 재방문까지 날수 | 표 머리 | 첫 재방문까지 · 신환 | 다시 오기까지 · 신환 | retention.ts:203 |
| c41 회차 사이 간격 | 제목 | 회차 사이 간격 | 같은 치료 사이 며칠 걸리나 | registry.ts:153 · AC-10001.2 · notes.md:203 |
| c41 회차 사이 간격 | 도움말 | 같은 묶음을 다시 받기까지 걸린 날수의 가운데값이에요. | 같은 치료를 다음에 받으러 오기까지 며칠 걸리는지 봐요. 앞 30일 동안 그 치료가 없다가 이 기간에 새로 시작한 환자의 회차 사이 날수를 줄 세워 가운데 값을 골랐어요(절반은 이보다 빨리 왔어요). | registry.ts:153 · AC-10001.6 · AC-10013.2 · notes.md:327 |
| c41 회차 사이 간격 | 머리 글 | {rxName}을 다시 받기까지 가운데 {median}일 | {rxName}{은/는} 보통 {median}일 만에 다시 받아요 | retention.ts:221 |
| c41 회차 사이 간격 | 표 머리 | 묶음 · 1→2회 · 2→3회 · 3→4회 · 4→5회 · 가운데값 · 시작한 환자 | 처방 묶음 · 1→2회 · 2→3회 · 3→4회 · 4→5회 · 보통 걸린 날(가운데) · 새로 시작한 환자 | retention.ts:215 |
| c30 같은 처방 재방문 | 제목 | 같은 처방 재방문 | 같은 치료 다시 받으러 오나 | registry.ts:154 · AC-10001.2 · notes.md:204 |
| c30 같은 처방 재방문 | 도움말 | 그 묶음을 받은 신환이 7·14·30일 안에 같은 묶음을 다시 받은 몫이에요. | 신환이 첫날 받은 치료를 다시 받으러 오는지 봐요. 첫날 그 처방 묶음을 받은 신환(첫 내원 뒤 30일 지난 사람) 가운데 7·14·30일 안에 같은 묶음을 또 받은 사람의 비율이에요. | registry.ts:154 · AC-10001.6 · AC-10013.1 · notes.md:328 |
| c30 같은 처방 재방문 | 꼬리 글 | 같은 신환 무리로 셈: 30일이 지난 신환 | 첫 내원 뒤 30일이 지난 신환으로 셌어요 | retention.ts:245 |
| c30 같은 처방 재방문 | 표 머리 | 묶음 · 신환 · 7일 · 14일 · 30일 | 처방 묶음 · 첫날 받은 신환 · 7일 안 · 14일 안 · 30일 안 | retention.ts:235 |
| c31 몇 번까지 받나 | 제목 | 몇 번까지 받나 | 치료를 몇 번까지 받나 | registry.ts:155 · AC-10001.2 · notes.md:205 (보고 틀 목록 notes.md:421도) |
| c31 몇 번까지 받나 | 도움말 | 신환이 첫 내원부터 몇 번째 내원까지 왔는지 남은 몫이에요. | 신환이 한 가지 치료를 몇 번 받고 그만두는지 봐요. 처방 묶음마다 그 치료를 마친 신환(마지막으로 받은 뒤 30일 지남)이 몇 번 이상 받았는지 비율로 셌어요. | registry.ts:155 · AC-10001.6 · notes.md:329 |
| c31 몇 번까지 받나 | 머리 글 | {k}회째에 가장 많이 빠져요 ({dropShare}) | {k}번째 치료에 안 온 신환이 가장 많아요 (신환의 {dropShare}) | retention.ts:261 · AC-10030.3(칸 글) · AC-10030.4(요약 4줄 `· {k}회째에 가장 많이 빠져요`도 같이) |
| c31 몇 번까지 받나 | 머리 글 | {k}회째에 가장 많이 빠지는 묶음은 {name}{이에요/예요} ({dropShare}) | {name}에서 {k}번째 치료에 안 온 신환이 가장 많아요 ({name} 신환의 {dropShare}) | retention.ts:294 · AC-10030.3 |
| c31 몇 번까지 받나 | 줄 이름 | 1회 · 2회 · 3회 · 4회 · 5회 · 6회 · 10회 (막대 이름 · 표 머리) | 1번 이상 · 2번 이상 · 3번 이상 · 4번 이상 · 5번 이상 · 6번 이상 · 10번 이상 | retention.ts:253 |
| c31 몇 번까지 받나 | 표 머리 | 평균 | 평균 받은 횟수 | retention.ts:272 |
| c31 몇 번까지 받나 | 안내 글 | 첫 내원부터 다니기를 마친 신환이 없어요 | 치료를 마친 신환(마지막으로 받은 뒤 30일 지남)이 없어요 | retention.ts:287 |
| c32 1회 신환 | 제목 | 1회 신환 | 한 번만 온 신환 | registry.ts:156 · AC-10001.2 · notes.md:206 |
| c32 1회 신환 | 도움말 | 첫 내원 뒤 다음 달 말까지 다시 오지 않은 신환의 몫이에요. | 처음 오고 다시 오지 않은 신환이 얼마나 되는지 달마다 봐요. 그 달 신환 가운데 다음 달 말까지 한 번도 다시 오지 않은 사람의 비율이에요. | registry.ts:156 · AC-10001.6 · AC-10026.5 · notes.md:330 |
| c32 1회 신환 | 표 머리 | 달 · 신환 · 1회 신환 · 몫 | 달 · 신환 · 한 번만 온 신환 · 비율 | retention.ts:327 |
| c33 신환 따라가기 | 제목 | 신환 따라가기 | 지난달 신환, 그 뒤 어땠나 | registry.ts:157 · AC-10001.2 · notes.md:207 (보고 틀 목록 notes.md:426도) |
| c33 신환 따라가기 | 도움말 | 지난달 신환을 다음 달 말까지 따라가 봐요. | 지난달 처음 온 환자들이 이번 달 말까지 다시 왔는지, 몇 번 왔는지 봐요. 지난달 신환마다 첫 내원부터 이번 달 말일(지금은 오늘)까지 온 날을 셌어요. | registry.ts:157 · AC-10001.6 · notes.md:331 |
| c33 신환 따라가기 | 칸 이름 | 다음 달 말까지 다시 온 율 (네 칸 · 표 줄) | 이번 달 말까지 다시 온 비율 | retention.ts:355 · retention.ts:365 · 시안 index.html:845 |
| c33 신환 따라가기 | 칸 이름 | 평균 내원 (네 칸 · 표 줄) | 한 사람 평균 내원 | retention.ts:356 · retention.ts:366 |
| c33 신환 따라가기 | 칸 이름 | 묶음 바꾼 율 (네 칸 · 표 줄) | 다시 와서 새 치료 받은 비율 | retention.ts:357 · retention.ts:367 |
| c33 신환 따라가기 | 칸 이름 | 평균 재방문 간격 (네 칸 · 표 줄) | 내원 사이 평균 날수 | retention.ts:358 · retention.ts:368 |
| c33 신환 따라가기 | 표 머리 | 칸 · 값 | 항목 · 값 | retention.ts:363 |
| c33 신환 따라가기 | 안내 글 | 지난달 신환 칸이 아직 없어요 | 지난달 신환 숫자가 아직 저장되지 않았어요 | retention.ts:341 |
| c34 신환 행방 | 제목 | 신환 행방 | 신환은 다음에 어느 원장님께 왔나 | registry.ts:158 · AC-10001.2 · notes.md:208 (보고 틀 목록 notes.md:426도) |
| c34 신환 행방 | 도움말 | 신환이 다음에 누구에게 왔는지 나눠요. | 신환이 30일 안에 처음 본 원장님께 다시 왔는지, 다른 원장님께 왔는지, 안 왔는지 봐요. 첫 내원 뒤 30일이 지난 신환만, 첫 내원과 다음 내원의 접수 원장님을 견줘 셌어요. | registry.ts:158 · AC-10001.6 · notes.md:332 |
| c34 신환 행방 | 머리 글 | 같은 원장님께 다시 온 신환 {pct} | 신환의 {pct}가 30일 안에 같은 원장님께 다시 왔어요 | retention.ts:403 |
| c34 신환 행방 | 꼬리 글 | 30일이 지난 신환 {total.cohort}명 | 첫 내원 뒤 30일이 지난 신환 {total.cohort}명 | retention.ts:404 |
| c34 신환 행방 | 범례 | 안 옴 (쌓은 막대 · 표 머리) | 30일 안에 안 옴 | retention.ts:380 · 시안 index.html:847 |
| c34 신환 행방 | 표 머리 | 신환 · 명 | 누구 신환 · 신환 수 | retention.ts:407 |
| c35 다니는 환자 수 추이 | 제목 | 다니는 환자 수 추이 | 다니는 환자 수 (달마다) | registry.ts:159 · AC-10001.2 · notes.md:209 (보고 틀 목록 notes.md:421도) |
| c35 다니는 환자 수 추이 | 도움말 | 달마다 최근 90일 안에 한 번이라도 온 환자 수예요. | 꾸준히 다니는 환자가 늘고 있는지 줄고 있는지 봐요. 달마다 그 달 말일까지 최근 90일 안에 한 번이라도 온 사람을 셌어요. | registry.ts:159 · AC-10001.6 · AC-10013.3 · notes.md:333 |
| c35 다니는 환자 수 추이 | 안내 글 | 다니는 환자 칸이 아직 없어요 | 다니는 환자 숫자가 아직 저장되지 않았어요 | retention.ts:421 |
| c38 끊긴 환자의 마지막 치료 | 도움말 | 90일 넘게 안 온 환자가 마지막에 받은 치료를 나눠요. | 어떤 치료를 받은 뒤 환자가 안 오게 됐는지 봐요. 이 기간에 마지막으로 온 뒤 오늘까지 90일 넘게 안 온 환자를 마지막 날 받은 치료로 나눴어요(그래서 최근 30일·90일을 고르면 비어 있어요). | registry.ts:160 · AC-10001.6 · AC-10013.5 · notes.md:334 |
| c38 끊긴 환자의 마지막 치료 | 머리 글 | 마지막 치료 1위: {label} ({pct}) | 끊긴 환자의 {pct}가 마지막에 {label}{을/를} 받았어요 | retention.ts:520 |
| c38 끊긴 환자의 마지막 치료 | 표 머리 | 마지막 치료 · 환자 · 몫 | 마지막 치료 · 환자 · 비율 | retention.ts:523 |
| c38 끊긴 환자의 마지막 치료 | 안내 글 | 90일 넘게 안 온 환자가 없어요 | 이 기간에 마지막으로 온 뒤 90일 넘게 안 온 환자가 없어요 · 최근 30일·90일은 늘 비어요. 더 긴 기간을 골라 주세요 | retention.ts:516 · AC-10013.5 |
| c36 환자 흐름표 | 제목 | 환자 흐름표 | 달마다 새로 온·돌아온·끊긴 환자 | registry.ts:161 · AC-10001.2 · notes.md:211 |
| c36 환자 흐름표 | 도움말 | 달마다 새로 온 · 돌아온 · 계속 다니는 · 끊긴(90일 넘게 안 온) 환자 수예요. | 달마다 환자가 얼마나 새로 들어오고 빠져나가는지 봐요. 그 달 첫 내원은 '새로 온', 90일 넘게 안 오다 온 사람은 '돌아온', 앞 달에도 다니던 사람은 '계속 다니는', 이 달에 90일을 넘긴 사람은 '끊긴'으로 셌어요. | registry.ts:161 · AC-10001.6 · AC-10013.3 · notes.md:335 |
| c36 환자 흐름표 | 머리 글 | {labels[lastAt]} 끊긴 환자 {lost}명 | {labels[lastAt]}에 90일을 넘겨 끊긴 환자 {lost}명 | retention.ts:470 |
| c36 환자 흐름표 | 안내 글 | 환자 흐름 칸이 아직 없어요 | 달마다 환자 숫자가 아직 저장되지 않았어요 | retention.ts:451 |
| c37 신환 달별 남은 비율표 | 제목 | 신환 달별 남은 비율표 | 신환이 몇 달 뒤에도 오나 (첫 내원 달마다) | registry.ts:162 · AC-10001.2 · notes.md:212 (보고 틀 목록 notes.md:423도) |
| c37 신환 달별 남은 비율표 | 도움말 | 첫 내원 달마다 신환이 1·2·3·6달 뒤에도 온 몫이에요. 아직 오지 않은 달은 점으로 둬요. | 어느 달 신환이 오래 다니는지 견줘 봐요. 첫 내원 달마다 신환 가운데 1·2·3·6달 뒤 그 달에 한 번이라도 온 사람의 비율이고, 아직 오지 않은 달은 점(·)으로 둬요. | registry.ts:162 · AC-10001.6 · AC-10013.4 · notes.md:336 |
| c39 F/U 약속 지킴률 | 제목 | F/U 약속 지킴률 | 예약한 날에 왔나요 | registry.ts:163 · AC-10001.2 · notes.md:213 |
| c39 F/U 약속 지킴률 | 도움말 | 예약 탭에 잡힌 예약 날 ±3일 안에 그 환자가 온 몫이에요. | 잡아 둔 예약 날에 환자가 맞춰 오는지 봐요. 예약 탭의 예약(취소·변경 빼고)마다 예약 날 앞뒤 3일 안에 그 환자가 왔으면 지킨 것으로 셌어요. | registry.ts:163 · AC-10001.6 · requirements.md:29('시안과 다르게' 5) · AC-10013.6 |
| c39 F/U 약속 지킴률 | 머리 글 | 예약 날 ±3일 안에 {now.n}건 중 {now.kept}건이 왔어요 | 예약 {now.n}건 중 {now.kept}건은 예약 날 앞뒤 3일 안에 왔어요 | retention.ts:550 |
| c39 F/U 약속 지킴률 | 표 머리 | 나눔 · 예약 · 지킴 · 몫 | 나눈 기준 · 예약 · 지킨 예약 · 비율 | retention.ts:556 |
| c39 F/U 약속 지킴률 | 안내 글 | 기간 안 예약이 없어요 | 이 기간에 셀 예약이 없어요 | retention.ts:535 |
| c39 F/U 약속 지킴률 | 안내 글 | 막대로 보기 (그림 바꾸는 단추 이름) | 치료별로 보기 / 원장님별로 보기 | BoardCard.tsx:164 · retention.ts:553–554 · AC-10022.5 |
| c40 안 온 예약 뒤 다시 옴 | 도움말 | 예약에 안 온 환자가 그 뒤에 다시 온 몫이에요. | 예약에 안 온 환자가 그 뒤 다시 오는지 봐요. 안 온 예약마다 다음 날부터 7·14·30일 안에 그 환자가 왔는지 셌어요. | registry.ts:164 · AC-10001.6 · AC-10013.6 · notes.md:338 |
| c40 안 온 예약 뒤 다시 옴 | 머리 글 | 안 온 예약 뒤 14일 안에 {c.k14}건이 다시 왔어요 | 안 온 예약 가운데 {c.k14}건은 14일 안에 환자가 다시 왔어요 | retention.ts:578 |
| c40 안 온 예약 뒤 다시 옴 | 표 머리 | 날수 · 안 온 예약 · 다시 옴 · 몫 | 며칠 안에 · 안 온 예약 · 다시 온 예약 · 비율 | retention.ts:582 |
| c40 안 온 예약 뒤 다시 옴 | 안내 글 | 기간 안 안 온 예약이 없어요 | 이 기간에 안 온 예약이 없어요 | retention.ts:567 |

### §19-C 진료·처방 · 원장님 · 운영·예약

| 카드 | 자리 | 지금 글 | 바꿀 글 | 근거 |
|---|---|---|---|---|
| 묶음 x1 (구성) | 제목 | 구성 | 많이 한 치료 | registry.ts:55 · notes.md:222-223 · AC-10001.2 · AC-10001.4(requirements.md:63 예시 글) |
| 묶음 x3 (조합·흐름) | 제목 | 조합·흐름 | 함께·다음에 받는 치료 | registry.ts:57 · notes.md:225-226 · AC-10001.2 · AC-10001.4 |
| 묶음 x4 (진단·부위) | 제목 | 진단·부위 | 아픈 부위 | registry.ts:58 · notes.md:227-228 · AC-10001.2 · AC-10001.4 |
| 묶음 d1 (원장님 · 환자·매출) | 제목 | 원장님 · 환자·매출 | 환자·매출 | registry.ts:59 · notes.md:234 · AC-10001.4 · AC-10032.1(requirements.md:279) |
| 묶음 d2 (원장님 · 진료) | 제목 | 원장님 · 진료 | 진료·치료 | registry.ts:60 · notes.md:242 · AC-10001.4 · AC-10032.1 |
| 묶음 o1 (진료 시간) | 제목 | 진료 시간 | 언제 붐비나 | registry.ts:62 · notes.md:261-266 · AC-10001.4 |
| 진료·처방 위 칸 1 | 칸 이름 | 치료 받은 내원 | 치료 받은 내원 비율 ({month}) | registry.ts:270 · notes.md:408 · AC-10001.7(requirements.md:66) |
| 진료·처방 위 칸 2~4 | 칸 이름 | {grp1} · {grp2} · {grp3} | {grp1} 처방 건수 · {grp2} 처방 건수 · {grp3} 처방 건수 | registry.ts:271-273 · notes.md:408 · AC-10001.7 |
| 원장님 위 칸 3 | 칸 이름 | 치료사 예약 | {doc3} 매출 | registry.ts:278 · AC-10032.2(requirements.md:280) |
| 원장님 위 칸 4 | 칸 이름 | 다시 예약 (14일) | {doc4} 매출 | registry.ts:279 · AC-10032.2 |
| 운영·예약 위 칸 2 | 칸 이름 | 예약 안 옴률 ({month}) | 예약하고 안 온 비율 ({month}) | registry.ts:283 · notes.md:410 · AC-10001.7 · 시안과 다르게 정한 것 14(requirements.md:39) |
| 운영·예약 위 칸 3 | 칸 이름 | 놓친 매출 | 예약 안 와서 놓친 매출 | registry.ts:284 · notes.md:410 · AC-10001.7 |
| 운영·예약 위 칸 4 | 칸 이름 | 예약하고 온 몫 | 예약하고 온 비율 | registry.ts:285 · notes.md:410 · AC-10001.7 · 시안과 다르게 정한 것 7(requirements.md:31) |
| cRX 처방별 한눈에 | 도움말 | 묶음과 코드마다 환자·내원·매출과 재방문율·1회 비율을 한 표에 모았어요. 재방문율·1회 비율은 비트 PC가 계산해 저장본에 넣어요. | 처방마다 몇 명이 받았고 매출이 얼마인지, 다시 왔는지를 한 표로 봐요. '7·14·30일 안 다시 받음'은 그 처방을 처음 받은 신환이 그 날수 안에 같은 처방을 다시 받은 비율이고, '한 번만 받음'은 한 번 받고 다시 안 받은 비율이에요. | registry.ts:167 · notes.md:342 · AC-10001.6(requirements.md:65) |
| cRX 처방별 한눈에 | 표 머리 | 처방 · 환자 · 신환 · 재진 · 내원(건) · 매출 · 건당 · 7일 · 14일 · 30일 · 1회 비율 · {비교} 대비 | 처방 · 환자 (명) · 신환 (명) · 재진 (건) · 내원 (건) · 매출 · 한 번 평균 진료비 · 7일 안 다시 받음 · 14일 안 다시 받음 · 30일 안 다시 받음 · 한 번만 받음 · {비교}보다 내원 | models/rx.ts:138 · AC-10014.2(requirements.md:157) · notes.md:414 |
| cRX 처방별 한눈에 | 머리 글 | 처방 {n}묶음 · 코드 {m}개 | 처방 묶음 {n}개 · 코드 {m}개를 한 표에 모았어요 | models/rx.ts:165 |
| cRX 처방별 한눈에 | 머리 글 | {처방} · 환자 {n}명 · 내원 {m}건 | {처방}: 환자 {n}명이 모두 {m}건 받았어요 | models/rx.ts:171 · models/rx.ts:176 |
| cRX 처방별 한눈에 | 안내 글 | 줄을 누르면 그 처방으로 봐요 · ▸ 를 누르면 코드가 펼쳐져요 · 머리 칸을 누르면 줄 세우기 | 줄을 누르면 다른 카드도 그 처방 숫자로 바뀌어요 · ▸를 누르면 코드가 펼쳐져요 · 맨 위 칸 이름을 누르면 큰 차례로 줄 세워요 | viz/Table.tsx:91 · AC-10014.2 · notes.md:414 |
| c42 묶음별 추세 | 제목 | 묶음별 추세 | 어떤 치료가 늘었나요? | registry.ts:168 · notes.md:221 · AC-10001.2 |
| c42 묶음별 추세 | 도움말 | 묶음마다 신환(사람)과 재진(건)을 세고, 환자 가운데 그 묶음을 받은 몫을 견줘요. | 치료 묶음마다 신환·재진이 얼마나 받았고 앞 기간보다 늘었는지 봐요. 신환은 사람 수, 재진은 내원 건수로 세고, 전체 내원 100건 가운데 몇 건이 그 치료를 받았는지도 보여요. | registry.ts:168 · notes.md:343 · AC-10001.6 |
| c42 묶음별 추세 | 표 머리 | 묶음 · 신환 (명) · 재진 (건) · 환자 대비 · {비교} 대비 | 치료 묶음 · 신환 (명) · 재진 (건) · 전체 내원 중 · {비교}보다 | models/rx.ts:198 |
| c42 묶음별 추세 | 머리 글 | {묶음}이 가장 많이 늘었어요 (▲ {n}%) | {묶음}이 {비교}보다 가장 많이 늘었어요 (건수 ▲ {n}%) | models/rx.ts:210 |
| c45 치료 건수 | 도움말 | 묶음마다 처방 건수를 세요. | 어떤 치료를 가장 많이 했는지 봐요. 치료 묶음마다 처방한 건수를 세요. | registry.ts:169 · notes.md:344 · AC-10001.6 |
| c45 치료 건수 | 표 머리 | 묶음 · 건수 · {비교} 대비 | 치료 묶음 · 건수 · {비교}보다 | models/rx.ts:222 |
| c46 진료만 온 비율 | 제목 | 진료만 온 비율 | 진찰·약만 받고 간 비율 | registry.ts:170 · notes.md:223 · AC-10001.2 |
| c46 진료만 온 비율 | 도움말 | 치료 없이 진찰·약만 받은 내원의 몫이에요. 낮을수록 치료를 많이 받은 거예요. | 치료 없이 진찰·약만 받고 간 내원이 얼마나 되는지 봐요(낮을수록 치료를 많이 받은 거예요). 달마다 내원 100건 가운데 치료 묶음 처방이 하나도 없는 내원이 몇 건인지 세요. | registry.ts:170 · notes.md:345 · AC-10001.6 |
| c46 진료만 온 비율 | 꼬리 글 | 치료 없이 진찰·약만 받은 내원 {n}건 | {M월} 내원 {전체}건 가운데 {n}건이 진찰·약만 받았어요 | models/rx.ts:364 · models/rx.ts:341(달 자료가 없을 때는 {M월} 대신 {기간}) |
| c46 진료만 온 비율 | 표 머리 | 달 · 진료만 온 비율 · 진료만 온 내원 · 내원 | 달 · 진찰·약만 비율 · 진찰·약만 받은 내원 · 전체 내원 | models/rx.ts:342 · models/rx.ts:350 |
| c46 진료만 온 비율 | 범례 | 진료만 온 비율 | 진찰·약만 비율 | models/rx.ts:363 |
| c43 처방 골라 보기 | 표 머리 | 코드 · 이름 · 건수 · 신환 · 재진 · {비교} 대비 | 코드 · 이름 · 건수 · 신환 (명) · 재진 (건) · {비교}보다 | models/rx.ts:243 |
| c44 함께 받은 치료 | 도움말 | 줄의 치료를 받은 날 칸의 치료도 함께 받은 몫이에요. | 어떤 치료를 같은 날 함께 받는지 봐요. 왼쪽 치료를 받은 날 100번 가운데 위쪽 치료도 받은 날이 몇 번인지 세요. | registry.ts:172 · notes.md:347 · AC-10001.6 |
| c44 함께 받은 치료 | 표 머리 | 치료 | 이 치료를 받은 날 | models/rx.ts:292 |
| c44 함께 받은 치료 | 머리 글 | {A} 받은 날 {n}%는 {B}도 받아요 | {A}를 받은 날 가운데 {n}%는 {B}도 함께 받아요 | models/rx.ts:307 |
| c47 치료 넘어감 흐름 | 제목 | 치료 넘어감 흐름 | 신환이 다음 번에 바꾼 치료 | registry.ts:173 · notes.md:226 · AC-10001.2 |
| c47 치료 넘어감 흐름 | 도움말 | 신환이 첫 치료 뒤 다음 내원에 다른 묶음으로 바꾼 몫이에요. | 신환이 첫날 받은 치료에서 다음 번에 어떤 치료로 바꾸는지 봐요. 첫날 그 치료를 받은 신환 가운데 다음 내원에 다른 치료 묶음을 받은 사람이 몇 %인지 세요. | registry.ts:173 · notes.md:348 · AC-10001.6 |
| c47 치료 넘어감 흐름 | 표 머리 | 첫 치료 · 다음 치료 · 몫 | 첫날 치료 · 다음 번 치료 · 첫날 그 치료 받은 신환 중 | models/rx.ts:395 |
| c48 상병·부위별 환자·매출 | 제목 | 상병·부위별 환자·매출 | 아픈 부위별 환자·매출 | registry.ts:174 · notes.md:227 · AC-10001.2 |
| c48 상병·부위별 환자·매출 | 도움말 | 주 상병 코드를 부위로 묶어 환자(사람)와 매출을 세요. | 어느 부위가 아파서 온 환자가 많고 매출이 큰지 봐요. 내원 때 적은 주상병 코드를 부위로 묶어 세고, 한 환자는 그 기간 가장 많이 온 부위 하나로만 세요. | registry.ts:174 · notes.md:349 · AC-10001.6 · requirements.md:43 |
| c48 상병·부위별 환자·매출 | 머리 글 | {부위} 환자가 가장 많아요 ({n}%) | {부위} 환자가 가장 많아요 (전체 환자의 {n}%) | models/rx.ts:451 |
| c49 진단 × 치료 짝 | 제목 | 진단 × 치료 짝 | 부위마다 많이 받는 치료 | registry.ts:175 · notes.md:228 · AC-10001.2 |
| c49 진단 × 치료 짝 | 도움말 | 부위마다 내원 가운데 그 묶음을 받은 몫이에요. | 아픈 부위마다 어떤 치료를 많이 받는지 봐요. 부위마다 내원 100건 가운데 그 치료 묶음을 받은 내원이 몇 건인지 세요. | registry.ts:175 · notes.md:350 · AC-10001.6 |
| c49 진단 × 치료 짝 | 머리 글 | {부위} 환자는 {치료}를 더 많이 받아요 ({n}%) | {부위} 환자는 다른 부위보다 {치료}를 더 많이 받아요 (내원의 {n}%) | models/rx.ts:479 |
| c24 신환 원장님 나눔 | 제목 | 신환 원장님 나눔 | 원장님별 신환 | registry.ts:178 · notes.md:234 · AC-10001.2 |
| c24 신환 원장님 나눔 | 도움말 | 신환 첫 내원의 접수 원장님으로 나눠요. | 신환이 어느 원장님께 처음 왔는지 봐요. 신환 첫 내원 때 접수에서 정한 원장님으로 나눠 사람 수를 세요. | registry.ts:178 · notes.md:354 · AC-10001.6 |
| c56 진료일 하루당 진료비 | 제목 | 진료일 하루당 진료비 | 원장님 하루 평균 매출 | registry.ts:179 · notes.md:235 · AC-10001.2 |
| c56 진료일 하루당 진료비 | 도움말 | 원장님 매출 ÷ 그 원장님이 진료한 날수예요. | 원장님마다 진료한 날 하루에 평균 얼마를 벌었는지 봐요. 그 원장님 매출을 그 원장님이 진료한 날수로 나눠요. | registry.ts:179 · notes.md:355 · AC-10001.6 |
| c56 진료일 하루당 진료비 | 표 머리 | 원장님 · 진료일 · 매출 · 하루당 진료비 | 원장님 · 진료한 날 · 매출 · 하루 평균 매출 | models/people.ts:209 |
| c58 오래 다니는 환자 | 도움말 | 6달 넘게 꾸준히 다니는 환자를 담당 원장님으로 나눠요. | 꾸준히 다니는 환자가 원장님마다 몇 명인지 봐요. 첫 내원이 6달 넘었고 최근 6달 가운데 4달 이상 온 환자를, 그 환자를 가장 많이 본 원장님으로 세요. | registry.ts:180 · notes.md:356 · AC-10001.6 · AC-10015.3(requirements.md:165) |
| c59 원장님별 비급여 몫 | 제목 | 원장님별 비급여 몫 | 원장님별 매출 중 비급여 비율 | registry.ts:181 · notes.md:237 · AC-10001.2 |
| c59 원장님별 비급여 몫 | 도움말 | 원장님 매출 가운데 비급여 몫이에요. | 원장님마다 매출에서 비급여가 얼마나 되는지 봐요. 그 원장님 환자가 낸 비급여 금액을 그 원장님 매출로 나눠요. | registry.ts:181 · notes.md:357 · AC-10001.6 |
| c59 원장님별 비급여 몫 | 머리 글 | {원장님} {n}% · {원장님} {n}% | 매출 중 비급여: {원장님} {n}% · {원장님} {n}% | models/people.ts:233-236 |
| c59 원장님별 비급여 몫 | 꼬리 글 | 전체 {n}% | 병원 전체 {n}% | models/people.ts:238 |
| c59 원장님별 비급여 몫 | 표 머리 | 원장님 · 비급여 · 매출 · 비급여 몫 | 원장님 · 비급여 · 매출 · 매출 중 비급여 | models/people.ts:240 |
| c50 원장님별 환자·매출 | 도움말 | 내원과 매출 모두 접수 원장님으로 나눠요(수납 원장님과 다르면 접수 원장님을 따라요). 두 원장님께 모두 온 환자는 한 번만 세요. | 원장님마다 환자·내원·매출이 얼마인지 봐요. 접수 원장님 기준으로 나누고(수납 원장님과 달라도 접수를 따라요), 두 원장님께 모두 온 환자는 합계에서 한 번만 세요. | registry.ts:182 · notes.md:358 · AC-10001.6 · AC-10009.2(requirements.md:121) |
| c50 원장님별 환자·매출 | 표 머리 | 원장님 · 환자 · 신환 · 내원 · 매출 · 건당 진료비 · 매출 몫 | 원장님 · 환자 · 신환 · 내원 · 매출 · 한 번 평균 진료비 · 매출 중 비율 | models/people.ts:144 |
| c50 원장님별 환자·매출 | 머리 글 | {원장님} {n}만원 · {원장님} {n}만원 | 매출 {원장님} {n}만원 · {원장님} {n}만원 (매출을 모르면 '내원 {원장님} {n}건 · …') | models/people.ts:166 |
| c51 원장님별 예약·전환 | 제목 | 원장님별 예약·전환 | 원장님별 Block·물리치료 받은 내원 | registry.ts:183 · notes.md:239 · AC-10001.2 |
| c51 원장님별 예약·전환 | 도움말 | 수납일지 마감한 날의 예약 표시로 세요. | 원장님마다 신환·90일초진·재진이 Block·물리치료를 얼마나 받았는지 봐요. 수납일지를 마감한 날만, 수납일지 설정에서 고른 Block·물리치료 묶음으로 세요. | registry.ts:183 · notes.md:359 · AC-10001.6 |
| c51 원장님별 예약·전환 | 표 머리 | 원장님 · 내원 · 신환 · 90일초진 · Block · 물리치료 · 신환+Block · 90일+Block · 재진+Block | 원장님 · 내원 · 신환 · 90일초진 · Block · 물리치료 · 신환 중 Block · 90일초진 중 Block · Block 중 재진 | models/people.ts:283 |
| c51 원장님별 예약·전환 | 머리 글 | 신환 Block 전환: {원장님} {n}% · … | 신환 중 Block 받은 비율: {원장님} {n}% · … | models/people.ts:311 |
| c51 원장님별 예약·전환 | 꼬리 글 | 수납일지 Block·물리치료 묶음으로 센 수예요(수납일지에서 고친 체크는 안 들어가요). | 괄호 안 %는 앞 네 칸은 내원 가운데, 뒤 세 칸은 칸 이름의 '중' 앞에 적힌 사람 가운데 비율이에요. 수납일지에서 고친 체크는 안 들어가요. | models/people.ts:317 |
| c52 원장님별 1회 신환 | 도움말 | 달마다 원장님 신환 가운데 다시 오지 않은 몫이에요. | 원장님마다 신환이 한 번 오고 다시 안 오는 일이 얼마나 되는지 봐요(줄수록 좋아요). 달마다 그 원장님 신환 가운데 그 달 말일까지 다시 오지 않은 사람 비율이에요. | registry.ts:184 · notes.md:360 · AC-10001.6 |
| c52 원장님별 1회 신환 | 머리 글 | {M월}: {원장님} {n}% · … | {M월} 다시 안 온 신환: {원장님} {n}% · … | models/people.ts:352 |
| c52 원장님별 1회 신환 | 칸 이름 | {n}% ({once}/{신환}명) | {n}% ({신환}명 중 {once}명) | models/people.ts:339 |
| c52 원장님별 1회 신환 | 꼬리 글 | 신환 가운데 그 달 말일까지 다시 오지 않은 몫(줄수록 좋아요) | 신환 가운데 그 달 말일까지 다시 오지 않은 사람 비율이에요. 줄수록 좋아요. | models/people.ts:357 |
| c60 원장님별 목표 | 도움말 | 설정에서 원장님마다 달 목표를 적으면 채운 만큼 보여요. | 원장님마다 이번 달 목표를 얼마나 채웠는지 봐요. 설정에 적은 내원·신환·매출 목표와 지금까지 숫자를 견줘요. | registry.ts:185 · notes.md:361 · AC-10001.6 |
| c60 원장님별 목표 | 표 머리 | 목표 · 채움 · 목표 값 | 목표 · 채운 비율 · 목표 숫자 | models/people.ts:394 |
| c60 원장님별 목표 | 꼬리 글 | {M월} 목표 대비 | {M월} 목표를 얼마나 채웠나 | models/people.ts:393 |
| c53a 원장님별 F/U 적은 몫 | 제목 | 원장님별 F/U 적은 몫 | 치료 뒤 30일 안에 다시 왔나요? | registry.ts:186 · notes.md:242 · AC-10001.2 |
| c53a 원장님별 F/U 적은 몫 | 도움말 | 차트 F/U 날 칸을 아직 읽지 못해, 원장님마다 첫째 처방 묶음을 받은 뒤 30일 안에 다시 온 몫으로 대신 보여요. | 원장님마다 치료 받은 환자가 한 달 안에 다시 오는지 봐요. 첫째 처방 묶음을 받은 뒤 30일 안에 다시 온 비율을 달마다 세요(차트에 적은 다음 진료 날은 아직 못 읽어요). | registry.ts:186 · notes.md:362 · AC-10001.6 · 시안과 다르게 정한 것 15(requirements.md:43) |
| c53a 원장님별 F/U 적은 몫 | 머리 글 | {M월}: {원장님} {n}% · … | {M월} 30일 안에 다시 온 비율: {원장님} {n}% · … | models/people.ts:419-422 |
| c53a 원장님별 F/U 적은 몫 | 꼬리 글 | {묶음} 받은 뒤 30일 안에 다시 온 몫이에요(차트 F/U 날 칸은 아직 읽지 못해요). | {묶음} 받은 뒤 30일 안에 다시 온 비율이에요. | models/people.ts:424 |
| c53b 원장님별 신환 재방문 | 도움말 | 원장님 신환이 7·14·30일 안에 다시 온 몫이에요(같은 신환 무리). | 원장님마다 신환이 7·14·30일 안에 다시 왔는지 봐요. 30일이 다 지난 같은 신환들로만 세서 세 숫자를 바로 견줄 수 있어요. | registry.ts:187 · notes.md:363 · AC-10001.6 |
| c53b 원장님별 신환 재방문 | 머리 글 | 30일 재방문: {원장님} {n}% · … | 30일 안에 다시 온 신환: {원장님} {n}% · … | models/people.ts:465 |
| c53b 원장님별 신환 재방문 | 칸 이름 | {n}% ({within}/{cohort}명) | {n}% ({cohort}명 중 {within}명) | models/people.ts:455 |
| c53b 원장님별 신환 재방문 | 안내 글 | 이 처방으로 만든 신환 재방문 줄이 없어요. 처방 거르기를 끄고 줄을 더하면 다음에 불러올 때 보여요. | 이 처방으로 센 줄이 아직 없어요. 처방 고르기를 '처방 전체'로 돌리고 아래 '볼 처방 더하기'에서 이 처방을 더하면 다음에 불러올 때 보여요. | models/people.ts:442 |
| c53c 원장님별 처방 비교 | 도움말 | 원장님 내원 가운데 그 묶음을 처방한 몫이에요. | 원장님마다 어떤 치료를 더 많이 처방하는지 봐요. 그 원장님 내원 100건 가운데 그 치료 묶음을 처방한 내원이 몇 건인지 세요. | registry.ts:188 · notes.md:364 · AC-10001.6 |
| c53c 원장님별 처방 비교 | 표 머리 | 묶음 · {원장님…} · 차이 | 치료 묶음 · {원장님…} · 100건당 차이 | models/people.ts:497 |
| c53c 원장님별 처방 비교 | 칸 이름 | {n}%p | {n}건 | models/people.ts:498 · AC-10004.3(requirements.md:87) |
| c53c 원장님별 처방 비교 | 머리 글 | {묶음}: {원장님} {n}%p 더 많아요 | {묶음}: {원장님} 쪽이 내원 100건마다 {n}건 더 처방해요 | models/people.ts:507 |
| c53c 원장님별 처방 비교 | 꼬리 글 | 원장님 진료 100건 가운데 그 묶음을 처방한 몫 | 원장님 내원 100건 가운데 그 치료를 처방한 건수(%)예요 | models/people.ts:509 |
| c53d 원장님별 총투여량 | 제목 | 원장님별 총투여량 | 원장님별 총 투여량 | registry.ts:189 · notes.md:245 · AC-10001.2 |
| c53d 원장님별 총투여량 | 도움말 | 보는 기간에 처방한 주사 약 양을 원장님마다 더해요. | 원장님마다 고른 약·처방의 총 투여량을 봐요. 아래에서 더한 처방 코드마다 투여량에 일수를 곱해 원장님마다 더해요. 시술처럼 한 번에 2~3씩 적는 코드는 총 투여량이 건수보다 커요. | registry.ts:189 · notes.md:365 · AC-10001.6 |
| c53d 원장님별 총투여량 | 표 머리 | 줄 | 원장님 | models/people.ts:515 |
| c53d 원장님별 총투여량 | 머리 글 | 총투여량 줄을 만들면 보여요 · 줄 {n}개 · 보는 기간 합계 | 아래에서 볼 약을 더하면 보여요 · 약·처방 {n}가지 · 보는 기간 총 투여량 | models/people.ts:526 |
| c55 여러 묶음 치료율 | 제목 | 여러 묶음 치료율 | 원장님별 신환·재진 치료율 | registry.ts:190 · notes.md:246 · AC-10001.2 |
| c55 여러 묶음 치료율 | 도움말 | 원장님마다 신환·재진 가운데 그날 처방 묶음(앞 3개)을 받은 몫이에요. | 원장님마다 신환·재진 환자가 그날 주사·도수 같은 치료를 얼마나 받았는지 봐요. [묶음 고르기]로 고른 처방 묶음마다(처음엔 주사·도수가 든 묶음부터 3개), 신환(또는 재진) 가운데 그날 그 묶음을 받은 비율을 세요. | registry.ts:190 · notes.md:366 · AC-10001.6 · 시안과 다르게 정한 것 15(requirements.md:43) · REQ-10053 AC-10053.16(docs/mockups/board-group-pick/notes.md) |
| c55 여러 묶음 치료율 | 표 머리 | {묶음} 신환 · {묶음} 재진 | 신환 중 {묶음} · 재진 중 {묶음} | models/people.ts:552 |
| c55 여러 묶음 치료율 | 머리 글 | {묶음} 재진치료율: {원장님} {n}% · … | 재진 중 {묶음} 받은 비율: {원장님} {n}% · … | models/people.ts:558 |
| c55 여러 묶음 치료율 | 꼬리 글 | 신환·재진 가운데 그날 그 묶음을 받은 몫(원장님 = 접수할 때 정한 진료의) | 신환·재진 가운데 그날 그 묶음을 받은 비율이에요(원장님은 접수 때 정한 원장님). | models/people.ts:560 |
| c54 주차별 치료율 | 제목 | 주차별 치료율 | 주마다 주사·도수 받은 비율 | registry.ts:191 · notes.md:247 · AC-10001.2 |
| c54 주차별 치료율 | 도움말 | 주마다 원장님 내원 가운데 주사·도수를 받은 몫이에요. 이번 주는 집계 중이에요. | 원장님마다 주사·도수 같은 치료를 받은 환자 비율이 주마다 어떻게 바뀌는지 봐요. [묶음 고르기]로 고른 처방 묶음마다(처음엔 주사·도수가 든 묶음부터 2개), 주마다 그 원장님 신환·재진 가운데 그날 그 묶음을 받은 비율이고, 이번 주는 아직 세는 중이에요. | registry.ts:191 · notes.md:367 · AC-10001.6 · REQ-10053 AC-10053.16(docs/mockups/board-group-pick/notes.md) |
| c54 주차별 치료율 | 표 머리 | {원장님} {묶음}율 | {원장님} · {묶음} 받은 비율 | models/people.ts:600 |
| c54 주차별 치료율 | 머리 글 | {주}: {원장님} {묶음}율 {n}% | {주} {원장님} 환자 가운데 {묶음} 받은 비율 {n}% | models/people.ts:607 |
| c54 주차별 치료율 | 꼬리 글 | 주마다 원장님 내원 가운데 그 묶음을 받은 몫 | 주마다 원장님 내원 가운데 그 묶음을 받은 비율이에요 | models/people.ts:609 |
| c57 원장님별 시간대 부하 | 제목 | 원장님별 시간대 부하 | 원장님별 바쁜 시간 | registry.ts:192 · notes.md:248 · AC-10001.2 |
| c57 원장님별 시간대 부하 | 도움말 | 원장님마다 시간대별 하루 평균 접수예요. | 원장님마다 몇 시에 환자가 많이 몰리는지 봐요. 시간마다 그 원장님 접수 건수를 그 원장님이 진료한 날수로 나눈 하루 평균이에요. | registry.ts:192 · notes.md:368 · AC-10001.6 |
| c57 원장님별 시간대 부하 | 범례 | 9 · 10 · … · 18 | 9시 · 10시 · … · 18시 | models/people.ts:274 |
| c57 원장님별 시간대 부하 | 머리 글 | {원장님} {h}시가 가장 바빠요 (하루 {n}건) | {원장님} {h}시가 가장 바빠요 (하루 평균 접수 {n}건) | models/people.ts:273 |
| c57 원장님별 시간대 부하 | 꼬리 글 | 시간대별 하루 평균 접수(9시 앞은 9시, 18시 뒤는 18시 칸) | 하루 평균 접수 건수예요. 9시 전 접수는 9시 칸, 18시 뒤 접수는 18시 칸에 넣었어요. | models/people.ts:275 |
| c53a · c53c · c55 · c54 | 안내 글 | '묶음별 추세'에서 처방 묶음을 만들고 다시 불러오면 보여요. | 처방 묶음이 아직 없어요. 처방 묶음을 만든 뒤 다시 불러오면 보여요. | models/people.ts:409 · 490 · 545 · 593 |
| c70 시간대별 접수 | 도움말 | 요일 × 시로 하루 평균 접수 건수예요. | 무슨 요일 몇 시에 환자가 많이 오는지 봐요. 요일·시간마다 접수 건수를 그 요일에 진료한 날수로 나눈 하루 평균이에요. | registry.ts:202 · notes.md:379 · AC-10001.6 |
| c69 요일별 내원 | 도움말 | 요일마다 하루 평균 접수 건수예요. | 무슨 요일에 환자가 많이 오는지 봐요. 요일마다 접수 건수를 그 요일에 진료한 날수로 나눈 하루 평균이에요. | registry.ts:203 · notes.md:380 · AC-10001.6 |
| c69 요일별 내원 | 꼬리 글 | {비교} {n}건 → {기간} {n}건 | 하루 평균 내원 {비교} {n}건 → {기간} {n}건 | models/ops.ts:201 |
| c75 진료시간 밖 접수 | 도움말 | 병원 정보에 적은 진료시간 기준으로 문 열기 전 · 점심시간 · 닫기 30분 전에 들어온 접수예요. | 문 열기 전·점심시간·닫기 직전에 접수가 얼마나 들어오는지 봐요. 병원 정보에 적은 진료시간으로 나눠 세고, 닫은 뒤 접수도 '닫기 30분 전'에 넣어요. | registry.ts:204 · notes.md:381 · AC-10001.6 |
| c75 진료시간 밖 접수 | 범례 | 닫기 30분 전 | 닫기 30분 전·닫은 뒤 | models/ops.ts:24 · AC-10016.2(requirements.md:172) |
| c75 진료시간 밖 접수 | 표 머리 | 때 · 접수 | 언제 · 접수 (건) | models/ops.ts:271 |
| c76 직원 1명당 환자 | 제목 | 직원 1명당 환자 | 직원 1명이 맡는 접수 | registry.ts:205 · notes.md:264 · AC-10001.2 |
| c76 직원 1명당 환자 | 도움말 | 시간대별 접수 ÷ 근무표의 그 시간 근무 인원이에요. | 몇 시에 직원 한 명이 가장 바쁜지 봐요. 시간마다 하루 평균 접수 건수를 근무표의 그 시간 근무 인원으로 나눠요. | registry.ts:205 · notes.md:382 · AC-10001.6 |
| c76 직원 1명당 환자 | 머리 글 | {h}시에 직원 1명이 {n}건을 맞아요 | {h}시가 가장 바빠요: 직원 1명이 하루 평균 {n}건을 맞아요 | models/ops.ts:287 |
| c76 직원 1명당 환자 | 범례 | 9 · 10 · … | 9시 · 10시 · … | models/ops.ts:288 |
| c76 직원 1명당 환자 | 표 머리 | 시 · 직원 1명당 접수 | 시간 · 직원 1명이 맞은 접수 (하루 평균) | models/ops.ts:291 |
| c77 계절 겹쳐 보기 | 제목 | 계절 겹쳐 보기 | 해마다 같은 달 내원 견주기 | registry.ts:206 · notes.md:265 · AC-10001.2 |
| c77 계절 겹쳐 보기 | 도움말 | 해마다 같은 달 내원을 겹쳐 봐요. 올해 12월은 집계 중이라 빼요. | 올해가 작년·재작년 같은 달보다 환자가 많은지 봐요. 달마다 내원 건수를 해마다 선 하나로 그리고, 이번 달은 아직 세는 중이라 빼요. | registry.ts:206 · notes.md:383 · AC-10001.6 |
| c71 휴일 앞뒤 | 제목 | 휴일 앞뒤 | 연휴 앞뒤 날 내원 | registry.ts:207 · notes.md:266 · AC-10001.2 |
| c71 휴일 앞뒤 | 도움말 | 평소 날과 연휴 전날 · 다음 날의 하루 내원을 견줘요. | 연휴 전날·다음 날에 환자가 평소보다 많이 오는지 봐요. 그런 날의 하루 평균 내원을 평소 날과 견주고, 연휴는 공휴일이 든 쉬는 날만 세요. | registry.ts:207 · notes.md:384 · AC-10001.6 |
| c71 휴일 앞뒤 | 칸 이름 | 아직 적어요 | 날이 5일보다 적어 아직 몰라요 | models/ops.ts:364 |
| c97 예약 vs 그냥 온 환자 | 제목 | 예약 vs 그냥 온 환자 | 예약하고 온 비율 | registry.ts:208 · notes.md:267 · AC-10001.2 |
| c97 예약 vs 그냥 온 환자 | 도움말 | 그날 내원 가운데 예약하고 온 몫이에요. | 오는 환자 가운데 예약하고 온 사람이 얼마나 되는지 봐요. 내원 가운데 그날 그 환자 예약이 예약 탭에 있던 내원의 비율이에요. | registry.ts:208 · notes.md:385 · AC-10001.6 |
| c97 예약 vs 그냥 온 환자 | 범례 | 그냥 옴 | 예약 없이 옴 | models/ops.ts:487 |
| c97 예약 vs 그냥 온 환자 | 줄 이름 | 그냥 옴 | 예약 없이 옴 | models/ops.ts:495 |
| c97 예약 vs 그냥 온 환자 | 표 머리 | 구분 · 내원 · 몫 | 구분 · 내원 (건) · 비율 | models/ops.ts:492 |
| c98 안 옴·취소로 놓친 매출 | 제목 | 안 옴·취소로 놓친 매출 | 예약하고 안 와서 놓친 매출 | registry.ts:209 · notes.md:268 · AC-10001.2 |
| c98 안 옴·취소로 놓친 매출 | 도움말 | 안 온 예약 건수 × 그 종류 평균 진료비예요. | 예약하고 안 온 환자 때문에 놓쳤을 매출을 어림해 봐요. 안 온 예약마다 같은 종류 예약으로 온 환자가 낸 평균 진료비를 더해요. | registry.ts:209 · notes.md:386 · AC-10001.6 |
| c98 안 옴·취소로 놓친 매출 | 꼬리 글 | 안 온 예약 {n}건 × 종류별 평균 진료비 | 안 온 예약 {n}건에 같은 종류 예약 평균 진료비를 곱해 어림했어요 | models/ops.ts:517 |
| c93 12달 예약·취소·안 옴 | 도움말 | 예약 탭의 달마다 예약 건수예요. 아래 줄은 마지막 다 찬 달의 비율이에요. | 달마다 예약이 몇 건이고 그 가운데 얼마나 취소하거나 안 왔는지 봐요. 예약 탭에 적은 예약을 달마다 세고, 아래 줄은 다 끝난 지난달의 비율이에요. | registry.ts:210 · notes.md:387 · AC-10001.6 |
| c93 12달 예약·취소·안 옴 | 꼬리 글 | {M월} 취소율 {a} · 변경율 {b} · 안 옴률 {c} | {M월} 예약 가운데 취소 {a} · 날짜 바꿈 {b} · 안 옴 {c} | models/ops.ts:425 |
| c93 12달 예약·취소·안 옴 | 표 머리 | 달 · 예약 · 취소 · 변경 · 안 옴 · 취소율 · 변경율 · 안 옴률 | 달 · 예약 · 취소 · 날짜 바꿈 · 안 옴 · 취소 비율 · 날짜 바꾼 비율 · 안 온 비율 | models/ops.ts:428 |
| c93 12달 예약·취소·안 옴 | 범례 | 예약 · 취소율 · 변경율 · 안 옴률 | 예약 · 취소 비율 · 날짜 바꾼 비율 · 안 온 비율 | models/ops.ts:403-406 |
| c94 종류별 예약 | 도움말 | 예약 종류마다 예약 건수와 안 옴률이에요. | 어떤 예약에서 안 오는 환자가 많은지 봐요. 예약 탭의 예약 종류마다 예약 건수와 그 가운데 안 온 비율을 세요. | registry.ts:211 · notes.md:388 · AC-10001.6 |
| c94 종류별 예약 | 표 머리 | 종류 · 예약 · 취소 · 안 옴률 | 예약 종류 · 예약 · 취소 · 안 온 비율 | models/ops.ts:449 |
| c94 종류별 예약 | 머리 글 | {종류} 예약 안 옴률이 가장 높아요 ({n}%) | {종류} 예약에서 안 온 비율이 가장 높아요 ({n}%) | models/ops.ts:456 |
| c96 예약 미리 잡는 날수 | 제목 | 예약 미리 잡는 날수 | 예약을 며칠 전에 잡나요? | registry.ts:212 · notes.md:271 · AC-10001.2 |
| c96 예약 미리 잡는 날수 | 도움말 | 예약을 만든 날과 예약한 날 사이 날수예요. | 환자가 예약을 보통 며칠 전에 잡는지 봐요. 예약을 적은 날부터 예약 날까지 며칠인지로 나눠 세요. | registry.ts:212 · notes.md:389 · AC-10001.6 |
| c96 예약 미리 잡는 날수 | 표 머리 | 미리 잡은 날 · 예약 · 몫 | 며칠 전에 잡았나 · 예약 (건) · 비율 | models/ops.ts:538 |
| c96 예약 미리 잡는 날수 | 머리 글 | {때}에 잡는 예약이 가장 많아요 ({n}%) | {때}에 잡는 예약이 가장 많아요 (전체 예약의 {n}%) | models/ops.ts:536 |
| 운영·예약 카드(70 · 69 · 77 · 75 · 97 · 98 · 96) | 안내 글 | 진료 줄은 서버에 저장하지 않아서, 비트 PC에서 불러온 화면에서만 볼 수 있어요. | 환자 한 명 한 명의 기록은 병원 PC 밖에 두지 않아서, 비트가 깔린 PC에서 불러온 화면에서만 볼 수 있어요. | models/ops.ts:29 |
| 공통: 46 · 97 변화, 93 네 칸, 진료·처방 위 칸 1 | 머리 글 | ▲ {n}%p · – 0%p | {앞 값}%에서 {지금 값}%로 (▲·▼와 색은 그대로) | format.ts:72-77 · AC-10004.3(requirements.md:87) |

## 20. 쉬운 그림으로 바꾸는 카드 (TASK-31~36 · TASK-27)
셈은 지금 값 그대로다. 아래에 없는 값이 필요하면 그 카드는 지금 그림을 두고 보고에 적는다. `{p}%`는 지금 그 카드가 쓰는 비율 글 꼴 그대로다. 표로 보기(table)는 지금 그대로 둔다(모든 숫자가 남는다).
- 13 매출 쏠림 → `sentences` 세 줄: `진료비를 많이 낸 환자 10명 중 1명({k}명)이 매출의 {a}를 냈어요` · `10명 중 2명({k}명)이 {b}를 냈어요` · `절반({k}명)이 {c}를 냈어요`(전체 줄 없음).
- 101 자료 점검 → `sentences` 한 줄: 빠진 날이 없으면 `진료한 {n}일 모두 저장됐어요`(good), 있으면 `진료한 {n}일 가운데 {m}일이 빠졌어요: {M/D (까닭)} …`(bad, 날은 5개까지, 넘으면 ` 외 {r}일`).
- 9 처방 단가 → `sentences` 코드마다(3개까지): `{이름}: 한 건 {첫 달 값}원 → {끝 달 값}원 ({+|−}{n}%)`(n = ⌊|끝−첫| ÷ 첫 × 1000⌋ ÷ 10, 오르면 good · 내리면 bad). `alt` = 지금 lines.
- 85 목표 → 꼬리 글 `세로줄은 오늘이에요. 파란 막대가 세로줄보다 길면 목표보다 빨라요.`
- 36 환자 흐름 → `lines` 두 줄 `새로 오거나 돌아온 환자`(새로 온 + 돌아온) · `끊긴 환자`, 12달.
- 37 신환 달별 남은 비율 → `hbars` 첫 내원 달마다: label `{YYYY년 M월} 신환`, value · text = 1달 뒤 비율 `{p} 다음 달에도 왔어요`. 2 · 3 · 6달 뒤는 표에만.
- 25 신환 요일 · 시간 → `tabs` [`요일별` · `시간별`] 각 `bars`(요일 줄 합 · 시간 칸 합, label `월`… · `{h}시`).
- 83 연령대별 치료 → `sentences` 나이대마다: `{나이대}: {치료1} {p1} · {치료2} {p2}`(그 줄 큰 두 칸, 0은 뺌).
- 31 몇 번까지 받나 → `hbars`에서 첫 줄(1번 이상)을 빼고 label `{n}번 이상`, text `{명}명 ({p})`. 칸 note · 머리 글은 §19-B.
- 34 신환 행방 → `sentences` 원장님마다: `{원장님} 신환: 같은 원장님께 다시 옴 {a} · 다른 원장님 {b} · 30일 안에 안 옴 {c}`.
- 19 일별 내원 → 그림 그대로, 꼬리 글 `신환 {a}건 · 90일초진 {b}건 · 재진 {c}건`(기간 합).
- 41 회차 사이 간격 → `hbars` 묶음마다: label `{묶음}`, value = 가운데 날수, text `보통 {n}일 만에 다시 받아요`.
- 39 예약 날 지킴 → `alt` 단추 대신 `tabs` [`원장님별` · `치료별`](지금 viz · alt 그림).
- 44 함께 받은 치료 → `hbars` 큰 차례 6줄: label `{A} 받은 날 → {B}도`, text `{p}`. 색칸은 표에만.
- 49 진단 × 치료 → `sentences` 부위마다: `{부위} 환자: {치료1} {p1} · {치료2} {p2}`(큰 두 칸).
- 70 시간대별 접수 → 그림 그대로, 꼬리 글 `가장 붐비는 때: {요일 시} · {…} · {…} / 가장 한가한 때: {…} · {…} · {…}`(0 아닌 칸 가운데 위 · 아래 3칸).
- 57 원장님별 시간대 → `lines` 원장님마다 한 줄, x = `{h}시`.
- 53c 원장님별 처방 비교 → `tabs` 묶음마다, 각 `hbars` 원장님마다 `{p}`.
- 54 주차별 치료율 → `tabs` 묶음마다, 각 `lines` 원장님마다(5주).
- 55 여러 묶음 치료율 → `tabs` 묶음마다, 각 `hbars` 줄 `{원장님} 신환` · `{원장님} 재진`.
- 77 계절 겹쳐 보기 → `lines`에 올해 · 작년 두 줄만(재작년은 표에만).
- 52 · 53a 원장님별 6달 → `hbars` 마지막 다 찬 달의 원장님마다 값, `alt` = 지금 lines.

## 21. 저절로 저장 이어 하기 (TASK-29)
- `runUpload.ts` `snapTask`: 열쇠 하나를 하기 전에 그 열쇠의 `bit` 표시(같은 sig · as_of ≥ read.to)와 `board` 표시가 둘 다 있으면 건너뛴다. 표시는 할 일을 정할 때 읽은 `snap.marks`를 그대로 넘긴다(새 서버 읽기 없음).
- `plan.ts` `snapshotTasks`: AC-10036.2 규칙(상수 `BOARD_SINCE = '2026-12-05T10:00:00Z'`). 표시 `updatedAt`이 없으면 이 규칙은 넣지 않는다.
- 6달 · 2년 읽기(통로 stream)는 그 일이 돌 때 지금처럼 한 번이다. 건너뛴 열쇠는 Worker 섹션 · board 셈을 부르지 않는다.

## 22. 비율 변화 글 (TASK-28)
- `Delta.tsx` 부품에 `now?: number | null`(그 칸 큰 숫자 값)을 더하고, `BoardCard.tsx` · `renderCard.tsx` · `viz/Blocks.tsx`(stat4 칸)가 그 칸 `num.value`를 넘긴다.
- `format.ts` `deltaView(d, now?)`: `d.rate`이면 now가 있을 때 `{▲|▼} {앞}%→{이번}%`(이번 = now, 앞 = now − abs, 둘 다 소수 첫째 자리 아래 버림), 같으면 `– 그대로`, now가 없으면 `{▲|▼} {abs}`(단위 없음). 비율 아닌 변화(`▲ 50명 +23.4%`)는 그대로다.
- `export/summaryLines.ts`도 비율 변화를 그리면 같은 `deltaView(d, now)`를 쓴다.

## 23. 화면 확인 뒤 다듬기 (TASK-39 · TASK-40 · TASK-41)
- TASK-39: `statsBoard.ts` `Delta`에 `now?: number`(선택)를 더하고, `format.ts` `deltaView(d, now)`는 `now ?? d.now`를 쓴다. `models/revenue.ts` 비율 변화(`rateDelta`)는 이번 값을 `now`로 넣는다. 카드 17은 `num: null`, phrase = §19-A 글. 카드 7 작은 글은 AC-10037.3.
- TASK-40: `models/retention.ts` 카드 37 막대가 없으면 `viz` = 그 카드 표. `models/people.ts` 카드 54 주 이름 꼬리 `(아직 세는 중)`. `models/summary.ts` 카드 101 꼬리 글 null(빠진 날 문장을 그릴 때).
- TASK-41: `SummaryRow.tsx` 화면 읽기 이름, `PeriodLine.tsx` · `export/ReportView.tsx` · `report/Preview.tsx` · `report/ReportTab.tsx` 기간 글, `viz/Charts.tsx` 선 그림 눈금(AC-10037.8).
- TASK-42: `registry.ts` 카드 101 도움말(AC-10037.9).
- TASK-43: `viz/Charts.tsx` 선 그림 아래 이름표 맞춤(AC-10037.10), `models/people.ts` 카드 54 머리 글(AC-10037.11). 12-05 밤 화면 사진에서 카드 54 끝 이름이 22px 넘침.

## 24. 저절로 저장이 화면에 밀리지 않게 (TASK-44 · TASK-45, 12-06)
- 까닭: 비트 통로는 한 번에 한 쪽만 쓰고 화면이 먼저다(bitLane). 통계 · 청구 · 환자 · 수납일지 · 예약 · 업무일지 화면(useBridge)은 열려 있는 동안 통로를 쥐어서, 비트 PC 웹앱이 늘 이 탭들에 있으면 저절로 올리기는 `waitBackground`로 기다리기만 한다(12-06 SQL: 양지바른 저장본이 12-05 10:11 뒤 0줄). 또 화면에 밀려 끝난 run(`lane-busy`)을 다시 할 때 `again`이 거짓이라, 그날 매출 · 통계를 이미 저장했으면 통째 저장(원장님별 · 달 묶음)을 그날 다시 넣지 않았다. 대시보드는 읽는 동안만 쥐어(readBitDays) 고칠 것이 없고 1번 고침으로 충분하다.
- TASK-44 (`AutoUpload.tsx`): run이 `lane-busy`로 끝나면 `again`을 참으로 둔다. 시작할 때 날짜가 바뀌었으면 지금처럼 `again`을 지운다. `retries`는 건드리지 않는다. AC-2501.8 시험(`…화면에 비켜 다시 시작해도 거짓이다`)은 '날짜가 바뀐 뒤 시작한 run은 거짓, 그 run이 화면에 비켜 같은 날 다시 시작하면 참(치료 현황을 묻는다)'으로 바꾼다.
- TASK-45:
  - `bitLane`: `wantBackground(): () => void`(바람 걸기 · 돌려준 함수로 거둠)와 `wantsLane(): boolean` = 거두지 않은 바람이 있음. 저절로 올리기는 화면에 밀린 뒤부터 다음 run이 끝날 때까지 바람을 쥔다(TASK-46, AC-10039.9). 그날 할 일이 다 끝나 바람이 없으면 거짓이라 쉼은 하루 한두 번만 일어난다. (`waitBackground` idle 목록은 쉼이 leaveScreen을 부르는 순간 비므로 신호로 쓰지 않는다.)
  - `workerSink.connectScreenBridge`: Worker 포트(MessageChannel)는 ScreenBridge 하나가 사는 동안 하나다. 확장 연결(connectBridge)은 안에서 바꿀 수 있다: `park()` = 확장 연결만 닫음(포트 그대로) · `parked()`. 깸은 workerSink 한 곳이 맡는다: 쉬는 동안 call · stream · Worker send가 오면 줄에 넣고 deps의 `wake(): Promise<boolean>`(useBridge가 줌 — `enterScreen`만 하고 차례를 잡으면 참, 정리되면 거짓)을 한 번 부른다. 참이면 같은 sink로 새 확장 연결을 열고 hello를 먼저 보낸다(`connectBridge`는 ready 전 다른 명령을 거절, `client.ts`). `ready`면 줄을 차례로 보내고, 아니면 줄을 오류 번호로 끝낸다(거짓이어도 E-BRIDGE-DISCONNECTED). 그 hello 결과(답 또는 오류 번호)는 `deps.onWoke(result)`로 훅에 넘긴다. `activity()` = { pending, lastAt }(AC-10039.7, lastAt은 연결을 연 때부터). ScreenBridge 메서드 `wake(): void` = 빈 줄로 깸을 시작한다(deps.wake → 새 연결 → hello → `onWoke`). 쉬지 않을 때는 아무것도 안 한다. deps의 `wake`(차례 잡기만)와 다른 것이다. `close()`는 확장 연결과 포트를 다 닫는다(지금 그대로).
  - `useBridge`: `PARK_CHECK_MS`마다 쉼 조건(AC-10039.1)을 보고 맞으면 `bridge.park()` · `leaveScreen(connect)` · 빌려주기 거둠 · 쉼 표시. `wake`는 `enterScreen`(거짓이면 onFree까지 기다림)만 한다. `onWoke`가 hello 결과를 주면 같은 hello면 화면 값을 두고, 다르면 새 값을 보이고, `ready`면 빌려주기를 다시 건다(AC-10039.3). 쉬는 동안 retry()는 attempt를 바꾸지 않고 ScreenBridge 메서드 `wake()`만 부른다. 빌려주기는 쉼 · 깸에 맞춰 거두고 다시 건다(state · hello 바뀜과 상관없이). 진행 듣기는 훅이 함수 목록을 들고 연결마다 다시 잇는다(AC-10039.4). 정리 때 쉬는 중이면 `leaveScreen`을 다시 부르지 않는다(AC-10039.5).
  - `useCalendarWorker`: 60초 시계 두 개(runDays · runPast)는 `wantsLane()`이 참이고 탭이 보이는 중이면 그 차례를 건너뛴다(AC-10039.8). 숨은 탭은 지금처럼 읽는다.
- TASK-47 (마지막 검토 뒤 고침, 12-06): 예약 60초 건너뛰기는 사람 비트 읽기가 2분 안에 없을 때만(AC-10039.10, `useCalendarWorker`가 사람 읽기 시각을 든다) · 쉬는 화면은 바람이 없어지면 15초 확인에서 스스로 깸(AC-10039.11) · 숨은 탭은 쉬지 않음(AC-10039.12) · 구글 시트 저절로 넣기는 바람이 있고 탭이 보일 때만 enterBackground로 잡지 않음(AC-10039.13, `sheetAuto` deps에 `wantsLane` · `visible` — 숨은 탭은 저절로 올리기가 돌지 않으므로 넣기를 막지 않는다) · 깸 뒤 줄은 듣기 함수 · onWoke보다 먼저 보내거나 듣기 함수를 try로 감쌈(AC-10039.14).
  - 받아들인 위험: 'more'로 끝나면 바람을 거둬 쉬던 화면이 15초 안에 깨고(도우미 다시 켜짐), 같은 날 다시 하기(하루 3번까지)가 다시 lane-busy → 2분 쉼 뒤에 돈다(한 번에 약 2.5분 늦음). 바람을 거둔 뒤 스스로 깨기 전 15초 사이에 구글 시트 넣기가 통로를 잡으면 그 깸은 넣기 끝(최대 2분)까지 기다린다 — 기다리는 사람이 없는 깸이라 그 사이 누른 첫 비트 일만 늦는다. 예약은 사람 읽기 뒤 2~4분에 쉰다(마지막 60초 읽기도 움직임).
- TASK-46 (`AutoUpload.tsx`, TASK-45 뒤): run이 `lane-busy`로 끝나면 `wantBackground()`를 걸고(이미 쥐었으면 그대로), 다음 run이 `ended` · `more`로 끝나거나 effect 정리 때 거둔다(AC-10039.9).
  - 새 오류 번호 · 새 화면 글 없음. 서버로 가는 것 · 비트 읽기 범위는 바뀌지 않는다. 원장 · 데스크 길은 같은 차례를 쓴다.
- 위험:
  - 깨면 확장이 도우미를 새로 켠다(웹 연결마다 도우미 하나). 청구 [입력]의 PC 확인 '다시 묻지 않기'가 도우미 쪽에서 풀려 그날 다음 [입력]에 PC 확인 창이 한 번 더 뜰 수 있다(Worker의 묻지 않기 표시는 포트가 그대로라 남음 — 입력 시작 안내 `askPc`가 어긋날 수 있다). 쉼은 저절로 올리기 할 일이 남았을 때만이라 하루 한두 번이다.
  - 깬 뒤 첫 비트 일은 다시 붙는 1~2초(+ 저절로 올리기 끊기)만큼 늦다. 끊긴 저절로 올리기 일은 저장 안 하고 다음에 다시 한다(통째 저장은 열쇠마다 이어 함, AC-10036.1).
  - 2분 안에 스스로 비트를 다시 읽는 화면이 더 있으면 그 화면은 쉬지 않는다(예약은 AC-10039.8로 막음). 수납일지는 다른 PC가 고친 것을 30초마다 받아 합칠 때 Worker가 store.save를 보내 깬다(다른 PC가 고칠 때만이라 드묾). 크롬 창이 비트 창에 가려 숨은 탭은 지금처럼 저절로 올리기가 돌지 않는다(범위 밖).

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

## 25. 비트 PC 보고 탭 '다른 달'을 불러오기 전에도 (TASK-48, REQ-10040, 12-06)
- `StatsScreen`: `snapList = loadable && loads === 0 && !uis && clinic.state === 'ready'`를 더해 `useSavedSnapshot(snapOn || snapBit || snapList, …)`. 켜짐이 그대로라 불러오기를 눌러도 다시 읽지 않는다(AC-10040.3).
- 쓰는 곳 나눔: 보고 탭(`ReportPane`의 `months`)에는 읽은 `snap.months`를 그대로 준다. 그 밖(`useBoardSources`의 `months` · `snapTotals`, `periodChoices`의 savedMonths)은 `snapOn || snapBit`일 때만 주고 아니면 지금처럼 빈 값(AC-10040.2). `snapReady`(= `snapOn ? snapKey : null`) · `snapNote`(snapOn만) · `savedAt`은 그대로.
- `ReportPane`: `reportSources`는 보고 기간이 보는 기간과 같으면 `main`을 그대로 돌려주고, 보고 자료는 `main.months`를 이어받는다. 그런데 비트 PC 불러오기 전 `main`은 빈 months · 합계 null(AC-10040.2로 막음)이다. 그래서 `loads === 0`이면 `reportSources`에 넘기기 전에 바탕을 `{ ...main, months, totals: main.totals ?? savedMonth }`로 만든다(`months` = ReportPane이 받은 snap.months). 폰은 `main.months`가 이미 같고 `main.totals`가 있어 바뀌지 않는다. `useBoardSources.ts`는 고치지 않는다.
- 위험: 비트 PC가 불러오기 전에 저장본을 읽는 때 = 통계 화면을 열 때 · 위 보는 기간을 바꿀 때(`wantOf`가 보는 기간 열쇠) · [다시 확인]으로 연결이 ready→connecting→ready를 오갈 때(Supabase 읽기 1~2번씩, 줄 크기 한도 안). 데스크 계정은 표를 못 읽어 읽기 실패 → 지금과 같다.

## 26. 매출 질문 셋을 해시 잇기로 · 도우미 0.18.1 (TASK-49, REQ-10041 · REQ-10042, 12-06)
- 실측(이 PC 비트 DB, 일요일, 읽기만 · 값 출력 없음, scratchpad diag): [이 기간 불러오기] 도우미 시간 — 최근 30일(10-01~12-06 읽음) 110초, 2024-07(2023-07~2024-10 16달 읽음) 917초. 90%가 `StatsExtra`의 달마다 정상수납 셋(원장님 · 환자 · 비급여) 각 14~24초. 미수입금 셋 · 보고 매출 · 매출 탭 문장은 0.1초 안팎.
- 원인은 실행 계획: 같은 글에 매개변수 대신 글자 값 · `OPTION (RECOMPILE)` · 격리 수준을 바꿔도 14초 그대로, `OPTION (HASH JOIN)`만 0.3초. 2023-07 · 2024-01 · 2024-07 · 2025-06 · 2026-10 · 2026-11 여섯 달 + 2026-11-20 하루로 원래 글 vs 힌트 글을 아홉 문장(정상 셋 · 미수 셋 · 보고 둘 · 매출 탭) 모두 돌려 줄마다 같음(정렬한 줄 전부 견줌), 합 321초 → 8초. 하루는 둘 다 0.1초 안.
- 왜 `OPTION (HASH JOIN)`: 잇기 자리 힌트(`INNER HASH JOIN`)는 그 문장 전체의 잇기 차례까지 굳힌다(SQL Server 규칙). `OPTION (HASH JOIN)`은 차례는 계획기에 두고 잇기 방식만 정한다. 원본 사본 글은 그대로 두고 끝에 한 덩어리만 더해, 원본과 견주는 시험이 "그 글 + 끝 힌트"로 계속 지킨다.
- 고칠 곳: `StatsSql.Regroup`이 만든 정상수납 셋 글 끝에 `private const string HashHint = " OPTION (HASH JOIN)"`을 붙인다(미수입금 셋은 붙이지 않음). `const`여야 한다 — `static readonly`면 파일 차례상 셋을 만들 때 아직 null이라 힌트가 소리 없이 빈다. 관문 허용 표(`SectionsAllowed`)는 그 상수를 그대로 열쇠로 쓰므로 따로 고칠 것 없음. 매출 탭 revenue.days 어림 합(`RevenueDays.Rough`)도 `DoctorMoneyNormalSql`을 그대로 불러 함께 빨라진다(값 · 차례 그대로).
- 위험: 해시 잇기는 메모리를 더 잡는다(비트 DB 701 메모리 부족 두 번, 메모 bit-db-heavy-sql). 그러나 문장은 달마다 한 번(한 달 수납 줄)이고 실측 0.1~0.5초다. 다른 의원 DB 크기는 비슷한 의원급이라 같은 계획으로 본다 — 0.18.1을 깐 뒤 그 병원 [이 기간 불러오기]가 실패하면 0.18.0으로 되돌린다.
- 배포 차례: `LATEST_HELPER`를 0.18.1로 올리므로 웹을 먼저 배포하면 의원 PC에 "도우미 업데이트" 안내가 판보다 먼저 뜬다. 사용자 "판 만들어"(0.18.1 릴리스 · zip) → "배포해" 차례로 한다. 웹은 다른 것을 기다리지 않는다(0.18.0도 그대로 됨).

## 27. 주차별 치료 현황 종이 되살리기 (TASK-50, REQ-10043, 12-06)
- 12-05 TASK-21이 옛 탭 9개(`StatsSections`)를 새 탭 틀로 바꾸며 그 안의 `InjWeekSection` 부르기 · `injCard` · `useSavedInjWeek` · `useInjGroupPick` · `loadedOn`을 지웠고, TASK-23이 `StatsSections.tsx`를 지웠다. 부품 · 저장 · 저장본 읽기 코드는 남아 있다(저절로 저장은 계속 돎).
- `StatsScreen`: 개편 전 `fafdaa36^` 줄 그대로 `loadedOn` 상태(`readParts` keepAt 조각에서 `setLoads` · `setLoadedAt`과 함께 `todayInKorea()`) · `savedInj` · `injWho` · `injPick` · `injCard`를 되살리고(`tab === 'report'` → `view === 'report'`), `StatsBoard`의 `report` 칸에 `<>{ReportPane}{!uis && injCard !== undefined && <InjWeekSection … />}</>`로 둔다. `onEditGroups = () => setView('rx')`.
- 위험: 처방 묶음을 고치는 화면(`TreatmentGroupEditor`)이 새 탭 틀에 없다(개편 때 함께 빠짐). [묶음 고치기]는 진료·처방 탭으로 옮기기만 한다 — 묶음 고치기는 §29(TASK-53)에서 진료·처방 탭 첫 묶음 앞(`lead.rx`) 카드로 되살린다.

## 28. 통계 탭 원장님 체크 칸 (TASK-51 · TASK-52, REQ-10044, 12-06)
- 시안 docs/mockups/board-doctor-check(`?s=board|all|report|html`). 시안에만 있던 것 가운데 범위 밖에 적은 다섯은 넣지 않는다(지금 모양 그대로).
- 상태: `src/components/stats/board/doctorSkip.ts` — `DOC_SKIP_KEY = 'ssk-stats-doc-skip'`, `readDocSkip(): string[]` · `writeDocSkip(names)`(try/catch, 깨진 글 · 배열 아님 · 글자 아닌 칸 → 빈 목록), `actualSkip(stored, names): string[]`(∩ · 이름 차례 · 모두면 []), `skipTag(skip): string | null`(`{a · b} 빼고 보기`), `doctorNames(data): string[]`(clinic.doctors 이름 · 같은 이름 하나 · 미지정 뺌). 훅 `useDocSkip(names)`: 그린 뒤 읽기 · 바꿀 때 쓰기, `{ names, skip, toggle(name) }` (하나 남으면 toggle은 아무것도 안 함). toggle은 저장된 목록(∩ 전)에 그 이름을 더하거나 빼서 쓴다 — 지금 기간에 없는 이름을 지우지 않게.
- 줄: `src/components/stats/board/DoctorCheckRow.tsx`(이름 둘 이상일 때만, 체크 상자 = 진짜 `input type=checkbox` + 이름 label, 꼬리표 · 작은 글 · `이 브라우저에 기억해요`). `StatsBoard`가 관점 탭 줄 아래에 그린다: 새 prop `docs?: { names: readonly string[]; skip: readonly string[]; onToggle(name: string): void }`(없으면 줄 없음 · skip 빈 목록). `StatsBoard`의 ctx = `{ doc: null, rx, cmp: 'prev', skip }`이되 skip이 빈 목록이면 skip 칸을 넣지 않는다(지금 ctx 모양 그대로 — `StatsBoard.test` · `Preview.test` · `ReportTab.test`의 ctx 같음 시험이 그대로 지나게). 카드 틀 `renderCard.tsx`의 `CardSlot`은 처음 ctx를 `useState`로 쥐므로 모델을 `{ ...쥔 ctx, skip: 지금 props ctx의 skip }`으로 그린다(AC-10044.9). 원장님 탭 위 칸 `SummaryRow.tsx`는 `data.clinic.doctors`에서 뺀 이름을 지운 목록으로 `{docN}` 칸 이름 · 칸 수 · aliasOf를 정한다.
- 모델: 원장님 줄을 만드는 곳마다 합계 · 몫을 다 센 뒤 `ctx.skip`에 든 이름의 줄 · 이름표 · 문장을 뺀다(`people.ts`의 `docLines` 합계 줄(129 · 248)이 줄 합으로 만들어지므로 데이터 단계에서 미리 빼면 병원 숫자가 바뀐다 — 그래서 모델 안에서 그린 뒤 뺀다). 도움 함수 `shownDoc(ctx)(name)`를 `models/index.ts`나 새 `models/skip.ts`에 둔다. 원장님별 색은 지금 규칙 그대로(이름 차례로 정하면 뺀 뒤 차례로 — 시안은 '원장님마다 색 고정'이었으나 시안이 바꿔도 된다고 적음, 시안과 다른 점). c24 원 그래프는 skip이 있을 때 `체크 푼 원장님` 조각(뺀 줄들의 합), `max`가 없는 원장님 `hbars`만 skip이 있을 때 빼기 전 가장 큰 값을 `max`로(이미 `max: 100`인 비율 막대는 그대로, AC-10044.5) — `viz/Charts.tsx`는 고치지 않는다.
- 화면 잇기(TASK-52): `StatsScreen`이 `useDocSkip(doctorNames(boardData))`를 들고(줄이 보일 때 — 이름 둘 이상 — 만 종이에 skip을 넘김) `StatsBoard docs` · `ReportPane`(미리 보기 ctx · 머리 꼬리표 · 인쇄 · [HTML로 받기]의 skip) · `InjWeekSection skip`에 넘긴다. `Preview`는 새 prop `skipTag?: string | null`을 머리 아래 줄 뒤에 둔다. `ExportPayload`에 `skip: string[]`, `buildHtml`/다운로드가 싣고 `viewer.tsx`가 받은 `skip`을 글자 배열로 거른 뒤(아니면 []) `ReportView`가 ctx · 단추 줄 · 머리 꼬리표에 쓴다. 꼬리표 모양은 `export/css.ts`에 있는 `bv-*` 글자 칸을 다시 쓰고, 없으면 css.ts에 하나 더한다.
- 위험: 원장님 이름 출처 — `clinic.doctors`는 board 합계의 코드 → 이름(같은 셈이 둘이면 `docLabel(코드)`)이라 비트 원장님 표 이름과 다를 수 있고, board 합계가 없으면(옛 도우미) 목록이 비어 줄이 없다(그때는 빼기 없이 지금처럼). 보는 기간 밖에만 있는 원장님(c52 6달 · c60 목표)은 뺄 수 없다. 보고 · 받기 자료는 위 기간과 같은 원장님 목록을 쓴다.
- 위험: 모델 수가 많다(원장님 줄 카드 15장 남짓 + 요약 · 재방문 · 진료·처방 · 운영 탭의 원장님 줄) → AC-10044.4의 '모든 카드 JSON에 뺀 이름 없음' 시험 하나가 빠진 곳을 잡는다. fixture는 원장님 셋 이상(없으면 fixture에 더함).

## 29. 진료·처방 탭 처방 묶음 카드 (TASK-53, REQ-10045, 12-06)
- 시안 docs/mockups/board-group-edit(`?s=rx|edit|saved|empty`). 새 부품 `src/components/stats/board/GroupEditCard.tsx` — props `{ groups: StatsRxGroupsView; input: StatsInput | null; today: string; revision: number }`. 안은 옛 `TreatmentTrendSection`의 고치기 부분만 옮긴다(editing · triedSave · 저장 글 상태 — `savedNote`는 쓰지 않고 AC-10045.4 고정 글, 초점 옮기기, `groupCodeLines`, lines/counts 메모, save/close). 표 · 다시 불러오기 안내 · 아래 안내는 옮기지 않는다(처방별 카드가 대신함). 카드 겉은 보드 카드와 같은 토큰(`bg-surface` · `rounded-st` · `shadow-st-card` 등, 시안 따름), 단추는 `ds.button.secondarySmall`.
- 종이에서 올 때 초점(AC-10045.5): `StatsBoard`가 `TabBody key={view}`라 카드는 탭을 바꿀 때마다 새로 만들어진다. 그래서 한 번 쓰는 표시로 한다: `StatsScreen`의 `const [rxFocus, setRxFocus] = useState(false)`, 종이 `onEditGroups = () => { setRxFocus(true); setView('rx') }`, 카드에 `focusOnMount={rxFocus}` · `onFocused={() => setRxFocus(false)}`. 카드는 처음 그린 뒤(effect) `focusOnMount`면 제목(`tabIndex=-1`, 붙는 줄 아래로 가리지 않게 `GroupBlock`의 `SCROLL_MARGIN`과 같은 class)에 초점 + `scrollIntoView({ block: 'start' })` 뒤 `onFocused()`. 시험: 종이에서 옴 → 제목 초점, 그 뒤 다른 탭 → 진료·처방 탭 누름 → 제목 초점 아님.
- 12-06 검토 뒤(TASK-55): 종이 '처방 묶음이 없어요' 글 둘을 이 카드로 바꾸고(AC-10045.6, 옛 inj-week · treat-week 명세의 그 글은 이 AC가 이김), 제목 초점은 `preventScroll`(AC-10045.7).
- 소스 검사: `GroupEditCard.test.tsx`에 옛 AC-1213.1과 같은 글 검사(브라우저 저장소 · 쿠키 · console · `fetch(` 없음)를 둔다.
- `StatsScreen`: `lead`를 `{ ...(uis && input !== null ? { patients: <UisLead …/> } : {}), ...(uis ? {} : { rx: <GroupEditCard groups={groups} input={data.input} today={today} revision={data.revision} focusOnMount={rxFocus} onFocused={…} /> }) }`로. 다른 곳은 그대로.
- 위험: 저장된 줄이 없는 의원은 훅이 불러온 날로 제안 묶음을 만들어 이름 줄에 보인다(빈 목록을 저장해도 제안이 다시 보임 — 지금 훅 동작 그대로). 저장 뒤 보드 카드 숫자는 불러올 때의 묶음으로 센 것이라 다시 불러와야 바뀐다 — 저장 글이 그것을 말한다. 고치기 부품 · 묶음 훅 · 저장 경로는 바꾸지 않는다.

## 30. 좁은 카드 가로 막대 두 줄 (TASK-54, REQ-10046, 12-06)
- `viz/Blocks.tsx` `HBarsBlock`: 뿌리 `div`에 `@container`, 줄은 `grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1 @2xs:grid-cols-[104px_minmax(0,1fr)_auto] @2xs:gap-x-3 @2xs:gap-y-0`류, 막대 칸은 `col-span-2 order-last @2xs:col-span-1 @2xs:order-none`류(정확한 class는 일꾼이 Tailwind 4 컨테이너 변형으로 정함 — `@2xs` = 18rem). 값 칸 `min-w-16`은 넓을 때만. DOM 차례(이름 · 막대 · 값)는 그대로 둬도 되고, 화면 읽기 차례가 이름 → 값 → 막대가 되도록 바꿔도 된다.
- 받은 HTML은 `readSheets`가 앱 CSS 규칙 글(컨테이너 규칙 포함)을 담으므로 따로 할 일 없음. 위험: 다른 카드(M · L, 보고 미리 보기 넓은 칸)는 288px 이상이라 지금 그대로.

## 31. 원장님별 총 투여량 이름 · 건수 · 한 번 평균 (TASK-56, REQ-10047, 12-06)
- `models/people.ts` c53d: 칸 글은 AC-10047.1 그대로(q null → `{n}건`, n > 0 → `{양} · {n}건 · 한 번 평균 {r}`, n = 0 → `0건`). `perOne`은 이 파일 안 작은 함수(⌊q × 100 ÷ n + 1e-9⌋ ÷ 100 → `toLocaleString('ko-KR', { maximumFractionDigits: 2 })`, `DoctorBars.perOneText`와 같은 셈이나 섹션 부품을 모델로 끌어오지 않으려고 따로 둠). 머리 글 · 꼬리 글과 `registry.ts` 제목 · 도움말은 AC-10047.3 글(§19 표의 c53d 제목 · 도움말 · 표 머리 · 머리 글 줄의 '바꿀 글' 칸도 이 글로 고쳤다 — `registry.test.ts`가 그 표로 registry 제목 · 도움말을 본다).
- 표 방향(12-06 사용자 "원장이 10명이여도 다 보이는거지"): 원장님이 줄, 만든 줄(약·처방)이 칸. 머리 `['원장님', ...줄 이름]`(줄 이름 = `lines[row.line]?.name ?? '줄 {차례}'`), 줄은 `docCols(view, ctx)` 차례(체크로 뺀 원장님 없음), 칸은 줄마다 위 칸 글. 원장님이 열 분이어도 줄이 늘 뿐 옆으로 밀리지 않는다. `rowKeys` 없음.
- `custom/people.tsx` `LineTable`: `split` 값(LinesPart kind='dose'일 때만 참)을 받아 숫자 칸 글을 첫 ` · `에서 나눠 `<span class="block font-semibold">` + `<span class="block text-caption text-muted">`로 그린다. 칸 class(`ds.table.tdNum`, 줄바꿈 없음)는 그대로라 좁으면 감싸개가 옆으로 밀린다. 받은 HTML은 fallback 표(한 줄 글)를 그대로 쓴다.
- 위험: 줄 높이가 44px → 두 줄(약 50px)로 조금 커지고, 원장님 열 분이면 줄 열 개(약 500px)로 카드가 길어짐. 만든 줄이 많으면(대여섯 줄 넘게) 칸이 옆으로 밀림 — 줄은 병원이 몇 개만 만드는 것이라 받아들임.

## 32. 원장님 1 · 3 · 10분 모두 깔끔하게 (TASK-57~61, REQ-10048~10052, 12-06)
- 시안 docs/mockups/board-many-doctors(`?n=10|3|1`, `&w=1024`, `&tbl=1`, `&old=1`) · 승인은 notes.md(본 창이 목표 표 문턱만 4 → 2). 시안과 다르게 정한 것 셋: (1) 색은 원장님마다 고정하지 않고 §28대로 보이는 차례(범위 밖에 까닭), (2) 받은 HTML도 두 줄 칸(아래 '받은 HTML'), (3) 카드 표 합계 줄 굵게 · c34 머리 줄바꿈은 하지 않음(범위 밖). 원장님 체크 칸(REQ-10044)은 그대로다.
- 문턱은 모두 '보이는 원장님 수'(체크로 뺀 분을 지운, 그 카드가 지금 줄을 그리는 목록)로 센다 — c57 · c54 · 위 칸 5분, c60 · c39 2분. 원장님 한 분 모양만 병원 자료 `PeopleSlice.single`(collect/people.ts `singleOf`, 지금 카드 `SINGLE` 판단과 같음)로 정한다. 원장님 탭 모델 밖(StatsBoard.tsx · models/retention.ts)은 이 값을 꼭 `data.slices.people?.single === true`로 읽는다 — `BoardSlices.people`은 타입으로는 꼭 있지만 지금 시험 자료에 people 조각이 없다(`fixtures/retention.ts` `retentionBoard`는 `slices: { retention }`뿐, `StatsBoard.test.tsx`는 `slices: {}`). 바로 `.single`을 읽으면 그 시험들이 깨지므로 조각이 없으면 '한 분 아님'으로 보고 지금 시험이 그대로 지난다. models/people.ts의 `doctorCard` 안 `p.single`은 조각이 있을 때만 불리므로 그대로다.

### 타입 (`src/types/statsBoard.ts`, TASK-58)
```ts
export type TableModel = {
  head: string[]; rows: (string | number | null)[][]; lefts: number[]; rowKeys?: string[]; children?: Record<string, (string | number | null)[][]>
  split?: boolean                    // 칸 글을 첫 ' · '에서 두 줄로(AC-10049.1 · AC-10049.2)
  tips?: (string | null)[][]         // 칸 풍선(td title), rows와 같은 모양(AC-10049.3)
}
// Viz 두 칸에 선택 칸 하나씩
  | { kind: 'hbars'; rows: { label: string; value: number; text: string; max?: number }[]; keepNames?: boolean }        // AC-10049.6
  | { kind: 'heat'; rows: string[]; cols: string[]; cells: (number | null)[][]; unit: NumUnit; docRows?: boolean }    // AC-10049.5
// 원장님 탭 특수 부품 자료(모델이 만들고 custom/people.tsx가 그림 — 모델이 React 파일을 부르지 않게 타입은 여기)
export type RateCell = { text: string; value: number | null; tip: string | null }
export type RatesData = { rows: { name: string; total: boolean; fresh: RateCell; again: RateCell }[] }                 // 'c55:rates'
export type GoalCell = { text: string; tip: string | null; good: boolean }
export type GoalsData = { rows: { name: string; visits: GoalCell; newPatients: GoalCell; revenue: GoalCell }[] }        // 'c60:goals'
```
- 선택 칸이라 지금 모델 · 시험 자료 · 받은 HTML 자료는 그대로 맞다(받는 HTML은 slice만 담고 모델은 보기 꾸러미가 다시 만든다).

### 그리기 (TASK-58)
- `viz/Table.tsx`: 기본 `limit` 10 → 12(단추 글은 지금 틀 `${limit}줄만 보기` 그대로라 `12줄만 보기`). `export function SplitText({ text, strong }: { text: string; strong: boolean })` — 첫 ` · `가 없으면 글 그대로, 있으면 `<span class="block{strong ? ' font-semibold' : ''}">앞</span><span class="block text-caption text-st-muted">뒤</span>`. 칸 그리기에서 `table.split`이면 `<SplitText text={cellText(cell)} strong={!left} />`, 아니면 지금 `cellText(cell)`. `Line`에 `tips: (string | null)[]`(원래 줄 차례 i의 `table.tips?.[i]`)를 실어 줄 세우기 뒤에도 칸 title이 따라간다(펼친 코드 줄은 tips 없음). `table.split`이면 `keep`(`format.ts` `isZeroRow`, AC-10004.6)을 쓰지 않아 값 칸이 모두 0 · `–`인 원장님 줄도 남는다(AC-10049.1) — split 없는 표는 지금처럼 접는다. 칸 `whitespace-nowrap` · 높이 class는 두 줄이어도 그대로(`h-8.5`는 최소 높이처럼 늘어남).
- `custom/people.tsx` `LineTable`: `split` prop 대신 `table.split`을 읽고 `SplitText`(viz/Table.tsx)를 쓴다(이름 칸 strong 거짓 · 숫자 칸 참 — 지금 `SplitCell`의 `text-muted`는 `text-st-muted`로 같아짐). `table.tips`도 `title`로. `LinesPart`는 `kind`로 두 줄을 정하지 않는다.
- 새 부품 둘(같은 파일, `CUSTOM`에 열쇠 더함 → 원장님 탭 열쇠 넷):
  - `'c55:rates'`: `ratesOf(data: unknown): RatesData | null`(모양 검사 — 지금 `catalogOf`처럼, 아니면 null → `LineTable fallback`). 표 class는 `LineTable`과 같은 `ds.table.*`. 값 칸 = `flex items-center gap-2`: 막대 바탕 `relative h-2 min-w-7 flex-1 overflow-clip bg-st-h0` + 채움(`absolute inset-y-0 left-0 bg-accent`, 병원 전체 줄 `bg-st-ink-2`, `style.width = min(100, value)%`) + 글 `min-w-11.5 text-right font-semibold`. value null이면 글만. 병원 전체 줄은 이름 칸 `font-semibold`. tip은 `td title`.
  - `'c60:goals'`: `goalsOf(data: unknown): GoalsData | null`. 같은 `ds.table.*` 표, 값 칸 오른쪽 맞춤, `good`이면 `font-semibold text-positive`, tip은 `td title`.
  - 둘 다 `mode`와 상관없이 같은 모양이고(받은 HTML은 Viz가 부품 대신 fallback 표를 그림 — 지금 규칙) 저장소 · 네트워크를 부르지 않는다.
- `viz/Blocks.tsx`:
  - `HeatBlock`: `viz.docRows`면 머리 첫 칸 `w-23`(92px), 줄 머리 `truncate` + `title={row}`, 칸 머리 `whitespace-normal break-keep`(아니면 지금 `whitespace-nowrap`), 칸 글 = `fmtNumber(v, 1) + (viz.unit === '%' ? '%' : '')`, title = `${row} · ${col} · ${칸 글}`(빈 칸 `… · 없음`). `docRows`가 없으면 지금 줄 그대로.
  - `HBarsBlock`: `viz.keepNames`면 좁을 때 줄을 grid 대신 `flex flex-wrap items-baseline gap-x-2 gap-y-0.5`(이름 `whitespace-nowrap flex-[1_0_auto]`, 값 `ml-auto`, 막대 `basis-full` 맨 뒤) — 넓을 때(`@2xs:`)는 지금 grid 세 칸 그대로. 정확한 class는 일꾼이 Tailwind 4 컨테이너 변형으로 정한다(§30과 같은 방식). 막대 길이 · 값 글 · title · 용어 풀이는 그대로.
- 이 절의 새 클래스는 AC-204.6 규칙 시험(classes.test.ts) 안이다: 간격은 `gap-2` · `gap-x-2` · `gap-y-0.5` · `px-4` · `py-3`(단계 안), 폭 · 높이(`w-23` · `min-w-7` · `min-w-11.5` · `h-2`)는 간격 규칙 밖, 모서리는 `rounded-st`만, 넘침은 `overflow-clip`(맨 `overflow-hidden` 금지), 글자는 `text-caption` · `text-small` · `text-positive` · `text-st-muted` · `text-st-ink-2`, 굵기는 `font-semibold`(600), 통계 화면 색은 `ST_COLORS` 안(`st-h0` · `st-ink-2` · `st-muted` · 새 `st-doc-*`). 일꾼이 다른 클래스를 쓰면 이 시험으로 확인한다.

### 색 (TASK-57)
- `globals.css`: `:root` 통계 화면 토큰 줄 아래 `--st-doc-1`~`--st-doc-12`(값은 AC-10048.1), `@theme inline`에 `--color-st-doc-1: var(--st-doc-1);` … 열둘. `theme.test.ts`의 통계 화면 색 토큰 표 `ST_COLOR_TOKENS`(지금 st-* 19색)에 열둘을 더하고 '통계 화면 st-* 19색' 시험 이름 글을 31색으로 — 이 표를 도는 지금 시험(`:root` 값 · `@theme inline` `--color-st-*: var(--st-*)` · 실제 Tailwind `bg-st-*`)이 새 열둘도 저절로 본다. 같은 파일에 실제 Tailwind 시험 하나를 더한다: 지금 `tailwindCss([...])` · `utility(css, selector)` 도우미로 `text-st-doc-12` · `stroke-st-doc-10` · `fill-st-doc-10`을 만들어 규칙 몸통이 `color: var(--st-doc-12)` · `stroke: var(--st-doc-10)` · `fill: var(--st-doc-10)`을 담는지 본다(AC-10048.1 끝 문장).
- `src/components/ui/classes.test.ts`(AC-204.6 규칙 시험): 통계 화면 허용 색 `ST_COLORS`에 `st-doc-1`~`st-doc-12`를 더한다(→ `text-` · `bg-` · `border-` 허용, `/28` 같은 투명도는 지금처럼 통과). `ST_TOKEN_UTILITY`가 통계 화면 파일 밖이든 안이든 `fill-st-*` · `stroke-st-*`를 잡으므로, `STATS_SCREEN_CLASSES`에 `fill-st-doc-{1..12}` · `stroke-st-doc-{1..12}`를 따로 더한다(이 열두 토큰만 — 다른 st-* 토큰의 fill · stroke는 지금처럼 막힘). 그래야 `InjWeekPaper.tsx`의 `stroke-st-doc-*` · `fill-st-doc-*`가 규칙 시험을 지난다.
- `viz/Charts.tsx` `SERIES` = `[{ text: 'text-st-doc-1', bg: 'bg-st-doc-1' }, … 12]`(글자 그대로 — Tailwind가 소스에서 클래스를 찾음). `seriesAt` · 쓰는 곳(선 · 쌓은 칸 · 원 그래프 · 범례)은 그대로.
- `report/InjWeekPaper.tsx`: `DOT` · `LINE` · `FILL` · `SOFT` 네 목록을 `bg-st-doc-{1..10}` · `stroke-st-doc-{1..10}` · `fill-st-doc-{1..10}` · `bg-st-doc-{1..10}/28` 열 개씩으로(글자 그대로). `pick`(k mod 길이)은 그대로라 열 분까지 색이 겹치지 않는다. `FATE_BG` · `TONE_PILL` · 그 밖 `cat-*`는 그대로. 종이 시험 세 파일의 `CAT` 목록 · `bg-cat-1/2` 기대값을 새 열 색으로 바꾼다.
- 주차별 종이 색은 `sections/DoctorBars.tsx` `CAT_FILL`이 아니라 종이 파일 안 네 목록이다(`CAT_FILL`은 지금 어디서도 그리지 않는 옛 `DoctorRxSection`만 씀). 그래서 종이 네 목록을 열로 늘리고 `CAT_FILL`은 그대로 둔다(범위 밖).

### 모델 — 원장님 탭 (`models/people.ts`, TASK-61)
- c24: viz = `{ kind: 'hbars', keepNames: true, rows: doctorBars(rows, ctx) }` — rows = 신환 > 0인 모든 원장님 줄마다 `{ label: 이름, value: n, text: '{n}명 · {p}%' }`(n = `formatCount`, p = `pctText(pct1(n, total))`), doctorBars가 뺀 원장님 줄을 지우고 skip이 있을 때만 max를 둔다. `compare: null`. 원 그래프 · `DROPPED_DOCTORS` 조각을 지운다(`models/skip.ts`의 `DROPPED_DOCTORS`도 쓰는 곳이 없어 지움).
- c52 `table`: `{ head: ['원장님', ...once.months.map(monthLabel)], rows: names.map(name → [name, ...months.map(cell)]), lefts: [0], split: true, tips }` — cell = `'{rate.toFixed(1)}% · {formatCount(once)}/{cnt(newPatients, 명)}'` 또는 `–`, tip = AC-10050.3 — `그 달 신환 없음`은 `rows`에 그 달 줄이 있고(불러온 달) 그 원장님 신환이 0명(원장님 줄 없음 · 0)일 때만, 그 달 줄이 없으면(불러오지 않은 달) 칸 `–` · tip null.
- c53a `table`: 원장님 줄(`cols`) × 달 칸, 칸 `pctText`. 머리 글은 `cols.filter(({ i }) => rateOf30(i, latest) !== null).slice(0, SHOWN)`.
- c53b `table`(= fallback): `{ head: ['원장님', '7일 안', '14일 안', '30일 안'], rows: cols.map(({ doctor, i }) → [doctor, ...windows.map(w → 칸)]), lefts: [0], split: true }`, 칸 = 무리 > 0이면 `'{pctText(rateAt(w, i))} · {cnt(cohort, 명)} 중 {cnt(within, 명)}'`, 아니면 `–`. 자료(무리 · 안에 온 수)는 지금 `d7 · d14 · d30`의 `cohort.sum[i]` · `within.sum[i]` 그대로라 새 셈이 없다.
- c53d `table`에 `split: true`만 더한다.
- c57: `rows.length >= 5`(rows = 접수 있는 · 보이는 원장님 줄)이면 `viz = { kind: 'heat', rows: rows.map(r → r.name), cols: labels, cells, unit: '건', docRows: true }`, 아니면 지금 선.
- c54: `doctors.length >= 5`(byClinic · shownDoc 뒤)이면 탭마다 `{ kind: 'heat', rows: doctors, cols: recent.map(label), cells: doctors.map(d → recent.map(week → textValue(rateText(week, d, group)))), unit: '%', docRows: true }`, 아니면 지금 선.
- c55: 탭마다 `{ kind: 'custom', key: 'c55:rates', data, fallback }`(AC-10050.9). 칸은 `view.rows`의 `cells[g * 2]`(신환) · `cells[g * 2 + 1]`(재진), 막대 값 `textValue(cell.text)`, 풍선은 `cell.sub`(`{a}/{b}`)로.
- c60: 목표가 하나라도 있는 보이는 원장님 이름(목표 줄 차례, 같은 이름 하나)이 둘 이상이면 `viz = { kind: 'custom', key: 'c60:goals', data, fallback }`(AC-10050.10), 아니면 지금 `progress`. 막대 · 표 · 가장 많이 채운 원장님은 지금 셈 그대로.
- 원장님 다섯 분 이상 시험 자료는 `peopleSources(period, { doctors })`에 이름 다섯 · 열을 넘겨 만든다(지어낸 이름, 필요하면 `fixtures/people.ts`에 상수 하나).

### 모델 — 재방문 탭 (`models/retention.ts`, TASK-60)
- c34: `card` 안 맨 앞에서 `data.slices.people?.single === true`이면 원장님 한 분 모델(AC-10051.2, 글은 이 파일 상수). 그 밖 viz = `{ kind: 'table', table, sortable: false, expandable: false, clickRows: false }`, table = `{ head: ['원장님', '같은 원장님', '다른 원장님', '30일 안에 안 옴'], rows, lefts: [0], split: true }` — rows = `ordered` 줄마다 `['{이름} · 신환 {people(cohort)}', ...세 비율 share]` + 맨 아래 `['전체 · 신환 {people(total.cohort)}', ...세 비율]`. 문장 줄(sentences)은 지운다(§20 '34 신환 행방 → sentences' 줄은 이것이 이긴다).
- c39: `doctors.length >= 2`일 때만 `원장님별` 탭. `tabs.length === 1`이면 `viz = tabs[0].viz`, 0이면 null, 그 밖 `{ kind: 'tabs', tabs }`.

### 화면 (TASK-59)
- `StatsBoard.tsx`: 파일 안 상수 `ONE_DOCTOR_KEEP: readonly ItemId[] = ['c60']`와 `export function boardItems(tab: BoardTabId, data: BoardData): BoardItem[]`(people · `data.slices.people?.single === true`이면 `itemsOf(tab)`을 KEEP으로 거름, 그 밖 `itemsOf(tab)`). 탭 줄 숫자(`tabs`)와 `TabBody`의 `items` · `groups`(카드가 하나 이상인 묶음만) · `toc` · 탭 머리 수가 이것을 쓴다(`useMemo` 의존에 `single`). `TabBody`는 `tab === 'people' && single`이면 `SummaryRow` 대신 안내 카드(`div` — `flex items-center gap-2 rounded-st bg-surface px-4 py-3 text-small text-st-ink-2 shadow-st-card`류, 정보 아이콘 `aria-hidden`)를 그린다. `GroupBlock.tsx` · `BoardToc.tsx`는 받은 목록을 그리므로 고치지 않는다.
- `SummaryRow.tsx`: `cellsOf`에서 `tab === 'people'`이고 보이는 원장님(`shownDoctors` − `진료의 미지정`) ≥ 5면 `topCells(model, doctors)`로 칸 넷을 만든다 — 카드 50 모델(지금 `modelOf('c50')`, 흐림이면 지금처럼 전체 값)의 stat4 칸 가운데 이름표가 보이는 원장님인 칸을 값 큰 차례(같으면 병원 원장님 차례)로 앞 자리에 채우고, 셋이 안 되면 매출 칸이 없는 보이는 원장님을 병원 원장님 차례로 남은 자리에 `–`로 채운다 + `그 밖 {k}분 매출`(k = 앞 세 칸 밖 보이는 원장님 수, 값 · 변화는 그 가운데 매출 칸이 있는 분만 더함 — 없으면 `–`, AC-10052.3, 변화 합은 작은 함수 `sumDelta(cells)`). 칸 `item`은 모두 `c50`(누르면 카드 50). 2~4분이면 지금 `shownCells` 그대로. 칸 수가 넷이라 `COLS`는 그대로.

### 받은 HTML
- 받은 HTML(`mode='report'`)도 통계 탭과 같은 `Table` · `HeatBlock` · `HBarsBlock` 부품이다. 특수 부품은 지금처럼 그리지 않고 fallback 표를 `Table`로 그리며, [표로 보기]도 `Table`(모델 `table`)이다. 그래서 `split` 표는 받은 HTML에서도 두 줄로 보인다 — 받는 자료(slice)와 표 글(`tableTsv` 복사 포함)은 한 줄 글 그대로다. Table에 모드를 넘겨 받은 HTML만 한 줄로 두는 길도 있으나(Viz · BoardCard에서 `mode === 'report'`를 넘기는 두 줄), 같은 표가 앱과 파일에서 다르게 보이고 코드가 늘어 가장 작은 길(모드 없음)을 골랐다(AC-10047.1 끝 문장을 AC-10049.1이 대신함).

### 글 · 다른 절과의 관계
- 새 화면 글은 시안 notes.md '새로 생긴 화면 글' 그대로이고 §19 피할 말이 없다. registry.ts(제목 · 도움말 · 묶음 · `SUMMARY_CELLS`)와 §19 표 가운데 registry.test.ts가 읽는 줄(근거 registry.ts)은 바뀌지 않는다 — registry.test.ts 그대로.
- §19-C의 c52 · c53b '칸 이름' 줄(근거 models/people.ts)과 §20의 '34 신환 행방 → sentences' · '55 → hbars' · '57 · 54 → lines'(다섯 분 이상일 때) 줄은 이 절과 REQ-10050 · REQ-10051이 이긴다. §28의 'c24 원 그래프 `체크 푼 원장님` 조각'은 AC-10050.2가 이긴다.

### 위험
- `SERIES`는 원장님 그림만이 아니라 모든 여러 줄 · 쌓은 칸 · 원 그래프 색 차례라, 원장님 탭 밖 카드도 셋째 줄 · 칸 · 조각부터 색이 바뀐다(첫 둘은 같은 값). 열두 색은 시안이 dataviz 검사(밝기 · 색약 이웃 구분 · 바탕 대비 3:1)를 지났다. 원장님 그림만 따로 하려면 Viz 타입에 표시가 필요해 이번에는 하지 않는다.
- 주차별 종이(인쇄물)의 원장님 색 2~5번이 바뀐다(1번 파랑은 같음) — 지난달 인쇄본과 색이 다르다.
- `single`은 보는 기간 자료로 정해져(비트 원장님 표 · 처방 칸 · 원장님 합계), 짧은 기간에 한 분만 진료했으면 원장님 탭이 접힌다(지금 카드 '원장님 한 분' 규칙과 같은 판단).
- `keepNames`는 이름이 그림 폭보다 길면(열 글자 넘게) 넘칠 수 있다 — 원장님 이름은 짧아 받아들임.
- 원장님 줄 표가 길어진다(열 분이면 c52 · c53a · c53b · c53d · c34 열 줄, 두 줄 칸은 줄 높이 약 50px). 시안이 1440 · 1024에서 가로 넘침 0을 확인했다. jsdom은 폭을 계산하지 않으므로 Phase 23을 합친 뒤 본 창이 ssk-screen-check 하네스로 원장님 탭 1 · 3 · 10분 · 1440 · 1024를 찍어 `scrollWidth ≤ innerWidth` · 카드 밖 넘침 0을 확인한다.
- 줄 접기: split 표(c52 · c53b · c53d · c34)는 값 칸이 모두 `–`인 원장님 줄도 접지 않는다(AC-10049.1). split 없는 원장님 줄 표(c53a 표 · c55 · c60 fallback)는 받은 HTML · [표로 보기]에서 지금처럼(AC-10004.6) 값 칸이 모두 `–`인 줄을 접는다 — 그 기간 자료가 전혀 없는 원장님 줄은 그 표에서 빠진다(특수 부품 `LineTable` · `c55:rates` · `c60:goals`는 다 그림).

## 33. 원장님 탭 묶음 고르기 (TASK-62~66, REQ-10053, 12-07)
- 시안 docs/mockups/board-group-pick(`?s=closed|open|picked|old`, `&n=3`, `&w=1024`) · 승인은 notes.md(사용자 12-07 "자동으로 배포전까지만 해" + "보고 싶은 묶음만 골라 두기 (추천)"). 화면 글은 notes.md '결정' 그대로다.
- 다른 묶음의 셈(`p.inj` — 처방 묶음마다 이 기간 합 · 끝 달 · 앞 달 주차)은 지금도 모두 모아져 있다. 지금은 모델이 그 가운데 몇 개를 저절로 고를 뿐이라 도우미 · SQL · 모으기(collect) 고칠 것이 없다. 고르기는 화면 상태(브라우저 기억)를 ctx로 모델에 넘기는 일이다.

### 타입 (`src/types/statsBoard.ts`, TASK-62)
```ts
/** 원장님 탭 묶음 고르기(REQ-10053): 카드 id → 고른 처방 묶음 이름(차례는 쓰지 않음 — 모델이 목록 차례로 놓음) */
export type GroupPicks = Readonly<Partial<Record<ItemId, readonly string[]>>>
export type BoardCtx = { doc: string | null; rx: RxPick; cmp: 'prev' | 'yoy'; skip?: readonly string[]; picks?: GroupPicks }
/** 탭 그림의 고르기 자료: 목록(이름 · 이 기간 없음) · 고른 이름(목록 차례) */
export type GroupPick = { card: ItemId; items: { name: string; none: boolean }[]; chosen: string[] }
/** 고르기 손잡이: 카드 · 새 고른 이름(목록 차례) · 그 목록의 고를 수 있는 이름(none 아님 — 이 기간 없음 이름은 넣지 않음) */
export type OnGroupPick = (card: ItemId, chosen: string[], all: string[]) => void
// Viz 탭 칸에 선택 칸 하나
  | { kind: 'tabs'; tabs: { name: string; viz: Viz; note?: string }[]; pick?: GroupPick }
```
- 선택 칸이라 지금 모델 · 시험 자료 · 받은 HTML 자료는 그대로 맞다.

### 기억 (`src/components/stats/board/groupPick.ts`, TASK-62)
- `doctorSkip.ts`와 같은 꼴('use client', 저장소 읽기 · 쓰기는 try/catch).
```ts
export const GROUP_PICK_KEY = 'ssk-stats-group-pick'
/** 아무 값 → 고르기 기억 모양: 객체(배열 · null 아님)가 아니면 {}, 값이 배열이 아닌 칸 버림, 배열 안 글자 아닌 칸 버림 */
export function cleanPicks(value: unknown): Record<ItemId, string[]>
/** 저장된 기억(JSON.parse → cleanPicks). 저장소가 막혔거나 글이 깨졌으면 {} */
export function readGroupPick(): Record<ItemId, string[]>
export function writeGroupPick(picks: GroupPicks): void
/** 쓸 값: 그 카드 = (저장된 그 카드 이름 가운데 all(고를 수 있는 이름)에 없는 것, 저장 차례) + chosen, 다른 카드 칸 그대로(새 객체) */
export function nextPicks(stored: GroupPicks, card: ItemId, chosen: readonly string[], all: readonly string[]): Record<ItemId, string[]>
/** 처음 그림은 {} · 그린 뒤 읽기(읽은 것이 비면 다시 그리지 않음). onPick = nextPicks → 상태 · 저장소 */
export function useGroupPick(): { picks: GroupPicks; onPick: OnGroupPick }
```
- `cleanPicks`는 받은 HTML 꾸러미(`viewer.tsx`)도 쓴다 — 거르기 규칙이 한 곳. 꾸러미는 `cleanPicks`만 쓰므로 esbuild가 저장소 함수를 버린다(지금 `ReportView`가 `doctorSkip.ts`에서 `skipTag`만 쓰는 것과 같은 길). `scripts/build-board-viewer.test.ts`(막은 글자 `localStorage` 검사)가 이것을 지킨다.
- `onPick`은 `useCallback`(저장된 값에 기대), `picks`는 상태 객체 그대로 — 같은 기억이면 같은 객체라 카드를 다시 세지 않는다.

### 모델 (`models/people.ts`, TASK-63)
- `pickGroups`를 둘로 나눈다:
```ts
type PickRow = { group: PeopleInjGroup; none: boolean }
/** 고르기 목록: 이름에 '주사' → '도수' → 나머지(받은 차례), 같은 묶음 · 같은 이름은 한 번. none = 이 기간 신환 + 재진 0(지금 treated의 반대) */
function pickList(groups: readonly PeopleInjGroup[]): PickRow[]
/** 고른 묶음: picks(그 카드 칸) ∩ 고를 수 있는 줄 이름(목록 차례), 비면 고를 수 있는 줄 앞 max개 */
function chosenOf(list: readonly PickRow[], picks: readonly string[] | undefined, max: number): PeopleInjGroup[]
const pickOf = (card: ItemId, list: readonly PickRow[], chosen: readonly PeopleInjGroup[]): GroupPick
```
- c55: `const list = pickList(p.inj!); const groups = chosenOf(list, ctx.picks?.c55, 3)` — 그 뒤는 지금 셈 그대로(groups가 고른 묶음). 탭 그림 `{ kind: 'tabs', tabs, pick: pickOf('c55', list, groups) }`.
- c54: `chosenOf(list, ctx.picks?.c54, 2)`, 그 뒤 주 모으기 · 표 · 탭(선 · 칸 색표) · 머리 글 · tags는 지금 셈 그대로, 탭 그림에 `pick: pickOf('c54', list, groups)`.
- 고를 수 있는 묶음이 0이면 `chosenOf`가 []라 지금 `note(NO_GROUPS)` 길 그대로(c54는 `recent.length === 0`도 그대로).
- 시험 자료: 지금 fixture 묶음(주사 · 도수 · 충격파 …)에 '이 기간 없음' 묶음과 '주사' · '도수'가 다 든 묶음이 없으면 시험 파일 안에서 `p.inj`를 얹거나 `fixtures/people.ts`에 지어낸 묶음 하나를 더한다(지어낸 이름).

### 고르기 부품 (`viz/GroupPicker.tsx` 새 파일 · `viz/Viz.tsx` · `BoardCard.tsx`, TASK-64)
```ts
export function GroupPicker({ pick, onPick }: { pick: GroupPick; onPick: OnGroupPick }): JSX.Element
// VizProps에 onPick?: OnGroupPick, BoardCardProps에 onPick?: OnGroupPick
```
- `GroupPicker`: 상태 `open`. 뿌리 `span`(`relative ml-auto`) 안에 단추와(열렸을 때) 뜬 창. 열린 동안만 document `pointerdown`(뿌리 밖이면 닫음 — BoardCard 메뉴와 같은 길)과 `keydown`(Escape면 닫고 단추에 초점)을 단다.
  - 단추: `type="button"` · `aria-expanded={open}` · `aria-haspopup="true"`, 글 `묶음 고르기` + `<Icon name="chev" size={14}>`(지금 아래 화살표, 열리면 `rotate-180`). 모양은 보고 탭 `TEXT_BUTTON`(ReportTab.tsx)과 같은 글 단추 — `inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-control px-1.5 text-small font-medium whitespace-nowrap text-accent underline-offset-3 hover:underline` + `ds.focusRing`(시안 `.gp-btn`: 30px · 좌우 6px · 13px · 500 · accent · 올리면 밑줄. 시안의 노란 바탕은 '바뀐 곳' 표시라 넣지 않음).
  - 뜬 창: `${ds.layer} absolute top-full right-0 z-30 mt-1 w-62 p-2`, `role="group"` · `aria-label="보여 줄 묶음"`(시안 `.gp-pop` 248px · 8px · 떠 있는 층). 머리 `보여 줄 묶음`(`px-2 pt-0.5 pb-1.5 text-caption text-st-muted`).
  - 줄: `label`(`flex h-8 w-full cursor-pointer items-center gap-2 rounded-st-sm px-2 text-small font-medium text-st-ink select-none hover:bg-st-canvas has-disabled:cursor-not-allowed has-disabled:text-st-muted has-disabled:hover:bg-transparent`류 — DoctorCheckRow `CHECK`와 같은 꼴) 안에 `ds.checkboxWrap` · `ds.checkbox` · `ds.checkboxMark`(Icon `check`) · 이름 · (none이면) `ml-auto text-caption text-st-muted` `이 기간 없음`. none 줄 = `disabled` · 체크 아님 · `title="이 기간 이 묶음을 받은 분이 없어요"`, 고른 것이 하나면 그 줄 = `disabled` · 체크 · `title="한 개는 남아야 해요"`. 줄 열쇠는 이름(목록에서 이름은 하나뿐 — AC-10053.1).
  - 맨 아래: `mt-1.5 border-t border-st-line px-2 pt-2 pb-0.5 text-caption text-st-muted` 한 줄에 글 `이 브라우저에 기억해요`만(그림 없음 — 원장님 체크 칸 `DoctorCheckRow`의 `MEMORY` 글 · `NOTE_LINE`의 `text-caption text-st-muted`와 같은 모양. 시안의 책갈피 그림은 넣지 않는다 — 12-07 본 창 결정, 시안 notes.md도 고침).
  - 바꾸기: `toggle(name)` — none이거나 (고른 것 하나 · 그 이름)이면 아무것도 안 함, 아니면 `next = pick.items.map(name).filter(n => n === name ? !chosen.has(n) : chosen.has(n))` 뒤 `onPick(pick.card, next, pick.items.filter(i => !i.none).map(name))`(셋째 값은 고를 수 있는 이름만 — AC-10053.7).
  - 저장소 · 네트워크 · `groupPick.ts`를 부르지 않는다(받은 HTML 꾸러미에도 들어가는 파일이라).
- `Viz.tsx` `Tabs`: `viz.pick !== undefined && onPick !== undefined`면 탭 줄에 `items-center`를 더하고 탭 단추 뒤에 `<GroupPicker pick={viz.pick} onPick={(card, chosen, all) => { setPick(0); onPick(card, chosen, all) }} />`. 아니면 지금 그대로. 탭 줄을 그리는 조건(탭 1개 이상)은 지금 그대로다(이미 탭이 하나여도 줄을 그림). `Viz`는 `onPick`을 `Tabs`에만 넘긴다.
- `BoardCard.tsx`: `onPick` prop을 `CardViz`(→ `Viz`)에 `onPick={dim === null ? onPick : undefined}`로 넘긴다(`onJump`와 같은 자리). [표로 보기] 중에는 탭 그림이 없으므로 단추도 없다.

### 보고 · 받은 HTML (TASK-65)
- 원장님 체크 skip이 가는 길(§28 화면 잇기) 그대로 picks를 보낸다.
- `report/ReportTab.tsx`: 새 선택 prop `picks?: GroupPicks`(없음 = `{}`), `Preview picks={picks}`, `downloadHtml({ …, skip, picks })`.
- `report/Preview.tsx`: 새 선택 prop `picks?`. ctx = `PREVIEW_CTX` + (skip 있으면 `skip`) + (picks에 칸이 있으면 `picks`) — 둘 다 없으면 `PREVIEW_CTX` 그대로(지금 같음 시험 그대로). [PDF로 받기]는 이 미리 보기를 인쇄하므로 따로 할 일 없다.
- `export/html.ts`: `ExportPayload`에 `picks?: Record<ItemId, string[]>`(skip처럼 옛 자료 모양도 받으려고 선택 칸). `mapCodes`는 `...payload`로 칸을 그대로 옮긴다(묶음 이름은 코드가 아니라 꼬리를 붙이지 않음).
- `export/download.ts`: `DownloadArgs.picks?: GroupPicks`. 파일 자료 `picks` = 파일 안 이름만 남긴 새 객체: `const names = new Set(list.flatMap((one) => one.clinic.groups.map((group) => group.name)))`, 카드마다 `picks[card].filter((name) => names.has(name))`(받은 차례, 새 배열) — 빈 배열이 된 카드 칸은 넣지 않는다(없으면 `{}`). 원장님 체크 skip이 `actualSkip`(겹친 이름)만 실리는 것과 같은 까닭: 파일에는 그 의원에 필요한 것만. 작은 함수(`filePicks(picks, list)`)로 두고 download.test가 바로 본다.
- `export/viewer.tsx`: `readPayload`가 `{ ...value, skip: skipOf(value.skip), picks: cleanPicks(value.picks) }`로 넘긴다(`isPayload`의 타입 꼴은 `Omit<ExportPayload, 'skip' | 'picks'> & { skip?: unknown; picks?: unknown }`).
- `export/ReportView.tsx`: `const picks = payload.picks ?? NO_PICKS`(꾸러미 밖에서 옛 자료를 넘겨도 빈 객체), ctx = 지금 ctx + (picks에 칸이 있으면 `picks`). 카드 · 핵심 요약 · 탭 모두 그 ctx다. 고르기 단추는 없다(onPick 안 넘김). TASK-65 시험은 넘기는 ctx(예: `../models` `cardModel` 엿보기)만 보고, 받은 HTML에서 c55 · c54 탭 이름이 고른 묶음인지는 모델(TASK-63)이 함께 있어야 하므로 TASK-66 `groupPickWiring.test.tsx`가 본다.

### 잇기 (TASK-66)
- `StatsBoard.tsx`: `CardHooks = { onRxPick; onJump; onPick?: OnGroupPick }`. 새 선택 prop `groupPick?: { picks: GroupPicks; onPick: OnGroupPick }`. `const picks = groupPick?.picks ?? NO_PICKS`, ctx = `{ doc: null, rx, cmp: 'prev' }` + (skip 있으면 `skip`) + (`Object.keys(picks).length > 0`이면 `picks`) — `useMemo` 의존에 `picks`. hooks = `{ onRxPick, onJump, ...(groupPick ? { onPick: groupPick.onPick } : {}) }`.
- `renderCard.tsx`: `withSkip` 옆에 `withPicks(ctx, picks)`(칸이 있으면 얹고, 없으면 쥔 ctx의 picks 칸을 지움 — withSkip과 같은 꼴). `CardSlot`의 ctx = `withPicks(withSkip(held, start.skip), start.picks)`(의존 `held` · `start.skip` · `start.picks`). `BoardCard onPick={stats && hooks !== undefined ? hooks.onPick : undefined}`.
- `src/components/stats/StatsScreen.tsx`: `const groupPick = useGroupPick()` 한 번, `StatsBoard groupPick={groupPick}`, `ReportPane`에 새 prop `picks={groupPick.picks}` → `ReportTab picks`.
- 시험 파일 `src/components/stats/groupPickWiring.test.tsx`(새 파일 — `docSkipWiring.test.tsx`의 가짜 · 도움 함수를 본뜸).

### 도움말 글 (`registry.ts`, TASK-62)
- c55 · c54 `how`를 AC-10053.16 글(notes.md 그대로)로. §19-C 표 c55 · c54 '도움말' 줄의 '바꿀 글' 칸을 이 글로 고쳤다 — `registry.test.ts`(AC-10001.6 · AC-10034.3)가 그 칸으로 registry 도움말을 보므로 명세를 고친 지금 RED이고 registry.ts를 고치면 GREEN이다(registry.test.ts는 고치지 않음). 두 글에 §19 피할 말이 없다.

### 자료 흐름
- 기억 → 통계 탭: `useGroupPick`(StatsScreen, 저장소) → picks → `StatsBoard` ctx.picks → `GroupBlock` → `renderCard` → `CardSlot`(늘 지금 picks로 ctx) → `cardModel` c55 · c54(`chosenOf`) → 탭 그림 `pick`.
- 기억 → 보고: 같은 picks → `ReportPane` → `ReportTab` → `Preview` ctx.picks(미리 보기 · PDF), `downloadHtml`(파일에 담는 기간들의 묶음 이름에 있는 이름만 · 빈 카드 칸 뺌) → `ExportPayload.picks` → 받은 파일 `viewer`(`cleanPicks`) → `ReportView` ctx.picks.
- 체크 바꾸기: `GroupPicker` → `Tabs`(첫 탭으로) → `Viz` → `CardViz` → `BoardCard.onPick` → `hooks.onPick` → `useGroupPick.onPick`(`nextPicks` → 상태 · 저장소) → 위 두 흐름으로 다시 그림.

### 결정과 까닭
- 이름으로 기억: 묶음 열쇠(`group.key`)는 코드 목록에서 만들어져 묶음 코드를 고치면 바뀐다. 사용자가 보는 것은 이름이고, 시안이 '묶음 이름을 바꾸면 고른 것에서 빠진다'로 정했다.
- ctx로 넘김: 카드마다 상태를 카드 틀에 두면 보고 미리 보기 · 받은 HTML에 같은 고름을 보낼 길이 없다. 원장님 체크 skip과 같은 길(ctx · 보고 prop · 파일 자료)이라 새 길이 적다.
- 고를 수 있는 것만 겹침: 이 기간 받은 분이 없는 묶음을 고른 채로 두면 빈 탭이 생긴다. 그런 묶음은 그 기간에만 빠지고 기억에는 남는다.
- 쓸 때 넘기는 목록(`all`)은 고를 수 있는 이름만: 목록 모든 이름(이 기간 없음 줄 포함)을 넘기면, 이 기간 없음이라 잠시 빠진 기억 이름이 그 화면에서 다른 체크를 바꿀 때 기억에서 지워진다(사용자가 그 묶음을 푼 적이 없는데도). 고를 수 있는 이름만 넘기면 그 이름은 `all` 밖이라 `nextPicks`가 그대로 남기고, 그 묶음을 받은 분이 있는 기간으로 돌아가면 다시 고른 묶음으로 보인다('다른 기간 고른 것을 지우지 않는다'와 같은 뜻). 12-07 본 창 결정.
- 단추는 통계 탭만: 보고 · HTML은 보는 곳이라 통계 탭에서 고른 것을 따른다(시안).

### 위험
- 탭이 하나일 때 줄: `Tabs`는 지금도 탭이 하나면 줄을 그린다. 탭 하나를 줄 없이 풀어 그리는 곳은 모델(c39, AC-10051.3)이라 c55 · c54에는 해당이 없다 — 하나만 골라도 탭 단추 하나 + `묶음 고르기` 줄이다(시안).
- 기억 열쇠: 의원마다 나누지 않는 한 열쇠다. 관리자가 다른 의원을 볼 때도 같은 기억을 쓰고, 이름이 겹치는 묶음(예: 두 의원 다 `도수치료`)은 그 의원에서도 고른 것으로 보인다. 쓸 때 `all`(그 화면의 고를 수 있는 이름)에 든 이름만 새 고름으로 바뀌고, 그 밖 이름(다른 의원 · 다른 기간 · 이 기간 없음 묶음)은 남는다.
- 옛 HTML 파일: `picks` 칸이 없으면 빈 객체 → 처음 고름(지금 모양). 새 파일의 `picks`에는 그 파일에 담은 기간들의 처방 묶음 이름에 있는 이름만 들어간다(다른 의원 · 지운 묶음 이름은 빠짐 — 원장님 체크 skip처럼 필요한 것만). 그 안에서 이 기간 없음 묶음은 모델이 기간마다 다시 거른다.
- 꾸러미 막은 글자: `viewer.tsx`가 `groupPick.ts`에서 `cleanPicks`만 가져와도 esbuild가 저장소 함수를 버려야 한다. `scripts/build-board-viewer.test.ts`가 깨지면 `cleanPicks`만 저장소 없는 곳으로 옮기는 명세 고침이 필요하다(일꾼은 고치지 말고 보고).
- 다시 그림 품: 체크를 바꾸면 ctx가 바뀌어 그 탭 카드 모두가 모델을 다시 센다(원장님 체크와 같음). 한 번 누를 때 한 번이라 받아들임. 카드 열쇠(`{id}|{rxKey}`)에 picks가 없어 카드 안 탭 · 뜬 창 상태는 남는다.
- 뜬 창이 카드 아래로 넘침: 카드 틀(`article`)은 넘침을 자르지 않고 창은 `z-30`이라 아래 카드 위에 뜬다. 묶음이 많으면(열 개 넘게) 창이 길어진다 — 묶음은 병원이 몇 개만 만드는 것이라 받아들임.
- jsdom은 자리를 계산하지 않으므로 TASK-66을 합친 뒤 본 창이 ssk-screen-check 하네스로 원장님 탭(창 닫힘 · 엶) 1440 · 1024 사진을 찍어 가로 넘침 0 · 카드 밖 넘침 0을 확인한다.

## 34. 보고 탭 체크 줄에 종이 원장님도 (TASK-67, REQ-10054, 12-07)

**까닭.** 체크 줄 이름(`doctorNames(boardData)`)은 보는 기간 원장님뿐인데, 보고 탭 주차별 치료 현황 종이(`InjWeekSection`)는 자기 달(예: 9월) 원장님을 그린다. 그 달에만 진료한 원장님은 줄에 없어 종이에서 뺄 수 없었다(사용자 12-07 "1에는 김남현있는데 2에는 없어"). 종이는 원장님 체크를 위 줄에 맡긴 뒤(AC-10044.8) 자기 체크 줄이 없다.

**구성.**
- `board/doctorSkip.ts`: `withPaperNames(base: readonly string[], paper: readonly string[]): string[]` — `[...base, ...paper 가운데 base에 없고 NO_DOCTOR 아니고 trim 빈 글 아닌 것(차례, 한 번)]`. 순수 함수.
- `report/InjWeekSection.tsx`: 선택 prop `onDoctors?: (names: string[]) => void`. `const docKey = injDoctorNames(pages).join('\u0000')`로 `useLayoutEffect(() => { onDoctorsRef.current?.(docKey === '' ? [] : docKey.split('\u0000')) }, [docKey])`, 내려갈 때 `onDoctorsRef.current?.([])`(정리는 따로 마운트 효과에서). `onDoctors`는 ref로 쥐어 의존에서 뺀다(부르는 쪽이 새 함수를 줘도 다시 부르지 않게). `useLayoutEffect`라 기간 원장님 0~1분일 때 종이 자기 체크 줄이 한 번 보였다 사라지는 깜빡임이 없다.
- `StatsScreen.tsx`: `const [paperDocs, setPaperDocs] = useState<readonly string[]>([])`, `periodNames = useMemo(() => doctorNames(boardData), [boardData])`, `docNames = useMemo(() => withPaperNames(periodNames, view === 'report' ? paperDocs : []), [periodNames, view, paperDocs])`, `InjWeekSection onDoctors={setPaperDocs}`(상태 세터라 늘 같은 함수). `docRow` · `useDocSkip` · 종이 `skip`은 이 `docNames`를 따른다. 보고 칸(`ReportPane skip`)에는 `reportSkip = useMemo(() => actualSkip(docSkip.skip, periodNames), …)`를 준다(AC-10054.5).

**흐름.** 보고 탭 → `StatsBoard`가 `report`를 그림 → 종이가 pages를 정함 → `onDoctors(names)` → `paperDocs` → `docNames` → `useDocSkip` → 체크 줄(`StatsBoard docs`) · 종이 `skip`(`docSkip.skip`) · 보고 칸(`reportSkip`). 다른 탭 → `view !== 'report'`라 그 첫 그림부터 `docNames` = 기간 이름(종이가 내려가며 `onDoctors([])`로 `paperDocs`도 비움).

**결정.**
- 종이 이름은 기간 이름 뒤에 붙인다(기간 원장님 차례가 흔들리지 않게).
- 줄이 보이는 기준(둘 이상)은 더한 목록으로 센다. 기간 원장님 0~1분 + 종이 원장님이면 위 줄이 생기고 종이 자기 줄은 없다(한 화면에 체크 줄 하나). 지금 시험 하나의 기대가 이에 맞춰 바뀐다(AC-10054.3).
- '한 분은 남아야 해요' 잠금 · '모두 빼면 아무도 안 뺌'은 줄 목록(더한 목록) 기준 그대로다. 그래서 보고 탭에서는 기간 원장님을 모두 풀고 종이 원장님만 남길 수 있다 — 그 경우 보고 칸에는 `actualSkip(…, 기간 이름)` = `[]`을 줘 빈 미리 보기 · 빈 받은 HTML을 막는다(AC-10054.5). 종이는 그 달 이름만 쓰므로 `docSkip.skip` 그대로 준다.
- 보고 칸 미리 보기 카드 · 받은 HTML은 보는 기간 숫자라 종이에만 있는 분 줄이 원래 없다. 그분을 빼도 그 카드들은 같다(`actualSkip`이 그 이름을 거름). 위 줄 꼬리표에는 그분 이름이 나온다 — 종이가 그분을 뺐다는 뜻.

**위험.**
- 되풀이 그림: 종이 효과는 이름 글이 바뀔 때만 부르고 세터는 같은 함수라 고리가 없다. 시험으로 '같은 목록은 한 번' · '내려가면 빈 목록'을 본다.
- 종이 달을 바꿀 때 줄이 바뀌는 것(앞 달 · 다음 달)은 바란 동작이다.

## 35. 주차별 치료 현황 1장 '맨 위 요약' 고르기 (TASK-68, REQ-10055, 12-07)

**까닭.** 원장님 체크를 풀면 `injPaper`가 남은 줄 장(`rest` · `one`)으로 요약 칸까지 셌다(doctor-pick · doctor-skip · doctor-check 설계). 물금 쪽 팀장님이 "첫페이지 맨위에 있는 데이터 총진료비 등 → 병원 전체 데이터"를 부탁했고, 첫 시안(늘 병원 전체)을 본 사용자가 "선택할수있게"를 원했다.

**구성.**
- `report/injWeekText.ts`: `InjPaperContext`에 `hospitalKpis?: boolean`. `injPaper`에서 `const kpiOf = ctx.hospitalKpis === true ? page : seen` — `kpis: kpis(kpiOf.month.total, kpiOf.previous?.total ?? null, partial ? upTo : null, g, ctx.hospitalKpis === true || (only === null && !cut) ? HOSPITAL_LEAD : '')`. `partial` · `upTo`는 그 달 범위라 거르기 전 · 뒤가 같다. 나머지(`band` · `review` · `rooms` · `charts` · `compare`)는 지금처럼 `seen`. `kpis` 주석 · 파일 머리 주석에 한 줄.
- `report/InjWeekSection.tsx`: `const [kpiMode, setKpiMode] = useState<'hospital' | 'picked'>(readKpiMode)`(처음 그림에서 localStorage를 try로 읽음 — 없거나 다른 값이면 `'hospital'`), 단추 누르면 `setKpiMode` + `localStorage.setItem('ssk-stats-inj-kpi', value)`(try). `views`의 `pageCtx`(`only` · `skip`을 줄 때)에 `kpiMode === 'hospital' ? { hospitalKpis: true } : {}`를 더한다. 고르기 줄 `인쇄할 달` 칸 다음에 `{full && off.length > 0 && <div role="group" aria-label="맨 위 요약" className={TOOL}>…</div>}` — `함께 볼 묶음` 무리와 같은 짜임(이름표 `aria-hidden` 글 + `ds.segment.group` 안 단추 둘).

**결정.**
- 처음 값 `병원 전체`(팀장님 부탁). 지금 동작은 `체크한 원장님만`으로 남는다.
- 칸은 실제로 뺀 원장님이 있을 때만(둘이 같으면 고를 까닭이 없음).
- 기억은 이 브라우저 한 곳(원장님 체크 `ssk-stats-doc-skip`처럼). 의원마다 따로 두지 않는다.
- 총평 첫 줄 숫자는 고른 것과 상관없이 남은 원장님 합(앞말이 뺀 것을 알려 줌).
- `injPaper`의 처음 값(`hospitalKpis` 없음)은 지금 동작이라 지금 `injWeekText` 시험은 그대로 통과한다. 바뀌는 것은 `InjWeekSection` 시험 가운데 뺀 상태의 요약 칸 기대(처음 값이 `병원 전체`라서)뿐이다.

**위험.** 처음 그림에서 localStorage를 읽으므로 서버 그림이 없다(통계 화면은 브라우저에서만 그림 — 받아들임). 시험 설정은 저장소를 비우지 않으므로 `InjWeekSection.test.tsx`에 `beforeEach(() => localStorage.clear())`를 더한다(앞 시험의 `'picked'`가 뒤 시험으로 넘어가지 않게). 저장소에는 누를 때만 쓴다 — 지금 시험(AC-2741.3 · AC-10044.8)이 그릴 때 `setItem`이 안 불리는지 본다. 위 줄 skip으로 모든 달이 상자인 때처럼 칸이 보여도 바뀌는 종이가 없는 경우는 받아들임(해 없음). 파일 머리 주석에 '맨 위 요약' 기억 한 줄을 더한다.

## 36. 주차별 치료 현황 1장 맨 위 돈 세 칸 = 매출 탭 (TASK-69, REQ-10056, 12-07)

**까닭.** 같은 의원 같은 달인데 종이 '병원 총 진료비'가 매출 탭 '총매출'보다 조금 적다(물금 11월 1,208,890원 · 0.27%). 둘 다 비트 총진료비(수납한 날)지만 종이는 원장님별로 나누려고 진료의가 없는 돈을 버리고(`helper/.../Stats/StatsRows.cs` `if (doctor == null) continue;`) 한 달을 한 번에 읽는다. 매출 탭은 하루씩 읽고 진료의가 없는 돈도 넣는다. 1회 진료비 나눗수도 다르다(종이 신환+재진 환자·날, 매출 탭 접수 건수). 사용자가 병원 전체일 때 매출 탭과 똑같게 하기로 했다.

**구성.**
- 새 `report/injSales.ts`(순수, 네트워크 · React 없음): `export type InjSales = { total: number; daily: number; perVisit: number | null }`, `injSalesOf(rows: readonly SavedRevenueDay[], span: DateRange): InjSales | null` — `byDay = new Map(rows.filter((r) => dayRevenue(r) !== null).map((r) => [r.date, r]))`, `eachDay(span).every((d) => byDay.has(d))`가 아니면 null, `sum = sumPeriod([...byDay.values()], span)`, `sum === null || sum.workDays === 0`이면 null, 아니면 `{ total: sum.total, daily: Math.floor(sum.total / sum.workDays), perVisit: perVisit(sum) }`(`lib/revenue/summary.ts`의 `dayRevenue` · `sumPeriod` · `perVisit`, `lib/analytics/dates.ts`의 `eachDay` — 통계 판 매출 카드와 같은 함수). `injSalesSpan(pages: readonly InjWeekPage[]): DateRange | null`.
- `report/injWeekText.ts`: `InjPaperContext`에 `hospitalSales?: { now: InjSales; before: InjSales | null }`. `injPaper`에서 `const hospitalTop = hospitalKpis || (only === null && !cut)`, `const money = hospitalTop ? (ctx.hospitalSales ?? null) : null`. `kpis(…, hospitalTop ? HOSPITAL_LEAD : '', money)` — money가 있으면 일평균 · 1회 · 총 세 칸만 `money.now` 값 · `rel(now 값, money.before?.같은 값 ?? null)`(총 진료비의 덜 불러온 달 글은 그대로). `foot: money === null ? foot1(g) : `${foot1(g)} · ${SALES_FOOT}``(SALES_FOOT = `맨 위 병원 진료비 세 칸(일평균 진료비 · 1회 진료비 · 병원 총 진료비) = 매출 탭과 같은 셈(진료의가 없는 돈도 넣어요 · 일평균 = ÷ 진료한 날 · 1회 = ÷ 접수 건수)`). 파일 머리 주석 · `kpis` 주석에 한 줄.
- `report/InjWeekSection.tsx`: prop 둘(`loadSales` · `salesRevision`). 장 계산(`pages`) 뒤 · 이른 return 앞에 `useEffect`: `loadSales`와 `injSalesSpan(pages)`가 있으면 `Promise.resolve().then(() => loadSales(span))`로 부르고(던짐도 거부로), 배열이면 `{ key, rows }`를, 아니면 · 실패면 `{ key, rows: null }`을 상태에 둔다(key = span 첫 날 · 끝 날 · salesRevision, 내려가거나 key가 바뀌면 늦게 온 답은 버림). 지금 key의 rows가 있고 그 장 now(`injSalesOf(rows, 그 달 첫 날 ~ 끝 날)`)가 null이 아닐 때만 `ctxOf(page)`(장마다 바탕 ctx)에 `hospitalSales`를 더한다(넣을 자리: `pages` 계산 뒤 · 첫 이른 return 앞) — 그래서 `views`의 전체 · 빼고 보기 · 한 분 보기 ctx와 [인쇄]가 모두 받는다. `rateOf` · 신환 따라가기는 지금 ctx를 쓰되 `hospitalSales`를 읽지 않는다.
- `StatsScreen.tsx`: 모듈 위 `const loadInjSales = (span: DateRange) => createRevenueStore(supabaseBrowser()).loadDays(span)`, `<InjWeekSection … loadSales={loadInjSales} salesRevision={revenueSyncs} />`.

**결정.**
- 매출 탭 셈을 그대로 부른다(같은 함수) — 숫자가 한 원도 다르지 않게.
- 그 달 날짜가 하루라도 빠지면 지금처럼 원장님 합(틀리게 작은 숫자를 쓰지 않음). 앞 달만 빠지면 대비 '–'(종이 숫자와 섞지 않음).
- 요약 칸 이름은 그대로(`일평균 진료비` · `1회 진료비` · `병원 총 진료비`). 바뀐 셈은 계산 글 한 문장으로 알린다(그 장에만).
- 아래 원장님 표 진료비(몫)는 그대로라 다 더해도 맨 위보다 진료의가 없는 돈만큼 적을 수 있다(받아들임, 범위 밖).
- 읽기 실패는 조용히 지금 그대로(종이는 이미 다른 숫자로 그려짐 — 오류 상자를 더하지 않음).
- `salesRevision`: 비트 PC에서 불러오기 뒤 매출 읽기가 끝나면 어제까지 날이 채워지므로 다시 읽는다.
- 이번 달(덜 불러온 달): 종이는 오늘까지 불러오고(`loadPlan.ts` `to: today`) 매출은 '오늘 진료 끝' 전에는 어제까지 저장돼서(`sync.ts`), 그 장은 대개 매출 날이 하루 빠져 지금 숫자(원장님 합)다. 승인 규칙('하루라도 빠지면 지금처럼') 그대로 받아들인다 — 다 끝난 달은 매출 탭과 같다. 사용자에게 알린다.
- 총평 첫 줄의 '일평균 진료비' 대비(`review`)는 원장님 합 그대로라 같은 1장의 요약 칸 대비와 조금 다를 수 있다(받아들임 — 총평은 거른 장을 말한다).

**위험.** 읽기가 오기 전 잠깐 지금 숫자로 그렸다가 바뀐다(받아들임 — [인쇄]는 사람이 누름). 지금 `InjWeekSection` 시험은 `loadSales`를 주지 않아 그대로 통과한다. 통계 화면 시험의 `createRevenueStore` 가짜가 `loadDays`를 안 주거나 undefined를 주면 '배열이 아닌 답'으로 지금 그대로다.
