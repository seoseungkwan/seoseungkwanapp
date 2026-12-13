# 설계: 청구 탭 SAM점검 (sam-check)

## 1. 흐름
파일 고르기(화면) → 바이트만 Worker(`workers/sam.worker.ts`) → `lib/precheck/sam` 읽기 · 점검 → 보기 모양(`types/sam.ts`)만 화면으로. 네트워크는 화면이 Supabase에서 규칙 설정 · 병원 설정을 읽고 쓰는 것뿐이고 환자 글자는 가지 않는다(ADR-081).

저절로 찾기(REQ-13007): 화면이 한 번 잇기(`samLane.ts`)로 도우미 `sam.latest` → 조각은 통로 포트로 Worker(`samPort.ts`) → Worker가 목록을 검사해 화면으로, 고른 파일은 Worker 안에서 바로 점검. 화면은 스트림 번호만 안다.

## 2. 구성 요소
- `types/sam.ts`: 화면과 Worker가 함께 쓰는 모양. `SamPair {code, dx[], mode: 'need'|'ok'}` · `SamCut {code, reason, dx3, n, amt, day}` · `SamSettings {pairs, cuts}` · `SamResult` · `NoticeResult`.
- `lib/precheck/sam/parse.ts` `parseSam(bytes): SamFile | null`. 줄 = 번호 15바이트 + 종류 2바이트. A 이름 · 주민번호(이름 20바이트 + 숫자 13자리 모양을 찾음, 건강보험 · 자동차보험 자리가 다름), B1 주 · B2 부 · B3 배제(코드 17~23, 날짜 27~35), C 처방(항 16~18, 코드 25~35, 단가 · 일투 · 횟수 · 일수 · 금액), D2 원외처방, E1 · E2 특정내역.
- `lib/precheck/sam/month.ts` `toClaimMonth(files): {month, claims}`. 명세서마다 `Visit` 하나. `chart`는 사람 차례 번호(주민번호 · 이름은 밖으로 안 나감). 처방 목록(catalog)은 파일에 나온 코드로 만들고, 사전에 빌린 이름이 다른 병원 것이 되지 않게 규칙표 코드 묶음 · 약제급여목록 이름만 쓴다.
- `lib/precheck/sam/rules.ts` `samRules(file): {file, used, skipped}`. 돌릴 수 있는 규칙만 남긴 규칙표. 부위를 따지는 규칙 번호 집합도 준다.
- `lib/precheck/sam/pairs.ts`: 병원 짝과 깎인 처방.
- `lib/precheck/sam/sites.ts`: 부위 맞춤표(`SITE_PAIRS`: 부목 · 석고붕대 · 엑스레이 · 견인)와 상병 앞자리 → 부위.
- `lib/precheck/sam/dxNeeds.json`: 약 상병표(성분 정규식 · 쓰임 · 상병 앞자리 · 고시 · 허가사항 주소)와 상병 이름(통계청 분류 이름). 공개 자료만 담는다.
- `lib/precheck/sam/exams.ts`: 검사 · 영상 표(`EXAMS`: 처방 코드 앞자리 · 이름 · 쓰임 · 상병 앞자리 · 보여 줄 상병 · 고시)와 고시 근거(`GOSI`: 번호 · 시행일 · 심평원 책 PDF의 쪽 주소). 척추 · 팔다리 영상은 `sites.ts`의 짝으로 두고 근거만 빌린다. `soft` = 고시에 상병이 없어 '참고'로 낮추는 것, 상병 앞자리가 비면 상병을 보지 않는 검사. 이름도 이 표에서 나와 규칙표의 MRI 규칙(MR-03 · 05 · 06 · 07)이 이름으로 함께 돈다.
- `lib/precheck/sam/needs.ts` `samNeeds(tables, car)`: 처방마다 있어야 할 상병(`SamNeed`) 한 곳. 급여기준(점검 규칙 `required_dx` · `dx_site_match`) · 허가사항(약 상병표) · 부위 맞춤 · 갈래 맞춤을 합쳐 점검 · 파일의 처방 목록 · 찾기가 같이 쓴다.
- `lib/precheck/sam/check.ts` `checkSam(files, tables, settings, sam): SamResult`. 기존 `runRules`를 그대로 부른 뒤 짝 · 깎인 처방을 더하고 묶고 줄 세운다.
- `lib/precheck/sam/notice.ts` `readNotice(bytes, pick?, claims)`: `xlsx`로 첫 자료 시트를 읽어 머리글을 찾는다.
- `lib/precheck/sam/excel.ts`: 결과 → 엑셀 바이트.
- `workers/sam.worker.ts` · `workers/samClient.ts`: 일 종류 `check` · `recheck` · `needs`(처방별 상병 찾기) · `notice` · `excel`. 파일에서 읽은 명세서는 Worker 메모리에만 있고 [비우기]나 화면을 떠나 탭을 닫으면 사라진다. 60초 안에 답이 없으면 `E-SAM-FAILED`.
- `lib/storage/samSettings.ts`: `readSamSettings` · `saveSamSettings(sb, change)`(updated_at 견주기, 부딪히면 한 번 다시).
- 화면: `app/(app)/claim/sam/page.tsx` → `components/claim/sam/SamScreen.tsx`(상태 · 저장), `SamUpload` · `SamNotice` · `SamPairs`, 환자 줄은 `components/claim/rows/SamGroups.tsx` · `SamClaims.tsx` · `NoticeRows.tsx`(울타리). `components/claim/ClaimNav.tsx` = 안쪽 메뉴(청구메모 · SAM점검).
- 도우미 `helper/src/Precheck.Core/Sam/`: `SamFolder`(찾기 · 하나 읽기) · `SamCommands`(`sam.latest`). 폴더는 고정 디스크마다 `HIRA\DDMD\sam\in`(송신 프로그램 설정의 기본값). 앞 80바이트 = `(\d{10})(H010|H011|C010)(\d{8})` 뒤 7~12번째 글자가 진료 연월, 13~18번째가 명세서 수(실제 파일 아홉 개로 확인). 번호(id) = 주소의 SHA-256 앞 16자.
  - 목록 답 `{v:1, found, files:[{id, place:'new'|'sent'|'kept', form, month, claims, at}], locked:[at]}`, 파일 답 `{v:1, data(base64)}`. `at`은 그 PC 시각 `YYYY-MM-DDTHH:mm`.
