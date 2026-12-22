# 설계: 한 환자의 좌우 · 레벨 · 부위를 문장째 배우지 않기

## 1. `lib/precheck/memo/learn.ts` (순수, 환자 자료 구역)
- `ownValues(text, words, tpl): Set<string>` — 글에서 칸 `{…}`과 부위 · 레벨로 잘못 읽히는 말(`NOT_VALUE`)을 뺀 뒤 남은 그 환자 값. 뜻으로 적는다: `side:…` · `level:…` · `site:부위 키` · `number:…`
  - 좌우: 병원 좌우 글자(`scanOf`)와 `SIDE_ANY`(memo-style-value), 부위 낱말에 붙여 쓴 한 글자 좌우(`R-knee` · `좌무릎`). 한 글자 좌우 혼자는 보지 않는다(좌상 · 양호 · 우선)
  - 레벨: `scanOf`의 레벨과 `LEVEL_HEAD`. 척추 글자 없는 숫자 묶음은 바로 뒤에 세는 말(회 · 차 · 주 · 일 · 개월 · 년 · 시간 · 분 · 초 · cc · ml · mg · cm · mm · %)이 있으면 뺀다. `4,5번` · `4,5 차단` · `4-5 분절` · `4,5 주사`는 레벨이다
  - 부위: 병원 부위 표기 · 부위 이름(`sitePairs`) · 쉬운 이름(`REGION_SHORT` 두 글자 이상). 한글은 뒤에 조사가 붙어도 본다. 차트 말 사전(`REGION`)은 시술 이름(SSNB · CPB)까지 부위로 읽으므로 쓰지 않는다
  - 번호: 서수(`3rd`)와 thumb · 엄지 · 검지. 중지 · 약지는 '약물 중지' · '복약지도'와 헷갈려 보지 않는다
- `keepsOwnValue(line, when, input)` — 배울 문장(`to`)의 값 가운데 줄 틀(`from` · `after`)에 없고, 부위면 조건 부위(`when.regions`)에도 없는 것이 있나
- `autoLines(input): LearnDraftLine[]` — 저절로 학습이 보는 줄: `drafts`의 줄에서 `skip`이 없는 바꿈 · 더함이고 `keepsOwnValue`면 `skip: 'value'`. 칸 글자를 뺀 옛 줄과 새 줄이 같으면 `miss`도 비운다. `autoLearn`과 Worker의 `valueKinds`가 쓴다
- `learnLines`(학습 창 · 저절로 맞추기 증거)는 바꾸지 않는다. `LearnSkip` 종류는 늘지 않는다
- 조건은 지금 `lineWhen`(줄 정보 → 없으면 진료 전체)이다

## 2. `workers/precheck`
- `jobs.ts postLearnAuto`: `valueKindsOf(learnLines(input), …)` → `valueKindsOf(autoLines(input), …)`
- `learnJobs.ts valueKindsOf`: 더한 줄(`skip: 'value'`)은 문장에 글자로 남은 칸 종류를 싣는다. 바꾼 줄은 지금처럼 옛 줄 · 새 줄의 칸을 견준다. 종류를 모르면 비고, 띠는 지금 글 '이 환자 값(좌우·부위·레벨·약)만 고친 줄 n개는 학습하지 않았어요.'다

## 3. 다른 곳(고치지 않음)
- 후보 → 학습(`saveLearnEdit`)은 `seen`만 보므로 저절로 막힌다. 남은 옛 후보는 90일 뒤 지워진다(지금 규칙)
- 묶음 학습 · 예시로 만들기는 `autoLearn` 뒤에 `frozen` 검사가 또 있어 결과가 같다(그 줄이 먼저 빠질 뿐)
- 처음 학습 [고치기]는 배울 줄이 없으면 지금 길(회색 '값만 고친 줄')로 간다
