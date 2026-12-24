# 설계: 폰으로 청구메모 넣기 (phone-memo)

> requirements.md의 REQ-19101~19115를 어떻게 만드는지. 시안 `docs/mockups/phone-memo/`. 결정 기록은 ADR-106(ADR-105는 같은 날 phone-app이 먼저 씀).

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

### 2-2. 짝 숫자 (AC-19102.1 · AC-19102.5, 먼저 잠그기 — 검토 고침 R4)
- 서버를 쥔 사람이 가운데 끼어 두 쪽 숫자를 맞추지 못하게, PC는 열쇠를 먼저 잠가(commit) 두고 폰 열쇠를 본 뒤에야 드러낸다(reveal).
  - PC [폰 연결하기]: PC 열쇠(ECDH)와 한 번 값 `pcNonce`(무작위 16바이트 base64, 24자)를 만들고 `commit = base64(SHA-256(UTF-8("ssk-phone-commit/1\n" + pcKey + "\n" + pcNonce)))`(44자)만 `phone_link_open`에 넣는다.
  - 폰 join: 그 줄의 commit을 기억하고 폰 열쇠 · 서명 열쇠를 넣는다(`meet`).
  - PC: `meet`을 본 뒤에만 `phone_link_reveal(link, pcKey, pcNonce)` → `phone.pair`(도우미가 숫자를 스스로 셈함).
  - 폰: 줄에 pcKey · pcNonce가 나타나면 join 때 본 commit과 다시 셈한 값이 같을 때만 숫자를 보인다. 다르면 짝 `off` · 열쇠 지움 · E-PHONE-BAD, 60초 안에 안 나타나면 짝 `off` · E-PHONE-NO-PC. 그동안 폰은 ① 화면에 [이 폰 연결]이 눌리지 않는 채로 둔다(새 글자 없음).
- `d = SHA-256(UTF-8("ssk-phone-pair/2\n" + link + "\n" + pcKey + "\n" + phoneKey + "\n" + signKey + "\n" + pcNonce))`
- `code = (d[0..4]를 big-endian uint32로) % 1000000`, 6자리 앞 0 채움. 보일 때 `"482 913"`(앞 3 · 빈칸 · 뒤 3).
- 시험 값: link `6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5`,
  pcKey `BBucq/11jWcdzfH7NgjJvNRYU/oVDnJZdsGc8z8m2ot2Bt89gKX1Xg225rW1b6W42ncUgoqJX0hkXDaRsfiLe60=`,
  phoneKey `BCAbS4Xn4LEntEdornC0ZYOI9BpzzVuTGyY/WV3yLAh1XqA1VEYKsb1+VbJL6mQoVB0TPQMF/0vQLhcejdxHcRk=`,
  signKey `BGq3xxVuhrvOcp6uSwI7BUX+yGOEbgLbwwkgLPMNVSfMRxgbEZiAsV004bCnwecw8r746IGHq8Fvna6q6I1YIaI=`,
  pcNonce `AAECAwQFBgcICQoLDA0ODw==` → commit `MeOKbG1aSgVx0nFDX6v4NshGh6BArYpAbDurCF4rtI0=`, 숫자 `888517` (옛 판 `ssk-phone-pair/1` · 한 번 값 없음은 `474582`였다).

### 2-3. 글 잠그기 (AC-19102.2)
- AES-GCM, IV 12바이트 무작위(base64 16자), AAD = UTF-8 `"ssk-phone-memo/1\n" + link + "\n" + side`(side = 보낸 쪽 `pc` | `phone`). 평문 = UTF-8 JSON `{ "k": 종류, ... }`(3절). 잠긴 글 = base64.
- 풀다 틀리면 오류 하나(`bad`)만 내고 글은 어디에도 싣지 않는다.

### 2-4. 내용 해시 (AC-19102.3)
- 사람 id `h = hex(SHA-256(UTF-8 visitKey))`(64자 소문자).
- 내용 `canon = [only ? "x" : "m", memo, notes, dx].join("\u001e")`
  - `notes` = 코드 순(서수 비교)으로 `code + "\u001f" + text + "\u001f" + (ifEmpty ? "1" : "0")`를 `"\u001d"`로 이음
  - `dx` = 코드 순(서수 비교)으로 `"\u001f"`로 이음. 특정내역만 넣는 줄(extraOnly)은 `only` 참 · `memo` 빈 글
- 2차(0.32.1): 바꾸거나 붙이는 사람만 canon 끝에 `"\u001e" + "r" + "\u001f" + replaces` 또는 `"\u001e" + "a" + "\u001f" + appends`를 잇는다(없으면 옛 값 그대로). 아래 첫 줄에 replaces `어깨 충격파`면 c = `ed4398e4dd8ec41cc2373a90c8c0a4803d77bb88b6401b11c78c9fab146ecc62`, appends면 `d36afecd3c3a70b969b4f190f92acf14154669893800e0d47ff35f4fef8236ea`.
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
  서명 글 마지막 줄(정렬한 목록)의 해시 `49d1b987b4f11503855c01be78fc0fb859e9e0afe505c15f5bb66127f9a9951a`, 위 signKey로 확인되는 서명
  `kmnpqoCP903W9juZWVNrypasCUw5b7Z5x1nEsvW5YSSemT4lH615eMHEQm/Z2g66Lfy0Vl8c3Xkn9kt3cY0cHg==`.

