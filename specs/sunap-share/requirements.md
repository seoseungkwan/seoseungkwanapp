# 요구사항: 수납일지 고친 칸을 다른 비트 PC에서도 보기 · [저장] 단추 (sunap-share)

> 기능 ID: `sunap-share` · 형식: `### REQ-1101: 제목` 아래 `- AC-1101.1: Given/When/Then`. 시험 이름에 AC ID를 넣는다.
> 번호: REQ-1101~1108(모든 명세·갈래에서 REQ-11xx는 비어 있다).
> 시험 자료(차트번호·이름·금액·비고·날짜)는 모두 지어낸 값이다. 실제 비트·실제 Supabase에 붙지 않는다(가짜 통로·PGlite·가짜 client). 화면은 PC 모양만 만든다(휴대폰 전용 모양 없음, 휴대폰에서는 PC 화면 그대로).

## 배경 / 목표
- 사용자(2026-12-03): "우리 수납일지에 저장버튼하나만들자"([구글 시트]가 아니라 [웹앱 수납일지]) · 까닭 "다른pc에서도 볼수있게" · 고른 것은 '의원 안 다른 비트 PC'(도우미가 있고 비트를 스스로 읽는 PC. 집·폰이 아님 → 환자 이름은 서버에 올리지 않음) · 저장 방식 "가 나 둘다" = 고칠 때마다 저절로 서버에도 + [저장] 단추.
- 지금은 장부에서 고친 칸(`SunapLocalDay`의 차트번호별 `edits` — 현금·카드·계좌·미수·Block·물리치료·다음 예약 직접 고름·비고)과 마감 표시(`closedAt`·`late`·`fixed`)가 그 PC 도우미 암호화 저장(`store.save`)에만 있다. 서버에는 마감 때 합계 숫자(`sunap_days`)와 지출만 간다. 그래서 다른 비트 PC에서 같은 날을 열면 고친 칸이 안 보인다.
- 승인된 시안: `docs/mockups/sunap-share/index.html` + `notes.md`(2026-12-03 시안 7e569d50, 사용자 "일단 진행하자", 기록 723a99c2). 화면 글은 시안 글 그대로다. 시안 맨 위 설명·상태 고르기 단추는 설명일 뿐 앱 화면이 아니다. 시안에 없는 글은 design.md 2절(기본값)에만 있다.
- 이것은 CRITICAL 규칙 "환자 개인정보는 의원 PC 밖으로 나가지 않는다"의 새 예외다(예약 탭 ADR-030과 같은 꼴). ADR-062와 CLAUDE.md 예외 줄을 더한다. 서버에는 차트번호와 고친 칸만 둔다(이름·전화·주민번호 없음).

