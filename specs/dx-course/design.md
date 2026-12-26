# 설계: 우리 의원 경험으로 설명하기

## 0. 큰 결정
- **도우미 새 판 없음.** 도우미 0.18.0부터 통계 답(`stats.rows` v7+)에 상병 줄 `extra.dx`가 있다. 통계 Worker가 읽고 그 자리에서 합계만 만든다. 환자 줄은 Worker 밖으로 나가지 않는다
- **새 표 하나** `stats_courses`(병원마다 한 줄). 비트 없는 PC · 폰 · 원장님 방에서도 보여야 해서 합계를 저장한다(사용자 2026-12-25 "한 계정으로 한 것은 어느 PC에서나"). 권한 꼴은 `stats_inj_weeks`(ADR-059)와 같고 데스크 함수는 두지 않는다(ADR-114)
- **통계 화면의 연결을 같이 쓴다.** 비트 통로는 한 창에 하나라 새 연결을 만들지 않는다. `load`에 `keep: false`와 `course`를 실어 메모리를 바꾸지 않는다
- **시작은 대표 상병, 온 날은 어느 자리든.** 한 내원에 상병이 평균 여섯 가지 적힌다. 대표 상병만 세면 다음 내원에 차례가 바뀐 분이 빠지고, 시작까지 어느 자리든으로 하면 곁들여 적은 병이 모두 '새로 오신 병'이 된다
- **앞 90일 · 뒤 12주.** 90일은 90일초진과 같은 자다. 12주가 다 지난 분만 세어 '아직 오는 중인 분'이 적게 온 분으로 섞이지 않게 한다. 달이 바뀔 때까지 같은 숫자다

## 1. 셈 `src/lib/analytics/course/`(순수 함수, 환자 자료 구역)
- `span.ts`: `courseSpan(lastDone) → { span, read }`
- `count.ts`: `countCourse({ dx, rows, span, groups }) → CourseTotals`. 상병 줄을 환자 → 상병 열쇠(앞 세 자리 · 네 자리) → 날로 모아 센다. `middle(hist, share)`가 가운데 · 4분의 1 값을 정한다
- `view.ts`: 저장된 합계 → 화면 글(세 칸 · 다섯 나눔 · 치료 · 끊긴 곳 · 표 · 복사 글). `check.ts`: 읽은 몸 검사(합이 맞지 않으면 버림)
- 몸: `{ v: 1, span, names: { 묶음 열쇠: 이름 }, dx: [{ code, n, visits[], weeks[12], gap, rx: [{ id, people, days }] }] }`. `visits[i]` = i+1번 온 분 수, `weeks[i]` = i+1주째가 마지막인 분 수

## 2. 잇기
- `types/stats.ts`: `StatsLoadRequest.course?: DateRange` · `StatsLoaded.course?: CourseTotals | null`(null = 상병 줄 없는 답)
- `workers/stats/jobs.ts` host.load가 `loadJob` 뒤 `countCourse`를 부른다. `statsClient.requestLoad` · `useStatsWorker.load`는 `course`를 넘기기만 한다
- `lib/storage/courses.ts`: `readCourse()` · `saveCourse(body)`. 실패는 StorageError
- `components/stats/deep/course/useCourse.ts`: 켜질 때 한 번 읽기, 세기(처방 묶음을 이 화면 상태와 따로 읽어 정의와 이름을 함께 굳히기 → 비트 읽기 → 저장 → 화면). 묶음은 5초 · 저장은 20초까지 기다린다

## 3. 화면
- `components/stats/deep/course/`: `CoursePane`(병원 화면) · `CourseFacts`(두 화면이 함께 쓰는 큰 글씨 칸) · `DropCard` · `CourseTable` · `DxPicker` · `ExplainScreen`(새 창)
- `app/(app)/stats/explain/page.tsx`: 앱 틀 위를 다 덮는 화면(`role=dialog`). 문지기 · 탭 켜기/끄기는 `/stats`를 따른다. 체험판에도 있다(지어낸 숫자)
- 상병 이름은 저장소의 상병 이름표(`lib/precheck/sam/dxNames`)를 늦게 불러 쓴다. 못 부르면 코드만 보인다

## 4. DB(관문: 이 SQL을 먼저 넣고 사이트에 올린다)
- `supabase/migrations/20261226230000_stats_courses.sql`: 표 · RLS · 정책 다섯(내 병원 읽기 · 넣기 · 고치기, 보는 의원 읽기, 보는 중 쓰기 없음) · 고친 시각 트리거. 지우기 권한 없음. 몸은 객체 · v 1 · 512KB까지

## 5. 비트와 견주는 길(배포 전, 저장소에 숫자를 넣지 않음)
1. 도우미의 진짜 읽기 → 웹의 진짜 셈으로 이 PC 비트의 합계를 만든다(환자 줄은 메모리에서만)
2. 따로 쓴 SQL이 DB 안에서 상병 · 횟수 · 주 · 묶음마다 사람 수를 세고, 파이썬이 가운데 값을 만든다 → 1과 하나하나 견준다
- 비트에 묻는 것은 진료가 끝난 뒤에 한다
