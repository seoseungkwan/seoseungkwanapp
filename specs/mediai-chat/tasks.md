# 작업 분할: MediAi 대화로 묻기 (mediai-chat)

> TASK마다 Files/Tests에 적힌 경로만 고친다. 같은 Phase의 TASK끼리는 파일이 겹치지 않는다. 시험 자료(메뉴얼 · 질문 · 병원 이름)는 모두 지어낸 것이다. 시험 이름에 AC 번호를 넣는다. 폰 전용 모양(`sm:` `md:` `lg:`)을 쓰지 않는다.
> 화면(TASK-8)은 `docs/mockups/mediai-chat/notes.md`에 사용자 승인 글이 적힌 뒤에만 만든다.
>
> | Phase | TASK | 하는 일 |
> |---|---|---|
> | 0 | TASK-0 | 모양(대화 · 답 종류) |
> | 1 | TASK-1 | 계산(코드) |
> | 1 | TASK-2 | 읽기 코드 바로잡기 · 일상 숫자 말 |
> | 1 | TASK-3 | 알아듣기 · 계산 지시 글과 읽기, 답 모양 |
> | 1 | TASK-4 | DB · 저장 함수 |
> | 2 | TASK-5 | 코드가 잇기 · 초성 |
> | 2 | TASK-6 | AI 컴퓨터 엔진(answerJob · calcOne) |
> | 3 | TASK-7 | 대화 두뇌(planTurn) |
> | 4 | TASK-8 | 물어보기 화면(시안 승인 뒤) |
> | 4 | TASK-9 | 대화 시험 스크립트 · 판정 · 정확도 기록 · 새 PC 안내 |
> | 4 | TASK-10 | ADR · 구조 문서 |

## TASK-0: 모양
- Phase: 0
- AC: AC-13904.3, AC-13909.2
- REQ: REQ-13901, REQ-13904
- Files: src/lib/mediai/chat/types.ts, src/types/mediai.ts, src/components/mediai/useAsk.ts
- Tests: 없음
- TDD: exempt — 타입 · 상수(`Frame` · `Turn` · `KEEP_TURNS` · `CONTEXT_MAX` · `CONTEXT_TURNS` · `SENDABLE`, `VerdictKind`에 `route`, `Verdict.heard`, `NextJob.question.context`, 내 질문(`Mine`) 답의 `heard`)만 있고 도는 코드가 없다. 쓰는 쪽(TASK-1~9)의 타입 검사와 시험이 본다. `VerdictKind`에 `route`를 더하면 `useAsk.ts`의 두 곳(`show({ step: kind })`)이 타입 검사에 걸리므로, TASK-8 전까지 `route`를 `ask`처럼 글만 보이게 하는 타입 맞춤만 한다(TASK-8이 바꿈, 중간 커밋도 `npm run build`가 지나게).

## TASK-1: 계산(코드)
- Phase: 1
- AC: AC-13905.1, AC-13905.2, AC-13905.3, AC-13905.5
- REQ: REQ-13905
- Files: src/lib/mediai/chat/calc.ts, src/lib/mediai/chat/calc.test.ts, src/lib/mediai/price.ts, src/lib/mediai/price.test.ts
- Tests: src/lib/mediai/chat/calc.test.ts, src/lib/mediai/price.test.ts
- TDD: required — design.md 5-3절 `plainCalc` · `countIn` · `pricedFor` · `checkParts` · `agree` · `showCalc`. 원 미만 버림 · 0 나누기 · 날짜로 읽히는 글(`12/3` · `12.3` · `2026-12-03`) · 그 개수 값이 적힌 줄(`두 곳: 10만 원` · `10회 묶음`은 참, `6장부터`는 거짓) · 세는 개수(`도수 60분 3번` → 3회, `60분`은 개수 아님) · 원문 찾기(AI가 `1천`을 `2천`으로 바꿔 쓴 line은 원문 금액으로 걸러짐) · C01 · C02 · C03 · T12.2 계산 · 근거에 없는 금액 · 개수 합이 다름 · 항목 말이 근거에 없음 · 이어지지 않은 문장(`차트 사본은 …` + 사이를 건너뛴 `엑스레이 영상 CD는 1만 원이다.`) · 다섯 문장 이상 · 400자 넘음 · 두 꼭지에 걸침 · 제 주어가 있는 다른 항목 문장의 금액 · 사이에 값 주어 문장이 낀 이어지는 문장(`차트 사본은 …` + `영상 CD는 따로 신청한다.` + `장마다 1천 원이다.`는 거름, 시험지 꼭지 그대로의 C03은 지남) · 40분 줄 금액으로 60분 계산(`도수 60분 3번` + `[{3, 8만}]`) · 조건 · 일이 안 맞거나 안 적힘(`토요일에 도수 60분 3번` · `어린이 도수 40분 3번` · `도수 60분 야간에 3번` · `진단서 재발급 3장`) · 다른 이름 낱말이 든 이어지는 문장(`엑스레이 영상 CD가 1만 원이다.`) · `withoutCount`(`도수 3번이면 얼마야` · `도수 세 번이면 얼마야` → `도수 얼마야`, C01 · C02 원문 그대로) · 낱개 목록과 값이 다름(`2만×3` 나눔과 `[2만,1천,1천]` 낱개는 거름) · 식 모양(`2만 원 + 1천 원 × 2 = 22,000원`). `price.ts`는 `pricedKinds`(줄 수: `도수 얼마야` 2, `도수 60분 받으면 얼마` · `진단서 떼면 얼마` 1(2만 · 1천은 한 문장), `차트 사본 얼마` 0, C01 · C02 원문을 `withoutCount`한 글은 1)와 `ownSubject`만 더해 내보내고 기존 가격 시험은 그대로 통과한다.

