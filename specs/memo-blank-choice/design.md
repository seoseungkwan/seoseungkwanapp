# 설계: 청구메모 빈 줄 모양 고르기

## 1. `lib/precheck/memo/lineGap.ts` (새 파일, 순수, 환자 자료 구역)
- `LINE_GAPS`(`region` · `reason` · `none` · `all`) · `LINE_GAP_LABELS`(화면 글)
- `gapOff(tpl)`: 한 줄로 이어쓰거나 한 줄 문장 틀을 적은 병원인가(설정 칸이 꺼진다). `activeGap(tpl)`: 쓰는 모양 — 꺼졌거나 고르지 않았거나 모르는 값이면 `region`. 엔진 · 학습 · 예시가 모두 이것으로 읽는다
- `gapOrder(lines, gap, reasonAt)`: 남길 줄 번호의 차례, `-1` = 새로 두는 빈 줄. `region` · 모르는 값이면 받은 줄 그대로. 나머지는 글이 있는 줄만 남기고 `all`은 줄 사이마다, `reason`은 `reasonAt`(첫 사유 줄) 앞에만 빈 줄을 둔다

## 2. 엔진과 학습
- `engine.ts` fullTextBody 끝: 줄마다 나누는 모양일 때만 `gapOrder`로 줄과 줄 출처를 같은 차례로 옮긴 뒤 `noteFacts`에 준다. 문장 모드 · 한 줄 모드는 지나지 않는다
- `learn.ts` `LearnContext.lineGap`: `all`이면 덧씌운 뒤 출처를 `gapOrder`로 다시 잇는다(더한 줄에도 빈 줄이 생기게). `none`은 엔진 글에 빈 줄이 없고 `reason`은 하나(사유 앞)뿐이라 `closeGaps`로 충분하다. 다만 `reason`에서 학습이 그 빈 줄 뒤 줄(사유)을 모두 뺐으면 빈 줄도 뺀다. `learnJobs.ts` learnContext와 `examples.ts`가 `activeGap`을 싣는다

## 3. 설정 값
- `types.ts` `lineGap?: string`, `phrases.ts` `OWN_TPL`에 검사, 이름표와 바뀐 부분 글을 더한다
- 처음 값을 고르면 칸을 지운다: 앞 판으로 되돌리거나 새로고침 안 한 PC는 모르는 칸을 거절해 메모를 만들지 못하므로, 고르지 않은 병원에는 칸을 남기지 않는다

## 4. 비교 `memoCompare.ts` visitMemos
- `compareMemo`(도우미와 같은 답)는 그대로다. 다름이고 고친 글이 아니며 공백뿐인 줄을 뺀 글이 같으면 비트 글을 우리 글로 보고 같음으로 둔다. 모양을 바꿨다고 이미 넣은 메모가 모두 '다름'이 되어 다시 넣자고 하지 않게 한다. 웹은 같음인 진료를 도우미에 보내지 않는다(AC-6611.3과 같은 길)
- 그 줄에는 `VisitMemo.gapOnly`를 싣는다. `jobs.ts` `seenOf`는 그 줄을 [다시 하기] · [이어서 하기]로 보낼 때 본 비트 글을 `replaces`로 싣는다: 전에는 '다름'이라 실리던 보호가 그대로 남는다
- `jobs.ts` `editMemo`는 고쳤는지를 만든 글이 아니라 화면에 보인 글(`memoRows`의 글)과 견준다: 비트 글을 보이는 줄에서 그대로 둔 글이 고친 글이 되거나, 빈 줄을 고쳐 만든 글과 같아진 글이 버려지지 않게
- 받아들이는 것: 빈 줄 모양만 바꾸려고 이미 넣은 메모를 묶음으로 다시 넣을 수는 없다. 그 진료에서 메모를 고치면(고친 글) 지금처럼 바꿀 수 있다

## 5. 화면 `components/settings/phrases/BasicTab.tsx`
- 시안 `docs/mockups/memo-blank-choice/`. 보기 메모는 지어낸 다섯 줄(첫째 모양)에 `gapOrder`를 쓴 글이고, 줄 앞 기호는 고치는 중인 값이다. 시안의 `(지금 모양)`은 고른 뒤에도 맞게 `(기본)`으로 쓴다
- '한 줄 문장 틀'은 '줄 나눔' 바로 아래(memo-auto AC-10717.7)에서 '빈 줄' 다음으로 내려간다
- `HospitalPhrases.tsx` 기본 탭 열쇠(`BASIC_KEYS`)에 `lineGap`을 더한다
