@echo off
rem ERP auto closing installer (spec erp-auto AC-17019.1, AC-17019.7). ASCII only up to "chcp" so any code page reads it.
rem Full paths only: a clinic PC had System32 missing from PATH (exit 9009, AC-17019.8).
rem install.ps1 asks for admin rights (UAC) exactly once. Exit 40 = install.ps1 already showed the reason (3 and 9009 are cmd itself).
if not defined SystemRoot set "SystemRoot=C:\Windows"
set "PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%~dp0install.ps1" goto nofiles
if not exist "%~dp0app\ErpAuto.exe" goto nofiles
"%PS%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
set "CODE=%ERRORLEVEL%"
if "%CODE%"=="0" exit /b 0
if "%CODE%"=="40" exit /b 40
"%SystemRoot%\System32\chcp.com" 65001 >nul
echo.
echo 설치하지 못했습니다. (번호 %CODE%)
echo 이 창을 사진으로 찍어 보내 주세요.
echo.
echo 아무 키나 누르면 이 창이 닫힙니다.
pause >nul
exit /b 1

:nofiles
"%SystemRoot%\System32\chcp.com" 65001 >nul
echo.
echo 압축을 먼저 풀어 주세요. 설치에 필요한 파일이 이 폴더에 없습니다.
echo.
echo 1. 받은 zip 파일을 오른쪽 클릭하고 [모두 압축 풀기]를 누르세요.
echo 2. 새로 생긴 폴더를 열고 그 안의 설치.cmd를 두 번 누르세요.
echo.
echo 아무 키나 누르면 이 창이 닫힙니다.
pause >nul
exit /b 2
