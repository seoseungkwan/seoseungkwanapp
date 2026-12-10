# 설계: 의사랑 엑셀 합쳐 보기 (1단계)

> 기능 ID: `uis-merge` · 요구사항 `requirements.md`(REQ-11101~11117) · 시안 `docs/mockups/uis-merge/`(승인 2026-12-10) · 바탕 `specs/uisarang-upload/*`, `src/workers/stats/helperData.ts`.
> **새 SQL 없음.** 저장은 지금 의사랑 저장(`saveUisPlan`)이 쓰는 표·함수만 쓴다. 새 패키지 없음 · 도우미/확장 새 판 없음.

## 1. 데이터 흐름

```
[통계 탭 UisMergeBox]  파일 n개 끌어 놓기
   │ 바이트만(이름 없이) transfer · today · nowHm · groups · sunap · closeToday
   ▼
[통계 Worker] uis-merge 일 (src/workers/stats/uisMerge.ts)
   1 readUisFile(bytes, today, 'merge')   ← 파일마다: 합본? → 합본 읽기 / 아니면 머리 줄로 종류 → 읽기(새 셋 + 지금 넷)
   2 settleMergeBatch(results)            ← 같은 번 정리(§3-2): 기간 똑같고 같으면 same · 겹친 날 다르면 E-UIS-TWICE · 걸치고 같으면 날마다 합침
   3 store.add(drop)                      ← 창 메모리 UisStore(§3-3): 단위(종류·날 / 기간 덩어리)마다 이긴 쪽만, 바뀌면 E-UIS-REPLACED 알림
   4 toStatsRows(store.snapshot())        ← StatsRowsData v8 (+extra), rows > 70만이면 E-UIS-MERGE-BIG, 메모리 되돌림
   5 loadJob(JSON.stringify(data), opts)  ← 지금 비트 불러오기와 같은 검사(parseStatsRows)·메모리(StatsMemory·BitMemory)
   6 planMergeSave(store, changed, fileOf)← 지금 UisPlan 모양(숫자만)
   │ 답 {files, notices, coverage, codes, range, save, rxPeriods, codeDays, view}
   ▼
[화면] useUisMerge
   · saveUisPlan(save) → stats_days(uisarang)·sales_days·uis_periods  (지금 함수 그대로)
   · loads += 1, mergedAt = nowHm → 보드·나눔·묶음·주사치료 현황 ask는 비트 불러오기와 같은 길
   · uisCapsOf(coverage, 보는 기간, lastDay) → 표 상태 · 기간 줄 상태 · 보드 caps
   · [의사랑 합본 받기] → Worker uis-hapbon → {bytes, fileName} transfer → saveFile(bytes, fileName)
```

- 환자 줄(차트번호·이름·생년월일·동네·처방 줄)은 Worker 메모리에만 있다. 화면 답에는 숫자·날짜·종류·처방 코드만 있다(AC-11109.2).
- 파일 이름은 화면 상태에만 있다(Worker로 보내지 않음 — 지금 `runUisarang`과 같음).
- 통계 Worker는 지금처럼 `useStatsWorker`의 lazy Worker 하나다. 의사랑 의원은 통로(bridge)가 없어도 Worker를 만든다(`worker.current()`).

## 2. 파일 종류와 머리 칸

### 2-1. 읽기 모드
`readUisFile(bytes, today, mode = 'classic')`. **classic**(대시보드 칸 · 지금 `readUisFiles`)은 지금과 한 글자도 같다: 새 종류는 종류 표에 없고(그 파일은 지금과 같은 결과), `income`의 `차트번호` 제외도 없고, 아래쪽 표는 하루만. 종류 표는 모드마다 따로(`KINDS` 그대로 + `MERGE_KINDS`). **merge**(통계 탭 uis-merge 일)만 새 종류·기간 아래쪽 표·합본을 받는다. 시험: classic 모드 지금 시험 묶음이 그대로 지남(AC-11105.4).

### 2-2. 종류 표 (merge 모드, 머리 줄은 위 30줄 안, 칸 이름은 `squash` 비교)
역할마다 이름 후보 중 하나가 있으면 그 역할이 있다. 후보 둘이 함께 있으면(한 역할 두 칸) 처방 기록은 `E-UIS-RXLOG-SHAPE`, 나머지는 `E-UIS-KIND`.

| 종류(파서) | 화면 줄 | 꼭 있는 역할 | 있으면 읽는 역할 | 없어야 하는 칸 |
|---|---|---|---|---|
| `rxlog` (새, `rxlog.ts`) | 처방 기록 | 차트[`차트번호`,`차트`] · 코드[`사용자코드`,`처방코드`,`코드`] · 날[`내원일`,`진료일`,`처방일`,`처방일자`,`일자`] | 처방명[`처방명`,`처방명칭`,`명칭`] · 진료의[`진료의`,`주치의`,`진료의사`] · 초재진[`초/재진`,`초재진`,`초재진구분`] · 진료실[`진료실`] · 이름[`수진자명`,`성명`,`환자명`] | `외래/입원`, `총액` |
| `paid` (새, `paid.ts`) | 환자별 수납 | `차트번호` · `총진료비` | 날[`일자`,`수납일`,`내원일`,`진료일`,`날짜`] · `보험구분` · `급여총액` · `청구액` · `본인부담금` · `비급여` · `진료수납액` · `현금수납액` · `카드수납액` · `현금영수증수납액` | — |
| `visitPatients` (지금, 넓힘) | 환자 목록 | 지금 그대로(`차트번호`,`신규환자`) | 지금 칸 + `보험구분` · `진료실` · `주소` · 날[`내원일`,`진료일`,`일자`] | 지금 그대로(`예약일`) |
| `codes` (새, `codes.ts`) | 처방 목록 | 코드[`사용자코드`,`코드`] · 청구코드[`청구코드`,`보험코드`,`EDI코드`] · 명칭[`명칭`,`처방명칭`,`처방명`] | 구분[`구분`,`유형`] · `단가` · 급비[`급비`,`급/비`,`급여구분`] | `차트번호`, `총액`, `총투여량` |
| `visits` (지금) | 날 합계 | 지금 그대로 | — | 지금 그대로 |
| `rx` (지금) | 처방량 | 지금 그대로 | — | 지금 그대로 |
| `income` (지금, 좁힘) | 매출 합계 | 지금 그대로 | — | 지금 + **`차트번호`** |
| 합본 | 의사랑 합본 | xlsx이고 `합본 정보` 장이 있음(§7) | — | — |

