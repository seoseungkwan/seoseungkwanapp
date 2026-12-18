# 설계: MediAi 탭 (mediai)

## 1. 한눈에
```
팀장 화면(/mediai) ─ rpc mediai_ask ─→ mediai_questions ←─ rpc mediai_next(3초마다) ─ AI 컴퓨터 창(/mediai/computer)
        ↑ rpc mediai_my(1.5초마다) ←── rpc mediai_answer ←────────────── 찾기(bge-m3) → 답(qwen3.5:4b) @ 127.0.0.1:11434
관리자: 파일 → 브라우저에서 읽기(lib/mediai/read) → 꼭지(split) → 미리 보기 → rpc mediai_put_doc → mediai_docs · mediai_sections
```
- 서버 코드 없음. 브라우저 + Supabase RLS · 정의자 함수.
- AI 컴퓨터로 들어오는 길은 없다. 창이 관리자 로그인으로 밖에 물으러 나갈 뿐이다.

| 새 자리 | 하는 일 |
|---|---|
| `supabase/migrations/20261213100000_mediai.sql` | 표 넷 · 함수 |
| `src/types/mediai.ts` | 모양 |
| `src/lib/mediai/read/` · `split.ts` | 파일 → 글 조각 → 꼭지 |
| `src/lib/mediai/{text,vec,rank,prompt,check,ollama,engine}.ts` | 찾기 · 답 · 검사 · AI 컴퓨터 일 |
| `src/lib/storage/mediai.ts` | rpc · 읽기 |
| `src/components/mediai/` · `src/app/(app)/mediai/page.tsx` | 탭 화면 |
| `src/components/mediai/computer/` · `src/app/(mediai)/mediai/computer/page.tsx` | AI 컴퓨터 창(앱 틀 없음) |
| `tools/mediai-pc/` | 켜기 파일 |

`lib/mediai`는 환자 자료 구역이 아니다. 그래도 console · 브라우저 저장소를 쓰지 않는다. `fetch`는 `ollama.ts`만 쓴다.

## 2. DB (`20261213100000_mediai.sql`)
머리 주석(무엇 · 왜 · ADR-079), 두 번 돌려도 같음. 앞에 있어야 함: auth · desk_accounts · admin_view. `my_hospital_id()` 등은 다시 만들지 않는다. 줄이나 표를 지우는 문장을 쓰지 않는다(`run-sql.mjs plan`이 막는다. 정책을 다시 만들려고 정책만 치우는 것은 된다).

| 표 | 칸 |
|---|---|
| `mediai_docs` | `id` uuid pk · `name` 1~200 · `kind` file/note · `created_by` · `created_at` · `gone_at` |
| `mediai_sections` | `id` uuid pk · `doc_id` fk · `ord` int ≥ 0 · `title` 1~120 · `body` 1~1,000 · `vec` text null(≤ 2,000, int8 1,024칸의 base64) · `created_at` · `gone_at` |
| `mediai_questions` | `id` · `user_id` fk auth.users cascade · `hospital_id` fk null 가능 · `text` ≤ 300 · `state` wait/work/done/gone · `kind` answer/none/check null · `answer` ≤ 1,000 · `cites` jsonb 배열 ≤ 4 · `created_at` `taken_at` `done_at` `left_at` `closed_at` |
| `mediai_state` | `id` int pk check(=1) · `seen_at` · `ver` bigint |

- 권한: 모두 revoke 뒤 `grant select (id, name, kind, created_at, gone_at) on mediai_docs`, `grant select (id, doc_id, ord, title, body, gone_at) on mediai_sections` to authenticated. 나머지 둘은 표 권한 없음(함수로만).
- 정책: docs · sections 읽기 = `(select mediai_can()) and gone_at is null`(바꾸기 · 빼기가 sections의 `gone_at`도 함께 적어 한 칸만 봐도 된다).
- `mediai_can()` = `(my_hospital_id() is not null or 관리자) and admin_view_hospital_id() is null`. `ask` · `my` · `drop` · `leave` · `on` · `top`과 읽기 정책이 모두 이것을 본다. `mediai_boss()` = 관리자이고 `admin_view_hospital_id() is null`.
- 묶는 열쇠: `lower(regexp_replace(text, '[[:space:][:punct:]]', '', 'g'))`.

함수(모두 정의자 · `search_path ''` · public/anon 실행 거둠 · authenticated 실행). 거부는 42501, 잘못된 값 22023, 하루 한도 `P0429`:
```
mediai_ask(p_text text) → jsonb { id, ahead }
mediai_my(p_id uuid) → jsonb { state, kind, answer, cites, ahead, on } | null
mediai_drop(p_id uuid) → void              -- 내 wait/work → gone
mediai_leave(p_id uuid) → void             -- 내 done/none → left_at
mediai_on() → boolean                      -- seen_at 30초 안 (mediai_can)
mediai_top() → jsonb [{ id, title }]       -- 8개
mediai_next(p_take boolean) → jsonb { question: { id, text } | null, ver, todo, today }   -- boss
mediai_answer(p_id uuid, p_kind text, p_answer text, p_cites jsonb) → void                 -- boss
mediai_index(p_from int) → jsonb [{ id, title, body, vec }]  -- boss, 안 빠진 꼭지를 id 차례로 200개
mediai_set_vecs(p_rows jsonb) → void       -- boss, [{ id, vec }] 32개까지
mediai_put_doc(p_name text, p_sections jsonb, p_replace uuid) → uuid   -- boss, [{ title, body }] 1~1,000개, 안 빠진 꼭지 모두 5,000개까지
mediai_drop_doc(p_id uuid) → void          -- boss, kind='file'만
mediai_docs_list() → jsonb [{ id, name, kind, count, ready, createdAt }]  -- boss, 넣은 차례
mediai_left_list() → jsonb [{ id, text, hospitals: [이름], times, lastAt }] -- boss, 마지막 날 늦은 차례 200묶음. id는 묶음의 마지막 질문
mediai_write_answer(p_id uuid, p_title text, p_answer text) → void   -- boss, note 문서(없으면 만듦)에 꼭지 추가(제목 1~120, 답 1~1,000) + 묶음 closed_at · 질문 글 비움
mediai_left_close(p_id uuid) → void        -- boss, 답 없이 묶음 closed_at · 질문 글 비움
mediai_notes() → jsonb [{ id, title, body }]           -- boss
mediai_note_save(p_id uuid, p_body text) → void        -- boss, 옛 꼭지 gone_at, 빈 글이 아니면 같은 제목 · ord로 새 꼭지
```
- `ver`는 꼭지가 바뀌는 함수(put · drop · write · save)마다 1 는다.
- `mediai_ask`는 하루 지난 질문 가운데 남기지 않은 것(`left_at is null`, 상태는 안 봄)의 `text` · `answer`를 빈 글로 바꾼다. `mediai_leave`는 글이 있을 때만 남긴다.
- `ahead` = 3분 안에 만든 wait · work 가운데 나보다 먼저 낸 남의 질문 수. 묶는 열쇠가 빈 글(문장 부호뿐)인 질문은 `mediai_ask`가 22023으로 거부한다.
- 로그인이 없거나 관리자가 아니면 `mediai_next`가 42501이다. 저장 함수가 이것과 401을 `E-MEDIAI-LOGIN`으로 바꿔 엔진이 `no-login`을 보인다.
- `mediai_next(true)`: `state='wait' and created_at > now() - 3분` 가장 오래된 한 줄을 `for update skip locked`로 잡아 work.

