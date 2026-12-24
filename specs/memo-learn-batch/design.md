# 설계: 예시로 만들기 · 저절로 맞추기도 한 환자의 좌우 · 레벨을 배우지 않기

## 1. 셈 하나로(learn.ts)
- memo-learn-value의 `ownHits`(글에 글자로 남은 그 환자 값)를 그대로 쓴다. `ownSlots`의 거르기(바꿀 틀에 이미 있는 값 · 조건에 있는 부위 빼기)를 `leftHits`로 빼서 함께 쓴다
- `leftValues(text, words, tpl, { from?, regions?, back? }): SlotKey[]`를 내보낸다: 남은 값의 칸 종류. `back`이면 홀로 선 `L`은 뺀다. 바꿀 틀의 홀로 선 `L`은 '이미 있는 왼쪽'으로 세지 않는다(새 글의 `L`만 넘어간다). `ownSlots`(사람이 고친 글)도 같은 `leftHits`를 쓴다
- `backOnly(text, visit글, words, tpl): boolean`: 원하는 글의 홀로 선 `L`이 모두 허리 표기인가(용어의 조건). 세 곳(예시 · 묶음 · 처방 문구)이 이것으로 `back`을 정한다. 부위로는 정하지 않는다(차트에서 허리를 못 읽는 진료가 많다)
- `ownHits`에 더하는 것: 홀로 선 한글 한 글자, `R-GNB`, `우견` 등 준말, 점 · 빈칸으로 이은 레벨, `4번 5번`, 레벨 칸 뒤 숫자. 척추 글자가 붙어도 첫 숫자가 1~12가 아니면(`C 500`) 레벨이 아니다
- `newValue`(모양 고침)는 `ownHits`가 찾은 좌우도 본다(허리 부위 표기의 홀로 선 `L`만 뺀다)
- `oddSides(text): string[]`: 글에 적힌 좌우 낱말(SIDE_ANY) 가운데 고를 수 있는 좌우 표기(BASE_SIDES · SIDE_STYLES)에 없는 것, 나온 차례 · 겹침 없음

## 2. 예시로 만들기(examples.ts)
- ② 시술 문구 틀: `frameFrozen` 다음에 `leftValues(틀, { back })`에 좌우나 레벨이 있으면 건너뛴다. 같은 틀 글은 한 번만 셈한다(예시 한 바퀴 안 Map)
- ③ 코드별 메모 문구: `frozen` 다음에 `leftValues(틀, { regions: [그 코드 rg] })`가 비지 않으면 건너뛴다. 부위 조건이 붙는 ⑤ 학습 줄이 이어서 맞춘다
- 시술 이름 후보(`nameFixes` · 처음 보는 코드): `leftValues(낱말)`에 좌우 · 레벨이 있으면 뺀다
- ⑤ 학습 줄: `frozen` 검사에 `leftValues(rule.to, { from: rule.from, regions: rule.when.regions })`가 빈 것을 더한다. 버린 줄이 있으면 줄 빼기(remove)도 버린다
- `checkExamples`: '달라요'이면 `oddSides(원하는 메모)`로 알림 글 한 줄. 화면(ExamplesTab)은 `notes`를 이미 작은 글로 보여 고칠 것이 없다

## 3. 저절로 맞추기
- autoBundle: 학습 거르기에 `leftValues(rule.to, { from, regions: rule.when.regions, back })`, 끝 낱말 거르기(`sentenceOf`)에 숫자가 든 낱말과 `leftValues(낱말)`을 더한다
- autoBuild `lineVote`: `toEngineTemplate` 틀에 `leftValues(틀, { from: 그 칸의 지금 틀, back })`로 좌우 · 레벨이 남으면 template을 null로(틀로 바꾸지 못한 고침과 같은 자리). 처음 만들기 · 다듬기 · 원장님마다 · 차트 말 · 물음이 모두 이 표를 쓴다
- autoCodes `roundShape`: `SIDE_WORD`에 `오른쪽` · `왼쪽` · `양쪽`(편)을 더하고, 만든 틀에 `leftValues`의 좌우 · 레벨이 남으면 null

## 4. 고치지 않음
- `autoLearn` · `learnLines` · Worker · 저장 쪽 · 화면
