# 요구사항: 다른 병원 통계 통째 보기 (stats-snapshot)

> 기능 ID: `stats-snapshot` · 형식: 요구사항은 `### REQ-4201: 제목`, 수용 기준은 `- AC-4201.1: Given/When/Then`.
> 각 AC 는 테스트 하나 이상으로 검증되어야 하며, 테스트 이름에 AC ID 를 넣는다.
> 시안: `docs/mockups/stats-snapshot/index.html` 1판(2026-12-03 밤 사용자 "ㅇㅇ 둘다 좋고 그 통계 다보는것도 마저해", 승인 a5468785, `notes.md`). 화면 글자·모양은 시안 그대로다(아래 AC가 시안에 없는 것을 정한 곳은 AC가 이긴다). 시안의 지어낸 병원·원장님·시행자 이름·숫자·시각은 자리 채움이다. PC 화면만(폰 전용 모양 없음).
> REQ 번호: 이 기능은 REQ-42xx를 쓴다(REQ-86xx는 revisit-day가 이미 씀). 같은 때 만드는 rx-month-once는 REQ-43xx를 쓰면 겹치지 않는다.

## 배경 / 목표
- 2026-12-03 밤 사용자 "다른병원 통계 모든내용들 내가 볼 수있게 안되나" → "그냥 지금 내가 우리병원통계 볼때 보이는거 다 보이게해줘". 관리자 '보는 의원'(읽기만, 비트 불러오기 없음)에서는 비트로 불러와야만 그려지는 칸(환자 구성 · 시간대별 접수 · 원장님별 환자·매출/예약·전환/진료 · 처방별 신환·재진 · 신환 1명당 · 몇 번까지 받나 평균 · 원장님 보고 문장 · 예약 탭 다시 예약·예약 빈자리)이 빈 상자다.
- 결정(사용자, 2026-12-03 밤):
  - 기간 단추·달마다 통째 저장: 그 병원 비트 PC가 최근 7일·30일·90일·12개월과 이번 달·앞 11달의 비트 칸 결과(화면이 그리는 값 그대로, 집계만)를 저장하고, 보는 의원은 그 기간에서 그 병원 화면과 똑같이 본다. 직접 고른 기간·해 고르기는 지금처럼 일부만.
  - 비트 읽기: 매일은 6달치만(7·30·90일·이번 달), 12개월·끝난 달은 달이 바뀐 뒤 한 번 2년치.
  - 신환 1명당: 저장하고 5명 미만 줄도 그대로 보기(ADR-032 바꿈). 환자 구성 동네 줄 5명 미만 접기는 지금 규칙 그대로.
  - 확인 필요 자료: 경고와 함께 저장(관리자도 같은 경고).
  - 오래된 저장본: 날짜 안내와 함께 보기.
  - 예약 탭 다시 예약·예약 빈자리: 관리자에게 이름 없는 개수만(ADR-046 바꿈, 다시 예약 표시는 DB 안에서 셈).
  - 원장님별 진료(room-rx): 저장해서 보기.
  - 도우미 변경 없음. 모으기는 지금 '저절로 올리기'(ADR-048, 원장 길 + 데스크 길 ADR-049)의 마지막 할 일로만.
- 환자 자료는 의원 PC 밖으로 나가지 않는다(ADR-020): 저장본은 Worker가 이미 화면에 주는 합계(묶음 이름·원장님 이름·처방 코드·수·금액)뿐이고 차트번호·환자 번호·환자별 날짜·주소 앞부분·생년월일은 없다.

## 용어
- 저장본: 표 `stats_snapshots`의 한 줄. 열쇠 = 병원 + 기간 열쇠 + 칸.
- 기간 열쇠: `q7d`·`q30d`·`q90d`·`q12m`(빠른 단추 넷) · `m01`~`m12`(달 번호 고리 — 그 번호 달 하나, 줄 몸의 기간이 어느 해 달인지 정한다) · `all`(기간과 상관없는 칸).
- 칸: `bit`(환자 구성·시간대별 접수·원장님별 환자·매출·Block 전환·원장님별 Block 전환·신환 1명당 기간 값·확인 건수) · `split`(처방별 신환·재진) · `rx`(원장님별 진료와 그때 실은 만든 줄) — 이 셋은 `q*`·`m*` 열쇠만 · `wide`(몇 번까지 받나·달마다 신환 1명당) · `report`(보고 문장 숫자) — 이 둘은 `all`만.
- 자료 끝 날(as_of): 저장본을 센 비트 자료의 마지막 날 = 읽은 끝 날(매일 일은 어제, 달마다 일은 지난달 말일).
- 매일 줄: `q7d`·`q30d`·`q90d`의 칸, 이번 달 `m` 열쇠의 칸, `all`의 `report`. 달마다 줄: 나머지(`q12m`, 지난 11달 `m` 열쇠, `all`의 `wide`).
- 오래됨: 매일 줄은 자료 끝 날 < 어제, 달마다 줄은 자료 끝 날 < 지난달 말일(보는 사람의 한국 날짜 기준).
- 고리 달: 이번 달 − 11달 ~ 이번 달(열두 달).
- 서명(sig): 저장할 때 실은 처방 묶음 열쇠·Block/물리치료 묶음 열쇠·원장님 만든 줄의 해시(`s` + 16진 16자). 묶음·줄을 바꾸면 달라져 다시 저장한다.
- 어제: 한국 날짜 오늘의 전날(저절로 올리기 `fillRange`의 끝 날).

