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
  // every = 모든 병원을 물음(병원마다 한 줄) · heard = 오타를 고쳐 읽은 말
  | { kind: 'ask'; hospitals: AskHospital[]; range: DateRange; metrics: Metric[]; every?: true; heard?: Heard[] }
  | { kind: 'say'; text: string }
export type Heard = { from: string; to: string }   // from이 빈 글 = 글 전체를 한/영으로 바꿔 읽음
export type DayTotals = { day: string; partial: boolean; totals: Totals }
/** stats · sales는 묻지 않았으면 null */
export type NumberRows = { stats: { days: DayTotals[]; covered: DateRange[] } | null; sales: RevenueDayRow[] | null }
```

## 3. 질문 읽기 (`read.ts`, 순수 함수)
`readNumbers(question, { today, hospitals }): NumberAsk | null`
1. 글을 NFKC로 고르고 흔한 오타를 바로잡은 뒤(받침 ㅅ → ㅆ, ㅔ/ㅐ 몇 낱말) 날짜 말(`days.ts`) → 묻는 말 · 무엇 차례로 찾아 같은 길이의 `|`로 가린다(붙여 쓴 글에서 낱말 자리를 잃지 않게). 긴 말부터 찾는다(`90일초진`이 `초진`보다, `지난주 금요일`이 `지난주`보다 먼저).
2. 남은 한글 · 숫자 · 영문 덩어리에서 군말(토씨 · 어미 · `총` · `좀` · `하루` …)을 빼고, 병원 이름에 든 말을 뺀 것이 '못 알아들은 말'이다. 군말은 덩어리가 통째로 맞을 때만 뺀다. 낱말 속 일부를 지우지 않는다(`온도` · `한의` · `수납`).
3. 정하기(위에서부터):
   - 무엇도 없고 (병원 + 날짜)도 아니면 null.
   - 신환 · 초진 · 재진 · 내원을 `얼마`로만 물었으면(진료비 질문) null.
   - 남은 말이 있으면 → 날짜가 있고, 세어 달라는 말(`몇 명` · `환자 수` · `얼마나 왔`, 지난 일이면 `몇 번` · `몇 개`도)이 있거나 매출이거나 무엇에 통계 말(`시간대별` · `율` · `추이`)이 붙었고, 남은 말이 세 덩어리 이하이고, 메뉴얼을 묻는 말이 없을 때만 못 한다고 말한다. 그 밖은 null. 메뉴얼을 묻는 말은 정해 둔 말(`까지` · `어떻게` · `방법` · `규정` · `되` · `해야` · `세요`…)이거나 지난 일이 아닌 `요` · `까`로 끝난 말(`들어가요`)이고, `예약` · `취소` · `서류` · `당직` · `근무` · `직원`은 지난 일이 아닐 때만이다.
   - 움직임 말(`왔` · `했` · `인가요`)만 있고 세어 달라는 말이 없으면 null.
   - 날짜가 없으면 → 지난 일을 물은 글(`왔` · `였` · `했` · `봤` · `나왔`)이거나 병원 이름과 `몇 명`을 적었거나 매출이면 언제인지 되묻고, 아니면 null. 요일만 적은 것(`토요일 환자 몇 명`)은 날짜가 아니다.
   - 날짜가 틀렸으면 그 글. 병원이 없거나 열 곳을 넘으면 어느 병원인지 되묻는다. 나머지는 답한다.
4. 병원 이름: 남은 덩어리(토씨를 뗀 것까지)가 이름의 두 글자 이상 조각이거나 조각을 이은 말(`물금바른`)이면 그 병원의 점수다. 이름 조각에 진료 말이 붙었으면(`참좋은재활`) 진료 말도 그 이름에 있어야 하고, 진료 말을 뺀 것이 이름 조각이어야 한다. 가장 높은 점수의 병원들이고, 등록된 이름을 통째로 적었으면 그 글자만으로 맞은 다른 병원은 뺀다. 이름이 이름 속에 들면 긴 쪽을 적은 것으로 본다. 진료과는 이름이 맞은 병원 가운데서만 가른다. 물은 병원의 진료과가 하나뿐이고 그것을 적었으면(`정형외과 12월 3일 환자`) 군말이다. `우리` · `내` 병원은 자기 병원이다.
5. 날짜 셈은 `lib/analytics/dates.ts`만 쓴다(한 주는 월요일부터).
6. 모든 병원: `각 병원` · `병원별` · `병원마다` 같은 말이 있고 병원 이름은 없으며 관리자(id가 null이 아닌 병원이 있음)면 목록 전부다(서른 곳까지). 그 밖에는 못 알아들은 말로 둔다.
7. 오타(`typos.ts`, 순수 함수): 그대로 읽은 결과가 null이거나 못 한다는 글이고 못 알아들은 말이 있을 때만 돈다.
   - 못 알아들은 말 속에서 아는 말과 글자 수가 같고 자모 하나만 다른(끼움 · 빠짐 · 바뀜 하나) 자리를 찾는다. 두 글자 이상이고 긴 것부터다. 같은 길이에 맞는 말이 둘이면 그 말은 두지 않는다. 바꾸고 다시 읽기를 세 번까지 한다.
   - 아는 말 = 날짜 · 무엇 · 묻는 말 · 병원 묶음 말 + 물을 수 있는 병원 이름(진료과 · 병원 글자를 뺀 이름의 세 글자 이상 조각. 두 글자는 `나이` · `사이`와 `하이튼튼`의 `하이`처럼 다른 말과 겹쳐 보지 않는다). 아는 말 목록(`KNOWN`)은 `typos.ts` 한 곳에 두고 시험도 그 목록 그대로로 본다. 뜻이 있는 다른 말 목록(`REAL`: 언제 · 매일 · 전일 · 이날 · 별원 · 개원 · 신관 · 환아 · 오진 · 대진 …)은 바꾸지 않는다.
   - 한글이 하나도 없는 글은 글 전체를, 섞인 글은 영문만으로 된 못 알아들은 말을 두벌식 자판으로 바꿔 본다. 모두 온전한 글자가 될 때만이다.
   - 바꿔 읽은 결과가 `ask`일 때만 쓰고 `heard`에 바꾼 말을 남긴다. 아니면 처음 결과 그대로다.

## 4. 숫자 읽기 (`src/lib/storage/mediaiNumbers.ts`)
- `loadNumbers(ask, deps?): Promise<Map<AskHospital, NumberRows>>`. 실패는 `MediaiError('E-MEDIAI-NUMBERS')` 하나, 원래 오류는 버린다.
- 원장(id null): `stats_days`에서 `day, partial, totals:payload->totals`, `readCoverage`, `sales_days`는 `createRevenueStore(client).loadDays`. 1,000줄씩 끝까지.
- 관리자: `readAdminRows(kind, ids, from, to)` 셋(기간 400일까지라 366일 한도 안, 병원 30곳씩).
- `totals`는 0 이상 정수 다섯 칸(`first90`은 없어도 됨)만 받는다. 매출 줄은 관리자 답의 뱀 이름 칸을 `RevenueDayRow`로 바꾼다(의원 비교가 쓰는 바꾸기 함수가 있으면 그것을 쓴다).

## 5. 답 글 (`tell.ts`, 순수 함수)
`tellNumbers(ask, rows, today): string` — 줄 바꿈으로 이은 글. 숫자는 세 자리 쉼표. 병원이 여럿이면 빈 줄로 나눈다. 글은 requirements.md '화면 글자' 그대로다. `every`면 첫 줄에 날짜, 병원마다 한 줄이다. `heard`가 있으면 맨 끝 줄에 적는다.

## 6. 화면 (`useAsk.ts` · `AskView.tsx` · `MediaiScreen.tsx` · `page.tsx`)
- `page.tsx`가 자기 병원 이름(`me.hospital?.name`)을 넘긴다. 관리자면 `useAsk`가 `listViewHospitals()`를 화면을 열 때 한 번 읽고, 실패했으면 숫자를 물을 때 한 번 더 읽는다(그래도 실패면 실패 글).
- `useHiddenTabs()`에 `/stats`가 있으면 볼 수 없다는 글이다.
- `Talk`에 `found: string | null` 한 칸을 더한다. 숫자 답이면 `통계에 저장된 숫자`이고, 답 아래 '찾은 곳' 줄에 보인다. `step`은 `answer`(답) · `ask`(정해 둔 글) · `failed`, 원문 칸은 `blank`, `id`는 null.
- 개인정보 모양 검사 다음, 서버로 보내기 전에 읽는다. 자주 묻는 것(top)은 읽지 않는다.
