# 요구사항: 청구메모 설정 저절로 만들기 (memo-auto)

> 기능 ID: `memo-auto` · 형식: 요구사항은 `### REQ-001: 제목`, 수용 기준은 `- AC-001.1: Given/When/Then`.
> 각 AC 는 테스트 하나 이상으로 검증되어야 하며, 테스트 이름에 AC ID 를 넣는다.

## 배경 / 목표
- 2026-12-10 사용자: "내가 지금 쓰는 것처럼 다른 병원들도 쓰게 하고 싶어.", "각 처방코드 각 차팅내역에 따라 설정되는 거지". 우리 의원은 몇 주 동안 손으로 병원 문구를 맞춰 직원이 메모를 거의 안 고친다. 다른 병원은 기본 문구로 나가 많이 고친다.
- 목표: (1) 처음 [자료 불러오기] 때 그 병원 지난 메모로 병원 문구를 만들어 **바로** 쓴다(사장님 확인 없음). (2) 불러올 때마다 '우리가 만든 메모 ↔ 비트에 최종으로 들어간 메모'를 견줘 같은 고침이 여러 번이면 설정을 바꾼다. (3) 고친 자리에서 [앞으로도 이렇게]/[이번만]. (4) 바뀐 것은 청구 탭 띠로 알리고 [되돌리기], 되돌린 것은 다시 배우지 않는다. (5) 사장님 관리자 화면에 병원마다 '이번 달 고친 메모'와 '저절로 바뀐 것'.
- 기준 문서: 설계 `docs/superpowers/specs/2026-12-10-memo-auto-setup-design.md`(승인, 6.10 결정 포함), 시안 `docs/mockups/memo-auto/index.html` · `notes.md`(승인 2026-12-10 "진행해"). 화면 글자는 시안 글자 그대로이고, 다른 점은 design.md '화면 글 · 시안과 다른 점(기본값)'에 적었다.
- 사용자 결정: 처음 설정은 확인 없이 바로 쓴다 · 습관이 청구 기준에 어긋나면 습관대로 쓰고 경고만 · 글 모양은 병원 전체, 처방 문구는 그 처방, 환자마다 다른 좌우 · 부위 · 레벨 값은 배우지 않음 · 직원끼리 다르게 고치면 원장님께 한 번 묻고 답 없으면 많이 쓴 쪽 · 사람이 고친 칸은 프로그램이 안 건드림 · 지난 메모가 거의 없으면 처음 질문으로.
- 실패로 보는 것(돌아가도 실패 — 시험으로 막는다): 저절로 만든 · 바꾼 설정 때문에 메모가 전보다 덜 맞음(11-29 33.5%→2.8%의 되풀이) · 새 칸 때문에 옛 화면 PC에서 메모가 막힘(`validatePhrases`가 모르는 칸을 거절 → `E-MEMO-NO-SETTINGS`) · 차트 글 · 환자 정보가 PC 밖으로 나감 · 원장님이 직접 고친 칸을 프로그램이 덮어씀 · 설정이 말없이 바뀜.
- 다른 판의 바뀜(이 기능이 바꾸는 지금 규칙):
  - CLAUDE.md '서버에는 집계 숫자만(청구는 건수 표의 숫자와 설정만, ADR-021)' → 이 기능만 예외(ADR-071): 새 표 `claim_memo_auto`에 칸 주인 · 바뀜 기록(무엇 · 전 · 뒤 틀 글) · 막은 열쇠 · 다음에 넣을 것 · 물음 · 잰 숫자 · 달마다 숫자를 둔다. 틀 글은 서로 다른 환자 2명 이상 · 진료 3번 이상에서 나온 것만이고 차트 원문 · 이름 · 차트번호 · 진료 날짜는 없다.
  - ADR-046 · ADR-070 '보는 중 쓰기는 정의자 함수 `admin_save_hospital_phrases` 하나' → `admin_save_memo_auto`(그 의원 병원 문구 + `claim_memo_auto` 몇 칸) 하나를 더한다. 관리자 목록 숫자는 정의자 함수 `admin_memo_auto_list`(숫자만)로 읽는다.
  - claim-memo-tune의 '후보 → 두 번째 같은 고침이면 학습'(REQ-9403 · REQ-9415)과 claim-learn 학습 띠 글은 **저절로 맞추기를 켠 병원에서만** 꺼지고 [앞으로도 이렇게]/[이번만] 띠로 바뀐다. 이미 있는 학습은 그대로 쓰고, 있는 후보는 90일 지나 저절로 사라진다. 끈 병원(우리 의원)은 지금과 똑같다.

## 요구사항

### REQ-10701: 칸 경로 · 칸 주인 · 견주는 글 · 증거 진료 (순수 함수)
- AC-10701.1: Given 병원 문구, When `valueAt(phrases, path)` · `setAt(phrases, path, value)`로 칸을 읽고 쓰면, Then 칸 경로는 JSON Pointer(RFC 6901 — 열쇠 안 `~`는 `~0`, `/`는 `~1`) 글이고 목록 칸의 한 줄은 `@열쇠`로 적는다: 학습은 `/learned/@{학습 번호}`, 차트 말 줄은 `/TPL/siteWords/@{대문자 코드를 차례대로 '+'로 이음}|{word}`. 없는 칸을 읽으면 '없음'(undefined)이고, '없음'을 쓰면 그 칸(목록이면 그 줄)을 지우며, 받은 설정은 고치지 않고 새 값을 준다. 값 견주기 `sameValue`는 열쇠를 정렬한 JSON(`canon`)으로 하고, `valueHash`는 `canon` 글의 FNV-1a 32비트 소문자 16진수 8자다(DB jsonb가 열쇠 차례를 바꿔도 같은 값). 학습 줄은 셈 칸(`used` · `miss` · `off` · `left`)을 뺀 값으로 견주고 해시한다.
- AC-10701.2: Given 병원 문구 · 칸 주인 기록 `origin` · 기본 문구 `neutralPhrases()`, When `ownerOf(phrases, origin, path)`를 물으면, Then `origin[path]`가 `{ who: 'hand' }`이면 `'hand'`, 아니면 지금 값이 기본 문구의 그 칸과 `sameValue`이면 `'blank'`(채울 수 있는 빈 칸), 아니면 `origin[path]`가 `{ who: 'auto', v }`이고 `v === valueHash(지금 값)`이면 `'auto'`, 그 밖(기본값과 다르고 프로그램이 쓴 값도 아님)은 `'hand'`다. 그래서 `origin`이 빈 병원(배포 때 이미 손본 물금 · 김해 등)은 기본값과 다른 칸과 이미 있는 학습 줄이 모두 `'hand'`다(설계 6.10-2).
- AC-10701.3: Given 두 메모 글, When `normMemo`로 바꿔 견주면, Then `\r\n` · `\r`은 `\n`, 탭은 빈칸, 줄마다 앞뒤 빈칸을 떼고 이어진 빈칸은 하나로, 빈 줄은 빼고 `\n`으로 이은 글이 같을 때만 '같음'이다. 글자 · 줄 차례 · 대소문자는 그대로 본다.
- AC-10701.4: Given 바뀜 기록 `changes`, When `touchedCodes(path, phrases)`와 `lastTouch(changes, codes)`를 구하면, Then `/CODEMAP/{코드}/…` · `/procedureDrugs/{코드}/…` · `/TPL/byProc/{코드}` · `/TPL/sideByCode/{코드}` · `/TPL/procedureTypes/{코드}`는 그 코드(대문자), `/learned/@번호`는 그 학습의 `when.codes`(비었으면 모든 코드), `/TPL/siteWords/@…`는 그 줄 `codes`, 그 밖 칸은 모든 코드에 닿는다. `lastTouch`는 그 코드들 가운데 하나에라도 닿는 바뀜(`edits`의 경로로 봄)의 `at`과 `undone` 날 가운데 가장 늦은 날이고 없으면 `null`이다.
- AC-10701.5: Given 이번 불러오기 진료(`ClaimMonth.visits`, 차트 글이 있는 약 30일), When `evidenceVisits(month, phrases, changes)`로 고르면, Then 비트 메모(`memosInBit`) 가운데 빈 글이 아닌 것이 정확히 하나이고 그 길이가 500자 미만(이력 메모는 500자에서 잘리므로 500자는 잘렸을 수 있음)이며, 그 진료 처방 코드에 닿는 `lastTouch`가 `null`이거나 진료 날이 그 날보다 늦은 진료만 증거다(그 전 진료는 옛 설정으로 만든 메모라 쓰지 않음, 설계 6.10-1). 결과 진료마다 비트 메모 한 글을 붙인다.

