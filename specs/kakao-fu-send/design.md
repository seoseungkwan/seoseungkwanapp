# 설계: 환자 탭 명단에서 환자에게 카톡 보내기

## 1. 흐름
화면(체크 · 확인) → `kakao_send_claim`(차트번호 · 날 · 문구 id · 명단 종류만) → 도우미 `patient`(비트에서 이름 · 번호 → `api.solapi.com`) → `kakao_report` → 다음 분. 한 사람씩 차례로.

## 2. DB `supabase/migrations/20261215150000_kakao_send.sql`
바탕은 `20261213110000_kakao_talk.sql`의 몸통. 두 번 돌려도 같다.
- `kakao_settings`: mode check에 'live', 칸 `live_day date`(update 권한 없음). before update 트리거가 live로 바뀔 때 조건 셋(pc_tag · channel_id / talk 이은 문구 / msgs mode 'me' · msg_type 'ATA' · state 'arrived')을 보고 아니면 22023, live_day가 null이면 한국 오늘
- `kakao_msgs`: stage 'send', mode 'live', 칸 `src text check (src in ('fu','res','gcal','recall'))`, `kakao_msgs_no_name`에 send 포함. 고유 열쇠 (hospital_id, person, day, stage)가 한 분 한 날 한 번을 막는다
- `kakao_settle`: 'live'를 'rec'처럼(줄 mode는 'me' 아니면 'rec'), 한도 셈에서 stage 'send'를 뺀다
- `kakao_send_claim(p_pc text, p_src text, p_chart text, p_day date, p_template text) returns jsonb`: definer · search_path ''. `kakao_who(false)` → 설정 잠금 · settle → off → night → 검사(차트 `^[0-9]{1,10}$`, 날 오늘-730~+366, 지난 날 ⇔ late) → appt(fu · recall) → again → limit → 줄. 답은 `{"why": …}` 또는 줄 + body · solapi_id · talk
- 권한: revoke all 뒤 authenticated에만 execute. 새 열 live_day · src는 사용자가 쓰지 못한다

## 3. 도우미 0.25.0
- `KakaoAsk.Patient = "patient"`(id, chart, channel, template, vars). `KakaoLive.Run`: 열쇠 → 밤(한국 시각) → 같은 번호 · 하루 1000 → 비트 읽기(휴대폰 칸, 없으면 집 전화 칸의 휴대폰 꼴) → 잠금 안에서 줄 번호 적기(`kakao-live.dat`, DPAPI, 7일, 512KB) → `SolapiApi.SendTalk`에 받는 번호(시험은 key.Test)
- 답은 talk와 같은 네 칸. 새 번호 `E-KAKAO-NIGHT` · `E-KAKAO-NOTALK` · `E-KAKAO-PHONE`. 출처: https://solapi.com/developers/api/msgstatus (2026-12-15 확인)
- `versions.ts`: `PATIENT_HELPER='0.25.0'`, `LATEST_HELPER='0.25.0'`

## 4. 웹
- 모양: `KakaoMode`에 'live', `KakaoStage`에 'send', `KakaoAsk` 'patient', `KakaoSettings.liveDay`, `KakaoSrc`. 저장 `claimSend(...)` → `{why}` | 줄, `listSends(days)` → {chart, day, state, code, src, doneAt}[], `sentToday()`, `lastTestArrived()`
- `lib/patients/kakaoSend.ts`(순수): 명단 넷 → 같은 줄 모양 `SendRow`{key, keys, name, chart, phone(가림), kind, day, time, note, why}, 문구 고르기 `choices`, 단추 · 확인 · 결과 글
- `components/patients/KakaoSendPanel.tsx`(칸) · `useKakaoSend.ts`(차례로 보내기) · `rows/KakaoSendRows.tsx`(표 · 미리 보기) · `rows/KakaoSendConfirm.tsx`(확인 창). 네 도구는 줄과 `onSent(keys)`만 넘긴다
- 예약 문자 줄의 차트번호는 줄 열쇠 `s|차트|yyyyMMddHHmm`에서 읽는다
- 간 것 = 결과 sent 또는 arrived. 모르는 것(NET)은 표시하지 않고 멈춘다

## 5. 오류 번호 (`lib/errors.ts`)
| 번호 | 무엇이 | 어떻게 |
|---|---|---|
| E-KAKAO-NIGHT | 밤 9시부터 아침 8시까지는 카톡을 보내지 않아요 | 아침 8시가 지난 뒤 다시 보내 주세요 |
| E-KAKAO-NOTALK | 카톡을 안 쓰는 번호예요 | [명단 복사]로 문자를 보내 주세요 |
| E-KAKAO-PHONE | 비트에서 휴대폰 번호를 찾지 못했어요 | 비트 환자 정보에 휴대폰 번호가 있는지 확인해 주세요 |
| E-KAKAO-DAYMAX | 오늘 보낼 수 있는 수를 다 썼어요 | 내일 다시 보내 주세요. 켠 첫날은 5명까지예요 |

