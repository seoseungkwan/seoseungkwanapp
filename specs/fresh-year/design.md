# 설계: 신환 1년

## 0. 큰 결정
- **도우미 새 판 없음.** `stats.rows` 답의 접수 줄(`patientDays`의 신환 표시) · 환자마다 날마다 금액(`extra.pays`, 도우미 0.11.0부터) · 진료 줄로 센다. 통계 Worker가 읽고 합계만 밖으로 낸다
- **여섯 달씩 네 번 읽는다.** 스물네 달을 한 번에 읽으면 내원이 많은 의원은 도우미 한도(70만 줄)를 넘고 메모리도 크다. Worker가 조각마다 필요한 것(환자마다 신환 날 · 온 날 · 금액 · 처음 온 날 맞은 묶음)만 이어 들고, 마지막 조각에서 세고 버린다. 도우미의 금액 질문은 이미 달마다 나눠 묻으므로 달 경계로 자르면 한 번에 읽은 것과 같다
- **기간은 끝난 스물네 달.** 앞 열두 달의 신환은 모두 365일이 지났고, 뒤 열두 달은 '매출이 어느 분에게서 나왔나'의 앞 열한 달을 모두 볼 수 있다. 달이 바뀔 때까지 같은 숫자다
- **새 표 하나** `stats_fresh_years`(병원마다 한 줄). 권한 꼴은 `stats_courses`(ADR-114)와 같다(ADR-115)
- **[병마다 경과]와 같은 길을 같이 쓴다**: 세는 줄(단추 · 언제 셌나 · 오류) 화면 부품, 묶음 굳히기, 저장 한 줄 읽고 쓰기를 한 곳으로 모은다. 병마다 경과의 글과 모양은 바뀌지 않는다

## 1. 셈 `src/lib/analytics/freshYear/`(순수 함수, 환자 자료 구역)
- `span.ts`: `yearSpan(lastDone) → { from, to }`(달), `yearParts(span) → DateRange[4]`, `STEPS = [1, 30, 90, 180, 365]`
- `count.ts`: `createYearBook(span, groups)` → `add({ patientDays, rows, pays })` · `finish() → YearTotals`. 차트번호는 책 안에만 있고 결과에는 수와 합뿐이다
- `check.ts`: 읽은 몸 검사(정해진 열쇠만, 달이 이어지고 합이 맞을 때만)
- `view.ts`: 저장된 합계 → 칸마다 줄 · 복사 글, `talk.ts`: 문장
- 몸: `{ v: 1, from, to, names, months: [{ month, n, sums[5], days[5], once }], bands[6], first: [{ id, n, sum, days, once }], shares: [{ month, people[3], sums[3] }], top: { people, sum, tops: [{ percent, people, sum }] } }`. `sums · days · once`의 아직 안 지난 칸은 null

## 2. 잇기
- `types/stats.ts`: `StatsLoadRequest.year?: { from, to, part }` · `StatsLoaded.year?: YearTotals | 'more' | null`('more' = 다음 조각을 기다림, null = 금액 줄 없는 답)
- `workers/stats/jobs.ts` host.load: 첫 조각이면 새 책, 차례가 맞지 않거나 막히면 책을 버리고 실패. 책은 조각 요청에만 쓰고, year 없는 load가 오면 버린다. `keep: false`라 화면이 들고 있던 메모리는 그대로다
- `components/stats/deep/useCounted.ts`: 저장된 한 줄 읽기 · 묶음 굳히기 · 세기 · 저장 · 오류 번호(병마다 경과에서 옮김). `components/stats/deep/CountedPane.tsx`: 읽는 중 · 실패 · 세는 줄
- `lib/storage/counted.ts`: 병원마다 한 줄인 합계 표 읽고 쓰기. `courses.ts` · `freshYears.ts`가 쓴다
- `components/stats/deep/year/`: `useFreshYear.ts` · `YearPane.tsx` · `YearCards.tsx`

## 3. DB(관문: 이 SQL을 먼저 넣고 사이트에 올린다)
- `supabase/migrations/20261227030000_stats_fresh_years.sql`: 표 · RLS · 정책 다섯 · 고친 시각 트리거. 지우기 권한 없음. 몸은 객체 · v 1 · 128KB까지

## 4. 비트와 견주는 길(배포 전, 저장소에 숫자를 넣지 않음)
1. 도우미의 진짜 읽기를 네 번 → 웹의 진짜 셈으로 이 PC 비트의 합계를 만든다(환자 줄은 메모리에서만)
2. 따로 쓴 SQL이 DB 안에서 달 · 기간 · 묶음마다 사람 수 · 온 날 · 금액 합을 센다 → 1과 하나하나 견준다
- 비트에 묻는 것은 진료가 끝난 뒤에 한다

## 5. 한계
- 비트를 새로 쓰기 시작한 의원은 그때 옮겨 온 분이 신환으로 접수됐을 수 있다(비트의 표시를 그대로 따른다)
- 신환으로 접수되지 않았거나 1년보다 먼저 처음 오신 분은 모두 '그보다 먼저 오신 분'이다
