# 설계: quiet-upload

## 1. 길을 고른 까닭 (2026-12-22 이 PC에서 켜 봄, 크롬 · 엣지 159, 지어낸 로컬 쪽)
| 여는 방식 | 결과 |
|---|---|
| 평소처럼 떠 있는 크롬에 `--app` + 화면 밖 자리 | 자리 인자가 무시되고 화면에 보이며 초점을 빼앗음 → 못 씀 |
| 크롬이 안 떠 있을 때 최소화로 켬 | 창은 화면 밖이지만 초점을 빼앗음 → 못 씀 |
| **전용 프로필 + `--headless=new`** (크롬 · 엣지) | 창 없음, 초점 그대로, 시계 안 늦춰짐, `window.close()` 뒤 스스로 끝남 → 이 길 |
- 전용 프로필은 처음이라 크롬 '로컬 네트워크 접근' 허용이 없다. 묻는 창을 볼 사람이 없으므로 우리가 켠 이 브라우저에만 `--disable-features=LocalNetworkAccessChecks`를 준다(재 봄: 없으면 도우미에 못 붙고, 있으면 붙음). 이 브라우저는 우리 고정 주소 하나만 열고, 창구의 Origin · 같은 사용자 검사는 그대로다. 사용자의 평소 브라우저 설정은 건드리지 않는다.
- 전용 프로필에는 로그인이 없다 → 늘 열쇠 길 하나다(로그인이 살아 있을 때의 길을 따로 두지 않는다. 관리자 계정이 로그인돼 있어도 섞이지 않는다).

## 2. SQL `supabase/migrations/20261222130000_quiet_upload.sql`
- 표 `upload_keys(id, hospital_id → hospitals on delete cascade, kind, key_hash unique, created_by, created_at, last_used_at, revoked_at, cut_by_hand)`. RLS 켬, 정책 없음, 권한 모두 거둠.
- 열쇠 = 브라우저가 만든 무작위 32바이트의 16진수 64자. 서버는 발급 때도 SHA-256만 받는다(원문은 올릴 때 인자로만 오고 저장하지 않는다).
| 함수 | 부르는 이 | 일 |
|---|---|---|
| `upload_key_hospital(p_key, p_kind) → uuid` | 아무도(다른 정의자 함수 안에서만) | 열쇠 → 병원. **의사랑도 이것을 쓴다** |
| `issue_upload_key(p_kind, p_key_hash, p_bit_mark) → boolean` | authenticated | 발급(원장 · 데스크, 한도 20). `uis`면 `p_bit_mark`는 null |
| `upload_key_alive(p_kind, p_key_hash) → boolean` | authenticated | 내 병원의 살아 있는 열쇠인가 |
| `revoke_upload_keys(p_kind) → integer` | authenticated | 내 병원 그 종류 열쇠 모두 끊기(화면 없음). `cut_by_hand`를 켠다: 그 병원은 그 뒤 `claim_upload_key`로 받지 못한다 |
| `key_*` 열일곱 | anon · authenticated | `desk_*` 열여섯과 `save_dash_days`의 본문을 그대로 옮기고 병원만 `upload_key_hospital(p_key, 'bit')`로. `key_claim_upload`가 `last_used_at`을 적는다 |
| `key_upload_settings(p_key) → jsonb` | anon · authenticated | 설정 묶음(AC-18202.5) |
- 의사랑이 쓸 때: `issue_upload_key('uis', 해시, null)` → 제 저장 함수 첫 줄에서 `upload_key_hospital(p_key, 'uis')`가 null이면 42501.

### 로그인 없이 첫 열쇠(REQ-18207)
- `claim_upload_key(p_bit_mark, p_key_hash, p_days) → boolean`(anon · authenticated). 병원을 받는 인자가 없다. `p_days` = `[{day, visits, new_patients, total}]` 1~31줄.
- 증명: 요양기관번호는 심평원이 공개하는 번호라 비밀이 아니다. 그 비트 안에만 있는 지난 날 숫자(하루에 내원 수와 매출 합계)가 저장된 `sales_days`와 8일 이상 · 70% 이상 맞을 때만 준다. 맞음의 기준에 신환 수도 두는 것은 뒤늦은 수납 · 셈 고침으로 매출 합계가 조금 바뀐 날이 있어서다. 열쇠로 할 수 있는 일은 올리기뿐이고 읽을 수 있는 숫자가 없으므로, 뚫렸을 때의 손해는 그 병원 숫자를 망치는 것까지다.
- 하루 20번: 표 `upload_key_claims(bit_mark 기본 키, day, tries)`(정책 · 권한 없음). 표시마다 한 줄이고 날이 바뀌면 1부터 다시 센다(지울 줄이 없다). 거짓도 센 것이 남도록 던지지 않고 거짓을 준다.
- 발급과 같은 한도(20개)와 줄 세우기를 쓴다. `created_by`는 비운다.

