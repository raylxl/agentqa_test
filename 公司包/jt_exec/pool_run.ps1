<#
pool_run.ps1 — 浏览器实例池的 Windows 入口（与 pool_run.sh 同契约，2026-12-10 补）

背景：标准入口 pool_run.sh 是 bash 脚本；Windows 宿主若没有 bash（本机实测无），
采集/执行类执行器就跑不起来。本文件按同一契约补 PowerShell 版：
  acquire 空闲实例(有锁的跳过) → 后台心跳续租(5min) → 跑执行器(端口以第一个参数传入) → release(页签归位+删锁)

用法:
  pwsh -File pool_run.ps1 -Script <执行器.js> [执行器参数...]
  pwsh -File pool_run.ps1 -SelfTest            # 只校验 租-放 链路，不跑执行器
环境变量:
  POOL_START    起始端口（默认 9334，防抢 9333 交互主实例）
  POOL_PURPOSE  用途标签（默认＝执行器文件名）
说明: 心跳用后台 Job，随本脚本退出自动清理；长跑（>60min）必须在同一个 pwsh 进程里跑，
      被强杀时锁由 browser_pool 的超时回收接管。
#>
param(
    [string]$Script = "",
    [string]$NodePath = "",
    [switch]$SelfTest,
    [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest
)

$ErrorActionPreference = "Stop"
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
Push-Location $here
try {
    $node = if ($NodePath) { $NodePath } else { (Get-Command node -ErrorAction SilentlyContinue).Source }
    if (-not $node) { Write-Error "找不到 node：请把 node 加入 PATH，或用 -NodePath 指定" }
    $start = if ($env:POOL_START) { $env:POOL_START } else { "9334" }

    $acquired = $null
    $hb = $null
    try {
        $purpose = if ($env:POOL_PURPOSE) { $env:POOL_PURPOSE } elseif ($Script) { Split-Path -Leaf $Script } else { "pool_run" }
        $json = & $node browser_pool.js acquire $purpose $start
        $obj = $json | ConvertFrom-Json -ErrorAction SilentlyContinue
        $port = if ($obj) { $obj.port } else { $null }
        if (-not $port) {
            Write-Host "[pool_run] 无空闲实例: $json"
            exit 1
        }
        $acquired = $port
        Write-Host "[pool_run] 租借 $port ← $($json)"

        if ($SelfTest) {
            Write-Host "[pool_run] SelfTest：租借成功，立即释放"
            exit 0
        }
        if (-not $Script) { Write-Error "缺 -Script <执行器.js>" }

        $hb = Start-Job -ScriptBlock {
            param($node, $port)
            while ($true) {
                Start-Sleep -Seconds 300
                & $node browser_pool.js touch $port | Out-Null
            }
        } -ArgumentList $node, $port

        & $node $Script $port @Rest
        $code = $LASTEXITCODE
        exit $code
    }
    finally {
        if ($hb) { Stop-Job $hb -ErrorAction SilentlyContinue; Remove-Job $hb -Force -ErrorAction SilentlyContinue }
        if ($acquired) {
            & $node browser_pool.js release $acquired | Out-Null
            Write-Host "[pool_run] 已释放 $acquired"
        }
        Pop-Location
    }
}
catch {
    Write-Host "[pool_run] 失败: $($_.Exception.Message)"
    Pop-Location
    exit 2
}
