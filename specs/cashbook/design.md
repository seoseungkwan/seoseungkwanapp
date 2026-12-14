# 설계: 수입지출 탭

> 화면 글은 "~요"로 끝내고 '의원'이라 쓴다. 숫자는 버림. 새 npm 패키지 · 새 토큰 · 새 @keyframes 없음. 승인 시안의 글자 · 배치를 그대로 옮긴다.

## 1. 구조

```
src/types/cashbook.ts                타입과 한도 숫자(§2)
src/lib/cashbook/*.ts                순수 셈(네트워크 · React · supabase · console · 저장소 없음)
src/lib/storage/cashbook.ts          표 여섯 읽기 · 저장 · 지우기 + loadCashData(다른 탭 자료까지 모아 CashData)
src/components/cashbook/             CashbookScreen · useCashbook · home/ · book/ · fixed/ · care/ · parts/
src/app/(app)/cashbook/page.tsx      주소 /cashbook
supabase/migrations/20261214100000_cashbook.sql · 20261214120000_cashbook_cares.sql(§10)
```
브라우저 → Supabase(RLS)만. 새 서버 경로 없음. 다른 탭의 표는 읽기만 한다(급여 · 재고 · 수납일지 · 매출 · 통계 묶음).

## 2. 타입 (src/types/cashbook.ts — 이 글자 그대로)

```ts
export type CashKind = 'in' | 'out'
export type CashLine = { id: string; day: string; kind: CashKind; item: string; memo: string; amount: number }
export type CashLineInput = Omit<CashLine, 'id'>
/** 그 달('YYYY-MM')부터 다음 단계 앞 달까지 이 금액 */
export type CashStep = { from: string; amount: number }
/** payDay 1~31(31 = 말일). until = 마지막으로 들어가는 달, null이면 계속. steps는 from 오름차순, 하나 이상 */
export type CashFixed = { id: string; name: string; payDay: number; memo: string; until: string | null; steps: CashStep[] }
export type CashFixedInput = Omit<CashFixed, 'id'>
export type CashUse = { src: 'inv'; itemId: string; qty: number } | { src: 'own'; name: string; price: number; qty: number }
export type CashRecipe = { groupId: string; uses: CashUse[] }
export type CashSkip = { month: string; key: string }
export type CashDay = { date: string; total: number | null; roughTotal: number | null; noncovered: number | null; copay: number | null; insurer: number | null }
export type CashPay = { month: string; cost: number; count: number }
export type CashReceiptPart = { amount: number; lines: number }
export type CashReceipt = { id: string; day: string; vendor: string | null; material: CashReceiptPart; office: CashReceiptPart }
export type CashSpend = { id: string; day: string; kind: 'cash' | 'card' | 'etc' | 'parking'; memo: string; amount: number }
export type CashItem = { id: string; name: string; unit: string; price: number | null; hidden: boolean }
export type CashGroup = { id: string; name: string; codes: string[]; sortOrder: number }
export type CashCode = { code: string; count: number; amount: number | null }
export type CashData = {
  from: string; to: string // 읽은 첫 달 · 끝 달
  days: CashDay[]; pay: CashPay[]; receipts: CashReceipt[]; spends: CashSpend[]
  fixed: CashFixed[]; lines: CashLine[]; skips: CashSkip[]; recipes: CashRecipe[]
  items: CashItem[]; groups: CashGroup[]; goal: number
}
export type CashSource = 'sales' | 'staff' | 'inv' | 'sunap' | 'fixed' | 'own'
/** key: sales:날 · pay:달 · inv:입고id · inv:입고id:office · sunap:지출id · fix:항목id · own:줄id. 뺀 줄 표는 (달, key) */
export type BookRow = { key: string; day: string; kind: CashKind; item: string; text: string; amount: number; source: CashSource; skipped: boolean; lineId: string | null }
export type CostRow = { item: string; amount: number | null }
export type MonthSum = {
  month: string; current: boolean
  sales: number | null; salesUntil: string | null
  split: { noncovered: number; copay: number; insurer: number; rest: number }
  other: number; income: number | null
  costs: CostRow[]; out: number; staffKnown: boolean
  material: number | null; left: number | null
  ratio: number | null // 0.1% 단위 정수(버림)
}
export type CareRow = {
  groupId: string; name: string; count: number; amount: number; amountMissing: boolean
  uses: CashUse[] | null; one: number | null; priceMissing: boolean
  cost: number | null; ratio: number | null; over: boolean; rest: number | null
}
```
한도 상수: `CASH_AMOUNT_MAX = 10_000_000_000` · `CASH_NAME_MAX = 30` · `CASH_MEMO_MAX = 50` · `CASH_OWN_NAME_MAX = 40` · `CASH_PRICE_MAX = 100_000_000` · `CASH_USES_MAX = 50` · `CASH_STEPS_MAX = 120` · `CASH_GOAL_DEFAULT = 30`. 글자 수는 코드포인트.

