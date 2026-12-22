# 설계: 병원별 도우미 현황 칸

## 1. DB (`supabase/migrations/20261222160000_helper_seen.sql`)
- 표 `helper_seen`: `hospital_id uuid primary key references public.hospitals (id) on delete cascade` · `version text not null check (모양)` · `seen_at timestamptz not null default now()`. RLS 켬, 정책 없음, 권한 모두 회수 = 함수로만.
- 판 모양은 웹(`lib/bridge/protocol.ts` VERSION)과 같다: `^\d{1,9}\.\d{1,9}\.\d{1,9}$`.
- 함수 셋(모두 정의자, `search_path = ''`)

| 함수 | 누가 | 병원 | 돌려주는 것 |
|---|---|---|---|
| `note_helper_seen(p_version text, p_bit_mark text)` | authenticated | `upload_key_my_hospital()`(원장 · 데스크, 관리자 · 보는 중 · 숨김은 없음) | 적었으면 참, 비트 표시가 다르면 거짓 |
| `key_helper_seen(p_key text, p_version text)` | anon · authenticated | `upload_key_hospital(p_key, 'bit')` | 없음(void) |
| `admin_helper_seen_list()` | authenticated(관리자 확인) | 승인된 모든 병원 | 병원 번호 · 판 · 때 |

- `key_helper_seen`은 다른 `key_*`처럼 `statement_timeout = '8s'`를 적는다(`quietUpload.rls.test.ts`가 모든 `key_*`에 요구). 그 시험의 함수 목록에 이 함수를 더한다.
- `admin_auto_upload_list`의 답 모양은 바꾸지 않는다. 바꾸면 SQL을 넣고 사이트를 올리기 전까지 옛 사이트의 관리자 표가 멈춘다. 그래서 새 읽기 함수를 따로 둔다.
- 있는 표 · 함수 · 정책은 건드리지 않는다(더하기만). 두 번 돌려도 같다. 앞 파일은 `20261222130000_quiet_upload.sql`.

## 2. 적기 (웹)
- `lib/storage/helperSeen.ts`: `noteHelperSeen(version, bitMark)`(로그인한 브라우저 클라이언트)와 `noteQuietHelper(client, version)`(열쇠 클라이언트). 둘 다 던지지 않는다: 현황 표시 때문에 올리기가 멈추면 안 된다.
- `lib/storage/keyClient.ts`: 이름 바꾸기 표에 `key_helper_seen`을 더한다(그대로 보냄).
- `components/quiet/quietRun.ts`: 첫 인사(`askKey('read')`)에서 판도 받아 둔다. 열쇠가 정해지면 설정 읽기와 나란히 적고, 끝을 알리기 전에 적기가 끝난다(도우미는 끝 알림 뒤 창을 닫는다).
- `components/autoUpload/keyIssue.ts`: `giveUploadKey`가 인사 뒤 판을 본다.
  - `update-helper`: 비트에 묻지 않고 표시 없이 적고 끝
  - `ready`이고 0.30.0보다 옛 판: `bit.check {}`(열쇠 칸 없음) → 등록 · 연결됐으면 표시와 함께 적고 끝
  - `ready`이고 0.30.0 이상: 지금 `bit.check { uploadKey: 'state' }` 답으로 적고, 열쇠 맡기기를 이어 한다
- 로그인한 쪽은 지금처럼 하루 한 번 확인을 마치면 다시 붙지 않는다(0.30.0 이상). 그 PC는 조용한 쪽이 10분쯤마다 적는다. 옛 판은 확인을 마친 날을 적지 않으므로 웹앱을 열 때마다 적힌다.

## 3. 읽기와 글
- `lib/auth/adminSync.ts`: `listHelperSeen(): Promise<Map<string, HelperSeen>>`. 틀린 줄이 있으면 `AdminSyncError`(`listUploadStatus`와 같은 규칙).
- `lib/autoUpload/helperSeen.ts`(순수): `HelperSeen { version, seenAt }`, `helperStatus(seen, today)` → `{ kind: 'new' | 'old' | 'manual', when, stale }`, `helperCounts(의원들, 목록)` → `{ bit, fresh, old, none }`. 판 견줌은 `compareVersions` · `LATEST_HELPER` · `AUTO_HELPER`, 날짜는 `dates.ts`, 시각은 Asia/Seoul.

## 4. 화면
- `components/admin/HelperCells.tsx`: `HelperState`(칸) · `HelperNote`(안내 줄). props만 받는다.
- `components/admin/AdminApplications.tsx`: 읽기 묶음에 `listHelperSeen().catch(() => null)`을 더한다. 칸 폭 `w-42`, 표 최소 폭 `md:min-w-518`(1,904 + 168 = 2,072px). 칸 클래스는 `cell.upload`와 같다(새 폰 모양 없음).

## 5. 보안
- 새로 anon에게 여는 것은 `key_helper_seen` 하나다. 병원을 받는 인자가 없고, 열쇠가 새도 할 수 있는 것은 그 병원 줄의 판 글자와 때를 바꾸는 것뿐이다.
- 환자 자료 · 금액 · 인원 · PC 이름 · 사람은 오가지 않는다.
- 결정 기록: ADR-101(ADR-100을 넓힘).

## 6. 올리는 차례
- SQL 먼저, 그다음 사이트. SQL만 들어간 동안 옛 사이트는 그대로 돈다(아무도 새 함수를 부르지 않음).
- 올린 직후에는 모든 비트 의원이 `기록 없음`이다. 0.30.0 의원은 진료 시간(08~21시)이면 10분쯤 안에, 옛 판 의원은 누가 웹앱을 열면 채워진다.
