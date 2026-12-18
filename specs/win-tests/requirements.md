# 요구사항: 이 PC(윈도우)에서도 도는 점검 시험

- 기능 ID: win-tests
- 만든 날: 2026-12-18
- 근거: 사용자 "너가 앞으로 스스로 개발하고 발전했으면 좋겠어. 내가 일일히 말안하고"(2026-12-18) → 스스로 고른 일. 고를 차례 첫째 '고장 · 깨진 시험'
- 바탕: `specs/auth-live` AC-003.5(앱 코드에 시험용 로그인 길 없음) · AC-005.2(비밀값 파일) · `specs/b2b-redesign` AC-212.4 · `specs/landing-v2`(AC-420.3) · ADR-036(고시 · 공지 모으기 계정)

## 배경 / 목표
- 이 PC에서 시험을 돌리면 늘 실패하는 시험이 있어 '원래 나는 실패'로 적어 두고 넘겼다. 그중 셋은 코드 탓이 아니라 시험이 윈도우 경로(`\` · 드라이브 글자 · 한글 폴더)와 파일 권한을 못 다뤄서다
- 그 가운데 `e2e/lib/session.test.ts`의 '앱 코드에 시험용 로그인 길 없음'(AC-003.5)은 파일 하나 전체가 첫 줄에서 멈춰, 이 PC에서는 한 번도 돌지 않았다. 지킴이 시험이 조용히 꺼져 있던 셈이다
- 셋을 윈도우에서도 돌게 고친다. 지킴이 시험이 실제로 돌면서 찾은 것(ADR-036 모으기 계정의 비밀번호 로그인)은 결정된 예외이므로, 그 파일 하나만 좁게 예외로 적고 그 밖은 그대로 잡는다

## 하지 않는 것
- 앱 코드(src의 시험 밖 파일)는 고치지 않는다. 화면 · DB · 도우미는 그대로다
- 기대를 약하게 하지 않는다. 윈도우에 없는 것(파일 권한 600)만 그 PC에서 건너뛴다

## 요구사항

### REQ-16001: 윈도우에서도 도는 점검 시험
- AC-16001.1: Given 이 PC(윈도우, 한글 폴더 이름), When `e2e/lib/session.test.ts`를 돌리면, Then `src/` 폴더를 파일 경로로 바르게 읽어 시험이 끝까지 돈다. 보여 주는 경로와 경로 검사(`e2e` · `test-login` · `dev-login` 폴더 찾기)는 `/`로 맞춘 경로로 한다
- AC-16001.2: Given 앱 코드, When 시험용 로그인 길을 찾으면, Then `signInWithPassword` 예외는 ADR-036 모으기 계정 파일(`src/app/api/ai/notices/collectStore.ts`)과 그 시험 파일 둘뿐이다. 그 파일은 `import 'server-only'`로 시작하고, `process.env.NOTICES_COLLECTOR_EMAIL` · `NOTICES_COLLECTOR_PASSWORD`로 `signInWithPassword({ email, password })`를 한 번만 부르며 `E2E_`가 없다. 두 파일에서도 `E2E_` · 다른 로그인 · 가입 호출은 그대로 잡는다
- AC-16001.3: Given 윈도우, When `e2e/lib/envFile.test.ts`의 비밀값 파일 쓰기 시험을 돌리면, Then 내용 · 임시 파일이 남지 않음은 그대로 보고, 권한 600 확인만 윈도우가 아닌 PC에서 본다
- AC-16001.4: Given 윈도우, When `src/components/landing/rules.test.ts`를 돌리면, Then 랜딩 TSX 이름을 `/`로 맞춰 AC-212.4 · AC-420.3이 이름으로 바르게 견준다
