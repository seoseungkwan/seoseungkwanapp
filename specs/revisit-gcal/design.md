# 설계: 구글 예약 명단 → 리비짓 엑셀 · 주민등록번호 930710-1 (revisit-gcal)

> 요구사항: `requirements.md`(REQ-9001~9007). 시안: `docs/mockups/revisit-gcal/index.html` + `notes.md`(2026-12-03 사용자 "좋아").
> 바탕 명세: `revisit-day`(7칸 양식 파일·넣을 날짜 하루), `revisit-top`(받기 단추 자리), `patients-excel`(리비짓 칸·`v|` 표시·'리비짓 사용'), `google-link`(예약 맞춤 ADR-053), `bit-lists`(예약·장기 미방문 비트 읽기).
> SQL·도우미·크롬 확장 새 판: **없음**(10절). 시험 자료는 모두 지어낸 값이다.

## 1. 한눈에

```
[환자 탭 · 구글 예약 명단] (리비짓 사용이 켜진 의원만)
   │ 처음 열 때 / [다시 받기]
   ├─ useGcalDay ──(이은 병원) syncNow() = 예약 탭과 같은 맞춤 한 번 ── 구글 코드(lib/gcal/client.ts, 지금 길 그대로)
   │      └─ listAppts(넣을 날짜 하루) ── Supabase calendar_appts 읽기(RLS 내 병원, 지금 예약 탭이 읽는 것과 같음)
   │      └─ 필요한 8칸만(RevisitGcalAppt[]) — 메모·구글 제목·시행자 이름 빼고
   │
   ├─ (useBitList) 장기 미방문 비트 읽기 한 번 시작 — 전화번호 찾을 자료를 넓히려고
   │
   └─ Worker  {type:'gcal-list', ask, day, appts}
          ├─ 취소 빼기 · 한 분 한 줄(차트번호 > 이름) · 가장 이른 시간 · 진료항목 · 구글 예약 글   ← lib/patients/revisitGcal.ts (순수 함수)
          ├─ 전화번호: F/U 30일 전화표 → 예약 명단 → 장기 미방문 → 정기 주사 기록 (차트번호로)
          ├─ fu: 같은 날 F/U 예정 줄과 차트번호가 같음
          └─ revisit: contact.marks의 v|g|{YYYYMMDD}|{차트번호 or #예약id}
       ← {type:'gcal-view', ask, ok, view:{day, rows, cancelled, marksLoaded}}
   │
   RevisitPanel(tool 'gcal') → 7칸 표(RevisitTable) → [리비짓 양식으로 받기]
   └─ Worker revisit-excel(tool 'gcal') → 리비짓_예약_{day}.xlsx 그 PC에 내려받기 → revisit-mark v|g|… → (views 다시 보냄) → gcal-view 다시 보냄
```

세 명단 공통: 주민등록번호 칸 = `930710-1`(상수 하나), 전화번호 빈칸이 받기를 막음, 차례 글 3·확인 글이 바뀜.

## 2. 파일 지도

| 층 | 파일 | 바뀜 |
|---|---|---|
| 모양 | `src/types/patients.ts` | `RevisitGcalAppt`·`RevisitGcalRow`·`RevisitGcalView` 새 모양, 화면→Worker `gcal-list`, Worker→화면 `gcal-view`, `revisit-excel`의 tool에 `'gcal'`, `ExcelTool`에 `'revisit-gcal'` |
| 계산(환자 자료 구역) | `src/lib/patients/revisit.ts` | `REVISIT_RRN = '930710-1'`을 모든 줄에, `revisitProblems`에 전화번호 빈칸, `RevisitTool`에 `'gcal'`, `gcalRevisitRow`, `revisitExcelName('gcal')` |
| 계산(새) | `src/lib/patients/revisitGcal.ts` | 한 분 한 줄 묶기·구글 예약 글·줄 열쇠·전화번호 찾기·F/U 겹침·`gcal-list` 줄 검사 |
| 계산 | `src/lib/patients/followup.ts` | private `chartKeys`를 export(앞자리 0 같은 차트) — 몸은 그대로 |
| Worker | `src/workers/patients/handler.ts`·`jobs.ts` | `gcal-list` 받기·다시 보내기, `revisit-excel` gcal, `knownKey`·`pruneMarks`의 `v|g|` |
| 화면 | `src/components/patients/RevisitPanel.tsx` | `tool:'gcal'` 갈래(설명·[닫기] 없음·취소 수·자리 글·알림 줄·처음 넣는 값 안내 끝 글·읽는 중/실패 몸통·`onDayChange`), 세 칸 공통 글 |
| 화면(rows) | `src/components/patients/rows/RevisitTable.tsx` | `F/U에도 있음` 칩, `번호 못 찾음`, 차트번호 자리 글 prop, 주민등록번호 자리 글 없앰 |
| 화면(새) | `src/components/patients/useGcalDay.ts` | 구글 받기 + 그날 예약 줄 읽기 + 받은 때 글 |
| 화면(새) | `src/components/patients/GcalTool.tsx` | 도구 몸통: 머리 오른쪽(받은 때·[다시 받기]), 받기 실패 줄, Worker에 묻기·답 듣기, RevisitPanel |
| 화면 | `tools.ts`·`PatientsEntry.tsx`·`PatientsScreen.tsx`·`useBitList.ts`·`usePatientsWorker.ts` | 도구 `gcal`, 리비짓 설정을 입구에서 한 번 읽기, 도구 자리·읽는 중·오류, gcal → 장기 미방문 읽기, 메시지 통과 |