- 알아보는 차례: 합본(장 이름) → `findHeader`(한 머리 줄이 한 종류에만 맞아야, 지금 규칙). 비트 '환자별 소모 통계'는 `외래/입원` 때문에 `rxlog`가 아니고 다른 종류에도 안 맞아 `E-UIS-KIND`.
- 새 종류(rxlog·paid·codes)는 `filtersOk`(위 꼬리 칸이 '전체'여야 함)를 보지 않는다 — 특정처방병명 기록은 처방 칸에 코드가 들어가는 화면이라서.
- 덮는 날: 위 꼬리 칸 기간 글(`readLabels`·`parseSpanText`)이 있으면 그 범위, 없으면 줄 날짜 처음~끝(rxlog·paid·날 칸 있는 visitPatients). 날 칸도 기간 글도 없으면 `E-UIS-DATE`. 오늘 뒤 날은 `E-UIS-FUTURE`. 새 종류에는 하루/주/달 제한(`E-UIS-PERIOD`)이 없다.
- 날 글자: `YYYY-MM-DD` · `YYYYMMDD` · `YYYY.MM.DD` · `YYYY/MM/DD` · 엑셀 날짜 숫자 → `lib/analytics/dates.ts`(새 도우미 함수가 필요하면 그 파일에 더하지 않고 파서 `cells.ts`의 `dayOf`에서 dates.ts 함수만 부른다).
- 차트번호: 글자 그대로, 앞뒤 빈칸만 뺌. 숫자로 읽힌 칸(엑셀이 숫자로 저장)은 정수 글자로(앞 0은 원본에서 이미 잃음 — PC 확인 11).

### 2-3. 읽은 줄 모양 (`src/types/uisMerge.ts`, Worker 안에서만)
```ts
type Ymd = string // 'YYYY-MM-DD'
type RxlogRow = { chart: string; day: Ymd; code: string; name: string | null; doctor: string | null; first: boolean | null; room: string | null; patient: string | null }
type PaidRow = { chart: string; day: Ymd; insurance: string | null; total: number; covered: number | null; insurer: number | null; copay: number | null;
                 noncovered: number | null; paid: number | null; cash: number | null; card: number | null; cashReceipt: number | null }
type PersonRow = { chart: string; day: Ymd | null; birth: Ymd | null; sex: 'M' | 'F' | null; area: string | null; insurance: string | null; room: string | null; isNew: boolean }
type CodeRow = { code: string; claimCode: string | null; name: string; type: string | null; price: number | null; payKind: string | null }
type RxPeriod = { from: Ymd; to: Ymd; payload: UisRxPayload }   // 지금 rx 읽기 결과
// 날 합계 = UisVisitDay, 매출 합계 = RevenueDayRow (지금 모양)
type UisMergeRead =
  | { kind: 'rxlog'; covered: DateRange; rows: RxlogRow[] }
  | { kind: 'paid'; covered: DateRange; rows: PaidRow[] }
  | { kind: 'dayppl'; span: DateRange; rows: PersonRow[] }   // 기간 덩어리. 날 칸이 없고 span이 하루면 줄 day = span.from
  | { kind: 'codes'; rows: CodeRow[] }
  | { kind: 'daysum'; span: UisSpan; days: UisVisitDay[] }
  | { kind: 'rxqty'; span: UisSpan; payload: UisRxPayload }
  | { kind: 'paysum'; span: UisSpan; row: RevenueDayRow }
  | { kind: 'hapbon'; made: string; covered: DateRange; parts: HapbonParts }
```
- 주민번호는 `PersonRow`로 바꾸는 자리(지금 `visitPatients.ts`의 나이 셈 자리)에서 생년월일·성별로만 남고 원문은 버린다. 주소는 그 자리에서 `toRegion`. 전화 칸은 읽지 않는다.
- 같은 (차트, 날, 코드) rxlog 줄은 하나로, 같은 (차트, 날) paid 줄은 금액 칸마다 더한다(보험구분은 첫 줄).

## 3. 창 메모리(UisStore)와 합치기 규칙 (`src/lib/parsers/uisarang/merge/store.ts` · `merge/batch.ts`)

### 3-1. 덮기 단위
| 종류 | 단위 | 주인 |
|---|---|---|
| rxlog · paid · daysum · paysum | (종류, 날) | 날마다 주인 하나 |
| dayppl(환자 목록) | 기간 덩어리 `{span, rows}` | 덩어리마다 하나. 다른 기간 덩어리는 겹쳐도 함께 둔다 |
| rxqty(처방량) | 기간 덩어리 `{span, payload}` | 덩어리마다 하나. 다른 기간은 함께 두고 셈은 `tileRx`가 겹치지 않게 고른다 |
| codes | 통째 | 새 처방 목록이 바꿈(알림 없음) |

- 주인 꼴: `{ source: 'loose' | 'hapbon', drop: number(넣은 번 차례), made: string | null(합본 만든 때), rows }`. **같은 번 안 파일 차례는 열쇠로 쓰지 않는다**(AC-11107.4).
- 합본 하나는 `합본 정보`의 종류별 줄을 그대로 단위로 넣는다: 날 종류는 덮은 날(줄이 없는 날도 '그 날 0줄'로 덮음), dayppl·rxqty는 적힌 기간 덩어리마다 하나.

### 3-2. 같은 번 정리 (`settleMergeBatch`, store 전에)
같은 번 **원본끼리** 같은 종류가 겹칠 때(지금 `settleBatch` 규칙을 넓힘, AC-11106.2):
1. 조회 기간이 똑같고 줄(정렬한 줄 글)이 같음 → 뒤 파일 `skipped same`.
2. 겹친 날(덩어리 종류는 같은 기간) 가운데 하나라도 다름 → 둘 다 `E-UIS-TWICE`.
3. 기간이 똑같지 않고 겹친 날이 모두 같음 → 둘 다 받고 날마다 합친다(덩어리 종류는 둘 다 덩어리로).
같은 번 **합본끼리** 같은 단위가 다를 때: '만든 때' 늦은 쪽이 이기고(진 쪽 줄에 E-UIS-REPLACED), '만든 때'도 같으면 둘 다 `E-UIS-TWICE`. 같은 번 **원본 대 합본**: 원본이 이긴다(합본 줄에 E-UIS-REPLACED).

### 3-3. 앞 번과 합치기 (`store.add(drop)`)
새 주인 후보가 같은 단위의 앞 주인과 만날 때:
1. 줄이 같으면 그대로, 알림 없음.
2. 다르면 이기는 쪽: 원본 > 합본 · 원본끼리 drop 큰 쪽 · 합본끼리 made 늦은 쪽(같으면 drop 큰 쪽). 이긴 쪽 줄로 그 단위를 바꾸고 `notice {file: 이번 번 파일 차례, kind, days[]}`(E-UIS-REPLACED)를 남긴다 — 이번 번 파일이 졌어도 그 파일 줄에 알림.
- `add`는 새 store를 돌려주는 꼴(앞 store를 고치지 않음)이라 E-UIS-MERGE-BIG·실패 때 앞 상태로 그대로 남는다.

