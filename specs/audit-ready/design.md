# 설계: 청구 탭 실사 대비 (audit-ready)

## 1. 흐름
화면 → (한 달마다) 차례 잡기 → `openHelper` → `claim.month` 조각은 통로 포트로 이 기능의 Worker로만 → Worker가 모양 만들기(`shapeClaimMonth`) · 규칙(`runRules`) · 약 수량 더하기 → 달 자료는 버리고 결과만 메모리에 → 보기 모양(`AuditView`)을 화면으로. 새 도우미 명령은 없다(`claim.dates` · `claim.month` 그대로)

서버(Supabase)와는 점검 규칙 설정 · 고시로 바뀐 판 읽기, `audit_prep` 한 줄 읽기 · 저장뿐이다

## 2. 모양 (`src/types/audit.ts`, TASK-1이 그대로 만든다)
```ts
import type { Basis, Grade, RuleSettings, RuleUpdate } from './precheck'
import type { DateRange } from './dates'
export type AuditMark = 'ok' | 'wrong'
export type AuditOptions = { settings: RuleSettings; updates: RuleUpdate[] }
/** key = `${ruleId}|${visitKey}` (표시의 열쇠) */
export type AuditRow = { key: string; date: string; chart: string; name: string; detail: string }
export type AuditGroup = { ruleId: string; title: string; message: string; basis: Basis[]; grade: Grade; kind: 'self' | 'rule' | 'case'
  total: number; months: Record<string, number>; last: string; rows: AuditRow[] /* 최근부터 300건 */ }
export type AuditDrugClass = 'local_anesthetic' | 'steroid_injection' | 'contrast'
export type AuditDrug = { key: string; name: string; cls: AuditDrugClass; claimed: Record<string, number>; bought: Record<string, number>; unread: number }
export type AuditMonthState = 'done' | 'empty' | 'failed'
export type AuditView = { months: { month: string; state: AuditMonthState; visits: number }[]; ran: string[]; groups: AuditGroup[]
  drugs: AuditDrug[]; purchase: { files: string[]; months: string[] } }
export type PurchaseColumn = 'code' | 'name' | 'qty' | 'date'
export type PurchasePick = { sheet: number; header: number; cols: Partial<Record<PurchaseColumn, number>>; month?: string }
export type PurchaseResult = { state: 'ok'; lines: number; kept: number; months: string[] } | { state: 'pick'; sheet: number; header: number; heads: string[]; found: PurchasePick['cols'] }
/** 사람이 적는 값: 시작할 때 남은 것 · 한 포장에 든 수 */
export type DrugInput = { start: number; pack: number }
export type AuditAsk =
  | { kind: 'month'; month: string; visible: DateRange; stream: string; options: AuditOptions }
  | { kind: 'mark'; month: string; state: 'empty' | 'failed' }
  | { kind: 'view'; months: string[] }
  | { kind: 'purchase'; name: string; bytes: ArrayBuffer; pick: PurchasePick | null }
  | { kind: 'purchaseClear' } | { kind: 'clear' }
  | { kind: 'excel'; what: 'risk' | 'wrong'; months: string[]; marks: [string, AuditMark][] }
  | { kind: 'excel'; what: 'drug'; months: string[]; inputs: [string, DrugInput][] }
```
답은 SAM과 같이 `{ id, ok: true, value } | { id, ok: false, code }`. `month`의 값은 `{ visits: number }`, `view`는 `AuditView`, `purchase`는 `PurchaseResult`, `excel`은 `ArrayBuffer`, 나머지는 `null`

## 3. Worker 쪽 [환자 자료 구역]
- `src/lib/precheck/audit/items.ts`: `SELF_RULES`(일곱, 화면 차례) · `CASE_RULES`(사례 자료의 `rules` 가운데 일곱 · `CL-16`을 뺀 것: `LA-13` · `XR-01` · `XR-09` · `CL-17`. `XR-04`는 지금 엔진에서 돌지 않는다) · `withForced(settings)`(두 목록을 off에서 빼고 on에 더한다)
- `src/lib/precheck/audit/scan.ts`: `scanMonth(raw, visible, tables, options): MonthScan`. `shapeClaimMonth(raw)` → `withRuleUpdates(tables, updates).tables` → `runRules(month, merged, withForced(settings), drugRoles)` (역할은 `drugRoles(month.catalog, tables.drugInfo, {})`) → `visible` 안 진료만 남긴다(AC-15302.5). `MonthScan = { visits, ran, hits: {ruleId, title, message, basis, grade, row}[], uses: DrugUse[] }`. 남기는 규칙 = `SELF_RULES` · `CASE_RULES` · 등급 '확인필요'. `ran`은 `ruleStatuses`가 auto · hist인 켜진 규칙 번호. 글 · 달 자료 · 이력은 들고 있지 않는다
  - 상병 필요 점검(`needFindings`)과 메모는 돌리지 않는다. 실사 항목이 아니고 헛경고가 많다
