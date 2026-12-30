param(
  [TimeSpan]$At = [TimeSpan]::FromMinutes(257)
)

$ErrorActionPreference = 'Stop'
if ($At -lt [TimeSpan]::Zero -or $At -ge [TimeSpan]::FromDays(1)) {
  throw 'Choose a time between 00:00 and 23:59.'
}

$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$runner = Join-Path $PSScriptRoot 'run-daily-collection.mjs'
if (-not (Test-Path -LiteralPath (Join-Path $root '.env') -PathType Leaf) -or
    -not (Test-Path -LiteralPath (Join-Path $root 'node_modules\tsx') -PathType Container)) {
  throw 'Set up .env and run Run.bat once to install the app before registering the daily collection.'
}

$name = 'ApartmentPrice-DailySeoul'
$existing = Get-ScheduledTask -TaskPath '\' -TaskName $name -ErrorAction SilentlyContinue
if ($existing.State -eq 'Running') { throw 'Wait for the active daily collection before updating the schedule.' }

$now = Get-Date
$start = $now.Date.Add($At)
if ($start -le $now) { $start = $start.AddDays(1) }

$nodeArg = "'" + $node.Replace("'", "''") + "'"
$runnerArg = "'" + $runner.Replace("'", "''") + "'"
$shell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$arguments = "-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -Command `"`$ErrorActionPreference = 'Stop'; & $nodeArg $runnerArg; exit `$LASTEXITCODE`""
$action = New-ScheduledTaskAction -Execute $shell -Argument $arguments -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Daily -At $start
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::FromMinutes(30))

Register-ScheduledTask -TaskPath '\' -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings `
  -Description 'Collect Seoul apartment sales for the latest three months and refresh map coordinates.' -Force | Out-Null
Get-ScheduledTaskInfo -TaskPath '\' -TaskName $name | Select-Object TaskName, NextRunTime
