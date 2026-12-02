# 설계: 리비짓 엑셀을 리비짓 양식(날짜 지정) 그대로 (revisit-day)

> 바탕: `specs/patients-excel/design.md`(리비짓 칸·Worker 길). 여기에는 바뀌는 것만 적는다. 환자 자료 울타리(CLAUDE.md ADR-020)는 그대로다: 파일은 Worker 안에서 만들고 바이트만 화면이 그 PC에 내려받는다. 서버·도우미·확장·DB는 바뀌지 않는다(SQL 없음).

## 1. 흐름
```
RevisitPanel(넣을 날짜 D 하나)
  → lib/patients/revisit: revisitSource(tool, view, D, unsentOnly) → revisitRow(7칸) → 고침(화면 메모리)
  → [리비짓 양식으로 받기] post {type:'revisit-excel', ask, tool, day: D, rows: 7칸 글[]}
Worker handler.onRevisitExcel → jobs.readRevisitRows(7칸) → import('@/lib/patients/revisitExcel').buildRevisitExcel(rows)
  → {type:'excel', ask, tool:'revisit-…', ok, bytes, fileName: revisitExcelName(tool, D), count}
RevisitPanel → saveFile(bytes, fileName) → revisit-mark(v| 열쇠, 지금 그대로)
```

## 2. 인터페이스

### 2-1. `src/lib/patients/revisit.ts` (TASK-1)
```ts
export const REVISIT_COLUMNS = ['환자명', '전화번호', '주민등록번호', '차트번호', '예약시간', '진료항목', '담당자'] as const
export type RevisitColumn = (typeof REVISIT_COLUMNS)[number]
export type RevisitDefaults = { itemInjection: string; itemFollowup: string; itemRecall: string; time: string; staff: string; url: string }
export const REVISIT_DEFAULTS // { itemInjection: '주사', itemFollowup: '진료', itemRecall: '', time: '', staff: '', url: '' } (Object.freeze)
export function readRevisitDefaults(x: unknown): RevisitDefaults        // status·memo 등 모르는 칸은 버림
export function checkRevisitDefaults(d: RevisitDefaults): 'length' | 'time' | 'url' | 'private' | null
export function revisitDay(today: string): string                      // addDays(today, 1). revisitRange·RevisitRange는 없앤다
export function revisitSource(tool, view, day: string, unsentOnly: boolean): RevisitPick   // 두 겹 선언 그대로, range 대신 day
export function revisitRow(source: RevisitSource, d: RevisitDefaults, tool: RevisitTool): RevisitRow   // 7칸
export function blankRevisitRow(id: string, d: RevisitDefaults): RevisitRow                         // 예약시간·담당자만 처음 넣는 값
export function undecidedRevisitRow(u: RevisitUndecided, d: RevisitDefaults): RevisitRow           // day 인자 없앰
export function revisitCells(row: Pick<RevisitRow, 'cells'>): string[]                              // 7칸, REVISIT_COLUMNS 차례
export function revisitProblems(cells: Record<RevisitColumn, string>): RevisitColumn[]             // '환자명' 빈칸 · '예약시간' 빈칸·HH:MM 아님
export function revisitExcelName(tool: RevisitTool, day: string): string   // '리비짓_FU_{day}.xlsx' · '리비짓_정기주사_{day}.xlsx', day가 YYYY-MM-DD가 아니면 '리비짓_FU.xlsx'
export const isRevisitTime: (text: string) => boolean   // '' 또는 HH:MM(00:00~23:59). 지금 isTime을 내보냄
// 그대로: revisitMarkKey, phoneDigits, isMobile, isOffDay, ClosedInfo, revisitUrl, RevisitTool
// 없앰: nextOpenDay, revisitRange, RevisitRange
```
- 줄 고르기: F/U `plan === '예정' && next === day`, 정기 주사 `due === day`. 차례는 이름(`localeCompare('ko')`) → 줄 열쇠. `hidden`은 그날 줄 가운데 뺀 수 + 날짜 미정 가운데 뺀 수(지금과 같은 셈)
- `RevisitSource.date`는 고르기에만 쓰고 칸에는 넣지 않는다
- 이 파일은 `xlsx`·`fflate`를 불러오지 않는다(화면 묶음에 들어감)