## 3. 자료 흐름

### 3-1. 구글 받기와 그날 예약 읽기 (`useGcalDay`, components/patients — 울타리 밖 화면 층)

```ts
export type GcalDayState = {
  phase: 'loading' | 'ready' | 'failed'
  /** 넣을 날짜 하루의 예약 8칸. ready일 때만 */
  appts: RevisitGcalAppt[] | null
  /** 읽은 줄의 날짜(넣을 날짜를 바꾼 직후에는 다르다) */
  day: string | null
  linked: boolean
  /** 받은 때(ISO). 받기 성공이면 syncNow의 at, 실패·잇지 않음이면 맞춤 상태 lastOkAt */
  pulledAt: string | null
  /** 마지막 받기가 실패했으면 번호(모르면 'E-GCAL-REACH'), 아니면 null */
  pullCode: string | null
  pulling: boolean
  retry(): void
}
export function useGcalDay(day: string): GcalDayState
export function pulledText(iso: string): string // '12월 2일 (수) 14:05에 구글에서 받았어요'
```

- 처음(마운트) · `retry()`: `getGcalStatus().linked`이면 `await syncNow()` → `listAppts(supabaseBrowser(), day, day)`. 잇지 않았으면 읽기만.
- `day`가 바뀜: 읽기만(구글은 부르지 않음, AC-9002.5).
- `subscribeGcalStatus`: 마운트 뒤 처음으로 `linked`가 참이 되고 아직 받지 않았으면 한 번 받고 다시 읽는다(페이지를 막 열어 맞춤이 아직 상태를 안 읽었을 때, AC-9002.4).
- 차례 번호(turn)로 앞 날짜·앞 받기의 늦은 답을 버린다.
- `syncNow()`가 `{ok:false, code:null}`이면(맞춤이 아직 안 돎) 번호를 `E-GCAL-REACH`로 본다. 그래도 읽기는 한다(AC-9002.3).
- `listAppts`가 던지면 `phase:'failed'`. 글은 예약 탭의 읽기 실패 글을 쓰고 서버 오류 글은 보이지 않는다.
- 8칸으로 줄이기: `{id, start, len, name, chart, kindName, staffMark, cancelled: status === 'cancel'}`. `memo`·`gTitle`·`staffName`·도착(`auto`)·구글 칸은 이 훅 밖으로 나가지 않는다. 하루 종일 줄(`listAllDay`)은 부르지 않는다.
- `pulledText`: `todayInKorea(new Date(iso))` + `dayLabel`(periods.ts) + Asia/Seoul `HH:MM`(h23). `useBitList.readAtText`와 같은 `Intl.DateTimeFormat` 방식이라 PC 시간대와 상관없다.

왜 `syncNow`인가: 예약 탭 [지금 맞추기]와 같은 함수라 받기 규칙(지움 → 취소 표시, 고친 시간 등)이 예약 탭과 똑같고, 새 구글 부르기 길(fetch)을 만들지 않는다(ADR-053 울타리 그대로). 받는 김에 못 보낸 것을 보내는 것도 예약 탭과 같다.

### 3-2. Worker: `gcal-list` → `gcal-view`

```ts
// types/patients.ts
export type RevisitGcalAppt = { id: string; start: number; len: number; name: string; chart: string | null; kindName: string; staffMark: string | null; cancelled: boolean }
export type RevisitGcalRow = {
  key: string          // g|{YYYYMMDD}|{차트번호} · g|{YYYYMMDD}|#{가장 이른 예약 id}
  name: string
  chart: string        // 없으면 ''
  phone: string        // 찾은 번호 글(없으면 '')
  time: string         // HH:MM
  items: string        // '도수, 충격파'
  note: string         // '10:00 도수 50분 (김) · 10:30 충격파 20분 (박)'
  fu: boolean
  revisit: boolean
}
export type RevisitGcalView = { day: string; rows: RevisitGcalRow[]; cancelled: number; marksLoaded: boolean }

// PatientsScreenMessage += { type: 'gcal-list'; ask: number; day: string; appts: RevisitGcalAppt[] }
// PatientsWorkerMessage += { type: 'gcal-view'; ask: number; ok: true; view: RevisitGcalView } | { type: 'gcal-view'; ask: number; ok: false; code: string }
```

