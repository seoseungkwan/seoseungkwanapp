# 설계: 컨설팅 탭

> 화면 글은 "~요"로 끝내고 '의원'이라 쓴다(원장님용 보고서 종이 안만 '~습니다' 허용). 숫자는 버림. 새 npm 패키지·새 토큰·새 @keyframes 없음.

## 1. 구조

```
src/types/consulting.ts                 타입 하나로 모음(§4)
src/lib/consulting/*.ts                 순수 셈(네트워크·React·supabase·console·저장소 없음, source.test.ts가 봄)
src/lib/storage/consulting.ts           읽기 함수 다섯 부르기 + 칸 검사 → ClinicSeries·ClinicFacts·MonthBoard
src/lib/storage/consultingNotes.ts      기록 표 여덟 읽기·저장·지우기(브라우저 → RLS)
src/lib/storage/consultingFiles.ts      바구니 올리기·받기·지우기
src/components/consulting/              provider.tsx(자료 기억) · Nav · Frame · parts/ · 화면 아홉 폴더
src/app/(app)/consulting/**/page.tsx    주소 아홉 + layout.tsx
src/app/api/ai/consulting/              route.ts · generate.ts · load.ts
src/lib/ai/consulting/                  input.ts · prompt.ts · output.ts (순수)
supabase/migrations/20261213300000_consulting.sql
```

- 앱에는 왼쪽 사이드바가 없고 위쪽 탭 띠가 있다 → 탭 띠 맨 끝에 [컨설팅], `/consulting` **안에서** 왼쪽 세로 메뉴(폭 w-48)를 둔다. 본문은 `data-wide-page`로 넓게 쓴다.
- 관리자 화면 판정 두 곳(`viewPaths.ts isAdminScreen` · `viewKey.ts`)에 `/consulting`을 넣어 다른 의원을 보는 중에도 저장이 된다.
- 주소: `/consulting`(상황실) `/analysis` `/meeting` `/journey` `/simulator` `/benchmark` `/work` `/outcome` `/report`.

## 2. 표

`supabase/migrations/20261213300000_consulting.sql` 그대로다. 표 아홉 · 정책 = admins 줄이 있는 사람만 · 기록(logs)은 트리거와 메모만 · 만든 사람/시각 칸은 insert·update 권한 없음 · 바구니 `consulting-files`(비공개, 20MB, uuid 이름).
기록 표에는 '보는 중' restrictive 정책을 붙이지 않는다(병원 원장이 못 보는 관리자 공책이라 보는 의원과 상관없다).

## 3. 읽기 함수

### 3-1 consulting_series(ids, from, to) — 의원마다 한 줄, 800일까지
`row = { sales:[], stats:[], sunap:[], appts:[], covers:[] }`, 배열 칸 차례는 SQL 주석 그대로.
### 3-2 consulting_facts(ids, from, to)
`row = { joined_on, emr, hours, closed_dates, doctors[{id,name}], members[{id,job,employment,weekly_hours,hired_on,left_on}], pay[{month,staff_id,amounts,incentives,adjust}], pay_items, employer[[month,원]], plans[{staff_id,from_day,week,sat_rotation}], groups[…], sunap{block_group,pt_group}|null, goals[…], ads[…], offs[[day,doctorId,part]], saves[[period_key,as_of]] }`
### 3-3 consulting_board(id, key) — `admin_snapshot_rows`와 같은 row(자르지 않음, people.staff만 빈 목록)
### 3-4 consulting_months(ids) — `row = { months:[{period_key,as_of,span,docs,doc_keys,fresh{all,byDoc},keep,flow,lines,mix}] }`
### 3-5 consulting_inj(id) — `row = { month, grp, loaded_to, page }` 새 달부터 13줄

## 4. 타입(src/types/consulting.ts)

