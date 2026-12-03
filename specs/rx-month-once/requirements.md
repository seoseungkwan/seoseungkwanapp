# 요구사항: 1회 신환 환자 (rx-month-once)

> 기능 ID: `rx-month-once` · 형식: 요구사항은 `### REQ-n: 제목`, 수용 기준은 `- AC-n.m: Given/When/Then`.
> 각 AC는 시험 하나 이상으로 확인하고, 시험 이름에 AC ID를 넣는다.
> 시안: `docs/mockups/rx-month-once/index.html` 4판(커밋 4ba1f333). 2026-12-03 밤 사용자 승인 "ㅇㅇ 둘다 좋고"(커밋 d01d6274, `notes.md`).
> 화면 글자는 아래 '화면 글자'의 따옴표 안 글과 한 글자도 다르지 않게 쓴다. `{…}`는 채우는 값이다. 따옴표에 없는 배치·크기·색은 시안 그대로다(숫자는 합성이라 예일 뿐이다). 시안과 다르게 정한 곳은 design.md '시안과 다른 곳'에 적는다.

## 배경 / 목표
- 사용자(2026-12-03 밤): "그 달 신환 중 1회 신환한 자 — 예: 충격파를 신환이 했어, 근데 그 다음 그 달 내에 안 왔어 — 따로 분류, 처방은 내가 고를 수 있게". 4판에서 "그 처방 다시 안 하면 1회 신환 환자라 해"로 뜻을 정했다.
- 이미 있는 '신환이 그 처방을 받은 횟수'(first90 REQ-4410, 처방 탭)는 **불러온 날까지** 그 처방을 또 받았나다. 이 기능은 **그 달 말일까지**만 본다. 둘은 따로 두고 지금 칸은 바꾸지 않는다.
- 통계 › 환자 탭의 환자 카드 아래에 새 카드 '1회 신환 환자'를 둔다. 처방은 처방 탭 › 처방 골라 보기에서 고른 것을 쓴다. 맨 앞 [고른 처방 합쳐서]는 고른 처방 전부를 한데 묶어 본다(처음 열면 이것).
- 각 병원이 자기 통계에서 보고, 관리자가 다른 의원을 볼 때도 그 의원이 고른 처방으로 똑같이 본다(관리자 전용 아님, 사용자 확인).
- 환자 자료는 PC 밖으로 나가지 않는다. 서버에는 날마다 처방 줄의 숫자 하나, 고른 처방 묶음 열쇠와 숫자 둘, 셈 끝 날만 더한다.

## 용어
- **신환**: 그날 그 처방 줄의 표시가 신환인 환자(지금 날 줄 처방 줄 `newPatients`와 같다 — 비트 신환 표시, 그 환자의 첫 내원일).
- **그 처방의 1회 신환 환자**(달 M, 처방 X): M의 어느 날 d에 X를 받은 신환 가운데, d 다음 날부터 M의 말일까지 X를 받은 날이 없는 환자. 다른 처방·다른 진료로 다시 온 것은 상관없다. 같은 날 같은 처방 여러 줄은 하루다.
- **고른 처방 합쳐서 1회 신환 환자**(달 M, 고른 처방 묶음 P): M의 어느 날 d에 P 가운데 하나라도 받은 신환(한 사람 한 번) 가운데, d 다음 날부터 M의 말일까지 P 가운데 어느 것도 받은 날이 없는 환자.
- **셈 끝 날**(`monthOnceTo`): 그 날 줄의 숫자를 셀 때 본 마지막 끝난 날과 그 달 말일 중 이른 날. 지난 달 줄은 셈 끝 날 = 그 달 말일일 때만 굳은 숫자다.
- **고른 처방 열쇠**: 고른 처방 코드(codeKey = 대문자, 겹침 뺌, 글자 차례)의 `groupKey`(`t` + 16진수 16자리, treatmentView.ts). 고른 차례·이름과 상관없다.
- **이번 달**: 통계 화면 오늘(`todayOf(range)`)이 든 달. 화면에서 '집계 중'이다.

