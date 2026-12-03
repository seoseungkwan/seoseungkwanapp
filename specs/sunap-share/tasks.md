# 작업 분할: 수납일지 고친 칸을 다른 비트 PC에서도 보기 · [저장] 단추 (sunap-share)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`, `- 차례:`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 같은 Phase의 TASK는 파일을 함께 쓰지 않는다(일꾼마다 따로 갈래 → 합침).
>
> **할 순서**: Phase 1(TASK-1 DB·문서 · TASK-2 모양·규칙, 동시에) → Phase 2(TASK-3 저장 함수 · TASK-4 Worker, 동시에) → Phase 3(TASK-5 화면 훅 둘) → Phase 4(TASK-6 화면) → Phase 5(전체 검사·검토 한 번, 코드 작업 아님).
>
> | Phase | TASK | 하는 일 |
> |---|---|---|
> | 1 | TASK-1 | 표 둘 migration · RLS 시험 · ADR-061 · CLAUDE.md 예외 줄 · ARCHITECTURE 두 줄 |
> | 1 | TASK-2 | `types/sunap.ts` 모양 · `lib/sunap/share.ts` 규칙 · 울타리 증명 |
> | 2 | TASK-3 | `lib/storage/sunapShare.ts` 읽기·보내기 |
> | 2 | TASK-4 | Worker merge·share-done·share-all·outbox·unsent |
> | 3 | TASK-5 | `useSunapWorker` 더함 · 새 `useSunapShare`(1초 보내기·30초 받기·[저장]·상태) |
> | 4 | TASK-6 | 수납일지 화면: 날짜 줄 [저장]·상태 글·자물쇠 줄·알림 줄·마감 차례 |
>
> - 시험 자료(차트번호·이름·금액·비고·날짜)는 모두 지어낸 값이다. 실제 비트·실제 Supabase에 붙지 않는다. 화면은 PC 모양만 만든다(휴대폰 전용 모양 없음).
> - 도우미·크롬 확장·명령 표(`src/lib/bridge/commands.json`)·`eslint.config.mjs`는 바꾸지 않는다.
> - **사용자 단계**: 배포 전 `supabase/migrations/20261203300000_sunap_share.sql`을 Supabase SQL Editor에 붙여 넣기(관문, design.md 15절). 일꾼은 SQL을 실행하지 않는다.

## TASK-1: 표 둘 migration · RLS 시험 · ADR-061 · CLAUDE.md 예외 줄 · ARCHITECTURE 두 줄
- REQ: REQ-1101, REQ-1108
- AC: AC-1101.1, AC-1101.2, AC-1101.3, AC-1101.4, AC-1101.5, AC-1101.6, AC-1108.1, AC-1108.2, AC-1108.3
- Files: supabase/migrations/20261203300000_sunap_share.sql, supabase/sunapShare.rls.test.ts, docs/ADR.md, CLAUDE.md, docs/ARCHITECTURE.md, src/sunapShareDocs.test.ts, src/revisitDocs.test.ts, src/googleLinkDocs.test.ts
- Tests: supabase/sunapShare.rls.test.ts, src/sunapShareDocs.test.ts, src/revisitDocs.test.ts, src/googleLinkDocs.test.ts
- TDD: required — design.md 3절 글 그대로의 SQL. RLS 시험은 `supabase/googleLink.rls.test.ts`처럼 앞 migration 모두(`name < FILE_NAME`)를 PGlite로 돌린 뒤 이 파일을 두 번 돌린다: 표·칸·기본값·RLS 켬·anon 권한 없음·`public`/`anon`/`authenticated` 실행 권한 없는 함수 둘, 원장·데스크 내 병원 읽기·넣기·upsert 고치기(두 표 onConflict), 데스크가 넣은 줄 hospital_id = 그 병원, 다른 병원·승인 대기·거절·병원 없음·anon 0줄·42501, 지우기 42501(두 표), 칸 제약 23514(칸 이름·금액 −1·100000000·1.5·`"1000"`·Block `"true"`·예약 `unknown`·`kabc`·비고 빈 글·101자·차트 빈 글·21자·제어 문자·fixed 배열·60,001바이트), 칸마다 null 됨, `updated_at` 넣을 때·upsert 고칠 때 새로·보내면 42501, `hospital_id` 보내면 42501, 90일 지우기(한국 오늘−91일 줄 지움·−90일 남음·다른 병원 남음·두 표 함께·`sunap_fixed`에 넣어도), 관리자 보는 중 두 표 0줄·넣기 거부·안 보는 중 그대로. 문서 시험은 `src/revisitDocs.test.ts` 틀로 design.md 11절 두 묶음·12절 한 묶음을 읽어 견준다(ADR-061 한 번·061 앞 번호는 작고 뒤는 큼·앞 ADR 글 그대로, `- 예외 (ADR-057)` 바로 다음 줄, `sunap_settings` 줄 바로 다음 두 줄). `src/revisitDocs.test.ts`·`src/googleLinkDocs.test.ts`는 예외 머리 목록 끝에 `'- 예외 (ADR-061)'`만 더한다(`src/b2b-merge.test.ts` ADR 차례 시험은 고치지 않고 그대로 지나야 한다). **실제 Supabase에 붙여 넣지 않는다**
- 차례: Phase 1

