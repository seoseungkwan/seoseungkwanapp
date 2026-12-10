# 작업 분할: 청구메모 설정 저절로 만들기 (memo-auto)

> 형식: `## TASK-n: 제목` 아래에 `- Phase:`, `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`, `- 차례:`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 같은 단계 TASK끼리는 Files가 겹치지 않는다(일꾼마다 따로 폴더 · 갈래).
>
> 차례(같은 단계는 나란히): 1단계 TASK-1 ∥ TASK-2 → 2단계 TASK-3 ∥ TASK-4 ∥ TASK-7 → 3단계 TASK-5 ∥ TASK-6 ∥ TASK-10 → 4단계 TASK-8 ∥ TASK-11 → 5단계 TASK-9(실제 자료 숫자 확인 · 마무리) · TASK-12(화면 사진 고침) · TASK-13(검토 고침) · TASK-14(메모에 안 쓰는 코드 제외 · 다시 만들기).
> 끝: ssk-finish-check — DB · 환자 자료 구역(Worker)을 건드리므로 **전체 시험**(나란히 + 차례로) · tsc · lint · build, 독립 검토 한 번. 화면 사진(ssk-screen-check, 합성 자료, PC 1440 · 1024만).
> 배포 순서: 사용자가 SQL(`20261210100000_memo_auto.sql`)을 넣음 → 표 · 함수 · 우리 의원 끈 줄 확인 → 사용자가 "배포해". 도우미 · 확장 새 판 없음.

## TASK-1: 바탕 — 모양 · 칸 경로 · 칸 주인 · state 고치기 · 재기 · 화면 글 (순수)
- Phase: 1
- REQ: REQ-10701, REQ-10702, REQ-10703
- AC: AC-10701.1, AC-10701.2, AC-10701.3, AC-10701.4, AC-10701.5, AC-10702.1, AC-10702.2, AC-10702.3, AC-10702.4, AC-10702.5, AC-10702.6, AC-10703.1, AC-10703.2, AC-10703.3, AC-10703.4, AC-10703.5, AC-10703.6, AC-10703.7
- Files: src/types/memoAuto.ts, src/types/precheck.ts, src/types/errors.ts, src/lib/errors.ts, src/lib/errors.test.ts, src/lib/precheck/memo/autoFields.ts, src/lib/precheck/memo/autoFields.test.ts, src/lib/precheck/memo/autoState.ts, src/lib/precheck/memo/autoState.test.ts, src/lib/precheck/memo/autoMeasure.ts, src/lib/precheck/memo/autoMeasure.test.ts, src/lib/precheck/memo/autoText.ts, src/lib/precheck/memo/autoText.test.ts
- Tests: src/lib/precheck/memo/autoFields.test.ts, src/lib/precheck/memo/autoState.test.ts, src/lib/precheck/memo/autoMeasure.test.ts, src/lib/precheck/memo/autoText.test.ts, src/lib/errors.test.ts
- TDD: required — design.md 1 · 2 · 3 · 11-6절. 오류 번호 `E-MEMO-AUTO-FAILED`(`src/types/errors.ts` · `src/lib/errors.ts`, 글은 design.md 11-6)도 여기서 넣어 2단계 TASK-4 · TASK-7이 따로 컴파일된다. 모양(`src/types/memoAuto.ts`)과 Worker 메시지 타입(`src/types/precheck.ts`에 화면 → Worker 셋 · Worker → 화면 둘을 묶음에 더하고 `LearnAutoMessage`에 `ask?` · `valueKinds?`)을 먼저 만들어 다른 TASK가 이 모양으로 일한다(메시지 받기 · 보내기 코드는 TASK-5 · 8). `gate`는 가짜 `AutoEngine`(진료 번호 → 글 표)로 시험하고 11-29 회귀(AC-10702.4)와 바뀜 없음 · 증거 4번 후보 뺌(AC-10702.6)을 꼭 넣는다. `autoState`는 넣다 막히면 멈춤(AC-10703.1) · 큰 값 big · fixed(AC-10703.4 · .7) · 바이트 자르기(AC-10703.6)를 본다. `autoText.ts`는 화면 둘(TASK-6 · 7)이 함께 쓰는 글 만들기 순수 함수만: `floorPct(n, d)` · `num(n)`(세 자리 쉼표) · `askQuestion(ask)` · `askButtons(ask)`(조사 '로/으로'는 `src/lib/calendar/josa.ts`) · `askAnswered(ask)` · `whyText(change)` · `viaText(via)` · `valueOnlyText(kinds)` · `firstLine(eval)` · `lastLine(eval)` · `fixedText` · `resetRow` — 글자는 requirements AC-10703.7 · AC-10711.4~.8 · AC-10712.4 · AC-10713.3 · .5 · AC-10714.1 · .2와 design.md 13절 그대로 단언한다.
- 차례: 1

