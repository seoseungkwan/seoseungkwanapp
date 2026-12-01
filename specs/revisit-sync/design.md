# 설계: 리비짓 넣기 · 꼬리표 (revisit-sync)

## 1. 개요
- '리비짓 사용'(patients-excel 표 `revisit_settings.enabled`)이 켜진 의원만. 그 의원 비트 PC 도우미가 비트 환자 줄을 그 의원 리비짓 Open API(`https://api.re-visit.kr`, 환자 일괄 반영 `chart-sync/jobs`)로 바로 넣는다(새 ADR-057)
- 나눠 맡기: **꼬리표 판정은 웹 Worker**(환자 탭이 이미 하는 F/U · 정기 주사 · 장기 미방문 계산이 JS에만 있다) → Worker가 만든 `차트번호 → 꼬리표` 표를 통로 보내기 명령 `revisit.push`로 도우미에 준다 → **사람 줄은 도우미가 비트에서 바로**(이름 · 휴대폰 · 주민번호 앞 7자리 · 성별 · 생일 · 마지막 내원 · 보험) 읽어 고르고 나누고 리비짓에 보낸다. 그래서 주민번호는 브라우저에 한 번도 오지 않는다. 화면·서버에는 숫자만 온다
- 열쇠(Client ID · Client Secret)는 비트 PC 도우미 창에서만 넣고 그 PC DPAPI에만 둔다(웹앱 칸을 지나지 않음 — ADR-052보다 좁다). 서버에는 넣는 PC 표시(`pc_tag`, 무작위 16자리)와 리비짓 병원 번호만
- 언제: 처음 한 번 지난 1년(열쇠 저장 직후, 500명씩, 끊기면 이어서), 그 뒤 날마다 앱 틀의 보이지 않는 부품 `RevisitAuto`가 '그날 처음 열 때'(지난번 다음 날 ~ 어제) · '저녁'(19:30, 오늘) + 원장의 [지금 넣기]. 데스크 계정으로 로그인한 비트 PC도 돈다(정의자 함수, ADR-049와 같은 방식)
- 서버(Supabase): `revisit_settings` 칸 더하기 · 꼬리표 표 `revisit_tags` · 넣기 기록 표 `revisit_runs`(숫자만) · 함수 다섯. 환자 정보 없음
- 도우미 0.16.0 · 확장 0.6.0(명령 표를 묶어 넣음). 새 명령 `revisit.status`·`revisit.link`·`revisit.ping`(환자 자료 아님)·`revisit.push`(보내기) + `contact.targets` kind `lastvisit`(마지막 내원 줄, 이름·전화 없음)
- 시안: `docs/mockups/revisit-sync/index.html` · `notes.md`(2026-12-01 승인). 화면은 PC 모양만

## 2. 데이터 흐름
```
[설정 탭 리비짓 칸] (원장, RevisitSetting → RevisitSync)
  읽기: revisit_plan()(설정·꼬리표 규칙) · revisit_runs 최근 10줄 · stats_rx_groups 이름 · 이 PC hello + revisit.status
  [열쇠 넣기] → bridge.call('revisit.link') → 도우미 창(비트 PC 화면) → {saved, hospital, pcTag, testedAt}
             → revisit_link(pcTag, hospital) → 처음 1년 넣기 시작(runRevisit kind 'first')
  [연결 시험] → bridge.call('revisit.ping') → revisit_test(pcTag, 번호|null)
  꼬리표 표 → revisit_tags 읽기·넣기·고치기·지우기(RLS) · 편집기 '맞는 분 n명' → preview 세션(아래 Worker, 밀기 없음)

[앱 틀 RevisitAuto] 15초 뒤 · 30초마다 → createRevisitAuto.tick()
  revisit_plan() → 할 일 고르기(lib/revisit/schedule) → bitLane.enterBackground → hello · revisit.status(pcTag 비교)
  → navigator.locks 'ssk-revisit' → runRevisit(kind)

[runRevisit] (화면 쪽 · 숫자만)
  revisit_claim(kind, from, to, pcTag, manual) → run id
  새 revisit Worker + connectScreenBridge({runtime, worker})
    stream('store.load', {contact:true}) → Worker 'stored'(정기 주사 기록, 읽기만 · 저장 안 함)
    Worker 'plan' → stream('contact.targets', followup·injection 조각) → Worker 'piece'
    stream('contact.targets', {kind:'lastvisit', from: monthsBack(T,24)+1, to: T}) → Worker 'lastvisit'
    Worker 'tags'(켜진 규칙 · 처방 묶음 코드) → lib/patients/revisitTags → {counts}
    Worker 'push'(dry) → Worker가 bridge.send('revisit.push', payload) → 도우미 조각 답(숫자) → {pushed reply}
    → revisit_report(run, 미리 센 수)
    Worker 'push' 되풀이(한 번에 묶음 하나) → revisit_report(run, 그 묶음 숫자) … more = false까지 · [멈추기]면 묶음 사이에서 멈춤
  revisit_report(run, done)

[도우미 revisit.push] (비트 PC)
  payload 검사 → 그 PC 보낸 기록(revisit-sent.dat, DPAPI) 읽기 → 기간 안 내원 차트(RevisitSql.Visits) ∪ 꼬리표 바뀐 차트 ∪ 못 보냄 차트
  → dry면 숫자만 / 아니면 앞 500명 사람 줄(RevisitSql.Charts, 100명씩) → 리비짓 칸 → 토큰(메모리, 14분) → jobs POST(idempotency-key)
  → 상태 GET(5분까지) → 보낸 기록 쓰기 → 숫자 조각 답
```
- 화면 ↔ Worker ↔ 도우미 사이 환자 값(차트번호 → 꼬리표 표, 비트 조각)은 브라우저 안(postMessage)과 통로 포트로만 간다. 화면 쪽(`runRevisit`·설정 화면·`RevisitAuto`)은 Worker 답의 숫자만 쥔다
- 서버로 가는 것: 설정 켜기·시각, 꼬리표 규칙, 기록 숫자(보냄·새로·고침·그대로·휴대폰 없음·안 받음·합침·꼬리표만), 꼬리표 id별 수, 오류 번호, `pc_tag`, 리비짓 병원 번호

## 3. 구성 요소 / 인터페이스

### 3-1. 모양 `src/types/revisit.ts` (TASK-2)
```ts
export type RevisitTagKind = 'fu' | 'recall' | 'lapsed' | 'rx'
export type FuParams = { split: 'all' | '주사' | 'F/U'; days: number; cond: boolean }        // days 1~90
export type RecallParams = { rule: 'all' | 'cartilage' | 'vitamin-d'; days: number; past: boolean } // days 1~180
export type LapsedParams = { months: 1 | 3 | 6 | 12 }
export type RxParams = { group: string }                                                     // stats_rx_groups.id
export type RevisitTagRule = { id: string; name: string; enabled: boolean; sort: number } & (
  | { kind: 'fu'; params: FuParams } | { kind: 'recall'; params: RecallParams }
  | { kind: 'lapsed'; params: LapsedParams } | { kind: 'rx'; params: RxParams })
export type RevisitTagDraft = Omit<RevisitTagRule, 'id' | 'sort'> & { id: string | null }
export type RevisitRxGroup = { id: string; name: string; codes: string[] }
export type RevisitRunKind = 'first' | 'open' | 'evening' | 'manual'
export type RevisitPlan = {
  enabled: boolean; autoOn: boolean; firstOpenOn: boolean; eveningOn: boolean; eveningAt: string
  pcTag: string | null; revisitHospital: number | null; testedAt: string | null
  stopError: 'E-REVISIT-KEY' | 'E-REVISIT-IP' | 'E-REVISIT-HOSPITAL' | null; stopAt: string | null
  throughDay: string | null; firstFrom: string | null; firstTo: string | null
  firstState: 'none' | 'running' | 'done'; firstPausedOn: string | null; firstFinishedAt: string | null
  today: string; tags: RevisitTagRule[]
}
export type RevisitCounts = { picked: number; created: number; updated: number; same: number
  noPhone: number; rejected: number; duplicate: number; tagOnly: number }
export type RevisitRun = { id: string; kind: RevisitRunKind; from: string | null; to: string | null
  startedAt: string; beatAt: string; finishedAt: string | null; stopped: boolean; error: string | null
  planned: number | null; plannedVisit: number | null; plannedTagOnly: number | null
  batchesTotal: number | null; batchesDone: number; counts: RevisitCounts; tagCounts: Record<string, number> }
// 도우미 답(숫자·참거짓·짧은 글자만)
export type RevisitStatus = { v: 1; hasKey: boolean; hospital: number | null; pcTag: string | null; testedAt: string | null }
export type RevisitPing = { v: 1; ok: true; hospital: number; testedAt: string }
export type RevisitLink = { v: 1; saved: true; hospital: number; pcTag: string; testedAt: string } | { v: 1; saved: false }
export type RevisitDryReply = { v: 1; dry: true; picked: number; visit: number; tagOnly: number; batches: number }
export type RevisitPushReply = { v: 1; dry: false; picked: number; visit: number; tagOnly: number; sent: number
  created: number; updated: number; same: number; noPhone: number; rejected: number; duplicate: number; left: number; more: boolean }
// Worker 메시지(화면 → Worker / Worker → 화면)
export type RevisitScreenMessage =
  | { type: 'stored'; id?: string; code?: string }
  | { type: 'plan'; today: string }
  | { type: 'piece'; kind: 'followup' | 'injection'; from: string; to: string; id?: string; code?: string }
  | { type: 'lastvisit'; from: string; to: string; id?: string; code?: string }
  | { type: 'tags'; today: string; rules: RevisitTagRule[]; groups: RevisitRxGroup[] }
  | { type: 'count'; today: string; rule: RevisitTagDraft; groups: RevisitRxGroup[] }
  | { type: 'push'; run: RevisitRunKind; from: string | null; to: string | null; dry: boolean }
export type RevisitWorkerMessage =
  | { type: 'stored' | 'piece' | 'lastvisit'; ok: true } | { type: 'stored' | 'piece' | 'lastvisit'; ok: false; code: string }
  | { type: 'plan'; followup: { from: string; to: string }[]; recall: { from: string; to: string }[] }
  | { type: 'tags'; ok: true; counts: Record<string, number>; charts: number } | { type: 'tags'; ok: false; code: string }
  | { type: 'count'; ok: true; n: number } | { type: 'count'; ok: false; code: string }
  | { type: 'pushed'; ok: true; reply: RevisitDryReply | RevisitPushReply } | { type: 'pushed'; ok: false; code: string }
```

