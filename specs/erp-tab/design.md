# 설계: ERP 마감 탭 (erp-tab)

> 조사 노트(저장소 밖, 파일 · 줄 번호): `~/.claude/state/handoff/erp-tab-research.md`. 옮겨 올 코드는 갈래에서 `git show <갈래>:<경로>`로 읽는다 — 비트 · 확장 `feat-erp-pick`, 의사랑 `feat-erp-uisarang`. 그 갈래를 합치지 않는다(파일만 옮겨 쓴다).
> 시안: `docs/mockups/erp-tab/index.html`(`?s=` 상태) · `notes.md`.

## 1. 한눈에

```
비트:   [목록 만들기] → useBridge.call('closing.day') 날마다 → ClosingDay(숫자) ─┐
의사랑: 엑셀 놓기 → erpUis Worker(환자 자료 구역) → ErpUisRead(숫자) ───────────┤
설정:   Supabase erp_settings(병원 한 줄) ──────────────────────────────────────┤
                                        lib/erp 순수 함수 → ErpList(표 모양) ←─┘
ErpList → 표 · 복사 · 엑셀
        → jobOf → FillJob → useBridge.call('erp.open') → 도우미(--serve)
              → 도우미 하나 더(--erp, 창 맡음) ⇄ 관(pipe) ⇄ 따로 연 크롬/엣지 창의 ERP 화면
                                                → erp-fill.js → 살펴보기 → 확인 → 채우고 저장
```

| 새 자리 | 하는 일 |
|---|---|
| `helper/src/Precheck.Core/Closing/` | ERP 도우미의 Closing 네 파일을 옮김 |
| `helper/src/Precheck.Core/Erp/` · `helper/src/Precheck.Windows/Erp/` | ERP 창 열기 · 쪽지 넘기기(6절) |
| `erp-fill/` · `scripts/build-erp-fill.mjs` | ERP 화면에서 도는 채우기 프로그램(TS) → 도우미에 싣는 한 파일 |
| `src/types/closing.ts` | 도우미 답 · 인자 모양 |
| `src/types/erp.ts` | 설정 · 목록 · 의사랑 읽은 것 모양 |
| `src/lib/erp/` | 설정 검사 · 칸 계획 · 목록 · 엑셀 · 쪽지(`fillJob.ts`). 환자 자료 없음 |
| `src/lib/parsers/uisarang/erp/` · `src/workers/erpUis*` | 의사랑 엑셀 ERP 읽기(환자 자료 구역) |
| `src/lib/storage/erpSettings.ts` · `supabase/migrations/20261212110000_erp_settings.sql` | 설정 저장 |
| `src/components/erp/` · `src/app/(app)/erp/page.tsx` | 화면 |

새 패키지 없음(묶기는 이미 있는 `esbuild`). 새 서버 경로 없음. CSP 바뀜 없음(도우미 창구 주소는 이미 열려 있다). 새 크롬 확장 없음, 청구 확장 그대로.

## 2. 도우미 명령과 통로

### 2-1. 답 모양 (`src/types/closing.ts`, C# 모델 칸 이름과 같다)
`feat-erp-pick:extension-erp/src/types.ts`의 `GROUP_KEYS`(19개) · `GroupKey` · `EtcKey` · `GROUP_NAMES` · `RSV_ROWS` · `RSV_NAMES` · `CODE_PATTERN` · `MAX_CODE_LENGTH` · `PREFIX_PATTERN` · `AmountKey` · `AmountRule` · `OverlapChoice` · `ExcludeRule` · `EXCLUDE_KEYS` · `ClosingDayArgs` · `Three` · `ClosingCodes` · `FoundCodes` · `AgeBand` · `MoneyKey` · `ClosingDay`를 글자 그대로 옮긴다. `overlap.shared`는 꼭 있는 칸으로 바꾼다(도우미가 새것 하나뿐이라 옛 도우미 갈래가 없다). `HOST_NAME` · `SETTINGS_KEY`는 옮기지 않는다.

### 2-2. 명령 표 (`src/lib/bridge/commands.json`)
`feat-erp-pick:helper-erp/commands.json`의 `closing.codes` · `closing.day` · `closing.findCodes` 세 덩어리를 그대로 더한다(모두 `patient: false`). 답은 `result` 하나.
`erp.open`: `patient: false`, 인자 `job`(`{ "type": "json", "of": "object" }`) 하나. 답 `{ v: 1, opened: true, browser: 'chrome' | 'edge' }`. 오류 `E-ERP-JOB` · `E-ERP-NO-BROWSER` · `E-ERP-BUSY` · `E-ERP-OPEN`. 확인 창(`confirm`)은 두지 않는다 — 넣기 시작은 ERP 화면에서 사람이 누른다.

### 2-3. 도우미
- `Precheck.Core/Closing/{ClosingSql,ClosingDay,ClosingCodes,ClosingCommands}.cs`: 이름 공간 `Precheck.Core.Closing`. 바꾸는 것은 셋뿐이다 — `ErpReadGuard.Query` → `ReadOnlyGuard.Query`, `ErpHospital.Open` → `HospitalGate.Open`, ERP 서비스 묶음 → `BitServices`. 셈 · SQL 글자는 한 글자도 바꾸지 않는다
- `Bit/Sql.cs` `IsAllowed` · `ParametersOf` 사슬에 `Closing.ClosingSql` 한 갈래(Revisit · Sheet와 같은 꼴)
- `Precheck.Helper/Program.cs` `NewDispatcher`에 `ClosingCommands.Register(dispatcher, HelperServices.Create())`
- 오류 번호 `E-CLOSING-FUTURE-DATE`. 그 밖은 지금 비트 오류 번호
- 시험: `helper-erp/tests/Erp.Core.Tests/Closing/*.test.cs`를 `helper/tests/Precheck.Core.Tests/Closing/`로 옮기고 감싸개 `helper/tests/closing.dotnet.test.ts`를 둔다. 명령 수를 세는 지금 시험(CommandTable · Dispatcher · protocol)을 새 수로 맞춘다
- 판(`Directory.Build.props`)은 올리지 않는다. 하루 약 2초 걸리는 것도 그대로 둔다(이번에는 빠르게 하지 않음)

