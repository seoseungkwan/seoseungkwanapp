# 작업 분할: 청구 메모 다듬기 — 좌우 고장·학습 안전장치·빈칸 손 줄이기 (claim-memo-tune)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`, `- 차례:`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다.
>
> **할 순서**(ssk-work-style: TASK마다 일꾼 하나, 기다릴 것 없는 TASK는 한꺼번에, 검토는 끝에 한 번). 같은 Phase의 TASK는 고치는 파일이 겹치지 않는다(따로 worktree).
> - Phase 1 (일꾼 하나): TASK-1 — 설정·메시지 모양(뒤 TASK가 모두 쓰는 타입과 검사). 새 칸은 모두 있어도 되고 없어도 되는 칸이라 지금 코드가 그대로 돈다.
> - Phase 2 (일꾼 셋, TASK-1을 합친 뒤): TASK-2 ∥ TASK-3 ∥ TASK-4 — 엔진 / 학습 순수 함수 / 저장·설정 바뀜.
> - Phase 3 (일꾼 셋, Phase 2를 합친 뒤): TASK-5 ∥ TASK-6 ∥ TASK-7 — Worker / 설정 화면 / 청구 화면. **TASK-6·7은 시안 승인 뒤**에 시작한다(TASK-5는 기다리지 않는다). 화면 TASK는 Worker 메시지를 TASK-1 타입대로 가짜 Worker로 시험한다.
> - 끝: ssk-finish-check(전체 시험·lint·tsc·build, 하네스 화면 사진 1440). `helper/`·`extension/`·`supabase/migrations/`·`src/lib/bridge/`는 어느 TASK도 고치지 않는다(AC-9414.3).
> - 배포 전(저장소 밖, 숫자만): 2년 다시 돌려 보기를 새 엔진·새 학습 규칙으로 한 번 더 해서 '같음 %'가 떨어지지 않는지 본다(환자 정보는 PC 밖으로 안 나감, ssk-bit-db-probe 규칙).

## 먼저 할 일 (코드 작업 아님)
1. 사용자가 이 명세를 보고 `/sdd approve claim-memo-tune`을 입력한다.
2. 시안(ssk-screen-check): `docs/mockups/claim-memo-tune/index.html`(`?s=band`: 후보·학습 띠와 줄 보기·값만 고침·꺼짐 · `?s=holes`: [부위 확인] 꼬리표·[회차 확인]·[레벨 확인]·[약 확인] 단추와 '약 앞으로도' 띠 · `?s=why`: 지난 메모로 채움 · `?s=learn`: 학습 탭 마지막 쓴 날·꺼진 까닭·후보 묶음 · `?s=rules`: 레벨 글자 붙여 쓰기 칸)과 `notes.md` '화면 글'(= requirements.md '화면 글' 한 글자도 같게)을 만들어 사용자 승인을 받는다. PC 너비(1440)만 그린다. 승인 전에는 TASK-6·7 화면 코드를 쓰지 않는다.

## TASK-1: 설정·메시지 모양 — 후보·줄 조건·마지막 쓴 날·꺼진 까닭·레벨 붙여 쓰기 칸, 새 Worker 메시지
- REQ: REQ-9402, REQ-9403, REQ-9405, REQ-9406, REQ-9414
- AC: AC-9402.5, AC-9403.5, AC-9414.4
- Files: src/lib/precheck/memo/types.ts, src/lib/precheck/memo/phrases.ts, src/lib/precheck/memo/phrases.test.ts, src/lib/precheck/memo/index.ts, src/types/precheck.ts
- Tests: src/lib/precheck/memo/phrases.test.ts
- TDD: required — design.md 2절·6-1절. `validatePhrases`가 `learnWait`(100개·`id` 'w'+8자·겹침 거절·학습과 같은 칸 한도)·`LearnRule.used/miss/off`·`when.line`·`TPL.levelTight`를 받고 틀린 모양은 거절한다. 옛 모양(새 칸 없음)은 그대로 통과(AC-9414.4). 이름표 `TPL.levelTight` → '레벨 글자 붙여 쓰기'. `LEARN_WAIT_MAX` 내보내기. `src/types/precheck.ts`는 칸을 **더하기만** 한다(모두 있어도 되고 없어도 됨): `editMemo.via`, `drugHole`·`learnRules` 메시지, 새 `learnAuto` 칸(`now`·`seen`·`misses`·`sameVisit`·`valueOnly`·`lines`), `learnUsed.how`는 있어도 되는 칸으로, `VisitMemo.prevFill`, `HoleChoice.hints`·`drug`. 옛 칸(`add`·`update`)은 TASK-5·7이 다 옮긴 뒤 TASK-5가 지운다.
- 차례: Phase 1

## TASK-2: 엔진 — 좌우 고장·레벨 글자 붙여 쓰기·줄 정보·연골주사 지난 메모
- REQ: REQ-9401, REQ-9402, REQ-9405, REQ-9410, REQ-9414
- AC: AC-9401.1, AC-9401.2, AC-9401.3, AC-9401.4, AC-9401.5, AC-9401.6, AC-9402.1, AC-9402.2, AC-9405.3, AC-9410.1, AC-9410.2, AC-9410.3, AC-9410.4, AC-9414.1
- Files: src/lib/precheck/memo/engine.ts, src/lib/precheck/memo/sideMarker.test.ts, src/lib/precheck/memo/levelTight.test.ts, src/lib/precheck/memo/lineFacts.test.ts, src/lib/precheck/memo/prevCartilage.test.ts, src/lib/precheck/memo/golden.test.ts, src/lib/precheck/memo/fullText.test.ts, src/lib/precheck/memo/siteRules.test.ts, src/lib/precheck/memo/tsSites.test.ts
- Tests: src/lib/precheck/memo/sideMarker.test.ts, src/lib/precheck/memo/levelTight.test.ts, src/lib/precheck/memo/lineFacts.test.ts, src/lib/precheck/memo/prevCartilage.test.ts, src/lib/precheck/memo/golden.test.ts, src/lib/precheck/memo/fullText.test.ts, src/lib/precheck/memo/siteRules.test.ts, src/lib/precheck/memo/tsSites.test.ts
- TDD: required — design.md 3절. (1) `renderQuantityProcedure` `:503-532`만 고친다(3-1 규칙, `siteSide`이고 방향 표시 칸이 있을 때만). (2) `TPL.levelTight`면 `tightLevels`(3-2). (3) `lineFacts(visit)`·`pickSites`가 부위 키도 돌려줌(3-3), 메모 글은 바꾸지 않는다. (4) `analyzeMonth`가 `month.history`로 `prevCartilage`를 두고 연골주사 빈칸만 채움, `prevFills(visit)`, `IA_REGIONS` 내보내기(3-4). 골든·fullText·siteRules·tsSites 기대값은 바꾸지 않는다(AC-9401.6·AC-9402.2·AC-9414.1 — 시험 파일은 돌려서 확인만, 고쳐야 하면 멈추고 알린다).
- 차례: Phase 2 (TASK-3·4와 동시)

