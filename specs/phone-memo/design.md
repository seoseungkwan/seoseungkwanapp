# 설계: 폰으로 청구메모 넣기 (phone-memo)

> requirements.md의 REQ-19101~19115를 어떻게 만드는지. 시안 `docs/mockups/phone-memo/`. 결정 기록은 ADR-104.

## 1. 큰 그림

```
폰 브라우저(앱)                       Supabase(서울)                    비트 PC 브라우저(청구 탭)            PC 도우미
 PhoneMemo 화면 ── RPC ──▶ phone_links / phone_msgs ◀── RPC ── PhoneRelay(화면)                    
   │  잠긴 글만                    (잠긴 글 · 공개 열쇠 · 때)            │ 잠긴 글만                       
   ▼                                                                    ▼                                 
 phone.worker (풀기 · 서명)                                        precheck worker(풀기 · 목록 · 묶음) ──▶ bit.input + remote
 rows/Phone* (그리기)                                               (지금 메모 만드는 그 Worker)          서명 확인 → 비트에 넣기
```

- 평문(이름 · 메모 · 차트 줄)은 폰에서는 phone.worker → rows 화면 사이에만, PC에서는 지금처럼 precheck worker → rows 사이에만 있다. 서버로 가는 요청 본문은 공개 열쇠 · 짝 id · 쪽 · IV · 잠긴 글 · 폰 이름뿐이다(AC-19114.3).
- 화면(UI) 쪽 코드(`components/claim/phone`, `lib/phoneLink`)는 잠긴 글과 CryptoKey 손잡이만 다룬다. 푸는 것은 Worker다(AC-19112.5).
- 실시간 연결(Realtime · wss)을 쓰지 않고 RPC 묻기(poll)만 쓴다: CSP `connect-src`가 그대로다(Supabase https origin은 이미 있음).

## 2. 잠금 형식 (웹 `lib/phoneMemo/crypto.ts` · 도우미 `Precheck.Core/Phone`이 같다)

### 2-1. 열쇠
- PC: ECDH P-256 한 쌍(pc). 폰: ECDH P-256 한 쌍(phone) + ECDSA P-256 한 쌍(sign). 비밀 열쇠는 `extractable: false`.
- 공개 열쇠 글자 = raw 65바이트(04 ‖ X ‖ Y)의 표준 base64(패딩 있음, 88자). DB 검사: `^B[A-Za-z0-9+/]{86}=$`.
- 잠금 열쇠: ECDH 공유 비트 256 → HKDF-SHA256(salt = UTF-8 짝 id(소문자 uuid), info = UTF-8 `ssk-phone-memo/1`) → AES-GCM 256(`extractable: false`). 두 쪽이 각자 만든다. 서버 · 도우미는 못 만든다.

### 2-2. 짝 숫자 (AC-19102.1)
- `d = SHA-256(UTF-8("ssk-phone-pair/1\n" + link + "\n" + pcKey + "\n" + phoneKey + "\n" + signKey))`
- `code = (d[0..4]를 big-endian uint32로) % 1000000`, 6자리 앞 0 채움. 보일 때 `"482 913"`(앞 3 · 빈칸 · 뒤 3).
- 시험 값: link `6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5`,
  pcKey `BBucq/11jWcdzfH7NgjJvNRYU/oVDnJZdsGc8z8m2ot2Bt89gKX1Xg225rW1b6W42ncUgoqJX0hkXDaRsfiLe60=`,
  phoneKey `BCAbS4Xn4LEntEdornC0ZYOI9BpzzVuTGyY/WV3yLAh1XqA1VEYKsb1+VbJL6mQoVB0TPQMF/0vQLhcejdxHcRk=`,
  signKey `BGq3xxVuhrvOcp6uSwI7BUX+yGOEbgLbwwkgLPMNVSfMRxgbEZiAsV004bCnwecw8r746IGHq8Fvna6q6I1YIaI=` → `474582`.

