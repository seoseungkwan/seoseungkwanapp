# 설계: 폰으로 ERP 마감일지 채우기 (phone-erp)

> requirements.md REQ-19401~19406을 어떻게 만드는지. 결정 기록 ADR-107(ADR-076 · ADR-106을 넓힘). 바탕: `specs/erp-tab` · `specs/erp-auto` 8절 · `specs/phone-memo`.

## 1. 큰 그림
```
폰 /erp (components/erp/phone)            서버 phone_msgs        PC 청구 탭 (erpRelay)              도우미 창구            창 맡은 도우미(--erp)
  erpSession ── phone.worker(잠금 · 서명) ──▶ 잠긴 글만 ──▶ precheck Worker(풀기) ─▶ closing.day × 날 ─▶ (비트 집계)
  쪽지 글을 그린다 ◀──────────────────────── 잠긴 글 ◀── phoneSeal ◀─ jobOf(쪽지)
  [채우고 저장] 서명 ─────────────────────▶ ──────────▶ erp.fill{job 글, 서명} ─▶ RemoteApprovals.CheckErp ─ 관 ─▶ ErpWindow.Open(auto)
  진행 · 결과 ◀──────────────────────────── ◀────────── erp.fillState (3초마다) ◀────────────────── 걸음 · report
```

## 2. 폰 ↔ PC 글 (`src/types/phoneMemo.ts`, 검사 `lib/phoneMemo/messages.ts`)
폰 → PC (`PhoneAsk`에 더함)
- `{k:'erp'}` 상태 · `{k:'erpNums', from, to}`(YYYY-MM-DD, from ≤ to, 31일까지) · `{k:'erpFill', h, at, nonce, sig}`(h = 쪽지 글 SHA-256 hex 64자) · `{k:'erpStop', id}`(id = 화면에 보이는 채우기의 쪽지 이름표)

PC → 폰 (`PcSay`에 더함)
- `{k:'erpState', institution, hospital, code, run, end}`: code = 지금 못 쓰는 까닭 번호(없으면 null), run = 채우는 중(`ErpRun`), end = 마지막 결과(`ErpEnd`)
- `{k:'erpNums', from, to, job, whys, warns, notes}`: from · to = 부른 기간(폰은 고른 기간과 같을 때만 받는다. 넣을 값이 없는 날은 쪽지에 없음), job = 쪽지 JSON 글(서명할 바로 그 글, 200만 자까지), whys = 날마다 칸마다 비운 까닭(`ErpWhy | null`, 칸 차례는 쪽지 cells), warns = `{date, text}`, notes = 글
- `{k:'erpRun', run}` · `{k:'erpEnd', end}` · `{k:'error', code, about}`의 about에 `erp` · `erpNums` · `erpFill` · `erpStop`
- `ErpRun = {id, from, to, days, i, of, day, step}` (step `open` · `scan` · `fill` · `save`, day는 없으면 null). id = 쪽지 이름표(1~64자): 폰 · PC가 이것으로 제 채우기인지 가린다
- `ErpEnd = {id, at, from, to, days, blank, report}` (at ms, days = 진료가 있는 날 수, blank = 그 날들의 빈칸 수, report = `{s, days, cells, skipped, failed, missed, why}` 또는 null = 결과 모름)

`readPcSay`는 `erpNums.job`을 `readFillJob`으로 다시 보고 whys 모양이 쪽지와 맞을 때만 받는다. 화면은 받은 `job` 글을 풀어 그린다 → 본 것 = 서명한 것.

## 3. 승인 서명 (웹 `lib/phoneMemo/crypto.ts` · 도우미 `Precheck.Core/Phone`)
- 서명 글 = `"ssk-phone-erp/1\n" + 짝 id + "\n" + 기관기호 + "\n" + at + "\n" + nonce + "\n" + hex(SHA-256(UTF-8(쪽지 글)))`. ECDSA P-256 · SHA-256 · P1363 base64(청구메모 승인과 같은 열쇠 · 같은 꼴, 머리만 다름).
- 폰 Worker 새 부탁 `erpApprove {key, sign, link, institution, job}` → 잠긴 `erpFill`.
- 도우미 `RemoteApprovals.CheckErp(link, at, nonce, sig, jobText, institution)`: 짝 → 병원 → 서명 → 때(±10분, 그 짝 파일의 앞 때와 진행 중인 묶음 승인보다 늦음) → `MarkApproved`(청구메모 승인과 같은 때 칸: 한 줄로 늦어지기만 한다).

