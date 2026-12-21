# 설계: 통계 판에 옛 통계 화면 기능 되살리기

## 0. 공통
- **카드는 89장 그대로.** 있는 카드 모델에 칸 · 그림 · 꼬리표를 더하거나, 통계 탭에서만 카드 아래 덧칸을 붙인다
- **같은 카드(의원 비교 · 컨설팅 · MediAi)**: 모델을 고치는 것(①⑤⑥⑧⑨⑩⑪)은 통계 탭과 의원 비교가 같은 `boardSources` → collect → model 길을 탄다. 의원 비교에 모자란 읽기만 `admin/compare/stats/plan.ts`에 더한다(REQ-17604와 같은 길). faceOf(큰 숫자 · 글 · 증감 · 첫 그림)가 같아야 한다
- **날 줄 문맥**(②⑦): 새 `board/days/context.tsx` — `createContext<DaysView | null>(null)` + `useDaysContext()`(본보기 `board/stay/context.tsx`). `DaysView = { input: StatsInput; hospitalName: string; revision: number }`. StatsScreen이 통계 판을 감쌀 때만 준다(보고 미리 보기 · 받는 HTML · 의원 비교 · 컨설팅 · MediAi에는 없음). 날마다 처방 줄 · 1회 · 달마다 1회 · 고른 처방 1회 · 같은 처방 재방문은 카드 모델에 넣지 않는다 → 같은 카드 시험(AC-12506.1 · AC-13209.5 · AC-13503.x)이 그대로다
- **환자 자료 구역**: `lib/parsers` · `lib/analytics` · `lib/payload`는 고치지 않는다(부르기만). 새 순수 함수는 `board/collect/*` · `board/grain.ts` · 모델 파일에 둔다
- **새 특수 부품 자료 타입**은 그 모델 파일에서 내보낸다(`types/statsBoard.ts`는 Phase 1에서 TASK-1만 연다). 부품 열쇠는 `custom/<탭>.tsx`의 CUSTOM에 더한다(`custom/index.tsx`는 그대로 합침)
- 증감 글: 비율은 늘 `▲ 앞%→이번%`(AC-10034.6), 건수 표 칸은 rx.ts `deltaText`(`▲ +n.n%` · `▼ −n.n%` · `– 0`)

## 1. ① 두 비교 함께
- 조건 함수 하나: `yearAgoOf(period)` + `ctx.cmp === 'prev'` + `ctx.doc === null`
- **요약 위 4칸** `SummaryRow.tsx`: 요약 탭이고 조건이면 칸마다 `findCard(item, data, { ...ctx, cmp: 'yoy' })`의 `delta.pct`로 둘째 줄. 모델은 그대로(c19 · c18은 `days.yoy`, c1 · c5는 매출 `yoy`)
- **매출 작년 쪽**: 한 달 보기 `spanPlan`의 against 고르기에 `year: true`를 단다(`StatsAgainst`). `againstRange`(`view.ts` rangeOf가 넘김)는 `year`면 `of.lastYear`를 지우지 않고 그대로 둔다 — `load`는 그대로(비트에서 13달을 불러오지 않음), `loadPlan.ts` loadHint는 against 기간이면 작년 이름을 넣지 않는다. `readSpan`이 lastYear를 읽으므로 `useStatsRevenue` · `useStatsData`가 저장된 매출 · 날 숫자를 저절로 읽는다. 하루 · 한 주 · 비교할 달이 작년 같은 달이면 `year` 없음
- **3** `models/revenue.ts`: 조건 + `days.yoy` 나눔이 있으면 그림만 `{ kind: 'table', … sortable: false }`. 비교 칸 글 `rateDeltaText(now, old)`(새, 같은 파일) = `▲|▼ {old}%→{now}%` · `– 그대로`
- **42** `models/rx.ts` groupTrend: 43과 같은 조건(`slice.saved.yoyVisits !== null`)으로 `작년 같은 달보다` 칸 — `groups[key].yoy`는 이미 있다
- **의원 비교** `plan.ts`: 매출 탭 `unread(rxYear, [base, before])` 범위 `sales_days`, 진료·처방 탭 `rxYear` 범위 `day_groups`. `source.ts`는 `daysOf`에 이미 작년 범위가 있고 매출 range는 달 고르기라 `lastYear`가 있다 — 모자란 연결만 고친다

