# 작업 분할: 그 의원 지난 메모 보기 · 관리자 병원 문구 저장 (memo-book)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`, `- 차례:`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다.
>
> 차례(같은 단계는 나란히, 일꾼 폴더 따로): 1단계 TASK-1 ∥ TASK-2 ∥ TASK-6 → 2단계 TASK-3 → 3단계 TASK-4 ∥ TASK-5 → 4단계 TASK-7(화면 사진 뒤 다듬기).
> 끝: ssk-finish-check — DB · 환자 자료 구역(Worker)을 건드리므로 **전체 시험**(나란히 + 차례로) · tsc · lint · build, 독립 검토 한 번. 화면 사진(ssk-screen-check, 합성 자료).
> 배포 순서: 사용자가 SQL(`20261208100000_memo_book.sql`)을 넣음 → 표 확인 → 사용자가 "배포해". 도우미 새 판 없음.

## TASK-1: Worker — 지난 메모 한 장 만들기
- REQ: REQ-10501
- AC: AC-10501.1, AC-10501.2, AC-10501.3, AC-10501.4, AC-10501.5, AC-10501.6, AC-10501.7
- Files: src/types/memoBook.ts, src/types/precheck.ts, src/lib/precheck/memoBook.ts, src/lib/precheck/memoBook.test.ts, src/lib/precheck/memo/learn.ts, src/lib/precheck/memo/learn.test.ts
- Tests: src/lib/precheck/memoBook.test.ts, src/lib/precheck/memo/learn.test.ts
- TDD: required — design.md 1절. learn.ts는 `personalTest` 더하기와 `personalHit`이 그것을 쓰게 바꾸기만(동작 그대로). 가짜 이력(차트 · 날짜 · 코드 · 메모는 지어낸 것)과 가짜 처방 목록으로 AC마다 시험. `src/types/precheck.ts`에는 `MemoBookMessage`를 Worker 메시지 묶음에 더하기만 한다.
- 차례: 1

## TASK-2: DB — claim_memo_books 표 · admin_save_hospital_phrases 함수 · 보기 거르기
- REQ: REQ-10503
- AC: AC-10503.1, AC-10503.2, AC-10503.3, AC-10503.4
- Files: supabase/migrations/20261208100000_memo_book.sql, supabase/memoBook.rls.test.ts, src/lib/supabase/viewKey.ts, src/lib/supabase/viewKey.test.ts
- Tests: supabase/memoBook.rls.test.ts, src/lib/supabase/viewKey.test.ts
- TDD: required — design.md 4 · 5절. RLS 시험은 `supabase/statsInjWeeks.rls.test.ts`처럼 PGlite로 지금 모든 migration → 이 파일 → 이 파일 다시. 보는 중은 그 시험의 요청 머리 흉내 그대로. SQL은 Write 도구로 쓴다.
- 차례: 1

## TASK-3: 저장소 — 지난 메모 올리기 · 읽기, 관리자 병원 문구 저장, 오류 글
- REQ: REQ-10502, REQ-10505
- AC: AC-10502.2, AC-10505.2
- Files: src/lib/storage/memoBook.ts, src/lib/storage/memoBook.test.ts, src/lib/storage/claimSettings.ts, src/lib/storage/claimSettings.test.ts, src/types/errors.ts, src/lib/errors.ts, src/lib/errors.test.ts
- Tests: src/lib/storage/memoBook.test.ts, src/lib/storage/claimSettings.test.ts, src/lib/errors.test.ts
- TDD: required — design.md 3절 · 6-5절. `adminSavePhrases(sb, phrases)`는 `rpc('admin_save_hospital_phrases', { p_phrases })` 하나, 오류면 던진다.
- 차례: 2

## TASK-4: Worker 보내기 · 화면이 받아 올리기
- REQ: REQ-10502
- AC: AC-10502.1, AC-10502.2, AC-10502.3
- Files: src/workers/precheck/jobs.ts, src/workers/precheck/jobs.test.ts, src/components/claim/useMemoBookUpload.ts, src/components/claim/useMemoBookUpload.test.ts, src/components/claim/ClaimScreen.tsx, src/components/claim/ClaimScreen.test.tsx, src/memoBookGuard.test.ts, src/workers/precheck/learnJobs.test.ts
- Tests: src/workers/precheck/jobs.test.ts, src/components/claim/useMemoBookUpload.test.ts, src/components/claim/ClaimScreen.test.tsx, src/memoBookGuard.test.ts, src/workers/precheck/learnJobs.test.ts
- TDD: required — design.md 2 · 3 · 8절. `src/memoBookGuard.test.ts`는 진짜 Worker 일(`createPrecheckJobs`, 가짜 도우미 답) → `memoBook` 메시지 → `saveMemoBook` → 진짜 supabase-js(가짜 fetch)로 몸통을 본다(src/guardrails.test.ts AC-9316.2 틀). jobs.test는 지금 불러오기 · 점검 시험 꼴(가짜 도우미 답)로 `memoBook` 메시지 수 · 차례를 본다. useMemoBookUpload는 `saveMemoBook`을 흉내 내 받는 메시지 · 보는 중 안 함을 본다. ClaimScreen은 한 줄 부르기만(시험이 깨지면 흉내만 더함). learnJobs.test의 불러오기 도우미(`loadAgain`)는 '마지막 메시지 = check'로 보던 것을 '마지막 check 메시지'로만 바꾼다(`memoBook`이 check 뒤에 오므로 — 마무리 전체 시험에서 찾음).
- 차례: 3