`src/lib/patients/revisitGcal.ts`(순수, 환자 자료 구역 규칙 아래):

```ts
export const GCAL_MAX_APPTS = 2000
export function readGcalAppts(x: unknown): RevisitGcalAppt[] | null          // AC-9007.1 모양 검사
export function gcalGroups(appts: readonly RevisitGcalAppt[], day: string): { groups: GcalGroup[]; cancelled: number }
export function gcalNote(appt: RevisitGcalAppt): string                       // '{HH:MM} {종류}{ N분}{ (표시)}'
export type GcalPhoneSources = {
  followup: Readonly<Record<string, string>>                                  // followupPhones 결과
  reservations: readonly { chart: string | null; phone: string }[]
  lapsed: readonly { chart: string; phone: string }[]
  recall: readonly { chart: string; date: string; phone: string }[]           // 늦은 날짜 먼저로 정렬해 씀
}
export function gcalPhoneBook(sources: GcalPhoneSources): (chart: string) => string
export function gcalFuCharts(view: Pick<FollowupView, 'rows'> | null, day: string): Set<string>  // chartKeys로 펼친 차트
export function buildGcalView(input: { day: string; appts: readonly RevisitGcalAppt[]; phoneOf(chart: string): string; fu: Set<string>; marks: Marks | null }): RevisitGcalView
```

- **묶기**: 취소 줄은 세고 뺀다. 열쇠는 `chart.trim()`이 있으면 `c|{차트}`, 없고 `name.trim()`이 있으면 `n|{이름}`, 둘 다 없으면 `#{id}`(예약마다 한 줄). 같은 차트에 이름이 달라도 한 분(차트가 기준).
- **한 줄**: 예약을 `start` → `id` 차례로 놓고 첫 예약의 이름, 첫 `start`의 `HH:MM`, 종류 이름(앞뒤 빈칸 뺌·빈 것 뺌)을 처음 나온 차례로 겹침 없이 `, `, 예약마다 `gcalNote`를 ` · `.
- **`gcalNote`**: 예약 탭 칸 글(`components/calendar/rows/parts.tsx kindBits`)과 같은 겹침 규칙을 lib 안에 다시 적는다(rows 파일을 환자 자료 구역에서 부를 수 없음): `staffMark`가 null이거나 종류 이름이 `(표시)`로 끝나면 표시 없음, 종류 이름 안의 `(\d+)\s*분` 가운데 예약 길이가 있으면 길이 없음.
- **차례**: 예약시간 → 환자명(`localeCompare` 'ko') → 줄 열쇠.
- **줄 열쇠**: `g|{day의 YYYYMMDD}|{차트번호}`(trim) 또는 `g|{YYYYMMDD}|#{첫 예약 id}`. 이름은 넣지 않는다(이름이 열쇠를 타고 저장에 남지 않게 — 차트번호·예약 id는 지금 `f|`·`s|` 열쇠와 같은 수준).
- **전화번호(`gcalPhoneBook`)**: 네 자료를 차례대로 보며 각 자료 안에서 `chartKeys`(앞자리 0 뗀 값 포함)로 처음 맞는 줄의 전화 글을 모은다 → 그 글들을 차례대로 `phoneTokens`로 나눠 처음 나온 휴대폰(`isMobile`), 없으면 처음 나온 번호(`number` 글). 아무것도 없으면 `''`. 정기 주사 기록은 날짜가 늦은 것부터(같은 차트의 옛 번호보다 새 번호).
- **fu**: F/U 보기 모양의 `plan === '예정' && next === day` 줄 차트번호를 `chartKeys`로 펼친 집합에 이 줄 차트(`chartKeys`) 하나라도 있으면 참. 표시(`revisit`)·고르기와 상관없다.
- **revisit**: `marks`가 있고 `marks['v|' + key]`가 있으면 참. `marks`가 null(저장 못 읽음)이면 모두 거짓, `marksLoaded` 거짓.

`handler.ts`:

