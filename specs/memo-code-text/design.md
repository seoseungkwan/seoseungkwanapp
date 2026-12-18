# 설계: 시술 코드의 코드별 메모 문구

## 개요
- `tplForProc`(시술 줄 틀 고르기)이 맨 먼저 이번 진료에 처방한 시술 코드(`procPool`과 같은 길, 모든 코드로 넓히지 않음) 가운데 `{시술}`이 든 코드별 메모 문구가 있고 메모 이름이 그 시술 글에 든 코드를 찾아 그 문구를 틀로 돌려준다(`codeMemoOf`). `compose`가 그 줄에 `{표기}` · `{투여량}`을 채우고 그 코드를 `memoFramed`에 적는다. 없으면 지금 차례(시술 이름별 → 부위별 → Central · Peripheral · 기본)
- `noteLines`(코드 몫 줄)는 이번 글에서 `memoFramed`에 적힌 시술 코드면 줄을 내지 않는다(틀로 쓴 곳과 건너뛰는 곳의 기준이 하나). 아닐 때는 지금처럼 한 줄을 내되 `{시술}`에 메모 이름을 넣는다
- 같은 틀 묶기(memo-periph)는 `tplForProc`을 그대로 쓰므로 코드별 문구가 같은 줄끼리 묶인다
- 레벨 시술 살리기(`filterByRx` 덧씌우기): 처방한 레벨 시술 이름을 `이름 [좌우] 레벨` 말고 `[좌우] 레벨 [좌우] 이름`(레벨은 C · T · L · S 글자로 시작, 레벨 바로 앞 낱말이 다른 시술 이름이면 아님)도 레벨이 적힌 시술로 본다

## 구성 요소 / 인터페이스
1. `engine.ts`: `prescribedProcs(qmap)`, `codeMemoOf(p, qmap)`, `codeMemoVars`, `memoFramed`, `tplForProc` 앞머리, `noteLines`의 시술 코드 길, `filterByRx`의 `hasLevelsBefore`

## 기본값
- 이름이 같은 처방 코드가 여럿이면 처방 차례에서 먼저 나온 코드의 문구를 쓴다
