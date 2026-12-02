# 설계: 통계 '원장님별 진료'

기준 시안: `docs/mockups/room-rx/index.html` 3판(2026-12-02 승인, notes.md). 서버·Supabase는 바뀌지 않는다. 도우미는 양 줄 하나를 더 보낸다(0.17.0).

## 자료 흐름
```
비트 PC [비트에서 불러오기] → 도우미 stats.rows 답 v6(rows · visits · doctors · … · pays · doses)
  → helperData.parseStatsRows(v6 검사) → Worker 메모리 BitMemory { consumption, extra.visits, extra.doctors, groups, range, doses }
  → 세 칸 보기 묻기(sectionsJob) → ready.doctorRx = doctorRx({...})            ← 새로 더함
  → 화면 DoctorRxSection(묶음 열쇠 → 이름, 처방 이름은 화면에서)
```
- 진료 줄 `ConsumptionRow{patient, date, rxCode}`, 접수 줄 `VisitLine{p, d, doc}`, 양 줄은 같은 환자 번호(`createPatientIds`)·같은 날짜 모양이라 (환자, 날)·(환자, 날, 코드)로 잇는다.
- 묶음은 불러올 때 실린 `bit.groups`(열쇠 = `groupKey` 지문, 처방 없는 묶음은 안 실림)를 쓴다('몇 번까지 받나'와 같음).
- 다시 온 간격의 끝 날 = `bit.range.to`('몇 번까지 받나'의 `asOf = range.to`와 같음).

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
  - 2026-12-02 실제 DB 읽기 전용 확인: `OdrQty`·`OdrDtrQty` decimal(8,3), `OdrDay` smallint, 하루 처방 코드별 합이 예상 모양(먹는 약 2 × 14일 = 28, 주사 0.2 등).
- `StatsExtra`(StatsRows.cs)가 읽어 `StatsDoseLine(chart, day, code, qty)` 목록으로 두고, `StatsPayload.Version = 6`, `pays` 뒤 맨 끝에 `doses` 배열(`[차트, YYYYMMDD, 코드, 양]`, 양은 소수 셋째 자리 반올림 숫자).
- 판 번호 0.16.1 → 0.17.0(`helper/Directory.Build.props`, `versions.ts` `LATEST_HELPER`, 판 번호를 박은 시험: `grep -rn "0.16.1" helper/tests src/lib/bridge`).
- **올리는 차례**: 옛 웹은 v6 답을 `E-BRIDGE-BAD-REPLY`로 거절한다. 그래서 웹 배포를 먼저(또는 같은 날) 하고, 그 뒤에 의원 PC에 0.17.0을 깐다. 새 웹은 v2~v6을 모두 받는다.

## Worker (REQ-9903)
- `helperData.ts`: v6 열쇠 = v5 열쇠 + `pays`·`doses`(둘 다 있음). patientDays 칸 수는 v5와 같다(6). `checkDoses`: 칸 넷, 날짜 8자리, 코드 글자(지금 `isCode`), 유한 숫자, (차트, 날)이 진료 줄 쌍 안에 있음. `toStatsExtra` 또는 새 `toDoses`가 `DoseLine{p, d, code, qty}`로 바꾼다.
- `jobs.ts` `BitMemory.doses: DoseLine[] | null`(v6만). 진료 줄(`consumption`)과 같은 때 남고 같은 때 바뀐다(`keep` 규칙 그대로).
- `sectionsJob`: `bit.groups.length > 0`이면 `view.doctorRx = doctorRx({ from, to, end: bit.range.to, rows: bit.consumption, visits: extra.visits, doctors: extra.doctors, groups: bit.groups, doses: bit.doses })`.

