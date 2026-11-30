# 설계: 환자 탭 엑셀로 받기 · 리비짓 캘린더용 엑셀

## 1. 개요
- 네 도구(F/U 명단 · 예약 문자 명단 · 정기 주사 문자 명단 · 장기 미방문 명단)에 [엑셀로 받기]: 화면은 지금 고르기 값을 Worker에 보내고, Worker가 그 고르기로 표 줄을 다시 만든 뒤 차트번호를 더해 xlsx 바이트를 만든다. 화면은 바이트를 Blob으로 그 PC에 내려받는다(청구 [엑셀 내려받기]와 같은 길, `ClaimScreen.saveFile`)
- '리비짓 사용'이 켜진 의원만 F/U 명단·정기 주사 문자 명단에 [리비짓 캘린더용 엑셀]: 같은 부품(`RevisitPanel`)이 도구가 이미 가진 보기 모양(F/U `FollowupView`·정기 주사 `RecallView`, 차트번호 포함)에서 줄을 골라 처음 넣는 값으로 10칸을 채운다. 고치기는 화면 메모리에만. [리비짓 양식으로 받기] → 10칸 글을 Worker로 보내 `Receptions` 파일 바이트를 받아 내려받고 → 명단에서 온 줄은 `v|` 표시를 도우미 저장에 남긴다
- 서버에 새로 가는 것은 `revisit_settings`(리비짓 사용 · 처음 넣는 값) 한 표뿐이다. 환자 값은 Worker·화면 메모리·그 PC의 파일·도우미 저장(contact.dat, 암호화)에만 있다
- 시안: `docs/mockups/patients-excel/index.html`(시안 2, 2026-12-01 승인). 설정 탭 '리비짓 캘린더' 칸은 시안에 없다(아래 '기본값', tasks.md '먼저 할 일')

## 2. 데이터 흐름
```
[엑셀로 받기]  도구 → {type:'excel', ask, tool, filters}  → Worker
  Worker: tool별 지금 보기 모양/읽은 명단 + filters → filter와 같은 함수로 줄 → lib/patients/excel 시트 줄(차트번호 더함)
          → import('@/lib/patients/excel')로 xlsx 바이트 → {type:'excel', ask, tool, ok, bytes, fileName, count}
  도구: saveFile(bytes, fileName) → 알림 줄 '엑셀로 받았어요 · N명'

[리비짓 캘린더용 엑셀] (revisit_settings.enabled 참일 때만 보임)
  PatientsScreen: useRevisitSettings()(Supabase revisit_settings 한 줄) · useClinicProfile()(병원 정보 휴진일·요일)
  도구 → RevisitPanel(view 줄·undecided, 오늘, marksLoaded, 설정, 휴진 정보, post/listen)
  RevisitPanel: lib/patients/revisit.revisitSource(…) → revisitRow(…, defaults) → 메모리 상태(고침·더함·뺌)
    → rows/RevisitTable·rows/RevisitUndecided가 props로만 그림(노랑·빨강·파랑 판단은 lib 함수)
  [리비짓 양식으로 받기] → {type:'revisit-excel', ask, tool, today, rows: 10칸 글[]} → Worker → {type:'excel', …}
    → saveFile → {type:'revisit-mark', keys: ['v|…'], on: true, today} → Worker 저장 줄 → store.save(도우미)
    → 열쇠마다 marked + views 다시 보냄 → 도구 보기 모양의 revisit 참 → 표 칩 '리비짓에 넣음' · 칸에서 빠짐
  [리비짓 열기] → <a href={저장한 주소} target=_blank rel="noopener noreferrer"> (환자 값 없음)

[설정 탭 '리비짓 캘린더'] RevisitSetting → loadRevisitSettings / saveRevisitEnabled (enabled 칸만)
```
- 화면 ↔ Worker 메시지에는 환자 값이 오가지만 브라우저 안(postMessage)이다. 서버·브라우저 저장소로 가지 않는다
- F/U·정기 주사 줄은 이미 차트번호를 갖고 화면에 온다(`FollowupRow.chart`·`RecallRow.chart`, 지금 그대로). 예약·장기 미방문 줄은 차트번호가 줄 열쇠 안에만 있으므로(AC-2802.7) 그 두 파일은 Worker가 읽은 명단(`lists.*.data.rows`, 열쇠 → 차트번호)에서 채운다. 화면에 차트번호 글자를 새로 그리지 않는다(리비짓 칸의 차트번호 칸은 F/U·정기 주사 줄 값)