## TASK-2: DB · 보기 거르기 · 문서 — claim_memo_auto 표 · 함수 둘 · ADR-071
- Phase: 1
- REQ: REQ-10709, REQ-10710
- AC: AC-10709.1, AC-10709.2, AC-10709.3, AC-10709.4, AC-10709.5, AC-10709.6, AC-10710.1
- Files: supabase/migrations/20261210100000_memo_auto.sql, supabase/memoAuto.rls.test.ts, src/lib/supabase/viewKey.ts, src/lib/supabase/viewKey.test.ts, docs/ADR.md, CLAUDE.md, docs/ARCHITECTURE.md, plan.md, src/memoAutoDocs.test.ts, src/googleLinkDocs.test.ts, src/revisitDocs.test.ts, src/sunapShareDocs.test.ts, src/memoBookDocs.test.ts
- Tests: supabase/memoAuto.rls.test.ts, src/lib/supabase/viewKey.test.ts, src/memoAutoDocs.test.ts, src/googleLinkDocs.test.ts, src/revisitDocs.test.ts, src/sunapShareDocs.test.ts, src/memoBookDocs.test.ts
- TDD: required — design.md 9 · 10 · 12절. RLS 시험은 `supabase/memoBook.rls.test.ts`처럼 PGlite로 지금 모든 migration → 이 파일 → 이 파일 다시(있던 줄 · 원장님이 켠 값 그대로). 원장 · 데스크 · 다른 병원 · 관리자(보는 중 · 아님) · 주 관리자 병원 끈 줄 · `admin_save_memo_auto` 42501(관리자 아님 · 보는 중 아님)/22023(모르는 열쇠 · 틀린 종류 · p_auto null) · phrases만/표 칸만 바뀜 · `admin_memo_auto_list` 숫자(이번 달 auto — reset 줄 빼고 · 되돌림 · 답 안 한 물음, 승인 병원만) · 관리자 아닌 원장의 목록 부르기 42501 · 줄 없음 · 새 함수 둘 anon 역할 실행 권한 없음(AC-10709.5). SQL은 Write 도구로 쓴다. 문서 시험은 네 문서에 정해 둔 글(ADR.md 'ADR-071' 머리 · ADR-021 · ADR-046 '바뀜(ADR-071)', CLAUDE.md '예외 (ADR-071)' · `claim_memo_auto` · `admin_save_memo_auto` · 'specs/memo-auto', ARCHITECTURE.md `claim_memo_auto` 줄, plan.md 'ADR-071')만 보고, CLAUDE.md '- 예외 (' 줄 목록을 견주는 지금 시험 넷은 목록 끝에 `'- 예외 (ADR-071)'` 한 칸만 더한다.
- 차례: 1

