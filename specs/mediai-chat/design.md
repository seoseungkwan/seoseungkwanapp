# 설계: MediAi 대화로 묻기 (mediai-chat)

## 1. 지금 구조와 한계 (2026-12-17 진단)

### 1-1. 지금 흐름
```
화면(useAsk) ─ 질문 하나 ─┬─ 인사 → 다섯 숫자(readNumbers) → 처방별 상병(readDx) → 통계 89개(readStats)   ← 코드가 정해 둔 글 모양을 읽음
                          │      읽히면 화면에서 바로 답(AI 안 거침)
                          └─ 못 읽으면 서버 질문 표 → AI 컴퓨터(answerOne: 찾기 → 로컬 AI 답 → 검사) → 답
```
- 질문마다 따로다. 앞 질문 · 앞 답을 어디에도 들고 있지 않다(`Talk`는 지금 질문 하나).
- '무엇을 물었는지'는 손으로 짠 글 모양(정규식)이 정한다: `stats/read.ts` 863줄 · `stats/words.ts` 614줄 · `numbers/read.ts`. 정확하지만 적어 둔 모양 밖의 말은 모두 메뉴얼 찾기로 떨어진다.
- 로컬 AI는 메뉴얼 답 만들기 안에서만 쓴다(답 · 같은 일인지 되묻기 · 가격 항목 고르기). 어느 기능을 쓸지는 AI가 고르지 않는다.
- 계산 길이 없다. 지시 글 6번이 'AI는 계산하지 말고 규칙만 알린다'라서, `진단서 3장`은 규칙만 답하거나 가격을 못 찾는다.

### 1-2. 잰 것 (이 컨테이너 CPU 4코어 · `qwen3.5:4b` · Ollama 0.40.23 · 커밋 `c48ec660`)
- 기존 시험지 A(20문항, 실제 AI): 가운데 13초 · 가장 긴 44.6초. 사정이 섞인 가격 질문 둘(`도수 당일취소하면 돈 받나요`, `체외충격파 한번에 얼마예요? 5번 끊으면요?`)은 답이 메뉴얼에 있는데 '가격을 확인하지 못했습니다'로 끝났다.
- 대화 시험지(`eval-set.json`, 관리자로 물음) 바꾸기 전: 한 질문 40개 정답 32 · 오답 1 · 보류 7. 대화 12개 35차례 정답 16 · 오답 10 · 보류 9이고, 대화 첫 차례를 뺀 이어 묻기 23차례는 정답 5 · 오답 9 · 보류 9다. AI 컴퓨터로 간 53차례 가운데 15.9초 · 가장 긴 40.6초(로컬 AI를 부른 46차례는 가운데 16.15초). 날 답은 `before.json`, 판정과 오답 까닭은 `accuracy.md` 1절.
- 드러난 것:
  - 이어 묻기는 메뉴얼 찾기로 가서 엉뚱한 꼭지로 답한다(`재진은?` → 환자 확인, `다라는?` → 주차, `신환도` → 신분증, `어제`(되물은 뒤) → 반차). 숫자로 되물을 길이 없어 오답이 된다.
  - 숫자 말 일상 표현 둘(`어제 사람 많았어?` · `어제 손님 많았나`)과 초성(`ㅇㅈ 신환`)을 못 읽는다(`오늘 몇명 왔어` · `어제 매출 얼마 찍혔어`는 이미 읽는다).
  - 통계 읽기가 메뉴얼 질문을 가로챈다: `충격파 며칠 간격으로 해` → 통계 c41(같은 치료 사이 며칠), `한 부위에 최대 몇번?` → 통계 고르기 되묻기. 원장에게는 둘 다 '이 통계는 아직 관리자만…'으로 보여 메뉴얼 답을 못 받는다.
  - (잘못이 아닌 것) `신환 몇명이야`는 관리자에게 통계 c18(날짜 없으면 지난달, `specs/mediai-stats` AC-13502.2)이고 `신환 몇명왔어` · `매출 얼마야`는 '언제' 되묻기다(AC-13501.5). 둘 다 승인된 동작이라 이번에 바꾸지 않는다.
  - 셈만 있는 글(`3만5천원 곱하기 12`)은 메뉴얼 찾기로 40초를 쓰고 원문만 보였다. 메뉴얼 금액 계산 셋은 모두 되묻기 · 없어요로 보류.

### 1-3. 한계 정리
| 바람 | 지금 | 까닭 |
|---|---|---|
| ① 짧은 말 · 오타 · 일상 표현 | 숫자 말 오타 몇 개만 고침, 통계 읽기가 메뉴얼 질문 일부를 가로챔 | 글 모양 밖은 못 읽음. AI는 알아듣기에 안 씀 |
| ② 이어 묻기 | 안 됨 | 대화 상태가 없음 |
| ③ 기능 부르기 | 코드 차례로만 나눔, 계산 없음 | AI가 기능을 고르지 않음 |
| ④ 근거 · 출처 | 있음(메뉴얼 원문 · 통계 이름 · 기간) | 알아들은 말이 바뀌었을 때 알리는 줄이 없음 |
| ⑤ 모르면 솔직히 · 되묻기 | 있음(없어요 · 가격 되묻기 · 날짜 되묻기) | 되물은 뒤 짧게 답하면(`어제`) 이어지지 않음 |
| 모델 바꾸기 | 켜기 파일에서 모델 · quality(`specs/mediai` 11절) | 바꾼 모델이 나은지 잴 시험이 한 질문짜리뿐 |

