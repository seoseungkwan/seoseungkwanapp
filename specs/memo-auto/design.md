# 설계: 청구메모 설정 저절로 만들기 (memo-auto)

> 요구사항: `requirements.md` REQ-10701~10716. 기준 설계: `docs/superpowers/specs/2026-12-10-memo-auto-setup-design.md`(6.10 결정 포함). 시안: `docs/mockups/memo-auto/index.html` · `notes.md`(승인 2026-12-10). 화면 글자는 요구사항 그대로이고 시안과 다른 점은 13절에 모았다.

## 0. 흐름

```
[자료 불러오기] (원장 계정 · 보는 중 아님)
 비트 ─claim.month(진료 · 차트 · 비트 메모 · 12개월 이력)→ 확장 → lib/bridge → Worker (지금 그대로)
 화면 useMemoAuto.beforeCheck(load):
   readMemoAuto ─(줄 없음 = 켬, 'broken' = resetMemoAuto로 빈 바른 줄 + 'reset' 한 줄 뒤 이어 감)
   Worker ← memoAutoOn { on }
   on · pending 있음 → applyPendingNow (병원 문구 updated_at 같을 때만)
   on · 처음 만든 기록 없음 → 진행 '지난 메모로 이 병원 쓰는 법 익히기'
        → readFirstEntered(claim_day_counts) → Worker ← memoAutoBuild → buildFirst(lib/precheck/memo/autoBuild, 순수)
        → made: saveFirstBuild (updated_at 같을 때만 · 'changed'면 한 번 다시)
 화면 readServerSettings (새 병원 문구) → Worker ← check  → 점검 답 · 지난 메모 장 (지금 그대로)
 화면 useMemoAuto.afterCheck(load): Worker ← memoAutoTune { on } → tuneLoad · memoWarns(순수) → saveTune
 메모 확인 단계: 띠(물음 → 경고 → 바뀐 것 → 처음 만듦 | 적음) · [되돌리기] · 물음 답 → 저장 → 다시 점검
고친 자리: editMemo → learnAuto { ask, valueKinds } → [앞으로도 이렇게] = saveLearned(사람 적기 포함) · [이번만] = 저장 안 함
설정 → 병원 문구 → [저절로 바뀐 것]: 켜고 끄기 · 마지막으로 잰 것 · 살펴볼 것 · 바뀐 것 (누르면 바로 저장)
관리자 › 가입 승인 › 승인 탭: rpc admin_memo_auto_list → 칸 셋 · [보기] → 보기 시작 → /settings?ptab=auto
```

환자 자료 구역 울타리(eslint · guardrails)는 그대로다. 차트 글 · 비트 메모를 읽고 견주는 일은 모두 Worker(`lib/precheck/memo/auto*.ts` 순수 + `workers/precheck/autoJobs.ts`)에서 하고, 화면 · `lib/storage`는 Worker가 준 '틀 글 · 숫자 · 칸 고침'만 Supabase와 주고받는다(memo-book과 같은 길). 도우미 · 확장은 바뀌지 않는다. `phrases`에는 새 칸을 하나도 더하지 않는다 — 저절로 맞추기의 기록은 모두 새 표 `claim_memo_auto`에 둔다(옛 화면 PC가 `validatePhrases`에서 막히지 않게).

## 1. 모양 (`src/types/memoAuto.ts`, 런타임 코드 없음 — 상수만)

```ts
export const AUTO_LIMITS = {
  changes: 200, blocked: 500, pending: 50, asks: 30, origin: 2000, months: 13, text: 300, handPerSave: 20,
  bytes: 900_000,        // 일곱 칸 UTF-8 바이트 합(앱 한도, DB는 1,000,000)
  valueBytes: 4_000,     // 사람 적기 칸 값 하나(canon 글) — 넘으면 값 없이 big
  minEvidence: 5,        // 처방 문구 · 원장님마다 · 모양 후보의 자리 증거 진료
  minWordEvidence: 3,    // 차트 말 후보의 자리 증거 진료
} as const
export type FieldPath = string                      // 2-1절
export type Owner = 'hand' | 'auto' | 'blank'
export type OriginMark = { who: 'hand' } | { who: 'auto'; v: string }   // v = valueHash(그때 쓴 값)
export type FieldEdit = { path: FieldPath; before?: unknown; after?: unknown; big?: true }  // 칸 없음 = '없음', big = 값이 커서 값 없이 둠
export type ChangeKind = 'shape' | 'line' | 'doctor' | 'word' | 'reset'
export type HandVia = 'learn' | 'ask' | 'settings' | 'admin' | 'style' | 'drug' | 'first-run' | 'first-learn' | 'revert-learn'
export type Change = {
  id: string; at: string; who: 'auto' | 'hand'; via?: HandVia
  kind: ChangeKind; label: string; what: string    // label = 작은 종류 글('글 모양' · '처방 문구' · '원장님마다' · '차트 말' · '기록'), what = 굵은 이름(40자까지)
  before: string; after: string; ex?: string       // 보이는 틀 글(300자까지), {…} 칸은 그대로. ex는 보기 값으로만 채움(4-1절)
  n?: number; of?: number; p?: number; k?: number   // 근거 수
  edits: FieldEdit[]; group?: 'first'; seen?: true; undone?: string; fixed?: true   // fixed = 되돌릴 수 없음
}
export type Ask = {
  id: string; at: string; kind: 'split' | 'hand'; key: string
  label: string; what: string
  a: { text: string; n: number; edits: FieldEdit[] }   // split: 많이 쓴 쪽 · hand: 지금 설정(edits 빔)
  b: { text: string; n: number; edits: FieldEdit[] }   // split: 적게 쓴 쪽 · hand: 직원 고침
  of: number; answer?: 'a' | 'b'; answered?: string
}
export type MemoWarn = { ruleId: string; title: string; target: string; need: string; code: string; n: number; k: number }
export type FirstEval = { at: string; memos: number; made: number; visits: number; before: number; after: number }
export type LastEval = { at: string; from: string; to: string; visits: number; same: number; first: FirstEval | null; few?: number; warns: MemoWarn[] }
export type MonthStat = { v: number; e: number }
export type MemoAutoState = {
  on: boolean; origin: Record<FieldPath, OriginMark>; changes: Change[]; blocked: string[]
  pending: Change[]; asks: Ask[]; lastEval: LastEval | null; months: Record<string, MonthStat>; updatedAt: string | null
}
export type BuildResult =
  | { kind: 'few'; memos: number }
  | { kind: 'none'; memos: number; visits: number; before: number }
  | { kind: 'made'; phrases: Phrases; changes: Change[]; origin: Record<FieldPath, OriginMark>; memos: number; visits: number; before: number; after: number }
  | { kind: 'stopped' }
export type TuneResult = { pending: Change[]; asks: Ask[]; eval: Omit<LastEval, 'first' | 'few' | 'warns'>; months: Record<string, MonthStat>; warns: MemoWarn[] }
export type ValueKind = '좌우' | '부위' | '레벨' | '약'
```

DB 칸 이름은 `auto_on` · `last_eval`(스네이크), 앱 모양은 `on` · `lastEval` · `updatedAt`이고 바꾸기는 `lib/storage/memoAuto.ts` 한 곳이다. `pending`의 `Change`는 Worker가 `id`(2-2절 셈) · `at`(잰 날) · `who: 'auto'`를 채우고, `applyPending`이 넣을 때 `at`을 그날로 바꾼다.

## 2. 칸 경로 · 칸 주인 · state 고치기 (`src/lib/precheck/memo/autoFields.ts`, `autoState.ts`, REQ-10701 · REQ-10703)

### 2-1. 칸 경로 (`autoFields.ts`)
- JSON Pointer(RFC 6901). 객체 칸은 끝 잎까지(`/TPL/byProc/MBB`, `/CODEMAP/KK090/memo`, `/TPL/sideStyle`처럼 지금 `diffPhrases`가 보는 단위). 배열 칸 가운데 줄 단위로 쓰는 둘은 `@열쇠`: `/learned/@l1a2b3c4d`, `/TPL/siteWords/@KK090+KK091|무릎`. 그 밖 배열(`CODEMAP_DEL` 등)은 칸 통째가 한 경로다 — 저절로 만들기는 그 칸을 쓰지 않는다.
- `valueAt` · `setAt`: 새 객체를 돌려준다(structuredClone 뒤 고침). `setAt(…, undefined)`는 칸 지움(목록이면 그 줄 뺌). `setAt`으로 새 학습 줄을 넣을 때는 목록 끝에 더한다. `/CODEMAP/{코드}/…`는 그 코드 줄이 있을 때만 쓴다(없으면 후보가 되지 않음 — 저절로 만들기는 CODEMAP 줄을 새로 만들지 않는다).
- `canon(value)`: 열쇠를 정렬한 JSON. `valueHash(value)` = FNV-1a 32비트(`canon` 글의 UTF-16 코드 단위) 소문자 16진 8자. 학습 줄은 셈 칸(`used` · `miss` · `off` · `left`)을 뺀 값으로 견주고 해시한다(`tickLearned`가 늘 바꾸므로).
- `ownerOf(phrases, origin, path)`: requirements AC-10701.2 그대로. 기본 문구는 `neutralPhrases()`를 한 번만 만들어 둔다.
- `touchedCodes(path, phrases)` · `lastTouch(changes, codes)`: AC-10701.4. `/TPL/byProc/{열쇠}`는 CODEMAP에서 `templateKey` 또는 `n`이 그 열쇠인 코드들이다(엔진 `tplForProc`가 이름 낱말로도 맞추므로 넉넉히 — 못 찾으면 모든 코드). `lastTouch`는 `who`가 'auto' · 'hand' 모두 본다(사람이 바꾼 뒤 진료도 옛 설정이 아니므로).
- `blockKey(edit)`: AC-10703.3. 학습 줄은 `learn:` + `valueHash({kind, from, to, after, when})`.
- `autoLearnId(rule)`: 저절로 만든 학습 번호 = `'l' + valueHash({kind, from, when})`(같은 자리면 같은 번호 — 물음 두 쪽이 같은 경로를 쓴다). 이미 다른 글의 학습이 그 번호면 `valueHash(번호 + '+')`로 다시. 학습은 조건 나눔(원장님마다 · 차트 말 유무)에만 쓴다(4절).