```ts
export type Clinic = { id: string; name: string; own: boolean; region: string }
export type DayRow = {
  day: string
  visits: number | null; fresh: number | null; first90: number | null; back: number | null   // back = visits − fresh
  revenue: number | null; rough: boolean                                                     // total ?? rough_total
  insured: number | null; nonPay: number | null; other: number | null                        // 급여(공단+본인) · 비급여 · 기타. 나눔 확인 필요면 null
  cohort: number | null; back7: number | null; back14: number | null; back30: number | null  // 그날 신환 무리와 다시 온 사람
  partial: boolean
  sunap: SunapRow | null
}
export type SunapRow = { fresh: number; first90: number; back: number; block: number; pt: number; rsvFresh: number; rsvFirst90: number; blockFresh: number; blockFirst90: number; blockBack: number }
export type ApptRow = { day: string; kindId: string; kind: string; n: number; came: number; noshow: number; cancel: number; moved: number }
export type ClinicSeries = { id: string; from: string; to: string; days: DayRow[]; appts: ApptRow[]; covers: DateRange[]; lastDay: string | null }
export type JobPay = { count: number; total: number }
export type MonthPay = { month: string; staff: number; employer: number | null; byJob: Partial<Record<StaffJob, JobPay>> }
export type ClinicFacts = {
  id: string; joinedOn: string; emr: 'bit' | 'uisarang' | 'other'
  hours: DayHours[]; hoursSaved: boolean; closedDates: string[]
  doctors: { id: string; name: string }[]
  members: { id: string; job: StaffJob; employment: Employment; weeklyHours: number; hiredOn: string; leftOn: string | null }[]
  pay: MonthPay[]                       // lineTotal로 더함(새 달 먼저 아님 — 달 차례)
  plans: ScheduleWeekPlan[]
  groups: StatsRxGroup[]; blockKey: string | null; ptKey: string | null   // groupDefs의 groupKey
  goals: { month: string; visits: number | null; fresh: number | null; revenue: number | null }[]
  ads: AdCost[]; offs: { day: string; doctorId: string; part: 'am' | 'pm' | null }[]
  saves: Record<string, string>         // 기간 열쇠 → asOf
}
export type MonthDoctor = { key: string | null; name: string; patients: number; fresh: number; visits: number; days: number; amount: number | null; nonPay: number | null; revisit: FreshCounts | null }
export type MonthBoard = { month: string; asOf: string; full: boolean; doctors: MonthDoctor[]; fresh: FreshCounts | null; keep: KeepCounts | null; lines: Record<string, RxLineTotals>; mix: Record<string, [visits: number, won: number]>; flow: FlowMonth | null }
export type ClinicInfo = { id: string; manager: string | null; openedOn: string | null; district: string | null; doctors: number | null; beds: number | null; rooms: number | null; memo: string | null }
export type CostRow = { id: string; month: string; rent; mgmt; interest; lease; material; outsourcing; other; doctorPay; staffPay: number | null; note: string | null }   // 금액 모두 number | null
export type Visit = { id; clinicId; kind: VisitKind; status: 'planned'|'done'|'canceled'; day; nextDay: string|null; title; attendee; summary; requests: string|null; state: MeetingState|null; createdAt }
export type Task = { id; clinicId; visitId; kind: 'problem'|'request'|'task'; category: TaskCategory; title; detail; owner; priority: 'high'|'mid'|'low'; due; status: TaskStatus; doneOn; metric: MetricId|null; target: number|null; startedOn; verdict; verdictNote; shared: boolean; createdAt; updatedAt }
export type TaskLog · Saving{taskId,clinicId,month,amount,note} · ConsultFile · SavedScenario · SavedReport
/** 셈 모듈이 받는 의원 하나의 자료 */
export type ClinicInput = { clinic: Clinic; series: ClinicSeries; facts: ClinicFacts | null; months: MonthBoard[]; info: ClinicInfo | null; costs: CostRow[]; today: string }
export type Basis = 'actual' | 'adjusted' | 'estimate'   // 화면 꼬리표 실제 · 보정 · 추정
export type Value = { value: number; basis: Basis; days: number; missing: number } | { value: null; why: string }
```
내원·신환은 `stats`가 먼저, 없으면 `sales`의 visits·new_patients. 재방문 네 칸은 stats만.

## 5. 지표(lib/consulting/metrics.ts)

`METRICS: Record<MetricId, { id, name, unit:'원'|'명'|'건'|'%'|'일', better:'up'|'down'|null, plain: string, daily: boolean }>` + `metricOf(id, input, range): Value`.