## 요구사항

### REQ-4201: 저장 표 `stats_snapshots` · 데스크 함수 · 데스크 만든 줄 읽기 (SQL)
- AC-4201.1: Given migration `supabase/migrations/20261204000000_stats_snapshots.sql`, When 넣으면, Then 표 `public.stats_snapshots`(hospital_id uuid 기본 `my_hospital_id()` · hospitals 지우면 같이 지움, period_key text `^(q7d|q30d|q90d|q12m|m(0[1-9]|1[0-2])|all)$`, part text ∈ {bit, split, rx, wide, report}, as_of date ≥ 2020-01-01, span jsonb, sig text `^s[0-9a-f]{16}$`, body jsonb, updated_at timestamptz 기본 now(), 기본 열쇠 (hospital_id, period_key, part))가 있다. 검사(모두 `is true`로 감쌈): period_key가 `all`이면 part ∈ {wide, report}이고 아니면 part ∈ {bit, split, rx} · span은 객체이고 글자 256바이트 이하 · body는 객체이고 `v` = 1이고 글자 크기가 칸마다 bit 131,072 · split 262,144 · rx 1,048,576 · wide 65,536 · report 32,768바이트 이하. 틀리면 넣기·고치기가 23514로 실패한다.
- AC-4201.2: Given 권한, When 부르면, Then RLS가 켜져 있고 public·anon·authenticated의 기본 권한을 모두 거둔 뒤 authenticated에 읽기와 여섯 칸(period_key·part·as_of·span·sig·body) 넣기·고치기만 준다(지우기 권한·정책 없음, hospital_id·updated_at 쓰기 없음). 승인된 의원 원장은 자기 병원 줄만 읽고 넣고 고친다(정책 `내 병원 통째 저장본 읽기`·`넣기`·`고치기`). 데스크·승인 대기·거절·병원 없음은 0줄이고 넣기는 42501, anon은 아무것도 못 한다.
- AC-4201.3: Given 관리자가 다른 의원을 보는 중(`x-ssk-view`), When 읽으면, Then 보는 의원 줄만 보이고(내 줄은 숨김) 넣기·upsert는 42501, 고치기는 0줄이다(정책 `관리자 보는 의원 읽기` · restrictive `보는 중에는 그 의원만 · 쓰기 없음`, admin_view.sql ⑤와 같은 글자).
- AC-4201.4: Given 같은 병원·기간 열쇠·칸에 줄이 있고, When 고치기(upsert 포함)가 오면, Then sig가 같고 새 줄의 as_of가 옛 줄보다 이르면 옛 줄을 그대로 둔다(updated_at도 그대로). 그 밖(as_of가 같거나 늦거나 sig가 다름)이면 새 줄로 바꾸고 updated_at = 지금(서버 시각)이다. 트리거 함수 `stats_snapshots_keep_newer`는 누구에게도 실행 권한이 없다.
- AC-4201.5: Given 데스크 함수 `desk_snapshot_marks()`·`desk_upsert_snapshots(p_rows jsonb)`, When 부르면, Then 병원은 함수 안 `my_desk_hospital_id()`로만 정하고(병원 id 인자 없음) 원장·데스크 아님·승인 전 병원 데스크·보는 중이면 42501(인자 검사보다 먼저), p_rows가 null·배열 아님이면 22023이다. marks는 데스크 병원 줄마다 period_key·part·as_of·sig·span·updated_at만(몸 없음, period_key·part 차례) 주고, upsert는 줄마다 여섯 칸을 데스크 병원 줄로 넣거나 고친다(줄의 hospital_id·updated_at 열쇠는 쓰지 않음, 표 검사·AC-4201.4 트리거 그대로, 한 줄이라도 틀리면 아무것도 안 바뀐다). 두 함수는 authenticated만 실행한다(PUBLIC·anon 못 함).
- AC-4201.6: Given 표 `stats_doctor_lines`(원장님 만든 줄), When 데스크가 읽으면, Then 데스크 병원 줄을 읽는다(정책 `데스크 만든 줄 읽기`, `my_desk_hospital_id()`). 데스크는 넣기·지우기를 못 하고(42501·0줄) 원장·보는 중 정책은 그대로다.
- AC-4201.7: Given migration 파일, When 두 번 붙여 넣으면, Then 오류 없이 그대로다(표는 없을 때만 만들고, 함수는 같은 글로 바꿔 쓰고, 트리거·정책은 지우고 다시 만들고, 권한은 거두고 다시 준다). `my_hospital_id()`는 C1 글자 그대로 다시 만들고 다른 공용 함수는 만들지도 바꾸지도 않는다. 머리 주석에 실행 방법·먼저 들어가 있어야 할 migration·관문(이 파일 먼저, 그다음 사이트)·무엇을 왜·권한을 적는다.