### 2-2. state 고치기 (`autoState.ts`, 순수)
- `applyPending` · `revertChange` · `noteHand` · `answerAsk` · `tidyState`: AC-10703.1~.7. 모두 받은 설정 · state를 고치지 않고 새것을 준다.
- `applyPending`은 `pending` 차례대로 넣다가 넣을 수 없는 바뀜을 만나면 멈추고 `pending`을 비운다(AC-10703.1 — 겹쳐 잰 차례라 뒤의 것은 재지 않은 조합이 된다. 이번 불러오기 다듬기가 다시 잰다).
- `noteHand`의 `kind` · `label` · `what` · 보이는 글: 경로로 정한다 — `/TPL/byProc/X` · `/CODEMAP/X/memo` · `/CODEMAP/X/cartilageMemo` · `/learned/@…`(when.codes 하나) → '처방 문구' · '{코드} {이름}'(CODEMAP `n`, 없으면 코드 또는 byProc 열쇠); `/TPL/siteWords/@…` → '차트 말' · '차트에 ‘{word}’'; 그 밖 TPL 칸 → '글 모양' · 칸 이름(`fieldPlace` 이름표, 없으면 경로 끝). before · after 글: 글 칸(틀 글)은 그 글(300자), 학습 줄은 `from → to` 틀, 그 밖 값(코드 · 숫자 · 객체 — 예 `standardCode` 바코드)은 빈 글(보이는 글에 넣지 않음, 값은 `edits`에만). 칸 값 `canon`이 `valueBytes`(4,000바이트)를 넘으면 `{ path, big: true }` + 바뀜 `fixed: true`(AC-10703.4 · .7).
- `tidyState`: 개수 자르기 뒤 일곱 칸 바이트 합이 `bytes`(900,000)를 넘으면 오래된 바뀜 → `'auto'` 칸 주인 → 오래된 막은 열쇠 차례로 버린다(AC-10703.6). 바이트는 `new TextEncoder().encode(JSON.stringify(칸)).length`의 합(DB `octet_length(jsonb::text)`보다 같거나 크게 셈 — jsonb 글은 빈칸이 더 들어가므로 앱 한도 900,000으로 여유를 둔다).
- 바뀜 번호 `id` = `'c' + valueHash(at + what + canon(edits) + 차례)`. 같은 번호가 있으면 다시 해시.
- `answerAsk`의 고른 쪽 넣기는 `before` CAS 없이 `after`로 바로 쓴다(사람의 결정). hand 물음의 'a'(그대로)는 칸을 바꾸지 않고 b의 고침만 막는다.

## 3. 재기 (`src/lib/precheck/memo/autoMeasure.ts`, REQ-10701.3 · .5 · REQ-10702)
- `normMemo`: AC-10701.3.
- `type AutoEngine = { render(phrases: Phrases): ReadonlyMap<string, string>; facts(phrases: Phrases, visitKey: string): LineFact[]; origins(phrases: Phrases, visitKey: string): LineOrigin[] }` — 순수 모듈은 이 꼴만 안다(시험은 가짜). Worker 구현(7절)은 엔진 글을 '학습 칸을 뺀 설정'의 `valueHash`로 담아 두어, 학습 줄만 바꾼 후보는 엔진을 다시 돌리지 않고 학습 덧씌우기만 다시 한다. `origins`는 `applyLearned(…, 'origins')`의 줄 출처(learnLines 재료).
- `evidenceVisits(month, phrases, changes, engine)`: AC-10701.5. 결과 `{ visit, bit }[]`(진료와 비트 메모 한 글). 우리 메모가 비었거나 `HOLE_LINE` 모양 줄이 남은 진료는 뺀다(재기 · months 모두). 진료 처방 코드는 `visit.rx`의 코드(대문자).
- `measure(phrases, evidence, engine)`: AC-10702.1. `groupSame(...)`: 시술 코드 모음(정렬해 '+'로 이음)마다 같음 수.
- `gate({ base, candidates, evidence, engine, stop })`: AC-10702.2~.6. 후보 = `{ id, edits, touches: string[] | 'all', place: { kind: 'code' | 'field' | 'word', codes?: string[], fieldText?: string, word?: string }, change: Omit<Change,'id'|'at'|'who'> }`. 얹기는 `edits`를 `setAt`으로. 넣는 조건 넷: 전체 같음 수 줄지 않음 · 닿지 않는 코드 묶음마다 줄지 않음 · 바뀐 증거 메모 1개 이상 · 자리 증거(`place`로 셈 — code: 그 코드가 든 증거, field: 지금 우리 메모에 `fieldText`가 나오는 증거, word: 차트 글에 그 낱말이 든 증거) `minEvidence`(5) · word는 `minWordEvidence`(3) 이상. 뺀 까닭은 `'worse' | 'nochange' | 'thin' | 'invalid'`. 후보 사이 `await new Promise(r => setTimeout(r, 0))`.

## 4. 처음 만들기 (`src/lib/precheck/memo/autoBuild.ts`, `autoTemplate.ts`, REQ-10704)

### 4-1. 엔진 칸 찾기 · 틀 만들기 · 보기 값 (`autoTemplate.ts` 새, 순수)
- `templateFieldOf(phrases, code): { path: FieldPath; template: string } | null` — 그 코드 줄을 엔진이 어느 칸으로 그리는지 엔진과 같은 차례로 본다: ① CODEMAP 줄에 `memo`가 있고 `k`가 skip이 아니면(엔진 noteLines) `/CODEMAP/{코드}/memo` ② KK090 연골주사 줄은 `/CODEMAP/{코드}/cartilageMemo`(있을 때) · 아니면 `/TPL/ara`, KK090 그 밖 IA 줄은 `/TPL/iaEtc` ③ 시술(`k: 'proc'`)은 엔진 `tplForProc` 차례 — `TPL.byProc[templateKey]` → 이름 낱말이 맞는 `TPL.byProc` 열쇠 → (함께 쓰는 틀 `byRegion` · `main*`로 떨어지면) 새 열쇠 `/TPL/byProc/{templateKey ?? n}`. CODEMAP 줄이 없거나 `pendingReview`면 `null`. `/TPL/ara` · `/TPL/iaEtc`처럼 그 코드 하나만 쓰는 칸이 아닌 것은 다른 코드에 닿으므로 `touches: 'all'`이다. 엔진과 어긋나 칸을 잘못 골라도 그 후보는 증거 메모를 바꾸지 못해 `gate`가 뺀다(AC-10702.6).
- `toEngineTemplate(bitLine, ctx, path)`: 비트 줄 → 엔진 틀 글. 먼저 날짜 모양(AC-10704.6 (다) — 'L4/5' · 'C5/6'처럼 앞이 C · T · L · S인 레벨 표기는 날짜 아님)이 있으면 `null`(후보 아님 — 날짜 숫자가 레벨 · 회차로 읽히지 않게). 토큰은 그 칸의 `allowedTokens(점 경로, phrases)`(phrases.ts — `/TPL/byProc/MBB` → 'TPL.byProc.MBB')에 든 것만 쓴다: 허용되지 않은 토큰의 값은 글자 그대로 두고, 허용되지 않은 `{…}`가 남은 틀은 `null`(AC-10704.11 — 예 `{회차}`는 `ara` · `cartilageMemo`만). 그다음 `lineSlots(줄, slotWords(phrases))`의 좌우 · 레벨 · 부위 값 → `{좌우}` · `{레벨}` · `{부위}`, 그 진료 처방 약 이름(`ctx.drugNames`, 긴 것부터, 2자 이상) → `{약제}`, `(\d{1,2})(?=\s*(?:회차|차|회)(?![가-힣]))`의 숫자 → `{회차}`. 엔진 토큰 이름은 엔진 그대로(`{약제}` — 시안 글의 `{약}`은 13절).
- `SAMPLE_VALUES = { 좌우: 'Rt', 부위: 'knee', 레벨: 'L4,5', 회차: '2', 약제: '하이알', 시술: '(그 코드 이름)', 수량: '1', 투여량: '1', 분: '30' }`, `fillSample(template, codeName)`: 그 밖 토큰은 그대로 둠. `ex` · 물음 글 · 띠 보기 글은 이것으로만 만든다(AC-10704.10 — 어느 진료 값도 쓰지 않는다).
- `SHAPE_SAMPLES`(모양 물음 · 모양 `ex`): 항목 값마다 보기 한 토막을 만든다 — `sideStyle`은 그 값의 엔진 좌우 표기로 보기 값 'Rt' · 'knee'(한글 표기 값이면 '우측' · '무릎')를 그린 글(예 'Rt knee' · '우측 무릎'), `levelSep`은 그 값으로 L4 · L5를 이은 글, `klg`는 `KLG_TEMPLATES`를 1 · 2로 채운 글, `carm` · `sono` · `ending` · `mark`는 그 값 글 그대로, 그 밖 항목은 그 값의 처음 질문 화면 이름표. 표는 answers.ts 상수와 엔진 표기 함수로 만들고(값을 지어 적지 않음), 시험은 값마다 빈 글이 아니고 서로 다름을 본다.

