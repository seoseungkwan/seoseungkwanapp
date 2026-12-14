# 설계: gcal-send

## 저장
- `GcalRules`에 `send: boolean` 한 칸(기본 참). `gcal_links.rules` jsonb라 SQL · RLS 바뀜이 없다. 원장만 고치는 정책 그대로.
- 읽기는 칸이 없으면 참, 쓰기(`checkGcalRules`)는 다섯 칸을 모두 본다.

## 막는 자리 (REQ-14302)
- 구글 쓰기는 모두 `lib/gcal/push.ts`의 `Sender`(put · off · remove · dropDay)를 지난다. 연결은 보낼 때마다 DB에서 다시 읽으므로 다른 PC에서 꺼도 다음 보내기부터 막힌다.
- 꺼짐이면 `Sender`의 네 일이 '이은 날 앞'과 같은 버리기 길(`markApptSent(id, {})` · `dropDelete` · `saveOffDay(wait 거짓)` · `markMemoSent`)을 탄다. 안에서 `put` · `call`을 부르지 않는다.
- 화면 저장(`useCalendarData`의 `googleNew` · `googleMemo` · `googlePatch`)은 `GoogleSaveLink.send`가 거짓이면 일정 id · `g_wait` · `g_from`을 싣지 않는다. `g_moved` · `g_keep_title` · `color_from`은 지금처럼 싣는다(웹앱 화면과 다시 알아보기가 쓴다).
- 예약 탭은 맞춤 엔진 상태(`GcalStatus.send`)가 있으면 그것을, 아직이면 탭이 읽은 연결의 값을 쓴다. 그래도 남는 틈은 `Sender`가 막는다.
- 색 저장(`colors/save.ts markTargets` · `queueColorChange`)과 처음 가져오기(`applyImport`의 'new' 적기)는 꺼짐이면 건너뛴다.

## 받기 (REQ-14303)
- `pullOnce`는 꺼짐이면 읽기 전에 `pushWaiting`을 한 번 불러 보낼 것을 비운다. 그러면 '나중 고친 쪽' 견주기에서 웹앱이 이길 일이 없다.
- `SyncCtx.send`가 거짓이면 구글에서 옮긴 예약에 `g_wait 'color'`를 적지 않고, 처음 자리(`orig_day` · `orig_start`)에서 벗어난 동안 `g_moved`를 남긴다(구글 색이 변경 색이 아니라서 다음 고침에 풀리지 않게).
- 구글 제목이 마지막으로 본 것과 같으면 칸을 다시 읽지 않는 규칙은 그대로 두되, `send`가 거짓이고 웹앱에서 칸을 고친 줄(`g_keep_title` 거짓이고 지금 칸으로 지은 제목이 `g_title`과 다름)은 다시 읽어 구글 제목대로 되돌린다. 읽지 못하면 칸을 그대로 둔다(덮인 줄 글 없음).
- `send`가 거짓이면 '나중 고친 쪽'에서 늘 구글이 이긴다(예약 `decideMapped` · 휴무 날 `webLater`). 비운 뒤 옛 화면이 다시 남긴 보낼 것이 있어도 같다.
- 휴무 날: `send`가 거짓이면 짝(`gcal_off_days.g_title`)의 글에서 알아본 사람만 지울 수 있다. 짝이 없거나 글을 못 읽으면 지우지 않는다(휴무가 사라져 쉬는 날에 예약이 들어가는 쪽이 더 나쁘다).
- `fullRead`의 '목록에 없음 = 지움'은 `g_updated`가 있는 줄만 본다. 웹앱이 구글에 적으면 `markApptSent` · `markMemoSent`가 그 시각을 적으므로, 비어 있으면 구글에 간 적이 없다.

## 다시 켜기 (AC-14302.3)
- 설정 화면의 저장 함수가 꺼짐 → 켜짐이면 저장 전에 `pushWaiting`(아직 꺼짐이라 비우기만)을 부른다. 저장 뒤 화면 값을 저장한 것으로 바꾸고(AC-14301.4), 맞춤이 돌고 있으면 상태도 다시 읽는다.
- 맞춤 방법 화면은 바꿀 칸만 넘긴다(스위치 = `send`, [저장] = 나머지 넷). 묶음이 저장 직전에 연결을 다시 읽어 그 위에 얹고, 비울지도 그 값으로 정한다(AC-14301.5).
- 맞춤 잠금을 못 쥔 탭은 1분마다 상태(DB)만 다시 읽는다(`loop.ts`). 구글은 부르지 않는다.

## 화면
- 스위치는 있는 본보기(`settings/phrases/AutoTab`의 `role="switch"`)와 같은 모양. 맞춤 방법 첫 줄. 바로 저장한다(누르고 [저장]을 잊으면 환자 예약이 구글에 계속 적히기 때문).
- 직원 탭은 `gcalOff.loadInfo`가 꺼짐이면 null을 주어 잇지 않은 병원 화면이 된다.

## 보안
- 새 표 · 새 함수 · 새 바깥 요청 없음. 환자 이름 · 차트번호를 구글로 보내는 길이 줄기만 한다.