## 3. 명령 표
`bit.check`에 선택 칸 `uploadKey`(글자, `^(state|read|done|[0-9a-f]{64})$`), 답에 선택 칸 `uploadKey`(빈 글자 또는 64자). 새 명령 이름을 만들면 옛 확장이 거절하므로 있는 명령에 칸을 더한다(카톡 `ask` 전례). 웹은 도우미 0.29.0(`QUIET_HELPER`)부터만 보낸다.
도우미: Core `Quiet/UploadKeyStore.cs`(저장 파일 `data\upload-key.dat`, DPAPI, 따로 둔 구분자) · 문 `QuietGate`(창구 모드의 조용한 올리기가 켜고 끈다. 열쇠를 읽어 갔나 · 끝까지 했나도 여기 적힌다).
- 열쇠는 맡길 때의 등록 번호(ProfileId)와 함께 저장한다. 지금 등록과 다르면 없는 열쇠다(AC-18203.6).
- `read` · `done`은 문이 열려 있고 **조용한 연결**(`HostSignal.QuietStop`이 있는 연결 — 창구가 '내가 켠 브라우저'로 가렸을 때만 붙인다)일 때만 듣는다.

## 4. 웹
- `lib/storage/keyClient.ts`: `keyClient(열쇠, 바탕 클라이언트)` — `rpc('desk_x')` → `key_x` + `p_key`, `save_dash_days` → `key_save_dash_days`, 설정 표 다섯과 `auto_upload_inj_group`은 `key_upload_settings` 답에서, 그 밖은 모두 거절. 그래서 지금 데스크 저장 · 검사 코드를 그대로 쓴다. 바탕 클라이언트는 세션을 읽지도 저장하지도 않는다.
- `lib/storage/uploadKey.ts`: 열쇠 만들기 · 해시 · 발급 · 살아 있나.
- `components/autoUpload/keyIssue.ts`: 저절로 올리기 뒤 한 번(REQ-18204). `AutoUpload.tsx`가 부른다.
- 예약 탭을 쓰는 병원은 그 탭 때문에 로그인한 채 웹앱을 늘 여는 병원이다. 그래서 통째 저장(기간 단추 저장본)은 지금처럼 로그인한 PC가 하고, 조용한 쪽은 매출 · 통계 날 줄 · 주사 현황 · 오늘 줄만 올린다(AC-18205.6).
- `components/quiet/{keyAccess,quietRun,QuietUpload}.ts(x)` + `app/(quiet)/quiet/page.tsx`: 조용한 쪽. `runUpload`에는 늘 보이는 `page`, 늘 참인 `again`, 끊김 `signal`을 넘긴다.
- 끊김은 통로 상태 알림(`openHelper`의 `onState`)으로 안다: 내가 닫은 것이 아닌데 끊김 · 바쁨 · 도우미 없음이 되면 그 자리에서 `signal`을 세운다. 도우미에 묻는 중이 아니어도(계산 · 저장) 바로 멈추고, 그 뒤로는 새로 열지 않는다. 조용한 연결은 모두 `retryBusy: false`다.
- 끝 판정(AC-18205.8): `runUpload`는 실패도 `ended`로 돌려주므로 저장소 부르기를 감싸 실패 · 잡기 답 · 마지막 보고의 번호를 적어 두고 본다. 다 됐으면 새 연결로 `bit.check { uploadKey: 'done' }`.
- `readBitDays`에 여는 함수(`open`)를 선택 인자로 더하고(주면 허용을 묻지 않고 그것으로만 연다), `saveBitDays`는 저장소를 바꿔 끼울 수 있고 다 됐나를 돌려준다.
- 로그인한 PC(AC-18204.4 · .5): `AutoUpload`는 그 탭이 그날 끝까지 돌기 전이면 늘 `again: true`다(탭 저장소 `ssk-upload-heavy-day`에 끝까지 돈 날). `runUpload`의 판 모르는 초안은 저장 표시에 새 도우미 서명이 있으면 그 서명으로 센다 — 이미 새것이면 도우미에 붙지 않는다.
- `lib/auth/gate.ts` 공개 경로에 `/quiet` 하나.