## TASK-3: 처음 만들기 · 다듬기 · 청구 기준 경고 (순수)
- Phase: 2
- REQ: REQ-10704, REQ-10705, REQ-10706, REQ-10715
- AC: AC-10704.1, AC-10704.2, AC-10704.3, AC-10704.4, AC-10704.5, AC-10704.6, AC-10704.7, AC-10704.8, AC-10704.9, AC-10704.10, AC-10704.11, AC-10705.1, AC-10705.2, AC-10705.3, AC-10705.4, AC-10705.5, AC-10705.6, AC-10705.7, AC-10706.1, AC-10706.2, AC-10715.2
- Files: src/lib/precheck/memo/autoTemplate.ts, src/lib/precheck/memo/autoTemplate.test.ts, src/lib/precheck/memo/autoBuild.ts, src/lib/precheck/memo/autoBuild.test.ts, src/lib/precheck/memo/autoTune.ts, src/lib/precheck/memo/autoTune.test.ts, src/lib/precheck/memo/autoWarn.ts, src/lib/precheck/memo/autoWarn.test.ts
- Tests: src/lib/precheck/memo/autoTemplate.test.ts, src/lib/precheck/memo/autoBuild.test.ts, src/lib/precheck/memo/autoTune.test.ts, src/lib/precheck/memo/autoWarn.test.ts
- TDD: required — design.md 4 · 5 · 6절. 줄 가르기는 learn.ts `learnLines`를 그대로 부른다(learn.ts는 고치지 않음). 처방 문구 틀은 엔진 칸(`templateFieldOf` — `CODEMAP[코드].memo` · `TPL.byProc` 등)에 쓰고 학습은 조건 나눔에만. `autoTemplate.test.ts`는 진짜 엔진으로 칸 종류마다 '그 칸에 쓰면 그 코드 줄이 바뀜'을 본다. AC-10704.9(빈칸 채움 · 약 넣음 · 1차/2차 모음 · 날짜 · 'L4/5'는 날짜 아님), AC-10704.10(ex에 진료 값 없음), AC-10704.11(칸마다 허용 토큰 — phrases.ts `allowedTokens`를 부름)을 꼭 넣는다. 가짜 엔진은 TASK-1 `AutoEngine` 꼴. 지어낸 이력 · 진료(차트 · 이름 · 차트번호 · 메모는 지어낸 것)로 AC마다 시험하고, 진짜 엔진(`createMemoEngine` + 학습 덧씌우기) 한 벌로도 '기본 문구 병원 · 손본 병원 · 학습이 있는 병원' 셋을 돌려 결과 설정이 지금 `validatePhrases`를 지나고 모르는 열쇠가 없고 'hand' 칸이 그대로인지(AC-10704.8 · AC-10715.2) 본다. autoWarn 시험은 진짜 `rules.json`을 읽는다.
- 차례: 2

## TASK-4: 저장소 — claim_memo_auto 읽기 · 쓰기 · 사람 적기 · 관리자 목록 · 깨진 줄 다시 쓰기
- Phase: 2
- REQ: REQ-10708
- AC: AC-10708.1, AC-10708.2, AC-10708.3, AC-10708.4, AC-10708.5, AC-10708.6, AC-10708.7, AC-10708.8, AC-10708.9
- Files: src/lib/storage/memoAuto.ts, src/lib/storage/memoAuto.test.ts, src/lib/storage/claimSettings.ts, src/lib/storage/claimSettings.test.ts
- Tests: src/lib/storage/memoAuto.test.ts, src/lib/storage/claimSettings.test.ts
- TDD: required — design.md 8절(오류 번호는 TASK-1이 넣은 것을 쓴다). 가짜 sb로 읽기 검사 · 쓰기 거르기가 같은 범위인지(AC-10708.1 · .8 — 1,000자 틀 · 학습 줄 객체 · 바코드 '8806…' CODEMAP 값은 지나 줄이 안 깨짐, 전화 모양 보이는 글은 빠짐), `'broken'` → `resetMemoAuto` 시스템 줄(seen) 한 줄 · 보는 중 broken은 오류(AC-10708.9), CAS(0줄 → 다시 읽어 한 번 더 → 또 0줄이면 실패) · 줄 없음 insert(23505 → 한 번 더) · 보는 중 rpc 몸(`p_phrases` · `p_auto` 열쇠) · 끄기 pending 비움 · `checkMemoAuto` 거절 경우를 본다. claimSettings는 8-3 표의 저장 함수마다 성공 뒤 via가 맞는 `noteHandSave` 한 번 · 실패는 삼킴 · 셈 저장(`tickLearned` · `noteLearnDone` · `dropLearnWaits` · `addLearnKinds`)은 안 부름 · 지금 부르는 곳(before 없음)은 그대로임을 본다. state 계산은 TASK-1 `autoState.ts`를 부른다.
- 차례: 2