### 2-3. 글 잠그기 (AC-19102.2)
- AES-GCM, IV 12바이트 무작위(base64 16자), AAD = UTF-8 `"ssk-phone-memo/1\n" + link + "\n" + side`(side = 보낸 쪽 `pc` | `phone`). 평문 = UTF-8 JSON `{ "k": 종류, ... }`(3절). 잠긴 글 = base64.
- 풀다 틀리면 오류 하나(`bad`)만 내고 글은 어디에도 싣지 않는다.

### 2-4. 내용 해시 (AC-19102.3)
- 사람 id `h = hex(SHA-256(UTF-8 visitKey))`(64자 소문자).
- 내용 `canon = [only ? "x" : "m", memo, notes, dx].join("\u001e")`
  - `notes` = 코드 순(서수 비교)으로 `code + "\u001f" + text + "\u001f" + (ifEmpty ? "1" : "0")`를 `"\u001d"`로 이음
  - `dx` = 코드 순(서수 비교)으로 `"\u001f"`로 이음. 특정내역만 넣는 줄(extraOnly)은 `only` 참 · `memo` 빈 글
- `c = hex(SHA-256(UTF-8 canon))`, 짝 글 `pair = h + ":" + c`.
- 시험 값: visitKey `12345|2026-12-22|1`, memo `Lt L4,5 MBB 시행함\n요통 지속`, notes `[{MM421, "Rt shoulder", false}]`, dx `[M7531, M5456]` →
  `c94cf6648825448323b8aa7cd59c91837143f8b3e90a3612c65ab6f9634b4eda:0f529cc1c78dccfc2b756f7fb1e562603686589b2dbe18e59fd0b3c26e8ec945`.
  visitKey `67890|2026-12-22|2`, extraOnly, dx `[M5456]` →
  `0b4cc7599ae42eaeff0458052ec658c1a6dbb0efa2444aecea189a38f7b4c0b6:5d89a0d884a68db6f6af60319aa0b68983296c13eebc74721bc5d884f7de49d2`.

### 2-5. 승인 서명 (AC-19102.4 · REQ-19110)
- `all` = 켠 사람의 `pair`를 서수 순으로 줄 세움(500개까지).
- 서명 글 `"ssk-phone-input/1\n" + link + "\n" + institution + "\n" + at + "\n" + nonce + "\n" + hex(SHA-256(UTF-8(all.join("\n"))))`
  - `institution` = 도우미 등록 기관기호(`bit.check`의 institutionCode), `at` = 밀리초 정수 글자, `nonce` = 무작위 16바이트 base64(24자)
- ECDSA P-256 · SHA-256, 서명은 IEEE P1363(r ‖ s, 64바이트) base64(88자). WebCrypto와 .NET `ECDsa.VerifyData`의 기본 꼴이 같다.
- 시험 값: 위 두 줄(`all`은 서수 순이라 `0b4c…`가 앞) · institution `12345678` · at `1766400000000` · nonce `AAECAwQFBgcICQoLDA0ODw==` →
  서명 글의 해시 `49d1b987b4f11503855c01be78fc0fb859e9e0afe505c15f5bb66127f9a9951a`, 위 signKey로 확인되는 서명
  `kmnpqoCP903W9juZWVNrypasCUw5b7Z5x1nEsvW5YSSemT4lH615eMHEQm/Z2g66Lfy0Vl8c3Xkn9kt3cY0cHg==`.

## 3. 주고받는 글 (잠긴 글 안의 JSON, `lib/phoneMemo/messages.ts`가 모양 검사)

| 보낸 쪽 | k | 칸 | 뜻 |
|---|---|---|---|
| phone | `ask` | `{ q: 'state' }` | PC 상태를 묻는다(③을 열 때 · [다시 확인]) |
| pc | `state` | `{ period: {from,to}|null, institution, ready: bool }` | 내원내역 기간(`bit.listPeriod`) · 기관기호(`bit.check`) · 청구 화면이 받을 수 있나 |
| phone | `list` | `{ day }` | 그날 목록을 달라 |
| pc | `list` | `{ day, items: PhoneItem[], counts: {go, check, done} }` | 4절 |
| phone | `edit` | `{ day, id, memo?, notes?: {code,text}[], picks?: {code,on}[] }` | 고친 것만 |
| phone | `input` | `{ day, at, nonce, sig, all: string[] }` | 승인(2-5) |
| pc | `run` | `{ order: id[], done, total }` | 시작 · 진행 |
| phone | `stop` | `{}` | 멈추기 |
| pc | `done` | `{ entered, lines: {id, name, date, reason}[], stopped: bool }` | 끝(가린 이름) |
| pc | `error` | `{ code, about: 'list'|'edit'|'input'|'state' }` | 오류 번호만 |