- 상태 둘을 더한다: `followupPhoneTable`(runBuild에서 `makeFollowup(...).phones`, 새 읽기마다 바뀜), `lastGcal: { ask, day, appts } | null`, `gcalKeys: Set<string>`(이 Worker가 만든 줄 열쇠).
- `onGcalList(m)`: `isAsk` 아니면 답 없음. `isDay(day)`·`readGcalAppts(appts)` 실패 → `{ok:false, code:'E-BRIDGE-REJECTED'}`. 아니면 `lastGcal`을 바꾸고 `postGcal()`.
- `postGcal()`: `buildGcalView`를 try로 감싸 던지면 `E-BRIDGE-BAD-REPLY`. 만든 줄 열쇠를 `gcalKeys`에 더한다. 전화 자료는 `followupPhoneTable` · `lists.reservations?.data.rows` · `lists.lapsed?.data.rows` · `store?.recall.records`(saveState와 상관없이 메모리에 있는 것), fu는 `views.followup`, marks는 `saveState === 'loaded' ? store.marks : null`.
- `postViews()`와 `postList()` 끝에서 `if (lastGcal) postGcal()`(AC-9007.5). 그래서 `v|g|` 표시 저장(settle → postViews), 저장 다시 읽기(stored/reload), F/U 다시 읽기(build), 비트 명단 읽기(list-view) 뒤에 줄이 새 값으로 다시 온다. 화면은 같은 ask라 받아 쓴다.
- `gcal-list`는 build·저장 줄(queue)을 기다리지 않는다: 메모리 값으로 바로 만든다(빠른 답, 늦게 바뀌면 위 다시 보내기가 고친다).
- `knownKey(key)`: `v|g|` 뒤가 `gcalKeys`에 있으면 참. 넣을 날짜를 바꾼 뒤 앞 날짜 줄의 [넣음 표시 지우기]도 그 열쇠를 이 Worker가 만들었으므로 받는다(AC-9007.3).
- `onRevisitExcel`: tool `'gcal'`을 받고 답 tool은 `'revisit-gcal'`, 파일 이름 `revisitExcelName('gcal', day)`. 파일 만들기(`buildRevisitExcel`)는 그대로.

`jobs.ts` `pruneMarks`: `v|g|{YYYYMMDD}|…`의 날이 `addDays(today, -31)`보다 앞이면 지운다(예약 명단 `s|`와 같은 31일, `RESERVATION_MARK_DAYS`). 날짜 모양이 아니면 남긴다(모르는 것을 지우지 않는다). `v|f|`·`v|r|` 규칙과 다른 열쇠는 그대로.

### 3-3. 화면 받기와 표시 (RevisitPanel)

```ts
type Source =
  | { tool: 'followup'; view: FollowupView }
  | { tool: 'recall'; view: RecallView }
  | { tool: 'gcal'; view: RevisitGcalView | null; state: 'loading' | 'ready' | 'failed'; onRetry(): void }
// 새 prop: onDayChange?(day: string): void — 넣을 날짜가 바뀌면(날짜일 때만) 부른다
```

- gcal 줄: `view.day === day`일 때만 `view.rows`로 만들고, 아니면 읽는 중(AC-9005.9). `unsentOnly`이면 `revisit` 줄을 빼고 `hidden`을 센다(F/U와 같은 `이미 넣은 N명은 뺐어요`).
- `gcalRevisitRow(row, d)`: 환자명·`phoneDigits(phone)`·`REVISIT_RRN`·차트번호·`time`·`items`·`d.doctor`. id·key = `row.key`, note = `row.note`. RevisitRow에 `fu?: boolean`·`missed?: boolean`(Worker가 번호를 못 찾음 = `phone === ''`)을 더한다(F/U·정기 주사 줄은 없음 = 거짓).
- 표 줄: `phoneMissing = row.missed && phoneDigits(cells.전화번호) === ''`, `notMobile = !phoneMissing && !isMobile(cells.전화번호)`. 문제 칸(`revisitProblems`)에 전화번호 빈칸이 들어가므로 빨간 칸·받기 막기는 세 칸 같다. 아래 글만 `번호 못 찾음`/`휴대폰 아님`으로 다르다.
- 알림 줄 수: `bad = notMobile 수`, `missing = phoneMissing 수`, `fuAny = fu 줄 있음`. 셋 중 하나라도 있으면 그린다.
- 받기: `revisit-excel {tool:'gcal', day, rows}` → 답 `tool === 'revisit-gcal'` → `saveFile` → `revisit-mark`(key 있는 줄만 `v|g|…`). 받은 뒤 상자·다시 받기·지우기는 F/U와 같은 코드.
- 세 칸 공통 글은 상수만 바꾼다: `PROBLEM`, 차례 글 3. gcal만: 설명, 노트 머리 `구글 예약`, 차트번호 자리 글 `신환`, 처음 넣는 값 안내 끝 글, [닫기] 없음.

## 4. 결정과 까닭

