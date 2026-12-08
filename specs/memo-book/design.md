# 설계: 그 의원 지난 메모 보기 · 관리자 병원 문구 저장 (memo-book)

> 요구사항: `requirements.md` REQ-10501~10506. 시안: `docs/mockups/memo-book/index.html`(승인 2026-12-08). 화면 글자는 요구사항 그대로다.

## 0. 흐름

```
비트 ─claim.month(12개월 이력 {v,p,d,c,m} · 처방 목록)→ 확장 → lib/bridge → Worker
Worker: readHistory(지금) → 점검 답(check) 보냄 → buildMemoBook(lib/precheck/memoBook.ts, 순수) → post {type:'memoBook', load, book}   [불러오기마다 한 번]
화면(components/claim/useMemoBookUpload) → lib/storage/memoBook.saveMemoBook → Supabase claim_memo_books (RLS 내 병원)
설정 → 병원 문구 → [지난 메모](BookTab) ← readMemoBook (RLS: 내 병원 또는 보는 의원)
보는 중 [저장] → claimSettings.adminSavePhrases → rpc admin_save_hospital_phrases(정의자, 관리자 · 보기 확인)
```

도우미는 바뀌지 않는다(이력 메모 `m`은 지금도 500자까지 온다). 이력은 불러온 기간에 온 환자의 12개월 진료다(`Sql.HistoryVisitsCte`). 환자 자료 구역 울타리(eslint · guardrails)는 그대로다 — 장을 만드는 일은 Worker(환자 자료 구역)에서, 서버와 주고받기는 화면 · `lib/storage`에서만 한다(useCountsUpload와 같은 길).

## 1. 지난 메모 한 장 (`src/types/memoBook.ts`, `src/lib/precheck/memoBook.ts`, REQ-10501)

### 1-1. 모양 (`src/types/memoBook.ts`, 상수 하나 말고 런타임 코드 없음)
```ts
export type MemoBookCode = { c: string; n: string }            // 코드(대문자, 20자까지) · 처방 목록 이름(40자까지, 없으면 '')
export type MemoBookMemo = { t: string; v: number; p: number }   // 글(1~500자) · 진료 수 · 환자 수(≥2)
export type MemoBookGroup = { codes: MemoBookCode[]; v: number; p: number; memos: MemoBookMemo[]; once: { k: number; v: number }; extra: number }
export type MemoBook = { v: 1; from: string; to: string; focusFrom: string; focusTo: string; memoVisits: number; groups: MemoBookGroup[]; extraGroups: number }
export const MEMO_BOOK_LIMITS = { groups: 120, memosPerGroup: 30, memos: 1500, codes: 6, text: 500, name: 40, bytes: 1_000_000, count: 200_000 } as const
```
`MemoBookMessage = { type: 'memoBook'; load: number; book: MemoBook }`는 `src/types/precheck.ts` Worker 메시지 묶음에 더한다.

### 1-2. 개인정보 검사 한 번 다듬기 (`src/lib/precheck/memo/learn.ts`)
- `export function personalTest(forbidden: readonly string[]): (text: string) => boolean` — 금지어를 한 번만 `squash`(2자 미만 버림)하고, 돌려준 함수는 지금 `personalHit`과 같은 판정(PHONE · NATIONAL_ID · MAIL, 그다음 squash한 글에 금지어 포함). `personalHit(text, forbidden)`은 `personalTest(forbidden)(text)`로 바꿔 동작 그대로(지금 시험 그대로 통과).

### 1-3. 만들기 `buildMemoBook(input): MemoBook | null`
입력: `{ history: History; catalog: HospitalCatalog; range: DateRange /* historyRange */; focus: DateRange /* period */; forbidden: readonly string[] }`.

1. 처방 목록 표: `catalog.codes`를 `code.toUpperCase()` → `{ kind, name }`(첫 줄). 이력 코드는 이미 대문자다.
2. 차트 → 날짜마다 메모를 맞춘다: `\r\n`·`\r` → `\n`, 줄마다 끝 공백 지움, 앞뒤 빈 줄 지움, 날짜 모양을 `{날짜}`로(아래), 500자로 자름. 빈 글이면 건너뜀.
   - 날짜 모양(차례대로 바꿈, `M` = `(0?[1-9]|1[0-2])`, `D` = `(0?[1-9]|[12]\d|3[01])`): `\b(19|20)?\d{2}\s*년\s*M\s*월\s*D\s*일`, `\b(19|20)\d{2}[-./]\s?M[-./]\s?D\b\.?`, `\b20\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\b`, `\b\d{2}\.\s?M\.\s?D\b\.?`. 연도 없는 `11/3`·`11월 3일`은 바꾸지 않는다(레벨 `4/5`). 시험은 모든 모양(빈칸 든 `2026. 11. 3.`·`2026년 11월 3일`·`26년 11월 3일` 포함)을 본다.