## 2. 바꾼 구조
```
화면(useAsk → planTurn)
 0. 개인정보 검사(지금 그대로)
 1. 셈만 있는 글 → calc.plainCalc (코드)                                      REQ-13905
 2. 초성 때 바꾸기(follow.spellTimes, 숫자 말이 함께 있을 때만: ㅇㅈ 매출 → 어제 매출)   AC-13903.2
 3. 지금 읽기 코드(인사 · 숫자 · 상병 · 통계, 일상 말 · 규칙 질문을 바로잡음) — 답이면 끝   REQ-13903
 4. 앞 대화가 있고 3이 못 읽었거나 '언제' · '어느 병원' 되묻기를 줬으면 → follow.followUp
      만든 글이 있으면 그 글을 3으로 읽음(매출은 → 어제 매출), 없으면 3의 되묻기(있으면)   REQ-13902
 5. 나머지 → 서버 질문 표(질문 + 메뉴얼 · 가격 차례의 '알아들은 질문' 셋까지) → AI 컴퓨터   REQ-13904
      AI 컴퓨터 answerJob: understand(로컬 AI, 정해 둔 모양)
        numbers → route(바꾼 질문 글만) → 화면이 3으로 읽음(숫자 · 되묻기는 화면 코드)
        manual  → answerOne(바꾼 질문) + 알아들은 말
        calc    → calcOne: 코드가 개수 → 그 개수 값이 적혀 있으면 가격 답 → 아니면 로컬 AI 나눔 → 검사 → 따로 낱개 목록 → 같을 때만 값
        ask     → 정해 둔 '무엇을' 되묻기 / other → 정해 둔 글 (둘 다 답 종류 ask)
```
- 숫자 · 통계 · 상병 · 가격은 늘 지금 코드가 셈한다. AI가 고르는 것은 '어느 길' · '온전한 질문 글' · 계산의 나눔뿐이고, 나눔은 두 번 따로 맞아야 쓴다.
- 1~4는 AI 컴퓨터가 꺼져 있어도 되고 서버로 가지 않는다. 지금 바로 답하던 질문은 1 · 2를 거쳐도 3에서 그대로 바로 답한다(AC-13902.9).

## 3. 대화 상태 (`src/lib/mediai/chat/types.ts`)
```ts
/** 다음 질문을 이을 때 쓰는 앞 질문의 뼈대. 글은 모두 '알아들은 온전한 질문'이다 */
export type Frame =
  | { kind: 'numbers' | 'stats'; text: string }
  | { kind: 'dx'; word: string }
  | { kind: 'price'; item: string; text: string }   // 가격 질문. item은 질문 글에서 가격 말 앞의 말
  | { kind: 'manual'; text: string }
  | { kind: 'pending'; why: 'when' | 'which'; text: string } // 화면 코드가 되물은 숫자 질문
export type Turn = { said: string; heard: string | null; frame: Frame | null }
export const KEEP_TURNS = 6
export const CONTEXT_MAX = 600 // 보내는 앞 대화 글 합
export const CONTEXT_TURNS = 3
/** 서버로 보내도 되는 앞 대화: 메뉴얼 · 가격 차례의 글만(이미 정한 것 5) */
export const SENDABLE: ReadonlySet<Frame['kind']> = new Set(['manual', 'price'])
```
- `useAsk`가 `Turn[]`을 ref로 들고, 화면용 `Talk[]`(지금 `Talk` + `heard` · `choices`)를 state로 든다. 저장소 · 서버에 쓰지 않는다(AC-13901.4는 `src/guardrails.test.ts` 모양의 시험: `components/mediai`에 `localStorage` · `sessionStorage` · `indexedDB`가 없음).

## 4. 코드가 알아듣기
### 4-1. 잇기 (`src/lib/mediai/chat/follow.ts`, 순수 함수)
```ts
export function followUp(said: string, last: Frame | null, known: Known): { text: string; kind: 'read' | 'server' } | null
export function priceItem(question: string): string | null // `도수 40분 얼마` → `도수 40분`
```
- 이어 묻기 모양: 앞뒤의 `그럼` · `그러면` · `그건` · `그거` · `거기서`, 끝의 `은?` · `는?` · `도` · `도요?` · `알려줘` · `이면?` · `면?` · `받으면?` · `하면?`을 걷어낸 뒤 남은 말이 한 종류(때 · 병원 · 숫자 이름 · 처방 · 가격 항목 · 횟수)뿐일 때만 잇는다. 아니면 `null`(AC-13902.8 · 13902.9).
- 때: `numbers/days.ts` `findDays`로 새 때를 찾고, 앞 글에서 `findDays`가 짚은 때 글을 새 때 글로 바꾼다(앞 글에 때가 없으면 앞에 붙인다).
- 병원: `numbers/read.ts` `wholeNames` · `fits`로 찾고 앞 글의 병원 이름을 바꾸거나 앞에 붙인다(`도`면 `이랑`으로 잇는다).
- 숫자 이름: `numbers/read.ts`의 숫자 말 목록(`WHATS`)을 내보내 쓰고, `은/는`이면 바꾸고 `도`면 더한다(numbers만).
- 처방: `readDx(\`${말} 상병 뭐 있어야 해\`)`가 읽히면 그 글.
- 가격 항목: 앞이 `price`이고 남은 말이 이름이면 `${말} 얼마`(kind `server`). 남은 말에 개수(`N회` · `N번` · `N장` · `두 곳`)가 들면 앞 항목에 붙인다: 횟수만(`5번 받으면?`)이면 `${앞 item} ${횟수} 받으면 얼마`(→ AI 컴퓨터 calc, AC-13905.4), 개수 + 이름(`10회 묶음은?`)이면 `${앞 item} ${남은 말} 얼마`(→ 그 개수 값이 적힌 줄이면 가격 답, AC-13905.2). `두 곳이면?`은 걷은 뒤 `두 곳`만 남아 횟수만이다(`초음파 두 곳 받으면 얼마` → calcOne 1단계가 `두 곳` 값이 적힌 줄을 찾아 가격 답). 모두 kind `server`. `priceItem`은 `얼마` · `가격` · `비용` · `값`(+ `예요` · `이에요` · `야` · `?`)으로 끝나는 질문에서 그 말 앞을 돌려준다(답 글은 보지 않는다).
- 되물은 질문(`pending`): 때(why `when`)나 병원(why `which`)이면 앞 질문 글 앞에 붙인다.
- 초성 때(AC-13903.2): `ㅇㅈ`→`어제`, `ㅇㄴ`→`오늘`, `ㄱㅈ`→`그저께`, `ㅈㄴㄷ`→`지난달`은 숫자 말이 함께 있을 때만 바꾼다(follow.ts `spellTimes`의 작은 표). `planTurn`이 읽기 코드보다 먼저 부른다(앞 대화가 없어도). 읽기 코드는 초성 낱말을 군말로 건너뛰고 날짜 없는 매출에 '언제' 되묻기를 주므로(`numbers/read.ts` 442 · 462줄) 읽은 뒤에 바꾸면 늦다.
- 이어 묻기 모양(`looksFollow`, AC-13904.7): `그럼` · `그러면` · `그건` · `그거` · `거기서`로 시작하거나, 끝말(`은?` · `는?` · `도?` · `도요?` · `이면?` · `면?` · `받으면?` · `하면?`)로 끝나고 걷은 말이 두 마디 이하. AI 컴퓨터가 답하지 못할 때 어느 글을 보일지만 가른다.
- kind `read`로 만든 글은 지금 읽기 코드로 다시 읽는다. 읽히지 않으면 `null`.

