# 작업 분할: 의원 비교에 통계 전부

> 형식: `## TASK-n: 제목` 아래에 `- Phase:` · `- AC:` · `- REQ:` · `- Files:`(수정 범위) · `- Tests:` · `- TDD:`. 시험 이름에 AC ID를 넣는다.
> 같은 Phase의 TASK는 Files가 겹치지 않아 일꾼 여럿이 나란히 한다(아래에서 확인). 앞 Phase를 합친 뒤 다음 Phase를 시작한다.
> 시험을 먼저 쓰고 실패(RED)를 본 뒤 만든다. `specs/compare-all/tdd-log.jsonl`은 훅이 스스로 적는다(Files에 넣지 않고 손대지 않음).
> 시험 자료의 의원 · 원장님 · 환자 이름과 숫자는 모두 지어낸 값이다. 새 패키지 없음 · 도우미/확장 판 없음.
> 이 명세에 없는 화면 글자 · 카드 값이 필요해지면 만들지 말고 총괄에게 묻는다.

| Phase | TASK | 한 줄 |
|---|---|---|
| 1 | TASK-1 | SQL 파일 하나 — 관리자 읽기 함수 둘 + 자르기 도우미 + 권한 시험 |
| 1 | TASK-2 | 통계 탭 자료 모으기 순수 함수 꺼내기(동작 그대로) |
| 1 | TASK-3 | 그리기 부품에 같은 눈금 선택 칸 |
| 1 | TASK-4 | 공통 모양 · 가운데값/높음·낮음/줄 세우기 · 까닭 |
| 1 | TASK-5 | 기간 · 숫자 글 · 화면 글자 |
| 1 | TASK-6 | 새 함수 부르는 저장소 모듈 |
| 2 | TASK-7 | 탭마다 읽을 것 목록 |
| 2 | TASK-8 | 의원 하나의 줄 → 통계 탭 자료(어댑터) |
| 2 | TASK-9 | 칸 값: 요약 8 · 매출 16 |
| 2 | TASK-10 | 칸 값: 환자 15 · 재방문·끊김 14 |
| 2 | TASK-11 | 칸 값: 진료·처방 9 · 운영·예약 12 |
| 2 | TASK-12 | 칸 값: 원장님 15(원장님 한 분 포함) |
| 3 | TASK-13 | 89개 모음 · 표 줄 만들기 |
| 3 | TASK-14 | 불러오기 훅(세 의원씩 · 기억 · 실패 · SQL 없음) |
| 3 | TASK-15 | 표 부품(붙는 머리 · 옆으로 밀기 · 화면 읽기) |
| 3 | TASK-16 | 펼친 줄 부품(의원 카드 · 같은 눈금) |
| 3 | TASK-17 | 고르기 부품(지역 · 기간 · 견줄 의원 · 바로가기) |
| 3 | TASK-18 | SQL로 자른 조각과 통계 탭 숫자가 같은지 시험 |
| 4 | TASK-19 | 새 표 구역(탭 줄 · 띠 · 표 아래 글 · 상태) |
| 4 | TASK-20 | 옛 세 표 설명 글 · 고른 의원 없음 |
| 5 | TASK-21 | 잇기 · 옛 파일 지우기 · ADR · 시안과 글자 맞춤 |