### 2-1. 질문 글 덜 남기기 · 되묻는 갈래 (`20261213170000_mediai_less.sql`)
앞 파일은 2026-12-13 운영에 들어갔으므로 고치지 않고 새 파일로 덧댄다. 아직 사이트에 올리기 전이라 질문 줄은 없다.
- `kind`에 `ask`를 더한다(검사 조건을 넓힘).
- 질문 글이 꼭 필요한 곳은 둘뿐이다: AI 컴퓨터가 가져가 답할 때까지, [담당자에게 남기기]. 그래서 `mediai_answer` · `mediai_drop`이 그 자리에서 `text`를 비우고, `mediai_leave(p_id, p_text)`가 글을 다시 받고 그 줄의 `answer`를 비운다(길이 · 주민번호 모양 검사는 `mediai_ask`와 같은 함수 하나로).
- `mediai_tidy()`: 남기지 않은 줄 가운데 만든 지 5분이 지난 줄의 `text` · `answer` · 근거 문장(`quotes`)을 비우고 `wiped_at`을 적는다(꼭지 id는 자주 묻는 것 셈에 쓰므로 둔다). `mediai_next`(3초마다)와 `mediai_ask`가 부른다. AI 컴퓨터가 꺼진 동안 화면을 갑자기 닫은 질문 한 줄은 다음 부름 때까지 남는다.

## 3. 모양 (`src/types/mediai.ts`)
TASK-0이 아래 그대로 만든다. 다른 TASK는 고치지 않는다.
```ts
export type SectionDraft = { title: string; body: string }                                                   // 파일에서 나눈 꼭지(저장 전)
export type Section = { id: string; docId: string; docName: string; title: string; body: string }             // 저장된 꼭지
export type IndexedSection = { id: string; title: string; body: string; vec: Int8Array | null }               // AI 컴퓨터용
export type Cite = { id: string; quotes: string[] }                                                           // 꼭지 id와 그 안의 문장 그대로
export type VerdictKind = 'answer' | 'none' | 'check' | 'ask'   // ask = 어떤 항목인지 되물음
export type Verdict = { kind: VerdictKind; answer: string; cites: Cite[] }
export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }
export type Mine = { state: 'wait' | 'work' | 'done' | 'gone'; verdict: Verdict | null; ahead: number; on: boolean }
export type TopTitle = { id: string; title: string }
export type DocRow = { id: string; name: string; kind: 'file' | 'note'; count: number; ready: number; createdAt: string }
export type LeftRow = { id: string; text: string; hospitals: string[]; times: number; lastAt: string }
export type NoteRow = { id: string; title: string; body: string }
export type NextJob = { question: { id: string; text: string } | null; ver: number; todo: number; today: number }
export type ComputerStore = {
  next(take: boolean): Promise<NextJob>
  answer(id: string, verdict: Verdict): Promise<void>
  index(): Promise<IndexedSection[]>
  setVecs(rows: readonly { id: string; vec: string }[]): Promise<void>
}
export type EngineState = { status: 'start' | 'on' | 'no-ai' | 'no-net' | 'no-login'; today: number; busy: boolean }
```