### REQ-10702: 재 보고 나아질 때만 바꾼다 (순수 함수, 설계 6.1)
- AC-10702.1: Given 증거 진료와 글 만들기 꼴 `AutoEngine`(`render(phrases) → Map<진료 번호, 우리 메모 글>` · `facts(phrases, 진료 번호) → 줄 정보`), When `measure(phrases, evidence, engine)`로 재면, Then `{ visits: 증거 수, same: normMemo가 비트 메모와 같은 수 }`다. 우리 메모 글은 엔진 글에 학습을 덧씌운 글이다(완료했거나 비트 메모가 있어도 덧씌운다 — 그때 화면에 나왔을 글).
- AC-10702.2: Given 바탕 설정과 차례가 정해진 후보 목록, When `gate`로 하나씩 재면, Then 후보를 바탕에 얹은 설정의 같음 수가 (가) 모든 증거에서 줄지 않고 (나) 그 후보가 닿지 않는 코드의 진료 묶음(시술 코드 모음이 같은 진료끼리)마다도 줄지 않을 때만 넣고, 넣으면 바탕을 그 설정으로 바꾼 뒤 다음 후보를 잰다. 늘거나 같으면 넣는다. 결과는 넣은 후보 · 뺀 후보 · 처음 같음 수 · 마지막 같음 수 · 마지막 설정이다.
- AC-10702.3: Given 후보를 얹은 설정이 지금 `validatePhrases`를 지나지 못하거나 `overLearnLimit`이 참이면, When 재면, Then 그 후보는 재지 않고 뺀다.
- AC-10702.4: Given 다수결로는 맞지만 다른 진료를 덜 맞게 하는 후보(지어낸 증거: 같은 고침 6번이지만 그 후보를 얹으면 지금 같음인 다른 시술 진료 4개가 다름이 됨 — 11-29 일), When `gate`, Then 그 후보는 넣지 않고 설정은 그대로다.
- AC-10702.5: Given `stop()`이 참을 주면, When `gate`가 다음 후보로 가려 할 때, Then 더 재지 않고 `stopped: true`만 준다(넣은 후보 · 설정을 주지 않는다 — 반만 만든 설정 없음). `gate`는 후보마다 한 번 쉬어(await) 다른 메시지가 들어올 틈을 준다.

### REQ-10703: 넣기 · 되돌리기 · 사람이 정한 칸 적기 · 물음 답 (순수 함수, 설계 6.5 · 6.10)
- AC-10703.1: Given 다음에 넣을 것 `pending`, When `applyPending(phrases, state, today)`, Then 바뀜 하나의 모든 칸 고침(`edits`)이 (가) 지금 값이 `before`와 `sameValue` (나) `ownerOf`가 `'hand'`가 아님 (다) `blockKey`가 `blocked`에 없음 — 셋을 다 맞을 때만 그 바뀜을 통째로 넣고, 하나라도 아니면 그 바뀜은 통째로 건너뛴다. 넣은 칸의 `origin`은 `{ who: 'auto', v: valueHash(after) }`, 바뀜 기록 맨 앞에 `{ ...그 바뀜, id, at: today, who: 'auto' }`을 더하고 `pending`은 비운다. 결과는 새 설정 · 새 state · 넣은 바뀜 · 건너뛴 수다.
- AC-10703.2: Given 바뀜 하나, When `revertChange(phrases, state, changeId, today)`, Then 그 바뀜의 칸마다 지금 값이 `after`와 `sameValue`일 때만 `before`로 되돌리고('없음'이면 칸을 지움), 그 바뀜에 `undone: today`, 고침마다 `blockKey`를 `blocked`에 더하고 그 칸의 `origin`을 지운다. 칸 하나라도 `after`와 다르면(그 뒤 사람이 고침) 아무것도 바꾸지 않고 `'changed'`다. 이미 되돌린 바뀜은 `'done'`이다. 처음 만든 묶음의 줄은 `before`가 기본값이라 기본 문구로 돌아간다.
- AC-10703.3: Given 칸 고침 하나, When `blockKey(edit)`, Then 학습 줄(`/learned/@…`)은 학습 글 칸(`kind` · `from` · `to` · `after` · `when`)만의 `valueHash`에 머리 `learn:`, 그 밖 칸은 `{경로}#{valueHash(after)}`다. 그래서 되돌린 학습과 글이 같은 새 후보는 번호가 달라도 막힌다.
- AC-10703.4: Given 사람이 저장하기 전 · 뒤 설정, When `noteHand(before, after, state, via, today)`, Then 값이 달라진 칸 경로(AC-10701.1 경로, 목록은 줄마다)마다 `origin[path] = { who: 'hand' }`이고, 바뀜 기록 맨 앞에 칸마다 한 줄씩 `{ who: 'hand', via, kind, what, before, after, edits: [그 칸] }`을 더한다(한 번에 20줄까지, 넘친 칸은 `origin`만 적는다). 셈 칸만 바뀐 것(학습의 `used` · `miss` · `off` · `left`, `learnWait`, `learnKinds`)은 적지 않는다.
- AC-10703.5: Given 물음 하나와 고른 쪽(`'a'` | `'b'`), When `answerAsk(phrases, state, askId, pick, today)`, Then 고른 쪽 칸 고침을 넣고(이미 그 값이면 그대로) 그 칸을 `'hand'`로, 고르지 않은 쪽 고침의 `blockKey`를 `blocked`에, 물음에 `answer` · `answered: today`를 적고, 값이 바뀐 칸이 있으면 `{ who: 'hand', via: 'ask' }` 바뀜 기록을 더한다. 이미 답한 물음은 `'done'`이다.
- AC-10703.6: Given 한도, When state를 고친 뒤 `tidyState`로 자르면, Then `changes`는 새것부터 200개, `blocked` 500개(새것부터), `pending` 50개, `asks`는 답 안 한 것 먼저 30개(답한 것은 30일 지나면 버림), `origin` 2,000칸(넘치면 `'auto'` 칸부터 버림 — `'hand'`는 버려도 AC-10701.2 셈이 대개 `'hand'`로 본다), `months`는 최근 13달만 남는다.

