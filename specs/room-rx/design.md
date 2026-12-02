# 설계: 통계 '원장님별 진료'

기준 시안: `docs/mockups/room-rx/index.html` 7판(2026-12-02, notes.md). 도우미는 양 줄 하나를 더 보낸다(0.17.0). Supabase에 표 하나(`stats_doctor_lines`)를 더한다.

## 자료 흐름
```
비트 PC [비트에서 불러오기] → 도우미 stats.rows 답 v6(… · pays · doses)
  → helperData.parseStatsRows(v6 검사) → Worker 메모리 BitMemory { consumption, patientDays, extra.visits, extra.doctors, groups, range, doses }
화면 StatsScreen: useDoctorLines() → Supabase stats_doctor_lines(이 병원 만든 줄: 이름·코드)
  → sections({ from, to, previous, sunap, lines })  → Worker sectionsJob → ready.doctorRx = doctorRx({...})
  → StatsSections → DoctorRxSection(묶음 열쇠 → 이름, 줄 번호 → 줄 이름, 처방 이름은 rxCatalog)
```
- 진료 줄 `ConsumptionRow{patient, date, rxCode}`, 접수 줄 `VisitLine{p, d, doc}`, 접수 날 `PatientDay{patient, date, firstVisit}`, 양 줄 `DoseLine{p, d, code, qty}`는 같은 환자 번호·같은 날짜 모양(YYYY-MM-DD)이라 (환자, 날)·(환자, 날, 코드)로 잇는다.
- 묶음은 불러올 때 실린 `bit.groups`(열쇠 = `groupKey` 지문)를 쓴다('몇 번까지 받나'와 같음). 만든 줄은 묻기마다 화면이 실어 보낸다(수납일지 묶음 `sunap`을 실어 보내는 지금 방법과 같음). 줄을 더하거나 빼면 화면이 다시 묻는다.
- 다시 온 간격·신환 재방문의 끝 날 = `bit.range.to`.
- 신환 = `PatientDay.firstVisit`(지금 통계의 신환과 같은 판정: v5는 비트 '신환' 표시, 그 전은 첫 내원일).

## 도우미 (REQ-9902)
- `StatsSql.DoseRowsSql` = `Visits` 글 + 아래. 지금 `VisitRowsSql`의 Orders 조건을 그대로 쓰고 묶기만 다르다. `Sections` 목록에 넣는다(`Sql.IsAllowed`).
```sql
, Doses AS (
 SELECT v.PatientId,v.VisitDay,UPPER(RTRIM(o.OdrCod)) Code,
  SUM(CAST(ISNULL(o.OdrDay,0) AS decimal(18,3))*ISNULL(CASE WHEN o.OdrOutLab='S' THEN o.OdrQty ELSE o.OdrDtrQty END,0)) Qty
 FROM PeriodVisits v JOIN dbo.OdrInf o ON o.OdrOcmNum=v.VisitId
 WHERE v.PatientId IS NOT NULL AND o.OdrDelFlg='N' AND o.OdrCanYon='N' AND o.OdrOutCod<>'99'
 GROUP BY v.PatientId,v.VisitDay,UPPER(RTRIM(o.OdrCod))
)
SELECT PatientId,VisitDay,Code,Qty FROM Doses ORDER BY PatientId,VisitDay,Code
```
  - 2026-12-02 실제 DB 읽기 전용 확인: `OdrQty`·`OdrDtrQty` decimal(8,3), `OdrDay` smallint, 하루 처방 코드별 합이 예상 모양.
