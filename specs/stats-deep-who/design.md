# 설계: 통계 탭 [깊이 보기]의 [환자] 보기

## 0. 큰 결정
- 새 표 · 새 함수 · 도우미 명령 없음. 이미 저장된 `stats_months.sections`(달마다 합계, 이름 · 차트번호 없음)를 읽는 함수 하나만 더한다
- 숫자를 믿을 수 있는지는 이미 읽은 날 줄(깊이 보기 25달치)과 견줘 정한다(이번 달이 덜 끝났으면 작년과 견줄 달이 하나 모자라 앞선 한 달의 날 줄만 더 읽는다): 접수 합이 1건이라도 다르거나 빠진 날이 있으면 그 달을 통째로 비운다
- 덜 끝난 달은 사람 수를 같은 날까지 자를 수 없어 쓰지 않는다

## 1. 셈 `src/lib/revenue/deep/who/` (순수 함수)
- `book.ts`: `makeWho(days, lastDay, saved) → WhoBook`(끝난 달마다 쓸 수 있는지와 숫자) · `shownOf`(13달) · `monthOfBook`
- `people.ts`: `peopleRows(book)` · `peopleTsv` · `ageMoves(book, month, against)`
- `grid.ts`: `ageGrid` · `timeGrid` · `doctorGrid` → 줄 × 달 숫자(모르면 null) · `peakAt` · `gridTsv`
- `talk.ts`: `talkWho`
- `fixture.ts`: 시험 · 사진용 지어낸 달 합계

## 2. 저장소 `src/lib/storage/stats.ts`
- `readMonthSections(range)`: `month, partial, source, sections, updated_at`을 달 차례로 끝까지. 검사(`validateMonthSections`)를 넘고 달 · partial이 줄과 같은 비트 줄만 숫자를 주고 아니면 null. 실패는 E-STATS-READ-FAILED

## 3. 화면 `src/components/stats/deep/`
- `useSideBook.ts`: [처방] · [환자]가 함께 쓰는 '눌러야 읽고, 날 줄이 바뀌면 앞 숫자를 보인 채 다시 읽는' 훅. `rx/useDeepRx.ts`에서 떼어 냈다
- `who/useDeepWho.ts` · `who/WhoPane.tsx`(칸 여섯) · `who/PeopleCard.tsx` · `who/AgeMovesCard.tsx` · `who/GridCard.tsx`(13달 표 하나로 나이대 · 요일 시간 · 원장님)
- `DeepTab`은 `who?: ReactNode`도 받고, 있는 쪽만 단추로 보인다
- PC만 만들고 넓은 표는 표 칸만 옆으로 밀린다. 오르내림은 부호 글자와 함께, 최고는 굵기와 읽어 주는 글과 함께

## 4. 비트와 100% 같음을 확인하는 길(배포 전, 저장소에 숫자를 넣지 않음)
1. 도우미의 진짜 읽기 → 웹의 진짜 셈으로 이 PC 비트의 달 합계를 만든다(환자 줄은 메모리에서만 지나고 파일에 쓰지 않음)
2. 따로 쓴 SQL로 달마다 나이대 · 요일 · 시간 · 문 연 날 · 원장님 환자 / 신환 / 매출을 다시 센다 → 1과 견줌
3. 2의 값을 이 저장소 코드를 쓰지 않는 셈(파이썬)에 넣어 칸 숫자를 만들고, 1의 값을 넣은 이 기능의 셈과 하나하나 견줌

## 5. 시험
- 셈: 지어낸 달 합계(`who/fixture.ts`)와 손으로 센 작은 예, 저장소 셈을 쓰지 않는 다시 세기
- 저장소 · 화면 · 훅 · 잇기 · 체험판: 합성 자료