## TASK-3: 학습 순수 함수 — 학습하지 않는 고침·줄 조건·90일 쉼·지킨 학습·모양 고침 다섯째·지난 메모 출처
- REQ: REQ-9402, REQ-9404, REQ-9405, REQ-9406, REQ-9407, REQ-9408, REQ-9410
- AC: AC-9402.3, AC-9402.4, AC-9404.1, AC-9404.2, AC-9404.3, AC-9404.4, AC-9404.5, AC-9404.7, AC-9405.1, AC-9405.2, AC-9405.4, AC-9406.1, AC-9406.4, AC-9407.2, AC-9408.1, AC-9410.5
- Files: src/lib/precheck/memo/learn.ts, src/lib/precheck/memo/learn.test.ts, src/lib/precheck/memo/why.ts, src/lib/precheck/memo/why.test.ts
- Tests: src/lib/precheck/memo/learn.test.ts, src/lib/precheck/memo/why.test.ts
- TDD: required — design.md 4절. `learnLines` 까닭 표(4-1) 차례 그대로, `HOLE`을 `[약 확인: …]`까지 넓힘. `autoLearn`은 `{ seen, misses, style, personal, valueOnly, lines }`(4-2), 조건은 줄 정보(`when.line`), 없으면 진료 전체. `whenMet`·`sameWhen`이 `line`을 본다. `resting`·`applyLearned`의 꺼짐·쉼 거르기(4-3), `keptLearned`(4-4), `styleChange`의 `levelTight`(4-5, `StyleField`에 더함), `overLearnLimit`에 후보 수, `explainLines`의 `filled`(4-6). 예외: claim-learn 시험 가운데 `autoLearn`이 바로 `add`·`update`를 내던 기대(AC-9301.1 '이미 학습이 쓴 줄을 다시 고치면 그 학습 문장을 바꿈'·위험 1·2·5 모양)만 이 명세 AC로 바꾸고 이름을 tdd 기록에 적는다.
- 차례: Phase 2 (TASK-2·4와 동시)

## TASK-4: 저장·설정 바뀜 — 후보·승격·잇달아 고침 한 번에 쓰기와 되돌리기·끝냄 기록·약 고름·학습만 바뀐 것
- REQ: REQ-9402, REQ-9403, REQ-9406, REQ-9407, REQ-9409, REQ-9413, REQ-9414
- AC: AC-9402.3, AC-9403.1, AC-9403.2, AC-9403.3, AC-9403.4, AC-9403.5, AC-9403.6, AC-9403.7, AC-9406.2, AC-9406.3, AC-9406.6, AC-9407.1, AC-9407.3, AC-9409.1, AC-9409.2, AC-9413.4, AC-9414.2
- Files: src/lib/storage/claimSettings.ts, src/lib/storage/claimSettings.test.ts, src/lib/precheck/settingsChanged.ts, src/lib/precheck/settingsChanged.test.ts, src/guardrails.test.ts
- Tests: src/lib/storage/claimSettings.test.ts, src/lib/precheck/settingsChanged.test.ts, src/guardrails.test.ts
- TDD: required — design.md 5절. `saveLearnEdit`·`undoLearnEdit`·`waitKey`(5-1, `changePhrases` 한 번 안에서 miss → 승격·후보 → 정리), `saveLearned`가 같은 후보를 함께 지움, `noteLearnDone`(5-2, 겹침 뺌·하루 한 번), `saveDrugChoice`·`STYLE_FIELDS` 'levelTight'(5-3, 타입은 글자 모음으로 두어 TASK-3을 기다리지 않는다), `phrasesView`가 `learned`·`learnWait`·`learnKinds`를 빼고 `learningChanged`(5-4). `tickLearned`는 TASK-7이 옮길 때까지 그대로 둔다. `guardrails.test.ts`는 후보·끝냄·약 고름 요청에 환자 값(이름·차트번호·내원번호·진료 날짜·메모 글)이 없는지 보는 시험만 더한다. 예외: `settingsChanged.test.ts`의 '학습 문장·조건이 바뀌면 띠'(claim-learn AC-9302.7 몫) 기대만 AC-9409.1로 바꾸고 이름을 tdd 기록에 적는다.
- 차례: Phase 2 (TASK-2·3과 동시)

## TASK-5: Worker — 학습 잇기·같은 진료 가리기·끝낼 때 지킨 학습·빈칸 단추 재료·약 넣기·빼기·학습 조용히 바꾸기
- REQ: REQ-9403, REQ-9404, REQ-9405, REQ-9406, REQ-9407, REQ-9409, REQ-9410, REQ-9411, REQ-9412, REQ-9413
- AC: AC-9403.1, AC-9403.3, AC-9403.7, AC-9404.6, AC-9405.1, AC-9405.2, AC-9406.1, AC-9406.2, AC-9407.1, AC-9407.2, AC-9409.1, AC-9410.6, AC-9411.1, AC-9411.2, AC-9411.3, AC-9411.4, AC-9412.1, AC-9412.2, AC-9413.1, AC-9413.2, AC-9413.3
- Files: src/workers/precheck/jobs.ts, src/workers/precheck/jobs.test.ts, src/workers/precheck/learnJobs.ts, src/workers/precheck/learnJobs.test.ts, src/workers/precheck/holeChoices.ts, src/workers/precheck/holeChoices.test.ts, src/types/precheck.ts, src/lib/precheck/memo/learn.ts, src/lib/precheck/memo/learn.test.ts, src/guardrails.test.ts
- 합친 뒤 더함(11-29, Phase 2 일꾼 보고): `learnJobs.test.ts`의 autoLearn·learnAuto·learnDraft 기대 9개를 새 모양(`seen`·`misses`·`valueOnly`·`lines`, `update` 없음, `miss: null`)으로 바꾼다. `learn.ts` `autoLearn`의 옛 칸 `add`·`update`(TASK-3이 tsc 때문에 남김)를 지우고, `guardrails.test.ts` AC-9316.2의 `auto.add`를 `seen`으로 옮긴다. Worker는 `lib/storage`를 못 부르므로 `waitKey`와 같은 셈을 `learn.ts`에 두고(`claimSettings.ts`의 것과 같은 결과를 시험으로 맞춘다), `learnInput`에 `facts`·`drugs`·`used`를 넘긴다.
- Tests: src/workers/precheck/jobs.test.ts, src/workers/precheck/learnJobs.test.ts, src/workers/precheck/holeChoices.test.ts
- TDD: required — design.md 6절. 덧씌우기에 `lineFacts`·오늘, 메모 보기에 `prevFill`, `editMemo.via`(hole = 학습 셈 없음, first = `now`), `waitFrom`·`missFrom`(이 불러오기 메모리), 끝냄마다 `keptLearned`를 모아 `learnUsed` 한 번(`how:'edited'` 보내기 없앰), `holeChoices.ts`(6-3, 순수: 주상병·지난 메모 60일·회차·레벨·약), `drugHole`(6-4, 고친 글이면 `drug` 칸 없음), `learnRules`. 다 옮긴 뒤 `src/types/precheck.ts`의 옛 `learnAuto` `add`·`update`와 `learnUsed.how`를 지운다(TASK-7이 같은 Phase에서 새 칸으로 옮긴다). 예외: `jobs.test.ts`의 `learnAuto` `add`·`update` 기대와 'edited → learnUsed' 기대만 이 명세 AC로 바꾸고 이름을 tdd 기록에 적는다.
- 차례: Phase 3 (TASK-6·7과 동시, 시안을 기다리지 않음)