### 3-4. 환자 목록 덩어리에서 나오는 값 (toStatsRows·합본·저장이 같은 함수 `peopleOf(snapshot)`를 쓴다 — `merge/toStatsRows.ts`가 내보냄)
- 사람 값(생년월일·성별·동네): 그 차트가 든 덩어리 가운데 우선순위가 가장 높은 덩어리(원본 > 합본 · drop 큰 쪽 · made 늦은 쪽 · 그다음 span 끝이 늦은 쪽)의 값. null은 다음 덩어리 값으로 채운다.
- (차트, 날)의 보험구분·진료실: 날이 정해진 줄(그 날) → 그 차트가 든 덩어리의 날 없는 줄(위 우선순위) 차례.
- 날이 정해진 줄: 칸에 날이 있거나, 날 칸이 없고 덩어리 span이 하루인 줄. 이 (차트, 날)은 patientDays가 된다. 날 없는 줄은 patientDays를 만들지 않는다.
- 신규 후보 날: `신규` 줄마다 — 날이 정해진 줄은 그 날, 날 없는 줄은 덩어리 span 안 그 차트의 첫 patientDays 날(없으면 후보 없음). 환자마다 후보 가운데 가장 이른 하루가 newMark 날이고, 그보다 이른 patientDays가 없으면 first도 그 날(AC-11108.2·3). 차례와 상관없이 같은 값이다.

### 3-5. 덮은 날 · 바뀐 것
- `coverage()` → `UisCoverage = { kinds: Record<'rxlog'|'paid'|'dayppl'|'daysum'|'paysum', DateRange[]>; rxPeriods: DateRange[]; codes: number; worked: Ymd[]; range: DateRange | null }`. dayppl 덮은 날 = 덩어리 span의 합. worked = patientDays가 있는 날 ∪ 날 합계 인원수 > 0인 날. range = 날 종류·덩어리의 처음~끝.
- `changed` = 이번 번에 새로 덮이거나 줄이 바뀐 (종류, 날)·덩어리 모음(저장 대상, §8). dayppl 덩어리가 바뀌면 그 span의 나이대 날이 모두 changed다. 다른 종류가 바뀌어 patientDays가 바뀐 날 가운데 dayppl이 덮은 날도 나이대 changed다.

## 4. StatsRowsData v8 맞추기 (`merge/toStatsRows.ts`, notes §3)

`from`·`to`는 `YYYY-MM-DD`(지금 `StatsRowsData`·`loadJob` 요청 범위와 같은 꼴), 줄 안 날짜 칸만 여기서 `YYYYMMDD`로 바꾼다. 결과를 `JSON.stringify` → `loadJob(text, {from, to, …})` → `parseStatsRows`가 지금 검사로 다시 본다.

| 칸 | 의사랑에서 | 검사 조건 맞추기 |
|---|---|---|
| `from`·`to` | 날 덮는 모든 종류·덩어리의 처음·끝, `YYYY-MM-DD` | 요청 범위와 같음 · 모든 날 칸이 그 안 |
| `days[day, visits, patients, newPatients]` | 날 합계 있으면 인원수·인원수·신규환자, 없으면 그날 patientDays 수·수·newMark 수 | 덮은 범위 안 날만 |
| `summary` | visits·patients·newPatients = days 합 · noChart 0 · duplicate 0 · noFirst = first null 환자 수 | `checkNoFirst` |
| `patientDays[chart, day, 1, first, first90, newMark]` | (차트, 날) = rxlog ∪ paid ∪ 날이 정해진 dayppl 줄(§3-4) | 차트 빈 글자 없음 |
| └ `first` | 그 환자 newMark 날(§3-4). newMark가 없거나 그보다 이른 (차트, 날)이 있으면 null | `first ≤ day` · 환자마다 하나 |
| └ `first90` | rxlog first=true이고 그날 newMark 아님 → 1 | |
| └ `newMark` | 환자마다 신규 후보 날 가운데 가장 이른 하루만 1(§3-4) | |
| `rows[chart, day, code, first]` | rxlog (차트, 날, 코드) · first는 patientDays와 같은 값 | `checkAgreement`(rows ⊂ patientDays · first 같음) |
| `codes[code, name]` | codes 명칭 → 없으면 rxlog 처방명 → rxqty 처방명칭 → 코드 그대로 | 코드 1~40자 |
| `report` | daily `[to, to−1]` · monthly `[달(to), 앞 달]` 모두 `{ok:false, period, reason:'history_unsupported'}` | `checkReport` |
| `extra.visits[chart, day, null, insurance, doctor]` | patientDays마다. insurance = paid → dayppl(§3-4 차례) → null. doctor = 그날 rxlog 진료의 글자 차례 첫째 → dayppl 진료실(§3-4 차례) → null | chart ∈ people · doctor ∈ doctors |
| `extra.people[chart, birth, area]` | visits 환자마다 한 줄. §3-4 사람 값 생년월일 `YYYYMMDD`·동네(80자 안), 없으면 null | 환자마다 한 줄 |
| `extra.doctors[code, name]` | 쓰인 진료의 이름마다 [이름, 이름] (40자 넘으면 앞 40자) | 코드 하나씩 |
| `extra.doctorDays[day, doctor, amount]` | paid total을 (날, visits.doctor)로 더함, doctor null 빼기 | doctor ∈ doctors |
| `extra.pays[chart, day, amount]` | paid total | 금액 안전 정수 |
| `extra.nonPays[chart, day, amount]` | paid noncovered(null이면 줄 없음) | chart ∈ 접수 환자 |
| `extra.sexes[chart, sex]` | visits 환자마다 | 환자마다 하나 |
| `extra.doses` · `dx` · `stays` | `[]` (caps가 '없음'으로 알림) | |

- 70만 줄 한도(`MAX_STATS_ROWS`)는 rows·patientDays·visits 어느 하나라도 넘으면 `E-UIS-MERGE-BIG`(만들기 전에 센다).
- 의사랑 '같은 날 두 번 접수'는 보이지 않아 visits = patients다.

## 5. caps와 카드 덮개