3. 글마다 모은다: 진료 날 목록(그날 코드 모음) · 차트 모음.
4. 글마다 코드 모음 `common` = 진료 날 수 n의 `ceil(0.8n)` 이상 날에 나온 코드 가운데 종류 `procedure`·`drug`인 것. 차례: procedure 먼저, 같은 종류는 코드 차례. 6개까지. 코드 모양 `MEMO_BOOK_CODE`(`^[0-9A-Z][0-9A-Z.-]{0,19}$`)에 맞는 것만.
5. 차트 2개 이상 글: `isPersonal = personalTest(forbidden)`(장마다 한 번 만듦)이 참이면 버림(세지 않음, AC-10501.3). 아니면 보이는 글, 열쇠 = `common.join('+')`, 같은 열쇠끼리 묶음.
6. 차트 1개 글(한 명 글, 검사 없음): 묶음 코드 ⊆ 그 글 `common`인 묶음 가운데 코드 수 많은 → 진료 수(보이는 글 합) 많은 → 열쇠 차례 앞 묶음. 없으면 빈 열쇠 묶음(없으면 만든다). `once.k += 1`, `once.v += 그 글 진료 날 수`.
7. 묶음 `v` = 보이는 글 v 합 + once.v, `p` = 그 묶음 글들(보이는 · 한 명)의 서로 다른 차트 수.
8. 차례 · 한도: 묶음 안 글 v↓ → p↓ → 글 차례, 묶음 v↓ → 열쇠 차례. 묶음 120개(넘친 것은 싣지 않고 `extraGroups`), 묶음마다 글 30개 · 전체 글 1,500개(묶음 차례대로 채우고 넘친 것은 그 묶음 `extra`).
9. 크기: `jsonbBytes(book)`(`src/lib/payload/jsonbText.ts`)가 1,000,000을 넘으면 실은 글 가운데 v가 가장 적은 글(같으면 뒤 묶음 · 뒤 글)부터 하나씩 빼서 그 묶음 `extra += 1` — 넘지 않을 때까지. 크기 재기는 글을 뺄 때마다 다시 재지 말고 뺀 글의 바이트를 빼 가며 세고, 다 뺀 뒤 `jsonbBytes`로 한 번 더 재서 넘으면 다시 뺀다(`extra` 자릿수 같은 몇 바이트).
10. `memoVisits` = 실은 묶음 v 합. 실은 묶음이 0개면 `null`.
- 차트 · 날짜는 3~7 안에서만 쓰고 결과에 넣지 않는다. 결과의 날짜는 `range`·`focus` 네 값뿐이다.
- 순수 함수(네트워크 · 저장소 · console 없음).

## 2. Worker 보내기 (`src/workers/precheck/jobs.ts`, REQ-10502 AC-10502.1)
- `let bookSentFor: number | null = null`. 점검 성공 흐름에서 `deps.post({ type: 'check', … })` **뒤**에 `postMemoBook()`(점검 결과를 늦추지 않게).
- `postMemoBook()`: `current`·`latestLoad`가 있고 `bookSentFor !== latestLoad`이면 `bookSentFor = latestLoad`로 두고, `buildMemoBook({ history: current.history, catalog: current.catalog, range: current.historyRange, focus: current.period, forbidden })`이 `null`이 아니면 `deps.post({ type: 'memoBook', load: latestLoad, book })`. `forbidden` = `current.visits`의 `name`(2자 이상) · `chart`(6자 이상) — 짧은 차트번호 '30'이 '도수치료 30분'을 지우지 않게.
- `try/catch`로 감싸 오류는 버린다(원래 글은 환자 글자를 담을 수 있어 싣지 않음).