## 화면 글자 (시안 4판 그대로)
- 카드 제목: "1회 신환 환자"
- 설명(처방 하나 고름): "첫 내원일에 이 처방을 받은 신환 가운데 그 달 말일까지 이 처방을 다시 안 받은 신환을 달마다 봐요. 다른 진료로 다시 온 것은 상관없어요"
- 설명(합쳐서 고름 · 자료 없음 · 고른 처방 없음): "첫 내원일에 고른 처방 중 하나라도 받은 신환 가운데 그 달 말일까지 고른 처방을 하나도 다시 안 받은 신환을 달마다 봐요. 다른 진료로 다시 온 것은 상관없고, 여러 처방을 받은 신환도 한 번만 세요"
- 처방 안내 줄: "처방은 처방 탭 › 처방 골라 보기에서 고른 것이에요."
- 고른 처방 없음 상자: "처방 탭 › 처방 골라 보기에서 처방을 고르면 여기서 볼 수 있어요."
- 자료 없음 상자: "이 기간에 불러온 자료가 없어요."
- 맨 앞 단추: "고른 처방 합쳐서" · 뒤 단추: 고른 처방 이름(`{name}`)
- 머리 줄: "달" · "고른 처방 신환"(합쳐서) 또는 "그 처방 신환"(처방 하나) · "1회 신환 환자"
- 달 칸: "{M}월" · 기간 첫 달이 1일부터가 아니면 "{M}월 {d}일~" · 기간 끝 달이 말일까지가 아니면 "{M}월 ~{d}일" · 둘 다면 "{M}월 {a}일~{b}일". 기간이 두 해에 걸치면 첫 줄과 1월 줄 앞에 "{YYYY}년 "(시안에 없음, design.md '시안과 다른 곳')
- 이번 달 표: "집계 중"
- 신환 칸: "{n}명" · 신환 0이면 "신환 0명" · [고른 처방 합쳐서]에서 그 달에 못 센 날·고르기 바뀐 날이 있으면 "–"(시안에 없음, design.md '시안과 다른 곳')
- 1회 신환 환자 칸: "{a}명 · {p}%"("{a}명"은 굵게, {p} = 비율을 소수 첫째 자리 아래 버린 값의 `toFixed(1)`, RxPickOnce.tsx `rateText`와 같음) · 신환 0이면 "–"(막대 자리 없음) · 셀 수 없으면(신환이 "–"인 달 포함) 빈 막대 + "–"
- 합계: "합계 · 신환 {N}명 중 1회 신환 환자 {A}명({p}%)" · 셀 수 없는 달이 있으면 "합계 · 신환 {N}명 · 1회 신환 환자 –" · [고른 처방 합쳐서]에서 신환이 "–"인 달이 있으면 "합계 · 신환 – · 1회 신환 환자 –"(시안에 없음) · N = 0이면 {p}는 "–"
- 아래 글: "집계 중 = 이번 달(말일이 지나야 숫자가 굳어요). 막대는 그 달 신환 중 1회 신환 환자 비율이에요."
- 못 센 날 글: "이 기간 일부 날은 그 달 말일까지 다시 왔는지를 세기 전에 저장돼 비웠어요. 그 달을 다시 불러오면 보여요."
- 고르기 바뀜 글: "처방 고르기를 바꾼 뒤 아직 다시 불러오지 않은 날은 합쳐 본 숫자를 비웠어요. 이 기간을 다시 불러오면 보여요."
- 시안에 없고 지금 앱 글을 그대로 쓰는 것: 읽는 중 "고른 처방을 읽는 중이에요"(RxPickerSection `READING`과 같은 글), 읽기 실패 오류 `E-STATS-PICK-READ-FAILED`와 [다시 읽기], 의사랑 안내 `UisNote`(`UIS_WHY.block` "환자마다 받은 처방을 알 수 없어요.")

## 요구사항