## 3. 주고받는 글 (잠긴 글 안의 JSON, `lib/phoneMemo/messages.ts`가 모양 검사)

| 보낸 쪽 | k | 칸 | 뜻 |
|---|---|---|---|
| phone | `ask` | `{ q: 'state' }` | PC 상태를 묻는다(③을 열 때 · [다시 확인]) |
| pc | `state` | `{ period: {from,to}|null, institution, ready: bool }` | 내원내역 기간(`bit.listPeriod`) · 기관기호(`bit.check`) · 청구 화면이 받을 수 있나 |
| phone | `list` | `{ day, auto?: true }` | 그날 목록을 달라. PC는 늘 비트에서 다시 읽는다. auto = 폰이 저절로 부름(AC-19116.6) |
| pc | `list` | `{ day, items: PhoneItem[], counts: {go, check, done} }` | 4절 |
| phone | `edit` | `{ day, id, memo?, notes?: {code,text}[], picks?: {code,on}[] }` | 고친 것만 |
| phone | `input` | `{ day, at, nonce, sig, all: string[] }` | 승인(2-5) |
| pc | `run` | `{ order: id[], done, total }` | 시작 · 진행 |
| phone | `stop` | `{}` | 멈추기 |
| pc | `done` | `{ entered, lines: {id, name, date, reason}[], stopped: bool }` | 끝 |
| pc | `error` | `{ code, about: 'list'|'edit'|'input'|'state' }` | 오류 번호만 |

- `PhoneItem = { id(h), c, name(이름 전체), date, rx: { name, qty: number|null, benefit }[](RxRow 차례, name은 short), dx: { c, n, m }[](VisitDxLine), old?: { how: 'replace'|'append', text }(비트에 있는 메모), memo, only: bool, on: bool(경고 없으면 참), warns: string[], extra?: VisitExtra, today: bool, manual: bool, chart: ChartLine[] }`.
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
- 사람마다 지금 [비트에 입력]이 보낼 줄(`withExtras(itemOf(row, visit))`에서 checkedByHand만 뗀 것)로 `c`를 만든다. 이름은 그대로, 경고 글은 그 진료의 점검 결과 규칙 제목.

### 4-3. 폰 입력 묶음 (AC-19109.3 · .4 · .6)
- `buildBatch('selection')` 줄 가운데 승인 `all`에 (h, c)가 있는 사람만. 없는 사람(바뀐 사람)은 미리 뺀 줄(`preLeft`)로 "폰에서 본 뒤 PC에서 바뀌어 넣지 않았어요". replaces · appends는 그대로 싣고 checkedByHand만 뗀다. 쓰다 멈춘 사람이 있거나 묶음이 없으면 E-PHONE-NEED-PC.
- 5명씩 자른다. 첫 묶음을 보내고, 답(끝 JSON)을 받으면 모아 두고, 멈추기가 없고 그 답이 finished면 다음 묶음을 보낸다.
- 모두 끝나면(또는 멈추면) 끝 JSON들을 하나로 합쳐(`mergeEnds`, 순수): results · unconfirmed는 차례로 잇고, status · code · reason은 처음으로 finished가 아닌 답의 것(없고 폰 멈추기면 `stopped` · E-PHONE-STOPPED · "폰에서 [멈추기]를 눌러 멈췄어요."), fields는 합집합, noAsk는 마지막 답. `run.items`는 보낼 사람 전부라 보내지 않은 사람은 답 없는 사람으로 [이어서 하기]에 든다. 그다음 지금의 `applyInputResults`를 한 번 부른다 → PC 입력 결과와 [다시 하기] · [이어서 하기]가 한 번의 입력처럼 된다.
- 묶음마다 `inputPart { run, from, total }`을 화면에 알린다(진행 숫자 = from + done).

### 4-4. PhoneRelay (`components/claim/phone/usePhoneRelay.ts`, ClaimScreen 안)
- 짝 열쇠(`lib/phoneLink/keys.ts`) · 서버 짝 줄 · 도우미 `phone.links`가 다 있을 때만 돈다. 시계는 `workers/tick.worker.ts`(4초, 기기가 연락하는 동안 1초(5차), 가려진 탭에서도 Worker 시계는 덜 늦어짐) → `phone_poll(link,'pc',after)`.
- 받은 글마다 `phoneOpen` → cmd에 따라:
  - `ask` → `bit.listPeriod` · `bit.check` → `phoneSeal state` → `phone_msg_send`
  - `list` → 사람이 쓰는 중(입력 · 불러오기 · 비트 읽기 중, 또는 2분 안 이 탭의 누름 · 키)이면 `error E-PHONE-BUSY`. auto면 `bit.listPeriod`의 `idle`이 120초보다 작거나 null일 때도 `E-PHONE-BUSY`. 그 밖에는 늘 `load`(그날이 불러온 기간 안이면 그 기간 · 지금 칸 그대로, 아니면 그날만 · 날짜 칸) 뒤 `phoneSeal list`
  - `edit` → (Worker가 이미 적용) `phoneSeal list`
  - `input` → `channel.startInput(run, 'selection', 그날 selection, { phone: true })`, 진행 · 끝을 `phoneSeal run/done`으로 보낸다. 끝난 결과는 `channel.keepMemo`에 남겨 메모 칸을 열면 보인다
  - `stop` → `phoneStop`
