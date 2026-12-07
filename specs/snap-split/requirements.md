# 요구사항: 큰 의원의 달마다 통째 저장 — 2년이 너무 많으면 달마다 나눠 읽기

> 기능 ID: `snap-split` · 형식: 요구사항은 `### REQ-10301: 제목`, 수용 기준은 `- AC-10301.1: Given/When/Then`.
> 각 AC 는 테스트 하나 이상으로 검증되어야 하며, 테스트 이름에 AC ID 를 넣는다.
> 시안 없음: 화면이 바뀌지 않는다(`AutoUpload`는 아무것도 그리지 않는다). 도우미·확장·SQL 바뀜 없음, 사이트만.

## 배경 / 목표
- 2026-12-07 사용자: 통계 보고 탭 [다른 달 ▾]이 다른 병원(물금·김해본)에서 모든 달 '· 저장 안 됨'이다(양지바른은 됨). "고쳐".
- '다른 달'은 그 병원 비트 PC 저절로 올리기의 달마다 통째 저장(`snap-month`, stats-snapshot REQ-4203 · stats-board AC-10007.3)이 남긴 달 열쇠(m01~m12) board 줄이 있는 달만 고를 수 있다(stats-board AC-10028.1).
- 사용자가 돌린 SQL(`auto_upload_status` + `stats_snapshots` 병원별 줄 수, 12-07 14시):
  - 양지바른: 달 board 12 · 전체 70줄 — 됨.
  - 김해본: 마지막 성공 12-07 12:34, **오류 `E-STATS-TOO-BIG`(12:34)**, 전체 17줄 · 달 board 1 = 매일 일(이번 달 · q90d · q30d · q7d × bit · split · rx · board + all report)만. 달마다 일의 2년 읽기(`monthRead`, 이번 달 − 23달 1일 ~ 지난달 말일)가 도우미 진료 줄 상한(`StatsRows.MaxRows` 700,000)을 넘어 매일 같은 자리에서 실패한다.
  - 물금: 마지막 성공 12-07 11:07, 오류 칸 비어 있음, 전체 17줄 · 달 board 1 — 달마다 일이 한 열쇠도 저장하지 못했다. 오류 칸은 뒤 run이 덮어써 같은 까닭(너무 많음)인지, 2년 읽기가 길어 숨김 · 비트 화면에 끊긴 것(끊김은 오류로 남지 않음)인지 모른다. 둘 다 고친다.
- 목표: 2년을 한 번에 읽지 못하는 의원은 그 달에 한해 달 열쇠를 **열쇠마다 작은 창으로 나눠 읽어** 저장한다. 2년 읽기가 되는 의원(양지바른)은 지금과 글자 그대로 같다.

## 범위 밖
- 도우미 상한(700,000줄)·도우미 SQL·확장 바꾸기, 도우미 새 판.
- 나눠 읽는 의원의 올해 누적(`ytd`)·최근 12달(`q12m`)·all wide 줄: 2년(작년 같은 기간)이 있어야 해 저장하지 않는다(그 의원 관리자 보기의 '최근 12달' · '올해 누적'은 지금처럼 저장본 없음).
- 매일 일(`snap-day`, 6달 읽기)·매출·통계 조각·치료 현황 일은 바꾸지 않는다.
- 화면(보고 탭 '다른 달' 목록 · 저장 안 됨 글)은 바꾸지 않는다 — 달 board 줄이 생기면 지금 코드 그대로 고를 수 있다.
- 나눠 읽기로 센 달 숫자는 2년 읽기와 아주 같지는 않다(앞쪽 자료가 6달까지만 있음 — design.md '결정'). 2년 읽기가 안 되는 의원만 나눠 읽는다.

### REQ-10301: 나눠 읽는 창 (`src/lib/snapshot/split.ts`)
- AC-10301.1: Given 달 'YYYY-MM'와 달마다 일의 읽은 끝(지난달 말일), When `splitReads(month, readTo)`를 부르면, Then 두 창을 차례로 준다 — 넓은 창 = (그 달 − 6달)의 1일 ~ 읽은 끝, 좁은 창 = (그 달 − 3달)의 1일 ~ min((그 달 + 3달)의 말일, 읽은 끝). 예: 읽은 끝 2026-11-30이면 '2026-11' → 넓은 2026-05-01~2026-11-30 · 좁은 2026-08-01~2026-11-30, '2026-01' → 넓은 2025-07-01~2026-11-30 · 좁은 2025-10-01~2026-04-30
- AC-10301.2: Given 고리 안 지난 11달(달마다 일의 달 열쇠) 어느 달이든, When 두 창을 셈하면, Then 두 창 모두 그 달 열쇠의 센 기간과 견줄 기간(앞 달)을 다 담고(첫날 ≤ 견줄 기간 첫날, 끝 ≥ 그 달 말일) 날 수가 도우미 한 번 읽기 한도(`MAX_READ_DAYS` 800일) 이하다

### REQ-10302: 이 브라우저의 달마다 일 방식 기억 (`src/components/autoUpload/snapMode.ts`)
- AC-10302.1: Given 로그인 사용자 id, When `snapModeOf(userId, storage)`의 `write(month, mode)`로 'trying' 또는 'split'을 쓰면, Then 브라우저 저장소 칸 `ssk-snap-month-mode:{사용자 id}`에 `{"month":"YYYY-MM","mode":…}`(환자 자료 없음)가 들고, 같은 달의 `read(month)`가 그 값을 준다. 다른 달이면 `read`는 null이다(달이 바뀌면 다시 2년 읽기부터). `write(month, null)`은 칸을 지운다
- AC-10302.2: Given 저장소가 막혔거나(꺼내기·읽기·쓰기가 던짐) 사용자 id가 null, When 읽고 쓰면, Then 던지지 않고 이 쪽 메모리(사용자 id마다, null은 한 칸)로 기억한다. 저장소 칸 글이 모양이 틀리면(JSON 아님·달·방식이 틀림) null이다

