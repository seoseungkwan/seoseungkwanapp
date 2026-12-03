# 설계: 막대 길이 기준 맞추기

## 1. 바꾸는 곳 (점검 결과 · 파일:줄은 2026-12-03 HEAD 기준)
| AC | 파일 | 지금 | 바꿈 |
|---|---|---|---|
| 5701.1 | `components/stats/sections/DoctorRxSection.tsx` `rateBars`(:190, 폭 `percentOf(p, max)`, max = 그림 안 가장 큰 permille) | 그림 최대 | `percentOf(p ?? 0, 1000)` — `max` 인자를 없애거나 1000 고정 |
| 5701.2 | 같은 파일 처방별 비교 :623 `max` · :664 `codeMax` | 카드 최대 · 코드 줄 최대 | 둘 다 1000(permille 끝 = 100%) |
| 5701.3 | `components/stats/uisarang/UisAgeSection.tsx` :38·:62 | n ÷ 가장 큰 줄 × 48px | n ÷ 전체 내원 × 48px |
| 5701.4 | `components/admin/compare/statsInput.ts` :267 | people ÷ 가장 큰 나이대 | `percentOf(row.people, people)` |
| 5701.5 | `components/location/detail/people/PeopleSection.tsx` :82 | `min(100, pct × 2)` | `min(100, max(0, pct))` |
| 5702.1 | `lib/analytics/patientMix.ts` :285-289 `mixBar`(연령대·보험·동네 탭 모두) | 보통 줄만 최대, rest·noTown·none 잘림 | 보이는 모든 줄 최대 |
| 5702.2 | `components/stats/sections/PatientValueSection.tsx` :127-128 | rest 아닌 최대 | 모든 줄 최대 |
| 5702.3 | `components/stats/revenueView.ts` :592·:603 | rest 아닌 최대 | 모든 줄 최대 |
| 5702.4 | `components/charts/RankedBars.tsx` :22 · `docs/UI_GUIDE.md` :297('폭은 '그 밖' 아닌 최대 값 대비 %') | rest 아닌 최대 | 모든 값 최대 · 안내서 글 '폭은 '그 밖'까지 모든 항목의 최대 값 대비 %' |
| 5702.5 | `components/location/detail/people/PeopleSection.tsx` :104-106 · :124 | 40px + (total − 0.9·min) ÷ (max − 0.9·min) × 50px | max > 0 ? total ÷ max × 90px : 0(가장 큰 막대 높이 40+50 그대로) |
| 5703.1 | `components/charts/StackedBarChart.tsx` :322-327 | 합 0이어도 accent 테두리·빗금 칸 | 합 ≤ 0이면 다 센 0 칸 모양(테두리·빗금 없는 `w-1/2` 감싸개, 높이 0%) — 막대 위 글은 감싸개 안이라 그대로 남는다 |
| 5703.2 | `components/stats/report/injWeekText.ts` :375-376 (`InjFateRow.parts[].width`) | 반올림 % ÷ 100 | v ÷ cohort(반올림 없음). 글(`text`·큰 %)은 그대로 |
| 5703.3 | `components/stats/report/InjWeekPaper.tsx` `ChartSvg` 막대 그래프 | `x(k) = L + (W−L−10)·k/(n−1)`(첫 주가 축 위) | 막대 그래프만 칸 가운데 `xb(k) = L + (W−L−10)·(k + 0.5)/n`, 막대 폭 `bw = min(14, (W−L−10)/n/(docs+1))`, 주 글도 `xb`. 선 그래프는 `x` 그대로 |

## 2. 결정
- 나머지 줄('그 밖'·rest)도 끝값에 넣는다: 나머지가 가장 크면 다른 줄이 짧아지지만, 적힌 숫자와 길이가 맞는 쪽을 고른다(사용자 '0~100% 기준'과 같은 뜻).
- 비율 막대는 0~100 고정: 작은 % 차이는 짧게 보이지만 옆 숫자와 `차이 N%p`가 그대로 있다.
- 시안: 색·글·배치는 그대로이고 길이만 바뀌어 새 시안 없이 사용자 선택('0~100% 기준 (추천)')과 이 명세로 간다. 다 고친 뒤 화면 사진을 보낸다.
- 옛 명세 글(위 AC들)은 고치지 않고 이 명세가 바꾼다고 requirements 배경에 적는다(끝난 기능 승인을 건드리지 않음).

## 3. 위험
- 옛 시험이 옛 폭을 박아 두었다(`DoctorRxSection.test.tsx` :334-344 · :562-563, `patientMix.test.ts` :496-499, `PatientValueSection.test.tsx` :267-270, `RankedBars.test.tsx` :158-163, `StackedBarChart.test.tsx` :255 · :322 · :420-436 · :786 · :1381-1395, `injWeekText.test.ts` :428-431, `InjWeekPaper.test.tsx` :394, `statsInput.test.ts` :299-301). 이 명세 AC 번호로 바꿔 쓴다. `PatientMixSection.test.tsx` :212-213·`revenueView.test.ts` :767-771은 나머지 줄이 가장 크지 않아 지금도 통과한다 — 새 시험은 나머지 줄이 가장 큰 자료로 쓴다.
- 옛 설명 주석도 새 규칙으로 고친다: `DoctorRxSection.tsx` :170·:664, `UisAgeSection.tsx` :15, `PeopleSection.tsx` :65, `RankedBars.tsx` :21, `PatientValueSection.tsx` :125, `patientMix.ts` :284.
- '그 밖'이 가장 크면 진짜 줄이 짧아진다(예: 치료별 매출 그 밖 5,100만 > 도수 3,768만). 사진 보낼 때 사용자에게 알린다.
- 환자 자료 구역(`lib/analytics/patientMix.ts`)은 계산만 바꾸고 울타리 규칙은 그대로.