### 3-2. 순수 계산 `src/lib/revisit/` (환자 자료 아님, TASK-2)
- `tags.ts`: `TAG_MAX = 10`, `TAG_NAME_MAX = 20`, `DEFAULT_TAGS`(셋, AC-9708.2), `NEW_TAG_DRAFT`(F/U · all · 30 · false), `nameErrors(name, others, selfId)` → 시안 글 넷(차례: 빈 이름 → 빈칸 → 길이 → 같은 이름, 글자 수는 `Array.from`, 같은 이름은 앞뒤 빈칸 뺀 소문자 비교), `readRule(row)`(서버 줄 → 규칙, 모르는 kind·틀린 params → null), `paramsErrors(kind, params)`(days 범위 · months 넷 · group 있음), `condText(rule, groups)`(시안 `condText` 그대로: `F/U 예정 · 구분 {전체|주사|F/U} · 다음 날짜가 {N}일 안{ · 조건부 포함}` · `정기 주사 · {연골주사 · 비타민D|연골주사|비타민D} · 다음 예정일이 {N}일 안{ · 지난 예정 포함}` · `장기 미방문 · 마지막 내원 뒤 {1달|3달|6달|1년} 넘음` · `마지막 진료 · 처방 묶음 ‘{묶음 이름}’`(못 찾으면 9절)), `nextSort(rules)`
- `schedule.ts`: `dueKind(plan, now, runsToday)` → `'first' | 'open' | 'evening' | null`(AC-9710.2 차례, 서버가 다시 봄), `windowFor(kind, plan, today)` → `{from, to} | null`(`first` = `firstFrom~firstTo`가 있으면 그것, 없으면 `T−1년+1 ~ T` — `addMonthsToDay(T, -12)` 다음 날, `open` = `through+1 ~ T−1`(비면 null), `evening`·`manual` = `min(through+1, T) ~ T`, 400일 넘으면 끝에서 400일), `isEveningTime(at)`(`HH:MM` 검사)
- `reply.ts`: `readStatus`·`readPing`·`readLink`·`readPushReply`(dry/아님) — 정한 칸만, 숫자는 0~1,000,000 정수, `pcTag` `^[0-9a-f]{16}$`, `testedAt` ISO 30자 이하, 병원 번호 1~2,147,483,647. 아니면 null(웹 통로 `checkResult`와 Worker가 쓴다)
- `text.ts`: 화면 글 만들기(시안 글 그대로 + 9절): 날짜(`12월 1일 08:47`, `11월 30일 (월)`, `2025년 12월 2일`), 어떻게(`그날 처음 열 때`·`저녁 넣기`·`처음 1년 넣기`·`지금 넣기`), 온 날(`지난 1년`·하루·`~` 기간·`—`), 실패 까닭(9절 표), 끝 줄 `넣었어요 — …`, 넣는 중 줄, 처음 1년 줄·남은 시간, 카드 머리 요약, 천 단위 쉼표

### 3-3. 꼬리표 판정 `src/lib/patients/revisitTags.ts` (환자 자료 구역, TASK-7)
```ts
export type LastVisitRow = { chart: string; last: string /* YYYY-MM-DD */; days: number; rx: { code: string; name: string | null }[] }
export function readLastVisits(json: unknown, expect: { from: string; to: string }): LastVisitRow[] // 틀리면 throw
export function revisitTags(input: { today: string; rules: readonly RevisitTagRule[]; groups: readonly RevisitRxGroup[]
  followup: readonly FollowupRow[]; recall: readonly RecallRow[]; lastVisits: readonly LastVisitRow[] }):
  { tagNames: string[]; tags: Record<string, number[]>; counts: Record<string, number> }
export function countRule(input: Omit<…, 'rules'> & { rule: RevisitTagDraft }): number
```
- 판정 규칙은 AC-9709.2~9709.6. F/U 줄의 `plan`·`visitKind`·`next`, 정기 주사 줄의 `ruleId`·`due`는 지금 `types/patients.ts` 그대로 쓴다. 장기 미방문 경계는 `lib/patients/lapsed.ts`의 `monthsBack`(bucketOf와 같은 비교), 처방 겹침은 `lastRxOf`와 같은 대소문자 무시 비교
- 차트번호는 비트 글자 그대로(앞뒤 빈칸만 뺌). F/U·정기 주사 줄의 차트번호와 `lastvisit` 차트번호가 같은 글자로 맞는다(둘 다 비트 `OcmChtNum`·83/47 표 차트번호 — 환자 탭이 이미 같은 키로 잇는다). 줄 수 한도 50,000차트(넘으면 throw → `E-REVISIT-TAGS`)

### 3-4. Worker `src/workers/revisit.worker.ts` + `src/workers/revisit/handler.ts` (환자 자료 구역, TASK-11)
- 입구는 `patients.worker.ts`와 같은 모양(`bridge-port` → 포트, 나머지 → `handler.onScreen`). 환자 탭 Worker와 **따로**다(환자 탭 저장을 쓰지 않음 · 환자 탭 handler를 고치지 않음). 계산 부품은 `src/workers/patients/{jobs,plan,assemble}.ts`·`src/lib/patients/*`를 가져다 쓰기만 한다
- 메시지는 3-1. 차례: `stored`(store.load 조각 → `readStoreReply`로 정기 주사 기록·표시 읽기, 저장 못 불러옴이면 기록 없이 계속 · 답 ok) → `plan`(`followupPlan`·`recallPlan`) → `piece`(조각 → `readTargets`) → `lastvisit`(→ `readLastVisits`) → `tags`(`buildFollowup`·`mergeRecall`→`buildRecall`로 보기 모양 → `revisitTags` → 차트 표를 Worker 안에 두고 counts만 답) → `push`(payload `{v:1, run, from?, to?, dry, tagNames, tags}`를 글자로 만들어 포트 `{type:'send', ticket, cmd:'revisit.push', payload}` → `sent`의 id 조각을 모아 JSON → `readPushReply` → `pushed`). `count`는 같은 보기 모양으로 `countRule`만
- 조각·포트가 실패하거나 모양이 틀리면 `ok:false`, 번호는 도우미 번호(`E-REVISIT-*`·`E-BIT-*`·`E-HELPER-*`·`E-BRIDGE-*`) 그대로, 보기 모양·판정 실패는 `E-REVISIT-TAGS`. 화면에 차트번호·이름·꼬리표 표를 보내지 않는다(guardrails 울타리 그대로: 네트워크·저장소·console 없음)

### 3-5. 저장 층 `src/lib/storage/revisitSync.ts` (TASK-10)
```ts
export async function loadRevisitPlan(): Promise<RevisitPlan | null>            // rpc revisit_plan, 실패 E-REVISIT-READ
export async function saveRevisitSchedule(v: { autoOn; firstOpenOn; eveningOn; eveningAt }): Promise<void> // upsert onConflict hospital_id, 네 칸만, E-REVISIT-SAVE
export async function listRevisitRuns(limit = 10): Promise<RevisitRun[]>        // select revisit_runs order started_at desc
export async function addRevisitTag(d: RevisitTagDraft & { sort: number }): Promise<void>
export async function updateRevisitTag(id: string, d: Partial<RevisitTagDraft>): Promise<void>
export async function deleteRevisitTag(id: string): Promise<void>
export async function linkRevisit(pcTag: string, hospital: number): Promise<void> // rpc revisit_link
export async function noteRevisitTest(pcTag: string, error: string | null): Promise<void> // rpc revisit_test
export async function claimRevisitRun(a: { kind; from; to; pcTag; manual }): Promise<string | null> // rpc revisit_claim
export async function reportRevisitRun(a: { run; done; stopped; error; counts; tagCounts? }): Promise<void> // rpc revisit_report
```
- 몸통에 `hospital_id`·`updated_at`·환자 값 없음. 실패 번호는 읽기 `E-REVISIT-READ`, 쓰기 `E-REVISIT-SAVE`, 꼬리표 넣기의 23514(10개) · 23505(같은 이름)는 그 까닭으로 나눈다(화면 글 9절). counts 열쇠는 `picked·created·updated·same·noPhone·rejected·duplicate·tagOnly·batches`(더하기)와 `planned·plannedVisit·plannedTagOnly·batchesLeft`(미리 세기)

### 3-6. 넣기 차례 `src/components/revisit/run/` (TASK-12, 화면 쪽 · 숫자만)
- `runRevisit(deps, req: { kind: RevisitRunKind; manual: boolean }): Promise<RunOutcome>` — 훅이 아니다(`components/autoUpload/runUpload.ts` 본보기). deps: 저장 층 함수(3-5), `rxGroups()`, `openLane()`(새 revisit Worker와 그 Worker를 붙인 통로를 함께 연다 — `connectScreenBridge({runtime, worker})`. 확장은 연결을 하나만 받아 조각을 받을 Worker와 통로를 한 번에 연다. hello·call·stream·close·yielding — 뒤에서는 `enterBackground`, 화면에서는 화면 통로), `onProgress(p)`, `stopRequested()`
- 차례(2절): 계획 → 멈춤 오류면 끝(통로를 열지 않음, AC-9710.1 · manual은 화면이 막음) → hello(옛 판이면 `{state:'old'}`, 기록 없음) → `revisit.status`(열쇠 없음 `nokey` · pcTag 다름 `other-pc`, 기록 없음) → `windowFor` → 잡기(null이면 `busy`) → Worker 싣기(조각 하나라도 실패면 `E-REVISIT-TAGS`로 보고하고 끝) → `tags` → dry → 보고(미리 세기) → 묶음마다 push → 보고(그 묶음 숫자, 마지막에 tagCounts) → 끝 보고. 오류 번호는 그대로 보고(멈춤 셋은 서버가 멈춤으로 적음)
- `onProgress`: `{phase:'read'|'push', visit, tagOnly, planned, batchesDone, batchesTotal, counts}`(숫자만) — 설정 화면이 넣는 중 줄·처음 1년 상자를 바로 그린다
- `stopRequested()`가 참이면 지금 묶음 답을 받은 뒤 `stopped`로 끝 보고. 통로가 `yielding()`(화면이 달라 함)이어도 같다(처음 1년이면 멈춘 날 표시를 하지 않게 `stopped` 대신 끝 보고 없이 Worker·통로만 닫음 — 기록은 3분 뒤 이어 넣기 대상)
- 묶음 사이마다 `loadPlan()`을 다시 읽는다(데스크도 읽힘). 처음 1년이면 `firstPausedOn === plan.today`(다른 탭·창에서 누른 [멈추기]), 아니면 계획 꺼짐·멈춤 오류면 지금 묶음 뒤 `stopped`로 끝 보고하고 끝낸다(서버가 이미 닫은 기록이면 그 보고는 무시돼도 된다). 다시 읽기가 실패하면 그대로 이어 간다
- `preview.ts`: `openRevisitPreview(deps)` → `{ count(rule): Promise<number | null>; close() }`. 처음 부를 때 한 번만 Worker를 싣고(같은 통로 차례, push 없음) 규칙마다 `count`. 도우미 없음·옛 판·실패면 null