## 3. 표 (20261214100000_cashbook.sql)

모양은 `20261212110000_erp_settings.sql`을 따른다: `create table if not exists`, 제약 · 정책 · 트리거는 지우고 다시, `revoke all … from public, anon, authenticated` 뒤 칸 권한, 정책은 `hospital_id = (select public.my_hospital_id())`, 그리고 보는 중 restrictive 정책 하나씩(같은 글자). 두 번 실행해도 그대로.

| 표 | 칸(+ hospital_id uuid default my_hospital_id(), FK cascade) | 열쇠 | 권한 |
|---|---|---|---|
| cashbook_lines | id uuid · day date(2000-01-01~2100-12-31) · kind in/out · item 1~30자 · memo 0~50자(기본 '') · amount bigint 1~100억 · created_at · updated_at | id, 색인 (hospital_id, day) | 읽기 · 넣기 · 고치기 · 지우기 |
| cashbook_fixed | id · name 1~30자 · pay_day smallint 1~31 · memo 0~50자 · until_month text null `^\d{4}-(0[1-9]\|1[0-2])$` · steps jsonb(배열 1~120, 8KB까지) · created_at · updated_at | id, 색인 hospital_id | 읽기 · 넣기 · 고치기 · 지우기 |
| cashbook_skips | month text(달 모양) · key text 1~80자 · created_at | (hospital_id, month, key) | 읽기 · 넣기 · 지우기 |
| cashbook_recipes | group_id uuid · uses jsonb(배열 0~50, 16KB까지) · updated_at | (hospital_id, group_id) | 읽기 · 넣기 · 고치기 |
| cashbook_settings | goal smallint 1~99 기본 30 · updated_at | hospital_id | 읽기 · 넣기 · 고치기 |

글자 칸은 앞뒤 빈칸 없음 · 제어 문자 없음(재고 표와 같은 check). jsonb 안 모양 검사는 앱(`lib/storage/cashbook.ts`)이 하고 check는 배열 · 개수 · 크기만. check는 null이 지나가므로 `is true`로 감싼다. `group_id`에는 FK를 걸지 않는다(묶음을 지우면 화면에 안 나올 뿐, 복구가 쉽다).

## 4. 저장 모듈 (src/lib/storage/cashbook.ts)

```ts
export class CashbookStoreError extends Error { readonly code: 'E-CASH-READ' | 'E-CASH-SAVE' }
export type CashbookStore = {
  load(fromMonth: string, toMonth: string): Promise<CashData>            // 실패 E-CASH-READ
  loadCodes(month: string): Promise<CashCode[]>                          // sales_code_totals. 실패 E-CASH-READ
  saveLine(line: CashLineInput, id?: string): Promise<CashLine | 'blocked'>
  deleteLine(id: string): Promise<void>
  saveFixed(fixed: CashFixedInput, id?: string): Promise<CashFixed | 'blocked'>
  deleteFixed(id: string): Promise<void>
  setSkip(skip: CashSkip, on: boolean): Promise<void>                    // upsert(ignoreDuplicates) / delete
  saveRecipe(recipe: CashRecipe): Promise<CashRecipe | 'blocked'>
  saveGoal(goal: number): Promise<number>
}
export function createCashbookStore(client: SupabaseClient): CashbookStore
```
- `load`는 기존 저장 함수를 다시 쓴다: `createRevenueStore(client).loadDays` · `createStaffStore(client)`의 `listPayLines/listPayMonths/loadSettings` + `laborCost`(lib/staff/pay) · `listReceipts`와 `loadInventory({ seed: false })`(lib/storage/inventory, 'failed'면 실패) · `listStatsRxGroups`. 수납일지 지출은 `sunap_spends`를 날짜 범위로 이 모듈이 읽는다(id, work_date, kind, memo, amount). 1,000줄씩 끝까지
- 급여: 그달 급여 줄이 하나라도 있을 때만 `CashPay`. `cost = laborCost(...).cost`, `count = 줄 수`
- 입고 나눔: 물품 → 분류 이름에 '사무' 또는 '생활'이 들면 office, 아니면 material. 분류를 못 찾은 줄은 material
- 개인정보 모양 검사는 이미 있는 함수(`privacyProblem`)를 쓴다. 빈 지우기(id 없음)는 보내지 않는다. DB 오류 글은 cause에만
- 오류 번호 둘을 `types/errors.ts` · `lib/errors.ts`에 더한다: E-CASH-READ '수입지출 자료를 불러오지 못했어요' / '인터넷을 확인하고 다시 불러오기를 눌러 주세요', E-CASH-SAVE '수입지출을 저장하지 못했어요' / '인터넷을 확인하고 다시 눌러 주세요. 적은 내용은 그대로 있어요'

