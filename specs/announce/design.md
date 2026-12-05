# 설계: 공지사항 탭 (announce)

> requirements.md(REQ-2751~2759)를 어떻게 만드는지. 화면 글자·모양은 승인 시안(`docs/mockups/announce/index.html`)이 이긴다.
> 서버 코드 없음(ADR-004): 브라우저 + Supabase(정의자 함수·Storage 규칙)만. 환자 정보와 상관없다(관리자가 쓴 글·파일) → 환자 자료 구역 밖.
> 본보기: 자료실(`specs/library`, `lib/storage/library.ts`, `components/library/`), 고시·공지 숫자(`NoticeBadge`), 다른 의원 보기(`viewing.tsx`·`viewKey.ts`).

## 1. 흐름
- 목록: `AnnounceScreen` → `listAnnouncements()`(rpc `announce_list`) + 관리자 자기 로그인이면 `readClinics()`(rpc `announce_read_clinics`) → `listOrder`로 그림
- 글 열기: `/announce?id=` → 안 읽음이고 읽기만이 아니면 `markAnnouncementRead`(rpc `announce_mark_read`) → `requestAnnounceCheck()`
- 켜 둔 동안: `AnnounceLive`(앱 틀, 원장·관리자만)가 켤 때·60초마다·다시 보일 때 `unreadAnnouncementIds()`(rpc `announce_unread`) → `announceLive.set(ids)`(탭 숫자·목록이 구독) → 띄울 글은 `listAnnouncements(ids)`로 가져와 창
- 쓰기(관리자): 새 파일 서명 올리기(바구니 `announce`) → rpc `announce_save`(글·파일 줄 한 번에) → 뺀 파일 바구니에서 지움
- 지우기(관리자): 바구니 파일 지움 → rpc `announce_delete`(파일·읽음 줄은 cascade)
- 받기: 자료실과 같은 60초 서명 주소 + `download=파일 이름` 숨은 링크
- 보는 중(admin-view): `readOnlyFetch`가 `announce_list`·`announce_unread`·받기 서명만 보내고 쓰기는 막는다. 함수 셋(mark_read·save·delete)도 `admin_view_hospital_id()`가 있으면 42501. 화면은 쓰기 단추·읽은 의원을 그리지 않고 창을 띄우지 않는다. 숫자는 관리자 자기 것
- CSP 그대로(Supabase origin만, Realtime 없음)

## 2. SQL (`supabase/migrations/20261205100000_announce.sql`, 사용자가 SQL Editor에 붙여 넣음)
머리 주석: 무엇·왜(spec announce REQ-2751, ADR-065·066) · 실행(운영자가 SQL Editor에 전체를 붙여 한 번) · 먼저 지금 모든 migration(특히 auth·precheck_settings `my_hospital_id()`·admin_view `admin_view_hospital_id()`·clinic_profile `display_name`) · 두 번 붙여도 그대로 · 관문(이 파일 먼저, 그다음 사이트 — 없으면 공지사항은 읽기 실패 카드, 숫자·창은 조용히 없음) · 옛 사이트는 새 표를 안 읽어 그대로 · 환자 자료 없음 · 기존 함수·표·정책은 만들거나 고치지 않는다. 줄 끝 LF. SQL은 Write 도구로 쓴다.

### 표 셋 (`create table if not exists`, `hospital_id` 칸 없음 — 모든 의원이 같은 한 벌)
| 표 | 칸 |
|---|---|
| `announcements` | `id` uuid pk default gen_random_uuid() · `title` text not null check (char_length 1~80 and `title = btrim(title)`) · `body` text not null check (char_length 1~5000 and `body ~ '[^[:space:]]'`) · `pinned` boolean not null default false · `author_id` uuid references auth.users on delete set null · `created_at` timestamptz not null default now() · `edited_at` timestamptz |
| `announcement_files` | `id` uuid pk default gen_random_uuid() · `announcement_id` uuid not null references announcements on delete cascade · `name` text not null check (char_length 1~255) · `path` text not null unique check (uuid 모양 `^[0-9a-f]{8}-…-[0-9a-f]{12}$`) · `size` bigint not null check (0~52428800) · `created_at` timestamptz not null default now() · 색인 (announcement_id) |
| `announcement_reads` | `announcement_id` uuid not null references announcements on delete cascade · `user_id` uuid not null references auth.users on delete cascade · `read_at` timestamptz not null default now() · pk (announcement_id, user_id) |