## 3. 화면 → 서버 (`src/components/claim/useMemoBookUpload.ts`, `src/lib/storage/memoBook.ts`, REQ-10502)
- `useMemoBookUpload(worker)`: Worker `message`에서 `type === 'memoBook'`만 받아 `checkMemoBook(data.book)`이 통과하면 `saveMemoBook(supabaseBrowser(), book)`. 실패는 삼킨다(화면 글 없음). `useViewing()`이 있으면 아무것도 하지 않는다. `ClaimScreen.tsx`에서 `useCountsUpload` 옆에 한 줄로 부른다.
- `checkMemoBook(value: unknown): MemoBook | null`: 정해 둔 열쇠만(더 있으면 거절), `v === 1`, 날짜 네 개 `YYYY-MM-DD` 실제 날짜(from ≤ to · focusFrom ≤ focusTo), 수는 0~200000 정수(`p`는 글 2 이상 · 묶음 1 이상), 글 1~500자 · `personalHit(t, [])`이 거짓, 코드 `^[0-9A-Z][0-9A-Z.-]{0,19}$`, 이름 0~40자, 한도(1-1), `jsonbBytes` 1,000,000 이하. 통과하면 같은 모양 새 객체.
- `saveMemoBook(sb, book)`: `claim_memo_books`에서 `memo_visits, updated_at` 한 줄 읽기 → 있고 `memo_visits > book.memoVisits` 이고 `updated_at`이 30일 안이면 끝. 아니면 `upsert({ book, memo_visits: book.memoVisits, period_from: book.from, period_to: book.to }, { onConflict: 'hospital_id' })`. `hospital_id`는 보내지 않는다(DB 기본값).
- `readMemoBook(sb): Promise<{ book: MemoBook; updatedAt: string } | null>`: 한 줄(`maybeSingle`) 읽고 `checkMemoBook` 통과 못 하면 `null`. 읽기 오류는 던진다.

## 4. DB (`supabase/migrations/20261208100000_memo_book.sql`, REQ-10503)
- 표 `public.claim_memo_books`(`create table if not exists`): `hospital_id uuid primary key default public.my_hospital_id() references public.hospitals(id) on delete cascade`, `book jsonb not null check (jsonb_typeof(book)='object' and octet_length(book::text) <= 1000000)`, `memo_visits int not null check (memo_visits between 0 and 200000)`, `period_from date not null`, `period_to date not null`, `check (period_from <= period_to)`, `updated_at timestamptz not null default now()`.
- `touch_updated_at` 트리거(지금 함수, `drop trigger if exists` 뒤 만듦). RLS 켬. `revoke all … from anon, authenticated`; `grant select`, `grant insert (book, memo_visits, period_from, period_to), update (같은 넷)` to authenticated. 지우기 없음.
- 정책(`drop policy if exists` 뒤): '승인된 내 병원 줄만'(for all, using · with check `hospital_id = (select public.my_hospital_id())`), '관리자 보는 의원 읽기'(for select, `hospital_id = (select public.admin_view_hospital_id())`), restrictive '보는 중에는 그 의원만 · 쓰기 없음'(admin_view.sql 글 그대로). (adminView.rls.test는 자기 앞 migration만 돌리므로 새 표의 보는 중 정책 둘은 memoBook.rls.test가 직접 단언한다.)
- 함수 `public.admin_save_hospital_phrases(p_phrases jsonb) returns void language plpgsql security definer set search_path = ''`:
  1. `admins`에 `(select auth.uid())` 줄이 없으면 42501.
  2. `v_hospital := public.admin_view_hospital_id()`; null이면 42501(보는 중 아님 — 보기 열쇠 · 12시간 · 승인된 의원은 그 함수가 본다).
  3. `p_phrases`가 null이거나 `jsonb_typeof <> 'object'`면 22023.
  4. `insert into public.claim_hospital_settings (hospital_id, phrases) values (v_hospital, p_phrases) on conflict (hospital_id) do update set phrases = excluded.phrases, updated_at = now()`. 크기는 표 check가 막는다.
  - `revoke all on function … from public, anon, authenticated; grant execute … to authenticated`.
- 관문: 이 SQL을 먼저 넣고 사이트를 올린다. 넣기 전 새 사이트: 올리기 실패(삼킴) · [지난 메모]는 읽기 실패 카드 · 보는 중 저장은 `E-SETTINGS-FAILED`. 다른 일은 그대로. SQL만 먼저 넣은 동안 옛 사이트는 그대로다.

## 5. 브라우저 보기 거르기 (`src/lib/supabase/viewKey.ts`, AC-10503.4)
- `VIEW_READ_RPCS`에 `'admin_save_hospital_phrases'`를 주석(spec memo-book AC-10503.4: 관리자 · 보는 의원만, 함수가 본다)과 함께 더한다.

## 6. 화면

### 6-1. 보는 중 쓰기 구역 (`src/components/shell/viewing.tsx`, AC-10505.4)
- `ViewWritable({ children })`: 새 문맥 하나(기본 거짓). `useReadOnly()`는 `(viewing !== null && !writable) || area`가 된다(ReadOnlyArea는 그대로 이긴다). 그 밖 동작 그대로. 화면 숨김일 뿐이고 쓰기는 DB 함수 · 브라우저 거르기가 막는다.