| id | 이름 | 셈 |
|---|---|---|
| revenue | 매출 | dayRevenue 합 |
| revenuePerDay | 하루 평균 매출 | 매출 ÷ 매출을 아는 문 연 날 |
| visits / visitsPerDay | 내원 / 하루 평균 내원 | 합 / ÷ 문 연 날 |
| fresh / freshPerDay | 신환 / 하루 평균 신환 | |
| back / backPerDay | 재진 | 내원 − 신환 |
| openDays | 문 연 날 | |
| perVisit | 1회 진료비 | 둘 다 아는 날의 매출 ÷ 내원(원 미만 버림) |
| freshShare | 신환 비율 | 신환 ÷ 내원 |
| revisit7·14·30 | 신환 재방문율 | 다시 온 ÷ 무리, 그 날수가 다 지난 날만(오늘 − n일보다 앞) |
| nonPayShare | 비급여 비중 | 나눔을 아는 날만 |
| rsvFresh | 다음 예약 잡은 신환 | rsvFresh ÷ 수납일지 신환 |
| noshowRate·cancelRate | 안 옴·취소 | n 가운데, 오늘 전 날만 |
| blockRate·ptRate | 블락·물리치료 비율 | 수납일지 ÷ 내원 |
| laborCost·laborRatio | 인건비·인건비율 | 달 단위. 직원 탭 급여(+회사 부담금) → 없으면 비용 표 staffPay → 없으면 null. 비율 = (직원 + 원장 급여 칸은 넣지 않음) ÷ 매출 |
| revenuePerStaff·revenuePerDoctor | 직원·원장 1인당 매출 | 정규·계약 재직자 수(그 달 말) / 원장님 수(info.doctors → months 원장 줄 → facts.doctors) |
| adPerFresh | 신환 1명당 광고비 | 달 단위 |

`period.ts`: `type Compare = {kind:'prev'} | {kind:'yoy'} | {kind:'custom'; range}`; `compareRangeOf(range, compare, today)`; `bucketsOf(range, unit:'day'|'week'|'month'|'year')`; `quickRanges(today)`(이번 달·지난달·최근 30일·90일·12달·올해). 끝나지 않은 달은 같은 날까지. `sumOf(series, range)`가 §5 합을 한 번에 낸다(days·openDays·missing 포함). missing = 진료시간 설정으로는 문 여는 날인데 covers 밖이거나 줄이 없는 날.

## 6. 나눠 보기(decompose.ts)

매출 R = D × (f + b) × p. D 문 연 날(둘 다 아는 날), f·b 하루 신환·재진, p 1회 진료비. 네 요인 Shapley(24차례 평균) → 실수 몫을 원으로 버리고 남는 몇 원은 절댓값 가장 큰 요인에 더해 합 = 차이.
`decompose(input, now, prev): { total, parts:[{id:'days'|'fresh'|'back'|'fee', won, from, to}], used:{now,prev}, dropped:{now,prev}, sentences:string[] } | { why }`.
더 깊이: `splitByPay`(급여·비급여·기타 차이), `splitByDoctor`·`splitByTreatment`(months나 board가 있을 때 원장님·묶음별 차이 — 서로 겹치지 않는 원장님 쪽만 합이 맞는다고 밝히고, 치료별은 겹칠 수 있다고 적음).

## 7. 신호(signals.ts)

창: `recent` = 마지막으로 끝난 월~일 4주, `prior` = 그 앞 4주, `lastYear` = recent − 364일. 모두 하루 평균으로 견준다. 문 연 날이 recent·prior 어느 쪽이든 10일 미만이면 4주 신호를 내지 않는다. 비율 신호는 두 비율 z ≥ 1.64도 함께 넘어야 한다.