### 2-4. 웹 통로
- `src/types/bridge.ts`: `SmallCommand` · 인자 · 답 표에 넷. `src/lib/bridge/protocol.ts` `checkResult`가 `src/lib/bridge/closingResult.ts`의 `isClosingDay` · `isClosingCodes` · `isFoundCodes`를 부른다(`main.ts readDay`의 검사를 옮기되 `overlap.shared`는 꼭). 날짜가 부른 날과 같은지는 부르는 쪽(`useBitList`)이 본다 → 다르면 `E-BRIDGE-BAD-REPLY`
- `versions.ts`: `ERP_HELPER = '0.22.0'`(다른 상수와 같은 꼴의 설명 줄)
- **늘 바로 잇기**: `lib/helperLink/connect.ts`의 `HelperOptions`와 `useBridge`에 `route?: 'auto' | 'direct'`(처음 값 auto = 지금 그대로). `direct`면 `chrome.runtime`이 있어도 쓰지 않고 허용 상태를 물어 창구로 연다(허용을 물을 길이 없는 브라우저는 auto와 같다). 청구 확장의 명령 표에는 새 명령이 없어 확장 길로는 못 보내기 때문이다 — 이렇게 하면 확장을 올리지 않아도 된다. `lib/bridge`(환자 자료 구역)의 길 고르는 코드는 고치지 않는다(runtime을 넘기지 않을 뿐)

## 3. 설정 (`src/types/erp.ts`, `src/lib/erp/settings.ts`)

```ts
export type BitErpSettings = {
  v: 1
  picks: Partial<Record<GroupKey, string[]>>            // 묶음마다 20개까지
  etcNames: Record<EtcKey, string>                       // 1~20자, 안 쓰면 ''
  reservations: Partial<Record<RsvRow, string[]>>        // 예약 메모 번호
  amounts: Record<AmountKey, AmountRule>                 // 씨암 · SONO 매출 규칙(앞글자 5 · 코드 20)
  excludes: Partial<Record<GroupKey, ExcludeRule[]>>     // 읽지 않을 처방(묶음마다 20)
  overlap: OverlapChoice                                 // 처음 값 'both'
}
export type UisErpSettings = {
  v: 1
  counts: Partial<Record<UisCountKey, string[]>>         // 13묶음
  sales: Partial<Record<UisSalesKey, string[]>>          // 10묶음
  etcNames: Record<EtcKey, string>
}
```
- `emptyBitSettings()` · `emptyUisSettings()` · `readBitSettings(raw: unknown): BitErpSettings` · `readUisSettings(raw: unknown)` · `toGroups(s): ClosingDayArgs['groups']` · `bitProblems(s): SettingProblem[]` · `uisProblems(s): SettingProblem[]`(`{ row: GroupKey | RsvRow; text: string }`) · `overlapAsks(overlap, settings): boolean`
- 옮길 본: `extension-erp/src/settings.ts`(`normalize` · `toGroups` · `overlapAsks` · [저장] 검사), 의사랑 `uisSettings.ts`. 처음 값(CARM1 등)은 옮기지 않는다 — 빈 값이다
- 칸이 null이면 '저장한 적 없음'(처음 한 번 띠). 저장 함수가 그 사실을 함께 준다

### 표 `erp_settings` (`supabase/migrations/20261212110000_erp_settings.sql`)
`revisit_settings` migration을 본으로 쓴다(머리 주석 · 두 번 실행 · 권한 거두기 · 정책 글자 같음).
- 칸: `hospital_id uuid` PK(기본 `my_hospital_id()`, `hospitals` 삭제 때 같이 삭제) · `bit jsonb null` · `uis jsonb null` · `updated_at`
- 제약(칸마다): `bit is null or (jsonb_typeof(bit)='object' and bit->>'v'='1' and octet_length(bit::text) <= 65536) is true`
- 권한: authenticated에 select, `(bit, uis)`만 insert · update. delete 없음. 정책 넷(내 병원 읽기 · 넣기 · 고치기, restrictive '보는 중에는 그 의원만 · 쓰기 없음')
- 데스크는 `my_hospital_id()`가 null이라 0줄
- `src/lib/storage/erpSettings.ts`: `loadErpSettings(client): Promise<{ bit: unknown | null; uis: unknown | null }>` · `saveBitErpSettings(client, s)` · `saveUisErpSettings(client, s)`(칸 하나만 upsert). 오류는 번호만(`E-ERP-SETTINGS-READ` · `E-ERP-SETTINGS-SAVE`, 원래 글은 cause)

## 4. 의사랑 읽기 (환자 자료 구역)