**같은 Phase 파일 겹침 확인**: Phase 1(TASK-1 `supabase/*` / TASK-2 `stats/board/sources*` · `useBoardSources.ts` / TASK-3 `stats/board/viz/*` / TASK-4 `compare/stats/{types,math,reasons}*` / TASK-5 `compare/stats/{period,fmt,texts}*` / TASK-6 `lib/storage/{compareRows,snapshots}*`) · Phase 2(TASK-7 `plan*` / TASK-8 `source*` · `testParts.ts` / TASK-9~12 `cells/<탭>*` 각자) · Phase 3(TASK-13 `cells/index*` · `rows*` / TASK-14 `useCompareStats*` / TASK-15 `StatsTable*` / TASK-16 `OpenRow*` · `openViz*` / TASK-17 `Picks*` / TASK-18 `supabase/*` · `source*`) · Phase 4(TASK-19 `StatsSection*` / TASK-20 `RankTable*` · `PayTable*` · `SalesTable*`) · Phase 5(TASK-21 하나). 겹침 없음.
**나란히 하는 묶음(일꾼 2~3명)**: Phase 1 = TASK-1 혼자 길다 · (2 → 3) · (4 → 5 → 6). TASK-4의 `types.ts`를 먼저 합치면 5 · 6이 편하지만 꼭 기다리지 않아도 된다. Phase 2 = (7 → 8) · (9 → 11) · (10 → 12). Phase 3 = (13 → 18) · (14 → 17) · (15 → 16). Phase 4 = 19 · 20.
**Phase를 건너 같은 파일**: `supabase/migrations/20261212000000_compare_all.sql`(TASK-1이 만들고 TASK-18이 시험에서 드러난 만큼만 고침) · `stats/source.ts`(TASK-8 → TASK-18) · `stats/types.ts`(TASK-4가 만들고 뒤 TASK는 읽기만) · `stats/testParts.ts`(TASK-8이 만들고 뒤 TASK는 읽기만).
**다른 갈래와 겹칠 수 있는 파일**: `src/components/stats/board/useBoardSources.ts` · `viz/Charts.tsx` · `docs/ADR.md` · `CLAUDE.md` — 합칠 때 운영 갈래 최신을 먼저 받는다.
**마무리(TASK 아님)**: 큰 고침(SQL · 통계 탭 공통 부품)이라 `ssk-finish-check`대로 `tsc --noEmit` · `npm run lint` · `npm run build` · 전체 시험 한 번 · `src/guardrails.test.ts` · 화면 사진(PC 너비 1440만, 로그인 없이 가짜 자료로 시안 다섯 상태) · 최종 검토 한 번.
**사용자 단계**: 배포 앞에 `20261212000000_compare_all.sql`을 Supabase에 붙여 한 번 실행한다(안 해도 다른 화면은 그대로이고 새 표 자리에 안내만 나온다).

# Phase 1

## TASK-1: SQL — 관리자 읽기 함수 둘과 자르기 도우미
- Phase: 1
- AC: AC-12501.1, AC-12501.2, AC-12501.3, AC-12501.4, AC-12501.5, AC-12502.1, AC-12502.2, AC-12502.3, AC-12502.4, AC-12502.5, AC-12503.1, AC-12503.2, AC-12503.3, AC-12503.4, AC-12503.5, AC-12503.6, AC-12504.1, AC-12504.2
- REQ: REQ-12501, REQ-12502, REQ-12503, REQ-12504
- Files: supabase/migrations/20261212000000_compare_all.sql, supabase/compareAll.rls.test.ts
- Tests: supabase/compareAll.rls.test.ts
- TDD: required
- 메모: design.md §4 그대로. 시험 꼴은 `supabase/adminCalendarSlots.rls.test.ts`(PGlite, 앞 모든 migration → 이 파일 두 번). 문지기 차례와 오류 글은 `admin_rows`(20261124000000_admin_view.sql)에서 글자 그대로. 머리말에 다른 migration처럼 실행 방법 · 무엇을 왜 · 여러 번 돌려도 같음을 적는다. 저장본은 한 번에 조각 하나(`p_part`). 자른 칸은 §4-3 "빈 모양" 표 그대로이고, 조각 열둘을 하나씩 부른 몸이 `validateSnapshotRow`를 지나는 시험(AC-12502.3 — 앞 기간 없음 · 머문 시간 칸 없음 · 부위 null 변형 포함)과 세 줄씩 끊어 읽는 시험(AC-12503.6)을 여기서 쓴다. 개인정보 시험은 이름 · 차트번호 · 메모 · 직원 이름 자리에 알아볼 글을 넣고 모든 종류 · 조각 답을 글자로 모아 찾는다. 지금 함수 · 표는 건드리지 않는다.