### REQ-10704: 처음 만들기 (순수 함수, 설계 6.2)
- AC-10704.1: Given 처음 만든 기록이 없는 병원의 불러오기 재료(이번 진료 · 12개월 이력 · 바탕 설정 · state · `since` · 오늘 · 금지어), When `buildFirst`를 부르면, Then 이력 가운데 빈 글이 아닌 메모가 든 진료 수(`memos`)가 30 미만이면 설정을 만들지 않고 `{ kind: 'few', memos }`다.
- AC-10704.2: Given 모양 후보, When 만들면, Then `since`(우리 프로그램이 메모를 넣기 시작한 날) 전 이력 메모가 30건 이상이면 그 메모만, 아니면 모든 이력 메모에 `readMemo`를 돌려 `READ_KEYS` 항목마다 값을 센다('mixed' · 못 찾음은 세지 않음). 이력 끝 날에서 석 달 안 메모의 표가 그 항목에 10개 이상이면 그것만, 아니면 모든 표로 다수결해 1등이 60% 이상일 때만 그 항목을 후보로 한다. 후보 설정은 `applyAnswers(바탕, { ...answersOf(바탕), [항목]: 1등 })`이고, 바뀐 칸이 하나라도 `'blank'`가 아니면 그 후보는 버린다.
- AC-10704.3: Given 증거 진료 가운데 시술 코드(CODEMAP `k: 'proc'`이고 `pendingReview`가 아닌 코드)가 하나뿐인 진료, When 처방 문구 후보를 만들면, Then 엔진 글과 비트 메모를 줄로 견줘(`diffLines`) 그 시술 줄(엔진 `lineFacts`의 codes가 `[그 코드]`)이 바뀐 것을 `toPattern` 틀 쌍(할 일 · from · to · after)으로 모으고, 같은 쌍이 환자 2명 이상 · 진료 3번 이상이며 그 코드 진료의 60% 이상이면 학습 줄 후보 `{ kind, from, to, after, when: { codes: [코드], regions: [], chartWords: [], withCodes: [], doctors: [], line: true }, on: true, left: 0, made: today }`를 만든다. 틀이 같고 좌우 · 부위 · 레벨 · 약 값만 다른 줄은 후보가 아니다. 처방 여럿인 진료는 재기(REQ-10702)에만 쓴다.
- AC-10704.4: Given AC-10704.3의 코드, When 진료의가 하나인 진료를 원장님마다 따로 세면, Then 그 원장님의 1등 쌍이 그 원장님 진료의 60% 이상(진료 3번 · 환자 2명 이상)이고 병원 전체 1등 쌍과 다르면 `when.doctors: [그 원장님 코드]`인 학습 줄 후보를 따로 만든다.
- AC-10704.5: Given 증거 진료, When 차트 말 후보를 만들면, Then 시술 코드 X 진료의 차트 글에 낱말 w(`chart.ts` `wordRe` 규칙, 1~30자)가 있고 비트 메모 X 줄의 `{부위}` 값이 한 부위 열쇠 s와 진료 3번 이상 · 그 w 진료의 80% 이상 짝이며 엔진 글의 그 줄 부위가 s가 아니거나 빈칸이면 차트 말 줄 후보 `{ codes: [X], word: w, site: s }`(`/TPL/siteWords/@X|w`)를 만든다. 같은 코드에서 w가 든 진료와 안 든 진료의 1등 쌍이 다르고 각각 60% 이상이면 `when.chartWords: [w]`인 학습 줄 후보를 만든다.
- AC-10704.6: Given 후보, When 거르면, Then (가) 후보 글(학습 `name` · `from` · `to` · `after` · `when.chartWords`, 차트 말 `word` · `text`)에 `personalTest(금지어)`가 참 (나) 환자 1명에게서만 나옴 (다) 연도 든 날짜 모양(memo-book AC-10501.1의 모양 목록) (라) `blockKey`가 `blocked`에 있음 (마) 바꾸는 칸이 `'hand'` (바) 켠 `'hand'` 학습과 `kind` · `from` · `when.codes`가 같음 — 하나라도 맞으면 버린다. 금지어는 불러온 진료 이름(2자 이상) · 차트번호(6자 이상, 앞 0을 뗀 글도)다.
- AC-10704.7: Given 거른 후보, When 재면, Then 모양 → 처방 문구(그 코드 진료 수가 많은 차례) → 원장님마다 → 차트 말 차례로 `gate`에 넣고, 넣은 것이 하나 이상이면 `{ kind: 'made', phrases, changes, origin, memos, visits, before, after }`(changes 줄마다 `group: 'first'`와 근거 수 `n` · `of` · `p`, 보이는 글 `kind` · `what` · `before` · `after` · `ex`, 칸 고침 `edits`), 없으면 `{ kind: 'none', memos, visits, before }`다. `stop`이면 `{ kind: 'stopped' }`이다.
- AC-10704.8: Given 지어낸 병원 셋(기본 문구 병원 · 손본 병원 · 학습이 있는 병원), When `buildFirst`가 만든 `phrases`를, Then 지금 `validatePhrases`가 통과시키고, 최상위 · `TPL` · `CODEMAP` 줄 · `memoRules` · 학습 줄 · 차트 말 줄에 지금 검사가 아는 열쇠만 있으며, `'hand'` 칸 값은 한 글자도 바뀌지 않는다.

### REQ-10705: 매번 다듬기 · 물음 (순수 함수, 설계 6.3 · 6.10)
- AC-10705.1: Given 증거 진료, When `tuneLoad`로 보면, Then 진료마다 우리 메모와 비트 메모가 `normMemo`로 같으면 '같음'으로만 세고(그대로 넣은 것은 고침 증거가 아님), 다르면 줄로 견줘 (가) 모양만(`styleChange`가 모양 칸 바꿈을 찾음) (나) 그 시술 줄 틀(toPattern 쌍이 다름) (다) 값만(toPattern이 같음 — 배우지 않음)으로 가른다.
- AC-10705.2: Given 같은 고침(처방 문구는 같은 코드 · 같은 쌍, 모양은 같은 칸 · 같은 값), When 세면, Then 진료 3번 이상 · 환자 2명 이상이고 그 자리(처방 문구는 그 코드, 모양은 그 모양 글이 나오는 진료)를 고친 진료의 70% 이상이면 후보다. 후보는 AC-10704.6처럼 거른 뒤 `gate`를 지나야 `pending`에 든다. 근거 수는 `n`(그 고침 진료 수) · `of`(그 자리 진료 수) · `p`(환자 수), 모양은 `k`(처방 가짓수)도 단다.
- AC-10705.3: Given 후보가 `'hand'` 칸을 바꾸거나 켠 `'hand'` 학습과 부딪으면, When 다듬으면, Then 바꾸지 않고 물음 `{ kind: 'hand', a: 지금 설정 글, b: 직원 고침 글, n, of }`을 만든다(설계 6.10-2).
- AC-10705.4: Given 같은 자리(같은 코드 · 같은 from, 또는 같은 모양 칸)를 서로 다르게 고친 두 고침이 둘 다 그 자리를 고친 진료의 30% 이상, When 다듬으면, Then 물음 `{ kind: 'split', a: 많은 쪽, b: 적은 쪽 }`을 만들고 많은 쪽은 AC-10705.2 규칙대로 후보가 된다(답 전엔 많은 쪽). 물음 보이는 글은 두 고침이 다른 곳의 글(앞뒤 같은 낱말을 뗀 것, 30자까지)이다.
- AC-10705.5: Given 지금 state의 물음, When 새 물음을 만들면, Then 답 안 한 물음과 열쇠가 같으면 수만 새로 하고 새로 만들지 않으며, 답한 물음 · 막은 열쇠와 같은 물음은 다시 만들지 않는다.
- AC-10705.6: Given 값만 고친 줄, When 차트 말 짝이 AC-10704.5 규칙에 맞으면, Then 차트 말 줄 후보가 된다(그 밖 값만 고친 줄은 배우지 않는다).
- AC-10705.7: Given 다듬기 결과, When 돌려주면, Then `{ pending, asks, eval: { at, from, to, visits, same }, months, warns }`이고 months는 증거 진료를 진료 달마다 `{ v: 증거 수, e: 다름 수 }`(지금 설정으로 잼)로 센 것이다. `on`이 거짓이면 pending · asks · warns는 빈 목록이고 eval · months만 센다.