### REQ-10303: 계획 — 나눠 읽는 달은 달 열쇠가 다 저장되면 끝 (`src/lib/autoUpload/plan.ts`)
- AC-10303.1: Given `uploadPlan` 입력 `snap.split` 참(이 달 기억이 'trying'·'split'), When 통째 저장 할 일을 정하면, Then 달마다 일(`snap-month`)은 지금 규칙(표시 열쇠 q12m bit · board)으로 다 됐거나, 고리 안 지난 11달 달 열쇠 모두가 이번 읽기 끝(지난달 말일)까지 bit · board 저장 표시가 있으면(`snapKeySaved`) 넣지 않고, 아니면 넣는다
- AC-10303.2: Given `snap.split`이 없거나 거짓, When 할 일을 정하면, Then 지금 규칙 그대로다(매일 일 규칙은 split과 상관없이 그대로)

### REQ-10304: 달마다 일 — 2년이 안 되면 달 열쇠마다 나눠 읽기 (`src/components/autoUpload/runUpload.ts`)
- AC-10304.1: Given 이 달(달마다 일 읽은 끝의 달) 기억이 없을 때, When 달마다 일을 시작하면, Then 기억에 'trying'을 쓰고 지금처럼 2년을 읽는다. 2년 읽기(stats.rows 묻기 + Worker load)를 마치면 기억을 지우고(null) 그 뒤는 지금과 같다
- AC-10304.2: Given 2년 읽기가 `E-STATS-TOO-BIG`으로 실패, When 그 답을 받으면, Then 기억을 'split'으로 쓰고 같은 일 안에서 나눠 읽기(AC-10304.4)로 넘어간다. 이 실패는 그 일의 오류로 알리지 않는다
- AC-10304.3: Given 이 달 기억이 'trying'(앞 run이 2년 읽기를 마치지 못함 — 숨김 · 비트 화면 · 그 밖 오류로 끊김) 또는 'split', When 달마다 일을 시작하면, Then 2년을 읽지 않고 기억을 'split'으로 두고 나눠 읽기만 한다. 계획(AC-10303.1)도 같은 기억으로 `split` 참을 받는다. 2년 읽기가 `E-STATS-TOO-BIG`이 아닌 오류로 실패하면 지금처럼 그 오류로 다룬다(기억은 'trying'으로 남아 다음 run이 나눠 읽는다)
- AC-10304.4: Given 나눠 읽기, When 돌면, Then 예약 탭 예약을 2년 범위로 한 번 읽고, 고리 안 지난 11달 달 열쇠 가운데 이번 읽기 끝까지 bit · board가 다 저장되지 않은 열쇠만(`snapKeySaved`) **새 달부터** 하나씩: 그 달 넓은 창(AC-10301.1)으로 stats.rows를 묻고 Worker에 남긴 뒤(keep) 지금 열쇠 한 걸음과 같게 sections · split을 묻고 열쇠 줄을 저장하고 board를 묻고 board 줄을 저장한다. 저장 줄의 asOf는 2년 읽기와 같은 읽은 끝(지난달 말일), checks는 그 창 load 답의 것이다. 예약은 지금처럼 그 열쇠 기간 + 견줄 기간만 싣는다
- AC-10304.5: Given 나눠 읽기에서 넓은 창이 `E-STATS-TOO-BIG`, When 그 답을 받으면, Then 좁은 창으로 다시 묻고, 그것도 `E-STATS-TOO-BIG`이면 그 열쇠를 건너뛰고 다음 열쇠로 간다. 건너뛴 열쇠가 하나라도 있으면 그 일 끝에 `E-STATS-TOO-BIG`을 그 일의 오류로 알린다(그 전 열쇠 저장은 남음)
- AC-10304.6: Given 나눠 읽기, When 달 열쇠를 다 했으면, Then ytd · q12m 열쇠 줄과 all wide 줄은 묻지도 저장하지도 않는다
- AC-10304.7: Given 나눠 읽기, When 열쇠 사이마다, Then 지금처럼 끊김 · 5분 한도(`RUN_MS`)를 보고 넘었으면 남은 열쇠를 둔다(다음 run이 저장 표시로 이어 한다). 숨김 · 비트 화면 끊김은 지금처럼 그 자리에서 멈춘다(기억은 'split' 그대로)
- AC-10304.8: Given `deps.snapMode`가 없는 옛 호출, When 달마다 일, Then 기억 없이 2년을 읽고, `E-STATS-TOO-BIG`이면 같은 일 안에서 나눠 읽는다(계획 split은 늘 거짓)
- AC-10304.9: Given 매일 일(`snap-day`), When 돌면, Then 지금과 같다(기억을 읽지도 쓰지도 않음)

### REQ-10305: 앱 틀이 기억을 넘긴다 (`src/components/autoUpload/AutoUpload.tsx`)
- AC-10305.1: Given 저절로 올리기 시작, When `runUpload`를 부르면, Then 로그인 사용자 id(신환 따라가기 한 번 채우기와 같은 세션 읽기)로 만든 `snapModeOf(userId)`를 `snapMode`로 넘긴다
