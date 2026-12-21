# 설계: 재고에 비트 처방으로 나간 양 · 소모량

## 1. 자료 길
비트 OdrInf → 도우미 `revenue.days`(qty: true) → 통로 → 저절로 올리기 · 통계 [비트에서 불러오기] → `save_revenue_range`(데스크는 `desk_save_revenue_range`) → `sales_day_codes.qty` · `sales_days.day_qty` → 재고 화면 `inventory_bit_use` · `inventory_bit_days`.
담기는 것은 날 · 처방 코드 · 총투여량 숫자뿐이다(환자 칸 없음). 지금 매출 날 단위 처방 줄과 같은 길이라 울타리 · ADR은 그대로다.

## 2. 도우미 0.28.0 (TASK-2)
- `src/lib/bridge/commands.json` `revenue.days` args에 `"qty": {"type": "bool", "optional": true}`(TASK-1이 넣음). 옛 도우미는 이 칸을 모르는 칸으로 거절하므로 웹은 판을 보고 보낸다(§3)
- `RevenueSql.CodeAmountsByDay`: Codes에 `Qty` 칸 하나를 MissingValues 뒤에 더하고 끝 SELECT에 `c.Qty`를 더한다. 식(글자 그대로):
  `CAST(SUM(CASE WHEN o.OdrOutCod = 'XX' THEN 0 ELSE CAST(o.OdrQty AS decimal(18,5)) * (CASE WHEN o.OdrTms > 1 THEN o.OdrTms ELSE 1 END) * o.OdrDay END) AS decimal(28,5)) AS Qty`
  (OdrQty decimal · OdrTms · OdrDay smallint — 2026-12-18 이 PC 비트 하루 시험: 코드 101개, null · 음수 0, 소수 10개, 큰 값 63.5). WHERE · GROUP BY · 다른 칸은 한 글자도 바꾸지 않는다
- `RevenueDays.Read(db, scope, first, last, bool withQty = false)`: 날 줄 읽기에서 row[5]를 `DayCode.Qty`(decimal?)로. 합치기 · `_REST` 접기는 Qty도 더하고 하나라도 null이면 null. `withQty`일 때만 줄 끝에 `WebQty(qty)`(소수 셋째 자리 반올림 MidpointRounding.AwayFromZero, 0 미만 · 10억 초과 · null → null, 아니면 double)를 다섯째 칸으로 넣는다
- `RevenueCommands`: args `qty`가 JSON true일 때만 withQty. 없거나 false면 지금과 같다
- 판: `helper/Directory.Build.props` 0.28.0, `src/lib/bridge/versions.ts` `LATEST_HELPER = '0.28.0'`, 판 번호가 박힌 시험 글자도 같이

## 3. 웹 받기 · 저장 (TASK-1 · TASK-3)
- `versions.ts`: `export const QTY_HELPER = '0.28.0'`(TASK-1, 설명 주석 포함)
- 타입(TASK-1): `RevenueDayCodeRow = readonly [date, code, count, amount: number | null, qty?: number | null]`, `ArgsOf<'revenue.days'> = Period & { qty?: boolean }`, `SavedRevenueDay`에 `dayQty?: boolean`
- 통로(TASK-3, `lib/bridge/client.ts`): `call('revenue.days', args)`에서 hello의 도우미 판이 `QTY_HELPER` 이상이면 `{ ...args, qty: true }`로 보낸다. 부르는 곳(저절로 올리기 · 통계 · 업무일지)은 고치지 않는다
- 답 검사(TASK-3, `revenueResult.ts`): 줄 칸 4 또는 5. 다섯째는 null 또는 `Number.isFinite`이고 0 이상 1e9 이하
- 저장(TASK-3, `storage/revenue.ts`): `toDbDayCode`는 칸 다섯이면 `{day, code, count, amount, qty}`, 넷이면 지금처럼 넷. 저장 표시 읽기 `SAVED_DAY_SELECT`에 `day_qty`를 더해 `dayQty`로
- 저장 표시(TASK-3, `storage/autoUpload.ts`): 원장 길 `readSavedSalesDays`는 `day_qty`도 읽어 `dayQty`. 데스크 길은 `desk_sales_marks`에 더해 `desk_sales_qty_marks(p_from, p_to)`를 같은 기간으로 읽어 날마다 `dayQty`를 붙인다(이 함수가 실패하면 dayQty 없음)
- 다시 읽을 날(TASK-3, `lib/revenue/sync.ts` `savedMark`): 도우미 판 ≥ `QTY_HELPER`이고 `row.dayQty === false`면 거짓(다시 읽음). `undefined`면 지금 규칙 그대로. `marksOfResult`는 dayCodes 줄이 다섯 칸이면(줄이 없으면 qty를 보냈는지 모르므로 `dayQty` 없음) `dayQty: true`
- 체험판 매출 저장 흉내(`lib/demo/packs/stats/revenue.ts`)는 qty 열쇠가 있어도 깨지지 않게 한다

