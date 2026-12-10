# 작업 분할: 의사랑 엑셀 합쳐 보기 (1단계)

> 형식: `## TASK-n: 제목` 아래에 `- Phase:` · `- AC:` · `- REQ:` · `- Files:`(수정 범위) · `- Tests:` · `- TDD:`. 시험 이름에 AC ID를 넣는다.
> 같은 Phase의 TASK는 Files가 겹치지 않아 일꾼 여럿이 나란히 한다(아래 표로 확인). 앞 Phase를 합친 뒤 다음 Phase를 시작한다.
> 새 SQL 없음 · 도우미/확장 판 없음 · 새 패키지 없음. 시험 자료는 가짜 의사랑 엑셀(TASK-2 생성기 · `testBooks.ts`)만 쓴다.
> 마무리 검사는 '작은 고침'이 아니라 큰 고침이다(파서·Worker·환자 자료 구역) — ssk-finish-check 규칙대로 전체 시험은 마무리에서 한 번.

| Phase | TASK | 한 줄 |
|---|---|---|
| 1 | TASK-1 | 공통 모양 · 오류 번호 다섯 · 날 칸/역할 칸 읽기 도우미 |
| 1 | TASK-2 | 가짜 의사랑 엑셀 생성기(한 달치 + 정답) |
| 2 | TASK-3 | 처방 기록(특정처방병명 기록) 읽기 |
| 2 | TASK-4 | 환자별 수납 읽기 + 매출 맞춤 규칙 꺼내기 |
| 2 | TASK-5 | 처방 목록 읽기 + 환자 목록 기간 읽기 |
| 2 | TASK-6 | 창 메모리(UisStore) 합치기 규칙 + 같은 번 정리 |
| 2 | TASK-7 | StatsRowsData v8 만들기 |
| 2 | TASK-8 | caps · 표 상태 · 기간 줄 상태 · 처방 금액 입력 셈 |
| 3 | TASK-9 | 의사랑 합본 쓰기 · 읽기 |
| 3 | TASK-10 | 저장 계획(지금 UisPlan) |
| 3 | TASK-11 | 파일 하나 읽기 merge 모드(classic 그대로) |
| 3 | TASK-12 | 보드 caps 덮개 · 노란 글 상자 · 카드 아래 글 |
| 3 | TASK-13 | 기간 줄 '의사랑 합친 자료' |
| 3 | TASK-14 | 올리기 칸 화면 부품 |
| 4 | TASK-15 | 통계 Worker uis-merge · uis-hapbon 일 |
| 5 | TASK-16 | 통계 탭에 잇기(합치기 · 저장 · 합본 받기 · 주사치료 현황) |
| 6 | TASK-17 | 끝까지 잇는 시험 · 합본 왕복 · 비트 파일 길 맞춰 보기 · ADR |

**같은 Phase 파일 겹침 확인**: Phase 1(TASK-1 `src/types/*`·`src/lib/errors*`·`cells*` / TASK-2 `fixtures/*uisarang*`·`testBooks.ts`·`package.json`) · Phase 2(각자 새 파일 + TASK-4만 `income*`, TASK-5만 `visitPatients*`) · Phase 3(TASK-9 `hapbon/**` / TASK-10 `payload/uisMerge*` / TASK-11 `kind*`·`labels*`·`readFile*` / TASK-12 `board/**`(PeriodLine 빼고)·`types/statsBoard.ts` / TASK-13 `PeriodLine*`·`tabs/statsTabs*` / TASK-14 `uismerge/` 화면 부품) — 겹침 없음.
**Phase를 건너 같은 파일**: `src/lib/parsers/uisarang/testBooks.ts`(TASK-2가 만들고 뒤 TASK는 읽기만) · `src/types/uisMerge.ts`(TASK-1이 만들고 TASK-15가 Worker 메시지 모양을 더함) · `src/components/stats/uismerge/texts.ts`(TASK-14가 만들고 TASK-16은 읽기만).
**다른 갈래와 겹칠 수 있는 파일**: `src/workers/stats/jobs.ts` · `src/types/stats.ts` · `src/components/stats/StatsScreen.tsx` · `src/lib/errors.ts` · `docs/ADR.md` — 합칠 때 운영 갈래 최신을 먼저 받는다.
**마무리(TASK 아님)**: `tsc --noEmit` · `npm run lint` · `npm run build` · 전체 시험 한 번 · `src/guardrails.test.ts` · `git diff d90ef189 -- supabase/` 빈 결과(AC-11112.6) · 화면 사진(PC 너비 1440·1024만, `?` 가짜 자료로 시안 다섯 상태) · 최종 검토 한 번.
**사용자 단계**: SQL 붙여 넣기 없음. 배포 뒤 의사랑 의원 PC에서 design.md §13 목록(예·아니오)을 본다.