## 2. ⑤ 42 묶음 그래프 (모델에 넣음 — 의원 비교도 같은 날 줄을 읽는다)
- `board/grain.ts`(새, 순수): `graphGrain(period)`(AC-17705.5) · `grainBuckets(range, grain)` = `{ labels, indexOf(day), partial(i) }`(patientBuckets와 같은 이름 규칙, grain을 받음)
- `collect/rx.ts`: `RxSaved.charts: Record<groupKey, GroupChart>` — 보는 기간 · 비교 기간 날 줄의 `groups[key]` 신환 · 재진, `totals.patients`를 칸마다 모은다(`rowsIn` 같은 날 뒤 줄 규칙)
- `types/statsBoard.ts`: `GroupChart = { grain; cells: { label; long; newCount; returning; patients; prev: number | null; partial: boolean }[]; openDays; prevName }`, 표 그림에 `charts?: Record<string, GroupChart>`(열쇠 = `rowKeys`), `BoardPeriod.grain?: 'day' | 'week' | 'month'`(TASK-9가 채움)
- `viz/Table.tsx`: `charts`가 있고 모드가 stats일 때만 ▸/▾ · 한 줄 열기 · 아래 글. `viz/GroupTrend.tsx`(새)가 그린다 — 막대 · 비교 막대 · 추세선 · [건수]/[총환자 대비 %] · [숫자로 보기]. 추세 셈은 `treatmentChart.ts`의 `trendFit` · `trendText` · `perDayText`(칸을 ChartCell 모양으로 맞춰 넘김), 글은 TreatmentDetail의 TREND_NOTE + 시안 회색 막대 글
- 받는 HTML · 보고 미리 보기는 `charts`를 보지 않는다(표만)

## 3. ② 43 나머지 (머리만 모델, 나머지는 날 줄 문맥)
- `models/rx.ts` rxPicker: 머리에 `신환율` · `재진율`(`rateText`), 줄 칸도 같이. `lefts [0, 1]` 그대로
- `custom/rx.tsx` RxPickCard: 0건 줄 칸 수 맞춤, 합계 줄(`rxPickTotal`), 아래 글. 날 줄 문맥이 있으면: 줄 ▸ → `RxPickDetail`(input의 `range.bucket`만 `graphGrain(period)`로 바꿔 넘김, 아래 글은 시안 글), `RxPickAgain`(+ `useAgainDays`), `RxPickOnce`, 찾기 목록 `useRxCatalog`, [표 복사] `rxPickCopyText` + 알림
- `BoardCard.tsx`: 날 줄 문맥이 있고 그림이 `c43:pick`이면 […] 메뉴 `표 복사`를 뺀다
- StatsScreen: `<DaysContext.Provider value={{ input: data.input, hospitalName, revision }}>`로 판을 감싼다(StayCodesContext 옆)

## 4. ③ 보고 문장
- StatsScreen: `readParts`의 첫 조각 · 지난 기간 아님이면 `setReport({ numbers: view.report, loadedAt, closedToday })`(옛 fafdaa36^ StatsScreen:447). 보여 줄 것 = 저장본 보기면 `snap.report`(옛 shownReport), 아니면 그 상태
- `stats/reportPick.ts`(새, 순수): `topRx(input, groups)`(treatmentRows 준비된 줄 건수 1 · 2위, `REPORT_RX`) · `pickReport(input, groups)`(옛 StatsSections:136-148, `range.period === null`일 때만)
- 보고 탭: ReportPane 아래 · InjWeekSection 위에 `ReportSection`(key `pick === null ? 'quick' : 'pick'`), 카드 제목 `reportTitle(honorific)` · 설명 `비트 PC에서 불러온 숫자로 만든 보고 글`

## 5. ④ 한 해 + 그래프 칸
- `viewPick.ts`: UNITS에 `{ unit: 'year', name: '한 해', word: '해' }`, 해 값 `'YYYY'`, a = 그 해 1/1 ~ min(12/31, 끝난 날), b = 앞 해 같은 월 · 일까지(rel 하나 `작년`). `spanPlan` year: `choice = against(customOf(a, 'month'), b)`(`year` 없음), `period = { key: 'custom', span: 'year', yoy: null, prevName: '{b}년' }`. ◀▶ = `stepPick` 규칙(2020년 ~ 올해)
- 그래프 칸: `ViewPick.grain?`. 한 달은 `customOf(a, grain)` / 달 고르기 `unit: grain`, 한 해는 늘 `'month'` → `StatsRange.bucket`. `period.grain`도 같은 값
- `periods.ts` compareText: span 'year'이고 덜 찬 해면 `{b}년 같은 때({범위})와 비교`. `loadPlan.ts` loadHint: 한 해면 `지금 보는 해({a})와 비교할 {b}이 든 …`. `PeriodLine.tsx` · `SpanPicker.tsx`: 단위 줄 [한 해] · `보는 해` · ◀ 해 ▶ · `비교할 해` · `그래프 칸` 줄 · 한 해 합계 안내 글(이 창에서 안 불러왔을 때)
- 날 숫자는 지금 `useStatsData`의 `readSpans`(current · previous)가 그 해와 앞 해 `stats_days`를 읽고, 매출은 `useStatsRevenue`가 `readSpan`으로 읽는다 → **새 읽기 훅은 만들지 않는다**. 저장본 '해' 열쇠는 없다(want custom)