## 4. 파일 읽기와 나누기 (`lib/mediai/read/`, `split.ts`)
```ts
export type Block = { kind: 'head' | 'para' | 'row'; text: string; level?: number }
export type ReadProblem = 'kind' | 'locked' | 'picture' | 'font' | 'empty' | 'big' | 'long'
export class ReadError extends Error { readonly problem: ReadProblem }
export async function readBlocks(name: string, bytes: Uint8Array): Promise<Block[]>   // read/index.ts. 머리 바이트로 종류를 본다(이름은 txt 가름에만)
export function readManual(file: File): { done: Promise<SectionDraft[]>; stop(): void }            // read/client.ts. 화면은 이것만 부른다
export function splitSections(blocks: readonly Block[], docName: string): SectionDraft[]
```
- 읽기와 나누기는 Web Worker(`read/worker.ts`)에서 한다. 깨진 hwp · xls는 SheetJS 안에서 끝없이 돌 수 있어(2026-12-13 검토에서 재현) 화면에서 바로 읽지 않는다. `readManual`이 60초를 넘기거나 `stop()`을 부르면 Worker를 끝내고, 넘긴 것과 Worker가 죽은 것은 `ReadError('kind')`다. Worker 부품을 못 받은 것(인터넷 끊김)은 `ReadError`가 아닌 오류다.
- docx: `word/document.xml`(문단 모양 `Heading`/`제목`/outlineLvl = head, 표 `w:tbl`). hwpx: `Contents/section*.xml`(문단 · `hp:tbl`). XML은 `DOMParser` 없이 가벼운 훑기로 읽는다(시험이 node 환경). xlsx: 시트 이름 = head, 첫 채운 줄 = 머리 줄. txt: UTF-8, 아니면 CP949(`TextDecoder('euc-kr')`).
- hwp(5.x): `XLSX.CFB.read` → `FileHeader`(압축 · 암호 비트) → `BodyText/Section*`을 fflate `inflateSync`(raw) → 레코드(태그 67 문단 글, 71 제어 머리 `tbl `, 72 목록 머리 = 칸 자리). 제어 글자(0~31)는 폭대로 건너뛴다. 암호 · 배포용 문서는 `locked`, 3.x는 `kind`.
- pdf: `unpdf`(동적 import) `getDocumentProxy` → 쪽마다 글 조각의 y로 줄을 만들고, 줄 사이가 넓으면 문단을 나눈다. 쪽 번호만 있는 줄은 뺀다. 글자가 쪽마다 평균 10자보다 적으면 `picture`. 글자표(CMap)가 파일 밖에 있는 글꼴을 쓰는 PDF는 글자가 조용히 빠진다(2026-12-13 확인): `BinaryDataFactory`를 우리 것으로 끼워 `kind === 'cMapUrl'` 부름이 한 번이라도 오면 `font`로 멈춘다(unpdf 1.9.1의 pdf.js에는 `CMapReaderFactory`가 없음). 못 읽은 글자(U+FFFD · 사용자 영역)가 한 쪽 글자의 1할을 넘어도 `font`. `picture`보다 먼저 본다. 글자표 파일을 사이트에 두지 않는다.
- 표 이름과 단위: 표 줄(`row`) 바로 위에 이어진 짧은 문단(40자까지, 문장 아님) 2개까지를 그 표의 이름 줄로 보고, 표가 500자를 넘어 나뉘면 뒤 꼭지 본문 앞에 다시 적는다.
- 나누기: head, 또는 문단이 40자 이하이고 `1.` `1)` `가.` `제1조` `■` `▶` `[ ]` `<>`로 시작 · 감싸이고 마침표로 끝나지 않으면 제목. 제목만 있고 본문이 없으면 다음 꼭지 제목 앞에 `앞 제목 > 제목`으로 붙인다(120자에서 자름). 첫 제목 앞 글은 메뉴얼 이름을 제목으로 쓴다. 제목이 하나도 없으면 500자로 나누고 제목은 본문 첫 문장 앞 30자.