- `src/lib/precheck/audit/view.ts`: `auditView(scans, months, purchase): AuditView`. 규칙마다 합치고 줄은 날짜 내림차순 300건까지. `kind`는 self → case(확인필요가 아닌 사례 규칙) → rule. 자율점검 항목은 0건이어도 묶음을 만든다
- `src/lib/precheck/audit/drugs.ts`: `drugUses(month, visible, tables)` · `productKey(code)`. 처방 코드 → 목록의 `standardCode`(9자리) → `productKey`: 숫자만 남겨 13자리면 `slice(3, 11)`, 9자리면 `slice(0, 8)`, 아니면 null → `name:` + 빈칸 지운 이름. 갈래는 `tables.rules.drug_classes`의 `regex`(앞 `(?i)`는 `i` 깃발로)를 이름 · 성분명에 대고, 성분 코드가 있으면 주사(일곱째 글자 `B`)만, 없으면 이름에 정 · 캡슐 · 크림 · 겔 · 연고 · 패취가 든 것은 뺀다. 급여 줄만, `qty` null은 `unread`로 센다. 자동차보험 처방도 섞여 온다(화면에 적는다)
- `src/lib/precheck/audit/purchase.ts`: `readPurchase(bytes, pick, tables)`. 열기(xlsx · xls · UTF-8/EUC-KR 글자), 앞 40줄에서 머리글 찾기는 `sam/notice.ts`와 같은 방식이다(그 파일은 고치지 않고 열기만 `src/lib/precheck/sheet.ts`로 옮겨 함께 쓴다). 머리글: 코드(제품 · 약품 · 표준 · 보험 · EDI + 코드) · 이름(제품명 · 약품명 · 품명) · 수량(입고 · 공급 · 구입 수량, 금액 · 단가 뺌) · 날짜(입고 · 공급 · 거래 · 구입 일자). 코드나 이름 하나 + 수량 + 날짜(또는 `pick.month`)가 있어야 읽는다. 날짜는 `YYYY-MM-DD` · `YYYY.MM.DD` · `YYYYMMDD` · 엑셀 날짜. 음수(반품)는 빼고 합계 줄(코드 · 이름 없음)은 버린다
  - 파일은 이름이 아니라 바이트의 SHA-256으로 가른다: 같은 파일은 한 번만 센다(AC-15305.5). 견줄 달 = 파일마다 첫 날짜 달 ~ 끝 날짜 달
- `src/lib/audit/drugSheet.ts`(순수, 화면과 엑셀이 함께 씀): `drugSheet(drug, input, months)` → `{ bought, claimed, left, over }`. 셈은 1/1000 정수로 해 소수 찌꺼기를 없앤다
- `src/lib/precheck/audit/excel.ts`: `riskWorkbook(scans, months, marks, only?)` · `drugWorkbook(view, inputs)`. 글자가 `=` `+` `-` `@`로 시작하면 글자 칸으로 둔다(수식으로 풀리지 않게, `t: 's'`)
- `src/workers/auditJobs.ts`(상태: 달 → `MonthScan`, 파일들) · `src/workers/audit.worker.ts`(입구, `createSamPort`를 그대로 씀) · `src/workers/auditClient.ts`(화면의 유일한 입구, `samClient`와 같은 모양, 한 일 120초). 오류: 모양 틀림 `E-CLAIM-PARTIAL`, 엑셀 `E-AUDIT-FILE`, 그 밖 `E-AUDIT-FAILED`

## 4. 저장 (`audit_prep`)
- 표: `hospital_id`(pk, 기본값 `my_hospital_id()`, `hospitals(id) on delete cascade`) · `docs jsonb` · `notice jsonb` · `updated_at`. 물건 모양 · 글자 합 40,000바이트 제약. 권한 · 정책 · 트리거는 `sam_check_settings`와 같다(원장 내 병원 줄만, 지우기 없음, 관리자 보기 restrictive)
- `src/types/auditPrep.ts`: `DocCheck = { ok: boolean; place: string; day: string }` · `NoticeField = { got; start; from; to: string; done: string[] }` · `NoticeSelf = { got; item: string; done: string[] }` · `AuditPrep = { docs: Record<string, DocCheck>; notice: { kind: 'field' | 'self'; field: NoticeField; self: NoticeSelf } }`
- `src/lib/audit/prep.ts`: 서류 일곱(`DOCS`) · 할 일(`FIELD_STEPS` · `SELF_STEPS`) · 하지 말 것 · 알아 둘 것의 글과 번호, `EMPTY_PREP`, `cleanPrep(value)`(아는 번호 · 글자 수 · 날짜 모양만 남김), `prepProblem(text)`(`hasPrivateShape`)
- `src/lib/storage/auditPrep.ts`: `readAuditPrep(sb)` · `saveAuditPrep(sb, change)`(updated_at 견주기, 세 번까지). 오류 `E-AUDIT-PREP`

## 5. 화면 (`src/components/claim/audit/`)
- 시안: `docs/mockups/audit-ready/`(`?s=start · check · report · drug · docs · notice · notice-self · cases`). 금액은 없다
- `AuditScreen`(안쪽 칸 다섯을 상태로 바꿈, 주소는 그대로) · `useAudit`(Worker · 살펴보기 · 표시 · 엑셀) · `auditLane.ts`(한 달마다 잡고 놓기: `takeScreenTurn` → `openHelper({ allowPrompt: false, worker })` → hello → 일 하나 → 닫기, 한 달 10분까지) · `months.ts`(기간 → 달들, 달 → `visible`. 읽을 범위는 `components/claim/dateList.ts`의 `readRange`) · `RiskTab` · `ReportDialog` · `DrugTab` · `PurchasePick` · `DocsTab` · `NoticeTab` · `CasesTab` · `usePrep`
- 환자 줄을 그리는 표는 `src/components/claim/rows/AuditRows.tsx`(울타리 안)
- `claim.dates`는 12달씩 나눠 묻는다(한 번 400일까지). 건수 0인 달은 `mark empty`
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
