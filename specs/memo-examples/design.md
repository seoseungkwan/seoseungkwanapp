# 설계: 예시로 청구메모 설정 만들기

## 개요
- 셈은 `src/lib/precheck/memo/examples.ts` 한 파일(환자 자료 구역: 네트워크 · console · 저장소 · React 금지)에 둔다. HTML 도구의 `learnExamples.ts`를 옮기고, HTML 도구는 앞으로 이 파일을 가져다 쓴다
  - `readRx(text, known)` · `rxShown(rows)` · `same(wanted, got)` · `codeNotes` · `checkExamples` · `memoFor` · `learnFromExamples(start, examples, { today })` → `{ phrases, results, changed, added }`
  - 다시 쓰는 것: `createMemoEngine` · `validatePhrases` · `diffPhrases`, `learn.ts`(`applyLearned` · `autoLearn` · `styleChange` · `lineSlots` · `slotWords` · `toPattern` · `overLearnLimit` · `personalTest`), `autoTemplate.ts`, `autoFields.ts`, `onboarding/answers.ts` · `readMemo.ts`
  - 고침 후보마다 '맞은 예시 수 · 글 차이'로 점수를 매겨 고르고, 끝에 필요 없는 고침은 뺀다. 맞은 예시를 깨는 고침은 버린다
  - 개인정보 막기: 고침 뒤 바뀐 글 칸마다 `personalTest([])`가 걸리면 그 고침을 버린다
- 화면은 `src/components/settings/phrases/ExamplesTab.tsx`. 탭 키 `examples`(`why.ts` `PhraseTab` · `PHRASE_TAB_LABELS`, `HospitalPhrases.tsx` `TABS`의 '차트 줄임말' 다음). 예시 상태는 `HospitalPhrases`가 들고(탭을 옮겨도 남게) 그 화면이 닫히면 사라진다
  - [예시로 설정 만들기]는 지금 초안으로 `learnFromExamples`를 부르고 결과 phrases를 초안에 넣는다(`onChange`). 만들기 전 초안을 잡아 두고 [되돌리기]가 돌려놓는다
  - 바뀐 칸 표는 `diffPhrases(만들기 전, 만든 뒤)`의 label · before · after
  - 셈이 0.3~0.6초 걸리므로 누른 뒤 단추 글을 '만드는 중…'으로 바꾸고 막는다(다음 틀에서 셈)

## 기본값
- 예시 칸 이름표: '차트 글' · '처방' · '원하는 메모', 결과 칸: '원하는 메모' · '지금 설정 메모'
- '처음 보는 코드' 줄의 칸: 이름(글) · 구분(시술 · 문구 고르기) · 부위(비움 · 부위 고르기), 단추 [더하기]
- 셈 결과의 알림 글(새 코드 더함 · 지운 코드 · 다르게 바람)은 그 예시 결과 밑에 작은 글로 보인다