## 5. 찾기와 답 (`lib/mediai/`)
```ts
// text.ts
export function grams(text: string): Map<string, number>          // NFKC · 소문자 · 글자숫자만 · 낱말 안 두 글자 묶음
export function sentences(body: string): string[]                 // 원문에 그대로 있는 글만
// rank.ts
export function wordRank(question: string, sections: readonly { id: string; title: string; body: string }[]): { id: string; score: number }[]  // BM25 꼴, 제목은 2배, 0~1로 맞춤
export function findByWords(question: string, sections: readonly Section[]): Section[]  // AI 꺼짐용, 바닥 아래면 빈 목록, 3개까지
export const FEED_LIMIT = 1000                                  // AI에게 주는 메뉴얼 글 합(첫 꼭지는 통째로, 넘치면 뒤 꼭지를 뺌)
export function rankOf(question: string, qvec: Int8Array | null, sections: readonly IndexedSection[]): { section: IndexedSection; score: number }[]   // 뜻 + 글자 점수 차례
export function pick(question: string, qvec: Int8Array | null, sections: readonly IndexedSection[]): IndexedSection[]  // 뜻 + 글자, 4개까지, 모두 멀면 []
// vec.ts
export function packVec(v: readonly number[]): string; export function unpackVec(s: string): Int8Array; export function near(a: Int8Array, b: Int8Array): number
// prompt.ts
export function messagesOf(question: string, picked: readonly IndexedSection[], near?: readonly string[]): ChatMessage[]   // near = 준 글에서 질문과 뜻이 가장 가까운 문장 3개까지
export function readReply(raw: string): { found: boolean; answer: string; line: string } | null   // 깨진 답이면 null. line = AI가 옮겼다는 메뉴얼 문장
export function withoutOrders(section: IndexedSection): IndexedSection; export const callsAi: (sentence: string) => boolean       // AI에게 시키는 문장 · 숨긴 글 빼기
export const sameOf: (question: string, line: string) => ChatMessage; export const readSame: (raw: string) => boolean             // 고른 문장이 맞나 되묻기
export const choiceOf: (question: string, labels: readonly string[]) => ChatMessage[]; export function readChoice(raw: string, count: number, question: string): { asked: string; picks: number[] }   // 금액을 가린 항목 이름에서 고르기. picks는 labels의 자리(0부터), 목록 밖 번호와 깨진 답은 버림. asked는 답 글에 쓸 이름이고 질문에 없는 말이 있으면 빈 글
// check.ts
export function strayNumbers(answer: string, question: string, picked: readonly IndexedSection[]): string[]   // 없는 숫자, 단위만 바뀐 시각(12시 25분 → 25시)
export function citesOf(answer: string, picked: readonly IndexedSection[]): Cite[]   // 1~2개, quotes는 원문 문장 그대로
export function sourceOf(line: string, picked: readonly IndexedSection[]): Cite | null                         // AI가 옮긴 문장의 원문
export function mixedRows(answer: string, question: string, picked: readonly IndexedSection[]): boolean        // 표의 다른 줄을 섞었나
export const foreignLetters: (answer: string, question: string, picked: readonly IndexedSection[]) => boolean   // 메뉴얼에 없는 한자 · 일본 글자
export function flippedNot(answer: string, picked: readonly IndexedSection[]): boolean; export const lostNot: (answer: string, lines: readonly string[]) => boolean   // 뒤집힌 말
export function missedLine(answer: string, picked: readonly IndexedSection[]): string | null
// item.ts — 질문이 묻는 항목 · 조건 · 일을 말로 가른다
export type Asked = { names: string[]; asides: string[]; kind: string; counts: string[]; hints: string[]; shown: string; text: string }   // 항목 말(흔한 끝말 빼고) · 앞 사정의 말 · 주사/치료/검사 · 60분 같은 셈 · '끈으로' · 화면에 쓸 글 · '말고' 앞을 뺀 질문
export function asksPrice(question: string): boolean; export function asksMore(question: string): boolean
export function askedItem(question: string, known?: (word: string) => boolean): Asked         // known = 메뉴얼의 금액 줄에 나오는 이름인가
export function plainOf(text: string): string                                                // 같은 말을 하나로 맞춘 글
export const kindOf: (text: string) => string; export const isBroad: (word: string) => boolean   // 갈래(주사 · 치료 · 검사) · 초음파처럼 여러 항목이 함께 쓰는 말
export function nounsOf(text: string): string[]; export function extraOf(nouns: readonly string[], asked: Asked): string[]   // 이름의 항목 말 · 그 가운데 묻지 않은 말
export function missing(words: readonly string[], text: string): string[]                    // text에 없는 항목 말
export function matchTimes(question: string, near: readonly string[], year: number): 'other' | 'lacks' | 'told' | 'ok'   // 요일 · 나이 · 초/재진 · 한쪽/양쪽 · 야간 · 옛/새 값
export function matchEvents(question: string, own: string, around: string): 'ok' | 'mild' | 'other'                      // 취소 · 재발급 · 할인 · 지원금 · 대여 …
export const bodiesIn: (text: string) => string[]; export function otherSide(question: string, text: string): boolean      // 몸 이름 · 짝말의 다른 쪽만 있나
export const countUp: (text: string) => string; export const measuresIn: (text: string) => { unit: string; from: number; to: number }[]   // '두 부위' → '2부위' · 셈의 폭(6장부터 → 6~)
export const otherCount: (question: string, text: string) => boolean; export const otherShape: (question: string, text: string) => boolean   // 같은 단위의 다른 셈 · 긴 ↔ 짧은
// units.ts — 메뉴얼에서 금액이 든 자리를 모두 '무엇의 값인가'와 함께 읽는다
export type Priced = { section: IndexedSection; quotes: string[]; own: string; told: string; before: string; around: string; value: string; row?: { name: string; group: string; head: string; more: Cell[]; notes: Cell[] } }
export function cellsOf(line: string): Cell[] | null; export function pricedOf(sections: readonly IndexedSection[]): Priced[]
// price.ts
export function priceAnswer(question: string, sections: readonly IndexedSection[]): Verdict | null   // null = 가격 질문이 아니거나 AI에게 물어야 함
export function isPlainAsk(question: string, sections: readonly IndexedSection[]): boolean           // 이름과 조건만 적은 짧은 질문(코드가 읽은 것을 그대로 믿는다)
export const priceFallback: (question: string, sections: readonly IndexedSection[]) => Verdict       // AI 답을 보낼 수 없는 가격 질문의 답
export function ownPrice(question: string, answer: string, cites: readonly Cite[], sections: readonly IndexedSection[], own?: readonly Priced[]): Cite[] | null   // AI가 말한 금액이 물은 항목의 줄에 있으면 그 줄만, 아니면 null
// choose.ts — 금액을 가린 항목 이름에서 AI가 고른 것을 코드가 다시 보고 답으로
export type Choice = { label: string; units: Priced[] }                                                     // 같은 표의 같은 이름은 하나. 갈래(평일 · 토요일)는 이름 뒤 괄호에
export function choicesFor(question: string, qvec: Int8Array | null, sections: readonly IndexedSection[]): Choice[]   // 금액이 든 꼭지만 가까운 차례로 4개, 항목 22개까지
export function tellChoice(question: string, picked: readonly Choice[], all: readonly Choice[], asked?: string): { verdict: Verdict; own: Priced[] }
// ollama.ts
export const OLLAMA_URL = 'http://127.0.0.1:11434'
export interface Ollama { ready(): Promise<boolean>; embed(texts: readonly string[]): Promise<number[][]>; chat(messages: readonly ChatMessage[], shape?: 'reply' | 'same' | 'choice'): Promise<string> }
export function ollama(fetcher?: typeof fetch, config?: RuntimeConfig | null): Ollama
// engine.ts
export async function answerOne(question: string, sections: readonly IndexedSection[], ai: Ollama): Promise<Verdict>
export function startEngine(deps: { store: ComputerStore; ai: Ollama; onState: (s: EngineState) => void; sleep?: (ms: number) => Promise<void> }): () => void
```
- 기본값: 답 모델 `qwen3.5:4b`, `think: false`, `temperature: 0`, `num_ctx: 4096`, `num_predict: 300`, `keep_alive: '24h'`. 다른 로컬 모델과 quality 선택은 11절을 따른다. 바닥 값 · 글자 겹침 무게 · 지시 글은 accuracy 시험으로 정하고 `accuracy.md`에 적는다. AI 답 모양은 `{line, found, answer}`로 묶는다: 근거 문장을 먼저 글자 그대로 옮기고 그것만 보고 답한다. 물은 것이 둘이면 둘 다, 순서를 물으면 끝까지, 값 · 시간 · 조건을 빠뜨리지 않게.
- 속도: 이 PC에서 읽기가 1초에 45토큰쯤이라 넣는 글이 길면 답이 1분 가까이 늦는다. 그래서 꼭지 500자 · 합 1,000자로 묶는다. 시험 메뉴얼에는 500자를 채운 꼭지도 넣어 시간을 잰다.
- 숫자 검사: 쉼표 · 전각 · 한글 수(`3천 원` ↔ `3,000원`, `7만`)를 같은 수로 본다.
- 잘못 읽은 AI 답(빈 답 · 깨진 모양)은 한 번 더 묻고 또 그러면 `check`.
- 되묻기: 답할 때마다 고른 문장이 물은 일이 맞는지 앞 대화에 이어 한 번 되묻는다(작은 모델은 메뉴얼에 없는 것을 물으면 비슷한 다른 것으로 답하는 일이 있다. 이어 물어서 몇 초만 더 걸린다). 아니라고 하거나 되묻다 AI가 멈추면 `check`.
- 가격 질문(`item.ts` · `units.ts` · `price.ts` · `choose.ts`) 차례: ① 이름과 조건만 적은 짧은 질문(`isPlainAsk`)이고 코드가 줄을 찾았으면 그대로 읽은 답이나 되묻기(AI 안 부름) ② 코드가 못 찾았거나 사정 · 부탁이 섞였으면, 금액이 든 꼭지만 가까운 차례로 4개 골라 항목 이름 목록(`choicesFor`, 금액은 `○원`으로 가림)을 만들고 로컬 AI가 번호를 고른다. 값만 물었고 고른 것이 없으면 여기서 끝난다 ③ 같은 AI가 다른 질문과 똑같이 뽑힌 꼭지를 읽고 답을 쓴다(목록과 고른 번호는 주지 않는다) ④ 둘을 맞댄다(`agreeOn`): ③이 말한 금액이 모두 ②의 항목 안에 있을 때만 그 자리를 코드가 읽어 답하고, 아니면 금액 없이 되묻는다 ⑤ 다른 것(며칠 · 언제 · 어디)도 함께 물었으면 ③의 글을 보내되, 말한 금액이 ④의 자리 안에 없으면 ④의 답을 보낸다. AI가 멈췄거나 꺼져 있으면 `priceFallback`: 짧은 질문은 코드가 읽은 값, 사정이 섞인 질문은 코드가 물은 것을 잘못 짚을 수 있어 금액 없이 `사정은 빼고 이름만 짧게 적어 다시 물어봐 주세요. 매뉴얼에 가격이 있는 것: …`.
  - 까닭: 사정을 코드의 낱말 규칙으로 푸는 길은 닮은 항목 시험을 세 번 떨어졌다(처음 보는 말투의 40%쯤을 보류). AI가 줄과 금액을 함께 보고 답하는 길은 독감에 폐렴 값을 답했다. 금액을 가린 이름에서 고르게만 하는 길도 새 시험지마다 틀린 값을 냈다(네 번째 48문항에서 4개). 그런데 네 시험지의 가격 질문 144개에서 두 길이 **같은 금액**을 말한 것은 모두 맞았고, 틀린 것은 서로 다른 자리였다. 그래서 둘이 같을 때만 답한다. 말을 알아듣는 일은 AI가 두 번 따로, 금액을 읽고 견주는 일은 코드가 맡는다.
  - 맞대기(`agreeOn`): ②의 항목을 먼저 아래 '고른 항목 다시 보기'와 똑같이 거른다(물은 이름이 없거나 조건 · 일이 안 맞으면 버림 — 두 번 다 같은 모델이라 함께 틀릴 수 있다). 남은 것에서 ③의 금액이 든 자리(비고 칸의 금액도)를 읽는다. 남은 여럿 가운데 일부에만 그 금액이 있으면, 그 항목만의 이름 말이 질문에 있을 때는 그것만 답하고, 질문이 말한 같은 열의 조건만 다를 때(평일 한 번 · 토요일 한 번의 `전신 냉각`)는 조건 이름을 붙여 함께 보이고, 둘 다 아니면 되묻는다. 하나만 남았어도 이름이 닮은 다른 항목(국문 · 영문 소견서)과 가를 말이 질문에 없으면 되묻는다.
  - 둘이 다를 때 할 말(`tellChoice`)은 금액 없이 이름만이다. 고른 항목을 다시 보아 몸 이름이 다르거나(`bodiesIn`) 일 · 조건 · 횟수가 어긋난 자리(`matchEvents` · `matchTimes` · `otherCount`)와 갈래(주사 · 검사 · 치료)가 다른 자리는 버린다. 물은 말과 이름이 하나도 안 겹치는 것도 버린다(흔한 말만 같은 것 포함). 남은 것이 없으면 `현재 매뉴얼에서 … 가격을 확인하지 못했습니다.`와 이름만(금액 없이) 적어 `none`. 여럿을 골랐으면 물은 말이 이름에 든 것만 남기고, 그래도 여럿이면 `ask`(`이랑` · `하고`로 둘을 물었고 이름이 다 질문에 있으면 나란히 답). 고르지 않은 항목 가운데 이름의 낱말을 나눠 가진 것이 있고, 고른 항목만의 낱말이 질문에 없으면 `ask`.
  - 같은 항목의 갈래(평일 · 토요일, 1회 · 묶음, 옛 값 · 새 값)가 남으면 질문의 이름 말로 정해질 때만 하나로 좁히고, 아니면 조건 이름을 붙여 함께 보인다. `조영제 안 넣고`처럼 아니라는 말이 붙은 말로는 좁히지 않는다.
  - AI가 아무것도 고르지 않으면 `현재 매뉴얼에서 … 가격을 확인하지 못했습니다.`
  - 맞추는 법: **물은 말이 모두 근거에 있고, 근거 이름에 묻지 않은 말이 없고, 조건 · 일이 맞을 때만** 값을 말한다. 하나라도 어긋나면 금액 없이 되묻거나 확인하지 못했다고 한다.
  - 질문 읽기(`item.ts`): 낱말마다 값 말 · 부탁 · 사람 · 움직임 말 · 셈(60분) · 조건(토요일 · 어린이) · 일(취소 · 재발급) · 항목으로 가른다. 어느 것인지 모르는 말은 항목으로 남긴다(버리면 다른 항목의 값으로 답한다). 같은 말 표(독감=인플루엔자, 엑스레이=X-ray …)로 하나로 맞춘다. 움직임 말로 이어진 앞 사정(`허리 아파서 온 분인데`)은 따로 두고, 사정의 말까지 맞는 자리가 있으면 그것을 먼저 쓴다.
  - 금액 자리(`units.ts`): 금액 열이 따로 있는 줄에서 단위 없는 숫자만 적힌 다른 칸(타수 2,000 · 적용일 2026.10.01)은 금액이 아니다. 표는 금액 칸 하나, 글은 금액이 든 마디 하나가 자리 하나다. 표 자리는 항목 칸 · 묶음 칸 · 열 이름 · 단위 · 나머지 칸 · 비고를 함께 갖고(줄의 첫 칸은 열 이름이 비고 · 참고가 아니면 풀어 적었어도 줄 이름이지 비고가 아니고, `15,000원 이하` 같은 구간이면 금액이 아니라 줄 이름이다. `2026년 1 ~ 6월`처럼 때나 횟수의 범위를 적고 그 아래가 금액인 칸은 열 이름이다), 옆으로 되풀이되는 표와 줄 가격표도 읽는다. 글의 마디는 `무엇은`을 이름으로 갖고, 스스로 말하지 않을 때만 앞 마디나 앞 문장 둘까지에서 이름을 가져온다. 한 문장에 두 항목이 있으면 그 마디만 근거다.
  - 견주기(`price.ts` `fit`): 붙은 낱말(`독감주사`)은 두 글자 넘는 조각으로 나눠 모두 있어야 한다. 이름이 제목에만 있으면 같은 제목의 다른 줄이 그 이름을 따로 갖지 않을 때만 그 줄의 것이다. 갈래(주사 · 검사 · 치료)가 다르면 이름이 같아도 다른 항목이다.
  - 빼고 물은 것(`withoutIn` · `unlike`): `조영제 없이` · `수면 안 하고` · `깔창 말고`의 앞말은 물은 이름이 아니라 **없어야 하는 말**이다. 그 말이 든 자리는 버리고(그 자리도 `조영제 없이`라고 적었으면 괜찮다), 거꾸로 자리가 `조영제 없이`인데 질문이 조영제를 넣는 것이어도 버린다. 같은 꼭지에 **똑같이 뺀 값**이 따로 적혀 있으면(`신경차단술은 12만 원이다. 초음파 없이 하면 8만 원이다`) 그 값만 물은 것이고, 보통 값은 버린다. 뺐다는 말을 코드가 다 알 수는 없으므로, 같은 이름의 다른 자리가 그 말 바로 뒤에 `없 · 안 · 미 · 빼 · 제외`를 적었으면 뺀 값이 따로 있는 것으로 보고 보통 값을 말하지 않는다. `수술 전 검사` ↔ `수술 후 검사`처럼 같은 말 뒤의 전 · 후가 다르면 다른 항목이다. 급여(보험 적용) ↔ 비급여도 짝말로 견준다. 코드가 찾을 때(`fit`)와 AI가 고른 것을 다시 볼 때(`tellChoice`) 모두 같다.
  - 이름이 닿아도 다른 줄로 보는 것: 몸 이름이 다름(목 ↔ 손목. 글이면 앞 마디에서 이어받은 몸 이름도 본다 — `손목 통깁스는 5만 원이고 반깁스는 3만 원`의 반깁스는 손목이다), 셈이 다름(`otherCount` — 한 부위 ↔ 두 부위, 13가 ↔ 23가, 한 번 ↔ 12회권), 모양이 다름(`otherShape` — 긴 ↔ 짧은, 단단한 ↔ 부드러운), 직원 값 ↔ 환자 값, 시간을 바꾸거나 취소할 때의 값 ↔ 보통 값. 종류 칸(`밴드형` · `어깨`)만 닿으면 어느 품목인지 되묻는다. `맞춤` · `일반`처럼 꾸미는 말만 남으면 그 이름을 붙여 답한다.
  - 물은 양(3시간 · 12장)이 줄 이름에 없으면, 같은 단위로 적힌 규칙(`30분마다` · `1장에` · `2시간까지`)이 있을 때만 그 규칙을 그대로 보인다. 곱하거나 더해서 새 금액을 만들지 않는다.
  - `받지 않는다` · `무료`도 값이다. 다만 조건이 붙은 문장(`산재 환자에게는 받지 않는다`)은 값 뒤에 함께 보인다.
  - `한 번에 얼마고 12번 끊으면 얼마`처럼 둘째 물음에 항목 말이 없으면 앞 항목을 이어받는다. 이어받은 물음의 값을 못 찾으면 AI에게 넘긴다.
  - 맞은 자리가 여럿이면 조건을 붙여 6개까지 함께 보이고, 넘거나 종류가 갈리면 `ask`. 맞은 자리가 없고 묻지 않은 말이 남는 것만 있으면 `ask`, 그것도 없으면 `none`.
  - 가격을 묻지 않은 질문의 답에 금액이 있으면 그 금액 줄에 물은 말이 하나는 있어야 한다.
  - 표 줄은 금액 칸을 코드가 읽어 그대로 적고(비고 칸도 함께), 문장은 고쳐 쓰지 않고 따옴표로 보인다.