## 5. 셈 (src/lib/cashbook)

| 파일 | 내보내는 것 |
|---|---|
| items.ts | `OUT_ITEMS`(직원 급여 · 원장님 급여 · 재료비 · 월세 · 세금 · 4대보험 · 장비 리스 · 광고비 · 관리비 · 청소 · 세무 외주비 · 이자 · 자잘한 지출 · 수리 · 집기 · 그 밖의 지출) · `IN_ITEMS`(그 밖의 수입 · 이자 수입 · 임대 수입) · `OFFICE_ITEM = '사무 · 생활용품'` · `spendItem(memo)` · `itemChoices(kind, fixed)`(나간 돈은 기본 이름 + 달마다 항목 이름, 겹침 없음) |
| format.ts | `won(n)` · `shortWon(n)`(`1억 5,320만`, 1만 미만은 그대로, 음수 `−`) · `ratioOf(part, whole)`(0.1% 정수 버림, whole ≤ 0이면 null) · `ratioText(t)`(`12.3%`) · `monthName('2026-11')`(`2026년 11월`) · `monthShort`(`11월`) · `dayTitle(ymd)`(`11/30 (월)`) |
| fixed.ts | `stepAt(fixed, month)` · `fixedAmount(fixed, month)`(없으면 null) · `payDate(payDay, month)` · `payDayText`(31 → 말일) · `activeFixed(list, thisMonth)`(표에 보일 항목: 끝나지 않은 것, 지금 단계 또는 처음 단계와 다음 단계) · `editFixed(fixed, stepFrom, input)` · `endFixed(fixed, thisMonth)` → `{ fixed } \| 'delete'` |
| book.ts | `bookRows(data, month)` · `rowsByDay(rows)` · `filterRows(rows, 'all' \| 'in' \| 'out' \| 'mine')` |
| month.ts | `monthSum(data, month, today)` · `gapsOf(sum, today)`(띠에 쓸 빠진 것: current · sales · salesPart(매출 없는 날이 나흘 넘게 이어진 달, `salesHole`) · staff · material) · `chartMonths(selected, today)`(지난달까지 여섯 달, 더 앞을 고르면 그 달까지 여섯 달) · `loadMonths(selected, today)`(차트 첫 달의 앞 달 ~ 이번 달) · `diff(now, prev)` |
| care.ts | `careRows(codes, data)` · `careTotals(rows, material)` · `useCost(use, items)` · `oneCost(uses, items)` · `cleanQty(text)` |
| fixture.ts | `sampleData(): CashData` · `sampleCodes(): CashCode[]` · `SAMPLE_TODAY = '2026-12-14'` — 지어낸 2026-05 ~ 2026-12 자료(시험 · 화면 확인용). 2026-11은 다 찬 달, 2026-12는 급여 없는 이번 달 |
| excel.ts | `cashbookBook({ month, sum, rows, care })` → XLSX 통 · `downloadCashbook(...)` |