## 3. 구성 요소 / 인터페이스

### 3-1. 순수 계산 (환자 자료 구역 `lib/patients`, TASK-2)
`src/lib/patients/revisit.ts`
```ts
export const REVISIT_COLUMNS = ['진료상태','이름','전화번호','주민등록번호','차트번호','예약일자','예약시간','진료항목','담당자','메모'] as const
export type RevisitColumn = (typeof REVISIT_COLUMNS)[number]
export type RevisitDefaults = { status: string; itemInjection: string; itemFollowup: string; itemRecall: string; time: string; staff: string; memo: string; url: string }
export const REVISIT_DEFAULTS: RevisitDefaults // 예약 예정 · 주사 · 진료 · '' · '' · '' · '' · ''
export function readRevisitDefaults(x: unknown): RevisitDefaults            // 칸마다 글·길이 검사, 틀린 칸만 기본값
export function checkRevisitDefaults(d: RevisitDefaults): 'status' | 'length' | 'time' | 'url' | 'private' | null
export function revisitUrl(text: string): string | null                     // '' → '', https 붙임, host re-visit.kr·*.re-visit.kr만, 300자
export const revisitMarkKey = (key: string) => `v|${key}`
export type RevisitRange = { from: string; to: string }
export function revisitRange(today: string): RevisitRange                  // T+1 ~ T+30
export function revisitSource(tool: 'followup', view: Pick<FollowupView,'rows'|'undecided'>, range, unsentOnly): RevisitPick
export function revisitSource(tool: 'recall', view: Pick<RecallView,'rows'>, range, unsentOnly): RevisitPick
export function revisitRow(source: RevisitSource, d: RevisitDefaults, tool): RevisitRow   // AC-9604.5
export function blankRevisitRow(id: string, d: RevisitDefaults): RevisitRow              // AC-9605.2
export function undecidedRevisitRow(u: RevisitUndecided, day: string, d: RevisitDefaults): RevisitRow
export function phoneDigits(phone: string): string                          // 줄표·빈칸 뺌
export function isMobile(phone: string): boolean                            // ^01[016789]\d{7,8}$ (숫자만 본 값)
export type ClosedInfo = { hours: DayHours[]; closedDates: string[] } | null // DayHours = types/clinicProfile(병원 정보 그대로)
export function isOffDay(day: string, closed: ClosedInfo): boolean          // 일요일 || isClosedOn({days: hours, closedDates}, day)
export function nextOpenDay(day: string, closed: ClosedInfo): string | null // 다음 날부터 60일 안
export function revisitProblems(cells: Record<RevisitColumn, string>): RevisitColumn[] // 이름·예약일자·예약시간
export function revisitCells(row: RevisitRow): string[]                     // 파일 10칸 차례
```
- 휴진 판단은 `lib/calendar/clinic.isClosedOn`을 그대로 부른다(예약 탭과 같은 규칙, 둘 다 환자 자료 구역)
- 개인정보 모양 검사는 `lib/worklog/notes.privacyProblem`(전화·주민번호·메일)을 쓴다

`src/lib/patients/excel.ts` (청구 `lib/precheck/excel.ts`와 같은 방식)
```ts
export function followupSheet(rows: readonly FollowupRow[]): Cell[][]
export function recallSheet(rows: readonly RecallRow[]): Cell[][]
export function reservationSheet(rows: readonly ReservationRow[], chartOf: (key: string) => string): Cell[][]
export function lapsedSheet(rows: readonly LapsedRow[], chartOf: (key: string) => string): Cell[][]
export function buildListExcel(tool: ListExcelTool, sheet: Cell[][]): ArrayBuffer   // 시트 이름·글자 칸(전화·차트번호 '@')
export function listExcelName(tool: ListExcelTool, span: { from: string; to: string } | string): string
export function buildRevisitExcel(rows: readonly (readonly string[])[]): ArrayBuffer // 시트 Receptions, 모든 칸 t:'s' z:'@', 빈 값은 칸 없음
export function revisitExcelName(tool: 'followup' | 'recall', today: string): string
```
- 글자 칸은 `{ t: 's', v, z: '@' }`로 직접 넣는다(`aoa_to_sheet`의 글은 글자 칸이지만 칸 서식까지 '@'로 맞춰 엑셀에서 고쳐도 숫자로 바뀌지 않게). 숫자 칸(안 오신 날·내원 횟수)만 `t: 'n'`

