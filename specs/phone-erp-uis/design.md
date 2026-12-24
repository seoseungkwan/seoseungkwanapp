# 설계: 의사랑 병원도 폰으로 ERP 마감일지 채우기 (phone-erp-uis)

> requirements.md REQ-20001~20007을 어떻게 만드는지. 결정 기록 ADR-110(ADR-096 · 106 · 107 · 109를 넓힘).

## 1. 큰 그림
```
폰 /erp (PhoneErp, 의사랑 말)     서버 phone_msgs      의사랑 PC 창 없는 브라우저 /uis-phone        의사랑 도우미 트레이(창구 47614)          일꾼 · ERP 창
  erpSession ─ phone.worker ──▶ 잠긴 글만 ──▶ 이어 주기(createPhoneRelay + uisErpRelay) ─ uis.phone.nums ─▶ PhoneErp(쉼 기다림) ─▶ RunEngine 받기 ─▶ Export × 날
  쪽지 글을 그린다 ◀──────────── 잠긴 글 ◀── uisPhone.worker(잠그기) ◀── uis.phone.state · sheet ◀─ 쪽지를 메모리에 쥠(UisJob.Of) ◀── 합계만
  [채우고 저장] 서명 ───────────▶ ──────────▶ uis.phone.fill{h, 서명} ───────────────────────────────▶ 쥔 쪽지에서 h를 찾음 → CheckErp → RunEngine 채우기 → ErpWindow(auto)
```
비트와 다른 점: 숫자를 세고 쪽지를 만드는 것도, 그 쪽지를 쥐고 있는 것도 도우미다. 이어 주는 쪽은 숫자를 바꿀 수 없다(폰이 서명한 글 = 도우미가 만든 글).

## 2. 창구 명령 (`uisCommands.json`, 모두 `patient: false`)
- `phone.pair` · `phone.off` · `phone.links` · `phone.host` · `phone.hostSay`: `commands.json`의 것과 args · 답이 글자 그대로 같다(시험이 견줌). C#은 `PhoneCommands` · `PhoneHostCommands`를 그대로 등록한다
- `uis.phone.nums {from, to, hospital(1~60)}`(maxDays 31) → `{id}`. id = 32자 16진(받기 하나의 이름표). 오류 `E-PHONE-ERP-SETUP` · `E-AUTO-BUSY` · `E-AUTO-LOCKED`
- `uis.phone.state {}` → `UisPhoneState`
- `uis.phone.sheet {id}` → `UisPhoneSheet`. 없으면 `E-PHONE-ERP-CHANGED`
- `uis.phone.stop {id}` → `{}`: 그 받기나 그 채우기일 때만 멈춘다(채우기 id = 쪽지 이름표). 다른 것이면 아무것도 하지 않는다
- `uis.phone.drop {id}` → `{}`: 받아 둔 쪽지 하나를 다시 띄우지 않게 치운다
- `uis.phone.fill {h(16진 64), link, at, nonce, sig}`(뒤 넷은 `erp.fill`과 같은 모양) → `{started: true}`. 오류 `E-PHONE-ERP-CHANGED`(쥔 쪽지에 없음) · `E-PHONE-NOT-PAIRED` · `E-PHONE-SIGN` · `E-AUTO-BUSY`

```ts
type UisPhonePull = { id; from; to; i; of; day; step: 'wait' | 'income' | 'rx' | 'visits' | 'rsv' }   // i = 1부터, day = 지금 날
type UisPhoneState = {
  v: 1
  institution: string            // 짝 병원 값의 앞 20자
  setup: boolean                 // 코드 설정이 있나
  pull: UisPhonePull | null
  sheet: { id; from; to; at } | null        // 받아 두고 아직 채우거나 치우지 않은 것(3시간). at = ms
  fail: { id; from; to; at; code } | null   // 마지막 받기가 못 끝난 까닭(다음 받기가 시작하면 지움)
  fill: ErpFillStatus                       // erp.fillState와 같은 {v:1, state:'none'|'run'|'end', run?, end?}
}
type UisPhoneSheet = { id; from; to; at; job: string; whys: (ErpWhy|null)[][]; warns: {date, text}[] }
```
- 자리: `uis.phone.*` · `phone.pair` · `phone.off` · `phone.links` · `phone.hostSay`는 폰 자리(도우미가 켠 그 브라우저)만, `phone.host`는 짝을 맺은 사람 자리만. 폰 자리는 hello · `uis.pair`와 이것들 말고 다른 명령을 못 쓴다. 폰 자리의 `uis.pair`는 이미 있는 짝과 같은지만 보고(다르거나 없으면 `E-UIS-OTHER-CLINIC`) 새로 짓지 않는다. `phone.hostSay`는 짝 앞에도 된다(로그인 전 소식)
- `uis.state`의 모양은 바꾸지 않는다(옛 웹이 모르는 칸을 거절한다). 폰이 시킨 받기는 `busy: 'pull'`, 채우기는 `busy: 'erp'`로 보인다