### 6-2. 병원 문구 (`src/components/settings/HospitalPhrases.tsx`)
- `why.ts`: `PhraseTab`에 `'book'`, `PHRASE_TAB_LABELS.book = '지난 메모'`. `TABS` 끝에 `{ key: 'book', label: '지난 메모' }`(fieldPlace.test가 이름이 같은지 본다). 주소로 열기(`SettingsPage` phraseOpenOf)는 'book'도 받아도 되고(묶음만 엶) 다른 동작은 그대로.
- 읽기가 끝나면(`ready`) `readMemoBook`을 한 번 부르고 `book` 상태(`loading | failed | none | ready`)를 둔다([다시 불러오기]로 다시). 묶음 단추 '지난 메모' 뒤에 `ready`면 묶음 수 칩(`ds.chip.neutral`, 보이는 글은 숫자 · 화면 읽기 '처방 묶음 {n}개').
- `const viewing = useViewing()`. 보는 중이면 머리 아래에 안내 칸(`rounded-control border bg-accent-soft`, AC-10505.1). 묶음 단추 · 묶음 판 · 바뀐 부분 · 오류 · 저장 줄을 `ViewWritable`로 감싼다(머리의 '처음 질문 다시 하기'는 밖이라 숨긴 채). 저장 줄에 보는 중이면 '{의원 이름} 설정으로 저장돼요.'(muted).
- `save()`: 쓰기만 갈린다 — 보는 중이면 `adminSavePhrases(sb, merged.value)`, 아니면 지금 `writeHospitalSettings(sb, { phrases, dxLinks: now.dxLinks })`. 성공 글 · 바뀐 부분 제목만 보는 중 글(AC-10505.2).
- `tab === 'book'`이면 `<BookTab state={book} viewingName={viewing?.name ?? null} onRetry onOpenCode={(code) => { setFind(code); pickTab('codes') }} />`. `find`는 다른 묶음을 고르면 `null`로 돌린다. `<CodesTab find={find} … />`.
- `SaveDiff`에 선택 `title` 칸(없으면 지금 글 '바뀐 부분을 확인해 주세요').

### 6-3. [지난 메모] (`src/components/settings/phrases/BookTab.tsx`, 새 파일)
- 받는 것: `state`(위), `viewingName`, `onRetry()`, `onOpenCode(code)`. 서버 · Worker를 부르지 않는다(읽기는 HospitalPhrases).
- 시안 모양 그대로: 설명 글 · 기간 줄(`text-small`, 올라온 때 muted) · 찾기 칸(`ds.input`, `max-w-80`) + 차례 단추 두 개(누른 것 `aria-pressed`) · 묶음 카드(`rounded-control border border-line`, 머리 `bg-canvas`) · 표(`ds.table`) · 메모 글 `whitespace-pre-wrap font-mono text-small`(React 글자 — HTML 아님).
- 숫자는 `toLocaleString('ko-KR')`. 올라온 때는 `updatedAt`을 한국 시각 `M월 D일 HH:mm`(`Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', … })`로 조각을 맞춤).
- 상태 글: AC-10504.2 · .6. 읽기 실패 `ErrorCard code="E-MEMO-BOOK-FAILED"` + [다시 불러오기].

### 6-4. 처방코드 찾기 (`src/components/settings/phrases/CodesTab.tsx`)
- 선택 칸 `find?: string | null`. CodesTab은 묶음을 옮길 때마다 새로 그려지므로 처음 값만 쓴다: `useState(find ?? '')`(찾기), `useState(find ? 'all' : 'recent')`(범위). 그 밖 그대로.

### 6-5. 오류 글 (`src/types/errors.ts`, `src/lib/errors.ts`)
- `ErrorCode`에 `'E-MEMO-BOOK-FAILED'`, 글 `{ what: '지난 메모를 불러오지 못했어요', fix: '[다시 불러오기]를 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.' }`.