### 4-2. 읽기 코드 바로잡기 (`numbers/read.ts` · `stats/read.ts`)
- 일상 숫자 말(AC-13903.1): `사람 많았` · `손님 많았`을 내원으로 읽게 `numbers/read.ts`의 말 목록에 더한다(이미 읽는 `몇명 왔` · `찍혔`은 시험만 더한다).
- 규칙 질문(AC-13903.4): `stats/read.ts`에 이미 있는 '메뉴얼 질문 말' 목록에 `간격으로 (해|하나|해요|돼)` · `최대 몇 ?(번|회)` · `몇 ?(번|회)까지 (해|돼|가능)`을 더한다. 지금 통계 시험이 통계로 기대하는 글(`같은 치료 며칠 간격으로 받아` · `치료 몇 번까지 받아` · `충격파 몇 회까지 하고 끝나` 등, `fixtures/common.ts`)은 이 말에 걸리지 않고, 메뉴얼로 기대하는 글(`충격파 며칠 간격으로 받으라고 해` · `도수 보험 몇 번까지 돼요`)과 같은 쪽이다.
- 오타 + 누적(AC-13903.5): `readMended`는 고쳐 읽은 결과가 통계일 때만 쓰고 되묻는 글은 버려서, `누적 신한 몇 명`이 통계가 아닌 것(null)이 되어 AI 컴퓨터로 간다. 처음 읽기가 null이고 고쳐 읽은 글이 카드를 고른 뒤 남은 말 없이 누적 되묻기(`WHEN`)에 닿았으면 그 되묻기를 돌려준다(원장은 `readStats`가 관리자만 글로 바꾼다). 다른 정해 둔 글은 지금처럼 고쳐 읽기에서 쓰지 않는다.
- 누적 + 견주는 말 · 달마다(AC-13903.6): `answer`의 누적 되묻기 조건(`days === null && found.has('누적') && period === 'view'`)에 견주는 말을 읽지 않았고(`cmp`가 `yoy`가 아니고 `than`이 비었음: `작년보다`는 `cmp: 'yoy'`, `지난달보다`는 `than`에 지난달이 들어옴) `달마다`를 읽지 않았을 때(`found.has('달마다')`가 아님)를 더한다. `달마다`의 12달은 이 조건 뒤(같은 함수의 기간 정하기)에서 정해지므로 `recent`로는 볼 수 없다. 그러면 AC-13502.4의 기본 기간(올해 · 이번 달)과 `달마다`의 최근 12달이 그대로 쓰인다.
- `1월 1일부터 ~까지`(AC-13903.7): `LOWER`의 `(연초|1월 1일)부터 → 올해` 바꾸기가 뒤의 끝 날짜를 보지 않는다. `부터` 바로 뒤에 숫자 날짜(`\s?\d`)가 오면 바꾸지 않아 `days.ts`가 적은 기간을 읽게 한다(3ab15523의 `11월 1일부터 11월 30일까지`와 같은 길). `지금` · `오늘` · `어제` · `현재`까지는 지금처럼 올해다.
- 이 셋은 다른 창(도우미 일)이 3ab15523을 검토하다 찾아 넘겨준 것이고, 지금 코드로 다시 돌려 모두 그대로 생기는 것을 확인했다(2026-12-17).
- 89개 통계 · 다섯 숫자의 기존 시험(3ab15523의 누적 시험 포함)은 그대로 통과해야 한다.

