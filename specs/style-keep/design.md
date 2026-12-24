# 설계: 메모 모양 고침을 잇달아 [모든 메모에] 해도 앞 것이 남기

## 1. `lib/precheck/memo/learn.ts` (환자 자료 구역, 순수 셈)
- `StyleChange`에 `at?: string`을 더한다: 부위 표기 = 부위 이름(`knee`), 고정 문구 = 버튼 이름(`C-arm`). 버튼 이름은 병원 문구 검사가 겹치지 않게 막으므로 한 줄을 가리킨다. 그 밖 칸은 없다. `patch`는 그대로 둔다(저절로 맞추기 · 예시로 만들기가 쓴다)
- `styleValue(change, tpl)`: 모양 고침을 받은 설정에 얹은 그 칸 값. 목록 칸은 받은 설정의 목록(없으면 기본 목록)에서 `at` 줄의 글만 바꾸고, 그 줄이 없거나 `at`이 없으면 `undefined`. 그 밖 칸은 `patch`의 값

## 2. `lib/storage/claimSettings.ts` applyStyleChange
- 서버 값을 다시 읽은 자리에서 `styleValue(change, 서버 TPL)`을 쓴다. `undefined`면 쓰지 않고 `'failed'`. 개인정보 검사 · 칸 이름 검사 · 줄 서기 · 사람이 정한 칸 적기는 그대로다

## 3. 하지 않는 것
- 화면 · DB · 권한 · 도우미는 바꾸지 않는다. 새 외부 의존성 없음
