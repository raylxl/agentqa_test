# lanhu_quickstep.ps1 — 蓝湖零差异快路径一键执行（v1 2026-12-18）
#
# 顺序：timeline begin → pool_run 快检 → lanhu_quickcheck.py 比对
#       → 写 _采集登记.md → timeline end。
# 退出码：0=ZERO_DIFF；2=ZERO_DIFF_TEXT（先 --backfill-md5 重判，不得免深采）；
#         1=DIFF/ERROR（走深采四道闸门）或任一步失败。
# -DryRun 只打印命令不执行；-SelfTest 用夹具日志跑登记模板填充。
param(
    [string]$Id = "",
    [string]$Round = "",
    [string]$Menu = "",
    [string]$Manifest = "",
    [string]$Artifact = "",
    [string]$OutDir = "",
    [switch]$DryRun,
    [switch]$SelfTest
)

$ErrorActionPreference = "Stop"
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$pkgRoot = Split-Path -Parent $here
$repoRoot = Split-Path -Parent $pkgRoot
$timeline = Join-Path $repoRoot "Agent本体\tools\timeline_mark.py"
$poolRun = Join-Path $pkgRoot "jt_exec\pool_run.ps1"
$quickJs = Join-Path $here "lanhu_quickcheck.js"
$quickPy = Join-Path $here "lanhu_quickcheck.py"

function Get-QuickcheckVerdict([string]$Text) {
    if ($Text -match '结论：\s*(ZERO_DIFF_TEXT|ZERO_DIFF|DIFF)') { return $Matches[1] }
    return ""
}

function Get-QuickcheckExit([string]$Verdict) {
    switch ($Verdict) {
        "ZERO_DIFF" { return 0 }
        "ZERO_DIFF_TEXT" { return 2 }
        default { return 1 }
    }
}

function Get-VerdictHint([string]$Verdict) {
    switch ($Verdict) {
        "ZERO_DIFF" { return "文本/图片/章节零差异（快路径）：只登记「确认+改名/文档头更新」＋差异报告，不深采、不改需求正本。" }
        "ZERO_DIFF_TEXT" { return "文本零差异但图片 md5/章节未核对（降级）——先跑 lanhu_quickcheck.py --backfill-md5 回填清单后重判，仍降级则不得免深采。" }
        default { return "存在差异或错误：交深采（collect_lanhu_req.js 全流程 + 四道闸门）。" }
    }
}

function Build-Registration([string]$RoundLabel, [string]$TimelineId, [string]$MenuName,
    [string]$ManifestPath, [string]$StartTime, [string]$EndTime, [string]$Verdict,
    [int]$QuickCode, [string]$MetaPath, [string]$CachePath, [string]$ToolOutput) {
    $r = if ($RoundLabel) { $RoundLabel } else { "采集" }
    $L = New-Object System.Collections.Generic.List[string]
    $L.Add("# _采集登记（$r）")
    $L.Add("")
    $L.Add("- 执行时刻：$StartTime ~ $EndTime（北京时间）")
    $L.Add("- 时间线 id：$TimelineId")
    $L.Add("- 菜单（树内逐字）：$MenuName")
    $L.Add("- 快检执行器：公司包/jt_exec/pool_run.ps1 -Script 公司包/lanhu_exec/lanhu_quickcheck.js")
    if ($ManifestPath) { $L.Add("- 比对清单：``$ManifestPath``") }
    if ($MetaPath) { $L.Add("- 快检产物：``$MetaPath``") }
    if ($CachePath) { $L.Add("- 采集缓存：``$CachePath``") }
    $L.Add("- 原始输出留档：``_采集_quickcheck.log``、``_采集_quickcheck_cmp.log``")
    $L.Add("")
    $L.Add("## 工具原始结论")
    $L.Add("")
    $L.Add("``lanhu_quickcheck.py`` 退出码 $QuickCode（$Verdict）：")
    if ($ToolOutput) { $L.Add($ToolOutput.TrimEnd()) }
    $L.Add("")
    $L.Add("## 结论")
    $L.Add("")
    $L.Add("- **$Verdict（exit $QuickCode）**：$(Get-VerdictHint $Verdict)")
    $L.Add("")
    $L.Add("## 登记")
    $L.Add("")
    $L.Add("- 判定：$Verdict；按退出码处置（0 登记继续 / 2 回填 md5 重判 / 1 深采）。")
    return ($L -join [Environment]::NewLine) + [Environment]::NewLine
}

function Write-Utf8NoBom([string]$Path, [string]$Text) {
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $Text, $enc)
}

