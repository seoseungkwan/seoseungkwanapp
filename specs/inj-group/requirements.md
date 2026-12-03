# 요구사항: 주사치료 현황 저장 묶음 병원마다 고르기 (inj-group)

> 기능 ID: `inj-group` · 형식: 요구사항은 `### REQ-8301: 제목`, 수용 기준은 `- AC-8301.1: Given/When/Then`.
> 각 AC 는 테스트 하나 이상으로 검증되어야 하며, 테스트 이름에 AC ID 를 넣는다.
> 시안: `docs/mockups/inj-group/index.html` 시안 1(`notes.md`, 상태 admin · picked · nosave · clinic). 화면 글자·모양은 시안 그대로다(아래 AC가 시안에 없는 글을 정한 곳은 AC가 이긴다). 시안의 지어낸 병원·묶음 이름·숫자는 자리만 본다.

## 배경 / 목표
- 2026-12-03 밤: 다른 병원 저장본이 기본 규칙(이름에 '주사'가 든 첫 묶음 — inj-save)으로 'C-arm 주사' 묶음으로 세어지는데, 그 병원은 'block' 묶음이 더 많다(1,724건). 사용자 "저장할 묶음을 병원마다 고를 수 있게" → '관리자가 보는 의원 카드에서 (추천)'.
- 관리자가 '보는 의원' [보고] 탭 저장본 카드의 '주사 묶음' 칸에서 그 병원 처방 묶음 하나를 고르면 바로 기억하고, 다음 저장(저절로 올리기·통계 탭 불러오기)부터 그 묶음으로 센다. 이미 저장된 종이는 그대로이고 안내 한 줄을 보인다. 저장이 아직 없어도 미리 고를 수 있다.
- 그 병원 화면은 지금 그대로(칸 잠김). SQL 하나(사용자가 붙여 넣음) · 도우미·확장 변경 없음 · 서버에는 묶음 id 하나만 더 둔다(환자 자료 없음).
- 이 명세가 inj-save의 '기본 주사 묶음'(AC-8202.5·AC-8203.1·AC-8204.6)을 '저장 묶음'(아래 용어)으로 바꾸고, inj-save AC-8205.3의 관리자 묶음 칸(누를 수 없음)을 REQ-8304로 바꾼다. 그 병원 화면 글은 바뀌지 않는다.

## 용어
- 고른 묶음: 병원마다 관리자가 고른 처방 묶음 id(`auto_upload_plans.inj_group`, `stats_rx_groups.id` — 처방 코드를 고쳐도 같은 id). 없으면 null.
- 저장 묶음: 처방이 든 묶음 가운데 고른 묶음 id와 같은 묶음, 없으면(null이거나 지워졌거나 처방이 비었음) 기본 규칙(이름에 '주사'가 든 첫 묶음, 없으면 처방이 든 첫 묶음). 열쇠 = `groupKey(codes, 묶음)`.
- 고른 달: 저장본 카드에서 지금 보는 달(inj-save AC-8205.3).

## 요구사항

### REQ-8301: 고른 묶음 칸과 함수 둘 (SQL)
- AC-8301.1: Given migration `supabase/migrations/20261203200000_auto_upload_inj_group.sql`, When 넣으면, Then `public.auto_upload_plans`에 칸 `inj_group uuid`(null 됨, `stats_rx_groups(id)` 참조 · 그 묶음을 지우면 null)이 있고 나머지 칸·표 권한(없음)·정책(없음)·RLS는 그대로다.
- AC-8301.2: Given 함수 `auto_upload_inj_group()`(returns uuid), When 부르면, Then 읽을 병원 = 관리자가 보는 중이면 보는 의원, 아니면 승인된 원장의 내 병원, 아니면 승인된 의원 데스크의 그 병원이고, 그 병원 계획 줄의 `inj_group`을 준다(줄·값·읽을 병원이 없으면 null). PUBLIC·anon은 실행하지 못한다.
- AC-8301.3: Given 함수 `set_auto_upload_inj_group(p_hospital_id uuid, p_group_id uuid)`, When 부르면, Then 관리자(admins에 자기 줄)가 아니면 42501(인자 검사보다 먼저), 병원이 null·승인되지 않음이거나 `p_group_id`가 null이 아닌데 그 병원 묶음이 아니거나 처방이 비었으면 22023이다. 맞으면 그 병원 계획 줄의 `inj_group`을 바꾸고(줄이 없으면 months 기본 2로 새 줄) updated_at = now()이며 months·상태 줄은 그대로다. `p_group_id` null = 고른 묶음 없음(기본 규칙). PUBLIC·anon은 실행하지 못한다.
- AC-8301.4: Given 고른 묶음이 있는 병원, When 그 묶음 줄이 지워지면(`save_stats_rx_groups`가 뺌), Then `inj_group`은 null이 된다.
- AC-8301.5: Given 파일, When 보면, Then 줄 끝 LF이고 머리 주석에 무엇·실행·먼저·두 번·관문·명세 번호가 있으며, 두 번 붙여 넣어도 칸·함수·권한 모양이 같고 있던 줄은 그대로다. 다른 표·함수(my_auto_upload_plan·desk_upload_plan·admin_auto_upload_list·set_auto_upload_months)는 바꾸지 않는다.