## 이미 정한 것 (사용자 결정, 다시 묻지 않는다)
1. 고친 칸은 고칠 때마다 지금처럼 그 PC에 저장하고, 서버에도 차트번호와 함께 저장한다. 환자 이름·전화·주민번호는 서버로 가지 않는다. 비고가 전화·주민번호·메일 같은 개인정보 모양이면 그 비고는 서버로 보내지 않는다(지금 쓰는 `privacyProblem` 검사).
2. 날짜 줄 [설정] 뒤 · [마감하기] 앞에 [저장]. 그날 고친 칸을 지금 서버에 한 번 더 올린다(실패 뒤 다시 하기·눈으로 확인). 끝나면 알림 `저장했어요. 병원의 다른 비트 PC에서도 보여요.` 마감한 날에는 없다.
3. [저장] 앞 상태 글: `고친 칸 저장됨 · {HH:MM}` / `저장 중…` / `서버에 저장 못 함`(빨강). 실패 줄: `고친 칸을 서버에 저장하지 못했어요. 이 PC에는 저장돼 있어요. 인터넷 연결을 확인하고 [저장]을 눌러 주세요.`
4. 자물쇠 줄 글: `환자 이름은 이 PC에서 비트로만 읽고 서버에 올리지 않아요. 고친 칸은 고칠 때마다 차트번호와 함께 서버에 저장돼 병원의 다른 비트 PC에서도 보여요.`(`차트번호와 함께 서버에 저장돼`는 진한 글자)
5. PC가 그날을 열 때 이 PC에 없던 서버의 고친 칸을 합쳐 노란 칸으로 보이고, 한 번 알림 줄: `다른 PC에서 고친 칸 {N}개를 함께 불러왔어요. 노란 칸이 고친 칸이에요. 여기서 고쳐도 다른 PC에 그대로 보여요.`
6. 칸을 고치면 1초 안에 서버에 저장한다. 다른 비트 PC는 수납일지를 열어 둔 동안 30초마다 서버의 고친 칸만 다시 받는다(비트는 다시 읽지 않음). 그날을 새로 열거나 [비트에서 다시 불러오기]를 누르면 바로 받는다. 두 PC가 같은 칸을 고치면 나중에 저장한 값이 이긴다(칸마다). [비트 값으로 되돌리기]도 다른 PC에 퍼진다(지운 칸이 되살아나지 않는다).
7. 마감·마감 풀기 상태는 모든 PC에서 같다(처음 마감 때 굳힌 예약 종류 `fixed`와 늦은 마감 `late` 포함).
8. 새 예외 ADR(ADR-062)과 CLAUDE.md 예외 줄. 서버에는 차트번호 + 고친 칸만. 지난 줄은 DB가 지운다(design.md 3절: 90일).
9. 도우미·확장 새 판 없음. Supabase migration 하나(사용자가 SQL을 붙여 넣는다).
10. 울타리(ADR-020) 그대로: `lib/sunap`·`workers`는 네트워크·supabase·저장소를 쓰지 않는다. 보낼 칸 고르기·합치기는 Worker가, Supabase 읽고 쓰기는 화면·`lib/storage`가 한다. `components/sunap/rows` 울타리도 그대로다.

## 바탕 (이 기능이 고치는 앞 명세의 AC)
- `sunap-ilji` 결정 1("이름 줄·고친 칸·비고는 그 PC 안에만")·범위 밖 '여러 PC 사이 고친 칸 나누기'·design '위험' 마지막 줄 → 이 명세가 고친 칸(이름 빼고)을 서버로 나눈다
- `sunap-ilji` AC-4904.2(edit → 그 날 고친 칸 저장) → AC-1104.1(PC 저장에 아직 안 보낸 칸 `unsent`가 함께 바뀌고 `outbox`를 보낸다)
- `sunap-ilji` AC-4904.3(close → closed 숫자) → AC-1104.6(`closed`에 그날 고정값 `fixed`도 싣는다)
- `sunap-ilji` AC-4904.4(환자 줄은 장부 보기 말고는 Worker 밖으로 안 나감) → AC-1104.7(`outbox`·`merged`가 차트번호·칸 이름·고친 값만 싣고 나간다)
- `sunap-ilji` AC-4905.1의 잠금 한 줄 글 → AC-1106.3
- `sunap-ilji` AC-4905.4([마감하기] = Worker close → closeSunapDay) → AC-1107.1(앞에 보내기·받기, 뒤에 고정값 저장이 더해짐). [마감 풀기] 차례는 그대로
- `sunap-kinds`·`sunap-sort`·`sunap-doctors`·`clinic-calendar`의 장부 규칙·화면(종류 목록·줄 세우기·원장님별 표·건강생활)과 서버 숫자 화면(RemoteView), 관리자 다른 의원 보기(`admin-view` AC-8009.2)는 그대로다

## 범위 밖
- 폰·집·도우미 없는 PC에서 고친 칸 보기(RemoteView는 그대로), 환자 이름을 서버에 두기
- 지출 칸을 30초마다 다시 받기(지금처럼 날을 열 때 읽는다), 설정을 다른 PC에 저절로 다시 받기
- 실시간 연결(Supabase Realtime), 누가 고쳤는지 적기, 고친 기록(되돌리기 내역) 보기
- 도우미·크롬 확장 새 판, `sunap_days`·`sunap_spends`·`sunap_settings` 모양 바꾸기, 통계 탭
- 휴대폰 전용 모양

## 요구사항