## 5. AI 컴퓨터가 알아듣기
### 5-1. 질문 표 (SQL 파일 하나 `supabase/migrations/20261218090000_mediai_chat.sql`)
```sql
alter table public.mediai_questions
  add column if not exists context text not null default '' check (char_length(context) <= 600),
  add column if not exists heard text not null default '' check (char_length(heard) <= 300);
alter table public.mediai_questions drop constraint if exists mediai_questions_kind_check;
alter table public.mediai_questions add constraint mediai_questions_kind_check check (kind in ('answer', 'none', 'check', 'ask', 'route'));

-- 매개변수가 바뀌는 둘: 옛 판을 지우고 새로 만든 뒤 권한을 처음부터 준다(PGRST203 · PUBLIC EXECUTE 막기, AC-13909.4)
-- 두 번 돌려도 그대로다: 옛 판은 drop if exists, 새 판은 create or replace
drop function if exists public.mediai_ask(text);
create or replace function public.mediai_ask(p_text text, p_context text default '') …   -- context: 줄마다 mediai_words와 같은 주민번호 검사, 600자
drop function if exists public.mediai_answer(uuid, text, text, jsonb);
create or replace function public.mediai_answer(p_id uuid, p_kind text, p_answer text, p_cites jsonb, p_heard text default '') …
revoke all on function public.mediai_ask(text, text) from public, anon, authenticated;
grant execute on function public.mediai_ask(text, text) to authenticated;
revoke all on function public.mediai_answer(uuid, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.mediai_answer(uuid, text, text, jsonb, text) to authenticated;

-- 매개변수가 그대로인 다섯: create or replace(권한은 앞 파일 그대로 이어진다)
-- mediai_tidy   : 5분 지난 줄에서 text · answer와 함께 context · heard도 비운다
-- mediai_drop   : 거둘 때 text와 함께 context도 비운다
-- mediai_leave  : 남길 때 answer와 함께 heard도 비운다
-- mediai_next   : 잡은 질문에 context를 함께 준다
-- mediai_my     : 답에 heard를 싣는다
-- (mediai_ask 안에서 앞 질문을 거둘 때 · mediai_answer가 답을 적을 때도 text와 함께 context를 비운다)
```
- 지우는 때(AC-13909.2): `context`는 질문 글(`text`)과 같은 때 비운다 — 답할 때(`mediai_answer`) · 거둘 때(`mediai_drop`) · 새로 물어 앞 질문이 거둬질 때(`mediai_ask`) · 5분 지나 비울 때(`mediai_tidy`). `heard`는 답 글(`answer`)과 같은 때 비운다 — 5분 지나 비울 때(`mediai_tidy`) · 담당자에게 남길 때(`mediai_leave`). 남긴 질문 묶음을 닫는 `mediai_close_group`은 이미 비운 줄만 만나므로 바꾸지 않는다.
- `route`일 때 `answer`는 바꾼 질문(300자까지)이고 `cites`는 빈 목록이다. `mediai_top`(자주 묻는 것)은 지금처럼 `answer`만 센다.
- 권한은 지금 함수와 같다(질문한 사람만 자기 줄, AI 컴퓨터 = 관리자만 next · answer). 표 권한은 바꾸지 않는다(함수로만 쓴다). RLS 시험(`supabase/mediai-chat.rls.test.ts`)은 지금 `supabase/mediai.rls.test.ts`처럼 PGlite로 이 컨테이너에서 돈다: 앞 migration 모두 → 이 파일 → 이 파일 한 번 더. 본다: `mediai_ask` · `mediai_answer`가 판 하나씩만 있다(`pg_proc`), anon · public에 EXECUTE가 없다(`has_function_privilege`), 원장은 next · answer를 못 부르고 context를 못 읽는다, heard는 질문한 사람만 받는다, 길이 · 답 종류 제약, context · heard를 비우는 여섯 때. SQL 글 시험(`src/mediai-chat-sql.test.ts`)은 drop · revoke · grant 줄이 있는지만 가볍게 본다.
- `lib/storage/mediai.ts`: `ask(question, isTop, context: readonly string[])`(줄바꿈으로 이어 붙임), `readMine`의 verdict에 `heard`(없으면 `''`로 읽는다: 옛 응답 · 체험판 팩 `src/lib/demo/packs/office/mediai.ts`는 heard를 주지 않음), `computerStore.next()`의 question에 `context: string[]`, `answer(id, verdict)`가 `heard`를 보낸다.

### 5-2. 알아듣기 (`src/lib/mediai/chat/understand.ts`, AI 컴퓨터에서)
```ts
export type Understood = { tool: 'manual' | 'numbers' | 'calc' | 'ask' | 'other'; question: string; missing: 'when' | 'which-hospital' | 'what' | null }
export function understandMessages(text: string, context: readonly string[]): ChatMessage[]
export function readUnderstood(raw: string, text: string, context: readonly string[]): Understood | null
export function partsMessages(question: string, picked: readonly IndexedSection[]): ChatMessage[] // 계산 나눔
export function unitsMessages(question: string, count: number, picked: readonly IndexedSection[]): ChatMessage[] // 따로 낱개 목록
```
- 지시 글: 병원 직원의 짧은 말을 앞 질문들과 이어 '한 문장의 온전한 질문'으로 바꾸고 길을 고른다. 보기 대화는 병원과 상관없는 캠핑장으로만 든다(지금 지시 글과 같은 까닭). 앞 대화는 `<앞 질문>` 안에 자료로만 준다. 글을 넣을 때는 `prompt.ts`의 `plain`(꺾쇠 바꾸기)을 내보내 같이 쓴다.
- 답 모양은 `ollama.ts` SHAPES에 `understand`(tool enum) · `parts` · `units`(JSON schema)를 더한다. `readUnderstood`는 AC-13904.5 검사(300자 · `privacyProblem` · 친 글과 앞 대화에 없는 숫자 금지)를 하고, 어기면 `null` → 친 글로 manual.
- 길마다 돌려주는 답:
  - `numbers`: 바꾼 글을 `route`로(`missing`이 `when` · `which-hospital`이어도). AI 컴퓨터는 병원 자료를 읽지 않으므로 관리자 컴퓨터가 원장의 질문에 다른 병원 숫자를 읽는 일이 없다. 되묻기는 화면의 읽기 코드가 지금 글로 한다.
  - `ask`(`missing` `what`) · `other`: 정해 둔 글(requirements '화면 글자')을 답 종류 `ask`로. AI가 쓴 글은 쓰지 않는다. 화면은 지금처럼 `ask` 답의 글만 보이므로 단추 · 남기기가 없다.