### 4-1. 도구는 '리비짓 사용'이 켜진 의원만 · 설정 읽기를 입구로 올림
- 까닭: patients-excel이 리비짓 단추를 켠 의원에만 보이게 정했다(AC-9603.1). 구글 예약 명단은 리비짓 파일만 만드는 도구라 꺼진 의원에서는 빈 도구다. 데스크 계정은 `revisit_settings`를 못 읽어(원장만) enabled가 거짓 → 데스크에는 보이지 않는다. 리비짓 칸이 지금도 원장만 쓰는 것과 같다.
- 도구 줄(`PatientsEntry`)이 설정을 알아야 해서 `useRevisitSettings()`를 `PatientsScreen`에서 `PatientsEntry`로 올리고 prop(`revisitSettings`)으로 내린다. 읽기는 여전히 들어올 때 한 번(AC-9603.x의 "한 번" 그대로). 비트 PC에 잇지 않은 상태에서도 읽는다(도구 줄을 그려야 하므로) — 설정 한 줄 읽기라 환자 값이 없다.
- `?tool=gcal`인데 켜져 있지 않으면 F/U로 그린다(읽는 중 포함). 다른 고른 값 모양(모르는 값 → F/U)과 같은 갈래다. 주소를 직접 친 원장은 설정을 읽은 뒤 구글 예약 명단으로 바뀐다.
- 버린 길: (가) 늘 보이기 — 꺼진 의원·데스크에 쓸 수 없는 도구가 생김. (나) 두 곳에서 따로 읽기 — 같은 줄을 두 번 읽고 값이 어긋날 수 있음.

### 4-2. 전화번호는 웹만으로(도우미 새 판 없음)
- 구글 예약(calendar_appts)에는 전화가 없다(ADR-030, 서버에 전화를 두지 않는다). 그래서 이 PC Worker가 이미 받은 비트 자료에서 차트번호로 찾는다. 서버·구글로 전화가 가지 않는다.
- 자료와 범위:
  | 차례 | 자료 | 범위 | 언제 있음 |
  |---|---|---|---|
  | ① | F/U 읽기의 처방 표 전화(`followupPhones`) | 최근 30일 진료, 번호가 하나인 차트 | 환자 탭에 들어오면 늘 |
  | ② | 예약 문자 명단(`lists.reservations`) | 비트 예약 오늘−30일 ~ +14일 | 그 도구를 열었을 때 |
  | ③ | 장기 미방문 명단(`lists.lapsed`) | 24달 전 ~ 1달 전, 두 번 이상 온 분 | **구글 예약 명단을 처음 열 때 함께 읽음** |
  | ④ | 정기 주사 기록(`store.recall.records`) | 최대 36달 주사 기록 | 들어오면 늘(저장) |
- 남는 빈틈: 30일보다 전에 한 번만 온 분, 2년보다 오래된 분(주사 기록 없음), 처방 표에 번호가 둘 이상인 최근 환자(①에서 빠지고 ②~④에도 없을 때), 신환(차트번호 없음). 이들은 빨간 `번호 못 찾음` 칸이라 사람이 넣거나 줄을 뺀다(받기가 막혀 빈 번호로 리비짓에 가지 않는다).
- 장기 미방문을 기다리지 않는다(2판, AC-9004.5): 처음에는 몇 초면 끝난다고 보고 한 번 기다렸으나, 2026-12-03 의원 PC에서 장기 미방문 SQL(모든 지난 접수를 묶음)이 3분 넘게 걸려 표가 `예약을 불러오는 중이에요`에 머물렀다. 이제 예약 줄을 읽으면 바로 묻고, 장기 미방문이 끝나면 Worker가 같은 ask로 다시 보내 번호가 채워진다(고친 칸은 열쇠별로 남아 바뀌지 않음). 그동안 머리 아래 `오래 안 오신 분의 번호를 비트에서 더 찾고 있어요(몇 분 걸릴 수 있어요). 찾으면 빨간 칸이 저절로 채워져요.` 한 줄(AC-9005.10). 도우미가 낮으면(장기 미방문 0.5.0 전) 기다리지 않는다.
- 버린 길(필요하면 다음 판): 도우미에 `contact.targets` 새 kind(예: `phones` — 마지막 내원 1,100일 안의 모든 차트 → 전화)를 더하면 한 번 온 분도 찾는다. 그러려면 도우미 0.18.0 판·`*_HELPER` 상수·의원 PC 설치가 필요하다(확장은 명령 이름만 보므로 새 판 없음). 사용자 지시("웹만으로 되면 웹만")와 설치 부담 때문에 이번에는 하지 않는다. 실제 의원에서 `번호 못 찾음`이 많으면 그때 꺼낸다.

### 4-3. 표시 열쇠 `v|g|{YYYYMMDD}|{차트 or #id}` · 31일 뒤 지움
- '리비짓에 넣음'은 하루 예약에 붙는 표시라 날짜를 열쇠에 넣는다(내일 넣은 분이 다음 주 예약에서 빠지면 안 된다). 같은 날 같은 분은 차트번호 하나라 예약을 더하거나 시간을 바꿔도 표시가 유지된다.
- 차트번호 없는 줄은 이름 대신 첫 예약 id(구글 예약 uuid)를 쓴다 — 저장(contact.dat, 이 PC 암호화)에 이름을 남기지 않는다. 그 분이 먼저 예약을 지우면 열쇠가 바뀌어 다시 나오는데, 빼는 것보다 다시 보이는 쪽이 안전하다.
- `knownKey`가 v|g|를 받는 조건을 "이 Worker가 만든 열쇠"로 둔다: 화면이 아무 글자를 저장에 넣지 못하게(지금 `v|f|`·`v|r|`가 보기 모양의 열쇠만 받는 것과 같은 생각).
- 31일 뒤 지우기: 지난 예약 표시는 다시 쓸 일이 없고 저장이 끝없이 커지지 않게. 예약 명단 `s|`와 같은 날 수다.