- 셋 모두 `enable row level security` → `revoke all … from public, anon, authenticated`, 정책·표 권한 없음(**정의자 함수로만** — `hospital_members`·`admin_views`와 같은 모양)

### 함수 여섯 (`create or replace`, `security definer set search_path = ''`, `revoke all … from public, anon, authenticated` → `grant execute … to authenticated`)
공통: 나 = `auth.uid()`. 승인 원장 = `public.my_hospital_id() is not null`. 관리자 = `exists (select 1 from public.admins where user_id = auth.uid())`. 가입 때 = 내 승인 병원 줄의 `coalesce(reviewed_at, created_at)`. 보는 중 = `public.admin_view_hospital_id() is not null`.
| 함수 | 하는 일 |
|---|---|
| `announce_list(p_ids uuid[] default null)` returns table (id, title, body, pinned, created_at, edited_at, files jsonb, unread boolean) · stable | 승인 원장·관리자가 아니면 빈 답. `p_ids` null이면 모든 글(고정 내림·created_at 내림·id) 500개까지, 아니면 그 id만. `files` = `[{id, name, path, size}]`(created_at·name 차례, 없으면 `[]`). `unread` = 승인 원장 and created_at ≥ 가입 때 and author_id is distinct from 나 and 내 읽음 줄 없음 |
| `announce_unread()` returns uuid[] · stable | 위 `unread`가 참인 글 id(없으면 빈 배열). 승인 원장이 아니면 빈 배열. 60초마다 불리니 글 내용은 주지 않는다 |
| `announce_mark_read(p_id uuid)` returns void | 승인 원장이 아니거나 보는 중이면 42501. 글이 있으면 (p_id, 나, now()) 넣기 `on conflict do nothing`(처음 읽은 때 그대로) |
| `announce_save(p_id uuid, p_title text, p_body text, p_pinned boolean, p_add jsonb, p_drop uuid[])` returns uuid | 관리자 아니거나 보는 중이면 42501. p_id null = 새 글(author_id = 나), 아니면 제목·내용·고정·`edited_at = now()` 고침(없는 글 22023, created_at·author_id·읽음 줄 그대로). `p_drop`(그 글의 파일 id)을 지우고 `p_add`(`[{path, name, size}]`)를 넣은 뒤 그 글 파일이 5개를 넘으면 `raise … using errcode = '23514'`(한 문장 안이라 모두 되돌려짐). 표 제약 위반도 그대로 거절. 글 id를 돌려준다 |
| `announce_delete(p_id uuid)` returns void | 관리자 아니거나 보는 중이면 42501. 그 글을 지운다(파일·읽음 줄 cascade, 없는 글은 아무 일 없음) |
| `announce_read_clinics()` returns table (announcement_id uuid, total integer, clinics jsonb) · stable | 관리자가 아니면 42501. `announce_list`와 같은 500개 글마다: 의원 = `hospitals` status approved and coalesce(reviewed_at, created_at) ≤ 글 created_at. `clinics` = `[{hospitalId, name, readAt, author}]` — name = `coalesce(nullif(btrim(clinic_profiles.display_name), ''), hospitals.name)`, author = owner_id = 글 author_id, readAt = author면 글 created_at, 아니면 그 의원 owner_id의 읽음 줄 min(read_at)(없으면 null). total = 의원 수 |