### REQ-10706: 청구 기준 경고 (순수 함수, 설계 6.6)
- AC-10706.1: Given `MEMO_MUSTS` 목록, When 시험이 `src/lib/precheck/data/rules.json`을 읽으면, Then 줄마다 `ruleId`가 그 파일에 있는 규칙이고 그 규칙 종류가 `documentation`이며, 줄은 `{ ruleId, target, need, match, test }`(match = 약 역할 또는 rules.json `code_groups` 이름으로 그 처방을 고르는 법, test = 그 처방 메모에 있어야 하는 글 모양 정규식)다. 연골주사 K-L 등급(HY-11), 신경차단술 실시 부위 · 좌우(LA-21) 두 줄은 꼭 있다.
- AC-10706.2: Given 증거 진료 가운데 그 줄 `match`에 맞는 처방이 든 진료가 3번 이상이고 지금 설정으로 만든 우리 메모의 절반 미만에 `test`가 맞으면, When `memoWarns`, Then 경고 `{ ruleId, title(규칙 이름), target, need, code, n, k }`(n · k = 12개월 이력에서 그 코드 진료 메모 수 · test가 맞는 수)를 준다. 메모 · 설정은 바꾸지 않는다(사용자 결정).

### REQ-10707: Worker 잇기
- AC-10707.1: Given 불러오기가 끝난 Worker, When 화면이 `{ type: 'memoAutoBuild', ask, load, phrases, state, since, today }`를 보내면, Then 그 load가 마지막 불러오기이고 표가 읽히면 `buildFirst`를 돌려 `{ type: 'memoAutoBuild', ask, load, ok: true, result }`를 답한다. load가 다르거나 · 표를 못 읽거나 · 60초가 넘거나 · 그 사이 새 `loadStart`가 오거나 · 오류가 나면 `ok: false`만 답한다(오류 글은 환자 글자를 담을 수 있어 싣지 않음).
- AC-10707.2: Given 첫 점검이 성공한 load, When 화면이 `{ type: 'memoAutoTune', ask, load, phrases, state, on, today }`를 보내면, Then `tuneLoad` · `memoWarns`를 돌려 `{ type: 'memoAutoTune', ask, load, ok: true, result }`를 답하고(30초 넘으면 `ok: false`), 점검 답(`check`) · 지난 메모 장(`memoBook`)은 그 앞에 이미 갔다.
- AC-10707.3: Given `{ type: 'memoAutoOn', on: true }`를 받은 Worker, When `editMemo`(via가 'hole' · 'first'가 아님)로 학습할 줄이 있는 고침을 받으면, Then `learnAuto`에 `seen`(후보)을 싣지 않고 `ask`(지금 [앞으로도 이렇게]를 누르면 학습할 줄, 번호 · 날짜 없음)를 싣는다. 이미 있는 학습의 `misses` · `reverted`, 모양 고침 `style`, `personal`, `lines`는 지금처럼 싣는다. `on: false`를 받았거나 받은 적이 없으면 지금과 똑같다(후보 → 학습).
- AC-10707.4: Given 값만 고친 줄이 있는 고침, When `learnAuto`를 보내면, Then `valueKinds`에 그 줄들이 다른 칸 종류(`'좌우'` · `'부위'` · `'레벨'` · `'약'`, 나온 차례, 겹침 없음)를 싣는다.

