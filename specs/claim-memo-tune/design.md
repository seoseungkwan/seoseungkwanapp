# 설계: 청구 메모 다듬기 — 좌우 고장·학습 안전장치·빈칸 손 줄이기 (claim-memo-tune)

> 요구사항: `requirements.md` (REQ-9401~9420. 11-29 오후에 더한 REQ-9415·9416 저절로 학습 켜기·끄기와 더 안전한 학습(D)은 11절, 11-29 저녁에 더한 REQ-9417·9418 우리 메모 바로 고치기·복사하면 다음 사람은 12절, 그 뒤 11-29 오후에 더한 REQ-9419 빈칸 [빼기]는 13절, 11-29 저녁에 더한 REQ-9420 부위로 알아볼 차트 말은 14절). 바탕: 운영 판 592715b3(`feat-claim-learn` 끝, 도우미 0.15.0, 확장 0.5.0). 시안: `docs/mockups/claim-memo-tune/`(명세 승인 뒤 만든다, tasks.md '먼저 할 일').
> **도우미·확장·서버 표는 바뀌지 않는다.** 지난 메모는 이미 Worker에 있다(9절).

## 1. 큰 그림

| 묶음 | 자리 | 하는 일 |
|---|---|---|
| 설정 모양 | `src/lib/precheck/memo/types.ts`·`phrases.ts`, `src/types/precheck.ts` | 후보·줄 조건·마지막 쓴 날·꺼진 까닭·레벨 붙여 쓰기 칸, 새 Worker 메시지 모양 |
| 엔진 | `src/lib/precheck/memo/engine.ts` | 좌우 고장(3-1) · 레벨 붙여 쓰기(3-2) · 줄 정보(3-3) · 연골주사 지난 메모(3-4) |
| 학습 (순수) | `src/lib/precheck/memo/learn.ts`·`why.ts` | 학습하지 않는 고침 · 줄 조건 · 90일 쉼 · 모양 고침 다섯째 · 끝낼 때 지킨 학습 · 지난 메모 출처 |
| 저장 | `src/lib/storage/claimSettings.ts`, `src/lib/precheck/settingsChanged.ts` | 후보·승격·잇달아 고침 한 번에 쓰기와 되돌리기 · 끝냄 기록 · 약 고름 · 학습만 바뀐 것 가르기 |
| Worker | `src/workers/precheck/jobs.ts`·`learnJobs.ts`·`holeChoices.ts`(새) | 위를 잇기 · 같은 진료 가리기 · 빈칸 단추 재료 · 약 넣기·빼기 · 학습 조용히 바꾸기 |
| 화면 | `src/components/claim/…`, `src/components/settings/…` | 띠 글·빈칸 단추·왜 이렇게·학습 탭·표기 규칙 칸 (시안 승인 뒤) |

### 옛 검토가 찾은 위험 — 코드에서 확인함 (592715b3)

| # | 위험 | 확인한 자리 | 고침 |
|---|---|---|---|
| 1 | 값만 고친 것(Rt→Lt·레벨·부위)을 글자 그대로 학습 | `learn.ts:441-446` `autoTemplate`은 그 진료 값과 **같은** 글자만 칸으로 바꾼다 → 바뀐 값은 글자 그대로. `:526` 문장 = 그것 | 4-1 `value` |
| 2 | 두 부위 줄의 둘째 부위가 글자 그대로 | `learn.ts:431-438` `lineSlots`는 칸마다 첫 값만 | 4-1 `many` |
| 3 | 뺀 줄은 영원히 빠지고, 한 환자에게 더한 줄이 남에게 퍼짐 | `learn.ts:213-227`·`autoLearn` 한 번에 학습 | 두 번 규칙(5절) + 잇달아 고침 끄기(4-3) |
| 4 | `[약 확인]`을 지우면 약 이름을 학습 | `learn.ts:413` `HOLE = /\[[^\]]*확인\]/`은 `[약 확인: dexa]`(확인 뒤에 글)를 못 잡음. 약을 시술 줄에 넣은 바꿈은 빈칸 줄이 아님 | 4-1 `hole` 넓힘 · `drug` |
| 5 | 엔진 글로 되돌리면 하는 일 없는 학습이 남음 | `learn.ts:523-527` 엔진 줄로 되돌린 줄도 `to` = 엔진 틀로 `update` | 4-1 `revert` → 잇달아 고침 |
| 6 | 묶음 하나가 확인 3번을 다 씀 · 다른 줄 고침이 3으로 돌림 · [이번만]이 3으로 돌림 | `claimSettings.ts:358-360` `times`만큼 줄임 · `jobs.ts:1403,1414` 고치면 쓰인 학습 **모두** `edited` → 3 · `revertLearned`가 되돌리는 `before`는 `edited` 틱 뒤 값 | 5-3 끝냄 기록 · 4-4 지킨 학습 · 5-1 한 번에 쓰고 되돌림 |
| 7 | 띠에 무엇을 학습했는지 없음 | `MemoPanel.tsx:137-170` `LearnBandView` | 7-1 줄 보기 |
| 8 | 조건이 진료 전체 처방·부위 | `learnJobs.ts:63-65` `learnWhenOf` · `learn.ts:151-160` `whenMet`(진료 전체 `ctx.codes`) | 3-3 줄 정보 · 4-2 줄 조건. `why.ts:107`은 [왜 이렇게?]의 '처방 {코드}' 보이기일 뿐이고 이미 그 줄에 이름이 든 코드라 바꾸지 않는다 |
| 9 | 다른 PC의 학습 저장이 '설정 바뀜'으로 막음 | `settingsChanged.ts:48-61`은 `left`·`learnKinds`만 뺌, `ClaimScreen.tsx:470-498` | 5-4 |
| 10 | 마지막 쓴 날 없음 | `types.ts` `LearnRule` | 2절 `used` |
| 11 | 빈칸 단추가 부위·좌우뿐 | `MemoDetail.tsx:61,86-96`·`jobs.ts:650-678` | 6-3·7-2 |

## 2. 설정 모양 (`claim_hospital_settings.phrases` 안, 새 서버 표 없음)

```ts
// src/lib/precheck/memo/types.ts
export type LearnWhen = { codes; regions; chartWords; withCodes; doctors; line?: true } // line: 조건을 그 줄의 줄 정보로 본다(REQ-9405)
export type LearnRule = {
  /* claim-learn 칸 그대로 */ id; name; kind; from; to; after; when; on; left; made
  used?: string      // 마지막 쓴 날 YYYY-MM-DD (REQ-9406)
  miss?: 1           // 잇달아 고침(0은 칸 없음). 2가 되면 꺼지고 칸을 지운다
  off?: 'edited' | 'reverted' // 잇달아 고침으로 꺼짐 · 원래 글로 되돌려 꺼짐(11절, on: false와 함께). 90일 쉼은 셈으로만 정한다(4-3)
}
export type LearnWait = { id: string /* 'w' + 소문자 16진수 8자 */; name; kind; from; to; after; when: LearnWhen; made: string /* 처음 본 날 */ }
// Phrases
learnWait?: LearnWait[]           // 100개까지(LEARN_WAIT_MAX)
// PhraseTemplates
levelTight?: boolean              // 레벨 글자를 숫자에 붙여 쓰기(REQ-9402), 없으면 끔
// 엔진 안 모양
export type LineFact = { line: string; codes: string[]; regions: string[] }      // 3-3
export type PrevCartilage = { date: string; side: '우측' | '좌측' | '양측' | null; site: string | null; round: number | null } // 3-4
// MemoVisit 에 더함: prevCartilage?: PrevCartilage | null
```

- 후보·학습 모양은 위 칸뿐이다. 환자 이름·차트번호·내원번호·진료 날짜·차트 원문·메모 글은 없다(`made`·`used`는 저장한 날, 진료 날이 아니다).
- `validatePhrases`(`phrases.ts`): `learnWait` 100개·`id` 모양·겹침 거절·칸 한도는 학습과 같다(이름 40자, 틀 300자). `used`는 `MADE_DAY` 모양, `miss`는 1만, `off`는 'edited'·'reverted'만(reverted는 11절), `when.line`은 true만, `TPL.levelTight`는 참거짓만. 틀리면 지금처럼 거절한다.
- 옛 모양(새 칸 없음)은 그대로 받는다(AC-9414.4): `line` 없음 = 진료 전체 조건, `used` 없음 = `made`로 90일 셈, `miss`·`off` 없음 = 0·까닭 없음. 판 번호 칸은 두지 않는다(칸이 없으면 옛 뜻이라 충분).
- 크기: 학습 300 + 후보 100. `overLearnLimit`(`learn.ts:597`)에 후보 수를 더한다. 서버 `pg_column_size` 한도는 지금처럼 저장 실패로 알린다.
- 바뀐 것 보기 이름(`phrases.ts` 이름표): `TPL.levelTight` → '레벨 글자 붙여 쓰기'.

## 3. 엔진 (`engine.ts`)

### 3-1. 좌우 고장 (REQ-9401)
- 자리: `renderQuantityProcedure` `:503-532`. 틀에 `{영문방향}`·`{한글방향}`이 있으면(`markers.length > 0`) `:530`이 줄의 좌우 글자를 모두 떼고 표시 자리에 `direction`을 넣는데, `direction`(`:505`)은 `values['좌우']`·시술 이름 좌우로만 정해져 iaSide가 `{부위}` 안에 남긴 차트 좌우까지 사라진다.
- 고침(저장소 밖 시험판에서 잰 것과 같은 규칙): `siteSide`가 참이고 `markers.length > 0`일 때만
  - `{부위}` 글의 좌우 글자가 한 가지(`sideTokens(values['부위'])`의 서로 다른 값이 하나)이고 `direction`이 비었거나 같으면 → `direction` = 그 좌우. `:530`이 부위 안 좌우를 떼고 표시 자리에 한 번 넣는다.
  - 서로 다른 좌우가 둘 이상이면 → `direction` = '' 이고 `:530` 떼기를 하지 않는다(부위 안 좌우 그대로). 빈칸 여럿은 하나로(`:532`).
- 그 밖(`siteSide` 거짓·표시 칸 없음)은 한 글자도 안 바뀐다(AC-9401.6). 기본 문구(`defaults.json` `iaEtc`·`ts`)에는 표시 칸이 없어 골든이 그대로다.

### 3-2. 레벨 글자 붙여 쓰기 (REQ-9402)
- 빈칸이 생기는 자리: `normalizeMbbLevels`(`:105-152`)는 머리 `MBB L` 뒤 빈칸을 그대로 두고(`source.slice(from, start)`) 레벨을 잇는다 → 차트가 'MBB L 4,5,6'이면 `MBB L 4,5,6`.
- `TPL.levelTight === true`면 `fullTextBody`의 `formatLevels(base)`(`:1821`) 뒤에 `tightLevels(body)`를 한 번 더 부른다: 레벨 시술 이름이 든 줄(`formatLevels`와 같은 `procedureNames(true)` 시험)에서 `(^|[^A-Za-z0-9])([CTL])[ \t]+(?=\d)` → `$1$2`. 레벨 사이 글자는 건드리지 않는다. 칸이 없거나 거짓이면 부르지 않는다(골든 그대로, AC-9402.2).
- 엔진 기본으로 바꾸지 않은 까닭: 골든 5개 파일에 띄운 `MBB L 4` 모양이 249곳 있다(원본 스크립트가 만든 기대값). 칸 하나가 덜 위험하다.

### 3-3. 줄 정보 `lineFacts` (REQ-9405)
```ts
lineFacts(visit: Visit | MemoVisit): LineFact[]  // 마지막 fullText의 빈 줄 아닌 줄마다, 글 차례로. 문장 모드·한 줄 모드면 []
```
- 줄을 만들 때 `tagLine`·`procLine`(`:1377-1387`)이 꼬리표(코드)를 적듯 부위 키도 적는다: 부위 묶음 줄(`memoTextForFull`) = 그 묶음 `rg`(목+어깨 묶음 `cx_sh`는 둘), IA·건초내주사·`{부위}` 시술 줄 = `pickSites`가 고른 부위 키(`pickSites`가 `rgs`도 돌려준다), 그 밖 = 줄 글의 부위(`regionsIn`). 부위 키는 학습 부위 키(`LEARN_REGIONS`)만.
- 줄이 바뀌는 단계(`placeDrugs` → `orderLines` → `formatLevels`·`tightLevels`·`styleSides`)는 줄 수를 바꾸지 않으므로 줄 차례로 따라간다. `◈약:` 줄은 그 묶음 줄 것을, 확인 표시 줄·사유 줄·환자 줄은 빈 정보를 갖는다. 마지막 글 줄 수와 맞지 않으면 [](모름).
- `codes` = 그 줄 꼬리표 가운데 그 진료 처방 코드(대문자). 메모 글은 바뀌지 않는다.

