# 설계: 청구메모와 함께 특정내역 · 상병 넣기

> 기능 ID: `dx-input`

## 개요
있던 명령 둘(`claim.month` · `bit.input`)에 칸만 더한다. 명령 이름이 그대로라 크롬 확장은 새 판이 없다(확장은 이름만 본다). 도우미 0.31.2(`EXTRA_HELPER`)부터 새 칸을 보내고, 낮으면 보내지 않는다(옛 도우미는 모르는 칸으로 묶음 전체를 거절한다).

## 1. 통로 모양
- `claim.month` 답 맨 위: `medicaid: string[]`(보험 51 · 52 내원번호), `lineNotes: [내원번호, 처방코드, 글][]`(PrtRefTyp '2' 또는 원외처방 약의 '3' · PrtRefCod='JX999'). 읽다 실패하면 두 칸 모두 없다
- `bit.input` items: `memo` optional(`extraOnly`일 때만 없어도 된다), `notes?: [{code, text}]`(1~10개, code `^[0-9A-Za-z가-힣_.-]{1,10}$`, text 1~700자), `dx?: string[]`(1~8개, `^[A-Z][0-9A-Z]{2,7}$`), `extraOnly?: bool`
- 묶음 검사(BatchCheck): 한 사람 안에 같은 코드(대소문자 안 가림) 둘 · 글 350자나 700바이트(CP949) 초과 · 제어 문자(줄바꿈 · 탭 말고) · `extraOnly`인데 notes · dx가 없음 · `extraOnly`에 replaces · appends · checkedByHand가 함께 옴 · `extraOnly`가 아닌데 memo가 없음 → E-HELPER-BAD-MESSAGE
- 끝 답 results 줄: `extras?: [{kind: 'note'|'dx', code, state: 'done'|'already'|'skip'|'check', reason?}]`
- `extraOnly` 줄: 넣음이나 이미 있음이 하나라도 있으면 `완료`(reason `특정내역 · 상병 입력`), 모두 넣지 못했으면 `건너뜀`(reason 첫 까닭), 멈춘 사람은 `확인 필요`(reason 멈춘 까닭)

## 2. 도우미 Core (`helper/src/Precheck.Core/Input/Extras/`)
- `ExtrasModels.cs`: `NoteItem{Code, Text}`, `ExtraResult{Kind, Code, State, Reason}`, `VisitExtras{Insurance, Orders(seq, code), Notes(orderSeq, refCode, text), Dx(code, role)}`
- `ExtrasPlan.cs`(순수): `VisitExtras` + 보낸 것 + 오늘 → 넣을 것과 넣지 않을 것(까닭). REQ-18506의 판단은 모두 여기다
- `IExtrasBit`: `Read(item)`(못 읽으면 null) · `KnownDx(codes, day)`(못 읽으면 null). 구현 `BitExtrasReads`는 볼 때마다 `HospitalGate`를 열고 닫는다(BitInputReads와 같은 까닭)
- `IChartExtras`(화면 경계): `StrayWindow()` · `EnterNote(code, text, samePatient)` · `TypeDx(codes, stored, samePatient)` · `SaveChart(samePatient)`. 답은 `ExtraStep{Ok, Skip(까닭), Stop(까닭)}`
- `ExtrasRunner.cs`: 읽기 → 판단 → 특정내역(하나마다: 환자 다시 확인 → 넣기 → DB 확인) → 상병(환자 다시 확인 → 모두 치기 → 저장 → DB 확인). 기다림은 `IWaitClock`
- 화면 판단 규칙(순수, 시험함): `GridPick`(열 제목 → 열 번호, 코드 → 줄, 마지막 글 다음 빈 줄, 좌표 바꾸기), `MenuPick`(이름), `NoteWindowRules`(탭 글 `줄번호단위(코드)` · 구분 JX999), `SaveDialogRules`(제목 `비트U차트` · 정한 글 둘 · 단추 `예(&Y)` `아니요(&N)` → [아니요])
- `InputRunner`: 환자를 열고 확인하는 앞부분을 함께 쓴다. 메모 결과를 입력 기록에 적은 **뒤에** 특정내역 · 상병을 넣는다: 여기서 멈춰도 메모 완료는 남는다. `extraOnly`는 `journal.Mark` · `SaveResults`에서 뺀다. 쓰다 멈춘 사람이 `extraOnly`로 오면 아무도 열지 않고 멈춘다(있던 규칙과 같음)
- `InputBatch.DropReason`: `extraOnly`는 메모 없음 · 확인 표시를 보지 않고 내원 수만 본다

