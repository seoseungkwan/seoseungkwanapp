# 설계: 통계 카드 '환자가 머문 시간' (c102)

기준 시안: `docs/mockups/new-stay/index.html`(2026-12-10 승인, 세는 단위 건, notes.md). 도우미는 통계 답에 줄 하나(`stays`)를 더 보낸다(v8, 첫 판 0.20.0).
Supabase에 표 하나(`stats_stay_codes`)를 더한다. 결정 기록은 ADR-073.

## 자료 흐름
```
비트 PC [비트에서 불러오기] · 저절로 올리기 → 도우미 stats.rows 답 v8(v7 열쇠 … sexes · dx · nonPays · stays)
  → helperData.parseStatsRows(v8 검사) → Worker 메모리(StatsRowsData.extra.stays)
화면 StatsScreen: useStayCodes(STAY_STORE) → Supabase stats_stay_codes(이 병원 볼·뺄 코드)
  → board 묻기마다 stay { view, skip }를 실어 보냄(useStatsWorker.board → statsClient.requestBoard → jobs → boardJob)
  → computeBoard → computeOps → stayTotals(rows, range, stay) → BoardTotals.ops.stays · prevStays (숫자만)
  → collect/ops → models/ops c102 → custom c102(코드 띠는 StayCodes 문맥에서)
저절로 올리기: 고른 코드 읽기 → requestBoard(stay) → boardRow → stats_snapshots part 'board' (다른 PC가 같은 숫자)
```
- 머문 시간 줄 `[차트번호, 진료일, 접수 시각, 머문 분]`은 Worker 밖으로 나가지 않는다. 처방 코드(병원 설정)는 화면 → Worker로만 간다.
- 환자·날을 잇는 열쇠는 `lib/analytics/board/ops.ts`의 `dayKey(차트번호, 진료일)`(앞 0 없앤 차트번호 | 날) 그대로다. 그날 처방 코드는 같은 파일 `codesByDay(rows)`를 쓴다.

## 도우미 (REQ-10901)
- `StatsSql.StayRowsSql` = `Visits` 글 + 아래. `SectionsAllowed`(VisitParams)에 넣어 `Sections`가 13개가 된다(`All`은 14 그대로 — 다른 목록).
```sql
SELECT v.PatientId,v.VisitDay,c.OcmAcpDtm,
 (SELECT MAX(r.OrcUpdDtm) FROM dbo.OrcInf r WHERE r.OrcOcmNum=v.VisitId AND r.OrcCod='RCV') PaidDtm
FROM PeriodVisits v JOIN dbo.OcmInf c ON c.OcmNum=v.VisitId
WHERE v.PatientId IS NOT NULL
```
  - `Visits`의 Patients·FirstVisits CTE는 안 써도 그대로 둔다(SexRowsSql·DxRowsSql과 같은 모양). 차례를 정하지 않는다(ORDER BY 없음 — 웹이 줄 세움).
  - 수납 완료 = 그 접수 번호의 RCV 줄 전체에서 가장 늦은 `OrcUpdDtm`. 같은 날 수납 뒤 다른 날 미수 입금이 있으면 가장 늦은 것이 다른 날이라 뺀다(2026-11 조사와 같은 정의).
  - `OrcUpdDtm`은 글자로 읽어 앞 12자(YYYYMMDDHHMM)를 쓴다. 구현 전 `ssk-bit-db-probe`로 칸 모양(글자·길이)을 한 번 본다 — datetime이면 C#에서 `yyyyMMddHHmm`으로 바꿔 같은 규칙을 쓴다.
- `StatsRows.cs`: 새 줄 `StatsStay(Chart, Day, Time, Minutes)`(Time = 접수 시각 HHmm 또는 null, Minutes = int? ), `StatsExtraResult`에 `Stays` 목록을 맨 끝에 더한다. `StatsExtra.Read`는 nonPays 뒤에 `Stays()`를 부른다(같은 매개변수 · 150초). `Diagnoses()`처럼 `MaxRows`를 넘으면 `BitException(StatsErrors.TooBig)`.
  - 머문 분: 접수 `OcmAcpDtm`(12자 숫자) · 수납 앞 12자(숫자)를 `yyyyMMddHHmm`으로 읽어 분 차이. 수납 없음 · 수납 날짜 ≠ 진료일(`VisitDay`) · 음수 · 모양 틀림 → null. 접수 시각 칸 = `OcmAcpDtm` 9~12자리(숫자 4자가 아니면 null).