### 바구니 `announce`
- `insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('announce', 'announce', false, 52428800, null) on conflict (id) do update set public = false, file_size_limit = 52428800, allowed_mime_types = null`
- `storage.objects` 정책(drop if exists → create, to authenticated): 읽기 `bucket_id = 'announce' and (승인 원장 or 관리자)` · 넣기 `bucket_id = 'announce' and 관리자 and name ~ uuid 모양(폴더 없음)` · 지우기 `bucket_id = 'announce' and 관리자` · 고치기 없음. 데스크는 승인 원장이 아니어서 못 읽는다
- 보는 중 쓰기는 Storage가 요청 머리를 못 보므로 `readOnlyFetch`(올리기 서명·지우기 막음)와 단추 숨김이 막는다(자료실과 같음)

### 시험 (`supabase/announce.rls.test.ts`)
- `sunapShare.rls.test.ts`처럼 PGlite + Supabase 흉내(역할·auth·storage) → 이 파일보다 앞 모든 migration(이름 차례) → 이 파일 두 번. 요청 머리는 `set_config('request.headers', …)`로 흉내
- 사람(모두 지어낸 메일): 관리자 A(승인 원장, 글쓴이) · 관리자 B(다른 승인 원장) · 원장 C(글 전 승인) · 원장 D(글 뒤 승인) · C의 데스크 · 대기 원장 · 거절 원장 · 병원 없는 사용자 · anon
- AC-2751.8은 앞뒤 `pg_policies`·`pg_get_functiondef` 견주기 + 주석 뺀 SQL에 `my_hospital_id()`·`admin_view_hospital_id()`를 만드는 글이 없음

## 3. 순수 함수 (`src/lib/announce/announce.ts` — React·supabase·네트워크·저장소·시계 없음)
```ts
export type AnnounceFile = { id: string; name: string; path: string; size: number }
export type Announcement = { id: string; title: string; body: string; pinned: boolean; createdAt: string; editedAt: string | null; files: AnnounceFile[]; unread: boolean }
export type ReadClinic = { hospitalId: string; name: string; readAt: string | null; author: boolean }
export type ReadInfo = { total: number; read: ReadClinic[]; unread: ReadClinic[] }
export const TITLE_MAX = 80, BODY_MAX = 5000, MAX_FILES = 5, MAX_BYTES = 52_428_800, LIVE_MS = 60_000, WAIT_MS = 2_000
export function listOrder(items: readonly Announcement[]): Announcement[]
export function popupOrder(items: readonly Announcement[]): Announcement[]
export function readInfo(clinics: readonly ReadClinic[]): ReadInfo
export function fullText(iso: string): string // 한국 시각 'M월 D일 (요일) HH:mm'
export function countText(n: number): string // toLocaleString('ko-KR')
export function draftProblems(d: { title: string; body: string }): { title?: string; body?: string } // 빈칸뿐이면 '제목을 적어 주세요.'·'내용을 적어 주세요.'
export function pickProblem(file: { size: number }, count: number): 'E-ANNOUNCE-FILE-SIZE' | 'E-ANNOUNCE-FILE-COUNT' | null
export type PopupState = { queue: Announcement[]; index: number } // index ≥ queue.length = 닫힘
export function syncQueue(state: PopupState, unread: ReadonlySet<string>, added: readonly Announcement[]): PopupState
export function toFetch(unread: readonly string[], later: ReadonlySet<string>, state: PopupState): string[]
```
- `syncQueue`: queue[0..index−1](이미 [확인])은 그대로, index부터는 unread에 남은 것만, 그 뒤에 `popupOrder(added)`. 닫힌 상태에 added가 오면 새 queue(index 0)
- 크기·날짜 글자는 `lib/library/files`의 `sizeText`·`mbText`·`dayText`를 쓴다(같은 규칙)