### REQ-4301: Worker가 날마다 그 달 1회 신환 환자를 센다
- AC-4301.1: Given `aggregate(rows, groups, patientDays, { picks })`(넷째 인자 있음), When 센다, Then 일 칸의 처방 줄마다 `monthOnce` = 그날 그 처방 표시가 신환인 환자 가운데 같은 처방 코드를 받은 다른 날이 (그날, 그 달 말일] 안에 하나도 없는 환자 수다. 예: 11-03 X 신환이 11-20에 X를 또 받으면 세지 않는다 · 12-01에 X를 받으면 센다(다음 달은 보지 않음) · 11-10에 Y만 받으면 센다 · 같은 날 X 두 줄은 하루다. 주·달 칸 처방 줄에는 `monthOnce`가 없다. 넷째 인자가 없으면 어느 칸에도 `monthOnce`·`pickOnce` 열쇠가 없다(지금 결과 그대로).
- AC-4301.2: Given 넷째 인자의 `picks`(코드 목록)가 하나 이상, When 센다, Then 모든 일 칸에 `pickOnce: { newPatients, once }`가 있다. newPatients = 그날 고른 코드(대문자로 맞춤) 줄 가운데 하나라도 표시가 신환인 서로 다른 환자 수(두 처방을 받은 신환도 1), once = 그 가운데 고른 코드를 받은 날이 (그날, 그 달 말일] 안에 하나도 없는 환자 수. 그날 고른 처방 신환이 없으면 `{ newPatients: 0, once: 0 }`. `picks`가 비었으면 `pickOnce` 열쇠가 없다.
- AC-4301.3: Given `loadJob(text, { …, monthOnce })`(`monthOnce: { picks: PickSet | null }`), When 불러온다, Then `aggregate`에 `{ picks: picks?.codes ?? [] }`를 주고 `toDayPayloads(result, { lastDone, pickKey: picks?.key ?? null })`로 날 줄을 만든다. lastDone = `earlier(to, closeToday ? today : today − 1일)`(지금 loadJob과 같은 값). `monthOnce`가 없으면 둘 다 지금처럼 부른다. Worker `load` 메시지의 `monthOnce`는 그대로 loadJob에 간다.
- AC-4301.4: Given `requestLoad(worker, { …, monthOnce })`, When 보낸다, Then 메시지에 `monthOnce: { picks: null }` 또는 `monthOnce: { picks: { key, codes: [...] } }`를 새로 만들어 싣는다(key·codes만, 화면이 준 다른 열쇠는 가지 않음). `monthOnce`를 주지 않으면 메시지에 열쇠가 없다(지금 모양 — 대시보드 비트 읽기 readBitDays는 주지 않아 그대로다).
- AC-4301.5: Given Worker 답, When 보면, Then 날 줄에 더해진 것은 정수(`monthOnce`·`pickOnce.newPatients`·`pickOnce.once`), 날짜 하나(`monthOnceTo`), 열쇠 글자 하나(`pickOnce.key`)뿐이고 환자 번호·차트번호·날짜 목록은 없다.

### REQ-4302: 날 저장 줄 모양 · 검사 · 저장
- AC-4302.1: Given `toDayPayloads(result)`(둘째 인자 없음), When 만든다, Then 지금과 같다(파일 길 SourcePicker 그대로). Given 둘째 인자 `{ lastDone, pickKey }`, Then 날 줄마다 `monthOnceTo` = earlier(lastDone, 그 달 말일)이고, 처방 줄 가운데 `newPatients` > 0인 줄에만 칸의 `monthOnce`를 옮기고(0인 줄에는 열쇠 없음), pickKey가 글자이고 칸에 `pickOnce`가 있으면 `pickOnce: { key: pickKey, newPatients, once }`를 둔다. monthOnceTo가 그날 − 1일보다 앞이 되는 줄에는 세 칸 모두 두지 않는다.
- AC-4302.2: Given 날 줄 값, When `validateDayPayload`로 보면, Then `monthOnceTo`·`pickOnce`·처방 줄 `monthOnce`가 없는 줄은 지금처럼 받고, 있으면 다음을 모두 지켜야 받는다(하나라도 어긋나면 null): `monthOnceTo`는 YYYY-MM-DD이고 그날 − 1일 ≤ monthOnceTo ≤ 그 달 말일 · `monthOnce`는 정수이고 0 ≤ monthOnce ≤ 그 줄 newPatients이며 그 줄에 `once`가 있으면 once ≤ monthOnce · `monthOnce`나 `pickOnce`가 있으면 `monthOnceTo`도 있다 · `pickOnce`는 열쇠가 정확히 key·newPatients·once이고 key는 `^t[0-9a-f]{16}$`, 두 수는 0 이상 정수, once ≤ newPatients, newPatients ≤ 그날 처방 줄 newPatients 합. 돌려주는 값은 아는 열쇠만 새로 만든다.
- AC-4302.3: Given `saveStats`에 갈 날 줄이 표 한도(65,536바이트)를 넘으면, When 줄이기, Then 지금처럼 `again`을 먼저 빼고, 그래도 넘으면 처방 줄의 `monthOnce`를 모두 뺀다(`monthOnceTo`·`pickOnce`는 남긴다 — 그 날 처방별 숫자만 화면에서 '–'). 그래도 넘으면 지금처럼 실패다.
- AC-4302.4: Given 나눠 읽기 조각(`partSave`), When 저장할 줄을 고른다, Then `monthOnceTo`·`pickOnce`·`monthOnce`는 어느 조각이든(read가 save 끝 뒤까지 읽은 조각도) 그대로 둔다. 셈 끝 날이 얼마나 셌는지를 스스로 적기 때문이다(first90 AC-4409.3의 `once` 빼기는 그대로).
- AC-4302.5: Given 고른 처방 목록, When `pickSetOf(picks)`, Then 비었으면 null, 아니면 `{ key: groupKey(codes), codes }`(codes = codeKey·겹침 뺌·글자 차례)다. 차례·대소문자가 달라도 열쇠가 같다.