### REQ-4202: 공용 — 형 · 기간 열쇠 · 저장본 검사 · 저장소 · 순수 함수
- AC-4202.1: Given `lib/snapshot/keys.ts`, When 오늘이 2026-12-03이면, Then `ringMonths` = 2026-01 ~ 2026-12(옛 달부터 12개), `monthKeyOf('2026-11')` = `m11`, `dayRead` = 2026-06-01 ~ 2026-12-02(오늘 − 180일이 든 달 1일 ~ 어제), `monthRead` = 2025-01-01 ~ 2026-11-30(이번 달 − 23달 1일 ~ 지난달 말일, 800일 이하), `lastMonthEnd` = 2026-11-30이다. `isDayRow`는 q7d·q30d·q90d의 칸, 이번 달 m 열쇠의 칸, all의 report만 참이고, `isStale`은 매일 줄이면 as_of < 어제, 달마다 줄이면 as_of < 지난달 말일일 때 참이다.
- AC-4202.2: Given `components/stats/snapshot/spans.ts`의 `snapshotJobs(today, 'day' | 'month')`, When 부르면, Then 열쇠마다 통계 화면과 같은 기간(빠른 단추 = `statsRange`, 달 = `rangeOf(today, { kind: 'month', unit: 'day', month }, false)`)을 주고 span = { from: current.from, to: min(current.to, 읽은 끝), prevFrom: previous.from, prevTo: previous.to }다. 'day'는 q7d·q30d·q90d와 이번 달(오늘이 1일이면 이번 달 없음), 'month'는 고리 달 가운데 지난 11달과 q12m이다. `keyOfChoice(choice, today)`는 '7d'·'30d'·'90d'·'12m' → q7d·q30d·q90d·q12m(month null), 고리 안 달 고르기 → 그 m 열쇠와 그 달, 고리보다 옛 달 → old, 해 고르기·직접 날짜 → custom이다.
- AC-4202.3: Given `validateSnapshotRow(value)`, When 부르면, Then 줄 모양(key·part·asOf·span·sig·body 여섯 열쇠만)·기간 열쇠와 칸 짝(AC-4201.1과 같음)·asOf 날짜·span(from ≤ to ≤ asOf, prevFrom·prevTo는 둘 다 null이거나 둘 다 날짜이고 prevFrom ≤ prevTo, all은 둘 다 null, m 열쇠는 from이 그 번호 달 1일)·sig 모양·body `v` 1·칸마다 크기 한도를 보고, 하나라도 틀리면 null, 맞으면 정해 둔 열쇠만 남긴 새 값을 준다. 크기는 DB `octet_length(body::text)`와 같은 셈인 지금 `jsonbBytes`(`src/lib/payload/jsonbText.ts`, uisarang AC-8808.2 꼴)로 재고 AC-4201.1과 같은 바이트까지 받는다(한도 N바이트 몸은 지나고 N + 1바이트 몸은 걸린다).
- AC-4202.4: Given bit 칸 몸, When 검사하면, Then 열쇠는 v·mix·hours·doctors·sunap·sunapDoctors·period·checks뿐이다. mix의 all·new는 환자 구성 모양(줄 라벨은 글자 검사 `isText`를 지나고 수는 0 이상 정수, share 0~1, previous는 row 줄만 수, 동네 두 목록(city·town)의 row 줄은 5명 이상이고 rest 줄 라벨은 `그 밖 N곳`; 연령대·보험 줄은 5명 미만도 받음), hours는 시(0~23 오름)·요일 줄(1~7, 칸 수 = 시 수)·unknown·peak, doctors는 single 또는 표(원장님 이름·수·금액 정수·perVisit·share), sunap은 지금 Block 전환 아홉 칸 검사, sunapDoctors는 sunap이 있을 때만(원장님 코드·이름·아홉 칸), period는 null 또는 신환 1명당 기간 값(from ≤ to 날짜, n 0 이상 정수이고 n = 0이면 lines [], average·perVisit는 안전한 정수(음수 가능 — 환불), times는 0 이상 유한 수, 줄마다 groups = 묶음 열쇠 목록 또는 null(그 밖)·n 1 이상 정수(5명 미만 줄도 받음)·average 안전한 정수(음수 가능), 50줄까지), checks는 noChart·duplicate·noFirst 0 이상 정수다. 하나라도 틀리면 줄이 null이다.
- AC-4202.5: Given split·rx 칸 몸, When 검사하면, Then split은 null 또는 처방별 신환·재진(from·to = 줄 span의 from·to, 수 0 이상 정수, 처방 줄은 코드 검사 `isCode`·이름 글자 검사, 2,000줄까지)이고, rx는 원장님별 진료(`one` 또는 `ready` — 원장님 이름 목록, 모든 칸 배열 길이 = 원장님 수, 수는 0 이상 정수, 총투여량 양은 0 이상 유한 수 또는 null, 달 칸 열쇠 `YYYY-MM`, 묶음 열쇠 `GROUP_ID`, 처방 코드 `isCode`, 신환 재방문 줄 번호 < 만든 신환 줄 수, 총투여량 줄 번호 < 만든 양 줄 수)와 그때 실은 만든 줄(fresh·dose마다 `validateDoctorLine`과 같은 이름·코드 검사)이다.
- AC-4202.6: Given wide·report 칸 몸, When 검사하면, Then wide는 dropoff(null 또는 몇 번까지 받나 줄 — 지금 `dropoffLineOf` 검사, 같은 묶음 한 번)와 values(null 또는 달마다 신환 1명당 — 달 오름·25달까지·to는 그 달 안, 수 규칙은 AC-4202.4 period와 같음)이고, report는 daily 한 벌(period = asOf)과 monthly 두 벌(period = asOf가 든 달, 그 앞 달)이며 벌마다 `ok: true`(열쇠 = ok·period·수·금액·treatments·laCodes·financeUnconfirmed·notes, 있으면 financeUnconfirmedReason; 수는 0 이상 정수, 금액은 안전한 정수, 치료 다섯 칸, laCodes는 코드 `isCode`·건수 0 이상 정수로 500개까지(도우미 MaxLaCodes), financeUnconfirmed 참/거짓, notes는 20개까지 각 300자 이하·제어 글자 없음·`hasPrivateShape` 아님 — `isText`의 100자 한도를 쓰지 않음, financeUnconfirmedReason은 notes와 같은 글 검사) 또는 `ok: false`(period·reason — notes와 같은 글 검사)다. 도우미가 실제로 주는 notes 글(`helper/src/Precheck.Core/Stats/StatsReport.cs`의 Notes.Add 글 그대로)로 만든 벌이 지난다.
- AC-4202.7: Given `forSave.ts`, When 저장 줄을 만들면, Then `keyRows`는 섹션 답이 ready가 아니면 []이고, ready면 bit 줄(환자 구성 all·new를 `foldRegions`로 접음 — 동네 두 목록에서 5명 미만 row 줄을 빼서 rest 줄 하나로 더하고(없으면 row 줄 뒤에 새로) 라벨 `그 밖 N곳`(N = 원래 rest 곳 수 + 뺀 줄 수, 세 자리 쉼표), share = 명 ÷ 전체 명, previous null; 연령대·보험은 그대로)·split 줄(답이 split이면 split, 아니면 null — text·headline·days는 저장하지 않음)·rx 줄(섹션 답에 doctorRx가 있을 때만, 실은 만든 줄과 함께)을 주며, 줄마다 `validateSnapshotRow`를 지나야 남는다(bit 줄이 걸리면 그 열쇠는 []). `reportRow`는 어제 일일 벌(period = asOf)과 그 달·앞 달 월말 벌이 다 있을 때만 줄을 주고, `wideRow`는 섹션 답의 dropoff·values(없으면 null)로 줄을 준다. `snapshotSig`는 처방 묶음 열쇠 차례·Block·물리치료 묶음 열쇠(없으면 null)·만든 줄을 JSON 글로 FNV-1a 64비트 해시한 `s` + 16진 16자이고, `linesOfSaved`는 저장된 만든 줄을 차례 그대로 fresh·dose의 이름·코드로 나눈다.
- AC-4202.8: Given `compose.ts`의 `composeSnapshot(rows, want, today)`, When 읽은 줄로 부르면, Then report = all의 report 줄(없으면 null, numbers = daily·monthly, updatedAt·asOf·stale)이고, key = want가 custom·old면 그대로, 아니면 want 열쇠의 bit 줄이 없거나 그 달이 아니면 none, 있으면 ready다. 같은 열쇠의 split·rx 줄은 asOf·span·sig가 모두 bit 줄과 같을 때만 쓰고(아니면 없는 것으로 봄 — 앞 저장에서 남은 줄), all의 wide 줄은 sig가 bit 줄과 같을 때만 쓴다. ready = bit(섹션 ready 모양 — bit 줄의 mix·hours·doctors, sunap·sunapDoctors·period는 null이 아니면 넣고, 쓸 수 있는 rx 줄이 있으면 doctorRx, 쓸 수 있는 wide 줄이 있으면 null 아닌 dropoff·values) · split(쓸 수 있는 split 줄의 split이 있으면 `{ kind: 'split', split, days: [], text: formatRxVisitSplit('', split), headline: rxVisitHeadline(split) }` 없으면 null) · lines(쓸 수 있는 rx 줄의 만든 줄 또는 null) · checks · updatedAt·asOf · stale(`isStale`)이다.
- AC-4202.9: Given `lib/storage/snapshots.ts`, When 부르면, Then `saveSnapshots(rows, { desk? })`는 모든 줄을 `validateSnapshotRow`로 본 뒤(하나라도 걸리면 보내지 않고 `E-STATS-SAVE-FAILED`) 원장은 표 upsert(onConflict `hospital_id,period_key,part`, 여섯 칸), 데스크는 `desk_upsert_snapshots`로 한 번에 보낸다. `readSnapshots(keys)`는 그 열쇠들의 줄(보는 중이면 그 의원 것)을 1,000줄씩 다 읽어 검사를 지난 줄만 주고, `readSnapshotMarks({ desk? })`는 원장은 표의 몸 없는 다섯 칸, 데스크는 `desk_snapshot_marks`로 표시를 준다. 읽기 실패는 `E-STATS-READ-FAILED`, 저장 실패는 `E-STATS-SAVE-FAILED` 번호를 가진 오류로 던진다.