## TASK-2: 통계 탭 자료 모으기 순수 함수 꺼내기
- Phase: 1
- AC: AC-12506.4, AC-12517.1(모으기 쪽)
- REQ: REQ-12506, REQ-12517
- Files: src/components/stats/board/sources.ts, src/components/stats/board/sources.test.ts, src/components/stats/board/useBoardSources.ts
- Tests: src/components/stats/board/sources.test.ts
- TDD: required
- 메모: `boardSources` · `reportSources` · `withYtd` · `savedExports` · `exportSources`와 그 비공개 순수 도우미(emrOf · mergeDays · bitBody · wideBody · doctorsOf · namesByCount · staffMonths · ytdSpan · ytdOf · spanOf)를 React · Supabase import 없는 새 파일로 글자 그대로 옮기고 훅 파일이 다시 내보낸다. **옮기지 않는 것**: `boardWithAppts`(`listAppts(supabaseBrowser(), …)`를 부름) · `readExportSources`(저장본 · 매출을 읽음)는 Supabase를 쓰므로 훅 파일에 그대로 둔다. `sources.test.ts`는 새 파일에 supabase · React import가 없는지도 본다. 쓰는 곳(StatsScreen 등)의 import는 그대로. `useBoardSources.test.ts`는 고치지 않고 돌려 지나야 한다(AC-12506.4). 비교가 쓸 수 있게 매출 · 목표 · 수납 · 예약 '보이는 모양'을 만드는 셈이 다른 훅 안에만 있으면 이 파일에 순수 함수로 옮기지 말고 총괄에게 알린다(TASK-8이 지금 공개 함수로 만든다).

## TASK-3: 그리기 부품에 같은 눈금 선택 칸
- Phase: 1
- AC: AC-12514.2, AC-12514.3
- REQ: REQ-12514
- Files: src/components/stats/board/viz/scale.ts, src/components/stats/board/viz/scale.test.tsx, src/components/stats/board/viz/Viz.tsx, src/components/stats/board/viz/Charts.tsx, src/components/stats/board/viz/Blocks.tsx
- Tests: src/components/stats/board/viz/scale.test.tsx
- TDD: required
- 메모: design.md §11. `Viz`의 선택 칸 `scale?: VizScale | null`을 막대 · 쌓은 막대 · 증감 막대 · 선 · 작은 선 · 가로 막대 · 칸 그림과 탭(탭마다)에 넘긴다. 지금 시험(`Viz.test.tsx` · `Series.test.tsx` · `HBars.test.tsx` · `Table.test.tsx` · `renderCard.test.tsx` · `BoardCard.test.tsx` · `scripts/build-board-viewer.test.ts`)은 고치지 않고 지나야 한다. `public/board-viewer.js`는 빌드가 만드는 파일이라 커밋하지 않는다.

## TASK-4: 공통 모양 · 가운데값 · 까닭
- Phase: 1
- AC: AC-12512.1, AC-12512.2, AC-12512.4(차례 셈), AC-12512.5(셈), AC-12510.1, AC-12510.5
- REQ: REQ-12512, REQ-12510
- Files: src/components/admin/compare/stats/types.ts, src/components/admin/compare/stats/math.ts, src/components/admin/compare/stats/math.test.ts, src/components/admin/compare/stats/reasons.ts, src/components/admin/compare/stats/reasons.test.ts
- Tests: src/components/admin/compare/stats/math.test.ts, src/components/admin/compare/stats/reasons.test.ts
- TDD: required
- 메모: design.md §3 · §8 · §9. 흐린 칸(`late`)은 가운데값 · 높음/낮음에서 없는 것으로 치고 줄 세울 때 둘째 무리다. `reasons.test.ts`는 `stats/board/fixtures`와 `blankSources`로 일곱 모델 파일의 빈 상태(자료 없음 · 옛 도우미 · 의사랑 · 원장님 한 분 · 목표/광고비/진료시간/근무표/재고/예약/수납일지/묶음 없음)를 만들어 모르는 글이 없는지 본다.