## 7. 문서 (REQ-10506)
- docs/ADR.md `### ADR-070: 그 의원 지난 메모(같은 글 2명 이상 · 누구 · 언제 없이)를 서버에 · 보는 중 관리자 병원 문구 저장 정의자 함수` — 맥락 · 결정 · 이유 · 대안(원격만 · 차트 원문 함께 · 그 의원 동의 칸) · 트레이드오프(메모 글이 서버에 감, 1명 글은 안 감, 지난 환자 이름이 2명 같은 글에 들 일은 거르지 못함, 보는 중 정의자 쓰기는 DB가 admin_view_hospital_id로 보기를 확인, 저장 기록 표 없음). ADR-021 · ADR-046 끝에 `**바뀜(ADR-070)**:` 한 줄씩.
- CLAUDE.md 아키텍처 규칙 끝(ADR-062 줄 뒤)에 한 줄: `- 예외 (ADR-070): 그 의원 지난 메모(\`specs/memo-book\`)만 — 청구 [자료 불러오기] 때 Worker가 12개월 이력의 비트 청구메모를 같은 글끼리 묶어, 서로 다른 환자 2명 이상에게 쓴 글(500자까지, 글 안 연도 든 날짜는 {날짜})과 늘 함께 나온 처방 코드 · 이름 · 진료 수 · 환자 수만 서버(\`claim_memo_books\`, 병원마다 한 줄, RLS 그 병원 원장 + 관리자 보기 읽기)에 둔다. 이름 · 차트번호 · 진료 날짜 · 내원번호는 두지 않고, 1명뿐인 글은 개수만, 전화 · 주민번호 · 메일 모양이나 불러온 환자 이름 · 차트번호가 든 글은 뺀다. 관리자는 보는 중 정의자 함수 \`admin_save_hospital_phrases\`(관리자 · 보기 확인)로 그 의원 병원 문구(phrases)만 저장한다`.
- docs/ARCHITECTURE.md DB 표 목록에 `claim_memo_books` 한 줄(칸 · 권한 · 관리자 보기 읽기 · 함수 `admin_save_hospital_phrases` · migration · ADR-070, specs/memo-book).
- plan.md 2-1 관리자 보기 줄 끝에 '(청구 가운데 지난 메모는 읽고, 병원 문구는 고쳐 저장한다 — 2026-12-08, ADR-070)'.

## 8. 시험
- `memoBook.test.ts`(lib/precheck): 가짜 이력 · 처방 목록으로 AC-10501.1~.7(글 맞춤 · 날짜 바꿈 · 2명 기준 · 개인정보 · 80% 열쇠 · 한 명 글 자리(⊆ 예 둘) · 수 · 한도 · 바이트 줄이기). `learn.test.ts`: `personalTest`가 `personalHit`과 같은 판정.
- `jobs.test.ts`: 불러오기 → 첫 점검 답 뒤에 `memoBook` 한 번, 다시 점검에 없음, 메모 0이면 없음, 만들다 던져도 check 답은 앞서 감(AC-10502.1).
- `memoBook.test.ts`(lib/storage): checkMemoBook 거절 경우 · 큰 장이 이김 · 30일 · 몸통 모양(AC-10502.2). `useMemoBookUpload.test.ts`: 메시지 받아 올림 · 보는 중 안 함 · 틀린 장 안 올림.
- `src/memoBookGuard.test.ts`(새): 진짜 Worker 일 → memoBook 메시지 → saveMemoBook → 진짜 supabase-js(가짜 fetch) 몸통에 금지 글 없음(AC-10502.3, src/guardrails.test.ts AC-9316.2 틀).
- `supabase/memoBook.rls.test.ts`(PGlite, statsInjWeeks.rls.test.ts 방법): 표 · 권한 · 정책 · 보는 중 · 함수 42501/22023 · phrases만 바뀜 · 두 번 돌리기(AC-10503.1~.3). `viewKey.test.ts`: AC-10503.4.
- `viewing.test.tsx`: AC-10505.4. `HospitalPhrases.test.tsx` · `BookTab.test.tsx` · `CodesTab.test.tsx` · `fieldPlace.test.ts` · `why.test.ts` · `viewMode.test.tsx`: 글자 · 보는 중 칸 열림 · 저장 길 갈림 · 자기 의원 그대로(AC-10504 · 10505).
- `src/memoBookDocs.test.ts`(새): 네 문서에 정해 둔 글이 있는지(AC-10506.1).

## 9. 위험
- 메모 글이 서버로 간다: 1명 글 · 개인정보 모양 · 불러온 환자 이름이 든 글 · 글 안 날짜는 빼거나 바꾸지만, 지난 환자(불러온 기간에 안 온) 이름이 2명 이상 같은 글에 들 일은 거르지 못한다(같은 이름 두 사람 + 같은 글, 드묾). 받아들임(ADR-070).
- 속도: 장 만들기는 점검 답 뒤에 돈다. 금지어는 한 번만 다듬고 2명 이상 글만 검사한다.
- 장 크기: 한도로 1,000,000바이트 안(DB와 같은 셈). 큰 의원은 묶음 · 글이 잘린다(extra로 보임).
- 보는 중 저장은 그 의원이 같은 때 고친 칸을 덮지 않는다(지금처럼 다시 읽고 고친 칸만 얹음).