- 화면 자리: 날짜 칸(DateStep)의 오른쪽 380 칸에 카드(시안 PC ①~④). 결과 · 메모 칸에서는 청구 안 나눔 오른쪽에 작은 단추 "폰"(연결됨 · 넣는 중 표시)이 있고 누르면 같은 카드가 떠 있는 층으로 열린다(시안과 다른 점 1). 넣는 중에는 제목이 "폰에서 넣는 중 · {done} / {total}명"이다.
- 폰이 부른 불러오기는 날짜 칸에 머문다(`nextPage 'dates'`): 카드가 보이게. 사람이 돌아와 결과 · 메모를 누르면 그대로 있다.

### 4-5. 짝짓기 (PC)
- [폰 연결하기] → `keys.makePc()`(PC 열쇠 + 한 번 값) → `phone_link_open(commit)`(2-2) → 카드 ②. 시계마다 `phone_links` 그 줄을 읽어 `meet`이면 `phone_link_reveal(pcKey, pcNonce)` → `phone.pair`(도우미 창, pcNonce 함께) → 참이면 `phone_link_on` · 열쇠 저장 → ③. 거짓 · 오류면 `phone_link_off` · 열쇠 지움 → ①.

## 5. 폰 쪽

### 5-1. 자리
- `ClaimEntry`의 `no-extension` 모양에서 `isPhoneScreen()`(`(pointer: coarse)` 이고 너비 768 미만)이면 `ClaimOffline` 대신 `PhoneMemo`, 그 아래에 건수 줄과 `OutsideCounts`를 그대로 둔다(AC-19113.1). PC는 그대로(AC-19113.2).
- 폰으로 연 청구 탭(열 때 확장이 없고 `isPhoneScreen()`, 체험판 아님)은 Worker · 도우미 통로 · 허용 묻기를 아예 하지 않고 위 모양(`NoHelperFrame`, 폰 고정)을 그린다. 폰 크롬(TWA 앱 포함)은 허용을 '막힘'으로 답해 `not-allowed` → 비트 PC 연결 화면으로 넘어갔기 때문이다(12-23 운영에서 봄). 서버는 폰을 모르므로 첫 그림(hydration)은 서버가 그린 '확인하는 중'(보는 중이면 `NoHelperFrame`)과 같게 그리고 바로 바꾼다. 열 때 정한 폰은 가로로 돌려도 폰 그대로다

### 5-2. 화면 상태 (`components/claim/phone/PhoneMemo.tsx`)
- `start`(①) → [이 폰 연결] → `keys.makePhone()`(이전 짝은 `off` · 지움) → `phone_links` 그 병원 10분 안 `wait` 줄을 읽어 commit을 기억하고 `phone_link_join` → 줄에 pcKey · pcNonce가 나타나 commit과 맞으면 `pair`(②, 숫자, 2-2) → 줄이 `on`이면 열쇠 저장 `home`(③) / `off`면 ①.
- `home`(③) → 들어올 때 `ask state` · 1초마다 poll(답 기다림 · 넣는 중), 그 밖 5초. PC 마지막 연락 2분 넘으면 `away`(⑧).
- `list`(④) → 카드 누르면 `edit`(④-2) → [저장] `edit` 글 → 새 `list`가 오면 ④.
- 자동 승인(REQ-19116, `session.ts`): 켜짐 값은 `lib/phoneLink/keys.ts` 폰 짝 기록의 `auto`(짝을 끊으면 함께 지워짐). 목록이 오면 `on`이고 이번 화면에서 아직 자동으로 보내지 않은 `id:c`만 바로 승인한다. 5분 시계는 poll 시계에 얹고 `document.hidden`이면 하지 않는다. [멈추기] · BUSY 아닌 오류면 끈다
- [n명 비트에 넣기] → `confirm`(⑤) → [넣기] → phone.worker가 승인 서명 · 잠금 → `run`(⑥) → `done`(⑦) → [다른 날 넣기] → ③.
- 폰 화면 메모리에만 목록을 둔다. 탭을 떠나면 버린다. 열쇠만 IndexedDB.

### 5-3. phone.worker (`workers/phone.worker.ts`, 환자 자료 구역)
- `open { key, link, iv, body }` → 풀어 모양 검사 → 화면에 `{ k, ...값 }`(목록 · 진행 · 끝) / 오류 번호
- `seal { key, link, msg }` → 잠금(AAD side `phone`)
- `approve { key, sign, link, institution, day, items: {id,c}[] }` → 2-5대로 서명하고 `input` 글을 잠가 준다

## 6. 도우미 (0.32.0 · 2차 0.32.1)

