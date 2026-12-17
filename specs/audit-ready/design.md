# 설계: 청구 탭 실사 대비 (audit-ready)

## 1. 흐름
화면 → 차례 잡기 → `openHelper` 한 번 → 달마다 `claim.month`, 조각은 통로 포트로 이 기능의 Worker로만 → Worker가 모양 만들기(`shapeClaimMonth`) · 규칙(`runRules`) · 약 수량 더하기 → 달 자료는 버리고 결과만 메모리에 → 보기 모양(`AuditView`)을 화면으로. 새 도우미 명령은 없다(`claim.dates` · `claim.month` 그대로)

서버(Supabase)와는 점검 규칙 설정 · 고시로 바뀐 판 읽기, `audit_prep` 한 줄 읽기 · 저장뿐이다

## 2. 모양 (`src/types/audit.ts` · `src/types/auditPrep.ts`, TASK-1이 먼저 만들고 나머지는 고치지 않는다)
```ts
import type { Basis, Grade, RuleSettings, RuleUpdate } from './precheck'
import type { DateRange } from './dates'
export type AuditMark = 'ok' | 'wrong'
export type AuditOptions = { settings: RuleSettings; updates: RuleUpdate[] }
/** 한 건. key = `${ruleId}|${chart}|${date}` (표시의 열쇠). 같은 건의 걸린 내용이 다르면 ' / '로 잇는다 */
export type AuditRow = { key: string; date: string; chart: string; name: string; detail: string }
export type AuditGroup = { ruleId: string; title: string; message: string; basis: Basis[]; grade: Grade; kind: 'self' | 'rule' | 'case'
  total: number; months: Record<string, number>; last: string; rows: AuditRow[] /* 최근부터 300건 */ }
export type AuditDrugClass = 'local_anesthetic' | 'steroid_injection' | 'contrast'
export type AuditDrug = { key: string; name: string; cls: AuditDrugClass; claimed: Record<string, number>; bought: Record<string, number>; unread: number } // 달 → 수. unread는 수량을 못 읽은 청구 줄
export type AuditMonthState = 'done' | 'empty' | 'failed'
export type AuditView = { months: { month: string; state: AuditMonthState; visits: number }[]; ran: string[]; groups: AuditGroup[]
  drugs: AuditDrug[]; purchase: { files: { name: string; from: string; to: string }[]; months: string[]; loose: number } } // loose: 청구한 약과 잇지 못한 줄
export type PurchaseColumn = 'code' | 'name' | 'qty' | 'date'
export type PurchasePick = { sheet: number; header: number; cols: Partial<Record<PurchaseColumn, number>>; month?: string }
/** unread = 날짜나 수량을 못 읽어 더하지 않은 줄 */
export type PurchaseResult = { state: 'ok'; lines: number; unread: number; from: string; to: string; overlap: boolean } | { state: 'clash'; from: string; to: string } | { state: 'pick'; unread: number; sheet: number; header: number; heads: string[]; found: PurchasePick['cols'] }
/** 사람이 적는 값: 시작할 때 남은 것 · 한 포장에 든 수 */
export type DrugInput = { start: number; pack: number }
export type AuditAsk =
  | { kind: 'month'; month: string; visible: DateRange; stream: string; options: AuditOptions }
  | { kind: 'mark'; month: string; state: 'empty' | 'failed' }
  | { kind: 'gone'; month: string; keys: string[] } // keys 가운데 다시 읽은 그 달에 이제 안 걸리는 것
  | { kind: 'view'; months: string[] }
  | { kind: 'purchase'; name: string; bytes: ArrayBuffer; pick: PurchasePick | null }
  | { kind: 'purchaseClear' } | { kind: 'clear' }
  | { kind: 'excel'; what: 'risk' | 'wrong'; months: string[]; marks: [string, AuditMark][] }
  | { kind: 'excel'; what: 'drug'; months: string[]; inputs: [string, DrugInput][] }
```
답은 SAM과 같이 `{ id, ok: true, value } | { id, ok: false, code }`. `month`의 값은 `{ visits: number }`, `gone`은 `string[]`, `view`는 `AuditView`, `purchase`는 `PurchaseResult`, `excel`은 `ArrayBuffer`, 나머지는 `null`

