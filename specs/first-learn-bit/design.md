# 설계: 처음 학습 · 비트에 실제 쓴 메모

기준 시안: `docs/mockups/first-learn-bit/index.html`(2026-12-02 승인, notes.md). 웹만 고친다. 도우미·확장·Supabase 표는 그대로다.

## 자료 흐름
```
[자료 불러오기] → 도우미 claim.memos(지금 그대로) → Worker bitMemos → visitMemos() 줄마다 inBit(같음·다름일 때)
[처음 학습] → 화면 {type:'firstLearn'} → Worker postFirstLearn → firstLearnKinds(rows, analyzed, setup, finished)
  → 종류마다 bit { shapes ≤3, other, none, ours }  → 화면 FirstLearn(상자)
[이걸로] → MemoPanel: same면 confirmKind만 / 아니면 editMemo { visitKey, text, via:'first' }
  → Worker saveEdit + postLearnAuto(now) → learnAuto → useLearned runNow → saveLearned (지금 [고치기] 길 그대로)
  → memoSave 성공 → confirmKind(종류 열쇠) → 다음 종류
```
- 비트 메모 글은 Worker → 화면(환자 줄 구역 `components/claim/rows/FirstLearn`)으로만 간다. 예시 진료의 차트·지금 메모와 같은 길이다.
- 서버로 가는 것은 지금 바로 학습과 같다: 학습 틀(`LearnRule`, 그 진료 값은 칸으로 바뀜, 개인정보 모양 줄은 빠짐)과 종류 열쇠(`learnKinds`). 비트 메모 글 자체를 따로 저장하지 않는다.

## 타입 (`src/types/precheck.ts`)
```ts
/** 처음 학습 종류의 비트 메모 모양 하나(first-learn-bit AC-9921.4). text는 보일 진료의 비트 메모 글(환자 글자가 있다) */
export type FirstLearnShape = { visitKey: string; text: string; count: number; here: boolean; same: boolean }
/** 처음 학습 종류의 비트 메모(AC-9921.5): 많이 쓴 모양 3개까지 · 그 밖 모양 진료 수 · 비트 메모 없음 · 이 앱이 넣은 메모 */
export type FirstLearnBit = { shapes: FirstLearnShape[]; other: number; none: number; ours: number }
export type FirstLearnKind = { key; name; count; done; example: {…지금 그대로}; bit?: FirstLearnBit }
```
- `bit`은 새 Worker가 늘 싣는다. 화면은 없으면 상자를 그리지 않는다(AC-9922.4, 옛 답·지금 시험 자료).

## Worker (`src/workers/precheck/learnJobs.ts` `firstLearnKinds`)
- 묶음 `group.rows`(지금 그대로) 안에서 줄마다 가른다(AC-9921.1):
  - `ours`: `row.compare === '같음' && (row.lastJournal === 'done' || finished.has(row.key))` — 도우미가 넣었거나 [복사]로 완료한 우리 글이다.
  - `none`: `row.inBit === undefined || row.inBit.trim() === ''`.
  - 나머지: 직원 메모.
- 모양 열쇠(AC-9921.2): `memoShape(text, words)` = `text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => toPattern(l, words)).join('\n')`. `words = setup.words`(지금 학습과 같은 병원 칸 글자). `toPattern`은 `@/lib/precheck/memo/learn`에서 가져온다.
- 차례(AC-9921.3): `count` 내림 → 예시 진료 든 모양 먼저 → 모양 안 가장 늦은 `row.date` 내림 → 열쇠 글자 오름. `FIRST_BIT_SHAPES = 3`.
- 보일 진료(AC-9921.4): 예시 진료(`sample.key`)가 그 모양이면 그것, 아니면 `date` 가장 늦은(같으면 `key` 글자 오름) 줄. `same = row.compare === '같음'`.
- 지금 `example`·`key`·`name`·`count`·`done`·종류 차례는 손대지 않는다.

