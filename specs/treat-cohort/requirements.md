# 요구사항: 신환 따라가기 (그 달 신환 → 그 달 말일까지)

> 기능 ID: `treat-cohort` · 형식: 요구사항은 `### REQ-2571: 제목`, 수용 기준은 `- AC-2571.1: Given/When/Then`.
> 각 AC 는 테스트 하나 이상으로 검증되어야 하며, 테스트 이름에 AC ID 를 넣는다.
> 시안: `docs/mockups/treat-rate/notes.md`(treat-rate와 한 시안 — 원장님 넷 장 '원장님별 치료율 · 신환 따라가기'). `{g}` = 고른 치료 묶음 이름(`InjPaperContext.groupName`), `{M}` = 달 숫자, `{last}` = 그 달 말일의 날 숫자.

## 배경 / 목표
- 2026-12-04 바깥 부장님(물금 병원 10월 PDF): 그 달 신환이 그 뒤 몇 번 왔고, 그중 고른 치료(묶음)는 몇 번 받았는지 원장님마다 보고 싶다. 사용자 결정: 따라가는 기간은 **그 달 말일까지**("다음 달 말이 아니라 그 달 말일").
- 바꿀 것: ① Worker가 달마다 고른 묶음으로 '신환 따라가기' 숫자(원장님마다 + 병원 전체)를 센다 ② 저장본 몸(`stats_inj_weeks.page`)에 그 숫자를 넣어 관리자 보는 의원·그 병원 비트 없는 PC도 본다 ③ 이미 저장된 최근 3달(숫자가 없는 옛 장)은 그 병원 비트 PC의 저절로 올리기가 한 번 다시 저장한다 ④ 종이에 달마다 '신환 따라가기' 절을 더한다 — 원장님 다섯 이하면 '원장님별 치료율'(treat-rate) 장 아래, 여섯 이상이면 그 뒤 따로 한 장.
- 서버에는 지금처럼 원장님 이름·합계 숫자·그 달 날짜 둘(불러온 끝 날·말일)만 간다(환자 번호·환자별 날짜 없음, ADR-020). SQL·도우미·확장 변경 없음.

## 용어
- 신환 따라가기 신환(줄여 '신환'): 그 달 안 불러온 날 가운데 비트 신환 표시가 있는 환자·날을 가진 환자. **한 사람은 한 번** — 그 달 신환 표시 날이 둘 이상이면 가장 이른 날이 첫날이다(뒤 날은 내원 날로만 센다).
- 첫날: 그 신환의 그 달 가장 이른 신환 표시 날. 원장님 = 첫날의 원장님(1장과 같은 이름 규칙 `doctorLabel`).
- 따라가는 기간: 첫날부터 `to`(= 그 달 안 불러온 끝 날 = `month.to`)까지. 집계 중 = `to < last`(그 달을 말일까지 불러오지 않음 — 1장 '집계 중'과 같은 때).
- 내원 날: 환자·날(접수 줄이나 진료 줄이 있는 날, 하루에 여러 번 접수해도 1). 1장 `seenDays`와 같다.
- 칸(모두 0 이상 정수): `fresh` 신환 수 · `back` 다시 온 신환(첫날 뒤 기간 안에 내원 날이 하나라도 더 있음) · `visits` 내원 날 합(첫날 포함) · `grpVisits` 그중 그 묶음 처방을 받은 날 합 · `grpFresh` 기간 안에 그 묶음을 한 번이라도 받은 신환(전환) · `grpFirst` 첫날 그 묶음을 받은 신환 · `span` 내원 날이 둘 이상인 신환마다 (마지막 내원 날 − 첫날) 날수의 합.
- 화면에서 나누는 값: 1명 평균 내원 = `visits ÷ fresh`, 1명 평균 '{g}' 내원 = `grpVisits ÷ fresh`, 다시 온 율 = `back ÷ fresh`, '{g}' 전환율 = `grpFresh ÷ fresh`, 나중 = `grpFresh − grpFirst`, 평균 F/U 주기 = `span ÷ (visits − fresh)`일(모든 다시 온 사이를 한데 모은 평균).
- 함께 담기: 그 달 원장님(1장 원장님 표) 수가 `COHORT_COMBINE_MAX`(5) 이하이면 신환 따라가기 절을 원장님별 치료율 장에 함께 담는다. 여섯 이상이면 따로 한 장.
- 그 달 장 수: `injSheetCount(view)` — 원장님 둘 이하 3, 셋~다섯 1 + ⌈원장님 ÷ 4⌉ + 3, 여섯 이상 1 + ⌈원장님 ÷ 4⌉ + 4.

