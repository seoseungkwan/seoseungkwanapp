# 설계: 안드로이드 앱 확인 파일

## 1. 파일
- `public/.well-known/assetlinks.json`: 구글 Digital Asset Links 모양 그대로, 문장 하나. 지문은 앱 서명 열쇠(`~/.claude/state/secrets/android-release.jks`, 저장소 밖)의 SHA-256. 공개해도 되는 값이다(인증서 지문이지 열쇠가 아니다).
- 열쇠를 바꾸거나 다른 앱을 더하면 이 파일만 고친다.

## 2. 미들웨어
- `src/middleware.ts` 맨 앞(`updateSession` 전)에서 `request.nextUrl.pathname === '/.well-known/assetlinks.json'`이면 `NextResponse.next()`로 그대로 준다. 자바스크립트 글자 비교라 대소문자를 가린다. 폴더째 빼지 않는다: 다른 파일은 지금처럼 로그인 쪽을 거친다.
- matcher에는 이 파일을 넣지 않는다(빼지 않는다). 첫 판(ab945565)은 matcher에서 뺐는데, Vercel이 matcher를 대소문자 없이 맞춰 `/.Well-Known/assetlinks.json`도 미들웨어를 건너뛰었다(페이지 guard가 /login으로 보내 새는 것은 없었음, 2026-12-23 검토 · 운영 확인).
- 이 파일이 이제 matcher를 거치므로 체험판 정적 파일 목록 시험(`src/lib/demo/route.test.ts` AC-14001.3, 'middleware를 거치는 public/ 파일 = DEMO_STATIC_FILES')에서는 뺀다: middleware가 체험 판정 전에 그대로 주는 파일이다(`ASSET_LINKS`를 내보내 그 시험이 쓴다).
- 시험은 `middleware()`를 바로 불러 본다(정확한 경로는 `updateSession`을 부르지 않고 그대로 통과, 대소문자 · 비슷한 이름은 로그인 안 했으면 /login). matcher 판정 시험은 '이 파일도 matcher를 거친다'로 둔다.
- 헤더(CSP 등)는 그대로 붙는다. 크롬 확인에는 상관없다.

## 3. 앱(저장소 밖)
- 소스 `~/.claude/state/ssk-android`(androidbrowserhelper 2.8.0, minSdk 26, 패키지 `app.vercel.seoseungkwanapp.twa`, 시작 주소 `https://seoseungkwanapp.vercel.app/`). 앱의 `asset_statements`가 이 사이트를 가리킨다.
- 이 파일이 올라가면 앱을 다시 깔 필요 없이 다음에 켤 때 주소 줄이 없어진다.
