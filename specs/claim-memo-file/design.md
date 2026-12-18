# 설계: 청구 탭 메모 설정 파일 올리기

## 개요
- 읽기 · 합치기 · 받을 글 만들기는 순수 함수(`src/components/claim/memoFile/file.ts`)가 한다. 화면은 `MemoFileBar`가 단추 · 창 · 띠를 맡고, `ClaimEntry`가 청구 제목 줄 오른쪽에 둔다(비트 연결과 상관없이 보임).
- 저장은 설정 › 병원 문구 [저장]과 같은 길이다: 저장 직전 `readHospitalSettings`로 다시 읽고, 보는 중이면 `adminSavePhrases(sb, merged, { before })`, 아니면 `writeHospitalSettings(sb, { phrases: merged, dxLinks: now.dxLinks }, { before })`. before를 넘기므로 memo-auto가 바뀐 칸을 사람 칸으로 적어 저절로 맞추기가 덮지 않는다(AC-10713.8).
- 저장 뒤 `ClaimEntry`가 `ClaimScreen`에 `settingsTick`을 올려 주고, `ClaimScreen`은 결과가 있으면 `recheckNow`로 다시 점검한다(점검은 서버 설정을 다시 읽는다).
- 서버로 가는 것은 지금과 같은 병원 문구 한 줄뿐이고 새 표 · 칸 · SQL은 없다. 환자 자료 구역 울타리는 그대로다.

## 구성 요소 / 인터페이스
1. `file.ts`
   - `MEMO_FILE_KIND = 'ssk-claim-memo-settings'`, `MEMO_FILE_MAX = 1_000_000`
   - `readMemoFile(text: string): { ok: true; phrases: Phrases; hospital: string | null; savedAt: string | null } | { ok: false; why: string; errors: PhraseError[] }`
     - JSON이 아님 → why '파일을 읽지 못했어요. JSON 파일인지 확인해 주세요.'
     - 감싼 모양(`kind` 같음)이면 `phrases`, 아니면 통째를 병원 문구로 본다. 병원 문구가 객체가 아니거나 `TPL` · `CODEMAP`이 없으면 why '청구메모 설정 파일이 아니에요.'
     - `validatePhrases` 실패 → why '설정 칸에 고칠 곳이 있어요.', errors 그대로
   - `keepLearning(file: Phrases, now: Phrases): Phrases`: 학습 쪽 셋을 now 것으로(없으면 뺀다)
   - `memoFileText(phrases, hospital, at: Date): string`: 감싼 모양, 들여쓰기 2
   - `memoFileName(hospital, at: Date): string`: 한국 시각 `YYYYMMDD-HHMM`, 병원 이름의 `\/:*?"<>|`와 앞뒤 빈칸은 뺀다
2. `MemoFileBar.tsx` (`onSaved: () => void`)
   - 병원 이름: 보는 중이면 `useViewing().name`, 아니면 `loadClinicProfile`의 `displayName`(못 읽으면 없음)
   - 파일 고르기(`accept=".json,application/json"`, 숨긴 input) → 크기 검사 → `readMemoFile` → 지금 설정(`readHospitalSettings`, 없으면 `neutralPhrases()`)과 `keepLearning` 뒤 `diffPhrases` → 창 셋 가운데 하나
   - 창 글자는 시안 그대로. 바뀌는 칸 표 칸은 `diffPhrases`의 label · before · after
   - [지금 설정 받기]: `readHospitalSettings` → `memoFileText` → `saveFile`(바이트) · 못 읽으면 띠 대신 창 밖 오류(E-SETTINGS-FAILED)
   - 저장 띠: '메모 설정을 바꿨어요' + '<병원> · 바뀐 칸 n개 · 불러온 청구가 있으면 새 설정으로 다시 점검해요.'
3. `ClaimEntry.tsx`: 제목 줄을 `flex justify-between`으로, 오른쪽에 `<ViewWritable><MemoFileBar onSaved=… /></ViewWritable>`. `ClaimScreen`에 `settingsTick` 넘김
4. `ClaimScreen.tsx`: `settingsTick?: number` — 0보다 크게 바뀌면 `recheckNow.current()`

## 기본값
- 바뀌는 칸 표의 칸 이름 · 값 글자는 `diffPhrases`가 주는 글 그대로다(시안의 예시 글자와 다를 수 있다)
- 저장 띠의 둘째 줄은 시안 '불러온 청구를 새 설정으로 다시 점검했어요.' 대신 '불러온 청구가 있으면 새 설정으로 다시 점검해요.'(띠는 불러온 청구가 있는지 모른다)
- '이 파일은 쓸 수 없어요' 목록은 첫 줄에 까닭 한 줄(예 '설정 칸에 고칠 곳이 있어요.')을 두고, 검사 오류는 칸 경로(예 `TPL.sideStyle`)와 검사 글을 '경로 · 글'로 보인다. 경로는 HTML 도구의 '전체 설정 글'에서 그 칸을 찾는 열쇠다(시안의 쉬운 칸 이름 대신)
- 저장된 병원 문구 줄이 있는데 검사에 걸리면(망가진 줄) 미리 보기 · 저장을 하지 않고 설정 오류(E-SETTINGS-FAILED)를 보인다(설정 › 병원 문구와 같음). 줄이 아예 없는 새 병원은 새 병원 시작값과 견줘 만든다