## 4. 도우미 명령 (`commands.json`, 모두 `patient: false`)
- `erp.fill {job: string(2~2,000,000), link, at, nonce, sig}` → `{v:1, started:true, browser}`. 차례: `FillJobCheck.Read(글)` · 비트 · 31일 → `CheckErp` → 창. 창이 받을 수 있나 본 뒤 때를 남기기 전에 일 잠금(WorkLock, 5초까지)을 잡아 창에 넘길 때까지 쥔다. 쪽지를 넘긴 뒤 답이 없으면(시간 넘음 · 끊김) 다시 넘기지 않고 시작한 것으로 답한다(웹이 `erp.fillState`로 이어 봄). 오류 `E-BRIDGE-BUSY` · `E-ERP-JOB` · `E-PHONE-NOT-PAIRED` · `E-PHONE-SIGN` · `E-ERP-BUSY` · `E-ERP-WINDOW` · `E-ERP-NO-BROWSER` · `E-ERP-OPEN`
- `erp.fillState {}` → `{v:1, state:'none'|'run'|'end', run?, end?}`(2절 `ErpRun` · `ErpEnd`와 같은 칸). 창 맡은 도우미가 살아 있는데 답을 못 받으면 `E-ERP-OPEN`
- `erp.fillStop {}` → `{v:1, ok:true}`(채우는 중이 아니어도 같은 답)
- 도우미는 명령을 하나씩 처리하므로 `erp.fill`은 창을 연 데까지만 기다리고(지금 erp.open과 같은 한도) 채우기는 창 맡은 도우미가 따로 한다.

## 5. 창 맡은 도우미
- 관 글: 지금 `{job}`은 그대로. 새 `{job, fill:true}` → `{code, browser, fill:true}`, `{ask:'state'}` → `{state…}`, `{ask:'stop'}` → `{state…}`. 답 한도 1024바이트.
- 부르는 쪽은 `erp.fill` 전에 `{ask:'state'}`를 먼저 보낸다: 관이 없으면 새로 켜고, 답에 `state`가 없으면 앞 판이 맡은 창이라 `E-ERP-WINDOW`(AC-19404.7). `fillState` · `fillStop`은 관이 없으면 켜지 않고 `none`.
- 채우는 일 하나(`FillRun`): 쪽지에서 읽은 from · to · days · blank(값은 두지 않음), 걸음, 마지막 신호 때, 결과. 끝난 뒤에도 창이 있는 동안 지닌다. 도는 동안 사람이 [ERP 열기]를 누르면 바꾸지 않고 `E-ERP-BUSY`다.
- `FillOptions.Steps`가 참일 때만 셋째 인자에 `"steps":true`를 붙인다(ERP 자동 마감의 글은 한 글자도 안 바뀜). erp-fill은 그때만
  - `step:<i>:<of>:<날짜>:<scan|fill|save>` 신호를 보낸다. `ErpWindow.Stepped` 사건.
  - `globalThis.sskErpFillHalt`를 둔다(떨어진 자리라 ERP 화면 스크립트는 못 봄): 채우는 중이면 지금 날까지 하고 멈춤, 살펴보는 중이면 바로 `report:stopped`.
- 멈추기: `Page.addScriptToEvaluateOnNewDocument {worldName, runImmediately:true}`로 `sskErpFillHalt`를 부르는 한 줄을 넣고 바로 뺀다. 새 관 명령이 없다. `runImmediately`를 모르는 옛 브라우저면 멈추지 않고 끝까지 채운다(폰은 끝 결과를 보인다).
- 신호 없음: 열고 2분, 하던 중 10분 → `ErpWindow.Drop()`(프로그램 빼기) + 결과 모름. 폰으로 채우기의 프로그램을 넣거나 빼는 부름에 브라우저가 답하지 않으면 남았는지 알 수 없으므로 그 창을 닫는다.
- 확정한 날(steps일 때만 더 조심): '상태' 칸을 '마감일지 삭제' 단추와 상관없이 읽어 확정이면 건너뛰고, 마감일지가 있는데 상태가 작성중 · 확정이 아니면 칸을 바꾸기 전에 `cellsMissing`으로 멈춘다. ERP 자동 마감 · 사람 길은 그대로.
- `login`이면 `Page.bringToFront`.