### REQ-4203: 저절로 올리기 — 매일 · 달마다 통째 저장
- AC-4203.1: Given 저절로 올리기 계획(`uploadPlan`)과 통째 저장 표시·서명(`snap`), When 그날 처음 열기(firstToday)이고 매일 일의 마지막 저장 줄인 (q7d, bit) 표시가 없거나 sig가 다르거나 as_of < 어제이면, Then 할 일 `{ kind: 'snap-day', read: dayRead(today) }` 하나를 더한다. 다른 매일 줄(q30d·q90d·이번 달 m·all report)의 표시로는 할 일을 만들지 않는다(그 줄이 걸려도 매일 더 읽지 않는다 — 다음 날 6달 읽기 때 다시 해 봄).
- AC-4203.2: Given 같은 계획, When firstToday이고 달마다 일의 마지막 저장 줄인 (q12m, bit) 표시가 없거나 sig가 다르거나 as_of < 지난달 말일이면, Then 할 일 `{ kind: 'snap-month', read: monthRead(today) }` 하나를 더한다. 다른 달마다 줄의 표시로는 할 일을 만들지 않는다(2년 읽기는 달마다 한 번 — q12m이 저장되면 그 달에는 다시 하지 않음). 두 할 일은 정렬한 매출·통계 일과 주사치료 현황 일 뒤 맨 끝에 snap-day, snap-month 차례로 온다. snap이 없으면(표시·만든 줄·묶음을 읽지 못함) 통째 저장 일은 없다.
- AC-4203.3: Given snap-day 할 일, When 돌면, Then 그 읽기를 지금 통계 읽기와 같이(`stats.rows` → `requestLoad` keep·처방 묶음·Block 묶음) Worker에 남기고, `snapshotJobs(today, 'day')`의 열쇠마다(이번 달 m → q90d → q30d, 그다음 all report, q7d 맨 끝) `requestSections`(span·견줄 기간·Block 묶음·만든 줄)와 `requestSplit`(span)을 물어 `keyRows`로 만든 줄을 열쇠마다 한 번씩 저장한다. 자료가 확인 필요(quality incomplete)여도 저장하고 bit 줄 checks에 그 건수를 싣는다. 섹션 답이 ready가 아니거나 줄이 검사에 걸리거나 저장이 실패한 열쇠는 건너뛰고 다음 열쇠로 간다(q7d는 그래도 맨 끝에 해 본다).
- AC-4203.4: Given snap-month 할 일, When 돌면, Then 같은 방식으로 읽어 지난 11달 m 열쇠(옛 달부터) → all wide(q12m 섹션 답의 `wideRow`) → q12m 차례로 저장한다. 섹션 답이 ready가 아니거나 줄이 검사에 걸리거나 저장이 실패한 열쇠는 건너뛰고 이어 하며 q12m은 그래도 맨 끝에 해 본다. 열쇠 사이마다 5분 한도(RUN_MS)를 보고 넘었으면 남은 열쇠(q12m 포함)는 두고 끝낸다(q12m이 없으니 다음 날 다시 한다). 섹션 답이 'old-helper'면 그 할 일을 끝내고 이 열기의 남은 snap 할 일도 하지 않는다.
- AC-4203.5: Given 열쇠 저장이 실패하면(`E-STATS-SAVE-FAILED`), When 할 일 안이면, Then 그 열쇠만 건너뛰고 같은 할 일의 다음 열쇠로 가며(AC-4203.3·4203.4) 그 번호는 조각 오류로 마지막 알림에 남는다. 앞선 통계 일이 `E-BIT-DATA-UNSURE`로 멈춰도 남은 할 일 가운데 통째 저장 일은 하고(다른 일은 건너뜀) 마지막 알림의 오류는 `E-BIT-DATA-UNSURE` 그대로다.
- AC-4203.6: Given 원장 길·데스크 길(AutoUpload), When 길을 고르면, Then 원장 길은 `readSnapshotMarks()`·`readDoctorLines()`·`saveSnapshots(rows)`, 데스크 길은 `readSnapshotMarks({ desk: true })`·`readDoctorLines()`·`saveSnapshots(rows, { desk: true })`를 쓴다. 읽기(`readAll`)는 이 둘을 다른 읽기와 함께 하고 실패는 null로 받아 통째 저장 일만 빠진다. `UploadAccess`에 이 셋이 없으면(옛 호출) 통째 저장 일이 없고 지금 일은 그대로다. 보는 중이거나 확장 통로가 없으면 지금처럼 아무것도 하지 않는다.