## 4. DB (TASK-3, `supabase/migrations/20261221140000_inv_bit_out.sql`)
두 번 붙여도 되게(칸은 없을 때만, 제약은 지우고 다시, 함수는 바꿔 쓰기). 지우는 말은 쓰지 않는다(`drop constraint if exists`만).
- `alter table public.sales_day_codes add column if not exists qty numeric` + 제약 `sales_day_codes_qty_check check (qty is null or (qty >= 0 and qty <= 1000000000))`
- `alter table public.sales_days add column if not exists day_qty boolean not null default false`
- 칸 권한: `grant insert (qty) on public.sales_day_codes to authenticated`, `grant insert (day_qty), update (day_qty) on public.sales_days to authenticated`
- `save_revenue_range` · `desk_save_revenue_range`: 지금 글(20261115000000 · 20261124020000)에 ① 코드 줄 넣기에 `qty numeric` ② sales_days upsert에 `day_qty = (p_day_codes is not null and not exists (select 1 from jsonb_array_elements(p_day_codes) e where not (e ? 'qty')))`(고치기에도 `day_qty = excluded.day_qty`)만 더한다. 나머지는 글자 그대로
- `desk_sales_qty_marks(p_from date, p_to date) returns table (day date, day_qty boolean)`: `desk_sales_marks`와 같은 문지기 · 기간 한도(3,700일) · 정의자 · 데스크 병원. 날짜와 참거짓만
- `inventory_bit_use(p_from date, p_to date) returns table (day date, code text, qty numeric)`: security invoker, stable, `search_path = ''`. 기간이 없거나 거꾸로거나 400일 넘으면 22023. `sales_day_codes d`에서 `d.hospital_id = (select public.read_hospital_id())`, 기간 안, `d.qty is not null`, `upper(btrim(d.code))`가 같은 병원 `inventory_items`의 `upper(btrim(bit_code))`에 있음(숨김 상관없이). `order by d.day, d.code`
- `inventory_bit_days(p_from date, p_to date) returns table (day date)`: 같은 규칙으로 `sales_days`에서 `day_qty`가 참인 날, 날 차례
- 두 읽기 함수 · 데스크 함수: `revoke all … from public, anon`, `grant execute … to authenticated`
- RLS 시험 `supabase/invBitOut.rls.test.ts`: 두 번 붙이기, 칸 다섯 · 넷 저장과 day_qty, 데스크 저장 · 표시, 다른 병원 줄 안 보임, 이어지지 않은 코드 안 보임, 400일 넘음 22023, anon 못 부름, 제약(음수 · 10억 초과 막힘)