### REQ-8302: 공용 — 저장소 · 저장 묶음 고르기 · 오류 번호 · 보는 중 함수 목록
- AC-8302.1: Given `readInjGroupChoice()`, When 부르면, Then `rpc('auto_upload_inj_group')` 한 번이고 답이 uuid 모양 글이면 그 글(소문자), null이면 null이다. 그 밖 답·실패는 `StorageError('E-STATS-READ-FAILED')`다(서버 글을 옮기지 않음).
- AC-8302.2: Given `saveInjGroupChoice(hospitalId, groupId)`, When 부르면, Then `rpc('set_auto_upload_inj_group', { p_hospital_id, p_group_id })` 한 번이고 실패는 `StorageError('E-INJ-GROUP-SAVE-FAILED')`다.
- AC-8302.3: Given 처방 묶음 목록과 고른 묶음 id, When `injGroupChoice(groups, chosen)`이면, Then 저장 묶음(용어) 줄 하나 또는 null이고, `saveInjGroup(groups, chosen)`은 그 줄의 `{ key, name }`(없으면 null)이다. `defaultInjGroup(groups)`은 `saveInjGroup(groups, null)`과 같다(inj-save 동작 그대로).
- AC-8302.4: Given 저장본 읽기(`readInjWeeks`), When 읽으면, Then `InjWeekSaved`마다 그 줄의 묶음 열쇠 `grp`가 있다. grp가 없거나 모양(`t` + 16진 16자)이 아니면 그 줄을 뺀다(다른 줄 검사 탈락과 같음).
- AC-8302.5: Given 오류 번호 `E-INJ-GROUP-SAVE-FAILED`, When 글을 찾으면, Then `lib/errors.ts`에 무엇 `저장할 주사 묶음을 바꾸지 못했어요` · 어떻게 `인터넷 연결을 확인하고 다시 골라 주세요`가 있다.
- AC-8302.6: Given 관리자가 다른 의원을 보는 중인 브라우저, When `auto_upload_inj_group`·`set_auto_upload_inj_group`을 부르면, Then 보는 중 쓰기 거르기(`readOnlyFetch`)가 막지 않는다(`VIEW_READ_RPCS`에 두 이름). 다른 쓰기는 지금처럼 막힌다.

### REQ-8303: 저장할 때 저장 묶음으로 센다
- AC-8303.1: Given 통계 탭 비트 불러오기 저장(inj-save AC-8203.1), When 모으기를 시작하면, Then `readInjGroupChoice()`로 고른 묶음을 읽고 `saveInjGroup(groups.groups, chosen)`으로 센다. 읽기가 실패하면 이번에는 저장하지 않는다(관리자가 고른 묶음 장을 기본 묶음 장으로 덮지 않게). 저장 묶음이 없으면 저장하지 않는다. 나머지(13달·기다리지 않음·조용한 실패·새 불러오기면 멈춤)는 inj-save 그대로다.
- AC-8303.2: Given 저절로 올리기 묶음 읽기, When 읽으면, Then 처방 묶음·수납 설정과 함께 `readInjGroupChoice()`(원장·데스크 같은 함수)를 읽고 `uploadGroupsOf(rows, settings, chosen)`의 `inj` = `saveInjGroup(rows, chosen)`이다. 셋째 인자가 없으면 지금 그대로(`defaultInjGroup`)다. 고른 묶음 읽기가 실패하면 `inj` = null이라 이번 열기에는 inj-week 할 일이 없다(inj-save AC-8204.2와 같은 길 — 매출·통계 할 일은 그대로).
- AC-8303.3: Given 관리자가 새 묶음을 고른 뒤 그 병원 비트 PC가 그날 처음 앱을 열면, When 할 일을 짜면, Then 최근 3달 저장 표시의 grp가 새 저장 묶음 열쇠와 달라 inj-week 할 일이 생기고(inj-save AC-8204.1 그대로), 그 3달은 새 묶음 장으로 바뀐다(grp가 다르면 늘 덮음, inj-save AC-8201.4).

