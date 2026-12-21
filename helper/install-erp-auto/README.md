# ERP 자동 마감 (의사랑) 설치

정한 시각에 의사랑 통계에서 엑셀을 받아 ERP 마감일지를 저절로 채우는 프로그램이에요. 웹앱과 따로 돌아요.

## 설치
1. 받은 `erp-auto-1.0.2.zip`을 오른쪽 클릭 → '모두 압축 풀기'를 해요.
2. 푼 폴더의 `설치.cmd`를 두 번 눌러요.
3. '이 앱이 디바이스를 변경하도록 허용하시겠어요?' 창이 한 번 뜨면 [예]를 눌러요. 묻는 것은 이 한 번뿐이에요.
4. 설정 창이 한 번 떠요. 다음부터는 바탕화면의 `ERP 자동 마감`을 두 번 누르면 열려요. 프로그램은 컴퓨터를 켤 때마다 저절로 켜져요.
5. 자동 채우기는 꺼진 채로 깔려요. 설정 창에서 [지금 채우기]로 하루를 먼저 해 본 뒤 켜 주세요.

## 무엇이 깔리나
- 프로그램: `C:\Program Files (x86)\Seoseungkwan\ErpAuto\app` (`ErpAuto.exe` 트레이 · `ErpAutoAgent.exe` 일꾼)
- 예약 작업 둘: 작업 스케줄러의 `\Seoseungkwan\` 폴더에 `ErpAuto Tray`(로그인 때 켬) · `ErpAuto Agent`(트레이가 부를 때만, 관리자 권한)
- 받는 폴더: `C:\ProgramData\Seoseungkwan\ErpAuto\out` — 관리자만 열 수 있어요. 받은 엑셀은 읽은 바로 뒤 지워요.
- 일꾼이 멈춰도 메모리 덤프가 남지 않게 Windows 오류 보고에서 `ErpAutoAgent.exe`를 빼요(레지스트리 두 줄).
- 바탕화면 바로 가기 `ERP 자동 마감`
- 의사랑 · ERP 비밀번호는 두지 않아요. 의사랑 안에는 아무것도 쓰지 않아요.

## 지우기
`C:\Program Files (x86)\Seoseungkwan\ErpAuto\uninstall.ps1`을 오른쪽 클릭 → 'PowerShell에서 실행'. 관리자 허락 창에서 [예]를 누르면 프로그램 · 예약 작업 · 받는 폴더 · 오류 보고 빼기 줄을 지우고, 설정 · 기록 · ERP 창 로그인(`%LOCALAPPDATA%\Seoseungkwan\ErpAuto`)은 물어본 뒤 지워요.

## 만드는 사람
저장소 맨 위에서 `powershell -NoProfile -ExecutionPolicy Bypass -File helper/install-erp-auto/make-zip.ps1` → `dist/erp-auto-1.0.2.zip`(1판은 서명 없음).