## 6. ⑥ 23 · 51
- `collect/patients.ts` `ClosedSums`에 `d90` · `rsvD90`(수납일지 날 `totals.d90_n` · `rsv_d90`, SunapSection `sumClosed`와 같은 셈) · `notClosed`(보는 기간 일 줄 `totals.patients > 0`인 날 가운데 마감 안 한 날 수)
- `models/patients.ts` reserveCard: phrase `신환 예약률`, compare = 옛 phrase 글, 그림 `{ kind: 'custom', key: 'c23:rsv', data: { rows, note }, fallback: table }`, `custom/patients.tsx`가 줄 셋 모양(이름 · 가운데 · 값)으로 그린다
- `collect/people.ts` sunapOf: `single`이면 `bit.sunap`(병원 전체)로 `{ state: 'ready', rows: [], total }`. `models/people.ts` c51: `single`이면 병원 전체 모양 `{ kind: 'custom', key: 'c51:block', … }`(옛 BlockRows 다섯 줄), `custom/people.tsx`가 그린다. `StatsBoard.tsx` `ONE_DOCTOR_KEEP = ['c60', 'c51']`

## 7. ⑦ 32 · 52 덧칸 (날 줄 문맥)
- `renderCard.tsx` CardSlot: `BoardCard` 다음에 `item.id`가 `c32` · `c52`이고 `useDaysContext() !== null` · `ctx.rx.kind === 'all'` · 모델 ok · 모드 stats면 `<OnceAddon kind=… />`
- `board/days/OnceAddon.tsx`(새): `useMonthOncePicks` · `useOnceChoice` · `PickControls` · `PickButtons` · `OtherRxPick`(RxMonthOnceSection.tsx:135 · 220-305) + `monthOnceView`(32) / `onceDoctorsView`의 보는 기간 달 합(52)

## 8. ⑧ 53a · 53c
- `models/people.ts`: 53a 그림 `{ kind: 'custom', key: 'c53a:fu', data: { doctors(보이는 원장님), bases(이름 · interval.visit/base.sum · times · with · withCounts.sum · only.sum · base.sum) }, fallback: 지금 표 }`. 53c 그림 `{ kind: 'custom', key: 'c53c:split', data: { lines(counts sum · week · month), visits, doctors, tabs: 지금 tabs 그림 }, fallback: 지금 표 }`. 큰 줄 글 · 비교 줄 · 표는 그대로
- `custom/people.tsx`: 두 부품. 비율 = `pct1`(소수 첫째 버림), 평균 글 = 옛 `averageText`. 받는 HTML · 보고 미리 보기는 fallback(53c fallback 자리에는 지금 tabs 그림을 그대로 그린다)

## 9. ⑨ 6
- `collect/patients.ts` value에 `lines`(`bit.period.lines`) · `perVisit`를 싣는다(지금 버림)
- `models/patients.ts` valueCard: 걸러지지 않았고 lines가 있으면 그림 `{ kind: 'tabs', tabs: [{ name: '달마다', viz: 지금 spark }, { name: '받은 치료별', viz: hbars, note: '한 번 올 때 평균 …' }] }`. 이름 규칙 · 금액 글(`wonText`, 옛 PatientValueSection 규칙)은 모델 파일 순수 함수
- 카드 크기 `registry.ts` c6 `S` → `M`

## 10. ⑩ 21
- `collect/patients.ts`: `mixOf`가 `liteMix`에 더해 `towns: { all: { city: MixRow[]; town: MixRow[] }; new: … }`(5명 미만 접기 — liteMix와 같은 규칙, 새 순수 함수)와 `compared`를 싣는다. 증감을 보일지 = `compared && period.prev`가 `naturalPrev(period)`와 같은 날들(key가 'custom'이 아니면 `boardPeriod({ key }).prev`, 한 달 보기면 a 바로 앞 달 같은 일까지, 그 밖은 null)
- `custom/patients.tsx` MixPart: 동네 목록에 [구·시] · [동] · 옛 MixRows 줄 모양 · `mixDelta` · 견줌 글

## 11. ⑪ 71 · ⑬
- `collect/index.ts` `BoardSources.clinic.closedDates?: readonly string[]`(없으면 []), `sources.ts`가 `profile.profile.closedDates`로 채운다(의원 비교 `source.ts:229`가 이미 읽어 같은 `boardSources`로 넘김 → 의원 비교 고칠 것 없음)
- `collect/ops.ts`: `holidayEffect({ today, days, closedDates })` + `holidayClosed`(세는 범위 안 휴진일이 있나). `models/ops.ts` c71: `holidayClosed`면 꼬리표 `병원 휴진일 포함`. `registry.ts` c71 how 글
- `registry.ts` monthreport 틀 items 끝에 `c6` · `c85` · `c21` · `c31` · `c93`

## 12. 맞춤(TASK-10)
- 카드 글이 뜻대로 바뀌어 깨지는 다른 시험(MediAi stats · 컨설팅 · 보드 다른 시험)의 기대 글만 고친다
- `specs/stats-board/requirements.md` 고침: 결정 15 '71 휴일 앞뒤는 공휴일(holidays.ts)만 본다' → 병원 정보 휴진일도(stats-restore AC-17711.1). AC-10052.1 '카드는 원장님별 목표(c60)만' → c60 · c51(AC-17706.4), 카드 · 묶음 수 '(1 · 1)' → '(2 · 1)'. AC-10015.2에 51 예외 한 줄