### REQ-8304: 관리자 보는 의원 카드의 '주사 묶음' 고르기
- AC-8304.1: Given 관리자 보는 의원의 저장본 카드(저장본 있음), When 그리면, Then '주사 묶음' 칸은 누를 수 있고 `title` = `고르면 다음 저장부터 그 묶음으로 세어요`, 목록 = 그 병원 처방 묶음 가운데 id가 있고 처방이 든 묶음(묶음 차례, 글 = 묶음 이름), 값 = `injGroupChoice(목록, 고른 묶음)`이다. 목록이 비면 누를 수 없는 `묶음 없음` 하나다. 그 병원 화면(who 'clinic')·읽기 실패 카드는 inj-save 그대로다.
- AC-8304.2: Given 관리자가 다른 묶음을 고르면, When 바꾸면, Then 그 칸을 잠시 누를 수 없게 하고 `choose(id)`를 부른다. 참이면 고른 묶음이 그 id가 되고, 거짓이면 칸 값이 앞 값으로 돌아가고 고르기 줄 끝(안내 한 줄 다음, 줄 폭 전체)에 `저장할 주사 묶음을 바꾸지 못했어요. 인터넷 연결을 확인하고 다시 골라 주세요. 오류 번호 E-INJ-GROUP-SAVE-FAILED`(role="status", `--negative` 글)가 다음 고르기까지 보인다. 종이·달·인쇄는 바뀌지 않는다.
- AC-8304.3: Given 저장본이 있고 값 묶음(AC-8304.1)이 null이 아니며 그 열쇠가 고른 달 저장본의 grp와 다를 때, When 그리면, Then 안내 한 줄 다음(줄 폭 전체, caption 크기 · `--accent-strong` 글)에 `다음 저장부터 '{값 묶음 이름}' 묶음으로 세어요 · 그 병원 비트 PC가 웹앱을 처음 여는 날 저장돼요`가 있다. 같거나 값 묶음이 null이면(목록이 빔) 없다. 종이는 저장본 그대로(종이의 묶음 이름은 저장할 때 쓴 묶음)다.
- AC-8304.4: Given 관리자 보는 의원이고 저장본이 하나도 없을 때, When 그리면, Then 고르기 줄은 '주사 묶음' 칸 하나(AC-8304.1과 같음)이고 고른 묶음이 있고(null 아님) 값 묶음이 null이 아니면 그 뒤에 AC-8304.3의 줄(값 묶음 이름)이 있으며, 그 아래 저장 없음 상자는 inj-save AC-8205.6 그대로다. 그 병원 화면은 지금처럼 고르기 줄이 없다.
- AC-8304.5: Given 통계 화면이 관리자 보는 의원의 저장본 카드를 그릴 때, When 준비하면, Then 저장본과 함께 고른 묶음을 한 번 읽고(`readInjGroupChoice`, 실패면 null) 그 병원 처방 묶음을 다 읽을 때까지 카드를 그리지 않으며, 카드에 `pick = { groups, chosen, choose }`를 넘긴다. `choose(id)` = `saveInjGroupChoice(보는 의원 id, id)` — 성공이면 `chosen` = id로 바꾸고 참, 실패면 거짓(던지지 않음). 그 병원 화면·비트를 불러온 탭에는 `pick`이 없다.

## 범위 밖
- 그 병원 화면에서 고르기, 관리자 화면(/admin) 저절로 올리기 표에서 고르기, 비트를 불러온 탭의 살아 있는 카드 처음 묶음(지금 규칙 그대로)
- 고른 뒤 바로 다시 세기·'지금 저장' 단추, 이미 저장된 3달보다 옛 달 다시 세기(그 병원 통계 탭 불러오기 때만 바뀜)
- 의사랑 의원, 도우미·확장 변경, 폰 전용 모양