- `StatsPayload.cs`: `Version = 8`, 머리 주석에 v8 한 줄을 더한다. `WriteBoard`에서 nonPays 뒤에 `stays`를 쓰고 `pairs`(patientDays의 (차트번호, 진료일))에 있는 줄만 싣는다. 줄 = `[차트번호, 진료일, 접수 시각|null, 머문 분|null]`.
- C# 시험: `StatsSql.test.cs`(Sections 13 · All 14 그대로 · 관문 · HASH 없음 · 감싼 칸 잇기 없음 · `OcmStrDtm` 없음 · 쓰는 매개변수), `StatsExtra.test.cs`(가짜 DB 줄 → 분 셈 규칙 · 한도 · 읽는 차례), `StatsRows.test.cs`·`MoneyHash.test.cs`의 `v == 7` 못박기를 8로(값·열쇠 차례는 그대로임을 함께 봄), payload 시험(맨 끝 `stays` · patientDays 거르기). vitest 감싸개 `helper/tests/stats-rows.dotnet.test.ts`·`helper-stats-speed.dotnet.test.ts`에 REQ-10901 묶음을 더한다(AC 이름이 C# 시험 이름에 있는지 보는 `expectAc` 모양 그대로).
- 판: `helper/Directory.Build.props`와 웹 `LATEST_HELPER`는 고치지 않는다(판 낼 때). 그래서 지금 'AC-9902.3 도우미 판은 0.18.2' 같은 판 시험은 그대로 지난다.

## 웹 받기 (REQ-10902) — `src/workers/stats/helperData.ts`
- `StatsRowsData.v`에 8을 더하고 `V8_KEYS = ['stays']`. `checkExtra` 판 사슬: v8은 v7 열쇠 모두 + `stays`, v7 이하는 `stays`가 없어야 한다.
- `StatsRowsExtra.stays?: StayRow[]`, `StayRow = [chart: string, day: string, time: string | null, minutes: number | null]`. 진료일 모양은 `PATIENT_DAY_CELLS`의 진료일 검사와 같고, 접수 시각은 `RECEIPT_TIME`(`/^\d{4}$/`), 머문 분은 0~1439 정수. 줄 수는 `MAX_STATS_ROWS`.
- (차트번호, 진료일)이 patientDays에 없으면 거절(dx 검사와 같은 집합을 쓴다).
- '모름' = `extra.stays === undefined`(열쇠 있음/없음으로만 정한다 — 도우미 판 숫자로 정하지 않는다).

## 셈 (REQ-10903) — `src/lib/analytics/board/stays.ts` (환자 자료 구역, 순수 함수)
```ts
export type StayCodes = { view: string[]; skip: string[] }          // 대문자 · 앞뒤 빈칸 없음
export type StayBar = { n: number; med: number | null }
export type StayType = { n: number; med: number | null; sum: number; over: number }
export type StayTotals = {
  all: number; noPay: number; noView: number; withSkip: number
  types: StayType[]      // 4: 전체 · 신환 · 90일초진 · 재진
  days: StayBar[][]      // [종류 4][요일 7: 월~일]
  hours: StayBar[][]     // [종류 4][시 10: 9~18]
}
export function stayTotals(rows: StatsRowsData, range: DateRange, codes: StayCodes): StayTotals | null
```
- `rows.extra?.stays`가 없으면 null. 기간 안 줄만 본다(진료일 → `YYYY-MM-DD`는 helperData와 같은 바꾸기).
- 종류 정하기: 환자·날마다 patientDays의 신환·90일초진 수(카드 19의 `patients.ts` buildDays와 같은 판정 — 같은 함수를 꺼내 쓰거나 같은 규칙을 한 곳에 둔다). 그날 줄을 접수 시각 차례(같으면 받은 차례, null은 맨 뒤)로 놓고 앞에서부터 신환 → 90일초진 → 재진. 그날 patientDays 줄이 없을 수는 없다(받기 검사).
- 거르기 차례: 머문 분 null → `noPay` / 볼 코드 있음 · 그날 코드에 볼 코드 없음 → `noView` / 그날 코드에 뺄 코드 → `withSkip` / 나머지 센다. 센 줄은 전체(0)와 그 종류(1~3)에 넣는다.
- 가운데값: 그 칸 분들을 줄 세운 가운데(짝수면 가운데 두 값 평균 — .5가 될 수 있음). 저장도 그 값 그대로, 화면이 버림 정수로 보인다. `over` = 분 > 60.
- 요일 = `dates.ts`의 요일(월 0 … 일 6). 시 = 접수 시각 앞 2자, 9 미만 → 9, 18 초과 → 18, 접수 시각 null → 시간 칸 없음.
- `computeOps`(같은 tab 파일 `ops.ts`)가 부른다: `stays = stayTotals(rows, range, stay)`, `prevStays = hasPrev ? stayTotals(rows, prev, stay) : null`(지금 `hasPrev = prev !== null && covers(rows, prev)` 그대로, 모름이면 둘 다 null). `stay`가 없으면 빈 코드.
- `BoardComputeInput`(`input.ts`)에 `stay?: StayCodes`. `OpsTotals`에 `stays?: StayTotals | null; prevStays?: StayTotals | null`(새 판은 늘 씀, 옛 저장 줄에는 없음).

