# 작업 분할: 재고에 비트 처방으로 나간 양 · 소모량

> 형식: `## TASK-n: 제목` 아래 `- Phase:`, `- REQ:`, `- AC:`, `- Files:`, `- Tests:`, `- TDD:`.
> 같은 Phase의 TASK끼리는 파일이 겹치지 않아 병렬이다. Phase 2는 Phase 1을 합친 뒤 시작한다. 시험 자료는 모두 지어낸 값이다(실제 환자 · 비트 자료를 시험에 넣지 않는다).
> 화면은 승인 시안(`docs/mockups/inv-bit-out/`)과 design.md §6 글 그대로. 폰 전용 모양은 만들지 않는다.
>
> | Phase | TASK | 하는 일 |
> |---|---|---|
> | 1 | TASK-1 | 공통 자리: 명령 표 qty 칸 · QTY_HELPER · 타입 |
> | 2 | TASK-2 | 도우미 0.28.0 (C#) |
> | 2 | TASK-3 | 웹 받기 · 저장 · SQL |
> | 2 | TASK-4 | 재고 화면 · 소모량 |
> | 3 | TASK-5 | 도우미 판이 나온 뒤 새 판 알림 파일 |
>
> 파일 겹침 없음(Phase 2): TASK-2 `helper/`와 `versions.ts`의 LATEST_HELPER 한 줄, TASK-3 `lib/bridge/client.ts` · `revenueResult.ts` · `lib/storage/revenue.ts` · `autoUpload.ts` · `lib/revenue/` · `lib/autoUpload/` · `supabase/`, TASK-4 `components/inventory/` · `lib/inventory/bitUse*` · `lib/storage/inventoryBit*` · `docs/mockups/inv-bit-out/`. TASK-4는 TASK-3의 SQL 함수 이름 · 모양(design.md §4)만 쓰고 시험에서는 supabase 부르기를 흉내 낸다

## TASK-1: 공통 자리
- Phase: 1
- REQ: REQ-17701, REQ-17702
- AC: AC-17701.5
- Files: src/lib/bridge/commands.json, src/lib/bridge/versions.ts, src/types/revenue.ts, src/types/bridge.ts, src/lib/bridge/invBitOutTable.test.ts, src/lib/bridge/revenueCall.test.ts
- Tests: src/lib/bridge/invBitOutTable.test.ts
- TDD: required

## TASK-2: 도우미 0.28.0
- Phase: 2
- REQ: REQ-17701
- AC: AC-17701.1, AC-17701.2, AC-17701.3, AC-17701.4
- Files: helper/**, src/lib/bridge/versions.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/protocol.test.ts
- Tests: helper/tests/revenue-qty.dotnet.test.ts, helper/tests/Precheck.Core.Tests/Revenue/RevenueQty.test.cs
- TDD: required

## TASK-3: 웹 받기 · 저장 · SQL
- Phase: 2
- REQ: REQ-17702, REQ-17703
- AC: AC-17702.1, AC-17702.2, AC-17702.3, AC-17702.4, AC-17702.5, AC-17702.6, AC-17703.1, AC-17703.2
- Files: src/lib/bridge/client.ts, src/lib/bridge/revenueResult.ts, src/lib/bridge/revenueQty.test.ts, src/lib/bridge/revenueResult.test.ts, src/lib/storage/revenue.ts, src/lib/storage/revenue.test.ts, src/lib/storage/autoUpload.ts, src/lib/storage/autoUpload.test.ts, src/lib/storage/autoUploadQty.test.ts, src/components/autoUpload/AutoUpload.tsx, src/components/autoUpload/AutoUpload.test.tsx, src/lib/revenue/**, src/lib/autoUpload/**, src/lib/demo/packs/stats/revenue.ts, supabase/migrations/20261221140000_inv_bit_out.sql, supabase/invBitOut.rls.test.ts
- Tests: src/lib/bridge/revenueQty.test.ts, src/lib/storage/autoUploadQty.test.ts, src/lib/revenue/qtyMark.test.ts, supabase/invBitOut.rls.test.ts
- TDD: required

## TASK-4: 재고 화면 · 소모량
- Phase: 2
- REQ: REQ-17703, REQ-17704, REQ-17705
- AC: AC-17703.3, AC-17703.4, AC-17704.1, AC-17704.2, AC-17704.3, AC-17704.4, AC-17704.5, AC-17704.6, AC-17705.1, AC-17705.2, AC-17705.3, AC-17705.4, AC-17705.5, AC-17705.6, AC-17705.7
- Files: src/components/inventory/**, src/lib/inventory/bitUse.ts, src/lib/inventory/bitUse.test.ts, src/lib/storage/inventoryBit.ts, src/lib/storage/inventoryBit.test.ts, src/lib/demo/packs/office/inventoryRpc.ts, src/lib/demo/packs/office/inventoryBit.test.ts, src/lib/demo/walk.test.data.ts, docs/mockups/inv-bit-out/**
- Tests: src/lib/inventory/bitUse.test.ts, src/lib/storage/inventoryBit.test.ts, src/components/inventory/UseTool.test.tsx, src/components/inventory/bitOut.test.tsx, src/lib/demo/packs/office/inventoryBit.test.ts
- TDD: required

## TASK-5: 새 판 알림 파일
- Phase: 3
- REQ: REQ-17701
- AC: AC-17701.1
- Files: public/helper-update/latest.json
- Tests: helper/tests/build.test.ts
- TDD: exempt — 릴리스가 서명한 파일을 그대로 옮긴다. 새 로직이 없다