```ts
// src/types/audit.ts: 화면이 부르는 Worker 입구(만드는 함수는 workers/auditClient.ts의 createAuditClient(onLost))
export type AuditClient = {
  worker(): Worker // 통로에 붙일 Worker
  month(month: string, visible: DateRange, stream: string, options: AuditOptions): Promise<{ visits: number }>
  mark(month: string, state: 'empty' | 'failed'): Promise<null>
  gone(month: string, keys: string[]): Promise<string[]>
  view(months: string[]): Promise<AuditView>
  purchase(file: File, pick: PurchasePick | null): Promise<PurchaseResult>
  clearPurchase(): Promise<null>
  clear(): Promise<null>
  excel(ask: { what: 'risk' | 'wrong'; months: string[]; marks: [string, AuditMark][] } | { what: 'drug'; months: string[]; inputs: [string, DrugInput][] }): Promise<ArrayBuffer>
  close(): void
}
/** 안쪽 칸 */
export type AuditTab = 'risk' | 'drug' | 'docs' | 'notice' | 'cases'
/** 기간: 오늘이 든 달부터 n달, 또는 통보 칸에서 넘어온 조사 기간(YYYY-MM) */
export type AuditPeriod = { back: 6 | 12 | 36 } | { from: string; to: string }
// 칸 부품의 props
export type DocsTabProps = { prep: PrepState }
export type NoticeTabProps = { prep: PrepState; today: string; go(tab: AuditTab, period?: { from: string; to: string }): void }
export type CasesTabProps = { view: AuditView | null; openRule(ruleId: string): void; go(tab: AuditTab): void }
export type RiskTabProps = { audit: AuditState; rule: string | null; onRule(ruleId: string | null): void }
export type DrugTabProps = { audit: AuditState }
```
`PrepState`는 `usePrep()`의 답(`components/claim/audit/usePrep.ts`: `{ prep: AuditPrep | null; code: ErrorCode | null; change(next: (now: AuditPrep) => AuditPrep): void; retry(): void }`), `AuditState`는 `useAudit()`의 답이다. 두 props 묶음은 형이 있는 파일(`usePrep.ts` · `useAudit.ts`)에 둔다

## 3. Worker 쪽 [환자 자료 구역]
- `src/lib/precheck/audit/items.ts`: `SELF_RULES`(일곱, 화면 차례) · `CASE_RULES`(사례 자료의 `rules` 가운데 일곱 · `CL-16`을 뺀 것: `LA-13` · `XR-01` · `XR-09` · `CL-17`. `XR-04`는 지금 엔진에서 돌지 않는다) · `withForced(settings)`(두 목록을 off에서 빼고 on에 더한다). 병원 설정에서 켜져 있었는지(`off`에 없고 `on`에 있거나 `enabled_default !== false`)는 따로 구해 `kind`를 정하는 데 쓴다
- `src/lib/precheck/audit/scan.ts`: `scanMonth(raw, visible, tables, options): MonthScan`. `shapeClaimMonth(raw)` → `withRuleUpdates(tables, updates).tables` → `runRules(month, merged, withForced(settings), drugRoles)` (역할은 `drugRoles(month.catalog, tables.drugInfo, {})`) → `visible` 안 진료만 남긴다(AC-15302.5). `MonthScan = { visits, ran, hits: {ruleId, title, message, basis, grade, kind, row}[], uses: DrugUse[] }`. `kind`는 줄마다 정한다: 일곱이면 self, 병원이 켠 규칙이고 그 줄의 `finding.grade`가 '확인필요'면 rule, `CASE_RULES`의 나머지 줄이면 case, 그 밖의 줄은 버린다. 같은 규칙 · 차트번호 · 날짜는 한 건으로 합친다(내원번호 둘이 같은 처방 목록을 가져 두 번 걸린다). `ran`은 `ruleStatuses`가 auto · hist인 켜진 규칙 번호. 글 · 달 자료 · 이력은 들고 있지 않는다
  - 상병 필요 점검(`needFindings`)과 메모는 돌리지 않는다. 실사 항목이 아니고 헛경고가 많다
