@echo off
rem MediAi: start the AI computer (specs/mediai AC-13004.6). Save as UTF-8 without BOM, CRLF.
rem Korean text goes only after "chcp 65001", at the end of the file.
title MediAi
if not exist "%~dp0start.ps1" goto unzip
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1"
if "%errorlevel%"=="0" exit /b 0

chcp 65001 >nul
echo.
echo 켜지 못했어요. 이 창을 사진으로 찍어 보내 주세요.
echo 아무 키나 누르면 이 창이 닫혀요.
pause >nul
exit /b 1

:unzip
chcp 65001 >nul
echo.
echo 압축을 먼저 풀어 주세요.
echo 받은 압축 파일에 마우스 오른쪽 단추를 누르고 [압축 풀기]를 누른 뒤, 풀린 폴더에서 이 파일을 다시 눌러 주세요.
echo.
echo 아무 키나 누르면 이 창이 닫혀요.
pause >nul
exit /b 1