- `PhoneItem = { id(h), c, name(가린 이름), date, rx: string(처방 이름 ' · '), memo, only: bool, on: bool(경고 없으면 참), warns: string[], extra?: VisitExtra, today: bool, manual: bool, chart: ChartLine[] }`.
- 한 글 2,000,000자(잠긴 글 base64) 안. 넘으면 PC가 E-PHONE-TOO-BIG을 보낸다.

## 4. PC 쪽

### 4-1. precheck worker (지금 Worker에 더한다, `workers/precheck/phone.ts` + jobs.ts 이음)
- 화면 → Worker
  - `phoneOpen { ask, key: CryptoKey, link, iv, body }`: 푼다(AAD side `phone`). 답 `phoneOpen { ask, ok, cmd }` — `cmd`는 `{k:'ask'}` · `{k:'list', day}` · `{k:'edit', day}` · `{k:'input', day, count}` · `{k:'stop'}`로 날짜 · 수만 싣는다. edit는 이때 Worker 안에서 적용하고(editMemo · noteEdit · dxPick과 같은 함수, AC-19108.2), input 승인은 Worker 안에 둔다
  - `phoneSeal { ask, key, link, what }`: 잠가 돌려준다. `what`: `{k:'state', period, institution, ready}` · `{k:'list', selection, day}`(4-2) · `{k:'error', code, about}` · `{k:'run'|'done'}`는 Worker가 지금 폰 입력에서 채운다
  - `buildInputBatch`에 `phone: true`(그날 selection): 4-3
  - `phoneStop {}`: 다음 묶음을 보내지 않는다(AC-19111.1)
- 모두 오류 번호만 답한다. 푼 글 · 잠긴 글을 오류에 싣지 않는다

### 4-2. 목록 만들기 (`lib/phoneMemo/list.ts`, 순수)
- 그날 selection(`mode:'date', kind:'day', day`)으로 `targetsFor`를 부른다. `go` = batch의 미완료 + extras.only, `check` = left 묶음 가운데 done · nomemo가 아닌 것, `done` = 완료 수.
- 사람마다 지금 [비트에 입력]이 보낼 줄(`withExtras(itemOf(row, visit))`에서 replaces · appends를 뗀 것)로 `c`를 만든다. 이름은 `maskName`(lib/kakao/view와 같은 꼴), 경고 글은 그 진료의 점검 결과 규칙 제목.

### 4-3. 폰 입력 묶음 (AC-19109.3 · .4 · .6)
- `buildBatch('selection')` 줄 가운데 승인 `all`에 (h, c)가 있는 사람만. 없는 사람(바뀐 사람)은 미리 뺀 줄(`preLeft`)로 "폰에서 본 뒤 PC에서 바뀌어 넣지 않았어요". replaces · appends를 뗀다. 쓰다 멈춘 사람이 있거나 묶음이 없으면 E-PHONE-NEED-PC.
- 5명씩 자른다. 첫 묶음을 보내고, 답(끝 JSON)을 받으면 모아 두고, 멈추기가 없고 그 답이 finished면 다음 묶음을 보낸다.
- 모두 끝나면(또는 멈추면) 끝 JSON들을 하나로 합쳐(`mergeEnds`, 순수): results · unconfirmed는 차례로 잇고, status · code · reason은 처음으로 finished가 아닌 답의 것(없고 폰 멈추기면 `stopped` · E-PHONE-STOPPED · "폰에서 [멈추기]를 눌러 멈췄어요."), fields는 합집합, noAsk는 마지막 답. `run.items`는 보낼 사람 전부라 보내지 않은 사람은 답 없는 사람으로 [이어서 하기]에 든다. 그다음 지금의 `applyInputResults`를 한 번 부른다 → PC 입력 결과와 [다시 하기] · [이어서 하기]가 한 번의 입력처럼 된다.
- 묶음마다 `inputPart { run, from, total }`을 화면에 알린다(진행 숫자 = from + done).