## TASK-7: 청구 탭 화면 부품 — 띠 · 고친 자리 단추
- Phase: 2
- REQ: REQ-10711, REQ-10712
- AC: AC-10711.4, AC-10711.5, AC-10711.6, AC-10711.7, AC-10711.8, AC-10711.9, AC-10712.1, AC-10712.2, AC-10712.3, AC-10712.4, AC-10712.5
- Files: src/components/claim/memo/AutoBand.tsx, src/components/claim/memo/AutoBand.test.tsx, src/components/claim/memo/MemoPanel.tsx, src/components/claim/memo/MemoPanel.test.tsx, src/components/claim/memo/useLearned.ts, src/components/claim/memo/useLearned.test.ts
- Tests: src/components/claim/memo/AutoBand.test.tsx, src/components/claim/memo/MemoPanel.test.tsx, src/components/claim/memo/useLearned.test.ts
- TDD: required — design.md 11-2 · 11-3절, 시안 `docs/mockups/memo-auto/index.html`(first · few · changed · ask · warn · edit 상태). `AutoBand`는 띠 상태와 콜백만 받는 그리기 부품이고(저장은 TASK-8이 잇는다) 글은 TASK-1 `autoText.ts`로 만든다. MemoPanel은 새 prop `autoBand` · `hideDefaultBand`(적음 띠가 있으면 지금 기본 문구 띠를 숨김)와 학습 띠 'ask' 상태만 더한다 — 끈 병원(ask 없는 learnAuto)의 학습 띠 시험은 지금 그대로 지나야 한다. [앞으로도 이렇게]는 `saveLearned`를 흉내 내 지금 '바로 학습' 길을 탄다. `fixed` 바뀜 줄은 [되돌리기] 대신 AC-10703.7 글.
- 차례: 2

## TASK-5: Worker — 처음 만들기 · 다듬기 메시지 · 고친 자리 ask · 울타리 시험
- Phase: 3
- REQ: REQ-10707, REQ-10715
- AC: AC-10707.1, AC-10707.2, AC-10707.3, AC-10707.4, AC-10715.1, AC-10715.3
- Files: src/workers/precheck/autoJobs.ts, src/workers/precheck/autoJobs.test.ts, src/workers/precheck/jobs.ts, src/workers/precheck/jobs.test.ts, src/workers/precheck/learnJobs.ts, src/workers/precheck/learnJobs.test.ts, src/memoAutoGuard.test.ts
- Tests: src/workers/precheck/autoJobs.test.ts, src/workers/precheck/jobs.test.ts, src/workers/precheck/learnJobs.test.ts, src/memoAutoGuard.test.ts
- TDD: required — design.md 7절. jobs.test는 지금 불러오기 · 점검 시험 꼴(가짜 도우미 답)로 load가 다름 · 표 못 읽음 · 새 loadStart · 시간 넘음(가짜 시계) → `ok: false`, 끝까지 → `ok: true`와 결과 모양을 본다. learnJobs.test는 `memoAutoOn` 받은 뒤 editMemo → `ask` · `valueKinds` · `seen` 없음, 안 받았거나 끔이면 지금 시험 그대로. `src/memoAutoGuard.test.ts`는 진짜 Worker 일(`createPrecheckJobs`) → 두 답 → TASK-4 `saveFirstBuild` · `saveTune` → 진짜 supabase-js(가짜 fetch) 몸통에 금지 글(이름 · 차트번호 · 진료 날짜 · 날짜 든 줄 '12/05 …' · 증거 진료 값으로 채운 줄)이 없는지(`src/memoBookGuard.test.ts` 틀). 금지어 셈은 `postMemoBook`과 함수 하나로 함께 쓴다(동작 그대로).
- 차례: 3

## TASK-6: 설정 [저절로 바뀐 것] · 관리자 승인 탭 칸
- Phase: 3
- REQ: REQ-10713, REQ-10714, REQ-10717
- AC: AC-10713.1, AC-10713.2, AC-10713.3, AC-10713.4, AC-10713.5, AC-10713.6, AC-10713.7, AC-10713.8, AC-10714.1, AC-10714.2, AC-10714.3, AC-10714.4, AC-10714.5, AC-10714.6, AC-10717.8
- Files: src/components/settings/phrases/AutoTab.tsx, src/components/settings/phrases/AutoTab.test.tsx, src/components/settings/HospitalPhrases.tsx, src/components/settings/HospitalPhrases.test.tsx, src/lib/precheck/memo/why.ts, src/lib/precheck/memo/why.test.ts, src/components/settings/phrases/fieldPlace.test.ts, src/components/settings/SettingsPage.tsx, src/app/(app)/settings/page.test.tsx, src/components/admin/AdminApplications.tsx, src/components/admin/AdminApplications.test.tsx, src/components/admin/MemoAutoCells.tsx, src/components/admin/MemoAutoCells.test.tsx
- Tests: src/components/settings/phrases/AutoTab.test.tsx, src/components/settings/HospitalPhrases.test.tsx, src/lib/precheck/memo/why.test.ts, src/components/settings/phrases/fieldPlace.test.ts, src/app/(app)/settings/page.test.tsx, src/components/admin/AdminApplications.test.tsx, src/components/admin/MemoAutoCells.test.tsx
- TDD: required — design.md 11-4 · 11-5절, 시안 settings · admin 상태. TASK-4 저장소 함수(`readMemoAuto` · `revertMemoAuto` · `answerMemoAsk` · `setMemoAutoOn` · `markMemoAutoSeen` · `readMemoAutoList` · `writeHospitalSettings`의 `before`)는 흉내 낸다. 글은 TASK-1 `autoText.ts`. 깨진 줄은 자기 의원이면 `resetMemoAuto` 뒤 그 줄, 보는 중이면 오류 카드(AC-10713.7). `fixed` · `reset` 줄은 [되돌리기] 없이 그 글. 관리자 표는 정렬(높은 차례 기본 · 머리 단추로 번갈아 · '—' 맨 아래) · 30% 주황 · 목록 읽기 실패면 '—'를 본다. SettingsPage · page.test는 `PhraseTab`에 'auto'가 더해져 타입 · 시험이 깨질 때만 고친다.
- 차례: 3