## 6. PC 청구 탭 (`components/claim/phone/pc/erpRelay.ts`)
- `createErpRelay({call, ticks, read, ready, memoBusy, reading, say, onRun, now})`. usePhoneRelay의 `handle`이 `cmd.k`가 erp로 시작하면 넘긴다. 청구 자료를 불러오지 않아도 된다.
- `read()` = 병원 이름 + 저장된 비트 설정(`loadErpSettings` · `readBitSettings`, 저장한 적 없으면 null). 읽는 곳은 `components/erp/phone/erpPc.ts`(로그인한 사람의 RLS로, 이 파일만).
- 숫자: 날마다 `closing.day` → `isClosingDay` → `buildBitList` → `jobOf` → `JSON.stringify(job)`. 짝마다 마지막 쪽지 셋까지(해시 · 글 · 때)를 메모리에 두고 30분 지나면 버린다. 해시는 Worker가 아니라 `crypto.subtle`(집계라 화면 코드가 다뤄도 된다: ERP 마감 탭과 같음).
- 채우기: 바쁨 → 해시 찾기 → `erp.fill` → 3초마다 `erp.fillState`(가려진 탭에서도 도는 Worker 시계) → 걸음이 바뀌면 `erpRun`, 끝이면 `erpEnd`. 답을 받을 기기 = 시킨 기기 + 도는 동안 상태를 물은 기기. 1분 동안 답을 못 받으면 결과 모름(비트에 넣는 중 · PC가 비트 자료를 불러오는 중에는 도우미가 답하지 못하므로 세지 않는다).
- 쪽지 이름표: 보던 쪽지가 도우미에 없으면 그 결과(같은 이름표일 때만) 또는 결과 모름으로 끝내고, 새로 도는 것은 따로 본다. 새로 시키기 앞에도 이렇게 맞춘다. `erp.fill`이 오류여도 확실한 거절이 아니면 상태를 물어 제 쪽지면 이어 본다.
- 폰 청구메모 [넣기] 앞: `filling()`이 도우미에 묻는다(다른 브라우저가 시킨 것도 앎).
- `erp` 상태를 물으면 도우미에 `erp.fillState`를 물어 이어 본다(탭을 새로 고친 뒤에도, AC-19405.2).
- 오류 번호 바꾸기: `E-ERP-BUSY` → `E-PHONE-ERP-BUSY`, `E-ERP-OPEN` · `E-ERP-NO-BROWSER` · `E-ERP-WINDOW` → `E-PHONE-ERP-OPEN`, `E-ERP-JOB` → `E-PHONE-ERP-CHANGED`, `E-PHONE-SIGN` → `E-PHONE-ERP-SIGN`, `E-BRIDGE-BUSY` → `E-PHONE-BUSY`. 그 밖은 그대로.

## 7. 폰 화면 (`components/erp/phone/`)
- `erpSession.ts`(화면 없는 흐름, 시험은 가짜 통로) · `PhoneErp.tsx`(화면) · `numbers.ts`(쪽지 → 묶음 · 네 칸 · 날 줄, 순수) · `texts.ts`.
- 기다림 한도: 상태 2분 · 숫자 4분 · 채우기 2분 · 멈추기는 끝까지. 넘으면 `E-PHONE-ERP-OLD`(숫자 · 채우기는 먼저 상태를 다시 묻는다).
- 짝짓기는 `PhoneMemo`에 `onPaired`를 줘 같은 화면을 쓴다. 모양은 `phoneUi`.
- `ErpScreen`은 비트 병원 + `useHandheld()` + 체험판 아님일 때만 `PhoneErp`를 그린다.

## 8. 새 오류 번호 (`lib/errors.ts`)
`E-PHONE-ERP-SETUP` · `-NAME` · `-HELPER` · `-OLD` · `-BUSY` · `-OPEN` · `-CHANGED` · `-SIGN` · `-LOST`, 도우미 `E-ERP-WINDOW`.

## 9. 위험
| 위험 | 막는 법 |
|---|---|
| 서버나 PC 브라우저가 사람 누름 없이 채움 | 도우미가 폰 서명을 다시 본다(AC-19403.4). 쪽지 글 전체가 서명에 든다 |
| 다른 병원 ERP에 채움 | 확인 판에 병원 이름, 그 PC ERP 창의 로그인 자리는 그 PC에만. 저절로 견주지는 않음(비목표) |
| 옛 숫자로 덮어씀 | 쪽지 30분 · 승인 10분 |
| 저장 도중 끊겨 반만 저장 | 멈추기는 날 사이에서만. 창이 닫히면 결과 모름으로 알린다 |
| 앞 기기 · 앞 쪽지의 결과를 제 것으로 봄 | 진행 · 결과 · 멈추기에 쪽지 이름표 |
| 다 채운 ERP 창을 닫지 않아 도우미 새 판 · 저절로 올리기가 미뤄짐 | 지금 규칙(창이 있으면 미룸) 그대로. 사용자에게 퇴근 전에 닫으라고 알린다(사람이 확정하러 쓰는 창이라 저절로 닫지 않음) |
| ERP 창이 뜨며 비트 입력을 방해 | 청구메모 입력 중이면 열지 않음, 채우는 동안 폰 넣기 막음 |
| 다른 창(phone-memo REQ-19118)과 같은 파일 | 새 파일로 떼고, 그 판이 운영에 오른 뒤 이어 붙임 |