### 5-1. 셈 (`src/lib/analytics/uisCaps.ts`, 순수)
`uisCapsOf({ coverage, range, lastDay, periodName })` →
```ts
{ state: 'none' | 'part' | 'ok';            // 기간 줄 · 칸 접기
  rows: Record<FileKey, RowStatus>;          // 넣을 파일 표 상태(§6)
  missingNames: string[];                    // 기간 줄 '일부만' 이름들
  caps: UisCaps }                            // 보드
type UisCaps = { time: false; dx: false; dose: false; stay: false; receivable: false; nextRsv: false;
                 pay: boolean; rxAmount: boolean; payNote: string; rxMonths: string[] }
```
- 보는 범위 = 보드가 묻는 `BoardPeriod.range`(Worker `boardJob`이 `isInside(합친 범위, 이 범위)`로 보는 것과 같은 범위). 셈 날 = 그 범위의 `lastDay`까지 날 가운데 (가) 합친 범위 안이면 worked 날 (나) 합친 범위 밖이면 모든 날(진료했는지 모르므로 '없는 날'로 센다) = n일. 종류마다 덮은 날 ∩ 셈 날 = m(합친 범위 밖 날은 늘 0).
- 처방량 덮음: rxPeriods를 지금 `UisPeriodRow` 꼴(`updatedAt` = 주인 우선순위 차례 글)로 바꿔 지금 `tileRx(범위, rows, {covered: 합친 범위 안 덮은 날, worked}, today)`를 부른다. `ok`면 m = n, 아니면 m = n − (gap 가운데 셈 날 수). 합친 범위 밖 날은 `known.covered` 밖이라 gap에 든다.
- pay = paid m = n(n > 0) · rxAmount = `tileRx(...).ok` · rxMonths = gap 날이 든 달 `{M}월`(차례대로) · payNote = `{periodName} 일일수입통계 아래쪽 표가 없어요.`
- state: 보는 범위와 합친 범위가 겹치지 않으면 none · 보는 범위가 합친 범위 안에 다 들고(그래서 Worker 보드가 답함) 처방 기록·환자별 수납·환자 목록·날 합계·처방량 모두 m = n > 0이고 codes > 0이면 ok · 그 밖 part. 그래서 ok ⇔ Worker 보드가 답함 + 다 덮음(AC-11109.4 · AC-11111.3이 같은 조건). 예: 기본 `최근 30일`이 11월 합본과 걸치면 합친 범위 밖 날 때문에 part, 칸은 펼친 모양, 보드는 지금 의사랑 길.

### 5-2. 보드에 넣기
- `BoardSources`에 `uis: { caps: UisCaps } | null`을 더한다. 화면은 **Worker가 이 기간 보드를 답했을 때만**(합친 범위가 보는 기간을 덮음) 채우고, 아니면 null.
- `collectAll`: `notes.uisarang = clinic.emr === 'uisarang' && src.uis === null` (그래서 합친 자료가 없으면 지금 의사랑 글 그대로 — AC-11110.7) · `notes.uisCaps = src.uis?.caps ?? null`.
- `collect/summary.ts`도 같은 규칙: c91 `weekOf`(지금 213줄)·c92 `peersOf`(276줄)의 `src.clinic.emr === 'uisarang'` → `src.clinic.emr === 'uisarang' && src.uis === null`, c87 `changes`의 묶음 건너뛰기(353줄 `src.clinic.emr !== 'uisarang'`) → `src.clinic.emr !== 'uisarang' || src.uis !== null`. 그래야 합친 때 c91·c92가 비트 길로 그려지고(c92는 `!caps.pay`면 덮개가 먼저) 합친 자료가 없으면 지금 그대로다. board 안 `emr === 'uisarang'` 검사는 이 셋과 `collect/index.ts` 하나뿐이다(models는 `notes.uisarang`만 봄).
- `cardModel`(models/index.ts) 맨 앞에서 `notes.uisCaps !== null`이면 덮개 표(`models/uisCaps.ts`)를 먼저 본다. 표에 있고 조건이 맞으면 `{kind:'empty', note}`를 돌려주고 모델을 부르지 않는다. dim(거르기) 규칙보다 먼저다.

| 카드 | 조건 | note |
|---|---|---|
| c74 c25 c57 c70 c75 c76 | 늘 | `{title:'의사랑 엑셀로는 셀 수 없어요', text:'접수 시각이 의사랑 엑셀에 없어요.'}` |
| c102 | 늘 | 같은 제목 + `접수·수납 시각이 의사랑 엑셀에 없어요.` |
| c48 c49 | 늘 | 같은 제목 + `상병(아픈 곳)이 의사랑 엑셀에 없어요.` |
| c53d | 늘 | 같은 제목 + `환자마다 투여량이 의사랑 엑셀에 없어요. 처방량 합은 환자 탭 맨 위 '묶음별 처방량'에서 봐요.` |
| c11 | 늘 | 같은 제목 + `미수금으로 받은 돈이 의사랑 엑셀에 따로 없어요.` |
| c23 | 늘 | `{title:'다음 단계에서 보여요', text:'다음 예약은 의사랑 예약 현황 엑셀을 넣는 다음 단계에서 셀 수 있어요.'}` |
| c92 c14 c7 c13 c6 c80 c81 c82 c84 c56 c59 c50 c60 c98 | `!caps.pay` | `{tone:'need', title:'환자별 수납 엑셀을 넣으면 보여요', text: caps.payNote}` |
| c4 c9 c16 cRX | `!caps.rxAmount` | `{tone:'need', title:'처방량 엑셀을 넣으면 보여요', text:`처방마다 금액은 기간별처방통계에만 있어요. ${rxMonths.join('·')} 치가 없어요.`}` |

- `BoardNote`에 선택 칸 `tone?: 'need'`을 더한다. `BoardCard`는 `tone === 'need'`면 노란 상자(`warning-soft` 바탕, 제목 `warning` 색 — 시안 `.cnote.need`), 그 밖은 지금 empty 글 모양. 지금 BoardNote를 쓰는 곳은 그대로다(선택 칸).
- 갯수 시험: 시안 `C` 표의 id·상태를 시험 자료로 옮겨 89 · 11 · 1 · 77을 센다(AC-11110.5).
- 카드 아래 글: `models/revenue.ts` c10 — `notes.uisCaps !== null`이면 phrase `계좌이체는 의사랑에서 현금에 들어 있어요.` · `models/patients.ts` c20 — 같은 때 phrase `90일초진은 의사랑 '초진' 가운데 신환이 아닌 접수로 셌어요.`(지금 '옛 도우미' 글 대신).
- 처방 금액(c4 c9 c16 cRX): 의사랑은 `sales_days`에 날 단위 처방 줄이 없다. 그래서 합친 때 화면이 `RevenueInput.codes`·`monthCodes`를 `uisRevenueCodes({ rxPeriods, codeDays, range, months, coverage, today })`(`src/lib/analytics/uisCaps.ts`의 순수 함수)로 바꿔 넣는다(StatsScreen `revenueShown` 자리, 합친 때만): 보는 범위에 `tileRx`(§5-1과 같은 부름)를 해 `ok`면 고른 기간들을 지금 `sumRxCodes`로 더한 코드별 총액(한 달 줄과 그 안 하루 줄을 겹쳐 더하지 않음) · count = codeDays(날, 코드, 건수)의 범위 합 · missing false. `ok`가 아니면 codes는 빈 배열(카드는 §5-2 덮개가 노란 글로 막음). monthCodes = 12달마다 `tileRx(그 달 범위)`가 `ok`인 달만 그 달 코드별 총액 + 그 달 건수.