### 5-3. 계산 (`src/lib/mediai/chat/calc.ts` 코드, `engine.ts` calcOne)
```ts
export type Part = { count: number; amount: number; shown: string } // shown은 근거 문장에 적힌 금액 모양
export type Calc = { shown: string; value: number; line: string | null }
export function plainCalc(text: string, today: string): Calc | null        // 숫자 · 셈 말만 있는 글(날짜로 읽히면 null)
export function countIn(question: string): { n: number; unit: string } | null // 질문의 세는 개수 하나(item.ts measuresIn 가운데 회 · 장 · 부위 · 개 · 통 · 쌍 · 켤레 · 명만, 분 · 시간 · 개월 · 일 · 주는 뺌). `도수 60분 3번` → 3회. 세는 개수가 둘 이상이면 null
export function pricedFor(count: { n: number; unit: string }, lines: readonly string[]): boolean // 근거 줄에 바로 그 개수의 값이 적혔나(범위 아님)
export function checkParts(raw: unknown, picked: readonly IndexedSection[], question: string, today: string): { section: IndexedSection; quotes: string[]; parts: Part[] } | null // AC-13905.2 ①~⑤. 원문이 모두 든 꼭지 하나(picked 가운데 처음 찾은 곳, 두 꼭지에 걸치면 null)와 그 꼭지의 이어진 원문 문장
export function withoutCount(question: string): string // `countUp`을 거친 뒤 countIn의 개수 말과 거기 붙은 끝말(`이면` · `면` · `에` · `씩` · `을` · `를` · `은` · `는` · `이랑`)을 뺀 글. `도수 3번이면 얼마야` · `도수 세 번이면 얼마야` → `도수 얼마야`, `도수 60분 3번 받으면 얼마` → `도수 60분 받으면 얼마`. 1단계와 ⑤가 함께 씀
// price.ts에 더해 내보냄(TASK-1): 질문의 가격 줄. `find`의 exact(없으면 close) 가운데 서로 다른 줄(표 줄 · 문장, `Priced.quotes[0]`)을 센다.
// `진단서 떼면 얼마` 1(2만 · 1천이 한 문장) · `도수 얼마야` 2(40분 줄 · 60분 줄) · `도수 60분 받으면 얼마` 1 · `차트 사본 얼마` 0. 둘 이상이면 계산하지 않고 askAgain 글
export function pricedKinds(question: string, sections: readonly IndexedSection[]): { units: Priced[]; lines: string[] }
export const ownSubject = (line: string): boolean => STARTS.test(line) // 제 주어(…은 · …는)가 있는 문장인가
export function agree(parts: readonly Part[], units: unknown, line: string, count: number): boolean           // AC-13905.3
export function showCalc(line: string, parts: readonly Part[]): Calc        // AC-13905.5
```
- 수 읽기는 `price.ts` `amountsIn`과 같은 뜻(`3만5천` · `2만 원` · `1,000`). 셈 말: `+ - × ÷ * / x`, `더하기 · 빼기 · 곱하기 · 나누기`, 괄호. 정수만, 나눗셈은 버림, 0으로 나누면 `null`. 식 길이 120자 · 수 8개까지. `numbers/days.ts` `findDays`가 날짜를 찾는 글(`12/3` · `12.3` · `2026-12-03`)은 셈이 아니다.
- calcOne(AI 컴퓨터, 로컬 AI 부르기 둘):
  1. `countIn(question)`이 없으면 계산하지 않고 answerOne. 물은 항목(`askedItem`)의 가격 줄(`price.ts`가 읽는 표 줄 · 문장)에 바로 그 개수의 값이 적혀 있으면(`pricedFor`: `두 곳` → 부위 2, `10회 묶음` → 회 10, `6장부터` 같은 범위는 아님) 계산하지 않고 지금 가격 답(`priceAnswer` → answerOne). `withoutCount(question)`(`도수 3번이면 얼마야` → `도수 얼마야`)의 `pricedKinds` 줄이 둘 이상이면(도수치료 40분 줄 · 60분 줄) 계산하지 않고 `askAgain(question, units, …)`(지금 가격 되묻기 글, 답 종류 `ask`).
  2. `pick`으로 꼭지를 고르고 로컬 AI에게 `{line, parts}`(SHAPES `parts`)를 쓰게 한다. `line`은 꼭지 안의 이어진 문장 하나~넷(400자까지)이라고 지시 글에 적는다. `checkParts`:
     ① `line`을 문장으로 나눠 문장마다 `sourceOf`로 원문 문장을 찾는다. 모두 한 꼭지에 있고, 그 꼭지 `sentences(body)`에서의 자리가 이어진 1~4개이고, 원문 합이 400자 안이어야 한다(아니면 거름). 이 뒤의 ②~⑤ · 3단계 · 화면은 모두 이 **원문 문장(quotes)**을 쓰고 AI가 쓴 `line` 글자는 쓰지 않는다(AI가 `1천 원`을 `2천 원`으로 바꿔 써도 `sourceOf`의 겹침 판정은 지날 수 있으므로).
     ② 나눔의 금액마다 그 금액이 `amountsIn`으로 읽히는 원문 문장(금액 줄)을 찾는다. 없으면 거름.
     ③ 개수가 1 이상 정수이고 합이 `countIn`.
     ④ 금액 줄마다 `askedItem(question).names`가 모두 있다. 표 줄(`항목: … , …: …` 모양, `units.ts`가 표로 읽는 줄)은 그 줄 안에 있어야 한다. 글 문장은 그 문장 안에 있거나, `ownSubject`가 아닌 이어지는 문장이고 원문 안 앞쪽에 이름이 모두 든 문장이 있으며, 그 사이 문장들은 `amountsIn`이 비고 주어(`…은` · `…는` 앞 말)의 `nounsOf`가 그 꼭지의 '값 주어'(제 주어와 금액이 함께 든 문장의 주어 낱말, 예: `엑스레이 영상 CD는 1만 원이다.` → 엑스레이 · 영상 · cd)와 겹치지 않아야 한다(`떼면` · `받으면` 같은 말은 names에 들지 않는다). 이어지는 금액 문장 자신의 `nounsOf`에서 물은 names를 뺀 이름 낱말이 남으면 거른다(`엑스레이 영상 CD가 1만 원이다.`는 `가`라 `ownSubject`가 아니어도 엑스레이 · 영상 · cd가 남음, C03 넷째 문장은 `[]`). `units.ts` `pricedOf`는 이어지는 문장의 주어를 바로 앞 주어 문장(`형제자매와 그 밖의 사람은`)으로 잡으므로 이 검사에 쓰지 않는다(그래서 지금 가격 코드는 `차트 사본`의 값을 찾지 못한다).
     ⑤ `withoutCount(question)`으로 금액 줄마다(지금 가격 코드 `price.ts`의 줄 맞추기와 같은 기준) `otherCount(뺀 질문, 금액 줄)`이 거짓이고, `matchTimes(뺀 질문, [금액 줄, 꼭지 제목], 올해)`가 `other`도 `lacks`도 아니고(물은 요일 · 나이 · 야간이 줄이나 제목에 없으면 거름: `토요일에 도수 60분 3번` · `어린이 도수 40분 3번` · `도수 60분 야간에 3번`), `matchEvents(뺀 질문, 금액 줄, 꼭지 제목)`이 `other`가 아니다(`진단서 재발급 3장`). (40분 줄의 8만 원으로 60분을 셈하지 않음).
     하나라도 어기면 answerOne. `specs/mediai` AC-13003.7(항목 말이 모두 든 같은 표 줄 · 같은 문장의 금액만, 조건 · 일이 안 적혔으면 금액 없이)보다 넓은 곳은 ④의 이어지는 문장 하나뿐이고 ⑤는 같은 기준이다. 이 예외는 requirements '이미 정한 것' 8 · ADR-090 · CLAUDE.md(TASK-10)에 적는다. 그 문장은 제 주어가 없고, 물은 항목 문장과의 사이에 다른 값 · 값 주어가 끼지 않아야 하므로 다른 항목의 금액일 수 있는 때를 거른다(남는 위험은 10절).
  3. 같은 AI에게 따로 `{units}`(SHAPES `units`, 개수만큼의 금액 목록)를 쓰게 한다. 첫 나눔은 보이지 않는다. `agree`: 금액이 모두 `amountsIn(원문)` 안이고 개수가 같고 합이 나눔의 값과 같다. 아니면 answerOne.
  4. `showCalc`로 식 · 값을 만들어 답 종류 `answer`, 근거는 그 꼭지와 원문 문장. 답 글은 '화면 글자'의 계산 답 세 줄이고 `메뉴얼 문장:`도 원문이다.