### 3-7. 저절로 넣기 `src/components/revisit/auto/` (TASK-13)
- `RevisitAuto.tsx`: 아무것도 그리지 않는다. `AppShell`이 `AutoUpload`·`GoogleSheetAuto`·`GcalSync` 옆에 늘 그린다. 보는 중(`useReadOnly`·보기 쿠키)이면 아무것도 안 함
- 차례 판단 `createRevisitAuto(deps)` → `{ tick(); stop() }`(`RevisitAuto.tsx` 안에 둔다 — 이름이 대소문자만 다른 `revisitAuto.ts`는 윈도우에서 같은 파일로 풀려 만들지 않는다. 시험 파일 `revisitAuto.test.ts`는 그대로): `START_DELAY_MS = 15_000`, `TICK_MS = 30_000`, `LOCK = 'ssk-revisit'`. 한 차례: 계획 → `dueKind` → 없으면 끝(통로 건드리지 않음) → `enterBackground`(못 잡으면 다음 차례) → `navigator.locks.request(LOCK, {ifAvailable:true})` → `runRevisit({kind, manual:false})`. 넣는 PC가 아님·옛 판이면 10분 동안 다시 묻지 않는다(`PROBE_MS`, `sheetAuto`와 같은 까닭). 탭이 숨어도 돈다(9절). 던지지 않는다
- 쉬기(데스크는 기록을 못 읽어 서버를 계속 두드리지 않게 · 이 탭 메모리에만, 서버 날짜 `plan.today`가 바뀌면 지움 · 쉬는 종류는 건너뛰고 다음 종류를 본다): 잡기 null(`busy`)이면 날마다 넣기는 그날 그 종류를 다시 잡지 않고 다음 차례, 처음 1년은 3분 · 실패·멈춤으로 끝남·날마다 넣기가 화면에 비킴 30분(AC-9710.5) · 성공은 그날 다시 안 함 · 잡기 전 오류·다른 탭이 통로를 쥠·처음 1년이 비킴 3분 · 넣는 PC 아님·열쇠 없음·옛 판·도우미 없음 10분(서버 `pc_tag`가 바뀌면 바로 다시 물음). 확장 통로(`chrome.runtime`)가 없는 브라우저는 계획도 읽지 않는다

### 3-8. 설정 화면 `src/components/revisit/settings/` (TASK-14·15·16)
- `RevisitSetting.tsx`(patients-excel 파일, TASK-16): 제목 `리비짓`, 설명 끝 문장 더하기, 꺼짐이면 `RevisitOffBox`, 켜짐이면 `<RevisitSync tags={(ctx) => <RevisitTags {...ctx} />} />`(`counts`가 null이면 `{}`를 넘겨 줄마다 `—`)
- `RevisitSync.tsx`(TASK-15): 머리·안 메뉴(AC-9702.1), `useRevisitSync()`(계획·기록·묶음 읽기, 30초마다 다시 읽기, 이 PC hello·status, 넣기 차례 부르기·진행 상태) → `넣기` = `PushView`(열쇠 아직 → `KeySteps` / 아니면 `StatusBand` · `ErrorBox` · `RunTiles` · `FirstBlock` · `RunActions` · `RunRecords` · `WhenCard` · `PrivacyNote`), `꼬리표` = `tags` prop(`ReactNode` 또는 `(ctx: RevisitTagsContext) => ReactNode`, ctx = `{ rules, groups, counts, readOnly, onSaved, countFor, onEditorClose }` — `countFor`는 미리 세기 통로를 처음 부를 때 열고, 편집기가 닫히거나(`onEditorClose`) [넣기]로 돌아오면 닫는다. 통로를 쥔 채 두면 저녁 저절로 넣기·다른 탭의 도우미 부르기가 바쁨이 된다)
- `tags/RevisitTags.tsx`·`tags/TagEditor.tsx`(TASK-14): 목록·편집기·지우기 확인 줄. props `{ rules, groups, counts, readOnly, onSaved, countFor(rule), onEditorClose?() }`(`onEditorClose`는 선택 — 편집기가 닫히면 부른 쪽이 미리 세기 통로를 닫을 수 있게), 저장은 저장 층 함수를 바로 부른다
- 버튼·칩·띠·상자 모양은 시안 class와 앱 공용 부품(지금 설정 칸의 `btn-pri`·`btn-sec`·체크 상자·스위치)을 따른다. 그림은 `Icon`(있는 `lock`·`check`·`alert`·`upload`·`monitor`, patients-excel이 더한 `plus`·`external`, 이 기능이 더하는 `key`(시안 SVG 그대로)·`box`(자료실))

### 3-9. 명령 표 `src/lib/bridge/commands.json` (TASK-8)
```json
"revisit.status": { "patient": false, "args": {} },
"revisit.link":   { "patient": false, "confirm": true, "args": {} },
"revisit.ping":   { "patient": false, "args": {} },
"revisit.push":   { "patient": true, "send": true, "args": { "payload": { "type": "payload", "fields": {
  "v":        { "type": "int", "min": 1, "max": 1 },
  "run":      { "type": "enum", "values": ["first", "open", "evening", "manual"] },
  "from":     { "type": "date", "optional": true },
  "to":       { "type": "date", "optional": true },
  "dry":      { "type": "bool" },
  "tagNames": { "type": "array", "min": 0, "max": 10, "items": { "type": "string", "min": 1, "max": 20, "pattern": "^\\S{1,20}$" } },
  "tags":     { "type": "json", "of": "object" } } } } }
```
- `contact.targets` kind 값에 `"lastvisit"`를 더한다(다른 칸 그대로)
- `types/bridge.ts`: `SmallCommand`에 셋, `PatientSendCommand = 'store.save' | 'bit.input' | 'revisit.push'`, `ResultMap`에 `RevisitStatus`·`RevisitPing`·`RevisitLink`, `ArgsMap['contact.targets']`의 kind에 `lastvisit`(`types/patients.ts`의 `TargetsKind`는 환자 탭 조각 kind라 그대로). `protocol.ts` `checkResult`는 `lib/revisit/reply`로 셋을 본다. `client.ts`의 보내기는 지금 그대로(store.save 말고는 조각 답 — `revisit.push`도 조각). 진행 답은 `bit.input`만(그대로)
- `versions.ts`: `LATEST_HELPER = '0.16.1'`(0.16.0 + 차트번호 앞 빈칸 고침, TASK-19), 새 `REVISIT_HELPER = '0.16.0'`·`REVISIT_EXTENSION = '0.6.0'`(주석 형식은 `SHEET_*`와 같음)

### 3-10. 도우미 (TASK-3 Core · TASK-4 lastvisit · TASK-9 윈도우·잇기)
- `helper/src/Precheck.Core/Revisit/`(netstandard2.0, 시험 가능한 논리): `RevisitUrls`(Base `https://api.re-visit.kr`, 경로 넷, `IsAllowed(uri)`), `RevisitSql`(`Visits`·`Charts`, 허용 목록·파라미터), `RevisitPayload`(payload 읽기·검사), `RevisitPick`(후보 고르기, 4-1), `RevisitFields`(칸 만들기 4-2: 주민번호 가리기·휴대폰 꼴·보험 맞춤·성별·생일·내원 시각), `RevisitBatch`(500명 · 512,000바이트), `RevisitApi`(토큰 · jobs · 상태 · 다시 하기 · 번호 정하기, `IRevisitTransport`·`IRevisitClock`·`IRevisitDelay`), `RevisitKeyStore`·`RevisitSentStore`(머리 + `IProtector`, 임시 → `File.Replace` .bak, 크기 한도), `RevisitPorts`(`IRevisitKeyWindow` — 창 결과 `{saved, clientId, secret, hospital, testedAt}`, 창 안 [연결 시험]은 `RevisitApi.Ping` 콜백), `RevisitCommands.Register(dispatcher, services)`(넷), `RevisitErrors`(번호 상수)
- `helper/src/Precheck.Core/Contact/LastVisitTargets.cs`(+ `ListSql.LastVisitSql`, `ContactCommands` kind 분기)
- `helper/src/Precheck.Windows/RevisitKeyWindow.cs`(WinForms, `SheetConfirmWindow`와 같은 모양: STA · 맨 위 · 600 · 맑은 고딕 · 기본 단추 [취소] · 10분 타이머), `RevisitHttpTransport.cs`(`SheetHttpTransport`와 같은 `HttpWebRequest` TLS 1.2 · 넘김 따라가지 않음 · 60초, `RevisitUrls.IsAllowed`가 아니면 보내지 않음), `helper/src/Precheck.Helper/Commands/RevisitHelperServices.cs`(저장 폴더 · `DpapiProtector` · 창 · 통로), `Program.cs`에 `RevisitCommands.Register` 한 줄, `Bit/Sql.cs` `IsAllowed`·`ParametersOf` 사슬에 `Revisit.RevisitSql`
- 답: `revisit.status`·`ping`·`link`는 result(환자 자료 아님). `revisit.push`는 환자 자료 명령이라 조각(chunk…end)으로 답한다(Dispatcher 규칙 그대로 — store.save 예외를 넓히지 않음). 조각 속 JSON은 숫자뿐

### 3-11. 오류 번호 글 (`src/lib/errors.ts`, TASK-6)
| 번호 | what | fix |
|---|---|---|
| E-REVISIT-KEY | 리비짓이 열쇠를 받지 않았어요 | 리비짓 원장 계정의 Open API 화면에서 열쇠가 있는지 보고, 비트 PC에서 [열쇠 다시 넣기]로 새 열쇠를 넣어 주세요. |
| E-REVISIT-IP | 리비짓이 이 의원 인터넷 주소(IP)를 막았어요 | 리비짓 원장 계정의 Open API 화면 › 허용 IP에 이 의원 인터넷 주소를 더한 뒤 [연결 시험]을 눌러 주세요. |
| E-REVISIT-HOSPITAL | 리비짓이 이 열쇠로 넣는 것을 막았어요 | 열쇠에서 읽은 리비짓 번호가 이 의원 것인지 보고 [열쇠 바꾸기]에서 번호를 고친 뒤 [연결 시험]을 눌러 주세요. |
| E-REVISIT-BUSY | 리비짓이 지금 바빠요 | 잠시 뒤 다시 넣어 주세요. 저절로 넣기는 다음 차례에 이어서 해요. |
| E-REVISIT-NET | 리비짓에 닿지 못했어요 | 비트 PC의 인터넷 연결을 보고 잠시 뒤 다시 넣어 주세요. 멈춘 날부터 이어 넣어요. |
| E-REVISIT-TIMEOUT | 리비짓이 답을 늦게 줬어요 | 넣은 분은 리비짓이 마저 처리해요. 다음 넣기 때 빠진 분을 다시 넣어요. |
| E-REVISIT-FAILED | 리비짓이 넣기를 끝내지 못했어요 | 잠시 뒤 다시 넣어 주세요. 되풀이되면 리비짓에 이 번호를 알려 주세요. |
| E-REVISIT-NOKEY | 이 PC에 리비짓 열쇠가 없어요 | 설정 → 리비짓 → 리비짓 넣기에서 [열쇠 넣기]를 눌러 이 PC에 열쇠를 넣어 주세요. |
| E-REVISIT-READ | 리비짓 넣기 설정을 읽지 못했어요 | 인터넷 연결을 보고 [다시 불러오기]를 눌러 주세요. |
| E-REVISIT-SAVE | 리비짓 넣기 설정을 저장하지 못했어요 | 바꾼 값은 화면에 남아 있어요. 잠시 뒤 다시 저장해 주세요. |
| E-REVISIT-TAGS | 비트에서 꼬리표 조건을 보지 못했어요 | 비트가 켜져 있는지 보고 다시 넣어 주세요. 이번에는 아무도 넣지 않았어요. |