### 6-1. 명령 표 (`src/lib/bridge/commands.json`)
- `phone.pair` (patient false, confirm true): `link`(uuid 모양) · `pcKey` · `phoneKey` · `signKey`(2-1 모양) · `pcNonce`(16바이트 base64, 24자, 2-2) · `label`(1~20자) → `{ paired: bool }`
- `phone.off` (patient false): `link` → `{ ok: true }`
- `phone.links` (patient false): 없음 → `{ links: { link, label, pairedAt }[] }`
- `bit.listPeriod` (patient false): 없음 → `{ from: string|null, to: string|null, idle: number|null }`(idle = 그 PC의 마지막 마우스 · 키보드에서 지난 초, GetLastInputInfo, 0.32.1부터)
- `bit.input` payload에 `remote`(optional object): `link` · `at`(정수 글자 1~16자) · `nonce`(24자) · `sig`(88자) · `all`(1~500개, `^[0-9a-f]{64}:[0-9a-f]{64}$`) · `from`(0~499) · `of`(1~500)

### 6-2. 코어 (`helper/src/Precheck.Core/Phone/`)
- `PhoneLinks`: 짝 목록(id · 서명 공개 열쇠 · 이름 · 짝지은 때 · 마지막 승인 때 · 짝지은 때의 기관기호, AC-19105.5 — 옛 파일 줄에 기관기호가 없으면 그 짝은 없는 것으로 본다)을 DPAPI 파일(`phone-links.dat`, 도우미 자료 폴더)로. 20개까지(AC-19105.4)
- `PairCode`(2-2) · `ItemHash`(2-4) · `RemoteApproval`(2-5 확인 · 때 · 다시 쓰기 막기)
- `PhoneCommands`: `phone.pair`(창 = `IPhonePairWindow`, 5분) · `phone.off` · `phone.links`
- `bit.listPeriod`: `HospitalGate.Open` → `OpenUi` → `ReadListFilter` → 날짜를 YYYY-MM-DD로
- `InputCommands`: `remote`가 있으면 묶음 검사 다음에 `RemoteApproval.Check`(짝 · 서명 · 때 · 목록 · 다시 쓰기) → `InputRunner.Run(batch, registration, noAsk, remote: true)`: 확인 창 없음 · noAskOn 거짓 · MustAsk면 stopped E-PHONE-NEED-PC · 진행 창을 폰 글로
- 승인 상태는 프로세스 메모리(짝마다 지금 승인 at · nonce · 받은 사람)와 파일(마지막 승인 때)

### 6-3. 창 (`helper/src/Precheck.Windows/PhonePairWindow.cs`, `ProgressWindow` 폰 글)
- 짝 창 제목 "청구 도우미 · 폰 연결", 글 시안 PC ② 그대로, 숫자 크게, [연결](기본) · [취소]. 맨 위 · 초점 뺏지 않음은 `SheetConfirmWindow`와 같다.

## 7. 서버 (SQL `supabase/migrations/20261223100000_phone_memo.sql`)
- 두 표 RLS 켬, 기본 권한 회수. `phone_links`만 select(그 병원 원장 · 보는 중 아님, restrictive). `phone_msgs`는 권한 없음.
- 함수(security definer, `search_path = ''`, authenticated만 execute): `phone_link_open` · `phone_link_join` · `phone_link_reveal` · `phone_link_on` · `phone_link_off` · `phone_msg_send` · `phone_poll`. 모두 `my_hospital_id()`가 있고 `admin_view_hospital_id()`가 null일 때만.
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
| E-PHONE-BUSY | PC를 쓰는 중이에요 | PC에서 하던 일이 끝나면 다시 해 주세요. |
| E-PHONE-NEED-PC | PC에서 먼저 확인할 것이 있어 폰에서는 넣지 않았어요 | 비트 PC 청구 탭에서 넣어 주세요. |
| E-PHONE-SIGN | 폰에서 누른 것을 도우미가 확인하지 못해 넣지 않았어요 | 폰에서 다시 불러와 [넣기]를 눌러 주세요. 계속되면 폰 연결을 끊고 다시 지어 주세요. |
| E-PHONE-NOT-PAIRED | 이 PC 도우미에 폰 연결이 없어요 | 폰 연결을 끊고 PC 옆에서 다시 지어 주세요. |
| E-PHONE-STOPPED | 폰에서 [멈추기]를 눌러 멈췄어요 | 남은 사람은 다시 [넣기]를 누르거나 PC 청구 탭에서 [이어서 하기]를 눌러 주세요. |
| E-PHONE-TOO-BIG | 그날 메모가 너무 많아 폰으로 보내지 못했어요 | PC 청구 탭에서 넣어 주세요. |
| E-PHONE-BAD | PC와 주고받은 글을 풀지 못했어요 | 폰 화면과 PC 청구 탭을 새로 열어 주세요. 그래도 안 되면 폰 연결을 끊고 PC 옆에서 다시 지어 주세요. |
| E-PHONE-CHANGED | 폰에서 본 뒤 PC에서 메모가 바뀌어 넣지 않았어요 | 폰에서 다시 불러와 확인한 뒤 [넣기]를 눌러 주세요. |
| E-PHONE-AWAY | PC가 답이 없어요 | 고친 글은 이 화면에 그대로 있어요. PC의 청구 탭이 열려 있는지 보고 [저장]을 눌러 주세요. 앞서 누른 [저장]은 됐을 수도 있어요. |
| E-PHONE-RECHECK | 자동 승인을 껐어요 | 앞서 고친 글이 PC에 저장됐는지 알 수 없어요. 그날 메모를 다시 불러와 확인한 뒤 자동 승인을 켜 주세요. |
| E-PHONE-GONE | 고칠 사람을 PC 청구 탭에서 찾지 못했어요 | 고친 글을 복사해 두고 [취소]나 [되돌리기]를 누른 뒤, 그날 메모를 다시 불러와 고쳐 주세요. |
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
2. 폰 ④-2는 2차에서 [차트 보기]를 없애고 증상 · 상병 · 처방내역을 늘 펼친다(시안 p-edit-full).
3. 자동 승인 줄은 시안에는 ④에만 있으나 ③ · ⑦에도 둔다: 자동일 때는 ④에 머물지 않아 끌 자리가 없다.