## 6. 화면

### 6-1. 넣을 파일 표 상태 (`src/components/stats/uismerge/rows.ts`, 순수)
| 줄 | 상태 |
|---|---|
| 처방 기록 · 환자별 수납 · 환자 목록 · 날 합계 · 처방량 | m = n > 0 `모두 있어요`(ok) · m = 0 `없어요`(none) · 그 밖 `{n}일 가운데 {m}일 있어요`(part) |
| 처방 목록 | codes > 0 `있어요 · 처방 {n}개`(ok) · 아니면 `없어요` |
| 매출 합계 | 환자별 수납 ok → `환자별 수납 합으로 채워요`(ok) · 아니면 위 첫 줄 규칙 |
| 합본 | 늘 회색 `넣으면 그 기간 파일이 모두 채워져요` |
| 다음 단계 셋 | `–` |
점: ok 초록(`positive`) · part 노랑(`warning`) · none 회색(`faint`) — 시안 `.sitem i`·`.stx i`.

### 6-2. 칸 모양
- 펼침/접힘: `uisCapsOf(...).state === 'ok'`면 접힌 모양, 아니면 펼친 모양(지금 '저장됐으면 접기'와 다름 — 시안 `full`). 처방 기록 뽑는 법은 합친 자료가 하나도 없을 때만 처음에 펼쳐 둔다(사용자가 접으면 접힌 채).
- 펼친 모양 차례: 머리(제목) → 안내 → 표 → ERP 줄 → [끌어 놓기 칸 | 합본 상자] 두 칸 → 결과 → 아직 없는 파일 → 메모리 줄 → 개인정보 줄. 접힌 모양: 머리 줄 → 확인 줄 → ERP 줄 → (펼치면 안내·표·개인정보) → 합본 상자 한 줄 → 받은 줄 → 결과 → 메모리 줄.
- 결과 줄: 지금 `UisResult`의 줄 모양(이름 · 종류 글 · 칩 · 아래 ErrorCard)을 따르되 종류 글·묶음은 `rows.ts`의 `resultRows(files, today)`가 정한다(AC-11102.2·3). 머리 n = 넣은 파일 수.
- 표 칸 너비는 시안 `colgroup` 30% · 34% · 24% · 12%. 넓이가 모자라면 표 칸만 옆으로 밀린다(`overflow-x-auto`).
- 복사: 화면 부품이 `navigator.clipboard.writeText(codes.join(','))`. 알림은 지금 통계 탭 `say`(토스트).
- 합본 받기: `saveFile`(`src/components/patients/saveFile.ts`)을 그대로 가져다 쓴다(옮기지 않음).

### 6-3. 기간 줄
`PeriodLine`에 선택 prop `status?: StatusItem | null`을 더해 칩 자리 뒤에 `ToneIcon` + `<b>{name}</b> {main}<span>{rest}</span>`로 그린다. 의사랑이면 StatsScreen이 `loadedAt={null}`(비트 칩 없음)과 `status={uisMergeItem(...)}`(`tabs/statsTabs.ts`에 더함)을 준다. 시안의 '저장된 숫자' 항목은 지금 PeriodLine에 없고 이 기능에서 만들지 않는다.

### 6-4. StatsScreen 잇기
- 의사랑이면 지금 `uisUploadSlot`(옛 `UisUpload`) 자리에 `UisMergeBox`. 대시보드(`LiveDashboard`)는 그대로 옛 칸.
- `useBoardSources`: 새 입력 `uis`(합친 때 caps, 아니면 null)를 `BoardSources.uis`로 넘긴다.
- `useUisMerge`: 요청 · 저장 · 상태(`idle | reading | done | error`) · coverage · codes · mergedAt · rxPeriods · codeDays · hapbon 받기. 합치기가 끝나면 `setLoads(n + 1)` · `setLoadedAt(nowHm)` · `setLoadedOn(today)`(주사치료 현황 입력 `injCard`가 `loads > 0 && loadedOn !== null`을 봄 — StatsScreen 456줄) · 저장 뒤 저장 숫자 다시 읽기(지금 의사랑 칸과 같음).
- 비트 쪽 문 열기: `snapBit`·스냅숏 저장·비트 칩은 의사랑이면 계속 꺼짐. 보드·sections·split·injWeek ask는 `loads > 0`이면 의사랑도 돈다. 주사치료 현황 문 `!uis` → `!uis || merged`(merged = 이 창 합친 범위가 보는 달을 덮음).
- 빈 화면 글 `UIS_EMPTY_BODY` → `위 칸에 의사랑 엑셀을 넣으면 숫자가 채워져요.`(`src/components/stats/uisarang/texts.ts`).

## 7. 의사랑 합본 모양 (`src/lib/parsers/uisarang/hapbon/`)

파일 이름 `의사랑합본_YYYYMMDD-YYYYMMDD.xlsx`(합친 범위, 날짜만). 쓰기는 `XLSX.utils.book_new` · `aoa_to_sheet` → `XLSX.write(book, {type:'array', bookType:'xlsx'})`(지금 `lib/patients/excel.ts`와 같음). 글자 칸은 모두 `{t:'s', v, z:'@'}`, 숫자 칸은 `{t:'n', v}`, 빈 칸은 칸 없음. 장 차례 고정:

| 장 | 머리 줄(차례 그대로) | 한 줄 = | 쓰기 | 다시 읽기 |
|---|---|---|---|---|
| 1 `환자별 소모 통계` | 1줄 `환자별 소모 통계` · 2줄 `기간: YYYY-MM-DD ~ YYYY-MM-DD` · 3줄 빈 줄 · 4줄 비트 23칸(아래 §7-1) | rxlog (차트, 날, 코드) | 차트·날·코드 차례 | 처방코드·처방명칭·차트번호·처방일자·주치의·초재진구분만 → rxlog(`신환`·`30 초진` → first 참, `재진` → 거짓, 빈칸 → null) |
| 2 `내원` | 차트번호 · 내원일 · 보험구분 · 진료의 · 신환 · 90일초진 · 총진료비 · 급여총액 · 청구액 · 본인부담금 · 비급여 · 진료수납액 · 현금 · 카드 · 현금영수증 · 처방 기록 있음 | patientDays (차트, 날) | 보험구분·진료의 = visits 값(§4). 신환 = newMark, 90일초진 = first90, 처방 기록 있음 = 그 날 rxlog 줄 있음, 모두 `1`/`0`. 돈 칸은 paid가 없던 (차트, 날)이면 빈칸 | 돈 칸이 있으면 → paid 줄(보험구분 포함). 환자 목록 덩어리(7장) 안 날의 줄은 → 그 덩어리의 날이 정해진 PersonRow(보험구분 · 진료실 = 진료의 · 신규 = 신환 `1`) |
| 3 `환자` | 차트번호 · 생년월일 · 성별 · 동네 · 처음 온 날 | 환자 | 생년월일 `YYYY-MM-DD`, 성별 `M`/`F`, 처음 온 날 = first(모르면 빈칸, 사람이 보는 칸) | 생년월일·성별·동네 → 그 합본 환자 목록 덩어리들의 사람 값. 처음 온 날은 읽지 않는다(2장 신환에서 다시 나옴) |
| 4 `처방 목록` | 사용자코드 · 청구코드 · 명칭 · 구분 · 단가 · 급비 | 코드 | 없는 칸은 빈칸 | → codes |
| 5 `날 합계` | 날짜 · 인원수 · 신규환자 · 보험구분 · 총진료비 · 급여총액 · 청구액 · 진료수납액 · 본인부담금 · 비급여 · 현금 · 카드 · 현금영수증 · 출처 | 날(1단계는 보험구분 `합계` 한 줄) | 인원수·신규 = 날 합계(없으면 매출 합계 인원계, 그것도 없으면 빈칸). 돈 = 매출 합계면 출처 `위쪽 표`, 없고 paid가 그날을 덮으면 그 합·출처 `환자별 수납 합`, 둘 다 없으면 빈칸 | daysum 덮은 날의 인원수·신규 → daysum · 출처 `위쪽 표` 줄 → paysum(맞춤 규칙 §8 다시 적용) · `환자별 수납 합` 줄은 읽지 않음(2장으로 다시 만듦) · 보험구분이 `합계`가 아닌 줄은 건너뜀 |
| 6 `처방량` | 시작 · 끝 · 코드 · 청구코드 · 처방명칭 · 총투여량 · 총액 | (기간, 코드) | 기간마다 끝에 코드 빈칸 · 처방명칭 `합계` · 총액 = payload.total 줄(total이 null이면 없음) | → RxPeriod(`validateUisRxPayload`) |
| 7 `합본 정보` | A1 `의사랑 합본` · A2 `판` B2 `1` · A3 `기간` B3 시작 C3 끝 · A4 `만든 때` B4 `YYYY-MM-DD HH:MM` · A6 `종류` B6 `시작` C6 `끝` · 7줄부터 단위 한 줄씩: 날 종류(`처방 기록`·`환자별 수납`·`날 합계`·`매출 합계`)는 이어진 덮은 날 덩어리마다, `환자 목록`·`처방량`은 기간 덩어리마다(겹쳐도 그대로 한 줄씩) | — | 주인 순서대로 | 판 ≠ 1 → E-UIS-HAP-VERSION · 날 종류 덮은 날 = 이 표 · 환자 목록·처방량 덩어리 = 이 표의 줄(환자 목록 덩어리의 날 없는 사람 값은 3장, 날 정해진 줄은 2장에서) |

- 장이 빠짐 · 머리 칸 이름/차례가 다름 · `합본 정보` A1이 다름 → `E-UIS-HAP-SHEET`. 값 못 읽음 → `E-UIS-ROW`(그 장 빈 줄 뺀 줄 번호).
- 여러 장 읽기: `readGrid`는 첫 장만 읽으므로 `hapbon/book.ts`의 `readSheets(bytes)`가 같은 한도(50MB · 장마다 100만 줄, `common.ts` 상수)로 장 이름 → 칸 격자를 준다. xlsx만(합본은 늘 xlsx).
- 왕복 성질(AC-11114.3): `toStatsRows(read(write(S))) = toStatsRows(S)`. 다르게 돌아오는 것은 rxlog.patient(성명, 읽지 않음)·rxlog.room·환자 목록 덩어리의 줄 모양(원본 날 없는 신규 줄 → 2장 신환 날이 정해진 줄로)뿐이고, §3-4 값(사람 값 · 보험구분 · 진료실 · newMark · first)과 StatsRowsData는 같다. 합본 하나 안에서 환자 목록 덩어리가 겹치면 사람 값은 덩어리마다 같은 3장 값을 쓴다.
- 성명: rxlog.patient가 있으면 첫 장 '성명'에 쓴다. 합본을 다시 읽은 줄은 성명이 없어 그 줄을 다음 합본에 쓸 때 성명 칸이 빈다(위험 표).

### 7-1. 첫 장 23칸 (`fixtures/make-fake-fixtures.ts` `BIT_HEADER` 차례)
| # | 칸 | 값 | # | 칸 | 값 |
|---|---|---|---|---|---|
| 1 | 처방코드 | rxlog 코드 | 13 | 주민번호 | 빈칸(일부러) |
| 2 | 처방명칭 | codes 명칭 → rxlog 처방명 | 14 | 전화번호 | 빈칸(일부러) |
| 3 | 유형 | codes 구분 또는 빈칸 | 15 | 휴대폰 | 빈칸(일부러) |
| 4 | 차트번호 | rxlog 차트 | 16 | 외래/입원 | `외래` |
| 5 | 성명 | rxlog 수진자명 또는 빈칸 | 17 | 원내/원외 | 빈칸 |
| 6 | 투여량 | 빈칸 | 18 | 이메일 | 빈칸(일부러) |
| 7 | 투여일수 | 빈칸 | 19 | 우편번호 | 빈칸(일부러) |
| 8 | 총투여량 | 빈칸 | 20 | 주소 | 그 환자 동네(`toRegion`) 또는 빈칸 |
| 9 | 단가 | codes 단가 또는 빈칸 | 21 | 주치의 | 그 (차트, 날) visits.doctor 또는 빈칸 |
| 10 | 금액 | 빈칸 | 22 | 초재진구분 | 그날 newMark `신환` · first90 `30 초진` · 나머지 `재진` |
| 11 | 급/비 | codes 급비 또는 빈칸 | 23 | 주상병 | 빈칸 |
| 12 | 처방일자 | 내원일 `YYYY-MM-DD` | | | |

비트 파일 길(`findHeaderRow`, 꼭 칸 여섯 처방코드·처방명칭·처방일자·차트번호·초재진구분·주소, `기간:` 줄)로 읽히고 `E-PARSE-RRN`에 걸리지 않는다(주소가 빈 줄은 그 파서에서 동네 없음). 맞춰 보기 시험에 쓴다(AC-11113.4).

## 8. 저장 (새 SQL 없음, `src/lib/payload/uisMerge.ts`)

`planMergeSave({ store, changed, fileOf }): UisPlan` — 지금 `UisPlan` 모양. `files`는 그 줄을 낸 이번 번 파일 차례(합본에서 나온 줄은 그 합본 파일 차례). 화면이 지금 `saveUisPlan(plan)`으로 보낸다(지금 함수·표·RLS 그대로).