## TASK-2: 모양 `types/sunap.ts` · 함께 보기 규칙 `lib/sunap/share.ts` · 울타리 증명 (환자 자료 구역)
- REQ: REQ-1102
- AC: AC-1102.1, AC-1102.2, AC-1102.3, AC-1102.4, AC-1102.5, AC-1102.6
- Files: src/types/sunap.ts, src/lib/sunap/share.ts, src/lib/sunap/share.test.ts, src/guardrails.test.ts
- Tests: src/lib/sunap/share.test.ts, src/guardrails.test.ts
- TDD: required — 타입은 design.md 4절 모양만 더한다(지금 타입은 그대로). share: `withUnsent`(새 칸·값 바뀜·지움·같은 값이면 그대로·칸 차례·겹침 없음·다른 차트 그대로), `outboxCells`(unsent만·all이면 값 칸 + unsent 지움·차트 차례→칸 차례·개인정보 모양 비고 null·held 수·`010-0000-0000`/`900101-1234567` 모양·차트 21자 뺌), `mergeShared`(unsent 칸 지킴·서버 null이면 지움·값이면 덮음·개인정보 비고는 서버 null에 안 지움·서버 다른 비고면 덮음·비트 값과 같아지면 지움·빈 차트/edits 뺌·장부에 없는 차트 칸 둠·taken은 장부 차트에서 생기거나 바뀐 칸만·지움은 안 셈, 서버 줄 없는 이 PC 칸 → unsent, closedAt 맞춤(있음·null), fixed/late 서버 값으로·서버 없음 + 이 PC fixed → needFixed, 안 바뀌면 changed 거짓), `ackShared`(같은 값만 뺌·다시 고친 칸 남김·개인정보 비고 null과 같음·빈 열쇠 뺌). 받은 값을 바꾸지 않는다(새 값). guardrails: `src/lib/sunap/probe.ts`·`src/workers/sunap/probe.ts`에서 `@/lib/storage/sunapShare` import(정적·동적)가 오류이고 `src/lib/sunap/share.ts`에 금지 import가 없다
- 차례: Phase 1

## TASK-3: 저장 함수 `lib/storage/sunapShare.ts`
- REQ: REQ-1103
- AC: AC-1103.1, AC-1103.2, AC-1103.3, AC-1103.4
- Files: src/lib/storage/sunapShare.ts, src/lib/storage/sunapShare.test.ts
- Tests: src/lib/storage/sunapShare.test.ts
- TDD: required — 본보기 `src/lib/storage/sunap.test.ts`(가짜 client로 부른 표·칸·조건·몸통을 본다). listSunapShare: 두 표·칸 목록·`eq('work_date')`·`maybeSingle`, 틀린 칸 줄 뺌(칸 이름·금액·참거짓·예약·비고 길이·차트), 고정값 줄 null(late 글자·fixed 배열)·틀린 항목만 뺌·줄 없음 null, savedAt 가장 늦은 때·없으면 null, 답이 목록 아님 failed. saveSunapCells: 몸통 열쇠 넷뿐(`Object.keys` 견줌, 이름·hospital_id·updated_at 없음)·onConflict·`select('updated_at')`·savedAt, 빈 목록 안 부름, 개인정보 비고 → null·blocked 수, 틀린 칸·같은 칸 두 번·3,001칸 → 안 보내고 failed. saveSunapFixed: 몸통 셋·onConflict·late 글자·항목 `unknown2`·차트 21자 → failed. 공통: 날짜 아님 안 보냄, `navigator.onLine` 거짓 offline, status 0 offline, 오류 failed, 던짐 failed, 오류 글에 Supabase 글·보낸 값 없음
- 차례: Phase 2