### 3-4. 연골주사 지난 메모 (REQ-9410)
- `analyzeMonth(month)`가 `month.history`(있으면, `jobs.ts:200`은 이미 ClaimMonth 전체를 넘긴다)를 받아 진료마다 `prevCartilage`를 둔다: 같은 차트번호(`history.get(visit.chart)`, `rules/run.ts:251`과 같은 열쇠)의 진료일 < 이번 날, 30일 안 날짜 가운데 **연골주사 줄이 있는 가장 가까운 날 하나**의 메모를 읽어(더 가까운 날 메모에 연골주사 줄이 없으면 건너뛴다, 11-29 검토 뒤 바꿈)
  - 연골주사 줄 = 병원 연골주사 틀(`TPL.ara`·CODEMAP `cartilageMemo`)을 틀 맞추기(`{좌우}`·`{부위}`·`{회차}`는 잡는 칸, 다른 칸은 `.*?`)로 맞는 첫 줄, 없으면 `(\d+)\s*회차`와 연골주사 말(`CARTILAGE_SITE_WORD`)이 함께 든 첫 줄.
  - 그 줄에서 회차 숫자·좌우(우측·좌측·양측·Rt·Lt·both)·부위 글을 읽는다. 연골주사 줄이 없으면 null.
- `cartilageVars`·`cartilageText`(`:439-447`, `:1306-1326`)와 차트 아라간 줄(`:1444-1450`)에서 값이 `[좌우 확인]`·`[부위 확인]`·`[회차 확인]`일 때만 `prevCartilage`로 채운다(회차는 앞 회차+1, 좌우는 `cartilageSideLang` 표기). 채운 줄은 `siteHoles`처럼 `prevFills`에 `{ line, date, fields }`로 적는다.
```ts
prevFills(visit): { line: string; date: string; fields: ('좌우' | '부위' | '회차')[] }[] // siteChoices와 같은 꼴: 그 진료 fullText를 만들고 마지막 글의 것을 돌려준다
export const IA_REGIONS  // 지금 :31 상수를 내보낸다(빈칸 단추의 주상병 관절, 6-3)
```
- `history`의 메모는 도우미가 500자에서 자르고(`RxHistoryRead.cs:61`) 처방 없는 진료는 빠진다(`:123`). 연골주사 날은 처방이 있다. 뒤에 잘린 줄은 못 읽는다(받아들임).

## 4. 학습 순수 함수 (`learn.ts`·`why.ts`)

### 4-1. 학습하지 않는 고침 (REQ-9404)
`learnLines`(`:474-543`)의 줄마다, 앞에서부터 처음 걸린 까닭:

| skip | 조건 |
|---|---|
| `hole` | 옛 줄에 `\[[^\]\n]*확인[^\]\n]*\]`(`[약 확인: …]`·`[코드 확인: …]` 포함, `unfinished`와 같은 넓이) |
| `space` | 새 줄과 옛 줄이 빈칸 여럿을 하나로 모으면 같음 |
| `style` | `styleChange`가 잡음(4-5) |
| `revert` | 옛 줄이 학습이 쓴 줄이고 새 줄이 그 엔진 줄 그대로 → 그 학습 `miss` |
| `value` | 바꿈이고 `toPattern(바탕 줄) === toPattern(새 줄)`(칸 값만 다름). 학습이 쓴 줄이면 그 학습은 `miss` 아님 |
| `many` | 바탕 엔진 줄에 같은 칸 값이 둘 이상(`lineSlots`를 칸마다 모두 세어) |
| `drug` | 새 줄에 그 진료 약 이름(입력 `drugs`)이 옛 줄에 없이 새로 듦 |
| `personal`·`empty` | 지금 그대로 |

```ts
export type LearnDraftLine = LineDiff & { from; to; after; update: null; skip: 'hole'|'space'|'style'|'revert'|'value'|'many'|'drug'|'personal'|'empty'|null; style; miss: string | null } // miss = 이 줄 고침으로 잇달아 고침이 느는 학습 번호
// AutoLearnInput 에 더함: facts: readonly LineFact[] (엔진 글 줄 정보), drugs: readonly string[] (그 진료 약 이름·표기)
```
- 학습이 쓴 줄을 값만이 아니게 바꾸거나 지우면 그 줄의 `miss` = 그 학습. 줄 뺌 학습이 뺀 줄(그 `from`과 맞는 줄)을 더하면 그 학습이 `miss`. 그 줄 자체는 다른 줄처럼 후보가 될 수 있다(같은 `from`·조건이면 승격 때 그 학습 문장이 바뀐다, 5-1).
- `update`는 더 만들지 않는다(같은 줄 틀 학습 바꾸기는 저장 쪽 승격이 한다).

### 4-2. 줄 조건 (REQ-9405)
- 저절로 만드는 조건: 바탕 엔진 줄의 줄 정보 `facts`(엔진 줄 글로 찾음)가 있으면 `{ codes: fact.codes, regions: fact.regions, chartWords: [], withCodes: [], doctors: [], line: true }`, 없으면 지금 `learnWhenOf`(진료 전체). 더함은 앞 줄의 줄 정보.
- `whenMet`: `when.line`이면 `codes`·`regions`를 그 줄의 줄 정보로 본다(`LearnContext.facts`가 줄 차례로 있음, 더함은 앞 줄 정보, 앞 줄 없으면 진료 전체). 다른 칸(차트 말·함께 한 시술·원장님)과 `line` 없는 학습은 지금처럼 진료 전체.
- `sameWhen`은 `line`도 견준다.
```ts
export type LearnContext = { /* 지금 칸 */; facts?: readonly LineFact[]; today?: string }
export function autoLearn(input): { seen: AutoRule[]; misses: string[]; style: StyleChange[]; personal: number; valueOnly: number; lines: { kind: LearnKind; old: string; new: string }[] }
// seen = 후보로 볼 줄 고침(번호·날짜 없음), misses = 잇달아 고침이 느는 학습(겹침 없음), valueOnly = value·many·drug 수(AC-9404.7), lines = 띠 '줄 보기'(그 진료 글, 화면에만)
```

### 4-3. 꺼짐·쉼 (REQ-9406)
```ts
export function resting(rule: LearnRule, today: string): boolean // (used ?? made) 가 today 보다 90일 넘게 전
```
- `applyLearned`는 `on`이 거짓이거나 `resting`이면 쓰지 않는다(`today`가 없으면 쉼을 보지 않음 — 시험·옛 부름 그대로). 후보(`learnWait`)는 어디서도 메모에 쓰지 않는다.
- 끄기(2번째 `miss`)는 저장 쪽에서(5-1). 쉼은 셈으로만 정해 서버에 쓰지 않는다.

### 4-4. 끝낼 때 지킨 학습 (REQ-9406·9407)
```ts
export function keptLearned(input: { used: readonly string[]; rules: readonly LearnRule[]; text: string; words: SlotWords }): string[]
```
- 끝낸 글(`text`)에서 바꿈·더함 학습은 그 `to`를 틀로 보아 맞는 줄이 있으면, 뺌 학습은 `from`과 맞는 줄이 없으면 '지킴'. 값만 고친 줄도 지킨 것으로 본다(틀로 맞추므로).

### 4-5. 모양 고침 다섯째 (REQ-9402)
- 지금 넷이 MBB 빈칸을 못 잡은 까닭: `levelChange`(`:376-389`)는 지금 설정(`levelSep` 없음 = comma)을 건너뛰고(`:379`) dash·repeat만 대 본다. 엔진의 `L 4,5,6`은 comma 꼴이 아니라 '띄운 머리'라 어느 꼴로도 새 줄 `L4,5,6`이 안 나온다. 그래서 줄 틀 `MBB {레벨} {좌우}` → 문장 `MBB L4,5,6 {좌우}`(레벨 글자 그대로, 위험 1)로 학습되었다.
- `styleChange` 차례 끝에 `levelTightChange`: 옛 줄에 `[CTL][ \t]+\d`가 있고 그 빈칸만 뺀 글이 새 줄과 같으면 `{ field: 'levelTight', label: '레벨 글자 띄어쓰기', from: 'L 4,5,6', to: 'L4,5,6', patch: { TPL: { ...tpl, levelTight: true } } }`, 거꾸로면 `false`. `StyleField`에 'levelTight'.

### 4-6. 지난 메모 출처 (`why.ts`, REQ-9410)
```ts
explainLines(text, used, visit, phrases, filled?: { line: string; date: string; fields: string[] }[]): WhyLine[] // WhyLine 에 filled: { date; fields } | null
```

## 5. 저장 (`claimSettings.ts`·`settingsChanged.ts`)

### 5-1. 고침 한 번 = 쓰기 한 번 (REQ-9403·9406·9407)
```ts
export type LearnEdit = { seen: AutoRule[]; misses: string[]; sameVisit: string[] /* 이 진료가 만든 후보의 열쇠 */ }
export type LearnUndo = { rules: LearnRule[] /* 손댄 학습의 그 전 */; added: string[]; waits: LearnWait[] /* 지운 후보 */; waitAdded: string[] }
export async function saveLearnEdit(sb, edit: LearnEdit): Promise<{ ok: true; phrases: Phrases; waited: number; learned: string[]; off: string[]; undo: LearnUndo } | { ok: false; code: 'E-LEARN-SAVE' | 'E-LEARN-PERSONAL'; limit: boolean }>
export async function undoLearnEdit(sb, undo: LearnUndo): Promise<LearnedResult>
export const waitKey = (rule: Pick<LearnWait, 'kind' | 'from' | 'after' | 'to' | 'when'>): string // 같은 고침 열쇠(조건은 sameWhen과 같은 정렬)
```
`changePhrases`(`:231`, 서버 값을 다시 읽어 그 칸만 바꿈) 한 번 안에서 차례대로:
1. `misses`: `miss`를 하나 올리고 2가 되면 `on: false`·`off: 'edited'`·`miss` 지움.
2. `seen`마다: 같은 열쇠 후보가 있고 `sameVisit`에 없으면 → 후보를 지우고 승격: 할 일·`from`·`after`·조건이 같은 학습이 있으면 그 `to`를 바꾸고 `left` 3·`on` 참·`off`·`miss` 지움, 없으면 새 학습(`id` 새로, `made` 오늘, `left` 3). 같은 후보가 `sameVisit`이면 그대로. 후보가 없으면 새 후보(`made` 오늘).
3. 후보 정리: `made`가 90일 넘게 전인 것 지움, 100개 넘으면 `made`가 오래된 것(같으면 앞의 것)부터 지움.
- 개인정보 검사(`learnedPersonal`, 지금 `:254`)를 후보에도 한다. `undo`로 `undoLearnEdit`이 손댄 학습을 그 전 값으로(새로 더한 것은 지움), 지운 후보를 다시 두고, 더한 후보를 지운다(AC-9403.4·AC-9407.3).
- 학습 창·처음 학습 길(`saveLearned`, 지금 그대로)은 바로 학습이고, 저장하는 학습과 할 일·`from`·`after`·조건이 같은 후보를 함께 지운다(AC-9403.7).

### 5-2. 끝냄 기록 (REQ-9406·9407, `tickLearned` 대신)
```ts
export async function noteLearnDone(sb, ids: readonly string[], today: string): Promise<'ok' | 'failed'>
```
- `ids`는 겹침을 뺀다(묶음 하나에 학습마다 한 번). 학습마다 `left` = max(0, left−1), `miss` 지움, `used` = today. 바뀐 학습이 없으면 쓰지 않는다. 화면은 지금 병원 문구로 보아 모든 학습이 `used` 오늘·`left` 0·`miss` 없음이면 부르지도 않는다(하루 한 번까지, AC-9406.6).

### 5-3. 약 고름과 모양 고침
```ts
export async function saveDrugChoice(sb, picks: { proc: string; drug: string; use: 'include' | 'exclude' }[]): Promise<'ok' | 'failed'> // procedureDrugs[proc][drug] = { use, place: 'afterProc' }(빼기는 자리 없음), 그 칸만
```
- `applyStyleChange`(`:393`)의 `STYLE_FIELDS`에 'levelTight'.

