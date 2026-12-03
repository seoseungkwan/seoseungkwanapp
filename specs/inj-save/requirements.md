# 요구사항: 주사치료 현황 저장본 보기 (inj-save)

> 기능 ID: `inj-save` · 형식: 요구사항은 `### REQ-8201: 제목`, 수용 기준은 `- AC-8201.1: Given/When/Then`.
> 각 AC 는 테스트 하나 이상으로 검증되어야 하며, 테스트 이름에 AC ID 를 넣는다.
> 시안: `docs/mockups/inj-save/index.html` 시안 1(2026-12-03 저녁 사용자 "ㅇㅇ ㅇㅋ 좋아", `notes.md`). 화면 글자·모양은 시안 그대로다(아래 AC가 시안에 없는 글을 정한 곳은 AC가 이긴다). 시안의 지어낸 병원·원장님 이름·숫자·시각은 자리만 본다.

## 배경 / 목표
- 2026-12-03 저녁 사용자 "다른병원꺼도 보고싶어": [보고] 탭 '주차별 주사치료 현황'(inj-week)은 그 탭에서 비트를 불러온 뒤에만 보여서, 관리자 '보는 의원'(읽기만, 비트 불러오기 없음)과 그 병원의 비트 없는 PC에서는 볼 수 없다.
- 결정(사용자): 누를 것 없이 저절로 저장 · 보는 사람 = 관리자(보는 의원) + 그 병원 · 모으기는 이미 있는 '저절로 올리기'(ADR-048, 원장 길 + 데스크 길 ADR-049)와 통계 탭 비트 불러오기 둘 다 · 도우미 변경 없음 · SQL 하나(사용자가 붙여 넣음) · 서버에는 합계 숫자만(환자 자료 없음).
- 저장하는 것: 기본 주사 묶음(inj-week AC-8402.2의 처음 묶음) 하나로 센 달마다 장(InjWeekPage — 원장님 이름·주마다 건수·금액·신환 행방·주사한 날 진료비) + 묶음 이름. 직접 덧붙일 말은 저장하지 않는다.
- 이 명세가 inj-week AC-8402.1(비트로 불러온 자료가 있을 때만 카드)을 넓힌다: 이 탭에 비트 자료가 없으면 저장본 카드를 그린다. 비트를 불러온 탭의 카드는 inj-week 그대로다.

## 용어
- 저장본: 표 `stats_inj_weeks`의 달 한 줄. 열쇠 = 병원 + 달(`YYYY-MM`), 묶음 열쇠 `grp`(groupKey 해시 `t` + 16진 16자), 그 달 안 불러온 끝 날 `loaded_to`, 몸 `page`(InjWeekPage + `v: 1` + 묶음 이름 `group`), 저장 시각 `updated_at`.
- 기본 주사 묶음: 처방이 든 묶음 가운데 이름에 '주사'가 든 첫 묶음, 없으면 처방이 든 첫 묶음(inj-week AC-8402.2와 같은 규칙). 없으면 저장하지 않는다.
- 채움 차례: (그 달 안 불러온 끝 날, 앞 달 장 있음, 진료비 줄 있음) — 앞 것부터 견주고 참 > 거짓. 차례가 더 작은 저장본은 더 큰 저장본을 덮지 못한다(같은 묶음일 때).
- 어제: 한국 날짜 오늘의 전날(저절로 올리기 `fillRange`의 끝 날).

## 요구사항