- `lib/precheck/sam/folder.ts` `readFolder` · `readPicked`: 도우미 답 검사. `workers/samPort.ts`: 통로 포트의 조각 모으기(`patients/assemble`을 같이 씀).
- `components/claim/sam/samLane.ts`: 차례 잡기(`bitLane`) → `openHelper` → hello → 일 하나 → 닫기. `SamFolder.tsx`: 목록 표.

## 3. 돌리지 않는 규칙
- 차트 글이 없으면 '없음'으로 걸리는 것: `documentation` · `prerequisite` 종류, `XR-01`(양측 글) · `VF-01`(진찰 기록) · `CL-15`(차트 없는 내원), 사유 · 기록으로만 풀리는 `drug_requirement`의 `require_any`.
- 일부만 떼는 것: `AG-06`의 투시 기록 조건, `TP-08`의 부위 수 기록 조건(규칙 사본에서 그 칸만 뺀다).
- 실제 청구 파일(이 PC, 1,826건)에 돌려 개수로 확인했다: 빼기 전에는 `VF-01` 397 · `CL-15` 692 · 기록 규칙 2,200여 건이 헛경고였다.
- 자동차보험은 건강보험과 따로 한 번 더 돌린다(`insurance_types` · U항 · 비급여 · 초진 규칙을 빼고 `PH-02`를 켠 규칙표).

## 4. DB
`sam_check_settings(hospital_id pk, pairs jsonb 배열, cuts jsonb 배열, updated_at)`. RLS: 승인된 내 병원 줄만(모두), 보는 중에는 쓰기 없음(restrictive). 글자 합 400,000바이트까지(앱은 짝 300개 · 깎인 처방 800개까지만 둔다). 표만 더하므로 옛 사이트와 같이 돈다.

## 5. 결정과 위험
- 과거 기록으로 상병 짝을 배우지 않는다(사용자). 부위 맞춤표는 심평원 목록이 아니라 부위로 만든 표라 '알림'이다.
- 상병 이름을 보이는 까닭은 빠진 상병을 떠올리게 하려는 것이다. 없는 병을 적게 부추기지 않도록 '환자에게 실제로 있는 상병일 때만'을 늘 함께 보인다.
- 깎인 처방은 상병까지 같을 때만 '알림'이다. 상병을 모르면 '참고'로 낮춰 물리치료 같은 흔한 처방이 목록을 덮지 않게 한다.
- 통보서 모양이 다를 수 있어 칸 고르기를 둔다.
- 자동차보험은 건강보험 규칙 가운데 같은 자료로 판정되는 것만 돈다.
- 저절로 찾기는 폴더를 읽기만 한다. 송신 프로그램이 같은 파일을 쓰거나 지울 수 있게 공유로 연다. 보낸 뒤 파일이 옮겨지면 번호가 달라져 `E-SAM-GONE`으로 끝나고 다시 찾으면 된다.
- 안 보낸 파일이 놓이는 자리는 송신 프로그램 설정(`compatibility.dmd.dir`)으로 확인했다. 이 PC의 그 자리가 비어 있어 실제로 놓인 파일은 아직 못 봤다.