## TASK-2: 읽기 코드 바로잡기 · 일상 숫자 말
- Phase: 1
- AC: AC-13903.1, AC-13903.4, AC-13903.5, AC-13903.6, AC-13903.7
- REQ: REQ-13903
- Files: src/lib/mediai/numbers/read.ts, src/lib/mediai/numbers/read.test.ts, src/components/mediai/stats/read.ts, src/components/mediai/stats/read.test.ts
- Tests: src/lib/mediai/numbers/read.test.ts, src/components/mediai/stats/read.test.ts
- TDD: required — design.md 4-2절. `numbers/read.ts`는 숫자 말 목록(`WHATS`)을 내보내고(TASK-5가 씀) `사람 많았` · `손님 많았`을 더한다. `stats/read.ts`는 규칙 질문 말을 더하고(design.md 4-2절, 통계로 기대하는 지금 시험 글은 걸리지 않음), 오타 + 누적 되묻기 · 누적 + 견주는 말 · 달마다 · `1월 1일부터 ~까지`를 바로잡는다(시험 글은 AC-13903.5~7의 예 그대로). 원장 · 관리자 둘 다 시험한다. 기존 89개 통계 · 다섯 숫자 시험이 그대로 통과한다.

## TASK-3: 알아듣기 · 계산 지시 글과 읽기, 답 모양
- Phase: 1
- AC: AC-13904.2, AC-13904.5, AC-13904.6, AC-13905.2, AC-13905.3
- REQ: REQ-13904, REQ-13905
- Files: src/lib/mediai/chat/understand.ts, src/lib/mediai/chat/understand.test.ts, src/lib/mediai/ollama.ts, src/lib/mediai/ollama.test.ts, src/lib/mediai/prompt.ts, src/lib/mediai/prompt.test.ts
- Tests: src/lib/mediai/chat/understand.test.ts, src/lib/mediai/ollama.test.ts, src/lib/mediai/prompt.test.ts
- TDD: required — design.md 5-2 · 5-3절. `understandMessages` · `readUnderstood` · `partsMessages` · `unitsMessages`(낱개 목록 지시 글에는 첫 나눔이 들지 않음). 지시 글의 보기는 병원과 상관없는 글만, 앞 대화는 자료 표시 안에, 깨진 모양 · 300자 넘음 · 개인정보 모양 · 없는 숫자를 거른다. `ollama.ts`는 SHAPES에 `understand` · `parts` · `units`만 더한다. `prompt.ts`는 `plain`을 내보내기만 한다(지금 지시 글은 그대로).

## TASK-4: DB · 저장 함수
- Phase: 1
- AC: AC-13904.1, AC-13909.2, AC-13909.4
- REQ: REQ-13904, REQ-13909
- Files: supabase/migrations/20261218090000_mediai_chat.sql, supabase/mediai-chat.rls.test.ts, src/mediai-chat-sql.test.ts, src/lib/storage/mediai.ts, src/lib/storage/mediai.test.ts
- Tests: supabase/mediai-chat.rls.test.ts, src/mediai-chat-sql.test.ts, src/lib/storage/mediai.test.ts
- TDD: required — design.md 5-1절. RLS 시험은 지금 `supabase/mediai.rls.test.ts`처럼 PGlite로 이 컨테이너에서 돈다(앞 migration → 이 파일 → 이 파일 한 번 더): `mediai_ask` · `mediai_answer` 판이 하나씩(`pg_proc`), anon · public EXECUTE 없음(`has_function_privilege`), 원장은 next · answer 못 부름 · context 못 읽음, heard는 질문한 사람만, 길이 · 답 종류 제약, context 주민번호 검사, context를 비우는 네 때(answer · drop · ask 거둠 · tidy) · heard를 비우는 두 때(tidy · leave). SQL 글 시험(`src/mediai-chat-sql.test.ts`)은 옛 판 drop · revoke · grant 줄을 본다. 저장 함수 시험은 `heard`가 없는 응답(체험판 팩)을 `''`로 읽는 것도 본다.