## TASK-5: 기간 · 숫자 글 · 화면 글자
- Phase: 1
- AC: AC-12506.3, AC-12508.2(날짜 글 · 1월), AC-12508.3(옛 달 판정), AC-12509.8, AC-12510.8(늦음 판정), AC-12516.2(달 정하기), AC-12518.1(글자 표)
- REQ: REQ-12506, REQ-12508, REQ-12509, REQ-12510, REQ-12516, REQ-12518
- Files: src/components/admin/compare/stats/period.ts, src/components/admin/compare/stats/period.test.ts, src/components/admin/compare/stats/fmt.ts, src/components/admin/compare/stats/fmt.test.ts, src/components/admin/compare/stats/texts.ts, src/components/admin/compare/stats/texts.test.ts
- Tests: src/components/admin/compare/stats/period.test.ts, src/components/admin/compare/stats/fmt.test.ts, src/components/admin/compare/stats/texts.test.ts
- TDD: required
- 메모: 기간은 통계 탭 `boardPeriod` · `wantOf` · `statsChoiceOf` · `rangeOf`를 부르기만 한다(새 날짜 셈 없음, 날짜는 `lib/analytics/dates.ts`). `compareRange`(design.md §6-3 표)는 여섯 기간 모두 `lastDay`와 `comparePeriod(…).range.to`가 같은지, `isLate`는 여섯 기간의 `isStale`과 같은 답인지(지난달보다 앞 달만 다름, §9)를 시험한다. `fmt.ts`는 design.md §7 끝의 글 꼴 열 가지(`stats/board/format.ts`의 버림을 씀). `texts.test.ts`는 `docs/mockups/compare-all/index.html`을 읽어 요구사항 '화면 글자' 1표의 글 조각이 시안에 있는지 견준다.

## TASK-6: 새 함수 부르는 저장소 모듈
- Phase: 1
- AC: AC-12505.1, AC-12505.2, AC-12505.3
- REQ: REQ-12505
- Files: src/lib/storage/compareRows.ts, src/lib/storage/compareRows.test.ts, src/lib/storage/snapshots.ts
- Tests: src/lib/storage/compareRows.test.ts
- TDD: required
- 메모: 꼴은 `lib/storage/adminRows.ts`(rpc · 1,000줄씩 · `missing` = PGRST202 · 42883 · 서버 글 옮기지 않음). 저장본은 조각 하나씩 부른다(`readSnapshotPart`). 저장본 줄 검사는 `snapshots.ts`의 `savedOf`를 내보내 그대로 쓴다(다른 바뀜 없음, `snapshots.test.ts`는 고치지 않음). 시험은 가짜 클라이언트를 `deps`로 넣는다.

# Phase 2

## TASK-7: 탭마다 읽을 것 목록
- Phase: 2
- AC: AC-12507.1, AC-12507.3(읽기마다 열쇠), AC-12507.6, AC-12507.7
- REQ: REQ-12507
- Files: src/components/admin/compare/stats/plan.ts, src/components/admin/compare/stats/plan.test.ts
- Tests: src/components/admin/compare/stats/plan.test.ts
- TDD: required
- 메모: design.md §5 표. 순수 함수(네트워크 없음). 저장본은 조각 하나가 읽기 하나이고 `id`는 `snapshot|{열쇠}|{조각}`이다(여러 조각을 한 읽기로 묶지 않음). `sales_code_totals`는 고른 기간만(앞 기간을 넣으면 실패하는 시험). 날 범위 자르기(400 · 800일), 작년 1월 1일 앞부분 따로, 옛 달 · 1월 · 12달의 앞 기간을 시험한다. 의사랑이면 뺄 것을 고르는 함수도 여기 둔다. 같은 뜻의 읽기는 탭이 달라도 `id`가 같아야 기억이 이어진다.

## TASK-8: 의원 하나의 줄 → 통계 탭 자료
- Phase: 2
- AC: AC-12506.1(통째 저장본으로), AC-12506.5, AC-12506.6, AC-12507.3(탭 차례와 상관없음), AC-12510.3(의사랑 자료 모양), AC-12510.8(저장본 · 달 조각 끝 날), AC-12517.2
- REQ: REQ-12506, REQ-12507, REQ-12510, REQ-12517
- Files: src/components/admin/compare/stats/source.ts, src/components/admin/compare/stats/source.test.ts, src/components/admin/compare/stats/testParts.ts
- Tests: src/components/admin/compare/stats/source.test.ts
- TDD: required
- 메모: design.md §6 차례 1~8. `testParts.ts`는 지어낸 의원 넷(비트 여러 분 · 비트 한 분 · 의사랑 · 늦은 저장본)의 줄 모음으로 뒤 TASK도 쓴다(`stats/board/fixtures`에서 만들 수 있는 것은 거기서). 시험은 같은 줄로 통계 탭 길(`composeSnapshot` → `boardSources` → `collectAll` → `cardModel`)과 견줘 카드마다 큰 숫자 · 글 · 변화 · 첫 그림이 같은지 본다. 예외는 요구사항 AC-12506.1의 여덟 가지를 `testParts.ts`의 표 하나로 두고(TASK-18도 불러 씀), 표에 없는 카드가 다르면 실패하게 한다. c9 · 최근 12달 · 올해 누적은 AC-12506.5대로 (가) 실제 통계 탭 자료로는 무엇이 다른지 (나) 같은 자료를 넣으면 같은지를 둘 다 본다. `testParts.ts`에는 12월 8일까지만 저장한 의원(늦은 저장본)도 하나 넣는다. board 조각은 조각마다 온 줄을 §6-1대로 합친 뒤 넘기고, 한 달을 볼 때 기간 조각과 달 조각이 같은 열쇠로 와도 섞이지 않는지 본다. 식을 새로 짜지 말고 지금 공개 함수를 부른다.