## 셈 `src/lib/analytics/doctorRx.ts` (REQ-9901)
```ts
export type DoctorRxInput = {
  from: string; to: string; end: string
  rows: readonly ConsumptionRow[]; visits: readonly VisitLine[]
  doctors: ReadonlyMap<string, string | null>; groups: readonly RxGroupDef[]
  doses: readonly DoseLine[] | null
}
export type RxDoctor = { name: string; visits: number }                 // 진료 건, 원장님 차례(AC-9901.3)
export type Interval = { counted: number; d7: number; d14: number; d30: number; days: number }
export type Times = { patients: number; times: [number, number, number, number]; sum: number }
export type DoctorRxBase = {
  key: string; with: string[]                                           // 기준 열쇠 · 함께 본 열쇠(불러온 차례, 기준 뺌)
  base: number[]; withCounts: number[][]; only: number[]               // [원장님] / [묶음][원장님]
  interval: { visit: Interval[]; base: Interval[] }; waiting: number   // [원장님]
  times: { visit: Times[]; base: Times[] }                             // [원장님]
}
export type RxCompareCode = { code: string; counts: number[]; doses: number[] | null }
export type RxCompareGroup = { key: string; counts: number[]; codes: RxCompareCode[] }
export type DoctorRxView =
  | { kind: 'one' }
  | { kind: 'ready'; doctors: RxDoctor[]; bases: DoctorRxBase[]; compare: RxCompareGroup[] }
```
- 모든 `[원장님]` 배열은 `doctors` 차례다. '전체'는 화면이 더한다(비율은 합으로 다시 나눔).
- 차례: (1) 접수 줄(p ≥ 0) → `(p,d) → 원장님`(null 아닌 가장 작은 코드)과 `p → 접수 날 집합`, (2) 진료 줄 → `(p,d) → 코드 집합`(불러온 범위 전체), (3) `(p,d) → 맞은 묶음 열쇠 집합`, (4) 기간 안 `(p,d)`(접수 또는 진료 줄이 있는 날)로 원장님 진료 건과 차례, (5) 기준 묶음마다 기준 날·함께·only·간격(끝 날 `end`)·횟수, (6) 처방별 비교(묶음 열쇠별·코드별 건수, 양은 `(p,d,code)` 합).
- 날짜 견주기는 `compareYmd`·`addDays`·`diffDays`(src/lib/analytics/dates.ts)만. 환자 자료 구역 규칙(네트워크·console·저장소·React 없음).
- 크기: 한 달 2천 접수 · 묶음 10개면 (p,d) 몇 천 × 10 — 기간마다 다시 세도 가볍다.

## 화면 `src/components/stats/sections/DoctorRxSection.tsx` (REQ-9904)
- 자리: StatsSections '진료 운영' 칸, `DoctorsSection` 바로 뒤, 같은 조건(`!uis && bitShown !== undefined`). props: `view`(BitSectionsShown), `groups`(StatsRxGroup[]), `names`(처방 코드 → 이름, `rxCatalog`로 만든 것), `rxId`('처방' 칸 id).
- 틀: `Section`(h3) · 부분 h4 · 작은 머리 h5(small 600 + muted 덧글) · `Note` · 빈 상태는 `bitState`/`BitNoteSection`/`EmptyNote`.
- 막대 그림 부품 `DoctorBars`(같은 파일 또는 `DoctorBars.tsx`): 줄 = { 이름, 원장님별 {a, b, extra?} }, 단위('건'|'명'). 그리드 `168px | 1fr | 96px`, 막대 트랙 canvas·높이 10px·rounded 2px, 채움 `bg-cat-n`(inline style은 % 폭만), 값 글 caption ink-2(비율 small 600 ink), 흐림 muted, 차이 small. 코드 줄은 들여 쓰고 왼쪽 2px line 선, 줄 사이 점선.
- 범례: 12px 네모 + 이름(small ink-2), `aria-hidden`(값 글 옆 sr-only 이름이 대신).
- [숫자 표 보기]: 글자 단추 + 아래 화살표(`aria-expanded`), 표는 DoctorsSection 표 클래스, `overflow-x-auto`.
- 고르기: 네이티브 `<select>`(앱에 있는 고르기 클래스), label `기준 묶음`. 처음 값 = 이름에 `주사`가 든 첫 묶음(sortOrder) → 없으면 첫 묶음. 보기가 바뀌어 고른 열쇠가 없어지면 처음 값.
- 단추 묶음: 기존 단추 묶음 클래스(aria-pressed).
- `묶음 고치기`: 글자 단추 모양 `<a href="#{rxId}">`.
- 요약 상자: canvas 바탕, rounded-control, 12·16px 안 여백, small ink-2, 묶음 이름 600.
- 숫자 모양: AC-9904.6. 총투여량은 `toLocaleString('ko-KR', { maximumFractionDigits: 3 })`.

