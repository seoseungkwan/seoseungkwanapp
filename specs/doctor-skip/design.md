# 설계: 주차별 치료 현황 — 원장님 한 분 빼고 보기

## 개요
- doctor-pick의 `ctx.only`(한 분만) 옆에 `ctx.skip?: string`(한 분 빼고)을 더한다. 둘은 함께 오지 않는다. 둘 다 없으면 지금과 한 글자도 다르지 않다.
- 거르기는 doctor-pick `injOneDoctor`처럼 순수 함수 `injSkipDoctor(page, X)`로 나머지 줄만 남긴 장을 만들고, 기존 그리기를 그대로 쓴다. **SQL 없음.**

## 1. 거르기와 글 (TASK-1)
### `injDoctor.ts`
- `injSkipDoctor(page, name): InjWeekPage | null` — 그 달 doctors에서 name 줄을 뺀다. 남은 줄이 없으면 null. 있으면 `month.total` = 남은 줄 total 합(once는 모두 있을 때만, injOneDoctor와 같은 합 규칙), `previous` = 앞 달도 같은 방법(남은 줄이 없으면 null), `fates` · `fees` = name이 아닌 줄, `cohort` = doctors에서 name 뺌 · total 그대로.
- 합 규칙은 injOneDoctor와 같은 내부 함수를 쓴다(이름 집합으로 거르는 함수 하나 + 두 얇은 함수로 정리해도 좋다).
### `injWeekText.ts`
- `InjPaperContext`에 `skip?: string`. `injPaper`: skip이 있으면 `injSkipDoctor`로 거른 장으로 센다(null이면 부르는 쪽 잘못 — 부르는 쪽이 상자로 그린다; 받으면 '전체'로 그린다). X가 그 달에 없으면 거른 장 = 원래 장(숫자 같음, AC-2732.3).
- 꼬리표 `{X} 빼고 보기`(1장 · 2장), 요약 칸 앞말 '병원 ' 뺌, 총평 앞말 `{X} 빼고: `, 견주기 줄 · '원장님 나란히'는 나머지 둘 이상일 때 지금 규칙 그대로(거른 달로). 1회 신환 '병원 N%'는 `page.month.total`.
- 꼬리표 글을 내는 함수 하나(예: `injViewChip(ctx)` → only면 `{X}만 보기`, skip이면 `{X} 빼고 보기`, 아니면 null)를 내보내 injRate · injCohort가 같이 쓴다.
### `injRate.ts` · `injCohort.ts`
- skip이면 원장님 줄 = 이름이 X가 아닌 줄(차례 그대로, 색 = 나머지 차례), '병원 전체' 줄 숫자 그대로 · 색 = 나머지 줄 수, 꼬리표 `{X} 빼고 보기`.
- 시험: `injDoctor.test.ts`, `injWeekText.test.ts`, `injRate.test.ts`, `injCohort.test.ts`.

## 2. '원장님' 칸 (TASK-2, `InjWeekSection.tsx`)
- 상태를 `{ kind: 'only' | 'skip'; name: string } | null`로 바꾼다. `<select>` 값은 '전체' = '', 한 분만 = 이름, 빼고 = 이름과 겹치지 않는 앞붙이 + 이름(예: `'\u0001skip:' + 이름`).
- 고를 것: '전체' → `<optgroup label="한 분만 보기">` 이름들 → `<optgroup label="한 분 빼고 보기">` `{X} 빼고`.
- 이름 목록에서 빠지면 '전체'로(only · skip 같은 규칙).
- 장마다 skip이면: `injSkipDoctor`가 null(그 달 원장님이 X뿐)이면 상자(제목 `{M}월에는 {X} 말고 진료한 원장님이 없어요`, 글 doctor-pick과 같은 NO_DOCTOR_TEXT), 아니면 pageCtx에 `skip: X`.
- 인쇄 글 장 수 = 그린 종이 injSheetCount 합.
- 시험: `InjWeekSection.test.tsx` — 고를 것 차례 · optgroup, 빼고 고르면 꼬리표 · 요약 · 표 줄, 바꿔도 유지/전체로, X뿐인 달 상자, 장 수, 서버 쓰기 없음. doctor-pick 시험 가운데 고를 것 목록을 통째로 견주는 기대는 새 차례로 고친다(그 AC 뜻은 그대로).

## 결정과 트레이드오프
- 같은 고르기 칸에 묶음 둘(optgroup)로 넣는다 — 새 단추 줄 없이 '한 분만' · '한 분 빼고'를 모두 한 번에 고른다. 둘 이상 빼기는 사용자 요청이 아니라 뺀다.
- 요약 칸은 나머지 합(사용자가 "빼고 다 보는" = 나머지 병원 숫자), 표의 '병원 전체' 줄은 견주기용으로 둔다(한 분만 보기와 같은 규칙).

## 위험 / 미해결 질문
- 진료의 코드 둘이 이름 하나를 쓰면 그 이름 줄 모두를 뺀다.