### REQ-4204: 보는 의원 화면 — 저장본으로 비트 칸 채우기 · 상태 줄 · 빈 상자 · 경고
- AC-4204.1: Given 관리자가 비트 의원을 보는 중(읽기만, 의사랑 아님)이고 이 창에서 불러오지 않았으면, When 통계 탭을 열거나 기간을 바꾸면, Then `useSavedSnapshot`이 `keyOfChoice`의 열쇠와 `all`의 줄을 읽고(custom·old면 `all`만) 늦게 온 앞 답은 버린다. 그 병원 화면·보는 중이 아닌 화면·의사랑 의원은 읽지 않고 지금 그대로다.
- AC-4204.2: Given 저장본이 ready, When 그리면, Then 비트 칸 값(bit)은 저장본 섹션 값, 처방별 신환·재진은 저장본 split(없으면 지금처럼 저장된 숫자 합), 원장님별 진료의 실은 줄(asked)은 저장본 만든 줄이고, 저장된 숫자 합(sums)은 넘기지 않는다. 그래서 환자 구성·시간대별 접수·원장님별 세 카드·처방별 신환·재진·신환 1명당·몇 번까지 받나·예약·전환 Block 전환이 그 병원 화면과 같은 값으로 그려진다. 읽는 중이면 비트 칸은 기다림(칸 제목만)이다.
- AC-4204.3: Given 보는 중, When 상태 한 줄을 그리면, Then '저장된 숫자' 칸 뒤에 이름 '비트 자료' 칸이 온다: ready면 말 `{저장 시각} 저장`(예 '12월 3일 08:52 저장', stampOf)·뒷글 ` · {자료 끝 날}까지 숫자`(예 ' · 12월 2일까지 숫자'), 오래됨이면 같은 말에 색 part·뒷글 ` · {자료 끝 날}까지 숫자 · 그 병원 비트 PC가 웹앱을 열면 새로 저장돼요`, none이면 '아직 저장된 숫자가 없어요'·' · 그 병원 비트 PC가 웹앱을 처음 여는 날 저장돼요', custom이면 '직접 고른 기간은 저장하지 않아요'·' · 빠른 단추나 달을 고르면 보여요', old면 '이 달은 저장하지 않았어요'·' · 이번 달과 앞 11달만 저장해요', 읽기 실패면 '저장된 숫자를 읽지 못했어요'·' · 인터넷 연결을 확인하고 다시 열어 주세요'(이 넷은 색 none). 읽는 중에는 이 칸이 없다.
- AC-4204.4: Given 보는 중이고 저장본이 ready가 아니면, When 비트 전용 칸이 빈 자리 상자(BitEmpty)를 그리면, Then 상자 글은 갈래마다 none = '아직 저장된 비트 숫자가 없어요' · '그 병원 비트 PC가 웹앱을 처음 여는 날 저장돼요.', custom = '이 기간은 비트 숫자를 저장하지 않아요' · '최근 7일·30일·90일·12개월 단추나 이번 달과 앞 11달 중 한 달을 고르면 그 병원 화면과 똑같이 보여요.', old = '이 달은 비트 숫자를 저장하지 않아요' · '이번 달과 앞 11달만 저장해요.', 읽기 실패 = '저장된 비트 숫자를 읽지 못했어요' · '인터넷 연결을 확인하고 다시 열어 주세요. 오류 번호 E-STATS-READ-FAILED'이고 단추가 없다. 읽는 중에는 상자를 그리지 않는다. [보고] 탭의 상자는 report 줄 기준이다(읽는 중·실패는 위와 같고, 줄이 없으면 none 글).
- AC-4204.5: Given 저장본이 ready이고 checks 합이 0보다 크면, When 그리면, Then 상태 한 줄 아래·탭 줄 위에 경고 카드(role status, IncompleteCard와 같은 경고 바탕, 아이콘은 시안대로 상태 줄 'part'의 반달 그림을 경고 색으로)가 제목 '그 병원 비트 자료에 확인할 기록이 있어요'와 글 `{건수들}이 있어요. 그 병원 비트에서 이 기록을 고치면 다음 저장부터 맞춰져요.`(건수들 = 0보다 큰 것만 '차트번호 없는 내원 N건' · '중복 내원 N건' · '첫 내원을 못 찾은 환자 N명'을 ' · '로 이음)를 보인다. 0이면 카드가 없다.
- AC-4204.6: Given 이 창에서 비트로 불러왔거나(loads > 0) 보는 중이 아니면, When 그리면, Then 저장본을 쓰지 않고 지금 화면 그대로다(상태 줄·빈 상자·보고·경고 모두).
- AC-4204.7: Given 보는 중(읽기만)이고 [원장님별] 탭 '원장님별 진료' 카드가 저장본으로 채워졌으면, When 그리면, Then [묶음 고치기] 단추·링크와 '신환 재방문'·'총투여량'의 줄 만들기 상자(코드 찾기·더하기·빼기·다시 읽기)를 그리지 않고(`WriteOnly`, '묶음별 추세' 카드와 같은 규칙) 그 병원이 이미 만든 줄의 숫자만 보인다. 보는 중이 아니면 지금 그대로다(사진 확인에서 찾음).