- 짝말 검사(`item.ts` `otherSide`): 질문에 든 짝말이 AI가 기댄 문장에 없고 그 짝의 다른 쪽이 있으면 `check`.
- 작은 모델이 `오후 7시 40分`처럼 중국 · 일본 글자를 섞는 일이 있다. 한자 · 가나 · 키릴 · 태국 · 아랍 글자가 답에 있는데 질문에도 뽑힌 꼭지에도 없으면(`foreignLetters`) 뒤집힌 답처럼 원문으로 바꾼다.
- 뒤집힘 검사는 답에서 `없으면 · 않으면 · 없이 · 안 내리면` 같은 조건을 빼고 '안 · 못 · 않 · 없'을 찾는다. `동안`의 안은 세지 않는다.
- 엔진 차례: 시작 → `ai.ready()` → `store.next(false)`로 ver 얻음 → 꼭지 모두 받음 → 되풀이 {`next(true)` → 질문 있으면 답 → 없고 todo > 0이면 8개 값 만들기 → 아니면 3초 쉼}. 답하거나 값을 만드는 동안 10초마다 `next(false)`. `store`가 `E-MEDIAI-LOGIN`으로 실패하면 `no-login`, 그 밖의 실패는 `no-net`으로 보이고 5초마다 다시 해 본다. 답이나 찾기 값이 모양 문제로 거절되면(SQL 22023) 다시 보내도 같으므로 저장 함수가 보낸 것으로 쳐서 같은 것을 되풀이하지 않는다(물은 사람에게는 AC-13005.5 길로 원문이 보인다). 인터넷이 끊긴 것은 다시 보낸다. ver가 바뀌면 꼭지를 다시 받는다. 오류는 종류만 화면에 준다. Ollama가 답하지 않으면 `next`를 부르지 않는다(살아 있음으로 보이지 않게).

