# 설계: 예시로 만들기 · 저절로 맞추기도 한 환자의 좌우 · 레벨을 배우지 않기

## 1. 셈 하나로(learn.ts)
- memo-learn-value의 `ownHits`(글에 글자로 남은 그 환자 값)를 그대로 쓴다. `ownSlots`의 거르기(바꿀 틀에 이미 있는 값 · 조건에 있는 부위 빼기)를 `leftHits`로 빼서 함께 쓴다
- `leftValues(text, words, tpl, { from?, regions?, back? }): SlotKey[]`를 내보낸다: 남은 값의 칸 종류. 허리 줄(`back`, 안 주면 `regions`에 허리가 있을 때)의 홀로 선 `L`은 뺀다. `ownSlots`(사람이 고친 글)는 지금과 같다
- `oddSides(text): string[]`: 글에 적힌 좌우 낱말(SIDE_ANY) 가운데 고를 수 있는 좌우 표기(BASE_SIDES · SIDE_STYLES)에 없는 것, 나온 차례 · 겹침 없음

## 2. 예시로 만들기(examples.ts)
- ② 시술 문구 틀: `frameFrozen` 다음에 `leftValues(틀, { regions: 그 예시 시술 부위 })`에 좌우나 레벨이 있으면 건너뛴다. 같은 틀 글은 한 번만 셈한다(예시 한 바퀴 안 Map)
- ③ 코드별 메모 문구: `frozen` 다음에 `leftValues(틀, { regions: [그 코드 rg] })`가 비지 않으면 건너뛴다. 부위 조건이 붙는 ⑤ 학습 줄이 이어서 맞춘다
- ⑤ 학습 줄: `frozen` 검사에 `leftValues(rule.to, { from: rule.from, regions: rule.when.regions })`가 빈 것을 더한다
- `checkExamples`: '달라요'이면 `oddSides(원하는 메모)`로 알림 글 한 줄. 화면(ExamplesTab)은 `notes`를 이미 작은 글로 보여 고칠 것이 없다

## 3. 저절로 맞추기
- autoBundle: 학습 거르기에 `leftValues(rule.to, { from, regions: rule.when.regions, back: 대표 진료 비트 글에 L · S 레벨이 있나 })`, 끝 낱말 거르기(`sentenceOf`)에 `leftValues(낱말)`을 더한다
- autoBuild `lineVote`: `toEngineTemplate` 틀에 `leftValues(틀, { from: 그 칸의 지금 틀, regions: 그 줄 부위 })`로 좌우 · 레벨이 남으면 template을 null로(틀로 바꾸지 못한 고침과 같은 자리). 처음 만들기 · 다듬기 · 원장님마다 · 차트 말 · 물음이 모두 이 표를 쓴다
- 줄 부위: `CodeLine.regions`(엔진 줄 정보의 부위)를 `readEvidence`가 싣는다

## 4. 고치지 않음
- `autoLearn` · `learnLines` · Worker · 저장 쪽 · 화면