### 4-4. PhoneRelay (`components/claim/phone/usePhoneRelay.ts`, ClaimScreen 안)
- 짝 열쇠(`lib/phoneLink/keys.ts`) · 서버 짝 줄 · 도우미 `phone.links`가 다 있을 때만 돈다. 시계는 `workers/tick.worker.ts`(4초, 가려진 탭에서도 Worker 시계는 덜 늦어짐) → `phone_poll(link,'pc',after)`.
- 받은 글마다 `phoneOpen` → cmd에 따라:
  - `ask` → `bit.listPeriod` · `bit.check` → `phoneSeal state` → `phone_msg_send`
  - `list` → 사람이 쓰는 중(입력 · 불러오기 · 비트 읽기 중, 또는 2분 안 이 탭의 누름 · 키)이면 `error E-PHONE-BUSY`. 불러온 기간에 그날이 없으면 `load({from:day,to:day}, 'dates')` 뒤 `phoneSeal list`
  - `edit` → (Worker가 이미 적용) `phoneSeal list`
  - `input` → `channel.startInput(run, 'selection', 그날 selection, { phone: true })`, 진행 · 끝을 `phoneSeal run/done`으로 보낸다. 끝난 결과는 `channel.keepMemo`에 남겨 메모 칸을 열면 보인다
  - `stop` → `phoneStop`
- 화면 자리: 날짜 칸(DateStep)의 오른쪽 380 칸에 카드(시안 PC ①~④). 결과 · 메모 칸에서는 청구 안 나눔 오른쪽에 작은 단추 "폰"(연결됨 · 넣는 중 표시)이 있고 누르면 같은 카드가 떠 있는 층으로 열린다(시안과 다른 점 1). 넣는 중에는 제목이 "폰에서 넣는 중 · {done} / {total}명"이다.
- 폰이 부른 불러오기는 날짜 칸에 머문다(`nextPage 'dates'`): 카드가 보이게. 사람이 돌아와 결과 · 메모를 누르면 그대로 있다.

### 4-5. 짝짓기 (PC)
- [폰 연결하기] → `keys.makePc()` → `phone_link_open(pcKey)` → 카드 ②. 시계마다 `phone_links` 그 줄을 읽어 `meet`이면 `phone.pair`(도우미 창) → 참이면 `phone_link_on` · 열쇠 저장 → ③. 거짓 · 오류면 `phone_link_off` · 열쇠 지움 → ①.

## 5. 폰 쪽

### 5-1. 자리
- `ClaimEntry`의 `no-extension` 모양에서 `isPhoneScreen()`(`(pointer: coarse)` 이고 너비 768 미만)이면 `ClaimOffline` 대신 `PhoneMemo`, 그 아래에 건수 줄과 `OutsideCounts`를 그대로 둔다(AC-19113.1). PC는 그대로(AC-19113.2).

### 5-2. 화면 상태 (`components/claim/phone/PhoneMemo.tsx`)
- `start`(①) → [이 폰 연결] → `keys.makePhone()`(이전 짝은 `off` · 지움) → `phone_links` 그 병원 10분 안 `wait` 줄을 읽어 `phone_link_join` → `pair`(②, 숫자) → 줄이 `on`이면 열쇠 저장 `home`(③) / `off`면 ①.
- `home`(③) → 들어올 때 `ask state` · 2초마다 poll(답 기다림), 그 밖 5초. PC 마지막 연락 2분 넘으면 `away`(⑧).
- `list`(④) → 카드 누르면 `edit`(④-2) → [저장] `edit` 글 → 새 `list`가 오면 ④.
- [n명 비트에 넣기] → `confirm`(⑤) → [넣기] → phone.worker가 승인 서명 · 잠금 → `run`(⑥) → `done`(⑦) → [다른 날 넣기] → ③.
- 폰 화면 메모리에만 목록을 둔다. 탭을 떠나면 버린다. 열쇠만 IndexedDB.