### 4-2. 만들기 `buildFirst(input, engine)`
- `input = { month, phrases(바탕 — 없으면 neutralPhrases()), state, since, today, forbidden, stop }`.
- 1) 메모 수: `month.history`의 진료 가운데 `memo.trim() !== ''`인 수 → 30 미만이면 `few`.
- 2) 모양(AC-10704.2): `readMemo`는 한 진료 메모 글을 받는다. 항목 표는 `READ_KEYS` 차례. 후보 하나 = 항목 하나(`applyAnswers`가 바꾼 칸 전부가 한 바뀜, kind 'shape', label '글 모양', what = 항목 이름표(`sideStyle` '좌우 표기', `carm` 'C-arm 문구', `sono` '초음파 문구', `ending` '끝맺음', `levelSep` '레벨 잇기', `klg` 'K-L 등급', `mark` '머리 기호', `lineJoin` '줄 잇기'), before · after는 좌우 표기면 '우측 / 좌측' → 'Rt / Lt'처럼 우 · 좌 둘을 ' / '로, 끝맺음이면 '… 시행' → '… 시행함'처럼 '… {값}', 그 밖은 `SHAPE_SAMPLES` 글, n · of = 1등 표 · 모든 표, place = field(바뀌는 칸의 지금 글)).
- 3) 처방 문구(AC-10704.3 · .9): 증거 진료(`evidenceVisits`, 바탕 설정 · 빈 바뀜) 가운데 시술 코드 하나인 진료마다 `learnLines({ shown: 우리 글, origins: engine.origins, edited: 비트 글, words, phrases, drugs: 그 진료 약 이름, forbidden, rules: learned, used, slotsOf, facts, when })`로 줄을 가르고 `skip === null`이고 그 코드 줄(facts의 codes가 `[그 코드]`)인 바꿈만 쓴다. 그 비트 줄을 `toEngineTemplate`로 틀로 바꿔 코드마다 센다. 엔진 칸은 `templateFieldOf`. 바뀜 kind 'line', label '처방 문구', what '{코드} {CODEMAP n}', before = 지금 칸 틀, after = 새 틀, ex = `'예: ' + fillSample(after)`, place = code.
- 4) 원장님마다(AC-10704.4): 3)의 틀을 진료의가 하나인 진료끼리 다시 세어, 병원 1등과 다르면 학습 줄(`when.doctors`, `to` = 그 틀을 `toPattern` 칸 이름으로 바꾼 글 — 학습 칸은 좌우 · 레벨 · 부위만 아는 learn.ts 틀이므로 `{약제}` · `{회차}`가 든 틀은 학습 후보가 되지 않는다). kind 'doctor', label '원장님마다', what '{코드} {CODEMAP n} · {원장님 이름}'(`month.doctorNames`, 없으면 코드).
- 5) 차트 말(AC-10704.5): 낱말 후보는 차트 글을 `wordRe`가 끊는 낱말(한글 2~10자 · 영문 2~20자)만. 비트 메모 줄의 부위 값은 `lineSlots`의 `부위`를 `slotWords(base)`의 부위 낱말 → 부위 열쇠로 되읽는다(못 읽으면 셈하지 않음). 보이는 글은 AC-10704.5. place = word.
- 6) 거르기(AC-10704.6 — 칸 값과 보이는 글 모두, 날짜 모양 포함) → 7) 재기(AC-10704.7, `gate`) → 결과. `made`의 `origin`은 넣은 칸마다 `{ who: 'auto', v }`. 근거 수 `of`는 그 코드 진료 수(모양은 모든 표), `p`는 환자 수(차트번호 수 — 숫자만 남김).
- 모양 · 처방 문구 · 차트 말 후보의 칸이 하나라도 'blank'가 아니면 버린다(설계 6.2-8). 학습 줄은 새 줄이라 늘 빈 칸이다(같은 자리 'hand' 학습이 있으면 AC-10704.6 (바)로 버림).

### 4-3. 묶음 한 문장 (`src/lib/precheck/memo/autoBundle.ts` 새, 순수, REQ-10717)
- 까닭: 하이튼튼처럼 처방 묶음 하나를 한 줄로 쓰는 병원('Rt PDNB L5 FNB,SNB, 관절강내 주사 시행함')은 처방 하나뿐인 진료가 적어 4-2의 3)이 거의 아무것도 못 만든다. 엔진에는 이미 한 줄 문장 칸(`TPL.sentence`, 토큰 `{시술목록}`)이 있어 옛 화면도 그 칸을 거절하지 않는다. 2026-12-10 조사: 그 칸 + 묶음마다 학습 한 줄로 그 병원 지난 메모 1,200건 중 86%가 글자까지 같아짐(지어낸 진료).
- `bundleDrafts(input, mode: 'first' | 'tune'): Draft[]` — 재료는 `readEvidence` 결과 · 바탕 설정 · state · 엔진 · 금지어 · 오늘.
  - 1) 틀: `TPL.sentence`가 빈 글이 아니면 T = 그 틀(S 없음, AC-10717.4). 비었고 'hand'가 아니면 AC-10717.1 조건으로 S를 만든다. 조건이 안 맞으면 빈 목록.
  - 2) 묶음 학습: 바탕 + T로 `engine.render`(학습 덧씌움 포함) → (시술 코드 모음, `toPattern(우리 메모)`)로 나눔 → 1등 비트 모양 · 3번 · 2명 · 60% → 대표 진료 하나로 `autoLearn` → `when.codes ⊇ 묶음 코드`인 seen만 → AC-10704.6 거르기 → 학습 한도까지.
  - 3) 바뀜: S가 있으면 S + 학습 줄 전부를 Draft 하나(`sets` = `/TPL/sentence` + 줄마다 `learnPath(id)`, kind 'shape', AC-10717.3 — gate 뒤 같음 수가 3 이상 늘어야 함, `Draft`에 `minGain?: number`를 더해 `makeRunner`가 본다). S가 없으면 학습 줄마다 Draft 하나(kind 'line', label '묶음 문장', AC-10717.4).
- 차례: `buildFirst`는 차트 말(4-2의 5) 뒤에, `tuneLoad`는 지금 후보들 뒤에 `bundleDrafts`를 돌려 `run.add`에 넣는다. 둘 다 같은 Runner(gate · 거르기 · origin)를 쓴다.
- 'hand' 학습과 부딪는 줄(AC-10704.6 (바))은 그 줄만 버린다(S 묶음이면 남은 줄로 다시 잰다).

### 4-4. 메모에 안 쓰는 코드 제외 (`src/lib/precheck/memo/autoCodes.ts` 새, 순수, REQ-10718)
- 넓은 증거(`codeEvidence`: 비트 메모 하나 · 500자 미만, 빈칸 표시 있어도 듦)에서 사전에 없는 급여 코드의 '[코드 확인]'이 든 진료와 비트 메모에 그 약 이름 · 코드가 든 진료를 센다. 5% 이하로만 쓰는 코드는 CODEMAP `{ n, k: 'skip', rg: null }`(처방코드 탭 '제외'와 같음)로 묶어 바뀜 하나.
- 지금 증거는 빈칸 표시가 든 진료를 빼므로(AC-10701.5) 이 후보만 넓은 증거로 잰다: 넣기 전엔 그 진료들에 '[코드 확인]'이 남아 같음이 없고, 넣은 뒤 같아진 진료가 생긴다. 넣은 뒤 증거를 다시 고른다.
- 처음 만들기에서 증거가 0번이면(`firstDone` 거짓) 다음 불러오기에 다시 만든다(AC-10718.5).

