# 설계: 재고 물품 지우기

## 1. DB — `supabase/migrations/20261222150000_inv_item_delete.sql`
- 새 표 · 칸 · 정책 · 권한 없음. 함수 둘만 더한다. 물품 표에는 여전히 DELETE 권한이 없다
- `inventory_item_records(p_ids uuid[]) returns jsonb` = `{items: [{item_id, counts, receipts, amount, cares}], total: {counts, receipts, amount, cares}}`(표로 주면 Supabase가 1,000줄에서 자른다): sql · stable · **부른 사람 권한**(RLS가 내 병원만 보여 준다). 세기 줄 · 입고 줄 · 치료 재료(`cashbook_recipes.uses`의 `src = 'inv'`)를 이어 `grouping sets ((item_id), ())`로 물품마다 + 합계 한 줄
- `delete_inventory_items(p_ids uuid[], p_mode text, p_seen jsonb) returns jsonb`: plpgsql · 정의자 · `search_path = ''`
  1. `my_hospital_id()`가 null이거나 `admin_view_hospital_id()`가 있으면 42501, 값이 틀리면 22023
  2. 'all'이면 고른 물품 줄이 든 입고 → 세기 날을 먼저 `for update`로 잠근다(기존 입고 함수와 같은 차례). 그다음 내 병원 물품을 `for update`로 잠근다(그사이 세기 · 입고 저장은 기다렸다가, 물품이나 세기 날이 지워졌으면 외래 키로 실패한다)
  2-1. 'all'이면 잠근 뒤 지금 기록 합계를 `p_seen`과 견줘 다르면 `{changed: true}`(아무것도 안 바뀜). 물품이 하나도 안 남았으면 견주지 않는다(다시 누르기)
  3. 'keep': 기록 있는 것은 `hidden = true`, 나머지만 지운다. 'all': 세기 줄 → 빈 세기 날, 입고 줄 → 빈 입고(사진 자리 모음)
  4. 별칭 → 물품 차례로 지우고 `{deleted, hidden, photos}`
- 트랜잭션 하나라 중간에 실패하면 아무것도 안 바뀐다. 물품 수량은 고칠 것이 없다(지운 물품 줄만 없어진다)

## 2. `lib/storage/inventory.ts` · `types/inventory.ts`
- `InvItemRecords { itemId, counts, receipts, amount, cares }`, `InvRecordsRead { items, total }`(total은 itemId 없음), `InvDeleteMode = 'keep' | 'all'`, `InvDeleted { deleted, hidden }`, `DELETE_ITEMS_MAX = 5000`
- `itemRecords(ids)` · `deleteItems(ids, mode, seen)`(답에 'changed' 하나 더): 다른 함수와 같은 `attempt` 틀. 사진은 `quietly(remove(photos))`

## 3. 화면
- `ItemsTool.tsx`: `picked: ReadonlySet<string> | null`(null = 목록 모양), 확인 창에 줄 `asking = { items, records }`(읽을 때의 물품 목록을 함께 묶어 창과 보내기가 같은 목록을 쓴다). 다른 갈래(feat-uis-pull)도 이 파일을 고치므로 있던 줄은 옮기지 않고 끼워 넣는다
- `DeleteItems.tsx`(새 파일): 확인 창(`alertdialog`, `library/dialogBits`의 초점 · Esc · Tab), 글 · 고르기 · 보내는 방식 정하기
- 오류 번호 `E-INV-DELETE-FAILED` 하나를 더한다(기록 읽기 실패 카드)

## 4. 체험판 — `lib/demo/packs/office/inventoryRpc.ts`
- 두 함수를 같은 뜻으로 흉내 낸다

## 5. 문서
- `docs/ARCHITECTURE.md` 재고 표 두 줄("물품은 지우지 않고 숨기고", 읽기만 · 쓰는 함수 목록)과 재고 줄의 migration 이름
