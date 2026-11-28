@echo off
if "%ROBOTYARD_BUN%"=="" set "ROBOTYARD_BUN=bun"
"%ROBOTYARD_BUN%" "%~dp0..\bin\timon" %*
