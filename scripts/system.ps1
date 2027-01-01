param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('update', 'stop', 'collect', 'collect-gyeonggi')]
  [string]$Action
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$port = 3000
$url = "http://127.0.0.1:$port/"
$runtimeUrl = $url + 'estate-runtime.txt'
$modules = (Join-Path $root 'node_modules') + '\'

function Get-AppServer {
  $listener = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $listener) { return @{ Kind = 'stopped'; Text = '앱이 꺼져 있습니다.' } }

  $server = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
  $command = [string]$server.CommandLine
  $inProject = $command.IndexOf($modules, [StringComparison]::OrdinalIgnoreCase) -ge 0
  $isNextCli = $command -match '\\next\\dist\\bin\\next["\s]+(?:dev|start)(?:\s|$)'
  $isNextWorker = $command -match '\\next\\dist\\server\\lib\\start-server\.js(?:["\s]|$)'
  if ($server.Name -ne 'node.exe' -or -not $inProject -or -not ($isNextCli -or $isNextWorker)) {
    return @{ Kind = 'other'; Text = "다른 프로그램이 ${port}번 포트를 사용 중입니다." }
  }

  if ($isNextWorker) {
    $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($server.ParentProcessId)"
    $command = [string]$parent.CommandLine
    if ($parent.Name -eq 'node.exe' -and $command.IndexOf($modules, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and
        $command -match '\\next\\dist\\bin\\next["\s]+dev(?:\s|$)') {
      $server = $parent
    }
  }
  return @{ Kind = 'running'; Text = '앱이 실행 중입니다.'; ProcessId = $server.ProcessId }
}

function Stop-AppServer {
  $state = Get-AppServer
  if ($state.Kind -eq 'other') { throw $state.Text }
  if ($state.Kind -eq 'stopped') { return }

  $ErrorActionPreference = 'Continue'
  $result = & taskkill.exe /PID $state.ProcessId /T /F 2>&1
  $code = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($code -ne 0) { throw ("앱을 종료하지 못했습니다. " + ($result -join ' ')) }

  $deadline = [DateTime]::UtcNow.AddSeconds(10)
  do {
    $state = Get-AppServer
    if ($state.Kind -eq 'stopped') { return }
    Start-Sleep -Milliseconds 300
  } while ([DateTime]::UtcNow -lt $deadline)
  throw "${port}번 포트가 아직 사용 중입니다. 앱이 다시 실행 중인지 확인해 주세요."
}

function Update-Main {
  $branch = & git.exe branch --show-current
  if ($LASTEXITCODE -ne 0 -or $branch -ne 'main') { throw '백엔드 폴더의 main 브랜치에서 업데이트할 수 있습니다.' }

  Write-Output 'GitHub에서 최신 코드를 확인하는 중입니다.'
  $ErrorActionPreference = 'Continue'
  & git.exe pull --ff-only origin main 2>&1 | ForEach-Object { $_.ToString() }
  $code = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($code -ne 0) { throw '코드를 업데이트하지 못했습니다. 위 Git 메시지를 확인해 주세요.' }
}

# 켜져 있는 앱을 끄기 전에 새 코드를 빌드해 두면 다시 켜는 동안만 끊긴다.
function Build-NewApp {
  if ((Get-AppServer).Kind -ne 'running') { return }
  $installed = Join-Path $root 'node_modules\.installed-lock.json'
  if (-not (Test-Path -LiteralPath $installed) -or
      (Get-FileHash -LiteralPath $installed).Hash -ne (Get-FileHash -LiteralPath (Join-Path $root 'package-lock.json')).Hash) {
    Write-Output '설치 패키지가 바뀌어 앱을 먼저 끄고 업데이트합니다. 몇 분 걸릴 수 있습니다.'
    return
  }
  Write-Output '앱을 켜 둔 채 새 코드를 준비하는 중입니다.'
  $ErrorActionPreference = 'Continue'
  & npm.cmd run -s prepare-update 2>&1 | ForEach-Object { $_.ToString() }
  $code = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($code -ne 0) { throw '새 코드를 빌드하지 못해 쓰던 앱을 그대로 두었습니다. 위 기록을 확인해 주세요.' }
}

function Start-AppServer {
  Write-Output '앱을 다시 실행하는 중입니다.'
  $logFolder = Join-Path $env:LOCALAPPDATA 'ApartmentPrice'
  New-Item -ItemType Directory -Path $logFolder -Force | Out-Null
  $log = Join-Path $logFolder 'launcher.log'
  $errorLog = Join-Path $logFolder 'launcher-error.log'
  $env:ESTATE_SKIP_BROWSER = '1'
  $launcher = Start-Process -FilePath $env:ComSpec -ArgumentList '/d /c call Run.bat < NUL' -WorkingDirectory $root `
    -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError $errorLog -PassThru

  $deadline = [DateTime]::UtcNow.AddMinutes(10)
  do {
    try {
      $page = Invoke-WebRequest -Uri $runtimeUrl -UseBasicParsing -TimeoutSec 2 -MaximumRedirection 0
      if ($page.StatusCode -eq 200 -and $page.Content.Trim() -eq 'real-estate-price') {
        Write-Output "앱을 열었습니다. $url"
        return
      }
    } catch {
      # 설치와 첫 화면 준비가 끝나기 전에는 주소가 응답하지 않을 수 있다.
    }
    if ($launcher.HasExited) { break }
    Start-Sleep -Milliseconds 800
  } while ([DateTime]::UtcNow -lt $deadline)

  if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Encoding UTF8 -Tail 16 }
  if (Test-Path -LiteralPath $errorLog) { Get-Content -LiteralPath $errorLog -Encoding UTF8 -Tail 12 }
  throw "앱 시작을 확인하지 못했습니다. 실행 기록: $log"
}

Set-Location -LiteralPath $root
try {
  switch ($Action) {
    'update' {
      Update-Main
      Build-NewApp
      Stop-AppServer
      Start-AppServer
    }
    'stop' {
      Stop-AppServer
      Write-Output '앱을 종료했습니다.'
    }
    { $_ -in 'collect', 'collect-gyeonggi' } {
      $refresh = if ($Action -eq 'collect') { @('3') } else { @('36', 'gyeonggi') }
      $ErrorActionPreference = 'Continue'
      & npm.cmd run -s refresh -- @refresh 2>&1 | ForEach-Object { $_.ToString() }
      $code = $LASTEXITCODE
      $ErrorActionPreference = 'Stop'
      if ($code -ne 0) { throw '수집 또는 지도 좌표 갱신에 실패한 단계가 있습니다. 작업 기록을 확인해 주세요.' }
    }
  }
} catch {
  Write-Output ("오류: " + $_.Exception.Message)
  exit 1
}