| kind | 이름 | 주의 | 위험 |
|---|---|---|---|
| revenue | 하루 평균 매출이 줄었어요 | ≤ −8% | ≤ −15% |
| visits | 하루 평균 내원이 줄었어요 | −6% | −12% |
| freshStreak | 신환이 3주 이어 줄었어요(주마다 하루 평균, 4주 값이 계속 내려감, 시작 주 신환 ≥ 10명) | 합쳐 −15% | −30% |
| fee | 내원은 늘었는데 매출이 줄었어요(내원 ≥ +2%) | 매출 ≤ −2% | ≤ −8% |
| revisit | 신환 30일 재방문율이 떨어졌어요(다 지난 4주 무리와 그 앞 4주, 각 30명 이상) | −5%p | −10%p |
| doctorRevisit | {원장님} 신환 재방문율이 떨어졌어요(달 저장본 마지막 다 찬 달과 앞 석 달 합, 각 15명 이상) | −8%p | −15%p |
| labor | 인건비율이 올랐어요(급여가 있는 마지막 다 찬 달과 앞 석 달 평균) | +3%p | +5%p |
| cancel | {종류} 예약 취소가 늘었어요(recent와 그 앞 8주, 각 20건 이상) | +5%p | +10%p |
| noshow | {종류} 안 온 예약이 늘었어요 | +5%p | +10%p |
| rsv | 다음 예약을 잡고 간 신환이 줄었어요(각 20명 이상) | −8%p | −15%p |
| days | 문 연 날이 줄었어요(공휴일 차이를 뺀 뒤) | 2일 | 4일 |
| treatment | {치료} 건수가 크게 줄었어요(달 저장본, 앞 석 달 하루 평균, 달 30건 이상) | −30% | −50% |
| goal | 이번 달 목표에 못 미칠 것 같아요(goalPace 월말 예상 ÷ 목표, 10일 지난 뒤) | < 90% | < 75% |
| breakeven | 예상 매출이 한 달 비용보다 적어요(비용을 알 때만) | 100~105% | < 100% |
| stale | 숫자가 {n}일째 안 들어와요(문 여는 날 기준) | 3일 | 7일 |

`Signal = { kind, level:'danger'|'watch', title, detail, since, evidence:{label,value}[], rule:string, won:number|null(한 달 추정), doctor?, seasonal:boolean, ask:string(원장님께 여쭤볼 것), tip:string(개선 제안) }`. lastYear에도 같은 방향으로 주의 기준을 넘으면 한 단계 낮춤(주의면 신호에서 뺌 → `notes`에 남김).
`healthOf(input, work?): { status:'danger'|'watch'|'ok'|'none', signals, notes, score, reasons }`. score = Σ(위험 30·주의 10) + min(30, |won| ÷ 한 달 매출 × 100) + 늦은 중요 과제 × 5(최대 15) + (마지막 방문 60일 넘음 10). `rankClinics(healths)`.
`commonProblems(healths)`: 같은 kind가 2곳 이상 **이고** 의원의 30% 이상.

ask·tip 글에는 치료·재방문을 늘리라는 말이 없다(시험이 금지 낱말을 봄).

## 8. 예상(forecast.ts)

기준 = 어제까지 56일. 요일마다 문 연 날 가운데값 × 최근 흐름 배수(최근 28일 ÷ 앞 28일의 하루 평균, 0.85~1.15로 자르고 절반만 반영) × 작년 배수(작년 같은 30일 ÷ 작년 앞 56일, 있을 때만, 0.85~1.15, 절반). 날 범위 = 요일별 상대 오차의 20·80 백분위, 합의 범위 = 오차 제곱합. 쉬는 날 = 진료시간 null · closedDates · 공휴일(지난 1년 공휴일에 문 연 날이 절반 넘으면 연 것으로).
`forecast(input, days=30): { days:[{day, visits, fresh, revenue}], total:{visits,fresh,revenue: {mid,low,high}}, error:{visits,revenue: %}|null } | { why }`. `nextMonthRisk(input): { level:'low'|'mid'|'high', reasons, revenue:{mid,low,high}, goal, breakeven, lastYear }`.

## 9. 같은 조건(standardize.ts)

직접 표준화: 칸마다 (이쪽 비율) × (기준 구성). 기준 = 비교 쪽 구성. 양쪽에 다 있는 칸만, 뺀 몫 % 를 준다. 칸 표본(내원 20·무리 10) 미만이면 그 칸을 빼고, 남은 몫이 70% 미만이면 값 없음.
- 진료일수: 하루 평균 × 비교 쪽 문 연 날. 요일: 날 숫자로 요일별 하루 평균(매출·내원·신환·재방문). 나이·보험: board patients.doc의 revisit.age(무리·다시 온 수·매출)·insurance(내원·매출). 시간대: board revenue hourRev + ops arrivals 시간 합.
`adjust(dim, a, b): { a:{raw,adj}, b:{raw}, covered:%, cells:n } | {why}`. 원장님끼리도 같은 함수.

## 10. 진료 과정(journey.ts)