### `src/lib/announce/live.ts` (앱 전체 상태 — 화면 밖 모듈, `lib/gsheet/status`의 `fillStatus` 모양)
```ts
export const announceLive: { get(): readonly string[] | null; set(ids: readonly string[] | null): void; subscribe(fn: () => void): () => void } // null = 모름·실패
export const ANNOUNCE_CHECK = 'announce:check' // window 사건: 지금 다시 확인
export function requestAnnounceCheck(): void
export const LATER_KEY = 'ssk-announce-later'
export function readLater(): Set<string>; export function addLater(ids: readonly string[]): void; export function clearLater(): void // sessionStorage, 막히면 조용히(빈 목록)
```

## 4. 저장 함수 (`src/lib/storage/announce.ts`)
```ts
export type AnnounceErrorCode = Extract<ErrorCode, `E-ANNOUNCE-${string}`>
export class AnnounceError extends Error { readonly code: AnnounceErrorCode; readonly fill?: { file: string; size: string } }
export class AnnounceStopped extends Error {}
export async function listAnnouncements(ids?: readonly string[]): Promise<Announcement[]>
export async function readClinics(): Promise<Map<string, ReadInfo>> // 글 id → readInfo
export async function unreadAnnouncementIds(): Promise<string[] | null>
export async function markAnnouncementRead(id: string): Promise<boolean>
export type AnnounceDraft = { id: string | null; title: string; body: string; pinned: boolean; keep: AnnounceFile[]; drop: AnnounceFile[]; add: File[] }
export async function saveAnnouncement(d: AnnounceDraft, o?: { onProgress?: (sent: number, total: number) => void; signal?: AbortSignal }): Promise<string>
export async function deleteAnnouncement(item: Pick<Announcement, 'id' | 'files'>): Promise<void>
export async function downloadAnnounceFile(file: AnnounceFile): Promise<void>
```
- 저장: 네트워크 전 검사(새 파일마다 `pickProblem`, keep + add ≤ 5) → 새 파일마다 `crypto.randomUUID()` → `storage.from('announce').createSignedUploadUrl(uuid)` → XHR PUT(형식 `file.type || 'application/octet-stream'`, 진행 = 앞 파일 합 + 지금 loaded) → rpc `announce_save`(`p_title` = 제목 trim, `p_body` = 적은 그대로, `p_add` = `[{path, name, size}]`, `p_drop` = drop id) → `remove(drop 경로)`(실패는 삼킴 — 안 보이는 파일만 남음). 실패·멈춤이면 이번에 올린 경로를 지운다(실패는 삼킴). 오류 바꾸기는 AC-2753.4
- 지우기: `remove(모든 파일 경로)` 오류 → DELETE-FAILED(표 그대로) → rpc `announce_delete` 오류 → DELETE-FAILED(다시 누르면 끝까지 지워짐)
- 받기: `lib/storage/library.ts`의 `downloadLibraryFile`과 같은 방법(`createSignedUrl(path, 60)` 옵션 없음 → `URL.searchParams.set('download', name)` → 숨은 `<a>` 한 번 누름)
- `unreadAnnouncementIds`·`markAnnouncementRead`는 `supabaseBrowser()` 만들기까지 try 안에 둔다(앱 틀을 그리는 지금 시험들의 가짜 클라이언트에서 조용히 null·false)
- 머리 주석: ADR-065, `20261205100000_announce.sql`, 데스크는 못 읽음