## TASK-10: 묶음 한 문장 — 묶음 학습 · 한 줄 문장 틀 후보 · 기본 탭 칸
- Phase: 3
- REQ: REQ-10717
- AC: AC-10717.1, AC-10717.2, AC-10717.3, AC-10717.4, AC-10717.5, AC-10717.6, AC-10717.7
- Files: src/lib/precheck/memo/autoBundle.ts, src/lib/precheck/memo/autoBundle.test.ts, src/lib/precheck/memo/autoBuild.ts, src/lib/precheck/memo/autoBuild.test.ts, src/lib/precheck/memo/autoTune.ts, src/lib/precheck/memo/autoTune.test.ts, src/components/settings/phrases/BasicTab.tsx, src/components/settings/phrases/BasicTab.test.tsx
- Tests: src/lib/precheck/memo/autoBundle.test.ts, src/lib/precheck/memo/autoBuild.test.ts, src/lib/precheck/memo/autoTune.test.ts, src/components/settings/phrases/BasicTab.test.tsx
- TDD: required — design.md 4-3 · 11-7절. 진짜 엔진(`createMemoEngine`)으로 지어낸 하이튼튼 꼴 병원(AC-10717.6 (가) — 'Rt PDNB L5 FNB,SNB, 관절강내 주사 시행함' · '{좌우} 슬관절 연골주사 N회차 , FNB, SNB 시행함' + 'K-L Grade (2/2)' 줄, 회차마다 다른 묶음)과 줄마다 쓰는 기본 병원을 만들어 본다. learn.ts · engine.ts는 고치지 않는다(`autoLearn` · `toPattern` · `learnPath` · `autoLearnId`를 부른다). `Draft.minGain`은 autoBuild.ts에서 더하고 `makeRunner`가 본다(지금 시험 그대로 지나야 함). BasicTab 시험은 칸 이름 · 도움 글 · 고치면 draft · 비우면 빈 글 · 틀린 토큰 오류 글.
- 차례: 3

## TASK-8: 청구 탭 차례 — 불러오기 때 넣기 · 처음 만들기 · 다듬기 잇기
- Phase: 4
- REQ: REQ-10711
- AC: AC-10711.1, AC-10711.2, AC-10711.3, AC-10711.6, AC-10711.7
- Files: src/components/claim/useMemoAuto.ts, src/components/claim/useMemoAuto.test.ts, src/components/claim/ClaimScreen.tsx, src/components/claim/ClaimScreen.test.tsx, src/components/claim/claimLoad.ts, src/components/claim/claimLoad.test.ts, src/components/claim/DateStep.tsx, src/components/claim/DateStep.test.tsx
- Tests: src/components/claim/useMemoAuto.test.ts, src/components/claim/ClaimScreen.test.tsx, src/components/claim/claimLoad.test.ts, src/components/claim/DateStep.test.tsx
- TDD: required — design.md 0 · 11-1절. useMemoAuto는 저장소 · 통로를 흉내 내 차례(줄 읽기 → memoAutoOn → pending 넣기 → 처음 만들기 → 저장 → 그다음에야 점검 → 다듬기 → 저장)와 실패 갈래(AC-10711.2: 만들기 실패 · stopped · 저장 실패 · 'changed' 한 번 다시)를 본다. 끈 병원 · 데스크 · 보는 중(AC-10711.3), [다시 점검]은 넣기 · 만들기 · 다듬기를 안 부름, 띠 [되돌리기] · 물음 답 성공 뒤 다시 점검. ClaimScreen.test는 저장소 흉내만 더해 지금 시험이 그대로 지나게 한다. DateStep은 'learn' 단계 라벨과 처음 만들기 때만 보임.
- 차례: 4