### REQ-1101: 서버 표 둘 (migration 하나)
- AC-1101.1: Given `supabase/migrations/20261203300000_sunap_share.sql`, When 앞 migration 모두 뒤에 실행하면, Then 표 `sunap_edits`(고친 칸 하나마다 한 줄)·`sunap_fixed`(하루 한 줄: 늦은 마감·고정 예약 종류)가 design.md 3절 모양이고 둘 다 RLS가 켜져 있으며 anon에게는 아무 권한이 없다. 같은 파일을 두 번 실행해도 오류가 없고 이미 있던 줄은 그대로다
- AC-1101.2: Given 승인된 병원 원장과 그 병원 데스크, When 자기 병원 줄을 읽고 넣고 upsert로 고치면(`sunap_edits` onConflict `hospital_id,work_date,chart,field` · `sunap_fixed` onConflict `hospital_id,work_date`), Then 된다. 데스크가 넣은 줄의 `hospital_id`는 그 병원이다. 다른 병원 원장·승인 대기·거절 병원·병원 없는 사용자·anon은 0줄이거나 거부(42501)이고, 누구도 줄을 지울 수 없다(지우기 권한 없음)
- AC-1101.3: Given 값 제약, When `field`가 여덟 칸(`cash`·`card`·`transfer`·`unpaid`·`block`·`pt`·`rsv`·`note`) 밖이거나, `value`가 그 칸 모양이 아니거나(금액 −1·100000000·1.5·글자 `"1000"`, Block·물리치료 글자 `"true"`, 예약 `unknown`·`kabc`, 비고 빈 글·101자), `chart`가 빈 글·21자·제어 문자이거나, `fixed`가 객체가 아니거나 60,000바이트를 넘으면, Then 거부(23514)된다. `value`가 null(지운 칸)이면 어느 칸이든 된다
- AC-1101.4: Given `updated_at`, When 줄을 넣거나 upsert로 고치면, Then DB가 지금 시각을 적고(고칠 때도 새로), 사용자는 `updated_at`·`hospital_id`를 보낼 수 없다(칸 권한 없음 → 42501)
- AC-1101.5: Given 한국 날짜 오늘−90일보다 이른 `work_date` 줄(두 표, 내 병원·다른 병원), When 내 병원 사용자(원장·데스크)가 `sunap_edits`나 `sunap_fixed`에 줄을 넣으면, Then 내 병원의 그 지난 줄만 두 표에서 지워지고 오늘−90일 날짜 줄과 다른 병원 줄은 남는다. 지우는 함수는 사용자가 바로 부를 수 없다
- AC-1101.6: Given 관리자가 다른 의원을 보는 중(요청 머리 `x-ssk-view`), When 두 표를 읽거나 넣거나 고치면, Then 보는 의원 줄도 내 병원 줄도 0줄이고 넣기·고치기는 거부된다(관리자 보기 ×). 보는 중이 아니면 이 정책은 아무것도 바꾸지 않는다