## 5. 오류 · 공용 조각
- `src/lib/errors.ts`·`src/types/errors.ts`: E-ANNOUNCE- 여섯(requirements '화면 글자'·기본값 9 글자 그대로)
- `src/components/common/ErrorCard.tsx`: `fill?: Readonly<Record<string, string>>` — 무엇이 글의 `{key}`만 바꾼다(글자 노드). 없으면 지금 그대로
- `src/lib/supabase/viewKey.ts`: `VIEW_READ_RPCS`에 `announce_list`·`announce_unread`
- `src/components/announce/parts/`: `links.ts`(`linkParts(text)` — 시안 `/https?:\/\/[^\s<]+/g`로 글자·링크 조각) · `BodyText.tsx`(조각을 글자 노드·`<a target="_blank" rel="noopener noreferrer">`로, `white-space: pre-wrap`, HTML 금지) · `FileList.tsx`(props `{ files, busyId, onDownload, heading: 'h2' | 'h3', compact? }`, 시안 `.files`·`.fl`, 크기 `sizeText`, 받기·파일 그림은 `components/library/icons`) · `icons.tsx`(시안 `pin`·`clip`·`plus`·`back` SVG)

## 6. 화면 (`src/components/announce/`, 시안 그대로 — 앱 토큰·`components/ui/classes.ts`만, 폰 폭 클래스 없음)
- `src/app/(app)/announce/page.tsx`: `dynamic = 'force-dynamic'`, `metadata = { title: '공지사항' }`, `currentMe()`(레이아웃 요청 캐시) → `<AnnounceScreen isAdmin={me.isAdmin && me.hospital?.status === 'approved'} />`
- `AnnounceScreen({ isAdmin })`: `canWrite = isAdmin && !useReadOnly()`(읽은 의원도 이 값). `useSearchParams` id로 목록/글 읽기, `router.push`로 오감. `useAnnounce(canWrite)` = `{loading | ready(items, reads) | failed}` + `reload()`(다시 읽는 동안 표 그대로). `announceLive.subscribe` → 조용히 `reload`. 짧은 알림은 `components/library/ShortNotice`, 창 조각은 `components/library/dialogBits`
- `AnnounceTable` · `Article`(+ `ReadPanel`, 글 폭 800) · `WriteDialog`(폭 640, 숨은 `<input type="file">` accept 없음·하나씩, `AbortController`) · `DeleteDialog`(alertdialog 폭 400)
- 새 줄 표시(`bg-accent-soft`)는 [새 공지]를 다시 누르거나 글을 열면 지운다

### 켜 둔 동안 (`src/components/announce/live/`)
- `AnnounceLive({ viewing })`: 처음 그릴 때 한 번 + `setInterval(LIVE_MS)`(보일 때만) + `visibilitychange` 보임 + `ANNOUNCE_CHECK` 사건에 확인. 늦게 온 앞 답은 버린다(차례 번호)
- 확인 = `unreadAnnouncementIds()` → null이면 아무것도 안 바꿈 → `announceLive.set(ids)` → 보는 중이면 끝 → `syncQueue`로 지금 창 맞춤 → `toFetch`가 있으면 `listAnnouncements(그 id)`(실패면 다음 확인) → `syncQueue(added)`
- 띄우기: 창 상태가 열림이고 `document.querySelector('[aria-modal="true"]:not([data-announce-popup])')`가 없고 인쇄 중(`beforeprint`~`afterprint`)이 아니면 그린다. 막히면 `WAIT_MS`마다 다시 본다
- [확인]: `markAnnouncementRead` → 로컬 숫자에서 빼고 `requestAnnounceCheck()` → index+1, 끝이면 `새 공지를 모두 읽었어요.` · [다음에 보기]·Esc: `addLater(queue[index..] id)` → 닫힘 → `다음에 웹앱을 켜면 다시 떠요.`
- `AnnouncePopup`: 시안 `.dlg.pop`(폭 600, 내용 칸 최대 360 밀림), `role="dialog" aria-modal="true" data-announce-popup`, `print:hidden`, 바깥 누름 무시, Tab은 창 안, 열리면 [확인]에 초점(단 열릴 때 글 칸 — 글을 치는 `input`·`textarea`·`contenteditable` — 에 초점이 있었으면 창 자체 `tabIndex=-1`에 초점: 치던 스페이스·엔터가 [확인]을 누르지 않게, AC-2758.1)
- `AppShell`: 데스크가 아니면 `<AnnounceLive viewing={viewing !== null} />`를 `OpenTabsAnswer` 다음에 그린다
- `SignOutButton`: 로그아웃 전에 `clearLater()`