### 2-2. `src/lib/patients/revisitExcel.ts` (새 파일, TASK-1) [환자 자료 구역 — 네트워크·console·저장소·React 없음]
```ts
export const REVISIT_EXAMPLE: readonly string[]   // ['홍길동', '000-0000-0000', '930710-1', '0001', '15:00', '일반 진료, 건강검진', '홍길동']
export const REVISIT_GUIDE: string                // 3-3의 안내 글 그대로
export function buildRevisitExcel(rows: readonly (readonly string[])[]): ArrayBuffer   // 3절 모양. 틀린 줄이면 RangeError
```
- `fflate`의 `zipSync`·`strToU8`로 xlsx 부품(XML 글)을 직접 묶는다. SheetJS(무료판)는 바탕색·글꼴·테두리를 쓰지 못해서다
- 시험은 만든 바이트를 `XLSX.read`(값·서식)와 `unzipSync`(부품 XML)로 다시 읽어 본다
- `src/lib/patients/excel.ts`의 옛 `buildRevisitExcel`·`revisitExcelName`·`PHONE_COLUMN`과 그 시험(Receptions)은 없앤다. 네 도구 [엑셀로 받기]는 그대로다

### 2-3. `src/types/patients.ts` (TASK-1)
- `{ type: 'revisit-excel'; ask: number; tool: 'followup' | 'recall'; day: string; rows: string[][] }` (`today` → `day`, 줄마다 7칸)
- `RevisitRow`·`RevisitSource`·`RevisitUndecided`·`RevisitPick`은 모양 그대로(칸은 `RevisitColumn`을 따라 7칸이 된다)

### 2-4. Worker (TASK-2)
- `src/workers/patients/jobs.ts` `readRevisitRows`: 줄마다 `REVISIT_COLUMNS.length`(7)칸 글·칸 100자·1~1,000줄(값 그대로, 주석만 7칸으로)
- `src/workers/patients/handler.ts` `onRevisitExcel`: `m.day`를 읽고(`isDay`), `import('@/lib/patients/revisitExcel')`의 `buildRevisitExcel`, 파일 이름은 `revisitExcelName(tool, day)`(`@/lib/patients/revisit`). 던지면 `E-PATIENTS-EXCEL`

### 2-5. 화면 (TASK-3)
- `RevisitPanel.tsx`
  - 넣을 날짜: `useDayField(revisitDay(today))` 하나. `넣을 날짜 <b>{dayLabel(D)}</b>` · [바꾸기](`aria-expanded`) → `DayInput label="넣을 날짜"`. 날짜(valid)가 바뀌면 `edits`·`removed`·`extras`를 비운다(`file`은 둔다)
  - 쉬는 날: `isOffDay(D, closed)`면 날짜 줄 아래 노란 줄(`rounded-control bg-warning-soft`, 굵은 `쉬는 날이에요`는 `text-warning`). 줄마다 쉬는 날 판단·`offCount`·[다음 진료일로]는 없앤다. 알림 줄은 휴대폰 아님·직접 고친 칸만
  - 설명 글(F/U·정기 주사)·PROBLEM·차례 글 셋은 requirements 글 그대로. 파일 이름은 `revisitExcelName(tool, D)`
  - 받기: `post({ type: 'revisit-excel', ask, tool, day: D, rows })`
  - 처음 넣는 값 FIELDS 여섯(진료상태·메모 없앰), `DEFAULTS_NOTE` 새 글, `REASON`에서 status 없애고 length = `진료항목·담당자는 30자까지예요.`
- `rows/RevisitTable.tsx`: 칸 7개 폭 `환자명 w-23 · 전화번호 w-32 · 주민등록번호 w-28 · 차트번호 w-24 · 예약시간 w-21 · 진료항목 w-28 · 담당자 w-21`, 표 `min-w-215`. 자리 글 주민등록번호·담당자 `비움`, 예약시간 `시간 미정`. `offDay`·`onNextOpen`·노란 칸을 없앤다(빨강 = 받기 막는 칸·휴대폰 아님, 파랑 = 고친 칸은 그대로)
- `rows/RevisitUndecided.tsx`: props `{ rows, day, onInsert(key) }`. 날짜 칸·고르던 날 상태를 없애고 설명에 `dayLabel(day)`. [넣기]는 늘 누를 수 있다
- `useRevisitSettings.ts`: 모양만 따라 바뀐다(저장은 `readRevisitDefaults`로 거른 여섯 칸 + `v:1`)