## 4. 도우미 넣기 자세히 (`revisit.push`, TASK-3)

### 4-1. 후보 고르기
1. payload 검사: `tags` 열쇠는 `^[0-9]{1,20}$`(차트번호, 50,000개 이하), 값은 `0 ≤ n < tagNames.length` 정수 오름차순·겹침 없음 배열(빈 배열은 틀림 — 꼬리표 없는 차트는 빼고 보냄), `from`·`to`는 둘 다 있거나 둘 다 없음, `from ≤ to ≤ 오늘`, 400일 이하, `run = 'first'`면 둘 다 있어야. 틀리면 `E-HELPER-BAD-MESSAGE`(비트·리비짓 안 건드림)
2. 열쇠 없음 → `E-REVISIT-NOKEY`. 보낸 기록의 병원 번호가 지금 열쇠 병원과 다르면 기록을 비운다(AC-9711.8)
3. 기간이 있으면 `RevisitSql.Visits(@from, @to, @hospital)` → 기간 안 센 접수가 있는 차트 집합 V
4. 꼬리표 묶음: 차트마다 `new = tags[c]`를 이름 목록으로(`tagNames[n]`), `old = 기록[c].t`(없으면 빈). `new ≠ old`(차례 무시 집합 비교)면 T에 넣는다(`tags`에 있는 차트 + 기록에 꼬리표가 있는 차트 모두 본다)
5. X = 기록이 '못 보냄'인 차트(다시 읽어 볼 차트)
6. 후보 = V ∪ T ∪ X, 차트번호 차례(숫자 길이 → 글자). `dry`면 여기서 숫자만(picked = |후보|, visit = |후보 ∩ V|, tagOnly = picked − visit, batches = ⌈picked/500⌉ — X만 남은 차트도 picked에 든다)
7. 아니면 후보 앞 500명을 `RevisitSql.Charts`(100명씩)로 읽는다. 읽은 마지막 내원일 d·꼬리표 t가 기록과 같고 기록이 '보냄'이면(기간 안에 왔지만 이미 같은 날까지 보냄) 그 차트는 건너뛴다(셈에 없음, 남은 후보에서도 빠짐). '못 보냄'이고 d·t가 같고 여전히 못 보내면 셈 없이 그대로 둔다(AC-9711.5)

### 4-2. SQL (허용 목록, 읽기 전용)
- `Visits`: `SELECT DISTINCT NULLIF(RTRIM(c.OcmChtNum),'') FROM dbo.OcmInf c WHERE c.OcmAcpDtm >= @from AND c.OcmAcpDtm < @toNext AND c.OcmPatTyp='O' AND c.OcmComStt IN ('WN','HN','TN','PN') AND c.OcmRsuYon<>'O' AND EXISTS(이 병원 DepMst, ListSql과 같은 조건)` (`@from`·`@toNext`는 `yyyyMMdd0000` Char 12)
- `Charts`: 차트 100칸(`@c00`~`@c99`, 남는 칸 NULL)에 대해 `PbsChtNum`·`PbsPatNam`·`LEFT(PbsResNum,7)`·`PbsSexTyp`·`PbsBirDte`·`PbsCelPhn` + 그 차트의 마지막 센 접수 `OcmAcpDtm`·`OcmInsCod`(오늘 지금까지 포함, 같은 병원 조건). **`PbsResNum`은 `LEFT(…, 7)` 꼴로만** 나온다(시험이 SQL 글자를 본다). 주소·집 전화·메모 칸은 없다. 차트 칸과는 `WHERE LTRIM(RTRIM(b.PbsChtNum))<>'' AND LTRIM(RTRIM(b.PbsChtNum)) IN (…)`로 견준다 — 비트 `PbsChtNum`은 char(14) 오른쪽 맞춤(앞 빈칸)이고 후보는 앞뒤를 뗀 글이라, 그냥 `b.PbsChtNum IN (…)`이면 아무도 찾지 못한다(0.16.0 처음 1년 6,657명이 모두 '도우미가 뺌'이 된 까닭, AC-9711.9). 마지막 접수 잇기 `c.OcmChtNum=b.PbsChtNum`은 두 칸이 같은 꼴이라 그대로
- 둘 다 `Bit/Sql.cs`의 허용 목록 사슬로만 돈다(TASK-9). 비트는 읽기만

### 4-3. 리비짓 칸
- AC-9711.4 그대로. 휴대폰: 숫자만 뽑아 `^01[016789][0-9]{7,8}$`이면 11자리 `3-4-4`, 10자리 `3-3-4`. 생일: `PbsBirDte`가 있는 날(`yyyyMMdd`)이면 `YYYY-MM-DD`, 아니면 `birthDate`·`birthYear` 없음. 이름은 50자 넘으면 rejected(9절). 주민번호 앞 7자리 꼴은 한 함수(`RevisitFields.Rrn`)라 리비짓이 `YYMMDD-G`만 받으면 거기만 고친다(10절)
- 칸 차례는 `name, phone, rrn, gender, birthDate, birthYear, chartNumber, visitedAt, insurance, tagNames`. JSON은 `System.Text.Json`, 한글 그대로(UTF-8)

### 4-4. 보내기 · 상태 · 다시 하기
- 토큰·jobs·상태는 AC-9712.1~9712.4. 몸통 크기는 보내기 전 UTF-8 바이트로 잰다. `idempotency-key`는 그 묶음의 다시 하기에서만 같다(서로 다른 묶음에 같은 글자를 쓰지 않음 — 리비짓 안내)
- 1분 60번 한도: 한 부르기는 토큰 ≤1 + POST 1(+다시 하기 3) + GET ≤ 70(5분 · 2·5초) — 넘지 않게 GET 간격을 지킨다. 토큰 받기 실패가 5번 쌓이면 리비짓이 10분 잠그므로 `E-REVISIT-KEY`·`E-REVISIT-IP` 뒤에는 저절로 넣기가 서버 멈춤으로 서고(AC-9710.5) 사람이 [연결 시험]을 누를 때만 다시 한다
- 상태 답 `completed` → 숫자(AC-9711.7) · `failed` → `E-REVISIT-FAILED`(기록 안 씀) · `waiting`·`active`·`delayed`·`paused` → 계속 봄. 5분 → `E-REVISIT-TIMEOUT`(기록 안 씀 — 리비짓이 나중에 끝내면 다음 넣기 때 '고침/그대로'로 다시 감)

### 4-5. 보낸 기록 `revisit-sent.dat`
- 도우미 저장 폴더(`%LOCALAPPDATA%\Seoseungkwan\PrecheckHelper\data`), 머리 `PRECHECK-STORE-1\n` + DPAPI(사용자 범위, entropy `Revisit.sent.v1`) JSON `{v:1, hospital, charts: {차트: {d: 'YYYYMMDD', t: [이름…], s: 'YYYYMMDD', k: 's'|'x'}}}`, 16MB 이하(넘으면 가장 오래 보낸 것부터 지움), 임시 파일 → `File.Replace`(.bak). 한 묶음이 끝날 때마다 쓴다
- 한 PC에서 넣기는 하나씩(이름 붙은 잠금 `Revisit.push`, 2분 기다려 못 잡으면 `E-REVISIT-BUSY`)

### 4-6. 열쇠 · 연결 시험
- `revisit-key.dat`: 같은 폴더·머리, entropy `Revisit.key.v1`, JSON `{v:1, clientId, secret, hospital, pcTag, testedAt}`, 4KB 이하
- 연결 시험(창 안 [연결 시험] · `revisit.ping`): 토큰 받기 → `GET /v1/open-api/hospitals/{hospital}/chart-sync/jobs/ssk-ping-0`(없는 job). 200·404 → 됨, 403 → `E-REVISIT-HOSPITAL`, 토큰 401·403 → `E-REVISIT-KEY`·`E-REVISIT-IP`. 환자는 보내지 않는다(10절 확인할 것)
- 창의 시험 실패 글(9절)과 번호는 창 안에만, 웹에는 `{saved:false}` 또는 저장 결과만

## 5. 언제 넣나 (정리)
| 종류 | 누가 | 기간 | 조건 |
|---|---|---|---|
| first | 열쇠 저장 직후(화면) · 앱 틀 | `firstFrom~firstTo`(처음 정한 1년) | 처음 1년 끝나지 않음 · 멈춘 날이 오늘 아님(화면 [이어 넣기]는 됨) |
| open | 앱 틀 | `through+1 ~ T−1`(비면 꼬리표만) | 처음 1년 끝 · 저절로·그날 처음 켜짐 · 오늘 성공 없음 · 실패 3번 아래 · 마지막 실패 30분 뒤 |
| evening | 앱 틀 | `min(through+1,T) ~ T` | 같음 + 지금 ≥ 저녁 시각 · 저녁 켜짐 |
| manual | 원장 [지금 넣기] | `min(through+1,T) ~ T` | 처음 1년 끝 · 멈춤 없음 |
- `through_day`는 늘 '그 날 하루가 다 지난 날'까지만(오늘은 끝나지 않았으므로 `min(기간 끝, 오늘−1)`). 그래서 저녁·지금 넣기 뒤에도 다음 날 처음 열 때 오늘을 한 번 더 읽고, 이미 보낸 분은 도우미 기록으로 빠진다
- 모든 종류에서 살아 있는 넣기(끝나지 않음 · 3분 안 소식)가 있으면 잡지 않는다. 소식이 끊긴 `first`는 같은 줄을 되살려 이어 넣고, 다른 종류는 `stopped`로 닫는다