## TASK-9: 칸 값 — 요약 8 · 매출 16
- Phase: 2
- AC: AC-12509.3, AC-12509.7, AC-12506.2
- REQ: REQ-12509, REQ-12506
- Files: src/components/admin/compare/stats/cells/summary.ts, src/components/admin/compare/stats/cells/summary.test.ts, src/components/admin/compare/stats/cells/revenue.ts, src/components/admin/compare/stats/cells/revenue.test.ts
- Tests: src/components/admin/compare/stats/cells/summary.test.ts, src/components/admin/compare/stats/cells/revenue.test.ts
- TDD: required
- 메모: design.md §7 표 그대로(꼴 · 방향 · 작은 글 · 값 · `snap` · `old` · `uis`). 시험 자료는 `stats/board/fixtures/summary.ts` · `revenue.ts`. 모델에 큰 숫자가 있으면 그 값, 없으면 `data.slices`의 지금 값에서 고르거나 나누기만 한다. c85 끝난 달은 어댑터가 넣은 목표를 쓴다(여기서 달을 고르지 않음). c11은 의사랑에서 `uis: false`. c16은 저장본을 쓰지 않는다(`snap: false` · `old: 'month'` — `data.slices.revenue.material`에서 고름). c9는 12달 코드 매출이 든 자료로, 값 있는 달이 하나뿐이면 `셀 것 없음`.

## TASK-10: 칸 값 — 환자 15 · 재방문·끊김 14
- Phase: 2
- AC: AC-12509.4, AC-12509.7, AC-12506.2, AC-12511.2(c34)
- REQ: REQ-12509, REQ-12506, REQ-12511
- Files: src/components/admin/compare/stats/cells/patients.ts, src/components/admin/compare/stats/cells/patients.test.ts, src/components/admin/compare/stats/cells/retention.ts, src/components/admin/compare/stats/cells/retention.test.ts
- Tests: src/components/admin/compare/stats/cells/patients.test.ts, src/components/admin/compare/stats/cells/retention.test.ts
- TDD: required
- 메모: 시험 자료는 `stats/board/fixtures/patients.ts` · `retention.ts`. c38은 끊긴 환자 합이 0이면 `90일 뒤 셈`. 달 카드(c32 · c33 · c35 · c36 · c37)는 모델이 고른 달을 쓰고 작은 글의 달과 다르면 칸 작은 글에 그 달을 적는다.

## TASK-11: 칸 값 — 진료·처방 9 · 운영·예약 12
- Phase: 2
- AC: AC-12509.5, AC-12509.7, AC-12506.2
- REQ: REQ-12509, REQ-12506
- Files: src/components/admin/compare/stats/cells/rx.ts, src/components/admin/compare/stats/cells/rx.test.ts, src/components/admin/compare/stats/cells/ops.ts, src/components/admin/compare/stats/cells/ops.test.ts
- Tests: src/components/admin/compare/stats/cells/rx.test.ts, src/components/admin/compare/stats/cells/ops.test.ts
- TDD: required
- 메모: 시험 자료는 `stats/board/fixtures/rx.ts` · `ops.ts`. c43의 `view`는 그 의원 고른 처방(`CellInput.picks`)으로 거른 표를 내고, 고른 것이 없으면 `셀 것 없음`이다. c96 구간 이름은 지금 모델의 이름.

