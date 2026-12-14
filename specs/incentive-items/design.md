# 설계: 인센티브 치료 항목 — 가격 × 사람마다 %

## 개요
- 급여 줄이 그때 값을 복사해 두는 지금 방식(ADR-039)을 그대로 쓴다. 급여 줄 `incentives` 배열에 방식 `priced` 줄을 더하면 이달 급여 · 인건비 · 엑셀 · 명세서 · 의원 비교 · 컨설팅이 모두 `incentiveAmount` 하나로 이어진다.
- 항목 표는 병원에 하나라 `staff_settings`에 칸 하나(`care_items`)로 둔다. 급여 항목 `pay_items`와 같은 본이다.

## 1. SQL (TASK-1, `supabase/migrations/20261214400000_incentive_items.sql`)
- `alter table staff_settings add column if not exists care_items jsonb not null default '[]'`, 제약 `staff_settings_care_items_check`(배열 · 10개 · 60,000바이트), `grant insert (care_items), update (care_items)` to authenticated. 읽기 권한 · RLS는 표에 이미 있다.
- 급여 줄 제약 `staff_pay_lines_incentives_check`를 4,000 → 80,000바이트로 바꾼다(배열 검사는 그대로).
- 두 번 실행해도 같다(`if not exists` · `drop constraint if exists` 뒤 `add constraint`).

## 2. 형과 셈 (TASK-2)
```ts
type CareItem = { id: string; name: string; price: number; rates: Record<string /* staffId */, number> }
type CareKind = { id: string; name: string; staff: string[]; items: CareItem[] }
type IncentiveRuleMethod = 'per_case' | 'percent' | 'fixed'
type IncentiveMethod = IncentiveRuleMethod | 'priced'
IncentiveEntry += { itemId?: string; group?: string } // priced 줄에만 있다. ruleId는 null, unitAmount = 가격, sales는 null
```
- `INCENTIVE_METHODS`(급여 줄 읽기 검사 네 곳이 씀)는 넷, 새 `RULE_METHODS`(규칙 저장 · 규칙 고르기)는 셋.
- `src/lib/staff/care.ts`(순수): `checkCare(kinds)` · `applyCare(entries, kinds, staffId)`(치료 줄 먼저, 그다음 나머지 줄) · `followCare(entries, before, next, staffId)`(앞 표들 `before` 가운데 하나와 같던 줄만 `next`로) · `careDiffers(entries, kinds, staffId)` · `careTables(people, kinds)`(줄에 든 값으로 종류 · 항목 · 사람 표를 만든다. 차례는 지금 표, 없는 것은 뒤에) · `CARE_START`.
- `pay.ts`: `incentiveAmount`에 `priced`, `applyRules`는 치료 줄을 앞에 그대로 남김, `newLine`에 `care` 칸(없으면 빈 목록).

## 3. 저장 (TASK-3, `src/lib/storage/staff.ts`)
- `listCare()` · `saveCare(kinds, fromMonth, before)`. `before`는 마지막으로 저장된 표부터 이번 표 앞까지 화면에 있던 표들이다(앞 저장이 중간에 실패했어도 줄이 따라가게). 저장은 `staff_settings` upsert에 `care_items`만 담는다(다른 칸은 그대로). 그다음 `saveRules`처럼 `fromMonth` 이후 줄을 읽어 `followCare`로 바뀐 줄만 고친다.
- 급여 줄 검사 `cleanEntry`가 `priced`면 `group` · `itemId`를 꼭 있게 하고 담는다. 규칙 검사는 `RULE_METHODS`.

## 4. 화면 (TASK-4)
- `usePayData`: 항목 표도 함께 읽는다(`data.care`), `saveCare`.
- `IncentivePart`: 치료 표들 → 사람별 합계 → 지금 있던 표. 치료 표는 새 파일 `CareTables.tsx`, 고치기는 `CareEditor.tsx`.
- 맞추기는 저장 층을 새로 만들지 않고 그달 줄마다 `saveLine`을 부른다.
- 저장 차례: 표가 한 칸(JSON)이라 `RulesEditor`처럼 막지 않고 급여 줄(`saveLine`)과 같은 본으로 한다 — 화면 값을 바로 바꾸고(그달부터의 줄과 아직 안 보낸 급여 줄도 `followCare`), 저장은 하나씩, 밀린 것은 같은 달이면 마지막 표만. 다시 읽기 · 급여 줄 저장 · 규칙 저장은 항목 저장이 끝난 뒤에, 항목 저장은 이미 보낸 급여 줄 · 규칙 저장이 끝난 뒤에 한다(보낸 것만 기다려 서로 멈추지 않는다).

## 5. 명세서 (TASK-5)
- `entryText`에 `priced`. 작은 글을 다 적은 높이가 바닥 안내 글에 닿으면 치료 줄을 종류마다 한 줄로.

## 6. 엑셀로 받기 (TASK-7)
- `src/lib/staff/incentiveExcel.ts`: `incentiveBook({ month, hospitalName, people, care })`(순수, 줄 글만) → `incentiveWorkbook` → `downloadIncentiveExcel`. 세무사 엑셀(`taxExcel.ts`)과 같은 본이고 표는 화면과 같은 `careTables` · `incentiveAmount`로 만든다.
- 첫 시트 머리에는 가격을 적지 않는다(한 달 안에 사람마다 그때 가격이 다를 수 있다). 가격과 %는 `계산 내역`에 사람마다 적는다.
- 단추는 `IncentivePart` 오른쪽 위, 실패 안내는 `PayView`가 누른 칸에만 보인다.

## 결정과 트레이드오프
- 표 셋(종류 · 항목 · 사람 %) 대신 한 칸에 담음: 한 번에 저장돼 중간 상태가 없고 새 권한이 없다. 대신 두 컴퓨터에서 동시에 고치면 나중 것이 남는다(지금 급여 항목과 같다).
- 급여 줄 새 칸 대신 `incentives`에 담음: 관리자 함수 · 컨설팅 SQL을 고치지 않아도 합계가 맞는다. 대신 앞 판으로 되돌리면 치료 줄이 든 급여 줄을 앞 판이 못 읽는다 — 되돌릴 일이 생기면 앞 판에 방식 이름을 더한 고침으로 한다.
- 지난 달을 저절로 바꾸지 않고 [지금 항목으로 맞추기]로 사람이 고름: 이미 준 돈이 바뀌지 않게. 그 달을 보며 표를 고쳐도 이미 다르던 줄은 따라가지 않는다.

## 위험 / 미해결 질문
- 배포 앞에 열어 둔 옛 화면은 치료 줄이 든 급여 줄을 빈 줄로 보고, 거기에 금액을 적으면 그 줄을 통째로 덮어쓴다. 항목을 만들기 전에 급여 화면을 연 컴퓨터는 새로 고침을 해야 한다(배포 알림에 적는다). 앞 판으로 되돌릴 때도 같다.