### 4-4. 주민등록번호 `930710-1`은 상수 하나, 세 칸 모두
- 사용자 결정(2026-12-03): 실제 앞자리 말고 리비짓 양식 예시 값. `REVISIT_RRN`을 `cellsOf`가 모든 줄(명단 · 날짜 미정 · 줄 더하기)에 넣으므로 세 도구가 따로 고칠 곳이 없다. 처음 값이라 파란 칸이 아니고 고칠 수 있다.
- 비트 주민번호는 읽지 않는다: 리비짓 넣기(ADR-057)는 도우미가 리비짓으로 바로 보내는 길이고, 웹앱 화면·Worker에 주민번호를 들이는 새 길을 만들지 않는다.
- 위험(사용자 확인 필요, 9절): 리비짓이 엑셀의 주민번호로 생일·성별을 고칠 수 있다.

### 4-5. 전화번호 빈칸이 받기를 막음(세 칸)
- 리비짓 카톡은 전화로 간다. 빈 번호 줄은 리비짓에 올라가도 카톡이 못 가므로 받기 전에 막는다(사용자 승인 시안). 지금까지 F/U·정기 주사의 빈 전화는 `휴대폰 아님` 알림만이었다(RecallTool 시험의 '번호 없음' 줄은 이제 막는 줄이 된다).

### 4-6. 구글에서 받는 것은 맞춤 엔진에 맡김
- 이 기능은 구글을 직접 부르지 않는다. `syncNow`(예약 탭 [지금 맞추기]와 같음)로 맞춘 뒤 DB 줄을 읽는다. 그래서 구글 코드 길·비밀 글자·CSP가 그대로다. 받기가 실패해도 이미 예약 탭에 있는 줄로 만들 수 있어 리비짓 넣기가 막히지 않는다(AC-9002.3).
- 잇지 않은 병원도 예약 탭에 직접 넣은 예약으로 쓸 수 있게 막지 않는다(AC-9002.4). 도구 이름은 '구글 예약 명단'이지만 자료는 예약 탭이다.

## 5. 화면 상태 표 (구글 예약 명단)

| 상태 | 머리 아래 | 리비짓 칸 몸통 |
|---|---|---|
| 비트 PC 잇지 않음·연결 확인 중 | 다른 명단 도구와 같은 화면(머리만 구글 예약 명단) | 없음 |
| F/U 읽는 중 | F/U 읽는 중 줄(진행 n/m) | 없음 |
| F/U 읽기 오류 | 오류 카드 + [다시 불러오기] | 없음 |
| 받기·읽기·Worker 답 기다림 | (받기 실패 줄이 있으면 그것) | 넣을 날짜 줄 + `예약을 불러오는 중이에요` |
| 예약 줄 읽기 실패 / Worker 거절 | 〃 | 넣을 날짜 줄 + 실패 상자 [다시 불러오기] |
| 줄 있음 | 〃 | revisit-top 그대로(넣을 날짜 · 체크 · 뺀 수 · 취소 수 · 받기 단추 / N줄 · 확인 글 · 차례 글 · 알림 줄 · 표 · [줄 더하기] · 처음 넣는 값) |
| 줄 없음 / 다 넣음 | 〃 | 지금 빈 상자 · 받은 뒤 상자 그대로 |

머리 오른쪽: 이은 병원 받기 성공 → `{때}에 구글에서 받았어요` + [다시 받기]; 실패 → 마지막 성공 때 글(없으면 없음) + [다시 받기] + 머리 아래 실패 줄; 잇지 않음 → `구글 캘린더와 잇지 않아 예약 탭 예약으로 만들었어요` + [다시 받기]; 받는 중 → 앞 글 그대로 + [다시 받기] `aria-disabled`·`aria-busy`.

## 6. 화면 붙이기 (PatientsEntry · PatientsScreen · GcalTool)

