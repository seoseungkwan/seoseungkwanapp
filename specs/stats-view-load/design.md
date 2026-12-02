# 설계: 통계 '지금 보는 기간' — 오래된 기간·걸친 기간은 그 앞뒤만 읽기 (stats-view-load)

> 바탕: `specs/stats-load-range/design.md`. 순수 모듈 `loadPlan.ts`의 계획만 좁히고, 화면은 세 곳만 바뀐다. 저장 모양·Worker·도우미·서버는 그대로다.

## 1. `src/components/stats/loadPlan.ts`
```ts
export type LoadPlan = { span: LoadSpan; whole: DateRange; parts: LoadPart[]; keepAt: number; past: boolean }

const PAST_PART_MONTHS = 21 // 지난 기간 조각. read = 31 + 21달(641일 이하) + 석 달(92일 이하) ≤ 764일
const WATCH_MONTHS = 3      // dropoff가 지켜보는 석 달(partSave watched와 같다)

export function planLoad(today, range, span): LoadPlan {
  const normal = normalPlan(today, range, span)            // 지금 규칙 그대로(past: false)
  return span === 'view' && isPastView(today, range, normal) ? pastPlan(today, range) : normal
}

// AC-8901.1: 조각 둘 이상 · current.to 달 말일 < 오늘 · (가) current.to < parts[0].save.from 이고 keepLevel(past) ≥ keepLevel(normal)
//            또는 (나) normal keepAt read가 지금 보는 범위를 못 담고 past keepAt read는 담음
function isPastView(today, range, normal): boolean   // 안에서 pastPlan(today, range)을 만들어 견준다
// 담는 정도: keepAt read가 range.previous.from ~ range.current.to(sectionsJob이 견주는 범위)를 담으면 2, 지금 보는 범위만 담으면 1, 아니면 0(holds와 같이 끝은 오늘까지)
function keepLevel(today, range, plan): 0 | 1 | 2

function pastPlan(today, range): LoadPlan {
  const whole = { from: range.load.from, to: lastOf(monthOf(range.current.to)) }
  const readEnd = (saveTo: string) => earlier(lastOf(addMonths(monthOf(saveTo), WATCH_MONTHS)), today)
  const single = diffDays(whole.from, readEnd(whole.to)) + 1 <= MAX_READ_DAYS
  const parts = single ? [{ save: whole, read: { from: whole.from, to: readEnd(whole.to) } }] : pastParts(whole, readEnd)
  return { span: 'view', whole, parts, keepAt: keepIndex(today, range, parts), past: true }
}
// pastParts: whole 끝 달부터 21달씩 새것부터. read 첫날 = 가장 옛 조각이면 save 첫날, 아니면 save 첫날 − NEIGHBOR_DAYS(31)
```
- read 끝 = save 끝 달 + 석 달 말일: `partSave`의 `watched`(그 달 + 석 달 말일 ≤ read 끝)가 save 안의 모든 달에 맞아 dropoff가 남는다. 30일 창(after30·once)도 다 담는다
- `loadHint`: 조각 둘 이상의 글 `의 환자·처방·매출을 2년씩 ${n}번에 나눠 읽어요.`에서 `plan.past`면 `2년씩 `을 뺀다(사용자 "시안 없이 진행")
- `splitParts`·`keepIndex`·`partSave`·`timeText`·`stoppedText`·`progressText`·`doneText`는 바뀌지 않는다(whole·parts를 그대로 쓴다)

## 2. `src/components/stats/StatsScreen.tsx`
- `readParts`: `if (i === 0 && !plan.past) setReport(...)` — 지난 기간 계획은 보고 문장을 건드리지 않는다
- `readParts` 끝: `setRun({ plan, … })`는 `!plan.past || 멈춤`일 때만(지난 기간 계획은 끝난 상자를 그리지 않는다. 멈춤 상자는 그대로)
- 확인 필요 상자: `Incomplete`(bit)에 `past: boolean`을 싣고(`setIncomplete({ kind: 'bit', checks, past: plan.past })`) `IncompleteCard`가 past면 `처방별 신환·재진은 방금 불러온 숫자예요.`, 아니면 지금 글
- 매출은 지금처럼 `syncRevenue(plan.whole, closeToday)`(좁힌 whole). `closeToday`는 첫 조각에 가지만 지난 기간 read 끝은 오늘보다 앞이라(오늘에 잘린 경우 빼고) Worker의 끝난 마지막 날이 read 끝이 되어 값에 영향이 없다

## 3. 결정과 맞바꿈
- **(가) 오래된 기간**: 지금 계획에서도 그 기간의 모든 달은 옛 조각이라 after30이 null이다 → 좁혀도 잃는 after30이 없다. dropoff는 read 끝을 석 달 뒤로 두어 지금 계획보다 더 남는다(지금 계획은 조각 경계 앞 두 달을 잃는다). 다만 Worker 메모리에 남는 조각(keepAt)이 담는 범위는 지금 계획이 더 넓을 수 있다(해 고르기는 지난 기간 계획에서 늘 21달 조각 둘로 나뉘어 바로 전 해 + 그 해 24달을 못 담는다. 직접 날짜도 바로 전 기간이 지난 기간 계획 keepAt read 앞에서 시작할 수 있다). 그래서 담는 정도가 지금 계획보다 낮으면 지금 계획을 쓴다 — 좁혀 읽기 때문에 지금 보이는 칸이 사라지지 않게(2026-12-02 최종 검토)
- **(나) 걸친 기간**: 지금 계획은 어느 조각도 그 기간을 다 담지 못해 비트 전용 칸(원장님별·환자 구성·시간대·원장님별 진료)이 다 읽어도 안 보인다. 좁혀서 지난 기간 계획의 keepAt 조각이 그 기간을 다 담을 때만 바꾼다(그러면 보인다). 대신 그 기간 가운데 가장 새 조각 첫날 뒤 달의 after30이 null로 저장된다(지금 계획이면 숫자). 자동 올리기는 after30을 보지 않아 다시 채우지 않는다(`lib/autoUpload/plan.ts` todoMonths). '최근 2년'(또는 그 달을 지금 계획으로 읽는 기간) 불러오기로만 다시 숫자가 된다 → 사용자에게 알린다. 담지 못하는 긴 직접 날짜는 지금 계획 그대로다
- **21달 조각**: 24달이면 read가 31 + 731 + 92 = 854일로 800일을 넘는다
- **끝난 상자 없음**: 지난 기간 계획의 끝난 상자 글('…부터 어느 달·해든 볼 수 있어요')이 사실과 달라지고 새 글을 만들지 않으려고, 조각 하나일 때처럼 그리지 않는다
- **보고 문장**: 보고 숫자는 read 끝날 기준이라 지난 기간 읽기에서는 쓰지 않는다

## 4. 위험
- (나)의 after30 null 덮기(3절). 오래된 달은 지금도 같은 결정(stats-load-range design 169줄)
- 조건이 셋이라 헷갈릴 수 있다 → 시험이 예마다(가·나·지금 그대로) 묶는다

## 5. 문서 줄
- 없음

## 6. 기본값
- 새 화면 글은 둘이다. AC-8902.3 한 줄(지금 글에서 '과 보고 문장'을 뺀 것)과 AC-8901.6 나눠 읽는 지난 기간 안내 줄(지금 글에서 '2년씩 '을 뺀 것). 둘 다 사용자 "시안 없이 진행"(2026-12-02)