### 4-5. 빈칸 표시가 남은 진료도 재료로 (REQ-10719)
- `evidenceVisits`는 우리 메모의 빈칸 표시로 진료를 빼지 않는다. 빈칸이 있는 진료는 '같음'이 될 수 없어 바탕 같음 수에 들지 않고, 그 줄을 병원 글로 바꾼 후보만 같음을 늘린다.
- `learnLines({ …, holes: true })`(저절로 맞추기의 `readEvidence`만): 옛 줄 빈칸 표시 + 새 줄에 빈칸 표시 없음 + 새 줄 숫자가 모두 옛 줄에 있음이면 'hole'로 건너뛰지 않는다. 숫자 조건이 사람이 그 진료 값(레벨 · 회차)을 채운 고침을 막는다(값이 학습에 굳지 않게). 사람 고침 학습은 그대로.
- `firstDone(state, today)`: 처음 만든 기록이 있고 visits > 0이고 (after > 0이거나, made 0이고 at이 오늘) — 같음 0으로 끝난 처음 만들기는 다음 불러오기에 다시 하되 아무것도 못 만들었으면 하루 한 번만.

### 4-6. 차트 시술 줄 그대로 · 안 쓰는 사유 문장 빼기 (`src/lib/precheck/memo/autoCopy.ts` 새, 엔진, REQ-10720)
- 까닭: 하이튼튼 세 번째 불러오기도 같음 0%. 비트 메모가 차트 시술 줄을 띄어쓰기까지 그대로 옮긴 글이었다(사진). 엔진은 줄을 다듬어(쉼표 앞 빈칸 지움 · '관절강내주사' → IA · 처방 이름 MRU 더함) 다시 짓는다. 2026-12-10 지어낸 병원(보내 준 지난 메모 모양 60번)도 지금 코드로 같음 0 → 0.
- 엔진: 한 줄 문장 틀 칸(`TPL.sentence`)에 새 말 `{차트시술}`(이 칸에서만). 새 설정 칸을 만들지 않는다(ADR-071 '`phrases`에 새 칸 없음'). `sentenceMemo`가 시술 줄 원래 글을 채우고, `fullTextBody`는 이 틀이면 `styleSides`를 건너뛴다. 시술 줄이 없으면 줄 모드로 그린다(빈 메모 방지).
- 저절로: `unusedReasonDrafts`(사유 칸마다) → `chartCopyDraft` 차례로 Runner(gate)에 넣는다. gate (가)~(라)는 그대로이고 '차트 시술 줄 그대로'는 그려 본 같음이 증거의 절반 이상일 때만 후보다. 넣은 뒤 묶음 한 문장(4-3)이 지금 틀 위에 묶음 학습(차트와 다르게 쓴 MBB 묶음)을 만든다. 묶음 학습의 굳은 값 검사(`frozen`)는 겹빈칸을 하나로 줄인 글과 견준다(손으로 친 겹빈칸이 '굳은 값'으로 잘못 걸려 MBB 묶음 학습이 모두 버려졌다 — 2026-12-10 지어낸 하이튼튼).
- 히알루로니다제: 엔진 · `autoTemplate` · Worker `holeChoices`의 연골주사 이름 짐작에서 '히알' · 'hyal' 뒤가 효소 이름이면 빼는 부정 앞보기(`히알(?!루?로니다제|우로니다제)`, `hyal(?!uronidase)`)를 쓴다(`drugRoles.ts`와 같은 뜻).

### 4-7. 옮길 때 고르기 · 다듬기 · 잇기 (엔진 `chartProcText`, REQ-10721)
- 옮길 줄: '시행'이 들고 시술 말(처방 시술 이름 · C-arm · Sono · 신경간내 · 관절강내)이 든 차트 줄(종류 상관없이). 없으면 옮기지 않고 병원 문구로 그린다(적기만 한 날 — 'MBB, bilateral T4/5/6').
- 다듬기: 첫 시술 시작 자리 앞 글의 마지막 이유 끝말('으로' · '로' · '되어' · '하여' 등)까지 떼고(이유 글. 약 이름 · '2차' 같은 한글은 이유 글이 아니다), 줄 끝 '#…' · '(t)' · '(LE:P)' 표시를 뗀다.
- 잇기: 한 줄 모드면 마지막 줄 말고 끝 '시행(함)'을 떼고 ', '로 잇는다(하이튼튼 비트 메모는 한 문장에 '시행함' 하나).
- 연골주사 날은 옮기지 않는다: 엔진 줄로 한 문장(연골주사 줄 먼저 · 나머지 시술 뒤 · 차트의 '시행함' 끝맺음), K-L 줄은 다음 줄.
- 끝맺음 · 빠진 시술: 틀 '{차트시술} 시행함'이면 차트 끝 '시행…'을 떼고 틀 끝맺음을 쓴다. 사전 시술 줄 `add: true`인 처방 코드 이름이 옮긴 글에 없으면 맨 끝(끝맺음 앞)에 ', 이름'. 둘 다 그 병원 비트 메모로 배운다(끝맺음 60% · 이름 80%). 그래서 메모에 안 쓰는 코드 제외(4-4)는 연골주사 약을 제외하지 않고 따로 연골주사 약 줄(cartilage 참) + 그 진료 시술마다 시술별 약 '빼기'로 넣는다(제외하면 연골주사 날을 못 알아보고, 안 정한 약이면 [약 확인]만 남는다). 이미 '제외'가 된 연골주사 약도 다듬기가 바꾼다. 비트 메모에 '{좌우} 슬관절 연골주사 N회차' · '{좌우} 슬관절 콘쥬란 N회차'처럼 늘 같은 회차 조각이 있으면 그 약 줄의 연골주사 문구(cartilageMemo)로 넣고, 이름 짐작에 안 맞는 약(콘쥬란)은 이 조각이 있을 때만 연골주사 약으로 본다. 그 진료 90% 이상이 똑같은 K-L 줄을 쓰면 그 줄도 문구 다음 줄로 넣는다.
- 차트가 처방보다 적게 적은 날(비트 메모는 처방대로)도 그대로 옮기고, 같은 처방 · 같은 차트 모양이 되풀이되면 묶음 배우기(4-5)가 비트 메모 모양으로 바꾼다. 한 번뿐인 모양은 사람이 고치고 [앞으로도 이렇게]로 가르친다.
- 하이튼튼은 차트 시술 문장 앞에 이유 글을 쓰고 끝에 표시를 달지만 청구 메모에는 시술 부분만 쓴다(사진 2026-12-10).

## 5. 다듬기 · 물음 (`src/lib/precheck/memo/autoTune.ts`, REQ-10705)
- `tuneLoad(input, engine)`: `input = { month, phrases, state, on, today, forbidden, stop }`.
- 증거 = `evidenceVisits(month, phrases, state.changes, engine)`. 진료마다 `normMemo` 같음이면 '같음'. 다르면 `learnLines`로 줄을 가른다: `style`이 있는 줄 → (가) 모양 — 열쇠 = 그 칸 경로 + 새 값; `skip === null`인 시술 줄 → (나) 틀 — 엔진 칸(`templateFieldOf`) + `toEngineTemplate` 틀(처음 만들기 3)과 같음); 그 밖 skip(value · hole · drug · many · space · revert · personal · empty)은 배우지 않는다(차트 말 짝만 AC-10705.6으로 셈).
- 후보 · 물음 규칙은 AC-10705.2~.5. 자리 진료 수(`of`)는 그 코드가 든 증거 진료 수(모양은 그 칸 글이 우리 글에 나오는 증거 수). 'auto' 칸은 다시 바꿀 수 있고 'blank'는 채울 수 있다.
- 물음 열쇠 `key` = `kind + ':' + 칸 경로`. 보이는 글: split의 a · b = 두 틀을 `fillSample`로 채워 앞뒤 같은 낱말(빈칸으로 끊음)을 뗀 글(30자, 빈 글이면 채운 글 통째 30자), 모양 물음은 `SHAPE_SAMPLES` 글. hand의 a = 지금 칸 틀, b = 직원 고침 틀을 각각 `fillSample`로 채운 글. label · what은 AC-10705.4.
- `pending`은 `gate`를 지난 후보만(바탕 = 지금 설정, 겹쳐 잰 차례 그대로). 다음 불러오기 처음에 `applyPending`이 CAS로 넣다가 막히면 멈춘다(설계 6.10-4 — 다시 재지 않는다).
- `months`: 증거 진료를 진료 달(`visit.month`)마다 `{ v, e }`. eval의 `from` · `to`는 `month.period`의 두 끝. `on`이 거짓이면 셈만(AC-10705.7).

## 6. 청구 기준 경고 (`src/lib/precheck/memo/autoWarn.ts`, REQ-10706)
- `MEMO_MUSTS`(코드 안 상수): `{ ruleId: 'HY-11', target: '연골주사', need: 'K-L 등급', match: { role: 'cartilage' }, test: /K-?L|등급|grade/i }`, `{ ruleId: 'LA-21', target: '신경차단술', need: '좌우', match: { group: 'la_all' }, exclude: ['LA321', 'LA322', 'LA357'], test: /\b(Rt|Lt|Both|Bil)\b|우측|좌측|양측|오른|왼/i }`. `match.role`은 약 역할 표(`drugTablesOf`의 roles)로, `match.group`은 rules.json `code_groups`로 그 진료를 고른다(Worker가 `codesOf(match)`를 넘김). `exclude` 코드만 든 진료는 세지 않는다(중심부 차단은 좌우가 없음).
- `memoWarns({ evidence, engine, phrases, history, codesOf })`: AC-10706.2. `title`은 rules.json 그 규칙의 `title` 글 그대로, `code`는 그 증거 진료에서 가장 많이 나온 맞는 코드.