### REQ-1102: 함께 보기 규칙 `lib/sunap/share.ts` [환자 자료 구역]
- AC-1102.1: Given 고치기 전·뒤 그날 PC 값과 차트번호, When `withUnsent(before, after, chart)`를 부르면, Then 그 차트에서 값이 바뀐 칸(새로 생김·값 바뀜·지워짐)이 `unsent[chart]`에 칸 차례(cash·card·transfer·unpaid·block·pt·rsv·note)로 겹침 없이 더해진다. 바뀐 칸이 없으면 그대로이고 다른 차트의 `unsent`는 그대로다
- AC-1102.2: Given 그날 PC 값, When `outboxCells(local, false)`를 부르면, Then `unsent`의 칸마다 `{chart, field, value}`(지금 값, 없으면 null)를 차트 차례·칸 차례로 돌려준다. `outboxCells(local, true)`는 값이 있는 모든 고친 칸 + `unsent`의 지운 칸이다. 비고가 `privacyProblem` 모양이면 value는 null이고 그 수가 `held`다. 차트번호가 1~20자가 아니면 그 칸은 싣지 않는다
- AC-1102.3: Given 서버의 그날 칸 목록, When `mergeShared(local, server, bit)`를 부르면, Then 칸마다 (가) `unsent`에 있는 칸은 그대로 둔다 (나) 비고 칸이 서버 null이고 이 PC 비고가 개인정보 모양이면 그대로 둔다 (다) 서버 null이면 이 PC 칸을 지운다 (라) 값이면 이 PC 칸을 그 값으로 한다. 이 PC 장부에 있는 차트의 금액·Block·물리치료가 그 PC 비트 값과 같아지면 지운다(`applyEdit`와 같은 규칙). `taken` = 이 PC 장부에 있는 차트에서 값이 새로 생기거나 바뀐 칸 수(지운 칸은 세지 않음)
- AC-1102.4: Given 같은 부름, When 이 PC에 값이 있는데 서버에 그 칸 줄이 아예 없으면, Then 그 칸을 `unsent`에 더한다. 서버 `closedAt`이 있으면 `local.closedAt`을 그 값으로, null이면 `local.closedAt`을 지운다. 서버 `fixed`가 있으면 `local.fixed`·`local.late`를 서버 값으로 하고, 없고 이 PC에 `fixed`가 있으면 `needFixed`가 참이다. 값이 하나도 안 바뀌면 같은 값(`changed` 거짓)을 돌려준다
- AC-1102.5: Given 서버에 보낸 칸 목록, When `ackShared(local, cells)`를 부르면, Then `unsent`에 있고 지금 보낼 값(개인정보 모양 비고는 null)이 보낸 값과 같은 칸만 `unsent`에서 뺀다. 보내는 사이 다시 고친 칸은 남는다. 빈 차트 열쇠·빈 `unsent`는 뺀다
- AC-1102.6: Given `src/lib/sunap/share.ts`와 울타리 시험, When 소스를 보고 `src/lib/sunap/**`·`src/workers/**`에 `@/lib/storage/sunapShare` import를 넣어 보면, Then 네트워크·console·저장소·React·supabase가 없고 import는 eslint 오류다(`src/guardrails.test.ts` 증명). `eslint.config.mjs`는 바꾸지 않는다

### REQ-1103: 저장 함수 `lib/storage/sunapShare.ts`
- AC-1103.1: Given 날짜, When `listSunapShare(client, ymd)`를 부르면, Then `sunap_edits`(`chart,field,value,updated_at`)·`sunap_fixed`(`late,fixed,updated_at`)를 그날로 읽어 `{cells, fixed, savedAt}`를 돌려준다. 모양이 틀린 칸 줄은 빼고, 고정값 줄은 `late`가 참/거짓이 아니거나 `fixed`가 객체가 아니면 null, 종류 모양이 아닌 항목만 뺀다. `savedAt` = 칸 줄 `updated_at` 중 가장 늦은 것(없으면 null)
- AC-1103.2: Given 칸 목록, When `saveSunapCells(client, ymd, cells)`를 부르면, Then 줄마다 `{work_date, chart, field, value}` 네 열쇠만(이름·시각·구분·처방코드·`hospital_id`·`updated_at` 없음) upsert(onConflict `hospital_id,work_date,chart,field`)하고 돌아온 `updated_at` 중 가장 늦은 것을 `savedAt`으로 준다. 빈 목록이면 보내지 않고 `savedAt` null이다. 개인정보 모양 비고는 value null로 바꿔 보내고 그 수를 `blocked`로 준다. 칸 이름·값·차트번호가 틀리거나 같은 칸이 두 번이거나 3,000칸을 넘으면 보내지 않고 failed다
- AC-1103.3: Given 고정값, When `saveSunapFixed(client, ymd, {late, fixed})`를 부르면, Then `{work_date, late, fixed}`만 upsert(onConflict `hospital_id,work_date`)한다. `late`가 참/거짓이 아니거나 `fixed` 항목이 종류 모양이 아니거나 차트번호가 1~20자가 아니면 보내지 않고 failed다
- AC-1103.4: Given 날짜 모양이 아닌 ymd·끊긴 인터넷·DB 오류, When 세 함수를 부르면, Then 보내지 않거나(날짜·오프라인) `SunapStorageError('offline'|'failed')`를 던지고 Supabase 오류 글·보낸 값은 오류에 싣지 않는다(`lib/storage/sunap.ts`와 같은 꼴)

