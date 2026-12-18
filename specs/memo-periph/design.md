# 설계: 말초 시술 코드 · 같은 틀 한 문장

## 개요
- 엔진의 `mainTpl`이 Central → (말초 목록이 있으면 그 목록에 든 것만) Peripheral → 기본 순서로 고른다. 목록에 드는지는 Central과 같은 방법(`procPool` · `procedureBase` · `standardCode` · 이름)으로 본다
- `TPL.joinSameFrame`(참거짓, 없으면 거짓)이 참이면 `compose`의 시술 줄(`procLines` 결과 중 연골주사 · 지난 칸 채움이 아닌 줄)에서 바로 이어진 줄의 틀 글(`tplForProc`)이 같고 그 틀이 `{시술}`과 빈칸 · 문장 부호 말고 글이 있으면(켠 고정 멘트 단추는 그 글로 바꿔 보고, 시술마다 값이 다른 칸 `{영문방향}` · `{한글방향}` · `{좌우}` · `{레벨}` · `{코드}` · `{처방명}`이 든 틀은 빼고) 시술 글을 `, `로 이어 한 번 렌더한다. 꼬리표 코드는 합친다(줄 순서 · 학습이 그대로 본다). 차트 한 줄에 `A, B 시행`으로 적은 날과 같은 길이다
- 처방만 있고 차트에 없는 시술(행동 목록 길)은 바꾸지 않는다

## 구성 요소 / 인터페이스
1. `types.ts`: `Template.joinSameFrame?: boolean`
2. `phrases.ts`: `TPL_KEYS`에 `joinSameFrame`, 값은 참거짓만('같은 틀 묶기 설정을 확인해 주세요.'), 이름표 '같은 틀 시술 한 문장으로', 바뀜 값 켬/끔
3. `engine.ts`: `inCodes(set, p, qmap)`로 Central 판정을 나누고 `mainTpl`에 말초 목록, `compose`에 묶기

4. `ProcTab.tsx`: 'Peripheral 시술 문구' 다음에 `DefaultedField` 'Peripheral 시술 처방코드'(도움말 '쉼표로 나눠 적어요. 비워 두면 Central이 아닌 시술은 모두 Peripheral 문구를 써요. 적으면 적은 코드만 Peripheral, 나머지는 기본 시술 문구를 써요.', 흐린 글 '비워 두면 Central이 아닌 시술 모두')와 `CheckField` '같은 틀 시술 한 문장으로'

## 기본값
- 시안의 끔 · 켬 보기 상자는 화면에 두지 않는다(메모 시험 탭에서 본다)
