# 설계: 구글에서 옮긴 예약이 웹앱에서 다른 칸을 고쳐도 되돌아가지 않기

## 0. 왜 '먼저 받기'인가
- 구글 코드(`put`)는 준 칸만 고치고 '언제 고친 것인지'를 묻지 않는다. 그 앞 모습을 알려 주는 명령도 없다 → 구글 코드를 고치면 병원마다 다시 붙여야 하니 웹앱에서 막는다
- 'edit'에 시간을 안 보내는 길은 버렸다: '구글에도 적기'를 껐다 켠 병원에서 꺼진 동안 웹앱이 옮긴 시간이 구글에 가지 않고 되돌아간다(gcal-send AC-14302.3 '켠 뒤 고친 것은 통째로 간다')
- 받기(`pullOnce`)는 지난번 끝 뒤에 바뀐 일정만 보고 `g_updated`로 이미 본 것을 가르므로 '아직 못 본 구글 고침'을 정확히 안다

## 1. `src/lib/calendar/gsync.ts` `decideMapped`
- `web` = 지금의 '웹앱이 나중' 조건(send 참 · g_wait 있음 · g_wait_at > updated)
- `takeAll` = `web`이 아니거나 g_wait가 cancel · uncancel · color. `takeTime` = `takeAll`이거나 g_wait가 edit
- 제목 구역은 `takeAll`일 때, 날짜 · 시작은 `takeTime`일 때, 길이는 `takeAll`일 때만 적는다. 색 구역(취소 상태 · g_color · color_from · 다시 칠하기)은 `web`이 아닐 때만. `web`이면 시간이 옮겨진 때만 `g_moved`를 정한다(처음 자리면 거짓)
- `web`이면 `g_wait`를 건드리지 않는다. 덮인 줄은 받아들인 것이 없거나, 버린 것이 있을 때(제목 · 길이 · 시간 · 구글 취소 색)만
- 답의 `wins`는 `web`이면 'web'

## 2. `src/lib/gcal/loop.ts`
- `pullThenPush(deps): Promise<SyncNowResult>` — `pullOnce` → 되면 `pushWaiting`. 지금 `once('pull')`의 몸통을 옮긴 것
- `once('push')`: 켜진 병원에서 `listWaitingAppts`에 'new'가 아닌 것이 있으면 `pullThenPush`, 아니면 지금처럼 `pushWaiting`만 하되 `{ skipEdits: true }`로 '새로 생긴 고친 것'을 건너뛴다(고른 뒤 보내기 전에 저장된 것이 받기 없이 나가지 않게). 꺼진 병원의 비우기는 건너뛰지 않는다
- `matchNow(deps)` — 이 탭에서 맞춤이 돌면 그 차례 줄에서 받고 보내기, 아니면 `pullThenPush(deps)`
- `sendAppt`: 같은 탭의 차례 줄(`queue`)에 넣는다(받기와 겹치면 우리가 방금 쓴 것을 구글 고침으로 볼 수 있다). g_wait가 'new'가 아니면 `pullOnce`부터 하고, `findAppts([gEventId])`로 다시 읽은 줄을 `pushAppt`. 받기가 실패하면 그 번호를 주고 보내지 않는다. 다시 읽은 줄이 없으면(구글에서 지워 웹앱도 지움) 할 일 없음. 잇지 않은 병원은 지금처럼 할 일 없음
- 구글 부름은 고칠 때마다 `changes` 한 번이 는다(저장 뒤 뒤에서 돌아 화면은 기다리지 않는다)

## 2-1. `src/lib/gcal/push.ts` `Sender.appt`
- 보낸 표시(`markApptSent`)가 0줄이면(쓰는 사이 또 고침) 보낼 것은 남기되 우리가 쓴 일정의 `g_updated` · `g_title`은 적는다(실패는 삼킴). 안 적으면 다음 '먼저 받기'가 우리가 쓴 것을 '구글이 나중에 고침'으로 보고 두 번째 고침을 되돌린다. `g_wait` · 사용자 칸을 안 건드리니 DB의 `g_wait_at`은 그대로다
- 적기는 받기와 같은 조건 고치기(`applyAppt`)다: 더 늦은 `g_updated`가 이미 있으면 적지 않고(그쪽이 구글의 지금 모습), 읽은 뒤 또 저장했으면 한 번 더 읽어 적는다
- 적기 전에 지금 모습을 다시 읽는다. 보낼 것이 이미 비었는데(다른 PC가 보냄) 모습이 우리가 보낸 것과 다르면 늦게 쓴 옛 모습이 구글에 남은 것이라 `g_wait`를 함께 적어 다시 보낸다(색만 썼으면 'color', 아니면 'move'. 제목을 썼으면 `g_keep_title`도 거짓). 지운 예약이면 할 일 없음

## 2-2. `src/lib/gcal/pull.ts` `timed`
- `applyAppt`가 0줄(null)이면 그 예약을 다시 읽어 한 번 더 판단한다. 다른 PC가 먼저 적은 것이면 `g_updated`가 같아 '늦지 않음'으로 끝난다

## 3. `src/components/gcalSettings/GcalSettingsScreen.tsx`
- 색 저장 뒤 보내기(`colorsDeps`의 pushWaiting 자리)를 `matchNow`로 바꾼다. 켜기 전 비우기(`drained`)는 그대로 `pushWaiting`

## 4. 하지 않는 것
- 저장 함수 · SQL · 구글 코드 · 화면 글 · 새 외부 의존성 없음
