# 설계: 환자 탭 예정 인원 · 정기 주사 정하기

## 구성 요소

### 1. 값과 규칙 — `src/lib/patients/injections.ts` [환자 자료 구역]
- `InjectionItem { id, enabled, label, codes: {code, name}[], words[], times, gapDays, months }`, `INJECTION_DEFAULTS`
- 한도: 주사 10 · 코드 20 · 이름(words) 10(두 글자 이상) · 글자 20(코드 이름은 60) · 횟수 1~10 · 간격 1~60 · 달 1~24. 코드 `/^[0-9A-Z_-]{1,20}$/`, id `/^[a-z0-9-]{1,40}$/`
- 저장 모양 `{ v: 1, items: InjectionItem[] }`
- `readInjections(json | null): InjectionItem[] | null`(null 줄 → 기본값, 틀림 → null) · `checkInjections(items): { ok: true, items } | { ok: false, at, text }` · `rulesOf(items): RecallRule[]` · `wordsOf(items): ChartWords`(켠 것만)

### 2. 차트 낱말 — `followup.ts` · `nextOrder.ts`
- `ChartWords = { inject: RegExp | null, names: RegExp[], rounds: { re, times, gapDays }[] }`, `CHART_WORDS_DEFAULT`(inject null, 지금의 아라간 · 3 · 7)
- 낱말 글자 사이 빈칸은 있어도 된다. 영어로 시작하거나 끝나는 낱말은 다른 영어 글자에 붙으면 아니다. 앞뒤 가까이에 검사 · 수치 · 낮음 · 약 · 처방 · 복용 · 숫자(12.3) 같은 말이 있으면 아니다(적힌 날짜는 F/U로 읽는다). 쉼표 · 빗금 · 괄호 너머의 말, '약 2주 뒤', 2.5cc 같은 양은 보지 않는다('2주뒤 콘쥬란, 약 처방'은 주사다)
- 이름만으로 그날 놓은 기록이 되는 것은 이름과 놓았다는 말(시행 · 함 · 투여 …)뿐인 줄이다. 그 기록과 새 날짜는 같은 주사의 예정만 끝낸다(비타민D가 아라간 예정을 지우지 않는다). 때만 적은 글('12월 말 비타민D')과 저절로 센 다음 회차도 같다
- 연골주사 이름(아라간 · 아르간)이 있으면 원본이 함께 읽던 artrogen도 회차로 읽는다
- 92일로 다시 만든 명단에서 처음 화면에 보일 줄이 없는 분은 최근 30일만으로 본 날짜 미정을 더한다(보이던 분이 사라지지 않게)
- `aragan(visitDate, lines, rounds?)`: 여럿이면 가장 이른 날. 근거 글 `OO 1차 → 1주뒤 2차주사 (자동)`(7로 나누어지면 주, 아니면 일)
- `visitKind(v, words?)`: `FuNext`의 선택 칸 `visit`이 있으면 그것. `nextOrder.ts` 안쪽에서는 낱말을 빠뜨릴 수 없게 하고(필수 인자 또는 한 번에 묶은 함수), 밖으로 내는 함수만 기본값을 둔다
- `visitOfRow`(jobs.ts)가 `visit`을 채워 고르기 · 복사 글이 같은 종류를 본다

### 3. 이어 읽기 — `recall.ts` · `workers/patients/plan.ts`
- `RecallHistory.asked?: { codes: string[]; from: string }` — 다 읽은 코드와 처음 읽은 날. 없으면 `['A49','A32']`와 `history.from`. `mergeRecall`이 그 조각들을 다 합친 뒤 채운다. 도우미는 contact 안쪽을 보지 않아 새 판이 필요 없다
- `recallPlan`: 규칙의 코드가 `asked.codes`에 다 없거나 `asked.from`이 처음 읽을 달보다 뒤면 처음부터
- `pastPiece(today, k)` = [오늘−29−31k, 오늘−30−31(k−1)], k는 1부터. `PAST_FOLLOWUP = 2`(92일)

### 4. 세기 — `src/lib/patients/expect.ts`
- `nextOrder.ts`가 환자마다 온 날 차례로 '그날 뒤 남은 예정'을 내는 함수를 하나 더 낸다. 남은 확실한 예정 X가 `온 날 < X ≤ 다음 온 날`이면 X에 한 번 센다(차트번호와 날짜마다 하나, 주사 → 진료 → 치료)
- 적은 날이 `min(X, 오늘) − 91`보다 앞이면 세지 않는다
- 달로 묻는다. 오늘 뒤의 날은 [오늘−91, 오늘] 내원으로(F/U 명단과 같은 자료), 오늘과 앞의 날은 [그 달 1일−91, min(말일, 오늘)] 내원으로 센다. 그래서 같은 날은 늘 같은 수다

