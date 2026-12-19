@echo off
rem ERP auto closing installer (spec erp-auto AC-17019.1). ASCII only so any code page reads it.
rem install.ps1 asks for admin rights (UAC) exactly once.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