## 요구사항

### REQ-2571: Worker 신환 따라가기 셈
- AC-2571.1: Given 진료 줄·접수 줄·접수 날·고른 묶음·장의 원장님 차례(`order`), When `injWeekMore`로 한 달을 세면, Then 결과에 `cohort`가 있고 `cohort.doctors`는 `order` 차례(같은 이름은 처음 한 번) 가운데 신환이 한 명 이상인 원장님 이름만, `cohort.total`은 그 달 모든 신환으로 센 칸이다. 신환은 그 달 안 불러온 날의 비트 신환 표시 환자·날 가운데 내원 날인 것만 보고, 환자마다 가장 이른 날 하나가 첫날이며 원장님은 그 첫날의 원장님이다.
- AC-2571.2: Given 신환 하나, When 칸을 세면, Then 첫날부터 `to`까지의 그 환자 내원 날 수를 k라 할 때 `fresh` +1, `visits` +k, `back` +(k ≥ 2 ? 1 : 0), `grpVisits` +(그중 그 묶음 처방을 받은 날 수), `grpFresh` +(그런 날이 하나라도 있으면 1), `grpFirst` +(첫날 받았으면 1), `span` +(k ≥ 2 ? 마지막 내원 날 − 첫날 : 0)이다. 첫날의 원장님 칸과 병원 전체 칸에 같이 더한다(뒤 내원 날의 원장님은 보지 않는다).
- AC-2571.3: Given 같은 환자가 그 달 10/3·10/20 두 날 신환 표시가 있을 때, When 세면, Then 그 환자는 신환 한 명(첫날 10/3, 원장님 = 10/3의 원장님)이고 10/20은 내원 날 하나로만 센다(1장 `fresh`는 지금처럼 환자·날 둘이다).
- AC-2571.4: Given 그 달을 말일까지 불러오지 않은 메모리, When 세면, Then `cohort.to` = 그 달 안 불러온 끝 날(`loadedInMonth(range, month).to`), `cohort.last` = 그 달 말일이고 `to` 뒤 날은 보지 않는다. 말일까지 불러왔으면 `to = last`다.
- AC-2571.5: Given 센 `cohort`, When 보면, Then 모든 칸이 0 이상 정수이고 `back ≤ fresh`, `grpFirst ≤ grpFresh ≤ fresh`, `grpFresh ≤ grpVisits ≤ visits`, `fresh ≤ visits`, `(back = 0) ⇔ (visits = fresh)`, `visits − fresh ≤ span ≤ 30 × back`이며 `total`의 칸마다 = `doctors` 칸의 합이다.
- AC-2571.6: Given `injWeekJob`, When 달을 물으면, Then 장(`InjWeekPage`)마다 그 달의 `cohort`가 실린다(앞 달 `previous`에는 없다). 답에는 원장님 이름·수와 `cohort.to`·`cohort.last`(그 달 날짜 둘)만 있고 환자 번호·환자별 날짜는 없다.

