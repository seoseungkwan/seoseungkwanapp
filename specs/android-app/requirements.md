# 요구사항: 안드로이드 앱 확인 파일

> 기능 ID: `android-app` · 형식: 요구사항은 `### REQ-189nn: 제목`, 수용 기준은 `- AC-189nn.n: Given/When/Then`.
> 각 AC는 테스트 하나 이상으로 검증되어야 하며, 테스트 이름에 AC ID를 넣는다.

- 만든 날: 2026-12-22
- 근거: 2026-12-22 사용자 "우리 웹앱 apk로 어플로. 볼 수 있게해줘"

## 배경 / 목표
- 웹앱을 안드로이드 앱(`병원업무도구-1.0.0.apk`, 패키지 `app.vercel.seoseungkwanapp.twa`)으로 띄운다. 앱은 저장소 밖(`~/.claude/state/ssk-android`)에서 만들었고, 크롬이 웹앱을 앱 창으로 여는 방식(TWA)이다.
- 크롬은 사이트의 `/.well-known/assetlinks.json`에 그 앱의 서명 지문이 있어야 주소 줄 없이 앱처럼 띄운다. 지금은 이 주소가 로그인 화면으로 돌아가(307 → /login) 주소 줄이 보인다.
- 사이트만 바꾼다. 화면 · DB · 도우미는 바꾸지 않는다.

## 이미 정한 것 (다시 묻지 않는다)
1. 웹뷰가 아니라 TWA로 만든다. 웹앱 로그인은 구글이고, 구글은 웹뷰 안 로그인을 막는다.
2. 폰 전용 모양은 만들지 않는다. 앱은 폰 크롬에서 보는 것과 같은 화면을 보인다.

## 요구사항

### REQ-18901: 앱 확인 파일
- AC-18901.1: Given `public/.well-known/assetlinks.json`, When JSON으로 읽으면, Then 문장 하나뿐인 배열이고, 그 문장은 권한 `delegate_permission/common.handle_all_urls` 하나, 대상 `android_app` · 패키지 `app.vercel.seoseungkwanapp.twa` · SHA-256 지문 하나(`BA:42:E8:C8:4D:DC:02:4C:60:59:18:A8:8A:64:16:F6:BF:14:76:7B:28:54:87:67:C6:41:0B:17:29:61:43:31`)다. 다른 앱 · 다른 권한은 없다

### REQ-18902: 로그인 없이 열림
- AC-18902.1: Given 미들웨어, When 정확히 `/.well-known/assetlinks.json`(대소문자 그대로, 쿼리는 상관없음)을 열면, Then 세션을 읽지 않고 그대로 파일을 준다(로그인 안 해도 /login으로 돌리지 않음)
- AC-18902.2: Given 같은 미들웨어, When `/.well-known` · `/.well-known/other.json` · `/.well-knownx/assetlinks.json` · `/x/.well-known/assetlinks.json` · `/.Well-Known/assetlinks.json` · `/.WELL-KNOWN/ASSETLINKS.JSON` · `/.well-known/assetlinks.jsonx`를 열면, Then 보통 경로처럼 세션을 읽고 로그인 안 했으면 /login으로 보낸다(그대로 주는 것은 이 파일 하나뿐). matcher는 이 파일을 빼지 않는다 — Vercel은 matcher를 대소문자 없이 맞춰 `/.Well-Known/…`도 미들웨어를 건너뛰었다(2026-12-23 검토, 운영 확인)

## 기본값 (정한 것)
- 앱 이름은 사이트 제목과 같은 '병원 업무 도구'(앱 쪽 설정, 이 저장소 밖).

## 하지 않는 것
- 플레이 스토어 올리기, 웹 앱 매니페스트 · 서비스 워커, 폰 화면 모양.
