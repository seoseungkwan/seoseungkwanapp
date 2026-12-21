# 설계: 서식 AI로 보내는 글의 개인정보 모양 검사 넓히기

## 1. `lib/forms/private.ts`(새, 순수)
- `isPrivateText(text) = hasPrivateShape(text) || 맞춘 글 가운데 하나라도 (hasPrivateShape || 넓은 모양)`
- 맞춘 글(검사에만 쓰고 글은 그대로): 줄표 비슷한 글자(－—–―‐‑−ㅡ) → `-`, 탭 → 빈칸, NFKC(전각 숫자). 번호 글자(①·² 같은 `\p{No}`)를 빈칸으로 바꾼 것도 하나 더 본다(업무일지 `privacyProblem`과 같은 까닭)
- 넓은 모양(앞뒤에 숫자가 더 붙으면 아님):
  - 괄호 · +82 전화: `(0\d{1,2})` · 닫는 괄호만 쓴 `0\d{1,2})` 또는 `+82 (0)1x` 뒤 3~4자리 · 4자리(나눔 있어도 없어도)
  - 나눔 있는 전화: `0\d{1,2}` · 3~4자리 · 4자리 사이에 나눔(빈칸 · `-` · `.`, 앞뒤 빈칸 허용)이 **하나 이상** — 국번은 실제 국번 모양(02 · 031~065 · 01x · 070 · 080 · 050x)만, 앞이 숫자 · `.` · `-` · `/`이면 아님(날짜 뒤 시간 `12.02 0900 - 1800`), 붙여 쓴 9~11자리(처방코드)는 아님(붙여 쓴 01x는 hasPrivateShape가 이미 막는다)
  - 나눔 있는 주민번호: 앞 6자리(월 · 일 모양) 뒤 빈칸 · `.`(앞뒤 빈칸 허용) 7자리
- 그 밖의 정규식 · 판정은 `hasPrivateShape`(lib/payload/validate) 그대로

## 2. 부르는 곳
- `ai.ts`(`memoProblem` · `cardsFromAnswer`) · `guideAi.ts`(`isBadText`) · `guideDrawing.ts`(`subjectProblem`)만 `hasPrivateShape` → `isPrivateText`. `background.ts` `wordsProblem`과 `lib/inventory/ai.ts`는 `memoProblem`을 부르므로 함께 넓어진다. 서버 경로(`app/api/ai/forms*`)도 같은 함수라 같이 막는다
- `checkDrawing`(저장한 AI 그림) · `checkBackgroundRow`(저장한 배경)도 `subjectProblem` · `wordsProblem`을 다시 보지만 20 · 30자 그림 말이라 전화 · 주민번호 모양이 들어 있을 일이 없다 — 들어 있으면 원래 ADR-028로 막아야 할 글이다
- `notice.ts` · `guide.ts` · `learn.ts`는 바꾸지 않는다(AC-17901.3)