## 묻기 잇기 (REQ-10903 · 10906)
- `src/types/stats.ts` `StatsBoardRequest`에 `stay?: { view: string[]; skip: string[] }`. `src/workers/stats/board.ts` `boardJob`의 ask Pick에 `stay`를 더해 `computeBoard`로 넘긴다. `jobs.ts`·`statsClient.requestBoard`·`useStatsWorker`의 `board` 손잡이는 그 칸을 그대로 넘긴다(없으면 빈 코드).
- 묻기 글에는 처방 코드만 있다(환자 칸 없음). Worker가 받은 코드는 대문자로 한 번 더 맞춘다.

## 합계 검사 (REQ-10906) — `src/lib/payload/board/stays.ts` + `ops.ts`
- `checkOpsTotals`: 열쇠가 지금 넷이거나 넷 + `stays`·`prevStays`일 때만 받는다(하나만 있으면 거절). 둘은 null 또는 `checkStayTotals` 통과.
- `checkStayTotals`: 열쇠 정확히 일곱, 숫자 규칙은 AC-10906.2. 가운데값 0~1439(그 칸 n = 0이면 null이어야 함).
- 합계 전체에는 지금 `cleanValue`(5자리 넘는 숫자 글자·날짜 글자 거부, 깊이 12)가 그대로 돈다 — 머문 시간 합계는 숫자·null뿐이라 걸리지 않는다.

## 설정 표 (REQ-10904) — `supabase/migrations/20261210100000_stats_stay_codes.sql`
- 머리 주석은 `20261202100000_stats_doctor_lines.sql` 꼴(실행 · 관문 · 무엇을 왜 · 권한 · 제약). 먼저 auth.sql · desk_accounts.sql(`my_desk_hospital_id()`) · admin_view.sql이 들어가 있어야 한다. `my_hospital_id()`는 C1 글자 그대로 다시 만든다.
```sql
create table if not exists public.stats_stay_codes (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  kind text not null check (kind in ('view', 'skip')),
  code text not null check (char_length(code) between 1 and 40 and code !~ '[[:cntrl:]]'),
  created_at timestamptz not null default now(),
  primary key (hospital_id, code));
-- 한 병원 한 종류 30개: before insert 트리거(부른 사람 권한, search_path ''), 넘으면 errcode 54000
-- RLS 켬 · revoke all from public, anon, authenticated · grant select, delete · grant insert (kind, code)
-- 정책: 내 병원 읽기 · 넣기 · 지우기(my_hospital_id()), "데스크 고른 코드 읽기"(my_desk_hospital_id()),
--       "관리자 보는 의원 읽기"(admin_view_hospital_id()), restrictive "보는 중에는 그 의원만 · 쓰기 없음"(stats_doctor_lines와 같은 글)
```
- 관문: 이 SQL을 먼저 붙인 뒤 사이트에 올린다. 없으면 코드 띠가 읽기 오류 한 줄을 보이고 숫자는 코드 없이 세며, 저절로 올리기의 통째 저장 일이 쉰다(AC-10906.3).
- 시험 `supabase/statsStayCodes.rls.test.ts`: `statsDoctorLines.rls.test.ts`처럼 PGlite에 앞 마이그레이션을 모두 붙인 뒤 원장·데스크·다른 병원·승인 대기·anon·관리자 보는 중 마다 읽기·넣기·지우기·고치기, 한 코드 한쪽, 30개 한도, 두 번 붙이기.
- `src/types/db.ts`에 `StatsStayCodeRow`. 저장 모듈 `src/lib/storage/stayCodes.ts`: `readStayCodes(): Promise<SavedStayCode[]>`(만든 차례, `readAllPages`), `addStayCode(kind, code)`(다른 쪽에 있으면 지우고 넣음), `removeStayCode(code)`, 오류 클래스는 `doctorLines.ts` 꼴(`attempt(code, …)`). 앱 코드 검사 `validateStayCode`는 `lib/payload/validate.ts`(원장님 줄 코드 검사와 같은 규칙, 40자). 오류 글은 `lib/errors.ts`:
  - `E-STATS-STAY-READ-FAILED`: `고른 코드를 읽지 못했어요` / `[다시 읽기]를 눌러 주세요. 계속되면 오류 번호를 관리자에게 알려 주세요.`
  - `E-STATS-STAY-SAVE-FAILED`: `고른 코드를 저장하지 못했어요` / `다시 눌러 주세요. 계속되면 오류 번호를 관리자에게 알려 주세요.`

