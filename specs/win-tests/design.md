# 설계: 이 PC(윈도우)에서도 도는 점검 시험

## 개요
- 시험 파일 셋만 고친다. 앱 코드는 그대로다

## 구성 요소 / 인터페이스
1. `e2e/lib/session.test.ts`
   - `new URL('../../src', import.meta.url).pathname`은 윈도우에서 `/C:/…`에 한글이 `%EC…`로 바뀐 글이라 `readdirSync`가 못 읽는다 → `fileURLToPath(new URL(…))`
   - `rel(f) = relative(SRC, f).split(sep).join('/')`로 보여 주는 경로와 `(^|\/)(e2e|test-?login|dev-?login)` 검사를 한다(윈도우의 `\`에서는 이 검사가 헛돌았다)
   - 예외 목록 `PASSWORD_LOGIN_OK` = 모으기 계정 파일과 그 시험 파일. 두 파일은 글에서 `signInWithPassword`만 지운 뒤 같은 검사를 한다(그래서 `E2E_` · 다른 로그인은 그대로 잡힌다)
   - 새 시험 하나가 예외 파일이 ADR-036 모양 그대로인지 본다(AC-16001.2)
2. `e2e/lib/envFile.test.ts`: 권한 600 줄 둘만 `process.platform !== 'win32'`일 때 본다
3. `src/components/landing/rules.test.ts`: `LANDING_TSX`의 `name`을 `relative(ROOT, path).split(sep).join('/')`로

## 결정과 트레이드오프
- 모으기 계정 예외: ADR-036이 "시험용 우회 길이 아니라 권한이 좁은 진짜 계정"으로 정했다(2026-11-21, 고시 · 공지). 그런데 AC-003.5 시험이 이 PC에서 돌지 않아 시험에 예외가 적히지 않았다. 파일 둘만 이름으로 빼고, 빼는 글자도 `signInWithPassword` 하나로 묶는다. 다른 파일에 같은 글자가 생기면 그대로 실패한다
- 권한 시험: 윈도우 파일에는 600 · 644가 없다(Node가 666 · 444로 읽음). 시험을 통째로 건너뛰지 않고 권한 줄만 건너뛰어 나머지(내용 · 임시 파일)는 이 PC에서도 본다
- `auth-live` 명세는 고치지 않는다(지난 승인을 그대로 둔다). AC-003.5의 예외는 이 명세 AC-16001.2가 정한다

## 시험 방식
- 고치기 전: 이 PC에서 네 줄 실패 + session 파일 전체 멈춤(기준 60fa7559)
- 고친 뒤: 세 파일 모두 통과, 그리고 예외 시험이 예외 파일 모양을 본다
