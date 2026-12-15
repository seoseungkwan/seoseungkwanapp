# 설계: 청구메모 점검에서도 처방마다 있어야 할 상병

## 개요
규칙 엔진(`runRules`)은 고치지 않는다(골든 그대로). SAM점검의 표(`samNeeds(tables).miss`)를 비트 진료에 대는 작은 함수를 더하고, `checkMonth`가 규칙 결과에 합친다. 화면은 지금 그리는 `findings` · `groups`를 그대로 쓴다

## 구성 요소
- `src/lib/precheck/sam/needs.ts`: `check.ts` 안에 있는 제목 · 까닭 글과 '걸린 글에서 처방 코드 찾기'를 `needTitle(need)` · `needMessage(need)` · `codesIn(detail, codes)`로 옮겨 내보낸다. `check.ts`는 이것을 쓴다. SAM점검 결과는 그대로다(지금 sam 시험이 지킨다)
- `src/lib/precheck/needFindings.ts`(새 파일, 환자 자료 구역, 순수 계산)
  - `needFindings(month, tables, rows, links, roles): { findings: Map<진료 번호, Finding[]>; groups: CheckGroup[] }`
  - `createRun(month, tables, roles).contextOf(visit)`로 줄(`edi` = 보험코드, 없으면 비트 코드)과 상병(점 없는 코드, 주 · 부 · 배제)을 얻는다. `benefit` 줄만 본다. `month.hasDx`가 거짓이면 빈 결과
  - 빼는 처방: ① 그 진료의 `required_dx` · `dx_site_match` 결과에 걸린 코드(`codesIn`, 없으면 규칙 `target`에 맞는 줄) ② `readDxLinks`의 직접 추가(`staff`) 줄에 맞는 코드(try로 감싸 틀리면 빈 목록)
  - 남은 코드마다 `samNeeds(tables).miss(edi, dx)`, `need.id`가 같으면 한 줄. 세부의 코드는 비트 코드
  - `ruleId` = `상병:` + `need.id`의 `:` 뒷부분. 표 전체에서 겹치지 않는지 시험으로 지킨다
- `src/workers/precheck/jobs.ts`: `checkMonth(month, tables, settings, memo, links = [])`가 결과를 합친다(진료 경고는 등급 차례의 안정 정렬, 묶음 뒤에 더함, 합계에 더함). `claimView`는 `settings.dxLinks`를 넘긴다. 묶음 차례는 `claimView`의 `byGradeThenCount`가 그대로 맞춘다

## 데이터 흐름
비트 자료 → Worker(`checkMonth`) → 화면. 비트에 묻는 것과 서버로 가는 값은 그대로다

## 결정과 트레이드오프
- 수백 줄의 상병 표를 규칙표에 넣지 않고 따로 계산한다: 골든 · 규칙 설정 · 고시 바꿈이 그대로다. 대신 설정에서 끄거나 등급을 바꿀 수 없다
- 거짓 알림을 줄이는 길은 이미 있는 '상병 연결표' 직접 추가 줄이다. 기록에서 배운 줄은 쓰지 않는다(SAM점검 때 사용자 결정)
- '규칙으로 거르기' 목록(`ResultStep.tsx`)은 `상병:`으로 시작하는 번호를 그리지 않는다(영어 이름이 보이지 않게). 화면 변화는 이 한 줄뿐이다

## 위험
- 지금 '추천 상병 · 상병 확인' 칸과 같은 처방이 두 곳에 보일 수 있다
- 자동차보험 진료, 전액 본인부담(급여구분에 '비급여' 글자가 없는 것)도 걸릴 수 있다
- 체험 자료에 새 경고가 늘어 체험 시험(경고가 진료의 절반 아래)이 깨지면 체험 자료의 상병을 맞춘다