## 6. 저장 함수 (`lib/storage/mediai.ts`)
`MediaiError(code)` 하나로 바꾼다. 번호: `E-MEDIAI-ASK` `E-MEDIAI-LIMIT` `E-MEDIAI-READ` `E-MEDIAI-SAVE` `E-MEDIAI-LOGIN`(글은 requirements '화면 글자', `lib/errors.ts` · `types/errors.ts`).
```ts
ask(text, fromTitle = false): Promise<{ id: string; ahead: number }>  // 자주 묻는 것(관리자가 넣은 제목)은 개인정보 모양을 보지 않는다
readMine(id): Promise<Mine | null>
dropQuestion(id): Promise<void>
leaveQuestion(id): Promise<void>
isOn(): Promise<boolean>
topTitles(): Promise<TopTitle[]>
listSections(): Promise<Section[]>   // 안 빠진 꼭지 모두(메뉴얼 · ord 차례), 1,000줄씩 range, 메뉴얼 이름 붙임
listDocs(): Promise<DocRow[]>
putDoc(name, sections: readonly SectionDraft[], replaceId: string | null): Promise<void>
dropDoc(id): Promise<void>
listLeft(): Promise<LeftRow[]>
writeAnswer(id, title, text): Promise<void>
closeLeft(id): Promise<void>
listNotes(): Promise<NoteRow[]>
saveNote(id, text): Promise<void>
computerStore(): ComputerStore       // next · answer · index(모든 쪽) · setVecs
```
받은 값은 모양을 검사하고 틀리면 버리거나 실패로 본다. Supabase 오류 글은 옮기지 않는다.