- `tools.ts`: `PatientsTool`에 `'gcal'`, `PATIENTS_TOOLS`의 예약 문자 명단 뒤에 `{ id: 'gcal', label: '구글 예약 명단', icon: 'cal' }`. `toolFrom('gcal')`은 `'gcal'`.
- `PatientsEntry`: `const revisitSettings = useRevisitSettings()`, `gcalOn = state === 'ready' && enabled`, 그릴 도구 `shown = tool === 'gcal' && !gcalOn ? 'followup' : tool`, 도구 줄 항목은 `gcalOn`이 아니면 gcal을 뺀다. `Connected`·`PatientsScreen`에 `shown`과 `revisitSettings`를 넘긴다.
- `PatientsScreen`: 새 prop `revisitSettings`(지금 안에서 부르던 훅 대신). `LIST_HEAD.gcal`. `gcalOpened`(처음 gcal을 고르면 참, 그 뒤로 숨기기만). `gcalOn && gcalOpened && followup`이면 `<ToolSlot tool="gcal" hidden={tool !== 'gcal'}><GcalTool …/></ToolSlot>`. `ToolState`의 gcal: F/U 읽는 중 → `LoadingView`(머리 gcal, 진행은 F/U), F/U 오류 → `ErrorView`(머리 gcal). `LoadingView`·`ErrorView`는 머리 도구와 진행 도구를 따로 받게 한다.
- `useBitList`: 지금 도구가 `'gcal'`이면 장기 미방문을 처음 열 때처럼 한 번 읽는다(`started.lapsed`를 함께 씀 — 장기 미방문 도구를 나중에 열어도 다시 읽지 않는다). 장기 미방문 도구 자리는 숨긴 채 생긴다(지금 다른 도구로 갔다 온 것과 같음).
- `GcalTool` props: `{ followup: FollowupView; today: string; lapsedSettled: boolean; storeCode?: string | null; active: boolean; post; listen; reload; head(right: ReactNode): ReactNode; revisit: { settings; closed } }`. 안에서 `day`(처음 `revisitDay(today)`)·`useGcalDay(day)`·ask 차례를 갖고, `lapsedSettled && gcal.phase === 'ready' && gcal.day === day`가 되거나 appts가 바뀌면 새 ask로 `gcal-list`를 보낸다. `gcal-view`는 마지막 ask만 쓴다.
- `usePatientsWorker`: `ToolRequest`에 `'gcal-list'`, `ToolReply`에 `'gcal-view'`. `gcal-view`는 보기 모양·건수를 건드리지 않고 듣는 쪽에 넘긴다.

## 7. 시안과 다른 곳 · 시안에 없는 글

| 곳 | 시안 | 만들 것 | 까닭 |
|---|---|---|---|
| 구글 예약 글 예시 | `10:00 도수 50 (김)` | `10:00 도수 50분 (김)` | 시안 글은 지어낸 자료다. 예약 탭 칸 글(`kindBits`)과 같은 모양으로 길이에 `분`을 붙이고 겹치면 뺀다 |
| 시안 `— 신환` 덧글 | `15:00 도수 30 (김) — 신환` | 붙이지 않음 | 시안 설명용. 신환은 차트번호 칸 자리 글 `신환`이 보인다 |
| F/U 겹침 알림 줄 | 구글 예약 칸에 늘 보임 | `F/U에도 있음` 줄이 있을 때만 | 칩이 없는데 설명이 있으면 찾을 것이 없다 |
| 확인 글 | 번호 못 찾은 줄이 있을 때 | 막는 칸이 하나라도 있을 때(지금 규칙) | 환자명·예약시간 막기도 같은 글이다 |
| 받는 중·읽는 중 | 없음 | `예약을 불러오는 중이에요` | 예약 탭에 이미 있는 글(useCalendarData) |
| 예약 줄 읽기 실패 | 없음 | `예약을 불러오지 못했어요. 인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요.` + [다시 불러오기] | 예약 탭에 이미 있는 글 |
| 구글 받기 실패 | 없음 | `구글에서 새로 받지 못해 예약 탭에 있는 예약으로 만들었어요.` + `오류 번호 {번호}` | 새 글. 받기 실패를 숨기면 구글에만 있는 새 예약이 빠진 줄 모른다 |
| 잇지 않은 병원 | 없음 | `구글 캘린더와 잇지 않아 예약 탭 예약으로 만들었어요` | 새 글. 받은 때 글을 지어낼 수 없다 |
| F/U 읽는 중·오류(구글 예약 명단에서) | 없음 | F/U 읽는 중 줄·오류 카드(지금 글) | 전화번호를 F/U 읽기에서 찾는다 |
| 도구가 안 보이는 의원 | 시안은 늘 보임 | '리비짓 사용'이 켜진 의원만 | patients-excel 규칙(4-1) |

## 8. 보안 · 울타리

