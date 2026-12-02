# 설계: 통계 저장을 1MB 이하로 나눠 보내기 (stats-save-batch)

> 바탕: `specs/stats/design.md` 184줄('한 번에 200줄씩 나눠 보내고, 다 되면 `stats_coverage`에 덮은 기간 한 줄'). 바뀌는 곳은 `src/lib/storage/stats.ts`의 묶음 나누기 하나다.

## 1. `src/lib/storage/stats.ts`
```ts
const BATCH_ROWS = 200            // 그대로
const MAX_BATCH_BYTES = 1_000_000 // 한 요청에 든 줄들의 JSON 바이트 합 상한(AC-8701.1)

const UTF8 = new TextEncoder()
const sentBytes = (row: object): number => UTF8.encode(JSON.stringify(row)).length

// 차례대로 앞에서부터 채운다. 다음 줄을 더하면 BATCH_ROWS나 MAX_BATCH_BYTES를 넘을 때만 새 묶음.
// 줄 하나가 혼자 넘으면 그 줄만 든 묶음이다(빈 묶음은 만들지 않는다)
function batchesOf<T extends object>(rows: readonly T[]): T[][]

async function upsertInBatches(client, table, onConflict, rows) {
  for (const batch of batchesOf(rows)) { const { error } = await client.from(table).upsert(batch, { onConflict }); if (error) throw error }
}
async function deskInBatches(client, fn, rows) {
  for (const batch of batchesOf(rows)) await deskRpc(client, fn, { p_rows: batch })
}
```
- 재는 것은 그 길이 실제로 보내는 줄 객체다: 원장 길은 `{ month|day, partial, source, payload(, sections) }`, 데스크 길은 `source`를 뺀 줄. 요청 몸은 이 줄들의 JSON 배열이라 쉼표·대괄호만큼(줄 수 + 1바이트) 더 크지만 상한에 견주면 작아 무시한다
- `jsonbBytes`(표가 재는 jsonb 글자, 빈칸 있음)가 아니라 `JSON.stringify` 바이트로 잰다: 시간을 쓰는 것은 서버가 받는 글자 양이고, 표 한도 검사(`allChecked`)는 그대로 `jsonbBytes`다
- 덮은 기간 줄·실패 처리·`saved` 수·검사 차례는 바뀌지 않는다

## 2. 결정과 맞바꿈
- **1,000,000바이트**: 실제 자료에서 3.1 ~ 3.5MB 묶음이 8초에 걸렸다(늘 걸리지는 않음 → 한계 가까이). 약 1MB면 3배 넘게 여유가 있고, 2년 조각(날 줄 약 576개·평균 17KB)이 요청 약 11번(지금 3번)이 된다. 요청 한 번이 1 ~ 3초라 전체 시간은 거의 같다
- **줄 수 상한 200은 둔다**: 작은 줄(파일·의사랑·데스크 시험)의 지금 묶음과 시험이 그대로다
- **다시 보내기 없음**: 묶음이 작아지면 시간 제한에 걸릴 일이 거의 없다. 걸려도 지금처럼 [다시 저장]으로 다시 보낸다(upsert라 겹쳐 보내도 같다)

## 3. 위험
- 요청 수가 늘어 아주 느린 연결에서는 조금 더 걸린다 — 보내는 바이트 합은 같다
- 달 줄 하나가 1MB에 가까우면 그 줄 혼자도 느릴 수 있다. 실제 달 줄은 약 42KB가 가장 크다

## 4. 문서 줄
- 없음(바탕 design.md 184줄은 이 명세 머리에서 바뀐 것을 적었다)