### 3-2. 모양 (`src/types/patients.ts`, TASK-2)
- `FollowupRow`·`RecallRow`·`UndecidedRow`에 `revisit?: boolean`(Worker는 늘 참·거짓을 넣는다. 지금 시험 자료는 없어도 된다)
- `RevisitSource = { key: string; name: string; phone: string; chart: string; date: string; visitKind: VisitKind | null; label: string; note: string }`
- `RevisitUndecided = { key: string; name: string; phone: string; chart: string; lastVisit: string; note: string }`
- `RevisitPick = { rows: RevisitSource[]; undecided: RevisitUndecided[]; hidden: number }`
- `RevisitRow = { id: string; key: string | null; cells: Record<RevisitColumn, string>; initial: Record<RevisitColumn, string>; note: string }` — `key`는 명단에서 온 줄의 줄 열쇠(더한 줄은 null), `initial`은 처음 채운 값(파란 칸 판단)
- 메시지(화면 → Worker)
  - `{ type: 'excel'; ask: number; tool: 'followup'; filters: FollowupFilters }` · `…'recall'; filters: RecallFilters` · `…'reservations'; filters: ReservationFilters` · `…'lapsed'; filters: LapsedListFilters`
  - `{ type: 'revisit-excel'; ask: number; tool: 'followup' | 'recall'; today: string; rows: string[][] }`
  - `{ type: 'revisit-mark'; keys: string[]; on: boolean; today: string }`
- 메시지(Worker → 화면): `ExcelMessage = { type: 'excel'; ask: number; tool: ExcelTool; ok: true; bytes: ArrayBuffer; fileName: string; count: number } | { type: 'excel'; ask: number; tool: ExcelTool; ok: false; code: string }`, `ExcelTool = 'followup' | 'recall' | 'reservations' | 'lapsed' | 'revisit-followup' | 'revisit-recall'`. 표시 답은 지금 `marked`(열쇠마다)
- 부품이 쓸 좁은 형: `RevisitRequest = Extract<PatientsScreenMessage, { type: 'revisit-excel' | 'revisit-mark' }>`, `RevisitReply = ExcelMessage | Extract<PatientsWorkerMessage, { type: 'marked' }>` — 패널이 `usePatientsWorker`의 `ToolRequest`를 기다리지 않게(TASK-5·TASK-4 동시)

### 3-3. Worker (`src/workers/patients`, TASK-4)
- `jobs.ts`
  - `buildFollowup`·`buildRecall`: 줄과 날짜 미정 줄에 `revisit: hasMark(marks, revisitMarkKey(key))`
  - `withMarks`: `contacted`와 함께 `revisit`도 맞춘다. 보기 모양에 `undecided`가 있으면 그 줄의 `revisit`도
  - `pruneMarks`: `v|` 열쇠 규칙(AC-9606.8). 안쪽이 `f|`면 F/U 보기 모양이 있을 때 `rows`·`undecided` 열쇠에 있어야 남고, `r|`면 정기 주사 보기 모양이 있을 때 `rows`에 있어야 남는다. 그 밖은 그대로
  - `excelSheet(tool, …)`: 고르기 → 줄(`filterFollowup`·`filterRecall`·`reservationsListView`·`lapsedListView` 그대로) → `lib/patients/excel` 시트 줄. 예약·장기 미방문은 읽은 명단에서 `key → chart` 표를 만들어 넘긴다
  - `contactCounts`는 고치지 않는다(`v|`를 세지 않음)
- `handler.ts`
  - `onExcel`: 보기 모양·읽은 명단이 없거나 만들다 던지면 `{ok:false, code:'E-PATIENTS-EXCEL'}`. 되면 `await import('@/lib/patients/excel')`(글자로 고정한 경로) 뒤 바이트를 보낸다(`postMessage`에 바이트를 넘김). F/U build·저장 줄을 기다리지 않는다
  - `onRevisitExcel`: 줄 수 1~1,000 · 줄마다 10칸 글 · 칸 100자 이하를 보고 `buildRevisitExcel`. 틀리면 `E-PATIENTS-EXCEL`
  - `onRevisitMark`: 열쇠 1~1,000개, 모두 `v|`이고 안쪽이 지금 F/U `rows`·`undecided`·정기 주사 `rows`에 있어야 받는다(`knownKey`에 `v|` 갈래). 저장 상태가 'loaded'가 아니면 그 번호로 모두 실패. 받으면 지금 `{kind:'marks', keys, on, today}` 일로 저장 줄에 넣는다(지금 `mark-many`는 `on: true`·`s|`·`l|`만 받으므로 손대지 않고 새 메시지로 둔다)
  - 저장이 되면 지금 `settle`이 `v|`(비트 명단 열쇠 아님)를 보고 `postViews()` → 화면의 보기 모양이 새 `revisit` 값을 받는다