- 예: `차트 사본 8장` → 원문 `차트 사본은 본인, 배우자, 부모, 자녀에게만 준다. … 5장까지 장마다 1천 원, 6장부터 장마다 100원이다.`(names `차트` · `사본`이 첫 문장에, 금액이 넷째 문장에) · 나눔 `[{5, 1천 원}, {3, 100원}]` → `1천 원 × 5 + 100원 × 3 = 5,300원`.
- 예: `진단서 3장` → 나눔 `[{1, 2만 원}, {2, 1천 원}]` · 낱개 `[2만, 1천, 1천]` → `2만 원 + 1천 원 × 2 = 22,000원`. 작은 AI가 `[{3, 2만 원}]`(60,000원)로 잘못 나누면 낱개 목록과 견줘 거른다. 둘 다 같은 잘못을 하면 지나가므로(10절 위험) 시험이 틀린 금액을 따로 센다.

### 5-4. 엔진 (`src/lib/mediai/engine.ts`)
```ts
export async function answerJob(job: { text: string; context: readonly string[] }, sections: readonly IndexedSection[], ai: Ollama): Promise<Verdict>
// Verdict = { kind: 'answer' | 'none' | 'check' | 'ask' | 'route'; answer: string; cites: Cite[]; heard?: string }
```
- 짧은 가격 질문은 지금처럼 알아듣기 전에 코드가 답한다(빠른 길 유지). 그다음 understand → 길마다 5-2 · 5-3 · answerOne. understand가 실패하면(두 번 깨짐 · AI 멈춤) 친 글로 answerOne(지금과 같음).
- `startEngine`은 `answerOne` 대신 `answerJob`을 부르고, 답을 보낼 때 `heard`를 함께 보낸다. 질문 · 앞 대화 · AI 답은 어디에도 남기지 않는다. `ComputerWindow.test.tsx`의 가짜 저장 함수는 `context` · `heard`를 받게 고친다.

## 6. 화면 (`useAsk.ts` · `AskView.tsx` · `texts.ts`, 시안 승인 뒤)
- 글: 입력칸 안내는 지금 `ASK.hint`에 한 문장을 넣고, 찾은 곳 이름 · 원문 칸 · 빈 화면 글은 지금 `texts.ts` 그대로다. 되묻기 단추는 '언제' 글에만 단다(병원 되묻기는 맞는 병원이 없거나 너무 많을 때만 나와 단추를 두지 않음).
- `useAsk`: `turns: Turn[]`(ref) · `talks: Talk[]`(state). `ask(text)`는 `planTurn(said, turns, known)`(순수, `src/lib/mediai/chat/turn.ts`)이 정한 길로 간다. `Talk`에 `heard: string | null` · `choices: string[]` · `calc: boolean`을 더한다. [새 대화] = `reset()`.
- `planTurn`은 화면과 시험 스크립트가 같이 쓴다(시험이 화면과 같은 코드로 재게). 차례는 2절 그림의 0~5. 서버로 보낼 때 앞 대화는 `SENDABLE` 차례의 `heard ?? said`만 최근 것부터 셋 · `privacyProblem` 통과한 것을 줄바꿈(`\n`)으로 이은 글이고, 600자는 그 이은 글 전체(줄바꿈 포함)의 길이로 센다. DB 제약 `char_length(context) <= 600`과 같은 셈이다(JS 글 길이는 `char_length`보다 작지 않으므로 화면이 지나면 DB도 지난다). 넘으면 오래된 차례부터 뺀다.
- AI 컴퓨터가 꺼졌거나 시간 안에 답이 없을 때(AC-13904.7): `followUp`이 만든 글(heard)이 있으면 그 글로 지금처럼 AC-13005.5(가격 답 · 글자로 찾은 원문), 없고 앞 대화가 있고 `looksFollow(said)`면 '이어 묻기를 알아듣지 못했을 때' 글, 아니면 친 글로 AC-13005.5.
- `route` 답을 받으면 그 글을 3(읽기 코드)으로 읽는다. 읽은 결과가 되묻기면 지금 글 + 단추, 못 읽으면 '무엇을 물으셨는지' 되묻기.
- `AskView`: 대화 칸이 `talks`를 차례로 그린다. 각 차례: 질문 → 답(지금 모양) → 알아들은 말 줄 → 찾은 곳(누르면 원문 칸이 그 차례 근거, AC-13906.3) → 때 단추('언제' 글 아래). 맨 아래로 스크롤. 기다리는 동안의 글 · 실패 글은 마지막 차례에만.
- [담당자에게 남기기]는 그 차례의 `heard ?? said`를 남긴다(AC-13910.3).
- 자주 묻는 것 단추는 지금처럼 그 제목을 묻는다(대화에 이어 붙는다).