## TASK-6: 설정 화면 — 학습 탭(마지막 쓴 날·꺼진 까닭·다시 켜기·후보 묶음)·레벨 글자 붙여 쓰기 칸 (시안 승인 뒤)
- REQ: REQ-9402, REQ-9403, REQ-9406
- AC: AC-9402.5, AC-9403.8, AC-9406.4, AC-9406.5
- Files: src/components/settings/phrases/LearnTab.tsx, src/components/settings/phrases/LearnTab.test.tsx, src/components/settings/HospitalPhrases.tsx, src/components/settings/HospitalPhrases.test.tsx, src/components/settings/phrases/RulesTab.tsx, src/components/settings/phrases/RulesTab.test.tsx, src/components/settings/phrases/saveDiffRows.ts, src/components/settings/phrases/saveDiffRows.test.ts
- Tests: src/components/settings/phrases/LearnTab.test.tsx, src/components/settings/HospitalPhrases.test.tsx, src/components/settings/phrases/RulesTab.test.tsx, src/components/settings/phrases/saveDiffRows.test.ts
- TDD: required — **시안 ?s=learn·rules 승인 뒤**, 글자는 requirements.md '화면 글' 그대로. design.md 7-2절: 표 머리 '마지막 쓴 날', 꺼진 까닭(`off` 또는 `resting`), 켜면 `off`·`miss` 지우고 `used` 오늘, 후보 묶음 [지우기], `withLearnedChanges`가 `left`·`used`·`miss`는 서버 값을 지키고(다시 켠 학습만 내 값) 내가 지운 후보만 지움, 표기 규칙 켜고 끄기에 `levelTight`, SaveDiff '후보: {이름}'. 예외: `LearnTab.test.tsx`의 표 머리 여섯 칸 기대(claim-learn AC-9304.1)만 일곱 칸으로 바꾸고 이름을 tdd 기록에 적는다.
- 차례: Phase 3 (TASK-5·7과 동시)

## TASK-7: 청구 화면 — 후보·학습 띠와 줄 보기·빈칸 단추(꼬리표·회차·레벨·약)·약 앞으로도·지난 메모로 채움·학습 조용히 반영 (시안 승인 뒤)
- REQ: REQ-9402, REQ-9403, REQ-9404, REQ-9406, REQ-9407, REQ-9408, REQ-9409, REQ-9410, REQ-9411, REQ-9412, REQ-9413
- AC: AC-9402.3, AC-9403.1, AC-9403.2, AC-9403.4, AC-9403.6, AC-9404.7, AC-9406.3, AC-9407.3, AC-9408.1, AC-9409.1, AC-9409.3, AC-9410.5, AC-9411.2, AC-9411.3, AC-9412.1, AC-9412.2, AC-9412.3, AC-9413.1, AC-9413.2, AC-9413.3, AC-9413.4
- Files: src/components/claim/memo/useLearned.ts, src/components/claim/memo/useLearned.test.ts, src/components/claim/memo/MemoPanel.tsx, src/components/claim/memo/MemoPanel.test.tsx, src/components/claim/rows/MemoDetail.tsx, src/components/claim/rows/MemoDetail.test.tsx, src/components/claim/rows/WhyTable.tsx, src/components/claim/rows/WhyTable.test.tsx, src/components/claim/ClaimScreen.tsx, src/components/claim/ClaimScreen.test.tsx, src/lib/storage/claimSettings.ts, src/lib/storage/claimSettings.test.ts
- Tests: src/components/claim/memo/useLearned.test.ts, src/components/claim/memo/MemoPanel.test.tsx, src/components/claim/rows/MemoDetail.test.tsx, src/components/claim/rows/WhyTable.test.tsx, src/components/claim/ClaimScreen.test.tsx, src/lib/storage/claimSettings.test.ts
- TDD: required — **시안 ?s=band·holes·why 승인 뒤**, 글자는 requirements.md '화면 글' 그대로. design.md 7-1절: `useLearned`가 새 `learnAuto`(`now`면 `saveLearned`, 아니면 `saveLearnEdit`)·[이번만](`undoLearnEdit`/`revertLearned`)·`learnUsed` → `noteLearnDone`(모두 오늘·0이면 부르지 않음)·학습 쪽 저장 뒤 `learnRules`(다시 점검 없음). `MemoPanel` 띠 글·약 앞으로도(`saveDrugChoice` 뒤 다시 점검, 실패 `E-SETTINGS-FAILED` [다시 저장])·처음 학습 고침 `via:'first'`·빈칸 단추 `via:'hole'`·왜 이렇게 `prevFill`. `rows/`는 네트워크·저장소 없이 그린다(꼬리표·[직접 쓰기]·약 단추는 위로 알림만). `ClaimScreen`은 `learningChanged`면 띠 없이 `learnRules`(design.md 5-4). 다 옮긴 뒤 `claimSettings.ts`의 `tickLearned`를 지운다(시험 함께). 예외: `useLearned.test.ts`·`MemoPanel.test.tsx`의 '저장하면 바로 학습 띠'·'edited → 3' 기대(claim-learn AC-9301.1·AC-9302.7)만 이 명세 AC로 바꾸고 이름을 tdd 기록에 적는다.
- 차례: Phase 3 (TASK-5·6과 동시)

## 11-29 오후 더함: 저절로 학습 켜기·끄기와 더 안전한 학습 D (REQ-9415·9416, design.md 11절)

> TASK-1~7은 cfbd2b42까지 끝났다. 아래 TASK-8~13은 재승인 뒤에 한다. 바탕은 cfbd2b42다.
> **할 순서**(ssk-work-style: TASK마다 일꾼 하나, 같은 Phase는 한꺼번에, 검토는 끝에 한 번). 같은 Phase의 TASK는 고치는 파일이 겹치지 않는다(따로 worktree).
> - Phase 1 (일꾼 하나): TASK-8 — 칸과 메시지 모양(뒤 TASK가 모두 쓴다). 새 칸은 모두 있어도 되고 없어도 되는 칸이라 지금 코드가 그대로 돈다.
> - Phase 2 (일꾼 둘, TASK-8을 합친 뒤): TASK-9 ∥ TASK-11 — 학습 순수 함수 / 저장·설정 바뀜.
> - Phase 3 (일꾼 셋, Phase 2를 합친 뒤): TASK-10 ∥ TASK-12 ∥ TASK-13 — Worker / 청구 화면 / 설정 화면. **TASK-12·13은 시안 `?s=learnoff`·`reverted`·`learntab2` 승인 뒤**에 시작한다(TASK-10은 기다리지 않는다). 화면 TASK는 Worker 메시지를 TASK-8 타입대로 가짜 Worker로 시험한다.
> - 끝: ssk-finish-check(전체 시험·lint·tsc·build, 하네스 화면 사진 1440). `helper/`·`extension/`·`supabase/migrations/`·`src/lib/bridge/`는 어느 TASK도 고치지 않는다(AC-9414.3).
> - 배포 전(저장소 밖, 숫자만): design.md 11-7 흉내 확인. 판 D 기대 8-01 시작 8~10월 1,601건, 5-01 시작 6달 2,348건. 배포 뒤 우리 의원은 설정에서 '고친 메모를 저절로 학습하기'를 끈다(정한 기본값 17).
> - 지금 시험 기대를 바꿔도 되는 것: 아래 TASK마다 적은 것뿐이다. 바꾸면 그 시험 이름을 tdd 기록에 적는다.