## 12. 만들며 바꾼 점 (2026-12-23, 다시 자동 승인)

### PC Worker (TASK-4)
- 화면 → Worker `phoneOpen`은 `{ask, key, link, sealed:{iv, body}}`. 답 cmd `edit`에 `ok`(그 사람이 마지막 목록에 있었나)를 더한다
- `phoneSeal list`는 `{k:'list', day}`(그날 고르기는 Worker가 day로 만든다). `run`은 `{k:'run', done}`(도우미 진행 수, Worker가 0~모두 수로 자르고 차례 id를 채운다), `done`은 `{k:'done'}`(Worker가 마지막 폰 입력 결과로 채운다). 채울 것이 없으면 E-CLAIM-PARTIAL
- 잠근 글이 2,000,000자를 넘거나 목록이 500명을 넘으면 E-PHONE-TOO-BIG, 폰이 읽지 못할 모양이면 E-PHONE-BAD
- 목록: 불러온 기간 밖 날이면 E-CLAIM-PARTIAL, 쓰다 멈춘 사람 · 메모 막힘이면 E-PHONE-NEED-PC. 경고 글 = 그 진료 점검 결과의 규칙 제목(겹침 없앰). `check` = 남은 묶음 가운데 완료 · 메모 없음이 아닌 수, `done` = 완료 묶음에서 특정내역 · 상병만 넣을 사람을 뺀 수
- 넣기: 승인이 없거나 다른 날이면 E-PHONE-SIGN. 묶음이 없거나 승인한 사람이 모두 바뀌었으면 새 번호 E-PHONE-CHANGED. 바뀐 사람 = 승인 목록에 id는 있는데 c가 다른 사람. 승인 목록에 id도 없는 사람(폰에서 끈 사람)은 보내지도 결과에 남기지도 않는다
- 둘째 묶음부터 통로 실패 · 조각 실패면 그때까지 받은 끝 답에 그 번호의 stopped 끝을 더해 합친다. 폰 [멈추기]는 남은 묶음이 있을 때만 stopped · E-PHONE-STOPPED(마지막 묶음 뒤 멈추기는 finished). inputStart askPc는 거짓
- 끝 글 lines는 이번에 넣으러 보냈거나 바뀌어 뺀 사람 가운데 확인 필요 · 건너뜀인 사람만, 날짜가 없으면 `{달}-01`

### 폰 Worker · 열쇠 · 서버 말 (TASK-5)
- 시험 자리: phoneClient · tickClient 시험은 `src/workers/phone/client.test.ts` · `tick.test.ts`
- `lib/phoneLink`에 `pair.ts`(열쇠 + 서버 차례: 짝 넣기 · 확인 · 끊기) · `errors.ts`(PhoneLinkError)를 더한다. `server.send`는 2,000,000자 넘는 글을 서버에 보내지 않고 E-PHONE-TOO-BIG
- 폰 열쇠는 짝이 on이 된 뒤(finishPhone)에만 저장하고, PC는 기다리는 짝(waitPc)부터 저장한다. makePhone은 옛 짝을 지우고 그 id를 돌려줘 서버에서도 끊어 본다(실패는 무시)
- checkPair는 서버 상태가 off일 때만 열쇠를 지우고, 줄이 안 보이면(관리자 보기) 열쇠를 둔다. 마지막 연락을 모르면 '답 없음'이 아니다(화면이 정함)
- 묻기: 시작하자마자 한 번, 50개가 오면 바로 또, 상태를 먼저 알리고, 받은 번호를 넘기기 전에 옮긴다
- approve: 목록을 정렬하고 겹친 id를 거절, 기관기호는 `^[0-9A-Za-z]{1,20}$`. Worker 시간 넘김 · 죽음은 E-PHONE-LINK, 풀기 · 모양 실패는 E-PHONE-BAD. tick.worker는 타입만 가져온다