### REQ-1104: 장부 Worker의 함께 보기 메시지
- AC-1104.1: Given 불러온 날, When `edit`가 저장되면, Then `store.save`의 그날 값에 `withUnsent`로 바뀐 칸이 `unsent`로 함께 들어가고, 저장 답 뒤 `ledger` 다음에 `{type:'outbox', ask:null, day, cells, fixed:null, held}`(`outboxCells(local, false)`)를 보낸다. PC 저장의 `unsent`는 차트 → 칸 이름 목록(겹침 없음, 아는 칸만)이고 그 밖은 `E-STORE-BROKEN`이다
- AC-1104.2: Given `load`, When 장부를 보내면, Then 바로 뒤에 그날 `outbox`(아직 안 보낸 칸, 없으면 빈 목록)를 보낸다
- AC-1104.3: Given `{type:'merge', ask, day, cells, closedAt, fixed}`, When `ask`가 정수이고 `day`가 지금 불러온 날이며 칸이 3,000개 이하·칸마다 맞는 모양·같은 칸 두 번 없음, `closedAt`이 null 또는 빈 글 아닌 글, `fixed`가 null 또는 `{late, fixed}`(종류 모양)이면, Then edit·close·reopen과 같은 줄(차례대로)에서 `mergeShared`를 하고 바뀌었을 때만 `store.save` 한 번 뒤 `ledger`를 보내며, 이어서 `{type:'merged', ask, day, taken}`과 `outbox`(`needFixed`면 `fixed` = 이 PC 고정값)를 보낸다. 틀리면 `{type:'error', op:'merge', ask, code:'E-BRIDGE-REJECTED'}`이고 PC 저장은 그대로다. 마감한 날에도 합친다
- AC-1104.4: Given `{type:'share-done', day, cells}`, When `day`가 지금 날이 아니면 아무것도 하지 않고, 지금 날이면, Then `ackShared`로 바뀐 때만 `store.save` 뒤 `outbox`를 보낸다
- AC-1104.5: Given `{type:'share-all', ask}`, When 앞에 들어온 일이 다 끝나면, Then 저장 없이 `{type:'outbox', ask, day, cells: outboxCells(local, true), fixed: 이 PC 고정값(없으면 null), held}`를 보낸다. 불러온 날이 없으면 `{type:'error', op:'share-all', ask, code:'E-BRIDGE-REJECTED'}`다
- AC-1104.6: Given `close`, When 저장되면, Then `closed`는 `{day, totals, late, fixed}`(fixed = 저장한 그날 고정값, 없으면 `{}`)다
- AC-1104.7: Given Worker가 화면에 보내는 것, When `outbox`·`merged`를 보면, Then 차트번호·칸 이름·고친 값·고정 예약 종류·늦은 마감·숫자(ask·taken·held)만 있고 이름·접수 시각·내원 구분·처방코드·비트 금액·예약 메모·진료의는 없다. 합치기·받음 저장이 실패하면 오류 번호만 보내고 메모리·PC 저장은 그 전 그대로다
- AC-1104.8: Given 마감한 날, When `edit`가 오면, Then 지금처럼 거절한다(`merge`·`share-done`·`share-all`은 받는다)