## 6. 서버: `supabase/migrations/20261201200000_revisit_sync.sql` (SQL 필요, TASK-5)
```sql
-- 리비짓 넣기 DB: revisit_settings 칸 더하기 · 꼬리표 표 revisit_tags · 넣기 기록 표 revisit_runs ·
-- 함수 다섯 revisit_plan·revisit_link·revisit_test·revisit_claim·revisit_report (spec revisit-sync REQ-9716, ADR-057)
--
-- 실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다(앱·CLI는 실행하지 않는다).
-- 먼저 20261201100000_revisit_settings.sql(spec patients-excel)과 그 앞 모든 migration(my_hospital_id()·touch_updated_at()·
-- my_desk_hospital_id()·admin_view_hospital_id())이 들어가 있어야 한다. 그 표·함수는 다시 만들지 않는다.
-- 20261201100000_revisit_settings.sql을 다시 붙이면 그 파일이 권한을 거두므로 이 파일도 다시 붙인다.
-- 두 번 붙여 넣어도 그대로다(칸·표·찾아보기는 없을 때만 만들고, 제약·정책·트리거·함수는 지우고 다시 만들고, 권한은 거두고 다시 준다.
-- 꼬리표 채우기는 tags_seeded가 거짓인 줄만).
-- 관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다(없으면 설정 탭 '리비짓 넣기'는 오류 카드이고 저절로 넣기는 계획을 못 읽어 쉰다.
-- '리비짓 사용' 체크 상자와 환자 탭 엑셀은 이 파일 없이도 그대로다).
--
-- 무엇을 왜(ADR-057): 비트 PC 도우미가 환자 줄을 그 의원 리비짓으로 바로 보낸다. 이 DB에는 환자 정보가 없다 — 설정(켜기·시각),
-- 꼬리표 규칙(이름·조건 숫자), 넣기 기록(숫자·날짜·오류 번호), 넣는 PC 표시(pc_tag, 무작위 16자리), 리비짓 병원 번호뿐.
-- 리비짓 열쇠(Client ID·Secret)는 여기 없다(그 PC 도우미 DPAPI에만).
-- 권한: 새 칸 가운데 원장이 고치는 넷(auto_on·first_open_on·evening_on·evening_at)만 authenticated 넣기·고치기 권한을 더한다
-- (patients-excel 정책 그대로 내 병원 줄만). 나머지 칸은 함수만 쓴다. revisit_tags는 원장 내 병원 읽기·넣기·고치기·지우기,
-- revisit_runs는 원장 읽기만(쓰기는 함수만). 데스크는 설정 탭을 못 열지만 비트 PC 저절로 넣기가 데스크 계정으로도 돌아야 하므로
-- revisit_plan·revisit_test·revisit_claim·revisit_report는 원장(my_hospital_id())·데스크(my_desk_hospital_id()) 둘 다 부른다
-- (ADR-049처럼 병원은 함수 안에서만 정하고 데스크는 숫자·규칙만 본다). revisit_link와 manual·p_manual은 원장만.
-- 보는 중(admin_view_hospital_id())이면 모두 막힌다(revisit_plan은 null). 날짜는 한국 날짜((now() at time zone 'Asia/Seoul')::date)

-- ① revisit_settings 칸 (원장 넷 + 함수만 쓰는 칸)
alter table public.revisit_settings
  add column if not exists auto_on boolean not null default true,
  add column if not exists first_open_on boolean not null default true,
  add column if not exists evening_on boolean not null default true,
  add column if not exists evening_at text not null default '19:30',
  add column if not exists tags_seeded boolean not null default false,
  add column if not exists pc_tag text,
  add column if not exists revisit_hospital integer,
  add column if not exists linked_at timestamptz,
  add column if not exists tested_at timestamptz,
  add column if not exists stop_error text,
  add column if not exists stop_at timestamptz,
  add column if not exists through_day date,
  add column if not exists first_from date,
  add column if not exists first_to date,
  add column if not exists first_state text not null default 'none',
  add column if not exists first_paused_on date,
  add column if not exists first_finished_at timestamptz;
alter table public.revisit_settings drop constraint if exists revisit_settings_sync_ok;
alter table public.revisit_settings add constraint revisit_settings_sync_ok check ((
  evening_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  and (pc_tag is null or pc_tag ~ '^[0-9a-f]{16}$')
  and (revisit_hospital is null or revisit_hospital > 0)
  and (stop_error is null or stop_error in ('E-REVISIT-KEY', 'E-REVISIT-IP', 'E-REVISIT-HOSPITAL'))
  and first_state in ('none', 'running', 'done')
  and ((first_from is null and first_to is null) or (first_from is not null and first_to is not null and first_from <= first_to))
) is true);
grant insert (auto_on, first_open_on, evening_on, evening_at), update (auto_on, first_open_on, evening_on, evening_at)
  on table public.revisit_settings to authenticated;

-- ② 꼬리표 표 (환자 정보 아님: 이름·조건)
create table if not exists public.revisit_tags (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  name text not null,
  enabled boolean not null default true,
  kind text not null,
  params jsonb not null default '{}'::jsonb,
  sort smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
alter table public.revisit_tags drop constraint if exists revisit_tags_ok;
alter table public.revisit_tags add constraint revisit_tags_ok check ((
  char_length(name) between 1 and 20 and name !~ '[[:space:]]'
  and kind in ('fu', 'recall', 'lapsed', 'rx')
  and jsonb_typeof(params) = 'object' and octet_length(params::text) <= 512
  and sort between 0 and 99
) is true);
create unique index if not exists revisit_tags_name on public.revisit_tags (hospital_id, lower(name));
drop trigger if exists revisit_tags_touch on public.revisit_tags;
create trigger revisit_tags_touch before update on public.revisit_tags
  for each row execute function public.touch_updated_at();

-- 10개 한도: 같은 병원 넣기를 한 줄로 세운 뒤 센다(동시에 넣어도 11번째는 23514)
create or replace function public.revisit_tags_limit()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('revisit_tags:' || new.hospital_id::text));
  if (select count(*) from public.revisit_tags t where t.hospital_id = new.hospital_id) >= 10 then
    raise exception 'revisit tags limit' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.revisit_tags_limit() from public, anon, authenticated;
drop trigger if exists revisit_tags_limit on public.revisit_tags;
create trigger revisit_tags_limit before insert on public.revisit_tags
  for each row execute function public.revisit_tags_limit();

alter table public.revisit_tags enable row level security;
revoke all on table public.revisit_tags from public, anon, authenticated;
grant select, delete on table public.revisit_tags to authenticated;
grant insert (name, enabled, kind, params, sort), update (name, enabled, kind, params, sort)
  on table public.revisit_tags to authenticated;
drop policy if exists "내 병원 리비짓 꼬리표 읽기" on public.revisit_tags;
create policy "내 병원 리비짓 꼬리표 읽기" on public.revisit_tags for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 리비짓 꼬리표 넣기" on public.revisit_tags;
create policy "내 병원 리비짓 꼬리표 넣기" on public.revisit_tags for insert to authenticated
  with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 리비짓 꼬리표 고치기" on public.revisit_tags;
create policy "내 병원 리비짓 꼬리표 고치기" on public.revisit_tags for update to authenticated
  using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()));
drop policy if exists "내 병원 리비짓 꼬리표 지우기" on public.revisit_tags;
create policy "내 병원 리비짓 꼬리표 지우기" on public.revisit_tags for delete to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.revisit_tags;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.revisit_tags as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

-- 처음 꼬리표 셋: '리비짓 사용'이 처음 참이 될 때 한 번(tags_seeded). 지우고 다시 켜도 다시 넣지 않는다
create or replace function public.revisit_seed_tags()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.enabled and not new.tags_seeded then
    insert into public.revisit_tags (hospital_id, name, kind, params, sort) values
      (new.hospital_id, 'F/U', 'fu', '{"split": "all", "days": 30, "cond": false}'::jsonb, 0),
      (new.hospital_id, '정기주사', 'recall', '{"rule": "all", "days": 30, "past": false}'::jsonb, 1),
      (new.hospital_id, '장기미방문', 'lapsed', '{"months": 6}'::jsonb, 2)
    on conflict (hospital_id, (lower(name))) do nothing;
    new.tags_seeded := true;
  end if;
  return new;
end;
$$;
revoke all on function public.revisit_seed_tags() from public, anon, authenticated;
drop trigger if exists revisit_settings_seed_tags on public.revisit_settings;
create trigger revisit_settings_seed_tags before insert or update of enabled on public.revisit_settings
  for each row execute function public.revisit_seed_tags();
-- 이미 켜진 병원(이 파일 전에 켬)도 한 번 채운다
update public.revisit_settings set enabled = enabled where enabled and not tags_seeded;

-- ③ 넣기 기록 표 (숫자만)
create table if not exists public.revisit_runs (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  kind text not null,
  day_from date,
  day_to date,
  pc_tag text not null,
  started_at timestamptz not null default now(),
  beat_at timestamptz not null default now(),
  finished_at timestamptz,
  stopped boolean not null default false,
  error text,
  planned integer,
  planned_visit integer,
  planned_tag_only integer,
  batches_total integer,
  batches_done integer not null default 0,
  picked integer not null default 0,
  created integer not null default 0,
  updated integer not null default 0,
  same integer not null default 0,
  no_phone integer not null default 0,
  rejected integer not null default 0,
  duplicate integer not null default 0,
  tag_only integer not null default 0,
  tag_counts jsonb not null default '{}'::jsonb);
alter table public.revisit_runs drop constraint if exists revisit_runs_ok;
alter table public.revisit_runs add constraint revisit_runs_ok check ((
  kind in ('first', 'open', 'evening', 'manual')
  and pc_tag ~ '^[0-9a-f]{16}$'
  and ((day_from is null and day_to is null) or (day_from is not null and day_to is not null and day_from <= day_to))
  and (error is null or error ~ '^E-[A-Z0-9-]{1,40}$')
  and least(batches_done, picked, created, updated, same, no_phone, rejected, duplicate, tag_only) >= 0
  and greatest(batches_done, picked, created, updated, same, no_phone, rejected, duplicate, tag_only) <= 1000000
  and coalesce(least(planned, planned_visit, planned_tag_only, batches_total), 0) >= 0
  and coalesce(greatest(planned, planned_visit, planned_tag_only, batches_total), 0) <= 1000000
  and jsonb_typeof(tag_counts) = 'object' and octet_length(tag_counts::text) <= 2048
) is true);
create index if not exists revisit_runs_recent on public.revisit_runs (hospital_id, started_at desc);
alter table public.revisit_runs enable row level security;
revoke all on table public.revisit_runs from public, anon, authenticated;
grant select on table public.revisit_runs to authenticated;
drop policy if exists "내 병원 리비짓 기록 읽기" on public.revisit_runs;
create policy "내 병원 리비짓 기록 읽기" on public.revisit_runs for select to authenticated
  using (hospital_id = (select public.my_hospital_id()));
drop policy if exists "보는 중에는 그 의원만 · 쓰기 없음" on public.revisit_runs;
create policy "보는 중에는 그 의원만 · 쓰기 없음" on public.revisit_runs as restrictive for all to authenticated
  using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id()))
  with check ((select public.admin_view_hospital_id()) is null);

-- ④ 함수 다섯

-- 계획: 그 병원 설정 칸·꼬리표 규칙 JSON 하나(원장·데스크). 없거나 보는 중이면 null
create or replace function public.revisit_plan()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'enabled', s.enabled, 'autoOn', s.auto_on, 'firstOpenOn', s.first_open_on, 'eveningOn', s.evening_on,
    'eveningAt', s.evening_at, 'pcTag', s.pc_tag, 'revisitHospital', s.revisit_hospital, 'testedAt', s.tested_at,
    'stopError', s.stop_error, 'stopAt', s.stop_at, 'throughDay', s.through_day,
    'firstFrom', s.first_from, 'firstTo', s.first_to, 'firstState', s.first_state,
    'firstPausedOn', s.first_paused_on, 'firstFinishedAt', s.first_finished_at,
    'today', (now() at time zone 'Asia/Seoul')::date,
    'tags', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'enabled', t.enabled,
                        'kind', t.kind, 'params', t.params, 'sort', t.sort) order by t.sort, t.created_at, t.id)
                      from public.revisit_tags t where t.hospital_id = s.hospital_id), '[]'::jsonb))
    from public.revisit_settings s
   where s.hospital_id = coalesce(public.my_hospital_id(), public.my_desk_hospital_id())
     and public.admin_view_hospital_id() is null
$$;

-- 열쇠 저장 뒤(원장만): 넣는 PC·리비짓 병원 번호. 병원 번호가 바뀌면 처음 1년을 처음부터
create or replace function public.revisit_link(p_pc text, p_hospital integer)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_hospital_id();
  v_found boolean;
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'revisit link not allowed' using errcode = '42501';
  end if;
  if p_pc is null or p_pc !~ '^[0-9a-f]{16}$' or p_hospital is null or p_hospital <= 0 then
    raise exception 'bad revisit link' using errcode = '22023';
  end if;
  update public.revisit_settings s
     set pc_tag = p_pc, linked_at = now(), tested_at = now(), stop_error = null, stop_at = null,
         first_state = case when s.revisit_hospital is distinct from p_hospital then 'none' else s.first_state end,
         first_from = case when s.revisit_hospital is distinct from p_hospital then null else s.first_from end,
         first_to = case when s.revisit_hospital is distinct from p_hospital then null else s.first_to end,
         first_paused_on = case when s.revisit_hospital is distinct from p_hospital then null else s.first_paused_on end,
         first_finished_at = case when s.revisit_hospital is distinct from p_hospital then null else s.first_finished_at end,
         through_day = case when s.revisit_hospital is distinct from p_hospital then null else s.through_day end,
         revisit_hospital = p_hospital
   where s.hospital_id = v_hospital and s.enabled
  returning true into v_found;
  if not coalesce(v_found, false) then
    raise exception 'revisit not enabled' using errcode = '42501';
  end if;
end;
$$;

-- 연결 시험 결과(원장·데스크, 넣는 PC일 때만): 되면 tested_at·멈춤 지움, 멈춤 셋이면 멈춤
create or replace function public.revisit_test(p_pc text, p_error text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := coalesce(public.my_hospital_id(), public.my_desk_hospital_id());
  v_stop boolean := p_error in ('E-REVISIT-KEY', 'E-REVISIT-IP', 'E-REVISIT-HOSPITAL');
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'revisit test not allowed' using errcode = '42501';
  end if;
  if p_pc is null or p_pc !~ '^[0-9a-f]{16}$' or (p_error is not null and p_error !~ '^E-[A-Z0-9-]{1,40}$') then
    raise exception 'bad revisit test' using errcode = '22023';
  end if;
  update public.revisit_settings s
     set tested_at = case when p_error is null then now() else s.tested_at end,
         stop_error = case when p_error is null then null when v_stop then p_error else s.stop_error end,
         stop_at = case when p_error is null then null when v_stop then now() else s.stop_at end
   where s.hospital_id = v_hospital and s.enabled and s.pc_tag = p_pc;
end;
$$;

-- 잡기(원장·데스크): 맞으면 기록 줄 id, 아니면 null. manual·p_manual은 원장만
create or replace function public.revisit_claim(p_kind text, p_from date, p_to date, p_pc text, p_manual boolean)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid := public.my_hospital_id();
  v_hospital uuid := coalesce(public.my_hospital_id(), public.my_desk_hospital_id());
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_now text := to_char(now() at time zone 'Asia/Seoul', 'HH24:MI');
  v_manual boolean := coalesce(p_manual, false);
  s public.revisit_settings%rowtype;
  v_id uuid;
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'revisit claim not allowed' using errcode = '42501';
  end if;
  if (p_kind = 'manual' or v_manual) and v_owner is null then
    raise exception 'revisit manual is owner only' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('first', 'open', 'evening', 'manual') or p_pc is null or p_pc !~ '^[0-9a-f]{16}$'
     or (p_from is null) <> (p_to is null) or p_from > p_to or p_to > v_today or p_to - p_from > 400
     or (p_kind = 'first' and (p_from is null or p_to - p_from > 366)) then
    raise exception 'bad revisit claim' using errcode = '22023';
  end if;
  -- 한 병원 잡기를 한 줄로 세운다
  select * into s from public.revisit_settings where hospital_id = v_hospital for update;
  if not found or not s.enabled or s.pc_tag is distinct from p_pc or s.stop_error is not null then
    return null;
  end if;
  if exists (select 1 from public.revisit_runs r where r.hospital_id = v_hospital
              and r.finished_at is null and r.beat_at > now() - interval '3 minutes') then
    return null;
  end if;
  -- 소식이 끊긴 넣기: first는 아래에서 되살리고, 나머지는 멈춤으로 닫는다
  update public.revisit_runs r set finished_at = r.beat_at, stopped = true
   where r.hospital_id = v_hospital and r.finished_at is null and r.kind <> 'first';

  if p_kind = 'first' then
    if s.first_state = 'done' then return null; end if;
    if s.first_state = 'running' and (s.first_from <> p_from or s.first_to <> p_to) then
      raise exception 'bad revisit first range' using errcode = '22023';
    end if;
    if s.first_paused_on = v_today and not v_manual then return null; end if;
    -- 오류로 끝난 처음 1년은 30분 뒤에 다시(원장이 누르면 바로)
    if not v_manual and exists (select 1 from public.revisit_runs r where r.hospital_id = v_hospital and r.kind = 'first'
                                 and r.error is not null and r.finished_at > now() - interval '30 minutes') then
      return null;
    end if;
    update public.revisit_runs r set beat_at = now(), pc_tag = p_pc, finished_at = null, stopped = false
     where r.id = (select r2.id from public.revisit_runs r2
                    where r2.hospital_id = v_hospital and r2.kind = 'first' and r2.error is null
                      and (r2.finished_at is null or r2.stopped) and r2.day_from = p_from and r2.day_to = p_to
                    order by r2.started_at desc limit 1)
    returning r.id into v_id;
    if v_id is null then
      insert into public.revisit_runs (hospital_id, kind, day_from, day_to, pc_tag)
      values (v_hospital, 'first', p_from, p_to, p_pc) returning id into v_id;
    end if;
    update public.revisit_settings
       set first_state = 'running', first_from = p_from, first_to = p_to, first_paused_on = null
     where hospital_id = v_hospital;
    return v_id;
  end if;

  if s.first_state <> 'done' then return null; end if;
  if p_kind = 'open' and not (s.auto_on and s.first_open_on) then return null; end if;
  if p_kind = 'evening' and not (s.auto_on and s.evening_on and v_now >= s.evening_at) then return null; end if;
  if p_kind in ('open', 'evening') then
    if exists (select 1 from public.revisit_runs r where r.hospital_id = v_hospital and r.kind = p_kind
                and (r.started_at at time zone 'Asia/Seoul')::date = v_today
                and r.finished_at is not null and r.error is null and not r.stopped) then
      return null;
    end if;
    if (select count(*) from public.revisit_runs r where r.hospital_id = v_hospital and r.kind = p_kind
         and (r.started_at at time zone 'Asia/Seoul')::date = v_today
         and r.finished_at is not null and (r.error is not null or r.stopped)) >= 3
       or exists (select 1 from public.revisit_runs r where r.hospital_id = v_hospital and r.kind = p_kind
                   and r.finished_at > now() - interval '30 minutes' and (r.error is not null or r.stopped)) then
      return null;
    end if;
  end if;
  insert into public.revisit_runs (hospital_id, kind, day_from, day_to, pc_tag)
  values (v_hospital, p_kind, p_from, p_to, p_pc) returning id into v_id;
  delete from public.revisit_runs r where r.hospital_id = v_hospital and r.started_at < now() - interval '400 days';
  return v_id;
end;
$$;

-- 보고(원장·데스크): 그 병원의 끝나지 않은 그 줄만. 숫자는 더하고(planned·batchesLeft는 미리 세기), 끝나면 설정을 고친다
create or replace function public.revisit_report(p_run uuid, p_done boolean, p_stopped boolean, p_error text,
                                                 p_counts jsonb, p_tag_counts jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := coalesce(public.my_hospital_id(), public.my_desk_hospital_id());
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_done boolean := coalesce(p_done, false);
  v_stopped boolean := coalesce(p_stopped, false);
  v_keys text[] := array['picked', 'created', 'updated', 'same', 'noPhone', 'rejected', 'duplicate', 'tagOnly',
                         'batches', 'planned', 'plannedVisit', 'plannedTagOnly', 'batchesLeft'];
  r public.revisit_runs%rowtype;
  c jsonb := coalesce(p_counts, '{}'::jsonb);
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null or p_run is null then
    raise exception 'revisit report not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(c) <> 'object' or octet_length(c::text) > 1024
     or exists (select 1 from jsonb_each(c) e
                 where not (e.key = any (v_keys)) or jsonb_typeof(e.value) <> 'number'
                    or (e.value)::numeric < 0 or (e.value)::numeric > 1000000 or (e.value)::numeric <> trunc((e.value)::numeric))
     or (p_tag_counts is not null and (jsonb_typeof(p_tag_counts) <> 'object' or octet_length(p_tag_counts::text) > 2048
         or exists (select 1 from jsonb_each(p_tag_counts) e
                     where e.key !~ '^[0-9a-f-]{36}$' or jsonb_typeof(e.value) <> 'number'
                        or (e.value)::numeric < 0 or (e.value)::numeric > 1000000)))
     or (p_error is not null and p_error !~ '^E-[A-Z0-9-]{1,40}$') then
    raise exception 'bad revisit report' using errcode = '22023';
  end if;
  select * into r from public.revisit_runs where id = p_run and hospital_id = v_hospital and finished_at is null for update;
  if not found then return; end if;
  update public.revisit_runs
     set picked = picked + coalesce((c ->> 'picked')::int, 0),
         created = created + coalesce((c ->> 'created')::int, 0),
         updated = updated + coalesce((c ->> 'updated')::int, 0),
         same = same + coalesce((c ->> 'same')::int, 0),
         no_phone = no_phone + coalesce((c ->> 'noPhone')::int, 0),
         rejected = rejected + coalesce((c ->> 'rejected')::int, 0),
         duplicate = duplicate + coalesce((c ->> 'duplicate')::int, 0),
         tag_only = tag_only + coalesce((c ->> 'tagOnly')::int, 0),
         batches_done = batches_done + coalesce((c ->> 'batches')::int, 0),
         planned = case when c ? 'planned' then r.picked + (c ->> 'planned')::int else planned end,
         planned_visit = case when c ? 'plannedVisit' then (c ->> 'plannedVisit')::int else planned_visit end,
         planned_tag_only = case when c ? 'plannedTagOnly' then (c ->> 'plannedTagOnly')::int else planned_tag_only end,
         batches_total = case when c ? 'batchesLeft' then r.batches_done + (c ->> 'batchesLeft')::int else batches_total end,
         tag_counts = coalesce(p_tag_counts, tag_counts),
         error = p_error,
         stopped = v_stopped,
         beat_at = now(),
         finished_at = case when v_done then now() else null end
   where id = p_run;
  if not v_done then return; end if;
  if p_error is null and not v_stopped then
    if r.kind = 'first' then
      update public.revisit_settings
         set first_state = 'done', first_finished_at = now(), first_paused_on = null,
             through_day = greatest(through_day, least(r.day_to, v_today - 1))
       where hospital_id = v_hospital;
    elsif r.day_to is not null then
      update public.revisit_settings set through_day = greatest(through_day, least(r.day_to, v_today - 1))
       where hospital_id = v_hospital;
    end if;
  elsif v_stopped and r.kind = 'first' and p_error is null then
    update public.revisit_settings set first_paused_on = v_today where hospital_id = v_hospital;
  end if;
  if p_error in ('E-REVISIT-KEY', 'E-REVISIT-IP', 'E-REVISIT-HOSPITAL') then
    update public.revisit_settings set stop_error = p_error, stop_at = now() where hospital_id = v_hospital;
  end if;
end;
$$;

revoke all on function public.revisit_plan() from public, anon, authenticated;
revoke all on function public.revisit_link(text, integer) from public, anon, authenticated;
revoke all on function public.revisit_test(text, text) from public, anon, authenticated;
revoke all on function public.revisit_claim(text, date, date, text, boolean) from public, anon, authenticated;
revoke all on function public.revisit_report(uuid, boolean, boolean, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.revisit_plan() to authenticated;
grant execute on function public.revisit_link(text, integer) to authenticated;
grant execute on function public.revisit_test(text, text) to authenticated;
grant execute on function public.revisit_claim(text, date, date, text, boolean) to authenticated;
grant execute on function public.revisit_report(uuid, boolean, boolean, text, jsonb, jsonb) to authenticated;
```
- 시험(`supabase/revisitSync.rls.test.ts`)은 `supabase/uisarangUpload.rls.test.ts`와 같은 방법(PGlite, 이 파일 이름보다 앞 migration 모두 → 이 파일 → 한 번 더). 원장·데스크·대기·거절·병원 없음·다른 병원·anon·관리자 보는 중을 모두 돈다
- `greatest(null, x)`는 x다(through_day가 처음 비어 있을 때). `least`·`greatest`는 null을 건너뛴다(기록 미리 세기 칸이 비어 있을 때)