### 도우미 (TASK-3)
- 짝 창은 연결이 끊기면(StdinClosed 또는 ConnectionLost) 닫힌다. 승인 상태는 도우미 프로세스 하나에 하나, 승인 때는 메모리에 넣기 전에 파일에 먼저 적고 서명이 틀리면 아무것도 적지 않는다
- 묶음 검사는 from < 0 · of < 1 · of > 승인 수 · from + 사람 수 > of도 거절한다. 승인 검사를 지난 사람은 바로 받은 것으로 적어 같은 승인으로 다시 보낼 수 없다(폰은 새 승인을 만든다)
- `bit.listPeriod`는 오류 없이 두 날짜가 맞고 from ≤ to일 때만 날짜를, 아니면 둘 다 null. 크롬 확장 0.6.0은 새 명령 넷을 모르므로 바로 잇기(창구)로 이어진 PC에서만 폰 카드가 보인다(옛 길이면 `phone.links`가 거절 → 카드 없음)
- `helper/README.md`는 없어 만들지 않는다(TASK-8 Files에서 뺌)

### 서버 (TASK-1)
- off는 그 짝의 글을 지우고, 이미 off인 짝에 off는 참. poll은 1시간 안 글만, on이 아니면 other_seen null · 빈 목록, 쪽이 틀리면 22023
- 잠긴 글은 표준 base64(길이 4의 배수), 폰 이름에 제어 문자 거부. open · on은 병원마다 트랜잭션 잠금, on 상한은 짝지은 때가 최근인 것을 남긴다
- pc_key null은 23502, 색인 `phone_links(hospital_id, state)`, `phone_msgs_id_seq` 권한 회수

### PC 이어 주기 (TASK-6)
- PC 카드 상태는 `none`(옛 도우미 · 확장 길 · 관리자 보기 · 확인 중) · `off` · `wait` · `on`(넣는 중이면 run). 청구 탭을 다시 열었을 때 기다리던 짝(wait)이면 끊고 처음으로 간다
- 넣는 중 제목 "폰에서 넣는 중 · {done} / {total}명"은 ClaimEntry가 그리는 청구 제목(flow.ts `ClaimHeadline`에 phone 종류를 더함)이다

### 검토 고침 (2026-12-23, 코덱스 검토 둘 + 독립 검토)
- 1단계(나란히): 도우미 — 묶음 끝에서 누른 멈추기 · 멈춘 승인 닫기 · 다른 병원 등록 뒤 옛 짝 무효 · 원격 사람은 그 차트 · 날짜 내원에 그 내원번호가 있을 때만. PC Worker — 특정내역 코드 모양(한글 · _ · -) · 긴 글 자르기 · 개인정보 모양 글이 든 사람은 보내지 않고 확인 필요로 셈 · 끝 알림 `code` · `left`(멈춘 까닭 · 남은 사람 가운데 `lines`에 없는 수 — 폰 확인 필요 = `lines` + `left`, 도우미가 묶음 가운데서 멈춰 미처리로 돌려준 사람은 줄에 한 번만) · 저장 실패면 다음 묶음 멈춤 · 묶음마다 다시 대조 · 500명 넘으면 E-PHONE-TOO-BIG · 넣는 중 고치기는 E-PHONE-BUSY, 고치기는 저장된 뒤에만 성공(Worker 답 `{k:'edit', day, ok:true}` 또는 `{k:'edit', day, ok:false, code}` — 목록에 없는 사람 · 다른 날은 새 번호 E-PHONE-GONE, 저장 못 함은 E-STORE-FAILED) · `phone_poll`은 짝 줄을 잠그고 상태를 본다. 화면 — PC 탭을 다시 열어도 처리한 글 번호 뒤부터 · 보내기 차례 줄 · 진행은 2초에 한 번 + 묶음 끝 · 보내기 실패 다시 해 보기 · 폰 넣기 동안 PC 화면도 일하는 중 · 설정 새로 맞춤 확인 · 특정내역 · 상병 설정을 폰 길에도 보냄 · 남의 도우미 짝은 지우지 않음 · 진행 뒤 오류도 받음.
- 마지막 검토 고침: 폰 묶음의 `remote.of`는 보낸 수 + 이번 묶음 + 아직 남은 사람이다(바뀌어 뺀 사람은 세지 않음 — 마지막 묶음에서 도우미가 승인을 닫는다, 서명에는 들지 않음).
- 2단계: 짝 숫자 먼저 잠그기(2-2, AC-19101.11 · AC-19102.5, TASK-10)와 다른 병원으로 다시 등록하면 옛 짝 무효(AC-19105.5 — 도우미 `PhoneHelperServices`가 등록 기관기호를 읽는 길을 `PhoneServices`에 넘김). 표 `phone_links`에 `pc_commit` · `pc_nonce`를 더하고 `pc_key`는 드러내기 전까지 비어 있다. 이 SQL은 운영 DB에 넣기 전이라 같은 파일을 고친다.

