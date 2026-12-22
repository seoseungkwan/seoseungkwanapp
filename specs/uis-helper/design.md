# 설계: 의사랑 도우미 · 자료 불러오기 (uis-helper)

> 코드 사실의 출처: `docs/research/uis-auto-upload.md` · `specs/erp-auto/design.md` · `specs/uis-merge/design.md`. 여기에는 새로 정한 것만 적는다.

## 1. 한눈에
```
의사랑 통계(FStat) ─누르기─ ErpAutoAgent(높은 권한, 네트워크 없음) ─관─ ErpAuto 트레이 ─ws 127.0.0.1:47614─ lib/bridge/uisClient ─포트─ Worker
Worker(uispull): 받을 것 정하기 · 엑셀 읽기 · 줄이기 → 이 PC 저장(DPAPI, 트레이) → 통계 Worker(uis-merge 엔진) → 합계
합계 → stats_days · sales_days · uis_periods(지금 길) · stats_snapshots(빠른 기간) · uis_spans(고른 기간) · uis-books(새 엑셀)
```
- 도우미는 '표 하나 받기'만 안다. 차례 · 맞는지 보기 · 다시 받기는 모두 웹 Worker가 한다(정한 것 4).
- 창 화면(React)은 Worker가 알려 준 날짜 · 숫자 · 번호만 안다.