## 화면 (REQ-10905 · 10907)
- `registry.ts`: c70 바로 뒤 `item('o1', 'c102', '102', '환자가 머문 시간', 'L', 'c', 'helper', 'l', 'view', HOW)`. 항목 89개(운영·예약 12, helper 5), 줄면 좋은 카드 목록은 `['c17','c16','c27','c32','c46','c52','c102','c98']`.
- 코드 상태: `src/components/stats/board/stay/useStayCodes.ts` — 저장소(`StayCodeStore { read, add, remove }`)를 받아 `{ state: 'reading'|'ready'|'failed', view, skip, error, add(kind, code), remove(code), retry() }`. `src/components/stats/board/stay/context.tsx` — `StayCodesContext`(값 = 위 상태, 없으면 null). `StatsScreen`이 `useStayCodes(STAY_STORE)`를 한 번 들고 화면을 제공자로 감싼다(`useDoctorLines`를 화면이 한 번 드는 것과 같은 자리).
- Worker 묻기: `StatsScreen`이 `useStatsWorker`의 `board`를 `stay`를 얹은 손잡이로 한 번 감싸(`useMemo`, 코드가 바뀌면 손잡이도 바뀜) 탭(`useBoardSources`)과 보고 기간 묻기 두 곳에 그대로 넘긴다 — 두 곳 모두 `board`가 바뀌면 다시 묻는 지금 구조라 코드를 바꾸면 그 자리에서 다시 센다. 코드 읽기가 끝나기 전·실패면 빈 코드로 묻는다.
- `collect/ops.ts`: `OpsSlice.stay = { now: StayTotals | null; prev: StayTotals | null; known: boolean } | null`(board 합계 `ops.stays` 열쇠가 있고 null이 아니면 known), `OpsSlice.catalog = rxCatalog(src.days ?? [], [], validateRxPick…)`(원장님 탭 줄 만들기와 같은 목록).
- `models/ops.ts` c102: 상태 글(AC-10905.2 — `OLD_HELPER`·`NO_DATA`·`bitNote` 그대로) 또는 `{ kind: 'custom', key: 'c102', data: StayCardData, fallback }`. 글 만들기(한 줄 · 칸 · 1시간 넘게 · 그림 값 · 꼬리 · 0건)는 순수 함수 `stayView(data, period, ctx)`에 두어 시험이 바로 본다. 찾기 목록 줄 = catalog + 그 코드가 든 `data.clinic.groups`의 첫 묶음 이름. 변화는 `deltaOf(지금 화면 숫자, 견줄 화면 숫자, '분', 'down')`, 작년 견주기면 변화 없음 + `NO_YOY` 글. `와/과`는 `lib/calendar/josa.ts`.
- `custom/stay.tsx`(부품) + `custom/ops.tsx`의 `CUSTOM = { c102: StayCard }`. 쓰기 = `mode === 'stats' && !readOnly && !useReadOnly()` 이고 문맥이 있을 때. 쓰기면 찾기 줄·× 단추·저장 한 줄·알림 줄, 아니면 칩만. 넣기 알림은 카드 틀의 알림(`BoardCard`의 `onToast`)을 쓴다: `CustomProps`에 `onToast?`를 더하고 `BoardCard`의 `CardViz`(통계 탭 카드만 부품을 바로 그리는 곳)가 넘긴다. 미리 보기(`Viz`)는 넘기지 않는다(쓰기 없음). 고른 종류는 부품 상태(남기지 않음).
- 대체 표(fallback, AC-10907.2): 머리 `['환자', '가운데값(분)', '평균(분)', '건수', '1시간 넘게(%)']`, 줄 넷, `lefts [0]`, 꼬리 첫 줄은 모델 글.
- 보고: 체크 목록·받는 HTML은 registry에서 저절로 따라온다. 시험 못박기(`Checklist.test.tsx` 88 → 89 · '운영·예약 1 / 11' → '1 / 12', `templates.test.ts` 88 → 89, `ReportTab.test.tsx` 88 → 89, `StatsBoard.test.tsx`의 운영·예약 카드 수)를 바꾼다. `docs/mockups/stats-board/notes.md`에 c102 줄 · 수 · [?] 줄(`- 환자가 머문 시간: 접수부터 그 내원의 마지막 수납까지 잰 분을 줄 세운 가운데값이에요. 볼·뺄 처방 코드로 거른 내원만 세요.`)을 더한다(registry.test가 맞춰 봄).