### REQ-1105: 화면 훅 — Worker 통로(`useSunapWorker`)와 서버 주고받기(`useSunapShare`)
- AC-1105.1: Given `useSunapWorker`, When `merge(input)`·`shareAll()`을 부르면, Then 새 ask를 실어 보내고 같은 ask의 `merged`(→ `{taken}`)·`outbox`(→ 보낼 칸)나 오류(→ `{code}`)로 풀린다. `shareDone(day, cells)`는 그대로 보낸다. ask 없는 `outbox`는 지금 날 것만 `outbox` 상태로 쥐고 날이 바뀌면 비운다. 새 일(merge·share-done·share-all)의 오류는 `error` 상태(오류 카드)에 넣지 않는다. `close()`는 `fixed`도 함께 준다
- AC-1105.2: Given `useSunapShare`, When 그 날 장부가 다 불러와질 때마다(날 열기·날 바꾸기·[비트에서 다시 불러오기]·설정 저장 뒤), Then 바로 `listSunapShare`·`loadSunapDay`를 읽어 `merge`하고 마감 줄을 화면에 넘긴다(`onServerDay` — 마감 줄이 있으면 merge 앞, 없으면 merge가 풀린 뒤. 마감·풀기가 다른 PC에서 왔을 때 '이 PC에는 마감으로 적혔지만 …' 띠가 잠깐도 뜨지 않게). 그 답의 `taken`이 `others`(알림 줄 N)이고 다음 불러오기 때 0으로 돌아간다. 장부가 그 날 것이 아니면 merge하지 않는다
- AC-1105.3: Given 장부를 보는 동안, When 30초가 지날 때마다(창이 가려져 있으면 건너뛰고 다시 보이면 바로), Then 같은 받기·합치기를 하되 `others`는 바꾸지 않는다. 받기가 진행 중이거나 `hold`(마감·풀기 중)면 새로 받지 않고, `hold`가 켜지기 전에 시작한 받기 답은 버린다. 비트는 다시 읽지 않는다
- AC-1105.4: Given 칸이나 고정값이 있는 `outbox`, When 받으면, Then 1초 안에 가장 새 `outbox`의 칸을 `saveSunapCells`로(고정값이 있으면 이어서 `saveSunapFixed`로) 보내고 되면 `shareDone(그 날, 보낸 칸)`을 부른다. 보내는 중에 새 `outbox`가 오면 끝난 뒤 한 번 더 보낸다. 고정값은 보낼 때까지 쥔다. 날을 바꿔도 앞 날 보내기는 끝까지 보낸다
- AC-1105.5: Given 상태, When 그리면, Then `status`는 보낼 칸을 기다리거나 보내는 중이면 `saving`, 보내기가 실패하면 `failed`(다음 보내기가 될 때까지 — 저절로 다시 보내는 동안에도 `failed`), 되면 `saved`, 서버에 그날 칸 줄이 없고 보낸 적도 없으면 `idle`이다. `savedAt`은 받기·보내기에서 본 `updated_at` 중 가장 늦은 때의 한국 시각 `HH:MM`이다. 날이 바뀌면 `idle`·null로 돌아간다
- AC-1105.6: Given [저장](`save()`), When 부르면, Then `status`가 `saving`이 되고 받기 → `merge` → `shareAll` → `saveSunapCells`(+`saveSunapFixed`) → `shareDone` 차례로 한 뒤 `saved`와 알림 `저장했어요. 병원의 다른 비트 PC에서도 보여요.`다. 하나라도 실패하면 `failed`이고 알림은 없다. 이미 저장 중이면 아무것도 하지 않는다
- AC-1105.7: Given 저절로 보낸 칸에 개인정보 모양 비고가 있었음(`held` > 0), When 보내기가 되면, Then 알림 `비고에 전화번호·주민번호 같은 글자가 있어 그 비고는 이 PC에만 저장했어요.`다
- AC-1105.8: Given 마감 전 맞추기(`sync()`), When 부르면, Then 기다리던 보내기를 바로 보내고 받기·합치기를 한 번 한다(`hold`와 상관없이, 답을 버리지 않음). 모두 되면 참, 하나라도 실패면 거짓이다

### REQ-1106: 화면 — 날짜 줄·자물쇠 줄·알림 줄 (시안)
- AC-1106.1: Given 마감 전 날의 장부, When 날짜 줄을 그리면, Then `비트에서 HH:MM 불러옴` · [비트에서 다시 불러오기] · [설정] · 상태 글(role=status) · [저장] · [마감하기] 차례다. 상태 글은 `saved`면 `고친 칸 저장됨 · {HH:MM}`, `saving`이면 `저장 중…`, `failed`면 빨강·진한 `서버에 저장 못 함`, `idle`이면 없다
- AC-1106.2: Given [저장], When 누르면, Then `save()`를 부르고 저장 중에는 단추가 `aria-busy`·`aria-disabled`(눌러도 아무것도 안 함)다. 장부가 아직 없거나 비트를 읽는 중이거나 마감·풀기 중이면 누를 수 없다. 알림은 화면 아래 가운데 짧은 알림(role=status)으로 뜬다
- AC-1106.3: Given 장부, When 자물쇠 줄을 그리면, Then `환자 이름은 이 PC에서 비트로만 읽고 서버에 올리지 않아요. 고친 칸은 고칠 때마다 차트번호와 함께 서버에 저장돼 병원의 다른 비트 PC에서도 보여요.`이고 `차트번호와 함께 서버에 저장돼`만 진한 글자다
- AC-1106.4: Given `status`가 `failed`인 마감 전 날, When 그리면, Then 자물쇠 줄 바로 아래에 role=alert 상자 `고친 칸을 서버에 저장하지 못했어요.`(빨강 진한 글자) + ` 이 PC에는 저장돼 있어요. 인터넷 연결을 확인하고 [저장]을 눌러 주세요.`가 있고, 저장이 되면 사라진다
- AC-1106.5: Given `others`가 1 이상, When 그리면, Then 실패 상자 다음(없으면 자물쇠 줄 바로 아래)에 파란 알림 줄 `다른 PC에서 고친 칸 {N}개를 함께 불러왔어요.`(진한 글자) + ` 노란 칸이 고친 칸이에요. 여기서 고쳐도 다른 PC에 그대로 보여요.`가 있고, 0이면 없다. '예약 종류 모름' 알림 줄은 그 뒤다
- AC-1106.6: Given 마감한 날(이 PC나 서버), When 날짜 줄을 그리면, Then 상태 글·[저장]·실패 상자가 없고 [마감 풀기]는 지금처럼 있다
- AC-1106.7: Given 서버 숫자 화면(도우미 없는 기기·옛 도우미·62일 넘은 날)과 관리자가 다른 의원을 보는 중, When 그리면, Then 지금 화면 그대로이고 `listSunapShare`·`saveSunapCells`·`saveSunapFixed`를 부르지 않는다