### 3-4. 저장 층 · 오류 번호 (TASK-3)
`src/lib/storage/revisitSettings.ts` — 브라우저 → Supabase RLS. 환자 값 없음. 모양 검사는 하지 않고(lib/patients 몫) 받은 대로 옮긴다
```ts
export type RevisitSettingsRow = { enabled: boolean; defaults: unknown } // 줄 없음 → { enabled: false, defaults: null }
export async function loadRevisitSettings(client): Promise<RevisitSettingsRow>          // 실패 PatientsStorageError('E-PATIENTS-SETTINGS-READ')
export async function saveRevisitEnabled(client, enabled: boolean): Promise<void>         // upsert({ enabled }, onConflict hospital_id)
export async function saveRevisitDefaults(client, defaults: Record<string, string>): Promise<void> // upsert({ defaults: { v: 1, ...defaults } })
```
- 실패는 `PatientsStorageError`(지금 `lib/storage/messageTemplates.ts`의 것)로 번호만 싣는다
- 오류 번호 셋(`src/types/errors.ts`·`src/lib/errors.ts`, '병원' 낱말 없음)
  - `E-PATIENTS-SETTINGS-READ`: 리비짓 설정을 불러오지 못했어요 / 인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.
  - `E-PATIENTS-SETTINGS-SAVE`: 리비짓 설정을 저장하지 못했어요 / 인터넷 연결을 확인하고 다시 해 주세요. (설정 탭 체크 상자는 앞 값으로 되돌리고, 처음 넣는 값은 칸에 남으므로 두 곳에 다 맞는 글만 둔다 — 2026-12-01 고침)
  - `E-PATIENTS-EXCEL`: 엑셀 파일을 만들지 못했어요 / 다시 눌러 주세요. 계속되면 [다시 불러오기]로 명단을 다시 읽어 주세요.

### 3-5. 화면
- `src/components/patients/useRevisitSettings.ts`(TASK-5): 들어올 때 한 번 읽어 `{ state: 'loading'|'ready'|'failed'; enabled; defaults: RevisitDefaults; saveDefaults(d): Promise<'ok' | ErrorCode> }`. React 상태에만 둔다. 실패면 `enabled` 거짓
- `src/components/patients/saveFile.ts`(TASK-5): `saveFile(bytes, name)` — Blob → `a.download` → 1초 뒤 `revokeObjectURL`(청구와 같음)
- `src/components/patients/RevisitPanel.tsx`(TASK-5, 두 도구가 같이 씀): props `{ tool; view; today; marksLoaded; marksCode?; settings; closed: ClosedInfo; post(m: RevisitRequest); listen(l: (m: RevisitReply) => void); reload(); onClose() }`. 상태: 넣을 날짜·`아직 안 넣은 분만`·고침(`Map<id, Partial<cells>>`)·뺀 열쇠·더한 줄·날짜 미정에서 넣은 줄·방금 받은 파일(바이트·이름·열쇠·줄 수)·표시 답 기다림·오류. 보기 모양이 바뀌면 줄을 다시 만들고 고침은 줄 id(= 줄 열쇠, 더한 줄은 'n1'…)로 다시 붙인다. 처음 넣는 값 펼침·[저장]도 여기
- `src/components/patients/rows/RevisitTable.tsx`·`rows/RevisitUndecided.tsx`(TASK-5, 환자 줄 울타리): 표·날짜 미정 목록을 props로만 그리고 고침·[다음 진료일로]·×·[넣기]는 콜백으로만 올린다. 색 판단 값(노랑·빨강·파랑·문제 칸)은 패널이 계산해 넘긴다
- `src/components/common/Icon.tsx`(TASK-5): 시안 그림 셋 `download`(시안 down)·`plus`·`external`(시안 ext)
- `src/components/settings/RevisitSetting.tsx`(TASK-6): 설정 탭 '리비짓 캘린더' 칸(AC-9603.3·9603.4). `CashFloatSetting`과 같은 틀(읽기 효과·오류 카드·`useReadOnly`). `SettingsPage`에서 `<CashFloatSetting />` 다음, `<DeskAccounts />` 앞
- `src/components/patients/ExcelButton.tsx`(TASK-7): [엑셀로 받기] 한 부품 — `{ tool; filters; disabled; post; listen; onResult(notice) }`. `ask`를 늘려 보내고 같은 `tool`·`ask` 답만 받는다
- 도구 넷(TASK-7): F/U·정기 주사는 `[엑셀로 받기][리비짓 캘린더용 엑셀]` 새 묶음과 펼침 칸(`settings.enabled`일 때만), 예약은 새 묶음 `[엑셀로 받기]`, 장기 미방문은 [명단 복사] 옆. 같은 `CopyNoticeLine`에 결과
- `PatientsScreen.tsx`(TASK-7): `useRevisitSettings()` 한 번, `closed = clinicView.state === 'ready' && clinicView.saved ? { hours: profile.hours, closedDates: profile.closedDates } : null`을 F/U·정기 주사 도구에 넘긴다
- `usePatientsWorker.ts`(TASK-7): `ToolRequest`에 `excel`·`revisit-excel`·`revisit-mark`, `ToolReply`에 `excel`을 더하고 `onMessage`의 `case 'excel'`을 듣는 쪽에 넘긴다
- `rows/FollowupRows.tsx`·`rows/RecallRows.tsx`(TASK-7): PC 표 이름 칸 옆 `row.revisit`이면 초록 칩 `리비짓에 넣음`(`ds.chip.positive`). 휴대폰 줄 목록은 그대로