### REQ-4303: 통계 화면 비트 불러오기에 고른 처방 싣기
- AC-4303.1: Given 통계 화면 [비트에서 불러오기](나눠 읽기 포함), When 시작하면, Then 고른 처방을 한 번 `readRxPicks()`로 읽어 `pickSetOf`로 만들고 모든 조각이 같은 값을 쓴다. 비트 요청은 이것을 기다리지 않고(묶음 다시 읽기와 같은 방식), 5초 안에 늘 풀린다: 읽기 실패·5초 넘음이면 null이다.
- AC-4303.2: Given `useStatsWorker().load({ …, picks })`(picks = `Promise<PickSet | null>`), When 부른다, Then `requestLoad`에 `monthOnce: { picks: await picks }`를 준다. `picks`를 주지 않으면 `monthOnce`를 주지 않는다. 도우미 요청(`stats.rows`)에는 아무것도 더하지 않는다.

### REQ-4304: 저절로 올리기 — 지난 달을 굳은 숫자로 다시 저장
- AC-4304.1: Given 저장 표시 읽기, When 원장 길 `readStatsMarks`, Then 날 표시에 `onceTo`(payload `monthOnceTo` 글자, 없으면 null)·`pickKey`(payload `pickOnce.key`, 없으면 null)를 더한다. 데스크 길 `readDeskStatsMarks`는 RPC 줄에 `month_once_to`·`pick_key` 열쇠가 있으면 같은 규칙이고, 열쇠가 없으면(REQ-4305 SQL 전) 그 날 표시에 `onceTo`·`pickKey`를 두지 않는다(= 모름). 날짜 모양이 아닌 글자는 null로 본다.
- AC-4304.2: Given `uploadPlan`의 `PlanInput.pickKey`(글자 · null = 고른 처방 없음 · undefined = 못 읽음), When 통계 할 달을 셀 때, Then 그날 처음 열 때만(throughDay가 null이거나 어제보다 앞 — 주사치료 현황과 같은 관문) 지금 규칙 (가)(나)(다)에 더해 (라): 이번 달 − 12달 ~ 이번 달 − 1달 가운데 채울 기간 안이고 말일 ≤ 어제인 달 M은, M의 날 표시 가운데 `onceTo`가 null이거나 M의 말일보다 앞인 것이 있거나, pickKey가 글자인데 `pickKey`가 그것과 다른 표시가 있으면 할 달이다. M의 날 표시 중 하나라도 `onceTo`가 undefined(모름)면 (라)는 M을 보지 않는다. 이번 달은 (라)에 들지 않는다. 할 달이 되면 지금 새 조각 규칙(가장 이른 최근 할 달 1일 ~ 어제, 읽기 −31일)으로 다시 저장한다. 그날 두 번째 열기부터는 (라)를 보지 않는다.
- AC-4304.3: Given `runUpload`, When 통계 조각을 읽는다, Then `UploadGroups.picks`(PickSet · null = 고른 처방 없음 · undefined = 못 읽음)로 `requestLoad`에 `monthOnce: { picks: groups.picks ?? null }`를 늘 싣고, `uploadPlan`에 `pickKey`(picks undefined → undefined, null → null, 아니면 key)를 준다.
- AC-4304.4: Given `AutoUpload`의 묶음 읽기, When 읽는다, Then 원장·데스크 모두 `readRxPicks()`를 함께 읽어 `pickSetOf`로 `picks`를 채운다. 그 읽기만 실패하면 `picks`는 undefined이고 다른 묶음·통계 일은 그대로다.
- AC-4304.5: Given (라)로만 할 달이 생기면, When `uploadPlan`, Then 새 일 종류 없이 지금 `stats` 새 조각 하나(최근 할 달 가운데 가장 이른 달 1일 ~ 어제, 읽기 첫날 −31일)로 묶이고 일 차례(끝날 늦은 것부터·주사치료 현황 맨 뒤)는 그대로다. 5분 한도 규칙도 그대로다(걸리면 다음 열기에 이어 함).

