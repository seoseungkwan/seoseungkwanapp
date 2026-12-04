# 설계: 주차별 치료 현황 — 원장님 체크 칸으로 골라 보기

## 개요
- 글 함수의 `ctx.skip`(한 이름)을 뺀 이름 목록으로 넓힌다: `skip?: readonly string[]`. `ctx.only`(한 이름)는 그대로 둔다.
- 화면은 장마다 '그 달 고른 이름 · 그 달 뺀 이름'을 보고 셋 가운데 하나로 부른다: 뺀 이름 없음 → ctx 그대로('전체'), 고른 이름 하나 → `only: X`, 고른 이름 둘 이상 → `skip: 그 달 뺀 이름들`. 고른 이름이 없으면 상자. **SQL 없음.**

## 1. 거르기와 글 (TASK-1)
### `injDoctor.ts`
- `injSkipDoctor(page, names: readonly string[])` — names에 든 줄을 모두 뺀다(합 규칙 · 진료일수 min 규칙 그대로). 그 달에 names가 하나도 없으면 받은 장 그대로, 남은 줄이 없으면 null.
### `injWeekText.ts` · `injRate.ts` · `injCohort.ts`
- `InjPaperContext.skip`을 `readonly string[]`로. 꼬리표 `{names.join(' · ')} 빼고 보기`, 총평 앞말 `{names.join(' · ')} 빼고: `. 원장님별 치료율 · 신환 따라가기는 names에 든 줄을 모두 뺀다. 나머지 규칙은 doctor-skip 그대로.
- 시험: doctor-skip 시험의 `skip: 'X'`는 `skip: ['X']`로 바꾸고(기대 글 그대로), 둘 이상 빼기 시험을 더한다.

## 2. 체크 칸 (TASK-2, `InjWeekSection.tsx`)
- 상태 `dropped: readonly string[]`(처음 []). '원장님' select와 그 상수(ONLY_GROUP · SKIP_GROUP · SKIP_OPTION · SKIP_VALUE · doctorValueOf 등)는 지운다.
- 그리기: 이름 목록이 둘 이상이면 `<fieldset>`(legend 또는 이름표 '원장님') 안에 이름마다 `<label><input type="checkbox"> 이름</label>`, 고르기 줄 TOOL 모양 안에서 한 줄로(넘치면 다음 줄). 체크가 하나 남으면 그 칸은 `disabled`.
- 실제 뺀 이름 = dropped ∩ 이름 목록. 그것이 이름 목록 전부면 dropped를 []로 돌린다(AC-2741.3).
- 장마다: 그 달 고른 이름 = 그 달 원장님 이름 가운데 뺀 이름이 아닌 것(차례 = 그 달 줄 차례), 그 달 뺀 이름 = 이름 목록 차례로 그 달에 있는 뺀 이름. 없음/하나/여럿/고른 이름 없음 → 위 개요대로. 상자 제목은 고른 이름(전체 체크 기준)이 하나면 `{M}월에는 {X} 진료가 없어요`, 아니면 `{M}월에는 고른 원장님 진료가 없어요`, 글 `다른 달을 고르거나 원장님을 더 체크하면 보여요.`
- 인쇄 글 장 수 = 그린 종이 injSheetCount 합.
- 시험: `InjWeekSection.test.tsx`의 doctor-pick · doctor-skip select 시험을 체크 칸으로 바꿔 같은 뜻을 증명하고, 여럿 체크 · 마지막 하나 못 풀기 · 목록이 바뀔 때 · 상자 · 장 수 · 서버 쓰기 없음을 더한다.
- 시안 글: `docs/mockups/doctor-pick/notes.md`에 체크 칸 줄을 적는다.

## 결정과 트레이드오프
- 그 달마다 꼬리표를 그 달 사정대로 정한다(그 달에 없는 뺀 이름은 꼬리표에 넣지 않고, 그 달 원장님이 모두 체크면 '전체' 그대로) — 종이 한 장만 봐도 맞는 말이 되게.
- 체크가 하나도 없는 상태는 만들지 않는다(마지막 하나는 못 풂) — 빈 종이 · 빈 상자를 피한다.

## 위험 / 미해결 질문
- 원장님이 아주 많으면 체크 칸 줄이 길어져 다음 줄로 넘어간다(넘침 없음).