### 5-4. 학습만 바뀐 것 (REQ-9409)
```ts
// settingsChanged.ts
export function learningChanged(a: SettingsBundle, b: SettingsBundle): boolean // learned·learnWait·learnKinds만 견줌
```
- `phrasesView`(`:48-61`)가 `learned`·`learnWait`·`learnKinds`를 통째로 뺀다 → 학습 쪽만 바뀌면 `settingsChanged`는 거짓.
- `ClaimScreen`이 다시 읽을 때(`:470-498`) `settingsChanged` 거짓이고 `learningChanged` 참이면 Worker에 `{ type: 'learnRules', learned, learnWait }`를 보내고 '본 학습'을 그 값으로 둔다(같은 값이면 다시 안 보냄). 띠·막기는 없다.
- 이 PC의 학습 쪽 저장(5-1·5-2) 뒤에도 다시 점검(`recheck`, `MemoPanel` `onLearned`) 대신 같은 `learnRules`를 보낸다. 모양 고침 [모든 메모에]·약 [앞으로도]는 문구가 바뀌므로 지금처럼 다시 점검한다.
- 두 PC가 거의 같은 때 병원 문구를 쓰면 늦게 쓴 쪽이 이긴다(지금도 같음). 쓰는 횟수는 claim-learn과 같거나 적다(고침 한 번 = 쓰기 한 번, 끝냄은 하루 한 번까지) → 받아들임.

## 6. Worker (`jobs.ts`·`learnJobs.ts`·`holeChoices.ts`)

### 6-1. 메시지 (`src/types/precheck.ts`)
```ts
// 화면 → Worker
| { type: 'editMemo'; visitKey; text; via?: 'hole' | 'first' }    // hole: 빈칸 단추(학습 셈 없음) · first: 처음 학습 [고치기](바로 학습)
| { type: 'drugHole'; visitKey; drug: string; use: 'include' | 'exclude'; procs: string[] }
| { type: 'learnRules'; learned: LearnRule[]; learnWait: LearnWait[] }
// Worker → 화면
LearnAutoMessage = { type: 'learnAuto'; visitKey; now: boolean; seen; misses; sameVisit; style; personal; valueOnly; lines }
| { type: 'learnUsed'; ids: string[] }                             // 끝냄 한 번의 지킨 학습(how 칸 없앰)
| { type: 'drugHole'; visitKey; ok: boolean; ask?: { drug: string; use; procs: { key: string; name: string }[] } }
// VisitMemo 에 더함
prevFill?: { line: string; date: string; fields: ('좌우' | '부위' | '회차')[] }[]
// HoleChoice 에 더함
hints?: (string | null)[]   // choices와 같은 차례의 꼬리표 글(화면 글 그대로)
drug?: { name: string; procs: { key: string; name: string }[] } // [약 확인: 이름]일 때만
```

### 6-2. 학습 잇기
- `memoViewsOf`(`:191-212`): `overlayVisit`에 `engine.lineFacts(visit)`·오늘(`todayInKorea`)을 넘긴다. 메모 보기에 `prevFill`(엔진 `prevFills`)을 싣는다.
- `editMemo`(`:1394-1420`): `via: 'hole'`이면 학습 셈·`miss` 없음. 아니면 `autoLearn`(4-2)을 부르고 `learnAuto`를 보낸다(`now` = `via === 'first'`). `learnUsed how:'edited'`(`:1414`)는 없앤다.
- 같은 진료 가리기(이 불러오기 메모리): `waitFrom: Map<waitKey, visitKey>` — 보낸 `seen` 열쇠를 그 진료로 적고, 같은 진료의 다음 고침에서 그 열쇠를 `sameVisit`에 싣는다. `missFrom: Map<ruleId, Set<visitKey>>` — 같은 진료의 같은 학습 `miss`는 한 번만 싣는다.
- 끝냄(`memoCopied` `:1424-1442`, 입력 완료 `finishInput` `:1160-1166`): 끝낸 글마다 `keptLearned`(그 진료 `learn.used`, 고친 글이어도 본다)를 모아 겹침 없이 `learnUsed` 한 번.
- `learnRules`: `learnNow`·`memoContext`의 병원 문구 `learned`·`learnWait`를 바꾸고 메모 보기 캐시를 버린다(다음 `memoView`부터 반영).

### 6-3. 빈칸 단추 재료 (`holeChoices.ts`, 순수, `holeChoicesOf` `:650-678`이 부름)
```ts
export function prevMemoOf(history: History, chart: string, date: string, days: number, code?: string): { date: string; memo: string } | null // 가장 가까운 앞 날(같은 코드면 그 날 codes에 있음)
export function mainRegions(dx: readonly DxLine[]): string[]   // 주상병(m === true) 이름의 부위 키(regionOf)
export function siteHoleChoices(input: { choices: string[]; code: string; main: string[]; prev: { date: string; regions: string[] } | null; siteName(key): string; only: readonly string[] | null }): { choices: string[]; hints: (string | null)[] }
export function roundHoleChoices(prevRound: { date: string; round: number } | null, folded: boolean): { choices: string[]; hints: (string | null)[] }
export function levelHoleChoices(chartLines: readonly string[]): string[] // 엔진 levelOf 모양, 5개까지
```
- [부위 확인]: 후보 글의 부위 키로 주상병 → 지난 메모(60일, 그 줄 코드, 그 메모에서 그 코드 이름이 든 줄의 부위) → 나머지 차례. 후보가 없고 주상병 부위가 `only`(KK090·KK062 = `IA_REGIONS`) 안이면 그 부위 하나(`hints` '주상병').
- [회차 확인]: 60일 안 지난 메모의 연골주사 회차(3-4와 같은 읽기) → 다음 회차 맨 앞, 1~5. `folded` = 그 줄 틀이 `{회차}회차`(엔진이 `[회차 확인] 회차`를 접음, `:447`).
- [레벨 확인]: 그날 차트 줄. [약 확인: 이름]: `drug` = 약 이름 + 그날 시술(`procKeys`, 이름은 CODEMAP `n`). 사람이 고친 글이면 `drug` 칸 없음.

### 6-4. 약 넣기·빼기 (REQ-9413)
- `drugHole`: 그 진료가 고친 글이 아니면 병원 문구를 복사해 `procedureDrugs[proc][drug]`(빼기는 그날 모든 시술)를 얹은 엔진 하나를 그 자리에서 만들어 그 진료 `fullText`(+ 학습 덧씌우기)를 셈하고, 그 글을 `via: 'hole'` 고침과 같은 길로 저장한 뒤 `drugHole { ok, ask }`를 보낸다. [앞으로도]는 화면이 `saveDrugChoice` 후 다시 점검.

## 7. 화면 (시안 승인 뒤)

### 7-1. 청구 메모 단계
- `useLearned.ts`: `learnAuto` — `now`면 `saveLearned`(지금), 아니면 `saveLearnEdit`. 띠 상태에 `waiting`(후보) 더함, `lines`·`valueOnly`·꺼진 학습 이름(`off` 결과)을 띠에 싣는다. [이번만]은 `undoLearnEdit`(바로 학습이면 `revertLearned`). `learnUsed` → `noteLearnDone`. 학습 쪽 저장 뒤 `onSaved(phrases)` → `learnRules`.
- `MemoPanel.tsx`: '후보'·'줄 보기'·'값만 고침'·'꺼짐' 글(`LearnBandView` `:137`), '약 앞으로도' 띠와 [앞으로도]·[이번만]·실패 [다시 저장], 처음 학습 [고치기]의 고침은 `via: 'first'`, 빈칸 단추 고침은 `via: 'hole'`, 왜 이렇게에 `prevFill`(`whyLinesOf` `:120`).
- `rows/MemoDetail.tsx`(`MemoText` `:70-110`): 꼬리표(`hints`), [회차 확인]·[레벨 확인]에도 [직접 쓰기], `drug`면 [넣기]·[{시술}에 넣기]·[빼기](눌러 위로 알림, 네트워크 없음).
- `rows/WhyTable.tsx`: '지난 메모로 채움' 덧붙임.
- `ClaimScreen.tsx`: 5-4.

### 7-2. 설정
- `phrases/LearnTab.tsx`: '마지막 쓴 날' 칸, 꺼진 까닭 글(`off` 또는 `resting`), 켜면 `off`·`miss` 지우고 `used` 오늘, '후보' 묶음과 [지우기].
- `HospitalPhrases.tsx` `withLearnedChanges`(`:95-109`): 내가 고친 학습도 `left`·`used`·`miss`는 지금 서버 값(now)을 쓰고, 꺼짐 → 켜짐으로 바꾼 학습만 내 `used`·`miss`·`off`를 쓴다. `learnWait`는 내가 지운 후보만 지운다(그새 다른 PC가 더한 후보는 남김).
- `phrases/RulesTab.tsx` 켜고 끄기 묶음(`:134-155`)에 `levelTight` 칸. `saveDiffRows.ts`: 후보 줄 '후보: {이름}'.

## 8. 오류 번호
- 새 번호 없음. 학습 쪽은 `E-LEARN-SAVE`·`E-LEARN-PERSONAL`, 약 고름 저장은 `E-SETTINGS-FAILED`(글 그대로).

## 9. 지난 메모는 어디서 오나 (조사 2026-11-29)
- `claim.month`(`claimLoad.ts:296`)가 고른 기간(35일까지, `readRange`로 시작을 한 달 앞까지 넓힘, `dateList.ts:87-90`)의 환자들의 **그 앞 365일** 진료를 history로 준다(`ClaimMonthPayload.cs:58,69`). 웹은 `shape.ts:245-268` `readHistory`로 `ClaimMonth.history`(차트 → 날짜 → `{codes, memo}`)를 만들고 Worker가 다음 불러오기까지 쥔다(`jobs.ts:1319`). 지금은 점검 규칙(`rules/run.ts:238-272`)만 읽는다.
- 그래서 30~60일 앞 메모(앞 달 포함)는 **도우미를 고치지 않고** 쓸 수 있다. 한계: 메모 500자까지·정리된 글·처방 있는 외래 진료만. `claim.memos`(`Sql.cs:117-121`)는 고른 기간만이라 쓰지 않는다.
- 같은 불러오기 안 앞 진료를 이 PC에서 방금 비트에 넣었으면 history(불러올 때 값)에는 아직 없다 → 다시 불러오면 보인다(받아들임).

## 10. 결정과 위험
- 줄 정보는 줄 차례로 따라가므로 새 엔진 단계가 줄 수를 바꾸면 깨진다 → 줄 수가 다르면 [](진료 전체 조건)로 물러난다. 시험으로 막는다.
- 서로 다른 고침이 번갈아 두 번씩 나오면 학습 문장이 바뀌었다 돌아갈 수 있다 → 고칠 때마다 `miss`가 올라 결국 꺼진다(받아들임).
- '다른 진료'는 이 PC 불러오기 안에서만 가린다(정한 기본값 2). 서버에 내원번호를 두지 않으려는 선택이다.
- 연골주사 회차는 97.6% 맞음(잰 값) → 틀리는 2.4%는 빈칸 없이 나간다. [왜 이렇게?]에 출처를 보여 확인할 수 있게 한다.
- 학습 쪽 조용한 반영으로 보고 있던 메모가 다음 그리기에서 바뀔 수 있다. 새 학습은 처음 3번 '확인 필요'로 보이므로 받아들인다.
- 배포: 웹만. 우리 의원은 배포 뒤 '레벨 글자 붙여 쓰기'를 켠다(iaSide는 이미 켬).

## 11. 저절로 학습 켜기·끄기와 더 안전한 학습 D (REQ-9415·9416, 11-29 오후)

> 까닭은 requirements.md 배경 '11-29 오후'와 정한 기본값 16~21. 바탕은 cfbd2b42(TASK-1~7을 합친 판). 도우미·확장·서버 표는 이번에도 바뀌지 않는다.

### 11-1. 데이터 (`types.ts`·`phrases.ts`)
```ts
// src/lib/precheck/memo/types.ts
export type MemoRules = { /* 지금 칸 */; autoLearn?: boolean } // 고친 메모를 저절로 학습(후보·승격). 없거나 true = 켬, false = 끔
export type LearnRule = { /* 2절 칸 */; off?: 'edited' | 'reverted' } // reverted = 원래 글로 되돌려 꺼짐(AC-9416.3)
```
- `validatePhrases`: `RULE_FLAGS`에 'autoLearn'(참거짓만, 틀리면 `memoRules.autoLearn` '켜기·끄기 값을 확인해 주세요.'). 학습 `off`는 'edited'·'reverted'만.
- 이름표: `RULE_FLAG_LABELS.autoLearn = { label: '저절로 학습', unset: true }` → `diffPhrases`가 `저절로 학습` 줄을 `켬`·`끔`으로 낸다(칸 없음 = 켬이라 없음 ↔ `true`는 줄이 없다).
- 옛 병원 문구(칸 없음)는 켬이다. 새 서버 표 없음.