## 7. Worker (`src/workers/precheck/autoJobs.ts` 새, `jobs.ts`, `learnJobs.ts`, `src/types/precheck.ts`, REQ-10707)
- 메시지(`src/types/precheck.ts`): 화면 → Worker `{ type: 'memoAutoOn'; on: boolean }` · `{ type: 'memoAutoBuild'; ask: number; load: number; phrases: Phrases | null; state: MemoAutoState | null; since: string | null; today: string }` · `{ type: 'memoAutoTune'; ask: number; load: number; phrases: Phrases | null; state: MemoAutoState | null; on: boolean; today: string }`. Worker → 화면 `{ type: 'memoAutoBuild' | 'memoAutoTune'; ask; load; ok: true; result } | { …; ok: false }`. `LearnAutoMessage`에 `ask?: AutoRule[]` · `valueKinds?: ValueKind[]`.
- `autoJobs.ts`: `makeAutoEngine(month, tables, holder)`(엔진 = `createMemoEngine(phrases, { ...tables, roles, cartilageNames })`, 글 = `overlayVisit(visit, engineText, learnSetup(phrases), true, { facts, today })`의 text, `origins` = 그 덧씌우기의 줄 출처 — 지금 editMemo가 `postLearnAuto`에 넘기는 재료와 같은 셈), `runBuild` · `runTune`(시간 재기 · `stop` = 시간 넘음 또는 새 `loadStart` 표시). 금지어는 `postMemoBook`과 같은 셈(이름 2자 이상 · 차트번호 6자 이상, 앞 0 뗀 글도)을 함수 하나로 빼 함께 쓴다.
- `jobs.ts`: 세 메시지 받기를 if 사슬에 더한다. `memoAutoOn`은 `learnSetup` 옆 표시 하나(`autoOn`)에 둔다. 새 `loadStart`는 진행 중 build · tune을 멈춘다(답은 `ok: false`).
- `learnJobs.ts` / editMemo(지금 `postLearnAuto`): `autoOn`이면 후보(`seen`) 대신 `ask`(그 고침으로 지금 학습할 줄 — `saveLearned` 모양 `LearnedDraft`, 번호 · 날짜 없음)를 싣는다. 값만 고친 줄 종류는 `diffLines` 짝 줄의 `lineSlots`를 견줘 다른 칸(좌우 · 부위 · 레벨, 그 진료 약 이름이 들거나 빠진 줄은 '약')으로 `valueKinds`. `misses` · `reverted` · `style` · `personal` · `lines`는 그대로.

## 8. 저장소 (`src/lib/storage/memoAuto.ts` 새, `claimSettings.ts`, REQ-10708)

### 8-1. 읽기 · 쓰기 바탕
- 표 `claim_memo_auto` 한 줄: `select('auto_on, origin, changes, blocked, pending, asks, last_eval, months, updated_at').maybeSingle()`. `checkMemoAuto(row)`: AC-10708.1 — 뼈대(열쇠 · 종류 · 수 · 날짜 · 한도 · 바이트) + 보이는 글만 300자 · `personalHit`. `edits[].before/after`는 자유 JSON이라 값 하나 4,000바이트만 본다(1,000자 틀 · 학습 줄 객체 · 바코드 든 CODEMAP 값이 줄을 깨지 않게). 쓰기 거르기(AC-10708.8)는 같은 함수 조각(`visibleTexts(row)` · `editValues(row)`)을 써 읽기와 범위가 같다. 모양이 틀리면 `'broken'` → 자기 의원은 `resetMemoAuto(sb, today)`(AC-10708.9 — `auto_on`과 검사를 지나는 `last_eval` · `months`만 남기고 빈 바른 모양 + 'reset' 바뀜 한 줄, CAS 쓰기)로 고친 뒤 그 줄로 잇는다(조용히 끈 채 두지 않음). 보는 중이면 다시 쓰지 않고 오류.
- 쓰기는 모두 `updated_at` CAS: 줄이 있으면 `.update(칸).eq('hospital_id', id).eq('updated_at', 읽은 값).select('hospital_id')`가 0줄이면 다시 읽어 같은 고침을 한 번 더, 또 0줄이면 실패. 줄이 없으면 `.insert(칸)`(23505면 다시 읽어 한 번 더). 쓰기 전 `tidyState`(한도) · AC-10708.8 거르기.
- 병원 문구 CAS: `claim_hospital_settings`를 `hospital_id, phrases, updated_at`으로 읽고 같은 방법으로 `phrases`만 쓴다(쓰기 전 `validatePhrases` · `overLearnLimit` — 못 지나면 쓰지 않음, 'failed').
- `readFirstEntered(sb)`: `claim_day_counts`에서 `entered > 0` 줄을 `visit_date` 오름 차례 1줄.

### 8-2. 처음 만든 것 · 넣기 · 다듬기 저장
- `saveFirstBuild` · `applyPendingNow` · `saveTune`: AC-10708.2~.4. 병원 문구를 먼저, 그다음 `claim_memo_auto`. 병원 문구는 썼는데 줄 쓰기가 실패하면 줄 없이 둔다 — 다음 불러오기 때 `ownerOf`는 그 칸을 기본값과 다른 값으로 보아 'hand'가 되므로 프로그램이 다시 건드리지 않고(안전한 쪽), 처음 만든 기록이 없어 다시 만들어도 'blank' 칸이 없어 아무것도 안 넣는다. 화면에는 알리지 않는다.

### 8-3. 사람이 정한 칸 적기 (AC-10708.6)
| 저장 함수 (claimSettings.ts) | via | 비고 |
| --- | --- | --- |
| `writeHospitalSettings(sb, input, { before })` | settings | 설정 [저장]. before 없으면 적지 않음(지금 부르는 곳 그대로) |
| `adminSavePhrases(sb, phrases, { before })` | admin | `admin_save_memo_auto(null, { origin, changes })`로 적음 |
| `startHospitalSettings` | first-run | 처음 질문 |
| `saveLearned` | learn | [앞으로도 이렇게] · 학습 창 [저장] · 처음 학습 바로 학습 |
| `saveLearnEdit`의 바로 학습(now) | first-learn | 후보 → 학습(끈 병원)은 적지 않음 — 그 병원은 꺼 둠 |
| `applyStyleChange` | style | [모든 메모에] |
| `saveDrugChoice` | drug | 약 [앞으로도] |
| `revertLearned` · `undoLearnEdit` | revert-learn | 사람이 학습을 되돌림 |
- 적기는 `noteHandSave(sb, before, after, via)`(memoAuto.ts) 하나로 하고 실패는 삼킨다. 보는 중이면 정의자 함수로, 아니면 8-1 CAS로.

### 8-4. 화면 단추 · 관리자 목록
- `revertMemoAuto(sb, changeId)` · `answerMemoAsk(sb, askId, pick)` · `setMemoAutoOn(sb, on)` · `markMemoAutoSeen(sb, ids)`: AC-10708.5. 결과 `{ phrases, state } | 'changed' | 'done' | 'fixed'`, 실패는 `MemoAutoError`. 보는 중인지는 지금 `viewKey`(보기 열쇠 있음)로 안다.
- `readMemoAutoList(sb)`: AC-10708.7. 이번 달 = `todayInKorea().slice(0, 7)`.