## 7. 메뉴 · 탭 숫자 (`src/components/shell/`)
- `menu.ts`: `MenuLabel` `'공지사항'`, `MenuPath`·`MenuHref` `'/announce'`, `export const ANNOUNCE_TAB: MenuItem = { label: '공지사항', path: '/announce', href: '/announce', ready: true, primary: false }` — `LIBRARY_TAB`처럼 MENU 밖. `currentMenuLabel`이 보는 탭에 더함. `DESK_TABS`·`isDeskPath`·`TAB_ACCESS_MENU`는 그대로(데스크는 DeskGate가 막힌 화면)
- `TabBar.tsx`: 데스크가 아니면 탭 = `[...PRIMARY_MENU, ANNOUNCE_TAB]`, 숨김 거르기에서 `ANNOUNCE_TAB`은 빼지 않는다, 누른 탭 찾기에 더함, `badgeOf('/announce', 데스크 아님)` = `<AnnounceBadge />`. `MoreMenu`는 그대로
- `AnnounceBadge.tsx`: `useSyncExternalStore(announceLive.subscribe, …)` → 수 = 길이, 글자는 `lib/notices/view`의 `badgeText`, 화면 읽기 `안 읽은 공지 {n}개`. 모양은 `NoticeBadge`가 내보내는 클래스(`BADGE_CLASS`, 지금 `DOT`)를 같이 쓴다
- 1024px 이상에서 탭 줄이 넘치지 않음은 마지막 화면 확인에서 본다(시안 1024 확인됨)

## 8. 결정 (`docs/ADR.md`에 명세와 함께 더함 — 승인 때 바뀌면 같이 고친다)
- ADR-065: 공용 표 셋 + 비공개 바구니 `announce`, 표는 정의자 함수로만, 읽음은 계정마다(가입 때 = `hospitals.reviewed_at`). 대안: 표 RLS + 브라우저 계산, 승인 때 읽음 줄 넣기
- ADR-066: 보이는 창에서 60초마다 `announce_unread()` 묻기, Realtime 안 씀(CSP·발행 SQL·연결 한도, 예약 ADR-030·수납 ADR-062와 같은 길). 한 달 전송 약 0.2GB(무료 5GB)

## 9. 위험
- 운영에서 시험 글을 올리면 모든 의원 원장에게 창이 뜬다 → 첫 글은 진짜 공지로 올린다(지우면 창에서도 다음 확인 때 빠짐)
- 앱 틀을 그리는 지금 시험(셸·레이아웃·화면 통합)들에 `AnnounceLive`가 끼면 가짜 Supabase에서 확인이 실패한다 → 저장 함수가 조용히 null을 주므로 그대로 지나야 한다(마무리 전체 시험에서 본다)
- 탭 줄이 아홉이 되어 1024~1100px에서 넘칠 수 있다 → 넘치면 지금 규칙대로 탭 띠만 밀린다(시안 1024 확인)

## 10. 배포 순서 · 사용자 단계 (배포·합치기는 사용자가 말할 때만)
1. 사용자: `/sdd approve announce`
2. 모두 합친 뒤 배포 전: 사용자가 `supabase/migrations/20261205100000_announce.sql`을 SQL Editor에 붙여 Run → Claude가 밖에서 확인(ssk-supabase-sql `check-table.sh announcements` → `401`·`42501`이면 들어감, `404`·`PGRST205`면 아직) · Storage에 `announce` 바구니가 Private인지 본다(전체 올리기 한도 50MB 이상은 자료실 때 맞춤)
3. 사이트 배포(ssk-deploy)
4. 첫 공지는 진짜 글로 올린다(올리면 모든 의원 원장에게 뜸)