### 11-2. 학습 순수 함수 (`learn.ts`)
```ts
/** 엔진 글에서 규칙(후보·학습)의 줄 틀(from)·조건이 잡는 엔진 줄(앞뒤 빈칸 뺀 글). 바꿈·뺌만 본다. 쉼은 보지 않는다 */
export function fromHits(engine: string, rules: readonly Pick<LearnRule, 'id' | 'kind' | 'from' | 'when'>[], ctx: LearnContext, lineJoin: string | undefined): Map<string, string[]>
/** 반대 증거(AC-9416.1·.2): 끝낸 글(text)에 fromHits 줄이 그대로 남은 바꿈·뺌 후보 번호(겹침 없음, 목록 차례) */
export function counterWaits(input: { waits: readonly LearnWait[]; engine: string; text: string; ctx: LearnContext; lineJoin: string | undefined }): string[]
/** 되돌림(AC-9416.3): 보이던 글에 쓰인 학습 가운데 고친 글(edited)이 엔진 글로 돌아간 학습 번호(겹침 없음, 쓰인 차례) */
export function revertedLearned(input: { engine: string; origins: readonly LineOrigin[]; used: readonly string[]; rules: readonly LearnRule[]; edited: string; ctx: LearnContext; lineJoin: string | undefined }): string[]
```
- `fromHits`: 엔진 글 줄마다 `splitMark` 몸 글에 `matchPattern(rule.from, …)`, 조건은 `overlay`와 같은 `whenMet`(`when.line`이면 그 줄의 줄 정보 `ctx.facts`, 아니면 진료 전체). 켠 조건이 없는 규칙·`from`이 빈 규칙·줄 더함은 뺀다. 한 줄을 여러 규칙이 잡으면 모두에 센다(흉내 `rewrittenLines`가 규칙을 빼 가며 다시 돌려 모두 찾는 것과 같은 결과). 한 줄 모드(`oneLine`)는 글 전체가 한 줄이다.
- `counterWaits`: 끝낸 글의 줄(앞뒤 빈칸 뺌, 빈 줄 뺌) 모음에 그 후보의 `fromHits` 줄이 하나라도 있으면 그 후보 번호. 줄 더함 후보는 `from`이 없어 보지 않는다.
- `revertedLearned`: 고친 글의 줄 모음 E(앞뒤 빈칸 뺌). `origins`(보이던 글의 줄 출처 = `shownOrigins`)에서 학습이 쓴 줄마다 —
  - 줄 바꿈 학습: 엔진 줄 ≠ 학습 줄이고, 엔진 줄 ∈ E, 학습 줄 ∉ E
  - 줄 더함 학습: 학습 줄 ∉ E
  - 줄 뺌 학습(`used`에 있는 것): 그 학습의 `fromHits` 줄 가운데 하나라도 ∈ E
- 흉내(compare5 `revertedIds`)와 같은 규칙이다. 다만 흉내는 비트에 남은 마지막 글을 보고, 앱은 저장하는 고친 글을 본다.
- `autoLearn`·`applyLearned`·`learnLines`는 바꾸지 않는다. 되돌린 줄은 지금처럼 `misses`에 들 수 있지만, 저장이 되돌림을 먼저 끄므로(11-5) 잇달아 고침으로는 세이지 않는다.

### 11-3. Worker (`jobs.ts`·`learnJobs.ts`)
- 켬·끔: `learnSetup`이 `autoLearn: phrases.memoRules?.autoLearn !== false`를 둔다(`LearnSetup`에 칸).
- `learnRules`(`applyLearnRules`): `learned`·`learnWait`와 함께 `autoLearn`을 받는다. 참거짓이면 `memoRules.autoLearn`을 그 값으로, 칸이 없으면 `memoRules.autoLearn`을 지운다(지운 뒤 `memoRules`가 비면 `memoRules`도 지움). 그 뒤 지금처럼 `validatePhrases`와 캐시 버리기.
- `editMemo`(`postLearnAuto`):
  - `via: 'hole'`은 지금처럼 학습 셈이 없다(되돌림도 보지 않음, AC-9404.6).
  - 아니면 지금처럼 `autoLearn`을 부르고, `revertedLearned`(그 진료 덧씌우기의 엔진 글, `shownOrigins(shown, learn)`, `learn.used`, `learnContext`)로 `reverted`를 셈한다.
  - 끔이고 `via !== 'first'`면: `seen`·`lines`·`sameVisit`은 비우고 `valueOnly`·`personal`은 0이다. `waitFrom`에 적지 않는다. `autoOff` = 원래 `seen`이 하나 이상. `misses`·`reverted`·`style`은 켬과 같다.
  - `via: 'first'`(처음 학습 [고치기])는 끔과 상관없이 지금처럼 바로 학습(`now` 참, `seen` 그대로)이다(AC-9415.6).
  - 보낼 것(`seen`·`misses`·`reverted`·`style`·`personal`·`valueOnly`·`autoOff`)이 하나도 없으면 보내지 않는다.
- 끝냄(`memoCopied`, 입력 완료): 지금 `keptNow`를 셈하는 그 자리에서, 켬이면 `counterWaits`(그 진료 엔진 글, 끝낸 글, 지금 병원 문구 `learnWait`, `learnContext`)도 셈한다. 덧씌우기가 있고 학습을 쓰는 진료(`eligible`)면 쓰인 학습이 없어도 본다(반대 증거는 학습이 안 쓰인 진료에서 가장 많이 나온다). 끝냄 한 번(묶음 입력 하나도)의 지킨 학습과 지울 후보를 각각 겹침 없이 모아 `learnUsed` 한 번으로 보낸다. 둘 다 비면 보내지 않는다. 끔이면 지울 후보를 셈하지 않는다.

### 11-4. 메시지 (`src/types/precheck.ts`, 칸을 더하기만)
```ts
// 화면 → Worker
| { type: 'learnRules'; learned: LearnRule[]; learnWait: LearnWait[]; autoLearn?: boolean } // 병원 문구에 그 칸이 있을 때만 싣는다
// Worker → 화면
LearnAutoMessage = { /* 6-1 칸 */; reverted?: string[]; autoOff?: boolean } // reverted는 비지 않을 때만, autoOff는 참일 때만 싣는다
| { type: 'learnUsed'; ids: string[]; dropWaits?: string[] }                  // dropWaits는 비지 않을 때만
```
- 칸을 있을 때만 싣는 까닭: 지금 시험의 메시지 기대(`toEqual`)가 그대로 지나게. `autoOff` = 끔이라 학습할 수 있는 줄을 학습하지 않음 → 화면이 회색 띠를 그린다.

### 11-5. 저장 (`claimSettings.ts`·`settingsChanged.ts`)
```ts
export type LearnEdit = { seen; misses; sameVisit; reverted?: readonly string[] }
// LearnEditResult ok 에 더함: reverted?: string[] — 되돌림으로 끈 학습(같은 고침에서 다시 학습이 된 것은 뺌). 비면 칸 없음
export async function dropLearnWaits(sb: SupabaseClient, ids: readonly string[]): Promise<'ok' | 'failed'>
```
- `saveLearnEdit` 차례(`changePhrases` 한 번 안): 0) `reverted`: 켜진 학습만 `on` 거짓 · `off: 'reverted'` · `miss` 지움(`touch`로 되돌릴 재료에 그 전 값) → 1) `misses`(이미 꺼진 학습은 지금처럼 세지 않으므로 되돌린 학습은 잇달아 고침에 들지 않는다) → 2) `seen` 후보·승격(5-1 그대로, 승격하면 `off`·`miss`를 지운다) → 3) 후보 정리. `off`(잇달아 고침)와 `reverted`는 같은 고침에서 다시 학습이 된 번호를 뺀다. `undoLearnEdit`은 지금처럼 `undo.rules`로 되돌린다(되돌림 끄기도 돌아감, AC-9416.4).
- `dropLearnWaits`: 번호가 비면 읽지도 않는다. 서버 값을 다시 읽어(`changePhrases`) 그 번호의 후보만 지우고, 지울 것이 없으면 쓰지 않는다. 학습·다른 후보는 그대로. 실패는 'failed'(메모 일은 막지 않는다, `noteLearnDone`과 같음). 요청에는 남은 후보 목록(2절 모양)뿐이다.
- `settingsChanged.ts`:
  - `phrasesView`가 `memoRules.autoLearn`도 뺀다. 뺀 뒤 `memoRules`가 빈 칸이면 `memoRules`째 뺀다 → 처음으로 끈 병원(`memoRules`가 없던 병원)도 '설정 바뀜'이 아니다.
  - `learningView`에 `memoRules.autoLearn !== false`(참거짓)를 더한다 → 칸 없음과 `true`는 같다.

### 11-6. 화면
- `useLearned.ts`:
  - `learnAuto`에 `misses`·`reverted`가 있으면 지금 `runEdit`(= `saveLearnEdit`, `reverted` 실음). 없고 `autoOff`만이면 쓰지 않는다.
  - 띠 상태에 phase `'autoOff'`(회색 '저절로 학습 꺼짐')를 더한다. 학습·후보가 없고 `autoOff`면 `'autoOff'`, 아니면 지금 차례(learned·waiting·note).
  - `BandNote`에 `reverted: string[]`(되돌림으로 끈 학습 이름, 결과 `reverted`의 저장된 이름).
  - `learnUsed`: `ids`는 지금 `noteDone`, `dropWaits`는 `dropLearnWaits`(비면 부르지 않음). 둘 다 끝난 뒤 `onLearning(null)` 한 번(AC-9409.3 길).
- `MemoPanel.tsx` `LearnBandView`:
  - phase `'autoOff'`: 회색 바탕(`LEARN_GRAY` 색 + `LEARN_BLUE`의 줄 배치) 글 + [학습하기](`ds.button.secondarySmall`). 누르면 [조건 바꾸기]와 같은 `onConditions`(`openDialog`).
  - '꺼짐' 노란 글은 `off`(잇달아 고침) 다음 `reverted`(되돌림) 차례로.
  - 띠 차례는 시안 notes '시안에서 정한 것 1'에서 맨 앞 '후보'·'저절로 학습' 자리에 회색 띠가 선다.
- `ClaimScreen.tsx`: `withLearning`이 `memoRules.autoLearn`도 얹는다(그 칸만, `memoRules`의 다른 칸은 점검에 쓴 값 그대로). `takeLearning`의 `learnRules`에 `autoLearn`(있을 때만).
- `phrases/LearnTab.tsx`: 맨 위에 `CheckField`(`고친 메모를 저절로 학습하기`, `checked` = `draft.memoRules?.autoLearn !== false`, 도움말 = 화면 글). 바꾸면 `draft.memoRules.autoLearn`을 `true`/`false`로 둔다. `offReason`에 'reverted' → `원래 글로 되돌려 꺼졌어요`.
- `HospitalPhrases.tsx`: `tabOf`가 `memoRules.autoLearn`을 'learn'으로(나머지 `memoRules`는 지금처럼 'rules'). 얹기(`merge.ts` `withRuleChanges`)는 칸마다라 바꾸지 않는다.
- `phrases/saveDiffRows.ts`: `memoRules` 줄은 `diffPhrases` 이름표 그대로(`저절로 학습` 켬/끔). 줄이 맞게 나오는지 시험을 더하고, 필요하면 차례만 맞춘다.

### 11-7. 흉내 확인 (배포 전, 저장소 밖, 숫자만)
- 구현 뒤 scratchpad `twoyear/compare5.cjs` 판 D를 새 코드(엔진 묶음을 새 판으로)로 다시 돌린다. 판 D 흉내는 되돌림을 따로 한 번 쓰고(`offLearnedNow`, 까닭 'edited') 앱은 `saveLearnEdit` 한 번 안에서 'reverted'로 쓰지만, 메모 결과는 같아야 한다.
- 기대(같은 자료 2026-05~10·같은 우리 의원 설정, 판 D, '손 안 댐' 건수): **8-01부터 시작한 8~10월 1,601건**(55.9%), **5-01부터 시작한 6달 2,348건**. 거의 같아야 하고, 다르면 까닭을 찾아 알린 뒤 배포한다.
- 끔(우리 의원)은 새 학습이 생기지 않으므로 '이미 있는 학습만 쓰는 판'이다. 이미 있는 학습이 없다면 학습 없음(8~10월 58.1%)과 같다.

