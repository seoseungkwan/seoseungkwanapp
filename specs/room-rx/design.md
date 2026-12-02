# 설계: 통계 '원장님별 진료'

기준 시안: `docs/mockups/room-rx/index.html`(2026-12-02 승인, notes.md). 도우미·서버·SQL은 바뀌지 않는다.

## 자료 흐름
```
비트 PC [비트에서 불러오기] → stats.rows 답(v3+: 진료 줄 rows · 접수 줄 visits · doctors)
  → Worker 메모리 BitMemory { consumption, extra.visits, extra.doctors, groups(불러올 때 실린 묶음), range }
  → 세 칸 보기 묻기(sectionsJob) → ready.doctorRx = doctorRx({...})   ← 새로 더함
  → 화면 DoctorRxSection (묶음 열쇠 → 이름은 화면에서)
```
- 진료 줄 `ConsumptionRow{patient, date, rxCode}`와 접수 줄 `VisitLine{p, d, doc}`는 같은 환자 번호(`createPatientIds`)·같은 날짜 모양(YYYY-MM-DD)이라 (환자, 날)로 잇는다.
- 묶음은 불러올 때 실린 `bit.groups`(열쇠 = `groupKey` 지문, 처방 없는 묶음은 안 실림)를 쓴다. '몇 번까지 받나'(`dropoffOf`)와 같다. 그래서 묶음을 고치면 다시 불러와야 맞다(사용자가 treatment-trend에서 받아들인 규칙).
- 다시 온 환자의 끝 날 = `bit.range.to`(불러온 범위 끝). '몇 번까지 받나'가 `asOf = range.to`로 끝난 환자를 가리는 것과 같다.

## 파일
| 파일 | 하는 일 |
|---|---|
| `src/lib/analytics/doctorRx.ts` (새) | 순수 함수 `doctorRx(input): DoctorRxView`와 타입. 환자 자료 구역 규칙(네트워크·console·저장소·React 없음) |
| `src/types/stats.ts` | `BitSectionsView` ready에 `doctorRx?: DoctorRxView` 한 칸(주석: 묶음이 실렸을 때만) |
| `src/workers/stats/jobs.ts` | `sectionsJob`: `bit.groups.length > 0`이면 `view.doctorRx = doctorRx({ from, to, end: bit.range.to, rows: bit.consumption, visits: extra.visits, doctors: extra.doctors, groups: bit.groups })` |
| `src/components/stats/sections/DoctorRxSection.tsx` (새) | 칸 그리기. 기준 묶음·단추 상태는 `useState`만 |
| `src/components/stats/sections/StatsSections.tsx` | 진료 운영 칸에서 `DoctorsSection` 바로 뒤에 `DoctorRxSection`(같은 조건 `bitShown !== undefined`, 의사랑 갈래에는 없음). `groups.groups`를 넘김 |

## 타입 (doctorRx.ts)
```ts
export type DoctorRxInput = {
  from: string; to: string; end: string            // 고른 기간 · 불러온 범위 끝(YYYY-MM-DD)
  rows: readonly ConsumptionRow[]; visits: readonly VisitLine[]
  doctors: ReadonlyMap<string, string | null>; groups: readonly RxGroupDef[]
}
export type DoctorMixRow = { name: string; base: number; with: number[]; only: number }   // with = DoctorRxBase.with 차례
export type DoctorFuRow = { name: string; counted: number; d7: number; d14: number; d30: number; days: number }
export type DoctorRxBase = {
  key: string; with: string[]                       // 기준 묶음 열쇠 · 함께 본 묶음 열쇠(불러온 차례, 기준 뺌)
  rows: DoctorMixRow[]; total: DoctorMixRow          // total.name = '전체'
  fu: { any: DoctorFuRow[]; same: DoctorFuRow[]; anyTotal: DoctorFuRow; sameTotal: DoctorFuRow }
  waiting: number
}
export type DoctorRxView = { kind: 'one' } | { kind: 'ready'; bases: DoctorRxBase[] }
```

## 셈 (AC-9901.x)
1. 접수 줄에서 (p ≥ 0) `(p, d) → 원장님 코드`(null 아닌 가장 작은 코드, 없으면 null)와 `p → 접수 날 정렬 목록`을 만든다. 고른 기간 접수의 서로 다른 null 아닌 코드 수가 1 이하면 `{kind:'one'}`.
2. 진료 줄을 `(p, d) → 코드 목록`으로 묶는다(불러온 범위 전체 — 다시 받음 찾기에 기간 뒤 날도 필요).
3. 환자·날마다 맞은 묶음 열쇠 집합 = `groups.filter(g => groupMatches(g, codes))`. 같은 열쇠 묶음이 둘이면 앞 것만(지금 `namesOf`와 같은 셈).
4. 묶음 B마다: 기간 안 B가 맞은 (p, d)가 기준 날. 원장님 = 1의 표(없으면 null → `진료의 미지정`). `with[i]`·`only`를 센다.
5. 다시 온 환자: `addDays(d, 30) ≤ end`인 기준 날만. any = 그 환자 접수 날 목록에서 d 뒤 첫 날, same = 그 환자 B 맞은 날 목록에서 d 뒤 첫 날. `diffDays(d, next)`(dates.ts)로 g.
6. 이름 = `doctors.get(code) ?? code`, null → `진료의 미지정`. 차례 = base 내림, 같으면 `localeCompare(…, 'ko')`. fu 줄 차례도 같다(센 날 0인 줄도 둔다).
- 날짜 견주기는 `compareYmd`·`addDays`·`diffDays`(src/lib/analytics/dates.ts)만 쓴다.
- 크기: 한 달 2천 접수 · 묶음 10개면 (p,d) 몇 천 × 10 — 기간마다 다시 세도 가볍다.

