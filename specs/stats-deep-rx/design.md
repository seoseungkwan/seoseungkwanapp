# 설계: 통계 탭 [깊이 보기]의 [처방] 보기

## 0. 큰 결정
- 새 표 · 새 함수 · 도우미 명령 없음. 달마다 합은 이미 있는 `sales_code_totals`를 달마다 부른다(25달 + 덜 끝난 달을 견줄 두 범위, 한 번에 여섯씩). 날 줄 6만 줄을 브라우저로 읽지 않는다
- 처방을 아는 날인지는 이미 읽은 날 줄(`SavedRevenueDay.dayCodes`)로 안다
- [비트와 맞춰 보기]는 저장된 날 단위 처방 줄(`sales_day_codes`)을 31일 덩어리마다 읽어 비트 답의 `dayCodes`와 견준다

## 1. 셈 `src/lib/revenue/deep/rx/` (순수 함수)
- `book.ts`: `RxBook { end, first, sums, known, visits }` · `rxRanges(end, first)`(읽을 범위) · `rangeKey` · `lackOf(book, range)` · `unitOf(by, groups, names)`(코드 → 줄 열쇠 · 이름) · `linesOf(totals, unit)` · `sumLines`
- `movers.ts`: `splitChange(from, to)`(건수 몫 · 값 몫) · `moversOf(before, now)` · 달 고르기 `moverRanges(month, back, end)`
- `table.ts`: `rxTable(book, unit)` 13달 줄 · `peakOf` · `rxTsv`
- `turnover.ts`: `startedOf` · `stoppedOf` · `share.ts`: `shareOf` · `price.ts`: `priceOf` · `talk.ts`: `talkRx`
- `../check.ts`: `diffDays`에 처방 줄 둘(저장 · 비트)을 더 받는 칸(주지 않으면 지금 그대로)

## 2. 저장소 `src/lib/storage/revenue.ts`
- `RevenueRangeStore.dayCodes(range)`: `sales_day_codes`의 날 · 코드 · 건수 · 금액을 날 · 코드 차례로 끝까지. 실패는 E-STATS-READ-FAILED

## 3. 화면 `src/components/stats/deep/`
- `rx/useDeepRx.ts`: 켜졌을 때(`on`)만, 열쇠 `끝 날|revision`이 바뀔 때만 읽는다. 다시 읽는 동안 앞 숫자를 보인다. 이름(`readMonths`)은 실패해도 넘어간다
- `rx/RxPane.tsx`: 볼 단위 → 칸 여섯. `rx/MoversCard.tsx` · `rx/RxTable.tsx` · `rx/ListCards.tsx`(새로 · 안 하게 된 · 몰림 · 한 건 값)
- `TalkCard.tsx`는 문장 목록을 받는 칸(`TalkLines`)으로 나눠 둘이 함께 쓴다
- `DeepTab`은 `rx?: ReactNode`를 받으면 [내원 · 매출] · [처방] 단추를 그린다. 어느 쪽인지는 `StatsScreen`이 들고 있다(탭을 옮겨도 남게)
- PC만 만들고 넓은 표는 표 칸만 옆으로 밀린다. 오르내림은 부호 글자와 함께, 최고는 굵기와 읽어 주는 글과 함께

## 4. 비트와 100% 같음을 확인하는 길(배포 전, 저장소에 숫자를 넣지 않음)
1. 도우미의 진짜 읽기로 이 PC 비트의 날마다 처방 줄(코드 · 건수 · 금액만)을 만든다
2. 따로 쓴 SQL로 날마다 · 달마다 처방별로 다시 센다 → 1과 견줌
3. 2의 값을 이 저장소 코드를 쓰지 않는 셈(파이썬)에 넣어 여섯 칸 숫자를 만들고, 1의 값을 넣은 이 기능의 셈과 하나하나 견줌

## 5. 시험
- 셈: 지어낸 2년 치 처방(`rx/fixture.ts`)과 손으로 센 작은 예, 저장소 셈을 쓰지 않는 다시 세기
- 화면 · 훅 · 잇기: 합성 자료