## TASK-5: 화면 — [지난 메모] 묶음 · 보는 중 병원 문구 저장
- REQ: REQ-10504, REQ-10505
- AC: AC-10504.1, AC-10504.2, AC-10504.3, AC-10504.4, AC-10504.5, AC-10504.6, AC-10505.1, AC-10505.2, AC-10505.3, AC-10505.4
- Files: src/components/shell/viewing.tsx, src/components/shell/viewing.test.tsx, src/lib/precheck/memo/why.ts, src/lib/precheck/memo/why.test.ts, src/components/settings/HospitalPhrases.tsx, src/components/settings/HospitalPhrases.test.tsx, src/components/settings/phrases/BookTab.tsx, src/components/settings/phrases/BookTab.test.tsx, src/components/settings/phrases/CodesTab.tsx, src/components/settings/phrases/CodesTab.test.tsx, src/components/settings/phrases/SaveDiff.tsx, src/components/settings/phrases/fieldPlace.test.ts, src/components/settings/viewMode.test.tsx, src/components/settings/SettingsPage.tsx, src/app/(app)/settings/page.test.tsx
- Tests: src/components/shell/viewing.test.tsx, src/lib/precheck/memo/why.test.ts, src/components/settings/HospitalPhrases.test.tsx, src/components/settings/phrases/BookTab.test.tsx, src/components/settings/phrases/CodesTab.test.tsx, src/components/settings/phrases/fieldPlace.test.ts, src/components/settings/viewMode.test.tsx
- TDD: required — design.md 6절. 화면 글자는 requirements.md 그대로(시안 `docs/mockups/memo-book/` 승인, 다른 점은 requirements '시안과 다른 점'). `readMemoBook` · `adminSavePhrases` · `writeHospitalSettings`는 흉내 낸다. viewMode.test는 '보는 중 병원 문구 칸 막힘' 단언이 있으면 이 명세대로(병원 문구만 열림, 다른 설정 칸은 막힘) 바꾼다. SettingsPage · page.test는 `PhraseTab`에 'book'이 더해져 타입 · 시험이 깨질 때만 고친다.
- 차례: 3

## TASK-6: 문서 — ADR-070 · CLAUDE.md 예외 · 표 목록 · plan.md
- REQ: REQ-10506
- AC: AC-10506.1
- Files: docs/ADR.md, CLAUDE.md, docs/ARCHITECTURE.md, plan.md, src/memoBookDocs.test.ts, src/googleLinkDocs.test.ts, src/revisitDocs.test.ts, src/sunapShareDocs.test.ts
- Tests: src/memoBookDocs.test.ts, src/googleLinkDocs.test.ts, src/revisitDocs.test.ts, src/sunapShareDocs.test.ts
- TDD: required — design.md 7절. 시험은 네 문서에 정해 둔 글(ADR.md 'ADR-070' 머리 · ADR-021 · ADR-046 '바뀜(ADR-070)', CLAUDE.md '예외 (ADR-070)' · `claim_memo_books` · `admin_save_hospital_phrases` · 'specs/memo-book', ARCHITECTURE.md `claim_memo_books` 줄, plan.md 'ADR-070')이 있는지만 본다. CLAUDE.md '- 예외 (' 줄 목록을 그대로 견주는 지금 시험 셋(googleLinkDocs AC-8501.2 · revisitDocs AC-9718.2 · sunapShareDocs AC-1108.2)은 목록 끝에 `'- 예외 (ADR-070)'` 한 칸만 더한다(revisit-sync · sunap-share가 한 꼴).
- 차례: 1

## TASK-7: 다듬기 — 의원 이름 조사 · 맨 위 띠 안내
- REQ: REQ-10504, REQ-10505
- AC: AC-10504.2, AC-10505.2, AC-10505.5
- Files: src/components/settings/phrases/BookTab.tsx, src/components/settings/phrases/BookTab.test.tsx, src/components/settings/HospitalPhrases.tsx, src/components/settings/HospitalPhrases.test.tsx, src/components/shell/ViewBand.tsx, src/components/shell/ViewBand.test.tsx, docs/UI_GUIDE.md
- Tests: src/components/settings/phrases/BookTab.test.tsx, src/components/settings/HospitalPhrases.test.tsx, src/components/shell/ViewBand.test.tsx
- TDD: required — 화면 사진에서 찾은 것. BookTab 설명 글 · HospitalPhrases 보는 중 성공 글의 '{의원 이름}이'를 `josa(이름, '이/가')`로(받침 있는 이름 · 없는 이름 둘 다 시험), ViewBand 안내 글 끝에 ' · 병원 문구는 고칠 수 있어요'(띠 글 칸은 길면 '…'로 자르므로 PC 1024 너비 사진에서 끝까지 보이는지 확인), docs/UI_GUIDE.md의 띠 글 줄도 맞춘다.
- 차례: 4
