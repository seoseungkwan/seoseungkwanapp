# 설계: 아침에 어제 점검이 끝나 있게

## 1. 확인한 것 (2026-12-25)
- 청구 화면(`ClaimScreen`)의 불러오기 → 점검 차례에는 메모 설정 저절로 맞추기 · 컴퓨터끼리 맞추기 · 건수 올리기가 함께 걸려 있다. 따로 만들면 두 벌이 된다 → 늘 연결(`PhoneHost`)처럼 **청구 화면을 보이지 않게 그려** 같은 차례를 쓴다
- 청구 Worker와 번호 칸(`openClaimChannel`)은 브라우저 탭에 하나라, 보이지 않게 끝낸 결과를 `channel.keep`에 맡기면 청구 탭이 그대로 되살린다(claim AC-013.6)
- 비트 통로는 한 번에 하나이고 화면이 먼저다(`bitLane`). 뒤에서 도는 일은 `enterBackground(stop)`으로 잡고, 화면이 오면 비킨다
- '상병 없음'의 고시 두 가지(히알루론산 · 수압팽창술)는 규칙표(HY-01 · 03, HD-01)가 `확인 필요`로 함께 잡는다. 남는 추천 상병은 우리 병원 기록과의 다름이라 고칠 환자에 넣지 않는다

## 2. 순수한 셈 (`src/components/claim/morning/plan.ts`)
- `morningPeriod(rows, today)`: `!done`이고 오늘−7 ~ 어제인 날의 처음 ~ 끝. 없으면 null
- `daysText(period, today)`: 어제 하루면 '어제', 아니면 '12/19 (토)' · '12/18 (금) ~ 12/19 (토)'
- `fixVisits(visits, hidden)`: 고칠 환자 · 고칠 것(`finds`)과 뺀 수 · 이상 없음 수. 고칠 것 = 보이는 경고 가운데 `확인필요` 또는 (`dxNeed`가 있고 `참고`가 아님) + 상병이 아예 없음(배제상병뿐). 칩은 `dxNeed`가 있으면 '상병 없음', 아니면 '확인 필요'

## 3. 이 브라우저의 기록 (`morning/memo.ts`)
- `localStorage['ssk-claim-morning:' + 사용자 id]` = `{ used, day, tries, off, done, from, to, fix }`. 날짜 · 수 · 참거짓뿐이고 읽을 때 모양을 다시 본다. `day`가 오늘이 아니면 `used`만 산다
- `useSyncExternalStore`로 읽고 `storage` 사건(다른 창)과 1분 시계(날이 바뀜)에 다시 본다

## 4. 켜고 끄기
- `sam_check_settings.morning_check boolean not null default true`(의원마다 한 줄, 정책은 표의 것 그대로). `lib/storage/claimMorning.ts`가 읽고 쓴다(`updated_at` 견줌, 줄이 없으면 켜짐)

## 5. 청구 화면 (`ClaimScreen`의 `morning`)
- `morning = { mode: 'tab' }`(청구 탭) · `{ mode: 'quiet', onEnd }`(보이지 않게). 없으면 지금 그대로(늘 연결 · 체험판 · 관리자 보기)
- `look`: null = 지금 모양 · 'fix' = 고칠 환자만 · 'all' = 전체 결과(돌아가는 단추 있음). `KeptClaim`에 함께 맡긴다
- `load(기간, 다음 칸, 고른 것 남김, 누가)`: 누가 = hand(사람) · phone(폰) · morning. morning이면 칸은 '점검 결과'이고 하는 중 · 못 함 카드를 보인다. hand면 `look`을 풀고 그날은 저절로 하지 않는다. phone은 같은 기간을 다시 읽을 때만 모양이 남는다
- 시작: 날짜 목록 · 켜짐 · 기록을 다 알고, 결과 · 하는 일이 없고, 사람이 기간을 건드리지 않았을 때 한 번. 못 하면 1분마다 `bit.check`가 모두 정상일 때 다시(하루 다섯 번)
- 숨은 모양(quiet)은 아무것도 그리지 않고, 맡긴 결과를 되살리지도 않는다. 할 날이 없음 · 끝남 · 못 함을 `onEnd`로 한 번 알린다
- 사람이 고른 것 · 고친 것: 저절로 하는 불러오기는 저장하지 못한 고친 메모를 늘 남기고, 고른 것([바꾸지 않기] 등)과 앞 입력 결과는 같은 기간을 다시 읽을 때만 남긴다(새 기간이면 [자료 불러오기]처럼 지운다). 끝나지 못하고 떠나면 `channel.keepLeft`에 주인과 기간을 적어 두고, 다음에 쓰는 화면이 같은 사람 · 같은 의원인지 확인한 뒤에만 쓴다(숨은 화면도 맡긴 결과가 있으면 먼저 확인)
- 날짜 목록은 입력 건수와 완료 표시를 모두 읽었을 때만 저절로 점검에 쓴다
- 되살린 저절로 점검 결과에는 메모 설정 띠(물음 · 바뀜)를 서버 기록으로 다시 세운다(`useMemoAuto.resume`): 숨은 화면이 끝낸 것이라 띠를 본 사람이 없다

## 6. 앱 틀 (`morning/ClaimMorning.tsx`)
- 원장이고 보는 중이 아니고 청구 탭이 보이는 계정에만 그린다. 체험판이면 아무것도 안 한다
- 여는 데 8초 → 5분마다 · 창으로 돌아올 때 · 주소가 바뀔 때 본다. 조건: 주소가 /claim이 아님 · 창이 보임 · 기록(14일 안에 청구 탭을 씀, 오늘 안 끝났고 멈추지 않았고 5번 전) · `canReachHelper()` · 설정 켜짐 · 남은 결과가 오늘 것이 아님 · 넣는 중 아님
- `navigator.locks('ssk-claim-morning')`을 바로 얻은 창만 → `enterBackground(stop)` → `openHelper({ allowPrompt: false, worker, retryBusy: false })` → `hello` ready · `bit.check` 모두 정상 → 숨은 청구 화면(따로 받는 묶음, `next/dynamic`)
- 점검하는 동안에는 `wantBackground`를 쥔다(놓으면 쉬던 화면이 15초마다 스스로 깨어나 점검을 끊는다). 잠금을 얻은 뒤 기록 · 자리를 한 번 더 본다
- 다른 창: 비트에 붙는 화면(`useBridge` · 대시보드 읽기)이 `shell/openTabs.ts`의 `askLane`으로 알리고, 숨은 점검이 `onLaneAsked`로 듣고 비킨다. 붙는 화면은 12초 동안 다시 붙어 보므로 그 안에 이어진다
- 비킬 때: 통로를 닫고 → 숨은 화면을 내리고(달을 버림) → 그다음에 차례를 놓는다. 못 잡았거나 비켰으면 `wantBackground` + `waitBackground`로 기다렸다가 다시 본다

## 7. 탭 숫자
- `TabBar.badgeOf('/claim')` = `ClaimFixBadge`(기록의 `fix`, 공지 탭 숫자와 같은 모양)

## 8. 하지 않는 것
- 도우미 새 판은 필요 없다(지금 명령만 쓴다). 비트에 넣지 않는다. 결과를 저장하지 않는다(새로 고침하면 청구 탭이 다시 점검한다)
- 결정 기록: ADR-112(사람이 누르지 않아도 청구 자료를 읽음)