## TASK-12: 칸 값 — 원장님 15
- Phase: 2
- AC: AC-12509.6, AC-12509.7, AC-12506.2, AC-12511.1, AC-12511.2, AC-12511.3
- REQ: REQ-12509, REQ-12506, REQ-12511
- Files: src/components/admin/compare/stats/cells/people.ts, src/components/admin/compare/stats/cells/people.test.ts
- Tests: src/components/admin/compare/stats/cells/people.test.ts
- TDD: required
- 메모: design.md §7 '원장님 15'와 그 아래 글(원장님 한 분 여덟 장은 `people.single`만 바꾼 사본으로 같은 모델을 다시 부름). 통계 탭 모델(`models/people.ts`)은 고치지 않는다. 시험은 원장님 여러 분 · 한 분 · 옛 도우미 · 목표 없음.

# Phase 3

## TASK-13: 89개 모음 · 표 줄 만들기
- Phase: 3
- AC: AC-12509.1, AC-12509.2, AC-12510.2, AC-12510.3, AC-12510.4, AC-12510.6(칩 정하기), AC-12510.7(까닭 모으기), AC-12510.9(날짜 칩 · title 정하기), AC-12510.10, AC-12512.3(값), AC-12512.5(표 줄에서), AC-12513.1(차례 · 개수)
- REQ: REQ-12509, REQ-12510, REQ-12512, REQ-12513
- Files: src/components/admin/compare/stats/cells/index.ts, src/components/admin/compare/stats/cells/index.test.ts, src/components/admin/compare/stats/rows.ts, src/components/admin/compare/stats/rows.test.ts
- Tests: src/components/admin/compare/stats/cells/index.test.ts, src/components/admin/compare/stats/rows.test.ts
- TDD: required
- 메모: `index.test.ts`는 `BOARD_ITEMS`와 번호를 견주고, 이 명세의 design.md §7 표를 읽어 꼴 · 방향 · 작은 글 · 의사랑 22 · 옛 달 31+6 · 원장님 한 분 8을 견준다. `rows.test.ts`는 `testParts.ts`의 네 의원으로 표 줄 전체와 머리 칸(`headsOf`)을 만든다.

## TASK-14: 불러오기 훅
- Phase: 3
- AC: AC-12507.2, AC-12507.3, AC-12507.4, AC-12507.5, AC-12515.1(의원마다 상태), AC-12515.2(실패 · 다시), AC-12515.3(missing)
- REQ: REQ-12507, REQ-12515
- Files: src/components/admin/compare/stats/useCompareStats.ts, src/components/admin/compare/stats/useCompareStats.test.tsx
- Tests: src/components/admin/compare/stats/useCompareStats.test.tsx
- TDD: required
- 메모: design.md §5 · §12. 읽기 함수는 인자로 받을 수 있게 해(`deps`) 시험이 답 차례를 쥔다. 꼴은 지금 `useCompareData.ts`(세 의원씩 · 늦은 답 버리기). 기억은 훅 안 `useRef`(모듈 전역 · 브라우저 저장소 금지)이고 열쇠는 의원 + `step.id`다. `compareSources`에는 지금 탭의 `comparePlan` 읽기만 넘긴다(다른 탭에서 받아 둔 조각을 섞지 않음). 나눠 온 의원의 `collectAll`은 의원마다 한 번만 셈한다.

## TASK-15: 표 부품
- Phase: 3
- AC: AC-12510.9(그리기), AC-12510.10(흐린 칸 그리기), AC-12512.3(누르기), AC-12512.4(누르기), AC-12513.2, AC-12513.3, AC-12513.4, AC-12513.5, AC-12513.6
- REQ: REQ-12510, REQ-12512, REQ-12513
- Files: src/components/admin/compare/stats/StatsTable.tsx, src/components/admin/compare/stats/StatsTable.test.tsx
- Tests: src/components/admin/compare/stats/StatsTable.test.tsx
- TDD: required
- 메모: design.md §10과 시안 `index.html`의 `.cx*` 치수. 받는 것은 `TableRow[]` · `HospitalHead[]`(상태 칩 · 날짜 칩 · title) · 의원 목록 · 줄 세우기 상태 · 펼친 번호 · 손잡이 · `renderOpen(row)`. 읽기 · 셈 없음. 색은 토큰만, 폰 모양 없음. 의원 2 · 6 · 10 · 30곳 시험.