## 9. DB (`supabase/migrations/20261210100000_memo_auto.sql`, REQ-10709)
- 머리 글은 memo_book.sql 틀(실행 · 먼저 들어가 있어야 할 것 · 두 번 붙여도 그대로 · 관문 · 무엇을 왜 · 권한).
- 표 `public.claim_memo_auto`(`create table if not exists`): `hospital_id uuid primary key default public.my_hospital_id() references public.hospitals(id) on delete cascade`, `auto_on boolean not null default true`, `origin jsonb not null default '{}' check (jsonb_typeof(origin)='object')`, `changes` · `blocked` · `pending` · `asks jsonb not null default '[]' check (jsonb_typeof(…)='array')`, `last_eval jsonb check (last_eval is null or jsonb_typeof(last_eval)='object')`, `months jsonb not null default '{}' check (jsonb_typeof(months)='object')`, 크기 check `octet_length(origin::text)+octet_length(changes::text)+octet_length(blocked::text)+octet_length(pending::text)+octet_length(asks::text)+octet_length(coalesce(last_eval,'null'::jsonb)::text)+octet_length(months::text) <= 1000000`, `updated_at timestamptz not null default now()`.
- `touch_updated_at` 트리거. RLS 켬. `revoke all … from public, anon, authenticated`; `grant select`, `grant insert (auto_on, origin, changes, blocked, pending, asks, last_eval, months), update (같은 여덟)` to authenticated.
- 정책: '승인된 내 병원 줄만'(for all) · '관리자 보는 의원 읽기'(for select, `admin_view_hospital_id()`) · restrictive '보는 중에는 그 의원만 · 쓰기 없음' — memo_book.sql 글 그대로.
- 주 관리자 병원 줄: `insert into public.claim_memo_auto (hospital_id, auto_on) select h.id, false from public.hospitals h join public.admins a on a.user_id = h.owner_id where a.is_owner on conflict (hospital_id) do nothing`.
- `admin_save_memo_auto(p_phrases jsonb, p_auto jsonb) returns void language plpgsql security definer set search_path = ''`: 1) admins 줄 없음 → 42501 2) `admin_view_hospital_id()` null → 42501 3) `p_phrases`가 null도 객체도 아님 · `p_auto`가 null이거나 객체 아님 · `p_auto` 열쇠가 `auto_on` · `origin` · `changes` · `blocked` · `pending` · `asks` 밖 · 종류 틀림(`auto_on` boolean, `origin` object, 나머지 array) → 22023 4) `p_phrases`가 객체면 `admin_save_hospital_phrases`와 같은 insert … on conflict 5) `p_auto`가 빈 객체가 아니면 `insert … (hospital_id) values (v) on conflict do nothing` 뒤 `update … set auto_on = coalesce((p_auto->>'auto_on')::boolean, auto_on), origin = coalesce(p_auto->'origin', origin), …`. - `admin_memo_auto_list() returns table (hospital_id uuid, auto_on boolean, last_eval jsonb, months jsonb, auto_month int, undone_month int, asks_open int) language plpgsql stable security definer set search_path = ''`: admins에 `(select auth.uid())` 줄이 없으면 42501(줄 없이 끝남), 있으면 `return query select …`. 이번 달 = `to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM')`. `auto_month` = `changes` 가운데 `who = 'auto'`이고 `kind <> 'reset'`이며 `left(at, 7)` = 이번 달 수, `undone_month` = `left(undone, 7)` = 이번 달 수, `asks_open` = `answer` 없는 물음 수. `hospitals.status = 'approved'`만.
- 새 함수 둘 모두 `revoke all on function public.admin_save_memo_auto(jsonb, jsonb) from public, anon, authenticated; grant execute on function public.admin_save_memo_auto(jsonb, jsonb) to authenticated;` · `revoke all on function public.admin_memo_auto_list() from public, anon, authenticated; grant execute on function public.admin_memo_auto_list() to authenticated;`. RLS 시험은 anon 역할로 둘을 불러 권한 오류, 관리자 아닌 원장으로 불러 42501 · 줄 없음을 본다(AC-10709.4 · .5).
- 관문: SQL 먼저, 사이트 다음. 넣기 전 새 사이트: `readMemoAuto` 실패 → 저절로 맞추기를 하지 않고 지금처럼 불러옴(띠 없음), 설정 [저절로 바뀐 것]은 오류 카드, 관리자 칸은 '—'. 사람 적기는 삼킴.

## 10. 브라우저 보기 거르기 (`src/lib/supabase/viewKey.ts`, AC-10709.6)
- `VIEW_READ_RPCS`에 `admin_save_memo_auto`를 더한다(`admin_save_hospital_phrases`처럼). `admin_memo_auto_list`는 관리자 화면(보는 중 아님)에서만 부르므로 더하지 않는다.

## 11. 화면

### 11-1. 청구 탭 차례 (`src/components/claim/useMemoAuto.ts` 새, `ClaimScreen.tsx`, `claimLoad.ts`, `DateStep.tsx`, REQ-10711)
- `useMemoAuto(channel)` → `{ beforeCheck(load): Promise<void>, afterCheck(load): Promise<void>, bands: AutoBandState | null, revert, answer, closeFirst }`. 데스크(`useDesk()`) · 보는 중이면 둘 다 바로 끝.
- `runCheck`(ClaimScreen)는 load가 마지막으로 다룬 load와 다를 때만 `beforeCheck`를 먼저 부르고(그다음 지금처럼 `readServerSettings` → `runClaimCheck`), 점검이 성공하면 `afterCheck`. [다시 점검]은 둘 다 부르지 않는다.
- `claimLoad.ts`: `askMemoAutoBuild(channel, payload)` · `askMemoAutoTune(channel, payload)`(지금 묻고 답 받는 틀, 답 번호 `ask`) · `sendMemoAutoOn`.
- `DateStep.tsx`: `LoadingStep`에 `'learn'`(라벨 '지난 메모로 이 병원 쓰는 법 익히기')을 '점검' 앞에 더한다. 처음 만들기를 할 때만 그 단계를 보인다(다른 불러오기의 단계 줄은 지금 그대로).
- 띠의 [되돌리기] · 물음 답이 성공하면 그 load로 다시 점검(`runCheck`) — 설정이 바뀌어 메모가 다시 만들어진다.
- 켜고 끄기는 다음 [자료 불러오기]부터 청구 탭에 반영된다(13절).

### 11-2. 띠 (`src/components/claim/memo/AutoBand.tsx` 새, `MemoPanel.tsx`, REQ-10711.4~.9)
- `AutoBand`는 `bands`(물음 · 경고 · 안 본 바뀜 · 처음 만듦 | 적음)와 단추 콜백만 받는 그리기 부품. 자리 = 메모 확인 단계 표시 아래 · 도구 줄 위(MemoPanel 새 prop `autoBand?: ReactNode`, `hideDefaultBand?: boolean`).
- 색: 알림 · 물음 = `LEARN_BLUE` 계열(accent-soft), 경고 = warning-soft + '!' 기호, 성공 = positive. 빨강 없음. 시안 클래스는 Tailwind 토큰으로(UI_GUIDE).
- 띠 펼침 표(바뀐 것 · 처음 만듦)는 4줄까지, `{…}` 칸은 `text-accent` 글자. 처음 만듦 띠는 [닫기] 전까지 불러올 때마다 남는다(`seen` 없는 group 'first' 바뀜이 있을 때).
- 조사: 단추 '[{a}로/으로]'는 `src/lib/calendar/josa.ts`의 '로/으로'(마지막 글자가 영문 · 숫자면 읽는 소리 기준이 아니라 '로' — 시안 'Rt knee로').

### 11-3. 고친 자리 (`useLearned.ts`, `MemoPanel.tsx` LearnBandView, REQ-10712)
- `LearnBand`에 phase `'ask'`(ask 줄 · 줄 보기) · `'askSaved'` · `'askOnce'`, `BandNote`에 `valueKinds`. 'ask'일 때 지금 'waiting' · 'learned' · 'autoOff' 글은 그리지 않는다.
- [앞으로도 이렇게] = 지금 '바로 학습'(now) 길(`saveLearned({ add })` → Worker `learnRules`) 그대로, 성공 글만 다르다.

### 11-4. 설정 [저절로 바뀐 것] (`src/components/settings/phrases/AutoTab.tsx` 새, `HospitalPhrases.tsx`, `why.ts`, REQ-10713)
- `why.ts` `PhraseTab`에 `'auto'`, `PHRASE_TAB_LABELS.auto = '저절로 바뀐 것'` → `/settings?ptab=auto`는 지금 `phraseOpenOf`로 열린다.
- `HospitalPhrases`: TABS 끝에 auto. 이 묶음에서는 맨 아래 [저장] 줄을 그리지 않는다(누르면 바로 저장). 묶음 열 때 `readMemoAuto`(보는 중이면 보는 의원 줄; `'broken'`이면 자기 의원은 `resetMemoAuto` 뒤 그 줄, 보는 중은 오류 카드), 칩 '새 n' = `seen` 없는 'auto' 바뀜 수. `fixed` · `reset` 줄은 [되돌리기] 대신 13절 글.
- [되돌리기] · 물음 답이 성공하면 받은 `phrases`로 병원 문구 칸 값을 바꾸되, 아직 저장 안 한 고침이 있는 칸은 그대로 둔다(지금 `merge.ts`의 '다시 읽고 고친 칸만 얹음' 길).
- [저장](자기 의원 · 보는 중): 저장 전 설정을 `before`로 넘긴다(8-3).

### 11-5. 관리자 칸 (`src/components/admin/AdminApplications.tsx`, `src/components/admin/MemoAutoCells.tsx` 새, REQ-10714)
- `MemoAutoCells.tsx`: `statusCell(row)` · `pctCell(row)` · `autoCell(row)` · `sortRows(rows, list, dir)` — 순수 글 정하기 + 칸 그리기. `AdminApplications`는 승인 탭에서 `readMemoAutoList`를 한 번 부르고 `APPROVED_COLUMNS`의 '동작' 앞에 세 칸(너비 w-40 · w-30 · w-28)을 더한다(`APPROVED_MIN`을 그만큼 넓힘).
- [보기]: 지금 이름 단추의 `startView(row, origin)`에 갈 곳 인자를 더해 `/settings?ptab=auto`로.

### 11-7. 기본 탭 '한 줄 문장 틀' 칸 (`src/components/settings/phrases/BasicTab.tsx`, REQ-10717.7 · .8)
- '줄 나눔' 고르기 바로 아래에 `TemplateField`(사유 문장 탭과 같은 부품 — 토큰 조각 · 오류 글) 한 칸: label '한 줄 문장 틀', path 'TPL.sentence', 도움 글 '(비우면 시술마다 줄을 나눠요 · 예: {좌우} {시술목록} 시행함)'. 값은 `withTpl(draft, 'sentence', value)`.
- `why.ts` `FIELD_PLACE`에 `TPL.sentence` → 기본 탭 '한 줄 문장 틀'(TASK-6).