- 보내기 전 거르기(AC-9902.2): 같은 답 `rows`에 (차트, 날)이 없는 줄(두 SQL 사이에 오늘 처방이 더해짐), 차트·코드가 `rows` 규칙에 안 맞는 줄, 양 합 < 0인 줄(반납 등)은 뺀다. 웹은 그대로 엄하게 검사한다.
- `StatsExtra`(StatsRows.cs)가 읽어 `StatsDoseLine(chart, day, code, qty)` 목록으로 두고, `StatsPayload.Version = 6`, `pays` 뒤 맨 끝에 `doses` 배열(`[차트, YYYYMMDD, 코드, 양]`, 양은 소수 셋째 자리 반올림 숫자).
- 판 번호 0.16.1 → 0.17.0: `helper/Directory.Build.props`, `versions.ts` `LATEST_HELPER`, 판 번호를 박은 시험(`grep -rn "0.16.1" helper/tests src/lib/bridge`: build.test.ts·input-wiring.dotnet.test.ts·handshake.test.ts·C# 시험 다섯 파일).
- **올리는 차례**: 옛 웹은 v6 답을 `E-BRIDGE-BAD-REPLY`로 거절한다. 웹 배포를 먼저(또는 같은 날) 하고 그 뒤에 의원 PC에 0.17.0을 깐다. 새 웹은 v2~v6을 모두 받는다. 표 SQL은 웹 배포 전에 사용자가 붙인다.

## 저장 (REQ-9904)
- `supabase/migrations/20261202100000_stats_doctor_lines.sql`(두 번 실행해도 됨):
```sql
create or replace function public.my_hospital_id() … (C1 글자 그대로)
create table if not exists public.stats_doctor_lines (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('fresh', 'dose')),
  name text not null check (char_length(name) between 1 and 40 and name !~ '[[:cntrl:]]'),
  codes text[] not null check (cardinality(codes) between 1 and 30 and array_position(codes, null) is null
    and not ('' = any (codes)) and array_to_string(codes, '') !~ '[[:cntrl:]]' and char_length(array_to_string(codes, ',')) <= 3100),
  line_order bigint generated always as identity,
  created_at timestamptz not null default now());
-- 코드마다 100자: 위 길이 합 제약 + 앱 검사(validateDoctorLine). RLS on, revoke all from public·anon·authenticated,
-- grant select, delete + insert (kind, name, codes) to authenticated, 순서표 권한 회수, 정책 셋(내 병원 읽기·넣기·지우기)
-- + '보는 중에는 그 의원만 · 쓰기 없음' restrictive 정책(revisit_settings와 같은 글)
```
- `src/lib/storage/doctorLines.ts`: `readDoctorLines()`, `addDoctorLine({kind,name,codes})`, `removeDoctorLine(id)` — rxPicks.ts와 같은 틀(오류 번호 하나, 원래 오류 버림). 검사 `validateDoctorLine`은 `lib/payload/validate.ts`(코드마다 `isCode`, 이름 1~40자, 제어 문자 없음, 코드 1~30개, 겹친 코드는 대문자로 한 번).
- `src/types/db.ts`에 `StatsDoctorLineRow`, 오류 번호 둘은 `src/types/errors.ts`·`src/lib/errors.ts`.
- 시험 `supabase/statsDoctorLines.rls.test.ts`: revisitSettings.rls.test.ts 틀(PGlite, 앞 migration 다 + 이 파일 두 번) — anon 막힘, 다른 병원 못 봄, update 없음, 칸 권한, 보는 중 쓰기 막힘, 제약(빈 코드·31개·41자·종류).

## Worker (REQ-9903)
- `helperData.ts`: v6 열쇠 = v5 열쇠 + `pays`·`doses`(둘 다 있음). patientDays 칸 수는 v5와 같다(6). `checkDoses`: 칸 넷, 날짜 8자리, 코드 글자(`isCode`), 유한 0 이상 숫자, (차트, 날)이 진료 줄 쌍 안에 있음. `toDoses`가 `DoseLine{p, d, code, qty}`로 바꾼다.
- `jobs.ts` `BitMemory.doses: DoseLine[] | null`(v6만). 진료 줄과 같은 때 남고 같은 때 바뀐다(`keep` 규칙 그대로).
- `sectionsJob(request)`: `bit.groups.length > 0`이면 `view.doctorRx = doctorRx({ from, to, end: bit.range.to, rows: bit.consumption, visits: extra.visits, days: bit.patientDays, doctors: extra.doctors, groups: bit.groups, doses: bit.doses, lines: request.lines ?? EMPTY })`.
- `statsClient.requestSections`·`useStatsWorker().sections`: 인자에 `lines?: DoctorLines | null`을 더해 그대로 싣는다(이름·코드만). `stats.worker.ts`는 바꾸지 않아도 되면 그대로.

## 셈 `src/lib/analytics/doctorRx.ts` (REQ-9901), 타입은 `src/types/stats.ts`
```ts
export type DoctorLine = { name: string; codes: string[] }
export type DoctorLines = { fresh: DoctorLine[]; dose: DoctorLine[] }
export type Per = number[]                                       // [원장님] — doctors 차례
export type Split<T> = { sum: T; week: T[]; month: { key: string; value: T }[] }   // week 7칸: 0 = 월 … 6 = 일
export type RxInterval = { counted: Per; d7: Per; d14: Per; d30: Per; days: Per }
export type RxTimes = { patients: Per; times: [Per, Per, Per, Per]; sum: Per }
export type DoctorRxBase = {
  key: string; with: string[]                                    // 기준 열쇠 · 함께 본 열쇠(불러온 차례, 기준 뺌)
  base: Split<Per>; withCounts: Split<Per>[]; only: Split<Per>
  interval: { visit: Split<RxInterval>; base: Split<RxInterval> }; waiting: number
  times: { visit: RxTimes; base: RxTimes }
}
export type FreshWindow = { cohort: Split<Per>; within: Split<Per> }
export type FreshRow = { line: number | null; d7: FreshWindow; d14: FreshWindow; d30: FreshWindow }  // null = 모든 신환, 숫자 = fresh 줄 차례
export type CompareGroup = { key: string; counts: Split<Per>; codes: { code: string; counts: Per }[] }
export type DoseRow = { line: number; n: Split<Per>; q: Split<(number | null)[]> }
export type DoctorRxView =
  | { kind: 'one' }
  | { kind: 'ready'; doctors: string[]; visits: Split<Per>; bases: DoctorRxBase[]; fresh: FreshRow[]; compare: CompareGroup[]; dose: DoseRow[]; hasDose: boolean }
```
- 입력: `{ from, to, end, rows, visits, days, doctors, groups, doses, lines }`.
- 차례: (1) 접수 줄 → `(p,d) → 원장님`, `p → 날 집합`(접수·진료 줄) (2) 진료 줄 → `(p,d) → 코드 집합` (3) 맞은 묶음·맞은 줄 (4) 기간 안 `(p,d)`로 원장님 진료 건·차례·칸 (5) 기준 묶음마다 함께·only·간격·횟수 (6) 신환 줄 (7) 비교 (8) 양.
- 칸: `week` 칸 번호 = (요일 − 1)(`weekdayOf`), `month` 열쇠 = 날의 앞 7자, 기간 안 달마다 빈 칸이라도 넣는다. 날짜 견주기는 `compareYmd`·`addDays`·`diffDays`만. 환자 자료 구역 규칙(네트워크·console·저장소·React 없음).
- 크기: 한 달 2천 접수 · 묶음 10개 · 원장님 10명이면 (p,d) 몇 천 × 10 — 기간마다 다시 세도 가볍다.

## 화면 (REQ-9905)
- 파일: `DoctorRxSection.tsx`(칸·다섯 부분), `DoctorBars.tsx`(막대 줄·색 칸 표·값 글 모양), `DoctorLineEditor.tsx`(줄 만들기 상자), `useDoctorLines.ts`(읽기·더하기·빼기, 상태·오류) — 모두 `src/components/stats/sections/`.
- 자리: StatsSections '진료 운영' 칸, `DoctorsSection` 바로 뒤, 같은 조건(`!uis && bitShown !== undefined`). props: `view`, `groups`(StatsRxGroup[]), `catalog`(처방 코드·이름, `rxCatalog(input.days, …)`), `lines`(useDoctorLines 결과), `rxId`.
- StatsScreen: `useDoctorLines()`를 한 번 부르고, 줄(`{fresh, dose}`)을 `sections(...)` 묻기에 실으며(줄이 바뀌면 다시 묻는 의존성에 넣음), StatsSections로 내려 준다.
- 틀: `Section`(h3) · 부분 h4 · 작은 머리 h5 · `Note` · 빈 상태는 `bitState`/`BitNoteSection`/`EmptyNote`.
- 막대: 줄 그리드 `160px | 1fr | 96px`, 원장님 줄 그리드 `64px | 1fr | 132px`, 트랙 canvas·높이 10px·rounded 2px, 채움 `bg-cat-n`(inline style은 % 폭만), 값 글 caption ink-2(첫 값 small 600 ink), 흐림 muted, 차이 small. 코드 줄은 들여 쓰고 왼쪽 2px line 선, 줄 사이 점선.
- 색 칸 표: `border-separate` 3px 간격, 칸 높이 34px, 색은 시간대별 접수 `HEAT_TONE`과 같은 st-h0~h5(값 글 + 11px 건수 글), 넘치면 `overflow-x-auto`.
- 위 고르기 상자·줄 만들기 상자: canvas 바탕 rounded-control, 줄 이름 칸 84px 600 ink-2, 단추는 앱 단추 묶음·작은 테두리 단추 클래스, 안 눌린 원장님 단추는 점선 테두리·옅은 색.
- 고르기: 네이티브 `<select>`(앱 고르기 클래스). 처음 기준 = 이름에 `주사`가 든 첫 묶음 → 없으면 첫 묶음. 보기가 바뀌어 고른 열쇠가 없어지면 처음 값. 견줄 원장님은 보기의 원장님 목록이 바뀌면 처음 값.
- `묶음 고치기`: 글자 단추 모양 `<a href="#{rxId}">`.
- 숫자 모양: AC-9905.11. 총투여량은 `toLocaleString('ko-KR', { maximumFractionDigits: 3 })`.

## 시안과 다른 곳
1. 제목 단계: 시안은 h3·h4와 굵은 글 줄, 앱은 카드 안 칸이라 h3·h4·h5.
2. `묶음 고치기`: 고치기 창은 '묶음별 추세' 안에 있으므로 '처방' 칸으로 옮겨 가는 링크.
3. 글자: 조사(를/는)가 묶음 이름에 따라 달라지므로 `{기준} 기준은 {기준} 다시 받은 날만`.
4. 상태: '옛 도우미'·'원장님 한 분'은 '원장님별'과 같은 글. 기준 날 0·센 날 0 안내, 줄 20개·코드 30개 한도, 저장 실패 줄을 더함.
5. 기본 묶음에 '주사'·'수액'을 더하지 않는다(시안 1판 notes 4번): 기본 묶음은 저장된 묶음이 없을 때만 쓰여 물금에는 안 들어가고 매출 탭 시험(AC-006.3·AC-1204.1)까지 바뀐다.
6. 원장님 차례: 시안은 고정. 실제는 진료 건 많은 차례이고 색도 그 차례.
7. 시안 위 기간 단추는 그림일 뿐이고 실제는 통계 탭 지금 단추(최근 7일·30일·90일·12개월·기간 고르기)를 그대로 쓴다(이 칸에 기간 고르기를 따로 두지 않는다).
8. 요일 칸: 시안은 월~토 고정, 실제는 진료 건이 있는 요일만.
9. 숫자 표 보기: 시안 3판에 있던 [숫자 표 보기]는 5판부터 없다(값 글이 늘 보임).
10. 종류 이름: 코드에서는 신환 줄을 'fresh'라 부른다(화면 글자와 상관없음).
11. 만들며 정한 것(TASK-5): `sections/` 아래는 `lib/storage`를 못 부르므로(AC-513.9 시험) `useDoctorLines(store)`가 저장 함수를 인자로 받고 StatsScreen이 넘긴다. 처방 이름 목록(`rxCatalog`)은 StatsSections가 만든다. 막대 모서리는 토큰 `rounded-control`(4px), 색 칸 건수 글은 `text-caption`(12px) — 2px·11px 토큰이 없어서. 화면 이름은 그 답을 셀 때 보낸 줄로 붙인다(줄을 더하고 새 답이 올 때까지 옛 답 그대로).

## 시험
- `doctorRx.test.ts`: 원장님 고르기(같은 날 둘 → 작은 코드, 없음 → 미지정, p = -1 뺌), 원장님 차례, 기간 끝 날 포함, 칸 셋(요일·달·빈 달), 대소문자·빼는 처방, 두 묶음 함께 → 두 칸, only, 30일 창(d+30 = end 셈, d+31 waiting), 7·14·30 경계, 방문/기준 차이, 횟수(1·2·3·4 이상, 첫 기준 날 원장님), 신환 줄(모든·코드 하나·묶음, cohort 창), 비교 건수·코드·0줄 뺌, 양 합·반올림·양 없음 null, 한 분 → one, 결과에 차트·날짜·진료의 코드 없음.
- `StatsSql.test.cs`·`StatsRows.test.cs`·`StatsExtra.test.cs`: DoseRowsSql 글자·IsAllowed·Sections 수, 가짜 DB로 양 줄 모양·반올림·null 칸 0, v6 열쇠 차례(`doses` 맨 끝), v5 열쇠 값 그대로.
- `helperData.test.ts`·`jobs.test.ts`·`statsClient` 시험: v6 받음·doses 검사 실패마다 BAD-REPLY·v5 답 양 null, 줄 실어 보냄, doctorRx 있음/없음, 옛 열쇠 그대로, 메시지에 진료의 코드 없음.
- `statsDoctorLines.rls.test.ts`·`doctorLines.test.ts`·`validate` 시험: 표 권한·제약, 저장 함수 오류 번호.
- `DoctorRxSection.test.tsx`(+ `DoctorLineEditor`·`DoctorBars`): 글자 그대로, 처음 기준, 원장님 단추·다섯 분, 나눠 보기 셋, 막대 폭·색 차례·흐림·차이, 색 칸 단계, F/U 단추, 날수 단추, 줄 만들기(찾기·묶기·하나씩·빼기·한도·실패), 비교 펼침·요약, 총투여량·양 없음, 상태 넷, 이름 없는 열쇠 뺌.
- `StatsScreen.test.tsx`: 진료 운영 칸 차례(AC-9905.1)로 AC-4411.1·AC-6107.3 두 시험을 고치고, 줄이 묻기에 실리는지.

## 위험
- 물금이 접수 때 진료의를 원장님별로 고르지 않으면 'one' 안내가 나온다. 그때 진료실 기준을 다시 꺼낸다(범위 밖).
- 웹보다 도우미 0.17.0을 먼저 깔면 통계 불러오기가 깨진다 → 위 '올리는 차례'. 표 SQL을 붙이기 전에 웹을 올리면 줄 읽기만 실패하고(오류 한 줄) 나머지는 보인다.
- 우리 의원은 2024-04~2025-02 기록으로 실제 확인(배포 뒤 사용자), 그 전에는 합성 자료 하네스로 화면 확인.