### REQ-10708: 저장소 (`lib/storage`)
- AC-10708.1: Given `claim_memo_auto` 한 줄, When `readMemoAuto(sb)`, Then `checkMemoAuto`(정해 둔 열쇠만 · 글 0~300자 · 수는 0 이상 정수 · 날짜 `YYYY-MM-DD` · 한도 AC-10703.6 · 글마다 `personalHit(글, [])` 거짓)를 지난 줄은 같은 모양 새 객체, 줄이 없으면 `null`, 모양이 틀리면 `'broken'`이다. 읽기 오류는 던진다. `readFirstEntered(sb)`는 `claim_day_counts`에서 `entered > 0`인 가장 이른 `visit_date`(없으면 `null`)다.
- AC-10708.2: Given 처음 만들기 결과 `made`, When `saveFirstBuild(sb, { readAt, result, state, today })`, Then 병원 문구 줄의 `updated_at`이 읽은 때(`readAt`)와 같을 때만 `phrases`를 쓰고(줄이 없으면 새 줄), 그다음 `claim_memo_auto`에 바뀜 기록 · 칸 주인 · `last_eval.first: { at, memos, made, visits, before, after }`를 쓴다. `updated_at`이 다르면 아무것도 쓰지 않고 `'changed'`, 쓰기 실패는 `'failed'`다. `few` · `none`이면 병원 문구는 쓰지 않고 `last_eval`의 `few: memos` 또는 `first`(made 0)만 고친다(`last_eval`이 없으면 숫자 칸 0 · 기간 두 끝은 오늘로 새로 만든다). `made` · `none`을 쓸 때는 `few`를 지운다.
- AC-10708.3: Given `pending`이 있는 줄, When `applyPendingNow(sb, today)`, Then 병원 문구와 줄을 다시 읽어 `applyPending`을 하고, 넣은 것이 있으면 `updated_at`이 읽은 때와 같을 때만 `phrases`를 쓴 뒤 줄(바뀜 기록 · 칸 주인 · 빈 pending)을 쓴다. `updated_at`이 바뀌었으면 한 번만 다시 읽어 다시 한다. 결과는 `{ phrases, applied }` 또는 `'failed'`(병원 문구 · pending 그대로 — 다음 불러오기에 다시)다.
- AC-10708.4: Given 다듬기 결과, When `saveTune(sb, result)`, Then 줄을 다시 읽어 `pending`(새 결과로 바꿈) · `asks`(AC-10705.5로 합침) · `last_eval`(at · from · to · visits · same · warns를 바꾸고 first · few는 그대로) · `months`(결과의 달만 덮어씀)를 쓰고 `phrases`는 쓰지 않는다.
- AC-10708.5: Given 자기 의원(보는 중 아님), When `revertMemoAuto` · `answerMemoAsk` · `setMemoAutoOn` · `markMemoAutoSeen`을 부르면, Then 병원 문구 · 줄을 다시 읽어 순수 함수(REQ-10703)로 고친 뒤 표에 바로 쓴다. 끄기(`setMemoAutoOn(false)`)는 `pending`을 비운다. 관리자가 보는 중이면 같은 계산 뒤 `rpc('admin_save_memo_auto', { p_phrases, p_auto })` 한 번으로 쓰고 `markMemoAutoSeen`은 하지 않는다. 실패는 `MemoAutoError`(`E-MEMO-AUTO-FAILED`)를 던진다.
- AC-10708.6: Given 사람이 병원 문구를 바꾸는 저장 — 설정 [저장](`writeHospitalSettings`에 `before`를 넘김) · 관리자 [저장](`adminSavePhrases`에 `before`) · 처음 질문(`startHospitalSettings`) · 학습 창 [저장]과 [앞으로도 이렇게](`saveLearned`) · 처음 학습 [고치기](`saveLearnEdit`의 바로 학습) · [모든 메모에](`applyStyleChange`) · 약 [앞으로도](`saveDrugChoice`) · 학습 되돌리기(`revertLearned` · `undoLearnEdit`), When 병원 문구 쓰기가 성공하면, Then 그 뒤에 `noteHand`(via는 design.md 8-3 표)로 줄을 고쳐 쓴다. 이 쓰기가 실패해도 원래 저장은 성공이고 화면에 알리지 않는다. 셈 저장(`tickLearned` · `noteLearnDone` · `dropLearnWaits` · `addLearnKinds`)은 적지 않는다.
- AC-10708.7: Given 관리자, When `readMemoAutoList(sb)`, Then `rpc('admin_memo_auto_list')` 답을 병원 id → `{ on, lastEval, month: { v, e } | null, autoMonth, undoneMonth, asksOpen }`로 바꾼다(이번 달은 한국 날짜). 모양이 틀린 줄은 버린다. 오류는 던진다.
- AC-10708.8: Given 쓰려는 줄의 글(바뀜 · 물음 · 경고의 보이는 글, 학습 글), When 쓰기 전에, Then `personalHit(글, [])`이 참인 바뀜 · 물음은 빼고 쓴다(Worker가 이미 거른 것을 한 번 더).

### REQ-10709: DB — `claim_memo_auto` 표 · 관리자 함수 둘
- AC-10709.1: Given migration `20261210100000_memo_auto.sql`, When 지금 모든 migration 뒤에 돌리면, Then 표 `claim_memo_auto`(`hospital_id` 기본 `my_hospital_id()` 기본 열쇠 · `auto_on` 참거짓 기본 참 · `origin` 객체 · `changes` · `blocked` · `pending` · `asks` 배열 · `last_eval` 객체 또는 null · `months` 객체 · 일곱 jsonb 글 바이트 합 1,000,000 이하 · `updated_at` 트리거)가 RLS 켜짐 · PUBLIC · anon 권한 없음 · authenticated는 읽기와 여덟 칸(`auto_on`·`origin`·`changes`·`blocked`·`pending`·`asks`·`last_eval`·`months`) 넣기 · 고치기만(지우기 없음)이고, 승인된 원장은 자기 병원 줄만 읽고 쓴다. 데스크 · 다른 병원은 0줄이고 쓰지 못한다. 두 번 돌려도 깨지지 않고 있던 줄은 그대로다.
- AC-10709.2: Given 주 관리자(`admins.is_owner`)의 병원, When migration을 돌리면, Then 그 병원 줄이 `auto_on = false`로 생긴다(이미 줄이 있으면 그대로 — 원장님이 켠 값을 덮지 않음).
- AC-10709.3: Given 관리자가 그 의원을 보는 중(보기 열쇠 유효), When `claim_memo_auto`를 읽으면, Then 그 의원 줄만 나오고 넣기 · 고치기는 막힌다. 보지 않을 때 관리자는 자기 병원 줄만이다.
- AC-10709.4: Given 정의자 함수 `admin_save_memo_auto(p_phrases jsonb, p_auto jsonb)`, When 관리자가 보는 중에 부르면, Then `p_phrases`가 객체면 그 의원 `claim_hospital_settings.phrases`만(없으면 새 줄), `p_auto`의 칸(`auto_on` · `origin` · `changes` · `blocked` · `pending` · `asks`만)만 그 의원 `claim_memo_auto`에 넣거나 고친다. 관리자가 아니거나 보는 중이 아니면 42501, `p_phrases`가 null도 객체도 아니거나 `p_auto`가 객체가 아니거나 모르는 열쇠 · 틀린 jsonb 종류가 있으면 22023이고 아무것도 쓰지 않는다. PUBLIC · anon은 실행하지 못한다.
- AC-10709.5: Given 정의자 함수 `admin_memo_auto_list()`, When 관리자가 부르면, Then 승인된 병원 가운데 줄이 있는 병원마다 `hospital_id` · `auto_on` · `last_eval` · `months` · `auto_month`(이번 한국 달에 `who = 'auto'`인 바뀜 수) · `undone_month`(이번 달 되돌린 수) · `asks_open`(답 안 한 물음 수)만 준다(바뀜 글은 주지 않음). 관리자가 아니면 42501이다.
- AC-10709.6: Given 브라우저 보기 거르기, When 보는 중에 `admin_save_memo_auto`를 부르면, Then 막지 않는다(`VIEW_READ_RPCS`). 다른 쓰기는 지금처럼 막는다.

### REQ-10710: 문서 — 예외 기록
- AC-10710.1: Given 문서, When 보면, Then docs/ADR.md에 ADR-071(design.md 12절 제목 그대로)과 ADR-021 · ADR-046 끝의 '바뀜(ADR-071)' 줄, CLAUDE.md 아키텍처 규칙 끝(ADR-070 줄 뒤)에 design.md 12절의 '예외 (ADR-071)' 한 줄, docs/ARCHITECTURE.md DB 표 목록에 `claim_memo_auto` 줄(+ `admin_save_memo_auto` · `admin_memo_auto_list`), plan.md 2-1 관리자 보기 줄 끝에 design.md 12절의 덧붙임 글이 있다.