- 오늘만 올리기(REQ-18208): `runQuiet({ onlyToday })`. `readBitDays`에 `onlyToday`를 더해 오늘 하루만 읽는다 — 오늘 줄의 신환 · 재진은 비트 줄마다의 표시로 정해져 지난 날이 없어도 같다(재방문 묶음은 오늘 줄에서 늘 비어 있다). 이때 `stats.rows`에 선택 칸 `report: false`를 보내 보고 네 벌을 빼고 읽는다(답의 `report`는 빈 목록 둘, 물은 쪽만 빈 목록을 받아들임). 2026-12-22 의원 비트에서 하루 읽기 17~19초 가운데 보고가 13~15초였다. 이 쪽은 0.30.0 이상의 도우미만 열므로 판을 묻지 않는다.
- 보는 중 대시보드 다시 읽기(AC-18208.5): 5분 시계로 [저장된 숫자 새로고침]과 같은 읽기를 부른다.

## 5. 도우미
- Core `Quiet/QuietPlan.cs`: 때 셈(순수). `Quiet/QuietState.cs`: `data\quiet-upload.dat`(늦춤 분 · 마지막 때 · 센 수 · 끝남 · 마지막으로 열거나 못 끝내고 멈춘 때만. 다른 저장 파일과 같은 틀).
- Windows `Quiet/QuietAgent.cs`: 1분 시계 → 조건 → 열기 → 지켜보기(사람 옴 · 2분 · 25분 · 끝 알림) → 끝 적기. 부품은 모두 넣어 받는다(시험, 의사랑 도우미도 같은 것을 쓴다 — 비트에만 있는 조건은 부품으로만 넣는다). `Quiet/QuietBrowser.cs`: 인자 만들기 · 켜기 · 딸린 것까지 끄기(윈도 Job, 도우미가 죽으면 함께 끝남).
- `DirectServer`: 붙은 것이 조용한 브라우저인지(`QuietPeer`, TCP 표의 프로그램 번호가 우리 Job 안인지) 가려, 아니면 알림(`VisitorCame`)을 준다. 끊기(`DropQuiet`)는 조용한 쪽의 연결만 끊고 그 연결의 멈춤 신호(`HostSignal.QuietStop`)를 세우며, 새 브라우저를 알릴 때까지 조용한 쪽의 새 연결을 거절한다. 조용한 쪽이 앞 연결을 닫자마자 다시 붙으면 바쁨을 주지 않고 5초까지 앞 연결이 풀리기를 기다렸다 자리를 준다(웹의 다시 붙기를 껐으므로).
- 비트 읽기 멈춤(AC-18206.8): 조용한 연결의 비트 부품만 Core `Bit/StoppableConnector.cs`로 감싼다 — 멈춤 신호 뒤에는 문장을 시작하지 않고, 도는 문장은 `SqlBitDb.CancelQuery`(`SqlCommand.Cancel`)로 끊는다. 사람 연결은 감싸지 않는다.
- `Helper/Serve/QuietLoop.cs`가 진짜 부품을 잇고, 새 판 바꾸기의 '웹 연결 있음' 조건에 조용한 올리기(읽기 문이 열려 있음)를 더한다.

- 오늘만 올리기(REQ-18208): `QuietPlan.IsTodayDue`(순수)와 `QuietAgent`의 메모리(마지막으로 끝난 때 · 잇달아 못 끝낸 수)로 정한다. 파일에는 적지 않는다 — 도우미가 다시 켜지면 어차피 10분을 기다린다. 네 때가 늘 먼저다.
- 열쇠 없는 도우미(AC-18207.7): 네 때는 등록만 있으면 열고, 오늘만 올리기는 열쇠가 있을 때만 연다.

## 6. 보안
- 열쇠가 새면: 그 병원의 집계 숫자를 틀리게 적을 수 있다(읽기는 설정뿐). 비트 표시 · 날짜 · 크기 검사는 데스크와 같고, 다시 올리면 바로잡힌다. 끊기 함수로 막는다.
- 열쇠를 아는 것은 그 PC의 그 윈도 사용자뿐이다(DPAPI). 웹 쪽에는 조용한 올리기가 도는 동안만, 우리 사이트에서 온 연결에만 준다.