### 5. Worker 메시지 (`src/types/patients.ts`)
- `plan`에 `injections?: { ok: true, items } | { ok: false, code }`, 답에 `past: PatientsRange[]`
- `{ type: 'past', from, to, id? , code? }` → `{ type: 'past', from, to, ok, code? }`. 조각은 F/U와 같은 `contact.targets { kind: 'followup' }`이고 새 읽기(plan · reload)에서 비운다
- `{ type: 'expect', ask, months: string[] }` → `{ type: 'expected', ask, ok: true, today, months: { month, days: DayExpect[] }[], need: PatientsRange[] } | { …, ok: false, code }`. `DayExpect = { day, visit, inject, therapy, due }`(모두 0인 날은 뺀다). 환자 값은 없다
- F/U 지난 조각 둘이 다 오면 Worker가 명단을 다시 만들어 `views`를 또 보낸다(`followup.full = true`). 그 전에는 `pruneMarks`에 F/U 보기 모양을 넘기지 않는다

### 6. 저장 — 표 `injection_settings`
- `supabase/migrations/20261214500000_injection_settings.sql`. `revisit_settings`와 같은 모양: 병원마다 한 줄, `items jsonb`(`{v:1, items:[…]}`, 65,536바이트까지, check는 `is true`), RLS, 권한 모두 거둔 뒤 읽기와 `items` 넣기 · 고치기만, 정책은 원장 내 병원 셋 + 데스크 읽기 하나 + '보는 중에는 그 의원만 · 쓰기 없음'. `hospitals` 외래 키는 on delete cascade
- `src/lib/storage/injectionSettings.ts`(읽기 · 저장), `src/components/patients/useInjectionSettings.ts`. ADR-088

### 7. 화면
- `PlanCountTool.tsx`(예정 인원) · `planCount.ts`(날짜 셈: 쪽 · 따라가기 · 쉬는 날 · 견줄 줄) · `InjectionPanel.tsx`(정기 주사 정하기) · `InjectionCodeFinder.tsx`
- `usePatientsWorker`가 `past`와 `expect`를 맡는다: `expect(months)` → 모자란 조각(`need`)을 차례로 읽고 다시 묻는다. 같은 조각은 두 번 읽지 않는다. F/U 뒤 읽기와 한 줄로 선다
- 공휴일 이름은 `src/lib/analytics/holidays.ts`에 `HOLIDAY_NAMES`(날짜 → 이름)를 더한다. `HOLIDAYS`는 그대로다
- 화면이 물을 수 있는 달: 오늘에서 36달 앞부터 12달 뒤까지. 그 밖으로는 ◀ ▶가 꺼진다

## 기본값 (시안에 없는 글)
- 읽는 중: `비트에서 지난 기록을 읽는 중이에요 2/5` · 숫자 자리는 `–`
- 못 읽음: `이 기간을 다 읽지 못했어요.` + `오류 번호 E-…` + [다시 읽기]
- F/U 명단 위: 읽는 중 `31일 넘게 전에 잡은 예정을 더 읽고 있어요.` / 실패 `31일 넘게 전에 잡은 예정을 못 읽었어요. 명단에서 몇 분이 빠질 수 있어요.` + `오류 번호 E-…` + [다시 읽기]
- 달력의 앞뒤 달 칸: 그 달을 읽었을 때만 수를 보인다
- 코드 찾기: 찾는 중 `찾는 중이에요` · 없음 `비트에 없는 코드예요.` · 못 물음 `비트에 물어보지 못했어요. 코드를 알면 그대로 넣어 주세요.` + [그대로 넣기]
- 못 읽은 설정으로 [정기 주사 정하기]를 열면 칸 대신 오류 카드

## 데이터 흐름
설정 읽기(Supabase) → `plan`에 실음 → 최근 30일 F/U → 정기 주사 → `views` → (뒤에서) 지난 조각 둘 → `views` 다시. 예정 인원은 `expect` → `need` 읽기 → `expected`. 환자 자료는 Worker 밖으로 나가지 않고 화면에는 날마다의 수만, 서버에는 설정만 간다

## 결정과 트레이드오프
- 처음 여는 속도(30일, 2026-11-07 사용자 결정)를 지키면서 멀리 잡은 예정을 채운다. 대신 비트를 두 번 더 읽는다
- 달로 물어 같은 날이 화면마다 다른 수로 보이지 않게 한다. 대신 한 날만 볼 때도 그 달치를 읽는다
- 코드를 바꾸면 처음부터 다시 읽는다. 옛 기록에 새 코드가 없어 이어 읽으면 오래전에 맞은 분이 빠진다
- 설정을 못 읽으면 정기 주사를 멈춘다. 기본 코드로 읽으면 다른 병원 코드의 기록이 PC에서 지워진다
- 차트 낱말은 정한 이름만 더한다. 원본에 있던 주사 낱말은 끄지 않는다

## 위험
- 지난 달 비교는 조각 다섯쯤을 더 읽어 몇십 초 걸릴 수 있다. 읽는 중을 보이고 먼저 된 쪽을 먼저 그린다
- 지난 날의 수는 지금 차트로 센다. 나중에 고쳐 적은 차트는 고친 대로 세어진다
