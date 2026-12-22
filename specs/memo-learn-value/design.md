# 설계: 한 환자의 좌우 · 레벨 · 부위를 문장째 배우지 않기

## 1. `lib/precheck/memo/learn.ts` (순수, 환자 자료 구역)
- `ownHits(text, words, tpl): OwnHit[]` — 글에 글자로 남은 그 환자 값과 그 자리(칸 종류 · 견줄 뜻 · 부위 키). 부위 · 레벨로 잘못 읽히는 말(`NOT_VALUE`)은 같은 길이의 빈칸으로 지우고 본다
  - 좌우: `SIDE_ANY`(memo-style-value, '부어오른'의 오른은 뺌) · 병원 좌우 글자 · 부위 낱말이나 `{부위}` · 하지 · 손 앞에 붙은 한 글자(`R {부위}` · `좌하지`) · 괄호 속 `(R)` · 홀로 선 대문자 `R` · `L`. 뜻(rt · lt · both)으로 견준다
  - 레벨: `LEVEL_HEAD` · 시술 준말에 붙은 것(`MBBL4,5`) · 척추 글자 없는 묶음(모두 1~12이고 바로 뒤에 세는 말 `COUNTED`가 없을 때)
  - 부위: 병원 부위 표기 · 부위 이름(`sitePairs`) · 쉬운 이름(`REGION_SHORT` 두 글자 이상 · 손가락 · 발가락 · 늑골). 뒤에 조사가 붙어도 본다. 차트 말 사전(`REGION`)은 시술 이름(SSNB · CPB)까지 부위로 읽으므로 쓰지 않는다
  - 번호: 서수(`3rd finger`) · index finger · thumb · 엄지 · 검지 · `2지`. 중지 · 약지는 '투약 중지' · '복약지도'와 헷갈려 보지 않는다
- `ownSlots(line, when, input): SlotKey[]` — 배울 문장(`to`)에 남은 값의 칸 종류. 줄 틀(`from`)에 이미 있는 값과 조건 부위(`when.regions`)의 부위는 뺀다. 더한 줄의 `after`는 보지 않는다(앞 줄을 못 찾아도 끝에 더하므로)
- `withoutOwn(text)` — 그 환자 값을 뺀 글자 · 숫자. 옛 줄과 새 줄이 같으면 값만 고친 것이라 `miss`를 비운다
- `autoLines(input): LearnDraftLine[]` — 저절로 학습이 보는 줄: `drafts`의 줄에서 `skip`이 없는 바꿈 · 더함이고 `ownSlots`가 있으면 `skip: 'value'`, `own` = 그 칸 종류. `autoLearn`과 Worker의 `valueKinds`가 쓴다
- `AutoLearnInput.keepValues` — 묶음 학습 · 예시로 만들기만 참(이 검사를 하지 않음). 비워 두면 검사한다(안전한 쪽이 기본)
- `learnLines`(학습 창 · 저절로 맞추기 증거)는 바꾸지 않는다. `LearnSkip` 종류는 늘지 않는다
- 조건은 지금 `lineWhen`(줄 정보 → 없으면 진료 전체)이다

## 2. `workers/precheck`
- `jobs.ts postLearnAuto`: `valueKindsOf(learnLines(input), …)` → `valueKindsOf(autoLines(input), …)`
- `learnJobs.ts valueKindsOf`: `own`이 있는 줄은 그 칸 종류를 싣고, 나머지는 지금처럼 옛 줄 · 새 줄의 칸을 견준다

## 3. 다른 곳(고치지 않음)
- 후보 → 학습(`saveLearnEdit`)은 `seen`만 보므로 저절로 막힌다. 남은 옛 후보는 90일 뒤 지워진다(지금 규칙)
- 묶음 학습 · 예시로 만들기는 `keepValues`로 불러 결과가 같다(제 `frozen` 검사가 있다)
- 처음 학습 [고치기]는 배울 줄이 없으면 지금 길(회색 '값만 고친 줄')로 간다
