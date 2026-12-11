# list-sql-speed 설계

## 고칠 곳
- `helper/src/Precheck.Core/Contact/ListSql.cs`의 상수 두 개(`LapsedSql` · `LastVisitSql`)만. `ReadOnlyGuard`는 정해 둔 글자만 통과시키므로(허용 목록 = 이 상수) 따로 고칠 것이 없다. 매개변수 표(`Allowed`)도 그대로다.
- 바꾸는 낱말(두 SQL 같은 자리):
  - `FROM Lapsed l JOIN AllVisits v ON …` → `FROM Lapsed l INNER HASH JOIN AllVisits v ON …` (마지막 내원은 `LastVisits l`)
  - `JOIN dbo.OdrInf o ON o.OdrOcmNum=v.VisitId` → `INNER LOOP JOIN dbo.OdrInf o ON …`
  - `LEFT JOIN LastRx x ON x.PatientId=l.PatientId` → `LEFT HASH JOIN LastRx x ON …`
- 장기 미방문의 `LEFT JOIN dbo.PbsInf b`는 그대로 둔다(이름 · 전화, 차트번호 PK로 찾음).

## 왜 이 방법인가
- 원인은 어림 잘못(환자 수 1명)으로 고른 계획이다. SQL을 다시 짜도(창 함수로 한 번 훑기) 같은 CTE를 두 번 부르면 같은 계획에 빠졌다(2026-12-11 60초 넘김). 결과를 바꾸지 않고 계획만 정하는 이음 힌트가 가장 작고 안전하다.
- 이음 힌트는 쿼리 전체의 이음 차례를 적은 차례로 굳힌다. 적은 차례(묶기 → 내원 해시 → 처방 PK 찾기 → 처방 이름 PK 찾기)가 잰 값으로 가장 빠르다.
- `OPTION (HASH JOIN)`(쿼리 전체)은 SQL Server가 계획을 못 만든다(오류 8622, 상관 하위 쿼리 때문). 그래서 이음 자리마다 적는다.
- 비트 SQL Server 판(10.50 = 2008 R2)에서 이음 힌트는 된다(잰 값으로 확인).

## 시험
- C#(`ListTargets.test.cs` · `LastVisitTargets.test.cs`): 지금 SQL 글을 그대로 맞춰 보는 시험의 기대 글을 새 낱말로 고치고, 힌트 자리 시험(AC-11201.1 · AC-11202.1)과 '되돌리면 운영 판 글과 같다' 시험(AC-11201.2 · AC-11202.2, 운영 판 글은 시험 안에 글자로 둔다)을 더한다. 답 시험(가짜 DB)은 그대로 통과해야 한다.
- 실제 비트 DB 시간은 단위 시험에 넣지 않는다(이 PC 비트에 읽기 전용으로 잰 값은 위 배경에 남김).

## 도우미 판
- 0.20.0 → 0.20.1(고침 판). 판을 글자로 박은 지금 시험들(0.20.0 판 커밋 773087b6이 고친 파일들)을 같은 커밋에서 고친다. 새 명령 없음 · 웹이 새 판을 기다리지 않으니 웹과 판의 차례는 상관없다.
- `System.Text.Json` 10.0.14 → 10.0.16: 10.0.14에 높은 위험 보안 알림이 붙어 NuGet 점검(NU1903)이 경고를 오류로 바꿔 복원 · 빌드가 막힌다(2026-12-10 전체 시험에서 C# 감싸개 274개 실패). 10.0.16은 같은 10.0 줄의 고침 판이다. 바인딩 리디렉트는 빌드가 만든다(App.config 없음).
- 릴리스: 태그 `helper-v0.20.1` → GitHub Actions `helper.yml`이 시험 · net48 빌드 · zip · 서명 · `precheck-helper-latest.json` · 릴리스를 만든다. 그 파일을 `public/helper-update/latest.json`으로 옮겨 커밋하고, 사이트 배포는 사용자가 "배포해"라고 할 때 한다. 배포되면 0.19.0 이상 도우미가 스스로 0.20.1로 바뀐다.

## 위험
- 힌트가 다른 DB(다른 의원, 자료가 훨씬 많음)에서 느려질 수 있다: 해시는 환자 수 크기의 쪽에만 만들고 큰 쪽은 한 번만 훑으므로 위험이 작다(지금은 환자마다 다시 묶음). 처방 LOOP는 PK(OdrOcmNum, OdrSeq) 찾기라 내원 수에 비례한다.
- 운영 판 글을 시험에 글자로 둔다: 앞으로 SQL을 고치면 이 시험도 함께 고쳐야 한다(의도한 잠금).
