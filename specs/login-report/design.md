# 설계: 로그인 PC 화면 — 원장님 보고 예시

## 파일
| 파일 | 하는 일 |
|---|---|
| `src/components/auth/numbers/data.ts` | 예시 자료에 달 상수(`REPORT_MONTH`)·부호 글(`signedCount`·`signedRate`·`signedPoint`)·첫 장 문장(`visitHeadline`)·보고서 글(`directorReport`)을 더한다. 화면 글은 모두 여기 값에서 나온다 |
| `src/components/auth/numbers/Slides.tsx` | 1장 머리를 문장 먼저로, 장마다 `예시 데이터` 칩, 방향 글 계산 |
| `src/components/auth/numbers/NumbersShow.tsx` | 바깥 상자·머리 줄(로고·이름·칩)을 뺀다(상자는 LoginPreview). `active` 거짓이면 시간을 세지 않는다 |
| `src/components/auth/numbers/DirectorReport.tsx` | 새 파일. 보고서 한 장(훅 없음, 글은 `directorReport()`) |
| `src/components/auth/LoginPreview.tsx` | 새 파일. `'use client'` 탭 둘과 칸 둘 |
| `src/components/auth/FeatureCards.tsx` | 새 파일. 아래 카드 둘(훅 없음) |
| `src/components/auth/LoginAside.tsx` | `LoginPreview` + `FeatureCards`(사이 12px), 소개 문장 뺌 |
| `src/components/auth/LoginCard.tsx` | PC 글·단추 모양을 `lg:`로 더한다. 로그인 동작 코드는 고치지 않는다 |
| `src/components/auth/AuthFrame.tsx` | 두 칸일 때만: 왼쪽 칸 `lg:w-4/5 lg:max-w-none`, 본문 안쪽 칸 `ln-zoom max-w-120` |
| `src/components/common/GoogleMark.tsx` | `className`을 받는다(PC 흰 칸) |

## 왼쪽: 한 나무에 두 글
- 좁은 화면 글과 PC 글을 함께 그리고 `lg:hidden`·`max-lg:hidden`으로 하나만 보인다(`display: none`이라 화면 읽기에서도 빠진다). 자바스크립트로 폭을 재지 않아 첫 화면이 흔들리지 않는다.
- h1은 하나이고 그 안 글만 둘이다. 화면 구역 이름은 폭과 상관없이 `aria-label="로그인"`이다.
- 구글 단추는 하나다. `ds.button.googleLarge`에 PC 모양(`lg:`)만 덧칠해 누름·기다림·막힘·초점 동작은 같다.
- 큰 화면 키우기는 오른쪽과 같은 `.ln-zoom`이라 1440에서 제목 57.6px·단추 57.6px, 1920(보이는 높이 900 이상)에서 72px·72px이 된다.

## 오른쪽: 높이
- 상자 = 테두리 2 + 탭 줄 44 + 칸 420(통계: 장 376 + 아래 줄 44, 보고: 420 고정). 카드 약 68, 사이 12 → 약 546px.
- `.ln-zoom` 단계는 그대로다. 가장 빡빡한 1800×900(1.5배)에서 546 × 1.5 + 64 = 883 ≤ 900.

## 자동 전환 멈춤
- 두 칸을 모두 붙여 두고 `hidden`으로 숨긴다. NumbersShow가 사라지지 않아 지금 장·남은 시간·[멈추기] 상태가 남는다.
- `active`가 거짓이면 시간 세는 되풀이(requestAnimationFrame)를 걸지 않고, 올림·초점 표시를 지운다(숨을 때 mouseleave·blur가 오지 않을 수 있다).

## 보고 예시
- 글은 순수 함수 `directorReport(자료)`가 만들고 부품은 그리기만 한다. 방향(늘었습니다/줄었습니다, 높아졌습니다/낮아졌습니다)과 보고 포인트의 이음말(지만/모두)은 두 달 값으로 정한다.
- 앱 월간 보고서(`stats/report/reportData.ts`)와 맞춘 것: 제목 꼴 `YYYY년 M월 … 보고`, 빼기 기호 `−`(U+2212), 세 자리 쉼표, `%p`. 다른 것: 앱 보고서의 내원 단위는 `건`(접수 건수)인데 여기는 사용자가 정한 `명`(통계 장과 같음), `전월`(앱은 `지난달`).
- 로그인 화면 "니다." 금지(AC-419.6)는 보고 예시 칸만 예외다. 원장님께 드리는 문서 말투라 사용자가 정했다.