### 5-3. phone.worker (`workers/phone.worker.ts`, 환자 자료 구역)
- `open { key, link, iv, body }` → 풀어 모양 검사 → 화면에 `{ k, ...값 }`(목록 · 진행 · 끝) / 오류 번호
- `seal { key, link, msg }` → 잠금(AAD side `phone`)
- `approve { key, sign, link, institution, day, items: {id,c}[] }` → 2-5대로 서명하고 `input` 글을 잠가 준다

## 6. 도우미 (0.32.0)

### 6-1. 명령 표 (`src/lib/bridge/commands.json`)
- `phone.pair` (patient false, confirm true): `link`(uuid 모양) · `pcKey` · `phoneKey` · `signKey`(2-1 모양) · `label`(1~20자) → `{ paired: bool }`
- `phone.off` (patient false): `link` → `{ ok: true }`
- `phone.links` (patient false): 없음 → `{ links: { link, label, pairedAt }[] }`
- `bit.listPeriod` (patient false): 없음 → `{ from: string|null, to: string|null }`
- `bit.input` payload에 `remote`(optional object): `link` · `at`(정수 글자 1~16자) · `nonce`(24자) · `sig`(88자) · `all`(1~500개, `^[0-9a-f]{64}:[0-9a-f]{64}$`) · `from`(0~499) · `of`(1~500)

### 6-2. 코어 (`helper/src/Precheck.Core/Phone/`)
- `PhoneLinks`: 짝 목록(id · 서명 공개 열쇠 · 이름 · 짝지은 때 · 마지막 승인 때)을 DPAPI 파일(`phone-links.dat`, 도우미 자료 폴더)로. 20개까지(AC-19105.4)
- `PairCode`(2-2) · `ItemHash`(2-4) · `RemoteApproval`(2-5 확인 · 때 · 다시 쓰기 막기)
- `PhoneCommands`: `phone.pair`(창 = `IPhonePairWindow`, 5분) · `phone.off` · `phone.links`
- `bit.listPeriod`: `HospitalGate.Open` → `OpenUi` → `ReadListFilter` → 날짜를 YYYY-MM-DD로
- `InputCommands`: `remote`가 있으면 묶음 검사 다음에 `RemoteApproval.Check`(짝 · 서명 · 때 · 목록 · 다시 쓰기) → `InputRunner.Run(batch, registration, noAsk, remote: true)`: 확인 창 없음 · noAskOn 거짓 · MustAsk면 stopped E-PHONE-NEED-PC · 진행 창을 폰 글로
- 승인 상태는 프로세스 메모리(짝마다 지금 승인 at · nonce · 받은 사람)와 파일(마지막 승인 때)

### 6-3. 창 (`helper/src/Precheck.Windows/PhonePairWindow.cs`, `ProgressWindow` 폰 글)
- 짝 창 제목 "청구 도우미 · 폰 연결", 글 시안 PC ② 그대로, 숫자 크게, [연결](기본) · [취소]. 맨 위 · 초점 뺏지 않음은 `SheetConfirmWindow`와 같다.

## 7. 서버 (SQL `supabase/migrations/20261223100000_phone_memo.sql`)
- 두 표 RLS 켬, 기본 권한 회수. `phone_links`만 select(그 병원 원장 · 보는 중 아님, restrictive). `phone_msgs`는 권한 없음.
- 함수(security definer, `search_path = ''`, authenticated만 execute): `phone_link_open` · `phone_link_join` · `phone_link_on` · `phone_link_off` · `phone_msg_send` · `phone_poll`. 모두 `my_hospital_id()`가 있고 `admin_view_hospital_id()`가 null일 때만.
- 지우기: `phone_msg_send`가 넣기 전에 그 짝의 1시간 지난 글을 지운다(ADR-062 '넣을 때 DB가 지운다'와 같은 꼴). 끊긴 짝의 글은 다음 짝짓기 때(`phone_link_open`) 그 병원 `off` 줄의 글을 지운다.