- 새로 서버에 쓰는 것 없음. 읽기만: `revisit_settings`(지금 그대로), `calendar_appts` 하루(예약 탭이 읽는 같은 RLS), 맞춤 한 번(예약 탭과 같음). 관리자 보기 중에는 환자 탭이 없다(`VIEW_HIDDEN_TABS`).
- 전화번호는 이 PC Worker 안에서만 붙는다(비트 → 도우미 → Worker). 파일은 그 PC에 내려받기만. 리비짓으로 웹앱이 보내는 것 없음.
- `lib/patients/revisitGcal.ts`는 환자 자료 구역(네트워크·console·저장소·React 금지). `useGcalDay`·`GcalTool`은 `components/patients`(울타리: 오류 보고 패키지·`lib/bridge/client` 금지)이고 환자 값을 그리지 않는다. 구글 예약 글·칩·`번호 못 찾음`은 `components/patients/rows/RevisitTable.tsx`가 그린다.
- 저장(contact.marks)에 새로 들어가는 것은 `v|g|{날짜}|{차트번호 또는 예약 id}` 열쇠와 날짜뿐(이름 없음). 31일 뒤 지운다.
- `memo`·`gTitle`·`staffName`은 Worker로 넘기지 않는다(필요 없는 개인정보를 들이지 않음).

## 9. 위험 · 확인할 것

- **리비짓이 930710-1로 생일·성별을 바꾸는지**: 첫 업로드 뒤 리비짓 환자 정보에서 생일·성별이 그대로인지 사용자가 한 번 본다(notes.md). 바뀌면 이 값을 비우는 쪽으로 다시 정한다.
- **번호 못 찾음이 많을 때**: 4-2의 빈틈. 실제 의원에서 많으면 도우미 kind를 더하는 다음 판(4-2 버린 길).
- **같은 분이 F/U와 구글 예약 둘 다에 있음**: 칩·알림 줄로 알리기만 한다(두 파일 모두 올리면 카톡이 두 번). 자동으로 빼지 않는 것은 사용자 승인 시안 그대로.
- **맞춤이 오래 걸림**: `syncNow`는 받기+보내기 한 번이라 보통 몇 초. 그동안 몸통은 읽는 중. 실패해도 DB 줄로 만든다.
- **장기 미방문 읽기 시간**: 의원 PC에서 몇 분 걸린다(2026-12-03). 기다리지 않고 번호 찾는 중 줄만 보인다(AC-9005.10). SQL을 빠르게 하는 일은 도우미 쪽이라 따로 한다.

## 10. SQL · 도우미 · 크롬 확장 · 문서

- SQL 없음: 새 표·칸·정책·함수 없음. `calendar_appts`·`revisit_settings` 읽기는 지금 RLS 그대로.
- 도우미 새 판 없음: 새 명령·kind 없음, `contact.targets`(lapsed)는 지금 것(LIST_HELPER 0.5.0). `store.save` 몸통 모양 그대로(marks에 열쇠가 늘 뿐).
- 확장 새 판 없음.
- ADR·CLAUDE.md 바꾸지 않음: 의원 PC 밖으로 새로 나가는 것이 없다(ADR-030·053·057 범위 안).

## 11. 시험 계획(요지)

- 순수 함수(`revisitGcal.test.ts`·`revisit.test.ts`): 취소 빼기·수, 차트/이름/둘 다 없음 묶기, 같은 차트 다른 이름, 가장 이른 시간·id 차례, 진료항목 겹침·빈 것, 구글 예약 글(분 겹침·표시 겹침·표시 없음), 차례, 열쇠 둘, 전화번호 차례·휴대폰 먼저·앞자리 0·정기 주사 늦은 날 먼저·없음, fu(예정만·그날만·앞자리 0), revisit·marksLoaded, `readGcalAppts` 경계(2,000/2,001줄·글자 수·정수 범위·null), RRN 모든 줄, 전화 빈칸 문제, 파일 이름.
- Worker(`handler.test.ts`·`jobs.test.ts`): gcal-list 답·거절·던짐, 다시 보내기(표시 저장·stored·build·list-view), knownKey v|g|(만든 것만·날짜 바꾼 뒤도), revisit-excel gcal 파일 이름·tool, pruneMarks v|g| 31일 경계·날짜 아님 남김.
- 화면: RevisitPanel gcal 갈래 글·자리 글·칩·번호 못 찾음·알림 줄 차례·막기·받기 메시지·표시 열쇠·읽는 중/실패·onDayChange, 세 칸 공통 글·RRN, RevisitTable 칩·아래 글·자리 글. useGcalDay 받기/읽기 차례·잇지 않음·늦게 이어짐·실패·늦은 답 버림·8칸만. GcalTool 머리 글·[다시 받기]·실패 줄·장기 미방문 기다림·ask. PatientsEntry 도구 줄 여섯/다섯·`?tool=gcal` 갈래·설정 한 번 읽기. PatientsScreen gcal 자리·읽는 중·오류·숨기기. useBitList gcal → 장기 미방문 한 번. usePatientsWorker 통과.
- 개인정보: 받기·표시 동안 Supabase 쓰기 없음·브라우저 저장소 비어 있음(PatientsScreen 시험 안 지금 패턴), lint·guardrails 그대로.