### 11-6. 오류 글 (`src/types/errors.ts`, `src/lib/errors.ts` — TASK-1이 만든다)
- `'E-MEMO-AUTO-FAILED'`: 무엇 '메모 설정 저절로 맞추기 기록을 읽거나 저장하지 못했어요', 어떻게 '잠시 뒤 다시 해 주세요. 계속되면 오류 번호와 함께 문의해 주세요.' 이 기능의 새 오류 번호는 이것 하나이고, 2단계 TASK-4 · TASK-7이 따로 컴파일되도록 1단계에서 넣는다.

## 12. 문서 (REQ-10710)
- docs/ADR.md `### ADR-071: 청구메모 설정 저절로 맞추기 — 칸 주인 · 바뀜 기록 · 잰 숫자를 서버 표 claim_memo_auto에 · 관리자 정의자 함수 둘` — 맥락(설계 1 · 5절, 사용자 2026-12-10) · 결정(표 · 칸 · 틀 글은 2명 · 3번 이상만 · phrases에 새 칸 없음 · 보는 중 쓰기 정의자 함수 · 목록은 숫자만 정의자 함수) · 이유(옛 화면 PC가 막히지 않게 · 사람 칸 보호 · 되돌리기 · 관리자 숫자) · 대안(phrases 안에 두기 — 옛 화면이 모르는 칸이라 거절 · 브라우저 저장소 — 다른 PC가 못 봄 · 서버에서 셈 — 차트 글이 나감) · 트레이드오프(틀 글이 서버에 감, 1명 · 2번 이하 글은 안 감, 지난 환자 이름이 2명 이상 같은 틀에 들 일은 거르지 못함 — ADR-070과 같음, 관리자 쓰기는 CAS 없음). ADR-021 · ADR-046 끝에 `**바뀜(ADR-071)**:` 한 줄씩.
- CLAUDE.md 아키텍처 규칙 끝(ADR-070 줄 뒤)에 한 줄: `- 예외 (ADR-071): 메모 설정 저절로 맞추기(\`specs/memo-auto\`)만 — 청구 [자료 불러오기] 때 Worker가 우리 메모와 비트에 들어간 메모를 견줘 만든 병원 문구 고침과, 칸 주인(사람 · 프로그램) · 바뀜 기록(무엇 · 전 · 뒤 틀 글 · 근거 수) · 막은 열쇠 · 다음에 넣을 것 · 물음 · 잰 숫자 · 달마다 숫자를 서버(\`claim_memo_auto\`, 병원마다 한 줄, RLS 그 병원 원장 + 관리자 보기 읽기)에 둔다. 틀 글은 서로 다른 환자 2명 이상 · 진료 3번 이상에서 나온 것만이고 이름 · 차트번호 · 진료 날짜 · 차트 원문은 두지 않으며, 전화 · 주민번호 · 메일 모양이나 불러온 환자 이름 · 차트번호가 든 글은 뺀다. \`phrases\`에는 새 칸을 더하지 않는다. 관리자는 보는 중 정의자 함수 \`admin_save_memo_auto\`로 그 의원 병원 문구와 이 표 몇 칸만 쓰고, 목록 숫자는 \`admin_memo_auto_list\`(숫자만)로 읽는다`.
- docs/ARCHITECTURE.md DB 표 목록 `claim_memo_books` 줄 뒤에 `claim_memo_auto` 한 줄(칸 · 권한 · 관리자 보기 읽기 · 함수 둘 · 주 관리자 병원 끔 · migration · ADR-071, specs/memo-auto).
- plan.md 2-1 관리자 보기 줄 끝에 '(메모 설정 저절로 맞추기 기록은 읽고, 되돌리기 · 물음 답 · 켜고 끄기는 한다 — 2026-12-10, ADR-071)'.
- 다른 판 예외 줄 목록을 단언하는 시험 넷(`src/googleLinkDocs.test.ts` · `src/revisitDocs.test.ts` · `src/sunapShareDocs.test.ts` · `src/memoBookDocs.test.ts`)에 `'- 예외 (ADR-071)'`를 더한다.

## 13. 화면 글 · 시안과 다른 점(기본값)
- 바뀐 것 표 '사람' 줄의 근거 작은 글 '환자C · 12/05 진료'는 쓰지 않는다(환자 이름 · 진료 날짜는 서버에 두지 않음). 근거는 via 글만: learn '고친 자리에서 [앞으로도 이렇게]', ask '청구 탭 물음에 답함', settings '설정 화면에서 [저장]', admin '관리자가 [저장]', first-run '처음 질문', first-learn '처음 학습 [고치기]', style '[모든 메모에]', drug '약 [앞으로도]', revert-learn '학습 되돌림'.
- 근거 글(시안 그대로, 요구사항에 정함): 처음 만듦 모양 '지난 메모 {of}건 중 {n}건이 이렇게 씀', 처음 만듦 처방 문구 · 원장님마다 '진료 {of}번 중 {n}번이 이렇게 씀', 차트 말 '진료 {of}번 중 {n}번이 짝', 다듬기 '진료 {of}번 중 {n}번 이렇게 고침'. 작은 글 '환자 {p}명'(모양은 '환자 {p}명 · 처방 {k}가지'). 숫자는 모두 세 자리마다 쉼표('1,240', `toLocaleString('ko-KR')`).
- 무엇 칸 이름: 처방 문구는 '{코드} {CODEMAP 이름 n}'(시안 'KK062 건초내주사'처럼 — 이름은 그 병원 처방코드 탭 이름이라 시안 글과 다를 수 있음), 원장님마다는 그 뒤에 ' · {원장님 이름}', 모양은 항목 이름표(4-2절), 차트 말은 '차트에 ‘{w}’'.
- 차트 말 줄: before는 처음 만들기 '(없음)', 다듬기에서 엔진 부위가 빈칸이면 '부위를 빈칸으로 둠', 아니면 '부위 {지금 부위 글}'; after '부위 {한글}({영문})'(시안 '부위 손목(wrist)'). 이 줄은 `ex`가 없다.
- 틀 글의 칸 이름은 엔진 토큰 그대로 보인다: 시안의 `{약}`은 화면에서 `{약제}`다(엔진 토큰 이름). `{좌우}` · `{부위}` · `{레벨}` · `{회차}`는 같다. 시안의 `{수량}` · `{분}`은 그 칸 틀에 그 토큰이 있을 때만 보인다.
- 보기 글 `ex`는 정해 둔 보기 값(4-1절 `SAMPLE_VALUES` — 'Rt' · 'knee' · 'L4,5' · '2' · '하이알')으로만 채운다. 그래서 시안의 '예: Rt wrist TS 주사 시행 (트리암시놀론 10mg)'은 화면에서 '예: Rt knee TS 주사 시행 (하이알)'처럼 보인다(어느 진료 값도 서버에 가지 않게).
- 물음: 시안 모양 그대로 구체적인 보기 글을 쓴다 — split은 두 틀을 보기 값으로 채운 뒤 다른 곳만 남긴 글(예 '직원마다 다르게 써요: ‘Rt knee’ 12번 / ‘knee Rt’ 9번 — 하나로 정해 주세요'), hand는 지금 칸 틀 · 직원 틀을 보기 값으로 채운 글(시안 '설정은 ‘MBB L4,5 Rt’인데 직원은 ‘MBB Rt L4,5’로 고쳐요(진료 7번 중 6번)'). 모양 물음 글은 '직원마다 다르게 써요: ‘{a 보기}’ {n}번 / ‘{b 보기}’ {n}번 — 하나로 정해 주세요'이고 보기는 `SHAPE_SAMPLES`(예 좌우 표기 'Rt knee' / '우측 무릎' — 시안 a1과 같은 모양), 단추 '[{a 보기}로/으로]' '[{b 보기}로/으로]', 작은 글 '정하기 전엔 많이 쓴 쪽으로 써요.'. 물음 종류 글은 처방 문구면 '처방 문구'(hand는 '처방 문구 · 원장님이 정한 문구'), 모양이면 '글 모양'이다 — 시안의 '처방 문구 · 무릎 좌우 표기'처럼 사람이 붙인 설명은 만들지 않는다.
- 경고의 규칙 이름은 rules.json `title` 그대로다(시안의 '연골주사 메모의 K-L 등급·회차'는 보기 글 — HY-11은 'K-L 4등급 기록·무릎 X선 근거').
- 시안에 없는 상태 글: 설정 묶음 `last_eval` 없음 '아직 잰 것이 없어요. 청구 탭에서 [자료 불러오기]를 하면 재요.', 되돌리기 'changed' '그 뒤에 이 칸을 고쳐서 되돌리지 않았어요.', 되돌릴 수 없을 때(`fixed`) '값이 커서 여기서는 되돌릴 수 없어요. 설정에서 손으로 고쳐 주세요.', 기록을 다시 쓴 줄(`reset`, 시스템 줄 — 처음부터 본 것으로 적어 띠 · '새 n' 칩 · 관리자 '저절로 바뀐 것' 수에 안 들어감) 설정 목록 '모두'에만 종류 '기록' · 이름 '기록을 새로 시작함' · 누가 '—'(전 · 뒤 · 근거 빈칸, 되돌리기 없음), 불러오기 진행 단계 '지난 메모로 이 병원 쓰는 법 익히기', 값만 고친 종류가 여럿이면 '·'로 잇는다('이 환자만 다른 좌우·레벨이라 배우지 않아요.').
- 관리자 '메모 설정 상태' 칸은 기준 설계 6.7의 '두 칸'에 없지만 시안에 있어 넣는다. [보기]도 시안대로 동작 칸에 둔다.
- hand 물음의 [그대로]는 그 고침을 막는다(다시 묻지 않음). 시안에는 답한 뒤 글만 있다.
- 켜고 끄기는 다음 [자료 불러오기]부터 청구 탭(띠 · [앞으로도 이렇게])에 반영된다. 시안의 '숨어요'는 그때부터다.
- 처음 만듦 띠의 '그 밖에 {n}개를 더 만들었어요' 줄은 바뀜이 4개 넘을 때만 보인다.
- 띠 '이번 기간 메모의 {a}%가 그대로 나와요(전에는 {b}%)'의 % 숫자는 증거 진료로 잰 버림 값이다(설정 탭 막대와 같은 셈).