## 5. 재고 화면 (TASK-4)
### 5-1. 읽기와 셈
- `src/lib/storage/inventoryBit.ts`: `loadBitUse(range: { from: string; to: string }): Promise<BitUse | 'failed'>` — 두 함수를 1,000줄씩 `.range()`로 나눠 읽는다. `type BitUse = { days: string[]; rows: { day: string; code: string; qty: number }[] }`(qty는 Number로, 유한한 0 이상만)
- `src/lib/inventory/bitUse.ts`(순수): 코드 견주기(`codeKey = trim + toUpperCase`), `lastUp(days)`, 물품마다 `bitOut(item, use, until)`(마지막 세기 날 다음 날 ~ until, 세기 날이 없으면 null), `leftQty(qty, out)`(`Math.max(0, Math.floor(qty − out + 1e-9))`), `withLeft(items, outs)`(qty만 남았을 수량으로 바꾼 사본 — `inventoryAlerts`에 넘긴다), 달별 칸(그 물품 `usageIntervals` 가운데 그 달에 끝난 기간들의 (from, to] 날 합, 빠진 날이 있으면 null), 소모량 칸 만들기(일 · 주 · 월, 앞 · 뒤 넘기기, 칸마다 빠진 날 있음), 카드 셋 고르기, 숫자 글(`formatQty`: 소수 둘째 자리까지, 끝 0 뗌, 천 단위 쉼표)
- 목록 · 챙길 것 · 세기가 읽는 기간: 이어진 물품의 가장 이른 마지막 세기 날 다음 날 ~ 오늘(400일 넘으면 오늘에서 399일 앞부터). 달별: 고른 달과 앞 달의 기간을 덮는 범위(400일 안). 소모량: 보이는 기간 + 바로 앞 같은 길이 기간(최대 6달 + 6달). 처음에는 `inventory_bit_days(오늘 − 399일, 오늘)`로 마지막 올라온 날을 찾는다
- 데스크 · 읽기 전용(관리자 보기)도 같은 함수로 읽는다(RLS가 정함)

### 5-2. 화면 (시안 그대로, 실제 부품 · `ds` 클래스)
- `InventoryScreen.tsx`: `INVENTORY_TOOLS` 끝에 `{ id: 'use', label: '소모량', icon: 'chart' }`, `InventoryTool`에 `'use'`, body에 `<UseTool …/>`(`src/components/inventory/UseTool.tsx` 새 파일)
- `ItemsTool.tsx` · `AlertBar.tsx` · `CountTool.tsx` · `MonthlyTool.tsx`: 비트 모양일 때만 칸 · 글을 바꾼다(아니면 지금 그대로). 비트 처방 칸은 숫자 칸 오른쪽 맞춤, 글 색 `ink-2`, 남았을 수량 숫자는 굵게(600)
- 소모량: 머리(제목 · 설명 · [일별 주별 월별] `ds.seg` · ‹ 기간 › 버튼) → 올라온 날 글 → 카드 셋(`ds.metric`, 첫 카드 featured) → 표(분류 줄 · 물품 줄 · 합계 칸) → 아래 설명. 기간 단위는 주소 `?tool=use&u=day|week|month`(기본 day)로 둔다