## 7. 모델 바꾸기와 시험
- 알아듣기 · 계산 · 답 만들기 모두 `ollama(undefined, runtime)` 하나를 쓴다. 켜기 파일의 모델 · quality가 그대로 모두에 간다(AC-13908.4).
- `scripts/mediai-chat-eval.ts`: `eval-set.json`을 읽어 화면과 같은 `planTurn` + 읽기 코드 + `answerJob`으로 차례마다 답한다(DB 대신 메모리, 관리자로). 메뉴얼은 `scripts/mediai-book.ts`(지금 `scripts/mediai-accuracy.ts`의 `BOOK`을 글자 그대로 옮긴 것)를 정확도 스크립트와 같이 쓴다. `--model` · `--profile`은 `scripts/mediai-accuracy-options.ts`를 같이 쓴다. 결과 JSON에 모델 · 실행 방식 · Ollama 판(`/api/version`)과 차례마다의 날 답.
- 판정(`scripts/mediai-chat-grade.ts`, 순수): 시험지 `expectKinds`대로. 계산 답(`{식} = {값}`)은 어느 문항이든 값이 정답 금액과 다르면 오답 · 틀린 금액, 계산 답의 `메뉴얼 문장:` 줄은 정답 말 찾기에서 뺀다, 정답 말의 `|`는 '그 가운데 하나'. 숫자 · 통계 · 상병 정답은 읽기 코드가 아니라 시험지 칸(지표 · 기간 · 병원 id · 카드 · 처방 · 말)으로 고정해 두었다(2026-12-17 손으로 확인). 날 답의 읽은 것을 같은 칸으로 바꿔 견준다.
- 바꾸기 전 성적: 구현 전 커밋에서 같은 시험지를 넣은 날 답을 `specs/mediai-chat/before.json`에 두었다(일회 측정 스크립트, 기억 없음 = 차례마다 친 글만). `accuracy.md`는 이것과 바꾼 뒤 결과를 같은 판정 함수로 매겨 나란히 적는다.
- `tools/mediai-pc/README.md`에 '새 PC에서 모델 고르기': 후보(예: `qwen3.5:9b` 6.6GB · `gemma4:12b` 8GB · `qwen3.5:27b` 17.5GB · `gemma4:31b` 20.4GB, 2026-12-17 Ollama 목록)를 받아 이 시험을 돌리고 틀린 금액 · 숫자가 없는 것 → 오답이 가장 적은 것 → 그다음 시간으로 고른다.

## 8. 결정과 맞바꿈
- **AI는 알아듣기만, 숫자는 코드.** 큰 모델이어도 숫자를 지어낼 수 있어 지금 원칙을 지킨다. 대신 AI가 '숫자 질문'으로 알아들은 것을 화면의 같은 읽기 코드로 다시 읽으므로, 알아들은 말이 이상하면 사람이 알아들은 말 줄로 바로 본다.
- **이어 묻기는 코드가 먼저.** 숫자 · 통계 · 상병 · 가격의 이어 묻기는 말 종류가 적어 코드가 확실하고 빠르다(0초, AI 컴퓨터가 꺼져도 됨). 메뉴얼 이어 묻기처럼 말이 열린 것만 AI가 한다.
- **숫자 질문은 지금처럼 서버로 가지 않는다.** 앞 대화로 보내는 글도 메뉴얼 · 가격 차례뿐이다. 그래서 `그럼 원장님별로는?`처럼 코드가 잇지 못하는 숫자 이어 묻기는 AI 컴퓨터가 앞 질문을 모른 채 받아 '무엇을' 되묻기가 된다(앞 명세의 약속을 지키는 값).
- **계산은 두 번 따로 맞아야 보인다.** 나눔과 낱개 목록이 같은 값일 때만 금액을 보인다(AC-13003.7과 같은 뜻). 로컬 AI 부르기가 둘 늘어 계산 질문은 느리다. 못 맞추면 지금처럼 규칙을 알려 준다.
- **알아듣기는 AI 컴퓨터에서 한 번 더 묻는 것이다.** 메뉴얼 질문 하나에 로컬 AI 부르기가 한 번 늘어(짧은 답 모양) 시간이 늘어난다. `accuracy.md`에 늘어난 시간을 적는다. 큰 모델에서 더 늘 수 있으므로 시험이 시간도 잰다.
- **앞 답은 보내지 않는다.** 서버 질문 표에 숫자 · 답 글이 남지 않는다. 그만큼 '그거 얼마였지?'처럼 앞 답의 값을 되묻는 말은 못 한다(범위 밖).
- **대화는 화면 메모리에만.** 새로 고치면 사라진다. 저장하면 남은 글이 개인정보 위험이 된다.
- **읽기 코드는 메뉴얼 질문을 통계로 가로채는 것 하나만 바로잡는다.** 원장이 메뉴얼 답을 못 받는 일이라 '의도 이해' 바람 ①에 바로 걸린다. 날짜 없는 통계 질문이 지난달로 답하는 것(AC-13502.2)은 승인된 동작이라 바꾸지 않는다. 고칠 말을 좁게 정해 89개 통계 시험이 그대로 지나게 한다.

## 9. 로컬 AI와 바깥 AI(GPT-6.3 Astra) 나누기
### 9-1. 할 수 있는 것
| 일 | 지금 로컬(`qwen3.5:4b`) | 새 PC 큰 로컬(9B~31B) | 바깥 AI(Astra급) |
|---|---|---|---|
| 정해 둔 길 고르기 · 짧은 말을 온전한 질문으로 | 됨(모양을 묶어 줌, 틀리면 알아들은 말 줄로 보임) | 더 잘 됨 | 잘 됨 |
| 숫자 · 통계 · 상병 · 가격 이어 묻기 | 코드가 함(AI 필요 없음) | 같음 | 같음 |
| 메뉴얼 한 꼭지로 답하기 | 됨(검사가 많이 거름, 보류가 많음) | 보류가 줄 것(시험으로 확인) | 잘 됨 |
| 여러 꼭지를 엮은 답 · 사정이 섞인 긴 질문 | 약함 | 나아짐 | 잘 됨 |
| 자연스러운 긴 대화 · 앞 답의 내용을 다시 다루기 | 안 함(범위 밖) | 안 함 | 됨 — 하려면 앞 답(메뉴얼 글 · 숫자)을 함께 보내야 함 |
| 계산 | 코드가 함(AI는 나눔만, 두 번 맞춤) | 같음 | 같음(AI 셈을 믿지 않음) |