## TASK-8: 칸과 메시지 모양 — 저절로 학습 칸·되돌림 까닭·새 메시지 칸
- REQ: REQ-9415, REQ-9416
- AC: AC-9415.1, AC-9415.2, AC-9416.6
- Files: src/lib/precheck/memo/types.ts, src/lib/precheck/memo/phrases.ts, src/lib/precheck/memo/phrases.test.ts, src/types/precheck.ts
- Tests: src/lib/precheck/memo/phrases.test.ts
- TDD: required — design.md 11-1·11-4절. `MemoRules.autoLearn?: boolean`, `LearnRule.off`에 'reverted'(둘 다 `types.ts`). `validatePhrases`: `RULE_FLAGS`에 'autoLearn'(참거짓만), 학습 `off`는 'edited'·'reverted'만. 이름표 `RULE_FLAG_LABELS.autoLearn` = '저절로 학습'(칸 없음 = 켬): `diffPhrases`가 `저절로 학습` 켬/끔 줄을 낸다(AC-9415.2는 이 이름표만). `src/types/precheck.ts`는 칸을 **더하기만** 한다(모두 있어도 되고 없어도 됨): `learnRules.autoLearn`, `LearnAutoMessage.reverted`·`autoOff`, `learnUsed.dropWaits`. 옛 모양(칸 없음)은 그대로 통과(AC-9414.4).
- 차례: Phase 1

## TASK-9: 학습 순수 함수 — 되돌림 찾기·반대 증거 맞추기
- REQ: REQ-9416
- AC: AC-9416.1, AC-9416.2, AC-9416.3
- Files: src/lib/precheck/memo/learn.ts, src/lib/precheck/memo/learn.test.ts
- Tests: src/lib/precheck/memo/learn.test.ts
- TDD: required — design.md 11-2절. `fromHits`·`counterWaits`·`revertedLearned`(순수, 받은 값을 고치지 않는다). 되돌림 세 가지(바꿈: 엔진 줄 있음·학습 줄 없음 · 뺌: 뺀 엔진 줄 있음 · 더함: 더한 줄 없음)와 아닌 것(학습 줄을 다르게 고침·지움, 값만 고침), 반대 증거(줄 틀·조건 맞음 + 끝낸 글에 그 엔진 줄 그대로 → 번호, 앞뒤 빈칸 무시)와 아닌 것(줄이 다름·조건 안 맞음·`when.line` 줄 정보 안 맞음·줄 더함 후보·한 줄 모드)을 시험한다. `autoLearn`·`applyLearned`·`learnLines`의 지금 결과는 바꾸지 않는다(지금 시험 기대 그대로).
- 차례: Phase 2 (TASK-11과 동시)

## TASK-10: Worker — 켜기·끄기 따르기·되돌림 싣기·끝낼 때 반대 증거
- REQ: REQ-9415, REQ-9416
- AC: AC-9415.1, AC-9415.3, AC-9415.4, AC-9415.5, AC-9415.6, AC-9415.7, AC-9416.1, AC-9416.2, AC-9416.3
- Files: src/workers/precheck/jobs.ts, src/workers/precheck/jobs.test.ts, src/workers/precheck/learnJobs.ts, src/workers/precheck/learnJobs.test.ts
- Tests: src/workers/precheck/jobs.test.ts, src/workers/precheck/learnJobs.test.ts
- TDD: required — design.md 11-3절. `LearnSetup.autoLearn`, `learnRules`의 `autoLearn`(칸 없음 = 지움), `editMemo`: 끔이고 `via`가 없으면 `seen`·`lines`·`sameVisit` 비움·`valueOnly`·`personal` 0·`waitFrom`에 안 적음·`autoOff`, `via: 'first'`는 그대로 바로 학습, `via: 'hole'`은 되돌림도 안 봄, `reverted`는 켬·끔 모두. 끝냄(복사 완료·입력 완료)마다 켬이면 `counterWaits`를 모아 `learnUsed`의 `dropWaits`로 한 번. 새 칸은 있을 때만 싣는다(design.md 11-4). 예외: 지금 `learnJobs.test.ts`·`jobs.test.ts`에서 학습 줄을 엔진 줄로 되돌리는 장면의 `learnAuto` 기대에 `reverted` 칸이 더해지는 것만 바꾼다.
- 차례: Phase 3 (TASK-12·13과 동시, 시안을 기다리지 않음)

## TASK-11: 저장·설정 바뀜 — 되돌림 끄기·후보 지우기·저절로 학습 칸 가르기
- REQ: REQ-9415, REQ-9416
- AC: AC-9415.3, AC-9416.1, AC-9416.2, AC-9416.3, AC-9416.4, AC-9416.7
- Files: src/lib/storage/claimSettings.ts, src/lib/storage/claimSettings.test.ts, src/lib/precheck/settingsChanged.ts, src/lib/precheck/settingsChanged.test.ts, src/guardrails.test.ts
- Tests: src/lib/storage/claimSettings.test.ts, src/lib/precheck/settingsChanged.test.ts, src/guardrails.test.ts
- TDD: required — design.md 11-5절. `saveLearnEdit`이 `reverted`를 받아 한 번 쓰기 안에서 되돌림 끄기(`off: 'reverted'`·`miss` 지움, 켜진 학습만) → 잇달아 고침 → 후보·승격 차례, 결과 `reverted`(다시 학습이 된 번호는 뺌, 비면 칸 없음), `undoLearnEdit`이 되돌림 끄기도 돌림. `dropLearnWaits`(번호가 비면 읽지 않음, 지울 것이 없으면 쓰지 않음, 학습·다른 후보 그대로). `phrasesView`가 `memoRules.autoLearn`을 빼고(빈 `memoRules`는 째로 뺌) `learningView`가 `autoLearn !== false`를 본다. `guardrails.test.ts`는 되돌림·후보 지우기 요청에 환자 값이 없는지 보는 시험만 더한다. 지금 시험 기대는 바꾸지 않는다(새 칸은 비면 없음).
- 차례: Phase 2 (TASK-9와 동시)

## TASK-12: 청구 화면 — 회색 띠와 [학습하기]·되돌림 '꺼짐' 띠·후보 지우기 잇기·저절로 학습 넘기기 (시안 승인 뒤)
- REQ: REQ-9415, REQ-9416
- AC: AC-9415.3, AC-9415.4, AC-9415.5, AC-9415.6, AC-9415.7, AC-9416.1, AC-9416.4, AC-9416.5
- Files: src/components/claim/memo/useLearned.ts, src/components/claim/memo/useLearned.test.ts, src/components/claim/memo/MemoPanel.tsx, src/components/claim/memo/MemoPanel.test.tsx, src/components/claim/ClaimScreen.tsx, src/components/claim/ClaimScreen.test.tsx
- Tests: src/components/claim/memo/useLearned.test.ts, src/components/claim/memo/MemoPanel.test.tsx, src/components/claim/ClaimScreen.test.tsx
- TDD: required — **시안 ?s=learnoff·reverted 승인 뒤**, 글자는 requirements.md '화면 글' 그대로. design.md 11-6절: `useLearned`가 `learnAuto`의 `reverted`를 `saveLearnEdit`에 싣고, `autoOff`면 phase `'autoOff'`(회색 띠 + [학습하기] = [조건 바꾸기]와 같은 학습 창), 결과 `reverted` 이름으로 노란 '꺼짐(되돌림)' 글(잇달아 고침 '꺼짐' 다음), `learnUsed.dropWaits` → `dropLearnWaits`(비면 부르지 않음) 뒤 `onLearning`. `ClaimScreen`은 `withLearning`·`learnRules`에 `memoRules.autoLearn`(그 칸이 있을 때만). 지금 시험 기대는 바꾸지 않는다(새 칸이 없는 메시지는 지금처럼).
- 차례: Phase 3 (TASK-10·13과 동시)