입력: board(고른 기간)·inj 13달·series·slots(admin_calendar_rows). 단계 = 신환(fresh.n 무리) → 첫날 치료 받음(무리 − 첫날 치료 없음, rx lines로 알 수 있는 묶음 합이 아니라 수납일지·주사 저장본에 있는 블락만 확실 → 모르면 단계에서 빼고 까닭) → 다음 예약 잡음(수납일지) → 30일 안 다시 옴(d30). 단계마다 분모가 다르면 같은 분모로 이은 척하지 않고 각 단계의 분모를 적는다.
`funnel`, `blockPath`(주사 저장본 cohort: grpFirst·firstBack·firstRepeat·firstGap·grpFresh), `fates`, `moves`(rx.flow), `gaps`, `bookings`(noshow·comeBack·cancel→rebook·rsv 없음), `worst`(비율이 가장 많이 떨어진 단계), `caveats`.

## 11. 시뮬레이터(simulate.ts)

`Baseline = { revenue, visits, openDays, perVisit, freshPerMonth, revenuePerFresh, satHours, hoursPerWeek, labor, costs:{…}, varRate, basis: 칸마다 'actual'|'typed'|'missing' }` — 최근 다 찬 세 달 평균.
가정 열여덟(`LEVERS`, 칸마다 이름·단위·최소·최대·기본·도움말):
doctorHire(명, 월급, 하루 진료 명, 채우는 비율 %) · ptHire(명, 월급, 하루 치료 건, 건당 원) · nurseHire(명, 월급, 하루 더 볼 수 있는 환자) · radiologistHire(명, 월급, 하루 더 볼 수 있는 환자) · deskHire(명, 월급, 하루 더 볼 수 있는 환자) · raise(직군마다 %) · saturday(늘릴 시간, 시간당 환자, 수당 원/시간) · night(주 며칠, 시간, 시간당 환자, 수당) · room(개, 하루 건, 건당, 설치비) · bed(개, 하루 건, 건당, 산 값) · hours(주 ± 시간, 시간당 인건비, 시간당 환자) · rent(± 원) · fixed(± 원) · equipment(산 값, 하루 건, 건당, 건당 소모품, 달 유지비, 할부 달) · fresh(± %) · closedDay(달 ± 일) · perVisit(± %) · laborOther(± 원).
병원 부담률(4대보험 등)은 칸으로 받고 기본 10%는 `가정` 꼬리표. 사람을 뽑아도 늘어날 환자를 적지 않으면 비용만 는다.
`simulate(baseline, levers, caseRates={good:1.2, base:1, bad:0.7}): { now, cases:{good,base,bad}: {revenue,cost,profit,breakevenRevenue,breakevenVisitsPerDay,needVisitsPerMonth,paybackMonths:number|null,delta}, invest, missing:string[] }`. 손익분기 매출 = 고정비 ÷ (1 − 변동비율). 더 필요한 환자 = 늘어난 고정비 ÷ (1회 진료비 × (1 − 변동비율)). 낙관·보수는 **늘어날 매출에만** 곱한다.

## 12. 벤치마킹(benchmark.ts)

거리 = 아는 항목의 평균 차이(로그 매출·로그 내원·원장 수·직원 수는 중앙값 절대편차로 나눔, 지역 같음 0/다름 1, 상권 글 같음, 나이 구성·주 진료시간). 항목 4개 이상을 둘 다 알아야 후보. 가까운 5곳, 최소 3곳. `comparable(metric, a, b)`: 자료 기간이 같은가(최근 다 찬 석 달, 각 달 문 연 날 15일 이상), 의사랑·비트 차이로 안 되는 지표, 치료 지표는 묶음 코드 겹침(자카드) ≥ 0.5.
`benchmark(target, all): { peers, rows:[{metric, mine, all, peer, top25, rank, of, verdict:'strong'|'weak'|'even'|null, gapWon}], cantCompare }`. top25 = 좋은 쪽 25% 값(선형 보간). 원장님용 글에는 '비슷한 의원 {n}곳 평균'만.

## 13. 성과(outcome.ts)

시행 전 = startedOn 앞 56일, 뒤 = startedOn부터 56일(오늘 전까지). 지표의 하루 평균(비율은 비율) 전후 + `peers`(자료가 되는 다른 의원들 같은 창 변화율의 가운데값, 3곳 이상) + `lastYear`(364일 앞 같은 창). `net = 실제 변화율 − (peers ?? lastYear ?? 0)`과 무엇을 뺐는지. 겹친 일: 문 연 날·공휴일·휴진 차이, 원장님 줄 바뀜(months), 같은 의원의 다른 과제 시행일이 창 안. 추정 효과(원/달) = net에 해당하는 금액(매출 지표는 그대로, 내원·신환은 × 1회 진료비, 안 옴·취소는 줄어든 건 × 1회 진료비, 인건비는 절감액).
`progress` = (지금 − 앞) ÷ (목표 − 앞).

