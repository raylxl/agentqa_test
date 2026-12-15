@echo off
REM 双推入口（2026-12-15 立）
REM   GitHub(main)      = 脱敏：无 .chrome-cdp / 无公司包凭证
REM   Gitee(gitee-full) = 全量：公司包凭证 + 运行态 + 采集产物 out/
REM 日常只跑本脚本；改代码仍然在 agentqa_test 目录的 main 分支上。
setlocal
set REPO=%~dp0
set GITEE_WT=%~dp0..\agentqa_test_gitee

echo [1/3] GitHub: push main
git -C "%REPO%" push origin main || goto :err

echo [2/3] 同步 main -^> gitee-full
git -C "%GITEE_WT%" merge main -m "sync: main -> gitee-full" || goto :err

echo [3/3] Gitee: push gitee-full
git -C "%GITEE_WT%" push gitee gitee-full || goto :err

echo [OK] 双推完成
exit /b 0

:err
echo [FAIL] 上一步失败，已停止
exit /b 1
