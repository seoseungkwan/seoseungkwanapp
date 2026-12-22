# 설계: 한 환자의 좌우 · 레벨 · 부위가 [모든 메모에] 퍼지지 않게 하기

## 1. `lib/precheck/memo/learn.ts` (순수, 환자 자료 구역)
- `newValue(from, to, tpl, key)` — 바뀐 글 `to`에 옛 글 `from`에 없던 그 환자 값이 있나. `key` = 부위 표기 고침의 부위 키, 고정 문구면 null
  - 좌우: 뜻(rt · lt · both)으로 읽어 견준다(`Rt` → `우측`은 새 값이 아님). 한 글자 `R` · `L` · 우 · 좌 · 양은 부위 표기 고침에서만 본다(고정 문구의 `1 L` · `양 조절`과 헷갈림)
  - 레벨: `LEVEL` 모양(대소문자 무시). 척추 글자가 없는 숫자 묶음은 부위 표기 고침에서만, 바로 뒤가 한글이면 뺀다
  - 부위: `REGION`이 읽는 부위 키와 병원 부위 표기 · 이름(`sitePairs`)의 부위 키. 이 고침의 부위 키(`key`)와 옛 글에 있던 키는 뺀다
- `siteChange` · `fixedChange`는 새 줄이 되는 고침을 찾았는데 `newValue`이면 `'value'`를 돌려준다
- `styleFound(old, next, phrases): StyleChange | 'value' | null` = 지금 차례 그대로. 밖에 내는 `styleChange`는 `'value'`를 null로 바꾼다(예시로 만들기는 고치지 않아도 된다)
- `drafts`: 모양 고침 → 되돌림 → 값만(줄 틀이 같거나 `styleFound`가 `'value'`이고 약 이름을 넣지 않음) 차례. `LearnSkip` 종류는 늘지 않는다

## 2. 다른 곳(고치지 않음)
- 띠의 회색 줄(`valueKindsOf` → '이 환자만 다른 …')은 `skip: 'value'` 줄의 옛 줄 · 새 줄 칸을 견주므로 그대로 좌우 · 레벨 · 부위가 나온다
- 저절로 맞추기 `styleDrafts`는 `skip: 'style'`만 모으므로 저절로 빠진다. `lineVote`는 값만 고침을 '그대로'로 센다(지금 규칙)
- 예시로 만들기 ①(`exampleSteps`)은 `styleChange`가 null이면 그 걸음을 내지 않는다