## TASK-13: 설정 화면 — 학습 탭 '고친 메모를 저절로 학습하기' 칸·되돌림 까닭 (시안 승인 뒤)
- REQ: REQ-9415, REQ-9416
- AC: AC-9415.2, AC-9416.5
- Files: src/components/settings/phrases/LearnTab.tsx, src/components/settings/phrases/LearnTab.test.tsx, src/components/settings/phrases/saveDiffRows.ts, src/components/settings/phrases/saveDiffRows.test.ts, src/components/settings/HospitalPhrases.tsx, src/components/settings/HospitalPhrases.test.tsx
- Tests: src/components/settings/phrases/LearnTab.test.tsx, src/components/settings/phrases/saveDiffRows.test.ts, src/components/settings/HospitalPhrases.test.tsx
- TDD: required — **시안 ?s=learntab2 승인 뒤**, 글자는 requirements.md '화면 글' 그대로. design.md 11-6절: 학습 탭 맨 위 `CheckField`(칸 없음·`true` = 체크, 바꾸면 `memoRules.autoLearn` `true`/`false`, 도움말 글), 꺼진 까닭 'reverted' → `원래 글로 되돌려 꺼졌어요`, SaveDiff `저절로 학습` 켬/끔 줄, `HospitalPhrases` `tabOf`가 `memoRules.autoLearn` 오류를 학습 탭으로. 저장은 지금 [저장] → 바뀐 부분 흐름 그대로(`merge.ts`는 칸마다 얹으므로 바꾸지 않는다).
- 차례: Phase 3 (TASK-10·12와 동시)

## 11-29 저녁 더함: 우리 메모 바로 고치기·복사하면 다음 사람 (REQ-9417·9418, design.md 12절)

> 원장 요청 둘: "[메모 고치기]를 눌러야 메모를 수정할 수 있는데 그냥 바로 수정되게 해 줘." · "C가 복사잖아. C 누르면 자동으로 다음 사람으로 넘어가게 해."
> **할 순서**: Phase 4 (일꾼 하나, Phase 3을 합친 뒤): TASK-14. TASK-12가 `MemoPanel.tsx`·`MemoPanel.test.tsx`를 고치므로 그 뒤에 한다. **시안 `?s=directedit`·`directedit-open`·`copiednext` 승인 뒤**에 시작한다.
> - 끝: ssk-finish-check(전체 시험·lint·tsc·build, 하네스 화면 사진 1440). Worker·저장·`helper/`·`extension/`·`supabase/migrations/`·`src/lib/bridge/`·`useSplitKeys.ts`는 고치지 않는다.
> - 지금 시험 기대를 바꿔도 되는 것: 아래 TASK-14에 이름을 적은 것뿐이다(AC-9417.9·AC-9418.6). 바꾸면 그 시험 이름을 tdd 기록에 적는다.

