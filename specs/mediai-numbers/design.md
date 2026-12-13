# 설계: MediAi에서 병원 숫자 묻기 (mediai-numbers)

## 1. 한눈에
```
질문 ─ useAsk(브라우저) ─ readNumbers(질문, 오늘, 병원들) ─┬ null ─────────→ 지금 그대로(AI 컴퓨터로)
                                                       ├ { kind: 'say' } → 정해 둔 글
                                                       └ { kind: 'ask' } → loadNumbers(RLS · admin_rows) → tellNumbers → 답 글
```
- AI를 부르지 않는다. 질문 글은 브라우저 밖으로 나가지 않고, 나가는 것은 날짜 둘과 병원 id뿐이다(ADR-004 · ADR-047 그대로, 새 서버 경로 없음).
- 새 ADR은 없다. ADR-079에 한 줄(숫자 묻기는 AI가 아니라 브라우저 코드가 저장된 집계로 답한다)을 더한다.

## 2. 모양 (`src/lib/mediai/numbers/types.ts`)
```ts
export type Metric = 'visits' | 'new' | 'first90' | 'returning' | 'revenue'
export type AskHospital = { id: string | null; name: string; mine: boolean }   // 원장은 자기 병원 하나(id null = RLS로 읽음)
export type NumberAsk =
  | { kind: 'ask'; hospitals: AskHospital[]; range: DateRange; metrics: Metric[] }
  | { kind: 'say'; text: string }
export type DayTotals = { day: string; partial: boolean; totals: Totals }
/** stats · sales는 묻지 않았으면 null */
export type NumberRows = { stats: { days: DayTotals[]; covered: DateRange[] } | null; sales: RevenueDayRow[] | null }
```

## 3. 질문 읽기 (`read.ts`, 순수 함수)
`readNumbers(question, { today, hospitals }): NumberAsk | null`
1. 글을 NFKC로 고르고 날짜 말 → 병원 이름 → 무엇 → 묻는 말 · 군말 차례로 찾아 빈칸으로 바꾼다. 긴 말부터 찾는다(`90일초진`이 `초진`보다, `지난주 금요일`이 `지난주`보다 먼저).
2. 남은 한글 · 숫자 · 영문 덩어리가 '못 알아들은 말'이다.
3. 정하기(위에서부터):
   - 무엇도 없고 (병원 + 날짜)도 아니면 null.
   - 남은 말이 없고 날짜가 있으면 → 답한다. 요일만 적은 것(`토요일 환자 몇 명`)은 날짜가 아니다.
   - 남은 말이 없고 날짜가 없으면 → 지난 일을 물은 글(`왔` · `였` · `했` · `봤` · `나왔`)이거나 매출이면 언제인지 되묻고, 아니면 null.
   - 남은 말이 있으면 → 날짜가 있고, 무엇에 맞는 묻는 말(사람 수면 `몇` · `수` · `왔` 꼴, 매출이면 `얼마` · `매출`)이 있고, 남은 말이 두 덩어리 이하이고, 메뉴얼을 묻는 말(`까지` · `어떻게` · `방법` · `규정` · `예약` · `받` · `되나` · `해야` · `주세요`…)이 없을 때만 못 한다고 말한다. 그 밖은 null.
4. 병원 이름: 이름을 빈칸과 종류 말(`정형외과` · `신경외과` · `재활의학과` · `통증의학과` · `내과` · `외과` · `한방병원` · `한의원` · `병원` · `의원` · `클리닉`)로 쪼갠 두 글자 이상 조각이 질문에 든 수로 점수를 매긴다. 가장 높은 점수의 병원들이다. 종류 말은 군말로 지운다. `우리` · `내` 병원은 자기 병원이다.
5. 날짜 셈은 `lib/analytics/dates.ts`만 쓴다(한 주는 월요일부터).

## 4. 숫자 읽기 (`src/lib/storage/mediaiNumbers.ts`)
- `loadNumbers(ask, deps?): Promise<Map<AskHospital, NumberRows>>`. 실패는 `StorageError('E-STATS-READ-FAILED')` 하나, 원래 오류는 버린다.
- 원장(id null): `stats_days`에서 `day, partial, totals:payload->totals`, `readCoverage`, `sales_days`는 `createRevenueStore(client).loadDays`. 1,000줄씩 끝까지.
- 관리자: `readAdminRows(kind, ids, from, to)` 셋(기간 400일까지라 366일 한도 안, 병원 30곳씩).
- `totals`는 0 이상 정수 다섯 칸(`first90`은 없어도 됨)만 받는다. 매출 줄은 관리자 답의 뱀 이름 칸을 `RevenueDayRow`로 바꾼다(의원 비교가 쓰는 바꾸기 함수가 있으면 그것을 쓴다).

## 5. 답 글 (`tell.ts`, 순수 함수)
`tellNumbers(ask, rows, today): string` — 줄 바꿈으로 이은 글. 숫자는 세 자리 쉼표. 병원이 여럿이면 빈 줄로 나눈다. 글은 requirements.md '화면 글자' 그대로다.

## 6. 화면 (`useAsk.ts` · `AskView.tsx` · `MediaiScreen.tsx` · `page.tsx`)
- `page.tsx`가 자기 병원 이름(`me.hospital?.name`)을 넘긴다. 관리자면 `useAsk`가 `listViewHospitals()`를 화면을 열 때 한 번 읽고, 실패했으면 숫자를 물을 때 한 번 더 읽는다(그래도 실패면 실패 글).
- `useHiddenTabs()`에 `/stats`가 있으면 볼 수 없다는 글이다.
- `Talk`에 `found: string | null` 한 칸을 더한다. 숫자 답이면 `통계에 저장된 숫자`이고, 답 아래 '찾은 곳' 줄에 보인다. `step`은 `answer`(답) · `ask`(정해 둔 글) · `failed`, 원문 칸은 `blank`, `id`는 null.
- 개인정보 모양 검사 다음, 서버로 보내기 전에 읽는다. 자주 묻는 것(top)은 읽지 않는다.