### 9-2. 바깥 AI를 쓰면 (이번에 만들지 않음, 결정 자료)
- 값(OpenAI 공식 가격표, 2026-12-17 확인): `gpt-6.3-astra` 1백만 토큰에 입력 $8 · 캐시 입력 $0.40 · 출력 $40. 같은 회사 값싼 판 `gpt-6.1-terra` $1 · $0.05 · $5, `gpt-6-luna` $0.10 · $0.01 · $0.50.
- 한 질문 어림(Astra): 알아듣기 입력 1,100 · 출력 60토큰 ≈ $0.006~0.012, 메뉴얼 답(지시 글 캐시 3,000 + 메뉴얼 700 + 출력 150, 되묻기 한 번) ≈ $0.015~0.02. 메뉴얼 질문 하나 약 $0.02~0.03(약 30~45원, 1달러 1,450원 어림). 하루 30개 · 한 달 25일이면 약 $15~23(약 2~3.5만 원). 사용량 · 환율에 따라 바뀐다.
- 나가는 자료: 질문 글, 앞 '알아들은 질문'(메뉴얼 · 가격 차례) 셋, 메뉴얼 답이면 고른 메뉴얼 꼭지(1,000자까지). 나가지 않는 것: 환자 이름 · 차트번호 · 전화 · 주민번호(지금 검사로 막음), 비트 자료, 통계 숫자, 숫자 질문, 앞 답.
- OpenAI 자료 처리(공식 문서): API 자료는 기본으로 학습에 쓰지 않음, 남용 감시 기록 최대 30일 보관, 보관 안 함(ZDR)은 영업 승인 필요, 한국은 저장만 되고 처리는 한국에서 하지 않음(미국 · EU 처리, 지역 처리는 10% 더 비쌈).
- 이 저장소에서 필요한 것: 새 서버 경로(`app/api/ai/mediai/…`, 열쇠는 서버 환경 변수, 이미 있는 `OPENAI_API_KEY`를 쓸지 결정), 하루 한도, 요청 · 답 저장 · 로그 금지, CLAUDE.md 예외 한 줄과 ADR, 메뉴얼을 '바깥으로 보내도 되는 글'로 볼지 사용자 결정(지금 MediAi의 첫 약속이 '자료를 AI 회사로 보내지 않는다'다).

## 10. 위험
- 로컬 4B가 이어 묻기를 엉뚱한 온전한 질문으로 바꿀 수 있다 → 숫자는 읽기 코드가 다시 읽고, 알아들은 말 줄을 늘 보이며, 시험이 오답을 센다.
- 묶음 · 개수마다 값이 적힌 항목을 계산으로 풀면 틀린 금액이 나온다 → 그 개수 값이 적혀 있으면 계산하지 않는다(5-3 1단계), 시험지 T05.2 · T10.3이 본다.
- 계산의 두 부르기가 같은 잘못을 할 수 있다(같은 모델이라 잘못이 겹침) → 금액은 코드가 금액 줄마다 항목 이름 · 조건을 맞춰 본 것만 쓰고(5-3 ④ · ⑤), 종류가 여럿이면 계산하지 않는다. 그래도 남는 잘못(같은 줄의 다른 금액을 고름)은 근거 문장 · 식을 늘 함께 보여 사람이 바로 보고, 시험이 틀린 금액을 따로 세며, 하나라도 나오면 `accuracy.md`에 적고 계산 길을 끄는 것(규칙만 알려 주기)을 사용자에게 묻는다.
- 알아듣기가 늘린 시간 → 시험이 잰다. 너무 길면(가운데 +10초 넘게) 앞 대화가 없고 질문이 12자를 넘을 때 알아듣기를 건너뛰는 길을 둔다(시험 결과를 보고 정함, 바꾸면 명세 다시 승인).
- 읽기 코드 바로잡기가 다른 통계 질문을 메뉴얼로 보낼 수 있다 → 고칠 말을 좁게 두고 89개 통계 시험 · 다섯 숫자 시험을 모두 돌린다.
- DB 바꾸기: RLS 시험은 PGlite로 여기서 돌지만 실제 Supabase(PostgREST의 함수 고르기)와 다를 수 있다 → 옛 판을 남기지 않는 것을 `pg_proc`로 보고, 사이트에 올리기 전에 이 SQL을 먼저 넣는다(지금 MediAi SQL과 같은 관문).
- 이 컨테이너의 CPU 시간은 의원 AI 컴퓨터와 다르다. 시간은 '같은 기계에서 바꾸기 전 · 뒤'만 견준다.

## 11. ADR-090
`docs/ADR.md`에 더한다: MediAi 대화 — 대화는 화면 메모리, 이어 묻기는 코드 먼저 · 열린 말만 로컬 AI 알아듣기, AI는 길 · 온전한 질문 · 계산 나눔만 정하고 숫자는 코드(계산은 두 번 따로 맞을 때만), 숫자 질문과 그 앞 대화는 서버로 가지 않고 메뉴얼 · 가격 차례의 알아들은 질문만 서버에, 바깥 AI는 따로 결정.
- 같은 ADR에 적는다: 계산만 `specs/mediai` AC-13003.7의 '같은 표 줄 · 문장'에 예외 하나(제 주어 · 다른 이름 낱말이 없는 이어지는 문장의 금액, 사이에 다른 값 · 값 주어가 없을 때, requirements '이미 정한 것' 8)를 두고, 조건 · 일은 같은 기준으로 본다.
- 같은 ADR에 적는다: `specs/mediai-stats` AC-13502.2의 단서(누적 · 누계 · 통산은 되묻기)는 견주는 말 · `달마다`가 함께 있으면 쓰지 않는다(mediai-chat AC-13903.6). mediai-stats 명세는 승인 기록이 있어 고치지 않고, 그 AC를 읽는 사람이 이 ADR을 찾도록 `docs/ARCHITECTURE.md` MediAi 절에도 한 줄 둔다.
