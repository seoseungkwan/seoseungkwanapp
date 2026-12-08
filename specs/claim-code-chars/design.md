# 설계: 청구 처방 코드 느낌표 받기 (claim-code-chars)

> 요구사항: `requirements.md` REQ-10201~10204. 화면은 바뀌지 않는다(설정 저장 오류 글 한 줄만 바뀜 — 글자는 AC-10203.1 그대로). 시안 없음.

## 1. 도우미 처방 목록 (`helper/src/Precheck.Core/Claim/CatalogRead.cs`, REQ-10201)

- `ValidCode`: 받는 기호에 `!`를 더한다 — `" ._+-*(),/!"`. 나머지 검사(40자 · 앞뒤 공백 · 막힌 이름 셋 · `empty` 인자)는 그대로.
- `Prescriptions`:
  - 줄마다 `!ValidCode(code,false) || !ValidCode(standard,true) || !ValidName(name)`이면 **`continue`**(던지지 않음).
  - 겹침: `seen`에 같은 코드(OrdinalIgnoreCase)가 있고 정의(코드 글자 · 이름 · 표준코드 · 종류)가 다르면 그 코드를 `ambiguous` 모음(OrdinalIgnoreCase)에 넣고 `continue`. 정의가 같으면 지금처럼 `continue`.
  - 한도: 지금처럼 `rows.Count >= MaximumPrescriptions`면 던진다(바른 코드 기준, 겹친 코드를 빼기 전 센다 — 지금 순서 그대로).
  - 끝에서 `rows.RemoveAll(r => ambiguous.Contains(r.Code))` 뒤 0개면 던진다(빈 목록). 남은 차례는 처음 나온 차례 그대로.
- `La`:
  - `!LaCodeShape.IsMatch(code) || !ValidLaName(name)`이면 `continue`. `seen.Add(code)`는 지금처럼 모양 검사 **앞**에 둔다(코드마다 첫 줄만 보는 원본 규칙 — 첫 줄이 틀리면 그 코드는 빠진다).
  - '지금 유효' 칸을 `Convert.ToBoolean`으로 못 읽으면(`FormatException`·`InvalidCastException`) 그 줄 `continue`.
  - 한도 `MaximumLa` 넘음은 지금처럼 던진다.
- 건너뛴 코드는 웹에서 '오늘 유효한 병원 목록에 없는 코드'와 같게 다뤄진다(지금도 유효 기간이 끝난 코드는 목록에 없다). 정의를 고르지 않으므로 잘못된 약 · 시술로 보는 일은 없다. 건너뛴 수는 세지도 보내지도 않는다(답 모양 그대로, `ClaimMonthPayload.Version` 그대로).

## 2. 멈춘 단계 기록 (REQ-10202)

- `BitErrors.cs` `BitException`: `public string? Step { get; }`과 생성자 `BitException(string code, string? step)`을 더한다. 기존 `BitException(string code)`는 `Step = null`.
- `ClaimSteps`(새 정적 클래스, `Precheck.Core.Claim` — `ClaimMonthPayload.cs` 안): 상수 `Gate="gate"`, `Screens="screens"`, `History="history"`, `Trend="trend"`, `Catalog="catalog"`, `La="la"`, `Doctors="doctors"`와 `IsStep(string?)`.
- `ClaimMonthPayload.Build`: 단계마다 `T Step<T>(string step, Func<T> read)`로 감싼다 — 안에서 `BitException e`가 나오고 `e.Step == null`이면 `throw new BitException(e.Code, step)`, 이미 단계가 있으면 그대로 다시 던진다. 다른 예외는 건드리지 않는다. 묶는 범위:
  - `gate`: `HospitalGate.Open(services)`
  - `screens`: `services.Screens` 없음(ExportFailed) · `StatsMenu.Parse(screens.ReadMenu)` · `login.Ensure` · `StatsAccess.Check`(지금의 `login.Forget()` 뒤 다시 던지기 그대로) · 표 셋 읽기
  - `history` · `trend` · `catalog` · `la` · `doctors`: 각 읽기 한 줄