## 3. 도우미 (`helper/src/ErpAuto.Tray`)
- `Run/Door/PhoneErp.cs`: 폰이 시킨 일 하나를 쥔다(아무 스레드에서 묻는 상태 + 5초 시계). 받기 = 기다림 → 회차 스레드에서 하루씩.
  - 기다림: 잠겼으면 바로 끝(`E-AUTO-LOCKED`), `IdleGate`가 쉼이고 회차 스레드가 비었을 때만 `RunQueue.TryStart`로 한 번 쥔다. 기다리는 동안은 쥐지 않는다(AC-20004.9). 30분이면 `E-AUTO-NOT-IDLE`
  - 받기: `RunEngine`에 채우지 않고 받기만 하는 길(`RunPhonePull`)을 더한다. 날마다 `RunDayCore`의 받기 부분을 함께 쓰고(같은 규칙 · 같은 실패 가르기 · 같은 코드 줄 두기), 사람 입력을 보면 보고서가 끝난 자리에서 멈춰 '기다림'으로 돌아간다. 다 받은 날의 읽은 것은 남는다
  - 다 받으면 `UisJob.Of(모든 날, codes, 이름표, 지금, treats: true)`에 병원 이름을 넣어 쪽지 글을 만들고, 같은 셈(`UisCells.Plan` · `Warnings`)으로 whys · warns를 만든다. 쪽지는 메모리에만 3개까지 · 3시간
  - 새 판 바꾸기: `DoorServer.Free`가 이것과 폰 자리의 일을 함께 본다. 넘기기 앞에 `PhoneHostAgent.TryPause`, 못 넘겼으면 `Resume`
- `RunEngine.RunPhoneFill(jobText, …)`: 받기 없이 쪽지를 ERP 창에 넣고(`Auto`, `SkipConfirmed`) 끝 보고를 기다린다. 진행 · 끝은 `Precheck.Core.Erp.FillRun`으로 지니고 `IErpPort`가 걸음 · 창 닫힘 · 멈추기를 알린다. 결과는 날마다 기록에 `now`(하루) · `span`(여러 날)로 남긴다
- `uis.phone.fill`: 쥔 쪽지 가운데 SHA-256이 h인 것 → `RemoteApprovals.CheckErp(link, at, nonce, sig, 쪽지 글, 병원 표시)` → 회차 스레드가 집은 뒤 승인 때를 남김 → 채우기
- 늘 연결: `Precheck.Windows/PhoneHost`의 `PhoneHostAgent` · `PhoneHostBrowser`를 의사랑 자료 폴더 · 의사랑 명령 표 · 쪽 주소 `/uis-phone`으로 쓴다(`PhoneHostBrowser`에 쪽 주소 칸을 더하고 기본은 `/phone-host`). 짝 파일은 `PhoneLinkStore`(같은 폴더 `store`와 나란히), 짝 창은 `PhonePairWindow`
- [병원 연결 지우기]: 늘 연결을 끄고 짝을 지운다

## 4. 폰 ↔ PC 글 (`src/types/phoneMemo.ts`, 검사 `lib/phoneMemo/messages.ts`)
- 폰 → PC: `erpNums`에 `kept?: true`(받아 둔 것을 달라: 새로 받지 않음), 새 `{k:'erpDrop', id}`. `erpStop`의 id는 받기나 채우기의 이름표
- PC → 폰: `erpState`에 `uis?: {pull: ErpPull | null, ready: {id, from, to} | null}`, 새 `{k:'erpPull', pull}`, `erpNums`에 `uis?: {id, at}`. `ErpPull` = `UisPhonePull`과 같은 칸
- `readErpJob`은 `source`가 `bit` · `uisarang`인 쪽지를 받는다. 비트용 글은 지금 모양 그대로다(uis 칸이 없음)
- 서버 한도(한 짝 1시간 300글)를 넘지 않게: 이어 주는 쪽은 걸음 · 날이 바뀔 때만 `erpPull`을 보내고, 폰은 받는 화면에서 상태를 2분마다 묻는다
- 폰 Worker의 서명(`erpApprove`)은 그대로다. institution = `erpState.institution`(20자)