## 2. 창구 (TASK-1 · 3 · 5)
### 2.1 명령 표 `src/lib/bridge/uisCommands.json`
맨 위 칸은 `commands.json`과 같다(C# `CommandTable.Parse`를 그대로 쓰려고. `extensionId` · `extensionKey` · `hostName`은 같은 값이고 쓰지 않는다). `directUrl`만 `ws://127.0.0.1:47614`. `ErpAuto.Core.csproj`가 `uisCommands.json`으로 싣는다.

| 명령 | args | 답 |
|---|---|---|
| `hello` | — | `{helperVersion, protocol, link:'direct'}` |
| `uis.pair` | `clinic` 16진 64자 | `{paired:true}` |
| `uis.state` | — | `UisState`(2.3) |
| `uis.pull.start` | `quiet?` | `{pull}` |
| `uis.pull.sheet` | `pull, report, grid, from, to, pick?` | `{ask}` |
| `uis.pull.rx` | `pull, from, to, codes?` | `{ask}` |
| `uis.pull.next` (환자 자료) | `pull` | 조각 → JSON `PullNext` |
| `uis.pull.stop` · `uis.pull.close` | `pull` | `{}` |
| `uis.store.list` | — | `{items:[{name,bytes,at}]}` |
| `uis.store.load` (환자 자료) | `name` | 조각 → JSON `{data: base64 또는 null}` |
| `uis.store.save` (보내기) | payload `name, part, parts, data` | 보내기 답 |
| `uis.quiet.done` | `ok` | `{}`(버튼 불러오기를 끝냄 · 저절로 불러오기를 끝냄) |
| `uis.key` | `key` = `state` · `read` · 16진 64자 | `{key}`(8-1절) |
| `uis.erp.fill` | `from, to`(31일) | `{started:true}` |
| `uis.erp.stop` · `uis.erp.window` | — | `{}` |
| `uis.erp.auto` | `on, hour, minute, days, which, missed` | `{}` |
| `uis.erp.codes` | — | `{codes: UisErpCodes 또는 null}` |
| `uis.erp.codes.save` (보내기) | payload `codes` | 보내기 답 |

`report`는 낱말 `income|rx|visits|rsv`, `grid`는 `upper|lower`.

### 2.2 `PullNext`
```ts
type PullNext = { state: 'idle' | 'busy' | 'closed'; done: number; total: number; event: PullEvent | null }
type PullEvent =
  | { type: 'file'; ask: number; code?: string; name?: string; qty?: number | null; data: string /* base64 */ }
  | { type: 'miss'; ask: number; code?: string; name?: string; why: string }
  | { type: 'done'; ask: number }
  | { type: 'fail'; ask: number; code: string }
```
한 번에 사건 하나. 사건이 없으면 3초까지 기다렸다가 `event:null`. 부탁(`ask`)은 줄 하나로 차례대로 돈다. `stop`은 도는 부탁과 남은 부탁을 버리고 `fail E-AUTO-CANCELLED`를 낸다.

### 2.3 `UisState` (환자 값 없음)
```ts
type UisState = {
  v: 1
  busy: null | 'pull' | 'erp' | 'codes'
  fstat: 'running' | 'login' | 'none' | 'unknown'   // 마지막으로 본 것. 불러오기를 열 때 일꾼 check로 새로 본다
  erp: {
    auto: { on: boolean; hour: number; minute: number; days: number[]; which: 'today' | 'yesterday'; missed: boolean }
    codes: number                                     // 골라 둔 처방 코드 수
    run: null | { from: string; to: string; day: string; step: 1 | 2 | 3 | 4 | 5; pct: number }
    runs: Array<{ date: string; at: string; by: 'auto' | 'now' | 'span' | 'late'; result: 'filled' | 'part' | 'skipped' | 'failed'; cells: number | null; code: string | null; why: string | null }>
  }
  update: { version: string; applying: boolean }
  quiet: { on: boolean; due: boolean }
}
```
`which` · `missed` 뜻은 도우미 설정(`Settings.cs`)과 같다. `days`는 도우미와 같은 1=월 … 7=일. `why`는 `AutoErrors`의 정해 둔 글(자유 글 아님). `update` 옆에 `quiet: { on: boolean; due: boolean }`(REQ-18118: 버튼으로 한 번 끝냈나 · 지금 저절로 불러올 때인가).

### 2.4 트레이 (`helper/src/ErpAuto.Tray/Run/Door/`)
- `DoorServer`: `Precheck.Windows.Serve.DirectServer`를 다시 쓴다. 표 · 판 · 잠금 이름은 인자로 뺀다(비트 도우미 기본값은 그대로).
- `DoorCommands`: 짝짓기 검사 → 명령. 회차가 필요한 것은 `RunEngine`에 부탁한다. `PullSession`은 `RunQueue` 일꾼 스레드를 쥐고(그래서 ERP 회차와 겹치지 않음) 관을 연 채 부탁을 차례로 넘긴다. 60초 조용하거나 연결이 끊기면 닫는다.
- `PullStore`: `%LOCALAPPDATA%\Seoseungkwan\ErpAuto\store\<name>.dat`. DPAPI CurrentUser, 더한 열쇠(entropy)는 `uis-helper-store-1`. 조각은 메모리에 모아 마지막에 임시 파일 → `File.Replace`. 이름 하나 64MiB까지. 짝은 `store\pair.dat`.
- 트레이 네트워크 허용 자리는 `Run/Update/`와 `Run/Door/` 둘. 일꾼은 계속 0.

## 3. 일꾼 관 (TASK-1 · 2)
- 요청 `{id, cmd:'sheet', report, grid, from, to, pick?}` · `{id, cmd:'rx', from, to, codes?}`. 답은 여러 줄:
  `{type:'piece', id, file, seq, data}`(base64 512KiB까지) → `{type:'file', id, file, pieces, bytes, sha256, code?, name?, qty?}` · `{type:'miss', id, code?, name?, why}` · `{type:'progress', …}` → 마지막 `{type:'ok'|'fail', id, …}`.
- `sheet`: `IFstatDriver`에 `Sheet(report, grid, from, to, …)`을 더한다. 속은 지금 `Receive`(from≠to를 이미 받음) + `PickRow`. 일일수입통계 아래쪽은 `FstatReports`에 `Pull` 목록으로 따로 두고 `All`(ERP 회차 여섯)은 그대로 둔다. 검색을 다시 하지 않아야 하는 것은 `pick`뿐이다.
- `rx`: 위쪽 표를 `ExportSpan`으로 받아 읽고, `RxPatients`를 기간용으로 넓힌다: 왼쪽 표는 기간 안 날짜별 합을 더해 위 표 총투여량과 견주고, 오른쪽 표는 읽지 않고 바이트를 넘긴다(확인은 왼쪽 표로만). 하루용 길과 한도(10분)는 그대로, 기간용 한도는 코드 수 × 30초(많아야 90분).
- 바이트는 `ExportRun.Bytes`(읽고 바로 지움)에서만 나온다.
- 사유 창 글은 회차 종류로 고른다(AC-18103.6).

## 4. 웹 통로 (TASK-5)
- `uisUrl.ts`(`UIS_HELPER_URL`) · `uisProtocol.ts`(답 검사) · `uisVersions.ts`(`MIN_UIS_HELPER = LATEST_UIS_HELPER = '1.1.0'`) · `uisClient.ts`(소켓 하나, `attach(worker)`로 Worker마다 포트 하나) · `useUisDoor.ts`.
- 포트 말: Worker → `{type:'ask', ticket, cmd, args | payload}`, 통로 → `{type:'chunk'|'end'|'result'|'error', ticket, …}`. 화면이 직접 부를 수 있는 것은 환자 자료가 아닌 명령뿐이다.
- 짝 값 = SHA-256(`uis-pair|{병원 번호}`) 16진. 잇자마자 `hello` → `uis.pair`.
- 상태: `off`(의사랑 아님 · 보는 중 · 체험판 · 데스크) · `connecting` · `ready` · `no-helper` · `old-helper` · `other-clinic` · `busy`.
- 오류 번호: 웹이 아는 것은 `src/types/errors.ts`의 의사랑 묶음 스무 개뿐이다. 도우미의 더 긴 번호는 앞 번호로 줄이고(`E-AUTO-UIS-SCREEN-MENU` → `E-AUTO-UIS-SCREEN`), 그래도 모르면 `E-UIS-PULL`이다. 원래 번호는 화면의 오류 번호 자리에만 그대로 보인다.
- 고칠 울타리: `eslint.config.mjs`, `src/guardrails.test.ts`(두 자리 허용), `src/lib/csp.ts`, 관련 headers 시험.

## 5. 불러오기 Worker (TASK-6)
- `src/lib/uispull/plan.ts`(순수): 기간 + 가진 날 + 오늘 → 달 조각 · 받을 날 · 어림 엑셀 수. `src/lib/uispull/fit.ts`(순수): 위 · 아래 표 맞추기(AC-18108.4 · .5). `src/workers/uispull/**`: 부탁 차례 돌리기 · 줄이기 · 저장.
- 읽기는 있는 것을 쓴다: `parsers/uisarang` visits · visitPatients(넓힌 `PersonRow`) · income · paid · rx. 새로: `rxPatients.ts`(내원일 · 차트번호 · 총투여량, 코드는 사건에서), `contacts.ts`(차트번호 → 이름 · 전화), `rsvPatients`에 전화.
- 저장 덩이(gzip JSON, `src/types/uisPull.ts`):
```ts
type UisMonthBlob = {
  v: 1; month: string; made: string            // 'YYYY-MM-DD HH:MM'
  parts: HapbonParts                            // uis-merge 합본과 같은 모양(patient 칸은 늘 null, 처방 줄에 dose)
  rsv: { days: Array<[day: Ymd, total: number, visited: number]>; rows: Array<[day: Ymd, chart: string, visited: boolean]> }
  done: Ymd[]                                   // 다 받은 날(쉰 날 포함)
  gaps: { rx: Array<{ code: string; name: string }>; sheets: Array<{ day: Ymd; kind: 'dayppl' | 'paid' | 'paysum' }> }
}
type UisPeopleBlob = { v: 1; rows: Array<[chart: string, name: string, phone: string | null]> }
type UisRsvBlob = { v: 1; at: string; span: DateRange; rows: Array<[day: Ymd, chart: string, visited: boolean]> }
type UisIndexBlob = { v: 1; months: Record<string, { done: Ymd[]; worked: Ymd[] }>; at: string }
```
- `RxlogRow`에 `dose?: number | null`을 더한다(총투여량). 손으로 넣은 처방 기록에는 없다. 재고 나간 양은 (날, 코드)로 더해 쓴다.
- 하루가 끝날 때마다 메모리에, 달 조각이 끝나거나 멈출 때 저장. 처방 줄은 달 조각 끝에 한 번이라 멈추면 그 조각의 처방 날은 덮은 날이 아니다(그 날은 `done`에도 안 넣는다).
- 통계 Worker에 `uis-store` 일을 더한다: 포트로 `index`와 필요한 달을 읽어 `HapbonParts`들을 합치기 엔진에 합본으로 넣고 `UisMergeReply`를 답한다. 여러 달의 `made`가 달라도 달끼리 겹치지 않으므로 지금 규칙이 그대로 맞는다.

## 5-1. 기준표대로 카드 (TASK-14)
- `UisCaps`의 늘 거짓이던 `dose` · `nextRsv`를 자료가 있으면 참으로, 예약 카드는 `rsv` 덮은 날로 본다. 예약 줄은 (날, 차트, 왔나)와 날 합계만 쓰고 종류 · 취소 · 잡은 날은 없다.
- 카드마다 기준표의 '필요한 칸'과 지금 셈이 맞는지 표로 확인하고, 다른 것만 고친다.

## 6. 올리기 (TASK-7 · 8)
- `src/components/uispull/publish.ts`: 올리기 전용 통계 Worker 하나를 띄워 `uis-store` → `saveUisPlan` → 빠른 기간(`snapshot/spans`의 일 목록 그대로) `keyRows` · `boardRow` → 고른 기간 → 새 엑셀. 저장 실패는 줄 단위로 모아 [다시 올리기].
- `board` 몸에 `uis?: { caps, asOf, misses: string[] }`를 더한다(검사 `lib/payload/board`). 비트 저장본은 이 칸이 없다.
- `uis_spans`: `(hospital_id, span_from, span_to, part)` 열쇠, `part in ('bit','split','rx','board')`, 몸 · 크기 검사는 `stats_snapshots`와 같다. RLS는 `stats_snapshots`와 같은 꼴. 저장 뒤 트리거가 병원마다 최근 60기간만 남긴다.
- 바구니 `uis-books`(비공개, 5MiB, xlsx). 정책은 재고 바구니와 같은 꼴 + 관리자 보기 · 지운 의원 정책 · `adminRemove.ts`.
- 새 엑셀 `src/lib/uispull/book.ts`: `writeBook`을 쓰고 입력은 합계 모양만 받는다(타입에 차트번호 칸이 없다).

## 7. 화면 (TASK-9 · 10 · 11)
- `UisPullProvider`(앱 껍데기, 의사랑 병원 · 보는 중 아님 · 체험판 아님 · 데스크 아님일 때만 도우미에 붙음) → `useUisPull()`이 대시보드 · 통계 · 환자 · 재고 · ERP에 같은 상태를 준다. 탭을 옮겨도 이어진다.
- 부품은 `src/components/uispull/`: `PullButton` · `SpanDialog` · `PullPanel` · `ReachDialog` · `BooksDialog` · `OtherPcStrip`. 글은 시안 그대로, 숫자만 진짜.
- 통계: 열 때 이 PC 자료가 있으면 `uis-store`로 살아 있는 숫자(지금 `onMerged` 길), 없으면 저장본. `StatsScreen`의 `!uis` 문(469 · 475 · 476 · 555 · 558 · 690 · 927 · 952)을 '의사랑도 저장본을 읽음'으로 연다.
- ERP 마감 탭은 `UisErp` 위에 [마감하기]를 더한다. 코드 설정은 도우미 것이 주인(AC-18114.5). 웹 타입에 `excludes`를 읽고 그대로 되쓰는 칸으로 더한다.
- [마감하기]의 상태는 모두 `uis.state`에서 온다. 웹이 부탁한 채우기의 끝은 `runs`에서 고른 날의, 누른 뒤에 적힌 기록으로 센다(채운 날 · 채운 칸 · 건너뜀 · 못 채움). 시안의 '총수입과 차이' · '직접 넣을 칸 이름'은 도우미 상태에 없어 두지 않는다. 첫 채우기 전에 저절로를 켜면 `E-AUTO-FIRST`(도우미가 준다). 도우미가 없는 PC에서 바꾼 코드는 서버에만 남고 [엑셀 직접 넣기]에만 쓰인다고 한 줄로 알린다.
- 환자 탭: 도구 셋에 `source: 'bit' | 'uis'`를 두고 `uis`면 이 PC 덩이에서 같은 줄 모양을 만든다. 예약 시각은 `null`을 받게 넓힌다.
- 수납일지: `useSunapShare`는 의사랑이면 켜지지 않는다.

## 8. 저절로 새 판 (TASK-4)
- `Precheck.Core/Update`의 주소 · 태그 앞 글 · zip 이름 · 주 exe를 `UpdateProduct`로 묶는다: `Bit`(지금 값) · `Uis`. 트레이가 받아 확인하고, 일꾼이 관 `update`로 받은 zip을 스스로 다시 확인해 바꾼다(erp-auto REQ-17018 차례).
- 바꿀 때: 회차 · 불러오기가 없고, 창구가 비었거나 붙은 웹이 `hello` · `uis.pair` · `uis.state` 말고 5분 동안 부른 명령이 없을 때. 웹앱을 온종일 켜 두는 PC에서도 새 판이 된다.
- 준비 신호: 새 트레이가 켜지면 `%LOCALAPPDATA%\Seoseungkwan\ErpAuto\ready-<판>.txt`를 쓴다(이름 있는 신호는 높은 권한 ↔ 보통 권한 사이에서 안 켜질 수 있음). 일꾼은 30초 기다려 없으면 되돌린다.
- 새 일감 `.github/workflows/uis-helper.yml`: 태그 `uis-helper-v*` → 빌드 · 시험(가짜 의사랑 뺌) → zip 속 글 검사 → 서명(`HELPER_SIGN_KEY`) → 릴리스.
- 사이트 `public/uis-helper-update/latest.json`은 처음엔 1.1.0. 미들웨어 공개 경로에 더한다.

## 8-1. 웹앱을 안 열어도 (REQ-18118, TASK-13 · TASK-15)
- 비트 도우미의 조용히 열기(`specs/quiet-upload`, ADR-100)와 같은 부품을 쓴다: 브라우저 찾기 · 창 없는 전용 프로필 · 내가 연 브라우저인지 알아보기 · 끝나면 끄기.
- 도우미(TASK-15): 시간표가 ERP 회차 뒤(ERP 저절로가 꺼져 있으면 19:30부터 자정 전) `quiet.due`를 켠다. 점심 12:30~14:30에도 하루 한 번 켠다(그 때는 다시 하지 않음). 창구에 붙은 웹이 있으면 그 웹이 `uis.state`로 보고 불러오기를 시작하고(3분 안에 시작하지 않으면 다음 때를 기다림), 없으면 도우미가 조용한 쪽을 연다. 사람이 쓰면 멈춤은 `uis.pull.start {quiet:true}`가 ERP 저절로 회차의 규칙(REQ-17008)을 쓴다. `uis.quiet.done {ok}`: 버튼 불러오기 뒤 `ok:true`면 `quiet.on`이 켜지고, 저절로 불러오기 뒤 `ok:true`면 그날은 끝, `ok:false`면 그날 3번까지 다시 한다.
- 새 명령 `uis.key {key}` → `{key}`: `state`면 맡은 열쇠의 SHA-256(없으면 빈 글자), 64자 16진이면 맡고 그 SHA-256, `read`면 원문. `read`는 짝짓기 앞에도 되지만 도우미가 연 조용한 크롬의 연결일 때만이고 아니면 빈 글자다. 다른 두 가지는 짝을 맞춘 뒤에만 된다. 열쇠는 DPAPI로 두고 [병원 연결 지우기]가 함께 지운다. Worker 포트로는 이 명령을 못 부른다.
- 웹: `/uis-pull`(문지기 공개 경로 한 칸, 빈 화면) → `components/uispull/quiet/`: 창구 hello → `uis.key read` → 서버 `uis_key_settings`(설정 + 병원 짝 값) → `uis.pair` → 불러오기 Worker(`quiet:true`, 지난 31일 ~ 오늘) → `publishUis`(묶음 `days` · `quick`, 이번 달과 지난달) → `uis.quiet.done` → 창 닫기. 열쇠가 없거나 서버가 거절하거나 짝이 다르면 바로 닫는다. 고른 기간 저장본(`uis_spans`)은 저절로 올리지 않는다(사람이 고른 60개를 밀어내지 않게).
- 앱 틀(`UisPullProvider`): `quiet.due`면 같은 일을 로그인 길로 하고, 끝난 상자를 띄우지 않으며 고른 기간을 바꾸지 않는다. 버튼 불러오기 · 올리기가 끝나면 `uis.quiet.done {ok:true}`와 열쇠 맡기기를 한다. 이어질 때 하루 한 번, 이번 달 · 지난달의 새 엑셀이 이 PC 자료(`index.at`)보다 옛것이면 뒤에서 올린다.
- SQL `20261222140000_uis_key.sql`: `uis_key_hospital(p_key)`(안쪽: 열쇠 종류 `uis` + 의사랑 병원) · `uis_key_settings(p_key)` · `uis_key_save(p_key, p_part, p_rows)`(`p_part` = `days` | `cover` | `revenue` | `periods` | `snapshots`, 한 번에 200줄까지). 표의 제약 · 트리거는 로그인 길과 같다. 앱의 저장 코드(`saveUisPlan` · `saveSnapshots`)는 `uisKeyClient`가 이름만 바꿔 그대로 쓴다.

## 9. 새 ADR
- ADR-096 의사랑 도우미 창구 47614와 환자 줄이 지나는 길(트레이 메모리까지) — ADR-095의 '트레이로는 합계만'은 ERP 회차에만 남는다
- ADR-097 불러온 줄을 그 PC에 잠가 두기(이름 · 전화 포함, 주민번호 · 주소 원문 없음) · 병원 짝짓기
- ADR-098 의사랑 병원의 서버 저장: 합계 저장본 `uis_spans` · 새 엑셀 바구니
- ADR-099 의사랑 도우미 저절로 새 판과 공개 릴리스

## 10. 위험과 답
| 위험 | 답 |
|---|---|
| 기간으로 받는 표가 실제 의사랑에서 안 됨 | 하루씩 받는 길로 저절로 내려감(AC-18108.3) |
| 줄 누르기가 밀림 | 왼쪽 표 확인이 안 되면 넘기지 않음(AC-18104.2) |
| 매출 아래쪽 표를 못 맞춤 | 그 날 매출 합계는 쓰고 환자별 수납 카드만 까닭 글 |
| 브라우저가 닫힘 | 끝난 달 조각은 이미 저장, 60초 뒤 일꾼이 멈춤 |
| 다른 병원으로 로그인 | 짝이 다르면 아무것도 안 내줌 |
| zip이 공개 | 묶은 뒤 병원 이름 · 비밀값 글 검사(AC-18116.7) |
