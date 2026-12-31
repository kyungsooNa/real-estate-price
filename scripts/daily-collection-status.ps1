$ErrorActionPreference = 'Stop'

try {
  $task = Get-ScheduledTask -TaskPath '\' -TaskName 'ApartmentPrice-DailySeoul'
} catch {
  if ($_.CategoryInfo.Category -ne 'ObjectNotFound') { throw }
  @{ state = 'unregistered' } | ConvertTo-Json -Compress
  exit 0
}

$info = Get-ScheduledTaskInfo -InputObject $task
$state = $task.State.ToString().ToLowerInvariant()
# Read operations can straddle the moment Windows starts the task.
if ($state -eq 'ready' -and $info.LastTaskResult -eq 0x41301) { $state = 'running' }
$nextRunAt = $null
if ($state -ne 'disabled' -and $info.NextRunTime.Year -ge 2000) {
  $nextRunAt = $info.NextRunTime.ToUniversalTime().ToString('o')
}

$lastRun = $null
# 0x41303 means the task has never run.
if ($state -ne 'running' -and $info.LastRunTime.Year -ge 2000 -and $info.LastTaskResult -notin @(0x41301, 0x41303)) {
  $lastRun = @{
    startedAt = $info.LastRunTime.ToUniversalTime().ToString('o')
    exitCode = $info.LastTaskResult
  }
}

@{ state = $state; nextRunAt = $nextRunAt; lastRun = $lastRun } | ConvertTo-Json -Compress