## TASK-5: 코드가 잇기 · 초성
- Phase: 2
- AC: AC-13902.1, AC-13902.2, AC-13902.3, AC-13902.4, AC-13902.5, AC-13902.6, AC-13902.7, AC-13902.8, AC-13902.9, AC-13903.2, AC-13905.4
- REQ: REQ-13902, REQ-13903, REQ-13905
- Files: src/lib/mediai/chat/follow.ts, src/lib/mediai/chat/follow.test.ts
- Tests: src/lib/mediai/chat/follow.test.ts
- TDD: required — design.md 4-1절 `followUp` · `priceItem` · `spellTimes`(초성 때) · `looksFollow`(이어 묻기 모양: `소견서는?` · `5번 받으면?` · `그거 몇 시까지야`는 참, `주차 어디야` · `독감 주사 얼마`는 거짓). 시험지 이어 묻기(T01 · T02 · T03 · T05 · T08 · T09 · T10 · T11 · T12)의 모양(`두 곳이면?` → `초음파 두 곳 받으면 얼마`, `10회 묶음은?` → `도수치료 60분 10회 묶음 얼마`)과 잇지 말아야 할 글(앞이 메뉴얼인데 `지난달은?`, 온전한 새 질문)을 함께 본다.

## TASK-6: AI 컴퓨터 엔진
- Phase: 2
- AC: AC-13903.3, AC-13904.2, AC-13904.3, AC-13904.4, AC-13904.5, AC-13904.6, AC-13905.2, AC-13905.3, AC-13908.4, AC-13909.3
- REQ: REQ-13903, REQ-13904, REQ-13905, REQ-13908, REQ-13909
- Files: src/lib/mediai/engine.ts, src/lib/mediai/engine.test.ts, src/components/mediai/computer/ComputerWindow.tsx, src/components/mediai/computer/ComputerWindow.test.tsx
- Tests: src/lib/mediai/engine.test.ts, src/components/mediai/computer/ComputerWindow.test.tsx
- TDD: required — design.md 5-4절. 가짜 Ollama로: 짧은 가격은 알아듣기 전에 답, numbers → route(숫자 없음, when · which-hospital도 route), manual → 바꾼 질문 · heard, ask · other → 정해 둔 글의 `ask`, calc → 개수 없음 · 그 개수 값이 적힌 줄(가격 답, AI 나눔을 부르지 않음) · 종류가 여럿(`도수 3번이면 얼마야`, `askAgain` 글의 `ask`, AI 나눔을 부르지 않음, C01 · C02는 계산으로 감) · 검사 어김 · 낱개 목록 다름이면 answerOne · 둘 다 맞을 때만 값, understand 두 번 깨지면 친 글로 answerOne, 알아듣기 · 나눔 · 낱개 · 답이 모두 같은 `ai`(켜기 파일의 모델 · 실행 방식)를 씀(AC-13908.4), 남기는 곳 없음. 기존 엔진 · AI 컴퓨터 창 시험은 가짜 저장 함수에 `context` · `heard`만 더하고 그대로 통과한다.

## TASK-7: 대화 두뇌
- Phase: 3
- AC: AC-13901.2, AC-13901.3, AC-13902.1, AC-13902.3, AC-13902.7, AC-13902.9, AC-13903.2, AC-13903.3, AC-13904.1, AC-13904.3, AC-13904.7, AC-13907.1, AC-13907.2, AC-13909.1
- REQ: REQ-13901, REQ-13902, REQ-13903, REQ-13904, REQ-13907, REQ-13909
- Files: src/lib/mediai/chat/turn.ts, src/lib/mediai/chat/turn.test.ts
- Tests: src/lib/mediai/chat/turn.test.ts
- TDD: required — design.md 2 · 6절 `planTurn`(순수): 셈 → 초성 때 → 읽기 → (못 읽었거나 '언제' · '어느 병원' 되묻기면) 잇기 → AI 컴퓨터의 차례. 앞 차례가 숫자일 때 `매출은` · `그럼 매출은?`이 '언제' 되묻기가 아니라 앞 때의 매출로 읽히고, 앞 대화 없이 `ㅇㅈ 매출` · `ㄱㅈ 매출`이 어제 · 그저께 매출로 읽힌다. 앞 대화 여섯 차례 · 보낼 글은 `SENDABLE` 차례만 셋 · 줄바꿈 포함 600자(경계 시험: 600자는 됨, 601자면 오래된 차례를 뺌) · 개인정보 글 빼기(숫자 · 통계 · 상병 차례 글이 보내는 앞 대화에 없음), `route` 답을 읽기 코드로 다시 읽기, 되묻기 뒤 잇기, AI 꺼짐일 때 코드가 이은 글(`소견서는?` → `소견서 얼마`)은 그 글로 AC-13005.5 가격 답, 잇지 못한 이어 묻기 모양만 그 글이고 `주차 어디야`는 앞 대화가 있어도 AC-13005.5.