## 저절로 올리기 (REQ-10906) — `src/components/autoUpload/runUpload.ts` · `AutoUpload.tsx` · `snapshot/forSave.ts`
- `UploadAccess.readStayCodes?()`(원장·데스크 둘 다 `readStayCodes()` — 데스크는 읽기 정책). `readSnapInputs`가 만든 줄 다음에 읽고, 실패면 null(통째 저장 일 없음).
- `snapshotSig(rx, sunap, lines, stay?)`: `stay = { view, skip, on }`(on = 도우미 ≥ `STAY_HELPER`)이고 view·skip이 비었고 on이 거짓이면 JSON에 넣지 않는다 → 지금 서명과 같은 글. `SAVE_VERSION`은 그대로 2.
- `snapOf`는 판을 모를 때(draft) on = 거짓으로 세고, `planWith(helperVersion)`이 hello 뒤 판으로 서명을 다시 세어 할 일을 정한다. 매일 일(snap-day)은 어차피 날마다 돌아 도우미에 붙으므로, 새 도우미로 바뀐 다음 날 서명이 달라져 달 일(snap-month)까지 한 번 다시 저장한다.
- snapTask의 `requestBoard`에 `stay: { view, skip }`를 싣는다. 읽는 쪽(`compose.ts`)은 그대로다(bit 줄과 board 줄이 같은 서명인지만 본다).
- `STAY_HELPER = '0.20.0'`은 `src/lib/bridge/versions.ts`(BOARD_HELPER 아래).

## 시안과 다른 곳
- 넣기 알림 글에서 시안 표시 `(시안)`을 뺀다.
- `고른 코드에 맞는 내원이 없어요`(승인 때 함께 받아들인 새 글)는 코드 띠 아래 + 꼬리 첫 줄과 함께 보인다(AC-10905.12).
- 견줄 값이 같을 때(` · 전체는 {prevName}와(과) 같아요`), 견줄 기간이 없을 때(뒤 글 없음), 작년 견주기(` · 작년 같은 달과는 견줄 수 없어요`, 운영·예약 탭 `NO_YOY`)는 시안에 없어 정했다.
- 일요일 막대: 시안 병원은 일요일 진료가 없어 월~토만 그렸다. 일요일 내원이 5건 이상인 의원은 끝에 '일' 칸을 붙인다.
- 꼬리 첫 줄의 '수납 기록이 없거나 …' 부분은 0건이면 빼고, 뺀 것이 하나도 없으면 ` · …은 뺐어요` 전체를 뺀다(시안은 늘 있음).
- 코드 읽기·저장 오류 글과 [다시 읽기](원장님 줄 만들기와 같은 꼴), 한쪽 30개 한도(넣기 단추는 저장 모듈이 막고 DB가 한 번 더 막음 — 넘으면 저장 오류 글)는 시안에 없다.
- 관리자 보는 중·보고 미리 보기는 칩만 보인다(시안은 쓰는 화면만).
- 그림 둘이 나란히 되는 폭은 시안 1280px 대신 1200px이다(화면 규칙 시험이 통계 화면 경계 넷 1100·1200·1200·380px만 허락함). 간격·글자색도 규칙 단계로 맞췄다(시안 10px 간격 → 8·12px, 흐린 글자 → muted).

