# 설계: 의사랑 병원도 도우미 현황 칸에

## 1. DB (`supabase/migrations/20261225110000_uis_helper_seen.sql`)
- 표 `uis_helper_seen`: `helper_seen`과 같은 세 칸 · 같은 판 모양. RLS 켬, 정책 없음, 권한 모두 회수 = 함수로만.
- 표를 따로 두는 까닭: `helper_seen`에 종류 칸을 더하면 병원마다 한 줄인 열쇠와 `admin_helper_seen_list`의 답 모양을 바꿔야 하고, SQL을 넣고 사이트를 올리기 전까지 옛 화면이 멈춘다. 비트에서 의사랑으로 바꾼 병원의 옛 비트 판이 의사랑 판으로 보이는 일도 없다.
- 함수 둘(모두 정의자, `search_path = ''`)

| 함수 | 누가 | 병원 | 돌려주는 것 |
|---|---|---|---|
| `note_uis_helper_seen(p_version text, p_hospital_id uuid)` | authenticated | `my_hospital_id()`이면서 `uis_clinic`이고 준 병원과 같을 때. 보는 중 · 숨긴 병원은 거절 | 없음(void) |
| `admin_clinic_helpers()` | authenticated(관리자 확인) | 승인된 모든 병원 | 병원 번호 · 지금 쓰는 프로그램 · 의사랑 도우미 판 · 때(없으면 null) |

- `p_hospital_id`는 병원을 고르는 값이 아니라 견주는 값이다: 같은 브라우저의 다른 탭에서 다른 의원으로 로그인하면 이 탭의 로그인도 바뀌므로, 이 통로가 짝지은 병원과 지금 로그인한 병원이 다르면 거절한다(불러온 합계를 올릴 때의 `asClinic`과 같은 까닭).
- 관리자 함수가 지금 쓰는 프로그램도 주는 까닭: 가입 신청 목록의 `hospitals.emr`은 가입 때 고른 값이라 바뀌지 않는다. 그것만 보면 병원 정보에서 의사랑으로 바꾼 병원이 비트로 보인다.
- 덮기는 `seen_at`이 뒤로 가지 않을 때만 한다: 늦게 처리된 옛 부름이 새 판을 되돌리지 않게.

- `note_helper_seen`은 관리자 계정을 거절하지만 여기서는 관리자를 겸한 원장도 적는다. 병원은 `my_hospital_id()`로만 정해지고, 이 PC가 그 병원 것인지는 도우미의 짝(`uis.pair`)이 이미 본 뒤에만 부른다(`phone_host_mine`과 같은 규칙).
- 데스크는 의사랑 도우미에 붙지 않으므로(uis-helper AC-18107.5) 부를 일이 없다.

## 2. 적기 (웹)
- `lib/storage/helperSeen.ts`: `keepUisNoted(판, 병원 번호, 짝 묻기): () => void`. 바로 한 번, 그 뒤 한 시간마다 '짝 묻기'가 되면 `note_uis_helper_seen`을 부른다. 안 되면 1분 뒤 다시 묻는다. 던지지 않는다(있는 `quietly`). 돌려준 함수로 멈춘다.
- 짝 묻기: 짝이 있어야 답하는 상태 읽기 명령이다. 웹앱은 `uis.state`, 폰을 이어 주는 쪽은 `uis.phone.state`. 둘 다 읽기만 하고 도우미 새 판을 미루지 않는다.
- `components/uispull/useUisDoor.ts`: `ready`인 동안 켠다(앱 틀 한 곳만 쓰는 갈고리).
- `components/erp/uis/phone/UisPhoneHost.tsx`: 병원 확인(`pair`)이 된 연결 동안 켠다. 끊기면 멈추고 다시 확인하면 다시 켠다.

## 3. 읽기와 글
- `lib/auth/adminSync.ts`: `listClinicHelpers()` → `{ emrs, uisarang }`. 판 · 때 검사는 `listHelperSeen()`과 같은 것을 쓴다.
- `lib/autoUpload/helperSeen.ts`: `helperStatus(seen, today, emr)` · `helperCounts(의원들, 목록, emr)`. `emr`은 `'bit' | 'uisarang'`.
- 의사랑에는 `손으로 설치`가 없다: 1.1.0보다 옛 판은 창구가 없어 적힐 수 없고, 1.1.0부터는 저절로 바뀐다.

## 4. 화면
- `components/admin/HelperCells.tsx`: `HelperState` · `HelperNote`가 `{ bit, uisarang, emrs }`를 받는다(null = 못 읽음). 의원의 프로그램은 `emrs`에서 먼저 찾고, 없으면 가입 때 값을 쓴다.
- `components/admin/AdminApplications.tsx`: 읽기 묶음에 `listClinicHelpers().catch(() => null)`을 더한다. 칸 폭 · 표 폭은 그대로다.

## 4-1. 로그인하지 않은 PC (REQ-20504, `supabase/migrations/20261225150000_uis_key_helper_seen.sql`)
- 함수 하나: `uis_key_helper_seen(p_key text, p_version text) returns void`(정의자, `search_path = ''`, 시간 한도 8초). 병원은 있는 안쪽 함수 `uis_key_hospital(열쇠)`로만 정한다: 끊기지 않은 종류 `uis` 열쇠 · 승인됨 · 숨기지 않음 · 지금 의사랑을 씀. `key_helper_seen`(비트)과 같은 모양이다.
- anon에게 여는 함수는 이것 하나이고, 받는 것은 열쇠와 판 번호, 돌려주는 것은 없다. 열쇠가 새면 그 병원 줄의 판 글자와 때를 틀리게 적을 수 있다(다음에 이어질 때 바로잡힌다) — 비트 쪽과 같은 정도다.
- `lib/storage/uisKeyClient.ts`: `rpc('uis_key_helper_seen', { p_version })`만 열쇠를 실어 보낸다. 그 밖의 이름은 지금처럼 거절.
- `lib/storage/helperSeen.ts`: `noteQuietUis(client, 판)`. 던지지 않고 정한 시간까지만 기다린다(있는 `quietly`).
- `components/uispull/quiet/quietPull.ts`: 이어진(짝까지 맞은) 바로 뒤 적기를 시작하고 답은 기다리지 않는다(답이 늦는 동안 통로가 끊겼다 다시 붙으면 옛 열쇠로 올릴 수 있다). 불러오기가 도중에 끊겨도 판은 남고, 창을 닫기 전에만 적기가 끝나기를 정한 시간까지 기다린다. 한 번 도는 쪽이라 한 시간마다 다시 적기는 없다(조용한 불러오기는 점심 한 번 · 저녁 한 번, 못 하면 다시 돈다. `3일째 연결 없음`에는 넉넉하다).
- 의사랑 도우미 새 판은 필요 없다: 판은 인사(`hello`)에 이미 있다.

## 5. 올리는 차례
- SQL 먼저, 그다음 사이트. SQL만 들어간 동안 옛 사이트는 그대로 돈다(아무도 새 함수를 부르지 않음).
- 올린 직후 의사랑 의원은 모두 `기록 없음`이다. 그 PC에서 웹앱을 새로 열거나, 늘 연결이 다시 열리거나, 조용한 불러오기가 한 번 돌면 채워진다.
- 결정 기록: ADR-101에 줄을 더한다.
