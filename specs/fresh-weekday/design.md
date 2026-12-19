# 설계: 신환 재방문 요일별

## 개요
- 재방문·끊김 합계(`RetentionTotals`)에 `freshWd`(처음 온 요일마다 신환 재방문)를 더한다. 옛 저장본에는 없으니 있어도 없어도 된다
- 28 카드는 `freshWd`가 있고 처방이 '전체'면 그림을 카드 안 탭(`kind: 'tabs'`, c39와 같은 부품)으로 낸다. 새 카드 번호를 만들지 않아 관리자 비교 · MediAi · 보고 목록(카드 89개)은 그대로다

## 구성 요소 / 인터페이스
1. `src/lib/analytics/board/retention.ts` [환자 자료 구역]: `ByWeekday = { all: Record<string, FreshCounts>; byDoc: Record<string, Record<string, FreshCounts>> }`(열쇠 '1' 월 ~ '7' 일, `weekdayOf`). `RetentionTotals.freshWd?: { cur: ByWeekday; prev: ByWeekday | null }`. `freshWdOf(mem, range)`는 `freshOf`와 같은 무리(`finishedNewcomers`)와 같은 칸 셈(`countFresh`로 함께 씀), 원장님은 첫날 `dayAt(...).doc`
2. `src/lib/payload/board/retention.ts`: 옛 열쇠 11개 그대로이거나 + `freshWd`(cur · prev, 요일 열쇠 `/^[1-7]$/`, 원장님 열쇠 `isDocKey`)
3. `src/lib/analytics/board/rebase.ts`: `now.freshWd`가 있으면 `{ cur: now.freshWd.cur, prev: base?.freshWd?.cur ?? null }`, 없으면 열쇠를 만들지 않는다(모양 검사가 열쇠 수를 본다)
4. `src/components/stats/board/pairViz.ts`: 28만(첫 탭 = 탭 없는 그림) 한쪽만 탭이면 탭 없는 쪽 그림을 첫 탭으로 보고 짝짓는다. 다른 탭 카드(39 등)는 탭이 하나로 줄면 첫 탭이 아니라서 넣지 않는다. 이름 맞추기(`matchNames`)는 모든 이름이 '월요일' ~ '일요일'이어도 월 → 일로 줄 세운다(짧은 '월' ~ '일' 규칙과 날짜 거르기 `datedOnly`는 그대로)
5. `supabase/migrations/20261219100000_compare_cut_weekday.sql`: `compare_board_cut`을 다시 만든다(이름 · 인자 · 권한 그대로). 기간 조각은 `freshWd.cur.byDoc` · `freshWd.prev.byDoc`을 `{}`로(없는 칸은 만들지 않음), 달 조각은 `freshWd`를 뺀다. `supabase/compareAll.rls.test.ts`와 `supabase/compareAllCut.rls.test.ts`는 compare_all.sql 뒤에 이 파일을 넣고, 앞 것은 §4-3 기대 값에 같은 규칙을 더한다
6. `src/components/stats/board/models/retention.ts`: c28 그림 = 처방 '전체'이고 요일 막대가 있으면 `{ kind: 'tabs', tabs: [{ name: '며칠 안에', viz: 지금 막대 }, { name: '처음 온 요일별', viz: hbars, note }] }`, 아니면 지금 막대. 요일 막대는 `finishedPair(data, freshWd)`의 cur에서 원장님 거르기(`byDoc[docKey]`)를 따른다. 큰 숫자 · 글 · 표는 그대로

## 셈
- 요일 칸이 있고 처방 '전체'면 탭은 늘 둘(두 쪽 모양이 같아야 견줄 때 짝이 맞는다). 줄이 없으면 빈 가로 막대 + 작은 글 `요일별로 셀 신환(첫 내원 뒤 30일 지남)이 아직 없어요`
- 줄 = n > 0인 요일만, 월 → 일 차례. 막대 기준은 100%(`max: 100`, 같은 파일의 다른 비율 막대와 같음). value = `rate(d30, n)`(소수 첫째 자리 버림), text = `{pctText(value)} · {n}명 중 {d30}명`
- 최근 30일은 비교 기간 칸을 지금으로(28과 같은 `finishedPair`)

## 결정과 트레이드오프
- 새 카드 대신 28 카드 안 탭: 새 번호는 카드 89개를 세는 다른 기능 셋(관리자 비교 · MediAi · 보고)을 함께 고쳐야 해 오래 걸린다. 사용자는 "바로배포해"
- 요일마다 처방 나눔(byRx)은 싣지 않는다: 저장본이 커진다(요일 7배). 처방을 고르면 탭 없이 지금 그림
- 원장님 거르기는 따른다(원장님 몇 분이라 작다)
- 전체(거르기 없음) 큰 숫자는 지금처럼 저장된 날 숫자, 요일 막대는 board 합계라 합이 1~2명 다를 수 있다(28 거르기와 같은 출처)

## 기본값 (화면 글)
- 탭 이름: `며칠 안에` · `처음 온 요일별`
- 요일 줄 이름: `월요일` · `화요일` · `수요일` · `목요일` · `금요일` · `토요일` · `일요일`
- 막대 글: `{비율} · {n}명 중 {다시 온}명`(예: `55.8% · 215명 중 120명`)
- 탭 아래 작은 글: `그 요일에 처음 온 신환(첫 내원 뒤 30일 지남) 가운데 30일 안에 다시 온 비율이에요`

## 시험
- 합계: 지어낸 환자(fixtures/retention.ts)로 손으로 센 요일 칸
- 모양 검사: 옛 모양 · 새 모양 받음, 나쁜 열쇠 버림
- 다시 묶기: 비교 값 바뀜 · 옛 합계는 열쇠 없음
- 모델: 탭 이름 · 첫 탭 막대 · 요일 줄 · 원장님 · 처방 고름 · 옛 합계 · 최근 30일