## 4. '리비짓에 넣음' 표시 저장 (도우미 새 판 없음)
- 자리: F/U 연락함과 같은 도우미 저장 — Worker가 `store.save {payload: {contact: {v:1, marks, recall}}}`로 보내고 도우미가 그 PC의 `contact.dat`에 DPAPI로 암호화해 둔다. 브라우저 저장소·서버에는 두지 않는다
- 열쇠: `v|{원래 줄 열쇠}` — F/U `v|f|{내원번호}|{차트번호}|{다음 날짜}`, 날짜 미정 `v|f|{내원번호}|{차트번호}|`(다음 날짜 빈칸), 정기 주사 `v|r|{규칙}|{차트번호}|{다음 예정일}`. 값 = 표시한 날 `YYYY-MM-DD`(지금 `readStore`가 받는 모양)
- 새로 진료하거나 주사하면 원래 줄 열쇠가 바뀌어 표시가 저절로 풀린다(연락함과 같은 성질). 줄이 명단에서 사라지면 `pruneMarks`가 지운다(AC-9606.8)
- 도우미 새 판이 필요 없는 까닭: `helper/src/Precheck.Core/Contact/ContactStore.cs`는 "contact 안쪽은 풀어 보지 않고 객체인지·크기만 본다"(32MB). `commands.json`의 `store.save` 칸(`contact: json object`)도 그대로다. 열쇠 앞글자만 새것이다(예약 `s|`·장기 미방문 `l|`을 더할 때와 같은 방법, patients-bit-lists). 크롬 확장도 그대로다

## 5. 쉬는 날(일요일·휴진일)은 어디서 오나
- 예약 탭의 '휴진'은 `lib/calendar/clinic.mergeClinic`이 병원 정보(`clinic_profiles`: 요일 진료시간 `hours` 일곱 칸 — null이면 휴진 요일, 휴진일 `closed_dates`)를 가져다 쓴 것이다. 휴진일은 설정 → 병원 정보 칸에서 넣는다(`ClinicProfileCard`). `gcal_off_days`는 직원 휴무라 쓰지 않는다
- 환자 탭은 이미 `useClinicProfile()`로 병원 정보를 읽는다(`PatientsScreen`, 문구 복사용). 같은 값을 넘겨 `isClosedOn({ days: hours, closedDates }, day)`로 본다. 병원 정보 줄이 없거나 못 읽으면 예약 탭도 휴진일이 없으므로 일요일만 본다
- 일요일은 병원 정보와 상관없이 늘 노란색이다(사용자 결정 "일요일이나 휴진일")

