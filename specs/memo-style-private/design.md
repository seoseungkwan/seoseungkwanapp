# 설계: 메모 모양 고침도 개인정보 글이면 저장하지 않기

## 1. `lib/precheck/memo/learn.ts` drafts
- `const style = styleChange(...)` 뒤 `if (style && !newDrug(...))`에서 `personalHit(style.to, input.forbidden)`이면 `skip('personal')`, 아니면 지금처럼 `skip('style', { style })`
- 학습 창(`LearnDialog`)은 줄의 `style`이 있을 때만 '모든 메모에'를 고를 수 있으니 따로 고치지 않는다. 메모 칸 띠(`useLearned`)는 `autoLearn` 결과의 `style` · `personal`을 그대로 보인다

## 2. `lib/storage/claimSettings.ts` applyStyleChange (한 겹 더)
- 맨 앞에서 `typeof change?.to === 'string' && personalHit(change.to, [])`이면 `'failed'`(서버 안 부름). 화면은 지금처럼 저장 실패 안내(E-SETTINGS-FAILED)
- `personalHit`은 이미 이 파일이 `learnedPersonal`에서 쓴다