## 6. 기본값 (화면 글)
- 도구 이름 `소모량`
- 목록 칸 `세기 + 들어옴` · `비트 처방` · `남았을 수량`. 셀: 비트 처방 `−3.4병`(빼기는 U+2212, 숫자 뒤 단위는 작은 흐린 글), 0이면 `0`, 이어지지 않음 · 세기 날 없음 · 못 읽음 `–`. 남았을 수량 `약 22병` · `40개`
- 목록 설명(비트 모양): `19개 · 마지막 세기 11월 14일(토) · 남았을 수량 = 마지막 세기 + 그 뒤 들어온 것 − 그 뒤 비트 처방 총투여량(11월 20일까지, 원외처방 뺌)` — 앞 두 마디는 지금 글 그대로, 올라온 날이 없으면 괄호 안 `아직 안 올라옴, 원외처방 뺌`
- 챙길 것(비트 모양): 모자람 `남았을 수량 약 2개 · 비트 처방 2개 뺌 · 최소 10`, 뺀 것 없음 `남았을 수량 3통 · 최소 4`. 기한 줄의 수량 마디도 같은 글(`기한 12월 5일 · 14일 남음 · 남았을 수량 약 22병 · 비트 처방 3.4병 뺌`)
- 세기 칸 `비트 처방` · `남았을 수량`
- 달별 칸 `비트 처방`, 셀 `13 ▲1`(▲ 뒤 차이, 노란 글 `warning` · 흐린 글 `muted`), 설명 끝에 붙임: ` 비트 처방 = 같은 기간 비트 처방 총투여량(비트 코드가 이어진 물품만). ▲ = 처방보다 더 쓴 양, 노란 ▲ = 10% 넘게 더 씀 — 처방을 안 넣었거나 버린 것일 수 있어요.`
- 소모량 제목 `소모량`, 설명 `비트 처방 총투여량(1회 양 × 횟수 × 일수)으로 센 양이에요. 원외처방은 빼요. 비트 코드가 이어진 물품만 나와요.`
- 단위 단추 `일별` · `주별` · `월별`(묶음 이름 `묶는 단위`), 기간 단추 이름 `앞 기간` · `뒤 기간`
- 기간 글: 일 `11월 7일 ~ 20일`(달이 다르면 `10월 28일 ~ 11월 10일`), 주 `9월 28일 ~ 11월 20일`, 월 `6월 ~ 11월`(해가 다르면 `2025년 12월 ~ 2026년 5월`)
- 올라온 날 글 `비트 처방은 11월 20일까지 올라왔어요.`
- 표 머리: `물품 이름` · 칸 · `합계`. 일 칸 `11/7` + 작은 줄 요일(`토`, 일요일 머리는 흐린 글), 주 칸 `11/16~` + `11/22까지`(마지막 주는 `이번 주`), 달 칸 `11월`(마지막 달은 작은 줄 `20일까지`). 분류 줄 `약품 4개`, 물품 이름 뒤 작은 흐린 단위
- 카드: `가장 많이 쓴 것` `15개` / `압박 붕대 3인치 · 11월 7일 ~ 20일`, 모두 0이면 `–` / `이 기간에 비트 처방이 없어요` · `앞 기간보다 가장 는 것` `+3봉` / `케토프로펜 패치 · 앞 기간 5봉`, 없으면 `–` / `앞 기간보다 는 물품이 없어요`, 앞 기간에 빠진 날이 있으면 `–` / `앞 기간 자료가 아직 다 안 올라왔어요` · `비트 코드가 이어진 물품` `7개` / `나머지 12개는 세기로만 알 수 있어요`(나머지 0이면 `모든 물품이 이어졌어요`)
- 표 아래 `파란 숫자 = 그 물품을 가장 많이 쓴 일. 비트 처방 단위(병 · 장 등)가 물품 단위와 같을 때 맞는 숫자예요. 물품에 비트 코드를 이으려면 [목록] → [비트 코드에서 고르기].`(일 · 주 · 월), 빠진 칸이 있으면 그 앞 줄에 `? = 그 칸에 비트 처방이 아직 다 안 올라온 날이 있어요.`
- 안내 글: 이어진 물품 없음 `비트 코드가 이어진 물품이 없어요. [목록] → [비트 코드에서 고르기]로 물품에 비트 코드를 이어 주세요.` · 올라온 날 없음 `비트 처방 총투여량이 아직 안 올라왔어요. 비트 PC의 도우미가 새 판(0.28.0)으로 바뀐 뒤 저절로 올리기가 돌면 보여요.` · 못 읽음 `소모량을 읽지 못했어요. 새로고침해 주세요.`
- 시안의 `일요일은 휴진이라 비어 있어요.`는 지어낸 예시라 넣지 않는다

## 7. 결정과 트레이드오프
- 총투여량은 비트 처방 단위 그대로다. 물품 단위와 다르면 맞지 않는다(도움말로 알림, 단위 바꾸기는 범위 밖)
- 도우미는 웹이 `qty: true`를 보낼 때만 다섯째 칸을 준다. 옛 웹(칸 넷만 받음) · 옛 도우미(qty를 모르는 칸으로 거절)와 서로 깨지지 않는다
- 판이 바뀐 뒤 저절로 올리기가 채울 기간의 지난 날을 다시 읽어 총투여량을 채운다(지금 31일 덩어리 · 5분 한도로 며칠에 걸쳐). 그동안 빠진 날은 `?` · `–`로 보인다
- 남았을 수량은 짐작이라 `약`을 붙이고 버림한다. 세기 '그대로'는 지금 수량 뜻 그대로 둔다(직원이 센 숫자를 넣는 자리)
- 원외처방은 병원 재고가 나가지 않아 0으로 센다

## 8. 위험
- 의사랑 의원 · 비트 연결 없는 의원은 늘 비트 모양이 아니거나 `–`다
- 주사처럼 소수 투여(0.2병)는 물품 단위가 '병'일 때만 맞다
- 데스크 계정 PC는 `desk_sales_qty_marks`를 넣은 뒤부터 지난 날을 다시 읽는다