### REQ-2572: 저장본 몸 검사 · 저장소
- AC-2572.1: Given 저장본 몸 검사(`validateInjWeekSave`), When 몸에 `cohort`가 없으면, Then 지금처럼 받고 결과에도 `cohort` 열쇠가 없다. 맞는 `cohort`가 있으면 받고 결과에 새 객체로 둔다. 다른 열쇠 규칙은 그대로다.
- AC-2572.2: Given `cohort`가 있는 몸, When 검사하면, Then 열쇠가 정확히 `to`·`last`·`doctors`·`total`이고, `to` = 그 장 `month.to`, `last` = `month.last`, `doctors`는 100줄 이하 · 줄마다 열쇠가 정확히 `name`·`cell` · 이름이 겹치지 않고 모두 그 달 원장님 이름, 칸은 열쇠가 정확히 일곱(`fresh`·`back`·`visits`·`grpVisits`·`grpFresh`·`grpFirst`·`span`)인 0 이상 정수이며 AC-2571.5의 관계가 맞고, 원장님 줄 `fresh` ≤ 그 달 같은 이름 원장님 합 칸 `fresh`, `total.fresh` ≤ 그 달 병원 합 `fresh`일 때만 받는다. 하나라도 틀리면 몸 전체를 null로 한다.
- AC-2572.3: Given 저장소(`lib/storage/injWeeks.ts`), When 저장하거나 읽으면, Then 보내는 줄은 검사한 몸 그대로(`cohort` 포함)이고 64KB 한도·onConflict·데스크 길은 그대로다. 읽은 저장본 장(`InjWeekSaved.page`)에는 몸에 `cohort`가 있을 때만 `cohort`가 있다.

### REQ-2573: 저절로 올리기 — 최근 3달 한 번 다시 저장
- AC-2573.1: Given 할 일 짜기 입력 `inj = { key, others?, marks, all? }`, When 그날 처음 열기(또는 같은 날 이어 하기)에 `all`이 참이면, Then 세 달 M × 열쇠 [key, …others]가 표시와 상관없이 모두 할 달이다(열쇠마다 `{ key, months: M }`). `all`이 거짓이거나 없으면 지금 규칙(AC-1906.3) 그대로다. 그날 처음 열기도 이어 하기도 아니면 `all`과 상관없이 inj-week 할 일이 없다.
- AC-2573.2: Given `runUpload` 입력 `injFill = { due, done }`, When 짜면, Then `inj.all = injFill.due`(없으면 거짓)이다. inj-week 할 일이 모든 묶음(jobs)을 멈춤·5분 한도로 끊기지 않고 오류 없이 마치고 `due`가 참이면 그 run에서 `done()`을 한 번 부른다. 끊김·실패·inj-week 할 일 없음이면 부르지 않는다.
- AC-2573.3: Given 저절로 올리기 자리(`AutoUpload`), When 돌리면, Then 로그인 사용자 id(이 브라우저 세션)로 열쇠 `ssk-inj-cohort-fill-v1:{사용자 id}`의 브라우저 저장소 칸을 읽어 없으면 `due` 참이다. `done()`은 그 칸에 `'1'`을 쓰고 이 쪽 메모리에도 적는다(메모리에 적힌 사용자는 저장소와 상관없이 `due` 거짓). 저장소 읽기·쓰기가 실패하면 던지지 않는다(읽기 실패 = 칸 없음, 쓰기 실패 = 메모리만). 사용자 id를 모르면 `due` 거짓이고 `done()`은 아무것도 안 한다.