## TASK-4: 장부 Worker — merge · share-done · share-all · outbox · unsent
- REQ: REQ-1104
- AC: AC-1104.1, AC-1104.2, AC-1104.3, AC-1104.4, AC-1104.5, AC-1104.6, AC-1104.7, AC-1104.8
- Files: src/workers/sunap/messages.ts, src/workers/sunap/read.ts, src/workers/sunap/handler.ts, src/workers/sunap/handler.test.ts, src/workers/sunap/handlerShare.test.ts
- Tests: src/workers/sunap/handler.test.ts, src/workers/sunap/handlerShare.test.ts
- TDD: required — design.md 7절. 새 시험은 `handlerShare.test.ts`(가짜 port·조각, `handler.test.ts`의 도우미를 옮겨 씀). edit 저장 몸통에 unsent·저장 답 뒤 ledger → outbox(ask null·cells·held), PC 저장 unsent 틀린 모양(배열 아님·모르는 칸·겹침) → E-STORE-BROKEN, load 뒤 outbox(남은 unsent·없으면 빈 목록), merge(바뀜 → store.save 한 번·ledger·merged taken·outbox / 안 바뀜 → 저장 없이 merged·outbox / needFixed → outbox.fixed = 이 PC 고정값 / 다른 날·ask 정수 아님·칸 3,001·같은 칸 두 번·칸 모양 틀림·closedAt 빈 글·fixed 종류 틀림 → error op merge ask·저장 없음 / 마감한 날도 합침 / 서버 closedAt null이면 PC 마감 풀림·fixed late 남음 / edit와 차례대로), share-done(다른 날 버림·같은 값만 unsent에서 뺌·바뀌면 저장·outbox), share-all(앞 edit 저장이 끝난 뒤 답·all 칸·fixed·저장 없음·불러온 날 없음 error), close의 closed에 fixed(없으면 `{}`), 마감한 날 edit 거절 그대로, store.save 실패 → error·메모리 그대로, outbox·merged에 이름·시각·구분·처방코드·비트 금액·메모가 글자로 없음. 지금 `handler.test.ts`의 edit·close·reopen·load 시험은 저장 몸통의 `unsent`와 뒤따르는 `outbox`만큼만 기대를 고친다(다른 기대는 그대로)
- 차례: Phase 2

## TASK-5: 화면 훅 — `useSunapWorker` 더함 · 새 `useSunapShare`
- REQ: REQ-1105, REQ-1107
- AC: AC-1105.1, AC-1105.2, AC-1105.3, AC-1105.4, AC-1105.5, AC-1105.6, AC-1105.7, AC-1105.8, AC-1107.4
- Files: src/components/sunap/useSunapWorker.ts, src/components/sunap/useSunapWorker.test.ts, src/components/sunap/useSunapShare.ts, src/components/sunap/useSunapShare.test.ts
- Tests: src/components/sunap/useSunapWorker.test.ts, src/components/sunap/useSunapShare.test.ts
- TDD: required — design.md 8절. useSunapWorker: merge·shareAll ask 맞춤(다른 ask 답 무시·오류 ask로 풀림)·shareDone 그대로 보냄·ask 없는 outbox만 상태·다른 날 outbox 안 씀·load로 날 바뀌면 기다리던 약속 E-BRIDGE-REJECTED·outbox 비움·새 일 오류는 error 상태 아님·close에 fixed. useSunapShare(가짜 타이머, `@/lib/storage/sunapShare`·`@/lib/storage/sunap`·`@/lib/supabase/browser` 흉내, 가짜 api): loadedAt 바뀜 → 받기 → onServerDay → merge(cells·closedAt·fixed) → others = taken·다음 불러오기 때 0·장부 날 다르면 merge 안 함, 30초마다 받기(others 그대로)·가려진 창 건너뜀·다시 보이면 바로·받는 중 안 겹침, hold 중 안 받음·hold 전에 시작한 답 버림·`sync()` 답은 합침, outbox → 1초 안 saveSunapCells(가장 새 칸)·고정값 saveSunapFixed·shareDone(그 날·보낸 칸)·보내는 중 새 outbox → 끝난 뒤 한 번 더·날 바꿔도 앞 날 끝까지·앞 날 결과는 지금 날 상태 안 바꿈, 상태(idle → saving → saved·savedAt `HH:MM` 한국 시각·받기 savedAt으로 saved·실패 failed·저절로 다시 보내는 동안 failed 그대로·되면 saved·날 바뀌면 idle), save(받기 → merge → shareAll → 보내기 → shareDone 차례·`저장했어요. 병원의 다른 비트 PC에서도 보여요.`·실패 failed 알림 없음·저장 중 다시 부름 무시), held > 0 저절로 보내기 → 개인정보 비고 알림(save 때는 저장 알림), sync(타이머 지우고 바로 보냄 → 받기·합치기·참/거짓)
- 차례: Phase 3

