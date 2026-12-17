# 설계: F/U 명단 · 예정 인원을 원장님별로

## 구성 요소
1. 도우미 0.27.0: `Contact/ListSql.cs`에 `VisitDoctorsSql`(내원번호 · 차트번호 · 날 · 진료의 코드)을 더하고 허용 목록에 넣는다. `Contact/ContactDoctors.cs`가 읽고(이름은 통계의 `StatsExtra.DoctorNames`), `ContactTargets.Build`가 followup일 때만 끝에 쓴다. 명령 이름 · 인자는 그대로라 확장은 새 판이 없다
2. `src/workers/patients/jobs.ts` [환자 자료 구역]: `readTargets`가 두 칸을 읽어 `doctors`(책)로 두고, `readVisits`가 내원에 `doctor`를 붙인다
3. `src/types/patients.ts`: `expected` 답에 `doctors?`(지금까지 읽은 기록의 원장님), `ChartVisit` · `FollowupRow` · `UndecidedRow` · `PlanPerson`에 `doctor?`(코드), `FollowupView.doctors?`(코드와 이름), `FollowupFilters.doctor?`, `DayExpect.by?`(원장님마다의 수). 모름은 빈 글자다
4. `src/lib/patients/expect.ts`: `expectMonth`가 원장님을 아는 기록이면 날마다 `by`를 함께 센다. 수만 있고 환자 값은 없다
5. 화면: `components/patients/doctors.ts`(단추 목록 · 이름 · 달 수 바꾸기) · `DoctorPick.tsx`(단추). 고른 원장님은 `PatientsScreen`이 갖고 두 도구에 같이 준다

## 결정과 트레이드오프
- 예정을 적은 내원의 원장님으로 나눈다. 비트 예약의 담당과 다를 수 있지만, 차트에 적힌 예정을 읽는 명단이라 그 글을 쓴 분이 맞다
- 원장님 읽기가 실패해도 명단은 준다. 이 칸은 덧붙이는 것이고 명단이 먼저다
- 환자 줄을 원장님별로 다시 세지 않고 날마다의 수에 나눠 싣는다. 단추를 눌러도 비트나 Worker를 다시 부르지 않는다
- 원장님이 한 분인 의원에는 아무것도 늘지 않는다
- 옛 도우미면 단추가 없다. 0.19.0부터 도우미가 스스로 새 판으로 바뀐다

## 기본값 (화면 글)
- 단추 묶음 이름 `원장님` · `전체` · `OOO 원장님` · 이름이 없으면 `원장님 (코드)` · `원장님 모름`
- 표 칸 이름 `원장님`(줄에는 이름만, 모르면 `–`)
- 예정 인원 안내: `다음 날짜를 적은 원장님으로 나눴어요.`

## 위험
- 접수 때 원장님을 나눠 넣지 않는 병원은 한 분으로만 나온다
- 실제 여러 원장님 병원의 비트로는 시험하지 못했다(이 PC의 비트는 한 분). 지어낸 자료로만 본다