### REQ-10711: 청구 탭 — 불러오기 차례와 띠 (화면)
- AC-10711.1: Given 원장 계정(데스크 아님 · 보는 중 아님)이고 저절로 맞추기가 켜진 병원(줄 없음 = 켬), When [자료 불러오기]가 비트 읽기를 마치면, Then 차례는 줄 읽기 → `memoAutoOn` 보냄 → `pending`이 있으면 `applyPendingNow` → 처음 만든 기록이 없으면 진행 상태에 '지난 메모로 이 병원 쓰는 법 익히기'를 보이고 `readFirstEntered` → `memoAutoBuild` → `made`면 `saveFirstBuild` → **새 설정으로** 점검(`check`) → 점검 성공 뒤 `memoAutoTune` → `saveTune`이다. 메모 확인 화면에 기본 문구 글이 먼저 보였다가 바뀌지 않는다(설계 6.2 6-1).
- AC-10711.2: Given 처음 만들기가 `ok: false` · `stopped` · 저장 실패 · 줄 읽기 실패, When 불러오기를 잇면, Then 지금 설정(없으면 기본 문구)으로 점검하고 띠를 보이지 않으며 다음 불러오기에 다시 한다. `saveFirstBuild`가 `'changed'`면 설정을 다시 읽어 한 번만 다시 만든다.
- AC-10711.3: Given 저절로 맞추기가 꺼진 병원(우리 의원), When 불러오면, Then `memoAutoOn { on: false }` · pending 넣기 없음 · 처음 만들기 없음이고 점검 뒤 `memoAutoTune { on: false }`(숫자만) → `saveTune`이다. 띠는 없다. 데스크 계정 · 보는 중이면 아무것도 하지 않는다.
- AC-10711.4: Given 이번 불러오기에 처음 만든 것(또는 아직 안 본 처음 만든 묶음), When 메모 확인 단계를 보면, Then 단계 표시 아래 · 도구 줄 위에 띠 '지난 메모 {memos}건으로 이 병원 메모 설정을 만들었어요. 이번 기간 메모의 {after%}%가 그대로 나와요(전에는 {before%}%).' [바뀐 것 보기] [닫기]이고, [바뀐 것 보기]는 4줄(무엇 · 전 → 뒤 · 근거 · [되돌리기])과 끝 줄 '그 밖에 {나머지}개를 더 만들었어요. 모두 보기: 설정 › 병원 문구 › 저절로 바뀐 것 · 되돌리면 기본 문구로 돌아가고, 다시 배우지 않아요.'를 펼치며 단추 글은 [접기]가 된다. [닫기]는 그 묶음을 본 것으로 적고 '띠를 닫았어요. 바뀐 것은 설정 › 병원 문구 › 저절로 바뀐 것에서 다시 볼 수 있어요.'를 보인다.
- AC-10711.5: Given 처음 만들기가 `few`이고 병원 문구가 기본값뿐, When 메모 확인 단계를 보면, Then 띠 '지난 메모가 적어({memos}건) 설정을 만들지 못했어요. 처음 질문으로 맞춰 주세요.' · 작은 글 '지금 메모는 기본 문구로 만들었어요. 메모 든 진료가 30건 넘게 모이면 다음 불러오기 때 다시 만들어 봐요.' · [처음 질문 하기](`/settings/first-run`)이고 [닫기]가 없다. 이 띠가 있으면 지금의 '아직 우리 병원 문구가 없어 기본 문구로 만들었어요…' 띠는 보이지 않는다.
- AC-10711.6: Given 아직 안 본 저절로 바뀜(처음 만든 묶음 밖), When 메모 확인 단계를 보면, Then 띠 '이번 불러오기부터 메모 설정 {n}개가 바뀌었어요. 직원이 여러 번 똑같이 고친 것을 넣었어요. 넣어서 그대로 나오는 메모가 줄지 않을 때만 넣어요.' [바뀐 것 보기]/[접기] [닫기], 펼친 줄마다 무엇(작은 글 종류 + 굵은 이름) · '전' · '뒤' 틀 글(`{…}` 칸은 파란 글자) · '예: …' · 근거 '진료 {of}번 중 {n}번 이렇게 고침' + 작은 글 '환자 {p}명'(모양은 '환자 {p}명 · 처방 {k}가지') · [되돌리기], 끝 줄 '되돌리면 바로 전 글로 돌아가고, 그 고침은 다시 배우지 않아요. 지난 기록은 설정 › 병원 문구 › 저절로 바뀐 것에 있어요.'다. [되돌리기]가 되면 그 줄은 '되돌렸어요' · '다시 배우지 않아요'와 뒤 글 줄 그음이 되고 화면은 다시 점검한다. 되돌리기가 `'changed'`면 '그 뒤에 이 칸을 고쳐서 되돌리지 않았어요.', 실패면 `E-MEMO-AUTO-FAILED` 오류 카드다.
- AC-10711.7: Given 답 안 한 물음, When 메모 확인 단계를 보면, Then 띠 '메모 설정을 정해 주세요 · 물음 {n}개'(다 답하면 ' · 다 정했어요') · 작은 글 '답하기 전에도 메모는 만들어져요. 이 띠는 정할 때까지 남아요.'이고 닫기가 없다. 줄마다 종류 · 이름 · 물음 글(split: '직원마다 다르게 써요: ‘{a}’ {a.n}번 / ‘{b}’ {b.n}번 — 하나로 정해 주세요' + 작은 글 '정하기 전엔 많이 쓴 쪽으로 써요.', 단추 [{a}로/으로] [{b}로/으로] / hand: '설정은 ‘{a}’인데 직원은 ‘{b}’로/으로 고쳐요(진료 {of}번 중 {n}번)' + '원장님이 직접 정한 문구라 저절로 바꾸지 않았어요.', 단추 [고친 대로 바꾸기] [그대로]) — 단추는 둘 다 보조 단추다. 답하면 그 줄이 '정했어요' + ('‘{고른 글}’로/으로 써요' | '‘{b}’로/으로 바꿨어요' | '지금 설정 그대로 둬요') + '. 다음 환자 메모부터 이렇게 나와요.'가 되고 화면은 다시 점검한다.
- AC-10711.8: Given 경고(`last_eval.warns`), When 메모 확인 단계를 보면, Then 경고마다 주황 띠(! 기호) '이 병원 {target} 메모엔 {need}이/가 없어요. 심사 때 물을 수 있어요. 메모는 병원에서 써 온 대로 둬요.' · 작은 글 '근거: 점검 규칙 ‘{title}’ · 지난 {code} 메모 {n}건 중 {k}건에 있어요.' · [설정 열기](`/settings?ptab=auto`)다.
- AC-10711.9: Given 띠가 여럿, When 그리면, Then 차례는 물음 → 경고 → 바뀐 것 → 처음 만듦이고(적음 띠는 처음 만듦 자리), 알림 · 물음은 파랑, 경고만 주황이며 색과 함께 늘 글 · 기호가 있다.

