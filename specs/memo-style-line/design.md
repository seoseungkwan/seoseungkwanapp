# 설계: 모양 고침 [이 학습만]이 저장되게 하기

## 1. `lib/precheck/memo/learn.ts` (순수, 환자 자료 구역)
- `pinnedRule(engine, next, field, words): { from, to } | null` — 줄 앞 표시를 뗀 두 몸에서 `scanOf`로 칸 글자를 나온 대로 모은다(겹침도 센다). 새 줄에 엔진 줄에 없던 칸 글자가 있으면(모양 고침이 바꾸는 칸은 개수가 늘면) `null`. 칸마다 두 줄에 **한 번씩, 같은 글자**이고 `field`가 바꾸는 칸이 아니면 연 칸(`{칸}`), 아니면 글자 그대로. `from`은 `toPattern`처럼 빈칸을 하나로 모은다(`compile`은 빈칸 여럿도 맞춘다)
- drafts: 모양 고침이면 `origin?.engine`이 있을 때 `pinnedRule`로 `from` · `to`를 채운다. 둘 다 비지 않고 `fitsLine`이고 `personalHit`이 아닐 때만 싣는다. `learn.ts`의 개인정보 검사는 넓히지 않는다(privacy-wide AC-17901.3: 저장된 기록이 바뀌지 않게). `skip` · `style`은 그대로라 `autoLearn` · `autoBuild` · `autoTune` · `valueKindsOf`(모두 `skip`으로 거른다)는 바뀌지 않는다
- `openSlots(from, to, words)` — 문장에 `{칸}`이 있고 줄 틀에 그 칸 글자가 하나면 `{칸}`으로. 없거나 둘 이상이면 그대로
- `pinnedSlots(from, words): SlotKey[]` — 줄 틀에 글자 그대로 남은 칸
- 학습이 더한 줄(엔진 줄 없음)은 채우지 않는다: 앞 줄 틀로는 그 값을 묶을 수 없고, 옛 더함 학습과 함께 두 줄이 나온다

## 2. `components/claim/rows/LearnDialog.tsx`
- `styleLearnable(line)` = 줄 틀 · 문장이 차 있고 둘 다 `isPrivateText`(lib/forms/private, 띄어 쓴 전화 · 주민번호까지)가 아님. 새로 생긴 [이 학습만] 저장 길(학습 창 · 띠)만 이 문을 지난다. [이 학습만]은 이때만 그린다. [저장]은 모양 고침 줄이면 `from`에 `openSlots(line.from, 문장, draft.words)`를 쓴다
- 모양 고침 줄의 `LearnSentence`에 `pinned = pinnedSlots(openSlots(line.from, 문장, words), words)`를 준다
- `components/settings/phrases/LearnEditor.tsx` `LearnSentence`: 새 칸 `pinned?: readonly SlotKey[]`(없으면 지금 그대로). '글자 그대로' 안내에서 그 칸을 뺀다

## 3. `components/claim/memo/useLearned.ts` learnStyleLine
- 그 모양 고침(`sameStyle`)인 줄 가운데 `styleLearnable`인 줄을 모두 `saveLearned` 한 번으로 저장한다. 하나도 없거나 조건이 비면(`whenCount` 0, 저장 쪽이 조용히 버리고 됐다고 함) 서버를 부르지 않고 `failed`. 나머지는 그대로다(조건 = 그 진료 처방 코드 + 부위)

## 4. 받아들이는 것
- 부위 표기를 같은 부위의 다른 이름을 덧붙여 고치면(`knee` → `knee(슬관절)`처럼 둘 다 아는 글자) [이 학습만]으로는 배우지 않는다. [모든 메모에]는 된다
- 좌우 · 레벨 · 부위 글자가 바뀐 모양 고침은 같은 값인 진료에만 쓰인다. 다른 값도 바꾸려면 [모든 메모에]를 누르거나 그 진료에서 한 번 더 고친다(틀린 좌우를 쓰는 것보다 낫다)
- 띠는 줄 틀을 미리 알지 못해 [이 학습만]을 늘 그린다(시안 그대로). 배울 수 없는 줄이면 실패 안내