### REQ-1107: 마감·마감 풀기를 모든 PC에 같게
- AC-1107.1: Given 마감 전 날, When [마감하기]를 누르면, Then `sync()` → Worker `close` → `saveSunapFixed(그날, {late, fixed})` → `closeSunapDay` 차례다. `sync()`·`saveSunapFixed`·`closeSunapDay` 중 하나라도 실패하면 지금의 '마감 숫자를 서버에 올리지 못했어요' 상자를 보이고 뒤 차례는 하지 않는다. Worker가 거절하면 지금처럼 오류 카드다
- AC-1107.2: Given 다른 PC가 마감한 날을 이 PC가 열어 둠, When 다음 받기(30초 안)가 끝나면, Then 상태 칩이 `마감됨 · 시각`(늦으면 `늦은 마감 · …`)이 되고 장부·지출을 고칠 수 없으며 [저장]이 사라진다. 다음 예약은 그 PC가 굳힌 `fixed`로 보인다
- AC-1107.3: Given 다른 PC가 마감을 푼 날, When 다음 받기가 끝나면, Then 이 PC도 마감 전(상태 칩 `마감 전`, 고칠 수 있음)이 되고 `fixed`·`late`는 남는다. 이 PC 마감 숫자 올리기가 실패해 서버가 마감 전이면 이 PC도 마감 전으로 돌아가고 [마감하기]를 다시 누르면 된다
- AC-1107.4: Given [마감하기]·[마감 풀기]가 진행 중, When 30초 받기 때가 오면, Then 받지 않고, 그 전에 시작한 받기의 답은 합치지 않는다(마감 직후 옛 '마감 전' 답이 PC 마감을 풀지 않는다)

### REQ-1108: 문서 — ADR-062 · CLAUDE.md 예외 줄 · ARCHITECTURE 표
- AC-1108.1: Given `docs/ADR.md`, When 읽으면, Then design.md 11절 첫 묶음 글 그대로의 `### ADR-062: …`(제목·맥락·결정·대안·결과)이 한 번 있고, 그 앞 제목 번호는 모두 061보다 작고 뒤 제목 번호는 크다. 앞 ADR 글은 그대로다
- AC-1108.2: Given `CLAUDE.md`, When 아키텍처 규칙을 읽으면, Then `- 예외 (ADR-057)` 줄 바로 다음에 design.md 11절 둘째 묶음 글 그대로의 `- 예외 (ADR-062)` 줄 하나가 있고, CRITICAL 줄·다른 예외 줄은 그대로다(`src/googleLinkDocs.test.ts`·`src/revisitDocs.test.ts`의 예외 목록 끝에 `- 예외 (ADR-062)`만 더함)
- AC-1108.3: Given `docs/ARCHITECTURE.md` DB 표, When 읽으면, Then `sunap_settings` 줄 바로 다음에 design.md 12절 두 줄(`sunap_edits`·`sunap_fixed`)이 글자 그대로 한 번씩 있다