### REQ-10712: 고친 자리 단추 (화면, 설계 6.4)
- AC-10712.1: Given 저절로 맞추기를 켠 병원에서 `learnAuto`에 `ask`가 있으면, When 그 진료 상세를 보면, Then 학습 띠 자리에 파란 줄 '고친 대로 앞으로도 쓸까요?' + [앞으로도 이렇게](주 단추) [이번만], 그 아래 줄 보기(바꿈은 '바꿈: {옛 줄} → {새 줄}', 더함 '더함: {새 줄}', 뺌 '뺌: {옛 줄}'), 작은 글 '안 누르면, 같은 고침이 여러 번 모일 때 저절로 반영돼요.'가 보인다. 후보 띠(`WAITING_TEXT` '고친 줄을 적어 두었어요. …') · 학습함 띠(`LEARNED_TEXT`) · 꺼짐 회색 띠(`AUTO_OFF_TEXT`)는 보이지 않는다.
- AC-10712.2: Given 그 띠, When [앞으로도 이렇게]를 누르면, Then `saveLearned({ add: ask })`로 바로 학습하고(사람 적기는 저장소가 함, AC-10708.6) 초록 글 '앞으로 이렇게 써요. 다음 환자 메모부터 바뀌어요. 설정 › 병원 문구 › 저절로 바뀐 것에서 되돌릴 수 있어요.'를 보이며 새 학습을 Worker에 넘긴다(지금 학습 저장 뒤 길과 같음). 실패는 지금처럼 `E-LEARN-SAVE` · `E-LEARN-PERSONAL` 카드와 [다시 저장]이다.
- AC-10712.3: Given 그 띠, When [이번만]을 누르면, Then 아무것도 더 저장하지 않고 회색 글 '이번 고침만 저장했어요. 같은 고침이 여러 번 모이면 그때 반영돼요.'를 보인다.
- AC-10712.4: Given `valueKinds`가 있는 고침, When 상세를 보면, Then 단추 없이 회색 글 '이 환자만 다른 {종류들}{라|이라} 배우지 않아요.'(종류는 '·'로 잇고, 마지막이 받침 있으면 '이라' 없으면 '라': 좌우라 · 부위라 · 레벨이라 · 약이라)가 보인다. `ask`가 없고 `valueKinds`만 있으면 이 줄만 보인다.
- AC-10712.5: Given 이미 있는 학습의 잇달아 고침 · 되돌림으로 끈 학습, When `learnAuto`에 `misses` · `reverted`가 있으면, Then 지금처럼 저장하고 지금 글('‘{이름}’ 학습은 두 번 잇달아 고쳐져서 껐어요…')을 보인다. 저절로 맞추기가 꺼진 병원은 학습 띠 전체가 지금과 똑같다.

### REQ-10713: 설정 → 병원 문구 [저절로 바뀐 것] (화면)
- AC-10713.1: Given 병원 문구, When 묶음 단추를 보면, Then '지난 메모' 뒤 마지막에 '저절로 바뀐 것'이 있고 안 본 바뀜이 있으면 주황 칩 '새 {n}'을 붙인다. `/settings?ptab=auto`로 바로 열린다.
- AC-10713.2: Given [저절로 바뀐 것], When 열면, Then 첫 칸에 굵은 '메모 설정 저절로 맞추기' · 설명 '청구 탭 [자료 불러오기] 때 비트에 들어간 메모와 우리 메모를 견줘, 직원이 여러 번 똑같이 고친 것을 병원 문구에 넣어요. 넣어서 그대로 나오는 메모가 줄어들면 넣지 않아요. 원장님이 직접 정한 칸은 바꾸지 않고 청구 탭에서 물어봐요.' · 작은 글 '이 탭의 켜고 끄기와 [되돌리기]는 누르면 바로 저장돼요.'(끔이면 뒤에 ' 꺼 두면 지금 설정은 그대로 두고, 더 바꾸지 않아요. 고친 자리 [앞으로도 이렇게] 단추도 숨어요.') · 스위치(`role="switch"`, '켜짐'/'꺼짐')가 있고, 스위치는 누르면 바로 `setMemoAutoOn`이다(줄이 없으면 새 줄).
- AC-10713.3: Given `last_eval`이 있으면, When 열면, Then '마지막으로 잰 것' 칸에 '{M월 D일} 불러오기: 진료 {visits}번 중 {same}번({pct}%) 그대로 나옴', 막대(`role="img"`, 이름 '그대로 나온 메모 {pct}%, 처음 만들기 전 {b}%'), 막대 아래 '0%' · '세로 줄 = 처음 만들기 전 {b}%' · '100%'(처음 만든 기록이 없으면 세로 줄 · 그 글 없음), 표 '이번 달 고친 메모' → '{p}% · 진료 {v}번 중 {e}번'(이번 달 숫자가 없으면 '—'), '잰 진료' → '최근 {일수}일 ({M/D} ~ {M/D})', '그대로 나옴이란' → '비트에 들어간 메모가 우리 메모와 같은 진료예요(줄 끝 빈칸·빈 줄은 안 봐요).'가 있다. % 숫자는 버림이다(63/236 → 26). `last_eval`이 없으면 '아직 잰 것이 없어요. 청구 탭에서 [자료 불러오기]를 하면 재요.'다.
- AC-10713.4: Given 답 안 한 물음 · 경고, When 열면, Then '살펴볼 것' + 주황 칩 '{수}' 아래 물음 줄(AC-10711.7과 같은 글 · 단추)과 경고 줄(종류 '청구 기준 경고', 이름은 경고 기호 + '{need} 없음', AC-10711.8 글, 단추 [시술별 문구와 약에서 고치기] → '시술별 문구와 약' 묶음)이 있다. 둘 다 없으면 이 칸이 없다.
- AC-10713.5: Given 바뀜 기록, When 열면, Then '바뀐 것' · 작은 글 '최근 200개까지 보여요' · 골라 보기 단추 묶음(이름 '누가 바꿨나로 골라 보기', '모두' · '저절로' · '사람' · '되돌린 것', 누른 것 `aria-pressed`) · 표(머리 '날짜' · '무엇' · '전' · '뒤' · '근거' · '누가' · '되돌리기')가 있고, 줄은 새것부터 날짜 'MM/DD' · 작은 종류 + 이름 · 전 · 뒤(`{…}` 칸은 파란 글자) · 근거(+ 작은 글) · '저절로' 또는 '사람'(+ 작은 글 '이 칸은 저절로 안 바꿈') · [되돌리기] 또는 '되돌림 {MM/DD}' + '다시 안 배움'(뒤 글 줄 그음)이다. 처음 만든 묶음은 한 줄 '{MM/DD}' · '처음 만듦 · 지난 메모 {memos}건으로 설정 {made}개를 만들었어요 · 그대로 나온 메모 {b}% → {a}%' · [{made}개 보기]/[접기](펼치면 그 줄들)이고 '모두' · '저절로'에서만 보인다. 맞는 줄이 없으면 '이 조건에 맞는 바뀐 것이 없어요.', 표 아래 작은 글 '저절로 = 직원 고침을 보고 프로그램이 바꿈 · 사람 = 고친 자리 [앞으로도 이렇게]·물음 답·설정 [저장]으로 바꿈. 사람이 바꾼 칸은 프로그램이 다시 바꾸지 않아요. 되돌린 것은 다시 배우지 않아요.'가 있다.
- AC-10713.6: Given 이 묶음의 [되돌리기] · 물음 단추, When 누르면, Then [저장]을 기다리지 않고 바로 `revertMemoAuto` · `answerMemoAsk`로 쓰고 그 줄만 바뀐다(AC-10711.6 · .7과 같은 글). 병원 문구 칸 값도 새로 읽은 값으로 바꾼다(아직 저장 안 한 다른 칸 고침은 그대로 둔다).
- AC-10713.7: Given 자기 의원이 이 묶음을 열면, When 안 본 바뀜이 있으면, Then `markMemoAutoSeen`으로 본 것으로 적고 칩이 사라진다. 관리자가 보는 중이면 적지 않고, [되돌리기] · 물음 단추 · 스위치는 보이며 `admin_save_memo_auto`로 쓴다(맨 위 안내는 memo-book 안내 그대로). 읽기 실패면 `E-MEMO-AUTO-FAILED` 오류 카드와 [다시 불러오기]다.
- AC-10713.8: Given 병원 문구 [저장](자기 의원 · 보는 중), When 저장이 성공하면, Then 저장 전 설정을 `before`로 넘겨 사람이 정한 칸을 적는다(AC-10708.6). 화면 글 · 순서는 지금 그대로다.