## 8. 울타리 (REQ-19114)
- eslint 환자 자료 구역에 `src/lib/phoneMemo/**` 더함. `workers/**`는 이미 구역.
- 폰 줄 화면은 `src/components/claim/rows/Phone*.tsx`(이미 rows 규칙). `components/claim/phone/**`은 청구 화면 규칙(브라우저 저장소 금지): IndexedDB는 `lib/phoneLink/keys.ts`에서만.
- `src/guardrails.test.ts`에 `lib/phoneMemo` 구역 시험을 더한다.

## 9. 오류 번호 (`lib/errors.ts`)
| 번호 | 무엇이 | 어떻게 |
|---|---|---|
| E-PHONE-LINK | 폰 연결 자료를 읽거나 저장하지 못했어요 | 잠시 뒤 다시 해 주세요. 계속되면 오류 번호와 함께 문의해 주세요. |
| E-PHONE-NO-PC | 연결을 기다리는 PC가 없어요 | 비트 PC 청구 탭에서 [폰 연결하기]를 먼저 누르고 10분 안에 [이 폰 연결]을 눌러 주세요. |
| E-PHONE-BUSY | PC에서 청구 탭을 쓰는 중이에요 | PC에서 하던 일이 끝나면 다시 해 주세요. |
| E-PHONE-NEED-PC | PC에서 먼저 확인할 것이 있어 폰에서는 넣지 않았어요 | 비트 PC 청구 탭에서 넣어 주세요. |
| E-PHONE-SIGN | 폰에서 누른 것을 도우미가 확인하지 못해 넣지 않았어요 | 폰에서 다시 불러와 [넣기]를 눌러 주세요. 계속되면 폰 연결을 끊고 다시 지어 주세요. |
| E-PHONE-NOT-PAIRED | 이 PC 도우미에 폰 연결이 없어요 | 폰 연결을 끊고 PC 옆에서 다시 지어 주세요. |
| E-PHONE-STOPPED | 폰에서 [멈추기]를 눌러 멈췄어요 | 남은 사람은 다시 [넣기]를 누르거나 PC 청구 탭에서 [이어서 하기]를 눌러 주세요. |
| E-PHONE-TOO-BIG | 그날 메모가 너무 많아 폰으로 보내지 못했어요 | PC 청구 탭에서 넣어 주세요. |
| E-PHONE-BAD | PC와 주고받은 글을 풀지 못했어요 | 폰 연결을 끊고 PC 옆에서 다시 지어 주세요. |
| E-BIT-LIST-WINDOW | 비트 내원내역 창을 찾지 못했어요 | 비트에서 외래진료실 내원내역 창을 띄워 주세요. |

## 10. 시안에 없는 글자 (기본값)
- 짝 없음: E-PHONE-NO-PC 안내(오류 카드)
- 빈 목록: "그날 넣을 메모가 없어요."
- 멈추는 중: [멈추기] 자리에 "멈추는 중…"(눌리지 않음)
- 바뀐 사람의 결과 까닭: "폰에서 본 뒤 PC에서 바뀌어 넣지 않았어요"
- 특정내역만 넣는 사람 카드의 메모 칸: "청구메모는 비트에 넣었어요 · 특정내역 · 상병만 넣어요"
- PC 결과 · 메모 칸의 작은 단추: "폰" + 상태 알약(연결됨 · 넣는 중)

## 11. 시안과 다른 점
1. PC 카드는 날짜 칸 오른쪽 칸에만 늘 있고, 결과 · 메모 칸에서는 작은 단추로 열린다(메모 칸 두 칸 보기 폭을 지키려고).
2. 폰 ④-2 [차트 보기]는 누르면 그 자리에 차트 줄을 펼친다(시안은 닫힌 모양만).
