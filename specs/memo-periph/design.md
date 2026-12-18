# 설계: 말초 시술 코드 · 같은 틀 한 문장

## 개요
- 엔진의 `mainTpl`이 Central → (말초 목록이 있으면 그 목록에 든 것만) Peripheral → 기본 순서로 고른다. 목록에 드는지는 Central과 같은 방법(`procPool` · `procedureBase` · `standardCode` · 이름)으로 본다
- `TPL.joinSameFrame`(참거짓, 없으면 거짓)이 참이면 `compose`의 시술 줄(`procLines` 결과 중 연골주사 · 지난 칸 채움이 아닌 줄)에서 바로 이어진 줄의 틀 글(`tplForProc`)이 같고 그 틀이 `{시술}`과 빈칸 · 문장 부호 말고 글이 있으면 시술 글을 `, `로 이어 한 번 렌더한다. 꼬리표 코드는 합친다(줄 순서 · 학습이 그대로 본다). 차트 한 줄에 `A, B 시행`으로 적은 날과 같은 길이다
- 처방만 있고 차트에 없는 시술(행동 목록 길)은 바꾸지 않는다

## 구성 요소 / 인터페이스
1. `types.ts`: `Template.joinSameFrame?: boolean`
2. `phrases.ts`: `TPL_KEYS`에 `joinSameFrame`, 값은 참거짓만('같은 틀 묶기 설정을 확인해 주세요.'), 이름표 '같은 틀 시술 한 문장으로', 바뀜 값 켬/끔
3. `engine.ts`: `inCodes(set, p, qmap)`로 Central 판정을 나누고 `mainTpl`에 말초 목록, `compose`에 묶기

## 기본값
- 웹앱 설정 화면은 두 칸을 보이지 않는다(ProcTab 주석의 '엔진이 읽지 않는 mainPeripheralCodes'는 고친다)
