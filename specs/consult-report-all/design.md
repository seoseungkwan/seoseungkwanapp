# 설계: 의원 보고서 한꺼번에 받기

## 0. 큰 결정
- 인쇄 창(`window.print`)은 한 번에 파일 하나라 의원 수만큼 창이 뜬다 → 브라우저 안에서 PDF를 바로 만든다. 새 꾸러미 없이 이미 쓰는 `fflate`로 압축한다
- 보고서 자료(`ReportBody`)에서 바로 쪽을 짠다(화면을 찍지 않는다). 화면과 글이 어긋나지 않게 두 글을 견주는 시험을 둔다
- 글은 PDF에 그림으로 넣는다. 브라우저 글꼴을 PDF에 넣으려면 글꼴 파일을 풀어 다시 묶어야 해서 이번에는 하지 않는다. 794×1123 종이를 두 배(1588×2246)로 그려 인쇄해도 또렷하다
- 새 표 · 새 함수 · 도우미 명령 · 서버 경로 없음. 보고서는 `buildReport` 그대로(셈을 바꾸지 않는다)

## 1. 셈 `src/lib/consulting/` (순수 함수)
- `reportPages.ts`: `reportPages(body, measure) → ReportPage[]`. 쪽마다 그릴 것(글 · 선 · 네모)의 자리. 글 너비는 부르는 쪽이 준다. 낱말에서 줄을 바꾸고, 한 낱말이 칸보다 길면 글자에서 나눈다
- `reportFile.ts`: `pdfFile({title, pages}) → Uint8Array`(쪽마다 압축한 그림 하나, A4) · `squeeze(rgba, width) → Uint8Array`(윗줄과의 차이로 바꿔 압축) · `fileNames(list)` · `zipName`
- `reportLeak.ts`: `leakedNames(body, own, others)`. 원장님용 글에 다른 의원 이름이 있는지

## 2. 화면 `src/components/consulting/report/`
- `AllReports.tsx`: 단추와 창. 자료는 틀(`useConsulting`)의 것을 쓰고 고치던 글은 `kept`의 `report|의원`에서 읽는다. 긴 기간은 의원마다 차례로 `needLong`으로 부른다
- `drawReport.ts`: 캔버스에 그리기(색은 밝은 종이 `data-paper` 토큰, 글꼴은 앱 글꼴) → `pdfFile`. 의원 하나를 만들 때마다 화면에 숨 쉴 틈을 준다
- `ReportScreen.tsx`: 위 줄에 단추 하나를 더한다

## 3. 확인
- 셈 시험(쪽 나눔 · 이름 · 섞임) + 화면 글과 견주는 시험 + 창 시험
- 진짜 브라우저 하네스(지어낸 자료)에서 PDF를 실제로 받아 열어 본다