## 7. ADR-057 글 · CLAUDE.md 예외 줄 (TASK-1)
`docs/ADR.md` 맨 끝:
```
### ADR-057: 리비짓 넣기 — 비트 PC 도우미가 비트 환자 줄을 그 의원 리비짓(api.re-visit.kr)으로 바로 보낸다 (열쇠는 그 PC 도우미 창 + DPAPI만 · 브라우저·서버에는 숫자만 · 꼬리표 판정은 Worker)
- 맥락: 리비짓(re-visit.kr) 캘린더·카톡을 쓰는 의원은 비트 환자를 리비짓 환자 목록에 손으로 옮긴다. 리비짓 Open API는 환자 일괄 반영(`chart-sync/jobs`)만 있다(읽기·예약 없음). 지금 규칙(ADR-016·020)은 환자 정보가 비트 PC 밖으로 가지 않는 것이고, 바깥으로 보내는 예외는 ADR-052(수납일지 구글 시트) 하나다.
- 결정: '리비짓 사용'을 켠 의원만, 그 의원 비트 PC 청구 도우미(0.16.0)가 비트를 읽어 그 의원 리비짓(`https://api.re-visit.kr`만, 와일드카드 없음)으로 이름·휴대폰·주민번호 앞 7자리(`YYMMDD-G******`, 뒤 6자리는 SQL에서부터 읽지 않음)·성별·생일·차트번호·마지막 내원일·보험·꼬리표를 바로 보낸다. 주소·집 전화·메모·진단·금액은 보내지 않는다. 리비짓 열쇠(Client ID·Secret)는 그 PC에 뜬 도우미 창에서만 넣고 DPAPI로만 둔다(웹앱 칸·서버·로그를 지나지 않음). 꼬리표 판정(F/U·정기 주사·장기 미방문·마지막 진료)은 환자 자료 구역 Worker가 하고 `차트번호 → 꼬리표` 표만 통로 보내기 명령(`revisit.push`)으로 도우미에 준다. 화면·서버에는 숫자(보냄·새로·고침·그대로·뺀 수·오류 번호)와 꼬리표 규칙만 온다. 그 PC에는 보낸 기록(차트번호·마지막 내원일·꼬리표·보낸 날, DPAPI)만 남는다. 데스크 계정으로 켜진 비트 PC도 저절로 넣도록 정의자 함수(ADR-049와 같은 방식)를 둔다.
- 대안: (가) 엑셀을 만들어 사람이 올리기 — patients-excel의 캘린더 엑셀로 이미 있음, 날마다 손이 감. (나) 서버(Vercel)가 리비짓을 부르기 — 환자 줄이 서버를 지나고 열쇠가 서버에 있어야 하며 리비짓 허용 IP가 의원 주소가 아니게 됨 → 버림. (다) 브라우저가 부르기 — 주민번호가 브라우저에 오고 CSP를 넓혀야 함 → 버림.
- 결과: 도우미의 바깥 연결이 `api.re-visit.kr` 하나 늘고, 확장 0.6.0(명령 표)과 함께 바꿔야 한다. 리비짓이 꼬리표를 바꾸는지 더하는지, 가린 주민번호로 같은 분을 알아보는지는 첫 넣기 때 확인한다(spec revisit-sync design.md 10절). 의원은 자기 리비짓 원장 계정 비밀번호를 지켜야 한다(리비짓 화면에서 환자를 볼 수 있음).
```
`CLAUDE.md` 예외 줄(ADR-053 줄 바로 다음):
```
- 예외 (ADR-057): 리비짓 넣기(`specs/revisit-sync`)만 — '리비짓 사용'을 켠 의원의 비트 PC 청구 도우미가 비트를 읽어 그 의원 리비짓(`api.re-visit.kr`만)으로 이름·휴대폰·주민번호 앞 7자리·성별·생일·차트번호·마지막 내원일·보험·꼬리표를 바로 보낸다(주민번호 뒤 6자리·주소·집 전화·메모는 보내지 않음). 리비짓 열쇠는 그 PC에 뜬 도우미 창에서만 넣고 DPAPI로만 둔다. 꼬리표 판정은 환자 자료 구역 Worker가 하고 `차트번호 → 꼬리표` 표만 통로로 도우미에 준다. 브라우저·서버에는 숫자(넣은 수·기록)와 꼬리표 규칙만 온다
```
- `src/googleLinkDocs.test.ts`의 예외 머리 목록 끝에 `'- 예외 (ADR-057)'`를 더한다(그 시험의 ADR-052·053 줄 검사는 그대로 맞는다 — 새 줄에 그 글자가 없음). 새 시험 `src/revisitDocs.test.ts`가 위 두 글의 핵심 낱말(api.re-visit.kr · 앞 7자리 · DPAPI · Worker · 숫자)을 본다

## 8. 결정과 트레이드오프
- **꼬리표는 Worker, 사람 줄은 도우미**(시안 notes 1·2): 계산을 C#로 옮기면 두 벌이 된다. 주민번호를 브라우저에 들이지 않는다
- **마지막 내원 줄은 새 kind `lastvisit`**: 장기 미방문 명단(`lapsed`)은 두 번 넘게 온 분 · 어제까지만 준다. 마지막 진료 꼬리표는 한 번 온 분·오늘 온 분도 봐야 하므로 같은 SQL 꼴에서 `Days ≥ 2`를 빼고 오늘까지 포함하는 kind를 더한다(이름·전화 없음). 장기 미방문 꼬리표는 이 줄에서 `days ≥ 2`로 명단과 같게 거른다
- **revisit Worker는 환자 탭 Worker와 따로**: 환자 탭 handler(patients-excel이 고치는 중)를 건드리지 않고, 저장(contact.dat)을 쓰지 않는다. 같은 계산 함수를 가져다 쓰기만 한다
- **한 부르기 = 한 묶음, 상태는 도우미 기록**: 도우미가 부를 때마다 후보를 다시 골라(이미 보낸 분은 기록으로 빠짐) 묶음 하나만 보낸다. 웹앱을 닫아도·[멈추기]여도 묶음 사이에서 끊겨 이어 넣기가 저절로 된다. 웹 통로에 진행 답·새 답 종류를 더하지 않는다
- **`revisit.push` 답은 조각**: 환자 자료 명령은 늘 조각 답(Dispatcher AC-001.5). 예외(store.save)를 넓히지 않고 Worker가 조각을 받아 숫자만 화면에 준다
- **넣는 PC는 하나**(`pc_tag`): 열쇠는 PC마다라 여러 PC가 넣으면 같은 분을 겹쳐 보낸다. 마지막으로 열쇠를 저장한 PC 하나만 넣는다(수납일지 `secret_tag`와 같은 생각)
- **잡기는 서버**: 탭·PC·원장/데스크가 겹쳐도 `revisit_claim`의 줄 잠금으로 하나만 돈다. 종류별 하루 한 번 · 실패 다시 하기 · 처음 1년 이어 넣기를 한 곳에서 정한다
- **기록 숫자는 더하기 보고**: 묶음마다 그 묶음 숫자를 더한다. 이어 넣을 때도 처음 1년 한 줄에 쌓인다
- **꼬리표 삭제·변경은 다시 넣기로 뗌**: 리비짓이 tagNames를 바꾸기로 받는다고 보고(시안 글) 관리 꼬리표 전부를 보낸다. 관리 꼬리표가 한 번도 없던 분에게는 `tagNames`를 보내지 않는다(직원이 리비짓에서 붙인 꼬리표를 건드리지 않게)

## 9. 기본값 (시안에 글·동작이 없어 정한 것)
- 칸 이름 바꾸기: 제목 `리비짓`, 설명 끝에 ` 켜면 아래 ‘리비짓 넣기’도 열려요.`(시안 notes '제안', 사용자 결정 6). patients-excel AC-9603.3 글은 이 명세가 바꾼다(patients-excel 명세 파일은 고치지 않는다 — 그 시험 기대값만 TASK-16이 고친다)
- 마지막 넣기 '어떻게'의 [지금 넣기] = `지금 넣기`. 온 날: 하루 `11월 30일 (월)`, 여러 날 `11월 28일 (금) ~ 11월 30일 (일)`, 기간 없음(꼬리표만) `—`
- 실패 까닭(기록 표·띠): `E-REVISIT-KEY` 열쇠를 받지 않음 · `E-REVISIT-IP` 인터넷 주소가 막힘 · `E-REVISIT-HOSPITAL` 리비짓 병원 번호가 맞지 않음 · `E-REVISIT-BUSY` 리비짓이 바빴음 · `E-REVISIT-NET` 리비짓에 닿지 못함 · `E-REVISIT-TIMEOUT` 리비짓 답이 늦음 · `E-REVISIT-FAILED` 리비짓이 끝내지 못함 · `E-REVISIT-TAGS` 비트에서 꼬리표 조건을 못 봄 · `E-REVISIT-NOKEY` 이 PC에 열쇠가 없음 · 그 밖 `오류`. 멈춘(`stopped`) 줄은 어떻게 뒤에 ` (멈춤)`
- `E-REVISIT-HOSPITAL` 상자: 띠 `안 됨 · 병원 번호가 맞지 않음 · {HH:MM}`, 제목 `리비짓이 이 열쇠로 넣는 것을 막았어요` + `넣기 멈춤`, 글 `열쇠에서 읽은 리비짓 병원 번호가 이 의원 리비짓과 다를 때 그래요.`, 차례 `[열쇠 바꾸기] → 뜬 창에서 리비짓 병원 번호를 고치고 [연결 시험] → [저장].`, [열쇠 다시 넣기] [연결 시험], `번호 E-REVISIT-HOSPITAL`
- 넣는 중 줄의 미리 세기 전: `넣는 중… 비트에서 읽는 중`. 넣기 끝 줄 까닭: 뺀 분 0이면 `(새로 n · 고침 m)`, 휴대폰만 `: 휴대폰 번호 없음`, 안 받음만 `: 리비짓이 받지 않음`, 둘 다 `: 휴대폰 번호 없음 a · 리비짓이 받지 않음 b`. 그대로가 있으면 고침 뒤 ` · 그대로 k`. 실패면 `넣지 못했어요 — {까닭} ({번호})`. 다른 넣기가 돌고 있어 잡지 못하면 `지금 다른 넣기가 돌고 있어요. 잠시 뒤 다시 눌러 주세요.`
- [지금 넣기]가 넣는 PC가 아닌 곳: `aria-disabled` + `넣는 PC에서 누를 수 있어요`. 데스크는 설정 탭을 못 열어 볼 일이 없다
- 처음 1년 남은 시간: (지금 − 시작) ÷ 끝낸 묶음 × 남은 묶음, 분 올림(1분 아래면 `1분쯤`), 끝낸 묶음이 0이면 `남은 시간 세는 중`. 멈춤 상태: 제목 `처음 1년 넣기 멈춤`, 글 `[이어 넣기]를 누르거나 내일 처음 열 때 이어 넣어요.`, [이어 넣기](원장, 넣는 PC). 처음 1년이 끝나지도 멈추지도 않았는데 지금 돌지 않으면(이 화면 넣기 없음 · 끝나지 않고 3분 안에 소식이 온 처음 1년 기록 없음): 마지막 처음 1년 기록이 오류로 끝났으면 제목 `처음 1년 넣기 멈춤`, 글 `넣지 못했어요 — {까닭} ({번호}). [이어 넣기]를 누르거나 30분 뒤 저절로 이어 넣어요.`, 한 번도 시작하지 못했으면 제목 `처음 1년 넣기 기다림`, 글 `잠시 뒤 저절로 시작해요. 바로 하려면 [이어 넣기]를 눌러 주세요.` — 둘 다 [이어 넣기](원장, 넣는 PC, manual). 띠 끝 ` · 처음 1년 넣는 중`과 [멈추기]는 처음 1년이 실제로 돌 때만. 처음 1년 '미리 센 수'는 기간 안에 온 분 + 꼬리표가 붙는 분(도우미 dry picked)
- 카드 머리 요약: 저절로 꺼짐이면 `저절로 넣기 꺼짐 · 보내는 칸 9개`, 켜짐이면 `저절로 넣기 켜짐` 뒤에 켜진 것만(` · 그날 처음 열 때`, ` · 저녁 {HH:MM}`) + ` · 보내는 칸 9개`. 카드 저장 끝 `저장했어요`. 저장하는 동안에는 스위치·시각 칸·[저장]이 `aria-disabled`(저장 중 바꾼 값이 버려지지 않게)
- 꼬리표: 조건 글의 지운 묶음 `‘(지운 묶음)’`. 처방 묶음이 하나도 없으면 고르기 `aria-disabled` + `통계 탭 처방 추세에서 묶음을 먼저 만들어 주세요`. days 범위 밖 `1~90일로 넣어 주세요.`(정기 주사 `1~180일로 넣어 주세요.`). 붙은 분 수가 아직 없으면 `—`. 편집기 수: 세는 중 `지금 이 조건에 맞는 분을 세는 중…`, 못 세면(비트 PC 아님 · 도우미 없음 · 실패) 그 앞 부분 없이 `저장하면 다음 넣기 때 리비짓에 붙여요`. 저장 실패 줄: 10개 `꼬리표는 10개까지예요(리비짓이 한 분께 10개까지 받아요). 쓰지 않는 꼬리표를 지우고 더해 주세요.`, 같은 이름 `같은 이름의 꼬리표가 이미 있어요.`, 그 밖 `저장하지 못했어요. 잠시 뒤 다시 눌러 주세요. 오류 번호 E-REVISIT-SAVE`. 스위치 저장 실패도 같은 줄
- 읽기 실패(계획·기록): 오류 카드 `E-REVISIT-READ` + [다시 불러오기]
- 도우미 창: 병원 번호를 못 읽으면 `리비짓 병원 번호: (Client ID에서 읽지 못했어요)` + 숫자 칸(`리비짓 병원 번호`); 읽었어도 [고치기]로 숫자 칸을 연다. 시험 중 `연결 시험 중…`, 시험 실패 글 `✗ 리비짓이 열쇠를 받지 않았어요. Client ID · Client Secret을 다시 붙여 넣어 주세요.`(KEY) · `✗ 리비짓이 이 의원 인터넷 주소를 막았어요. 리비짓 허용 IP에 이 의원 주소를 더해 주세요.`(IP) · `✗ 이 병원 번호로 들어갈 수 없어요. 번호를 확인해 주세요.`(HOSPITAL) · `✗ 리비짓에 닿지 못했어요. 인터넷 연결을 보고 다시 눌러 주세요.`(그 밖). 창이 이미 떠 있으면 그 창을 앞으로 가져오고 두 번째 부르기는 `{saved:false}`
- 리비짓 칸: 이름 50자 넘음 → 안 받음(rejected). 주민번호 칸이 비거나 숫자 7개가 아님 → 안 받음. 휴대폰 아님 → 휴대폰 없음. 
- `리비짓 환자 목록 열기` 주소는 `https://re-visit.kr`(환자 값 없음)
- 저절로 넣기는 탭이 숨어도(크롬이 비트 창 뒤에 있어도) 돈다 — 저녁 넣기가 비트를 쓰는 동안에도 되게. 여러 탭은 `navigator.locks`·서버 잡기로 하나만
- 최근 기록 10줄. 다른 PC 화면은 30초마다 계획·기록을 다시 읽는다
- `리비짓 넣기` 안 화면의 넣는 PC 판단: 이 PC `revisit.status`의 `pcTag` = 서버 `pc_tag`이면 '이 PC', 아니면 '다른 PC'. 넣는 PC가 정해지지 않았으면 열쇠 아직(AC-9703.1)