- `editFixed(stepFrom = 고치던 단계의 from, input.from = 고른 달)`: 같으면 그 단계 금액만 · 뒤면 단계를 더함(같은 달 단계가 있으면 바꿈) · 앞이면 고른 달 이후 ~ 고치던 단계까지를 지우고 고른 달 단계. 이웃 단계 금액이 같으면 합친다
- 매출 = `dayRevenue`(lib/revenue/summary)와 같은 규칙: total, 없으면 roughTotal, 둘 다 없으면 모름. 그달 아는 날이 하나도 없으면 sales null. `rest` = 매출 − 세 나눔
- 뺀 줄 열쇠는 그 달 안에서만 맞춘다(달마다 나가는 돈은 달마다 따로 뺄 수 있다)

## 6. 화면 (src/components/cashbook)

```ts
// 세 타입은 src/types/cashbook.ts에 둔다(함께 만드는 화면들이 같이 쓴다)
export type SaveResult = 'ok' | 'failed' | 'blocked'
export type CareCodes = { state: 'loading' | 'failed' | 'ready'; codes: CashCode[]; reload(): void }
export type Cashbook = {
  state: 'loading' | 'failed' | 'ready'; data: CashData | null; reload(): void
  saveLine(input: CashLineInput, id?: string): Promise<SaveResult>; deleteLine(id: string): Promise<SaveResult>
  saveFixed(input: CashFixedInput, id?: string): Promise<SaveResult>; deleteFixed(id: string): Promise<SaveResult>
  toggleSkip(skip: CashSkip, on: boolean): Promise<SaveResult>
  saveRecipe(recipe: CashRecipe): Promise<SaveResult>; saveGoal(goal: number): Promise<SaveResult>
}
// useCashbook.ts — 자료와 저장을 쥔다. 저장이 되면 data 안 그 줄만 바꿔 바로 다시 그린다(전체 다시 읽기 없음)
export function useCashbook(selected: string, today: string): Cashbook
export function useCareCodes(month: string): CareCodes
```
| 부품 | props |
|---|---|
| `CashbookScreen` | 없음. 달 · 안쪽 메뉴 · 쪽지를 쥔다 |
| `home/HomeView` | `{ data, month, today, codes: CareCodes, onMonth(month), onView(view) }` — view는 `'home' \| 'book' \| 'fixed' \| 'care'` |
| `home/StartView` | `{ data, today, onView }` |
| `book/BookView` | `{ data, month, today, book: Cashbook, onMonth, say }` |
| `fixed/FixedView` | `{ data, month, today, book: Cashbook, say }` |
| `care/CareView` | `{ data, month, today, codes: CareCodes, book: Cashbook, say }` |
| `parts/AskDelete` | `{ title, text, check?: string, onClose, onDelete(checked: boolean): Promise<SaveResult> }` — 지우기 묻기(alertdialog). check가 있으면 체크 칸 |
| `parts/WonInput` | `{ value: number \| null, onChange(value: number \| null), max?, ...input 속성(id·placeholder·aria-label·disabled) }` — 숫자만, 천 단위 쉼표 |
| `parts/Segment` | `{ label, options: readonly { value, name }[], value, onChange(value) }` — 붙은 단추(role=group, aria-pressed) |
| `parts/Tip` | `{ x: number, title, rows: readonly { name, value, tone?: 'in' \| 'out' }[] }` — 그래프 말풍선(부모 안 절대 자리, 양 끝에서 안 넘침) |
| `parts/Kpis` | `{ label, items: readonly { name, value: ReactNode, unit?, note: ReactNode }[] }` — 시안 `.kpis`(넷 또는 셋) |

- `say(text, tone?)`는 아래 가운데 쪽지(role=status). 성공 '저장했어요' · '지웠어요' · '장부에 넣었어요' · '장부에서 뺐어요' · '다시 넣었어요', 실패 '저장하지 못했어요. 다시 눌러 주세요', 개인정보 '전화번호나 주민번호처럼 보이는 글은 저장하지 않아요'
- 창은 `components/consulting/parts/Dialog`를 쓴다(바깥을 눌러도 안 닫힘 · Esc · 초점). 저장 중에는 단추가 기다림(aria-busy)이고 두 번 눌러도 한 번만 보낸다
- 오늘 날짜는 화면이 켤 때 한 번 `todayInKorea()`. 이번 달 = monthOf(today)
- 그래프: 들어온 돈 `#2563EB`(accent) · 나간 돈 `#B45309`(warning 글자색 토큰). 축 눈금은 0에서 시작해 1 · 2 · 2.5 · 5 × 10ⁿ 간격 5칸 안. 비율을 모르는 달은 점을 찍지 않고 선을 끊는다
- 띠 글(§7)과 바로가기: 급여 `/staff` · 재고 `/inventory` · 통계 `/stats`
- PC만(1440 · 1024). 넓은 표는 `.tw`처럼 표 칸만 옆으로 밀림. `data-wide-page`는 쓰지 않는다(1280 폭)