## 3. 파일 모양 (리비짓 `excel_upload_specificdate_v1.2.xlsx`를 따라 함)

### 3-1. 부품
| 부품 | 내용 |
|---|---|
| `[Content_Types].xml` | Default rels·xml, Override `/xl/workbook.xml`(sheet.main) · `/xl/worksheets/sheet1.xml` · `/xl/styles.xml` · `/xl/sharedStrings.xml` |
| `_rels/.rels` | rId1 → `xl/workbook.xml` |
| `xl/workbook.xml` | `<sheet name="Sheet1" sheetId="1" r:id="rId1"/>` |
| `xl/_rels/workbook.xml.rels` | rId1 worksheet `worksheets/sheet1.xml` · rId2 styles · rId3 sharedStrings |
| `xl/styles.xml` | 3-2 |
| `xl/sharedStrings.xml` | 모든 글(같은 글은 한 번), `<t xml:space="preserve">` |
| `xl/worksheets/sheet1.xml` | `<sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews>`, `<sheetFormatPr defaultRowHeight="15"/>`, cols(3-3), 줄 1 ~ max(13, 2+N) 모두 `ht="16.5" customHeight="1"`, `<mergeCells count="1"><mergeCell ref="H4:H13"/></mergeCells>`, `<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0" footer="0"/>` |

- 글은 XML 글자(`& < > " '`)를 바꿔 쓰고, XML에 못 쓰는 제어 글자(U+0000~U+0008·U+000B·U+000C·U+000E~U+001F)는 뺀다. 줄바꿈(U+000A)은 둔다

### 3-2. 서식(styles.xml)
- 글꼴: 0 = `<name val="Malgun Gothic"/>` 12 검정(`FF000000`, `family 3`·`charset 129`, 양식과 같은 글자), 1 = 같은 글꼴 굵게
- `cellStyleXfs` xf 하나(numFmt 0·글꼴 0·바탕 0·테두리 0)와 `cellStyles` 하나(`<cellStyle name="Normal" xfId="0" builtinId="0"/>`)를 둔다(엑셀이 만드는 파일에 늘 있는 부품)
- 바탕: 0 none · 1 gray125(규칙상 자리) · 2 살구 `FFF7CAAC` solid · 3 흰색 `FFFFFFFF` solid
- 테두리: 0 없음 · 1 위만 thin `FFAAAAAA` · 2 네 쪽 thin `FFAAAAAA`
- cellXfs(이 차례가 `s` 번호):

| s | 쓰는 곳 | numFmtId | 글꼴 | 바탕 | 테두리 | 맞춤 |
|---|---|---|---|---|---|---|
| 0 | 기본 | 0 | 0 | 0 | 0 | 세로 가운데 |
| 1 | 1번째 줄 A~G | 49(@) | 1 | 2 | 1 | 가운데·가운데 |
| 2 | A~D(2번째 줄부터) | 49(@) | 0 | 3 | 2 | 가운데·가운데 |
| 3 | E 예약시간 | 20(h:mm) | 0 | 0 | 2 | 가운데·가운데 |
| 4 | F·G | 0 | 0 | 0 | 2 | 가운데·가운데 |
| 5 | H3 `안내사항` | 49(@) | 1 | 2 | 2 | 가운데·가운데 |
| 6 | H4:H13 안내 글 | 49(@) | 0 | 2 | 2 | 왼쪽·가운데·줄바꿈 |

- 시간 칸 값: `HH:MM` → `(시×60 + 분) / 1440`(예: 15:00 → 0.625), `<c r="E3" s="3"><v>0.625</v></c>`. 빈칸 → `<c r="E3" s="3"/>`
- 글 칸: `<c r="A3" s="2" t="s"><v>{공유 글 번호}</v></c>`. 빈 글 → 값 없는 칸 `<c r="C3" s="2"/>`(서식만)
- 환자 줄 A~G는 늘 일곱 칸 모두 쓴다(값이 없어도 서식 칸). 5~13번째 줄의 H는 `s="6"` 빈 칸(합친 칸)