# Phase 1

## TASK-1: 공통 모양 · 오류 번호 · 날 칸/역할 칸 읽기
- Phase: 1
- AC: AC-11103.2(날 글자 바꾸기), AC-11103.4(번호), AC-11107.2(번호), AC-11108.10(번호), AC-11114.2(번호)
- REQ: REQ-11103, REQ-11107, REQ-11108, REQ-11114
- Files: src/types/uisMerge.ts, src/types/uisarang.ts, src/types/errors.ts, src/lib/errors.ts, src/lib/errors.test.ts, src/lib/parsers/uisarang/cells.ts, src/lib/parsers/uisarang/cells.test.ts
- Tests: src/lib/errors.test.ts, src/lib/parsers/uisarang/cells.test.ts
- TDD: required
- 메모: `types/uisMerge.ts`에 design.md §2-3 읽은 줄 모양 · `UisMergeRead` · `UisMergedSnapshot`(종류·날 → 줄, rxqty 기간들, codes, first 이력) · `UisCoverage` · `UisCaps` · `FileKey`(`rxlog|paid|dayppl|codes|daysum|rxqty|paysum`) · `UisMergeFileResult` · `UisMergeNotice`를 둔다(Worker 메시지 모양은 TASK-15). 오류 다섯은 requirements.md 표 글자 그대로, `UisRefuseCode`에 셋. `cells.ts`에 `dayOf(cell)`(design.md §2-2 날 글자 → `YYYY-MM-DD`, `lib/analytics/dates.ts`만 부름)과 `findRoles(headerRow, spec)`(역할 → 칸 번호, 후보 둘이면 'twice')를 더한다. 지금 함수는 바꾸지 않는다.