- 기본 탭 '한 줄 문장 틀' 칸은 시안에 없다: 이미 있는 칸(엔진 `TPL.sentence`)을 옆 칸과 같은 모양으로 꺼낸 것이라 시안을 따로 만들지 않았다(2026-12-10, 사용자에게 하이튼튼 설정 안내 중 '오늘 기능과 함께'로 알림).

## 14. 시험
- 순수(TASK-1 · 3): `autoFields.test.ts`(경로 · 주인 · 해시 · lastTouch · byProc 열쇠의 코드, AC-10701.1 · .2 · .4) · `autoMeasure.test.ts`(normMemo · 증거 — 빈 메모 · 빈칸 표시 진료 뺌, gate — 11-29 회귀 AC-10702.4, 바뀜 없음 · 증거 4번 후보 뺌 AC-10702.6) · `autoState.test.ts`(AC-10703 전부 — 넣다 막히면 멈춤, 큰 값 big · fixed, 바이트 자르기) · `autoText.test.ts`(화면 글). 
- `autoTemplate.test.ts`(TASK-3): 진짜 엔진(`createMemoEngine`)으로 `templateFieldOf`가 고른 칸에 틀을 쓰면 그 코드 줄이 바뀌는지(CODEMAP memo · byProc · iaEtc · ara 각각), `toEngineTemplate`의 1차/2차/3차 → `{회차}`(ara · cartilageMemo 칸만, byProc · memo 칸은 후보 없음 AC-10704.11), 날짜 든 줄 → null · 'L4/5' · 'C5/6'은 날짜 아님, 약 이름 → `{약제}`(허용 칸만), `fillSample`이 보기 값만 씀.
- `autoBuild.test.ts`(지어낸 이력 · 진료 · 가짜 엔진, 진짜 엔진 한 벌): AC-10704 전부(.9 빈칸 채움 · 약 넣음 · 회차 모음 · 날짜, .10 ex에 진료 값 없음), 세 병원 `validatePhrases` AC-10704.8 · AC-10715.2. `autoTune.test.ts`(AC-10705, learnLines skip 줄은 후보 아님, 물음 글이 보기 값). `autoWarn.test.ts`(rules.json 실제 파일 · LA321만 든 진료는 안 셈, AC-10706).
- 저장소(TASK-4): `memoAuto.test.ts`(가짜 sb: check 거절 경우 · 읽기 · 쓰기 거르기 범위가 같음 — 1,000자 틀 · 학습 줄 객체 · 바코드 '8806…' CODEMAP 값은 지나고 전화 모양 보이는 글은 빠짐(AC-10708.8) · 바이트 한도 · CAS 다시 한 번 · broken → reset 한 줄 · 보는 중 broken은 오류 · 보는 중 rpc 몸 · 끄기 pending 비움 · fixed 결과 · 목록 바꿈) · `claimSettings.test.ts`(저장 함수마다 via · 실패 삼킴 · 셈 저장은 안 적음).
- DB(TASK-2): `supabase/memoAuto.rls.test.ts`(PGlite: 표 · 권한 · 정책 · 데스크 0줄 · 보는 중 · 주 관리자 끔 줄 · 함수 둘 42501/22023 · anon 실행 권한 없음 · 관리자 아닌 원장 목록 42501 · `auto_month`가 reset 줄을 안 셈 · 두 번 돌리기). `viewKey.test.ts`.
- Worker(TASK-5): `autoJobs.test.ts`(시간 넘음 · 새 loadStart · 오류 → ok:false) · `jobs.test.ts`(메시지 차례: check → memoBook → memoAutoTune 답) · `learnJobs.test.ts`(autoOn ask · valueKinds · 끈 병원 그대로). `src/memoAutoGuard.test.ts`(AC-10715.1 · .3 — 날짜 든 줄 · 증거 진료 값으로 채운 줄이 몸통에 없음, memoBookGuard 틀).
- 화면(TASK-6 · 7 · 8): `AutoTab.test.tsx` · `HospitalPhrases.test.tsx` · `why.test.ts` · `fieldPlace.test.ts` · `AdminApplications.test.tsx` · `MemoAutoCells.test.tsx` · `AutoBand.test.tsx` · `MemoPanel.test.tsx` · `useLearned.test.ts` · `useMemoAuto.test.ts` · `ClaimScreen.test.tsx` · `claimLoad.test.ts` · `DateStep.test.tsx` — 글자는 요구사항 · 13절 글 그대로 단언.
- 문서(TASK-2): `src/memoAutoDocs.test.ts`(12절 글이 네 문서에 있음) + 예외 줄 시험 넷.

## 15. 위험
- 메모가 덜 맞게 되는 것(11-29): 모든 넣기는 `gate`(전체 · 묶음마다 같음 수가 줄지 않음 · 바뀌는 메모 1개 이상 · 자리 증거 5번 이상)를 지난다. 넣을 때는 다시 재지 않지만 CAS로 그 사이 바뀐 칸을 만나면 거기서 멈춘다(겹쳐 잰 차례를 깨지 않음). 잰 진료는 불러온 기간뿐이라 드문 처방은 증거가 적어 바뀌지 않는다(안전한 쪽).
- 학습하지 말아야 할 고침을 배우는 것: 처음 만들기 · 다듬기 모두 지금 학습과 같은 `learnLines` 배우지 않는 줄 규칙(빈칸 채움 · 값만 · 약 넣음 · 되돌림 · 빈칸 · 칸 여럿)을 쓴다.
- 엔진 칸을 잘못 고름: `templateFieldOf`는 엔진 고르는 차례를 따라 하지만 엔진과 어긋날 수 있다. 어긋나면 그 후보는 증거 메모를 바꾸지 못해 `gate`가 뺀다(AC-10702.6). `autoTemplate.test.ts`가 진짜 엔진으로 칸 종류마다 맞춰 본다.
- 속도: 처음 만들기는 후보마다 다시 그린다. 학습 줄 후보는 덧씌우기만 다시 하고(7절), 60초가 넘으면 버리고 다음에 다시. 매번 다듬기는 30초.
- 옛 화면 PC: `phrases`에 새 칸이 없다(AC-10715.2). 새 틀은 지금 있는 칸(`CODEMAP[코드].memo` · `TPL.byProc` 열쇠 · `TPL.siteWords` 줄 · 학습 줄)에만 쓴다.
- 틀 글이 서버로 간다: 2명 · 3번 이상 · 금지어 · 개인정보 모양 · 날짜 모양 거르기, 보기 글은 정해 둔 보기 값으로만. 지난 환자(불러온 기간에 안 온) 이름이 2명 이상 같은 틀에 들 일은 거르지 못한다(ADR-070과 같은 받아들임).
- 기록 줄 크기: 사람 적기 값은 4,000바이트까지만 두고(넘으면 되돌릴 수 없음 표시), 앱은 900,000바이트로 잘라 DB 한도(1,000,000)에 닿지 않는다. 그래도 모양이 깨지면 기록을 다시 시작하고(reset 한 줄) 사람 칸은 칸 주인 셈으로 지켜진다.
- 두 PC가 같이 불러옴: 병원 문구 · 줄 모두 `updated_at` CAS + 한 번 다시. 관리자 정의자 쓰기는 CAS가 없어 같은 때 원장님 고침을 덮을 수 있다(드묾, 받아들임 — 되돌리기 · 답 · 켜고 끄기 칸만).
- 병원 문구는 썼는데 기록 줄 쓰기가 실패: 그 칸은 'hand'로 보여 다시 안 건드린다(8-2). 되돌리기 단추는 없다(설정에서 손으로 고침).
- 우리 의원: migration이 끈 줄을 만든다. 끈 병원은 Worker 학습 길이 지금과 똑같다(AC-10707.3 · AC-10712.5).