## TASK-11: 날짜 모양 — 레벨 목록 · K-L 등급은 날짜가 아님
- Phase: 4
- REQ: REQ-10704, REQ-10717
- AC: AC-10704.12, AC-10717.2
- Files: src/lib/precheck/memo/autoTemplate.ts, src/lib/precheck/memo/autoTemplate.test.ts, src/lib/precheck/memo/autoBundle.ts, src/lib/precheck/memo/autoBundle.test.ts, src/lib/precheck/memo/autoTune.test.ts
- Tests: src/lib/precheck/memo/autoTemplate.test.ts, src/lib/precheck/memo/autoBundle.test.ts, src/lib/precheck/memo/autoTune.test.ts
- TDD: required — autoBundle.ts는 AC-10717.2의 '글자로 남은 좌우 · 레벨 · 부위 값' 거르기를 더한다(묶음 시험의 지어낸 병원은 엔진도 좌우 · 붙임표 레벨 · 영어 연골 좌우를 쓰게 맞춘다 — autoTune.test 포함). autoBundle.test의 '걸러진 줄' 보기를 'K-L Grade (2/2)'에서 진짜 날짜 줄로 바꾸고, K-L 줄 연골주사 묶음이 이제 학습되는 시험을 더한다. `hasDate`가 줄마다 (가) 1씩 늘어나는 '/' 숫자 셋 이상 (나) K-L · KL · grade 줄의 '(0~4/0~4)'를 떼고 `DATE_SHAPES`를 본다. 지금 AC-10704.9 · .6 시험은 그대로 지나야 한다.
- 차례: 4

## TASK-12: 화면 사진 고침 — 띠 줄 선 · 목록 점 · 단추 밑줄 · 한 줄 문장 보기 값 · 같은 글 두 번
- Phase: 5
- REQ: REQ-10716, REQ-10717
- AC: AC-10716.3, AC-10717.3, AC-10717.7
- Files: src/components/claim/memo/AutoBand.tsx, src/components/claim/memo/AutoBand.test.tsx, src/components/settings/phrases/AutoTab.tsx, src/components/settings/phrases/AutoTab.test.tsx, src/components/settings/phrases/constants.ts, src/components/settings/phrases/BasicTab.test.tsx, src/lib/precheck/memo/autoBundle.ts, src/lib/precheck/memo/autoBundle.test.ts
- Tests: src/components/claim/memo/AutoBand.test.tsx, src/components/settings/phrases/AutoTab.test.tsx, src/components/settings/phrases/BasicTab.test.tsx, src/lib/precheck/memo/autoBundle.test.ts
- TDD: required — 띠 줄 선은 li에(`border-b border-line last:border-b-0`, 줄 칸 ROW3 · ROW4에서는 뺌), '살펴볼 것' li에 `list-none`, 띠 단추 Link에 `no-underline`, `PREVIEW_VALUES.시술목록 = 'MBB L4,5, FNB'`, 한 줄 문장 바뀜은 ex 없음.
- 차례: 5

## TASK-13: 검토 고침 — 묶음 학습에 굳은 숫자 · 보는 중 설정 시험에 새 묶음
- Phase: 5
- REQ: REQ-10717, REQ-10713
- AC: AC-10717.2, AC-10713.1
- Files: src/lib/precheck/memo/autoBundle.ts, src/lib/precheck/memo/autoBundle.test.ts, src/components/settings/viewMode.test.tsx
- Tests: src/lib/precheck/memo/autoBundle.test.ts, src/components/settings/viewMode.test.tsx
- TDD: required — 학습 줄 to · after에 from에 없는 숫자가 있으면 그 묶음을 버림(등급 2 진료 10번 · 3 진료 2번 병원에서 'K-L grade 2' 학습 없음, 등급 3 진료 글 그대로). 보는 중 설정 시험의 묶음 목록에 '저절로 바뀐 것'(끝), 그 묶음은 켜고 끄기가 열려 있다.
- 차례: 5