## 6. 설정 저장: 새 표 `revisit_settings` (SQL 필요)
- 지금 표 중 맞는 것이 없다: `message_templates`는 문구 줄(이름 30자·본문 2000자) 표라 설정 JSON을 넣으면 문자 문구 도구 목록에 섞이고, `calendar_settings`는 데스크도 쓰는 예약 설정이라 읽기·저장 코드가 모르는 칸을 버린다, `clinic_profiles`는 병원 정보 칸 하나로 통째 저장(`saveClinicProfile`)해 덮어쓸 위험이 있다. 그래서 환자 탭 리비짓 전용 표를 새로 둔다
- `enabled`(리비짓 사용)를 JSON 안이 아니라 따로 칸으로 둔다: 설정 탭 체크 상자와 패널 [저장]이 서로의 값을 덮지 않게 칸 권한·upsert를 칸 하나씩 하고, 뒤 명세 `revisit-sync`가 이 칸 하나를 '리비짓 사용' 스위치로 그대로 읽게. `revisit-sync`가 더 필요한 값(예: 저절로 넣기 켜짐)은 그 명세가 이 표에 칸을 더한다. 리비짓 API 열쇠 같은 비밀값은 이 표에 두지 않는다(그 PC 도우미에만, 수납일지 구글 시트와 같은 방식)
- 데스크는 환자 탭·설정 탭을 못 열고(`DeskGate`) `my_hospital_id()`가 null이라 이 표를 못 본다. 관리자 보는 중에는 환자 탭이 숨으므로 '보기 ×'(restrictive 정책만)
- 우리 의원은 배포 뒤 원장 계정으로 설정 → '리비짓 캘린더' → `리비짓 사용`을 직접 켠다(새 의원은 줄이 없어 꺼짐)

`supabase/migrations/20261201100000_revisit_settings.sql` (사용자가 SQL Editor에 붙여 한 번 실행)
```sql
-- 리비짓 설정: 표 revisit_settings(리비짓 사용 · 처음 넣는 값) (spec patients-excel REQ-9603·REQ-9607)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(앱·CLI는 실행하지 않는다).
-- 먼저 20261028000000_auth.sql(hospitals)·20261030000000_precheck_settings.sql(my_hospital_id()·touch_updated_at())·
-- 20261124000000_admin_view.sql(admin_view_hospital_id())이 들어가 있어야 한다. 그 함수들은 여기서 다시 만들지 않는다.
-- 두 번 붙여 넣어도 그대로다(표는 없을 때만 만들고, 제약·정책·트리거는 지우고 다시 만들고, 권한은 거두고 다시 준다. 이미 있던 줄은 그대로).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다(없으면 설정 탭 '리비짓 캘린더' 칸이 오류 카드이고,
-- 환자 탭은 설정을 못 읽어 [리비짓 캘린더용 엑셀]을 숨긴다. [엑셀로 받기]는 이 표 없이도 된다).
--
-- 무엇을 왜: 병원마다 한 줄. enabled = '리비짓 사용'(새 병원은 줄이 없어 꺼짐, 뒤 명세 revisit-sync도 이 칸을 쓴다),
-- defaults = 리비짓 캘린더 칸의 '처음 넣는 값'(진료상태·진료항목·예약시간·담당자·메모·리비짓 주소). 환자 정보는 없다.
-- 권한: RLS를 켜고 기본 권한을 모두 거둔 뒤 authenticated에 읽기와 두 칸(enabled·defaults) 넣기·고치기만 준다.
-- hospital_id·updated_at은 칸 권한이 없어 기본값(내 병원 · 지금)으로만 채워진다. 지우기 권한·정책은 없다.
-- 정책은 승인된 의원 원장의 내 병원 줄만(데스크·승인 대기·거절은 my_hospital_id()가 null이라 0줄), 그리고 관리자 보는 중에는
-- 보는 의원 줄도 안 보이고 쓰기가 모두 막히는 restrictive 정책 하나(admin_view.sql의 '보기 ×' 표와 같은 글자).
-- check는 NULL을 통과시키므로 defaults 검사는 묶음 전체를 is true로 감싼다. 안 모양 검사는 앱 lib/patients/revisit.ts 한 곳이다

create table if not exists public.revisit_settings (
  hospital_id uuid primary key default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  enabled boolean not null default false,
  defaults jsonb not null default '{"v": 1}'::jsonb,
  updated_at timestamptz not null default now());
alter table public.revisit_settings drop constraint if exists revisit_settings_defaults_ok;
alter table public.revisit_settings add constraint revisit_settings_defaults_ok check (
  (jsonb_typeof(defaults) = 'object' and defaults ->> 'v' = '1' and octet_length(defaults::text) <= 4096) is true);
drop trigger if exists revisit_settings_touch on public.revisit_settings;
create trigger revisit_settings_touch before update on public.revisit_settings
  for each row execute function public.touch_updated_at();

alter table public.revisit_settings enable row level security;
revoke all on table public.revisit_settings from public, anon, authenticated;
grant select on table public.revisit_settings to authenticated;
grant insert (enabled, defaults), update (enabled, defaults) on table public.revisit_settings to authenticated;

drop policy if exists "내 병원 리비짓 설정 읽기" on public.revisit_settings;
create policy "내 병원 리비짓 설정 읽기" on public.revisit_settings for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 리비짓 설정 넣기" on public.revisit_settings;
create policy "내 병원 리비짓 설정 넣기" on public.revisit_settings for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 리비짓 설정 고치기" on public.revisit_settings;
create policy "내 병원 리비짓 설정 고치기" on public.revisit_settings for update to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
-- 보는 중 정책(admin_view.sql ⑤의 '보기 ×' 표와 같은 글자 · 이 표만). permissive 읽기는 더하지 않는다
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.revisit_settings;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.revisit_settings as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);
```
- 시험은 `supabase/uisarangUpload.rls.test.ts`와 같은 방법(PGlite, 지금 모든 migration → 이 파일 → 이 파일 한 번 더). `adminView.rls.test.ts`는 자기 파일까지의 사슬만 돌리므로 고치지 않는다

