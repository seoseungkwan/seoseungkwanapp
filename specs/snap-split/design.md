# 설계: 큰 의원의 달마다 통째 저장 — 2년이 너무 많으면 달마다 나눠 읽기

## 흐름
```
AutoUpload.startUpload
  userId = sessionUserId() (한 번, injFill과 같은 값)
  runUpload({ …, injFill: cohortFillOf(userId), snapMode: snapModeOf(userId) })      (AC-10305.1)

runUpload.readAll
  month = monthOf(lastMonthEnd(today))                     ← 달마다 일 읽은 끝의 달
  split = snapMode?.read(month) ∈ {'trying','split'}        (AC-10304.3, 읽기는 readAll 처음에 한 번)
  snap = { sig, marks, lines, split }  → uploadPlan → snapshotTasks(today, { sig, marks, split })
    snap-month 넣음 = !(q12m 다 됨 — 지금 규칙) && !(split && 지난 11달 달 열쇠 모두 snapKeySaved)   (AC-10303.1·2)

snapTask(snap-month)                                        (snap-day는 지금 그대로, AC-10304.9)
  mode = snapMode?.read(month)
  mode ∈ {trying, split} → write(month,'split') → splitRun                  (AC-10304.3)
  그 밖 → write(month,'trying')
         try stream(2년) + load(keep)
           성공 → write(month,null) → 지금 흐름(열쇠마다 · ytd · q12m+wide)     (AC-10304.1)
           E-STATS-TOO-BIG → write(month,'split') → splitRun                   (AC-10304.2)
           그 밖 오류 · 끊김 → 지금처럼 던짐(기억 'trying' 남음 → 다음 run split)   (AC-10304.3)

splitRun                                                     (AC-10304.4~7)
  appts = apptsOf(2년 범위) 한 번
  jobs = 지난 11달 달 열쇠 · todo(snapKeySaved 아님) · 새 달부터
  for job (첫 열쇠 뒤로는 run.over()면 멈춤):
     for window of splitReads(달, read.to):   [넓은, 좁은]
        try stream(window) + load(window, keep) → keyStep(job, checks = 그 load의 checks) → 다음 열쇠
        catch E-STATS-TOO-BIG → 다음 창 / 그 밖(끊김 포함) → 던짐
     두 창 다 TOO-BIG → 건너뜀(tooBig = true)
  ytd · q12m · wide 없음
  tooBig → 끝에 TaskError('E-STATS-TOO-BIG') (session이 오류로 알림)
```

