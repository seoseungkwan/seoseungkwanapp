# 설계: 안드로이드 앱 확인 파일

## 1. 파일
- `public/.well-known/assetlinks.json`: 구글 Digital Asset Links 모양 그대로, 문장 하나. 지문은 앱 서명 열쇠(`~/.claude/state/secrets/android-release.jks`, 저장소 밖)의 SHA-256. 공개해도 되는 값이다(인증서 지문이지 열쇠가 아니다).
- 열쇠를 바꾸거나 다른 앱을 더하면 이 파일만 고친다.

## 2. 미들웨어
- `src/middleware.ts` matcher의 빼는 목록에 `\.well-known/assetlinks\.json$`를 더한다. 폴더째(`.well-known/`) 빼지 않는다: 다른 파일은 지금처럼 로그인 쪽을 거친다.
- Next가 쓰는 판정(`unstable_doesMiddlewareMatch`)으로 시험한다(`src/middleware.test.ts`의 config.matcher 묶음).
- 헤더(CSP 등)는 그대로 붙는다. 크롬 확인에는 상관없다.

## 3. 앱(저장소 밖)
- 소스 `~/.claude/state/ssk-android`(androidbrowserhelper 2.8.0, minSdk 26, 패키지 `app.vercel.seoseungkwanapp.twa`, 시작 주소 `https://seoseungkwanapp.vercel.app/`). 앱의 `asset_statements`가 이 사이트를 가리킨다.
- 이 파일이 올라가면 앱을 다시 깔 필요 없이 다음에 켤 때 주소 줄이 없어진다.