## 14. 보고서(report.ts) · AI

`buildReport(input, {month, audience, health, decomposition, benchmark, forecast, tasks, outcomes}): ReportBody { v:1, title, month, audience, sections:[{id, title, kind:'summary'|'problems'|'evidence'|'causes'|'checks'|'actions'|'plan'|'past'|'qna'|'peers'|'kpi', items:[{id, text, sub?, refs:string[]}]}], evidence:[{id:'E1', label, value, basis}], ai: boolean }`. 글의 숫자는 evidence에서만 온다.
AI: `POST /api/ai/consulting` 몸통 `{ hospitalId, month, audience }` 셋만. `guardAdmin()` → 서버가 사용자 세션으로 읽기 함수를 불러 같은 `buildReport`를 만든 뒤 이름을 지운 `<data>`만 보냄 → 답 `{ items:[{ id, text, refs }], questions:[…] }`(숫자 글자 금지, refs는 있는 근거만, 글 300자까지) → `{ report }`. 브라우저는 고치던 보고서 위에 글만 바꿔 끼우고 저장은 사람이 누른다. 오류 번호는 지금 `E-AI-*`.
인쇄 = `printReport`(`body.board-print`) 방식.

## 15. 더 깊은 분석
staffing.ts(요일×시간 접수 ÷ 근무 인원: board bit.hours 또는 ops.arrivals + plans), absence.ts(원장 휴무 날과 같은 요일 앞뒤 4주 보통 날), stage.ts(개원 뒤 달 수와 최근 12달 기울기로 초기(≤12달)·성장(달 +1% 이상)·안정·정체(12달 −3% 이하)), roadmap.ts(신호·약점 → 30·60·90일), brief.ts(방문 전 한 장), common = signals.

## 16. 화면 공용(components/consulting)

- `provider.tsx`: `ConsultingProvider`·`useConsulting()` — `{ today, status:'loading'|'ready'|'failed'|'missing', clinics, inputs: Record<id, ClinicInput>, health: Record<id, Health>, notes, reading:{series,facts,months,notes}, failed: string[], retry, picked, pick(id), long(id): ClinicSeries|null(800일, 부르면 읽음), save: {...기록 저장 함수}, badge }`. 처음에 430일·달 저장본·기록 표를 읽는다.
- `useClinicBoard.ts`: `useCompareStats`에 읽기 함수를 바꿔 넣어 board 조각을 `consulting_board` 한 번으로 준다 → `BoardData`(원장님·치료 나눔 있음). `<BoardCards ids ctx data />`는 `cardModel` + 지금 `Viz`·카드 틀.
- `parts/`: `Panel`(제목·설명·오른쪽 자리) `Kpi`(이름·값·증감·꼬리표·[?]) `StatusBadge` `BasisTag` `Evidence` `ClinicPicker` `PeriodPicker` `Field`(글·숫자·금액 칸, 개인정보 모양 검사) `Empty` `LoadState` `DataTable`.
- 모양: `data-st-canvas` 회색 바탕 + 흰 카드(`StatsCard` 모양), 제목 h1은 layout 한 곳, 숫자 `tabular-nums`, 카드 안 여백 5/4, 카드 사이 4. 상태 점 색 + 글자.

## 17. 시험·확인
순수 셈은 값으로, SQL은 PGlite에 모든 migration을 이어 돌려 역할마다, 화면은 renderToStaticMarkup/jsdom으로, 전체 모습은 저장소 밖 하네스(합성 자료)로 1440·1280 사진을 찍어 본다.

## 18. 기본값(묻지 않고 정한 것)
- 병원 부담률 10%, 낙관·기본·보수 1.2·1·0.7, 벤치마킹 5곳은 화면에서 바꿀 수 있거나 근거를 보인다.
- 앱에 없는 왼쪽 사이드바는 새로 만들지 않고 컨설팅 안에만 둔다.
- 월세 등 비용, 개원일, 상권은 서버에 없어 넣는 칸을 둔다.