## TASK-14: 메모에 안 쓰는 코드 제외 · 재료 0번이면 다시 만들기
- Phase: 5
- REQ: REQ-10718
- AC: AC-10718.1, AC-10718.2, AC-10718.3, AC-10718.4, AC-10718.5, AC-10718.6
- Files: src/lib/precheck/memo/autoCodes.ts, src/lib/precheck/memo/autoCodes.test.ts, src/lib/precheck/memo/autoBuild.ts, src/lib/precheck/memo/autoBuild.test.ts, src/lib/precheck/memo/autoTune.ts, src/lib/precheck/memo/autoTune.test.ts, src/lib/precheck/memo/autoState.ts, src/lib/precheck/memo/autoState.test.ts, src/lib/precheck/memo/autoBundle.test.ts, src/components/claim/useMemoAuto.ts, src/components/claim/useMemoAuto.test.ts
- Tests: src/lib/precheck/memo/autoCodes.test.ts, src/lib/precheck/memo/autoBuild.test.ts, src/lib/precheck/memo/autoTune.test.ts, src/lib/precheck/memo/autoState.test.ts, src/components/claim/useMemoAuto.test.ts
- TDD: required — 지어낸 병원(사전에 없는 먹는 약 · 비트 메모에 없음)에서 제외 바뀜 하나, 비트 메모에 쓰는 약은 그대로, 제외 뒤 증거 > 0. `firstDone`이 visits 0이면 거짓, 청구 탭이 다시 만든다.
- 차례: 5

## TASK-15: 빈칸 표시가 남은 진료도 배우는 재료로
- Phase: 5
- REQ: REQ-10719
- AC: AC-10719.1, AC-10719.2, AC-10719.3, AC-10719.4
- Files: src/lib/precheck/memo/autoMeasure.ts, src/lib/precheck/memo/autoMeasure.test.ts, src/lib/precheck/memo/autoBundle.ts, src/lib/precheck/memo/learn.ts, src/lib/precheck/memo/learn.test.ts, src/lib/precheck/memo/autoBuild.ts, src/lib/precheck/memo/autoBuild.test.ts, src/lib/precheck/memo/autoHoles.test.ts, src/lib/precheck/memo/autoTune.test.ts, src/lib/precheck/memo/autoBundle.test.ts, src/lib/precheck/memo/autoCodes.test.ts, src/lib/precheck/memo/autoState.ts, src/lib/precheck/memo/autoState.test.ts, src/components/claim/useMemoAuto.ts, src/components/claim/useMemoAuto.test.ts
- Tests: src/lib/precheck/memo/autoMeasure.test.ts, src/lib/precheck/memo/learn.test.ts, src/lib/precheck/memo/autoHoles.test.ts, src/lib/precheck/memo/autoState.test.ts, src/components/claim/useMemoAuto.test.ts
- TDD: required — 빈칸 진료가 증거에 듦, 저절로 맞추기만 빈칸 줄을 숫자 조건으로 배움(사람 고침은 그대로 건너뜀), firstDone 같음 0이면 다시(하루 한 번), 지어낸 묶음 병원에서 같음이 늘고 회차 숫자는 굳지 않음.
- 차례: 5

## TASK-16: 차트 시술 줄 그대로 · 안 쓰는 사유 문장 빼기 · 히알루로니다제
- Phase: 5
- REQ: REQ-10720
- AC: AC-10720.1, AC-10720.2, AC-10720.3, AC-10720.4, AC-10720.5, AC-10720.6
- Files: src/lib/precheck/memo/engine.ts, src/lib/precheck/memo/phrases.ts, src/lib/precheck/memo/phrases.test.ts, src/lib/precheck/memo/autoTemplate.ts, src/workers/precheck/holeChoices.ts, src/workers/precheck/holeChoices.test.ts, src/lib/precheck/memo/chartCopy.test.ts, src/lib/precheck/memo/autoCopy.ts, src/lib/precheck/memo/autoCopy.test.ts, src/lib/precheck/memo/autoBuild.ts, src/lib/precheck/memo/autoBuild.test.ts, src/lib/precheck/memo/autoTune.ts, src/lib/precheck/memo/autoTune.test.ts, src/lib/precheck/memo/autoBundle.ts, src/lib/precheck/memo/autoBundle.test.ts, src/lib/precheck/memo/autoHoles.test.ts, src/lib/precheck/memo/autoCodes.test.ts, src/components/settings/phrases/constants.ts, src/components/settings/phrases/BasicTab.test.tsx
- Tests: src/lib/precheck/memo/chartCopy.test.ts, src/lib/precheck/memo/autoCopy.test.ts, src/components/settings/phrases/BasicTab.test.tsx
- TDD: required — `{차트시술}` 틀이 시술 줄 원래 글을 그대로 옮김(좌우 모양 안 입힘 · 시술 줄 없으면 줄마다), 히알루로니다제는 연골주사 아님, 사유를 안 쓰는 병원은 사유 칸 빼기 후보, 비트 메모가 차트 시술 줄인 병원은 '차트 시술 줄 그대로' 후보와 지어낸 하이튼튼 병원에서 묶음 진료가 글자까지 같아짐.
- 차례: 5

