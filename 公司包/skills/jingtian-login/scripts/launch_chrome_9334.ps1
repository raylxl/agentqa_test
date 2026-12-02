# 启动带防 https 升级参数的 Chrome 9334 独立实例（鲸天登录专用）
# 已在运行：输出 __RUNNING__ 并退出；未运行：启动后输出 __STARTED__ <版本>；失败输出 __FAILED__ 退出码 1
$ErrorActionPreference = 'Stop'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
# 2026-12-02：根解析不再写死发起机路径——AGENT_WORKSPACE → 上溯 marker/junction → 部署登记 → 报错
function Resolve-AgentRoot([string]$StartDir) {
  $cands = @()
  foreach ($e in @($env:AGENT_WORKSPACE, $env:ZCODE_PROJECT_DIR, $env:CLAUDE_PROJECT_DIR)) { if ($e) { $cands += $e } }
  $d = $StartDir
  for ($i = 0; $i -lt 10 -and $d; $i++) {
    $cands += $d
    $item = Get-Item -LiteralPath $d -Force -ErrorAction SilentlyContinue
    if ($item -and $item.LinkType -and $item.Target) {
      $t = @($item.Target)[0]
      if ($t) { $d = [IO.Path]::GetFullPath($t); continue }
    }
    $d = Split-Path -Parent $d
  }
  $reg = Join-Path $HOME '.testagent_deploy.json'
  if (Test-Path $reg) {
    try { $r = (Get-Content -Raw $reg | ConvertFrom-Json).root; if ($r) { $cands += $r } } catch { }
  }
  foreach ($c in $cands) {
    if (-not $c) { continue }
    if ((Test-Path (Join-Path $c 'agentqa_test')) -or (Test-Path (Join-Path $c '.chrome-cdp'))) { return $c }
  }
  return $null
}
$Root = Resolve-AgentRoot $ScriptDir
if (-not $Root) { Write-Output '__FAILED__ 未找到工作区根（AGENT_WORKSPACE / 上溯 agentqa_test / 部署登记均无）'; exit 1 }
$Profile = Join-Path $Root '.chrome-cdp-2'
if (-not (Test-Path $Profile)) { New-Item -ItemType Directory -Path $Profile | Out-Null }
$Chrome = @('C:\Program Files\Google\Chrome\Application\chrome.exe', (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $Chrome) { Write-Output '__FAILED__ 未找到 Google Chrome'; exit 1 }

# 已在跑就直接复用（幂等）
try {
  $null = Invoke-RestMethod -Uri 'http://127.0.0.1:9334/json/version' -TimeoutSec 2
  Write-Output '__RUNNING__'
  exit 0
} catch { }

Start-Process -FilePath $Chrome -ArgumentList @(
  '--remote-debugging-port=9334',
  ('--user-data-dir=' + (Join-Path $Root '.chrome-cdp-2')),
  '--no-first-run',
  '--no-default-browser-check',
  '--start-maximized',
  '--ignore-certificate-errors',
  '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,HttpsFirstModeV2ForEngagedSites'
)
Start-Sleep -Seconds 4
try {
  $v = Invoke-RestMethod -Uri 'http://127.0.0.1:9334/json/version' -TimeoutSec 5
  Write-Output ('__STARTED__ ' + $v.Browser)
} catch {
  Write-Output '__FAILED__'
  exit 1
}