### REQ-8201: 저장 표 `stats_inj_weeks`와 데스크 함수 (SQL)
- AC-8201.1: Given migration `supabase/migrations/20261203100000_stats_inj_weeks.sql`, When 넣으면, Then 표 `public.stats_inj_weeks`(hospital_id uuid 기본 `my_hospital_id()` · hospitals 지우면 같이 지움, month text `^[0-9]{4}-(0[1-9]|1[0-2])$`, grp text `^t[0-9a-f]{16}$`, loaded_to date(그 달 안), page jsonb, updated_at timestamptz 기본 now(), 기본 열쇠 (hospital_id, month))가 있다. page는 객체이고 `v` = 1, `month.month` = month, `month.to` = loaded_to 글자, `octet_length(page::text)` ≤ 65,536이어야 한다(아니면 23514). 환자 번호·차트번호·환자 이름 칸은 없다.
- AC-8201.2: Given 권한, When 부르면, Then RLS가 켜져 있고 anon은 아무것도 못 한다. authenticated는 읽기와 네 칸(month·grp·loaded_to·page) 넣기·고치기만 있고 지우기·hospital_id·updated_at 쓰기는 없다. 승인된 의원 원장은 자기 병원 줄만 읽고 넣고 고친다. 데스크·승인 대기·거절·병원 없음은 0줄이고 넣기는 42501이다.
- AC-8201.3: Given 관리자가 다른 의원을 보는 중(`x-ssk-view`), When 읽으면, Then 보는 의원 줄만 보이고(내 줄은 숨김) 넣기·고치기는 42501(정책 `관리자 보는 의원 읽기` · restrictive `보는 중에는 그 의원만 · 쓰기 없음`, admin_view.sql ⑤와 같은 글). 보는 중이 아니면 두 정책은 아무것도 바꾸지 않는다.
- AC-8201.4: Given 같은 병원·달에 줄이 있고, When 고치기(upsert 포함)가 오면, Then grp가 같고 새 줄의 채움 차례가 옛 줄보다 작으면 옛 줄을 그대로 둔다(updated_at도 그대로). 그 밖(차례가 같거나 크거나 grp가 다름)이면 새 줄로 바꾸고 updated_at = now()다.
- AC-8201.5: Given 데스크 함수 `desk_inj_week_marks(p_from date, p_to date)`·`desk_upsert_inj_weeks(p_rows jsonb)`, When 승인된 의원의 데스크가 부르면, Then marks는 그 병원의 그 기간 달 줄마다 (month, grp, loaded_to)만 달 차례로 주고(page·금액 없음), upsert는 그 병원 줄로 넣거나 고친다(표 제약·AC-8201.4 트리거 그대로). 원장·데스크 아님·승인 전 병원 데스크·보는 중이면 42501(인자 검사보다 먼저), 틀린 인자(null·뒤바뀐 기간·3,700일 넘음·배열 아님)는 22023이다. 두 함수는 PUBLIC·anon이 실행하지 못한다.
- AC-8201.6: Given 파일, When 보면, Then 줄 끝 LF이고 머리 주석에 무엇·실행·먼저·두 번·관문·명세 번호가 있으며, 두 번 붙여 넣어도 표·정책·함수·권한 모양이 같고 있던 줄은 그대로다. `my_hospital_id()`는 C1 글자 그대로 다시 만든다.