### 11-8. 결정과 위험
- 되돌림 한 번에 끈다 → 한 환자만 원래 글이어도 좋은 학습이 꺼질 수 있다. 흉내에서 D(55.9%)가 B(50.9%)보다 나아 받아들인다. 학습 탭에서 다시 켤 수 있다.
- 반대 증거는 띠 없이 조용히 지운다. 쓰기는 끝냄 한 번에 `noteLearnDone` 하나 + `dropLearnWaits` 하나까지(지울 것이 있을 때만) → 받아들임.
- 끔에서 이미 있는 학습은 그대로 쓰인다(끄는 것은 새로 배우기뿐). 우리 의원은 끌 때 학습 목록을 함께 본다(정한 기본값 17).
- 끔에서 회색 띠는 고칠 때마다 나온다(학습할 수 있는 줄이 있을 때만). 직원이 귀찮아하면 띠를 줄이는 것은 다음 일이다.

## 12. 우리 메모 바로 고치기·복사하면 다음 사람 (REQ-9417·9418, 11-29 저녁)

> 까닭은 requirements.md 배경 '11-29 저녁'과 정한 기본값 22~26. 바탕은 3b224a22. **화면만 바뀐다**: Worker 메시지·저장·도우미·확장·서버 표·`useSplitKeys`는 그대로다. TASK-14 하나.

### 12-1. 지금 코드 (확인한 자리, 3b224a22)
| 자리 | 지금 |
|---|---|
| `rows/MemoDetail.tsx:410-414` | [메모 고치기](`editable && !editing`, `disabled={locked}`) → `onEdit()`. 고치는 칸을 여는 곳은 이것과 `직접 쓰기`뿐 |
| `rows/MemoDetail.tsx:443-451` | 우리 메모 칸(`role="group"` `aria-label="우리 메모"`): `editing`이면 `Editor`, 글이 있으면 `MemoText`, 없으면 `우리 메모가 없어요.` |
| `rows/MemoDetail.tsx:118-155` | `MemoText`: 빈칸 아닌 글 조각은 맨 글자(string)로 `parts`에, 빈칸은 `span[role=group]` 안 글 + 단추. `직접 쓰기` → `onEdit()` |
| `rows/MemoDetail.tsx:176-190` | `Editor`: `autoFocus`·`defaultValue`·`rows={3}`·`onBlur`만(Esc 없음, 글자 자리는 브라우저 기본) |
| `rows/MemoDetail.tsx:30` | `STATUS.mark` 글 `[메모 고치기]로 표시를 지운 뒤 눌러 주세요.` |
| `memo/MemoPanel.tsx:601-610` | `choose`: 잠깐 글(`justCopied`·`reopened`)·고치는 칸·학습 띠(`learned.clearBand`)를 지운다 |
| `memo/MemoPanel.tsx:629-641` | `pick`(처음 한 번 비트 메모 읽기 + `choose`)·`move(step)` = `neighbor(groups, shownKey, step)` |
| `memo/MemoPanel.tsx:655-680` | `copy()`: `editing === row.key`면 거절. 되면 `drafts.flush` → `memoCopied`, `shownRef.current === key`일 때만 `setJustCopied` |
| `memo/MemoPanel.tsx:759` | `copyDisabled`에 `isEditing`·`!canCopy(row)` |
| `memo/MemoPanel.tsx:776-788` | `onEdit`(`setEditing(key)`)·`onEditDone`(같은 글이면 안 보냄, 완료였으면 `reopened`) |
| `memo/memoSplit.ts:76-93` | `canCopy`·`copyStatus`(차례: 고치는 중 > 입력 중 > 저장 막힘 > 설정 바뀜 > 복사 실패 > 완료 풀림 > 메모 없음 > 확인 표시 > 방금 복사함·완료 > 보통) |
| `memo/useSplitKeys.ts:9` | `OWN_KEYS`(textarea 등)에서는 C·↑↓를 쓰지 않는다. 우리 메모 칸(div)은 들지 않는다 → 초점이 그 칸에 있어도 C·↑↓는 지금처럼 된다. Esc·Enter는 다루지 않는다 → **바꾸지 않는다** |

- `[메모 고치기]`를 누르거나 기대하는 시험은 `rows/MemoDetail.test.tsx`·`memo/MemoPanel.test.tsx` 둘뿐이다(`src/`·`e2e/` 찾음). `memo/useMemoDrafts.test.ts`·`useMemoDrafts.ts`는 머리 설명 글에만 그 말이 있어 고치지 않는다.

### 12-2. 누른 곳 → 글자 자리 (AC-9417.1·.2·.3)
- `MemoText`가 메모 글 조각마다 `data-start`(그 조각이 `row.text`에서 시작하는 자리)를 단 `span`으로 그린다. 빈칸 없는 글은 `<p data-start="0">` 하나, 빈칸 묶음 안의 빈칸 글(`[부위 확인]`)도 `<span data-start={start}>`. 단추 글은 메모 글이 아니라 `data-start`가 없다. 글 조각 하나는 글 마디(Text) 하나다(`whitespace-pre-wrap`이라 줄바꿈도 그 마디 안).
- 우리 메모 칸 `onClick(event)`:
  1. 고칠 수 없으면(`!row.hasMemo` 또는 `locked`) 아무것도 안 한다.
  2. `event.target`이 칸 안 `button` 안이면 그 단추 일이다(열지 않음).
  3. `window.getSelection()`이 접히지 않았고(고른 글 있음) 그 고른 곳이 칸 안이면 열지 않는다.
  4. 글자 자리: `document.caretPositionFromPoint?.(x, y)`(→ `offsetNode`·`offset`), 없으면 `document.caretRangeFromPoint?.(x, y)`(→ `startContainer`·`startOffset`). 그 마디가 글 마디이고 부모가 칸 안의 `[data-start]`면 `Number(data-start) + offset`(0~글 길이로 자름), 아니면 `null`(글 끝).
  5. `caret.current = 그 자리` 뒤 `onEdit()`.
- `직접 쓰기`: `caret.current = 그 빈칸 start` 뒤 `onEdit()`(정한 기본값 22).
- 칸 `onKeyDown`: `Enter`이고 `event.target === event.currentTarget`(칸 안 단추가 아님)이고 조합 중이 아니고 고칠 수 있으면 `preventDefault()`(새 고치는 칸에 그 Enter가 새 줄로 들어가지 않게) → `caret.current = null` → `onEdit()`.
- 칸 모양: 고칠 수 있고 고치는 중이 아닐 때만 `tabIndex={0}`·`cursor-text`·`hover:border-line-strong`·`ds.focusRing`. 그 밖(우리 메모 없음·입력 중·고치는 중)은 지금 class 그대로다(AC-9417.6). `role="group"`·`aria-label="우리 메모"`는 그대로(새 글 없음, AC-9417.8).
- jsdom에는 두 글자 자리 함수가 없다 → 시험은 `document.caretPositionFromPoint`를 가짜로 두어(어느 글 마디·몇째 자리인지 돌려줌) 자리를 보고, 없앤 채로 글 끝을 본다.

### 12-3. `editing` 상태와 고치는 칸 (AC-9417.3·.4)
- `MemoPanel`의 `editing: string | null`(고치는 사람 열쇠)은 그대로 둔다. 여는 곳은 모두 지금처럼 `setEditing(key)`다: 우리 메모 칸·`직접 쓰기`(`onEdit`), [먼저 고치기], 처음 학습 [고치기], 점검 결과에서 옴(`focusKey`).
- 글자 자리는 `MemoDetail` 안 `useRef<number | null>` 하나다(한 번 쓰고 지움). `MemoDetail`은 사람마다 `key={key}`로 새로 그려지므로 다른 사람에게 넘어가지 않는다. `MemoPanel`에서 여는 길은 자리를 주지 않으므로 글 끝이다. `onEdit()` 모양은 바꾸지 않는다.
- `Editor`:
  - 처음 그릴 때 한 번 `c = caret.current ?? value.length`로 `setSelectionRange(c, c)` 한 뒤 `focus()`하고 `caret.current = null`(이 차례라 글자 자리가 칸 안에 보이게 스크롤된다). `autoFocus`는 이것으로 바꾼다.
  - `rows = max(3, 글 줄 수)`(정한 기본값 23). 나머지 class·이름은 그대로.
  - 닫힘은 한 번만 알린다(`done` ref): Esc·초록 단추(12-4)가 먼저 알리면 뒤따르는 blur는 아무것도 하지 않는다 → 한 번 닫을 때 `editMemo` 많아야 하나.
  - `onKeyDown` `Escape`(조합 중 아님): `preventDefault()` → `onEditDone(value)` → 칸이 닫힌 뒤 `MemoDetail`이 우리 메모 칸에 `focus()`(Esc로 닫았을 때만, ref 표시). 사람은 옮기지 않는다.
  - 칸 밖 누름(blur)은 지금 그대로다. [↑ 앞 사람]·[↓ 다음 사람]·목록 줄은 mousedown에서 blur가 먼저 와서 반영 뒤 그 클릭이 먹힌다(지금과 같음, 시험으로 지킨다).
  - 입력 중(`locked`)이면 지금처럼 읽기 전용이고 알리지 않는다.

### 12-4. 고치는 중에 복사 (AC-9417.5·AC-9418.4)
- `copyDisabled`: 고치는 중이면 `locked || storeStuck || settingsStale || copying !== null`만 본다(`isEditing`·`!canCopy(row)`는 보지 않는다 — 누를 때 고친 글로 본다). 고치는 중이 아니면 지금 그대로.
- `MemoDetail` 초록 단추: 고치는 중이면 `onMouseDown`에서 `preventDefault()`(고치는 칸 초점을 지켜 blur가 먼저 닫지 않게 — 차례가 늘 같다), `onClick`에서 고치는 칸의 지금 글로 `onCopy(text)`. 고치는 중이 아니면 지금처럼 `onCopy()`. 키보드로 Tab을 눌러 단추로 오면 blur가 먼저 반영하고 닫으므로 보통 복사다.
- `MemoPanel.copy(edited?: string)` 차례:
  1. 지금 거절 조건(사람 없음·복사 중·입력 중·저장 막힘·설정 바뀜). `edited`가 없는데 그 사람을 고치는 중이면 지금처럼 거절한다.
  2. `edited`가 있으면 `onEditDone`과 같은 반영: `setEditing(null)`, 보이던 글과 다르면 `drafts.change`·`drafts.flush`(→ `editMemo`), 완료였으면 `reopened`, `justCopied`·`copiedNote` 지움. 복사할 글 = `edited`.
  3. `canCopy({ ...row, text, unfinished: unfinished(text) })`(`unfinished`는 `@/lib/precheck/memo`가 내보내는 엔진 함수)가 거짓이면 여기서 끝(옮기지 않음). 상태 줄은 아래 `row`로 `mark`·`none`이 된다.
  4. 다음 사람을 정하고(12-5) `copyText(text)`. 된 때만 `drafts.flush`·`memoCopied`(지금 그대로). 그래서 Worker에는 `editMemo` → `memoCopied` 차례다(Worker `memoCopied`는 같은 글·표시 없음일 때만 완료하는 지금 검사 그대로, `jobs.ts:1627`).
- 상세에 넘기는 `row`: 지금 `{ ...shownRow, text: textOf(shownRow) }`에 더해, 고친 글이 Worker 글(`shownRow.text`)과 다르면 `unfinished: unfinished(text)`. 같으면 Worker 값 그대로. Worker 답이 오기 전에도 상태 줄(`mark`)·초록 단추 막힘이 고친 글에 맞는다.

### 12-5. 복사하면 다음 사람 (REQ-9418)
- `moves`: `choose`가 사람을 바꿀 때마다 1 올리는 ref.
- `copy()`가 `copyText`를 부르기 **전에** `next = neighbor(groups, key, 1)`(그 그리기의 보이던 목록, [↓ 다음 사람]과 같은 함수)과 `at = moves.current`를 잡는다.
- 된 뒤(`ok`): 지금처럼 `memoCopied`·실패 표시 지우기·`refresh`. 그리고
  - `moves.current === at`(복사하는 동안 사람을 바꾸지 않음)이고 `next !== null` → `pick(next)`([↓ 다음 사람]과 같은 길: 처음 한 번 비트 메모 읽기·잠깐 글·고치는 칸·띠 지우기·상세 맨 위) 뒤 `setCopiedNote({ key: next, name: row.name })`.
  - `moves.current === at`이고 `next === null`(마지막 사람) → 지금처럼 `setJustCopied(key)`(`copied`).
  - `moves.current !== at`(옮긴 적 있음) → 옮기지 않는다. 그 사람이 지금 보이면(`shownRef.current === key`) 지금처럼 `setJustCopied(key)`(AC-9418.5).