### REQ-4205: 보는 의원 화면 — 원장님 보고 문장
- AC-4205.1: Given 보는 중이고 all의 report 줄이 있으면, When [보고] 탭 보고 칸을 그리면, Then 저장한 숫자로 보고 글을 만든다(기간 고르기와 상관없음). 보고 칸의 오늘은 저장한 날(자료 끝 날 + 1일)이고, 고르기 단추 글은 지금 그대로('어제 일일보고'·'이번 달 월말보고'·'지난달 월말보고')이며 '오늘 일일보고'가 없고 숫자가 없는 보고(1일에 저장한 '이번 달 월말보고')도 없으며 처음 눌린 것은 '어제 일일보고'다([고른 기간 보고]가 있으면 그것이 처음 — 지금 규칙).
- AC-4205.2: Given 저장한 보고를 그리면, When 날짜 줄·안내 줄을 그리면, Then '이번 달 월말보고' 날짜 줄은 `{그 달 1일} – {자료 끝 날}`(뒤 '· 오늘까지 불러온 숫자예요' 없음)이고, 보고 글 아래에 `{저장 시각} 저장한 숫자예요. 오늘 보고는 그 병원 비트 PC에서만 볼 수 있어요.`(예 '12월 3일 08:52 저장한 숫자예요. …') 한 줄이 있다. 어제·지난달 날짜 줄과 보고 글·[복사]는 지금 그대로다.
- AC-4205.3: Given 보는 중이 아니거나 이 창에서 불러왔으면, When 보고 칸을 그리면, Then 지금 그대로다('오늘 일일보고' 있음, 안내 줄 없음).