## TASK-6: 수납일지 화면 — [저장]·상태 글·자물쇠 줄·알림 줄·마감 차례
- REQ: REQ-1106, REQ-1107
- AC: AC-1106.1, AC-1106.2, AC-1106.3, AC-1106.4, AC-1106.5, AC-1106.6, AC-1106.7, AC-1107.1, AC-1107.2, AC-1107.3, AC-1107.4
- Files: src/components/sunap/SunapScreen.tsx, src/components/sunap/ShareParts.tsx, src/components/sunap/SunapScreen.test.tsx, src/components/sunap/shareScreen.test.tsx, src/components/sunap/viewMode.test.tsx
- Tests: src/components/sunap/SunapScreen.test.tsx, src/components/sunap/shareScreen.test.tsx, src/components/sunap/viewMode.test.tsx
- TDD: required — design.md 2·9·10절, 글은 시안·requirements 그대로. 새 시험 `shareScreen.test.tsx`(`./useSunapShare`·`./useSunapWorker`·`@/lib/storage/sunap`·`@/lib/storage/sunapShare`·`useBridge` 흉내): 날짜 줄 차례(불러온 시각 · 다시 불러오기 · 설정 · 상태 글 · 저장 · 마감하기), 상태 글 넷(saved 시각·saving·failed 빨강 진한·idle 없음, role=status), [저장] → save·saving 중 aria-busy·aria-disabled·장부 없음/읽는 중/마감 중 disabled, 짧은 알림 role=status, 자물쇠 줄 글·진한 글자 한 곳, 실패 상자(role=alert, 자물쇠 줄 바로 아래)·저장되면 사라짐, 다른 PC 알림 줄(N·실패 상자 다음·예약 종류 모름 줄 앞·0이면 없음), 마감한 날 상태 글·[저장]·실패 상자 없음·[마감 풀기] 있음, 훅에 넘긴 hold = 마감·풀기 중, onServerDay로 서버 마감 줄이 오면 칩 `마감됨 · 시각`·[저장] 사라짐·장부 고치기 막힘, 마감 줄 null + 장부 마감 전이면 `마감 전`·고치기 됨, [마감하기] = sync → close → saveSunapFixed(late·fixed) → closeSunapDay 차례·sync 거짓/saveSunapFixed 실패/closeSunapDay 실패 → '마감 숫자를 서버에 올리지 못했어요' 상자·뒤 차례 없음, [마감 풀기] 차례 그대로. `SunapScreen.test.tsx`는 새 훅·`@/lib/storage/sunapShare` 흉내를 더하고(sync 참), 가짜 close 답에 fixed, 잠금 한 줄 글 기대만 새 글로 바꾼다(다른 기대는 그대로). `viewMode.test.tsx`는 흉내를 더하고, 보는 중에는 `useSunapShare`·`listSunapShare`·`saveSunapCells`·`saveSunapFixed`를 부르지 않는다는 시험(AC-1106.7)을 더한다. 서버 숫자 화면(RemoteView)·`components/sunap/rows`는 고치지 않는다
- 차례: Phase 4

## Phase 5: 전체 검사·검토 한 번 (코드 작업 아님)
- `npx tsc --noEmit -p .` · `npm run lint` · `npm run build` · `npx vitest run --no-file-parallelism`(기준 커밋 723a99c2의 실패와 견줌)
- 독립 검토 한 번(명세·울타리·RLS·보내는 값에 이름 없음)
- 하네스(저장소 밖, 합성 자료)로 PC 너비 화면 사진: 고친 칸 저장됨 · 저장 중 · 서버에 저장 못 함(실패 상자) · 다른 PC 알림 줄 · 마감한 날(상태 글·[저장] 없음). 휴대폰 사진은 찍지 않는다
- 사용자에게: SQL 붙여 넣기 안내(design.md 15절). 배포·합치기는 사용자가 말할 때만