- `Dispatcher`: 생성자에 세 번째 인자 `Action<string?, string?, string?>? stepLog = null`. `catch (HelperException e)`에서 `failed = e.Code; step = (e as BitException)?.Step;`. 답 보내기(`Reply`)는 지금과 같은 오류 번호 하나. 기록은 `step != null && stepLog != null`이면 `stepLog(name, code, step)`, 아니면 지금처럼 `log?.Invoke(name, code)`(둘 중 하나만 — 한 번만 적힌다).
- `LogLine.Format(at, cmd, code, step)` 겹이름: `step == null`이면 지금 세 칸 줄, 아니면 `… {ClaimSteps.IsStep(step) ? step : "invalid"}`를 덧붙인다. 지금 `Format(at, cmd, code)`는 그대로 둔다.
- `DiagnosticLog.WriteStep(cmd, code, step)`: `Write`와 같은 파일 · 잠금 · 실패 무시, 줄만 `LogLine.Format(now, cmd, code, step)`.
- `Program.cs`: `new Dispatcher(table, log.Write, log.WriteStep)`. 다른 길(`MessageLoop`·`InputParts`의 `log.Write`)은 그대로.
- 시험 `helper/tests/revisit-helper.dotnet.test.ts` AC-9713.5의 Program.cs 글 확인을 `new Dispatcher(table, log.Write, log.WriteStep)`로 바꾼다(기록 줄은 여전히 이름 · 번호 · 정해 둔 단계뿐 — 요청 글 없음).

## 3. 웹 코드 글자 (REQ-10203)

- `src/lib/precheck/memo/phrases.ts`:
  - `validCode` 글자 틀 `/^[\p{L}\p{N} ._+*(),/-]+$/u` → `/^[\p{L}\p{N} !._+*(),/-]+$/u`.
  - `migratePhrases` 옛 `sideByCode` 열쇠 검사도 같은 틀로.
  - `CODEMAP` 오류 글: '코드는 문자·숫자·공백·!._+-*(),/ 40자 이내로 입력하고 앞뒤 공백과 대소문자만 다른 중복은 제외하세요.'
- `src/workers/precheck/learnJobs.ts` `CODE_SHAPE` → `/^[\p{L}\p{N} !._+*(),/-]{1,40}$/u`.
- 다른 곳은 그대로: `shape.ts` `readCatalog`는 글자를 보지 않는다(도우미가 본다). `RX_CODE`(상병 추세) · `inputTargets` CODE_SHAPE는 범위 밖.

## 4. 판 번호 (REQ-10204)

- `helper/Directory.Build.props` `<Version>0.18.2</Version>`, `src/lib/bridge/versions.ts` `LATEST_HELPER = '0.18.2'`. `MIN_HELPER`·다른 `*_HELPER`·`commands.json`·`extension/manifest.json` 그대로.
- 판 번호를 단언하는 시험(`Assert.Equal("0.18.1", HelperVersion.Value)` · `toBe('0.18.1')` · `LATEST_HELPER = '0.18.1'`)과 그 시험 이름의 '0.18.1'만 0.18.2로. 0.18.1에서 바뀐 동작을 설명하는 주석(정상수납 HASH JOIN 등)은 그대로.

## 결정 · 위험
- 건너뛰기 vs 멈추기: 원본은 '잘못된 정의를 고르지 않으려고' 멈췄다. 건너뛰기도 정의를 고르지 않으므로 같은 안전을 지키고, 이상한 줄 하나로 청구 전체가 서는 일을 없앤다. 대신 그 코드가 든 진료는 '목록에 없는 코드'로 보인다(메모 빈칸 · 확인 필요가 늘 수 있음).
- 단계 기록은 정해 둔 일곱 낱말만 쓰고 그 밖은 `invalid` — 기록에 환자 글자가 들어갈 길이 없다(AC-001.6 규칙 그대로).
- 판 번호 시험이 열두 파일에 흩어져 있다 — 번호 글자만 바꾸고 다른 단언은 건드리지 않는다.