### REQ-10714: 관리자 가입 승인 › 승인 탭 칸 (화면, 설계 6.7)
- AC-10714.1: Given 승인 탭, When 표를 그리면, Then 동작 칸 앞에 '메모 설정 상태' · '이번 달 고친 메모' · '저절로 바뀐 것' 세 칸이 더해진다(다른 칸 · 차례는 그대로, 좁으면 표만 옆으로 밀림). 상태 칸은 칩 없이 글: 줄 없음 · `last_eval` 없음 '아직 안 불러옴' / 끔 '꺼 둠 · 손으로 맞춤' / 처음 만든 기록 없이 `few` '메모 적음 · 처음 질문 기다림' + 작은 글 '지난 메모 {few}건' / 그 밖 '저절로 맞추는 중' + 작은 글(물음 · 경고가 있으면 '물음 {n}개' · '경고 {n}개'를 ' · '로, 없고 이번 달에 처음 만들었으면 '{MM/DD} 처음 만듦').
- AC-10714.2: Given 이번 달 숫자, When 그리면, Then '이번 달 고친 메모'는 '{p}%'(버림) + 작은 글 '진료 {v}번 중 {e}번'이고 30% 이상이면 주황 바탕 + '! {p}%', 숫자가 없으면 '—'다. '저절로 바뀐 것'은 '{autoMonth}개' + 작은 글(되돌림이 있으면 '되돌림 {n}', 없고 이번 달 처음 만들었으면 '처음 만듦'), 끔 · 줄 없음이면 '—'다.
- AC-10714.3: Given 승인 탭, When 처음 그리면, Then 줄은 '이번 달 고친 메모' 높은 차례이고 그 머리는 단추(`aria-sort="descending"`, 아래 화살표)이며 누르면 낮은 차례(`ascending`)와 번갈아 바뀐다. '—'인 의원은 어느 차례든 맨 아래(그 안은 지금 차례)다.
- AC-10714.4: Given 승인 탭, When 표 위를 보면, Then 지금 안내 줄 아래에 안내 줄 '이번 달 고친 메모 · 이번 달 진료 가운데 비트에 들어간 메모가 우리 프로그램이 만든 메모와 다른 진료의 몫이에요. 그 의원이 청구 탭에서 자료를 불러올 때 숫자만 올라와요. 30%가 넘으면 주황으로 보여요. 저절로 바뀐 것은 이번 달에 프로그램이 바꾼 메모 설정 수예요. [보기]를 누르면 그 의원 설정 › 병원 문구 › 저절로 바뀐 것을 읽기만 해요(되돌리기는 돼요).'(두 이름은 굵게)가 있다.
- AC-10714.5: Given 승인 탭 줄, When 동작 칸 [보기]를 누르면, Then 이름 단추와 같은 보기 시작(`startAdminView` → 보기 열쇠) 뒤 `/settings?ptab=auto`를 연다. 실패는 지금처럼 `E-VIEW-START`다.
- AC-10714.6: Given `readMemoAutoList`가 실패, When 그리면, Then 세 칸은 모두 '—'이고 차례는 지금 차례이며 오류 카드는 없다(다른 칸 · 단추는 그대로).

### REQ-10715: 울타리 — 환자 정보 · 옛 화면
- AC-10715.1: Given 가짜 불러오기(진료마다 다른 이름 · 차트번호 · 진료 날짜, 환자마다 한 번만 나오는 표시 낱말이 든 차트 글과 비트 메모, 환자 3명이 함께 쓰는 줄임말 'TS'), When 진짜 Worker 일(`createPrecheckJobs`) → `memoAutoBuild` · `memoAutoTune` 답 → `saveFirstBuild` · `saveTune` → 진짜 supabase-js(가짜 fetch)로 쓰면, Then 요청 몸통에 그 이름 · 차트번호 · 진료 날짜(오늘 · 기간 두 끝과 겹치지 않게 고름) · 환자마다 한 번 나온 낱말 · 차트 글 한 줄 통째가 없고, 바뀜이 1개 이상 실린다('TS'는 실려도 된다).
- AC-10715.2: Given 처음 만들기 · 다듬기 · 넣기 · 되돌리기 · 물음 답 · 사람 적기의 결과 설정, When 시험이 지금 `validatePhrases`로 보면, Then 모두 통과하고 지금 검사가 모르는 열쇠가 없다(이 기능은 `phrases`에 새 칸을 하나도 더하지 않는다 — 옛 화면 PC가 막히지 않게). `claim_memo_auto` 칸은 `phrases` 안에 들어가지 않는다.
- AC-10715.3: Given Worker 메시지(`memoAutoBuild` · `memoAutoTune` 답), When 시험이 보면, Then 칸은 정해 둔 모양뿐이고 진료 번호 · 차트번호 · 이름 · 진료 날짜 칸이 없다(날짜는 오늘 · 기간 두 끝 · 달뿐).

### REQ-10716: 실제 자료 확인 · 마무리
- AC-10716.1: Given 우리 의원 실제 비트 자료(저장소 밖, 결과는 숫자만), When 저장소 밖 일회 스크립트로 기본 문구에서 `buildFirst`를 돌리면, Then 만든 설정의 같음 수가 기본 문구보다 줄지 않고, 손으로 맞춘 지금 설정 대비 숫자를 함께 적는다. 숫자가 줄면 멈추고 사용자에게 알린다(명세를 고친 뒤 한다).
- AC-10716.2: Given 모든 TASK가 합쳐짐, When 마무리 검사를 하면, Then 전체 시험(Worker · DB · 환자 자료 구역을 건드리므로) · `tsc --noEmit` · `npm run lint` · `npm run build`가 통과하고, PC 1440 · 1024 화면 사진이 승인 시안의 같은 상태와 맞으며, 독립 검토 한 번을 마친다.

## 시안과 다른 점
- design.md '화면 글 · 시안과 다른 점(기본값)'에 모았다.

## 범위 밖
- 차트 글 · 메모를 서버나 AI로 보내 규칙 짐작하기(11-28 결정), 12개월 차트 따로 읽기(느림), 도우미 새 판.
- 처음 보는 처방 코드(CODEMAP에 없거나 `pendingReview`)의 새 CODEMAP 줄 만들기 — 저절로 만들기는 CODEMAP · 시술별 약 · 메모 규칙 · 차트 줄임말을 쓰지 않는다. 그런 진료는 지금처럼 기본 문구이고 처방코드 탭 '새 n' 칩이 알린다(설계 6.9-15).
- 직원 계정 나누기, 데스크 계정의 저절로 맞추기.
- 우리 의원 설정 저절로 바꾸기(꺼 둔 채, 숫자만 잼).
- 여러 불러오기를 쌓아 세기(불러오기마다 최근 약 30일로 새로 셈, 설계 6.10-5).
- 관리자 저장 기록 표(누가 언제 되돌렸는지는 바뀜 기록의 `undone` 날만).