## 3차: 태블릿 두 칸 (REQ-19117)
- 폰 · 태블릿이 같은 session · PhoneMemo를 쓴다. MemoList만 모양을 고른다: `useSplit(held)` = 창 너비 768 이상이고 화면 짧은 변 600 이상. 자판이 올라와 창 높이가 줄어도 바뀌지 않게 창 높이 대신 화면 크기를 본다. 고치는 중 · 확인 창(held)에는 모양을 바꾸지 않아 쓰던 글이 남는다.
- 고친 글 셈은 ④-2와 한 벌이다: `useDraft(item)`(PhoneRows)를 PhoneEdit와 PhoneDetail이 함께 쓴다. PhoneDetail은 목록 번호 · 사람으로 key를 달아 새 목록이 오면 받은 글로 새로 그린다.
- 새 글자는 시안에 없던 것 하나: "고친 글은 그 PC에 저장돼요. 저장하거나 되돌리면 다른 분을 볼 수 있어요."
- 날짜 고르기 · 넣는 중 · 결과는 폰과 같은 한 줄 모양이다(시안에 없음).
- 두 칸 높이는 위에 붙는 묶음(117) 아래를 꽉 채우고, 목록이 오면 두 칸이 그 자리에 오게 한 번 민다(위 "메모 설정 파일" 줄 · 청구 안 메뉴는 위로 밀면 나온다). 아래 줄은 화면 바닥에 붙는다.
- session.hold(on, draft): 확인 창은 자동 부르기만 막고, 고치는 중(draft)은 ⑧로 넘어가는 것도 막는다(AC-19117.6).

## 4차: 폰 · 태블릿 함께 잇기 (REQ-19118)
- 웹만 고친다. 서버는 이미 한 병원에 on 짝 5개까지(`phone_link_on`), 도우미는 짝 20개까지 둔다. 한 병원에 여섯째를 이으면 가장 오래 전에 이은 것이 끊긴다(지금과 같음).
- 열쇠 상자(`lib/phoneLink/keys.ts`)는 IndexedDB 판을 올리지 않는다(앞 판으로 되돌려도 열리게): 첫 PC 짝은 지금처럼 `pc` 줄, 그 줄이 차 있으면 `pc:<짝 id>` 줄이다. PC 쪽 읽기 · 지우기는 짝 id로 부르고(`load('pc', link)`), 모두 읽기는 `pcs()`다.
- 이어 주기(`usePhoneRelay`): 기기마다 `{record, seen, poller, autoDay}`. 글 처리 줄(queue)과 보내기 줄(outbox)은 하나다. 카드 상태 `on`은 `devices` · `adding`(더 잇기를 기다리는 중) · `run` · `code`. 짝짓기 세대(attempt)와 화면 세대(life)를 나눠, 기기 하나가 끊겨도 기다리던 짝짓기가 끊기지 않는다.
- 도우미는 명령을 하나씩 차례로 한다: 다른 기기가 넣는 동안 상태를 물으면 묶음이 끝날 때까지 줄이 막혀 넣는 기기의 [멈추기]도 늦는다. 그래서 도우미를 부르기 전에 E-PHONE-BUSY로 답한다. 넣기를 시킨 그 기기가 다시 열려 묻는 상태는 지금처럼 답한다(진행 화면으로 이어짐). 거절 글은 보내기 줄에만 세우고 처리 줄은 기다리지 않는다(다시 보내는 동안 다른 기기의 [멈추기]가 밀리지 않게). 상태를 거절받은 기기는 ③에서 30초마다 다시 묻는다(AC-19118.8, 물음과 답을 합쳐 1시간 240글로 서버 한도 300글 안).
- 여는 때 서버에서 짝 줄을 읽지 못한 기기도 도우미에 있으면 이어진 것으로 두고 묻기를 계속한다(E-PHONE-LINK 카드, 한 번 이어지면 거둔다). 기기 하나가 잠깐 안 읽혔다고 카드에서 사라지지 않게.
- PC Worker: 마지막 목록(`phoneIds`)과 승인(`phoneApproval`)을 짝마다 둔다. `buildInputBatch.phone`은 `true` 대신 넣기를 시킨 짝 id다. 폰 [멈추기]는 그 짝의 넣기만, `phoneStop`(PC 카드)은 모두 멈춘다. 고치기는 그날이 불러온 기간(visible) 밖이면 저장하지 않고 E-PHONE-GONE으로 거절한다: 비트 자료는 규칙 확인용으로 더 넓게 읽어 두어, 저장부터 하면 새 목록을 못 보내 "못 했다"고 답하게 된다. 이어 주기가 그날을 다시 읽고 같은 글을 한 번 더 연다. 저장 답을 기다리는 사이 새로 불러오면 E-STORE-FAILED로 답한다(PC가 고친 글을 들고 있어, 아무것도 저장하지 않은 E-PHONE-BUSY와 가른다).
- 넣는 중에 새 기기가 열쇠를 넣으면 드러내기(`phone_link_reveal`)는 바로, 도우미 창(`phone.pair`)은 넣기가 끝난 뒤 시계에 한다. 폰은 드러내기를 60초, 숫자가 나온 뒤에는 5분 기다린다.
- 카드는 승인된 시안 PC ③의 줄을 기기마다 되풀이하고 단추 하나를 더한 것이라 새 시안 없이 만든다(사용자가 바로 시킨 일, docs/mockups/phone-memo/notes.md '4차').

