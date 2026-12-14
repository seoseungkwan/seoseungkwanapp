# 설계: 잘못 읽던 세 가지 고침 (misread-fix)

## 1. 한 번 맞는 연골주사 (REQ-14701)
- 분류는 `rules/run.ts`의 `classesOf`가 이름 + 처방 목록 이름 + 약제급여목록 성분 글을 이어 붙여 정규식으로 한다. `rules.json`의 20mg 정규식은 `(히알루론산|hyaluron).{0,20}20\s*mg`이라 농도 `(20mg/mL)`에도 맞는다.
- `rules.json`은 원본을 그대로 옮긴 표라 고치지 않는다(AC-007.3). `compile.ts`의 보강 낱말 `EXTRA`에 `hyaluronate_single` 한 줄을 더한다: 가교 성분 글 `bridged sodium hyaluronate` · `cross-?linked by (?:divinyl sulfone|hexamethylenediamine)`, 한 번 양 60mg(`(?:루론산|hyaluron).{0,20}(?<![\d.])60\s*mg`). `roles.test.ts`가 두 파일에 연골주사 상품 이름 글자를 막으므로(AC-6608.3) 성분 이름의 뒷부분만 쓴다(주석에도 쓰지 않는다).
- `classesOf`에서 분류를 다 모은 뒤 `hyaluronate_single`이 있으면 20mg · 25mg을 뺀다. 병원이 고른 역할('연골주사')이 20mg을 더하는 줄은 이미 연골주사 분류가 있으면 더하지 않는다.
- 이번 달에 아무도 안 맞은 코드는 성분 글이 안 붙는다(`drugInfo`는 이번 달 코드만 묻는다). 성분 글이 없는 이력 줄은 역할이 20mg을 더하기 전에 처방 목록 보험코드의 성분 글(`tables.drugInfo.map`)을 `hyaluronate_single` 정규식으로 보고, 맞으면 20mg 대신 `hyaluronate_single`을 더한다. 25mg은 지금과 같다.
- `viscosupplement_any`(묶음)는 그 뒤에 셈해 그대로 남는다.
- 20mg 분류를 떼면 20mg 규칙이 대신 잡아 주던 것이 사라지므로 두 곳을 함께 고친다.
  - `past.ts`의 `interval`(`min_months`)은 오늘 줄이 모두 `hyaluronate_single`이면 14일 묶기를 하지 않는다(한 번 맞는 주사에는 주기가 없다).
  - `sameDay.ts`의 `requiredDx`는 상병이 맞아도 줄이 `hyaluronate_single`이고 규칙에 `allowed_sites`가 있으면 차트 관절을 견준다.
- 함께 바뀌는 것(규칙표가 정한 대로가 됨): 14일 넘어 6개월 안에 또 맞으면 HY-04가 확인필요에서 알림으로 내려가고 HY-12도 빠진다. SAM점검과 MediAi 상병 답은 이 약에서 HY-01(M17 · M750) 대신 HY-03(M17)을 보인다.
- 정규식을 농도까지 가려 쓰는 방법은 버렸다: 병원이 지은 이름의 꼴이 여러 가지라(`20mg/2mL` · `20mg/ml`) 지금 맞는 3회짜리를 놓칠 수 있다.

## 2. 임신한 (REQ-14702)
- `lib/mediai/numbers/typos.ts`의 `slipOf`는 낱말 안 어느 자리든 아는 말과 자모 하나 차이면 고친다. `신환 · 초진 · 재진`(`KINDS`)은 뒤에 '환자 · 몇 명'이 오기만 하면 고쳐져 `임신한 환자`가 걸린다.
- `KINDS`는 낱말 첫 자리이거나, 앞에 붙은 말이 아는 말일 때만 고친다: `90일 · 총 · 전체 · 온 · 의 · 이랑 · 랑 · 하고 · 별`로 끝나거나 병원 이름 조각(두 글자부터)일 때. 그 밖의 글자가 앞에 붙어 있으면(`임신한`) 고치지 않는다. 날짜는 앞에서 가려져 `어제신한`의 `신한`은 첫 자리다.
- `typos.test.ts`의 `'가'×27 + '신한'` 시험은 낱말 속 신환이라 이제 고쳐지지 않는다. 길이 제한을 보는 시험이므로 `매충`으로 바꾼다.
- 같은 함수를 통계 읽기(`mediai/stats/read.ts`)도 쓰니 한 곳만 고친다.

## 3. 처방 코드 대소문자 (REQ-14703)
- 묶음 판정(`groupMatch.ts`)은 `codeKey`(대문자)로 견준다. `board/patients.ts`의 코드 하나 세기와 처방별 나누기, `models/patients.ts`의 거르기만 글자 그대로 견준다. 셋을 다른 파일처럼 대문자로 접어 견준다(`codeKey`는 내보내지 않는 함수라 각자 접는다).
- 원장님을 고르지 않은 처방별 표는 `workers/stats/jobs.ts`의 `splitJob`이 나눈 줄을 받아 쓴다. `splitJob`도 진료 줄의 코드를 먼저 나온 글자로 맞춘 뒤 나눈다(날마다 줄도 같은 코드). 골든과 같아야 하는 `rxVisitSplit.ts`는 고치지 않는다.
- `byRx`의 열쇠는 지금처럼 처방 묶음에 적힌 글자다(`code:{묶음에 적힌 코드}`). 처방별 줄의 코드는 그 자료에 먼저 나온 글자다. 열쇠는 그대로 두고(저장된 옛 통계를 읽으려고), `models/patients.ts`는 고른 코드와 열쇠를 대문자로 접어 견줘 찾는다. 처방 표 줄 · 보고 화면 · MediAi는 대문자 코드로 고르기 때문이다.

## 4. 버린 길
- `rules.json`의 정규식을 손으로 고치기: 원본에서 다시 옮기면 사라진다.
- '임신'을 바꾸지 않는 말 목록에 넣기: `조신한 · 참신한`처럼 끝없이 더해야 한다.