| 저장 | 무엇 | 언제 |
|---|---|---|
| `stats_days`(출처 uisarang) | 날 합계 덮은 날 → `toUisDayPayload({day, patients, newPatients})`, 이어진 날 덩어리마다 `{covered, days}` 한 줄 | changed에 daysum 날이 있을 때 그 덩어리 |
| `sales_days` | 그 날 매출 줄: 매출 합계 → 그 줄 그대로 · 없고 paid가 덮으면 paid 합 → `uisRevenueRow(date, money, visits)` | changed에 paysum 또는 paid 날 |
| `uis_periods` rx | 처방량 기간 그대로(`validateUisRxPayload`) | changed에 그 기간 |
| `uis_periods` age | 환자 목록 덩어리가 덮은 날마다 그날 patientDays 환자 → 지금 나이대 셈(그날 기준 만 나이 10살 단위, 생년월일 없음 · 그날보다 늦은 생년월일은 지금처럼 열째 칸(`NO_BIRTH_AT`) → 칸 합 = 그날 환자 수, newBands = 그날 newMark 환자). 그날 환자 0명이면 줄 없음. 하루 줄 `from = to = 그 날`, `validateUisAgePayload` | changed의 나이대 날(§3-5) |

- `uisRevenueRow`는 지금 `income.ts`의 맞춤 규칙(총진료비·현금·카드가 없거나 음수거나 진료수납액 ≠ 현금+카드면 확인 못 함 · 청구+본인부담 ≠ 급여총액이면 나눔 확인 못 함 · 이체 0 · 미수 입금 0 · 신환·재진 null)을 `money.ts`로 빼낸 함수다. 일일수입통계 읽기도 그 함수를 부른다(결과 같음 — 지금 `income.test.ts` 그대로 지남). 현금은 `현금수납액`만(현금영수증은 이미 현금 안 — 지금 AC-8803.7, notes §3-4와 다름 → PC 확인 15).
- visits = 그 날 paid 차트 수.
- 저장 값에 차트번호·이름·생년월일·동네·파일 이름이 없다(시험: 계획 JSON을 가짜 값으로 훑음).

## 9. Worker 메시지 (`src/types/stats.ts`에 더함)

```ts
type StatsUisMergeRequest = { type: 'uis-merge'; streamId: string; files: (ArrayBuffer | UisReadFailure)[]; today: string; nowHm: string;
                              closeToday: boolean; groups: StatsRxGroup[]; sunap: ...; /* loadJob과 같은 opts */ }
type StatsUisHapbonRequest = { type: 'uis-hapbon'; streamId: string; nowHm: string; today: string }
// 답
| { type: 'uis-merged'; streamId: string; reply: UisMergeReply }
| { type: 'uis-hapbon-result'; streamId: string; bytes: ArrayBuffer; fileName: string } // bytes transfer
// 실패는 지금 { type: 'failed', code }
type UisMergeReply = {
  files: UisMergeFileResult[]     // 파일 차례마다: read {kind, covered | span, count?} | hapbon {from, to} | skipped {why, kind, span} | refused {code, kind, span, columns?, row?}
  notices: Array<{ file: number; kind: FileKey; days: string[] }>   // E-UIS-REPLACED
  coverage: UisCoverage           // 날짜·숫자만
  codes: string[]                 // 처방 목록 사용자코드(복사용)
  range: DateRange | null
  save: UisPlan
  rxPeriods: RxPeriod[]           // 코드별 기간 합(환자 없음)
  codeDays: Array<[string, string, number]>  // [YYYY-MM-DD, 코드, 건수]
  view: StatsLoaded               // 지금 load 답과 같은 모양
}
```
- `statsClient.ts`: `requestUisMerge(worker, req)` · `requestUisHapbon(worker, req)`(지금 `ask` 꼴, 시간 한도 30초 + 파일마다 3초 · 합본 60초).
- `createStatsHost`에 `uisMerge`·`uisHapbon`을 더하고 store를 host 안에 둔다(memory와 함께). `load`(비트)가 오면 store를 비운다 — 의사랑 의원은 비트 load를 부르지 않지만 섞이지 않게.
- 파일 100개 넘음은 화면이 보내기 전에 막는다(지금 `UIS_MAX_FILES` · `E-UIS-TOO-MANY`).

## 10. 울타리 (ADR-020, guardrails)

| 파일 | 구역 | 할 수 있는 것 |
|---|---|---|
| `src/lib/parsers/uisarang/{rxlog,paid,codes,money}.ts` · `merge/*` · `hapbon/*` | 환자 자료 구역(이미 eslint·`src/guardrails.test.ts`가 `lib/parsers/**`를 덮음) | `xlsx` · `@/lib/analytics/dates` · `@/lib/parsers/region` · 타입만 |
| `src/lib/payload/uisMerge.ts` | 구역 | 같음 |
| `src/lib/analytics/uisCaps.ts` | 구역 | 날짜·숫자 셈만 |
| `src/workers/stats/uisMerge.ts` | 구역 | 위 함수 부르기, postMessage는 `stats.worker.ts`만 |
| `src/components/stats/uismerge/*` | 화면(구역 밖) | 숫자·종류·날짜·코드·파일 이름만 받음. Supabase·브라우저 저장소 안 씀. 저장은 `useUisMerge`가 지금 `saveUisPlan`만 부름 |

- 새 폴더 `merge/`·`hapbon/`은 `src/lib/parsers/uisarang/` 아래라 구역 목록·guardrails를 넓힐 것이 없다. 시험 하나 더: guardrails 시험의 구역 파일 목록에 새 파일이 들어 있는지(지금 glob 시험이 자동으로 덮는지 확인 — 덮으면 시험 추가 없음).
- 네트워크 없음 · console 없음 · `localStorage`/`indexedDB` 없음 · 합본은 사용자가 받는 파일뿐 · 서버·Claude로 가는 것 없음 · CSP 바꿈 없음(`saveFile` 길이 이미 지남).

## 11. 오류 번호
`src/types/errors.ts` 합집합과 `src/lib/errors.ts` 표에 다섯을 더한다(글은 requirements.md 표 그대로). `UisRefuseCode`(`src/types/uisarang.ts`)에 `E-UIS-HAP-VERSION`·`E-UIS-HAP-SHEET`·`E-UIS-RXLOG-SHAPE`를 더한다(파일을 받지 않는 번호). `E-UIS-REPLACED`는 알림(받음 + 덧붙임), `E-UIS-MERGE-BIG`은 번 전체 오류(Worker `failed` code).

## 12. 위험