### REQ-4305: 데스크 계정 SQL (고른 처방 읽기 · 날 표시 두 칸)
- AC-4305.1: Given migration `supabase/migrations/20261204020000_rx_month_once_desk.sql`, When 넣으면, Then `stats_rx_picks`에 정책 "데스크 고른 처방 읽기"(select, authenticated, `hospital_id = (select public.my_desk_hospital_id())`)가 있다. 데스크는 자기 병원 고른 처방만 읽고, 넣기·지우기는 지금처럼 못 하며(42501 또는 0줄), 다른 병원 줄은 0줄이다. 원장·관리자 보는 의원 읽기는 바뀌지 않는다.
- AC-4305.2: Given 함수 `desk_stats_day_marks(p_from date, p_to date)`, When 데스크가 부르면, Then 돌려주는 칸이 (day date, partial boolean, has_sunap boolean, month_once_to text, pick_key text)이고 month_once_to = `payload->>'monthOnceTo'`, pick_key = `payload->'pickOnce'->>'key'`(없으면 null)다. 앞 세 칸 값·지키기(데스크 아님·보는 중 42501, 틀린 기간·3,700일 넘음 22023)·날 차례·권한(PUBLIC·anon 실행 못 함, authenticated 실행)은 지금과 같다.
- AC-4305.3: Given 파일, When 보면, Then 줄 끝 LF이고 머리 주석에 무엇·실행·먼저·두 번·명세 번호가 있으며, 두 번 붙여 넣어도 정책·함수·권한 모양이 같다(돌려주는 칸이 바뀌어 함수는 지우고 다시 만든다).

### REQ-4306: 화면 숫자 (순수 함수)
- AC-4306.1: Given 날 줄들·고른 것(합쳐서 `PickSet` 또는 처방 코드 하나)·보는 기간·오늘, When `monthOnceView`, Then 보는 범위 = 보는 기간(끝이 오늘 뒤면 어제까지, onceView와 같은 규칙) 안 날 줄이 하나도 없으면 `{ kind: 'none' }`이고, 아니면 범위 첫 달 ~ 끝 달 모든 달의 줄(줄 없는 달은 신환 0)이다. 같은 날 줄이 둘이면 뒤의 것. 달 칸 글은 '화면 글자' 규칙대로다.
- AC-4306.2: Given 처방 하나(code), When 센다, Then 달 줄 신환 = 그 달 날들의 codeKey가 같은 처방 줄 `newPatients` 합, 1회 = `monthOnce` 합이다. 그 줄 newPatients > 0인 날 가운데 `monthOnce`가 없는 날, 또는 이번 달이 아닌 달에서 그날 `monthOnceTo` ≠ 그 달 말일인 날이 있으면 그 달 1회는 모름(null)이고 '못 센 날'이다.
- AC-4306.3: Given 합쳐서(PickSet), When 센다, Then 고른 처방(codeKey) 줄 가운데 newPatients > 0인 줄이 있는 날만 본다. 그날 `pickOnce.key` = 지금 열쇠면 신환 += pickOnce.newPatients, 1회 += pickOnce.once이고, 이번 달이 아닌 달에서 그날 monthOnceTo ≠ 말일이면 '못 센 날'이다. `monthOnceTo`가 없는 날은 '못 센 날', `monthOnceTo`는 있는데 `pickOnce`가 없거나 열쇠가 다르면 '고르기 바뀜'이다. 못 센 날이나 고르기 바뀐 날이 하나라도 있는 달은 신환·1회 모두 모름(null)이다(합친 신환은 한 사람 한 번이라 처방 줄 합으로 대신할 수 없다).
- AC-4306.4: Given 달 줄과 합계, When 비율, Then 신환 > 0이고 1회를 알면 비율 = ⌊1회 × 1000 ÷ 신환⌋ ÷ 10(소수 첫째 자리 아래 버림), 아니면 null. 합계 신환 = 달 신환 합이고 신환을 모르는 달이 하나라도 있으면 null, 합계 1회 = 신환을 모르거나 신환 > 0인데 1회를 모르는 달이 하나라도 있으면 null, 아니면 합. 이번 달 줄은 `counting` 참이다. `missing`·`setChanged`는 그런 날이 든 달이 하나라도 있으면 참이다.