### REQ-4206: 예약 탭 다시 예약 · 예약 빈자리 — 관리자에게 이름 없는 숫자 칸 (SQL + 화면)
- AC-4206.1: Given migration `supabase/migrations/20261204010000_admin_calendar_slots.sql`, When 관리자가 `admin_calendar_rows('calendar_slots', 병원들, from, to)`를 부르면, Then 승인된 의원의 그 기간 예약 줄마다 day·staff_id·staff_name·kind_id·kind_name·status·auto·start_min·len_min·charted·rebook만 jsonb로 준다(이름·차트번호·메모·전화 칸 없음, (병원, 날, id) 차례). charted = 차트번호가 null도 빈 글도 아님, rebook = charted이고 같은 병원·같은 시행자(둘 다 없음 포함)·같은 차트번호의 취소 아닌 다른 예약이 그날 + 1 ~ + 14일 안이고 p_to 이하에 있음이다.
- AC-4206.2: Given 같은 함수, When 관리자가 아니면 42501(인자보다 먼저), 종류가 'calendar_slots'가 아니거나 날짜 null·뒤바뀜·400일 이상·병원 0곳 또는 30곳 넘음이면 22023이다. 함수는 authenticated만 실행하고 정의자·search_path ''이며, 두 번 붙여 넣어도 그대로다. 표·정책·다른 함수는 바꾸지 않는다. 머리 주석에 실행 방법·먼저 들어가 있어야 할 migration·관문(이 파일 먼저, 그다음 사이트)·무엇을 왜·권한을 적는다(AC-4201.7과 같은 글자 시험).
- AC-4206.3: Given `rebookRates`, When 줄에 mark(charted·rebook)가 있으면, Then 대상은 '왔음'·charted·(오늘 − 14일)까지이고 다시 예약은 mark.rebook이다. 같은 예약 줄을 차트번호로 센 값과 DB 규칙으로 표시한 줄(차트번호 없음)로 센 값이 같다. mark가 없는 줄은 지금 셈 그대로다.
- AC-4206.4: Given `readAdminRows`, When 종류 'calendar_slots'면, Then `admin_calendar_rows`를 부르고(다른 종류는 지금 함수), 함수가 없으면(PGRST202·42883) `missing` 오류다. 보는 중 브라우저 거르기 목록 `VIEW_READ_RPCS`에 `admin_calendar_rows`가 있다.
- AC-4206.5: Given 보는 중(useViewing), When 예약 칸을 읽으면, Then 지금 숫자 칸과 함께 같은 12달의 `calendar_slots`(→ 차트번호 없는 CalSlotRow + mark)와 빈자리 기간(오늘 앞 56일)의 `calendar_allday`(→ 휴무 줄, 메모는 버림)를 읽어 slots로 준다. 틀린 줄은 뺀다. 함수가 없으면 slots를 주지 않고(지금처럼 칸 없음), 그 밖 실패는 slots만 failed다.
- AC-4206.6: Given 보는 중, When 예약 칸을 그리면, Then 시행자 표의 '다시 예약' 칸과 그 설명 `다시 예약 = 와서 치료받은 환자 가운데 14일 안에 같은 시행자 예약이 또 잡힌 비율(최근 12달)`, '예약 빈자리' 카드가 그 병원 화면과 같은 값으로 보인다(보는 중 숨김을 없앰).

## 시안과 다른 곳
- 보고 고르기 단추 글: 시안은 줄인 '어제'·'이번 달'·'지난달'이지만 화면은 지금 글 그대로 '어제 일일보고'·'이번 달 월말보고'·'지난달 월말보고'다(AC-4205.1).

## 범위 밖
- 직접 고른 기간·해 고르기의 통째 저장(지금처럼 저장된 숫자로 그리는 칸만 보이고 비트 칸은 custom 상자).
- 그 병원의 비트 없는 PC(휴대폰·데스크 PC)에서 저장본 보기 — 이번에는 관리자 보는 중만.
- 통계 탭 비트 불러오기 때 저장(모으기는 저절로 올리기만).
- 도우미·확장 변경, 새 서버 경로, 관리자 '의원 비교' 화면에 저장본 넣기.
- 12개월 저장본의 이번 달 부분: 달이 바뀐 뒤 한 번 저장하므로 q12m에는 이번 달 날이 없다(상태 줄의 자료 끝 날로 보인다).
- 오늘 일일보고(그 병원 비트 PC에서만).
- 오래된 저장본 지우기(표는 열쇠 고리라 줄 수가 병원마다 많아야 50줄).