| 위험 | 내용 | 줄이는 법 |
|---|---|---|
| 의사랑 실제 칸 이름이 다름 | 처방 기록·환자별 수납·처방 목록 머리 칸을 경쟁사 안내·짐작으로 정함 | 역할마다 이름 후보 여럿, 모르면 `E-UIS-KIND`/`E-UIS-RXLOG-SHAPE`로 멈춤(틀린 숫자 대신). PC 확인 1·2·7 뒤 후보만 고침 |
| 환자별 수납 날 칸이 수납일 | 미수 받은 날이 섞여 내원과 어긋남 | PC 확인 2. 수납일이면 내원 없는 (차트, 날) 수납은 pays만 두고 patientDays에 넣지 않게 바꿈(그 경우 명세 고침) |
| 환자 목록이 환자마다 한 줄 | 날 칸이 없으면 newMark를 그 덩어리 안 첫 내원 날로 짐작 | §3-4 규칙(덩어리로 두고 환자마다 가장 이른 후보 하루). PC 확인 3 |
| 신환이 두 번 | 오래 안 온 환자를 의사랑이 다시 '신규'로 잡으면 비트처럼 두 번 세지 않고 이력 안 가장 이른 하루만 | 정한 규칙(차례와 상관없는 값). 숫자가 어긋나면 PC 확인 3 뒤 고침 |
| 의사랑 '초진' ≠ 비트 90일초진 | c20·first90 숫자 뜻이 다를 수 있음 | 카드 아래 글로 셈 방법을 밝힘. PC 확인 13 |
| 처방 기록에 진찰료만 받은 내원이 없음 | 처방 없는 내원은 paid·dayppl로만 patientDays가 됨 | (차트, 날) 합집합으로 보완. PC 확인 1 |
| 성명이 합본 왕복에서 빠짐 | 합본만 다시 넣은 창에서 받은 합본은 첫 장 성명이 빔 | 정한 것(성명 다시 읽지 않음)의 결과. 화면 숫자에는 영향 없음 |
| 큰 합본 | 1년 합본 30만 줄 → Worker 메모리·읽기 시간 | 70만 줄 한도 · 시간 한도 30초 + 파일마다 3초 · 합본 받기 60초 |
| 대시보드 칸과 다른 길 | 같은 엑셀이 칸마다 다르게 읽힘 | classic 모드 한 글자도 안 바꿈 + 시험. 2단계에서 대시보드도 넓힘 |
| 저장 많음 | 합본만 넣은 새 창은 모든 날을 다시 저장 | 같은 값 upsert라 숫자 같음. 지금 의사랑 저장과 같은 한 줄씩 |

## 13. 의사랑 PC에서 맞춰 볼 것 (막는 기준 아님, 다 만든 뒤 의사랑 의원 PC에서 예·아니오)
1. 처방 기록(Ctrl+F) 머리 줄 칸 이름 · 수량 칸이 있나(있으면 doses·c53d) · 진찰료만 받은 내원도 나오나 · 처방 칸에 붙일 수 있는 길이(코드 400개 넘으면 나눠 받기) · 병명 칸이 있나(있으면 dx·c48·c49) · 초/재진 칸 값.
2. 환자별 수납(일일수입통계 아래 표): 한 달 범위로 되나 · 날짜 칸이 내원일인지 수납일인지 · 칸 목록(미수 칸 있으면 c11) · 한 환자 하루 두 줄 나오나.
3. 환자 목록(내원일별 아래 표 '합계' 줄): 기간 전체가 날마다 줄인지 환자마다 한 줄인지 · 날짜 칸이 있나.
4. 진료의가 이름인지 코드인지 · 진료실 ↔ 원장님 대응.
5. 보험구분 글자(건강보험·자동차보험·의료급여·산재 철자) → 비트 보험 이름과 같은 카드 묶음이 되나.
6. 주소가 지번인지 도로명인지(도로명이면 동네 카드가 구 단위).
7. 기초자료 처방 엑셀에 구분·단가·급비 칸이 있나 · 칸 이름.
8. 접수 시각이 든 내보내기가 있나(시간대 카드 여섯·머문 시간).
9. 상병 내보내기(진료실·보험청구).
10. 미수금 받은 돈이 따로 나오는 표.
11. 차트번호가 글자 칸인지(앞 0).
12. 개인정보 다운로드 사유 창이 뜨는 표(처방 기록·환자별 수납·환자 목록).
13. 의사랑 '초진'이 비트 90일초진과 같은 뜻인지.
14. 청구코드가 `LA`로 시작하는 줄이 비트 laCodes와 같은 뜻인지(2단계 report).
15. 일일수입통계 현금수납액에 현금영수증이 이미 들어 있나(지금 AC-8803.7 가정 — notes §3-4는 더하라고 적음).
16. [처방 코드 복사] 구분자(`,`)를 특정처방병명 기록 처방 칸이 받나(줄바꿈·띄어쓰기가 맞으면 그것으로 바꿈).
17. 합본 첫 장을 실제 비트 파일 넣기 칸에 넣어 읽히나(맞춰 보기용).

## 14. 파일 지도
- 새: `src/types/uisMerge.ts` · `src/lib/parsers/uisarang/{rxlog,paid,codes,money}.ts` · `src/lib/parsers/uisarang/merge/{store,toStatsRows,batch}.ts` · `src/lib/parsers/uisarang/hapbon/{format,book,write,read}.ts` · `src/lib/payload/uisMerge.ts` · `src/lib/analytics/uisCaps.ts` · `src/workers/stats/uisMerge.ts` · `src/components/stats/uismerge/{UisMergeBox,FileTable,GuideRow,HapbonBox,MergeResult}.tsx` · `src/components/stats/uismerge/{texts,rows,useUisMerge}.ts` · `src/components/stats/board/models/uisCaps.ts` · `fixtures/make-fake-uisarang.ts`.
- 고침: `src/lib/parsers/uisarang/{kind,labels,readFile,visitPatients,income,testBooks}.ts` · `src/types/{uisarang,errors,stats,statsBoard}.ts` · `src/lib/errors.ts` · `src/workers/stats/jobs.ts` · `src/workers/stats.worker.ts` · `src/workers/statsClient.ts` · `src/components/stats/board/{collect/index.ts,collect/summary.ts,models/index.ts,models/revenue.ts,models/patients.ts,BoardCard.tsx,PeriodLine.tsx,useBoardSources.ts}` · `src/components/stats/tabs/statsTabs.ts` · `src/components/stats/StatsScreen.tsx` · `src/components/stats/uisarang/texts.ts` · `package.json`(스크립트 `fixtures:uis` 하나) · `docs/ADR.md`(ADR-074 — 합칠 때 다른 갈래와 번호 확인).
- 안 바꿈: `supabase/**` · `src/lib/storage/uisarang.ts` · `src/components/uisarang/**`(대시보드 칸) · `src/workers/{runUisarang,readUisFiles,uisarang.worker}.ts` · `helper/**` · `extension/**`.