- `src/lib/precheck/audit/view.ts`: `auditView(scans, months, purchase): AuditView`. 규칙 · `kind`마다 합치고(한 규칙이 rule과 case로 갈리면 rule로 모은다) 줄은 날짜 내림차순 300건까지. 묶음의 `grade`는 든 줄 가운데 가장 높은 것. 자율점검 항목은 0건이어도 묶음을 만든다
- `src/lib/precheck/audit/drugs.ts`: `drugUses(month, visible, tables)` · `productKey(code, tables)` · `drugClass(code, name, tables)`. 수량은 `month.rxByDay`(차트번호 → 날짜 → 줄)에서 더한다: `visits[].rx`는 내원번호가 둘이면 두 번 나오고 차트 글 없는 날이 빠진다
  - 코드: 처방 코드 → 목록의 `standardCode`(없으면 처방 코드가 9자리일 때 그것) → 숫자만 남겨 13자리면 `slice(3, 12)`, 9자리면 그대로. 앞 8자리가 같은 `drugInfo.map` 줄의 주성분코드가 모두 같으면 열쇠는 앞 8자리, 갈리면 9자리 그대로(용량이 다른 약 346묶음 가운데 309묶음이 갈린다). 코드가 없으면 `name:` + 빈칸 지운 이름
  - 갈래: `drugInfo`에 있으면 주성분코드 일곱째 글자가 `B`(주사)이고 분류번호 121 국소마취제 · 245 스테로이드(245에서만 성분명에 epinephrine이 든 것을 뺌. 121의 에피네프린 섞인 리도카인은 국소마취제다) · 721 조영제. 없으면 이름을 `compiled(tables.rules)`의 약 분류 셋에 대고, 이름에 정 · 캡슐 · 크림 · 겔 · 연고 · 패취가 든 것은 뺀다. 규칙표의 글자 찾기만 쓰면 조영제 주사 265개 가운데 52개만 잡힌다
  - 급여 줄만, `qty` null은 `unread`로 센다. 자동차보험 처방도 섞여 온다(화면에 적는다)
- `src/lib/precheck/audit/purchase.ts`: `readPurchase(bytes, pick, tables)`. 열기(xlsx · xls · UTF-8/EUC-KR 글자), 앞 40줄에서 머리글 찾기는 `sam/notice.ts`와 같은 방식이다(그 파일은 고치지 않고 열기만 `src/lib/precheck/sheet.ts`로 옮겨 함께 쓴다). 머리글: 코드(제품 · 약품 · 표준 · 보험 · EDI + 코드) · 이름(제품명 · 약품명 · 품명) · 수량(입고 · 공급 · 구입 수량, 금액 · 단가 뺌) · 날짜(입고 · 공급 · 거래 · 구입 일자). 코드나 이름 하나 + 수량 + 날짜(또는 `pick.month`)가 있어야 읽는다. 날짜는 `YYYY-MM-DD` · `YYYY.MM.DD` · `YYYYMMDD` · `2026년 10월 2일` · 엑셀 날짜. 두 자리 해(`26-10-05`)는 월 · 일과 헷갈려 읽지 않는다. 수량 뒤의 단위는 개 · 앰플 · 병 · 바이알 · 박스 · EA만 뗀다(`5만` · `10mg`은 못 읽은 것). 코드나 합계가 아닌 이름이 있는데 날짜나 수량을 못 읽은 줄은 `unread`로 센다. 음수(반품)는 빼고 합계 줄(코드 · 이름 없음)은 버린다
  - 파일은 첫 날짜 ~ 끝 날짜(달을 고른 파일은 그 달 1일 ~ 말일)를 맡고, 날짜가 겹치면 나중에 올린 파일의 줄만 쓴다(같은 파일을 다시 올려도 그대로, AC-15305.5). 빠지는 것은 늘 앞에 올린 파일의 줄이다. 앞 파일이 달을 고른 파일이면 줄에 날짜가 없으므로, 새 파일이 그 달을 모두 덮을 때만 앞 파일을 통째로 빼고, 일부만 덮으면 새 파일을 받지 않고 `{ state: 'clash' }`로 알린다(기간이 겹치지 않게 다시 받으라는 글, 앞서 올린 것은 그대로). 겹침 알림에는 '그 기간에 산 약을 한 번에 받아 올려 주세요'를 함께 적는다(도매상별로 나눠 받으면 앞 파일의 줄이 빠진다). `purchase.months` = 맡은 날짜가 걸친 달. 화면이 여기서 살펴본(done · empty) 달이 아니거나 이달인 것을 빼고 `drugSheet` · 엑셀에 넘긴다
  - 코드가 약 표에 있는 줄(9자리가 `drugInfo.map`에 있거나, 앞 8자리가 같은 줄이 있고 그 주성분코드가 모두 같음. 갈래도 그 묶음의 것)은 코드로만 갈래와 약을 정한다(세 갈래가 아니면 버리고 이름으로 잇지 않는다). 코드가 없거나 표에 없는 줄만 `view.ts`가 청구한 약의 이름(빈칸 지움)과 같으면 그 약에 잇고, 아니면 이름으로 갈래가 정해질 때만 따로 두고, 둘 다 아니면 `loose`로 센다(살펴보기와 올리기의 차례가 달라도 되게 볼 때마다 잇는다)
