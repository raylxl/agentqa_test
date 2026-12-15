@echo off
rem Dual push (2026-12-15). ASCII-only on purpose: cmd mangles non-ASCII args across codepages.
rem   GitHub main      = desensitized (no .chrome-cdp / no company-package secrets)
rem   Gitee gitee-full = full (company credentials + runtime state + collected artifacts)
rem Work in agentqa_test on branch main; run this script for both pushes.
setlocal
set REPO=%~dp0
if "%REPO:~-1%"=="\" set REPO=%REPO:~0,-1%
set GITEE_WT=%REPO%\..\agentqa_test_gitee

echo [1/3] GitHub: push main
git -C "%REPO%" push origin main || goto :err

echo [2/3] sync main -^> gitee-full
git -C "%GITEE_WT%" merge main -m "sync: main -> gitee-full" || goto :err

echo [3/3] Gitee: push gitee-full
git -C "%GITEE_WT%" push gitee gitee-full || goto :err

echo [OK] dual push done
exit /b 0

:err
echo [FAIL] stopped at previous step
exit /b 1
