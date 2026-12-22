# 설계: 대시보드 '오늘 매출 · 처방 묶음'

## 1. DB (`supabase/migrations/20261222200000_dash_sales.sql`)
- `dash_days`에 `sales jsonb`(null 허용, 검사: 열쇠가 정확히 `total` · `pay` · `non`, `total`은 정수, 나머지는 정수 또는 null) · `sales_at timestamptz`를 더한다. `total`은 환불이 많은 날 음수일 수 있다(참고 금액).
- `save_dash_days` · `key_save_dash_days`를 같은 이름 · 같은 인자로 다시 만든다. 바뀌는 것은 넣는 줄의 두 칸뿐이다. 두 본문은 병원을 정하는 앞줄 말고 글자까지 같다(quiet-upload AC-18202.3). 권한도 지금과 같게 다시 적는다.
- 왜 `sales_days`가 아닌가: 통계 · 컨설팅 · 의원 비교는 그 표에 줄이 있으면 '다 올라온 날'로 센다(dash-save 결정). 덜 끝난 오늘을 섞으면 틀려진다.
- 왜 날 줄 몸(`payload`) 안이 아닌가: 옛 화면은 모르는 열쇠가 든 날 줄을 버려서, 새로고침 전의 탭에서 오늘 숫자가 사라진다.

## 2. 순수 (`src/lib/revenue/daySales.ts`)
- `DaySales = { total: number; pay: number | null; non: number | null }`(원)
- `daySalesOf(row)`: 총액은 `dayRevenue`, 나눔은 `splitDay`(급여 = 청구액 + 본인부담). 총액을 모르면 null
- `readDaySales(value)`: 서버에서 온 값의 모양 검사

## 3. 읽어 올리기
- `components/dashboard/live/readBitDays.ts`: `onSales`를 주면 날 숫자의 답을 먼저 돌려준 뒤 통로를 잠깐 더 쥐고 `revenue.days { from: 오늘, to: 오늘 }`를 부른다. 15초 한도. 끝나면 `onSales(합계 또는 null, 요양기관번호)`를 한 번 부르고 통로를 닫는다. 떠나면(abort) 바로 닫고 null이다. 주지 않으면 지금 그대로다.
- `saveBitDays` · `lib/storage/dashDays.ts saveDashDays`: 날 줄은 지금처럼 바로 저장하고, 매출이 오면 오늘 줄만 `sales`를 실어 한 번 더 저장한다(매출을 기다리다 날 줄 저장이 늦거나 빠지지 않게).
- 부르는 두 곳(`BitDashboard` · `quietRun`)이 `onSales`를 준다. 조용한 쪽의 비킴 · 멈춤은 그대로이고, 매출 저장까지 기다린 뒤 끝을 알린다. 매출을 못 읽어도 끝을 알린다.

## 4. 저장된 매출 읽기 (`src/lib/storage/daySales.ts`)
- `listDaySales(range): Promise<ReadonlyMap<string, DaySales>>`: `sales_days`(금액 칸 · `fetched_at`)와 `dash_days`(`sales` · `sales_at`, `sales`가 있는 줄)를 나란히 읽어 날마다 나중 것.
- `components/dashboard/live/useDaySales.ts`: `useDaySales(from, to, again)` → undefined(읽는 중) · null(못 읽음) · 표. `again`(저장 숫자 `initial`)이 바뀌면 다시 읽고, 실패하면 앞 값을 둔다. 10초 한도.
- `BitDashboard`가 부르고, 비트에서 읽은 오늘 매출이 있으면 그 날만 덮는다.

## 5. 화면 (`src/components/dashboard/live/MoneySection.tsx`: `SalesCard` · `RxGroupSection`)
- `DataBoard`가 `SalesCard`를 `DailySection`의 `sales` 자리(숫자 줄 끝 칸)로 넘기고, `RxGroupSection`을 바로 아래에 놓는다. `sales`가 있으면 `DailySection`의 줄이 일곱 칸(`METRIC_ROW_SALES`)이다. 카드는 공용 `MetricCard`, 값이 없는 카드는 `DailySection`의 `EmptyMetric`, 격자는 `METRIC_ROW`(+ 같은 높이 `auto-rows-fr`)를 함께 쓴다. 등장은 `RISE.daily` · `RISE.metric(칸 차례 % 6)`.
- 금액 글은 통계와 같은 `fmtMan`. `summary` 폴더는 통계 코드를 부르지 않는 울타리(AC-311.8)가 있어 `live`에 둔다.

## 6. 체험판
- `dash_days` 흉내의 저장이 `sales`를 받아 두고, `revenue.days` 흉내는 이미 있다. 새 표 · 함수는 없다.

## 7. 올리는 차례
- SQL 먼저, 그다음 사이트. SQL만 들어간 동안 옛 사이트는 그대로 돈다. 사이트가 올라가면 비트 PC(도우미 0.30.0 이상)가 다음 10분 안에 오늘 매출을 올린다.
- 결정 기록: ADR-103