## 3. 도우미 Windows (`helper/src/Precheck.Windows/`)
- `GridCursor.cs`: C1 FlexGrid를 접근성(MSAA)으로 읽는다. 의원 도구 `Precheck.RxKey/GridCursor.cs`를 옮겨 열 제목을 인자로 받게 한다. 칸 글은 코드 견주기에만 쓴다
- `ChartExtras.cs`(`IChartExtras`): 우클릭은 칸 가운데에 마우스로. 메뉴는 새로 뜬 비트 창 안의 접근성 역할 MENUPOPUP을 `accHitTest`로 위에서 아래로 훑어 이름을 모은다(자식 목록은 비어 있다). 항목은 접근성 동작이 아니라 마우스로 누른다: 동작으로 부르면 특정내역 창이 닫힐 때까지 돌아오지 않는다
- 글자 넣기 · 초점 · 편집 칸 확인 · 저장 · 창 감시는 의원 도구 `BitTyper.cs`에서 옮긴다(2026-12-18~21 실제 비트에서 쓴 길). 창 단추는 [예] 대신 [아니요]
- 그림 뜨기는 하지 않는다. 읽은 칸 글은 견주고 버린다

## 4. 웹
- `lib/storage/claimNoteCodes.ts`: `sam_check_settings.note_codes` 읽기 · 저장(`claimRuleHide.ts`와 같은 모양)
- `lib/precheck/extras.ts`(순수): 코드 모양 · 글 길이 · 상병 코드 다듬기 · 칸 열쇠(` note:내원번호|코드`, ` dx:내원번호`) · 넣을 것 고르기
- `lib/precheck/shape.ts`: `medicaid` · `lineNotes` → `ClaimMonth.medicaid?: Set` · `lineNotes?: Map<내원번호, Map<코드, 글>>`
- `workers/precheck/extras.ts` + `jobs.ts`: 화면 → Worker 메시지 `noteCodes` · `noteEdit` · `dxPick`. 적은 글과 고른 상병은 달 칸 `drafts`에, 넣은 것은 `done`에 빈칸으로 시작하는 열쇠로 둔다(붙임 기록과 같은 길. 내원번호와 겹치지 않고 옛 판 웹도 그대로 지나간다). 메모 보기 줄에 `extra: { medicaid, notes: [{code, name, text, inBit}], picks: [{code, name, n, more, on}] }`
- 문구(REQ-18511): `NoteCode.tpl?`. 채우기는 메모 엔진 `noteText(visit, { code, name, tpl })`이 한다(차트에서 부위 · 좌우 · 회차를 읽는 것은 `memo/noteRead.ts`: 메모의 `pickSites`는 줄 전체 · 이웃 줄에서 물려받아 청구 글에는 너그러워 쓰지 않는다. 레벨 표기 `levelGroups` · 골절 `fxOf`는 같이 쓰고, 마지막 메모 보기가 분석해 둔 진료 `learnCache`를 다시 쓴다). 만든 글은 저장하지 않고 볼 때마다 다시 만든다. 작업 파일에는 사람이 고친 글만 두고, 만든 글을 일부러 비운 것은 빈칸 한 자(` `)로 둔다. 고친 글이 만든 글과 같아지면 지운다. 화면 → Worker `noteRemake`(고친 글 버리기 · 비트 글을 문구로 바꾸기) · `notePreview`(보기 한 줄)
- 화면: `components/claim/memo/NoteCodesPanel.tsx`(접힌 칸), `components/claim/rows/ExtraBoxes.tsx`(환자 상세 우리 메모 아래), `InputResults` 줄 아래 특정내역 · 상병 결과
- 체험판은 지어낸 값으로 같은 칸을 보인다

## 5. DB
- `sam_check_settings.note_codes jsonb not null default '[]'`, 배열 · 160,000바이트까지(문구 350자 × 100개, 처음엔 40,000), authenticated에 이 칸의 insert · update만 더한다. 행 정책은 그대로(그 병원 원장만)

## 6. 결정과 트레이드오프
- 새 명령 대신 있던 명령에 칸을 더함: 확장 새 판을 모든 PC에 깔지 않아도 된다
- 같은 코드가 두 줄이면 넣지 않음: 비트 화면 줄과 DB 줄을 확실히 잇지 못한다(7월 이후 도수 441건 가운데 5건)
- 이미 다른 특정내역이 있으면 바꿈(2026-12-22 사용자 "비트에 다른글 있어도 넣게해"): 화면에 비트에 있는 글과 우리 글을 나란히 보인 뒤 사람이 누른다. 창에서는 [추가]가 아니라 [수정]이고, 그 창에 뜬 글이 DB에서 읽은 그 처방의 글과 같을 때만 고친다(다른 줄을 고치지 않게). 원래 글은 그 PC에 남긴다. 비트에서 다시 고친 글은 저절로 되돌리지 않는다
- 오늘 진료에는 상병을 넣지 않음: 수납 전 환자의 [저장]은 접수 화면의 상태를 바꾼다
- 상병이 있을 때만 [저장]: 특정내역은 그 창이 스스로 저장한다

## 7. 위험
- 실제 비트에서 끝까지 넣어 본 적이 없다. 가짜 외래진료실 창으로 확인하고, 올린 뒤 사용자가 한 사람으로 시험한다. 모르는 창 · 확인 안 됨은 모두 멈춘다
