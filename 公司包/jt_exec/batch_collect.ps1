<#
batch_collect.ps1 — 蓝湖采集批处理器（2026-12-10 · 优化项）

优化点：
  1) 并发：多个 CDP 端口并行抓取（默认 3 路），把串行墙钟压下来
  2) 重试：单条失败（rc!=0，多为页面渲染超时）自动重试 1 次，重试前等 5 秒
  3) 隔离：只用池里空闲/新起实例，不碰用户业务实例（9334-9341 有业务页）

用法：
  powershell -NoProfile -ExecutionPolicy Bypass -File batch_collect.ps1 -Jobs 3
参数：
  -Jobs        并发路数（默认 3，上限 4）
  -OutDir      产物目录
  -NamesFile   每行 "菜单名<TAB>输出名" 的清单文件（UTF-8）
#>
param(
    [int]$Jobs = 3,
    [string]$OutDir = "D:\tester\ZCodetest\基线任务_20261210_r2\需求文档_优化后",
    [string]$NamesFile = "D:\tester\ZCodetest\基线任务_20261210_r2\_batch_list.txt"
)
$ErrorActionPreference = "Stop"
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
$node = (Get-Command node).Source
$lanhu = "D:\tester\ZCodetest\agentqa_test\公司包\lanhu_exec"
$pool  = "D:\tester\ZCodetest\agentqa_test\公司包\jt_exec"
$log   = "D:\tester\ZCodetest\基线任务_20261210_r2\_batch_logs"
New-Item -ItemType Directory -Force -Path $OutDir, $log | Out-Null
if ($Jobs -gt 4) { $Jobs = 4 }

# 1) 租借 $Jobs 个实例
$ports = @()
Push-Location $pool
for ($i = 0; $i -lt $Jobs; $i++) {
    $j = & $node browser_pool.js acquire "baseline-batch" 9343 2>$null
    $p = ($j | ConvertFrom-Json -ErrorAction SilentlyContinue).port
    if ($p) { $ports += [int]$p; Write-Host "[pool] 租借 $p" }
    else { Write-Host "[pool] 未取得实例: $j" }
}
Pop-Location
if ($ports.Count -eq 0) { Write-Host "[RED] 无可用实例"; exit 2 }

# 2) 读任务清单
$items = @()
foreach ($ln in Get-Content $NamesFile -Encoding utf8) {
    if (-not $ln.Trim()) { continue }
    $parts = $ln -split "`t"
    if ($parts.Count -lt 2) { continue }
    $items += [pscustomobject]@{ Menu = $parts[0].Trim(); Name = $parts[1].Trim() }
}
Write-Host "[i] 任务 $($items.Count) 条 · 并发 $($ports.Count) · 输出 $OutDir"

# 3) 并发执行（每路一个槽位）
$results = @()
$queue = [System.Collections.Queue]::new()
$items | ForEach-Object { $queue.Enqueue($_) }
$running = @{}
$sw = [System.Diagnostics.Stopwatch]::StartNew()

function Start-One($item, $port, $idx) {
    $lf = Join-Path $log ("{0}_{1}.log" -f $idx, ($item.Name -replace '[\\/:*?"<>|]', '_'))
    $args = @("$lanhu\collect_lanhu_req.js", "$port", "--menu", $item.Menu, "--outdir", $OutDir, "--name", $item.Name)
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $node
    $psi.Arguments = ($args | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -join ' '
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    $pr = [System.Diagnostics.Process]::Start($psi)
    return @{ Proc = $pr; Item = $item; Port = $port; Log = $lf; Started = $sw.Elapsed.TotalSeconds }
}

$idx = 0
while ($queue.Count -gt 0 -or $running.Count -gt 0) {
    while ($queue.Count -gt 0 -and $running.Count -lt $ports.Count) {
        $it = $queue.Dequeue()
        $port = $ports[$running.Count % $ports.Count]
        $idx++
        $h = Start-One $it $port $idx
        $running[$h.Proc.Id] = $h
    }
    foreach ($kv in @($running.GetEnumerator())) {
        $h = $kv.Value
        if ($h.Proc.HasExited) {
            $out = $h.Proc.StandardOutput.ReadToEnd()
            $err = $h.Proc.StandardError.ReadToEnd()
            ($out + "`n" + $err) | Set-Content -Path $h.Log -Encoding utf8
            $rc = $h.Proc.ExitCode
            $retried = $false
            if ($rc -ne 0) {
                # 重试一次（优化项 2）
                Start-Sleep -Seconds 5
                $h2 = Start-One $h.Item $h.Port (++$idx)
                $h2.Proc.WaitForExit()
                $out2 = $h2.Proc.StandardOutput.ReadToEnd() + "`n" + $h2.Proc.StandardError.ReadToEnd()
                ($out + "`n--- RETRY ---`n" + $out2) | Set-Content -Path $h.Log -Encoding utf8
                $rc = $h2.Proc.ExitCode
                $retried = $true
            }
            $results += [pscustomobject]@{ Name = $h.Item.Name; Port = $h.Port; RC = $rc; Retried = $retried; Sec = [math]::Round($sw.Elapsed.TotalSeconds, 0) }
            Write-Host ("[{0}] {1} rc={2} 重试={3}" -f $h.Port, $h.Item.Name, $rc, $retried)
            $running.Remove($kv.Key)
        }
    }
    Start-Sleep -Milliseconds 400
}
$sw.Stop()

# 4) 释放实例
Pop-Location 2>$null
Push-Location $pool
foreach ($p in $ports) { & $node browser_pool.js release $p 2>$null | Out-Null; Write-Host "[pool] 释放 $p" }
Pop-Location

$ok = ($results | Where-Object { $_.RC -eq 0 }).Count
Write-Host ""
Write-Host ("[DONE] 成功 {0}/{1} · 并发 {2} · 批量墙钟 {3:N0} 秒" -f $ok, $results.Count, $ports.Count, $sw.Elapsed.TotalSeconds)
$results | ForEach-Object { Write-Host ("   {0,-46} rc={1} 重试={2} 完成于 {3}s" -f $_.Name.Substring(0, [Math]::Min(44, $_.Name.Length)), $_.RC, $_.Retried, $_.Sec) }
