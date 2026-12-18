# 작업 분할: 비트 연결 '다른 창' 잘못 뜸 고치기

> 시험 자료는 모두 지어낸 값이다. 웹만 고치고 도우미 · 확장 · DB는 그대로다.
> 바쁨을 받는 기존 시험은 기대를 약하게 하지 않고 '다시 붙기 차례를 다 쓴 뒤'의 같은 결과를 본다.

## TASK-1: 붙자마자 받은 바쁨은 다시 붙어 본다
- REQ: REQ-16101
- AC: AC-16101.1, AC-16101.2, AC-16101.3, AC-16101.4, AC-16101.5
- Files: src/lib/bridge/client.ts, src/lib/bridge/busyRetry.ts, src/lib/bridge/client.busy.test.ts, src/lib/bridge/client.test.ts, src/components/claim/setup/SetupScreen.test.tsx, src/components/claim/useBridge.test.ts, src/components/dashboard/live/BitDashboard.test.tsx, src/components/dashboard/live/readBitDays.test.ts, src/components/patients/PatientsEntry.test.tsx
- Tests: src/lib/bridge/client.busy.test.ts, src/lib/bridge/client.test.ts
- TDD: required

## TASK-2: 뒤에서 도는 일은 다시 붙지 않는다
- REQ: REQ-16102
- AC: AC-16102.1, AC-16102.2, AC-16102.3
- Files: src/lib/bridge/client.ts, src/lib/bridge/workerSink.ts, src/lib/helperLink/connect.ts, src/components/autoUpload/AutoUpload.tsx, src/components/gsheet/auto/GoogleSheetAuto.tsx, src/components/kakao/auto/askLane.ts, src/components/revisit/auto/RevisitAuto.tsx, src/lib/bridge/client.busy.test.ts, src/lib/helperLink/connect.test.ts, src/lib/helperLink/backgroundLanes.test.ts, src/components/autoUpload/AutoUpload.test.tsx, src/components/kakao/auto/AutoMount.test.tsx, src/components/revisit/auto/RevisitAuto.test.tsx
- Tests: src/lib/bridge/client.busy.test.ts, src/lib/helperLink/connect.test.ts, src/lib/helperLink/backgroundLanes.test.ts, src/components/autoUpload/AutoUpload.test.tsx, src/components/kakao/auto/AutoMount.test.tsx, src/components/revisit/auto/RevisitAuto.test.tsx
- TDD: required
