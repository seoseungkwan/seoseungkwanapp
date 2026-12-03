# 설계: 시행자 안 보는 종류는 그냥 넣기 (gcal-nostaff)

## 1. 알아보기 (`src/lib/calendar/gtitle.ts` parseTimed)
지금 시행자 칸:
```ts
} else if (!staff) {
  const noGuessKind = kind !== null && look.noStaffKinds.includes(kind.id)
  const byColor = noGuessKind ? [] : sameColor
  if (byColor.length === 1) { …color }
  else if (past) staffBy = 'none'
  else staffProblem = noGuessKind ? 'no-staff' : 'no-staff-color'
}
```
바꿈: `else if (past || noGuessKind) staffBy = 'none'` · `else staffProblem = 'no-staff-color'`.
- 모르는 표시(`r.unknownMark`)는 앞 갈래라 그대로 `bad-mark`(AC-9501.3).
- `FixReason`의 `'no-staff'`와 `fixReasonText` 글은 DB에 남은 옛 줄 때문에 둔다(새로 만들지 않을 뿐).
- 이 함수를 쓰는 곳(받기 pull·처음 가져오기 importRead와 미리 보기 표 ImportRows·ImportPreview·다시 알아보기 reread·고쳐야 할 판 fixParsed·설정 보기 상자 kindExamples)은 고치지 않고 따라온다. 그 시험·가짜 자료(testData.ts) 가운데 '앞으로 충격파 = no-staff 고쳐야 할 것'을 기대하던 줄만 새 결과로 고친다.
- 하나 고침: `src/lib/calendar/gsync.ts` decideMapped(구글 제목이 바뀐 짝 있는 예약). 다시 알아본 예약이 `staffId` null이고 그 종류가 `look.noStaffKinds`에 있고 웹앱 줄에 시행자가 있으면, 시행자 세 칸은 `set` 하지 않고 `how = { ...a.gHow, staff: mapped.gHow?.staff ?? 'picked' }`로 둔다(웹앱에서 만든 줄은 `gHow` null — 사람이 고른 시행자라 'picked', AC-9501.4). 그 밖은 지금 그대로.

## 2. 맞춤 때 저절로 넣기 (`src/lib/gcal/pull.ts`)
```ts
/** 열린 시간 고쳐야 할 것 가운데 지금 설정으로 예약이 되는 것을 넣고 지운다(gcal-nostaff REQ-9502). 넣은 수 */
export async function settleFixes(deps: GcalDeps, link: GcalLink, parts: GcalParts): Promise<number>
```
- `pullOnce`에서 `markOk` 뒤, `followOffColor` 앞뒤 어디든 한 번: `const settled = await settleFixes(deps, link, parts).catch(() => 0)` → 결과 `changed: run.changed + settled`.
- 안: `store.listFixes('open')` → `!fix.allDay`만 → 저장 칸으로 구글 일정을 다시 만든다(fixApply.fixEvent와 같은 꼴: summary = gTitle, start/end = 그날 시작~끝 localStamp, colorId = G_COLOR_ID[gColor], updated = gUpdated) → `parseGoogleEvent(ev, ctx)`(ctx = PullRun과 같은 SyncCtx 재료: staff·kinds·people·look·arrival·linkedOn).
- `type === 'appt'`면 `newApptRow({ ...appt, gEventId, gTitle, gUpdated, colorFrom: 'google', gKeepTitle: true, gFrom: 'pull' })` → `store.insertAppts([row])` → `sent > 0`이면 `store.deleteFix(fix.id)`, 아니면 둔다(AC-9502.3).
- 줄마다 따로 try: 한 줄 실패가 다른 줄을 막지 않게. 목록 읽기 실패는 0(AC-9502.4).
- 넣기는 (병원, g_event_id) 겹치면 건너뛰는 저장 함수라 두 PC가 함께 받아도 한 줄. 겹쳐 건너뛴 것도 `sent`에 들어가 그 고쳐야 할 줄은 지운다(예약은 이미 있음). 다른 PC의 받기가 그 사이 고쳐야 할 줄을 다시 쓰면 다음 받기의 이 일이 같은 길로 지운다.
- 날짜로 거르지 않는다(이은 날 전 줄도 [예약표에 넣기]처럼 넣음, AC-9502.1).
- 컴포넌트 층(fixApply)을 lib에서 부르지 않는다 — 일정 다시 만들기는 pull.ts 안 작은 함수로 둔다.

## 3. 설정 글 (labels)
- `src/components/gcalSettings/colors/labels.ts` NO_TEXT: `noStaffKinds`·`noStaffKindsHelp`·`noStaffHelp` (AC-9503.1·9503.2 글 그대로).
- `src/components/gcalSettings/import/labels.ts` BAND.kinds (AC-9503.3).
- StaffKinds.tsx·ImportPreview.tsx는 글 상수를 그대로 쓰므로 고치지 않는다.

## 글 시안 (설정 '② 시행자·종류' > '구글 제목에 글이 없을 때', 바뀌는 줄만)
```
시행자 글이 없는 예약   예: 8456 윤모의 도수 30분
  [v] 일정 색이 한 사람의 시행자 색이면 그 사람으로 봐요
  색으로도 모르면 지난 1년 예약은 시행자 없이 가져오고, 앞으로의 예약은 '고쳐야 할 구글 예약'으로
  남아요('시행자 안 보는 종류'는 그냥 넣어요). 예: 분홍(플라밍고) 6230 정샘플 → (현) 이수현.

시행자 안 보는 종류   예: 5521 최시안 (4000타)
  [도수] [자보도수] [■충격파] [주사] [진료]      ← 누른(■) 종류 = 시행자 안 봄
  고른 종류는 구글 제목에 시행자 글이 없으면 시행자 없이 그냥 넣어요(지난 예약·앞으로의 예약 모두).
  일정 색으로 시행자를 짐작하지 않아요(색이 종류 색이라서). 고르지 않은 종류는 시행자를 봐요.
```

## 위험
- 목록에 든 종류는 앞으로 시행자 빈 예약이 생긴다 → 그 예약은 시행자별 색·겹침 확인이 없다(사용자가 고른 것). 지난 예약에서 이미 쓰는 모양이라 화면은 그대로 그린다.
- 받기마다 열린 고쳐야 할 것을 한 번 읽는다(작은 표, 2~5분마다 한 번).
