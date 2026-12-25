# 설계: 통계 탭 [깊이 보기]의 [치료받은 분] 보기

## 0. 큰 결정
- 새 표 · 새 함수 · 도우미 명령 없음. 이미 저장된 달 합계(`stats_months`의 처방 · 묶음 줄)와 날마다 처방 건수(`sales_day_counts`)를 읽기만 한다
- 어느 달을 쓸지는 [환자] 보기의 `makeWho`를 그대로 쓴다. 처방 · 묶음 줄은 같은 줄(`stats_months`)의 다른 칸이라, 접수 합이 그 달 내원과 같은지 한 번 더 본다(두 번 읽는 사이에 새로 저장된 경우)
- 건수 = 온 환자 × 받은 비율 × 한 분당 건수. 셋의 곱이 건수와 늘 같으므로 차이를 차례 없이 공평하게 나눌 수 있다(`lib/consulting/decompose`의 `shapley` · `settle`)
- 환자 100명 가운데 · 신환 100명 가운데는 그 달 온 서로 다른 환자(`sections.mix.people`) · 그 달 신환(`totals.newPatients`)으로 나눈다

## 1. 셈 `src/lib/revenue/deep/treated/` (순수 함수)
- `book.ts`: `makeTreated(who, payloads, daily, lines) → TreatedBook`(daily = 처방을 아는 날인지, lines = 날마다 저장된 건수 — 진료가 없던 날 것도 더하려고 줄 그대로)(끝난 달마다 온 환자 · 신환 · 처방 줄 · 묶음 줄 · 건수) · `codeItems` · `figuresOf(month, item)`(받은 분 · 신환 · 횟수 나눔 · 건수와 비율) · `treatedView`(줄 차례) · `pairOf`(볼 달과 견줄 달) · `staleMonths`
- `reasons.ts`: `reasonView`(건수가 왜 달라졌나) · `reasonsTsv`
- `people.ts`: `peopleView`(치료마다 받은 분) · `freshView`(신환이 처음 온 날) · 표 글
- `grid.ts`: `treatedGrid`(13달) · `gridTsv`
- `talk.ts`: `talkTreated`
- `fixture.ts`: 시험 · 사진용 지어낸 달 줄(환자마다 받은 날을 만들어 센다)

## 2. 화면 `src/components/stats/deep/treated/`
- `useDeepTreated.ts`: `useSideBook`으로 넷을 함께 읽는다(앞선 한 달의 날 줄 · 달 합계 · 달 줄 · 날마다 건수)
- `items.ts`: 저장된 통계 묶음 → 줄(묶음 열쇠는 `treatmentView.ts`의 `groupKey`. 셈 폴더가 화면 폴더를 부르지 않게 여기서 만든다)
- `TreatedPane.tsx`(고르기와 칸 여섯) · `TimesCard.tsx` · `TableCards.tsx`(까닭 · 받은 분 · 신환) · `TreatedGridCard.tsx`. 표는 [하루 치료량]의 `NumberTable`을 함께 쓴다
- `DeepTab`은 `treated?: ReactNode`도 받고, 있는 쪽만 단추로 보인다
- PC만 만들고 넓은 표는 표 칸만 옆으로 밀린다. 오르내림은 부호 글자와 함께, 최고는 굵기와 읽어 주는 글과 함께

## 3. 비트와 100% 같음을 확인하는 길(배포 전, 저장소에 숫자를 넣지 않음)
1. 도우미의 진짜 읽기 → 웹의 진짜 셈으로 이 PC 비트의 달 줄을 만든다(환자 줄은 메모리에서만 지나고 파일에 쓰지 않음)
2. 따로 쓴 SQL로 달 · 처방 · 묶음마다 받은 분 · 신환 · 1/2/3~5/6번 이상 · 건수를 다시 센다 → 1과 견줌
3. 2의 값을 이 저장소 코드를 쓰지 않는 셈(파이썬)에 넣어 칸 숫자를 만들고, 1의 값을 넣은 이 기능의 셈과 하나하나 견줌

## 4. 시험
- 셈: 지어낸 자료(`treated/fixture.ts`)와 손으로 센 작은 예, 이 폴더 셈을 쓰지 않는 다시 세기
- 화면 · 훅 · 잇기 · 체험판: 합성 자료
