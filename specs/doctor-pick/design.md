# 설계: 주차별 치료 현황 — 원장님 한 분만 보기

## 개요
- 글 만드는 함수들이 같은 맥락 `InjPaperContext`에 `only?: string`(X)을 받는다. 없으면 지금과 같다.
- `injPaper(page, ctx)`는 ctx.only가 있으면 안에서 `injOneDoctor(page, X)`로 거른 장으로 1장 · 2장을 세고, 글 몇 곳만 바꾼다(아래 §1). 2장 1회 신환 '병원 N%'만 거르기 전 병원 합으로 센다.
- `injRates` · `injCohort`는 ctx.only가 있으면 원장님 줄을 X 하나로 거르고 '병원 전체' 줄은 그대로 둔다.
- `InjWeekSection`은 '원장님' 칸 상태(`only`)를 두고, 장마다 ctx에 넣는다. 그 달 장에 X가 없으면 종이 대신 상자.
- 화면 · 인쇄 모두 같은 종이 그대로 — 새 인쇄 규칙 없음. 서버 · 저장소에 쓰지 않음. **SQL 없음.**

## 1. 거르기와 글 (TASK-1)
### `components/stats/report/injDoctor.ts` (새 파일, 순수 함수)
- `injDoctorNames(pages: readonly InjWeekPage[]): string[]` — 장 차례 · 그 장 `month.doctors` 줄 차례로 이름 한 번씩.
- `injOneDoctor(page: InjWeekPage, name: string): InjWeekPage | null` — 그 달 doctors에 name이 없으면 null. 있으면:
  - `month.doctors` = name 줄만(같은 이름 줄이 둘이면 둘 다 — 지금 rowsOf · injRates처럼 이름 하나로 본다), `month.total` = 그 줄들 total 합(once는 모두 있을 때만 합, 하나라도 없으면 없음).
  - `previous` = 앞 달에 name이 있으면 같은 방법으로 거른 달, 없으면 null.
  - `fates` · `fees`(null이면 null) = name 줄만. `cohort` = doctors는 name 줄만, total은 그대로(병원 전체).
### `injWeekText.ts`
- `InjPaperContext`에 `only?: string`.
- `injPaper`: only가 있으면 거른 장으로 센다. 그 장이 null이면 부르는 쪽 잘못 — 부르는 쪽(InjWeekSection)이 X 없는 달은 부르지 않는다.
- 머리 띠(1장 · 2장) 셋째 꼬리표 `{X}만 보기`. 요약 칸 이름에서 '병원 ' 앞말을 뺀다(AC-2722.1). 총평 첫 줄 앞말 `{X}: `.
- 2장 1회 신환 줄 끝 '병원 N%'는 거르기 전 `page.month.total`로 센다.
- 원장님 색은 거른 달 차례라 저절로 첫째 색이다.
### `injRate.ts` · `injCohort.ts`
- only가 있으면 원장님 줄 = 이름이 X인 줄 하나(색 0), '병원 전체' 줄 색 1, 숫자는 지금 그대로. 머리 띠 셋째 꼬리표 `{X}만 보기`.
- 시험: `injDoctor.test.ts`(새), `injWeekText.test.ts`, `injRate.test.ts`, `injCohort.test.ts`.

## 2. '원장님' 칸 (TASK-2, `InjWeekSection.tsx`)
- 상태 `only: string | null`(처음 null = '전체'). 고를 것 = `injDoctorNames(보이는 장들)`. 이름이 둘 이상일 때만 칸을 그린다. 칸 모양은 '치료 묶음' 칸과 같은 `<label>` + `<select>`(SELECT 클래스), 이름표 '원장님', 첫 고를 것 '전체'.
- 보이는 장들이 바뀌어 고를 것에 only가 없으면 null로 돌린다(AC-2721.3).
- 장마다: only가 null이면 지금 그대로. 아니면 그 달 doctors에 X가 없으면 종이 대신 상자(BOX · BOX_TITLE · BOX_TEXT, AC-2724.1), 있으면 pageCtx에 `only: X`를 넣어 injPaper · rateOf(injRates) · injCohort를 부른다.
- 인쇄 글 장 수 = 그린 종이의 injSheetCount 합(상자 달은 0).
- 시험: `InjWeekSection.test.tsx` — 칸 있음/없음, 고르면 1장 꼬리표 · 요약 · 주차 표, 원장님별 치료율 · 신환 따라가기 줄, 바꿔도 유지/전체로, X 없는 달 상자, 인쇄 글 장 수, 서버 쓰기 없음.

## 결정과 트레이드오프
- 데이터를 거른 장으로 기존 그리기를 그대로 쓴다(새 그림 코드 없음). 그래서 한 분 보기의 색은 첫째 색이다 — '전체' 때 색과 다를 수 있다. 사용자 목적이 "보기 편하게"라 단순함을 고른다.
- '병원 전체' 줄(원장님별 치료율 · 신환 따라가기)과 1회 신환 '병원 N%'는 남겨 병원과 견주어 볼 수 있게 한다. 1장 요약 칸은 X 숫자만(견주기 줄을 더하면 1장이 넘친다).

## 위험 / 미해결 질문
- 진료의 코드 둘이 이름 하나를 쓰는 달은 두 줄을 합쳐 본다(지금 표들과 같음).