## TASK-16: 펼친 줄 부품
- Phase: 3
- AC: AC-12514.1, AC-12514.2(의원끼리), AC-12514.4, AC-12514.5, AC-12514.6
- REQ: REQ-12514
- Files: src/components/admin/compare/stats/OpenRow.tsx, src/components/admin/compare/stats/OpenRow.test.tsx, src/components/admin/compare/stats/openViz.ts, src/components/admin/compare/stats/openViz.test.ts
- Tests: src/components/admin/compare/stats/OpenRow.test.tsx, src/components/admin/compare/stats/openViz.test.ts
- TDD: required
- 메모: design.md §11. `openViz.ts` = 그려도 되는 custom 열쇠 목록 · 표로 바꿀 다섯 · 눈금 안내를 붙일지 · 변화 글을 보일지(순수). 시험은 통계 저장소 모듈 부름이 0번인지도 본다. 변화 글은 지금 `Delta` 부품.

## TASK-17: 고르기 부품
- Phase: 3
- AC: AC-12508.1, AC-12508.2, AC-12508.3, AC-12508.4, AC-12508.5
- REQ: REQ-12508
- Files: src/components/admin/compare/stats/Picks.tsx, src/components/admin/compare/stats/Picks.test.tsx
- Tests: src/components/admin/compare/stats/Picks.test.tsx
- TDD: required
- 메모: 지금 `ComparePickers.tsx`(지역 · 달 고르기 · 바로가기 · '지역 모름' 안내)를 바탕으로 새 파일에 쓰고 기간 단추 · 견줄 의원 · 스크롤 따라 켜지는 불을 더한다. 옛 파일은 그대로 두고 TASK-21이 지운다. 달 목록 규칙은 `lib/admin/compare/months.ts` 그대로.

## TASK-18: SQL로 자른 조각과 통계 탭 숫자가 같은지
- Phase: 3
- AC: AC-12506.1(자른 조각으로), AC-12502.3, AC-12502.5(크기), AC-12503.3(앱 셈과 같음), AC-12503.4(앱 셈과 같음)
- REQ: REQ-12506, REQ-12502, REQ-12503
- Files: supabase/compareAllCut.rls.test.ts, supabase/migrations/20261212000000_compare_all.sql, src/components/admin/compare/stats/source.ts, src/components/admin/compare/stats/source.test.ts
- Tests: supabase/compareAllCut.rls.test.ts
- TDD: required
- 메모: PGlite에 `testParts.ts` · `stats/board/fixtures`의 통째 저장본을 넣고, `comparePlan`이 정한 부름(조각 하나씩)으로 받은 줄 → `compareSources` → 카드 89개를, 통째 몸으로 만든 통계 탭 카드와 견준다(여섯 기간 가운데 한 달 · 30일 · 12달, 의원 여러 분 · 한 분). 예외는 `testParts.ts`의 표를 그대로 불러 쓴다 — c39는 예외가 아니라 원장님별 · 치료별 막대까지 같아야 하고, c102 · c53b · c53d는 표(`fallback`)로 견준다. 어긋나면 design.md §4-3대로 SQL이 남기는 칸을 늘린다(`people.staff` · 시행자 나눔은 안 됨). 처음부터 모두 지나면 일부러 칸 하나를 비운 몸으로 시험이 잡는지(RED)를 먼저 보인다.

# Phase 4

## TASK-19: 새 표 구역
- Phase: 4
- AC: AC-12513.1, AC-12510.6, AC-12510.7, AC-12512.4([원래대로] · 탭 바꾸기), AC-12515.1, AC-12515.2, AC-12515.3, AC-12515.4, AC-12515.5
- REQ: REQ-12510, REQ-12512, REQ-12513, REQ-12515
- Files: src/components/admin/compare/stats/StatsSection.tsx, src/components/admin/compare/stats/StatsSection.test.tsx
- Tests: src/components/admin/compare/stats/StatsSection.test.tsx
- TDD: required
- 메모: 탭 줄 · 줄 위 띠(범례 · 줄 세우는 중 · 모두 접기) · 표 · 펼친 줄 · 표 아래 글(흐린 숫자 풀이 포함) · 빈 화면 · 못 읽은 의원 · SQL 없음 안내를 잇는다. 셈은 `buildRows` · 읽기는 `useCompareStats`. 카드 틀은 지금 `StatsCard`(id `cmp-side`).