- `src/lib/audit/drugSheet.ts`(순수, 화면과 엑셀이 함께 씀): `drugSheet(drug, input: DrugInput, months: string[])` → `{ bought: number; claimed: number; left: number; over: boolean }`(산 것은 포장 수를 곱한 값). 셈은 1/1000 정수로 해 소수 찌꺼기를 없앤다
- `src/lib/precheck/audit/excel.ts`: `riskWorkbook(scans, months, marks, only?)` · `drugWorkbook(view, inputs)`. 글자가 `=` `+` `-` `@`로 시작하면 글자 칸으로 둔다(수식으로 풀리지 않게, `t: 's'`)
- `src/workers/auditJobs.ts`(상태: 달 → `MonthScan`, 파일들) · `src/workers/audit.worker.ts`(입구, `createSamPort`를 그대로 씀) · `src/workers/auditClient.ts`(화면의 유일한 입구, 한 일 180초). 시간 넘김 · Worker 오류면 Worker를 끝내고 `onLost()`를 불러 화면이 읽은 달 · 엑셀 · 표시를 비운다. 오류: 모양 틀림 `E-CLAIM-PARTIAL`, 엑셀 `E-AUDIT-FILE`, 그 밖 `E-AUDIT-FAILED`

## 4. 저장 (`audit_prep`)
- 표: `hospital_id`(pk, 기본값 `my_hospital_id()`, `hospitals(id) on delete cascade`) · `docs jsonb` · `notice jsonb` · `updated_at`. 물건 모양 · 글자 합 40,000바이트 제약. 권한 · 정책 · 트리거는 `sam_check_settings`와 같다(원장 내 병원 줄만, 지우기 없음, 관리자 보기 restrictive)
- `src/types/auditPrep.ts`(`from` · `to`는 `YYYY-MM`, `got` · `start` · `day`는 `YYYY-MM-DD`, 빈 값은 ''): `DocCheck = { ok: boolean; place: string; day: string }` · `NoticeField = { got; start; from; to: string; done: string[] }` · `NoticeSelf = { got; item: string; done: string[] }` · `AuditPrep = { docs: Record<string, DocCheck>; notice: { kind: 'field' | 'self'; field: NoticeField; self: NoticeSelf } }`
- `src/lib/audit/prep.ts`: 서류 일곱(`DOCS`) · 할 일(`FIELD_STEPS` · `SELF_STEPS`) · 하지 말 것 · 알아 둘 것의 글과 번호, `EMPTY_PREP`, `cleanPrep(value)`(아는 번호 · 글자 수 · 날짜 모양만 남김), `prepProblem(text)`(`hasPrivateShape`)
- `src/lib/storage/auditPrep.ts`: `readAuditPrep(sb)` · `saveAuditPrep(sb, change)`(updated_at 견주기, 세 번까지). 오류 `E-AUDIT-PREP`. 자유 글은 있는 곳 · 점검할 항목 둘뿐이고 둘 다 100자, `prepProblem`을 지나야 보낸다