## TASK-8: 물어보기 화면
- Phase: 4
- AC: AC-13901.1, AC-13901.3, AC-13901.4, AC-13906.1, AC-13906.2, AC-13906.3, AC-13907.3, AC-13910.1, AC-13910.2, AC-13910.3
- REQ: REQ-13901, REQ-13906, REQ-13907, REQ-13910
- Files: src/components/mediai/useAsk.ts, src/components/mediai/AskView.tsx, src/components/mediai/AskView.test.tsx, src/components/mediai/texts.ts, src/components/mediai/Paper.tsx, src/components/mediai/MediaiScreen.test.tsx, src/components/mediai/noStore.test.ts
- Tests: src/components/mediai/AskView.test.tsx, src/components/mediai/MediaiScreen.test.tsx, src/components/mediai/noStore.test.ts
- TDD: required — design.md 6절, requirements '화면 글자', 시안 `docs/mockups/mediai-chat/index.html`. 되묻는 글은 지금 글 그대로이고 그 아래 단추만 더한다(기존 시험의 글 확인은 바뀌지 않는다). 시안 승인 글이 notes.md에 없으면 시작하지 않는다.

## TASK-9: 대화 시험 스크립트 · 판정 · 정확도 기록 · 새 PC 안내
- Phase: 4
- AC: AC-13908.1, AC-13908.2, AC-13908.3, AC-13908.4
- REQ: REQ-13908
- Files: scripts/mediai-chat-eval.ts, scripts/mediai-chat-grade.ts, scripts/mediai-chat-grade.test.ts, scripts/mediai-accuracy.ts, scripts/mediai-book.ts, specs/mediai-chat/accuracy.md, tools/mediai-pc/README.md, src/mediai-pc.test.ts
- Tests: scripts/mediai-chat-grade.test.ts, src/mediai-pc.test.ts
- TDD: required — design.md 7절. 판정(`mediai-chat-grade.ts`)은 순수 함수로 `expectKinds`의 갈래마다 시험하고(계산 답의 틀린 값은 어느 문항이든 오답 · 틀린 금액, `메뉴얼 문장:` 줄 빼기, `|` 정답 말, 계산 문항의 다른 꼭지 답은 오답), `before.json`을 매긴 결과가 `accuracy.md` 1절 숫자와 같음을 시험이 본다. `scripts/mediai-accuracy.ts`는 맨 끝에서 `main()`을 바로 부르므로 import하면 정확도 스크립트까지 돈다. 그래서 `BOOK`을 글자 그대로 `scripts/mediai-book.ts`로 옮겨 내보내고, `mediai-accuracy.ts`와 `mediai-chat-eval.ts`가 둘 다 그것을 import한다(정확도 스크립트의 동작 · 결과는 그대로). 실제 AI 정확도 · 시간은 스크립트를 이 PC의 Ollama로 돌려 `accuracy.md`에 바꾸기 전 · 뒤를 나란히 적는다(코드 시험 통과 수와 다른 절).

## TASK-10: ADR · 구조 문서
- Phase: 4
- AC: AC-13909.2
- REQ: REQ-13909
- Files: docs/ADR.md, docs/ARCHITECTURE.md, CLAUDE.md
- Tests: 없음
- TDD: exempt — 문서만 고친다(ADR-090과 AC-13502.2 단서가 AC-13903.6으로 좁혀진 것의 교차 참조, design.md 11절, CLAUDE.md의 ADR-079 MediAi 예외 줄에 '앞 질문 글(600자) · 알아들은 말(300자)을 질문과 같이 두고 같은 때 지움, 숫자 질문은 보내지 않음'과 '가격은 … 같은 표 줄 · 문장에 있을 때만' 뒤에 '(계산만 제 주어 없는 이어지는 문장 예외, mediai-chat AC-13905.2 ④)'를 더함).