## TASK-2: 가짜 의사랑 엑셀 생성기
- Phase: 1
- AC: AC-11117.1, AC-11117.2, AC-11117.3
- REQ: REQ-11117
- Files: fixtures/make-fake-uisarang.ts, fixtures/make-fake-uisarang.test.ts, fixtures/fake-uisarang/**, src/lib/parsers/uisarang/testBooks.ts, package.json
- Tests: fixtures/make-fake-uisarang.test.ts
- TDD: required
- 메모: 시드 난수(같은 시드 = 같은 바이트)로 2026-11 한 달, 원장 둘(`원장 A`·`원장 B`), 환자 약 300명, 처방 코드 약 40개(묶음 이름 도수·충격파·C-arm·주사·물리가 걸리게), 신규·초진·재진 섞기, 같은 (차트, 날, 코드) 두 줄 · 한 환자 하루 수납 두 줄 · 진찰료만 받은 내원 · 앞 0 차트번호를 일부러 넣는다. 만드는 것: 처방 기록 · 환자별 수납(날 칸 있음/없음 두 판) · 환자 목록(기간, 날 칸 없음) · 처방 목록 · 날 합계(한 달) · 처방량(한 달) · 매출 합계(진료한 날마다 하루 파일) + 정답 JSON(날마다 인원·신규, 처방별 신환·재진, 원장님별 총진료비, 나이대). 이름·주민번호·전화·주소는 `FAKE_TEXTS` 꼴 지어낸 값. `testBooks.ts`에 여러 장 xlsx 바이트(`bookSheets`)와 새 종류 머리 줄 꾸러미를 더한다. `package.json`에 `"fixtures:uis": "tsx fixtures/make-fake-uisarang.ts"` 한 줄만.

# Phase 2

## TASK-3: 처방 기록 읽기
- Phase: 2
- AC: AC-11103.1, AC-11103.2, AC-11103.3, AC-11103.4, AC-11103.5, AC-11103.6(읽기 쪽: 수진자명은 줄의 patient 칸에만)
- REQ: REQ-11103
- Files: src/lib/parsers/uisarang/rxlog.ts, src/lib/parsers/uisarang/rxlog.test.ts
- Tests: src/lib/parsers/uisarang/rxlog.test.ts
- TDD: required
- 메모: `RXLOG_HEAD`(역할 후보 · 없어야 하는 칸)를 내보내 TASK-11이 종류 표에 넣는다. 입력은 격자 + 머리 줄 번호 + 위 꼬리 기간(없으면 null) + today, 출력은 `Body<UisMergeRead>`(지금 `cells.ts`의 ok · badRow 꼴).

## TASK-4: 환자별 수납 읽기 · 매출 맞춤 규칙 꺼내기
- Phase: 2
- AC: AC-11104.1, AC-11104.2, AC-11104.3, AC-11104.4, AC-11112.2(맞춤 규칙 함수)
- REQ: REQ-11104, REQ-11112
- Files: src/lib/parsers/uisarang/paid.ts, src/lib/parsers/uisarang/paid.test.ts, src/lib/parsers/uisarang/money.ts, src/lib/parsers/uisarang/money.test.ts, src/lib/parsers/uisarang/income.ts, src/lib/parsers/uisarang/income.test.ts
- Tests: src/lib/parsers/uisarang/paid.test.ts, src/lib/parsers/uisarang/money.test.ts, src/lib/parsers/uisarang/income.test.ts
- TDD: required
- 메모: `money.ts`의 `uisRevenueRow(date, money, visits)`는 지금 `income.ts` 맞춤 규칙을 그대로 옮긴 것. `income.ts`는 그 함수를 부르게만 바꾸고 지금 `income.test.ts`는 한 줄도 고치지 않고 지나야 한다(시험 추가만 됨). `PAID_HEAD`를 내보낸다.

## TASK-5: 처방 목록 읽기 · 환자 목록 기간 읽기
- Phase: 2
- AC: AC-11105.1, AC-11105.3, AC-11105.4(아래쪽 표 classic 결과 그대로)
- REQ: REQ-11105
- Files: src/lib/parsers/uisarang/codes.ts, src/lib/parsers/uisarang/codes.test.ts, src/lib/parsers/uisarang/visitPatients.ts, src/lib/parsers/uisarang/visitPatients.test.ts
- Tests: src/lib/parsers/uisarang/codes.test.ts, src/lib/parsers/uisarang/visitPatients.test.ts
- TDD: required
- 메모: `visitPatients.ts`는 지금 함수(하루 · 나이대 payload)를 그대로 두고 `readVisitPeopleMerge`(기간 · PersonRow 줄 + 하루면 age)를 더한다. 주민번호 → 생년월일·성별, 주소 → `toRegion`은 읽는 자리에서. `CODES_HEAD`·`PEOPLE_EXTRA_HEAD`를 내보낸다.

## TASK-6: 창 메모리 합치기 규칙 · 같은 번 정리
- Phase: 2
- AC: AC-11105.2, AC-11106.2, AC-11107.1, AC-11107.2, AC-11107.3, AC-11107.4, AC-11114.4(겹치는 날 규칙)
- REQ: REQ-11105, REQ-11106, REQ-11107, REQ-11114
- Files: src/lib/parsers/uisarang/merge/store.ts, src/lib/parsers/uisarang/merge/store.test.ts, src/lib/parsers/uisarang/merge/batch.ts, src/lib/parsers/uisarang/merge/batch.test.ts
- Tests: src/lib/parsers/uisarang/merge/store.test.ts, src/lib/parsers/uisarang/merge/batch.test.ts
- TDD: required
- 메모: design.md §3-1~§3-3·§3-5. 단위는 날 종류 (종류, 날) · 환자 목록/처방량 기간 덩어리 · 처방 목록 통째. 같은 번 안 파일 차례를 열쇠로 쓰지 않는다(차례 바꾼 두 번 넣기 시험). `add(drop)`은 새 store를 돌려준다(앞 store 그대로). `changed`(저장 대상, 나이대 날 포함)·`notices`·`coverage()`·`snapshot()`을 준다. 지금 `batch.ts`(classic)는 고치지 않는다.

## TASK-7: StatsRowsData v8 만들기
- Phase: 2
- AC: AC-11108.1, AC-11108.2, AC-11108.3, AC-11108.4, AC-11108.5, AC-11108.6, AC-11108.7, AC-11108.8, AC-11108.9, AC-11108.10, AC-11103.6(StatsRowsData에 이름 없음)
- REQ: REQ-11108, REQ-11103
- Files: src/lib/parsers/uisarang/merge/toStatsRows.ts, src/lib/parsers/uisarang/merge/toStatsRows.test.ts
- Tests: src/lib/parsers/uisarang/merge/toStatsRows.test.ts
- TDD: required
- 메모: 손으로 만든 `UisMergedSnapshot`으로 시험하고 결과를 `parseStatsRows(text, {from, to})`(그대로 import, from·to는 `YYYY-MM-DD`)에 통과시킨다. 합본 쓰기(TASK-9)·저장 계획(TASK-10)이 같은 셈을 쓰도록 `peopleOf(snapshot)`(design.md §3-4 사람 값 · 보험구분 · 진료실 · 신규 후보 · newMark · first)와 `derivePatientDays(snapshot)`(patientDays · visits.doctor · insurance · first90)를 내보낸다. 날 없는 환자 목록 덩어리(생성기 기본) · 한 달 덩어리 + 하루 덩어리 겹침 · 신규 후보 둘(이른 쪽만) 시험을 넣는다.

## TASK-8: caps · 표 상태 · 기간 줄 상태 · 처방 금액 입력 셈
- Phase: 2
- AC: AC-11101.6, AC-11101.7, AC-11109.4(상태 쪽), AC-11110.3(조건), AC-11110.4(조건·달 글), AC-11110.6(금액·건수 셈), AC-11111.2, AC-11111.3, AC-11111.4
- REQ: REQ-11101, REQ-11109, REQ-11110, REQ-11111
- Files: src/lib/analytics/uisCaps.ts, src/lib/analytics/uisCaps.test.ts
- Tests: src/lib/analytics/uisCaps.test.ts
- TDD: required
- 메모: `uisCapsOf`·`uisRevenueCodes`(design.md §5-1·§5-2). 셀 날 = 합친 범위 안 일한 날 + 합친 범위 밖 모든 날(lastDay까지) — 기본 `최근 30일`이 11월 합본에 걸치는 시험을 넣는다(part · Worker 보드 null과 같은 조건). 처방량 덮음·금액은 지금 `tileRx`·`sumRxCodes`(`lib/analytics/uisarang.ts`, 고치지 않고 import)로 — 한 달 + 그 안 하루 처방량을 겹쳐 더하지 않는 시험. 순수 셈, 날짜는 `dates.ts`. 글자는 넣지 않고 종류 열쇠·숫자·달 숫자만 돌려준다(글은 화면 `texts.ts`·보드 `uisCaps.ts`가 붙임) — 예외: `payNote`·`rxMonths`는 화면 글 조합에 쓰일 값(기간 이름 · `{M}월`)만.

# Phase 3

## TASK-9: 의사랑 합본 쓰기 · 읽기
- Phase: 3
- AC: AC-11113.3, AC-11113.4(첫 장 모양), AC-11113.5, AC-11114.1, AC-11114.2, AC-11114.3(쓰기→읽기 왕복, snapshot 단위), AC-11115.1
- REQ: REQ-11113, REQ-11114, REQ-11115
- Files: src/lib/parsers/uisarang/hapbon/format.ts, src/lib/parsers/uisarang/hapbon/book.ts, src/lib/parsers/uisarang/hapbon/write.ts, src/lib/parsers/uisarang/hapbon/read.ts, src/lib/parsers/uisarang/hapbon/format.test.ts, src/lib/parsers/uisarang/hapbon/write.test.ts, src/lib/parsers/uisarang/hapbon/read.test.ts
- Tests: src/lib/parsers/uisarang/hapbon/format.test.ts, src/lib/parsers/uisarang/hapbon/write.test.ts, src/lib/parsers/uisarang/hapbon/read.test.ts
- TDD: required
- 메모: design.md §7·§7-1. 첫 장 23칸은 `fixtures/make-fake-fixtures.ts`의 `BIT_HEADER`와 같은지 시험으로 못박는다(상수를 복사하되 시험이 두 목록을 견줌). `isHapbon(bytes)`·`readHapbon(bytes, today)`·`writeHapbon(snapshot, {made, today}) → {bytes, fileName}`. 개인정보 시험은 주민번호·전화·메일·우편번호·번지 주소를 넣은 가짜 snapshot으로 모든 장 모든 칸을 훑는다.

## TASK-10: 저장 계획
- Phase: 3
- AC: AC-11112.1, AC-11112.2, AC-11112.3, AC-11112.4
- REQ: REQ-11112
- Files: src/lib/payload/uisMerge.ts, src/lib/payload/uisMerge.test.ts
- Tests: src/lib/payload/uisMerge.test.ts
- TDD: required
- 메모: `planMergeSave({snapshot, changed, fileOf}) → UisPlan`(design.md §8). 지금 `toUisDayPayload`·`validateUisRxPayload`·`validateUisAgePayload`·`uisRevenueRow`(TASK-4)를 부른다. 나이대는 design.md §8 표(생년월일 없음 → 열째 칸, 칸 합 = 그날 환자 수, 0명 날은 줄 없음) — 지금 `visitPatients.ts` 나이대 규칙과 같은 결과인지 같은 가짜 하루로 견준다. 사람 값·newMark는 TASK-7 `peopleOf`를 쓴다. 계획 JSON에 가짜 차트번호·이름·생년월일·동네가 없는지 훑는다.

## TASK-11: 파일 하나 읽기 merge 모드
- Phase: 3
- AC: AC-11103.1(알아보기), AC-11104.1(income 좁힘), AC-11105.4, AC-11106.1, AC-11106.3
- REQ: REQ-11103, REQ-11104, REQ-11105, REQ-11106
- Files: src/lib/parsers/uisarang/kind.ts, src/lib/parsers/uisarang/kind.test.ts, src/lib/parsers/uisarang/labels.ts, src/lib/parsers/uisarang/labels.test.ts, src/lib/parsers/uisarang/readFile.ts, src/lib/parsers/uisarang/readFile.test.ts
- Tests: src/lib/parsers/uisarang/kind.test.ts, src/lib/parsers/uisarang/labels.test.ts, src/lib/parsers/uisarang/readFile.test.ts, src/workers/readUisFiles.test.ts, src/workers/runUisarang.test.ts
- TDD: required
- 메모: `readUisFile(bytes, today, mode = 'classic')`. classic은 지금 결과와 같다 — `src/workers/readUisFiles.test.ts`·`runUisarang.test.ts`가 고치지 않고 지나야 한다. merge는 새 종류 셋(TASK-3·4·5의 `*_HEAD`) · 기간 아래쪽 표 · 새 종류의 덮는 날(위 꼬리 기간 또는 줄 날짜) · `filtersOk` 건너뜀. 합본 알아보기는 여기서 하지 않는다(Worker 일이 `isHapbon`을 먼저 부름).

## TASK-12: 보드 caps 덮개 · 노란 글 상자 · 카드 아래 글
- Phase: 3
- AC: AC-11110.1, AC-11110.2, AC-11110.3, AC-11110.4, AC-11110.5, AC-11110.7, AC-11110.8, AC-11110.9
- REQ: REQ-11110
- Files: src/types/statsBoard.ts, src/components/stats/board/collect/index.ts, src/components/stats/board/collect/index.test.ts, src/components/stats/board/collect/summary.ts, src/components/stats/board/collect/summary.test.ts, src/components/stats/board/models/index.ts, src/components/stats/board/models/index.test.ts, src/components/stats/board/models/uisCaps.ts, src/components/stats/board/models/uisCaps.test.ts, src/components/stats/board/models/revenue.ts, src/components/stats/board/models/revenue.test.ts, src/components/stats/board/models/patients.ts, src/components/stats/board/models/patients.test.ts, src/components/stats/board/BoardCard.tsx, src/components/stats/board/BoardCard.test.tsx, src/components/stats/board/useBoardSources.ts, src/components/stats/board/useBoardSources.test.ts
- Tests: src/components/stats/board/models/uisCaps.test.ts, src/components/stats/board/models/index.test.ts, src/components/stats/board/collect/index.test.ts, src/components/stats/board/collect/summary.test.ts, src/components/stats/board/models/revenue.test.ts, src/components/stats/board/models/patients.test.ts, src/components/stats/board/BoardCard.test.tsx, src/components/stats/board/useBoardSources.test.ts
- TDD: required
- 메모: design.md §5-2 표. `BoardSources.uis`(선택, 기본 null) · `notes.uisCaps` · `BoardNote.tone?: 'need'`. `collect/summary.ts`의 `emr === 'uisarang'` 셋(c91 `weekOf` · c92 `peersOf` · c87 묶음 건너뛰기)을 `&& src.uis === null`(353줄은 `|| src.uis !== null`)로 — 합친 때 c91·c92가 비트 길로 그려지고 합친 자료가 없으면 `{kind:'uisarang'}` 그대로인 시험. 89 · 77 · 11 · 1 시험은 시안 `C` 표 id·상태를 시험 자료로 옮겨 `registry.ts` 항목과 견준다. 지금 `notes.uisarang` 시험(models 여섯 파일)은 그대로 지나야 한다. `useBoardSources`는 새 입력 `uis`를 그대로 넘기기만 한다.

## TASK-13: 기간 줄 '의사랑 합친 자료'
- Phase: 3
- AC: AC-11111.1, AC-11111.2, AC-11111.3, AC-11111.4
- REQ: REQ-11111
- Files: src/components/stats/board/PeriodLine.tsx, src/components/stats/board/PeriodLine.test.tsx, src/components/stats/tabs/statsTabs.ts, src/components/stats/tabs/statsTabs.test.ts
- Tests: src/components/stats/board/PeriodLine.test.tsx, src/components/stats/tabs/statsTabs.test.ts
- TDD: required
- 메모: `PeriodLine`에 선택 prop `status`(design.md §6-3) · `statsTabs.ts`에 `uisMergeItem({state, missingNames, mergedAt})`(글자는 requirements.md 기간 줄 그대로). prop이 없으면 지금 그림과 같다.

## TASK-14: 올리기 칸 화면 부품
- Phase: 3
- AC: AC-11101.1, AC-11101.2, AC-11101.3, AC-11101.4, AC-11101.5, AC-11101.9, AC-11102.1, AC-11102.2, AC-11102.3, AC-11102.4, AC-11102.5, AC-11102.6, AC-11102.7, AC-11102.8, AC-11107.2(알림 줄 그림), AC-11113.1, AC-11113.6, AC-11115.3
- REQ: REQ-11101, REQ-11102, REQ-11107, REQ-11113, REQ-11115
- Files: src/components/stats/uismerge/UisMergeBox.tsx, src/components/stats/uismerge/FileTable.tsx, src/components/stats/uismerge/GuideRow.tsx, src/components/stats/uismerge/HapbonBox.tsx, src/components/stats/uismerge/MergeResult.tsx, src/components/stats/uismerge/texts.ts, src/components/stats/uismerge/rows.ts, src/components/stats/uismerge/rows.test.ts, src/components/stats/uismerge/UisMergeBox.test.tsx, src/components/stats/uismerge/texts.test.ts
- Tests: src/components/stats/uismerge/rows.test.ts, src/components/stats/uismerge/UisMergeBox.test.tsx, src/components/stats/uismerge/texts.test.ts
- TDD: required
- 메모: props만 받는 부품(상태·Worker·저장 없음). `texts.ts`는 requirements.md '화면 글자'를 한 글자도 다르지 않게 옮기고 `texts.test.ts`가 시안 `index.html`의 `T`·`FILES`·`LATER`·`HAP` 글과 견준다(시안 파일을 읽어 문자열 비교, 시안은 고치지 않음). 결과 줄·ErrorCard는 지금 `components/uisarang/UisResult.tsx` 모양을 따르되 그 파일은 고치지 않는다. 클립보드는 prop으로 받은 `onCopy`가 부른다. `max-md:` 없음.

# Phase 4

## TASK-15: 통계 Worker uis-merge · uis-hapbon 일
- Phase: 4
- AC: AC-11109.1, AC-11109.2, AC-11109.5, AC-11109.6, AC-11107.5, AC-11108.10(메모리 되돌림), AC-11113.2(Worker 쪽 바이트·이름), AC-11114.5(coverage), AC-11115.2
- REQ: REQ-11109, REQ-11107, REQ-11108, REQ-11113, REQ-11114, REQ-11115
- Files: src/workers/stats/uisMerge.ts, src/workers/stats/uisMerge.test.ts, src/workers/stats/jobs.ts, src/workers/stats/jobs.test.ts, src/workers/stats.worker.ts, src/types/stats.ts, src/types/uisMerge.ts, src/workers/statsClient.ts, src/workers/statsClient.test.ts, src/components/stats/useStatsWorker.ts, src/components/stats/useStatsWorker.test.ts
- Tests: src/workers/stats/uisMerge.test.ts, src/workers/stats/jobs.test.ts, src/workers/statsClient.test.ts, src/components/stats/useStatsWorker.test.ts, src/guardrails.test.ts
- TDD: required
- 메모: design.md §1·§9. 차례: 파일마다 `isHapbon` → `readHapbon` / `readUisFile(…, 'merge')` → `settleMergeBatch` → `store.add` → `toStatsRows` → `loadJob`(지금 opts) → `planMergeSave` → 답. 실패·한도 넘음이면 store·memory는 앞 상태. `load`(비트)가 오면 store를 비운다. 답 JSON에 TASK-2 가짜 파일의 차트번호·이름·생년월일·동네가 없는지 훑는 시험(AC-11109.2). `useStatsWorker`에 `uisMerge`·`uisHapbon` 두 함수만 더한다.

# Phase 5

## TASK-16: 통계 탭에 잇기
- Phase: 5
- AC: AC-11101.8, AC-11102.6(접기 규칙 잇기), AC-11109.3, AC-11109.4, AC-11110.6(입력 바꿔 넣기), AC-11110.7, AC-11111.1, AC-11112.5, AC-11113.2(saveFile), AC-11116.1, AC-11116.2
- REQ: REQ-11101, REQ-11102, REQ-11109, REQ-11110, REQ-11111, REQ-11112, REQ-11113, REQ-11116
- Files: src/components/stats/uismerge/useUisMerge.ts, src/components/stats/uismerge/useUisMerge.test.ts, src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/uisMergeWiring.test.tsx, src/components/stats/uisarang/texts.ts, src/components/stats/uisarang/UisStats.test.tsx, src/components/uisarang/placement.test.tsx
- Tests: src/components/stats/uismerge/useUisMerge.test.ts, src/components/stats/uisMergeWiring.test.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/uisarang/UisStats.test.tsx, src/components/uisarang/placement.test.tsx, src/components/stats/injPaper.test.tsx
- TDD: required
- 메모: design.md §6-2~§6-4. 통계 탭 자리만 새 칸(`UisMergeBox`), 대시보드는 옛 칸 그대로. `placement.test.tsx`의 '통계 탭 자리'(AC-8812.1 · AC-8810.9) 시험은 새 칸 기준으로 고치고 대시보드 자리 시험은 건드리지 않는다. 합친 때만 `revenueShown.codes·monthCodes`를 `uisRevenueCodes`로 바꾼다. 합치기가 끝나면 `setLoads` · `setLoadedAt` · `setLoadedOn(today)`를 모두 부른다(`injCard`가 `loads > 0 && loadedOn !== null`을 봄 — 없으면 주사치료 현황이 안 열림). 합본 바이트는 받자마자 `saveFile`에만 넘기고 상태에 두지 않는다. `snapBit`·스냅숏 저장·비트 칩은 의사랑이면 계속 꺼짐을 시험으로 못박는다. 주사치료 현황 문 `!uis || merged`. 빈 화면 글 바꿈.

# Phase 6

## TASK-17: 끝까지 잇는 시험 · 합본 왕복 · 비트 파일 길 맞춰 보기 · ADR
- Phase: 6
- AC: AC-11107.4, AC-11110.5, AC-11112.6, AC-11113.4(비트 파일 길로 읽힘·처방별 신환·재진 같음), AC-11114.3, AC-11114.4, AC-11115.1, AC-11115.2, AC-11117.3
- REQ: REQ-11107, REQ-11110, REQ-11113, REQ-11114, REQ-11115, REQ-11117
- Files: src/lib/parsers/uisarang/merge/integration.test.ts, src/workers/stats/uisMerge.integration.test.ts, docs/ADR.md
- Tests: src/lib/parsers/uisarang/merge/integration.test.ts, src/workers/stats/uisMerge.integration.test.ts, src/guardrails.test.ts
- TDD: required
- 마무리 단계(시험 아님): AC-11112.6은 `git diff d90ef189 -- supabase/` 결과가 비어 있음으로 본다(파일 이름 시험은 두지 않음 — 다른 기능이 SQL을 더하면 늘 깨지므로).
- 메모: TASK-2 생성기 한 달 → Worker uis-merge(파일 차례 두 가지) → 정답과 날마다 인원·신규 · 처방별 신환·재진 · 원장님별 총진료비 · 나이대 대조 → 합본 받기 → 새 Worker에 합본만 → 같은 StatsRowsData · 같은 보드 합계. 합본 첫 장 바이트를 지금 비트 파일 파서(`StatsSource 'file'`)로 읽어 처방별 신환·재진이 합친 자료의 split과 같은지. 9~10월 합본 + 11월 합본 + 11월 원본 한 개 함께 넣기. 같은 번 파일 차례를 바꾼 넣기 두 번이 같은 결과. ADR-074 '의사랑 엑셀을 통계 Worker에서 비트 v8 모양으로 합치고, 합본은 그 PC에만 · 서버는 지금 숫자만'(번호는 합칠 때 확인).