- 새 폴더 `src/lib/parsers/uisarang/erp/`. 지금 파일 가운데 `readGrid` · `findHeader`(kind.ts) · `readLabels` · `parseSpanText` · `filtersOk`(labels.ts) · `cells.ts` 도구를 **불러만** 쓰고 고치지 않는다(AC-11406.7). `spanOf`도 그대로 쓴다
- `read.ts`: `readErpFile(bytes: Uint8Array, today: string): ErpUisFile`. 차례: 종류(`findHeader`, 여섯 다 받음) → 조회일(하루여야 함) → 조건 → 줄. 예약 아래쪽 표만 날짜를 예약일 칸에서 먼저 찾는다(`rsvDate.ts` = C# `UisPatients.RsvDate` 규칙: 엑셀 날짜 숫자 20000 ~ 80000, 글 어디든 ① 연-월-일 ② 여덟 자리 ③ 두 자리 연도 ④ 월-일(해는 조회일 해, 없으면 오늘 해)). 어느 줄에서도 못 찾으면 조회일, 조회일도 없으면 E-UIS-DATE
- 칸(빈칸 뺀 머리 이름): 의사랑판 design 5-3 표 그대로. 다른 점 하나 — 칸이 없거나 둘이어도 파일을 거절하지 않고 그 값만 null, 못 찾은 칸 이름은 `columns`
- 합계 줄: income 보험구분 '합계'(총진료비가 비면 바로 아래 줄), rx 코드 또는 처방명칭 '합계', visits 내원일 '합계' 없으면 그날 줄, rsv 예약일 '합계' 없으면 그날 줄. income 합계 줄이 없거나 둘이면 E-UIS-TOTAL
- 나이 띠 열 개(0 · 10 · … · 90): 만 나이 = (그날 − 생년월일)/10000 정수, 100살 이상은 90대. 주민번호는 이 함수 안에서만 쓰고 버린다. 차트번호는 서로 다른 수 세기에만 쓴다

```ts
export type ErpUisRead =
  | { kind: 'income'; date: string; total: N; covered: N; insurer: N; received: N; noncovered: N; first: N; again: N; heads: N; cash: N; card: N; columns: string[] }
  | { kind: 'rx'; date: string; rows: { code: string; name: string | null; qty: number; amount: number }[]; sum: N; columns: string[] }
  | { kind: 'visits'; date: string; people: N; fresh: N; columns: string[] }
  | { kind: 'visitPatients'; date: string; rows: number; fresh: number; bands: { fresh: number; rest: number }[]; noAge: number; columns: string[] }
  | { kind: 'rsv'; date: string; total: N; visited: N; columns: string[] }
  | { kind: 'rsvPatients'; date: string; rows: number; visited: number; people: number; columns: string[] }
type N = number | null
export type ErpUisFile =
  | { status: 'read'; read: ErpUisRead }
  | { status: 'same'; kind: UisKind; date: string }
  | { status: 'refused'; code: UisRefuseCode; kind: UisKind | null; span: { from: string; to: string } | null }
```
- `settle.ts`: `settleErpFiles(files): ErpUisFile[]` — 한 번에 넣은 것 가운데 같은 (종류, 날) : 숫자가 같으면 첫 것만 · 나머지 `same`, 다르면 모두 `E-UIS-TWICE`
- Worker: `src/workers/readErpUis.ts`(묶음 읽기, 시험은 이 함수를 바로) · `erpUis.worker.ts`(껍데기) · `runErpUis.ts`(화면 입구, `runUisarang.ts` 꼴 — 100개 · 50MB · 30초 + 파일마다 3초, 파일 이름은 넘기지 않음). 오류는 `UisRunError`를 다시 쓴다

## 5. 칸 계획 · 목록 · 쪽지 (`src/lib/erp/`, 순수)

```ts
// fillJob.ts (import 없음 — ERP 화면 프로그램과 같이 쓴다)
export type Where = { j: 1; box: string; row: string } | { j: 2; card: string; row: string; col: string } | { j: 2; field: string }

// types/erp.ts
export type ErpWhy = 'unpicked' | 'unknown' | 'missing' | 'none' | 'direct'
export type HelperGate = 'ready' | 'old' | 'error' | 'wait' | 'ask' | 'blocked' | 'busy' | 'missing'   // 7절 관문 표. 목록 · 채우기 화면이 같이 받는다
export type PlannedCell = { where: Where; value: string | null; why?: ErpWhy }
export type ErpCell = { value: string } | { why: ErpWhy }
export type ErpRow = { kind: 'row'; key: string; where: Where | null; section: string; name: string; col: string | null; cells: ErpCell[]; rowWhy: ErpWhy | null }
export type ErpLine = { kind: 'journal'; text: string } | { kind: 'section'; text: string; sub?: string } | ErpRow
export type ErpDay = { date: string; zero: boolean; warn: boolean; files: number | null }  // files = 의사랑 엑셀 수(6 가운데), 비트 null
export type ErpList = { source: 'bit' | 'uisarang'; days: ErpDay[]; lines: ErpLine[]; rowCount: number; directCount: number; whys: ErpWhy[]; warnings: { date: string; text: string }[]; notes: string[] }
```
| 파일 | 함수 | 본 |
|---|---|---|
| `bitCells.ts` | `bitCells(day, s): PlannedCell[]` · `ETC_CLASH_ROWS` | `cells.ts planCells`(held 없음, noName 없음 — 이름이 비면 '기타N' 줄의 unpicked) |
| `bitWarnings.ts` | `bitWarnings(day): string[]` | `panel.ts WARN` · `warningLines` |
| `bitList.ts` | `buildBitList(days: ClosingDay[], s): ErpList` | `extension-erp-list/src/rows.ts` |
| `uisDay.ts` | `uisDays(reads: ErpUisRead[]): UisDay[]`(날마다 여섯 칸 묶음, 날짜 차례) · `mergeReads(old, next)`(같은 종류 · 날은 새것) · `uisCodes(reads)`(코드마다 양 · 액 합) | C# `UisDay` |
| `uisCells.ts` | `uisCells(day, s): PlannedCell[]` · `uisWarnings(day, s): string[]` | 의사랑판 `uisCells.ts` · `checkLines` · `unreadLines` |
| `uisList.ts` | `buildUisList(days, s): ErpList`(직접 입력 18줄 끼움) | 의사랑판 `uisSheet.ts UIS_SHEET_FIELDS` |
| `excel.ts` | `erpListWorkbook(list): { name: string; bytes: Uint8Array }` | SheetJS. 시트 `ERP 마감일지 입력 목록`, 첫 줄 글 `{M/D} ({요일})`(0건이면 ` 진료 0건`), 까닭 열은 꼬리표 글. 의사랑도 같은 이름 · 모양 |
| `text.ts` | 까닭 글 다섯(시안 `WHY`) · 날짜 글 · 짧은 묶음 이름 | 시안 |
| `job.ts` | `fillableDays(list): string[]` · `jobOf(list, hospital, nowMs, id): FillJob` | — |

- 비트 '재진' 등 뜻이 의사랑과 다른 칸은 의사랑 목록 `notes`에 시안 글로 알린다(총투여량은 환자 수가 아님 · 예약환자통계 합계)
- 진료 0건: 비트는 `patients.total === 0`, 의사랑은 내원 합계가 0인 날

### 5-1. `FillJob`
```ts
export type FillJob = {
  v: 1
  id: string                 // crypto.randomUUID()
  hospital: string           // 1~60자
  source: 'bit' | 'uisarang'
  madeAt: number             // ms
  cells: Where[]             // 1~300, 서로 다름
  days: { date: string; zero: boolean; values: (string | null)[] }[]  // 1~366, 날짜 차례, values 길이 = cells 길이
}
export function readFillJob(raw: unknown): FillJob | null   // 모르는 열쇠 하나라도 있으면 null
export const ERP_URL = 'https://erp.minesolution.com/h/closing'
```
값은 `^-?\d{1,15}$`, 글자 칸 이름은 1~40자. ERP 화면 프로그램은 이 함수로, 도우미는 `FillJobCheck`(C#)로 다시 본다. 두 쪽 시험이 같은 보기 파일 `src/lib/erp/fillJob.cases.test.json`을 읽는다.

## 6. ERP 창과 채우기

### 6-1. 왜 도우미가 창을 따로 여나
- 사용자: "도우미하나로 다되게해". 남의 사이트 칸을 채우려면 그 화면 안에서 도는 프로그램이 있어야 하는데, 크롬은 늘 쓰는 창에 바깥 프로그램이 들어오는 것을 막고(확장만 됨), 확장은 PC마다 손으로 깔아야 한다
- 크롬 · 엣지는 **따로 둔 자리(`--user-data-dir`)로 켠 창**에 한해, 켠 프로그램과 관(`--remote-debugging-pipe`)으로 말하게 해 준다. 2026-12-12 이 PC에서 확인: 크롬 158 · 엣지 158, 32비트 .NET Framework에서 켜기 · 화면과 떨어진 자리(`worldName`)에 프로그램 넣기 · 그 자리만 보는 신호(`Runtime.addBinding`의 `executionContextName`) · 다시 열기 · 깨끗이 닫기
- ERP 로그인은 ERP 자체 아이디 · 비밀번호(구글 로그인 아님)이고 '자동 로그인'이면 30일 간다 — 창 자리를 남겨 두므로 처음 한 번만 로그인하면 된다
- 관이 끊기면 창이 닫힌다. 그래서 창은 창구 도우미(`--serve`)가 아니라 **따로 켠 도우미(`--erp`)** 가 맡는다(웹 연결이 끊기거나 창구가 다시 켜져도 그대로)

### 6-2. C#
| 파일 | 하는 일 |
|---|---|
| `Precheck.Core/Erp/FillJobCheck.cs` | 쪽지 다시 보기(5-1 규칙, 2MB까지) → 다시 쓴 JSON 글자 또는 null |
| `Precheck.Core/Erp/FillScript.cs` | 넣을 글 = 쪽지(JSON을 글자 값으로 실어 `JSON.parse`) + 실은 `erp-fill.js`(묻힌 자원). 첫 줄에서 `location.origin`이 ERP가 아니면 끝 |
| `Precheck.Core/Erp/CdpClient.cs` | 관 두 줄기(0 글자로 끊는 JSON)에서 부르기 · 답 · 알림. 부를 수 있는 이름은 정해 둔 목록뿐(`Browser.getVersion` · `Target.getTargets` · `Target.attachToTarget` · `Target.createTarget` · `Page.enable` · `Page.addScriptToEvaluateOnNewDocument` · `Page.removeScriptToEvaluateOnNewDocument` · `Page.navigate` · `Page.bringToFront` · `Runtime.enable` · `Runtime.addBinding`). 쿠키 · 저장소 · 화면 글 읽기 · 네트워크 보기는 목록에 없다 |
| `Precheck.Core/Erp/ErpWindow.cs` | 창 하나의 차례: 첫 탭 붙기 → 신호 통로 → 프로그램 넣기 → `ERP_URL` 열기 → 앞으로. 새 쪽지면 앞 프로그램을 빼고 새로 넣고 다시 연다(첫 탭이 닫혔으면 새 탭). 신호 `running`이면 바쁨, `idle`이면 풀림, `drop`이면 프로그램을 뺀다. **화면이 새로 열리거나 떠나면(`Runtime.executionContextsCleared`) · 탭이 닫히거나 떨어지면(`Target.detachedFromTarget`) 신호가 없어도 바쁨을 푼다**. 마지막으로 바쁨이 풀린 때(없으면 넣은 때)부터 30분이 지나면 프로그램을 뺀다. 바쁜 동안에는 빼지 않는다(시계는 바꿔 끼울 수 있게) |
| `Precheck.Core/Erp/ErpCommands.cs` | `erp.open` 처리기: 검사 → `IErpOpener.Open(job)` |
| `Precheck.Windows/Erp/BrowserFinder.cs` | 크롬 → 엣지 차례로 exe 찾기(레지스트리 `App Paths`(HKCU · HKLM) → Program Files 두 곳 → LocalAppData). 절대 경로이고 파일이 있고 이름이 `chrome.exe` · `msedge.exe`인 것만 |
| `Precheck.Windows/Erp/BrowserProcess.cs` | 물려주는 이름 없는 관 둘을 만들어 `CleanProcess`로 켜기(그 관 손잡이 둘만 넘김). 인자: `--user-data-dir=<data\erp-browser\chrome 또는 edge>` `--remote-debugging-pipe` `--remote-debugging-io-pipes=<읽기>,<쓰기>` `--no-first-run` `--no-default-browser-check` `--hide-crash-restore-bubble` `--disable-background-timer-throttling` `--disable-backgrounding-occluded-windows` `--disable-renderer-backgrounding` `about:blank`(뒤 셋은 가려지거나 내려간 창의 시계를 늦추지 않게 — 2026-12-12 크롬에서 잼: 작게 내린 창에서 0.1초 기다림이 12초에 12번 → 110번). 10초 안에 `Browser.getVersion` 답이 없으면 그 브라우저는 실패 |
| `Precheck.Windows/Erp/ErpWindowHost.cs` | `--erp` 모드: 이 윈도우 사용자 · 이 로그인에 하나(뮤텍스), 이름 있는 관(이름에 사용자 SID와 로그인 세션 번호, 권한은 이 사용자만 — 한 PC에 윈도 사용자가 둘이어도 안 부딪힘)으로 `{ job }`을 받아 `{ code }`로 답한다. 창이 닫히면 끝. 쪽지를 60초 안에 못 받으면 끝 |
| `Precheck.Windows/Erp/CleanProcess.cs` | 윈도 `CreateProcess`를 바로 불러 켜기. ① `--erp` 켜기: **손잡이를 하나도 물려주지 않음**(`bInheritHandles = false`) + `CREATE_NO_WINDOW` ② 크롬 켜기: **관 손잡이 둘만** 물려줌(`PROC_THREAD_ATTRIBUTE_HANDLE_LIST`). `Process.Start`(`HiddenStart.Info`)는 창구 듣기 소켓까지 물려줘, ERP 창이 떠 있는 동안 창구가 47613을 다시 잡지 못한다(2026-12-12 검토에서 잼) |
| `Precheck.Windows/Erp/ErpWindowLauncher.cs` | `IErpOpener`: 이름 있는 관에 붙어 보고, 없으면 자기 exe를 `--erp`로 창 없이 켠 뒤 10초까지 붙어 쪽지를 넘기고 70초까지 답을 기다린다(느린 PC에서 크롬 첫 답이 12~15초 걸린 적이 있어, 브라우저마다 첫 답을 25초까지 기다림). 못 하면 `E-ERP-OPEN` |
- `Program.cs`: `--erp`면 `ErpWindowHost.Run`, `NewDispatcher`에 `ErpCommands.Register`. `UpdateLoop`의 '붙은 웹 연결' 물음에 '또는 ERP 창이 열려 있음'(뮤텍스가 있나)을 더한다 → 창을 닫은 뒤 바꾼다. `SingleInstance`(창구 잠금)와 뮤텍스 이름이 다르다
- 명령 줄에는 쪽지 · 숫자 · 병원 이름을 싣지 않는다(다른 프로그램이 볼 수 있음). 기록은 오류 번호만
- 지우기: 창 자리는 `data\` 안이라 지금 지우기(uninstall)가 '예'일 때 함께 지운다. 묻는 글에 ERP 로그인을 더한다: `고치던 메모·완료 표시·ERP 창 로그인이 지워집니다. 지울까요?`
- 시험: Core는 가짜 관(메모리 두 줄기)으로 부르기 차례 · 신호 · 새 쪽지 · 끊김을 본다. Windows는 찾기 차례 · 인자 글 · 권한 · 하나만 · 못 켬을 보고, 듣는 소켓을 연 채 `CleanProcess`로 자식을 켜 두고 소켓을 닫은 뒤 같은 번호를 바로 다시 열 수 있는지 본다. 진짜 크롬으로 한 번 열어 보는 시험은 크롬이 있는 PC에서만 손으로 돌리는 스크립트로 두고(가짜 ERP 화면), 자동 시험에는 넣지 않는다

### 6-3. ERP 화면 프로그램 (`erp-fill/`)
- `erp-fill/src/main.ts` → `startPage(window, job, signal)`: 쪽지(`readFillJob`)가 맞을 때만 안내를 만든다(30분 버리기는 도우미가 함). 맨 위 창(frame 아님)에서만 돈다. 화면 안 이동을 0.5초마다 본다: 마감일지 화면이면 살펴보기, 로그인 화면 · 다른 화면이면 안내(AC-11417.8). 로그인 칸은 찾지도 읽지도 않고 주소(`/login`)로만 안다
- 신호: 채우기 · 저장이 도는 동안 `running`, 멈추거나 끝나거나 **화면 안 이동으로 그만두면** `idle`, 닫으면 `drop`. 화면 안 이동으로 그만둔 뒤 마감일지로 돌아오면 살펴보기부터 다시 한다
- 옮길 것: `feat-erp-pick:extension-erp/src/{fill,erpday,range,rangeTypes,rangeView,josa}.ts`와 그 시험 · `__tests__/erpPage.ts`(가짜 ERP 화면). 안내 틀 스타일은 `panel.ts`의 기간 채우기 모양만
  - `range.ts`: `askDay` · 씨암 · SONO 고르기(`overlap*`) · 진료 0건 묻기를 뺀다. 날 목록은 쪽지의 진료 0건 아닌 날, 0건 날은 처음부터 `zero`. `fill(date)` · `missingCells(date)`는 쪽지 값으로 만든다. 멈출 일에서 `helper` · `overlapUnpicked`를 뺀다
  - `fill.ts`: `fillAll(doc, plan, 'all')` · `locate`만. 되돌리기 · 빈 칸만 넣기는 옮기지 않는다
  - `rangeView.ts`: 기간 고르기 화면을 뺀다. 글 바꿈 — 머리 `기간 채우기` → `웹앱 숫자 채우기`, `비트 값` → `웹앱 숫자`, `확장` → `도우미`, 확인에 병원 이름 줄(`{병원} 숫자예요. 이 ERP 화면이 같은 병원인지 확인해 주세요.`), `이 크롬 창` → `이 창`, 다시 하라는 글은 `웹앱에서 그날만 골라 다시 채워 주세요.`. 멈춤 글과 되살린 입력 글은 6-4절 표. 나머지(살펴보는 중 · 확인 · 저장 중 · 멈춤 · 끝)는 지금 `RANGE_TEXT` 그대로. `[비트 값 채우기]` · `[기간 채우기]` · `확장`이라는 글자가 어디에도 남지 않는다(시험)
- 안내 host id `erp-fill-host`(닫힌 그림자 뿌리). 쪽지 글자는 `textContent`로만 쓴다
- 값 넣기 · 저장 확인 방법은 지금 확장 그대로(금액 칸은 비우기 → 숫자 → blur, 저장은 성공 쪽지를 30초까지 기다림)
- 묶기: `npm run erp-fill:build` = `node scripts/build-erp-fill.mjs [--out <파일>]`(esbuild, iife 한 파일, `\uXXXX` 아닌 UTF-8, LF, 줄이지 않음) → `helper/src/Precheck.Core/Erp/erp-fill.js`를 **저장소에 둔다**(도우미 빌드에는 npm이 없다). 시험이 다시 묶어 글자가 같은지 본다(`scripts/googleCode.test.ts` 꼴). 이 파일은 lint에서 뺀다

### 6-4. 멈춤과 건너뜀 글
| 멈춤 | 무엇 | 어떻게 | [이어서 하기] |
|---|---|---|---|
| `dialog` ERP 안내 창 | 지금 글 | `그 안내 창을 보고 닫은 뒤 [이어서 하기]를 눌러 주세요.` | 있음 |
| `noSaveBar` 업무일지 2 저장 줄 없음 | 지금 글 | 지금 글 | 있음 |
| `dateChanged` 마감 일자 바뀜 | 지금 글 | 지금 글 | 있음 |
| `readOnly` 읽기 전용 | 지금 글 | `저장할 수 있는 계정으로 로그인해 주세요.` | 없음 |
| `todayOnly` 오늘만 여는 계정 | `이 계정은 오늘 마감일지만 열 수 있어 채울 수 없어요.` | `날짜를 고를 수 있는 계정으로 로그인해 주세요. 아무 칸도 바꾸지 않았어요.` | 없음 |
| `cellsMissing` 못 찾은 칸 | 지금 글 | `ERP 화면이 바뀌었을 수 있어요. 그날은 아무 칸도 바꾸지 않았어요. 못 찾은 칸: {이름 5개까지}{ 외 n개}` | 없음 |
| `noSaveButton` 저장 단추 없음 | 지금 글 | 지금 글 | 없음 |
| `unexpected` 뜻밖의 문제 | `채우다가 뜻밖의 문제가 생겨 멈췄어요.` | `이 창을 새로 고치면(F5) 처음부터 다시 살펴봐요. 저장한 날은 '이미 적어 둔 날'로 보여요.` | 없음 |

- **되살린 입력이 남은 날**(`draft`): ERP는 저장하지 못한 입력을 그 창에 7일 보관했다가 그날을 열면 되살린다(조사 2절). 사람이 적다 만 것일 수 있어 덮지 않고 건너뛴다. 끝 · 멈춤 안내의 글: `건너뛴 날 {n}일 — 저장하지 않은 입력이 남은 날 ({날짜})` + `이 창에서 그날을 열어 [되살린 입력 버리기]를 누른 뒤, 웹앱에서 그날만 골라 다시 채워 주세요.` 저장에 실패한 날을 다시 채울 때도 이 길이므로, 저장 못 한 날 줄 끝에도 `다시 채울 때 그날에 되살린 입력이 보이면 먼저 [되살린 입력 버리기]를 눌러 주세요.`를 붙인다
- **넣지 못한 칸**(`kept`): 그날 ERP가 넣을 수 없게 둔 칸 — 치료사별 값이 있어 입력칸 없이 바뀐 줄(`치료사별 입력`) · 잠긴 칸 · 채우는 순간 화면에서 사라진 칸. 나머지 칸은 넣고 저장한다(그 줄은 ERP가 치료사별 값으로 셈). 끝 · 멈춤 안내의 결과 줄 맨 끝에, 저장한 날의 것만 칸 이름 · 까닭마다 한 줄: `넣지 못한 칸 — {칸 이름}: 치료사별로 적는 줄이라 그대로 뒀어요 ({날짜})` · `넣지 못한 칸 — {칸 이름}: 잠긴 칸이라 그대로 뒀어요 ({날짜})` · `넣지 못한 칸 — {칸 이름}: 화면에서 찾지 못했어요 ({날짜})`. 5줄까지 쓰고 넘으면 `넣지 못한 칸이 {n}가지 더 있어요.` 끝에 `이 칸은 ERP에서 직접 확인해 주세요.`
- **업무일지 1만 저장된 채 멈춤**: 업무일지 1을 저장한 뒤 마감 일자가 바뀌었으면 어떻게 글이 `그날은 업무일지 1만 저장했어요. 도는 동안에는 마감 일자를 바꾸지 말고 [이어서 하기]를 눌러 주세요.`다
- **저장 단추를 누르지 못한 날**(단추가 없거나 막힘): `ERP 업무일지 1 저장 단추를 누르지 못했어요.` · `ERP 업무일지 2 저장 단추를 누르지 못했어요(업무일지 1은 저장됨).`

## 7. 화면 (`src/components/erp/`)

| 파일 | 하는 일 |
|---|---|
| `ErpScreen.tsx` | 머리 · 안 메뉴 · 프로그램 갈래(`useClinicProfile().profile.emr`) · 설정 읽기(`useErpSettings`) · 목록 기억(안 메뉴를 오가도 남음) |
| `useErpSettings.ts` | 읽기 · 저장 · 처음 한 번 여부 |
| `bit/BitListPanel.tsx` · `bit/useBitList.ts` · `bit/period.ts` | 기간 줄 · 세는 중 · 도우미 안내 · 오류. 훅 `useBitList({ call, ready, settings })`(통로는 열지 않고 받아 씀, 답 날짜가 부른 날과 다르면 `E-BRIDGE-BAD-REPLY`) → `{ phase, answers, stoppedAt, code, start(from,to), resume(), cancel() }` |
| `uis/UisListPanel.tsx` · `uis/useUisFiles.ts` | 놓는 칸 · 읽은 것 · 받지 않은 줄 |
| `list/ListView.tsx` · `list/ErpTable.tsx` · `list/useCopyCell.ts` · `list/saveExcel.ts` | 요약 · 확인할 것 · 표 · 빈 칸 까닭 · 복사 · 엑셀. `ListView({ list, madeAt, stale, onFill, excel })` |
| `settings/SettingsPanel.tsx` · `settings/CodeLine.tsx` · `settings/Rules.tsx`(매출 줄 · 읽지 않을 처방) · `settings/sections.ts` | 코드 설정. `SettingsPanel({ emr, saved, firstTime, catalog, onSave, onDirty })` |
| `settings/useBitCatalog.ts` | `closing.codes` · `closing.findCodes` |
| `fill/FillDialog.tsx` · `fill/useErpFill.ts` | [ERP에 채우기] 창(확인 · 연 뒤 · 도우미 없음) |

- 도우미 연결은 `useBridge({ route: 'direct', allowPrompt })` 한 번만 열고 목록 · 설정 · 채우기에 넘긴다(연결 하나 규칙). 비트 의원은 탭을 열 때(`allowPrompt`는 크롬에 청구 확장이 있을 때만 참 = 이 PC가 비트 PC), 의사랑 의원은 [ERP에 채우기]를 누를 때(`allowPrompt` 참) 연다 — 그래서 훅을 쓰는 작은 부품 `HelperGate`를 두고 필요할 때만 그린다
- 도우미 관문(`gate.ts`, 순수 함수 `helperGate({ state, hello, helloError })`). **`ready`는 상태가 `ready`이고 판이 맞을 때뿐이고, 적지 않은 값은 모두 막는다**

| 통로 | 관문 | 화면 |
|---|---|---|
| `ready` + `hello.helperVersion` ≥ `ERP_HELPER` | `ready` | 쓸 수 있음 |
| `ready` + 낮은 판 · `update-helper` | `old` | 시안 `bit-no-helper&v=old` |
| `helloError`가 있음(상태가 `connecting`이어도 먼저 봄) | `error` | 그 번호의 지금 오류 글 + [다시 확인] |
| `connecting` | `wait` | `도우미를 찾는 중이에요.` |
| `asking` | `ask` | `크롬이 물으면 [허용]을 눌러 주세요.` |
| `not-allowed` | `blocked` | `크롬이 이 PC 도우미와 잇는 것을 막고 있어요. 주소 칸 왼쪽 단추에서 허용으로 바꿔 주세요.` + [다시 확인] |
| `busy` | `busy` | `다른 창이 도우미를 쓰는 중이에요. 그 창을 닫고 [다시 확인]을 눌러 주세요.` |
| `no-helper` · `no-extension` · `disconnected` · 그 밖 | `missing` | 시안 `bit-no-helper&v=missing`(확장을 깔라는 글은 보이지 않음) |
- 명령 오류는 관문이 아니라 부른 쪽(`useBitList` · `useErpFill` · `useBitCatalog`)이 본다: `E-HELPER-UNKNOWN-COMMAND`면 `old` 글, 나머지는 그 번호의 글
- 목록이 낡음(stale): 목록을 만든 뒤 비트 코드 설정이 바뀌면 `코드 설정이 바뀌었어요. 목록을 다시 만들어 주세요.` 띠 + [ERP에 채우기] 막힘. 의사랑은 읽은 숫자에 새 설정을 바로 다시 입힌다(낡지 않음)
- 채우기 창의 [ERP 열기]: `call('erp.open', { job })`. 열리면 `&v=opened` 글, 오류면 8절 글. 도는 동안 단추 글은 `여는 중…`
- [도우미 받기]는 `/claim/setup`(비트 PC 연결)으로 간다
- 병원 이름은 앱 머리가 쓰는 이름을 쓴다
- 표는 `position: sticky` 머리 · 첫 열. 폭 접두사 클래스를 쓰지 않는다. 넓은 화면은 일정 탭처럼 `data-wide-page`
- 새 화면 글은 시안 글자 그대로. 오류 글은 `lib/errors.ts`

### 탭 (`shell/menu.ts`)
`ERP_TAB = { label: 'ERP 마감', path: '/erp', href: '/erp', ready: true, primary: false }`. `SCHEDULE_TAB`과 같은 길: `TabBar` `OWNER_TABS` = 주요 여덟 + 일정 + **ERP 마감** + 공지사항, `currentMenuLabel` 목록, `VIEW_HIDDEN_TABS` 끝에 `/erp`, 데스크는 탭이 없고 주소로 오면 관리자만일 때는 바깥의 `TabGate`가 `/dashboard`로, 풀려 있으면 `DeskGate`가 막힌 화면으로 막음(AC-11409.2).

'관리자만 보는 탭'(AC-11409.4): `TAB_ACCESS_MENU` = MENU(대시보드 · 설정 뺌)에 `ERP_TAB`을 `/kakao` 바로 다음에 끼운 14개. `adminOnlyTabs` · `isHiddenPath` · `TabBar`(`hidden` 거르기) · `TabGate` · 설정 칸은 이 목록을 그대로 쓰므로 코드는 이 상수만 바꾼다. `ERP_TAB`은 여전히 MENU 밖이다. 저장 함수 `set_tab_access`는 경로 모양만 보므로 SQL은 없다. `/erp` 줄이 없어 올린 뒤 처음엔 관리자만 본다 — 지금 보던 관리자 아닌 원장에게서는 탭이 사라지고, 주 관리자가 체크를 풀어야 다시 보인다(배포 알림에 적는다). multi-admin AC-7706.1 · 7707.3 · 7707.4의 목록 개수는 이 AC가 14개로 덮는다. 의사랑 올리기 칸의 'ERP 마감 탭에는 같은 엑셀을…' 글(`uisarang/texts.ts`)은 그대로 둔다.

## 8. 오류 번호 (새것)
| 번호 | 무엇이 | 어떻게 |
|---|---|---|
| `E-ERP-SETTINGS-READ` | ERP 코드 설정을 읽지 못했어요 | 인터넷 연결을 확인하고 다시 시도해 주세요. |
| `E-ERP-SETTINGS-SAVE` | ERP 코드 설정을 저장하지 못했어요 | 인터넷 연결을 확인하고 [저장]을 다시 눌러 주세요. |
| `E-ERP-NO-BROWSER` | ERP 창을 열 크롬이나 엣지를 찾지 못했어요 | 이 PC에 크롬을 깐 뒤 [ERP 열기]를 다시 눌러 주세요. |
| `E-ERP-BUSY` | 지금 ERP 창에서 채우는 중이에요 | 열려 있는 ERP 창에서 끝나거나 멈춘 뒤 다시 눌러 주세요. |
| `E-ERP-OPEN` | ERP 창을 열지 못했어요 | 열려 있는 ERP 창이 있으면 닫고 [ERP 열기]를 다시 눌러 주세요. |
| `E-ERP-JOB` | 채울 숫자를 도우미가 받지 못했어요 | 이 화면을 새로 고친(F5) 뒤 목록을 다시 만들어 주세요. |
| `E-CLOSING-FUTURE-DATE` | 오늘 뒤 날짜는 셀 수 없어요 | 이 PC 날짜가 맞는지 확인하고 오늘까지만 골라 주세요. |

## 9. 울타리
- `eslint.config.mjs`: `erp-fill/src/**` 규칙 덩어리 — 네트워크(fetch · XMLHttpRequest · WebSocket · sendBeacon · EventSource) · console · localStorage · sessionStorage · indexedDB · cookie · `eval` · `innerHTML` · `chrome` 금지, import는 `erp-fill/src`와 `src/lib/erp/fillJob`만
- `src/guardrails.test.ts`: 위 규칙 증명 + 환자 자료 구역 규칙 그대로
- C# 시험: 부를 수 있는 CDP 이름 목록 · 명령 줄과 기록에 쪽지 없음 · 포트 인자(`--remote-debugging-port`) 없음
- 저장소 `CLAUDE.md` 예외 줄에 ERP 채우기(ADR-076) 한 줄, `docs/ARCHITECTURE.md`에 폴더 · 표 · 흐름

## 10. 시안과 다른 곳
1. 세다 멈추면 시안은 '목록은 만들지 않았어요'였다 → 앞에서 센 날은 아래에 보이고 [다시 만들기]가 이어 센다(한 달이면 1분이라 처음부터 다시 하지 않게). 센 날이 없으면 시안 글 그대로
2. 의사랑 [엑셀로 받기] 까닭 열은 비트와 같은 꼴(줄 꼬리표)
3. 도우미 없는 PC의 코드 설정: 직접 적어 넣기 칸을 둔다(시안에 없던 상태)
4. 씨암 · SONO `매출로 셀 코드` · `매출 앞글자`와 건수 줄마다 `읽지 않을 처방`: 시안의 [자세한 규칙 열기]를 없애고 그 줄 코드 바로 밑에 늘 보인다(AC-11413.5 ~ 11413.7, 2026-12-14). 모양 본은 ERP 확장의 승인 시안 `docs/mockups/erp-closing-range/exclude.html`(갈래 feat-erp-pick). 다른 점: 같이 있을 처방을 하나 넣는 순간 규칙이 되고([규칙 더하기] 단추 없음), 긴 설명은 [규칙 넣기]를 눌렀을 때만 보인다
5. 코드 설정이 바뀐 뒤의 낡은 목록 띠, 받지 않은 의사랑 파일 줄, 비트 · 의사랑 아닌 의원 안내는 앱의 지금 모양(노란 띠 · 파일 줄 · 안내 카드)을 쓴다
6. ERP 안내의 '로그인하면 이어 가요' · '마감일지 열기' 상태
7. 채우기 창의 낮은 판 · 크롬이 막음 글(`&v=nohelper` 창의 첫 두 줄만 바뀜): 낮은 판 `도우미를 새 판으로 바꿔 주세요` / `새 도우미가 ERP 칸을 채워요. 비트 PC 연결 화면에서 바꿀 수 있어요.`

## 11. 위험
- 실제 ERP 화면이 11-13 조사 뒤 바뀌었으면 칸을 못 찾아 멈춘다(잘못 넣지는 않는다). 배포 뒤 첫 확인은 하루치로 한다
- ERP 도우미로만 되던 병원(서버를 컴퓨터 이름으로 적음 등)은 웹 도우미로 비트 연결이 안 될 수 있다 — 연결이 안 되면 지금 있는 비트 연결 오류가 보인다
- 크롬이 앞으로 이 관(`--remote-debugging-pipe`)을 막으면 채우기만 안 된다(목록 · 복사 · 엑셀은 그대로). 크롬에서 안 되면 엣지로 넘어간다. 병원 PC가 회사 정책으로 막은 크롬이어도 같다
- 도우미가 켠 창이 다른 창 뒤에 뜰 수 있다 → 연 뒤 글이 작업 표시줄을 알려 준다
- 다른 병원 ERP에 넣는 실수는 병원 이름 줄로 사람이 본다. ERP 화면 글자로 저절로 견주지는 않는다(이름 쓰는 법이 달라 헛막음이 생김)
- 다른 갈래(feat-kakao-alimtalk · feat-compare-all · feat-reception-sound)와 겹칠 파일: `errors.ts` · `types/errors.ts` · `docs/ADR.md` · `docs/ARCHITECTURE.md` · 탭 띠 시험 · `commands.json`. 합칠 때 둘 다 남기고 도우미 판 번호는 판 낼 때 다시 정한다

## 12. 배포 순서 (전체 시험 · 독립 검토 뒤)
1. 카톡알림(도우미 0.21.0)이 올라간 운영 판을 합침 → `20261212110000_erp_settings.sql` 넣기(`run-sql.mjs plan` → `run`) → 밖에서 확인
2. 도우미 0.22.0 판(+ `LATEST_HELPER` · 새 판 알림 파일) — 0.19.0부터 깔린 PC는 스스로 바뀐다. 의사랑 의원 PC는 도우미를 처음 한 번 깐다
3. 사이트 배포 → 의원 PC에서 하루치로 첫 확인