## 7. 띠와 빈 자리 글

- 이번 달: `12월은 아직 안 끝났어요.` + `12월 13일까지 들어온 매출이에요.`(매출이 없으면 `이번 달 매출이 아직 없어요.`). 급여가 없으면 다음 줄 `직원 급여가 아직 없어서 남은 돈은 셈하지 않았어요. 직원 탭에서 12월 급여를 적으면 저절로 들어와요.` + [급여 적으러 가기]
- 지난 달 급여 없음: `11월 직원 급여가 아직 없어요.` + `그래서 남은 돈은 셈하지 않았어요. 직원 탭에서 11월 급여를 적으면 저절로 들어와요.` + [급여 적으러 가기]
- 매출 없음: `11월 매출이 아직 없어요.` + `통계 탭에서 11월을 불러오면 저절로 들어와요.` + [통계로 가기] · 덜 찬 매출(AC-13506.7): `11월 매출에 빠진 날이 있어요.` + `11월 1일부터 11월 12일까지 매출이 없어서 남은 돈과 재료비 비율은 셈하지 않았어요. 통계 탭에서 11월을 불러오면 저절로 들어와요.` + [통계로 가기](이번 달도 매출이 들어온 날 사이가 비면 띄운다)
- 재료비 없음(매출 · 급여는 있음): `11월 재료비가 아직 없어요.` + `재고 탭에서 거래명세서를 넣으면 저절로 들어와요.` + [재고로 가기]
- 여럿이면 매출 → 급여 → 재료비 차례로 한 띠에 줄을 잇고 단추도 나란히. 이번 달에는 재료비 띠를 띄우지 않는다
- 치료 묶음 없음: `통계 탭 › 처방별 추세에서 치료 묶음을 만들면 여기에 보여요.` + [통계로 가기](치료별 재료비 화면은 앞에 `[치료 추가]로 넣거나,`를 붙인다). 그달 처방 없음: `11월 치료 자료가 아직 없어요. 통계 탭에서 11월을 불러오면 보여요.`
- 한눈에 '재료비 비율이 높은 치료'에 적은 재료가 하나도 없으면: `치료마다 들어가는 재료를 적으면 보여요.` + [재료 적기]

## 8. 결정과 까닭 (ADR-084)
- 다른 탭 돈은 베껴 저장하지 않고 열 때마다 읽는다 → 원래 탭에서 고치면 저절로 맞는다. 대가: 지난달 숫자도 원래 탭을 고치면 바뀐다
- 달마다 나가는 돈은 한 줄에 단계(jsonb)를 담는다 → 고치기 · 지우기가 한 번의 저장으로 끝나 중간에 깨지지 않는다
- 재료비는 '그달 산 금액'(재고 실사로 쓴 양을 셈하지 않음). 치료별 재료값과의 차이를 따로 보여 새는 돈을 짐작하게 한다
- 병원마다 원장만. 데스크 · 관리자 보기에는 없다(급여 · 월세가 보이는 화면)

## 9. 위험
- 4대보험 병원 부담분을 직원 탭에도 '세금 · 4대보험' 항목에도 적으면 두 번 든다 → 달마다 화면 표 아래 도움말 `4대보험 병원 부담분을 직원 탭에 적었으면 여기에는 빼고 적어요.`
- 처방 건수로 센 치료 건수는 묶음에 따라 실제보다 많을 수 있다 → 표 아래 한 줄로 알린다

## 10. 치료 줄 추가 · 고치기 · 지우기 (REQ-13513)