- 안 됨: 지금 그대로(옮기지 않음, `failed`, AC-9418.2).
- `copiedNote: { key: string; name: string } | null` 상태: `choose`가 `justCopied`와 함께 지우고, `onEdit`·`onFill`·`onDrug`·[완료 풀기]처럼 `setJustCopied(null)` 하는 곳도 함께 지운다(AC-9418.3).
- `memoSplit.copyStatus`에 입력 `copiedNext?: boolean`(없으면 거짓 — 지금 시험 그대로)과 상태 `'copiedNext'`. 차례: 고치는 중 > 입력 중 > 저장 막힘 > 설정 바뀜 > 복사 실패 > 완료 풀림 > 메모 없음 > 확인 표시 > **앞 사람 복사함** > 방금 복사함·완료 > 보통. `MemoPanel`은 `copiedNote?.key === key`일 때 참을 넘긴다.
- `MemoDetail`: `CopyStatus`에 `'copiedNext'`, 새 prop `copiedName?: string`. 그 상태 줄은 `copied`와 같은 모양(`text-positive`·Icon check·`role="status"`)에 굵은 글 = 복사한 사람 이름 + ` 메모를 복사했고 완료했어요.`, 뒤 글 = `비트 메모 칸에 붙여 넣으세요.`(화면 글). `STATUS` 표는 이름을 받는 줄 하나만 함수로 만든다.
- 미완료 보기: 옮긴 다음에 메모 보기를 다시 받으므로, 완료가 되어 보기에서 빠지는 앞 사람은 다음 사람 고르기에 끼지 않는다(정한 차례는 누른 때 목록).
- C를 잇달아 누르면 사람마다 복사 → 옮김이다(누른 채 반복은 지금처럼 무시, AC-3103.1).

### 12-6. 결정과 위험
- 학습 띠: 사람을 바꾸면 띠가 사라진다(`choose` → `learned.clearBand`, 5-1·7-1 그대로). 복사하면 옮기므로, 고치고 곧바로 복사하면(특히 AC-9417.5) 그 고침의 `learnAuto` 띠가 다음 사람을 보는 동안 오거나 옮길 때 지워져 볼 틈이 없다: 후보·'저절로 학습'의 [이번만 고친 거예요]·[조건 바꾸기], 회색 '저절로 학습 꺼짐' [학습하기], '꺼짐', '전체에 적용' 물음, '약 앞으로도' 물음. 학습·후보·잇달아 고침·되돌림 끄기 저장은 띠와 상관없이 된다. '전체에 적용' 물음은 다음에 같은 모양 고침을 할 때 다시 나온다. 칸 밖을 눌러 먼저 반영하면 띠를 본 뒤 C로 넘어갈 수 있다. → 받아들임(정한 기본값 26, 원장 확인).
- 글자 자리 함수: Edge(Chromium)는 `caretRangeFromPoint`가 있고 128부터 `caretPositionFromPoint`도 있다. 둘 다 없으면 글 끝이라 고치기는 늘 된다.
- 두 번 눌러 단어 고르기: 첫 누름에 열리므로 단어 고르기는 고치는 칸 안에서 된다. 끌어 고르기는 열지 않으니 글을 고른 채 복사(Ctrl+C)할 수 있다.
- 마우스로 초록 단추를 누르면 옮긴 뒤 상세가 새로 그려져 초점이 문서로 간다. C·↑↓는 문서에 걸려 있어 그대로 된다(`useSplitKeys`).
- 화면 읽기: 새 이름을 더하지 않으므로(원장 '새 글 없음') '눌러 고친다'는 말은 없다. Tab·Enter로 열 수 있고 고치는 칸 이름은 그대로다.
- 마지막 사람: 보기 목록의 맨 끝이면 머문다. 묶음 끝이어도 다음 묶음이 있으면 그 첫 사람으로 간다([↓ 다음 사람]과 같음).

## 13. 빈칸 [빼기] (REQ-9419, 11-29 오후)

> 까닭은 requirements.md 배경 '11-29 오후 원장 요청'과 정한 기본값 27~31. 바탕은 56aa770e(TASK-14 뒤). **화면만 바뀐다**: Worker·메시지·저장·`holeChoices.ts`·`memoSplit.ts`·도우미·확장·서버 표는 그대로다. TASK-15 하나.

### 13-1. 지금 코드 (확인한 자리, 56aa770e)
| 자리 | 지금 |
|---|---|
| `rows/MemoDetail.tsx:73` `HOLES` | 빈칸 찾기 `/\[[^\]]*확인\]\|\[약 확인: [^\]\n]+\]/g`(learn.ts HOLE·Worker holeChoices의 차례와 같음) |
| `rows/MemoDetail.tsx:87-96` `alignHoles` | 후보가 지금 글의 빈칸과 차례·글이 맞을 때만 빈칸마다 재료(`HoleChoice`), 아니면 null(단추 없음) |
| `rows/MemoDetail.tsx:150-159` | 후보 단추 `onFill(text.slice(0, start) + choice + text.slice(start + word.length))` — 빈칸 글 한 곳만 바꾼다 |
| `rows/MemoDetail.tsx:76,160-164` | `TYPE_HOLES`([부위 확인]·[회차 확인]·[레벨 확인])만 `직접 쓰기`. [좌우 확인]은 후보 셋뿐 |
| `rows/MemoDetail.tsx:102-117` `DrugButtons` | [약 확인: 이름]의 [넣기]·[{시술}에 넣기]·[빼기](`onDrug`, Worker가 다시 만듦) |
| `rows/MemoDetail.tsx:134` | `canFill`(= 입력 중 아님)이 거짓이면 `aligned`가 null → 입력 중에는 빈칸 단추를 그리지 않는다 |
| `memo/MemoPanel.tsx:862-872` `onFill` | 입력 중·같은 글이면 안 함. `viaHole`에 넣고 `drafts.change`·`flush` → `editMemo` `via: 'hole'`, 잠깐 글 지움, 완료였으면 `reopened` |
| `memo/MemoPanel.tsx:682,800` | 상세 `row.unfinished` = 고친 글이 Worker 글과 다르면 `unfinished(고친 글)` → 초록 단추 막힘·`mark`가 고친 글에 맞는다 |
| `lib/precheck/memo/engine.ts:484` | `cartilageText`가 `[회차 확인]\s*회차` → `[회차 확인]`(틀 `{회차}회차`의 단위를 빈칸 안으로 접음) |
| `workers/precheck/holeChoices.ts:121-122`, `jobs.ts:771-775` | 틀에 `{회차}회차`가 있으면(folded) [회차 확인] 단추 글 `{n}회차`, 아니면 `{n}` |
| `lib/precheck/memo/engine.ts:587` `markOf` | 줄머리 기호 = `TPL.mark`, 칸이 없으면 `◈` |
| `memo/MemoPanel.tsx:140-143` `whyLinesOf` | 병원 문구가 검사를 지나지 못하거나 없으면 `neutralPhrases()`로 본다(엔진과 같음) |

- 그래서 지금 단위를 단 단추 글(`3회차`)이 바꾸는 자리도 빈칸 글 한 곳이다. 엔진 글에는 빈칸 뒤에 `회차`가 남지 않는다. 남는 것은 사람이 고친 글뿐이고, 그때 지금 후보 단추는 `3회차회차`를 만든다.
- 빈칸 단추 목록을 통째로 기대하는 시험은 `rows/MemoDetail.test.tsx`뿐이다(`memo/MemoPanel.test.tsx`는 빈칸 묶음 안에서 이름으로 단추를 찾고, Worker 시험은 화면을 그리지 않는다. `src/`·`e2e/` 찾음).

### 13-2. 빈칸 자리 (AC-9419.2)
```ts
// rows/MemoDetail.tsx 안의 순수 함수(네트워크·저장소 없음, 내보내지 않아도 된다)
/** 후보 단추·[빼기]가 바꾸는 자리 [start, end). start = 빈칸 글 자리(MemoText의 HOLES 찾기 그대로) */
function holeSpan(text: string, start: number, word: string, choices: readonly string[]): { start: number; end: number }
/** [빼기] 뒤 글: 빈칸 자리를 지우고 옆 빈칸 하나·기호뿐인 줄을 정리한다(13-3) */
function withoutHole(text: string, span: { start: number; end: number }, mark: string): string
```
- `end` = `start + word.length`. `word === '[회차 확인]'`이고 `choices`가 하나 이상이며 모두 `/^\d+회차$/`이고 `text.slice(end)`가 `/^[ \t]*회차/`로 시작하면 `end`를 그 `회차` 끝까지 늘린다. 그 밖은 늘리지 않는다.
- 후보 단추도 `holeSpan`을 쓴다: `text.slice(0, span.start) + choice + text.slice(span.end)`. 엔진 글은 `end`가 늘지 않으므로 지금과 한 글자도 같다(지금 시험 그대로).
- 찾기는 지금 `MemoText`의 `found`(`HOLES` matchAll)·`alignHoles` 그대로다. 새 찾기를 만들지 않는다.

### 13-3. 빈칸 정리 (AC-9419.3)
- 줄 = 빈칸 자리가 든 줄(`text.lastIndexOf('\n', start - 1) + 1`부터 `end` 뒤 첫 `\n` 앞까지). `L` = 줄 처음 ~ `start`, `R` = `end` ~ 줄 끝. 빈칸 = 띄어쓰기·탭 한 글자.
- 빈칸 자리를 지운 뒤 더 지울 빈칸 하나(위에서부터 처음 맞는 것):
  1. `L` 끝과 `R` 처음이 모두 빈칸 → `R` 처음 하나.
  2. `R`이 비었고 `L` 끝이 빈칸 → `L` 끝 하나.
  3. `L.trim()`이 비었거나 줄머리 기호와 같고(기호가 빈 글이 아닐 때), `R` 처음이 빈칸 → `R` 처음 하나.
  4. 그 밖 → 지우지 않는다.
- 그 뒤 그 줄(정리한 뒤)의 `trim()`이 비었거나 줄머리 기호와 같으면 그 줄을 지운다: 뒤에 `\n`이 있으면 줄 + 그 `\n`, 없고 앞에 있으면 앞 `\n` + 줄, 둘 다 없으면 빈 글.
- 다른 줄·다른 빈칸은 건드리지 않는다. 글 전체 `trim`·빈칸 모으기는 하지 않는다.
- 예는 AC-9419.3 그대로 시험한다(줄 끝 · 접힌 단위 · 남은 단위 · 양옆 빈칸 · 척추 글자 남음 · 줄머리 기호 뒤 · 기호뿐인 마지막 줄 · 기호뿐인 첫 줄(뒤 줄바꿈) · 한 줄뿐(빈 글) · 병원 기호 `●`).

### 13-4. 그리기·잇기 (AC-9419.1·.4·.5·.6)
- `MemoText`: `entry`가 있고 `entry.drug`가 없고 `entry.choices.length > 0 || TYPE_HOLES.has(word)`이면 `직접 쓰기`(있으면) 뒤에 `<button type="button" className={holeButton} onClick={() => onFill?.(withoutHole(text, holeSpan(text, start, word, entry.choices), mark))}>빼기</button>`. 이름은 글 그대로(`aria-label` 없음, 묶음 이름 `빈칸 {i} {빈칸 글}`이 어느 빈칸인지 말한다). [약 확인: 이름](`entry.drug`)은 지금 `DrugButtons` 그대로다.
- 입력 중: `canFill`이 거짓이면 `aligned`가 null이라 [빼기]도 그리지 않는다(지금 그대로, AC-9419.5).
- 칸 안 단추: 우리 메모 칸 `onClick`의 '단추 안이면 열지 않음'(12-2의 2.)이 [빼기]에도 그대로 걸린다. 칸 `onKeyDown`의 Enter는 `event.target === event.currentTarget`일 때만 열므로 [빼기]의 Enter는 단추 일이다. 단추 글은 `data-start` 조각 밖이다(12-2).
- `MemoDetail` 새 prop `mark?: string`(줄머리 기호, 없으면 `◈`) → `MemoText`.
- `MemoPanel`: `lineMarkOf(phrases)` = `whyLinesOf`와 같은 바탕(검사를 지난 병원 문구, 없거나 못 지나면 `neutralPhrases()`)의 `TPL.mark`, 칸이 없으면 `◈`(엔진 `markOf`와 같은 뜻). `useMemo`로 `phrases`마다 한 번 셈해 `<MemoDetail mark={…}>`에 넘긴다. `onFill`은 고치지 않는다: [빼기]도 후보 단추와 같은 `onFill`이다(`via: 'hole'`, 잠깐 글 지움, 완료였으면 `reopened`).
- 확인 표시·초록 단추·상태 줄은 12-4 그대로 고친 글로 다시 본다(AC-9419.4). Worker 답이 오면 새 `holes`·`holeChoices`로 다시 그린다. 그 사이 남은 빈칸은 후보가 지금 글과 맞지 않아 단추가 잠깐 없다(AC-9307.2 '고친 글이 아직 오지 않음', 후보 단추를 누른 뒤와 같다).