## 5. 이어 주는 쪽 `/uis-phone`
- `app/(phone-host)/uis-phone/page.tsx`(문지기 공개 경로 한 칸) → `readPhoneHostDoor('/erp')` → `PhoneHost`의 공통 뼈대(붙기 · 알리기 · 시킨 일 · 스스로 다시 열기 · 로그인 창)를 의사랑 부품으로 돌린다. 비트용은 같은 뼈대에 지금 부품을 꽂아 동작이 그대로다
- 통로: `connectUis({clinic: null})` = hello만 하고 ready. 로그인을 안 뒤 `door.pair(clinic)`이 병원 확인이다(실패 번호를 카드에 알리고 30초마다 다시)
- 이어 주기: `createPhoneRelay`를 그대로 쓰되 ERP 이어 주기(`erp`)를 바꿔 끼우고, 청구메모 글은 `E-PHONE-UIS`로 답한다(`memo: false`). 잠그기 · 풀기는 새 Worker `workers/uisPhone.worker.ts`(열쇠 손잡이만 받음)
- `uisErpRelay`: `uis.phone.state`를 일이 있을 때 3초마다(없으면 묻지 않음) 보고 바뀐 것만 보낸다. 병원 이름은 `readErpPlace`의 이름을 같이 쓴다. 도우미 번호 → 폰 번호: `E-AUTO-BUSY` → `E-PHONE-UIS-BUSY`, `E-AUTO-LOCKED` → `E-PHONE-UIS-LOCKED`, `E-AUTO-NOT-IDLE` → `E-PHONE-UIS-IDLE`, `E-PHONE-SIGN` → `E-PHONE-ERP-SIGN`, 나머지 그대로
- 카드: `components/erp/uis/UisPhoneCard.tsx`(마감하기 맨 위) = `usePhoneHost` + `HostCard`에 말만 바꿔 끼움. 꺼져 있을 때 [폰 연결하기] = `on` 뒤 켜지면 저절로 `pair`

## 6. 폰 화면
- `PhoneErp`가 병원 종류를 받아 말 묶음(`words.ts`: `병원 PC` ↔ `의사랑 PC`, 안내 글)을 고른다. 새 쪽 `wait` · `pull` · `login`(의사랑 통계 / ERP), 나머지는 비트용과 같은 쪽
- 상태에 `uis.pull`이 있으면 받는 화면, `uis.ready`가 있으면 `erpNums {kept: true}`로 받아 와 숫자 화면. 숫자 화면의 [다른 날 고르기] · 채우기 끝에 `erpDrop`
- 화면이 스스로 만드는 번호는 의사랑 것으로 바꿔 보인다: `E-PHONE-NO-PC` → `E-PHONE-UIS-NO-PC`, `E-PHONE-ERP-OLD` → `E-PHONE-UIS-OLD`, `E-PHONE-ERP-LOST` → `E-PHONE-UIS-LOST`, `E-PHONE-ERP-OPEN` → `E-PHONE-UIS-OPEN`, `E-PHONE-BAD` → `E-PHONE-UIS-BAD`

## 6-1. 폰 한 대 · 여러 병원 (`src/lib/phoneLink/`)
- 폰 짝 줄도 PC 짝처럼 여럿 둔다: 첫 줄은 지금 자리 `phone`(앞 판의 짝이 그대로 읽히고 앞 판으로 되돌려도 열림), 더 지은 짝은 `phone:<짝 id>`. IndexedDB 상자 판은 올리지 않는다
- 어느 짝이 이 병원 것인지는 서버가 가른다: `phone_links`는 RLS로 내 병원 줄만 보인다. `checkPair('phone')`은 폰 짝마다 서버 줄을 읽어 `on`인 것을 주고, `off`는 지우고, 안 보이는 것(다른 병원 · 관리자 보는 중)은 그대로 둔다
- 폰 · 태블릿의 [로그아웃]은 그 기기만 푼다(`signOut({ scope: 'local' })`): 기본(모든 기기)이면 그 계정으로 로그인해 둔 병원 PC의 전용 자리까지 풀려 늘 연결이 끊긴다
- `joinPhone`은 서버 줄이 보이는(= 이 병원의) 앞 짝만 끊고 지운다. 짝 줄을 모두 읽은 뒤에 지운다(읽다 실패하면 아무것도 안 지움). 폰 짝을 읽고 지우는 함수는 짝 id를 받는다

## 7. 판과 배포 차례
도우미 1.2.0 판을 먼저 내고(태그 `uis-helper-v1.2.0`), 알림 파일 · 웹을 함께 배포한다. 1.1.0 도우미에는 새 명령이 없어 카드가 안내 글만 보인다. SQL은 없다.