```ts
// src/types/cashbook.ts
/** 치료 하나를 여기서 바꾼 것. id = 통계 묶음 id면 그 묶음을 덮고, 아니면 여기서 추가한 치료다. null = 통계 묶음 그대로(pay null = 처방 금액대로) */
export type CashCare = { id: string; name: string | null; codes: string[] | null; pay: number | null; hidden: boolean }
// CashCode에 name?: string(통계에 저장된 처방 이름, 모르면 없음) · CashData에 cares: CashCare[] · Cashbook에 saveCares(cares: CashCare[]): Promise<SaveResult>
// CareRow에 pay: number | null(직접 적은 1건 받는 돈) · codes: string[](세는 처방)
export const CASH_CARE_CODES_MAX = 1000 // 통계 묶음과 같다
```
- 표 `cashbook_cares`(새 파일 `20261214120000_cashbook_cares.sql`): hospital_id · id uuid · name text null(1~30자, 앞뒤 빈칸 · 제어 문자 없음) · codes text[] null(1,000개까지, 하나에 1~100자, null · 제어 문자 없음) · pay integer null(1~1억) · hidden boolean 기본 false · created_at · updated_at. 열쇠 (hospital_id, id). 읽기 · 넣기 · 고치기만(지우기는 hidden). 정책 · 트리거 · 보는 중 막기는 `cashbook_recipes`와 같은 글자. 통계 묶음 id에 바깥 키를 걸지 않는다
- 재료(`cashbook_recipes.group_id`)는 치료 id를 그대로 쓴다 → 이름 · 처방을 바꾸거나 지웠다 다시 넣어도 재료가 남는다
- care.ts에 더하는 것: `caresOf({ groups, cares })` → `{ list: Care[], gone: CashCare[] }`(list = 보이는 치료 {id, name, codes, pay}, 묶음 차례 뒤에 추가한 차례. 처방은 한 곳에만: codes가 null이 아닌 치료가 먼저, 나머지는 앞 묶음. 이름이나 처방을 알 길이 없는 줄(묶음이 사라짐)은 어디에도 없다) · `editCare(data, { id, name, codes, pay })` → 저장할 `CashCare[]` · `hideCare(data, id)` → `CashCare`. `careRows(codes, data, { withEmpty })` — withEmpty면 건수 0인 치료도 맨 뒤에 준다(치료별 재료비 화면만)
- editCare: 묶음과 이름이 같으면 name null, codes를 null로 둬도 세는 처방이 같으면 null. 이번에 옮겨 온 처방(고치기 전 그 치료에 없던 것)은 그 처방을 codes에 적어 둔 다른 줄(숨긴 줄도)에서 빼고, 그렇게 줄어든 줄도 세는 처방이 묶음과 같아지면 codes null로 되돌린다. 통계 묶음을 따라가는 치료는 caresOf의 차례로 저절로 빠지므로 저장하지 않는다 → 되돌려 빼면 그 묶음으로 돌아간다
- 받은 돈: pay가 있으면 pay × 건수이고 금액 모름(amountMissing)이 아니다. 없으면 처방 금액 합. 처방 금액 합이 0원이고 재료비가 0보다 크면 ratio · rest null
- 저장: `saveCares(cares)`는 upsert 한 번(onConflict `hospital_id,id`). `loadCodes(month)`는 그달 달 통계 줄(`stats_months`의 payload 가운데 rx 칸만)에서 처방 이름을 붙인다(코드 대소문자는 가리지 않음). 이름 읽기가 실패하면 이름 없이 준다(오류 아님)
- 화면: `care/CareDialog.tsx`(`{ care: Care | null, data, codes, monthName, ownPay?, save, say, onClose }`, `book/EditDialog`에 width 'lg'). 찾기 목록 = 그달 처방(나머지 줄 `_REST` 제외) 가운데 아직 안 넣은 것, 건수 많은 차례로 다섯. 새 치료 id는 창을 열 때 `crypto.randomUUID()` 하나(실패 뒤 다시 눌러도 두 줄이 안 생긴다). `[1건 받는 돈 적기]`로 열면 '직접 적기'가 골라져 있고 금액 칸에 초점
- 결정: 통계의 치료 묶음을 바로 고치지 않고 덮는 줄을 따로 둔다. 까닭: 통계 묶음은 건수와 재방문을 세려고 만든 것이라(초음파 유도 · C-arm 같은 0원 표시 처방) 돈을 세려고 바꾸면 통계 · 대시보드 숫자가 같이 바뀐다. 대가: 같은 치료의 처방이 통계와 여기서 다를 수 있다 → 표 아래에 '여기서 치료를 바꿔도 통계 탭은 그대로예요'