### REQ-2574: 신환 따라가기 보기 `injCohort`
- AC-2574.1: Given 장(`InjWeekPage`)과 `ctx`, When `injCohort(page, ctx, who)`를 부르면, Then 따로 한 장일 때 쓰는 머리 띠 = 제목 `{YYYY}년 {M}월 신환 따라가기`, 꼬리표 넷 = [병원 이름, 1장과 같은 달 범위 글(`injMonthRange` — `{YYYY.MM.01} ~ {YYYY.MM.말일}`, 집계 중이면 ` ({d}일까지)`), `원장님 {n}명`(n = 그 달 원장님 줄 수), `치료 묶음: {g}`], 오른쪽 두 줄은 1장과 같다(`injBandRight`).
- AC-2574.2: Given 보기, When 만들면, Then 절 제목 = `신환 따라가기`, 작은 글 = `{M}월 신환이 {M}월 {last}일까지 몇 번 왔고, 그중 '{g}' 묶음은 몇 번인지`, 칸 이름 아홉 = `원장님`·`신환`·`다시 온 신환`·`총 내원`·`1명 평균`·`'{g}' 받은 내원`·`1명 평균`·`'{g}' 전환율`·`평균 F/U 주기`다.
- AC-2574.3: Given `cohort`가 있는 장, When 줄을 만들면, Then 줄 = 그 달 원장님 줄(`page.month.doctors`) 차례마다 하나(색 = `injColorOf(page.month, 이름)`, 칸 = `cohort.doctors`의 같은 이름 칸, 없으면 모두 0인 칸) + 마지막 굵은 `병원 전체`(칸 = `cohort.total`)다.
- AC-2574.4: Given 칸 하나, When 글을 만들면, Then 수는 천 단위 쉼표, 평균·%는 소수 한 자리(`injPct`와 같은 꼴)이고 차례대로 `신환` = `{fresh}명` · `다시 온 신환` = `{back}명 ({back ÷ fresh %})` · `총 내원` = `{visits}번` · `1명 평균` = `{visits ÷ fresh}번` · `'{g}' 받은 내원` = `{grpVisits}번` · `1명 평균` = `{grpVisits ÷ fresh}번` · `'{g}' 전환율` = `{grpFresh}명 ({grpFresh ÷ fresh %})`에 작은 둘째 줄 `첫날 {grpFirst} · 나중 {grpFresh − grpFirst}`와 얇은 막대(폭 = `grpFresh ÷ fresh`, 원장님 줄·병원 전체 줄 모두) · `평균 F/U 주기` = `{span ÷ (visits − fresh)}일`이다. `fresh = 0`이면 두 '명' 칸은 괄호 없이 `0명`, 평균 둘은 `–`, 전환율 칸은 둘째 줄·막대 없음이다. `visits = fresh`이면 평균 F/U 주기는 `–`다. 예: `84명` · `61명 (72.6%)` · `402번` · `4.8번` · `133번` · `1.6번` · `63명 (75.0%)` / `첫날 57 · 나중 6` · `9.3일`.
- AC-2574.5: Given 보기, When 만들면, Then 집계 중(`cohort.to < cohort.last`)이면 `partial` = `{M}월 {d}일까지 센 숫자예요. {M}월이 끝나면 굳어요.`(d = `to`의 날), 아니면 null이다. 표 아래 글 = `신환 = {M}월에 비트 신환 표시로 처음 온 환자(한 사람은 한 번), 원장님 = 그 첫날의 원장님 · 총 내원 = 첫날부터 {M}월 {last}일까지 온 날(하루 여러 번 접수해도 1번, 첫날 포함) · '{g}' 받은 내원 = 그중 '{g}' 묶음 처방을 받은 날 · '{g}' 전환율 = 그 기간에 '{g}' 묶음을 한 번이라도 받은 신환 ÷ 신환(첫날 = 첫날 받음, 나중 = 첫날엔 안 받고 나중에 받음) · 평균 F/U 주기 = 다시 온 날 사이 날수의 평균`이다. 계산 줄은 없다.
- AC-2574.6: Given `cohort`가 없는 장(이 기능 전 저장본), When 만들면, Then `missing` = 제목 `이 달은 신환 따라가기 숫자가 아직 없어요`, 글 = who `admin`이면 `그 병원 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 저장돼요.`, `clinic`이면 `비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 저장돼요.`이고 줄은 비고 `partial`은 null이다. 머리 띠·절 제목·작은 글·칸 이름·표 아래 글은 AC-2574.1·2574.2·2574.5와 같다. `cohort`가 있으면 `missing`은 null이다.