## TASK-14: 청구 화면 — 우리 메모 바로 고치기·고치는 중에 복사·복사하면 다음 사람 (시안 승인 뒤)
- REQ: REQ-9417, REQ-9418
- AC: AC-9417.1, AC-9417.2, AC-9417.3, AC-9417.4, AC-9417.5, AC-9417.6, AC-9417.7, AC-9417.8, AC-9417.9, AC-9418.1, AC-9418.2, AC-9418.3, AC-9418.4, AC-9418.5, AC-9418.6
- Files: src/components/claim/rows/MemoDetail.tsx, src/components/claim/rows/MemoDetail.test.tsx, src/components/claim/memo/MemoPanel.tsx, src/components/claim/memo/MemoPanel.test.tsx, src/components/claim/memo/memoSplit.ts, src/components/claim/memo/memoSplit.test.ts
- Tests: src/components/claim/rows/MemoDetail.test.tsx, src/components/claim/memo/MemoPanel.test.tsx, src/components/claim/memo/memoSplit.test.ts
- TDD: required — **시안 ?s=directedit·directedit-open·copiednext 승인 뒤**, 글자는 requirements.md '화면 글' 그대로. design.md 12절.
  - `MemoDetail`(12-2·12-3·12-4): [메모 고치기] 없앰, 글 조각 `data-start`, 우리 메모 칸 누름·Enter(`preventDefault`)로 `onEdit`(칸 안 단추·고른 글이면 안 염, `locked`·`!hasMemo`면 안 염), 글자 자리 ref(누른 곳 · `직접 쓰기` = 그 빈칸 앞 · 없으면 끝), `Editor`가 `setSelectionRange` 뒤 `focus`·`rows = max(3, 줄 수)`·Esc 반영 뒤 칸에 초점·닫힘 한 번만, 고칠 수 있을 때만 `tabIndex`·`cursor-text`·`hover:border-line-strong`·`ds.focusRing`, 고치는 중 초록 단추 `onMouseDown` `preventDefault` + `onCopy(고친 글)`, `STATUS.mark` 글, `CopyStatus` `'copiedNext'`와 prop `copiedName`.
  - `MemoPanel`(12-4·12-5): `copy(edited?)` 차례(반영 → `unfinished`로 거르기 → 다음 사람·`moves` 잡기 → 복사 → 옮김/머묾), 고치는 중 `copyDisabled`, 고친 글의 `unfinished`를 상세 `row`에 싣기, `copiedNote`와 지우는 곳, `moves` ref.
  - `memoSplit`(12-5): `copyStatus`의 `copiedNext` 입력·차례(확인 표시 다음, 방금 복사함·완료 앞). 지금 시험은 그 입력 없이 그대로 지난다.
  - 시험에 넣을 것: 누른 자리 → 글자 자리(가짜 `document.caretPositionFromPoint`), 함수가 없으면 글 끝, 칸 안 단추·고른 글이면 안 열림, 빈 글 칸, `hasMemo` 거짓·입력 중이면 안 열림, `직접 쓰기` 자리, Tab 초점·Enter(새 줄 없음), 초점이 칸에 있을 때 C·↑·↓, Esc(반영·사람 그대로·칸에 초점·`editMemo` 하나), ↑↓ 단추·목록 줄 누름이 먼저 반영, 고치는 중 복사(`editMemo` → `memoCopied` 차례·한 번 누름·표시 남음이면 `mark`·빈 글이면 `none`·보이던 글에 표시가 있어도 단추가 안 막힘), 복사 되면 다음 사람(초록 단추·[C 다시 복사]·C 키, 묶음 넘음, 미완료 보기에서 완료가 빠져도 차례 그대로), 마지막 사람은 머물고 `copied`, 실패는 안 옮김, 새 사람 상태 줄 글·`role="status"`·다시 옮기면 지움·고치기·빈칸 단추·[완료 풀기]면 지움, 새 사람의 확인 표시·메모 없음이 이김, 오래 걸린 복사 중 옮겼으면(돌아왔어도) 안 옮김.
  - 예외(AC-9417.9·AC-9418.6, 기대를 바꿔도 되는 시험은 이것뿐):
    - `MemoDetail.test.tsx`: 'AC-3105.2: 오른쪽 [메모 고치기]는 우리 메모가 있는 사람에게 있고 누르면 onEdit, 입력 중이면 막힌다. 메모가 없는 사람에게는 없다' · "AC-3105.2: 글을 다 지워 '메모 없음'으로 간 사람(우리 메모는 있고 글이 빔)도 [메모 고치기]가 있어 다시 쓸 수 있다. 복사는 막힌 채다" · 'AC-3105.2: [바꾸지 않기]는 입력할 사람 가운데 메모 바꿈에만 있고 누르면 onApprove(false), 입력 중이면 막힌다'([메모 고치기] 뒤 차례 기대만) · '%s·AC-4804.2: 상태 %s의 상태 줄 글·색·역할은 그대로다'의 `mark` 줄 글 · "AC-4804.1: 상태가 ready(기본)면 단추 상자에 상태 줄이 없다('누르면 우리 메모가 복사되고…' 글 없음, AC-3103.7을 대신함)"(단추 상자 마지막이 [메모 고치기]라는 기대만) · 'AC-4803.4: 단추 상자는 lg에서 복사 단추가 한 줄을 다 쓰고, 빈 칸은 숨고, 그 밖의 단추는 아래 줄에 나눠 선다'(단추 이름 목록에서 [메모 고치기]만).
    - `MemoPanel.test.tsx` — 여는 손만 [메모 고치기] 대신 우리 메모 칸 누르기로(기대값 그대로): 'AC-3103.1: 고친 글이 있으면 그 글을 복사하고 같은 글을 memoCopied로 보낸다' · 'AC-3105.4: [메모 고치기]를 누르면 고른 사람의 우리 메모 칸이 그 자리에서 고치는 칸(초점)이 되고 …'(이름의 '[메모 고치기]를 누르면'도 바꿈) · "AC-3105.2·AC-3105.4: 글을 다 지워 '메모 없음'으로 간 사람(우리 메모는 있고 글이 빔)도 [메모 고치기]로 고치는 칸이 열리고, …" · 'AC-018.2: 고치고 칸 밖을 누르면 Worker에 보내고, 저장 실패면 오류와 [다시 저장]을 보이며 고친 글을 그대로 둔다' · 'AC-014.11: 고쳤다 되돌린 글은 보내지 않고, [다시 점검]으로 자동 메모가 달라지면 새 글을 보인다' · 'AC-9315.1: 멈춤 안내의 [다시 불러오기]는 연결을 다시 맞춘 뒤(reconnect) 자료를 다시 불러온다' · "AC-9305.4: 불러온 기간이 7일보다 짧으면 '한 달 불러오기' 글과 [지난 30일 불러오기]가 있고, …".
    - `MemoPanel.test.tsx` — 기대가 바뀜: 'AC-3105.2: 지운 글을 고치는 칸에서 빈 채로 나가면 보내지 않고 복사도 막힌 채다'(끝의 [메모 고치기]가 있다 → 다시 누르면 열린다) · 'AC-3103.2: 복사가 되면 Worker에 memoCopied(내원번호·글)를 보내고 메모 보기를 다시 받는다. …'(마지막 사람으로 두거나 옮김을 봄) · 'AC-3103.2·AC-4804.1: [완료 풀기]를 누르면 Worker에 memoUndone을 보내고 메모 보기를 다시 받아 완료가 풀린다(AC-3104.2). 상태 줄은 없어진다'(옮긴 뒤 돌아가서) · 'AC-3103.7·AC-4804.1: 다른 사람으로 옮기면 앞 사람의 잠깐 글(복사했고 완료했어요)은 지우고 …'(앞 사람 복사함 글로) · 'AC-3104.6: 완료한 사람의 메모를 고쳐 칸 밖을 누르면 완료가 풀리고, …'(복사 뒤 돌아가서, 고치는 중 초록 단추가 막힌다는 기대는 AC-9417.5로) · 'AC-3104.6: 글을 그대로 두고 칸 밖을 누르면 보내지 않고 완료도 상태 줄도 풀리지 않는다'(복사 뒤 돌아가서).
    - `MemoPanel.test.tsx` — 새 규칙 때문에 기대가 바뀜(11-29 검토 뒤 더함): 'AC-3101.6: [미완료] 보기에서 고른 사람을 복사(완료)해도 다른 사람으로 옮길 때까지 목록에 남고, 옮긴 뒤에는 빠진다'(첫 사람 대신 마지막 사람을 복사해 머무는지 본다, AC-9418.1) · "AC-3105.2·AC-3105.4: 글을 다 지워 '메모 없음'으로 간 사람(우리 메모는 있고 글이 빔)도 [메모 고치기]로 고치는 칸이 열리고, 글을 쓰고 칸 밖을 누르면 editMemo가 간다. 복사는 막힌 채다"(고치는 중 초록 단추 막힘 → 안 막힘, AC-9417.5)
    - `memoSplit.test.ts`: 바꾸는 기대 없음(새 시험만 더함).
- 차례: Phase 4 (Phase 3 TASK-10·12·13을 합친 뒤, 일꾼 하나)

## 11-29 오후 더함: 빈칸 [빼기] (REQ-9419, design.md 13절)

> 원장 요청: "[회차 확인] 뜰 때 지우고 싶으면 드래그해서 하나하나 지워야 해?" — 같은 배포에 넣는다.
> **할 순서**: Phase 5 (일꾼 하나, TASK-14 뒤): TASK-15. TASK-14가 `MemoDetail.tsx`·`MemoPanel.tsx`와 그 시험을 고쳤으므로 그 위(56aa770e)에서 한다. **시안 `?s=holeremove` 승인 뒤**에 시작한다.
> - 끝: ssk-finish-check(전체 시험·lint·tsc·build, 하네스 화면 사진 1440). Worker·메시지·저장·`holeChoices.ts`·`memoSplit.ts`·`helper/`·`extension/`·`supabase/migrations/`·`src/lib/bridge/`는 고치지 않는다.
> - 지금 시험 기대를 바꿔도 되는 것: 아래 TASK-15에 이름을 적은 것뿐이다(AC-9419.7). 바꾸면 그 시험 이름을 tdd 기록에 적는다.