### REQ-8202: 저장 모양 검사 · 저장소 · 공용 순수 함수
- AC-8202.1: Given 저장본 몸, When `validateInjWeekSave`로 보면, Then 열쇠가 정확히 `v`(1)·`group`·`month`·`previous`·`fates`·`fees`이고, `group`은 1~30자 글(제어 문자·연락처 모양 없음)이며, 장(InjWeekMonth)은 열쇠 정확·달 모양·`from` = 그 달 1일 ≤ `to` ≤ `last`(= 말일)·주차 4~6개(그 달 안 날짜·loaded 참거짓)·원장님 0~100줄(이름 1~100자 글 · 같은 이름 줄이 둘 이상이어도 됨(진료의 코드마다 한 줄, inj-week AC-8403.3) · 주차 칸 수 = 주차 수 · 불러오지 않은 주차는 null)이고, 칸은 진료일수 0~31·신환·신환 주사·재진·재진 주사가 0 이상 정수이고 신환 주사 ≤ 신환·재진 주사 ≤ 재진, 금액은 안전한 정수다. `previous`는 null 또는 앞 달 장(`to` = 말일), `fates`는 줄마다 이름이 겹치지 않고 그 달 장 원장님 이름 가운데 하나이며(일부 원장님만 있어도 됨) 수는 0 이상 정수이고 cohort = same + other + none, `fees`는 null 또는 이름이 겹치지 않는 그 달 장 원장님 이름 줄로 n ≥ 0 정수·금액 안전한 정수다. 하나라도 어긋나면 null이다.
- AC-8202.2: Given 보낼 줄들, When `saveInjWeeks`를 부르면, Then 줄마다 검사를 넘고 `page.month.month` = month · `page.month.to` = loaded_to · jsonb 크기 ≤ 65,536인 줄만 보낸다(못 넘은 줄은 조용히 뺌, 남은 줄이 없으면 요청 없음). 원장 길은 `stats_inj_weeks`에 `hospital_id,month` upsert(칸 month·grp·loaded_to·page만), 데스크 길(`desk: true`)은 `desk_upsert_inj_weeks`에 `p_rows`. 실패는 `StorageError('E-STATS-SAVE-FAILED')` 하나로 던지고 서버 글을 옮기지 않는다.
- AC-8202.3: Given 저장본, When `readInjWeeks`를 부르면, Then month·grp·loaded_to·page·updated_at을 달 차례로 읽어 검사를 넘고 달·끝 날이 줄과 맞는 줄만 `InjWeekSaved`로 준다(나머지는 뺌). 실패는 `StorageError('E-STATS-READ-FAILED')`다.
- AC-8202.4: Given 기간(날짜 둘), When `readInjWeekMarks`를 부르면, Then 원장 길은 표에서, 데스크 길은 `desk_inj_week_marks`로 그 기간 달마다 `{ month, grp, loadedTo }`만 준다. 답 모양이 하나라도 틀리면 `StorageError('E-STATS-READ-FAILED')`다.
- AC-8202.5: Given 처방 묶음 목록, When `defaultInjGroup`을 부르면, Then 기본 주사 묶음의 `{ key: groupKey(codes, 묶음), name }`이고 처방이 든 묶음이 없으면 null이다. `saveRowsOf(pages, group)`은 장마다 `{ month, grp: key, loaded_to: page.month.to, page: { v: 1, group: name, ...page } }`다.
- AC-8202.6: Given 묻기 함수 `ask`와 묶음 열쇠, When `collectInjPages(ask, key, { newest: N })`이면, Then 달 목록 없이 한 번 물어 `available`을 받고 그 가운데 가장 새 N달을 새것부터 한 달씩 물어 `ready` 답의 장만 모은다. `{ months }`이면 그 달들을 한 달씩 묻는다. 답이 `ready`가 아니면 그 달은 빼고, `alive()`가 거짓이면(묻기 앞과 답을 받은 뒤 모두 봄) 더 묻지 않고 그 답도 쓰지 않으며 빈 목록을 준다. 묻기 실패는 그대로 던진다.
- AC-8202.7: Given 저장본 줄들(1개 이상), When `savedAsk(rows)`로 만든 묻기를 부르면, Then 답은 `ready`이고 `available` = 저장된 달(오래된 차례), `range` = 첫 달 1일 ~ 가장 늦은 loaded_to, 장 = 묻은 달 가운데 저장된 달의 장이다. 달 목록이 비면 기본 달 하나(loaded_to가 말일인 가장 새 달, 없으면 가장 새 달)의 장이다.

### REQ-8203: 통계 탭 비트 불러오기 때 저절로 저장
- AC-8203.1: Given 원장이 통계 탭에서 비트를 불러와 Worker에 남기는 조각(keepAt)이 확인 통과(quality valid)이고 그 조각 저장(`data.save`)이 성공했고 기본 주사 묶음이 있을 때, When 그 조각이 끝나면, Then 기다리지 않고(불러오기 일·매출 읽기·끝난 상자는 그대로 이어감) `collectInjPages(useStatsWorker.injWeek, key, { newest: 13 })`로 모은 장을 `saveInjWeeks(saveRowsOf(…))`로 저장한다. 덜 불러온 이번 달도 그대로 저장한다(loaded_to = 그 달 안 불러온 끝 날).
- AC-8203.2: Given 기본 주사 묶음 없음 · Worker 답 none·old-helper·no-group · keepAt 조각 확인 필요 · 저장 실패 · 묻기 실패, When 불러오기가 끝나면, Then 아무것도 저장하지 않거나 그 실패를 조용히 버리고 화면(상자·오류 카드·글)은 지금과 같다.
- AC-8203.3: Given 저장 모으기 중, When 새 불러오기의 keepAt 조각이 Worker에 남으면, Then 앞 모으기는 더 묻지 않고 저장하지 않는다(새 keepAt 조각을 Worker에 보내기 전에 차례 번호를 올리고, 앞 모으기가 그 뒤에 받은 답도 버린다 — 옛 메모리와 새 메모리 장을 섞지 않음).