## TASK-17: 차트 시술 줄 옮길 때 이유 글 · 끝 표시 떼기, 시술 칸 없으면 처방 이름 줄
- Phase: 5
- REQ: REQ-10721
- AC: AC-10720.1, AC-10721.1, AC-10721.2, AC-10721.3, AC-10721.4, AC-10721.5, AC-10721.6, AC-10721.7, AC-10721.8, AC-10721.9, AC-10721.10
- Files: src/lib/precheck/memo/engine.ts, src/lib/precheck/memo/chartCopy.test.ts, src/lib/precheck/memo/autoCopy.test.ts, src/lib/precheck/memo/autoCodes.ts, src/lib/precheck/memo/autoCodes.test.ts, src/lib/precheck/memo/autoBuild.ts, src/lib/precheck/memo/autoTune.ts, src/lib/precheck/memo/autoCopy.ts
- Tests: src/lib/precheck/memo/chartCopy.test.ts, src/lib/precheck/memo/autoCodes.test.ts, src/lib/precheck/memo/autoCopy.test.ts
- TDD: required — 이유 글(이유 끝말까지, 약 이름 · '2차'는 남김) · '(t)' · '(LE:P) #3' · '#.편측' 떼기, '시행' 든 시술 줄만, 없으면 병원 문구, 여러 줄은 한 문장으로, 연골주사 날은 옮기지 않음, 차트가 처방보다 적은 날은 묶음 배우기로 비트 모양, 연골주사 약은 제외하지 않고 연골주사 약 줄 + 시술별 약 빼기로.
- 차례: 5

## TASK-9: 실제 자료 숫자 확인 · 마무리 (전체 검사 · 화면 사진 · 독립 검토)
- Phase: 5
- REQ: REQ-10716
- AC: AC-10716.1, AC-10716.2
- Files: specs/memo-auto/accuracy.md, specs/memo-auto/known-failures.md, src/components/claim/memo/AutoBand.tsx, src/components/settings/phrases/AutoTab.tsx, src/components/admin/MemoAutoCells.tsx
- Tests: src/components/claim/memo/AutoBand.test.tsx, src/components/settings/phrases/AutoTab.test.tsx, src/components/admin/MemoAutoCells.test.tsx
- TDD: exempt — 확인 · 검사 · 검토 단계다. (1) 실제 자료(AC-10716.1, 떼어 둔 재기): 우리 의원 비트 자료를 저장소 밖 일회 스크립트(저장소 밖 폴더, 커밋 안 함)로 Worker와 같은 함수에 넣는다. M-1 달까지의 불러오기로 기본 문구에서 `buildFirst` → 달마다 `tuneLoad` · `applyPending`을 돌려 설정을 만들고, 만들 때 쓰지 않은 M 달에서만 그대로 나옴 %를 잰다 — (가) 기본 문구 (나) 저절로 만든 설정 (다) 손으로 맞춘 지금 설정 셋. **숫자만** `specs/memo-auto/accuracy.md`에 적는다(환자 글자 · 이름 · 차트번호 · 날짜 없음). (나)가 (가)보다 낮으면 멈추고 사용자에게 알린다. (2) ssk-finish-check: 전체 시험 · tsc · lint · build(이 PC에서 원래 나는 실패는 `known-failures.md`). (3) 화면 사진(ssk-screen-check, 합성 자료, PC 1440 · 1024만 — 폰 폭 없음): 시안의 first · few · changed · ask · warn · edit · settings · settings-off · admin 상태와 견준다. (4) 독립 검토 한 번(코드를 주고 결론은 주지 않음). 고칠 것이 나오면 Files의 화면 파일만 고치고(시험 먼저), 그 밖이면 명세를 고친 뒤 한다.
- 차례: 5
