# 설계: 의사랑 병원도 도우미 현황 칸에

## 1. DB (`supabase/migrations/20261225110000_uis_helper_seen.sql`)
- 표 `uis_helper_seen`: `helper_seen`과 같은 세 칸 · 같은 판 모양. RLS 켬, 정책 없음, 권한 모두 회수 = 함수로만.
- 표를 따로 두는 까닭: `helper_seen`에 종류 칸을 더하면 병원마다 한 줄인 열쇠와 `admin_helper_seen_list`의 답 모양을 바꿔야 하고, SQL을 넣고 사이트를 올리기 전까지 옛 화면이 멈춘다. 비트에서 의사랑으로 바꾼 병원의 옛 비트 판이 의사랑 판으로 보이는 일도 없다.
- 함수 둘(모두 정의자, `search_path = ''`)

| 함수 | 누가 | 병원 | 돌려주는 것 |
|---|---|---|---|
| `note_uis_helper_seen(p_version text)` | authenticated | `my_hospital_id()`이면서 `uis_clinic`. 보는 중 · 숨긴 병원은 거절 | 없음(void) |
| `admin_uis_helper_seen_list()` | authenticated(관리자 확인) | 승인된 모든 병원 | 병원 번호 · 판 · 때 |

- `note_helper_seen`은 관리자 계정을 거절하지만 여기서는 관리자를 겸한 원장도 적는다. 병원은 `my_hospital_id()`로만 정해져 남의 병원에 적힐 길이 없고, 이 PC가 그 병원 것인지는 도우미의 짝(`uis.pair`)이 이미 본 뒤에만 부른다(`phone_host_mine`과 같은 규칙).
- 데스크는 의사랑 도우미에 붙지 않으므로(uis-helper AC-18107.5) 부를 일이 없다.

## 2. 적기 (웹)
- `lib/storage/helperSeen.ts`: `keepUisNoted(version): () => void`. 바로 한 번, 그 뒤 한 시간마다 `note_uis_helper_seen`을 부른다. 던지지 않는다(있는 `quietly`). 돌려준 함수로 멈춘다.
- `components/uispull/useUisDoor.ts`: `ready`인 동안 켠다(앱 틀 한 곳만 쓰는 갈고리).
- `components/erp/uis/phone/UisPhoneHost.tsx`: 병원 확인(`pair`)이 된 연결 동안 켠다. 끊기면 멈추고 다시 확인하면 다시 켠다.

## 3. 읽기와 글
- `lib/auth/adminSync.ts`: `listHelperSeen()`의 줄 검사를 그대로 쓰는 `listUisHelperSeen()`.
- `lib/autoUpload/helperSeen.ts`: `helperStatus(seen, today, emr)` · `helperCounts(의원들, 목록, emr)`. `emr`은 `'bit' | 'uisarang'`.
- 의사랑에는 `손으로 설치`가 없다: 1.1.0보다 옛 판은 창구가 없어 적힐 수 없고, 1.1.0부터는 저절로 바뀐다.

## 4. 화면
- `components/admin/HelperCells.tsx`: `HelperState` · `HelperNote`가 두 목록 `{ bit, uisarang }`을 받는다(목록마다 null = 못 읽음).
- `components/admin/AdminApplications.tsx`: 읽기 묶음에 `listUisHelperSeen().catch(() => null)`을 더한다. 칸 폭 · 표 폭은 그대로다.

## 5. 올리는 차례
- SQL 먼저, 그다음 사이트. SQL만 들어간 동안 옛 사이트는 그대로 돈다(아무도 새 함수를 부르지 않음).
- 올린 직후 의사랑 의원은 모두 `기록 없음`이다. 그 PC에서 웹앱을 새로 열거나 늘 연결이 다시 열리면 채워진다.
- 결정 기록: ADR-101에 줄을 더한다.