function Invoke-SelfTest {
    $fixture = @"
[lanhu_quickcheck] 菜单：fixture菜单
  结论：ZERO_DIFF_TEXT
  文本：一致（快检 12 行 / 缓存 12 行）
  图片：快检 1 / 清单 1（一致）｜隐藏 0 / 0
  图片 md5：快检 1 张（无法核对（清单缺 imageMd5 → 降级））
  章节：快检 2 / 清单 2（一致）
"@
    $verdict = Get-QuickcheckVerdict $fixture
    $code = Get-QuickcheckExit $verdict
    $reg = Build-Registration -RoundLabel "优化后·采集" -TimelineId "selftest-id" -MenuName "fixture菜单" `
        -ManifestPath "C:/tmp/manifest.json" -StartTime "2026-12-18 08:00:00" `
        -EndTime "2026-12-18 08:00:05" -Verdict $verdict -QuickCode $code `
        -MetaPath "C:/tmp/meta.json" -CachePath "C:/tmp/cache" -ToolOutput $fixture
    $tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("lanhu_quickstep_selftest_" + [guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Force -Path $tmp | Out-Null
    $p = Join-Path $tmp "_采集登记.md"
    Write-Utf8NoBom $p $reg
    $back = [System.IO.File]::ReadAllText($p, [System.Text.Encoding]::UTF8)
    $checks = @(
        @("判定解析", ($verdict -eq "ZERO_DIFF_TEXT")),
        @("退出码映射", ((Get-QuickcheckExit "ZERO_DIFF") -eq 0 -and (Get-QuickcheckExit "ZERO_DIFF_TEXT") -eq 2 -and (Get-QuickcheckExit "DIFF") -eq 1)),
        @("登记骨架", ($back.Contains("# _采集登记") -and $back.Contains("selftest-id") -and $back.Contains("ZERO_DIFF_TEXT") -and $back.Contains("_采集_quickcheck.log")))
    )
    $bad = 0
    foreach ($c in $checks) {
        if ($c[1]) { Write-Host ("PASS " + $c[0]) } else { Write-Host ("FAIL " + $c[0]); $bad++ }
    }
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host ("---- {0}/{1} 通过 ----" -f ($checks.Count - $bad), $checks.Count)
    if ($bad -eq 0) { return 0 } else { return 1 }
}

if ($SelfTest) {
    exit (Invoke-SelfTest)
}

if (-not $Id -or -not $Menu -or -not $Artifact) {
    Write-Host "[quickstep] 缺参数：-Id / -Menu / -Artifact 必填（-Manifest 可省，脚本按 menu 自动找）"
    exit 1
}
$outRoot = if ($OutDir) { [System.IO.Path]::GetFullPath($OutDir) } else { (Get-Location).Path }
$runLog = Join-Path $outRoot "_采集_quickcheck.log"
$errLog = Join-Path $outRoot "_采集_quickcheck.err"
$cmpLog = Join-Path $outRoot "_采集_quickcheck_cmp.log"
$regPath = Join-Path $outRoot "_采集登记.md"
$manifestFull = if ($Manifest) { [System.IO.Path]::GetFullPath($Manifest) } else { "" }
$artifactFull = [System.IO.Path]::GetFullPath($Artifact)

if ($DryRun) {
    Write-Host ("[dry-run] python -X utf8 `"$timeline`" begin --id `"$Id`" --phase lanhu" + $(if ($Round) { " --round `"$Round`"" } else { "" }) + " --actor lanhu-req-extract")
    Write-Host ("[dry-run] powershell -NoProfile -ExecutionPolicy Bypass -File `"$poolRun`" -Script `"$quickJs`" --menu `"$Menu`"")
    $qcDry = "python -X utf8 `"$quickPy`" --menu `"$Menu`""
    if ($manifestFull) { $qcDry += " --manifest `"$manifestFull`"" }
    Write-Host ("[dry-run] " + $qcDry)
    Write-Host ("[dry-run] 写 `"$regPath`"")
    Write-Host ("[dry-run] python -X utf8 `"$timeline`" end --id `"$Id`" --phase lanhu" + $(if ($Round) { " --round `"$Round`"" } else { "" }) + " --actor lanhu-req-extract --artifact `"$artifactFull`" --evidence `"快检 <verdict>（quickcheck exit <code>）`"")
    exit 0
}

$python = (Get-Command python -ErrorAction SilentlyContinue).Source
if (-not $python) { Write-Host "[quickstep] 找不到 python"; exit 1 }
foreach ($p in @($timeline, $poolRun, $quickJs, $quickPy)) {
    if (-not (Test-Path -LiteralPath $p)) { Write-Host "[quickstep] 缺文件：$p"; exit 1 }
}
if (-not (Test-Path -LiteralPath $artifactFull)) { Write-Host "[quickstep] 需求正本不存在：$artifactFull"; exit 1 }
if ($manifestFull -and -not (Test-Path -LiteralPath $manifestFull)) { Write-Host "[quickstep] 清单不存在：$manifestFull"; exit 1 }
if (-not (Test-Path -LiteralPath $outRoot)) { New-Item -ItemType Directory -Force -Path $outRoot | Out-Null }

# 1) timeline begin
$beginArgs = @("-X", "utf8", $timeline, "begin", "--id", $Id, "--phase", "lanhu")
if ($Round) { $beginArgs += @("--round", $Round) }
$beginArgs += @("--actor", "lanhu-req-extract")
$beginText = ((& $python @beginArgs 2>&1) | Out-String).TrimEnd()
$beginCode = $LASTEXITCODE
if ($beginText) { Write-Host $beginText }
if ($beginCode -ne 0) { Write-Host "[quickstep] timeline begin 失败（exit $beginCode）"; exit 1 }
$startTime = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
if ($beginText -match "开始\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})") { $startTime = $Matches[1] }

# 2) 池化快检（输出落文件，避免 pool_run 心跳进程占管道）
$argLine = '-NoProfile -ExecutionPolicy Bypass -File "' + $poolRun + '" -Script "' + $quickJs + '" --menu "' + $Menu + '"'
$proc = Start-Process -FilePath "powershell.exe" -ArgumentList $argLine -NoNewWindow -Wait -PassThru `
    -RedirectStandardOutput $runLog -RedirectStandardError $errLog
$jsCode = $proc.ExitCode
if (Test-Path -LiteralPath $errLog) {
    $errText = [System.IO.File]::ReadAllText($errLog, [System.Text.Encoding]::UTF8)
    if ($errText) { [System.IO.File]::AppendAllText($runLog, $errText, (New-Object System.Text.UTF8Encoding($false))) }
    Remove-Item -LiteralPath $errLog -Force -ErrorAction SilentlyContinue
}
Write-Host "[quickstep] 快检执行器退出码 $jsCode（日志 $runLog）"
if ($jsCode -ne 0) { Write-Host "[quickstep] 快检执行器失败，未写登记；按深采处理"; exit 1 }

# 3) 比对
$qcArgs = @("-X", "utf8", $quickPy, "--menu", $Menu)
if ($manifestFull) { $qcArgs += @("--manifest", $manifestFull) }
$qcText = ((& $python @qcArgs 2>&1) | Out-String).TrimEnd()
$qcCode = $LASTEXITCODE
Write-Utf8NoBom $cmpLog ($qcText + [Environment]::NewLine)
if ($qcText) { Write-Host $qcText }
$verdict = Get-QuickcheckVerdict $qcText
if (-not $verdict) { $verdict = if ($qcCode -eq 1) { "DIFF" } else { "ERROR" } }
if ($qcCode -eq 2 -or $verdict -eq "ERROR") {
    Write-Host "[quickstep] 比对 ERROR（exit $qcCode），未写登记；按深采处理"
    exit 1
}
$metaPath = ""
if ($qcText -match "快检产物：\s*(.+)") { $metaPath = $Matches[1].Trim() }
$cachePath = ""
if ($qcText -match "采集缓存：\s*(.+)") { $cachePath = $Matches[1].Trim() }
$endTime = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")

# 4) 登记（先登记，再 end）
$reg = Build-Registration -RoundLabel $Round -TimelineId $Id -MenuName $Menu `
    -ManifestPath $manifestFull -StartTime $startTime -EndTime $endTime -Verdict $verdict `
    -QuickCode $qcCode -MetaPath $metaPath -CachePath $cachePath -ToolOutput $qcText
Write-Utf8NoBom $regPath $reg
Write-Host "[quickstep] 已写登记：$regPath"

# 5) timeline end
$endArgs = @("-X", "utf8", $timeline, "end", "--id", $Id, "--phase", "lanhu")
if ($Round) { $endArgs += @("--round", $Round) }
$endArgs += @("--actor", "lanhu-req-extract", "--artifact", $artifactFull, "--evidence", "快检判定 $verdict（quickcheck exit $qcCode）")
$endText = ((& $python @endArgs 2>&1) | Out-String).TrimEnd()
$endCode = $LASTEXITCODE
if ($endText) { Write-Host $endText }
if ($endCode -ne 0) { Write-Host "[quickstep] timeline end 失败（exit $endCode）"; exit 1 }

if ($verdict -eq "ZERO_DIFF_TEXT") {
    Write-Host "[quickstep] ZERO_DIFF_TEXT：需回填 imageMd5 清单后重判，不得免深采"
    exit 2
}
exit (Get-QuickcheckExit $verdict)