## 5. 화면 (`src/components/claim/audit/`)
- 시안: `docs/mockups/audit-ready/`(`?s=start · check · report · drug · docs · notice · notice-self · cases`). 금액은 없다
- `AuditScreen`(안쪽 칸 다섯을 상태로 바꿈, 주소는 그대로) · `useAudit`(Worker · 살펴보기 · 표시 · 엑셀) · `auditLane.ts`(살펴보기 한 번에 통로 하나: `takeScreenTurn` → `openHelper({ allowPrompt: false, worker })` → hello → 달마다 `stream('claim.month')` → 끝 · 멈춤 · 떠남에 닫기. 비트 로그인 기억이 통로마다라 달마다 닫으면 로그인 창이 달마다 뜬다. 한 달이 10분을 넘으면 닫는다. 쥔 동안 저절로 올리기 같은 뒤 일은 기다린다고 화면에 적는다) · `months.ts`(기간 → 달들, 달 → `visible`. 읽을 범위는 `components/claim/dateList.ts`의 `readRange`) · `ScanBar`(기간 · 단추 · 진행, 위험한 곳과 주사약 칸이 함께 씀) · `RiskTab` · `ReportDialog` · `DrugTab` · `PurchasePickForm` · `DocsTab` · `NoticeTab` · `CasesTab` · `usePrep`
- 환자 줄을 그리는 표는 `src/components/claim/rows/AuditRows.tsx`(울타리 안)
- `claim.dates`는 12달씩 나눠 묻는다(한 번 400일까지). 건수 0인 달은 `mark empty`
- 달을 다시 읽으면(done · empty) 그 달 표시의 열쇠를 `gone`으로 물어 이제 안 걸리는 것을 뺀다: 신고서의 건수와 세부내역 엑셀의 줄이 늘 같다. 뺀 '잘못 청구' 수를 화면에 적는다. 살펴보는 동안에는 건수가 바뀌므로 [자진신고서 만들기]를 누를 수 없다
- hello가 `ready`로 답한 뒤에 온 `E-HELPER-MISSING` · `E-EXT-MISSING`은 `E-BRIDGE-DISCONNECTED`로 바꾼다(바로 잇기는 열린 뒤 끊겨도 앞 번호를 준다). hello는 도우미가 없어도 거절하지 않고 `no-helper` · `no-extension`으로 답하므로, 그때 온 번호는 그대로 둔다
- 달 하나가 `E-CLAIM-PARTIAL`이면 `mark failed` 뒤 다음 달. 그 밖의 오류는 멈추고 [이어서 살펴보기]
- 설정을 못 읽으면 기본 규칙으로 살펴보고 그렇게 적는다
- 인쇄: 신고서만 종이에 나오게(`print:hidden`은 지금 화면들과 같은 방식). 신고인 · 연락처 · 요양기관기호는 손으로 적는 빈칸이다
- 주사약 표의 칸: 주사약 · 시작할 때 남은 것 · 한 포장에 든 수 · 산 것 · 청구한 것 · 남아야 할 것 · 결과('청구가 더 많음' · '모자라지 않음' · 산 것이 없으면 '산 기록 없음'). 시안의 '맞음'은 쓰지 않는다
- 사례: `src/lib/audit/cases.json`(글 · 출처 · 쪽 · 이어진 규칙). 바깥 주소는 `target="_blank" rel="noreferrer"`

## 6. 이어지는 곳
- `ClaimNav`의 `ClaimPath` · `LINKS`, `app/(app)/claim/audit/page.tsx`(제목 '실사 대비'), 체험판 `components/demo/paths.ts` · `screens.tsx` · 자료 묶음의 `audit_prep` 규칙, `ADR-090`, `CLAUDE.md` 한 줄

## 7. 결정과 위험
- 걸린 수는 법 위반 판정이 아니라 '확인할 것'이다. 0건이어도 문제가 없다고 쓰지 않는다. 차트 글이 없는 날은 진료로 세지 않아 '진찰 없이 물리치료만 한 날'은 실제보다 적게 나온다(화면에 적는다)
- 점검 규칙은 대부분 지금 기준이다. 3년 전 청구는 그때 기준과 다를 수 있다고 적는다
- 한 달 읽기 시간은 재 본 적이 없다. 그래서 처음 값은 6달이고, 멈추기 · 이어서 · 남은 시간을 둔다
- 표시를 남기지 않는 까닭: 도우미 저장은 달마다 통째로 바꿔 청구메모가 저장한 일과 부딪히고 13달 뒤 지워진다. 서버에는 환자 줄을 두지 않는다
- 입고 조회 엑셀의 실제 모양을 본 적이 없다. 그래서 칸 고르기와 '한 포장에 든 수'를 둔다
- 앞 판으로 되돌려도 `audit_prep`은 쓰지 않는 표로 남을 뿐이다