## 시험
- C#: 위 '도우미' 목록. 이 PC에서 `dotnet test`(vitest 감싸개).
- 웹 단위: `helperData.test.ts`(v8 받기 · v7 그대로 · 모양 틀림 · patientDays 밖 쌍 · 한도), `stays.test.ts`(정의 · 종류 차례 · 거르기 차례 · 가운데값 짝·홀 · 요일·시 칸 · prev · 모름), `analytics/board/ops.test.ts`(두 칸이 붙음), `payload/board/stays.test.ts`·`ops.test.ts`(옛 줄·새 줄·깨진 줄), `workers/stats/board.test.ts`·`statsClient.test.ts`·`useStatsWorker.test.ts`(stay가 끝까지 감), `stayCodes.test.ts`·`validate.test.ts`·`errors.test.ts`, RLS 시험, `useStayCodes.test.ts`, `collect/ops.test.ts`·`models/ops.test.ts`(글 모두)·`custom/stay.test.tsx`(쓰기·읽기만·미리 보기·오류)·`custom/ops.test.tsx`, `registry.test.ts`·보고 시험들, `forSave.test.ts`·`runUpload.test.ts`·`AutoUpload.test.tsx`(서명 같음/다름 · 읽기 실패 · 묻기에 실림).
- 울타리: `npm run lint` · `src/guardrails.test.ts`(새 파일 `lib/analytics/board/stays.ts`·`lib/payload/board/stays.ts`가 구역 안).
- 마무리: 도우미를 고치므로 '작은 고침'이 아니다 — ssk-finish-check의 전체 시험을 한 번 돌린다.

## 위험
- `OrcInf`에서 접수 번호마다 찾는 하위 질의가 2년 기간에 느릴 수 있다(색인 모름). 구현 때 `ssk-bit-db-probe`로 이 PC 비트에서 2년 시간을 잰다. 느리면 결과가 같은 조건(`r.OrcAccDte >= LEFT(@from,8)` — 기간 앞 수납은 어차피 접수보다 앞이라 빠짐)을 더하는 것만 한다.
- 같은 환자가 하루 두 번 오면 처방 코드는 그날 것으로 함께 본다(진료 줄에 접수 번호가 없음). 두 내원 모두 같은 거르기를 받는다.
- 다른 PC의 숫자는 마지막 통째 저장 때의 코드로 센 것이다. 코드를 바꾸고 비트 PC가 아직 다시 불러오지 않았으면 띠와 숫자가 잠시 다르다(시안의 저장 한 줄이 이것을 알린다).
- 코드를 바꾸면 다음 저절로 올리기가 모든 열쇠를 다시 저장한다(2년 읽기 한 번). 자주 바꾸면 그만큼 돈다.

## 합칠 때 (다른 갈래와)
- ADR 번호: helper-direct가 072를 쓰고 071은 비어 있다. 합칠 때 겹치면 다음 빈 번호로 바꾼다(명세·ADR 둘 다).
- `src/lib/bridge/versions.ts`: helper-direct가 `AUTO_HELPER`를 같은 자리 근처에 더한다 — 두 줄 모두 남기면 된다.
- `src/components/autoUpload/AutoUpload.tsx`: helper-direct TASK-7도 고친다 — 합칠 때 두 고침을 모두 남긴다.
- 도우미 C#: helper-direct가 낸 0.19.0 위에 이 고침이 얹혀 0.20.0으로 나간다. `StatsPayload`·`StatsRows`는 helper-direct가 건드리지 않는다.