## TASK-20: 옛 세 표 설명 글
- Phase: 4
- AC: AC-12516.1, AC-12516.2, AC-12516.3
- REQ: REQ-12516
- Files: src/components/admin/compare/RankTable.tsx, src/components/admin/compare/RankTable.test.tsx, src/components/admin/compare/PayTable.tsx, src/components/admin/compare/PayTable.test.tsx, src/components/admin/compare/SalesTable.tsx, src/components/admin/compare/SalesTable.test.tsx
- Tests: src/components/admin/compare/RankTable.test.tsx, src/components/admin/compare/PayTable.test.tsx, src/components/admin/compare/SalesTable.test.tsx
- TDD: required
- 메모: 선택 칸 둘(달 안내를 붙일지 · 고른 의원이 없는지)만 더하고 `monthText`는 `stats/period.ts` 것을 쓴다. 칸 · 숫자 · 줄 세우기는 그대로. `RankTable.test.tsx`의 '폰 전용 모양(max-md:)이 없다' 파일 목록이 `ComparePickers.tsx`를 글로 읽으므로 여기서 `stats/Picks.tsx`(TASK-17이 만듦)로 바꾼다 — 안 바꾸면 TASK-21이 옛 파일을 지울 때 그 시험이 깨진다. 다른 시험 줄은 고치지 않는다.

# Phase 5

## TASK-21: 잇기 · 옛 파일 지우기 · ADR · 글자 맞춤
- Phase: 5
- AC: AC-12508.1, AC-12508.4(세 표 함께), AC-12515.3, AC-12516.1, AC-12516.3, AC-12516.4, AC-12517.1, AC-12517.2, AC-12518.1, AC-12518.2
- REQ: REQ-12508, REQ-12515, REQ-12516, REQ-12517, REQ-12518
- Files: src/components/admin/compare/ComparePage.tsx, src/components/admin/compare/ComparePage.test.tsx, src/components/admin/compare/useCompareData.ts, src/components/admin/compare/useCompareData.test.tsx, src/components/admin/compare/ComparePickers.tsx, src/components/admin/compare/ComparePickers.test.tsx, src/components/admin/compare/CompareStats.tsx, src/components/admin/compare/CompareStats.test.tsx, src/components/admin/compare/CompareCells.tsx, src/components/admin/compare/CompareCells.test.tsx, src/components/admin/compare/statsInput.ts, src/components/admin/compare/statsInput.test.ts, src/lib/admin/compare/load.ts, src/lib/admin/compare/load.test.ts, src/lib/admin/compare/rank.test.ts, src/lib/admin/compare/uis.ts, src/components/stats/viewSums.test.ts, src/app/(app)/admin/compare/page.test.tsx, docs/ADR.md, docs/ARCHITECTURE.md, docs/UI_GUIDE.md, plan.md, CLAUDE.md
- Tests: src/components/admin/compare/ComparePage.test.tsx, src/components/admin/compare/useCompareData.test.tsx, src/lib/admin/compare/load.test.ts
- TDD: required
- 메모: design.md §13(바뀌는 지금 파일) · §15(ADR 초안, 번호는 `docs/ADR.md` 끝 번호 다음 — 합칠 때 운영 갈래 최신을 보고 정함). 옛 파일 여덟(`CompareStats` · `CompareCells` · `statsInput` · `ComparePickers`와 시험)은 지운다. 지우기 앞에 `grep -rnE "ComparePickers|CompareStats|CompareCells|statsInput" src supabase scripts e2e`로 남은 자리가 이 TASK의 Files뿐인지 본다(명세를 쓸 때 찾은 것: 글로 읽는 시험은 `RankTable.test.tsx` 하나 → TASK-20, import는 `viewSums.test.ts` · `useCompareData*` · `ComparePage.tsx` → 여기). CLAUDE.md는 ADR-046·047 예외 줄의 '의원 비교는 정의자 함수 `admin_rows`로 읽는다'에 새 함수 둘의 이름만 더한다. 마지막에 로그인 없이 가짜 자료로 띄운 화면을 시안 다섯 상태와 나란히 놓고 글자를 한 줄씩 맞춰 본다(다르게 정한 것 표만 예외).