### 13-5. 결정과 위험
- 틀 글이 남음: `◈MBB L[레벨 확인] Rt` → `◈MBB L Rt`, 틀 `{회차}차`면 `… 연골주사 차`. 후보 단추와 같은 자리만 지운다는 결정을 따른다(정한 기본값 27). 고치는 칸에서 지울 수 있다. 시안 `?s=holeremove`에 이 모습을 그려 승인 때 보인다.
- 단위 `회차` 넓힘(13-2)은 사람이 고친 글에서만 뜻이 있다. 후보 단추도 같은 셈을 써서 그때 `3회차회차` 대신 `3회차`가 된다(정한 기본값 31). 엔진 글은 한 글자도 같다.
- 학습: `via: 'hole'`이라 [빼기] 고침은 학습 셈이 없다(AC-9404.6). 같은 진료를 나중에 손으로 고쳐도, 지운 줄의 옛 줄에는 확인 표시가 있어 4-1 `hole`로 학습·후보가 되지 않는다.
- 되돌리는 단추는 없다(정한 기본값 29). 잘못 누르면 고치는 칸에서 다시 쓴다.
- 줄머리 기호를 `MemoPanel`이 넘기는 까닭: `rows/`는 병원 문구를 모르고, Worker의 빈칸 재료(`HoleChoice`)에 칸을 더하면 Worker·메시지·시험이 함께 바뀐다. prop 하나가 가장 작다.

## 14. 부위로 알아볼 차트 말 (REQ-9420, 11-29 저녁)

> 까닭은 requirements.md 배경 '11-29 저녁 원장 요청'과 정한 기본값 32~39. 바탕은 5657b050(TASK-15 뒤, 운영). **엔진의 코드 부위 찾기(`pickSites`)와 건초내주사 줄, 병원 문구 검사, 설정 표기 규칙 탭만 바뀐다.** Worker(`src/workers/`)·메시지·`holeChoices.ts`·저장(`claimSettings.ts`·`settingsChanged.ts`·`phrases/merge.ts`)·기본 문구·도우미·확장·서버 표는 그대로다. TASK-16(엔진·검사·타입) → TASK-17(설정 화면).

### 14-1. 지금 코드 (확인한 자리, 5657b050)
| 자리 | 지금 |
|---|---|
| `memo/chart.ts:43-62` `REGION_SRC`·`REGION` | 12 부위 말(정규식) + 차트 사전 `CHDICT.region` 덧말. 'SSNB'는 어깨 말이고 'FNB'·'SNB'·'ANB'는 부위 말이 아니다 |
| `memo/chart.ts:40` `wordRe` | 영문·숫자·`.`·`-`·`/`·빈칸만인 말은 낱말로(앞뒤에 영문·숫자 없음), 한글이 든 말은 그대로. 내보내지 않는다 |
| `memo/chart.ts:365` `RG_EN` | 코드 부위 찾기가 쓰는 부위 영어 이름(knee·shoulder·…·cervical → neck·upper → arm). `chart.ts`는 내보내지만 `index.ts`는 내보내지 않는다 |
| `memo/engine.ts:65-70` `regionsIn` | 글에 나온 부위 열쇠 모두(글에 나온 차례). 엔진 말이 없으면 덧씌우기 `regionOf`(MBB 레벨 등)로 하나 |
| `memo/engine.ts:1320-1322` `SiteRule`·`SitePick` | `SiteRule.code`가 늘 있다(부르는 곳 모두 처방코드를 넘김) |
| `memo/engine.ts:1341-1392` `pickSites` | 차례 (1) 시술 말이 든 차트 줄(그 말이 든 조각) (2) 진단(`rule.dx`) 이름 `regionOf` (3) 진단·시술 차트 줄 (4) 모든 줄, 부위가 나온 첫 차례만. 조각 부위 `partSites` = 손가락 말 → `regionsIn(조각)` → 손가락 → `regionsIn(줄)` → `i.rg`. 부위 글 = `[좌우, 손가락 이름 또는 RG_EN[rg]]`(`siteNames`를 보지 않는다). 부위 수(both = 2)가 `siteLimit(qty)` 이하면 `, `로 잇고(부위 둘 이상이면 `many`), 많으면 수량만큼 `[부위 확인]` + `choices`(부위 글들) |
| `engine.ts:1401` `tsRule` | KK062: 말 TS_RE·tsWords, 진단 `/^M65/`, 받는 부위 `IA_REGIONS`, 손가락 |
| `engine.ts:1404` `tsHoleChoices`, `:2093` `siteChoices` | 건초내주사·모든 코드 부위 찾기의 [부위 확인] 후보(`siteHoles`) |
| `engine.ts:1670` `iaRule`, `:1682` `araEtcLine`, `:1703` `iaLinesOf` | KK090(IA 줄·연골주사 날 일반 IA 줄), 받는 부위 `IA_REGIONS` |
| `engine.ts:1731` `noteLines` | 코드표 메모 틀에 `{부위}`가 든 처방코드 줄(예 C8140010), `rule.code` = 그 코드, 받는 부위 제한 없음 |
| `engine.ts:1768-1776` `rxLines` KK062 | `pickSites` → `renderQuantityProcedure(…, iaSide(), site.many)` 한 줄 → `placeSlot`·`noteHole`·`siteLine(줄, site.rgs)`·`procLine` |
| `engine.ts:1603-1606` | '시술 줄 나누기'(TPL.splitEach)는 부위별 메모 줄의 시술만 나눈다. 건초내주사 줄은 나누지 않는다 |
| `engine.ts:590` `siteName` | 부위별 메모 줄·KK062 아닌 처방 더함 줄 `{부위}`(`a.rg`)가 쓰는 `siteNames` |
| `engine.ts:1674` `placeSlot` | 약 자리 Set에 넣기(같은 약을 두 번 넣어도 하나) |
| `memo/phrases.ts:403-420` `OWN_TPL`·`takeOwnTpl` | 원본에 없는 TPL 칸(tsWords·levelTight)을 원본 검사 전에 떼고 칸마다 글 하나로 검사, 돌려주는 값에는 남긴다 |
| `memo/phrases.ts:370-395` `validateChartWords` | 줄 목록 검사 본(100줄·칸마다 경로·겹침) |
| `memo/phrases.ts:559` `labels` | `diffPhrases` 줄 이름표. 배열 칸은 칸 하나로 전·후 JSON |
| `phrases/RulesTab.tsx:134-173` | 켜고 끄기(끝 levelTight) → 코드별 좌우 → 부위 영어 표기 → 표기 바꾸기 |
| `phrases/RulesTab.test.tsx:105` | 'AC-9402.5' 시험이 켜고 끄기의 **마지막** 칸이 레벨 글자 칸인지 본다 → 새 칸은 맨 끝에 두지 않는다 |
| `phrases/saveDiffRows.ts:229-258` | `tightShown`(칸 없음 = 끔), 칸 묶음마다 `once` |
| `HospitalPhrases.tsx:68,74` `RULE_KEYS`·`tabOf` | 오류 경로 → 탭 |
| `phrases/merge.ts:45`, `precheck/settingsChanged.ts:53` | TPL은 칸마다 합친다. TPL이 바뀌면 '설정 바뀜'(학습 칸만 뺀다) |
| `workers/precheck/holeChoices.ts` `siteHoleChoices` | 후보 글을 `regionOf`로 부위 열쇠로 읽어 꼬리표를 붙인다 |

- 흉내(저장소 밖, 지어낸 진료, requirements.md REQ-9420 머리의 예 문구): 원장 차트 → 차례 (1)에서 'Rt SSNB ANB 건초내주사'는 SSNB로 어깨, 'Rt FNB SNB 건초내주사'는 부위 없음 → 부위 어깨 하나(1 ≤ 수량 2) → `many` 거짓이라 수량 좌우 규칙이 both를 붙여 `◈both shoulder 건초내주사 시행(triam)`.
- 그래서 고칠 곳은 `pickSites` 안이다. 부르는 곳이 모두 `rule.code`를 넘기므로 그 처방코드의 줄만 골라 쓸 수 있다. 코드 없이 부위를 보는 곳(14-5 표 아래쪽)은 `pickSites`를 거치지 않으므로 손대지 않으면 그대로다.

### 14-2. 설정 모양 (`types.ts`)
```ts
/** 부위로 알아볼 차트 말 한 줄(claim-memo-tune REQ-9420). 원본에 없는 칸 */
export type SiteWord = {
  /** 이 줄을 쓰는 처방코드(1개 이상. 화면은 대문자로 둔다, 엔진은 대소문자 없이 견준다) */
  codes: string[]
  /** 차트 말(1~30자). chart.ts wordRe 규칙으로 찾는다 */
  word: string
  /** 부위 열쇠(REGION 12개) */
  site: string
  /** 메모에 쓸 글(1~30자, `{`·`}` 없음). 없으면 부위 영어 이름(RG_EN) */
  text?: string
}
// PhraseTemplates에 더한다
/** 부위로 알아볼 차트 말(REQ-9420). 없거나 빈 목록이면 지금 그대로 */
siteWords?: SiteWord[]
/** 건초내주사 부위가 둘 이상이면 부위마다 한 줄(REQ-9420). 없으면 끔 */
tsEach?: boolean
```
- 서버 값은 지금처럼 `claim_hospital_settings.phrases` 안(새 표·새 열 없음). 기본 문구(`defaultPhrases`·`ourClinicPhrases`·`neutralPhrases`·`defaults.json`·`ourClinic.json`·온보딩)에는 넣지 않는다(모든 병원이 빈 채로 시작, 정한 기본값 38).
- 줄은 병원 설정 글이고 환자 자료가 아니다.

### 14-3. 검사 (`phrases.ts`)
- `OWN_TPL` 항목을 `{ key, check(value): PhraseError[] }`로 넓힌다(지금 두 칸은 `ok`·`message`를 감싼 `check`, 글·경로 그대로). `takeOwnTpl`이 원본 검사 전에 떼고 돌려주는 값에는 남기는 것은 그대로다.
- `tsEach`: levelTight와 같은 참거짓 칸(`TPL.tsEach` `켜기·끄기 값을 확인해 주세요.`).
- `siteWords`: `validateSiteWords(value)`(`validateChartWords`와 같은 꼴). 글은 requirements.md '화면 글' 그대로.
  1. 배열이 아니면 `TPL.siteWords` 형식 글, 100줄 넘으면 `TPL.siteWords` 100줄 글(줄은 보지 않는다).
  2. 줄마다(`i`는 0부터): 객체가 아니거나 `codes`·`word`·`site`·`text` 밖 칸이 있으면 `TPL.siteWords.{i}` 형식 글이고 그 줄은 더 보지 않는다.
  3. `codes`: 배열이 아니거나 비었으면 `.codes` `처방코드를 적어 주세요.`. 코드 가운데 하나라도 문자열이 아니거나 `validCode`(지금 처방코드 모양)가 아니거나 앞뒤 빈칸이 있으면 `.codes` `처방코드 형식을 확인해 주세요.`(한 번).
  4. `word`: 문자열이 아니거나 빈 글이면 `차트 말을 적어 주세요.`, 30자 넘음·앞뒤 빈칸·제어 글자(`hasControl`)·줄바꿈·탭이면 30자 글.
  5. `site`: `REGION` 열쇠가 아니면 `부위를 골라 주세요.`(받는 부위는 처방마다 달라 검사가 막지 않는다, 정한 기본값 34).
  6. `text`: 칸이 있으면 문자열이고 1~30자, 앞뒤 빈칸·제어 글자·줄바꿈·`{`·`}`가 없어야 한다. 아니면 `.text` 글.
  7. 겹침: (코드 대문자, 말 소문자) 짝을 줄 차례로 모은다. 앞 줄에 같은 짝이 있으면 그 줄 `.word`에 `같은 처방코드에 같은 차트 말이 이미 있어요: {코드} · {말}`(첫 겹친 코드 대문자, 말은 그 줄에 적힌 그대로) 하나.