## 화면 (`src/components/claim/rows/FirstLearn.tsx`)
- 새 props:
```ts
onUse(kind: FirstLearnKind, shape: FirstLearnShape): void
/** [이걸로]로 학습한 진료의 띠(AC-9922.6). null이면 없음 */
used: FirstUseBand | null
onRetry(): void
/** 2판(AC-9922.7): 끈 학습 이름·모양 고침 물음도 싣는다. FirstStyle = 메모 칸 StyleState와 같은 모양(memo 폴더를 가져오지 않게 FirstLearn.tsx가 따로 적는다) */
export type FirstStyle = { change: StyleChange; state: 'ask' | 'all' | 'line' | 'failed' | 'skip' }
type FirstUseNote = { personal: number; valueOnly: number; off: string[]; reverted: string[]; styles: FirstStyle[] }
export type FirstUseBand = ({ phase: 'saving' | 'learned' | 'note' } & FirstUseNote) | ({ phase: 'failed'; code: 'E-LEARN-SAVE' | 'E-LEARN-PERSONAL' } & FirstUseNote)
onStyleAll(index: number): void; onStyleLine(index: number): void; onStyleSkip(index: number): void
/** 2판(AC-9923.5): 비트에 입력하는 중이면 참 — [이걸로]를 막는다 */
locked: boolean
```
  `FirstUseBand`·`FirstStyle`은 FirstLearn.tsx가 내보낸다(`StyleChange`는 `@/lib/precheck/memo/learn`의 타입). [이걸로] 막음 = `locked || used?.phase === 'saving'`.
- 2판 띠 차례(AC-9922.6·AC-9922.7, 시안 'cut' 2판): 학습함 → 값만 고친 줄 → 개인정보 줄 → `off` 이름마다 → `reverted` 이름마다 → 물음(ask·failed)마다(`styleQuestion`은 같은 rows 폴더 `LearnDialog`에서 가져온다, 파란 줄 class = 메모 칸 `LEARN_BLUE`와 같은 글 `flex flex-wrap items-center gap-2 rounded-control bg-accent-soft px-3 py-1.5 text-small text-ink`, [모든 메모에] `primarySmall`, [이 학습만]/[이번만] `secondarySmall`, failed면 아래 `ErrorCard code="E-LEARN-SAVE"`) → 저장 못 함 오류 카드 + [다시 저장]. 메모 칸 LearnBandView의 같은 부분과 글·단추가 같다. 학습함이 아니고 위 것이 하나도 없으면 띠가 없다
- 상자 모양(시안 `.bitbox`): `rounded-control border border-line bg-surface`, 머리 `bg-canvas px-3 py-2 border-b`(제목 `text-caption font-semibold text-ink-2` + 도움 글 `text-caption text-muted`), 모양 줄 `grid grid-cols-[minmax(0,1fr)_64px_72px] gap-3 items-center px-3 py-2 border-b border-line`(마지막 모양 줄 뒤에는 아래 줄이 있으면 선을 둔다), 건수 `text-right font-semibold`, 버튼 `ds.button.secondarySmall`. 꼬리표는 `inline-flex rounded-control px-1.5 text-caption leading-4 font-semibold`에 파랑 `bg-accent-soft text-accent-strong`(위 진료의 메모) · 초록 `bg-positive-soft text-positive`(지금 메모와 같아요). 아래 줄 `px-3 py-1.5 text-caption text-muted`.
- 결과 띠(AC-9922.6): 진행 막대 아래. 학습함 = 지금 `LEARN_SAVED`와 같은 초록 글 모양, 경고 줄 = 지금 학습 띠의 노랑·회색 줄 모양, 실패 = `ErrorCard` + [다시 저장](`ds.button.primarySmall`). 모양 상수는 MemoPanel 것을 옮기지 않고 같은 class 글을 FirstLearn 안에 둔다(환자 줄 구역 파일이 memo 폴더를 가져오지 않게).
- 환자 줄 구역 울타리(ADR-020) 그대로: 네트워크·저장소·console 없음.