## 7. 화면
- `MediaiScreen({ isAdmin })`: 머리 줄(제목 · 안 메뉴 · 켜짐 글) + `AskView` | `BookView`. 쪽 폭 · 색 · 글꼴은 시안을 토큰(`globals.css`, `components/ui/classes.ts`)으로 옮긴다. 본문이 화면 높이를 채운다(시안처럼 세 칸이 저마다 밀림).
- `AskView`: 상태는 `useAsk`. 원문은 `listSections()`를 처음 필요할 때 받아 둔다(꺼졌을 때 찾기 · 근거 보이기). 근거 id가 받아 둔 목록에 없거나, 꺼졌을 때 찾기를 하는데 받은 지 5분이 넘었으면 한 번 다시 받는다. 꺼졌을 때 가격 질문은 짧은 질문(`isPlainAsk`)이면 `priceAnswer`, 아니거나 없으면 `priceFallback`을 화면에서 불러 켜져 있을 때와 같은 모양으로 보인다.
- 원문 칸은 근거 꼭지와 **같은 메뉴얼에서 이어진 같은 제목 꼭지**를 이어 붙여 보인다(500자로 잘린 것을 한 글로).
- 근거 칠하기: `quotes`가 본문에 그대로 있는 자리만 `<mark>`. HTML로 풀지 않는다.
- `BookView`: 두 표와 창 넷(넣기/바꾸기 · 빼기 · 답 적기 · 고치기). 창은 `components/library/dialogBits` 같은 지금 부품 모양.
- `/mediai/computer`: `(mediai)` 라우트 묶음(앱 틀 없음), `guardPage('/admin')`. `ComputerWindow`가 `startEngine`을 돌린다. `navigator.locks`의 같은 이름을 새 창이 `steal: true`로 넘겨받는다. 잠금을 빼앗긴 창은 엔진을 멈추고 '다른 창에서 켜졌어요'를 보이며 다시 빼앗지 않고 하루 한 번 새로 고침도 하지 않는다(AC-13004.9, 이 모습은 엔진 상태가 아니라 창이 갖는다). 앱 틀이 없으니 뿌리 요소에 `app-ui`를 준다. 다른 의원을 보는 중이면 페이지가 `/dashboard`로 보낸다. 켠 지 24시간이 넘으면 엔진이 `next(true)`로 물어 빈손으로 돌아온 바로 그때 `location.reload()`(AC-13004.8). 엔진은 손에 든 질문이 없을 때만 `next(true)`를 부르므로 가져온 질문을 잃지 않는다.
- CSP: `buildCsp(…, { ollama: true })`가 `connect-src`에 `http://127.0.0.1:11434`를 더하고 `next.config.ts`가 `/mediai/computer`에만 건다.