### 3-3. 칸 너비와 안내 글
- `<cols>`: A 14.15625 · B 14.60546875 · C 14.71875 · D 8.5390625 · E 8.5390625 · F 13.484375 · G 8.5390625 · H 87.765625 (모두 `customWidth="1"`)
- H4 안내 글(줄 끝마다 `\n`, 마지막 줄 뒤에도 `\n`):
```
1. 이 템플릿에서는 환자명, 전화번호, 주민등록번호가 필수 입력 항목입니다.
2. 전화번호는 숫자만 입력(예: 01012345678)하거나, 대시(-)를 포함한 형식(예: 010-1234-5678)으로 입력할 수 있습니다.
3. 주민등록번호는 앞 6자리와 뒷자리 첫 1자리를 입력해야 하며, 숫자만 입력(예: 9501011) 또는 대시 포함 형식(예: 950101-1) 모두 허용됩니다.
4. 차트번호는 선택 입력 항목이며, 숫자 또는 문자 모두 입력할 수 있습니다.
5. 예약시간은 선택 입력 항목으로, HH:MM 형식(예: 14:30), HHMM 형식(예: 1430)또는 오전,오후로 입력 가능합니다.
6. 진료항목은 선택 입력 항목으로, 현재 저장된 진료항목과 그대로 입력하셔야 업로드 가능합니다. (, 구분)
7. 담당자는 선택 입력 항목으로, 병원 계정에 등록된 담당자의 이름을 입력하세요. 한 명만 가능합니다.
```
- 2번째 줄 예시 E2는 시간 칸 0.625(15:00)다

## 4. 결정과 맞바꿈
- **양식 예시 줄(홍길동)과 안내 글을 둔다**: 사용자가 실제로 올린 파일이 그 줄을 둔 채였다. 리비짓이 2번째 줄을 건너뛰는지 알 수 없어, 빼면 첫 환자가 빠질 수 있다 → 양식 그대로가 안전하다
- **fflate로 직접 묶는다**: SheetJS 무료판은 바탕·글꼴·테두리를 쓰지 못한다. fflate는 이미 의존성에 있다(`package.json` 0.8.3). Worker가 부를 때만 불러온다
- **하루 파일**: 날짜 지정 양식이라 날짜 칸이 없다. 기간을 고르면 날짜가 섞여 잘못 올라갈 수 있다
- **날짜를 바꾸면 고침을 지운다**: 고친 줄·더한 줄이 다른 날 파일로 넘어가지 않게
- **주민등록번호 빈칸**: 사용자 결정. 리비짓 안내상 필수지만 사람이 넣는다(차례 글 3)

## 5. 위험
- 리비짓이 2번째 줄 예시를 건너뛰지 않으면 홍길동이 예약으로 들어간다 → 배포 뒤 첫 업로드 때 사용자가 확인(사용자에게 미리 알림). 들어가면 예시 줄만 빼면 된다(buildRevisitExcel 한 곳)
- 리비짓이 공유 글·서식을 다르게 읽을 수 있다 → 엑셀이 만드는 것과 같은 부품 모양(sharedStrings·cellXfs)을 쓴다

## 6. 문서 줄
- 없음(ADR·CLAUDE.md·plan.md 그대로. 환자 정보가 PC 밖으로 가는 길이 새로 생기지 않는다)

## 7. 시안과 다른 곳 · 기본값
| 곳 | 시안 | 명세 | 까닭 |
|---|---|---|---|
| 정기 주사 설명 | `정기 주사 다음 예정일가 고른 날인 분으로…` | `정기 주사 다음 예정일이 고른 날인 분으로…` | 시안 조사 틀림 |
| 받기 막는 칸 글 | (시안에 없음) | `환자명 · 예약시간(14:30처럼)을 확인해 주세요.` | 예약일자 칸이 없어짐 |
| 처음 넣는 값 [저장] 거절 | (시안에 없음) | length = `진료항목·담당자는 30자까지예요.`, status 까닭 없앰 | 메모·진료상태 칸이 없어짐 |
| 날짜 미정 [넣기] | 시안 그대로 | 늘 누를 수 있음 | 날짜 칸이 없어짐 |
| 받은 뒤·빈 상자 | patients-excel 글 그대로 | 그대로 | 바뀌지 않음 |