- `labels`에 `siteWords: '부위로 알아볼 차트 말'`, `tsEach: '건초내주사 부위마다 한 줄'`. `diffPhrases`는 고치지 않는다(바뀌면 칸 하나 `TPL.siteWords`로 전·후 JSON 줄을 낸다 → 화면 글은 saveDiffRows가 바꾼다, 14-6).
- 엔진은 `validatePhrases`를 지난 값만 받는다(지금 그대로) → 엔진은 줄 모양을 다시 보지 않는다.

### 14-4. 엔진 (`engine.ts`·`chart.ts`·`index.ts`)
- `chart.ts`: `wordRe`를 내보낸다(셈은 그대로). `index.ts`: `RG_EN`을 내보낸다(설정 화면의 부위 고르기 글·자리 글, 14-6). `SiteWord`는 `export * from './types'`로 나간다.
- `createMemoEngine` 안에서 한 번 만든다:
```ts
/** 부위로 알아볼 차트 말(REQ-9420): 표 차례 그대로, index = 표의 몇째 줄 */
const SITE_WORDS = (TPL.siteWords ?? []).map((row, index) => ({ index, codes: new Set(row.codes.map(upper)), re: new RegExp(wordRe(row.word), 'i'), site: row.site, text: row.text }))
```
- `pickSites(v, rule, qty)`:
  1. `rows = SITE_WORDS.filter((row) => row.codes.has(upper(rule.code)) && ok(row.site))`(`ok` = 지금의 부위 열쇠·받는 부위 검사). **`rows`가 비면 아래 2~4를 하지 않고 지금 셈 그대로다**(AC-9420.1·.6, 지금 시험 그대로).
  2. 조각 부위: `partSites`의 `regionsIn(part)`·`regionsIn(i.t)`를 `regionsAt(value)`로 바꾼다. `regionsAt` = 지금 `regionsIn(value)`가 주는 열쇠(엔진 말이 나온 자리. 덧씌우기 `regionOf`로 나온 하나는 자리 0)에, `rows` 가운데 `row.re`가 맞는 줄의 `row.site`(그 말이 나온 자리)를 더해 자리 차례로 놓고 같은 열쇠는 처음 것만 둔다. 지금 부위를 빼지 않고 더하기만 한다. 손가락 규칙(손가락 말이면 손)은 그 앞에서 지금 그대로다. 찾는 글은 지금과 같은 `i.t`·조각(차트 줄임말·사전을 거친 글)이다.
  3. 조각(`Piece`)에 그 조각에서 맞은 줄 번호(`hits: number[]`)를 싣는다(줄 부위로 물려받은 `i.rg`·손가락이면 빈 목록). 진단 이름 차례(2)는 줄을 보지 않는다(`hits` 빈 목록, AC-9420.8).
  4. 부위 글: 부위 `rg`마다 `row` = 고른 차례(`found`) 조각들의 `hits` 가운데 `SITE_WORDS[hit].site === rg`인 가장 작은 번호의 줄. 글 = 손가락 손이면 손가락 이름(지금 그대로) → `row`가 있으면 `row.text ?? RG_EN[rg]` → 없으면 지금처럼 `RG_EN[rg] ?? rg`. 좌우(`sideFor`)·`bare`·셈(both = 2)·`siteLimit` 비교·`[부위 확인]`·`choices`(같은 부위 글)는 지금 그대로다. 같은 부위는 `rgs`가 이미 하나로 모은다(AC-9420.4).
  5. `SitePick`에 `parts: { text: string; rg: string }[]`를 더한다: 모두 쓴 때는 부위마다(글 차례 = 지금 `units` 차례), `[부위 확인]`이면 빈 목록. 지금 부르는 곳은 이 칸을 보지 않는다.
- `rxLines` KK062 갈래: `TPL.tsEach === true && site.parts.length > 1`이면 부위마다 한 줄이다: `renderQuantityProcedure(a.name, TPL.ts, { 부위: part.text, 좌우: '', 약제: formatDrugs(slot) }, v.rxQty, fill, a.code, iaSide(), true)`(`manySites` 참 → 수량 both가 붙지 않고, 부위 글의 좌우 하나는 방향 자리로, AC-9401.2), 줄마다 `placeSlot`·`siteLine(줄, [part.rg])`·`procLine(줄, tags)`. 그래서 `rxLines`의 `.map`을 `.flatMap`으로 바꿔 줄을 따로 낸다. 빈칸이 없으므로 `noteHole`은 부르지 않아도 같다. 그 밖(끔·부위 하나·`[부위 확인]`)은 지금 한 줄 그대로다.
- 다른 부르는 곳(`tsHoleChoices`·`iaLinesOf`·`araEtcLine`·`noteLines`·`siteChoices`)은 고치지 않는다. `pickSites` 안에서 `rule.code`로 줄을 고르므로 저절로 그 처방 줄에만 쓰이고, 후보(`choices`)도 같은 부위 글이다(AC-9420.9).
- 흉내 판(저장소 밖, `scratchpad/sitewords-exp`)은 4.에서 '글이 있는 첫 줄'을 골랐다. 명세는 '맞은 첫 줄'(그 줄 글이 비면 영어 이름)이다(AC-9420.5, 정한 기본값 37). 그 밖의 흉내 결과는 AC-9420.1~.10의 예와 같다.

### 14-5. 줄을 쓰는 곳·안 쓰는 곳
| 곳 | 줄 | 까닭 |
|---|---|---|
| 건초내주사 KK062 줄(`rxLines` → `pickSites(tsRule)`)과 [부위 확인] 후보(`tsHoleChoices`·`siteChoices`) | 씀(코드 KK062) | 그 처방의 부위 찾기 |
| IA KK090 줄(`iaLinesOf`)·연골주사 날 일반 IA 줄(`araEtcLine`)과 후보 | 씀(코드 KK090, `iaRule.code`) | 같음 |
| 틀에 `{부위}`가 든 코드표 처방 줄(`noteLines`, 예 천자 C8140010)과 후보 | 씀(그 코드) | 같음 |
| 위 줄들의 줄 정보(`lineFacts` ← `siteLine`) | 쓴 부위를 따름 | 그 줄에 쓴 글과 맞게(정한 기본값 39) |
| 차트 줄 부위 `items[].rg`·조각 부위(`analyze`·`splitProc`) | 안 씀 | 코드 없음 |
| 부위별 메모 줄(MBB·SNB·CPB 등)·KK062 아닌 처방 더함 줄 `{부위}`(`a.rg`, `siteName`) | 안 씀 | 진료 부위로 만든다 |
| 연골주사 줄 부위(`cartilageVars` → `siteOf`)·지난 연골주사(`prevCartilage`) | 안 씀 | 코드 부위 찾기가 아님 |
| 진료 부위(`learnJobs.ts` `visitRegions`)·학습 조건의 진료 부위(`learnContext.regions`·`learnWhenOf`) | 안 씀 | 코드 없음 |
| 진단 이름 차례(`pickSites` 차례 2)·주상병 부위(`mainRegions`)·지난 메모 부위(`memoLineRegions`)·후보 글 → 부위(`siteHoleChoices`의 `regionOf`) | 안 씀 | 차트 줄이 아님 / Worker 그대로 |
| [왜 이렇게?](`why.ts`)·점검 규칙 | 안 씀 | 코드 부위 찾기가 아님 |

### 14-6. 설정 화면 (`RulesTab.tsx`·`saveDiffRows.ts`·`HospitalPhrases.tsx`, 시안 `?s=sitewords` 승인 뒤)
- 켜고 끄기: 'IA·건초내주사 줄에 좌우 넣기' 다음, 레벨 글자 칸 앞에 `CheckField`(이름·작은 글은 '화면 글', `checked = T.tsEach === true`, 오류 `TPL.tsEach`, `withTpl(draft, 'tsEach', on)`). 레벨 글자 칸이 맨 끝인 것은 그대로다(지금 시험 'AC-9402.5'가 본다).
- 새 묶음 `SiteWords`(같은 파일, `SideByCode`와 같은 표 모양): '부위 영어 표기' 다음, '표기 바꾸기' 앞. `Group title="부위로 알아볼 차트 말"`, 작은 글은 묶음 안 첫 줄 `<p className={ds.help}>`(제목 아래, requirements·시안과 같게).
  - 줄이 없으면 표를 그리지 않고 `+ 줄 더하기`만. 줄이 있으면 `ds.table.wrap` 안 표 `aria-label="부위로 알아볼 차트 말"`, 머리 `th` 넷 + 화면 읽기만의 `지우기`.
  - 칸: 처방코드 `<input>`(자리 글 `예 KK062`) · 차트 말 `<input>`(`예 FNB`) · 부위 `<select>`(`부위 고르기` 빈 값 + `REGIONS` 차례 `{ko} ({RG_EN[key]})`) · 메모에 쓸 글 `<input>`(자리 글 `비우면 {RG_EN[site]}`, 부위가 없으면 `비우면 부위 영어 이름`) · `지우기` 단추. 화면 읽기 이름은 '화면 글'의 `{n}번째 줄 …`.
  - 처방코드 칸: 고치는 동안 친 글을 그 칸 상태로 들고, 바꿀 때마다 `codes = 글.split(/[\s,]+/)`에서 빈 것을 빼고 대문자로. 칸 밖으로 나가면 `codes.join(', ')`로 다시 보인다(줄을 지워 차례가 바뀌어도 글이 섞이지 않게).
  - 차트 말 칸은 친 글 그대로 `word`(앞뒤 빈칸은 검사가 막는다). 메모에 쓸 글 칸은 비면 `text` 칸을 지우고, 아니면 친 글 그대로.
  - `+ 줄 더하기` → `[...rows, { codes: [], word: '', site: '' }]`. `지우기` → 그 줄만 빼고, 빈 목록이 되면 `TPL.siteWords` 칸을 지운다.
  - 오류: 칸마다 `errorOf(errors, 'TPL.siteWords.{i}.codes|word|site|text')`를 칸 아래(`aria-invalid`), `TPL.siteWords`·`TPL.siteWords.{i}`는 표 아래 `ErrorList`.
- `HospitalPhrases.tsx`: `RULE_KEYS`에 `'siteWords'`·`'tsEach'`(그 오류면 표기 규칙 탭이 열린다, AC-9420.13).
- `saveDiffRows.ts`: `TPL.siteWords`(또는 그 아래 경로) → `once('siteWords', …)` 한 줄 `부위로 알아볼 차트 말`, 값은 '화면 글' 모양(`regionKo`로 한글 이름), 보이는 값이 같으면 줄 없음. `TPL.tsEach` → levelTight와 같은 갈래(`tightShown`, 이름표는 diffPhrases `labels`).
- `merge.ts`·`settingsChanged.ts`는 고치지 않는다: TPL은 칸마다 합치고, TPL이 바뀌면 '설정 바뀜'이다(AC-9420.15, 시험만 TASK-16이 더한다).

### 14-7. 결정과 위험
- 두 줄은 새 칸(tsEach)일 때만이다(정한 기본값 32). 원장은 배포 뒤 줄을 넣고 이 칸도 켜야 원하는 두 줄이 나온다. 켜면 줄이 없는 진료도 부위가 둘이면 나뉜다('Rt wrist TS'·'Lt knee TS').
- 글이 빈 줄의 이름은 `RG_EN`이다(정한 기본값 33). '부위 영어 표기'를 바꾼 병원(예 무릎을 `KNEE`)도 이 줄들에는 지금처럼 `knee`가 나온다. 바꾸고 싶으면 그 줄의 메모에 쓸 글을 적는다.
- 줄을 더하면 [부위 확인]이 늘 수 있다(정한 기본값 35). 시안 `?s=sitewords` 예에 그 모습을 그려 승인 때 보인다.
- 줄 정보가 쓴 부위를 따르므로(정한 기본값 39) 그 줄을 고친 학습·후보의 조건이 줄을 넣기 전과 다를 수 있다(어깨·무릎). 진료 전체 조건(옛 학습)은 그대로다.
- 꼬리표: 엔진이 부위로 읽지 못하는 글(예 `FNB 쪽`)을 메모에 쓸 글로 적으면 [부위 확인] 후보에 꼬리표가 붙지 않는다. `holeChoices.ts`는 고치지 않는다(범위 밖).
- 셈: 줄은 엔진마다 정규식을 한 번 만들고, 그 처방 줄이 없으면 지금과 같은 길이다. 100줄 × 그날 차트 줄 몇 개라 느려지지 않는다.
- 개인정보: 새 칸은 병원 설정 글뿐이다. 차트 글·환자 정보는 서버로 가지 않는다(Worker·메시지 그대로).