## 8. 탭
`MEDIAI_TAB = { label: 'MediAi', path: '/mediai', href: '/mediai', ready: true, primary: false }`. `OWNER_TABS` = 주요 · 일정 · MediAi · ERP 마감 · 공지사항. `TAB_ACCESS_MENU`에서 ERP 마감 바로 앞(카톡알림 다음). `VIEW_HIDDEN_TABS` 끝에 `/mediai`. 데스크 주소 밖.

## 9. AI 컴퓨터 켜기 (`tools/mediai-pc/`)
`AI컴퓨터-켜기.cmd` → `start.ps1`: (1) Ollama가 없으면 안내하고 멈춤 (2) 사용자 환경 변수 `OLLAMA_ORIGINS`에 `https://seoseungkwanapp.vercel.app`만 더함(있던 값 보존) (2-1) `LLAMA_ARG_CACHE_RAM`이 사용자 값에도 컴퓨터 전체 값에도 없으면 `0`으로 적음(Ollama가 질문마다 앞 글 기억을 8GB까지 쌓아 16GB 컴퓨터가 느려지는 것을 막음, 2026-12-13 정확도 시험에서 찾음) (3) 둘 가운데 하나라도 새로 적었거나, 떠 있는 Ollama가 우리 사이트를 403으로 막으면 Ollama 다시 켬(한 번) (4) 모델 둘이 없으면 `ollama pull` (5) 시작 프로그램 · 바탕화면에 바로 가기 `MediAi 켜기` (6) 엣지 창 열기: 따로 둔 자리(`%LOCALAPPDATA%\MediAi\browser`) + `--app=…/mediai/computer` + 뒤에 있어도 느려지지 않게 하는 스위치 셋. 관리자 권한을 쓰지 않는다. 로그인이 끝나면 앱은 늘 대시보드로 가므로, 로그인한 뒤 `MediAi 켜기`를 한 번 더 누르라고 켜기 파일과 README가 알린다. `.cmd`는 CRLF, 한글이 든 `.ps1`은 BOM 있는 UTF-8(`mediai-pc.test.ts`가 바이트로 본다). 처음 한 번 그 창에서 사람이 구글 로그인을 하고, 브라우저가 묻는 이 기기 연결을 허용한다(대신 누르거나 보안 기능을 끄지 않는다).

## 10. ADR-079
`docs/ADR.md`에 명세와 함께 더했다.

## 11. 새 PC에서 답변 모델 바꾸기 (2026-12-17)
사용자 요청: “어차피 나중에 pc바꿀거니까 좋게만들어줘”. 기존 로컬 AI 실행을 확장한다. 새 화면 · 외부 AI 연결 · DB 변경 · 큰 모델 자동 설치는 포함하지 않는다.

- `lib/mediai/config.ts`: 순수 함수로 `{ model, profile }`만 검사한다. 모델 이름은 120자 이내의 제한된 ASCII이고 URL · 경로 우회 · cloud 표기는 받지 않는다. 비어 있는 주소 조각은 기존 기본값, 설정이 있는데 깨졌으면 실패다. 기본값으로 조용히 바꾸지 않는다.
- `standard`: 기존 context 4096 · 출력 300토큰. `quality`: context 8192 · 출력 768토큰. 온도 0, JSON 답 모양, 기존 근거 · 금액 검사를 유지한다. 큰 모델의 실제 정확도와 속도는 별도 비교 시험 결과로 판단한다. 자료를 더 많이 공급하는 검색 변경은 하지 않는다.
- 켜기 파일이 `%LOCALAPPDATA%\MediAi\settings.json`에 모델 이름과 profile 두 값만 보관한다. 선택 인자는 저장값을 덮고, 인자가 없으면 저장값을 이어받는다. 검사와 모델 확인이 성공해야 저장한다. 기존 바로 가기와 시작 프로그램도 같은 파일을 읽는다.
- 창 주소 `#model=…&profile=…`는 HTTP 요청에 실리지 않는다. `ComputerWindow`는 창을 열 때 한 번만 읽어 `ollama(undefined, runtime)`에 준다. 질문을 처리하다 설정이 바뀌지 않으며, 하루 한 번 새로 고칠 때도 주소가 그대로다. 브라우저 저장소 예외는 추가하지 않는다.
- `ollama.ts`는 질문 · 메뉴얼을 싣기 전에 `/api/tags`와 `/api/show`로 답변 모델 · 찾기 모델의 로컬 실행과 기능을 확인한다. `bge-m3`는 고정한다. 따라서 답변 모델을 바꿔도 1024차원 검색 색인에 영향을 주지 않는다. 이미 올라온 답변 모델이 있어도 찾기 모델 확인을 생략하지 않는다. 리디렉션은 거부한다.
- 잘린 답(`done_reason: length`)이나 끝나지 않은 답(`done: false`)은 거절한다. chat의 `truncate: false` · `shift: false`, embed의 `truncate: false`로 입력 초과 때 앞 글을 버리지 않도록 요청한다. 예열 뒤 `/api/ps`에서 실제 모델 digest와 문맥 길이를 다시 확인한다. 이 API를 지원하는 최신 Ollama를 사용한다. 지원하는 모델은 생각 모드를 끄며, 과거 Ollama가 선택적 thinking 설명을 주지 않으면 기존 `think: false` 동작과 호환한다. 기존 대기 한도는 늘리지 않는다.
- 정확도 시험은 `--model` · `--profile`로 같은 설정을 색인 · 답변에 전달한다. 각 결과에 설정을 기록하고, 이어 쓸 때 다른 설정이나 설정 없는 기존 결과와 섞지 않는다. 예제 자료만 사용하며 이 변경으로 실제 모델 정확도가 높아졌다고 주장하지 않는다.

API 근거: [Ollama 모델 설명](https://docs.ollama.com/api-reference/show-model-details), [thinking 제어](https://docs.ollama.com/capabilities/thinking), [공식 OpenAPI](https://github.com/ollama/ollama/blob/main/docs/openapi.yaml). 2026-12-17 확인.