## 10. 확인할 것 / 위험 (막지 않음 — 첫 진짜 넣기 때 본다)
1. **tagNames가 바꾸기인지 더하기인지**: 설명서에 없다. 바꾸기면 직원이 리비짓에서 붙인 꼬리표도 우리 관리 꼬리표가 있는 분에게서는 지워질 수 있다. 더하기면 꼬리표를 뗄 수 없다(시안 글 '떼요'가 틀림). 열쇠를 넣기 전에 직원이 리비짓에서 직접 붙여 쓰는 꼬리표가 있는지 사용자에게 묻고, 첫 진짜 넣기(처음 1년 첫 묶음) 뒤 리비짓 화면에서 몇 분을 열어 본 뒤 알맞게 고친다(도우미는 어느 쪽이든 죽지 않음)
2. **가린 주민번호 + 차트번호로 같은 분을 알아보는지**: `skippedCount`(기존 환자와 차트번호 규칙이 맞지 않아 저장하지 않은 수)가 크게 나오면 엑셀로 넣은 기존 환자와 맞추는 규칙이 다르다는 뜻 → 리비짓에 묻는다. 주민번호 꼴이 `YYMMDD-G`여야 하면 `RevisitFields.Rrn` 한 곳만 고친다
3. 연결 시험의 없는 job 조회가 404를 주는지 403을 주는지(병원 번호가 틀릴 때와 가를 수 있는지)
4. 토큰 답에 만료 칸이 있는지(없으면 14분)
5. 리비짓 답 몸통 꼴(`{data: …}` / `{code, message, data}`) — 도우미는 `data` 객체를 찾고 없으면 `E-REVISIT-FAILED`
- 위험: 처음 1년(수천 명) 동안 비트 DB 읽기가 늘어 진료가 조금 느려질 수 있다(시안 글로 알림). 묶음 사이에 `bitLane`이 화면에 통로를 넘긴다
- 위험: 넣는 PC를 바꾸면(다른 PC에서 열쇠 저장) 새 PC의 보낸 기록이 비어 있어 다음 넣기에 꼬리표 있는 분이 한 번 더 간다(리비짓은 '고침/그대로'로 받음, 해 없음)

## 11. 배포 순서
1. 사용자가 SQL Editor에 `20261201100000_revisit_settings.sql`(patients-excel, 아직이면)과 `20261201200000_revisit_sync.sql`을 차례로 붙인다(`ssk-supabase-sql`로 확인)
2. 도우미 0.16.0 · 확장 0.6.0 판을 만들어(`ssk-clinic-pc-files`) 우리 의원 비트 PC에 깐다
3. 이 갈래를 운영 갈래(`feat-dashboard-saved`)에 합쳐 사이트에 올린다(`ssk-deploy`) — 옛 도우미 PC는 리비짓 칸에 옛 판 상자만 보이고 다른 기능은 그대로
4. 우리 의원: 리비짓 원장 계정에서 열쇠를 만들고 허용 IP에 의원 주소를 넣은 뒤 비트 PC에서 [열쇠 넣기] → [연결 시험] → [저장]. 처음 1년 첫 묶음이 들어가면 리비짓 화면에서 10절 1·2를 본다(직원이 리비짓에서 직접 붙인 꼬리표가 있으면 열쇠를 넣기 전에 알린다)