## 7. 결정과 트레이드오프
- **엑셀은 Worker가 만든다**: 예약·장기 미방문의 차트번호는 Worker에만 있고(AC-2802.7), `xlsx`를 화면 묶음에 넣지 않으며(누를 때 Worker가 불러옴), 청구 엑셀과 같은 길이다. 리비짓 파일도 같은 이유로 Worker가 만든다(고친 10칸 글만 보냄)
- **파일 줄 = 화면 표 줄**: 화면이 지금 고르기를 실어 보내고 Worker가 같은 거르기 함수로 다시 만든다. 화면이 줄을 따로 들고 있다가 보내지 않는다(화면 줄에는 예약·장기 미방문 차트번호가 없다)
- **리비짓 줄은 화면에서 고른다**: F/U·정기 주사 보기 모양은 이미 차트번호·근거 문구와 함께 도구에 있다. 고르기·채우기는 순수 함수(`lib/patients/revisit.ts`)라 시험이 쉽고 Worker 메시지가 늘지 않는다. 고친 값은 화면 메모리에만(사용자 결정)
- **표시는 새 메시지 `revisit-mark`**: 지금 `mark-many`는 `on: true`·`s|`·`l|`만 받는 약속(AC-2803.8)이라 바꾸지 않는다. [넣음 표시 지우기]에 끄기도 필요하다
- **'리비짓에 넣음'은 연락함과 따로**: 연락함(`f|`·`r|`)은 문자·전화 연락이고, 리비짓에 넣은 것과 다르다. 휴대폰 남은 건수에도 넣지 않는다
- **조건부 F/U는 리비짓 칸에서 뺀다**: '아프면 오세요'처럼 조건을 단 분에게 예약 카톡이 가면 안 된다. 필요하면 [줄 더하기]로 넣는다
- **설정은 새 표**(6절). SQL을 사용자가 붙여야 한다. 대신 지금 표의 저장 코드를 건드리지 않는다