## 화면 (AC-9903.x)
- 틀: `Section`(parts.tsx, h3) 안에 두 부분(`h4`) + `Note`. 빈 상태는 `bitState`/`BitNoteSection`/`EmptyNote`(PatientMixSection·parts.tsx) 그대로.
- `묶음 고치기`: 글자 단추 모양의 `<a href="#{RX_ID}">`('처방' 칸 id, StatsSections의 상수). 창을 열지 않는다.
- 고르기: 네이티브 `<select>`(앱 `classes.ts`의 기존 고르기 모양이 있으면 그것), label `기준 묶음`. 처음 값 = 이름에 `주사`가 든 첫 묶음(sortOrder) → 없으면 첫 묶음. 보기가 바뀌어(기간 바꿈) 고른 열쇠가 사라지면 처음 값으로.
- 단추 묶음: 기존 단추 묶음 모양(FollowupTool `SEG_*`처럼 쓰는 클래스, aria-pressed).
- 표: 기존 숫자 표 모양(DoctorsSection 표와 같은 클래스), 숫자 오른쪽 맞춤, 첫 칸 왼쪽. 칸 글자: 비율(semibold ink) · 막대(72×6px, rounded 2px, 바탕 canvas) · 건수(caption muted). '전체' 줄 위 선 line-strong, semibold.
- 흐림: 분모 < 10인 줄의 비율·건수를 `text-faint`.
- 묶음 이름: `groupKey(group.codes, group)` → 이름 표(처방 있는 묶음, sortOrder, 같은 열쇠는 앞 묶음). 이름 표에 없는 base·with 열쇠는 뺀다(칸에서 빠지면 '{기준}만' 글의 이름 목록도 남은 묶음만).

## 시안과 다른 곳
1. 제목 단계: 시안은 h2·h3, 앱은 카드 안 칸이라 h3·h4.
2. `묶음 고치기`: 시안은 같은 창이 열린다고 적었으나 '처방' 칸으로 옮겨 가는 링크로 한다(고치기 창은 '묶음별 추세' 안에 있고 찾기 목록·건수 셈이 그 칸에 묶여 있음).
3. 함께 본 묶음: 시안은 예로 셋(도수치료·체외충격파·수액)만 그렸다. 실제는 기준을 뺀 실린 묶음 모두다.
4. 글자: 조사(를/는)가 묶음 이름에 따라 달라지므로 `{기준}를 받은 날` → `{기준} 받은 날`, `30일이 다 지나지 않은 {기준}는` → `30일이 다 지나지 않은 날은`. 맨 끝 글 '처방별 추세' → 지금 탭 이름 '묶음별 추세', 그리고 `묶음을 고친 뒤에는 다시 불러와야 맞게 나와요.`를 더함.
5. 상태 글: '옛 도우미'·'원장님 한 분'은 '원장님별'과 같은 안내 글을 쓴다. '기준 묶음 비어 있음'은 처방 없는 묶음이 실리지 않으므로 '처방 묶음이 없어요'(묶음이 하나도 없을 때)로 바꾸고, 기준 날 0·센 날 0 안내를 더함.
6. notes.md 4번(기본 묶음에 '주사'·'수액' 더함)은 하지 않는다: 기본 묶음은 저장된 묶음이 없을 때만 쓰여 이미 묶음이 있는 병원(물금)에는 안 들어가고, 매출 탭 기본 묶음 시험(AC-006.3·AC-1204.1)까지 바뀐다. 병원이 [묶음 고치기]에서 '주사'·'수액' 묶음을 만든다.

## 시험
- `doctorRx.test.ts`: 원장님 고르기(같은 날 둘 → 작은 코드, 코드 없음 → 미지정, p = -1 뺌), 기간 끝 날 포함, 대소문자·빼는 처방, 두 묶음 함께 → 두 칸, only, 30일 창 끝(d+30 = end는 셈, d+31은 waiting), 7·14·30 경계(7일째·8일째), any/same 차이, 30일 넘어 온 날, 평균 합, 한 분 → one, 이름 없음 → 코드, 줄 차례, 결과에 코드·날짜 없음.
- `jobs.test.ts`: 묶음 있음 → doctorRx 있고 함수 결과와 같음, 묶음 없음 → 열쇠 없음, 옛 열쇠 값 그대로, 메시지에 코드 없음.
- `DoctorRxSection.test.tsx`: 글자 그대로(머리·아래 글·끝 글), 처음 기준(주사 든 묶음 / 첫 묶음), 기준 바꾸면 머리·표가 바뀜, 단추 aria-pressed, 비율·평균 버림·– , 흐림, 막대 색, 상태 다섯, 이름 표에 없는 열쇠 뺌, 링크 href.
- `StatsScreen.test.tsx`: 진료 운영 칸 차례(AC-9903.1)로 AC-4411.1·AC-6107.3 두 시험을 고친다.

## 위험
- 물금이 접수 때 진료의를 원장님별로 고르지 않으면 'one' 안내가 나온다(사용자에게 알림). 그때는 진료실 기준을 다시 꺼낸다(범위 밖).
- 우리 의원은 원장님이 한 분이라 실제 화면 확인은 합성 자료(하네스)로만 한다.