## TASK-15: 청구 화면 — 빈칸 [빼기] 단추 (시안 승인 뒤)
- REQ: REQ-9419
- AC: AC-9419.1, AC-9419.2, AC-9419.3, AC-9419.4, AC-9419.5, AC-9419.6, AC-9419.7
- Files: src/components/claim/rows/MemoDetail.tsx, src/components/claim/rows/MemoDetail.test.tsx, src/components/claim/memo/MemoPanel.tsx, src/components/claim/memo/MemoPanel.test.tsx
- Tests: src/components/claim/rows/MemoDetail.test.tsx, src/components/claim/memo/MemoPanel.test.tsx
- TDD: required — **시안 ?s=holeremove 승인 뒤**, 글자는 requirements.md '화면 글' 그대로(새 글은 `빼기`뿐). design.md 13절.
  - `MemoDetail`(13-2·13-3·13-4): `holeSpan`(빈칸 글 + [회차 확인] 뒤 남은 `회차`, 후보 단추도 씀)·`withoutHole`(옆 빈칸 하나·기호뿐인 줄), `MemoText`가 빈칸 단추가 있는 묶음(`entry`·`drug` 없음·후보 또는 `직접 쓰기`) 맨 끝에 [빼기], 새 prop `mark`(없으면 `◈`).
  - `MemoPanel`(13-4): `lineMarkOf(phrases)`(`whyLinesOf`와 같은 바탕의 `TPL.mark`, 칸이 없으면 `◈`)를 `MemoDetail`에 `mark`로 넘긴다. `onFill`은 고치지 않는다.
  - `holeChoices.ts`·`memoSplit.ts`는 고치지 않는다: 단추 글(`{n}회차`)·빈칸 재료·상태 줄 차례가 그대로라 필요 없다.
  - 시험에 넣을 것: 묶음마다 [빼기] 자리([회차 확인]·[레벨 확인]·[부위 확인]은 `직접 쓰기` 뒤, [좌우 확인]은 마지막 후보 뒤, 읽은 레벨이 없는 [레벨 확인]은 `직접 쓰기`·`빼기`), [약 확인: 이름]은 [넣기]·[빼기] 그대로(둘째 [빼기] 없음), 단추가 없던 빈칸(후보가 글과 안 맞음·사람이 고친 글의 약 빈칸·후보도 `직접 쓰기`도 없음)에는 없음, AC-9419.3 예 모두(`onFill` 글), [회차 확인]회차에서 후보 [3회차]가 `3회차`(엔진 글의 후보 단추 글은 지금 그대로), 다른 빈칸·다른 줄 그대로, 병원 기호 `●`(prop)·prop 없음(`◈`), 입력 중이면 없음, [빼기] 클릭·Enter가 고치는 칸을 열지 않음, `MemoPanel`에서 [빼기] → `editMemo` 한 번(고친 글·`via: 'hole'`), 다른 확인 표시가 없으면 초록 단추가 바로 눌러지고 `mark`가 사라짐(남으면 `mark` 그대로), 완료한 사람은 `reopened`, 앞 사람 복사함 글 지움, 병원 문구 `TPL.mark`가 `●`이면 그 기호뿐인 줄을 지운 글이 감.
  - 예외(AC-9419.7, 기대를 바꿔도 되는 시험은 이것뿐 — 모두 빈칸 묶음 단추 목록 끝에 `빼기`가 붙는 것만):
    - `MemoDetail.test.tsx`: 'AC-9307.2: 빈칸 자리에 [좌우 확인]은 [Rt][Lt][both], [부위 확인]은 부위 단추와 [직접 쓰기]가 있다. 글은 그대로 보인다' · 'AC-9411.2: [부위 확인] 단추에 꼬리표(주상병 · 지난 메모(MM-DD), 둘이면 가운뎃점으로 둘 다)가 단추 안 작은 글로 있고 화면 읽기 이름은 {부위} ({꼬리표})다. 꼬리표 없는 단추는 그대로다' · 'AC-9411.3: 후보가 주상병 부위 하나뿐이면 그 단추(꼬리표 주상병)와 [직접 쓰기]가 있다' · 'AC-9412.1: [회차 확인]은 맨 앞 다음 회차 단추(꼬리표 지난 메모(MM-DD) 다음)·1~5회차·끝에 [직접 쓰기]다' · 'AC-9412.2: [레벨 확인]은 읽은 레벨 단추(빈칸 자리에 들어갈 글 그대로)와 [직접 쓰기]이고, 읽은 레벨이 없으면 [직접 쓰기]뿐이다'(두 기대 모두) · 'AC-9412.2: [좌우 확인]에는 [직접 쓰기]가 없다(지금 그대로)' · 'AC-9413.1·AC-9307.2: [약 확인: 이름] 빈칸이 후보 목록에 없으면(그 빈칸 재료가 없는 답) 그 자리는 표시만 있고 다른 빈칸의 단추는 그대로다. 다른 빈칸이 맞지 않으면 단추가 없다'(첫 기대 `['Rt', 'Lt']`만).
    - `MemoPanel.test.tsx`: 바꾸는 기대 없음(빈칸 단추는 묶음 안에서 이름으로 찾는다. 새 시험만 더함).
- 차례: Phase 5 (TASK-14 뒤, 일꾼 하나)

## 11-29 저녁 더함: 부위로 알아볼 차트 말 (REQ-9420, design.md 14절)

> 원장 요청: 운영 메모 `◈both shoulder 건초내주사 시행(triam)`(차트 'Rt SSNB ANB 건초내주사'·'Rt FNB SNB 건초내주사')을 어깨 하나 + 무릎 하나로. "모든 곳은 원래 하던 대로 하고, 특정 코드만 내가 설정할 수 있게 해." 같은 배포에 넣는다.
> **할 순서**: Phase 6 (TASK-15 뒤, 운영 5657b050 위). TASK-16 → TASK-17, TASK마다 일꾼 하나.
> - TASK-16(엔진·검사·타입)은 명세 승인 뒤 바로 시작한다(화면이 없어 시안을 기다리지 않는다).
> - TASK-17(설정 화면)은 **시안 `?s=sitewords` 승인**과 **TASK-16을 합친 뒤** 둘 다 된 다음 시작한다. 고치는 파일은 TASK-16과 겹치지 않지만, TASK-16이 만드는 타입(`SiteWord`·`TPL.siteWords`·`TPL.tsEach`)·`RG_EN` 내보내기·바뀐 것 보기 이름표(`phrases.ts` `labels`)를 쓰므로 동시에 하면 TASK-17 worktree에서 tsc가 깨진다. 시안 승인을 어차피 기다리므로 잃는 시간이 적다.
> - 끝: ssk-finish-check(전체 시험·lint·tsc·build, 하네스 화면 사진 1440). Worker(`src/workers/`)·`holeChoices.ts`·`claimSettings.ts`·`settingsChanged.ts`·`phrases/merge.ts`·기본 문구(`defaults.json`·`ourClinic.json`·온보딩)·`helper/`·`extension/`·`supabase/migrations/`·`src/lib/bridge/`는 고치지 않는다(AC-9420.16).
> - 지금 시험 기대를 바꿔도 되는 것: **없다**(AC-9420.17). 두 TASK 모두 새 시험만 더한다. 기대를 바꿔야 할 시험이 나오면 멈추고 알린다(명세를 다시 연다).
> - 배포 뒤(원장 판단, 코드 일 아님): 표기 규칙에서 `KK062 · FNB → 무릎`(필요하면 `SNB`도)을 넣고 '건초내주사 부위마다 한 줄로 쓰기'를 켠다.

