# 설계: 통계 탭 [깊이 보기]의 [하루 치료량] 보기

## 0. 큰 결정
- 저장된 표 `sales_day_codes`(날 · 처방 코드 · 건수 · 금액)를 그대로 쓴다. 25달이면 6만 줄이 넘어 화면이 1,000줄씩 60번 읽어야 하므로, 하루 한 줄로 묶어 주는 읽기 함수 하나(`sales_day_counts`)만 더한다. 새 표 · 새 칸 · 도우미 명령은 없다
- 날 줄(`sales_days`)은 깊이 보기가 이미 읽은 것을 쓴다: 진료한 날인지, 처방을 아는 날인지, 그날 내원
- 치료 차례는 성적표에 보이는 13달의 처방 금액이 큰 차례다. 금액은 있는 함수 `sales_code_totals`를 한 번 불러 차례를 정하는 데만 쓰고 화면에 보이지 않는다

## 1. SQL `supabase/migrations/20261226020000_sales_day_counts.sql`
- `sales_day_counts(p_from date, p_to date) returns table (day date, counts jsonb)`: `language sql stable security invoker set search_path = ''`, 병원은 `read_hospital_id()`(내 병원 또는 관리자가 보는 의원). 날 차례
- 권한: `public` · `anon`에서 거두고 `authenticated`에만. RLS는 표의 것이 그대로 지킨다. 두 번 실행해도 같다
- 관리자 보기의 '보는 중에도 보내는 함수' 목록(`lib/supabase/viewKey.ts`)에 더한다

## 2. 저장소 `src/lib/storage/revenue.ts`
- `dayCounts(range)`: `{ day, counts }[]`. 건수가 0 이상 정수가 아니거나 모양이 다르면 E-STATS-READ-FAILED

## 3. 셈 `src/lib/revenue/deep/daily/` (순수 함수)
- `book.ts`: `makeDaily(sales, span, lines, totals) → DailyBook`(진료한 날마다 내원 · 처방마다 건수) · `viewOf(book, unit) → DailyView`(치료마다 날 차례 숫자 줄) · `periodOf(book, months)` · `statOf`
- `average.ts`: 치료마다 하루 평균 줄과 표 글
- `spread.ts`: 요일마다 · 환자가 몰리는 날 · 하루에 몇 건 했나
- `grid.ts`: 13달 성적표
- `talk.ts`: 보고할 내용
- `fixture.ts`: 시험 · 사진용 지어낸 건수
- 묶음 나누기(`codeUnit` · `groupUnit`)와 달 자르기는 `deep/rx/book.ts`, 붐비는 날 나눔(`cutsOf` · `stepOf`)은 `deep/calendar.ts` 것을 같이 쓴다

## 4. 화면 `src/components/stats/deep/`
- `daily/useDeepDaily.ts`(`useSideBook`) · `daily/DailyPane.tsx`(고르기 줄과 칸 여섯) · `daily/AverageCard.tsx` · `daily/SpreadCards.tsx` · `daily/DetailCard.tsx` · `daily/DailyGridCard.tsx`
- `who/CopyTable.tsx`는 셋이 함께 쓰게 `deep/CopyTable.tsx`로 옮긴다. 처방 이름 읽기는 `rx/useDeepRx.ts`의 것을 같이 쓴다
- `DeepTab`은 `daily?: ReactNode`도 받는다
- PC만 만들고 넓은 표는 표 칸만 옆으로 밀린다. 최고 · 최저는 색과 읽어 주는 글을 함께 쓴다

## 5. 비트와 100% 같음을 확인하는 길(배포 전, 저장소에 숫자를 넣지 않음)
1. 도우미의 진짜 읽기(`revenue.days`)로 이 PC 비트의 날마다 처방 건수 · 날 줄을 받아 이 기능의 셈에 넣는다
2. 따로 쓴 SQL로 날마다 처방 건수와 내원을 다시 세고, 이 저장소 코드를 쓰지 않는 셈(파이썬)으로 칸 숫자를 만든다
3. 1과 2를 하나하나 견주고 다른 개수만 적는다

## 6. 시험
- SQL: 진짜 Postgres(PGlite)에서 권한 · RLS · 관리자 보기 · 답 모양
- 셈: 지어낸 건수와 손으로 센 작은 예, 저장소 셈을 쓰지 않는 다시 세기
- 저장소 · 화면 · 훅 · 잇기 · 체험판: 합성 자료