## 잇기 (`src/components/claim/memo/MemoPanel.tsx`)
- `usedVisit = useRef<string | null>(null)`.
- `onUse(kind, shape)`:
  - `shape.same` → `confirmKind(kind.key)`(AC-9923.2).
  - 아니면 `fixingKind.current = { key: kind.key, visitKey: shape.visitKey, sent: true }`, `usedVisit.current = shape.visitKey`, `channel.tell({ type: 'editMemo', visitKey: shape.visitKey, text: shape.text, via: 'first' })`. 처음 학습 칸은 닫지 않는다. 지금 `channel.onSave` 성공 처리(fix.sent → confirmKind)가 그대로 확인함을 적는다(AC-9923.1).
- `used` = `learned.band`가 `usedVisit.current`의 것이고 phase가 saving·learned·note·failed일 때 그 모양으로(그 밖 phase·다른 진료면 null). 2판: `styles`·`off`·`reverted`(없으면 빈 배열)도 싣는다. 다시 저장 = `learned.retry()`, 물음 단추 = `learned.styleAll(i)`·`learned.styleLine(i)`·`learned.styleSkip(i)`.
- 2판 `locked` = 지금 `locked`(stage wait·run)를 넘긴다(AC-9923.5). onUse 안의 막음은 그대로 둔다.
- 2판 [그만]·`openFirstLearn`에서 `usedVisit.current = null`(AC-9923.6).
- 2판 처음 학습이 열려 있는 동안(`first`가 있음) `phrases`가 바뀌면 `askFirst()`를 다시 부른다(AC-9923.7). 처음 여는 때의 묻기와 겹치지 않게 앞 phrases를 ref로 쥐고 바뀌었을 때만 부른다. ClaimScreen이 learnRules를 Worker에 넘긴 뒤 phrases를 바꾸므로 다시 묻는 답은 새 학습으로 센다.
- Worker가 보이던 글과 같은 글이면 저장하지 않는다(AC-014.11) — 이때는 `same`이라 보내지 않으므로 생기지 않는다.

## 시안과 다른 곳
- 시안 캡션 '모양이 같다 = 좌우·척추 높이·약 양 …': 약 양은 학습 칸이 아니라서 모양에서 칸으로 바꾸지 않는다(학습과 같은 칸만 — 좌우·레벨·부위). 약 양만 다른 메모는 다른 모양이다.
- 시안 'after' 캡션 '저장하지 못하면 그 종류에 머물러요': [고치기]와 같은 규칙으로, 메모 저장이 되면 그 종류는 확인함이 되고 다음 종류로 간다. 학습 저장이 안 됐으면 띠에 오류 카드와 [다시 저장]이 남는다(시안 'cut'의 오류 카드에 지금 학습 띠의 [다시 저장]이 붙는다).

## 시험
- Worker: `src/workers/precheck/learnJobs.test.ts` — 가르기(ours·none), 모양 묶기(좌우·레벨만 다른 두 메모 = 한 모양, 약 양만 다르면 두 모양), 차례·동률, 3개 넘는 모양의 other, 보일 진료, 합 = 진료 수. 지금 `toEqual` 시험은 `bit`을 넣어 고친다.
- 화면: `src/components/claim/rows/FirstLearn.test.tsx` — 글 그대로, 꼬리표, 아래 줄, 없음, busy, 결과 띠 네 가지, `bit` 없으면 상자 없음.
- 잇기: `src/components/claim/memo/MemoPanel.test.tsx` — [이걸로] → editMemo via first 하나, 칸 열린 채, 저장 답 성공 → 종류 열쇠 저장·다음 종류, same → 보내지 않고 확인, 띠 넘김(그 진료만).
- 2판(TASK-3): FirstLearn — 끈 학습 두 글·물음 글과 단추(레벨 띄어쓰기면 [이번만])·failed 오류 카드·덧붙임만이어도 보임·locked면 [이걸로] 막힘. MemoPanel — 모양 고침만 있는 학습 답(seen 0·style 1)에서 처음 학습 칸에 물음이 보이고 [모든 메모에]가 styleAll과 같은 저장을 부름, 입력 중 [이걸로] 막힘, [그만] 뒤 다시 열면 띠 없음, 열린 채 phrases가 바뀌면 firstLearn을 다시 보냄.
