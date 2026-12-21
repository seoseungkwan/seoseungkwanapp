# 설계: 손으로 적는 글의 개인정보 모양 검사 넓히기

## 1. 서식 — `lib/forms/private.ts`(새, 순수)
- `export const isPrivateText = (text: string) => hasPrivateShape(text) || privacyProblem(text)` — `hasPrivateShape`(lib/payload/validate)는 그대로 두고, 넓은 모양은 이미 업무일지 · 컨설팅 · 구글 예약이 쓰는 `privacyProblem`(lib/worklog/notes, 순수 — `@/types/worklog` 하나만 import)을 더한다
- `ai.ts` · `notice.ts` · `guide.ts` · `guideAi.ts` · `guideDrawing.ts`의 `hasPrivateShape` 부르기를 `isPrivateText`로 바꾼다. 오류 · 글 · 경로는 그대로(서버 경로가 같은 함수를 쓰므로 서버도 같이 막는다)

## 2. 메모 학습 — `lib/precheck/memo/learn.ts` personalTest
- `if (PHONE.test(text) || NATIONAL_ID.test(text) || MAIL.test(text) || privacyProblem(text)) return true` — 지금 정규식은 그대로(걸리던 것이 풀리지 않게), `privacyProblem`을 더한다
- learn.ts는 환자 자료 구역이지만 `lib/worklog/notes`는 네트워크 · 저장소 · React · supabase를 쓰지 않는 순수 파일이라 울타리(eslint · guardrails)에 걸리지 않는다
- 화면 · DB · 도우미 그대로. 통계 저장 검사(payload)는 바꾸지 않는다