## TASK-16: 엔진·검사 — 부위로 알아볼 차트 말·건초내주사 부위마다 한 줄
- REQ: REQ-9420
- AC: AC-9420.1, AC-9420.2, AC-9420.3, AC-9420.4, AC-9420.5, AC-9420.6, AC-9420.7, AC-9420.8, AC-9420.9, AC-9420.10, AC-9420.11, AC-9420.15, AC-9420.16, AC-9420.17
- Files: src/lib/precheck/memo/engine.ts, src/lib/precheck/memo/chart.ts, src/lib/precheck/memo/phrases.ts, src/lib/precheck/memo/types.ts, src/lib/precheck/memo/index.ts, src/lib/precheck/memo/siteWords.test.ts, src/lib/precheck/memo/phrases.test.ts
- Tests: src/lib/precheck/memo/siteWords.test.ts, src/lib/precheck/memo/phrases.test.ts, src/lib/precheck/memo/golden.test.ts, src/lib/precheck/memo/tsSites.test.ts, src/lib/precheck/memo/sideMarker.test.ts, src/lib/precheck/memo/lineFacts.test.ts, src/lib/precheck/memo/siteRules.test.ts, src/lib/precheck/memo/fullText.test.ts, src/lib/precheck/memo/ourClinic.test.ts
- TDD: required — design.md 14-2~14-5. 예 문구·원장 차트는 requirements.md REQ-9420 머리 글 그대로(지어낸 진료).
  - `types.ts`(14-2): `SiteWord`, `PhraseTemplates.siteWords`·`tsEach`.
  - `phrases.ts`(14-3): `OWN_TPL` 항목을 `check`로 넓혀 `tsEach`(참거짓)·`siteWords`(`validateSiteWords`), 오류 글은 requirements.md '화면 글' 그대로, `labels`에 두 이름표.
  - `chart.ts`: `wordRe` 내보내기(셈 그대로). `index.ts`: `RG_EN` 내보내기.
  - `engine.ts`(14-4): `SITE_WORDS` 한 번, `pickSites` 안 `rows`(비면 지금 셈 그대로)·`regionsAt`(더하기만)·조각 `hits`·부위 글(맞은 첫 줄의 글 → 영어 이름)·`SitePick.parts`, `rxLines` KK062 `tsEach` 나누기(`flatMap`, 줄마다 `manySites` 참·`placeSlot`·`siteLine`·`procLine`). 다른 부르는 곳은 고치지 않는다.
  - 시험에 넣을 것(`siteWords.test.ts`): AC-9420.1~.10의 예 모두 — 원장 차트 줄 없음(지금 글) · 줄 + tsEach 두 줄 · SNB 줄을 더해도 같음 · tsEach 끔 쉼표 한 줄 · tsEach만(나누지 않음) · 'Rt wrist TS'·'Lt knee TS' 두 줄 · [부위 확인] 줄은 안 나눔 · 'Rt FNB SNB' 한 줄 `knee`(두 줄 넣어도, 'Rt knee FNB SNB'여도, `knee SNB`·`knee knee` 없음) · 글 `무릎`·`knee SNB` · 맞은 첫 줄(위 줄 글 없음이면 `knee`, 'Rt SNB'면 아래 줄 글) · KK062 줄이 IA를 안 바꿈 · KK090 줄이 KK062를 안 바꿈 · 코드 둘인 줄 · 소문자 코드 · IA 줄·`{부위}` 코드 줄(지어낸 코드표 줄) · 'rt fnb'·'FNBX'·사전 말 · 진단 이름은 안 봄 · 받지 않는 부위(허리) · [부위 확인] 후보 `Rt shoulder`·`Rt knee`와 줄 없을 때 `Rt shoulder` · 후보 글 `Rt 무릎` · `lineFacts` 줄마다 · 코드 없는 부위(`prepareVisit`의 `items[].rg`·`memos[].rg`) 그대로. AC-9420.15: `settingsChanged`가 `TPL.siteWords`만·`TPL.tsEach`만 바뀐 묶음에 참이고 `learningChanged`는 거짓(`@/lib/precheck/settingsChanged`, 소스는 고치지 않음).
  - 시험에 넣을 것(`phrases.test.ts`): AC-9420.11의 예 모두, 맞는 줄은 돌려주는 값에 그대로, 두 칸이 없으면 칸을 더하지 않음, 다른 원본 칸 오류와 함께 돌려줌, `diffPhrases` 줄 이름 `부위로 알아볼 차트 말`·`건초내주사 부위마다 한 줄`.
  - 지금 시험(Tests 뒤 일곱: golden·tsSites·sideMarker·lineFacts·siteRules·fullText·ourClinic)은 돌려서 확인만 하고 기대를 바꾸지 않는다. 기대를 바꿔도 되는 시험: 없음(AC-9420.17). 끝에 `src/guardrails.test.ts`·lint·tsc(AC-9420.16).
- 차례: Phase 6 (명세 승인 뒤 바로, 일꾼 하나)

## TASK-17: 설정 화면 — 부위로 알아볼 차트 말 표·건초내주사 부위마다 한 줄 칸 (시안 승인 뒤)
- REQ: REQ-9420
- AC: AC-9420.12, AC-9420.13, AC-9420.14, AC-9420.17
- Files: src/components/settings/phrases/RulesTab.tsx, src/components/settings/phrases/RulesTab.test.tsx, src/components/settings/phrases/saveDiffRows.ts, src/components/settings/phrases/saveDiffRows.test.ts, src/components/settings/HospitalPhrases.tsx, src/components/settings/HospitalPhrases.test.tsx
- Tests: src/components/settings/phrases/RulesTab.test.tsx, src/components/settings/phrases/saveDiffRows.test.ts, src/components/settings/HospitalPhrases.test.tsx
- TDD: required — **시안 ?s=sitewords 승인 뒤, TASK-16을 합친 뒤**, 글자는 requirements.md '화면 글' 그대로. design.md 14-6.
  - `RulesTab.tsx`: 켜고 끄기의 'IA·건초내주사 줄에 좌우 넣기' 다음(레벨 글자 칸은 맨 끝 그대로)에 `tsEach` `CheckField`, '부위 영어 표기' 다음에 `SiteWords` 묶음(줄 없으면 `+ 줄 더하기`만, 표·칸 넷·`지우기`, 처방코드 칸 나누기·대문자·친 글 그대로, 부위 고르기 `{ko} ({RG_EN})`, 자리 글, 글 비우면 `text` 칸 없음, 마지막 줄 지우면 칸 없음, 칸 아래·표 아래 오류).
  - `saveDiffRows.ts`: `TPL.siteWords` 한 줄(값 모양 '화면 글')·`TPL.tsEach` 끔/켬, 보이는 값이 같으면 줄 없음.
  - `HospitalPhrases.tsx`: `RULE_KEYS`에 `siteWords`·`tsEach`.
  - 시험에 넣을 것: 새 칸 자리('IA·건초내주사 줄에 좌우 넣기' 다음, 레벨 글자 칸이 여전히 마지막)·작은 글·켜고 끄면 `tsEach` 참/거짓, 줄 없을 때 표 없이 `+ 줄 더하기`, 누르면 빈 줄, 칸 넷 고치기(`kk062, KK090` → `['KK062', 'KK090']`, 친 글 그대로), 부위 고르기 글 열두 개·차례·`부위 고르기`, 자리 글(`비우면 knee`·고르기 전 글), 글 비우면 `text` 칸 없음, `지우기`·마지막 줄이면 `TPL.siteWords` 칸 없음, 화면 읽기 이름 `{n}번째 줄 …`, 처방코드 빈 줄로 [저장] → 저장 안 함·표기 규칙 탭·칸 아래 `처방코드를 적어 주세요.`·`aria-invalid`, 표 전체 오류는 표 아래, 바뀐 부분 두 줄(`(없음)` → `KK062 · FNB → 무릎 / KK062 · SNB → 무릎 (무릎)`, `끔` → `켬`)·같으면 없음, [이대로 저장] 뒤 저장된 `TPL.siteWords`·`TPL.tsEach`.
  - 지금 시험 기대를 바꾸지 않는다: 'AC-9402.5' 켜고 끄기 마지막 칸 시험·'부위 영어 표기' 칸 열두 개 시험·코드별 좌우 표 시험은 그대로 지나야 한다(새 칸을 맨 끝에 두지 않고, 줄이 없으면 표를 그리지 않는 까닭). 기대를 바꿔도 되는 시험: 없음(AC-9420.17).
- 차례: Phase 6 (TASK-16을 합치고 시안 ?s=sitewords 승인 뒤, 일꾼 하나)
