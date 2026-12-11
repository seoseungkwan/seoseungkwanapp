# list-sql-speed: 장기 미방문 · 마지막 내원 읽기 빠르게 (도우미 0.20.1)

> 2026-12-11 사용자 "우리 웹앱 장기 미방문 명단 불러오는 데 오래 걸리나" → "ㅇㅇ"(고치기 · 도우미 새 판).
> 화면 · 웹 동작 · 답 모양은 바꾸지 않는다. 도우미가 비트에 묻는 SQL 두 개의 '이음 방법'만 적어 넣고, 도우미 판을 하나 올린다.

## 배경 (이 PC 비트 DB에서 잰 값, 환자 값은 옮기지 않음)

- 내원(OcmInf) 103,037줄 · 처방(OdrInf) 951,576줄. 모든 센 접수를 환자마다 묶는 데 0.4초.
- 그런데 SQL Server가 '날 수 2 이상 · 마지막 내원일 기간 안' 환자 수를 **1명**으로 어림해, 처방을 붙이는 쪽(LastRx)을 환자마다 다시 묶는 길(Nested Loops 안쪽에 묶기 전체)을 고른다. 처방 이름(SeeMst)까지 붙이면 그 계획이 된다.
- 잰 값: 지금 장기 미방문 SQL은 환자 20명에 8.3초(환자 수에 비례) → 전체 5,239명은 30분 넘음 → 도우미 150초 한도에서 늘 실패. 마지막 내원 SQL(리비짓 꼬리표)도 20명 8.2초 → 전체 7,396명은 늘 실패.
- 이음 세 곳에 `HASH`/`LOOP`를 적은 SQL: 장기 미방문 전체 1.5초(43,145줄 · 5,239명), 마지막 내원 전체 1.7초(66,892줄 · 7,396명). 환자 20명으로 지금 SQL과 견준 결과(모든 칸의 CHECKSUM)가 같다.

## 요구사항

### REQ-11201: 장기 미방문 SQL은 환자마다 다시 묶지 않는다
- AC-11201.1: Given `ListSql.LapsedSql`, When 글을 보면, Then LastRx 안 `Lapsed l`과 `AllVisits v` 이음은 `INNER HASH JOIN`, 처방 `dbo.OdrInf o` 이음은 `INNER LOOP JOIN`, 끝 SELECT의 `LastRx x` 이음은 `LEFT HASH JOIN`이다
- AC-11201.2: Given 같은 글, When 이 세 이음 낱말을 지금 낱말(`JOIN` · `JOIN` · `LEFT JOIN`)로 되돌리면, Then 2026-12-11 운영 판(dda9a3b0)의 `LapsedSql` 글과 한 글자도 같다(칸 · 조건 · 매개변수 · 차례 그대로)
- AC-11201.3: Given 같은 가짜 DB 답, When `contact.targets {kind:'lapsed'}`를 받으면, Then 답(`rows` · 오류 번호)은 지금과 같다(지금 장기 미방문 시험이 그대로 통과)

### REQ-11202: 마지막 내원 SQL도 같다
- AC-11202.1: Given `ListSql.LastVisitSql`, When 글을 보면, Then LastRx 안 `LastVisits l`과 `AllVisits v` 이음은 `INNER HASH JOIN`, 처방 `dbo.OdrInf o` 이음은 `INNER LOOP JOIN`, 끝 SELECT의 `LastRx x` 이음은 `LEFT HASH JOIN`이다
- AC-11202.2: Given 같은 글, When 세 이음 낱말을 되돌리면, Then 운영 판(dda9a3b0)의 `LastVisitSql` 글과 한 글자도 같다. 마지막 내원 SQL이 장기 미방문 SQL 꼴을 따른다는 지금 시험(revisit-sync 9714.1 SQL 시험, 'Lapsed → LastVisits만 다름')도 그대로 맞는다
- AC-11202.3: Given 같은 가짜 DB 답, When `contact.targets {kind:'lastvisit'}`를 받으면, Then 답은 지금과 같다

### REQ-11203: 도우미 0.20.1 판
- AC-11203.1: Given `helper/Directory.Build.props`, Then `<Version>`은 `0.20.1`이고 `LATEST_HELPER`도 `0.20.1`이며 `MIN_HELPER`(0.3.0) · `LIST_HELPER`(0.5.0) · `REVISIT_HELPER`(0.16.0) · 그 밖 기능 판 상수는 그대로다
- AC-11203.2: Given `Precheck.Core.csproj`, Then `System.Text.Json` 판은 `10.0.16`이다(10.0.14의 높은 위험 보안 알림 GHSA-jhxf-6qff-p2jg = NU1903이 경고를 오류로 바꿔 빌드를 막음). net48 빌드와 C# 시험이 NU1903 없이 돈다
- AC-11203.3: Given GitHub 릴리스 `helper-v0.20.1`이 만든 `precheck-helper-latest.json`, When 사이트에 싣으면, Then `public/helper-update/latest.json`은 그 파일과 같다(version `0.20.1`, 릴리스 zip 주소 · sha256 · 서명). 0.19.0 이상 도우미는 이 파일을 보고 스스로 새 판으로 바뀐다

## 범위 밖
- 예약 문자 명단 SQL(`ReservationsSql`) · F/U · 통계 읽기 SQL은 바꾸지 않는다(이번에 재지 않음).
- 화면 글자 · 웹 계산 · 답 모양 · 시간 한도(150초)는 바꾸지 않는다.
- 사이트 배포는 사용자가 "배포해"라고 할 때만.