### REQ-8204: 저절로 올리기 때 최근 3달 저장
- AC-8204.1: Given 어제 Y, 기본 주사 묶음 열쇠 K, 저장 표시들, When 할 일을 짜면(`uploadPlan`), Then 그날 처음 돌 때(`throughDay`가 null이거나 Y보다 앞 — 지금 그날 처음 판정과 같음)만 세 달 M = [Y의 달 − 2, − 1, Y의 달]마다 표시가 없거나 표시 grp ≠ K이거나 loaded_to < min(그 달 말일, Y)인 달이 하나라도 있으면 할 일 `{ kind: 'inj-week', months: M, read: { from: (Y의 달 − 3)의 1일, to: Y } }` 하나를 다른 모든 할 일 뒤(늘 마지막)에 둔다. 아니면 이 할 일은 없다.
- AC-8204.2: Given 묶음 읽기 실패·기본 주사 묶음 없음·저장 표시 읽기 실패(표가 아직 없음 포함), When 할 일을 짜면, Then inj-week 할 일만 없고 매출·통계 할 일과 저절로 올리기는 지금 그대로 돈다.
- AC-8204.3: Given inj-week 할 일만 남은 날, When 그날 처음 앱을 열면, Then 초안이 비지 않아 지금처럼 통로 차례·잠금·잡기·알리기를 거쳐 돈다. 같은 날 두 번째 열기부터는(`throughDay` ≥ Y) 표시가 옛것이어도 inj-week 할 일을 넣지 않아, 다른 할 일이 없으면 지금처럼 서버 읽기만 하고 도우미에 붙지 않는다(저장이 안 되는 의원도 비트를 하루 한 번만 더 읽음). `progressOf`(채운 날·채운 첫날)는 바뀌지 않는다.
- AC-8204.4: Given inj-week 할 일, When 돌면, Then 시작 전 5분 한도·끊김을 지금처럼 보고(넘었으면 시작하지 않음), `stats.rows`(read) → Worker `requestLoad`(keep: true, 처방 묶음·수납 묶음 그대로) → 확인 필요면 `E-BIT-DATA-UNSURE` → 세 달을 `requestInjWeek`로 한 달씩(통로·Worker 요청은 끊기와 겨룸) → `ready` 장만 `access.saveInjWeeks`로 저장한다. 통계 줄·덮은 기간은 저장하지 않는다.
- AC-8204.5: Given inj-week 할 일의 실패, When 알리면, Then 오류 번호 규칙은 통계 할 일과 같다(읽기·저장 실패는 덩어리 실패 번호, 그 밖 번호는 멈춤). Worker 답 none·old-helper·no-group은 저장 없이 오류 번호도 없다.
- AC-8204.6: Given 원장 계정, When 돌면, Then 표시 읽기·저장은 표로 하고, 데스크 계정이면 `desk_inj_week_marks`·`desk_upsert_inj_weeks`로 한다. 묶음 정의는 지금 읽는 처방 묶음 줄에서 `defaultInjGroup`으로 고른다.