## 6. 문서 글
### ADR-089: 환자 탭 명단에서 체크한 분에게만 알림톡을 보낸다 — 번호는 도우미가 비트에서 읽고, 켜기 조건과 한도는 DB가 막는다
**결정**: 방식 'live'는 원장만 켜고 DB 트리거가 조건 셋을 확인한다. 보내기는 사람이 체크하고 확인 창에서 누른 분에게만, 한 분씩 한다. 서버에는 차트번호 · 날 · 문구 · 명단 종류만 가고 이름 · 전화는 가지 않는다. 저절로 나가는 카톡과 문자 대신 보내기는 없다.
**이유**: 리비짓을 그대로 두고 명단에서 고른 분에게만 보내고 싶다는 결정(2026-12-15). 잘못 나간 카톡은 되돌릴 수 없어 하루 한도 · 켠 첫날 5명 · 밤 시간 · 한 날 한 번을 DB와 도우미가 함께 막는다.
**트레이드오프**: 열쇠를 넣은 PC에서만 보낼 수 있다. 리비짓에도 올린 분은 두 번 받을 수 있어 확인 창에서 알린다. ADR-075의 '시험 번호로만'은 이 길에서 풀린다.

CLAUDE.md의 ADR-075 줄 바로 다음 줄:
- 예외 (ADR-089): 환자에게 카톡 보내기(`specs/kakao-fu-send`)만 — 원장이 '환자에게 보내기'를 켠 의원에서 환자 탭 명단(F/U · 예약 문자 · 구글 예약 · 정기 주사)의 체크한 분에게만, 사람이 확인 창에서 누르면 비트 PC 도우미가 비트에서 이름 · 휴대폰을 읽어 솔라피(`api.solapi.com`만)로 알림톡을 보낸다. 서버에는 차트번호 · 날 · 문구 · 명단 종류 · 결과만 둔다. 켜는 조건 · 하루 한도 · 첫날 5명 · 밤 9시~아침 8시 · 한 날 한 번은 DB 함수가 막고, 저절로 나가는 카톡 · 문자 대신 보내기는 없다

## 7. 기본값 (시안에 없는 것)
1. 보내는 PC가 아니면 `열쇠를 넣은 PC에서만 보낼 수 있어요.`, 낮은 도우미면 `도우미 0.25.0 이상이면 쓸 수 있어요.`, 비트 PC와 안 이어졌으면 `비트 PC에서 보낼 수 있어요.`
2. 보내는 중 단추 `보내는 중… 2/5`, 다른 단추 · 체크는 잠긴다
3. 진료항목이 드는 문구를 다른 명단에서: `이 명단에 없는 값이 들어가요`. 'late'를 다른 명단에서: `정기 주사 명단에서만 써요`
4. 다른 날 · 다른 명단에서 보낸 분: `12월 14일 F/U 명단에서 보냄`. 모르는 결과: `보냈는지 확인이 안 돼요`
5. 'live' 띠: `환자에게 보내기 켜짐 · 명단에서 체크한 분에게만 가요` + `저절로 나가는 카톡은 없어요. 리비짓 카톡은 지금처럼 그대로 나가요.` 예약 창 칩: `기록만`
6. 한 명도 못 갔으면 `보낸 분이 없어요.`로 시작한다. 중간에 멈추면 그때까지의 결과와 오류 카드를 함께 보인다
7. 켜진 뒤 조건이 깨지면(문구 잇기 풀기 등) 방식은 그대로이고 보낼 문구가 없을 뿐이다
8. 구글 예약 이름 견주기(AC-15004.6)는 이미 있는 도우미 `people` 묻기로 한다. `patient`에는 이름 칸을 더하지 않는다. 이름은 앞뒤 · 가운데 빈칸을 빼고 견주고, 도우미가 가린 이름을 주면 같은 방식으로 가려 견준다
9. 시안에 없는 나머지 까닭 · 안내 글(설정 '안전' 칸의 문자로 대신 보내지 않는다는 글, 방식이 꺼졌을 때, 지난 날짜, 빈 명단, 예정일이 2년 넘게 지남 등)은 코드의 글을 기본값으로 한다

## 8. 배포 차례
SQL → 도우미 0.25.0 릴리스 → 사이트. 되돌릴 때는 먼저 방식을 'rec'으로 바꾼다(옛 사이트는 'live'를 모른다)