## 결정
- **언제 나눠 읽나**: 2년 읽기가 `E-STATS-TOO-BIG`이거나(김해본) 앞 run이 2년 읽기를 마치지 못했을 때(물금 — 끊김은 오류가 남지 않아 '시도 중' 기억으로 안다)만. 2년 읽기가 되는 의원은 2년 읽기를 마치는 순간 기억을 지워 지금과 같다. 끊김 한 번으로도 그 달은 나눠 읽기로 가지만, 나눠 읽기는 늘 맞는 길(열쇠마다 저장 · 이어 하기)이라 해가 없다. 기억은 달마다 일의 읽은 끝 달 단위라 다음 달 첫 run은 다시 2년 읽기부터 해 본다(의원이 작아졌거나 도우미가 빨라졌을 수 있음).
- **기억은 브라우저 저장소**(신환 따라가기 한 번 채우기 `cohortFill.ts`와 같은 꼴): 서버 표·SQL을 늘리지 않는다. 다른 PC·저장소가 막힌 브라우저는 처음에 2년 읽기를 한 번 더 해 볼 뿐이다(TOO-BIG이면 같은 run에서 나눠 읽기로 넘어감). 값은 달과 방식 글뿐이다.
- **창 크기**: 넓은 창 = 그 달 − 6달 1일 ~ 읽은 끝(지난달 말일). 뒤쪽 끝을 2년 읽기와 같은 읽은 끝으로 두어 '데이터 끝까지' 세는 칸(신환 행방 31일~ · 신환 따라가기 1·2·3·6달 뒤 · 끊긴 환자 · 몇 번까지 받나 끝 날)이 2년 읽기와 같다. 앞쪽 6달은 board 셈이 앞을 보는 가장 긴 창(오래 다니는 환자 최근 6달 `LONG_MONTHS` · 다니는 환자 90일 `ACTIVE_DAYS` · 새로 시작 30일 `START_GAP`)을 담는다. 2년 읽기에서 옛 달은 앞 자료가 더 길게 있어(최대 23달) '처음 온 날'처럼 불러온 범위 전체를 보는 셈은 조금 다를 수 있다 — 2년이 안 되는 의원만이라 받아들인다. 가장 옛 달(그 달 − 6 ~ 지난달 말일)이 약 17달이라 2년의 70% 정도다.
- **좁은 창**(넓은 창도 너무 많을 때): 그 달 − 3달 1일 ~ min(그 달 + 3달 말일, 읽은 끝) — 7달 이하. 매일 일(6~7달 읽기)이 그 의원에서 되므로 거의 늘 된다. 뒤쪽이 짧아 '데이터 끝까지' 칸은 3달 뒤까지만 센다(가장 큰 의원의 옛 달만). 그것도 TOO-BIG이면 그 달은 건너뛰고 오류로 알린다.
- **새 달부터**: 보고 탭 '다른 달'·지난달에 가까운 달이 먼저 생기고, 창도 짧아 빨리 끝난다. 5분 한도에 걸리면 다음 run이 저장 표시(`snapKeySaved`)로 남은 달부터 한다(같은 날 이어 하기 3번 · 다음 날).
- **끝 판단**: 나눠 읽는 달에는 q12m 표시가 생기지 않으므로, 계획이 '지난 11달 달 열쇠가 다 저장됨'을 끝으로 본다(AC-10303.1). 건너뛴 달이 있으면 다음 날 다시 해 본다(그 달만 — 넓은 창 TOO-BIG 뒤 좁은 창).
- **asOf**: 나눠 읽기 줄도 asOf = 읽은 끝(지난달 말일). 저장 표시 · 오래됨(`isStale`) · split·rx 짝 맞춤이 지금 규칙 그대로 맞는다.
- **keyStep 재사용**: 지금 열쇠 한 걸음(`keyStep`)이 2년 load 답의 checks를 클로저로 쓰던 것을 인자로 받게 바꾼다(2년 길은 같은 값을 넘겨 글자 그대로 같은 동작).
- 오류 번호: 2년 읽기의 TOO-BIG은 알리지 않는다(나눠 읽기로 풀었으므로). 나눠 읽기에서 건너뛴 달이 있을 때만 `E-STATS-TOO-BIG`을 그 일 오류로 — `CHUNK_ONLY`가 아니라 session이 그 뒤 일을 멈추지만 달마다 일은 늘 맨 끝이라 남은 일이 없다.

## 인터페이스
- `src/lib/snapshot/split.ts`: `export function splitReads(month: string, readTo: string): [DateRange, DateRange]`
- `src/components/autoUpload/snapMode.ts`: `export const SNAP_MODE_KEY = 'ssk-snap-month-mode'` · `export type SnapMonthMode = 'trying' | 'split'` · `export type SnapMode = { read(month: string): SnapMonthMode | null; write(month: string, mode: SnapMonthMode | null): void }` · `export function snapModeOf(userId: string | null, storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null): SnapMode`
- `plan.ts`: `PlanInput.snap?: { sig; marks; split?: boolean } | null` · `snapshotTasks(today, { sig, marks, split? })`
- `runUpload.ts`: `RunDeps.snapMode?: SnapMode`
- `AutoUpload.tsx`: `startUpload`이 `snapMode: snapModeOf(userId)`를 넘긴다

## 위험
- 나눠 읽기는 달마다 도우미 읽기가 열한 번이라 2년 한 번보다 오래 걸린다(달마다 한 번 · 5분 한도로 나눠짐). 김해본처럼 2년이 안 되는 의원만이다.
- 기억이 'trying'인 채 남는 경우(PC가 2년 읽기 도중 꺼짐)는 그 달 나눠 읽기로 간다 — 숫자는 조금 다를 수 있으나 저장은 된다.
- 같은 의원 두 PC가 서로 다른 방식으로 같은 달을 저장하면 마지막 저장이 이긴다(지금도 PC 사이 겹침은 잡기 `claimUpload`가 막는다).
