# 설계: 청구메모 처방별 필요 상병

## 개요
병원이 처방마다 정한 상병을 SAM점검 병원 짝(`sam_check_settings.pairs`)의 need 짝으로 저장한다. 짝에 선택 칸 `grade`를 더한다(jsonb 안이라 스키마는 그대로). 청구 화면이 짝을 읽어 점검 설정 `pairs`로 Worker에 넘기고, Worker는 규칙이 맡은 처방을 그 규칙으로만 본다

## 구성 요소
- `src/types/sam.ts`: `OwnGrade = Grade | '추천'`, `SamPair.grade?`
- `src/types/precheck.ts`: `CheckSettings.pairs?`, `Finding.dxNeed?`(걸린 처방 코드 · 있어야 할 상병), `DxIssue.own?`
- `src/lib/precheck/ownDx.ts`(새 파일, 환자 자료 구역, 순수 계산): 규칙 모양(`OWN_CODE` · `OWN_DX`), `ownRules` · `readPairs` · `readOwnRule` · `putRule` · `dropRule` · `ruleFor` · `preferredCode`, 진료 하나를 보는 `ownVisit`(맡은 처방 · 경고 · '상병 없음' 줄)
- `src/lib/precheck/needFindings.ts`: 진료마다 `ownVisit`. 필수 상병 규칙 결과는 맞는 급여 줄이 모두 맡은 처방이면 빼고, 아니면 `dxNeed`를 싣는다. 표 점검은 맡은 처방을 건너뛴다
- `src/workers/precheck/jobs.ts`: `checkParts`가 바뀐 결과를 적용하고 묶음 · 합계를 다시 센다. `claimView`는 맡은 처방의 상병 확인 줄을 빼고 '추천' 줄을 더한다. `readCheckSettings`는 배열이 아닌 `pairs`를 받지 않는다
- `src/lib/storage/samSettings.ts`: 짝 거르기가 `OWN_CODE` · `OWN_DX`와 `grade`를 쓴다
- `src/lib/precheck/settingsChanged.ts`: 묶음에 `ownRules(pairs)`를 더해 견준다
- 화면: `components/claim/rows/OwnDxForm.tsx`(적는 칸), `rows/FindingRows.tsx`([필요 상병 추가]), `rows/VisitDetail.tsx`('추천' 줄은 정한 상병), `ResultStep.tsx`(`직접:` 번호 숨김), `OwnDxPanel.tsx`(목록), `ClaimScreen.tsx`(읽기 · 저장 · 다시 점검)

## 데이터 흐름
청구 화면 → Supabase `sam_check_settings`(원장 RLS, 처방 코드 · 상병 코드 · 등급뿐) → 점검 설정 `pairs` → Worker. 환자 자료는 그대로 PC 밖으로 나가지 않는다. 적는 칸의 '이 진료의 상병' 단추는 상병 코드만 칸에 넣는다

## 결정과 트레이드오프
- 표를 새로 만들지 않고 SAM점검 짝을 같이 쓴다: 스키마 바꿈이 없고, 두 점검이 같은 목록을 본다. SAM점검 '우리 의원 짝'에도 보이고, 그쪽은 등급 없이 '있어야 해요'로 본다
- 필수 상병 규칙만 뺀다. 부위 대조 · 기록 규칙은 그대로라 같은 처방에 그 경고는 남을 수 있다
- 짝을 못 읽어도 점검은 한다(마지막으로 읽은 짝): 표가 없거나 서버가 잠깐 안 될 때 청구 점검이 멈추지 않게
- 목업 승인 없이 구현했다: 2026-12-15 사용자가 "통과하면 바로 배포해"로 정했다

## 위험
- 사람이 넓게 정하면(앞 글자 하나 'M') 필요한 경고가 빠진다: 칸에 '환자에게 실제로 있는 상병일 때만'을 늘 보인다(ADR-081)
- 실제 의원 자료로는 보지 못했다(지어낸 자료 시험만)
