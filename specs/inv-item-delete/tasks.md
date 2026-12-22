# 작업 분할: 재고 물품 지우기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다. SQL을 먼저 넣고 사이트에 올린다.

## TASK-1: DB 함수 둘
- Step: Phase 1
- REQ: REQ-18401
- AC: AC-18401.1, AC-18401.2, AC-18401.3, AC-18401.4, AC-18401.5, AC-18401.6
- Files: supabase/migrations/20261222150000_inv_item_delete.sql, supabase/invItemDelete.rls.test.ts
- Tests: supabase/invItemDelete.rls.test.ts
- TDD: required

## TASK-2: 저장 · 체험판
- Step: Phase 1
- REQ: REQ-18402
- AC: AC-18402.1, AC-18402.2, AC-18402.3
- Files: src/types/inventory.ts, src/lib/storage/inventory.ts, src/lib/storage/inventoryDelete.test.ts, src/lib/demo/packs/office/inventoryRpc.ts, src/lib/demo/packs/office/inventoryDelete.test.ts
- Tests: src/lib/storage/inventoryDelete.test.ts, src/lib/demo/packs/office/inventoryDelete.test.ts
- TDD: required

## TASK-3: 화면
- Step: Phase 2
- REQ: REQ-18403
- AC: AC-18403.1, AC-18403.2, AC-18403.3, AC-18403.4, AC-18403.5, AC-18403.6, AC-18403.7
- Files: src/components/inventory/ItemsTool.tsx, src/components/inventory/DeleteItems.tsx, src/components/inventory/DeleteItems.test.tsx, src/components/inventory/ItemsTool.test.tsx, src/components/inventory/viewMode.test.tsx, src/components/inventory/bitOut.test.tsx, src/components/inventory/InventoryScreen.test.tsx, src/lib/errors.ts, src/lib/errors.test.ts, src/types/errors.ts
- Tests: src/components/inventory/DeleteItems.test.tsx, src/lib/errors.test.ts
- TDD: required

## TASK-4: 문서
- Step: Phase 2
- REQ: REQ-18401
- AC: AC-18401.5
- Files: docs/ARCHITECTURE.md, docs/mockups/inv-item-delete/**
- Tests: src/lib/inventory/inventoryDocs.test.ts
- TDD: exempt