## 5차: 기다림 줄이기 (REQ-19119)
- 웹만 고친다. 누를 때마다 기다리는 시간은 PC 묻기(4초) + 폰 묻기(2초) 사이였다: 평균 3초 · 길면 6초. 둘 다 1초로 하면 평균 1초 · 길면 2초다. 비트에서 자료를 읽는 시간과 한 명씩 넣는 시간(도우미)은 그대로다.
- 늘 1초로 묻지 않는다: 폰을 쓰지 않는 동안 PC마다 하루 종일 서버를 부르게 된다. 폰은 화면이 열려 있으면 5초마다 묻어 서버의 `phone_seen`이 바뀌므로, PC는 그것이 바뀌는 동안만 1초다(`NEAR_MS` 15초).
- 글 수 한도(1시간 300글)는 묻기와 관계없다. 진행 글 사이(2초)와 다시 묻기(30초)는 그대로다.

## 6차: 날짜별 · 처방코드별 (REQ-19120 · REQ-19121, 시안 pick.html)
- 웹만 고친다. 도우미 `RemoteApprovals`는 날을 보지 않고 서명 · 때 · 목록만 본다. SQL · 도우미 새 판 없음.
- 글 모양(messages.ts): `PhoneAsk` list · edit · input과 `PcSay` list에 선택 칸 `to`를 더한다(없으면 하루, 하루일 때는 싣지 않는다). 글은 모르는 칸이 있으면 버리므로 옛 폰 화면은 처방코드가 실린 새 PC 목록을 읽지 못하고(E-PHONE-BAD), 옛 PC 화면은 새 폰의 기간 글에 답하지 못한다(2분 뒤 ⑧): 배포 뒤 PC 청구 탭과 폰 · 태블릿 화면을 한 번씩 새로 연다. `PhoneCmd` · `PhoneSealWhat` list · edit · input도 같다. 기간 검사는 `isListSpan(day, to)` 하나다: 날짜 둘 · 시작 < 끝 · `MAX_LIST_DAYS`(35, 시험이 명령 표 claim.month maxDays와 견준다). `PhoneRx`에 선택 칸 `code` · `proc`(시술). 저절로 부르는 글(`auto`)에는 `to`가 없다.
- 고르기: `daySelection(day)`에 `to`를 받아 하루면 `kind:'day'`, 기간이면 `kind:'range'`(rangeFrom · rangeTo). `inputTargets`는 이미 기간을 안다. `phoneBatch` · `phoneList` · 승인 기록 · `PhoneRun`은 기간(`day` · `to`)을 들고, 안에 드는지는 한 함수로 본다.
- 이어 주기(usePhoneRelay): `has` · `load`가 (day, to)를 받는다. 저절로 부른 날(autoDay)은 하루뿐이다.
- 화면: 거르기(칩 · 글)는 MemoList 안 상태다. 셈은 `lib/phoneMemo/codes.ts`(순수 함수: 코드 모으기 · 사람 거르기)에 두고 폰 · 태블릿이 함께 쓴다. 코드 칸 모양은 `rows/PhoneCodes.tsx` 하나다. 거르는 동안 `session.filter(true)`로 자동을 멈춘다.
- session: `requestedDay`는 기간을 함께 견준다. `autoSend`는 기간 고르기에서 부른 목록(`byRange`, 시작 = 끝인 하루도)이면 아무것도 하지 않는다. `autoCheck`의 '오늘 목록'도 `byRange`가 아닐 때만이다.

## 7 · 8차: 키보드 · 컴퓨터 같은 태블릿 (REQ-19122 · REQ-19123, 시안 tablet-pc.html)
- 웹만 고친다. 글 모양 · 서버 · 도우미는 그대로다.
- 모양은 셋이다: `phone`(한 줄) · `split`(768~1179 두 칸) · `desk`(1180부터). 창 너비로만 가른다: 원장 태블릿은 가로 약 1720 · 세로 약 1074라 세로는 split에 남는다. 방향(orientation)은 자판이 올라오면 바뀌는 기기가 있어 보지 않는다. 고치는 중 · 확인 창에는 바꾸지 않는다(지금의 held 그대로).
- 고치기 셈(useDraft · useTellDraft) · session · 거르기 · 확인 창은 한 벌을 그대로 쓰고, desk는 그리는 부품만 다르다: `rows/PhoneDesk.tsx`(DeskRow · DeskDetail). 증상 · 상병 표는 컴퓨터의 것(`rows/MemoDetail.tsx`가 내보냄)을 같이 쓴다. 처방 표는 폰이 받는 칸(코드 · 이름 · 총투여량 · 급여)만이라 따로 그린다.
- 청구 안 메뉴는 desk가 첫 줄에 스스로 그리고, 틀(ClaimEntry)의 메뉴와 "메모 설정 파일" 줄은 `data-desk`가 있는 동안 CSS로 숨긴다.
- 날짜 고르기는 ③의 고르기(`DayPick`)를 떼어 ③과 날짜 단추가 같이 쓴다. ④에서 `list`를 보내는 길은 자동 부르기가 이미 쓰던 길이다.