## 시안과 다른 곳
1. 제목 단계: 시안은 h3·h4와 굵은 글 줄, 앱은 카드 안 칸이라 h3·h4·h5.
2. `묶음 고치기`: 고치기 창은 '묶음별 추세' 안에 있으므로 '처방' 칸으로 옮겨 가는 링크.
3. 글자: 조사(를/는)가 묶음 이름에 따라 달라지므로 `주사 기준은 주사를 다시 받은 날만` → `{기준} 기준은 {기준} 다시 받은 날만`. 맨 끝 글에 '묶음을 고친 뒤에는 다시 불러와야 맞게 나와요.'를 더함(시안 3판에 이미 있음).
4. 상태: '옛 도우미'·'원장님 한 분'은 '원장님별'과 같은 글. '묶음 없음'은 처방 없는 묶음이 실리지 않으므로 묶음이 하나도 없을 때만. 기준 날 0·센 날 0·waiting 안내를 더함.
5. notes.md 1판 4번(기본 묶음에 '주사'·'수액' 더함)은 하지 않는다: 기본 묶음은 저장된 묶음이 없을 때만 쓰여 묶음이 이미 있는 병원(물금)에는 안 들어가고, 매출 탭 기본 묶음 시험(AC-006.3·AC-1204.1)까지 바뀐다.
6. 원장님 차례: 시안은 고정 둘. 실제는 진료 건 많은 차례이고 색도 그 차례.
7. 처방별 비교 코드 줄 차례: 건수 합 큰 차례. 처방 이름은 화면이 아는 이름이 있을 때만.

## 시험
- `doctorRx.test.ts`: 원장님 고르기(같은 날 둘 → 작은 코드, 없음 → 미지정, p = -1 뺌), 원장님 차례, 기간 끝 날 포함, 대소문자·빼는 처방, 두 묶음 함께 → 두 칸, only, 30일 창(d+30 = end 셈, d+31 waiting), 7·14·30 경계, 방문/기준 차이, 30일 넘음, 횟수(1·2·3·4 이상, 첫 기준 날 원장님, 방문 = 접수 ∪ 기준 날), 비교 건수·코드·양 합·양 없음 null, 코드 0줄 뺌, 한 분 → one, 결과에 차트·날짜·진료의 코드 없음.
- `StatsSql.test.cs`·`StatsRows.test.cs`·`StatsExtra.test.cs`: DoseRowsSql 글자 그대로·IsAllowed·Sections 수, 가짜 DB로 양 줄 모양·반올림·null 칸 0, v6 열쇠 차례(`doses` 맨 끝), v5 열쇠 값 그대로.
- `helperData.test.ts`: v6 받음·doses 검사 실패마다 BAD-REPLY·v5 답 양 null. `jobs.test.ts`: doctorRx 있음/없음, 옛 열쇠 그대로, 메시지에 진료의 코드 없음.
- `DoctorRxSection.test.tsx`: 글자 그대로, 처음 기준, 기준 바꿈, 단추, 표 펼침, 묶음 펼침, 비율·평균·차이 버림, 흐림, 색 차례, 상태 넷, 이름 없는 열쇠 뺌, 총투여량 – 와 덧글, 링크.
- `StatsScreen.test.tsx`: 진료 운영 칸 차례(AC-9904.1)로 AC-4411.1·AC-6107.3 두 시험을 고친다.

## 위험
- 물금이 접수 때 진료의를 원장님별로 고르지 않으면 'one' 안내가 나온다. 그때 진료실 기준을 다시 꺼낸다(범위 밖).
- 웹보다 도우미 0.17.0을 먼저 깔면 통계 불러오기가 깨진다 → 위 '올리는 차례'.
- 우리 의원은 2024-04~2025-02 기록으로 실제 확인(배포 뒤 사용자), 그 전에는 합성 자료 하네스로 화면 확인.