### REQ-8205: 비트 없는 탭의 저장본 카드
- AC-8205.1: Given 통계 탭에 이 탭에서 불러온 비트 자료가 없고(불러온 횟수 0 — 관리자 보는 의원·비트 없는 PC·비트 PC의 불러오기 전 모두) 의사랑 의원이 아니며 [보고] 탭이 열려 있을 때, When 그리면(병원 정보를 다 읽은 뒤 — 읽는 중이면 아직 아무것도 하지 않음), Then 저장본을 한 번 읽고(보는 중이면 보는 의원, 아니면 내 병원) 읽는 동안은 카드가 없으며, 다 읽으면 저장본 카드를 그린다. 보는 중이면 관리자 글, 아니면 그 병원 글이다. 이 탭에서 비트를 불러오면(불러온 횟수 > 0) inj-week 카드 그대로(살아 있는 숫자)이고 저장본은 쓰지 않는다.
- AC-8205.2: Given 저장본 카드, When 그리면, Then 제목 `주차별 주사치료 현황`, 설명은 관리자 `원장님별로 주마다 신환·재진 주사율과 진료비를 봐요. 그 병원 비트 PC가 저장한 달만 고를 수 있어요.`, 그 병원 `원장님별로 주마다 신환·재진 주사율과 진료비를 봐요. 비트 PC가 저장한 달만 고를 수 있어요.`이다.
- AC-8205.3: Given 저장본이 있을 때, When 그리면, Then 고르기 줄은 `달` ◀ `YYYY년 M월` ▶(저장된 달 사이만, 처음 달 = REQ-8202 `savedAsk` 기본 달 규칙), `주사 묶음` 고르기는 누를 수 없고(`disabled`) 고른 달 저장본의 묶음 이름 하나이며 `title` = `저장할 때 쓴 묶음이에요`, `인쇄할 달` [이 달만][최근 3달]·[인쇄]는 inj-week 그대로([최근 3달] = 고른 달과 그 앞 두 달 가운데 저장된 달)다. 끝에 안내 한 줄(inj-week '고를 수 있는 달' 글 자리·모양)이 AC-8205.4 글이다. [묶음 고치기]·묶음 없음 상자·기간 밖 상자는 없다.
- AC-8205.4: Given 안내 한 줄, When 그리면, Then 관리자 `그 병원 비트 PC에서 {M월 D일 HH:mm}에 저장한 숫자예요 · 저장된 달: {달 범위}`, 그 병원 `비트 PC에서 {M월 D일 HH:mm}에 저장한 숫자예요 · 이 PC에서 비트를 불러오면 새 숫자로 바뀌어요`이다. 시각 = 고른 달 저장본의 updated_at(한국 시각, 시·분 두 자리). 달 범위 = 저장된 첫 달 ~ 마지막 달: 같은 해면 `2026년 9월 ~ 11월`, 해가 다르면 `2025년 12월 ~ 2026년 2월`, 한 달이면 `2026년 9월`.
- AC-8205.5: Given 저장본 종이, When 그리면, Then 두 장 모두 머리 오른쪽 둘째 줄이 `YYYY-MM-DD 불러옴` 대신 `{YYYY-MM-DD HH:mm} 저장`(그 장 달 저장본의 updated_at, 한국 시각)이다. 그 밖 종이(꼬리표·`M월은 N일까지 불러온 숫자예요.`·표·그래프·2장)·직접 덧붙일 말 칸·종이 아래 글·인쇄는 inj-week 그대로이고 묶음 이름은 저장본의 `group`이다.
- AC-8205.6: Given 저장본이 하나도 없을 때, When 그리면, Then 고르기 줄이 없고 상자 h4 `아직 저장된 주사치료 현황이 없어요`, 글은 관리자 `그 병원 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 최근 3달이 저절로 저장돼요. 그다음부터 여기서 볼 수 있어요.`, 그 병원 `비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 최근 3달이 저절로 저장돼요. 그다음부터 여기서 볼 수 있어요.`이다. 직접 덧붙일 말 칸·[인쇄]·종이는 없다.
- AC-8205.7: Given 저장본 읽기 실패, When 그리면, Then 고르기 줄 없이 제목·설명 아래 오류 카드(`ErrorCard`, `E-STATS-READ-FAILED`, 글은 `lib/errors.ts` 그대로)다.

## 범위 밖
- 기본 주사 묶음 밖 다른 묶음 저장, 저장본 지우기, 관리자 화면의 '지금 불러오기' 단추
- 의사랑 의원(카드 없음 그대로), 도우미·확장 변경, 폰 전용 모양
- 저장본을 쓰는 다른 화면(의원 비교 등), 저장 실패를 화면에 알리기