## 8. 기본값 (시안에 글·동작이 없어 정한 것)
- [엑셀로 받기] 결과 줄: `엑셀로 받았어요 · N명` / `엑셀 파일을 만들지 못했어요. 다시 눌러 주세요. 오류 번호 {번호}`. 만드는 동안 단추 `aria-disabled`(글은 그대로)
- 네 도구 파일의 날짜는 화면 글(`12월 2일 (수)`)이 아니라 `YYYY-MM-DD`(엑셀에서 정렬되게). F/U '조건부'·'지난 예정' 칩, 장기 미방문 '…일 전' 글은 따로 칸(장기 미방문 `안 오신 날`)이거나 넣지 않는다. 연락함·보냄은 `○`
- 장기 미방문 시안 맨 아래 `.note` 글('[엑셀로 받기]는 그 도구 표 그대로…')은 시안 설명이라 앱에 넣지 않는다. 시안 장기 미방문 표 칸은 줄인 그림이라 파일 칸은 지금 앱 표(`LapsedRows`)를 따른다
- '리비짓 사용' 칸(설정 탭): 제목 `리비짓 캘린더`, 체크 상자 `리비짓 사용`, 설명 `켜면 환자 탭 F/U 명단 · 정기 주사 문자 명단에 [리비짓 캘린더용 엑셀]이 생겨요. 이 병원 모든 PC가 같이 써요.`, 저장 끝 `저장했어요`
- 넣을 날짜 [바꾸기]: `시작 날짜`·`끝 날짜` 날짜 칸이 그 자리에 나온다(F/U 직접 기간과 같은 칸)
- `처음 넣는 값`은 처음에 접혀 있다. 저장 끝 `저장했어요`. 저장 거절 까닭 줄: 진료상태 `진료상태를 적어 주세요(30자까지).` · 길이 `진료항목·담당자는 30자, 메모는 100자까지예요.` · 예약시간 `예약시간은 14:30처럼 적거나 비워 두세요.` · 주소 `리비짓 주소는 re-visit.kr 주소만 넣을 수 있어요.` · 개인정보 `전화번호·주민번호·메일 모양은 처음 넣는 값에 넣을 수 없어요.`
- 리비짓 주소 기본값은 빈칸 → [리비짓 열기]는 `aria-disabled`
- 칸 문제 줄(AC-9605.6), 표시 못 불러옴 줄(AC-9604.9), 표시 저장 실패 줄(AC-9606.7)의 글은 requirements 그대로
- [줄 더하기] 새 줄의 진료상태·예약시간·담당자·메모는 처음 넣는 값(사용자 "빈 줄"에서 리비짓이 받는 데 꼭 필요한 진료상태만 채움). 날짜 미정에서 넣은 줄의 진료항목은 'F/U 구분이 F/U' 값(날짜 미정 줄에는 주사·F/U 구분이 없다)
- 받은 뒤 표가 남는 경우(`아직 안 넣은 분만`을 끈 채 받음): 표는 그대로 두고 처음 채운 값으로 돌린다. 빈 상자 글은 표가 빌 때만 보인다
- 시안 [리비짓 열기]의 주소 예시(`re-visit.kr/yangjibarunos/hospital/calendar`)는 지어낸 기본값으로 넣지 않는다

## 9. 위험 / 미해결 질문
- 리비짓이 예약일자를 글자 칸(`2026-12-02`)으로 받는지, 진료상태 `예약 예정` 말고 어떤 값을 받는지는 사용자가 준 양식 설명으로만 안다(양식 파일 칸 서식은 못 봤다) → 배포 뒤 우리 의원에서 한 번 올려 보고, 날짜 칸이 날짜 서식이어야 하면 `buildRevisitExcel`만 고친다
- 리비짓 업로드가 빈 칸(칸 없음)과 빈 글 칸을 다르게 다루는지 모른다 → 같은 첫 확인 때 본다
- 정기 주사 보기 모양은 저장(contact.dat)을 불러와야만 있다. F/U 보기 모양만 있고 표시를 못 불러오면 '아직 안 넣은 분만'을 못 쓴다(AC-9604.9)
- 같은 사람이 두 PC에서 같은 날 받으면: 표시는 PC마다(contact.dat가 PC마다)라 다른 PC에서는 또 나온다. 리비짓 쪽 중복은 리비짓 화면에서 본다(범위 밖, revisit-sync가 다룰 수 있다)
- 설정 탭 칸은 승인된 시안에 없다 → tasks.md '먼저 할 일'

## 10. 배포 순서
1. 사용자가 SQL Editor에 `20261201100000_revisit_settings.sql`을 붙인다(`ssk-supabase-sql`로 확인)
2. 이 갈래를 운영 갈래(`feat-dashboard-saved`)에 합쳐 사이트에 올린다(도우미·확장 새 판 없음)
3. 우리 의원 원장 계정으로 설정 → 리비짓 캘린더 → `리비짓 사용`을 켠다. 리비짓 양식 파일을 한 번 올려 보고(9절 위험) 처음 넣는 값·리비짓 주소를 저장한다