### REQ-2575: 신환 따라가기 절 그리기 · 장 수
- AC-2575.1: Given 보기, When 신환 따라가기 절을 그리면, Then `<section data-part="cohort" aria-label="신환 따라가기">` 안에 절 제목과 작은 글 · (집계 중이면) `data-part="cohort-partial"` 한 줄(옅은 글) · 표(`data-part="cohort-table"`, 칸 이름 아홉, 줄마다 색 점 + 이름, 전환율 칸은 글 + 옆 얇은 막대(원장님 줄 = 원장님 색, 병원 전체 = 진한 회색) + 아래 작은 글, `병원 전체` 줄은 굵고 옅은 남색 바탕에 위 선) · 표 아래 옅은 글(`data-part="cohort-note"`)이 있다. `missing`이면 집계 중 줄·표·표 아래 글 대신 `data-part="cohort-missing"` 상자(h4 = 제목, 글)다.
- AC-2575.2: Given 그 달 원장님(1장 원장님 표) 수가 5 이하, When `InjRatePaper`를 그리면, Then article은 하나(`data-sheet="rates"`, aria-label = 머리 띠 제목)이고 머리 띠 제목 = `{YYYY}년 {M}월 원장님별 치료율 · 신환 따라가기`(꼬리표·오른쪽 두 줄은 원장님별 치료율 그대로), 몸 = 원장님별 치료율 절 → 20px 띄고 신환 따라가기 절, 아래 띠 = 쪽 번호 `{N} / {N}`만(계산 줄 없음)이다.
- AC-2575.3: Given 그 달 원장님 수가 6 이상, When `InjRatePaper`를 그리면, Then 원장님별 치료율 장(`data-sheet="rates"`, 쪽 번호 `{N−1} / {N}`) 다음에 따로 `<article data-print-inj="" data-sheet="cohort">`(aria-label = 머리 띠 제목, 머리 띠 = AC-2574.1, 몸 = 신환 따라가기 절, 아래 띠 = 쪽 번호 `{N} / {N}`만)가 있다.
- AC-2575.4: Given 원장님 수 0·1·2 / 3·4 / 5 / 6 / 9, When `injSheetCount`를 부르면, Then 3 / 5 / 6 / 7 / 8이다. 1장·2장 장들의 쪽 번호 오른쪽 수도 이 N이다(왼쪽 수는 지금처럼 1부터).

### REQ-2576: 카드 — 장 차례 · 종이 아래 글
- AC-2576.1: Given 종이가 있는 카드(비트 불러옴 · 저장본), When 그리면, Then 달마다 주차별 현황 장들 → 원장님 비교 장들 → `InjRatePaper`(원장님별 치료율 + 신환 따라가기 — `cohort = injCohort(page, 그 장의 ctx, who)`, who = 저장본 카드면 `saved.who`, 비트 불러옴이면 `clinic`)다. 서버에는 아무것도 쓰지 않는다.
- AC-2576.2: Given 한 달, When 종이 아래 글을 그리면, Then 함께 담기와 상관없이 `[인쇄]를 누르면 이 종이 {N}장(주차별 현황 · 원장님 비교 · 원장님별 치료율 · 신환 따라가기)이 A4 가로로 나와요.`(N = 그 달 장 수)이고, 두 달 이상이면 지금처럼 `최근 3달을 고르면 모두 {N}장이 인쇄돼요.`(합)이다.

## 범위 밖
- 다음 달까지 따라가기(사용자가 그 달 말일로 정함), 원장님 견주기·전월 대비, 주차별 나눔, 신환 따라가기 그래프.
- 3달보다 옛 달 저장본 다시 채우기(통계 탭 비트 불러오기가 저장 묶음 13달을 저장할 때만 채워짐), 표 열쇠·SQL·트리거·저장 표시 바꾸기.
- 의사랑 의원, 도우미·확장 변경, 폰 전용 모양.
