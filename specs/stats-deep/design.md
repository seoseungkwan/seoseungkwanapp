# 설계: 통계 탭 [깊이 보기]

## 0. 큰 결정
- 카드 89장 목록(`board/registry.ts`)에 넣지 않는다. 그 수와 이름을 의원 비교 · MediAi · 컨설팅 · 보고가 센다. 새 탭은 자기 자료를 읽고 자기 칸을 그린다
- 자료는 `sales_days`(날마다 접수 · 신환 · 매출이 같은 순간 · 같은 식으로 저장됨) 25달 하나다. 매출 줄이 없는 날만 이미 읽어 둔 12달 통계 날 숫자(`useWideDays`)로 접수 · 신환을 채운다. 의사랑은 매출 줄에 신환이 없어 통계 날 숫자도 25달을 읽어 접수 · 신환을 짝으로 쓴다
- 새 표 · 새 함수 · 도우미 명령 없음. 저장은 지금 [이 기간 불러오기]가 쓰는 `saveRange` 그대로

## 1. 셈 `src/lib/revenue/deep/` (순수 함수, React · 네트워크 · supabase 없음)
- `days.ts`: `DeepDay { day, visits, fresh, revenue, split, card, transfer, cash, receivable, work }`, `toDeepDays(sales, wide)`, `deepEnd(days, lastDay)`, `deepSpan(lastDay)`(24달 전 1일 ~ 끝난 날)
- `sum.ts`: `sumDeep(days, range, gaps)` → `{ workDays, visits, fresh, back, revenue, feeWon, feeVisits, split 합, 돈 칸 합, holes, noRevenue, noVisits }`, `rateOf` · `perDay` · `feeOf` · `changeOf`(앞뒤 모두 `holes === 0`일 때만). `sameDays(month, end)` = 그 달 1일 ~ 같은 날
- `months.ts`: `monthRows(days, end, gaps)` 13줄 + `extremes`(칸마다 최고 · 최저 달) + `monthsTsv`
- `calendar.ts`: `calendarOf(days, end, measure)` 53주 × 7, 단계는 진료한 날 값의 20% 자리 넷(같은 값은 같은 단계), `rankOf(days, range, measure, 5)`
- `shift.ts`: `shiftOf(days, end, measure)` — 주마다 값, 앞뒤 4주 이상으로 자른 자리 가운데 합동 표준편차 t값이 가장 큰 자리. 흔들림이 0이면 다르기만 하면 뚜렷한 것으로 본다. `rollOf(days, end, measure, gaps)` — 끝난 달마다 12달 합
- `why.ts`: `whyOf(now, prev)` — 매출 = 진료한 날 × (하루 신환 + 하루 재진) × 한 번 평균 진료비. 나누기는 `lib/consulting/decompose.ts`의 `shapley` · `settle`(네 몫의 합 = 실제 차이)
- `groups.ts`: `crowdOf` · `thirdsOf`
- `talk.ts`: 문장. 금액 글은 부르는 쪽이 준 글자 함수로 만든다
- `check.ts`: `diffDays(saved, answer, range)` — 날마다 다른 칸 목록(저장 없음은 `missing`), `checkRanges(range)` 31일씩 새것부터

## 2. 화면 `src/components/stats/deep/`
- `useDeepDays.ts`: `createRevenueStore(supabaseBrowser()).loadDays(span)`. 켜졌을 때(`on`)만, 열쇠 `끝난 날|revision`이 바뀔 때만 읽는다. 다시 읽는 동안 앞 숫자를 보인다
- `useBitCheck.ts`: 먼저 덩어리마다 `call(range)` → `diffDays`로 모두 견주고(다른 의원 비트면 여기서 멈춤), 그다음 덩어리마다 첫 다른 날 ~ 마지막 다른 날만(비트가 모르는 날에서 끊어) `saveRange` → 다시 읽어 확인 → 끝나면 `onSaved`. 상태 `{ running, done, total } | result | failed`
- `DeepTab.tsx`: 맞춰 보기 줄 → 볼 숫자 → 칸 아홉. `parts.tsx`(카드 · 칸 그림), `MonthTable.tsx`, `YearCalendar.tsx`, `Lines.tsx`(주마다 선 · 12달 합 선), `WhyCard.tsx`, `GroupsCards.tsx`, `TalkCard.tsx`, `CheckBar.tsx`
- 모양은 지금 통계 카드(`rounded-st bg-surface shadow-st-card`)와 색 토큰(`st-h0~h4` · `accent` · `positive` · `negative`)만. PC만 만들고 넓은 표는 표 칸만 옆으로 밀린다
- 오르내림은 색 하나로만 말하지 않는다(▲ ▼ 글자 함께)

## 3. 잇기
- `types/statsBoard.ts` `BoardViewId`에 `'deep'`. `StatsBoard`는 `deep?: ReactNode`를 받으면 '깊이 보기' 탭을 보고 앞에 두고, 그 탭에서는 원장님 체크 줄 · 기간 글을 바꾼다. 주지 않으면 지금 그대로
- `StatsScreen`: `view === 'deep'`이 한 번이라도 됐으면 읽기 시작. 맞춰 보기는 `runJob('bit', …, { keep: true })` 안에서 `revenueDays`로만 부른다(연결 하나). 저장하면 `revenue.reread()`

## 4. 비트와 100% 같음을 확인하는 길(배포 전, 저장소에 숫자를 넣지 않음)
1. 도우미의 진짜 읽기(`RevenueDays.Read`)로 이 PC 비트의 날 줄(합계만)을 만든다
2. 따로 쓴 SQL로 비트에서 날마다 접수 · 신환 · 금액 칸을 다시 센다 → 1과 하루씩 견줌
3. 2의 값을 이 저장소 코드를 쓰지 않는 셈(파이썬)에 넣어 아홉 칸 숫자를 만들고, 1의 값을 넣은 이 기능의 셈과 하나하나 견줌
- 어긋나는 수치는 까닭을 찾거나 뺀다

## 5. 시험
- 셈: 지어낸 2년 치(`deep/fixture.ts`)와 손으로 센 작은 예. AC-20909.3은 저장소 셈을 쓰지 않는 단순한 다시 세기(시험 파일 안)와 견줌
- 화면: 합성 자료로 칸 · 글 · 복사 · 맞춰 보기 흐름. 잇기는 `StatsBoard.test.tsx` · `StatsScreen` 시험