### REQ-4307: '1회 신환 환자' 카드
- AC-4307.1: Given 통계 화면(원장 · 관리자 보는 의원. 데스크 계정에는 통계 화면이 없다), When 환자 탭, Then 환자 카드 바로 아래에 카드 "1회 신환 환자"가 있다. 의사랑 의원(`uis`)이면 같은 자리 같은 제목 카드 안에 `UisNote`(UIS_WHY.block) 하나만 있다.
- AC-4307.2: Given 고른 처방이 하나 이상이고 보는 범위에 날 줄이 있으면, When 그린다, Then 차례대로 설명(합쳐서면 합쳐서 설명, 처방 하나면 처방 설명) · 처방 안내 줄 · 단추 줄([고른 처방 합쳐서] + 고른 차례대로 처방 이름, 누른 것만 `aria-pressed="true"`) · 머리 줄 · 달 줄 · 합계 · 아래 글 · (있으면) 못 센 날 글 · (있으면) 고르기 바뀜 글이다. 처음 열면 [고른 처방 합쳐서]가 눌려 있고, 누른 처방이 고르기에서 빠지면 [고른 처방 합쳐서]로 돌아간다.
- AC-4307.3: Given 달 줄, When 그린다, Then 신환 0이면 신환 칸 "신환 0명"·1회 칸 "–"(막대 자리 없음), 신환을 모르면(합쳐서) 신환 칸 "–"·빈 막대 + "–", 1회를 모르면 빈 막대 + "–", 아니면 막대 길이 = 비율 %(0~100, 트랙 전체 = 100%) + "{a}명 · {p}%"다. 이번 달 줄은 달 칸 뒤에 "집계 중" 표가 있고 막대가 옅은 색(시안 `.counting .fill.a`)이다. 합계 줄은 '화면 글자'의 세 모양 가운데 하나다.
- AC-4307.4: Given 보는 범위에 날 줄이 없으면, When 그린다, Then 합쳐서 설명과 자료 없음 상자만 있다(단추·표 없음). 날 줄은 있는데 고른 처방이 없으면 합쳐서 설명과 고른 처방 없음 상자만 있다. 고른 처방을 처음 읽는 중이면 "고른 처방을 읽는 중이에요", 읽기 실패면 `E-STATS-PICK-READ-FAILED` 안내와 [다시 읽기]다.
- AC-4307.5: Given 카드, When 처음 그릴 때와 환자 탭이 다시 열릴 때(`active` 거짓→참), Then 카드가 `readRxPicks()`를 직접 불러 고르기를 새로 읽는다(처방 탭 `useRxPicks`의 `reread`는 실패 때만 다시 읽으므로 쓰지 않는다). 다시 읽는 동안에는 앞서 읽은 고르기로 그대로 보인다(읽는 중 글로 바뀌지 않음). 읽기 실패의 [다시 읽기]는 같은 읽기를 다시 한다. 앞 읽기의 늦은 답은 버리고(마지막 읽기 답만 씀) 카드가 내려간 뒤에는 상태를 바꾸지 않는다.
- AC-4307.6: Given 관리자가 다른 의원을 보는 중, When 환자 탭, Then 그 의원의 저장된 날 줄과 그 의원이 고른 처방으로 같은 카드를 그리고 아무것도 쓰지 않는다.

## 범위 밖
- 처방 탭 '신환이 그 처방을 받은 횟수'(first90 REQ-4410)와 그 `once` 칸 — 그대로 둔다.
- '그 달 다시 안 옴(어떤 진료로도)' 칸 — 4판에서 뺐다.
- 파일로 넣은 날·의사랑 엑셀 날의 1회 신환 환자 셈(의사랑은 환자마다 처방을 알 수 없다).
- 이번 달 − 12달보다 옛 달을 저절로 다시 세는 일. 그 달은 통계 화면에서 그 기간을 다시 불러오면 굳은 숫자가 된다.
- 폰 전용 모양(PC 화면 그대로, 사용자 규칙).
- 카드 바로가기 띠(StatsToc) 자리 · 보고 글 · AI 입력 · 대시보드 · 다른 병원 비교(admin_rows).
- 날 줄 `schemaVersion` 올리기(선택 칸만 더함).
